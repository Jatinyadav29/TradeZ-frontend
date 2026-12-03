import type { Types } from "mongoose";
import { UserModel, type UserDoc } from "../models/User.js";
import { AccountModel, type AccountDoc } from "../models/Account.js";

export interface ClerkIdentity {
  clerkId: string;
  email?: string;
  name?: string;
}

/** Find-or-create the user for a verified Clerk identity. */
export async function upsertClerkUser(identity: ClerkIdentity): Promise<UserDoc> {
  const user = await UserModel.findOneAndUpdate(
    { clerkId: identity.clerkId },
    {
      $setOnInsert: { clerkId: identity.clerkId, isDemo: false },
      ...(identity.email || identity.name
        ? {
            $set: {
              ...(identity.email ? { email: identity.email } : {}),
              ...(identity.name ? { name: identity.name } : {}),
            },
          }
        : {}),
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
  return user;
}

/** Every user gets one default account (ADR-8). Idempotent. */
export async function ensureDefaultAccount(user: UserDoc): Promise<AccountDoc> {
  const existing = await AccountModel.findOne({ userId: user._id, isDefault: true });
  if (existing) return existing;
  return AccountModel.create({
    userId: user._id,
    name: "Main account",
    type: "personal",
    startingBalance: user.settings?.startingBalance ?? 100_000,
    isDefault: true,
  });
}

export async function getMe(userId: Types.ObjectId) {
  const user = await UserModel.findById(userId);
  if (!user) return null;
  await ensureDefaultAccount(user);
  const accounts = await AccountModel.find({ userId, archived: false }).sort({ createdAt: 1 });
  return { user, accounts };
}
