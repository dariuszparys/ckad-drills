/* CKAD Interactive Workbench — YAML & File Editor UI (window.CKAD.ui.Editor)
 * Zero external dependencies; works on GitHub Pages, localhost, and file://.
 *
 * Semantic CSS classes used (styled by app/style.css):
 *   .ed-root, .ed-session-banner (.is-edit | .is-vim), .ed-session-info,
 *   .ed-session-title, .ed-session-sub, .ed-session-actions,
 *   .ed-btn-session-save, .ed-btn-session-cancel,
 *   .ed-tabs-bar, .ed-tabs, .ed-tab (.is-active | .is-dirty), .ed-tab-name, .ed-tab-dot,
 *   .ed-new-btn, .ed-new-bar, .ed-new-input, .ed-new-create, .ed-new-cancel,
 *   .ed-toolbar, .ed-file-meta, .ed-path-label, .ed-lang-badge, .ed-lint-badge (.is-ok | .is-warn | .is-error),
 *   .ed-actions, .ed-btn, .ed-btn-save, .ed-btn-apply,
 *   .ed-workspace, .ed-gutter, .ed-gutter-line (.is-error | .is-warning), .ed-gutter-num, .ed-gutter-mark,
 *   .ed-code-wrap, .ed-highlight, .ed-textarea,
 *   .ed-tok-comment, .ed-tok-doc, .ed-tok-key, .ed-tok-punct, .ed-tok-str,
 *   .ed-tok-num, .ed-tok-bool, .ed-tok-var, .ed-tok-kw, .ed-tok-flag,
 *   .ed-diagnostics, .ed-diag-header, .ed-diag-list, .ed-diag-item (.is-error | .is-warning),
 *   .ed-diag-line, .ed-diag-sev, .ed-diag-msg, .ed-diag-empty,
 *   .ed-toast (.is-ok | .is-error | .is-info)
 */
