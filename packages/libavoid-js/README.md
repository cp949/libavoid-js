# @cp949/libavoid-js

[libavoid](https://www.adaptagrams.org/documentation/libavoid.html)의 JavaScript·TypeScript 포트다. libavoid는 다이어그램에서 객체를 피해 connector를 routing하는 C++ 라이브러리이며, 이 패키지는 이를 WebAssembly로 컴파일했다.

- connector(edge)가 도형을 돌아가도록 routing한다.
- 꺾은선 또는 직교(orthogonal) 경로를 만든다.
- 도형이 움직이면 경로를 증분 갱신한다.

[Connector 안내](docs/connectors.md) ·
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

C++ 쪽 assert가 실패하면 wasm module이 abort한다. abort한 module은 다시 쓸 수 없고, 그 module의 router도 모두 잃는다. `AvoidLib.onAbort`에 함수를 두면 abort 이유를 받는다. 그 뒤 `AvoidLib.load()`를 다시 부르면 새 module을 만든다. 인자를 생략하면 abort한 module과 같은 wasm을 쓴다. `createAvoidLib()`는 부를 때마다 독립 module을 만든다. 한 module이 abort해도 다른 module은 계속 쓸 수 있다. 자세한 내용은 [문제 해결](docs/troubleshooting.md#error-program-has-already-aborted)에 있다.

## 안내 문서

- [Connector 안내](docs/connectors.md): transaction과 callback, connector 끝점, pin, junction, 고정 경로
- [문제 해결](docs/troubleshooting.md)

전체 API 설명은 TypeScript 타입 선언 [typings/libavoid.d.ts](typings/libavoid.d.ts)의 주석에 있다.

## 통합

libavoid-js는 직접 만든 다이어그램 renderer와 함께 쓰거나, 기존 다이어그램 framework와의 통합을 통해 쓸 수 있다. 아래 통합은 원본 `libavoid-js`를 routing 엔진으로 쓴다. `@cp949/libavoid-js`와 호환되는지는 확인하지 않았다. 설치 방법, 지원 버전, WebAssembly 파일 설정은 각 프로젝트의 문서를 따른다.

- [JointJS: @joint/router-avoid](https://docs.jointjs.com/learn/features/automatic-layouts/standalone-link-routing/): JointJS graph와 통합한다. 요소와 link의 변경을 추적해 connector 경로를 갱신한다. Web Worker에서의 routing을 지원한다.
- [Sprotty: sprotty-routing-libavoid](https://github.com/Aksem/sprotty-routing-libavoid): Sprotty에 libavoid 기반 edge routing을 더한다. 설정 방법과 사각형·타원·마름모용 anchor를 제공한다.
- [ELK JSON: @mr_mint/elkjs-libavoid](https://github.com/MrMint/elkjs-libavoid): ELK JSON graph에서 node를 피해 edge를 routing한다. ELK.js나 다른 도구로 node를 배치한 뒤, 그 위치를 유지한 채 connector 경로를 계산한다.

## 기여와 문의

버그 신고, 기능 제안, 질문은 [GitHub Issues](https://github.com/cp949/libavoid-js/issues)에 남긴다. pull request도 받는다. build와 테스트 방법은 [CONTRIBUTING.md](https://github.com/cp949/libavoid-js/blob/master/CONTRIBUTING.md)에 있다.

## source와 라이선스

이 패키지의 라이선스는 LGPL-2.1-or-later다. WebAssembly module은 변경을 적용한 libavoid를 컴파일한 것이다.

배포한 버전의 source는 [이 저장소](https://github.com/cp949/libavoid-js/tags)의 `v<버전>` 태그에 있으며, 위치는 `packages/libavoid-js/`다.

- binding: `embind/`
- build script: `tools/generate.py`
- libavoid에 적용한 변경: `tools/patches/`

patch는 [Aksem/adaptagrams](https://github.com/Aksem/adaptagrams)의 `1.0.9` 태그에 적용한다.

## 원본 프로젝트

[Aksem/libavoid-js](https://github.com/Aksem/libavoid-js)를 fork했다. npm의 `libavoid-js` 패키지는 원본 프로젝트가 배포하며 이 fork의 변경이 들어 있지 않다.
