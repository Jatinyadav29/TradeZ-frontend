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

export interface AppDeps {
  verifyClerkToken: ClerkVerifier;
  demoSecret: string;
  corsOrigins: string[];
  isProd?: boolean;
  /** Disable in tests. */
  rateLimit?: boolean;
}

export function createApp(deps: AppDeps) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(cors({ origin: deps.corsOrigins, credentials: false }));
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
  v1.use("/trades", tradesRouter({ limitImports: deps.rateLimit !== false }));

  app.use("/api/v1", v1);
  app.use(notFound);
  app.use(errorHandler(deps.isProd ?? false));
  return app;
}
