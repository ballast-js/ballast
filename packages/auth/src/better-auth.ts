import type { AuthContext } from "better-auth";
import { parseCookies, serializeSignedCookie } from "better-call";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { MiddlewareFunction } from "react-router";
import { addCookies } from "./cookies.js";
import { parseSecrets } from "./secrets.js";
import type { SessionSource } from "./server.js";

/** The part of `betterAuth()`'s result that's used here */
export type BetterAuthInstance = {
  handler(request: Request): Promise<Response>;
  api: {
    // Better Auth types it by its options, which nothing narrower would accept
    getSession: (...args: any[]) => unknown;
  };
  $context: Promise<Pick<AuthContext, "authCookies" | "createAuthCookie" | "secret">>;
  $Infer: { Session: { session: unknown } };
};

export type RotationOptions = {
  /** The whole setting, previous secret included */
  secret: string;
  /**
   * The signed cookies to carry over, by Better Auth's name for each.
   * Defaults to ["session_token", "dont_remember", "admin_session"].
   */
  signedCookies?: string[];
};

const DEFAULT_SIGNED_COOKIES = ["session_token", "dont_remember", "admin_session"];

/** The secret to give `betterAuth()`, from a "current", "current,previous" or JSON value */
export function currentSecret(value: string): string {
  return parseSecrets(value).current;
}

function signedWith(value: string, signature: string, secret: string) {
  const expected = createHmac("sha256", secret).update(value).digest("base64");
  return signature.length === expected.length && timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

function cookieFor(context: Awaited<BetterAuthInstance["$context"]>, name: string) {
  const { sessionToken, dontRememberToken } = context.authCookies;
  if (name === "session_token") return sessionToken;
  if (name === "dont_remember") return dontRememberToken;
  // The admin plugin sets its cookie, the admin's own session, with the session token's attributes
  const cookie = context.createAuthCookie(name);
  return name === "admin_session" ? { name: cookie.name, attributes: sessionToken.attributes } : cookie;
}

/**
 * Better Auth only accepts cookies signed with its current secret. This re-signs the ones signed with a previous one, on
 * the incoming request, so that they work right away, and gives the `Set-Cookie` values that make the browser's copies
 * keep working once the previous secret is gone.
 */
async function rotate(auth: BetterAuthInstance, options: RotationOptions, request: Request): Promise<string[]> {
  const { current, previous } = parseSecrets(options.secret);
  const context = await auth.$context;
  if (context.secret !== current) {
    throw new Error("Better Auth's secret isn't the current one: give betterAuth() `secret: currentSecret(...)`");
  }
  const header = request.headers.get("cookie");
  if (previous.length === 0 || !header) return [];

  const cookies = parseCookies(header);
  const stale = (options.signedCookies ?? DEFAULT_SIGNED_COOKIES).flatMap((name) => {
    const cookie = cookieFor(context, name);
    const signed = cookies.get(cookie.name) ?? "";
    const dot = signed.lastIndexOf(".");
    const value = signed.slice(0, dot);
    const signature = signed.slice(dot + 1);
    const isStale = dot > 0 && previous.some((secret) => signedWith(value, signature, secret));
    return isStale ? [{ ...cookie, value }] : [];
  });
  if (stale.length === 0) return [];

  // Without "remember me", the browser should still forget these when it closes
  const forgetOnClose = cookies.has(context.authCookies.dontRememberToken.name);
  const resigned = await Promise.all(
    stale.map(async ({ name, value, attributes }) => ({
      name,
      setCookie: await serializeSignedCookie(name, value, current, {
        ...attributes,
        maxAge: forgetOnClose ? undefined : attributes.maxAge,
      }),
    })),
  );

  const replacements = new Map(resigned.map(({ name, setCookie }) => [name, setCookie.split(";")[0]!]));
  request.headers.set(
    "cookie",
    header
      .split(";")
      .map((pair) => pair.trim())
      .map((pair) => replacements.get(pair.split("=", 1)[0]!) ?? pair)
      .join("; "),
  );
  return resigned.map(({ setCookie }) => setCookie);
}

/**
 * Reads Better Auth sessions for `authSessionMiddleware`. Rotation happens first, inside it, so the two can't be put in
 * the wrong order. It also passes on the cookies `getSession` sets when it refreshes or ends a session.
 */
export function betterAuthSessions<Auth extends BetterAuthInstance>(
  auth: Auth,
  options: RotationOptions,
): SessionSource<Auth["$Infer"]["Session"]> {
  return {
    async read(request) {
      const rotated = await rotate(auth, options, request);
      const { headers, response } = (await auth.api.getSession({ headers: request.headers, returnHeaders: true })) as {
        headers: Headers;
        response: Auth["$Infer"]["Session"] | null;
      };
      return { identity: response, setCookies: [...rotated, ...headers.getSetCookie()] };
    },
  };
}

/** Rotation on its own, for an app that keeps its own session middleware. Must run before anything reads the session. */
export function rotateSessionCookiesMiddleware(
  auth: BetterAuthInstance,
  options: RotationOptions,
): MiddlewareFunction<Response> {
  return async ({ request }, next) => {
    const setCookies = await rotate(auth, options, request);
    if (setCookies.length === 0) return;
    return addCookies(await next(), setCookies);
  };
}

/**
 * The exports of the app's `api/auth/*` route module. Export each by name, since React Router's build can't remove a
 * destructured route export:
 *
 * ```ts
 * const authRoute = betterAuthRoute(auth);
 * export const loader = authRoute.loader;
 * export const action = authRoute.action;
 * ```
 */
export function betterAuthRoute(auth: BetterAuthInstance) {
  const handle = ({ request }: { request: Request }) => auth.handler(request);
  return { loader: handle, action: handle };
}
