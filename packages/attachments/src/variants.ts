/** Image variants and metadata removal, run in a background job */
import type SharpFunction from "sharp";
import { attachmentDefinition, type AttachmentDefinitions } from "./index.js";
import type { AttachmentQueries } from "./queries.js";
import { variantKey, type FileStore } from "./store.js";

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

export type ImagesConfigFor<TDb> = {
  db: TDb;
  definitions: AttachmentDefinitions;
  store: FileStore;
  /** Where sharp comes from, if not `import("sharp")` */
  load?: () => Promise<Sharp>;
};

export function createImageVariantsFrom<TDb, TReadDb>(
  queries: AttachmentQueries<TDb, TReadDb>,
  { db, definitions, store, load = loadSharp }: ImagesConfigFor<TDb>,
) {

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
    dbOrTx: TDb = db,
  ): Promise<void> {
    const row = await queries.findAttachedBlob(blobId, dbOrTx);
    // Deleted or detached since the job was queued.
    if (!row) return;

    const specs = Object.entries(
      attachmentDefinition(definitions, row.recordType, row.name)?.variants ?? {},
    );
    const existing = new Set(await queries.variantNames(blobId, dbOrTx));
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
      await queries.updateBlob(
        blobId,
        { byteSize: original.byteLength, metadata: { ...row.blob.metadata, width, height, exifStripped: true } },
        dbOrTx,
      );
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
      await queries.insertVariant({
        blobId,
        name,
        key,
        contentType,
        byteSize: data.byteLength,
        width: info.width,
        height: info.height,
      }, dbOrTx);
    }
  }

  return { generateVariants };
}
