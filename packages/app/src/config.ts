/** For `ballast.config.ts`. It's read by the Vite build, and imports nothing that only works in one place. */
export {
  defineBallast,
  type BallastConfig,
  type BallastPlugin,
  type ClientPluginFactory,
  type SstInfraPluginFactory,
  type ModuleRef,
  type ServerPluginFactory,
  type VitePluginFactory,
} from "@ballast-js/core/plugin";
