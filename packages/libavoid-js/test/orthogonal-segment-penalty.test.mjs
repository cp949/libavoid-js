// OrthogonalRouting을 쓰는 router에서 segmentPenalty를 0으로 두면 libavoid가 정렬 경로를
// 찾다가 assert(makepath.cpp, estimatedCostSpecific)로 module 전체를 abort시켰다.
// src/api.js가 이 값을 wasm 호출 전에 거부한다.
// 고치기 전에는 abort가 같은 파일의 다른 테스트까지 실패시켜 별도 파일로 둔다.
import { describe, expect } from "vitest";
import { BUILDS, bindingTest, isOrthogonal, routeOf } from "./helpers.mjs";

describe.each(BUILDS)("$name build: 정렬 router의 segmentPenalty 0", (build) => {
  const it = bindingTest(build);

  it.for([
    ["OrthogonalRouting", 2],
    ["OrthogonalRouting | PolyLineRouting", 3],
  ])("%s router는 segmentPenalty 0을 RangeError로 거부하고 계속 라우팅한다", ([, flags], { Avoid, newRouter }) => {
    const router = newRouter(flags);
    router.addShape({ x: 40, y: 0, width: 20, height: 40 });
    const conn = router.addConnector({ x: 0, y: 20 }, { x: 100, y: 20 });
    conn.setRoutingType(Avoid.ConnType.ConnType_Orthogonal);

    let error;
    try {
      router.setRoutingParameter(Avoid.RoutingParameter.segmentPenalty, 0);
    } catch (e) {
      error = e;
    }

    // 값을 받아 버리면 여기서 module이 abort한다.
    expect(router.processTransaction()).toBe(true);
    expect(error).toBeInstanceOf(RangeError);
    expect(isOrthogonal(routeOf(conn))).toBe(true);
    expect(routeOf(conn).length).toBeGreaterThan(2);
  });

  it("PolyLineRouting만 쓰는 router는 segmentPenalty 0을 받는다", ({ Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.PolyLineRouting);
    const conn = router.addConnector({ x: 0, y: 20 }, { x: 100, y: 20 });

    router.setRoutingParameter(Avoid.RoutingParameter.segmentPenalty, 0);

    expect(router.processTransaction()).toBe(true);
    expect(routeOf(conn)).toEqual([
      [0, 20],
      [100, 20],
    ]);
  });
});
