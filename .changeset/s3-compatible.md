---
"@ballast-js/attachments": patch
---

`s3Store` works with S3-compatible services such as Cloudflare R2: it takes an `endpoint`, `forcePathStyle` and
`acls: false`. It also takes a `publicBaseUrl`, to serve files through a CDN or your own domain. Without these, nothing
changes.
