import { describe, expect, test, vi } from "vitest";

// Stands in for an app that doesn't have `sst` installed: importing it fails
vi.mock("sst", () => {
  throw new Error("sst is not installed");
});

describe("without sst installed", () => {
  test.each(["../src/env", "../src/react-router"])("%s loads settings", async (entry) => {
    const { envSecrets } = await import("../src/env");
    const { loadEnv } = (await import(entry)) as typeof import("../src/env");
    const { defineConfig, secret } = await import("../src/index");

    expect(loadEnv(defineConfig({ KEY: secret() }), { secrets: envSecrets, source: { KEY: "k" } })).toEqual({ KEY: "k" });
  });

  test("the SST adapter doesn't load, which shows the stand-in works", async () => {
    await expect(import("../src/sst-secrets")).rejects.toThrow("vi.mock");
  });
});
