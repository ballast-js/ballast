---
"@ballast-js/config": patch
"@ballast-js/app": patch
---

`sst.config.ts` type-checks each of `appInfra`'s and `configInfra`'s `values` against its setting's schema, so a value outside a `z.enum` fails `tsc`. SST outputs are accepted as before. A plain `string` is no longer accepted for a setting with a narrower type, even if it always holds a valid value: narrow the variable's type if `tsc` reports one.
