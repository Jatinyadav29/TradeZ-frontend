import { describe, expect, it, vi } from "vitest";
import { CreditBudget } from "../../src/market/budget.js";
import { instrumentsFrom, instrumentsOf } from "../../src/market/catalog.js";
import { MemorySnapshotRepo } from "../../src/market/snapshots.js";
import { MemoryMarketStore } from "../../src/market/store.js";
import {
  SNAPSHOT_KEYS,
  TwelveDataClient,
  TwelveDataError,
  TwelveDataPoller,
} from "../../src/market/twelvedata.js";

const WED_OPEN = Date.parse("2026-12-02T15:00:00Z"); // forex + US session open
const SATURDAY = Date.parse("2026-12-05T12:00:00Z"); // both closed

describe("CreditBudget", () => {
  it("enforces 8 per minute and 800 per UTC day", () => {
    const b = new CreditBudget(8, 800, undefined, WED_OPEN);
    expect(b.take(5, WED_OPEN)).toBe(true);
    expect(b.take(4, WED_OPEN + 1000)).toBe(false);
    expect(b.take(3, WED_OPEN + 1000)).toBe(true);
    expect(b.take(1, WED_OPEN + 59_000)).toBe(false);
    expect(b.take(8, WED_OPEN + 61_001)).toBe(true);
  });
  it("carries today's usage across restarts, resets on a new day", () => {
    const b = new CreditBudget(8, 800, { day: "2026-12-02", used: 799 }, WED_OPEN);
    expect(b.take(2, WED_OPEN)).toBe(false);
    expect(b.take(1, WED_OPEN)).toBe(true);
    expect(
      new CreditBudget(8, 800, { day: "2026-12-01", used: 799 }, WED_OPEN).state(WED_OPEN).used,
    ).toBe(0);
    expect(b.take(8, Date.parse("2026-12-03T00:00:01Z"))).toBe(true);
  });
  it("exhaustMinute blocks the rest of the minute", () => {
    const b = new CreditBudget();
    b.exhaustMinute(WED_OPEN);
    expect(b.take(1, WED_OPEN + 30_000)).toBe(false);
    expect(b.take(1, WED_OPEN + 60_001)).toBe(true);
  });
});

const fx = instrumentsOf("forex");
const etf = instrumentsOf("indices");

function quoteJson(sym: string, close: string) {
  return {
    symbol: sym,
    close,
    change: "0.001",
    percent_change: "0.1",
    timestamp: 1_796_000_000,
    last_quote_at: 1_796_000_100,
  };
}

/** Fake Twelve Data: answers /quote and /time_series for whatever symbols are asked. */
function fakeProvider(opts: { reject?: string[]; status?: number } = {}) {
  const calls: { path: string; symbols: string[] }[] = [];
  const fetchFn = vi.fn(async (url: string) => {
    const u = new URL(url);
    const symbols = (u.searchParams.get("symbol") ?? "").split(",");
    calls.push({ path: u.pathname, symbols });
    if (opts.status)
      return {
        ok: false,
        status: opts.status,
        json: async () => ({ status: "error", code: opts.status, message: "limit" }),
      };
    const one = (s: string) =>
      opts.reject?.includes(s)
        ? { status: "error", code: 403, message: "not in plan" }
        : u.pathname === "/quote"
          ? quoteJson(s, "1.0842")
          : {
              values: [
                { datetime: "2026-11-25 15:00:00", close: "1.1" },
                { datetime: "2026-11-25 16:00:00", close: "1.2" },
              ],
              status: "ok",
            };
    const body =
      symbols.length === 1 ? one(symbols[0]!) : Object.fromEntries(symbols.map((s) => [s, one(s)]));
    return { ok: true, status: 200, json: async () => body };
  });
  return {
    calls,
    client: new TwelveDataClient({ apiKey: "k", fetchFn, baseUrl: "https://td.test" }),
    fetchFn,
  };
}

