import * as pdfjsLib from '/static/js/pdfjs/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = APP_CONFIG.workerSrc;

// ── State ─────────────────────────────────────────────────────────────────
const state = {
  pdfDoc: null,
  currentPage: 1,
  totalPages: 0,
  scale: 1.5,
  rendering: false,
  // mode: 'view' | 'text-select' | 'rect-draw'
  mode: 'view',
  pending: null,   // { type, data } for the unsaved annotation being composed
};

// ── DOM refs ──────────────────────────────────────────────────────────────
const canvas        = document.getElementById('pdf-canvas');
const ctx           = canvas.getContext('2d');
const textLayerDiv  = document.getElementById('pdf-text-layer');
const annotOverlay  = document.getElementById('annotation-overlay');
const drawSurface   = document.getElementById('draw-surface');
const pageNumEl     = document.getElementById('page-num');
const pageTotalEl   = document.getElementById('page-total');
const annotList     = document.getElementById('annotation-list');
const formWrap      = document.getElementById('annotation-form-wrap');
const formTitle     = document.getElementById('annot-form-title');
const annotPreview  = document.getElementById('annot-preview');
const commentInput  = document.getElementById('annot-comment');
const sidebarPageNums  = document.querySelectorAll('.sidebar-page-num');
const loadingEl        = document.getElementById('pdf-loading');
const viewerContainer  = document.getElementById('viewer-container');

// ── Boot ──────────────────────────────────────────────────────────────────
async function init() {
  try {
    state.pdfDoc = await pdfjsLib.getDocument(APP_CONFIG.pdfUrl).promise;
    state.totalPages = state.pdfDoc.numPages;
    pageTotalEl.textContent = state.totalPages;
    await renderPage(state.currentPage);
    loadingEl.style.display = 'none';
    viewerContainer.style.display = 'inline-block';
  } catch (err) {
    console.error('PDF load error:', err);
    loadingEl.innerHTML = `<p class="viewer-error">Failed to load PDF: ${escapeHtml(err.message)}</p>`;
  }

  bindToolbar();
  bindModeButtons();
  bindAnnotationForm();
  bindRectDraw();
  bindTextSelect();
  document.addEventListener('keydown', e => { if (e.key === 'Escape') resetMode(); });
}

// ── Rendering ─────────────────────────────────────────────────────────────
async function renderPage(pageNum) {
  if (state.rendering) return;
  state.rendering = true;
  resetMode();

  const page      = await state.pdfDoc.getPage(pageNum);
  const viewport  = page.getViewport({ scale: state.scale });

  canvas.width  = viewport.width;
  canvas.height = viewport.height;

  await page.render({ canvasContext: ctx, viewport }).promise;

  // Size annotation overlay and draw surface to match canvas
  for (const el of [annotOverlay, drawSurface]) {
    el.style.width  = viewport.width  + 'px';
    el.style.height = viewport.height + 'px';
  }

  // Text layer — PDF.js 5 uses a TextLayer class (renderTextLayer was removed)
  textLayerDiv.innerHTML = '';
  textLayerDiv.style.width  = viewport.width  + 'px';
  textLayerDiv.style.height = viewport.height + 'px';
  const textContent = await page.getTextContent();
  const textLayer = new pdfjsLib.TextLayer({
    textContentSource: textContent,
    container: textLayerDiv,
    viewport,
  });
  await textLayer.render();

  state.currentPage = pageNum;
  state.rendering   = false;
  pageNumEl.textContent = pageNum;
  sidebarPageNums.forEach(el => el.textContent = pageNum);
  updateNavButtons();

  await fetchAndRenderAnnotations(pageNum);
}

// ── Page navigation ───────────────────────────────────────────────────────
function updateNavButtons() {
  document.getElementById('btn-prev').disabled = state.rendering || state.currentPage <= 1;
  document.getElementById('btn-next').disabled = state.rendering || state.currentPage >= state.totalPages;
}

