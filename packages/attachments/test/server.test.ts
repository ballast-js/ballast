/** Ported from Songwriters in Seattle, where this code began */
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { defineAttachments, IMAGE_CONTENT_TYPES, maxUploadBytes, variantUrl } from "../src/index.js";
import { AttachmentsChangedError, createPgAttachments } from "../src/pg/server.js";
import { memoryStore } from "../src/testing.js";
import { db, emptyDb, insertAttachment, insertBlob, insertTestUser, pool } from "./db.js";
import * as tables from "./schema.js";
import { attachments, blobVariants, blobs } from "./schema.js";

const PHOTOS = {
  many: true,
  max: 4,
  contentTypes: IMAGE_CONTENT_TYPES,
  maxBytes: 5 * 1024 * 1024,
  variants: { thumb: { width: 240, height: 240, fit: "cover" }, large: { width: 1600, fit: "inside" } },
} as const;
const definitions = defineAttachments({
  classified_ad: { photos: PHOTOS },
  test_record: { avatar: { many: false, contentTypes: ["image/png"], maxBytes: 2000 } },
});
const MAX_UPLOAD_BYTES = maxUploadBytes(definitions);

const store = memoryStore();
const headStoredObject = vi.spyOn(store, "head");
const deleteStoredObject = vi.spyOn(store, "delete");
const presignUpload = vi.spyOn(store, "presignUpload").mockResolvedValue("https://signed.example/put");
const generateBlobVariantsJob = { perform: async (_args: { blobId: number }) => {} };

const {
  attachBlob,
  attachStoredObject,
  createDirectUpload,
  getAttachments,
  purgeAttachments,
  purgeUnattachedBlobs,
  removeAttachment,
  reorderAttachments,
} = createPgAttachments<string>({
  db,
  tables,
  definitions,
  store,
  onAttached: ({ blobId }) => generateBlobVariantsJob.perform({ blobId }),
});

beforeEach(async () => {
  await emptyDb();
  vi.clearAllMocks();
});
afterAll(() => pool.end());

function storedAs(info: { contentType: string; size: number } | null) {
  vi.mocked(headStoredObject).mockResolvedValue(info);
}

const attachPhoto = (recordId: number, blobId: number, actorId: string) =>
  attachBlob(
    { recordType: "classified_ad", recordId, name: "photos", blobId, actorId },
    db,
  );

describe("createDirectUpload", () => {
  it("records a blob and returns a signed URL for exactly that file", async () => {
    const createdById = await insertTestUser();

    const result = await createDirectUpload(
      {
        filename: "Bass.PNG",
        contentType: "image/png",
        byteSize: 5000,
        createdById,
      },
      db,
    );

    if ("error" in result) throw new Error(result.error);
    expect(result.uploadUrl).toBe("https://signed.example/put");
    // A store that returns a bare URL needs nothing but the content type
    expect(result.headers).toEqual({ "Content-Type": "image/png" });
    const [blob] = await db.select().from(blobs);
    expect(blob).toMatchObject({
      id: result.blobId,
      filename: "Bass.PNG",
      contentType: "image/png",
      byteSize: 5000,
      createdById,
    });
    expect(blob?.key).toMatch(/^uploads\/[0-9a-f-]{36}\.png$/);
    expect(presignUpload).toHaveBeenCalledWith({
      key: blob?.key,
      contentType: "image/png",
      byteSize: 5000,
    });
  });

  it("refuses a type nothing accepts, and a bad or oversized length", async () => {
    const createdById = await insertTestUser();
    const upload = (contentType: string, byteSize: number) =>
      createDirectUpload(
        { filename: "a", contentType, byteSize, createdById },
        db,
      );

    expect(await upload("application/pdf", 100)).toHaveProperty("error");
    for (const size of [0, -1, 1.5, MAX_UPLOAD_BYTES + 1]) {
      expect(await upload("image/png", size)).toEqual({
        error: "Files can be at most 5 MB",
      });
    }
    expect(await upload("image/png", MAX_UPLOAD_BYTES)).toHaveProperty(
      "blobId",
    );
    expect(await db.select().from(blobs)).toHaveLength(1);
  });
});

