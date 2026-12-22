import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  ServerRouter: () => createElement("p", null, "hello from the router"),
}));

const { appServer } = await import("../src/server.js");

function fakes() {
  const sdk = {
    init: vi.fn(),
    captureException: vi.fn(),
    captureMessage: vi.fn(),
    flush: vi.fn(async () => true),
  };
  const errors = {
    use: vi.fn(),
    report: vi.fn(),
    flush: vi.fn(async () => {}),
  };
  return { sdk, errors };
}

const request = (init: RequestInit = {}) =>
  new Request("https://example.com/page", init);
const context = {} as never;
const loadContext = {} as never;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("appServer", () => {
  it("uses the app's own reporter by default", () => {
    const { errors } = fakes();
    const { handleError } = appServer({ errors: errors as never });
    const error = new Error("boom");
    handleError!(error, {
      request: request(),
      context,
      params: {},
    });
    expect(errors.report).toHaveBeenCalledWith(error);
  });

  it("holds each response until reports are sent", async () => {
    const { errors } = fakes();
    const { instrumentations } = appServer({ errors: errors as never });
    let wrapped: ((handle: () => Promise<void>) => Promise<void>) | undefined;
    instrumentations![0]!.handler!({
      instrument: (hooks: any) => (wrapped = hooks.request),
    } as never);
    await wrapped!(async () => {});
    expect(errors.flush).toHaveBeenCalled();
  });

  it("exports the stream timeout, 5 seconds unless told otherwise", () => {
    const { errors } = fakes();
    expect(appServer({ errors: errors as never }).streamTimeout).toBe(5_000);
    expect(
      appServer({ errors: errors as never, streamTimeout: 1000 }).streamTimeout,
    ).toBe(1000);
  });
});

describe("handleRequest", () => {
  const { errors } = fakes();
  const server = appServer({ errors: errors as never });
  // React Router accepts whatever a handler resolves to, so this is typed that way. It's a Response.
  const handleRequest = async (
    ...args: Parameters<typeof server.handleRequest>
  ) => (await server.handleRequest(...args)) as Response;

  it("answers HEAD with the headers alone", async () => {
    const response = await handleRequest(
      request({ method: "HEAD" }),
      200,
      new Headers({ "X-Test": "1" }),
      context,
      loadContext,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Test")).toBe("1");
    expect(await response.text()).toBe("");
  });

  it("streams the page as HTML", async () => {
    const response = await handleRequest(
      request(),
      200,
      new Headers(),
      context,
      loadContext,
    );
    expect(response.headers.get("Content-Type")).toBe("text/html");
    expect(await response.text()).toContain("hello from the router");
  });

  it("waits for the whole page for bots", async () => {
    const response = await handleRequest(
      request({ headers: { "user-agent": "Googlebot/2.1" } }),
      200,
      new Headers(),
      context,
      loadContext,
    );
    expect(await response.text()).toContain("hello from the router");
  });
});
