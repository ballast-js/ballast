import type { ErrorReporter } from "@ballast-js/core/errors";
import type { LambdaPluginFactory } from "@ballast-js/core/plugin";
import { forBundledServer } from "./bundled.js";
import { sentryAdapter, type SentrySdk } from "./index.js";

export type SentryLambdaOptions = {
  /** The SDK the functions use, from the app's own dependencies, such as `@sentry/aws-serverless` */
  sdk: SentrySdk & { init(options: any): unknown };
  /** Start Sentry with these options, and report to it. Leave it `undefined` where nothing should be sent. */
  init?: Record<string, unknown>;
  /** The app's error reporter */
  errors: ErrorReporter;
};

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
      sdk.init(forBundledServer(init));
      const adapter = sentryAdapter(sdk);
      // A container runs these handlers too, where Sentry's Lambda wrapper crashes for want of a Lambda context
      errors.use(process.env.AWS_LAMBDA_FUNCTION_NAME ? adapter : { ...adapter, wrapHandler: undefined });
      // Reports what the handler throws, and sends what was reported before the Lambda freezes
      return errors.wrap(handler);
    },
  ],
});

export default sentryLambdaPlugin;
