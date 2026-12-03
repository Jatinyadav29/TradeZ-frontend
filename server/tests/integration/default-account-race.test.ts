import { describe, expect, it } from "vitest";
import request from "supertest";
import { testApp } from "../helpers.js";
import { UserModel } from "../../src/models/User.js";
import { AccountModel } from "../../src/models/Account.js";
import { TradeModel } from "../../src/models/Trade.js";
import { ensureDefaultAccount, upsertClerkUser } from "../../src/services/user.service.js";

const app = testApp();
const auth = (id: string) => ({ Authorization: `Bearer clerk:${id}` });

describe("default account race (ADR-24)", () => {
  it("10 parallel GET /me for a brand-new user → 1 user, 1 account", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => request(app).get("/api/v1/me").set(auth("race_1"))),
    );
    expect(results.map((r) => r.status)).toEqual(Array(10).fill(200));
    expect(await UserModel.countDocuments({ clerkId: "race_1" })).toBe(1);
    const user = await UserModel.findOne({ clerkId: "race_1" });
    expect(await AccountModel.countDocuments({ userId: user!._id })).toBe(1);
    const ids = new Set(results.map((r) => String(r.body.accounts[0]._id)));
    expect(ids.size).toBe(1);
  });

  it("a dashboard-style burst (me + analytics + trades + accounts) → 1 user, 1 account", async () => {
    const paths = [
      "/api/v1/me",
      "/api/v1/me",
      "/api/v1/analytics/summary",
      "/api/v1/analytics/equity?range=ALL",
      "/api/v1/analytics/by-asset",
      "/api/v1/analytics/by-session",
      "/api/v1/analytics/risk",
      "/api/v1/analytics/calendar?month=2026-12",
      "/api/v1/trades",
      "/api/v1/accounts",
    ];
    const results = await Promise.all(paths.map((p) => request(app).get(p).set(auth("race_2"))));
    for (const [i, r] of results.entries()) expect(r.status, paths[i]).toBe(200);
    expect(await UserModel.countDocuments({ clerkId: "race_2" })).toBe(1);
    const user = await UserModel.findOne({ clerkId: "race_2" });
    expect(await AccountModel.countDocuments({ userId: user!._id })).toBe(1);
  });

  it("parallel trade writes for a new user all land on the same default account", async () => {
    const trade = {
      symbol: "EURUSD",
      assetClass: "forex",
      side: "long",
      entryPrice: 1.1,
      exitPrice: 1.2,
      qty: 1000,
      openedAt: "2026-11-02T08:00:00.000Z",
      closedAt: "2026-11-02T09:00:00.000Z",
    };
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app).post("/api/v1/trades").set(auth("race_3")).send(trade),
      ),
    );
    expect(results.map((r) => r.status)).toEqual(Array(5).fill(201));
    const user = await UserModel.findOne({ clerkId: "race_3" });
    const accounts = await AccountModel.find({ userId: user!._id });
    expect(accounts).toHaveLength(1);
    expect(await TradeModel.countDocuments({ accountId: accounts[0]!._id })).toBe(5);
  });

  it("service level: concurrent upsertClerkUser + ensureDefaultAccount never throw", async () => {
    const users = await Promise.all(
      Array.from({ length: 20 }, () =>
        upsertClerkUser({ clerkId: "race_4", email: "r4@test.dev" }),
      ),
    );
    expect(new Set(users.map((u) => String(u._id))).size).toBe(1);
    const accounts = await Promise.all(users.map((u) => ensureDefaultAccount(u)));
    expect(new Set(accounts.map((a) => String(a._id))).size).toBe(1);
    expect(await AccountModel.countDocuments({ userId: users[0]!._id })).toBe(1);
  });

  it("the unique index rejects a second default account but allows non-default ones", async () => {
    const user = await upsertClerkUser({ clerkId: "race_5" });
    await ensureDefaultAccount(user);
    await expect(
      AccountModel.create({ userId: user._id, name: "Dup", startingBalance: 1, isDefault: true }),
    ).rejects.toMatchObject({ code: 11000 });
    await AccountModel.create({ userId: user._id, name: "Prop", startingBalance: 1 });
    await AccountModel.create({ userId: user._id, name: "Paper", startingBalance: 1 });
    expect(await AccountModel.countDocuments({ userId: user._id })).toBe(3);
  });
});
