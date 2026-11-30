// checkpoint 때문에 한 connector의 경로가 자기 자신과 겹쳐 지나가면, nudging이 같은
// connector의 두 segment를 "끝점을 공유하는 두 connector" 목록에서 찾다가
// assert(orthogonal.cpp, UnsignedPair)로 module 전체를 abort시켰다.
// nudgeSharedPathsWithCommonEndPoint를 끈 router에서만 그 목록을 찾는다.
// tools/patches/의 patch가 원인을 고친다.
// abort는 같은 파일의 다른 테스트까지 실패시키므로 별도 파일로 둔다.
import { describe, expect } from "vitest";
import { BUILDS, bindingTest, isOrthogonal, routeOf, segmentsOf } from "./helpers.mjs";

// 점이 경로의 어느 segment 위에 있는지.
function onRoute([x, y], route) {
  return segmentsOf(route).some(
    ([[x1, y1], [x2, y2]]) =>
      x >= Math.min(x1, x2) && x <= Math.max(x1, x2) && y >= Math.min(y1, y2) && y <= Math.max(y1, y2),
  );
}

describe.each(BUILDS)("$name build: 자기 자신과 겹치는 정렬 경로의 nudging", (build) => {
  const it = bindingTest(build);

  it("checkpoint로 되돌아오는 경로를 abort 없이 라우팅한다", ({ Avoid, newRouter }) => {
    const { RoutingOption, ConnDirFlag } = Avoid;
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    router.setRoutingOption(RoutingOption.nudgeSharedPathsWithCommonEndPoint, false);
    router.setRoutingOption(RoutingOption.nudgeOrthogonalSegmentsConnectedToShapes, true);
    const conn = router.addConnector({ x: 127, y: 25 }, { x: 135, y: 200, directions: ConnDirFlag.ConnDirUp });
    const checkpoints = [
      [169, 73],
      [127, 195],
    ];
    conn.setRoutingCheckpoints(checkpoints.map(([x, y]) => ({ x, y })));

    expect(router.processTransaction()).toBe(true);

    const route = routeOf(conn);
    expect(isOrthogonal(route)).toBe(true);
    expect(route[0]).toEqual([127, 25]);
    expect(route.at(-1)).toEqual([135, 200]);
    for (const checkpoint of checkpoints) expect(onRoute(checkpoint, route)).toBe(true);
  });
});
