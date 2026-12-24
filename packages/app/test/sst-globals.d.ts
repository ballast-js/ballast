// Just enough of the globals SST generates in an app for this package to type-check and test `src/sst.ts`, and the
// sibling packages' `sst.ts` it imports. Apps type-check these files against the real ones.
declare namespace $util {
  type Input<T> = T | Promise<T>;
  type Output<T> = Promise<T>;
  function secret<T>(value: Input<T>): Output<T>;
}

declare const $app: { name: string; stage: string };
declare const $dev: boolean;
declare const $cli: { paths: { root: string } };
declare function $resolve<T extends unknown[]>(
  values: [...T],
): { apply<R>(fn: (values: { [K in keyof T]: Awaited<T[K]> }) => R): R };

declare namespace sst {
  class Secret {
    constructor(name: string, placeholder?: string);
    value: string;
  }
  class Linkable<T extends Record<string, unknown>> {
    constructor(name: string, definition: { properties: T });
  }
  namespace aws {
    type FunctionArgs = {
      handler: string;
      timeout?: string;
      memory?: string;
      runtime?: string;
      environment?: Record<string, $util.Input<string>>;
      copyFiles?: { from: string; to?: string }[];
      link?: unknown[];
      permissions?: { actions: string[]; resources: $util.Input<string>[] }[];
      nodejs?: { sourcemap?: boolean; install?: string[]; loader?: Record<string, string> };
      hook?: { postbuild?: (dir: string) => Promise<void> };
      concurrency?: { reserved?: number };
    };
    class Function {
      constructor(name: string, args: FunctionArgs, opts?: object);
      name: string;
    }
    class CronV2 {
      constructor(name: string, args: { schedule: string; function: FunctionArgs }, opts?: object);
    }
    class Queue {
      constructor(name: string, args?: { visibilityTimeout?: string; dlq?: unknown }, opts?: object);
      arn: string;
      url: string;
      nodes: { queue: { name: string } };
      subscribe(subscriber: FunctionArgs, args?: { batch?: { size?: number; partialResponses?: boolean }; transform?: { eventSourceMapping?: { scalingConfig?: { maximumConcurrency: number } } } }, opts?: object): unknown;
    }
    type ReactArgs = {
      buildCommand?: string;
      domain?: unknown;
      assets?: unknown;
      server?: { runtime?: string; architecture?: string; memory?: string; timeout?: string };
      link?: unknown[];
      permissions?: { actions: string[]; resources: $util.Input<string>[] }[];
      environment?: Record<string, $util.Input<string>>;
      transform?: { server?: (args: FunctionArgs) => void };
      edge?: $util.Input<{
        viewerRequest?: { injection: $util.Input<string>; kvStore?: $util.Input<string> };
        viewerResponse?: { injection: $util.Input<string>; kvStore?: $util.Input<string> };
      }>;
      router?: { instance: unknown };
      /** Deprecated in SST, in favor of `router` */
      route?: unknown;
    };
    class React {
      constructor(name: string, args?: ReactArgs, opts?: object);
    }
  }
}

declare namespace aws {
  namespace lambda {
    class Invocation {
      constructor(name: string, args: { functionName: string; input: string }, opts?: object);
    }
  }
  namespace cloudwatch {
    class MetricAlarm {
      constructor(name: string, args: Record<string, unknown>, opts?: object);
    }
  }
}
