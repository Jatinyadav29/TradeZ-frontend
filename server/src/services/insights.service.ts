import type { Types } from "mongoose";
import * as analytics from "./analytics.service.js";
import {
  MIN_TRADES_FOR_INSIGHTS,
  buildInsightStats,
  statsHash,
  type GroupStats,
  type InsightStats,
} from "../insights/stats.js";
import { ruleInsights } from "../insights/rules.js";
import { validateInsights, type InsightItem, type InsightProblem } from "../insights/insight.js";
import { PROMPT_VERSION, type InsightGenerator } from "../insights/llm.js";
import { InsightModel, type Insight, type StoredFallbackReason } from "../models/Insight.js";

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

export type InsightReason = "few_trades" | "no_key" | "daily_limit" | StoredFallbackReason;

/** What the card shows: model-written items, or rule-based ones and why. */
type Outcome =
  | { source: "ai"; items: InsightItem[]; model: string; promptVersion: string }
  | { source: "rules"; items: InsightItem[]; reason: InsightReason };

export interface InsightsResult {
  accountId: string;
  items: InsightItem[];
  source: Outcome["source"];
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

const rules = (c: CollectedStats, reason: InsightReason): Outcome => ({
  source: "rules",
  items: ruleInsights(c.stats),
  reason,
});

/** The one place an outcome becomes the response body. */
function present(
  c: CollectedStats,
  o: Outcome,
  generatedAt: Date,
  cached: boolean,
): InsightsResult {
  return {
    accountId: c.accountId,
    tradeCount: c.tradeCount,
    items: o.items,
    source: o.source,
    reason: o.source === "rules" ? o.reason : null,
    model: o.source === "ai" ? o.model : null,
    promptVersion: o.source === "ai" ? o.promptVersion : null,
    generatedAt: generatedAt.toISOString(),
    cached,
  };
}

function toOutcome(doc: Insight): Outcome {
  const items = doc.items as InsightItem[];
  return doc.source === "ai"
    ? { source: "ai", items, model: doc.model, promptVersion: doc.promptVersion }
    : { source: "rules", items, reason: doc.reason ?? "llm_error" };
}

/** Parallel dashboard requests for the same stats share one resolution (and so one generation). */
const inflight = new Map<string, Promise<InsightsResult>>();
function singleFlight(key: string, job: () => Promise<InsightsResult>) {
  const running = inflight.get(key);
  if (running) return running;
  const p = job().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export async function getInsights(
  userId: Types.ObjectId,
  accountId: string | undefined,
  deps: InsightsDeps,
): Promise<InsightsResult> {
  const now = (deps.now ?? (() => new Date()))();
  const c = await collectInsightStats(userId, accountId);
  if (c.tradeCount < MIN_TRADES_FOR_INSIGHTS) return present(c, rules(c, "few_trades"), now, false);
  return singleFlight(`${String(userId)}:${c.accountId}:${c.hash}`, () =>
    resolve(userId, c, deps, now),
  );
}

async function resolve(
  userId: Types.ObjectId,
  c: CollectedStats,
  deps: InsightsDeps,
  now: Date,
): Promise<InsightsResult> {
  const stored = await findReusable(userId, c, deps, now);
  if (stored) return present(c, toOutcome(stored), stored.generatedAt, true);
  if (!deps.generator) return present(c, rules(c, "no_key"), now, false);
  if ((await generationsToday(userId, now)) >= deps.dailyLimit) {
    return present(c, rules(c, "daily_limit"), now, false);
  }
  return present(c, await generate(userId, c, deps.generator, now), now, false);
}

/** Latest generation for this stats hash: an AI one always; a failed (rules) one only inside the retry window. */
async function findReusable(
  userId: Types.ObjectId,
  c: CollectedStats,
  deps: InsightsDeps,
  now: Date,
): Promise<Insight | null> {
  const doc = await InsightModel.findOne({ userId, accountId: c.accountId, statsHash: c.hash })
    .sort({ generatedAt: -1 })
    .lean<Insight>();
  if (!doc) return null;
  const retryDue = now.getTime() - doc.generatedAt.getTime() >= RETRY_AFTER_FAILURE_MS;
  return doc.source === "ai" || (deps.generator && !retryDue) ? doc : null;
}

function generationsToday(userId: Types.ObjectId, now: Date) {
  return InsightModel.countDocuments({
    userId,
    llmCalls: { $gt: 0 },
    generatedAt: { $gt: new Date(now.getTime() - DAY_MS) },
  });
}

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

interface Conversation {
  result: { ok: true; items: InsightItem[] } | { ok: false; reason: StoredFallbackReason };
  model: string;
  llmCalls: number;
  usage: { inputTokens: number; outputTokens: number; costUsd: number };
}

/** Up to two model calls: the second gets the first one's problems as feedback. Never throws. */
async function converse(c: CollectedStats, generator: InsightGenerator): Promise<Conversation> {
  const conv: Conversation = {
    result: { ok: false, reason: "invalid_output" },
    model: generator.model,
    llmCalls: 0,
    usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
  };
  let feedback: string | undefined;
  try {
    while (conv.llmCalls < 2) {
      conv.llmCalls++;
      const out = await generator.generate(c.stats, feedback);
      conv.model = out.model;
      conv.usage.inputTokens += out.usage.inputTokens;
      conv.usage.outputTokens += out.usage.outputTokens;
      conv.usage.costUsd += out.usage.costUsd;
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
      if (checked.problems.length === 0) {
        conv.result = { ok: true, items: checked.items };
        break;
      }
      feedback = describeProblems(checked.problems);
    }
  } catch (err) {
    conv.result = { ok: false, reason: "llm_error" };
    console.error(`insights: LLM call failed (${(err as Error).name}): ${(err as Error).message}`);
  }
  return conv;
}

/** Asks the model, stores the generation (AI or rules fallback) and returns its outcome. */
async function generate(
  userId: Types.ObjectId,
  c: CollectedStats,
  generator: InsightGenerator,
  now: Date,
): Promise<Outcome> {
  const started = Date.now();
  const { result, model, llmCalls, usage } = await converse(c, generator);
  const latencyMs = Date.now() - started;
  const reason = result.ok ? undefined : result.reason;
  const outcome: Outcome = result.ok
    ? { source: "ai", items: result.items, model, promptVersion: PROMPT_VERSION }
    : rules(c, result.reason);
  console.log(
    `insights: ${outcome.source}${reason ? ` (${reason})` : ""} model=${model} calls=${llmCalls} ` +
      `in=${usage.inputTokens} out=${usage.outputTokens} cost=$${usage.costUsd.toFixed(4)} ${latencyMs}ms`,
  );
  await InsightModel.create({
    userId,
    accountId: c.accountId,
    statsHash: c.hash,
    tradeCount: c.tradeCount,
    items: outcome.items,
    source: outcome.source,
    reason,
    llmCalls,
    model,
    promptVersion: PROMPT_VERSION,
    usage,
    latencyMs,
    generatedAt: now,
  });
  return outcome;
}
