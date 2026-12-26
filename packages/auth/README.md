# @ballast-js/auth

The parts of authentication that apps otherwise copy from each other: request contexts, the session middleware, the two
basic guards, redirects, and Better Auth secret rotation. Sign-in pages, emails, `betterAuth()`'s settings, how a user
is loaded, and permissions stay in the app.

| Import | What it is | Needs |
| --- | --- | --- |
| `@ballast-js/auth` | `createAuthContexts`, `safeReturnTo`. Safe to import from route modules | `react-router` |
| `@ballast-js/auth/server` | `authSessionMiddleware`, `createAuthGuards`, `redirectWithCookies` | `react-router` |
| `@ballast-js/auth/better-auth` | `betterAuthSessions`, `currentSecret`, `rotateSessionCookiesMiddleware`, `betterAuthRoute` | `better-auth`, `better-call`, `zod` |
| `@ballast-js/auth/plugin` | `auth()`, for `ballast.config.ts` | what `/better-auth` needs, when it runs |
| `@ballast-js/auth/testing` | `fakeAuth`, for tests | what `/better-auth` needs, and `vitest` |

Only the last three need Better Auth, so an app using another library can still use the rest.

## With Better Auth

```ts
// app/lib/auth-context.ts
import { createAuthContexts } from "@ballast-js/auth";
import type { Session } from "better-auth";

export const authContexts = createAuthContexts<AuthUser, Session>();
export const { userContext, sessionContext } = authContexts;
```

```ts
// app/lib/auth.server.ts
import { currentSecret } from "@ballast-js/auth/better-auth";

export const auth = betterAuth({ secret: currentSecret(env.BETTER_AUTH_SECRET) /* ... */ });
```

```ts
// app/lib/auth-middleware.ts
import { betterAuthSessions } from "@ballast-js/auth/better-auth";
import { authSessionMiddleware, createAuthGuards } from "@ballast-js/auth/server";

export const authMiddleware = authSessionMiddleware(authContexts, {
  sessions: betterAuthSessions(auth, { secret: env.BETTER_AUTH_SECRET }),
  loadUser: ({ user }) => getUserWithRoles(user.id),
});

export const { requireSignedIn, signedOutOnly, requireUser } = createAuthGuards(authContexts, {
  signInPath: (returnTo) => `/login?redirect=${encodeURIComponent(returnTo)}`,
});
```

```ts
// app/root.tsx: the app's own middleware follows
export const middleware = [authMiddleware];

// app/routes/login.tsx
export const middleware = [signedOutOnly];

// app/routes/messages.tsx
export const middleware = [requireSignedIn];

// app/routes/api.auth.ts, at "api/auth/*"
// Export each by name: React Router's build can't remove a destructured route export
const authRoute = betterAuthRoute(auth);
export const loader = authRoute.loader;
export const action = authRoute.action;
```

`loadUser` is only called when there's a session, and returning null makes the visitor count as signed out. It's also
given the `request` and React Router's `context`. The contexts have no default, so reading one where the session
middleware didn't run throws.

`betterAuthSessions` passes on the cookies `getSession` sets when it extends or ends a session. Calling
`auth.api.getSession({ headers })` yourself throws them away, so the browser's copy of a session cookie could expire while
the session is still alive.

### Sending someone away and back

```ts
const returnTo = safeReturnTo(new URL(request.url).searchParams.get("returnTo"));
const response = await auth.api.signInSocial({
  body: { provider, callbackURL: returnTo },
  headers: request.headers,
  asResponse: true,
});
const { url } = (await response.json()) as { url: string };
return redirectWithCookies(url, response);
```

`safeReturnTo` only lets through a path on this site, and `redirectWithCookies` keeps the cookies an auth endpoint set
and nothing else of its response.

`requireSignedIn` redirects any method. After signing in, someone who was sending a form gets a `GET` of its action's URL.

## As a plugin

In a [Ballast app](../app/README.md), `auth()` adds the session middleware for you:

