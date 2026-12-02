import { describe, expect, it } from "vitest";
import request from "supertest";
import { Types } from "mongoose";
import { demoToken, testApp } from "../helpers.js";

const app = testApp();

describe("auth + routing (no DB)", () => {
  it("GET /api/v1/health is public", async () => {
    const res = await request(app).get("/api/v1/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("401 without a token", async () => {
    const res = await request(app).get("/api/v1/me");
    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: { code: "UNAUTHORIZED", message: "Authentication required" },
    });
  });

  it("401 with a token Clerk rejects", async () => {
    const res = await request(app).get("/api/v1/me").set("Authorization", "Bearer nope");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("401 for a demo token signed with the wrong secret", async () => {
    const token = demoToken(new Types.ObjectId().toString(), "x".repeat(40));
    const res = await request(app).get("/api/v1/me").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it("demo user cannot write (403 DEMO_READ_ONLY)", async () => {
    const token = demoToken(new Types.ObjectId().toString());
    const res = await request(app)
      .post("/api/v1/me")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("DEMO_READ_ONLY");
  });

  it("unknown non-API route → 404 in the standard error shape", async () => {
    const res = await request(app).get("/nope");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("ROUTE_NOT_FOUND");
  });

  it("sets security headers and hides x-powered-by", async () => {
    const res = await request(app).get("/api/v1/health");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });
});
