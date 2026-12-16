import { describe, expect, test, vi } from "vitest";
import { loadEnv } from "../src/env";
import { defineConfig, secret, variable } from "../src/index";

vi.mock("sst", () => ({
  Resource: {
    LINKED: { value: "from-link" },
    PLACEHOLDER: { value: "" },
    PLAIN: { value: "from-link" },
  },
}));

describe("loadEnv with links", () => {
  test("prefers a linked secret, but never a link for another kind or an empty placeholder", () => {
    const manifest = defineConfig({
      LINKED: secret(),
      LOCAL: secret(),
      PLACEHOLDER: secret().optional(),
      PLAIN: variable(),
    });
    const source = { LINKED: "from-env", LOCAL: "from-env", PLAIN: "from-env" };

    expect(loadEnv(manifest, source)).toEqual({ ...source, LINKED: "from-link" });
  });
});
