// routing 설정 getter와 고정 경로 API를 확인한다. node와 browser에서 돈다.
// 인자 거부는 test/argument-validation.test.mjs가 확인한다.
import { describe, expect } from "vitest";
import { BUILDS, bindingTest, routeOf, segmentsOf } from "./helpers.mjs";

describe.each(BUILDS)("$name build: routing 설정 읽기", (build) => {
  const it = bindingTest(build);

  it("setRoutingParameter로 바꾼 값을 routingParameter가 돌려준다", ({ Avoid, newRouter }) => {
    const { RoutingParameter, RoutingOption } = Avoid;
    const router = newRouter();
    expect(router.routingParameter(RoutingParameter.shapeBufferDistance)).toBe(0);

    router.setRoutingParameter(RoutingParameter.shapeBufferDistance, 12.5);
    expect(router.routingParameter(RoutingParameter.shapeBufferDistance)).toBe(12.5);

    const option = RoutingOption.nudgeSharedPathsWithCommonEndPoint;
    expect(router.routingOption(option)).toBe(true);
    router.setRoutingOption(option, false);
    expect(router.routingOption(option)).toBe(false);
  });
});

// 두 점 사이에 shape가 있는 장면. 자동 경로는 shape를 돌아가야 한다.
const WALL = { x: 80, y: -40, width: 40, height: 80 };
const START = { x: 0, y: 0 };
const END = { x: 200, y: 0 };
// 가운데 segment가 channel 가운데에 있지 않다. 정렬 nudging이 옮기면 드러난다.
const ZIGZAG = [
  { x: 0, y: 0 },
  { x: 30, y: 0 },
  { x: 30, y: 100 },
  { x: 200, y: 100 },
];
const pairs = (points) => points.map(({ x, y }) => [x, y]);
// route가 세로선 x = lineX의 열린 구간 (top, bottom)을 가로지르는지.
const crossesInside = (route, lineX, top, bottom) =>
  segmentsOf(route).some(([[x1, y1], [x2, y2]]) => {
    if ((x1 - lineX) * (x2 - lineX) > 0 || x1 === x2) return false;
    const y = y1 + ((y2 - y1) * (lineX - x1)) / (x2 - x1);
    return y > top && y < bottom;
  });

