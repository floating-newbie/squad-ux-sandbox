'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { seed } = require('./seed');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_JSON_BYTES = 100 * 1024;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'feedback.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS boards (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_activity_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS screens (
    id INTEGER PRIMARY KEY,
    board_id INTEGER NOT NULL REFERENCES boards(id),
    name TEXT NOT NULL,
    filename TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY,
    screen_id INTEGER NOT NULL REFERENCES screens(id),
    number INTEGER NOT NULL,
    x REAL NOT NULL,
    y REAL NOT NULL,
    author TEXT NOT NULL,
    body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
    created_at TEXT NOT NULL,
    resolved_at TEXT
  );
  CREATE TABLE IF NOT EXISTS replies (
    id INTEGER PRIMARY KEY,
    comment_id INTEGER NOT NULL REFERENCES comments(id),
    author TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

if (!db.prepare("SELECT 1 FROM meta WHERE key = 'seeded'").get()) {
  seed(db, UPLOAD_DIR);
  db.prepare("INSERT INTO meta (key, value) VALUES ('seeded', ?)").run(new Date().toISOString());
}

// ---------- helpers ----------

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const now = () => new Date().toISOString();

function touchBoard(boardId, at = now()) {
  db.prepare('UPDATE boards SET last_activity_at = ? WHERE id = ?').run(at, boardId);
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

// Reads the whole body. Bodies over `limit` are drained and then rejected, so the
// client always gets the error response instead of a reset connection.
function readBody(req, limit, tooLargeMessage) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > limit) reject(new HttpError(413, tooLargeMessage));
      else resolve(Buffer.concat(chunks));
    });
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBody(req, MAX_JSON_BYTES, '요청 본문이 너무 큽니다.');
  try {
    return JSON.parse(buf.toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, '잘못된 JSON 형식입니다.');
  }
}

function requireText(value, label, max = 2000) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new HttpError(400, `${label}을(를) 입력해 주세요.`);
  if (text.length > max) throw new HttpError(400, `${label}은(는) ${max}자 이하로 입력해 주세요.`);
  return text;
}

function detectImageType(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  return null;
}

function getBoard(id) {
  const board = db.prepare('SELECT * FROM boards WHERE id = ?').get(id);
  if (!board) throw new HttpError(404, '보드를 찾을 수 없습니다.');
  return board;
}

function getScreen(id) {
  const screen = db.prepare('SELECT * FROM screens WHERE id = ?').get(id);
  if (!screen) throw new HttpError(404, '시안을 찾을 수 없습니다.');
  return screen;
}

function getComment(id) {
  const comment = db
    .prepare('SELECT c.*, s.board_id FROM comments c JOIN screens s ON s.id = c.screen_id WHERE c.id = ?')
    .get(id);
  if (!comment) throw new HttpError(404, '코멘트를 찾을 수 없습니다.');
  return comment;
}

function commentWithReplies(id) {
  const comment = db.prepare('SELECT * FROM comments WHERE id = ?').get(id);
  comment.replies = db.prepare('SELECT * FROM replies WHERE comment_id = ? ORDER BY id').all(id);
  return comment;
}

const screenUrl = (s) => ({ ...s, url: `/uploads/${s.filename}` });

// ---------- API ----------

