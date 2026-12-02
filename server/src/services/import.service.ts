import { Types } from "mongoose";
import { ImportBatchModel } from "../models/ImportBatch.js";
import { TradeModel } from "../models/Trade.js";
import { AppError } from "../lib/errors.js";
import { parseTradeCsv, type ImportFormat, type ImportRow } from "../lib/csv-import.js";
import { resolveAccount } from "./account.service.js";
import { notifyTradesChanged } from "./events.js";

const PREVIEW_SAMPLE = 20;

export async function previewImport(
  userId: Types.ObjectId,
  input: {
    csv: string;
    accountId?: string;
    format?: ImportFormat;
    mapping?: Record<string, string>;
  },
) {
  const account = await resolveAccount(userId, input.accountId);
  const parsed = parseTradeCsv(input.csv, { format: input.format, mapping: input.mapping });
  const batch = await ImportBatchModel.create({
    userId,
    accountId: account._id,
    format: parsed.format,
    rows: parsed.rows,
    rowErrors: parsed.rowErrors,
  });
  return {
    batchId: batch._id,
    accountId: account._id,
    format: parsed.format,
    validCount: parsed.rows.length,
    errorCount: parsed.rowErrors.length,
    warningCount: parsed.rows.filter((r) => r.warning).length,
    sample: parsed.rows.slice(0, PREVIEW_SAMPLE),
    errors: parsed.rowErrors.slice(0, 100),
    expiresAt: batch.expiresAt,
  };
}

export async function commitImport(userId: Types.ObjectId, batchId: string) {
  const batch = await ImportBatchModel.findOne({ _id: batchId, userId });
  if (!batch) throw AppError.notFound("Import batch");
  if (batch.status === "committed") {
    throw new AppError(409, "ALREADY_COMMITTED", "This import was already committed");
  }
  const rows = batch.rows as ImportRow[];
  if (rows.length === 0) throw AppError.badRequest("Nothing to import: no valid rows");

  // Claim the batch first so a double-click can't import twice.
  const claimed = await ImportBatchModel.updateOne(
    { _id: batch._id, status: "preview" },
    { $set: { status: "committed" }, $unset: { expiresAt: 1 } },
  );
  if (claimed.modifiedCount === 0) {
    throw new AppError(409, "ALREADY_COMMITTED", "This import was already committed");
  }

  const docs = rows.map(({ brokerProfit: _b, warning: _w, ...row }) => ({
    ...row,
    userId,
    accountId: batch.accountId,
    source: "csv" as const,
    importBatchId: batch._id,
  }));
  const inserted = await TradeModel.insertMany(docs, { ordered: false });
  await ImportBatchModel.updateOne(
    { _id: batch._id },
    { $set: { committedCount: inserted.length, rows: [] } },
  );
  await notifyTradesChanged(userId);
  return { batchId: batch._id, imported: inserted.length };
}

/** Undo an import: deletes only the trades it created. */
export async function undoImport(userId: Types.ObjectId, batchId: string) {
  const batch = await ImportBatchModel.findOne({ _id: batchId, userId, status: "committed" });
  if (!batch) throw AppError.notFound("Import batch");
  const res = await TradeModel.deleteMany({ userId, importBatchId: batch._id });
  await ImportBatchModel.deleteOne({ _id: batch._id });
  await notifyTradesChanged(userId);
  return { deleted: res.deletedCount };
}