describe.each(BUILDS)("$name build: 고정 경로", (build) => {
  const it = bindingTest(build);

  for (const flagName of ["PolyLineRouting", "OrthogonalRouting"]) {
    describe(flagName, () => {
      // router 하나에 벽과 connector 하나를 만들고 처리한다.
      const scene = (Avoid, newRouter) => {
        const router = newRouter(Avoid.RouterFlag[flagName]);
        const wall = router.addShape(WALL);
        const conn = router.addConnector(START, END);
        router.processTransaction();
        return { router, wall, conn };
      };

      it("setFixedRoute 뒤 처리하면 displayRoute가 주어진 경로다", ({ Avoid, newRouter }) => {
        const { router, conn } = scene(Avoid, newRouter);
        expect(conn.hasFixedRoute()).toBe(false);

        conn.setFixedRoute(ZIGZAG);
        expect(conn.hasFixedRoute()).toBe(true);
        expect(router.processTransaction()).toBe(true);
        expect(routeOf(conn)).toEqual(pairs(ZIGZAG));

        router.addShape({ x: 300, y: 300, width: 10, height: 10 });
        router.processTransaction();
        expect(routeOf(conn)).toEqual(pairs(ZIGZAG));
      });

      // libavoid는 crossing penalty가 있으면 교차하는 connector를 지우고 다시 routing하고,
      // 정렬 라우팅에서는 겹친 구간을 nudging으로 옮긴다. 고정 경로는 둘 다 대상이 아니다.
      it.for(["crossingPenalty", "fixedSharedPathPenalty"])(
        "%s를 써도 고정 경로는 그대로다",
        (name, { Avoid, newRouter }) => {
          const router = newRouter(Avoid.RouterFlag[flagName]);
          router.setRoutingParameter(Avoid.RoutingParameter[name], 200);
          const fixed = router.addConnector({ x: 0, y: 50 }, { x: 200, y: 50 });
          router.processTransaction();
          const route = [
            { x: 100, y: 0 },
            { x: 100, y: 100 },
            { x: 150, y: 100 },
            { x: 150, y: 200 },
          ];
          fixed.setFixedRoute(route);
          router.addConnector({ x: 0, y: 50 }, { x: 200, y: 50 });
          router.addConnector({ x: 50, y: 100 }, { x: 200, y: 100 });
          router.processTransaction();
          expect(routeOf(fixed)).toEqual(pairs(route));

          router.addShape({ x: 300, y: 300, width: 10, height: 10 });
          router.processTransaction();
          expect(routeOf(fixed)).toEqual(pairs(route));
        },
      );

      // libavoid는 교차가 가장 많은 connector, 같으면 추정 비용이 큰 쪽을 골라 다시
      // routing한다. 고정 경로가 더 길면 그쪽이 뽑히는 장면이다. shape는 free connector가
      // 고정 경로의 끝(y = 100) 아래로 돌아갈 꼭짓점을 만든다.
      it.for([true, false])(
        "crossingPenalty는 더 긴 고정 경로 대신 교차하는 connector를 다시 routing한다 (고정 먼저: %s)",
        (fixedFirst, { Avoid, newRouter }) => {
          const router = newRouter(Avoid.RouterFlag[flagName]);
          router.setRoutingParameter(Avoid.RoutingParameter.crossingPenalty, 1000);
          router.addShape({ x: 90, y: 110, width: 20, height: 20 });
          const route = [
            { x: 100, y: -300 },
            { x: 100, y: 100 },
          ];
          const addFixed = () => {
            const conn = router.addConnector(route[0], route[1]);
            conn.setFixedRoute(route);
            return conn;
          };
          const addFree = () => router.addConnector({ x: 0, y: 51 }, { x: 200, y: 50 });
          const first = fixedFirst ? addFixed() : addFree();
          const second = fixedFirst ? addFree() : addFixed();
          const [fixed, free] = fixedFirst ? [first, second] : [second, first];

          router.processTransaction();

          expect(routeOf(fixed)).toEqual(pairs(route));
          expect(crossesInside(routeOf(free), 100, -300, 100)).toBe(false);
        },
      );

      // 교차하는 connector가 모두 고정이면 다시 routing할 대상이 없다.
      it("고정 경로끼리만 교차해도 crossingPenalty 처리가 끝나고 두 경로는 그대로다", ({ Avoid, newRouter }) => {
        const router = newRouter(Avoid.RouterFlag[flagName]);
        router.setRoutingParameter(Avoid.RoutingParameter.crossingPenalty, 1000);
        const routes = [
          [
            { x: 0, y: 50 },
            { x: 100, y: 50 },
            { x: 200, y: 50 },
          ],
          [
            { x: 100, y: 0 },
            { x: 100, y: 50 },
            { x: 100, y: 100 },
            { x: 150, y: 100 },
          ],
        ];
        const conns = routes.map((route) => {
          const conn = router.addConnector(route[0], route.at(-1));
          conn.setFixedRoute(route);
          return conn;
        });
        const before = conns.map(routeOf);

        expect(router.processTransaction()).toBe(true);

        expect(conns.map(routeOf)).toEqual(before);
        expect(Avoid.abortReason).toBeUndefined();
      });

      it("clearFixedRoute 뒤 처리하면 장애물을 피해 다시 routing한다", ({ Avoid, newRouter }) => {
        const { router, conn } = scene(Avoid, newRouter);
        conn.setFixedRoute([START, END]);
        router.processTransaction();
        expect(conn.hasCrossingObstacles()).toBe(true);

        conn.clearFixedRoute();
        expect(conn.hasFixedRoute()).toBe(false);
        expect(router.processTransaction()).toBe(true);

        expect(conn.hasValidRoute()).toBe(true);
        expect(conn.hasCrossingObstacles()).toBe(false);
        const route = routeOf(conn);
        expect(route.at(0)).toEqual([0, 0]);
        expect(route.at(-1)).toEqual([200, 0]);
        expect(route.length).toBeGreaterThan(2);
      });

      it("처리 전 setFixedExistingRoute는 Error로 거부하고 router를 계속 쓸 수 있다", ({ Avoid, newRouter }) => {
        const router = newRouter(Avoid.RouterFlag[flagName]);
        const conn = router.addConnector(START, END);

        expect(() => conn.setFixedExistingRoute()).toThrow(/processTransaction\(\) first/);
        expect(conn.hasFixedRoute()).toBe(false);

        router.processTransaction();
        const route = routeOf(conn);
        conn.setFixedExistingRoute();
        expect(conn.hasFixedRoute()).toBe(true);
        router.addShape(WALL);
        router.processTransaction();
        expect(routeOf(conn)).toEqual(route);
        expect(Avoid.abortReason).toBeUndefined();
      });

      it("setFixedRoute는 shape에 붙은 끝을 점으로 바꿔 그 shape를 같은 transaction에서 지울 수 있다", ({
        Avoid,
        newRouter,
      }) => {
        const router = newRouter(Avoid.RouterFlag[flagName]);
        const shapes = [0, 300].map((x) => router.addShape({ x, y: 0, width: 40, height: 40 }));
        for (const shape of shapes) shape.addPin({ classId: 1, x: 0.5, y: 0.5 });
        const conn = router.addConnector({ x: 0, y: 200 }, { x: 300, y: 200 });
        router.processTransaction();
        conn.setSource({ shape: shapes[0], pin: 1 });
        conn.setDest({ shape: shapes[1], pin: 1 });
        expect(() => shapes[0].delete()).toThrow(/a connector end set in the current transaction/);

        conn.setFixedRoute(ZIGZAG);
        for (const shape of shapes) shape.delete();
        expect(router.processTransaction()).toBe(true);

        expect(routeOf(conn)).toEqual(pairs(ZIGZAG));
        expect(Avoid.abortReason).toBeUndefined();
        conn.clearFixedRoute();
        router.processTransaction();
        expect(conn.hasValidRoute()).toBe(true);
        const route = routeOf(conn);
        expect(route.at(0)).toEqual([0, 0]);
        expect(route.at(-1)).toEqual([200, 100]);
      });
    });
  }
});

