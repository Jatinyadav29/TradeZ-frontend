import { Schema, model } from "mongoose";

/** Last good copy of market data (quotes, candles, calendar) by key. Not user data. */
const marketSnapshotSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    data: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, minimize: false },
);

export const MarketSnapshotModel = model("MarketSnapshot", marketSnapshotSchema);
