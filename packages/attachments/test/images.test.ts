/** Ported from Songwriters in Seattle, where this code began */
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createPgImageVariants } from "../src/pg/images.js";
import { defineAttachments } from "../src/index.js";
import { memoryStore } from "../src/testing.js";
import { db, emptyDb, insertAttachment, insertBlob, insertTestUser, pool } from "./db.js";
import * as tables from "./schema.js";
import { blobVariants, blobs } from "./schema.js";

const contentTypes = ["image/jpeg", "image/avif"];
const definitions = defineAttachments({
  ad: {
    photos: {
      many: true,
      max: 4,
      contentTypes,
      maxBytes: 5 * 1024 * 1024,
      variants: { thumb: { width: 240, height: 240, fit: "cover" }, large: { width: 1600, fit: "inside" } },
    },
  },
  event: {
    banner: {
      many: false,
      contentTypes,
      maxBytes: 5 * 1024 * 1024,
      variants: { email: { width: 1200, fit: "inside", format: "jpeg" } },
    },
  },
});

const store = memoryStore();
const get = vi.spyOn(store, "get");
const put = vi.spyOn(store, "put");
const { generateVariants } = createPgImageVariants({ db, tables, definitions, store });

beforeEach(async () => {
  await emptyDb();
  store.objects.clear();
  vi.clearAllMocks();
});
afterAll(() => pool.end());

/** An attached file, with what the browser uploaded for it in the store */
async function attached(
  body: Buffer,
  { key = "uploads/abc123.jpg", contentType = "image/jpeg", recordType = "ad", name = "photos" } = {},
) {
  const createdById = await insertTestUser();
  const { blob } = await insertAttachment({ recordType, recordId: 1, name, createdById, blob: { key, contentType } });
  store.objects.set(key, { body, contentType, lastModified: new Date() });
  return blob;
}

const image = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#336699" } });

const jpeg = (width: number, height: number) => image(width, height).jpeg().toBuffer();

/** Stored 400x200 with orientation 6, so it displays as 200x400, and carrying something private */
const rotatedWithExif = () =>
  image(400, 200)
    .jpeg()
    .withMetadata({ orientation: 6, exif: { IFD0: { Copyright: "someone's location" } } })
    .toBuffer();

const written = (suffix: string) => put.mock.calls.map(([call]) => call).find((call) => call.key.endsWith(suffix))!;

const variantsOf = async (blobId: number) =>
  Object.fromEntries(
    (await db.select().from(blobVariants).where(eq(blobVariants.blobId, blobId))).map((v) => [v.name, v]),
  );

const stored = async (blobId: number) => (await db.select().from(blobs).where(eq(blobs.id, blobId)))[0]!;

describe("generateVariants", () => {
  it("makes the definition's variants and records the original's size", async () => {
    const blob = await attached(await jpeg(2000, 1000));

    await generateVariants(blob.id);

    const variants = await variantsOf(blob.id);
    expect(variants["thumb"]).toMatchObject({
      key: "variants/abc123/thumb.webp",
      contentType: "image/webp",
      width: 240,
      height: 240,
    });
    expect(variants["large"]).toMatchObject({ key: "variants/abc123/large.webp", width: 1600, height: 800 });
    expect(put).toHaveBeenCalledTimes(2);
    expect((await stored(blob.id)).metadata).toMatchObject({ width: 2000, height: 1000 });
  });

  it("never enlarges a small image", async () => {
    const blob = await attached(await jpeg(100, 50));

    await generateVariants(blob.id);

    const variants = await variantsOf(blob.id);
    expect(variants["large"]).toMatchObject({ width: 100, height: 50 });
    expect(variants["thumb"]).toMatchObject({ width: 100, height: 50 });
  });

  it("reports a rotated image's displayed size, and strips EXIF from variants", async () => {
    const blob = await attached(await rotatedWithExif());

    await generateVariants(blob.id);

    expect((await stored(blob.id)).metadata).toMatchObject({ width: 200, height: 400 });
    const meta = await sharp(written("large.webp").body).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta).toMatchObject({ width: 200, height: 400 });
  });

  it("strips EXIF from the original in place, baking in its rotation, and notes the new size", async () => {
    const blob = await attached(await rotatedWithExif());

    await generateVariants(blob.id);

    const rewrite = written("uploads/abc123.jpg");
    expect(rewrite.contentType).toBe("image/jpeg");
    const meta = await sharp(rewrite.body).metadata();
    expect(meta).toMatchObject({ format: "jpeg", width: 200, height: 400 });
    expect(meta.exif).toBeUndefined();
    const row = await stored(blob.id);
    expect(row.byteSize).toBe(rewrite.body.byteLength);
    expect(row.metadata).toMatchObject({ width: 200, height: 400, exifStripped: true });
  });

  it("strips EXIF from an AVIF original, keeping it AVIF", async () => {
    const original = await image(400, 200)
      .avif()
      .withExif({ IFD0: { Copyright: "someone's location" } })
      .toBuffer();
    expect((await sharp(original).metadata()).exif).toBeDefined();
    const blob = await attached(original, { key: "uploads/abc123.avif", contentType: "image/avif" });

    await generateVariants(blob.id);

    const rewrite = written("uploads/abc123.avif");
    expect(rewrite.contentType).toBe("image/avif");
    const meta = await sharp(rewrite.body).metadata();
    expect(meta).toMatchObject({ format: "heif", compression: "av1", width: 400, height: 200 });
    expect(meta.exif).toBeUndefined();
    expect(Object.keys(await variantsOf(blob.id)).sort()).toEqual(["large", "thumb"]);
  });

  it("makes a JPEG variant when asked for one, with transparency on white", async () => {
    const original = await sharp({
      create: { width: 2000, height: 1000, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .avif()
      .toBuffer();
    const blob = await attached(original, {
      key: "uploads/banner.avif",
      contentType: "image/avif",
      recordType: "event",
      name: "banner",
    });

    await generateVariants(blob.id);

    expect((await variantsOf(blob.id))["email"]).toMatchObject({
      key: "variants/banner/email.jpg",
      contentType: "image/jpeg",
      width: 1200,
      height: 600,
    });
    const { channels } = await sharp(written("email.jpg").body).stats();
    expect(channels.map((c) => Math.round(c.mean))).toEqual([255, 255, 255]);
  });

  it("leaves an original with no metadata alone, but notes it as done", async () => {
    const blob = await attached(await jpeg(800, 600));

    await generateVariants(blob.id);

    expect(put.mock.calls.map(([call]) => call.key)).not.toContain("uploads/abc123.jpg");
    expect((await stored(blob.id)).metadata).toMatchObject({ exifStripped: true });
  });

  it("is idempotent: a second run downloads and writes nothing", async () => {
    const blob = await attached(await jpeg(800, 600));
    await generateVariants(blob.id);
    vi.clearAllMocks();

    await generateVariants(blob.id);

    expect(get).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
    expect(await db.select().from(blobVariants)).toHaveLength(2);
  });

  it("does nothing for a blob that isn't attached or doesn't exist", async () => {
    const loose = await insertBlob(await insertTestUser());

    await generateVariants(loose.id);
    await generateVariants(999999);

    expect(get).not.toHaveBeenCalled();
    expect(await db.select().from(blobVariants)).toEqual([]);
  });
});
