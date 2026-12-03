import type { Types } from "mongoose";
import { UserModel, type UserDoc } from "../models/User.js";
import { AccountModel, DEFAULT_ACCOUNT_SORT, type AccountDoc } from "../models/Account.js";
import { AppError } from "../lib/errors.js";
import { isDuplicateKeyError } from "../lib/mongo-errors.js";

export interface ClerkIdentity {
  clerkId: string;
  email?: string;
  name?: string;
}

/**
 * Find-or-create the user for a verified Clerk identity. Atomic: `clerkId` is unique, so when
 * concurrent first requests race, the loser gets E11000 and re-reads the winner's document.
 */
export async function upsertClerkUser(identity: ClerkIdentity): Promise<UserDoc> {
  const filter = { clerkId: identity.clerkId };
  const set = {
    ...(identity.email ? { email: identity.email } : {}),
    ...(identity.name ? { name: identity.name } : {}),
  };
  const update = {
    $setOnInsert: { clerkId: identity.clerkId, isDemo: false },
    ...(Object.keys(set).length ? { $set: set } : {}),
  };
  try {
    return await UserModel.findOneAndUpdate(filter, update, {
      upsert: true,
      returnDocument: "after",
      setDefaultsOnInsert: true,
    });
  } catch (err) {
    if (!isDuplicateKeyError(err)) throw err;
    // The document exists now; apply the update without inserting.
    const user = await UserModel.findOneAndUpdate(filter, update, { returnDocument: "after" });
    if (!user) throw err;
    return user;
  }
}

/** The user's default account, or null. Sorted so it's always the same one (ADR-24). */
export function findDefaultAccount(userId: Types.ObjectId) {
  return AccountModel.findOne({ userId, isDefault: true }).sort(DEFAULT_ACCOUNT_SORT);
}

/**
 * Every user gets one default account (ADR-8). Atomic and idempotent: an upsert guarded by the
 * partial unique index `{ userId } where isDefault` (ADR-24). A concurrent upsert that loses the
 * race fails with E11000; we then read the winner's account.
 */
export async function ensureDefaultAccount(user: UserDoc): Promise<AccountDoc> {
  const existing = await findDefaultAccount(user._id);
  if (existing) return existing;
  try {
    return await AccountModel.findOneAndUpdate(
      { userId: user._id, isDefault: true },
      {
        $setOnInsert: {
          userId: user._id,
          name: "Main account",
          type: "personal",
          startingBalance: user.settings?.startingBalance ?? 100_000,
          isDefault: true,
          archived: false,
        },
      },
      {
        upsert: true,
        returnDocument: "after",
        setDefaultsOnInsert: true,
        sort: DEFAULT_ACCOUNT_SORT,
      },
    );
  } catch (err) {
    if (!isDuplicateKeyError(err)) throw err;
    const winner = await findDefaultAccount(user._id);
    if (!winner) throw new AppError(500, "DEFAULT_ACCOUNT", "Could not create the default account");
    return winner;
  }
}

export async function getMe(userId: Types.ObjectId) {
  const user = await UserModel.findById(userId);
  if (!user) return null;
  await ensureDefaultAccount(user);
  const accounts = await AccountModel.find({ userId, archived: false }).sort({ createdAt: 1 });
  return { user, accounts };
}
