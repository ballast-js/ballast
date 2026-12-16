import { describe, expect, test } from "vitest";
import { defineConfig, secret, variable } from "../src/index";
import { loadEnv } from "../src/react-router";

const manifest = defineConfig({
  REQUIRED: secret(),
  LOCALLY_OPTIONAL: secret().optionalLocally(),
  OPTIONAL: secret().optional(),
  PLAIN: variable(),
});
const prerendering = { IS_RR_BUILD_REQUEST: "yes", PLAIN: "p" };

describe("loadEnv while prerendering", () => {
  test("stands in for required secrets only", () => {
    expect(loadEnv(manifest, prerendering)).toEqual({ REQUIRED: "not-given-to-the-build", PLAIN: "p" });
  });

  test("keeps a value the build does have, and replaces an empty one", () => {
    expect(loadEnv(manifest, { ...prerendering, REQUIRED: "real" }).REQUIRED).toBe("real");
    expect(loadEnv(manifest, { ...prerendering, REQUIRED: "" }).REQUIRED).toBe("not-given-to-the-build");
  });

  test("still requires plain variables", () => {
    expect(() => loadEnv(manifest, { IS_RR_BUILD_REQUEST: "yes" })).toThrow("PLAIN");
  });

  test("stands in for nothing at other times", () => {
    expect(() => loadEnv(manifest, { PLAIN: "p" })).toThrow("REQUIRED");
  });
});
