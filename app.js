/* ==========================================================================
   Morning Daily Brief — Interactive Reader & One-Click JSON Importer
   ========================================================================== */

(() => {
  "use strict";

  const STORAGE_KEYS = {
    theme: "mdb_theme",
    fontSize: "mdb_font_size",
    readIds: "mdb_read_ids",
    localEditions: "mdb_local_editions",
  };

  const state = {
    remoteManifest: [],
    localEditions: {},
    mergedList: [],
    currentDate: null,
    currentEdition: null,
    isCurrentLocal: false,
    readIds: new Set(),
    activeDeepDiveIndex: 0,
    expandAllDeepDive: false,
    searchQuery: "",
  };

  const el = {
    readingProgress: document.getElementById("reading-progress"),
    editionCode: document.getElementById("edition-code"),
    editionFullDate: document.getElementById("edition-full-date"),
    fontSizeBtn: document.getElementById("font-size-btn"),
    themeBtn: document.getElementById("theme-btn"),
    openImportBtn: document.getElementById("open-import-btn"),
    prevEditionBtn: document.getElementById("prev-edition-btn"),
    nextEditionBtn: document.getElementById("next-edition-btn"),
    editionSelect: document.getElementById("edition-select"),
    navLinks: document.getElementById("section-nav-links"),
    readCounter: document.getElementById("read-counter"),
    searchInput: document.getElementById("search-input"),
    searchClear: document.getElementById("search-clear"),
    localBanner: document.getElementById("local-banner"),
    downloadCurrentJsonBtn: document.getElementById("download-current-json-btn"),
    removeLocalEditionBtn: document.getElementById("remove-local-edition-btn"),
    loadingPanel: document.getElementById("loading-panel"),
    searchEmpty: document.getElementById("search-empty"),
    searchEmptyTerm: document.getElementById("search-empty-term"),
    briefRoot: document.getElementById("brief-root"),
    metricsStrip: document.getElementById("metrics-strip"),
    topNewsGrid: document.getElementById("top-news-grid"),
    socialGrid: document.getElementById("social-grid"),
    aiGrid: document.getElementById("ai-grid"),
    longformGrid: document.getElementById("longform-grid"),
    deepdiveTabs: document.getElementById("deepdive-tabs"),
    deepdivePanels: document.getElementById("deepdive-panels"),
    deepdiveExpandBtn: document.getElementById("deepdive-expand-btn"),
    copyJsonBtn: document.getElementById("copy-json-btn"),
    printBtn: document.getElementById("print-btn"),
    importModal: document.getElementById("import-modal"),
    closeImportBtn: document.getElementById("close-import-btn"),
    cancelImportBtn: document.getElementById("cancel-import-btn"),
    confirmImportBtn: document.getElementById("confirm-import-btn"),
    loadSampleBtn: document.getElementById("load-sample-btn"),
    importTextarea: document.getElementById("import-textarea"),
    importFeedback: document.getElementById("import-feedback"),
    toast: document.getElementById("toast"),
  };

  /* ------------------------------------------------------------------------
     Utilities
     ------------------------------------------------------------------------ */

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove("show"), 2600);
  }

  function safeUrl(url) {
    if (typeof url !== "string") return null;
    const trimmed = url.trim();
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.href;
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  function node(tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  function appendInlineFormatted(parent, text) {
    const str = String(text || "");
    const tokenRe = /(\*\*([^*]+)\*\*|`([^`]+)`)/g;
    let lastIndex = 0;
    let match;
    while ((match = tokenRe.exec(str)) !== null) {
      if (match.index > lastIndex) {
        parent.appendChild(document.createTextNode(str.slice(lastIndex, match.index)));
      }
      if (match[2] !== undefined) {
        parent.appendChild(node("strong", "", match[2]));
      } else if (match[3] !== undefined) {
        parent.appendChild(node("code", "inline-code", match[3]));
      }
      lastIndex = tokenRe.lastIndex;
    }
    if (lastIndex < str.length) {
      parent.appendChild(document.createTextNode(str.slice(lastIndex)));
    }
  }

  function splitIntoParagraphs(text) {
    const cleaned = String(text || "").replace(/\r\n/g, "\n").trim();
    if (!cleaned) return [];

    // Respect explicit paragraph breaks if present
    const explicit = cleaned
      .split(/\n{2,}|\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (explicit.length > 1) return explicit;

    // Auto-segment long single-block text (legacy editions) at natural sentence boundaries
    const raw = explicit[0];
    if (raw.length <= 170) return [raw];

    const sentences = [];
    let buf = "";
    let depth = 0;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      buf += ch;
      if (ch === "（" || ch === "(" || ch === "「" || ch === "『" || ch === "《") {
        depth++;
      } else if (ch === "）" || ch === ")" || ch === "」" || ch === "』" || ch === "》") {
        depth = Math.max(0, depth - 1);
      } else if ((ch === "。" || ch === "！" || ch === "？") && depth === 0) {
        sentences.push(buf.trim());
        buf = "";
      }
    }
    if (buf.trim()) sentences.push(buf.trim());
    if (sentences.length <= 1) return [raw];

    const paragraphs = [];
    let current = "";
    for (const s of sentences) {
      if (current && current.length + s.length > 185) {
        paragraphs.push(current);
        current = s;
      } else {
        current = current ? `${current}${s}` : s;
      }
    }
    if (current) paragraphs.push(current);
    return paragraphs;
  }

  function buildRichBody(text, className) {
    const wrap = node("div", className);
    const paragraphs = splitIntoParagraphs(text);
    for (const para of paragraphs) {
      const p = node("p");
      appendInlineFormatted(p, para);
      wrap.appendChild(p);
    }
    return wrap;
  }

  function stripCodeFences(raw) {
    const text = String(raw || "").trim();
    if (!text.startsWith("```")) return text;
    const lines = text.split(/\r?\n/);
    if (lines.length && lines[0].startsWith("```")) lines.shift();
    if (lines.length && lines[lines.length - 1].trim() === "```") lines.pop();
    return lines.join("\n").trim();
  }

  function loadStorage() {
    try {
      const savedTheme = localStorage.getItem(STORAGE_KEYS.theme);
      if (savedTheme === "dark") {
        document.documentElement.setAttribute("data-theme", "dark");
        el.themeBtn.textContent = "淺色";
      }
      const savedFont = localStorage.getItem(STORAGE_KEYS.fontSize);
      if (savedFont === "large") {
        document.documentElement.setAttribute("data-font-size", "large");
        el.fontSizeBtn.textContent = "A-";
      }
      const readRaw = localStorage.getItem(STORAGE_KEYS.readIds);
      if (readRaw) {
        const arr = JSON.parse(readRaw);
        if (Array.isArray(arr)) state.readIds = new Set(arr);
      }
      const localRaw = localStorage.getItem(STORAGE_KEYS.localEditions);
      if (localRaw) {
        const obj = JSON.parse(localRaw);
        if (obj && typeof obj === "object") state.localEditions = obj;
      }
    } catch (_) {
      // Ignore storage errors (private browsing, quota, etc.)
    }
  }

  function saveReadIds() {
    try {
      localStorage.setItem(STORAGE_KEYS.readIds, JSON.stringify([...state.readIds]));
    } catch (_) {}
  }

  function saveLocalEditions() {
    try {
      localStorage.setItem(STORAGE_KEYS.localEditions, JSON.stringify(state.localEditions));
    } catch (_) {}
  }

  /* ------------------------------------------------------------------------
     Validation (mirrors scripts/add_edition.py)
     ------------------------------------------------------------------------ */

  function validateEditionSchema(data) {
    const errors = [];
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return ["根節點必須為 JSON 物件"];
    }
    if (typeof data.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
      errors.push("date 欄位格式必須為 YYYY-MM-DD");
    }
    if (typeof data.shortLabel !== "string" || !data.shortLabel.trim()) {
      errors.push("缺少 shortLabel 欄位");
    }
    if (typeof data.fullDate !== "string" || !data.fullDate.trim()) {
      errors.push("缺少 fullDate 欄位");
    }
    if (!Array.isArray(data.metrics) || data.metrics.length === 0) {
      errors.push("metrics 必須為非空陣列");
    }
    if (!data.leadNews || typeof data.leadNews !== "object" || !data.leadNews.title) {
      errors.push("缺少 leadNews 物件或標題");
    }
    for (const sec of ["sideNews", "social", "ai", "longform", "deepdive"]) {
      if (!Array.isArray(data[sec]) || data[sec].length === 0) {
        errors.push(`${sec} 必須為非空陣列`);
      }
    }
    return errors;
  }

  /* ------------------------------------------------------------------------
     Manifest & Edition Loading
     ------------------------------------------------------------------------ */

  function rebuildMergedList() {
    const map = new Map();
    for (const item of state.remoteManifest) {
      if (item && item.date) {
        map.set(item.date, {
          date: item.date,
          shortLabel: item.shortLabel || item.date,
          fullDate: item.fullDate || item.date,
          file: item.file || `data/${item.date}.json`,
          source: "remote",
        });
      }
    }
    for (const [date, ed] of Object.entries(state.localEditions)) {
      if (ed && ed.date) {
        map.set(date, {
          date: ed.date,
          shortLabel: `${ed.shortLabel || ed.date}（本機）`,
          fullDate: ed.fullDate || ed.date,
          source: "local",
        });
      }
    }
    state.mergedList = [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
    renderEditionSelect();
  }

  function renderEditionSelect() {
    el.editionSelect.innerHTML = "";
    if (state.mergedList.length === 0) {
      const opt = node("option", "", "尚無可用期數");
      opt.value = "";
      el.editionSelect.appendChild(opt);
      updateNavButtons();
      return;
    }
    for (const item of state.mergedList) {
      const opt = node("option", "", `${item.date} · ${item.shortLabel}`);
      opt.value = item.date;
      if (item.date === state.currentDate) opt.selected = true;
      el.editionSelect.appendChild(opt);
    }
    updateNavButtons();
  }

  function updateNavButtons() {
    const idx = state.mergedList.findIndex((x) => x.date === state.currentDate);
    // mergedList is newest first: idx + 1 is older (prev), idx - 1 is newer (next)
    el.prevEditionBtn.disabled = idx < 0 || idx >= state.mergedList.length - 1;
    el.nextEditionBtn.disabled = idx <= 0;
  }

  async function fetchManifest() {
    try {
      const res = await fetch(`data/manifest.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (Array.isArray(json)) {
        state.remoteManifest = json;
      } else if (json && Array.isArray(json.editions)) {
        state.remoteManifest = json.editions;
      }
    } catch (err) {
      console.warn("Unable to load data/manifest.json:", err);
      state.remoteManifest = [];
    }
  }

  async function loadEdition(dateStr) {
    const meta = state.mergedList.find((x) => x.date === dateStr);
    if (!meta) {
      showErrorState("找不到指定期數", "請從上方選單選擇其他日期，或使用「匯入 JSON」載入晨報。");
      return;
    }

    state.currentDate = dateStr;
    el.editionSelect.value = dateStr;
    updateNavButtons();

    // Keep root URL clean for the latest edition; use compact ?d= for older archives
    try {
      const url = new URL(window.location.href);
      const isLatest = state.mergedList.length > 0 && dateStr === state.mergedList[0].date;
      url.searchParams.delete("date");
      if (isLatest) {
        url.searchParams.delete("d");
      } else {
        url.searchParams.set("d", dateStr);
      }
      window.history.replaceState({}, "", url.toString());
    } catch (_) {}

    if (meta.source === "local" && state.localEditions[dateStr]) {
      state.currentEdition = state.localEditions[dateStr];
      state.isCurrentLocal = true;
      renderEdition(state.currentEdition);
      return;
    }

    el.loadingPanel.hidden = false;
    el.briefRoot.hidden = true;

    try {
      const fileUrl = `${meta.file || `data/${dateStr}.json`}?t=${Date.now()}`;
      const res = await fetch(fileUrl, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.currentEdition = data;
      state.isCurrentLocal = false;
      renderEdition(data);
    } catch (err) {
      console.error("Failed to fetch edition:", err);
      showErrorState("無法載入該期簡報", `讀取 data/${dateStr}.json 時發生錯誤（${err.message}）。`);
    }
  }

  function showErrorState(title, message) {
    el.briefRoot.hidden = true;
    el.loadingPanel.hidden = false;
    el.loadingPanel.innerHTML = "";
    el.loadingPanel.appendChild(node("h2", "", title));
    el.loadingPanel.appendChild(node("p", "", message));
  }

  /* ------------------------------------------------------------------------
     Rendering
     ------------------------------------------------------------------------ */

  function createSourcesList(sources, isLongform = false) {
    const wrap = node("div", "sources-list");
    if (!Array.isArray(sources)) return wrap;
    for (const src of sources) {
      const href = safeUrl(src && src.url);
      if (!href) continue;
      const a = node("a", "source-link");
      a.href = href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = isLongform ? `閱讀全文：${src.name || "來源"} ↗` : `${src.name || "來源"} ↗`;
      wrap.appendChild(a);
    }
    return wrap;
  }

  function createReadToggle(itemId, cardEl) {
    const isRead = state.readIds.has(itemId);
    if (isRead) cardEl.classList.add("is-read");
    const btn = node("button", "read-toggle", isRead ? "✓ 已讀" : "標記已讀");
    btn.type = "button";
    btn.setAttribute("aria-pressed", String(isRead));
    btn.addEventListener("click", () => {
      const nowRead = !state.readIds.has(itemId);
      if (nowRead) {
        state.readIds.add(itemId);
        cardEl.classList.add("is-read");
        btn.textContent = "✓ 已讀";
      } else {
        state.readIds.delete(itemId);
        cardEl.classList.remove("is-read");
        btn.textContent = "標記已讀";
      }
      btn.setAttribute("aria-pressed", String(nowRead));
      saveReadIds();
      updateReadCounter();
    });
    return btn;
  }

  function buildStoryCard(item, opts = {}) {
    const isLongform = Boolean(opts.isLongform);
    const card = node("article", isLongform ? "longform-card" : "story-card");
    card.dataset.searchable = `${item.tag || ""} ${item.title || ""} ${item.body || ""}`.toLowerCase();
    card.dataset.itemId = item.id || "";

    const bodyWrap = node("div");

    const eyebrow = node("div", "article-eyebrow");
    eyebrow.appendChild(node("span", "tag-text", item.tag || ""));
    if (isLongform && opts.index !== undefined) {
      eyebrow.appendChild(node("span", "longform-index", `ESSAY 0${opts.index + 1}`));
    }
    bodyWrap.appendChild(eyebrow);

    bodyWrap.appendChild(node("h3", "story-headline", item.title || ""));
    bodyWrap.appendChild(buildRichBody(item.body || "", "story-body"));
    card.appendChild(bodyWrap);

    const footer = node("div", "story-footer");
    footer.appendChild(createSourcesList(item.sources, isLongform));
    if (item.id) {
      footer.appendChild(createReadToggle(item.id, card));
    }
    card.appendChild(footer);

    return card;
  }

  function renderEdition(ed) {
    el.loadingPanel.hidden = true;
    el.briefRoot.hidden = false;
    el.localBanner.classList.toggle("visible", state.isCurrentLocal);

    el.editionCode.textContent = `ISSUE ${ed.date}`;
    el.editionFullDate.textContent = ed.fullDate || ed.date;
    document.title = `${ed.shortLabel || ed.date} · Morning Daily Brief 晨間深度簡報`;

    // 1. Metrics Strip
    el.metricsStrip.innerHTML = "";
    for (const m of ed.metrics || []) {
      const cell = node("div", "metric-cell");
      cell.dataset.tone = m.tone || "blue";
      cell.appendChild(node("div", "metric-label", m.label || ""));
      cell.appendChild(node("div", "metric-val", m.val || ""));
      cell.appendChild(node("div", "metric-note", m.note || ""));
      el.metricsStrip.appendChild(cell);
    }

    // 2. Top News (Lead + Side)
    el.topNewsGrid.innerHTML = "";
    const lead = ed.leadNews;
    if (lead) {
      const leadEl = node("article", "lead-article");
      leadEl.dataset.searchable = `${lead.tag || ""} ${lead.title || ""} ${lead.body || ""}`.toLowerCase();
      leadEl.dataset.itemId = lead.id || "";

      const eyebrow = node("div", "article-eyebrow");
      eyebrow.appendChild(node("span", "tag-text", `【頭條焦點】 ${lead.tag || ""}`));
      if (lead.id) eyebrow.appendChild(createReadToggle(lead.id, leadEl));
      leadEl.appendChild(eyebrow);

      leadEl.appendChild(node("h3", "lead-headline", lead.title || ""));

      if (Array.isArray(lead.stats) && lead.stats.length) {
        const statsRow = node("div", "lead-stats");
        for (const st of lead.stats) {
          const item = node("div");
          item.appendChild(node("div", "lead-stat-val", st.val || ""));
          item.appendChild(node("div", "lead-stat-label", st.label || ""));
          statsRow.appendChild(item);
        }
        leadEl.appendChild(statsRow);
      }

      leadEl.appendChild(buildRichBody(lead.body || "", "article-body"));

      const footer = node("div", "story-footer");
      footer.appendChild(createSourcesList(lead.sources));
      leadEl.appendChild(footer);

      el.topNewsGrid.appendChild(leadEl);
    }

    const sideStack = node("div", "side-news-stack");
    for (const item of ed.sideNews || []) {
      sideStack.appendChild(buildStoryCard(item));
    }
    el.topNewsGrid.appendChild(sideStack);

    // 3. Social Trends
    el.socialGrid.innerHTML = "";
    for (const item of ed.social || []) {
      el.socialGrid.appendChild(buildStoryCard(item));
    }

    // 4. AI & Tech
    el.aiGrid.innerHTML = "";
    for (const item of ed.ai || []) {
      el.aiGrid.appendChild(buildStoryCard(item));
    }

    // 5. Longform
    el.longformGrid.innerHTML = "";
    (ed.longform || []).forEach((item, idx) => {
      el.longformGrid.appendChild(buildStoryCard(item, { isLongform: true, index: idx }));
    });

    // 6. Deep Dive
    state.activeDeepDiveIndex = 0;
    renderDeepDive(ed.deepdive || []);

    updateReadCounter();
    applySearchFilter(state.searchQuery);
  }

  function renderDeepDive(items) {
    el.deepdiveTabs.innerHTML = "";
    el.deepdivePanels.innerHTML = "";

    items.forEach((dd, idx) => {
      const tab = node("button", "deepdive-tab");
      tab.type = "button";
      tab.role = "tab";
      tab.id = `dd-tab-${idx}`;
      tab.setAttribute("aria-controls", `dd-panel-${idx}`);
      tab.setAttribute("aria-selected", String(!state.expandAllDeepDive && idx === state.activeDeepDiveIndex));

      tab.appendChild(node("span", "tab-num", `0${idx + 1}`));
      tab.appendChild(node("span", "", dd.shortTitle || `議題 ${idx + 1}`));
      tab.addEventListener("click", () => {
        state.expandAllDeepDive = false;
        state.activeDeepDiveIndex = idx;
        syncDeepDiveVisibility();
      });
      el.deepdiveTabs.appendChild(tab);

      const panel = node("article", "deepdive-panel");
      panel.id = `dd-panel-${idx}`;
      panel.role = "tabpanel";
      panel.setAttribute("aria-labelledby", `dd-tab-${idx}`);
      panel.dataset.searchable = `${dd.shortTitle || ""} ${dd.title || ""} ${dd.subtitle || ""} ${dd.background || ""} ${dd.response || ""} ${dd.impact || ""}`.toLowerCase();

      const header = node("div", "deepdive-header");
      header.appendChild(node("h3", "deepdive-title", `${idx + 1}. ${dd.title || ""}`));
      if (dd.subtitle) {
        header.appendChild(node("p", "deepdive-subtitle", dd.subtitle));
      }
      panel.appendChild(header);

      const cols = node("div", "deepdive-columns");
      const blocks = [
        { label: "事件背景", dotClass: "bg", text: dd.background },
        { label: "官方與企業回應", dotClass: "res", text: dd.response },
        { label: "深層影響", dotClass: "imp", text: dd.impact },
      ];
      for (const blk of blocks) {
        const box = node("div", "deepdive-block");
        const lbl = node("div", "deepdive-block-label");
        lbl.appendChild(node("span", `block-dot ${blk.dotClass}`));
        lbl.appendChild(node("span", "", blk.label));
        box.appendChild(lbl);
        box.appendChild(buildRichBody(blk.text || "", "deepdive-body"));
        cols.appendChild(box);
      }
      panel.appendChild(cols);
      el.deepdivePanels.appendChild(panel);
    });

    syncDeepDiveVisibility();
  }

  function syncDeepDiveVisibility() {
    const tabs = el.deepdiveTabs.querySelectorAll(".deepdive-tab");
    const panels = el.deepdivePanels.querySelectorAll(".deepdive-panel");
    const searching = Boolean(state.searchQuery.trim());

    el.deepdiveExpandBtn.setAttribute("aria-pressed", String(state.expandAllDeepDive));
    el.deepdiveExpandBtn.textContent = state.expandAllDeepDive ? "單頁切換" : "展開全部";

    tabs.forEach((t, i) => {
      const selected = !state.expandAllDeepDive && !searching && i === state.activeDeepDiveIndex;
      t.setAttribute("aria-selected", String(selected));
    });

    panels.forEach((p, i) => {
      if (searching || state.expandAllDeepDive) {
        p.hidden = false;
      } else {
        p.hidden = i !== state.activeDeepDiveIndex;
      }
    });
  }

  function updateReadCounter() {
    if (!state.currentEdition) return;
    const items = document.querySelectorAll("[data-item-id]");
    let total = 0;
    let done = 0;
    items.forEach((nodeEl) => {
      const id = nodeEl.dataset.itemId;
      if (!id) return;
      total += 1;
      if (state.readIds.has(id)) done += 1;
    });
    el.readCounter.textContent = `已讀 ${done} / ${total}`;
  }

  /* ------------------------------------------------------------------------
     Search / Filter
     ------------------------------------------------------------------------ */

  function applySearchFilter(rawQuery) {
    state.searchQuery = rawQuery || "";
    const q = state.searchQuery.trim().toLowerCase();
    el.searchClear.classList.toggle("visible", q.length > 0);

    const sections = [
      document.getElementById("sec-news"),
      document.getElementById("sec-social"),
      document.getElementById("sec-ai"),
      document.getElementById("sec-longform"),
      document.getElementById("sec-deepdive"),
    ];

    let totalVisible = 0;

    sections.forEach((sec) => {
      if (!sec) return;
      const cards = sec.querySelectorAll("[data-searchable]");
      let secVisible = 0;
      cards.forEach((card) => {
        const match = !q || (card.dataset.searchable || "").includes(q);
        card.classList.toggle("hidden-by-filter", !match);
        if (match) secVisible += 1;
      });
      sec.classList.toggle("hidden-by-filter", q.length > 0 && secVisible === 0);
      totalVisible += secVisible;
    });

    syncDeepDiveVisibility();

    const showEmpty = q.length > 0 && totalVisible === 0;
    el.searchEmpty.classList.toggle("visible", showEmpty);
    if (showEmpty) el.searchEmptyTerm.textContent = state.searchQuery.trim();
  }

  /* ------------------------------------------------------------------------
     Import Modal & Export
     ------------------------------------------------------------------------ */

  function openImportModal() {
    el.importFeedback.textContent = "";
    el.importFeedback.className = "modal-feedback";
    el.importModal.classList.add("open");
    setTimeout(() => el.importTextarea.focus(), 40);
  }

  function closeImportModal() {
    el.importModal.classList.remove("open");
  }

  function handleConfirmImport() {
    const cleaned = stripCodeFences(el.importTextarea.value);
    if (!cleaned) {
      el.importFeedback.textContent = "請先貼上簡報 JSON 內容。";
      el.importFeedback.className = "modal-feedback error";
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch (err) {
      el.importFeedback.textContent = `JSON 格式解析失敗：${err.message}`;
      el.importFeedback.className = "modal-feedback error";
      return;
    }

    const errors = validateEditionSchema(parsed);
    if (errors.length > 0) {
      el.importFeedback.textContent = `欄位驗證未通過：${errors.join("；")}`;
      el.importFeedback.className = "modal-feedback error";
      return;
    }

    state.localEditions[parsed.date] = parsed;
    saveLocalEditions();
    rebuildMergedList();
    closeImportModal();
    el.importTextarea.value = "";
    loadEdition(parsed.date);
    showToast(`已成功匯入 ${parsed.date} 簡報`);
  }

  function downloadCurrentJson() {
    if (!state.currentEdition) return;
    const blob = new Blob([JSON.stringify(state.currentEdition, null, 2) + "\n"], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${state.currentEdition.date || "morning-brief"}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  /* ------------------------------------------------------------------------
     Event Bindings
     ------------------------------------------------------------------------ */

  function bindEvents() {
    // Scroll reading progress & active nav highlight
    window.addEventListener(
      "scroll",
      () => {
        const docH = document.documentElement.scrollHeight - window.innerHeight;
        const pct = docH > 0 ? Math.min(100, Math.max(0, (window.scrollY / docH) * 100)) : 0;
        el.readingProgress.style.width = `${pct}%`;

        const links = el.navLinks.querySelectorAll(".nav-link");
        let activeId = "sec-news";
        for (const link of links) {
          const id = link.getAttribute("href").slice(1);
          const target = document.getElementById(id);
          if (target && !target.classList.contains("hidden-by-filter")) {
            const rect = target.getBoundingClientRect();
            if (rect.top <= 130) activeId = id;
          }
        }
        links.forEach((l) => l.classList.toggle("active", l.getAttribute("href") === `#${activeId}`));
      },
      { passive: true }
    );

    // Edition switcher
    el.editionSelect.addEventListener("change", (e) => {
      if (e.target.value) loadEdition(e.target.value);
    });

    el.prevEditionBtn.addEventListener("click", () => {
      const idx = state.mergedList.findIndex((x) => x.date === state.currentDate);
      if (idx >= 0 && idx < state.mergedList.length - 1) {
        loadEdition(state.mergedList[idx + 1].date);
      }
    });

    el.nextEditionBtn.addEventListener("click", () => {
      const idx = state.mergedList.findIndex((x) => x.date === state.currentDate);
      if (idx > 0) {
        loadEdition(state.mergedList[idx - 1].date);
      }
    });

    // Theme toggle
    el.themeBtn.addEventListener("click", () => {
      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      if (isDark) {
        document.documentElement.removeAttribute("data-theme");
        el.themeBtn.textContent = "深色";
        try { localStorage.setItem(STORAGE_KEYS.theme, "light"); } catch (_) {}
      } else {
        document.documentElement.setAttribute("data-theme", "dark");
        el.themeBtn.textContent = "淺色";
        try { localStorage.setItem(STORAGE_KEYS.theme, "dark"); } catch (_) {}
      }
    });

    // Font size toggle
    el.fontSizeBtn.addEventListener("click", () => {
      const isLarge = document.documentElement.getAttribute("data-font-size") === "large";
      if (isLarge) {
        document.documentElement.removeAttribute("data-font-size");
        el.fontSizeBtn.textContent = "A+";
        try { localStorage.setItem(STORAGE_KEYS.fontSize, "normal"); } catch (_) {}
      } else {
        document.documentElement.setAttribute("data-font-size", "large");
        el.fontSizeBtn.textContent = "A-";
        try { localStorage.setItem(STORAGE_KEYS.fontSize, "large"); } catch (_) {}
      }
    });

    // Search
    el.searchInput.addEventListener("input", (e) => applySearchFilter(e.target.value));
    el.searchClear.addEventListener("click", () => {
      el.searchInput.value = "";
      applySearchFilter("");
      el.searchInput.focus();
    });

    // Deep Dive expand toggle
    el.deepdiveExpandBtn.addEventListener("click", () => {
      state.expandAllDeepDive = !state.expandAllDeepDive;
      syncDeepDiveVisibility();
    });

    // Import modal
    el.openImportBtn.addEventListener("click", openImportModal);
    el.closeImportBtn.addEventListener("click", closeImportModal);
    el.cancelImportBtn.addEventListener("click", closeImportModal);
    el.confirmImportBtn.addEventListener("click", handleConfirmImport);
    el.importModal.addEventListener("click", (e) => {
      if (e.target === el.importModal) closeImportModal();
    });
    el.loadSampleBtn.addEventListener("click", () => {
      if (state.currentEdition) {
        el.importTextarea.value = JSON.stringify(state.currentEdition, null, 2);
        el.importFeedback.textContent = "已填入目前期數的 JSON 作為參考結構。";
        el.importFeedback.className = "modal-feedback success";
      }
    });

    // Local edition actions
    el.downloadCurrentJsonBtn.addEventListener("click", downloadCurrentJson);
    el.removeLocalEditionBtn.addEventListener("click", () => {
      if (!state.isCurrentLocal || !state.currentDate) return;
      const target = state.currentDate;
      delete state.localEditions[target];
      saveLocalEditions();
      rebuildMergedList();
      showToast(`已移除本機暫存的 ${target}`);
      if (state.mergedList.length > 0) {
        loadEdition(state.mergedList[0].date);
      } else {
        showErrorState("尚無可用期數", "請點擊右上角「匯入 JSON」載入晨報。");
      }
    });

    // Footer actions
    el.copyJsonBtn.addEventListener("click", async () => {
      if (!state.currentEdition) return;
      try {
        await navigator.clipboard.writeText(JSON.stringify(state.currentEdition, null, 2));
        showToast("已複製本期 JSON 到剪貼簿");
      } catch (_) {
        downloadCurrentJson();
      }
    });

    el.printBtn.addEventListener("click", () => {
      const prevExpand = state.expandAllDeepDive;
      state.expandAllDeepDive = true;
      syncDeepDiveVisibility();
      window.print();
      state.expandAllDeepDive = prevExpand;
      syncDeepDiveVisibility();
    });

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && el.importModal.classList.contains("open")) {
        closeImportModal();
        return;
      }
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.key === "/") {
        e.preventDefault();
        el.searchInput.focus();
      } else if (e.key === "ArrowLeft" && !el.prevEditionBtn.disabled) {
        el.prevEditionBtn.click();
      } else if (e.key === "ArrowRight" && !el.nextEditionBtn.disabled) {
        el.nextEditionBtn.click();
      }
    });
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */

  async function init() {
    loadStorage();
    bindEvents();
    await fetchManifest();
    rebuildMergedList();

    if (state.mergedList.length === 0) {
      showErrorState("尚無已發布的簡報", "請點擊右上角「匯入 JSON」貼上第一期晨報資料。");
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const requestedDate = params.get("d") || params.get("date");
    const target =
      requestedDate && state.mergedList.some((x) => x.date === requestedDate)
        ? requestedDate
        : state.mergedList[0].date;

    await loadEdition(target);
  }

  init();
})();
