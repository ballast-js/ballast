/** Ported from Songwriters in Seattle, where this code began. Run against each database. */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { defineAttachments, IMAGE_CONTENT_TYPES, maxUploadBytes, variantUrl } from "../src/index.js";
import { AttachmentsChangedError } from "../src/attachments.js";
import { memoryStore } from "../src/testing.js";
import type { Harness } from "./harness.js";

export function describeAttachmentsContract(h: Harness) {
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
} = h.createAttachments({
  definitions,
  store,
  onAttached: ({ blobId }) => generateBlobVariantsJob.perform({ blobId }),
});

beforeEach(async () => {
  await h.empty();
  vi.clearAllMocks();
});

function storedAs(info: { contentType: string; size: number } | null) {
  vi.mocked(headStoredObject).mockResolvedValue(info);
}

const attachPhoto = (recordId: number, blobId: number, actorId: string) =>
  attachBlob(
    { recordType: "classified_ad", recordId, name: "photos", blobId, actorId },
  );

describe("createDirectUpload", () => {
  it("records a blob and returns a signed URL for exactly that file", async () => {
    const createdById = await h.insertTestUser();

    const result = await createDirectUpload(
      {
        filename: "Bass.PNG",
        contentType: "image/png",
        byteSize: 5000,
        createdById,
      },
    );

    if ("error" in result) throw new Error(result.error);
    expect(result.uploadUrl).toBe("https://signed.example/put");
    // A store that returns a bare URL needs nothing but the content type
    expect(result.headers).toEqual({ "Content-Type": "image/png" });
    const [blob] = await h.blobs();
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
    const createdById = await h.insertTestUser();
    const upload = (contentType: string, byteSize: number) =>
      createDirectUpload(
        { filename: "a", contentType, byteSize, createdById },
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
    expect(await h.blobs()).toHaveLength(1);
  });
});

describe("files of any type", () => {
  const downloads = defineAttachments({
    classified_ad: { photos: PHOTOS },
    project: { files: { many: true, max: 20, contentTypes: "any", maxBytes: 10 * 1024 * 1024 } },
  });
  const { attachBlob, createDirectUpload } = h.createAttachments({ definitions: downloads, store });
  const upload = async (options: Parameters<typeof createDirectUpload>[0]) => createDirectUpload(options);
  const attachPhoto = (recordId: number, blobId: number, actorId: string) =>
    attachBlob({ recordType: "classified_ad", recordId, name: "photos", blobId, actorId });

  it("takes any content type, and treats a file the browser couldn't type as binary", async () => {
    const createdById = await h.insertTestUser();

    const pdf = await upload({ filename: "Rules.pdf", contentType: "application/pdf", byteSize: 100, createdById });
    expect(pdf).toHaveProperty("blobId");
    const untyped = await upload({ filename: "scenario", contentType: "", byteSize: 100, createdById });
    expect(untyped).toHaveProperty("blobId");
    expect((await h.blobs()).map((blob) => blob.contentType).sort()).toEqual([
      "application/octet-stream",
      "application/pdf",
    ]);
  });

  it("attaches a file of a type its attachment accepts, whatever it is", async () => {
    const createdById = await h.insertTestUser();
    const { id } = await h.insertBlob(createdById, { contentType: "application/pdf", filename: "Rules.pdf" });
    storedAs({ contentType: "application/pdf", size: 1000 });

    const result = await attachBlob(
      { recordType: "project", recordId: 1, name: "files", blobId: id, actorId: createdById },
    );
    expect(result).toHaveProperty("attachment");
  });

  it("still holds a typed attachment to its types", async () => {
    const createdById = await h.insertTestUser();
    const { id } = await h.insertBlob(createdById, { contentType: "application/pdf" });
    storedAs({ contentType: "application/pdf", size: 1000 });

    expect(await attachPhoto(1, id, createdById)).toEqual({ error: "Files must be JPEG, PNG, WEBP, GIF, AVIF" });
  });

  it("asks the store to serve a download under its real name, and to make a file public, only when told to", async () => {
    const createdById = await h.insertTestUser();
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
    const actor = await h.insertTestUser();
    const first = await h.insertBlob(actor);
    const second = await h.insertBlob(actor);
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
    const rows = await h.attachments();
    expect(rows.map((r) => [r.blobId, r.recordId, r.name, r.position])).toEqual(
      [
        [first.id, "1", "photos", 0],
        [second.id, "1", "photos", 1],
      ],
    );
    expect(deleteStoredObject).not.toHaveBeenCalled();
  });

  it("only attaches a blob the actor uploaded", async () => {
    const owner = await h.insertTestUser();
    const other = await h.insertTestUser();
    const blob = await h.insertBlob(owner);

    expect(await attachPhoto(1, blob.id, other)).toEqual({
      error: "That upload wasn't found",
    });
    expect(await attachPhoto(1, 9999, owner)).toEqual({
      error: "That upload wasn't found",
    });
    expect(headStoredObject).not.toHaveBeenCalled();
    expect(await h.attachments()).toHaveLength(0);
  });

  it("won't attach the same blob twice", async () => {
    const actor = await h.insertTestUser();
    const blob = await h.insertBlob(actor);
    storedAs({ contentType: "image/jpeg", size: 1000 });
    await attachPhoto(1, blob.id, actor);

    expect(await attachPhoto(2, blob.id, actor)).toEqual({
      error: "That upload is already attached",
    });
    expect(await h.attachments()).toHaveLength(1);
  });

  it("refuses something that can't have files attached", async () => {
    const actor = await h.insertTestUser();
    const blob = await h.insertBlob(actor);
    for (const [recordType, name] of [
      ["classified_ad", "nope"],
      ["nope", "photos"],
    ]) {
      expect(
        await attachBlob(
          { recordType, recordId: 1, name, blobId: blob.id, actorId: actor },
        ),
      ).toEqual({ error: "That can't have files attached" });
    }
  });

  it("purges an upload that never arrived", async () => {
    const actor = await h.insertTestUser();
    const blob = await h.insertBlob(actor);
    storedAs(null);

    expect(await attachPhoto(1, blob.id, actor)).toEqual({
      error: "That file didn't finish uploading",
    });
    expect(await h.blobs()).toHaveLength(0);
    expect(deleteStoredObject).toHaveBeenCalledWith(blob.key);
  });

  it("purges a file whose type isn't what was declared, or isn't allowed", async () => {
    const actor = await h.insertTestUser();
    const disguised = await h.insertBlob(actor, { contentType: "image/jpeg" });
    storedAs({ contentType: "application/pdf", size: 1000 });
    expect(await attachPhoto(1, disguised.id, actor)).toEqual({
      error: "Files must be JPEG, PNG, WEBP, GIF, AVIF",
    });

    const notAnImage = await h.insertBlob(actor, { contentType: "text/html" });
    storedAs({ contentType: "text/html", size: 1000 });
    expect(await attachPhoto(1, notAnImage.id, actor)).toHaveProperty("error");

    expect(await h.blobs()).toHaveLength(0);
    expect(deleteStoredObject).toHaveBeenCalledTimes(2);
  });

  it("purges a file that isn't the size it was signed for, or is over the limit", async () => {
    const actor = await h.insertTestUser();
    const mismatch = await h.insertBlob(actor, { byteSize: 1000 });
    storedAs({ contentType: "image/jpeg", size: 999 });
    expect(await attachPhoto(1, mismatch.id, actor)).toEqual({
      error: "Files can be at most 5 MB",
    });

    const tooBig = await h.insertBlob(actor, { byteSize: PHOTOS.maxBytes + 1 });
    storedAs({ contentType: "image/jpeg", size: PHOTOS.maxBytes + 1 });
    expect(await attachPhoto(1, tooBig.id, actor)).toHaveProperty("error");

    expect(await h.blobs()).toHaveLength(0);
  });

  it("accepts a file exactly at the size limit", async () => {
    const actor = await h.insertTestUser();
    const blob = await h.insertBlob(actor, { byteSize: PHOTOS.maxBytes });
    storedAs({ contentType: "image/jpeg", size: PHOTOS.maxBytes });
    expect(await attachPhoto(1, blob.id, actor)).toHaveProperty("attachment");
  });

  it("stops at the maximum, purging the extra upload", async () => {
    const actor = await h.insertTestUser();
    storedAs({ contentType: "image/jpeg", size: 1000 });
    for (let i = 0; i < PHOTOS.max; i++) {
      await attachPhoto(1, (await h.insertBlob(actor)).id, actor);
    }
    const extra = await h.insertBlob(actor);

    expect(await attachPhoto(1, extra.id, actor)).toEqual({
      error: `There can be at most ${PHOTOS.max} photos`,
    });
    expect(deleteStoredObject).toHaveBeenCalledWith(extra.key);
    expect(await h.attachments()).toHaveLength(PHOTOS.max);
  });

  it("counts each record's attachments separately", async () => {
    const actor = await h.insertTestUser();
    storedAs({ contentType: "image/jpeg", size: 1000 });
    for (let i = 0; i < PHOTOS.max; i++) {
      await attachPhoto(1, (await h.insertBlob(actor)).id, actor);
    }
    expect(
      await attachPhoto(2, (await h.insertBlob(actor)).id, actor),
    ).toHaveProperty("attachment");
  });

  it("replaces what was there when the attachment is a single file", async () => {
    const actor = await h.insertTestUser();
    const avatar = (blobId: number) =>
      attachBlob(
        {
          recordType: "test_record",
          recordId: "u1",
          name: "avatar",
          blobId,
          actorId: actor,
        },
      );
    const old = await h.insertBlob(actor, { contentType: "image/png" });
    const next = await h.insertBlob(actor, { contentType: "image/png" });
    storedAs({ contentType: "image/png", size: 1000 });

    await avatar(old.id);
    expect(await avatar(next.id)).toHaveProperty("attachment");

    const rows = await h.attachments();
    expect(rows.map((r) => [r.blobId, r.position])).toEqual([[next.id, 0]]);
    expect(await h.blobs()).toHaveLength(1);
    expect(deleteStoredObject).toHaveBeenCalledWith(old.key);
  });
});

describe("attachStoredObject", () => {
  const key = "avatars/abc.png";

  it("makes a blob for a file already in the bucket and attaches it", async () => {
    const userId = await h.insertTestUser();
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
    const [blob] = await h.blobs();
    expect(blob).toMatchObject({
      key,
      filename: "abc.png",
      contentType: "image/png",
      byteSize: 1500,
      createdById: userId,
    });
    expect(await h.attachments()).toHaveLength(1);
  });

  it("refuses a file that isn't there, or isn't allowed, without touching it", async () => {
    const userId = await h.insertTestUser();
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

    expect(await h.blobs()).toEqual([]);
    expect(deleteStoredObject).not.toHaveBeenCalled();
  });

  it("allowOversize attaches a file over the size limit, but still checks its type and that it has content", async () => {
    const userId = await h.insertTestUser();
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
    const [blob] = await h.blobs();
    expect(blob.byteSize).toBe(5000);
  });
});

describe("variants", () => {
  it("attaching a file with named variants queues their generation, and a failure to queue doesn't fail the attach", async () => {
    const actor = await h.insertTestUser();
    const blob = await h.insertBlob(actor);
    storedAs({ contentType: "image/jpeg", size: 1000 });
    const perform = vi
      .spyOn(generateBlobVariantsJob, "perform")
      .mockResolvedValue(undefined);

    expect(await attachPhoto(1, blob.id, actor)).toHaveProperty("attachment");
    expect(perform).toHaveBeenCalledWith({ blobId: blob.id });

    const second = await h.insertBlob(actor);
    perform.mockRejectedValueOnce(new Error("queue down"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await attachPhoto(1, second.id, actor)).toHaveProperty("attachment");
    error.mockRestore();
    perform.mockRestore();
  });

  it("getAttachments returns the variants generated so far, in one extra query", async () => {
    const actor = await h.insertTestUser();
    const withVariants = await h.insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
      position: 0,
    });
    const without = await h.insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
      position: 1,
    });
    await h.insertVariants({
      blobId: withVariants.blob.id,
      name: "thumb",
      key: "variants/x/thumb.webp",
      contentType: "image/webp",
      byteSize: 10,
      width: 240,
      height: 240,
    });

    const [a, b] = (
      await getAttachments("classified_ad", [1], "photos")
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
    const actor = await h.insertTestUser();
    const { blob } = await h.insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
    });
    await h.insertVariants(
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

    await purgeAttachments("classified_ad", 1);

    expect(await h.variants()).toEqual([]);
    expect(deleteStoredObject).toHaveBeenCalledWith(blob.key);
    expect(deleteStoredObject).toHaveBeenCalledWith("variants/x/thumb.webp");
    expect(deleteStoredObject).toHaveBeenCalledWith("variants/x/large.webp");
  });
});

