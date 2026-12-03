import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const NOW = Date.now();
const item = (symbol, assetClass, over = {}) => ({
  symbol,
  name: `${symbol} name`,
  assetClass,
  decimals: assetClass === "forex" ? 4 : 2,
  price: 1,
  change: 0.01,
  changePercent: 0.5,
  ts: NOW,
  receivedAt: NOW,
  status: assetClass === "crypto" ? "live" : "delayed",
  staleAfterMs: assetClass === "crypto" ? 120_000 : 35 * 60_000,
  sparkline: [1, 2, 3],
  ...over,
});

const QUOTES = {
  forex: [
    item("EUR/USD", "forex", { price: 1.08136, changePercent: -0.2343 }),
    item("GBP/USD", "forex", { price: null, change: null, changePercent: null, receivedAt: null, status: "unavailable", sparkline: [] }),
  ],
  crypto: [item("BTC/USD", "crypto", { price: 52487.19, changePercent: -12.342 })],
  indices: [item("SPY", "indices", { status: "closed", price: 600.5 })],
};
const ALL = [...QUOTES.forex, ...QUOTES.crypto, ...QUOTES.indices];

const CALENDAR = {
  timezone: "Asia/Kolkata",
  today: "2026-12-03",
  tomorrow: "2026-12-04",
  status: "ok",
  items: [
    { id: "a", title: "CPI y/y", currency: "USD", impact: "High", at: "x", localDate: "2026-12-03", localTime: "19:00", actual: null, forecast: "3.1%", previous: "3.4%" },
    { id: "b", title: "Bank Holiday", currency: "ALL", impact: "Holiday", at: "x", localDate: "2026-12-04", localTime: "05:30", actual: null, forecast: null, previous: null },
  ],
};

let calendarResponse = CALENDAR;
vi.mock("../api/client", () => ({
  api: vi.fn(async (path, opts = {}) => {
    if (path === "/market/quotes") {
      const items = opts.query?.class ? QUOTES[opts.query.class] : ALL;
      return { items, serverTime: Date.now() };
    }
    if (path === "/market/calendar") return calendarResponse;
    throw new Error(`no fixture for ${path}`);
  }),
  setTokenGetter: vi.fn(),
}));

/** Fake socket: tests push ticks through the captured callbacks. */
const subscribers = [];
vi.mock("../api/socket", () => ({
  subscribeQuotes: vi.fn((symbols, cb) => {
    const sub = { symbols, cb };
    subscribers.push(sub);
    return () => subscribers.splice(subscribers.indexOf(sub), 1);
  }),
  reconnectQuoteSocket: vi.fn(),
}));

const { default: WatchlistTable } = await import("../Components/market/WatchlistTable");
const { default: EconomicCalendar } = await import("../Components/market/EconomicCalendar");
const { default: LiveFeed } = await import("../Components/market/LiveFeed");

function renderUi(ui) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  vi.useRealTimers();
  calendarResponse = CALENDAR;
});

describe("Market Overview (watchlist) on API data", () => {
  it("shows forex quotes with their status, never a made-up price", async () => {
    renderUi(<WatchlistTable />);
    expect(await screen.findByText("1.0814")).toBeTruthy();
    expect(screen.getByText("-0.23%")).toBeTruthy();
    expect(screen.getByTestId("status-EUR/USD").textContent).toContain("Delayed");
    expect(screen.getByTestId("status-GBP/USD").textContent).toContain("Unavailable");
    expect(screen.getByText("—", { selector: "td" })).toBeTruthy();
  });

  it("switches class and applies live socket ticks", async () => {
    renderUi(<WatchlistTable />);
    await screen.findByText("1.0814");
    act(() => screen.getByText("Crypto").click());
    expect(await screen.findByText("$52,487.19")).toBeTruthy();
    expect(screen.queryByTestId("status-BTC/USD")).toBeNull(); // live: no label

    const sub = subscribers.find((s) => s.symbols.includes("BTC/USD"));
    act(() =>
      sub.cb([{ symbol: "BTC/USD", price: 53000.5, change: 1, changePercent: 1.5, ts: Date.now(), receivedAt: Date.now() + 1, source: "binance" }]),
    );
    expect(await screen.findByText("$53,000.50")).toBeTruthy();
    expect(screen.getByText("+1.50%")).toBeTruthy();
  });

  it("marks a crypto quote stale after 2 minutes without ticks", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderUi(<WatchlistTable />);
    act(() => screen.getByText("Crypto").click());
    await screen.findByText("$52,487.19");
    await act(async () => {
      vi.advanceTimersByTime(125_000);
    });
    expect(screen.getByTestId("status-BTC/USD").textContent).toContain("Stale");
  });

  it("says when a market is closed", async () => {
    renderUi(<WatchlistTable />);
    await screen.findByText("1.0814");
    act(() => screen.getByText("Indices").click());
    expect((await screen.findByTestId("status-SPY")).textContent).toContain("Market closed");
  });
});

describe("Ticker", () => {
  it("scrolls real quotes only (no fake stocks)", async () => {
    renderUi(<LiveFeed />);
    expect((await screen.findAllByText("BTC/USD")).length).toBeGreaterThan(0);
    expect(screen.queryByText("NVDA")).toBeNull();
    expect(screen.queryByText("GBP/USD")).toBeNull(); // no price → not in the ticker
  });
});

describe("Economic Calendar on API data", () => {
  it("buckets events in the user's timezone and labels it", async () => {
    renderUi(<EconomicCalendar />);
    expect(await screen.findByText("CPI y/y")).toBeTruthy();
    expect(screen.getByText("GMT+5:30 (Asia/Kolkata)")).toBeTruthy();
    expect(screen.getByText("07:00 PM")).toBeTruthy();
    expect(screen.queryByText("Bank Holiday")).toBeNull(); // tomorrow, not today
    act(() => screen.getByText("Tomorrow").click());
    const row = (await screen.findByText("Bank Holiday")).closest("div.grid");
    expect(within(row).getByText("05:30 AM")).toBeTruthy();
    expect(within(row).getByText("Low")).toBeTruthy();
  });

  it("explains when the calendar is unavailable", async () => {
    calendarResponse = { ...CALENDAR, status: "unavailable", items: [] };
    renderUi(<EconomicCalendar />);
    expect(await screen.findByText("The economic calendar is unavailable right now.")).toBeTruthy();
  });
});
