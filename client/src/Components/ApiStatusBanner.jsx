import React, { useCallback, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { API_CONFIG_ERROR } from "../api/client";
import { isNoResponse } from "../api/retry";

/** True while any query is retrying after a "no response" error (sleeping server). */
function useServerWaking() {
  const cache = useQueryClient().getQueryCache();
  const subscribe = useCallback((cb) => cache.subscribe(cb), [cache]);
  const snapshot = () =>
    cache
      .getAll()
      .some(
        (q) =>
          q.state.fetchStatus === "fetching" &&
          isNoResponse(q.state.fetchFailureReason),
      );
  return useSyncExternalStore(subscribe, snapshot, () => false);
}

/** Fixed overlay (no layout change): build misconfiguration or server wake-up. */
const ApiStatusBanner = () => {
  const waking = useServerWaking();

  if (API_CONFIG_ERROR) {
    return (
      <div
        role="alert"
        className="fixed top-0 inset-x-0 z-[100] bg-red-600 text-white text-xs sm:text-sm font-semibold text-center px-4 py-2"
      >
        Deployment misconfigured: {API_CONFIG_ERROR}
      </div>
    );
  }
  if (!waking) return null;
  return (
    <div
      role="status"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[100] bg-[#111] border border-amber-500/30 text-amber-300 text-xs font-semibold rounded-full px-4 py-2 shadow-lg"
    >
      Server is waking up, retrying…
    </div>
  );
};

export default ApiStatusBanner;