(function (global) {
  "use strict";

  var CKAD = (global.CKAD = global.CKAD || {});
  CKAD.ui = CKAD.ui || {};

  var DOCKERFILE_KW_RE = /^(FROM|RUN|CMD|LABEL|MAINTAINER|EXPOSE|ENV|ADD|COPY|ENTRYPOINT|VOLUME|USER|WORKDIR|ARG|ONBUILD|STOPSIGNAL|HEALTHCHECK|SHELL|AS)\b/;
  var SHELL_KW_RE = /\b(if|then|else|elif|fi|for|while|do|done|case|esac|in|function|export|local|return|exit|echo|printf|set|source)\b/g;
  var PY_KW_RE = /\b(import|from|as|def|class|return|if|elif|else|for|while|try|except|finally|with|pass|break|continue|True|False|None|and|or|not|in|is|print)\b/g;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function escHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function wrapTok(cls, rawText) {
    return '<span class="' + cls + '">' + escHtml(rawText) + "</span>";
  }

  function detectLanguage(path, content) {
    var p = String(path || "").toLowerCase();
    var base = p.split("/").pop() || "";
    if (base === "dockerfile" || /\.dockerfile$/.test(base) || /^dockerfile\./.test(base)) {
      return "dockerfile";
    }
    if (/\.ya?ml$/.test(p)) return "yaml";
    if (/\.json$/.test(p)) return "json";
    if (/\.sh$|\.bash$/.test(p)) return "shell";
    if (/\.py$/.test(p)) return "python";
    if (content && (/^(apiVersion|kind|metadata):/m.test(content) || /^---\s*$/m.test(content))) {
      return "yaml";
    }
    if (content && /^\s*FROM\s+\S+/m.test(content)) {
      return "dockerfile";
    }
    return "text";
  }

  function highlightInlineTokens(raw, rules) {
    var matches = [];
    for (var r = 0; r < rules.length; r++) {
      var rule = rules[r];
      var rx = new RegExp(rule.re.source, rule.re.flags);
      var m;
      while ((m = rx.exec(raw)) !== null) {
        matches.push({ start: m.index, end: m.index + m[0].length, cls: rule.cls, text: m[0] });
        if (m[0].length === 0) rx.lastIndex++;
      }
    }
    matches.sort(function (a, b) { return a.start - b.start || (b.end - b.start) - (a.end - a.start); });

    var out = "";
    var cursor = 0;
    for (var i = 0; i < matches.length; i++) {
      var item = matches[i];
      if (item.start < cursor) continue;
      if (item.start > cursor) out += escHtml(raw.slice(cursor, item.start));
      out += wrapTok(item.cls, item.text);
      cursor = item.end;
    }
    if (cursor < raw.length) out += escHtml(raw.slice(cursor));
    return out;
  }

  function splitYamlComment(str) {
    var inSingle = false;
    var inDouble = false;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      if (ch === "'" && !inDouble) inSingle = !inSingle;
      else if (ch === '"' && !inSingle && str.charAt(i - 1) !== "\\") inDouble = !inDouble;
      else if (ch === "#" && !inSingle && !inDouble && (i === 0 || /\s/.test(str.charAt(i - 1)))) {
        return { code: str.slice(0, i), comment: str.slice(i) };
      }
    }
    return { code: str, comment: "" };
  }

  function highlightYamlLine(line) {
    if (/^\s*#/.test(line)) return wrapTok("ed-tok-comment", line);
    if (/^\s*(---|\.\.\.)\s*$/.test(line)) return wrapTok("ed-tok-doc", line);

    var parts = splitYamlComment(line);
    var code = parts.code;
    var commentHtml = parts.comment ? wrapTok("ed-tok-comment", parts.comment) : "";

    var valRules = [
      { re: /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, cls: "ed-tok-str" },
      { re: /\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/g, cls: "ed-tok-var" },
      { re: /\b(?:true|false|yes|no|on|off|null|~)\b/g, cls: "ed-tok-bool" },
      { re: /\b\d+(?:\.\d+)?(?:m|Mi|Gi|Ki|Ti|s|ms)?\b/g, cls: "ed-tok-num" }
    ];

    var kv = code.match(/^(\s*(?:-\s+)*)([A-Za-z0-9_.\-\/"']+?)(\s*:)(.*)$/);
    if (kv) {
      var lead = kv[1].replace(/(-)|([^-]+)/g, function (_m, dash, other) {
        return dash ? wrapTok("ed-tok-punct", "-") : escHtml(other);
      });
      var keyHtml = wrapTok("ed-tok-key", kv[2]);
      var colonHtml = wrapTok("ed-tok-punct", kv[3]);
      var restHtml = highlightInlineTokens(kv[4], valRules);
      return lead + keyHtml + colonHtml + restHtml + commentHtml;
    }

    var listMatch = code.match(/^(\s*)(-)(\s+)(.*)$/);
    if (listMatch) {
      return (
        escHtml(listMatch[1]) +
        wrapTok("ed-tok-punct", listMatch[2]) +
        escHtml(listMatch[3]) +
        highlightInlineTokens(listMatch[4], valRules) +
        commentHtml
      );
    }

    return highlightInlineTokens(code, valRules) + commentHtml;
  }

  function highlightDockerfileLine(line) {
    if (/^\s*#/.test(line)) return wrapTok("ed-tok-comment", line);
    var m = line.match(/^(\s*)([A-Za-z]+)(.*)$/);
    if (m && DOCKERFILE_KW_RE.test(m[2].toUpperCase())) {
      var rest = highlightInlineTokens(m[3], [
        { re: /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, cls: "ed-tok-str" },
        { re: /--[A-Za-z0-9\-]+=[^\s]+|--[A-Za-z0-9\-]+/g, cls: "ed-tok-flag" },
        { re: /\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/g, cls: "ed-tok-var" },
        { re: /\bAS\b/g, cls: "ed-tok-kw" }
      ]);
      return escHtml(m[1]) + wrapTok("ed-tok-kw", m[2]) + rest;
    }
    return highlightInlineTokens(line, [
      { re: /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, cls: "ed-tok-str" },
      { re: /\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/g, cls: "ed-tok-var" }
    ]);
  }

  function highlightCode(text, lang) {
    var lines = String(text || "").split("\n");
    var htmlLines = new Array(lines.length);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (lang === "yaml") {
        htmlLines[i] = highlightYamlLine(line);
      } else if (lang === "dockerfile") {
        htmlLines[i] = highlightDockerfileLine(line);
      } else if (lang === "shell") {
        if (/^\s*#/.test(line)) htmlLines[i] = wrapTok("ed-tok-comment", line);
        else {
          htmlLines[i] = highlightInlineTokens(line, [
            { re: /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, cls: "ed-tok-str" },
            { re: /\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/g, cls: "ed-tok-var" },
            { re: SHELL_KW_RE, cls: "ed-tok-kw" }
          ]);
        }
      } else if (lang === "python") {
        if (/^\s*#/.test(line)) htmlLines[i] = wrapTok("ed-tok-comment", line);
        else {
          htmlLines[i] = highlightInlineTokens(line, [
            { re: /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, cls: "ed-tok-str" },
            { re: PY_KW_RE, cls: "ed-tok-kw" },
            { re: /\b\d+(?:\.\d+)?\b/g, cls: "ed-tok-num" }
          ]);
        }
      } else if (lang === "json") {
        htmlLines[i] = highlightInlineTokens(line, [
          { re: /"(?:[^"\\]|\\.)*"(?=\s*:)/g, cls: "ed-tok-key" },
          { re: /"(?:[^"\\]|\\.)*"/g, cls: "ed-tok-str" },
          { re: /\b(?:true|false|null)\b/g, cls: "ed-tok-bool" },
          { re: /\b-?\d+(?:\.\d+)?\b/g, cls: "ed-tok-num" }
        ]);
      } else {
        htmlLines[i] = escHtml(line);
      }
    }
    // Trailing space after final newline keeps <pre> last-line height matched to <textarea>
    return htmlLines.join("\n") + (String(text || "").endsWith("\n") ? " " : "");
  }

  function shortTabLabel(path) {
    if (!path) return "untitled";
    var parts = String(path).split("/").filter(Boolean);
    if (parts.length <= 2) return path;
    return "…/" + parts.slice(-2).join("/");
  }

  function Editor(container, opts) {
    if (!(this instanceof Editor)) return new Editor(container, opts);
    if (!container) throw new Error("Editor requires a container element");

    opts = opts || {};
    this.container = container;
    this.cluster = opts.cluster || null;
    this.yaml = opts.yaml || null;
    this.onApply = opts.onApply || null;
    this.onSave = opts.onSave || null;
    this.onSessionChange = opts.onSessionChange || null;

    this.activePath = null;
    this.dirtyMap = new Map();
    this.savedMap = new Map();
    this.session = null;
    this.diagnostics = [];
    this.destroyed = false;

    var vimPref = true;
    try {
      if (global.localStorage && global.localStorage.getItem("ckad-drills-editor-vim") === "false") {
        vimPref = false;
      }
    } catch (_e) {}
    this.vimEnabled = vimPref && !!(global.CKAD && global.CKAD.ui && global.CKAD.ui.VimEngine);
    this._savedVimPref = vimPref;
    this._sessionPrevVim = null;
    this.vim = (global.CKAD && global.CKAD.ui && global.CKAD.ui.VimEngine)
      ? new global.CKAD.ui.VimEngine({ lang: "yaml", text: "" })
      : null;

    this._lintTimer = null;
    this._toastTimer = null;
    this._unsubCluster = null;

    this._buildDOM();
    this._bindEvents();
    this._subscribeCluster();
    this.refreshFiles();
  }

  Editor.prototype._getYaml = function () {
    return this.yaml || (global.CKAD && global.CKAD.yaml) || null;
  };

  Editor.prototype._buildDOM = function () {
    var self = this;
    this.container.innerHTML = "";

    var root = el("div", "ed-root");
    root.setAttribute("data-workbench-editor", "true");

    // 1. Session banner (for kubectl edit / vim)
    this.sessionBannerEl = el("div", "ed-session-banner");
    this.sessionBannerEl.hidden = true;

    var sessionInfo = el("div", "ed-session-info");
    this.sessionTitleEl = el("div", "ed-session-title");
    this.sessionSubEl = el("div", "ed-session-sub");
    sessionInfo.appendChild(this.sessionTitleEl);
    sessionInfo.appendChild(this.sessionSubEl);

    var sessionActions = el("div", "ed-session-actions");
    this.btnSessionSave = el("button", "ed-btn ed-btn-session-save", "Save & Apply Edit");
    this.btnSessionSave.type = "button";
    this.btnSessionCancel = el("button", "ed-btn ed-btn-session-cancel", "Cancel");
    this.btnSessionCancel.type = "button";
    sessionActions.appendChild(this.btnSessionSave);
    sessionActions.appendChild(this.btnSessionCancel);

    this.sessionBannerEl.appendChild(sessionInfo);
    this.sessionBannerEl.appendChild(sessionActions);

    // 2. File tabs bar + New File button
    var tabsBar = el("div", "ed-tabs-bar");
    this.tabsEl = el("div", "ed-tabs");
    this.btnNewFile = el("button", "ed-new-btn", "+ New File");
    this.btnNewFile.type = "button";
    this.btnNewFile.title = "Create a new file in the virtual filesystem";

    tabsBar.appendChild(this.tabsEl);
    tabsBar.appendChild(this.btnNewFile);

    // Inline New File input bar
    this.newBarEl = el("div", "ed-new-bar");
    this.newBarEl.hidden = true;
    this.newInputEl = document.createElement("input");
    this.newInputEl.type = "text";
    this.newInputEl.className = "ed-new-input";
    this.newInputEl.placeholder = "e.g. /opt/course/pod.yaml or manifest.yaml";
    this.newInputEl.spellcheck = false;
    this.btnNewCreate = el("button", "ed-btn ed-new-create", "Create");
    this.btnNewCreate.type = "button";
    this.btnNewCancel = el("button", "ed-btn ed-new-cancel", "Cancel");
    this.btnNewCancel.type = "button";
    this.newBarEl.appendChild(this.newInputEl);
    this.newBarEl.appendChild(this.btnNewCreate);
    this.newBarEl.appendChild(this.btnNewCancel);

    // 3. Action toolbar
    var toolbar = el("div", "ed-toolbar");
    var fileMeta = el("div", "ed-file-meta");
    this.pathLabelEl = el("span", "ed-path-label", "No file selected");
    this.langBadgeEl = el("span", "ed-lang-badge", "YAML");
    this.lintBadgeEl = el("span", "ed-lint-badge is-ok", "0 issues");
    fileMeta.appendChild(this.pathLabelEl);
    fileMeta.appendChild(this.langBadgeEl);
    fileMeta.appendChild(this.lintBadgeEl);

    var actions = el("div", "ed-actions");
    this.btnVimToggle = el("button", "ed-btn ed-vim-toggle" + (this.vimEnabled ? " is-on" : ""), this.vimEnabled ? "VIM: ON" : "VIM: OFF");
    this.btnVimToggle.type = "button";
    this.btnVimToggle.title = "Toggle Vim keybindings (Normal/Insert/Visual/Ex commands)";
    if (!this.vim) this.btnVimToggle.hidden = true;
    this.btnSave = el("button", "ed-btn ed-btn-save", "Save");
    this.btnSave.type = "button";
    this.btnSave.title = "Save to virtual filesystem (Ctrl/Cmd+S)";
    this.btnApply = el("button", "ed-btn ed-btn-apply", "Save & Apply");
    this.btnApply.type = "button";
    this.btnApply.title = "Save file and run kubectl apply (Ctrl/Cmd+Enter)";
    actions.appendChild(this.btnVimToggle);
    actions.appendChild(this.btnSave);
    actions.appendChild(this.btnApply);

    toolbar.appendChild(fileMeta);
    toolbar.appendChild(actions);

    // 4. Synchronized gutter + syntax-highlighted pre + editable textarea
    var workspace = el("div", "ed-body ed-workspace");
    this.gutterEl = el("div", "ed-gutter");
    this.gutterEl.setAttribute("aria-hidden", "true");

    var codeWrap = el("div", "ed-code-wrap");
    this.highlightEl = el("pre", "ed-highlight");
    this.highlightEl.setAttribute("aria-hidden", "true");
    this.highlightCodeEl = document.createElement("code");
    this.highlightEl.appendChild(this.highlightCodeEl);

    this.textareaEl = document.createElement("textarea");
    this.textareaEl.className = "ed-textarea";
    this.textareaEl.spellcheck = false;
    this.textareaEl.autocomplete = "off";
    this.textareaEl.autocapitalize = "off";
    this.textareaEl.wrap = "off";
    this.textareaEl.setAttribute("aria-label", "File content editor");

    codeWrap.appendChild(this.highlightEl);
    codeWrap.appendChild(this.textareaEl);

    workspace.appendChild(this.gutterEl);
    workspace.appendChild(codeWrap);

    // 4b. Vim status & Ex command bar
    this.vimBarEl = el("div", "ed-vim-bar");
    this.vimBarEl.hidden = !this.vimEnabled;
    this.vimModeEl = el("span", "ed-vim-mode is-normal", "-- NORMAL --");
    this.vimCmdWrapEl = el("div", "ed-vim-cmd-wrap");
    this.vimCmdWrapEl.hidden = true;
    this.vimCmdPrefixEl = el("span", "ed-vim-cmd-prefix", ":");
    this.vimCmdInputEl = document.createElement("input");
    this.vimCmdInputEl.type = "text";
    this.vimCmdInputEl.className = "ed-vim-cmd-input";
    this.vimCmdInputEl.spellcheck = false;
    this.vimCmdInputEl.autocomplete = "off";
    this.vimCmdInputEl.setAttribute("aria-label", "Vim command line");
    this.vimCmdWrapEl.appendChild(this.vimCmdPrefixEl);
    this.vimCmdWrapEl.appendChild(this.vimCmdInputEl);
    this.vimMsgEl = el("span", "ed-vim-msg");
    this.vimPendingEl = el("span", "ed-vim-pending");
    this.vimPosEl = el("span", "ed-vim-pos", "Ln 1, Col 1");
    this.vimBarEl.appendChild(this.vimModeEl);
    this.vimBarEl.appendChild(this.vimCmdWrapEl);
    this.vimBarEl.appendChild(this.vimMsgEl);
    this.vimBarEl.appendChild(this.vimPendingEl);
    this.vimBarEl.appendChild(this.vimPosEl);

    // 5. Diagnostics footer
    var diagPanel = el("div", "ed-diagnostics");
    var diagHeader = el("div", "ed-diag-header", "Problems & Lint");
    this.diagListEl = el("div", "ed-diag-list");
    diagPanel.appendChild(diagHeader);
    diagPanel.appendChild(this.diagListEl);

    // 6. Toast feedback
    this.toastEl = el("div", "ed-toast");
    this.toastEl.hidden = true;
    this.toastEl.setAttribute("role", "status");

    root.appendChild(this.sessionBannerEl);
    root.appendChild(tabsBar);
    root.appendChild(this.newBarEl);
    root.appendChild(toolbar);
    root.appendChild(workspace);
    root.appendChild(this.vimBarEl);
    root.appendChild(diagPanel);
    root.appendChild(this.toastEl);

    this.rootEl = root;
    this.container.appendChild(root);

    // Prevent single-key shortcuts from escaping editor inputs
    root.addEventListener("keydown", function (e) {
      var isCmdPalette = (e.metaKey || e.ctrlKey) && e.key && e.key.toLowerCase() === "k";
      if (!isCmdPalette) {
        e.stopPropagation();
      }
    });
  };

  Editor.prototype._bindEvents = function () {
    var self = this;

    this.textareaEl.addEventListener("input", function () {
      self._onTextInput();
    });

    this.textareaEl.addEventListener("scroll", function () {
      self._syncScroll();
    });

    this.textareaEl.addEventListener("keydown", function (e) {
      self._handleTextareaKeyDown(e);
    });

    this.textareaEl.addEventListener("mouseup", function () {
      self._syncCursorFromTextarea();
    });

    this.textareaEl.addEventListener("keyup", function () {
      self._syncCursorFromTextarea();
    });

    this.textareaEl.addEventListener("focus", function () {
      self._syncVimCaret();
    });

    this.textareaEl.addEventListener("blur", function () {
      self._renderHighlight(self.textareaEl.value, self._currentLang);
    });

    this.vimCmdInputEl.addEventListener("input", function () {
      if (self.vim) self.vim.cmdText = self.vimCmdInputEl.value;
    });

    this.vimCmdInputEl.addEventListener("keydown", function (e) {
      if (!self.vim) return;
      var k = e.key;
      if (k === "Enter") {
        e.preventDefault();
        self.vim.cmdText = self.vimCmdInputEl.value;
        var res = self.vim.handleKey({ key: "Enter" });
        self._afterVimKey(res);
        self.focus();
      } else if (k === "Escape" || (e.ctrlKey && k === "[")) {
        e.preventDefault();
        var resEsc = self.vim.handleKey({ key: "Escape" });
        self._afterVimKey(resEsc);
        self.focus();
      } else if (k === "Backspace" && self.vimCmdInputEl.value === "") {
        e.preventDefault();
        var resBs = self.vim.handleKey({ key: "Backspace" });
        self._afterVimKey(resBs);
        self.focus();
      }
    });

    this.btnVimToggle.addEventListener("click", function () {
      self.setVimEnabled(!self.vimEnabled, false);
      self.focus();
    });

    this.btnSave.addEventListener("click", function () {
      self.saveCurrent();
    });

    this.btnApply.addEventListener("click", function () {
      self.saveAndApply();
    });

    this.btnSessionSave.addEventListener("click", function () {
      self._finishSession(true);
    });

    this.btnSessionCancel.addEventListener("click", function () {
      self._finishSession(false);
    });

    this.btnNewFile.addEventListener("click", function () {
      self._toggleNewFileBar(true);
    });

    this.btnNewCancel.addEventListener("click", function () {
      self._toggleNewFileBar(false);
    });

    this.btnNewCreate.addEventListener("click", function () {
      self._createNewFileFromInput();
    });

    this.newInputEl.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        self._createNewFileFromInput();
      } else if (e.key === "Escape") {
        e.preventDefault();
        self._toggleNewFileBar(false);
      }
    });
  };

  Editor.prototype._subscribeCluster = function () {
    var self = this;
    if (!this.cluster || typeof this.cluster.onChange !== "function") return;
    this._unsubCluster = this.cluster.onChange(function () {
      if (self.destroyed) return;
      self.refreshFiles();
    });
  };

  Editor.prototype._listVfsFiles = function () {
    if (!this.cluster || !this.cluster.vfs) return [];
    var vfs = this.cluster.vfs;
    var paths = [];

    if (typeof vfs.listAllFiles === "function") {
      var listed = vfs.listAllFiles() || [];
      for (var i = 0; i < listed.length; i++) {
        var item = listed[i];
        paths.push(typeof item === "string" ? item : item.path);
      }
    } else if (vfs.files) {
      if (typeof vfs.files.forEach === "function") {
        vfs.files.forEach(function (_v, k) { paths.push(k); });
      } else if (typeof vfs.files === "object") {
        paths = Object.keys(vfs.files);
      }
    }

    var cwd = typeof vfs.cwd === "string" ? vfs.cwd : "/";
    paths = paths.filter(Boolean);
    paths.sort(function (a, b) {
      var aCourse = a.indexOf("/opt/course") === 0 ? 0 : (a.indexOf(cwd) === 0 ? 1 : 2);
      var bCourse = b.indexOf("/opt/course") === 0 ? 0 : (b.indexOf(cwd) === 0 ? 1 : 2);
      if (aCourse !== bCourse) return aCourse - bCourse;
      return a.localeCompare(b);
    });
    return paths;
  };

  Editor.prototype._readVfsFile = function (path) {
    if (!this.cluster || !this.cluster.vfs) return "";
    var vfs = this.cluster.vfs;
    if (typeof vfs.readFile === "function") {
      try {
        var content = vfs.readFile(path);
        return content === undefined || content === null ? "" : String(content);
      } catch (e) {
        return "";
      }
    }
    if (vfs.files && typeof vfs.files.get === "function") {
      var val = vfs.files.get(path);
      return val === undefined || val === null ? "" : String(val);
    }
    if (vfs.files && typeof vfs.files === "object") {
      return vfs.files[path] || "";
    }
    return "";
  };

  Editor.prototype._writeVfsFile = function (path, content) {
    if (!this.cluster || !this.cluster.vfs) return false;
    var vfs = this.cluster.vfs;
    if (typeof vfs.mkdir === "function") {
      var idx = path.lastIndexOf("/");
      if (idx > 0) {
        try { vfs.mkdir(path.slice(0, idx)); } catch (e) { /* ignore */ }
      }
    }
    if (typeof vfs.writeFile === "function") {
      vfs.writeFile(path, content);
      return true;
    }
    return false;
  };

  Editor.prototype._resolvePath = function (rawPath) {
    var p = String(rawPath || "").trim();
    if (!p) return "";
    if (this.cluster && this.cluster.vfs && typeof this.cluster.vfs.resolve === "function") {
      return this.cluster.vfs.resolve(p);
    }
    if (p.charAt(0) === "/") return p;
    var cwd = (this.cluster && this.cluster.vfs && this.cluster.vfs.cwd) || "/home/student";
    return (cwd === "/" ? "" : cwd) + "/" + p;
  };

  Editor.prototype.refresh = function () {
    return this.refreshFiles();
  };

  Editor.prototype.refreshFiles = function () {
    var files = this._listVfsFiles();
    this.filesList = files;

    if (!this.session) {
      if (!this.activePath || (files.indexOf(this.activePath) === -1 && !this.dirtyMap.has(this.activePath))) {
        if (files.length > 0) {
          this.openFile(files[0]);
          return;
        } else {
          this.activePath = null;
          this._renderEditorState("");
        }
      }
    }
    this._renderTabs();
  };

  Editor.prototype._renderTabs = function () {
    var self = this;
    this.tabsEl.innerHTML = "";

    var shown = this.filesList ? this.filesList.slice() : [];
    if (this.activePath && shown.indexOf(this.activePath) === -1) {
      shown.unshift(this.activePath);
    }

    if (shown.length === 0) {
      var emptyTab = el("span", "ed-tab-empty", "No files yet — click + New File");
      this.tabsEl.appendChild(emptyTab);
      return;
    }

    shown.forEach(function (path) {
      var isActive = path === self.activePath;
      var isDirty = self.dirtyMap.has(path) && self.dirtyMap.get(path) !== self._readVfsFile(path);
      var tab = el("button", "ed-tab" + (isActive ? " is-active" : "") + (isDirty ? " is-dirty" : ""));
      tab.type = "button";
      tab.title = path;

      var nameSpan = el("span", "ed-tab-name", shortTabLabel(path));
      tab.appendChild(nameSpan);
      if (isDirty) {
        tab.appendChild(el("span", "ed-tab-dot", "•"));
      }

      tab.addEventListener("click", function () {
        self.openFile(path);
      });
      self.tabsEl.appendChild(tab);
    });
  };

  Editor.prototype.openFile = function (path) {
    if (!path) return;
    // Save current buffer into dirtyMap before switching
    if (this.activePath && !this.session) {
      var cur = this.textareaEl.value;
      var saved = this._readVfsFile(this.activePath);
      if (cur !== saved) this.dirtyMap.set(this.activePath, cur);
      else this.dirtyMap.delete(this.activePath);
    }

    this.activePath = path;
    var text = this.dirtyMap.has(path) ? this.dirtyMap.get(path) : this._readVfsFile(path);
    this._renderEditorState(text);
    this._renderTabs();
  };

  Editor.prototype.openSession = function (opts) {
    opts = opts || {};
    var self = this;

    // Resolve any prior abandoned session cleanly
    if (this.session && typeof this.session._resolve === "function") {
      this.session._resolve({ cancelled: true });
    }

    var path = opts.path || (opts.kind && opts.name ? (opts.kind.toLowerCase() + "/" + opts.name + ".yaml") : "/tmp/edit.yaml");
    var isKubectlEdit = opts.mode === "edit" || !!opts.kind || /kubectl\s+edit|\bk\s+edit/i.test(opts.title || "");

    return new Promise(function (resolve) {
      self.session = {
        path: path,
        title: opts.title || path,
        kind: opts.kind || "",
        ns: opts.ns || "",
        name: opts.name || "",
        mode: isKubectlEdit ? "edit" : "vim",
        onSave: opts.onSave || null,
        onCancel: opts.onCancel || null,
        _resolve: resolve
      };

      self.activePath = path;
      self.sessionBannerEl.hidden = false;
      self.sessionBannerEl.className = "ed-session-banner " + (isKubectlEdit ? "is-edit" : "is-vim");

      if (self._sessionPrevVim === null) {
        self._sessionPrevVim = self.vimEnabled;
      }
      if (opts.editor === "nano") {
        self.setVimEnabled(false, true);
      } else if (opts.editor === "vim" || opts.editor === "vi" || isKubectlEdit) {
        self.setVimEnabled(true, true);
      }

      if (isKubectlEdit) {
        self.sessionTitleEl.textContent = "kubectl edit: " + (opts.title || (opts.kind + "/" + opts.name));
        self.sessionSubEl.textContent = self.vimEnabled
          ? "Vim mode: i to insert, Esc for Normal, :wq to save & apply, :q! to cancel."
          : "Modify the resource YAML below, then click Save & Apply Edit.";
        self.btnSessionSave.textContent = "Save & Apply Edit";
        self.btnSessionCancel.textContent = "Cancel";
      } else {
        self.sessionTitleEl.textContent = "Editing " + (opts.title || path);
        self.sessionSubEl.textContent = self.vimEnabled
          ? "Vim mode: i to insert, Esc for Normal, :wq to save & exit, :q! to discard."
          : "Modify file contents, then click Save & Exit.";
        self.btnSessionSave.textContent = "Save & Exit";
        self.btnSessionCancel.textContent = "Discard";
      }

      var content = opts.content !== undefined && opts.content !== null ? String(opts.content) : self._readVfsFile(path);
      self._renderEditorState(content);
      if (self.vim) {
        self.vim.reset(content, { lang: self._currentLang, mode: "normal" });
        self._applyVimSelection();
        self._syncVimUI();
      }
      self._renderTabs();
      self.focus();

      if (typeof self.onSessionChange === "function") {
        self.onSessionChange(true, self.session);
      }
    });
  };

  Editor.prototype._finishSession = async function (shouldSave) {
    if (!this.session) return;
    if (this.vim && this.vim.mode === "insert") {
      this.vim.commitInsertUndo();
    }
    var sess = this.session;
    var text = this.textareaEl.value;
    var saveResult = { cancelled: !shouldSave };

    if (shouldSave && typeof sess.onSave === "function") {
      try {
        var res = await sess.onSave(text);
        if (res && res.ok === false) {
          this._showToast(res.error || res.message || "Failed to apply edit", "error");
          return;
        }
        saveResult = res || { ok: true };
        this._showToast(
          (res && res.message) || (sess.mode === "edit" ? "Edit applied" : "Saved " + sess.path),
          "ok"
        );
      } catch (err) {
        this._showToast(err && err.message ? err.message : String(err), "error");
        return; // Keep editor open so learner can fix the YAML
      }
    } else if (!shouldSave) {
      if (typeof sess.onCancel === "function") {
        try { await sess.onCancel(); } catch (e) { /* ignore */ }
      }
      this._showToast("Edit cancelled", "info");
    }

    this.session = null;
    this.sessionBannerEl.hidden = true;
    this.dirtyMap.delete(sess.path);
    if (this._sessionPrevVim !== null && this._sessionPrevVim !== undefined) {
      var prev = this._sessionPrevVim;
      this._sessionPrevVim = null;
      this.setVimEnabled(prev, true);
    }
    this.refreshFiles();

    if (typeof this.onSessionChange === "function") {
      this.onSessionChange(false, null);
    }
    if (typeof sess._resolve === "function") {
      sess._resolve(saveResult);
    }
  };

  Editor.prototype._toggleNewFileBar = function (show) {
    this.newBarEl.hidden = !show;
    if (show) {
      this.newInputEl.value = "";
      this.newInputEl.focus();
    } else {
      this.focus();
    }
  };

  Editor.prototype._createNewFileFromInput = function () {
    var raw = this.newInputEl.value.trim();
    if (!raw) return;
    var resolved = this._resolvePath(raw);
    var starter = "";
    if (/\.ya?ml$/i.test(resolved)) {
      starter = "apiVersion: v1\nkind: Pod\nmetadata:\n  name: example\nspec:\n  containers:\n  - name: app\n    image: nginx:1.27\n";
    }
    this._writeVfsFile(resolved, starter);
    this._toggleNewFileBar(false);
    this.dirtyMap.delete(resolved);
    this.refreshFiles();
    this.openFile(resolved);
    this.focus();
    if (this.cluster && typeof this.cluster.emitChange === "function") {
      this.cluster.emitChange();
    }
    this._showToast("Created " + resolved, "ok");
  };

  Editor.prototype._renderEditorState = function (text) {
    var val = String(text || "");
    if (this.textareaEl.value !== val) {
      this.textareaEl.value = val;
    }
    var lang = detectLanguage(this.activePath, val);
    this._currentLang = lang;
    this.pathLabelEl.textContent = this.activePath || "No file selected";
    this.langBadgeEl.textContent = lang.toUpperCase();

    var isApplyable = lang === "yaml" || lang === "json";
    this.btnApply.disabled = !this.activePath && !val.trim();
    this.btnApply.title = isApplyable
      ? "Save file and run kubectl apply (Ctrl/Cmd+Enter)"
      : "Save & Apply manifest (Ctrl/Cmd+Enter)";

    this._renderHighlight(val, lang);
    this._runLint(val, lang);
    this._syncScroll();
    if (this.vim) {
      this.vim.reset(val, { lang: lang, mode: this.vimEnabled ? "normal" : "insert" });
      this._applyVimSelection();
      this._syncVimUI();
    }
  };

  Editor.prototype._onTextInput = function () {
    var val = this.textareaEl.value;
    if (this.activePath && !this.session) {
      var saved = this._readVfsFile(this.activePath);
      if (val !== saved) this.dirtyMap.set(this.activePath, val);
      else this.dirtyMap.delete(this.activePath);
      this._renderTabs();
    }
    var lang = detectLanguage(this.activePath, val);
    this._currentLang = lang;
    this.langBadgeEl.textContent = lang.toUpperCase();
    this._renderHighlight(val, lang);
    this._renderGutter(val, this.diagnostics);
    this._syncScroll();

    if (this.vim && this.vimEnabled) {
      this.vim.lang = lang;
      this.vim.syncText(val, this.textareaEl.selectionStart);
      this._syncVimUI();
    }

    var self = this;
    clearTimeout(this._lintTimer);
    this._lintTimer = setTimeout(function () {
      if (!self.destroyed) {
        self._runLint(self.textareaEl.value, self._currentLang);
      }
    }, 110);
  };

  Editor.prototype._shouldShowBlockCursor = function () {
    return !!(
      this.vimEnabled &&
      this.vim &&
      this.vim.mode !== "insert" &&
      this.vim.mode !== "command" &&
      this.vim.mode !== "search" &&
      typeof document !== "undefined" &&
      document.activeElement === this.textareaEl
    );
  };

  function collectTextNodes(root, out) {
    for (var child = root.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3) {
        out.push(child);
      } else if (child.nodeType === 1) {
        collectTextNodes(child, out);
      }
    }
  }

  function makeBlockSpan(text) {
    var span = document.createElement("span");
    span.className = "ed-vim-block-char";
    span.textContent = text;
    return span;
  }

  function applyInlineCursor(codeEl, text, cursorPos) {
    var src = String(text || "");
    if (src.length === 0) {
      codeEl.innerHTML = '<span class="ed-vim-block-char">\u00A0</span>';
      return codeEl.firstChild;
    }

    var nodes = [];
    collectTextNodes(codeEl, nodes);
    var pos = Math.max(0, Math.min(cursorPos, src.length));

    if (pos >= src.length) {
      if (src.endsWith("\n") && nodes.length > 0) {
        var lastNode = nodes[nodes.length - 1];
        if (lastNode.nodeValue && lastNode.nodeValue.endsWith(" ")) {
          lastNode.nodeValue = lastNode.nodeValue.slice(0, -1);
        }
      }
      var eofSpan = makeBlockSpan("\u00A0");
      codeEl.appendChild(eofSpan);
      return eofSpan;
    }

    var offset = 0;
    for (var i = 0; i < nodes.length; i++) {
      var tn = nodes[i];
      var val = tn.nodeValue || "";
      if (pos < offset + val.length) {
        var local = pos - offset;
        var ch = val.charAt(local);
        var parent = tn.parentNode;
        var before = val.slice(0, local);
        if (ch === "\n") {
          var nlSpan = makeBlockSpan("\u00A0");
          var afterNl = val.slice(local);
          if (before) parent.insertBefore(document.createTextNode(before), tn);
          parent.insertBefore(nlSpan, tn);
          tn.nodeValue = afterNl;
          return nlSpan;
        }
        var chSpan = makeBlockSpan(ch);
        var after = val.slice(local + 1);
        if (before) parent.insertBefore(document.createTextNode(before), tn);
        parent.insertBefore(chSpan, tn);
        if (after) parent.insertBefore(document.createTextNode(after), tn);
        parent.removeChild(tn);
        return chSpan;
      }
      offset += val.length;
    }
    return null;
  }

  Editor.prototype._renderHighlight = function (text, lang) {
    this.highlightCodeEl.innerHTML = highlightCode(text, lang);
    if (this._shouldShowBlockCursor()) {
      return applyInlineCursor(this.highlightCodeEl, text, this.vim.cursor);
    }
    return null;
  };

  Editor.prototype._runLint = function (text, lang) {
    var yamlMod = this._getYaml();
    var diags = [];

    if (lang === "yaml" && yamlMod && typeof yamlMod.lint === "function" && text.trim()) {
      try {
        diags = yamlMod.lint(text) || [];
      } catch (e) {
        diags = [{ line: 1, severity: "error", message: e && e.message ? e.message : String(e) }];
      }
    }

    this.diagnostics = diags;
    this._renderGutter(text, diags);
    this._renderDiagnostics(diags, lang);
  };

  Editor.prototype._renderGutter = function (text, diags) {
    var lineCount = Math.max(1, String(text || "").split("\n").length);
    var byLine = {};
    for (var i = 0; i < diags.length; i++) {
      var d = diags[i];
      var ln = d.line || 1;
      if (!byLine[ln] || d.severity === "error") {
        byLine[ln] = d;
      }
    }

    var frag = document.createDocumentFragment();
    for (var lineNum = 1; lineNum <= lineCount; lineNum++) {
      var info = byLine[lineNum];
      var row = el("div", "ed-gutter-line" + (info ? " is-" + info.severity : ""));
      if (info) row.title = info.severity.toUpperCase() + ": " + info.message;

      row.appendChild(el("span", "ed-gutter-mark", info ? (info.severity === "error" ? "●" : "▲") : ""));
      row.appendChild(el("span", "ed-gutter-num", String(lineNum)));
      frag.appendChild(row);
    }

    this.gutterEl.innerHTML = "";
    this.gutterEl.appendChild(frag);
  };

  Editor.prototype._renderDiagnostics = function (diags, lang) {
    var self = this;
    var errCount = 0;
    var warnCount = 0;
    for (var i = 0; i < diags.length; i++) {
      if (diags[i].severity === "error") errCount++;
      else warnCount++;
    }

    this.lintBadgeEl.className = "ed-lint-badge";
    if (lang !== "yaml") {
      this.lintBadgeEl.classList.add("is-ok");
      this.lintBadgeEl.textContent = lang.toUpperCase();
    } else if (errCount > 0) {
      this.lintBadgeEl.classList.add("is-error");
      this.lintBadgeEl.textContent = errCount + " error" + (errCount > 1 ? "s" : "") + (warnCount ? ", " + warnCount + " warn" : "");
    } else if (warnCount > 0) {
      this.lintBadgeEl.classList.add("is-warn");
      this.lintBadgeEl.textContent = warnCount + " warning" + (warnCount > 1 ? "s" : "");
    } else {
      this.lintBadgeEl.classList.add("is-ok");
      this.lintBadgeEl.textContent = "Valid YAML";
    }

    this.diagListEl.innerHTML = "";
    if (!diags.length) {
      this.diagListEl.appendChild(
        el("div", "ed-diag-empty", lang === "yaml" ? "No YAML lint issues detected." : "Syntax highlighting active (" + lang + ").")
      );
      return;
    }

    diags.forEach(function (d) {
      var item = el("button", "ed-diag-item is-" + (d.severity || "error"));
      item.type = "button";
      item.appendChild(el("span", "ed-diag-line", "Ln " + (d.line || 1)));
      item.appendChild(el("span", "ed-diag-sev", d.severity || "error"));
      item.appendChild(el("span", "ed-diag-msg", d.message || ""));
      item.addEventListener("click", function () {
        self._jumpToLine(d.line || 1);
      });
      self.diagListEl.appendChild(item);
    });
  };

  Editor.prototype._jumpToLine = function (lineNum) {
    var lines = this.textareaEl.value.split("\n");
    var target = Math.max(1, Math.min(lines.length, lineNum));
    var offset = 0;
    for (var i = 0; i < target - 1; i++) {
      offset += lines[i].length + 1;
    }
    this.textareaEl.focus();
    this.textareaEl.setSelectionRange(offset, offset + (lines[target - 1] || "").length);
    var approxLineHeight = parseFloat(getComputedStyle(this.textareaEl).lineHeight) || 20;
    this.textareaEl.scrollTop = Math.max(0, (target - 3) * approxLineHeight);
    this._syncScroll();
    this._syncCursorFromTextarea();
  };

  Editor.prototype._syncScroll = function () {
    var top = this.textareaEl.scrollTop;
    var left = this.textareaEl.scrollLeft;
    this.highlightEl.scrollTop = top;
    this.highlightEl.scrollLeft = left;
    this.gutterEl.scrollTop = top;
  };

  Editor.prototype.setVimEnabled = function (enabled, transient) {
    if (!this.vim) return;
    var next = !!enabled;
    if (!transient) {
      this._savedVimPref = next;
      try {
        if (global.localStorage) {
          global.localStorage.setItem("ckad-drills-editor-vim", next ? "true" : "false");
        }
      } catch (_e) {}
    }
    if (this.vim.mode === "insert") {
      this.vim.commitInsertUndo();
    }
    this.vimEnabled = next;
    this.btnVimToggle.classList.toggle("is-on", next);
    this.btnVimToggle.textContent = next ? "VIM: ON" : "VIM: OFF";
    this.vimBarEl.hidden = !next;
    if (next) {
      this.vim.syncText(this.textareaEl.value, this.textareaEl.selectionStart);
      this.vim.mode = "normal";
      this.vim._clampNormalCursor();
      this._applyVimSelection();
    }
    this._syncVimUI();
  };

  Editor.prototype._syncCursorFromTextarea = function () {
    if (!this.vim || !this.vimEnabled) return;
    if (this.vim.mode === "command" || this.vim.mode === "search") return;
    if (this.vim.mode === "visual" || this.vim.mode === "visual-line") {
      this._syncVimUI();
      return;
    }
    this.vim.syncText(this.textareaEl.value, this.textareaEl.selectionStart);
    this._syncVimUI();
  };

  Editor.prototype._applyVimSelection = function () {
    if (!this.vim || !this.vimEnabled) return;
    var ta = this.textareaEl;
    if (ta.value !== this.vim.text) {
      ta.value = this.vim.text;
    }
    var vis = this.vim.getVisualRange();
    if (vis) {
      ta.setSelectionRange(vis.start, vis.end);
    } else {
      ta.setSelectionRange(this.vim.cursor, this.vim.cursor);
    }
  };

  Editor.prototype._syncVimCaret = function () {
    var blockActive = !!(this.vimEnabled && this.vim && this.vim.mode !== "insert");
    this.textareaEl.classList.toggle("is-vim-block", blockActive);

    var span = this._renderHighlight(this.textareaEl.value, this._currentLang);
    if (!span) return;

    var ta = this.textareaEl;
    if (ta.clientHeight > 0) {
      var pad = 12;
      var top = span.offsetTop;
      var h = span.offsetHeight || 20;
      if (top < ta.scrollTop + pad) {
        ta.scrollTop = Math.max(0, top - pad);
      } else if (top + h > ta.scrollTop + ta.clientHeight - pad) {
        ta.scrollTop = Math.max(0, top + h - ta.clientHeight + pad);
      }
    }
    this._syncScroll();
  };

  Editor.prototype._syncVimUI = function () {
    if (!this.vimBarEl || !this.vim) return;
    this.vimBarEl.hidden = !this.vimEnabled;
    if (!this.vimEnabled) {
      this._syncVimCaret();
      return;
    }
    var mode = this.vim.mode;
    this.vimModeEl.textContent = this.vim.getModeLabel();
    this.vimModeEl.className = "ed-vim-mode " + (
      mode === "insert" ? "is-insert" :
      (mode === "visual" || mode === "visual-line") ? "is-visual" :
      (mode === "command" || mode === "search") ? "is-command" : "is-normal"
    );

    var inCmd = mode === "command" || mode === "search";
    this.vimCmdWrapEl.hidden = !inCmd;
    this.vimMsgEl.hidden = inCmd;
    if (inCmd) {
      this.vimCmdPrefixEl.textContent = this.vim.cmdPrefix || ":";
      if (this.vimCmdInputEl.value !== (this.vim.cmdText || "")) {
        this.vimCmdInputEl.value = this.vim.cmdText || "";
      }
    } else {
      this.vimMsgEl.textContent = this.vim.statusMsg || "";
      this.vimMsgEl.classList.toggle("is-error", !!this.vim.statusError);
    }

    this.vimPendingEl.textContent = this.vim.getPendingLabel();
    var lc = this.vim.getLineCol();
    this.vimPosEl.textContent = "Ln " + (lc.line + 1) + ", Col " + (lc.col + 1);
    this._syncVimCaret();
  };

  Editor.prototype._handleVimAction = function (action) {
    if (!action || !action.type) return;
    if (action.type === "write") {
      if (this.session) {
        if (this.session.mode === "edit") {
          this._showToast("Use :wq to save & apply kubectl edit", "info");
        } else if (typeof this.session.onSave === "function") {
          var self = this;
          Promise.resolve(this.session.onSave(this.textareaEl.value)).then(function () {
            self._showToast("Written " + self.session.path, "ok");
          });
        }
      } else {
        this.saveCurrent();
      }
      return;
    }
    if (action.type === "write-quit") {
      if (this.session) this._finishSession(true);
      else this.saveCurrent();
      return;
    }
    if (action.type === "quit" || action.type === "force-quit") {
      if (this.session) this._finishSession(false);
      else this._showToast("No active vim session (use :w to save)", "info");
    }
  };

  Editor.prototype._afterVimKey = function (res) {
    if (!this.vim) return;
    if (res && res.changed) {
      this.textareaEl.value = this.vim.text;
      this._applyVimSelection();
      this._onTextInput();
    } else {
      this._applyVimSelection();
    }
    if (this.vim.mode === "command" || this.vim.mode === "search") {
      this._syncVimUI();
      this.vimCmdInputEl.focus();
    } else {
      this._syncVimUI();
    }
    if (res && res.action) {
      this._handleVimAction(res.action);
    }
  };

  Editor.prototype._handleTextareaKeyDown = function (e) {
    if (e.isComposing || e.keyCode === 229) return;
    var key = e.key;
    var ta = this.textareaEl;

    // Save shortcut: Ctrl+S / Cmd+S
    if ((e.ctrlKey || e.metaKey) && key && key.toLowerCase() === "s") {
      e.preventDefault();
      if (this.vim && this.vim.mode === "insert") this.vim.commitInsertUndo();
      if (this.session) this._finishSession(true);
      else this.saveCurrent();
      return;
    }

    // Save & Apply shortcut: Ctrl+Enter / Cmd+Enter
    if ((e.ctrlKey || e.metaKey) && key === "Enter") {
      e.preventDefault();
      if (this.vim && this.vim.mode === "insert") this.vim.commitInsertUndo();
      if (this.session) this._finishSession(true);
      else this.saveAndApply();
      return;
    }

    if (this.vimEnabled && this.vim) {
      // Allow native browser clipboard & select-all shortcuts (Cmd/Ctrl+C/V/X/A)
      if ((e.metaKey || e.ctrlKey) && key && /^[cxva]$/i.test(key)) {
        return;
      }
      if (this.vim.mode !== "insert") {
        if (ta.value !== this.vim.text) {
          this.vim.syncText(ta.value, ta.selectionStart);
        }
        var res = this.vim.handleKey(e);
        if (res && res.handled) {
          e.preventDefault();
          this._afterVimKey(res);
          return;
        }
      } else {
        // Insert mode: check Esc / Ctrl+[ / Ctrl+w / Ctrl+u
        if (key === "Escape" || (e.ctrlKey && (key === "[" || /^[wu]$/i.test(key)))) {
          this.vim.syncText(ta.value, ta.selectionStart);
          var resIns = this.vim.handleKey(e);
          if (resIns && resIns.handled) {
            e.preventDefault();
            this._afterVimKey(resIns);
            return;
          }
        }
      }
    }

    // Tab / Shift+Tab indentation (2 spaces)
    if (key === "Tab") {
      e.preventDefault();
      var start = ta.selectionStart;
      var end = ta.selectionEnd;
      var val = ta.value;

      if (start === end && !e.shiftKey) {
        ta.value = val.slice(0, start) + "  " + val.slice(end);
        ta.setSelectionRange(start + 2, start + 2);
        this._onTextInput();
        return;
      }

      var lineStart = val.lastIndexOf("\n", start - 1) + 1;
      var lineEnd = val.indexOf("\n", end);
      if (lineEnd === -1) lineEnd = val.length;
      var block = val.slice(lineStart, lineEnd);
      var lines = block.split("\n");
      var deltaFirst = 0;
      var deltaTotal = 0;

      for (var i = 0; i < lines.length; i++) {
        if (e.shiftKey) {
          var remove = 0;
          if (lines[i].slice(0, 2) === "  ") remove = 2;
          else if (lines[i].charAt(0) === " " || lines[i].charAt(0) === "\t") remove = 1;
          lines[i] = lines[i].slice(remove);
          if (i === 0) deltaFirst = -remove;
          deltaTotal -= remove;
        } else {
          lines[i] = "  " + lines[i];
          if (i === 0) deltaFirst = 2;
          deltaTotal += 2;
        }
      }

      ta.value = val.slice(0, lineStart) + lines.join("\n") + val.slice(lineEnd);
      ta.setSelectionRange(Math.max(lineStart, start + deltaFirst), Math.max(lineStart, end + deltaTotal));
      this._onTextInput();
      return;
    }

    // Enter: auto-indent
    if (key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      var pos = ta.selectionStart;
      var endPos = ta.selectionEnd;
      var text = ta.value;
      var lnStart = text.lastIndexOf("\n", pos - 1) + 1;
      var currentLine = text.slice(lnStart, pos);
      var indentMatch = currentLine.match(/^(\s*)/);
      var indent = indentMatch ? indentMatch[1] : "";

      if (this._currentLang === "yaml") {
        var stripped = currentLine.replace(/\s+#.*$/, "").trim();
        if (/:$/.test(stripped) || /^-\s*$/.test(stripped) || /^-\s+[^:]+:$/.test(stripped)) {
          indent += "  ";
        }
      }

      var insertion = "\n" + indent;
      ta.value = text.slice(0, pos) + insertion + text.slice(endPos);
      var nextCursor = pos + insertion.length;
      ta.setSelectionRange(nextCursor, nextCursor);
      this._onTextInput();
    }
  };

  Editor.prototype.saveCurrent = function () {
    if (this.session) {
      this._finishSession(true);
      return true;
    }
    var path = this.activePath;
    if (!path) {
      this._toggleNewFileBar(true);
      this._showToast("Enter a file path first", "info");
      return false;
    }
    var content = this.textareaEl.value;
    this._writeVfsFile(path, content);
    this.dirtyMap.delete(path);
    this._renderTabs();
    if (this.cluster && typeof this.cluster.emitChange === "function") {
      this.cluster.emitChange();
    }
    if (typeof this.onSave === "function") {
      this.onSave(path);
    }
    this._showToast("Saved " + path, "ok");
    return true;
  };

  Editor.prototype.saveAndApply = function () {
    if (this.session) {
      this._finishSession(true);
      return;
    }
    var path = this.activePath || "/tmp/manifest.yaml";
    if (!this.activePath) {
      this.activePath = path;
    }
    var content = this.textareaEl.value;
    this._writeVfsFile(path, content);
    this.dirtyMap.delete(path);

    if (!this.cluster || typeof this.cluster.apply !== "function") {
      this._showToast("Cluster engine unavailable", "error");
      return;
    }

    try {
      var yamlMod = this._getYaml();
      var docs = yamlMod && typeof yamlMod.parseAll === "function" ? yamlMod.parseAll(content) : [content];
      var results = [];
      for (var i = 0; i < docs.length; i++) {
        if (!docs[i]) continue;
        results.push(this.cluster.apply(docs[i]));
      }
      if (typeof this.cluster.reconcile === "function") this.cluster.reconcile();
      if (typeof this.cluster.emitChange === "function") this.cluster.emitChange();

      var summary = results
        .map(function (r) {
          return ((r.kind || "resource").toLowerCase() + "/" + (r.name || "") + " " + (r.action || "applied")).trim();
        })
        .join(", ");

      this._renderTabs();
      if (typeof this.onSave === "function") this.onSave(path);
      if (typeof this.onApply === "function") this.onApply(results.length === 1 ? results[0] : results);

      this._showToast(summary || "Applied " + path, "ok");
    } catch (err) {
      this._renderTabs();
      this._showToast(err && err.message ? err.message : String(err), "error");
    }
  };

  Editor.prototype._showToast = function (message, tone) {
    var self = this;
    clearTimeout(this._toastTimer);
    this.toastEl.textContent = message;
    this.toastEl.className = "ed-toast is-" + (tone || "info");
    this.toastEl.hidden = false;
    this._toastTimer = setTimeout(function () {
      if (!self.destroyed) self.toastEl.hidden = true;
    }, 3600);
  };

  Editor.prototype.getValue = function () {
    return this.textareaEl.value;
  };

  Editor.prototype.setValue = function (text) {
    this._renderEditorState(text);
  };

  Editor.prototype.focus = function () {
    if (this.textareaEl && !this.destroyed) {
      this.textareaEl.focus();
    }
  };

  Editor.prototype.destroy = function () {
    this.destroyed = true;
    clearTimeout(this._lintTimer);
    clearTimeout(this._toastTimer);
    if (typeof this._unsubCluster === "function") this._unsubCluster();
    this.container.innerHTML = "";
  };

  Editor.highlightCode = highlightCode;
  CKAD.ui.Editor = Editor;
})(typeof window !== "undefined" ? window : globalThis);
