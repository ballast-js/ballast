import { applyTransformList } from "@ballast-js/core/transforms";
import { describe, expect, it } from "vitest";

import { sesMail } from "../src/plugin.js";
import mailInfraPlugin from "../src/sst.js";

describe("the mail plugin", () => {
  it("names the module for sstAppInfra", () => {
    expect(sesMail().sstInfra).toEqual({ module: "@ballast-js/mail/sst" });
  });

  it("adds permission to send through SES, keeping the others", async () => {
    const { permissions } = await mailInfraPlugin(undefined as never);
    const other = { actions: ["s3:GetObject"], resources: ["arn"] };
    expect(applyTransformList([other], permissions)).toEqual([
      other,
      { actions: ["ses:SendEmail", "ses:SendRawEmail"], resources: ["*"] },
    ]);
  });
});
