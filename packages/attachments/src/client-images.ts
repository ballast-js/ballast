import { describeBytes, describeContentTypes } from "./index.js";

/** HEIC and HEIF, which we take only to convert: most browsers can't show them. */
const HEIC_CONTENT_TYPES = [
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
];
const HEIC_EXTENSIONS = [".heic", ".heif"];

/** Keeps the canvas within what iOS Safari allows (about 16.7 megapixels). */
const MAX_CONVERTED_SIDE = 4096;

/**
 * The `accept` of a file input that takes images of these types. Extensions
 * are listed too, since not every system knows the HEIC types.
 */
export function imageAccept(contentTypes: readonly string[]): string {
  return [...contentTypes, ...HEIC_CONTENT_TYPES, ...HEIC_EXTENSIONS].join(",");
}

function isHeicFile(file: File): boolean {
  // Some browsers give a HEIC file no type at all, so go by its name too.
  const name = file.name.toLowerCase();
  return (
    HEIC_CONTENT_TYPES.includes(file.type) ||
    (file.type === "" && HEIC_EXTENSIONS.some((ext) => name.endsWith(ext)))
  );
}

/**
 * Re-encodes a HEIC image as a JPEG no bigger than `maxBytes`, shrinking it if
 * need be. Drawing it to a canvas leaves its metadata (location included)
 * behind. The decoder is large, so it's loaded only when there's a HEIC file.
 */
async function convertHeic(file: File, maxBytes: number): Promise<File> {
  const { heicTo } = await import("heic-to");
  const bitmap = await heicTo({ blob: file, type: "bitmap" });
  try {
    const canvas = document.createElement("canvas");
    let scale = Math.min(
      1,
      MAX_CONVERTED_SIDE / Math.max(bitmap.width, bitmap.height),
    );
    for (let attempt = 0; attempt < 6; attempt++, scale *= 0.75) {
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const context = canvas.getContext("2d");
      if (!context) break;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const jpeg = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9),
      );
      if (!jpeg) break;
      if (jpeg.size <= maxBytes) {
        const name = `${file.name.replace(/\.[^.]*$/, "")}.jpg`;
        return new File([jpeg], name, { type: "image/jpeg" });
      }
    }
    throw new Error("Couldn't make a small enough JPEG");
  } finally {
    bitmap.close();
  }
}

/**
 * Gets a chosen file ready for directUpload: converts HEIC to JPEG, then
 * checks it against the attachment's limits (the server checks again). Throws
 * an Error with a message fit to show the member; `noun` is what that message
 * calls the files, e.g. "Photos".
 */
export async function prepareImageUpload(
  file: File,
  {
    contentTypes,
    maxBytes,
  }: { contentTypes: readonly string[]; maxBytes: number },
  noun: string,
): Promise<File> {
  let prepared = file;
  if (isHeicFile(file)) {
    try {
      prepared = await convertHeic(file, maxBytes);
    } catch (err) {
      console.error("Failed to convert a HEIC image:", err);
      throw new Error(
        "Couldn't convert that HEIC image. Try saving it as a JPEG first.",
        { cause: err },
      );
    }
  }
  if (!contentTypes.includes(prepared.type)) {
    throw new Error(
      `${noun} must be ${describeContentTypes(contentTypes)}, HEIC`,
    );
  }
  if (prepared.size > maxBytes) {
    throw new Error(`${noun} can be at most ${describeBytes(maxBytes)}`);
  }
  return prepared;
}
