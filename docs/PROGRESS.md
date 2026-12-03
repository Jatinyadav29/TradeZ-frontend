# Progress

**Active phase:** Phase 4 — AI + paper trading (branch `phase-4-ai`)
**Status:** Phases 0–3 merged (PR #10); Phase 4 in progress (4.1–4.5 done) · **Last updated:** 2026-12-03

## Next action

Agent: Phase 4, task 4.6 (optional LangSmith tracing when `LANGSMITH_API_KEY` is set).
Jatin (when convenient): add `TWELVE_DATA_API_KEY` in Render and open `/app/market` on prod (DEPLOY_CHECKLIST →
Phase 3 line); `ANTHROPIC_API_KEY` (console.anthropic.com) in Render + server/.env for real AI insights — without it the card is rule-based; the code path has only been tested against fakes so far.
Still open from before: dedupe migration on prod + `/app/dashboard` Network check (Blockers).

## Blockers / needs Jatin

Prod (2026-12-03, Jatin): server, Clerk keys, CORS and `VITE_API_URL` verified working (a request sent by hand with a Clerk token → 200). The 401s were the client token race fixed below.

- [x] Merge the `deploy-ready` PR (#7)
- [x] Atlas, Render, Vercel env, Clerk (verified by the hand-sent 200 above)
- [x] Merge `fix-auth-token-race` PR (#8)
- [ ] Post-deploy Network check (`/api/v1/analytics/*` → 200 with `Authorization`)
- [x] Merge `fix-default-account-race` PR (#9)
- [ ] Run the dedupe migration against prod (dry run, then real)
- [ ] Confirm `npm run seed` ran (Explore Demo is 503 `DEMO_NOT_SEEDED` otherwise) and `RENDER_DEPLOY_HOOK` secret is set
- [ ] Phase 3: `TWELVE_DATA_API_KEY` in Render (forex + ETFs; without it Market shows crypto only)
- [ ] Phase 4: `ANTHROPIC_API_KEY` in Render (insights are rule-based without it); first live call not yet made
- [ ] Phase 3: look at `/app/market` in a browser — the agent verified the API + socket end to end and the components in tests, but did not open the real page
- [ ] Optional: Upstash `REDIS_URL`; rename GitHub repo `TradeZ-frontend` → `TradeZ`
- [ ] Local: client tests need Node ≥22.22 (jsdom 31); this Mac's `/usr/local/bin/node` is 22.14 — `brew`'s Node (`/opt/homebrew/bin`) works

## Default-account race + empty states (2026-12-03, branch `fix-default-account-race`)

- [x] Root cause: parallel first requests each ran `findOne → create` in `ensureDefaultAccount` (no unique index) → up to 5 default accounts; unsorted `findOne` picked different ones (reproduced: 6 accounts from 10 parallel `/me`)
- [x] Partial unique index `userId_default_unique`; atomic upsert + re-read on E11000; readers sort `{ createdAt: 1, _id: 1 }` (ADR-24)
- [x] `upsertClerkUser`: E11000 from a concurrent upsert → re-read, not 500 (`new: true` was already gone)
- [x] Startup index sync tolerant (`continueOnError`, autoIndex off) so the API starts while duplicates exist (ADR-25)
- [x] `npm run migrate:dedupe-accounts [-- --dry-run]`: keep oldest, move trades + import batches, delete duplicates, bump analytics version, then build the index; idempotent; README step 8. Verified end-to-end on a local mongod (dry run writes nothing, re-run reports 0)
- [x] Tests: 10 parallel `/me`, dashboard burst (me + 6 analytics + trades + accounts), parallel trade writes, index, migration (3 duplicates + trades, dry run, re-run)
- [x] Client: `EmptyTradesState` on Trades + Dashboard (Add first trade / Import MT5·CSV / Explore demo when signed out); Equity Curve "Live" badge only with data; 9 client tests

## Auth token race fix (2026-12-03, branch `fix-auth-token-race`)

- [x] Root cause: `AuthBridge` set the token getter in a `useEffect`; child effects run first, so queries fired with no `Authorization` → 401, never retried
- [x] Token source registered synchronously during `AuthBridge` render (ADR-23); demo token unchanged
- [x] `ProtectedRoute` → own file, waits for `isReady`
- [x] 401 while signed in to Clerk → `getToken({ skipCache: true })` → retry once, else show the error
- [x] Identity change (sign-in/out, user switch, enter/exit demo) resets the query cache
- [x] Tests: real `AuthBridge` + mocked `useAuth`/`fetch` (first request carries the token, demo token, gate, retry-once, demo→sign-in) — reproduced the bug before the fix
- [x] Server `returnDocument: "after"` and `clerkId → userId` cache: already on `main` from #7, no change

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

## Phase 3 — Live market (branch `phase-3-market`)

Design: ARCHITECTURE → Market data; ADR-26..29.

- [x] 3.1 Market core: instrument catalog, quote/candle/event types (Zod), `MarketStore` (memory + Redis), `MarketSnapshot` model, env vars
- [x] 3.2 Binance stream: combined `@ticker` WebSocket, 1 update/s/symbol throttle, backoff reconnect, silence watchdog; 7-day hourly sparklines from klines
- [x] 3.3 Twelve Data poller: forex + index ETFs, credit budget (8/min, 800/day), market-hours schedule, Mongo snapshots so restarts don't spend credits
- [x] 3.4 Economic calendar: ForexFactory weekly JSON → normalized events, refresh 6 h, last good copy in Mongo
- [x] 3.5 Worker runtime: `startMarketWorker`, `npm run worker` (Redis mode), inline mode in the API (default), startup report
- [x] 3.6 API: `GET /market/quotes?class=`, `GET /market/calendar?range=` (user timezone), Socket.IO gateway (handshake auth, rooms `quotes:{symbol}`)
- [x] 3.7 Client: market hooks + adapters + `useQuoteStream`; Watchlist, ticker and Economic Calendar read the API; stale indicator; tests
- [x] 3.8 Phase review: docs, measured quote latency (end-to-end run of the built server), CI green, PR #10

## Phase 4 — AI + paper trading (branch `phase-4-ai`)

Design: ARCHITECTURE → AI insights, Paper trading; ADR-30..33. Plan doc: "TradeZ Upgrade Plan" → AI insights, Phase 4.

- [x] 4.1 Task list + design (this list, ARCHITECTURE sections, ADR-30..33)
- [x] 4.2 Stats payload: `buildInsightStats` from the existing pipelines + a behaviour pipeline (streaks, avg R winners vs losers, trades after a loss, weekday); canonical JSON → `statsHash`; tests on a fixed seed (behaviour matches a plain-JS reference; the seed's planted "worse after two losses" pattern shows up)
- [x] 4.3 Rule-based insights (pure, ≥ 10-trade thresholds) + insight validator (Zod shape, `metric` must exist in the payload, no buy/sell advice); on the demo seed the rules find the planted tilt (41.8% → 37.9% after two losses) and Overlap > Asia
- [x] 4.4 LLM insights: `@anthropic-ai/sdk`, structured output, versioned system prompt, retry once → rules; client injected (fake in tests); `Insight` model; `GET /insights` (hash cache, daily generation cap, rate limiter); demo allowed (seed hash is stable → one call). Verified with a fake generator + a fake-`fetch` request check; not yet called live (no key here)
- [x] 4.5 Client: AI Insight card on Dashboard (`useInsights` under the `analytics` key so trade writes refetch it, `toInsightCard` adapter, "From your last N trades", AI vs Rules badge + reason note, skeleton/error/hidden-with-no-trades); 8 tests. Not opened in a browser yet
- [ ] 4.6 Tracing: ~~model, prompt version, tokens, cost and latency stored per generation~~ (done in 4.4); optional LangSmith when `LANGSMITH_API_KEY` is set
- [ ] 4.7 Paper trading API: paper account (auto-created, $100K), `PaperPosition` model, `POST /paper/orders` (market, crypto, live quote only), `GET /paper/positions`, `POST /paper/positions/:id/close` → Trade `source: paper`; ownership + demo read-only tests
- [ ] 4.8 Daily-loss alert: close returns the paper account's risk after the trade; breach → `alert` in the response
- [ ] 4.9 Client: order ticket + open positions with live unrealised P&L (quote socket) on Market; breach toast; tests
- [ ] 4.10 Phase review: docs, measured insight latency/cost, CI green, PR

## Phase 5 — later (see plan doc)

Polish and ship.

---

## Metrics (fill only with measured values)

Measured by `npm run bench` on the GitHub Actions runner, in-memory MongoDB, 50,000 other users' trades in the collection, p95 of 30 runs (2 Dec 2026). Re-run against Atlas after deploy.

| Metric                                       | 2,200 trades                               | 20,000 trades  |
| -------------------------------------------- | ------------------------------------------ | -------------- |
| Equity pipeline, no index → index            | 18.4 → 7.6 ms                              | 55.6 → 53.6 ms |
| Summary pipeline, no index → index           | 17.7 → 6.4 ms                              | 38.7 → 42.5 ms |
| Dashboard API (4 analytics calls), no cache  | 22.2 ms                                    | 148.6 ms       |
| Dashboard API, cache warm (in-memory)        | 10.4 ms                                    | 18.0 ms        |
| Backend tests                                | 184 unit + 56 integration                  |                |
| Client tests                                 | 56 (+ AI Insight card)                     |                |
| Quote latency, Binance event → socket client | p50 192 ms · p95 437 ms (88 quotes / 30 s) |                |

Quote latency: built server on localhost (in-memory Mongo, inline worker), Socket.IO client on the same machine, 3 Dec 2026; measured as client receive time − Binance event time, so it includes Binance → laptop network and clock offset. Re-measure on Render.

Note: at 20k trades for one user the index no longer helps the full-history pipelines (they read every trade of that user anyway); the cache is what keeps the dashboard fast.

## Session log (newest first)

| Date       | Agent/session            | Done                                                                                                                                                                                                                                                                                         | Next                           |
| ---------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| 2026-12-03 | Claude (insights review) | Quality pass on 4.2–4.5: one `Outcome` + `present()` for every `/insights` response (fixes cached rules result exposing `model`, stale `llm_error` after key removal), resolve inside single-flight; typed pipeline rows; `lib/behaviour.ts`; one item schema; 185 unit + 57 int + 56 client | 4.6 LangSmith (optional)       |
| 2026-12-03 | Claude (4.5)             | AI Insight card on Dashboard from `GET /insights`: hook + adapter, AI/Rules badge, reason note, loading/error/no-trades states; 56 client tests                                                                                                                                              | 4.6 LangSmith (optional)       |
| 2026-12-03 | Claude (Phase 4 start)   | Phase 4 task list + design (ADR-30..33); 4.2 insight stats payload: behaviour pipeline (streaks, after-loss, R split), canonical hash, metric paths; 170 unit + 45 int                                                                                                                       | 4.3 rule insights              |
| 2026-12-03 | Claude (Phase 3)         | Live market: Binance WS + Twelve Data poller (credit budget, snapshots) + FF calendar; inline worker; /market/\* + Socket.IO; Market Terminal on live data; 157 unit + 43 int + 48 client                                                                                                    | Jatin: merge + Twelve Data key |
| 2026-12-03 | Claude (default acct)    | Default-account race: partial unique index, atomic upserts, sorted reads, tolerant index sync, dedupe migration (--dry-run); empty states + Live badge; 100 unit + 38 int + 33 client                                                                                                        | Jatin: merge + run migration   |
| 2026-12-03 | Claude (auth race)       | Fixed prod 401s: token source set during AuthBridge render, isReady gate, 401 refresh-retry once, cache reset on auth change; 7 auth tests (24 client), 98 server unit                                                                                                                       | Jatin: merge + Network check   |
| 2026-12-03 | Claude (deploy prep)     | Diagnosed empty deploy (no `VITE_API_URL` in Vercel build); render.yaml, CORS regex, Clerk azp, auth user cache, wake-up retry, deploy docs; 98 unit + 30 int + 17 client tests                                                                                                              | Jatin: deploy checklist        |
| 2026-12-02 | Claude (8 PM run)        | Phase 1 done: trades/accounts CRUD, CSV import, demo seed + session, Trade History + Explore Demo on API; CI green                                                                                                                                                                           | 2.1 pipelines                  |
| 2026-12-02 | Claude (restructure)     | Monorepo: client/ + server/ (backend history kept via subtree), root CI, docs at root                                                                                                                                                                                                        | 1.3 Trades CRUD                |
| 2026-12-02 | Claude                   | Phase 0 code scaffold; models 1.1; derive 1.2; 41 unit tests green; lint/typecheck/build green; 3 commits                                                                                                                                                                                    | 1.3 Trades CRUD (8 PM)         |
| 2026-12-02 | Claude (setup)           | Created AI context files; verified frontend repo facts                                                                                                                                                                                                                                       | Start Phase 1                  |
