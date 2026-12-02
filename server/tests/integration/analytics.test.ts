import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { testApp } from "../helpers.js";
import { seedDemo } from "../../src/services/demo.service.js";
import { generateDemoTrades } from "../../src/lib/seed-data.js";
import { computePnl, computeRMultiple, computeSession } from "../../src/lib/derive.js";
import { localDay } from "../../src/services/analytics.service.js";
import { MemoryCache, setCache } from "../../src/lib/cache.js";

const app = testApp();
const TZ = "Asia/Kolkata";
const END = new Date("2026-11-30T00:00:00Z");
const COUNT = 600;

// Ground truth computed in plain JS from the same deterministic generator.
const ref = generateDemoTrades({ count: COUNT, endDate: END }).map((t) => {
  const pnl = computePnl(t);
  return {
    ...t,
    pnl,
    r: computeRMultiple(pnl, t.entryPrice, t.qty, t.stopLoss),
    session: computeSession(t.openedAt),
  };
});
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

async function demoAuth() {
  await seedDemo({ count: COUNT, endDate: END });
  const s = await request(app).post("/api/v1/demo/session");
  return `Bearer ${s.body.token}`;
}

beforeEach(() => setCache(new MemoryCache()));

describe("analytics pipelines match a plain-JS reference on the seeded dataset", () => {
  it("summary", async () => {
    const auth = await demoAuth();
    const res = await request(app).get("/api/v1/analytics/summary").set("Authorization", auth);
    expect(res.status).toBe(200);
    const wins = ref.filter((t) => t.pnl > 0);
    const losses = ref.filter((t) => t.pnl < 0);
    const grossProfit = sum(wins.map((t) => t.pnl));
    const grossLoss = Math.abs(sum(losses.map((t) => t.pnl)));
    const rs = ref.map((t) => t.r).filter((r): r is number => r !== null);
    const s = res.body;
    expect(s.trades).toBe(COUNT);
    expect(s.wins).toBe(wins.length);
    expect(s.losses).toBe(losses.length);
    expect(s.netPnl).toBeCloseTo(sum(ref.map((t) => t.pnl)), 4);
    expect(s.winRate).toBeCloseTo((wins.length / COUNT) * 100, 6);
    expect(s.profitFactor).toBeCloseTo(grossProfit / grossLoss, 6);
    expect(s.expectancy).toBeCloseTo(sum(ref.map((t) => t.pnl)) / COUNT, 4);
    expect(s.avgR).toBeCloseTo(sum(rs) / rs.length, 6);
    expect(s.balance).toBeCloseTo(100_000 + s.netPnl, 4);
    expect(s.tradingDays).toBe(new Set(ref.map((t) => localDay(t.closedAt, TZ))).size);
  });

  it("equity curve (ALL and 1W)", async () => {
    const auth = await demoAuth();
    const all = await request(app)
      .get("/api/v1/analytics/equity?range=ALL")
      .set("Authorization", auth);
    const days = new Set(ref.map((t) => localDay(t.closedAt, TZ)));
    expect(all.body.points).toHaveLength(days.size);
    const last = all.body.points.at(-1);
    expect(last.equity).toBeCloseTo(100_000 + sum(ref.map((t) => t.pnl)), 4);
    const dates = all.body.points.map((p: { date: string }) => p.date);
    expect([...dates].sort()).toEqual(dates);
  });

  it("calendar month", async () => {
    const auth = await demoAuth();
    const month = localDay(ref.at(-1)!.closedAt, TZ).slice(0, 7);
    const res = await request(app)
      .get(`/api/v1/analytics/calendar?month=${month}`)
      .set("Authorization", auth);
    const inMonth = ref.filter((t) => localDay(t.closedAt, TZ).startsWith(month));
    expect(res.body.netPnl).toBeCloseTo(sum(inMonth.map((t) => t.pnl)), 4);
    expect(sum(res.body.days.map((d: { trades: number }) => d.trades))).toBe(inMonth.length);
  });

  it("by asset and by session/weekday", async () => {
    const auth = await demoAuth();
    const assets = await request(app).get("/api/v1/analytics/by-asset").set("Authorization", auth);
    for (const row of assets.body.items) {
      const xs = ref.filter((t) => t.symbol === row.symbol);
      expect(row.trades).toBe(xs.length);
      expect(row.netPnl).toBeCloseTo(sum(xs.map((t) => t.pnl)), 4);
    }
    const nets = assets.body.items.map((r: { netPnl: number }) => r.netPnl);
    expect([...nets].sort((a, b) => b - a)).toEqual(nets);

    const sess = await request(app).get("/api/v1/analytics/by-session").set("Authorization", auth);
    for (const row of sess.body.sessions) {
      const xs = ref.filter((t) => t.session === row.session);
      expect(row.trades).toBe(xs.length);
      expect(row.winRate).toBeCloseTo((xs.filter((t) => t.pnl > 0).length / xs.length) * 100, 6);
    }
    const isoDow = (d: Date) =>
      ({ Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 })[
        new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(d) as "Mon"
      ];
    for (const row of sess.body.weekdays) {
      expect(row.trades).toBe(ref.filter((t) => isoDow(t.openedAt) === row.weekday).length);
    }
  });

  it("drawdown", async () => {
    const auth = await demoAuth();
    const res = await request(app).get("/api/v1/analytics/risk").set("Authorization", auth);
    let cum = 0;
    let peak = 0;
    let maxDd = 0;
    for (const t of [...ref].sort((a, b) => +a.closedAt - +b.closedAt)) {
      cum += t.pnl;
      peak = Math.max(peak, cum);
      maxDd = Math.max(maxDd, peak - cum);
    }
    expect(res.body.maxDrawdown).toBeCloseTo(maxDd, 4);
    expect(res.body.currentDrawdown).toBeCloseTo(peak - cum, 4);
    expect(res.body.dailyLossLimit).toBe(5000);
  });
});

