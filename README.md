# Ballast

> [!NOTE]
> This README is a placeholder written by an LLM. The plan is to rewrite it by hand at some later date, once things settle down.

Ballast is an application framework for [React Router](https://reactrouter.com) apps. React Router handles the web part: routes, loaders, actions and rendering. Ballast handles what most apps end up needing around it, such as a database, background jobs, mail, sign-in sessions, file uploads, error reporting and deployment. For now, it deploys to AWS, using [SST](https://sst.dev).

It started as code we extracted from three apps that had each solved the same problems separately.

## How it works

An app lists the plugins it uses in `ballast.config.ts`:

```ts
import { defineBallast } from "@ballast-js/app/config";
import { database } from "@ballast-js/database/plugin";
import { jobs } from "@ballast-js/jobs/plugin";
import { mail } from "@ballast-js/mail/plugin";
import { manifest } from "./app/config/manifest";

export default defineBallast({
  manifest, // the app's settings and secrets
  plugins: [database({ migrator: true }), jobs({ queue: "./app/jobs" }), mail()],
});
```

A **plugin** can add to every part of an app: the browser, the server, the Vite build, the Lambda functions and the infrastructure. For example, `jobs()` creates an SQS queue with a dead-letter queue, generates the Lambda function that runs your jobs, and gives the rest of the app the queue's URL and permission to send to it. Your part is writing the jobs.

Ballast also takes care of how the pieces fit together. For example, everything that runs your code waits for the database migrations to finish, and every function gets the same settings and permissions.

It doesn't hide React Router or SST. Your routes are ordinary React Router routes, and you can still create any other infrastructure you need in `sst.config.ts`.

## What it expects

Ballast makes some choices for you. It's built on:

- **React Router 8**, in framework mode, with Vite
- **Postgres**, with Drizzle and the `pg` driver
- **Zod 4**, for describing settings

And this is where it runs today:

- **SST 4**, deploying to AWS Lambda and CloudFront
- **SQS** for background jobs, **SES** for mail and **S3** for attachments

You only need the ones for the packages you use, and a few are easier to swap than others. Job queues, mail delivery and error trackers all have adapters, and the session middleware works without Better Auth.

If you're not deploying to AWS with SST, Ballast probably isn't a good fit yet. We'd like to change that, and [#66](https://github.com/ballast-js/ballast/issues/66) has our current thinking, but there's no timeline for it.

## Packages

| Package | What it does |
| --- | --- |
| [`@ballast-js/app`](packages/app/README.md) | Puts an app together from its config and plugins, and deploys it |
| [`@ballast-js/config`](packages/config/README.md) | Declares each setting and secret once, for both the running app and the deploy |
| [`@ballast-js/database`](packages/database/README.md) | Connection pool, migrations and backfills on deploy, advisory locks, and a test database |
| [`@ballast-js/jobs`](packages/jobs/README.md) | Background jobs and scheduled sweeps |
| [`@ballast-js/mail`](packages/mail/README.md) | Mail through SMTP locally and SES when deployed, with React Email support |
| [`@ballast-js/auth`](packages/auth/README.md) | Session middleware, route guards and secret rotation, with Better Auth support |
| [`@ballast-js/attachments`](packages/attachments/README.md) | Files attached to records: direct uploads to S3, limits and image variants |
| [`@ballast-js/errors`](packages/errors/README.md) | Error reporting, with a Sentry plugin |
| [`@ballast-js/core`](packages/core/README.md) | Types and helpers the other packages share. You probably won't need to install it yourself |

Most of these also work as plain libraries, without `@ballast-js/app` or a Ballast config. That can be a good way to start in an existing app: pick one package, and add the rest if they turn out to be useful.

One exception for now: `loadEnv` in `@ballast-js/config` needs `sst` installed, even if you don't deploy with it ([#67](https://github.com/ballast-js/ballast/issues/67)).

## Getting started

There isn't a starter template yet, so for now you'll need an existing React Router app that deploys with SST.

1. Install the packages for the plugins you want, along with the ones `@ballast-js/app` needs. For the example above:

   ```sh
   yarn add @ballast-js/app @ballast-js/config @ballast-js/errors @ballast-js/database @ballast-js/jobs @ballast-js/mail
   ```

   Each package's own requirements, such as `drizzle-orm` and `pg`, are peer dependencies, so install those too.

2. [Declare your settings](packages/config/README.md#declare) in a manifest.
3. Write `ballast.config.ts`, and [use it](packages/app/README.md#the-ballast-config) in `vite.config.ts`, `sst.config.ts` and React Router's two entry files.
4. Set up each plugin, following its package's README.

If the role that deploys your app has limited access, check [which permissions it needs](packages/app/README.md#deploy-role-permissions) before the first deploy.

You can also [write your own plugins](packages/app/README.md#writing-a-plugin).

## Status

Ballast is still `0.x`, and its APIs will change. A minor release (0.9 to 0.10, for example) can include breaking changes, so check the changelogs before updating. All the packages share one version number, so update them together.

## Working on Ballast

This is a Yarn workspaces monorepo, with the packages in `packages/`.

```sh
yarn install
yarn build
yarn typecheck
yarn lint
yarn test
```

Some of the tests need a local Postgres. [`RELEASING.md`](RELEASING.md) explains changesets and how releases work.

## License

[MIT](LICENSE)
