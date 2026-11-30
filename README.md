# libavoid-js 저장소

JavaScript·TypeScript용 connector routing 라이브러리 `@cp949/libavoid-js`와 예제를 담은 pnpm + Turborepo 모노레포다. 라이브러리 설명과 사용법은 [packages/libavoid-js/README.md](packages/libavoid-js/README.md)에 있다.

## 구성

| 경로 | 내용 |
|---|---|
| `packages/libavoid-js` | npm 패키지 `@cp949/libavoid-js` |
| `apps/example-browser` | 브라우저 예제(vite) |
| `apps/example-node` | Node.js 예제 |

## 요구 사항

- pnpm 12. 정확한 버전은 `package.json`의 `packageManager`를 따른다.
- Node.js. CI가 쓰는 버전은 `.github/workflows/ci.yml`에 있다.
- WASM을 다시 만들 때만: Docker, Git, Python 3.10 이상

## 주요 명령

```sh
pnpm install
pnpm verify                      # lint, 포맷 검사, 타입 검사, 테스트, build, LICENSE 검사
pnpm --filter example-browser dev
pnpm --filter example-node start
```

- build와 디버깅 방법: [CONTRIBUTING.md](CONTRIBUTING.md)
- 배포 절차: [packages/libavoid-js/docs/release.md](packages/libavoid-js/docs/release.md)

## 라이선스

[LGPL-2.1-or-later](LICENSE)

## 원본 프로젝트

[Aksem/libavoid-js](https://github.com/Aksem/libavoid-js)
