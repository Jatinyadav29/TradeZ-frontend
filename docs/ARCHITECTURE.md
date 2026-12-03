# Architecture

## System

```
Browser (React/Vite on Vercel)
   │  HTTPS + Clerk JWT                 Socket.IO (Phase 3)
   ▼                                        ▲
tradez-api (Express+TS on Render) ──SUBSCRIBE quotes── Redis (Upstash)
   │                                        ▲
   ▼                                        │ SET/PUBLISH
MongoDB Atlas  ◄──────────────────  market-worker (Phase 3)
```

API and worker never call each other; Redis is the only link.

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
scripts/seed.ts
tests/{unit,integration}
```

## Data model

| Collection      | Key fields                                                                                                                                                                                                                                                                                  | Indexes                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `users`         | clerkId, email, name, isDemo, settings{timezone='Asia/Kolkata', baseCurrency='USD', startingBalance}                                                                                                                                                                                        | clerkId unique                                                    |
| `accounts`      | userId, name, type: personal\|prop\|paper, startingBalance, rules{dailyLossLimit, maxOverallLoss, profitTarget}, phase, isDefault, archived                                                                                                                                                 | userId; unique `{userId}` where isDefault (ADR-24)                |
| `trades`        | userId, accountId, symbol, assetClass: forex\|crypto\|stock\|index\|commodity, side: long\|short, entryPrice, exitPrice, qty, stopLoss?, takeProfit?, fees=0, **pnl, rMultiple, session** (derived), openedAt, closedAt, setup?, tags[], notes?, source: manual\|csv\|paper, importBatchId? | `{userId,closedAt:-1}`, `{userId,symbol}`, `{accountId,closedAt}` |
| `importBatches` | userId, accountId, status: preview\|committed, rows[], errors[], createdAt (TTL 24h while preview)                                                                                                                                                                                          | userId                                                            |
| `insights`      | (Phase 4)                                                                                                                                                                                                                                                                                   | —                                                                 |

### Derived fields — computed server-side on save, never trusted from client

- `pnl = (exit − entry) × qty × (long ? 1 : −1) − fees`
- `rMultiple = pnl ÷ (|entry − stopLoss| × qty)`; `null` if no stopLoss
- `session` from `openedAt` UTC hour: Asia 00–07, London 07–12, Overlap 12–16, New York 16–21, else Asia

## API contract (`/api/v1`)

All routes need a Clerk JWT except `/health` and `/demo/session`. Every query is scoped by `req.userId` in middleware.

| Method   | Route                                                                                                                      | Phase |
| -------- | -------------------------------------------------------------------------------------------------------------------------- | ----- |
| GET      | `/health`                                                                                                                  | 0     |
| POST     | `/demo/session` → short-lived signed demo token (own HS256 JWT, `sub=demoUserId`, 2h)                                      | 1     |
| GET      | `/me` (upserts user + default account on first call)                                                                       | 0/1   |
| GET/POST | `/accounts` · PATCH/DELETE `/accounts/:id`                                                                                 | 1     |
| GET      | `/trades?symbol&side&from&to&result&tag&cursor&limit` (cursor = `closedAt_id`)                                             | 1     |
| POST     | `/trades` · PATCH/DELETE `/trades/:id`                                                                                     | 1     |
| POST     | `/trades/import` (multipart CSV → preview) · POST `/trades/import/:batchId/commit`                                         | 1     |
| GET      | `/analytics/summary` · `/equity?range=1W\|1M\|3M\|ALL` · `/calendar?month=YYYY-MM` · `/by-asset` · `/by-session` · `/risk` | 2     |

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

## Env vars

Backend (`server/config/env.ts`, Zod-validated; Render values in `render.yaml`):

| Var                     | Required | Notes                                                                                 |
| ----------------------- | -------- | ------------------------------------------------------------------------------------- |
| `PORT`                  | no       | default 4000; Render sets it                                                          |
| `NODE_ENV`              | no       | `production` on Render                                                                |
| `MONGODB_URI`           | yes      | include the db name (`…/tradez?…`), else Mongo uses `test` (startup warns)            |
| `REDIS_URL`             | no       | `rediss://…` (Upstash); empty → in-memory cache                                       |
| `CLERK_SECRET_KEY`      | yes      | same Clerk instance as `VITE_CLERK_PUBLISHABLE_KEY`                                   |
| `CLERK_PUBLISHABLE_KEY` | no       | kept for parity                                                                       |
| `DEMO_JWT_SECRET`       | yes      | ≥32 chars; Render generates it                                                        |
| `CORS_ORIGIN`           | no       | exact origins, comma-separated, trailing `/` stripped; also Clerk authorized parties  |
| `CORS_ORIGIN_REGEX`     | no       | extra origins (Vercel previews); anchored `^(?:…)$`; also checked against Clerk `azp` |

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
