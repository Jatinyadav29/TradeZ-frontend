import { describe, expect, it } from "vitest";
import { envPresence, loadEnv } from "../../src/config/env.js";

describe("loadEnv", () => {
  it("splits CORS_ORIGIN into a list", () => {
    const env = loadEnv({ NODE_ENV: "test", CORS_ORIGIN: "http://a.dev, https://b.dev" });
    expect(env.CORS_ORIGIN).toEqual(["http://a.dev", "https://b.dev"]);
  });
  it("coerces PORT", () => {
    expect(loadEnv({ NODE_ENV: "test", PORT: "5050" }).PORT).toBe(5050);
  });
});

describe("envPresence", () => {
  it("reports set/missing without ever printing values", () => {
    const out = envPresence({
      MONGODB_URI: "mongodb+srv://user:hunter2@host/tradez",
      CLERK_SECRET_KEY: "sk_test_secret",
      REDIS_URL: " ",
    });
    expect(out).toContain("MONGODB_URI=set");
    expect(out).toContain("CLERK_SECRET_KEY=set");
    expect(out).toContain("REDIS_URL=missing");
    expect(out).toContain("CORS_ORIGIN_REGEX=missing");
    expect(out).not.toMatch(/hunter2|sk_test_secret|mongodb\+srv/);
  });
});
