import { describe, expect, it } from "vitest";
import { parseTradeCsv, looksLikeMt5, MAX_IMPORT_ROWS } from "../../src/lib/csv-import.js";
import { classifySymbol } from "../../src/lib/instruments.js";

const MT5 = [
  "Time,Position,Symbol,Type,Volume,Price,S / L,T / P,Time,Price,Commission,Swap,Profit",
  "2026.05.04 08:01:12,5001,EURUSD,buy,0.5,1.08000,1.07800,1.08500,2026.05.04 10:15:40,1.08300,-3.50,0,150.00",
  "2026.05.05 14:30:00,5002,XAUUSD.m,sell,0.10,2350.00,,,2026.05.05 15:00:00,2340.00,-1.00,-0.50,100.00",
  "2026.05.06 00:00:00,,,balance,,,,,,,,,1000.00",
  "2026.05.06 09:00:00,5003,BTCUSD,buy,abc,60000,,,2026.05.06 10:00:00,61000,0,0,0",
].join("\n");

describe("classifySymbol", () => {
  it.each([
    ["EURUSD", "EUR/USD", "forex", 100_000],
    ["eurusd.m", "EUR/USD", "forex", 100_000],
    ["GBPJPYm", "GBP/JPY", "forex", 100_000],
    ["XAUUSD", "XAU/USD", "commodity", 100],
    ["GOLD", "XAU/USD", "commodity", 100],
    ["BTCUSDT", "BTC/USDT", "crypto", 1],
    ["BTC/USD", "BTC/USD", "crypto", 1],
    ["US30", "US30", "index", 1],
    ["NVDA", "NVDA", "stock", 1],
  ] as const)("%s → %s (%s)", (raw, symbol, assetClass, contractSize) => {
    expect(classifySymbol(raw)).toEqual({ symbol, assetClass, contractSize });
  });
});

describe("parseTradeCsv — MT5", () => {
  const out = parseTradeCsv(MT5);

  it("auto-detects the MT5 positions layout", () => {
    expect(out.format).toBe("mt5");
    expect(looksLikeMt5(MT5.split("\n")[0]!.split(","))).toBe(true);
  });

  it("parses trades, converts lots to units and skips balance rows", () => {
    expect(out.rows).toHaveLength(2);
    const [eur, gold] = out.rows;
    expect(eur).toMatchObject({
      symbol: "EUR/USD",
      assetClass: "forex",
      side: "long",
      qty: 50_000,
      entryPrice: 1.08,
      exitPrice: 1.083,
      stopLoss: 1.078,
      takeProfit: 1.085,
      fees: 3.5,
    });
    expect(eur!.openedAt.toISOString()).toBe("2026-05-04T08:01:12.000Z");
    expect(gold).toMatchObject({
      symbol: "XAU/USD",
      side: "short",
      qty: 10,
      fees: 1.5,
      stopLoss: null,
    });
  });

  it("matches broker profit when contract size is right (no warning)", () => {
    expect(out.rows[0]!.warning).toBeUndefined();
    expect(out.rows[1]!.warning).toBeUndefined();
  });

  it("reports bad rows with their line number", () => {
    expect(out.rowErrors).toHaveLength(1);
    expect(out.rowErrors[0]!.row).toBe(5);
    expect(out.rowErrors[0]!.message).toMatch(/qty/);
  });
});

describe("parseTradeCsv — generic", () => {
  it("reads common header names, buy/sell and tag lists", () => {
    const csv = [
      "Symbol,Side,Entry,Exit,Quantity,Open Time,Close Time,SL,Fees,Tags,Notes",
      "NVDA,buy,900,910,10,2026-05-01T14:00:00Z,2026-05-01T15:00:00Z,895,1,breakout;a+,good",
    ].join("\n");
    const out = parseTradeCsv(csv);
    expect(out.format).toBe("generic");
    expect(out.rowErrors).toEqual([]);
    expect(out.rows[0]).toMatchObject({
      symbol: "NVDA",
      assetClass: "stock",
      side: "long",
      qty: 10,
      stopLoss: 895,
      fees: 1,
      tags: ["breakout", "a+"],
      notes: "good",
    });
  });

  it("supports a column mapping", () => {
    const csv = [
      "Pair,Dir,In,Out,Lots,Opened,Closed",
      "BTCUSD,short,100,90,2,2026-01-01,2026-01-02",
    ].join("\n");
    const out = parseTradeCsv(csv, {
      mapping: {
        symbol: "Pair",
        side: "Dir",
        entryPrice: "In",
        exitPrice: "Out",
        qty: "Lots",
        openedAt: "Opened",
        closedAt: "Closed",
      },
    });
    expect(out.rowErrors).toEqual([]);
    expect(out.rows[0]).toMatchObject({ symbol: "BTC/USD", side: "short", qty: 2 });
  });

  it("names missing required columns", () => {
    const out = parseTradeCsv("symbol,side\nNVDA,buy");
    expect(out.rows).toEqual([]);
    expect(out.rowErrors[0]!.message).toMatch(
      /Missing columns: entryPrice, exitPrice, qty, openedAt, closedAt/,
    );
  });

  it("handles BOM, semicolons and quoted fields", () => {
    const csv =
      '﻿symbol;side;entry;exit;qty;openedAt;closedAt;notes\nAAPL;long;190;195;5;2026-02-01;2026-02-02;"a; b"';
    const out = parseTradeCsv(csv);
    expect(out.rowErrors).toEqual([]);
    expect(out.rows[0]!.notes).toBe("a; b");
  });
});

describe("parseTradeCsv — limits", () => {
  it("rejects empty files", () => {
    expect(parseTradeCsv("symbol,side").rowErrors[0]!.message).toMatch(/no data rows/);
  });
  it("rejects files over the row limit", () => {
    const rows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, () => "x");
    expect(parseTradeCsv(["h", ...rows].join("\n")).rowErrors[0]!.message).toMatch(/Too many rows/);
  });
});