// libavoid의 hyperedge 개선은 tree에 넣은 connector의 경로를 모두 다시 쓴다.
describe.each(BUILDS)("$name build: 고정 경로와 hyperedge 개선", (build) => {
  const it = bindingTest(build);

  it("junction에 붙인 고정 경로를 hyperedge 개선이 바꾸지 않는다", ({ Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    router.setRoutingOption(Avoid.RoutingOption.improveHyperedgeRoutesMovingJunctions, true);
    const shapes = [0, 1, 2].map((i) => router.addShape({ x: i * 200, y: (i % 2) * 200, width: 40, height: 40 }));
    for (const shape of shapes) shape.addPin({ classId: 1, x: 0.5, y: 0.5 });
    const junction = router.addJunction({ x: 100, y: 100 });
    const conns = shapes.map((shape) => router.addConnector({ shape, pin: 1 }, { junction }));
    router.processTransaction();
    const route = [
      { x: 0, y: 0 },
      { x: 70, y: 0 },
      { x: 70, y: 90 },
    ];
    conns[1].setFixedRoute(route);
    conns[1].setDest({ junction });
    router.processTransaction();
    router.moveShape(shapes[0], 0, 120);
    router.processTransaction();

    expect(routeOf(conns[1])).toEqual(pairs(route));
  });

  // junction을 공통 구간을 따라 옮길 때 그 구간은 남은 connector의 것이 된다.
  // 남은 connector가 고정 경로이면 그 경로를 덮어썼다.
  it("junction을 옮기는 hyperedge 개선이 옆의 고정 경로를 덮어쓰지 않는다", ({ Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    const target = router.addJunction({ x: 295, y: 157 });
    const other = router.addJunction({ x: 7, y: 365 });
    router.addConnector({ junction: target }, { x: 258, y: 165, directions: 1 });
    router.addConnector({ junction: target }, { x: 335, y: 61, directions: 1 });
    const conn = router.addConnector({ junction: other }, { junction: target });
    router.moveJunction(target, { x: 370, y: 361 });
    router.processTransaction();
    const route = routeOf(conn);

    conn.setFixedExistingRoute();
    router.processTransaction();

    expect(routeOf(conn)).toEqual(route);
  });
});

// libavoid의 경로 단순화는 두 번 적용하면 결과가 달라질 수 있다. 정렬 nudging은 처리할
// 때마다 모든 정렬 경로를 다시 단순화한다.
describe.each(BUILDS)("$name build: 고정 경로의 단순화", (build) => {
  const it = bindingTest(build);

  it("되돌아가는 고정 경로는 처리해도 setFixedRoute 직후의 경로 그대로다", ({ Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    const conn = router.addConnector({ x: 0, y: 0 }, { x: 10, y: 10 });
    conn.setFixedRoute([
      { x: 192, y: 122 },
      { x: 182, y: 122 },
      { x: 246, y: 122 },
      { x: 246, y: 386 },
      { x: 246, y: 122 },
    ]);
    const route = routeOf(conn);

    router.processTransaction();

    expect(routeOf(conn)).toEqual(route);
  });
});
