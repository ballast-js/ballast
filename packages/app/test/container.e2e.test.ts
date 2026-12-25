/**
 * Builds a fixture app for a container, then runs what was built, against a real Postgres and something that speaks
 * SQS. CI provides both.
 */
import { CreateQueueCommand, SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { pgBossProducer } from "@ballast-js/jobs/pg-boss";
import { createClient } from "@libsql/client";
import { buildContainer } from "../src/container/build.js";

const root = fileURLToPath(new URL("./fixtures/container-app", import.meta.url));
const postgres = process.env["TEST_DATABASE_URL"];
const sqs = process.env["SQS_TEST_ENDPOINT"];
const DATABASE = "ballast_container_test";

describe.skipIf(!postgres || !sqs)("a container build", () => {
  const urlOf = (database: string) =>
    Object.assign(new URL(postgres ?? "postgres://unused"), { pathname: `/${database}` }).toString();
  const databaseUrl = urlOf(DATABASE);
  // The database TEST_DATABASE_URL names may not exist yet
  const adminUrl = urlOf("postgres");
  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    AWS_ENDPOINT_URL_SQS: sqs,
    AWS_REGION: "us-east-1",
    AWS_ACCESS_KEY_ID: "test",
    AWS_SECRET_ACCESS_KEY: "test",
  };

  async function query(connectionString: string, text: string) {
    const client = new pg.Client({ connectionString });
    await client.connect();
    try {
      return await client.query(text);
    } finally {
      await client.end();
    }
  }

  beforeAll(async () => {
    await query(adminUrl, `drop database if exists ${DATABASE} with (force)`);
    await query(adminUrl, `create database ${DATABASE}`);
    await buildContainer({ root });
  }, 60_000);

  afterAll(async () => {
    for (const generated of ["build", ".ballast"]) rmSync(path.join(root, generated), { recursive: true, force: true });
    await query(adminUrl, `drop database if exists ${DATABASE} with (force)`);
  });

  it("migrates, then runs a queued job and stops when told to", async () => {
    await promisify(execFile)("node", ["build/container/release.js"], { cwd: root, env });

    const client = new SQSClient({
      endpoint: sqs,
      region: env.AWS_REGION,
      credentials: { accessKeyId: "test", secretAccessKey: "test" },
    });
    // The server may still be starting
    const { QueueUrl } = await vi.waitFor(
      () => client.send(new CreateQueueCommand({ QueueName: `jobs-${Date.now()}` })),
      { timeout: 30_000, interval: 500 },
    );

    const worker = spawn("node", ["build/container/worker.js"], { cwd: root, env: { ...env, JOBS_QUEUE_URL: QueueUrl } });
    let output = "";
    for (const stream of [worker.stdout, worker.stderr]) stream.on("data", (data) => (output += data));
    const exited = new Promise<number | null>((resolve) => worker.on("exit", resolve));
    try {
      await client.send(
        new SendMessageCommand({ QueueUrl, MessageBody: JSON.stringify({ jobName: "greet", payload: { name: "Ada" } }) }),
      );
      await vi.waitFor(
        async () => expect((await query(databaseUrl, "select name from greetings")).rows).toEqual([{ name: "Ada" }]),
        { timeout: 30_000, interval: 200 },
      );
      expect(output).toContain("1 queue consumer(s) and 1 sweep(s)");

      worker.kill("SIGTERM");
      expect(await exited).toBe(0);
    } catch (error) {
      console.error(output);
      throw error;
    } finally {
      worker.kill("SIGKILL");
    }
  }, 90_000);
});

