import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { TradeModel } from "../../src/models/Trade.js";

const base = () => ({
  userId: new Types.ObjectId(),
  accountId: new Types.ObjectId(),
  symbol: "btc/usd",
  assetClass: "crypto",
  side: "long",
  entryPrice: 60_000,
  exitPrice: 61_000,
  qty: 0.5,
  stopLoss: 59_500,
  openedAt: new Date("2026-04-01T08:15:00Z"),
  closedAt: new Date("2026-04-01T10:00:00Z"),
});

describe("Trade model (no DB)", () => {
  it("derives pnl, rMultiple and session on validate", async () => {
    const t = new TradeModel(base());
    await t.validate();
    expect(t.pnl).toBe(500);
    expect(t.rMultiple).toBe(2);
    expect(t.session).toBe("London");
    expect(t.symbol).toBe("BTC/USD");
  });

  it("overwrites client-sent derived values (ADR-4)", async () => {
    const t = new TradeModel({ ...base(), pnl: 999_999, rMultiple: 50, session: "New York" });
    await t.validate();
    expect(t.pnl).toBe(500);
    expect(t.rMultiple).toBe(2);
    expect(t.session).toBe("London");
  });

  it("rejects closedAt before openedAt", async () => {
    const t = new TradeModel({ ...base(), closedAt: new Date("2026-03-31T00:00:00Z") });
    await expect(t.validate()).rejects.toThrow(/closedAt must be after openedAt/);
  });

  it("rejects unknown side and asset class", async () => {
    const t = new TradeModel({ ...base(), side: "buy", assetClass: "nft" });
    const err = await t.validate().catch((e: unknown) => e as { errors: Record<string, unknown> });
    expect(err).toBeTruthy();
    expect(Object.keys((err as { errors: object }).errors)).toEqual(
      expect.arrayContaining(["side", "assetClass"]),
    );
  });

  it("reports missing required fields instead of crashing", async () => {
    const t = new TradeModel({ userId: new Types.ObjectId() });
    await expect(t.validate()).rejects.toThrow(/required/);
  });
});
