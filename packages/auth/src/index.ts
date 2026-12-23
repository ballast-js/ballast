/** What route modules may import: nothing here pulls server code into the browser */
import { createContext, type RouterContext } from "react-router";

export type AuthContexts<User, Session> = {
  /** The signed-in user, or null */
  userContext: RouterContext<User | null>;
  sessionContext: RouterContext<Session | null>;
};

/** Neither context has a default, so reading one where the session middleware didn't run throws */
export function createAuthContexts<User, Session>(): AuthContexts<User, Session> {
  return { userContext: createContext<User | null>(), sessionContext: createContext<Session | null>() };
}

/**
 * `value` if it's a path on this site, and `fallback` otherwise. The path to return to after signing in comes from the
 * query string, so it mustn't be able to send anyone to another site.
 */
export function safeReturnTo(value: string | null | undefined, fallback = "/"): string {
  // An absolute URL, or a protocol-relative "//host" or "/\host" one, which browsers treat the same way
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  // Browsers strip a tab or newline, which would turn "/\t/host" into "//host"
  if ([...value].some((character) => character.charCodeAt(0) < 0x20)) return fallback;
  return value;
}
