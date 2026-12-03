import type { PipelineStage, Types } from "mongoose";

/**
 * Pure aggregation-pipeline builders (no DB access) — one per dashboard widget.
 * Day grouping always uses the user's timezone (RULES #11).
 */

export interface Scope {
  userId: Types.ObjectId;
  accountId: Types.ObjectId;
}

const dayStr = (tz: string, field = "$closedAt") => ({
  $dateToString: { format: "%Y-%m-%d", date: field, timezone: tz },
});

export const matchScope = (s: Scope, extra: Record<string, unknown> = {}): PipelineStage.Match => ({
  $match: { userId: s.userId, accountId: s.accountId, ...extra },
});

/** Output row of summaryPipeline. */
export interface SummaryRow {
  netPnl: number;
  trades: number;
  wins: number;
  losses: number;
  breakeven: number;
  grossProfit: number;
  grossLoss: number;
  bestTrade: number | null;
  worstTrade: number | null;
  tradingDays: number;
  winRate: number;
  profitFactor: number | null;
  avgWin: number;
  avgLoss: number;
  expectancy: number;
  avgR: number | null;
}

/** KPI cards. One document (or none when there are no trades). */
export function summaryPipeline(s: Scope, tz: string): PipelineStage[] {
  return [
    matchScope(s),
    {
      $group: {
        _id: null,
        netPnl: { $sum: "$pnl" },
        trades: { $sum: 1 },
        wins: { $sum: { $cond: [{ $gt: ["$pnl", 0] }, 1, 0] } },
        losses: { $sum: { $cond: [{ $lt: ["$pnl", 0] }, 1, 0] } },
        grossProfit: { $sum: { $cond: [{ $gt: ["$pnl", 0] }, "$pnl", 0] } },
        grossLoss: { $sum: { $cond: [{ $lt: ["$pnl", 0] }, { $abs: "$pnl" }, 0] } },
        sumR: { $sum: { $ifNull: ["$rMultiple", 0] } },
        countR: { $sum: { $cond: [{ $isNumber: "$rMultiple" }, 1, 0] } },
        bestTrade: { $max: "$pnl" },
        worstTrade: { $min: "$pnl" },
        days: { $addToSet: dayStr(tz) },
      },
    },
    {
      $project: {
        _id: 0,
        netPnl: 1,
        trades: 1,
        wins: 1,
        losses: 1,
        breakeven: { $subtract: ["$trades", { $add: ["$wins", "$losses"] }] },
        grossProfit: 1,
        grossLoss: 1,
        bestTrade: 1,
        worstTrade: 1,
        tradingDays: { $size: "$days" },
        winRate: { $multiply: [{ $divide: ["$wins", "$trades"] }, 100] },
        profitFactor: {
          $cond: [{ $gt: ["$grossLoss", 0] }, { $divide: ["$grossProfit", "$grossLoss"] }, null],
        },
        avgWin: { $cond: [{ $gt: ["$wins", 0] }, { $divide: ["$grossProfit", "$wins"] }, 0] },
        avgLoss: { $cond: [{ $gt: ["$losses", 0] }, { $divide: ["$grossLoss", "$losses"] }, 0] },
        expectancy: { $divide: ["$netPnl", "$trades"] },
        avgR: { $cond: [{ $gt: ["$countR", 0] }, { $divide: ["$sumR", "$countR"] }, null] },
      },
    },
  ];
}

/**
 * Daily equity curve: P&L per local day → running sum over ALL history,
 * then cut to the requested range so the curve starts at the right level.
 */
export function equityPipeline(s: Scope, tz: string, fromDay?: string): PipelineStage[] {
  return [
    matchScope(s),
    { $group: { _id: dayStr(tz), pnl: { $sum: "$pnl" }, trades: { $sum: 1 } } },
    {
      $setWindowFields: {
        sortBy: { _id: 1 },
        output: { cumPnl: { $sum: "$pnl", window: { documents: ["unbounded", "current"] } } },
      },
    },
    ...(fromDay ? [{ $match: { _id: { $gte: fromDay } } }] : []),
    { $sort: { _id: 1 } },
    { $project: { _id: 0, date: "$_id", pnl: 1, trades: 1, cumPnl: 1 } },
  ];
}

/** Monthly heatmap: P&L per local day for one "YYYY-MM". */
export function calendarPipeline(s: Scope, tz: string, month: string): PipelineStage[] {
  const [y, m] = month.split("-").map(Number) as [number, number];
  // Pad the UTC window by a day each side so any timezone's month is covered, then filter exactly.
  const from = new Date(Date.UTC(y, m - 1, 1) - 86_400_000);
  const to = new Date(Date.UTC(y, m, 1) + 86_400_000);
  return [
    matchScope(s, { closedAt: { $gte: from, $lt: to } }),
    { $addFields: { day: dayStr(tz) } },
    { $match: { day: { $regex: `^${month}-` } } },
    {
      $group: {
        _id: "$day",
        pnl: { $sum: "$pnl" },
        trades: { $sum: 1 },
        wins: { $sum: { $cond: [{ $gt: ["$pnl", 0] }, 1, 0] } },
      },
    },
    { $sort: { _id: 1 } },
    { $project: { _id: 0, date: "$_id", pnl: 1, trades: 1, wins: 1 } },
  ];
}

