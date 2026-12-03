import { z } from "zod";

export const ASSET_CLASSES = ["crypto", "forex", "indices"] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

/** Latest price for one catalog symbol. Times are epoch milliseconds (UTC). */
export const quoteSchema = z.object({
  symbol: z.string().min(1),
  price: z.number().finite(),
  /** Absolute change vs. the previous close / 24 h ago. */
  change: z.number().finite(),
  changePercent: z.number().finite(),
  /** When the provider says the price is from. */
  ts: z.number().int().nonnegative(),
  /** When the worker received it. */
  receivedAt: z.number().int().nonnegative(),
  source: z.enum(["binance", "twelvedata"]),
});
export type Quote = z.infer<typeof quoteSchema>;

/** Hourly closes for the 7-day sparkline, oldest first. */
export const candlesSchema = z.object({
  symbol: z.string().min(1),
  intervalMs: z.number().int().positive(),
  /** Open time of the first close. */
  from: z.number().int().nonnegative(),
  closes: z.array(z.number().finite()),
  updatedAt: z.number().int().nonnegative(),
});
export type Candles = z.infer<typeof candlesSchema>;

export const IMPACTS = ["High", "Medium", "Low", "Holiday"] as const;

export const calendarEventSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  /** ISO 4217 code, or "ALL" for global events. */
  currency: z.string().min(1),
  impact: z.enum(IMPACTS),
  /** UTC instant, ISO 8601. */
  at: z.string().datetime({ offset: true }),
  actual: z.string().nullable(),
  forecast: z.string().nullable(),
  previous: z.string().nullable(),
});
export type CalendarEvent = z.infer<typeof calendarEventSchema>;

export const calendarWeekSchema = z.object({
  events: z.array(calendarEventSchema),
  fetchedAt: z.number().int().nonnegative(),
  source: z.string().min(1),
});
export type CalendarWeek = z.infer<typeof calendarWeekSchema>;

/** What the client is told about a quote's freshness. */
export type QuoteStatus = "live" | "delayed" | "closed" | "stale" | "unavailable";