function bindToolbar() {
  document.getElementById('btn-prev').addEventListener('click', () => {
    if (!state.rendering && state.currentPage > 1) renderPage(state.currentPage - 1);
  });
  document.getElementById('btn-next').addEventListener('click', () => {
    if (!state.rendering && state.currentPage < state.totalPages) renderPage(state.currentPage + 1);
  });
  document.getElementById('btn-zoom-in').addEventListener('click', () => {
    if (state.rendering) return;
    state.scale = Math.min(state.scale + 0.25, 4.0);
    renderPage(state.currentPage);
  });
  document.getElementById('btn-zoom-out').addEventListener('click', () => {
    if (state.rendering) return;
    state.scale = Math.max(state.scale - 0.25, 0.5);
    renderPage(state.currentPage);
  });
}

// ── Mode management ───────────────────────────────────────────────────────
function setMode(mode) {
  state.mode = mode;
  state.pending = null;
  hideAnnotationForm();

  const btnText   = document.getElementById('btn-mode-text');
  const btnRect   = document.getElementById('btn-mode-rect');
  const btnCancel = document.getElementById('btn-mode-cancel');

  btnText.classList.toggle('btn-active', mode === 'text-select');
  btnRect.classList.toggle('btn-active', mode === 'rect-draw');
  btnCancel.style.display = (mode !== 'view') ? 'inline-block' : 'none';

  // text layer pointer events
  textLayerDiv.classList.toggle('text-select-active', mode === 'text-select');

  // draw surface visibility
  drawSurface.style.display = (mode === 'rect-draw') ? 'block' : 'none';
  drawSurface.innerHTML = '';

  if (mode === 'text-select') {
    window.getSelection()?.removeAllRanges();
  }
}

function resetMode() {
  setMode('view');
}

function bindModeButtons() {
  document.getElementById('btn-mode-text').addEventListener('click', () => {
    setMode(state.mode === 'text-select' ? 'view' : 'text-select');
  });
  document.getElementById('btn-mode-rect').addEventListener('click', () => {
    setMode(state.mode === 'rect-draw' ? 'view' : 'rect-draw');
  });
  document.getElementById('btn-mode-cancel').addEventListener('click', resetMode);
}

// ── Annotation form ───────────────────────────────────────────────────────
function showAnnotationForm(title, previewHtml) {
  formTitle.textContent  = title;
  annotPreview.innerHTML = previewHtml || '';
  commentInput.value     = '';
  formWrap.style.display = 'block';
  commentInput.focus();
}

function hideAnnotationForm() {
  formWrap.style.display = 'none';
  commentInput.value     = '';
  annotPreview.innerHTML = '';
}

function bindAnnotationForm() {
  document.getElementById('btn-annot-submit').addEventListener('click', submitAnnotation);
  document.getElementById('btn-annot-cancel').addEventListener('click', resetMode);
  commentInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submitAnnotation();
  });
}

async function submitAnnotation() {
  const comment = commentInput.value.trim();
  if (!comment) { commentInput.focus(); return; }
  if (!state.pending) return;

  const fd = new FormData();
  fd.append('type',    state.pending.type);
  fd.append('page',    state.currentPage);
  fd.append('comment', comment);

  if (state.pending.type === 'text') {
    fd.append('selected_text', state.pending.selectedText);
    fd.append('text_start',    JSON.stringify(state.pending.textStart));
    fd.append('text_end',      JSON.stringify(state.pending.textEnd));
  } else {
    fd.append('rect_x', state.pending.x);
    fd.append('rect_y', state.pending.y);
    fd.append('rect_w', state.pending.w);
    fd.append('rect_h', state.pending.h);
  }

  const resp = await fetch(APP_CONFIG.createUrl, {
    method: 'POST',
    headers: { 'X-CSRFToken': APP_CONFIG.csrfToken },
    body: fd,
  });

  if (resp.ok) {
    resetMode();
    await fetchAndRenderAnnotations(state.currentPage);
  } else {
    const data = await resp.json().catch(() => ({}));
    alert(data.error || 'Failed to save annotation.');
  }
}

