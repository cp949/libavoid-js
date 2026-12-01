# Troubleshooting

## The wasm file is not found

`AvoidLib.load()` looks for `libavoid.wasm` next to the JS file that loads it.
If your bundler or server puts the wasm somewhere else, pass its URL:

```js
await AvoidLib.load('/assets/libavoid.wasm');
```

The file to serve is `node_modules/@cp949/libavoid-js/dist/libavoid.wasm`.

In a browser build where you call `AvoidLib.load()` without an argument:

- **webpack 5:** emits the wasm as an asset; no configuration is needed.
- **Vite:** `vite build` emits the wasm as an asset; no configuration is needed.
- **esbuild:** does not emit the wasm. With `format: "esm"`, copy the file that `@cp949/libavoid-js/libavoid.wasm` resolves to into the folder of the output JS file, and keep the name `libavoid.wasm`. Load the output JS with `<script type="module">`: it uses `import.meta.url` to find the wasm.

## `RuntimeError: Aborted(CompileError: WebAssembly.instantiate(): expected magic word ...`

The `libavoid.wasm` the browser received is not a valid wasm file, typically an
HTML error page or a file mangled by a dev server. Check in the Network tab of
the browser that it is downloaded without errors and that its size is the same
as that of the [libavoid.wasm file](https://github.com/cp949/libavoid-js/blob/master/packages/libavoid-js/dist/libavoid.wasm).

## WebAssembly may not be compiled

`AvoidLib.load()` fails with
`RuntimeError: Aborted(CompileError: WebAssembly.instantiate(): Wasm code generation disallowed by embedder)`
or, in a browser, a `CompileError` that refers to the Content Security Policy.
The environment does not allow compiling WebAssembly:

- **Content Security Policy:** add `'wasm-unsafe-eval'` to its `script-src`
  directive. It allows compiling WebAssembly, not `eval()` of JavaScript.
- **A runtime that does not allow compiling WebAssembly, but compiles the
  `.wasm` files you import:** import `@cp949/libavoid-js/libavoid.wasm` and pass the
  `WebAssembly.Module` you get to `load()`, which then only instantiates it:

  ```js
  import wasmModule from "@cp949/libavoid-js/libavoid.wasm";
  import { AvoidLib } from "@cp949/libavoid-js";

  await AvoidLib.load(wasmModule);
  ```

  If TypeScript reports `Cannot find module '@cp949/libavoid-js/libavoid.wasm'` and
  your runtime's types do not declare `.wasm` imports, declare them yourself:

  ```ts
  declare module "*.wasm" {
    const module: WebAssembly.Module;
    export default module;
  }
  ```

## `Avoid library should be initialized before using`

`AvoidLib.getInstance()` was called before
`await AvoidLib.load()` finished.

## `Error: program has already aborted!`

The wasm module aborted: the C++ code hit a fatal error, such as a failed
assertion, and printed `Aborted(...)` with the reason to the console. Every
later call into that module throws this error, and its routers and handles are
lost. The API rejects the arguments known to abort the module, so please
report an abort with its reason in GitHub Issues.

To detect an abort and continue with a new module:

```js
AvoidLib.onAbort = (reason) => {
  console.error("libavoid aborted:", reason);
};

// Later, e.g. when a call has thrown:
if (AvoidLib.avoidLib === undefined) {
  await AvoidLib.load(); // creates a new module with the same wasm; rebuild your routers on it
}
```

- After an abort `AvoidLib.avoidLib` is `undefined`, and
  `AvoidLib.getInstance()` throws an `Error` with the reason until
  `AvoidLib.load()` has created a new module. Without an argument, `load()`
  uses the `wasm` of the module that aborted; with one, it uses that `wasm`.
- `Avoid.abortReason` of the aborted module holds the reason; it is
  `undefined` while the module works.
- Deleting does not throw after an abort: `delete()`, `[Symbol.dispose]()`
  and `Router.deleteShape()`, `deleteJunction()` and `deleteConnector()` only
  mark the objects as deleted and do not call into the module. Cleanup in
  `finally` or with `using` therefore keeps the error of the call that
  aborted.
- `createAvoidLib({ onAbort })` creates an independent module. An abort of one
  module leaves the others usable, so you can give each diagram its own module.

## `AvoidLib.load` rejects with "already loaded or loading with another wasm"

`AvoidLib` holds one module. A second `load()` with a different `wasm` than the
one the current module was loaded with rejects instead of ignoring the
argument. Call `load()` without an
argument to wait for the same module, or create a separate module with
`createAvoidLib({ wasm })`.

## The example does not work when opening `index.html`

Browsers do not load wasm from `file://` URLs; serve your files with an HTTP
server. In this repository, run the browser example with
`pnpm --filter example-browser dev`.

## A connector goes straight through shapes

- Check `ConnRef.hasValidRoute`: if it is `false`, the router found no
  route, for example because pin directions or obstacles rule out every path,
  and fell back to a straight line.
- Check that the end is attached with `{ shape, pin }`. A shape's bounds
  passed as an end are read as a free `{ x, y }` point; see
  [Connectors](./connectors.md#connector-ends).

## `TypeError` or `RangeError` from a method

Arguments are checked before they reach wasm, and the message names the method
and the argument, e.g.
`Router.setRoutingParameter: invalid RoutingParameter value 9`. A misspelt enum
name such as `Avoid.ConnType.Orthogonal` is `undefined` and throws a
`TypeError`; a number that is not a value of the enum throws a `RangeError`.
The `@throws` tags in the [TypeScript typings](../typings/libavoid.d.ts) list the errors of each method.

## Still stuck?

Ask in [GitHub Issues](https://github.com/cp949/libavoid-js/issues).
