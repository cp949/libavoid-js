# Routing in a Web Worker

A complete example is in the repository:
[worker.html](../../../apps/example-browser/worker.html) loads
[worker-main.js](../../../apps/example-browser/worker-main.js) (main thread),
which talks to
[router.worker.js](../../../apps/example-browser/router.worker.js) (worker).
Run `pnpm --filter example-browser dev` in the repository and open
`/worker.html`.

## Why use a worker

- A wasm module that aborts can't be used again, and all its routers are lost
  (see [Troubleshooting](./troubleshooting.md#error-program-has-already-aborted)).
  A module created in a worker is separate: its abort doesn't affect modules on
  the main thread or in other workers.
- `router.processTransaction()` is synchronous. In a worker, a long call doesn't
  block the UI.
- If a call doesn't return, the main thread can stop it with
  `worker.terminate()`.

## Load the module in the worker

The example starts the worker in the form that [Vite](https://vite.dev/)
bundles:

```js
const worker = new Worker(new URL("./router.worker.js", import.meta.url), { type: "module" });
```

- Of the bundlers, only Vite has been tried with the library loaded inside a
  worker.
- Check that your target browsers support module workers. That support is
  separate from the minimum browser versions of this library.
- If the worker can't find `libavoid.wasm`, see
  [The wasm file is not found](./troubleshooting.md#the-wasm-file-is-not-found).

In the worker, create the module with `createAvoidLib()`:

```js
import { createAvoidLib } from "@cp949/libavoid-js";

const loading = createAvoidLib({
  onAbort: (reason) => self.postMessage({ type: "abort", reason }),
});
// A failed load is reported in the reply to each request.
loading.catch(() => {});

self.onmessage = async ({ data: request }) => {
  try {
    const Avoid = await loading;
    // Apply the request, then post the routes.
  } catch (error) {
    // Post an error reply. See router.worker.js.
  }
};
```

`AvoidLib` works too: set `AvoidLib.onAbort`, then call
`await AvoidLib.load()` and `AvoidLib.getInstance()`.

## Message protocol

Routers and handles stay in the worker. The main thread keeps the scene as plain
data (ids, rectangles, which shapes each connector joins) and sends changes; the
worker answers with routes as arrays of `{ x, y }` objects.

| Direction | Message | Meaning |
| --------- | ------- | ------- |
| main to worker | `{ id, type: "scene", scene }` | Build a new router for the whole scene. |
| main to worker | `{ id, type: "move", shapeId, rect }` | Move one shape; the router re-routes incrementally. |
| worker to main | `{ type: "routes", id, routes }` | The routes of all connectors. |
| worker to main | `{ type: "error", id, message, fatal }` | The request failed. With `fatal`, discard the worker. |
| worker to main | `{ type: "abort", reason }` | The module aborted. |

The worker catches errors around each request, including a failed load, and
sends one `routes` or `error` reply for each request it finishes.

A reply doesn't always arrive, so every pending promise on the main thread also
needs another way to settle. The example rejects all pending requests and
terminates the worker when one of these happens:

- an `abort` message or an `error` reply with `fatal`;
- the worker's `error` event, e.g. because its script failed to load, or its
  `messageerror` event;
- a request gets no reply within a timeout.

The timeout is needed because a call that never returns sends neither a reply
nor an `abort` message. Make it longer than the longest routing you expect. In
the example, the time of a request starts when it is sent, so it includes
loading the wasm for the first request and the requests queued before it.

## Recover from an abort

When the module aborts, `onAbort` runs first, then the call that was running
throws. The main thread therefore gets the `abort` message before the `error`
reply. To recover:

1. Reject all pending requests and call `worker.terminate()`. Ignore messages of
   the old worker that arrive later.
2. Create a new worker.
3. Send it the last scene that was routed successfully, then continue with new
   changes.

In the example, `discard()` does step 1 and `restore()` does steps 2 and 3. A
request made after a discard also creates a new worker and sends the last scene
first.

- Add a change to the stored scene only after the worker has replied with its
  routes. A scene that contains the change that caused the abort would likely
  abort the new worker as well.
- Don't retry in a loop. The example restores once after a failure; if that
  fails too, it reports the error.
- The API rejects the arguments known to abort the module. Please report an
  abort with its reason in
  [GitHub Issues](https://github.com/cp949/libavoid-js/issues).

## Other errors

An argument that the API rejects throws before it reaches wasm. The module keeps
working, so the worker replies with `fatal: false` and stays in use.

Changes made by earlier calls of the same request remain in the router. The
example builds a new router for a `scene` request and replaces the old one only
after routing succeeded; a `move` request makes a single change. If you set
connector callbacks, note that `processTransaction()` rethrows a callback's
error after it has applied all changes, so the router and the stored scene can
differ. Send the whole scene again in that case.

## Isolation without a worker

`createAvoidLib()` creates an independent module on every call, with its own
memory. With one module per diagram, an abort loses only the routers of that
module:

```js
import { createAvoidLib } from "@cp949/libavoid-js";

const first = await createAvoidLib({ onAbort: (reason) => console.error("first diagram:", reason) });
const second = await createAvoidLib();
```

The modules still run on the calling thread:

- `processTransaction()` blocks that thread, including the UI on the main
  thread.
- Code on that thread can't stop a call that doesn't return.
- The call that aborts throws on that thread, so catch the error. Then create a
  new module and rebuild its routers.
