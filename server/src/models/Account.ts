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

export type Account = InferSchemaType<typeof accountSchema>;
export type AccountDoc = HydratedDocument<Account>;
export const AccountModel = model("Account", accountSchema);
