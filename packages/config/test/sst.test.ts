import { beforeEach, describe, expect, test, vi } from "vitest";
import { defineConfig, deployed, secret, variable } from "../src/index";
import { sstConfigInfra } from "../src/sst";

const created: [string, string | undefined][] = [];

class Secret {
  constructor(
    readonly name: string,
    placeholder?: string,
  ) {
    created.push([name, placeholder]);
  }
}

class Linkable {
  constructor(
    readonly name: string,
    readonly definition: { properties: { value: unknown } },
  ) {}
}

const manifest = defineConfig({
  DATABASE_URL: secret(),
  STRIPE_KEY: secret().optionalLocally(),
  OPTIONAL_KEY: secret().optional(),
  QUEUE_URL: deployed().optionalLocally(),
  OVERRIDE: variable().optional(),
});

describe("sstConfigInfra", () => {
  beforeEach(() => {
    created.length = 0;
    vi.stubGlobal("sst", { Secret, Linkable });
    vi.stubGlobal("$util", { secret: (value: string) => `secret(${value})` });
  });

  test("creates each secret under its own name, with a placeholder only if it may be unset", () => {
    const { links, secrets, environment } = sstConfigInfra(manifest, { QUEUE_URL: "q" });
    expect(created).toEqual([
      ["DATABASE_URL", undefined],
      ["STRIPE_KEY", undefined],
      ["OPTIONAL_KEY", ""],
    ]);
    expect(links).toHaveLength(3);
    expect(Object.keys(secrets)).toEqual(["DATABASE_URL", "STRIPE_KEY", "OPTIONAL_KEY"]);
    expect(environment).toEqual({ QUEUE_URL: "q" });
  });

  test("links a secret given a value under its own name, instead of creating an SST secret", () => {
    const { links, secrets, environment } = sstConfigInfra(manifest, { QUEUE_URL: "q", DATABASE_URL: "from-ssm" });

    expect(created.map(([name]) => name)).toEqual(["STRIPE_KEY", "OPTIONAL_KEY"]);
    expect(secrets["DATABASE_URL"]).toMatchObject({
      name: "DATABASE_URL",
      definition: { properties: { value: "secret(from-ssm)" } },
    });
    expect(links).toContain(secrets["DATABASE_URL"]);
    // Linked, not put in the environment with the settings that aren't secret
    expect(environment).toEqual({ QUEUE_URL: "q" });
  });

  test("stops the deploy when a deployed value is missing", () => {
    expect(() => sstConfigInfra(manifest, {})).toThrow("QUEUE_URL");
  });
});
