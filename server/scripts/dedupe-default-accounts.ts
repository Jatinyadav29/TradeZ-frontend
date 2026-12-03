/*
 * One-off migration (ADR-24): merge duplicate default accounts, then build the unique index.
 *   cd server && MONGODB_URI="mongodb+srv://…/tradez?…" npm run migrate:dedupe-accounts -- --dry-run
 *   cd server && MONGODB_URI="mongodb+srv://…/tradez?…" npm run migrate:dedupe-accounts
 * Without the env var it reads server/.env. Add REDIS_URL to drop cached analytics for affected users.
 * Safe to run twice: the second run finds nothing to merge and the index already exists.
 * --dry-run prints what would change and writes nothing (no merge, no index build).
 */
import { z } from "zod";
import { loadDotEnv } from "../src/config/dotenv.js";
import { connectDb, disconnectDb } from "../src/lib/db.js";
import { createRedisCache, setCache } from "../src/lib/cache.js";
import { AccountModel } from "../src/models/Account.js";
import {
  dedupeDefaultAccounts,
  formatDedupeSummary,
} from "../src/services/migrations/dedupe-default-accounts.js";

loadDotEnv();
const parsed = z
  .object({
    MONGODB_URI: z.string().min(1, "MONGODB_URI is required (Atlas connection string)"),
    REDIS_URL: z.string().optional(),
  })
  .safeParse(process.env);
if (!parsed.success) {
  console.error(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n"));
  process.exit(1);
}
const { MONGODB_URI, REDIS_URL } = parsed.data;
const dryRun = process.argv.includes("--dry-run");

// No index sync on connect: the unique index can only be built once duplicates are gone.
const db = await connectDb(MONGODB_URI, { syncIndexes: false });
console.log(`Connected to database "${db.name}" on ${db.host}${dryRun ? " (dry run)" : ""}`);
if (REDIS_URL && !dryRun) setCache(createRedisCache(REDIS_URL));

let exitCode = 0;
try {
  const result = await dedupeDefaultAccounts({ dryRun });
  console.log(formatDedupeSummary(result));

  if (dryRun) {
    console.log("Dry run: no changes written; the account indexes were not touched.");
  } else {
    // Step 2, only after the dedupe: build userId_default_unique (and any other missing Account index).
    await AccountModel.syncIndexes();
    const has = (await AccountModel.collection.indexes()).some(
      (i) => i.name === "userId_default_unique",
    );
    console.log(`Account indexes synced; userId_default_unique ${has ? "present" : "MISSING"}.`);
    if (!has) exitCode = 1;
  }
} catch (err) {
  console.error(err);
  exitCode = 1;
} finally {
  await disconnectDb();
}
process.exit(exitCode);
