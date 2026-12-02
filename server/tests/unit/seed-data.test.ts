import { describe, expect, it } from "vitest";
import { generateDemoTrades } from "../../src/lib/seed-data.js";
import { createTradeSchema } from "../../src/validators/trade.js";
import { computePnl, computeSession } from "../../src/lib/derive.js";

const END = new Date("2026-12-01T00:00:00Z");
const trades = generateDemoTrades({ count: 2200, seed: 29, endDate: END });

describe("generateDemoTrades", () => {
  it("is deterministic", () => {
    const again = generateDemoTrades({ count: 2200, seed: 29, endDate: END });
    expect(again).toEqual(trades);
  });

  it("produces the requested count, all before endDate, all valid", () => {
    expect(trades).toHaveLength(2200);
    for (const t of trades) {
      expect(t.closedAt.getTime()).toBeLessThanOrEqual(END.getTime() + 24 * 3600_000);
      const r = createTradeSchema.safeParse(t);
      if (!r.success) throw new Error(JSON.stringify({ t, issues: r.error.issues }));
    }
  });

  it("looks like a real journal: varied times, mixed results, plausible win rate", () => {
    const times = new Set(
      trades.map((t) => t.openedAt.getUTCHours() * 60 + t.openedAt.getUTCMinutes()),
    );
    expect(times.size).toBeGreaterThan(300);
    const pnls = trades.map(computePnl);
    const winRate = pnls.filter((p) => p > 0).length / pnls.length;
    expect(winRate).toBeGreaterThan(0.38);
    expect(winRate).toBeLessThan(0.6);
    const symbols = new Set(trades.map((t) => t.symbol));
    expect(symbols.size).toBeGreaterThanOrEqual(8);
  });

  it("plants a session edge (London beats Asia)", () => {
    const wr = (s: string) => {
      const xs = trades.filter((t) => computeSession(t.openedAt) === s).map(computePnl);
      return xs.filter((p) => p > 0).length / xs.length;
    };
    expect(wr("London")).toBeGreaterThan(wr("Asia"));
  });

  it("has losing streaks of 5+", () => {
    let streak = 0;
    let max = 0;
    for (const t of [...trades].sort((a, b) => +a.closedAt - +b.closedAt)) {
      streak = computePnl(t) < 0 ? streak + 1 : 0;
      max = Math.max(max, streak);
    }
    expect(max).toBeGreaterThanOrEqual(5);
  });
});
