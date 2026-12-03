import { env, envPresence } from "./config/env.js";
import { createApp } from "./app.js";
import { connectDb, disconnectDb } from "./lib/db.js";
import { clerkVerifier } from "./lib/clerk.js";
import { createRedisCache, getCache, setCache } from "./lib/cache.js";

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
  const app = createApp({
    verifyClerkToken: clerkVerifier({
      secretKey: env.CLERK_SECRET_KEY,
      authorizedParties: env.CORS_ORIGIN,
      authorizedPartyRegex: env.CORS_ORIGIN_REGEX,
    }),
    demoSecret: env.DEMO_JWT_SECRET,
    corsOrigins: env.CORS_ORIGIN,
    corsOriginRegex: env.CORS_ORIGIN_REGEX,
    isProd: env.NODE_ENV === "production",
  });
  const server = app.listen(env.PORT, () => {
    console.log(`tradez-api listening on :${env.PORT}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`${signal} received, shutting down`);
    server.close();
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
