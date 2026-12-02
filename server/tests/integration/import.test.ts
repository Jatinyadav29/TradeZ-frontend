import { describe, expect, it } from "vitest";
import request from "supertest";
import { testApp } from "../helpers.js";

const app = testApp();
const A = "Bearer clerk:alice";
const MT5 = [
  "Time,Position,Symbol,Type,Volume,Price,S / L,T / P,Time,Price,Commission,Swap,Profit",
  "2026.05.04 08:01:12,5001,EURUSD,buy,0.5,1.08000,1.07800,1.08500,2026.05.04 10:15:40,1.08300,-3.50,0,150.00",
  "2026.05.05 14:30:00,5002,XAUUSD,sell,0.10,2350.00,,,2026.05.05 15:00:00,2340.00,-1.00,-0.50,100.00",
  "2026.05.06 09:00:00,5003,BTCUSD,buy,abc,60000,,,2026.05.06 10:00:00,61000,0,0,0",
].join("\n");

const upload = (csv: string, auth = A) =>
  request(app)
    .post("/api/v1/trades/import")
    .set("Authorization", auth)
    .attach("file", Buffer.from(csv), { filename: "history.csv", contentType: "text/csv" });

describe("CSV import", () => {
  it("preview → commit → trades exist with source csv; commit is idempotent", async () => {
    const preview = await upload(MT5);
    expect(preview.status).toBe(201);
    expect(preview.body).toMatchObject({ format: "mt5", validCount: 2, errorCount: 1 });
    expect(preview.body.errors[0].row).toBe(4);

    // Nothing stored until commit
    const before = await request(app).get("/api/v1/trades").set("Authorization", A);
    expect(before.body.items).toHaveLength(0);

    const commit = await request(app)
      .post(`/api/v1/trades/import/${preview.body.batchId}/commit`)
      .set("Authorization", A);
    expect(commit.status).toBe(200);
    expect(commit.body.imported).toBe(2);

    const after = await request(app).get("/api/v1/trades").set("Authorization", A);
    expect(after.body.items).toHaveLength(2);
    expect(after.body.items.every((t: { source: string }) => t.source === "csv")).toBe(true);

    const again = await request(app)
      .post(`/api/v1/trades/import/${preview.body.batchId}/commit`)
      .set("Authorization", A);
    expect(again.status).toBe(409);
  });

  it("undo deletes only that batch's trades", async () => {
    await request(app).post("/api/v1/trades").set("Authorization", A).send({
      symbol: "NVDA",
      assetClass: "stock",
      side: "long",
      entryPrice: 1,
      exitPrice: 2,
      qty: 1,
      openedAt: "2026-01-01",
      closedAt: "2026-01-02",
    });
    const preview = await upload(MT5);
    await request(app)
      .post(`/api/v1/trades/import/${preview.body.batchId}/commit`)
      .set("Authorization", A);
    const undo = await request(app)
      .delete(`/api/v1/trades/import/${preview.body.batchId}`)
      .set("Authorization", A);
    expect(undo.body.deleted).toBe(2);
    const list = await request(app).get("/api/v1/trades").set("Authorization", A);
    expect(list.body.items).toHaveLength(1);
  });

  it("another user can't commit my batch", async () => {
    const preview = await upload(MT5);
    const res = await request(app)
      .post(`/api/v1/trades/import/${preview.body.batchId}/commit`)
      .set("Authorization", "Bearer clerk:mallory");
    expect(res.status).toBe(404);
  });

  it("400 without a file, 400 for a non-csv file", async () => {
    const none = await request(app).post("/api/v1/trades/import").set("Authorization", A);
    expect(none.status).toBe(400);
    const png = await request(app)
      .post("/api/v1/trades/import")
      .set("Authorization", A)
      .attach("file", Buffer.from("x"), { filename: "a.png", contentType: "image/png" });
    expect(png.status).toBe(400);
  });
});
