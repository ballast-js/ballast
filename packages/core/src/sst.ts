import type { TransformList } from "./transforms.js";

export type InfraContext = { stage: string };
export type InfraEnvironment<Value = unknown> = Record<string, Value>;
export type InfraFunctionArgs = {
  hook?: { postbuild?: (dir: string) => Promise<void> };
};

export type InfraInstallContext = InfraContext & {
  /** What the function is for. `web` is the web app's server function. */
  role: "web" | "migrator" | "sweep" | "jobsConsumer";
  /** Whether the app has a jobs queue */
  jobs: boolean;
};

export type InfraPermission<Value = unknown> = {
  actions: string[];
  resources: Value[];
};

export type AppInfraTransforms<Value = unknown> = {
  environment?: ((
    env: InfraEnvironment,
    context: InfraContext,
  ) => InfraEnvironment<Value>)[];
  webBuildEnvironment?: ((
    env: InfraEnvironment,
    context: InfraContext,
  ) => InfraEnvironment<Value>)[];
  function?: TransformList<InfraFunctionArgs>;
  webServer?: TransformList<InfraFunctionArgs>;
  /** The AWS permissions every function is given */
  permissions?: TransformList<InfraPermission<Value>[]>;
  /**
   * Packages installed in a function for its architecture instead of bundled, such as native modules. Each list starts
   * with what plugins need there, and is asked for once per kind of function.
   */
  install?: TransformList<string[], [InfraInstallContext]>;
};
