# Architecture

## System

```
Browser (React/Vite on Vercel)
   │  HTTPS + Clerk JWT                 Socket.IO quotes
   ▼                                        ▲
tradez-api (Express+TS on Render) ──SUBSCRIBE quotes── Redis (Upstash)
   │                                        ▲
   ▼                                        │ SET/PUBLISH
MongoDB Atlas  ◄──────────────────  market-worker (Phase 3)
```

API and worker never call each other; the `MarketStore` (memory inline, Redis when separate) is the only link.

## Stack

| Layer    | Choice                                                                                   |
| -------- | ---------------------------------------------------------------------------------------- |
| Frontend | existing React app + **TanStack Query** for server state (Redux stays for UI-only state) |
| Auth     | Clerk — verify JWT in Express (`@clerk/express`)                                         |
| API      | Node 22, Express, TypeScript (strict), Zod                                               |
| DB       | MongoDB Atlas + Mongoose                                                                 |
| Cache    | Upstash Redis (`ioredis`)                                                                |
| Tests    | Vitest, Supertest, mongodb-memory-server                                                 |
| CI/CD    | GitHub Actions (lint+test on PR) → Render deploy hook on `main`                          |

## Backend folder layout (`server/`)

```
src/
  server.ts            # boot: connect db/redis, listen
  app.ts               # express app (exported for tests)
  config/env.ts        # Zod-validated env
  middleware/          # auth, userScope, error, rateLimit, validate
  models/              # User, Account, Trade, Insight
  validators/          # Zod schemas (shared shape with frontend)
  services/            # business logic (trade.service, import.service, analytics.service)
  pipelines/           # one file per aggregation pipeline (pure builders)
  routes/              # v1 routers
  controllers/
  lib/                 # redis, cache, derive (pnl/rMultiple/session), csv
  market/              # Phase 3: catalog, hours, status, store (memory|redis), binance, twelvedata, calendar, worker
  realtime/            # Socket.IO quote gateway
src/worker.ts          # standalone market worker (MARKET_WORKER=off on the API)
scripts/seed.ts
tests/{unit,integration}
```

## Data model

| Collection        | Key fields                                                                                                                                                                                                                                                                                  | Indexes                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `users`           | clerkId, email, name, isDemo, settings{timezone='Asia/Kolkata', baseCurrency='USD', startingBalance}                                                                                                                                                                                        | clerkId unique                                                    |
| `accounts`        | userId, name, type: personal\|prop\|paper, startingBalance, rules{dailyLossLimit, maxOverallLoss, profitTarget}, phase, isDefault, archived                                                                                                                                                 | userId; unique `{userId}` where isDefault (ADR-24)                |
| `trades`          | userId, accountId, symbol, assetClass: forex\|crypto\|stock\|index\|commodity, side: long\|short, entryPrice, exitPrice, qty, stopLoss?, takeProfit?, fees=0, **pnl, rMultiple, session** (derived), openedAt, closedAt, setup?, tags[], notes?, source: manual\|csv\|paper, importBatchId? | `{userId,closedAt:-1}`, `{userId,symbol}`, `{accountId,closedAt}` |
| `importBatches`   | userId, accountId, status: preview\|committed, rows[], errors[], createdAt (TTL 24h while preview)                                                                                                                                                                                          | userId                                                            |
| `marketsnapshots` | key unique, data (last good quotes / candles / calendar / Twelve Data credits) — not user data                                                                                                                                                                                              | key unique                                                        |
| `insights`        | userId, accountId, statsHash, items[{title, body, severity: info\|warning\|good, metric}], source: ai\|rules, tradeCount, model?, promptVersion, usage{input, output, costUsd}?, latencyMs, generatedAt                                                                                     | `{userId,accountId,generatedAt:-1}`                               |
| `paperpositions`  | userId, accountId (paper), symbol, side, qty, entryPrice, stopLoss?, takeProfit?, openedAt, status: open\|closed, closedAt?, exitPrice?, tradeId?                                                                                                                                           | `{userId,status,openedAt:-1}`                                     |

### Derived fields — computed server-side on save, never trusted from client

- `pnl = (exit − entry) × qty × (long ? 1 : −1) − fees`
- `rMultiple = pnl ÷ (|entry − stopLoss| × qty)`; `null` if no stopLoss
- `session` from `openedAt` UTC hour: Asia 00–07, London 07–12, Overlap 12–16, New York 16–21, else Asia

