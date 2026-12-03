import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { Types } from "mongoose";
import type { Cache } from "../../src/lib/cache.js";

const userId = new Types.ObjectId();
const upsertClerkUser = vi.fn(async () => ({ _id: userId }));

// Unit test: no DB. Stub the user service; /accounts would hit Mongo, so probe a tiny route.
vi.mock("../../src/services/user.service.js", () => ({ upsertClerkUser }));

const { requireAuth, USER_ID_CACHE_TTL_SECONDS } = await import("../../src/middleware/auth.js");
const { MemoryCache, setCache } = await import("../../src/lib/cache.js");
const { fakeClerk, TEST_DEMO_SECRET } = await import("../helpers.js");
const express = (await import("express")).default;

function probeApp() {
  const app = express();
  app.use(requireAuth({ verifyClerkToken: fakeClerk, demoSecret: TEST_DEMO_SECRET }));
  app.get("/who", (req, res) => {
    res.json({ userId: String(req.auth?.userId) });
  });
  return app;
}

beforeEach(() => {
  upsertClerkUser.mockClear();
  setCache(new MemoryCache());
});
afterEach(() => vi.useRealTimers());

describe("requireAuth clerkId → userId cache", () => {
  it("upserts only on the first request", async () => {
    const app = probeApp();
    for (let i = 0; i < 3; i++) {
      const res = await request(app).get("/who").set("Authorization", "Bearer clerk:alice");
      expect(res.body.userId).toBe(String(userId));
    }
    expect(upsertClerkUser).toHaveBeenCalledTimes(1);
  });

  it("upserts again after the 10 min TTL", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const app = probeApp();
    await request(app).get("/who").set("Authorization", "Bearer clerk:alice");
    vi.setSystemTime(Date.now() + (USER_ID_CACHE_TTL_SECONDS + 1) * 1000);
    await request(app).get("/who").set("Authorization", "Bearer clerk:alice");
    expect(upsertClerkUser).toHaveBeenCalledTimes(2);
  });

  it("caches per user", async () => {
    const app = probeApp();
    await request(app).get("/who").set("Authorization", "Bearer clerk:alice");
    await request(app).get("/who").set("Authorization", "Bearer clerk:bob");
    expect(upsertClerkUser).toHaveBeenCalledTimes(2);
  });

  it("falls back to the database when the cache throws", async () => {
    const broken: Cache = {
      kind: "redis",
      get: async () => {
        throw new Error("redis down");
      },
      set: async () => {
        throw new Error("redis down");
      },
      incr: async () => 0,
    };
    setCache(broken);
    const res = await request(probeApp()).get("/who").set("Authorization", "Bearer clerk:alice");
    expect(res.status).toBe(200);
    expect(upsertClerkUser).toHaveBeenCalledTimes(1);
  });
});