describe("files of any type", () => {
  const downloads = defineAttachments({
    classified_ad: { photos: PHOTOS },
    project: { files: { many: true, max: 20, contentTypes: "any", maxBytes: 10 * 1024 * 1024 } },
  });
  const { attachBlob, createDirectUpload } = createPgAttachments<string>({ db, tables, definitions: downloads, store });
  const upload = async (options: Parameters<typeof createDirectUpload>[0]) => createDirectUpload(options, db);
  const attachPhoto = (recordId: number, blobId: number, actorId: string) =>
    attachBlob({ recordType: "classified_ad", recordId, name: "photos", blobId, actorId }, db);

  it("takes any content type, and treats a file the browser couldn't type as binary", async () => {
    const createdById = await insertTestUser();

    const pdf = await upload({ filename: "Rules.pdf", contentType: "application/pdf", byteSize: 100, createdById });
    expect(pdf).toHaveProperty("blobId");
    const untyped = await upload({ filename: "scenario", contentType: "", byteSize: 100, createdById });
    expect(untyped).toHaveProperty("blobId");
    expect((await db.select().from(blobs)).map((blob) => blob.contentType).sort()).toEqual([
      "application/octet-stream",
      "application/pdf",
    ]);
  });

  it("attaches a file of a type its attachment accepts, whatever it is", async () => {
    const createdById = await insertTestUser();
    const { id } = await insertBlob(createdById, { contentType: "application/pdf", filename: "Rules.pdf" });
    storedAs({ contentType: "application/pdf", size: 1000 });

    const result = await attachBlob(
      { recordType: "project", recordId: 1, name: "files", blobId: id, actorId: createdById },
      db,
    );
    expect(result).toHaveProperty("attachment");
  });

  it("still holds a typed attachment to its types", async () => {
    const createdById = await insertTestUser();
    const { id } = await insertBlob(createdById, { contentType: "application/pdf" });
    storedAs({ contentType: "application/pdf", size: 1000 });

    expect(await attachPhoto(1, id, createdById)).toEqual({ error: "Files must be JPEG, PNG, WEBP, GIF, AVIF" });
  });

  it("asks the store to serve a download under its real name, and to make a file public, only when told to", async () => {
    const createdById = await insertTestUser();
    presignUpload.mockResolvedValueOnce({
      url: "https://signed.example/put",
      headers: { "Content-Type": "application/pdf", "Content-Disposition": "attachment" },
    });

    const result = await upload({
      filename: "Rules of Play.pdf",
      contentType: "application/pdf",
      byteSize: 100,
      createdById,
      download: true,
      publicRead: true,
    });

    if ("error" in result) throw new Error(result.error);
    expect(result.headers).toEqual({ "Content-Type": "application/pdf", "Content-Disposition": "attachment" });
    expect(presignUpload).toHaveBeenCalledWith(
      expect.objectContaining({
        contentDisposition: `attachment; filename="Rules of Play.pdf"; filename*=UTF-8''Rules%20of%20Play.pdf`,
        publicRead: true,
      }),
    );
  });
});

