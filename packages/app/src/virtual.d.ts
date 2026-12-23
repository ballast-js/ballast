// The modules `ballast()` generates in `vite.config.ts`. Add `@ballast-js/app/virtual` to your tsconfig's `types`.
declare module "virtual:ballast/client" {
  const transforms: import("@ballast-js/core/client").AppClientTransforms;
  export default transforms;
}

declare module "virtual:ballast/server" {
  const transforms: import("@ballast-js/core/server").AppServerTransforms;
  export default transforms;
}

/** The plugins' middleware, for the root route: `export const middleware = [...ballastMiddleware]` */
declare module "virtual:ballast/middleware" {
  const middleware: import("react-router").MiddlewareFunction<Response>[];
  export default middleware;
}
