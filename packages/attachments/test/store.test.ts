import { describe, expect, it, vi } from "vitest";

const getSignedUrl = vi.hoisted(() => vi.fn<(client: unknown, command: { input: unknown }, options: unknown) => Promise<string>>());
vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl }));

import { acceptsAnyContentType, defineAttachments, describeContentTypes } from "../src/index.js";
import { s3Store } from "../src/s3.js";
import { downloadDisposition } from "../src/store.js";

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
