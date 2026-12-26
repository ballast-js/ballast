import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeDirectUploads } from "../src/client-testing.js";
import { directUpload } from "../src/client.js";

const file = new File(["ab"], "a.png", { type: "image/png" });
const other = new File(["cd"], "b.png", { type: "image/png" });

afterEach(() => vi.unstubAllGlobals());

describe("fakeDirectUploads", () => {
  it("lets directUpload succeed, recording each file and its blob id", async () => {
    const uploads = fakeDirectUploads();
    const onProgress = vi.fn();

    await expect(directUpload(file, { onProgress })).resolves.toBe(1);
    await expect(directUpload(other)).resolves.toBe(2);

    expect(uploads.files).toEqual([file, other]);
    expect(uploads.uploaded).toEqual([
      { file, blobId: 1 },
      { file: other, blobId: 2 },
    ]);
    expect(onProgress).toHaveBeenCalledWith(1);
  });

  it("refuses the next upload with the endpoint's message", async () => {
    const uploads = fakeDirectUploads();
    uploads.failNextStart("Too big");
    await expect(directUpload(file)).rejects.toThrow("Too big");
    uploads.failNextStart();
    await expect(directUpload(file)).rejects.toThrow("Couldn't start the upload");
    await directUpload(other);
    expect(uploads.files).toEqual([other]);
  });

  it("fails the next PUT", async () => {
    const uploads = fakeDirectUploads();
    uploads.failNextPut();
    await expect(directUpload(file)).rejects.toThrow("The upload failed");
    expect(uploads.files).toEqual([]);
  });

  it("holds an upload, to report progress and then finish it", async () => {
    const uploads = fakeDirectUploads();
    const held = uploads.holdNext();
    const onProgress = vi.fn();
    const result = directUpload(file, { onProgress });

    await held.progress(0.5);
    expect(onProgress).toHaveBeenLastCalledWith(0.5);
    expect(uploads.files).toEqual([]);

    await held.finish();
    await expect(result).resolves.toBe(1);
    expect(uploads.files).toEqual([file]);
  });

  it("fails a held upload", async () => {
    const held = fakeDirectUploads().holdNext();
    const result = directUpload(file).catch((error: Error) => error.message);
    await held.fail();
    await expect(result).resolves.toBe("The upload failed");
  });

  it("answers its own endpoint, and leaves other requests to fetch", async () => {
    const real = vi.fn(async () => Response.json({ error: "Not the fake" }, { status: 404 }));
    vi.stubGlobal("fetch", real);
    fakeDirectUploads({ endpoint: "/uploads" });

    await expect(directUpload(file, { endpoint: "/uploads" })).resolves.toBe(1);
    await expect(directUpload(file)).rejects.toThrow("Not the fake");
    expect(real).toHaveBeenCalledTimes(1);
  });
});
