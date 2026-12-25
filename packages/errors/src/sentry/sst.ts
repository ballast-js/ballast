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
};

/** The `sentry()` plugin's transforms for `sstAppInfra` */
const sentryInfraPlugin: SstInfraPluginFactory<SentrySstOptions> = async ({
  browserDsn,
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
    function: [uploadAfterBuild(false)],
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
