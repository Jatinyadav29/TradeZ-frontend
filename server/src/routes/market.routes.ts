import { Router } from "express";
import { marketController, type MarketDeps } from "../controllers/market.controller.js";

export function marketRouter(deps: MarketDeps) {
  const c = marketController(deps);
  const r = Router();
  r.get("/quotes", c.quotes);
  r.get("/calendar", c.calendar);
  return r;
}
