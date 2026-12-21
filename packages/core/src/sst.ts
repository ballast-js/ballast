import type { TransformList } from "./transforms.js";

export type InfraContext = { stage: string };
export type InfraEnvironment<Value = unknown> = Record<string, Value>;
export type InfraFunctionArgs = {
  hook?: { postbuild?: (dir: string) => Promise<void> };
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
};
