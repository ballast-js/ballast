import type {
  ClientInstrumentation,
  ClientOnErrorFunction,
} from "react-router";
import type { TransformList } from "./transforms.js";

export type AppClientOptions = {
  transforms?: {
    onError?: TransformList<ClientOnErrorFunction | undefined>;
    instrumentations?: TransformList<ClientInstrumentation[]>;
  };
};
