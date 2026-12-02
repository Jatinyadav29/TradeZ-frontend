import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../client";
import { toUiTrade } from "../adapters";

const useAnalytics = (name, query = {}, opts = {}) =>
  useQuery({
    queryKey: ["analytics", name, query],
    queryFn: () => api(`/analytics/${name}`, { query }),
    placeholderData: keepPreviousData,
    ...opts,
  });

export const useSummary = (accountId) => useAnalytics("summary", { accountId });
export const useEquity = (range = "ALL", accountId) =>
  useAnalytics("equity", { range, accountId });
export const useCalendar = (month, accountId) =>
  useAnalytics("calendar", { month, accountId });
export const useByAsset = (accountId) =>
  useAnalytics("by-asset", { accountId });
export const useBySession = (accountId) =>
  useAnalytics("by-session", { accountId });
export const useRisk = (accountId) =>
  useAnalytics("risk", { accountId }, { refetchInterval: 60_000 });

/** Latest N closed trades (for the order-flow strip). */
export function useRecentTrades(limit = 8) {
  return useQuery({
    queryKey: ["trades", "recent", limit],
    queryFn: () => api("/trades", { query: { limit } }),
    select: (d) => d.items.map(toUiTrade),
  });
}
