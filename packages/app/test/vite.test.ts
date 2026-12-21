import { databaseAppViteOptionsTransform } from "@ballast-js/database/vite";
import { sentryOrchestrionPlugin } from "@sentry/server-utils/orchestrion/vite";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "vite";
import { describe, expect, it } from "vitest";

import { appVite } from "../src/vite.js";

const entry = fileURLToPath(new URL("./fixtures/db-entry.mjs", import.meta.url));

/** The `config` hook of a plugin, called as Vite calls it */
function configFor(plugin: Plugin, command: "build" | "serve") {
  const hook = plugin.config as (config: object, env: { command: string; mode: string }) => { ssr?: { noExternal?: string[] } } | void;
  return hook({}, { command, mode: "production" });
}

/** The code of a server build of the fixture, with Sentry's build-time instrumentation on */
async function serverBuild(plugins: Plugin[]) {
  const result = await build({
    configFile: false,
    logLevel: "silent",
    plugins: [...plugins, sentryOrchestrionPlugin() as Plugin],
    build: { ssr: entry, write: false },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((one) => ("output" in one ? one.output : []));
  return outputs.map((chunk) => ("code" in chunk ? chunk.code : "")).join("\n");
}

describe("appVite", () => {
  it("bundles what the app asks for in a production build", () => {
    expect(configFor(appVite({ bundle: ["twilio"] }), "build")).toEqual({ ssr: { noExternal: ["twilio"] } });
  });

  it("leaves vite dev alone", () => {
    expect(configFor(appVite(), "serve")).toBeUndefined();
  });

  // The reason `bundle` exists: what Sentry instruments is only what goes through the build.
  it("gets pg instrumented by Sentry's build-time instrumentation, with the database transform", async () => {
    const code = await serverBuild([appVite(databaseAppViteOptionsTransform({}))]);
    expect(code).toContain('tracingChannel("orchestrion:pg:query")');
    expect(code).toContain('tracingChannel("orchestrion:pg:connect")');
  }, 60_000);

  it("leaves pg uninstrumented without it", async () => {
    const code = await serverBuild([appVite()]);
    expect(code).not.toContain('tracingChannel("orchestrion:pg:query")');
  }, 60_000);
});
