# 01 wasm abort 처리

libavoid가 치명적 오류를 만나면 wasm module은 abort한다. abort한 module은 다시 쓸 수 없다. 이 문서는 abort 경로, 복구 구조, abort와 관련된 build 플래그의 이유를 다룬다.

- 공개 API 계약: `packages/libavoid-js/typings/libavoid.d.ts`의 주석
- 사용자 안내: `packages/libavoid-js/docs/troubleshooting.md`의 "`Error: program has already aborted!`"
- 구현: `packages/libavoid-js`의 `src/common.js`, `src/api.js`, `tools/generate.py`

이 문서의 glue는 Emscripten이 만드는 JS(`src/generated/`)다.

## abort 경로

C++ assert가 실패하면 아래 순서로 진행한다.

1. libavoid의 `COLA_ASSERT`는 C의 `assert`다(`Aksem/adaptagrams` 저장소 `cola/libavoid/assertions.h`).
2. 실패한 `assert`는 glue의 `__assert_fail`을 부른다.
3. `__assert_fail`은 glue의 `abort`에 이유를 넘긴다. 이유는 `Assertion failed: <식>, at: <파일>,<줄>,<함수>` 형태다.
4. glue의 `abort`는 아래를 차례로 한다.
   1. `Module.onAbort(이유)`를 부른다.
   2. `Aborted(이유)`를 `console.error`에 쓴다.
   3. module을 abort 상태로 표시한다.
   4. 초기화가 끝난 module이면 wasm export `__trap`을 불러 trap을 일으키려 한다. 초기화 중이면 `WebAssembly.RuntimeError`를 던진다.

glue의 `abort`로 들어가는 다른 경로가 있다.

| 원인 | 이유 문자열 |
| ---- | ----------- |
| C++ 코드의 `abort()`. 예: router가 소유한 객체의 소멸자를 직접 부른 경우 | `native code called abort()` |
| wasm 밖으로 나온 예외나 trap | `unhandled exception: ...` |
| 초기화 중 wasm 파일을 읽거나 compile하거나 instantiate하지 못한 경우. import가 맞지 않는 `LinkError`도 포함한다 | 읽기 실패, `CompileError`, `LinkError`의 내용 |

`load()`에 넘긴 `WebAssembly.Module`은 import가 맞지 않아도 `abort`를 거치지 않는다. `src/common.js`가 `instantiateWasm`의 실패를 `load()`의 reject로 넘긴다.

## abort 뒤의 호출 차단

`ABORT_ON_WASM_EXCEPTIONS=1`은 wasm export와 wasm table의 함수를 wrapper로 감싼다. wrapper는 두 가지를 한다.

- module이 abort 상태면 wasm을 부르지 않고 `Error: program has already aborted!`를 던진다.
- 가장 바깥 호출에서 abort가 아닌 예외가 나오면 `unhandled exception: ...`으로 abort한다.

사용자가 받는 첫 오류도 `Error: program has already aborted!`일 수 있다. C++ assert 실패에서 받는 첫 오류가 그렇다.

- `abort`가 trap을 일으키려고 부르는 `__trap`도 wrapper로 감싸져 있다.
- 그 시점의 module은 이미 abort 상태라서 wrapper가 `__trap`을 부르지 않고 이 오류를 던진다.
- 이 오류의 메시지에는 abort 이유가 없다. 이유는 `abortReason`, `onAbort`의 인자, console의 `Aborted(...)`에 있다.

## module 상태와 복구

abort한 module은 C++ 호출이 중간에 끊긴 상태다. 복구는 새 module을 만드는 것이다. 이전 module의 router와 handle은 새 module로 옮길 수 없다.

### abort 뒤의 delete

abort한 module의 wasm 호출은 모두 `Error: program has already aborted!`를 던진다. 정리 코드(`finally`, `using`)의 `delete()`가 이 오류를 던지면 abort를 일으킨 호출의 오류가 가려진다.

- `src/api.js`는 `abortReason`이 있으면 삭제 호출에서 wasm을 부르지 않는다. 대상은 모든 handle의 `delete()`와 `[Symbol.dispose]()`, `Router.deleteShape()`, `deleteJunction()`, `deleteConnector()`다.
- 이때 JS의 ownership만 정리한다. 객체와 그 객체가 소유한 객체를 삭제됨으로 표시한다. module을 보호하는 순서 검사(같은 transaction의 추가, 대기 중인 connector 끝)는 건너뛴다.
- raw `delete`를 부르지 않아 embind handle은 지워지지 않은 상태로 남는다. 그래서 `Router.isDeleted()`도 ownership을 본다. 이미 삭제한 객체를 다시 지우면 던진다.
- 삭제가 아닌 호출은 그대로 wasm을 불러 던진다.
- router, shape, junction, connector, pin은 embind의 raw pointer handle이라 `FinalizationRegistry`에 등록되지 않는다. 지우지 않은 handle이 GC될 때 wasm을 부르는 경로는 없다.

