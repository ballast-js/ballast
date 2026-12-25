import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createPgWorkClaims } from "../src/pg/claims.js";
import { createJobQueue, testProducer } from "../src/index.js";
import { describeWorkTrackerContract, runJobInline } from "../src/testing.js";
import { db, emptyDb, pool } from "./db.js";
import { workClaims } from "./schema.js";

const { claimsTracker } = createPgWorkClaims({ db, table: workClaims });

beforeEach(emptyDb);
afterAll(() => pool.end());

let items: number[] = [];
describeWorkTrackerContract("claimsTracker", {
  exclusive: true,
  now: new Date("2026-06-13T12:00:00Z"),
  seed: async (count) => {
    items = Array.from({ length: count }, (_, i) => i + 1);
  },
  tracker: () => claimsTracker({ scope: "contract", items, keyOf: (item) => `unit:${item}`, leaseMs: 30 * 60 * 1000 }),
  idOf: String,
  finish: async () => {},
});

describe("runJobInline", () => {
  it("has perform run the handler, and waits for it", async () => {
    const queue = createJobQueue({ producer: testProducer, context: () => ({ greeting: "unused" }) });
    const seen: string[] = [];
    const job = queue.defineJob<string>({
      name: "greet",
      handler: async (name, { greeting }) => {
        await Promise.resolve();
        seen.push(`${greeting} ${name}`);
      },
    });

    runJobInline(job, () => ({ greeting: "hello" }));
    await job.perform("you");

    expect(seen).toEqual(["hello you"]);
  });
});
