---
"@ballast-js/app": minor
---

`appInfra` now answers 404 at CloudFront to any path with a dot-file or dot-folder, such as `/.env` or `/.git/config`, except under `/.well-known/`. If your app serves such a path, set `web.blockDotPaths: false`. Sites served through a `Router` are unchanged.
