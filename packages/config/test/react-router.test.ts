import { describe, expect, test } from "vitest";
import { defineConfig, secret, variable } from "../src/index";
import { envSecrets } from "../src/env";
import { loadEnv } from "../src/react-router";

const manifest = defineConfig({
  REQUIRED: secret(),
  LOCALLY_OPTIONAL: secret().optionalLocally(),
  OPTIONAL: secret().optional(),
  PLAIN: variable(),
});
const prerendering = { IS_RR_BUILD_REQUEST: "yes", PLAIN: "p" };

describe("loadEnv while prerendering", () => {
  test("prefers the adapter's value to a stand-in", () => {
    const secrets = { read: (name: string) => (name === "REQUIRED" ? "from-adapter" : undefined) };

    expect(loadEnv(manifest, { secrets, source: prerendering }).REQUIRED).toBe("from-adapter");
  });

  test("stands in for an adapter that reads nothing from the environment", () => {
    const secrets = { read: () => undefined };

    expect(loadEnv(manifest, { secrets, source: prerendering }).REQUIRED).toBe("not-given-to-the-build");
  });

  test("stands in for required secrets only", () => {
    expect(loadEnv(manifest, { secrets: envSecrets, source: prerendering })).toEqual({ REQUIRED: "not-given-to-the-build", PLAIN: "p" });
  });

  test("keeps a value the build does have, and replaces an empty one", () => {
    expect(loadEnv(manifest, { secrets: envSecrets, source: { ...prerendering, REQUIRED: "real" } }).REQUIRED).toBe("real");
    expect(loadEnv(manifest, { secrets: envSecrets, source: { ...prerendering, REQUIRED: "" } }).REQUIRED).toBe("not-given-to-the-build");
  });

  test("doesn't require the deploy's secrets of a production build", () => {
    const source = { ...prerendering, NODE_ENV: "production" };

    expect(() => loadEnv(manifest, { secrets: envSecrets, source })).not.toThrow();
  });

  test("still requires plain variables", () => {
    expect(() => loadEnv(manifest, { secrets: envSecrets, source: { IS_RR_BUILD_REQUEST: "yes" } })).toThrow("PLAIN");
  });

  test("stands in for nothing at other times", () => {
    expect(() => loadEnv(manifest, { secrets: envSecrets, source: { PLAIN: "p" } })).toThrow("REQUIRED");
  });
});