describe("TwelveDataClient", () => {
  it("maps a batch quote and sends the key", async () => {
    const { client, fetchFn } = fakeProvider();
    const { quotes, failed } = await client.quotes(fx.slice(0, 2), 5);
    expect(String(fetchFn.mock.calls[0]![0])).toContain("apikey=k");
    expect(failed).toEqual([]);
    expect(quotes[0]).toEqual({
      symbol: "EUR/USD",
      price: 1.0842,
      change: 0.001,
      changePercent: 0.1,
      ts: 1_796_000_100_000,
      receivedAt: 5,
      source: "twelvedata",
    });
  });
  it("handles a single-symbol response and per-symbol errors", async () => {
    const { client } = fakeProvider({ reject: ["SPY"] });
    expect((await client.quotes([fx[0]!], 1)).quotes).toHaveLength(1);
    expect((await client.quotes(etf, 1)).failed).toEqual(["SPY"]);
  });
  it("throws TwelveDataError with the HTTP code", async () => {
    const { client } = fakeProvider({ status: 429 });
    await expect(client.quotes(fx, 1)).rejects.toMatchObject({ code: 429 });
    await expect(client.quotes(fx, 1)).rejects.toBeInstanceOf(TwelveDataError);
  });
  it("parses hourly closes in UTC, oldest first", async () => {
    const { client, calls } = fakeProvider();
    const [c] = await client.candles([fx[0]!], 9);
    expect(calls[0]!.path).toBe("/time_series");
    expect(c).toMatchObject({
      symbol: "EUR/USD",
      from: Date.parse("2026-11-25T15:00:00Z"),
      closes: [1.1, 1.2],
      updatedAt: 9,
    });
  });
});

function makePoller(
  now: { t: number },
  provider = fakeProvider(),
  snapshots = new MemorySnapshotRepo(),
) {
  const store = new MemoryMarketStore();
  const poller = new TwelveDataPoller({
    client: provider.client,
    instruments: instrumentsFrom("twelvedata"),
    store,
    snapshots,
    pollMinutes: 15,
    now: () => now.t,
    log: () => undefined,
  });
  return { poller, store, snapshots, provider };
}

describe("TwelveDataPoller", () => {
  it("first pass fetches quotes for both classes, candles once the minute frees up", async () => {
    const now = { t: WED_OPEN };
    const { poller, store, provider } = makePoller(now);
    await poller.restore();
    await poller.tick();
    expect(provider.calls.map((c) => c.path)).toEqual(["/quote", "/quote"]);
    expect((await store.getQuotes(["EUR/USD", "SPY"])).size).toBe(2);
    now.t += 60_001;
    await poller.tick();
    expect(provider.calls.filter((c) => c.path === "/time_series")).toHaveLength(2);
    expect(poller.creditsUsedToday()).toBe(16);
  });

  it("polls again only after the interval while the market is open", async () => {
    const now = { t: WED_OPEN };
    const { poller, provider } = makePoller(now);
    await poller.tick();
    now.t += 60_001;
    await poller.tick(); // candles
    const before = provider.calls.length;
    now.t += 5 * 60_000;
    await poller.tick();
    expect(provider.calls.length).toBe(before);
    now.t += 10 * 60_000;
    await poller.tick();
    expect(provider.calls.slice(before).map((c) => c.path)).toEqual(["/quote", "/quote"]);
  });

  it("a closed market with data spends nothing; with no data it fetches the last close once", async () => {
    const now = { t: SATURDAY };
    const { poller, provider } = makePoller(now);
    await poller.tick();
    now.t += 60_001;
    await poller.tick();
    const after = provider.calls.length;
    expect(after).toBe(4); // 2 quote batches + 2 candle batches
    for (let i = 0; i < 10; i++) {
      now.t += 20 * 60_000;
      await poller.tick();
    }
    expect(provider.calls.length).toBe(after);
  });

  it("restores snapshots so a restart spends no credits", async () => {
    const now = { t: WED_OPEN };
    const first = makePoller(now);
    await first.poller.tick();
    now.t += 60_001;
    await first.poller.tick();
    expect(first.snapshots.items.has(SNAPSHOT_KEYS.credits)).toBe(true);

    now.t += 2 * 60_000; // restart soon after
    const second = makePoller(now, fakeProvider(), first.snapshots);
    await second.poller.restore();
    expect((await second.store.getQuotes(["EUR/USD"])).get("EUR/USD")?.price).toBe(1.0842);
    expect((await second.store.getCandles(["SPY"])).get("SPY")?.closes).toEqual([1.1, 1.2]);
    await second.poller.tick();
    expect(second.provider.calls).toEqual([]);
    expect(second.poller.creditsUsedToday()).toBe(16);
  });

  it("parks symbols the plan rejects for 24 h instead of retrying every poll", async () => {
    const now = { t: WED_OPEN };
    const { poller, provider } = makePoller(now, fakeProvider({ reject: ["SPY", "DIA", "QQQ"] }));
    await poller.tick();
    for (let i = 0; i < 8; i++) {
      now.t += 15 * 60_000;
      await poller.tick();
    }
    const etfCalls = provider.calls.filter((c) => c.symbols.includes("SPY"));
    expect(etfCalls).toHaveLength(1);
  });

  it("a 429 stops calls for the rest of the minute and never throws", async () => {
    const now = { t: WED_OPEN };
    const { poller, provider } = makePoller(now, fakeProvider({ status: 429 }));
    await expect(poller.tick()).resolves.toBeUndefined();
    expect(provider.calls).toHaveLength(1);
  });
});
