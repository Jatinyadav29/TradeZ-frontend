import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { testApp } from "../helpers.js";
import { seedDemo } from "../../src/services/demo.service.js";
import { generateDemoTrades } from "../../src/lib/seed-data.js";
import { computePnl, computeRMultiple } from "../../src/lib/derive.js";
import { MemoryCache, setCache } from "../../src/lib/cache.js";
import { collectInsightStats } from "../../src/services/insights.service.js";
import { behaviourStats } from "../../src/insights/stats.js";
import { UserModel } from "../../src/models/User.js";

const app = testApp();
const END = new Date("2026-11-30T00:00:00Z");
const COUNT = 600;

beforeEach(() => setCache(new MemoryCache()));

describe("insight stats payload", () => {
  it("matches a plain-JS reference on the seeded dataset and hashes stably", async () => {
    await seedDemo({ count: COUNT, endDate: END });
    const demo = await UserModel.findOne({ isDemo: true }).lean();
    const userId = demo!._id;

    const ref = generateDemoTrades({ count: COUNT, endDate: END })
      .sort((a, b) => a.closedAt.getTime() - b.closedAt.getTime())
      .map((t) => {
        const pnl = computePnl(t);
        return { pnl, r: computeRMultiple(pnl, t.entryPrice, t.qty, t.stopLoss) };
      });
    const b = behaviourStats(ref);
    const r2 = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);

    const first = await collectInsightStats(userId);
    expect(first.tradeCount).toBe(COUNT);
    expect(first.stats.behaviour).toEqual({
      ...b,
      avgRWinners: r2(b.avgRWinners),
      avgRLosers: r2(b.avgRLosers),
      afterLoss: { ...b.afterLoss, winRate: r2(b.afterLoss.winRate) },
      afterTwoLosses: { ...b.afterTwoLosses, winRate: r2(b.afterTwoLosses.winRate) },
    });
    expect(Object.keys(first.stats.sessions).sort()).toEqual(
      expect.arrayContaining(["Asia", "London"]),
    );

    // Cold cache, same data → same hash.
    setCache(new MemoryCache());
    const again = await collectInsightStats(userId);
    expect(again.hash).toBe(first.hash);
  });

  it("hash changes when the user's trades change, and stays scoped to the user", async () => {
    const auth = "Bearer clerk:alice";
    const add = (over: Record<string, unknown>) =>
      request(app)
        .post("/api/v1/trades")
        .set("Authorization", auth)
        .send({
          symbol: "EUR/USD",
          assetClass: "forex",
          side: "long",
          entryPrice: 1.1,
          exitPrice: 1.101,
          qty: 10_000,
          stopLoss: 1.099,
          openedAt: "2026-04-01T08:15:00Z",
          closedAt: "2026-04-01T10:00:00Z",
          ...over,
        })
        .expect(201);
    await add({});
    await request(app).get("/api/v1/me").set("Authorization", "Bearer clerk:bob").expect(200);
    const alice = await UserModel.findOne({ clerkId: "alice" }).lean();
    const bob = await UserModel.findOne({ clerkId: "bob" }).lean();

    const before = await collectInsightStats(alice!._id);
    expect(before.tradeCount).toBe(1);
    expect((await collectInsightStats(bob!._id)).tradeCount).toBe(0);

    await add({ exitPrice: 1.098 });
    const after = await collectInsightStats(alice!._id);
    expect(after.tradeCount).toBe(2);
    expect(after.hash).not.toBe(before.hash);
    expect(after.stats.behaviour.currentStreak).toBe(-1);
  });
});
