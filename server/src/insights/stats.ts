import { createHash } from "node:crypto";
import type { AssetRow, BySessionRow, GroupRow, SummaryRow } from "../pipelines/index.js";
import type { BehaviourStats } from "../lib/behaviour.js";

/**
 * Stats payload for AI insights (pure, no DB). The LLM only ever sees this object: it never gets raw trades
 * and never does maths (ADR-30). Every number an insight cites must be a path in here (ADR-31).
 */

/** Groups with fewer trades than this are left out of "best/worst" comparisons. */
export const MIN_GROUP_TRADES = 10;
/** Fewer closed trades than this → no insights at all, just "not enough data". */
export const MIN_TRADES_FOR_INSIGHTS = 10;

const WEEKDAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export interface StatsInput {
  /** The summary fields the payload uses (analytics.summary passes straight in). */
  summary: Omit<SummaryRow, "wins" | "losses" | "breakeven" | "grossProfit" | "grossLoss"> & {
    roi: number | null;
  };
  assets: readonly Pick<AssetRow, "symbol" | "trades" | "netPnl" | "winRate">[];
  sessions: BySessionRow["sessions"];
  weekdays: BySessionRow["weekdays"];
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

const group = (g: GroupRow) => ({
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
