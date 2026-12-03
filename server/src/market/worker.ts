import {
  BinanceStream,
  fetchBinanceCandles,
  HOUR_MS,
  type FetchLike,
  type WsFactory,
} from "./binance.js";
import { CalendarRefresher } from "./calendar.js";
import { instrumentsFrom } from "./catalog.js";
import type { SnapshotRepo } from "./snapshots.js";
import type { MarketStore } from "./store.js";
import { TwelveDataClient, TwelveDataPoller } from "./twelvedata.js";

export interface MarketWorkerConfig {
  store: MarketStore;
  snapshots: SnapshotRepo;
  binanceWsUrl: string;
  binanceApiUrl: string;
  twelveDataApiKey?: string;
  pollMinutes: number;
  /** Test seams. */
  fetchFn?: FetchLike;
  wsFactory?: WsFactory;
  log?: (msg: string) => void;
}

export interface MarketWorker {
  stop(): void;
  /** One line for the startup report. */
  describe(): string;
}

/**
 * Starts every market feed. It writes only to the store (ADR-27): the same function runs inside the
 * API (inline) or in its own process (`npm run worker`), and the API can't tell the difference.
 */
export async function startMarketWorker(cfg: MarketWorkerConfig): Promise<MarketWorker> {
  const log = cfg.log ?? ((m: string) => console.log(`[market] ${m}`));
  const stops: (() => void)[] = [];

  const crypto = instrumentsFrom("binance");
  const stream = new BinanceStream({
    wsUrl: cfg.binanceWsUrl,
    instruments: crypto,
    onQuote: (q) => void cfg.store.putQuote(q).catch((e: unknown) => log(`putQuote: ${String(e)}`)),
    wsFactory: cfg.wsFactory,
  });
  stream.start();
  stops.push(() => stream.stop());

  // Crypto sparklines: Binance klines are free, so refresh hourly.
  const refreshCryptoCandles = async () => {
    for (const inst of crypto) {
      try {
        await cfg.store.putCandles(
          await fetchBinanceCandles(inst, { apiUrl: cfg.binanceApiUrl, fetchFn: cfg.fetchFn }),
        );
      } catch (err) {
        log(`klines ${inst.symbol}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };
  void refreshCryptoCandles();
  const candleTimer = setInterval(() => void refreshCryptoCandles(), HOUR_MS);
  stops.push(() => clearInterval(candleTimer));

  let polled = "off (no TWELVE_DATA_API_KEY)";
  if (cfg.twelveDataApiKey) {
    const poller = new TwelveDataPoller({
      client: new TwelveDataClient({ apiKey: cfg.twelveDataApiKey, fetchFn: cfg.fetchFn }),
      instruments: instrumentsFrom("twelvedata"),
      store: cfg.store,
      snapshots: cfg.snapshots,
      pollMinutes: cfg.pollMinutes,
    });
    await poller.restore();
    poller.start();
    stops.push(() => poller.stop());
    polled = `every ${cfg.pollMinutes} min while open`;
  }

  const calendar = new CalendarRefresher({
    store: cfg.store,
    snapshots: cfg.snapshots,
    fetchFn: cfg.fetchFn,
  });
  await calendar.restore();
  calendar.start();
  stops.push(() => calendar.stop());

  return {
    stop: () => stops.forEach((s) => s()),
    describe: () =>
      `store=${cfg.store.kind} crypto=${crypto.length} live (binance) · forex/etf=${polled} · calendar=forexfactory 6h`,
  };
}
