import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../client";
import { subscribeQuotes } from "../socket";
import { mergeLiveQuotes, toUiQuote, toUiCalendarEvent } from "../adapters";

/** Re-render every `ms` so "stale" shows up even when nothing new arrives. */
export function useNow(ms = 5_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/**
 * Quotes for one asset class (or all): REST snapshot (refreshed every minute) + live socket ticks.
 * Returns UI rows with a freshness status recomputed every 5 s.
 */
export function useMarketQuotes(assetClass) {
  const query = useQuery({
    queryKey: ["market", "quotes", assetClass ?? "all"],
    queryFn: async () => {
      const d = await api("/market/quotes", { query: { class: assetClass } });
      // Clock offset between this browser and the server, measured once per fetch.
      return { ...d, skew: d.serverTime - Date.now() };
    },
    refetchInterval: 60_000,
  });

  const symbols = useMemo(
    () => (query.data?.items ?? []).map((i) => i.symbol),
    [query.data?.items],
  );
  const symbolsKey = symbols.join(",");
  const [live, setLive] = useState({});

  useEffect(() => {
    if (!symbolsKey) return undefined;
    const wanted = new Set(symbolsKey.split(","));
    return subscribeQuotes([...wanted], (quotes) => {
      const mine = quotes.filter((q) => wanted.has(q.symbol));
      if (mine.length) setLive((prev) => mergeLiveQuotes(prev, mine));
    });
  }, [symbolsKey]);

  const now = useNow();
  const rows = useMemo(() => {
    const skew = query.data?.skew ?? 0;
    return (query.data?.items ?? []).map((item) =>
      toUiQuote(item, live[item.symbol], now + skew),
    );
  }, [query.data, live, now]);

  return { ...query, rows };
}

/** This week's economic events with Today/Tomorrow/This Week buckets in the user's timezone. */
export function useEconomicCalendar() {
  return useQuery({
    queryKey: ["market", "calendar", "week"],
    queryFn: () => api("/market/calendar", { query: { range: "week" } }),
    staleTime: 10 * 60_000,
    refetchInterval: 30 * 60_000,
    select: (d) => ({
      timezone: d.timezone,
      status: d.status,
      events: d.items.map((e) => toUiCalendarEvent(e, d.today, d.tomorrow)),
    }),
  });
}
