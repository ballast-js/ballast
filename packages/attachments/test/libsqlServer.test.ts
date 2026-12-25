import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { defineAttachments } from "../src/index.js";
import { memoryStore } from "../src/testing.js";
import { libsqlHarness } from "./libsqlHarness.js";
import { describeAttachmentsContract } from "./serverContract.js";

const harness = libsqlHarness();
describeAttachmentsContract(harness);

describe("an upload while another transaction is writing", () => {
  it("waits for it", async () => {
    const files = harness.createAttachments({
      definitions: defineAttachments({ ad: { flyer: { many: false, contentTypes: ["image/png"], maxBytes: 100 } } }),
      store: memoryStore(),
    });
    const createdById = await harness.insertTestUser();
    let release = () => {};
    let started = () => {};
    const holding = new Promise<void>((resolve) => (started = resolve));
    const transaction = harness.db.transaction(async (tx) => {
      await tx.run(sql`insert into users values ('held')`);
      started();
      await new Promise<void>((resolve) => (release = resolve));
    });
    await holding;

    const upload = files.createDirectUpload({ filename: "a.png", contentType: "image/png", byteSize: 1, createdById });
    setTimeout(() => release(), 50);

    expect(await upload).toHaveProperty("blobId");
    await transaction;
  });
});
