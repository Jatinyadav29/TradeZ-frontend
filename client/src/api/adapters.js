// API shape → the shape existing components already render (keeps components unchanged).

export function toUiTrade(t) {
  const status = t.pnl > 0 ? "Win" : t.pnl < 0 ? "Loss" : "BE";
  return {
    ...t,
    id: t._id,
    asset: t.symbol,
    type: t.side === "long" ? "Long" : "Short",
    entry: t.entryPrice,
    exit: t.exitPrice,
    pnl: t.pnl,
    status,
    date: t.closedAt,
  };
}

/** For the edit form: API trade → form values (datetime-local strings). */
export function toFormValues(t) {
  const local = (iso) => {
    if (!iso) return "";
    const d = new Date(iso);
    const off = d.getTimezoneOffset() * 60_000;
    return new Date(d.getTime() - off).toISOString().slice(0, 16);
  };
  return {
    symbol: t?.symbol ?? "",
    assetClass: t?.assetClass ?? "forex",
    side: t?.side ?? "long",
    entryPrice: t?.entryPrice ?? "",
    exitPrice: t?.exitPrice ?? "",
    qty: t?.qty ?? "",
    stopLoss: t?.stopLoss ?? "",
    takeProfit: t?.takeProfit ?? "",
    fees: t?.fees ?? 0,
    openedAt: local(t?.openedAt),
    closedAt: local(t?.closedAt),
    setup: t?.setup ?? "",
    tags: (t?.tags ?? []).join(", "),
    notes: t?.notes ?? "",
  };
}

/** Form values → API body. Empty optional numbers become null; never sends pnl. */
export function fromFormValues(v) {
  const num = (x) =>
    x === "" || x === null || x === undefined ? undefined : Number(x);
  const optional = (x) =>
    x === "" || x === null || x === undefined ? null : Number(x);
  return {
    symbol: v.symbol.trim(),
    assetClass: v.assetClass,
    side: v.side,
    entryPrice: num(v.entryPrice),
    exitPrice: num(v.exitPrice),
    qty: num(v.qty),
    stopLoss: optional(v.stopLoss),
    takeProfit: optional(v.takeProfit),
    fees: num(v.fees) ?? 0,
    openedAt: v.openedAt ? new Date(v.openedAt).toISOString() : undefined,
    closedAt: v.closedAt ? new Date(v.closedAt).toISOString() : undefined,
    setup: v.setup.trim() || undefined,
    tags: v.tags
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    notes: v.notes.trim() || undefined,
  };
}

// ---- Market (Phase 3) ----

/** Keep the newest quote per symbol (socket ticks can arrive out of order across reconnects). */
export function mergeLiveQuotes(prev, quotes) {
  let next = prev;
  for (const q of quotes) {
    if ((prev[q.symbol]?.receivedAt ?? -1) >= q.receivedAt) continue;
    if (next === prev) next = { ...prev };
    next[q.symbol] = q;
  }
  return next;
}

/**
 * API quote (+ newer live tick) → watchlist/ticker row. Status follows ARCHITECTURE → Market data:
 * a quote older than staleAfterMs is "stale" — a frozen number is never shown as live.
 */
export function toUiQuote(item, liveQuote, serverNow) {
  const useLive = liveQuote && liveQuote.receivedAt > (item.receivedAt ?? -1);
  const q = useLive ? liveQuote : item;
  const hasPrice = typeof q.price === "number";
  let status = item.status;
  if (!hasPrice) status = "unavailable";
  else if (item.status !== "closed") {
    const fresh = serverNow - q.receivedAt <= item.staleAfterMs;
    status = !fresh ? "stale" : item.assetClass === "crypto" ? "live" : "delayed";
  }
  return {
    symbol: item.symbol,
    name: item.name,
    assetClass: item.assetClass,
    decimals: item.decimals,
    price: hasPrice ? q.price : null,
    change: q.change ?? null,
    changePercent: q.changePercent ?? null,
    isUp: (q.changePercent ?? 0) >= 0,
    status,
    sparkline: (item.sparkline ?? []).map((price) => ({ price })),
  };
}

const CURRENCY_COUNTRY = {
  USD: "US",
  EUR: "EU",
  GBP: "GB",
  JPY: "JP",
  CAD: "CA",
  AUD: "AU",
  NZD: "NZ",
  CHF: "CH",
  CNY: "CN",
  ALL: "ALL",
};

/** "14:05" → "02:05 PM" (the calendar's existing time format). */
export function to12h(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  return `${String(h % 12 || 12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** API event → the row shape EconomicCalendar already renders. */
export function toUiCalendarEvent(e, today, tomorrow) {
  return {
    id: e.id,
    day: e.localDate === today ? "Today" : e.localDate === tomorrow ? "Tomorrow" : "This Week",
    localDate: e.localDate,
    time: to12h(e.localTime),
    currency: e.currency === "ALL" ? "All" : e.currency,
    country: CURRENCY_COUNTRY[e.currency] ?? e.currency.slice(0, 2),
    // The filter has High/Medium/Low; holidays sit with Low but keep their title.
    impact: e.impact === "Holiday" ? "Low" : e.impact,
    event: e.title,
    actual: e.actual ?? "-",
    forecast: e.forecast ?? "-",
    previous: e.previous ?? "-",
  };
}

/** "Asia/Kolkata" → "GMT+5:30 (Asia/Kolkata)" for the calendar header. */
export function timezoneLabel(tz, at = new Date()) {
  try {
    const offset = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" })
      .formatToParts(at)
      .find((p) => p.type === "timeZoneName")?.value;
    return offset ? `${offset} (${tz})` : tz;
  } catch {
    return tz;
  }
}

const INSIGHT_REASON_NOTES = {
  no_key: "AI is not configured — showing rule-based insights.",
  daily_limit: "Daily AI limit reached — showing rule-based insights.",
  llm_error: "AI was unavailable — showing rule-based insights.",
  invalid_output: "AI answer failed our checks — showing rule-based insights.",
};

/** GET /insights → AI Insight card props. */
export function toInsightCard(res) {
  const isAi = res.source === "ai";
  const n = res.tradeCount ?? 0;
  return {
    items: (res.items ?? []).map((it, i) => ({
      ...it,
      key: `${i}-${it.metric}`,
    })),
    isAi,
    sourceLabel: isAi ? "AI" : "Rules",
    basis: `From your last ${n.toLocaleString("en-US")} trade${n === 1 ? "" : "s"}`,
    note: isAi ? null : (INSIGHT_REASON_NOTES[res.reason] ?? null),
    model: res.model ?? null,
    generatedAt: res.generatedAt ?? null,
  };
}
