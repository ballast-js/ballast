import { beforeEach, describe, expect, it, vi } from "vitest";

const hydrateRoot = vi.fn();
vi.mock("react-dom/client", () => ({ hydrateRoot }));
vi.mock("react-router/dom", () => ({ HydratedRouter: () => null }));

const { appClient } = await import("../src/client.js");

beforeEach(() => {
  hydrateRoot.mockReset();
  vi.stubGlobal("document", { id: "document" });
});

describe("appClient", () => {
  it("hydrates the document", () => {
    const { hydrate } = appClient();
    hydrate();
    expect(hydrateRoot).toHaveBeenCalledOnce();
    expect(hydrateRoot.mock.calls[0]![0]).toEqual({ id: "document" });
  });
});
