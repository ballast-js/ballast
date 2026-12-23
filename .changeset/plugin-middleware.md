---
"@ballast-js/app": patch
"@ballast-js/core": patch
---

Plugins can add middleware to the root route. `ballast()` generates `virtual:ballast/middleware`, the plugins' middleware in the order they're listed, for the root route to spread into its `middleware` export.
