import { z } from "zod";
import type { FetchLike } from "./binance.js";
import { HOUR_MS, SPARKLINE_HOURS } from "./binance.js";
import { CreditBudget } from "./budget.js";
import type { Instrument } from "./catalog.js";
import { isMarketOpen } from "./hours.js";
import type { SnapshotRepo } from "./snapshots.js";
import type { MarketStore } from "./store.js";
import { candlesSchema, quoteSchema, type AssetClass, type Candles, type Quote } from "./types.js";

const BASE = "https://api.twelvedata.com";

const errorBody = z.object({
  status: z.literal("error"),
  code: z.number().optional(),
  message: z.string().optional(),
});

const quoteBody = z.object({
  symbol: z.string(),
  close: z.string(),
  change: z.string().optional(),
  percent_change: z.string().optional(),
  timestamp: z.number().optional(),
  last_quote_at: z.number().optional(),
});

const seriesBody = z.object({
  values: z.array(z.object({ datetime: z.string(), close: z.string() })),
});

export class TwelveDataError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message);
  }
}

/** A batch call returns `{ "EUR/USD": {...}, ... }`; a one-symbol call returns the object itself. */
function perSymbol(json: unknown, symbols: string[]): Map<string, unknown> {
  const err = errorBody.safeParse(json);
  if (err.success)
    throw new TwelveDataError(err.data.message ?? "Twelve Data error", err.data.code);
  const out = new Map<string, unknown>();
  if (symbols.length === 1) out.set(symbols[0]!, json);
  else if (json && typeof json === "object") {
    for (const s of symbols) {
      const v = (json as Record<string, unknown>)[s];
      if (v !== undefined) out.set(s, v);
    }
  }
  return out;
}

export interface TwelveDataClientOptions {
  apiKey: string;
  fetchFn?: FetchLike;
  baseUrl?: string;
}

export class TwelveDataClient {
  constructor(private o: TwelveDataClientOptions) {}

  private async get(path: string, params: Record<string, string>) {
    const url = new URL(`${this.o.baseUrl ?? BASE}${path}`);
    for (const [k, v] of Object.entries({ ...params, apikey: this.o.apiKey }))
      url.searchParams.set(k, v);
    const res = await (this.o.fetchFn ?? (fetch as FetchLike))(url.toString(), {
      signal: AbortSignal.timeout(15_000),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const e = errorBody.safeParse(json);
      throw new TwelveDataError(
        e.success ? (e.data.message ?? `HTTP ${res.status}`) : `HTTP ${res.status}`,
        res.status,
      );
    }
    return json;
  }

  /** 1 credit per symbol. Symbols the provider rejects are left out (and logged by the caller). */
  async quotes(
    insts: readonly Instrument[],
    now: number,
  ): Promise<{ quotes: Quote[]; failed: string[] }> {
    const symbols = insts.map((i) => i.providerSymbol);
    const items = perSymbol(await this.get("/quote", { symbol: symbols.join(",") }), symbols);
    const quotes: Quote[] = [];
    const failed: string[] = [];
    for (const inst of insts) {
      const parsed = quoteBody.safeParse(items.get(inst.providerSymbol));
      const price = parsed.success ? Number(parsed.data.close) : NaN;
      if (!parsed.success || !Number.isFinite(price)) {
        failed.push(inst.symbol);
        continue;
      }
      const d = parsed.data;
      const at = d.last_quote_at ?? d.timestamp;
      quotes.push({
        symbol: inst.symbol,
        price,
        change: Number(d.change) || 0,
        changePercent: Number(d.percent_change) || 0,
        ts: at ? at * 1000 : now,
        receivedAt: now,
        source: "twelvedata",
      });
    }
    return { quotes, failed };
  }

  /** 7 days of hourly closes, 1 credit per symbol. */
  async candles(insts: readonly Instrument[], now: number): Promise<Candles[]> {
    const symbols = insts.map((i) => i.providerSymbol);
    const items = perSymbol(
      await this.get("/time_series", {
        symbol: symbols.join(","),
        interval: "1h",
        outputsize: String(SPARKLINE_HOURS),
        timezone: "UTC",
        order: "asc",
      }),
      symbols,
    );
    const out: Candles[] = [];
    for (const inst of insts) {
      const parsed = seriesBody.safeParse(items.get(inst.providerSymbol));
      if (!parsed.success || parsed.data.values.length === 0) continue;
      const values = parsed.data.values;
      const first = Date.parse(`${values[0]!.datetime.replace(" ", "T")}Z`);
      out.push({
        symbol: inst.symbol,
        intervalMs: HOUR_MS,
        from: Number.isFinite(first) ? first : now - values.length * HOUR_MS,
        closes: values.map((v) => Number(v.close)).filter(Number.isFinite),
        updatedAt: now,
      });
    }
    return out;
  }
}

export const SNAPSHOT_KEYS = {
  quotes: "td:quotes",
  candles: "td:candles",
  credits: "td:credits",
} as const;
export const CANDLE_REFRESH_MS = 6 * HOUR_MS;
const PARK_MS = 24 * HOUR_MS;

export interface TwelveDataPollerOptions {
  client: TwelveDataClient;
  instruments: readonly Instrument[];
  store: MarketStore;
  snapshots: SnapshotRepo;
  pollMinutes: number;
  now?: () => number;
  log?: (msg: string) => void;
}

/**
 * Polls forex + index ETFs on a schedule that fits the free plan (ADR-28): one tick per minute decides
 * what is due; each asset class is a separate batch so no single call exceeds the per-minute limit.
 */
export class TwelveDataPoller {
  private budget = new CreditBudget();
  private lastQuotes = new Map<AssetClass, number>();
  private lastCandles = new Map<AssetClass, number>();
  private parkedUntil = new Map<string, number>();
  private quotes = new Map<string, Quote>();
  private candles = new Map<string, Candles>();
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private now: () => number;
  private log: (msg: string) => void;

