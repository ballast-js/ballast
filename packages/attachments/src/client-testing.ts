/** Fakes what `directUpload()` talks to, for component tests with Vitest */
import { vi } from "vitest";

export type FakeUpload = { file: File; blobId: number };

/** An upload that waits to be told how it goes. Each call waits for the file to start sending. */
export type HeldUpload = {
  /** Reports that this fraction of the file, from 0 to 1, has been sent */
  progress(fraction: number): Promise<void>;
  finish(): Promise<void>;
  /** Fails the PUT */
  fail(): Promise<void>;
};

export type FakeDirectUploads = {
  /** The files that have been uploaded, in the order they finished */
  readonly files: File[];
  /** The same, with the blob id `directUpload()` resolved to for each */
  readonly uploaded: readonly FakeUpload[];
  /** Makes the endpoint refuse the next upload, with `error` as its message */
  failNextStart(error?: string): void;
  /** Makes the next file fail to send, after the endpoint has accepted it */
  failNextPut(): void;
  /** Keeps the next file sending until you finish or fail it */
  holdNext(): HeldUpload;
};

type Outcome = "finish" | "fail";
type Sending = { report(fraction: number): void; end(outcome: Outcome): void };

/**
 * Stubs `fetch` and `XMLHttpRequest` so that `directUpload()` itself runs, without a server or a bucket. Every upload
 * succeeds, with blob ids counting from 1, unless you say otherwise. It doesn't check a file against your attachment
 * definitions, as your endpoint would.
 *
 * Make one for each test, and undo the stubs afterwards with `vi.unstubAllGlobals()` or Vitest's `unstubGlobals`
 * option. Other requests go to the real `fetch`, but every `XMLHttpRequest` is the fake's.
 *
 * ```ts
 * const uploads = fakeDirectUploads();
 * await user.upload(input, file);
 * expect(uploads.files).toEqual([file]);
 * ```
 */
export function fakeDirectUploads({
  endpoint = "/api/direct-uploads",
}: {
  /** What you give `directUpload()` as its `endpoint`, if anything */
  endpoint?: string;
} = {}): FakeDirectUploads {
  const uploaded: FakeUpload[] = [];
  /** Accepted by the endpoint and not yet sent */
  const accepted = new Map<string, { blobId: number; onSend: (file: File, sending: Sending) => void }>();
  let lastBlobId = 0;
  let startFailure: { error: string | undefined } | undefined;
  let nextSend: ((file: File, sending: Sending) => void) | undefined;

  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) !== endpoint || init?.method !== "POST") return realFetch(input, init);
    if (startFailure) {
      const { error } = startFailure;
      startFailure = undefined;
      return Response.json({ error }, { status: 400 });
    }
    const blobId = ++lastBlobId;
    const uploadUrl = `https://uploads.test/${blobId}`;
    accepted.set(uploadUrl, { blobId, onSend: nextSend ?? ((_file, sending) => sending.end("finish")) });
    nextSend = undefined;
    return Response.json({ blobId, uploadUrl });
  });

  vi.stubGlobal(
    "XMLHttpRequest",
    class {
      status = 0;
      upload: { onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
      onload?: () => void;
      onerror?: () => void;
      #url = "";

      open(_method: string, url: string) {
        this.#url = url;
      }

      setRequestHeader() {}

      send(file: File) {
        const upload = accepted.get(this.#url);
        accepted.delete(this.#url);
        const report = (fraction: number) =>
          this.upload.onprogress?.({ lengthComputable: true, loaded: fraction, total: 1 });
        // A real request never answers before send() has returned
        queueMicrotask(() => {
          if (!upload) return this.onerror?.();
          upload.onSend(file, {
            report,
            end: (outcome) => {
              if (outcome === "finish") {
                report(1);
                uploaded.push({ file, blobId: upload.blobId });
              }
              this.status = outcome === "finish" ? 200 : 500;
              this.onload?.();
            },
          });
        });
      }
    },
  );

  return {
    uploaded,
    get files() {
      return uploaded.map(({ file }) => file);
    },
    failNextStart(error) {
      startFailure = { error };
    },
    failNextPut() {
      nextSend = (_file, sending) => sending.end("fail");
    },
    holdNext() {
      let started!: (sending: Sending) => void;
      const sending = new Promise<Sending>((resolve) => (started = resolve));
      nextSend = (_file, request) => started(request);
      return {
        progress: async (fraction) => (await sending).report(fraction),
        finish: async () => (await sending).end("finish"),
        fail: async () => (await sending).end("fail"),
      };
    },
  };
}
