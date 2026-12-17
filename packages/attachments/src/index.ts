/** What each kind of record can have attached to it. Safe to import in the browser. */

export const IMAGE_CONTENT_TYPES: readonly string[] = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
];

/**
 * A resized copy of an image, generated in the background after it's attached. `cover` fills width x height, cropping;
 * `inside` fits within them (height optional) keeping the aspect ratio. Never enlarges.
 */
export type ImageVariantSpec = {
  width: number;
  height?: number;
  fit: "cover" | "inside";
  /** WebP unless said otherwise. JPEG is for email, where WebP and AVIF may not show. */
  format?: "jpeg";
};

/** A `many` attachment keeps up to `max` files in order; a single one is replaced by the next upload. */
export type AttachmentDefinition = {
  /** The content types it accepts, or `"any"` for files of every type, such as downloads */
  contentTypes: readonly string[] | "any";
  maxBytes: number;
  /** Named variants of each file, e.g. `thumb`. */
  variants?: Record<string, ImageVariantSpec>;
} & ({ many: true; max: number } | { many: false });

/** By record type, then attachment name */
export type AttachmentDefinitions = Record<string, Record<string, AttachmentDefinition>>;

/** Declares what an app's records accept, keeping the literal type */
export function defineAttachments<const T extends AttachmentDefinitions>(definitions: T): T {
  return definitions;
}

export function attachmentDefinition(
  definitions: AttachmentDefinitions,
  recordType: string,
  name: string,
): AttachmentDefinition | null {
  return definitions[recordType]?.[name] ?? null;
}

const everyDefinition = (definitions: AttachmentDefinitions) =>
  Object.values(definitions).flatMap((names) => Object.values(names));

/** The largest file any attachment accepts; a direct upload can't be bigger. */
export function maxUploadBytes(definitions: AttachmentDefinitions): number {
  return Math.max(0, ...everyDefinition(definitions).map((d) => d.maxBytes));
}

/** Every content type some attachment names. Files of any type are accepted if `acceptsAnyContentType`. */
export function uploadContentTypes(definitions: AttachmentDefinitions): string[] {
  return [
    ...new Set(everyDefinition(definitions).flatMap((d) => (d.contentTypes === "any" ? [] : d.contentTypes))),
  ];
}

/** Whether some attachment takes files of every type */
export function acceptsAnyContentType(definitions: AttachmentDefinitions): boolean {
  return everyDefinition(definitions).some((d) => d.contentTypes === "any");
}

/** Whether a definition's content types include this one */
export function acceptsContentType(contentTypes: readonly string[] | "any", contentType: string): boolean {
  return contentTypes === "any" || contentTypes.includes(contentType);
}

/** "JPEG, PNG, WEBP, GIF" for an error message. */
export function describeContentTypes(contentTypes: readonly string[] | "any"): string {
  if (contentTypes === "any") return "any type";
  return contentTypes.map((type) => type.replace(/^image\//, "").toUpperCase()).join(", ");
}

/** "5 MB" for an error message. */
export function describeBytes(bytes: number): string {
  return `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`;
}

/** The URL of a variant if it has been generated yet, else the original, so a page never waits on a resize. */
export function variantUrl(file: { url: string; variants?: Record<string, string> }, name: string): string {
  return file.variants?.[name] ?? file.url;
}
