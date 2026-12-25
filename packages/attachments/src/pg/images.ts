/** Image variants and metadata removal, run in a background job */
import { eq } from "drizzle-orm";
import type SharpFunction from "sharp";
import type { PgAttachmentTables } from "./drizzle.js";
import { attachmentDefinition, type AttachmentDefinitions } from "../index.js";
import type { PgDb } from "./server.js";
import { variantKey, type FileStore } from "../store.js";

type Sharp = typeof SharpFunction;

/**
 * sharp is a native module, so it's loaded only when something resizes, by a specifier the bundlers can't follow: only
 * the function that runs this job should have to install it.
 */
async function loadSharp(): Promise<Sharp> {
  const name = "sharp";
  const loaded = (await import(/* @vite-ignore */ name)) as { default: Sharp };
  return loaded.default;
}

export type PgImagesConfig = {
  db: PgDb;
  tables: PgAttachmentTables;
  definitions: AttachmentDefinitions;
  store: FileStore;
  /** Where sharp comes from, if not `import("sharp")` */
  load?: () => Promise<Sharp>;
};

export function createPgImageVariants({ db, tables, definitions, store, load = loadSharp }: PgImagesConfig) {
  const { attachments, blobs, blobVariants } = tables;

  /**
   * Prepares an uploaded image (run by generateBlobVariantsJob after a blob is
   * attached, so a page never waits on it): strips EXIF, XMP and IPTC metadata
   * (a phone's GPS location included) from the original, records its dimensions
   * in `blobs.metadata`, and generates its variants (the named resizes in its
   * attachment's definition, see ImageVariantSpec). Until a variant exists,
   * variantUrl falls back to the original.
   *
   * The original is rewritten in place only if it carries metadata, and only
   * for JPEG, PNG, WebP and AVIF (a GIF has no location to strip). That re-encodes it
   * once, at high quality, and bakes in its EXIF rotation, since the tag that
   * said so goes with the rest. The browser uploaded it straight to storage, so
   * it is public and unstripped for the moments before this runs.
   *
   * Idempotent: `metadata.exifStripped` says it's been done, variants that
   * exist are left alone, and nothing is downloaded if there's nothing to do, so
   * a duplicate or retried job is harmless. Variants are WebP unless their spec
   * says JPEG, and sharp drops all metadata from its output unless asked to keep
   * it.
   */
  async function generateVariants(
    blobId: number,
    dbOrTx: PgDb = db,
  ): Promise<void> {
    const [row] = await dbOrTx
      .select({
        blob: blobs,
        recordType: attachments.recordType,
        name: attachments.name,
      })
      .from(blobs)
      .innerJoin(attachments, eq(attachments.blobId, blobs.id))
      .where(eq(blobs.id, blobId));
    // Deleted or detached since the job was queued.
    if (!row) return;

    const specs = Object.entries(
      attachmentDefinition(definitions, row.recordType, row.name)?.variants ?? {},
    );
    const existing = new Set(
      (
        await dbOrTx
          .select({ name: blobVariants.name })
          .from(blobVariants)
          .where(eq(blobVariants.blobId, blobId))
      ).map((v) => v.name),
    );
    const missing = specs.filter(([name]) => !existing.has(name));
    const needsMetadata =
      row.blob.metadata.exifStripped !== true || !("width" in row.blob.metadata);
    if (missing.length === 0 && !needsMetadata) return;

    const sharp = await load();
    let original = await store.get(row.blob.key);

    if (needsMetadata) {
      const before = await sharp(original).metadata();
      const hasMetadata = Boolean(before.exif || before.xmp || before.iptc);
      // sharp calls the AVIF container "heif".
      const format =
        before.format === "heif" && before.compression === "av1"
          ? "avif"
          : before.format;
      if (
        hasMetadata &&
        (format === "jpeg" ||
          format === "png" ||
          format === "webp" ||
          format === "avif")
      ) {
        const pipeline = sharp(original).rotate();
        original = await (
          format === "jpeg"
            ? pipeline.jpeg({ quality: 95 })
            : format === "png"
              ? pipeline.png()
              : format === "webp"
                ? pipeline.webp({ quality: 95 })
                : // Low effort: AVIF's default takes several times as long on a
                  // large photo, and the job has a time limit.
                  pipeline.avif({ quality: 80, effort: 2 })
        ).toBuffer();
        await store.put({
          key: row.blob.key,
          body: original,
          contentType: row.blob.contentType,
        });
      }
      // Measured from what's stored now, whose orientation is already baked in.
      const { width, height } = await sharp(original).metadata();
      await dbOrTx
        .update(blobs)
        .set({
          byteSize: original.byteLength,
          metadata: { ...row.blob.metadata, width, height, exifStripped: true },
        })
        .where(eq(blobs.id, blobId));
    }

    for (const [name, spec] of missing) {
      const resized = sharp(original).rotate().resize({
        width: spec.width,
        height: spec.height,
        fit: spec.fit,
        withoutEnlargement: true,
      });
      const jpeg = spec.format === "jpeg";
      const { data, info } = await (
        jpeg
          ? // JPEG has no transparency, and would otherwise fill it with black.
            resized.flatten({ background: "#ffffff" }).jpeg({ quality: 85 })
          : resized.webp({ quality: 80 })
      ).toBuffer({ resolveWithObject: true });
      const contentType = jpeg ? "image/jpeg" : "image/webp";
      const key = variantKey(row.blob.key, name, jpeg ? "jpg" : "webp");
      await store.put({ key, body: data, contentType });
      await dbOrTx.insert(blobVariants).values({
        blobId,
        name,
        key,
        contentType,
        byteSize: data.byteLength,
        width: info.width,
        height: info.height,
      });
    }
  }

  return { generateVariants };
}
