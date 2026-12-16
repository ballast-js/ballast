import { describe, expect, test } from "vitest";
import { loadEnv } from "../src/env";
import { defineConfig, secret, variable } from "../src/index";

// The real `sst`, outside SST: nothing is linked
describe("loadEnv with nothing linked", () => {
  test("reads the source, without throwing", () => {
    const manifest = defineConfig({ DATABASE_URL: secret(), PLAIN: variable() });
    const source = { DATABASE_URL: "from-env", PLAIN: "from-env" };

    expect(loadEnv(manifest, source)).toEqual(source);
  });
});

describe("loadEnv in Lambda", () => {
  const manifest = defineConfig({
    STRIPE_KEY: secret().optionalLocally(),
    OPTIONAL_KEY: secret().optional(),
  });
  const lambda = { AWS_LAMBDA_FUNCTION_NAME: "worker" };

  test("fails when a function lacks a secret that a deploy requires", () => {
    expect(() => loadEnv(manifest, lambda)).toThrow("worker has no value for STRIPE_KEY.");
  });

  test("accepts it from the environment, and lets a truly optional one be unset", () => {
    expect(loadEnv(manifest, { ...lambda, STRIPE_KEY: "k" })).toEqual({ STRIPE_KEY: "k" });
  });

  test("doesn't require it outside Lambda", () => {
    expect(loadEnv(manifest, {})).toEqual({});
  });
});
