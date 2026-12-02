import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { connectDb, disconnectDb } from "./lib/db.js";
import { clerkVerifier } from "./lib/clerk.js";

async function main() {
  await connectDb(env.MONGODB_URI);
  const app = createApp({
    verifyClerkToken: clerkVerifier(env.CLERK_SECRET_KEY),
    demoSecret: env.DEMO_JWT_SECRET,
    corsOrigins: env.CORS_ORIGIN,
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
