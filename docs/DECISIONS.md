# Decisions (ADR log)

Format: `ADR-n · date · decision — why`. Newest last. Status: accepted unless noted.

- ~~ADR-1 · Separate `tradez-backend` repo~~ — superseded by ADR-13.
- **ADR-2 · 2026-12-02 · Keep Clerk** — already working; own JWT auth is shown in Smart URL Manager. Backend verifies Clerk JWT.
- **ADR-3 · 2026-12-02 · Demo login = own short-lived JWT** for a seeded read-only demo user — no Clerk account needed for visitors.
- **ADR-4 · 2026-12-02 · Derive pnl / rMultiple / session on the server** — single source of truth; client values ignored.
- **ADR-5 · 2026-12-02 · Analytics computed by aggregation pipelines, cached in Redis with a per-user version key** — no precomputed tables, nothing stored twice.
- **ADR-6 · 2026-12-02 · TanStack Query for server state; Redux kept only for UI state** — frontend already uses Redux; avoids a rewrite.
- **ADR-7 · 2026-12-02 · Frontend stays JavaScript** — TS migration is not in v1 scope.
- **ADR-8 · 2026-12-02 · Multiple accounts in the data model, one default account in the v1 UI** — no schema migration later.
- **ADR-9 · 2026-12-02 · CSV import supports MT5 history export first**, with a column-mapping step in preview.
- **ADR-10 · 2026-12-02 · `qty` is stored in instrument units, not lots** — one P&L formula for all asset classes; CSV import converts lots × contract size.
- **ADR-11 · 2026-12-02 · Tests split into unit (no DB) and integration (mongodb-memory-server)** — unit tests run in any sandbox; CI runs both.
- **ADR-12 · 2026-12-02 · Clerk verifier injected into `createApp`** — tests use a fake verifier; no Clerk network calls in tests.
- **ADR-13 · 2026-12-02 · Monorepo: `client/` + `server/` in `TradeZ-frontend`** — one repo, one PR per phase, shared docs; Vercel and Render each point at their folder.
- **ADR-14 · 2026-12-02 · Demo token kept in `sessionStorage`, 2h expiry** — closes with the tab; signing in clears it.
- **ADR-15 · 2026-12-02 · MT5 import: commission + swap → `fees` (never negative)**; broker profit shown in preview only, with a warning if it differs from our P&L by >2%.
- **ADR-16 · 2026-12-02 · Accounts are archived, not deleted** — trades keep a valid `accountId`.
- **ADR-17 · 2026-12-02 · Fake leaderboard replaced by Asset Performance** — no real users to rank yet; a leaderboard needs opt-in.
- **ADR-18 · 2026-12-02 · Drawdown measured on closed-trade equity from the running peak (peak ≥ starting balance)**; prop-style "max overall loss" uses current drawdown.
- **ADR-19 · 2026-12-02 · Client smoke tests with Vitest + Testing Library on mocked API fixtures** — catches broken wiring without Clerk or a DB.
- **ADR-20 · 2026-12-03 · Render service defined in `render.yaml` (Blueprint), `autoDeploy: false`** — build settings live in the repo (the hand-typed `npm install` build never produced `dist/`); deploys still go through the CI deploy hook so only green `main` ships.
- **ADR-21 · 2026-12-03 · CORS = exact `CORS_ORIGIN` list + optional anchored `CORS_ORIGIN_REGEX`; the same matcher checks Clerk `azp`** — Vercel preview URLs change per branch; Clerk's `authorizedParties` takes only a fixed list, so with a regex we check `azp` ourselves. Recommend including the Vercel scope in the regex so other people's projects can't match.
- **ADR-22 · 2026-12-03 · Production client never falls back to `localhost`; only status-0 errors are retried** — a missing `VITE_API_URL` shows a banner; HTTP errors are real answers, retrying them hides bugs.
- **ADR-23 · 2026-12-03 · API token source is registered synchronously in `<AuthBridge>`'s render (not an effect); a 401 with a Clerk session refreshes the token (`skipCache`) and retries once** — a parent renders before its children, so the token exists before any query fires (the effect version let child queries go out with no header in prod); chosen over a `window.Clerk` fallback because it keeps one source of truth that also covers the demo token and is testable with a mocked `useAuth`.
- **ADR-24 · 2026-12-03 · One default account per user, enforced by a partial unique index `{ userId: 1 }` where `isDefault: true` (`userId_default_unique`); created by an atomic upsert (`$setOnInsert`) that re-reads on E11000; readers sort `{ createdAt: 1, _id: 1 }`** — the dashboard's ~7 parallel first requests each ran findOne → create and gave new users up to 5 default accounts (prod); only a unique index makes upserts race-safe. Existing duplicates are merged into the oldest by `npm run migrate:dedupe-accounts` (dry-run first), which builds the index afterwards.
- **ADR-25 · 2026-12-03 · Indexes are built only by an explicit `syncIndexes({ continueOnError: true })` on startup (Mongoose `autoIndex` off); a failed index is logged, not fatal** — a new unique index can't build while old data violates it; the API must still start, and the migration controls when the index is built.

