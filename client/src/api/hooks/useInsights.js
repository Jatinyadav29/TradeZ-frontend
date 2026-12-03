import { useQuery } from "@tanstack/react-query";
import { api } from "../client";
import { toInsightCard } from "../adapters";

/**
 * GET /insights (Phase 4). Keyed under "analytics" so any trade write invalidates it with the
 * other dashboard queries; the server only calls the model again when the stats hash changes.
 */
export function useInsights(accountId) {
  return useQuery({
    queryKey: ["analytics", "insights", { accountId }],
    queryFn: () => api("/insights", { query: { accountId } }),
    select: toInsightCard,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}
