import type { PipelineStage, Types } from "mongoose";
import { TradeModel } from "../models/Trade.js";
import { UserModel } from "../models/User.js";
import { AppError } from "../lib/errors.js";
import { cached, getCache } from "../lib/cache.js";
import {
  byAssetPipeline,
  bySessionPipeline,
  calendarPipeline,
  drawdownPipeline,
  equityPipeline,
  matchScope,
  sequencePipeline,
  summaryPipeline,
  todayPipeline,
  type Scope,
} from "../pipelines/index.js";
import { resolveAccount } from "./account.service.js";
import { onTradesChanged } from "./events.js";
import { behaviourStats, type SeqTrade } from "../insights/stats.js";

export const DEFAULT_TTL = 600;
export const RISK_TTL = 60;
export const RANGES = { "1W": 7, "1M": 30, "3M": 90, ALL: null } as const;
export type Range = keyof typeof RANGES;

const versionKey = (uid: Types.ObjectId) => `an:${String(uid)}:v`;

/** Any trade or account write bumps the user's version → every old cache key is skipped. */
export async function bumpAnalyticsVersion(userId: Types.ObjectId) {
  try {
    await getCache().incr(versionKey(userId));
  } catch {
    /* cache down: entries expire by TTL */
  }
}
onTradesChanged(bumpAnalyticsVersion);

async function version(userId: Types.ObjectId) {
  try {
    return (await getCache().get(versionKey(userId))) ?? "0";
  } catch {
    return "0";
  }
}

