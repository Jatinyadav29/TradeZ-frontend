import { z } from "zod";
import { metricAt, type InsightStats } from "./stats.js";

export const SEVERITIES = ["info", "warning", "good"] as const;

/**
 * One observation on the AI Insight card. `metric` is a dotted path into the stats payload. Also the
 * structured-output schema sent to the model (the SDK moves unsupported limits into the description).
 */
export const insightItemSchema = z.object({
  title: z.string().trim().min(3).max(80),
  body: z.string().trim().min(10).max(320),
  severity: z.enum(SEVERITIES),
  metric: z.string().trim().min(1).max(80),
});
export type InsightItem = z.infer<typeof insightItemSchema>;

export const MAX_INSIGHTS = 5;
export const insightListSchema = z.array(insightItemSchema).min(1).max(MAX_INSIGHTS);

/** Trading instructions are out of scope: the card describes the journal, it never tells anyone to trade. */
const ADVICE =
  /\b(buy|sell|buying|selling|go (long|short)|open a (long|short)|you should (enter|open|close)|price target|take profit at|stop loss at)\b/i;

export type InsightProblem =
  | { index: number; kind: "unknown_metric"; metric: string }
  | { index: number; kind: "advice"; text: string }
  | { index: number | null; kind: "shape"; message: string };

/** Shape (Zod), every metric must exist in the payload, no buy/sell advice. Empty problems = valid. */
export function validateInsights(
  value: unknown,
  stats: InsightStats,
): { items: InsightItem[]; problems: InsightProblem[] } {
  const parsed = insightListSchema.safeParse(value);
  if (!parsed.success) {
    return {
      items: [],
      problems: parsed.error.issues.map((i) => ({
        index: typeof i.path[0] === "number" ? i.path[0] : null,
        kind: "shape" as const,
        message: `${i.path.join(".") || "output"}: ${i.message}`,
      })),
    };
  }
  const problems: InsightProblem[] = [];
  parsed.data.forEach((item, index) => {
    if (metricAt(stats, item.metric) === undefined) {
      problems.push({ index, kind: "unknown_metric", metric: item.metric });
    }
    const advice = ADVICE.exec(`${item.title} ${item.body}`);
    if (advice) problems.push({ index, kind: "advice", text: advice[0] });
  });
  return { items: parsed.data, problems };
}
