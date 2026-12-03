import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { loadEnv } from "../../src/config/env.js";
import { compileOriginRegex, originMatcher } from "../../src/lib/cors.js";
import { fakeClerk, TEST_DEMO_SECRET } from "../helpers.js";

const PROD = "https://trade-z-frontend.vercel.app";
const PREVIEW = "https://trade-z-frontend-git-deploy-ready-jatin.vercel.app";
const PREVIEW_REGEX = "^https://trade-z-frontend(-[a-z0-9-]+)?\\.vercel\\.app$";

function app(regex?: string) {
  return createApp({
    verifyClerkToken: fakeClerk,
    demoSecret: TEST_DEMO_SECRET,
    corsOrigins: ["http://localhost:5173", PROD],
    corsOriginRegex: compileOriginRegex(regex),
    rateLimit: false,
  });
}

const preflight = (a: ReturnType<typeof app>, origin: string) =>
  request(a)
    .options("/api/v1/analytics/summary")
    .set("Origin", origin)
    .set("Access-Control-Request-Method", "GET")
    .set("Access-Control-Request-Headers", "authorization");

describe("CORS_ORIGIN parsing", () => {
  it("trims spaces and trailing slashes so the browser origin matches exactly", () => {
    const env = loadEnv({ NODE_ENV: "test", CORS_ORIGIN: ` ${PROD}/ , http://localhost:5173` });
    expect(env.CORS_ORIGIN).toEqual([PROD, "http://localhost:5173"]);
  });

  it("CORS_ORIGIN_REGEX is optional; empty means unset", () => {
    expect(loadEnv({ NODE_ENV: "test" }).CORS_ORIGIN_REGEX).toBeUndefined();
    expect(loadEnv({ NODE_ENV: "test", CORS_ORIGIN_REGEX: " " }).CORS_ORIGIN_REGEX).toBeUndefined();
  });

  it("rejects an invalid CORS_ORIGIN_REGEX at startup", () => {
    expect(() => loadEnv({ NODE_ENV: "test", CORS_ORIGIN_REGEX: "([" })).toThrow(
      /CORS_ORIGIN_REGEX/,
    );
  });

  it("anchors the regex so it can't match inside another origin", () => {
    const match = originMatcher([], compileOriginRegex("https://[a-z-]+\\.vercel\\.app"));
    expect(match("https://my-app.vercel.app")).toBe(true);
    expect(match("https://evil.com?https://my-app.vercel.app")).toBe(false);
    expect(match("https://my-app.vercel.app.evil.com")).toBe(false);
  });
});

describe("CORS headers", () => {
  it("allows the exact production origin", async () => {
    const res = await preflight(app(), PROD);
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(PROD);
    expect(res.headers["access-control-allow-headers"]).toMatch(/authorization/i);
  });

  it("does not allow a preview URL without CORS_ORIGIN_REGEX", async () => {
    const res = await preflight(app(), PREVIEW);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("allows a preview URL that matches CORS_ORIGIN_REGEX", async () => {
    const res = await preflight(app(PREVIEW_REGEX), PREVIEW);
    expect(res.headers["access-control-allow-origin"]).toBe(PREVIEW);
  });

  it("still blocks other origins when the regex is set", async () => {
    const res = await preflight(app(PREVIEW_REGEX), "https://someone-else.vercel.app");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("requests without an Origin (curl, health check) still work", async () => {
    const res = await request(app()).get("/api/v1/health");
    expect(res.status).toBe(200);
  });
});
