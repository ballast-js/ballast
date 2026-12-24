import { beforeEach, describe, expect, it, vi } from "vitest";
import { databaseMigratorInfra } from "../src/aws/migrator.js";

type Call = { type: string; name: string; args: any; opts: unknown };
let created: Call[];

beforeEach(() => {
  created = [];
  class Function {
    name: string;
    constructor(name: string, args: unknown, opts: unknown) {
      created.push({ type: "Function", name, args, opts });
      this.name = `physical-${name}`;
    }
  }
  class Invocation {
    constructor(name: string, args: unknown, opts: unknown) {
      created.push({ type: "Invocation", name, args, opts });
    }
  }
  vi.stubGlobal("sst", { aws: { Function } });
  vi.stubGlobal("aws", { lambda: { Invocation } });
});

describe("databaseMigratorInfra", () => {
  // The resource names are what SST and Pulumi identify resources by: renaming one replaces it in a deployed app.
  it("creates and invokes the function under the names apps already use", () => {
    const opts = { provider: "p" } as never;
    const result = databaseMigratorInfra({ handler: "h", runtime: "nodejs22.x" }, { opts });
    expect(created.map((c) => [c.type, c.name, c.opts])).toEqual([
      ["Function", "MigratorFn", opts],
      ["Invocation", "MigratorInvocation", opts],
    ]);
    expect(created[0]?.args).toEqual({
      handler: "h",
      runtime: "nodejs22.x",
      timeout: "10 minutes",
      copyFiles: [{ from: "drizzle", to: "./drizzle" }],
    });
    expect(created[1]?.args.functionName).toBe("physical-MigratorFn");
    expect(JSON.parse(created[1]?.args.input)).toHaveProperty("now");
    expect(result.invocation).toBeDefined();
  });

  it("adds the migrations to other copied files without listing them twice", () => {
    databaseMigratorInfra({
      handler: "h",
      copyFiles: [{ from: "ca.pem", to: "./ca.pem" }, { from: "drizzle", to: "./drizzle" }],
    });
    expect(created[0]?.args.copyFiles).toEqual([
      { from: "ca.pem", to: "./ca.pem" },
      { from: "drizzle", to: "./drizzle" },
    ]);
  });

  it("copies a migrations folder kept elsewhere", () => {
    databaseMigratorInfra({ handler: "h" }, { migrationsFolder: "./db/migrations" });
    expect(created[0]?.args.copyFiles).toEqual([{ from: "./db/migrations", to: "./db/migrations" }]);
  });
});
