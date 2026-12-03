import mongoose from "mongoose";

/**
 * Connect without Mongoose's automatic per-model index build (it would race the explicit sync and
 * fail silently); indexes are built by `syncIndexesSafely` unless `syncIndexes: false`
 * (the dedupe migration builds them only after it has removed duplicates).
 */
export async function connectDb(uri: string, opts: { syncIndexes?: boolean } = {}) {
  mongoose.set("strictQuery", true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, autoIndex: false });
  if (opts.syncIndexes !== false) await syncIndexesSafely();
  return mongoose.connection;
}

/**
 * Build schema indexes, one collection at a time. A failing index (e.g. the unique default-account
 * index while duplicates still exist — run `npm run migrate:dedupe-accounts`) is logged, not fatal,
 * so the API still starts. Returns the names of the collections whose indexes failed.
 */
export async function syncIndexesSafely(): Promise<string[]> {
  const result = await mongoose.connection.syncIndexes({ continueOnError: true });
  const failed: string[] = [];
  for (const [name, outcome] of Object.entries(result)) {
    if (outcome instanceof Error) {
      failed.push(name);
      console.warn(`mongodb: index sync failed for ${name}: ${outcome.message}`);
    }
  }
  return failed;
}

export async function disconnectDb() {
  await mongoose.disconnect();
}
