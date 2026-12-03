import type { Types } from "mongoose";
import { AccountModel, DEFAULT_ACCOUNT_SORT } from "../../models/Account.js";
import { TradeModel } from "../../models/Trade.js";
import { ImportBatchModel } from "../../models/ImportBatch.js";
import { bumpAnalyticsVersion } from "../analytics.service.js";

export interface DedupeUserResult {
  userId: string;
  keptAccountId: string;
  removedAccountIds: string[];
  tradesMoved: number;
  importBatchesMoved: number;
  /** Duplicates whose name/balance/rules differ from the kept account (worth a manual look). */
  differingAccountIds: string[];
}

export interface DedupeResult {
  dryRun: boolean;
  usersAffected: number;
  accountsRemoved: number;
  tradesMoved: number;
  importBatchesMoved: number;
  users: DedupeUserResult[];
}

const settingsOf = (a: {
  name: string;
  startingBalance: number;
  type?: string | null;
  rules?: unknown;
}) => JSON.stringify([a.name, a.startingBalance, a.type, a.rules ?? {}]);

/**
 * For every user with more than one `isDefault` account (ADR-24): keep the oldest, move every
 * trade and import batch from the duplicates to it, delete the duplicates.
 * Idempotent (a second run finds nothing). `dryRun` only counts — no writes.
 */
export async function dedupeDefaultAccounts(opts: { dryRun: boolean }): Promise<DedupeResult> {
  const groups = await AccountModel.aggregate<{ _id: Types.ObjectId; count: number }>([
    { $match: { isDefault: true } },
    { $group: { _id: "$userId", count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $sort: { _id: 1 } },
  ]);

  const users: DedupeUserResult[] = [];
  for (const { _id: userId } of groups) {
    const accounts = await AccountModel.find({ userId, isDefault: true })
      .sort(DEFAULT_ACCOUNT_SORT)
      .lean();
    const [kept, ...dups] = accounts;
    if (!kept || dups.length === 0) continue;
    const dupIds = dups.map((a) => a._id);
    const onDups = { userId, accountId: { $in: dupIds } };

    let tradesMoved: number;
    let importBatchesMoved: number;
    if (opts.dryRun) {
      tradesMoved = await TradeModel.countDocuments(onDups);
      importBatchesMoved = await ImportBatchModel.countDocuments(onDups);
    } else {
      const move = { $set: { accountId: kept._id } };
      tradesMoved = (await TradeModel.updateMany(onDups, move)).modifiedCount;
      importBatchesMoved = (await ImportBatchModel.updateMany(onDups, move)).modifiedCount;
      await AccountModel.deleteMany({ _id: { $in: dupIds }, userId, isDefault: true });
      // Catch anything written to a duplicate between the move and the delete.
      tradesMoved += (await TradeModel.updateMany(onDups, move)).modifiedCount;
      importBatchesMoved += (await ImportBatchModel.updateMany(onDups, move)).modifiedCount;
      await bumpAnalyticsVersion(userId);
    }

    users.push({
      userId: String(userId),
      keptAccountId: String(kept._id),
      removedAccountIds: dupIds.map(String),
      tradesMoved,
      importBatchesMoved,
      differingAccountIds: dups
        .filter((d) => settingsOf(d) !== settingsOf(kept))
        .map((d) => String(d._id)),
    });
  }

  return {
    dryRun: opts.dryRun,
    usersAffected: users.length,
    accountsRemoved: users.reduce((n, u) => n + u.removedAccountIds.length, 0),
    tradesMoved: users.reduce((n, u) => n + u.tradesMoved, 0),
    importBatchesMoved: users.reduce((n, u) => n + u.importBatchesMoved, 0),
    users,
  };
}

export function formatDedupeSummary(r: DedupeResult): string {
  const verb = r.dryRun ? "would" : "did";
  const lines = [
    `${r.dryRun ? "[dry run] " : ""}Users with duplicate default accounts: ${r.usersAffected}`,
  ];
  for (const u of r.users) {
    lines.push(
      `  user ${u.userId}: keep ${u.keptAccountId}, ${verb} remove ${u.removedAccountIds.length} ` +
        `[${u.removedAccountIds.join(", ")}], ${verb} move ${u.tradesMoved} trades + ` +
        `${u.importBatchesMoved} import batches`,
    );
    if (u.differingAccountIds.length) {
      lines.push(
        `    note: settings differ from the kept account on ${u.differingAccountIds.join(", ")}`,
      );
    }
  }
  lines.push(
    `Total: ${verb} remove ${r.accountsRemoved} accounts, move ${r.tradesMoved} trades and ` +
      `${r.importBatchesMoved} import batches.`,
  );
  return lines.join("\n");
}
