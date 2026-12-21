# Feedback Board (디자인 피드백 보드)

디자이너가 올린 화면 시안 이미지 위에 PM·개발자가 핀을 꽂아 코멘트를 남기고, Open / Resolved 상태를 추적할 수 있는 내부 리뷰 도구입니다.

## 실행 방법 (한 줄 명령)

Node.js 22+ 환경에서 별도 패키지 설치 없이 바로 실행됩니다.

```bash
cd feedback-board && npm start
```

실행 후 브라우저에서 `http://localhost:3000` 으로 접속하세요. (포트 변경 시 `PORT=4000 npm start`)

## 테스트 실행

```bash
cd feedback-board && npm test
```

## 주요 기능

- **보드 목록 (`/`)**: 보드별 시안 수, 열린(Open) 코멘트 수, 마지막 활동 시각 표시 및 새 보드 생성
- **보드 상세 (`/boards/:id`)**: 시안 썸네일 목록, PNG·JPG 이미지 다중 드래그 앤 드롭 업로드 (최대 10MB, 형식/용량 서버 검증)
- **시안 리뷰 (`/boards/:id/screens/:screenId`)**:
  - 이미지 비율 좌표 기반 핀 코멘트 생성 (창 크기 변경 시에도 동일 위치 유지)
  - 핀 ↔ 우측 코멘트 목록 상호 하이라이트
  - 코멘트 상태 토글 (`Open` / `Resolved`) 및 상태별 필터 (`전체` / `Open` / `Resolved`)
  - 코멘트별 답글 작성 및 간이 로그인(이름 입력)
- **데이터 영속성 & 시드**: SQLite(`data/feedback.db`) 저장, 최초 실행 시 보드 2개·시안 3장·코멘트 6개(Open 4, Resolved 2) 자동 생성
