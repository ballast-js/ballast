import { afterEach, describe, expect, it, vi } from "vitest";
import { directUpload } from "../src/client.js";

/** Answers the PUT with `status`, reporting half the file sent on the way */
function fakeXhr(status: number, sentHeaders: Record<string, string> = {}) {
  return class {
    status = 0;
    upload: { onprogress?: (event: unknown) => void } = {};
    onload?: () => void;
    open() {}
    setRequestHeader(name: string, value: string) {
      sentHeaders[name] = value;
    }
    send() {
      this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 });
      this.status = status;
      this.onload?.();
    }
  };
}

const file = new File(["ab"], "a.png", { type: "image/png" });
const started = () => vi.stubGlobal("fetch", async () => Response.json({ blobId: 7, uploadUrl: "https://signed" }));

afterEach(() => vi.unstubAllGlobals());

describe("directUpload", () => {
  it("returns the blob id once the file is sent, reporting progress", async () => {
    started();
    vi.stubGlobal("XMLHttpRequest", fakeXhr(200));
    const onProgress = vi.fn();
    await expect(directUpload(file, { onProgress })).resolves.toBe(7);
    expect(onProgress).toHaveBeenCalledWith(0.5);
  });

  it("fails with a message fit to show", async () => {
    started();
    vi.stubGlobal("XMLHttpRequest", fakeXhr(403));
    await expect(directUpload(file)).rejects.toThrow("The upload failed");

    vi.stubGlobal("fetch", async () => Response.json({ error: "Too big" }, { status: 400 }));
    await expect(directUpload(file)).rejects.toThrow("Too big");
  });

  it("sends the headers the upload was signed with", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        blobId: 7,
        uploadUrl: "https://signed",
        headers: { "Content-Type": "application/pdf", "Content-Disposition": "attachment" },
      }),
    );
    const sent: Record<string, string> = {};
    vi.stubGlobal("XMLHttpRequest", fakeXhr(200, sent));

    await directUpload(file);
    expect(sent).toEqual({ "Content-Type": "application/pdf", "Content-Disposition": "attachment" });
  });
});
