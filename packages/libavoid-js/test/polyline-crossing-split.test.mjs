// crossingPenalty나 fixedSharedPathPenalty가 0보다 크면 libavoid는 경로가 서로 겹치는 점에서
// segment를 나눠 crossing을 센다. polyline 경로의 대각선 segment 끝점이 shape 꼭짓점이
// 아니고(예: junction, shape pin), 다른 connector의 checkpoint가 그 segment 위에 정확히
// 놓이면, 나눈 점의 vertex 번호를 정하는 midVertexNumber()가 수평·수직 segment만 가정한
// assert(connector.cpp)로 module 전체를 abort시켰다. tools/patches/의 patch가 원인을 고친다.
// abort는 같은 파일의 다른 테스트까지 실패시키므로 별도 파일로 둔다.
import { describe, expect } from "vitest";
import { BUILDS, bindingTest, routeOf } from "./helpers.mjs";

describe.each(BUILDS)("$name build: checkpoint가 polyline 대각선 위에 놓인 crossing 계산", (build) => {
  const it = bindingTest(build);

  it.for([
    ["crossingPenalty", "junction"],
    ["crossingPenalty", "shape pin"],
    ["fixedSharedPathPenalty", "junction"],
  ])("%s가 있을 때 %s에서 나가는 대각선 경로를 abort 없이 라우팅한다", ([parameter, source], { Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.PolyLineRouting);
    router.setRoutingParameter(Avoid.RoutingParameter[parameter], 200);
    let end;
    if (source === "junction") {
      end = { junction: router.addJunction({ x: 0, y: 0 }) };
    } else {
      const shape = router.addShape({ x: -10, y: -10, width: 10, height: 10 });
      shape.addPin({ classId: 1, x: 1, y: 1 });
      end = { shape, pin: 1 };
    }
    const diagonal = router.addConnector(end, { x: 100, y: 100 });
    // checkpoint (50, 50)이 diagonal의 경로 (0, 0)-(100, 100) 위에 놓인다.
    const bent = router.addConnector({ x: 0, y: 100 }, { x: 100, y: 60 });
    bent.setRoutingCheckpoints([{ x: 50, y: 50 }]);

    expect(router.processTransaction()).toBe(true);

    expect(routeOf(diagonal)[0]).toEqual([0, 0]);
    expect(routeOf(diagonal).at(-1)).toEqual([100, 100]);
    expect(routeOf(bent)).toEqual([
      [0, 100],
      [50, 50],
      [100, 60],
    ]);
  });
});
