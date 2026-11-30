# 배포

`@cp949/libavoid-js`는 npm 공개 레지스트리(`https://registry.npmjs.org/`)에 수동으로 배포한다. CI는 배포하지 않는다. 통합 branch는 `dev`, 배포 branch는 `master`다. 명령은 저장소 루트에서 실행한다.

## 인증

- `npm login`으로 저장한 로그인 상태를 쓴다. `scripts/publish-npm.sh`는 인증 정보를 다루지 않는다.
- `@cp949` 스코프에 배포할 권한이 있는 계정이어야 한다.
- 인증 정보를 저장소 파일에 쓰지 않는다.
- 로그인 상태만 확인하려면 다음을 실행한다.

```sh
pnpm --filter @cp949/libavoid-js run publish:npm whoami
```

## changeset

공개 API나 동작을 바꾸는 작업은 changeset 파일을 함께 커밋한다.

```sh
pnpm changeset
```

| 종류 | 대상 |
|---|---|
| `patch` | 버그 수정, 내부 변경 |
| `minor` | 새 기능, `1.0.0` 전의 호환되지 않는 변경 |
| `major` | `1.0.0` 이후의 호환되지 않는 변경 |

### 첫 배포

첫 배포(`0.6.0`)에는 changeset을 쓰지 않는다. 그때까지의 변경은 `packages/libavoid-js/CHANGELOG.md`의 `Unreleased`에 있다.

1. `## Unreleased` 제목을 `## 0.6.0 (<배포일>)`로 바꾼다.
2. `packages/libavoid-js/package.json`의 `version`을 `0.6.0`으로 바꾼다.

그다음 배포부터는 `pnpm changeset version`이 새 항목을 맨 위 버전 제목 앞에 넣는다.

## 절차

각 단계가 성공한 뒤에만 다음으로 간다. 시작 전에 `dev`를 `master`에 합치고 `master`에서 진행한다. 병합이 fast-forward가 아니면 멈추고 원인을 확인한다.

```sh
git switch master
git merge --ff-only dev
```

1. 버전과 변경 로그를 만든다. 첫 배포는 위의 "첫 배포"를 따른다.
   ```sh
   pnpm changeset version
   ```
   `pnpm version`은 pnpm의 내장 명령이다. `changeset`을 붙여 실행한다.
2. 커밋한다.
3. source에서 WASM을 다시 만들고 산출물을 확인한다. Docker와 Python이 필요하다.
   ```sh
   pnpm full-rebuild
   git status --short
   ```
   - 추적 중인 `src/generated/`, `dist/`, `debug-dist/`, `debug-src/generated/`에 차이가 있으면 원인을 확인한다. 의도한 차이면 커밋하고, 아니면 배포하지 않는다.
   - `python` 명령이 없으면 `packages/libavoid-js`에서 `python3 -B tools/generate.py && pnpm build`를 실행한다.
4. 캐시 없이 검증한다.
   ```sh
   pnpm clean
   TURBO_FORCE=true pnpm verify
   pnpm check:consume
   pnpm check:package
   ```
   - `TURBO_FORCE=true`가 없으면 `check-types`와 `test`가 turbo 캐시의 이전 결과를 쓸 수 있다. `build`는 캐시하지 않는다.
   - `clean`은 패키지의 `api_docs_build`와 `.turbo`(task log)만 지운다. 저장소 루트의 turbo 캐시는 남는다. `dist`는 git 추적 대상이라 지우지 않는다.
   - `verify`의 `test`는 Node와 Chromium 시험을 모두 실행한다. Chromium이 필요하다(`pnpm --filter @cp949/libavoid-js exec playwright install chromium`).
   - 검증 뒤 `git status --short`가 비어 있어야 한다.
5. 버전 태그를 만든다. `package.json`의 버전과 맞춘다.
   ```sh
   git tag -a v<버전> -m "v<버전>"
   ```
   - annotated 태그로 만든다. 다음 단계의 `--follow-tags`는 lightweight 태그를 올리지 않는다.
6. 커밋과 태그를 원격에 올린다.
   ```sh
   git push origin master --follow-tags
   ```
   - 배포보다 먼저 올린다. 배포한 package의 source를 받을 수 있는 상태가 먼저 되어야 한다("source 제공" 참고).
7. 배포한다. 스크립트가 먼저 두 가지를 확인하고, 하나라도 아니면 멈춘다.
   - `v<버전>` 태그가 HEAD를 가리킨다.
   - `git status`에 커밋하지 않은 변경이 없다. 추적하지 않는 파일도 포함하며, `.gitignore`에 있는 파일은 제외한다.
   ```sh
   pnpm --filter @cp949/libavoid-js run publish:npm
   ```
   - 2FA 계정은 OTP를 넘긴다. 나머지 인자는 `npm publish`로 간다.
   ```sh
   pnpm --filter @cp949/libavoid-js run publish:npm --otp <코드>
   ```
   - `npm publish`는 `prepublishOnly`로 `build`를 먼저 실행한다.
8. `master`에서 만든 커밋을 `dev`에 반영한다. 원격 `dev`도 올리려면 `git push origin dev`를 실행한다.
   ```sh
   git switch dev
   git merge --ff-only master
   ```

## 실패 처리

- 코드를 고쳐야 하면 먼저 8단계로 `dev`를 맞춘다. `dev`에서 고친 뒤 다시 `master`에 합친다. `master`에서 직접 고치지 않는다.
- 인증, OTP, 네트워크 오류: 코드를 바꾸지 않고 7단계를 다시 실행한다.
- 코드를 고쳐야 하고 그 버전이 레지스트리에 올라가지 않았다: `npm view @cp949/libavoid-js@<버전>`으로 없는 것을 확인한 뒤, 원격과 로컬 태그를 지우고 고친 커밋에서 3단계부터 다시 한다.
  ```sh
  git push origin :refs/tags/v<버전>
  git tag -d v<버전>
  ```
- 그 버전이 이미 올라갔다: 태그를 옮기거나 지우지 않는다. 새 버전으로 고쳐 배포한다.

## source 제공

라이선스는 `LGPL-2.1-or-later`다. WASM은 `tools/patches/`를 적용한 libavoid로 만든다.

- 배포한 버전의 source는 이 저장소의 `v<버전>` 태그다. `embind/`, `tools/generate.py`, `tools/patches/`가 들어 있다.
- patch를 적용하는 원본은 `Aksem/adaptagrams`의 태그다. 버전은 `tools/generate.py`의 `ADAPTAGRAMS_VERSION`이 정한다.
- 패키지 README의 "Source code and license" 절이 이 위치를 안내한다. 버전이나 위치가 바뀌면 함께 고친다.

이 방식이 라이선스 의무를 충족하는지는 법률 판단이며 이 문서는 보증하지 않는다.