describe("attachBlob", () => {
  it("attaches an uploaded file after the ones already there", async () => {
    const actor = await insertTestUser();
    const first = await insertBlob(actor);
    const second = await insertBlob(actor);
    storedAs({ contentType: "image/jpeg", size: 1000 });

    const a = await attachPhoto(1, first.id, actor);
    const b = await attachPhoto(1, second.id, actor);

    expect(a).toMatchObject({
      attachment: {
        filename: "photo.jpg",
        contentType: "image/jpeg",
        byteSize: 1000,
        url: expect.stringContaining(first.key),
      },
    });
    expect(b).toHaveProperty("attachment");
    const rows = await db.select().from(attachments);
    expect(rows.map((r) => [r.blobId, r.recordId, r.name, r.position])).toEqual(
      [
        [first.id, "1", "photos", 0],
        [second.id, "1", "photos", 1],
      ],
    );
    expect(deleteStoredObject).not.toHaveBeenCalled();
  });

  it("only attaches a blob the actor uploaded", async () => {
    const owner = await insertTestUser();
    const other = await insertTestUser();
    const blob = await insertBlob(owner);

    expect(await attachPhoto(1, blob.id, other)).toEqual({
      error: "That upload wasn't found",
    });
    expect(await attachPhoto(1, 9999, owner)).toEqual({
      error: "That upload wasn't found",
    });
    expect(headStoredObject).not.toHaveBeenCalled();
    expect(await db.select().from(attachments)).toHaveLength(0);
  });

  it("won't attach the same blob twice", async () => {
    const actor = await insertTestUser();
    const blob = await insertBlob(actor);
    storedAs({ contentType: "image/jpeg", size: 1000 });
    await attachPhoto(1, blob.id, actor);

    expect(await attachPhoto(2, blob.id, actor)).toEqual({
      error: "That upload is already attached",
    });
    expect(await db.select().from(attachments)).toHaveLength(1);
  });

  it("refuses something that can't have files attached", async () => {
    const actor = await insertTestUser();
    const blob = await insertBlob(actor);
    for (const [recordType, name] of [
      ["classified_ad", "nope"],
      ["nope", "photos"],
    ]) {
      expect(
        await attachBlob(
          { recordType, recordId: 1, name, blobId: blob.id, actorId: actor },
          db,
        ),
      ).toEqual({ error: "That can't have files attached" });
    }
  });

  it("purges an upload that never arrived", async () => {
    const actor = await insertTestUser();
    const blob = await insertBlob(actor);
    storedAs(null);

    expect(await attachPhoto(1, blob.id, actor)).toEqual({
      error: "That file didn't finish uploading",
    });
    expect(await db.select().from(blobs)).toHaveLength(0);
    expect(deleteStoredObject).toHaveBeenCalledWith(blob.key);
  });

  it("purges a file whose type isn't what was declared, or isn't allowed", async () => {
    const actor = await insertTestUser();
    const disguised = await insertBlob(actor, { contentType: "image/jpeg" });
    storedAs({ contentType: "application/pdf", size: 1000 });
    expect(await attachPhoto(1, disguised.id, actor)).toEqual({
      error: "Files must be JPEG, PNG, WEBP, GIF, AVIF",
    });

    const notAnImage = await insertBlob(actor, { contentType: "text/html" });
    storedAs({ contentType: "text/html", size: 1000 });
    expect(await attachPhoto(1, notAnImage.id, actor)).toHaveProperty("error");

    expect(await db.select().from(blobs)).toHaveLength(0);
    expect(deleteStoredObject).toHaveBeenCalledTimes(2);
  });

  it("purges a file that isn't the size it was signed for, or is over the limit", async () => {
    const actor = await insertTestUser();
    const mismatch = await insertBlob(actor, { byteSize: 1000 });
    storedAs({ contentType: "image/jpeg", size: 999 });
    expect(await attachPhoto(1, mismatch.id, actor)).toEqual({
      error: "Files can be at most 5 MB",
    });

    const tooBig = await insertBlob(actor, { byteSize: PHOTOS.maxBytes + 1 });
    storedAs({ contentType: "image/jpeg", size: PHOTOS.maxBytes + 1 });
    expect(await attachPhoto(1, tooBig.id, actor)).toHaveProperty("error");

    expect(await db.select().from(blobs)).toHaveLength(0);
  });

  it("accepts a file exactly at the size limit", async () => {
    const actor = await insertTestUser();
    const blob = await insertBlob(actor, { byteSize: PHOTOS.maxBytes });
    storedAs({ contentType: "image/jpeg", size: PHOTOS.maxBytes });
    expect(await attachPhoto(1, blob.id, actor)).toHaveProperty("attachment");
  });

  it("stops at the maximum, purging the extra upload", async () => {
    const actor = await insertTestUser();
    storedAs({ contentType: "image/jpeg", size: 1000 });
    for (let i = 0; i < PHOTOS.max; i++) {
      await attachPhoto(1, (await insertBlob(actor)).id, actor);
    }
    const extra = await insertBlob(actor);

    expect(await attachPhoto(1, extra.id, actor)).toEqual({
      error: `There can be at most ${PHOTOS.max} photos`,
    });
    expect(deleteStoredObject).toHaveBeenCalledWith(extra.key);
    expect(await db.select().from(attachments)).toHaveLength(PHOTOS.max);
  });

  it("counts each record's attachments separately", async () => {
    const actor = await insertTestUser();
    storedAs({ contentType: "image/jpeg", size: 1000 });
    for (let i = 0; i < PHOTOS.max; i++) {
      await attachPhoto(1, (await insertBlob(actor)).id, actor);
    }
    expect(
      await attachPhoto(2, (await insertBlob(actor)).id, actor),
    ).toHaveProperty("attachment");
  });

  it("replaces what was there when the attachment is a single file", async () => {
    const actor = await insertTestUser();
    const avatar = (blobId: number) =>
      attachBlob(
        {
          recordType: "test_record",
          recordId: "u1",
          name: "avatar",
          blobId,
          actorId: actor,
        },
        db,
      );
    const old = await insertBlob(actor, { contentType: "image/png" });
    const next = await insertBlob(actor, { contentType: "image/png" });
    storedAs({ contentType: "image/png", size: 1000 });

    await avatar(old.id);
    expect(await avatar(next.id)).toHaveProperty("attachment");

    const rows = await db.select().from(attachments);
    expect(rows.map((r) => [r.blobId, r.position])).toEqual([[next.id, 0]]);
    expect(await db.select().from(blobs)).toHaveLength(1);
    expect(deleteStoredObject).toHaveBeenCalledWith(old.key);
  });
});

