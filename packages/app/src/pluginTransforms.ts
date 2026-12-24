/** The source of a generated module that applies plugins' `lambda` transforms to the functions it runs */
import type { BallastPlugin } from "@ballast-js/core/plugin";
import path from "node:path";

/** A module starting with `.` is from the app's root, but the generated file isn't in it */
export function moduleName(root: string, directory: string, module: string) {
  return JSON.stringify(
    module.startsWith(".") ? path.relative(directory, path.resolve(root, module)).split(path.sep).join("/") : module,
  );
}

export function pluginTransforms(root: string, directory: string, plugins: readonly BallastPlugin[]) {
  const from = (module: string) => moduleName(root, directory, module);
  const lambda = plugins.flatMap((plugin) => plugin.lambda ?? []);
  const factories = lambda.map((ref, i) => {
    const argument = ref.options ? `options${i}` : (JSON.stringify(ref.args) ?? "");
    return `factory${i}(${argument})`;
  });

  return {
    imports: lambda.flatMap((ref, i) => [
      `import factory${i} from ${from(ref.module)};`,
      ...(ref.options ? [`import options${i} from ${from(ref.options)};`] : []),
    ]),
    /** Lines that set up what `wrap`'s result, and `ballastErrors`, use */
    setup: lambda.length ? [`const plugins = [${factories.join(", ")}];`] : [],
    /** The app's error reporter, as a plugin gives it, as `ballastErrors` */
    errors: `const ballastErrors = ${lambda.length ? "plugins.flatMap((plugin) => plugin.errors ?? [])[0]" : "undefined"};`,
    /** A statement declaring `name` as `expression`, with the plugins' transforms applied */
    wrap: (declaration: string, expression: string) =>
      lambda.length
        ? [
            `${declaration} = plugins`,
            "  .flatMap((plugin) => plugin.handler ?? [])",
            `  .reduce((handler, transform) => transform(handler), ${expression});`,
          ].join("\n")
        : `${declaration} = ${expression};`,
  };
}