// ── Rect draw (Step 8) ────────────────────────────────────────────────────
function bindRectDraw() {
  let startX = 0, startY = 0, preview = null;

  drawSurface.addEventListener('mousedown', e => {
    if (state.mode !== 'rect-draw') return;
    const r = drawSurface.getBoundingClientRect();
    startX = e.clientX - r.left;
    startY = e.clientY - r.top;

    preview = document.createElement('div');
    preview.className = 'rect-preview';
    preview.style.left = startX + 'px';
    preview.style.top  = startY + 'px';
    drawSurface.appendChild(preview);
  });

  drawSurface.addEventListener('mousemove', e => {
    if (!preview) return;
    const r = drawSurface.getBoundingClientRect();
    const curX = e.clientX - r.left;
    const curY = e.clientY - r.top;
    const x = Math.min(startX, curX);
    const y = Math.min(startY, curY);
    const w = Math.abs(curX - startX);
    const h = Math.abs(curY - startY);
    Object.assign(preview.style, {
      left: x + 'px', top: y + 'px',
      width: w + 'px', height: h + 'px',
    });
  });

  drawSurface.addEventListener('mouseup', e => {
    if (!preview) return;
    const r = drawSurface.getBoundingClientRect();
    const curX = e.clientX - r.left;
    const curY = e.clientY - r.top;
    const px = Math.min(startX, curX);
    const py = Math.min(startY, curY);
    const pw = Math.abs(curX - startX);
    const ph = Math.abs(curY - startY);
    preview = null;

    if (pw < 5 || ph < 5) {
      drawSurface.innerHTML = '';
      return;
    }

    const W = drawSurface.offsetWidth;
    const H = drawSurface.offsetHeight;
    state.pending = {
      type: 'rect',
      x: px / W, y: py / H, w: pw / W, h: ph / H,
    };

    showAnnotationForm(
      'New Region Annotation',
      `<div class="annot-preview-rect" style="
        left:${(px/W*100).toFixed(1)}%; top:${(py/H*100).toFixed(1)}%;
        width:${(pw/W*100).toFixed(1)}%; height:${(ph/H*100).toFixed(1)}%
      "></div>`
    );
  });
}

// ── Text select (Step 9) ──────────────────────────────────────────────────
function bindTextSelect() {
  // Listen on document so the event fires even if the pointer lands on canvas
  document.addEventListener('mouseup', () => {
    if (state.mode !== 'text-select') return;

    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const selectedText = sel.toString().trim();
    if (!selectedText) return;

    const range  = sel.getRangeAt(0);
    const spans  = Array.from(textLayerDiv.querySelectorAll('span'));

    // Locate anchor/focus spans
    let startNode = range.startContainer;
    if (startNode.nodeType === Node.TEXT_NODE) startNode = startNode.parentElement;
    let endNode = range.endContainer;
    if (endNode.nodeType === Node.TEXT_NODE) endNode = endNode.parentElement;

    const textStart = { spanIndex: spans.indexOf(startNode), offset: range.startOffset };
    const textEnd   = { spanIndex: spans.indexOf(endNode),   offset: range.endOffset   };

    state.pending = { type: 'text', selectedText, textStart, textEnd };

    const escaped = selectedText.length > 120
      ? escapeHtml(selectedText.slice(0, 120)) + '…'
      : escapeHtml(selectedText);

    showAnnotationForm(
      'New Text Annotation',
      `<blockquote class="annot-selected-text">${escaped}</blockquote>`
    );
  });
}

function escapeHtml(s) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// ── Fetch & render annotations ────────────────────────────────────────────
async function fetchAndRenderAnnotations(page) {
  const url  = `${APP_CONFIG.annotationsUrl}?page=${page}`;
  const resp = await fetch(url, { headers: { 'X-CSRFToken': APP_CONFIG.csrfToken } });
  if (!resp.ok) return;
  const { annotations } = await resp.json();

  renderOverlay(annotations);
  renderSidebar(annotations);
}

