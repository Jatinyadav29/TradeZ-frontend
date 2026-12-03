import { CATALOG, instrumentsOf } from "../market/catalog.js";
import { quoteStatus, staleAfterMs } from "../market/status.js";
import type { MarketStore } from "../market/store.js";
import type { AssetClass, Candles, QuoteStatus } from "../market/types.js";
import { localDay } from "./analytics.service.js";

/** Sparklines are drawn ~100 px wide; more points than this add bytes, not detail. */
export const SPARKLINE_POINTS = 84;

export function downsample(values: readonly number[], max = SPARKLINE_POINTS): number[] {
  if (values.length <= max) return [...values];
  const step = (values.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => values[Math.round(i * step)]!);
}

export interface MarketQuoteDto {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  decimals: number;
  price: number | null;
  change: number | null;
  changePercent: number | null;
  ts: number | null;
  receivedAt: number | null;
  status: QuoteStatus;
  staleAfterMs: number;
  sparkline: number[];
}

/** Everything comes from the store: a page load never waits on a provider. */
export async function listQuotes(
  store: MarketStore,
  pollMinutes: number,
  assetClass?: AssetClass,
  now = Date.now(),
) {
  const insts = assetClass ? instrumentsOf(assetClass) : [...CATALOG];
  const symbols = insts.map((i) => i.symbol);
  const [quotes, candles] = await Promise.all([
    store.getQuotes(symbols),
    store.getCandles(symbols),
  ]);
  const items: MarketQuoteDto[] = insts.map((inst) => {
    const q = quotes.get(inst.symbol);
    const c: Candles | undefined = candles.get(inst.symbol);
    return {
      symbol: inst.symbol,
      name: inst.name,
      assetClass: inst.assetClass,
      decimals: inst.decimals,
      price: q?.price ?? null,
      change: q?.change ?? null,
      changePercent: q?.changePercent ?? null,
      ts: q?.ts ?? null,
      receivedAt: q?.receivedAt ?? null,
      status: quoteStatus(inst, q, pollMinutes, now),
      staleAfterMs: staleAfterMs(inst, pollMinutes),
      sparkline: c ? downsample(c.closes) : [],
    };
  });
  return { items, serverTime: now };
}

const localTime = (at: Date, tz: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);

/** Calendar events with date/time in the user's timezone (RULES #11). */
export async function listCalendar(
  store: MarketStore,
  range: "today" | "week",
  timezone: string,
  now = Date.now(),
) {
  const week = await store.getCalendar();
  const today = localDay(new Date(now), timezone);
  const tomorrow = localDay(new Date(now + 24 * 60 * 60_000), timezone);
  const items = (week?.events ?? [])
    .map((e) => {
      const at = new Date(e.at);
      return { ...e, localDate: localDay(at, timezone), localTime: localTime(at, timezone) };
    })
    .filter((e) => range === "week" || e.localDate === today);
  return {
    items,
    timezone,
    today,
    tomorrow,
    fetchedAt: week?.fetchedAt ?? null,
    source: week?.source ?? null,
    status: week ? ("ok" as const) : ("unavailable" as const),
  };
}