describe("attachStoredObject", () => {
  const key = "avatars/abc.png";

  it("makes a blob for a file already in the bucket and attaches it", async () => {
    const userId = await insertTestUser();
    vi.mocked(headStoredObject).mockResolvedValue({
      contentType: "image/png",
      size: 1500,
    });

    const result = await attachStoredObject({
      recordType: "test_record",
      recordId: userId,
      name: "avatar",
      key,
      createdById: userId,
    });

    expect("attachment" in result).toBe(true);
    const [blob] = await db.select().from(blobs);
    expect(blob).toMatchObject({
      key,
      filename: "abc.png",
      contentType: "image/png",
      byteSize: 1500,
      createdById: userId,
    });
    expect(await db.select().from(attachments)).toHaveLength(1);
  });

  it("refuses a file that isn't there, or isn't allowed, without touching it", async () => {
    const userId = await insertTestUser();
    const args = {
      recordType: "test_record",
      recordId: userId,
      name: "avatar",
      key,
      createdById: userId,
    };

    vi.mocked(headStoredObject).mockResolvedValue(null);
    expect(await attachStoredObject(args)).toEqual({
      error: "That file isn't in storage",
    });

    vi.mocked(headStoredObject).mockResolvedValue({
      contentType: "image/gif",
      size: 100,
    });
    expect("error" in (await attachStoredObject(args))).toBe(true);

    vi.mocked(headStoredObject).mockResolvedValue({
      contentType: "image/png",
      size: 5000,
    });
    expect("error" in (await attachStoredObject(args))).toBe(true);

    expect(await db.select().from(blobs)).toEqual([]);
    expect(deleteStoredObject).not.toHaveBeenCalled();
  });

  it("allowOversize attaches a file over the size limit, but still checks its type and that it has content", async () => {
    const userId = await insertTestUser();
    const args = {
      recordType: "test_record",
      recordId: userId,
      name: "avatar",
      key,
      createdById: userId,
      allowOversize: true,
    };

    vi.mocked(headStoredObject).mockResolvedValue({
      contentType: "image/gif",
      size: 5000,
    });
    expect("error" in (await attachStoredObject(args))).toBe(true);

    vi.mocked(headStoredObject).mockResolvedValue({
      contentType: "image/png",
      size: 0,
    });
    expect("error" in (await attachStoredObject(args))).toBe(true);

    vi.mocked(headStoredObject).mockResolvedValue({
      contentType: "image/png",
      size: 5000,
    });
    expect("attachment" in (await attachStoredObject(args))).toBe(true);
    const [blob] = await db.select().from(blobs);
    expect(blob.byteSize).toBe(5000);
  });
});

