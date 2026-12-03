import type { Instrument } from "./catalog.js";
import { isMarketOpen } from "./hours.js";
import type { Quote, QuoteStatus } from "./types.js";

/** Crypto streams; 2 minutes of silence means something is wrong. */
export const STREAM_STALE_MS = 2 * 60_000;

/** Polled quotes get two missed polls plus slack before they are called stale. */
export const polledStaleMs = (pollMinutes: number) => (2 * pollMinutes + 5) * 60_000;

export function staleAfterMs(inst: Instrument, pollMinutes: number) {
  return inst.source === "binance" ? STREAM_STALE_MS : polledStaleMs(pollMinutes);
}

/** Never call a frozen number live: age decides, and a closed market says so instead of "stale". */
export function quoteStatus(
  inst: Instrument,
  quote: Quote | undefined,
  pollMinutes: number,
  now: number = Date.now(),
): QuoteStatus {
  if (!quote) return "unavailable";
  if (!isMarketOpen(inst.assetClass, new Date(now))) return "closed";
  if (now - quote.receivedAt > staleAfterMs(inst, pollMinutes)) return "stale";
  return inst.source === "binance" ? "live" : "delayed";
}
