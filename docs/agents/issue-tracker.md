# 이슈 추적: GitHub

이슈는 fork `cp949/libavoid-js`의 GitHub Issues에 둔다. 모든 조작은 [`gh`](https://cli.github.com/) CLI로 한다.

## 대상 저장소

- 이 저장소는 `Aksem/libavoid-js`의 fork다. fork에서는 `gh`의 기본 대상이 upstream이 될 수 있다.
- 이슈와 pull request를 만들거나 바꾸는 명령에는 `-R cp949/libavoid-js`를 붙인다.
- upstream에는 지시 없이 이슈, 댓글, pull request를 만들지 않는다.
- 아래 명령은 `-R cp949/libavoid-js`를 생략해 적는다.

## 명령

- 생성: `gh issue create --title "..." --body "..."`. 여러 줄은 `--body-file -`과 heredoc을 쓴다.
- 조회: `gh issue view <번호> --json number,title,body,labels,comments`.
- 목록: `gh issue list --json number,title,labels,assignees`. `--label`과 `--state`로 거른다.
- 댓글: `gh issue comment <번호> --body "..."`.
- 라벨: `gh issue edit <번호> --add-label "..."` / `--remove-label "..."`.
- 종료: `gh issue comment <번호> --body "<사유>"` 뒤에 `gh issue close <번호>`. 이미 닫힌 이슈에서 `gh issue close --comment`는 댓글을 버리고 성공한다.
- 하위 이슈: `gh issue create --parent <상위 번호> ...` 또는 `gh issue edit <상위 번호> --add-sub-issue <하위 번호>`.
- 선행 관계: `gh issue edit <번호> --add-blocked-by <선행 번호>`. 선행 이슈가 모두 닫히면 착수할 수 있다.
- pull request: `gh pr create --base dev`, `gh pr view`, `gh pr diff`, `gh pr comment`.

## 언어

에이전트가 만드는 이슈는 한국어로 쓴다. 다른 사람이 만든 이슈에는 그 이슈의 언어로 답한다. 식별자·명령어·에러 메시지는 원문 그대로 둔다.

## 상태 규칙

- 진행 중: open.
- 보류: open + 라벨 `deferred`. 본문에 재개 조건을 적는다.
- 하지 않음: closed + 라벨 `wontfix`. 이유를 댓글로 남긴다.
- 완료: closed.

## 등록 기준

재현 가능한 문제 또는 명확한 사용자 시나리오와 관찰 가능한 완료 기준이 있는 후속 작업만 등록한다. 아직 가설인 문제는 관찰 증거와 재개 조건을 남겨 `deferred`로 둔다.

## 외부 PR

PR을 요청 접수 경로로 사용: 아니오. 외부 PR을 기능 요청으로 다루려면 이 값을 `예`로 바꾼다.

## 용어 대응

- "이슈 트래커에 게시": GitHub 이슈를 생성한다. 사용자가 게시를 요청했거나 사용자가 시작한 절차가 게시를 요구할 때만 한다.
- "관련 티켓 조회": 위 "조회" 명령을 실행한다.
- 인계·보고 시 이슈 번호는 `#<번호>`로 적는다. GitHub은 이슈와 PR 번호를 함께 센다.
