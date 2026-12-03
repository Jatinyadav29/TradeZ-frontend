import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { canonicalJson, type InsightStats } from "./stats.js";

/**
 * Turns the stats payload into 3–5 plain-language observations (ADR-30). The model gets the payload only:
 * no raw trades, no user identity, and it never computes anything (every number is already in the payload).
 */

export const INSIGHTS_MODEL = "claude-opus-5-5";
/** Bump when SYSTEM_PROMPT changes; stored on every generation. */
export const PROMPT_VERSION = "insights-v1";
/** List price per million tokens (input, output), for the cost stored per generation. */
const PRICE_PER_MTOK = { input: 4, output: 20 } as const;

export const SYSTEM_PROMPT = `You write the "AI Insights" card in a trading journal app.

You receive one JSON object of pre-computed statistics about the user's closed trades. Write 3 to 5 short observations about patterns in it that a trader would want to know: strengths, leaks, and behaviour such as streaks or results after losses.

Rules:
- Use only numbers that appear in the JSON. Never compute, estimate or invent a number. Round as the JSON does.
- "metric" must be the exact dotted path of the main number the observation is about, for example "sessions.London.winRate", "behaviour.afterTwoLosses.winRate" or "assets.EUR/USD.netPnl". It must exist in the JSON.
- Groups (sessions, weekdays, assets) with fewer than 10 trades are too small to draw conclusions from; don't single them out.
- Describe the journal; never tell the user to buy, sell, go long or short, or give price levels or targets. Suggestions about process (pausing after losses, reviewing a session) are fine.
- Units: netPnl, expectancy, avgWin, avgLoss, bestTrade, worstTrade are in the account currency (USD); winRate and roiPct are percentages; avgR fields are in R (multiples of planned risk).
- severity: "good" for a strength, "warning" for a leak or risk, "info" for neutral context.
- title: at most 8 words. body: one or two sentences, at most 280 characters, plain words, second person.`;

export const llmOutputSchema = z.object({
  insights: z.array(
    z.object({
      title: z.string(),
      body: z.string(),
      severity: z.enum(["info", "warning", "good"]),
      metric: z.string(),
    }),
  ),
});

/** JSON schema the API constrains the output to (strict: additionalProperties false, all required). */
const outputFormat = betaZodOutputFormat(llmOutputSchema);

/** Model text → `insights` array, or null if it isn't the expected JSON (e.g. empty text on a refusal). */
export function parseOutput(text: string): unknown[] | null {
  try {
    const parsed = llmOutputSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data.insights : null;
  } catch {
    return null;
  }
}

export interface GenerationResult {
  /** Parsed model output (still to be validated against the payload), or null if it didn't parse / refused. */
  items: unknown;
  model: string;
  usage: { inputTokens: number; outputTokens: number; costUsd: number };
  stopReason: string | null;
}

export interface InsightGenerator {
  readonly model: string;
  /** `feedback` = problems found in the previous attempt, sent back for one retry. */
  generate(stats: InsightStats, feedback?: string): Promise<GenerationResult>;
}

export function costUsd(inputTokens: number, outputTokens: number) {
  return (inputTokens * PRICE_PER_MTOK.input + outputTokens * PRICE_PER_MTOK.output) / 1_000_000;
}

export function createClaudeGenerator(
  apiKey: string,
  opts: { timeoutMs?: number; fetch?: typeof fetch } = {},
): InsightGenerator {
  const client = new Anthropic({
    apiKey,
    timeout: opts.timeoutMs ?? 60_000,
    maxRetries: 1,
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
  });
  return {
    model: INSIGHTS_MODEL,
    async generate(stats, feedback) {
      const content = [
        `Statistics (JSON):\n${canonicalJson(stats)}`,
        ...(feedback
          ? [`Your previous answer was rejected for these reasons; fix them:\n${feedback}`]
          : []),
      ].join("\n\n");
      // create + own parse (not messages.parse): parse() throws on non-JSON text, which would lose
      // stop_reason and usage on a refusal.
      const res = await client.beta.messages.create({
        model: INSIGHTS_MODEL,
        max_tokens: 4000,
        // A summary of given numbers: low effort is plenty (Opus 5.5 defaults to medium).
        output_config: {
          effort: "low",
          format: { type: outputFormat.type, schema: outputFormat.schema },
        },
        // On a policy decline, the API re-runs the request on a fallback model in the same call.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content }],
      });
      const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      const inputTokens = res.usage.input_tokens;
      const outputTokens = res.usage.output_tokens;
      return {
        items: res.stop_reason === "refusal" ? null : parseOutput(text),
        model: res.model,
        usage: { inputTokens, outputTokens, costUsd: costUsd(inputTokens, outputTokens) },
        stopReason: res.stop_reason,
      };
    },
  };
}
