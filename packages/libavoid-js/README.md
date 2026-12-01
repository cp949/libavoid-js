# @cp949/libavoid-js

[libavoid](https://www.adaptagrams.org/documentation/libavoid.html)의 JavaScript·TypeScript 포트다. libavoid는 다이어그램에서 객체를 피해 connector를 routing하는 C++ 라이브러리이며, 이 패키지는 이를 WebAssembly로 컴파일했다.

- connector(edge)가 도형을 돌아가도록 routing한다.
- 꺾은선 또는 직교(orthogonal) 경로를 만든다.
- 도형이 움직이면 경로를 증분 갱신한다.

[Connector 안내](docs/connectors.md) ·
[Web Worker 안내](docs/web-worker.md) ·
[문제 해결](docs/troubleshooting.md) ·
[API 타입 선언](typings/libavoid.d.ts) ·
[변경 이력](CHANGELOG.md)

연결된 문서와 타입 선언의 주석은 영어다.

## 설치

```sh
npm install @cp949/libavoid-js
```

웹 브라우저와 Node.js에서 동작한다. TypeScript 타입 선언이 들어 있다. 지원 범위는 다음과 같다.

- Node.js: 22 이상을 지원한다(`package.json`의 `engines`). CI가 시험하는 버전 목록의 원천은 [.github/workflows/ci.yml](https://github.com/cp949/libavoid-js/blob/master/.github/workflows/ci.yml)이다.
- 브라우저: CI는 Playwright가 제공하는 Chromium, Firefox, WebKit으로 시험한다. WebKit 시험은 Safari 시험과 같지 않다.
- WebAssembly glue가 요구하는 하한: Chrome 95, Firefox 100, Safari 15.4, Node.js 18.3.0. 그 아래에서는 동작하지 않는다. 하한과 시험 범위 사이의 버전은 시험하지 않는다.

0.4.x 또는 0.5 beta에서 올린다면 [migration 안내](docs/migration-0.5.md)를 본다.

## 빠른 시작

```js
import { AvoidLib } from '@cp949/libavoid-js';

await AvoidLib.load(); // wasm 위치를 지정하려면: AvoidLib.load('/path/to/libavoid.wasm')
const Avoid = AvoidLib.getInstance();

const router = new Avoid.Router(Avoid.RouterFlag.OrthogonalRouting);
router.setRoutingParameter(Avoid.RoutingParameter.shapeBufferDistance, 10);

// 도형: 사각형(왼쪽 위 좌표 + 크기) 또는 다각형
const a = router.addShape({ x: 0, y: 0, width: 100, height: 50 });
const b = router.addShape({ x: 300, y: 150, width: 100, height: 50 });

// pin: connector가 붙는 지점. 도형 크기에 대한 비율로 지정한다.
a.addPin({ classId: 1, x: 1, y: 0.5, directions: Avoid.ConnDirFlag.ConnDirRight });
b.addPin({ classId: 1, x: 0, y: 0.5, directions: Avoid.ConnDirFlag.ConnDirLeft });

const conn = router.addConnector({ shape: a, pin: 1 }, { shape: b, pin: 1 });
conn.setCallback((c) => console.log(c.displayRoute())); // [Point { x, y }, ...]

router.processTransaction(); // 바뀐 것을 모두 routing한다

router.moveShape(b, 0, 40); // 이동량, 또는 새 사각형·다각형을 넘긴다
router.processTransaction();

router.delete(); // router와 거기에 추가한 모든 객체를 해제한다
```

- 변경(`add*`, `moveShape`, `delete` 등)은 모아 두었다가 `router.processTransaction()`에서 함께 routing한다. 이때 경로가 바뀐 connector의 callback을 호출한다.
- `.delete()`가 필요한 것은 router뿐이다. router를 해제하면 추가한 객체도 모두 해제된다.
- 점, 사각형, 경로는 일반 JavaScript 값이다.

C++ 쪽 assert가 실패하면 wasm module이 abort한다. abort한 module은 다시 쓸 수 없고, 그 module의 router도 모두 잃는다. abort 뒤의 `delete()`와 `using` 정리는 wasm을 부르지 않고 객체를 삭제됨으로만 표시하므로, 원래 오류를 가리지 않는다. `AvoidLib.onAbort`에 함수를 두면 abort 이유를 받는다. 그 뒤 `AvoidLib.load()`를 다시 부르면 새 module을 만든다. 인자를 생략하면 abort한 module과 같은 wasm을 쓴다. `createAvoidLib()`는 부를 때마다 독립 module을 만든다. 한 module이 abort해도 다른 module은 계속 쓸 수 있다. 자세한 내용은 [문제 해결](docs/troubleshooting.md#error-program-has-already-aborted)에 있다. Web Worker로 module을 격리하고 복구하는 방법은 [Web Worker 안내](docs/web-worker.md)에 있다.

## 안내 문서

- [Connector 안내](docs/connectors.md): transaction과 callback, connector 끝점, pin, junction, 고정 경로
- [Web Worker 안내](docs/web-worker.md): Worker에서 routing하기, abort 복구, 같은 thread에서의 격리
- [문제 해결](docs/troubleshooting.md)

전체 API 설명은 TypeScript 타입 선언 [typings/libavoid.d.ts](typings/libavoid.d.ts)의 주석에 있다.

## 통합

libavoid-js는 직접 만든 다이어그램 renderer와 함께 쓰거나, 기존 다이어그램 framework와의 통합을 통해 쓸 수 있다. 아래 통합은 원본 `libavoid-js`를 routing 엔진으로 쓴다. `@cp949/libavoid-js`와 호환되는지는 확인하지 않았다. 설치 방법, 지원 버전, WebAssembly 파일 설정은 각 프로젝트의 문서를 따른다.

- [JointJS: @joint/router-avoid](https://docs.jointjs.com/learn/features/automatic-layouts/standalone-link-routing/): JointJS graph와 통합한다. 요소와 link의 변경을 추적해 connector 경로를 갱신한다. Web Worker에서의 routing을 지원한다.
- [Sprotty: sprotty-routing-libavoid](https://github.com/Aksem/sprotty-routing-libavoid): Sprotty에 libavoid 기반 edge routing을 더한다. 설정 방법과 사각형·타원·마름모용 anchor를 제공한다.
- [ELK JSON: @mr_mint/elkjs-libavoid](https://github.com/MrMint/elkjs-libavoid): ELK JSON graph에서 node를 피해 edge를 routing한다. ELK.js나 다른 도구로 node를 배치한 뒤, 그 위치를 유지한 채 connector 경로를 계산한다.

## 상용 제품에서 쓰기

이 절은 법률 자문이 아니며, 라이선스 의무는 [LICENSE](LICENSE) 원문과 법률 전문가의 확인에 따라 판단해야 한다.

- 라이선스: `LGPL-2.1-or-later`다. 원문은 패키지의 [LICENSE](LICENSE)다.
- 배포물의 wasm: `dist/libavoid.wasm`에는 컴파일한 libavoid가 들어 있다. [포함된 다른 구성 요소](#포함된-다른-구성-요소)의 코드도 들어 있다.
- 배포물의 JS: 같은 패키지의 `dist/index.js`(`browser` 조건), `dist/index-node.mjs`(`node` 조건) 등이다. 두 파일에는 Emscripten이 생성한 loader가 들어 있다.
- 번들러: 아래는 `load()`를 인자 없이 부르는 browser용 production build에서 확인한 구성이다. 다른 번들러와 설정은 확인하지 않았다. 설정은 [문제 해결](docs/troubleshooting.md#the-wasm-file-is-not-found)에 있다.
  - webpack 5, Vite: JS는 앱 bundle에 합치고 `libavoid.wasm`은 별도 asset 파일로 내보낸다.
  - esbuild(`format: "esm"`): JS는 bundle에 합친다. wasm은 내보내지 않으므로 별도 파일로 직접 복사한다.
- wasm 지정: `AvoidLib.load(wasm)`와 `createAvoidLib({ wasm })`에는 wasm의 위치(path 또는 URL)나 컴파일한 `WebAssembly.Module`을 지정할 수 있다. API 계약이 받는 것은 같은 패키지 버전의 `libavoid.wasm`뿐이다. 계약은 [typings/libavoid.d.ts](typings/libavoid.d.ts)의 `AvoidLib.load()` 주석에 있다.
- source: 위치는 아래 [source와 라이선스](#source와-라이선스) 절에 있다.

### 포함된 다른 구성 요소

아래 코드는 build에 쓰는 Emscripten image(`tools/generate.py`의 `EMSDK_IMAGE`)에서 온다. 라이선스 표기는 그 image에 든 파일의 표기이며, 경로는 image의 `/emsdk/upstream/emscripten/` 기준이다.

| 구성 요소 | 들어 있는 파일 | 라이선스 표기 (확인한 파일) |
| --------- | -------------- | --------------------------- |
| Emscripten의 runtime, embind, 이 표의 다른 행에 없는 Emscripten system library | wasm, JS loader | MIT와 University of Illinois/NCSA, 두 라이선스 (`LICENSE`) |
| libc++, libc++abi, libunwind, compiler-rt | wasm | Apache License v2.0 with LLVM Exceptions이며 Legacy LLVM License 절도 있음 (`system/lib/`의 `libcxx`, `libcxxabi`, `libunwind`, `compiler-rt` 폴더의 `LICENSE.TXT`) |
| musl (Emscripten libc의 일부) | wasm | MIT이며 다른 저작권 표기가 있는 부분을 따로 적음 (`system/lib/libc/musl/COPYRIGHT`) |
| dlmalloc | wasm | public domain으로 공개했다는 표기와 CC0 1.0 링크 (`system/lib/dlmalloc.c` 머리말) |

- 이 구성 요소들의 라이선스 원문과 고지, libavoid 파일 머리말의 출처 표기는 패키지의 [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt)에 있다. 패키지의 `LICENSE`는 LGPL 2.1 원문이다.
- 앱을 배포할 때 이 파일이 번들 결과에 들어가는지는 앱의 build 설정에 달려 있다.
- 구성 요소 목록은 release build의 linker trace로 확인했다. 각 구성 요소 안의 파일별 저작권 표기는 모두 확인하지 않았으므로 고지가 빠졌을 수 있다.

## 버전과 호환성

공개 API는 [typings/libavoid.d.ts](typings/libavoid.d.ts)에 선언된 것이다. `_`로 시작하는 메서드, `src/` 내부, wasm module의 export는 공개 API가 아니다.

`1.0.0` 전에는 호환되지 않는 변경을 minor 버전에서 한다. 아래도 minor 버전에서 한다.

- 아래 표에서 major인 변경
- 이전에 동작하던 입력을 거부하는 변경
- 이전에 abort하던 입력을 오류로 거부하는 변경

`1.0.0`부터는 semver를 따른다.

| 버전 | 변경 |
| ---- | ---- |
| major | 공개 API의 제거나 의미 변경, 던지는 오류 종류의 변경, `engines.node` 하한 상향, 지원 브라우저 하한 상향 |
| minor | 공개 API 추가, 이전에 abort하던 입력을 오류로 거부하는 변경 |
| patch | 버그 수정, libavoid patch, 문서 |

- 경로 좌표: 같은 입력의 경로가 minor와 patch 버전에서 바뀔 수 있다. 보장 대상은 장애물 회피, 직교 여부 같은 경로의 성질뿐이다. 경로가 장애물을 지날 수 있는 경우는 [typings/libavoid.d.ts](typings/libavoid.d.ts)의 `hasValidRoute()`, `hasCrossingObstacles()`, `setFixedRoute()` 주석에 있다.
- `libavoid.wasm`과 JS의 버전 조합: [typings/libavoid.d.ts](typings/libavoid.d.ts)의 `AvoidLib.load()` 주석을 따른다.

## 기여와 문의

버그 신고, 기능 제안, 질문은 [GitHub Issues](https://github.com/cp949/libavoid-js/issues)에 남긴다. pull request도 받는다. build와 테스트 방법은 [CONTRIBUTING.md](https://github.com/cp949/libavoid-js/blob/master/CONTRIBUTING.md)에 있다.

## source와 라이선스

이 패키지의 라이선스는 LGPL-2.1-or-later다. WebAssembly module에는 변경을 적용한 libavoid를 컴파일한 코드가 들어 있다. libavoid 밖의 코드와 그 라이선스 표기는 [포함된 다른 구성 요소](#포함된-다른-구성-요소)에 있다.

배포한 버전의 source는 [이 저장소](https://github.com/cp949/libavoid-js/tags)의 `v<버전>` 태그에 있으며, 위치는 `packages/libavoid-js/`다.

- binding: `embind/`
- build script: `tools/generate.py`
- libavoid에 적용한 변경: `tools/patches/`

patch는 [Aksem/adaptagrams](https://github.com/Aksem/adaptagrams)의 `1.0.9` 태그에 적용한다.

## 원본 프로젝트

[Aksem/libavoid-js](https://github.com/Aksem/libavoid-js)를 fork했다. npm의 `libavoid-js` 패키지는 원본 프로젝트가 배포하며 이 fork의 변경이 들어 있지 않다.
