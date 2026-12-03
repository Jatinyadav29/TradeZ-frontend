import type { InsightItem } from "./insight.js";
import type { GroupRow } from "../pipelines/index.js";
import { MAX_INSIGHTS } from "./insight.js";
import { MIN_GROUP_TRADES, MIN_TRADES_FOR_INSIGHTS, type InsightStats } from "./stats.js";

/**
 * Rule-based insights: the fallback when there's no LLM key, the daily cap is reached, or the model's output fails
 * validation (ADR-30/31). Same item shape and the same metric-path guarantee as the AI ones.
 */

/** Win-rate drop (percentage points) after two losses that counts as tilt. Demo seed: 41.8% → 37.9%. */
export const TILT_DROP_POINTS = 3;
/** Profit factor from which a positive edge is called a strength ("good") rather than neutral. */
const STRONG_PROFIT_FACTOR = 1.5;
/** Average losing R below this means losses run past the planned 1R stop. */
const LOSS_OVERRUN_R = -1.2;
/** Average winning R from which winners are called out as paying well. */
const STRONG_WINNER_R = 1.5;

const pct = (v: number) => `${v.toFixed(1)}%`;
const money = (v: number) =>
  `${v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const r = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}R`;

const DAY_NAMES: Record<string, string> = {
  Mon: "Monday",
  Tue: "Tuesday",
  Wed: "Wednesday",
  Thu: "Thursday",
  Fri: "Friday",
  Sat: "Saturday",
  Sun: "Sunday",
};

type Group = Pick<GroupRow, "trades" | "winRate" | "expectancy">;

function eligible<T extends Group>(groups: Record<string, T>) {
  return Object.entries(groups).filter(([, g]) => g.trades >= MIN_GROUP_TRADES);
}

function notEnoughData(stats: InsightStats): InsightItem[] {
  const n = stats.summary.trades;
  return [
    {
      title: "Not enough trades yet",
      body: `Insights start at ${MIN_TRADES_FOR_INSIGHTS} closed trades — you have ${n}. Keep journaling and they will appear here.`,
      severity: "info",
      metric: "summary.trades",
    },
  ];
}

export function ruleInsights(stats: InsightStats): InsightItem[] {
  const s = stats.summary;
  if (s.trades < MIN_TRADES_FOR_INSIGHTS) return notEnoughData(stats);
  const out: InsightItem[] = [];
  const b = stats.behaviour;

  // Edge overall: profit factor.
  if (s.profitFactor !== null) {
    out.push(
      s.profitFactor >= 1
        ? {
            title: "Your edge is positive",
            body: `Profit factor is ${s.profitFactor.toFixed(2)} over ${s.trades} trades: winners bring in ${s.profitFactor.toFixed(2)}× what losers cost.`,
            severity: s.profitFactor >= STRONG_PROFIT_FACTOR ? "good" : "info",
            metric: "summary.profitFactor",
          }
        : {
            title: "Losers outweigh winners",
            body: `Profit factor is ${s.profitFactor.toFixed(2)} over ${s.trades} trades: losing trades cost more than winners bring in.`,
            severity: "warning",
            metric: "summary.profitFactor",
          },
    );
  }

  // Tilt: results right after two losses vs overall.
  if (
    b.afterTwoLosses.trades >= MIN_GROUP_TRADES &&
    b.afterTwoLosses.winRate !== null &&
    b.afterTwoLosses.winRate <= s.winRate - TILT_DROP_POINTS
  ) {
    out.push({
      title: "Results drop after two losses",
      body: `After two losses in a row your win rate falls to ${pct(b.afterTwoLosses.winRate)} (${b.afterTwoLosses.trades} trades), against ${pct(s.winRate)} overall. A pause after two losses may help.`,
      severity: "warning",
      metric: "behaviour.afterTwoLosses.winRate",
    });
  }

  // Sessions: best vs worst by win rate.
  const sessions = eligible(stats.sessions).sort(([, a], [, b2]) => b2.winRate - a.winRate);
  const bestSession = sessions[0];
  const worstSession = sessions.at(-1);
  if (bestSession && worstSession && bestSession[0] !== worstSession[0]) {
    out.push({
      title: `${bestSession[0]} is your strongest session`,
      body: `${pct(bestSession[1].winRate)} win rate in ${bestSession[0]} (${bestSession[1].trades} trades) vs ${pct(worstSession[1].winRate)} in ${worstSession[0]}.`,
      severity: "good",
      metric: `sessions.${bestSession[0]}.winRate`,
    });
  }

  // Weekday that loses money on average.
  const weakDay = eligible(stats.weekdays)
    .filter(([, g]) => g.expectancy < 0)
    .sort(([, a], [, b2]) => a.expectancy - b2.expectancy)[0];
  if (weakDay) {
    const day = DAY_NAMES[weakDay[0]] ?? weakDay[0];
    out.push({
      title: `${day}s cost you money`,
      body: `Your average trade on ${day}s is ${money(weakDay[1].expectancy)} over ${weakDay[1].trades} trades.`,
      severity: "warning",
      metric: `weekdays.${weakDay[0]}.expectancy`,
    });
  }

  // Losses running past the stop.
  if (b.avgRLosers !== null && b.avgRLosers < LOSS_OVERRUN_R) {
    out.push({
      title: "Losses run past the stop",
      body: `Your average losing trade is ${r(b.avgRLosers)} — bigger than the 1R your stop planned for.`,
      severity: "warning",
      metric: "behaviour.avgRLosers",
    });
  } else if (b.avgRWinners !== null && b.avgRWinners >= STRONG_WINNER_R) {
    out.push({
      title: "Winners pay well",
      body: `Your average winning trade is ${r(b.avgRWinners)} on planned risk.`,
      severity: "good",
      metric: "behaviour.avgRWinners",
    });
  }

  // Best asset by net P&L.
  const bestAsset = Object.entries(stats.assets)
    .filter(([, a]) => a.trades >= MIN_GROUP_TRADES && a.netPnl > 0)
    .sort(([, a], [, b2]) => b2.netPnl - a.netPnl)[0];
  if (bestAsset) {
    out.push({
      title: `${bestAsset[0]} is your best market`,
      body: `${money(bestAsset[1].netPnl)} net over ${bestAsset[1].trades} trades at a ${pct(bestAsset[1].winRate)} win rate.`,
      severity: "good",
      metric: `assets.${bestAsset[0]}.netPnl`,
    });
  }

  // Longest losing streak as a last resort, so there's always something.
  if (out.length === 0) {
    out.push({
      title: "Longest losing streak",
      body: `Your longest run of losses is ${b.longestLossStreak} trades in a row across ${s.trades} trades.`,
      severity: "info",
      metric: "behaviour.longestLossStreak",
    });
  }

  return out.slice(0, MAX_INSIGHTS);
}
