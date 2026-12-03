import { describe, expect, it } from "vitest";
import { MemoryMarketStore } from "../../src/market/store.js";
import {
  downsample,
  listCalendar,
  listQuotes,
  SPARKLINE_POINTS,
} from "../../src/services/market.service.js";

const WED = Date.parse("2026-12-02T15:00:00Z");

describe("downsample", () => {
  it("keeps short series and the first/last point of long ones", () => {
    expect(downsample([1, 2, 3])).toEqual([1, 2, 3]);
    const long = Array.from({ length: 168 }, (_, i) => i);
    const d = downsample(long);
    expect(d).toHaveLength(SPARKLINE_POINTS);
    expect(d[0]).toBe(0);
    expect(d[d.length - 1]).toBe(167);
  });
});

describe("listQuotes", () => {
  it("returns every catalog symbol of a class with status and sparkline", async () => {
    const store = new MemoryMarketStore();
    await store.putQuote({
      symbol: "BTC/USD",
      price: 50_000,
      change: -10,
      changePercent: -0.02,
      ts: WED - 500,
      receivedAt: WED - 400,
      source: "binance",
    });
    await store.putCandles({
      symbol: "BTC/USD",
      intervalMs: 3_600_000,
      from: 0,
      closes: [1, 2, 3],
      updatedAt: WED,
    });
    const { items, serverTime } = await listQuotes(store, 15, "crypto", WED);
    expect(serverTime).toBe(WED);
    expect(items.map((i) => i.symbol)).toEqual(["BTC/USD", "ETH/USD", "SOL/USD"]);
    expect(items[0]).toMatchObject({
      price: 50_000,
      status: "live",
      staleAfterMs: 120_000,
      sparkline: [1, 2, 3],
      decimals: 2,
    });
    expect(items[1]).toMatchObject({ price: null, status: "unavailable", sparkline: [] });
  });
  it("without a class lists all 11 instruments", async () => {
    expect((await listQuotes(new MemoryMarketStore(), 15)).items).toHaveLength(11);
  });
});

describe("listCalendar", () => {
  const event = (id: string, at: string) => ({
    id,
    title: id,
    currency: "USD",
    impact: "High" as const,
    at,
    actual: null,
    forecast: "1%",
    previous: null,
  });

  it("is unavailable when nothing was fetched", async () => {
    const r = await listCalendar(new MemoryMarketStore(), "week", "Asia/Kolkata", WED);
    expect(r).toMatchObject({ status: "unavailable", items: [] });
  });

  it("adds local date/time in the user's timezone and filters today", async () => {
    const store = new MemoryMarketStore();
    await store.putCalendar({
      fetchedAt: WED,
      source: "forexfactory",
      events: [
        event("a", "2026-12-02T13:30:00.000Z"), // 19:00 IST Wed
        event("b", "2026-12-02T19:00:00.000Z"), // 00:30 IST Thu
      ],
    });
    const week = await listCalendar(store, "week", "Asia/Kolkata", WED);
    expect(week).toMatchObject({
      today: "2026-12-02",
      tomorrow: "2026-12-03",
      timezone: "Asia/Kolkata",
      status: "ok",
    });
    expect(week.items.map((e) => [e.id, e.localDate, e.localTime])).toEqual([
      ["a", "2026-12-02", "19:00"],
      ["b", "2026-12-03", "00:30"],
    ]);
    const today = await listCalendar(store, "today", "Asia/Kolkata", WED);
    expect(today.items.map((e) => e.id)).toEqual(["a"]);
    // Same instant in New York: both events fall on Wednesday.
    const ny = await listCalendar(store, "today", "America/New_York", WED);
    expect(ny.items.map((e) => e.id)).toEqual(["a", "b"]);
  });
});
