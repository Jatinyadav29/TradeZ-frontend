const trade = (i, pnl) => ({
  _id: `t${i}`,
  symbol: i % 2 ? "EUR/USD" : "BTC/USD",
  side: i % 3 ? "long" : "short",
  entryPrice: 100,
  exitPrice: 100 + pnl / 10,
  qty: 10,
  pnl,
  closedAt: `2026-11-${String(10 + i).padStart(2, "0")}T10:00:00.000Z`,
  openedAt: `2026-11-${String(10 + i).padStart(2, "0")}T09:00:00.000Z`,
});

export const fixtures = {
  "/me": {
    user: { isDemo: true },
    accounts: [{ _id: "a1", startingBalance: 100000, phase: "Funded" }],
  },
  "/analytics/summary": {
    startingBalance: 100000,
    balance: 98765.43,
    netPnl: -1234.57,
    roi: -1.2345678,
    trades: 42,
    wins: 18,
    losses: 24,
    winRate: 42.857,
    profitFactor: 0.91,
    expectancy: -29.4,
    avgR: -0.1,
  },
  "/analytics/equity": {
    range: "ALL",
    startingBalance: 100000,
    points: [
      { date: "2026-11-10", pnl: 500, trades: 2, equity: 100500 },
      { date: "2026-11-11", pnl: -1734.57, trades: 3, equity: 98765.43 },
    ],
  },
  "/analytics/risk": {
    today: "2026-11-30",
    todayPnl: -300,
    todayLoss: 300,
    todayTrades: 2,
    dailyLossLimit: 5000,
    dailyLossUsedPct: 6,
    currentDrawdown: 1734.57,
    maxDrawdown: 2500,
    maxOverallLoss: 10000,
    overallLossUsedPct: 17.3457,
    profitTarget: 10000,
    netPnl: -1234.57,
    profitProgressPct: 0,
    breached: { daily: false, overall: false },
  },
  "/analytics/calendar": {
    month: "2026-11",
    netPnl: -1234.57,
    days: [{ date: "2026-11-10", pnl: 500, trades: 2, wins: 2 }],
  },
  "/analytics/by-asset": {
    items: [
      {
        symbol: "XAU/USD",
        assetClass: "commodity",
        netPnl: 2100,
        trades: 10,
        winRate: 60,
      },
      {
        symbol: "EUR/USD",
        assetClass: "forex",
        netPnl: 300,
        trades: 12,
        winRate: 50,
      },
      {
        symbol: "BTC/USD",
        assetClass: "crypto",
        netPnl: -3634.57,
        trades: 20,
        winRate: 30,
      },
    ],
  },
  "/trades": {
    items: [trade(1, 120), trade(2, -80), trade(3, 0)],
    nextCursor: null,
  },
};
