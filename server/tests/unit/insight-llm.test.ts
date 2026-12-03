import { describe, expect, it } from "vitest";
import {
  INSIGHTS_MODEL,
  SYSTEM_PROMPT,
  costUsd,
  createClaudeGenerator,
  parseOutput,
} from "../../src/insights/llm.js";
import { buildInsightStats } from "../../src/insights/stats.js";
import { behaviourStats } from "../../src/lib/behaviour.js";

const stats = buildInsightStats({
  summary: {
    trades: 20,
    netPnl: 500,
    winRate: 55,
    profitFactor: 1.6,
    expectancy: 25,
    avgWin: 100,
    avgLoss: 60,
    avgR: 0.4,
    bestTrade: 300,
    worstTrade: -120,
    tradingDays: 8,
    roi: 0.5,
  },
  assets: [{ symbol: "EUR/USD", trades: 20, netPnl: 500, winRate: 55 }],
  sessions: [
    { session: "London", trades: 20, netPnl: 500, winRate: 55, expectancy: 25, avgR: 0.4 },
  ],
  weekdays: [],
  behaviour: behaviourStats([]),
});

const items = [
  {
    title: "Solid edge",
    body: "Profit factor sits at 1.6 across 20 trades.",
    severity: "good",
    metric: "summary.profitFactor",
  },
];

function fakeFetch(reply: { stop_reason?: string; text?: string }) {
  const sent: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const f = async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)),
    });
    return new Response(
      JSON.stringify({
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: INSIGHTS_MODEL,
        content: [{ type: "text", text: reply.text ?? JSON.stringify({ insights: items }) }],
        stop_reason: reply.stop_reason ?? "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 1500, output_tokens: 300 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  return { f: f as typeof fetch, sent };
}

describe("createClaudeGenerator", () => {
  it("sends the stats only, with structured output, low effort and server-side fallbacks", async () => {
    const { f, sent } = fakeFetch({});
    const out = await createClaudeGenerator("sk-test", { fetch: f }).generate(stats);

    expect(out).toEqual({
      items,
      model: INSIGHTS_MODEL,
      usage: { inputTokens: 1500, outputTokens: 300, costUsd: costUsd(1500, 300) },
      stopReason: "end_turn",
    });
    expect(sent).toHaveLength(1);
    const { url, headers, body } = sent[0]!;
    expect(url).toContain("/v1/messages");
    expect(headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    expect(body.model).toBe("claude-opus-5-5");
    expect(body.system).toBe(SYSTEM_PROMPT);
    expect(body.fallbacks).toBe("default");
    expect(body).not.toHaveProperty("thinking");
    const config = body.output_config as {
      effort: string;
      format: { type: string; schema: unknown };
    };
    expect(config.effort).toBe("low");
    expect(config.format.type).toBe("json_schema");
    const schema = JSON.stringify(config.format.schema);
    expect(schema).toContain("insights");
    expect(schema).toContain('"enum":["info","warning","good"]');
    const messages = body.messages as { role: string; content: string }[];
    expect(messages).toHaveLength(1);
    expect(messages[0]!.content).toContain('"profitFactor":1.6');
  });

  it("appends the previous attempt's problems on retry", async () => {
    const { f, sent } = fakeFetch({});
    await createClaudeGenerator("sk-test", { fetch: f }).generate(
      stats,
      '- metric "x" is not a path',
    );
    const messages = sent[0]!.body.messages as { content: string }[];
    expect(messages[0]!.content).toContain("previous answer was rejected");
    expect(messages[0]!.content).toContain('metric "x" is not a path');
  });

  it("a refusal yields no items (the service falls back to rules)", async () => {
    const { f } = fakeFetch({ stop_reason: "refusal", text: "" });
    const out = await createClaudeGenerator("sk-test", { fetch: f }).generate(stats);
    expect(out.items).toBeNull();
    expect(out.stopReason).toBe("refusal");
  });
});

describe("costUsd", () => {
  it("uses list price: $4 / $20 per million tokens", () => {
    expect(costUsd(1_000_000, 0)).toBe(4);
    expect(costUsd(0, 1_000_000)).toBe(20);
    expect(costUsd(1500, 300)).toBeCloseTo(0.012, 10);
  });
});

describe("parseOutput", () => {
  it("returns the insights array for valid JSON", () => {
    expect(parseOutput(JSON.stringify({ insights: items }))).toEqual(items);
  });
  it("returns null for non-JSON, empty text, or no insights key", () => {
    expect(parseOutput("")).toBeNull();
    expect(parseOutput("Sure! Here are your insights")).toBeNull();
    expect(parseOutput("null")).toBeNull();
    expect(parseOutput(JSON.stringify({ items }))).toBeNull();
  });
  it("leaves the item shape to validateInsights", () => {
    expect(parseOutput(JSON.stringify({ insights: [{ title: "x" }] }))).toEqual([{ title: "x" }]);
  });
});
