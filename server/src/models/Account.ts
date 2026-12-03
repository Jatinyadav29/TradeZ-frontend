import { Schema, model, type InferSchemaType, type HydratedDocument } from "mongoose";

export const ACCOUNT_TYPES = ["personal", "prop", "paper"] as const;

const accountSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    type: { type: String, enum: ACCOUNT_TYPES, default: "personal" },
    startingBalance: { type: Number, required: true, min: 0 },
    rules: {
      dailyLossLimit: { type: Number, min: 0 },
      maxOverallLoss: { type: Number, min: 0 },
      profitTarget: { type: Number, min: 0 },
    },
    phase: { type: String, trim: true },
    isDefault: { type: Boolean, default: false },
    archived: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// At most one default account per user (ADR-24). Concurrent first requests race to create it;
// this index makes the loser's upsert fail with E11000 instead of inserting a duplicate.
accountSchema.index(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: { isDefault: true },
    name: "userId_default_unique",
  },
);

/** Sort that picks the same "default" account every time (oldest first). */
export const DEFAULT_ACCOUNT_SORT = { createdAt: 1, _id: 1 } as const;

export type Account = InferSchemaType<typeof accountSchema>;
export type AccountDoc = HydratedDocument<Account>;
export const AccountModel = model("Account", accountSchema);
