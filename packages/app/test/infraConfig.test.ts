import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { loadInfraTransforms } from "../src/aws/infraConfig.js";

let root: string;
beforeEach(async () => (root = await mkdtemp(path.join(tmpdir(), "ballast-infra-"))));
afterEach(() => rm(root, { recursive: true, force: true }));

it("loads with the app's own Vite, not whichever one is nearest to the code running", async () => {
  // Stands in for the app's Vite, so it's plain which one was used
  const vite = path.join(root, "node_modules", "vite");
  await mkdir(vite, { recursive: true });
  await writeFile(path.join(vite, "package.json"), JSON.stringify({ name: "vite", type: "module", exports: "./index.js" }));
  await writeFile(
    path.join(vite, "index.js"),
    `export const resolveConfig = async () => ({});
    export const createRunnableDevEnvironment = () => ({
      init: async () => {},
      runner: { import: async (id) => ({ default: () => ({ loadedByAppVite: id }) }) },
    });`,
  );

  expect(await loadInfraTransforms(root, [{ name: "stub", sstInfra: { module: "./infra" } }])).toEqual([
    { loadedByAppVite: path.join(root, "infra") },
  ]);
});
