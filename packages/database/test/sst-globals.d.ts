// Just enough of the globals SST generates in an app for this package to type-check and test `src/sst.ts`. Apps
// type-check that file against the real ones.
declare namespace sst {
  namespace aws {
    type FunctionArgs = {
      handler: string;
      timeout?: string;
      runtime?: string;
      environment?: Record<string, string>;
      copyFiles?: { from: string; to?: string }[];
    };
    class Function {
      constructor(name: string, args: FunctionArgs, opts?: object);
      name: string;
    }
  }
}

declare namespace aws {
  namespace lambda {
    class Invocation {
      constructor(name: string, args: { functionName: string; input: string }, opts?: object);
    }
  }
}

declare namespace $util {
  type Input<T> = T | Promise<T>;
}
