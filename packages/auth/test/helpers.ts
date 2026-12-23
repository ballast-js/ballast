import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { admin } from "better-auth/plugins";
import { createStaticHandler, type MiddlewareFunction, RouterContextProvider } from "react-router";

export const OLD = "old-secret-that-is-long-enough-for-better-auth";
export const NEW = "new-secret-that-is-long-enough-for-better-auth";
export const ORIGIN = "http://localhost:3000";

export type Db = Record<string, Record<string, unknown>[]>;

export const emptyDb = (): Db => ({ user: [], session: [], account: [], verification: [] });

export function authWith(db: Db, secret: string) {
  return betterAuth({
    secret,
    baseURL: ORIGIN,
    database: memoryAdapter(db),
    emailAndPassword: { enabled: true },
    plugins: [admin()],
    logger: { disabled: true },
  });
}

export const toCookieHeader = (headers: Headers) =>
  headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");

/** The cookie header a browser would send after signing up with this secret */
export async function signUp(db: Db, secret: string, rememberMe = true) {
  const auth = authWith(db, secret);
  const account = { email: "a@example.com", password: "password123" };
  const { headers } = await auth.api.signUpEmail({ body: { ...account, name: "A" }, returnHeaders: true });
  if (rememberMe) return toCookieHeader(headers);
  const signIn = await auth.api.signInEmail({ body: { ...account, rememberMe: false }, returnHeaders: true });
  return toCookieHeader(signIn.headers);
}

/** A request through React Router: the middleware, then a loader or action */
export async function request(
  middleware: MiddlewareFunction<Response>[],
  handle: (args: { request: Request; context: Readonly<RouterContextProvider>; url: URL }) => unknown,
  { path = "/", method = "GET", cookie = "" } = {},
) {
  const { queryRoute } = createStaticHandler([
    {
      id: "page",
      path: "*",
      middleware: middleware as MiddlewareFunction[],
      loader: handle,
      action: handle,
    },
  ]);
  // As React Router's server does, the same request goes to the middleware and then on to the loader or action
  const sent = new Request(`${ORIGIN}${path}`, { method, headers: cookie ? { cookie } : {} });
  return (await queryRoute(sent, {
    requestContext: new RouterContextProvider(),
    generateMiddlewareResponse: (query) => query(sent),
  })) as Response;
}
