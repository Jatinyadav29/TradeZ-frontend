# Deploy checklist (manual steps)

Everything here is done by hand in a dashboard or terminal. Code side is done (branch `deploy-ready`).
Replace `<…>` with your values. Never paste real keys into the repo.

## 1. MongoDB Atlas

- [ ] Free **M0** cluster created
- [ ] Database Access → user with role `readWrite` (or Atlas "Read and write to any database")
- [ ] Network Access → **Add IP Address → `0.0.0.0/0`** (Render free has no static IP; also lets you seed from a laptop)
- [ ] Connect → Drivers → copy URI and insert `/tradez` before `?`:
      `mongodb+srv://<user>:<url-encoded-pass>@<cluster>.mongodb.net/tradez?retryWrites=true&w=majority`
      (special characters in the password must be URL-encoded, e.g. `@` → `%40`)

## 2. Upstash Redis (optional)

- [ ] Create database (region close to the Render region)
- [ ] Copy the TLS URL: `rediss://default:<token>@<host>.upstash.io:6379` (note `rediss`, two s)

## 3. Render (API)

Pick **one**:

- [ ] **A. Blueprint (recommended):** New → Blueprint → repo `Jatinyadav29/TradeZ-frontend` → branch `main`.
      If an old `tradez-api` service exists, delete or rename it first (Blueprint wants the name).
- [ ] **B. Fix the existing service:** Settings → Root Directory `server` · Build Command
      `npm ci --include=dev && npm run build` · Start Command `npm start` · Health Check Path `/api/v1/health`;
      Environment → add `NODE_VERSION=22`, `NODE_ENV=production`, `DEMO_JWT_SECRET=<40+ random chars>`
      (`openssl rand -base64 48`).

Environment values (both options):

| Key                     | Value / format                                                                                                                                                 |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MONGODB_URI`           | URI from step 1 (with `/tradez`)                                                                                                                               |
| `REDIS_URL`             | URL from step 2, or empty                                                                                                                                      |
| `CLERK_SECRET_KEY`      | `sk_test_…` — Clerk → API keys, same instance as the `pk_test_` used on Vercel                                                                                 |
| `CLERK_PUBLISHABLE_KEY` | `pk_test_…` (same instance)                                                                                                                                    |
| `CORS_ORIGIN`           | `https://trade-z-frontend.vercel.app` — exact Vercel origin, `https://`, no trailing slash; comma-separate several                                             |
| `CORS_ORIGIN_REGEX`     | optional, for previews: `^https://trade-z-frontend-[a-z0-9-]+-<scope>\.vercel\.app$` (`<scope>` = last part of any preview URL, e.g. `jatinyadav29s-projects`) |
| `TWELVE_DATA_API_KEY`   | free key from twelvedata.com → API Keys (forex + index ETFs). Empty → Market shows crypto only, forex/ETFs "Unavailable"                                       |

- [ ] Deploy succeeds; log shows `env: … MONGODB_URI=set … CLERK_SECRET_KEY=set …`, `mongodb: connected, database "tradez"`, `cors: origins=[…]`
- [ ] Copy the service URL: `https://<service>.onrender.com`
- [ ] Settings → **Deploy Hook** → copy URL → GitHub repo → Settings → Secrets and variables → Actions →
      New secret `RENDER_DEPLOY_HOOK` (Blueprint sets `autoDeploy: false`; CI deploys after tests on `main`)

## 4. Seed the demo (laptop, once)

- [ ] `cd server && npm ci`
- [ ] `MONGODB_URI="<uri from step 1>" npm run seed`
- [ ] Output says `Connected to database "tradez"` and `Seeded 2200 demo trades`

## 5. Vercel (client)

- [ ] Settings → General → **Root Directory `client`** (framework/build/output come from `client/vercel.json`)
- [ ] Settings → Environment Variables, for **Production and Preview**:
  - [ ] `VITE_API_URL` = `https://<service>.onrender.com` (no trailing slash, no `/api/v1`)
  - [ ] `VITE_CLERK_PUBLISHABLE_KEY` = `pk_test_…` (same Clerk instance as Render)
- [ ] Deployments → latest → **Redeploy** (VITE_ vars are baked in at build time)
- [ ] No red "Deployment misconfigured" banner on the site

## 6. Clerk

- [ ] Both keys from the **same** instance (Clerk → API keys shows the pair)
- [ ] Development instance: nothing to configure for `*.vercel.app`
- [ ] Every frontend origin you use (prod + previews) is covered by `CORS_ORIGIN` / `CORS_ORIGIN_REGEX`
- [ ] Phase 3: `/app/market` shows live crypto (prices tick each second, no "Stale"), forex "Delayed" (or "Market closed" at weekends), and this week's calendar; the deploy log has `market: inline worker`
- [ ] Phase 4: `ANTHROPIC_API_KEY` set on Render → deploy log has `insights: claude-opus-5-5, 5 generations/user/day`; `curl -s -H "Authorization: Bearer <demo token>" https://<service>.onrender.com/api/v1/insights` → `"source":"ai"` (first call takes a few seconds; `"reason":"llm_error"` = check the log line `insights: LLM call failed`)
      on Render — the API rejects Clerk tokens from other origins (`azp` check)

## 7. Smoke test

- [ ] `curl -s https://<service>.onrender.com/api/v1/health` → `{"status":"ok",…}` (first call can take ~50 s)
- [ ] `curl -s -X POST https://<service>.onrender.com/api/v1/demo/session` → `{"token":"…","expiresIn":7200}` (503 `DEMO_NOT_SEEDED` = do step 4)
- [ ] `curl -s -o /dev/null -D - -X OPTIONS https://<service>.onrender.com/api/v1/me -H "Origin: https://trade-z-frontend.vercel.app" -H "Access-Control-Request-Method: GET" | grep -i access-control-allow-origin` → echoes the origin
- [ ] Browser: Vercel URL → **Explore Demo** → dashboard shows numbers
- [ ] Browser: sign up / sign in → dashboard loads (empty account), add a trade, it appears
- [ ] Optional: re-run `npm run bench` numbers against Atlas for PROGRESS.md Metrics

## Optional

- [ ] Rename GitHub repo `TradeZ-frontend` → `TradeZ` (update Render/Vercel repo links after)
