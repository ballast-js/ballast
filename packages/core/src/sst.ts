import type { TransformList } from "./transforms.js";

export type InfraContext = { stage: string };
export type InfraEnvironment<Value = unknown> = Record<string, Value>;
export type InfraFunctionArgs = {
  hook?: { postbuild?: (dir: string) => Promise<void> };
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
};
