// wasm module이 abort한 뒤의 계약: abortReason, onAbort, AvoidLib의 재초기화,
// createAvoidLib()로 만든 module의 독립성.
//
// abort한 module은 다시 쓸 수 없다. 그래서 각 테스트는 createAvoidLib()나
// query string을 붙인 bundle로 자기 module을 만든다.
// helpers.mjs의 loadAvoid() module은 abort시키지 않는다.
//
// abort는 raw embind 메서드 `router._moveShapePoly`로 일으킨다. 공개 API는
// abort를 부르는 입력을 wasm 호출 전에 거부하기 때문이다. 4점 사각형 shape에
// 3점 다각형을 넘기면 libavoid의 assert(obstacle.cpp, setNewPoly)가 실패한다.
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { IS_BROWSER } from "./helpers.mjs";

// 파일마다 libavoid.wasm을 한 번 compile한다. WebAssembly.Module은 바뀌지 않아 테스트가 공유한다.
const test = it.extend({
  // oxlint-disable-next-line no-empty-pattern -- Vitest fixture는 구조 분해 pattern을 요구한다.
  wasmModule: [async ({}, use) => use(await WebAssembly.compile(await readWasm())), { scope: "file" }],
});

async function readWasm() {
  const url = new URL("../dist/libavoid.wasm", import.meta.url);
  return IS_BROWSER ? (await fetch(url)).arrayBuffer() : (await import("node:fs/promises")).readFile(url);
}

// Vite는 리터럴 `new URL("...", import.meta.url)`만 dev server의 URL로 바꾼다.
const DIST_ENTRY = IS_BROWSER
  ? new URL("../dist/index.js", import.meta.url)
  : new URL("../dist/index-node.mjs", import.meta.url);

// query string이 다르면 bundle을 새로 평가한다. 테스트마다 load 전의 AvoidLib를 얻는다.
let instanceCount = 0;
function freshEntry() {
  instanceCount += 1;
  return import(/* @vite-ignore */ `${DIST_ENTRY.href}?abort=${instanceCount}`);
}

async function createAvoidLib(options) {
  const { createAvoidLib: create } = await import(/* @vite-ignore */ DIST_ENTRY.href);
  return create(options);
}

// glue가 abort 때 console.error로 쓰는 "Aborted(...)"를 숨긴다.
function silenceConsoleError() {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => error.mockRestore());
  return error;
}

// module을 abort시킨다. router는 지우지 않고 둔다. abort 뒤의 delete는 따로 시험한다.
function abortModule(Avoid) {
  const router = new Avoid.Router(Avoid.RouterFlag.PolyLineRouting);
  const shape = router.addShape({ x: 0, y: 0, width: 10, height: 10 });
  expect(() => {
    router._moveShapePoly(shape, [0, 0, 5, 0, 5, 5]);
    router.processTransaction();
  }).toThrow();
}

function expectRoutes(Avoid) {
  const router = new Avoid.Router(Avoid.RouterFlag.PolyLineRouting);
  expect(router.addShape({ x: 0, y: 0, width: 2, height: 4 }).position()).toEqual(new Avoid.Point(1, 2));
  router.delete();
}

