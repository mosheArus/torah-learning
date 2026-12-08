(() => {
  "use strict";

  const state = {
    videos: [],       // flat list from /api/videos
    catalog: [],       // sections from /api/catalog
    videoSeries: [],   // grouped local videos
    route: { view: "home" },
  };

  const el = (sel) => document.querySelector(sel);
  const viewEl = el("#view");
  const navEl = el("#nav");

  // ---------- Progress storage ----------

  const PROGRESS_KEY = "torah-progress-v1";
  const VISITED_KEY = "torah-visited-v1";

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function saveJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  }

  let progress = loadJSON(PROGRESS_KEY, {});   // { [videoId]: {time, duration, done, updatedAt} }
  let visited = loadJSON(VISITED_KEY, {});     // { [url]: true }

  function setProgress(id, data) {
    progress[id] = { ...(progress[id] || {}), ...data };
    saveJSON(PROGRESS_KEY, progress);
  }
  function markVisited(url) {
    visited[url] = true;
    saveJSON(VISITED_KEY, visited);
  }

  function pct(id) {
    const p = progress[id];
    if (!p || !p.duration) return 0;
    if (p.done) return 100;
    return Math.min(100, Math.round((p.time / p.duration) * 100));
  }

  // ---------- Theme ----------

  function initTheme() {
    const saved = localStorage.getItem("torah-theme");
    if (saved) document.documentElement.setAttribute("data-theme", saved);
    el("#theme-toggle").addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme");
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      const curEffective = cur || (prefersDark ? "dark" : "light");
      const next = curEffective === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("torah-theme", next);
    });
  }

  // ---------- Data loading ----------

  async function loadData() {
    const [videos, catalog] = await Promise.all([
      fetch("/api/videos").then((r) => r.json()),
      fetch("/api/catalog").then((r) => r.json()),
    ]);
    state.videos = videos;
    state.catalog = catalog;
    state.videoSeries = groupVideos(videos);
  }

  function groupVideos(videos) {
    const map = new Map();
    for (const v of videos) {
      if (!map.has(v.series)) map.set(v.series, []);
      map.get(v.series).push(v);
    }
    return Array.from(map.entries()).map(([title, lessons]) => ({ title, lessons }));
  }

  // ---------- Navigation ----------

  function buildNav() {
    navEl.innerHTML = "";

    navEl.appendChild(navItem("home", "🏠", "בית", () => go({ view: "home" })));
    navEl.appendChild(navItem("videos", "🎬", "וידאו שהורדו", () => go({ view: "videos" })));

    const divider = document.createElement("div");
    divider.className = "nav-divider";
    navEl.appendChild(divider);

    const label = document.createElement("div");
    label.className = "nav-group-label";
    label.textContent = "ארכיון מניטו";
    navEl.appendChild(label);

    state.catalog.forEach((section, i) => {
      navEl.appendChild(
        navItem(`section-${i}`, sectionIcon(section.icon), section.title, () =>
          go({ view: "section", sectionIndex: i })
        )
      );
    });
  }

  function sectionIcon(icon) {
    return { audio: "🎧", video: "📹", book: "📚", scroll: "📜", article: "📝", collection: "🗂" }[icon] || "🗂";
  }

  function navItem(id, icon, text, onClick) {
    const btn = document.createElement("button");
    btn.className = "nav-item";
    btn.dataset.navId = id;
    btn.innerHTML = `<span class="nav-icon">${icon}</span><span>${escapeHtml(text)}</span>`;
    btn.addEventListener("click", onClick);
    return btn;
  }

  function updateActiveNav() {
    let activeId = "home";
    if (state.route.view === "videos") activeId = "videos";
    if (state.route.view === "section") activeId = `section-${state.route.sectionIndex}`;
    document.querySelectorAll(".nav-item").forEach((n) => {
      n.classList.toggle("active", n.dataset.navId === activeId);
    });
  }

  function go(route) {
    state.route = route;
    updateActiveNav();
    render();
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
  }

  // ---------- Rendering ----------

  function render() {
    viewEl.innerHTML = "";
    const r = state.route;
    if (r.view === "home") renderHome();
    else if (r.view === "videos") renderVideoSeries();
    else if (r.view === "video-lessons") renderVideoLessons(r.seriesIndex);
    else if (r.view === "section") renderSection(r.sectionIndex);
    else if (r.view === "series") renderCatalogSeries(r.sectionIndex, r.seriesIndex);
    else if (r.view === "search") renderSearch(r.query);
  }

  function header(title, sub) {
    const wrap = document.createElement("div");
    wrap.className = "view-header";
    wrap.innerHTML = `<div class="view-title">${escapeHtml(title)}</div>${
      sub ? `<div class="view-sub">${escapeHtml(sub)}</div>` : ""
    }`;
    return wrap;
  }

  function backLink(label, onClick) {
    const b = document.createElement("button");
    b.className = "back-link";
    b.textContent = `→ ${label}`;
    b.addEventListener("click", onClick);
    return b;
  }

  function renderHome() {
    const inProgress = state.videos
      .filter((v) => progress[v.id] && !progress[v.id].done && progress[v.id].time > 5)
      .sort((a, b) => (progress[b.id].updatedAt || 0) - (progress[a.id].updatedAt || 0));

    viewEl.appendChild(header("שלום 🙏", "בחר סדרה להמשך לימוד"));

    if (inProgress.length) {
      const sub = document.createElement("div");
      sub.className = "view-sub";
      sub.style.margin = "0 0 10px";
      sub.textContent = "בהמשכה";
      viewEl.appendChild(sub);

      const list = document.createElement("div");
      list.className = "lesson-list";
      list.style.marginBottom = "28px";
      inProgress.slice(0, 6).forEach((v) => list.appendChild(lessonRow(v.title, () => playVideo(v), pct(v.id), false)));
      viewEl.appendChild(list);
    }

    const sub2 = document.createElement("div");
    sub2.className = "view-sub";
    sub2.style.margin = "0 0 10px";
    sub2.textContent = "ספרייה";
    viewEl.appendChild(sub2);

    const grid = document.createElement("div");
    grid.className = "grid";
    grid.appendChild(
      seriesCard("🎬", "וידאו שהורדו", `${state.videos.length} שיעורים`, avgSeriesPct(state.videos), () =>
        go({ view: "videos" })
      )
    );
    state.catalog.forEach((section, i) => {
      const count = section.series.reduce((n, s) => n + s.lessons.length, 0);
      grid.appendChild(
        seriesCard(sectionIcon(section.icon), section.title, `${count} שיעורים`, 0, () =>
          go({ view: "section", sectionIndex: i })
        )
      );
    });
    viewEl.appendChild(grid);
  }

  function avgSeriesPct(videos) {
    if (!videos.length) return 0;
    const sum = videos.reduce((n, v) => n + pct(v.id), 0);
    return Math.round(sum / videos.length);
  }

  function seriesCard(icon, title, countText, progressPct, onClick) {
    const tpl = el("#tpl-series-card").content.cloneNode(true);
    const card = tpl.querySelector(".series-card");
    tpl.querySelector(".card-icon").textContent = icon;
    tpl.querySelector(".card-title").textContent = title;
    tpl.querySelector(".card-count").textContent = countText;
    tpl.querySelector(".card-progress-bar").style.width = progressPct + "%";
    card.addEventListener("click", onClick);
    return tpl;
  }

  function renderVideoSeries() {
    viewEl.appendChild(header("וידאו שהורדו", `${state.videoSeries.length} סדרות`));
    const grid = document.createElement("div");
    grid.className = "grid";
    state.videoSeries.forEach((s, i) => {
      grid.appendChild(
        seriesCard("🎬", s.title, `${s.lessons.length} שיעורים`, avgSeriesPct(s.lessons), () =>
          go({ view: "video-lessons", seriesIndex: i })
        )
      );
    });
    if (!state.videoSeries.length) grid.appendChild(emptyState("אין עדיין וידאו מקומי. הרץ את download_videos.sh."));
    viewEl.appendChild(grid);
  }

  function renderVideoLessons(seriesIndex) {
    const series = state.videoSeries[seriesIndex];
    viewEl.appendChild(backLink("וידאו שהורדו", () => go({ view: "videos" })));
    viewEl.appendChild(header(series.title, `${series.lessons.length} שיעורים`));
    const list = document.createElement("div");
    list.className = "lesson-list";
    series.lessons.forEach((v) => {
      list.appendChild(
        lessonRow(v.episode ? `שיעור ${v.episode}` : v.title, () => playVideo(v), pct(v.id), progress[v.id]?.done)
      );
    });
    viewEl.appendChild(list);
  }

  function renderSection(sectionIndex) {
    const section = state.catalog[sectionIndex];
    viewEl.appendChild(header(section.title, `${section.series.length} סדרות`));
    const grid = document.createElement("div");
    grid.className = "grid";
    section.series.forEach((s, i) => {
      const visitedCount = s.lessons.filter((l) => visited[l.url]).length;
      grid.appendChild(
        seriesCard(
          sectionIcon(section.icon),
          s.title,
          `${s.lessons.length} שיעורים`,
          Math.round((visitedCount / s.lessons.length) * 100),
          () => go({ view: "series", sectionIndex, seriesIndex: i })
        )
      );
    });
    viewEl.appendChild(grid);
  }

  function renderCatalogSeries(sectionIndex, seriesIndex) {
    const section = state.catalog[sectionIndex];
    const series = section.series[seriesIndex];
    viewEl.appendChild(backLink(section.title, () => go({ view: "section", sectionIndex })));
    viewEl.appendChild(header(series.title, `${series.lessons.length} שיעורים · אתר מכון מניטו`));
    const list = document.createElement("div");
    list.className = "lesson-list";
    series.lessons.forEach((l) => {
      list.appendChild(
        lessonRow(l.title, () => openExternal(l.url), 0, visited[l.url], true)
      );
    });
    viewEl.appendChild(list);
  }

  function renderSearch(query) {
    viewEl.appendChild(header(`תוצאות חיפוש: "${query}"`));
    const q = query.trim().toLowerCase();
    const list = document.createElement("div");
    list.className = "lesson-list";
    let count = 0;

    state.videos
      .filter((v) => v.title.toLowerCase().includes(q) || v.series.toLowerCase().includes(q))
      .forEach((v) => {
        count++;
        list.appendChild(lessonRow(`${v.series} · ${v.title}`, () => playVideo(v), pct(v.id), progress[v.id]?.done));
      });

    state.catalog.forEach((section) => {
      section.series.forEach((s) => {
        s.lessons
          .filter((l) => l.title.toLowerCase().includes(q) || s.title.toLowerCase().includes(q))
          .forEach((l) => {
            count++;
            list.appendChild(
              lessonRow(`${s.title} · ${l.title}`, () => openExternal(l.url), 0, visited[l.url], true)
            );
          });
      });
    });

    if (!count) {
      viewEl.appendChild(emptyState("לא נמצאו תוצאות."));
    } else {
      viewEl.appendChild(list);
    }
  }

  function emptyState(text) {
    const d = document.createElement("div");
    d.className = "empty";
    d.textContent = text;
    return d;
  }

  function lessonRow(title, onPlay, progressPct, done, isLink) {
    const tpl = el("#tpl-lesson-row").content.cloneNode(true);
    const playBtn = tpl.querySelector(".lesson-play");
    if (isLink) playBtn.classList.add("is-link");
    if (done) playBtn.classList.add("is-done");
    playBtn.addEventListener("click", onPlay);
    tpl.querySelector(".lesson-title").textContent = title;
    const barWrap = tpl.querySelector(".lesson-progress");
    if (progressPct > 0) {
      barWrap.classList.add("show");
      tpl.querySelector(".lesson-progress-bar").style.width = progressPct + "%";
    }
    tpl.querySelector(".lesson-status").textContent = done ? "הושלם" : progressPct > 0 ? `${progressPct}%` : "";
    tpl.querySelector(".lesson-row").addEventListener("click", (e) => {
      if (e.target.closest(".lesson-play")) return;
      onPlay();
    });
    return tpl;
  }

  // ---------- Player ----------

  const dock = el("#player-dock");
  const playerEl = el("#player");
  let currentVideoId = null;
  let saveTimer = null;

  function playVideo(v) {
    currentVideoId = v.id;
    dock.hidden = false;
    el("#dock-title").textContent = v.title;
    el("#dock-sub").textContent = v.series;
    if (playerEl.dataset.src !== v.url) {
      playerEl.src = v.url;
      playerEl.dataset.src = v.url;
      const saved = progress[v.id];
      if (saved && saved.time && !saved.done) {
        playerEl.addEventListener(
          "loadedmetadata",
          () => {
            playerEl.currentTime = saved.time;
          },
          { once: true }
        );
      }
    }
    playerEl.play().catch(() => {});
  }

  playerEl.addEventListener("timeupdate", () => {
    if (!currentVideoId || !playerEl.duration) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      setProgress(currentVideoId, {
        time: playerEl.currentTime,
        duration: playerEl.duration,
        updatedAt: Date.now(),
      });
      refreshVisibleProgress();
    }, 1500);
  });

  playerEl.addEventListener("ended", () => {
    if (!currentVideoId) return;
    setProgress(currentVideoId, { done: true, updatedAt: Date.now() });
    refreshVisibleProgress();
  });

  function refreshVisibleProgress() {
    // Cheap re-render keeps progress bars in sync without losing scroll/player state.
    if (state.route.view === "home" || state.route.view === "video-lessons" || state.route.view === "videos") {
      render();
    }
  }

  el("#dock-close").addEventListener("click", () => {
    playerEl.pause();
    dock.hidden = true;
  });

  function openExternal(url) {
    markVisited(url);
    window.open(url, "_blank", "noopener");
    refreshVisibleProgress();
  }

  // ---------- Search wiring ----------

  let searchTimer = null;
  el("#search").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    const val = e.target.value;
    searchTimer = setTimeout(() => {
      if (val.trim()) go({ view: "search", query: val.trim() });
      else go({ view: "home" });
    }, 200);
  });

  // ---------- Utils ----------

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // ---------- Boot ----------

  async function boot() {
    initTheme();
    await loadData();
    buildNav();
    go({ view: "home" });
  }

  boot();
})();
