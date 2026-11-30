// processTransaction()과 겹치는 호출의 안전성. 여기의 상황은 고치기 전에는
// wasm module 전체를 abort시켰다.
import { describe, expect, onTestFinished, vi } from "vitest";
import { BUILDS, bindingTest } from "./helpers.mjs";

function twoConnectors(router) {
  return [
    router.addConnector({ x: 0, y: 0 }, { x: 90, y: 9 }),
    router.addConnector({ x: 0, y: 20 }, { x: 90, y: 29 }),
  ];
}

describe.each(BUILDS)("$name build: 콜백의 예외", (build) => {
  const it = bindingTest(build);

  it("콜백이 던진 예외는 processTransaction() 밖으로 다시 던진다", ({ newRouter }) => {
    const router = newRouter();
    const conn = router.addConnector({ x: 0, y: 0 }, { x: 90, y: 9 });
    conn.setCallback(() => {
      throw new Error("user bug");
    });

    expect(() => router.processTransaction()).toThrow("user bug");

    const other = newRouter();
    other.addShape({ x: 0, y: 0, width: 10, height: 10 });
    expect(other.processTransaction()).toBe(true);
    expect(conn.displayRoute()).toHaveLength(2);
  });

  it("한 콜백이 던져도 나머지 콜백은 실행되고 첫 예외를 던진다", ({ newRouter }) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => log.mockRestore());
    const router = newRouter();
    const [a, b] = twoConnectors(router);
    const thrown = [];
    const callback = vi.fn(() => {
      const error = new Error(`failure ${thrown.length}`);
      thrown.push(error);
      throw error;
    });
    a.setCallback(callback);
    b.setCallback(callback);

    let caught;
    try {
      router.processTransaction();
    } catch (error) {
      caught = error;
    }

    expect(callback).toHaveBeenCalledTimes(2);
    expect(caught).toBe(thrown[0]);
    expect(log).toHaveBeenCalledExactlyOnceWith(expect.any(String), thrown[1]);
  });

  it("중첩 processTransaction()의 콜백 예외가 바깥 호출까지 전달된다", ({ newRouter }) => {
    const router = newRouter();
    const conn = router.addConnector({ x: 0, y: 0 }, { x: 90, y: 9 });
    let depth = 0;
    conn.setCallback(() => {
      if (depth++ === 0) {
        // 경로를 가로막아 중첩 처리에서 다시 라우팅되게 한다.
        router.addShape({ x: 30, y: -10, width: 20, height: 30 });
        router.processTransaction();
      } else {
        throw new Error("inner failure");
      }
    });

    expect(() => router.processTransaction()).toThrow("inner failure");
    expect(depth).toBe(2);
  });
});

describe.each(BUILDS)("$name build: 콜백 안의 삭제와 추가", (build) => {
  const it = bindingTest(build);

  it("콜백에서 삭제한 connector의 콜백은 실행되지 않는다", ({ newRouter }) => {
    const router = newRouter();
    const conns = twoConnectors(router);
    const called = [];
    // 호출 순서에 기대지 않는다. 먼저 불린 콜백이 다른 connector를 삭제한다.
    conns.forEach((conn, i) =>
      conn.setCallback(() => {
        called.push(i);
        conns[1 - i].delete();
      }));

    router.processTransaction();

    expect(called).toHaveLength(1);
    expect(conns[1 - called[0]].isDeleted()).toBe(true);
    expect(conns[called[0]].isDeleted()).toBe(false);
    router.addShape({ x: 30, y: -10, width: 20, height: 20 });
    expect(router.processTransaction()).toBe(true);
  });

  it("콜백에서 자기 connector를 삭제할 수 있다", ({ newRouter }) => {
    const router = newRouter();
    const [conn] = twoConnectors(router);
    let afterDelete;
    conn.setCallback((c) => {
      c.delete();
      try {
        c.id();
      } catch (error) {
        afterDelete = error.message;
      }
    });

    router.processTransaction();

    expect(conn.isDeleted()).toBe(true);
    expect(afterDelete).toMatch(/already deleted/);
    router.addShape({ x: 30, y: -10, width: 20, height: 20 });
    expect(router.processTransaction()).toBe(true);
  });

  it("콜백에서 router를 삭제하면 오류를 던지고 router는 유지된다", ({ newRouter }) => {
    const router = newRouter();
    const [conn] = twoConnectors(router);
    conn.setCallback(() => router.delete());

    expect(() => router.processTransaction()).toThrow(/Router.delete: .*processTransaction/);

    expect(router.isDeleted()).toBe(false);
    router.delete();
    expect(router.isDeleted()).toBe(true);
  });

  it("콜백에서 추가한 shape는 다음 처리 전에 삭제할 수 없다", ({ newRouter }) => {
    const router = newRouter();
    const [conn] = twoConnectors(router);
    let shape;
    conn.setCallback(() => {
      shape ??= router.addShape({ x: 300, y: 300, width: 10, height: 10 });
    });
    router.processTransaction();

    expect(() => shape.delete()).toThrow(/added in the current transaction/);

    router.processTransaction();
    shape.delete();
    expect(router.processTransaction()).toBe(true);
  });
});

