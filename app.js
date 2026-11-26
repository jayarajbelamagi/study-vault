const PDFJS_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.8.69/pdf.min.mjs';
const PDFJS_WORKER_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.8.69/pdf.worker.min.mjs';

const STORAGE_KEYS = {
  theme: 'studyVault:theme',
  progress: 'studyVault:progress',
  completed: 'studyVault:completed',
  lastId: 'studyVault:lastId',
  mode: 'studyVault:mode'
};

const subjects = window.STUDY_SUBJECTS || [];

const els = {
  sidebar: document.getElementById('sidebar'),
  sidebarBackdrop: document.getElementById('sidebarBackdrop'),
  menuToggle: document.getElementById('menuToggle'),
  homeBtn: document.getElementById('homeBtn'),
  backToLibraryBtn: document.getElementById('backToLibraryBtn'),
  themeToggle: document.getElementById('themeToggle'),
  themeIcon: document.getElementById('themeIcon'),
  searchInput: document.getElementById('searchInput'),
  categoryFilters: document.getElementById('categoryFilters'),
  subjectList: document.getElementById('subjectList'),
  completedCountLabel: document.getElementById('completedCountLabel'),
  overallProgressBar: document.getElementById('overallProgressBar'),
  libraryTopTitle: document.getElementById('libraryTopTitle'),
  activeDocInfo: document.getElementById('activeDocInfo'),
  activeDocIcon: document.getElementById('activeDocIcon'),
  activeDocTitle: document.getElementById('activeDocTitle'),
  activeDocSubtitle: document.getElementById('activeDocSubtitle'),
  readerControls: document.getElementById('readerControls'),
  prevPageBtn: document.getElementById('prevPageBtn'),
  nextPageBtn: document.getElementById('nextPageBtn'),
  pageInput: document.getElementById('pageInput'),
  pageTotalLabel: document.getElementById('pageTotalLabel'),
  zoomOutBtn: document.getElementById('zoomOutBtn'),
  zoomResetBtn: document.getElementById('zoomResetBtn'),
  zoomInBtn: document.getElementById('zoomInBtn'),
  viewerModeBtn: document.getElementById('viewerModeBtn'),
  markDoneBtn: document.getElementById('markDoneBtn'),
  openTabLink: document.getElementById('openTabLink'),
  readingProgressTrack: document.getElementById('readingProgressTrack'),
  readingProgressBar: document.getElementById('readingProgressBar'),
  libraryView: document.getElementById('libraryView'),
  libraryGrid: document.getElementById('libraryGrid'),
  emptyState: document.getElementById('emptyState'),
  resumeBtn: document.getElementById('resumeBtn'),
  libraryStats: document.getElementById('libraryStats'),
  readerView: document.getElementById('readerView'),
  pdfStatusBanner: document.getElementById('pdfStatusBanner'),
  pdfCanvasScroll: document.getElementById('pdfCanvasScroll'),
  pdfPagesContainer: document.getElementById('pdfPagesContainer'),
  nativePdfFrame: document.getElementById('nativePdfFrame')
};

const state = {
  search: '',
  category: 'All',
  activeSubject: null,
  viewerMode: localStorage.getItem(STORAGE_KEYS.mode) || 'pdfjs',
  progress: readJSON(STORAGE_KEYS.progress, {}),
  completed: readJSON(STORAGE_KEYS.completed, {}),
  pdfDoc: null,
  numPages: 0,
  currentPage: 1,
  zoomMultiplier: 1.0,
  observer: null,
  renderedPages: new Map(),
  renderQueue: new Set(),
  pdfjsLib: null,
  loadToken: 0
};

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota errors
  }
}

function initTheme() {
  const saved = localStorage.getItem(STORAGE_KEYS.theme) || 'dark';
  applyTheme(saved);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  els.themeIcon.textContent = theme === 'dark' ? '☀️' : '🌙';
  localStorage.setItem(STORAGE_KEYS.theme, theme);
}

function getCategories() {
  const cats = new Set(['All']);
  subjects.forEach((s) => cats.add(s.category));
  return Array.from(cats);
}

