import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The tests run against a real Postgres server; see test/setup.ts.
    globalSetup: ["./test/globalSetup.ts"],
    setupFiles: ["./test/setup.ts"],
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
