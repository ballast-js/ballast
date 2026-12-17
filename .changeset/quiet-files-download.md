---
"@ballast-js/attachments": patch
---

Take downloads: `contentTypes: "any"`, a `download` option that signs the file's real name into the upload, a per-upload `publicRead`, and the signed headers returned by `createDirectUpload` and sent by `directUpload`. The upload now signs `Content-Type`, so a PUT has to send the type it declared.
