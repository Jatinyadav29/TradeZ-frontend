import { EventEmitter } from "node:events";
import { Redis } from "ioredis";
import {
  calendarWeekSchema,
  candlesSchema,
  quoteSchema,
  type CalendarWeek,
  type Candles,
  type Quote,
} from "./types.js";

export type QuoteListener = (quote: Quote) => void;

/**
 * The only link between the market worker and the API (ADR-27). Inline mode uses memory; a separate
 * worker process uses Redis. Neither side knows which one it has.
 */
export interface MarketStore {
  readonly kind: "memory" | "redis";
  /** Save as the latest quote and fan out to subscribers. */
  putQuote(quote: Quote): Promise<void>;
  getQuotes(symbols: readonly string[]): Promise<Map<string, Quote>>;
  /** Returns an unsubscribe function. */
  subscribe(listener: QuoteListener): () => void;
  putCandles(candles: Candles): Promise<void>;
  getCandles(symbols: readonly string[]): Promise<Map<string, Candles>>;
  putCalendar(week: CalendarWeek): Promise<void>;
  getCalendar(): Promise<CalendarWeek | null>;
  close(): Promise<void>;
}

export class MemoryMarketStore implements MarketStore {
  readonly kind = "memory" as const;
  private quotes = new Map<string, Quote>();
  private candles = new Map<string, Candles>();
  private calendar: CalendarWeek | null = null;
  private events = new EventEmitter().setMaxListeners(0);

  async putQuote(quote: Quote) {
    this.quotes.set(quote.symbol, quote);
    this.events.emit("quote", quote);
  }
  async getQuotes(symbols: readonly string[]) {
    return pick(this.quotes, symbols);
  }
  subscribe(listener: QuoteListener) {
    this.events.on("quote", listener);
    return () => void this.events.off("quote", listener);
  }
  async putCandles(candles: Candles) {
    this.candles.set(candles.symbol, candles);
  }
  async getCandles(symbols: readonly string[]) {
    return pick(this.candles, symbols);
  }
  async putCalendar(week: CalendarWeek) {
    this.calendar = week;
  }
  async getCalendar() {
    return this.calendar;
  }
  async close() {
    this.events.removeAllListeners();
  }
}

function pick<T>(from: Map<string, T>, symbols: readonly string[]) {
  const out = new Map<string, T>();
  for (const s of symbols) {
    const v = from.get(s);
    if (v) out.set(s, v);
  }
  return out;
}

/** Redis keys and channel (ARCHITECTURE → Market data). */
export const KEYS = {
  quote: (symbol: string) => `quote:${symbol}`,
  candles: (symbol: string) => `candles:${symbol}`,
  calendar: "calendar:week",
  channel: "quotes",
} as const;

const DAY = 24 * 60 * 60;
const TTL = { quote: 7 * DAY, candles: 2 * DAY, calendar: 8 * DAY } as const;

/** The subset of ioredis this store uses (lets unit tests pass a fake). */
export interface RedisLike {
  get(key: string): Promise<string | null>;
  mget(...keys: string[]): Promise<(string | null)[]>;
  set(key: string, value: string, mode: "EX", seconds: number): Promise<unknown>;
  publish(channel: string, message: string): Promise<number>;
  subscribe(channel: string): Promise<unknown>;
  on(event: "message", cb: (channel: string, message: string) => void): unknown;
  quit(): Promise<unknown>;
}

function parseJson<T>(
  raw: string | null,
  schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } },
): T | null {
  if (raw === null) return null;
  try {
    const r = schema.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

export class RedisMarketStore implements MarketStore {
  readonly kind = "redis" as const;
  private listeners = new Set<QuoteListener>();
  private subscribed = false;

  /** `sub` must be a separate connection: a subscribed Redis connection can't run other commands. */
  constructor(
    private client: RedisLike,
    private sub: RedisLike,
  ) {}

  async putQuote(quote: Quote) {
    const json = JSON.stringify(quote);
    await Promise.all([
      this.client.set(KEYS.quote(quote.symbol), json, "EX", TTL.quote),
      this.client.publish(KEYS.channel, json),
    ]);
  }

  async getQuotes(symbols: readonly string[]) {
    return this.mgetParsed(symbols, KEYS.quote, quoteSchema);
  }

  subscribe(listener: QuoteListener) {
    this.listeners.add(listener);
    if (!this.subscribed) {
      this.subscribed = true;
      this.sub.on("message", (channel, message) => {
        if (channel !== KEYS.channel) return;
        const quote = parseJson(message, quoteSchema);
        if (!quote) return;
        for (const l of this.listeners) l(quote);
      });
      this.sub.subscribe(KEYS.channel).catch((err: unknown) => {
        this.subscribed = false;
        console.warn(`[market] redis subscribe failed: ${String(err)}`);
      });
    }
    return () => void this.listeners.delete(listener);
  }

  async putCandles(candles: Candles) {
    await this.client.set(KEYS.candles(candles.symbol), JSON.stringify(candles), "EX", TTL.candles);
  }
  async getCandles(symbols: readonly string[]) {
    return this.mgetParsed(symbols, KEYS.candles, candlesSchema);
  }
  async putCalendar(week: CalendarWeek) {
    await this.client.set(KEYS.calendar, JSON.stringify(week), "EX", TTL.calendar);
  }
  async getCalendar() {
    return parseJson(await this.client.get(KEYS.calendar), calendarWeekSchema);
  }
  async close() {
    this.listeners.clear();
    await Promise.allSettled([this.client.quit(), this.sub.quit()]);
  }

  private async mgetParsed<T>(
    symbols: readonly string[],
    key: (s: string) => string,
    schema: Parameters<typeof parseJson<T>>[1],
  ) {
    const out = new Map<string, T>();
    if (symbols.length === 0) return out;
    const raws = await this.client.mget(...symbols.map(key));
    symbols.forEach((s, i) => {
      const v = parseJson(raws[i] ?? null, schema);
      if (v) out.set(s, v);
    });
    return out;
  }
}

export function createRedisMarketStore(url: string): RedisMarketStore {
  const opts = { maxRetriesPerRequest: 1 } as const;
  const client = new Redis(url, opts);
  const sub = new Redis(url, opts);
  for (const c of [client, sub])
    c.on("error", (err) => console.warn(`[market:redis] ${err.message}`));
  return new RedisMarketStore(client, sub);
}
