# ADR-0001: npm 배포는 태그 push의 trusted publishing으로 한다

## 상태

Accepted

## 배경

- 개발자 PC에서 하는 `npm publish`는 그 PC의 로그인 상태와 OTP에 의존한다. 배포본에 출처 증명(provenance)이 붙지 않는다.
- npm trusted publishing은 GitHub Actions의 OIDC token으로 인증한다. 패키지 설정에 저장소와 workflow 파일명을 등록하면 npm token 없이 publish할 수 있다. npm CLI 11.5.1 이상이 필요하다.

## 결정

1. npm publish는 `v*` 태그 push로 실행되는 `.github/workflows/release.yml`이 한다. npm token secret을 쓰지 않고 provenance를 붙인다.
2. workflow는 태그 커밋이 `master`에 들어 있는지, 태그 이름이 package 버전과 같은지, 검증이 성공하는지, 커밋된 `dist/`가 build 결과와 같은지 확인한다. 하나라도 실패하면 publish하지 않는다.
3. 로컬 publish script는 workflow를 쓸 수 없을 때의 수동 경로로 남긴다.
4. 버전과 변경 로그는 changesets로 만든다. 태그는 사람이 지시한 절차에서 만들고 올린다.

절차와 trusted publisher 등록값은 `packages/libavoid-js/docs/release.md`를 따른다.

## 근거

- 장기 token이 없으면 token 유출로 생기는 publish 경로가 없다.
- provenance로 배포본이 어느 저장소, 커밋, workflow에서 만들어졌는지 확인할 수 있다.
- 태그는 배포할 의도를 따로 드러낸다. 태그의 커밋이 배포한 버전의 source가 된다.

검토한 대안은 다음과 같다.

- 로컬 publish만 사용: 인증이 개발자 PC에 남고 provenance가 없어 기각했다.
- npm token을 CI secret으로 저장: token 유출 경로가 남아 기각했다.
- `master` push마다 레지스트리에 없는 버전을 배포: 버전 커밋을 push하는 것만으로 배포되어 기각했다.

## 영향

- `v*` 태그 push는 npm에 되돌릴 수 없는 공개 배포를 시작한다.
- `release.yml`의 파일명을 바꾸면 npmjs.com의 등록도 바꿔야 한다.
- `release.yml`은 `ci.yml`의 `LeakCheck`와 Node 버전별 소비 검사를 기다리지 않는다.
