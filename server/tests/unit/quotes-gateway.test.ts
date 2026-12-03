import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Types } from "mongoose";
import { io as connect, type Socket } from "socket.io-client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryMarketStore } from "../../src/market/store.js";
import type { Quote } from "../../src/market/types.js";
import { attachQuoteGateway } from "../../src/realtime/quotes.gateway.js";

const ORIGIN = "http://localhost:5173";
const q = (symbol: string, price: number): Quote => ({
  symbol,
  price,
  change: 0,
  changePercent: 0,
  ts: 1,
  receivedAt: 1,
  source: "binance",
});

let http: Server;
let store: MemoryMarketStore;
let gateway: ReturnType<typeof attachQuoteGateway>;
let url: string;
const clients: Socket[] = [];

beforeEach(async () => {
  http = createServer();
  store = new MemoryMarketStore();
  gateway = attachQuoteGateway(http, {
    store,
    authenticate: async (token) => {
      if (token !== "good") throw new Error("bad");
      return { userId: new Types.ObjectId(), isDemo: false };
    },
    isAllowedOrigin: (o) => o === ORIGIN,
  });
  await new Promise<void>((r) => http.listen(0, r));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

afterEach(async () => {
  clients.splice(0).forEach((c) => c.close());
  await gateway.close();
});

function client(token?: string, origin = ORIGIN) {
  const c = connect(url, {
    auth: token ? { token } : {},
    transports: ["websocket"],
    extraHeaders: { origin },
    reconnection: false,
  });
  clients.push(c);
  return c;
}

const connected = (c: Socket) =>
  new Promise<void>((resolve, reject) => {
    c.on("connect", () => resolve());
    c.on("connect_error", (e) => reject(e));
  });

describe("quote gateway", () => {
  it("rejects a handshake without a valid token", async () => {
    await expect(connected(client())).rejects.toThrow(/UNAUTHORIZED/);
    await expect(connected(client("nope"))).rejects.toThrow(/UNAUTHORIZED/);
  });

  it("rejects other sites' origins", async () => {
    await expect(connected(client("good", "https://evil.example"))).rejects.toThrow();
  });

  it("acks a subscribe with current quotes, then streams only subscribed symbols", async () => {
    await store.putQuote(q("BTC/USD", 1));
    const c = client("good");
    await connected(c);
    const ack = await c.emitWithAck("subscribe", ["BTC/USD", "NOT/REAL"]);
    expect(ack).toEqual({ ok: true, quotes: [q("BTC/USD", 1)] });

    const got: Quote[] = [];
    c.on("quote", (x: Quote) => got.push(x));
    await store.putQuote(q("ETH/USD", 9)); // not subscribed
    await store.putQuote(q("BTC/USD", 2));
    await expect.poll(() => got.map((x) => x.price)).toEqual([2]);

    c.emit("unsubscribe", ["BTC/USD"]);
    await c.emitWithAck("subscribe", []); // round-trip so the unsubscribe has landed
    await store.putQuote(q("BTC/USD", 3));
    await new Promise((r) => setTimeout(r, 50));
    expect(got.map((x) => x.price)).toEqual([2]);
  });

  it("refuses a malformed subscribe payload", async () => {
    const c = client("good");
    await connected(c);
    expect(await c.emitWithAck("subscribe", "BTC/USD")).toEqual({
      ok: false,
      error: "BAD_SYMBOLS",
    });
  });
});
