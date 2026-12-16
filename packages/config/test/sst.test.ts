import { beforeEach, describe, expect, test, vi } from "vitest";
import { defineConfig, deployed, secret, variable } from "../src/index";
import { configInfra } from "../src/sst";

const created: [string, string | undefined][] = [];

class Secret {
  constructor(
    readonly name: string,
    placeholder?: string,
  ) {
    created.push([name, placeholder]);
  }
}

const manifest = defineConfig({
  DATABASE_URL: secret(),
  STRIPE_KEY: secret().optionalLocally(),
  OPTIONAL_KEY: secret().optional(),
  QUEUE_URL: deployed().optionalLocally(),
  OVERRIDE: variable().optional(),
});

describe("configInfra", () => {
  beforeEach(() => {
    created.length = 0;
    vi.stubGlobal("sst", { Secret });
  });

  test("creates each secret under its own name, with a placeholder only if it may be unset", () => {
    const { links, secrets, environment } = configInfra(manifest, { QUEUE_URL: "q" });
    expect(created).toEqual([
      ["DATABASE_URL", undefined],
      ["STRIPE_KEY", undefined],
      ["OPTIONAL_KEY", ""],
    ]);
    expect(links).toHaveLength(3);
    expect(Object.keys(secrets)).toEqual(["DATABASE_URL", "STRIPE_KEY", "OPTIONAL_KEY"]);
    expect(environment).toEqual({ QUEUE_URL: "q" });
  });

  test("stops the deploy when a deployed value is missing", () => {
    expect(() => configInfra(manifest, {})).toThrow("QUEUE_URL");
  });
});
