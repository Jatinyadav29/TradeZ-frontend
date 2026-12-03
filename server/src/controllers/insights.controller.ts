import type { Request, Response } from "express";
import { authed } from "../middleware/auth.js";
import { parse } from "../validators/common.js";
import { accountQuery } from "../validators/analytics.js";
import { getInsights, type InsightsDeps } from "../services/insights.service.js";

export function insightsController(deps: InsightsDeps) {
  return {
    async latest(req: Request, res: Response) {
      const { userId } = authed(req);
      const { cached, ...body } = await getInsights(
        userId,
        parse(accountQuery, req.query).accountId,
        deps,
      );
      res.setHeader("X-Cache", cached ? "HIT" : "MISS");
      res.setHeader("Cache-Control", "private, no-store");
      res.json(body);
    },
  };
}
