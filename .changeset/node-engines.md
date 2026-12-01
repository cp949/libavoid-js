---
"@cp949/libavoid-js": minor
---

Declare `engines.node` as `>=22`. Package managers may warn about, or refuse, installation on an older Node.js.

The README now states the minimum versions that the generated WebAssembly glue enforces: Chrome 95, Firefox 100, Safari 15.4 and Node.js 18.3.0. Earlier documentation said Chrome 93 and Firefox 92, but the glue throws on those versions. CI is configured to run the browser tests in the Chromium, Firefox and WebKit builds from Playwright. A WebKit run is not a Safari run.