describe("variants", () => {
  it("attaching a file with named variants queues their generation, and a failure to queue doesn't fail the attach", async () => {
    const actor = await insertTestUser();
    const blob = await insertBlob(actor);
    storedAs({ contentType: "image/jpeg", size: 1000 });
    const perform = vi
      .spyOn(generateBlobVariantsJob, "perform")
      .mockResolvedValue(undefined);

    expect(await attachPhoto(1, blob.id, actor)).toHaveProperty("attachment");
    expect(perform).toHaveBeenCalledWith({ blobId: blob.id });

    const second = await insertBlob(actor);
    perform.mockRejectedValueOnce(new Error("queue down"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await attachPhoto(1, second.id, actor)).toHaveProperty("attachment");
    error.mockRestore();
    perform.mockRestore();
  });

  it("getAttachments returns the variants generated so far, in one extra query", async () => {
    const actor = await insertTestUser();
    const withVariants = await insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
      position: 0,
    });
    const without = await insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
      position: 1,
    });
    await db.insert(blobVariants).values({
      blobId: withVariants.blob.id,
      name: "thumb",
      key: "variants/x/thumb.webp",
      contentType: "image/webp",
      byteSize: 10,
      width: 240,
      height: 240,
    });

    const [a, b] = (
      await getAttachments("classified_ad", [1], "photos", db)
    ).get("1")!;

    expect(a.variants).toEqual({
      thumb: expect.stringContaining("variants/x/thumb.webp"),
    });
    expect(b.variants).toEqual({});
    expect(variantUrl(a, "thumb")).toContain("variants/x/thumb.webp");
    // Not generated yet: the original.
    expect(variantUrl(a, "large")).toBe(a.url);
    expect(variantUrl(b, "thumb")).toBe(b.url);
    expect(without.id).toBe(b.id);
  });

  it("purging a blob deletes its variants' rows and files too", async () => {
    const actor = await insertTestUser();
    const { blob } = await insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
    });
    await db.insert(blobVariants).values(
      ["thumb", "large"].map((name) => ({
        blobId: blob.id,
        name,
        key: `variants/x/${name}.webp`,
        contentType: "image/webp",
        byteSize: 10,
        width: 1,
        height: 1,
      })),
    );

    await purgeAttachments("classified_ad", 1, db);

    expect(await db.select().from(blobVariants)).toEqual([]);
    expect(deleteStoredObject).toHaveBeenCalledWith(blob.key);
    expect(deleteStoredObject).toHaveBeenCalledWith("variants/x/thumb.webp");
    expect(deleteStoredObject).toHaveBeenCalledWith("variants/x/large.webp");
  });
});

