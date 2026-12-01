# 추가 검사

vitest의 기능 시험 밖에서 도는 검사의 범위와 규칙이다. 테스트 작성 판단은 [testing.md](./testing.md)를 따른다. 명령은 저장소 루트에서 실행한다. 파일 경로는 `packages/libavoid-js` 기준이다. 각 스크립트의 동작과 설정 이유는 스크립트 머리 주석이 원천이다.

## 언제 무엇을 돌리나

`pnpm verify`는 lint, 포맷 검사, 타입 검사, 테스트(node, browser, 타입 시험), build, LICENSE 검사를 돌린다. 아래 검사는 `verify`에 없다.

| 고친 것 | 추가로 돌릴 검사 |
| ------- | ---------------- |
| `embind/`, `tools/generate.py`, `tools/patches/` | `pnpm full-rebuild`, `pnpm leakcheck` |
| 객체 생성·삭제와 callback 수명을 다루는 `src/` 코드 | `pnpm leakcheck` |
| `package.json`의 `exports`·`files`·`types`, 타입 선언 | `pnpm build`, `pnpm check:package`, `pnpm check:consume`, `pnpm check:bundlers` |
| wasm을 불러오는 코드(`src/common.js`, entry 파일) | `pnpm build`, `pnpm check:consume`, `pnpm check:bundlers` |
| 경로 계산 성능에 영향을 주는 build 설정 | bench(아래 "성능 측정") |

## 타입 시험

- 위치: `test/types.test-d.ts`. 설정: `tsconfig.json`.
- 패키지를 이름으로 import한다. 소비자와 같이 `dist/index.d.ts`로 해석되는지 본다.
- 실행하지 않고 타입만 검사한다. vitest의 node 프로젝트와 `pnpm check-types`가 검사한다.
- `typings/libavoid.d.ts`를 고치면 `pnpm build` 뒤에 `dist/*.d.ts`가 바뀐다. 패키지 폴더에서 `check-types`만 실행하면 이전 `dist`를 검사한다. 루트에서 `pnpm check-types`를 실행한다.

## 누수 검사

- 실행: `pnpm leakcheck`. Docker, Git, Python이 필요하다. `python` 명령이 있어야 한다.
- 위치: `tools/leakcheck/`. AddressSanitizer build를 만들고 아래 두 검사를 돌린다.
  - `scenarios.mjs`: 공개 API로 장면을 만들고 `router.delete()` 뒤에 남은 할당을 LeakSanitizer로 본다.
  - `gc-check.mjs`: 강제 GC로 JS 쪽이 callback과 handle을 놓는지 본다.
- 객체를 만드는 새 공개 메서드를 더하면 시나리오에 더한다.
- `expectLeak` 시나리오는 검사 자체의 대조군이다. 지우지 않는다.
- `known`은 알려진 누수의 이유를 적는 필드다. 실패를 없애려고 새로 붙이지 않는다.
- `test/node-only/memory.test.mjs`는 `verify`에서 도는 간단한 누수 확인이다. LeakSanitizer 검사를 대신하지 않는다.

## 소비 검사

- 실행: `pnpm build && pnpm check:consume`
- 위치: `scripts/check-consume.mjs`
- `npm pack` tarball을 workspace 밖에 설치하고 패키지 이름으로 불러와 connector 하나를 routing한다.
- `check:consume`은 Node 경로만 본다. 브라우저 경로는 browser 시험과 `check:bundlers`가 본다.
- 최소 집합만 둔다. 동작 규칙은 `test/`가 확인한다.
- CI의 `consume` 작업이 Node 버전별로 돌린다. 버전 목록의 원천은 `.github/workflows/ci.yml`이다.

번들러 경로:

- 실행: `pnpm build && pnpm check:bundlers`. Playwright의 chromium이 필요하다.
- 위치: `scripts/check-bundlers.mjs`. tarball 준비는 `scripts/pack-tarball.mjs`를 `check:consume`과 함께 쓴다.
- 같은 tarball을 webpack, Vite, esbuild로 묶고, Chromium에서 wasm을 불러와 connector 하나를 routing한다.
- production build만 본다. dev server는 검사하지 않는다.
- CI의 `bundlers` 작업이 돌린다.
- 번들러별 소비자 설정이 바뀌면 `docs/troubleshooting.md`의 "The wasm file is not found" 절을 함께 고친다.

## 패키지 검사

- 실행: `pnpm build && pnpm check:package`
- 위치: `scripts/check-package.mjs`
- 같은 tarball을 publint와 attw에 준다. 검사에서 빼는 항목과 이유는 스크립트 주석에 있다.
- 지원 범위(ESM 전용)가 바뀌면 빼는 항목을 다시 정한다.

## LICENSE 검사

- 실행: `pnpm check:license`. `verify`가 돌린다.
- 위치: `scripts/check-license.mjs`. 루트 `LICENSE`가 원본이다.
- tarball에 `THIRD-PARTY-NOTICES.txt`가 있는지도 본다. 내용은 검사하지 않는다. `EMSDK_IMAGE`를 바꿀 때의 확인은 `CONTRIBUTING.md`에 있다.

## 성능 측정

- 실행: `pnpm --filter @cp949/libavoid-js bench`, 브라우저는 `bench:browser`.
- 위치: `test/bench/`. `verify`와 CI에서 돌지 않는다.
- 비교는 같은 기계에서 변경 전후를 측정한다. 수치를 문서에 적을 때는 측정 환경을 함께 적는다.
