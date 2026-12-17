import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The tests run against a real Postgres server; see test/globalSetup.ts. They share one database, so one file at a
    // time.
    globalSetup: ["./test/globalSetup.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
