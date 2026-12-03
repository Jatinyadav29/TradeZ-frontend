import { describe, expect, it } from "vitest";
import { CATALOG, instrument, instrumentsOf, isCatalogSymbol } from "../../src/market/catalog.js";
import { isMarketOpen, newYorkClock } from "../../src/market/hours.js";
import { polledStaleMs, quoteStatus, STREAM_STALE_MS } from "../../src/market/status.js";
import {
  MemoryMarketStore,
  RedisMarketStore,
  KEYS,
  type RedisLike,
} from "../../src/market/store.js";
import type { Quote } from "../../src/market/types.js";

const quote = (symbol: string, over: Partial<Quote> = {}): Quote => ({
  symbol,
  price: 100,
  change: 1,
  changePercent: 1,
  ts: 1_000,
  receivedAt: 1_000,
  source: "binance",
  ...over,
});

describe("catalog", () => {
  it("has unique symbols and every class", () => {
    expect(new Set(CATALOG.map((i) => i.symbol)).size).toBe(CATALOG.length);
    expect(instrumentsOf("crypto").length).toBeGreaterThan(0);
    expect(instrumentsOf("forex").length).toBeGreaterThan(0);
    expect(instrumentsOf("indices").length).toBeGreaterThan(0);
  });
  it("labels index proxies as ETFs, never as the index (ADR-26)", () => {
    for (const i of instrumentsOf("indices")) expect(i.name).toMatch(/ETF/);
  });
  it("looks symbols up", () => {
    expect(instrument("BTC/USD")?.providerSymbol).toBe("BTCUSDT");
    expect(isCatalogSymbol("DOGE/USD")).toBe(false);
  });
});

describe("market hours (New York clock, DST-aware)", () => {
  it("reads the New York clock in summer and winter", () => {
    // 2026-07-01 13:30 UTC = 09:30 EDT (Wednesday); 2026-12-02 14:30 UTC = 09:30 EST (Wednesday)
    expect(newYorkClock(new Date("2026-07-01T13:30:00Z"))).toEqual({ day: 3, minutes: 570 });
    expect(newYorkClock(new Date("2026-12-02T14:30:00Z"))).toEqual({ day: 3, minutes: 570 });
  });
  it("US ETFs trade 09:30–16:00 New York on weekdays", () => {
    expect(isMarketOpen("indices", new Date("2026-12-02T14:29:00Z"))).toBe(false);
    expect(isMarketOpen("indices", new Date("2026-12-02T14:30:00Z"))).toBe(true);
    expect(isMarketOpen("indices", new Date("2026-12-02T20:59:00Z"))).toBe(true);
    expect(isMarketOpen("indices", new Date("2026-12-02T21:00:00Z"))).toBe(false);
    expect(isMarketOpen("indices", new Date("2026-12-05T16:00:00Z"))).toBe(false); // Saturday
  });
  it("forex runs Sunday 17:00 → Friday 17:00 New York", () => {
    expect(isMarketOpen("forex", new Date("2026-12-04T21:59:00Z"))).toBe(true); // Fri 16:59 EST
    expect(isMarketOpen("forex", new Date("2026-12-04T22:00:00Z"))).toBe(false); // Fri 17:00 EST
    expect(isMarketOpen("forex", new Date("2026-12-05T12:00:00Z"))).toBe(false); // Saturday
    expect(isMarketOpen("forex", new Date("2026-12-06T21:59:00Z"))).toBe(false); // Sun 16:59
    expect(isMarketOpen("forex", new Date("2026-12-06T22:00:00Z"))).toBe(true); // Sun 17:00
  });
  it("crypto never closes", () => {
    expect(isMarketOpen("crypto", new Date("2026-12-05T12:00:00Z"))).toBe(true);
  });
});

describe("quoteStatus", () => {
  const btc = instrument("BTC/USD")!;
  const eur = instrument("EUR/USD")!;
  const wed = Date.parse("2026-12-02T15:00:00Z");

  it("is unavailable without a quote", () => {
    expect(quoteStatus(btc, undefined, 15, wed)).toBe("unavailable");
  });
  it("crypto is live until 2 minutes of silence, then stale", () => {
    expect(quoteStatus(btc, quote("BTC/USD", { receivedAt: wed - 1000 }), 15, wed)).toBe("live");
    expect(
      quoteStatus(btc, quote("BTC/USD", { receivedAt: wed - STREAM_STALE_MS - 1 }), 15, wed),
    ).toBe("stale");
  });
  it("polled quotes are delayed, stale after two missed polls + 5 min", () => {
    const q = (age: number) => quote("EUR/USD", { source: "twelvedata", receivedAt: wed - age });
    expect(quoteStatus(eur, q(10 * 60_000), 15, wed)).toBe("delayed");
    expect(quoteStatus(eur, q(polledStaleMs(15) + 1), 15, wed)).toBe("stale");
  });
  it("a closed market says closed, not stale", () => {
    const sat = Date.parse("2026-12-05T12:00:00Z");
    expect(quoteStatus(eur, quote("EUR/USD", { receivedAt: sat - 86_400_000 }), 15, sat)).toBe(
      "closed",
    );
  });
});

