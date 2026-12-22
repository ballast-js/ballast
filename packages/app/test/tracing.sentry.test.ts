import * as Sentry from "@sentry/react-router";
import { beforeAll, describe, expect, it } from "vitest";

import { appServer } from "../src/server.js";
import { joinTransforms } from "@ballast-js/core/transforms";
import type { AppServerTransforms } from "@ballast-js/core/server";
import sentryServerPlugin from "@ballast-js/errors/sentry/server";

// These run the real Sentry SDK, since what matters is how its scopes and traces behave across requests.

const envelopes: any[] = [];
let instrumentations: ReturnType<typeof appServer>["instrumentations"];
let handleRequest: ReturnType<typeof appServer>["handleRequest"];

beforeAll(() => {
  const errors = { use() {}, report() {}, flush: async () => {} };
  const sentryTransforms = sentryServerPlugin({
    sdk: Sentry,
    tracing: true,
    init: {
      dsn: "https://key@o1.ingest.sentry.io/1",
      tracesSampleRate: 1,
      transport: () => ({
        send: async (envelope: unknown) => {
          envelopes.push(envelope);
          return {};
        },
        flush: async () => true,
      }),
    },
  });

  ({ instrumentations, handleRequest } = appServer(
    {
      errors: errors as never,
      // The app's own handler first, so that it's the one Sentry wraps
      transforms: joinTransforms<AppServerTransforms>([
        {
          appServer: [
            (server) => ({
              ...server,
              handleRequest: async () => new Response("page"),
            }),
          ],
        },
        sentryTransforms,
      ]),
    },
  ));
});

/** Runs a request through the instrumentations as React Router does: the last one is outermost */
async function handle(
  url: string,
  headers: Record<string, string> = {},
  inside?: () => unknown,
) {
  const hooks: ((
    next: () => Promise<unknown>,
    info: unknown,
  ) => Promise<void>)[] = [];
  for (const instrumentation of instrumentations!) {
    instrumentation.handler!({
      instrument: (hooked: any) => hooked.request && hooks.push(hooked.request),
    } as never);
  }
  const info = { request: new Request(url, { headers }) };
  const innermost = async () => {
    await inside?.();
    return { status: "success" as const };
  };
  await hooks.reduce(
    (next, hook) => () => hook(next, info) as Promise<never>,
    innermost,
  )();
}

/** The trace each request's segment span was sent under, by path */
async function sentTraces() {
  await Sentry.flush(1000);
  const spans = envelopes.flatMap((envelope) =>
    envelope[1].flatMap((item: any) => item[1].items ?? []),
  );
  return Object.fromEntries(
    spans
      .filter((span: any) => span.is_segment)
      .map((span: any) => [span.attributes["url.path"].value, span.trace_id]),
  );
}

/** The name each request's segment span was sent under, by path */
async function sentNames() {
  await Sentry.flush(1000);
  const spans = envelopes.flatMap((envelope) =>
    envelope[1].flatMap((item: any) => item[1].items ?? []),
  );
  return Object.fromEntries(
    spans
      .filter((span: any) => span.is_segment)
      .map((span: any) => [span.attributes["url.path"].value, span.name]),
  );
}

/** What React Router gives the request handler for a page: the matched routes, each with only its own part of the path */
function pageFor(...paths: (string | undefined)[]) {
  return {
    staticHandlerContext: {
      matches: paths.map((path) => ({ route: { path } })),
    },
  } as never;
}

describe("tracing", () => {
  it("starts each request on a trace of its own", async () => {
    await handle("https://example.test/first");
    await handle("https://example.test/second");
    const traces = await sentTraces();
    expect(traces["/first"]).toMatch(/^[0-9a-f]{32}$/);
    expect(traces["/second"]).toMatch(/^[0-9a-f]{32}$/);
    expect(traces["/first"]).not.toBe(traces["/second"]);
  });

  it("keeps what a request does inside it on the same trace as its request span", async () => {
    let inside: string | undefined;
    await handle("https://example.test/with-children", {}, () => {
      inside = Sentry.getActiveSpan()?.spanContext().traceId;
    });
    expect(inside).toBeDefined();
    expect((await sentTraces())["/with-children"]).toBe(inside);
  });

  it("continues the trace a request arrives with", async () => {
    const traceId = "0123456789abcdef0123456789abcdef";
    await handle("https://example.test/continued", {
      "sentry-trace": `${traceId}-89c8651786263c89-1`,
      baggage: `sentry-trace_id=${traceId},sentry-sampled=true,sentry-public_key=key`,
    });
    expect((await sentTraces())["/continued"]).toBe(traceId);
  });

  it("keeps what one request records out of the next", async () => {
    await handle("https://example.test/tagged", {}, () =>
      Sentry.getIsolationScope().setTag("only", "this request"),
    );
    let seen: unknown;
    await handle(
      "https://example.test/untagged",
      {},
      () => (seen = Sentry.getIsolationScope().getScopeData().tags["only"]),
    );
    expect(seen).toBeUndefined();
  });

  it("names a page after the full pattern of the routes it matched, not just the last one's part of it", async () => {
    const page = (url: string, ...paths: (string | undefined)[]) => {
      const request = new Request(url);
      return handle(url, {}, async () => {
        await handleRequest(
          request,
          200,
          new Headers(),
          pageFor(...paths),
          {} as never,
        );
      });
    };
    await page(
      "https://example.test/schedules/3/shifts",
      undefined,
      "schedules/:scheduleId",
      "shifts",
    );
    await page(
      "https://example.test/schedules/3",
      undefined,
      "schedules/:scheduleId",
      undefined,
    );
    await page("https://example.test/about", undefined, "about");
    await page("https://example.test/", undefined, undefined);

    const names = await sentNames();
    expect(names["/schedules/3/shifts"]).toBe(
      "GET /schedules/:scheduleId/shifts",
    );
    expect(names["/schedules/3"]).toBe("GET /schedules/:scheduleId");
    expect(names["/about"]).toBe("GET /about");
    expect(names["/"]).toBe("GET /");
  });
});
