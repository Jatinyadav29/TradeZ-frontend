import { Router } from "express";
import * as c from "../controllers/analytics.controller.js";

export const analyticsRouter = Router();
analyticsRouter.get("/summary", c.summary);
analyticsRouter.get("/equity", c.equity);
analyticsRouter.get("/calendar", c.calendar);
analyticsRouter.get("/by-asset", c.byAsset);
analyticsRouter.get("/by-session", c.bySession);
analyticsRouter.get("/risk", c.risk);
