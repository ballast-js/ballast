import type { ErrorReporter, LambdaLikeHandler } from "./errors.js";
import type { TransformList } from "./transforms.js";

/** What plugins adjust in the handlers `sstAppInfra` generates for Lambda functions */
export type LambdaTransforms = {
  handler?: TransformList<LambdaLikeHandler>;
  /** The app's error reporter, for a generated handler that reports problems of its own */
  errors?: ErrorReporter;
};