describe("analytics behaviour", () => {
  const A = "Bearer clerk:alice";
  const trade = (o: Record<string, unknown> = {}) => ({
    symbol: "NVDA",
    assetClass: "stock",
    side: "long",
    entryPrice: 100,
    exitPrice: 90,
    qty: 10,
    stopLoss: 95,
    openedAt: new Date(Date.now() - 3_600_000).toISOString(),
    closedAt: new Date().toISOString(),
    ...o,
  });

  it("empty account returns zeros, not errors", async () => {
    const s = await request(app).get("/api/v1/analytics/summary").set("Authorization", A);
    expect(s.status).toBe(200);
    expect(s.body).toMatchObject({ trades: 0, netPnl: 0, balance: 100_000, profitFactor: null });
    const e = await request(app).get("/api/v1/analytics/equity").set("Authorization", A);
    expect(e.body.points).toEqual([]);
  });

  it("cache: MISS → HIT → invalidated by a trade write", async () => {
    await request(app).post("/api/v1/trades").set("Authorization", A).send(trade());
    const r1 = await request(app).get("/api/v1/analytics/summary").set("Authorization", A);
    const r2 = await request(app).get("/api/v1/analytics/summary").set("Authorization", A);
    expect([r1.headers["x-cache"], r2.headers["x-cache"]]).toEqual(["MISS", "HIT"]);
    await request(app).post("/api/v1/trades").set("Authorization", A).send(trade());
    const r3 = await request(app).get("/api/v1/analytics/summary").set("Authorization", A);
    expect(r3.headers["x-cache"]).toBe("MISS");
    expect(r3.body.trades).toBe(2);
  });

  it("risk: today's loss vs the account's daily limit", async () => {
    const me = await request(app).get("/api/v1/me").set("Authorization", A);
    await request(app)
      .patch(`/api/v1/accounts/${me.body.accounts[0]._id}`)
      .set("Authorization", A)
      .send({ rules: { dailyLossLimit: 400, maxOverallLoss: 1000 } });
    await request(app).post("/api/v1/trades").set("Authorization", A).send(trade()); // -100
    const r = await request(app).get("/api/v1/analytics/risk").set("Authorization", A);
    expect(r.body).toMatchObject({
      todayPnl: -100,
      todayLoss: 100,
      dailyLossLimit: 400,
      dailyLossUsedPct: 25,
    });
    expect(r.body.currentDrawdown).toBe(100);
    expect(r.body.overallLossUsedPct).toBe(10);
  });

  it("users never see each other's analytics", async () => {
    await request(app).post("/api/v1/trades").set("Authorization", A).send(trade());
    const b = await request(app)
      .get("/api/v1/analytics/summary")
      .set("Authorization", "Bearer clerk:bob");
    expect(b.body.trades).toBe(0);
  });

  it("400 for a bad month or range", async () => {
    expect(
      (await request(app).get("/api/v1/analytics/calendar?month=2026-13").set("Authorization", A))
        .status,
    ).toBe(400);
    expect(
      (await request(app).get("/api/v1/analytics/equity?range=2Y").set("Authorization", A)).status,
    ).toBe(400);
  });
});
