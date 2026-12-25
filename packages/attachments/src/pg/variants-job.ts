/** The background job that makes image variants, defined on the app's own queue */
import { createPgImageVariants, type PgImagesConfig } from "./images.js";

/** The part of a `JobQueue` from `@ballast-js/jobs` that's used */
export type VariantsQueue = {
  defineJob: (definition: {
    name: string;
    handler: (payload: { blobId: number }) => Promise<void>;
  }) => { perform: (payload: { blobId: number }) => Promise<void> };
};

/** The part of `createPgWorkClaims` from `@ballast-js/jobs/pg/claims` that's used */
export type VariantsClaims = {
  processClaimed: (work: {
    scope: string;
    items: number[];
    keyOf: (blobId: number) => string;
    act: (blobId: number) => Promise<void>;
    now: Date;
    leaseMs: number;
    keepWhenDone: boolean;
  }) => Promise<unknown>;
};

export type VariantsOptions = {
  /** The app's job queue. The resizing job is defined on it. */
  queue: VariantsQueue;
  /** From `createPgWorkClaims`: only one run works on a file at a time */
  claims: VariantsClaims;
  /**
   * How long a run holds its claim, in case it dies. Longer than the consumer's timeout, and shorter than the queue's
   * redelivery. Default: 2 minutes, for a 1-minute consumer.
   */
  leaseMs?: number;
};

export function defineVariantsJob(config: PgImagesConfig, { queue, claims, leaseMs = 2 * 60 * 1000 }: VariantsOptions) {
  const { generateVariants } = createPgImageVariants(config);

  return queue.defineJob({
    name: "generateBlobVariants",
    // Two runs for one blob would both see it unfinished and both make the variants. The claim is only a lock, given up
    // when the run ends: the variants themselves say whether it's done.
    async handler({ blobId }) {
      await claims.processClaimed({
        scope: "generate-blob-variants",
        items: [blobId],
        keyOf: String,
        act: (id) => generateVariants(id),
        now: new Date(),
        leaseMs,
        keepWhenDone: false,
      });
    },
  });
}
