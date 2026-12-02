import { Schema, model, type InferSchemaType, type HydratedDocument } from "mongoose";
import { deriveTradeFields } from "../lib/derive.js";

export const SIDES = ["long", "short"] as const;
export const ASSET_CLASSES = ["forex", "crypto", "stock", "index", "commodity"] as const;
export const SESSIONS = ["Asia", "London", "Overlap", "New York"] as const;
export const TRADE_SOURCES = ["manual", "csv", "paper"] as const;

const tradeSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
    symbol: { type: String, required: true, trim: true, uppercase: true, maxlength: 20 },
    assetClass: { type: String, enum: ASSET_CLASSES, required: true },
    side: { type: String, enum: SIDES, required: true },
    entryPrice: { type: Number, required: true, min: 0 },
    exitPrice: { type: Number, required: true, min: 0 },
    qty: { type: Number, required: true, min: 0 },
    stopLoss: { type: Number, min: 0, default: null },
    takeProfit: { type: Number, min: 0, default: null },
    fees: { type: Number, default: 0, min: 0 },
    // Derived — set in pre("validate"), never from the client (ADR-4)
    pnl: { type: Number, required: true },
    rMultiple: { type: Number, default: null },
    session: { type: String, enum: SESSIONS, required: true },
    openedAt: { type: Date, required: true },
    closedAt: { type: Date, required: true },
    setup: { type: String, trim: true, maxlength: 60 },
    tags: { type: [String], default: [] },
    notes: { type: String, maxlength: 2000 },
    source: { type: String, enum: TRADE_SOURCES, default: "manual" },
    importBatchId: { type: Schema.Types.ObjectId, ref: "ImportBatch" },
  },
  { timestamps: true },
);

tradeSchema.index({ userId: 1, closedAt: -1 });
tradeSchema.index({ userId: 1, symbol: 1 });
tradeSchema.index({ accountId: 1, closedAt: -1 });

tradeSchema.pre("validate", function () {
  if (
    this.entryPrice == null ||
    this.exitPrice == null ||
    this.qty == null ||
    !this.side ||
    !this.openedAt
  ) {
    return; // required-field validation will report what's missing
  }
  const d = deriveTradeFields({
    side: this.side,
    entryPrice: this.entryPrice,
    exitPrice: this.exitPrice,
    qty: this.qty,
    fees: this.fees ?? 0,
    stopLoss: this.stopLoss,
    openedAt: this.openedAt,
  });
  this.pnl = d.pnl;
  this.rMultiple = d.rMultiple;
  this.session = d.session;
  if (this.closedAt && this.closedAt < this.openedAt) {
    this.invalidate("closedAt", "closedAt must be after openedAt");
  }
});

export type Trade = InferSchemaType<typeof tradeSchema>;
export type TradeDoc = HydratedDocument<Trade>;
export const TradeModel = model("Trade", tradeSchema);
