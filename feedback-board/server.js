import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { initDb } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const MAX_REQUEST_SIZE = 55 * 1024 * 1024; // multi-file upload safety cap

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 1024 * 1024) {
      throw Object.assign(new Error('요청 본문이 너무 큽니다.'), { status: 413 });
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('올바른 JSON 형식이 아닙니다.'), { status: 400 });
  }
}

function detectImageType(buf) {
  if (buf.length < 4) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: '.png', mime: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' };
  }
  return null;
}

function serveFile(res, filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return false;
  }
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(filePath).pipe(res);
  return true;
}

export function createApp({ dataDir = path.join(__dirname, 'data') } = {}) {
  const { db, uploadsDir } = initDb(dataDir);

  function touchBoardActivity(boardId, timestamp = new Date().toISOString()) {
    db.prepare('UPDATE boards SET last_activity_at = ? WHERE id = ?').run(timestamp, boardId);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = decodeURIComponent(url.pathname);
      const method = req.method;

      // Health check
      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { ok: true });
      }

      // GET /api/boards
      if (method === 'GET' && pathname === '/api/boards') {
        const boards = db
          .prepare(
            `
            SELECT
              b.id,
              b.name,
              b.created_at,
              b.last_activity_at,
              COUNT(DISTINCT s.id) AS screen_count,
              COUNT(CASE WHEN c.status = 'open' THEN 1 END) AS open_comment_count,
              COUNT(c.id) AS total_comment_count
            FROM boards b
            LEFT JOIN screens s ON s.board_id = b.id
            LEFT JOIN comments c ON c.screen_id = s.id
            GROUP BY b.id
            ORDER BY b.last_activity_at DESC, b.id DESC
            `
          )
          .all();
        return sendJson(res, 200, { boards });
      }

      // POST /api/boards
      if (method === 'POST' && pathname === '/api/boards') {
        const body = await readJsonBody(req);
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!name) {
          return sendError(res, 400, '보드 이름을 입력해주세요.');
        }
        if (name.length > 80) {
          return sendError(res, 400, '보드 이름은 80자 이내로 입력해주세요.');
        }
        const now = new Date().toISOString();
        const result = db
          .prepare('INSERT INTO boards (name, created_at, last_activity_at) VALUES (?, ?, ?)')
          .run(name, now, now);
        const board = db
          .prepare(
            'SELECT id, name, created_at, last_activity_at, 0 AS screen_count, 0 AS open_comment_count, 0 AS total_comment_count FROM boards WHERE id = ?'
          )
          .get(result.lastInsertRowid);
        return sendJson(res, 201, { board });
      }

      // GET /api/boards/:id
      const boardMatch = pathname.match(/^\/api\/boards\/(\d+)$/);
      if (method === 'GET' && boardMatch) {
        const boardId = Number(boardMatch[1]);
        const board = db.prepare('SELECT * FROM boards WHERE id = ?').get(boardId);
        if (!board) {
          return sendError(res, 404, '보드를 찾을 수 없습니다.');
        }
        const screens = db
          .prepare(
            `
            SELECT
              s.id,
              s.board_id,
              s.title,
              s.filename,
              s.original_name,
              s.mime_type,
              s.size_bytes,
              s.created_at,
              COUNT(CASE WHEN c.status = 'open' THEN 1 END) AS open_comment_count,
              COUNT(c.id) AS total_comment_count
            FROM screens s
            LEFT JOIN comments c ON c.screen_id = s.id
            WHERE s.board_id = ?
            GROUP BY s.id
            ORDER BY s.created_at DESC, s.id DESC
            `
          )
          .all(boardId)
          .map((s) => ({
            ...s,
            image_url: `/uploads/${encodeURIComponent(s.filename)}`,
          }));
        return sendJson(res, 200, { board, screens });
      }

      // POST /api/boards/:id/screens (multipart/form-data)
      const uploadMatch = pathname.match(/^\/api\/boards\/(\d+)\/screens$/);
      if (method === 'POST' && uploadMatch) {
        const boardId = Number(uploadMatch[1]);
        const board = db.prepare('SELECT * FROM boards WHERE id = ?').get(boardId);
        if (!board) {
          return sendError(res, 404, '보드를 찾을 수 없습니다.');
        }

        const contentType = req.headers['content-type'] || '';
        if (!contentType.includes('multipart/form-data')) {
          return sendError(res, 400, 'multipart/form-data 형식으로 업로드해주세요.');
        }

        const contentLength = Number(req.headers['content-length'] || 0);
        if (contentLength > MAX_REQUEST_SIZE) {
          return sendError(res, 400, '한 번에 업로드할 수 있는 전체 크기를 초과했습니다.');
        }

        const webReq = new Request(`http://localhost${req.url}`, {
          method: 'POST',
          headers: req.headers,
          body: Readable.toWeb(req),
          duplex: 'half',
        });

        const formData = await webReq.formData();
        const files = formData.getAll('files').filter((f) => f && typeof f.arrayBuffer === 'function');

        if (files.length === 0) {
          return sendError(res, 400, '업로드할 이미지 파일을 선택해주세요.');
        }

        // Validate all files before saving any
        const prepared = [];
        for (const file of files) {
          if (file.size > MAX_FILE_SIZE) {
            return sendError(
              res,
              400,
              `파일 크기는 10MB를 초과할 수 없습니다. (${file.name})`
            );
          }
          const buf = Buffer.from(await file.arrayBuffer());
          if (buf.length > MAX_FILE_SIZE) {
            return sendError(
              res,
              400,
              `파일 크기는 10MB를 초과할 수 없습니다. (${file.name})`
            );
          }
          const detected = detectImageType(buf);
          if (!detected) {
            return sendError(
              res,
              400,
              `PNG 또는 JPG 이미지 파일만 업로드할 수 있습니다. (${file.name})`
            );
          }
          prepared.push({
            originalName: file.name || `screen${detected.ext}`,
            buf,
            ext: detected.ext,
            mime: detected.mime,
          });
        }

        const now = new Date().toISOString();
        const insertScreen = db.prepare(
          'INSERT INTO screens (board_id, title, filename, original_name, mime_type, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );

        const createdScreens = [];
        for (const item of prepared) {
          const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${item.ext}`;
          fs.writeFileSync(path.join(uploadsDir, filename), item.buf);
          const title = path.basename(item.originalName, path.extname(item.originalName)) || '시안';
          const info = insertScreen.run(
            boardId,
            title,
            filename,
            item.originalName,
            item.mime,
            item.buf.length,
            now
          );
          createdScreens.push({
            id: Number(info.lastInsertRowid),
            board_id: boardId,
            title,
            filename,
            original_name: item.originalName,
            mime_type: item.mime,
            size_bytes: item.buf.length,
            created_at: now,
            open_comment_count: 0,
            total_comment_count: 0,
            image_url: `/uploads/${encodeURIComponent(filename)}`,
          });
        }

        touchBoardActivity(boardId, now);
        return sendJson(res, 201, { screens: createdScreens });
      }

      // GET /api/boards/:id/screens/:screenId
      const screenMatch = pathname.match(/^\/api\/boards\/(\d+)\/screens\/(\d+)$/);
      if (method === 'GET' && screenMatch) {
        const boardId = Number(screenMatch[1]);
        const screenId = Number(screenMatch[2]);

        const board = db.prepare('SELECT * FROM boards WHERE id = ?').get(boardId);
        if (!board) {
          return sendError(res, 404, '보드를 찾을 수 없습니다.');
        }
        const screen = db
          .prepare('SELECT * FROM screens WHERE id = ? AND board_id = ?')
          .get(screenId, boardId);
        if (!screen) {
          return sendError(res, 404, '시안을 찾을 수 없습니다.');
        }

        const comments = db
          .prepare('SELECT * FROM comments WHERE screen_id = ? ORDER BY pin_number ASC, id ASC')
          .all(screenId);

        const replyStmt = db.prepare(
          'SELECT * FROM replies WHERE comment_id = ? ORDER BY created_at ASC, id ASC'
        );
        const commentsWithReplies = comments.map((c) => ({
          ...c,
          replies: replyStmt.all(c.id),
        }));

        return sendJson(res, 200, {
          board,
          screen: {
            ...screen,
            image_url: `/uploads/${encodeURIComponent(screen.filename)}`,
          },
          comments: commentsWithReplies,
        });
      }

      // POST /api/screens/:screenId/comments
      const commentCreateMatch = pathname.match(/^\/api\/screens\/(\d+)\/comments$/);
      if (method === 'POST' && commentCreateMatch) {
        const screenId = Number(commentCreateMatch[1]);
        const screen = db.prepare('SELECT * FROM screens WHERE id = ?').get(screenId);
        if (!screen) {
          return sendError(res, 404, '시안을 찾을 수 없습니다.');
        }

        const body = await readJsonBody(req);
        const author = typeof body.author === 'string' ? body.author.trim() : '';
        const content = typeof body.content === 'string' ? body.content.trim() : '';
        const xRatio = Number(body.x_ratio);
        const yRatio = Number(body.y_ratio);

        if (!author) return sendError(res, 400, '작성자 이름을 입력해주세요.');
        if (!content) return sendError(res, 400, '코멘트 내용을 입력해주세요.');
        if (!Number.isFinite(xRatio) || xRatio < 0 || xRatio > 1 || !Number.isFinite(yRatio) || yRatio < 0 || yRatio > 1) {
          return sendError(res, 400, '유효하지 않은 핀 좌표입니다.');
        }

        const maxRow = db
          .prepare('SELECT COALESCE(MAX(pin_number), 0) AS max_pin FROM comments WHERE screen_id = ?')
          .get(screenId);
        const pinNumber = maxRow.max_pin + 1;
        const now = new Date().toISOString();

        const result = db
          .prepare(
            'INSERT INTO comments (screen_id, pin_number, author, content, x_ratio, y_ratio, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
          )
          .run(screenId, pinNumber, author, content, xRatio, yRatio, 'open', now);

        touchBoardActivity(screen.board_id, now);

        const comment = db
          .prepare('SELECT * FROM comments WHERE id = ?')
          .get(result.lastInsertRowid);
        return sendJson(res, 201, { comment: { ...comment, replies: [] } });
      }

      // PATCH /api/comments/:commentId
      const commentPatchMatch = pathname.match(/^\/api\/comments\/(\d+)$/);
      if (method === 'PATCH' && commentPatchMatch) {
        const commentId = Number(commentPatchMatch[1]);
        const existing = db
          .prepare(
            `SELECT c.*, s.board_id FROM comments c JOIN screens s ON s.id = c.screen_id WHERE c.id = ?`
          )
          .get(commentId);
        if (!existing) {
          return sendError(res, 404, '코멘트를 찾을 수 없습니다.');
        }

        const body = await readJsonBody(req);
        if (body.status !== 'open' && body.status !== 'resolved') {
          return sendError(res, 400, '상태는 open 또는 resolved만 가능합니다.');
        }

        db.prepare('UPDATE comments SET status = ? WHERE id = ?').run(body.status, commentId);
        touchBoardActivity(existing.board_id);

        const updated = db.prepare('SELECT * FROM comments WHERE id = ?').get(commentId);
        const replies = db
          .prepare('SELECT * FROM replies WHERE comment_id = ? ORDER BY created_at ASC, id ASC')
          .all(commentId);
        return sendJson(res, 200, { comment: { ...updated, replies } });
      }

      // POST /api/comments/:commentId/replies
      const replyCreateMatch = pathname.match(/^\/api\/comments\/(\d+)\/replies$/);
      if (method === 'POST' && replyCreateMatch) {
        const commentId = Number(replyCreateMatch[1]);
        const existing = db
          .prepare(
            `SELECT c.*, s.board_id FROM comments c JOIN screens s ON s.id = c.screen_id WHERE c.id = ?`
          )
          .get(commentId);
        if (!existing) {
          return sendError(res, 404, '코멘트를 찾을 수 없습니다.');
        }

        const body = await readJsonBody(req);
        const author = typeof body.author === 'string' ? body.author.trim() : '';
        const content = typeof body.content === 'string' ? body.content.trim() : '';
        if (!author) return sendError(res, 400, '작성자 이름을 입력해주세요.');
        if (!content) return sendError(res, 400, '답글 내용을 입력해주세요.');

        const now = new Date().toISOString();
        const result = db
          .prepare('INSERT INTO replies (comment_id, author, content, created_at) VALUES (?, ?, ?, ?)')
          .run(commentId, author, content, now);

        touchBoardActivity(existing.board_id, now);
        const reply = db.prepare('SELECT * FROM replies WHERE id = ?').get(result.lastInsertRowid);
        return sendJson(res, 201, { reply });
      }

      // Serve uploaded images
      if (method === 'GET' && pathname.startsWith('/uploads/')) {
        const safeName = path.basename(pathname.slice('/uploads/'.length));
        const target = path.join(uploadsDir, safeName);
        if (serveFile(res, target)) return;
        res.writeHead(404);
        return res.end('Not found');
      }

      // Serve static assets from public/
      if (method === 'GET' && !pathname.startsWith('/api/')) {
        const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const candidate = path.resolve(PUBLIC_DIR, rel);
        if (candidate.startsWith(PUBLIC_DIR) && serveFile(res, candidate)) {
          return;
        }
        // SPA fallback for /boards/:id and /boards/:id/screens/:screenId
        const indexPath = path.join(PUBLIC_DIR, 'index.html');
        if (serveFile(res, indexPath)) return;
      }

      sendError(res, 404, '요청한 경로를 찾을 수 없습니다.');
    } catch (err) {
      const status = err.status || 500;
      sendError(res, status, err.message || '서버 오류가 발생했습니다.');
    }
  });

  return {
    server,
    db,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          try {
            db.close();
          } catch {}
          resolve();
        });
      }),
  };
}

// Start server when run directly
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 3000);
  const { server } = createApp();
  server.listen(port, '0.0.0.0', () => {
    console.log(`Feedback Board running at http://localhost:${port}`);
  });
}
