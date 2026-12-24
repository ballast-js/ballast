/**
 * `s3Store` against a real service that isn't AWS. Runs when `S3_TEST_ENDPOINT` names one, as CI does with SeaweedFS:
 *
 * ```sh
 * docker run --rm -p 127.0.0.1:8333:8333 -e AWS_ACCESS_KEY_ID=ballast -e AWS_SECRET_ACCESS_KEY=ballast-secret \
 *   chrislusf/seaweedfs:4.59 mini -dir=/data
 * S3_TEST_ENDPOINT=http://127.0.0.1:8333 AWS_ACCESS_KEY_ID=ballast AWS_SECRET_ACCESS_KEY=ballast-secret yarn test
 * ```
 */
import { CreateBucketCommand, PutBucketPolicyCommand, S3Client } from "@aws-sdk/client-s3";
import { beforeAll, describe, expect, it } from "vitest";
import { s3Store } from "../src/s3.js";

const endpoint = process.env["S3_TEST_ENDPOINT"];

describe.skipIf(!endpoint)("s3Store against an S3-compatible service", () => {
  const bucket = `ballast-test-${Date.now()}`;
  const region = "us-east-1";
  const store = s3Store({
    bucket,
    region,
    endpoint: endpoint!,
    forcePathStyle: true,
    publicBaseUrl: `${endpoint}/${bucket}`,
  });

  beforeAll(async () => {
    const client = new S3Client({ region, endpoint: endpoint!, forcePathStyle: true });
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
    const publicRead = { Effect: "Allow", Principal: "*", Action: "s3:GetObject", Resource: `arn:aws:s3:::${bucket}/*` };
    await client.send(
      new PutBucketPolicyCommand({ Bucket: bucket, Policy: JSON.stringify({ Version: "2012-10-17", Statement: [publicRead] }) }),
    );
  });

  it("puts, describes, reads, lists and deletes", async () => {
    const key = "uploads/a.txt";
    await store.put({ key, body: Buffer.from("hello"), contentType: "text/plain" });
    expect(await store.head(key)).toEqual({ contentType: "text/plain", size: 5 });
    expect((await store.get(key)).toString()).toBe("hello");
    // Without credentials, as a browser asks for it
    expect(await (await fetch(store.url(key))).text()).toBe("hello");
    expect(await store.list("uploads/")).toEqual([{ key, lastModified: expect.any(Date) }]);
    await store.delete(key);
    expect(await store.head(key)).toBeNull();
    expect(await store.list("uploads/")).toEqual([]);
  });

  it("takes a presigned upload of what was signed, and nothing bigger", async () => {
    const key = "uploads/b.txt";
    const presigned = await store.presignUpload({
      key,
      contentType: "text/plain",
      byteSize: 5,
      contentDisposition: 'attachment; filename="b.txt"',
    });
    if (typeof presigned === "string") throw new Error("expected headers");
    const put = (body: string) => fetch(presigned.url, { method: "PUT", headers: presigned.headers, body });

    expect((await put("far too long")).ok).toBe(false);
    expect((await put("hello")).ok).toBe(true);
    expect((await store.get(key)).toString()).toBe("hello");
  });
});
