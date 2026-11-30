## 저장소 개요

`Aksem/libavoid-js`의 fork다. 라이브러리 `@cp949/libavoid-js`와 예제를 담은 pnpm + Turborepo 모노레포다.

- 구성과 명령은 `README.md`를 따른다.
- build와 디버깅은 `CONTRIBUTING.md`를 따른다.
- 배포 절차는 `packages/libavoid-js/docs/release.md`를 따른다.
- 공개 API의 원천은 `packages/libavoid-js/typings/libavoid.d.ts`다. 구현은 `src/api.js`다.
- upstream(`Aksem/libavoid-js`)에는 지시 없이 issue, pull request, push를 만들지 않는다.

## 커밋하는 생성물

생성물을 git에 커밋한다. 직접 고치지 않는다. 경로는 `packages/libavoid-js` 기준이다.

| 원본을 고친 곳 | 다시 만드는 명령 | 함께 커밋할 곳 |
| -------------- | ---------------- | -------------- |
| `src/`, `typings/`, `debug-src/` | `pnpm build` | `dist/`, `debug-dist/` |
| `embind/`, `tools/generate.py`, `tools/patches/` | `pnpm full-rebuild` (Docker, Git, Python 필요) | `src/generated/`, `debug-src/generated/`, `dist/`, `debug-dist/` |

- 테스트와 예제는 `dist/`를 불러온다. `src/`가 아니다.
- `pnpm test`와 `pnpm verify`는 `dist/`를 다시 만든다. 실행 뒤 `git status --short`에 남은 생성물은 같은 커밋에 넣는다.

## Agent skills

### Issue tracker

이슈는 fork의 GitHub Issues(`gh` CLI)로 관리한다. 규칙은 `docs/agents/issue-tracker.md`를 따른다.

### Triage labels

분류 상태는 기본 라벨 5개(`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`)와 분류 라벨 `bug`, `enhancement`로 관리한다. 규칙은 `docs/agents/triage-labels.md`를 따른다.

### Domain docs

단일 컨텍스트다. 용어 문서는 루트 `GLOSSARY.md`, 결정은 `docs/adr/`에 둔다. 읽기 규칙은 `docs/agents/domain.md`를 따른다.

### 주석·문서 작성

소스·테스트 주석과 문서는 `docs/agents/writing-styles.md`를 따른다. 글의 언어, 볼드, 버전 번호 규칙은 그 문서의 "저장소 고유 규칙"에 있다.

### 테스트 작성·유지

테스트 작성·유지 기준과 TDD 적용 범위는 `docs/agents/testing.md`를 따른다. 타입 시험, 누수 검사, 소비·패키지 검사의 범위와 규칙은 `docs/agents/extra-checks.md`를 따른다.

### 도구 이름

에이전트 도구와 스킬의 이름을 Git 추적 파일에 쓰지 않는다. 문서는 도구가 아니라 동작으로 쓴다. 예: "TDD 스킬을 따른다" 대신 "RED를 먼저 확인한다".

## 장기 설계

`docs/design/`은 소스코드만 봐서는 "왜 이렇게 했는가?"가 풀리지 않는 구조적 결정과 복잡한 동작을 기록한다. 사소한 것은 소스코드를 직접 읽게 한다.

기록하는 경우 (하나라도 해당):

- 코드를 보면 "왜 이렇게 했지?" 하고 의문이 드는 결정이다.
- 더 나은 방법이 있어 보이는데 제약 때문에 다르게 구현했다.
- 흐름이 복잡해서 코드를 읽어도 전체 구조를 파악하기 오래 걸린다.

기록하지 않는 경우:

- 코드와 타입에서 바로 읽히는 내용. 소스를 직접 읽는다.
- 공개 API 계약. `typings/libavoid.d.ts`의 주석에 둔다.
- 한 함수 안에서 끝나는 구현 방식. 그 소스의 주석에 둔다.
- 한 작업의 진행 과정과 임시 결정. `_works/`와 커밋 메시지에 둔다.

`docs/adr/`와의 구분:

- `docs/adr/`: 방향. 되돌리기 비싼 큰 결정과 대안 비교를 적는다.
- `docs/design/`: 그 방향을 소스코드에서 어떻게 구현했고 왜 그 구조인지 적는다.
- 방향을 바꾸는 결정은 ADR에 쓴다. design은 근거가 되는 ADR을 가리킨다.
- ADR 없이 코드의 구조적 결정만 있으면 design만 쓴다.

기록 규칙:

- 설계 문서는 `docs/design/NN-이름.md`다. 번호는 기존 최대값 + 1이다.
- 첫 설계 문서를 만들 때 루트 `DESIGN.md`를 색인으로 함께 만든다. 새 설계 문서를 더하면 색인에도 한 줄을 더한다.
- 현재 시점의 내용만 적는다. 수명 규칙은 `docs/agents/writing-styles.md`의 "수명"을 따른다.
- 기록할지 애매하면 쓰기 전에 사용자에게 묻는다.

