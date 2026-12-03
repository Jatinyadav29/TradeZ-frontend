import type { Types } from "mongoose";
import * as analytics from "./analytics.service.js";
import {
  buildInsightStats,
  statsHash,
  type GroupStats,
  type InsightStats,
} from "../insights/stats.js";

export interface CollectedStats {
  accountId: string;
  stats: InsightStats;
  hash: string;
  tradeCount: number;
}

/** Stats payload for one account, built from the (cached) analytics results. */
export async function collectInsightStats(
  userId: Types.ObjectId,
  accountId?: string,
): Promise<CollectedStats> {
  const [summary, assets, sessions, behaviour] = await Promise.all([
    analytics.summary(userId, accountId),
    analytics.byAsset(userId, accountId),
    analytics.bySession(userId, accountId),
    analytics.behaviour(userId, accountId),
  ]);
  const { cached: _c, ...behaviourStats } = behaviour;
  const raw = summary as unknown as Record<string, unknown>;
  const num = (k: string) => (typeof raw[k] === "number" ? (raw[k] as number) : 0);
  const opt = (k: string) => (typeof raw[k] === "number" ? (raw[k] as number) : null);
  const stats = buildInsightStats({
    summary: {
      trades: num("trades"),
      netPnl: num("netPnl"),
      winRate: num("winRate"),
      profitFactor: opt("profitFactor"),
      expectancy: num("expectancy"),
      avgWin: num("avgWin"),
      avgLoss: num("avgLoss"),
      avgR: opt("avgR"),
      bestTrade: opt("bestTrade"),
      worstTrade: opt("worstTrade"),
      tradingDays: num("tradingDays"),
      roi: summary.roi,
    },
    assets: assets.items as { symbol: string; trades: number; netPnl: number; winRate: number }[],
    sessions: sessions.sessions as (GroupStats & { session: string })[],
    weekdays: sessions.weekdays as (GroupStats & { weekday: number })[],
    behaviour: behaviourStats,
  });
  return {
    accountId: summary.accountId,
    stats,
    hash: statsHash(stats),
    tradeCount: stats.summary.trades,
  };
}
