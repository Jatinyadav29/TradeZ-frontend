import { describe, expect, it } from "vitest";
import {
  computePnl,
  computeRMultiple,
  computeSession,
  deriveTradeFields,
} from "../../src/lib/derive.js";

describe("computePnl", () => {
  it("long winner", () => {
    expect(computePnl({ side: "long", entryPrice: 100, exitPrice: 110, qty: 5 })).toBe(50);
  });
  it("long loser", () => {
    expect(computePnl({ side: "long", entryPrice: 100, exitPrice: 95, qty: 2 })).toBe(-10);
  });
  it("short winner (price falls)", () => {
    expect(computePnl({ side: "short", entryPrice: 100, exitPrice: 90, qty: 3 })).toBe(30);
  });
  it("short loser (price rises)", () => {
    expect(computePnl({ side: "short", entryPrice: 100, exitPrice: 104, qty: 1 })).toBe(-4);
  });
  it("subtracts fees", () => {
    expect(computePnl({ side: "long", entryPrice: 100, exitPrice: 110, qty: 1, fees: 2.5 })).toBe(
      7.5,
    );
  });
  it("fees can turn a scratch trade into a loss", () => {
    expect(computePnl({ side: "short", entryPrice: 50, exitPrice: 50, qty: 10, fees: 1 })).toBe(-1);
  });
  it("keeps precision for forex prices", () => {
    expect(
      computePnl({ side: "long", entryPrice: 1.0845, exitPrice: 1.0865, qty: 100_000 }),
    ).toBeCloseTo(200, 6);
  });
});

describe("computeRMultiple", () => {
  it("null without a stop", () => {
    expect(computeRMultiple(50, 100, 5)).toBeNull();
    expect(computeRMultiple(50, 100, 5, null)).toBeNull();
  });
  it("null when stop equals entry (zero risk)", () => {
    expect(computeRMultiple(50, 100, 5, 100)).toBeNull();
  });
  it("2R winner", () => {
    // risk = |100-95| * 5 = 25, pnl 50 → 2R
    expect(computeRMultiple(50, 100, 5, 95)).toBe(2);
  });
  it("-1R loser on a short", () => {
    // short from 100, stop 102, qty 10 → risk 20, pnl -20
    expect(computeRMultiple(-20, 100, 10, 102)).toBe(-1);
  });
});

describe("computeSession (UTC hour)", () => {
  const at = (h: number, m = 0) => new Date(Date.UTC(2026, 0, 5, h, m));
  it.each([
    [0, "Asia"],
    [6, "Asia"],
    [7, "London"],
    [11, "London"],
    [12, "Overlap"],
    [15, "Overlap"],
    [16, "New York"],
    [20, "New York"],
    [21, "Asia"],
    [23, "Asia"],
  ] as const)("%i:00 UTC → %s", (h, expected) => {
    expect(computeSession(at(h))).toBe(expected);
  });
  it("9:30 AM IST (04:00 UTC) is Asia", () => {
    expect(computeSession(new Date("2026-02-10T09:30:00+05:30"))).toBe("Asia");
  });
});

describe("deriveTradeFields", () => {
  it("combines all three", () => {
    expect(
      deriveTradeFields({
        side: "long",
        entryPrice: 200,
        exitPrice: 210,
        qty: 10,
        fees: 4,
        stopLoss: 195,
        openedAt: new Date("2026-03-02T14:00:00Z"),
      }),
    ).toEqual({ pnl: 96, rMultiple: 96 / 50, session: "Overlap" });
  });
});
