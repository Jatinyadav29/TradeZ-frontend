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
- Auth: `@clerk/clerk-react`; `/app/*` wrapped in `src/Components/ProtectedRoute.jsx` (waits for `isReady`, else `RedirectToSignIn`); token wiring in `src/api/auth.jsx` (ADR-23). Env: `VITE_CLERK_PUBLISHABLE_KEY`.
- State: TanStack Query for server data (`src/api/hooks`); Redux `uiSlice` for UI state only.
- **Mock data:** dashboard/trades mocks removed in Phase 2; market mocks removed in Phase 3 (`src/Components/market/*` read `/market/*` + the quote socket). Still mocked: landing-page copy (Phase 5).
- Market: `src/api/hooks/useMarket.js` (`useMarketQuotes`, `useEconomicCalendar`), `src/api/socket.js` (one Socket.IO connection, ref-counted symbol subscriptions, token re-sent on reconnect), adapters `toUiQuote` / `toUiCalendarEvent`.
- Components still render the old trade shape `{ id, asset, type, entry, exit, pnl, status, date }`; `toUiTrade()` produces it from the API trade.
- Dashboard numbers come from `/api/v1/analytics/*`; `src/api/adapters.js` maps API → component shapes.
- Dashboard components: `StatsPanel`, `PerformanceChart`, `TradingObjectives`, `MonthlyPnL`, `TopAssets`, `OrderFlowPnL`.
- Trades components: `MasterDataTable`, `TradesAnalytics`, `EmptyTradesState` (0-trade next steps on Trades + Dashboard).
- `vercel.json`: framework vite, SPA rewrite to `index.html`, immutable `/assets/*` cache, security headers. No CSP yet (Clerk/fonts would need an allow-list).
- Client tests need Node ≥22.22 (jsdom 31); older local Node fails with an undici `bind` error. CI uses current Node 22.

## Phase scope for current work

- **Phase 4 — AI + paper trading:** `/insights` (stats payload → hash cache → Claude structured output → rule fallback), Dashboard AI Insight card, generation tracing; paper trading on live crypto (`/paper/*`), positions on Market, daily-loss alert. Both UI pieces are new (no mock existed) and follow the existing dashboard card / market table styles.

- **Phase 3 — Live market:** market worker (Binance WS, Twelve Data poller, ForexFactory calendar), `/market/*`, Socket.IO quotes, Market Terminal on live data.

- **Phase 1 — Real journal:** models, trades CRUD, CSV import, seed script, Explore Demo, wire Trade History.
- **Phase 2 — Analytics:** aggregation pipelines, Redis cache, replace every dashboard mock, benchmarks.
- Phase 0 (setup) is a prerequisite: its _code_ parts are done inside Phase 1's first step; _account_ parts (Atlas, Upstash, Render, Clerk secret) need Jatin.

## Out of scope until later phases

Landing page cleanup (incl. the "$100K virtual capital" claim, now true once 4.9 ships) + README/video, k6, Playwright (P5). Do not start them early.
