import type { Request, Response } from "express";
import { authed } from "../middleware/auth.js";
import { idParams, parse } from "../validators/common.js";
import { createTradeSchema, listTradesQuery, updateTradeSchema } from "../validators/trade.js";
import * as trades from "../services/trade.service.js";

export async function list(req: Request, res: Response) {
  const { userId } = authed(req);
  res.json(await trades.listTrades(userId, parse(listTradesQuery, req.query)));
}

export async function getOne(req: Request, res: Response) {
  const { userId } = authed(req);
  const { id } = parse(idParams, req.params);
  res.json(await trades.getTrade(userId, id));
}

export async function create(req: Request, res: Response) {
  const { userId } = authed(req);
  res.status(201).json(await trades.createTrade(userId, parse(createTradeSchema, req.body)));
}

export async function update(req: Request, res: Response) {
  const { userId } = authed(req);
  const { id } = parse(idParams, req.params);
  res.json(await trades.updateTrade(userId, id, parse(updateTradeSchema, req.body)));
}

export async function remove(req: Request, res: Response) {
  const { userId } = authed(req);
  const { id } = parse(idParams, req.params);
  await trades.deleteTrade(userId, id);
  res.status(204).end();
}
