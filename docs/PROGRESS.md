# Progress

**Active phase:** Phase 3 — Live market (not started)
**Status:** Phases 0–2 code-complete; deploy prep done on `deploy-ready` (PR open) · **Last updated:** 2026-12-03

## Next action

Jatin: merge the `deploy-ready` PR, then work through [`docs/DEPLOY_CHECKLIST.md`](DEPLOY_CHECKLIST.md) top to bottom (Atlas → Upstash → Render → seed → Vercel env + redeploy → Clerk → smoke test).
Agent (next session): if Jatin reports a deploy problem, fix it first; otherwise Phase 3, task 3.1 — `market-worker` with the Binance WebSocket; choose the forex/indices provider first (ADR open question).

## Blockers / needs Jatin

Root cause of the empty deployed app (verified 2026-12-03): the live Vercel bundle has `"http://localhost:4000"` baked in because `VITE_API_URL` is not set in Vercel. Full steps with exact values: `docs/DEPLOY_CHECKLIST.md`.

- [ ] Merge the `deploy-ready` PR
- [ ] Atlas: M0 cluster, `readWrite` user, Network Access `0.0.0.0/0`, URI with `/tradez`
- [ ] Upstash Redis → `REDIS_URL` (optional)
- [ ] Render: Blueprint from `render.yaml` (or fix the existing service's build command/root dir), fill `MONGODB_URI`, `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `CORS_ORIGIN`, optional `REDIS_URL`/`CORS_ORIGIN_REGEX`
- [ ] GitHub secret `RENDER_DEPLOY_HOOK` (Blueprint has `autoDeploy: false`)
- [ ] `cd server && MONGODB_URI="…" npm run seed` once (Explore Demo is 503 `DEMO_NOT_SEEDED` until then)
- [ ] Vercel: Root Directory `client`; env `VITE_API_URL` = Render URL + `VITE_CLERK_PUBLISHABLE_KEY` (same Clerk instance), Production + Preview; **redeploy**
- [ ] Smoke test (curl health + demo session + CORS preflight) and a browser check of demo + sign-in
- [ ] Optional: rename GitHub repo `TradeZ-frontend` → `TradeZ`
- [ ] Local: client tests need Node ≥22.22 (jsdom 31); this Mac's `/usr/local/bin/node` is 22.14 — `brew`'s Node 26 works

## Deploy prep (2026-12-03, branch `deploy-ready`)

- [x] Diagnose: missing `VITE_API_URL` (confirmed in live bundle), exact-match CORS without previews, Render build without dev deps/`dist`, unseeded demo, no wake-up UX
- [x] `render.yaml` Blueprint + `engines.node 22.x`
- [x] CORS: trailing-slash-safe `CORS_ORIGIN` + anchored `CORS_ORIGIN_REGEX` (tests)
- [x] Clerk `authorizedParties` from `CORS_ORIGIN`; `azp` checked against the regex when set (tests)
- [x] `returnDocument: "after"` instead of `new: true`
- [x] `clerkId → userId` cache (10 min) in `requireAuth` (tests)
- [x] Startup report: env presence, db name (warns on `test`), cache kind, CORS origins; seed needs only `MONGODB_URI`
- [x] Client: banner + console error when `VITE_API_URL` missing in prod; 15 s GET timeout; status-0-only retry with backoff; "Server is waking up, retrying…" (tests)
- [x] `client/vercel.json` (framework, build, output, asset cache, security headers); `.env.example` files
- [x] README Deployment section, `DEPLOY_CHECKLIST.md`, ARCHITECTURE env vars, ADR-20..22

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

- [x] 2.1 Pipelines: summary, equity, calendar, by-asset, by-session (`$facet`), risk (today + drawdown)
- [x] 2.2 Pipelines checked against a plain-JS reference on the seeded dataset (integration tests)
- [x] 2.3 Cache: Redis or in-memory, per-user version key, falls back to computing if the cache fails; `X-Cache` header
- [x] 2.4 `/analytics/*` routes
- [x] 2.5 Dashboard + Trades analytics read the API; client smoke tests
- [x] 2.6 `TradingObjectives` reads account rules + `/analytics/risk`
- [x] 2.7 Removed `tradeSlice` mocks and the fake leaderboard (replaced by Asset Performance)
- [x] 2.8 Benchmark script runs in CI → Metrics below
- [x] 2.9 Phase review: CI green, PR #3

## Phases 3–5 — later (see plan doc)

Live market · AI + paper trading · Polish and ship.

---

## Metrics (fill only with measured values)

Measured by `npm run bench` on the GitHub Actions runner, in-memory MongoDB, 50,000 other users' trades in the collection, p95 of 30 runs (2 Dec 2026). Re-run against Atlas after deploy.

| Metric                                      | 2,200 trades             | 20,000 trades  |
| ------------------------------------------- | ------------------------ | -------------- |
| Equity pipeline, no index → index           | 18.4 → 7.6 ms            | 55.6 → 53.6 ms |
| Summary pipeline, no index → index          | 17.7 → 6.4 ms            | 38.7 → 42.5 ms |
| Dashboard API (4 analytics calls), no cache | 22.2 ms                  | 148.6 ms       |
| Dashboard API, cache warm (in-memory)       | 10.4 ms                  | 18.0 ms        |
| Backend tests                               | 98 unit + 30 integration |                |
| Client tests                                | 17 (smoke + API/retry)   |                |

Note: at 20k trades for one user the index no longer helps the full-history pipelines (they read every trade of that user anyway); the cache is what keeps the dashboard fast.

## Session log (newest first)

| Date       | Agent/session        | Done                                                                                                                                                                            | Next                    |
| ---------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| 2026-12-03 | Claude (deploy prep) | Diagnosed empty deploy (no `VITE_API_URL` in Vercel build); render.yaml, CORS regex, Clerk azp, auth user cache, wake-up retry, deploy docs; 98 unit + 30 int + 17 client tests | Jatin: deploy checklist |
| 2026-12-02 | Claude (8 PM run)    | Phase 1 done: trades/accounts CRUD, CSV import, demo seed + session, Trade History + Explore Demo on API; CI green                                                              | 2.1 pipelines           |
| 2026-12-02 | Claude (restructure) | Monorepo: client/ + server/ (backend history kept via subtree), root CI, docs at root                                                                                           | 1.3 Trades CRUD         |
| 2026-12-02 | Claude               | Phase 0 code scaffold; models 1.1; derive 1.2; 41 unit tests green; lint/typecheck/build green; 3 commits                                                                       | 1.3 Trades CRUD (8 PM)  |
| 2026-12-02 | Claude (setup)       | Created AI context files; verified frontend repo facts                                                                                                                          | Start Phase 1           |
