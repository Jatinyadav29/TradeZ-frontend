# Context

Source of truth for the plan: **TradeZ Upgrade Plan** (Claude Doc, 1 Dec 2026). This file is the agent-ready summary.

## Goal

Turn TradeZ from a polished mock-up into a working journal + analytics app. **Keep the existing UI; replace only the data layer.**
Portfolio-ready after Phase 2. Owner: Jatin (BCA 2026, job applications from Dec 2026).

## Definition of done (v1)

- [ ] Every number on dashboard, trades and market screens comes from the API
- [ ] "Explore Demo" opens a seeded dashboard without sign-up
- [ ] Users can add, edit, delete and CSV-import their trades
- [ ] Crypto prices live; forex/indices refresh on a schedule
- [ ] AI insight card generated from the user's real stats
- [ ] Tests, CI/CD and a case-study README in place
- [ ] Landing page only claims what the app does

## Frontend facts (`client/`, verified 2 Dec 2026) — paths below are relative to `client/`

- React 19 + Vite 7, **JavaScript (.jsx)**, Tailwind v4, shadcn, GSAP/Lenis, Recharts, React Router 7 (`createBrowserRouter`).
- Auth: `@clerk/clerk-react`; `/app/*` wrapped in `ProtectedRoute` (`SignedIn` / `RedirectToSignIn`). Env: `VITE_CLERK_PUBLISHABLE_KEY`.
- State: Redux Toolkit, one slice `src/store/tradeSlice.js`.
- **Mock data locations (to remove in Phase 2):**
  - `src/store/tradeSlice.js` → `generateMockTrades()` (60 trades), `accountBalance`, `startingBalance: 100000`, `tradingDays: 42`, `dailyLossLimit: 5000`, `currentDailyLoss: 1250`, `maxLossLimit: 10000`, `leaderboard` (pravatar).
  - `src/Components/market/WatchlistTable.jsx` → hard-coded `marketData` + `generateSparkline()` (Phase 3).
- Mock trade shape: `{ id, asset, type: "Long"|"Short", entry, exit, pnl, status: "Win"|"Loss", date }`.
  API returns the richer shape (see ARCHITECTURE); map it in an adapter, don't rewrite components.
- Metrics are computed client-side in `src/Pages/Dashboard.jsx` (`useMemo`) → move to API.
- Dashboard components: `StatsPanel`, `PerformanceChart`, `TradingObjectives`, `MonthlyPnL`, `HallOfFame`, `OrderFlowPnL`.
- Trades components: `MasterDataTable`, `TradesAnalytics`.
- `vercel.json` rewrites all routes to `index.html` (SPA).

## Phase scope for current work

- **Phase 1 — Real journal:** models, trades CRUD, CSV import, seed script, Explore Demo, wire Trade History.
- **Phase 2 — Analytics:** aggregation pipelines, Redis cache, replace every dashboard mock, benchmarks.
- Phase 0 (setup) is a prerequisite: its _code_ parts are done inside Phase 1's first step; _account_ parts (Atlas, Upstash, Render, Clerk secret) need Jatin.

## Out of scope until later phases

Live market data (P3), AI insights + paper trading (P4), landing page cleanup + README/video (P5). Do not start them early.
