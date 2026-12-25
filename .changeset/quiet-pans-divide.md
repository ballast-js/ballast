---
"@ballast-js/attachments": patch
---

Variants of files with the same name in different folders no longer share a storage key, which overwrote one with the other and failed the job. Keys made by `newUploadKey` name their variants as before; for any other key, the variant's key now includes all of it. Variants already made stay where they are, and missing ones are made the next time they're queued.
