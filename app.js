(function () {
  "use strict";

  const THEME_STORAGE_KEY = "starky_menus_theme";
  const DATA_CACHE_KEY = "starky_menus_data_cache_v1";
  const SHOP_STORAGE_PREFIX = "starky_menus_shop_";
  const COMPACT_STORAGE_KEY = "starky_menus_compact_mode";
  const VALID_VIEWS = ["menu", "compra", "aprovechamiento", "balance", "buscar"];

  const state = {
    data: null,
    sourceMode: "network", // "network" | "embedded" | "cache"
    currentWeekId: null,
    activeView: "menu",
    shopFilter: "all", // "all" | "pending"
    compactMenu: false,
    searchQuery: "",
    searchFilter: "all", // "all" | "comida" | "cena" | utensil name
    searchIndex: [],
    toastTimer: null
  };

  // DOM references
  const dom = {
    brandHome: document.getElementById("brand-home"),
    dataSourcePill: document.getElementById("data-source-pill"),
    btnOpenSearch: document.getElementById("btn-open-search"),
    btnOpenHistory: document.getElementById("btn-open-history"),
    historyCountBadge: document.getElementById("history-count-badge"),
    btnTheme: document.getElementById("btn-theme"),
    themeIcon: document.getElementById("theme-icon"),
    btnPrevWeek: document.getElementById("btn-prev-week"),
    btnNextWeek: document.getElementById("btn-next-week"),
    weekSelect: document.getElementById("week-select"),

    statePanel: document.getElementById("state-panel"),
    appContent: document.getElementById("app-content"),
    weekHero: document.getElementById("week-hero"),
    tabCompraBadge: document.getElementById("tab-compra-badge"),
    tabButtons: Array.from(document.querySelectorAll(".tab-btn")),

    views: {
      menu: document.getElementById("view-menu"),
      compra: document.getElementById("view-compra"),
      aprovechamiento: document.getElementById("view-aprovechamiento"),
      balance: document.getElementById("view-balance"),
      buscar: document.getElementById("view-buscar")
    },

    searchInput: document.getElementById("global-search-input"),
    btnClearSearch: document.getElementById("btn-clear-search"),
    searchFilterPills: document.getElementById("search-filter-pills"),
    searchSummary: document.getElementById("search-summary"),
    searchResults: document.getElementById("search-results"),

    footerMeta: document.getElementById("footer-meta"),

    historyBackdrop: document.getElementById("history-backdrop"),
    historyDrawer: document.getElementById("history-drawer"),
    historyDrawerSub: document.getElementById("history-drawer-sub"),
    historyList: document.getElementById("history-list"),
    btnCloseHistory: document.getElementById("btn-close-history"),

    confirmBackdrop: document.getElementById("confirm-backdrop"),
    btnConfirmCancel: document.getElementById("btn-confirm-cancel"),
    btnConfirmOk: document.getElementById("btn-confirm-ok"),

    toast: document.getElementById("toast")
  };

  /* ------------------------------------------------------------------ */
  /* Utilities                                                          */
  /* ------------------------------------------------------------------ */

  function escapeHtml(val) {
    if (val === null || val === undefined) return "";
    return String(val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function cleanDisplayText(val) {
    if (val === null || val === undefined) return "";
    return String(val)
      .replace(/\*\*/g, "")
      .replace(/^\s*\*+\s*·?\s*/, "")
      .replace(/\s+\*+\s*$/, "")
      .trim();
  }

  function shortWeekRange(week) {
    const raw = (week && (week.rango_legible || week.rango || "")) || "";
    const beforeParen = raw.split("(")[0].trim();
    if (beforeParen && beforeParen.length <= 54) return beforeParen;
    if (week && week.rango) return week.rango;
    return beforeParen.slice(0, 48);
  }

  function normalizeText(str) {
    if (!str) return "";
    return String(str)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function formatEuro(num, fallbackText) {
    if (fallbackText && String(fallbackText).trim()) return String(fallbackText).trim();
    if (typeof num === "number" && Number.isFinite(num)) {
      return num.toFixed(2).replace(".", ",") + " €";
    }
    return "0,00 €";
  }

  function formatNumberEs(num, decimals) {
    if (typeof num !== "number" || !Number.isFinite(num)) return "";
    const fixed = typeof decimals === "number" ? num.toFixed(decimals) : String(num);
    return fixed.replace(".", ",");
  }

  function showToast(message) {
    if (!dom.toast) return;
    dom.toast.textContent = message;
    dom.toast.classList.remove("hidden");
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      dom.toast.classList.add("hidden");
    }, 2600);
  }

  function getSemaforoLabel(semaforo) {
    const key = String(semaforo || "").toLowerCase();
    if (key === "verde") return "🟢 Verde";
    if (key === "ambar") return "🟡 Ámbar";
    if (key === "rojo") return "🔴 Rojo";
    return "⚪ Libre";
  }

  function getSemaforoClass(semaforo) {
    const key = String(semaforo || "").toLowerCase();
    if (key === "verde" || key === "ambar" || key === "rojo" || key === "libre") {
      return key;
    }
    return "libre";
  }

  function getSatPillClass(satNum, semaforo) {
    if (semaforo) return getSemaforoClass(semaforo);
    if (typeof satNum !== "number" || !Number.isFinite(satNum)) return "libre";
    if (satNum <= 6) return "verde";
    if (satNum <= 10) return "ambar";
    return "rojo";
  }

  function highlightMatch(text, rawQuery) {
    const safe = escapeHtml(text || "");
    const q = (rawQuery || "").trim();
    if (!q || q.length < 2) return safe;
    const tokens = q
      .split(/\s+/)
      .filter((t) => t.length >= 2)
      .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (!tokens.length) return safe;
    try {
      const re = new RegExp("(" + tokens.join("|") + ")", "gi");
      return safe.replace(re, "<mark>$1</mark>");
    } catch (_err) {
      return safe;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Theme Management                                                   */
  /* ------------------------------------------------------------------ */

  function getEffectiveTheme() {
    const saved = document.documentElement.getAttribute("data-theme");
    if (saved === "dark" || saved === "light") return saved;
    if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  }

  function applyTheme(theme, persist) {
    if (theme === "dark" || theme === "light") {
      document.documentElement.setAttribute("data-theme", theme);
      if (persist) {
        try {
          localStorage.setItem(THEME_STORAGE_KEY, theme);
        } catch (_e) {
          // ignore storage errors
        }
      }
    } else {
      document.documentElement.removeAttribute("data-theme");
    }

    const effective = getEffectiveTheme();
    if (dom.themeIcon) {
      dom.themeIcon.textContent = effective === "dark" ? "☀️" : "🌙";
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", effective === "dark" ? "#064e3b" : "#059669");
    }
  }

  function initTheme() {
    let saved = null;
    try {
      saved = localStorage.getItem(THEME_STORAGE_KEY);
    } catch (_e) {
      saved = null;
    }
    applyTheme(saved === "dark" || saved === "light" ? saved : null, false);

    if (window.matchMedia) {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const listener = () => {
        if (!document.documentElement.getAttribute("data-theme")) {
          applyTheme(null, false);
        }
      };
      if (typeof mq.addEventListener === "function") {
        mq.addEventListener("change", listener);
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Shopping Checklist Persistence (per week)                          */
  /* ------------------------------------------------------------------ */

  function getShopStorageKey(weekId) {
    return SHOP_STORAGE_PREFIX + String(weekId || "default");
  }

  function loadShopChecks(weekId) {
    try {
      const raw = localStorage.getItem(getShopStorageKey(weekId));
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_e) {
      return {};
    }
  }

  function saveShopChecks(weekId, checksMap) {
    try {
      localStorage.setItem(getShopStorageKey(weekId), JSON.stringify(checksMap));
    } catch (_e) {
      // ignore quota/private mode errors
    }
  }

  function clearShopChecks(weekId) {
    try {
      localStorage.removeItem(getShopStorageKey(weekId));
    } catch (_e) {
      // ignore
    }
  }

  function getShopStats(week) {
    const items = (week && week.lista_compra && Array.isArray(week.lista_compra.items))
      ? week.lista_compra.items
      : [];
    const checks = loadShopChecks(week ? week.id : "");
    let checked = 0;
    for (let i = 0; i < items.length; i++) {
      const key = items[i].id_check || ("item-" + i);
      if (checks[key]) checked += 1;
    }
    const total = items.length;
    const pending = Math.max(0, total - checked);
    return { checked, total, pending, checks };
  }

  /* ------------------------------------------------------------------ */
  /* Data Loading & Fallback                                            */
  /* ------------------------------------------------------------------ */

  function isValidDataset(payload) {
    return Boolean(
      payload &&
      typeof payload === "object" &&
      Array.isArray(payload.semanas) &&
      payload.semanas.length > 0
    );
  }

  async function loadMenuData() {
    // 1. Primary: network fetch with no-cache so weekly updates appear immediately
    if (window.location.protocol !== "file:") {
      try {
        const res = await fetch("./data/menus.json", { cache: "no-cache" });
        if (res.ok) {
          const json = await res.json();
          if (isValidDataset(json)) {
            state.sourceMode = "network";
            try {
              localStorage.setItem(DATA_CACHE_KEY, JSON.stringify(json));
            } catch (_e) {
              // ignore storage quota
            }
            return json;
          }
        }
      } catch (_err) {
        // fall through to embedded/cache fallback
      }
    }

    // 2. Automatic fallback: embedded menus-data.js (offline or local file opening)
    if (isValidDataset(window.__STARKY_MENUS__)) {
      state.sourceMode = "embedded";
      return window.__STARKY_MENUS__;
    }

    // 3. Fallback: cached copy in localStorage
    try {
      const cachedRaw = localStorage.getItem(DATA_CACHE_KEY);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (isValidDataset(cached)) {
          state.sourceMode = "cache";
          return cached;
        }
      }
    } catch (_e) {
      // ignore
    }

    throw new Error("No se pudieron cargar los datos de menús (ni red, ni copia local, ni caché).");
  }

  /* ------------------------------------------------------------------ */
  /* URL Hash Sync (#semana=2026-W50)                                   */
  /* ------------------------------------------------------------------ */

  function parseWeekFromHash() {
    const raw = (window.location.hash || "").replace(/^#/, "");
    if (!raw) return null;
    const match = raw.match(/(?:^|&)semana=([^&]+)/i);
    if (match && match[1]) {
      return decodeURIComponent(match[1]);
    }
    return null;
  }

  function syncHashWithWeek(weekId, pushHistory) {
    const targetHash = "#semana=" + encodeURIComponent(weekId);
    if (window.location.hash === targetHash) return;
    try {
      if (pushHistory && window.history && typeof window.history.pushState === "function") {
        window.history.pushState(null, "", targetHash);
      } else if (window.history && typeof window.history.replaceState === "function") {
        window.history.replaceState(null, "", targetHash);
      } else {
        window.location.hash = targetHash;
      }
    } catch (_e) {
      // ignore restricted history environments
    }
  }

  /* ------------------------------------------------------------------ */
  /* Dataset Helpers & Global Search Index                              */
  /* ------------------------------------------------------------------ */

  function getWeeks() {
    return (state.data && Array.isArray(state.data.semanas)) ? state.data.semanas : [];
  }

  function getWeekById(weekId) {
    const weeks = getWeeks();
    return weeks.find((w) => w.id === weekId) || null;
  }

  function getCurrentWeek() {
    return getWeekById(state.currentWeekId) || getWeeks()[0] || null;
  }

  function buildSearchIndex() {
    const entries = [];
    const weeks = getWeeks();

    weeks.forEach((week) => {
      const weekMetaText = normalizeText([
        week.id,
        "semana " + week.semana_iso,
        week.titulo,
        week.subtitulo,
        week.rango_legible,
        week.rango
      ].join(" "));

      // Index batch cooking base preparations
      if (Array.isArray(week.preparaciones_base)) {
        week.preparaciones_base.forEach((prep, idx) => {
          const dishId = prep.id || (week.id + "-base-" + idx);
          const ingredients = Array.isArray(prep.ingredientes) ? prep.ingredientes : [];
          const steps = Array.isArray(prep.elaboracion) ? prep.elaboracion : [];
          const utensils = Array.isArray(prep.utensilios) ? prep.utensilios : [];
          const hw = Array.isArray(prep.hardware_notas) ? prep.hardware_notas : [];

          entries.push({
            weekId: week.id,
            weekLabel: "Semana " + week.semana_iso + " · " + week.anio,
            weekRange: week.rango_legible || week.rango || "",
            dayLabel: "Preparación base",
            dishId: dishId,
            tipo: "base",
            tipoLabel: "Base Lote",
            emoji: "🥣",
            titulo: prep.titulo || "Preparación base",
            autor: prep.autor || "",
            utensilios: utensils,
            utensiliosNorm: utensils.map(normalizeText),
            tiempo: prep.tiempo || "",
            ingredientes: ingredients,
            sat_g: null,
            semaforo: "verde",
            haystack: normalizeText([
              prep.titulo,
              prep.autor,
              utensils.join(" "),
              ingredients.join(" "),
              steps.join(" "),
              hw.join(" "),
              prep.adaptaciones,
              weekMetaText
            ].join(" "))
          });
        });
      }

      // Index daily meals
      if (Array.isArray(week.dias)) {
        week.dias.forEach((day, dIdx) => {
          const tomas = Array.isArray(day.tomas) ? day.tomas : [];
          tomas.forEach((toma, tIdx) => {
            if (toma.libre && (!toma.ingredientes || toma.ingredientes.length === 0)) {
              // Skip empty free-meal placeholders in recipe search unless titled meaningfully
              if (!toma.titulo || /libre/i.test(toma.titulo)) return;
            }
            const dishId = toma.id || (week.id + "-d" + dIdx + "-t" + tIdx);
            const ingredients = Array.isArray(toma.ingredientes) ? toma.ingredientes : [];
            const steps = Array.isArray(toma.elaboracion) ? toma.elaboracion : [];
            const utensils = Array.isArray(toma.utensilios) ? toma.utensilios : [];
            const hw = Array.isArray(toma.hardware_notas) ? toma.hardware_notas : [];
            const macros = toma.macros || {};

            entries.push({
              weekId: week.id,
              weekLabel: "Semana " + week.semana_iso + " · " + week.anio,
              weekRange: week.rango_legible || week.rango || "",
              dayLabel: day.titulo_dia || (day.dia + (day.fecha ? " " + day.fecha : "")),
              dishId: dishId,
              tipo: normalizeText(toma.tipo || "comida"),
              tipoLabel: toma.tipo_label || (toma.tipo === "cena" ? "Cena" : "Comida"),
              emoji: toma.emoji || (toma.tipo === "cena" ? "🌙" : "🍲"),
              titulo: toma.titulo || "Plato sin título",
              autor: (function () {
                const raw = cleanDisplayText(toma.autor || toma.fuente || "");
                return raw.length >= 3 && !/^[a-z]+\)$/.test(raw) ? raw : "";
              })(),
              utensilios: utensils,
              utensiliosNorm: utensils.map(normalizeText),
              tiempo: toma.tiempo || "",
              ingredientes: ingredients,
              sat_g: typeof macros.sat_g === "number" ? macros.sat_g : null,
              semaforo: macros.semaforo || "libre",
              haystack: normalizeText([
                toma.search_text,
                toma.titulo,
                toma.etiqueta_extra,
                toma.autor,
                toma.fuente,
                utensils.join(" "),
                ingredients.join(" "),
                steps.join(" "),
                hw.join(" "),
                toma.adaptaciones,
                day.titulo_dia,
                weekMetaText
              ].join(" "))
            });
          });
        });
      }
    });

    state.searchIndex = entries;
  }

  /* ------------------------------------------------------------------ */
  /* Rendering: Top Navigation, Hero, Badges                            */
  /* ------------------------------------------------------------------ */

  function renderWeekSelector() {
    const weeks = getWeeks();
    const latestId = state.data ? state.data.semana_actual_id : (weeks[0] && weeks[0].id);

    dom.weekSelect.innerHTML = weeks
      .map((w) => {
        const star = w.id === latestId ? "★ " : "";
        const rangeShort = shortWeekRange(w);
        const label = `${star}Semana ${w.semana_iso} (${w.anio})${rangeShort ? " · " + rangeShort : ""}`;
        const selected = w.id === state.currentWeekId ? " selected" : "";
        return `<option value="${escapeHtml(w.id)}"${selected}>${escapeHtml(label)}</option>`;
      })
      .join("");

    if (dom.historyCountBadge) {
      dom.historyCountBadge.textContent = String(weeks.length);
    }

    const idx = weeks.findIndex((w) => w.id === state.currentWeekId);
    // weeks are sorted newest-first (0 = newest, length-1 = oldest)
    // Anterior = older week (idx + 1), Siguiente = newer week (idx - 1)
    dom.btnPrevWeek.disabled = idx < 0 || idx >= weeks.length - 1;
    dom.btnNextWeek.disabled = idx <= 0;
  }

  function renderSourceStatus() {
    if (!dom.dataSourcePill) return;
    if (state.sourceMode === "embedded") {
      dom.dataSourcePill.textContent = "Copia local";
      dom.dataSourcePill.classList.remove("hidden");
    } else if (state.sourceMode === "cache") {
      dom.dataSourcePill.textContent = "Offline (caché)";
      dom.dataSourcePill.classList.remove("hidden");
    } else {
      dom.dataSourcePill.classList.add("hidden");
    }
  }

  function renderHero(week) {
    const latestId = state.data ? state.data.semana_actual_id : null;
    const isLatest = week.id === latestId;
    const badges = Array.isArray(week.badges) ? week.badges : [];
    const totalCost = week.lista_compra ? formatEuro(week.lista_compra.total_estimado, week.lista_compra.total_estimado_texto) : "";

    const metaParts = [];
    if (week.comensales_texto) metaParts.push("👥 " + week.comensales_texto);
    if (week.equipamiento_resumen) metaParts.push("🍳 " + week.equipamiento_resumen);
    if (week.ubicacion_resumen) metaParts.push("📍 " + week.ubicacion_resumen);

    const badgeItems = badges.slice();
    if (totalCost && !badgeItems.some((b) => b.includes("€"))) {
      badgeItems.push("🛒 " + totalCost);
    }

    dom.weekHero.innerHTML = `
      <div class="week-hero-top">
        <h1>🥗 ${escapeHtml(week.titulo || ("Semana " + week.semana_iso + " · " + week.anio))}</h1>
        ${isLatest ? '<span class="hero-latest-chip">★ Semana actual</span>' : '<span class="hero-latest-chip">🗂️ Archivo histórico</span>'}
      </div>
      ${week.subtitulo || week.rango_legible ? `<p class="week-hero-sub">${escapeHtml(week.subtitulo || week.rango_legible)}</p>` : ""}
      ${metaParts.length ? `<p class="week-hero-meta">${escapeHtml(metaParts.join(" · "))}</p>` : ""}
      ${week.criterios_resumen ? `<p class="week-hero-meta">🛡️ ${escapeHtml(week.criterios_resumen)}</p>` : ""}
      ${badgeItems.length ? `<div class="badge-bar">${badgeItems.map((b) => `<span class="hero-badge">${escapeHtml(b)}</span>`).join("")}</div>` : ""}
    `;
  }

  function updateShoppingTabBadge(week) {
    if (!dom.tabCompraBadge) return;
    const stats = getShopStats(week);
    if (stats.total === 0) {
      dom.tabCompraBadge.textContent = "0/0";
      dom.tabCompraBadge.classList.remove("all-done");
      return;
    }
    dom.tabCompraBadge.textContent = `${stats.pending}/${stats.total}`;
    dom.tabCompraBadge.classList.toggle("all-done", stats.pending === 0);
    dom.tabCompraBadge.title = `${stats.pending} pendientes de ${stats.total} artículos`;
  }

  function renderFooterMeta() {
    if (!dom.footerMeta || !state.data) return;
    const total = state.data.total_semanas || getWeeks().length;
    const gen = state.data.generado_en ? String(state.data.generado_en).slice(0, 10) : "";
    dom.footerMeta.textContent = `Historial disponible: ${total} semanas${gen ? " · Actualizado: " + gen : ""}`;
  }

  /* ------------------------------------------------------------------ */
  /* Rendering: View 1 — Weekly Menu                                    */
  /* ------------------------------------------------------------------ */

  function renderMacrosBar(macros) {
    if (!macros || typeof macros !== "object") return "";
    const parts = [];
    if (typeof macros.kcal === "number") {
      parts.push(`<span class="macro-chip">🔥 <strong>~${escapeHtml(Math.round(macros.kcal))} kcal</strong></span>`);
    }
    if (typeof macros.prot_g === "number") {
      parts.push(`<span class="macro-chip">💪 Prot: <strong>${escapeHtml(formatNumberEs(macros.prot_g, 1))} g</strong></span>`);
    }
    if (typeof macros.hc_g === "number") {
      parts.push(`<span class="macro-chip">🌾 HC: <strong>${escapeHtml(formatNumberEs(macros.hc_g, 1))} g</strong></span>`);
    }
    if (typeof macros.grasas_g === "number") {
      parts.push(`<span class="macro-chip">🫒 Grasas: <strong>${escapeHtml(formatNumberEs(macros.grasas_g, 1))} g</strong></span>`);
    }
    if (typeof macros.sat_g === "number") {
      const satClass = getSatPillClass(macros.sat_g, macros.semaforo);
      parts.push(`<span class="macro-sat ${satClass}">🛡️ Sat: ${escapeHtml(formatNumberEs(macros.sat_g, 1))} g</span>`);
    } else if (macros.semaforo) {
      const semClass = getSemaforoClass(macros.semaforo);
      parts.push(`<span class="macro-sat ${semClass}">${escapeHtml(getSemaforoLabel(macros.semaforo))}</span>`);
    }

    if (!parts.length && macros.texto) {
      return `<div class="macros-bar"><span class="macro-chip">📊 ${escapeHtml(macros.texto)}</span></div>`;
    }
    if (!parts.length) return "";
    return `<div class="macros-bar">${parts.join("")}</div>`;
  }

  function renderMealCard(toma, fallbackId) {
    const dishId = toma.id || fallbackId;
    const tipoNorm = normalizeText(toma.tipo || "comida");
    const isCena = tipoNorm === "cena";
    const isFree = Boolean(toma.libre);
    const hasDetails = (Array.isArray(toma.ingredientes) && toma.ingredientes.length > 0) ||
                       (Array.isArray(toma.elaboracion) && toma.elaboracion.length > 0);

    let cardClass = "meal-card ";
    if (isFree && !hasDetails) {
      cardClass += "meal-free";
    } else if (/burger|hamburguesa/i.test(toma.titulo || "")) {
      cardClass += "meal-special";
    } else {
      cardClass += isCena ? "meal-cena" : "meal-comida";
    }
    if (state.compactMenu && hasDetails) {
      cardClass += " compact-mode";
    }

    const typePillClass = isFree && !hasDetails ? "pill-slate" : (isCena ? "pill-cena" : "pill-comida");
    const typeLabel = toma.tipo_label || (isCena ? "Cena" : "Comida");
    const emoji = toma.emoji || (isFree ? "🎉" : (isCena ? "🌙" : "🍲"));
    const utensils = Array.isArray(toma.utensilios) ? toma.utensilios : [];
    const ingredients = Array.isArray(toma.ingredientes) ? toma.ingredientes : [];
    const steps = Array.isArray(toma.elaboracion) ? toma.elaboracion : [];
    const hwNotes = Array.isArray(toma.hardware_notas) ? toma.hardware_notas : [];
    const rawAuthor = cleanDisplayText(toma.autor || toma.fuente || "");
    const authorText = rawAuthor.length >= 3 && !/^[a-z]+\)$/.test(rawAuthor) ? rawAuthor : "";
    const adaptText = cleanDisplayText(toma.adaptaciones || "");
    const isNoAdaptNote = /^sin adaptaci/i.test(adaptText);

    const headerBorderClass = hasDetails || toma.adaptaciones || hwNotes.length ? "" : " no-border";

    return `
      <article class="${cardClass}" data-dish-id="${escapeHtml(dishId)}">
        <div class="meal-header${headerBorderClass}">
          <div class="meal-title-group">
            <div class="meal-kicker">
              <span class="pill ${typePillClass}">${escapeHtml(emoji)} ${escapeHtml(typeLabel)}</span>
              ${toma.etiqueta_extra ? `<span class="pill pill-amber">${escapeHtml(toma.etiqueta_extra)}</span>` : ""}
              ${authorText ? `<span class="pill pill-author">👨‍🍳 ${escapeHtml(authorText)}</span>` : ""}
            </div>
            <h3 class="meal-title">${escapeHtml(toma.titulo || "Sin título")}</h3>
            ${(toma.tiempo || utensils.length || toma.nota_libre) ? `
              <div class="meal-meta">
                ${toma.tiempo ? `<span>⏱️ ${escapeHtml(toma.tiempo)}</span>` : ""}
                ${utensils.map((u) => `<span class="pill pill-utensil">🍳 ${escapeHtml(u)}</span>`).join("")}
                ${toma.nota_libre ? `<span>${escapeHtml(toma.nota_libre)}</span>` : ""}
              </div>
            ` : ""}
          </div>
          ${hasDetails ? `
            <button type="button" class="icon-btn btn-toggle-dish" data-toggle-dish="${escapeHtml(dishId)}" aria-label="Mostrar u ocultar receta">
              ${state.compactMenu ? "Ver receta" : "Compactar"}
            </button>
          ` : ""}
        </div>

        ${adaptText ? `
          <div class="adapted-banner">
            <strong>${isNoAdaptNote ? "[RECETA ORIGINAL]" : "[ADAPTADO]"}</strong> ${escapeHtml(adaptText)}
          </div>
        ` : ""}

        ${hwNotes.length ? `
          <div class="hardware-box">
            <strong>⚙️ Notas de equipamiento:</strong>
            <ul>
              ${hwNotes.map((n) => `<li>${escapeHtml(n)}</li>`).join("")}
            </ul>
          </div>
        ` : ""}

        ${hasDetails ? `
          <div class="meal-body-grid">
            <div class="info-block">
              <h4>🛒 Ingredientes</h4>
              ${ingredients.length
                ? `<ul>${ingredients.map((ing) => `<li>${escapeHtml(ing)}</li>`).join("")}</ul>`
                : `<p class="muted-text">Sin ingredientes detallados.</p>`}
            </div>
            <div class="info-block">
              <h4>🍳 Paso a paso</h4>
              ${steps.length
                ? `<ol>${steps.map((st) => `<li>${escapeHtml(st)}</li>`).join("")}</ol>`
                : `<p class="muted-text">Preparación rápida según ingredientes.</p>`}
            </div>
          </div>
        ` : ""}

        ${renderMacrosBar(toma.macros)}
      </article>
    `;
  }

  function renderBasePreparations(week) {
    const preps = Array.isArray(week.preparaciones_base) ? week.preparaciones_base : [];
    if (!preps.length) return "";

    return `
      <section class="prep-base-box" aria-label="Preparaciones base en lote">
        <h2>🍲 Preparaciones Base en Lote (${preps.length})</h2>
        ${preps.map((prep, idx) => {
          const fakeToma = {
            id: prep.id || (week.id + "-base-" + idx),
            tipo: "comida",
            tipo_label: "Base Lote",
            emoji: "🥣",
            titulo: prep.titulo,
            autor: prep.autor,
            utensilios: prep.utensilios,
            tiempo: prep.tiempo,
            adaptaciones: prep.adaptaciones,
            ingredientes: prep.ingredientes,
            elaboracion: prep.elaboracion,
            hardware_notas: prep.hardware_notas,
            macros: null
          };
          return renderMealCard(fakeToma, week.id + "-base-" + idx);
        }).join("")}
      </section>
    `;
  }

  function renderMenuView(week) {
    const days = Array.isArray(week.dias) ? week.dias : [];
    if (!days.length) {
      dom.views.menu.innerHTML = `
        <div class="empty-box">
          <div class="empty-icon">🍽️</div>
          <p>No hay días registrados para esta semana.</p>
        </div>
      `;
      return;
    }

    const dayPills = days
      .map((d, i) => {
        const anchorId = "day-" + (d.id || i);
        const shortName = (d.dia || "Día").slice(0, 3) + (d.fecha ? " " + d.fecha : "");
        return `<a href="#${escapeHtml(anchorId)}" class="day-jump-pill">${d.libre ? "⚪ " : ""}${escapeHtml(shortName)}</a>`;
      })
      .join("");

    const daySections = days
      .map((day, dIdx) => {
        const anchorId = "day-" + (day.id || dIdx);
        const heading = day.titulo_dia || (day.dia + (day.fecha ? " · " + day.fecha : ""));
        const tomas = Array.isArray(day.tomas) ? day.tomas : [];

        let bodyHtml = "";
        if (day.libre && tomas.length === 0) {
          bodyHtml = `
            <article class="meal-card meal-free">
              <div class="meal-header no-border">
                <div class="meal-title-group">
                  <div class="meal-kicker">
                    <span class="pill pill-slate">⚪ Día Libre</span>
                  </div>
                  <h3 class="meal-title">🎉 ${escapeHtml(day.estado || "Comida y cena fuera / sin cocinado")}</h3>
                </div>
              </div>
            </article>
          `;
        } else {
          bodyHtml = tomas
            .map((toma, tIdx) => renderMealCard(toma, `${week.id}-d${dIdx}-t${tIdx}`))
            .join("");
        }

        return `
          <section id="${escapeHtml(anchorId)}" class="day-section">
            <div class="day-section-title">
              <span>📅 ${escapeHtml(heading)}</span>
              ${day.estado ? `<span class="pill ${day.libre ? "pill-slate" : "pill-green"}">${escapeHtml(day.estado)}</span>` : ""}
            </div>
            ${bodyHtml}
          </section>
        `;
      })
      .join("");

    dom.views.menu.innerHTML = `
      <div class="menu-toolbar">
        <div class="day-jump-bar" aria-label="Saltar a un día">${dayPills}</div>
        <button id="btn-toggle-compact" type="button" class="icon-btn">
          ${state.compactMenu ? "📖 Expandir todas las recetas" : "📋 Vista compacta"}
        </button>
      </div>
      ${renderBasePreparations(week)}
      ${daySections}
    `;

    // Wire toolbar & individual toggles
    const btnCompact = document.getElementById("btn-toggle-compact");
    if (btnCompact) {
      btnCompact.addEventListener("click", () => {
        state.compactMenu = !state.compactMenu;
        try {
          localStorage.setItem(COMPACT_STORAGE_KEY, state.compactMenu ? "1" : "0");
        } catch (_e) {
          // ignore
        }
        renderMenuView(getCurrentWeek());
      });
    }

    dom.views.menu.querySelectorAll("[data-toggle-dish]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const card = btn.closest(".meal-card");
        if (!card) return;
        const nowCompact = card.classList.toggle("compact-mode");
        btn.textContent = nowCompact ? "Ver receta" : "Compactar";
      });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Rendering: View 2 — Interactive Shopping List                      */
  /* ------------------------------------------------------------------ */

  function copyPendingToClipboard(week) {
    const items = (week.lista_compra && Array.isArray(week.lista_compra.items))
      ? week.lista_compra.items
      : [];
    const checks = loadShopChecks(week.id);
    const pendingItems = items.filter((item, idx) => !checks[item.id_check || ("item-" + idx)]);

    if (!pendingItems.length) {
      showToast("¡Todo comprado! No quedan artículos pendientes.");
      return;
    }

    const lines = [
      `🛒 Lista de la compra · Semana ${week.semana_iso} (${week.anio})`,
      ""
    ];

    let lastCat = "";
    pendingItems.forEach((item) => {
      const cat = item.categoria || item.grupo || "";
      if (cat && cat !== lastCat) {
        if (lastCat) lines.push("");
        lines.push(`▸ ${cat}`);
        lastCat = cat;
      }
      const idTxt = item.mercadona_id ? ` [ID ${item.mercadona_id}]` : "";
      const qtyTxt = item.cantidad ? ` — ${item.cantidad}` : "";
      const priceTxt = item.precio_texto ? ` (${item.precio_texto})` : "";
      lines.push(`☐ ${item.nombre}${qtyTxt}${idTxt}${priceTxt}`);
    });

    const text = lines.join("\n");

    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard.writeText(text).then(
        () => showToast(`Copiados ${pendingItems.length} artículos pendientes`),
        () => fallbackCopyText(text, pendingItems.length)
      );
    } else {
      fallbackCopyText(text, pendingItems.length);
    }
  }

  function fallbackCopyText(text, count) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      showToast(`Copiados ${count} artículos pendientes`);
    } catch (_e) {
      showToast("No se pudo acceder al portapapeles.");
    }
  }

  function renderShoppingView(week) {
    const lc = week.lista_compra || {};
    const items = Array.isArray(lc.items) ? lc.items : [];
    const stats = getShopStats(week);
    const pct = stats.total > 0 ? Math.round((stats.checked / stats.total) * 100) : 0;
    const totalCostText = formatEuro(lc.total_estimado, lc.total_estimado_texto);
    const subtotales = Array.isArray(lc.subtotales) ? lc.subtotales : [];
    const despensa = Array.isArray(lc.despensa_nota) ? lc.despensa_nota : [];

    // Group items by grupo (or single default group)
    const filteredItems = items
      .map((item, idx) => ({ item, idx, key: item.id_check || ("item-" + idx) }))
      .filter((entry) => {
        if (state.shopFilter === "pending") {
          return !stats.checks[entry.key];
        }
        return true;
      });

    const groupsMap = new Map();
    filteredItems.forEach((entry) => {
      const groupName = entry.item.grupo || entry.item.categoria || "Lista de la compra";
      if (!groupsMap.has(groupName)) {
        groupsMap.set(groupName, []);
      }
      groupsMap.get(groupName).push(entry);
    });

    let listHtml = "";
    if (items.length === 0) {
      listHtml = `
        <div class="empty-box">
          <div class="empty-icon">🛒</div>
          <p>No hay artículos de compra registrados para esta semana.</p>
        </div>
      `;
    } else if (filteredItems.length === 0) {
      listHtml = `
        <div class="empty-box">
          <div class="empty-icon">✅</div>
          <p><strong>¡Lista completada!</strong> Todos los artículos de esta semana están marcados.</p>
          <button type="button" class="btn-secondary" id="btn-show-all-shop">Ver todos (${stats.total})</button>
        </div>
      `;
    } else {
      const groupBlocks = [];
      groupsMap.forEach((entries, groupName) => {
        const rowsHtml = entries
          .map(({ item, key }) => {
            const checked = Boolean(stats.checks[key]);
            const subParts = [];
            if (item.categoria && item.categoria !== groupName) subParts.push(item.categoria);
            if (item.cantidad) subParts.push(item.cantidad);
            if (item.dias_uso) subParts.push(item.dias_uso);
            if (item.notas) subParts.push(item.notas);
            const priceTxt = item.precio_texto || (typeof item.precio_num === "number" ? formatEuro(item.precio_num) : "");

            return `
              <label class="shop-row${checked ? " is-checked" : ""}" data-shop-row="${escapeHtml(key)}">
                <input
                  type="checkbox"
                  class="shop-checkbox"
                  data-check-id="${escapeHtml(key)}"
                  ${checked ? "checked" : ""}
                />
                <span class="shop-item-main">
                  <span class="shop-item-title-line">
                    <span class="shop-item-name">${escapeHtml(item.nombre || "Producto")}</span>
                    ${item.mercadona_id ? `<span class="id-code">ID ${escapeHtml(item.mercadona_id)}</span>` : ""}
                  </span>
                  ${subParts.length ? `<span class="shop-item-sub">${escapeHtml(subParts.join(" · "))}</span>` : ""}
                </span>
                <span class="shop-item-price mono">${escapeHtml(priceTxt)}</span>
              </label>
            `;
          })
          .join("");

        groupBlocks.push(`
          <section class="card shop-group-card">
            <h3 class="shop-group-title">
              <span>${escapeHtml(groupName)}</span>
              <span class="pill pill-slate mono">${entries.length}</span>
            </h3>
            <div class="shop-list">${rowsHtml}</div>
          </section>
        `);
      });
      listHtml = groupBlocks.join("");
    }

    dom.views.compra.innerHTML = `
      <section class="card shop-summary-card">
        <div class="shop-top-row">
          <h2>🛒 Lista de la Compra · Semana ${escapeHtml(week.semana_iso)}</h2>
          <span class="shop-total-pill mono">${escapeHtml(totalCostText)}</span>
        </div>

        <div class="shop-progress-wrap">
          <div class="shop-progress-meta">
            <span>${stats.checked} / ${stats.total} comprados</span>
            <span class="mono">${pct}%</span>
          </div>
          <div class="progress-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-fill" style="width: ${pct}%"></div>
          </div>
        </div>

        ${subtotales.length ? `
          <div class="shop-subtotals">
            ${subtotales.map((st) => `<span class="pill pill-slate">${escapeHtml(st.label)}: <strong>${escapeHtml(formatEuro(st.importe, st.texto))}</strong></span>`).join("")}
          </div>
        ` : ""}

        <div class="shop-controls-row">
          <div class="segmented" role="group" aria-label="Filtrar lista de la compra">
            <button type="button" class="seg-btn${state.shopFilter === "all" ? " active" : ""}" data-shop-filter="all">Todos (${stats.total})</button>
            <button type="button" class="seg-btn${state.shopFilter === "pending" ? " active" : ""}" data-shop-filter="pending">Pendientes (${stats.pending})</button>
          </div>

          <div class="shop-action-btns">
            <button type="button" id="btn-copy-pending" class="btn-primary">📋 Copiar pendientes</button>
            <button type="button" id="btn-reset-shop" class="btn-secondary">↺ Reiniciar lista</button>
          </div>
        </div>
      </section>

      ${listHtml}

      ${despensa.length ? `
        <section class="despensa-box">
          <h3>🧂 Básicos de despensa / en casa (0,00 €)</h3>
          <ul>${despensa.map((d) => `<li>${escapeHtml(d)}</li>`).join("")}</ul>
        </section>
      ` : ""}
    `;

    // Wire events
    dom.views.compra.querySelectorAll("[data-shop-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.shopFilter = btn.getAttribute("data-shop-filter") || "all";
        renderShoppingView(getCurrentWeek());
      });
    });

    const btnShowAll = document.getElementById("btn-show-all-shop");
    if (btnShowAll) {
      btnShowAll.addEventListener("click", () => {
        state.shopFilter = "all";
        renderShoppingView(getCurrentWeek());
      });
    }

    const btnCopy = document.getElementById("btn-copy-pending");
    if (btnCopy) {
      btnCopy.addEventListener("click", () => copyPendingToClipboard(getCurrentWeek()));
    }

    const btnReset = document.getElementById("btn-reset-shop");
    if (btnReset) {
      btnReset.addEventListener("click", () => openConfirmReset());
    }

    dom.views.compra.querySelectorAll(".shop-checkbox").forEach((cb) => {
      cb.addEventListener("change", () => {
        const activeWeek = getCurrentWeek();
        if (!activeWeek) return;
        const key = cb.getAttribute("data-check-id");
        const checks = loadShopChecks(activeWeek.id);
        if (cb.checked) {
          checks[key] = true;
        } else {
          delete checks[key];
        }
        saveShopChecks(activeWeek.id, checks);
        updateShoppingTabBadge(activeWeek);
        renderShoppingView(activeWeek);
      });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Rendering: View 3 — Aprovechamiento & Stock Propio                 */
  /* ------------------------------------------------------------------ */

  function renderAprovechamientoView(week) {
    const stock = Array.isArray(week.stock_propio) ? week.stock_propio : [];
    const matrix = Array.isArray(week.aprovechamiento) ? week.aprovechamiento : [];

    const stockHtml = stock.length ? `
      <section class="card" style="background: var(--stock-bg); border-color: var(--stock-border);">
        <h2>📦 Stock Propio Aprovechado (0,00 €)</h2>
        <p class="muted-text" style="margin-top:4px;">Ingredientes ya disponibles en casa integrados en esta semana.</p>
        <div class="stock-grid">
          ${stock.map((s) => `
            <div class="stock-card">
              <div class="stock-emoji" aria-hidden="true">${escapeHtml(s.emoji || "📦")}</div>
              <div class="stock-body">
                <strong>${escapeHtml(cleanDisplayText(s.item) || "En casa")}</strong>
                ${s.detalle ? `<span>${escapeHtml(cleanDisplayText(s.detalle))}</span>` : ""}
              </div>
            </div>
          `).join("")}
        </div>
      </section>
    ` : "";

    const matrixHtml = matrix.length ? `
      <section class="card">
        <h2>🔄 Matriz de Aprovechamiento y Residuo Cero</h2>
        <p class="muted-text" style="margin-top:4px;">Planificación de envases y formatos para liquidar la nevera sin desperdicio.</p>

        <table class="data-table">
          <thead>
            <tr>
              <th>Bloque / Ingrediente</th>
              <th>Envase</th>
              <th>Días / Tomas</th>
              <th>Aprovechamiento</th>
            </tr>
          </thead>
          <tbody>
            ${matrix.map((row) => `
              <tr>
                <td><strong>${escapeHtml(row.bloque || row.proteina || "—")}</strong></td>
                <td>${escapeHtml(row.envase || "—")}</td>
                <td>${escapeHtml(row.dias || "—")}</td>
                <td>${escapeHtml(row.aprovechamiento || "—")}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>

        <div class="mobile-cards-list">
          ${matrix.map((row) => `
            <div class="mobile-data-card">
              <div class="mobile-data-head">
                <strong>${escapeHtml(row.bloque || row.proteina || "Bloque")}</strong>
                ${row.dias ? `<span class="pill pill-green">${escapeHtml(row.dias)}</span>` : ""}
              </div>
              ${row.envase ? `<div class="mobile-data-row"><strong>Envase:</strong> ${escapeHtml(row.envase)}</div>` : ""}
              ${row.aprovechamiento ? `<div class="mobile-data-row"><strong>Aprovechamiento:</strong> ${escapeHtml(row.aprovechamiento)}</div>` : ""}
            </div>
          `).join("")}
        </div>
      </section>
    ` : "";

    if (!stockHtml && !matrixHtml) {
      dom.views.aprovechamiento.innerHTML = `
        <div class="empty-box">
          <div class="empty-icon">🔄</div>
          <p>Esta semana no incluye tabla separada de stock propio o matriz de aprovechamiento.</p>
        </div>
      `;
      return;
    }

    dom.views.aprovechamiento.innerHTML = stockHtml + matrixHtml;
  }

  /* ------------------------------------------------------------------ */
  /* Rendering: View 4 — Balance LDL                                    */
  /* ------------------------------------------------------------------ */

  function renderBalanceView(week) {
    const rows = Array.isArray(week.balance_diario) ? week.balance_diario : [];
    const nota = week.balance_nota || "Objetivo diario de control lipídico: grasas saturadas por debajo de 18,0 g/día y 0 % queso.";

    if (!rows.length) {
      dom.views.balance.innerHTML = `
        <div class="empty-box">
          <div class="empty-icon">📊</div>
          <p>No hay tabla de balance lipídico registrada para esta semana.</p>
        </div>
      `;
      return;
    }

    function meterMarkup(satNum, semClass) {
      if (typeof satNum !== "number" || !Number.isFinite(satNum)) return "";
      const pct = Math.min(100, Math.max(4, Math.round((satNum / 18) * 100)));
      return `
        <div class="ldl-meter-wrap">
          <div class="ldl-meter"><div class="ldl-meter-fill ${semClass}" style="width:${pct}%"></div></div>
          <span class="mono" style="font-size:0.76rem;">${escapeHtml(formatNumberEs(satNum, 1))} g</span>
        </div>
      `;
    }

    dom.views.balance.innerHTML = `
      <section class="card">
        <h2>📊 Balance Diario y Semáforo Lipídico (&lt;18 g sat/día)</h2>
        <p class="muted-text" style="margin-top:6px;">${escapeHtml(nota)}</p>

        <table class="data-table">
          <thead>
            <tr>
              <th>Día</th>
              <th>Toma</th>
              <th>Ración</th>
              <th>Macros</th>
              <th>Grasas Sat. Día</th>
              <th>Semáforo</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => {
              const semClass = getSemaforoClass(r.semaforo);
              const pillCls = semClass === "verde" ? "pill-green"
                : semClass === "ambar" ? "pill-amber"
                : semClass === "rojo" ? "pill-red"
                : "pill-slate";
              return `
                <tr>
                  <td><strong>${escapeHtml(r.dia || "—")}</strong></td>
                  <td>${escapeHtml(r.toma || "—")}</td>
                  <td>${escapeHtml(r.racion || "—")}</td>
                  <td>${escapeHtml(r.macros_texto || "—")}</td>
                  <td>
                    <div>${escapeHtml(r.total_sat_dia || "—")}</div>
                    ${meterMarkup(r.sat_num, semClass)}
                  </td>
                  <td><span class="pill ${pillCls}">${escapeHtml(getSemaforoLabel(r.semaforo))}</span></td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>

        <div class="mobile-cards-list">
          ${rows.map((r) => {
            const semClass = getSemaforoClass(r.semaforo);
            const pillCls = semClass === "verde" ? "pill-green"
              : semClass === "ambar" ? "pill-amber"
              : semClass === "rojo" ? "pill-red"
              : "pill-slate";
            return `
              <div class="mobile-data-card">
                <div class="mobile-data-head">
                  <strong>${escapeHtml(r.dia || "Día")}${r.toma ? " · " + escapeHtml(r.toma) : ""}</strong>
                  <span class="pill ${pillCls}">${escapeHtml(getSemaforoLabel(r.semaforo))}</span>
                </div>
                ${r.racion ? `<div class="mobile-data-row"><strong>Ración:</strong> ${escapeHtml(r.racion)}</div>` : ""}
                ${r.macros_texto ? `<div class="mobile-data-row"><strong>Macros:</strong> ${escapeHtml(r.macros_texto)}</div>` : ""}
                ${r.total_sat_dia ? `<div class="mobile-data-row"><strong>Sat. día:</strong> ${escapeHtml(r.total_sat_dia)}</div>` : ""}
                ${meterMarkup(r.sat_num, semClass)}
              </div>
            `;
          }).join("")}
        </div>
      </section>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* Rendering: View 5 — Global History Search                          */
  /* ------------------------------------------------------------------ */

  function renderSearchFilters() {
    const baseFilters = [
      { id: "all", label: "Todos" },
      { id: "Airfryer", label: "Airfryer" },
      { id: "Sartén", label: "Sartén" },
      { id: "Mambo", label: "Mambo" },
      { id: "Microondas", label: "Microondas" },
      { id: "comida", label: "Comida" },
      { id: "cena", label: "Cena" }
    ];

    // Also include any extra utensil from dataset if not already listed
    const extraUtensils = (state.data && Array.isArray(state.data.utensilios_disponibles))
      ? state.data.utensilios_disponibles
      : [];
    extraUtensils.forEach((u) => {
      if (!u || /^sin cocci/i.test(u)) return;
      const exists = baseFilters.some((f) => normalizeText(f.id) === normalizeText(u));
      if (!exists) {
        baseFilters.splice(baseFilters.length - 2, 0, { id: u, label: u });
      }
    });

    dom.searchFilterPills.innerHTML = baseFilters
      .map((f) => {
        const active = state.searchFilter === f.id ? " active" : "";
        return `<button type="button" class="filter-pill${active}" data-search-filter="${escapeHtml(f.id)}">${escapeHtml(f.label)}</button>`;
      })
      .join("");

    dom.searchFilterPills.querySelectorAll(".filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.searchFilter = btn.getAttribute("data-search-filter") || "all";
        renderSearchFilters();
        renderSearchResults();
      });
    });
  }

  function findMatchingSnippet(entry, tokens) {
    if (!tokens.length) {
      if (entry.ingredientes.length) {
        return entry.ingredientes.slice(0, 3).join(" · ");
      }
      return entry.weekRange || "";
    }
    for (let i = 0; i < entry.ingredientes.length; i++) {
      const ingNorm = normalizeText(entry.ingredientes[i]);
      if (tokens.some((tok) => ingNorm.includes(tok))) {
        return "Ingrediente: " + entry.ingredientes[i];
      }
    }
    if (entry.ingredientes.length) {
      return entry.ingredientes.slice(0, 2).join(" · ");
    }
    return entry.weekRange || "";
  }

  function renderSearchResults() {
    const rawQuery = state.searchQuery || "";
    const normQuery = normalizeText(rawQuery);
    const tokens = normQuery ? normQuery.split(" ").filter(Boolean) : [];
    const flt = state.searchFilter;
    const fltNorm = normalizeText(flt);

    if (dom.btnClearSearch) {
      dom.btnClearSearch.classList.toggle("hidden", !rawQuery);
    }

    const matches = state.searchIndex.filter((entry) => {
      if (flt !== "all") {
        if (flt === "comida" || flt === "cena") {
          if (entry.tipo !== flt) return false;
        } else {
          const hasUtensil = entry.utensiliosNorm.some((u) => u.includes(fltNorm)) ||
                             entry.haystack.includes(fltNorm);
          if (!hasUtensil) return false;
        }
      }
      if (tokens.length) {
        for (let i = 0; i < tokens.length; i++) {
          if (!entry.haystack.includes(tokens[i])) return false;
        }
      }
      return true;
    });

    const distinctWeeks = new Set(matches.map((m) => m.weekId)).size;
    dom.searchSummary.textContent = `${matches.length} ${matches.length === 1 ? "plato encontrado" : "platos encontrados"} en ${distinctWeeks} ${distinctWeeks === 1 ? "semana" : "semanas"}`;

    if (!matches.length) {
      dom.searchResults.innerHTML = `
        <div class="empty-box" style="grid-column: 1 / -1;">
          <div class="empty-icon">🔎</div>
          <p>No se encontraron platos para <strong>${escapeHtml(rawQuery || flt)}</strong>.</p>
          <p class="muted-text">Prueba con otro ingrediente (p. ej. salmón, pollo, bacalao, garbanzos) o cambia el filtro.</p>
        </div>
      `;
      return;
    }

    dom.searchResults.innerHTML = matches
      .map((entry) => {
        const snippet = findMatchingSnippet(entry, tokens);
        const typeCls = entry.tipo === "cena" ? "pill-cena" : "pill-comida";
        const cardTipoCls = entry.tipo === "cena" ? " tipo-cena" : "";
        const satBadge = typeof entry.sat_g === "number"
          ? `<span class="macro-sat ${getSatPillClass(entry.sat_g, entry.semaforo)}">🛡️ ${escapeHtml(formatNumberEs(entry.sat_g, 1))} g sat</span>`
          : "";

        return `
          <button
            type="button"
            class="search-result-card${cardTipoCls}"
            data-jump-week="${escapeHtml(entry.weekId)}"
            data-jump-dish="${escapeHtml(entry.dishId)}"
          >
            <div class="sr-top">
              <span class="pill pill-green">${escapeHtml(entry.weekLabel)}</span>
              <span class="pill ${typeCls}">${escapeHtml(entry.emoji)} ${escapeHtml(entry.dayLabel)} · ${escapeHtml(entry.tipoLabel)}</span>
            </div>
            <div class="sr-title">${highlightMatch(entry.titulo, rawQuery)}</div>
            ${snippet ? `<div class="sr-snippet">${highlightMatch(snippet, rawQuery)}</div>` : ""}
            <div class="meal-badges">
              ${entry.autor ? `<span class="pill pill-author">👨‍🍳 ${escapeHtml(entry.autor)}</span>` : ""}
              ${entry.utensilios.map((u) => `<span class="pill pill-utensil">🍳 ${escapeHtml(u)}</span>`).join("")}
              ${satBadge}
            </div>
          </button>
        `;
      })
      .join("");

    dom.searchResults.querySelectorAll("[data-jump-week]").forEach((card) => {
      card.addEventListener("click", () => {
        const weekId = card.getAttribute("data-jump-week");
        const dishId = card.getAttribute("data-jump-dish");
        jumpToWeekDish(weekId, dishId);
      });
    });
  }

  function jumpToWeekDish(weekId, dishId) {
    if (weekId && weekId !== state.currentWeekId) {
      selectWeek(weekId, true);
    }
    setActiveView("menu");

    requestAnimationFrame(() => {
      const target = dom.views.menu.querySelector(`[data-dish-id="${CSS.escape ? CSS.escape(dishId) : dishId}"]`);
      if (!target) return;
      target.classList.remove("compact-mode");
      const toggleBtn = target.querySelector("[data-toggle-dish]");
      if (toggleBtn) toggleBtn.textContent = "Compactar";

      target.scrollIntoView({ behavior: "smooth", block: "center" });
      target.classList.remove("dish-highlight");
      void target.offsetWidth; // restart animation
      target.classList.add("dish-highlight");
      setTimeout(() => target.classList.remove("dish-highlight"), 3500);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Rendering: Historial Drawer                                        */
  /* ------------------------------------------------------------------ */

  function renderHistoryDrawer() {
    const weeks = getWeeks();
    const latestId = state.data ? state.data.semana_actual_id : null;
    if (dom.historyDrawerSub) {
      dom.historyDrawerSub.textContent = `${weeks.length} semanas disponibles (más reciente primero)`;
    }

    dom.historyList.innerHTML = weeks
      .map((w) => {
        const isCurrent = w.id === state.currentWeekId;
        const isLatest = w.id === latestId;
        const shopStats = getShopStats(w);
        const totalCost = w.lista_compra ? formatEuro(w.lista_compra.total_estimado, w.lista_compra.total_estimado_texto) : "";
        const utensils = Array.isArray(w.utensilios) ? w.utensilios : [];

        return `
          <button type="button" class="history-card${isCurrent ? " is-selected" : ""}" data-history-week="${escapeHtml(w.id)}">
            <div class="history-card-top">
              <span class="history-card-title">Semana ${escapeHtml(w.semana_iso)} · ${escapeHtml(w.anio)}</span>
              <div class="meal-badges">
                ${isLatest ? '<span class="pill pill-green">★ Actual</span>' : ""}
                ${isCurrent ? '<span class="pill pill-cena">Viendo</span>' : ""}
              </div>
            </div>
            <div class="muted-text">${escapeHtml(shortWeekRange(w))}</div>
            <div class="history-card-meta">
              ${w.comensales_texto ? `<span>👥 ${escapeHtml(w.comensales_texto)}</span>` : ""}
              ${typeof w.total_platos === "number" ? `<span>🍽️ ${w.total_platos} platos</span>` : ""}
              ${totalCost ? `<span>🛒 ${escapeHtml(totalCost)}</span>` : ""}
              ${shopStats.checked > 0 ? `<span>✅ ${shopStats.checked}/${shopStats.total}</span>` : ""}
            </div>
            ${utensils.length ? `
              <div class="meal-badges">
                ${utensils.map((u) => `<span class="pill pill-utensil">🍳 ${escapeHtml(u)}</span>`).join("")}
              </div>
            ` : ""}
          </button>
        `;
      })
      .join("");

    dom.historyList.querySelectorAll("[data-history-week]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const weekId = btn.getAttribute("data-history-week");
        closeHistoryDrawer();
        selectWeek(weekId, true);
        if (state.activeView === "buscar") {
          setActiveView("menu");
        }
      });
    });
  }

  function openHistoryDrawer() {
    renderHistoryDrawer();
    dom.historyBackdrop.classList.remove("hidden");
    dom.historyBackdrop.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    if (dom.btnCloseHistory) dom.btnCloseHistory.focus();
  }

  function closeHistoryDrawer() {
    dom.historyBackdrop.classList.add("hidden");
    dom.historyBackdrop.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  }

  /* ------------------------------------------------------------------ */
  /* Confirm Reset Modal                                                */
  /* ------------------------------------------------------------------ */

  function openConfirmReset() {
    dom.confirmBackdrop.classList.remove("hidden");
    dom.confirmBackdrop.setAttribute("aria-hidden", "false");
    if (dom.btnConfirmCancel) dom.btnConfirmCancel.focus();
  }

  function closeConfirmReset() {
    dom.confirmBackdrop.classList.add("hidden");
    dom.confirmBackdrop.setAttribute("aria-hidden", "true");
  }

  /* ------------------------------------------------------------------ */
  /* Navigation & View Switching                                        */
  /* ------------------------------------------------------------------ */

  function setActiveView(viewName) {
    const target = VALID_VIEWS.includes(viewName) ? viewName : "menu";
    state.activeView = target;

    dom.tabButtons.forEach((btn) => {
      const isMatch = btn.getAttribute("data-view") === target;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-selected", isMatch ? "true" : "false");
    });

    VALID_VIEWS.forEach((v) => {
      const el = dom.views[v];
      if (el) el.classList.toggle("hidden", v !== target);
    });

    if (target === "buscar") {
      renderSearchResults();
      if (dom.searchInput) {
        requestAnimationFrame(() => dom.searchInput.focus());
      }
    }
  }

  function selectWeek(weekId, pushHistory) {
    const found = getWeekById(weekId) || getWeeks()[0];
    if (!found) return;
    state.currentWeekId = found.id;
    syncHashWithWeek(found.id, Boolean(pushHistory));

    renderWeekSelector();
    renderHero(found);
    updateShoppingTabBadge(found);
    renderMenuView(found);
    renderShoppingView(found);
    renderAprovechamientoView(found);
    renderBalanceView(found);
    document.title = `Semana ${found.semana_iso} (${found.anio}) · Starky Menús`;
  }

  function stepWeek(deltaOlder) {
    const weeks = getWeeks();
    const idx = weeks.findIndex((w) => w.id === state.currentWeekId);
    if (idx < 0) return;
    const nextIdx = idx + deltaOlder;
    if (nextIdx >= 0 && nextIdx < weeks.length) {
      selectWeek(weeks[nextIdx].id, true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Event Binding & Initialization                                     */
  /* ------------------------------------------------------------------ */

  function bindEvents() {
    if (dom.brandHome) {
      dom.brandHome.addEventListener("click", (ev) => {
        ev.preventDefault();
        const latestId = state.data ? state.data.semana_actual_id : null;
        if (latestId) selectWeek(latestId, true);
        setActiveView("menu");
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }

    if (dom.btnTheme) {
      dom.btnTheme.addEventListener("click", () => {
        const next = getEffectiveTheme() === "dark" ? "light" : "dark";
        applyTheme(next, true);
      });
    }

    if (dom.btnOpenSearch) {
      dom.btnOpenSearch.addEventListener("click", () => {
        setActiveView("buscar");
      });
    }

    if (dom.btnOpenHistory) {
      dom.btnOpenHistory.addEventListener("click", openHistoryDrawer);
    }

    if (dom.btnCloseHistory) {
      dom.btnCloseHistory.addEventListener("click", closeHistoryDrawer);
    }

    if (dom.historyBackdrop) {
      dom.historyBackdrop.addEventListener("click", (ev) => {
        if (ev.target === dom.historyBackdrop) closeHistoryDrawer();
      });
    }

    if (dom.btnConfirmCancel) {
      dom.btnConfirmCancel.addEventListener("click", closeConfirmReset);
    }

    if (dom.confirmBackdrop) {
      dom.confirmBackdrop.addEventListener("click", (ev) => {
        if (ev.target === dom.confirmBackdrop) closeConfirmReset();
      });
    }

    if (dom.btnConfirmOk) {
      dom.btnConfirmOk.addEventListener("click", () => {
        const week = getCurrentWeek();
        if (week) {
          clearShopChecks(week.id);
          updateShoppingTabBadge(week);
          renderShoppingView(week);
          showToast("Lista de la compra reiniciada");
        }
        closeConfirmReset();
      });
    }

    if (dom.btnPrevWeek) {
      dom.btnPrevWeek.addEventListener("click", () => stepWeek(1));
    }

    if (dom.btnNextWeek) {
      dom.btnNextWeek.addEventListener("click", () => stepWeek(-1));
    }

    if (dom.weekSelect) {
      dom.weekSelect.addEventListener("change", () => {
        selectWeek(dom.weekSelect.value, true);
      });
    }

    dom.tabButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const view = btn.getAttribute("data-view");
        setActiveView(view);
      });
    });

    if (dom.searchInput) {
      dom.searchInput.addEventListener("input", () => {
        state.searchQuery = dom.searchInput.value;
        renderSearchResults();
      });
    }

    if (dom.btnClearSearch) {
      dom.btnClearSearch.addEventListener("click", () => {
        state.searchQuery = "";
        if (dom.searchInput) {
          dom.searchInput.value = "";
          dom.searchInput.focus();
        }
        renderSearchResults();
      });
    }

    window.addEventListener("hashchange", () => {
      const fromHash = parseWeekFromHash();
      if (fromHash && getWeekById(fromHash) && fromHash !== state.currentWeekId) {
        selectWeek(fromHash, false);
      }
    });

    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        if (!dom.confirmBackdrop.classList.contains("hidden")) {
          closeConfirmReset();
          return;
        }
        if (!dom.historyBackdrop.classList.contains("hidden")) {
          closeHistoryDrawer();
          return;
        }
      }
      if (ev.key === "/" && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        const tag = (document.activeElement && document.activeElement.tagName || "").toUpperCase();
        if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
          ev.preventDefault();
          setActiveView("buscar");
        }
      }
    });
  }

  function showLoadingState(message) {
    dom.appContent.classList.add("hidden");
    dom.statePanel.classList.remove("hidden");
    dom.statePanel.innerHTML = `
      <div class="empty-icon">🥗</div>
      <h2>${escapeHtml(message)}</h2>
    `;
  }

  function showErrorState(err) {
    dom.appContent.classList.add("hidden");
    dom.statePanel.classList.remove("hidden");
    dom.statePanel.innerHTML = `
      <div class="empty-icon">⚠️</div>
      <h2>No se pudo cargar el recetario</h2>
      <p class="muted-text">${escapeHtml(err && err.message ? err.message : "Error inesperado al cargar los datos.")}</p>
      <button type="button" id="btn-retry-load" class="btn-primary">🔄 Reintentar</button>
    `;
    const btn = document.getElementById("btn-retry-load");
    if (btn) btn.addEventListener("click", () => bootstrap());
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator && (window.location.protocol === "https:" || window.location.protocol === "http:")) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {
          // ignore SW registration errors in local dev
        });
      });
    }
  }

  async function bootstrap() {
    showLoadingState("Cargando menús semanales...");
    try {
      const data = await loadMenuData();
      state.data = data;
      try {
        state.compactMenu = localStorage.getItem(COMPACT_STORAGE_KEY) === "1";
      } catch (_e) {
        state.compactMenu = false;
      }

      buildSearchIndex();
      renderSourceStatus();
      renderSearchFilters();
      renderFooterMeta();

      const hashWeek = parseWeekFromHash();
      const initialWeek = (hashWeek && getWeekById(hashWeek))
        ? hashWeek
        : (data.semana_actual_id && getWeekById(data.semana_actual_id))
          ? data.semana_actual_id
          : data.semanas[0].id;

      dom.statePanel.classList.add("hidden");
      dom.appContent.classList.remove("hidden");
      selectWeek(initialWeek, false);
      setActiveView("menu");
    } catch (err) {
      showErrorState(err);
    }
  }

  initTheme();
  bindEvents();
  registerServiceWorker();
  bootstrap();
})();
