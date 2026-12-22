import { describe, expect, it } from "vitest";

import { defineBallast, type ModuleRef } from "../src/plugin.js";

describe("defineBallast", () => {
  it("returns the config, keeping the manifest's type", () => {
    const manifest = { DATABASE_URL: "setting" };
    const config = defineBallast({ manifest, plugins: [{ name: "database" }] });
    const name: string = config.manifest.DATABASE_URL;
    expect(name).toBe("setting");
    expect(config.plugins).toEqual([{ name: "database" }]);
  });

  // The annotations are the check: `yarn typecheck` fails if this is allowed
  it("takes a module's options from a file or as written, not both", () => {
    // @ts-expect-error
    const ref: ModuleRef = { module: "m", options: "./app/o", args: {} };
    expect(ref.module).toBe("m");
  });
});
