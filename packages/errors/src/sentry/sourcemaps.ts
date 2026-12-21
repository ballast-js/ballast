/**
 * The build-time half of error reporting with Sentry: makes a bundle's stack traces readable. It runs in Node during a
 * build or deploy, not in the app. Needs `@sentry/cli` 4.
 */
import { existsSync, readFileSync } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import path from "node:path";

export type UploadSourceMapsOptions = {
  /** The release the upload belongs to. Defaults to `SENTRY_RELEASE`, then `GITHUB_SHA`. */
  release?: string;
  /** Create the release before uploading, for the step that runs first (a web build, say). */
  createRelease?: boolean;
  /** Finalize the release after uploading, for the one step that runs last. */
  finalizeRelease?: boolean;
  /**
   * A file of `NAME=value` lines to fill in what the environment doesn't have. Defaults to
   * `.env.sentry-build-plugin`, the file Sentry's bundler plugins read.
   */
  envFile?: string | false;
  /** Keep the `.map` files. By default they're deleted, so they aren't deployed. */
  keepSourceMaps?: boolean;
};

function loadEnvFile(file: string) {
  const fullPath = path.resolve(process.cwd(), file);
  if (!existsSync(fullPath)) return;
  for (const line of readFileSync(fullPath, "utf-8").split("\n")) {
    const match = line.match(/^([^=\s#][^=]*)=(.+)$/);
    if (match) process.env[match[1]!] ||= match[2]!.trim();
  }
}

async function deleteSourceMaps(dir: string) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) await deleteSourceMaps(entryPath);
    else if (entry.name.endsWith(".map")) await rm(entryPath);
  }
}

/**
 * Loads the Sentry CLI from `node_modules`, even when a bundler has bundled this module, as SST does with
 * `sst.config.ts`. The CLI loads some of its own files by relative path, which it can't do from inside a bundle. So
 * the name is put together at runtime: a bundler would follow a literal, and a minifier can turn a constant into one.
 */
function importSentryCli(): Promise<typeof import("@sentry/cli")> {
  return import(["@sentry", "cli"].join("/"));
}

/**
 * Injects debug IDs into the bundle in `directory`, uploads its source maps if `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and
 * `SENTRY_PROJECT` are set, and deletes the maps. Use it from a Lambda's build hook:
 *
 * ```ts
 * // in sst.config.ts
 * hook: {
 *   postbuild: async (dir) => {
 *     const { uploadSourceMaps } = await import("@ballast-js/errors/sentry/sourcemaps");
 *     await uploadSourceMaps(dir);
 *   },
 * },
 * ```
 */
export async function uploadSourceMaps(
  directory: string,
  {
    release,
    createRelease = false,
    finalizeRelease = false,
    envFile = ".env.sentry-build-plugin",
    keepSourceMaps = false,
  }: UploadSourceMapsOptions = {},
) {
  if (envFile) loadEnvFile(envFile);
  const {
    SENTRY_AUTH_TOKEN: token,
    SENTRY_ORG: org,
    SENTRY_PROJECT: project,
    SENTRY_RELEASE,
    GITHUB_SHA,
  } = process.env;
  const version = release ?? SENTRY_RELEASE ?? GITHUB_SHA;

  // Imported here so that only a build that uploads needs the CLI installed.
  const { default: createSentrySDK } = await importSentryCli();
  // The token is passed explicitly: left out, the CLI would prefer a developer's own `sentry auth login`.
  // limitToTarget: false, because otherwise the CLI limits the session to the project and refuses the call that
  // finishes an upload, which belongs to the organization.
  const sentry = createSentrySDK({
    token,
    org,
    project,
    limitToTarget: false,
  });

  // Local, so it always runs: the bundle then carries its debug IDs whether or not anything is uploaded.
  await sentry.sourcemap.inject({ directory });

  if (!token || !org || !project) {
    console.log(
      "[Sentry] Skipping source map upload: set SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT",
    );
  } else {
    if (createRelease && version) {
      await sentry.release.create({ orgVersion: version, project });
    }
    // In CI the CLI would otherwise wait for Sentry to process the files, which a deploy has no need to do
    await sentry.sourcemap.upload({ directory, noWait: true });
    if (finalizeRelease && version) {
      await sentry.release.finalize({ orgVersion: version });
    }
  }

  if (!keepSourceMaps) await deleteSourceMaps(directory);
}
