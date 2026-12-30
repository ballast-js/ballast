import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defineConfig, deployed, secret } from "@ballast-js/config";
import { images } from "@ballast-js/attachments/plugin";
import { pgDatabase } from "@ballast-js/database/plugin";
import { sqsJobs, pgBossJobs, sweeps } from "@ballast-js/jobs/plugin";
import { defineBallast } from "../src/config.js";
import { sstAppInfra } from "../src/aws/appInfra.js";
import { fileURLToPath } from "node:url";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import config from "./fixtures/ballast-app/ballast.config.js";
import pluginsConfig from "./fixtures/plugins-app/ballast.config.js";

type Call = { type: string; name: string; args: any; opts: any };
let created: Call[];
let subscriptions: { args: any; opts: any }[];

/** An app with a `ballast.config.ts`, and one without */
const appWithConfig = fileURLToPath(new URL("./fixtures/ballast-app", import.meta.url));
/** Somewhere for sstAppInfra to write generated handlers */
const appWithout = mkdtempSync(path.join(tmpdir(), "ballast-"));

const find = (type: string, name?: string) => created.filter((c) => c.type === type && (!name || c.name === name));

function stubSst({ dev = false, root = appWithout } = {}) {
  created = [];
  subscriptions = [];
  const record = (type: string) =>
    class {
      constructor(name: string, args: unknown, opts: unknown) {
        created.push({ type, name, args, opts });
        Object.assign(this, { name, arn: `arn:${name}`, url: `url:${name}`, value: `value:${name}` });
      }
    };
  class Queue extends record("Queue") {
    nodes = { queue: { name: "q" } };
    subscribe(args: unknown, _batch: unknown, opts: unknown) {
      subscriptions.push({ args, opts });
    }
  }
  vi.stubGlobal("sst", {
    Secret: record("Secret"),
    aws: { Function: record("Function"), React: record("React"), CronV2: record("CronV2"), Queue },
  });
  vi.stubGlobal("aws", { lambda: { Invocation: record("Invocation") }, cloudwatch: { MetricAlarm: record("MetricAlarm") } });
  vi.stubGlobal("$app", { name: "app", stage: "production" });
  vi.stubGlobal("$dev", dev);
  vi.stubGlobal("$cli", { paths: { root } });
  vi.stubGlobal("$resolve", (values: unknown[]) => ({ apply: (fn: (v: unknown[]) => unknown) => fn(values) }));
}

const manifest = defineConfig({
  DATABASE_URL: secret(),
  SENTRY_DSN: deployed(),
});

const base = {
  config: defineBallast({ manifest, plugins: [pgDatabase({ migrator: true })] }),
  values: { SENTRY_DSN: "dsn" },
  web: { name: "Web" },
};

/** The base app, with a config listing the jobs plugin */
const withJobs = {
  ...base,
  config: defineBallast({ manifest, plugins: [pgDatabase({ migrator: true }), sqsJobs({ queue: "./app/jobs" })] }),
};

/** The same, with a sweep too */
const withJobsAndSweeps = {
  ...base,
  config: defineBallast({
    manifest,
    plugins: [
      pgDatabase({ migrator: true }),
      sqsJobs({ queue: "./app/jobs" }),
      sweeps({ schedules: { cleanup: { every: "1 day" } }, handlerDir: "handlers" }),
    ],
  }),
};

beforeEach(() => {
  vi.unstubAllEnvs();
  stubSst();
});

