/**
 * The esbuild plugins for SST's `nodejs.plugins`, which `sentry()` gives each function: they add Sentry's instrumentation
 * of libraries, such as `pg`, while the function is bundled. A bundle leaves nothing to hook into once it runs.
 *
 * SST runs plugins in a process of its own, which passes on `onResolve` and `onLoad` and nothing else, so Sentry's plugin
 * is adapted to that here. SST (4.17) also tests each `filter` against the word "undefined" rather than the path, so the
 * adapter asks for everything and filters for itself.
 */
import { createRequire } from "node:module";
import { join } from "node:path";

type Args = { path: string; namespace?: string };
type Result = { contents?: unknown; loader?: string } | null | undefined;
type Callback = (args: Args) => Result | Promise<Result>;
type Register = (options: { filter: RegExp }, callback: Callback) => void;
export type SstPluginBuild = { onResolve: Register; onLoad: Register };
export type EsbuildPlugin = { name: string; setup: (build: any) => void };

export function forSst(plugin: EsbuildPlugin): EsbuildPlugin {
  return {
    name: plugin.name,
    setup(build: SstPluginBuild) {
      plugin.setup({
        initialOptions: {},
        onStart: (callback: () => void) => callback(),
        // SST never calls it
        onEnd: () => {},
        // Failing sends Sentry's plugin to its own fallback for the modules that the code it adds imports
        resolve: async () => ({ errors: [{}] }),
        onResolve: (options: { filter: RegExp }, callback: Callback) =>
          build.onResolve({ filter: /.*/ }, (args) => (options.filter.test(args.path) ? callback(args) : undefined)),
        onLoad: (options: { filter: RegExp }, callback: Callback) =>
          build.onLoad({ filter: /.*/ }, async (args) => {
            if (!options.filter.test(args.path)) return undefined;
            // SST asks about every namespace, and waits forever for a callback that throws
            if (args.namespace && args.namespace !== "file") return undefined;
            try {
              const result = await callback(args);
              if (!result) return undefined;
              // SST knows no `default` loader, and sends the contents as JSON text
              return {
                contents: typeof result.contents === "string" ? result.contents : Buffer.from(result.contents as Uint8Array).toString("utf8"),
                loader: /\.[cm]?ts$/.test(args.path) ? "ts" : "js",
              };
            } catch (error) {
              console.error(`[Sentry] Couldn't instrument ${args.path}:`, error);
              return undefined;
            }
          }),
      });
    },
  };
}

/** Sentry's plugin, from the SDK the app depends on. `appRoot` is where `sst.config.ts` is. */
export async function sentryPlugins(appRoot: string): Promise<EsbuildPlugin[]> {
  try {
    const fromApp = createRequire(join(appRoot, "package.json"));
    const fromSdk = createRequire(fromApp.resolve("@sentry/aws-serverless"));
    const { sentryOrchestrionPlugin } = fromSdk("@sentry/server-utils/orchestrion/esbuild");
    return [forSst(sentryOrchestrionPlugin())];
  } catch (error) {
    console.warn("[Sentry] Functions are built without instrumentation:", error);
    return [];
  }
}

export default await sentryPlugins(process.cwd());
