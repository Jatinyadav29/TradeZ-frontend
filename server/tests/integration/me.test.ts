import { describe, expect, it } from "vitest";
import request from "supertest";
import { demoToken, testApp } from "../helpers.js";
import { UserModel } from "../../src/models/User.js";
import { AccountModel } from "../../src/models/Account.js";

const app = testApp();

describe("GET /api/v1/me", () => {
  it("creates the user and one default account on first call", async () => {
    const res = await request(app).get("/api/v1/me").set("Authorization", "Bearer clerk:user_1");
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe("user_1@test.dev");
    expect(res.body.user.isDemo).toBe(false);
    expect(res.body.accounts).toHaveLength(1);
    expect(res.body.accounts[0].isDefault).toBe(true);
  });

  it("is idempotent", async () => {
    for (let i = 0; i < 3; i++) {
      await request(app).get("/api/v1/me").set("Authorization", "Bearer clerk:user_2");
    }
    expect(await UserModel.countDocuments({ clerkId: "user_2" })).toBe(1);
    const user = await UserModel.findOne({ clerkId: "user_2" });
    expect(await AccountModel.countDocuments({ userId: user!._id })).toBe(1);
  });

  it("works for the demo user via demo token", async () => {
    const demo = await UserModel.create({ isDemo: true, name: "Demo Trader" });
    const res = await request(app)
      .get("/api/v1/me")
      .set("Authorization", `Bearer ${demoToken(demo._id.toString())}`);
    expect(res.status).toBe(200);
    expect(res.body.user.isDemo).toBe(true);
    expect(res.body.user.name).toBe("Demo Trader");
  });
});
