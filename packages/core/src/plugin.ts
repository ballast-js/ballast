/**
 * The shape of a Ballast plugin, and of the config that lists an app's plugins.
 *
 * A config is read by the Vite build and by `sst.config.ts`, and its plugins feed code that runs in the browser, on the
 * server and at deploy time. So a plugin only *describes* where its transforms are, by module name, and each of those
 * gets just the modules meant for it. Keep this module, and any config, free of imports that only work in one of them.
 */
import type { AppClientTransforms } from "./client.js";
import type { LambdaTransforms } from "./lambda.js";
import type { MiddlewareTransforms } from "./middleware.js";
import type { AppServerTransforms } from "./server.js";
import type { AppInfraTransforms } from "./sst.js";
import type { ViteTransforms } from "./vite.js";

export type Json =
  string | number | boolean | null | Json[] | { [key: string]: Json };

/** Where to find one of a plugin's factories, and what to call it with: an app file, plain values, or neither */
export type ModuleRef = {
  /** A module whose default export is the factory. A path starting with `.` is from the app's root. */
  module: string;
} & (
  | {
      /** An app file whose default export is passed to the factory, for values that only exist in the running code */
      options?: string;
      args?: never;
    }
  | {
      /** Passed to the factory as written here */
      args?: Json;
      options?: never;
    }
);

export type BallastPlugin<
  Name extends string = string,
  DeployOptions = unknown,
> = {
  name: Name;
  /** For `appClient`, in the browser */
  client?: ModuleRef;
  /** For `appServer` */
  server?: ModuleRef;
  /** For `appInfra`, in `sst.config.ts` */
  infra?: ModuleRef;
  /** For `virtual:ballast/middleware`, which the app's root route exports */
  middleware?: ModuleRef;
  /** For `ballast`, in `vite.config.ts` */
  vite?: ModuleRef;
  /** For the handlers `appInfra` generates, in the Lambda function */
  lambda?: ModuleRef;
  /**
   * App modules that define jobs on the app's queue when imported. The jobs consumer `appInfra` generates imports them.
   * A path starting with `.` is from the app's root.
   */
  jobModules?: string[];
  /**
   * Settings the plugin needs, as `@ballast-js/config`'s `defineConfig` makes them. `appInfra` handles them as it does
   * the manifest's, so the app needn't declare them. One that the app does declare is the app's way.
   */
  settings?: Record<string, unknown>;
  /** Infrastructure the plugin creates in `appInfra`, on top of what `infra` adjusts */
  resources?: {
    /**
     * Imports a module whose default export is an `InfraResource`. It's a function, not a module name, so that SST
     * bundles the module with `sst.config.ts`, which gives it SST's globals.
     */
    load: () => Promise<unknown>;
    /** Passed to the resource, as written here */
    options?: unknown;
  };
  /** Never set: it only carries the type of what `appInfra` takes for this plugin in `pluginOptions` */
  deployOptions?: DeployOptions;
};

/** `appInfra`'s `pluginOptions`: what each plugin takes there, under the plugin's name */
export type PluginDeployOptions<Plugins extends readonly BallastPlugin[]> = {
  [Plugin in Plugins[number] as string extends Plugin["name"]
    ? never
    : Plugin["name"]]?: NonNullable<Plugin["deployOptions"]>;
};

export type ClientPluginFactory<Options = never> = (
  options: Options,
) => AppClientTransforms;

export type ServerPluginFactory<Options = never> = (
  options: Options,
) => AppServerTransforms;

export type MiddlewarePluginFactory<Options = never> = (
  options: Options,
) => MiddlewareTransforms;

export type InfraPluginFactory<Options = never> = (
  options: Options,
) => AppInfraTransforms | Promise<AppInfraTransforms>;

export type LambdaPluginFactory<Options = never> = (
  options: Options,
) => LambdaTransforms;

export type VitePluginFactory<Options = never> = (
  options: Options,
) => ViteTransforms;

export type BallastConfig<
  Manifest = unknown,
  Plugins extends readonly BallastPlugin[] = readonly BallastPlugin[],
> = {
  /** The app's settings, from `@ballast-js/config`'s `defineConfig` */
  manifest: Manifest;
  /** Their transforms run in this order */
  plugins: Plugins;
};

/** For `ballast.config.ts`: checks the config's type, and returns it */
export function defineBallast<
  Manifest,
  const Plugins extends readonly BallastPlugin[],
>(
  config: BallastConfig<Manifest, Plugins>,
): BallastConfig<Manifest, Plugins> {
  return config;
}
