import type { Request, Response } from "express";
import { authed } from "../middleware/auth.js";
import { AppError } from "../lib/errors.js";
import { parse } from "../validators/common.js";
import { batchParams, importBody } from "../validators/import.js";
import * as imports from "../services/import.service.js";

export async function preview(req: Request, res: Response) {
  const { userId } = authed(req);
  if (!req.file) throw AppError.badRequest('Attach a CSV file in the "file" field');
  const body = parse(importBody, req.body ?? {});
  const csv = req.file.buffer.toString("utf8");
  res.status(201).json(await imports.previewImport(userId, { ...body, csv }));
}

export async function commit(req: Request, res: Response) {
  const { userId } = authed(req);
  const { batchId } = parse(batchParams, req.params);
  res.json(await imports.commitImport(userId, batchId));
}

export async function undo(req: Request, res: Response) {
  const { userId } = authed(req);
  const { batchId } = parse(batchParams, req.params);
  res.json(await imports.undoImport(userId, batchId));
}