describe("sstAppInfra", () => {
  it("makes everything that runs app code wait for the migration", async () => {
    stubSst();
    const app = await sstAppInfra({
      ...withJobsAndSweeps,
    });
    const invocation = (app.resources["database"] as { invocation: unknown }).invocation;
    expect(find("React")[0]!.opts.dependsOn).toEqual([invocation]);
    expect(find("CronV2")[0]!.opts.dependsOn).toEqual([invocation]);
    expect(subscriptions[0]!.opts.dependsOn).toEqual([invocation]);
  });

  it("gives every function the same environment, links and permissions", async () => {
    stubSst();
    const bucket = { name: "bucket" };
    await sstAppInfra({
      ...withJobsAndSweeps,
      links: [bucket],
      permissions: [{ actions: ["s3:GetObject"], resources: ["arn:bucket"] }],
      environment: { NODE_EXTRA_CA_CERTS: "/ca.pem" },
    });
    const functions = [
      find("Function", "MigratorFn")[0]!.args,
      find("CronV2")[0]!.args.function,
      subscriptions[0]!.args,
    ];
    for (const fn of functions) {
      expect(fn.environment).toMatchObject({ SENTRY_DSN: "dsn", NODE_EXTRA_CA_CERTS: "/ca.pem", JOBS_QUEUE_URL: "url:Jobs" });
      expect(fn.link).toContain(bucket);
      expect(fn.link).toHaveLength(2); // the bucket and the one secret
      expect(fn.permissions).toEqual([
        { actions: ["s3:GetObject"], resources: ["arn:bucket"] },
        { actions: ["sqs:SendMessage"], resources: ["arn:Jobs"] },
      ]);
      expect(fn).not.toHaveProperty("runtime");
    }
    expect(find("React")[0]!.args).not.toHaveProperty("server");
  });

  it("runs every function on the app's runtime, unless a function has its own", async () => {
    stubSst();
    await sstAppInfra({
      ...withJobsAndSweeps,
      runtime: "nodejs24.x",
      pluginOptions: { jobs: { function: { runtime: "nodejs22.x" } } },
    });
    expect(find("Function", "MigratorFn")[0]!.args.runtime).toBe("nodejs24.x");
    expect(find("CronV2")[0]!.args.function.runtime).toBe("nodejs24.x");
    expect(subscriptions[0]!.args.runtime).toBe("nodejs22.x");
    expect(find("React")[0]!.args.server).toEqual({ runtime: "nodejs24.x" });
  });

  it("keeps the web server's own settings, its runtime included, over the app's runtime", async () => {
    stubSst();
    await sstAppInfra({ ...base, runtime: "nodejs24.x", web: { name: "Web", args: { server: { runtime: "nodejs22.x", memory: "1 GB" } } } });
    expect(find("React")[0]!.args.server).toEqual({ runtime: "nodejs22.x", memory: "1 GB" });
  });

  it("links the secrets to the web function alone, except under sst dev", async () => {
    stubSst();
    const bucket = { name: "bucket" };
    await sstAppInfra({ ...base, links: [bucket] });
    const web = find("React")[0]!.args;
    expect(web.link).toEqual([bucket]);
    const server: any = { link: ["existing"] };
    web.transform.server(server);
    expect(server.link).toHaveLength(2); // what was there, and the one secret
    expect(server.link[0]).toBe("existing");

    stubSst({ dev: true });
    await sstAppInfra({ ...base, links: [bucket] });
    expect(find("React")[0]!.args.link).toHaveLength(2);
  });

  /** Runs the web app's viewer-request injection on a path, giving what it returns early, if anything */
  const viewerRequest = (uri: string) => {
    const { injection } = find("React")[0]!.args.edge.viewerRequest;
    return new Function("event", injection)({ request: { uri, headers: {} } });
  };

  it.each(["/.env", "/.git/config", "/app/.env", "/.well-known/.env", "/.well-knownx", "/.well-known"])(
    "answers 404 at CloudFront to %s",
    async (uri) => {
      await sstAppInfra(base);
      expect(viewerRequest(uri)).toMatchObject({ statusCode: 404 });
    },
  );

  it.each(["/", "/users/1", "/assets/app.min.js", "/.well-known/security.txt", "/.well-known/acme-challenge/abc"])(
    "lets %s through",
    async (uri) => {
      await sstAppInfra(base);
      expect(viewerRequest(uri)).toBeUndefined();
    },
  );

  it("runs the app's own edge code after blocking dot-paths", async () => {
    const viewerResponse = { injection: "response" };
    await sstAppInfra({
      ...base,
      web: {
        name: "Web",
        args: {
          edge: { viewerRequest: { injection: "return event.request.uri;", kvStore: "arn:kv" }, viewerResponse },
        },
      },
    });
    const { edge } = find("React")[0]!.args;
    expect(edge.viewerRequest.kvStore).toBe("arn:kv");
    expect(edge.viewerResponse).toBe(viewerResponse);
    expect(viewerRequest("/page")).toBe("/page");
    expect(viewerRequest("/.env")).toMatchObject({ statusCode: 404 });
  });

  it("leaves the edge alone when dot-path blocking is turned off, or the site is served through a Router", async () => {
    const edge = { viewerRequest: { injection: "own" } };
    await sstAppInfra({ ...base, web: { name: "Web", blockDotPaths: false, args: { edge } } });
    expect(find("React")[0]!.args.edge).toBe(edge);

    stubSst();
    await sstAppInfra({ ...base, web: { name: "Web", args: { router: { instance: {} as never } } } });
    expect(find("React")[0]!.args).not.toHaveProperty("edge");
  });

  /** The server function's args, as they are once everything has been applied to them */
  const serverArgs = () => {
    const args: any = {};
    find("React")[0]!.args.transform.server(args);
    return args;
  };

  it.each([
    [15, 15],
    [{ databaseConnections: 50, poolSize: 3 }, 16],
  ])("limits the web function's concurrency, given %j", async (concurrency, reserved) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await sstAppInfra({ ...base, web: { name: "Web", concurrency } });
    expect(serverArgs().concurrency).toEqual({ reserved });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it.each([0, 1.5, { databaseConnections: 2, poolSize: 3 }, { databaseConnections: 10, poolSize: 0 }])(
    "won't take a concurrency of %j, before creating anything",
    async (concurrency) => {
      await expect(sstAppInfra({ ...base, web: { name: "Web", concurrency } })).rejects.toThrow("web.concurrency");
      expect(created).toEqual([]);
    },
  );

  it("leaves room in a connection budget for the jobs consumer and sweeps", async () => {
    const config = defineBallast({
      manifest,
      plugins: [
        sqsJobs({ queue: "./app/jobs" }),
        sweeps({ schedules: { cleanup: { every: "1 day" }, prune: { every: "1 day" } }, handlerDir: "handlers" }),
      ],
    });
    const web = { name: "Web", concurrency: { databaseConnections: 60, poolSize: 3 } };
    const pluginOptions = { jobs: { maximumConsumers: 4 } };
    await sstAppInfra({ ...base, config, web, pluginOptions });
    expect(serverArgs().concurrency).toEqual({ reserved: 14 }); // 20, less 4 consumers and 2 sweeps

    await expect(
      sstAppInfra({
        ...base,
        config,
        pluginOptions,
        web: { name: "Web", concurrency: { databaseConnections: 18, poolSize: 3 } },
      }),
    ).rejects.toThrow("after 6 for the jobs consumer and sweeps");
  });

  it("won't work out a budget while nothing limits the jobs consumer, but takes a number", async () => {
    const web = { name: "Web", concurrency: { databaseConnections: 60, poolSize: 3 } };
    await expect(sstAppInfra({ ...withJobs, web })).rejects.toThrow("maximumConsumers");

    stubSst();
    await sstAppInfra({ ...withJobs, web: { name: "Web", concurrency: 10 } });
    expect(serverArgs().concurrency).toEqual({ reserved: 10 });
  });

  it.each([
    ["warns when nothing limits the web function", {}, 1],
    ["doesn't warn when no limit is meant", { concurrency: false as const }, 0],
    ["doesn't warn when transformServer sets one", { transformServer: (args: any) => (args.concurrency = { reserved: 5 }) }, 0],
  ])("%s", async (_, web, warnings) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await sstAppInfra({ ...base, web: { name: "Web", ...web } });
    serverArgs();
    expect(warn).toHaveBeenCalledTimes(warnings);
    warn.mockRestore();
  });

  it("leaves Sentry out when the app doesn't use it", async () => {
    stubSst();
    await sstAppInfra(base);
    const migrator = find("Function", "MigratorFn")[0]!.args;
    expect(migrator.environment).not.toHaveProperty("SENTRY_ENVIRONMENT");
    expect(migrator.hook).toBeUndefined();
    const server: any = {};
    find("React")[0]!.args.transform.server(server);
    expect(server.hook).toBeUndefined();
  });

  it("installs what transforms ask for in each kind of function", async () => {
    const transforms = {
      install: [(packages: string[], { role, jobs }: { role: string; jobs: boolean }) => [...packages, `${role}:${jobs}`]],
    };
    await sstAppInfra({
      ...withJobsAndSweeps,
      transforms,
      pluginOptions: { jobs: { function: { nodejs: { install: ["own"] } } } },
    });
    expect(find("Function", "MigratorFn")[0]!.args.nodejs.install).toEqual(["migrator:true"]);
    expect(find("CronV2")[0]!.args.function.nodejs.install).toEqual(["sweep:true"]);
    expect(subscriptions[0]!.args.nodejs.install).toEqual(["jobsConsumer:true", "own"]);
    const server: any = { nodejs: { install: ["other"] } };
    find("React")[0]!.args.transform.server(server);
    expect(server.nodejs.install).toEqual(["other", "web:true"]);
  });

  it("won't add packages to a web function whose install is a record of versions", async () => {
    await sstAppInfra({ ...base, transforms: { install: [() => ["sharp"]] } });
    expect(() => find("React")[0]!.args.transform.server({ nodejs: { install: { other: "1" } } })).toThrow(/sharp/);
  });

  it.each(["mail", "images", "jobs", "sweeps", "migrator"])("says which plugin replaces the `%s` option, before creating anything", async (name) => {
    const options = { ...base, [name]: true };
    await expect(sstAppInfra(options)).rejects.toThrow(`${name}`);
    expect(created).toEqual([]);
  });

  it("returns what each plugin created, under its name", async () => {
    const app = await sstAppInfra(withJobs);
    expect(app.resources["jobs"]).toMatchObject({ queue: { name: "Jobs" } });
  });

  it("types pluginOptions by the config's plugins, and won't take ones for a plugin that isn't there", async () => {
    // @ts-expect-error: no plugin is called "job"
    await expect(sstAppInfra({ ...withJobs, pluginOptions: { job: {} } })).rejects.toThrow("pluginOptions.job");
    // @ts-expect-error: the jobs plugin has no such option
    await sstAppInfra({ ...withJobs, pluginOptions: { jobs: { alarmTopic: "arn" } } });
  });

  it("generates the migrator's handler from the database plugin's modules", async () => {
    await sstAppInfra({
      ...base,
      config: defineBallast({
        manifest,
        plugins: [pgDatabase({ migrator: { poolConfig: "./app/pool", backfills: "some-package/backfills", migrationsFolder: "db" } })],
      }),
      pluginOptions: { database: { function: { memory: "1 GB" } } },
    });
    const migrator = find("Function", "MigratorFn")[0]!.args;
    expect(migrator.handler).toBe(".ballast/migrate.handler");
    expect(migrator.memory).toBe("1 GB");
    expect(migrator.copyFiles).toContainEqual({ from: "db", to: "./db" });
    const code = readFileSync(path.join(appWithout, ".ballast/migrate.ts"), "utf8");
    expect(code).toContain('import poolConfig from "../app/pool";');
    expect(code).toContain('import backfills from "some-package/backfills";');
    expect(code).toContain("const ballastErrors = undefined;");
    expect(code).toContain('export const handler = createSstMigrator({ poolConfig, backfills, migrationsFolder: "db", errors: ballastErrors });');
  });

  it("has the jobs consumer import the modules that plugins define jobs in", async () => {
    await sstAppInfra({
      ...base,
      config: defineBallast({ manifest, plugins: [sqsJobs({ queue: "./app/jobs" }), { name: "files", jobModules: ["./app/files"] }] }),
    });
    const code = readFileSync(path.join(appWithout, ".ballast/jobs.ts"), "utf8");
    expect(code).toContain('import { jobs } from "../app/jobs";\nimport "../app/files";\n');
  });

  it("won't take a plugin that defines jobs when there's no queue", async () => {
    const config = defineBallast({ manifest, plugins: [{ name: "files", jobModules: ["./app/files"] }] });
    await expect(sstAppInfra({ ...base, config })).rejects.toThrow("the files plugin defines background jobs: list the sqsJobs() plugin");
  });

  it("refuses the pg-boss queue, which only runs in a container", async () => {
    const config = defineBallast({ manifest, plugins: [pgBossJobs({ queue: "./app/jobs" })] });
    await expect(sstAppInfra({ ...base, config })).rejects.toThrow("The jobs plugin's queue only runs in a container");
  });

  it("creates no migrator unless the database plugin is asked to", async () => {
    await sstAppInfra({ ...base, config: defineBallast({ manifest, plugins: [pgDatabase()] }) });
    expect(find("Function")).toEqual([]);
    expect(find("React")[0]!.opts.dependsOn).toEqual([]);
  });

  it("generates the consumer's handler from the queue module", async () => {
    await sstAppInfra(withJobs);
    expect(subscriptions[0]!.args.handler).toBe(".ballast/jobs.handler");
    const code = readFileSync(path.join(appWithout, ".ballast/jobs.ts"), "utf8");
    expect(code).toContain('import { jobs } from "../app/jobs";');
    expect(code).toContain('import factory0 from "@ballast-js/jobs/sqs-runtime";');
    expect(code).toContain(".reduce((handler, transform) => transform(handler), createSqsConsumer(jobs));");
  });

  it("wraps each sweep's file in a generated handler", async () => {
    await sstAppInfra(withJobsAndSweeps);
    expect(find("CronV2", "Cleanup")[0]!.args.function.handler).toBe(".ballast/sweep-cleanup.handler");
    const code = readFileSync(path.join(appWithout, ".ballast/sweep-cleanup.ts"), "utf8");
    expect(code).toContain('import { handler as sweep } from "../handlers/cleanup";');
    expect(code).toContain('import factory0 from "@ballast-js/jobs/sqs-runtime";');
    expect(code).toContain(".reduce((handler, transform) => transform(handler), sweep);");
  });

  it("alarms on the topic given for the stage", async () => {
    await sstAppInfra({ ...withJobs, pluginOptions: { jobs: { alarmTopicArn: "arn:alerts" } } });
    expect(find("MetricAlarm")[0]!.args.alarmActions).toEqual(["arn:alerts"]);
  });

  it("keeps the resource names apps already use", async () => {
    stubSst();
    await sstAppInfra(withJobs);
    expect(created.map((c) => `${c.type}:${c.name}`).sort()).toEqual(
      [
        "Function:MigratorFn",
        "Invocation:MigratorInvocation",
        "Queue:Jobs",
        "Queue:JobsDLQ",
        "React:Web",
        "Secret:DATABASE_URL",
      ],
    );
  });

  it("adds an app's extras to what every function gets", async () => {
    stubSst();
    await sstAppInfra({
      ...withJobs,
      copyFiles: [{ from: "ca.pem" }],
      web: { name: "Web", copyFiles: [{ from: "drizzle", to: "./drizzle" }], transformServer: (args) => (args.concurrency = { reserved: 15 }) },
      pluginOptions: { jobs: { function: { memory: "1024 MB", nodejs: { install: ["sharp"] } } } },
    });
    expect(subscriptions[0]!.args).toMatchObject({ memory: "1024 MB", copyFiles: [{ from: "ca.pem" }] });
    const server: any = {};
    find("React")[0]!.args.transform.server(server);
    expect(server.copyFiles).toEqual([{ from: "ca.pem" }, { from: "drizzle", to: "./drizzle" }]);
    expect(server.concurrency).toEqual({ reserved: 15 });
  });

  it("applies environment transforms to every function and the web app, telling them the stage", async () => {
    const app = await sstAppInfra({
      ...withJobsAndSweeps,
      transforms: { environment: [(env, { stage }) => ({ ...env, STAGE: stage })] },
    });
    const environments = [
      app.environment,
      find("Function", "MigratorFn")[0]!.args.environment,
      find("CronV2")[0]!.args.function.environment,
      subscriptions[0]!.args.environment,
      find("React")[0]!.args.environment,
    ];
    for (const environment of environments) {
      expect(environment).toMatchObject({ SENTRY_DSN: "dsn", STAGE: "production" });
    }
  });

  it("applies function transforms to every function, but not the web server", async () => {
    await sstAppInfra({
      ...withJobsAndSweeps,
      transforms: { function: [(fn) => ({ ...fn, hook: { postbuild: async () => {} } })] },
    });
    const functions = [find("Function", "MigratorFn")[0]!.args, find("CronV2")[0]!.args.function, subscriptions[0]!.args];
    for (const fn of functions) {
      expect(fn.hook.postbuild).toBeTypeOf("function");
      expect(fn.handler).toBeDefined(); // the rest of the function's args are kept
    }
    const server: any = {};
    find("React")[0]!.args.transform.server(server);
    expect(server.hook).toBeUndefined();
  });

  it("lets a web server transform wrap a build hook the way it wraps a function's", async () => {
    const uploaded: string[] = [];
    await sstAppInfra({
      ...base,
      transforms: {
        webServer: [
          (fn) => ({
            ...fn,
            hook: {
              postbuild: async (dir) => {
                await fn.hook?.postbuild?.(dir); // reads `fn` when the hook runs, so `fn` mustn't have changed
                uploaded.push(dir);
              },
            },
          }),
        ],
      },
    });
    const server: any = {};
    find("React")[0]!.args.transform.server(server);

    await server.hook.postbuild("/web");
    expect(uploaded).toEqual(["/web"]);
  });

  it("applies web server transforms in place, before the app's transformServer", async () => {
    await sstAppInfra({
      ...base,
      web: { name: "Web", transformServer: (args) => (args.memory = `${args.memory}, then the app`) },
      transforms: { webServer: [(fn) => ({ ...fn, memory: "transformed" })] },
    });
    const server: any = {};
    find("React")[0]!.args.transform.server(server); // SST ignores what this returns
    expect(server.memory).toBe("transformed, then the app");
  });

  it("applies web build environment transforms to the web app alone, under the app's own settings", async () => {
    const app = await sstAppInfra({
      ...base,
      web: { name: "Web", args: { environment: { VITE_OWN: "app" } } },
      transforms: {
        webBuildEnvironment: [(env, { stage }) => ({ ...env, VITE_STAGE: stage, VITE_OWN: "transform" })],
      },
    });
    expect(find("React")[0]!.args.environment).toMatchObject({ VITE_STAGE: "production", VITE_OWN: "app" });
    expect(app.environment).not.toHaveProperty("VITE_STAGE");
    expect(find("Function", "MigratorFn")[0]!.args.environment).not.toHaveProperty("VITE_STAGE");
  });
});

