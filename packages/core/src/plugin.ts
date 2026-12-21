/**
 * The shape of a Ballast plugin, and of the config that lists an app's plugins.
 *
 * A config is read by the Vite build and by `sst.config.ts`, and its plugins feed code that runs in the browser, on the
 * server and at deploy time. So a plugin only *describes* where its transforms are, by module name, and each of those
 * gets just the modules meant for it. Keep this module, and any config, free of imports that only work in one of them.
 */
import type { AppClientTransforms } from "./client.js";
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

export type BallastPlugin = {
  name: string;
  /** For `appClient`, in the browser */
  client?: ModuleRef;
  /** For `appServer` */
  server?: ModuleRef;
  /** For `appInfra`, in `sst.config.ts` */
  infra?: ModuleRef;
  /** For `appVite`, in `vite.config.ts` */
  vite?: ModuleRef;
};

export type ClientPluginFactory<Options = never> = (
  options: Options,
) => AppClientTransforms;

export type ServerPluginFactory<Options = never> = (
  options: Options,
) => AppServerTransforms;

export type InfraPluginFactory<Options = never> = (
  options: Options,
) => AppInfraTransforms | Promise<AppInfraTransforms>;

export type VitePluginFactory<Options = never> = (
  options: Options,
) => ViteTransforms;

export type BallastConfig<Manifest = unknown> = {
  /** The app's settings, from `@ballast-js/config`'s `defineConfig` */
  manifest: Manifest;
  /** Their transforms run in this order */
  plugins: BallastPlugin[];
};

/** For `ballast.config.ts`: checks the config's type, and returns it */
export function defineBallast<Manifest>(
  config: BallastConfig<Manifest>,
): BallastConfig<Manifest> {
  return config;
}
