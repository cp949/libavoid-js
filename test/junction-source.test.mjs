// OrthogonalRouting에서 junction이 source이고 상대 점이 junction과 수평·수직으로
// 정렬되면 libavoid가 assert(makepath.cpp)로 module 전체를 abort시켰다.
// tools/patches/의 patch가 원인을 고친다.
// abort는 같은 파일의 다른 테스트까지 실패시키므로 별도 파일로 둔다.
import { describe, expect } from "vitest";
import { BUILDS, bindingTest, routeOf } from "./helpers.mjs";

const JUNCTION = { x: 100, y: 100 };
const WEST = { x: 0, y: 100 };
const OFF_AXIS = { x: 0, y: 130 };

describe.each(BUILDS)("$name build: junction이 source인 정렬 connector", (build) => {
  const it = bindingTest(build);

  const setup = (Avoid, newRouter) => {
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    return { router, junction: router.addJunction(JUNCTION) };
  };

  it.for([
    ["서쪽", WEST],
    ["동쪽", { x: 200, y: 100 }],
    ["북쪽", { x: 100, y: 0 }],
    ["남쪽", { x: 100, y: 200 }],
  ])("%s 점까지 직선으로 잇는다", ([, point], { Avoid, newRouter }) => {
    const { router, junction } = setup(Avoid, newRouter);
    const conn = router.addConnector({ junction }, point);

    expect(router.processTransaction()).toBe(true);

    expect(routeOf(conn)).toEqual([
      [100, 100],
      [point.x, point.y],
    ]);
  });

  it("경로는 junction을 destination으로 둔 경로를 뒤집은 것과 같다", ({ Avoid, newRouter }) => {
    const points = [WEST, { x: 300, y: 100 }, { x: 100, y: 250 }, { x: 40, y: 100 }];
    const routes = (junctionIsSource) => {
      const { router, junction } = setup(Avoid, newRouter);
      router.addShape({ x: 180, y: 80, width: 40, height: 40 });
      const conns = points.map((point) =>
        junctionIsSource
          ? router.addConnector({ junction }, point)
          : router.addConnector(point, { junction }),
      );
      router.processTransaction();
      return conns.map(routeOf);
    };

    const asDestination = routes(false);
    expect(routes(true)).toEqual(asDestination.map((route) => route.toReversed()));
  });

  it("setSource()로 junction이 source가 되어도 라우팅한다", ({ Avoid, newRouter }) => {
    const { router, junction } = setup(Avoid, newRouter);
    const conn = router.addConnector(OFF_AXIS, WEST);
    router.processTransaction();

    conn.setSource({ junction });
    router.processTransaction();

    expect(routeOf(conn)).toEqual([
      [100, 100],
      [0, 100],
    ]);
  });

  it("setDest()로 상대 점이 정렬되어도 라우팅한다", ({ Avoid, newRouter }) => {
    const { router, junction } = setup(Avoid, newRouter);
    const conn = router.addConnector({ junction }, OFF_AXIS);
    router.processTransaction();

    conn.setDest(WEST);
    router.processTransaction();

    expect(routeOf(conn)).toEqual([
      [100, 100],
      [0, 100],
    ]);
  });

  it("moveJunction()으로 정렬되어도 라우팅한다", ({ Avoid, newRouter }) => {
    const { router, junction } = setup(Avoid, newRouter);
    const conn = router.addConnector({ junction }, OFF_AXIS);
    router.processTransaction();

    router.moveJunction(junction, { x: 100, y: 130 });
    router.processTransaction();

    expect(routeOf(conn)).toEqual([
      [100, 130],
      [0, 130],
    ]);
  });
});
