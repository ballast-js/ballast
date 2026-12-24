import { describe, expect, test } from "vitest";
import { envSecrets, loadEnv } from "../src/env";
import { defineConfig, secret, variable } from "../src/index";
import { sstSecrets } from "../src/sst-secrets";

describe("loadEnv with envSecrets", () => {
  test("reads the source", () => {
    const manifest = defineConfig({ DATABASE_URL: secret(), PLAIN: variable() });
    const source = { DATABASE_URL: "from-env", PLAIN: "from-env" };

    expect(loadEnv(manifest, { secrets: envSecrets, source })).toEqual(source);
  });

  test("doesn't require a secret that's optional locally, even in Lambda", () => {
    const manifest = defineConfig({ STRIPE_KEY: secret().optionalLocally() });

    expect(loadEnv(manifest, { secrets: envSecrets, source: { AWS_LAMBDA_FUNCTION_NAME: "worker" } })).toEqual({});
  });
});

describe("loadEnv with envSecrets in production", () => {
  const manifest = defineConfig({
    STRIPE_KEY: secret().optionalLocally(),
    OPTIONAL_KEY: secret().optional(),
  });
  const production = { NODE_ENV: "production" };

  test("fails without a secret that a deploy requires", () => {
    expect(() => loadEnv(manifest, { secrets: envSecrets, source: production })).toThrow("No value for STRIPE_KEY,");
  });

  test("accepts it, and lets a truly optional one be unset", () => {
    expect(loadEnv(manifest, { secrets: envSecrets, source: { ...production, STRIPE_KEY: "k" } })).toEqual({ STRIPE_KEY: "k" });
  });

  test.each(["development", "test", undefined])("doesn't require it when NODE_ENV is %s", (NODE_ENV) => {
    expect(loadEnv(manifest, { secrets: envSecrets, source: { NODE_ENV } })).toEqual({});
  });
});

describe("loadEnv with no secrets", () => {
  test("reads everything else from the source, and no secret", () => {
    const manifest = defineConfig({ KEY: secret().optional(), PLAIN: variable() });

    expect(loadEnv(manifest, { secrets: null, source: { KEY: "k", PLAIN: "p" } })).toEqual({ PLAIN: "p" });
  });

  test("fails for a required secret", () => {
    const manifest = defineConfig({ KEY: secret() });

    expect(() => loadEnv(manifest, { secrets: null, source: { KEY: "k" } })).toThrow("KEY");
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

  test("requires it in production outside Lambda too, as in a container", () => {
    expect(() => loadEnv(manifest, { secrets: sstSecrets, source: { NODE_ENV: "production" } })).toThrow("No value for STRIPE_KEY,");
  });
});
