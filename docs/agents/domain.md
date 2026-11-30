# 도메인 문서 사용 규칙

이 저장소는 pnpm + Turborepo 모노레포지만 라이브러리가 하나인 단일 컨텍스트다.

## 탐색 전에 읽을 문서

- `GLOSSARY.md`: 용어 목록.
- `packages/libavoid-js/typings/libavoid.d.ts`: 공개 API의 이름과 계약.
- `packages/libavoid-js/docs/connectors.md`: transaction, connector 끝, pin, junction의 설명.
- `docs/adr/`: 작업 영역에 관련된 결정.
- `docs/design/`: 소스의 구조적 설계 결정.

`GLOSSARY.md`, ADR, 설계 문서가 없으면 조용히 진행한다. 없다는 사실을 알리거나 미리 만들자고 제안하지 않는다. 용어나 결정이 실제로 정해질 때 만든다. ADR과 설계 문서의 조건은 `AGENTS.md`의 "장기 설계"를 따른다.

## 파일 구조

```
/
├── GLOSSARY.md
├── docs/
│   ├── adr/
│   └── design/
└── packages/libavoid-js/
```

## 용어 사용

이슈 제목, 리팩터링 제안, 가설, 테스트 이름에 업무 개념을 쓸 때는 `GLOSSARY.md`의 이름을 쓴다. `GLOSSARY.md`에 없으면 공개 API의 이름을 쓴다. 예: router, shape, junction, connector, pin, checkpoint, transaction, route.

- 문서가 쓰는 이름을 다른 동의어로 바꾸지 않는다.
- 필요한 개념이 없으면 새 용어를 만들고 있는지, 문서에 빈 곳이 있는지 판단한다. 빈 곳이면 용어를 정해 어느 문서에 더할지 사용자에게 묻는다.

## ADR 충돌 표시

출력이 기존 ADR과 어긋나면 조용히 덮어쓰지 말고 명시한다.

> ADR-0007(...)과 충돌한다. 다시 검토할 만한 이유는 ...
