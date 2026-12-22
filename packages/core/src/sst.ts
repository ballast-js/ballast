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
   * empty and is asked for once per kind of function.
   */
  install?: TransformList<string[], [InfraInstallContext]>;
};

/**
 * A Lambda handler for `appInfra` to write: `export const handler = <expression>`, after the imports. A module starting
 * with `.` is from the app's root.
 */
export type InfraHandlerSource = {
  imports: { names: string; from: string }[];
  expression: string;
};

/** What a plugin's resource is given once the migrator exists, to create whatever runs app code */
export type InfraResourceApp<FunctionArgs = object, Dependency = unknown> = {
  /** The args every function gets (environment, links, permissions and so on), with `extras` added */
  functionArgs: (
    role: InfraInstallContext["role"],
    extras?: object,
  ) => FunctionArgs;
  /** The migration, which whatever runs app code has to wait for */
  dependsOn: Dependency[];
  /** Writes a handler file, wrapped by the plugins' `lambda` transforms, and gives the function's `handler` for it */
  handler: (name: string, source: InfraHandlerSource) => string;
};

/**
 * Infrastructure a plugin creates. `appInfra` calls it before building the app's settings, and `create` after the
 * migrator. `deploy` is what the app passed in `pluginOptions`.
 */
export type InfraResource<
  Options = never,
  DeployOptions = never,
  Value = unknown,
  FunctionArgs = object,
  Dependency = unknown,
> = (
  options: Options,
  deploy: DeployOptions | undefined,
  setup: { opts?: unknown },
) => {
  /** Values for the app's settings */
  settings?: Record<string, Value>;
  /** Added to every function's permissions */
  permissions?: InfraPermission<Value>[];
  /** It creates a function that runs the app's background jobs */
  runsJobs?: boolean;
  create?: (app: InfraResourceApp<FunctionArgs, Dependency>) => unknown;
};
