import { describe, expect, it } from "vitest";

import { databaseAppViteOptionsTransform } from "../src/vite.js";

describe("databaseAppViteOptionsTransform", () => {
  it("bundles drizzle-orm", () => {
    expect(databaseAppViteOptionsTransform({})).toEqual({
      bundle: ["drizzle-orm"],
    });
  });

  it("adds to what the app already bundles", () => {
    expect(databaseAppViteOptionsTransform({ bundle: ["twilio"] })).toEqual({
      bundle: ["twilio", "drizzle-orm"],
    });
  });
});
