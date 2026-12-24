/** Against a real Postgres, which `globalSetup` creates the database on */
import { Client } from "pg";
import { PgBoss } from "pg-boss";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { createJobQueue, type JobWorker } from "../src/index.js";
import { createPostgresWorker, installPostgresQueue, postgresProducer } from "../src/postgres.js";
import { databaseUrl } from "./databaseUrl.js";

const connectionString = databaseUrl().toString();

async function query(text: string) {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    return (await client.query(text)).rows;
  } finally {
    await client.end();
  }
}

let worker: JobWorker | undefined;

beforeAll(() => installPostgresQueue({ connectionString }));
afterEach(async () => {
  await worker?.stop();
  worker = undefined;
  await query("delete from pgboss.job");
});

const producer = postgresProducer({ connectionString });
const jobQueue = (onError: (error: unknown) => void = () => {}) =>
  createJobQueue({ producer: () => producer, context: () => ({}), onError });
const start = async (queue: ReturnType<typeof jobQueue>, options: { timeoutMinutes?: number } = {}) => {
  worker = createPostgresWorker(queue, { connectionString, pollingIntervalSeconds: 0.5, ...options });
  await worker.start();
  return worker;
};
const states = () => query("select name, state, retry_count, output from pgboss.job order by name");

describe("the Postgres queue", () => {
  it("can be installed again, taking the new timeout", async () => {
    await installPostgresQueue({ connectionString, timeoutMinutes: 5 });
    const [settings] = await query("select expire_seconds, retry_limit, dead_letter from pgboss.queue where name = 'ballast_jobs'");
    expect(settings).toEqual({ expire_seconds: 360, retry_limit: 2, dead_letter: "ballast_jobs_dead" });
  });

  it("runs what's put on it, with its payload", async () => {
    const ran: unknown[] = [];
    const queue = jobQueue();
    const job = queue.defineJob({ name: "record", handler: async (value: { n: number }) => void ran.push(value) });
    await job.perform({ n: 1 });
    await start(queue);
    await vi.waitFor(() => expect(ran).toEqual([{ n: 1 }]), { timeout: 5000 });
    await vi.waitFor(async () => expect((await states()).map((row) => row.state)).toEqual(["completed"]));
  });

  it("holds a delayed job back", async () => {
    const queue = jobQueue();
    await queue.defineJob({ name: "later", handler: async () => {}, delaySeconds: 3600 }).perform({});
    const [row] = await query("select start_after > now() + interval '50 minutes' as held from pgboss.job");
    expect(row).toEqual({ held: true });
  });

  it("retries a failed job, then puts it aside", async () => {
    const errors: string[] = [];
    let attempts = 0;
    const queue = jobQueue((error) => errors.push(String(error)));
    const job = queue.defineJob({
      name: "fail",
      handler: async () => {
        attempts += 1;
        throw new Error("no");
      },
    });
    await job.perform({});
    // Retried at once here, rather than after the queue's delay
    await query("update pgboss.job set retry_delay = 0");
    await start(queue);
    await vi.waitFor(
      async () =>
        expect((await states()).map(({ name, state }) => [name, state])).toEqual([
          ["ballast_jobs", "failed"],
          ["ballast_jobs_dead", "created"],
        ]),
      { timeout: 10_000 },
    );
    expect(attempts).toBe(3);
    expect(errors).toEqual(["Error: no", "Error: no", "Error: no"]);

    // What's been put aside can be sent again
    await worker!.stop();
    worker = undefined;
    const boss = new PgBoss({ connectionString, migrate: false, supervise: false, schedule: false });
    await boss.start();
    await boss.redrive("ballast_jobs_dead");
    await boss.stop();
    expect((await states()).filter((row) => row.name === "ballast_jobs" && row.state === "created")).toHaveLength(1);
  });

  it("finishes what's running before it stops", async () => {
    let finish: (() => void) | undefined;
    const queue = jobQueue();
    await queue.defineJob({ name: "slow", handler: () => new Promise<void>((resolve) => (finish = resolve)) }).perform({});
    const running = await start(queue);
    await vi.waitFor(() => expect(finish).toBeDefined(), { timeout: 5000 });
    let stopped = false;
    const stopping = running.stop().then(() => (stopped = true));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(stopped).toBe(false);
    finish!();
    await stopping;
    worker = undefined;
    expect((await states()).map((row) => row.state)).toEqual(["completed"]);
  });

  it("gives up on a job that runs too long", async () => {
    const errors: string[] = [];
    const queue = jobQueue((error) => errors.push(String(error)));
    await queue.defineJob({ name: "stuck", handler: () => new Promise<void>(() => {}) }).perform({});
    await start(queue, { timeoutMinutes: 0.001 });
    await vi.waitFor(() => expect(errors[0]).toContain("didn't finish"), { timeout: 5000 });
    await vi.waitFor(async () => expect((await states()).map((row) => row.state)).toEqual(["retry"]));
  });

  it("won't start where the release step hasn't run", async () => {
    const elsewhere = new URL(connectionString);
    elsewhere.pathname = "/postgres";
    const queue = jobQueue();
    await expect(createPostgresWorker(queue, { connectionString: elsewhere.toString() }).start()).rejects.toThrow("pg-boss");
  });
});