### 모든 module

`src/common.js`의 `createModule`이 `AvoidLib.load()`와 `createAvoidLib()`의 module을 만든다.

- 처음 받은 abort 이유만 남긴다.
- 초기화가 끝난 module이 abort하면 `abortReason`을 정하고 알림을 한 번 보낸다.
- 초기화 중의 abort는 이유만 남기고 알리지 않는다.
  - 초기화가 reject하면 `load()`나 `createAvoidLib()`가 reject한다. 따라서 load 실패는 `onAbort`를 부르지 않는다.
  - 초기화 중에 abort했는데 초기화가 resolve하면 그 module을 쓰지 않고 `the module aborted while loading` 오류를 던진다. 이 경우에도 `onAbort`를 부르지 않는다.
- glue는 abort하는 시점에 `Module.onAbort`를 읽는다. 사용자가 덮어쓰면 abort 감지가 꺼진다. 그래서 초기화 뒤에 읽기 전용이고 열거되지 않으며 다시 정의할 수 없는 속성(`configurable: false`)으로 다시 정의한다.
- 알림 callback이 던진 예외는 `console.error`로만 알린다. glue의 `abort` 안에서 예외가 나가면 원래 오류가 바뀌고 module이 abort 상태로 표시되지 않는다.

### createAvoidLib

- 호출마다 독립 module을 만든다. 한 module의 abort는 다른 module에 영향이 없다.
- 상태를 따로 두지 않는다. abort한 뒤의 복구는 호출자가 `createAvoidLib()`를 다시 부르는 것이다.
- `options.onAbort`는 이유를 인자로 받는다.

### AvoidLib

`AvoidLib`는 module 하나를 가진 singleton이다.

| 상태 | `avoidLib` | `getInstance()` |
| ---- | ---------- | --------------- |
| load 전 | `undefined` | `Avoid library should be initialized before using`을 던진다. |
| load됨 | module | module을 돌려준다. |
| abort됨 | `undefined` | abort 이유와 `load()`를 다시 부르라는 안내를 담아 던진다. |

| 사건 | 결과 |
| ---- | ---- |
| `load()` 성공 | load됨이 된다. 남아 있던 abort 이유를 지운다. |
| `load()`의 초기화가 reject함 | 상태가 바뀌지 않는다. abort됨이었으면 이전 이유가 남는다. `AvoidLib.onAbort`를 부르지 않는다. |
| 초기화가 resolve했지만 초기화 중에 abort함 | abort됨이 된다. `AvoidLib.onAbort`를 부르지 않는다. |
| 현재 module의 abort | abort됨이 된 뒤에 `AvoidLib.onAbort`를 부른다. |

abort됨에서 `load()`가 쓰는 wasm은 인자에 따라 다르다.

- 인자를 생략하면 abort한 module의 wasm 인자를 다시 쓴다. 그 사이에 다른 인자로 부른 `load()`가 실패했어도 같다. 그래서 wasm compile을 허용하지 않아 `WebAssembly.Module`을 넘기는 환경에서도 인자 없이 복구할 수 있다.
- 인자를 주면 이전 인자와 비교하지 않고 그 wasm을 쓴다.

load됨이거나 load 중일 때의 `load()`는 인자를 생략했거나 같으면 같은 module을 기다린다. 다른 인자면 reject한다.

## 두 단계의 방어

### 1차: JS 인자 검사

`src/api.js`는 abort를 일으키는 것으로 알려진 인자와 호출 순서를 wasm 호출 전에 거부한다.

- 오류가 `TypeError`, `RangeError`, `Error`로 나고 module은 계속 쓸 수 있다.
- 메시지에 호출한 공개 API의 이름이 있다.
- embind는 `NaN`과 `undefined` enum 값을 막지 않는다. 그래서 검사를 JS에 둔다.
- `ConnRef` callback의 예외는 wasm을 지나가지 않게 보관했다가 `processTransaction()`이 반환한 뒤 다시 던진다.

### 2차: C++ assert

JS 검사는 알려진 조건만 막는다. 나머지는 libavoid의 `COLA_ASSERT`에 도달해 abort하고, 위의 복구 구조로 처리한다.

