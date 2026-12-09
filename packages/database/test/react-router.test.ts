import { RouterContextProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { createReadDbContext } from "../src/react-router.js";

describe("createReadDbContext", () => {
  it("yields the default without any middleware setting it", () => {
    const real = { name: "real" };
    const ctx = createReadDbContext(real);
    expect(new RouterContextProvider().get(ctx)).toBe(real);
  });

  it("lets a caller set a different handle", () => {
    const ctx = createReadDbContext({ name: "real" });
    const provider = new RouterContextProvider();
    provider.set(ctx, { name: "test" });
    expect(provider.get(ctx)).toEqual({ name: "test" });
  });
});
