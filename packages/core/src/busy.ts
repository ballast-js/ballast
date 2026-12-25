/** Whether this, or what caused it, is SQLite saying another connection holds the write lock */
function isBusy(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return ("code" in error && String(error.code).startsWith("SQLITE_BUSY")) || isBusy(error.cause);
}

/**
 * Runs a write on SQLite again while another transaction holds the write lock. A busy timeout can't do it for a
 * database in a file, used through libSQL: the driver waits without yielding, so a transaction in the same process
 * could never finish. `run` must be safe to repeat after a busy failure: one statement, or one whole transaction.
 */
export async function retryWhileBusy<T>(run: () => PromiseLike<T>, { timeoutMs = 5000 } = {}): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (!isBusy(error) || Date.now() >= deadline) throw error;
      // Jittered, so that those waiting don't all try again together
      await new Promise((resolve) => setTimeout(resolve, Math.min(attempt * 5, 100) * Math.random()));
    }
  }
}