/** Output row of byAssetPipeline. */
export interface AssetRow {
  symbol: string;
  assetClass: string;
  netPnl: number;
  trades: number;
  winRate: number;
}

/** Asset performance table, best first. */
export function byAssetPipeline(s: Scope): PipelineStage[] {
  return [
    matchScope(s),
    {
      $group: {
        _id: "$symbol",
        assetClass: { $first: "$assetClass" },
        netPnl: { $sum: "$pnl" },
        trades: { $sum: 1 },
        wins: { $sum: { $cond: [{ $gt: ["$pnl", 0] }, 1, 0] } },
      },
    },
    {
      $project: {
        _id: 0,
        symbol: "$_id",
        assetClass: 1,
        netPnl: 1,
        trades: 1,
        winRate: { $multiply: [{ $divide: ["$wins", "$trades"] }, 100] },
      },
    },
    { $sort: { netPnl: -1, symbol: 1 } },
  ];
}

/** Output row of a session or weekday group (bySessionPipeline). */
export interface GroupRow {
  trades: number;
  netPnl: number;
  winRate: number;
  expectancy: number;
  avgR: number | null;
}
export interface BySessionRow {
  sessions: (GroupRow & { session: string })[];
  /** ISO weekday: 1 = Mon … 7 = Sun. */
  weekdays: (GroupRow & { weekday: number })[];
}

const groupStats = (key: unknown) => ({
  $group: {
    _id: key,
    trades: { $sum: 1 },
    wins: { $sum: { $cond: [{ $gt: ["$pnl", 0] }, 1, 0] } },
    netPnl: { $sum: "$pnl" },
    sumR: { $sum: { $ifNull: ["$rMultiple", 0] } },
    countR: { $sum: { $cond: [{ $isNumber: "$rMultiple" }, 1, 0] } },
  },
});

const projectStats = (name: string) => ({
  $project: {
    _id: 0,
    [name]: "$_id",
    trades: 1,
    netPnl: 1,
    winRate: { $multiply: [{ $divide: ["$wins", "$trades"] }, 100] },
    expectancy: { $divide: ["$netPnl", "$trades"] },
    avgR: { $cond: [{ $gt: ["$countR", 0] }, { $divide: ["$sumR", "$countR"] }, null] },
  },
});

/** Session + weekday stats in one round trip ($facet). Weekday is ISO: 1 = Mon … 7 = Sun. */
export function bySessionPipeline(s: Scope, tz: string): PipelineStage[] {
  return [
    matchScope(s),
    {
      $facet: {
        sessions: [groupStats("$session"), projectStats("session"), { $sort: { session: 1 } }],
        weekdays: [
          groupStats({ $isoDayOfWeek: { date: "$openedAt", timezone: tz } }),
          projectStats("weekday"),
          { $sort: { weekday: 1 } },
        ],
      },
    },
  ];
}

/** Today's realised P&L in the user's timezone. */
export function todayPipeline(s: Scope, tz: string, today: string, now: Date): PipelineStage[] {
  return [
    matchScope(s, { closedAt: { $gte: new Date(now.getTime() - 2 * 86_400_000) } }),
    { $match: { $expr: { $eq: [dayStr(tz), today] } } },
    { $group: { _id: null, pnl: { $sum: "$pnl" }, trades: { $sum: 1 } } },
  ];
}

/** Peak-to-trough drawdown on closed-trade equity (peak includes the starting balance). */
export function drawdownPipeline(s: Scope): PipelineStage[] {
  return [
    matchScope(s),
    {
      $setWindowFields: {
        sortBy: { closedAt: 1, _id: 1 },
        output: { cum: { $sum: "$pnl", window: { documents: ["unbounded", "current"] } } },
      },
    },
    {
      $setWindowFields: {
        sortBy: { closedAt: 1, _id: 1 },
        output: { peak: { $max: "$cum", window: { documents: ["unbounded", "current"] } } },
      },
    },
    { $addFields: { dd: { $subtract: [{ $max: ["$peak", 0] }, "$cum"] } } },
    { $sort: { closedAt: 1, _id: 1 } },
    {
      $group: {
        _id: null,
        maxDrawdown: { $max: "$dd" },
        last: { $last: "$dd" },
      },
    },
  ];
}

/** Closed trades in time order, only the fields behaviour stats need (streaks, after-a-loss, R split). */
export function sequencePipeline(s: Scope): PipelineStage[] {
  return [
    matchScope(s),
    { $sort: { closedAt: 1, _id: 1 } },
    { $project: { _id: 0, pnl: 1, r: { $ifNull: ["$rMultiple", null] } } },
  ];
}
