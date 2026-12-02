import { Redis } from "ioredis";

/** Minimal cache interface so analytics work the same with Redis, memory, or nothing. */
export interface Cache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  incr(key: string): Promise<number>;
  readonly kind: "redis" | "memory";
}

export class MemoryCache implements Cache {
  readonly kind = "memory" as const;
  private store = new Map<string, { value: string; expiresAt: number }>();
  constructor(private maxEntries = 5000) {}

  async get(key: string) {
    const hit = this.store.get(key);
    if (!hit) return null;
    if (hit.expiresAt < Date.now()) {
      this.store.delete(key);
      return null;
    }
    return hit.value;
  }
  async set(key: string, value: string, ttlSeconds: number) {
    if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }
  async incr(key: string) {
    const n = Number((await this.get(key)) ?? 0) + 1;
    this.store.set(key, { value: String(n), expiresAt: Number.MAX_SAFE_INTEGER });
    return n;
  }
  clear() {
    this.store.clear();
  }
}

export class RedisCache implements Cache {
  readonly kind = "redis" as const;
  constructor(private client: Redis) {}
  async get(key: string) {
    return this.client.get(key);
  }
  async set(key: string, value: string, ttlSeconds: number) {
    await this.client.set(key, value, "EX", ttlSeconds);
  }
  async incr(key: string) {
    return this.client.incr(key);
  }
}

export function createRedisCache(url: string): RedisCache {
  const client = new Redis(url, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    lazyConnect: false,
  });
  client.on("error", (err) => console.warn(`[redis] ${err.message}`));
  return new RedisCache(client);
}

let current: Cache = new MemoryCache();
export const getCache = () => current;
export function setCache(cache: Cache) {
  current = cache;
}

/**
 * Read-through cache. Redis being down must never break a request (ARCHITECTURE: cache is an
 * optimisation, not a dependency) — any cache error falls back to computing directly.
 */
export async function cached<T>(key: string, ttlSeconds: number, compute: () => Promise<T>) {
  const cache = getCache();
  try {
    const hit = await cache.get(key);
    if (hit !== null) return { value: JSON.parse(hit) as T, hit: true };
  } catch {
    return { value: await compute(), hit: false };
  }
  const value = await compute();
  cache.set(key, JSON.stringify(value), ttlSeconds).catch(() => undefined);
  return { value, hit: false };
}
