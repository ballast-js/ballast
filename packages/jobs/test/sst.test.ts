import { beforeEach, describe, expect, it, vi } from "vitest";
import { jobsQueueInfra } from "../src/sst.js";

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
  vi.stubGlobal("sst", { aws: { Queue } });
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

  it("passes resource options on to the consumer", () => {
    const consumerOpts = { dependsOn: [] };
    jobsQueueInfra("Jobs").subscribe({ handler: "h" }, consumerOpts);
    expect(subscriptions[0]?.[2]).toBe(consumerOpts);
  });
});
