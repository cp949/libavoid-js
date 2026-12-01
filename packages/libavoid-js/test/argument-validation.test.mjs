// libavoid가 assert로 module을 abort시키거나 조용히 틀리게 동작하는 인자를
// JS에서 거부하는지 확인한다.
import { describe, expect } from "vitest";
import { BUILDS, bindingTest } from "./helpers.mjs";

describe.each(BUILDS)("$name build: Router flags", (build) => {
  const it = bindingTest(build);

  it.for([0, 4, 8, -1, 1.5, NaN, undefined, "2"])("flags %s는 거부한다", (flags, { Avoid }) => {
    expect(() => new Avoid.Router(flags)).toThrow(RangeError);
    expect(() => new Avoid.Router(flags)).toThrow(/Router: flags must be an integer from 1 to 3/);
  });

  it.for([1, 2, 3])("flags %s로 만들 수 있다", (flags, { Avoid }) => {
    const router = new Avoid.Router(flags);
    expect(router).toBeInstanceOf(Avoid.Router);
    router.delete();
  });
});

describe.each(BUILDS)("$name build: 객체 id", (build) => {
  const it = bindingTest(build);
  const SQUARE = { x: 0, y: 0, width: 10, height: 10 };
  const FAR = { x: 100, y: 0, width: 10, height: 10 };
  const USED = /options.id 5 is already used/;
  const MAX_ID = 2 ** 31 - 1;

  it("같은 transaction의 중복 id는 거부한다", ({ newRouter }) => {
    const router = newRouter();
    router.addShape(SQUARE, { id: 5 });

    expect(() => router.addShape(FAR, { id: 5 })).toThrow(USED);
  });

  it("처리된 객체의 id는 종류가 달라도 다시 쓸 수 없다", ({ newRouter }) => {
    const router = newRouter();
    router.addShape(SQUARE, { id: 5 });
    router.processTransaction();

    expect(() => router.addJunction({ x: 50, y: 50 }, { id: 5 })).toThrow(USED);
    expect(() => router.addConnector({ x: 0, y: 50 }, { x: 90, y: 50 }, { id: 5 })).toThrow(USED);
  });

  it("자동 id와 겹치는 명시 id는 거부한다", ({ newRouter }) => {
    const router = newRouter();
    const id = router.addShape(SQUARE).id();

    expect(() => router.addShape(FAR, { id })).toThrow(/already used/);
  });

  it("삭제 대기 중인 shape의 id는 처리 전까지 쓸 수 없다", ({ newRouter }) => {
    const router = newRouter();
    const shape = router.addShape(SQUARE, { id: 5 });
    router.processTransaction();
    shape.delete();

    expect(() => router.addShape(FAR, { id: 5 })).toThrow(USED);

    router.processTransaction();
    expect(router.addShape(FAR, { id: 5 }).id()).toBe(5);
    expect(router.processTransaction()).toBe(true);
  });

  it("삭제한 connector의 id는 바로 다시 쓸 수 있다", ({ newRouter }) => {
    const router = newRouter();
    const conn = router.addConnector({ x: 0, y: 50 }, { x: 90, y: 50 }, { id: 5 });
    router.processTransaction();
    conn.delete();

    expect(router.addConnector({ x: 0, y: 60 }, { x: 90, y: 60 }, { id: 5 }).id()).toBe(5);
    expect(router.processTransaction()).toBe(true);
  });

  it("거부된 호출은 객체를 만들지 않고 router마다 id는 따로다", ({ newRouter }) => {
    const router = newRouter();
    router.addShape(SQUARE, { id: 5 });
    expect(() => router.addShape(FAR, { id: 5 })).toThrow(USED);

    expect(router.addShape(FAR).id()).toBe(6);
    expect(newRouter().addShape(SQUARE, { id: 5 }).id()).toBe(5);
  });

  it("상한 id 다음의 자동 id는 상한보다 크다", ({ newRouter }) => {
    const router = newRouter();
    router.addShape(SQUARE, { id: MAX_ID });
    router.processTransaction();

    expect(router.addShape(FAR).id()).toBe(MAX_ID + 1);
    expect(router.processTransaction()).toBe(true);
  });
});

