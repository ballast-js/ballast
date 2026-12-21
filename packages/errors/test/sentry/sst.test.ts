import type { AppInfraTransforms } from "@ballast-js/core/sst";
import { applyTransformList } from "@ballast-js/core/transforms";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sentryAppInfraTransform } from "../../src/sentry/sst";

const uploadSourceMaps = vi.fn();
vi.mock("@ballast-js/errors/sentry/sourcemaps", () => ({ uploadSourceMaps }));

const context = { stage: "production" };

type Options = { transforms?: AppInfraTransforms };

/** What the transform adds to an app's options, applied the way `appInfra` applies it */
async function transformsFor(browserDsn?: string) {
  const transform = await sentryAppInfraTransform({ browserDsn });
  return transform<Options>({}).transforms!;
}

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("SENTRY_RELEASE", "abc123");
  uploadSourceMaps.mockReset();
});

describe("sentryAppInfraTransform", () => {
  it("tags every function's events with the stage and release", async () => {
    const { environment } = await transformsFor();
    expect(
      applyTransformList({ EXISTING: "1" }, environment, context),
    ).toEqual({
      EXISTING: "1",
      SENTRY_ENVIRONMENT: "production",
      SENTRY_RELEASE: "abc123",
    });
  });

  it("uses the commit as the release when none is set", async () => {
    vi.stubEnv("SENTRY_RELEASE", "");
    vi.stubEnv("GITHUB_SHA", "def456");
    const { environment } = await transformsFor();
    expect(applyTransformList({}, environment, context)).toMatchObject({
      SENTRY_RELEASE: "def456",
    });
  });

  it("uploads each function's source maps without finalizing the release", async () => {
    const { function: functions } = await transformsFor();
    const fn = applyTransformList({}, functions);
    await fn.hook!.postbuild!("/dir");
    expect(uploadSourceMaps).toHaveBeenLastCalledWith("/dir", {
      finalizeRelease: false,
    });
  });

  it("finalizes the release in the web function alone", async () => {
    const { webServer } = await transformsFor();
    const server = applyTransformList({}, webServer);
    await server.hook!.postbuild!("/web");
    expect(uploadSourceMaps).toHaveBeenLastCalledWith("/web", {
      finalizeRelease: true,
    });
  });

  it("ships the browser SDK its DSN, with the stage and release", async () => {
    const { webBuildEnvironment } = await transformsFor("browser-dsn");
    expect(
      applyTransformList({ EXISTING: "1" }, webBuildEnvironment, context),
    ).toEqual({
      EXISTING: "1",
      VITE_SENTRY_DSN: "browser-dsn",
      VITE_SENTRY_ENVIRONMENT: "production",
      VITE_SENTRY_RELEASE: "abc123",
    });
  });

  it("leaves the browser build alone without a DSN", async () => {
    const { webBuildEnvironment } = await transformsFor();
    expect(applyTransformList({}, webBuildEnvironment, context)).toEqual({});
  });

  // The type annotation is the check: `yarn typecheck` fails if the transform narrows the options
  it("takes the app's other options, and keeps their types", async () => {
    const transform = await sentryAppInfraTransform();
    const options = transform({ mail: true });
    const mail: boolean = options.mail;
    expect(mail).toBe(true);
  });

  it("adds to what the app already transforms, and keeps its build hooks", async () => {
    const earlier = vi.fn(async () => {});
    const transform = await sentryAppInfraTransform();
    const { function: functions, environment } = transform<Options>({
      transforms: {
        environment: [(env) => ({ ...env, EARLIER: "1" })],
        function: [(fn) => ({ ...fn, hook: { postbuild: earlier } })],
      },
    }).transforms!;

    expect(applyTransformList({}, environment, context)).toMatchObject({
      EARLIER: "1",
      SENTRY_ENVIRONMENT: "production",
    });
    await applyTransformList({}, functions).hook!.postbuild!("/dir");
    expect(earlier).toHaveBeenCalledWith("/dir");
    expect(uploadSourceMaps).toHaveBeenCalledOnce();
  });
});
