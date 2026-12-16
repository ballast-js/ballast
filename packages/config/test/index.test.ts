import { describe, expect, expectTypeOf, test } from "vitest";
import { z } from "zod";
import { defineConfig, deployed, parseEnv, secret, variable } from "../src/index";

const manifest = defineConfig({
  DATABASE_URL: secret(),
  STRIPE_KEY: secret().optionalLocally(),
  OPTIONAL_KEY: secret().optional(),
  JOB_ADAPTER: deployed(z.enum(["async", "sqs"])),
  AWS_REGION: variable(z.string().default("us-east-1")),
});

const valid = { DATABASE_URL: "postgres://x", JOB_ADAPTER: "async" };

describe("parseEnv", () => {
  test("returns the validated values, typed, with defaults", () => {
    const env = parseEnv(manifest, { ...valid, UNRELATED: "1" });
    expect(env).toEqual({ ...valid, AWS_REGION: "us-east-1" });
    expectTypeOf(env.DATABASE_URL).toEqualTypeOf<string>();
    expectTypeOf(env.STRIPE_KEY).toEqualTypeOf<string | undefined>();
    expectTypeOf(env.JOB_ADAPTER).toEqualTypeOf<"async" | "sqs">();
    expectTypeOf(env.AWS_REGION).toEqualTypeOf<string>();
  });

  test("treats an empty string as unset", () => {
    expect(parseEnv(manifest, { ...valid, OPTIONAL_KEY: "" }).OPTIONAL_KEY).toBeUndefined();
    expect(() => parseEnv(manifest, { ...valid, DATABASE_URL: "" })).toThrow(/DATABASE_URL/);
  });

  test("names every setting that's wrong, without its value", () => {
    let message = "";
    try {
      parseEnv(manifest, { JOB_ADAPTER: "hunter2" });
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain("DATABASE_URL");
    expect(message).toContain("JOB_ADAPTER");
    expect(message).not.toContain("hunter2");
  });

  test("records what a deploy needs", () => {
    expect(manifest.STRIPE_KEY.mayBeUnsetAtDeploy).toBe(false);
    expect(manifest.OPTIONAL_KEY.mayBeUnsetAtDeploy).toBe(true);
  });
});
