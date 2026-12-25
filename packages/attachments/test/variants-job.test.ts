import sharp from "sharp";
import { createJobQueue, type JobProducer } from "@ballast-js/jobs";
import { createPgWorkClaims } from "@ballast-js/jobs/pg/claims";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { defineAttachments } from "../src/index.js";
import { createPgAttachments } from "../src/pg/server.js";
import { memoryStore } from "../src/testing.js";
import { db, emptyDb, insertBlob, insertTestUser, pool } from "./db.js";
import * as tables from "./schema.js";

const definitions = defineAttachments({
  ad: {
    photo: { many: false, contentTypes: ["image/jpeg"], maxBytes: 1024 * 1024, variants: { thumb: { width: 10, fit: "inside" } } },
    flyer: { many: false, contentTypes: ["image/jpeg"], maxBytes: 1024 * 1024 },
  },
});
const store = memoryStore();

const claims = createPgWorkClaims({ db, table: tables.workClaims });
const performed = vi.fn<JobProducer["perform"]>(async () => {});
const producer: JobProducer = { perform: performed };
const queue = createJobQueue({ producer: () => producer, context: () => ({}) });
const files = createPgAttachments<string>({ db, tables, definitions, store, variants: { queue, claims } });

beforeEach(async () => {
  await emptyDb();
  vi.clearAllMocks();
});
afterAll(() => pool.end());

async function attach(name: "photo" | "flyer") {
  const createdById = await insertTestUser();
  const body = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#f00" } }).jpeg().toBuffer();
  const blob = await insertBlob(createdById, { contentType: "image/jpeg", byteSize: body.length });
  await store.put({ key: blob.key, body, contentType: "image/jpeg" });
  const result = await files.attachBlob({ recordType: "ad", recordId: 1, name, blobId: blob.id, actorId: createdById });
  expect(result).toHaveProperty("attachment");
  return blob;
}

describe("createPgAttachments with variants", () => {
  it("defines the job on the app's queue, which makes the variants", async () => {
    const blob = await attach("photo");
    await queue.dispatchJob("generateBlobVariants", { blobId: blob.id }, {});
    expect(await db.select().from(tables.blobVariants)).toHaveLength(1);
    // The claim was only a lock
    expect(await db.select().from(tables.workClaims)).toEqual([]);
  });

  it("does nothing while another run holds the blob", async () => {
    const blob = await attach("photo");
    await claims.claimWork("generate-blob-variants", [String(blob.id)], { now: new Date(), leaseMs: 60_000 });
    await queue.dispatchJob("generateBlobVariants", { blobId: blob.id }, {});
    expect(await db.select().from(tables.blobVariants)).toEqual([]);
  });

  it("queues the job when a file with variants is attached, and when asked", async () => {
    const photo = await attach("photo");
    await attach("flyer");
    await files.queueVariants(photo.id);
    expect(performed.mock.calls.map(([dispatch]) => dispatch.payload)).toEqual([{ blobId: photo.id }, { blobId: photo.id }]);
  });

  it("still attaches the file when the job can't be queued", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    performed.mockRejectedValueOnce(new Error("queue down"));
    await attach("photo");
    expect(error).toHaveBeenCalledWith(expect.stringContaining("Couldn't queue variants"), expect.any(Error));
    error.mockRestore();
  });

  it("won't queue anything without `variants`", async () => {
    await expect(createPgAttachments({ db, tables, definitions, store }).queueVariants(1)).rejects.toThrow("variants");
  });
});