const routes = [
  ['GET', /^\/api\/boards$/, () =>
    db.prepare(`
      SELECT b.*,
        (SELECT COUNT(*) FROM screens s WHERE s.board_id = b.id) AS screen_count,
        (SELECT COUNT(*) FROM comments c JOIN screens s ON s.id = c.screen_id
          WHERE s.board_id = b.id AND c.status = 'open') AS open_count
      FROM boards b ORDER BY b.last_activity_at DESC, b.id DESC
    `).all(),
  ],

  ['POST', /^\/api\/boards$/, async (req) => {
    const body = await readJson(req);
    const name = requireText(body.name, '보드 이름', 80);
    const author = requireText(body.author, '작성자 이름', 40);
    const at = now();
    const { lastInsertRowid } = db
      .prepare('INSERT INTO boards (name, created_by, created_at, last_activity_at) VALUES (?, ?, ?, ?)')
      .run(name, author, at, at);
    return [201, { ...getBoard(lastInsertRowid), screen_count: 0, open_count: 0 }];
  }],

  ['GET', /^\/api\/boards\/(\d+)$/, (req, [id]) => {
    const board = getBoard(id);
    board.screens = db.prepare(`
      SELECT s.*,
        (SELECT COUNT(*) FROM comments c WHERE c.screen_id = s.id) AS comment_count,
        (SELECT COUNT(*) FROM comments c WHERE c.screen_id = s.id AND c.status = 'open') AS open_count
      FROM screens s WHERE s.board_id = ? ORDER BY s.id
    `).all(id).map(screenUrl);
    return board;
  }],

  ['POST', /^\/api\/boards\/(\d+)\/screens$/, async (req, [id], url) => {
    getBoard(id);
    const author = requireText(url.searchParams.get('author'), '작성자 이름', 40);
    const name = requireText(url.searchParams.get('name') || '', '시안 이름', 120);
    const buf = await readBody(req, MAX_UPLOAD_BYTES, '파일 크기가 10MB를 초과합니다.');
    const type = detectImageType(buf);
    if (!type) throw new HttpError(415, 'PNG 또는 JPG 이미지만 업로드할 수 있습니다.');
    const filename = `${crypto.randomUUID()}.${type}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), buf);
    const at = now();
    const { lastInsertRowid } = db
      .prepare('INSERT INTO screens (board_id, name, filename, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, name, filename, author, at);
    touchBoard(id, at);
    return [201, { ...screenUrl(getScreen(lastInsertRowid)), comment_count: 0, open_count: 0 }];
  }],

  ['GET', /^\/api\/screens\/(\d+)$/, (req, [id]) => {
    const screen = screenUrl(getScreen(id));
    screen.board = getBoard(screen.board_id);
    screen.comments = db.prepare('SELECT id FROM comments WHERE screen_id = ? ORDER BY number').all(id)
      .map((c) => commentWithReplies(c.id));
    return screen;
  }],

  ['POST', /^\/api\/screens\/(\d+)\/comments$/, async (req, [id]) => {
    const screen = getScreen(id);
    const body = await readJson(req);
    const author = requireText(body.author, '작성자 이름', 40);
    const text = requireText(body.body, '코멘트 내용');
    const { x, y } = body;
    if (![x, y].every((v) => typeof v === 'number' && v >= 0 && v <= 1)) {
      throw new HttpError(400, '핀 좌표가 올바르지 않습니다.');
    }
    const { next } = db.prepare('SELECT COALESCE(MAX(number), 0) + 1 AS next FROM comments WHERE screen_id = ?').get(id);
    const at = now();
    const { lastInsertRowid } = db
      .prepare('INSERT INTO comments (screen_id, number, x, y, author, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, next, x, y, author, text, at);
    touchBoard(screen.board_id, at);
    return [201, commentWithReplies(lastInsertRowid)];
  }],

  ['PATCH', /^\/api\/comments\/(\d+)$/, async (req, [id]) => {
    const comment = getComment(id);
    const { status } = await readJson(req);
    if (status !== 'open' && status !== 'resolved') throw new HttpError(400, '상태는 open 또는 resolved여야 합니다.');
    const at = now();
    db.prepare('UPDATE comments SET status = ?, resolved_at = ? WHERE id = ?')
      .run(status, status === 'resolved' ? at : null, id);
    touchBoard(comment.board_id, at);
    return commentWithReplies(id);
  }],

  ['POST', /^\/api\/comments\/(\d+)\/replies$/, async (req, [id]) => {
    const comment = getComment(id);
    const body = await readJson(req);
    const author = requireText(body.author, '작성자 이름', 40);
    const text = requireText(body.body, '답글 내용');
    const at = now();
    const { lastInsertRowid } = db
      .prepare('INSERT INTO replies (comment_id, author, body, created_at) VALUES (?, ?, ?, ?)')
      .run(id, author, text, at);
    touchBoard(comment.board_id, at);
    return [201, db.prepare('SELECT * FROM replies WHERE id = ?').get(lastInsertRowid)];
  }],
];

// ---------- static files ----------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function sendFile(res, file, cacheControl) {
  fs.readFile(file, (err, data) => {
    if (err) return sendJson(res, 404, { error: '파일을 찾을 수 없습니다.' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cacheControl });
    res.end(data);
  });
}

function serveStatic(req, res, pathname) {
  const upload = pathname.match(/^\/uploads\/([\w-]+\.(?:png|jpg))$/);
  if (upload) return sendFile(res, path.join(UPLOAD_DIR, upload[1]), 'public, max-age=31536000, immutable');
  const asset = pathname.match(/^\/([\w-]+\.(?:js|css|svg))$/);
  if (asset) return sendFile(res, path.join(PUBLIC_DIR, asset[1]), 'no-cache');
  // Everything else is a client-side route.
  return sendFile(res, path.join(PUBLIC_DIR, 'index.html'), 'no-cache');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) {
      const route = routes.find(([method, re]) => method === req.method && re.test(url.pathname));
      if (!route) throw new HttpError(404, '요청한 API가 없습니다.');
      const result = await route[2](req, url.pathname.match(route[1]).slice(1), url);
      const [status, data] = Array.isArray(result) && typeof result[0] === 'number' ? result : [200, result];
      return sendJson(res, status, data);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, '허용되지 않은 요청입니다.');
    serveStatic(req, res, url.pathname);
  } catch (err) {
    if (!(err instanceof HttpError)) console.error(err);
    sendJson(res, err.status || 500, { error: err instanceof HttpError ? err.message : '서버 오류가 발생했습니다.' });
  }
});

server.listen(PORT, () => {
  console.log(`Feedback Board: http://localhost:${PORT}`);
});
