import { Schema, model, type InferSchemaType } from "mongoose";

const PREVIEW_TTL_MS = 24 * 60 * 60 * 1000;

const importBatchSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
    format: { type: String, enum: ["mt5", "generic"], required: true },
    status: { type: String, enum: ["preview", "committed"], default: "preview" },
    rows: { type: [Schema.Types.Mixed], default: [] },
    rowErrors: { type: [{ row: Number, message: String }], default: [] },
    committedCount: { type: Number, default: 0 },
    // Previews expire after 24h; committed batches drop expiresAt and are kept.
    expiresAt: { type: Date, default: () => new Date(Date.now() + PREVIEW_TTL_MS) },
  },
  { timestamps: true },
);

importBatchSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type ImportBatch = InferSchemaType<typeof importBatchSchema>;
export const ImportBatchModel = model("ImportBatch", importBatchSchema);
