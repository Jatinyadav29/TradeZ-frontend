import { Types } from "mongoose";
import { AccountModel, type AccountDoc } from "../models/Account.js";
import { UserModel } from "../models/User.js";
import { AppError } from "../lib/errors.js";
import type { CreateAccountInput, UpdateAccountInput } from "../validators/account.js";
import { ensureDefaultAccount } from "./user.service.js";
import { notifyTradesChanged } from "./events.js";

export async function listAccounts(userId: Types.ObjectId) {
  await resolveAccount(userId); // every user always has a default account (ADR-8)
  return AccountModel.find({ userId, archived: false }).sort({ isDefault: -1, createdAt: 1 });
}

export async function createAccount(userId: Types.ObjectId, input: CreateAccountInput) {
  return AccountModel.create({ ...input, userId, isDefault: false });
}

export async function getOwnedAccount(userId: Types.ObjectId, id: string | Types.ObjectId) {
  const account = await AccountModel.findOne({ _id: id, userId, archived: false });
  if (!account) throw AppError.notFound("Account");
  return account;
}

/** Account to use when a request doesn't name one: the user's default (created if missing). */
export async function resolveAccount(
  userId: Types.ObjectId,
  accountId?: string,
): Promise<AccountDoc> {
  if (accountId) return getOwnedAccount(userId, accountId);
  const user = await UserModel.findById(userId);
  if (!user) throw AppError.notFound("User");
  return ensureDefaultAccount(user);
}

export async function updateAccount(userId: Types.ObjectId, id: string, input: UpdateAccountInput) {
  const account = await getOwnedAccount(userId, id);
  const { rules, ...rest } = input;
  account.set(rest);
  if (rules) account.set("rules", { ...account.toObject().rules, ...rules });
  await account.save();
  await notifyTradesChanged(userId); // balance / rules feed analytics
  return account;
}

/** Archive, never hard-delete: trades keep their account reference. */
export async function archiveAccount(userId: Types.ObjectId, id: string) {
  const account = await getOwnedAccount(userId, id);
  if (account.isDefault) {
    throw new AppError(409, "DEFAULT_ACCOUNT", "The default account can't be archived");
  }
  account.archived = true;
  await account.save();
}
