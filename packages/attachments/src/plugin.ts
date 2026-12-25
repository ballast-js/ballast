import type { BallastPlugin } from "@ballast-js/core/plugin";

export type ImagesPluginOptions = {
  /**
   * The app module that calls `createPgAttachments` with `variants`, so that the jobs consumer has the resizing job.
   * A path starting with `.` is from the app's root. Needs the `sqsJobs()` plugin.
   */
  attachments?: string;
};

/** For `ballast.config.ts`: the app makes image variants, so `sstAppInfra` installs sharp where they're made */
export function images({ attachments }: ImagesPluginOptions = {}): BallastPlugin {
  return {
    name: "images",
    needs: [{ kind: "nativePackage", package: "sharp", usedBy: "jobs" }],
    ...(attachments ? { jobModules: [attachments] } : {}),
  };
}
