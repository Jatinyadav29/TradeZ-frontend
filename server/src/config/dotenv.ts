import { existsSync } from "node:fs";

/** Load server/.env for local runs. Render/CI inject real env vars; existing vars are never overwritten. */
export function loadDotEnv() {
  if (process.env.NODE_ENV !== "test" && existsSync(".env")) {
    process.loadEnvFile(".env");
  }
}
