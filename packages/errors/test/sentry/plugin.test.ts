import { describe, expect, it } from "vitest";

import { sentry } from "../../src/sentry/plugin";

describe("sentry", () => {
  it("points each side at its module and the app's options", () => {
    expect(
      sentry({ client: "./c", server: "./s", lambda: "./l", browserDsn: "SENTRY_DSN" }),
    ).toEqual({
      name: "sentry",
      client: { module: "@ballast-js/errors/sentry/client", options: "./c" },
      server: { module: "@ballast-js/errors/sentry/server", options: "./s" },
      lambda: { module: "@ballast-js/errors/sentry/lambda", options: "./l" },
      sstInfra: {
        module: "@ballast-js/errors/sentry/sst",
        args: { browserDsn: "SENTRY_DSN", lambda: "./l" },
      },
    });
  });

  it("leaves out the browser and server without their options", () => {
    const plugin = sentry();
    expect(plugin.client).toBeUndefined();
    expect(plugin.server).toBeUndefined();
    expect(plugin.sstInfra).toBeDefined();
  });
});
