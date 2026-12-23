import type { MiddlewareFunction } from "react-router";
import type { TransformList } from "./transforms.js";

export type MiddlewareTransforms = {
  /** The middleware for the app's root route. The list starts empty. */
  middleware?: TransformList<MiddlewareFunction<Response>[]>;
};
