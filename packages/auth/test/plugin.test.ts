import type { Session } from "better-auth";
import { applyTransformList } from "@ballast-js/core/transforms";
import { describe, expect, it } from "vitest";
import { createAuthContexts } from "../src/index.js";
import authMiddleware from "../src/middleware.js";
import { auth, defineAuthOptions } from "../src/plugin.js";
import { authWith, emptyDb, NEW, request, signUp } from "./helpers.js";

describe("the auth plugin", () => {
  it("names its middleware and the app's options", () => {
    expect(auth({ server: "./app/authOptions" }).middleware).toEqual({
      module: "@ballast-js/auth/middleware",
      options: "./app/authOptions",
    });
  });

  it("adds the session middleware for those options", async () => {
    const db = emptyDb();
    const contexts = createAuthContexts<string, Session>();
    const options = defineAuthOptions({
      contexts,
      auth: authWith(db, NEW),
      secret: NEW,
      loadUser: async ({ user }) => user.email,
    });
    const list = applyTransformList([], authMiddleware(options as never).middleware);
    expect(list).toHaveLength(1);

    let email: string | null = null;
    await request(
      list,
      ({ context }) => {
        email = context.get(contexts.userContext);
        return new Response("ok");
      },
      { cookie: await signUp(db, NEW) },
    );
    expect(email).toBe("a@example.com");
  });
});
