import { Schema, model, type InferSchemaType } from "mongoose";

/** One generation of the AI Insight card for one account and one stats hash (ADR-31). */
const insightSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
    statsHash: { type: String, required: true },
    tradeCount: { type: Number, required: true },
    items: [
      {
        _id: false,
        title: { type: String, required: true },
        body: { type: String, required: true },
        severity: { type: String, enum: ["info", "warning", "good"], required: true },
        metric: { type: String, required: true },
      },
    ],
    source: { type: String, enum: ["ai", "rules"], required: true },
    /** Why rules were used: llm_error | invalid_output (stored), no_key | daily_limit (not stored). */
    reason: { type: String },
    /** LLM calls this generation made (0–2); the daily cap counts generations with ≥ 1. */
    llmCalls: { type: Number, default: 0 },
    model: { type: String },
    promptVersion: { type: String },
    usage: {
      inputTokens: { type: Number },
      outputTokens: { type: Number },
      costUsd: { type: Number },
    },
    latencyMs: { type: Number },
    generatedAt: { type: Date, required: true },
  },
  { minimize: false },
);

insightSchema.index({ userId: 1, accountId: 1, generatedAt: -1 });
insightSchema.index({ userId: 1, accountId: 1, statsHash: 1, generatedAt: -1 });

export type Insight = InferSchemaType<typeof insightSchema>;
export const InsightModel = model("Insight", insightSchema);
