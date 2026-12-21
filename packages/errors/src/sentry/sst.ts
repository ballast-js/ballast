import type {
  AppInfraTransforms,
  InfraFunctionArgs,
} from "@ballast-js/core/sst";
import type { Transform } from "@ballast-js/core/transforms";

function uploadAfterBuild(
  finalizeRelease: boolean,
): Transform<InfraFunctionArgs> {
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

export async function sentryAppInfraTransform({
  browserDsn,
}: { browserDsn?: unknown } = {}) {
  const release = await sentryRelease();

  // `object &` because a constraint with only optional properties refuses options that have no `transforms`
  return <T extends object & { transforms?: AppInfraTransforms }>(
    options: T,
  ): T => ({
    ...options,
    transforms: {
      ...options.transforms,
      environment: [
        ...(options.transforms?.environment ?? []),
        (env, { stage }) => ({
          ...env,
          SENTRY_ENVIRONMENT: stage,
          ...(release ? { SENTRY_RELEASE: release } : {}),
        }),
      ],
      function: [
        ...(options.transforms?.function ?? []),
        uploadAfterBuild(false),
      ],
      webServer: [
        ...(options.transforms?.webServer ?? []),
        uploadAfterBuild(true),
      ],
      webBuildEnvironment: [
        ...(options.transforms?.webBuildEnvironment ?? []),
        (env, { stage }) => ({
          ...env,
          ...(browserDsn
            ? {
                VITE_SENTRY_DSN: browserDsn,
                VITE_SENTRY_ENVIRONMENT: stage,
                ...(release ? { VITE_SENTRY_RELEASE: release } : {}),
              }
            : {}),
        }),
      ],
    },
  });
}
