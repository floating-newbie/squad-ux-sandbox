'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();

// 보드 2개, 시안 3장, 코멘트 6개(Open 4, Resolved 2).
const BOARDS = [
  {
    name: '모바일 앱 리뉴얼',
    by: '김디자',
    at: 60 * 24 * 3,
    screens: [
      {
        name: '로그인',
        file: 'login.png',
        at: 60 * 24 * 3,
        comments: [
          { x: 0.5, y: 0.591, by: '박피엠', body: '로그인 버튼 색이 배경과 대비가 약해요. 강조색으로 바꾸면 좋겠습니다.', status: 'open', at: 60 * 26 },
          { x: 0.5, y: 0.692, by: '이개발', body: '"비밀번호 찾기" 링크가 너무 작아서 누르기 어렵습니다. 터치 영역을 키워 주세요.', status: 'resolved', at: 60 * 25,
            replies: [{ by: '김디자', body: '터치 영역 44px로 키웠습니다.', at: 60 * 20 }] },
          { x: 0.5, y: 0.373, by: '박피엠', body: '로고 아래 서비스 소개 문구가 한 줄 있으면 좋겠어요.', status: 'open', at: 60 * 5 },
        ],
      },
      {
        name: '홈 대시보드',
        file: 'dashboard.png',
        at: 60 * 24 * 2,
        comments: [
          { x: 0.393, y: 0.176, by: '이개발', body: '카드 4개 간격이 서로 달라 보여요. 24px로 맞출까요?', status: 'open', at: 60 * 3,
            replies: [{ by: '김디자', body: '네, 다음 시안에서 맞추겠습니다.', at: 60 * 2 }] },
          { x: 0.09, y: 0.3, by: '박피엠', body: '사이드바 메뉴 순서를 사용 빈도 순으로 바꿔 주세요.', status: 'resolved', at: 60 * 30 },
        ],
      },
    ],
  },
  {
    name: '마케팅 랜딩 페이지',
    by: '김디자',
    at: 60 * 24,
    screens: [
      {
        name: '히어로 섹션',
        file: 'landing.png',
        at: 60 * 24,
        comments: [
          { x: 0.1, y: 0.633, by: '박피엠', body: 'CTA 문구를 "무료로 시작하기"로 바꿔 주세요.', status: 'open', at: 45 },
        ],
      },
    ],
  },
];

function seed(db, uploadDir) {
  const insertBoard = db.prepare('INSERT INTO boards (name, created_by, created_at, last_activity_at) VALUES (?, ?, ?, ?)');
  const insertScreen = db.prepare('INSERT INTO screens (board_id, name, filename, created_by, created_at) VALUES (?, ?, ?, ?, ?)');
  const insertComment = db.prepare(
    'INSERT INTO comments (screen_id, number, x, y, author, body, status, created_at, resolved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertReply = db.prepare('INSERT INTO replies (comment_id, author, body, created_at) VALUES (?, ?, ?, ?)');

  db.exec('BEGIN');
  for (const board of BOARDS) {
    const minutes = [board.at];
    const boardId = insertBoard.run(board.name, board.by, ago(board.at), ago(board.at)).lastInsertRowid;
    for (const screen of board.screens) {
      const filename = `seed-${screen.file}`;
      fs.copyFileSync(path.join(__dirname, 'seed', screen.file), path.join(uploadDir, filename));
      const screenId = insertScreen.run(boardId, screen.name, filename, board.by, ago(screen.at)).lastInsertRowid;
      minutes.push(screen.at);
      screen.comments.forEach((c, i) => {
        const resolvedAt = c.status === 'resolved' ? ago(c.at - 30) : null;
        const commentId = insertComment
          .run(screenId, i + 1, c.x, c.y, c.by, c.body, c.status, ago(c.at), resolvedAt).lastInsertRowid;
        minutes.push(c.at, ...(resolvedAt ? [c.at - 30] : []));
        for (const r of c.replies || []) {
          insertReply.run(commentId, r.by, r.body, ago(r.at));
          minutes.push(r.at);
        }
      });
    }
    db.prepare('UPDATE boards SET last_activity_at = ? WHERE id = ?').run(ago(Math.min(...minutes)), boardId);
  }
  db.exec('COMMIT');
}

module.exports = { seed };
