import { Types, type QueryFilter } from "mongoose";
import { TradeModel, type Trade } from "../models/Trade.js";
import { AppError } from "../lib/errors.js";
import { decodeCursor, encodeCursor } from "../lib/cursor.js";
import type { CreateTradeInput, ListTradesQuery, UpdateTradeInput } from "../validators/trade.js";
import { resolveAccount } from "./account.service.js";
import { notifyTradesChanged } from "./events.js";

export async function listTrades(userId: Types.ObjectId, q: ListTradesQuery) {
  const filter: QueryFilter<Trade> = { userId };
  if (q.accountId) filter.accountId = new Types.ObjectId(q.accountId);
  if (q.symbol) filter.symbol = q.symbol.toUpperCase();
  if (q.side) filter.side = q.side;
  if (q.tag) filter.tags = q.tag;
  if (q.result === "win") filter.pnl = { $gt: 0 };
  if (q.result === "loss") filter.pnl = { $lt: 0 };
  if (q.result === "breakeven") filter.pnl = 0;
  if (q.from || q.to) {
    filter.closedAt = {
      ...(q.from ? { $gte: q.from } : {}),
      ...(q.to ? { $lte: q.to } : {}),
    };
  }

  const and: QueryFilter<Trade>[] = [filter];
  if (q.cursor) {
    const c = decodeCursor(q.cursor);
    and.push({
      $or: [{ closedAt: { $lt: c.closedAt } }, { closedAt: c.closedAt, _id: { $lt: c.id } }],
    });
  }

  const docs = await TradeModel.find(and.length > 1 ? { $and: and } : filter)
    .sort({ closedAt: -1, _id: -1 })
    .limit(q.limit + 1)
    .lean();

  const hasMore = docs.length > q.limit;
  const items = hasMore ? docs.slice(0, q.limit) : docs;
  const last = items.at(-1);
  return {
    items,
    nextCursor: hasMore && last ? encodeCursor(last.closedAt, last._id) : null,
  };
}

export async function getTrade(userId: Types.ObjectId, id: string) {
  const trade = await TradeModel.findOne({ _id: id, userId });
  if (!trade) throw AppError.notFound("Trade");
  return trade;
}

export async function createTrade(userId: Types.ObjectId, input: CreateTradeInput) {
  const { accountId, ...fields } = input;
  const account = await resolveAccount(userId, accountId);
  const trade = await TradeModel.create({
    ...fields,
    userId,
    accountId: account._id,
    source: "manual",
  });
  await notifyTradesChanged(userId);
  return trade;
}

export async function updateTrade(userId: Types.ObjectId, id: string, input: UpdateTradeInput) {
  const trade = await getTrade(userId, id);
  trade.set(input);
  await trade.save(); // pre("validate") re-derives pnl / rMultiple / session
  await notifyTradesChanged(userId);
  return trade;
}

export async function deleteTrade(userId: Types.ObjectId, id: string) {
  const res = await TradeModel.deleteOne({ _id: id, userId });
  if (res.deletedCount === 0) throw AppError.notFound("Trade");
  await notifyTradesChanged(userId);
}