describe("getAttachments", () => {
  it("returns each record's files in order, and nothing for one without any", async () => {
    const actor = await insertTestUser();
    const second = await insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
      position: 1,
    });
    const first = await insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
      position: 0,
    });

    const found = await getAttachments("classified_ad", [1, 2], "photos", db);

    expect(found.get("1")?.map((a) => a.id)).toEqual([first.id, second.id]);
    expect(found.get("1")?.[0]).toMatchObject({
      filename: "photo.jpg",
      url: expect.stringContaining(first.blob.key),
    });
    expect(found.has("2")).toBe(false);
  });

  it("keeps record types and names apart", async () => {
    const actor = await insertTestUser();
    await insertAttachment({
      recordType: "other_record",
      recordId: 1,
      name: "photos",
      createdById: actor,
    });
    await insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "documents",
      createdById: actor,
    });
    expect(
      (await getAttachments("classified_ad", [1], "photos", db)).size,
    ).toBe(0);
  });

  it("handles no records at all", async () => {
    expect((await getAttachments("classified_ad", [], "photos", db)).size).toBe(
      0,
    );
  });
});

describe("removeAttachment", () => {
  it("removes the attachment, its blob and its stored file", async () => {
    const actor = await insertTestUser();
    const photo = await insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
    });

    expect(
      await removeAttachment(
        { recordType: "classified_ad", recordId: 1, attachmentId: photo.id },
        db,
      ),
    ).toBe(true);

    expect(await db.select().from(attachments)).toHaveLength(0);
    expect(await db.select().from(blobs)).toHaveLength(0);
    expect(deleteStoredObject).toHaveBeenCalledWith(photo.blob.key);
  });

  it("won't remove another record's attachment", async () => {
    const actor = await insertTestUser();
    const theirs = await insertAttachment({
      recordType: "classified_ad",
      recordId: 2,
      name: "photos",
      createdById: actor,
    });

    expect(
      await removeAttachment(
        { recordType: "classified_ad", recordId: 1, attachmentId: theirs.id },
        db,
      ),
    ).toBe(false);
    expect(
      await removeAttachment(
        { recordType: "other", recordId: 2, attachmentId: theirs.id },
        db,
      ),
    ).toBe(false);
    expect(await db.select().from(attachments)).toHaveLength(1);
    expect(deleteStoredObject).not.toHaveBeenCalled();
  });
});

describe("purgeUnattachedBlobs", () => {
  const DAY = 86_400_000;
  const now = new Date("2026-06-10T12:00:00Z");
  const cutoff = new Date(now.getTime() - DAY);
  const ago = (ms: number) => new Date(now.getTime() - ms);

  it("purges old blobs nothing is attached to, with their variants' files, and nothing else", async () => {
    const actor = await insertTestUser();
    const stale = await insertBlob(actor, { createdAt: ago(3 * DAY) });
    const recent = await insertBlob(actor, { createdAt: ago(DAY / 2) });
    const attached = await insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
      blob: { createdAt: ago(30 * DAY) },
    });
    await db.insert(blobVariants).values({
      blobId: stale.id,
      name: "thumb",
      key: "variants/stale/thumb.webp",
      contentType: "image/webp",
      byteSize: 1,
      width: 1,
      height: 1,
    });

    expect(await purgeUnattachedBlobs(cutoff, db)).toBe(1);

    expect((await db.select().from(blobs)).map((b) => b.id).sort()).toEqual(
      [recent.id, attached.blob.id].sort(),
    );
    expect(deleteStoredObject).toHaveBeenCalledWith(stale.key);
    expect(deleteStoredObject).toHaveBeenCalledWith(
      "variants/stale/thumb.webp",
    );
    expect(deleteStoredObject).toHaveBeenCalledTimes(2);
    expect(await db.select().from(blobVariants)).toEqual([]);
  });

  it("purges oldest first, at most `limit` at a time, and finds the rest next time", async () => {
    const actor = await insertTestUser();
    const oldest = await insertBlob(actor, { createdAt: ago(5 * DAY) });
    await insertBlob(actor, { createdAt: ago(4 * DAY) });
    await insertBlob(actor, { createdAt: ago(3 * DAY) });

    expect(await purgeUnattachedBlobs(cutoff, db, 2)).toBe(2);
    expect(await db.select().from(blobs)).toHaveLength(1);
    expect(deleteStoredObject).toHaveBeenCalledWith(oldest.key);

    expect(await purgeUnattachedBlobs(cutoff, db, 2)).toBe(1);
    expect(await db.select().from(blobs)).toEqual([]);
  });

  it("does nothing when there's nothing to purge", async () => {
    expect(await purgeUnattachedBlobs(cutoff, db)).toBe(0);
    expect(deleteStoredObject).not.toHaveBeenCalled();
  });
});

