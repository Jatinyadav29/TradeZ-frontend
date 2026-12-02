import type { Request, Response } from "express";
import { authed } from "../middleware/auth.js";
import { idParams, parse } from "../validators/common.js";
import { createAccountSchema, updateAccountSchema } from "../validators/account.js";
import * as accounts from "../services/account.service.js";

export async function list(req: Request, res: Response) {
  const { userId } = authed(req);
  res.json({ items: await accounts.listAccounts(userId) });
}

export async function create(req: Request, res: Response) {
  const { userId } = authed(req);
  res.status(201).json(await accounts.createAccount(userId, parse(createAccountSchema, req.body)));
}

export async function update(req: Request, res: Response) {
  const { userId } = authed(req);
  const { id } = parse(idParams, req.params);
  res.json(await accounts.updateAccount(userId, id, parse(updateAccountSchema, req.body)));
}

export async function archive(req: Request, res: Response) {
  const { userId } = authed(req);
  const { id } = parse(idParams, req.params);
  await accounts.archiveAccount(userId, id);
  res.status(204).end();
}
