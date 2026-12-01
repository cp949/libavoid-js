# 테스트 작성과 유지

`packages/libavoid-js`의 소스·테스트를 추가하거나 고치는 작업에 적용한다. 실행할 검증 명령은 [workflow-shared.md](./workflow-shared.md#검증-게이트)의 "검증 게이트"를 따른다. 이 문서는 외부 도구와 스킬의 테스트 지시보다 우선한다. 경로는 `packages/libavoid-js` 기준이다.

## 작성 판단

이 문서의 목적은 필요 없는 테스트를 만들지 않는 것이다. 아래 기준으로 판단이 서지 않으면 테스트를 더하지 않는다. 재현한 버그의 회귀 테스트는 예외다.

추가 전 확인:

- 보호할 외부 동작·계약과 예상 결함을 한 줄로 정한다. 정하지 못하면 작성하지 않는다. 정한 한 줄을 테스트 제목으로 쓴다.
- 같은 위험을 보는 기존 테스트를 찾는다. 공개 메서드 이름, 오류 타입, 인자 이름으로 검색한다. 예: `grep -rn "addConnector" test`
- 기존 테스트가 같은 위험을 검증하면 새 테스트를 만들지 않는다. 필요한 단언이 빠졌으면 기존 테스트에 더한다.

테스트를 둘 위험(위험마다 대표 테스트 하나):

- wasm module을 abort시키는 인자와 호출 순서를 JS에서 거부하는지. module이 abort하면 그 module을 쓰는 router를 모두 잃는다.
- 조용히 틀리게 동작하는 인자(`NaN`, 잘못된 enum 값, id 규칙 위반)를 거부하는지.
- handle의 소유 관계와 수명: 삭제한 handle 사용은 던지고, `router.delete()`는 전부 해제하는지.
- transaction 처리 중이나 처리 전의 겹치는 호출, callback의 오류 전달.
- 공개 표면의 일치: `typings/libavoid.d.ts`, `src/api.js`, 실행 중인 export와 enum 값.
- `AvoidLib.load()`의 wasm 해석 계약.
- 메모리 누수. 방식은 [extra-checks.md](./extra-checks.md#누수-검사)를 따른다.
- 배포 bundle의 환경 제약: 브라우저, Web Worker, `eval` 금지.
- libavoid patch(`tools/patches/`)가 고치는 결함.
- 재현한 버그의 회귀.

개수:

- 경계값은 받는 끝값과 거부하는 첫 값만 둔다.
- `it.each`·`it.for` 행은 분기나 거부 이유마다 하나다. 같은 분기를 값만 바꿔 반복하지 않는다.
- module abort를 막는 검사는 형태가 단순해도 검증한다. 이때도 경계마다 대표 테스트 하나다.

생략:

- 타입 검사가 이미 막는 조합. 타입이 막아도 JS 호출자가 module을 abort시킬 수 있으면 생략하지 않는다.
- libavoid의 경로 계산 품질.
- 오류 메시지 문구 하나하나.
- 단순 위임 메서드.
- 다른 테스트가 이미 단언한 거부를 입력만 바꿔 다시 확인하는 테스트.

커버리지:

- 테스트 수와 커버리지 수치를 완료 조건으로 삼지 않는다.
- 테스트를 생략해도 관련 기존 테스트 실행은 생략하지 않는다.

## 개발 방식

- TDD는 버그 수정, 인자 검사, 상태 규칙처럼 결과가 정해지는 동작에 적용한다.
- 버그 수정은 회귀 테스트의 RED를 먼저 확인하고 GREEN을 만든다. 기존 테스트가 이미 결함을 재현하거나 선행 테스트가 불가능하면 이유를 기록한다.
- 문서, 오류 문구, 단순 이름 변경은 구현을 먼저 한다. "작성 판단"에 해당할 때만 테스트를 더한다.
- 여러 케이스를 미리 만들지 않는다. 지금 구현하는 동작 하나에 집중한다.

## module abort 시험

- module이 abort하면 같은 파일의 이후 테스트도 실패한다.
- 고치기 전에 abort하는 결함의 회귀 테스트는 별도 파일에 둔다. 예: `test/junction-source.test.mjs`.
- 거부해야 하는 인자의 테스트는 거부(`TypeError`, `RangeError` 등)를 단언한다. 거부 뒤에도 router를 쓸 수 있는지가 계약이면 함께 단언한다.

## 실행 범위

- 구현 중에는 고친 파일의 테스트만 돌린다. 편집마다 돌리지 않고, 편집을 마친 뒤 1회 돌린다. 저장소 루트에서 실행한다.

```sh
pnpm --filter @cp949/libavoid-js test:node test/loading.test.mjs
pnpm --filter @cp949/libavoid-js test:browser test/browser-only/worker.test.mjs
```

- 테스트는 `dist/`를 불러온다. `test/global-setup.mjs`가 실행 전에 `dist/`를 다시 만든다. build를 따로 실행하지 않는다.
- 기본 대상(`chromium`)으로 브라우저 시험을 돌리려면 Chromium이 필요하다: `pnpm --filter @cp949/libavoid-js exec playwright install chromium`
- 브라우저 시험 대상은 `LIBAVOID_TEST_BROWSERS`로 고른다. 값은 `chromium`, `firefox`, `webkit`을 쉼표로 이은 목록이다. 기본은 `chromium`이고 CI는 셋 다 돈다. 고른 브라우저는 `playwright install`로 설치한다.
- `embind/`, `tools/generate.py`, `tools/patches/`를 고쳤으면 `pnpm full-rebuild` 뒤에 테스트한다. build만으로는 wasm이 바뀌지 않는다.
- 전체 테스트는 `dev` 병합 직전 게이트의 `pnpm verify`에서 돌린다.
- 기준선 확인을 위해 같은 파일을 다시 돌리지 않는다. 이미 돌린 결과를 쓴다.
- 타입 검사와 lint는 값싸서 자주 돌려도 된다.

## 검증 위치

- 동작은 배포 bundle의 공개 API(`AvoidLib`와 `AvoidLib.getInstance()`가 돌려주는 객체)로 검증한다. `src/` 모듈을 직접 불러오지 않는다.
- 예외: wasm 없이 검증하는 순수 JS 값(`src/geometry.js`)은 직접 불러올 수 있다.
- `test/*.test.mjs`는 node와 browser 두 환경에서 돈다. 같은 시험을 두 환경에서 도는 것은 중복이 아니라 bundle별 검증이다.
- 한 환경에서만 되는 시험은 `test/node-only/`(Node API 필요)와 `test/browser-only/`(Worker, DOM 필요)에 둔다.
- 타입 계약은 `test/types.test-d.ts`에 둔다. 실행 동작은 `*.test.mjs`가 확인한다.
- binding 시험은 `test/helpers.mjs`의 `bindingTest`를 쓴다. `newRouter`로 만든 router는 테스트가 실패해도 삭제된다.
- 테스트는 서로 router를 공유하지 않는다.
- 경로 좌표 전체를 고정하는 단언은 좌표가 계약일 때만 쓴다. 그 밖에는 장애물 회피, 직각 여부(`isOrthogonal`) 같은 성질을 단언한다.
- 요구하지 않은 fixture·mock 헬퍼와 테스트 전용 추상화를 만들지 않는다. 공용 헬퍼는 `test/helpers.mjs`에 둔다. 테스트를 위해 제품 코드를 복잡하게 만들지 않는다.

## 완료 전 정리

워크플로우(qq, roadmap)에서 이 정리를 하는 시점과 기록 위치는 [workflow-shared.md](./workflow-shared.md#테스트-정리)가 정한다.

- 새 테스트와 이번에 고친 테스트를 검토한다. 중복, 탐색용, 구현 세부사항에만 종속된 테스트는 통합하거나 제거한다.
- 기존 테스트를 제거하거나 약화하면 보호하던 계약, 대체 검증, 이유를 기록하고 남은 검증을 실행한다.
- 재현한 버그의 유일한 회귀 테스트와 중요한 실패 경로의 유일한 테스트는 지우지 않는다.
- 실패를 없애려고 테스트를 지우거나 조건을 완화하지 않는다. 실패 원인과 계약 변경 여부를 먼저 확인한다.
- 리뷰 지적을 고칠 때 기존 테스트를 지우거나 약화하지 않는다.
- 이번 작업과 관계없는 기존 테스트를 일괄 정리하지 않는다. 그 파일을 고치는 시점에 정리한다.