describe("getAttachments", () => {
  it("returns each record's files in order, and nothing for one without any", async () => {
    const actor = await h.insertTestUser();
    const second = await h.insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
      position: 1,
    });
    const first = await h.insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
      position: 0,
    });

    const found = await getAttachments("classified_ad", [1, 2], "photos");

    expect(found.get("1")?.map((a) => a.id)).toEqual([first.id, second.id]);
    expect(found.get("1")?.[0]).toMatchObject({
      filename: "photo.jpg",
      url: expect.stringContaining(first.blob.key),
    });
    expect(found.has("2")).toBe(false);
  });

  it("keeps record types and names apart", async () => {
    const actor = await h.insertTestUser();
    await h.insertAttachment({
      recordType: "other_record",
      recordId: 1,
      name: "photos",
      createdById: actor,
    });
    await h.insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "documents",
      createdById: actor,
    });
    expect(
      (await getAttachments("classified_ad", [1], "photos")).size,
    ).toBe(0);
  });

  it("handles no records at all", async () => {
    expect((await getAttachments("classified_ad", [], "photos")).size).toBe(
      0,
    );
  });
});

describe("removeAttachment", () => {
  it("removes the attachment, its blob and its stored file", async () => {
    const actor = await h.insertTestUser();
    const photo = await h.insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
    });

    expect(
      await removeAttachment(
        { recordType: "classified_ad", recordId: 1, attachmentId: photo.id },
      ),
    ).toBe(true);

    expect(await h.attachments()).toHaveLength(0);
    expect(await h.blobs()).toHaveLength(0);
    expect(deleteStoredObject).toHaveBeenCalledWith(photo.blob.key);
  });

  it("won't remove another record's attachment", async () => {
    const actor = await h.insertTestUser();
    const theirs = await h.insertAttachment({
      recordType: "classified_ad",
      recordId: 2,
      name: "photos",
      createdById: actor,
    });

    expect(
      await removeAttachment(
        { recordType: "classified_ad", recordId: 1, attachmentId: theirs.id },
      ),
    ).toBe(false);
    expect(
      await removeAttachment(
        { recordType: "other", recordId: 2, attachmentId: theirs.id },
      ),
    ).toBe(false);
    expect(await h.attachments()).toHaveLength(1);
    expect(deleteStoredObject).not.toHaveBeenCalled();
  });
});

