import { execFile } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";
import { afterEach, describe, expect, it, vi } from "vitest";
import { uploadSourceMaps } from "../../src/sentry/sourcemaps.js";

function bundle() {
  const dir = mkdtempSync(path.join(tmpdir(), "ballast-sourcemaps-"));
  writeFileSync(
    path.join(dir, "bundle.mjs"),
    "export const x = 1;\n//# sourceMappingURL=bundle.mjs.map\n",
  );
  writeFileSync(
    path.join(dir, "bundle.mjs.map"),
    JSON.stringify({
      version: 3,
      sources: ["a.ts"],
      names: [],
      mappings: "AAAA",
    }),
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

// Stands in for Sentry: enough of its API to accept an upload, recording what was asked of it.
async function stubSentry() {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    request.resume();
    request.on("end", () => {
      const origin = `http://${request.headers.host}`;
      const body = request.url?.includes("chunk-upload")
        ? {
            url: `${origin}/api/0/organizations/acme/chunk-upload/`,
            chunkSize: 8_388_608,
            chunksPerRequest: 64,
            maxRequestSize: 33_554_432,
            maxFileSize: 2_147_483_648,
            maxWait: 60,
            concurrency: 1,
            hashAlgorithm: "sha1",
            compression: ["gzip"],
            accept: ["artifact_bundles", "artifact_bundles_v2"],
          }
        : { state: "created", missingChunks: [] };
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { requests, server, url: `http://127.0.0.1:${port}` };
}

describe("uploadSourceMaps with a token", () => {
  // Assembling is a call on the organization, which the CLI refuses when it limits the session to the project.
  it("finishes the upload", async () => {
    const sentry = await stubSentry();
    vi.stubEnv("SENTRY_URL", sentry.url);
    vi.stubEnv("SENTRY_HOST", sentry.url);
    vi.stubEnv("SENTRY_AUTH_TOKEN", "test-token");
    vi.stubEnv("SENTRY_ORG", "acme");
    vi.stubEnv("SENTRY_PROJECT", "web");
    vi.stubEnv(
      "SENTRY_CONFIG_DIR",
      mkdtempSync(path.join(tmpdir(), "ballast-sentry-config-")),
    );
    vi.stubEnv("SENTRY_CLI_NO_TELEMETRY", "1");

    try {
      await uploadSourceMaps(bundle(), { envFile: false });
    } finally {
      sentry.server.close();
    }

    expect(sentry.requests).toContainEqual(
      expect.stringMatching(/^POST .*\/artifactbundle\/assemble\/$/),
    );
  }, 30_000);
});

const packageDir = fileURLToPath(new URL("..", import.meta.url));

// SST bundles sst.config.ts, and this module with it. Anything the bundle pulls in of the Sentry CLI can no longer
// find the files the CLI loads by relative path, which only shows once the bundle runs.
describe("uploadSourceMaps bundled the way SST bundles sst.config.ts", () => {
  it.each([false, true])(
    "finishes the upload (minified: %s)",
    async (minify) => {
      // Inside the package, as SST's bundle is inside the app, so that Node can resolve from it
      const cache = path.join(packageDir, "node_modules", ".cache");
      mkdirSync(cache, { recursive: true });
      const outDir = mkdtempSync(path.join(cache, "bundled-"));
      const outfile = path.join(outDir, "config.mjs");
      const sentry = await stubSentry();

      try {
        await build({
          stdin: {
            contents: `import { uploadSourceMaps } from "../src/sentry/sourcemaps.ts";
              await uploadSourceMaps(process.argv[2], { envFile: false });`,
            resolveDir: packageDir,
          },
          bundle: true,
          minify,
          platform: "node",
          format: "esm",
          outfile,
          banner: {
            js: "import { createRequire as topLevelCreateRequire } from 'module';const require = topLevelCreateRequire(import.meta.url);",
          },
        });

        // A process of its own with a new home, as in CI
        const home = mkdtempSync(path.join(tmpdir(), "ballast-home-"));
        await promisify(execFile)(process.execPath, [outfile, bundle()], {
          env: {
            PATH: process.env.PATH,
            HOME: home,
            SENTRY_CONFIG_DIR: home,
            SENTRY_URL: sentry.url,
            SENTRY_HOST: sentry.url,
            SENTRY_AUTH_TOKEN: "test-token",
            SENTRY_ORG: "acme",
            SENTRY_PROJECT: "web",
            // Sends none of the CLI's telemetry, but unlike SENTRY_CLI_NO_TELEMETRY still loads its code
            DO_NOT_TRACK: "1",
          },
        });
      } finally {
        sentry.server.close();
        rmSync(outDir, { recursive: true, force: true });
      }

      expect(sentry.requests).toContainEqual(
        expect.stringMatching(/^POST .*\/artifactbundle\/assemble\/$/),
      );
    },
    60_000,
  );
});
