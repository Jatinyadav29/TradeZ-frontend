import { describe, expect, it } from "vitest";
import {
  createTradeSchema,
  listTradesQuery,
  updateTradeSchema,
} from "../../src/validators/trade.js";
import { createAccountSchema } from "../../src/validators/account.js";
import { decodeCursor, encodeCursor } from "../../src/lib/cursor.js";
import { Types } from "mongoose";

const trade = {
  symbol: "EUR/USD",
  assetClass: "forex",
  side: "long",
  entryPrice: 1.08,
  exitPrice: 1.09,
  qty: 10_000,
  openedAt: "2026-05-01T08:00:00Z",
  closedAt: "2026-05-01T09:00:00Z",
};

describe("createTradeSchema", () => {
  it("strips client-sent derived fields and userId", () => {
    const out = createTradeSchema.parse({ ...trade, pnl: 1e9, session: "Asia", userId: "x" });
    expect(out).not.toHaveProperty("pnl");
    expect(out).not.toHaveProperty("session");
    expect(out).not.toHaveProperty("userId");
    expect(out.fees).toBe(0);
    expect(out.tags).toEqual([]);
    expect(out.openedAt).toBeInstanceOf(Date);
  });
  it("rejects closedAt before openedAt", () => {
    const r = createTradeSchema.safeParse({ ...trade, closedAt: "2026-04-30T00:00:00Z" });
    expect(r.success).toBe(false);
  });
  it("rejects negative qty and zero price", () => {
    expect(createTradeSchema.safeParse({ ...trade, qty: -1 }).success).toBe(false);
    expect(createTradeSchema.safeParse({ ...trade, entryPrice: 0 }).success).toBe(false);
  });
  it("rejects a bad accountId", () => {
    expect(createTradeSchema.safeParse({ ...trade, accountId: "123" }).success).toBe(false);
  });
});

describe("updateTradeSchema", () => {
  it("rejects an empty body", () => {
    expect(updateTradeSchema.safeParse({}).success).toBe(false);
  });
  it("does not inject defaults into partial updates", () => {
    expect(updateTradeSchema.parse({ notes: "x" })).toEqual({ notes: "x" });
  });
});

describe("listTradesQuery", () => {
  it("coerces limit and caps it at 100", () => {
    expect(listTradesQuery.parse({ limit: "10" }).limit).toBe(10);
    expect(listTradesQuery.safeParse({ limit: "500" }).success).toBe(false);
    expect(listTradesQuery.parse({}).limit).toBe(25);
  });
});

describe("createAccountSchema", () => {
  it("rejects unknown rule keys", () => {
    expect(
      createAccountSchema.safeParse({ name: "A", startingBalance: 1000, rules: { foo: 1 } })
        .success,
    ).toBe(false);
  });
});

describe("cursor", () => {
  it("round-trips", () => {
    const id = new Types.ObjectId();
    const d = new Date("2026-01-02T03:04:05.006Z");
    const c = decodeCursor(encodeCursor(d, id));
    expect(c.closedAt.toISOString()).toBe(d.toISOString());
    expect(String(c.id)).toBe(String(id));
  });
  it("rejects garbage", () => {
    expect(() => decodeCursor("not-a-cursor")).toThrow(/Invalid cursor/);
  });
});
