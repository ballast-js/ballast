import type { SstInfraPluginFactory } from "@ballast-js/core/plugin";
import type { SstInfraFunctionArgs } from "@ballast-js/core/sst";
import type { Transform } from "@ballast-js/core/transforms";

function uploadAfterBuild(
  finalizeRelease: boolean,
): Transform<SstInfraFunctionArgs> {
  return (fn) => ({
    ...fn,
    hook: {
      postbuild: async (dir: string) => {
        if (fn.hook?.postbuild) {
          await fn.hook.postbuild(dir);
        }

        const { uploadSourceMaps } =
          await import("@ballast-js/errors/sentry/sourcemaps");
        await uploadSourceMaps(dir, { finalizeRelease });
      },
    },
  });
}

/** The part of a function's args used here. Not in core's type: SST's own `nodejs` is wider than any one Ballast needs. */
export type InstrumentedFunctionArgs = SstInfraFunctionArgs & { nodejs?: { plugins?: string } };

/** Sentry's instrumentation, added as each function is bundled. An app with plugins of its own keeps those instead. */
async function instrumentAtBuild(): Promise<Transform<SstInfraFunctionArgs>> {
  const { relative } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = (globalThis as { $cli?: { paths: { root: string } } }).$cli?.paths.root ?? process.cwd();
  const plugins = relative(root, fileURLToPath(new URL("./esbuild.js", import.meta.url)));
  return (fn: InstrumentedFunctionArgs): InstrumentedFunctionArgs => {
    if (fn.nodejs?.plugins) {
      console.warn("[Sentry] A function has `nodejs.plugins` of its own, so it's built without Sentry's instrumentation");
      return fn;
    }
    return { ...fn, nodejs: { ...fn.nodejs, plugins } };
  };
}

/** The release Sentry events are tagged with. It must match the one the web build's source maps are uploaded under. */
async function sentryRelease() {
  if (process.env["SENTRY_RELEASE"]) return process.env["SENTRY_RELEASE"];
  if (process.env["GITHUB_SHA"]) return process.env["GITHUB_SHA"];
  const { execSync } = await import("node:child_process");
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf-8" }).trim();
  } catch {
    return undefined;
  }
}

export type SentrySstOptions = {
  /**
   * The name of the setting that holds the browser SDK's DSN. Its value is built into the web app, with the stage and
   * release. It has to be a `deployed` or `variable` setting: a secret isn't in the environment to be read.
   */
  browserDsn?: string;
  /** `SentryPluginOptions.lambda`: without it, generated handlers don't report to Sentry, so aren't instrumented */
  lambda?: string;
};

/** The `sentry()` plugin's transforms for `sstAppInfra` */
const sentryInfraPlugin: SstInfraPluginFactory<SentrySstOptions> = async ({
  browserDsn,
  lambda,
}) => {
  const release = await sentryRelease();

  return {
    environment: [
      (env, { stage }) => ({
        ...env,
        SENTRY_ENVIRONMENT: stage,
        ...(release ? { SENTRY_RELEASE: release } : {}),
      }),
    ],
    function: [uploadAfterBuild(false), ...(lambda ? [await instrumentAtBuild()] : [])],
    webServer: [uploadAfterBuild(true)],
    webBuildEnvironment: [
      (env, { stage }) => {
        if (!browserDsn) return env;
        const dsn = env[browserDsn];
        if (!dsn) {
          console.warn(
            `[Sentry] Nothing will be sent from the browser: ${browserDsn} has no value for this deploy, or is a secret`,
          );
          return env;
        }
        return {
          ...env,
          VITE_SENTRY_DSN: dsn,
          VITE_SENTRY_ENVIRONMENT: stage,
          ...(release ? { VITE_SENTRY_RELEASE: release } : {}),
        };
      },
    ],
  };
};

export default sentryInfraPlugin;