`NDEBUG`는 정의하지 않는다. C++ assert를 켜 두는 이유는 아래와 같다.

- `NDEBUG`를 정의하면 `COLA_ASSERT`는 아무것도 하지 않는다.
- 그러면 libavoid는 깨진 전제 위에서 계속 실행한다. 틀린 경로, 해제된 메모리 접근, 끝나지 않는 실행으로 이어질 수 있다. `NDEBUG` build를 만들어 확인하지는 않았다.
- assert가 켜져 있으면 실패한 식, 파일, 줄이 abort 이유에 남는다. issue 보고에 이 정보를 쓴다.

## release build 플래그

아래 결정은 release build(`dist/`의 원본)에 적용한다. debug build는 `ASSERTIONS=1`과 `EXIT_RUNTIME=1`을 켠다. 아래 비교에는 debug build를 넣지 않았다. debug build의 `EXIT_RUNTIME=1`은 비교하지 않아 바꾸지 않은 설정이다.

플래그를 빼는 조건은 두 가지다.

- `pnpm verify`의 모든 시험이 통과한다.
- `abortReason`에 `Assertion failed`와 파일, 줄이 남고, glue에 `program has already aborted!`와 `onAbort`가 남는다.

측정 환경은 Intel Core i9-14900KF, Ubuntu 24.04(WSL2), Node 24.20.0이다. 브라우저 진단은 headless chromium에서 확인했다.

### ASSERTIONS=1: 유지

`ASSERTIONS=1`은 C++ assert와 별개인 Emscripten의 설정이다. 현재 release 설정에서 이 플래그를 빼도 abort 이유, `program has already aborted!`, `onAbort`는 남는다. 아래는 달라진다.

- import가 맞지 않는 `WebAssembly.Module`을 넘긴 `load()`의 오류가 `LinkError`에서 `TypeError`로 바뀌고, 메시지에서 import 이름이 빠진다. `packages/libavoid-js/test/loading.test.mjs`의 두 시험이 node와 chromium에서 실패한다.
- embind의 인자 개수 검사가 빠진다. JS 검사를 거치지 않는 `JunctionRef.setPositionFixed`, `ShapeConnectionPin.setExclusive`, `ConnRef.setHateCrossings`를 인자 없이 불러도 오류가 나지 않는다.
- embind의 타입 변환 검사가 빠진다. raw 메서드의 `double` 인자에 문자열을 넘겨도 오류가 나지 않는다.
- wasm 파일 위치가 틀리거나, 파일이 wasm이 아니거나, Content Security Policy가 compile을 막을 때의 `load()` 오류 메시지에 `. Build with -sASSERTIONS for more info.`가 붙는다. 패키지 사용자는 wasm을 다시 build하지 않는다.
- `dist/index.js`와 `dist/libavoid.wasm`의 `gzip -9` 크기 합은 현재 release 플래그로 202,363 byte, 이 플래그만 빼면 199,007 byte다. 3,356 byte(1.7%) 차이다. 두 값은 같은 `src/`로 쟀다. glue는 작아지지만 gzip한 wasm은 커진다.

### EXIT_RUNTIME=1: 제거

`EXIT_RUNTIME`은 program이 끝날 때 `atexit`에 등록한 함수를 실행할 수 있게 한다. release build에서 이 플래그를 빼도 동작은 같다.

- 컴파일하는 libavoid 소스와 `embind/bindings.cpp`에는 `exit()`와 `atexit()` 호출이 없다. module은 `main` 없이 library로 쓰고 종료하지 않는다.
- libavoid의 `abort()` 호출은 glue의 `abort`로 가며 이 플래그를 쓰지 않는다.
- 이 플래그를 빼도 `pnpm verify`의 모든 시험이 통과한다.
- 이 플래그를 뺀 build와 켠 build의 load 실패, abort, `Router.printInfo()` 출력은 minify된 이름과 stack의 위치만 다르다.

### 속도

플래그 조합 사이의 `processTransaction()` 평균 시간 차이는 같은 바이너리를 다시 잰 차이와 구분되지 않는다(`pnpm --filter @cp949/libavoid-js bench`, 225 connector 장면에서 같은 바이너리의 평균이 774 ms와 826 ms).

### 비교하지 않은 설정

`ABORT_ON_WASM_EXCEPTIONS=1`, `-fwasm-exceptions`, `EXCEPTION_STACK_TRACES`는 켜 둔다. 이 설정을 뺀 build는 비교하지 않았다.
