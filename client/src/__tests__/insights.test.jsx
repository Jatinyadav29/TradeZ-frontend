import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { fixtures } from "./fixtures";
import { toInsightCard } from "../api/adapters";

let responses = {};
const calls = [];
vi.mock("../api/client", () => ({
  api: vi.fn(async (path, opts = {}) => {
    calls.push({ path, ...opts });
    const r = path in responses ? responses[path] : fixtures[path];
    if (r instanceof Error) throw r;
    if (r === undefined) throw new Error(`no fixture for ${path}`);
    return r;
  }),
  setTokenGetter: vi.fn(),
}));

const { store } = await import("../store/store");
const { AppAuthContext } = await import("../api/auth-context");
const { default: Dashboard } = await import("../Pages/Dashboard");

function renderDashboard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AppAuthContext.Provider
        value={{
          isDemo: true,
          isSignedIn: false,
          canAccessApp: true,
          isLoaded: true,
        }}
      >
        <Provider store={store}>
          <MemoryRouter>
            <Dashboard />
          </MemoryRouter>
        </Provider>
      </AppAuthContext.Provider>
    </QueryClientProvider>,
  );
}

const rulesResponse = (reason, extra = {}) => ({
  ...fixtures["/insights"],
  source: "rules",
  reason,
  model: null,
  promptVersion: null,
  ...extra,
});

beforeEach(() => {
  responses = {};
  calls.length = 0;
});

describe("toInsightCard", () => {
  it("labels an AI result with its trade count and no note", () => {
    const c = toInsightCard(fixtures["/insights"]);
    expect(c.isAi).toBe(true);
    expect(c.sourceLabel).toBe("AI");
    expect(c.basis).toBe("From your last 42 trades");
    expect(c.note).toBeNull();
    expect(c.model).toBe("claude-opus-5-5");
    expect(c.items).toHaveLength(2);
    expect(new Set(c.items.map((i) => i.key)).size).toBe(2);
  });

  it("explains why rules were used", () => {
    expect(toInsightCard(rulesResponse("no_key")).note).toMatch(
      /not configured/,
    );
    expect(toInsightCard(rulesResponse("daily_limit")).note).toMatch(
      /Daily AI limit/,
    );
    expect(toInsightCard(rulesResponse("llm_error")).note).toMatch(
      /unavailable/,
    );
    expect(toInsightCard(rulesResponse("invalid_output")).note).toMatch(
      /checks/,
    );
    expect(toInsightCard(rulesResponse("few_trades")).note).toBeNull();
    expect(toInsightCard(rulesResponse(null)).sourceLabel).toBe("Rules");
  });

  it("formats the trade count", () => {
    expect(toInsightCard(rulesResponse(null, { tradeCount: 1 })).basis).toBe(
      "From your last 1 trade",
    );
    expect(toInsightCard(rulesResponse(null, { tradeCount: 2216 })).basis).toBe(
      "From your last 2,216 trades",
    );
  });
});

describe("AI Insight card on the Dashboard", () => {
  it("renders AI items from /insights with the AI label", async () => {
    renderDashboard();
    expect(await screen.findByText("AI Insight")).toBeTruthy();
    expect(screen.getByText("From your last 42 trades")).toBeTruthy();
    expect(screen.getByText("AI")).toBeTruthy();
    expect(screen.getByText("Losses cluster after losses")).toBeTruthy();
    expect(
      screen.getByText(/37\.9% on the trade after two losses/),
    ).toBeTruthy();
    const call = calls.find((c) => c.path === "/insights");
    expect(call).toBeTruthy();
  });

  it("labels rule-based results and says why", async () => {
    responses["/insights"] = rulesResponse("no_key");
    renderDashboard();
    expect(await screen.findByText("Rules")).toBeTruthy();
    expect(screen.getByText(/AI is not configured/)).toBeTruthy();
    expect(screen.queryByText("AI")).toBeNull();
  });

  it("shows the not-enough-data item for few trades", async () => {
    responses["/insights"] = rulesResponse("few_trades", {
      tradeCount: 4,
      items: [
        {
          title: "Not enough trades yet",
          body: "Insights start at 10 closed trades — you have 4. Keep journaling and they will appear here.",
          severity: "info",
          metric: "summary.trades",
        },
      ],
    });
    renderDashboard();
    expect(await screen.findByText("Not enough trades yet")).toBeTruthy();
    expect(screen.getByText("From your last 4 trades")).toBeTruthy();
  });

  it("shows an error with retry when /insights fails", async () => {
    responses["/insights"] = new Error("Insights unavailable");
    renderDashboard();
    expect(await screen.findByText("Insights unavailable")).toBeTruthy();
    expect(screen.queryByText("AI Insight")).toBeNull();
  });

  it("hides the card when the account has no trades", async () => {
    responses["/analytics/summary"] = {
      ...fixtures["/analytics/summary"],
      trades: 0,
    };
    responses["/insights"] = rulesResponse("few_trades", { tradeCount: 0 });
    renderDashboard();
    await screen.findByText("Asset Performance");
    expect(screen.queryByText("AI Insight")).toBeNull();
  });
});
