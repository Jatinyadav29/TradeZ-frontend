import { describe, expect, it } from "vitest";
import request from "supertest";
import { testApp } from "../helpers.js";
import { seedDemo } from "../../src/services/demo.service.js";

const app = testApp();

describe("demo", () => {
  it("503 before seeding", async () => {
    const res = await request(app).post("/api/v1/demo/session");
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("DEMO_NOT_SEEDED");
  });

  it("seed is idempotent and the demo token reads but can't write", async () => {
    await seedDemo({ count: 300, endDate: new Date("2026-12-01") });
    const again = await seedDemo({ count: 300, endDate: new Date("2026-12-01") });
    expect(again.trades).toBe(300);

    const session = await request(app).post("/api/v1/demo/session");
    expect(session.status).toBe(201);
    const auth = `Bearer ${session.body.token}`;

    const me = await request(app).get("/api/v1/me").set("Authorization", auth);
    expect(me.body.user.isDemo).toBe(true);
    expect(me.body.accounts[0].rules.dailyLossLimit).toBe(5000);

    const list = await request(app).get("/api/v1/trades?limit=100").set("Authorization", auth);
    expect(list.body.items).toHaveLength(100);
    expect(list.body.nextCursor).toBeTruthy();

    const write = await request(app)
      .delete(`/api/v1/trades/${list.body.items[0]._id}`)
      .set("Authorization", auth);
    expect(write.status).toBe(403);
    expect(write.body.error.code).toBe("DEMO_READ_ONLY");
  });
});