function renderOverlay(annotations) {
  annotOverlay.innerHTML = '';
  const W = annotOverlay.offsetWidth;
  const H = annotOverlay.offsetHeight;

  for (const a of annotations) {
    if (a.type === 'rect') {
      const div = document.createElement('div');
      div.className = 'annot-rect';
      div.style.left   = (a.rect_x * W) + 'px';
      div.style.top    = (a.rect_y * H) + 'px';
      div.style.width  = (a.rect_w * W) + 'px';
      div.style.height = (a.rect_h * H) + 'px';
      div.title = `${a.author}: ${a.comment}`;
      div.dataset.id = a.id;
      div.addEventListener('click', () => scrollSidebarTo(a.id));
      annotOverlay.appendChild(div);
    } else if (a.type === 'text' && a.text_start && a.text_end) {
      renderTextHighlight(a);
    }
  }
}

function renderTextHighlight(annotation) {
  const spans = Array.from(textLayerDiv.querySelectorAll('span'));
  const startSpan = spans[annotation.text_start?.spanIndex];
  const endSpan   = spans[annotation.text_end?.spanIndex];
  if (!startSpan || !endSpan) return;

  try {
    const range = document.createRange();
    const startOffset = Math.min(annotation.text_start.offset, (startSpan.firstChild?.length ?? 0));
    const endOffset   = Math.min(annotation.text_end.offset,   (endSpan.firstChild?.length   ?? 0));
    range.setStart(startSpan.firstChild || startSpan, startOffset);
    range.setEnd(endSpan.firstChild   || endSpan,   endOffset);

    const overlayRect = annotOverlay.getBoundingClientRect();
    for (const rect of range.getClientRects()) {
      if (rect.width < 1) continue;
      const div = document.createElement('div');
      div.className  = 'annot-highlight';
      div.style.left   = (rect.left - overlayRect.left) + 'px';
      div.style.top    = (rect.top  - overlayRect.top)  + 'px';
      div.style.width  = rect.width  + 'px';
      div.style.height = rect.height + 'px';
      div.title      = `${annotation.author}: ${annotation.comment}`;
      div.dataset.id = annotation.id;
      div.addEventListener('click', () => scrollSidebarTo(annotation.id));
      annotOverlay.appendChild(div);
    }
  } catch (_) {
    // span structure changed (e.g. after zoom) — highlight not rendered, sidebar still shows it
  }
}

// ── Sidebar ───────────────────────────────────────────────────────────────
function renderSidebar(annotations) {
  if (!annotations.length) {
    annotList.innerHTML = '<p class="annot-empty">No annotations on this page.</p>';
    return;
  }

  annotList.innerHTML = annotations.map(a => {
    const typeLabel = a.type === 'rect' ? '&#9633; Region' : '&#128712; Text';
    const preview   = a.type === 'text' && a.selected_text
      ? `<blockquote class="annot-selected-text">${escapeHtml(a.selected_text.slice(0, 80))}${a.selected_text.length > 80 ? '…' : ''}</blockquote>`
      : '';
    const canDelete = APP_CONFIG.isOwner || a.author === APP_CONFIG.currentUser;
    const deleteBtn = canDelete
      ? `<button class="btn btn-sm btn-danger annot-delete-btn" data-id="${a.id}">Delete</button>`
      : '';
    return `
      <div class="annot-card" id="annot-card-${a.id}" data-id="${a.id}">
        <div class="annot-card-header">
          <span class="annot-type-badge">${typeLabel}</span>
          <span class="annot-author">${escapeHtml(a.author)}</span>
          ${deleteBtn}
        </div>
        ${preview}
        <p class="annot-comment-text">${escapeHtml(a.comment)}</p>
        <small class="annot-date">${new Date(a.created_at).toLocaleString()}</small>
      </div>`;
  }).join('');

  annotList.querySelectorAll('.annot-delete-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this annotation?')) return;
      const id = btn.dataset.id;
      const resp = await fetch(
        `${APP_CONFIG.deleteBaseUrl}${id}/delete/`,
        { method: 'POST', headers: { 'X-CSRFToken': APP_CONFIG.csrfToken } }
      );
      if (resp.ok) await fetchAndRenderAnnotations(state.currentPage);
    });
  });
}

function scrollSidebarTo(id) {
  const card = document.getElementById(`annot-card-${id}`);
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    card.classList.add('annot-card-highlight');
    setTimeout(() => card.classList.remove('annot-card-highlight'), 1200);
  }
}

// ── Start ─────────────────────────────────────────────────────────────────
init();