## 브랜치와 커밋

레인 여부와 관계없이 적용한다. 전역 지시의 Git 규칙에 더한 이 저장소의 규칙이다.

- 통합 브랜치는 `dev`, 배포 브랜치는 `master`다. GitHub 기본 브랜치는 `master`다.
- 작업은 `dev`에서 임시 작업 브랜치를 만들어 진행한다. 이름은 `<커밋 타입>/<작업 slug>`다. 시작 전에 `git status --short`가 깨끗한지 확인한다.
- 간단한 작업은 작업 브랜치 없이 `dev`에서 직접 진행하고 커밋해도 된다. 간단한 작업은 목표와 변경 범위가 명확하고, 위험이 낮으며, 관련 검증과 변경 범위 확인을 한 번에 마칠 수 있는 작업이다. 예: 짧은 문서 문구 수정, 이름 바꾸기, 작은 국소 변경. 해당 파일만 선택해 커밋한다.
- 간단한 작업은 메인 세션이 직접 한다. 다른 에이전트에 구현을 맡기지 않고 독립 리뷰도 하지 않는다. 검증은 고친 파일의 테스트, `pnpm check-types`, `pnpm lint`, `pnpm format:check`로 끝낸다. `src/`나 `typings/`를 고쳤으면 `pnpm build` 결과도 커밋한다. 사용자가 위임이나 리뷰를 지시하면 따른다.
- 워크플로 레인(qq-workflow, roadmap-workflow) 작업은 간단해 보여도 작업 브랜치를 쓴다. 착수 커밋 기준 비교가 필요하기 때문이다.
- 작업 브랜치에서는 에이전트가 판단해 자유롭게 커밋한다.
- 작업이 끝나면 `dev`로 squash 병합해 커밋 수를 줄인다. 기본은 커밋 1개다. 절차는 `docs/agents/workflow-shared.md`의 "병합"을 따른다.
- 작업 브랜치의 커밋과 `dev` 병합은 묻지 않고 에이전트 판단으로 진행한다.
- `v*` 태그를 push하면 npm에 배포된다. 태그 push는 사용자가 배포를 지시할 때만 한다.
- push와 `master` 병합은 지시가 있을 때만 한다. `master` 병합은 `docs/agents/workflow-shared.md`의 "`master` 병합"을 따른다.
- `dev`에는 푸시하지 않은 커밋이 많을 수 있다. 작업 시작 시점의 `dev` 커밋을 착수 커밋으로 기록하고, 변경 비교는 `git diff <착수 커밋>`으로 한다. 워크플로 작업은 계획서의 `착수 커밋` 절에 적는다.

## 작업 레인

계획서를 남기고 결과물을 리뷰하는 작업 흐름은 두 가지다.

| 레인 | 대상 | 절차 문서 |
| ---- | ---- | --------- |
| qq-workflow | DELTA 하나 크기(목표 1,000줄), 독립 결과 1개 | `docs/agents/qq-workflow.md` |
| roadmap-workflow | 그보다 큰 작업. RD(DELTA 2~4개, 최대 8개) 단위로 통합 리뷰 | `docs/agents/roadmap-workflow.md` |

공통 계약(DELTA 크기, Git, 검증 게이트, 리뷰 기록): `docs/agents/workflow-shared.md`

레인 선택 규칙:

- 사용자가 레인을 지목하면 그 레인으로 진행한다.
- 레인 없이 워크플로우 진행을 요청하면 예상 변경으로 판정한다. DELTA 하나 크기에 독립 결과가 1개면 qq-workflow, 아니면 roadmap-workflow. 선택한 레인과 이유를 작업 시작 시 한두 문장으로 보고한다.
- 워크플로우 요청이 없으면 레인 없이 진행한다. `_works` 문서를 만들지 않는다.
- 레인은 시작할 때 정하고 중간에 바꾸지 않는다. qq 작업이 커지면 멈추고 보고하며 판단은 사용자가 한다.

작업 폴더: `_works/<yyyyMMdd>-<seq>-<한글작업명>/`. `<seq>`는 `01`, `02` 같은 두 자리 일련번호다. `_works/`는 Git에서 제외한다. 작업이 끝나면 에이전트가 폴더를 `_works/_completed/`로 옮긴다(`docs/agents/workflow-shared.md`의 "작업 폴더 보관"). 템플릿은 `docs/agents/templates/`에 있고, 문서는 필요한 단계에서 만든다. 템플릿 파일명의 `qq-`, `roadmap-` 접두사는 작업 폴더에 복사할 때 뺀다.
