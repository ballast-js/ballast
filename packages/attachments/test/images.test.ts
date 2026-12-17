import sharp from "sharp";
import { afterAll, beforeEach, expect, it } from "vitest";
import { createImageVariants } from "../src/images.js";
import { defineAttachments } from "../src/index.js";
import { memoryStore } from "../src/testing.js";
import { db, emptyDb, insertAttachment, insertTestUser, pool } from "./db.js";
import * as tables from "./schema.js";

const definitions = defineAttachments({
  ad: {
    photos: {
      many: true,
      max: 4,
      contentTypes: ["image/jpeg"],
      maxBytes: 1024 * 1024,
      variants: { thumb: { width: 10, height: 10, fit: "cover" }, email: { width: 20, fit: "inside", format: "jpeg" } },
    },
  },
});
const store = memoryStore();
const { generateVariants } = createImageVariants({ db, tables, definitions, store });

beforeEach(emptyDb);
afterAll(() => pool.end());

it("strips metadata from the original, records its size and makes the variants, once", async () => {
  const createdById = await insertTestUser();
  const { blob } = await insertAttachment({ recordType: "ad", recordId: 1, name: "photos", createdById });
  const original = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#f00" } })
    .withExif({ IFD0: { Copyright: "me" } })
    .jpeg()
    .toBuffer();
  await store.put({ key: blob.key, body: original, contentType: "image/jpeg" });

  await generateVariants(blob.id);
  await generateVariants(blob.id);

  expect((await sharp(await store.get(blob.key)).metadata()).exif).toBeUndefined();
  const [stored] = await db.select().from(tables.blobs);
  expect(stored?.metadata).toMatchObject({ width: 40, height: 30, exifStripped: true });
  const variants = await db.select().from(tables.blobVariants).orderBy(tables.blobVariants.name);
  expect(variants.map((v) => [v.name, v.contentType, v.width, v.height])).toEqual([
    ["email", "image/jpeg", 20, 15],
    ["thumb", "image/webp", 10, 10],
  ]);
  expect(store.objects.size).toBe(3);
});
