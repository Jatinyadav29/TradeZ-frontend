import { describe, expect, it } from "vitest";
import {
  MAX_ASSETS,
  behaviourStats,
  buildInsightStats,
  canonicalJson,
  metricAt,
  statsHash,
  type StatsInput,
} from "../../src/insights/stats.js";
import { generateDemoTrades } from "../../src/lib/seed-data.js";
import { computePnl, computeRMultiple } from "../../src/lib/derive.js";

const seq = (...pnls: number[]) => pnls.map((pnl) => ({ pnl, r: pnl === 0 ? null : pnl / 100 }));

describe("behaviourStats", () => {
  it("handles no trades", () => {
    expect(behaviourStats([])).toEqual({
      longestWinStreak: 0,
      longestLossStreak: 0,
      currentStreak: 0,
      avgRWinners: null,
      avgRLosers: null,
      afterLoss: { trades: 0, winRate: null },
      afterTwoLosses: { trades: 0, winRate: null },
    });
  });

  it("counts streaks; breakeven ends a streak", () => {
    const b = behaviourStats(seq(100, 100, 100, -50, -50, 0, -50, 100, -50, -50, -50, -50));
    expect(b.longestWinStreak).toBe(3);
    expect(b.longestLossStreak).toBe(4);
    expect(b.currentStreak).toBe(-4);
  });

  it("current streak is positive for a run of wins", () => {
    expect(behaviourStats(seq(-10, 20, 30)).currentStreak).toBe(2);
    expect(behaviourStats(seq(20, 0)).currentStreak).toBe(0);
  });

  it("win rate after one and after two losses", () => {
    // after-loss trades: idx2 (-), idx3 (+), idx5 (+) → 2/3; after two losses: idx3 (+) → 1/1
    const b = behaviourStats(seq(100, -10, -10, 50, -10, 40));
    expect(b.afterLoss).toEqual({ trades: 3, winRate: (2 / 3) * 100 });
    expect(b.afterTwoLosses).toEqual({ trades: 1, winRate: 100 });
  });

  it("averages R separately for winners and losers, skipping trades without a stop", () => {
    const b = behaviourStats([
      { pnl: 200, r: 2 },
      { pnl: 100, r: null },
      { pnl: 50, r: 1 },
      { pnl: -100, r: -1 },
    ]);
    expect(b.avgRWinners).toBe(1.5);
    expect(b.avgRLosers).toBe(-1);
  });

  it("finds the tilt pattern planted in the demo seed (worse after two losses)", () => {
    const trades = generateDemoTrades({ count: 2200, seed: 29, endDate: new Date("2026-12-01Z") });
    const s = [...trades]
      .sort((a, b) => a.closedAt.getTime() - b.closedAt.getTime())
      .map((t) => {
        const pnl = computePnl(t);
        return { pnl, r: computeRMultiple(pnl, t.entryPrice, t.qty, t.stopLoss) };
      });
    const b = behaviourStats(s);
    const overall = (s.filter((t) => t.pnl > 0).length / s.length) * 100;
    expect(b.afterTwoLosses.trades).toBeGreaterThan(50);
    expect(b.afterTwoLosses.winRate!).toBeLessThan(overall);
    expect(b.longestLossStreak).toBeGreaterThanOrEqual(3);
  });
});

const g = (trades: number, winRate: number) => ({
  trades,
  netPnl: trades * 10,
  winRate,
  expectancy: 10,
  avgR: 0.5,
});

function input(over: Partial<StatsInput> = {}): StatsInput {
  return {
    summary: {
      trades: 40,
      netPnl: 1234.5678,
      winRate: 55.55555,
      profitFactor: 1.4,
      expectancy: 30.86,
      avgWin: 120,
      avgLoss: 90,
      avgR: 0.3,
      bestTrade: 500,
      worstTrade: -300,
      tradingDays: 12,
      roi: 1.23456,
    },
    assets: [
      { symbol: "EUR/USD", trades: 20, netPnl: 900, winRate: 60 },
      { symbol: "BRK.B", trades: 5, netPnl: -100, winRate: 40 },
    ],
    sessions: [
      { session: "London", ...g(25, 64) },
      { session: "Asia", ...g(15, 40) },
    ],
    weekdays: [
      { weekday: 1, ...g(20, 60) },
      { weekday: 5, ...g(20, 45) },
    ],
    behaviour: behaviourStats(seq(100, -10, -10, 50)),
    ...over,
  };
}

describe("buildInsightStats", () => {
  it("rounds every number to 2 dp and keys groups by name", () => {
    const s = buildInsightStats(input());
    expect(s.summary.netPnl).toBe(1234.57);
    expect(s.summary.winRate).toBe(55.56);
    expect(s.summary.roiPct).toBe(1.23);
    expect(s.sessions.London?.winRate).toBe(64);
    expect(s.weekdays.Mon?.trades).toBe(20);
    expect(s.weekdays.Fri?.winRate).toBe(45);
    expect(s.assets["EUR/USD"]?.netPnl).toBe(900);
    expect(s.assets.BRK_B?.trades).toBe(5);
    expect(s.behaviour.afterLoss.trades).toBe(2);
  });

  it("keeps only the most-traded assets", () => {
    const assets = Array.from({ length: 12 }, (_, i) => ({
      symbol: `S${i}`,
      trades: i + 1,
      netPnl: 0,
      winRate: 50,
    }));
    const keys = Object.keys(buildInsightStats(input({ assets })).assets);
    expect(keys).toHaveLength(MAX_ASSETS);
    expect(keys).toContain("S11");
    expect(keys).not.toContain("S0");
  });

  it("turns non-finite numbers into null", () => {
    const s = buildInsightStats(input({ summary: { ...input().summary, profitFactor: Infinity } }));
    expect(s.summary.profitFactor).toBeNull();
  });
});

describe("canonicalJson + statsHash", () => {
  it("is independent of key order", () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[1,{"x":1,"y":2}]},"b":1}',
    );
  });

  it("same stats → same hash; tiny float noise → same hash; real change → new hash", () => {
    const a = statsHash(buildInsightStats(input()));
    const reordered = input();
    reordered.sessions = [...reordered.sessions].reverse();
    expect(statsHash(buildInsightStats(reordered))).toBe(a);
    const noisy = input({ summary: { ...input().summary, netPnl: 1234.5678000001 } });
    expect(statsHash(buildInsightStats(noisy))).toBe(a);
    const changed = input({ summary: { ...input().summary, trades: 41 } });
    expect(statsHash(buildInsightStats(changed))).not.toBe(a);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("metricAt", () => {
  const s = buildInsightStats(input());
  it("reads numbers (and null) at dotted paths, including symbols with a slash", () => {
    expect(metricAt(s, "sessions.London.winRate")).toBe(64);
    expect(metricAt(s, "assets.EUR/USD.netPnl")).toBe(900);
    expect(metricAt(s, "behaviour.afterTwoLosses.winRate")).toBe(100);
    expect(metricAt(s, "behaviour.avgRLosers")).toBe(-0.1);
  });
  it("is undefined for missing paths, objects, and prototype keys", () => {
    expect(metricAt(s, "sessions.Tokyo.winRate")).toBeUndefined();
    expect(metricAt(s, "sessions.London")).toBeUndefined();
    expect(metricAt(s, "summary.constructor")).toBeUndefined();
    expect(metricAt(s, "")).toBeUndefined();
  });
});
