import { existsSync } from "node:fs";
import { z } from "zod";

// Load server/.env for local runs (Render/CI inject real env vars; tests use defaults below).
if (process.env.NODE_ENV !== "test" && existsSync(".env")) {
  process.loadEnvFile(".env");
}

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
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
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

export const env = loadEnv();
