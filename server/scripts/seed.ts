/* Seed the shared demo user. Usage: npm run seed [count]  (needs MONGODB_URI) */
import { env } from "../src/config/env.js";
import { connectDb, disconnectDb } from "../src/lib/db.js";
import { seedDemo } from "../src/services/demo.service.js";

const count = Number(process.argv[2] ?? 2200);
await connectDb(env.MONGODB_URI);
const t0 = Date.now();
const res = await seedDemo({ count });
console.log(`Seeded ${res.trades} demo trades for user ${res.userId} in ${Date.now() - t0} ms`);
await disconnectDb();
