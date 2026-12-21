# Feedback Board

디자인 시안 이미지 위 특정 위치에 핀을 꽂아 코멘트를 남기고, 해결 여부를 추적하는 내부 도구입니다.

## 실행

저장소 루트에서 한 줄로 실행합니다. 설치할 패키지는 없습니다(Node.js 22.13 이상).

```bash
node feedback-board/server.js
```

브라우저에서 http://localhost:3000 을 엽니다. 포트는 `PORT=4000 node feedback-board/server.js`처럼 바꿀 수 있습니다.

## 사용 방법

1. 처음 접속하면 이름을 입력합니다(개발용 간이 로그인).
2. 보드 목록(`/`)에서 **새 보드**를 만듭니다.
3. 보드 상세(`/boards/:id`)에서 PNG·JPG 시안을 끌어다 놓거나 **파일 선택**으로 올립니다. 파일당 최대 10MB, 여러 장 가능.
4. 시안 리뷰(`/boards/:id/screens/:screenId`)에서 이미지를 클릭하면 그 위치에 번호 핀이 생기고 코멘트를 입력할 수 있습니다.
5. 우측 패널에서 답글을 달고 **해결** / **다시 열기**로 상태를 바꿉니다. 전체·Open·Resolved 필터는 목록과 핀에 함께 적용됩니다.
6. `Esc`는 작성 중인 핀을 취소하거나 선택을 해제합니다. `Ctrl/⌘ + Enter`로 코멘트와 답글을 등록합니다.

## 데이터

- SQLite 파일 `feedback-board/data/feedback.db`와 업로드 이미지 `feedback-board/data/uploads/`에 저장되므로 서버를 재시작해도 유지됩니다.
- 처음 실행할 때 시드 데이터(보드 2개, 시안 3장, 코멘트 6개: Open 4 · Resolved 2)를 한 번 넣습니다.
- 초기 상태로 되돌리려면 서버를 멈추고 `feedback-board/data/` 폴더를 지운 뒤 다시 실행합니다.
- 다른 위치에 저장하려면 `DATA_DIR=/path/to/dir`를 지정합니다.

## 구조

| 경로 | 역할 |
| --- | --- |
| `server.js` | HTTP 서버, REST API, SQLite 스키마, 업로드 검증(크기·파일 시그니처) |
| `seed.js`, `seed/` | 시드 데이터와 시안 이미지 |
| `public/` | 화면(바닐라 JS 단일 페이지 앱) |

외부 의존성 없이 Node.js 내장 모듈(`node:http`, `node:sqlite`)만 사용합니다.
