import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { api, ApiError, resolveApiUrl } from "../api/client";
import {
  MAX_WAKE_RETRIES,
  retryDelay,
  shouldRetry,
  withWakeRetry,
} from "../api/retry";
import ApiStatusBanner from "../Components/ApiStatusBanner";

afterEach(() => vi.unstubAllGlobals());

describe("resolveApiUrl", () => {
  it("uses VITE_API_URL without a trailing slash", () => {
    expect(
      resolveApiUrl({ VITE_API_URL: "https://api.onrender.com/", PROD: true }),
    ).toEqual({ baseUrl: "https://api.onrender.com", configError: null });
  });
  it("never falls back to localhost in production", () => {
    const r = resolveApiUrl({ PROD: true });
    expect(r.baseUrl).toBeNull();
    expect(r.configError).toMatch(/VITE_API_URL is not set/);
  });
  it("falls back to localhost:4000 in dev", () => {
    expect(resolveApiUrl({ PROD: false }).baseUrl).toBe("http://localhost:4000");
  });
});

describe("retry policy", () => {
  const net = new ApiError(0, "NETWORK", "x");
  it("retries only status 0, up to the limit", () => {
    expect(shouldRetry(0, net)).toBe(true);
    expect(shouldRetry(MAX_WAKE_RETRIES - 1, net)).toBe(true);
    expect(shouldRetry(MAX_WAKE_RETRIES, net)).toBe(false);
    expect(shouldRetry(0, new ApiError(500, "X", "x"))).toBe(false);
    expect(shouldRetry(0, new ApiError(401, "X", "x"))).toBe(false);
    expect(shouldRetry(0, new Error("plain"))).toBe(false);
  });
  it("backs off exponentially, capped at 10 s", () => {
    expect([0, 1, 2, 3, 4, 5].map(retryDelay)).toEqual([
      1000, 2000, 4000, 8000, 10000, 10000,
    ]);
  });
  it("withWakeRetry retries a waking server, then succeeds", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(net)
      .mockRejectedValueOnce(net)
      .mockResolvedValue("ok");
    const onRetry = vi.fn();
    await expect(
      withWakeRetry(fn, { onRetry, sleep: async () => {} }),
    ).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });
  it("withWakeRetry does not retry HTTP errors (e.g. 503 DEMO_NOT_SEEDED)", async () => {
    const err = new ApiError(503, "DEMO_NOT_SEEDED", "x");
    const fn = vi.fn().mockRejectedValue(err);
    await expect(withWakeRetry(fn, { sleep: async () => {} })).rejects.toBe(err);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("api()", () => {
  it("maps a failed fetch to status 0 with a wake-up message", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(api("/health", { auth: false })).rejects.toMatchObject({
      status: 0,
      code: "NETWORK",
      message: expect.stringMatching(/waking up/),
    });
  });
  it("maps a timeout to status 0 TIMEOUT", async () => {
    const e = new DOMException("timed out", "TimeoutError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(e));
    await expect(api("/health", { auth: false })).rejects.toMatchObject({
      status: 0,
      code: "TIMEOUT",
    });
  });
  it("only GETs get a timeout signal", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    await api("/a", { auth: false });
    await api("/b", { method: "POST", body: {}, auth: false });
    expect(fetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(fetch.mock.calls[1][1].signal).toBeUndefined();
  });
});

describe("ApiStatusBanner", () => {
  it("shows 'Server is waking up' while a query retries after status 0", async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: shouldRetry, retryDelay: () => 60_000 } },
    });
    render(
      <QueryClientProvider client={qc}>
        <ApiStatusBanner />
      </QueryClientProvider>,
    );
    expect(screen.queryByRole("status")).toBeNull();
    await act(async () => {
      qc.fetchQuery({
        queryKey: ["x"],
        queryFn: () => Promise.reject(new ApiError(0, "NETWORK", "x")),
      }).catch(() => {});
    });
    expect((await screen.findByRole("status")).textContent).toMatch(
      /Server is waking up, retrying/,
    );
    qc.clear();
  });
});
