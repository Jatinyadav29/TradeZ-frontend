# Rules for AI agents

Priority: these rules > plan doc > your defaults. If a rule blocks the task, stop and log it in PROGRESS.md → Blockers.

## Scope

1. Work only on the **active phase** in PROGRESS.md. No features from later phases, no landing-page promises.
2. Keep the frontend UI as-is. Change data sources, not layouts, styles or animations.
3. Don't change settled decisions (DECISIONS.md) — propose a new ADR instead.
4. Don't add dependencies without a one-line reason in the commit message.

## Code

5. Backend: TypeScript `strict`, no `any` (use `unknown` + Zod). ESM, async/await, no callbacks.
6. Layering: route → controller (HTTP only) → service (logic) → model. Pipelines are pure functions returning stages.
7. Validate every input with Zod (body, query, params). Never trust client `pnl`, `rMultiple`, `session`, `userId`.
8. Every DB query filters by `userId` from auth middleware. A test must prove user A can't read/edit user B's trade.
9. One error shape: `{ error: { code, message, details? } }` via central error middleware. No stack traces in prod.
10. Money/price math: keep full precision in DB, round only for display. Test edge cases (short trades, fees, no stop).
11. Dates stored in UTC; grouping uses the user's timezone.
12. Secrets only in env, validated in `config/env.ts`. Never commit `.env`; keep `.env.example` updated.
13. Frontend stays JavaScript. Server calls go through `src/api/client.js` + TanStack Query hooks in `src/api/hooks/`. Map API → component shape in adapters, not inside components.

## Testing

14. Every service and pipeline gets a test. Pipelines: snapshot against a fixed seed with known win rate / profit factor.
15. Unit tests (`tests/unit`) never need a DB. Integration tests (`tests/integration`) use `mongodb-memory-server`; never touch a real database. If mongod can't download locally, run unit tests and rely on CI for integration.
16. `npm run lint && npm run typecheck && npm test && npm run build` must pass before every commit (`npm run test:int` too when mongod is available).

## Git

17. Branch per phase: `phase-1-journal`, `phase-2-analytics`. Small commits, Conventional Commits (`feat(trades): ...`).
18. One task ≈ one commit. Don't commit broken code; don't rewrite history on shared branches.
19. Open a PR per phase with a checklist copied from PROGRESS.md.

## Memory / progress

20. Update PROGRESS.md at the end of every session: tick tasks, Session log row, Next action, Blockers.
21. New decision → DECISIONS.md (ADR). New fact about the repo → CONTEXT.md.
22. Keep these docs short. Replace stale lines instead of appending contradictions.

## Never

- Never delete user data, drop collections, or force-push without Jatin's explicit OK.
- Never invent metrics for the README; record only what was measured.
- Never call external market/LLM APIs before Phase 3/4.
