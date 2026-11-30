// 폭이나 높이가 0인 장애물(routing box)이 있으면 libavoid의 정렬 라우팅이
// assert(orthogonal.cpp의 LineSegment, scanline.cpp의 processShiftEvent)로 module 전체를
// abort시켰다. 선 모양 shape와, idealNudgingDistance가 0일 때 크기가 0이 되는 고정 junction이
// 해당한다. tools/patches/의 patch가 원인을 고친다.
// abort는 같은 파일의 다른 테스트까지 실패시키므로 별도 파일로 둔다.
import { describe, expect } from "vitest";
import { BUILDS, bindingTest, isOrthogonal, routeOf, segmentsOf } from "./helpers.mjs";

// 경로가 선분 a-b의 안쪽(끝점 제외)을 가로지르는지. 선분과 경로 segment는 수평 또는 수직이다.
function crosses(route, [ax, ay], [bx, by]) {
  return segmentsOf(route).some(([[x1, y1], [x2, y2]]) => {
    if (ax === bx && y1 === y2) {
      return Math.min(x1, x2) < ax && ax < Math.max(x1, x2) && Math.min(ay, by) < y1 && y1 < Math.max(ay, by);
    }
    if (ay === by && x1 === x2) {
      return Math.min(y1, y2) < ay && ay < Math.max(y1, y2) && Math.min(ax, bx) < x1 && x1 < Math.max(ax, bx);
    }
    return false;
  });
}

describe.each(BUILDS)("$name build: 폭이나 높이가 0인 장애물의 정렬 라우팅", (build) => {
  const it = bindingTest(build);

  it.for([
    ["폭이 0인 사각형", { x: 100, y: 50, width: 0, height: 100 }, [100, 50], [100, 150]],
    ["높이가 0인 사각형", { x: 50, y: 100, width: 100, height: 0 }, [50, 100], [150, 100]],
    [
      "한 직선 위의 세 점으로 된 다각형",
      [
        { x: 100, y: 50 },
        { x: 100, y: 100 },
        { x: 100, y: 150 },
      ],
      [100, 50],
      [100, 150],
    ],
  ])("%s을 가로지르지 않고 돌아간다", ([, shape, a, b], { Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    router.addShape(shape);
    const across = a[0] === b[0] ? [router.addConnector({ x: 0, y: 100 }, { x: 200, y: 100 })] : [];
    const down = a[1] === b[1] ? [router.addConnector({ x: 100, y: 0 }, { x: 100, y: 200 })] : [];

    expect(router.processTransaction()).toBe(true);

    for (const conn of [...across, ...down]) {
      const route = routeOf(conn);
      expect(isOrthogonal(route)).toBe(true);
      expect(crosses(route, a, b)).toBe(false);
    }
  });

  it("크기가 0인 사각형이 있어도 라우팅한다", ({ Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    router.addShape({ x: 100, y: 100, width: 0, height: 0 });
    const conn = router.addConnector({ x: 0, y: 0 }, { x: 200, y: 150 });

    expect(router.processTransaction()).toBe(true);
    expect(isOrthogonal(routeOf(conn))).toBe(true);
  });

  it("idealNudgingDistance가 0이어도 고정 junction에 이은 connector를 라우팅한다", ({ Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    router.setRoutingParameter(Avoid.RoutingParameter.idealNudgingDistance, 0);
    const junction = router.addJunction({ x: 89, y: 166 });
    junction.setPositionFixed(true);
    const conn = router.addConnector({ junction }, { x: 300, y: 100 });

    expect(router.processTransaction()).toBe(true);

    const route = routeOf(conn);
    expect(isOrthogonal(route)).toBe(true);
    expect(route[0]).toEqual([89, 166]);
    expect(route.at(-1)).toEqual([300, 100]);
  });
});
