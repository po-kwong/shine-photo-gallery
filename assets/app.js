(function () {
  "use strict";

  const CONFIG = window.GALLERY_CONFIG || {};

  const FOCUS_CATEGORY = CONFIG.focusCategory || "焦點活動";
  const REVIEW_CATEGORY = CONFIG.reviewCategory || "活動回顧";
  const LEGACY_REVIEW_CATEGORY = "尚回憶";

  const categories = Array.isArray(CONFIG.categories) && CONFIG.categories.length
    ? CONFIG.categories
    : [FOCUS_CATEGORY, REVIEW_CATEGORY];

  const state = {
    albums: [],
    photos: [],
    mode: "albums",
    activeCategory: FOCUS_CATEGORY,
    sortBy: "newest",
    currentAlbum: null,
    returnCategory: FOCUS_CATEGORY
  };

  const API_TIMEOUT_MS = 20000;
  const CACHE_HEDGE_MS = 2500;
  const ALBUM_STORE_KEY = "shine-gallery:albums";

  // 相片縮圖：Google 圖片伺服器按闊度即時縮圖（-rw＝WebP）。
  // widths＝提供給瀏覽器揀的闊度；sizes＝圖片在版面上實際顯示的闊度。
  const IMAGE_HOST = "https://lh3.googleusercontent.com/d/";
  const IMAGE_SETS = {
    feature: { widths: [480, 800, 1200], sizes: "(max-width: 900px) calc(100vw - 96px), 640px" },
    masthead: { widths: [480, 800, 1200], sizes: "(max-width: 900px) calc(100vw - 72px), 580px" },
    card: { widths: [320, 480, 640, 960], sizes: "(max-width: 600px) calc(100vw - 60px), (max-width: 900px) calc(50vw - 60px), 390px" },
    tile: { widths: [320, 480, 640, 960], sizes: "(max-width: 600px) calc(50vw - 36px), (max-width: 900px) calc(50vw - 53px), 390px" }
  };

  let els = {};

  function init() {
    const params = new URLSearchParams(window.location.search);
    const requestedCategory = normalizeCategory(params.get("category") || "");
    const albumId = params.get("album");
    const fromCategory = normalizeCategory(params.get("from") || "");

    if (requestedCategory && categories.includes(requestedCategory)) {
      state.activeCategory = requestedCategory;
    }

    if (fromCategory && categories.includes(fromCategory)) {
      state.returnCategory = fromCategory;
    } else {
      state.returnCategory = state.activeCategory;
    }

    cacheElements();
    applyConfigText();
    renderBrandMark();
    renderNav();
    bindEvents();

    if (albumId) {
      loadAlbum(albumId);
    } else {
      loadAlbums();
    }
  }

  function cacheElements() {
    els = {
      brandMark: document.getElementById("brandMark"),
      schoolZh: document.getElementById("schoolZh"),
      schoolEn: document.getElementById("schoolEn"),
      siteSubtitle: document.getElementById("siteSubtitle"),
      footerSchool: document.getElementById("footerSchool"),
      footerText: document.getElementById("footerText"),
      siteNav: document.getElementById("siteNav"),

      searchInput: document.getElementById("searchInput"),
      sortSelect: document.getElementById("sortSelect"),
      metaLine: document.getElementById("metaLine"),
      status: document.getElementById("status"),

      featureSection: document.querySelector(".feature-section"),
      moreSection: document.querySelector(".more-section"),
      featuredArea: document.getElementById("featuredArea"),
      albumGrid: document.getElementById("albumGrid"),

      homeHero: document.getElementById("homeHero"),
      galleryControls: document.getElementById("galleryControls"),
      homeView: document.getElementById("homeView"),
      albumView: document.getElementById("albumView"),

      backBtn: document.getElementById("backBtn"),
      albumMasthead: document.getElementById("albumMasthead"),
      photoStatus: document.getElementById("photoStatus"),
      photoGrid: document.getElementById("photoGrid")
    };
  }

  function applyConfigText() {
    document.title = CONFIG.siteTitle || "尚片集";
    setText(els.schoolZh, CONFIG.schoolNameZh || "香海正覺蓮社佛教普光學校");
    setText(els.schoolEn, CONFIG.schoolNameEn || "HHCLKA Buddhist Po Kwong School");
    setText(els.siteSubtitle, CONFIG.siteSubtitle || "記錄學生的學習歷程，見證每一次參與、嘗試與進步。");
    setText(els.footerSchool, CONFIG.schoolNameZh || "香海正覺蓮社佛教普光學校");
    setText(els.footerText, CONFIG.footerText || CONFIG.schoolNameEn || "HHCLKA Buddhist Po Kwong School");
  }

  function renderBrandMark() {
    if (!els.brandMark) return;

    if (CONFIG.logoUrl) {
      // 校徽旁邊已有校名文字，圖片屬裝飾（alt 留空）；width／height 讓瀏覽器預留位置。
      els.brandMark.innerHTML = `<img src="${escapeAttr(CONFIG.logoUrl)}" alt="" width="50" height="48" decoding="async" />`;
      return;
    }

    els.brandMark.textContent = "尚";
  }

  function renderNav() {
    if (!els.siteNav) return;

    els.siteNav.innerHTML = categories.map(function (category) {
      const activeClass = category === state.activeCategory ? " is-active" : "";
      const href = `./?category=${encodeURIComponent(category)}`;

      return `<a class="nav-link${activeClass}" href="${escapeAttr(href)}" data-category="${escapeAttr(category)}"${category === state.activeCategory ? ' aria-current="page"' : ''}>${escapeHtml(category)}</a>`;
    }).join("");
  }

  function bindEvents() {
    if (els.siteNav) {
      els.siteNav.addEventListener("click", function (event) {
        const link = event.target.closest("[data-category]");
        if (!link) return;

        const nextCategory = normalizeCategory(link.dataset.category || FOCUS_CATEGORY);
        if (!categories.includes(nextCategory)) return;

        if (state.mode === "photos") {
          return;
        }

        event.preventDefault();
        state.activeCategory = nextCategory;
        state.returnCategory = nextCategory;
        syncNav();
        renderAlbums();
        updateUrlCategory(nextCategory);
      });
    }

    if (els.searchInput) {
      els.searchInput.addEventListener("input", function () {
        if (state.mode === "albums" && state.activeCategory === REVIEW_CATEGORY) {
          renderAlbums();
        }
      });
    }

    if (els.sortSelect) {
      els.sortSelect.addEventListener("change", function () {
        state.sortBy = els.sortSelect.value || "newest";
        if (state.mode === "albums") {
          renderAlbums();
        }
      });
    }

    // error 事件不會向上冒泡，所以用 capture 一次過監聽所有相片。
    document.addEventListener("error", handleImageError, true);
  }

  function syncNav() {
    document.querySelectorAll("[data-category]").forEach(function (item) {
      const active = normalizeCategory(item.dataset.category || "") === state.activeCategory;
      item.classList.toggle("is-active", active);
      if (active) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    });
  }

  function updateUrlCategory(category) {
    const url = new URL(window.location.href);
    url.searchParams.set("category", category);
    url.searchParams.delete("album");
    url.searchParams.delete("from");
    window.history.replaceState({}, "", url.toString());
  }

  async function loadAlbums() {
    state.mode = "albums";
    state.currentAlbum = null;
    state.photos = [];
    showHomeView();
    renderInitialLoadingState();

    try {
      const data = await getJson("albums");
      if (!data || !data.ok) {
        throw new Error((data && data.error) || "Apps Script API 回傳錯誤");
      }

      state.albums = Array.isArray(data.albums)
        ? data.albums.map(normalizeAlbum).filter(isPublished)
        : [];

      rememberAlbums(state.albums);
      renderAlbums();
    } catch (error) {
      showHomeError(error.message);
    }
  }

  async function loadAlbum(albumId) {
    state.mode = "photos";
    state.photos = [];
    showAlbumView();
    setLoadingStatus(els.photoStatus, "相片載入中", "正在整理相片牆，請稍候...");

    // 由相簿列表入嚟：列表頁已經有呢本相簿嘅名稱、簡介同封面，唔使等 API 就即時顯示頁首。
    // 直接開連結入嚟就冇呢份資料，畫面先顯示 index.html 內預留位置嘅頁首骨架。
    const known = recallAlbum(albumId);
    if (known) {
      state.currentAlbum = normalizeAlbum(known);
      renderAlbumMasthead(state.currentAlbum);
    }

    try {
      const data = await getJson("photos", { albumId: albumId });
      if (!data || !data.ok) {
        throw new Error((data && data.error) || "Apps Script API 回傳錯誤");
      }

      const fresh = normalizeAlbum(data.album || { id: albumId, title: "活動相簿" });
      // 資料同已顯示嘅一樣就唔重畫頁首，避免封面閃一閃。
      const mastheadChanged = !state.currentAlbum || mastheadSignature(state.currentAlbum) !== mastheadSignature(fresh);

      state.currentAlbum = fresh;
      state.returnCategory = state.currentAlbum.category || state.returnCategory || FOCUS_CATEGORY;
      state.photos = Array.isArray(data.photos) ? data.photos : [];

      if (mastheadChanged) renderAlbumMasthead(state.currentAlbum);
      renderPhotos();
      updateMetaLine([state.currentAlbum], state.photos.length);
    } catch (error) {
      renderAlbumMasthead({ title: "未能載入相簿", category: "相簿", description: "" });
      showPhotoError(error.message);
    }
  }

  // 相簿列表資料只存放在這個分頁的 sessionStorage（全部都是網站本身已公開顯示的內容）。
  function rememberAlbums(albums) {
    try {
      window.sessionStorage.setItem(ALBUM_STORE_KEY, JSON.stringify(albums));
    } catch (error) {
      // 私隱模式或儲存空間已滿：略過，相簿頁會照常等 API。
    }
  }

  function recallAlbum(albumId) {
    try {
      const list = JSON.parse(window.sessionStorage.getItem(ALBUM_STORE_KEY) || "[]");
      if (!Array.isArray(list)) return null;
      return list.find(function (album) {
        return album && (album.id === albumId || album.albumId === albumId);
      }) || null;
    } catch (error) {
      return null;
    }
  }

  function mastheadSignature(album) {
    return [album.title, album.category, album.dateText, album.description, album.coverUrl, Number(album.photoCount || 0)].join("\u0001");
  }

  // data-view 由 index.html <head> 內的小段程式在畫面出現前設定（?album= 頁先收起首頁部分），這裡保持同步。
  function showHomeView() {
    document.documentElement.removeAttribute("data-view");
    if (els.homeHero) els.homeHero.hidden = false;
    if (els.homeView) els.homeView.hidden = false;
    if (els.albumView) els.albumView.hidden = true;
  }

  function showAlbumView() {
    document.documentElement.setAttribute("data-view", "album");
    if (els.homeHero) els.homeHero.hidden = true;
    if (els.galleryControls) els.galleryControls.hidden = true;
    if (els.homeView) els.homeView.hidden = true;
    if (els.albumView) els.albumView.hidden = false;
  }

  function renderInitialLoadingState() {
    const isFocus = state.activeCategory === FOCUS_CATEGORY;
    const isReview = state.activeCategory === REVIEW_CATEGORY;

    syncNav();

    if (els.galleryControls) {
      els.galleryControls.hidden = !isReview;
    }

    if (els.featureSection) {
      els.featureSection.hidden = !isFocus;
    }

    if (els.moreSection) {
      els.moreSection.hidden = !isReview;
    }

    const loadingHtml = renderLoadingState(
      "相簿資料載入中",
      "正在整理活動相簿，請稍候…"
    );

    if (isFocus && els.featuredArea) {
      els.featuredArea.innerHTML = loadingHtml;
    }

    if (isReview && els.albumGrid) {
      els.albumGrid.innerHTML = loadingHtml;
    }

    if (els.metaLine) {
      els.metaLine.hidden = true;
      setText(els.metaLine, "");
    }
  }

  function buildApiUrl(action, extra, baseOverride) {
    const params = new URLSearchParams(Object.assign({ action: action }, extra || {}));
    const baseUrl = baseOverride || CONFIG.apiBaseUrl || "./api";
    return baseUrl + (baseUrl.includes("?") ? "&" : "?") + params.toString();
  }

  // 用 fetch 讀 JSON。不帶 cookie（credentials: "omit"）：
  // 瀏覽器同時登入幾個 Google 帳戶時，帶 cookie 的請求會被 Apps Script 轉去 /u/N/ 而失敗。
  function fetchJson(url, timeoutMs) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller
      ? window.setTimeout(function () { controller.abort(); }, timeoutMs || API_TIMEOUT_MS)
      : 0;

    return fetch(url, {
      credentials: "omit",
      redirect: "follow",
      referrerPolicy: "no-referrer",
      signal: controller ? controller.signal : undefined
    }).then(function (response) {
      if (!response.ok) throw new Error("API request failed: " + response.status);
      return response.json();
    }).finally(function () {
      window.clearTimeout(timer);
    });
  }

  // 直接讀原 Apps Script：先 fetch；fetch 失敗而 apiMode 是 "jsonp" 才用舊 JSONP 方式再試。
  function getDirectJson(action, extra) {
    const url = buildApiUrl(action, extra);

    return fetchJson(url).catch(function (error) {
      // 逾時（Apps Script 太慢）就不用再試 JSONP：同一個後台，只會再等多一次。
      const timedOut = error && error.name === "AbortError";
      if (timedOut || (CONFIG.apiMode || "jsonp") !== "jsonp") throw error;
      return jsonp(url);
    });
  }

  // 讀相簿資料：
  // 1. 先讀 Cloudflare 暫存（cacheApiBaseUrl），通常 0.1–0.3 秒有回覆。
  // 2. 暫存 2.5 秒內未回覆（例如第一次開某相簿，Cloudflare 要先問 Apps Script），
  //    或暫存失敗，就同時直接讀 Apps Script；邊個先交到有效資料就用邊個。
  // 3. 兩邊都冇有效資料，先回報錯誤（優先用 Apps Script 回覆的錯誤訊息）。
  function getJson(action, extra) {
    const cacheBase = String(CONFIG.cacheApiBaseUrl || "").trim();
    if (!cacheBase) return getDirectJson(action, extra);

    return new Promise(function (resolve, reject) {
      const outcome = { cache: null, direct: null };
      let settled = false;
      let directStarted = false;

      const hedgeTimer = window.setTimeout(startDirect, Number(CONFIG.cacheHedgeMs) || CACHE_HEDGE_MS);

      function succeed(data) {
        if (settled) return;
        settled = true;
        window.clearTimeout(hedgeTimer);
        resolve(data);
      }

      function record(source, result) {
        outcome[source] = result;
        if (settled) return;

        if (source === "cache" && !directStarted) {
          startDirect();
          return;
        }

        if (!outcome.cache || !outcome.direct) return;

        settled = true;
        const answered = outcome.direct.data || outcome.cache.data;
        if (answered) resolve(answered);
        else reject(outcome.direct.error || outcome.cache.error || new Error("未能讀取相簿資料"));
      }

      function watch(source, promise) {
        promise.then(function (data) {
          if (data && data.ok) succeed(data);
          else record(source, { data: data || null, error: null });
        }, function (error) {
          record(source, { data: null, error: error });
        });
      }

      function startDirect() {
        if (directStarted || settled) return;
        directStarted = true;
        window.clearTimeout(hedgeTimer);
        watch("direct", getDirectJson(action, extra));
      }

      watch("cache", fetchJson(buildApiUrl(action, extra, cacheBase)));
    });
  }

  // 舊 JSONP 讀法：只作最後後備（fetch 讀唔到 Apps Script 時）。
  function jsonp(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      const callback = "jsonp_cb_" + Date.now() + "_" + Math.random().toString(36).slice(2);
      const script = document.createElement("script");
      const separator = url.includes("?") ? "&" : "?";
      const timer = window.setTimeout(function () {
        cleanup();
        reject(new Error("Apps Script JSONP 載入逾時"));
      }, timeoutMs || API_TIMEOUT_MS);

      function cleanup() {
        window.clearTimeout(timer);
        delete window[callback];
        if (script.parentNode) script.parentNode.removeChild(script);
      }

      window[callback] = function (data) {
        cleanup();
        resolve(data);
      };

      script.onerror = function () {
        cleanup();
        reject(new Error("Apps Script JSONP 載入失敗"));
      };

      script.src = url + separator + "callback=" + encodeURIComponent(callback);
      document.body.appendChild(script);
    });
  }

  function normalizeAlbum(album) {
    const dateSource = album.dateText || album.activityDate || album.date || album.eventDateValue || "";
    const normalizedCategory = normalizeCategory(album.category || "");

    return {
      id: String(album.id || album.albumId || "").trim(),
      albumId: String(album.albumId || album.id || "").trim(),
      title: String(album.title || album.name || "未命名相簿").trim(),
      folderId: String(album.folderId || "").trim(),
      category: normalizedCategory || REVIEW_CATEGORY,
      dateText: formatDisplayDate(dateSource),
      rawDate: dateSource,
      description: String(album.description || "").trim(),
      coverUrl: String(album.coverUrl || album.thumbnailUrl || "").trim(),
      photoCount: Number(album.photoCount || album.count || 0),
      latestUpdated: album.latestUpdated || "",
      eventDateValue: Number(album.eventDateValue || 0),
      published: album.published
    };
  }

  function normalizeCategory(value) {
    const text = String(value || "").trim();
    if (!text) return "";
    if (text === LEGACY_REVIEW_CATEGORY) return REVIEW_CATEGORY;
    return text;
  }

  function isPublished(album) {
    if (album.published === undefined || album.published === null || album.published === "") return true;
    return normalizeBoolean(album.published);
  }

  function normalizeBoolean(value) {
    if (value === true) return true;
    if (value === false) return false;
    const text = String(value || "").trim().toUpperCase();
    return text === "TRUE" || text === "YES" || text === "Y" || text === "1" || text === "是";
  }

  function getVisibleAlbums() {
    const keyword = (els.searchInput ? els.searchInput.value : "").trim().toLowerCase();

    const filtered = state.albums.filter(function (album) {
      if (album.category !== state.activeCategory) return false;

      // 焦點活動是首頁主打，不需要搜尋。
      if (state.activeCategory === FOCUS_CATEGORY) return true;

      if (!keyword) return true;

      return [album.title, album.category, album.description, album.dateText]
        .join(" ")
        .toLowerCase()
        .includes(keyword);
    });

    return sortAlbums(filtered, state.sortBy);
  }

  function sortAlbums(list, sortBy) {
    const next = list.slice();

    if (sortBy === "oldest") {
      return next.sort(function (a, b) {
        return getAlbumDateValue(a) - getAlbumDateValue(b) || a.title.localeCompare(b.title, "zh-Hant");
      });
    }

    if (sortBy === "photoCount") {
      return next.sort(function (a, b) {
        return Number(b.photoCount || 0) - Number(a.photoCount || 0) || getAlbumDateValue(b) - getAlbumDateValue(a);
      });
    }

    return next.sort(function (a, b) {
      return getAlbumDateValue(b) - getAlbumDateValue(a) || a.title.localeCompare(b.title, "zh-Hant");
    });
  }

  function getAlbumDateValue(album) {
    if (Number(album.eventDateValue || 0)) return Number(album.eventDateValue);
    return parseDateValue(album.rawDate || album.dateText);
  }

  function renderAlbums() {
    const visible = getVisibleAlbums();
    const isFocus = state.activeCategory === FOCUS_CATEGORY;
    const isReview = state.activeCategory === REVIEW_CATEGORY;

    syncNav();

    if (els.galleryControls) {
      els.galleryControls.hidden = !isReview;
    }

    if (els.featureSection) {
      els.featureSection.hidden = !isFocus;
    }

    if (els.moreSection) {
      els.moreSection.hidden = !isReview;
    }

    if (isFocus) {
      // 「顯示 X 個相簿」狀態列已按 Jason 要求移除；焦點活動直接顯示相簿內容。
      if (els.featuredArea) {
        els.featuredArea.innerHTML = renderFocusAlbums(visible);
      }
    }

    if (isReview) {
      // 「顯示 X 個相簿」狀態列已移除；活動回顧以相簿 grid 及 meta-line 顯示資料。
      if (els.albumGrid) {
        els.albumGrid.innerHTML = visible.length
          ? `<ul class="album-list" role="list">${visible.map(renderAlbumCard).join("")}</ul>`
          : renderEmptyState("未找到相簿", "請嘗試其他搜尋字眼，或稍後再來看看。");
      }
    }

    updateMetaLine(visible);
  }

  function renderFocusAlbums(albums) {
    if (!albums.length) {
      return renderEmptyState("更新中，密切留意", "精彩活動相片陸續整理中，歡迎稍後再來看看。");
    }

    const lead = albums[0];
    const others = albums.slice(1);

    return `
      ${renderFeaturedCard(lead)}
      ${others.length ? `
        <ul class="focus-grid" role="list" aria-label="更多焦點活動">
          ${others.map(renderFocusMiniCard).join("")}
        </ul>
      ` : ""}
    `;
  }

  // 每張卡只有一條連結（用 CSS 蓋住成張卡）：鍵盤及讀屏用戶不用重複經過兩條去同一相簿的連結。
  function renderCardLink(album, href, className) {
    return `<a class="${className} card-link" href="${escapeAttr(href)}" aria-label="${escapeAttr("查看相簿：" + album.title)}">查看相簿</a>`;
  }

  function coverAlt(album) {
    return album && album.title ? `《${album.title}》封面相片` : "活動相簿封面相片";
  }

  function renderFeaturedCard(album) {
    const href = makeAlbumHref(album);

    return `
      <article class="featured-card">
        <div class="featured-copy">
          <span class="feature-label">${escapeHtml(album.category)}</span>
          <h3 class="featured-title">${escapeHtml(album.title)}</h3>
          <p class="featured-desc">${escapeHtml(album.description || "活動相片已整理成專題相簿，記錄學習與參與的精彩片段。")}</p>
          <div class="feature-meta">
            <span>${escapeHtml(album.dateText)}</span>
            <span>${Number(album.photoCount || 0)} 張相片</span>
          </div>
          ${renderCardLink(album, href, "feature-action")}
        </div>

        <div class="featured-media">
          ${renderCoverImage(album.coverUrl, coverAlt(album), "feature", "high")}
        </div>
      </article>
    `;
  }

  function renderFocusMiniCard(album) {
    const href = makeAlbumHref(album);

    return `
      <li class="focus-card">
        <div class="focus-cover">
          ${renderCoverImage(album.coverUrl, coverAlt(album), "card", "lazy")}
        </div>
        <div class="focus-body">
          <span class="focus-label">${escapeHtml(album.category)}</span>
          <h3>${escapeHtml(album.title)}</h3>
          <p>${escapeHtml(excerpt(album.description || "活動相片已整理成焦點相簿。", 78))}</p>
          <div class="focus-meta">
            <span>${escapeHtml(album.dateText)}</span>
            <span>${Number(album.photoCount || 0)} 張相片</span>
          </div>
          ${renderCardLink(album, href, "focus-action")}
        </div>
      </li>
    `;
  }

  function renderAlbumCard(album, index) {
    const href = makeAlbumHref(album);

    return `
      <li class="album-card">
        <div class="album-cover">
          ${renderCoverImage(album.coverUrl, coverAlt(album), "card", index < 3 ? "eager" : "lazy")}
          <span class="album-label">${escapeHtml(album.category)}</span>
        </div>

        <div class="album-body">
          <h3 class="album-title">${escapeHtml(album.title)}</h3>
          <p class="album-desc">${escapeHtml(excerpt(album.description || "活動相片已整理成相簿，歡迎瀏覽。", 76))}</p>
          <div class="album-meta">
            <span>${escapeHtml(album.dateText)}</span>
            <span>${Number(album.photoCount || 0)} 張相片</span>
          </div>
          ${renderCardLink(album, href, "album-action")}
        </div>
      </li>
    `;
  }

  function renderAlbumMasthead(album) {
    if (!els.albumMasthead) return;

    const returnCategory = album.category || state.returnCategory || FOCUS_CATEGORY;
    if (els.backBtn) {
      els.backBtn.href = `./?category=${encodeURIComponent(returnCategory)}`;
      els.backBtn.textContent = `返回${returnCategory}`;
    }

    els.albumMasthead.innerHTML = `
      <div class="masthead-cover">
        ${renderCoverImage(album.coverUrl, coverAlt(album), "masthead", "high")}
      </div>
      <div class="masthead-content">
        <span class="masthead-label">${escapeHtml(album.category || "活動相簿")}</span>
        <h1 class="masthead-title">${escapeHtml(album.title || "活動相簿")}</h1>
        <p class="masthead-desc">${escapeHtml(album.description || "活動相片已整理成相片牆。")}</p>
        <div class="masthead-meta">
          <span>${escapeHtml(album.dateText || "日期待定")}</span>
          <span>${Number(album.photoCount || state.photos.length || 0)} 張相片</span>
        </div>
      </div>
    `;
  }

  function renderPhotos() {
    if (!els.photoGrid) return;

    setNormalStatus(els.photoStatus, state.photos.length
      ? `顯示 ${state.photos.length} 張相片`
      : "此相簿暫時未有可顯示相片");

    els.photoGrid.innerHTML = state.photos.length
      ? `<ul class="photo-list" role="list">${state.photos.map(renderPhotoTile).join("")}</ul>`
      : renderEmptyState("暫時未有相片", "相片整理中，歡迎稍後再來看看。");
  }

  function renderPhotoTile(photo, index, list) {
    const imageUrl = photo.thumbnailUrl || photo.imageUrl || "";
    const rawViewUrl = photo.viewUrl || photo.url || imageUrl || "";
    // 只接受 https 連結，避免資料出錯時產生其他協定（例如 javascript:）的連結。
    const viewUrl = /^https:\/\//i.test(rawViewUrl) ? rawViewUrl : "#";
    const position = Number.isInteger(index) ? index + 1 : 0;
    const total = Array.isArray(list) ? list.length : 0;
    const albumTitle = state.currentAlbum && state.currentAlbum.title ? state.currentAlbum.title : "活動相簿";
    const alt = position && total
      ? `${albumTitle}：第 ${position} 張相片，共 ${total} 張（在新分頁開啟原圖）`
      : "相簿相片（在新分頁開啟原圖）";

    // 首 6 張通常在第一個畫面附近，直接載入；其餘捲到附近先載入。
    return `
      <li class="photo-item">
        <a class="photo-tile" href="${escapeAttr(viewUrl)}" target="_blank" rel="noopener noreferrer">
          ${renderImage(imageUrl, alt, "photo", "tile", position && position <= 6 ? "eager" : "lazy")}
        </a>
      </li>
    `;
  }

  // 由 Apps Script 提供的 Drive 縮圖網址取出檔案 ID；其他網址回傳空字串（原樣使用）。
  function getDriveFileId(url) {
    const match = String(url || "").match(/^https:\/\/drive\.google\.com\/thumbnail\?(?:[^#]*&)?id=([A-Za-z0-9_-]{10,})(?:[&#]|$)/);
    return match ? match[1] : "";
  }

  function googleImageUrl(fileId, width) {
    return IMAGE_HOST + encodeURIComponent(fileId) + "=w" + width + "-rw";
  }

  // 產生 <img>：
  // - Drive 相片改用 Google 較細的 WebP 縮圖，並用 srcset／sizes 讓瀏覽器按螢幕揀合適闊度。
  // - 縮圖讀唔到，handleImageError 會退回 Apps Script 原本提供的網址（data-fallback-src）。
  // - priority："high"＝首屏最大那張（每頁只一張）；"eager"＝首屏附近；其餘 lazy。
  function renderImage(url, alt, kind, setName, priority) {
    const set = IMAGE_SETS[setName] || IMAGE_SETS.card;
    const fileId = CONFIG.responsiveImages === false ? "" : getDriveFileId(url);
    const attrs = [
      `alt="${escapeAttr(alt)}"`,
      `data-gallery-img="${escapeAttr(kind)}"`,
      'decoding="async"',
      'referrerpolicy="no-referrer"'
    ];

    if (priority === "high") attrs.push('fetchpriority="high"');
    else if (priority !== "eager") attrs.push('loading="lazy"');

    if (fileId) {
      const srcset = set.widths.map(function (width) {
        return googleImageUrl(fileId, width) + " " + width + "w";
      }).join(", ");

      attrs.push(
        `srcset="${escapeAttr(srcset)}"`,
        `sizes="${escapeAttr(set.sizes)}"`,
        `src="${escapeAttr(googleImageUrl(fileId, set.widths[1]))}"`,
        `data-fallback-src="${escapeAttr(url)}"`
      );
    } else {
      attrs.push(`src="${escapeAttr(url)}"`);
    }

    return `<img ${attrs.join(" ")} />`;
  }

  function renderCoverImage(url, alt, setName, priority) {
    if (!url) return renderCoverFallback();
    return renderImage(url, alt || "活動相簿封面相片", "cover", setName, priority);
  }

  function renderCoverFallback() {
    return `
      <span class="cover-art" aria-hidden="true"></span>
    `;
  }

  // 圖片讀取失敗（取代舊的 inline onerror）：
  // 先由 Google 縮圖退回原網址；仍然失敗，封面顯示「相片整理中」，相片牆留空白相紙。
  function handleImageError(event) {
    const img = event.target;
    if (!img || img.tagName !== "IMG" || !img.hasAttribute("data-gallery-img")) return;

    const fallbackSrc = img.getAttribute("data-fallback-src");
    if (fallbackSrc) {
      img.removeAttribute("data-fallback-src");
      img.removeAttribute("srcset");
      img.removeAttribute("sizes");
      img.src = fallbackSrc;
      return;
    }

    if (img.getAttribute("data-gallery-img") === "cover") {
      img.insertAdjacentHTML("afterend", renderCoverFallback());
      img.remove();
    } else {
      img.classList.add("is-broken");
    }
  }

  function renderLoadingState(title, detail) {
    return `<div class="loading-state" role="status" aria-live="polite"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(detail)}</p></div>`;
  }

  function renderEmptyState(title, detail) {
    return `<div class="empty-state"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(detail)}</p></div>`;
  }

  function renderErrorState(title, detail) {
    return `<div class="error-state"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(detail)}</p></div>`;
  }

  function showHomeError(message) {
    const errorHtml = renderErrorState("載入失敗", message);

    if (state.activeCategory === FOCUS_CATEGORY && els.featuredArea) {
      els.featuredArea.innerHTML = errorHtml;
    }

    if (state.activeCategory === REVIEW_CATEGORY && els.albumGrid) {
      els.albumGrid.innerHTML = errorHtml;
    }

    updateMetaLine([]);
  }

  function showPhotoError(message) {
    setNormalStatus(els.photoStatus, "未能載入相片");
    if (els.photoGrid) els.photoGrid.innerHTML = renderErrorState("載入失敗", message);
    updateMetaLine([], 0);
  }

  function updateMetaLine(list, explicitPhotoCount) {
    const albumsForMeta = Array.isArray(list) ? list : [];

    if (!els.metaLine) return;

    if (state.mode === "albums" && state.activeCategory === FOCUS_CATEGORY) {
      els.metaLine.hidden = true;
      setText(els.metaLine, "");
      return;
    }

    els.metaLine.hidden = false;

    const albumCount = state.mode === "photos" ? 1 : albumsForMeta.length;
    const photoCount = Number.isFinite(explicitPhotoCount)
      ? explicitPhotoCount
      : albumsForMeta.reduce(function (sum, album) {
        return sum + Number(album.photoCount || 0);
      }, 0);

    const latest = sortAlbums(albumsForMeta, "newest")[0];
    const latestText = latest ? latest.dateText : "日期待定";

    setText(els.metaLine, `${albumCount} 個相簿　${photoCount} 張相片　最新活動：${latestText}`);
  }

  function makeAlbumHref(album) {
    const id = album.id || album.albumId;
    const from = album.category || state.activeCategory || FOCUS_CATEGORY;
    return `?album=${encodeURIComponent(id)}&from=${encodeURIComponent(from)}`;
  }

  function formatDisplayDate(value) {
    const timestamp = parseDateValue(value);
    if (!timestamp) return "日期待定";

    const date = new Date(timestamp);
    return [
      date.getFullYear(),
      pad(date.getMonth() + 1),
      pad(date.getDate())
    ].join("-");
  }

  function parseDateValue(value) {
    if (value instanceof Date) return value.getTime();
    if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;

    const raw = String(value || "").trim();
    if (!raw) return 0;

    const yyyyMmDd = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (yyyyMmDd) return new Date(Number(yyyyMmDd[1]), Number(yyyyMmDd[2]) - 1, Number(yyyyMmDd[3])).getTime();

    const zhDate = raw.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
    if (zhDate) return new Date(Number(zhDate[1]), Number(zhDate[2]) - 1, Number(zhDate[3])).getTime();

    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? 0 : parsed.getTime();
  }

  function pad(value) {
    return String(value).padStart(2, "0");
  }

  function excerpt(text, maxLength) {
    const value = String(text || "").trim();
    if (value.length <= maxLength) return value;
    return value.slice(0, maxLength - 1).trim() + "…";
  }

  function setLoadingStatus(element, title, detail) {
    if (!element) return;
    element.classList.add("is-loading");
    element.innerHTML = `<strong>${escapeHtml(title)}</strong><span>${escapeHtml(detail || "")}</span>`;
  }

  function setNormalStatus(element, value) {
    if (!element) return;
    element.classList.remove("is-loading");
    element.textContent = value;
  }

  function setText(element, value) {
    if (element) element.textContent = value;
  }

  function escapeHtml(text) {
    return String(text == null ? "" : text)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function escapeAttr(text) {
    return escapeHtml(text).replaceAll("`", "&#096;");
  }

  window.GalleryAppTest = {
    excerpt,
    formatDisplayDate,
    getDriveFileId,
    renderImage,
    normalizeAlbum,
    normalizeCategory,
    parseDateValue,
    renderPhotoTile,
    sortAlbums
  };

  if (typeof document !== "undefined" && document.addEventListener) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})();
