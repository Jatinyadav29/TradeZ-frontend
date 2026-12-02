import { defineConfig } from "vitest/config";

/**
 * unit:        no database, runs anywhere (`npm test`)
 * integration: needs mongodb-memory-server to download a mongod binary (`npm run test:int`, runs in CI)
 */
export default defineConfig({
  test: {
    environment: "node",
    env: { NODE_ENV: "test" },
    projects: [
      { extends: true, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          setupFiles: ["tests/integration/setup.ts"],
          hookTimeout: 120_000,
          testTimeout: 30_000,
          fileParallelism: false,
        },
      },
    ],
  },
});
