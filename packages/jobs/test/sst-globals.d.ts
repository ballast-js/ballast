// Just enough of the globals SST generates in an app for this package to type-check and test `src/sst.ts`. Apps
// type-check that file against the real ones.
declare namespace $util {
  type Input<T> = T | Promise<T>;
}

declare const $app: { name: string; stage: string };

declare namespace sst {
  namespace aws {
    type FunctionArgs = { handler: string; timeout?: string; memory?: string };
    class Function {
      constructor(name: string, args: FunctionArgs, opts?: object);
    }
    class CronV2 {
      constructor(name: string, args: { schedule: string; function: FunctionArgs }, opts?: object);
    }
    class Queue {
      constructor(name: string, args?: { visibilityTimeout?: string; dlq?: unknown }, opts?: object);
      arn: string;
      url: string;
      nodes: { queue: { name: string } };
      subscribe(subscriber: FunctionArgs, args?: { batch?: { partialResponses?: boolean }; transform?: { eventSourceMapping?: { scalingConfig?: { maximumConcurrency: number } } } }, opts?: object): unknown;
    }
  }
}

declare namespace aws {
  namespace cloudwatch {
    class MetricAlarm {
      constructor(name: string, args: Record<string, unknown>, opts?: object);
    }
  }
}
