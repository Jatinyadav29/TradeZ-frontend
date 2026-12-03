import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { fakeClerk, TEST_DEMO_SECRET } from "../helpers.js";
import { MemoryCache, setCache } from "../../src/lib/cache.js";
import { InsightModel } from "../../src/models/Insight.js";
import { seedDemo } from "../../src/services/demo.service.js";
import { RETRY_AFTER_FAILURE_MS } from "../../src/services/insights.service.js";
import type { GenerationResult, InsightGenerator } from "../../src/insights/llm.js";
import type { InsightStats } from "../../src/insights/stats.js";

const A = "Bearer clerk:alice";
const B = "Bearer clerk:bob";

const good = [
  {
    title: "London carries your results",
    body: "Your London session has the highest win rate in the journal.",
    severity: "good",
    metric: "sessions.London.winRate",
  },
  {
    title: "Profit factor above one",
    body: "Winners bring in more than losers cost across your trades.",
    severity: "info",
    metric: "summary.profitFactor",
  },
  {
    title: "Watch the losing streaks",
    body: "Your longest losing streak is worth reviewing in the journal.",
    severity: "warning",
    metric: "behaviour.longestLossStreak",
  },
];

type Reply = unknown[] | null | Error;

/** Scripted generator: returns the replies in order (the last one repeats). Records every call. */
function scripted(...replies: Reply[]) {
  const calls: { stats: InsightStats; feedback?: string }[] = [];
  const gen: InsightGenerator = {
    model: "fake-model",
    async generate(stats, feedback) {
      calls.push({ stats, feedback });
      const r = replies[Math.min(calls.length - 1, replies.length - 1)];
      if (r instanceof Error) throw r;
      const out: GenerationResult = {
        items: r,
        model: "fake-model",
        usage: { inputTokens: 1000, outputTokens: 200, costUsd: 0.008 },
        stopReason: "end_turn",
      };
      return out;
    },
  };
  return { gen, calls };
}

let clock = new Date("2026-12-03T12:00:00Z");
function app(generator: InsightGenerator | null, dailyLimit = 5) {
  return createApp({
    verifyClerkToken: fakeClerk,
    demoSecret: TEST_DEMO_SECRET,
    corsOrigins: ["http://localhost:5173"],
    rateLimit: false,
    insights: { generator, dailyLimit, now: () => clock },
  });
}

async function addTrades(a: ReturnType<typeof app>, auth: string, n: number, offset = 0) {
  for (let i = 0; i < n; i++) {
    const win = (i + offset) % 3 !== 0;
    const day = String(1 + ((i + offset) % 27)).padStart(2, "0");
    await request(a)
      .post("/api/v1/trades")
      .set("Authorization", auth)
      .send({
        symbol: "EUR/USD",
        assetClass: "forex",
        side: "long",
        entryPrice: 1.1,
        exitPrice: win ? 1.102 : 1.099,
        qty: 10_000,
        stopLoss: 1.099,
        openedAt: `2026-04-${day}T09:00:00Z`,
        closedAt: `2026-04-${day}T10:00:00Z`,
      })
      .expect(201);
  }
}

const get = (a: ReturnType<typeof app>, auth: string, q = "") =>
  request(a).get(`/api/v1/insights${q}`).set("Authorization", auth);

beforeEach(() => {
  setCache(new MemoryCache());
  clock = new Date("2026-12-03T12:00:00Z");
});

