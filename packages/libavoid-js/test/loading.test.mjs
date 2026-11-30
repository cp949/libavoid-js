// The loader contract of the published bundle: `AvoidLib.load(wasm?)`,
// `AvoidLib.getInstance()` and `createAvoidLib(options?)`. Aborts are covered
// by abort-recovery.test.mjs. Loading with the default path is covered by every
// binding test; the classes and enums the module exposes are covered by
// surface.test.mjs and enums.test.mjs.
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { IS_BROWSER } from "./helpers.mjs";

// libavoid.wasm compiled once per file. A WebAssembly.Module is immutable, so
// tests can share it.
const test = it.extend({
  // oxlint-disable-next-line no-empty-pattern -- Vitest fixture는 구조 분해 pattern을 요구한다.
  wasmModule: [async ({}, use) => use(await WebAssembly.compile(await readWasm())), { scope: "file" }],
});

// Literal `new URL("...", import.meta.url)`: in the browser, Vite rewrites only
// literal specifiers to URLs its dev server serves.
const DIST_ENTRY = IS_BROWSER
  ? new URL("../dist/index.js", import.meta.url)
  : new URL("../dist/index-node.mjs", import.meta.url);

// AvoidLib is a singleton per module instance. A unique query string makes the
// module loader evaluate the bundle again, so each test gets an unloaded AvoidLib.
let instanceCount = 0;
async function freshAvoidLib() {
  instanceCount += 1;
  const { AvoidLib } = await import(/* @vite-ignore */ `${DIST_ENTRY.href}?instance=${instanceCount}`);
  return AvoidLib;
}

// Node reads the wasm from a file path, the browser fetches it from a URL.
async function toLoadPath(url) {
  return IS_BROWSER ? url.href : (await import("node:url")).fileURLToPath(url);
}

