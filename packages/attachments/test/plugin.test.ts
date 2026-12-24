import { describe, expect, it } from "vitest";

import { images } from "../src/plugin.js";

describe("the images plugin", () => {
  it("needs sharp where jobs run", () => {
    expect(images().needs).toEqual([{ kind: "nativePackage", package: "sharp", usedBy: "jobs" }]);
  });

  it("has the jobs consumer import the app's attachments module", () => {
    expect(images().jobModules).toBeUndefined();
    expect(images({ attachments: "./app/files" }).jobModules).toEqual(["./app/files"]);
  });
});
