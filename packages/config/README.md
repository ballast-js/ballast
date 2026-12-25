# @ballast-js/config

Declare each setting once. Runtime validation, and the SST secrets, links and environment, all come from that
declaration.

| Import | What it is |
| --- | --- |
| `@ballast-js/config` | `defineConfig`, `secret`, `deployed`, `variable` and `parseEnv` |
| `@ballast-js/config/env` | `loadEnv`, for the running app, and `envSecrets` |
| `@ballast-js/config/sst-secrets` | `sstSecrets`, so that `loadEnv` reads what SST links. `sst` 4 |
| `@ballast-js/config/sst` | `sstConfigInfra`, for `sst.config.ts` |

Needs `zod` 4.

## Declare

```ts
// app/config/manifest.ts — imports nothing from the app, because sst.config.ts loads it too
import { defineConfig, deployed, secret, variable } from "@ballast-js/config";

export const manifest = defineConfig({
  DATABASE_URL: secret(),
  STRIPE_SECRET_KEY: secret().optionalLocally(),
  LISTMONK_API_KEY: secret().optional(),
  JOBS_QUEUE_URL: deployed().optionalLocally(),
  EMAIL_OVERRIDE_RECIPIENT: variable().optional(),
});
```

| Kind | A deploy |
| --- | --- |
| `secret` | creates an `sst.Secret` of the same name, unless [given a value](#secrets-kept-somewhere-else) |
| `deployed` | needs a value from `sst.config.ts` |
| `variable` | passes on a value if it's given one |

`.optional()` means not needed anywhere. `.optionalLocally()` means needed for a deploy, but not to run locally or in
tests. Each builder takes a Zod schema; the default is a string. An empty string counts as unset.

## Load

```ts
// app/env.ts
import { loadEnv } from "@ballast-js/config/env";
import { sstSecrets } from "@ballast-js/config/sst-secrets";
import { manifest } from "./config/manifest";

export const env = loadEnv(manifest, { secrets: sstSecrets });
```

With `sstSecrets`, a linked secret wins over `process.env`. With nothing linked, as in local development and tests,
everything comes from `process.env`, so `.env` files work without `sst dev`. Code that reads a secret straight from
`process.env` won't find it once deployed: read `env` instead.

In Lambda, `sstSecrets` also makes `loadEnv` fail if a secret that a deploy requires has no value, which means the
function wasn't given `links`. Otherwise one marked `.optionalLocally()` would be silently `undefined`. Outside Lambda it does the same when `NODE_ENV` is `production`, as `envSecrets` does.

### Without SST

`secrets` says where the app's secrets come from, and is required, so that an app can't leave it out by mistake. Neither
of these needs `sst`:

- `envSecrets`, from `@ballast-js/config/env`, reads them from `process.env`. With `NODE_ENV=production`, the ones a
  deploy requires have to be set, `.optionalLocally()` ones included, or `loadEnv` fails.
- `null` is for an app with no secrets. Any the manifest does declare are left unset.

To get secrets from somewhere else, write an adapter. Its `read` takes a secret's name and returns its value, or
`undefined` if it has none. It is also given the environment, to fall back to:

```ts
import { loadEnv, type SecretsAdapter } from "@ballast-js/config/env";

const mounted: SecretsAdapter = {
  read: (name, source) =>
    existsSync(`/run/secrets/${name}`) ? readFileSync(`/run/secrets/${name}`, "utf8").trim() : source[name],
};

export const env = loadEnv(manifest, { secrets: mounted });
```

An adapter can also have `onMissing`, which is called with the names of any secrets that a deploy requires and that have
no value, so that it can throw an error saying how to provide them.

## Deploy

```ts
// sst.config.ts, inside run()
const { sstConfigInfra } = await import("@ballast-js/config/sst");
const { manifest } = await import("./app/config/manifest");
const { links, environment } = sstConfigInfra(manifest, { JOBS_QUEUE_URL: queue.url });
new sst.aws.Function("Worker", { handler, link: links, environment });
```

Every function that loads the manifest's values needs both `links` and `environment`.

### Secrets kept somewhere else

A secret can come from somewhere other than `sst secret set`, such as an SSM parameter that your infrastructure code
writes. Give `sstConfigInfra` (or `sstAppInfra`, in `values`) its value:

```ts
const databaseUrl = aws.ssm.getParameterOutput({ name: `/my-app/${$app.stage}/database-url`, withDecryption: true }).value;

const { links, environment } = sstConfigInfra(manifest, { DATABASE_URL: databaseUrl });
```

It's linked under the same name, so the app reads it as it would any secret. What to know:

- The value is read at deploy time, so deploy again after changing it.
- `sst secret set` does nothing for a secret you give a value. If the value is `undefined`, say on a stage you give none,
  it's an ordinary `sst.Secret` again.
- Whatever deploys needs permission to read the value, and it's kept in SST's state, encrypted.

**For a website component (`sst.aws.React` and the like), link the secrets to its server function only.** Linking them
to the component also puts their values in the build command's environment, where `sst diff` prints them:

```ts
new sst.aws.React("Site", {
  environment,
  transform: {
    server(args) {
      args.link = $resolve([args.link]).apply(([link]) => [...(link ?? []), ...links]);
    },
  },
});
```

## React Router prerendering

React Router prerenders pages by running the server build, so a build without the secrets fails to load the settings. An
app that prerenders imports `loadEnv` from the React Router entry instead:

```ts
import { loadEnv } from "@ballast-js/config/react-router";
import { sstSecrets } from "@ballast-js/config/sst-secrets";

export const env = loadEnv(manifest, { secrets: sstSecrets });
```

While prerendering, each required secret with no value gets the stand-in `not-given-to-the-build`. At any other time it
is the ordinary `loadEnv`. A secret whose schema would reject that text still needs a value at build time.

**Nothing prerendered may read a secret.** Nothing checks this: a page that does is built from the stand-in, or from
nothing for an optional secret. Render such a page on request instead.

## Console

A REPL with a stage's secrets loaded, like `rails console`. In `scripts/console.ts`:

```ts
import { openSstConsole } from "@ballast-js/config/sst-console";
import { manifest } from "../app/config/manifest";

process.exit(await openSstConsole(manifest, { hints: [`const { db } = await import("~/lib/db")`] }));
```

```sh
yarn sst shell --stage staging -- yarn tsx scripts/console.ts
```

It loads the manifest's secrets that have a value into the environment, asks you to type the stage's name before opening
`production` (change that with `confirmStages`), and runs `yarn tsx` (change that with `command`). Run it outside
`sst shell` and it refuses.
