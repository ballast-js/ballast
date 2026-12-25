import type { TransformList } from "./transforms.js";

export type SstInfraContext = { stage: string };
export type SstInfraEnvironment<Value = unknown> = Record<string, Value>;
export type SstInfraFunctionArgs = {
  hook?: { postbuild?: (dir: string) => Promise<void> };
};

export type SstInfraInstallContext = SstInfraContext & {
  /** What the function is for. `web` is the web app's server function. */
  role: "web" | "migrator" | "sweep" | "jobsConsumer";
  /** Whether the app has a jobs queue */
  jobs: boolean;
};

export type SstInfraPermission<Value = unknown> = {
  actions: string[];
  resources: Value[];
};

export type SstAppInfraTransforms<Value = unknown> = {
  environment?: ((
    env: SstInfraEnvironment,
    context: SstInfraContext,
  ) => SstInfraEnvironment<Value>)[];
  webBuildEnvironment?: ((
    env: SstInfraEnvironment,
    context: SstInfraContext,
  ) => SstInfraEnvironment<Value>)[];
  function?: TransformList<SstInfraFunctionArgs>;
  webServer?: TransformList<SstInfraFunctionArgs>;
  /** The AWS permissions every function is given */
  permissions?: TransformList<SstInfraPermission<Value>[]>;
  /**
   * Packages installed in a function for its architecture instead of bundled, such as native modules. Each list starts
   * with what plugins need there, and is asked for once per kind of function.
   */
  install?: TransformList<string[], [SstInfraInstallContext]>;
};
