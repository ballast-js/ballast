import { applyTransformList } from "@ballast-js/core/transforms";
import { describe, expect, it } from "vitest";

import { database } from "../src/plugin.js";
import databaseVitePlugin from "../src/vite.js";

describe("the database plugin", () => {
  it("names the module that sets up the build", () => {
    expect(database().vite).toEqual({ module: "@ballast-js/database/vite" });
  });

  it("adds what imports pg to what's bundled", () => {
    const { bundle } = databaseVitePlugin(undefined as never);
    expect(applyTransformList(["twilio"], bundle)).toEqual([
      "twilio",
      "drizzle-orm",
      "@ballast-js/database",
    ]);
  });
});
