/** For `ballast.config.ts`. It only describes the plugin, so it imports nothing but types. */
import type { BallastPlugin } from "@ballast-js/core/plugin";
import type { BetterAuthInstance, RotationOptions } from "./better-auth.js";
import type { AuthContexts } from "./index.js";
import type { LoadUser } from "./server.js";

export type AuthOptions<User, Auth extends BetterAuthInstance> = RotationOptions & {
  contexts: AuthContexts<User, Auth["$Infer"]["Session"]["session"]>;
  auth: Auth;
  /** Called only when there's a session. Null means the visitor counts as signed out. */
  loadUser: LoadUser<User, Auth["$Infer"]["Session"]>;
};

/** For the file `auth()` names: checks the options' types, and returns them */
export function defineAuthOptions<User, Auth extends BetterAuthInstance>(options: AuthOptions<User, Auth>) {
  return options;
}

/**
 * Better Auth sessions on every route: `authSessionMiddleware`, in `virtual:ballast/middleware`, which the app's root
 * route exports. `server` is a module whose default export is `defineAuthOptions(...)`. A path starting with `.` is from
 * the app's root.
 */
export function auth({ server }: { server: string }): BallastPlugin<"auth"> {
  return { name: "auth", middleware: { module: "@ballast-js/auth/middleware", options: server } };
}