describe.each(BUILDS)("$name build: 처리 전 연결 대상의 삭제", (build) => {
  const it = bindingTest(build);

  // pin이 있는 shape와 junction을 처리까지 마친 router.
  function scene(Avoid, router) {
    const shape = router.addShape({ x: 0, y: 0, width: 40, height: 40 });
    shape.addPin({ classId: 1, x: 1, y: 0.5 });
    const junction = router.addJunction({ x: 100, y: 100 });
    const conn = router.addConnector({ x: 300, y: 10 }, { x: 300, y: 90 });
    router.processTransaction();
    return { shape, junction, conn };
  }
  const REJECTED = /call processTransaction\(\) before deleting/;

  it("처리 전 연결이 가리키는 shape는 삭제할 수 없다", ({ Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    const { shape } = scene(Avoid, router);
    router.addConnector({ shape, pin: 1 }, { x: 300, y: 10 });

    expect(() => shape.delete()).toThrow(REJECTED);

    router.processTransaction();
    shape.delete();
    expect(router.processTransaction()).toBe(true);
  });

  it("처리 전 setDest가 가리키는 junction은 삭제할 수 없다", ({ Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    const { junction, conn } = scene(Avoid, router);
    conn.setDest({ junction });

    expect(() => router.deleteJunction(junction)).toThrow(REJECTED);

    router.processTransaction();
    junction.delete();
    expect(router.processTransaction()).toBe(true);
  });

  it("처리 전에 점으로 다시 바꾼 연결의 이전 대상은 삭제할 수 있다", ({ Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    const { shape, conn } = scene(Avoid, router);
    conn.setSource({ shape, pin: 1 });
    conn.setSource({ x: 200, y: 10 });

    shape.delete();

    expect(router.processTransaction()).toBe(true);
    expect(conn.displayRoute()[0]).toEqual(new Avoid.Point(200, 10));
  });

  it("처리 전에 connector를 삭제하면 그 대상은 삭제할 수 있다", ({ Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    const { shape } = scene(Avoid, router);
    router.addConnector({ shape, pin: 1 }, { x: 300, y: 10 }).delete();

    shape.delete();

    expect(router.processTransaction()).toBe(true);
  });

  it("콜백에서 건 연결의 대상은 다음 처리 전에 삭제할 수 없다", ({ Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    const { junction, conn } = scene(Avoid, router);
    let attached = false;
    conn.setCallback((c) => {
      if (!attached) {
        attached = true;
        c.setDest({ junction });
      }
    });
    conn.setDest({ x: 300, y: 200 });
    router.processTransaction();
    expect(attached).toBe(true);

    expect(() => junction.delete()).toThrow(REJECTED);

    router.processTransaction();
    junction.delete();
    expect(router.processTransaction()).toBe(true);
  });

  it("콜백에서 연결을 건 connector를 삭제해도 처리가 끝나기 전에는 대상을 삭제할 수 없다", ({ Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    const { junction, conn } = scene(Avoid, router);
    let rejected;
    conn.setCallback((c) => {
      c.setDest({ junction });
      c.delete();
      try {
        junction.delete();
      } catch (error) {
        rejected = error.message;
      }
      router.processTransaction();
    });
    conn.setDest({ x: 300, y: 200 });

    router.processTransaction();

    expect(rejected).toMatch(REJECTED);
    junction.delete();
    expect(router.processTransaction()).toBe(true);
  });
});
