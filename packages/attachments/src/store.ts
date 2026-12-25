import { randomUUID } from "node:crypto";

export type StoredObjectInfo = { contentType: string; size: number };

export type PresignRequest = {
  key: string;
  contentType: string;
  byteSize: number;
  /** The `Content-Disposition` the file is served with, such as one that downloads it under its real name */
  contentDisposition?: string;
  /** Whether anyone can read the file, for a bucket whose files aren't public by default */
  publicRead?: boolean;
};

export type PresignedUpload = { url: string; headers: Record<string, string> };

/** Where the files' bytes live. `s3Store` from `./s3` is the real one, `memoryStore` from `./testing` the fake. */
export type FileStore = {
  /** The public URL of an object */
  url(key: string): string;
  /** The key of one of this store's own URLs; null for any other URL */
  keyFromUrl(url: string): string | null;
  /**
   * A URL to PUT exactly `byteSize` bytes of `contentType` to. A bare string is a URL that needs nothing but the
   * `Content-Type` header; otherwise the headers are what the browser has to send, exactly as given, because they're
   * part of what was signed.
   */
  presignUpload(file: PresignRequest): Promise<string | PresignedUpload>;
  /** Null if there's nothing there */
  head(key: string): Promise<StoredObjectInfo | null>;
  get(key: string): Promise<Buffer>;
  put(object: { key: string; body: Buffer; contentType: string }): Promise<void>;
  /** Best effort: the database no longer refers to the file, so a failure is logged, not thrown */
  delete(key: string): Promise<void>;
  /** Every object under `prefix`. For housekeeping, not for a request. */
  list(prefix: string): Promise<{ key: string; lastModified: Date }[]>;
};

/** A fresh key for an upload, keeping the filename's extension */
export function newUploadKey(filename: string): string {
  const extension = filename.match(/\.([a-zA-Z0-9]+)$/)?.[1]?.toLowerCase() ?? "bin";
  return `uploads/${randomUUID()}.${extension}`;
}

/**
 * `uploads/<id>.jpg` -> `variants/<id>/<name>.webp`. A key the app chose (for a file the server stored itself) may
 * share its filename with another, so all of it is kept: `a/b.jpg` -> `variants/a/b.jpg/<name>.webp`.
 */
export function variantKey(blobKey: string, name: string, extension = "webp"): string {
  // newUploadKey's ids are unique by themselves
  const upload = /^uploads\/([^/]+?)(?:\.[^./]*)?$/.exec(blobKey);
  return `variants/${upload ? upload[1] : blobKey}/${name}.${extension}`;
}

/**
 * A `Content-Disposition` that makes browsers download the file under its real name. Header values can only hold
 * Latin-1, so the name is given twice: plain ASCII for old clients, and percent-encoded UTF-8 (RFC 5987) for the rest.
 */
export function downloadDisposition(filename: string): string {
  const asciiFallback = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}
