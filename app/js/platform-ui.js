/* CKAD Platform UI: Readiness Dashboard, Command Palette, Quick Reference Drawer,
   Cluster Mode Modal, and Mock Exam Report. Attaches to window.CKAD.ui.Platform. */
(function (global) {
  "use strict";

  var CKAD = (global.CKAD = global.CKAD || {});
  CKAD.ui = CKAD.ui || {};

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg, kind) {
    var root = document.getElementById("toast-root");
    if (!root) return;
    var el = document.createElement("div");
    el.className = "toast " + (kind || "");
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3200);
  }

  function svgRing(pct, size, strokeWidth, tone) {
    var r = (size - strokeWidth) / 2;
    var c = 2 * Math.PI * r;
    var clamped = Math.max(0, Math.min(100, pct || 0));
    var offset = c - (clamped / 100) * c;
    var cls = tone || (clamped >= 70 ? "ok" : clamped >= 35 ? "" : "warn");
    return (
      '<div class="ring-wrap" style="width:' + size + "px;height:" + size + 'px">' +
      '<svg class="ring-svg" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + " " + size + '">' +
      '<circle class="ring-track" cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" stroke-width="' + strokeWidth + '"></circle>' +
      '<circle class="ring-fill ' + cls + '" cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" stroke-width="' + strokeWidth + '" stroke-dasharray="' + c.toFixed(2) + '" stroke-dashoffset="' + offset.toFixed(2) + '"></circle>' +
      "</svg>" +
      '<div class="ring-center"><span class="ring-pct">' + clamped + '%</span></div>' +
      "</div>"
    );
  }

  function domainStats(dom, ctx) {
    var ids = [];
    var seen = Object.create(null);
    dom.competencies.forEach(function (c) {
      c.drills.forEach(function (id) {
        if (!seen[id]) {
          seen[id] = true;
          ids.push(id);
        }
      });
    });
    var solved = 0;
    var clean = 0;
    ids.forEach(function (id) {
      var st = ctx.statusOf(id);
      if (st === "clean") {
        solved += 1;
        clean += 1;
      } else if (st === "helped") {
        solved += 1;
      }
    });
    var pct = ids.length ? Math.round((100 * solved) / ids.length) : 0;
    return { ids: ids, solved: solved, clean: clean, total: ids.length, pct: pct };
  }

  function computeReadiness(ctx) {
    var weightedSum = 0;
    var weightTotal = 0;
    var domainList = [];
    ctx.CUR.domains.forEach(function (dom) {
      var stats = domainStats(dom, ctx);
      domainList.push({ dom: dom, stats: stats });
      if (typeof dom.weight === "number" && dom.weight > 0) {
        weightedSum += stats.pct * dom.weight;
        weightTotal += dom.weight;
      }
    });
    var overall = weightTotal ? Math.round(weightedSum / weightTotal) : 0;
    return { overall: overall, domains: domainList };
  }

  function buildReviewQueue(ctx) {
    var now = Date.now();
    var items = [];
    ctx.allDrills.forEach(function (d) {
      var st = ctx.statusOf(d.id);
      var p = ctx.store.drills[d.id] || {};
      var overdue = p.reviewDue && p.reviewDue <= now;
      if (st === "peeked") {
        items.push({ drill: d, reason: "Solution viewed", priority: 1, tagClass: "peeked" });
      } else if (overdue) {
        items.push({ drill: d, reason: "Review due", priority: 2, tagClass: "" });
      } else if (st === "helped") {
        items.push({ drill: d, reason: "Solved with help", priority: 3, tagClass: "" });
      } else if (st === "started") {
        items.push({ drill: d, reason: "In progress", priority: 4, tagClass: "" });
      }
    });
    items.sort(function (a, b) {
      if (a.priority !== b.priority) return a.priority - b.priority;
      var pa = (ctx.store.drills[a.drill.id] || {}).lastPracticed || 0;
      var pb = (ctx.store.drills[b.drill.id] || {}).lastPracticed || 0;
      return pa - pb;
    });
    return items;
  }

  function pickRecommendedDrill(ctx, readiness, queue) {
    // 0. Fresh start (no progress yet): start at the first drill (2.1)
    var hasAnyProgress = ctx.allDrills.some(function (d) { return ctx.statusOf(d.id) !== "todo"; });
    if (!hasAnyProgress && ctx.allDrills.length) {
      return { drill: ctx.allDrills[0], reason: "Start from the first drill", fresh: true };
    }
    // 1. Resume an in-progress or peeked drill first
    for (var i = 0; i < queue.length; i++) {
      if (queue[i].priority === 1 || queue[i].priority === 4) return { drill: queue[i].drill, reason: queue[i].reason };
    }
    // 2. Otherwise pick first unsolved drill in weakest weighted domain
    var weighted = readiness.domains.filter(function (x) { return typeof x.dom.weight === "number" && x.dom.weight > 0; });
    weighted.sort(function (a, b) { return a.stats.pct - b.stats.pct; });
    for (var j = 0; j < weighted.length; j++) {
      var ids = weighted[j].stats.ids;
      for (var k = 0; k < ids.length; k++) {
        var st = ctx.statusOf(ids[k]);
        if (st === "todo" || st === "started") {
          return { drill: ctx.byId[ids[k]], reason: "Weakest domain: " + weighted[j].dom.title };
        }
      }
    }
    // 3. Fallback: first unsolved drill overall, or review queue item, or 2.1
    for (var m = 0; m < ctx.allDrills.length; m++) {
      if (ctx.statusOf(ctx.allDrills[m].id) === "todo") {
        return { drill: ctx.allDrills[m], reason: "Next up in sequence" };
      }
    }
    if (queue.length) return { drill: queue[0].drill, reason: queue[0].reason };
    return { drill: ctx.allDrills[0], reason: "Start practicing" };
  }

  // ---------- 1. Exam Readiness Dashboard ----------
  function renderDashboard(container, ctx) {
    var readiness = computeReadiness(ctx);
    var queue = buildReviewQueue(ctx);
    var rec = pickRecommendedDrill(ctx, readiness, queue);
    var solvedTotal = ctx.allDrills.filter(function (d) { return /clean|helped/.test(ctx.statusOf(d.id)); }).length;
    var cleanTotal = ctx.allDrills.filter(function (d) { return ctx.statusOf(d.id) === "clean"; }).length;
    var bridgeMode = CKAD.bridge && CKAD.bridge.getMode ? CKAD.bridge.getMode() : "sandbox";
    var bridgeInfo = CKAD.bridge && CKAD.bridge.getStatusInfo ? CKAD.bridge.getStatusInfo() : null;
    var bridgeState = bridgeInfo ? bridgeInfo.state : "disconnected";
    var bridgeCtx = bridgeInfo && bridgeInfo.clusterInfo && bridgeInfo.clusterInfo.context ? bridgeInfo.clusterInfo.context : "";

    var recLabel = rec && rec.drill ? (rec.drill.chapter.mock ? "Task " + rec.drill.id.slice(5) : rec.drill.id) : "";

    var html =
      '<div class="page">' +
      '<section class="hero-card">' +
      "<div>" +
      '<div class="hero-eyebrow">⎈ Interactive CKAD Lab Platform · v1.37</div>' +
      "<h1>Exam Readiness Dashboard</h1>" +
      '<p class="lead">Practice all 97 drills directly in the browser with an interactive Kubernetes v1.37 sandbox, live YAML editor, cluster visualizer, and auto-grader — or connect a real cluster via GitHub Codespaces or local bridge.</p>' +
      '<div class="hero-actions">' +
      (rec && rec.drill
        ? '<a class="btn-primary" href="#/d/' + esc(rec.drill.id) + '">' + (rec.fresh ? "▶ Start: " : "▶ Continue: ") + esc(recLabel + " — " + rec.drill.title) + "</a>"
        : "") +
      '<a class="btn-tonal" href="#/ch/mock-exam">⏱ 2-Hour Mock Exam</a>' +
      '<button class="btn-outlined" type="button" data-open-cluster>' +
      (bridgeMode === "bridge" && bridgeState === "connected"
        ? "🔗 Real Cluster" + (bridgeCtx ? ": " + esc(bridgeCtx) : " Connected")
        : "🐳 Connect Docker / K8s Cluster") +
      "</button>" +
      "</div>" +
      (rec && rec.reason ? '<p class="muted small" style="margin:10px 0 0">Recommended because: <strong>' + esc(rec.reason) + "</strong></p>" : "") +
      "</div>" +
      '<div class="readiness-gauge">' +
      svgRing(readiness.overall, 96, 8) +
      '<div style="font-weight:700;font-size:14px">Exam Readiness</div>' +
      '<div class="muted small">' + solvedTotal + "/" + ctx.allDrills.length + " solved · " + cleanTotal + " clean</div>" +
      "</div>" +
      "</section>";

    // Domain Mastery Rings
    html +=
      "<h2>CKAD Domain Mastery</h2>" +
      '<p class="muted small">Weighted by the official CNCF CKAD curriculum (20% Design &amp; Build, 20% Deployment, 15% Observability, 25% Config &amp; Security, 20% Networking).</p>' +
      '<div class="domain-rings">' +
      readiness.domains
        .map(function (item) {
          var dom = item.dom;
          var s = item.stats;
          return (
            '<a class="ring-card" href="#/cur/' + esc(dom.slug) + '">' +
            '<div class="ring-card-top">' +
            svgRing(s.pct, 58, 6) +
            "<div>" +
            '<div class="ring-card-title">' + esc(dom.title) + "</div>" +
            '<div class="ring-card-meta">' + (dom.weight ? dom.weight + "% exam weight" : "Foundations &amp; extras") + "</div>" +
            "</div>" +
            "</div>" +
            '<div class="ring-card-meta">' + s.solved + "/" + s.total + " drills solved · " + s.clean + " without help</div>" +
            "</a>"
          );
        })
        .join("") +
      "</div>";

    // Spaced-Repetition / Weak-Spot Review Queue
    html += "<h2>Review Queue</h2>";
    if (queue.length === 0) {
      html += '<p class="muted small">No weak spots queued right now. Drills where you peek at the solution, use hints, or become due for spaced repetition appear here.</p>';
    } else {
      html +=
        '<p class="muted small">Drills to revisit for a clean, hint-free solve:</p>' +
        '<div class="review-queue">' +
        queue
          .slice(0, 6)
          .map(function (item) {
            var d = item.drill;
            var lbl = d.chapter.mock ? "Task " + d.id.slice(5) : d.id;
            return (
              '<a class="review-item" href="#/d/' + esc(d.id) + '">' +
              '<div style="min-width:0">' +
              '<div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><span class="nid">' + esc(lbl) + "</span> " + ctx.inline(d.title) + "</div>" +
              '<div class="muted small">' + esc(ctx.shortTitle(d.chapter)) + "</div>" +
              "</div>" +
              '<span class="review-tag ' + esc(item.tagClass) + '">' + esc(item.reason) + "</span>" +
              "</a>"
            );
          })
          .join("") +
        "</div>";
    }

    // Chapters
    html +=
      "<h2>Chapters &amp; Mock Exam</h2>" +
      '<div class="cards">' +
      ctx.chapters
        .map(function (ch) {
          var done = ch.drills.filter(function (d) { return /clean|helped/.test(ctx.statusOf(d.id)); }).length;
          var clean = ch.drills.filter(function (d) { return ctx.statusOf(d.id) === "clean"; }).length;
          var pct = Math.round((100 * done) / ch.drills.length);
          return (
            '<a class="card" href="#/ch/' + esc(ctx.chapterSlug(ch)) + '">' +
            "<h3>" + esc(ctx.shortTitle(ch)) + "</h3>" +
            '<div class="muted small">' +
            (ch.mock
              ? ch.drills.length + " tasks · " + ch.minutes + " min · pass at " + ch.passMark + "/100"
              : ch.drills.length + " drills · " + ch.drills.reduce(function (a, d) { return a + (d.minutes || 0); }, 0) + " min") +
            "</div>" +
            '<div class="bar"><span style="width:' + pct + '%"></span></div>' +
            '<div class="muted small">' + done + "/" + ch.drills.length + " solved · " + clean + " without help</div>" +
            "</a>"
          );
        })
        .join("") +
      "</div>";

    // Curriculum overview + Docs + Progress tools
    html +=
      "<h2>Reference &amp; Keyboard</h2>" +
      '<div class="cards">' +
      '<a class="card" href="#/cur"><h3>' + esc(ctx.CUR.examTitle) + '</h3><div class="muted small">Exam rules, format, allowed bookmarks</div></a>' +
      '<a class="card" href="#/doc/cheatsheet.md"><h3>CKAD Speed Sheet</h3><div class="muted small">First 60s setup, generators, vim &amp; kubectl tips</div></a>' +
      '<a class="card" href="#/doc/minikube.md"><h3>Minikube &amp; Real Cluster</h3><div class="muted small">2-node local cluster setup and tips</div></a>' +
      '<a class="card" href="#/doc/README.md"><h3>Getting Started</h3><div class="muted small">Overview, workflow, and documentation</div></a>' +
      "</div>" +
      '<div class="dash-footer-tools">' +
      '<div class="muted small"><kbd>⌘K</kbd> / <kbd>Ctrl+K</kbd> command palette · <kbd>n</kbd> next · <kbd>p</kbd> prev · <kbd>h</kbd> hint · <kbd>t</kbd> timer</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn-outlined" type="button" data-export-json>⬇ Export JSON</button>' +
      '<button class="btn-outlined" type="button" data-import-json>⬆ Import JSON</button>' +
      '<button class="reset-btn" type="button" data-reset="all">↺ Reset all progress</button>' +
      "</div>" +
      "</div>" +
      "</div>";

    container.innerHTML = html;

    var clusterBtn = container.querySelector("[data-open-cluster]");
    if (clusterBtn) clusterBtn.onclick = function () { openClusterModal(ctx); };
    var expBtn = container.querySelector("[data-export-json]");
    if (expBtn && ctx.onExport) expBtn.onclick = ctx.onExport;
    var impBtn = container.querySelector("[data-import-json]");
    if (impBtn && ctx.onImport) impBtn.onclick = ctx.onImport;
  }

  // ---------- 2. Command Palette (Cmd+K / Ctrl+K) ----------
  function fuzzyScore(query, text) {
    if (!query) return 1;
    var q = query.toLowerCase().trim();
    var t = text.toLowerCase();
    var idx = t.indexOf(q);
    if (idx !== -1) return 100 - idx * 0.1 + q.length;
    var qi = 0;
    var score = 0;
    var streak = 0;
    for (var ti = 0; ti < t.length && qi < q.length; ti++) {
      if (t[ti] === q[qi]) {
        qi++;
        streak++;
        score += 2 + streak;
      } else {
        streak = 0;
      }
    }
    return qi === q.length ? score : 0;
  }

  function buildSearchIndex(ctx) {
    var items = [];
    ctx.allDrills.forEach(function (d) {
      var lbl = d.chapter.mock ? "Mock Task " + d.id.slice(5) : "Drill " + d.id;
      var comps = (d.competencies || []).map(function (c) {
        var comp = ctx.compBySlug[c.slug];
        return comp ? comp.title : c.slug;
      }).join(" ");
      items.push({
        type: "Drill",
        title: lbl + " · " + d.title,
        subtitle: ctx.shortTitle(d.chapter) + (comps ? " · " + comps : ""),
        route: "#/d/" + d.id,
        searchText: d.id + " " + lbl + " " + d.title + " " + d.chapter.title + " " + comps
      });
    });

    items.push({
      type: "Curriculum",
      title: ctx.CUR.examTitle,
      subtitle: "Exam rules, format, allowed documentation",
      route: "#/cur",
      searchText: "curriculum exam rules format " + ctx.CUR.examTitle
    });

    ctx.CUR.domains.forEach(function (dom) {
      items.push({
        type: "Domain",
        title: dom.title + (dom.weight ? " (" + dom.weight + "%)" : ""),
        subtitle: dom.competencies.length + " competencies",
        route: "#/cur/" + dom.slug,
        searchText: "domain " + dom.title + " " + dom.slug
      });
      dom.competencies.forEach(function (c) {
        items.push({
          type: "Competency",
          title: c.title,
          subtitle: dom.title,
          route: "#/cur/" + dom.slug + "/" + c.slug,
          searchText: "competency " + c.title + " " + dom.title + " " + c.slug
        });
      });
    });

    Object.keys(ctx.DOCS || {}).forEach(function (path) {
      items.push({
        type: "Doc",
        title: path,
        subtitle: "Reference documentation",
        route: "#/doc/" + path,
        searchText: "doc reference " + path
      });
    });

    var cheat = (ctx.DOCS && ctx.DOCS["cheatsheet.md"]) || "";
    cheat.split("\n").forEach(function (line) {
      var m = line.match(/^##\s+(.+)$/);
      if (m) {
        items.push({
          type: "Cheatsheet",
          title: m[1],
          subtitle: "CKAD Speed Sheet (Quick Reference)",
          action: "quickref",
          query: m[1],
          searchText: "cheatsheet speed sheet " + m[1]
        });
      }
    });

    return items;
  }

  function closeCommandPalette() {
    var root = document.getElementById("cmd-palette-root");
    if (root) root.innerHTML = "";
  }

  function openCommandPalette(ctx) {
    var root = document.getElementById("cmd-palette-root");
    if (!root) return;
    if (root.innerHTML.trim()) {
      closeCommandPalette();
      return;
    }

    var index = buildSearchIndex(ctx);
    var activeIdx = 0;
    var filtered = index.slice(0, 18);

    root.innerHTML =
      '<div class="overlay-backdrop" role="dialog" aria-modal="true" aria-label="Command palette">' +
      '<div class="cmd-modal">' +
      '<div class="cmd-input-wrap">' +
      '<span aria-hidden="true">🔍</span>' +
      '<input class="cmd-input" type="text" placeholder="Search 97 drills, curriculum competencies, or cheatsheet…" autocomplete="off">' +
      '<kbd>Esc</kbd>' +
      "</div>" +
      '<div class="cmd-list" role="listbox"></div>' +
      '<div class="cmd-foot">' +
      "<span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>" +
      "<span><kbd>Enter</kbd> open</span>" +
      "<span><kbd>Esc</kbd> close</span>" +
      "</div>" +
      "</div>" +
      "</div>";

    var backdrop = root.querySelector(".overlay-backdrop");
    var input = root.querySelector(".cmd-input");
    var listEl = root.querySelector(".cmd-list");

    function renderList() {
      if (!filtered.length) {
        listEl.innerHTML = '<div class="muted small" style="padding:18px;text-align:center">No matching drills or docs found.</div>';
        return;
      }
      listEl.innerHTML = filtered
        .map(function (item, idx) {
          return (
            '<button class="cmd-item' + (idx === activeIdx ? " active" : "") + '" type="button" data-idx="' + idx + '" role="option" aria-selected="' + (idx === activeIdx) + '">' +
            '<div style="min-width:0">' +
            '<div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(item.title) + "</div>" +
            '<div class="muted small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(item.subtitle) + "</div>" +
            "</div>" +
            '<span class="cmd-item-type">' + esc(item.type) + "</span>" +
            "</button>"
          );
        })
        .join("");
      var act = listEl.querySelector(".cmd-item.active");
      if (act) act.scrollIntoView({ block: "nearest" });
    }

    function selectItem(item) {
      closeCommandPalette();
      if (!item) return;
      if (item.action === "quickref") {
        openQuickRef(ctx, item.query);
      } else if (item.route) {
        global.location.hash = item.route;
      }
    }

    input.addEventListener("input", function () {
      var q = input.value.trim();
      if (!q) {
        filtered = index.slice(0, 18);
      } else {
        filtered = index
          .map(function (it) { return { it: it, s: fuzzyScore(q, it.searchText) }; })
          .filter(function (x) { return x.s > 0; })
          .sort(function (a, b) { return b.s - a.s; })
          .slice(0, 24)
          .map(function (x) { return x.it; });
      }
      activeIdx = 0;
      renderList();
    });

    input.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (filtered.length) activeIdx = (activeIdx + 1) % filtered.length;
        renderList();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (filtered.length) activeIdx = (activeIdx - 1 + filtered.length) % filtered.length;
        renderList();
      } else if (e.key === "Enter") {
        e.preventDefault();
        selectItem(filtered[activeIdx]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeCommandPalette();
      }
    });

    listEl.addEventListener("click", function (e) {
      var btn = e.target.closest(".cmd-item");
      if (!btn) return;
      selectItem(filtered[+btn.dataset.idx]);
    });

    backdrop.addEventListener("click", function (e) {
      if (e.target === backdrop) closeCommandPalette();
    });

    renderList();
    setTimeout(function () { input.focus(); }, 0);
  }

  // ---------- 3. Quick Reference Drawer ----------
  function closeQuickRef() {
    var root = document.getElementById("quickref-drawer-root");
    if (root) root.innerHTML = "";
  }

  function splitCheatsheetSections(mdText) {
    var lines = (mdText || "").replace(/\r/g, "").split("\n");
    var sections = [];
    var current = { title: "Overview", lines: [] };
    lines.forEach(function (l) {
      var m = l.match(/^##\s+(.+)$/);
      if (m) {
        if (current.lines.length) sections.push(current);
        current = { title: m[1].trim(), lines: [l] };
      } else {
        current.lines.push(l);
      }
    });
    if (current.lines.length) sections.push(current);
    return sections;
  }

  function openQuickRef(ctx, initialQuery) {
    var root = document.getElementById("quickref-drawer-root");
    if (!root) return;
    var cheat = (ctx.DOCS && ctx.DOCS["cheatsheet.md"]) || "";
    var sections = splitCheatsheetSections(cheat);

    root.innerHTML =
      '<div class="drawer-backdrop" role="dialog" aria-modal="true" aria-label="CKAD Quick Reference">' +
      '<div class="drawer-panel">' +
      '<div class="drawer-head">' +
      "<h2>📋 CKAD Speed Sheet</h2>" +
      '<div style="display:flex;gap:8px;align-items:center">' +
      '<a class="btn-outlined" href="#/doc/cheatsheet.md" data-close-drawer>Full page</a>' +
      '<button class="icon-btn" type="button" data-close-drawer aria-label="Close">✕</button>' +
      "</div>" +
      "</div>" +
      '<div class="drawer-search">' +
      '<input id="qr-search-input" type="text" placeholder="Filter generators, vim tips, kubectl, helm, bookmarks…">' +
      "</div>" +
      '<div class="drawer-body md"></div>' +
      "</div>" +
      "</div>";

    var backdrop = root.querySelector(".drawer-backdrop");
    var input = root.querySelector("#qr-search-input");
    var body = root.querySelector(".drawer-body");
    if (initialQuery) input.value = initialQuery;

    function renderSections() {
      var q = input.value.trim().toLowerCase();
      var matched = !q
        ? sections
        : sections.filter(function (sec) {
            return sec.title.toLowerCase().indexOf(q) !== -1 || sec.lines.join("\n").toLowerCase().indexOf(q) !== -1;
          });
      if (!matched.length) {
        body.innerHTML = '<p class="muted">No sections match "' + esc(q) + '".</p>';
        return;
      }
      var mdSrc = matched.map(function (sec) { return sec.lines.join("\n"); }).join("\n\n");
      body.innerHTML = ctx.md(mdSrc, "");
    }

    input.addEventListener("input", renderSections);
    root.addEventListener("click", function (e) {
      if (e.target === backdrop || e.target.closest("[data-close-drawer]")) {
        if (!e.target.closest("a")) e.preventDefault();
        closeQuickRef();
        return;
      }
      var copyBtn = e.target.closest("button.copy");
      if (copyBtn && ctx.copy) ctx.copy(copyBtn);
    });
    root.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeQuickRef();
      }
    });

    renderSections();
    setTimeout(function () { input.focus(); }, 0);
  }

  // ---------- 4. Cluster Mode Modal ----------
  var clusterPollTimer = null;

  function shellQuote(s) {
    return "'" + String(s == null ? "" : s).replace(/'/g, "'\"'\"'") + "'";
  }

  function closeClusterModal() {
    if (clusterPollTimer) {
      clearInterval(clusterPollTimer);
      clusterPollTimer = null;
    }
    var root = document.getElementById("cluster-modal-root");
    if (root) root.innerHTML = "";
  }

  function openClusterModal(ctx, initialTab) {
    closeClusterModal();
    var root = document.getElementById("cluster-modal-root");
    if (!root) return;
    var bridge = CKAD.bridge;
    var mode = bridge && bridge.getMode ? bridge.getMode() : "sandbox";
    var statusInfo = bridge && bridge.getStatusInfo ? bridge.getStatusInfo() : null;
    var status = statusInfo ? statusInfo.state : (bridge && bridge.getStatus ? bridge.getStatus() : "disconnected");
    var codespacesUrl = (bridge && bridge.getCodespacesUrl && bridge.getCodespacesUrl()) || "https://codespaces.new/dariuszparys/ckad-drills";
    var defaultWs = (statusInfo && statusInfo.url) || (bridge && bridge.getUrl && bridge.getUrl()) || "ws://127.0.0.1:8766/ws";
    var baseUrl = (bridge && bridge.getSiteBaseUrl && bridge.getSiteBaseUrl()) || "https://dariuszparys.github.io/ckad-drills";

    var state = {
      tab: initialTab || (mode === "bridge" ? "existing" : "docker"),
      dockerStrategy: "auto", // "auto" | "kind"
      port: "8766",
      context: "",
      kubeconfig: "",
      wsUrl: defaultWs,
      detected: (statusInfo && statusInfo.clusterInfo) || null
    };

    function currentWsUrl() {
      var portNum = parseInt(state.port, 10);
      if (state.wsUrl && state.wsUrl !== defaultWs) return state.wsUrl;
      if (portNum > 0 && portNum <= 65535) return "ws://127.0.0.1:" + portNum + "/ws";
      return defaultWs;
    }

    function buildSetupCommand(forMode) {
      var cleanBase = baseUrl.replace(/\/+$/, "");
      var flags = ["--mode", forMode];
      if (forMode === "docker" && state.dockerStrategy === "kind") {
        flags.push("--kind");
      }
      if (forMode === "existing" && state.context.trim()) {
        flags.push("--context", shellQuote(state.context.trim()));
      }
      if (forMode === "existing" && state.kubeconfig.trim()) {
        flags.push("--kubeconfig", shellQuote(state.kubeconfig.trim()));
      }
      var portTrim = state.port.trim();
      if (portTrim && portTrim !== "8766") {
        flags.push("--port", shellQuote(portTrim));
      }
      if (cleanBase && cleanBase.indexOf("http") === 0 && cleanBase.indexOf("127.0.0.1") === -1 && cleanBase.indexOf("localhost") === -1) {
        flags.push("--base-url", shellQuote(cleanBase));
      }
      var scriptUrl = (cleanBase && cleanBase.indexOf("http") === 0 ? cleanBase : "https://dariuszparys.github.io/ckad-drills") + "/tools/connect-cluster.sh";
      return "curl -fsSL " + shellQuote(scriptUrl) + " | bash -s -- " + flags.join(" ");
    }

    function renderLiveBoxHtml() {
      var info = state.detected;
      var wsTarget = currentWsUrl();
      var httpTarget = (bridge && bridge.httpUrlFromWs) ? bridge.httpUrlFromWs(wsTarget) : "http://127.0.0.1:8766";
      if (info) {
        var nodeCount = Array.isArray(info.nodes) ? info.nodes.length : 0;
        var ctxOptions = (info.contexts || []).map(function (c) {
          return '<option value="' + esc(c) + '"' + (c === info.context ? " selected" : "") + ">" + esc(c) + "</option>";
        }).join("");
        return (
          '<div class="cluster-live-box is-ready">' +
          '<div style="min-width:0;flex:1">' +
          '<div style="font-weight:700;font-size:13px">● Local Bridge Ready (' + esc(httpTarget) + ")</div>" +
          '<div class="small" style="margin-top:2px">' +
          "Context: <strong>" + esc(info.context || "unknown") + "</strong>" +
          (info.k8sVersion ? " · " + esc(info.k8sVersion) : "") +
          " · " + nodeCount + " node" + (nodeCount === 1 ? "" : "s") +
          "</div>" +
          (ctxOptions
            ? '<div class="cluster-ctx-row"><span class="small" style="font-weight:600">Context:</span>' +
              '<select id="cluster-ctx-select" aria-label="Switch Kubernetes context">' + ctxOptions + "</select></div>"
            : "") +
          "</div>" +
          '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
          '<button class="btn-primary" type="button" data-connect-detected>' +
          (mode === "bridge" && status === "connected" ? "Reconnect" : "Connect Now") +
          "</button>" +
          (mode === "bridge" ? '<button class="btn-outlined" type="button" data-disconnect-bridge>Disconnect</button>' : "") +
          "</div>" +
          "</div>"
        );
      }
      return (
        '<div class="cluster-live-box is-waiting">' +
        '<div class="small muted">Waiting for local bridge on <code>' + esc(httpTarget) + "</code>… Run the command above in your terminal, then click Connect.</div>" +
        '<button class="btn-outlined" type="button" data-probe-bridge>Probe Now</button>' +
        "</div>"
      );
    }

    function renderTabBody() {
      if (state.tab === "sandbox") {
        return (
          '<div class="cluster-opt' + (mode === "sandbox" ? " active" : "") + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px">' +
          "<strong>⚡ Instant Browser Sandbox (Default)</strong>" +
          (mode === "sandbox" ? '<span class="review-tag" style="background:var(--md-sys-color-ok-container);color:var(--md-sys-color-on-ok-container)">Active</span>' : "") +
          "</div>" +
          '<p class="small" style="margin:6px 0 10px">Zero-install simulated 2-node Kubernetes v1.37 cluster running 100% locally in your browser. Supports kubectl, helm, docker/podman, Vim editing, live visualizer, and instant auto-grading across all 97 drills.</p>' +
          (mode !== "sandbox" ? '<button class="btn-primary" type="button" data-use-sandbox>Switch to Browser Sandbox</button>' : "") +
          "</div>"
        );
      }

      if (state.tab === "codespaces") {
        return (
          '<div class="cluster-opt">' +
          "<strong>☁ 1-Click GitHub Codespaces</strong>" +
          '<p class="small" style="margin:6px 0 10px">Opens a cloud devcontainer with Docker, a 2-node <code>kind</code> cluster (Calico CNI + metrics-server + ingress-nginx), <code>kubectl</code>, <code>helm</code>, and the WebSocket bridge pre-started.</p>' +
          '<a class="btn-primary" href="' + esc(codespacesUrl) + '" target="_blank" rel="noopener">Open in GitHub Codespaces</a>' +
          "</div>"
        );
      }

      var isDocker = state.tab === "docker";
      var cmd = buildSetupCommand(isDocker ? "docker" : "existing");
      var customWsHtml =
        '<details style="margin-top:10px">' +
        '<summary class="small muted" style="cursor:pointer">Custom / Remote Bridge WebSocket URL</summary>' +
        '<div class="ws-row">' +
        '<input id="bridge-ws-url" type="text" value="' + esc(currentWsUrl()) + '" aria-label="Bridge WebSocket URL">' +
        '<button class="btn-primary" type="button" data-connect-bridge>Connect</button>' +
        (mode === "bridge" ? '<button class="btn-outlined" type="button" data-disconnect-bridge>Disconnect</button>' : "") +
        "</div>" +
        "</details>";

      if (isDocker) {
        return (
          '<div class="cluster-opt' + (mode === "bridge" ? " active" : "") + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px">' +
          "<strong>🐳 Connect Local Docker as a Kubernetes Cluster</strong>" +
          '<span class="small muted">Status: <strong>' + esc(status) + "</strong></span>" +
          "</div>" +
          '<p class="small" style="margin:6px 0 8px">Uses your local Docker Desktop / OrbStack / Docker Engine — either an active Docker Kubernetes context or a fresh 2-node <code>kind</code> cluster with Calico CNI.</p>' +
          '<div class="cluster-choice-row">' +
          '<button type="button" class="cluster-choice' + (state.dockerStrategy === "auto" ? " is-active" : "") + '" data-docker-strategy="auto">' +
          '<div style="font-weight:700;font-size:12.5px">Auto-detect Docker K8s</div>' +
          '<div class="muted small">Uses Docker Desktop / OrbStack / kind if running, else creates kind</div>' +
          "</button>" +
          '<button type="button" class="cluster-choice' + (state.dockerStrategy === "kind" ? " is-active" : "") + '" data-docker-strategy="kind">' +
          '<div style="font-weight:700;font-size:12.5px">Create 2-node kind (Calico)</div>' +
          '<div class="muted small">Matches the 2-node + NetworkPolicy exam cluster in Docker</div>' +
          "</button>" +
          "</div>" +
          '<div class="cluster-form-grid">' +
          '<div class="cluster-field"><label for="cluster-port-input">Bridge Port</label><input id="cluster-port-input" type="text" value="' + esc(state.port) + '"></div>' +
          "</div>" +
          '<div class="small" style="font-weight:600;margin-bottom:4px">Run this one-line setup in your local terminal (no git clone needed):</div>' +
          '<div id="cluster-cmd-box">' + ctx.codeBlock(cmd, "bash") + "</div>" +
          '<div class="cluster-actions-row">' +
          '<button class="btn-tonal" type="button" data-download-script="docker">⬇ Download setup script (ckad-connect.sh)</button>' +
          "</div>" +
          '<div id="cluster-live-wrap">' + renderLiveBoxHtml() + "</div>" +
          '<p class="muted small" style="margin:8px 0 0">Browser note: Chromium &amp; Firefox connect directly from HTTPS to <code>ws://127.0.0.1</code>. In Safari, open <code>http://127.0.0.1:' + esc(state.port || "8766") + "</code> once the bridge starts.</p>" +
          customWsHtml +
          "</div>"
        );
      }

      return (
        '<div class="cluster-opt' + (mode === "bridge" ? " active" : "") + '">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px">' +
        "<strong>⎈ Connect Any Existing Kubernetes Cluster</strong>" +
        '<span class="small muted">Status: <strong>' + esc(status) + "</strong></span>" +
        "</div>" +
        '<p class="small" style="margin:6px 0 8px">Connect minikube, k3s, kind, Docker Desktop, OrbStack, or any remote kubeconfig context (EKS, GKE, AKS, homelab).</p>' +
        '<div class="cluster-form-grid">' +
        '<div class="cluster-field"><label for="cluster-ctx-input">Context (optional)</label><input id="cluster-ctx-input" type="text" placeholder="current context" value="' + esc(state.context) + '"></div>' +
        '<div class="cluster-field"><label for="cluster-kc-input">Kubeconfig path (optional)</label><input id="cluster-kc-input" type="text" placeholder="~/.kube/config" value="' + esc(state.kubeconfig) + '"></div>' +
        '<div class="cluster-field"><label for="cluster-port-input">Bridge Port</label><input id="cluster-port-input" type="text" value="' + esc(state.port) + '"></div>' +
        "</div>" +
        '<div class="small" style="font-weight:600;margin-bottom:4px">Run this in your local terminal to bridge your cluster:</div>' +
        '<div id="cluster-cmd-box">' + ctx.codeBlock(cmd, "bash") + "</div>" +
        '<div class="cluster-actions-row">' +
        '<button class="btn-tonal" type="button" data-download-script="existing">⬇ Download setup script (ckad-connect.sh)</button>' +
        "</div>" +
        '<div id="cluster-live-wrap">' + renderLiveBoxHtml() + "</div>" +
        '<p class="muted small" style="margin:8px 0 0">Browser note: Chromium &amp; Firefox connect directly from HTTPS to <code>ws://127.0.0.1</code>. In Safari, open <code>http://127.0.0.1:' + esc(state.port || "8766") + "</code> once the bridge starts.</p>" +
        customWsHtml +
        "</div>"
      );
    }

    function renderModal() {
      root.innerHTML =
        '<div class="overlay-backdrop" role="dialog" aria-modal="true" aria-label="Cluster Connection Mode">' +
        '<div class="modal-card">' +
        '<div class="modal-head">' +
        "<h2>⎈ Cluster Execution Mode</h2>" +
        '<button class="icon-btn" type="button" data-close-modal aria-label="Close">✕</button>' +
        "</div>" +
        '<div class="modal-body">' +
        '<div class="cluster-tabs" role="tablist">' +
        '<button type="button" class="cluster-tab' + (state.tab === "sandbox" ? " is-active" : "") + '" data-cluster-tab="sandbox">⚡ Sandbox</button>' +
        '<button type="button" class="cluster-tab' + (state.tab === "docker" ? " is-active" : "") + '" data-cluster-tab="docker">🐳 Local Docker → K8s</button>' +
        '<button type="button" class="cluster-tab' + (state.tab === "existing" ? " is-active" : "") + '" data-cluster-tab="existing">⎈ Any K8s Cluster</button>' +
        '<button type="button" class="cluster-tab' + (state.tab === "codespaces" ? " is-active" : "") + '" data-cluster-tab="codespaces">☁ Codespaces</button>' +
        "</div>" +
        '<div id="cluster-tab-body">' + renderTabBody() + "</div>" +
        "</div>" +
        "</div>" +
        "</div>";

      var backdrop = root.querySelector(".overlay-backdrop");
      var tabBodyEl = root.querySelector("#cluster-tab-body");

      function updateCommandOnly() {
        var box = root.querySelector("#cluster-cmd-box");
        if (box) {
          box.innerHTML = ctx.codeBlock(buildSetupCommand(state.tab === "docker" ? "docker" : "existing"), "bash");
        }
      }

      function updateLiveBox() {
        var wrap = root.querySelector("#cluster-live-wrap");
        if (wrap) wrap.innerHTML = renderLiveBoxHtml();
      }

      function runProbe() {
        if (!bridge || !bridge.probeUrl) return;
        bridge.probeUrl(currentWsUrl()).then(function (info) {
          if (!document.getElementById("cluster-live-wrap")) return;
          state.detected = info;
          updateLiveBox();
        });
      }

      function connectWs(targetUrl) {
        if (!bridge || !bridge.connect) {
          showToast("Bridge client not available", "error");
          return;
        }
        if (bridge.setMode) bridge.setMode("bridge");
        Promise.resolve(bridge.connect(targetUrl))
          .then(function () {
            if (ctx.onClusterModeChange) ctx.onClusterModeChange();
            showToast("Connected to cluster bridge", "ok");
          })
          .catch(function (err) {
            if (ctx.onClusterModeChange) ctx.onClusterModeChange();
            showToast("Bridge connection failed: " + (err && err.message ? err.message : "check server"), "error");
          });
        if (ctx.onClusterModeChange) ctx.onClusterModeChange();
        showToast("Connecting to cluster bridge at " + targetUrl + "…");
        closeClusterModal();
      }

      backdrop.addEventListener("input", function (e) {
        if (e.target.id === "cluster-port-input") {
          state.port = e.target.value;
          updateCommandOnly();
          var wsIn = root.querySelector("#bridge-ws-url");
          if (wsIn) wsIn.value = currentWsUrl();
        } else if (e.target.id === "cluster-ctx-input") {
          state.context = e.target.value;
          updateCommandOnly();
        } else if (e.target.id === "cluster-kc-input") {
          state.kubeconfig = e.target.value;
          updateCommandOnly();
        } else if (e.target.id === "bridge-ws-url") {
          state.wsUrl = e.target.value;
        }
      });

      backdrop.addEventListener("change", function (e) {
        if (e.target.id === "cluster-ctx-select" && bridge && bridge.switchContext) {
          var nextCtx = e.target.value;
          bridge.switchContext(nextCtx)
            .then(function (info) {
              state.detected = info;
              updateLiveBox();
              if (ctx.onClusterModeChange) ctx.onClusterModeChange();
              showToast("Switched context to " + nextCtx, "ok");
            })
            .catch(function (err) {
              showToast("Context switch failed: " + (err && err.message ? err.message : "error"), "error");
            });
        }
      });

      backdrop.addEventListener("click", function (e) {
        if (e.target === backdrop || e.target.closest("[data-close-modal]")) {
          closeClusterModal();
          return;
        }
        var tabBtn = e.target.closest("[data-cluster-tab]");
        if (tabBtn) {
          state.tab = tabBtn.dataset.clusterTab;
          root.querySelectorAll("[data-cluster-tab]").forEach(function (b) {
            b.classList.toggle("is-active", b.dataset.clusterTab === state.tab);
          });
          tabBodyEl.innerHTML = renderTabBody();
          if (state.tab === "docker" || state.tab === "existing") runProbe();
          return;
        }
        var stratBtn = e.target.closest("[data-docker-strategy]");
        if (stratBtn) {
          state.dockerStrategy = stratBtn.dataset.dockerStrategy;
          tabBodyEl.innerHTML = renderTabBody();
          return;
        }
        var copyBtn = e.target.closest("button.copy");
        if (copyBtn && ctx.copy) {
          ctx.copy(copyBtn);
          return;
        }
        var dlBtn = e.target.closest("[data-download-script]");
        if (dlBtn) {
          var cmdLine = buildSetupCommand(dlBtn.dataset.downloadScript);
          var content = "#!/usr/bin/env bash\nset -euo pipefail\n" + cmdLine + "\n";
          var blob = new Blob([content], { type: "text/x-shellscript" });
          var a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = "ckad-connect.sh";
          document.body.appendChild(a);
          a.click();
          setTimeout(function () {
            URL.revokeObjectURL(a.href);
            a.remove();
          }, 0);
          showToast("Downloaded ckad-connect.sh", "ok");
          return;
        }
        if (e.target.closest("[data-probe-bridge]")) {
          runProbe();
          return;
        }
        if (e.target.closest("[data-connect-detected]")) {
          connectWs(currentWsUrl());
          return;
        }
        if (e.target.closest("[data-use-sandbox]")) {
          if (bridge && bridge.setMode) bridge.setMode("sandbox");
          if (ctx.onClusterModeChange) ctx.onClusterModeChange();
          closeClusterModal();
          showToast("Switched to Browser Sandbox", "ok");
          return;
        }
        if (e.target.closest("[data-connect-bridge]")) {
          var urlInput = root.querySelector("#bridge-ws-url");
          connectWs((urlInput && urlInput.value.trim()) || currentWsUrl());
          return;
        }
        if (e.target.closest("[data-disconnect-bridge]")) {
          if (bridge && bridge.disconnect) bridge.disconnect();
          if (bridge && bridge.setMode) bridge.setMode("sandbox");
          if (ctx.onClusterModeChange) ctx.onClusterModeChange();
          closeClusterModal();
          showToast("Disconnected bridge; using Browser Sandbox");
        }
      });

      backdrop.addEventListener("keydown", function (e) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeClusterModal();
        }
      });

      if (state.tab === "docker" || state.tab === "existing") runProbe();
      clusterPollTimer = setInterval(function () {
        if (state.tab === "docker" || state.tab === "existing") runProbe();
      }, 2500);
    }

    renderModal();
  }

  // ---------- 5. Mock Exam Report ----------
  function renderMockReport(container, ctx) {
    var mock = ctx.chapters.find(function (c) { return c.mock; });
    if (!mock) return;
    var totalPoints = 0;
    var maxPoints = 0;
    var domainMap = Object.create(null);
    var flagged = [];
    var taskRows = [];

    mock.drills.forEach(function (d) {
      var p = ctx.store.drills[d.id] || {};
      var sc = p.score || [];
      var earned = 0;
      if (d.scoring && Array.isArray(d.scoring.checks)) {
        d.scoring.checks.forEach(function (c, i) {
          if (sc[i]) earned += c.points;
        });
      }
      var ptsMax = d.points || (d.scoring ? d.scoring.max : 0);
      totalPoints += earned;
      maxPoints += ptsMax;
      if (p.flagged) flagged.push(d);

      var domName = (d.source || "General").replace(/^Domain \d+:\s*/i, "").trim() || "General";
      if (!domainMap[domName]) domainMap[domName] = { earned: 0, max: 0, count: 0 };
      domainMap[domName].earned += earned;
      domainMap[domName].max += ptsMax;
      domainMap[domName].count += 1;

      taskRows.push({ drill: d, earned: earned, max: ptsMax, flagged: !!p.flagged });
    });

    var passMark = mock.passMark || 66;
    var passed = totalPoints >= passMark;

    var domHtml = Object.keys(domainMap)
      .map(function (name) {
        var dm = domainMap[name];
        var pct = dm.max ? Math.round((100 * dm.earned) / dm.max) : 0;
        return (
          '<div class="card">' +
          '<div style="font-weight:700;font-size:14px">' + esc(name) + "</div>" +
          '<div class="muted small">' + dm.earned + " / " + dm.max + " pts (" + pct + "%) · " + dm.count + " tasks</div>" +
          '<div class="bar"><span style="width:' + pct + '%"></span></div>' +
          "</div>"
        );
      })
      .join("");

    var flaggedHtml = flagged.length
      ? '<div style="margin-top:16px"><strong>Flagged for review (' + flagged.length + "):</strong> " +
        flagged.map(function (d) { return '<a class="chip" href="#/d/' + esc(d.id) + '">Task ' + esc(d.id.slice(5)) + ": " + esc(d.title) + "</a>"; }).join(" ") +
        "</div>"
      : "";

    container.innerHTML =
      '<section class="mock-report">' +
      '<div class="report-hero">' +
      "<div>" +
      '<div class="muted small">Mock Exam Report</div>' +
      '<div style="font-size:28px;font-weight:700;line-height:1.2">' + totalPoints + " / " + (maxPoints || 100) + " points</div>" +
      '<div class="muted small">Pass mark: ' + passMark + "/100</div>" +
      "</div>" +
      '<span class="report-badge ' + (passed ? "pass" : "fail") + '">' + (passed ? "✓ PASSING SCORE" : "✕ BELOW PASS MARK") + "</span>" +
      "</div>" +
      '<div class="cards" style="margin-top:16px">' + domHtml + "</div>" +
      flaggedHtml +
      '<h3 style="margin-top:20px;font-size:15px">Task Breakdown</h3>' +
      '<table class="list"><thead><tr><th>Task</th><th>Title</th><th>Score</th><th>Status</th></tr></thead><tbody>' +
      taskRows
        .map(function (r) {
          var st = r.earned === r.max ? "✓ Full" : r.earned > 0 ? "◐ Partial" : "○ 0 pts";
          return (
            "<tr>" +
            '<td><a href="#/d/' + esc(r.drill.id) + '">Task ' + esc(r.drill.id.slice(5)) + "</a></td>" +
            '<td><a href="#/d/' + esc(r.drill.id) + '">' + ctx.inline(r.drill.title) + "</a>" + (r.flagged ? " ⚑" : "") + "</td>" +
            "<td><strong>" + r.earned + "</strong> / " + r.max + "</td>" +
            '<td class="muted small">' + st + "</td>" +
            "</tr>"
          );
        })
        .join("") +
      "</tbody></table>" +
      "</section>";
  }

  CKAD.ui.Platform = {
    renderDashboard: renderDashboard,
    openCommandPalette: openCommandPalette,
    closeCommandPalette: closeCommandPalette,
    openQuickRef: openQuickRef,
    closeQuickRef: closeQuickRef,
    openClusterModal: openClusterModal,
    closeClusterModal: closeClusterModal,
    renderMockReport: renderMockReport,
    showToast: showToast,
    computeReadiness: computeReadiness
  };
})(typeof window !== "undefined" ? window : globalThis);
