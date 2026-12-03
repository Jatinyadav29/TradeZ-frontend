import { Schema, model, type InferSchemaType } from "mongoose";
import { SEVERITIES } from "../insights/insight.js";

export const INSIGHT_SOURCES = ["ai", "rules"] as const;
/** Why a stored generation fell back to rules. (no_key / daily_limit / few_trades are never stored.) */
export const STORED_FALLBACK_REASONS = ["llm_error", "invalid_output"] as const;
export type StoredFallbackReason = (typeof STORED_FALLBACK_REASONS)[number];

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
        severity: { type: String, enum: SEVERITIES, required: true },
        metric: { type: String, required: true },
      },
    ],
    source: { type: String, enum: INSIGHT_SOURCES, required: true },
    /** Set when source is "rules": the model was tried and failed. */
    reason: { type: String, enum: STORED_FALLBACK_REASONS },
    /** LLM calls this generation made (0–2); the daily cap counts generations with ≥ 1. */
    llmCalls: { type: Number, default: 0 },
    /** The model that was called, also on a failed (rules) generation. */
    model: { type: String, required: true },
    promptVersion: { type: String, required: true },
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
