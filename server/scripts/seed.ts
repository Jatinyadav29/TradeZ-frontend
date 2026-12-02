/* Seed the shared demo user. Usage: npm run seed [count]  (needs MONGODB_URI) */
import { env } from "../src/config/env.js";
import { connectDb, disconnectDb } from "../src/lib/db.js";
import { createRedisCache, setCache } from "../src/lib/cache.js";
import { seedDemo } from "../src/services/demo.service.js";
import { bumpAnalyticsVersion } from "../src/services/analytics.service.js";

const count = Number(process.argv[2] ?? 2200);
await connectDb(env.MONGODB_URI);
const t0 = Date.now();
const res = await seedDemo({ count });
console.log(`Seeded ${res.trades} demo trades for user ${res.userId} in ${Date.now() - t0} ms`);
if (env.REDIS_URL) {
  setCache(createRedisCache(env.REDIS_URL));
  await bumpAnalyticsVersion(res.userId); // drop cached analytics for the demo user
}
await disconnectDb();
process.exit(0);
