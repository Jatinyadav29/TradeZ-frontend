import { describe, expect, it } from "vitest";
import { mergeLiveQuotes, timezoneLabel, to12h, toUiCalendarEvent, toUiQuote } from "../api/adapters";

const base = {
  symbol: "BTC/USD", name: "Bitcoin", assetClass: "crypto", decimals: 2, price: 10, change: 1, changePercent: 2,
  ts: 0, receivedAt: 1_000, status: "live", staleAfterMs: 120_000, sparkline: [1, 2],
};

describe("toUiQuote", () => {
  it("uses a newer live tick and keeps the sparkline", () => {
    const ui = toUiQuote(base, { ...base, price: 11, receivedAt: 2_000 }, 2_500);
    expect(ui).toMatchObject({ price: 11, status: "live", sparkline: [{ price: 1 }, { price: 2 }] });
  });
  it("ignores an older live tick", () => {
    expect(toUiQuote(base, { ...base, price: 9, receivedAt: 500 }, 1_500).price).toBe(10);
  });
  it("goes stale past staleAfterMs; polled quotes are delayed while fresh", () => {
    expect(toUiQuote(base, undefined, 1_000 + 120_001).status).toBe("stale");
    expect(toUiQuote({ ...base, assetClass: "forex", status: "delayed" }, undefined, 2_000).status).toBe("delayed");
  });
  it("keeps closed and unavailable", () => {
    expect(toUiQuote({ ...base, status: "closed" }, undefined, 10 ** 9).status).toBe("closed");
    expect(toUiQuote({ ...base, price: null, status: "unavailable" }, undefined, 0)).toMatchObject({ price: null, status: "unavailable" });
  });
});

describe("mergeLiveQuotes", () => {
  it("keeps the newest per symbol and returns the same object when nothing changed", () => {
    const prev = { A: { symbol: "A", receivedAt: 5 } };
    expect(mergeLiveQuotes(prev, [{ symbol: "A", receivedAt: 4 }])).toBe(prev);
    expect(mergeLiveQuotes(prev, [{ symbol: "A", receivedAt: 6 }]).A.receivedAt).toBe(6);
  });
});

describe("calendar adapters", () => {
  it("formats 12-hour times", () => {
    expect(to12h("00:30")).toBe("12:30 AM");
    expect(to12h("12:00")).toBe("12:00 PM");
    expect(to12h("19:05")).toBe("07:05 PM");
  });
  it("maps an event to the calendar row shape", () => {
    const e = { id: "1", title: "GDP", currency: "EUR", impact: "Holiday", localDate: "2026-12-07", localTime: "10:00", actual: null, forecast: "0.2%", previous: null };
    expect(toUiCalendarEvent(e, "2026-12-03", "2026-12-04")).toEqual({
      id: "1", day: "This Week", localDate: "2026-12-07", time: "10:00 AM", currency: "EUR", country: "EU",
      impact: "Low", event: "GDP", actual: "-", forecast: "0.2%", previous: "-",
    });
  });
  it("labels a timezone with its offset", () => {
    expect(timezoneLabel("Asia/Kolkata")).toBe("GMT+5:30 (Asia/Kolkata)");
    expect(timezoneLabel("Not/AZone")).toBe("Not/AZone");
  });
});
