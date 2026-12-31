import { applyTransformList, joinTransforms } from "@ballast-js/core/transforms";
import type { SstAppInfraTransforms } from "@ballast-js/core/sst";
import { beforeEach, describe, expect, it, vi } from "vitest";
import sentryInfraPlugin, { type InstrumentedFunctionArgs } from "../../src/sentry/sst";

const uploadSourceMaps = vi.fn();
vi.mock("@ballast-js/errors/sentry/sourcemaps", () => ({ uploadSourceMaps }));

const context = { stage: "production" };

const transformsFor = async (browserDsn?: string) =>
  sentryInfraPlugin({ browserDsn });

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("SENTRY_RELEASE", "abc123");
  uploadSourceMaps.mockReset();
});

describe("the Sentry infrastructure transforms", () => {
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

  it("instruments functions as they're built, where their handlers report to Sentry", async () => {
    const { function: functions } = await sentryInfraPlugin({ lambda: "./l" });
    const fn: InstrumentedFunctionArgs = applyTransformList({}, functions);
    expect(fn.nodejs?.plugins).toMatch(/sentry\/esbuild\.js$/);

    const without = await transformsFor();
    expect(applyTransformList({}, without.function)).not.toHaveProperty("nodejs");
  });

  it("leaves a function's own esbuild plugins alone, and says so", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { function: functions } = await sentryInfraPlugin({ lambda: "./l" });
    const own: InstrumentedFunctionArgs = { nodejs: { plugins: "own.mjs" } };
    expect(applyTransformList(own, functions)).toMatchObject({ nodejs: { plugins: "own.mjs" } });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("finalizes the release in the web function alone", async () => {
    const { webServer } = await transformsFor();
    const server = applyTransformList({}, webServer);
    await server.hook!.postbuild!("/web");
    expect(uploadSourceMaps).toHaveBeenLastCalledWith("/web", {
      finalizeRelease: true,
    });
  });

  it("ships the browser SDK the DSN from the named setting, with the stage and release", async () => {
    const { webBuildEnvironment } = await transformsFor("SENTRY_DSN");
    expect(
      applyTransformList(
        { SENTRY_DSN: "dsn" },
        webBuildEnvironment,
        context,
      ),
    ).toEqual({
      SENTRY_DSN: "dsn",
      VITE_SENTRY_DSN: "dsn",
      VITE_SENTRY_ENVIRONMENT: "production",
      VITE_SENTRY_RELEASE: "abc123",
    });
  });

  it("says so when the named setting has no value, and leaves the browser build alone", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { webBuildEnvironment } = await transformsFor("SENTRY_DSN");
    expect(applyTransformList({}, webBuildEnvironment, context)).toEqual({});
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("SENTRY_DSN"));
    warn.mockRestore();
  });

  it("leaves the browser build alone when no setting is named", async () => {
    const { webBuildEnvironment } = await transformsFor();
    expect(applyTransformList({}, webBuildEnvironment, context)).toEqual({});
  });

  it("keeps the build hooks of transforms that ran before it", async () => {
    const earlier = vi.fn(async () => {});
    const { function: functions } = joinTransforms<SstAppInfraTransforms>([
      { function: [(fn) => ({ ...fn, hook: { postbuild: earlier } })] },
      await transformsFor(),
    ]);

    await applyTransformList({}, functions).hook!.postbuild!("/dir");
    expect(earlier).toHaveBeenCalledWith("/dir");
    expect(uploadSourceMaps).toHaveBeenCalledOnce();
  });
});
