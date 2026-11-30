// 두 끝이 같은 junction인 connector에 checkpoint가 있으면, libavoid의 hyperedge 개선
// 단계가 그 junction의 tree node를 둘 만들어 잘못된 메모리에 접근했다. release build에서는
// processTransaction()이 끝나지 않거나 abort했다.
// tools/patches/의 patch가 원인을 고친다.
// 결함이 돌아오면 wasm 안의 동기 무한 반복이 테스트 process 전체를 멈춘다. vitest의
// testTimeout은 동기 반복을 끊지 못하고, 별도 파일로 두어도 막지 못한다. 실행이 끝나지
// 않으면 이 파일을 먼저 의심한다.
import { describe, expect } from "vitest";
import { BUILDS, bindingTest, routeOf } from "./helpers.mjs";

describe.each(BUILDS)("$name build: 두 끝이 같은 junction인 connector", (build) => {
  const it = bindingTest(build);

  // 고친 뒤에는 hyperedge 개선이 이 connector를 건너뛴다. 경로는 개선을 끈 router의 경로와 같다.
  it.for([
    ["PolyLineRouting", 1],
    ["OrthogonalRouting", 2],
  ])("%s router는 checkpoint가 있어도 개선을 끈 router와 같은 경로를 낸다", ([, flags], { Avoid, newRouter }) => {
    const route = (improve) => {
      const router = newRouter(flags);
      router.setRoutingOption(Avoid.RoutingOption.improveHyperedgeRoutesMovingJunctions, improve);
      const junction = router.addJunction({ x: 89, y: 166 });
      const conn = router.addConnector({ junction }, { junction });
      conn.setRoutingCheckpoints([{ x: 94, y: 7 }]);
      expect(router.processTransaction()).toBe(true);
      return routeOf(conn);
    };

    const improved = route(true);

    expect(improved[0]).toEqual([89, 166]);
    expect(improved).toEqual(route(false));
  });

  it("setDest()로 두 끝이 같은 junction이 되어도 라우팅한다", ({ Avoid, newRouter }) => {
    const router = newRouter(Avoid.RouterFlag.OrthogonalRouting);
    const junction = router.addJunction({ x: 89, y: 166 });
    const conn = router.addConnector({ junction }, { x: 300, y: 100 });
    conn.setRoutingCheckpoints([{ x: 94, y: 7 }]);
    router.processTransaction();

    conn.setDest({ junction });

    expect(router.processTransaction()).toBe(true);
    expect(routeOf(conn).at(-1)).toEqual([89, 166]);
  });
});