## API contract (`/api/v1`)

All routes need a Clerk JWT except `/health` and `/demo/session`. Every query is scoped by `req.userId` in middleware.

| Method   | Route                                                                                                                                    | Phase |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| GET      | `/health`                                                                                                                                | 0     |
| POST     | `/demo/session` → short-lived signed demo token (own HS256 JWT, `sub=demoUserId`, 2h)                                                    | 1     |
| GET      | `/me` (upserts user + default account on first call)                                                                                     | 0/1   |
| GET/POST | `/accounts` · PATCH/DELETE `/accounts/:id`                                                                                               | 1     |
| GET      | `/trades?symbol&side&from&to&result&tag&cursor&limit` (cursor = `closedAt_id`)                                                           | 1     |
| POST     | `/trades` · PATCH/DELETE `/trades/:id`                                                                                                   | 1     |
| POST     | `/trades/import` (multipart CSV → preview) · POST `/trades/import/:batchId/commit`                                                       | 1     |
| GET      | `/analytics/summary` · `/equity?range=1W\|1M\|3M\|ALL` · `/calendar?month=YYYY-MM` · `/by-asset` · `/by-session` · `/risk`               | 2     |
| GET      | `/market/quotes?class=forex\|crypto\|indices` (latest quote + 7-day sparkline, from the store, never a provider)                         | 3     |
| GET      | `/market/calendar?range=today\|week` (events + local date/time in the user's timezone)                                                   | 3     |
| WS       | Socket.IO on the same origin: `auth.token` in the handshake; `subscribe` / `unsubscribe` symbols → room `quotes:{symbol}`, event `quote` | 3     |
| GET      | `/insights` (latest for the stats hash; generates if stale and under the daily cap; rate-limited)                                        | 4     |
| POST     | `/paper/orders` `{symbol, side, qty, stopLoss?, takeProfit?}` → filled position at the live quote (409 if not live)                      | 4     |
| GET      | `/paper/positions?status=open\|closed` · POST `/paper/positions/:id/close` → `{ position, trade, risk, alert? }`                         | 4     |

Demo user is **read-only** (writes return 403 `DEMO_READ_ONLY`).
Error shape: `{ error: { code, message, details? } }`. Success: plain JSON; lists `{ items, nextCursor }`.

## Analytics pipelines (Phase 2)

| Widget     | Pipeline                                                                                                   | Cache key                      |
| ---------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------ |
| KPI cards  | `$match` → `$group` sum pnl, count, wins, grossProfit, grossLoss → winRate, profitFactor, expectancy, avgR | `an:{uid}:v{n}:summary:{acct}` |
| Equity     | `$match`+range → `$sort closedAt` → `$setWindowFields` running sum                                         | `an:{uid}:v{n}:equity:{range}` |
| Calendar   | `$match` month → `$group` `$dateToString` (user tz)                                                        | `an:{uid}:v{n}:cal:{yyyy-mm}`  |
| By asset   | `$group` symbol → net, count, winRate → `$sort`                                                            | `an:{uid}:v{n}:asset`          |
| By session | `$group` session × `$dayOfWeek` (tz) → winRate, avgR, expectancy                                           | `an:{uid}:v{n}:session`        |
| Risk       | today's realised pnl vs dailyLossLimit; drawdown via running max                                           | `an:{uid}:v{n}:risk` (TTL 60s) |

- Invalidation: `INCR an:{uid}:v` on any trade write; version is part of every key. Default TTL 10 min.
- Use `$facet` where one screen needs several results.
- All date grouping uses `users.settings.timezone`, never server time.
- If Redis is down, compute directly (cache is an optimisation, never a dependency). No `REDIS_URL` → in-memory cache.
- Responses carry `X-Cache: HIT|MISS`. Account edits also bump the version (balance/rules feed analytics).
- Equity is one point per local day; the client filters 1W/1M/3M by date.
- `npm run bench` (CI job summary) measures pipelines with/without indexes and the dashboard with/without cache.

## Market data (Phase 3)

```
                     ┌──────────────── market worker (src/market/worker.ts) ────────────────┐
Binance WS ─ticks──► │ binance-stream (throttle 1/s/symbol, backoff, watchdog)              │
Binance klines ────► │ candles (hourly closes, 7 d)                                          │
Twelve Data ───────► │ twelvedata-poller (credit budget, market hours) ── snapshots ─► Mongo │
ForexFactory JSON ─► │ calendar (6 h)                                  ── snapshots ─► Mongo │
                     └───────────────────────────────┬──────────────────────────────────────┘
                                                     │ MarketStore.setQuote / publish
                              memory (inline, default)  |  Redis (MARKET_WORKER=off + npm run worker)
                                                     ▼
                     API: GET /market/* reads the store · Socket.IO gateway emits to quotes:{symbol}
```

- The worker and the API share only `MarketStore` (`getQuotes`, `setQuote`, `publish`, `subscribe`, candles, calendar).
  Inline mode (default) runs the worker in the API process with an in-memory store — Render free has no background
  workers and Upstash free can't take 1 tick/s. Separate mode: API `MARKET_WORKER=off`, worker `npm run worker`,
  both with `REDIS_URL` (keys `quote:{symbol}`, `candles:{symbol}`, `calendar:week`, channel `quotes`). ADR-27.
- Catalog (`src/market/catalog.ts`): crypto BTC, ETH, SOL (Binance `…USDT`); forex EUR/USD, GBP/USD, USD/JPY,
  AUD/USD, USD/CAD; indices shown as ETFs SPY, DIA, QQQ (Twelve Data free has no index symbols, ADR-26).
- Status per quote: `live` (crypto), `delayed` (polled), `stale` (no update within `staleAfterMs`: crypto 2 min,
  polled 2 × interval + 5 min), `unavailable` (no data yet / provider off). The client re-checks staleness every 5 s
  and never shows a frozen number as live.
- Twelve Data budget (ADR-28): quote poll every 15 min while the market is open (forex Sun 22:00–Fri 22:00 UTC,
  ETFs US session), sparklines every 6 h; ≈ 600 of 800 daily credits; a guard refuses calls over 8/min or 800/day.
  Quotes and candles are saved as `marketsnapshots` so a restart (Render free sleeps) reuses them instead of
  spending credits. No `TWELVE_DATA_API_KEY` → forex/indices `unavailable`, crypto still live.
- Calendar: ForexFactory weekly JSON (forecast + previous; the free feed has no actual values), refreshed every 6 h,
  last good copy in `marketsnapshots`. The API adds `localDate`/`localTime` in `users.settings.timezone`.
- Socket.IO: handshake token verified with the same code as `requireAuth` (Clerk or demo); origins checked with the
  CORS matcher; only catalog symbols can be subscribed.

## AI insights (Phase 4)

```
pipelines (summary, by-asset, by-session, behaviour) ─► stats payload ─► canonical JSON ─► statsHash
                                                                               │
                         insights doc with same hash? ── yes ─► return it (no LLM call)
                                                                               │ no
                 under daily cap + ANTHROPIC_API_KEY? ── no ─► rule-based items
                                                                               │ yes
         Claude, fixed system prompt v{n}, stats JSON in, structured output ─► validate ─► store + return
                                                     (invalid → retry once → rule-based)
```

- The model gets only the stats payload (no raw trades, no user identity) and never does maths. Output: 3–5
  `{ title, body, severity, metric }`; `metric` is a dotted path that must exist in the payload (checked in code),
  bodies may not contain buy/sell/entry advice. Fewer than 10 trades → a single "not enough data" item, no call.
- Each generation stores model, prompt version, token usage, cost (list price) and latency (README numbers come from
  these); a log line `insights: ai model=… in=… out=… cost=$… …ms` is printed per generation.
- Reuse: an AI result is reused for its hash until the stats change; a rules result stored after an LLM failure is
  reused for 1 h, then the model is tried again. `no_key` / `daily_limit` / `few_trades` results are not stored.
- Parallel requests for the same hash share one in-process generation (the dashboard fires several requests).
- Request: `beta.messages.create`, `output_config: { effort: "low", format: json_schema }`, server-side refusal
  `fallbacks: "default"`; the text is parsed by our own Zod schema so usage and `stop_reason` survive a refusal.
- Behaviour stats: longest win/loss streak, current streak, avg R of winners vs losers, win rate on the trade right
  after a loss vs overall, best/worst weekday and session with ≥ 10 trades.

## Paper trading (Phase 4)

- Paper account: `type: paper`, $100,000, created on the first order (atomic upsert, same pattern as ADR-24).
- `POST /paper/orders`: catalog crypto only, filled at the store's latest quote if its status is `live`
  (else 409 `QUOTE_NOT_LIVE`); fees 0. Positions live in `paperpositions` (open), so the journal only holds closed trades.
- Close: fill at the live quote → `createTrade` (`source: paper`, paper account) → analytics version bump as usual →
  response carries the paper account's `/analytics/risk`; `alert` when `breached.daily` (ADR-33).
- Client: order ticket on crypto rows + open positions with unrealised P&L from the quote socket; Dashboard stays on
  the default account (ADR-8).

## Env vars

Backend (`server/config/env.ts`, Zod-validated; Render values in `render.yaml`):

| Var                     | Required | Notes                                                                                            |
| ----------------------- | -------- | ------------------------------------------------------------------------------------------------ |
| `PORT`                  | no       | default 4000; Render sets it                                                                     |
| `NODE_ENV`              | no       | `production` on Render                                                                           |
| `MONGODB_URI`           | yes      | include the db name (`…/tradez?…`), else Mongo uses `test` (startup warns)                       |
| `REDIS_URL`             | no       | `rediss://…` (Upstash); empty → in-memory cache                                                  |
| `CLERK_SECRET_KEY`      | yes      | same Clerk instance as `VITE_CLERK_PUBLISHABLE_KEY`                                              |
| `CLERK_PUBLISHABLE_KEY` | no       | kept for parity                                                                                  |
| `DEMO_JWT_SECRET`       | yes      | ≥32 chars; Render generates it                                                                   |
| `CORS_ORIGIN`           | no       | exact origins, comma-separated, trailing `/` stripped; also Clerk authorized parties             |
| `CORS_ORIGIN_REGEX`     | no       | extra origins (Vercel previews); anchored `^(?:…)$`; also checked against Clerk `azp`            |
| `MARKET_WORKER`         | no       | `inline` (default: feeds run in the API) or `off` (separate `npm run worker`, needs `REDIS_URL`) |
| `TWELVE_DATA_API_KEY`   | no       | free key; empty → forex/ETF quotes `unavailable`, crypto still live                              |
| `MARKET_POLL_MINUTES`   | no       | 5–240, default 15 (≈ 600 of 800 free credits/day)                                                |
| `BINANCE_WS_URL`        | no       | default `wss://data-stream.binance.vision`                                                       |
| `BINANCE_API_URL`       | no       | default `https://data-api.binance.vision`                                                        |
| `ANTHROPIC_API_KEY`     | no       | Claude key for insights; empty → rule-based insights only                                        |
| `INSIGHTS_DAILY_LIMIT`  | no       | LLM generations per user per day, default 5                                                      |
| `LANGSMITH_API_KEY`     | no       | optional tracing of insight calls; empty → stored usage only                                     |

Startup logs which vars are set (names only), the db name, cache kind and allowed CORS origins.
`npm run seed` needs only `MONGODB_URI` (+ optional `REDIS_URL`).

Frontend (`client/.env.example`, inlined at build time): `VITE_API_URL` (required in production builds —
missing → red banner, never a localhost fallback), `VITE_CLERK_PUBLISHABLE_KEY`.

## Deployment

- Render web service from `render.yaml` (rootDir `server`, `npm ci --include=dev && npm run build`, `npm start`,
  health `/api/v1/health`, Node 22). `autoDeploy: false`; CI calls `RENDER_DEPLOY_HOOK` after tests on `main`.
- Vercel project, Root Directory `client`, settings in `client/vercel.json` (SPA rewrite, immutable `/assets/*`,
  security headers).
- Indexes: startup runs `syncIndexes({ continueOnError: true })` (autoIndex off, ADR-25); failures are logged.
  One-off migrations live in `server/scripts/` (README → Deployment step 8), e.g. `npm run migrate:dedupe-accounts`.
- Auth middleware caches `clerkId → userId` for 10 min (`uid:clerk:{clerkId}`), so only a user's first request upserts.
- Client: GETs time out at 15 s; status 0 (no response) is the only error TanStack Query retries (backoff 1–10 s, 6×),
  with a "Server is waking up, retrying…" overlay — free Render instances sleep.
- Client auth: `<AuthBridge>` sets the token source during render (ADR-23); `ProtectedRoute` waits for `isReady`.
  A 401 while signed in to Clerk → `getToken({ skipCache: true })` → one retry. Identity change (sign-in/out,
  user switch, enter/exit demo) resets the query cache.
