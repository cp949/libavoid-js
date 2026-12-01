# Contributing to libavoid-js

Contributions are very welcome! Feel free to open a pull request, report a bug,
suggest a feature or ask a question in [GitHub Issues](https://github.com/cp949/libavoid-js/issues).

Open pull requests against the `dev` branch; releases are made from `master`.
Working rules for coding agents are in [AGENTS.md](AGENTS.md) and
`docs/agents/` (in Korean).

## Repository layout

The repository is a pnpm workspace run with [Turborepo](https://turborepo.com/):

- `packages/libavoid-js`: the library, published as `@cp949/libavoid-js`;
- `apps/example-browser`, `apps/example-node`: usage examples.

Run the commands below in the repository root. Paths without a prefix in the rest
of this document are relative to `packages/libavoid-js`.

## Build

### Requirements

- pnpm 12 (the exact version is `packageManager` in `package.json`)
- Node.js (CI uses 22)
- Git (to clone original libavoid library)
- Docker (used to run emcc)
- Python 3.10+ (used for tooling/build automation)

Git, Docker and Python are only needed to regenerate the WebAssembly module.
Install the dependencies with `pnpm install`.

### Build commands

1. `pnpm full-rebuild`

    It will generate both release and debug versions of the library. It runs
    `python tools/generate.py`; without a `python` command, run
    `python3 tools/generate.py && pnpm build` in `packages/libavoid-js`.
    CI rebuilds the bindings from the committed sources and fails if they differ from the committed `src/generated` and `debug-src/generated`.

2. If you want only to rebuild JS package without regenerating bindings, you can use the following command: `pnpm build`

3. `pnpm test` runs the tests in Node and Chromium. They run against `dist`, so they rebuild it first. Install the browser once with `pnpm --filter @cp949/libavoid-js exec playwright install chromium`. To choose the browsers, set `LIBAVOID_TEST_BROWSERS` to a comma-separated list of `chromium` (the default), `firefox` and `webkit`, and install each of them the same way. On Linux they may also need system libraries (`playwright install-deps`). CI runs all three.

4. `pnpm leakcheck` checks for memory leaks: it builds an AddressSanitizer variant of the module, runs the scenarios in `tools/leakcheck/scenarios.mjs` through the public API with LeakSanitizer, and checks with forced garbage collection that the JS side releases callbacks and handles. Also runs in CI.

5. `pnpm lint` lints with [oxlint](https://oxc.rs/docs/guide/usage/linter) and fails on warnings. `pnpm format` formats the JS and TS sources with [oxfmt](https://oxc.rs/docs/guide/usage/formatter), and `pnpm format:check` only reports unformatted files. Generated files are excluded in `.oxlintrc.json` and `.oxfmtrc.json`. `pnpm check-types` type-checks the typings.

6. `pnpm verify` runs lint, the format check, the type check, the tests, the build and the LICENSE check. CI runs it, so lint and format errors fail CI.

7. `pnpm check:package` checks the packed package with publint and attw, and `pnpm check:consume` installs the tarball outside the workspace and routes a connector with it. `pnpm check:bundlers` bundles the tarball with webpack, Vite and esbuild and routes a connector in Chromium. All three use the current `dist`. `pnpm check:license` checks that the package ships the `LICENSE` of the repository root and `THIRD-PARTY-NOTICES.txt`. It does not check the content of the notices. When you change `EMSDK_IMAGE`, compare `packages/libavoid-js/THIRD-PARTY-NOTICES.txt` and the component table in the package README with the license files in the new image and with the libraries that the release build links (add `-Wl,-t` to the `em++` command to list them).

8. `pnpm clean` removes the package's Turborepo logs. It keeps `dist` and `debug-dist`, which are committed. It also keeps the Turborepo cache: set `TURBO_FORCE=true` to run a task without it.

GitHub Actions publishes a release to npm when a `v*` tag is pushed; see [docs/release.md](packages/libavoid-js/docs/release.md). Record user-visible changes with `pnpm changeset` as described there.

### libavoid sources and patches

`tools/generate.py` compiles `build/adaptagrams`: the adaptagrams tag in
`ADAPTAGRAMS_VERSION` with the `*.patch` files of `tools/patches/` applied in
name order. It clones the tag if the directory is missing. It stops, without
changing the directory, if the checkout is another commit or its files differ
from both the plain tag and the tag with the current patches, e.g. after a patch
was edited. Delete `build/adaptagrams` and build again in that case.
`tools/generate.py` also stops, including right after a new clone, if the tag
does not point to the commit in `ADAPTAGRAMS_COMMIT`, e.g. after the tag was
moved.

To change libavoid, edit the sources in `build/adaptagrams`, write the
`git diff` to a patch file in `tools/patches/` (the text above the first
`diff --git` line is its description), then delete `build/adaptagrams`, rebuild
and commit the patch with the regenerated files.

### Release and debug versions

- **Release version** of the library is in `dist` directory
- **Debug version** of the library is in `debug-dist` directory. Its sources are in `debug-src`.

### Examples

- `pnpm --filter example-browser dev` serves the browser example with
  [Vite](https://vite.dev/); opening `index.html` directly doesn't work
  unfortunately. The result is in the browser console.
- With that server running, `/worker.html` routes in a Web Worker and shows the
  result on the page and in the console; see
  [docs/web-worker.md](packages/libavoid-js/docs/web-worker.md).
- `pnpm --filter example-node start` and `pnpm --filter example-node start:junction`
  run the Node examples.

The examples import the package by name and use `dist`, so run `pnpm build` after
changing the library.

### Debugging

`debug-src/crash.js` is a scene that runs the debug version; edit it to reproduce
a problem, then run `pnpm build`.

The address of the source map is hardcoded in `tools/generate.py` and is always
`http://localhost:8080` in the debug build. The debugger asks for
`/libavoid.wasm.map` and for the libavoid sources under `/adaptagrams`, so in
`packages/libavoid-js`:

1. Run `pnpm full-rebuild` once if `build/adaptagrams` does not exist.
2. Create two links (both are ignored by git):

    ```sh
    ln -s build/adaptagrams adaptagrams
    ln -s debug-dist/libavoid.wasm.map libavoid.wasm.map
    ```

3. Serve the directory on port 8080, for example with
   `python3 -m http.server 8080 --bind 127.0.0.1`, and open
   <http://localhost:8080/debug-src/crash.html>.

## Lessons learned

- WebIDL is a powerful concept, but implementation in emscripten toolset is not very actively developed and if certain feature is missing such as support of callbacks or you encounter a bug, you should be ready to implement or to fix it by yourself. We started with WebIDL(own fork with implementation of callbacks, support of prefixed enums and more) and then switched to embind. Embind supports more features, so probability you need to modify it is lower, and it is more performant.
