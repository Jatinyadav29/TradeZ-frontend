import { beforeEach, describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { AccountModel } from "../../src/models/Account.js";
import { TradeModel } from "../../src/models/Trade.js";
import { ImportBatchModel } from "../../src/models/ImportBatch.js";
import { UserModel } from "../../src/models/User.js";
import { syncIndexesSafely } from "../../src/lib/db.js";
import { dedupeDefaultAccounts } from "../../src/services/migrations/dedupe-default-accounts.js";

const UNIQUE = "userId_default_unique";
const hasUniqueIndex = async () =>
  (await AccountModel.collection.indexes()).some((i) => i.name === UNIQUE);

function trade(userId: Types.ObjectId, accountId: Types.ObjectId, i: number) {
  return {
    userId,
    accountId,
    symbol: "EURUSD",
    assetClass: "forex" as const,
    side: "long" as const,
    entryPrice: 1.1,
    exitPrice: 1.1 + i / 1000,
    qty: 1000,
    openedAt: new Date(Date.UTC(2026, 10, 2, 8, i)),
    closedAt: new Date(Date.UTC(2026, 10, 2, 9, i)),
  };
}

/** Production state before the fix: 3 default accounts for one user, trades on each. */
async function seedDuplicates() {
  const user = await UserModel.create({ clerkId: "dup_user", isDemo: false });
  const base = Date.UTC(2026, 11, 3, 4, 0, 0);
  const accounts = [];
  for (let i = 0; i < 3; i++) {
    accounts.push(
      await AccountModel.create({
        userId: user._id,
        name: "Main account",
        startingBalance: 100_000,
        isDefault: true,
        createdAt: new Date(base + i * 3), // created within 9 ms, like prod
      }),
    );
  }
  const extra = await AccountModel.create({
    userId: user._id,
    name: "Prop",
    startingBalance: 50_000,
    isDefault: false,
  });
  for (const [n, a] of accounts.entries()) {
    await TradeModel.create([0, 1].map((i) => trade(user._id, a._id, n * 10 + i)));
  }
  await TradeModel.create(trade(user._id, extra._id, 99));
  await ImportBatchModel.create({ userId: user._id, accountId: accounts[2]!._id, format: "mt5" });

  // A healthy user that must be left alone.
  const other = await UserModel.create({ clerkId: "ok_user", isDemo: false });
  const otherAcct = await AccountModel.create({
    userId: other._id,
    name: "Main account",
    startingBalance: 100_000,
    isDefault: true,
  });
  await TradeModel.create(trade(other._id, otherAcct._id, 1));

  return { user, accounts, extra, other, otherAcct };
}

describe("dedupe-default-accounts migration (ADR-24)", () => {
  beforeEach(async () => {
    // Recreate the pre-fix state: no unique index yet.
    if (await hasUniqueIndex()) await AccountModel.collection.dropIndex(UNIQUE);
  });

  it("index sync fails softly while duplicates exist (API still starts)", async () => {
    await seedDuplicates();
    expect(await syncIndexesSafely()).toContain("Account");
    expect(await hasUniqueIndex()).toBe(false);
  });

  it("--dry-run reports the plan and writes nothing", async () => {
    const { user, accounts } = await seedDuplicates();
    const r = await dedupeDefaultAccounts({ dryRun: true });
    expect(r).toMatchObject({ dryRun: true, usersAffected: 1, accountsRemoved: 2 });
    expect(r.tradesMoved).toBe(4);
    expect(r.importBatchesMoved).toBe(1);
    expect(r.users[0]!.keptAccountId).toBe(String(accounts[0]!._id));
    expect(await AccountModel.countDocuments({ userId: user._id, isDefault: true })).toBe(3);
    expect(await TradeModel.countDocuments({ accountId: accounts[0]!._id })).toBe(2);
  });

  it("keeps the oldest, moves every trade + import batch, deletes duplicates, is re-runnable", async () => {
    const { user, accounts, extra, otherAcct } = await seedDuplicates();
    const kept = accounts[0]!._id;

    const r = await dedupeDefaultAccounts({ dryRun: false });
    expect(r).toMatchObject({ usersAffected: 1, accountsRemoved: 2, tradesMoved: 4 });
    expect(r.importBatchesMoved).toBe(1);

    const defaults = await AccountModel.find({ userId: user._id, isDefault: true });
    expect(defaults.map((a) => String(a._id))).toEqual([String(kept)]);
    expect(await TradeModel.countDocuments({ userId: user._id, accountId: kept })).toBe(6);
    expect(await TradeModel.countDocuments({ accountId: extra._id })).toBe(1); // untouched
    expect(await ImportBatchModel.countDocuments({ accountId: kept })).toBe(1);
    const dupIds = accounts.slice(1).map((a) => a._id);
    expect(await TradeModel.countDocuments({ accountId: { $in: dupIds } })).toBe(0);
    expect(await TradeModel.countDocuments({ accountId: otherAcct._id })).toBe(1);

    // Step 2: the unique index builds once duplicates are gone.
    expect(await syncIndexesSafely()).toEqual([]);
    expect(await hasUniqueIndex()).toBe(true);

    // Second run: nothing to do.
    const again = await dedupeDefaultAccounts({ dryRun: false });
    expect(again).toMatchObject({ usersAffected: 0, accountsRemoved: 0, tradesMoved: 0 });
    expect(await TradeModel.countDocuments({ userId: user._id })).toBe(7);
  });
});
