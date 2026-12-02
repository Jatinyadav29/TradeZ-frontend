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
