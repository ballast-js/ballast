import type { AppClientOptions } from "@ballast-js/core/client";
import { applyTransformList } from "@ballast-js/core/transforms";
import { createElement, startTransition, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { HydratedRouter } from "react-router/dom";

/**
 * Everything `entry.client.tsx` needs besides the app's own imports:
 *
 * ```tsx
 * appClient().hydrate();
 * ```
 *
 * `transforms` adjust what this builds, and run before hydrating. To report to Sentry, wrap the options in
 * `sentryAppClientOptionsTransform` from `@ballast-js/errors/sentry/client`.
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