describe("purgeUnattachedBlobs", () => {
  const DAY = 86_400_000;
  const now = new Date("2026-06-10T12:00:00Z");
  const cutoff = new Date(now.getTime() - DAY);
  const ago = (ms: number) => new Date(now.getTime() - ms);

  it("purges old blobs nothing is attached to, with their variants' files, and nothing else", async () => {
    const actor = await h.insertTestUser();
    const stale = await h.insertBlob(actor, { createdAt: ago(3 * DAY) });
    const recent = await h.insertBlob(actor, { createdAt: ago(DAY / 2) });
    const attached = await h.insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
      blob: { createdAt: ago(30 * DAY) },
    });
    await h.insertVariants({
      blobId: stale.id,
      name: "thumb",
      key: "variants/stale/thumb.webp",
      contentType: "image/webp",
      byteSize: 1,
      width: 1,
      height: 1,
    });

    expect(await purgeUnattachedBlobs(cutoff)).toBe(1);

    expect((await h.blobs()).map((b) => b.id).sort()).toEqual(
      [recent.id, attached.blob.id].sort(),
    );
    expect(deleteStoredObject).toHaveBeenCalledWith(stale.key);
    expect(deleteStoredObject).toHaveBeenCalledWith(
      "variants/stale/thumb.webp",
    );
    expect(deleteStoredObject).toHaveBeenCalledTimes(2);
    expect(await h.variants()).toEqual([]);
  });

  it("purges oldest first, at most `limit` at a time, and finds the rest next time", async () => {
    const actor = await h.insertTestUser();
    const oldest = await h.insertBlob(actor, { createdAt: ago(5 * DAY) });
    await h.insertBlob(actor, { createdAt: ago(4 * DAY) });
    await h.insertBlob(actor, { createdAt: ago(3 * DAY) });

    expect(await purgeUnattachedBlobs(cutoff, undefined, 2)).toBe(2);
    expect(await h.blobs()).toHaveLength(1);
    expect(deleteStoredObject).toHaveBeenCalledWith(oldest.key);

    expect(await purgeUnattachedBlobs(cutoff, undefined, 2)).toBe(1);
    expect(await h.blobs()).toEqual([]);
  });

  it("does nothing when there's nothing to purge", async () => {
    expect(await purgeUnattachedBlobs(cutoff)).toBe(0);
    expect(deleteStoredObject).not.toHaveBeenCalled();
  });
});