describe("sstAppInfra with a Ballast config", () => {
  const { config: _, ...rest } = base;
  const options = { ...rest, values: {}, config };
  const server = () => {
    const args: any = {};
    find("React")[0]!.args.transform.server(args);
    return args;
  };

  beforeEach(() => stubSst({ root: appWithConfig }));

  it("takes the manifest from the config", async () => {
    await sstAppInfra(options);
    expect(find("Secret").map((c) => c.name)).toEqual(["FIXTURE_SECRET"]);
  });

  it("runs the plugins' transforms in order, then the ones passed to it", async () => {
    const app = await sstAppInfra({
      ...options,
      transforms: { environment: [(env) => ({ ...env, ORDER: `${env["ORDER"]},passed` })] },
    });
    expect(app.environment).toMatchObject({ ORDER: "first,second,passed", STAGE: "production" });
  });

  it("lets a plugin import something after it's been loaded, as a build hook does", async () => {
    await sstAppInfra({ ...options, config: { ...config, plugins: [...config.plugins, pgDatabase({ migrator: true })] } });
    const fn = find("Function", "MigratorFn")[0]!.args;
    await expect(fn.hook.postbuild("/dir")).resolves.toBeUndefined();
    expect((globalThis as any).lastBuilt).toBe("/dir");
    expect(server().hook).toBeUndefined();
  });

  it("leaves NODE_ENV as it was", async () => {
    vi.stubEnv("NODE_ENV", undefined);
    await sstAppInfra(options);
    expect(process.env["NODE_ENV"]).toBeUndefined();
  });

  it("takes the config or a manifest, not both or neither", async () => {
    // @ts-expect-error
    await expect(sstAppInfra({ ...options, manifest })).rejects.toThrow("either");
    // @ts-expect-error
    await expect(sstAppInfra({ ...rest })).rejects.toThrow("either");
  });

  // The annotation is the check: `yarn typecheck` fails if the config's manifest doesn't type `values`
  it("checks `values` against the config's manifest", async () => {
    // @ts-expect-error
    await sstAppInfra({ ...options, values: { NOT_A_SETTING: "x" } });
    expect(find("Secret")).toHaveLength(1);
  });

  it("checks each of the `values` against its setting's schema", async () => {
    const settings = defineConfig({
      MODE: deployed(z.enum(["async", "sqs"])),
      REGION: deployed(z.enum(["east", "west"])).optional(),
      NAME: deployed(),
    });
    const typed = { ...options, config: defineBallast({ manifest: settings, plugins: [] }) };
    const output = Promise.resolve("known at deploy");
    const stage: string = "production";
    // Written out, computed, or an SST output
    await sstAppInfra({ ...typed, values: { MODE: "sqs", REGION: undefined, NAME: stage } });
    await sstAppInfra({ ...typed, values: { MODE: stage === "production" ? "sqs" : "async", NAME: output } });
    await sstAppInfra({ ...typed, values: { MODE: output, NAME: "name" } });
    expect(find("React")).toHaveLength(3);
    // @ts-expect-error: not one of the enum's values
    await sstAppInfra({ ...typed, values: { MODE: "sqss", NAME: "name" } });
    // @ts-expect-error: not one of the enum's values, on an optional setting
    await sstAppInfra({ ...typed, values: { MODE: "sqs", REGION: "north", NAME: "name" } });
    // @ts-expect-error: any string could be anything
    await sstAppInfra({ ...typed, values: { MODE: stage, NAME: "name" } });
  });
});

