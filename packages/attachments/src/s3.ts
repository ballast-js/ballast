/** Files in an S3 bucket whose objects are publicly readable */
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { FileStore } from "./store.js";

export function s3Store({ bucket, region }: { bucket: string; region: string }): FileStore {
  const client = () => new S3Client({ region });
  const prefix = `https://${bucket}.s3.${region}.amazonaws.com/`;

  return {
    url: (key) => `${prefix}${key}`,
    keyFromUrl: (url) => (url.startsWith(prefix) ? url.slice(prefix.length) : null),

    // Signed for the length and type, so S3 itself refuses a bigger or differently typed upload
    async presignUpload({ key, contentType, byteSize, contentDisposition, publicRead }) {
      const headers: Record<string, string> = { "Content-Type": contentType };
      if (contentDisposition) headers["Content-Disposition"] = contentDisposition;
      const url = await getSignedUrl(
        client(),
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
