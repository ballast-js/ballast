import type { PassThrough, Writable } from "node:stream";
import type { ServerEntryModule } from "react-router";
import type { TransformList } from "./transforms.js";
import type { ErrorReporter, ReactRouterErrorsOptions } from "./errors.js";

export type HandleRequestOptions = {
  streamTimeout: number;
  /** Something to pipe the page through on its way to the response, such as Sentry's trace meta tag transformer */
  intercept?: (body: PassThrough) => Writable;
};

export type AppServer = {
  handleError: ServerEntryModule["handleError"];
  instrumentations: ServerEntryModule["instrumentations"];
  streamTimeout: ServerEntryModule["streamTimeout"];
  handleRequest: ServerEntryModule["default"];
};

export type AppServerTransforms = {
  appServer?: TransformList<AppServer>;
  errorReporter?: TransformList<ErrorReporter>;
  handleRequestOptions?: TransformList<HandleRequestOptions>;
  reactRouterErrorsOptions?: TransformList<ReactRouterErrorsOptions>;
};

export type AppServerOptions = {
  errors: ErrorReporter;
  /** The longest React Router waits for slow data while streaming. React Router reads it from the entry module's exports. */
  streamTimeout?: number;
  transforms?: AppServerTransforms;
};