describe.skipIf(!postgres)("a container build with the pg-boss queue", () => {
  const urlOf = (database: string) =>
    Object.assign(new URL(postgres ?? "postgres://unused"), { pathname: `/${database}` }).toString();
  const database = "ballast_container_pg_test";
  const databaseUrl = urlOf(database);
  const env = { ...process.env, NODE_ENV: "production", DATABASE_URL: databaseUrl };
  const outDir = "build/container-pg-boss";

  async function query(connectionString: string, text: string) {
    const client = new pg.Client({ connectionString });
    await client.connect();
    try {
      return await client.query(text);
    } finally {
      await client.end();
    }
  }

  beforeAll(async () => {
    await query(urlOf("postgres"), `drop database if exists ${database} with (force)`);
    await query(urlOf("postgres"), `create database ${database}`);
    await buildContainer({ root, configFile: "ballast.pg-boss.config.ts", outDir });
  }, 60_000);

  afterAll(async () => {
    for (const generated of ["build", ".ballast"]) rmSync(path.join(root, generated), { recursive: true, force: true });
    await query(urlOf("postgres"), `drop database if exists ${database} with (force)`);
  });

  it("creates the queue on release, then runs jobs, including ones its jobs queue, and stops when told to", async () => {
    await promisify(execFile)("node", [`${outDir}/release.js`], { cwd: root, env });

    const worker = spawn("node", [`${outDir}/worker.js`], { cwd: root, env });
    let output = "";
    for (const stream of [worker.stdout, worker.stderr]) stream.on("data", (data) => (output += data));
    const exited = new Promise<number | null>((resolve) => worker.on("exit", resolve));
    try {
      await pgBossProducer({ connectionString: databaseUrl }).perform({
        jobName: "relay",
        payload: { name: "Ada" },
        delaySeconds: undefined,
        run: async () => {},
        reportError: () => {},
      });
      await vi.waitFor(
        async () => expect((await query(databaseUrl, "select name from greetings")).rows).toEqual([{ name: "Ada" }]),
        { timeout: 30_000, interval: 200 },
      );

      worker.kill("SIGTERM");
      expect(await exited).toBe(0);
    } catch (error) {
      console.error(output);
      throw error;
    } finally {
      worker.kill("SIGKILL");
    }
  }, 90_000);
});

describe("a container build of a SQLite app", () => {
  const root = fileURLToPath(new URL("./fixtures/sqlite-app", import.meta.url));
  const directory = mkdtempSync(path.join(tmpdir(), "ballast-sqlite-app-"));
  const databaseUrl = `file:${path.join(directory, "app.db")}`;
  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    AWS_ENDPOINT_URL_SQS: sqs,
    AWS_REGION: "us-east-1",
    AWS_ACCESS_KEY_ID: "test",
    AWS_SECRET_ACCESS_KEY: "test",
  };

  async function greetings() {
    const client = createClient({ url: databaseUrl });
    try {
      return (await client.execute("select name from greetings")).rows.map((row) => row["name"]);
    } finally {
      client.close();
    }
  }

  beforeAll(async () => {
    await buildContainer({ root });
  }, 60_000);

  afterAll(() => {
    for (const generated of ["build", ".ballast"]) rmSync(path.join(root, generated), { recursive: true, force: true });
    rmSync(directory, { recursive: true, force: true });
  });

  it("migrates its database on release", async () => {
    await promisify(execFile)("node", ["build/container/release.js"], { cwd: root, env });
    expect(await greetings()).toEqual([]);
  }, 60_000);

  it.skipIf(!sqs)("then runs a queued job against it", async () => {
    const client = new SQSClient({
      endpoint: sqs,
      region: env.AWS_REGION,
      credentials: { accessKeyId: "test", secretAccessKey: "test" },
    });
    // The server may still be starting
    const { QueueUrl } = await vi.waitFor(
      () => client.send(new CreateQueueCommand({ QueueName: `sqlite-jobs-${Date.now()}` })),
      { timeout: 30_000, interval: 500 },
    );
    const worker = spawn("node", ["build/container/worker.js"], { cwd: root, env: { ...env, JOBS_QUEUE_URL: QueueUrl } });
    let output = "";
    for (const stream of [worker.stdout, worker.stderr]) stream.on("data", (data) => (output += data));
    const exited = new Promise<number | null>((resolve) => worker.on("exit", resolve));
    try {
      await client.send(
        new SendMessageCommand({ QueueUrl, MessageBody: JSON.stringify({ jobName: "greet", payload: { name: "Ada" } }) }),
      );
      await vi.waitFor(async () => expect(await greetings()).toEqual(["Ada"]), { timeout: 30_000, interval: 200 });
      worker.kill("SIGTERM");
      expect(await exited).toBe(0);
    } catch (error) {
      console.error(output);
      throw error;
    } finally {
      worker.kill("SIGKILL");
    }
  }, 90_000);
});
