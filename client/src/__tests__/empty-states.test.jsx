import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { fixtures } from "./fixtures";

/** A brand-new user: one default account, zero trades. */
const empty = {
  "/me": {
    user: { isDemo: false },
    accounts: [{ _id: "a1", startingBalance: 100000 }],
  },
  "/analytics/summary": {
    startingBalance: 100000,
    balance: 100000,
    netPnl: 0,
    roi: 0,
    trades: 0,
    wins: 0,
    losses: 0,
    winRate: 0,
    profitFactor: null,
    expectancy: 0,
    avgR: null,
  },
  "/analytics/equity": { range: "ALL", startingBalance: 100000, points: [] },
  "/analytics/risk": {
    ...fixtures["/analytics/risk"],
    todayPnl: 0,
    todayLoss: 0,
    todayTrades: 0,
    dailyLossLimit: null,
    maxOverallLoss: null,
    profitTarget: null,
    currentDrawdown: 0,
    maxDrawdown: 0,
    netPnl: 0,
  },
  "/analytics/calendar": { month: "2026-12", netPnl: 0, days: [] },
  "/analytics/by-asset": { items: [] },
  "/trades": { items: [], nextCursor: null },
};

vi.mock("../api/client", () => ({
  api: vi.fn(async (path) => {
    if (!(path in empty)) throw new Error(`no fixture for ${path}`);
    return empty[path];
  }),
  setTokenGetter: vi.fn(),
}));

const { store } = await import("../store/store");
const { AppAuthContext } = await import("../api/auth-context");
const { default: Dashboard } = await import("../Pages/Dashboard");
const { default: Trades } = await import("../Pages/Trades");
const { default: EmptyTradesState } =
  await import("../Components/trades/EmptyTradesState");
const { default: TradesAnalytics } =
  await import("../Components/trades/TradesAnalytics");

function renderUi(ui, auth = { isDemo: false, isSignedIn: true }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AppAuthContext.Provider
        value={{
          canAccessApp: true,
          isLoaded: true,
          startDemo: vi.fn(),
          ...auth,
        }}
      >
        <Provider store={store}>
          <MemoryRouter>{ui}</MemoryRouter>
        </Provider>
      </AppAuthContext.Provider>
    </QueryClientProvider>,
  );
}

const emptyState = async () =>
  screen.findByRole("region", { name: "No trades yet" });

describe("Trades page with 0 trades", () => {
  it("shows the empty state instead of 'No trading data available'", async () => {
    renderUi(<Trades />);
    const card = await emptyState();
    expect(within(card).getByText("Add your first trade")).toBeTruthy();
    expect(within(card).getByText("Import MT5 / CSV")).toBeTruthy();
    expect(within(card).queryByText("Explore the demo")).toBeNull(); // signed in
    expect(screen.queryByText("No trading data available.")).toBeNull();
  });

  it("'Add your first trade' opens the trade form", async () => {
    renderUi(<Trades />);
    fireEvent.click(
      within(await emptyState()).getByText("Add your first trade"),
    );
    expect(screen.getByRole("dialog", { name: "Add trade" })).toBeTruthy();
  });

  it("'Import MT5 / CSV' opens the import modal", async () => {
    renderUi(<Trades />);
    fireEvent.click(within(await emptyState()).getByText("Import MT5 / CSV"));
    expect(
      screen.getByRole("dialog", { name: "Import trades from CSV" }),
    ).toBeTruthy();
  });

  it("hides the 'Live' badge on the empty equity curve", async () => {
    renderUi(<Trades />);
    await emptyState();
    expect(screen.getByText("Equity Curve")).toBeTruthy();
    expect(screen.queryByText("Live")).toBeNull();
  });
});

describe("Dashboard with 0 trades", () => {
  it("shows the empty state in the equity card slot", async () => {
    renderUi(<Dashboard />);
    const card = await emptyState();
    expect(within(card).getByText("Add your first trade")).toBeTruthy();
    expect(screen.queryByText("Performance Overview")).toBeNull();
  });

  it("buttons open the trade form and the import modal", async () => {
    renderUi(<Dashboard />);
    fireEvent.click(
      within(await emptyState()).getByText("Add your first trade"),
    );
    expect(screen.getByRole("dialog", { name: "Add trade" })).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Close"));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(within(await emptyState()).getByText("Import MT5 / CSV"));
    expect(
      screen.getByRole("dialog", { name: "Import trades from CSV" }),
    ).toBeTruthy();
  });
});

describe("EmptyTradesState", () => {
  it("offers 'Explore the demo' only when signed out", () => {
    renderUi(<EmptyTradesState onAdd={vi.fn()} onImport={vi.fn()} />, {
      isDemo: false,
      isSignedIn: false,
    });
    expect(screen.getByText("Explore the demo")).toBeTruthy();
  });

  it("is read-only in demo mode (no add/import, no demo link)", () => {
    renderUi(<EmptyTradesState onAdd={vi.fn()} onImport={vi.fn()} />, {
      isDemo: true,
      isSignedIn: false,
    });
    expect(screen.queryByText("Add your first trade")).toBeNull();
    expect(screen.queryByText("Import MT5 / CSV")).toBeNull();
    expect(screen.queryByText("Explore the demo")).toBeNull();
  });
});

describe("Equity Curve 'Live' badge", () => {
  it("shows only when there is data", () => {
    const { rerender } = renderUi(
      <TradesAnalytics
        equityPoints={[]}
        startingBalance={100000}
        assets={[]}
      />,
    );
    expect(screen.queryByText("Live")).toBeNull();
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <TradesAnalytics
          equityPoints={fixtures["/analytics/equity"].points}
          startingBalance={100000}
          assets={[]}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByText("Live")).toBeTruthy();
  });
});
