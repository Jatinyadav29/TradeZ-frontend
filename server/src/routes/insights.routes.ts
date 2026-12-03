import { Router } from "express";
import rateLimit from "express-rate-limit";
import { insightsController } from "../controllers/insights.controller.js";
import type { InsightsDeps } from "../services/insights.service.js";

export function insightsRouter({
  limitRequests,
  ...deps
}: InsightsDeps & { limitRequests: boolean }) {
  const c = insightsController(deps);
  const r = Router();
  if (limitRequests) {
    // Per client; the daily generation cap (per user) is what bounds LLM spend.
    r.use(
      rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false }),
    );
  }
  r.get("/", c.latest);
  return r;
}
