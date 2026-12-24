import { describe, expect, test } from "vitest";
import { loadEnv } from "../src/env";
import { defineConfig, secret, variable } from "../src/index";
import { sstSecrets } from "../src/sst-secrets";

describe("loadEnv with no adapter", () => {
  test("reads the source, without throwing", () => {
    const manifest = defineConfig({ DATABASE_URL: secret(), PLAIN: variable() });
    const source = { DATABASE_URL: "from-env", PLAIN: "from-env" };

    expect(loadEnv(manifest, { secrets: null, source })).toEqual(source);
  });

  test("doesn't require a secret that's optional locally, even in Lambda", () => {
    const manifest = defineConfig({ STRIPE_KEY: secret().optionalLocally() });

    expect(loadEnv(manifest, { secrets: null, source: { AWS_LAMBDA_FUNCTION_NAME: "worker" } })).toEqual({});
  });
});

// The real `sst`, outside SST: nothing is linked
describe("loadEnv with sstSecrets and nothing linked", () => {
  test("reads the source, without throwing", () => {
    const manifest = defineConfig({ DATABASE_URL: secret() });
    const source = { DATABASE_URL: "from-env" };

    expect(loadEnv(manifest, { secrets: sstSecrets, source })).toEqual(source);
  });
});

describe("loadEnv with sstSecrets in Lambda", () => {
  const manifest = defineConfig({
    STRIPE_KEY: secret().optionalLocally(),
    OPTIONAL_KEY: secret().optional(),
  });
  const lambda = { AWS_LAMBDA_FUNCTION_NAME: "worker" };

  test("fails when a function lacks a secret that a deploy requires", () => {
    expect(() => loadEnv(manifest, { secrets: sstSecrets, source: lambda })).toThrow("worker has no value for STRIPE_KEY.");
  });

  test("accepts it from the environment, and lets a truly optional one be unset", () => {
    expect(loadEnv(manifest, { secrets: sstSecrets, source: { ...lambda, STRIPE_KEY: "k" } })).toEqual({ STRIPE_KEY: "k" });
  });

  test("doesn't require it outside Lambda", () => {
    expect(loadEnv(manifest, { secrets: sstSecrets, source: {} })).toEqual({});
  });
});
