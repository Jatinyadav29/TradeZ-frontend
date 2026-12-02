import { afterEach, describe, expect, it, vi } from "vitest";
import { cached, MemoryCache, setCache, type Cache } from "../../src/lib/cache.js";
import { localDay } from "../../src/services/analytics.service.js";

afterEach(() => setCache(new MemoryCache()));

describe("MemoryCache", () => {
  it("expires entries", async () => {
    vi.useFakeTimers();
    const c = new MemoryCache();
    await c.set("k", "v", 10);
    expect(await c.get("k")).toBe("v");
    vi.advanceTimersByTime(11_000);
    expect(await c.get("k")).toBeNull();
    vi.useRealTimers();
  });
  it("incr starts at 1", async () => {
    const c = new MemoryCache();
    expect(await c.incr("v")).toBe(1);
    expect(await c.incr("v")).toBe(2);
  });
  it("evicts the oldest when full", async () => {
    const c = new MemoryCache(2);
    await c.set("a", "1", 60);
    await c.set("b", "2", 60);
    await c.set("c", "3", 60);
    expect(await c.get("a")).toBeNull();
    expect(await c.get("c")).toBe("3");
  });
});

describe("cached()", () => {
  it("computes once, then hits", async () => {
    const compute = vi.fn(async () => ({ n: 1 }));
    expect(await cached("x", 60, compute)).toEqual({ value: { n: 1 }, hit: false });
    expect(await cached("x", 60, compute)).toEqual({ value: { n: 1 }, hit: true });
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("falls back to computing when the cache is down", async () => {
    const broken: Cache = {
      kind: "redis",
      get: async () => {
        throw new Error("ECONNREFUSED");
      },
      set: async () => {
        throw new Error("ECONNREFUSED");
      },
      incr: async () => {
        throw new Error("ECONNREFUSED");
      },
    };
    setCache(broken);
    expect(await cached("x", 60, async () => 42)).toEqual({ value: 42, hit: false });
  });
});

describe("localDay", () => {
  it("uses the user's timezone", () => {
    const t = new Date("2026-05-31T20:00:00Z"); // 01:30 on 1 June in IST
    expect(localDay(t, "Asia/Kolkata")).toBe("2026-06-01");
    expect(localDay(t, "UTC")).toBe("2026-05-31");
  });
});
