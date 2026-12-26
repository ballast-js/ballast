import { beforeEach, describe, expect, it } from "vitest";
import { betterAuthRoute, betterAuthSessions, type BetterAuthInstance } from "../src/better-auth.js";
import { createAuthContexts } from "../src/index.js";
import { authSessionMiddleware } from "../src/server.js";
import { fakeAuth } from "../src/testing.js";
import { type authWith, NEW, OLD, ORIGIN, request, signUp, emptyDb } from "./helpers.js";

type TestAuth = ReturnType<typeof authWith>;
type TestSession = TestAuth["$Infer"]["Session"]["session"];

const auth = fakeAuth<TestAuth>({ secret: `${NEW},${OLD}` });
beforeEach(() => auth.reset());

const contexts = createAuthContexts<string, TestSession>();

/** Who the app's session middleware says is signed in */
async function visit(cookie = "") {
  let seen: [string | null, TestSession | null] | undefined;
  const middleware = authSessionMiddleware(contexts, {
    sessions: betterAuthSessions(auth, { secret: `${NEW},${OLD}` }),
    loadUser: async ({ user }) => user.id,
  });
  await request(
    [middleware],
    ({ context }) => {
      seen = [context.get(contexts.userContext), context.get(contexts.sessionContext)];
      return new Response("ok");
    },
    { cookie },
  );
  return seen;
}

describe("fakeAuth", () => {
  it("signs a visitor in and out of the session middleware", async () => {
    expect(await visit()).toEqual([null, null]);
    auth.signIn({ user: { id: "u1" }, session: { id: "s1" } });
    expect(await visit()).toEqual(["u1", { id: "s1" }]);
    auth.signOut();
    expect(await visit()).toEqual([null, null]);
  });

  it("gets through rotation with a cookie signed with a previous secret", async () => {
    auth.signIn({ user: { id: "u1" }, session: { id: "s1" } });
    expect(await visit(await signUp(emptyDb(), OLD))).toEqual(["u1", { id: "s1" }]);
  });

  it("answers getSession however it's asked", async () => {
    auth.signIn({ user: { id: "u1" }, session: { id: "s1" } });
    const headers = new Headers();
    expect((await auth.api.getSession({ headers }))?.user.id).toBe("u1");
    const response: unknown = await auth.api.getSession({ headers, asResponse: true });
    expect(response).toBeInstanceOf(Response);
  });

  it("rejects what no test has set up", async () => {
    await expect(auth.api.signOut({ headers: new Headers() })).rejects.toThrow("auth.api.signOut");
    await expect(auth.handler(new Request(ORIGIN))).rejects.toThrow("auth.handler");
  });

  it("takes results and records calls, for plugins' methods too, until reset", async () => {
    const now = new Date();
    const user = { id: "u1", name: "A", email: "a@example.com", emailVerified: true, createdAt: now, updatedAt: now };
    auth.api.changePassword.mockResolvedValue({ token: null, user });
    auth.api.listUsers.mockResolvedValue({ users: [], total: 0 });
    const body = { currentPassword: "old-password", newPassword: "new-password" };

    await expect(auth.api.changePassword({ body })).resolves.toEqual({ token: null, user });
    await expect(auth.api.listUsers({ query: {} })).resolves.toEqual({ users: [], total: 0 });
    expect(auth.api.changePassword).toHaveBeenCalledWith({ body });

    auth.reset();
    expect(auth.api.changePassword).not.toHaveBeenCalled();
    await expect(auth.api.changePassword({ body })).rejects.toThrow("auth.api.changePassword");
  });

  it("stands in behind betterAuthRoute", async () => {
    auth.handler.mockResolvedValue(new Response("handled"));
    const { loader } = betterAuthRoute(auth);
    expect(await (await loader({ request: new Request(`${ORIGIN}/api/auth/ok`) })).text()).toBe("handled");
  });

  it("is a BetterAuthInstance without naming the app's", () => {
    const untyped: BetterAuthInstance = fakeAuth({ secret: NEW });
    expect(untyped.api.getSession).toBeTypeOf("function");
  });
});
