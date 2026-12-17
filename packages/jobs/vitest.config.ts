import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The work claims tests run against a real Postgres server; see test/globalSetup.ts.
    globalSetup: ["./test/globalSetup.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