function getFilteredSubjects() {
  const q = state.search.trim().toLowerCase();
  return subjects.filter((s) => {
    const catOk = state.category === 'All' || s.category === state.category;
    if (!catOk) return false;
    if (!q) return true;
    return (
      s.title.toLowerCase().includes(q) ||
      s.subtitle.toLowerCase().includes(q) ||
      s.category.toLowerCase().includes(q) ||
      (s.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  });
}

function renderCategories() {
  const cats = getCategories();
  els.categoryFilters.innerHTML = '';
  cats.forEach((cat) => {
    const btn = document.createElement('button');
    btn.className = `pill-btn${state.category === cat ? ' active' : ''}`;
    btn.textContent = cat;
    btn.addEventListener('click', () => {
      state.category = cat;
      renderCategories();
      renderSidebarList();
      renderLibraryGrid();
    });
    els.categoryFilters.appendChild(btn);
  });
}

function renderSidebarList() {
  const list = getFilteredSubjects();
  els.subjectList.innerHTML = '';
  list.forEach((subj) => {
    const isActive = state.activeSubject && state.activeSubject.id === subj.id;
    const isDone = Boolean(state.completed[subj.id]);
    const savedPage = state.progress[subj.id];

    const btn = document.createElement('button');
    btn.className = `subject-item${isActive ? ' active' : ''}`;
    btn.innerHTML = `
      <span class="subject-item-icon" style="background:${subj.color}22;color:${subj.color}">${subj.icon}</span>
      <span class="subject-item-body">
        <div class="subject-item-title">${escapeHtml(subj.title)}</div>
        <div class="subject-item-meta">
          <span>${savedPage ? `p.${savedPage}/${subj.pages}` : `${subj.pages}p`}</span>
          <span>•</span>
          <span>${subj.sizeLabel}</span>
          ${isDone ? '<span class="done-dot">✓</span>' : ''}
        </div>
      </span>
    `;
    btn.addEventListener('click', () => {
      openSubject(subj.id);
      closeMobileSidebar();
    });
    els.subjectList.appendChild(btn);
  });
}

function renderOverallProgress() {
  const total = subjects.length;
  const doneCount = subjects.filter((s) => state.completed[s.id]).length;
  els.completedCountLabel.textContent = `${doneCount} / ${total}`;
  const pct = total ? Math.round((doneCount / total) * 100) : 0;
  els.overallProgressBar.style.width = `${pct}%`;
}

function renderLibraryGrid() {
  const list = getFilteredSubjects();
  const totalPages = subjects.reduce((acc, s) => acc + s.pages, 0);
  els.libraryStats.textContent = `${subjects.length} subjects • ${totalPages} pages total`;

  const lastId = localStorage.getItem(STORAGE_KEYS.lastId);
  const lastSubj = subjects.find((s) => s.id === lastId);
  if (lastSubj) {
    const p = state.progress[lastSubj.id] || 1;
    els.resumeBtn.textContent = `Continue ${lastSubj.title} (p. ${p})`;
    els.resumeBtn.classList.remove('hidden');
    els.resumeBtn.onclick = () => openSubject(lastSubj.id);
  } else {
    els.resumeBtn.classList.add('hidden');
  }

  els.libraryGrid.innerHTML = '';
  els.emptyState.classList.toggle('hidden', list.length > 0);

  list.forEach((subj) => {
    const isDone = Boolean(state.completed[subj.id]);
    const savedPage = state.progress[subj.id];
    const card = document.createElement('button');
    card.className = 'subject-card';
    card.innerHTML = `
      <div>
        <div class="card-top">
          <span class="card-icon" style="background:${subj.color}22;color:${subj.color}">${subj.icon}</span>
          <span class="card-category">${escapeHtml(subj.category)}</span>
        </div>
        <h3 class="card-title">${escapeHtml(subj.title)}</h3>
        <p class="card-subtitle">${escapeHtml(subj.subtitle)}</p>
        <div class="card-tags">
          ${(subj.tags || []).map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
        </div>
      </div>
      <div class="card-footer">
        <span>${savedPage ? `Page ${savedPage} of ${subj.pages}` : `${subj.pages} pages`} • ${subj.sizeLabel}</span>
        <span class="card-action">${isDone ? '✓ Studied' : 'Read →'}</span>
      </div>
    `;
    card.addEventListener('click', () => openSubject(subj.id));
    els.libraryGrid.appendChild(card);
  });
}

function showLibraryHome() {
  state.activeSubject = null;
  state.loadToken++;
  cleanupPdfViewer();

  history.replaceState(null, '', '#');
  els.libraryView.classList.remove('hidden');
  els.readerView.classList.add('hidden');
  els.libraryTopTitle.classList.remove('hidden');
  els.activeDocInfo.classList.add('hidden');
  els.backToLibraryBtn.classList.add('hidden');
  els.readerControls.classList.add('hidden');
  els.readingProgressTrack.classList.add('hidden');

  renderSidebarList();
  renderLibraryGrid();
}

async function openSubject(subjectId) {
  const subj = subjects.find((s) => s.id === subjectId);
  if (!subj) return;

  state.activeSubject = subj;
  localStorage.setItem(STORAGE_KEYS.lastId, subj.id);
  if (window.location.hash !== `#subject=${subj.id}`) {
    history.replaceState(null, '', `#subject=${subj.id}`);
  }

  els.libraryView.classList.add('hidden');
  els.readerView.classList.remove('hidden');
  els.libraryTopTitle.classList.add('hidden');
  els.activeDocInfo.classList.remove('hidden');
  els.backToLibraryBtn.classList.remove('hidden');
  els.readerControls.classList.remove('hidden');
  els.readingProgressTrack.classList.remove('hidden');

  els.activeDocIcon.textContent = subj.icon;
  els.activeDocIcon.style.background = `${subj.color}22`;
  els.activeDocIcon.style.color = subj.color;
  els.activeDocTitle.textContent = subj.title;
  els.activeDocSubtitle.textContent = subj.subtitle;
  els.openTabLink.href = subj.file;

  updateMarkDoneButton();
  renderSidebarList();

  await loadActiveSubjectPdf();
}

function updateMarkDoneButton() {
  if (!state.activeSubject) return;
  const done = Boolean(state.completed[state.activeSubject.id]);
  els.markDoneBtn.textContent = done ? '✓ Studied' : '✓ Mark Done';
  els.markDoneBtn.classList.toggle('is-done', done);
}

function updateModeButton() {
  els.viewerModeBtn.textContent = state.viewerMode === 'native' ? 'Reader View' : 'Native PDF';
}

function cleanupPdfViewer() {
  if (state.observer) {
    state.observer.disconnect();
    state.observer = null;
  }
  state.renderedPages.clear();
  state.renderQueue.clear();
  if (state.pdfDoc) {
    try {
      state.pdfDoc.destroy();
    } catch {
      // ignore
    }
    state.pdfDoc = null;
  }
  els.pdfPagesContainer.innerHTML = '';
  els.nativePdfFrame.src = 'about:blank';
  els.pdfStatusBanner.classList.add('hidden');
}

async function ensurePdfJs() {
  if (state.pdfjsLib) return state.pdfjsLib;
  const mod = await import(PDFJS_CDN);
  mod.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_CDN;
  state.pdfjsLib = mod;
  return mod;
}

async function loadActiveSubjectPdf() {
  const subj = state.activeSubject;
  if (!subj) return;

  const token = ++state.loadToken;
  cleanupPdfViewer();
  updateModeButton();

  const savedPage = Math.max(1, Math.min(state.progress[subj.id] || 1, subj.pages));
  state.currentPage = savedPage;
  state.numPages = subj.pages;
  updatePageIndicators();

  if (state.viewerMode === 'native') {
    showNativeViewer(subj, savedPage);
    return;
  }

  els.pdfCanvasScroll.classList.remove('hidden');
  els.nativePdfFrame.classList.add('hidden');
  els.pdfStatusBanner.textContent = `Loading ${subj.title} (${subj.sizeLabel})…`;
  els.pdfStatusBanner.classList.remove('hidden');

  try {
    const pdfjs = await ensurePdfJs();
    if (token !== state.loadToken) return;

    const loadingTask = pdfjs.getDocument(subj.file);
    const pdf = await loadingTask.promise;
    if (token !== state.loadToken) {
      pdf.destroy();
      return;
    }

    state.pdfDoc = pdf;
    state.numPages = pdf.numPages;
    state.currentPage = Math.max(1, Math.min(savedPage, pdf.numPages));
    els.pdfStatusBanner.classList.add('hidden');
    updatePageIndicators();

    await buildPageSlots(token);
    if (token !== state.loadToken) return;

    if (state.currentPage > 1) {
      scrollToPage(state.currentPage, 'auto');
    }
  } catch (err) {
    if (token !== state.loadToken) return;
    console.warn('PDF.js load failed, falling back to native viewer:', err);
    els.pdfStatusBanner.textContent = 'Using browser built-in PDF viewer.';
    els.pdfStatusBanner.classList.remove('hidden');
    showNativeViewer(subj, savedPage);
  }
}

function showNativeViewer(subj, page) {
  els.pdfCanvasScroll.classList.add('hidden');
  els.nativePdfFrame.classList.remove('hidden');
  els.nativePdfFrame.src = `${subj.file}#page=${page}`;
}

async function buildPageSlots(token) {
  const pdf = state.pdfDoc;
  if (!pdf) return;

  const firstPage = await pdf.getPage(1);
  if (token !== state.loadToken) return;

  const baseViewport = firstPage.getViewport({ scale: 1 });
  const containerWidth = Math.max(300, els.pdfCanvasScroll.clientWidth - 40);
  const targetWidth = Math.min(920, containerWidth) * state.zoomMultiplier;
  const displayScale = targetWidth / baseViewport.width;
  const estWidth = Math.round(baseViewport.width * displayScale);
  const estHeight = Math.round(baseViewport.height * displayScale);

  els.pdfPagesContainer.innerHTML = '';
  const fragment = document.createDocumentFragment();

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const slot = document.createElement('div');
    slot.className = 'pdf-page-slot';
    slot.dataset.page = String(pageNum);
    slot.style.width = `${estWidth}px`;
    slot.style.height = `${estHeight}px`;
    slot.innerHTML = `<span class="pdf-page-placeholder">Page ${pageNum}</span><span class="pdf-page-badge">${pageNum} / ${pdf.numPages}</span>`;
    fragment.appendChild(slot);
  }

  els.pdfPagesContainer.appendChild(fragment);
  setupPageObserver(token, displayScale);
}

function setupPageObserver(token, displayScale) {
  if (state.observer) state.observer.disconnect();

  state.observer = new IntersectionObserver(
    (entries) => {
      if (token !== state.loadToken) return;

      let bestPage = null;
      let bestRatio = 0;

      entries.forEach((entry) => {
        const pageNum = Number(entry.target.dataset.page);
        if (entry.isIntersecting) {
          scheduleRenderAround(pageNum, token, displayScale);
          if (entry.intersectionRatio > bestRatio) {
            bestRatio = entry.intersectionRatio;
            bestPage = pageNum;
          }
        }
      });

      if (bestPage !== null && bestPage !== state.currentPage) {
        setCurrentPage(bestPage);
      }
    },
    {
      root: els.pdfCanvasScroll,
      rootMargin: '400px 0px',
      threshold: [0.1, 0.5, 0.85]
    }
  );

  els.pdfPagesContainer.querySelectorAll('.pdf-page-slot').forEach((slot) => {
    state.observer.observe(slot);
  });

  scheduleRenderAround(state.currentPage, token, displayScale);
}

function scheduleRenderAround(centerPage, token, displayScale) {
  const start = Math.max(1, centerPage - 1);
  const end = Math.min(state.numPages, centerPage + 2);
  for (let p = start; p <= end; p++) {
    renderPdfPage(p, token, displayScale);
  }
}

async function renderPdfPage(pageNum, token, displayScale) {
  if (token !== state.loadToken || !state.pdfDoc) return;
  if (state.renderedPages.has(pageNum) || state.renderQueue.has(pageNum)) return;

  const slot = els.pdfPagesContainer.querySelector(`.pdf-page-slot[data-page="${pageNum}"]`);
  if (!slot) return;

  state.renderQueue.add(pageNum);
  try {
    const page = await state.pdfDoc.getPage(pageNum);
    if (token !== state.loadToken) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const viewport = page.getViewport({ scale: displayScale });
    const renderViewport = page.getViewport({ scale: displayScale * dpr });

    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(renderViewport.width);
    canvas.height = Math.floor(renderViewport.height);
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;

    slot.style.width = `${Math.floor(viewport.width)}px`;
    slot.style.height = `${Math.floor(viewport.height)}px`;

    const ctx = canvas.getContext('2d', { alpha: false });
    await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;
    if (token !== state.loadToken) return;

    slot.innerHTML = '';
    slot.appendChild(canvas);

    const badge = document.createElement('span');
    badge.className = 'pdf-page-badge';
    badge.textContent = `${pageNum} / ${state.numPages}`;
    slot.appendChild(badge);

    state.renderedPages.set(pageNum, true);
  } catch (err) {
    console.warn(`Failed rendering page ${pageNum}:`, err);
  } finally {
    state.renderQueue.delete(pageNum);
  }
}

function setCurrentPage(pageNum) {
  state.currentPage = pageNum;
  if (state.activeSubject) {
    state.progress[state.activeSubject.id] = pageNum;
    writeJSON(STORAGE_KEYS.progress, state.progress);
  }
  updatePageIndicators();
}

function updatePageIndicators() {
  const total = state.numPages || 1;
  els.pageInput.value = String(state.currentPage);
  els.pageInput.max = String(total);
  els.pageTotalLabel.textContent = `/ ${total}`;
  els.prevPageBtn.disabled = state.currentPage <= 1;
  els.nextPageBtn.disabled = state.currentPage >= total;
  const pct = Math.round((state.currentPage / total) * 100);
  els.readingProgressBar.style.width = `${pct}%`;
}

function scrollToPage(pageNum, behavior = 'smooth') {
  const target = Math.max(1, Math.min(pageNum, state.numPages || 1));
  setCurrentPage(target);

  if (state.viewerMode === 'native' && state.activeSubject) {
    els.nativePdfFrame.src = `${state.activeSubject.file}#page=${target}`;
    return;
  }

  const slot = els.pdfPagesContainer.querySelector(`.pdf-page-slot[data-page="${target}"]`);
  if (slot) {
    slot.scrollIntoView({ behavior, block: 'start' });
  }
}

async function rerenderAtCurrentZoom() {
  if (!state.pdfDoc || state.viewerMode !== 'pdfjs') return;
  const keepPage = state.currentPage;
  const token = ++state.loadToken;
  state.renderedPages.clear();
  state.renderQueue.clear();
  await buildPageSlots(token);
  if (token === state.loadToken) {
    scrollToPage(keepPage, 'auto');
  }
}

function openMobileSidebar() {
  els.sidebar.classList.add('open');
  els.sidebarBackdrop.classList.add('open');
}

function closeMobileSidebar() {
  els.sidebar.classList.remove('open');
  els.sidebarBackdrop.classList.remove('open');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function bindEvents() {
  els.themeToggle.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  });

  els.menuToggle.addEventListener('click', () => {
    if (window.innerWidth <= 960) {
      els.sidebar.classList.contains('open') ? closeMobileSidebar() : openMobileSidebar();
    } else {
      els.sidebar.classList.toggle('collapsed');
    }
  });

  els.sidebarBackdrop.addEventListener('click', closeMobileSidebar);
  els.homeBtn.addEventListener('click', showLibraryHome);
  els.backToLibraryBtn.addEventListener('click', showLibraryHome);

  els.searchInput.addEventListener('input', (e) => {
    state.search = e.target.value;
    renderSidebarList();
    renderLibraryGrid();
  });

  els.prevPageBtn.addEventListener('click', () => scrollToPage(state.currentPage - 1));
  els.nextPageBtn.addEventListener('click', () => scrollToPage(state.currentPage + 1));

  els.pageInput.addEventListener('change', () => {
    const val = parseInt(els.pageInput.value, 10);
    if (!Number.isNaN(val)) scrollToPage(val);
  });

  els.zoomInBtn.addEventListener('click', () => {
    state.zoomMultiplier = Math.min(2.0, +(state.zoomMultiplier + 0.15).toFixed(2));
    rerenderAtCurrentZoom();
  });

  els.zoomOutBtn.addEventListener('click', () => {
    state.zoomMultiplier = Math.max(0.6, +(state.zoomMultiplier - 0.15).toFixed(2));
    rerenderAtCurrentZoom();
  });

  els.zoomResetBtn.addEventListener('click', () => {
    state.zoomMultiplier = 1.0;
    rerenderAtCurrentZoom();
  });

  els.viewerModeBtn.addEventListener('click', () => {
    state.viewerMode = state.viewerMode === 'pdfjs' ? 'native' : 'pdfjs';
    localStorage.setItem(STORAGE_KEYS.mode, state.viewerMode);
    loadActiveSubjectPdf();
  });

  els.markDoneBtn.addEventListener('click', () => {
    if (!state.activeSubject) return;
    const id = state.activeSubject.id;
    state.completed[id] = !state.completed[id];
    writeJSON(STORAGE_KEYS.completed, state.completed);
    updateMarkDoneButton();
    renderSidebarList();
    renderOverallProgress();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== els.searchInput && document.activeElement !== els.pageInput) {
      e.preventDefault();
      els.searchInput.focus();
      return;
    }
    if (e.key === 'Escape') {
      closeMobileSidebar();
      return;
    }
    if (!state.activeSubject || document.activeElement.tagName === 'INPUT') return;

    if (e.key === 'ArrowRight' || e.key === 'j') {
      scrollToPage(state.currentPage + 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'k') {
      scrollToPage(state.currentPage - 1);
    } else if (e.key === '=' || e.key === '+') {
      els.zoomInBtn.click();
    } else if (e.key === '-') {
      els.zoomOutBtn.click();
    }
  });
}

function initFromHash() {
  const match = window.location.hash.match(/subject=([a-z0-9-]+)/i);
  if (match && subjects.some((s) => s.id === match[1])) {
    openSubject(match[1]);
  } else {
    showLibraryHome();
  }
}

initTheme();
renderCategories();
renderSidebarList();
renderOverallProgress();
bindEvents();
initFromHash();
