import type { LambdaLikeHandler } from "./errors.js";
import type { TransformList } from "./transforms.js";

/** What plugins adjust in the handlers `appInfra` generates for Lambda functions */
export type LambdaTransforms = {
  handler?: TransformList<LambdaLikeHandler>;
};