  constructor(private o: TwelveDataPollerOptions) {
    this.now = o.now ?? Date.now;
    this.log = o.log ?? ((m) => console.log(`[market:twelvedata] ${m}`));
  }

  private get classes(): AssetClass[] {
    return [...new Set(this.o.instruments.map((i) => i.assetClass))];
  }
  private of(c: AssetClass) {
    return this.o.instruments.filter((i) => i.assetClass === c);
  }

  /** Load the last good data so a restart serves it at once and spends nothing (ADR-28). */
  async restore() {
    const [q, c, credits] = await Promise.all(
      [SNAPSHOT_KEYS.quotes, SNAPSHOT_KEYS.candles, SNAPSHOT_KEYS.credits].map((k) =>
        this.o.snapshots.load(k).catch(() => null),
      ),
    );
    for (const item of z.array(quoteSchema).catch([]).parse(q?.data))
      this.quotes.set(item.symbol, item);
    for (const item of z.array(candlesSchema).catch([]).parse(c?.data))
      this.candles.set(item.symbol, item);
    const cs = z.object({ day: z.string(), used: z.number() }).safeParse(credits?.data);
    this.budget = new CreditBudget(8, 800, cs.success ? cs.data : undefined, this.now());

    for (const cls of this.classes) {
      const times = this.of(cls).map((i) => this.quotes.get(i.symbol)?.receivedAt);
      if (times.every((t) => t !== undefined))
        this.lastQuotes.set(cls, Math.min(...(times as number[])));
    }
    await Promise.all([
      ...[...this.quotes.values()].map((x) => this.o.store.putQuote(x)),
      ...[...this.candles.values()].map((x) => this.o.store.putCandles(x)),
    ]);
    this.log(
      `restored ${this.quotes.size} quotes, ${this.candles.size} sparklines; credits today ${this.budget.state(this.now()).used}`,
    );
  }

  start(intervalMs = 60_000) {
    if (this.timer) return;
    void this.tick();
    this.timer = setInterval(() => void this.tick(), intervalMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** One scheduling pass. Never overlaps itself; never throws. */
  tick(): Promise<void> {
    if (!this.running) {
      this.running = this.run().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async run() {
    const now = this.now();
    const poll = this.o.pollMinutes * 60_000;
    let changed = false;

    for (const cls of this.classes) {
      const insts = this.of(cls).filter((i) => (this.parkedUntil.get(i.symbol) ?? 0) <= now);
      if (insts.length === 0) continue;
      const missing = insts.some((i) => !this.quotes.has(i.symbol));
      const last = this.lastQuotes.get(cls) ?? -Infinity;
      if (now - last < poll) continue;
      // A closed market still gets one fetch while we have nothing to show (its last close).
      if (!isMarketOpen(cls, new Date(now)) && !missing) continue;
      if (!this.budget.take(insts.length, now)) continue;
      changed = true;
      this.lastQuotes.set(cls, now);
      try {
        const { quotes, failed } = await this.o.client.quotes(insts, now);
        for (const q of quotes) {
          this.quotes.set(q.symbol, q);
          await this.o.store.putQuote(q);
        }
        if (failed.length) {
          // Usually "not on your plan": stop asking for a day instead of spending credits every poll.
          for (const s of failed) this.parkedUntil.set(s, now + PARK_MS);
          this.log(`no quote for ${failed.join(", ")} (plan or symbol), retry in 24 h`);
        }
      } catch (err) {
        this.handleError(err, `quotes ${cls}`, now);
      }
    }

    for (const cls of this.classes) {
      const insts = this.of(cls).filter((i) => (this.parkedUntil.get(i.symbol) ?? 0) <= now);
      if (insts.length === 0) continue;
      const lastTry = this.lastCandles.get(cls) ?? -Infinity;
      if (now - lastTry < poll) continue;
      const ages = insts.map((i) => now - (this.candles.get(i.symbol)?.updatedAt ?? -Infinity));
      const missing = ages.some((a) => a === Infinity);
      const stale = Math.max(...ages) >= CANDLE_REFRESH_MS && isMarketOpen(cls, new Date(now));
      if (!missing && !stale) continue;
      if (!this.budget.take(insts.length, now)) continue;
      changed = true;
      this.lastCandles.set(cls, now);
      try {
        for (const c of await this.o.client.candles(insts, now)) {
          this.candles.set(c.symbol, c);
          await this.o.store.putCandles(c);
        }
      } catch (err) {
        this.handleError(err, `candles ${cls}`, now);
      }
    }

    if (changed) await this.persist(now);
  }

  private handleError(err: unknown, what: string, now: number) {
    if (err instanceof TwelveDataError && err.code === 429) this.budget.exhaustMinute(now);
    this.log(`${what} failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  private async persist(now: number) {
    await Promise.all([
      this.o.snapshots.save(SNAPSHOT_KEYS.quotes, [...this.quotes.values()]),
      this.o.snapshots.save(SNAPSHOT_KEYS.candles, [...this.candles.values()]),
      this.o.snapshots.save(SNAPSHOT_KEYS.credits, this.budget.state(now)),
    ]).catch((err: unknown) => this.log(`snapshot save failed: ${String(err)}`));
  }

  creditsUsedToday() {
    return this.budget.state(this.now()).used;
  }
}
