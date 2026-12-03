import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { MemoryMarketStore } from "../../src/market/store.js";
import { UserModel } from "../../src/models/User.js";
import { fakeClerk, TEST_DEMO_SECRET } from "../helpers.js";

function appWith(store = new MemoryMarketStore()) {
  return {
    store,
    app: createApp({
      verifyClerkToken: fakeClerk,
      demoSecret: TEST_DEMO_SECRET,
      corsOrigins: ["http://localhost:5173"],
      rateLimit: false,
      market: { store, pollMinutes: 15 },
    }),
  };
}

describe("GET /market/quotes", () => {
  it("needs auth", async () => {
    const { app } = appWith();
    expect((await request(app).get("/api/v1/market/quotes")).status).toBe(401);
  });

  it("serves the store's quotes for a class, never calling a provider", async () => {
    const { app, store } = appWith();
    const now = Date.now();
    await store.putQuote({
      symbol: "ETH/USD",
      price: 1550.5,
      change: -5,
      changePercent: -0.3,
      ts: now,
      receivedAt: now,
      source: "binance",
    });
    const res = await request(app)
      .get("/api/v1/market/quotes?class=crypto")
      .set("Authorization", "Bearer clerk:mk1");
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: { symbol: string }) => i.symbol)).toEqual([
      "BTC/USD",
      "ETH/USD",
      "SOL/USD",
    ]);
    expect(res.body.items[1]).toMatchObject({ price: 1550.5, status: "live" });
    expect(res.body.items[0]).toMatchObject({ price: null, status: "unavailable" });
  });

  it("rejects an unknown class", async () => {
    const { app } = appWith();
    const res = await request(app)
      .get("/api/v1/market/quotes?class=bonds")
      .set("Authorization", "Bearer clerk:mk2");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("GET /market/calendar", () => {
  it("uses the user's timezone for local dates", async () => {
    const { app, store } = appWith();
    await store.putCalendar({
      fetchedAt: Date.now(),
      source: "forexfactory",
      events: [
        {
          id: "x",
          title: "CPI",
          currency: "USD",
          impact: "High",
          at: "2026-12-02T19:00:00.000Z",
          actual: null,
          forecast: null,
          previous: null,
        },
      ],
    });
    // First call creates the user (default Asia/Kolkata); switch to New York.
    await request(app).get("/api/v1/me").set("Authorization", "Bearer clerk:mk3");
    await UserModel.updateOne(
      { clerkId: "mk3" },
      { $set: { "settings.timezone": "America/New_York" } },
    );
    const res = await request(app)
      .get("/api/v1/market/calendar")
      .set("Authorization", "Bearer clerk:mk3");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ timezone: "America/New_York", status: "ok" });
    expect(res.body.items[0]).toMatchObject({ localDate: "2026-12-02", localTime: "14:00" });
  });

  it("reports unavailable before the first fetch", async () => {
    const { app } = appWith();
    const res = await request(app)
      .get("/api/v1/market/calendar?range=today")
      .set("Authorization", "Bearer clerk:mk4");
    expect(res.body).toMatchObject({ status: "unavailable", items: [] });
  });
});
