import { describe, expect, it } from "vitest";
import { behaviourStats } from "../../src/lib/behaviour.js";
import {
  MAX_ASSETS,
  buildInsightStats,
  canonicalJson,
  metricAt,
  statsHash,
  type StatsInput,
} from "../../src/insights/stats.js";

const seq = (...pnls: number[]) => pnls.map((pnl) => ({ pnl, r: pnl === 0 ? null : pnl / 100 }));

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