describe("sstAppInfra with the sentry plugin", () => {
  it("tags every function, uploads source maps and ships the browser its DSN", async () => {
    vi.stubEnv("SENTRY_RELEASE", "abc123");
    stubSst({ root: fileURLToPath(new URL("./fixtures/plugins-app", import.meta.url)) });
    await sstAppInfra({ ...base, values: { SENTRY_DSN: "dsn" }, config: pluginsConfig });

    const migrator = find("Function", "MigratorFn")[0]!.args;
    expect(migrator.environment).toMatchObject({ SENTRY_ENVIRONMENT: "production", SENTRY_RELEASE: "abc123" });
    expect(migrator.hook.postbuild).toBeTypeOf("function");
    expect(find("React")[0]!.args.environment).toMatchObject({
      VITE_SENTRY_DSN: "dsn",
      VITE_SENTRY_ENVIRONMENT: "production",
      VITE_SENTRY_RELEASE: "abc123",
    });
  });
});

describe("sstAppInfra with the mail plugin", () => {
  it("lets every function and the web app send through SES", async () => {
    stubSst({ root: fileURLToPath(new URL("./fixtures/plugins-app", import.meta.url)) });
    await sstAppInfra({ ...base, values: { SENTRY_DSN: "dsn" }, config: pluginsConfig });

    const ses = { actions: ["ses:SendEmail", "ses:SendRawEmail"], resources: ["*"] };
    expect(find("Function", "MigratorFn")[0]!.args.permissions).toContainEqual(ses);
    expect(find("React")[0]!.args.permissions).toContainEqual(ses);
  });
});