- **ADR-26 · 2026-12-03 · Market providers: crypto = Binance public WebSocket on `data-stream.binance.vision` (klines from `data-api.binance.vision`); forex = Twelve Data free key; indices shown as ETFs (SPY, DIA, QQQ) via Twelve Data; calendar = ForexFactory weekly JSON** — checked 3 Dec 2026: binance.vision is Binance's market-data-only host, no key and no US geo-block (Render's default region is Oregon); Twelve Data free = 8 credits/min, 800/day, forex works but index symbols need a paid plan; Stooq's free CSV is gone; the FF feed has forecast/previous but no actual. ETFs are labelled as ETFs, never as the index.
- **ADR-27 · 2026-12-03 · Market worker runs inline in the API by default (memory `MarketStore`); a separate process over Redis is a config switch (`MARKET_WORKER=off` + `npm run worker`)** — Render free has no background workers and Upstash free (~500K commands/month) can't take 2 commands per tick per second; the worker still only touches the store, so splitting it out later is a deploy change, not a code change.
- **ADR-28 · 2026-12-03 · Twelve Data calls go through a credit budget (8/min, 800/day) and polls run only while the market is open; quotes/candles/calendar persist in `marketsnapshots`** — free Render sleeps and restarts often; without snapshots every wake would spend credits; a budget guard makes overspending impossible instead of unlikely.
- **ADR-29 · 2026-12-03 · Quote socket requires the same token as the REST API (Clerk or demo), sent as Socket.IO `auth.token`** — the Market page is behind sign-in/demo anyway; one auth path keeps the socket from being an open relay.

- **ADR-30 · 2026-12-03 · Insights LLM = Claude (`claude-opus-5-5`) through `@anthropic-ai/sdk` with structured output; no `ANTHROPIC_API_KEY` → rule-based insights only** — the plan names "an LLM API with structured output"; no other provider is in the repo. The model never sees raw trades or does maths: it rewrites a computed stats payload into 3–5 observations. Same pattern as Twelve Data: a missing key degrades a feature, never the API.
- **ADR-31 · 2026-12-03 · Insights cached by `statsHash` (sha256 of canonical stats JSON) in `insights`; generation capped per user per day; every item must cite a metric path that exists in the payload, else retry once, then rules** — unchanged stats cost nothing; the cap bounds spend even if trades change all day; checking metrics in code stops invented numbers reaching the card.
- **ADR-32 · 2026-12-03 · Paper trading: market orders on catalog crypto only, filled at the store's latest `live` quote (stale/unavailable → 409), in an auto-created paper account ($100,000); closing a position writes a normal Trade (`source: paper`) through the trade service** — crypto is the only live feed; one trade path keeps derive/analytics/cache invalidation identical; the paper account keeps practice P&L out of the default (real) account (ADR-8 model already has `type: paper`).
- **ADR-33 · 2026-12-03 · Daily-loss "alert" = the close response carries the paper account's risk after the trade and an `alert` when the limit is reached; orders are not blocked** — the plan asks for an alert; a lock-out is a product rule nobody asked for yet.

## Open

- Real index quotes (US30, NAS100, SPX500) need a paid provider plan — revisit if the project gets one.