```ts
// ballast.config.ts
import { auth } from "@ballast-js/auth/plugin";

export default defineBallast({ manifest, plugins: [auth({ server: "./app/.server/authOptions" })] });
```

```ts
// app/.server/authOptions.ts
import { defineAuthOptions } from "@ballast-js/auth/plugin";

export default defineAuthOptions({
  contexts: authContexts,
  auth: betterAuthInstance,
  secret: env.BETTER_AUTH_SECRET,
  loadUser: ({ user }) => getUserWithRoles(user.id),
});
```

```ts
// app/root.tsx: once, and later plugins with middleware need no edit here
import ballastMiddleware from "virtual:ballast/middleware";

export const middleware = [...ballastMiddleware, readOnlyWhileImpersonating];
```

Tests that import the root route need `ballast()` in the Vitest config. Guards aren't added for you: routes import them.

## Secret rotation

`BETTER_AUTH_SECRET` holds `current`, and during a rotation `current,previous`. Pass the whole setting to
`betterAuthSessions`, and `currentSecret(setting)` to `betterAuth()`: the middleware throws if Better Auth has some other
secret. Cookies signed with a previous secret are signed again, so people stay signed in.

To expire a previous secret, give JSON instead. It's rejected from `expiresAt` on, with no redeploy needed:

```json
{ "current": "<secret>", "previous": [{ "secret": "<secret>", "expiresAt": "2030-01-01T00:00:00Z" }] }
```

The signed cookies carried over are `session_token`, `dont_remember` and the admin plugin's `admin_session`. Name others
in `signedCookies`.

**Nothing else made with the secret is carried over:**

- Email verification and change-of-address links already sent stop working.
- Two-factor "trust this device" and multi-session cookies are dropped.
- **Data encrypted with the secret** (two-factor secrets and backup codes, encrypted OAuth tokens, JWT plugin keys)
  can't be decrypted afterwards. An app using any of these needs Better Auth's `secrets` option, which this doesn't
  cover: don't rotate with this alone.

An app with its own session middleware can use only the rotation, before anything reads the session:

```ts
export const middleware = [rotateSessionCookiesMiddleware(auth, { secret: env.BETTER_AUTH_SECRET }), authMiddleware];
```

## Without Better Auth

Write a `SessionSource` over your own session, and use the contexts and guards as they are:

```ts
const sessions: SessionSource<{ session: AppSession }> = {
  async read(request) {
    const session = await getSession(request.headers.get("cookie"));
    return { identity: session.has("userId") ? { session: session.data } : null, setCookies: [] };
  },
};
```

## Tests

Set `userContext` on a `RouterContextProvider` to call a loader or action as someone.

For code that goes through Better Auth itself (the session middleware, the `api/auth/*` route, account actions that call
`auth.api`), `fakeAuth()` stands in for your instance, with no database. Put one in a module of its own, typed by the
real instance, so that `auth.api` has what your plugins add:

```ts
// test/fakes/auth.server.ts
import { fakeAuth } from "@ballast-js/auth/testing";

export const auth = fakeAuth<typeof import("../../app/lib/auth.server").auth>({
  secret: process.env.BETTER_AUTH_SECRET!,
});
```

Then have Vitest load it in place of the real module, by aliasing whatever your app imports that as:

```ts
// vitest.config.ts
resolve: { alias: { "~/lib/auth.server": path.resolve("test/fakes/auth.server.ts") } },
```

Tests import the fake by its own path, which gives them its type:

```ts
import { auth } from "../fakes/auth.server";

beforeEach(() => auth.reset());

auth.signIn({ user: { id: "u1" }, session: { id: "s1" } });
auth.api.changePassword.mockResolvedValue(result);
```

- `signIn` makes `getSession` find that session, whatever cookies a request has, until `signOut` or `reset`.
- `auth.handler` and every other `auth.api` method are `vi.fn()`s that reject until a test gives them something to do.
- An app's own `$context` or options aren't faked beyond what this package reads.
