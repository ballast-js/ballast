---
"@ballast-js/app": minor
"@ballast-js/attachments": minor
"@ballast-js/core": minor
"@ballast-js/jobs": minor
---

Attachments can define the image resizing job itself. Give `createAttachments` your job queue and work claims, and it queues the job on each attach, so the app needs no job of its own:

```ts
export const files = createAttachments({ db, tables, definitions, store, variants: { queue: jobs, claims: workClaims } });
```

Name that module in `images({ attachments: "./app/lib/attachments.server" })`, so that the jobs consumer imports it. A plugin can do the same for its own jobs with `jobModules`.

Apps that move to it delete their variants job and `onAttached` hook. The job keeps the name `generateBlobVariants`, so an app whose job had that name doesn't lose messages that are queued during the deploy.
