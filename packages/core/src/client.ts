import type {
  ClientInstrumentation,
  ClientOnErrorFunction,
} from "react-router";
import type { TransformList } from "./transforms.js";

export type AppClientTransforms = {
  onError?: TransformList<ClientOnErrorFunction | undefined>;
  instrumentations?: TransformList<ClientInstrumentation[]>;
};

export type AppClientOptions = {
  transforms?: AppClientTransforms;
};
