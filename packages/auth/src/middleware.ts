/** What the `auth()` plugin adds to `virtual:ballast/middleware` */
import type { MiddlewarePluginFactory } from "@ballast-js/core/plugin";
import { betterAuthSessions, type BetterAuthInstance } from "./better-auth.js";
import type { AuthOptions } from "./plugin.js";
import { authSessionMiddleware } from "./server.js";

const authMiddleware: MiddlewarePluginFactory<AuthOptions<unknown, BetterAuthInstance>> = ({
  contexts,
  auth,
  secret,
  signedCookies,
  loadUser,
}) => ({
  middleware: [
    (list) => [
      ...list,
      authSessionMiddleware(contexts, { sessions: betterAuthSessions(auth, { secret, signedCookies }), loadUser }),
    ],
  ],
});

export default authMiddleware;
