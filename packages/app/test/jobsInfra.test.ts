import { beforeEach, describe, expect, it, vi } from "vitest";
import { jobs } from "@ballast-js/jobs/plugin";
import { jobsQueueInfra, sweepResourceName, sweepsInfra } from "../src/aws/jobsInfra.js";

type Call = { type: string; name: string; args: any; opts: unknown };
let created: Call[];
let subscriptions: unknown[][];

beforeEach(() => {
  created = [];
  subscriptions = [];
  class Queue {
    arn: string;
    url: string;
    nodes: { queue: { name: string } };
    constructor(name: string, args: unknown, opts: unknown) {
      created.push({ type: "Queue", name, args, opts });
      this.arn = `arn:${name}`;
      this.url = `url:${name}`;
      this.nodes = { queue: { name: `physical-${name}` } };
    }
    subscribe(...args: unknown[]) {
      subscriptions.push(args);
    }
  }
  class MetricAlarm {
    constructor(name: string, args: unknown, opts: unknown) {
      created.push({ type: "MetricAlarm", name, args, opts });
    }
  }
  class CronV2 {
    constructor(name: string, args: unknown, opts: unknown) {
      created.push({ type: "CronV2", name, args, opts });
    }
  }
  vi.stubGlobal("sst", { aws: { Queue, CronV2 } });
  vi.stubGlobal("aws", { cloudwatch: { MetricAlarm } });
  vi.stubGlobal("$app", { name: "app", stage: "production" });
});

describe("jobsQueueInfra", () => {
  // The resource names are what SST and Pulumi identify resources by: renaming one replaces it in a deployed app.
  it("creates the queues with the names apps already use", () => {
    const opts = { provider: "p" } as never;
    jobsQueueInfra("Jobs", { alarmTopicArn: "arn:topic", opts });
    expect(created.map((c) => [c.type, c.name, c.opts])).toEqual([
      ["Queue", "JobsDLQ", opts],
      ["Queue", "Jobs", opts],
      ["MetricAlarm", "JobsDlqNotEmpty", opts],
    ]);
    expect(created[1]?.args).toEqual({ visibilityTimeout: "6 minutes", dlq: "arn:JobsDLQ" });
    expect(created[2]?.args).toMatchObject({
      name: "app-production-JobsDlqNotEmpty",
      dimensions: { QueueName: "physical-JobsDLQ" },
      alarmActions: ["arn:topic"],
      okActions: ["arn:topic"],
    });
  });

  it("creates no alarm without a topic", () => {
    jobsQueueInfra("Jobs");
    expect(created.map((c) => c.type)).toEqual(["Queue", "Queue"]);
  });

  it("subscribes with partial batch responses and the timeout the queue was sized for", () => {
    jobsQueueInfra("Jobs", { consumerTimeoutMinutes: 2 }).subscribe({ handler: "h", memory: "1024 MB" });
    expect(created[1]?.args.visibilityTimeout).toBe("12 minutes");
    expect(subscriptions).toEqual([
      [{ handler: "h", memory: "1024 MB", timeout: "2 minutes" }, { batch: { partialResponses: true } }, undefined],
    ]);
  });

  it("limits how many consumers run at once", () => {
    jobsQueueInfra("Jobs", { maximumConcurrency: 5 }).subscribe({ handler: "h" });
    expect(subscriptions[0]?.[1]).toEqual({
      batch: { partialResponses: true },
      transform: { eventSourceMapping: { scalingConfig: { maximumConcurrency: 5 } } },
    });
  });

  it("sets how many messages each consumer takes", () => {
    jobsQueueInfra("Jobs", { batchSize: 3 }).subscribe({ handler: "h" });
    expect(subscriptions[0]?.[1]).toEqual({ batch: { size: 3, partialResponses: true } });
    expect(() => jobsQueueInfra("Other", { batchSize: 11 })).toThrow("from 1 to 10");
  });

  it.each([1, 1001, 2.5])("won't take a maximumConcurrency of %s, before creating anything", (maximumConcurrency) => {
    expect(() => jobsQueueInfra("Jobs", { maximumConcurrency })).toThrow("maximumConcurrency");
    expect(created).toEqual([]);
  });

  it("passes resource options on to the consumer", () => {
    const consumerOpts = { dependsOn: [] };
    jobsQueueInfra("Jobs").subscribe({ handler: "h" }, consumerOpts);
    expect(subscriptions[0]?.[2]).toBe(consumerOpts);
  });
});

describe("sweepsInfra", () => {
  it("creates nothing when one schedule can't be translated", () => {
    expect(() =>
      sweepsInfra({ fine: { every: "1 day" }, broken: { cron: "0 0 1 * 1" } }, { handlerDir: "app/handlers" }),
    ).toThrow('Sweep "broken"');
    expect(created).toEqual([]);
  });

  it("creates a cron per sweep, with its handler and the shared settings", () => {
    const opts = { dependsOn: [] };
    sweepsInfra(
      { "expire-checkout-holds": { every: "5 minutes" }, "prune-claims": { cron: "0 14 * * 1" } },
      { handlerDir: "app/handlers", function: { memory: "256 MB" }, opts },
    );
    expect(created.map((c) => [c.name, c.args, c.opts])).toEqual([
      [
        "ExpireCheckoutHolds",
        { schedule: "rate(5 minutes)", function: { memory: "256 MB", handler: "app/handlers/expire-checkout-holds.handler" } },
        opts,
      ],
      [
        "PruneClaims",
        { schedule: "cron(0 14 ? * MON *)", function: { memory: "256 MB", handler: "app/handlers/prune-claims.handler" } },
        opts,
      ],
    ]);
  });
});

describe("sweepResourceName", () => {
  it("makes a resource name from a sweep's", () => {
    expect(sweepResourceName("expire-checkout-holds")).toBe("ExpireCheckoutHolds");
    expect(sweepResourceName("purge-unattached-blobs")).toBe("PurgeUnattachedBlobs");
  });
});

describe("jobs()", () => {
  it.each(["name", "maximumConcurrency", "consumerTimeoutMinutes"])("refuses %s, which has moved", (option) => {
    expect(() => jobs({ queue: "./app/jobs", [option]: 1 })).toThrow(`no longer takes ${option}`);
  });
});
