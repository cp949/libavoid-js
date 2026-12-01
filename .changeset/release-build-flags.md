---
"@cp949/libavoid-js": patch
---

Release builds of the wasm module no longer set `EXIT_RUNTIME=1`. The module never exits, and abort handling and error messages are unchanged.
