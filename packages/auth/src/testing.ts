/** A stand-in for a `betterAuth()` instance, for an app's tests with Vitest */
import type { Auth, AuthContext, Session, User } from "better-auth";
import { createCookieGetter, getCookies } from "better-auth/cookies";
import { type Mock, vi } from "vitest";
import { type BetterAuthInstance, currentSecret } from "./better-auth.js";

type Method = (...args: any[]) => any;

/** Who `signIn` takes: the instance's user and session, with as few of their fields as the test needs */
type SignedIn<TAuth extends BetterAuthInstance> = TAuth["$Infer"]["Session"] extends { user: infer U; session: infer S }
  ? { user: Partial<U>; session: Partial<S> }
  : { user: Partial<User>; session: Partial<Session> };

export type FakeAuth<TAuth extends BetterAuthInstance = Auth> = {
  /** Rejects until a test gives it something to do */
  handler: Mock<TAuth["handler"]>;
  /** Every method of the instance's `api`. All but `getSession` reject until a test gives them something to do. */
  api: { [Name in keyof TAuth["api"]]: Mock<Extract<TAuth["api"][Name], Method>> };
  $context: Promise<Pick<AuthContext, "authCookies" | "createAuthCookie" | "secret">>;
  $Infer: TAuth["$Infer"];
  /** Makes `getSession` find this session, whatever the request's cookies */
  signIn(identity: SignedIn<TAuth>): void;
  signOut(): void;
  /** Signs out, and undoes what tests have given `handler` and `api` to do, along with their recorded calls */
  reset(): void;
};

/**
 * A fake of your `betterAuth()` instance, which needs no database. It works with `betterAuthSessions`,
 * `betterAuthRoute` and the `auth()` plugin as the real one does. Name your instance's type to have its `api`, plugins
 * included:
 *
 * ```ts
 * export const auth = fakeAuth<typeof import("~/lib/auth.server").auth>({ secret: env.BETTER_AUTH_SECRET });
 * ```
 */
export function fakeAuth<TAuth extends BetterAuthInstance = Auth>({
  secret,
}: {
  /** The same setting `betterAuthSessions` is given */
  secret: string;
}): FakeAuth<TAuth> {
  let signedIn: SignedIn<TAuth> | null = null;
  const mocks: Mock<Method>[] = [];

  function mock(implementation: Method) {
    const created = vi.fn(implementation);
    mocks.push(created);
    return created;
  }

  const notSetUp = (name: string) =>
    mock(async () => {
      throw new Error(`Nothing has set up the fake ${name}: give it a result, such as with mockResolvedValue()`);
    });

  const methods = new Map<string, Mock<Method>>([
    [
      "getSession",
      mock(async (options?: { asResponse?: boolean; returnHeaders?: boolean }) => {
        if (options?.asResponse) return Response.json(signedIn);
        return options?.returnHeaders ? { headers: new Headers(), response: signedIn } : signedIn;
      }),
    ],
  ]);

  const api = new Proxy({} as FakeAuth<TAuth>["api"], {
    get(_, name) {
      // Not a thenable, so that the fake can be returned from an async function
      if (typeof name !== "string" || name === "then") return undefined;
      let method = methods.get(name);
      if (!method) methods.set(name, (method = notSetUp(`auth.api.${name}`)));
      return method;
    },
  });

  return {
    handler: notSetUp("auth.handler") as FakeAuth<TAuth>["handler"],
    api,
    $context: Promise.resolve({
      secret: currentSecret(secret),
      authCookies: getCookies({}),
      createAuthCookie: createCookieGetter({}),
    }),
    // Only its type is read
    $Infer: {} as TAuth["$Infer"],
    signIn: (identity) => {
      signedIn = identity;
    },
    signOut: () => {
      signedIn = null;
    },
    reset: () => {
      signedIn = null;
      for (const method of mocks) method.mockReset();
    },
  };
}
