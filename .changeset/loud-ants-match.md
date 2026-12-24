---
"@ballast-js/config": minor
"@ballast-js/app": patch
---

`sst.config.ts` type-checks each of `appInfra`'s and `configInfra`'s `values` against its setting's schema, so a value outside a `z.enum` fails `tsc`. **Breaking for the type-check:** a plain `string` is no longer accepted for a setting with a narrower type. Pass one of its values, narrowing a variable first. SST outputs are accepted as before.
