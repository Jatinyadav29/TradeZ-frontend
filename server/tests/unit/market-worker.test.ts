import { describe, expect, it, vi } from "vitest";
import type { WsLike } from "../../src/market/binance.js";
import { MemorySnapshotRepo } from "../../src/market/snapshots.js";
import { MemoryMarketStore } from "../../src/market/store.js";
import { startMarketWorker } from "../../src/market/worker.js";

class FakeWs implements WsLike {
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  closed = false;
  close() {
    this.closed = true;
  }
}

const fetchFn = vi.fn(async (url: string) => {
  if (url.includes("/klines"))
    return { ok: true, status: 200, json: async () => [[1000, "1", "1", "1", "2", "0"]] };
  if (url.includes("faireconomy"))
    return {
      ok: true,
      status: 200,
      json: async () => [
        { title: "CPI", country: "USD", date: "2026-12-03T08:30:00-05:00", impact: "High" },
      ],
    };
  throw new Error(`unexpected ${url}`);
});

describe("startMarketWorker", () => {
  it("feeds the store from every source and stops cleanly", async () => {
    const store = new MemoryMarketStore();
    const sockets: FakeWs[] = [];
    const worker = await startMarketWorker({
      store,
      snapshots: new MemorySnapshotRepo(),
      binanceWsUrl: "wss://ws.test",
      binanceApiUrl: "https://api.test",
      pollMinutes: 15,
      fetchFn,
      wsFactory: () => {
        const ws = new FakeWs();
        sockets.push(ws);
        return ws;
      },
      log: () => undefined,
    });
    expect(worker.describe()).toMatch(/store=memory .*forex\/etf=off \(no TWELVE_DATA_API_KEY\)/);

    const seen: string[] = [];
    store.subscribe((q) => seen.push(q.symbol));
    sockets[0]!.onmessage?.({
      data: JSON.stringify({
        stream: "s",
        data: { e: "24hrTicker", E: 1, s: "BTCUSDT", c: "5", p: "0", P: "0" },
      }),
    });
    expect(seen).toEqual(["BTC/USD"]);

    await vi.waitFor(async () => {
      expect((await store.getCandles(["BTC/USD", "ETH/USD", "SOL/USD"])).size).toBe(3);
      expect((await store.getCalendar())?.events).toHaveLength(1);
    });
    // Without a Twelve Data key nothing calls it.
    expect(fetchFn.mock.calls.some(([u]) => String(u).includes("twelvedata"))).toBe(false);

    worker.stop();
    expect(sockets[0]!.closed).toBe(true);
  });
});
