import { PassThrough, type Writable } from "node:stream";

import { createReadableStreamFromReadable } from "@react-router/node";
import { isbot } from "isbot";
import { createElement } from "react";
import type { RenderToPipeableStreamOptions } from "react-dom/server";
import { renderToPipeableStream } from "react-dom/server";
import type { EntryContext, RouterContextProvider } from "react-router";
import { ServerRouter } from "react-router";
import type { HandleRequestOptions } from "@ballast-js/core/server";

/**
 * React Router's default `entry.server` request handler: streams the page, waits for all of it for bots (so search engines
 * get the content, not the start of the page), and aborts a render that runs past `streamTimeout`.
 */
export function createHandleRequest({
  streamTimeout,
  intercept,
}: HandleRequestOptions) {
  function renderRequest(
    request: Request,
    responseStatusCode: number,
    responseHeaders: Headers,
    routerContext: EntryContext,
  ) {
    return new Promise<Response>((resolve, reject) => {
      let shellRendered = false;
      const userAgent = request.headers.get("user-agent");

      // SPA mode renders wait for all of it too
      // https://react.dev/reference/react-dom/server/renderToPipeableStream#waiting-for-all-content-to-load-for-crawlers-and-static-generation
      const readyOption: keyof RenderToPipeableStreamOptions =
        (userAgent && isbot(userAgent)) || routerContext.isSpaMode
          ? "onAllReady"
          : "onShellReady";

      // Abort the rendering stream after the `streamTimeout` so it has time to flush down the rejected boundaries
      let timeoutId: ReturnType<typeof setTimeout> | undefined = setTimeout(
        () => abort(),
        streamTimeout + 1000,
      );

      const { pipe, abort } = renderToPipeableStream(
        createElement(ServerRouter, {
          context: routerContext,
          url: request.url,
        }),
        {
          [readyOption]() {
            shellRendered = true;
            const body = new PassThrough({
              final(callback) {
                // Clear the timeout to prevent retaining the closure and memory leak
                clearTimeout(timeoutId);
                timeoutId = undefined;
                callback();
              },
            });
            const stream = createReadableStreamFromReadable(body);

            responseHeaders.set("Content-Type", "text/html");

            pipe(intercept ? intercept(body) : body);

            resolve(
              new Response(stream, {
                headers: responseHeaders,
                status: responseStatusCode,
              }),
            );
          },
          onShellError(error: unknown) {
            reject(error);
          },
          onError(error: unknown) {
            responseStatusCode = 500;
            // Log errors from streaming after the shell has gone out. Errors rendering the shell itself reject, and are
            // reported by handleError.
            if (shellRendered) {
              console.error(error);
            }
          },
        },
      );
    });
  }

  return async function handleRequest(
    request: Request,
    responseStatusCode: number,
    responseHeaders: Headers,
    routerContext: EntryContext,
    loadContext: RouterContextProvider,
  ) {
    // https://httpwg.org/specs/rfc9110.html#HEAD
    if (request.method.toUpperCase() === "HEAD") {
      return new Response(null, {
        status: responseStatusCode,
        headers: responseHeaders,
      });
    }
    return renderRequest(
      request,
      responseStatusCode,
      responseHeaders,
      routerContext,
    );
  };
}
