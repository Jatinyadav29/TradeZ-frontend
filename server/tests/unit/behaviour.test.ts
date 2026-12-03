import { describe, expect, it } from "vitest";
import { behaviourStats } from "../../src/lib/behaviour.js";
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