describe("module abort", () => {
  it("abort한 module은 abortReason에 assert 메시지를 담는다", async () => {
    silenceConsoleError();
    const Avoid = await createAvoidLib();
    expect(Avoid.abortReason).toBeUndefined();

    abortModule(Avoid);

    expect(Avoid.abortReason).toMatch(/^Assertion failed: m_polygon\.size\(\) == poly\.size\(\)/);
  });

  it("abort하면 onAbort를 이유와 함께 한 번 부른다", async () => {
    silenceConsoleError();
    const onAbort = vi.fn();
    const Avoid = await createAvoidLib({ onAbort });

    abortModule(Avoid);
    // abort한 module의 다음 호출도 던진다. onAbort는 다시 부르지 않는다.
    expect(() => new Avoid.Router(Avoid.RouterFlag.PolyLineRouting)).toThrow();

    expect(onAbort).toHaveBeenCalledExactlyOnceWith(Avoid.abortReason);
  });

  it("createAvoidLib()의 onAbort가 던진 예외는 console.error로만 알린다", async () => {
    const error = silenceConsoleError();
    const thrown = new Error("onAbort failed");
    const Avoid = await createAvoidLib({
      onAbort() {
        throw thrown;
      },
    });

    abortModule(Avoid);

    expect(Avoid.abortReason).toMatch(/^Assertion failed/);
    expect(error).toHaveBeenCalledWith(thrown);
  });

  it("AvoidLib.onAbort가 던진 예외는 console.error로만 알린다", async () => {
    const error = silenceConsoleError();
    const { AvoidLib } = await freshEntry();
    const thrown = new Error("AvoidLib.onAbort failed");
    AvoidLib.onAbort = () => {
      throw thrown;
    };
    await AvoidLib.load();
    const Avoid = AvoidLib.getInstance();

    abortModule(Avoid);

    expect(error).toHaveBeenCalledWith(thrown);
    expect(AvoidLib.avoidLib).toBeUndefined();
    expect(() => AvoidLib.getInstance()).toThrow(Avoid.abortReason);
  });

  it("module의 onAbort는 덮어쓸 수 없어 abort 감지가 유지된다", async () => {
    silenceConsoleError();
    const Avoid = await createAvoidLib();
    expect(Object.keys(Avoid)).not.toContain("onAbort");

    // ES module은 strict mode라 읽기 전용 속성 대입이 TypeError를 던진다.
    expect(() => {
      Avoid.onAbort = () => {};
    }).toThrow(TypeError);
    // 다시 정의하거나 지워서 바꾸는 것도 막는다.
    expect(() => Object.defineProperty(Avoid, "onAbort", { value: () => {} })).toThrow(TypeError);
    expect(() => delete Avoid.onAbort).toThrow(TypeError);
    abortModule(Avoid);

    expect(Avoid.abortReason).toMatch(/^Assertion failed/);
  });

  it("abort 뒤 getInstance()는 이유를 담아 던지고 load()는 새 module을 만든다", async () => {
    silenceConsoleError();
    const { AvoidLib } = await freshEntry();
    const onAbort = vi.fn();
    AvoidLib.onAbort = onAbort;
    await AvoidLib.load();
    const first = AvoidLib.getInstance();

    abortModule(first);

    expect(onAbort).toHaveBeenCalledExactlyOnceWith(first.abortReason);
    expect(AvoidLib.avoidLib).toBeUndefined();
    expect(() => AvoidLib.getInstance()).toThrow(first.abortReason);
    expect(() => AvoidLib.getInstance()).toThrow(/AvoidLib\.load\(\)/);

    // 이전 load()와 다른 wasm 인자도 비교 없이 받아 새 module을 만든다.
    await AvoidLib.load(new URL("../dist/libavoid.wasm", import.meta.url));
    const second = AvoidLib.getInstance();
    expect(second).not.toBe(first);
    expect(second.abortReason).toBeUndefined();
    expectRoutes(second);
  });

  test("abort 뒤 인자 없는 load()는 abort한 module의 wasm으로 새 module을 만든다", async ({ wasmModule }) => {
    silenceConsoleError();
    const { AvoidLib } = await freshEntry();
    await AvoidLib.load(wasmModule);
    const first = AvoidLib.getInstance();
    abortModule(first);

    // 기본 경로로 load하면 WebAssembly.Module을 받지 않는다.
    // Node는 instantiate(bytes), 브라우저는 instantiateStreaming을 쓴다.
    const instantiate = vi.spyOn(WebAssembly, "instantiate");
    onTestFinished(() => instantiate.mockRestore());
    await AvoidLib.load();

    // 실패 메시지에 wasm 내용이 펼쳐지지 않게 호출 횟수와 같은 객체인지를 따로 본다.
    expect(instantiate.mock.calls.length).toBe(1);
    expect(instantiate.mock.calls[0][0] === wasmModule).toBe(true);
    expect(AvoidLib.getInstance()).not.toBe(first);
    expectRoutes(AvoidLib.getInstance());
  });

  it("load가 실패하면 onAbort를 부르지 않고 reject한다", async () => {
    silenceConsoleError();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    // wasm 파일이 없으면 glue는 초기화 중에 abort한다. 돌려줄 module이 없으므로 reject만 한다.
    const missing = IS_BROWSER
      ? new URL("./does-not-exist/libavoid.wasm", import.meta.url).href
      : (await import("node:url")).fileURLToPath(new URL("./does-not-exist/libavoid.wasm", import.meta.url));
    const onAbort = vi.fn();
    const { AvoidLib } = await freshEntry();
    AvoidLib.onAbort = onAbort;

    await expect(AvoidLib.load(missing)).rejects.toThrow();
    await expect(createAvoidLib({ wasm: missing, onAbort })).rejects.toThrow();

    expect(onAbort).not.toHaveBeenCalled();
    expect(() => AvoidLib.getInstance()).toThrow(/initialized before using/);
  });

  // 정리 코드(finally, using)의 delete가 wasm을 불러 던지면 원래 abort 오류가 가려진다.
  it("abort 뒤 delete와 Symbol.dispose는 wasm을 부르지 않고 JS 쪽만 정리한다", async () => {
    silenceConsoleError();
    const Avoid = await createAvoidLib();
    const router = new Avoid.Router(Avoid.RouterFlag.PolyLineRouting);
    const shape = router.addShape({ x: 0, y: 0, width: 10, height: 10 });
    const pin = shape.addPin({ classId: 1, x: 0.5, y: 0.5 });
    const other = router.addShape({ x: 50, y: 0, width: 10, height: 10 });
    const junction = router.addJunction({ x: 30, y: 30 });
    const spare = router.addJunction({ x: 30, y: 60 });
    const conn = router.addConnector({ shape, pin: 1 }, { junction });
    const free = router.addConnector({ x: 0, y: 100 }, { x: 100, y: 100 });
    router.processTransaction();

    expect(() => {
      router._moveShapePoly(shape, [0, 0, 5, 0, 5, 5]);
      router.processTransaction();
    }).toThrow();
    expect(Avoid.abortReason).toMatch(/^Assertion failed/);

    expect(() => pin.delete()).not.toThrow();
    expect(() => conn[Symbol.dispose]()).not.toThrow();
    expect(() => router.deleteConnector(free)).not.toThrow();
    expect(() => junction.delete()).not.toThrow();
    expect(() => router.deleteJunction(spare)).not.toThrow();
    expect(() => other[Symbol.dispose]()).not.toThrow();
    expect(() => router.deleteShape(shape)).not.toThrow();
    for (const handle of [pin, conn, free, junction, spare, other, shape]) expect(handle.isDeleted()).toBe(true);

    expect(() => router.delete()).not.toThrow();
    expect(router.isDeleted()).toBe(true);
    expect(() => router.delete()).toThrow(/Router\.delete: the object was already deleted/);
    expect(() => router[Symbol.dispose]()).toThrow(/already deleted/);
  });

  // abort를 일으킨 호출도 "program has already aborted!"를 던진다. 그래서 메시지가 아니라 같은 객체인지 본다.
  it("abort 뒤 finally에서 router를 dispose해도 원래 오류가 전달된다", async () => {
    silenceConsoleError();
    const Avoid = await createAvoidLib();
    let original;
    let thrown;

    try {
      const router = new Avoid.Router(Avoid.RouterFlag.PolyLineRouting);
      try {
        const shape = router.addShape({ x: 0, y: 0, width: 10, height: 10 });
        router._moveShapePoly(shape, [0, 0, 5, 0, 5, 5]);
        router.processTransaction();
      } catch (error) {
        original = error;
        throw error;
      } finally {
        router[Symbol.dispose]();
      }
    } catch (error) {
      thrown = error;
    }

    expect(Avoid.abortReason).toMatch(/^Assertion failed/);
    expect(original).toBeInstanceOf(Error);
    expect(thrown).toBe(original);
  });

  it("abort 뒤 delete가 아닌 호출은 계속 던진다", async () => {
    silenceConsoleError();
    const Avoid = await createAvoidLib();
    const router = new Avoid.Router(Avoid.RouterFlag.PolyLineRouting);
    const shape = router.addShape({ x: 0, y: 0, width: 10, height: 10 });
    expect(() => {
      router._moveShapePoly(shape, [0, 0, 5, 0, 5, 5]);
      router.processTransaction();
    }).toThrow();

    expect(() => router.processTransaction()).toThrow(/aborted/);
    expect(() => router.addShape({ x: 20, y: 0, width: 10, height: 10 })).toThrow(/aborted/);
    expect(() => router.moveShape(shape, 1, 1)).toThrow(/aborted/);
    expect(() => shape.addPin({ classId: 1, x: 0.5, y: 0.5 })).toThrow(/aborted/);
  });

  it("createAvoidLib()로 만든 module은 다른 module의 abort와 무관하게 routing한다", async () => {
    silenceConsoleError();
    const [aborting, other] = await Promise.all([createAvoidLib(), createAvoidLib()]);
    expect(other).not.toBe(aborting);

    abortModule(aborting);

    expect(other.abortReason).toBeUndefined();
    expectRoutes(other);
  });
});
