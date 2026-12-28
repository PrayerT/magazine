/* ==========================================================================
   NASA Spinoff 2026 — Pure Vanilla HTML5 Flipbook Controller
   Powered by StPageFlip (MIT) + pre-sliced WebP pages & JSON search index
   ========================================================================== */

(() => {
  "use strict";

  const ZOOM_LEVELS = [1, 1.35, 1.75, 2.25];
  const AUTO_FLIP_MS = 4500;
  const PRELOAD_BEHIND = 3;
  const PRELOAD_AHEAD = 6;

  const state = {
    manifest: null,
    pageFlip: null,
    currentIndex: 0, // 0-based
    totalPages: 0,
    orientation: "landscape", // 'landscape' | 'portrait'
    forceSingle: false,
    zoomIndex: 0,
    panX: 0,
    panY: 0,
    isDraggingPan: false,
    dragStartX: 0,
    dragStartY: 0,
    soundEnabled: true,
    autoFlipTimer: null,
    thumbsBuilt: false,
    audioCtx: null,
    toastTimer: null,
    resizeTimer: null,
    singleSidePx: 500,
  };

  // DOM References
  const el = {
    shell: document.getElementById("readerShell"),
    magTitle: document.getElementById("magTitle"),
    magSubtitle: document.getElementById("magSubtitle"),
    stage: document.getElementById("stage"),
    loader: document.getElementById("stageLoader"),
    bookViewport: document.getElementById("bookViewport"),
    bookZoomLayer: document.getElementById("bookZoomLayer"),
    bookPositioner: document.getElementById("bookPositioner"),
    book: document.getElementById("book"),
    panOverlay: document.getElementById("panOverlay"),
    zoomBanner: document.getElementById("zoomBanner"),
    btnZoomResetBanner: document.getElementById("btnZoomResetBanner"),
    coverCta: document.getElementById("coverCta"),
    edgePrev: document.getElementById("edgePrev"),
    edgeNext: document.getElementById("edgeNext"),
    btnFirst: document.getElementById("btnFirst"),
    btnPrev: document.getElementById("btnPrev"),
    btnNext: document.getElementById("btnNext"),
    btnLast: document.getElementById("btnLast"),
    pageJumpForm: document.getElementById("pageJumpForm"),
    pageInput: document.getElementById("pageInput"),
    pageTotal: document.getElementById("pageTotal"),
    btnZoomOut: document.getElementById("btnZoomOut"),
    btnZoomLevel: document.getElementById("btnZoomLevel"),
    btnZoomIn: document.getElementById("btnZoomIn"),
    btnLayout: document.getElementById("btnLayout"),
    btnAutoFlip: document.getElementById("btnAutoFlip"),
    btnSound: document.getElementById("btnSound"),
    btnShare: document.getElementById("btnShare"),
    btnFullscreen: document.getElementById("btnFullscreen"),
    progressRail: document.getElementById("progressRail"),
    progressFill: document.getElementById("progressFill"),
    btnToc: document.getElementById("btnToc"),
    btnSearch: document.getElementById("btnSearch"),
    btnThumbsTop: document.getElementById("btnThumbsTop"),
    btnDownloadPdf: document.getElementById("btnDownloadPdf"),
    drawerBackdrop: document.getElementById("drawerBackdrop"),
    sideDrawer: document.getElementById("sideDrawer"),
    btnCloseDrawer: document.getElementById("btnCloseDrawer"),
    tabToc: document.getElementById("tabToc"),
    tabSearch: document.getElementById("tabSearch"),
    panelToc: document.getElementById("panelToc"),
    panelSearch: document.getElementById("panelSearch"),
    tocList: document.getElementById("tocList"),
    searchInput: document.getElementById("searchInput"),
    btnClearSearch: document.getElementById("btnClearSearch"),
    searchStatus: document.getElementById("searchStatus"),
    searchResults: document.getElementById("searchResults"),
    thumbModal: document.getElementById("thumbModal"),
    btnCloseThumbs: document.getElementById("btnCloseThumbs"),
    thumbGrid: document.getElementById("thumbGrid"),
    thumbSummary: document.getElementById("thumbSummary"),
    toast: document.getElementById("toast"),
  };

  /* ------------------------------------------------------------------------
     Audio: Synthesized Soft Paper Flip Sound (Zero external assets)
     ------------------------------------------------------------------------ */
  function playFlipSound() {
    if (!state.soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!state.audioCtx) state.audioCtx = new AudioCtx();
      if (state.audioCtx.state === "suspended") state.audioCtx.resume();

      const ctx = state.audioCtx;
      const now = ctx.currentTime;
      const duration = 0.22;
      const sampleCount = Math.floor(ctx.sampleRate * duration);
      const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const data = buffer.getChannelData(0);

      // Soft pink-ish paper rustle envelope
      let last = 0;
      for (let i = 0; i < sampleCount; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.08 * white) / 1.08;
        const t = i / sampleCount;
        const env = Math.sin(Math.PI * t) * (1 - 0.35 * t);
        data[i] = last * env * 2.2;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1150, now);
      filter.frequency.exponentialRampToValueAtTime(620, now + duration);
      filter.Q.value = 0.9;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start(now);
      source.stop(now + duration);
    } catch (_) {
      // Audio playback blocked or unavailable; fail silently
    }
  }

  /* ------------------------------------------------------------------------
     Toast Helper
     ------------------------------------------------------------------------ */
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, 2200);
  }

  /* ------------------------------------------------------------------------
     Layout Calculation & StPageFlip Lifecycle
     ------------------------------------------------------------------------ */
  function computeBookMetrics() {
    const rect = el.stage.getBoundingClientRect();
    const isNarrow = rect.width < 780;
    const singleMode = state.forceSingle || isNarrow;
    const horizPad = isNarrow ? 24 : 144;
    const vertPad = 24;

    const availW = Math.max(240, rect.width - horizPad);
    const availH = Math.max(240, rect.height - vertPad);

    let side;
    if (singleMode) {
      side = Math.floor(Math.min(availW, availH));
    } else {
      side = Math.floor(Math.min(availW / 2, availH));
    }
    side = Math.max(240, Math.min(820, side));
    return { side, singleMode };
  }

  function buildPageNodes() {
    const frag = document.createDocumentFragment();
    const pages = state.manifest.pages;

    pages.forEach((p, idx) => {
      const pageEl = document.createElement("div");
      const isFront = idx === 0;
      const isBack = idx === pages.length - 1;
      const isLeft = !isFront && !isBack && idx % 2 === 1;
      const isRight = !isFront && !isBack && idx % 2 === 0;

      pageEl.className = "mag-page";
      if (isFront || isBack) {
        pageEl.classList.add("mag-page--cover");
        pageEl.dataset.density = "hard";
      } else {
        pageEl.dataset.density = "soft";
        if (isLeft) pageEl.classList.add("mag-page--left");
        if (isRight) pageEl.classList.add("mag-page--right");
      }
      pageEl.dataset.pageIndex = String(idx);

      const inner = document.createElement("div");
      inner.className = "mag-page__inner";

      const img = document.createElement("img");
      img.className = "mag-page__img";
      img.dataset.src = p.img;
      img.alt = `NASA Spinoff 2026 — 第 ${p.page} 页 (${p.label})`;
      img.decoding = "async";
      img.addEventListener("load", () => img.classList.add("is-loaded"));

      const skel = document.createElement("div");
      skel.className = "mag-page__skeleton";
      skel.textContent = String(p.page);

      inner.appendChild(img);
      inner.appendChild(skel);

      // Preserve clickable PDF link hotspots
      if (p.links && p.links.length > 0) {
        const linksLayer = document.createElement("div");
        linksLayer.className = "mag-page__links";
        p.links.forEach((lnk) => {
          const a = document.createElement("a");
          a.className = "mag-hotspot";
          a.href = lnk.url;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.title = `打开链接：${lnk.url}`;
          a.style.left = `${lnk.x}%`;
          a.style.top = `${lnk.y}%`;
          a.style.width = `${lnk.w}%`;
          a.style.height = `${lnk.h}%`;
          // Prevent StPageFlip from hijacking hotspot clicks
          ["mousedown", "pointerdown", "touchstart", "click"].forEach((evt) => {
            a.addEventListener(evt, (e) => e.stopPropagation());
          });
          linksLayer.appendChild(a);
        });
        inner.appendChild(linksLayer);
      }

      pageEl.appendChild(inner);
      frag.appendChild(pageEl);
    });

    el.book.innerHTML = "";
    el.book.appendChild(frag);
  }

  function preloadAround(centerIdx) {
    const start = Math.max(0, centerIdx - PRELOAD_BEHIND);
    const end = Math.min(state.totalPages - 1, centerIdx + PRELOAD_AHEAD);
    const imgs = el.book.querySelectorAll(".mag-page__img");
    for (let i = start; i <= end; i++) {
      const img = imgs[i];
      if (img && img.dataset.src && !img.getAttribute("src")) {
        img.src = img.dataset.src;
      }
    }
  }

  function updateCoverCentering() {
    if (state.orientation !== "landscape") {
      el.bookPositioner.style.transform = "translateX(0px)";
      return;
    }
    const half = Math.round(state.singleSidePx / 2);
    if (state.currentIndex === 0) {
      // Front cover renders on the right half in StPageFlip landscape mode; shift left to center it
      el.bookPositioner.style.transform = `translateX(${-half}px)`;
    } else if (state.currentIndex >= state.totalPages - 1) {
      // Back cover renders on the left half; shift right to center it
      el.bookPositioner.style.transform = `translateX(${half}px)`;
    } else {
      el.bookPositioner.style.transform = "translateX(0px)";
    }
  }

  function initBook(startIndex = 0) {
    if (state.pageFlip) {
      try {
        state.pageFlip.destroy();
      } catch (_) {}
      state.pageFlip = null;
    }

    // StPageFlip.destroy() removes the target element from the DOM,
    // so recreate a clean #book container inside #bookPositioner every time.
    el.bookPositioner.innerHTML = "";
    const freshBook = document.createElement("div");
    freshBook.className = "book-frame";
    freshBook.id = "book";
    el.bookPositioner.appendChild(freshBook);
    el.book = freshBook;

    const { side, singleMode } = computeBookMetrics();
    state.singleSidePx = side;
    state.orientation = singleMode ? "portrait" : "landscape";

    // Rebuild fresh DOM nodes cleanly for StPageFlip
    buildPageNodes();

    const width = side;
    const height = side;
    el.book.style.width = `${singleMode ? width : width * 2}px`;
    el.book.style.height = `${height}px`;

    const pf = new St.PageFlip(el.book, {
      width,
      height,
      size: "fixed",
      showCover: true,
      usePortrait: singleMode,
      startPage: startIndex,
      drawShadow: true,
      maxShadowOpacity: 0.45,
      flippingTime: 620,
      useMouseEvents: true,
      swipeDistance: 28,
      clickEventForward: true,
      showPageCorners: true,
      mobileScrollSupport: true,
      autoSize: false,
    });

    pf.loadFromHTML(el.book.querySelectorAll(".mag-page"));

    pf.on("flip", (e) => {
      state.currentIndex = e.data;
      playFlipSound();
      preloadAround(state.currentIndex);
      syncUI();
      updateHash();
    });

    pf.on("changeOrientation", (e) => {
      state.orientation = e.data;
      updateCoverCentering();
      syncUI();
    });

    state.pageFlip = pf;
    state.currentIndex = startIndex;
    preloadAround(startIndex);
    syncUI();

    // Update layout toggle icon state
    el.btnLayout.classList.toggle("is-active", state.forceSingle);
    el.btnLayout.title = state.forceSingle ? "切换回双页对开模式" : "切换为单页阅读模式";
  }

  /* ------------------------------------------------------------------------
     UI Sync
     ------------------------------------------------------------------------ */
  function formatPageDisplay() {
    const idx = state.currentIndex;
    const total = state.totalPages;
    if (state.orientation === "portrait" || idx === 0 || idx === total - 1) {
      return `${idx + 1}`;
    }
    const left = idx % 2 === 1 ? idx + 1 : idx;
    const right = Math.min(total, left + 1);
    return left === right ? `${left}` : `${left}-${right}`;
  }

  function syncUI() {
    const idx = state.currentIndex;
    const total = state.totalPages;

    if (document.activeElement !== el.pageInput) {
      el.pageInput.value = formatPageDisplay();
    }
    el.pageTotal.textContent = String(total);

    const atStart = idx <= 0;
    const atEnd = idx >= total - 1;
    el.btnFirst.disabled = atStart;
    el.btnPrev.disabled = atStart;
    el.edgePrev.disabled = atStart;
    el.btnNext.disabled = atEnd;
    el.btnLast.disabled = atEnd;
    el.edgeNext.disabled = atEnd;

    // Cover CTA only visible on page 1 when zoom is 100%
    el.coverCta.hidden = !(atStart && state.zoomIndex === 0);

    // Progress bar
    const pct = total > 1 ? ((idx) / (total - 1)) * 100 : 100;
    el.progressFill.style.width = `${Math.max(1.2, pct)}%`;
    el.progressRail.setAttribute("aria-valuenow", String(idx + 1));

    updateCoverCentering();
    highlightActiveToc();
    highlightActiveThumb();
  }

  function updateHash() {
    const targetHash = `#p=${state.currentIndex + 1}`;
    if (window.location.hash !== targetHash) {
      history.replaceState(null, "", targetHash);
    }
  }

  function getInitialPageFromHash() {
    const match = window.location.hash.match(/p=(\d+)/i);
    if (!match) return 0;
    const num = parseInt(match[1], 10);
    if (Number.isNaN(num)) return 0;
    return Math.max(0, Math.min(state.totalPages - 1, num - 1));
  }

  /* ------------------------------------------------------------------------
     Navigation Actions
     ------------------------------------------------------------------------ */
  function goToPage(oneBasedPage, animate = false) {
    if (!state.pageFlip) return;
    const idx = Math.max(0, Math.min(state.totalPages - 1, oneBasedPage - 1));
    if (idx === state.currentIndex) return;
    resetZoom(false);
    if (animate && Math.abs(idx - state.currentIndex) <= 2) {
      preloadAround(idx);
      state.pageFlip.flip(idx);
    } else if (Math.abs(idx - state.currentIndex) > 2) {
      // Cleanly re-mount at target page on long jumps to avoid StPageFlip's
      // turnToPage() leaving stale hard-cover transforms over inner spreads.
      initBook(idx);
      updateHash();
    } else {
      preloadAround(idx);
      state.pageFlip.turnToPage(idx);
      state.currentIndex = state.pageFlip.getCurrentPageIndex();
      syncUI();
      updateHash();
    }
  }

  function nextPage() {
    if (!state.pageFlip || state.currentIndex >= state.totalPages - 1) {
      stopAutoFlip();
      return;
    }
    if (state.zoomIndex > 0) resetZoom(false);
    state.pageFlip.flipNext();
  }

  function prevPage() {
    if (!state.pageFlip || state.currentIndex <= 0) return;
    if (state.zoomIndex > 0) resetZoom(false);
    state.pageFlip.flipPrev();
  }

  /* ------------------------------------------------------------------------
     Zoom & Drag Pan
     ------------------------------------------------------------------------ */
  function applyZoomTransform() {
    const scale = ZOOM_LEVELS[state.zoomIndex];
    el.bookZoomLayer.style.transform = `translate3d(${state.panX}px, ${state.panY}px, 0) scale(${scale})`;
    el.btnZoomLevel.textContent = `${Math.round(scale * 100)}%`;
    el.btnZoomOut.disabled = state.zoomIndex === 0;
    el.btnZoomIn.disabled = state.zoomIndex === ZOOM_LEVELS.length - 1;

    const zoomed = scale > 1;
    el.panOverlay.hidden = !zoomed;
    el.zoomBanner.hidden = !zoomed;
    el.coverCta.hidden = zoomed || state.currentIndex !== 0;
  }

  function setZoomIndex(nextIdx) {
    const clamped = Math.max(0, Math.min(ZOOM_LEVELS.length - 1, nextIdx));
    state.zoomIndex = clamped;
    if (clamped === 0) {
      state.panX = 0;
      state.panY = 0;
    } else {
      clampPan();
    }
    applyZoomTransform();
  }

  function resetZoom(announce = false) {
    if (state.zoomIndex === 0 && state.panX === 0 && state.panY === 0) return;
    state.zoomIndex = 0;
    state.panX = 0;
    state.panY = 0;
    applyZoomTransform();
    if (announce) showToast("已还原至 100%");
  }

  function clampPan() {
    const scale = ZOOM_LEVELS[state.zoomIndex];
    const maxX = Math.max(120, state.singleSidePx * (scale - 0.75));
    const maxY = Math.max(120, state.singleSidePx * 0.65 * (scale - 0.8));
    state.panX = Math.max(-maxX, Math.min(maxX, state.panX));
    state.panY = Math.max(-maxY, Math.min(maxY, state.panY));
  }

  function setupPanEvents() {
    el.panOverlay.addEventListener("pointerdown", (e) => {
      if (state.zoomIndex === 0) return;
      state.isDraggingPan = true;
      state.dragStartX = e.clientX - state.panX;
      state.dragStartY = e.clientY - state.panY;
      el.panOverlay.classList.add("is-dragging");
      el.bookZoomLayer.classList.add("is-panning");
      el.panOverlay.setPointerCapture(e.pointerId);
    });

    el.panOverlay.addEventListener("pointermove", (e) => {
      if (!state.isDraggingPan) return;
      state.panX = e.clientX - state.dragStartX;
      state.panY = e.clientY - state.dragStartY;
      clampPan();
      applyZoomTransform();
    });

    const endPan = () => {
      if (!state.isDraggingPan) return;
      state.isDraggingPan = false;
      el.panOverlay.classList.remove("is-dragging");
      el.bookZoomLayer.classList.remove("is-panning");
    };

    el.panOverlay.addEventListener("pointerup", endPan);
    el.panOverlay.addEventListener("pointercancel", endPan);

    // Double click to reset zoom from overlay
    el.panOverlay.addEventListener("dblclick", () => resetZoom(false));

    // Ctrl+Wheel zoom on stage
    el.bookViewport.addEventListener(
      "wheel",
      (e) => {
        if (!e.ctrlKey && state.zoomIndex === 0) return;
        e.preventDefault();
        if (e.deltaY < 0) setZoomIndex(state.zoomIndex + 1);
        else setZoomIndex(state.zoomIndex - 1);
      },
      { passive: false }
    );
  }

  /* ------------------------------------------------------------------------
     Auto-Flip
     ------------------------------------------------------------------------ */
  function startAutoFlip() {
    stopAutoFlip();
    el.btnAutoFlip.classList.add("is-active");
    el.btnAutoFlip.setAttribute("aria-pressed", "true");
    el.btnAutoFlip.title = "停止自动翻页";
    el.btnAutoFlip.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="6" width="3.5" height="12" fill="currentColor" stroke="none"/><rect x="13.5" y="6" width="3.5" height="12" fill="currentColor" stroke="none"/></svg>';
    showToast("已开启自动翻页");
    state.autoFlipTimer = setInterval(() => {
      if (state.currentIndex >= state.totalPages - 1) {
        stopAutoFlip();
        showToast("已翻阅至最后一页");
      } else {
        nextPage();
      }
    }, AUTO_FLIP_MS);
  }

  function stopAutoFlip() {
    if (!state.autoFlipTimer) return;
    clearInterval(state.autoFlipTimer);
    state.autoFlipTimer = null;
    el.btnAutoFlip.classList.remove("is-active");
    el.btnAutoFlip.setAttribute("aria-pressed", "false");
    el.btnAutoFlip.title = "自动翻页";
    el.btnAutoFlip.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="8,6 19,12 8,18" fill="currentColor" stroke="none"/></svg>';
  }

  /* ------------------------------------------------------------------------
     Drawer: TOC & Full-Text Search
     ------------------------------------------------------------------------ */
  function openDrawer(tab = "toc") {
    el.drawerBackdrop.hidden = false;
    el.sideDrawer.classList.add("is-open");
    el.sideDrawer.setAttribute("aria-hidden", "false");
    el.btnToc.setAttribute("aria-expanded", String(tab === "toc"));
    el.btnSearch.setAttribute("aria-expanded", String(tab === "search"));
    switchDrawerTab(tab);
    if (tab === "search") {
      setTimeout(() => el.searchInput.focus(), 160);
    }
  }

  function closeDrawer() {
    el.sideDrawer.classList.remove("is-open");
    el.sideDrawer.setAttribute("aria-hidden", "true");
    el.drawerBackdrop.hidden = true;
    el.btnToc.setAttribute("aria-expanded", "false");
    el.btnSearch.setAttribute("aria-expanded", "false");
  }

  function switchDrawerTab(tab) {
    const isToc = tab === "toc";
    el.tabToc.classList.toggle("is-active", isToc);
    el.tabToc.setAttribute("aria-selected", String(isToc));
    el.tabSearch.classList.toggle("is-active", !isToc);
    el.tabSearch.setAttribute("aria-selected", String(!isToc));
    el.panelToc.hidden = !isToc;
    el.panelSearch.hidden = isToc;
  }

  function buildToc() {
    const frag = document.createDocumentFragment();
    let currentSection = "";

    state.manifest.toc.forEach((entry) => {
      if (entry.section && entry.section !== currentSection) {
        currentSection = entry.section;
        const heading = document.createElement("div");
        heading.className = "toc-section-head";
        heading.textContent = currentSection;
        frag.appendChild(heading);
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "toc-item";
      btn.dataset.bookPage = String(entry.bookPage);

      const title = document.createElement("span");
      title.textContent = entry.title;

      const pg = document.createElement("span");
      pg.className = "toc-item__page";
      pg.textContent = entry.printedPage === "Cover" || entry.printedPage === "Back"
        ? entry.printedPage
        : `p.${entry.printedPage}`;

      btn.appendChild(title);
      btn.appendChild(pg);
      btn.addEventListener("click", () => {
        goToPage(entry.bookPage);
        closeDrawer();
      });

      frag.appendChild(btn);
    });

    el.tocList.innerHTML = "";
    el.tocList.appendChild(frag);
  }

  function highlightActiveToc() {
    const items = el.tocList.querySelectorAll(".toc-item");
    if (!items.length) return;
    const curBookPage = state.currentIndex + 1;
    let activeEl = items[0];
    items.forEach((item) => {
      const p = parseInt(item.dataset.bookPage, 10);
      if (p <= curBookPage) activeEl = item;
      item.classList.remove("is-active");
    });
    if (activeEl) activeEl.classList.add("is-active");
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function runSearch(rawQuery) {
    const q = rawQuery.trim();
    el.btnClearSearch.hidden = q.length === 0;
    el.searchResults.innerHTML = "";

    if (q.length < 2) {
      el.searchStatus.textContent = "请输入至少 2 个字符进行全文检索";
      return;
    }

    const qLower = q.toLowerCase();
    const hits = [];
    for (const p of state.manifest.pages) {
      if (!p.text) continue;
      const idx = p.text.toLowerCase().indexOf(qLower);
      if (idx !== -1) {
        const start = Math.max(0, idx - 46);
        const end = Math.min(p.text.length, idx + q.length + 74);
        const rawSnippet =
          (start > 0 ? "…" : "") + p.text.slice(start, end) + (end < p.text.length ? "…" : "");
        hits.push({ page: p.page, label: p.label, snippet: rawSnippet });
      }
    }

    el.searchStatus.textContent =
      hits.length > 0 ? `找到 ${hits.length} 页包含 “${q}”` : `未在正文中找到 “${q}”`;

    const regex = new RegExp(`(${escapeRegExp(q)})`, "gi");
    const frag = document.createDocumentFragment();
    hits.slice(0, 60).forEach((h) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "search-hit";
      const safeSnippet = escapeHtml(h.snippet).replace(regex, "<mark>$1</mark>");
      btn.innerHTML = `
        <div class="search-hit__head">
          <span>第 ${h.page} 页</span>
          <span>印刷页码：${escapeHtml(h.label)}</span>
        </div>
        <p class="search-hit__snippet">${safeSnippet}</p>
      `;
      btn.addEventListener("click", () => {
        goToPage(h.page);
        closeDrawer();
      });
      frag.appendChild(btn);
    });
    el.searchResults.appendChild(frag);
  }

  /* ------------------------------------------------------------------------
     Thumbnails Gallery
     ------------------------------------------------------------------------ */
  function openThumbs() {
    if (!state.thumbsBuilt) {
      const frag = document.createDocumentFragment();
      state.manifest.pages.forEach((p) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "thumb-card";
        card.dataset.page = String(p.page);
        card.innerHTML = `
          <div class="thumb-card__imgwrap">
            <img src="${p.thumb}" alt="第 ${p.page} 页缩略图" loading="lazy" decoding="async" />
          </div>
          <div class="thumb-card__caption">
            <span>第 ${p.page} 页</span>
            <span>${escapeHtml(p.label)}</span>
          </div>
        `;
        card.addEventListener("click", () => {
          goToPage(p.page);
          closeThumbs();
        });
        frag.appendChild(card);
      });
      el.thumbGrid.innerHTML = "";
      el.thumbGrid.appendChild(frag);
      state.thumbsBuilt = true;
    }

    el.thumbModal.hidden = false;
    el.btnThumbsTop.setAttribute("aria-expanded", "true");
    highlightActiveThumb();

    const active = el.thumbGrid.querySelector(".thumb-card.is-current");
    if (active) {
      active.scrollIntoView({ block: "center", behavior: "instant" });
    }
  }

  function closeThumbs() {
    el.thumbModal.hidden = true;
    el.btnThumbsTop.setAttribute("aria-expanded", "false");
  }

  function highlightActiveThumb() {
    if (!state.thumbsBuilt) return;
    const cur = state.currentIndex + 1;
    el.thumbGrid.querySelectorAll(".thumb-card").forEach((card) => {
      const p = parseInt(card.dataset.page, 10);
      card.classList.toggle("is-current", p === cur);
    });
  }

  /* ------------------------------------------------------------------------
     Fullscreen & Share
     ------------------------------------------------------------------------ */
  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      el.shell.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  async function copyShareLink() {
    updateHash();
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      showToast(`已复制第 ${state.currentIndex + 1} 页阅读链接`);
    } catch (_) {
      showToast("链接已更新到地址栏，可直接复制分享");
    }
  }

  /* ------------------------------------------------------------------------
     Event Wiring
     ------------------------------------------------------------------------ */
  function bindEvents() {
    el.edgePrev.addEventListener("click", prevPage);
    el.edgeNext.addEventListener("click", nextPage);
    el.btnPrev.addEventListener("click", prevPage);
    el.btnNext.addEventListener("click", nextPage);
    el.btnFirst.addEventListener("click", () => goToPage(1));
    el.btnLast.addEventListener("click", () => goToPage(state.totalPages));
    el.coverCta.addEventListener("click", nextPage);

    el.pageJumpForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const raw = el.pageInput.value.trim();
      const firstNum = parseInt(raw.split("-")[0], 10);
      if (!Number.isNaN(firstNum)) {
        goToPage(firstNum);
      } else {
        el.pageInput.value = formatPageDisplay();
      }
      el.pageInput.blur();
    });

    el.pageInput.addEventListener("focus", () => el.pageInput.select());
    el.pageInput.addEventListener("blur", () => {
      el.pageInput.value = formatPageDisplay();
    });

    // Progress bar click & drag scrub
    const scrubToClientX = (clientX) => {
      const rect = el.progressRail.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const targetPage = Math.round(ratio * (state.totalPages - 1)) + 1;
      goToPage(targetPage);
    };
    el.progressRail.addEventListener("click", (e) => scrubToClientX(e.clientX));

    // Zoom controls
    el.btnZoomIn.addEventListener("click", () => setZoomIndex(state.zoomIndex + 1));
    el.btnZoomOut.addEventListener("click", () => setZoomIndex(state.zoomIndex - 1));
    el.btnZoomLevel.addEventListener("click", () => resetZoom(false));
    el.btnZoomResetBanner.addEventListener("click", () => resetZoom(false));
    setupPanEvents();

    // Layout mode toggle (Single vs Double spread)
    el.btnLayout.addEventListener("click", () => {
      state.forceSingle = !state.forceSingle;
      resetZoom(false);
      initBook(state.currentIndex);
      showToast(state.forceSingle ? "已切换为单页模式" : "已切换为双页对开模式");
    });

    // Auto-flip
    el.btnAutoFlip.addEventListener("click", () => {
      if (state.autoFlipTimer) {
        stopAutoFlip();
        showToast("已暂停自动翻页");
      } else {
        startAutoFlip();
      }
    });

    // Sound toggle
    el.btnSound.addEventListener("click", () => {
      state.soundEnabled = !state.soundEnabled;
      el.btnSound.classList.toggle("is-active", state.soundEnabled);
      el.btnSound.setAttribute("aria-pressed", String(state.soundEnabled));
      showToast(state.soundEnabled ? "翻页音效已开启" : "翻页音效已静音");
    });

    // Share & Fullscreen
    el.btnShare.addEventListener("click", copyShareLink);
    el.btnFullscreen.addEventListener("click", toggleFullscreen);
    document.addEventListener("fullscreenchange", () => {
      const isFs = Boolean(document.fullscreenElement);
      el.btnFullscreen.classList.toggle("is-active", isFs);
      el.btnFullscreen.setAttribute("aria-pressed", String(isFs));
      setTimeout(() => initBook(state.currentIndex), 120);
    });

    // Drawer & Search
    el.btnToc.addEventListener("click", () => openDrawer("toc"));
    el.btnSearch.addEventListener("click", () => openDrawer("search"));
    el.btnCloseDrawer.addEventListener("click", closeDrawer);
    el.drawerBackdrop.addEventListener("click", closeDrawer);
    el.tabToc.addEventListener("click", () => switchDrawerTab("toc"));
    el.tabSearch.addEventListener("click", () => {
      switchDrawerTab("search");
      el.searchInput.focus();
    });

    let searchDebounce = null;
    el.searchInput.addEventListener("input", () => {
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => runSearch(el.searchInput.value), 120);
    });
    el.btnClearSearch.addEventListener("click", () => {
      el.searchInput.value = "";
      runSearch("");
      el.searchInput.focus();
    });

    // Thumbnails modal
    el.btnThumbsTop.addEventListener("click", openThumbs);
    el.btnCloseThumbs.addEventListener("click", closeThumbs);
    el.thumbModal.addEventListener("click", (e) => {
      if (e.target === el.thumbModal) closeThumbs();
    });

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      const tag = document.activeElement?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA";

      if (e.key === "Escape") {
        if (!el.thumbModal.hidden) return closeThumbs();
        if (el.sideDrawer.classList.contains("is-open")) return closeDrawer();
        if (state.zoomIndex > 0) return resetZoom(false);
        return;
      }

      if (inInput) return;

      if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        nextPage();
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        prevPage();
      } else if (e.key === "Home") {
        e.preventDefault();
        goToPage(1);
      } else if (e.key === "End") {
        e.preventDefault();
        goToPage(state.totalPages);
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setZoomIndex(state.zoomIndex + 1);
      } else if (e.key === "-") {
        e.preventDefault();
        setZoomIndex(state.zoomIndex - 1);
      } else if (e.key === "0") {
        e.preventDefault();
        resetZoom(false);
      } else if (e.key === "/") {
        e.preventDefault();
        openDrawer("search");
      } else if (e.key.toLowerCase() === "t") {
        e.preventDefault();
        openDrawer("toc");
      } else if (e.key.toLowerCase() === "g") {
        e.preventDefault();
        openThumbs();
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        toggleFullscreen();
      }
    });

    // Responsive resize re-layout
    window.addEventListener("resize", () => {
      clearTimeout(state.resizeTimer);
      state.resizeTimer = setTimeout(() => {
        if (!state.manifest) return;
        const { side, singleMode } = computeBookMetrics();
        const modeChanged = (singleMode ? "portrait" : "landscape") !== state.orientation;
        if (modeChanged || Math.abs(side - state.singleSidePx) > 18) {
          resetZoom(false);
          initBook(state.currentIndex);
        }
      }, 220);
    });
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  async function boot() {
    try {
      const res = await fetch("data/magazine.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const manifest = await res.json();
      state.manifest = manifest;
      state.totalPages = manifest.totalPages;

      el.magTitle.textContent = manifest.title;
      el.magSubtitle.textContent = "50th Anniversary Edition";
      el.pageTotal.textContent = String(manifest.totalPages);
      el.thumbSummary.textContent = `共 ${manifest.totalPages} 页，点击任意页面直接跳转`;
      el.progressRail.setAttribute("aria-valuemax", String(manifest.totalPages));
      if (manifest.sourcePdf) {
        el.btnDownloadPdf.href = manifest.sourcePdf;
      }

      buildToc();
      bindEvents();

      const startIdx = getInitialPageFromHash();
      initBook(startIdx);
      applyZoomTransform();

      requestAnimationFrame(() => {
        el.loader.classList.add("is-hidden");
      });
    } catch (err) {
      el.loader.querySelector(".loader-text").textContent =
        `杂志数据加载失败（${err.message}），请通过 HTTP 服务访问本页面。`;
    }
  }

  boot();
})();
