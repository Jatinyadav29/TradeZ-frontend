import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BinanceStream, fetchBinanceCandles, type WsLike } from "../../src/market/binance.js";
import { backoffDelay } from "../../src/market/backoff.js";
import { instrument, instrumentsFrom } from "../../src/market/catalog.js";
import type { Quote } from "../../src/market/types.js";

class FakeWs implements WsLike {
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  closed = false;
  constructor(public url: string) {}
  close() {
    this.closed = true;
    this.onclose?.();
  }
  tick(s: string, c: string, E = 1) {
    this.onmessage?.({
      data: JSON.stringify({
        stream: `${s.toLowerCase()}@ticker`,
        data: { e: "24hrTicker", E, s, c, p: "10", P: "1.5" },
      }),
    });
  }
}

function setup(opts: { throttleMs?: number; silenceMs?: number } = {}) {
  const sockets: FakeWs[] = [];
  const quotes: Quote[] = [];
  const stream = new BinanceStream({
    wsUrl: "wss://example.test/",
    instruments: instrumentsFrom("binance"),
    onQuote: (q) => quotes.push(q),
    wsFactory: (url) => {
      const ws = new FakeWs(url);
      sockets.push(ws);
      return ws;
    },
    now: () => Date.now(),
    log: () => undefined,
    ...opts,
  });
  return { stream, sockets, quotes, last: () => sockets[sockets.length - 1]! };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("BinanceStream", () => {
  it("opens one combined stream for every crypto symbol", () => {
    const { stream, sockets } = setup();
    stream.start();
    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.url).toBe(
      "wss://example.test/stream?streams=btcusdt@ticker/ethusdt@ticker/solusdt@ticker",
    );
    stream.stop();
  });

  it("maps ticker messages to catalog quotes and ignores junk", () => {
    const { stream, last, quotes } = setup();
    stream.start();
    last().tick("BTCUSDT", "52000.5", 1234);
    last().onmessage?.({ data: "not json" });
    last().onmessage?.({ data: JSON.stringify({ stream: "x", data: { e: "trade" } }) });
    last().tick("DOGEUSDT", "1");
    expect(quotes).toEqual([
      expect.objectContaining({
        symbol: "BTC/USD",
        price: 52000.5,
        change: 10,
        changePercent: 1.5,
        ts: 1234,
        source: "binance",
      }),
    ]);
    stream.stop();
  });

  it("throttles to one quote per symbol per second, keeping the latest", () => {
    const { stream, last, quotes } = setup({ throttleMs: 1000 });
    stream.start();
    last().tick("BTCUSDT", "1");
    last().tick("BTCUSDT", "2");
    last().tick("BTCUSDT", "3");
    last().tick("ETHUSDT", "9");
    expect(quotes.map((q) => `${q.symbol}=${q.price}`)).toEqual(["BTC/USD=1", "ETH/USD=9"]);
    vi.advanceTimersByTime(1000);
    expect(quotes.map((q) => q.price)).toEqual([1, 9, 3]);
    stream.stop();
  });

  it("reconnects with backoff after a close and resets after data flows", () => {
    const { stream, sockets, last } = setup();
    stream.start();
    last().onclose?.();
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(2);
    last().tick("BTCUSDT", "1");
    expect(stream.connects).toBe(2);
    stream.stop();
  });

  it("reconnects when the stream goes silent", () => {
    const { stream, sockets, last } = setup({ silenceMs: 30_000 });
    stream.start();
    last().onopen?.();
    vi.advanceTimersByTime(30_000);
    expect(sockets[0]!.closed).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(2);
    stream.stop();
  });

  it("stop() closes the socket and never reconnects", () => {
    const { stream, sockets } = setup();
    stream.start();
    stream.stop();
    vi.advanceTimersByTime(120_000);
    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.closed).toBe(true);
  });
});

describe("backoffDelay", () => {
  it("grows exponentially and is capped", () => {
    const max = (n: number) => backoffDelay(n, { random: () => 1 });
    expect(max(0)).toBe(1000);
    expect(max(3)).toBe(8000);
    expect(max(20)).toBe(60_000);
    expect(backoffDelay(5, { random: () => 0 })).toBe(1000);
  });
});

describe("fetchBinanceCandles", () => {
  it("returns hourly closes for 7 days", async () => {
    const fetchFn = vi.fn(async (_url: string) => ({
      ok: true,
      status: 200,
      json: async () => [
        [1000, "1", "2", "0.5", "1.5", "10"],
        [3601000, "1.5", "2", "1", "1.75", "10"],
      ],
    }));
    const c = await fetchBinanceCandles(instrument("ETH/USD")!, {
      apiUrl: "https://api.test",
      fetchFn,
      now: () => 9,
    });
    expect(fetchFn.mock.calls[0]![0]).toBe(
      "https://api.test/api/v3/klines?symbol=ETHUSDT&interval=1h&limit=168",
    );
    expect(c).toEqual({
      symbol: "ETH/USD",
      intervalMs: 3_600_000,
      from: 1000,
      closes: [1.5, 1.75],
      updatedAt: 9,
    });
  });
  it("throws on HTTP errors", async () => {
    const fetchFn = async () => ({ ok: false, status: 451, json: async () => ({}) });
    await expect(
      fetchBinanceCandles(instrument("BTC/USD")!, { apiUrl: "https://x", fetchFn }),
    ).rejects.toThrow(/451/);
  });
});

describe("BinanceStream defaults", () => {
  it("undefined options fall back to defaults (regression: wsFactory: undefined broke the real worker)", () => {
    const logs: string[] = [];
    const stream = new BinanceStream({
      wsUrl: "ws://127.0.0.1:9",
      instruments: instrumentsFrom("binance"),
      onQuote: () => undefined,
      wsFactory: undefined,
      throttleMs: undefined,
      log: (m) => logs.push(m),
    });
    stream.start();
    expect(stream.connects).toBe(1);
    expect(logs.join("\n")).not.toMatch(/connect failed/);
    stream.stop();
  });
});
