import type { ErrorReporter, LambdaLikeHandler as LambdaHandler } from "@ballast-js/core/errors";
import type { LambdaPluginFactory } from "@ballast-js/core/plugin";
import { forBundledServer } from "./bundled.js";
import { sentryAdapter, type SentrySdk } from "./index.js";

export type SentryLambdaOptions = {
  /** The SDK the functions use, from the app's own dependencies, such as `@sentry/aws-serverless` */
  sdk: SentrySdk & {
    init(options: any): unknown;
    /** `@sentry/aws-serverless` has these, for a trace of each invocation and the queries in it */
    startSpan?(options: { name: string; op: string; forceTransaction: boolean }, callback: () => unknown): unknown;
    postgresIntegration?(): { name: string };
  };
  /** Start Sentry with these options, and report to it. Leave it `undefined` where nothing should be sent. */
  init?: Record<string, unknown>;
  /** The app's error reporter */
  errors: ErrorReporter;
};

type Integration = { name: string; setupOnce?: () => void };
type Integrations = Integration[] | ((defaults: Integration[]) => Integration[]);

/**
 * `@sentry/aws-serverless` also wraps the handler by itself: its `AwsLambda` integration points Lambda at a shim from
 * the package. The handlers here are already wrapped, and a bundle has no shim to load, so that only logs a warning (or,
 * where the package can be resolved, wraps them twice). This leaves the rest of the integration, and the app's own
 * `integrations`, as they were.
 */
function withLambdaIntegrations(init: Record<string, unknown>, added: Integration[]): Record<string, unknown> {
  const own = init["integrations"] as Integrations | undefined;
  return {
    ...init,
    integrations: (defaults: Integration[]) => {
      const kept = defaults.map((integration) =>
        integration.name === "AwsLambda" ? { ...integration, setupOnce: () => {} } : integration,
      );
      // The app's own of the same name wins over an added one, as Sentry drops the earlier of two
      const all = [...kept, ...added];
      return typeof own === "function" ? own(all) : [...all, ...(own ?? [])];
    },
  };
}

/** A span for each invocation: Sentry's wrapper starts none, and without one nothing done inside is recorded */
function traced(sdk: SentryLambdaOptions["sdk"], handler: LambdaHandler): LambdaHandler {
  const name = process.env.AWS_LAMBDA_FUNCTION_NAME;
  if (!name || !sdk.wrapHandler || !sdk.startSpan) return handler;
  return (async (event: never, context: never) =>
    sdk.startSpan!({ name, op: "function.aws", forceTransaction: true }, () => handler(event, context))) as LambdaHandler;
}

/** The `sentry()` plugin's transforms for the Lambda handlers `sstAppInfra` generates */
const sentryLambdaPlugin: LambdaPluginFactory<SentryLambdaOptions> = ({
  sdk,
  init,
  errors,
}) => ({
  errors,
  handler: [
    (handler) => {
      if (!init) return handler;
      // Without the SDK's wrapper, there's nothing for the redirect to double
      const postgres = sdk.postgresIntegration?.();
      sdk.init(forBundledServer(sdk.wrapHandler ? withLambdaIntegrations(init, postgres ? [postgres] : []) : init));
      const adapter = sentryAdapter(sdk);
      // A container runs these handlers too, where Sentry's Lambda wrapper crashes for want of a Lambda context
      errors.use(process.env.AWS_LAMBDA_FUNCTION_NAME ? adapter : { ...adapter, wrapHandler: undefined });
      // Reports what the handler throws, and sends what was reported before the Lambda freezes
      return errors.wrap(traced(sdk, handler));
    },
  ],
});

export default sentryLambdaPlugin;
