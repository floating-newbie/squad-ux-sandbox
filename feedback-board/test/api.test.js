import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../server.js';

let app;
let baseUrl;
let tempDir;

// Minimal valid 1x1 PNG
const VALID_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

// Minimal valid JPEG header + EOI
const VALID_JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);

async function startServer(dataDir) {
  const instance = createApp({ dataDir });
  await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
  const { port } = instance.server.address();
  return { instance, url: `http://127.0.0.1:${port}` };
}

describe('Feedback Board API & Persistence', () => {
  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-test-'));
    const started = await startServer(tempDir);
    app = started.instance;
    baseUrl = started.url;
  });

  after(async () => {
    if (app) await app.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('seeds 2 boards, 3 screens, and 6 comments (4 open, 2 resolved)', async () => {
    const res = await fetch(`${baseUrl}/api/boards`);
    assert.equal(res.status, 200);
    const { boards } = await res.json();
    assert.equal(boards.length, 2);

    const totalScreens = boards.reduce((sum, b) => sum + Number(b.screen_count), 0);
    const totalOpen = boards.reduce((sum, b) => sum + Number(b.open_comment_count), 0);
    const totalComments = boards.reduce((sum, b) => sum + Number(b.total_comment_count), 0);

    assert.equal(totalScreens, 3);
    assert.equal(totalComments, 6);
    assert.equal(totalOpen, 4);
  });

  it('AC-1 & AC-8: creates a board and persists across server restart', async () => {
    const createRes = await fetch(`${baseUrl}/api/boards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '테스트 신규 보드' }),
    });
    assert.equal(createRes.status, 201);
    const { board } = await createRes.json();
    assert.equal(board.name, '테스트 신규 보드');

    // Restart server with same dataDir
    await app.close();
    const restarted = await startServer(tempDir);
    app = restarted.instance;
    baseUrl = restarted.url;

    const listRes = await fetch(`${baseUrl}/api/boards`);
    const { boards } = await listRes.json();
    assert.ok(boards.some((b) => b.id === board.id && b.name === '테스트 신규 보드'));
  });

  it('AC-2: accepts PNG/JPG uploads and rejects invalid formats or >10MB files', async () => {
    const listRes = await fetch(`${baseUrl}/api/boards`);
    const { boards } = await listRes.json();
    const boardId = boards[0].id;

    // Valid PNG + JPG multi-file upload
    const okForm = new FormData();
    okForm.append('files', new Blob([VALID_PNG], { type: 'image/png' }), 'design-1.png');
    okForm.append('files', new Blob([VALID_JPG], { type: 'image/jpeg' }), 'design-2.jpg');

    const okRes = await fetch(`${baseUrl}/api/boards/${boardId}/screens`, {
      method: 'POST',
      body: okForm,
    });
    assert.equal(okRes.status, 201);
    const okData = await okRes.json();
    assert.equal(okData.screens.length, 2);

    // Invalid format (.txt / text content)
    const badTypeForm = new FormData();
    badTypeForm.append('files', new Blob(['not an image'], { type: 'text/plain' }), 'malicious.txt');
    const badTypeRes = await fetch(`${baseUrl}/api/boards/${boardId}/screens`, {
      method: 'POST',
      body: badTypeForm,
    });
    assert.equal(badTypeRes.status, 400);
    const badTypeData = await badTypeRes.json();
    assert.match(badTypeData.error, /PNG 또는 JPG/);

    // >10MB file
    const oversized = Buffer.alloc(10 * 1024 * 1024 + 100);
    VALID_PNG.copy(oversized, 0);
    const bigForm = new FormData();
    bigForm.append('files', new Blob([oversized], { type: 'image/png' }), 'huge.png');
    const bigRes = await fetch(`${baseUrl}/api/boards/${boardId}/screens`, {
      method: 'POST',
      body: bigForm,
    });
    assert.equal(bigRes.status, 400);
    const bigData = await bigRes.json();
    assert.match(bigData.error, /10MB/);
  });

  it('AC-3, AC-5, AC-7: creates pinned comment, toggles resolved status, and adds reply', async () => {
    const boardsRes = await fetch(`${baseUrl}/api/boards`);
    const { boards } = await boardsRes.json();
    const targetBoard = boards[0];

    const detailRes = await fetch(`${baseUrl}/api/boards/${targetBoard.id}`);
    const { screens } = await detailRes.json();
    const screen = screens[0];

    // Create comment
    const commentRes = await fetch(`${baseUrl}/api/screens/${screen.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        author: '지훈(PM)',
        content: '버튼 여백을 조금 늘려주세요.',
        x_ratio: 0.425,
        y_ratio: 0.68,
      }),
    });
    assert.equal(commentRes.status, 201);
    const { comment } = await commentRes.json();
    assert.equal(comment.status, 'open');
    assert.equal(comment.x_ratio, 0.425);
    assert.equal(comment.y_ratio, 0.68);

    // Add reply (AC-7)
    const replyRes = await fetch(`${baseUrl}/api/comments/${comment.id}/replies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        author: '서연(디자이너)',
        content: '16px로 수정하겠습니다.',
      }),
    });
    assert.equal(replyRes.status, 201);
    const { reply } = await replyRes.json();
    assert.equal(reply.author, '서연(디자이너)');

    // Toggle to resolved (AC-5)
    const patchRes = await fetch(`${baseUrl}/api/comments/${comment.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'resolved' }),
    });
    assert.equal(patchRes.status, 200);
    const { comment: updated } = await patchRes.json();
    assert.equal(updated.status, 'resolved');
    assert.equal(updated.replies.length, 1);
  });

  it('serves SPA fallback for deep routes', async () => {
    const res = await fetch(`${baseUrl}/boards/1/screens/1`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Feedback Board/);
  });
});
