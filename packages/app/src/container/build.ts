/**
 * Builds what a plain Node container runs besides the web server: `release.js`, which runs before new code goes live,
 * and `worker.js`, which consumes jobs and runs sweeps. It writes their sources from what the Ballast config's plugins
 * need, and bundles them with the app's own code. Packages are left to load from `node_modules`.
 */
import type { HandlerSource, Need, QueueConsumerNeed, ReleaseTaskNeed, SchedulesNeed } from "@ballast-js/core/needs";
import type { BallastConfig, BallastPlugin } from "@ballast-js/core/plugin";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { build, runnerImport } from "vite";

import { moduleName, pluginTransforms } from "../pluginTransforms.js";
import { awsSchedule } from "../scheduleExpression.js";

export type BuildContainerOptions = {
  /** The app's root. Defaults to the current directory. */
  root?: string;
  /** The Ballast config, from the root */
  configFile?: string;
  /** Where the built entries go, from the root */
  outDir?: string;
};

/** Where the entries' sources are written, from the root */
const SOURCES = ".ballast/container";

export async function buildContainer({
  root = process.cwd(),
  configFile = "ballast.config.ts",
  outDir = "build/container",
}: BuildContainerOptions = {}) {
  root = path.resolve(root);
  const { module } = await runnerImport<{ default: BallastConfig }>(path.resolve(root, configFile), {
    root,
    configFile: false,
    logLevel: "error",
  });
  const sources = containerSources(root, module.default.plugins ?? []);
  const entries = Object.entries(sources);

  const directory = path.join(root, SOURCES);
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  // Everything here is generated, so the app needn't list it in its own .gitignore
  writeFileSync(path.join(root, ".ballast", ".gitignore"), "*\n");
  for (const [name, source] of entries) writeFileSync(path.join(directory, `${name}.ts`), source);

  if (entries.length > 0) {
    await build({
      root,
      configFile: false,
      logLevel: "warn",
      resolve: { tsconfigPaths: true },
      build: {
        ssr: true,
        outDir,
        emptyOutDir: true,
        sourcemap: true,
        copyPublicDir: false,
        rolldownOptions: {
          input: Object.fromEntries(entries.map(([name]) => [name, path.join(directory, `${name}.ts`)])),
        },
      },
    });
  }
  return { entries: entries.map(([name]) => path.join(outDir, `${name}.js`)) };
}

type NeedOf<K extends Need["kind"]> = Extract<Need, { kind: K }>;

/** The source of each entry the plugins need, by name */
export function containerSources(root: string, plugins: readonly BallastPlugin[]) {
  const releases: ReleaseTaskNeed[] = [];
  const queues: QueueConsumerNeed[] = [];
  const schedules: SchedulesNeed[] = [];
  const locks: NeedOf<"lock">[] = [];

  for (const plugin of plugins) {
    for (const need of plugin.needs ?? []) {
      switch (need.kind) {
        case "releaseTask":
          releases.push(need);
          break;
        case "queueConsumer":
          queues.push(need);
          break;
        case "schedules":
          // The same schedules are refused here as on AWS
          for (const [name, schedule] of Object.entries(need.schedules)) awsSchedule(name, schedule);
          schedules.push(need);
          break;
        case "lock":
          locks.push(need);
          break;
        case "nativePackage":
          break; // Installing the app's dependencies in its image is enough
        default: {
          const { kind } = need as { kind: string };
          throw new Error(`The ${plugin.name} plugin needs "${kind}", which a container build can't provide`);
        }
      }
    }
  }

  const jobModules = plugins.flatMap((plugin) => plugin.jobModules ?? []);
  if (jobModules.length > 0 && queues.length === 0) {
    const names = plugins.filter((plugin) => plugin.jobModules?.length).map((plugin) => `the ${plugin.name} plugin`);
    throw new Error(`${names.join(" and ")} defines background jobs: list a jobs plugin, such as sqsJobs() or pgBossJobs(), in ballast.config.ts`);
  }

  const sources: { release?: string; worker?: string } = {};

  const tasks = [...releases.map((need) => need.node), ...queues.flatMap((need) => need.release ?? [])];
  if (tasks.length > 0) {
    sources.release = entry(
      root,
      plugins,
      tasks,
      tasks.map((task) => `await run(${task.expression});`),
    );
  }

  const sweeps = schedules.flatMap((need) =>
    Object.entries(need.schedules).map(([name, schedule]) => ({
      name,
      schedule,
      module: `./${need.handlerDir.replace(/^\.\//, "")}/${name}`,
    })),
  );

  if (queues.length > 0 || sweeps.length > 0) {
    // Without sweeps there's nothing to lock
    const lock = sweeps.length > 0 ? locks[0] : undefined;
    if (sweeps.length > 0 && !lock) {
      console.warn("Nothing provides a lock, so every worker runs every sweep: run one worker, or on Postgres list the pgDatabase() plugin");
    }
    sources.worker = entry(
      root,
      plugins,
      [
        ...queues.map((need) => need.node),
        ...(lock ? [lock.node] : []),
        {
          imports: [
            { names: "{ runWorker }", from: "@ballast-js/app/worker" },
            ...(queues.length ? jobModules.map((from) => ({ from })) : []),
            ...sweeps.map(({ module: from }, i) => ({ names: `{ handler as sweep${i} }`, from })),
          ],
        },
      ],
      [
        "await run(() =>",
        "  runWorker({",
        `    consumers: [${queues.map((need) => need.node.expression).join(", ")}],`,
        "    sweeps: [",
        ...sweeps.map(
          ({ name, schedule }, i) =>
            `      { name: ${JSON.stringify(name)}, schedule: ${JSON.stringify(schedule)}, run: () => run(sweep${i}) },`,
        ),
        "    ],",
        ...(lock ? [`    lock: ${lock.node.expression},`] : []),
        "  }),",
        ");",
      ],
    );
  }

  return sources;
}

/**
 * An entry's source. `run` calls what it's given with the plugins' transforms applied, which is how what it throws gets
 * reported.
 */
function entry(
  root: string,
  plugins: readonly BallastPlugin[],
  sources: (Pick<HandlerSource, "imports"> & { usesErrors?: boolean })[],
  body: string[],
) {
  const directory = path.join(root, SOURCES);
  const transforms = pluginTransforms(root, directory, plugins);
  const imports = sources.flatMap((source) =>
    source.imports.map(
      ({ names, from }) => `import ${names ? `${names} from ` : ""}${moduleName(root, directory, from)};`,
    ),
  );

  return `${[
    "// Generated by ballast-container. Don't edit it.",
    ...new Set(imports),
    ...transforms.imports,
    "",
    ...transforms.setup,
    ...(sources.some((source) => source.usesErrors) ? [transforms.errors] : []),
    transforms.wrap("const run", "(task) => task()"),
    "",
    ...body,
  ].join("\n")}\n`;
}
