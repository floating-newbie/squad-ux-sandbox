'use strict';

const app = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');
const userBox = document.getElementById('user');
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg'];

let userName = localStorage.getItem('fb.user') || '';
let routeToken = 0;
let pageCleanup = null;

// ---------- helpers ----------

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else if (key === 'value') node.value = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child != null && child !== false) node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

const link = (href, props, ...children) => el('a', { href, 'data-link': true, ...props }, ...children);

async function api(method, url, body) {
  const options = { method, headers: {} };
  if (body instanceof Blob) {
    options.body = body;
    options.headers['Content-Type'] = body.type || 'application/octet-stream';
  } else if (body !== undefined) {
    options.body = JSON.stringify(body);
    options.headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `요청에 실패했습니다 (${res.status})`);
  return data;
}

function relTime(iso) {
  const sec = (Date.now() - new Date(iso).getTime()) / 1000;
  if (sec < 60) return '방금 전';
  if (sec < 3600) return `${Math.floor(sec / 60)}분 전`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}시간 전`;
  if (sec < 86400 * 7) return `${Math.floor(sec / 86400)}일 전`;
  return new Date(iso).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
}

const timeEl = (iso) =>
  el('time', { class: 'time', datetime: iso, title: new Date(iso).toLocaleString('ko-KR') }, relTime(iso));

const openBadge = (n) =>
  n > 0
    ? el('span', { class: 'badge badge-open' }, el('span', { class: 'dot' }), `열린 코멘트 ${n}`)
    : el('span', { class: 'badge' }, '열린 코멘트 0');

const emptyState = (title, text, action) =>
  el('div', { class: 'empty' }, el('div', { class: 'empty-title' }, title), el('p', {}, text), action);

function showMessage(text, className = 'error-page') {
  app.replaceChildren(el('div', { class: className }, text));
}

// ---------- modal & user ----------

function openModal({ title, desc, placeholder, emptyMessage, value = '', submitText, cancelable = true, onSubmit }) {
  const input = el('input', { class: 'input', placeholder, value, maxlength: 80 });
  const error = el('div', { class: 'form-error', hidden: true });
  const submit = el('button', { type: 'submit', class: 'btn btn-primary' }, submitText);
  const onKey = (e) => { if (e.key === 'Escape' && cancelable) close(); };
  const close = () => { modalRoot.replaceChildren(); document.removeEventListener('keydown', onKey, true); };
  const form = el('form', {
    class: 'modal',
    onsubmit: async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) { error.textContent = emptyMessage; error.hidden = false; return; }
      submit.disabled = true;
      try {
        await onSubmit(text);
        close();
      } catch (err) {
        error.textContent = err.message;
        error.hidden = false;
        submit.disabled = false;
      }
    },
  },
    el('h2', {}, title), el('p', {}, desc), input, error,
    el('div', { class: 'modal-actions' },
      cancelable && el('button', { type: 'button', class: 'btn', onclick: close }, '취소'),
      submit));
  const backdrop = el('div', { class: 'modal-backdrop', onmousedown: (e) => { if (e.target === backdrop && cancelable) close(); } }, form);
  document.addEventListener('keydown', onKey, true);
  modalRoot.replaceChildren(backdrop);
  input.focus();
  input.select();
}

function renderUser() {
  userBox.replaceChildren();
  if (!userName) return;
  userBox.append(
    el('span', { class: 'avatar' }, userName.slice(0, 1)),
    el('span', {}, userName),
    el('button', { type: 'button', class: 'btn-link', onclick: () => openLogin(true) }, '이름 변경'));
}

function openLogin(cancelable) {
  openModal({
    title: cancelable ? '이름 변경' : '반가워요!',
    desc: '코멘트와 답글에 표시할 이름을 입력하세요. 개발용 간이 로그인이라 비밀번호는 없습니다.',
    placeholder: '이름',
    emptyMessage: '이름을 입력해 주세요.',
    value: userName,
    submitText: cancelable ? '저장' : '시작하기',
    cancelable,
    onSubmit: (name) => {
      userName = name;
      localStorage.setItem('fb.user', name);
      renderUser();
    },
  });
}

// ---------- router ----------

function navigate(path) {
  history.pushState(null, '', path);
  route();
}

function route() {
  pageCleanup?.();
  pageCleanup = null;
  window.scrollTo(0, 0);
  const token = ++routeToken;
  const path = location.pathname;
  let m;
  const run = (view, ...args) =>
    view(token, ...args).catch((err) => { if (token === routeToken) showMessage(err.message); });
  if (path === '/') return run(renderBoards);
  if ((m = path.match(/^\/boards\/(\d+)$/))) return run(renderBoard, m[1]);
  if ((m = path.match(/^\/boards\/(\d+)\/screens\/(\d+)$/))) return run(renderScreen, m[1], m[2]);
  showMessage('페이지를 찾을 수 없습니다.');
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(a.getAttribute('href'));
});
window.addEventListener('popstate', route);
// Keep the browser from opening files dropped outside the upload area.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

// ---------- board list ----------

function createBoard() {
  openModal({
    title: '새 보드',
    desc: '프로젝트나 기능 단위로 보드를 만들고 시안을 모아 보세요.',
    placeholder: '예: 결제 플로우 개선',
    emptyMessage: '보드 이름을 입력해 주세요.',
    submitText: '만들기',
    onSubmit: async (name) => {
      await api('POST', '/api/boards', { name, author: userName });
      route();
    },
  });
}

async function renderBoards(token) {
  document.title = 'Feedback Board';
  showMessage('불러오는 중…', 'loading');
  const boards = await api('GET', '/api/boards');
  if (token !== routeToken) return;
  const totalOpen = boards.reduce((sum, b) => sum + b.open_count, 0);
  const newButton = () => el('button', { type: 'button', class: 'btn btn-primary', onclick: createBoard }, '+ 새 보드');

  const card = (b) =>
    link(`/boards/${b.id}`, { class: 'board-card' },
      el('h2', { title: b.name }, b.name),
      el('div', { class: 'board-meta' }, el('span', { class: 'badge' }, `시안 ${b.screen_count}장`), openBadge(b.open_count)),
      el('div', { class: 'board-foot' }, '마지막 활동 ', timeEl(b.last_activity_at)));

  const results = el('div');
  const search = el('input', {
    type: 'search', class: 'input board-search', placeholder: '보드 이름 검색', 'aria-label': '보드 이름 검색',
    oninput: () => showResults(),
  });

  function showResults() {
    const query = search.value.trim().toLowerCase();
    const matches = boards.filter((b) => b.name.toLowerCase().includes(query));
    results.replaceChildren(matches.length
      ? el('div', { class: 'grid' }, matches.map(card))
      : emptyState(`'${search.value.trim()}'와(과) 일치하는 보드가 없습니다`, '다른 이름으로 검색해 보세요.'));
  }

  app.replaceChildren(el('div', { class: 'page' },
    el('div', { class: 'page-head' },
      el('div', {},
        el('h1', {}, '보드'),
        el('p', { class: 'page-sub' },
          boards.length ? `보드 ${boards.length}개 · 열린 피드백 ${totalOpen}개 남음` : '시안을 올리고 화면 위에서 피드백을 주고받으세요.')),
      el('div', { class: 'page-actions' }, boards.length > 0 && search, newButton())),
    boards.length
      ? results
      : emptyState('아직 보드가 없습니다', '첫 보드를 만들고 시안을 올려 피드백을 받아 보세요.', newButton())));
  if (boards.length) showResults();
}

// ---------- board detail ----------

async function renderBoard(token, boardId) {
  showMessage('불러오는 중…', 'loading');
  let board = await api('GET', `/api/boards/${boardId}`);
  if (token !== routeToken) return;

  const head = el('div', { class: 'page-head' });
  const gridBox = el('div');
  const errorBox = el('div');
  const progress = el('span', { class: 'upload-progress' });
  const fileInput = el('input', {
    type: 'file', accept: 'image/png,image/jpeg', multiple: true, hidden: true,
    onchange: () => { upload([...fileInput.files]); fileInput.value = ''; },
  });
  const pickButton = el('button', { type: 'button', class: 'btn btn-primary', onclick: () => fileInput.click() }, '파일 선택');
  const dropzone = el('div', { class: 'dropzone' },
    el('div', {},
      el('div', { class: 'dropzone-title' }, 'PNG·JPG 시안을 여기로 끌어다 놓으세요'),
      el('div', { class: 'dropzone-hint' }, '여러 장을 한 번에 올릴 수 있어요 · 파일당 최대 10MB')),
    el('div', { style: 'display:flex;align-items:center;gap:12px' }, progress, pickButton, fileInput));
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('is-over'); });
  dropzone.addEventListener('dragleave', (e) => { if (!dropzone.contains(e.relatedTarget)) dropzone.classList.remove('is-over'); });
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-over');
    upload([...e.dataTransfer.files]);
  });

  function paint() {
    document.title = `${board.name} · Feedback Board`;
    const open = board.screens.reduce((sum, s) => sum + s.open_count, 0);
    head.replaceChildren(el('div', { style: 'min-width:0' },
      el('div', { class: 'crumbs' }, link('/', {}, '보드'), el('span', { class: 'sep' }, '/'), el('span', { class: 'current' }, board.name)),
      el('h1', {}, board.name),
      el('p', { class: 'page-sub' }, `시안 ${board.screens.length}장 · 열린 피드백 ${open}개`)));
    gridBox.replaceChildren(board.screens.length
      ? el('div', { class: 'grid' }, board.screens.map((s) =>
        link(`/boards/${board.id}/screens/${s.id}`, { class: 'screen-card' },
          el('div', { class: 'screen-thumb' }, el('img', { src: s.url, alt: s.name, loading: 'lazy' })),
          el('div', { class: 'screen-info' },
            el('h3', { title: s.name }, s.name),
            el('div', { class: 'row' },
              s.open_count > 0
                ? el('span', { class: 'badge badge-open' }, el('span', { class: 'dot' }), `열린 ${s.open_count} / 전체 ${s.comment_count}`)
                : el('span', { class: 'badge' }, s.comment_count ? `모두 해결 · ${s.comment_count}개` : '코멘트 없음'),
              timeEl(s.created_at))))))
      : emptyState('아직 시안이 없습니다', '위 영역에 PNG·JPG 파일을 끌어다 놓거나 [파일 선택]을 눌러 첫 시안을 올려 보세요.'));
  }

  async function upload(files) {
    if (!files.length) return;
    const errors = [];
    const valid = files.filter((f) => {
      if (!IMAGE_TYPES.includes(f.type)) errors.push(`${f.name}: PNG 또는 JPG 이미지만 업로드할 수 있습니다.`);
      else if (f.size > MAX_UPLOAD_BYTES) errors.push(`${f.name}: 파일 크기가 10MB를 초과합니다 (${(f.size / 1048576).toFixed(1)}MB).`);
      else return true;
      return false;
    });
    pickButton.disabled = true;
    let uploaded = 0;
    for (const [i, f] of valid.entries()) {
      progress.textContent = `업로드 중… ${i + 1}/${valid.length}`;
      const name = f.name.replace(/\.[^.]+$/, '') || f.name;
      try {
        await api('POST', `/api/boards/${board.id}/screens?name=${encodeURIComponent(name)}&author=${encodeURIComponent(userName)}`, f);
        uploaded++;
      } catch (err) {
        errors.push(`${f.name}: ${err.message}`);
      }
    }
    progress.textContent = '';
    pickButton.disabled = false;
    errorBox.replaceChildren(errors.length
      ? el('div', { class: 'upload-errors', role: 'alert' },
        el('strong', {}, `${errors.length}개 파일을 올리지 못했습니다`),
        el('ul', {}, errors.map((msg) => el('li', {}, msg))))
      : '');
    if (uploaded && token === routeToken) {
      board = await api('GET', `/api/boards/${board.id}`);
      paint();
    }
  }

  paint();
  app.replaceChildren(el('div', { class: 'page' }, head, dropzone, errorBox, gridBox));
}

// ---------- screen review ----------

async function renderScreen(token, boardId, screenId) {
  showMessage('불러오는 중…', 'loading');
  const screen = await api('GET', `/api/screens/${screenId}`);
  if (token !== routeToken) return;
  if (String(screen.board_id) !== boardId) return showMessage('시안을 찾을 수 없습니다.');
  document.title = `${screen.name} · ${screen.board.name}`;

  const state = {
    comments: screen.comments,
    filter: 'all',
    selectedId: null,
    draft: null, // { x, y } while placing a new pin
    draftText: '',
    openReplies: new Set(),
    replyDrafts: new Map(),
  };
  const visible = (c) => state.filter === 'all' || c.status === state.filter;

  const img = el('img', { src: screen.url, alt: screen.name, draggable: 'false' });
  const stage = el('div', { class: 'stage', onclick: placeDraft }, img);
  const canvas = el('div', { class: 'canvas' }, stage);
  const tabs = el('div', { class: 'tabs', role: 'tablist' });
  const openCount = el('span');
  const list = el('div', { class: 'comment-list' });

  function placeDraft(e) {
    if (e.target.closest('.pin, .composer')) return;
    const r = img.getBoundingClientRect();
    const clamp = (v) => Math.min(1, Math.max(0, v));
    state.draft = { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
    renderPins();
  }

  function cancelDraft() {
    state.draft = null;
    state.draftText = '';
    renderPins();
  }

  function select(id, from) {
    state.selectedId = id;
    for (const n of stage.querySelectorAll('.pin[data-id]')) n.classList.toggle('is-selected', Number(n.dataset.id) === id);
    for (const n of list.querySelectorAll('.comment')) n.classList.toggle('is-selected', Number(n.dataset.id) === id);
    const target = from === 'pin'
      ? list.querySelector(`.comment[data-id="${id}"]`)
      : stage.querySelector(`.pin[data-id="${id}"]`);
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }

  function setFilter(filter) {
    state.filter = filter;
    const selected = state.comments.find((c) => c.id === state.selectedId);
    if (selected && !visible(selected)) state.selectedId = null;
    renderAll();
  }

  function renderTabs() {
    const open = state.comments.filter((c) => c.status === 'open').length;
    const counts = { all: state.comments.length, open, resolved: state.comments.length - open };
    openCount.replaceChildren(open > 0
      ? el('span', { class: 'badge badge-open' }, el('span', { class: 'dot' }), `열린 ${open}`)
      : el('span', { class: 'badge' }, '열린 0'));
    tabs.replaceChildren(...[['all', '전체'], ['open', 'Open'], ['resolved', 'Resolved']].map(([key, label]) =>
      el('button', {
        type: 'button', role: 'tab', 'aria-selected': String(state.filter === key),
        class: `tab${state.filter === key ? ' is-active' : ''}`,
        onclick: () => setFilter(key),
      }, label, el('span', { class: 'count' }, counts[key]))));
  }

  function renderPins() {
    stage.querySelectorAll('.pin, .composer').forEach((n) => n.remove());
    for (const c of state.comments) {
      if (!visible(c)) continue;
      const classes = ['pin', c.status === 'resolved' && 'is-resolved', c.id === state.selectedId && 'is-selected'];
      stage.append(el('button', {
        type: 'button',
        class: classes.filter(Boolean).join(' '),
        style: `left:${c.x * 100}%;top:${c.y * 100}%`,
        'data-id': c.id,
        title: `#${c.number} ${c.author}`,
        'aria-label': `코멘트 ${c.number}번`,
        onclick: () => select(c.id, 'pin'),
      }, c.number));
    }
    if (state.draft) renderComposer();
  }

  function renderComposer() {
    const { x, y } = state.draft;
    const pos = `left:${x * 100}%;top:${y * 100}%`;
    const nextNumber = state.comments.reduce((max, c) => Math.max(max, c.number), 0) + 1;
    const textarea = el('textarea', {
      class: 'textarea', placeholder: '이 위치에 대한 피드백을 남겨 주세요', value: state.draftText,
      oninput: (e) => { state.draftText = e.target.value; },
      onkeydown: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); } },
    });
    const error = el('div', { class: 'form-error', hidden: true });
    const submit = el('button', { type: 'submit', class: 'btn btn-sm btn-primary' }, '등록');
    const form = el('form', {
      class: ['composer', x > 0.6 && 'flip-x', y > 0.6 && 'flip-y'].filter(Boolean).join(' '),
      style: pos,
      onsubmit: async (e) => {
        e.preventDefault();
        const body = state.draftText.trim();
        if (!body) { error.textContent = '코멘트 내용을 입력해 주세요.'; error.hidden = false; return; }
        submit.disabled = true;
        try {
          const comment = await api('POST', `/api/screens/${screen.id}/comments`, { x, y, body, author: userName });
          state.comments.push(comment);
          state.draft = null;
          state.draftText = '';
          if (state.filter === 'resolved') state.filter = 'all';
          state.selectedId = comment.id;
          renderAll();
          list.querySelector(`.comment[data-id="${comment.id}"]`)?.scrollIntoView({ block: 'nearest' });
        } catch (err) {
          error.textContent = err.message;
          error.hidden = false;
          submit.disabled = false;
        }
      },
    },
      textarea, error,
      el('div', { class: 'composer-actions' },
        el('span', { class: 'kbd' }, 'Ctrl/⌘ + Enter'),
        el('button', { type: 'button', class: 'btn btn-sm', onclick: cancelDraft }, '취소'),
        submit));
    stage.append(el('span', { class: 'pin is-draft', style: pos }, nextNumber), form);
    textarea.focus({ preventScroll: true });
  }

  function renderList() {
    const items = state.comments.filter(visible);
    if (items.length) return list.replaceChildren(...items.map(commentCard));
    const empty = {
      all: ['아직 코멘트가 없습니다', '이미지 위 원하는 위치를 클릭해 첫 피드백을 남겨 보세요.'],
      open: ['열린 코멘트가 없습니다', '남은 피드백이 없어요. 모두 해결됐습니다.'],
      resolved: ['해결된 코멘트가 없습니다', '해결 처리한 코멘트가 여기에 모입니다.'],
    }[state.filter];
    list.replaceChildren(emptyState(...empty));
  }

  function renderAll() {
    renderTabs();
    renderPins();
    renderList();
  }

  function rerenderCard(c, focusReply) {
    const card = commentCard(c);
    list.querySelector(`.comment[data-id="${c.id}"]`)?.replaceWith(card);
    if (focusReply) card.querySelector('textarea')?.focus();
  }

  async function toggleStatus(c, button) {
    button.disabled = true;
    try {
      Object.assign(c, await api('PATCH', `/api/comments/${c.id}`, { status: c.status === 'open' ? 'resolved' : 'open' }));
      if (!visible(c) && state.selectedId === c.id) state.selectedId = null;
      renderAll();
    } catch (err) {
      button.disabled = false;
      alert(err.message);
    }
  }

  function replySection(c) {
    if (!state.openReplies.has(c.id)) {
      return el('button', {
        type: 'button', class: 'btn-link reply-toggle',
        onclick: () => { state.openReplies.add(c.id); rerenderCard(c, true); },
      }, '답글 달기');
    }
    const close = () => { state.openReplies.delete(c.id); rerenderCard(c); };
    const error = el('div', { class: 'form-error', hidden: true });
    const submit = el('button', { type: 'submit', class: 'btn btn-sm btn-primary' }, '답글 등록');
    const textarea = el('textarea', {
      class: 'textarea', placeholder: '답글을 입력하세요', value: state.replyDrafts.get(c.id) || '',
      oninput: (e) => state.replyDrafts.set(c.id, e.target.value),
      onkeydown: (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); }
        if (e.key === 'Escape') { e.stopPropagation(); close(); }
      },
    });
    const form = el('form', {
      class: 'reply-form',
      onsubmit: async (e) => {
        e.preventDefault();
        const body = (state.replyDrafts.get(c.id) || '').trim();
        if (!body) { error.textContent = '답글 내용을 입력해 주세요.'; error.hidden = false; return; }
        submit.disabled = true;
        try {
          c.replies.push(await api('POST', `/api/comments/${c.id}/replies`, { body, author: userName }));
          state.replyDrafts.delete(c.id);
          close();
        } catch (err) {
          error.textContent = err.message;
          error.hidden = false;
          submit.disabled = false;
        }
      },
    },
      textarea, error,
      el('div', { class: 'composer-actions' },
        el('button', { type: 'button', class: 'btn btn-sm', onclick: close }, '취소'),
        submit));
    return form;
  }

  function commentCard(c) {
    const resolved = c.status === 'resolved';
    const statusButton = el('button', {
      type: 'button',
      class: `btn status-btn${resolved ? '' : ' to-resolve'}`,
      title: resolved ? 'Open으로 되돌리기' : 'Resolved로 표시',
      onclick: () => toggleStatus(c, statusButton),
    }, resolved ? '다시 열기' : '✓ 해결');
    const classes = ['comment', resolved && 'is-resolved', c.id === state.selectedId && 'is-selected'];
    return el('article', { class: classes.filter(Boolean).join(' '), 'data-id': c.id, onclick: () => select(c.id, 'list') },
      el('div', { class: 'comment-head' },
        el('span', { class: 'num', title: resolved ? 'Resolved' : 'Open' }, c.number),
        el('span', { class: 'author' }, c.author),
        timeEl(c.created_at),
        el('span', { class: 'spacer' }),
        statusButton),
      el('p', { class: 'comment-body' }, c.body),
      c.replies.length > 0 && el('div', { class: 'replies' }, c.replies.map((r) =>
        el('div', { class: 'reply' },
          el('div', { class: 'reply-head' }, el('span', { class: 'author' }, r.author), timeEl(r.created_at)),
          el('p', { class: 'reply-body' }, r.body)))),
      replySection(c));
  }

  const onKey = (e) => {
    if (e.key !== 'Escape' || modalRoot.childElementCount) return;
    if (state.draft) cancelDraft();
    else if (state.selectedId != null) select(null);
  };
  document.addEventListener('keydown', onKey);
  pageCleanup = () => document.removeEventListener('keydown', onKey);

  renderAll();
  app.replaceChildren(el('div', { class: 'review' },
    el('section', { class: 'review-main' },
      el('div', { class: 'review-head' },
        el('div', { class: 'crumbs' },
          link('/', {}, '보드'), el('span', { class: 'sep' }, '/'),
          link(`/boards/${boardId}`, {}, screen.board.name), el('span', { class: 'sep' }, '/'),
          el('span', { class: 'current' }, screen.name)),
        el('span', { class: 'review-hint' }, '이미지를 클릭해 그 위치에 코멘트를 남기세요')),
      canvas),
    el('aside', { class: 'panel' },
      el('div', { class: 'panel-head' },
        el('div', { class: 'panel-title' }, el('h2', {}, '코멘트'), openCount),
        tabs),
      list)));
}

// ---------- start ----------

renderUser();
route();
if (!userName) openLogin(false);
