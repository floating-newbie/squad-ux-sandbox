const USER_STORAGE_KEY = 'feedback_board_user';
const MAX_FILE_SIZE = 10 * 1024 * 1024;

const state = {
  userName: localStorage.getItem(USER_STORAGE_KEY) || '',
  pendingLoginCallback: null,
  // Screen review state
  activeCommentId: null,
  filterStatus: 'all', // 'all' | 'open' | 'resolved'
  draftPin: null, // { x_ratio, y_ratio }
};

const mainEl = document.getElementById('main-content');
const breadcrumbEl = document.getElementById('breadcrumb');
const currentUserNameEl = document.getElementById('current-user-name');
const changeUserBtn = document.getElementById('change-user-btn');

const loginModal = document.getElementById('login-modal');
const loginForm = document.getElementById('login-form');
const loginNameInput = document.getElementById('login-name-input');
const loginCancelBtn = document.getElementById('login-cancel-btn');

const boardModal = document.getElementById('board-modal');
const boardForm = document.getElementById('board-form');
const boardNameInput = document.getElementById('board-name-input');
const boardCancelBtn = document.getElementById('board-cancel-btn');
const boardFormError = document.getElementById('board-form-error');

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const now = Date.now();
  const diffMin = Math.floor((now - d.getTime()) / 60000);
  if (diffMin < 1) return '방금 전';
  if (diffMin < 60) return `${diffMin}분 전`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}시간 전`;
  return d.toLocaleString('ko-KR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function api(url, options = {}) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `요청에 실패했습니다. (${res.status})`);
  }
  return data;
}

function updateUserUI() {
  currentUserNameEl.textContent = state.userName || '미설정';
}

function openLoginModal(onSaved = null) {
  state.pendingLoginCallback = onSaved;
  loginNameInput.value = state.userName;
  loginModal.classList.remove('hidden');
  setTimeout(() => loginNameInput.focus(), 20);
}

function closeLoginModal() {
  loginModal.classList.add('hidden');
  state.pendingLoginCallback = null;
}

function ensureUserName(callback) {
  if (state.userName.trim()) {
    callback(state.userName.trim());
    return;
  }
  openLoginModal(callback);
}

changeUserBtn.addEventListener('click', () => openLoginModal());
loginCancelBtn.addEventListener('click', closeLoginModal);
loginModal.addEventListener('click', (e) => {
  if (e.target === loginModal) closeLoginModal();
});

loginForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = loginNameInput.value.trim();
  if (!name) return;
  state.userName = name;
  localStorage.setItem(USER_STORAGE_KEY, name);
  updateUserUI();
  const cb = state.pendingLoginCallback;
  closeLoginModal();
  if (cb) cb(name);
});

// Board creation modal
function openBoardModal() {
  boardNameInput.value = '';
  boardFormError.classList.add('hidden');
  boardFormError.textContent = '';
  boardModal.classList.remove('hidden');
  setTimeout(() => boardNameInput.focus(), 20);
}

function closeBoardModal() {
  boardModal.classList.add('hidden');
}

boardCancelBtn.addEventListener('click', closeBoardModal);
boardModal.addEventListener('click', (e) => {
  if (e.target === boardModal) closeBoardModal();
});

// Navigation
function navigate(path) {
  if (window.location.pathname === path) {
    route();
    return;
  }
  window.history.pushState({}, '', path);
  route();
}

document.addEventListener('click', (e) => {
  const link = e.target.closest('a[data-link]');
  if (!link) return;
  e.preventDefault();
  navigate(link.getAttribute('href'));
});

window.addEventListener('popstate', route);

function setBreadcrumb(items) {
  if (!items || items.length === 0) {
    breadcrumbEl.innerHTML = '';
    return;
  }
  breadcrumbEl.innerHTML = items
    .map((item, idx) => {
      const sep = '<span class="breadcrumb-sep">/</span>';
      if (item.href && idx < items.length - 1) {
        return `${sep}<a href="${escapeHtml(item.href)}" data-link>${escapeHtml(item.label)}</a>`;
      }
      return `${sep}<span class="breadcrumb-current">${escapeHtml(item.label)}</span>`;
    })
    .join('');
}

async function route() {
  const path = window.location.pathname;
  state.activeCommentId = null;
  state.draftPin = null;

  const screenMatch = path.match(/^\/boards\/(\d+)\/screens\/(\d+)$/);
  if (screenMatch) {
    await renderScreenReviewView(Number(screenMatch[1]), Number(screenMatch[2]));
    return;
  }

  const boardMatch = path.match(/^\/boards\/(\d+)$/);
  if (boardMatch) {
    await renderBoardDetailView(Number(boardMatch[1]));
    return;
  }

  await renderBoardsView();
}

// 1. 보드 목록 (/)
async function renderBoardsView() {
  setBreadcrumb([]);
  mainEl.innerHTML = '<div class="empty-state"><p>보드 목록을 불러오는 중입니다...</p></div>';

  try {
    const { boards } = await api('/api/boards');

    const headerHtml = `
      <div class="page-header">
        <div>
          <h1 class="page-title">디자인 피드백 보드</h1>
          <p class="page-subtitle">시안별 열린 피드백 개수와 최근 활동을 한눈에 확인하세요.</p>
        </div>
        <button type="button" class="btn btn-primary" id="new-board-btn">+ 새 보드 만들기</button>
      </div>
    `;

    if (boards.length === 0) {
      mainEl.innerHTML = `
        ${headerHtml}
        <div class="empty-state">
          <h3>아직 생성된 보드가 없습니다</h3>
          <p>첫 번째 피드백 보드를 만들어 시안 리뷰를 시작해보세요.</p>
          <button type="button" class="btn btn-primary" id="empty-new-board-btn">+ 새 보드 만들기</button>
        </div>
      `;
      document.getElementById('new-board-btn').addEventListener('click', openBoardModal);
      document.getElementById('empty-new-board-btn').addEventListener('click', openBoardModal);
      return;
    }

    const cardsHtml = boards
      .map((b) => {
        const openCount = Number(b.open_comment_count || 0);
        const openBadgeClass = openCount > 0 ? 'badge-open' : 'badge-resolved';
        const openText = openCount > 0 ? `열린 코멘트 ${openCount}개` : '열린 코멘트 0개';
        return `
          <a href="/boards/${b.id}" class="board-card" data-link>
            <div class="board-card-top">
              <h2 class="board-card-title">${escapeHtml(b.name)}</h2>
              <span class="badge ${openBadgeClass}">${openText}</span>
            </div>
            <div class="board-card-meta">
              <span>시안 ${b.screen_count}장</span>
              <span>마지막 활동 ${formatTime(b.last_activity_at)}</span>
            </div>
          </a>
        `;
      })
      .join('');

    mainEl.innerHTML = `
      ${headerHtml}
      <div class="board-grid">${cardsHtml}</div>
    `;
    document.getElementById('new-board-btn').addEventListener('click', openBoardModal);
  } catch (err) {
    mainEl.innerHTML = `<div class="empty-state"><h3>불러오기 실패</h3><p>${escapeHtml(err.message)}</p></div>`;
  }
}

boardForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = boardNameInput.value.trim();
  if (!name) return;

  boardFormError.classList.add('hidden');
  try {
    await api('/api/boards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    closeBoardModal();
    if (window.location.pathname === '/') {
      await renderBoardsView();
    } else {
      navigate('/');
    }
  } catch (err) {
    boardFormError.textContent = err.message;
    boardFormError.classList.remove('hidden');
  }
});

// 2. 보드 상세 (/boards/:id)
async function renderBoardDetailView(boardId) {
  setBreadcrumb([{ label: '보드 목록', href: '/' }, { label: '로딩 중...' }]);
  mainEl.innerHTML = '<div class="empty-state"><p>보드 정보를 불러오는 중입니다...</p></div>';

  try {
    const { board, screens } = await api(`/api/boards/${boardId}`);
    setBreadcrumb([
      { label: '보드 목록', href: '/' },
      { label: board.name },
    ]);

    const totalOpen = screens.reduce((acc, s) => acc + Number(s.open_comment_count || 0), 0);

    mainEl.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">${escapeHtml(board.name)}</h1>
          <p class="page-subtitle">시안 ${screens.length}장 · 열린 피드백 ${totalOpen}개</p>
        </div>
        <a href="/" class="btn btn-secondary" data-link>← 보드 목록</a>
      </div>

      <div id="dropzone" class="dropzone">
        <p class="dropzone-title">시안 이미지를 드래그 앤 드롭하거나 파일 선택으로 업로드하세요</p>
        <p class="dropzone-hint">PNG, JPG 형식만 가능 · 파일당 최대 10MB · 여러 장 동시 업로드 지원</p>
        <input id="file-input" type="file" accept=".png,.jpg,.jpeg,image/png,image/jpeg" multiple class="hidden" />
        <button type="button" class="btn btn-primary btn-sm" id="select-files-btn">이미지 파일 선택</button>
        <div id="upload-error" class="upload-error-banner hidden"></div>
      </div>

      <div id="screens-container"></div>
    `;

    const screensContainer = document.getElementById('screens-container');
    if (screens.length === 0) {
      screensContainer.innerHTML = `
        <div class="empty-state">
          <h3>등록된 시안이 없습니다</h3>
          <p>상단 영역에 PNG 또는 JPG 시안 이미지를 올려 피드백을 받아보세요.</p>
        </div>
      `;
    } else {
      screensContainer.innerHTML = `
        <div class="screen-grid">
          ${screens
            .map((s) => {
              const openCnt = Number(s.open_comment_count || 0);
              const badgeCls = openCnt > 0 ? 'badge-open' : 'badge-resolved';
              return `
                <a href="/boards/${board.id}/screens/${s.id}" class="screen-card" data-link>
                  <div class="screen-thumb-wrap">
                    <img src="${escapeHtml(s.image_url)}" alt="${escapeHtml(s.title)}" loading="lazy" />
                  </div>
                  <div class="screen-card-body">
                    <h3 class="screen-card-title">${escapeHtml(s.title)}</h3>
                    <span class="badge ${badgeCls}">Open ${openCnt} / 전체 ${s.total_comment_count}</span>
                  </div>
                </a>
              `;
            })
            .join('')}
        </div>
      `;
    }

    const dropzone = document.getElementById('dropzone');
    const fileInput = document.getElementById('file-input');
    const selectBtn = document.getElementById('select-files-btn');
    const uploadError = document.getElementById('upload-error');

    function showUploadError(msg) {
      uploadError.textContent = msg;
      uploadError.classList.remove('hidden');
    }

    async function handleUpload(fileList) {
      const files = Array.from(fileList || []);
      if (files.length === 0) return;

      uploadError.classList.add('hidden');

      // Client-side validation (server also validates magic bytes & size)
      for (const file of files) {
        const lower = file.name.toLowerCase();
        const validType =
          file.type === 'image/png' ||
          file.type === 'image/jpeg' ||
          lower.endsWith('.png') ||
          lower.endsWith('.jpg') ||
          lower.endsWith('.jpeg');
        if (!validType) {
          showUploadError(`PNG 또는 JPG 이미지 파일만 업로드할 수 있습니다. (${file.name})`);
          return;
        }
        if (file.size > MAX_FILE_SIZE) {
          showUploadError(`파일 크기는 10MB를 초과할 수 없습니다. (${file.name})`);
          return;
        }
      }

      const formData = new FormData();
      for (const file of files) {
        formData.append('files', file);
      }

      selectBtn.disabled = true;
      selectBtn.textContent = '업로드 중...';
      try {
        await api(`/api/boards/${boardId}/screens`, {
          method: 'POST',
          body: formData,
        });
        await renderBoardDetailView(boardId);
      } catch (err) {
        showUploadError(err.message);
        selectBtn.disabled = false;
        selectBtn.textContent = '이미지 파일 선택';
      }
    }

    selectBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      handleUpload(fileInput.files);
      fileInput.value = '';
    });

    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('dragover');
    });
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      handleUpload(e.dataTransfer.files);
    });
  } catch (err) {
    mainEl.innerHTML = `<div class="empty-state"><h3>보드를 찾을 수 없습니다</h3><p>${escapeHtml(err.message)}</p><a href="/" class="btn btn-secondary" data-link>보드 목록으로</a></div>`;
  }
}

