import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "../client";
import { toUiTrade } from "../adapters";

export const tradeKeys = {
  all: ["trades"],
  list: (filters) => ["trades", "list", filters],
};

export function useTradesInfinite(filters = {}) {
  return useInfiniteQuery({
    queryKey: tradeKeys.list(filters),
    queryFn: ({ pageParam }) =>
      api("/trades", { query: { ...filters, limit: 50, cursor: pageParam } }),
    initialPageParam: undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    select: (data) => ({
      ...data,
      trades: data.pages.flatMap((p) => p.items.map(toUiTrade)),
    }),
  });
}

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: () => api("/me"),
    staleTime: 5 * 60_000,
  });
}

/** Any trade write invalidates trade lists and every analytics query. */
function useInvalidateTrades() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: tradeKeys.all }),
      qc.invalidateQueries({ queryKey: ["analytics"] }),
    ]);
}

export function useCreateTrade() {
  const invalidate = useInvalidateTrades();
  return useMutation({
    mutationFn: (body) => api("/trades", { method: "POST", body }),
    onSuccess: invalidate,
  });
}

export function useUpdateTrade() {
  const invalidate = useInvalidateTrades();
  return useMutation({
    mutationFn: ({ id, body }) =>
      api(`/trades/${id}`, { method: "PATCH", body }),
    onSuccess: invalidate,
  });
}

export function useDeleteTrade() {
  const invalidate = useInvalidateTrades();
  return useMutation({
    mutationFn: (id) => api(`/trades/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
}

export function useImportPreview() {
  return useMutation({
    mutationFn: ({ file, format }) => {
      const form = new FormData();
      form.append("file", file);
      if (format) form.append("format", format);
      return api("/trades/import", { method: "POST", form });
    },
  });
}

export function useImportCommit() {
  const invalidate = useInvalidateTrades();
  return useMutation({
    mutationFn: (batchId) =>
      api(`/trades/import/${batchId}/commit`, { method: "POST" }),
    onSuccess: invalidate,
  });
}
