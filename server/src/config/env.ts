import { z } from "zod";
import { compileOriginRegex, normalizeOrigin } from "../lib/cors.js";
import { loadDotEnv } from "./dotenv.js";

loadDotEnv();

const isTest = process.env.NODE_ENV === "test";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: isTest ? z.string().default("") : z.string().min(1, "MONGODB_URI is required"),
  REDIS_URL: z.string().optional(),
  CLERK_SECRET_KEY: isTest ? z.string().default("") : z.string().min(1),
  CLERK_PUBLISHABLE_KEY: z.string().optional(),
  DEMO_JWT_SECRET: isTest
    ? z.string().default("test-demo-secret-test-demo-secret-1234")
    : z.string().min(32, "DEMO_JWT_SECRET must be at least 32 characters"),
  CORS_ORIGIN: z
    .string()
    .default("http://localhost:5173")
    .transform((v) => v.split(",").map(normalizeOrigin).filter(Boolean)),
  /** Optional pattern for extra origins, e.g. Vercel previews. Anchored automatically. */
  CORS_ORIGIN_REGEX: z
    .string()
    .optional()
    .transform((v, ctx) => {
      try {
        return compileOriginRegex(v);
      } catch {
        ctx.addIssue({ code: "custom", message: "CORS_ORIGIN_REGEX is not a valid regex" });
        return z.NEVER;
      }
    }),
  /** inline: market worker runs in this process (default, ADR-27). off: a separate `npm run worker` feeds Redis. */
  MARKET_WORKER: z.enum(["inline", "off"]).default("inline"),
  /** Twelve Data key for forex + index ETFs. Missing → those quotes are "unavailable"; crypto still live. */
  TWELVE_DATA_API_KEY: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),
  /** Minutes between Twelve Data quote polls (credit budget, ADR-28). */
  MARKET_POLL_MINUTES: z.coerce.number().int().min(5).max(240).default(15),
  BINANCE_WS_URL: z.string().url().default("wss://data-stream.binance.vision"),
  BINANCE_API_URL: z.string().url().default("https://data-api.binance.vision"),
  /** Claude key for AI insights. Missing → rule-based insights only (ADR-30). */
  ANTHROPIC_API_KEY: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),
  /** LLM insight generations per user per 24 h (ADR-31). */
  INSIGHTS_DAILY_LIMIT: z.coerce.number().int().min(0).max(100).default(5),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment variables:\n${issues}`);
  }
  return parsed.data;
}

/** Every variable the server reads. Used for the startup report. */
export const ENV_KEYS = [
  "NODE_ENV",
  "PORT",
  "MONGODB_URI",
  "REDIS_URL",
  "CLERK_SECRET_KEY",
  "CLERK_PUBLISHABLE_KEY",
  "DEMO_JWT_SECRET",
  "CORS_ORIGIN",
  "CORS_ORIGIN_REGEX",
  "MARKET_WORKER",
  "TWELVE_DATA_API_KEY",
  "MARKET_POLL_MINUTES",
  "BINANCE_WS_URL",
  "BINANCE_API_URL",
  "ANTHROPIC_API_KEY",
  "INSIGHTS_DAILY_LIMIT",
] as const;

/** "KEY=set" / "KEY=missing" for each variable. Never includes a value. */
export function envPresence(source: NodeJS.ProcessEnv = process.env): string {
  return ENV_KEYS.map((k) => `${k}=${source[k]?.trim() ? "set" : "missing"}`).join(" ");
}

export const env = loadEnv();
