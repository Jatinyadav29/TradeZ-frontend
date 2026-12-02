import { Schema, model, type InferSchemaType, type HydratedDocument } from "mongoose";

const userSchema = new Schema(
  {
    clerkId: { type: String, unique: true, sparse: true },
    email: { type: String, trim: true, lowercase: true },
    name: { type: String, trim: true },
    isDemo: { type: Boolean, default: false, index: true },
    settings: {
      timezone: { type: String, default: "Asia/Kolkata" },
      baseCurrency: { type: String, default: "USD" },
      startingBalance: { type: Number, default: 100_000, min: 0 },
    },
  },
  { timestamps: true },
);

export type User = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<User>;
export const UserModel = model("User", userSchema);
