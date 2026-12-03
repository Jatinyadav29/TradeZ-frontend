import type { AssetClass } from "./types.js";

const nyParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Weekday (0 = Sunday) and minutes since midnight in New York, DST included. */
export function newYorkClock(at: Date): { day: number; minutes: number } {
  const parts = Object.fromEntries(nyParts.formatToParts(at).map((p) => [p.type, p.value]));
  const day = WEEKDAYS.indexOf(parts.weekday ?? "");
  return { day, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

/**
 * Regular trading hours, no holiday calendar (a holiday just looks like a quiet open market).
 * Forex: Sunday 17:00 → Friday 17:00 New York. US ETFs: weekdays 09:30–16:00 New York.
 * Crypto never closes.
 */
export function isMarketOpen(assetClass: AssetClass, at: Date = new Date()): boolean {
  if (assetClass === "crypto") return true;
  const { day, minutes } = newYorkClock(at);
  if (assetClass === "forex") {
    if (day === 6) return false;
    if (day === 0) return minutes >= 17 * 60;
    if (day === 5) return minutes < 17 * 60;
    return true;
  }
  if (day === 0 || day === 6) return false;
  return minutes >= 9 * 60 + 30 && minutes < 16 * 60;
}
