/**
 * Analytics benchmark. Uses MONGODB_URI if set, otherwise an in-memory MongoDB.
 * Usage: npm run bench [-- 2200 20000]
 * Prints a markdown table (also to $GITHUB_STEP_SUMMARY on CI).
 */
import { appendFileSync } from "node:fs";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { setCache, MemoryCache, type Cache } from "../src/lib/cache.js";
import { seedDemo, createDemoSession } from "../src/services/demo.service.js";
import { TradeModel } from "../src/models/Trade.js";
import { UserModel } from "../src/models/User.js";
import { AccountModel, DEFAULT_ACCOUNT_SORT } from "../src/models/Account.js";
import { equityPipeline, summaryPipeline, type Scope } from "../src/pipelines/index.js";
import { generateDemoTrades } from "../src/lib/seed-data.js";
import { deriveTradeFields } from "../src/lib/derive.js";

const SECRET = "bench-demo-secret-bench-demo-secret-12345";
const sizes = process.argv.slice(2).map(Number).filter(Boolean);
const SIZES = sizes.length ? sizes : [2200, 20000];
const RUNS = 30;

const noCache: Cache = {
  kind: "memory",
  get: async () => null,
  set: async () => undefined,
  incr: async () => 0,
};

function pct(xs: number[], p: number) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!;
}
async function time(fn: () => Promise<unknown>, runs = RUNS) {
  const xs: number[] = [];
  for (let i = 0; i < 3; i++) await fn(); // warm-up
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    await fn();
    xs.push(performance.now() - t);
  }
  return { p50: pct(xs, 50), p95: pct(xs, 95) };
}
const ms = (n: number) => `${n.toFixed(1)} ms`;

let mem: MongoMemoryServer | undefined;
const uri = process.env.MONGODB_URI || ((mem = await MongoMemoryServer.create()), mem.getUri());
await mongoose.connect(uri);
await mongoose.connection.syncIndexes();

const app = createApp({
  verifyClerkToken: async () => {
    throw new Error("not used");
  },
  demoSecret: SECRET,
  corsOrigins: [],
  rateLimit: false,
});

// Other users' trades share the collection, as in production — this is what indexes are for.
const OTHER_USERS = 50;
const PER_USER = 1000;
await TradeModel.deleteMany({});
for (let u = 0; u < OTHER_USERS; u++) {
  const userId = new mongoose.Types.ObjectId();
  const accountId = new mongoose.Types.ObjectId();
  const docs = generateDemoTrades({
    count: PER_USER,
    seed: 1000 + u,
    endDate: new Date("2026-11-30"),
  }).map((t) => ({
    ...t,
    ...deriveTradeFields(t),
    userId,
    accountId,
    tags: t.tags,
    source: "manual",
  }));
  await TradeModel.collection.insertMany(docs);
}

const rows: string[] = [];
for (const n of SIZES) {
  await seedDemo({ count: n, endDate: new Date("2026-11-30T00:00:00Z") });
  const user = await UserModel.findOne({ isDemo: true }).lean();
  const account = await AccountModel.findOne({ userId: user!._id, isDefault: true })
    .sort(DEFAULT_ACCOUNT_SORT)
    .lean();
  const scope: Scope = { userId: user!._id, accountId: account!._id };
  const { token } = await createDemoSession(SECRET);
  const auth = `Bearer ${token}`;
  const dashboard = () =>
    Promise.all(
      ["summary", "equity?range=ALL", "calendar?month=2026-11", "risk"].map((p) =>
        request(app).get(`/api/v1/analytics/${p}`).set("Authorization", auth),
      ),
    );

  // Pipelines with indexes
  const eqIdx = await time(() => TradeModel.aggregate(equityPipeline(scope, "Asia/Kolkata")));
  const sumIdx = await time(() => TradeModel.aggregate(summaryPipeline(scope, "Asia/Kolkata")));
  // API: no cache vs warm in-memory cache
  setCache(noCache);
  const apiCold = await time(dashboard);
  setCache(new MemoryCache());
  await dashboard();
  const apiWarm = await time(dashboard);
  // Pipelines without secondary indexes
  await TradeModel.collection.dropIndexes();
  const eqNoIdx = await time(() => TradeModel.aggregate(equityPipeline(scope, "Asia/Kolkata")));
  const sumNoIdx = await time(() => TradeModel.aggregate(summaryPipeline(scope, "Asia/Kolkata")));
  await mongoose.connection.syncIndexes();

  rows.push(
    `| ${n.toLocaleString("en-US")} | ${ms(eqNoIdx.p95)} → ${ms(eqIdx.p95)} | ${ms(sumNoIdx.p95)} → ${ms(sumIdx.p95)} | ${ms(apiCold.p95)} | ${ms(apiWarm.p95)} |`,
  );
}

const where = process.env.MONGODB_URI ? "MONGODB_URI" : "in-memory MongoDB";
const out = [
  `### Analytics benchmark (${where}, p95 of ${RUNS} runs, ${(OTHER_USERS * PER_USER).toLocaleString("en-US")} other users' trades in the collection)`,
  "",
  "| Trades | Equity pipeline: no index → index | Summary pipeline: no index → index | Dashboard API (4 calls), no cache | Dashboard API, cache warm |",
  "| ---: | --- | --- | ---: | ---: |",
  ...rows,
  "",
].join("\n");
console.log(out);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, out);

await mongoose.disconnect();
await mem?.stop();
process.exit(0);
