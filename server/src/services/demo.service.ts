import jwt from "jsonwebtoken";
import { UserModel } from "../models/User.js";
import { AccountModel } from "../models/Account.js";
import { TradeModel } from "../models/Trade.js";
import { AppError } from "../lib/errors.js";
import { generateDemoTrades } from "../lib/seed-data.js";
import { findDefaultAccount } from "./user.service.js";

export const DEMO_TOKEN_TTL_SECONDS = 2 * 60 * 60;

export async function createDemoSession(secret: string) {
  const demo = await UserModel.findOne({ isDemo: true }).select("_id").lean();
  if (!demo) throw new AppError(503, "DEMO_NOT_SEEDED", "Demo data isn't available yet");
  const token = jwt.sign({ kind: "demo", sub: String(demo._id) }, secret, {
    algorithm: "HS256",
    expiresIn: DEMO_TOKEN_TTL_SECONDS,
  });
  return { token, expiresIn: DEMO_TOKEN_TTL_SECONDS };
}

/** Idempotent: replaces the demo user's trades with a fresh deterministic set. */
export async function seedDemo(opts: { count?: number; endDate?: Date } = {}) {
  const user =
    (await UserModel.findOne({ isDemo: true })) ??
    (await UserModel.create({ isDemo: true, name: "Demo Trader", email: "demo@tradez.app" }));

  let account = await findDefaultAccount(user._id);
  if (!account) {
    account = await AccountModel.create({
      userId: user._id,
      name: "Demo — 100K Challenge",
      type: "prop",
      startingBalance: 100_000,
      rules: { dailyLossLimit: 5_000, maxOverallLoss: 10_000, profitTarget: 10_000 },
      phase: "Funded",
      isDefault: true,
    });
  }

  await TradeModel.deleteMany({ userId: user._id });
  const trades = generateDemoTrades({ count: opts.count, endDate: opts.endDate }).map((t) => ({
    ...t,
    userId: user._id,
    accountId: account._id,
    source: "manual" as const,
  }));
  for (let i = 0; i < trades.length; i += 500) {
    await TradeModel.insertMany(trades.slice(i, i + 500));
  }
  return { userId: user._id, accountId: account._id, trades: trades.length };
}
