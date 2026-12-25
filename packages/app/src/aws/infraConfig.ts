/**
 * Loads the infrastructure transforms of a Ballast config's plugins for `sstAppInfra`, in the Node process where SST runs
 * `sst.config.ts`.
 *
 * SST bundles `sst.config.ts` and what it imports, the Ballast config included. The config only *names* its plugins'
 * modules, though, so those are loaded here as it runs. Vite does it (SST leaves `vite` out of the bundle), as Node
 * alone can't follow the app's TypeScript.
 */
import type { BallastPlugin, SstInfraPluginFactory } from "@ballast-js/core/plugin";
import type { SstAppInfraTransforms } from "@ballast-js/core/sst";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Loading through Vite sets `NODE_ENV` to `development` when it's unset, which the web app's build would then inherit */
async function keepingNodeEnv<T>(run: () => Promise<T>): Promise<T> {
  const before = process.env["NODE_ENV"];
  try {
    return await run();
  } finally {
    if (before === undefined) delete process.env["NODE_ENV"];
    else process.env["NODE_ENV"] = before;
  }
}

/**
 * The app's own Vite. A bare `import("vite")` would be looked for from wherever SST writes its bundle of
 * `sst.config.ts`, which is inside `.sst/platform`, where SST keeps a much older Vite of its own.
 */
async function appVite(root: string): Promise<typeof import("vite")> {
  const resolved = createRequire(path.join(root, "package.json")).resolve("vite");
  return import(pathToFileURL(resolved).href);
}

/**
 * A loader for the app's modules, which gives each one's default export. It's left open, as a plugin may `import()`
 * something long after it's loaded (in a build hook, say), which a closed one refuses. It holds nothing that would
 * keep the process running.
 */
async function moduleLoader(root: string) {
  const { createRunnableDevEnvironment, resolveConfig } = await appVite(root);
  const environment = await keepingNodeEnv(async () => {
    const config = await resolveConfig({ root, configFile: false, logLevel: "error" }, "serve");
    const created = createRunnableDevEnvironment("ssr", config, { runnerOptions: { hmr: false }, hot: false });
    await created.init();
    return created;
  });

  return (module: string) =>
    keepingNodeEnv(async () => {
      // A path starting with `.` is from the app's root
      const id = module.startsWith(".") ? path.resolve(root, module) : module;
      const loaded = (await environment.runner.import(id)) as { default?: unknown };
      if (loaded.default === undefined) throw new Error(`${module} has no default export`);
      return loaded.default;
    });
}

/** The infrastructure transforms of each plugin that has some, in the plugins' order */
export async function loadInfraTransforms(root: string, plugins: readonly BallastPlugin[]) {
  const refs = plugins.flatMap((plugin) => plugin.sstInfra ?? []);
  const transforms: SstAppInfraTransforms[] = [];
  if (refs.length === 0) return transforms;

  const load = await moduleLoader(root);
  for (const ref of refs) {
    const factory = (await load(ref.module)) as SstInfraPluginFactory<unknown>;
    transforms.push(await factory(ref.options ? await load(ref.options) : ref.args));
  }
  return transforms;
}
