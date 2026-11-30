// router별 JS 상태. libavoid가 검사하지 않거나 assert로 module을 abort시키는
// 조건을 src/api.js가 미리 막는 데 쓴다.

export function createRouterStates() {
  const states = new WeakMap(); // router -> RouterState
  return {
    of(router) {
      let state = states.get(router);
      if (!state) {
        states.set(
          router,
          (state = {
            // OrthogonalRouting flag로 만든 router인지. Router 생성자가 정한다.
            orthogonal: false,
            // 현재 transaction에서 추가한 shape, junction.
            pendingAdds: new Set(),
            // 아직 처리되지 않은 connector 끝 변경.
            // connector -> { source, destination }, 값은 연결 대상(shape, junction) 또는 null.
            pendingEnds: new Map(),
            // libavoid가 아직 갖고 있는 객체의 id(shape, junction, connector 공용).
            usedIds: new Set(),
            // 삭제 대기 중인 shape, junction의 id. 다음 처리에서 해제된다.
            retiringIds: [],
            // 실행 중인 processTransaction()마다 하나. 콜백이 던진 첫 예외를 담는다.
            frames: [],
            // 처리 중에 삭제를 요청받은 { connector, id }. 처리가 끝나면 해제한다.
            deferredDeletes: [],
          }),
        );
      }
      return state;
    },
    drop(router) {
      states.delete(router);
    },
  };
}
