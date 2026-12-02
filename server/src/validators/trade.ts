import { z } from "zod";
import { ASSET_CLASSES, SIDES } from "../models/Trade.js";
import { objectId } from "./common.js";

const price = z.number().positive().finite();
const optionalPrice = price.nullable().optional();
const tags = z.array(z.string().trim().min(1).max(30)).max(10);

const editable = {
  symbol: z.string().trim().min(1).max(20),
  assetClass: z.enum(ASSET_CLASSES),
  side: z.enum(SIDES),
  entryPrice: price,
  exitPrice: price,
  qty: z.number().positive().finite(),
  stopLoss: optionalPrice,
  takeProfit: optionalPrice,
  fees: z.number().min(0).finite(),
  openedAt: z.coerce.date(),
  closedAt: z.coerce.date(),
  setup: z.string().trim().max(60).optional(),
  tags,
  notes: z.string().max(2000).optional(),
};

/** Unknown keys (incl. pnl, rMultiple, session, userId) are stripped — ADR-4. */
export const createTradeSchema = z
  .object({
    ...editable,
    accountId: objectId.optional(),
    fees: editable.fees.default(0),
    tags: tags.default([]),
  })
  .refine((t) => t.closedAt >= t.openedAt, {
    message: "closedAt must be after openedAt",
    path: ["closedAt"],
  });

export const updateTradeSchema = z
  .object(editable)
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to update" });

export const listTradesQuery = z.object({
  accountId: objectId.optional(),
  symbol: z.string().trim().min(1).max(20).optional(),
  side: z.enum(SIDES).optional(),
  result: z.enum(["win", "loss", "breakeven"]).optional(),
  tag: z.string().trim().min(1).max(30).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type CreateTradeInput = z.infer<typeof createTradeSchema>;
export type UpdateTradeInput = z.infer<typeof updateTradeSchema>;
export type ListTradesQuery = z.infer<typeof listTradesQuery>;
