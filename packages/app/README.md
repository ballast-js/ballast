# @ballast-js/app

Wires an app's Ballast packages together. One call in `sst.config.ts` creates the web app and whatever the app's plugins add (such as a migrator, a jobs queue or scheduled sweeps), and applies the rules that tie them together once, so each app doesn't re-implement them:

- everything that runs app code waits for the migrator
- every function gets the same environment, links and permissions
- secrets are linked to the web app's server function alone
- [dot-paths are answered 404 at CloudFront](#dot-paths)
- [a deploy warns you when the web function has no concurrency limit](#web-concurrency)
- each package says what it needs, through its plugin: `sqsJobs()`, say, needs a queue consumed, so `sstAppInfra` creates one and gives every function its URL and permission to send to it

| Import | What it is |
| --- | --- |
| `@ballast-js/app/sst` | For `sst.config.ts`: `sstAppInfra`, and what it creates things with: `sstSqsQueueInfra`, `sstSweepsInfra` and `sstMigratorInfra` |
| `@ballast-js/app/server` | For `entry.server.tsx`: `appServer` |
| `@ballast-js/app/client` | For `entry.client.tsx`: `appClient` |
| `@ballast-js/app/vite` | For `vite.config.ts`: `ballast` |
| `@ballast-js/app/config` | For `ballast.config.ts`: `defineBallast` |
| `@ballast-js/app/container` | `buildContainer`, which the `ballast-container build` command runs ([containers](#running-in-a-container)) |
| `@ballast-js/app/worker` | What a built `worker.js` runs |

```ts
// sst.config.ts, inside run()
const { sstAppInfra } = await import("@ballast-js/app/sst");
const { default: config } = await import("./ballast.config");

const app = await sstAppInfra({
  config,
  values: { SENTRY_DSN: dsn, AWS_S3_BUCKET: uploadsBucket.name },
  links: [uploadsBucket],
  web: { name: "MyApp", args: { domain: { name: "example.com", dns: sst.cloudflare.dns() } } },
});
```

Every part is optional, and an app only needs the Ballast packages for the parts it uses (`@ballast-js/database` for `pgDatabase()`, and `@ballast-js/jobs` for `sqsJobs()` and `sweeps()`, for example). Like the other `sst` modules it is TypeScript source that only the app can type-check, and it creates plain resources, not a Pulumi component, so adopting it in a deployed app replaces nothing.

What stays in the app: the bucket, domains, and anything specific to it, passed as `links`, `environment`, `copyFiles`, `web.args` and each function's `function` extras.

## Type-checking `sst.config.ts`

Much of what an app tells Ballast is in `sst.config.ts`, so have your type-check cover it: an upgrade that changes or removes an option of `sstAppInfra` then fails `tsc`, rather than the deploy.

1. Add `sst.config.ts` to `include` in the app's `tsconfig.json`, and take it out of `exclude` if it's there. It can share the app's own `tsconfig.json`.
2. Run `sst install` before `tsc`. It generates SST's types in `.sst/platform`, which `sst.config.ts` refers to:

   ```sh
   yarn sst install --stage ci
   yarn tsc
   ```

   It needs no cloud credentials. Do this in CI, and locally after a fresh clone or a change to the `sst` version or a provider's.

`tsc` also checks the parts of SST that `sst.config.ts` imports, which are TypeScript source. A provider version newer than the one your `sst` release ships with can make those fail: SST 4.17.2 ships `@pulumi/cloudflare` 6.15.0, and doesn't type-check against 6.18.0. If you see errors under `.sst/platform`, compare the versions in your `providers` with the ones SST ships.

The types don't catch everything. A value in `values` that's an SST output is only checked when the app runs, and nothing checks the variables you set by hand in a [container](#running-in-a-container).

## Running in a container

The same Ballast config can also run as plain Node processes, on any host that runs containers. An app then has:

| Process | Command |
| --- | --- |
| Release, before new code goes live | `node build/container/release.js` runs the migrator, and creates a pg-boss queue |
| Web | `react-router-serve build/server/index.js` |
| Worker | `node build/container/worker.js` consumes jobs and runs sweeps |

The final image gets production dependencies alone, so anything the app imports when it runs has to be in `dependencies`.

`ballast-container build` writes `release.js` and `worker.js` from what the plugins need, so run it after `react-router build`. It bundles your own code and leaves packages to load from `node_modules`, so `@ballast-js/app` is one of the app's `dependencies`, not a development one. There's no `release.js` without a migrator or a pg-boss queue, and no `worker.js` without jobs or sweeps.

```dockerfile
# An example to start from
FROM node:24-slim AS build
WORKDIR /app
COPY . .
RUN corepack enable && yarn install --immutable
RUN yarn react-router build && yarn ballast-container build
# Leaves only the app's `dependencies` in node_modules
RUN yarn workspaces focus --all --production

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY --from=build /app/drizzle ./drizzle
CMD ["node_modules/.bin/react-router-serve", "build/server/index.js"]
```

What you provide, which `sstAppInfra` would otherwise create:

- **Settings in the environment**, secrets included. Load them with `envSecrets`, from `@ballast-js/config/env`, and don't import `sst`. Set `NODE_ENV=production`, as the Dockerfile above does: a process then fails to start without a secret that a deploy requires. A secret your host can do without has to be `.optional()`.
- **The queue**, if the app has jobs and lists `sqsJobs()` (with [`pgBossJobs()`](../jobs/README.md#a-pg-boss-queue), the release step creates it in your database, and there's nothing to provide): an SQS queue with a redrive policy to a dead-letter queue, its URL as `JOBS_QUEUE_URL` in the web and worker processes, and credentials that may send to and receive from it. Nothing else stops a failing job from being retried forever.
- **The release step**: have your host run it, and stop the deploy if it fails.
- **Time to stop**: on `SIGTERM` the worker finishes what's running. A job cut off is run again.
- **A pool sized for one process**: [`createPgPool`](../database/README.md#connection-pool) defaults to `max: 3`, which suits Lambda, where each instance has its own. One web process serves every request through its pool, so pass a larger `max`, within what your database allows. A pool you make yourself also needs `allowExitOnIdle`, or its idle connections can keep the web process from exiting on `SIGTERM`.

`sqsJobs()`'s `timeoutMinutes` and `concurrency` apply to the worker as they do to Lambda, except that a job past its timeout can't be stopped: it's reported and left for the queue to give out again, while its code may carry on. `pluginOptions` and `infra` transforms don't apply. The `lambda` transforms do apply to the release and worker entries. With `sentry()`, the SDK in its `lambda` file can stay `@sentry/aws-serverless`: its handler wrapper is only used in Lambda.

With more than one worker, a lock from `pgDatabase()` keeps them from running the same sweep at the same time. It doesn't stop a quick sweep running again on a worker whose timer fired a moment later, so sweeps still have to be safe to run twice. Without `pgDatabase()`, run one worker.

## Dot-paths

Scanners ask for paths like `/.env` and `/.git/config`. CloudFront answers 404 to any path with a dot-file or dot-folder, so that these don't start Lambdas or query the database. `/.well-known/` is let through.

This runs before your own `web.args.edge.viewerRequest.injection`, which is kept. If your app has routes with a segment that starts with a dot, turn it off with `web: { blockDotPaths: false }`. A site served through a `Router` (`web.args.router`) isn't covered, as SST only takes edge code from the `Router` itself.

## Web concurrency

Without a limit, a burst of requests can start enough web Lambdas to use up your database's connections. Set the web function's reserved concurrency, either as a number or from a connection budget:

```ts
web: { name: "MyApp", concurrency: 20 }
// or: 60 connections in all, in pools of 3, is room for 20 Lambdas
web: { name: "MyApp", concurrency: { databaseConnections: 60, poolSize: 3 } }
```

`poolSize` is your pool's `max` (3 by default for [`createPgPool`](../database/README.md#connection-pool)). From a budget, the web function gets what's left after the jobs consumer and sweeps: with 20 Lambdas' room, `pluginOptions: { jobs: { maximumConsumers: 4 } }` and 2 sweeps, that's 14. A budget therefore needs `maximumConsumers` if you list `sqsJobs()`. Each sweep counts as 1, so allow more for one that can take longer than its interval. Leave room for the migrator too, and anything outside the app. The limit is for each region, and the budget doesn't divide between them.

There is no default limit, as the right one depends on your database. A deploy warns until you set `concurrency`; `concurrency: false` says that you mean to have none. It doesn't warn if `transformServer` or a `webServer` transform sets the function's `concurrency`.

Before setting one:

- Reserved concurrency comes out of the AWS account's limit, of which at least 100 has to stay unreserved
- The role that deploys needs [three more permissions](#deploy-role-permissions)

## Deploy role permissions

If the role that deploys has less than full access, grant what each feature you use needs all at once, rather than finding them one failed deploy at a time. These are on top of what SST needs to bootstrap, keep its state and deploy the web app itself (see [SST's IAM credentials](https://sst.dev/docs/iam-credentials/)). They're worked out from the resources SST creates, and haven't been tried with a role limited to them, so expect to add to them.

**Any function besides the web app's** (the migrator, the jobs consumer and sweeps):

| Service | Actions |
| --- | --- |
| Lambda | `lambda:CreateFunction`, `lambda:GetFunction`, `lambda:GetFunctionConfiguration`, `lambda:GetFunctionCodeSigningConfig`, `lambda:ListVersionsByFunction`, `lambda:UpdateFunctionCode`, `lambda:UpdateFunctionConfiguration`, `lambda:DeleteFunction`, `lambda:ListTags`, `lambda:TagResource`, `lambda:UntagResource` |
| IAM, for its role | `iam:CreateRole`, `iam:GetRole`, `iam:UpdateRole`, `iam:UpdateAssumeRolePolicy`, `iam:DeleteRole`, `iam:TagRole`, `iam:PutRolePolicy`, `iam:GetRolePolicy`, `iam:DeleteRolePolicy`, `iam:ListRolePolicies`, `iam:AttachRolePolicy`, `iam:DetachRolePolicy`, `iam:ListAttachedRolePolicies`, `iam:ListInstanceProfilesForRole`, `iam:PassRole` |
| CloudWatch Logs | `logs:CreateLogGroup`, `logs:DescribeLogGroups`, `logs:PutRetentionPolicy`, `logs:DeleteLogGroup`, `logs:ListTagsForResource`, `logs:TagResource` |
| S3, on SST's asset bucket | `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:GetObjectTagging`, `s3:PutObjectTagging` |

A policy scoped to log group ARNs needs them to end in `:*`.

**Each feature adds:**

| Feature | Actions |
| --- | --- |
| `pgDatabase({ migrator })` | `lambda:InvokeFunction`, as the deploy runs the migrator |
| `sqsJobs()` | `sqs:CreateQueue`, `sqs:GetQueueAttributes`, `sqs:SetQueueAttributes`, `sqs:GetQueueUrl`, `sqs:DeleteQueue`, `sqs:ListQueueTags`, `sqs:TagQueue`, `sqs:UntagQueue`, `lambda:CreateEventSourceMapping`, `lambda:GetEventSourceMapping`, `lambda:UpdateEventSourceMapping`, `lambda:DeleteEventSourceMapping`, `lambda:ListEventSourceMappings` |
| `sqsJobs()` with `alarmTopicArn` | `cloudwatch:PutMetricAlarm`, `cloudwatch:DescribeAlarms`, `cloudwatch:DeleteAlarms`, `cloudwatch:ListTagsForResource`, `cloudwatch:TagResource`, `cloudwatch:UntagResource` |
| `sweeps()` | `scheduler:CreateSchedule`, `scheduler:GetSchedule`, `scheduler:UpdateSchedule`, `scheduler:DeleteSchedule` |
| `web.concurrency` | `lambda:PutFunctionConcurrency`, `lambda:GetFunctionConcurrency`, `lambda:DeleteFunctionConcurrency` |

`sesMail()`, `images()` and `sentry()` need nothing more to deploy. What the functions themselves are allowed to do, such as sending mail, `sstAppInfra` grants to them.

## After a failed deploy

If a deploy fails while changing a setting, don't take a passing re-run as proof that the setting was applied: SST's state can record the new value even though AWS never got it, so there's nothing left for the next deploy to change. Run `sst refresh --stage <stage>`, which makes the state match what's in AWS, and then deploy again. Or check the setting in AWS.

## The Ballast config

`ballast.config.ts`, at the app's root, lists the plugins the app uses. A plugin adds to what the app builds, in the browser, on the server, in the Vite build and at deploy time:

```ts
// ballast.config.ts
import { defineBallast } from "@ballast-js/app/config";
import { pgDatabase } from "@ballast-js/database/plugin";
import { sentry } from "@ballast-js/errors/sentry/plugin";
import { manifest } from "./app/config/manifest";

export default defineBallast({
  manifest,
  plugins: [pgDatabase({ migrator: true }), sentry({ client: "./app/sentry.client", server: "./app/sentry.server", browserDsn: "SENTRY_DSN" })],
});
```

[`pgDatabase()`](../database/README.md#deploying-the-migrator) runs the migrations on every deploy and [sets up the build so queries can be traced](../database/README.md#tracing-queries), [`sqsJobs()`](../jobs/README.md#in-a-ballast-app) creates a queue for background jobs, [`sweeps()`](../jobs/README.md#in-a-ballast-app) creates scheduled ones, [`sesMail()`](../mail/README.md) lets the app send through SES, [`images()`](../attachments/README.md) installs what image variants need, and [`sentry()`](../errors/README.md#sentry-in-a-ballast-app) reports to Sentry. The config is optional: an app with no plugins can pass `sstAppInfra` its `manifest` instead.

Each of the three places that uses it is told about it its own way:

```ts
// vite.config.ts: reads ballast.config.ts itself (or `configFile`)
import { ballast } from "@ballast-js/app/vite";

export default defineConfig({ plugins: [ballast(), reactRouter()] });
```

```tsx
// app/entry.server.tsx: the plugins' transforms, generated by ballast()
import transforms from "virtual:ballast/server";

const server = appServer({ errors, transforms });

// app/entry.client.tsx
import transforms from "virtual:ballast/client";

appClient({ transforms }).hydrate();
```

```ts
// sst.config.ts, inside run(): takes the config in place of `manifest`
const { default: config } = await import("./ballast.config");
const app = await sstAppInfra({ config, values, web });
```

`sstAppInfra` doesn't pick a Lambda runtime, so SST's default applies. To choose one, pass `runtime: "nodejs24.x"` for every function, the web server's included. A function's own `runtime`, in a plugin's `function` options or `web.args.server`, wins over it.

Add `@ballast-js/app/virtual` to `types` in your `tsconfig.json` so TypeScript knows about the two virtual modules. Tests that import an entry file need `ballast()` in the Vitest config too.

`ballast()` also makes the production server build bundle the packages listed in its `bundle` option, and the ones plugins add, rather than leaving them to be loaded from `node_modules`. It leaves `vite dev` alone.

## Writing a plugin

A plugin names a module for each place it adds to (`client`, `server`, `middleware`, `sstInfra`, `vite` and `lambda`, all optional). Ballast's own plugins also say what they need from the deploy, such as a queue consumed or something run on a schedule, which `sstAppInfra` provides. That contract is internal for now, and will change. A plugin can name app modules that define background jobs (`jobModules`), for the consumer to import. The module's default export is a function that returns transform lists, and it's passed either the default export of an app file (`options`) or plain values (`args`):

```ts
// app/plugins/logLevel.ts
import type { SstInfraPluginFactory } from "@ballast-js/app/config";

const logLevel: SstInfraPluginFactory = () => ({
  environment: [(env, { stage }) => ({ ...env, LOG_LEVEL: stage === "production" ? "info" : "debug" })],
});

export default logLevel;
```

```ts
// in ballast.config.ts
plugins: [{ name: "log-level", sstInfra: { module: "./app/plugins/logLevel" } }],
```

Plugins' transforms run in the order the plugins are listed. A plugin that replaces the request handler goes before `sentry()`, so that yours is the handler Sentry wraps.

The `sstInfra` modules are loaded with `vite` as `sst.config.ts` runs, so SST's globals (`$app`, `sst`, `aws`) aren't available in them: transforms are told the `stage`.

## Middleware

A plugin with `middleware`, such as [`auth()`](../auth/README.md#as-a-plugin), adds to the root route's. `ballast()`
builds the list, in the order the plugins are listed, and the app spreads it into its root route once:

```ts
// app/root.tsx
import ballastMiddleware from "virtual:ballast/middleware";

export const middleware = [...ballastMiddleware];
```

The module is for the server only, and its type comes with `@ballast-js/app/virtual`. A plugin's factory returns
`{ middleware: [(list) => [...list, mine]] }`.

## The React Router entry files

```tsx
// app/entry.server.tsx
const server = appServer({ errors });
export const { handleError, instrumentations, streamTimeout } = server; // React Router reads these by name
export default server.handleRequest;

// app/entry.client.tsx
appClient().hydrate();
```

`appServer` reports what React Router catches, holds each response until the report is sent, and provides React Router's streaming `handleRequest`. `appClient` hydrates. To add the plugins' transforms, see [the Ballast config](#the-ballast-config). They need `@ballast-js/errors`, `react`, `react-dom`, `react-router`, `@react-router/node` and `isbot`.

## Transforms

`sstAppInfra`, `appServer` and `appClient` don't know about any particular error tracker (or anything else optional). Instead, they take **transforms**: functions that get something the app is about to use, and return what it should use instead. They run in order, so each one gets what the one before it returned. Plugins are how packages provide them, and you can also pass your own in `transforms`.

| Options of | Transform lists |
| --- | --- |
| `sstAppInfra` | `environment` and `webBuildEnvironment` (both are also told the `stage`), `function`, `webServer`, `permissions`, `install` (told the function's `role` and whether there are `jobs`) |
| `appServer` | `appServer`, `errorReporter`, `handleRequestOptions`, `reactRouterErrorsOptions` |
| `appClient` | `onError`, `instrumentations` |

```ts
sstAppInfra({
  // ...
  transforms: { environment: [(env) => ({ ...env, LOG_LEVEL: "debug" })] },
});
```

Those passed to `sstAppInfra` run after the plugins'.