describe.each(BUILDS)("$name build: routing 옵션", (build) => {
  const it = bindingTest(build);

  // 켜면 libavoid가 junction과 connector를 스스로 추가, 삭제하는데 JS handle에는
  // 반영되지 않는다. 같은 좌표의 junction 둘이 연결된 도면에서는 abort했다.
  it("객체를 추가·삭제하는 hyperedge 옵션은 켤 수 없다", ({ Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    const option = Avoid.RoutingOption.improveHyperedgeRoutesMovingAddingAndDeletingJunctions;

    expect(() => router.setRoutingOption(option, true)).toThrow(/Router.setRoutingOption: .*not supported/);
    router.setRoutingOption(option, false);
  });

  // embind는 bool 인자를 truthy 여부로 바꿔 "false"나 0도 받아들인다.
  // 행: [오류 메시지에 나오는 값, 넘기는 값]
  it.for([
    ["undefined", undefined],
    ["null", null],
    ["0", 0],
    ["1", 1],
    ['"false"', "false"],
    ["an object", {}],
  ])("값이 boolean이 아닌 %s면 TypeError를 던지고 설정을 바꾸지 않는다", ([described, value], { Avoid, newRouter }) => {
    const router = newRouter();
    const option = Avoid.RoutingOption.nudgeOrthogonalSegmentsConnectedToShapes;
    const before = router.routingOption(option);

    expect(() => router.setRoutingOption(option, value)).toThrow(TypeError);
    expect(() => router.setRoutingOption(option, value)).toThrow(
      `Router.setRoutingOption: value must be a boolean, got ${described}`,
    );
    expect(router.routingOption(option)).toBe(before);
  });

  it("지원하지 않는 옵션도 값이 boolean이 아니면 TypeError를 던진다", ({ Avoid, newRouter }) => {
    const router = newRouter();
    const option = Avoid.RoutingOption.improveHyperedgeRoutesMovingAddingAndDeletingJunctions;

    expect(() => router.setRoutingOption(option, "true")).toThrow(TypeError);
  });
});

// libavoid의 getter는 범위를 벗어난 enum을 assert로 거부해 module이 abort한다.
// setFixedRoute는 2점 미만이면 끝점을 두지 않고 경로만 바꾼다.
describe.each(BUILDS)("$name build: routing 설정 읽기와 고정 경로 인자", (build) => {
  const it = bindingTest(build);

  it.for([
    ["routingParameter(99)", (router) => router.routingParameter(99), RangeError],
    ["routingParameter(undefined)", (router) => router.routingParameter(undefined), TypeError],
    ["routingOption(99)", (router) => router.routingOption(99), RangeError],
    ["routingOption(undefined)", (router) => router.routingOption(undefined), TypeError],
    ["배열이 아닌 route", (router, conn) => conn.setFixedRoute({ x: 0, y: 0 }), TypeError],
    ["1점 route", (router, conn) => conn.setFixedRoute([{ x: 0, y: 0 }]), RangeError],
    [
      "NaN이 있는 route",
      (router, conn) =>
        conn.setFixedRoute([
          { x: 0, y: 0 },
          { x: NaN, y: 0 },
        ]),
      TypeError,
    ],
  ])("%s는 거부하고 router를 계속 쓸 수 있다", ([, call, ErrorType], { Avoid, newRouter }) => {
    const router = newRouter();
    const conn = router.addConnector({ x: 0, y: 0 }, { x: 100, y: 0 });

    expect(() => call(router, conn)).toThrow(ErrorType);

    expect(Avoid.abortReason).toBeUndefined();
    expect(conn.hasFixedRoute()).toBe(false);
    expect(router.processTransaction()).toBe(true);
  });
});
