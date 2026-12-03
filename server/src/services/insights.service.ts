import type { Types } from "mongoose";
import * as analytics from "./analytics.service.js";
import {
  MIN_TRADES_FOR_INSIGHTS,
  buildInsightStats,
  statsHash,
  type GroupStats,
  type InsightStats,
} from "../insights/stats.js";
import { notEnoughData, ruleInsights } from "../insights/rules.js";
import { validateInsights, type InsightItem, type InsightProblem } from "../insights/insight.js";
import { PROMPT_VERSION, type InsightGenerator } from "../insights/llm.js";
import { InsightModel } from "../models/Insight.js";

export interface CollectedStats {
  accountId: string;
  stats: InsightStats;
  hash: string;
  tradeCount: number;
}

/** Stats payload for one account, built from the (cached) analytics results. */
export async function collectInsightStats(
  userId: Types.ObjectId,
  accountId?: string,
): Promise<CollectedStats> {
  const [summary, assets, sessions, behaviour] = await Promise.all([
    analytics.summary(userId, accountId),
    analytics.byAsset(userId, accountId),
    analytics.bySession(userId, accountId),
    analytics.behaviour(userId, accountId),
  ]);
  const { cached: _c, ...behaviourStats } = behaviour;
  const raw = summary as unknown as Record<string, unknown>;
  const num = (k: string) => (typeof raw[k] === "number" ? (raw[k] as number) : 0);
  const opt = (k: string) => (typeof raw[k] === "number" ? (raw[k] as number) : null);
  const stats = buildInsightStats({
    summary: {
      trades: num("trades"),
      netPnl: num("netPnl"),
      winRate: num("winRate"),
      profitFactor: opt("profitFactor"),
      expectancy: num("expectancy"),
      avgWin: num("avgWin"),
      avgLoss: num("avgLoss"),
      avgR: opt("avgR"),
      bestTrade: opt("bestTrade"),
      worstTrade: opt("worstTrade"),
      tradingDays: num("tradingDays"),
      roi: summary.roi,
    },
    assets: assets.items as { symbol: string; trades: number; netPnl: number; winRate: number }[],
    sessions: sessions.sessions as (GroupStats & { session: string })[],
    weekdays: sessions.weekdays as (GroupStats & { weekday: number })[],
    behaviour: behaviourStats,
  });
  return {
    accountId: summary.accountId,
    stats,
    hash: statsHash(stats),
    tradeCount: stats.summary.trades,
  };
}

export interface InsightsDeps {
  /** null = no ANTHROPIC_API_KEY → rule-based insights only (ADR-30). */
  generator: InsightGenerator | null;
  /** LLM generations per user per rolling 24 h. */
  dailyLimit: number;
  now?: () => Date;
}

export type InsightReason =
  "few_trades" | "no_key" | "daily_limit" | "llm_error" | "invalid_output";

export interface InsightsResult {
  accountId: string;
  items: InsightItem[];
  source: "ai" | "rules";
  reason: InsightReason | null;
  tradeCount: number;
  generatedAt: string;
  model: string | null;
  promptVersion: string | null;
  /** true = served from a stored generation for the same stats hash. */
  cached: boolean;
}

/** After an LLM failure, the stored rule-based result is reused this long before the model is tried again. */
export const RETRY_AFTER_FAILURE_MS = 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

const inflight = new Map<string, Promise<InsightsResult>>();

function describeProblems(problems: InsightProblem[]) {
  return problems
    .map((p) => {
      const at = p.index === null ? "" : `item ${p.index + 1}: `;
      if (p.kind === "unknown_metric")
        return `- ${at}metric "${p.metric}" is not a path in the JSON`;
      if (p.kind === "advice") return `- ${at}contains trading advice ("${p.text}")`;
      return `- ${at}${p.message}`;
    })
    .join("\n");
}

