import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { generateSeedImage } from './seed-images.js';

export function initDb(dataDir) {
  const uploadsDir = path.join(dataDir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });

  const dbPath = path.join(dataDir, 'feedback.db');
  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS boards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_activity_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS screens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      screen_id INTEGER NOT NULL REFERENCES screens(id) ON DELETE CASCADE,
      pin_number INTEGER NOT NULL,
      author TEXT NOT NULL,
      content TEXT NOT NULL,
      x_ratio REAL NOT NULL,
      y_ratio REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS replies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
      author TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  seedIfEmpty(db, uploadsDir);

  return { db, uploadsDir };
}

function seedIfEmpty(db, uploadsDir) {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM boards').get();
  if (row.cnt > 0) return;

  const now = Date.now();
  const iso = (offsetMinutes) => new Date(now - offsetMinutes * 60 * 1000).toISOString();

  const insertBoard = db.prepare(
    'INSERT INTO boards (name, created_at, last_activity_at) VALUES (?, ?, ?)'
  );
  const insertScreen = db.prepare(
    'INSERT INTO screens (board_id, title, filename, original_name, mime_type, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const insertComment = db.prepare(
    'INSERT INTO comments (screen_id, pin_number, author, content, x_ratio, y_ratio, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertReply = db.prepare(
    'INSERT INTO replies (comment_id, author, content, created_at) VALUES (?, ?, ?, ?)'
  );

  // Board 1 & Board 2
  const b1 = insertBoard.run('커머스 웹 리뉴얼 v2', iso(320), iso(12)).lastInsertRowid;
  const b2 = insertBoard.run('관리자 대시보드 개편', iso(240), iso(45)).lastInsertRowid;

  // 3 Seed Images
  const files = [
    { variant: 'home-renewal', filename: 'seed-home-renewal.png', title: '메인 홈 랜딩 시안' },
    { variant: 'checkout-flow', filename: 'seed-checkout-flow.png', title: '결제 플로우 시안' },
    { variant: 'admin-dashboard', filename: 'seed-admin-dashboard.png', title: '운영 지표 대시보드' },
  ];

  const fileSizes = {};
  for (const f of files) {
    const outPath = path.join(uploadsDir, f.filename);
    if (!fs.existsSync(outPath)) {
      generateSeedImage(f.variant, outPath);
    }
    fileSizes[f.filename] = fs.statSync(outPath).size;
  }

  // 3 Screens (2 in Board 1, 1 in Board 2)
  const s1 = insertScreen.run(
    b1,
    files[0].title,
    files[0].filename,
    'home-renewal.png',
    'image/png',
    fileSizes[files[0].filename],
    iso(300)
  ).lastInsertRowid;

  const s2 = insertScreen.run(
    b1,
    files[1].title,
    files[1].filename,
    'checkout-flow.png',
    'image/png',
    fileSizes[files[1].filename],
    iso(260)
  ).lastInsertRowid;

  const s3 = insertScreen.run(
    b2,
    files[2].title,
    files[2].filename,
    'admin-dashboard.png',
    'image/png',
    fileSizes[files[2].filename],
    iso(200)
  ).lastInsertRowid;

  // 6 Comments total: 4 open, 2 resolved
  const c1 = insertComment.run(
    s1,
    1,
    '민지(PM)',
    '상단 네비게이션 CTA 버튼 문구를 "무료 시작하기"로 바꾸면 전환율이 더 좋을 것 같아요.',
    0.92,
    0.042,
    'open',
    iso(180)
  ).lastInsertRowid;

  insertComment.run(
    s1,
    2,
    '준호(FE)',
    '히어로 영역 서브 타이틀 줄바꿈이 1024px에서도 2줄 이내로 유지되는지 확인 부탁드립니다.',
    0.26,
    0.26,
    'open',
    iso(120)
  );

  insertComment.run(
    s1,
    3,
    '서연(디자이너)',
    '하단 배너 배경 대비 조정 완료했습니다.',
    0.45,
    0.85,
    'resolved',
    iso(95)
  );

  const c4 = insertComment.run(
    s2,
    1,
    '태현(BE)',
    '결제 수단 선택 박스에서 기본 선택 상태를 카드 결제로 고정해야 API 스펙과 맞습니다.',
    0.19,
    0.81,
    'open',
    iso(70)
  ).lastInsertRowid;

  insertComment.run(
    s2,
    2,
    '민지(PM)',
    '우측 주문 요약 카드에 할인 금액 행도 추가 필요할까요?',
    0.79,
    0.52,
    'resolved',
    iso(60)
  );

  insertComment.run(
    s3,
    1,
    '준호(FE)',
    'KPI 카드 4개 간격을 조금만 줄이면 1024px 해상도에서 스크롤 없이 딱 들어갈 것 같습니다.',
    0.56,
    0.19,
    'open',
    iso(45)
  );

  // Sample replies
  insertReply.run(c1, '서연(디자이너)', '좋아요! 다음 시안에서 문구 반영해두겠습니다.', iso(150));
  insertReply.run(c4, '서연(디자이너)', '확인했습니다. 기본 선택 강조 스타일 유지할게요.', iso(12));
}
