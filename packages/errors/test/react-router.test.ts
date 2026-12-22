import { createRequestHandler, type ServerBuild } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createErrorReporter, testAdapter } from "../src/index.js";
import { reactRouterErrors, skipRoutineErrors } from "../src/react-router.js";
import type { ReactRouterErrorsOptions } from "@ballast-js/core/errors";

const failing = () => {
  throw new Error("boom");
};

/** A reporter whose tracker takes a while to send, as a real one does. */
function slowReporter() {
  const adapter = testAdapter();
  const sent: unknown[] = [];
  const errors = createErrorReporter({
    adapter: {
      ...adapter,
      flush: async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        sent.push(...adapter.reports.splice(0));
      },
    },
  });
  return { errors, sent };
}

/** The smallest server build React Router's own request handler will take. */
function build(
  errors: ReturnType<typeof slowReporter>["errors"],
  options?: ReactRouterErrorsOptions,
): ServerBuild {
  const route = (id: string, path: string, module: object) => ({
    id,
    path,
    parentId: "root",
    module,
  });
  const routes = {
    root: {
      id: "root",
      path: "",
      module: { default: () => null, ErrorBoundary: () => null },
    },
    page: route("page", "page", {
      default: () => null,
      loader: failing,
      action: failing,
    }),
    resource: route("resource", "resource", { loader: failing }),
    fine: route("fine", "fine", { loader: () => "ok" }),
  };
  return {
    routes,
    entry: {
      module: {
        default: () => new Response("<html>", { status: 500 }),
        ...reactRouterErrors(errors, options),
      },
    },
    assets: {
      routes,
      version: "1",
      url: "",
      entry: { module: "", imports: [] },
    },
    future: {},
    ssr: true,
    isSpaMode: false,
    prerender: [],
    publicPath: "/",
    basename: "/",
    assetsBuildDirectory: "",
    routeDiscovery: { mode: "lazy", manifestPath: "/__manifest" },
  } as unknown as ServerBuild;
}

describe("reactRouterErrors", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["a page load", new Request("http://app.test/page")],
    [
      "a form post to a page",
      new Request("http://app.test/page", { method: "POST", body: "" }),
    ],
    ["a data request", new Request("http://app.test/page.data")],
    [
      "a data request that posts",
      new Request("http://app.test/page.data", { method: "POST", body: "" }),
    ],
    ["a resource route", new Request("http://app.test/resource")],
  ])(
    "has sent the report by the time it responds to %s",
    async (_name, request) => {
      const { errors, sent } = slowReporter();

      await createRequestHandler(build(errors), "production")(request);

      expect(sent).toMatchObject([{ error: { message: "boom" } }]);
    },
  );

  it("reports nothing for a path that isn't there, or the wrong method", async () => {
    const { errors, sent } = slowReporter();
    const handle = createRequestHandler(build(errors), "production");

    await handle(new Request("http://app.test/nope.data"));
    await handle(
      new Request("http://app.test/fine", { method: "POST", body: "" }),
    );

    expect(sent).toEqual([]);
  });

  it("uses the report function it is given", async () => {
    const { errors, sent } = slowReporter();
    const report = vi.fn();

    await createRequestHandler(
      build(errors, { report }),
      "production",
    )(new Request("http://app.test/resource"));

    expect(report).toHaveBeenCalledOnce();
    expect(sent).toEqual([]);
  });

  it("still responds when the report function throws", async () => {
    const { errors } = slowReporter();
    const report = () => {
      throw new Error("tracker is broken");
    };

    const response = await createRequestHandler(
      build(errors, { report }),
      "production",
    )(new Request("http://app.test/resource"));

    expect(response.status).toBe(500);
  });
});

describe("skipRoutineErrors", () => {
  const response = (status: number) => ({
    status,
    statusText: "",
    internal: true,
    data: null,
  });

  it("passes an error on, with everything that came with it", () => {
    const report = vi.fn();
    const error = new Error("boom");

    skipRoutineErrors(report)(error, { pattern: "/page" });

    expect(report).toHaveBeenCalledWith(error, { pattern: "/page" });
  });

  it.each([404, 405])("skips a %i", (status) => {
    const report = vi.fn();

    skipRoutineErrors(report)(response(status));

    expect(report).not.toHaveBeenCalled();
  });

  it("passes on other error responses", () => {
    const report = vi.fn();

    skipRoutineErrors(report)(response(500));

    expect(report).toHaveBeenCalledOnce();
  });
});
