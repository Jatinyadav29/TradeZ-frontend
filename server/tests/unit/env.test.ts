import { describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env.js";

describe("loadEnv", () => {
  it("splits CORS_ORIGIN into a list", () => {
    const env = loadEnv({ NODE_ENV: "test", CORS_ORIGIN: "http://a.dev, https://b.dev" });
    expect(env.CORS_ORIGIN).toEqual(["http://a.dev", "https://b.dev"]);
  });
  it("coerces PORT", () => {
    expect(loadEnv({ NODE_ENV: "test", PORT: "5050" }).PORT).toBe(5050);
  });
});
