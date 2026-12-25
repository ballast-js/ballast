import type { S3Client } from "@aws-sdk/client-s3";
import { describe, expect, it, vi } from "vitest";

const getSignedUrl = vi.hoisted(() => vi.fn<(client: unknown, command: { input: unknown }, options: unknown) => Promise<string>>());
vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl }));

import { acceptsAnyContentType, defineAttachments, describeContentTypes } from "../src/index.js";
import { s3Store } from "../src/s3.js";
import { downloadDisposition, newUploadKey, variantKey } from "../src/store.js";

describe("downloadDisposition", () => {
  it("names the file twice, so old clients and the rest both get it", () => {
    expect(downloadDisposition("Rules of Play.pdf")).toBe(
      `attachment; filename="Rules of Play.pdf"; filename*=UTF-8''Rules%20of%20Play.pdf`,
    );
    expect(downloadDisposition(`Café "Nuit" (v2).pdf`)).toBe(
      `attachment; filename="Caf_ _Nuit_ (v2).pdf"; filename*=UTF-8''Caf%C3%A9%20%22Nuit%22%20%28v2%29.pdf`,
    );
  });
});

describe("variantKey", () => {
  it("names an upload's variants by its id", () => {
    const key = newUploadKey("Photo.JPG");
    const id = key.slice("uploads/".length, -".jpg".length);
    expect(variantKey(key, "thumb")).toBe(`variants/${id}/thumb.webp`);
    expect(variantKey("uploads/abc123.png", "email", "jpg")).toBe("variants/abc123/email.jpg");
  });

  it("keeps all of any other key, so files with the same name don't share variants", () => {
    expect(variantKey("old/2011/photo.jpg", "large")).toBe("variants/old/2011/photo.jpg/large.webp");
    expect(variantKey("old/2012/photo.jpg", "large")).not.toBe(variantKey("old/2011/photo.jpg", "large"));
    expect(variantKey("old/2011/photo.png", "large")).not.toBe(variantKey("old/2011/photo.jpg", "large"));
    expect(variantKey("uploads/a/photo.jpg", "large")).toBe("variants/uploads/a/photo.jpg/large.webp");
  });
});

describe("any content type", () => {
  const definitions = defineAttachments({
    project: { files: { many: true, max: 5, contentTypes: "any", maxBytes: 1 } },
    ad: { photo: { many: false, contentTypes: ["image/png"], maxBytes: 1 } },
  });

  it("is noticed, and described", () => {
    expect(acceptsAnyContentType(definitions)).toBe(true);
    expect(acceptsAnyContentType({ ad: definitions.ad })).toBe(false);
    expect(describeContentTypes("any")).toBe("any type");
  });
});

describe("s3Store.presignUpload", () => {
  const store = s3Store({ bucket: "files", region: "us-east-1" });
  const file = { key: "uploads/a.pdf", contentType: "application/pdf", byteSize: 10 };

  it("signs the type and length, and returns the headers to send", async () => {
    getSignedUrl.mockResolvedValue("https://signed.example/put");
    const result = await store.presignUpload(file);

    expect(result).toEqual({ url: "https://signed.example/put", headers: { "Content-Type": "application/pdf" } });
    const [, command, options] = getSignedUrl.mock.calls.at(-1)!;
    expect(command.input).toMatchObject({ Bucket: "files", Key: "uploads/a.pdf", ContentType: "application/pdf", ContentLength: 10 });
    expect(command.input).toHaveProperty("ACL", undefined);
    expect(options).toMatchObject({ signableHeaders: new Set(["content-type"]) });
  });

  it("signs a download's name, and asks for a public file only when told to", async () => {
    getSignedUrl.mockResolvedValue("https://signed.example/put");
    const contentDisposition = downloadDisposition("Rules.pdf");
    const result = await store.presignUpload({ ...file, contentDisposition, publicRead: true });

    expect(result).toMatchObject({ headers: { "Content-Type": "application/pdf", "Content-Disposition": contentDisposition } });
    const [, command, options] = getSignedUrl.mock.calls.at(-1)!;
    expect(command.input).toMatchObject({ ContentDisposition: contentDisposition, ACL: "public-read" });
    expect(options).toMatchObject({ signableHeaders: new Set(["content-type", "content-disposition"]) });
  });
});

describe("s3Store URLs", () => {
  it("are the bucket's own on AWS", () => {
    const store = s3Store({ bucket: "files", region: "us-east-1" });
    expect(store.url("uploads/a.pdf")).toBe("https://files.s3.us-east-1.amazonaws.com/uploads/a.pdf");
    expect(store.keyFromUrl("https://files.s3.us-east-1.amazonaws.com/uploads/a.pdf")).toBe("uploads/a.pdf");
  });

  it.each(["https://cdn.example.com/media", "https://cdn.example.com/media/"])(
    "are under the public base URL %s when there is one",
    (publicBaseUrl) => {
      const store = s3Store({ bucket: "files", region: "us-east-1", publicBaseUrl });
      expect(store.url("uploads/a.pdf")).toBe("https://cdn.example.com/media/uploads/a.pdf");
      expect(store.keyFromUrl("https://cdn.example.com/media/uploads/a.pdf")).toBe("uploads/a.pdf");
      expect(store.keyFromUrl("https://files.s3.us-east-1.amazonaws.com/uploads/a.pdf")).toBeNull();
      expect(store.keyFromUrl("https://cdn.example.com/mediauploads/a.pdf")).toBeNull();
    },
  );

  it("need a public base URL with an endpoint", () => {
    const options = { bucket: "files", region: "auto", endpoint: "https://s3.example.com" };
    expect(() => s3Store(options as Parameters<typeof s3Store>[0])).toThrow("publicBaseUrl");
  });
});

describe("s3Store on another service", () => {
  const options = {
    bucket: "files",
    region: "auto",
    endpoint: "https://s3.example.com",
    publicBaseUrl: "https://files.example.com",
  };
  const file = { key: "uploads/a.pdf", contentType: "application/pdf", byteSize: 10 };

  it.each([
    [true, "s3.example.com", "/files"],
    [false, "files.s3.example.com", ""],
  ])("presigns uploads to its endpoint, with path style %s", async (forcePathStyle, hostname, path) => {
    getSignedUrl.mockResolvedValue("https://signed.example/put");
    await s3Store({ ...options, forcePathStyle }).presignUpload(file);

    const [client] = getSignedUrl.mock.calls.at(-1)! as unknown as [S3Client];
    const { url } = client.config.endpointProvider({
      Bucket: "files",
      Region: "auto",
      Endpoint: "https://s3.example.com",
      ForcePathStyle: forcePathStyle,
    });
    expect(url.hostname).toBe(hostname);
    expect(url.pathname.replace(/\/$/, "")).toBe(path);
    expect(await client.config.forcePathStyle).toBe(forcePathStyle);
    expect((await client.config.endpoint!()).hostname).toBe("s3.example.com");
  });

  it("refuses a publicRead upload when it has no ACLs, and takes any other", async () => {
    getSignedUrl.mockResolvedValue("https://signed.example/put");
    const store = s3Store({ ...options, acls: false });
    await expect(store.presignUpload({ ...file, publicRead: true })).rejects.toThrow("no ACLs");
    await expect(store.presignUpload(file)).resolves.toMatchObject({ url: "https://signed.example/put" });
  });
});
