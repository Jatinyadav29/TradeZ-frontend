import type { Request, Response } from "express";
import { authed } from "../middleware/auth.js";
import { parse } from "../validators/common.js";
import { accountQuery, calendarQuery, equityQuery } from "../validators/analytics.js";
import * as a from "../services/analytics.service.js";
import { UserModel } from "../models/User.js";

function send(res: Response, body: { cached: boolean }) {
  const { cached, ...rest } = body;
  res.setHeader("X-Cache", cached ? "HIT" : "MISS");
  res.setHeader("Cache-Control", "private, no-store");
  res.json(rest);
}

export async function summary(req: Request, res: Response) {
  const { userId } = authed(req);
  send(res, await a.summary(userId, parse(accountQuery, req.query).accountId));
}

export async function equity(req: Request, res: Response) {
  const { userId } = authed(req);
  const q = parse(equityQuery, req.query);
  send(res, await a.equity(userId, q.range, q.accountId));
}

export async function calendar(req: Request, res: Response) {
  const { userId } = authed(req);
  const q = parse(calendarQuery, req.query);
  let month = q.month;
  if (!month) {
    const user = await UserModel.findById(userId).select("settings").lean();
    month = a.localDay(new Date(), user?.settings?.timezone ?? "Asia/Kolkata").slice(0, 7);
  }
  send(res, await a.calendar(userId, month, q.accountId));
}

export async function byAsset(req: Request, res: Response) {
  const { userId } = authed(req);
  send(res, await a.byAsset(userId, parse(accountQuery, req.query).accountId));
}

export async function bySession(req: Request, res: Response) {
  const { userId } = authed(req);
  send(res, await a.bySession(userId, parse(accountQuery, req.query).accountId));
}

export async function risk(req: Request, res: Response) {
  const { userId } = authed(req);
  send(res, await a.risk(userId, parse(accountQuery, req.query).accountId));
}
