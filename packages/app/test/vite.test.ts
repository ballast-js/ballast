import { sentryOrchestrionPlugin } from "@sentry/server-utils/orchestrion/vite";
import { fileURLToPath } from "node:url";
import { build, createServer, type InlineConfig, type Plugin, type Rollup } from "vite";
import { describe, expect, it, vi } from "vitest";

import { ballast } from "../src/vite.js";

const entry = fileURLToPath(new URL("./fixtures/db-entry.mjs", import.meta.url));

/** An app with a `ballast.config.ts`, and the directory above it, which has none */
const app = fileURLToPath(new URL("./fixtures/ballast-app", import.meta.url));
const noConfig = fileURLToPath(new URL("./fixtures", import.meta.url));

/** An app whose config lists the real `pgDatabase()` and `sentry()` plugins */
const pluginsApp = fileURLToPath(new URL("./fixtures/plugins-app", import.meta.url));

/** The `config` hook of a plugin, called as Vite calls it */
async function configFor(plugin: Plugin, command: "build" | "serve", root = noConfig) {
  const hook = plugin.config as (
    config: object,
    env: { command: string; mode: string },
  ) => Promise<{ ssr?: { noExternal?: string[] } } | void>;
  return hook({ root }, { command, mode: "production" });
}

const viteConfig = (plugins: Plugin[], root = app): InlineConfig => ({
  root,
  configFile: false,
  logLevel: "silent",
  plugins,
});

const codeOf = (result: unknown) =>
  (Array.isArray(result) ? result : [result])
    .flatMap((one) => (one as Rollup.RollupOutput).output)
    .map((chunk) => ("code" in chunk ? chunk.code : ""))
    .join("\n");

const clientBuild = async (plugins: Plugin[], root = app) =>
  codeOf(
    await build({
      ...viteConfig(plugins, root),
      build: { write: false, minify: false, rollupOptions: { input: `${app}/entry.client.ts` } },
    }),
  );

/** The default export of the fixture's server entry, as the dev server runs it */
async function serverTransforms(root: string) {
  const server = await createServer({ ...viteConfig([ballast()], root), server: { middlewareMode: true, ws: false } });
  try {
    return (await server.ssrLoadModule(`${app}/entry.server.ts`))["default"] as Record<string, Function[]>;
  } finally {
    await server.close();
  }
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

describe("ballast", () => {
  it("bundles what the app asks for in a production build", async () => {
    expect(await configFor(ballast({ bundle: ["twilio"] }), "build")).toEqual({ ssr: { noExternal: ["twilio"] } });
  });

  it("leaves what vite dev bundles alone", async () => {
    expect(await configFor(ballast(), "serve", app)).toBeUndefined();
  });

  it("adds what the config's plugins bundle, in their order", async () => {
    expect(await configFor(ballast({ bundle: ["twilio"] }), "build", app)).toEqual({
      ssr: { noExternal: ["twilio", "from-first", "from-second"] },
    });
  });

  it("refuses a config file that isn't there, when the app names one", async () => {
    await expect(configFor(ballast({ configFile: "nope.ts" }), "build")).rejects.toThrow("nope.ts");
  });

  it("gives the server the transforms of every plugin, in order", async () => {
    const transforms = await serverTransforms(app);
    const server = transforms["appServer"]!.reduce((value, transform) => transform(value), {});
    expect(server).toEqual({ names: ["server-marker", "second"] });
  });

  it("gives empty transforms without a config", async () => {
    expect(await serverTransforms(noConfig)).toEqual({});
  });

  it("gives the browser the client's transforms and none of the server's", async () => {
    const code = await clientBuild([ballast()]);
    expect(code).toContain("client-marker");
    expect(code).not.toContain("server-marker");
  });

  it("refuses to give browser code the server's transforms", async () => {
    const importsServer: Plugin = {
      name: "imports-server",
      transform(code, id) {
        if (id.endsWith("entry.client.ts")) return `import "virtual:ballast/server";\n${code}`;
      },
    };
    await expect(clientBuild([ballast(), importsServer])).rejects.toThrow("can't be imported by browser code");
  });

  it("gives the app every plugin's middleware, in order", async () => {
    const load = async (root: string) => {
      const server = await createServer({ ...viteConfig([ballast()], root), server: { middlewareMode: true, ws: false } });
      try {
        return (await server.ssrLoadModule(`${app}/middleware.entry.ts`))["default"] as { from: string }[];
      } finally {
        await server.close();
      }
    };
    expect((await load(app)).map((one) => one.from)).toEqual(["first", "second"]);
    expect(await load(noConfig)).toEqual([]);
  });

  it("refuses to give browser code the middleware", async () => {
    const importsMiddleware: Plugin = {
      name: "imports-middleware",
      transform(code, id) {
        if (id.endsWith("entry.client.ts")) return `import "virtual:ballast/middleware";\n${code}`;
      },
    };
    await expect(clientBuild([ballast(), importsMiddleware])).rejects.toThrow("can't be imported by browser code");
  });

  it("starts the dev server again when the config, or what it loads, changes", async () => {
    const server = await createServer({ ...viteConfig([ballast()]), server: { middlewareMode: true, ws: false } });
    try {
      const restart = vi.spyOn(server, "restart").mockResolvedValue();
      server.watcher.emit("all", "change", `${app}/entry.client.ts`);
      expect(restart).not.toHaveBeenCalled();
      server.watcher.emit("all", "change", `${app}/ballast.config.ts`);
      // A factory named without its extension, and something the config imports
      server.watcher.emit("all", "change", `${app}/plugins/vite.ts`);
      server.watcher.emit("all", "change", fileURLToPath(new URL("../src/config.ts", import.meta.url)));
      expect(restart).toHaveBeenCalledTimes(3);
    } finally {
      await server.close();
    }
  });

  it("gives the browser and server the sentry plugin's transforms", async () => {
    expect(Object.keys(await serverTransforms(pluginsApp)).sort()).toEqual([
      "appServer",
      "errorReporter",
      "handleRequestOptions",
      "reactRouterErrorsOptions",
    ]);
    expect(await clientBuild([ballast()], pluginsApp)).toContain("sentry-client-marker");
  }, 60_000);

  // The reason `bundle` exists: what Sentry instruments is only what goes through the build.
  it("gets pg instrumented by Sentry's build-time instrumentation, with the database plugin", async () => {
    const code = await serverBuild([ballast({ configFile: `${pluginsApp}/ballast.config.ts` })]);
    expect(code).toContain('tracingChannel("orchestrion:pg:query")');
    expect(code).toContain('tracingChannel("orchestrion:pg:connect")');
  }, 60_000);

  it("leaves pg uninstrumented without it", async () => {
    const code = await serverBuild([ballast()]);
    expect(code).not.toContain('tracingChannel("orchestrion:pg:query")');
  }, 60_000);
});