describe("MemoryMarketStore", () => {
  it("stores latest quotes and fans them out until unsubscribed", async () => {
    const store = new MemoryMarketStore();
    const seen: string[] = [];
    const off = store.subscribe((q) => seen.push(`${q.symbol}@${q.price}`));
    await store.putQuote(quote("BTC/USD", { price: 1 }));
    await store.putQuote(quote("BTC/USD", { price: 2 }));
    off();
    await store.putQuote(quote("BTC/USD", { price: 3 }));
    expect(seen).toEqual(["BTC/USD@1", "BTC/USD@2"]);
    const got = await store.getQuotes(["BTC/USD", "ETH/USD"]);
    expect(got.get("BTC/USD")?.price).toBe(3);
    expect(got.has("ETH/USD")).toBe(false);
  });
  it("keeps candles and the calendar", async () => {
    const store = new MemoryMarketStore();
    await store.putCandles({
      symbol: "BTC/USD",
      intervalMs: 3_600_000,
      from: 0,
      closes: [1, 2],
      updatedAt: 5,
    });
    await store.putCalendar({ events: [], fetchedAt: 1, source: "test" });
    expect((await store.getCandles(["BTC/USD"])).get("BTC/USD")?.closes).toEqual([1, 2]);
    expect((await store.getCalendar())?.source).toBe("test");
  });
});

/** In-memory stand-in for two ioredis connections sharing one server. */
function fakeRedisPair() {
  const data = new Map<string, string>();
  const subscribers: ((channel: string, message: string) => void)[] = [];
  const make = (): RedisLike & { ttl: Map<string, number> } => {
    const ttl = new Map<string, number>();
    let onMessage: ((c: string, m: string) => void) | undefined;
    return {
      ttl,
      get: async (k) => data.get(k) ?? null,
      mget: async (...ks) => ks.map((k) => data.get(k) ?? null),
      set: async (k, v, _mode, s) => {
        data.set(k, v);
        ttl.set(k, s);
        return "OK";
      },
      publish: async (c, m) => {
        subscribers.forEach((fn) => fn(c, m));
        return subscribers.length;
      },
      subscribe: async () => {
        if (onMessage) subscribers.push(onMessage);
        return 1;
      },
      on: (_e, cb) => {
        onMessage = cb;
      },
      quit: async () => "OK",
    };
  };
  return { data, client: make(), sub: make() };
}

describe("RedisMarketStore", () => {
  it("SETs quote:{symbol} with a TTL and PUBLISHes on quotes", async () => {
    const { data, client, sub } = fakeRedisPair();
    const store = new RedisMarketStore(client, sub);
    const got: Quote[] = [];
    store.subscribe((q) => got.push(q));
    await Promise.resolve();
    await store.putQuote(quote("ETH/USD", { price: 42 }));
    expect(JSON.parse(data.get(KEYS.quote("ETH/USD"))!).price).toBe(42);
    expect(client.ttl.get(KEYS.quote("ETH/USD"))).toBeGreaterThan(0);
    expect(got.map((q) => q.price)).toEqual([42]);
    expect((await store.getQuotes(["ETH/USD", "SOL/USD"])).get("ETH/USD")?.price).toBe(42);
  });
  it("ignores malformed values and messages instead of throwing", async () => {
    const { data, client, sub } = fakeRedisPair();
    const store = new RedisMarketStore(client, sub);
    const got: Quote[] = [];
    store.subscribe((q) => got.push(q));
    await Promise.resolve();
    data.set(KEYS.quote("BTC/USD"), "{not json");
    data.set(KEYS.calendar, JSON.stringify({ events: "nope" }));
    await client.publish(KEYS.channel, JSON.stringify({ symbol: "BTC/USD" }));
    expect((await store.getQuotes(["BTC/USD"])).size).toBe(0);
    expect(await store.getCalendar()).toBeNull();
    expect(got).toEqual([]);
  });
});
