import { type MiddlewareFunction, redirect, type RouterContextProvider } from "react-router";
import { addCookies } from "./cookies.js";
import type { AuthContexts } from "./index.js";

/** Where sessions come from. `betterAuthSessions` makes one; another library needs only this much. */
export type SessionSource<Identity extends { session: unknown }> = {
  read(request: Request): Promise<{
    identity: Identity | null;
    /** `Set-Cookie` values to add to the response, unless it sets the same cookie itself */
    setCookies: string[];
  }>;
};

export type LoadUser<User, Identity> = (
  identity: Identity,
  args: { request: Request; context: Readonly<RouterContextProvider> },
) => Promise<User | null>;

/**
 * Reads the session, and sets the user and session contexts. It goes on the root route, before anything that reads
 * them.
 */
export function authSessionMiddleware<User, Identity extends { session: unknown }>(
  contexts: AuthContexts<User, Identity["session"]>,
  options: {
    sessions: SessionSource<Identity>;
    /** Called only when there's a session. Null means the visitor counts as signed out. */
    loadUser: LoadUser<User, Identity>;
  },
): MiddlewareFunction<Response> {
  return async ({ request, context }, next) => {
    const { identity, setCookies } = await options.sessions.read(request);
    const user = identity ? await options.loadUser(identity, { request, context }) : null;
    context.set(contexts.userContext, user);
    context.set(contexts.sessionContext, identity && user !== null ? identity.session : null);
    if (setCookies.length === 0) return;
    return addCookies(await next(), setCookies);
  };
}

/** The path and query asked for, as a page's URL: without what React Router adds to fetch a route's data */
function pagePath(url: URL) {
  const pathname = url.pathname
    .replace(/\/_root\.data$/, "/")
    // How a path ending in a slash is asked for
    .replace(/\/_\.data$/, "/")
    .replace(/\.data$/, "");
  const search = new URLSearchParams(url.search);
  search.delete("_routes");
  const query = search.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export function createAuthGuards<User, Session>(
  contexts: AuthContexts<User, Session>,
  options: {
    /** `returnTo` is the path and query asked for, without React Router's `.data` suffix */
    signInPath(returnTo: string): string;
    /** Where `signedOutOnly` sends someone who is signed in. Defaults to "/". */
    signedInPath?: string;
  },
) {
  const signInRedirect = (url: URL) => redirect(options.signInPath(pagePath(url)));

  const requireSignedIn: MiddlewareFunction<Response> = async ({ context, url }) => {
    if (context.get(contexts.userContext) === null) return signInRedirect(url);
  };

  const signedOutOnly: MiddlewareFunction<Response> = async ({ context }) => {
    if (context.get(contexts.userContext) !== null) return redirect(options.signedInPath ?? "/");
  };

  /** For a loader or action: the user, typed non-null, or a thrown redirect to sign in */
  function requireUser({ context, url }: { context: Readonly<RouterContextProvider>; url: URL }): User {
    const user = context.get(contexts.userContext);
    if (user === null) throw signInRedirect(url);
    return user;
  }

  return { requireSignedIn, signedOutOnly, requireUser };
}

/** A redirect that keeps the cookies an auth endpoint set, and nothing else of its response */
export function redirectWithCookies(to: string, from: Response | Headers, init?: number | ResponseInit): Response {
  const response = redirect(to, init);
  for (const cookie of (from instanceof Headers ? from : from.headers).getSetCookie()) {
    response.headers.append("Set-Cookie", cookie);
  }
  return response;
}
