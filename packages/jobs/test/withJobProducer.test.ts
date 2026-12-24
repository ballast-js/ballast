import { describe, expect, it, vi } from "vitest";

import { createJobQueue, type JobProducer } from "../src/index.js";
import { withJobProducer } from "../src/testing.js";

describe("withJobProducer", () => {
  const job = createJobQueue({ context: () => ({}) }).defineJob({ name: "greet", handler: async () => {} });

  it("takes what's performed while it runs, and no longer once it has", async () => {
    const perform = vi.fn<JobProducer["perform"]>(async () => {});
    await expect(withJobProducer({ perform }, () => job.perform({}).then(() => "done"))).resolves.toBe("done");
    await job.perform({});
    expect(perform).toHaveBeenCalledTimes(1);
  });

  it("puts back the producer there was, even when what it runs fails", async () => {
    const outer = vi.fn<JobProducer["perform"]>(async () => {});
    const inner = vi.fn<JobProducer["perform"]>(async () => {});
    await withJobProducer({ perform: outer }, async () => {
      await expect(withJobProducer({ perform: inner }, () => Promise.reject(new Error("no")))).rejects.toThrow("no");
      await job.perform({});
    });
    expect(outer).toHaveBeenCalledTimes(1);
    expect(inner).not.toHaveBeenCalled();
  });
});
