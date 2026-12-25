import { pgDatabase, libsqlDatabase } from "@ballast-js/database/plugin";
import { sqsJobs, pgBossJobs, sweeps } from "@ballast-js/jobs/plugin";
import { describe, expect, it, vi } from "vitest";

import { containerSources } from "../src/container/build.js";

const schedules = sweeps({ schedules: { tidy: { every: "5 minutes" } }, handlerDir: "app/handlers" });

describe("containerSources", () => {
  it("writes a release entry for the migrator and a worker for jobs and sweeps", () => {
    const { release, worker } = containerSources("/app", [
      pgDatabase({ migrator: true }),
      sqsJobs({ queue: "./app/jobs" }),
      schedules,
    ]);

    expect(release).toContain('import { createNodeMigrator } from "@ballast-js/database/pg/node";');
    expect(release).toContain("await run(createNodeMigrator({ errors: ballastErrors }));");
    expect(worker).toContain('import { jobs } from "../../app/jobs";');
    expect(worker).toContain('import { handler as sweep0 } from "../../app/handlers/tidy";');
    expect(worker).toContain("consumers: [createSqsWorker(jobs)]");
    expect(worker).toContain('{ name: "tidy", schedule: {"every":"5 minutes"}, run: () => run(sweep0) }');
    expect(worker).toContain("lock: createNodeLock()");
  });

  it("gives the worker the jobs settings", () => {
    const { worker } = containerSources("/app", [sqsJobs({ queue: "./app/jobs", concurrency: 20, timeoutMinutes: 5 })]);
    expect(worker).toContain("createSqsWorker(jobs, { concurrency: 20, timeoutMinutes: 5 })");
  });

  it("writes nothing when nothing is needed", () => {
    expect(containerSources("/app", [pgDatabase()])).toEqual({});
  });

  it("warns that sweeps aren't locked without the database plugin", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(containerSources("/app", [schedules]).worker).not.toContain("lock:");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("every worker runs every sweep"));
    warn.mockRestore();
  });

  it("refuses a need it doesn't know, and a schedule AWS would refuse", () => {
    const odd = { name: "odd", needs: [{ kind: "teleporter" } as never] };
    expect(() => containerSources("/app", [odd])).toThrow('The odd plugin needs "teleporter"');
    const bad = sweeps({ schedules: { tidy: { cron: "0 0 1 * 1" } }, handlerDir: "app/handlers" });
    expect(() => containerSources("/app", [bad])).toThrow("tidy");
  });

  it("has a pg-boss queue created on release, and run by the worker", () => {
    const plugin = pgBossJobs({ queue: "./app/jobs", poolConfig: "./app/pool", concurrency: 4, timeoutMinutes: 5 });
    const { release, worker } = containerSources("/app", [plugin]);
    expect(release).toContain("await run(pgBossQueueRelease({ poolConfig, timeoutMinutes: 5 }));");
    expect(worker).toContain("createPgBossWorker(jobs, { poolConfig, concurrency: 4, timeoutMinutes: 5 })");
  });

  it("migrates a SQLite database with libSQL's migrator, and has no lock to give", () => {
    const { release } = containerSources("/app", [libsqlDatabase({ migrator: { clientConfig: "./app/client" } })]);
    expect(release).toContain('from "@ballast-js/database/libsql/node"');
    expect(release).toContain("createNodeMigrator({ clientConfig, errors: ballastErrors })");
  });
});
