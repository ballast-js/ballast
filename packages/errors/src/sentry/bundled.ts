/**
 * The app's `init` options, for a server bundled into one file, as a Lambda's is.
 *
 * Sentry's `init` tries to hook libraries as Node loads them. A bundle has nothing left to load, and lacks the files the
 * hook needs, so it only logs a warning. Instrumentation added at build time is unaffected. The app's options win.
 */
export function forBundledServer(init: Record<string, unknown>): Record<string, unknown> {
  return { enableRuntimeChannelInjection: false, ...init };
}
