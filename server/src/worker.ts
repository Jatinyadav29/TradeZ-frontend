import { env, envPresence } from "./config/env.js";
import { connectDb, disconnectDb } from "./lib/db.js";
import { MongoSnapshotRepo } from "./market/snapshots.js";
import { createRedisMarketStore } from "./market/store.js";
import { startMarketWorker } from "./market/worker.js";

/**
 * Standalone market worker (ADR-27, separate mode): run with the API on MARKET_WORKER=off.
 * Both processes need the same REDIS_URL — Redis is the only link between them.
 */
async function main() {
  console.log(`env: ${envPresence()}`);
  if (!env.REDIS_URL)
    throw new Error("The standalone market worker needs REDIS_URL (the API reads quotes from it).");

  // The API builds indexes (ADR-25); the worker only reads/writes marketsnapshots.
  const db = await connectDb(env.MONGODB_URI, { syncIndexes: false });
  console.log(`mongodb: connected, database "${db.name}"`);
  const store = createRedisMarketStore(env.REDIS_URL);

  const worker = await startMarketWorker({
    store,
    snapshots: new MongoSnapshotRepo(),
    binanceWsUrl: env.BINANCE_WS_URL,
    binanceApiUrl: env.BINANCE_API_URL,
    twelveDataApiKey: env.TWELVE_DATA_API_KEY,
    pollMinutes: env.MARKET_POLL_MINUTES,
  });
  console.log(`market worker: ${worker.describe()}`);

  const shutdown = async (signal: string) => {
    console.log(`${signal} received, stopping market worker`);
    worker.stop();
    await store.close();
    await disconnectDb();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
