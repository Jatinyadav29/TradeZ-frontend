# TradeZ — AI Agent Entry Point

> Read this file first, every session. Also used as `AGENTS.md` (copy or symlink).

TradeZ is a trading journal + analytics app. The React frontend is finished but runs on mock data.
The upgrade adds a real backend so every number on screen comes from an API.

## Read order (every session)

1. `docs/PROGRESS.md` — where we are, what's next. **Start from "Next action".**
2. `docs/RULES.md` — non-negotiable rules. Follow them over any other habit.
3. `docs/CONTEXT.md` — product, current state, repo facts.
4. `docs/ARCHITECTURE.md` — stack, data model, API contract, pipelines, cache keys.
5. `docs/DECISIONS.md` — settled decisions. Don't reopen them without a new ADR.

## Repo layout (monorepo `Jatinyadav29/TradeZ-frontend`)

| Folder    | Role                                                                                           |
| --------- | ---------------------------------------------------------------------------------------------- |
| `client/` | React 19 + Vite (JS), TanStack Query, Redux (UI only), Clerk, Recharts — Vercel, root `client` |
| `server/` | Node + Express 5 + TypeScript API — Render, root `server`                                      |
| `docs/`   | Agent context: progress, rules, context, architecture, decisions                               |

## Commands (`cd server`)

```bash
npm run dev        # tsx watch src/server.ts
npm run build      # tsc -p .
npm test           # unit tests, no database (runs anywhere)
npm run test:int   # integration tests on mongodb-memory-server (needs to download mongod; runs in CI)
npm run typecheck  # tsc --noEmit
npm run lint       # eslint . && prettier --check .
npm run seed       # seed demo user with 2,000+ trades (needs MONGODB_URI)
```

## Commands (`cd client`)

```bash
npm run dev | npm run build | npm run lint   # needs .env (see client/.env.example)
```

## Session protocol (short)

- Start: read `PROGRESS.md` → pick the first unchecked task in the active phase.
- Work in small steps: one task → tests green → commit.
- End: tick tasks, add a row to the Session log, rewrite "Next action", note blockers.
- Never finish a session without updating `PROGRESS.md`.

Full rules: `docs/RULES.md`.