describe("purgeAttachments", () => {
  it("removes everything attached to one record, and only that record", async () => {
    const actor = await h.insertTestUser();
    const mine = [0, 1].map((position) =>
      h.insertAttachment({
        recordType: "classified_ad",
        recordId: 1,
        name: "photos",
        createdById: actor,
        position,
      }),
    );
    const kept = await h.insertAttachment({
      recordType: "classified_ad",
      recordId: 2,
      name: "photos",
      createdById: actor,
    });
    const purged = await Promise.all(mine);

    await purgeAttachments("classified_ad", 1);

    const left = await h.attachments();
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
    const actor = await h.insertTestUser();
    const ids: number[] = [];
    for (let position = 0; position < 3; position++) {
      ids.push(
        (
          await h.insertAttachment({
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
    );

  it("puts the files in the given order", async () => {
    const [a, b, c] = await addThree();
    await reorder([c, a, b]);
    const found = await getAttachments("classified_ad", [1], "photos");
    expect(found.get("1")?.map((x) => x.id)).toEqual([c, a, b]);
  });

  it("appends after a reorder", async () => {
    const [a, b, c] = await addThree();
    await reorder([c, b, a]);
    await removeAttachment(
      { recordType: "classified_ad", recordId: 1, attachmentId: b },
    );
    const actor = await h.insertTestUser();
    const blob = await h.insertBlob(actor);
    storedAs({ contentType: "image/jpeg", size: 1000 });
    const added = await attachPhoto(1, blob.id, actor);
    if (!("attachment" in added)) throw new Error("attach failed");

    const found = await getAttachments("classified_ad", [1], "photos");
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
    const found = await getAttachments("classified_ad", [1], "photos");
    expect(found.get("1")?.map((x) => x.id)).toEqual([a, b, c]);
  });
});

describe("blob and attachment rows", () => {
  it("deleting a blob deletes its attachment", async () => {
    const actor = await h.insertTestUser();
    const photo = await h.insertAttachment({
      recordType: "classified_ad",
      recordId: 1,
      name: "photos",
      createdById: actor,
    });
    await h.deleteBlob(photo.blob.id);
    expect(await h.attachments()).toHaveLength(0);
  });
});

describe("attaching at the same time", () => {
  it("keeps to the limit, and gives each file its own place", async () => {
    const actor = await h.insertTestUser();
    const uploads = [];
    for (let i = 0; i < PHOTOS.max + 3; i++) uploads.push(await h.insertBlob(actor));
    storedAs({ contentType: "image/jpeg", size: 1000 });

    const results = await Promise.all(uploads.map((blob) => attachPhoto(1, blob.id, actor)));

    expect(results.filter((result) => "attachment" in result)).toHaveLength(PHOTOS.max);
    expect((await h.attachments()).map((row) => row.position).sort()).toEqual([0, 1, 2, 3]);
    expect(await h.blobs()).toHaveLength(PHOTOS.max);
  });
});
}
