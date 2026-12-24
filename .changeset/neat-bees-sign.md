---
"@ballast-js/attachments": patch
---

Presigned uploads no longer carry a checksum of an empty body when the S3 endpoint comes from `AWS_ENDPOINT_URL_S3` rather than `s3Store`'s `endpoint`, which made some services answer `BadDigest`.
