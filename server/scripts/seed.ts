/*
 * Seed the shared demo user. Needs only MONGODB_URI (REDIS_URL optional, to drop cached analytics).
 *   cd server && MONGODB_URI="mongodb+srv://USER:PASS@HOST/tradez?retryWrites=true&w=majority" npm run seed
 *   npm run seed -- 5000   # trade count (default 2200)
 * Without the env var it reads server/.env. Safe to re-run: it replaces the demo user's trades only.
 */
import { z } from "zod";
import { loadDotEnv } from "../src/config/dotenv.js";
import { connectDb, disconnectDb } from "../src/lib/db.js";
import { createRedisCache, setCache } from "../src/lib/cache.js";
import { seedDemo } from "../src/services/demo.service.js";
import { bumpAnalyticsVersion } from "../src/services/analytics.service.js";

loadDotEnv();
const seedEnv = z
  .object({
    MONGODB_URI: z.string().min(1, "MONGODB_URI is required (Atlas connection string)"),
    REDIS_URL: z.string().optional(),
  })
  .safeParse(process.env);
if (!seedEnv.success) {
  console.error(seedEnv.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n"));
  process.exit(1);
}
const { MONGODB_URI, REDIS_URL } = seedEnv.data;

const count = Number(process.argv[2] ?? 2200);
const db = await connectDb(MONGODB_URI);
console.log(`Connected to database "${db.name}" on ${db.host}`);
const t0 = Date.now();
const res = await seedDemo({ count });
console.log(`Seeded ${res.trades} demo trades for user ${res.userId} in ${Date.now() - t0} ms`);
if (REDIS_URL) {
  setCache(createRedisCache(REDIS_URL));
  await bumpAnalyticsVersion(res.userId); // drop cached analytics for the demo user
}
await disconnectDb();
process.exit(0);
