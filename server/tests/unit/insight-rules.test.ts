import { describe, expect, it } from "vitest";
import { buildInsightStats, type StatsInput } from "../../src/insights/stats.js";
import { behaviourStats } from "../../src/lib/behaviour.js";
import { ruleInsights } from "../../src/insights/rules.js";
import { validateInsights } from "../../src/insights/insight.js";
import { generateDemoTrades } from "../../src/lib/seed-data.js";
import { computePnl, computeRMultiple, computeSession } from "../../src/lib/derive.js";

/** Stats built in plain JS from the deterministic demo seed (same patterns the real seed plants). */
function seedStats(count = 2200) {
  const trades = generateDemoTrades({ count, seed: 29, endDate: new Date("2026-12-01Z") })
    .sort((a, b) => a.closedAt.getTime() - b.closedAt.getTime())
    .map((t) => {
      const pnl = computePnl(t);
      return {
        ...t,
        pnl,
        r: computeRMultiple(pnl, t.entryPrice, t.qty, t.stopLoss),
        session: computeSession(t.openedAt),
        weekday: ((t.openedAt.getUTCDay() + 6) % 7) + 1,
      };
    });
  type T = (typeof trades)[number];
  const grp = (xs: T[]) => {
    const net = xs.reduce((a, t) => a + t.pnl, 0);
    const rs = xs.map((t) => t.r).filter((v): v is number => v !== null);
    return {
      trades: xs.length,
      netPnl: net,
      winRate: (xs.filter((t) => t.pnl > 0).length / xs.length) * 100,
      expectancy: net / xs.length,
      avgR: rs.length ? rs.reduce((a, v) => a + v, 0) / rs.length : null,
    };
  };
  const by = <K extends string | number>(f: (t: T) => K) => {
    const m = new Map<K, T[]>();
    for (const t of trades) m.set(f(t), [...(m.get(f(t)) ?? []), t]);
    return [...m.entries()];
  };
  const all = grp(trades);
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl < 0);
  const gp = wins.reduce((a, t) => a + t.pnl, 0);
  const gl = -losses.reduce((a, t) => a + t.pnl, 0);
  const input: StatsInput = {
    summary: {
      trades: all.trades,
      netPnl: all.netPnl,
      winRate: all.winRate,
      profitFactor: gl > 0 ? gp / gl : null,
      expectancy: all.expectancy,
      avgWin: gp / wins.length,
      avgLoss: gl / losses.length,
      avgR: all.avgR,
      bestTrade: Math.max(...trades.map((t) => t.pnl)),
      worstTrade: Math.min(...trades.map((t) => t.pnl)),
      tradingDays: 100,
      roi: null,
    },
    assets: by((t) => t.symbol).map(([symbol, xs]) => ({ symbol, ...grp(xs) })),
    sessions: by((t) => t.session).map(([session, xs]) => ({ session, ...grp(xs) })),
    weekdays: by((t) => t.weekday).map(([weekday, xs]) => ({ weekday, ...grp(xs) })),
    behaviour: behaviourStats(trades),
  };
  return buildInsightStats(input);
}

const stats = seedStats();

describe("ruleInsights", () => {
  it("produces 1–5 items that all pass the validator on the demo seed", () => {
    const items = ruleInsights(stats);
    expect(items.length).toBeGreaterThanOrEqual(3);
    expect(items.length).toBeLessThanOrEqual(5);
    const { problems } = validateInsights(items, stats);
    expect(problems).toEqual([]);
  });

  it("finds the planted patterns: tilt after two losses, London/Overlap beat Asia", () => {
    const items = ruleInsights(stats);
    const metrics = items.map((i) => i.metric);
    expect(metrics).toContain("behaviour.afterTwoLosses.winRate");
    const session = items.find((i) => i.metric.startsWith("sessions."));
    expect(session?.metric).toMatch(/^sessions\.(London|Overlap)\.winRate$/);
    expect(session?.body).toContain("Asia");
  });

  it("returns a single 'not enough data' item under 10 trades", () => {
    const few = seedStats(6);
    const items = ruleInsights(few);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ severity: "info", metric: "summary.trades" });
    expect(validateInsights(items, few).problems).toEqual([]);
  });

  it("never cites a group with fewer than 10 trades", () => {
    for (const item of ruleInsights(seedStats(60))) {
      const [kind, key] = item.metric.split(".");
      if (kind === "sessions" || kind === "weekdays" || kind === "assets") {
        const group = (seedStats(60)[kind] as Record<string, { trades: number }>)[key!];
        expect(group!.trades).toBeGreaterThanOrEqual(10);
      }
    }
  });
});

describe("validateInsights", () => {
  const ok = {
    title: "London is strong",
    body: "Your London win rate is the highest of all sessions.",
    severity: "good",
    metric: "sessions.London.winRate",
  };

  it("accepts a valid list", () => {
    expect(validateInsights([ok], stats)).toEqual({ items: [ok], problems: [] });
  });

  it("rejects bad shapes: empty, too many, wrong severity, missing fields", () => {
    expect(validateInsights([], stats).problems[0]?.kind).toBe("shape");
    expect(validateInsights(Array(6).fill(ok), stats).problems[0]?.kind).toBe("shape");
    const bad = validateInsights([{ ...ok, severity: "critical" }], stats);
    expect(bad.problems[0]).toMatchObject({ kind: "shape", index: 0 });
    expect(validateInsights({ items: [ok] }, stats).problems[0]?.kind).toBe("shape");
  });

  it("rejects metrics that are not in the payload", () => {
    const res = validateInsights([{ ...ok, metric: "sessions.Tokyo.winRate" }], stats);
    expect(res.problems).toEqual([
      { index: 0, kind: "unknown_metric", metric: "sessions.Tokyo.winRate" },
    ]);
  });

  it("rejects buy/sell advice but not words like 'longest' or 'shortest'", () => {
    const advice = validateInsights(
      [{ ...ok, body: "You should buy EUR/USD during London." }],
      stats,
    );
    expect(advice.problems).toEqual([{ index: 0, kind: "advice", text: "buy" }]);
    expect(
      validateInsights([{ ...ok, body: "Go long only in London from now on." }], stats).problems[0]
        ?.kind,
    ).toBe("advice");
    const fine = validateInsights(
      [{ ...ok, body: "Your longest losing streak was the shortest this month." }],
      stats,
    );
    expect(fine.problems).toEqual([]);
  });
});