describe("sstAppInfra with the images plugin", () => {
  it("installs sharp in the web function when there are no jobs", async () => {
    stubSst({ root: fileURLToPath(new URL("./fixtures/plugins-app", import.meta.url)) });
    await sstAppInfra({ ...base, values: { SENTRY_DSN: "dsn" }, config: pluginsConfig });
    const server: any = {};
    find("React")[0]!.args.transform.server(server);
    expect(server.nodejs.install).toEqual(["sharp"]);
    expect(find("Function", "MigratorFn")[0]!.args.nodejs.install).toBeUndefined();
  });

  it("installs it in the jobs consumer when there are jobs", async () => {
    await sstAppInfra({
      ...base,
      config: defineBallast({ manifest, plugins: [pgDatabase({ migrator: true }), sqsJobs({ queue: "./app/jobs" }), images()] }),
    });
    expect(subscriptions[0]!.args.nodejs.install).toEqual(["sharp"]);
    const server: any = {};
    find("React")[0]!.args.transform.server(server);
    expect(server.nodejs.install).toBeUndefined();
  });
});

describe("sstAppInfra with a need it doesn't know", () => {
  it("says which plugin has it", async () => {
    const odd = { name: "odd", needs: [{ kind: "teleporter" } as never] };
    await expect(sstAppInfra({ ...base, config: defineBallast({ manifest, plugins: [odd] }) })).rejects.toThrow(
      'The odd plugin needs "teleporter"',
    );
  });
});
