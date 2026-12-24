/** Against a real Postgres, which `globalSetup` creates the database on */
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createJobQueue, type JobProducer } from "../src/index.js";
import { installPgBossQueue, pgBossProducer } from "../src/pgBoss.js";
import { databaseUrl } from "./databaseUrl.js";

const connectionString = databaseUrl().toString();
const pool = new Pool({ connectionString, max: 2 });
const db = drizzle({ client: pool });

beforeAll(async () => {
  await installPgBossQueue({ connectionString });
  await db.execute(sql`create table if not exists signups (name text)`);
});
beforeEach(() => db.execute(sql`truncate signups; delete from pgboss.job`));
afterAll(() => pool.end());

const count = async (table: "signups" | "pgboss.job") =>
  Number((await db.execute(sql.raw(`select count(*) as n from ${table}`))).rows[0]!["n"]);

/** A queue whose jobs go to `producer`, and the one job it has */
function setUp(producer: JobProducer) {
  const jobs = createJobQueue({ producer: () => producer, context: () => ({}) });
  const welcome = jobs.defineJob({ name: "welcome", handler: async (payload: { name: string }) => void payload });
  return { jobs, welcome };
}

describe("queueAfterCommit on the pg-boss queue", () => {
  const { jobs, welcome } = setUp(pgBossProducer({ connectionString }));

  it("queues the job as part of the transaction", async () => {
    const result = await jobs.queueAfterCommit(db, async (tx, enqueue) => {
      await tx.execute(sql`insert into signups values ('Ada')`);
      await enqueue(welcome, { name: "Ada" });
      // Nothing outside the transaction can see it yet
      expect(await count("pgboss.job")).toBe(0);
      return "done";
    });
    expect(result).toBe("done");
    expect(await count("signups")).toBe(1);
    expect(await count("pgboss.job")).toBe(1);
  });

  it("queues nothing when the transaction rolls back", async () => {
    await expect(
      jobs.queueAfterCommit(db, async (tx, enqueue) => {
        await tx.execute(sql`insert into signups values ('Ada')`);
        await enqueue(welcome, { name: "Ada" });
        throw new Error("no");
      }),
    ).rejects.toThrow("no");
    expect(await count("signups")).toBe(0);
    expect(await count("pgboss.job")).toBe(0);
  });
});

describe("queueAfterCommit on a queue elsewhere", () => {
  const sent: unknown[] = [];
  let signupsWhenSent: number[] = [];
  const { jobs, welcome } = setUp({
    async perform({ payload }) {
      signupsWhenSent.push(await count("signups"));
      if ((payload as { name: string }).name === "bad") throw new Error("unreachable");
      sent.push(payload);
    },
  });
  beforeEach(() => {
    sent.length = 0;
    signupsWhenSent = [];
  });

  it("sends the job once the transaction has committed", async () => {
    await jobs.queueAfterCommit(db, async (tx, enqueue) => {
      await tx.execute(sql`insert into signups values ('Ada')`);
      await enqueue(welcome, { name: "Ada" });
      expect(sent).toEqual([]);
    });
    expect(sent).toEqual([{ name: "Ada" }]);
    expect(signupsWhenSent).toEqual([1]);
  });

  it("sends nothing when the transaction rolls back", async () => {
    await expect(
      jobs.queueAfterCommit(db, async (_tx, enqueue) => {
        await enqueue(welcome, { name: "Ada" });
        throw new Error("no");
      }),
    ).rejects.toThrow("no");
    expect(sent).toEqual([]);
  });

  it("sends the rest when one can't be, and says that the writes are saved", async () => {
    await expect(
      jobs.queueAfterCommit(db, async (tx, enqueue) => {
        await tx.execute(sql`insert into signups values ('Ada')`);
        await enqueue(welcome, { name: "bad" });
        await enqueue(welcome, { name: "Ada" });
      }),
    ).rejects.toThrow("The transaction committed, but 1 job(s) couldn't be queued");
    expect(sent).toEqual([{ name: "Ada" }]);
    expect(await count("signups")).toBe(1);
  });

  it("refuses a transaction, a job of another queue, and a late enqueue", async () => {
    await db.transaction(async (tx) => {
      await expect(jobs.queueAfterCommit(tx, async () => {})).rejects.toThrow("not a transaction");
    });
    const other = setUp({ perform: async () => {} });
    await expect(jobs.queueAfterCommit(db, (_tx, enqueue) => enqueue(other.welcome, { name: "Ada" }))).rejects.toThrow(
      "isn't a job of this queue",
    );
    const late = await jobs.queueAfterCommit(db, async (_tx, enqueue) => enqueue);
    await expect(late(welcome, { name: "Ada" })).rejects.toThrow("after its transaction had finished");
  });
});