// 3. 시안 리뷰 (/boards/:id/screens/:screenId)
async function renderScreenReviewView(boardId, screenId) {
  setBreadcrumb([
    { label: '보드 목록', href: '/' },
    { label: '보드', href: `/boards/${boardId}` },
    { label: '로딩 중...' },
  ]);
  mainEl.innerHTML = '<div class="empty-state"><p>시안을 불러오는 중입니다...</p></div>';

  try {
    const data = await api(`/api/boards/${boardId}/screens/${screenId}`);
    let { board, screen, comments } = data;

    setBreadcrumb([
      { label: '보드 목록', href: '/' },
      { label: board.name, href: `/boards/${board.id}` },
      { label: screen.title },
    ]);

    mainEl.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">${escapeHtml(screen.title)}</h1>
          <p class="page-subtitle" id="screen-summary"></p>
        </div>
        <a href="/boards/${board.id}" class="btn btn-secondary" data-link>← 시안 목록</a>
      </div>

      <div class="review-layout">
        <section class="canvas-panel">
          <div class="canvas-toolbar">
            <span class="canvas-guide">시안 이미지 위 원하는 위치를 클릭해 피드백 핀을 추가하세요.</span>
            <span class="badge badge-open" id="open-counter-badge">열린 피드백 0개</span>
          </div>
          <div class="canvas-viewport">
            <div class="canvas-stage" id="canvas-stage">
              <img src="${escapeHtml(screen.image_url)}" alt="${escapeHtml(screen.title)}" class="canvas-image" id="canvas-image" draggable="false" />
              <div id="pins-layer"></div>
            </div>
          </div>
          <div id="pin-composer-slot"></div>
        </section>

        <aside class="comments-panel">
          <div class="comments-header">
            <div class="comments-title-row">
              <h2 class="comments-title">피드백 코멘트</h2>
              <span class="badge badge-neutral" id="filtered-count-badge">0개</span>
            </div>
            <div class="filter-tabs" role="tablist" aria-label="상태 필터">
              <button type="button" class="filter-tab" data-filter="all">전체</button>
              <button type="button" class="filter-tab" data-filter="open">Open</button>
              <button type="button" class="filter-tab" data-filter="resolved">Resolved</button>
            </div>
          </div>
          <div class="comments-list" id="comments-list"></div>
        </aside>
      </div>
    `;

    const canvasStage = document.getElementById('canvas-stage');
    const canvasImage = document.getElementById('canvas-image');
    const pinsLayer = document.getElementById('pins-layer');
    const composerSlot = document.getElementById('pin-composer-slot');
    const commentsListEl = document.getElementById('comments-list');
    const screenSummaryEl = document.getElementById('screen-summary');
    const openCounterBadge = document.getElementById('open-counter-badge');
    const filteredCountBadge = document.getElementById('filtered-count-badge');
    const filterButtons = Array.from(document.querySelectorAll('.filter-tab'));

    function getFilteredComments() {
      if (state.filterStatus === 'all') return comments;
      return comments.filter((c) => c.status === state.filterStatus);
    }

    function renderReviewParts(scrollToActive = false) {
      const openCount = comments.filter((c) => c.status === 'open').length;
      const resolvedCount = comments.filter((c) => c.status === 'resolved').length;
      screenSummaryEl.textContent = `전체 코멘트 ${comments.length}개 · Open ${openCount}개 · Resolved ${resolvedCount}개`;
      openCounterBadge.textContent = `열린 피드백 ${openCount}개`;
      openCounterBadge.className = `badge ${openCount > 0 ? 'badge-open' : 'badge-resolved'}`;

      filterButtons.forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.filter === state.filterStatus);
      });

      const visibleComments = getFilteredComments();
      filteredCountBadge.textContent = `${visibleComments.length}개`;

      // Render pins (filtered together with list per AC-6)
      const pinsHtml = visibleComments
        .map((c) => {
          const activeCls = state.activeCommentId === c.id ? 'is-active' : '';
          const statusCls = c.status === 'resolved' ? 'pin-resolved' : 'pin-open';
          return `
            <button
              type="button"
              class="pin ${statusCls} ${activeCls}"
              data-pin-id="${c.id}"
              style="left: ${(c.x_ratio * 100).toFixed(4)}%; top: ${(c.y_ratio * 100).toFixed(4)}%;"
              title="#${c.pin_number} ${escapeHtml(c.author)}"
              aria-label="핀 ${c.pin_number}"
            >${c.pin_number}</button>
          `;
        })
        .join('');

      const draftPinHtml = state.draftPin
        ? `<div class="pin pin-draft" style="left: ${(state.draftPin.x_ratio * 100).toFixed(4)}%; top: ${(state.draftPin.y_ratio * 100).toFixed(4)}%;">+</div>`
        : '';

      pinsLayer.innerHTML = pinsHtml + draftPinHtml;

      // Render draft composer
      if (state.draftPin) {
        composerSlot.innerHTML = `
          <form id="pin-composer-form" class="pin-composer">
            <div class="pin-composer-header">
              <span>새 핀 코멘트 작성</span>
              <span>작성자: ${escapeHtml(state.userName || '미설정')}</span>
            </div>
            <textarea id="pin-comment-input" class="textarea" placeholder="이 위치에 대한 피드백을 입력하세요..." required></textarea>
            <p id="pin-composer-error" class="form-error hidden"></p>
            <div class="pin-composer-actions">
              <button type="button" class="btn btn-secondary btn-sm" id="cancel-draft-btn">취소</button>
              <button type="submit" class="btn btn-primary btn-sm">핀 저장</button>
            </div>
          </form>
        `;
        const input = document.getElementById('pin-comment-input');
        setTimeout(() => input.focus(), 10);

        document.getElementById('cancel-draft-btn').addEventListener('click', () => {
          state.draftPin = null;
          renderReviewParts();
        });

        document.getElementById('pin-composer-form').addEventListener('submit', (e) => {
          e.preventDefault();
          const content = input.value.trim();
          if (!content) return;
          const draft = state.draftPin;
          ensureUserName(async (author) => {
            try {
              const { comment } = await api(`/api/screens/${screenId}/comments`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  author,
                  content,
                  x_ratio: draft.x_ratio,
                  y_ratio: draft.y_ratio,
                }),
              });
              comments.push(comment);
              state.draftPin = null;
              state.activeCommentId = comment.id;
              if (state.filterStatus === 'resolved') {
                state.filterStatus = 'all';
              }
              renderReviewParts(true);
            } catch (err) {
              const errEl = document.getElementById('pin-composer-error');
              if (errEl) {
                errEl.textContent = err.message;
                errEl.classList.remove('hidden');
              }
            }
          });
        });
      } else {
        composerSlot.innerHTML = '';
      }

      // Render comments list
      if (visibleComments.length === 0) {
        const emptyMsg =
          comments.length === 0
            ? '아직 등록된 코멘트가 없습니다. 시안 이미지를 클릭해 첫 핀을 남겨보세요.'
            : '선택한 필터 조건에 해당하는 코멘트가 없습니다.';
        commentsListEl.innerHTML = `
          <div class="empty-state" style="padding: 32px 16px;">
            <h3>코멘트 없음</h3>
            <p style="margin-bottom: 0;">${emptyMsg}</p>
          </div>
        `;
      } else {
        commentsListEl.innerHTML = visibleComments
          .map((c) => {
            const isActive = state.activeCommentId === c.id;
            const isResolved = c.status === 'resolved';
            const repliesHtml = (c.replies || [])
              .map(
                (r) => `
                  <div class="reply-item">
                    <div class="reply-meta">
                      <span class="reply-author">${escapeHtml(r.author)}</span>
                      <span class="reply-time">${formatTime(r.created_at)}</span>
                    </div>
                    <p class="reply-content">${escapeHtml(r.content)}</p>
                  </div>
                `
              )
              .join('');

            return `
              <article class="comment-card ${isActive ? 'is-active' : ''}" data-comment-id="${c.id}">
                <div class="comment-card-head">
                  <div class="comment-author-wrap">
                    <span class="comment-pin-badge ${isResolved ? 'resolved' : 'open'}">${c.pin_number}</span>
                    <span class="comment-author">${escapeHtml(c.author)}</span>
                  </div>
                  <span class="comment-time">${formatTime(c.created_at)}</span>
                </div>
                <p class="comment-body">${escapeHtml(c.content)}</p>
                <div class="comment-footer">
                  <span class="badge ${isResolved ? 'badge-resolved' : 'badge-open'}">
                    ${isResolved ? 'Resolved' : 'Open'}
                  </span>
                  <button
                    type="button"
                    class="status-toggle-btn ${isResolved ? 'is-resolved' : 'is-open'}"
                    data-toggle-status-id="${c.id}"
                  >
                    ${isResolved ? '다시 열기 (Open)' : '해결 처리 (Resolve)'}
                  </button>
                </div>

                <div class="replies-box">
                  ${repliesHtml}
                  <form class="reply-form" data-reply-form-id="${c.id}">
                    <input
                      type="text"
                      class="reply-input"
                      placeholder="답글 입력..."
                      maxlength="500"
                      required
                    />
                    <button type="submit" class="btn btn-secondary btn-sm">등록</button>
                  </form>
                </div>
              </article>
            `;
          })
          .join('');
      }

      if (scrollToActive && state.activeCommentId) {
        const activeCard = commentsListEl.querySelector(
          `[data-comment-id="${state.activeCommentId}"]`
        );
        if (activeCard) {
          activeCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    }

    // Click on image to create draft pin
    canvasStage.addEventListener('click', (e) => {
      if (e.target.closest('.pin')) return;
      const rect = canvasImage.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const xRatio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      const yRatio = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
      state.draftPin = { x_ratio: xRatio, y_ratio: yRatio };
      renderReviewParts();
    });

    // Click pin -> highlight comment card & scroll into view (AC-4)
    pinsLayer.addEventListener('click', (e) => {
      const pinBtn = e.target.closest('[data-pin-id]');
      if (!pinBtn) return;
      e.stopPropagation();
      state.activeCommentId = Number(pinBtn.dataset.pinId);
      renderReviewParts(true);
    });

    // Filter tabs (AC-6)
    filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filterStatus = btn.dataset.filter;
        renderReviewParts();
      });
    });

    // Comment list interactions (select card, toggle status, submit reply)
    commentsListEl.addEventListener('click', async (e) => {
      const toggleBtn = e.target.closest('[data-toggle-status-id]');
      if (toggleBtn) {
        e.stopPropagation();
        const id = Number(toggleBtn.dataset.toggleStatusId);
        const target = comments.find((c) => c.id === id);
        if (!target) return;
        const nextStatus = target.status === 'open' ? 'resolved' : 'open';
        try {
          const { comment } = await api(`/api/comments/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: nextStatus }),
          });
          const idx = comments.findIndex((c) => c.id === id);
          if (idx !== -1) comments[idx] = comment;
          renderReviewParts();
        } catch (err) {
          alert(err.message);
        }
        return;
      }

      if (e.target.closest('.reply-form')) return;

      const card = e.target.closest('[data-comment-id]');
      if (card) {
        state.activeCommentId = Number(card.dataset.commentId);
        renderReviewParts(false);
      }
    });

    commentsListEl.addEventListener('submit', (e) => {
      const form = e.target.closest('[data-reply-form-id]');
      if (!form) return;
      e.preventDefault();
      const commentId = Number(form.dataset.replyFormId);
      const input = form.querySelector('.reply-input');
      const content = input.value.trim();
      if (!content) return;

      ensureUserName(async (author) => {
        try {
          const { reply } = await api(`/api/comments/${commentId}/replies`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ author, content }),
          });
          const target = comments.find((c) => c.id === commentId);
          if (target) {
            target.replies = target.replies || [];
            target.replies.push(reply);
          }
          state.activeCommentId = commentId;
          renderReviewParts();
        } catch (err) {
          alert(err.message);
        }
      });
    });

    renderReviewParts();
  } catch (err) {
    mainEl.innerHTML = `<div class="empty-state"><h3>시안을 불러올 수 없습니다</h3><p>${escapeHtml(err.message)}</p><a href="/boards/${boardId}" class="btn btn-secondary" data-link>보드로 돌아가기</a></div>`;
  }
}

// Init
updateUserUI();
if (!state.userName) {
  openLoginModal();
}
route();
