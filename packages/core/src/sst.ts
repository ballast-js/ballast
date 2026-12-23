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
  /** Without `names`, the module is imported for what it does when loaded */
  imports: { names?: string; from: string }[];
  expression: string;
  /**
   * `expression` uses `ballastErrors`: the app's error reporter, as a plugin's `lambda` transforms give it, or
   * `undefined` when none does
   */
  usesErrors?: boolean;
};

/** What a plugin's resource is given to create whatever runs app code */
export type InfraResourceApp<FunctionArgs = object, Dependency = unknown> = {
  /** The args every function gets (environment, links, permissions and so on), with `extras` added */
  functionArgs: (
    role: InfraInstallContext["role"],
    extras?: object,
  ) => FunctionArgs;
  /** What whatever runs app code has to wait for, such as a migration. Empty in `prepare`, which is where it comes from. */
  dependsOn: Dependency[];
  /** Every plugin's `jobModules`, for the jobs consumer to import */
  jobModules: string[];
  /** Writes a handler file, wrapped by the plugins' `lambda` transforms, and gives the function's `handler` for it */
  handler: (name: string, source: InfraHandlerSource) => string;
};

/**
 * Infrastructure a plugin creates. `appInfra` calls it before building the app's settings, then every plugin's
 * `prepare`, then every plugin's `create`. `deploy` is what the app passed in `pluginOptions`.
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
  /**
   * The most Lambdas of its own that can run at once, each holding database connections, or `Infinity` when nothing
   * limits them. A connection budget for the web function leaves room for them.
   */
  maxLambdas?: number;
  /** What has to exist before any app code runs */
  prepare?: (app: InfraResourceApp<FunctionArgs, Dependency>) => {
    /** The web app, and everything any plugin creates, is created after these */
    waitFor: Dependency[];
    created?: unknown;
  };
  /** What runs app code. Give it `dependsOn`, so that it isn't created too early. */
  create?: (app: InfraResourceApp<FunctionArgs, Dependency>) => unknown;
};
