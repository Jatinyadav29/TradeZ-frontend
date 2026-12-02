import { describe, expect, it } from "vitest";
import request from "supertest";
import { testApp } from "../helpers.js";

const app = testApp();
const A = "Bearer clerk:alice";
const B = "Bearer clerk:bob";

const base = {
  symbol: "btc/usd",
  assetClass: "crypto",
  side: "long",
  entryPrice: 60_000,
  exitPrice: 61_000,
  qty: 0.5,
  stopLoss: 59_500,
  fees: 0,
  openedAt: "2026-04-01T08:15:00Z",
  closedAt: "2026-04-01T10:00:00Z",
};

async function addTrade(auth: string, overrides: Record<string, unknown> = {}) {
  const res = await request(app)
    .post("/api/v1/trades")
    .set("Authorization", auth)
    .send({ ...base, ...overrides });
  expect(res.status).toBe(201);
  return res.body;
}

describe("trades CRUD", () => {
  it("creates a trade with server-derived fields in the default account", async () => {
    const t = await addTrade(A, { pnl: 999_999, session: "Asia" });
    expect(t.pnl).toBe(500);
    expect(t.rMultiple).toBe(2);
    expect(t.session).toBe("London");
    expect(t.symbol).toBe("BTC/USD");
    expect(t.source).toBe("manual");

    const me = await request(app).get("/api/v1/me").set("Authorization", A);
    expect(t.accountId).toBe(me.body.accounts[0]._id);
  });

  it("400 with details on invalid input", async () => {
    const res = await request(app)
      .post("/api/v1/trades")
      .set("Authorization", A)
      .send({ ...base, qty: -1 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.some((d: { path: string }) => d.path === "qty")).toBe(true);
  });

  it("PATCH re-derives pnl", async () => {
    const t = await addTrade(A);
    const res = await request(app)
      .patch(`/api/v1/trades/${t._id}`)
      .set("Authorization", A)
      .send({ exitPrice: 59_000 });
    expect(res.status).toBe(200);
    expect(res.body.pnl).toBe(-500);
    expect(res.body.rMultiple).toBe(-2);
  });

  it("DELETE removes the trade", async () => {
    const t = await addTrade(A);
    const del = await request(app).delete(`/api/v1/trades/${t._id}`).set("Authorization", A);
    expect(del.status).toBe(204);
    const get = await request(app).get(`/api/v1/trades/${t._id}`).set("Authorization", A);
    expect(get.status).toBe(404);
  });

  it("user B can't read, edit or delete user A's trade", async () => {
    const t = await addTrade(A);
    const get = await request(app).get(`/api/v1/trades/${t._id}`).set("Authorization", B);
    const patch = await request(app)
      .patch(`/api/v1/trades/${t._id}`)
      .set("Authorization", B)
      .send({ notes: "hacked" });
    const del = await request(app).delete(`/api/v1/trades/${t._id}`).set("Authorization", B);
    expect([get.status, patch.status, del.status]).toEqual([404, 404, 404]);
    const list = await request(app).get("/api/v1/trades").set("Authorization", B);
    expect(list.body.items).toHaveLength(0);
  });

  it("user B can't post into user A's account", async () => {
    const me = await request(app).get("/api/v1/me").set("Authorization", A);
    const res = await request(app)
      .post("/api/v1/trades")
      .set("Authorization", B)
      .send({ ...base, accountId: me.body.accounts[0]._id });
    expect(res.status).toBe(404);
  });

  it("400 on a malformed id", async () => {
    const res = await request(app).get("/api/v1/trades/abc").set("Authorization", A);
    expect(res.status).toBe(400);
  });
});

describe("GET /trades filters and pagination", () => {
  it("paginates newest first with a stable cursor", async () => {
    for (let i = 0; i < 7; i++) {
      const day = String(i + 1).padStart(2, "0");
      await addTrade(A, {
        openedAt: `2026-05-${day}T08:00:00Z`,
        closedAt: `2026-05-${day}T09:00:00Z`,
      });
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res: request.Response = await request(app)
        .get("/api/v1/trades")
        .query({ limit: 3, ...(cursor ? { cursor } : {}) })
        .set("Authorization", A);
      expect(res.status).toBe(200);
      seen.push(...res.body.items.map((t: { closedAt: string }) => t.closedAt));
      cursor = res.body.nextCursor;
      pages++;
    } while (cursor && pages < 10);
    expect(pages).toBe(3);
    expect(seen).toHaveLength(7);
    expect([...seen].sort().reverse()).toEqual(seen);
  });

  it("filters by result, symbol, side, tag and date range", async () => {
    await addTrade(A, { symbol: "ETH/USD", exitPrice: 59_000, tags: ["fomo"] }); // loss
    await addTrade(A, { side: "short", exitPrice: 59_000 }); // short win
    await addTrade(A, { closedAt: "2026-06-10T00:00:00Z" }); // win, later date

    const q = async (query: Record<string, string>) =>
      (await request(app).get("/api/v1/trades").query(query).set("Authorization", A)).body.items
        .length;

    expect(await q({ result: "loss" })).toBe(1);
    expect(await q({ result: "win" })).toBe(2);
    expect(await q({ symbol: "eth/usd" })).toBe(1);
    expect(await q({ side: "short" })).toBe(1);
    expect(await q({ tag: "fomo" })).toBe(1);
    expect(await q({ from: "2026-06-01" })).toBe(1);
    expect(await q({ to: "2026-05-01" })).toBe(2);
  });
});

describe("accounts", () => {
  it("creates, updates rules and archives a non-default account", async () => {
    const created = await request(app)
      .post("/api/v1/accounts")
      .set("Authorization", A)
      .send({
        name: "FTMO 100k",
        type: "prop",
        startingBalance: 100_000,
        rules: { dailyLossLimit: 5000 },
      });
    expect(created.status).toBe(201);

    const patched = await request(app)
      .patch(`/api/v1/accounts/${created.body._id}`)
      .set("Authorization", A)
      .send({ rules: { maxOverallLoss: 10_000 } });
    expect(patched.body.rules).toEqual({ dailyLossLimit: 5000, maxOverallLoss: 10_000 });

    const list1 = await request(app).get("/api/v1/accounts").set("Authorization", A);
    expect(list1.body.items).toHaveLength(2);

    const del = await request(app)
      .delete(`/api/v1/accounts/${created.body._id}`)
      .set("Authorization", A);
    expect(del.status).toBe(204);
    const list2 = await request(app).get("/api/v1/accounts").set("Authorization", A);
    expect(list2.body.items).toHaveLength(1);
  });

  it("refuses to archive the default account", async () => {
    const me = await request(app).get("/api/v1/me").set("Authorization", A);
    const res = await request(app)
      .delete(`/api/v1/accounts/${me.body.accounts[0]._id}`)
      .set("Authorization", A);
    expect(res.status).toBe(409);
  });
});
