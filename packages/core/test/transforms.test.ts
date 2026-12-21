import { describe, expect, it } from "vitest";

import type { ViteTransforms } from "../src/vite.js";
import { applyTransformList, joinTransforms } from "../src/transforms.js";

const adding =
  (name: string) =>
  (list: string[]): string[] => [...list, name];

describe("joinTransforms", () => {
  it("runs the plugins' transforms in the order the plugins are given", () => {
    const { bundle } = joinTransforms<ViteTransforms>([
      { bundle: [adding("first"), adding("second")] },
      { bundle: [adding("third")] },
    ]);
    expect(applyTransformList([], bundle)).toEqual([
      "first",
      "second",
      "third",
    ]);
  });

  it("keeps each list apart, and skips what a plugin doesn't have", () => {
    const a = () => "a";
    const b = () => "b";
    expect(
      joinTransforms<{ one?: unknown[]; two?: unknown[] }>([
        { one: [a] },
        { one: undefined, two: [b] },
        {},
      ]),
    ).toEqual({ one: [a], two: [b] });
  });

  it("leaves the plugins' own lists alone", () => {
    const first = { bundle: [adding("first")] };
    joinTransforms<ViteTransforms>([first, { bundle: [adding("second")] }]);
    expect(first.bundle).toHaveLength(1);
  });

  it("gives no lists when there are no plugins", () => {
    expect(joinTransforms([])).toEqual({});
  });
});
