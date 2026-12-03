// Auth wiring: the real <AuthBridge> + api client, with only Clerk's useAuth and fetch mocked.
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const clerk = vi.hoisted(() => ({ auth: null }));
vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => clerk.auth,
  RedirectToSignIn: () => <div>redirect-to-sign-in</div>,
}));

const { AuthBridge } = await import("../api/auth");
const { default: ProtectedRoute } = await import("../Components/ProtectedRoute");
const { useSummary } = await import("../api/hooks/useAnalytics");

const DEMO_KEY = "tradez_demo_session";

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const unauthorized = () =>
  json(401, { error: { code: "UNAUTHORIZED", message: "Authentication required" } });

function signedIn(getToken) {
  clerk.auth = { isLoaded: true, isSignedIn: true, userId: "user_1", getToken };
}
function signedOut() {
  clerk.auth = {
    isLoaded: true,
    isSignedIn: false,
    userId: null,
    getToken: vi.fn(async () => null),
  };
}

function Summary() {
  const { data, error } = useSummary();
  if (error) return <div>error: {error.message}</div>;
  return <div>{data ? `balance ${data.balance}` : "loading"}</div>;
}

function tree(qc) {
  return (
    <QueryClientProvider client={qc}>
      <AuthBridge>
        <ProtectedRoute>
          <Summary />
        </ProtectedRoute>
      </AuthBridge>
    </QueryClientProvider>
  );
}

function renderApp() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = render(tree(qc));
  return { ...utils, qc, rerenderApp: () => utils.rerender(tree(qc)) };
}

const summaryCalls = (fetch) =>
  fetch.mock.calls.filter(([url]) => String(url).includes("/analytics/summary"));
const authHeader = (call) => call[1].headers.Authorization;

let fetch;
beforeEach(() => {
  fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  sessionStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe("AuthBridge token wiring", () => {
  it("regression: the first /analytics/summary request carries the Clerk token", async () => {
    signedIn(vi.fn(async () => "tok"));
    fetch.mockResolvedValue(json(200, { balance: 100 }));

    renderApp();

    expect(await screen.findByText("balance 100")).toBeTruthy();
    const calls = summaryCalls(fetch);
    expect(calls.length).toBeGreaterThan(0);
    expect(authHeader(calls[0])).toBe("Bearer tok");
  });

  it("demo mode: a stored demo token is sent on the first request", async () => {
    signedOut();
    sessionStorage.setItem(
      DEMO_KEY,
      JSON.stringify({ token: "demo-tok", expiresAt: Date.now() + 3_600_000 }),
    );
    fetch.mockResolvedValue(json(200, { balance: 7 }));

    renderApp();

    expect(await screen.findByText("balance 7")).toBeTruthy();
    expect(authHeader(summaryCalls(fetch)[0])).toBe("Bearer demo-tok");
  });

  it("does not render /app children before Clerk has loaded", () => {
    clerk.auth = { isLoaded: false, isSignedIn: undefined, userId: undefined, getToken: vi.fn() };
    renderApp();
    expect(screen.queryByText("loading")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("401 recovery", () => {
  it("refreshes the Clerk token (skipCache) and retries the request once", async () => {
    const getToken = vi.fn(async (opts) => (opts?.skipCache ? "fresh" : "stale"));
    signedIn(getToken);
    fetch.mockResolvedValueOnce(unauthorized()).mockResolvedValue(json(200, { balance: 42 }));

    renderApp();

    expect(await screen.findByText("balance 42")).toBeTruthy();
    const calls = summaryCalls(fetch);
    expect(calls).toHaveLength(2);
    expect(authHeader(calls[0])).toBe("Bearer stale");
    expect(authHeader(calls[1])).toBe("Bearer fresh");
    expect(getToken).toHaveBeenCalledWith({ skipCache: true });
  });

  it("shows the error when the retry is also 401 (no second retry)", async () => {
    signedIn(vi.fn(async () => "tok"));
    fetch.mockImplementation(async () => unauthorized());

    renderApp();

    expect(await screen.findByText("error: Authentication required")).toBeTruthy();
    expect(summaryCalls(fetch)).toHaveLength(2);
  });

  it("does not retry a 401 in demo mode (nothing to refresh)", async () => {
    signedOut();
    sessionStorage.setItem(
      DEMO_KEY,
      JSON.stringify({ token: "demo-tok", expiresAt: Date.now() + 3_600_000 }),
    );
    fetch.mockImplementation(async () => unauthorized());

    renderApp();

    expect(await screen.findByText("error: Authentication required")).toBeTruthy();
    expect(summaryCalls(fetch)).toHaveLength(1);
  });
});

describe("auth state changes", () => {
  it("signing in after demo drops cached results and refetches with the Clerk token", async () => {
    signedOut();
    sessionStorage.setItem(
      DEMO_KEY,
      JSON.stringify({ token: "demo-tok", expiresAt: Date.now() + 3_600_000 }),
    );
    fetch.mockImplementation(async (url, init) =>
      init.headers.Authorization === "Bearer tok"
        ? json(200, { balance: 2 })
        : json(200, { balance: 1 }),
    );
    const { rerenderApp } = renderApp();
    expect(await screen.findByText("balance 1")).toBeTruthy();

    signedIn(vi.fn(async () => "tok"));
    await act(async () => rerenderApp());

    await waitFor(() => expect(screen.getByText("balance 2")).toBeTruthy());
    expect(sessionStorage.getItem(DEMO_KEY)).toBeNull();
    expect(authHeader(summaryCalls(fetch).at(-1))).toBe("Bearer tok");
  });
});