describe("purgeAttachments", () => {
  it("removes everything attached to one record, and only that record", async () => {
    const actor = await insertTestUser();
    const mine = [0, 1].map((position) =>
      insertAttachment({
        recordType: "classified_ad",
        recordId: 1,
        name: "photos",
        createdById: actor,
        position,
      }),
    );
    const kept = await insertAttachment({
      recordType: "classified_ad",
      recordId: 2,
      name: "photos",
      createdById: actor,
    });
    const purged = await Promise.all(mine);

    await purgeAttachments("classified_ad", 1, db);

    const left = await db.select().from(attachments);
    expect(left.map((a) => a.id)).toEqual([kept.id]);
    expect(
      vi
        .mocked(deleteStoredObject)
        .mock.calls.map(([key]) => key)
        .sort(),
    ).toEqual(purged.map((p) => p.blob.key).sort());
  });
});

describe("reorderAttachments", () => {
  async function addThree() {
    const actor = await insertTestUser();
    const ids: number[] = [];
    for (let position = 0; position < 3; position++) {
      ids.push(
        (
          await insertAttachment({
            recordType: "classified_ad",
            recordId: 1,
            name: "photos",
            createdById: actor,
            position,
          })
        ).id,
      );
    }
    return ids;
  }
  const reorder = (orderedIds: number[]) =>
    reorderAttachments(
      { recordType: "classified_ad", recordId: 1, name: "photos", orderedIds },
      db,
    );

  it("puts the files in the given order", async () => {
    const [a, b, c] = await addThree();
    await reorder([c, a, b]);
    const found = await getAttachments("classified_ad", [1], "photos", db);
    expect(found.get("1")?.map((x) => x.id)).toEqual([c, a, b]);
  });

  it("appends after a reorder", async () => {
    const [a, b, c] = await addThree();
    await reorder([c, b, a]);
    await removeAttachment(
      { recordType: "classified_ad", recordId: 1, attachmentId: b },
      db,
    );
    const actor = await insertTestUser();
    const blob = await insertBlob(actor);
    storedAs({ contentType: "image/jpeg", size: 1000 });
    const added = await attachPhoto(1, blob.id, actor);
    if (!("attachment" in added)) throw new Error("attach failed");

    const found = await getAttachments("classified_ad", [1], "photos", db);
    expect(found.get("1")?.map((x) => x.id)).toEqual([
      c,
      a,
      added.attachment.id,
    ]);
  });

  it("refuses a list that's missing, repeats or invents a file", async () => {
    const [a, b, c] = await addThree();
    for (const ids of [
      [a, b],
      [a, a, b],
      [a, b, c, 9999],
      [a, b, 9999],
    ]) {
      await expect(reorder(ids)).rejects.toBeInstanceOf(
        AttachmentsChangedError,
      );
    }
    const found = await getAttachments("classified_ad", [1], "photos", db);
    expect(found.get("1")?.map((x) => x.id)).toEqual([a, b, c]);
  });
});

describe("blob and attachment rows", () => {
  it("deleting a blob deletes its attachment", async () => {
    const actor = await insertTestUser();
    const photo = await insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
    });
    await db.delete(blobs).where(eq(blobs.id, photo.blob.id));
    expect(await db.select().from(attachments)).toHaveLength(0);
  });
});