/** "YYYY-MM-DD" for an instant in a timezone. */
export function localDay(date: Date, tz: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function shiftDay(day: string, days: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

interface Ctx {
  scope: Scope;
  tz: string;
  startingBalance: number;
  rules: {
    dailyLossLimit?: number | null;
    maxOverallLoss?: number | null;
    profitTarget?: number | null;
  };
  key: (name: string, ...parts: (string | number)[]) => string;
}

async function context(userId: Types.ObjectId, accountId?: string): Promise<Ctx> {
  const [user, account] = await Promise.all([
    UserModel.findById(userId).select("settings").lean(),
    resolveAccount(userId, accountId),
  ]);
  if (!user) throw AppError.notFound("User");
  const v = await version(userId);
  const acct = String(account._id);
  return {
    scope: { userId, accountId: account._id },
    tz: user.settings?.timezone ?? "Asia/Kolkata",
    startingBalance: account.startingBalance,
    rules: account.rules ?? {},
    key: (name, ...parts) => ["an", String(userId), `v${v}`, name, acct, ...parts].join(":"),
  };
}

const run = <T>(pipeline: PipelineStage[]) => TradeModel.aggregate<T>(pipeline);

export async function summary(userId: Types.ObjectId, accountId?: string) {
  const c = await context(userId, accountId);
  const { value, hit } = await cached(c.key("summary"), DEFAULT_TTL, async () => {
    const [s] = await run<Record<string, number | null>>(summaryPipeline(c.scope, c.tz));
    const base = s ?? {
      netPnl: 0,
      trades: 0,
      wins: 0,
      losses: 0,
      breakeven: 0,
      grossProfit: 0,
      grossLoss: 0,
      bestTrade: null,
      worstTrade: null,
      tradingDays: 0,
      winRate: 0,
      profitFactor: null,
      avgWin: 0,
      avgLoss: 0,
      expectancy: 0,
      avgR: null,
    };
    const netPnl = Number(base.netPnl ?? 0);
    return {
      accountId: String(c.scope.accountId),
      startingBalance: c.startingBalance,
      balance: c.startingBalance + netPnl,
      roi: c.startingBalance > 0 ? (netPnl / c.startingBalance) * 100 : null,
      ...base,
    };
  });
  return { ...value, cached: hit };
}

export async function equity(
  userId: Types.ObjectId,
  range: Range,
  accountId?: string,
  now = new Date(),
) {
  const c = await context(userId, accountId);
  const days = RANGES[range];
  const fromDay = days === null ? undefined : shiftDay(localDay(now, c.tz), -(days - 1));
  const { value, hit } = await cached(
    c.key("equity", range, fromDay ?? "all"),
    DEFAULT_TTL,
    async () => {
      const rows = await run<{ date: string; pnl: number; trades: number; cumPnl: number }>(
        equityPipeline(c.scope, c.tz, fromDay),
      );
      return {
        range,
        startingBalance: c.startingBalance,
        points: rows.map((r) => ({
          date: r.date,
          pnl: r.pnl,
          trades: r.trades,
          equity: c.startingBalance + r.cumPnl,
        })),
      };
    },
  );
  return { ...value, cached: hit };
}

export async function calendar(userId: Types.ObjectId, month: string, accountId?: string) {
  const c = await context(userId, accountId);
  const { value, hit } = await cached(c.key("cal", month), DEFAULT_TTL, async () => {
    const days = await run<{ date: string; pnl: number; trades: number; wins: number }>(
      calendarPipeline(c.scope, c.tz, month),
    );
    return { month, netPnl: days.reduce((s, d) => s + d.pnl, 0), days };
  });
  return { ...value, cached: hit };
}

export async function byAsset(userId: Types.ObjectId, accountId?: string) {
  const c = await context(userId, accountId);
  const { value, hit } = await cached(c.key("asset"), DEFAULT_TTL, async () => ({
    items: await run(byAssetPipeline(c.scope)),
  }));
  return { ...value, cached: hit };
}

export async function bySession(userId: Types.ObjectId, accountId?: string) {
  const c = await context(userId, accountId);
  const { value, hit } = await cached(c.key("session"), DEFAULT_TTL, async () => {
    const [facet] = await run<{ sessions: unknown[]; weekdays: unknown[] }>(
      bySessionPipeline(c.scope, c.tz),
    );
    return facet ?? { sessions: [], weekdays: [] };
  });
  return { ...value, cached: hit };
}

export async function risk(userId: Types.ObjectId, accountId?: string, now = new Date()) {
  const c = await context(userId, accountId);
  const today = localDay(now, c.tz);
  const { value, hit } = await cached(c.key("risk", today), RISK_TTL, async () => {
    const [[t], [dd], [s]] = await Promise.all([
      run<{ pnl: number; trades: number }>(todayPipeline(c.scope, c.tz, today, now)),
      run<{ maxDrawdown: number; last: number }>(drawdownPipeline(c.scope)),
      run<{ netPnl: number }>([
        matchScope(c.scope),
        { $group: { _id: null, netPnl: { $sum: "$pnl" } } },
      ]),
    ]);
    const todayPnl = t?.pnl ?? 0;
    const todayLoss = Math.max(0, -todayPnl);
    const netPnl = s?.netPnl ?? 0;
    const { dailyLossLimit, maxOverallLoss, profitTarget } = c.rules;
    const pct = (part: number, whole?: number | null) =>
      whole && whole > 0 ? Math.min(100, (part / whole) * 100) : null;
    return {
      today,
      todayPnl,
      todayTrades: t?.trades ?? 0,
      todayLoss,
      dailyLossLimit: dailyLossLimit ?? null,
      dailyLossUsedPct: pct(todayLoss, dailyLossLimit),
      currentDrawdown: dd?.last ?? 0,
      maxDrawdown: dd?.maxDrawdown ?? 0,
      maxOverallLoss: maxOverallLoss ?? null,
      overallLossUsedPct: pct(dd?.last ?? 0, maxOverallLoss),
      profitTarget: profitTarget ?? null,
      netPnl,
      profitProgressPct: pct(Math.max(0, netPnl), profitTarget),
      breached: {
        daily: !!dailyLossLimit && todayLoss >= dailyLossLimit,
        overall: !!maxOverallLoss && (dd?.last ?? 0) >= maxOverallLoss,
      },
    };
  });
  return { ...value, cached: hit };
}

/** Streaks, after-a-loss win rate, R of winners vs losers (feeds AI insights). */
export async function behaviour(userId: Types.ObjectId, accountId?: string) {
  const c = await context(userId, accountId);
  const { value, hit } = await cached(c.key("behaviour"), DEFAULT_TTL, async () =>
    behaviourStats(await run<SeqTrade>(sequencePipeline(c.scope))),
  );
  return { ...value, cached: hit };
}