export async function getInsights(
  userId: Types.ObjectId,
  accountId: string | undefined,
  deps: InsightsDeps,
): Promise<InsightsResult> {
  const now = (deps.now ?? (() => new Date()))();
  const c = await collectInsightStats(userId, accountId);
  const base = { accountId: c.accountId, tradeCount: c.tradeCount };
  const rules = (reason: InsightReason, items = ruleInsights(c.stats)): InsightsResult => ({
    ...base,
    items,
    source: "rules",
    reason,
    generatedAt: now.toISOString(),
    model: null,
    promptVersion: null,
    cached: false,
  });

  if (c.tradeCount < MIN_TRADES_FOR_INSIGHTS) return rules("few_trades", notEnoughData(c.stats));

  const reusable = async () => {
    const stored = await InsightModel.findOne({
      userId,
      accountId: c.accountId,
      statsHash: c.hash,
    })
      .sort({ generatedAt: -1 })
      .lean();
    if (
      !stored ||
      (stored.source !== "ai" &&
        deps.generator &&
        now.getTime() - stored.generatedAt.getTime() >= RETRY_AFTER_FAILURE_MS)
    ) {
      return null;
    }
    return {
      ...base,
      items: stored.items as InsightItem[],
      source: stored.source,
      reason: (stored.reason as InsightReason | undefined) ?? null,
      generatedAt: stored.generatedAt.toISOString(),
      model: stored.model ?? null,
      promptVersion: stored.promptVersion ?? null,
      cached: true,
    } satisfies InsightsResult;
  };
  const stored = await reusable();
  if (stored) return stored;

  const generator = deps.generator;
  if (!generator) return rules("no_key");

  const used = await InsightModel.countDocuments({
    userId,
    llmCalls: { $gt: 0 },
    generatedAt: { $gt: new Date(now.getTime() - DAY_MS) },
  });
  if (used >= deps.dailyLimit) return rules("daily_limit");

  // Parallel dashboard requests for the same stats share one generation.
  const key = `${String(userId)}:${c.accountId}:${c.hash}`;
  const running = inflight.get(key);
  if (running) return running;
  // Re-check inside the job: a request that missed the stored doc may arrive just after another finished.
  const job = (async () => (await reusable()) ?? generate(userId, c, generator, now))().finally(
    () => inflight.delete(key),
  );
  inflight.set(key, job);
  return job;
}

async function generate(
  userId: Types.ObjectId,
  c: CollectedStats,
  generator: InsightGenerator,
  now: Date,
): Promise<InsightsResult> {
  const started = Date.now();
  const usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  let llmCalls = 0;
  let model = generator.model;
  let items: InsightItem[] | null = null;
  let reason: InsightReason | null = null;
  let feedback: string | undefined;

  try {
    for (let attempt = 0; attempt < 2 && !items; attempt++) {
      llmCalls++;
      const out = await generator.generate(c.stats, feedback);
      model = out.model;
      usage.inputTokens += out.usage.inputTokens;
      usage.outputTokens += out.usage.outputTokens;
      usage.costUsd += out.usage.costUsd;
      const checked =
        out.items === null
          ? {
              items: [],
              problems: [
                {
                  index: null,
                  kind: "shape" as const,
                  message: `no parseable output (stop_reason ${out.stopReason})`,
                },
              ],
            }
          : validateInsights(out.items, c.stats);
      if (checked.problems.length === 0) items = checked.items;
      else feedback = describeProblems(checked.problems);
    }
    if (!items) reason = "invalid_output";
  } catch (err) {
    reason = "llm_error";
    console.error(`insights: LLM call failed (${(err as Error).name}): ${(err as Error).message}`);
  }

  const latencyMs = Date.now() - started;
  const source = items ? "ai" : "rules";
  const finalItems = items ?? ruleInsights(c.stats);
  console.log(
    `insights: ${source}${reason ? ` (${reason})` : ""} model=${model} calls=${llmCalls} ` +
      `in=${usage.inputTokens} out=${usage.outputTokens} cost=$${usage.costUsd.toFixed(4)} ${latencyMs}ms`,
  );
  const doc = await InsightModel.create({
    userId,
    accountId: c.accountId,
    statsHash: c.hash,
    tradeCount: c.tradeCount,
    items: finalItems,
    source,
    reason: reason ?? undefined,
    llmCalls,
    model,
    promptVersion: PROMPT_VERSION,
    usage,
    latencyMs,
    generatedAt: now,
  });
  return {
    accountId: c.accountId,
    tradeCount: c.tradeCount,
    items: finalItems,
    source,
    reason,
    generatedAt: doc.generatedAt.toISOString(),
    model: source === "ai" ? model : null,
    promptVersion: source === "ai" ? PROMPT_VERSION : null,
    cached: false,
  };
}
