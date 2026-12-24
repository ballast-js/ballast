import type { BallastPlugin } from "@ballast-js/core/plugin";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { writeHandler } from "../src/aws/handlers.js";

const source = {
  imports: [
    { names: "{ createSqsConsumer }", from: "@ballast-js/jobs/sqs" },
    { names: "{ jobs }", from: "./app/jobs" },
  ],
  expression: "createSqsConsumer(jobs)",
};

function write(plugins: BallastPlugin[]) {
  const root = mkdtempSync(path.join(tmpdir(), "ballast-"));
  const handler = writeHandler(root, "jobs", source, plugins);
  const read = (file: string) => readFileSync(path.join(root, ".ballast", file), "utf8");
  return { handler, code: read("jobs.ts"), gitignore: read(".gitignore") };
}

describe("writeHandler", () => {
  it("writes a handler that git ignores, with the app's modules found from there", () => {
    const { handler, code, gitignore } = write([]);
    expect(handler).toBe(".ballast/jobs.handler");
    expect(gitignore).toBe("*\n");
    expect(code).toContain('import { createSqsConsumer } from "@ballast-js/jobs/sqs";');
    expect(code).toContain('import { jobs } from "../app/jobs";');
    expect(code).toContain("export const handler = createSqsConsumer(jobs);");
  });

  it("wraps it in the plugins' lambda transforms, in their order", () => {
    const { code } = write([
      { name: "a", lambda: { module: "pkg/lambda", options: "./app/a" } },
      { name: "b", lambda: { module: "./app/b", args: { level: 1 } } },
      { name: "c" },
    ]);
    expect(code).toContain('import factory0 from "pkg/lambda";\nimport options0 from "../app/a";');
    expect(code).toContain('import factory1 from "../app/b";');
    expect(code).toContain('const plugins = [factory0(options0), factory1({"level":1})];');
    expect(code).toContain("transform(handler), createSqsConsumer(jobs));");
  });
});
