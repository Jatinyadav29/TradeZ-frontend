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
] as const;

/** "KEY=set" / "KEY=missing" for each variable. Never includes a value. */
export function envPresence(source: NodeJS.ProcessEnv = process.env): string {
  return ENV_KEYS.map((k) => `${k}=${source[k]?.trim() ? "set" : "missing"}`).join(" ");
}

export const env = loadEnv();
