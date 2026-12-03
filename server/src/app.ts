import express from "express";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { requireAuth, blockDemoWrites, type ClerkVerifier } from "./middleware/auth.js";
import { errorHandler, notFound } from "./middleware/error.js";
import { meRouter } from "./routes/me.routes.js";
import { tradesRouter } from "./routes/trades.routes.js";
import { accountsRouter } from "./routes/accounts.routes.js";
import { demoRouter } from "./routes/demo.routes.js";
import { analyticsRouter } from "./routes/analytics.routes.js";
import { originMatcher } from "./lib/cors.js";
import { marketRouter } from "./routes/market.routes.js";
import { MemoryMarketStore, type MarketStore } from "./market/store.js";
import { insightsRouter } from "./routes/insights.routes.js";
import type { InsightsDeps } from "./services/insights.service.js";

export interface AppDeps {
  verifyClerkToken: ClerkVerifier;
  demoSecret: string;
  corsOrigins: string[];
  /** Extra allowed origins (CORS_ORIGIN_REGEX), e.g. Vercel preview URLs. */
  corsOriginRegex?: RegExp;
  isProd?: boolean;
  /** Disable in tests. */
  rateLimit?: boolean;
  /** Market data (Phase 3). Defaults to an empty store: every quote "unavailable". */
  market?: { store: MarketStore; pollMinutes: number };
  /** AI insights (Phase 4). Defaults to rule-based only (no LLM). */
  insights?: InsightsDeps;
}

export function createApp(deps: AppDeps) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet());
  const isAllowedOrigin = originMatcher(deps.corsOrigins, deps.corsOriginRegex);
  app.use(
    cors({
      // No Origin header (curl, health checks, server-to-server) → no CORS headers needed.
      origin: (origin, cb) => cb(null, origin === undefined ? false : isAllowedOrigin(origin)),
      credentials: false,
    }),
  );
  app.use(express.json({ limit: "200kb" }));

  const v1 = express.Router();

  v1.get("/health", (_req, res) => {
    res.json({ status: "ok", uptime: Math.round(process.uptime()) });
  });

  if (deps.rateLimit !== false) {
    v1.use(
      rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: "draft-7", legacyHeaders: false }),
    );
  }

  v1.use("/demo", demoRouter(deps.demoSecret));

  // Everything below needs auth
  v1.use(requireAuth({ verifyClerkToken: deps.verifyClerkToken, demoSecret: deps.demoSecret }));
  v1.use(blockDemoWrites);
  v1.use("/me", meRouter);
  v1.use("/accounts", accountsRouter);
  v1.use("/analytics", analyticsRouter);
  v1.use(
    "/market",
    marketRouter(deps.market ?? { store: new MemoryMarketStore(), pollMinutes: 15 }),
  );
  v1.use(
    "/insights",
    insightsRouter({
      ...(deps.insights ?? { generator: null, dailyLimit: 0 }),
      limitRequests: deps.rateLimit !== false,
    }),
  );
  v1.use("/trades", tradesRouter({ limitImports: deps.rateLimit !== false }));

  app.use("/api/v1", v1);
  app.use(notFound);
  app.use(errorHandler(deps.isProd ?? false));
  return app;
}
