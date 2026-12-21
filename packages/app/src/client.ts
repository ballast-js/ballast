import type { AppClientOptions } from "@ballast-js/core/client";
import { applyTransformList } from "@ballast-js/core/transforms";
import { createElement, startTransition, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { HydratedRouter } from "react-router/dom";

/**
 * Everything `entry.client.tsx` needs besides the app's own imports:
 *
 * ```tsx
 * appClient({ sentry: { sdk: Sentry, env: import.meta.env } }).hydrate();
 * ```
 *
 * Sentry starts before hydrating, so errors on the first render are reported too, and routine errors (404s) are
 * skipped, as they are on the server.
 */
export function appClient({ transforms }: AppClientOptions = {}) {
  const onError = applyTransformList(undefined, transforms?.onError);

  return {
    onError,
    hydrate() {
      startTransition(() => {
        hydrateRoot(
          document,
          createElement(
            StrictMode,
            null,
            createElement(HydratedRouter, {
              onError,
              instrumentations: applyTransformList(
                [],
                transforms?.instrumentations,
              ),
            }),
          ),
        );
      });
    },
  };
}
