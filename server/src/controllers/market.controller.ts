import type { Request, Response } from "express";
import { authed } from "../middleware/auth.js";
import type { MarketStore } from "../market/store.js";
import { UserModel } from "../models/User.js";
import { listCalendar, listQuotes } from "../services/market.service.js";
import { parse } from "../validators/common.js";
import { marketCalendarQuery, quotesQuery } from "../validators/market.js";

export interface MarketDeps {
  store: MarketStore;
  pollMinutes: number;
}

export function marketController({ store, pollMinutes }: MarketDeps) {
  return {
    async quotes(req: Request, res: Response) {
      authed(req);
      const q = parse(quotesQuery, req.query);
      // Same data for everyone, but still behind auth; short browser cache only.
      res.setHeader("Cache-Control", "private, max-age=5");
      res.json(await listQuotes(store, pollMinutes, q.class));
    },

    async calendar(req: Request, res: Response) {
      const { userId } = authed(req);
      const q = parse(marketCalendarQuery, req.query);
      const user = await UserModel.findById(userId).select("settings").lean();
      res.setHeader("Cache-Control", "private, max-age=60");
      res.json(await listCalendar(store, q.range, user?.settings?.timezone ?? "Asia/Kolkata"));
    },
  };
}