describe("GET /insights", () => {
  it("under 10 trades: one 'not enough data' item, no LLM call", async () => {
    const { gen, calls } = scripted(good);
    const a = app(gen);
    await addTrades(a, A, 3);
    const res = await get(a, A).expect(200);
    expect(res.body).toMatchObject({ source: "rules", reason: "few_trades", tradeCount: 3 });
    expect(res.body.items).toHaveLength(1);
    expect(calls).toHaveLength(0);
  });

  it("no key: rule-based insights, nothing stored", async () => {
    const a = app(null);
    await addTrades(a, A, 12);
    const res = await get(a, A).expect(200);
    expect(res.body).toMatchObject({ source: "rules", reason: "no_key", model: null });
    expect(res.body.items.length).toBeGreaterThanOrEqual(1);
    expect(await InsightModel.countDocuments()).toBe(0);
  });

  it("AI result is stored and reused for the same stats hash; a new trade regenerates", async () => {
    const { gen, calls } = scripted(good);
    const a = app(gen);
    await addTrades(a, A, 12);

    const first = await get(a, A).expect(200);
    expect(first.headers["x-cache"]).toBe("MISS");
    expect(first.body).toMatchObject({
      source: "ai",
      reason: null,
      model: "fake-model",
      promptVersion: "insights-v1",
      tradeCount: 12,
      items: good,
    });
    const second = await get(a, A).expect(200);
    expect(second.headers["x-cache"]).toBe("HIT");
    expect(second.body.items).toEqual(good);
    expect(calls).toHaveLength(1);

    const doc = await InsightModel.findOne().lean();
    expect(doc).toMatchObject({ source: "ai", llmCalls: 1, model: "fake-model" });
    expect(doc!.usage).toMatchObject({ inputTokens: 1000, outputTokens: 200, costUsd: 0.008 });
    expect(doc!.latencyMs).toBeGreaterThanOrEqual(0);

    await addTrades(a, A, 1, 12);
    const third = await get(a, A).expect(200);
    expect(third.headers["x-cache"]).toBe("MISS");
    expect(third.body.tradeCount).toBe(13);
    expect(calls).toHaveLength(2);
  });

  it("sends only the stats payload: no trade rows, prices or identity", async () => {
    const { gen, calls } = scripted(good);
    const a = app(gen);
    await addTrades(a, A, 12);
    await get(a, A).expect(200);
    const sent = JSON.stringify(calls[0]!.stats);
    expect(Object.keys(calls[0]!.stats).sort()).toEqual([
      "assets",
      "behaviour",
      "sessions",
      "summary",
      "weekdays",
    ]);
    for (const leak of ["entryPrice", "1.102", "alice", "@test.dev", "openedAt", "userId"]) {
      expect(sent).not.toContain(leak);
    }
  });

  it("invalid output → one retry with the problems as feedback → AI result", async () => {
    const bad = [{ ...good[0], metric: "sessions.Tokyo.winRate" }, good[1], good[2]];
    const { gen, calls } = scripted(bad, good);
    const a = app(gen);
    await addTrades(a, A, 12);
    const res = await get(a, A).expect(200);
    expect(res.body.source).toBe("ai");
    expect(calls).toHaveLength(2);
    expect(calls[0]!.feedback).toBeUndefined();
    expect(calls[1]!.feedback).toContain('metric "sessions.Tokyo.winRate"');
    const doc = await InsightModel.findOne().lean();
    expect(doc!.llmCalls).toBe(2);
    expect(doc!.usage!.inputTokens).toBe(2000);
  });

  it("invalid twice → rules (invalid_output), reused for an hour, then the model is tried again", async () => {
    const advice = [{ ...good[0], body: "You should buy EUR/USD in London every day." }];
    const { gen, calls } = scripted(advice, null, good);
    const a = app(gen);
    await addTrades(a, A, 12);

    const res = await get(a, A).expect(200);
    expect(res.body).toMatchObject({ source: "rules", reason: "invalid_output" });
    expect(calls).toHaveLength(2);
    expect(calls[1]!.feedback).toContain("trading advice");

    clock = new Date(clock.getTime() + RETRY_AFTER_FAILURE_MS - 1000);
    const hit = await get(a, A).expect(200);
    expect(hit.headers["x-cache"]).toBe("HIT");
    // Same body as the fresh fallback: the stored attempted model is not exposed on a rules result.
    expect(hit.body).toMatchObject({
      source: "rules",
      reason: "invalid_output",
      model: null,
      promptVersion: null,
    });
    expect(calls).toHaveLength(2);

    clock = new Date(clock.getTime() + 2000);
    const retried = await get(a, A).expect(200);
    expect(retried.body.source).toBe("ai");
    expect(calls).toHaveLength(3);
  });

  it("API error → rules (llm_error), the card still works", async () => {
    const { gen } = scripted(new Error("overloaded"));
    const a = app(gen);
    await addTrades(a, A, 12);
    const res = await get(a, A).expect(200);
    expect(res.body).toMatchObject({ source: "rules", reason: "llm_error", model: null });
    expect(res.body.items.length).toBeGreaterThanOrEqual(1);
  });

  it("a stored failure is not reused once the key is removed: reason is no_key", async () => {
    const { gen } = scripted(new Error("overloaded"));
    await addTrades(app(gen), A, 12);
    expect((await get(app(gen), A).expect(200)).body.reason).toBe("llm_error");
    const res = await get(app(null), A).expect(200);
    expect(res.headers["x-cache"]).toBe("MISS");
    expect(res.body).toMatchObject({ source: "rules", reason: "no_key", model: null });
  });

  it("daily cap: generations beyond the limit fall back to rules", async () => {
    const { gen, calls } = scripted(good);
    const a = app(gen, 1);
    await addTrades(a, A, 12);
    expect((await get(a, A).expect(200)).body.source).toBe("ai");
    await addTrades(a, A, 1, 12);
    const capped = await get(a, A).expect(200);
    expect(capped.body).toMatchObject({ source: "rules", reason: "daily_limit" });
    expect(calls).toHaveLength(1);

    clock = new Date(clock.getTime() + 24 * 3600_000 + 1000);
    expect((await get(a, A).expect(200)).body.source).toBe("ai");
    expect(calls).toHaveLength(2);
  });

  it("parallel requests for the same stats share one generation", async () => {
    const { gen, calls } = scripted(good);
    const a = app(gen);
    await addTrades(a, A, 12);
    await get(a, A).expect(200); // warm analytics so all parallel requests reach the generator together
    await InsightModel.deleteMany({});
    calls.length = 0;
    const all = await Promise.all(Array.from({ length: 5 }, () => get(a, A)));
    for (const r of all) expect(r.body.source).toBe("ai");
    expect(calls).toHaveLength(1);
    expect(await InsightModel.countDocuments()).toBe(1);
  });

  it("is scoped to the caller: another user's account id is 404", async () => {
    const { gen } = scripted(good);
    const a = app(gen);
    await addTrades(a, A, 12);
    const aliceAccount = (await get(a, A).expect(200)).body.accountId;
    await request(a).get("/api/v1/me").set("Authorization", B).expect(200);
    await get(a, B, `?accountId=${aliceAccount}`).expect(404);
    const bobs = await get(a, B).expect(200);
    expect(bobs.body).toMatchObject({ tradeCount: 0, reason: "few_trades" });
  });

  it("works for the read-only demo user", async () => {
    const { gen, calls } = scripted(good);
    const a = app(gen);
    await seedDemo({ count: 200, endDate: new Date("2026-11-30T00:00:00Z") });
    const s = await request(a).post("/api/v1/demo/session").expect(201);
    const res = await get(a, `Bearer ${s.body.token}`).expect(200);
    expect(res.body).toMatchObject({ source: "ai", tradeCount: 200 });
    expect(calls).toHaveLength(1);
  });
});
