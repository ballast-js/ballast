/** Files in a publicly readable bucket, on S3 or a service that speaks its API */
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { FileStore } from "./store.js";

export type S3StoreOptions = {
  bucket: string;
  /** The bucket's region. Services without regions have a value they expect, such as `auto` for R2. */
  region: string;
  /** Whether the service has ACLs. Without them, an upload can't ask to be `publicRead`. R2 has none. */
  acls?: boolean;
} & (
  | {
      endpoint?: never;
      forcePathStyle?: never;
      /** Where files are served from, such as a CDN in front of the bucket. By default, the bucket itself. */
      publicBaseUrl?: string;
    }
  | {
      /** The API's URL, for a service that isn't AWS */
      endpoint: string;
      /** Puts the bucket in the path rather than the host name, which a self-hosted service usually needs */
      forcePathStyle?: boolean;
      /** Where files are served from. Required, as a service's API URL often isn't where its files are public. */
      publicBaseUrl: string;
    }
);

export function s3Store({ bucket, region, endpoint, forcePathStyle, publicBaseUrl, acls = true }: S3StoreOptions): FileStore {
  // Checked here too, as these often come from settings that aren't typed
  if (endpoint && !publicBaseUrl) throw new Error("s3Store needs a publicBaseUrl when it has an endpoint");

  const client = (config?: S3ClientConfig) =>
    new S3Client({
      region,
      ...(endpoint
        ? {
            endpoint,
            forcePathStyle,
            // The SDK's default checksums aren't something every service takes
            requestChecksumCalculation: "WHEN_REQUIRED" as const,
            responseChecksumValidation: "WHEN_REQUIRED" as const,
          }
        : {}),
      ...config,
    });
  const prefix = `${(publicBaseUrl ?? `https://${bucket}.s3.${region}.amazonaws.com`).replace(/\/+$/, "")}/`;

  return {
    url: (key) => `${prefix}${key}`,
    keyFromUrl: (url) => (url.startsWith(prefix) ? url.slice(prefix.length) : null),

    // Signed for the length and type, so S3 itself refuses a bigger or differently typed upload
    async presignUpload({ key, contentType, byteSize, contentDisposition, publicRead }) {
      // Refused rather than ignored, which could leave a file that nobody can download
      if (publicRead && !acls) throw new Error(`Can't make ${key} publicRead: this store has no ACLs`);
      const headers: Record<string, string> = { "Content-Type": contentType };
      if (contentDisposition) headers["Content-Disposition"] = contentDisposition;
      const url = await getSignedUrl(
        // The file isn't known yet, so the SDK's default checksum would be of an empty body, which a service that checks
        // it refuses. Said here for every endpoint, since the SDK also takes one from AWS_ENDPOINT_URL_S3.
        client({ requestChecksumCalculation: "WHEN_REQUIRED" }),
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          ContentType: contentType,
          ContentLength: byteSize,
          ContentDisposition: contentDisposition,
          // Goes into the URL's query, so the browser doesn't have to send it
          ACL: publicRead ? "public-read" : undefined,
        }),
        {
          expiresIn: 300,
          // A header that isn't signed is one the browser could change
          signableHeaders: new Set(["content-type", ...(contentDisposition ? ["content-disposition"] : [])]),
        },
      );
      return { url, headers };
    },

    async head(key) {
      try {
        const head = await client().send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return { contentType: head.ContentType ?? "", size: head.ContentLength ?? 0 };
      } catch (error) {
        if (error instanceof Error && error.name === "NotFound") return null;
        throw error;
      }
    },

    async get(key) {
      const response = await client().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!response.Body) throw new Error(`${key} has no body`);
      return Buffer.from(await response.Body.transformToByteArray());
    },

    async put({ key, body, contentType }) {
      await client().send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }));
    },

    async delete(key) {
      try {
        await client().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
      } catch (error) {
        console.error(`Failed to delete ${key} from S3:`, error);
      }
    },

    async list(listPrefix) {
      const found: { key: string; lastModified: Date }[] = [];
      let token: string | undefined;
      do {
        const page = await client().send(
          new ListObjectsV2Command({ Bucket: bucket, Prefix: listPrefix, ContinuationToken: token }),
        );
        for (const object of page.Contents ?? []) {
          if (object.Key && object.LastModified) found.push({ key: object.Key, lastModified: object.LastModified });
        }
        token = page.NextContinuationToken;
      } while (token);
      return found;
    },
  };
}
