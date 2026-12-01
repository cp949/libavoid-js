---
"@cp949/libavoid-js": minor
---

Detect wasm module aborts and recover from them.

- `Avoid.abortReason` is `undefined` while the module works and holds the abort message once it aborted.
- `AvoidLib.onAbort` is called once with the abort message. After an abort `AvoidLib.avoidLib` is `undefined`, `AvoidLib.getInstance()` throws an `Error` with the reason, and `AvoidLib.load()` creates a new module. Without an argument it uses the `wasm` of the module that aborted.
- New `createAvoidLib({ wasm, onAbort })` creates an independent module on every call. An abort of one module leaves the others usable.
- `onAbort` is not called when loading fails; `load()` and `createAvoidLib()` reject instead.
- After an abort, `delete()` and `[Symbol.dispose]()` of every object and `Router.deleteShape()`, `deleteJunction()` and `deleteConnector()` no longer throw `program has already aborted!`. They mark the objects as deleted without calling into the module, so cleanup in `finally` or with `using` keeps the original error.
- A second `AvoidLib.load()` no longer logs to the console. With a `wasm` different from the one the current module was loaded with, it rejects with an `Error` instead of ignoring the argument.
