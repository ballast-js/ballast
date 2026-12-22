import { applyTransformList } from "@ballast-js/core/transforms";
import { describe, expect, it } from "vitest";

import { images } from "../src/plugin.js";
import imagesInfraPlugin from "../src/sst.js";

describe("the images plugin", () => {
  it("names the module for appInfra", () => {
    expect(images().infra).toEqual({ module: "@ballast-js/attachments/sst" });
  });

  it("has the jobs consumer import the app's attachments module", () => {
    expect(images().jobModules).toBeUndefined();
    expect(images({ attachments: "./app/files" }).jobModules).toEqual(["./app/files"]);
  });

  it("installs sharp only where variants are made", async () => {
    const { install } = await imagesInfraPlugin(undefined as never);
    const roles = ["web", "migrator", "sweep", "jobsConsumer"] as const;
    const given = (jobs: boolean) =>
      roles.filter((role) =>
        applyTransformList([], install, {
          stage: "production",
          role,
          jobs,
        }).includes("sharp" as never),
      );
    expect(given(true)).toEqual(["jobsConsumer"]);
    expect(given(false)).toEqual(["web"]);
  });
});
