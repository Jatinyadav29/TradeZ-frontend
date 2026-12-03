import { createHash } from "node:crypto";
import { z } from "zod";
import type { FetchLike } from "./binance.js";
import type { SnapshotRepo } from "./snapshots.js";
import type { MarketStore } from "./store.js";
import { calendarWeekSchema, type CalendarEvent, type CalendarWeek } from "./types.js";

export const FF_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
export const CALENDAR_REFRESH_MS = 6 * 60 * 60_000;
const SNAPSHOT_KEY = "calendar:ff";

const ffEvent = z.object({
  title: z.string().min(1),
  country: z.string().min(1),
  date: z.string().min(1),
  impact: z.string(),
  forecast: z.string().optional(),
  previous: z.string().optional(),
  actual: z.string().optional(),
});

const IMPACT: Record<string, CalendarEvent["impact"]> = {
  high: "High",
  medium: "Medium",
  low: "Low",
  holiday: "Holiday",
};

const blankToNull = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

/** ForexFactory's weekly feed → our events. Bad rows are dropped, not fatal. */
export function normalizeFfCalendar(json: unknown): CalendarEvent[] {
  if (!Array.isArray(json)) throw new Error("calendar feed is not a list");
  const out: CalendarEvent[] = [];
  for (const row of json) {
    const r = ffEvent.safeParse(row);
    if (!r.success) continue;
    const t = Date.parse(r.data.date);
    if (!Number.isFinite(t)) continue;
    const at = new Date(t).toISOString();
    const currency = r.data.country.toUpperCase();
    out.push({
      id: createHash("sha1").update(`${r.data.title}|${currency}|${at}`).digest("hex").slice(0, 16),
      title: r.data.title,
      currency,
      impact: IMPACT[r.data.impact.toLowerCase()] ?? "Low",
      at,
      // The free feed has no actual values; keep the field so a richer source can fill it.
      actual: blankToNull(r.data.actual),
      forecast: blankToNull(r.data.forecast),
      previous: blankToNull(r.data.previous),
    });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at) || a.title.localeCompare(b.title));
}

export interface CalendarRefresherOptions {
  store: MarketStore;
  snapshots: SnapshotRepo;
  fetchFn?: FetchLike;
  url?: string;
  now?: () => number;
  log?: (msg: string) => void;
}

/** Fetches the weekly calendar every 6 h; a failed fetch keeps the last good copy. */
export class CalendarRefresher {
  private last: CalendarWeek | null = null;
  private timer: NodeJS.Timeout | null = null;
  private lastTry = -Infinity;
  private now: () => number;
  private log: (msg: string) => void;

  constructor(private o: CalendarRefresherOptions) {
    this.now = o.now ?? Date.now;
    this.log = o.log ?? ((m) => console.log(`[market:calendar] ${m}`));
  }

  async restore() {
    const snap = await this.o.snapshots.load(SNAPSHOT_KEY).catch(() => null);
    const parsed = calendarWeekSchema.safeParse(snap?.data);
    if (parsed.success) {
      this.last = parsed.data;
      await this.o.store.putCalendar(parsed.data);
      this.log(`restored ${parsed.data.events.length} events`);
    }
  }

  start(checkEveryMs = 10 * 60_000) {
    if (this.timer) return;
    void this.refreshIfDue();
    this.timer = setInterval(() => void this.refreshIfDue(), checkEveryMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Fetch when the copy is older than 6 h; after a failure, wait 30 min before trying again. */
  async refreshIfDue() {
    const now = this.now();
    const age = this.last ? now - this.last.fetchedAt : Infinity;
    if (age < CALENDAR_REFRESH_MS || now - this.lastTry < 30 * 60_000) return;
    this.lastTry = now;
    try {
      const res = await (this.o.fetchFn ?? (fetch as FetchLike))(this.o.url ?? FF_URL, {
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const events = normalizeFfCalendar(await res.json());
      const week: CalendarWeek = { events, fetchedAt: now, source: "forexfactory" };
      this.last = week;
      await this.o.store.putCalendar(week);
      await this.o.snapshots.save(SNAPSHOT_KEY, week).catch(() => undefined);
      this.log(`fetched ${events.length} events`);
    } catch (err) {
      this.log(
        `fetch failed, keeping last copy: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
