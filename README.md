# TradeZ

Trading journal and analytics app.

| Folder              | What                                                        | Deploy                             |
| ------------------- | ----------------------------------------------------------- | ---------------------------------- |
| [`client/`](client) | React 19 + Vite frontend (Clerk, Redux, Recharts, Tailwind) | Vercel (Root Directory = `client`) |
| [`server/`](server) | Node + Express + TypeScript API (MongoDB, Redis, Zod)       | Render (Root Directory = `server`) |

## Run locally

```bash
cd server && cp .env.example .env && npm install && npm run dev   # :4000
cd client && npm install && npm run dev                           # :5173
```

Frontend details: [client/README.md](client/README.md). Plan, progress and rules for AI agents: [CLAUDE.md](CLAUDE.md) and [docs/](docs).

## Deployment

Client → **Vercel** (Root Directory `client`, settings in [`client/vercel.json`](client/vercel.json)).
API → **Render** (Blueprint [`render.yaml`](render.yaml), Root Directory `server`).
Tick-box version with exact values: [docs/DEPLOY_CHECKLIST.md](docs/DEPLOY_CHECKLIST.md).

**1. MongoDB Atlas.** Create a free M0 cluster. _Database Access_: add a user with `readWrite`.
_Network Access_: add `0.0.0.0/0` (Render's free plan has no fixed outbound IPs). _Connect → Drivers_:
copy the URI and put the database name before the `?`:
`mongodb+srv://USER:PASS@cluster0.xxxxx.mongodb.net/tradez?retryWrites=true&w=majority`.
Without `/tradez` Mongo uses a database called `test`; the API logs a warning if that happens.

**2. Upstash Redis (optional).** Create a Redis database and copy the TLS URL
`rediss://default:TOKEN@HOST.upstash.io:6379` → `REDIS_URL`. Without it the API uses an in-memory cache.

**3. Render.** _New → Blueprint_ → pick this repo; Render reads `render.yaml`
(build `npm ci --include=dev && npm run build`, start `npm start`, health check `/api/v1/health`,
Node 22, `DEMO_JWT_SECRET` generated). Fill the prompted values:

| Key                     | Value                                                                          |
| ----------------------- | ------------------------------------------------------------------------------ |
| `MONGODB_URI`           | Atlas URI from step 1                                                          |
| `REDIS_URL`             | Upstash URL from step 2, or leave empty                                        |
| `CLERK_SECRET_KEY`      | `sk_test_…` from the **same** Clerk instance as the client's publishable key   |
| `CLERK_PUBLISHABLE_KEY` | matching `pk_test_…`                                                           |
| `CORS_ORIGIN`           | `https://trade-z-frontend.vercel.app` (comma-separated, no trailing slash)     |
| `CORS_ORIGIN_REGEX`     | optional, previews: `^https://trade-z-frontend-[a-z0-9-]+-SCOPE\.vercel\.app$` |
| `TWELVE_DATA_API_KEY`   | free key from twelvedata.com (forex + index ETFs); empty → crypto only         |

`autoDeploy` is off: CI deploys after tests pass on `main` via the `RENDER_DEPLOY_HOOK` GitHub secret
(Render → service → Settings → Deploy Hook). The deploy log starts with `env: … =set/missing`,
the database name, the cache kind and the allowed CORS origins (never values).
Free instances sleep after 15 min idle; the first request takes ~50 s and the client shows
"Server is waking up, retrying…".
Market data runs inside the API (`MARKET_WORKER=inline`, ADR-27): crypto streams from Binance while the
instance is awake; forex/ETF quotes and the calendar are restored from MongoDB on wake, so waking costs no
Twelve Data credits. The log shows `market: inline worker, store=memory crypto=3 live …`.

**4. Seed the demo** (once, from your laptop; Explore Demo returns 503 `DEMO_NOT_SEEDED` until then):

```bash
cd server && npm ci
MONGODB_URI="mongodb+srv://USER:PASS@cluster0.xxxxx.mongodb.net/tradez?retryWrites=true&w=majority" npm run seed
# → Connected to database "tradez" … Seeded 2200 demo trades …
```

Only `MONGODB_URI` is needed (add `REDIS_URL` to drop cached demo analytics). Re-running replaces only the demo user's trades.

**5. Vercel.** Project → Settings → General: Root Directory `client`. Settings → Environment Variables
(Production **and** Preview): `VITE_API_URL=https://tradez-api.onrender.com` (your Render URL, no trailing
slash, no `/api/v1`) and `VITE_CLERK_PUBLISHABLE_KEY=pk_test_…`. Vite bakes these in at build time,
so **redeploy** after changing them. A production build without `VITE_API_URL` shows a red banner.

**6. Clerk.** Use one instance for both keys. A Development instance (`pk_test_`/`sk_test_`) works on
`*.vercel.app` with no domain setup. The API only accepts session tokens whose `azp` (the page origin)
is in `CORS_ORIGIN` or matches `CORS_ORIGIN_REGEX`, so keep those in sync with your Vercel URLs.
A Production instance (`pk_live_`) needs your own domain.

**7. Smoke test.**

```bash
API=https://tradez-api.onrender.com
curl -s $API/api/v1/health                       # {"status":"ok",...} (first call may take ~50 s)
curl -s -X POST $API/api/v1/demo/session         # 201 {"token":"…","expiresIn":7200}
curl -s -o /dev/null -D - -X OPTIONS $API/api/v1/me \
  -H "Origin: https://trade-z-frontend.vercel.app" -H "Access-Control-Request-Method: GET" \
  | grep -i access-control-allow-origin          # must echo your Vercel origin
```

Then open the Vercel URL → **Explore Demo** → the dashboard shows numbers.

**8. Migrations (one-off, from your laptop).** Run once against production per migration, in order.

_Dedupe default accounts (ADR-24)._ Before this fix, concurrent first requests could give a user several
`isDefault` accounts. The API now relies on the unique index `userId_default_unique` (one default
account per user), which MongoDB can only build once the duplicates are gone. Until then the API still
starts and logs `mongodb: index sync failed for Account …`.

```bash
cd server && npm ci
export MONGODB_URI="mongodb+srv://USER:PASS@cluster0.xxxxx.mongodb.net/tradez?retryWrites=true&w=majority"
npm run migrate:dedupe-accounts -- --dry-run   # 1. prints users/accounts/trades it would change; writes nothing
npm run migrate:dedupe-accounts                # 2. merges, then builds the index → "userId_default_unique present"
```

Step 2 keeps each user's oldest default account, moves trades and import batches from the duplicates
to it, deletes the duplicates, and only then syncs the Account indexes. It is safe to re-run (a second
run reports 0). Add `REDIS_URL` to drop cached analytics for the affected users; without Redis the
API's in-memory cache expires within 10 minutes. Every later API start also syncs indexes, so a
restart after step 2 is a no-op.
