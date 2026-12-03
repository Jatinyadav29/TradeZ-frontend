import { describe, expect, it, vi } from "vitest";
import { CalendarRefresher, normalizeFfCalendar } from "../../src/market/calendar.js";
import { MemorySnapshotRepo } from "../../src/market/snapshots.js";
import { MemoryMarketStore } from "../../src/market/store.js";

const FEED = [
  {
    title: "CPI y/y",
    country: "USD",
    date: "2026-12-03T08:30:00-05:00",
    impact: "High",
    forecast: "3.1%",
    previous: "3.4%",
  },
  {
    title: "Bank Holiday",
    country: "All",
    date: "2026-12-02T00:00:00-05:00",
    impact: "Holiday",
    forecast: "",
    previous: "",
  },
  { title: "Speech", country: "gbp", date: "2026-12-03T13:00:00-05:00", impact: "Non-Economic" },
  { title: "Broken", country: "USD", date: "not a date", impact: "High" },
  { nope: true },
];

describe("normalizeFfCalendar", () => {
  it("maps rows to UTC events, sorted, with blank values as null", () => {
    const events = normalizeFfCalendar(FEED);
    expect(events.map((e) => e.title)).toEqual(["Bank Holiday", "CPI y/y", "Speech"]);
    expect(events[1]).toMatchObject({
      currency: "USD",
      impact: "High",
      at: "2026-12-03T13:30:00.000Z",
      actual: null,
      forecast: "3.1%",
      previous: "3.4%",
    });
    expect(events[0]).toMatchObject({ currency: "ALL", impact: "Holiday", forecast: null });
    expect(events[2]).toMatchObject({ currency: "GBP", impact: "Low" });
  });
  it("gives stable ids", () => {
    expect(normalizeFfCalendar(FEED)[1]!.id).toBe(normalizeFfCalendar(FEED)[1]!.id);
  });
  it("rejects a feed that isn't a list", () => {
    expect(() => normalizeFfCalendar({ error: "rate limited" })).toThrow();
  });
});

function setup(
  fetchImpl: () => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>,
) {
  const now = { t: Date.parse("2026-12-03T00:00:00Z") };
  const store = new MemoryMarketStore();
  const snapshots = new MemorySnapshotRepo();
  const fetchFn = vi.fn(fetchImpl);
  const r = new CalendarRefresher({
    store,
    snapshots,
    fetchFn,
    now: () => now.t,
    log: () => undefined,
  });
  return { r, store, snapshots, fetchFn, now };
}

describe("CalendarRefresher", () => {
  it("fetches, stores and snapshots; then waits 6 h", async () => {
    const { r, store, snapshots, fetchFn, now } = setup(async () => ({
      ok: true,
      status: 200,
      json: async () => FEED,
    }));
    await r.refreshIfDue();
    expect((await store.getCalendar())?.events).toHaveLength(3);
    expect(snapshots.items.has("calendar:ff")).toBe(true);
    now.t += 5 * 60 * 60_000;
    await r.refreshIfDue();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    now.t += 60 * 60_000;
    await r.refreshIfDue();
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("keeps the last copy when a fetch fails and backs off 30 min", async () => {
    let fail = false;
    const { r, store, fetchFn, now } = setup(async () =>
      fail
        ? { ok: false, status: 429, json: async () => ({}) }
        : { ok: true, status: 200, json: async () => FEED },
    );
    await r.refreshIfDue();
    fail = true;
    now.t += 7 * 60 * 60_000;
    await r.refreshIfDue();
    expect((await store.getCalendar())?.events).toHaveLength(3);
    now.t += 10 * 60_000;
    await r.refreshIfDue();
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("restores the snapshot without fetching when it is fresh", async () => {
    const first = setup(async () => ({ ok: true, status: 200, json: async () => FEED }));
    await first.r.refreshIfDue();
    const store = new MemoryMarketStore();
    const fetchFn = vi.fn();
    const r = new CalendarRefresher({
      store,
      snapshots: first.snapshots,
      fetchFn,
      now: () => first.now.t + 60_000,
      log: () => undefined,
    });
    await r.restore();
    await r.refreshIfDue();
    expect((await store.getCalendar())?.events).toHaveLength(3);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
