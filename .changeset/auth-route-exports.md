---
"@ballast-js/auth": patch
---

Show `betterAuthRoute` with `loader` and `action` exported separately. The destructured form in the README fails React
Router's production build with ``Cannot remove destructured export "loader"``.
