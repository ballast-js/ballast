import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { uploadSourceMaps } from "../src/sourcemaps.js";

function bundle() {
  const dir = mkdtempSync(path.join(tmpdir(), "ballast-sourcemaps-"));
  writeFileSync(
    path.join(dir, "bundle.mjs"),
    "export const x = 1;\n//# sourceMappingURL=bundle.mjs.map\n",
  );
  writeFileSync(
    path.join(dir, "bundle.mjs.map"),
    JSON.stringify({ version: 3, sources: ["a.ts"], names: [], mappings: "AAAA" }),
  );
  return dir;
}

afterEach(() => vi.unstubAllEnvs());

// Against the real Sentry CLI, so that a change to its API fails here. Without a token nothing is sent.
describe("uploadSourceMaps", () => {
  it("injects debug IDs and deletes the maps when there's no token", async () => {
    vi.stubEnv("SENTRY_AUTH_TOKEN", "");
    const dir = bundle();

    await uploadSourceMaps(dir, { envFile: false });

    expect(readFileSync(path.join(dir, "bundle.mjs"), "utf-8")).toMatch(
      /debugId/,
    );
    expect(existsSync(path.join(dir, "bundle.mjs.map"))).toBe(false);
  }, 30_000);

  it("keeps the maps when asked", async () => {
    vi.stubEnv("SENTRY_AUTH_TOKEN", "");
    const dir = bundle();

    await uploadSourceMaps(dir, { envFile: false, keepSourceMaps: true });

    expect(existsSync(path.join(dir, "bundle.mjs.map"))).toBe(true);
  }, 30_000);
});
