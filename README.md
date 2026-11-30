# libavoid-js workspace

[Aksem/libavoid-js](https://github.com/Aksem/libavoid-js) fork의 저장소다. 라이브러리 설명과 사용법은 [packages/libavoid-js/README.md](packages/libavoid-js/README.md)에 있다.

## 구성

| 경로 | 내용 |
|---|---|
| `packages/libavoid-js` | npm package `@cp949/libavoid-js` |
| `apps/example-browser` | 브라우저 예제 (vite) |
| `apps/example-node` | Node 예제 |

## 요구 사항

- pnpm 12 (정확한 버전은 `package.json`의 `packageManager`)
- Node.js (CI는 22를 쓴다)
- WASM을 다시 만들 때만: Docker, Git, Python 3.10 이상

## 주요 명령

```sh
pnpm install
pnpm verify                      # lint, 포맷 검사, 타입 검사, 테스트, build, LICENSE 검사
pnpm --filter example-browser dev
pnpm --filter example-node start
```

build, 디버깅, 문서 생성 방법은 [CONTRIBUTING.md](CONTRIBUTING.md), 배포 절차는 [packages/libavoid-js/docs/release.md](packages/libavoid-js/docs/release.md)를 본다.

## 라이선스

[LGPL-2.1-or-later](LICENSE)
