# Progress

**Active phase:** Phase 2 — Analytics
**Status:** in progress · **Last updated:** 2026-12-02

## Next action

Task 2.1: aggregation pipelines in `server/src/pipelines/` (pure stage builders), starting with summary + equity.

## Blockers / needs Jatin

- [ ] Vercel: set project Root Directory to `client` (required after this restructure, or the next deploy fails)
- [ ] Optional: rename GitHub repo `TradeZ-frontend` → `TradeZ`
- [ ] MongoDB Atlas free cluster → `MONGODB_URI`
- [ ] Upstash Redis → `REDIS_URL`
- [ ] Clerk secret key → `CLERK_SECRET_KEY`
- [ ] Render web service + `RENDER_DEPLOY_HOOK` secret (can wait until end of Phase 2)
- [ ] After Atlas is set up: `cd server && npm run seed` once so Explore Demo works (returns 503 `DEMO_NOT_SEEDED` until then)
- [ ] Vercel env: `VITE_API_URL` = Render URL
- [ ] Manual check in a browser once deployed (sandbox has no DB/Clerk, so UI flows are verified by build + API tests only)

---

## Phase 0 — Setup (code parts)

- [x] Express 5 + TS (strict) + ESLint + Prettier + Vitest scaffold, folder layout from ARCHITECTURE.md
- [x] `config/env.ts` (Zod), `.env.example`
- [x] Auth middleware (Clerk verifier injected + demo JWT), demo read-only guard; `/health`, `/me`
- [x] Central error middleware, Helmet, CORS (`CORS_ORIGIN`), rate limiter
- [x] GitHub Actions: lint + typecheck + unit + integration + build on PR; Render deploy hook on `main`
- [x] Client lint errors fixed; `npm run lint` runs in CI client job
- [x] Frontend: `client/src/api/client.js` (fetch wrapper adding Clerk/demo token), TanStack Query provider

## Phase 1 — Real journal

- [x] 1.1 `User`, `Account`, `Trade`, `ImportBatch` models + indexes
- [x] 1.2 `lib/derive.ts` (pnl, rMultiple, session) + unit tests; Trade model derives on validate
- [x] 1.3 Trades CRUD + filters + cursor pagination (+ ownership tests)
- [x] 1.4 Accounts CRUD (archive instead of delete; default account can't be archived)
- [x] 1.5 CSV import: upload → preview (column mapping, row errors, broker-P&L check) → commit → undo; MT5 + generic
- [x] 1.6 `scripts/seed.ts`: demo user, 2,000+ realistic trades (varied times/sessions/sizes, losing streaks)
- [x] 1.7 `/demo/session` endpoint
- [x] 1.8 Frontend: Trade History (`MasterDataTable`) reads API via adapter; Add/Edit/Delete trade form
- [x] 1.9 Frontend: Explore Demo button → demo token → dashboard
- [x] 1.10 Phase review: CI green (75 unit + 20 integration), PR #2

## Phase 2 — Analytics

- [ ] 2.1 Pipelines: summary, equity, calendar, by-asset, by-session, risk (pure builders in `pipelines/`)
- [ ] 2.2 Snapshot tests on fixed seed (known win rate / profit factor)
- [ ] 2.3 Redis cache layer with per-user version key + fallback when Redis is down
- [ ] 2.4 `/analytics/*` routes
- [ ] 2.5 Frontend hooks + adapters; replace every mock in `Dashboard.jsx` and dashboard components
- [ ] 2.6 `TradingObjectives` reads account rules + `/analytics/risk`
- [ ] 2.7 Remove `generateMockTrades` + mock fields from `tradeSlice.js`; hide `HallOfFame` leaderboard (no real users)
- [ ] 2.8 Benchmark script: pipeline time with/without indexes and cache → record in Metrics
- [ ] 2.9 Phase review: green checks, PR opened, PROGRESS updated

## Phases 3–5 — later (see plan doc)

Live market · AI + paper trading · Polish and ship.

---

## Metrics (fill only with measured values)

| Metric                                 | Before | After |
| -------------------------------------- | ------ | ----- |
| Dashboard API p95, 2k trades, no cache |        |       |
| Dashboard API p95, cache warm          |        |       |
| Equity pipeline, no index / index      |        |       |
| Backend test coverage                  |        |       |

## Session log (newest first)

| Date | Agent/session | Done | Next |
| ---------- | -------------------- |
| 2026-12-02 | Claude (8 PM run) | Phase 1 done: trades/accounts CRUD, CSV import, demo seed + session, Trade History + Explore Demo on API; CI green | 2.1 pipelines | --------------------------------------------------------------------------------------------------------- | ---------------------- |
| 2026-12-02 | Claude (restructure) | Monorepo: client/ + server/ (backend history kept via subtree), root CI, docs at root | 1.3 Trades CRUD |
| 2026-12-02 | Claude | Phase 0 code scaffold; models 1.1; derive 1.2; 41 unit tests green; lint/typecheck/build green; 3 commits | 1.3 Trades CRUD (8 PM) |
| 2026-12-02 | Claude (setup) | Created AI context files; verified frontend repo facts | Start Phase 1 |