describe("AvoidLib", () => {
  it("getInstance() throws before load()", async () => {
    const AvoidLib = await freshAvoidLib();
    expect(() => AvoidLib.getInstance()).toThrow(/initialized before using/);
  });

  // 이전 load()와 같은 인자: 문자열은 값, URL은 href, WebAssembly.Module은 같은 객체.
  test("load 뒤 같은 wasm이나 인자 없이 다시 부르면 콘솔에 쓰지 않고 같은 module을 쓴다", async ({ wasmModule }) => {
    const url = new URL("../dist/libavoid.wasm", import.meta.url);
    const byUrl = await freshAvoidLib();
    const byModule = await freshAvoidLib();
    await byUrl.load(url);
    await byModule.load(wasmModule);
    const first = byUrl.getInstance();
    const firstOfModule = byModule.getInstance();
    const spies = ["log", "info", "warn", "error", "debug"].map((method) => vi.spyOn(console, method));
    onTestFinished(() => spies.forEach((spy) => spy.mockRestore()));

    await byUrl.load();
    await byUrl.load(new URL(url.href));
    await byUrl.load(url.href);
    await byModule.load(wasmModule);

    expect(byUrl.getInstance()).toBe(first);
    expect(byModule.getInstance()).toBe(firstOfModule);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  test("load 중이거나 load 뒤 다른 wasm으로 부르면 reject한다", async ({ wasmModule }) => {
    const AvoidLib = await freshAvoidLib();
    const loading = AvoidLib.load(wasmModule);
    await expect(AvoidLib.load(new URL("../dist/libavoid.wasm", import.meta.url))).rejects.toThrow(
      /createAvoidLib\(\)/,
    );
    await loading;
    const first = AvoidLib.getInstance();

    // 내용이 같아도 다른 WebAssembly.Module 객체는 다른 인자다.
    const copy = await WebAssembly.compile(await readWasm());
    await expect(AvoidLib.load(copy)).rejects.toThrow(/createAvoidLib\(\)/);
    expect(AvoidLib.getInstance()).toBe(first);
  });

  it("load(path) loads the wasm from the given path, not the default", async () => {
    // The default dist/libavoid.wasm exists, so a successful load alone can't
    // tell which file was used. A missing file at the given path must reject.
    const missing = await freshAvoidLib();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(
      missing.load(await toLoadPath(new URL("./does-not-exist/libavoid.wasm", import.meta.url))),
    ).rejects.toThrow();
    err.mockRestore();
    warn.mockRestore();

    const AvoidLib = await freshAvoidLib();
    await AvoidLib.load(await toLoadPath(new URL("../dist/libavoid.wasm", import.meta.url)));
    expectRoutes(AvoidLib);
  });

  it("load(url) accepts a URL object", async () => {
    const AvoidLib = await freshAvoidLib();
    await AvoidLib.load(new URL("../dist/libavoid.wasm", import.meta.url));
    expectRoutes(AvoidLib);
  });

  // If load(module) fell back to the default loader, it would instantiate
  // compiled bytes (WebAssembly.instantiate(bytes) in Node,
  // instantiateStreaming in the browser) instead of the given module.
  test("load(module) only instantiates the given WebAssembly.Module", async ({ wasmModule }) => {
    const instantiate = vi.spyOn(WebAssembly, "instantiate");
    onTestFinished(() => instantiate.mockRestore());
    const AvoidLib = await freshAvoidLib();
    await AvoidLib.load(wasmModule);
    expect(instantiate).toHaveBeenCalledExactlyOnceWith(wasmModule, expect.any(Object));
    expectRoutes(AvoidLib);
  });

  test("load(module) can be called with the same module for several instances", async ({ wasmModule }) => {
    const first = await freshAvoidLib();
    const second = await freshAvoidLib();
    await first.load(wasmModule);
    await second.load(wasmModule);
    expect(second.getInstance()).not.toBe(first.getInstance());
    expectRoutes(first);
    expectRoutes(second);
  });

  test("load(module) rejects, and does not hang, if the module does not fit", async ({ wasmModule }) => {
    // A valid module whose imports are not those of libavoid.wasm: it imports
    // a global `env.zz`, which the glue does not provide.
    const otherModule = await WebAssembly.compile(
      new Uint8Array([
        0x00,
        0x61,
        0x73,
        0x6d,
        0x01,
        0x00,
        0x00,
        0x00, // magic, version
        0x02,
        0x0b,
        0x01, // import section, 11 bytes, 1 import
        0x03,
        0x65,
        0x6e,
        0x76,
        0x02,
        0x7a,
        0x7a, // "env" "zz"
        0x03,
        0x7f,
        0x00, // global, i32, immutable
      ]),
    );
    const AvoidLib = await freshAvoidLib();
    await expect(AvoidLib.load(otherModule)).rejects.toThrow(WebAssembly.LinkError);
    expect(AvoidLib.avoidLib).toBeUndefined();

    // The failure leaves AvoidLib unloaded, so the load can be retried.
    await AvoidLib.load(wasmModule);
    expectRoutes(AvoidLib);
  });

  test("동시에 호출한 load()는 module을 한 번만 만든다", async ({ wasmModule }) => {
    const instantiate = vi.spyOn(WebAssembly, "instantiate");
    onTestFinished(() => instantiate.mockRestore());
    const AvoidLib = await freshAvoidLib();
    const loadThenGet = () => AvoidLib.load(wasmModule).then(() => AvoidLib.getInstance());

    const [first, second] = await Promise.all([loadThenGet(), loadThenGet()]);

    expect(instantiate).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
    expect(AvoidLib.getInstance()).toBe(first);
    expectRoutes(AvoidLib);
  });

  test("동시에 호출한 load()가 실패하면 모두 reject하고 다시 시도할 수 있다", async ({ wasmModule }) => {
    const AvoidLib = await freshAvoidLib();
    // glue가 제공하지 않는 `env.zz`를 import하는 module. 초기화가 실패한다.
    const wrongModule = await WebAssembly.compile(
      new Uint8Array([
        0x00,
        0x61,
        0x73,
        0x6d,
        0x01,
        0x00,
        0x00,
        0x00, // magic, version
        0x02,
        0x0b,
        0x01, // import section, 11 bytes, 1 import
        0x03,
        0x65,
        0x6e,
        0x76,
        0x02,
        0x7a,
        0x7a, // "env" "zz"
        0x03,
        0x7f,
        0x00, // global, i32, immutable
      ]),
    );

    const results = await Promise.allSettled([AvoidLib.load(wrongModule), AvoidLib.load(wrongModule)]);

    expect(results.map((result) => result.reason?.constructor)).toEqual([WebAssembly.LinkError, WebAssembly.LinkError]);
    await AvoidLib.load(wasmModule);
    expectRoutes(AvoidLib);
  });

  it("load() rejects anything but a path, URL or WebAssembly.Module", async () => {
    const AvoidLib = await freshAvoidLib();
    await expect(AvoidLib.load(new Uint8Array(8))).rejects.toThrow(TypeError);
    await expect(AvoidLib.load({ instantiateWasm() {} })).rejects.toThrow(TypeError);
    expect(AvoidLib.avoidLib).toBeUndefined();
  });
});

describe("createAvoidLib", () => {
  it("createAvoidLib()는 잘못된 options를 TypeError로 거부한다", async () => {
    const { createAvoidLib } = await import(/* @vite-ignore */ DIST_ENTRY.href);
    await expect(createAvoidLib(42)).rejects.toThrow(TypeError);
    await expect(createAvoidLib(null)).rejects.toThrow(TypeError);
    await expect(createAvoidLib([])).rejects.toThrow(TypeError);
    await expect(createAvoidLib({ onAbort: "log" })).rejects.toThrow(TypeError);
    await expect(createAvoidLib({ wasm: new Uint8Array(8) })).rejects.toThrow(TypeError);
  });
});

async function readWasm() {
  const url = new URL("../dist/libavoid.wasm", import.meta.url);
  return IS_BROWSER ? (await fetch(url)).arrayBuffer() : (await import("node:fs/promises")).readFile(url);
}

function expectRoutes(AvoidLib) {
  const Avoid = AvoidLib.getInstance();
  const router = new Avoid.Router(Avoid.RouterFlag.PolyLineRouting);
  expect(router.addShape({ x: 0, y: 0, width: 2, height: 4 }).position()).toEqual(new Avoid.Point(1, 2));
  router.delete();
}
