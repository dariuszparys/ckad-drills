/* CKAD Interactive Learning Platform — Router, State Store, Workbench & Auto-Grader.
   Data comes from app/data.js; UI & Engine components attach to window.CKAD. */
(function () {
  "use strict";

  var DATA = window.DRILL_DATA;
  var CKAD = (window.CKAD = window.CKAD || {});
  var STORE_KEY = "ckad-drills-progress-v1";
  var MODE_KEY = "ckad-drills-mode";
  var THEME_KEY = "ckad-drills-theme";
  var SIDEBAR_KEY = "ckad-drills-sidebar";
  var SPLIT_KEY = "ckad-drills-split-pct";

  var chapters = DATA.chapters;
  var allDrills = [];
  chapters.forEach(function (ch) {
    ch.drills.forEach(function (d) {
      d.chapter = ch;
      allDrills.push(d);
    });
  });
  var byId = Object.fromEntries(allDrills.map(function (d) { return [d.id, d]; }));

  var CUR = DATA.curriculum || { domains: [], exam: "", examTitle: "The CKAD exam" };
  var domainBySlug = Object.fromEntries(CUR.domains.map(function (dom) { return [dom.slug, dom]; }));
  var compBySlug = {};
  CUR.domains.forEach(function (dom) {
    dom.competencies.forEach(function (c) {
      c.domain = dom;
      compBySlug[c.slug] = c;
    });
  });
  function domainLabel(dom) {
    return dom.title + (dom.weight ? " (" + dom.weight + "%)" : "");
  }

  var reading = localStorage.getItem(MODE_KEY) === "read";

  // ---------- progress store ----------
  var store = load();
  function load() {
    try {
      var parsed = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
      return Object.assign({ drills: {}, exam: {} }, parsed);
    } catch (e) {
      return { drills: {}, exam: {} };
    }
  }
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(store));
    } catch (e) { /* ignore storage quota errors */ }
  }
  function prog(id) {
    if (!store.drills[id]) {
      store.drills[id] = { hints: 0, verify: false, solution: false, solved: false, score: [] };
    }
    return store.drills[id];
  }
  function statusOf(id) {
    var p = store.drills[id];
    if (!p) return "todo";
    if (p.solved) return p.hints === 0 && !p.solution ? "clean" : "helped";
    if (p.solution) return "peeked";
    if (p.hints > 0 || p.verify) return "started";
    return "todo";
  }
  var STATUS = {
    todo: ["○", "Not started"],
    started: ["◐", "In progress"],
    clean: ["✓", "Solved without help"],
    helped: ["✓", "Solved with hints or solution"],
    peeked: ["👁", "Solution viewed, not marked solved"]
  };

  function touchPractice(p, isCleanSolve) {
    var now = Date.now();
    p.lastPracticed = now;
    if (p.solved) {
      var days = isCleanSolve ? 7 : 2;
      p.reviewDue = now + days * 86400 * 1000;
    } else {
      delete p.reviewDue;
    }
  }

  // ---------- markdown ----------
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  var DOCS = DATA.docs || {};
  var mdBase = "drills/";
  function resolvePath(u) {
    var parts = (mdBase + u).split("/");
    var out = [];
    parts.forEach(function (p) {
      if (p === "..") out.pop();
      else if (p && p !== ".") out.push(p);
    });
    return out.join("/");
  }
  function docRoute(u) {
    var path = resolvePath(u.split("#")[0]);
    return Object.prototype.hasOwnProperty.call(DOCS, path) ? "#/doc/" + path : null;
  }
  function fixLink(u) {
    if (/^(https?:|mailto:|#)/.test(u)) return u;
    return docRoute(u) || resolvePath(u);
  }
  function linkAttrs(href) {
    return href.startsWith("#") ? "" : ' target="_blank" rel="noopener"';
  }
  function inline(s) {
    var codes = [];
    s = String(s || "").replace(/`([^`]+)`/g, function (m, c) {
      codes.push(c);
      return "\u0000" + (codes.length - 1) + "\u0000";
    });
    s = esc(s);
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, t, u) {
      var href = fixLink(u);
      return '<a href="' + href + '"' + linkAttrs(href) + ">" + t + "</a>";
    });
    s = s.replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, function (m, u) {
      return '<a href="' + u + '" target="_blank" rel="noopener">' + u + "</a>";
    });
    s = s.replace(/\*\*([^*]+?)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,:;!?]|$)/g, "$1<em>$2</em>");
    s = s.replace(/\[ \]/g, "☐");
    s = s.replace(/\u0000(\d+)\u0000/g, function (m, i) {
      var c = codes[+i];
      var route = /\.md$/.test(c) && !/\s/.test(c) ? docRoute(c) : null;
      return route ? '<a href="' + route + '"><code>' + esc(c) + "</code></a>" : "<code>" + esc(c) + "</code>";
    });
    return s;
  }
  function splitRow(line) {
    var cells = [];
    var cur = "";
    var inCode = false;
    var body = line.trim().replace(/^\|/, "").replace(/\|$/, "");
    for (var idx = 0; idx < body.length; idx++) {
      var ch = body[idx];
      if (ch === "`") inCode = !inCode;
      if (ch === "|" && !inCode) {
        cells.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  }
  var FENCE = /^\s*```/;
  var LIST = /^(\s*)([-*]|\d+\.)\s+/;
  function isBlockStart(l) {
    return FENCE.test(l) || /^#{1,6} /.test(l) || /^>/.test(l) || /^\|/.test(l) || LIST.test(l) || /^---+\s*$/.test(l);
  }
  function codeBlock(code, lang, wrap) {
    return (
      '<div class="code' + (wrap ? " wrap" : "") + '">' +
      '<button class="copy" type="button" title="Copy">Copy</button>' +
      '<pre><code class="lang-' + esc(lang || "text") + '">' + esc(code) + "</code></pre></div>"
    );
  }
  // Verify blocks: each command (or run of commands) gets its own box, and its
  // trailing "# comment" is shown underneath, so what to look for stays visible
  // without scrolling and the Copy button copies the command only.
  var VERIFY_NOTE = /\s{2,}#\s+(.*)$/;
  function verifyHtml(src) {
    var lines = String(src || "").replace(/\r/g, "").split("\n");
    var out = [];
    var text = [];
    var i = 0;
    var hasNote = false;
    function flushText() {
      if (text.join("").trim()) out.push(md(text.join("\n")));
      text = [];
    }
    while (i < lines.length) {
      if (!FENCE.test(lines[i])) { text.push(lines[i]); i++; continue; }
      flushText();
      var items = [];
      var cmds = [];
      var flush = function (note) {
        if (note) hasNote = true;
        if (cmds.length) {
          items.push(
            '<div class="verify-item">' + codeBlock(cmds.join("\n"), "bash", true) +
            (note ? '<div class="verify-expect">' + esc(note) + "</div>" : "") + "</div>"
          );
        }
        cmds = [];
      };
      i++;
      while (i < lines.length && !FENCE.test(lines[i])) {
        var l = lines[i];
        i++;
        if (!l.trim()) continue;
        if (/^\s*#/.test(l)) {
          flush();
          items.push('<p class="verify-note">' + esc(l.replace(/^\s*#\s*/, "")) + "</p>");
          continue;
        }
        var m = VERIFY_NOTE.exec(l);
        if (m) { cmds.push(l.slice(0, m.index)); flush(m[1]); }
        else cmds.push(l);
      }
      i++;
      flush();
      out.push('<div class="verify-list">' + items.join("") + "</div>");
    }
    flushText();
    if (hasNote) out.unshift('<p class="muted small">Run these in your terminal. The line marked → under a command says what to look for in its output.</p>');
    return out.join("\n");
  }
  var LONG_CODE = 48;
  function paragraph(text) {
    var html = [];
    var re = /`([^`]+)`/g;
    var m, last = 0;
    function pushText(t) {
      t = t.replace(/^[\s.,;)]+/, "").replace(/[\s(,;]+$/, "");
      if (t.replace(/[\s.,;:()]/g, "")) html.push("<p>" + inline(t) + "</p>");
    }
    while ((m = re.exec(text))) {
      if (m[1].length < LONG_CODE || docRoute(m[1])) continue;
      pushText(text.slice(last, m.index));
      html.push(codeBlock(m[1], "bash", true));
      last = m.index + m[0].length;
    }
    pushText(text.slice(last));
    return html.join("\n");
  }
  function md(src, baseOverride) {
    var prevBase = mdBase;
    if (baseOverride !== undefined) mdBase = baseOverride;
    var lines = String(src || "").replace(/\r/g, "").split("\n");
    var out = [];
    var i = 0;
    while (i < lines.length) {
      var l = lines[i];
      if (FENCE.test(l)) {
        var indent = l.match(/^\s*/)[0].length;
        var lang = l.trim().slice(3).trim();
        var buf = [];
        i++;
        while (i < lines.length && !FENCE.test(lines[i])) {
          var lead = lines[i].match(/^\s*/)[0].length;
          buf.push(lines[i].slice(Math.min(indent, lead)));
          i++;
        }
        i++;
        out.push(codeBlock(buf.join("\n"), lang));
        continue;
      }
      if (!l.trim()) { i++; continue; }
      var m;
      if ((m = l.match(/^(#{1,6}) (.*)$/))) {
        var level = Math.min(6, m[1].length + 1);
        out.push("<h" + level + ">" + inline(m[2]) + "</h" + level + ">");
        i++; continue;
      }
      if (/^---+\s*$/.test(l)) { out.push("<hr>"); i++; continue; }
      if (/^>/.test(l)) {
        var bbuf = [];
        while (i < lines.length && /^>/.test(lines[i])) { bbuf.push(lines[i].replace(/^> ?/, "")); i++; }
        out.push("<blockquote>" + md(bbuf.join("\n")) + "</blockquote>");
        continue;
      }
      if (/^\|/.test(l)) {
        var rows = [];
        while (i < lines.length && /^\|/.test(lines[i])) { rows.push(lines[i]); i++; }
        var head = splitRow(rows[0]);
        var body = rows.slice(/^\|[\s:|-]+\|?\s*$/.test(rows[1] || "") ? 2 : 1);
        out.push(
          '<div class="table"><table><thead><tr>' +
          head.map(function (c) { return "<th>" + inline(c) + "</th>"; }).join("") +
          "</tr></thead><tbody>" +
          body.map(function (r) {
            return "<tr>" + splitRow(r).map(function (c) { return "<td>" + inline(c) + "</td>"; }).join("") + "</tr>";
          }).join("") +
          "</tbody></table></div>"
        );
        continue;
      }
      if ((m = l.match(LIST))) {
        var base = m[1].length;
        var ordered = /\d/.test(m[2]);
        var items = [];
        while (i < lines.length) {
          var cur = lines[i];
          var im = cur.match(LIST);
          if (im && im[1].length === base) {
            items.push([cur.slice(im[0].length)]);
            i++;
          } else if (cur.trim() && cur.match(/^\s*/)[0].length > base && items.length) {
            items[items.length - 1].push(cur.slice(Math.min(cur.match(/^\s*/)[0].length, base + 3)));
            i++;
          } else if (!cur.trim() && i + 1 < lines.length && lines[i + 1].match(/^\s*/)[0].length > base && items.length) {
            items[items.length - 1].push("");
            i++;
          } else if (
            !cur.trim() && i + 1 < lines.length && items.length &&
            (lines[i + 1].match(LIST) || [])[1] === m[1] &&
            /\d/.test(lines[i + 1].match(LIST)[2]) === ordered
          ) {
            i++;
          } else if (cur.trim() && !isBlockStart(cur) && items.length && (lines[i - 1] || "").trim()) {
            items[items.length - 1].push(cur);
            i++;
          } else break;
        }
        var tag = ordered ? "ol" : "ul";
        var start = ordered && parseInt(m[2], 10) !== 1 ? ' start="' + parseInt(m[2], 10) + '"' : "";
        out.push(
          "<" + tag + start + ">" +
          items.map(function (it) {
            var html = md(it.join("\n"));
            var single = html.match(/^<p>([\s\S]*?)<\/p>/);
            if (single && html.indexOf("<p>", 3) === -1) html = html.replace(/^<p>([\s\S]*?)<\/p>/, "$1");
            return "<li>" + html + "</li>";
          }).join("") +
          "</" + tag + ">"
        );
        continue;
      }
      var pbuf = [];
      while (i < lines.length && lines[i].trim() && !(pbuf.length && isBlockStart(lines[i]))) {
        pbuf.push(lines[i]);
        i++;
      }
      out.push(paragraph(pbuf.join(" ")));
    }
    mdBase = prevBase;
    return out.join("\n");
  }

  // ---------- helpers ----------
  var $main = document.getElementById("main");
  var $nav = document.getElementById("nav");
  var $crumbs = document.getElementById("topbar-crumbs");

  function fmt(sec) {
    var neg = sec < 0;
    sec = Math.abs(Math.round(sec));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return (neg ? "+" : "") + m + ":" + String(s).padStart(2, "0");
  }
  function badge(id) {
    var st = statusOf(id);
    return '<span class="badge st-' + st + '" title="' + esc(STATUS[st][1]) + '">' + STATUS[st][0] + "</span>";
  }
  function chapterSlug(ch) { return ch.file.replace(/\.md$/, ""); }
  function chapterBySlug(s) { return chapters.find(function (c) { return chapterSlug(c) === s; }); }
  function shortTitle(ch) { return ch.mock ? "Mock exam" : ch.title.replace(/^Chapter (\d+): /, "$1 · "); }
  function solvedIn(ids) { return ids.filter(function (id) { return /clean|helped/.test(statusOf(id)); }).length; }

  function copy(btn) {
    var codeEl = btn.parentElement.querySelector("code");
    if (!codeEl) return;
    var text = codeEl.textContent;
    function done() {
      btn.textContent = "Copied";
      setTimeout(function () { btn.textContent = "Copy"; }, 1200);
    }
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); done(); } finally { ta.remove(); }
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
  }

  function toast(msg, kind) {
    if (CKAD.ui && CKAD.ui.Platform && CKAD.ui.Platform.showToast) {
      CKAD.ui.Platform.showToast(msg, kind);
    }
  }

  // ---------- cluster / shell singleton for active workbench ----------
  var activeCluster = null;
  var activeShell = null;
  var activeDrillId = null;
  var activeTerminal = null;
  var activeEditor = null;
  var activeVisualizer = null;

  function ensureClusterAndShell() {
    if (!activeCluster && CKAD.k8s && CKAD.k8s.K8sCluster) {
      activeCluster = new CKAD.k8s.K8sCluster();
    }
    if (!activeShell && activeCluster && CKAD.shell && CKAD.shell.ShellSession) {
      activeShell = new CKAD.shell.ShellSession(activeCluster, {
        onOpenEditor: function (opts) {
          if (!activeEditor) return Promise.resolve(null);
          switchWorkbenchTab("editor");
          if (typeof activeEditor.openSession === "function") {
            return activeEditor.openSession(opts);
          }
          return Promise.resolve(null);
        },
        onClear: function () {
          if (activeTerminal && typeof activeTerminal.clear === "function") {
            activeTerminal.clear();
          }
        }
      });
    }
    return { cluster: activeCluster, shell: activeShell };
  }

  function initClusterForDrill(id, force) {
    var env = ensureClusterAndShell();
    if (!env.cluster) return env;
    if (force || activeDrillId !== id) {
      activeDrillId = id;
      if (CKAD.scenarios && typeof CKAD.scenarios.initDrill === "function") {
        CKAD.scenarios.initDrill(id, env.cluster);
      } else if (typeof env.cluster.reset === "function") {
        env.cluster.reset();
      }
    }
    return env;
  }

  function clusterMode() {
    return CKAD.bridge && CKAD.bridge.getMode ? CKAD.bridge.getMode() : "sandbox";
  }

  // The grader panel's resting text; it differs between sandbox and Real Cluster mode.
  function paintGraderIdle() {
    var resEl = document.getElementById("grader-results");
    var btn = document.getElementById("check-solution-btn");
    var badgeEl = document.getElementById("grader-score-badge");
    if (!resEl || !btn) return;
    var real = clusterMode() === "bridge";
    btn.disabled = false;
    if (badgeEl) badgeEl.textContent = "";
    resEl.innerHTML = real
      ? '<div class="muted small">Click <strong>Check Solution</strong> to read your cluster through the bridge (read-only) and run the same checks as the sandbox. What can\'t be read from the cluster is listed for you to check by hand.</div>'
      : '<div class="muted small">Solve the task in the terminal or YAML editor, then click <strong>Check Solution</strong> to verify every requirement automatically.</div>';
  }

  var lastClusterMode = clusterMode();

  function updateClusterPills() {
    var mode = clusterMode();
    if (mode !== lastClusterMode) {
      lastClusterMode = mode;
      paintGraderIdle();
    }
    var statusObj = CKAD.bridge && CKAD.bridge.getStatusInfo ? CKAD.bridge.getStatusInfo() : null;
    var state = statusObj ? statusObj.state : "disconnected";
    var ctxName = statusObj && statusObj.clusterInfo && statusObj.clusterInfo.context ? statusObj.clusterInfo.context : "";
    var label = mode === "bridge"
      ? (state === "connected"
          ? ("Real Cluster" + (ctxName ? " · " + ctxName : ""))
          : state === "connecting" ? "Connecting…" : "Bridge Offline")
      : "Browser Sandbox";
    document.querySelectorAll(".cluster-pill").forEach(function (el) {
      el.dataset.mode = mode;
      el.dataset.state = mode === "bridge" ? state : "connected";
      var txt = el.querySelector(".cluster-pill-text");
      if (txt) txt.textContent = label;
    });
  }

  if (CKAD.bridge && typeof CKAD.bridge.onStatusChange === "function") {
    CKAD.bridge.onStatusChange(updateClusterPills);
  }

  // ---------- context object for Platform UI ----------
  function getCtx() {
    return {
      DATA: DATA,
      CUR: CUR,
      DOCS: DOCS,
      chapters: chapters,
      allDrills: allDrills,
      byId: byId,
      compBySlug: compBySlug,
      store: store,
      statusOf: statusOf,
      shortTitle: shortTitle,
      chapterSlug: chapterSlug,
      inline: inline,
      md: md,
      codeBlock: codeBlock,
      copy: copy,
      onExport: exportProgress,
      onImport: importProgress,
      onClusterModeChange: function () {
        updateClusterPills();
        if (!location.hash || location.hash === "#/" || location.hash === "#") route();
      }
    };
  }

  function exportProgress() {
    var payload = JSON.stringify({
      version: 1,
      exportedAt: new Date().toISOString(),
      progress: store
    }, null, 2);
    var blob = new Blob([payload], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "ckad-drills-progress.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast("Exported progress JSON", "ok");
  }

  function importProgress() {
    var input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.onchange = function () {
      var file = input.files && input.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var data = JSON.parse(String(reader.result || "{}"));
          var incoming = data.progress || data;
          if (!incoming || typeof incoming.drills !== "object") {
            throw new Error("Invalid progress JSON format");
          }
          store = Object.assign({ drills: {}, exam: {} }, incoming);
          save();
          route();
          toast("Imported progress successfully", "ok");
        } catch (err) {
          toast("Import failed: " + (err && err.message ? err.message : "invalid file"), "error");
        }
      };
      reader.readAsText(file);
    };
    input.click();
  }

  // ---------- sidebar & topbar ----------
  function renderNav(activeId, activeCh, activeCur) {
    var solved = allDrills.filter(function (d) { return /clean|helped/.test(statusOf(d.id)); }).length;
    document.getElementById("overall").textContent = solved + " / " + allDrills.length + " solved";
    var cur =
      '<details class="navch navcur"' + (activeCur ? " open" : "") + ">" +
      '<summary><a href="#/cur">Curriculum</a><span class="count">v1.37</span></summary><ul>' +
      '<li' + (activeCur === "exam" ? ' class="active"' : "") + '><a href="#/cur">' + esc(CUR.examTitle) + "</a></li>" +
      CUR.domains.map(function (dom) {
        return (
          '<li' + (activeCur === dom.slug ? ' class="active"' : "") + '><a href="#/cur/' + dom.slug + '">' +
          '<span class="nav-title">' + esc(dom.title) + "</span>" +
          (dom.weight ? ' <span class="nid">' + dom.weight + "%</span>" : "") +
          "</a></li>"
        );
      }).join("") +
      "</ul></details>";

    $nav.innerHTML =
      cur +
      chapters.map(function (ch) {
        var done = ch.drills.filter(function (d) { return /clean|helped/.test(statusOf(d.id)); }).length;
        var open = activeCh === ch ? " open" : "";
        return (
          '<details class="navch"' + open + ">" +
          '<summary><a href="#/ch/' + chapterSlug(ch) + '">' + esc(shortTitle(ch)) + '</a>' +
          '<span class="count">' + done + "/" + ch.drills.length + "</span></summary><ul>" +
          ch.drills.map(function (d) {
            return (
              '<li' + (d.id === activeId ? ' class="active"' : "") + '><a href="#/d/' + d.id + '">' +
              badge(d.id) +
              '<span class="nid">' + (ch.mock ? "T" + d.id.slice(5) : d.id) + "</span> " +
              '<span class="nav-title">' + inline(d.title) + "</span></a></li>"
            );
          }).join("") +
          "</ul></details>"
        );
      }).join("");

    var act = $nav.querySelector("li.active");
    if (act) act.scrollIntoView({ block: "nearest" });
  }

  function setTopbarCrumbs(html) {
    if ($crumbs) $crumbs.innerHTML = html || "";
  }

  // ---------- timers ----------
  var tick = null;
  function stopTick() { if (tick) clearInterval(tick); tick = null; }

  function drillTimer(root, minutes) {
    var el = root.querySelector(".timer");
    if (!el) return;
    var limit = (minutes || 5) * 60;
    var elapsed = 0, running = false, last = 0;
    var disp = el.querySelector(".t-disp"), btn = el.querySelector(".t-start");
    function paint() {
      disp.textContent = fmt(limit - elapsed);
      el.classList.toggle("over", elapsed > limit);
      el.classList.toggle("running", running);
      btn.textContent = running ? "Pause" : elapsed ? "Resume" : "Start timer";
    }
    btn.onclick = function () {
      running = !running;
      last = Date.now();
      if (running && !tick) {
        tick = setInterval(function () {
          if (running) {
            var n = Date.now();
            elapsed += (n - last) / 1000;
            last = n;
            paint();
          }
        }, 250);
      }
      paint();
    };
    el.querySelector(".t-reset").onclick = function () { running = false; elapsed = 0; paint(); };
    root.getElapsed = function () { return elapsed; };
    paint();
  }

  function examRemaining() {
    var ex = store.exam;
    if (!ex.start) return null;
    var used = (ex.stoppedAt || Date.now()) - ex.start;
    return DATA.chapters.find(function (c) { return c.mock; }).minutes * 60 - used / 1000;
  }
  function examClock(root) {
    var el = root.querySelector(".examclock");
    if (!el) return;
    var disp = el.querySelector(".t-disp"), btn = el.querySelector(".t-start");
    function paint() {
      var r = examRemaining();
      var ex = store.exam;
      disp.textContent = r === null ? "120:00" : fmt(r);
      el.classList.toggle("over", r !== null && r < 0);
      el.classList.toggle("running", !!ex.start && !ex.stoppedAt);
      btn.textContent = !ex.start ? "Start exam (120 min)" : ex.stoppedAt ? "Resume" : "Pause";
    }
    btn.onclick = function () {
      var ex = store.exam;
      if (!ex.start) ex.start = Date.now();
      else if (ex.stoppedAt) { ex.start += Date.now() - ex.stoppedAt; delete ex.stoppedAt; }
      else ex.stoppedAt = Date.now();
      save(); paint();
    };
    el.querySelector(".t-reset").onclick = function () {
      if (!confirm("Reset the exam clock?")) return;
      store.exam = {}; save(); paint();
    };
    paint();
    tick = setInterval(paint, 500);
  }

  // ---------- pages ----------
  function scoreOf(d) {
    var sc = (store.drills[d.id] || {}).score || [];
    return d.scoring.checks.reduce(function (a, c, i) { return a + (sc[i] ? c.points : 0); }, 0);
  }

  function examScore() {
    var mock = chapters.find(function (c) { return c.mock; });
    return mock.drills.reduce(function (sum, d) { return sum + scoreOf(d); }, 0);
  }

  function renderHome() {
    renderNav(null, null);
    setTopbarCrumbs("Dashboard");
    if (CKAD.ui && CKAD.ui.Platform && CKAD.ui.Platform.renderDashboard) {
      CKAD.ui.Platform.renderDashboard($main, getCtx());
    }
  }

  function renderChapter(ch) {
    renderNav(null, ch);
    setTopbarCrumbs('<a href="#/">Dashboard</a> › ' + esc(shortTitle(ch)));
    var rows = ch.drills.map(function (d) {
      var p = store.drills[d.id] || {};
      return (
        "<tr><td>" + badge(d.id) + "</td>" +
        '<td><a href="#/d/' + d.id + '">' + (ch.mock ? "Task " + d.id.slice(5) : d.id) + "</a></td>" +
        '<td><a href="#/d/' + d.id + '">' + inline(d.title) + "</a>" + (p.flagged ? ' <span title="Flagged">⚑</span>' : "") + "</td>" +
        '<td class="muted">' + (d.minutes ? d.minutes + " min" : "") + "</td>" +
        (ch.mock ? "<td>" + scoreOf(d) + "/" + d.points + "</td>" : "") +
        "</tr>"
      );
    }).join("");

    $main.innerHTML =
      '<div class="page">' +
      '<p class="crumbs"><a href="#/">Dashboard</a></p>' +
      "<h1>" + esc(ch.title) + "</h1>" +
      (ch.mock
        ? '<div class="examclock timer big"><span class="t-disp"></span><button class="t-start"></button><button class="t-reset link">reset</button></div>' +
          '<p class="score">Score: <strong>' + examScore() + "</strong> / 100 · pass mark " + ch.passMark + "</p>" +
          '<div id="mock-report-host"></div>'
        : "") +
      '<table class="list"><thead><tr><th></th><th>#</th><th>Drill</th><th>Time</th>' + (ch.mock ? "<th>Score</th>" : "") + "</tr></thead><tbody>" + rows + "</tbody></table>" +
      '<p style="margin-top:18px"><button class="reset-btn" data-reset="chapter:' + chapterSlug(ch) + '">↺ Reset ' + (ch.mock ? "mock exam (scores and clock)" : "this chapter") + "</button></p>" +
      "<h2>" + (ch.mock ? "Rules and setup" : "Chapter setup") + "</h2>" +
      '<div class="md">' + md(ch.intro) + "</div>" +
      "</div>";

    if (ch.mock) {
      examClock($main);
      var reportHost = document.getElementById("mock-report-host");
      if (reportHost && CKAD.ui && CKAD.ui.Platform && CKAD.ui.Platform.renderMockReport) {
        CKAD.ui.Platform.renderMockReport(reportHost, getCtx());
      }
    }
    window.scrollTo(0, 0);
  }

  function renderDoc(path) {
    renderNav(null, null);
    setTopbarCrumbs('<a href="#/">Dashboard</a> › ' + esc(path));
    var base = path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
    var html = md(DOCS[path], base);
    $main.innerHTML =
      '<div class="page doc">' +
      '<p class="crumbs"><a href="#/">Dashboard</a> › ' + esc(path) + "</p>" +
      '<div class="md">' + html + "</div>" +
      "</div>";
    window.scrollTo(0, 0);
  }

  function practiceList(ids) {
    return (
      '<ul class="practice">' +
      ids.map(function (id) {
        var d = byId[id];
        return (
          "<li>" + badge(id) + '<a href="#/d/' + id + '"><span class="nid">' +
          (d.chapter.mock ? "Mock " + id.slice(5) : id) + "</span> " + inline(d.title) + "</a>" +
          (d.minutes ? ' <span class="muted small">' + d.minutes + " min</span>" : "") + "</li>"
        );
      }).join("") +
      "</ul>"
    );
  }
  function curMd(src) { return md(src, "curriculum/"); }

  function renderExam() {
    renderNav(null, null, "exam");
    setTopbarCrumbs('<a href="#/">Dashboard</a> › Curriculum');
    var first = CUR.domains[0];
    $main.innerHTML =
      '<div class="page doc cur">' +
      '<p class="crumbs"><a href="#/">Dashboard</a> › Curriculum</p>' +
      "<h1>" + esc(CUR.examTitle) + "</h1>" +
      '<div class="md">' + curMd(CUR.exam) + "</div>" +
      '<nav class="pager"><span></span>' + (first ? '<a href="#/cur/' + first.slug + '">' + esc(domainLabel(first)) + " →</a>" : "") + "</nav>" +
      "</div>";
    window.scrollTo(0, 0);
  }

  function renderDomain(dom, compSlug) {
    renderNav(null, null, dom.slug);
    setTopbarCrumbs('<a href="#/">Dashboard</a> › <a href="#/cur">Curriculum</a> › ' + esc(dom.title));
    var i = CUR.domains.indexOf(dom);
    var prev = CUR.domains[i - 1], next = CUR.domains[i + 1];
    $main.innerHTML =
      '<div class="page doc cur">' +
      '<p class="crumbs"><a href="#/">Dashboard</a> › <a href="#/cur">Curriculum</a></p>' +
      "<h1>" + esc(domainLabel(dom)) + "</h1>" +
      (dom.note ? '<p class="muted">' + esc(dom.note) + "</p>" : "") +
      '<div class="md">' + curMd(dom.intro) + "</div>" +
      '<ol class="toc">' +
      dom.competencies.map(function (c) {
        return '<li><a href="#/cur/' + dom.slug + "/" + c.slug + '">' + esc(c.title) + '</a> <span class="muted small">' + solvedIn(c.drills) + "/" + c.drills.length + " drills solved</span></li>";
      }).join("") +
      "</ol>" +
      dom.competencies.map(function (c) {
        return (
          '<section class="comp" id="c-' + c.slug + '">' +
          "<h2>" + esc(c.title) + "</h2>" +
          '<div class="md">' + curMd(c.body) + "</div>" +
          "<h4>Practise it</h4>" + practiceList(c.drills) +
          "</section>"
        );
      }).join("") +
      '<nav class="pager">' +
      (prev ? '<a href="#/cur/' + prev.slug + '">← ' + esc(domainLabel(prev)) + "</a>" : '<a href="#/cur">← ' + esc(CUR.examTitle) + "</a>") +
      (next ? '<a href="#/cur/' + next.slug + '">' + esc(domainLabel(next)) + " →</a>" : "<span></span>") +
      "</nav></div>";
    var target = compSlug && document.getElementById("c-" + compSlug);
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }

  // ---------- Workbench Tab & Resizer helpers ----------
  var currentTab = "terminal";
  function switchWorkbenchTab(tab) {
    currentTab = tab;
    var right = $main.querySelector(".workbench-right");
    if (!right) return;
    right.querySelectorAll(".wb-tab").forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.tab === tab);
    });
    right.querySelectorAll(".wb-panel").forEach(function (panel) {
      panel.classList.toggle("active", panel.dataset.tabPanel === tab);
    });
    if (tab === "terminal" && activeTerminal && typeof activeTerminal.focus === "function") {
      activeTerminal.focus();
    }
    if (tab === "editor" && activeEditor) {
      if (typeof activeEditor.refreshFiles === "function") activeEditor.refreshFiles();
      if (typeof activeEditor.focus === "function") activeEditor.focus();
    }
    if (tab === "visualizer" && activeVisualizer && typeof activeVisualizer.render === "function") {
      activeVisualizer.render();
    }
  }

  function setupResizer(workbenchEl) {
    var resizer = workbenchEl.querySelector(".workbench-resizer");
    var left = workbenchEl.querySelector(".workbench-left");
    if (!resizer || !left) return;
    var saved = parseFloat(localStorage.getItem(SPLIT_KEY));
    if (saved >= 28 && saved <= 70) {
      left.style.setProperty("--wb-left-width", saved + "%");
    }
    resizer.addEventListener("mousedown", function (e) {
      e.preventDefault();
      resizer.classList.add("dragging");
      function onMove(ev) {
        var rect = workbenchEl.getBoundingClientRect();
        if (!rect.width) return;
        var pct = ((ev.clientX - rect.left) / rect.width) * 100;
        pct = Math.max(28, Math.min(70, pct));
        left.style.setProperty("--wb-left-width", pct.toFixed(1) + "%");
        try { localStorage.setItem(SPLIT_KEY, pct.toFixed(1)); } catch (err) {}
      }
      function onUp() {
        resizer.classList.remove("dragging");
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      }
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  }

  // ---------- Drill Workbench View ----------
  function renderDrill(d) {
    var ch = d.chapter;
    renderNav(d.id, ch);
    setTopbarCrumbs(
      '<a href="#/">Dashboard</a> › <a href="#/ch/' + chapterSlug(ch) + '">' + esc(shortTitle(ch)) + "</a> › " +
      esc(ch.mock ? "Task " + d.id.slice(5) : d.id)
    );

    var p = reading
      ? { hints: d.hints.length, solution: true, verify: true, explain: true, solved: false, score: [] }
      : prog(d.id);
    var idx = allDrills.indexOf(d);
    var prev = allDrills[idx - 1], next = allDrills[idx + 1];
    var label = ch.mock ? "Task " + d.id.slice(5) : d.id;
    var meta = [
      d.minutes ? "⏱ " + d.minutes + " min" : "",
      ch.mock ? d.points + " points" : "",
      d.source ? inline(d.source) : ""
    ].filter(Boolean).join(" · ");
    var chips = (d.competencies || [])
      .map(function (c) { return compBySlug[c.slug]; })
      .filter(Boolean)
      .map(function (c) {
        return '<a class="chip" href="#/cur/' + c.domain.slug + "/" + c.slug + '" title="' + esc(c.domain.title) + '">' + esc(c.title) + "</a>";
      }).join("");

    var timerHtml = reading ? "" : ch.mock
      ? '<div class="examclock timer"><span class="t-disp"></span><button class="t-start"></button><button class="t-reset link">reset</button></div>'
      : '<div class="timer"><span class="t-disp"></span><button class="t-start"></button><button class="t-reset link">reset</button></div>';

    var env = reading ? { cluster: null, shell: null } : initClusterForDrill(d.id, false);
    var strictMode = ch.mock && store.exam.strictMode !== false;

    var mockStripHtml = "";
    if (ch.mock) {
      mockStripHtml =
        '<div class="mock-strip">' +
        '<div class="mock-strip-tasks">' +
        ch.drills.map(function (mdrill) {
          var mp = store.drills[mdrill.id] || {};
          var st = statusOf(mdrill.id);
          var cls = "mock-pill" +
            (mdrill.id === d.id ? " active" : "") +
            (/clean|helped/.test(st) ? " solved" : "") +
            (mp.flagged ? " flagged" : "");
          return '<a class="' + cls + '" href="#/d/' + mdrill.id + '">T' + mdrill.id.slice(5) + "</a>";
        }).join("") +
        "</div>" +
        '<div class="mock-strip-actions">' +
        (reading ? "" :
          '<button class="pill-btn" type="button" id="mock-flag-btn">' + (p.flagged ? "⚑ Flagged" : "⚐ Flag") + "</button>" +
          '<button class="pill-btn" type="button" id="mock-strict-btn" title="Toggle Exam Strict Mode (hides Visualizer)">' + (strictMode ? "🔒 Strict: ON" : "🔓 Strict: OFF") + "</button>" +
          '<button class="btn-primary" style="padding:5px 12px;font-size:12px" type="button" id="mock-finish-btn">Finish &amp; Grade Exam</button>'
        ) +
        "</div>" +
        "</div>" +
        (strictMode && !reading
          ? '<div class="strict-banner"><span>🔒 Exam Strict Mode active — Cluster Visualizer is hidden to simulate the real CKAD terminal environment.</span><span class="small">Use <code>kubectl</code> in the terminal.</span></div>'
          : "");
    }

    var graderHtml = !reading
      ? '<section class="grader-panel" id="grader-panel">' +
        '<div class="grader-head">' +
        '<div class="grader-title">✅ Live Auto-Grader <span class="muted small" id="grader-score-badge"></span></div>' +
        '<button class="btn-primary" type="button" id="check-solution-btn" style="padding:6px 14px;font-size:13px">Check Solution</button>' +
        "</div>" +
        '<div class="grader-body" id="grader-results">' +
        '<div class="muted small">Solve the task in the terminal or YAML editor, then click <strong>Check Solution</strong> to verify every requirement automatically.</div>' +
        "</div>" +
        "</section>"
      : "";

    var leftHtml =
      '<div class="workbench-left drill">' +
      '<p class="crumbs"><a href="#/">Dashboard</a> › <a href="#/ch/' + chapterSlug(ch) + '">' + esc(shortTitle(ch)) + "</a></p>" +
      '<div class="drill-head">' +
      '<div><h1><span class="nid">' + label + "</span> " + inline(d.title) + '</h1><div class="muted small">' + meta + "</div></div>" +
      timerHtml +
      "</div>" +
      (chips ? '<p class="chips"><span class="muted small">Curriculum:</span> ' + chips + "</p>" : "") +
      (reading ? '<p class="readnote">Read mode: hints, solution and explanation are shown, and nothing is recorded. Switch to Practice in the sidebar to use the interactive lab.</p>' : "") +
      '<details class="setup"><summary>' + (ch.mock ? "Exam rules and setup script" : "Chapter setup (cluster / minikube)") + '</summary><div class="md">' + md(ch.intro) + "</div></details>" +
      '<section class="task md">' + md(d.task) + "</section>" +
      graderHtml +
      '<section class="steps">' +
      d.hints.map(function (hint, i) {
        return '<div class="step hint" data-step="hint' + i + '"><button class="reveal" data-act="hint" data-n="' + i + '">💡 Show hint ' + (i + 1) + '</button><div class="body md">' + md(hint) + "</div></div>";
      }).join("") +
      '<div class="step sol" data-step="solution"><button class="reveal" data-act="solution">📖 Show solution</button><div class="body md">' + md(d.solution) + "</div></div>" +
      (d.verify ? '<div class="step ver" data-step="verify"><button class="reveal" data-act="verify">🔎 Show verify commands</button><div class="body md">' + verifyHtml(d.verify) + "</div></div>" : "") +
      (d.explanation ? '<div class="step exp" data-step="explain"><button class="reveal" data-act="explain"></button><div class="body md">' + md(d.explanation) + "</div></div>" : "") +
      (ch.mock && !reading
        ? '<div class="step score-step" data-step="score"><button class="reveal" data-act="score">🧮 Score checklist (' + d.points + ' pts)</button><div class="body"><p class="muted small">Updated automatically by Check Solution, or check items manually for Real Cluster mode.</p>' +
          d.scoring.checks.map(function (c, i) {
            return '<label class="check"><input type="checkbox" data-i="' + i + '"' + (p.score && p.score[i] ? " checked" : "") + "> " + inline(c.text) + ' <span class="muted">(' + c.points + ")</span></label>";
          }).join("") +
          '<p class="score">Task score: <strong class="tscore">' + scoreOf(d) + "</strong> / " + d.points + "</p></div></div>"
        : "") +
      "</section>" +
      (reading ? "" :
        '<div class="actions">' +
        '<button class="solved-btn"></button>' +
        '<button class="reset-btn" data-reset="drill:' + d.id + '" title="Hide hints and solution again and clear the solved mark">↺ Reset drill</button>' +
        '<span class="muted small status-line"></span>' +
        "</div>"
      ) +
      '<nav class="pager">' +
      (prev ? '<a href="#/d/' + prev.id + '">← ' + (prev.chapter.mock ? "Task " + prev.id.slice(5) : prev.id) + " " + inline(prev.title) + "</a>" : "<span></span>") +
      (next ? '<a href="#/d/' + next.id + '">' + (next.chapter.mock ? "Task " + next.id.slice(5) : next.id) + " " + inline(next.title) + " →</a>" : "<span></span>") +
      "</nav>" +
      "</div>";

    var rightHtml = reading ? "" :
      '<div class="workbench-resizer" role="separator" aria-orientation="vertical" title="Drag to resize panes"></div>' +
      '<div class="workbench-right">' +
      '<div class="wb-toolbar">' +
      '<div class="wb-tabs" role="tablist">' +
      '<button class="wb-tab active" type="button" data-tab="terminal" role="tab">Terminal</button>' +
      '<button class="wb-tab" type="button" data-tab="editor" role="tab">YAML / Files</button>' +
      '<button class="wb-tab" type="button" data-tab="visualizer" role="tab">Cluster Visualizer</button>' +
      "</div>" +
      '<div class="wb-tools">' +
      '<button class="pill-btn cluster-pill" type="button" id="wb-cluster-pill"><span class="status-dot"></span><span class="cluster-pill-text">Browser Sandbox</span></button>' +
      '<button class="pill-btn" type="button" id="wb-split-btn" title="Toggle side-by-side Terminal + Editor/Visualizer">◫ Split</button>' +
      '<button class="pill-btn" type="button" id="wb-reset-lab-btn" title="Re-seed initial broken state & files for this drill">↺ Reset Lab</button>' +
      "</div>" +
      "</div>" +
      '<div class="wb-panels">' +
      '<div class="wb-panel active" data-tab-panel="terminal"></div>' +
      '<div class="wb-panel" data-tab-panel="editor"></div>' +
      '<div class="wb-panel" data-tab-panel="visualizer"></div>' +
      "</div>" +
      "</div>";

    $main.innerHTML =
      '<div class="drill-shell' + (reading ? " read-mode" : "") + '">' +
      mockStripHtml +
      '<div class="workbench">' + leftHtml + rightHtml + "</div>" +
      "</div>";

    var root = $main.querySelector(".workbench-left");
    if (!reading) {
      if (ch.mock) examClock(root);
      else drillTimer(root, d.minutes);
      paintGraderIdle();
    }

    function paint() {
      root.querySelectorAll(".step.hint").forEach(function (el, i) {
        el.classList.toggle("open", p.hints > i);
        el.classList.toggle("locked", p.hints < i);
        el.querySelector(".reveal").textContent = (p.hints > i ? "💡 Hint " : "💡 Show hint ") + (i + 1);
      });
      var nextHint = p.hints < d.hints.length ? d.hints.length - p.hints : 0;
      var solStep = root.querySelector(".step.sol");
      solStep.classList.toggle("open", p.solution);
      solStep.querySelector(".reveal").textContent = p.solution
        ? "📖 Solution"
        : nextHint
        ? "📖 Show solution (" + nextHint + " hint" + (nextHint > 1 ? "s" : "") + " left; try those first)"
        : "📖 Show solution";
      var ver = root.querySelector(".step.ver");
      if (ver) ver.classList.toggle("open", p.verify);
      var sc = root.querySelector(".score-step");
      if (sc) sc.classList.toggle("open", !!p.scoreOpen);
      var exp = root.querySelector(".step.exp");
      if (exp) {
        var unlocked = p.solution || p.solved;
        exp.classList.toggle("open", unlocked && !!p.explain);
        exp.classList.toggle("locked-exp", !unlocked);
        exp.querySelector(".reveal").textContent = !unlocked
          ? "🎓 Explanation (unlocks when you solve the drill or open the solution)"
          : p.explain ? "🎓 Why it works" : "🎓 Show explanation: why it works";
      }
      if (reading) return;
      var btn = root.querySelector(".solved-btn");
      btn.textContent = p.solved ? "✓ Marked as solved (undo)" : "Mark as solved";
      btn.classList.toggle("on", p.solved);
      var st = statusOf(d.id);
      root.querySelector(".status-line").innerHTML =
        badge(d.id) + " " + STATUS[st][1] +
        (p.hints ? " · " + p.hints + " hint" + (p.hints > 1 ? "s" : "") + " used" : "") +
        (p.solution ? " · solution viewed" : "") +
        (p.time ? " · solved in " + fmt(p.time) : "");
      var flagBtn = document.getElementById("mock-flag-btn");
      if (flagBtn) flagBtn.textContent = p.flagged ? "⚑ Flagged" : "⚐ Flag";
      renderNav(d.id, ch);
    }

    function runAutoGrader() {
      var resEl = document.getElementById("grader-results");
      var badgeEl = document.getElementById("grader-score-badge");
      if (!resEl) return;
      if (!CKAD.scenarios || typeof CKAD.scenarios.gradeDrill !== "function" || !env.cluster) {
        resEl.innerHTML = '<div class="muted small">Auto-grader unavailable in this environment.</div>';
        return;
      }
      if (clusterMode() === "bridge") return runRealGrader(resEl, badgeEl);
      showReport(CKAD.scenarios.gradeDrill(d.id, env.cluster), resEl, badgeEl);
    }

    // Real Cluster mode without a usable bridge: the requirements as a list to compare by hand.
    function showManualChecklist(resEl, badgeEl, why) {
      var scenario = typeof CKAD.scenarios.get === "function" ? CKAD.scenarios.get(d.id) : null;
      var checks = scenario ? scenario.checks : [];
      resEl.innerHTML =
        '<div class="muted small">' + why + " " +
        (d.verify ? "Run the <strong>verify commands</strong> below and compare" : "Compare your cluster") +
        (checks.length ? " with this list, then " : ", then ") +
        (ch.mock ? "tick the score checklist" : "click <strong>Mark as solved</strong>") + ".</div>" +
        checks.map(function (c) {
          var pts = typeof c.points === "number" ? c.points : 1;
          return (
            '<div class="grader-check manual"><span class="grader-icon">○</span><div style="min-width:0;flex:1">' +
            esc(c.label) + (ch.mock ? ' <span class="muted">(' + pts + " pts)</span>" : "") + "</div></div>"
          );
        }).join("");
      if (badgeEl) badgeEl.textContent = checks.length ? checks.length + " to check by hand" : "";
      if (d.verify && !p.verify) { p.verify = true; save(); paint(); }
    }

    function runRealGrader(resEl, badgeEl) {
      // Grading uses the bridge's HTTP side, so it works whether or not the terminal is connected.
      var bridge = CKAD.bridge;
      if (!bridge || !CKAD.realGrader || typeof bridge.fetchSnapshot !== "function") {
        return showManualChecklist(resEl, badgeEl, "Real-cluster grading is unavailable here, so nothing is checked automatically.");
      }
      var btn = document.getElementById("check-solution-btn");
      if (btn) btn.disabled = true;
      if (badgeEl) badgeEl.textContent = "";
      resEl.innerHTML = '<div class="muted small">Reading the cluster…</div>';
      CKAD.realGrader.gradeDrill(d.id, bridge).then(function (report) {
        if (!document.body.contains(resEl)) return;
        if (btn) btn.disabled = false;
        showReport(report, resEl, badgeEl);
      }, function (err) {
        if (!document.body.contains(resEl)) return;
        if (btn) btn.disabled = false;
        // A bridge from before this feature answers 404 without CORS headers, which a
        // page on another origin only sees as a failed fetch, so both cases get the hint.
        var detail = err && err.code === "unsupported" ? "" : " (" + esc(err && err.message ? err.message : String(err)) + ")";
        showManualChecklist(resEl, badgeEl,
          "The cluster could not be read through the bridge" + detail + ", so nothing was checked automatically. " +
          "Check that the bridge is running. One started before grading existed can't do this: stop it and start it again with the setup command from the cluster dialog.");
      });
    }

    function showReport(report, resEl, badgeEl) {
      var manualCount = report.manualCount || 0;
      var autoCount = report.totalCount - manualCount;
      var real = report.context !== undefined;
      if (badgeEl) {
        badgeEl.textContent = (autoCount ? report.passedCount + "/" + autoCount + " checks" : "") +
          (manualCount ? (autoCount ? " · " : "") + manualCount + " by hand" : "") +
          (ch.mock ? " (" + report.pointsEarned + "/" + report.pointsMax + " pts)" : "");
      }
      var allAutoPassed = autoCount > 0 && report.passedCount === autoCount;
      var note = "";
      // Snapshot warnings (a missing Gateway API) matter only to the checks they explain.
      var warnings = (report.warnings || []).filter(function (w) {
        return /gateway/i.test(w) && report.results.some(function (r) {
          return !r.pass && !r.manual && /gateway|httproute/i.test(r.label + " " + r.detail);
        });
      });
      if (real) {
        note = '<div class="muted small">Checked against ' +
          (report.context ? "<strong>" + esc(report.context) + "</strong>" : "your cluster") + ". " +
          (manualCount
            ? (allAutoPassed ? "Everything that could be read passed. " : "") +
              "Items marked ○ can't be read from the cluster: check them with the <strong>verify commands</strong>" +
              (ch.mock ? " and tick them in the score checklist." : ", then click <strong>Mark as solved</strong>.")
            : "") +
          (warnings.length ? " " + esc(warnings.join(". ")) + "." : "") +
          "</div>";
      }
      resEl.innerHTML = note + report.results.map(function (r) {
        var cls = r.pass ? "pass" : r.manual ? "manual" : "fail";
        return (
          '<div class="grader-check ' + cls + '">' +
          '<span class="grader-icon">' + (r.pass ? "✓" : r.manual ? "○" : "✕") + "</span>" +
          '<div style="min-width:0;flex:1">' +
          "<div>" + esc(real ? r.label.replace(/ in VFS\b/, "") : r.label) + (ch.mock ? ' <span class="muted">(' + r.points + " pts)</span>" : "") + "</div>" +
          (r.detail ? '<div class="grader-detail">' + (r.manual ? "Check by hand: " : "") + esc(r.detail) + "</div>" : "") +
          "</div></div>"
        );
      }).join("");

      // Sync mock scoring checklist if lengths match; hand-checked items keep the user's tick
      if (ch.mock && d.scoring && Array.isArray(d.scoring.checks) && report.results.length === d.scoring.checks.length) {
        var prevScore = p.score || [];
        p.score = report.results.map(function (r, idx) { return r.manual ? !!prevScore[idx] : !!r.pass; });
        root.querySelectorAll('.score-step input[type="checkbox"][data-i]').forEach(function (cb, idx2) {
          cb.checked = !!p.score[idx2];
        });
        var tscore = root.querySelector(".tscore");
        if (tscore) tscore.textContent = scoreOf(d);
      }

      if (report.passed) {
        p.autoGraded = true;
        if (!p.solved) {
          p.solved = true;
          if (root.getElapsed && root.getElapsed() > 5) p.time = Math.round(root.getElapsed());
        }
        touchPractice(p, p.hints === 0 && !p.solution);
        save();
        paint();
        toast("All checks passed! Drill marked solved.", "ok");
      } else {
        if (manualCount && d.verify) p.verify = true;
        if (!(manualCount && allAutoPassed)) touchPractice(p, false);
        save();
        paint();
      }
    }

    root.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (b.classList.contains("copy")) return copy(b);
      if (b.id === "check-solution-btn") return runAutoGrader();
      if (b.dataset.reset || reading) return;
      var act = b.dataset.act;
      if (act === "explain") {
        if (!(p.solution || p.solved)) return;
        p.explain = !p.explain;
      } else if (act === "hint") {
        var n = +b.dataset.n;
        if (n < p.hints) return;
        p.hints = Math.max(p.hints, n + 1);
      } else if (act === "solution") {
        if (p.solution) return;
        p.solution = true;
        touchPractice(p, false);
      } else if (act === "verify") {
        p.verify = !p.verify;
      } else if (act === "score") {
        p.scoreOpen = !p.scoreOpen;
      } else if (b.classList.contains("solved-btn")) {
        p.solved = !p.solved;
        if (p.solved && root.getElapsed && root.getElapsed() > 5) p.time = Math.round(root.getElapsed());
        if (!p.solved) delete p.time;
        touchPractice(p, p.hints === 0 && !p.solution);
      } else return;
      save(); paint();
    });

    root.addEventListener("change", function (e) {
      var cb = e.target.closest("input[type=checkbox][data-i]");
      if (!cb || reading) return;
      p.score = p.score || [];
      p.score[+cb.dataset.i] = cb.checked;
      root.querySelector(".tscore").textContent = scoreOf(d);
      save();
    });

    if (!reading) {
      if (activeTerminal && typeof activeTerminal.destroy === "function") activeTerminal.destroy();
      if (activeEditor && typeof activeEditor.destroy === "function") activeEditor.destroy();
      if (activeVisualizer && typeof activeVisualizer.destroy === "function") activeVisualizer.destroy();
      activeTerminal = null;
      activeEditor = null;
      activeVisualizer = null;

      var workbenchEl = $main.querySelector(".workbench");
      setupResizer(workbenchEl);

      var right = $main.querySelector(".workbench-right");
      var termPanel = right.querySelector('[data-tab-panel="terminal"]');
      var editorPanel = right.querySelector('[data-tab-panel="editor"]');
      var vizPanel = right.querySelector('[data-tab-panel="visualizer"]');

      activeTerminal = CKAD.ui && CKAD.ui.Terminal
        ? new CKAD.ui.Terminal(termPanel, {
            shell: env.shell,
            bridge: CKAD.bridge,
            onOpenEditor: function (opts) {
              if (!activeEditor) return Promise.resolve(null);
              switchWorkbenchTab("editor");
              if (typeof activeEditor.openSession === "function") return activeEditor.openSession(opts);
              return Promise.resolve(null);
            },
            onCommandRan: function () {
              if (activeEditor && typeof activeEditor.refreshFiles === "function") activeEditor.refreshFiles();
            },
            onOpenClusterModal: function () {
              if (CKAD.ui && CKAD.ui.Platform) CKAD.ui.Platform.openClusterModal(getCtx());
            }
          })
        : null;

      activeEditor = CKAD.ui && CKAD.ui.Editor
        ? new CKAD.ui.Editor(editorPanel, {
            cluster: env.cluster,
            yaml: CKAD.yaml,
            onApply: function () { toast("Manifest applied to cluster", "ok"); },
            onSave: function (path) { toast("Saved " + path, "ok"); },
            onSessionChange: function (isOpen) {
              if (!isOpen) {
                if (!right.classList.contains("split-view")) switchWorkbenchTab("terminal");
                else if (activeTerminal && typeof activeTerminal.focus === "function") activeTerminal.focus();
              }
            }
          })
        : null;

      activeVisualizer = CKAD.ui && CKAD.ui.Visualizer
        ? new CKAD.ui.Visualizer(vizPanel, { cluster: env.cluster })
        : null;

      if (activeVisualizer && typeof activeVisualizer.setStrictMode === "function") {
        activeVisualizer.setStrictMode(!!strictMode);
      }

      right.querySelectorAll(".wb-tab").forEach(function (btn) {
        btn.addEventListener("click", function () { switchWorkbenchTab(btn.dataset.tab); });
      });

      var splitBtn = document.getElementById("wb-split-btn");
      if (splitBtn) {
        splitBtn.addEventListener("click", function () {
          right.classList.toggle("split-view");
          splitBtn.textContent = right.classList.contains("split-view") ? "▣ Tabbed" : "◫ Split";
          if (right.classList.contains("split-view") && currentTab === "terminal") {
            switchWorkbenchTab("visualizer");
          }
        });
      }

      var resetLabBtn = document.getElementById("wb-reset-lab-btn");
      if (resetLabBtn) {
        resetLabBtn.addEventListener("click", function () {
          initClusterForDrill(d.id, true);
          if (activeEditor && typeof activeEditor.refreshFiles === "function") activeEditor.refreshFiles();
          if (activeVisualizer && typeof activeVisualizer.render === "function") activeVisualizer.render();
          toast("Lab reset to initial state for " + label, "ok");
        });
      }

      var wbClusterPill = document.getElementById("wb-cluster-pill");
      if (wbClusterPill && CKAD.ui && CKAD.ui.Platform) {
        wbClusterPill.addEventListener("click", function () {
          CKAD.ui.Platform.openClusterModal(getCtx());
        });
      }

      var flagBtn = document.getElementById("mock-flag-btn");
      if (flagBtn) {
        flagBtn.addEventListener("click", function () {
          p.flagged = !p.flagged;
          save();
          renderDrill(d);
        });
      }
      var strictBtn = document.getElementById("mock-strict-btn");
      if (strictBtn) {
        strictBtn.addEventListener("click", function () {
          store.exam.strictMode = !strictMode;
          save();
          renderDrill(d);
        });
      }
      var finishBtn = document.getElementById("mock-finish-btn");
      if (finishBtn) {
        finishBtn.addEventListener("click", function () {
          runAutoGrader();
          location.hash = "#/ch/mock-exam";
        });
      }

      updateClusterPills();
      switchWorkbenchTab("terminal");
    }

    paint();
    window.scrollTo(0, 0);
  }

  // ---------- routing ----------
  function destroyWorkbench() {
    if (activeTerminal && typeof activeTerminal.destroy === "function") activeTerminal.destroy();
    if (activeEditor && typeof activeEditor.destroy === "function") activeEditor.destroy();
    if (activeVisualizer && typeof activeVisualizer.destroy === "function") activeVisualizer.destroy();
    activeTerminal = null;
    activeEditor = null;
    activeVisualizer = null;
  }

  function route() {
    stopTick();
    destroyWorkbench();
    var hash = location.hash.replace(/^#\/?/, "");
    var m;
    if ((m = hash.match(/^d\/(.+)$/)) && byId[m[1]]) renderDrill(byId[m[1]]);
    else if ((m = hash.match(/^ch\/(.+)$/)) && chapterBySlug(m[1])) renderChapter(chapterBySlug(m[1]));
    else if ((m = hash.match(/^doc\/(.+)$/)) && DOCS[decodeURIComponent(m[1])] !== undefined) renderDoc(decodeURIComponent(m[1]));
    else if ((m = hash.match(/^cur\/([^/]+)(?:\/(.+))?$/)) && domainBySlug[m[1]]) renderDomain(domainBySlug[m[1]], m[2]);
    else if (/^cur\/?$/.test(hash)) renderExam();
    else renderHome();

    var h1 = document.querySelector("#main h1, #main h2");
    document.title = (h1 ? h1.textContent + " · " : "") + "CKAD drills";
    // Close mobile sidebar drawer on navigation
    delete document.documentElement.dataset.sidebarMobile;
    var bd = document.getElementById("sidebar-backdrop");
    if (bd) bd.hidden = true;
  }
  window.addEventListener("hashchange", route);
  $main.addEventListener("click", function (e) {
    var b = e.target && typeof e.target.closest === "function" ? e.target.closest("button.copy") : null;
    if (b && !b.closest(".workbench-left")) copy(b);
  });

  // ---------- global keyboard shortcuts ----------
  function isTypingContext(target) {
    var els = [target, document.activeElement].filter(Boolean);
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (
        (typeof el.closest === "function" && el.closest("input, textarea, select, [contenteditable], .workbench-right, .overlay-backdrop, .drawer-backdrop")) ||
        /input|textarea|select/i.test(el.tagName || "") ||
        el.isContentEditable
      ) {
        return true;
      }
    }
    var cmdRoot = document.getElementById("cmd-palette-root");
    var qrRoot = document.getElementById("quickref-drawer-root");
    var clRoot = document.getElementById("cluster-modal-root");
    if ((cmdRoot && cmdRoot.innerHTML.trim()) || (qrRoot && qrRoot.innerHTML.trim()) || (clRoot && clRoot.innerHTML.trim())) {
      return true;
    }
    return false;
  }

  document.addEventListener("keydown", function (e) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (CKAD.ui && CKAD.ui.Platform) CKAD.ui.Platform.openCommandPalette(getCtx());
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isTypingContext(e.target)) return;

    var cur = byId[(location.hash.match(/^#\/d\/(.+)$/) || [])[1]];
    if (!cur) return;
    var idx = allDrills.indexOf(cur);
    if (e.key === "n" && allDrills[idx + 1]) location.hash = "#/d/" + allDrills[idx + 1].id;
    else if (e.key === "p" && allDrills[idx - 1]) location.hash = "#/d/" + allDrills[idx - 1].id;
    else if (e.key === "h") {
      var hb = $main.querySelector(".step.hint:not(.open) .reveal");
      if (hb) hb.click();
    } else if (e.key === "t") {
      var tb = $main.querySelector(".timer .t-start");
      if (tb) tb.click();
    }
  });

  // ---------- reset progress ----------
  function resetProgress(scope) {
    var parts = scope.split(":");
    var kind = parts[0], arg = parts[1];
    if (kind === "all") {
      if (!confirm("Reset ALL progress? This clears hints, solved marks, mock exam scores and the exam clock.")) return;
      store = { drills: {}, exam: {} };
    } else if (kind === "chapter") {
      var ch = chapterBySlug(arg);
      if (!confirm('Reset progress for "' + shortTitle(ch) + '"?' + (ch.mock ? " This also clears scores and the exam clock." : ""))) return;
      ch.drills.forEach(function (d) { delete store.drills[d.id]; });
      if (ch.mock) store.exam = {};
    } else if (kind === "drill") {
      delete store.drills[arg];
    }
    save(); route();
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("button[data-reset]");
    if (b) resetProgress(b.dataset.reset);
  });

  // ---------- sidebar collapse & topbar actions ----------
  var $collapse = document.getElementById("sidebar-collapse");
  var $expand = document.getElementById("sidebar-expand");
  var $backdrop = document.getElementById("sidebar-backdrop");
  if ($collapse) {
    $collapse.onclick = function () {
      if (window.innerWidth <= 900) {
        delete document.documentElement.dataset.sidebarMobile;
        if ($backdrop) $backdrop.hidden = true;
      } else {
        document.documentElement.dataset.sidebar = "collapsed";
        try { localStorage.setItem(SIDEBAR_KEY, "collapsed"); } catch (e) {}
      }
    };
  }
  if ($expand) {
    $expand.onclick = function () {
      if (window.innerWidth <= 900) {
        document.documentElement.dataset.sidebarMobile = "open";
        if ($backdrop) $backdrop.hidden = false;
      } else {
        delete document.documentElement.dataset.sidebar;
        try { localStorage.removeItem(SIDEBAR_KEY); } catch (e) {}
      }
    };
  }
  if ($backdrop) {
    $backdrop.onclick = function () {
      delete document.documentElement.dataset.sidebarMobile;
      $backdrop.hidden = true;
    };
  }

  function bindGlobalButton(id, fn) {
    var el = document.getElementById(id);
    if (el) el.onclick = fn;
  }
  bindGlobalButton("cmd-palette-btn", function () {
    if (CKAD.ui && CKAD.ui.Platform) CKAD.ui.Platform.openCommandPalette(getCtx());
  });
  bindGlobalButton("topbar-cmd-btn", function () {
    if (CKAD.ui && CKAD.ui.Platform) CKAD.ui.Platform.openCommandPalette(getCtx());
  });
  bindGlobalButton("quickref-btn", function () {
    if (CKAD.ui && CKAD.ui.Platform) CKAD.ui.Platform.openQuickRef(getCtx());
  });
  bindGlobalButton("topbar-quickref-btn", function () {
    if (CKAD.ui && CKAD.ui.Platform) CKAD.ui.Platform.openQuickRef(getCtx());
  });
  bindGlobalButton("cluster-mode-btn", function () {
    if (CKAD.ui && CKAD.ui.Platform) CKAD.ui.Platform.openClusterModal(getCtx());
  });
  bindGlobalButton("topbar-cluster-btn", function () {
    if (CKAD.ui && CKAD.ui.Platform) CKAD.ui.Platform.openClusterModal(getCtx());
  });
  bindGlobalButton("export-progress-btn", exportProgress);
  bindGlobalButton("import-progress-btn", importProgress);

  // ---------- practice / read mode ----------
  var $mode = document.getElementById("mode-toggle");
  function applyMode() {
    $mode.textContent = reading ? "📖 Read" : "✍ Practice";
    $mode.title = reading
      ? "Read mode: everything is shown, nothing is recorded (click for Practice)"
      : "Practice mode: interactive lab + step-by-step hints (click for Read)";
    document.documentElement.dataset.mode = reading ? "read" : "practice";
  }
  $mode.onclick = function () {
    reading = !reading;
    if (reading) localStorage.setItem(MODE_KEY, "read");
    else localStorage.removeItem(MODE_KEY);
    applyMode();
    route();
  };
  applyMode();

  // ---------- theme ----------
  var THEMES = ["system", "light", "dark"];
  var THEME_LABEL = { system: "◐ Auto", light: "☀ Light", dark: "☾ Dark" };
  var $theme = document.getElementById("theme-toggle");
  function applyTheme(t) {
    if (t === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = t;
    $theme.textContent = THEME_LABEL[t];
    $theme.title = "Theme: " + (t === "system" ? "follows your OS" : t) + " (click to change)";
  }
  var theme = THEMES.includes(localStorage.getItem(THEME_KEY)) ? localStorage.getItem(THEME_KEY) : "system";
  applyTheme(theme);
  $theme.onclick = function () {
    theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    if (theme === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
    applyTheme(theme);
  };

  updateClusterPills();
  route();
})();
