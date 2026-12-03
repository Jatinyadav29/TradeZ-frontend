import { z } from "zod";
import type { Instrument } from "./catalog.js";
import { backoffDelay } from "./backoff.js";
import type { Candles, Quote } from "./types.js";

/** The bits of a WebSocket we use; Node 22's global WebSocket fits, tests pass a fake. */
export interface WsLike {
  onopen: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: ((ev: unknown) => void) | null;
  close(): void;
}
export type WsFactory = (url: string) => WsLike;

export const defaultWsFactory: WsFactory = (url) => new WebSocket(url) as unknown as WsLike;

const tickerMessage = z.object({
  stream: z.string(),
  data: z.object({
    e: z.literal("24hrTicker"),
    E: z.number(), // event time
    s: z.string(), // symbol, e.g. BTCUSDT
    c: z.string(), // last price
    p: z.string(), // 24h change
    P: z.string(), // 24h change %
  }),
});

export interface BinanceStreamOptions {
  wsUrl: string;
  instruments: readonly Instrument[];
  onQuote: (quote: Quote) => void;
  wsFactory?: WsFactory;
  /** At most one quote per symbol per window (plan: 1 update/s). */
  throttleMs?: number;
  /** No message for this long → assume a dead connection and reconnect. */
  silenceMs?: number;
  now?: () => number;
  log?: (msg: string) => void;
}

/**
 * One combined-stream connection for every crypto symbol. Reconnects with jittered backoff on close
 * (Binance also drops every connection after 24 h) and on silence.
 */
export class BinanceStream {
  private ws: WsLike | null = null;
  private stopped = true;
  private attempt = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private watchdog: NodeJS.Timeout | null = null;
  private lastEmit = new Map<string, number>();
  private pending = new Map<string, Quote>();
  private flushTimers = new Map<string, NodeJS.Timeout>();
  private bySource: Map<string, Instrument>;
  private o: Required<Omit<BinanceStreamOptions, "instruments" | "onQuote" | "wsUrl">> &
    Pick<BinanceStreamOptions, "instruments" | "onQuote" | "wsUrl">;

  /** Connection count, for the startup report and tests. */
  connects = 0;

  constructor(opts: BinanceStreamOptions) {
    // `??` rather than spread defaults: a caller passing `wsFactory: undefined` must still get the default.
    this.o = {
      ...opts,
      wsFactory: opts.wsFactory ?? defaultWsFactory,
      throttleMs: opts.throttleMs ?? 1_000,
      silenceMs: opts.silenceMs ?? 30_000,
      now: opts.now ?? Date.now,
      log: opts.log ?? ((m) => console.log(`[market:binance] ${m}`)),
    };
    this.bySource = new Map(opts.instruments.map((i) => [i.providerSymbol, i]));
  }

  get url() {
    const streams = this.o.instruments.map((i) => `${i.providerSymbol.toLowerCase()}@ticker`);
    return `${this.o.wsUrl.replace(/\/+$/, "")}/stream?streams=${streams.join("/")}`;
  }

  start() {
    if (!this.stopped || this.o.instruments.length === 0) return;
    this.stopped = false;
    this.connect();
  }

  stop() {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.watchdog) clearTimeout(this.watchdog);
    for (const t of this.flushTimers.values()) clearTimeout(t);
    this.flushTimers.clear();
    this.pending.clear();
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }

  private connect() {
    this.connects += 1;
    let ws: WsLike;
    try {
      ws = this.o.wsFactory(this.url);
    } catch (err) {
      this.o.log(`connect failed: ${String(err)}`);
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.o.log(`connected (${this.o.instruments.length} symbols)`);
      this.armWatchdog();
    };
    ws.onmessage = (ev) => {
      // A message proves the connection works; only now reset the backoff.
      this.attempt = 0;
      this.armWatchdog();
      this.handle(ev.data);
    };
    ws.onerror = () => {
      // close follows; reconnect is handled there
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.watchdog) clearTimeout(this.watchdog);
      if (!this.stopped) this.scheduleReconnect();
    };
  }

  private scheduleReconnect() {
    if (this.stopped) return;
    const delay = backoffDelay(this.attempt++);
    this.o.log(`reconnecting in ${delay} ms`);
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  private armWatchdog() {
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => {
      this.o.log(`no data for ${this.o.silenceMs} ms, reconnecting`);
      const ws = this.ws;
      this.ws = null;
      ws?.close();
      this.scheduleReconnect();
    }, this.o.silenceMs);
  }

  private handle(raw: unknown) {
    let json: unknown;
    try {
      json = JSON.parse(typeof raw === "string" ? raw : String(raw));
    } catch {
      return;
    }
    const msg = tickerMessage.safeParse(json);
    if (!msg.success) return;
    const inst = this.bySource.get(msg.data.data.s);
    if (!inst) return;
    const d = msg.data.data;
    const price = Number(d.c);
    if (!Number.isFinite(price)) return;
    this.throttle({
      symbol: inst.symbol,
      price,
      change: Number(d.p) || 0,
      changePercent: Number(d.P) || 0,
      ts: d.E,
      receivedAt: this.o.now(),
      source: "binance",
    });
  }

  /** Leading + trailing: the first tick goes out at once, the latest one at the end of the window. */
  private throttle(q: Quote) {
    const now = this.o.now();
    const last = this.lastEmit.get(q.symbol) ?? -Infinity;
    if (now - last >= this.o.throttleMs && !this.flushTimers.has(q.symbol)) {
      this.emit(q);
      return;
    }
    this.pending.set(q.symbol, q);
    if (this.flushTimers.has(q.symbol)) return;
    const wait = Math.max(0, this.o.throttleMs - (now - last));
    this.flushTimers.set(
      q.symbol,
      setTimeout(() => {
        this.flushTimers.delete(q.symbol);
        const latest = this.pending.get(q.symbol);
        this.pending.delete(q.symbol);
        if (latest && !this.stopped) this.emit(latest);
      }, wait),
    );
  }

  private emit(q: Quote) {
    this.lastEmit.set(q.symbol, this.o.now());
    try {
      this.o.onQuote(q);
    } catch (err) {
      this.o.log(`onQuote failed: ${String(err)}`);
    }
  }
}

export type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

const kline = z
  .tuple([z.number(), z.string(), z.string(), z.string(), z.string()])
  .rest(z.unknown());

export const HOUR_MS = 3_600_000;
export const SPARKLINE_HOURS = 7 * 24;

/** 7 days of hourly closes from the public klines endpoint (weight 2, no key). */
export async function fetchBinanceCandles(
  inst: Instrument,
  {
    apiUrl,
    fetchFn = fetch as FetchLike,
    now = Date.now,
  }: { apiUrl: string; fetchFn?: FetchLike; now?: () => number },
): Promise<Candles> {
  const url = `${apiUrl.replace(/\/+$/, "")}/api/v3/klines?symbol=${inst.providerSymbol}&interval=1h&limit=${SPARKLINE_HOURS}`;
  const res = await fetchFn(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`binance klines ${inst.providerSymbol}: HTTP ${res.status}`);
  const rows = z.array(kline).parse(await res.json());
  const closes = rows.map((r) => Number(r[4])).filter(Number.isFinite);
  return {
    symbol: inst.symbol,
    intervalMs: HOUR_MS,
    from: rows[0]?.[0] ?? now(),
    closes,
    updatedAt: now(),
  };
}
