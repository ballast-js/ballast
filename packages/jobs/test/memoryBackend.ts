import type { JobBackend, JobConsumerFactory, JobMessage, JobWorker } from "../src/index.js";

type Message = { body: string; availableAt: number; attempts: number };

export type MemoryBackendOptions = {
  /** How many messages a worker takes at once */
  batchSize?: number;
  /** How many times a message is run before it's set aside */
  maxAttempts?: number;
};

/**
 * A `JobBackend` with no AWS in it, to show that the interface works for a worker that fetches its messages. The queue
 * lives in this process's memory, so it's only good for tests.
 */
export function memoryBackend({ batchSize = 10, maxAttempts = 3 }: MemoryBackendOptions = {}) {
  const waiting: Message[] = [];
  const deadLetters: string[] = [];
  const idle = new Set<() => void>();
  const wake = () => idle.forEach((resume) => resume());

  /** Removes and returns the messages that are due. */
  function receive() {
    const batch: Message[] = [];
    for (let i = 0; i < waiting.length && batch.length < batchSize; ) {
      if (waiting[i]!.availableAt <= Date.now()) batch.push(...waiting.splice(i, 1));
      else i++;
    }
    return batch;
  }

  /** Waits until a message is due, one is sent, or the worker is stopped. */
  async function sleep() {
    let resume!: () => void;
    const woken = new Promise<void>((resolve) => (resume = resolve));
    idle.add(resume);
    const next = Math.min(...waiting.map((m) => m.availableAt));
    const timer = Number.isFinite(next) ? setTimeout(resume, next - Date.now()) : undefined;
    await woken;
    clearTimeout(timer);
    idle.delete(resume);
  }

  const createConsumer: JobConsumerFactory<JobWorker> = (queue) => {
    queue.assertUniqueNames();
    let stopping = false;
    let running: Promise<void> | undefined;

    async function work() {
      while (!stopping) {
        const batch = receive();
        if (batch.length === 0) {
          await sleep();
          continue;
        }
        const runMessage = queue.startBatch();
        await Promise.all(
          batch.map(async (message) => {
            try {
              await runMessage(() => JSON.parse(message.body) as JobMessage);
            } catch {
              // The queue has reported it.
              const attempts = message.attempts + 1;
              if (attempts < maxAttempts) waiting.push({ ...message, attempts });
              else deadLetters.push(message.body);
            }
          }),
        );
      }
    }

    return {
      async start() {
        if (running) return;
        stopping = false;
        running = work();
      },
      async stop() {
        stopping = true;
        wake();
        await running;
        running = undefined;
      },
    };
  };

  return {
    adapter: {
      async perform({ jobName, payload, delaySeconds = 0 }) {
        const message: JobMessage = { jobName, payload };
        waiting.push({ body: JSON.stringify(message), availableAt: Date.now() + delaySeconds * 1000, attempts: 0 });
        wake();
      },
    },
    createConsumer,
    /** Puts a raw message on the queue, as something other than the sender might. */
    push(body: string) {
      waiting.push({ body, availableAt: Date.now(), attempts: 0 });
      wake();
    },
    deadLetters,
    waitingCount: () => waiting.length,
  } satisfies JobBackend<JobWorker> & Record<string, unknown>;
}
