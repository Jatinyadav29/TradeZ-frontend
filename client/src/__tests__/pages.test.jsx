import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { fixtures } from "./fixtures";

const calls = [];
vi.mock("../api/client", () => ({
  api: vi.fn(async (path, opts = {}) => {
    calls.push({ path, ...opts });
    if (!(path in fixtures)) throw new Error(`no fixture for ${path}`);
    return fixtures[path];
  }),
  setTokenGetter: vi.fn(),
}));

const { store } = await import("../store/store");
const { AppAuthContext } = await import("../api/auth-context");
const { default: Dashboard } = await import("../Pages/Dashboard");
const { default: Trades } = await import("../Pages/Trades");

function renderPage(ui, { isDemo = true } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AppAuthContext.Provider
        value={{
          isDemo,
          isSignedIn: !isDemo,
          canAccessApp: true,
          isLoaded: true,
        }}
      >
        <Provider store={store}>
          <MemoryRouter>{ui}</MemoryRouter>
        </Provider>
      </AppAuthContext.Provider>
    </QueryClientProvider>,
  );
}

describe("Dashboard on API data", () => {
  it("renders KPIs from /analytics/summary with correct negative formatting", async () => {
    renderPage(<Dashboard />);
    expect(await screen.findByText(/98,765\.43/)).toBeTruthy();
    expect(screen.getByText(/-\$\s*1,234\.57/)).toBeTruthy();
    expect(screen.getByText("-1.23%")).toBeTruthy();
    expect(screen.getByText("0.91")).toBeTruthy();
  });

  it("renders objectives from the account rules and risk endpoint", async () => {
    renderPage(<Dashboard />);
    expect(await screen.findByText("Max allowed: $5,000")).toBeTruthy();
    expect(screen.getByText("Max allowed: $10,000")).toBeTruthy();
    expect(screen.getByText("17.3% used")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("Funded")).toBeTruthy());
  });

  it("renders asset performance and no mock leaderboard", async () => {
    renderPage(<Dashboard />);
    expect(await screen.findByText("Asset Performance")).toBeTruthy();
    expect(screen.getByText("XAU/USD")).toBeTruthy();
    expect(screen.queryByText("Hall of Fame")).toBeNull();
    expect(screen.queryByText(/Alex C\./)).toBeNull();
  });

  it("asks the API for the current calendar month", async () => {
    renderPage(<Dashboard />);
    await screen.findByText("Asset Performance");
    const cal = calls.find((c) => c.path === "/analytics/calendar");
    expect(cal.query.month).toMatch(/^\d{4}-\d{2}$/);
  });
});

describe("Trades page on API data", () => {
  it("lists trades from /trades and hides write actions in demo mode", async () => {
    renderPage(<Trades />, { isDemo: true });
    expect((await screen.findAllByText("EUR/USD")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Import MT5 / CSV")).toBeNull();
    expect(screen.queryByLabelText(/Delete .* trade/)).toBeNull();
  });

  it("shows import and row actions for signed-in users", async () => {
    renderPage(<Trades />, { isDemo: false });
    expect(await screen.findByText("Import MT5 / CSV")).toBeTruthy();
    expect((await screen.findAllByLabelText(/Delete .* trade/)).length).toBe(3);
  });
});
