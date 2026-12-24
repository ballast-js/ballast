import { afterEach, describe, expect, it, vi } from "vitest";
import { s3Store } from "../src/s3.js";

// The real presigner, which store.test.ts stands in for. Signing needs credentials, but no service.
describe("s3Store's presigned upload URL", () => {
  afterEach(() => vi.unstubAllEnvs());

  const file = { key: "uploads/a.txt", contentType: "text/plain", byteSize: 5 };

  it.each([
    ["AWS", undefined],
    ["an endpoint from the SDK's own variable", "http://localhost:8333"],
  ])("asks for no checksum of a file it hasn't seen, on %s", async (_name, endpoint) => {
    vi.stubEnv("AWS_ACCESS_KEY_ID", "key");
    vi.stubEnv("AWS_SECRET_ACCESS_KEY", "secret");
    vi.stubEnv("AWS_ENDPOINT_URL_S3", endpoint);
    const presigned = await s3Store({ bucket: "files", region: "us-east-1" }).presignUpload(file);
    const url = new URL(typeof presigned === "string" ? presigned : presigned.url);
    expect([...url.searchParams.keys()].filter((name) => name.includes("checksum"))).toEqual([]);
  });
});
