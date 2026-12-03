import { env, envPresence } from "./config/env.js";
import { createApp } from "./app.js";
import { connectDb, disconnectDb } from "./lib/db.js";
import { clerkVerifier } from "./lib/clerk.js";
import { createRedisCache, getCache, setCache } from "./lib/cache.js";
import { MongoSnapshotRepo } from "./market/snapshots.js";
import { createRedisMarketStore, MemoryMarketStore, type MarketStore } from "./market/store.js";
import { startMarketWorker, type MarketWorker } from "./market/worker.js";
import { authenticateToken } from "./middleware/auth.js";
import { originMatcher } from "./lib/cors.js";
import { attachQuoteGateway } from "./realtime/quotes.gateway.js";
import { createClaudeGenerator } from "./insights/llm.js";

/** ADR-27: inline (default) runs the feeds here on a memory store; off reads a separate worker via Redis. */
async function setupMarket(): Promise<{ store: MarketStore; worker: MarketWorker | null }> {
  if (env.MARKET_WORKER === "off") {
    if (!env.REDIS_URL) {
      console.warn("market: MARKET_WORKER=off without REDIS_URL — no quotes will arrive");
      return { store: new MemoryMarketStore(), worker: null };
    }
    console.log("market: reading the standalone worker through Redis");
    return { store: createRedisMarketStore(env.REDIS_URL), worker: null };
  }
  const store = new MemoryMarketStore();
  const worker = await startMarketWorker({
    store,
    snapshots: new MongoSnapshotRepo(),
    binanceWsUrl: env.BINANCE_WS_URL,
    binanceApiUrl: env.BINANCE_API_URL,
    twelveDataApiKey: env.TWELVE_DATA_API_KEY,
    pollMinutes: env.MARKET_POLL_MINUTES,
  });
  console.log(`market: inline worker, ${worker.describe()}`);
  return { store, worker };
}

async function main() {
  // Names only, never values.
  console.log(`env: ${envPresence()}`);
  console.log(
    `cors: origins=[${env.CORS_ORIGIN.join(", ")}] regex=${env.CORS_ORIGIN_REGEX?.source ?? "none"}`,
  );

  const db = await connectDb(env.MONGODB_URI);
  console.log(`mongodb: connected, database "${db.name}"`);
  if (db.name === "test" && env.NODE_ENV === "production") {
    console.warn('mongodb: database is "test" — add /tradez to MONGODB_URI (before the "?")');
  }

  if (env.REDIS_URL) setCache(createRedisCache(env.REDIS_URL));
  console.log(`cache: ${getCache().kind}${env.REDIS_URL ? "" : " (set REDIS_URL to use Redis)"}`);
  const market = await setupMarket();
  const generator = env.ANTHROPIC_API_KEY ? createClaudeGenerator(env.ANTHROPIC_API_KEY) : null;
  console.log(
    generator
      ? `insights: ${generator.model}, ${env.INSIGHTS_DAILY_LIMIT} generations/user/day`
      : "insights: rule-based only (set ANTHROPIC_API_KEY for AI insights)",
  );
  const verifyClerkToken = clerkVerifier({
    secretKey: env.CLERK_SECRET_KEY,
    authorizedParties: env.CORS_ORIGIN,
    authorizedPartyRegex: env.CORS_ORIGIN_REGEX,
  });
  const app = createApp({
    verifyClerkToken,
    demoSecret: env.DEMO_JWT_SECRET,
    corsOrigins: env.CORS_ORIGIN,
    corsOriginRegex: env.CORS_ORIGIN_REGEX,
    isProd: env.NODE_ENV === "production",
    market: { store: market.store, pollMinutes: env.MARKET_POLL_MINUTES },
    insights: { generator, dailyLimit: env.INSIGHTS_DAILY_LIMIT },
  });
  const server = app.listen(env.PORT, () => {
    console.log(`tradez-api listening on :${env.PORT}`);
  });
  const gateway = attachQuoteGateway(server, {
    store: market.store,
    authenticate: (token) =>
      authenticateToken(token, { verifyClerkToken, demoSecret: env.DEMO_JWT_SECRET }),
    isAllowedOrigin: originMatcher(env.CORS_ORIGIN, env.CORS_ORIGIN_REGEX),
  });

  const shutdown = async (signal: string) => {
    console.log(`${signal} received, shutting down`);
    await gateway.close(); // also closes the HTTP server
    market.worker?.stop();
    await market.store.close();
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
