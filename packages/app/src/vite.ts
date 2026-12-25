import type { BallastConfig, ModuleRef, VitePluginFactory } from "@ballast-js/core/plugin";
import { applyTransformList, joinTransforms } from "@ballast-js/core/transforms";
import type { ViteTransforms } from "@ballast-js/core/vite";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runnerImport, type Plugin } from "vite";

export type BallastViteOptions = {
  /** Packages to bundle into the server build, rather than leave to load from `node_modules` at runtime. */
  bundle?: string[];
  /** The Ballast config, from Vite's root. Defaults to `ballast.config.ts`, which an app doesn't need to have. */
  configFile?: string;
};

const DEFAULT_CONFIG_FILE = "ballast.config.ts";
const SIDES = ["client", "server", "middleware"] as const;
type Side = (typeof SIDES)[number];
const virtualId = (side: Side) => `virtual:ballast/${side}`;
const JOIN_MODULE = "@ballast-js/core/transforms";

/** A module name as written in a config: a path starting with `.` is from the app's root */
const fromRoot = (root: string, module: string) => (module.startsWith(".") ? path.resolve(root, module) : module);

/** The code of a virtual module: the transforms of every plugin that has some for this side, joined */
function transformsModule(root: string, side: Side, refs: ModuleRef[]) {
  const file = (module: string) => JSON.stringify(fromRoot(root, module));
  return [
    `import { applyTransformList, joinTransforms } from "${JOIN_MODULE}";`,
    ...refs.flatMap((ref, i) => [
      `import factory${i} from ${file(ref.module)};`,
      ref.options
        ? `import options${i} from ${file(ref.options)};`
        : `const options${i} = ${JSON.stringify(ref.args) ?? "undefined"};`,
    ]),
    `const transforms = joinTransforms([${refs.map((_, i) => `factory${i}(options${i})`).join(", ")}]);`,
    // Middleware is given to the app as the list itself, for its root route to export
    side === "middleware" ? "export default applyTransformList([], transforms.middleware);" : "export default transforms;",
  ].join("\n");
}

/**
 * For `vite.config.ts`: reads the app's Ballast config, gives the app its plugins' transforms as
 * `virtual:ballast/client` and `virtual:ballast/server`, and their middleware as `virtual:ballast/middleware`, and sets
 * up what goes into the server build.
 *
 * ```ts
 * import { ballast } from "@ballast-js/app/vite";
 *
 * export default defineConfig({ plugins: [ballast(), reactRouter()] });
 * ```
 *
 * Without a config, all three are empty. For drizzle, list `pgDatabase()` from `@ballast-js/database/plugin` in the
 * config.
 */
export function ballast(options: BallastViteOptions = {}): Plugin {
  let root = process.cwd();
  let config: BallastConfig | undefined;
  /** The files that what's loaded here came from, so the dev server can start again when one changes */
  const watched = new Set<string>();

  /** Notes every file resolved while loading, the one asked for included, which `runnerImport`'s `dependencies` leaves out */
  const watchResolved: Plugin = {
    name: "ballast-watch",
    enforce: "pre",
    async resolveId(source, importer, resolveOptions) {
      const resolved = await this.resolve(source, importer, { ...resolveOptions, skipSelf: true });
      if (resolved && path.isAbsolute(resolved.id) && !resolved.id.includes("/node_modules/")) {
        watched.add(path.resolve(resolved.id));
      }
      return resolved;
    },
  };

  async function load(module: string) {
    const loaded = await runnerImport<{ default?: unknown }>(fromRoot(root, module), {
      root,
      configFile: false,
      logLevel: "error",
      plugins: [watchResolved],
    });
    if (loaded.module.default === undefined) throw new Error(`${module} has no default export`);
    return loaded.module.default;
  }

  async function loadConfig() {
    const file = path.resolve(root, options.configFile ?? DEFAULT_CONFIG_FILE);
    // Watched even when there isn't one, so that adding it is noticed
    watched.add(file);
    if (!existsSync(file)) {
      if (options.configFile) throw new Error(`There's no Ballast config at ${file}`);
      return undefined;
    }
    return (await load(file)) as BallastConfig;
  }

  /** What the config's plugins add to the server build */
  async function viteTransforms() {
    const all: ViteTransforms[] = [];
    for (const { vite } of config?.plugins ?? []) {
      if (!vite) continue;
      const factory = (await load(vite.module)) as VitePluginFactory<unknown>;
      all.push(factory(vite.options ? await load(vite.options) : vite.args));
    }
    return joinTransforms<ViteTransforms>(all);
  }

  return {
    name: "ballast-app",
    async config(userConfig, { command }) {
      root = path.resolve(userConfig.root ?? ".");
      watched.clear();
      config = await loadConfig();
      const bundle = applyTransformList(options.bundle ?? [], (await viteTransforms()).bundle);
      // Production builds only, so `vite dev` loads packages as it usually does
      if (command !== "build") return;
      return { ssr: { noExternal: bundle } };
    },
    configureServer(server) {
      server.watcher.add([...watched]);
      server.watcher.on("all", (_event, file) => {
        if (watched.has(path.resolve(file))) void server.restart();
      });
    },
    resolveId(id, importer) {
      const side = SIDES.find((s) => id === virtualId(s));
      if (side) return `\0${virtualId(side)}`;
      // Found from here rather than from the app's root, as an app needn't depend on `core` itself
      if (id === JOIN_MODULE && importer?.startsWith("\0virtual:ballast/")) {
        return this.resolve(id, fileURLToPath(import.meta.url), { skipSelf: true });
      }
    },
    load(id) {
      const side = SIDES.find((s) => id === `\0${virtualId(s)}`);
      if (!side) return;
      // The server's transforms and middleware can hold settings and code that mustn't reach the browser
      if (side !== "client" && this.environment.config.consumer === "client") {
        this.error(`${virtualId(side)} can't be imported by browser code`);
      }
      return transformsModule(
        root,
        side,
        (config?.plugins ?? []).flatMap((plugin) => plugin[side] ?? []),
      );
    },
  };
}
