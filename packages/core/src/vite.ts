import type { TransformList } from "./transforms.js";

export type ViteTransforms = {
  /** The packages to bundle into the server build */
  bundle?: TransformList<string[]>;
};
