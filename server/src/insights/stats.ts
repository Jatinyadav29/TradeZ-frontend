import { createHash } from "node:crypto";

/**
 * Stats payload for AI insights (pure, no DB). The LLM only ever sees this object: it never gets raw trades
 * and never does maths (ADR-30). Every number an insight cites must be a path in here (ADR-31).
 */

/** Groups with fewer trades than this are left out of "best/worst" comparisons. */
export const MIN_GROUP_TRADES = 10;
/** Fewer closed trades than this → no insights at all, just "not enough data". */
export const MIN_TRADES_FOR_INSIGHTS = 10;

export interface SeqTrade {
  pnl: number;
  r: number | null;
}

export interface GroupStats {
  trades: number;
  netPnl: number;
  winRate: number;
  expectancy: number;
  avgR: number | null;
}

export interface BehaviourStats {
  longestWinStreak: number;
  longestLossStreak: number;
  /** Positive = current run of wins, negative = current run of losses, 0 = last trade breakeven / none. */
  currentStreak: number;
  avgRWinners: number | null;
  avgRLosers: number | null;
  /** Trades taken right after a losing trade. */
  afterLoss: { trades: number; winRate: number | null };
  /** Trades taken right after two losing trades in a row. */
  afterTwoLosses: { trades: number; winRate: number | null };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);

export function behaviourStats(seq: readonly SeqTrade[]): BehaviourStats {
  let longestWin = 0;
  let longestLoss = 0;
  let run = 0; // signed
  let afterLoss = 0;
  let afterLossWins = 0;
  let afterTwo = 0;
  let afterTwoWins = 0;
  const rWin: number[] = [];
  const rLoss: number[] = [];

  seq.forEach((t, i) => {
    const prev = seq[i - 1];
    const prev2 = seq[i - 2];
    if (prev && prev.pnl < 0) {
      afterLoss++;
      if (t.pnl > 0) afterLossWins++;
      if (prev2 && prev2.pnl < 0) {
        afterTwo++;
        if (t.pnl > 0) afterTwoWins++;
      }
    }
    if (t.pnl > 0) {
      run = run > 0 ? run + 1 : 1;
      if (t.r !== null) rWin.push(t.r);
    } else if (t.pnl < 0) {
      run = run < 0 ? run - 1 : -1;
      if (t.r !== null) rLoss.push(t.r);
    } else {
      run = 0;
    }
    longestWin = Math.max(longestWin, run);
    longestLoss = Math.max(longestLoss, -run);
  });

  return {
    longestWinStreak: longestWin,
    longestLossStreak: longestLoss,
    currentStreak: run,
    avgRWinners: mean(rWin),
    avgRLosers: mean(rLoss),
    afterLoss: { trades: afterLoss, winRate: pct(afterLossWins, afterLoss) },
    afterTwoLosses: { trades: afterTwo, winRate: pct(afterTwoWins, afterTwo) },
  };
}

const WEEKDAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export interface StatsInput {
  summary: {
    trades: number;
    netPnl: number;
    winRate: number;
    profitFactor: number | null;
    expectancy: number;
    avgWin: number;
    avgLoss: number;
    avgR: number | null;
    bestTrade: number | null;
    worstTrade: number | null;
    tradingDays: number;
    roi: number | null;
  };
  assets: readonly { symbol: string; trades: number; netPnl: number; winRate: number }[];
  sessions: readonly (GroupStats & { session: string })[];
  weekdays: readonly (GroupStats & { weekday: number })[];
  behaviour: BehaviourStats;
}

/** Metric paths split on ".", so a symbol like "BRK.B" is keyed as "BRK_B". */
export const assetKey = (symbol: string) => symbol.replaceAll(".", "_");

/** Most-traded symbols kept in the payload (keeps the prompt small and the hash stable). */
export const MAX_ASSETS = 8;

const round = (v: number | null, dp = 2) =>
  v === null || !Number.isFinite(v) ? null : Math.round(v * 10 ** dp) / 10 ** dp;

/** Every number rounded so float noise doesn't change the hash. */
function roundDeep<T>(v: T): T {
  if (typeof v === "number") return round(v) as T;
  if (Array.isArray(v)) return v.map(roundDeep) as T;
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, roundDeep(x)])) as T;
  }
  return v;
}

const group = (g: GroupStats) => ({
  trades: g.trades,
  netPnl: g.netPnl,
  winRate: g.winRate,
  expectancy: g.expectancy,
  avgR: g.avgR,
});

export function buildInsightStats(input: StatsInput) {
  const s = input.summary;
  const assets = [...input.assets]
    .sort((a, b) => b.trades - a.trades || a.symbol.localeCompare(b.symbol))
    .slice(0, MAX_ASSETS);
  return roundDeep({
    summary: {
      trades: s.trades,
      netPnl: s.netPnl,
      roiPct: s.roi,
      winRate: s.winRate,
      profitFactor: s.profitFactor,
      expectancy: s.expectancy,
      avgWin: s.avgWin,
      avgLoss: s.avgLoss,
      avgR: s.avgR,
      bestTrade: s.bestTrade,
      worstTrade: s.worstTrade,
      tradingDays: s.tradingDays,
    },
    assets: Object.fromEntries(
      assets.map((a) => [
        assetKey(a.symbol),
        { trades: a.trades, netPnl: a.netPnl, winRate: a.winRate },
      ]),
    ),
    sessions: Object.fromEntries(input.sessions.map((g) => [g.session, group(g)])),
    weekdays: Object.fromEntries(
      input.weekdays.map((g) => [WEEKDAYS[g.weekday] ?? String(g.weekday), group(g)]),
    ),
    behaviour: input.behaviour,
  });
}

export type InsightStats = ReturnType<typeof buildInsightStats>;

/** JSON with object keys sorted at every level, so equal stats always serialize (and hash) the same. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object") {
    const entries = Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${canonicalJson(x)}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

export function statsHash(stats: InsightStats): string {
  return createHash("sha256").update(canonicalJson(stats)).digest("hex");
}

/** Value at a dotted path like "sessions.London.winRate" or "assets.EUR/USD.netPnl"; undefined if absent. */
export function metricAt(stats: InsightStats, path: string): number | null | undefined {
  let cur: unknown = stats;
  for (const key of path.split(".")) {
    if (!cur || typeof cur !== "object" || !Object.hasOwn(cur, key)) return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return typeof cur === "number" || cur === null ? cur : undefined;
}
