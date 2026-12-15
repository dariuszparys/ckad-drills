/* CKAD Interactive Workbench — Terminal UI (window.CKAD.ui.Terminal)
 * Zero external dependencies; works on GitHub Pages, localhost, and file://.
 *
 * Semantic CSS classes used (styled by app/style.css):
 *   .term-root, .term-toolbar, .term-mode-group, .term-mode-btn (.is-active),
 *   .term-status, .term-status-dot (.is-sandbox | .is-connected | .is-connecting | .is-disconnected),
 *   .term-status-label, .term-chips, .term-chip (.term-chip--action),
 *   .term-output, .term-entry, .term-cmd-echo, .term-prompt-echo, .term-cmd-text,
 *   .term-stdout, .term-stderr, .term-info, .term-line, .term-line-header,
 *   .term-hl-ok, .term-hl-warn, .term-hl-err, .term-hl-key, .term-hl-str,
 *   .term-hl-num, .term-hl-comment,
 *   .term-ansi-bold, .term-ansi-dim, .term-ansi-italic, .term-ansi-underline,
 *   .term-fg-*, .term-bg-*,
 *   .term-prompt-row, .term-prompt, .term-prompt-badge, .term-input-wrap, .term-input,
 *   .term-ac-popup, .term-ac-item (.is-active), .term-ac-kind, .term-ac-text, .term-ac-detail
 */
(function (global) {
  "use strict";

  var CKAD = (global.CKAD = global.CKAD || {});
  CKAD.ui = CKAD.ui || {};

  var HISTORY_KEY = "ckad-term-history-v1";
  var MAX_HISTORY = 200;
  var MAX_ENTRIES = 500;

  var QUICK_CHIPS = [
    { label: "$do", insert: "$do ", title: "Insert $do (--dry-run=client -o yaml)" },
    { label: "$now", insert: "$now ", title: "Insert $now (--force --grace-period 0)" },
    { label: "k get po", insert: "k get po ", title: "List pods (kubectl get pods)" },
    { label: "k explain", insert: "k explain ", title: "Inspect API field docs" },
    { label: "k apply -f", insert: "k apply -f ", title: "Apply manifest from file" },
    { label: "Clear", action: "clear", title: "Clear terminal output (Ctrl+L)" }
  ];

  var FG_COLORS = {
    30: "black", 31: "red", 32: "green", 33: "yellow",
    34: "blue", 35: "magenta", 36: "cyan", 37: "white",
    90: "bright-black", 91: "bright-red", 92: "bright-green", 93: "bright-yellow",
    94: "bright-blue", 95: "bright-magenta", 96: "bright-cyan", 97: "bright-white"
  };

  var BG_COLORS = {
    40: "black", 41: "red", 42: "green", 43: "yellow",
    44: "blue", 45: "magenta", 46: "cyan", 47: "white",
    100: "bright-black", 101: "bright-red", 102: "bright-green", 103: "bright-yellow",
    104: "bright-blue", 105: "bright-magenta", 106: "bright-cyan", 107: "bright-white"
  };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function loadHistory() {
    try {
      var raw = global.sessionStorage && global.sessionStorage.getItem(HISTORY_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(-MAX_HISTORY) : [];
    } catch (e) {
      return [];
    }
  }

  function saveHistory(list) {
    try {
      if (global.sessionStorage) {
        global.sessionStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(-MAX_HISTORY)));
      }
    } catch (e) { /* ignore storage errors on restricted file:// */ }
  }

  function xterm256ToCss(n) {
    if (n < 0 || n > 255) return "";
    var base16 = [
      "#1e1e1e", "#cd3131", "#0dbc79", "#e5e510", "#2472c8", "#bc3fbc", "#11a8cd", "#e5e5e5",
      "#666666", "#f14c4c", "#23d18b", "#f5f543", "#3b8eea", "#d670d6", "#29b8db", "#ffffff"
    ];
    if (n < 16) return base16[n];
    if (n < 232) {
      var idx = n - 16;
      var r = Math.floor(idx / 36);
      var g = Math.floor((idx % 36) / 6);
      var b = idx % 6;
      var conv = function (v) { return v === 0 ? 0 : 55 + v * 40; };
      return "rgb(" + conv(r) + "," + conv(g) + "," + conv(b) + ")";
    }
    var gray = 8 + (n - 232) * 10;
    return "rgb(" + gray + "," + gray + "," + gray + ")";
  }

  function stripControlEscapes(str) {
    return str
      // OSC sequences: ESC ] ... BEL or ESC \
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
      // CSI sequences that are NOT SGR (...m)
      .replace(/\x1b\[[0-9;?]*[A-LN-Za-ln-z@`~]/g, "")
      // Single-char escapes like ESC =, ESC >, ESC M
      .replace(/\x1b[=>MNO78c]/g, "");
  }

  function normalizeCarriageReturns(str) {
    var lines = str.replace(/\r\n/g, "\n").split("\n");
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].indexOf("\r") !== -1) {
        var parts = lines[i].split("\r");
        lines[i] = parts[parts.length - 1];
      }
    }
    return lines.join("\n");
  }

  function renderAnsiFragment(rawText) {
    var cleaned = normalizeCarriageReturns(stripControlEscapes(rawText));
    var frag = document.createDocumentFragment();
    var state = {
      bold: false, dim: false, italic: false, underline: false,
      fgClass: "", bgClass: "", fgStyle: "", bgStyle: ""
    };

    function resetState() {
      state.bold = false;
      state.dim = false;
      state.italic = false;
      state.underline = false;
      state.fgClass = "";
      state.bgClass = "";
      state.fgStyle = "";
      state.bgStyle = "";
    }

    function appendSegment(txt) {
      if (!txt) return;
      var classes = [];
      if (state.bold) classes.push("term-ansi-bold");
      if (state.dim) classes.push("term-ansi-dim");
      if (state.italic) classes.push("term-ansi-italic");
      if (state.underline) classes.push("term-ansi-underline");
      if (state.fgClass) classes.push(state.fgClass);
      if (state.bgClass) classes.push(state.bgClass);

      if (classes.length === 0 && !state.fgStyle && !state.bgStyle) {
        frag.appendChild(document.createTextNode(txt));
        return;
      }
      var span = document.createElement("span");
      if (classes.length) span.className = classes.join(" ");
      if (state.fgStyle) span.style.color = state.fgStyle;
      if (state.bgStyle) span.style.backgroundColor = state.bgStyle;
      span.textContent = txt;
      frag.appendChild(span);
    }

    var re = /\x1b\[([0-9;]*)m/g;
    var lastIdx = 0;
    var m;
    while ((m = re.exec(cleaned)) !== null) {
      if (m.index > lastIdx) {
        appendSegment(cleaned.slice(lastIdx, m.index));
      }
      var codes = (m[1] === "" ? "0" : m[1]).split(";").map(function (c) {
        return parseInt(c, 10) || 0;
      });
      for (var i = 0; i < codes.length; i++) {
        var code = codes[i];
        if (code === 0) resetState();
        else if (code === 1) state.bold = true;
        else if (code === 2) state.dim = true;
        else if (code === 3) state.italic = true;
        else if (code === 4) state.underline = true;
        else if (code === 22) { state.bold = false; state.dim = false; }
        else if (code === 23) state.italic = false;
        else if (code === 24) state.underline = false;
        else if (code === 39) { state.fgClass = ""; state.fgStyle = ""; }
        else if (code === 49) { state.bgClass = ""; state.bgStyle = ""; }
        else if (FG_COLORS[code]) { state.fgClass = "term-fg-" + FG_COLORS[code]; state.fgStyle = ""; }
        else if (BG_COLORS[code]) { state.bgClass = "term-bg-" + BG_COLORS[code]; state.bgStyle = ""; }
        else if (code === 38 && codes[i + 1] === 5 && codes[i + 2] !== undefined) {
          state.fgClass = "";
          state.fgStyle = xterm256ToCss(codes[i + 2]);
          i += 2;
        } else if (code === 48 && codes[i + 1] === 5 && codes[i + 2] !== undefined) {
          state.bgClass = "";
          state.bgStyle = xterm256ToCss(codes[i + 2]);
          i += 2;
        } else if (code === 38 && codes[i + 1] === 2 && codes[i + 4] !== undefined) {
          state.fgClass = "";
          state.fgStyle = "rgb(" + codes[i + 2] + "," + codes[i + 3] + "," + codes[i + 4] + ")";
          i += 4;
        } else if (code === 48 && codes[i + 1] === 2 && codes[i + 4] !== undefined) {
          state.bgClass = "";
          state.bgStyle = "rgb(" + codes[i + 2] + "," + codes[i + 3] + "," + codes[i + 4] + ")";
          i += 4;
        }
      }
      lastIdx = re.lastIndex;
    }
    if (lastIdx < cleaned.length) {
      appendSegment(cleaned.slice(lastIdx));
    }
    return frag;
  }

  var OK_TOKENS = /\b(Running|Ready|Active|Completed|Succeeded|Bound|Available|created|configured|unchanged|deleted|patched|scaled|labeled|annotated|restarted|paused|resumed|yes)\b/g;
  var WARN_TOKENS = /\b(Pending|ContainerCreating|Terminating|PodInitializing|NotReady|Warning|Init:\d+\/\d+)\b/g;
  var ERR_TOKENS = /\b(CrashLoopBackOff|ImagePullBackOff|ErrImagePull|OOMKilled|CreateContainerConfigError|CreateContainerError|RunContainerError|Error|Failed|Evicted|Unknown|BackOff|Unhealthy|Forbidden|Unauthorized)\b/g;

  function highlightLineTokens(line, patterns) {
    var matches = [];
    for (var p = 0; p < patterns.length; p++) {
      var pat = patterns[p];
      var rx = new RegExp(pat.re.source, pat.re.flags);
      var m;
      while ((m = rx.exec(line)) !== null) {
        matches.push({ start: m.index, end: m.index + m[0].length, cls: pat.cls, text: m[0] });
        if (m[0].length === 0) rx.lastIndex++;
      }
    }
    matches.sort(function (a, b) { return a.start - b.start || (b.end - b.start) - (a.end - a.start); });

    var frag = document.createDocumentFragment();
    var cursor = 0;
    for (var i = 0; i < matches.length; i++) {
      var item = matches[i];
      if (item.start < cursor) continue;
      if (item.start > cursor) {
        frag.appendChild(document.createTextNode(line.slice(cursor, item.start)));
      }
      frag.appendChild(el("span", item.cls, item.text));
      cursor = item.end;
    }
    if (cursor < line.length) {
      frag.appendChild(document.createTextNode(line.slice(cursor)));
    }
    return frag;
  }

  function looksLikeYamlBlock(lines) {
    var hits = 0;
    for (var i = 0; i < Math.min(lines.length, 15); i++) {
      if (/^(apiVersion|kind|metadata|spec|status|data|items):/.test(lines[i])) hits++;
    }
    return hits >= 2;
  }

  function renderSandboxOutput(text, kind) {
    var frag = document.createDocumentFragment();
    if (kind === "stderr") {
      frag.appendChild(document.createTextNode(text));
      return frag;
    }

    var lines = text.split("\n");
    var isYaml = looksLikeYamlBlock(lines);
    var tableHeaderRe = /^(NAMESPACE\s+NAME|NAME\s+(?:READY|STATUS|TYPE|COMPLETIONS|DESIRED|HOSTS|ADDRESS|CAPACITY|AGE|ROLES|POD-SELECTOR)|LAST SEEN\s+TYPE|REASON\s+OBJECT|CPU\s+MEMORY|NODE\s+CPU)/;

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var lineDiv = el("div", "term-line");

      if (tableHeaderRe.test(line)) {
        lineDiv.classList.add("term-line-header");
        lineDiv.textContent = line;
      } else if (isYaml) {
        var yamlMatch = line.match(/^(\s*(?:-\s+)?)([A-Za-z0-9_.\-\/]+):(.*)$/);
        if (/^\s*#/.test(line)) {
          lineDiv.appendChild(el("span", "term-hl-comment", line));
        } else if (yamlMatch) {
          lineDiv.appendChild(document.createTextNode(yamlMatch[1]));
          lineDiv.appendChild(el("span", "term-hl-key", yamlMatch[2]));
          lineDiv.appendChild(document.createTextNode(":"));
          if (yamlMatch[3]) {
            lineDiv.appendChild(highlightLineTokens(yamlMatch[3], [
              { re: /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, cls: "term-hl-str" },
              { re: /\b(?:true|false|null|\d+(?:\.\d+)?)\b/g, cls: "term-hl-num" }
            ]));
          }
        } else {
          lineDiv.textContent = line;
        }
      } else if (/^(error:|Error:|fatal:|ERR\b)/i.test(line.trim())) {
        lineDiv.appendChild(el("span", "term-hl-err", line));
      } else if (/^(warning:|Warning:)/i.test(line.trim())) {
        lineDiv.appendChild(el("span", "term-hl-warn", line));
      } else {
        lineDiv.appendChild(highlightLineTokens(line, [
          { re: ERR_TOKENS, cls: "term-hl-err" },
          { re: WARN_TOKENS, cls: "term-hl-warn" },
          { re: OK_TOKENS, cls: "term-hl-ok" }
        ]));
      }

      if (line === "") lineDiv.textContent = "\u200B";
      frag.appendChild(lineDiv);
    }
    return frag;
  }

  function longestCommonPrefix(strings) {
    if (!strings.length) return "";
    var prefix = strings[0];
    for (var i = 1; i < strings.length; i++) {
      while (strings[i].indexOf(prefix) !== 0) {
        prefix = prefix.slice(0, -1);
        if (!prefix) return "";
      }
    }
    return prefix;
  }

  function hasUnclosedHeredoc(text) {
    var lines = text.split("\n");
    var first = lines[0];
    var m = first.match(/<<-?\s*['"]?([A-Za-z0-9_]+)['"]?/);
    if (!m) return false;
    var marker = m[1];
    for (var i = 1; i < lines.length; i++) {
      if (lines[i].trim() === marker) return false;
    }
    return true;
  }

  // ---------- Real Cluster screen (xterm.js on the bridge PTY) ----------
  // The bridge keeps one PTY for the page while Terminal instances come and go
  // with every drill, so the emulator lives here and each instance mounts it.
  var PTY_THEME = {
    cursor: "#8ab4f8",
    cursorAccent: "#0c0e13",
    selectionBackground: "rgba(138, 180, 248, 0.35)",
    black: "#1d2230", red: "#f28b82", green: "#6dd58c", yellow: "#f5b951",
    blue: "#8ab4f8", magenta: "#d7aefb", cyan: "#78d9ec", white: "#dce2ef",
    brightBlack: "#7e8699", brightRed: "#f6aea9", brightGreen: "#93e3a8", brightYellow: "#f8cd7f",
    brightBlue: "#aecbfa", brightMagenta: "#e5c8fd", brightCyan: "#a1e4f2", brightWhite: "#ffffff"
  };

  var ptyScreen = null;

  function whenFontLoaded(fontFamily, fontSize, cb) {
    var fonts = typeof document !== "undefined" ? document.fonts : null;
    if (!fonts || typeof fonts.load !== "function") { cb(); return; }
    var done = false;
    var finish = function () {
      if (done) return;
      done = true;
      cb();
    };
    try {
      fonts.load(fontSize + "px " + fontFamily).then(finish, finish);
    } catch (e) {
      finish();
    }
    setTimeout(finish, 1500);
  }

  function getPtyScreen(bridge) {
    if (ptyScreen) return ptyScreen;
    if (!bridge || typeof document === "undefined") return null;
    if (typeof global.Terminal !== "function" || !global.FitAddon || typeof global.FitAddon.FitAddon !== "function") {
      return null;
    }
    if (typeof bridge.onOutput !== "function" || typeof bridge.sendInput !== "function") return null;

    var term = new global.Terminal({
      cols: 120,
      rows: 32,
      cursorBlink: true,
      fontSize: 13,
      scrollback: 5000,
      theme: PTY_THEME
    });
    var fit = new global.FitAddon.FitAddon();
    term.loadAddon(fit);

    var host = el("div", "term-pty-host");
    var screen = { term: term, fit: fit, host: host, opened: false, opening: null };
    var lastState = typeof bridge.getStatus === "function" ? bridge.getStatus() : "disconnected";

    function isConnected() {
      return typeof bridge.getStatus === "function" && bridge.getStatus() === "connected";
    }

    screen.send = function (data) {
      if (!isConnected()) return;
      try { bridge.sendInput(data); } catch (e) { /* socket closed mid-keystroke */ }
    };

    screen.charBeforeCursor = function () {
      var buf = term.buffer.active;
      if (buf.cursorX === 0) return "";
      var line = buf.getLine(buf.baseY + buf.cursorY);
      return line ? line.translateToString(false, buf.cursorX - 1, buf.cursorX) : "";
    };

    screen.open = function (styleSource, cb) {
      if (screen.opened) { cb(); return; }
      if (screen.opening) { screen.opening.push(cb); return; }
      screen.opening = [cb];

      var cs = global.getComputedStyle ? global.getComputedStyle(styleSource) : null;
      var fontFamily = (cs && cs.fontFamily) || "monospace";
      var theme = {};
      Object.keys(PTY_THEME).forEach(function (k) { theme[k] = PTY_THEME[k]; });
      theme.background = (cs && cs.getPropertyValue("--term-bg").trim()) || "#0c0e13";
      theme.foreground = (cs && cs.getPropertyValue("--term-fg").trim()) || "#e4e7ee";
      term.options.fontFamily = fontFamily;
      term.options.theme = theme;

      // xterm measures the cell width once on open; a web font that arrives
      // later would leave every column misaligned.
      whenFontLoaded(fontFamily, term.options.fontSize, function () {
        term.open(host);
        screen.opened = true;
        var waiting = screen.opening;
        screen.opening = null;
        waiting.forEach(function (fn) { fn(); });
      });
    };

    term.attachCustomKeyEventHandler(function (e) {
      if (e.type !== "keydown") return true;
      var key = (e.key || "").toLowerCase();
      if (e.metaKey && key === "k") return false;
      if (e.ctrlKey && e.shiftKey && key === "v") return false;
      if (e.ctrlKey && e.shiftKey && key === "c") {
        var sel = term.getSelection();
        if (sel && global.navigator && global.navigator.clipboard) {
          global.navigator.clipboard.writeText(sel).catch(function () {});
        }
        e.preventDefault();
        return false;
      }
      return true;
    });

    term.onData(function (data) { screen.send(data); });
    term.onResize(function (size) {
      if (typeof bridge.resize === "function") bridge.resize(size.cols, size.rows);
    });
    bridge.onOutput(function (chunk) {
      if (chunk !== undefined && chunk !== null) term.write(String(chunk));
    });
    if (typeof bridge.onStatusChange === "function") {
      bridge.onStatusChange(function () {
        var st = bridge.getStatus();
        // A new connection is a new shell: drop the old screen and tell the
        // fresh PTY how large this one is.
        if (st === "connected" && lastState !== "connected") {
          term.reset();
          if (typeof bridge.resize === "function") bridge.resize(term.cols, term.rows);
        }
        lastState = st;
      });
    }

    ptyScreen = screen;
    return screen;
  }

  // Created at load so shell output that arrives before a drill opens is kept.
  getPtyScreen(CKAD.bridge);

  function Terminal(container, opts) {
    if (!(this instanceof Terminal)) return new Terminal(container, opts);
    if (!container) throw new Error("Terminal requires a container element");

    opts = opts || {};
    this.container = container;
    this.shell = opts.shell || null;
    this.bridge = opts.bridge || null;
    this.onOpenEditor = opts.onOpenEditor || null;
    this.onCommandRan = opts.onCommandRan || null;
    this.onModeChange = opts.onModeChange || null;
    this.onOpenClusterModal = opts.onOpenClusterModal || null;

    this.history = loadHistory();
    this.historyIdx = this.history.length;
    this.draft = "";
    this.isRunning = false;
    this.destroyed = false;

    this.acState = {
      open: false,
      replaceFrom: 0,
      cursorPos: 0,
      candidates: [],
      activeIdx: 0
    };

    this._bridgeStreamEl = null;
    this._unsubOutput = null;
    this._unsubStatus = null;
    this._pty = getPtyScreen(this.bridge);
    this._ptyResizeObserver = null;
    this._ptyFitQueued = false;

    this._buildDOM();
    this._bindEvents();
    this._syncBridgeBindings();
    this._updatePrompt();
    this._printWelcome();
  }

  Terminal.prototype._buildDOM = function () {
    var self = this;
    this.container.innerHTML = "";

    var root = el("div", "term-root");
    root.setAttribute("data-workbench-terminal", "true");

    // Toolbar: mode switch + status + exam quick-insert chips
    var toolbar = el("div", "term-toolbar");

    var modeGroup = el("div", "term-mode-group");
    this.btnSandbox = el("button", "term-mode-btn is-active", "Sandbox");
    this.btnSandbox.type = "button";
    this.btnSandbox.dataset.mode = "sandbox";
    this.btnSandbox.title = "In-browser Kubernetes & shell sandbox";

    this.btnBridge = el("button", "term-mode-btn", "Real Cluster");
    this.btnBridge.type = "button";
    this.btnBridge.dataset.mode = "bridge";
    this.btnBridge.title = "Real cluster via WebSocket bridge (tools/bridge.py)";

    modeGroup.appendChild(this.btnSandbox);
    modeGroup.appendChild(this.btnBridge);

    var statusWrap = el("div", "term-status");
    this.statusDot = el("span", "term-status-dot is-sandbox");
    this.statusLabel = el("span", "term-status-label", "Browser Sandbox");
    statusWrap.appendChild(this.statusDot);
    statusWrap.appendChild(this.statusLabel);

    var chips = el("div", "term-chips");
    chips.setAttribute("aria-label", "Exam quick-insert shortcuts");
    QUICK_CHIPS.forEach(function (chipDef) {
      var btn = el("button", "term-chip" + (chipDef.action ? " term-chip--action" : ""), chipDef.label);
      btn.type = "button";
      btn.title = chipDef.title || chipDef.label;
      btn.addEventListener("mousedown", function (e) {
        // Prevent stealing focus from terminal input before insertion
        e.preventDefault();
      });
      btn.addEventListener("click", function () {
        if (chipDef.action === "clear") {
          self.clear();
          self.focus();
        } else {
          self.insertText(chipDef.insert);
        }
      });
      chips.appendChild(btn);
    });

    toolbar.appendChild(modeGroup);
    toolbar.appendChild(statusWrap);
    toolbar.appendChild(chips);

    // Output pane
    this.outputEl = el("div", "term-output");
    this.outputEl.setAttribute("role", "log");
    this.outputEl.setAttribute("aria-live", "polite");

    // Prompt row + autocomplete popup
    var promptRow = el("div", "term-prompt-row");
    this.promptEl = el("span", "term-prompt");

    var inputWrap = el("div", "term-input-wrap");
    this.acPopupEl = el("div", "term-ac term-ac-popup");
    this.acPopupEl.hidden = true;
    this.acPopupEl.setAttribute("role", "listbox");

    this.inputEl = document.createElement("textarea");
    this.inputEl.className = "term-input";
    this.inputEl.rows = 1;
    this.inputEl.spellcheck = false;
    this.inputEl.autocomplete = "off";
    this.inputEl.autocapitalize = "off";
    this.inputEl.setAttribute("aria-label", "Terminal command input");
    this.inputEl.placeholder = "Type a kubectl, helm, docker, or shell command (Tab to complete)...";

    inputWrap.appendChild(this.acPopupEl);
    inputWrap.appendChild(this.inputEl);

    promptRow.appendChild(this.promptEl);
    promptRow.appendChild(inputWrap);

    this.ptyEl = el("div", "term-pty");

    root.appendChild(toolbar);
    root.appendChild(this.ptyEl);
    root.appendChild(this.outputEl);
    root.appendChild(promptRow);

    this.rootEl = root;
    this.container.appendChild(root);
  };

  Terminal.prototype._bindEvents = function () {
    var self = this;

    this.btnSandbox.addEventListener("click", function () {
      self.setMode("sandbox");
      self.focus();
    });

    this.btnBridge.addEventListener("click", function () {
      self.setMode("bridge");
      self.focus();
    });

    // Clickable output area & prompt row focus the input (unless selecting text)
    this.outputEl.addEventListener("click", function () {
      var sel = global.getSelection ? String(global.getSelection()) : "";
      if (!sel) self.focus();
    });

    this.promptEl.addEventListener("click", function () {
      self.focus();
    });

    this.inputEl.addEventListener("input", function () {
      self._autoResizeInput();
      if (self.acState.open) {
        self._refreshAutocomplete();
      }
    });

    this.inputEl.addEventListener("blur", function () {
      // Delay slightly so mousedown/click on autocomplete item fires first
      setTimeout(function () {
        if (!self.destroyed && document.activeElement !== self.inputEl) {
          self._hideAutocomplete();
        }
      }, 150);
    });

    this.inputEl.addEventListener("keydown", function (e) {
      self._handleKeyDown(e);
    });

    // Ensure global single-key shortcuts never fire while inside terminal.
    // On the Real Cluster screen Ctrl+K belongs to the shell (kill-line), so
    // only Cmd+K opens the Command Palette from there.
    this.rootEl.addEventListener("keydown", function (e) {
      var isK = e.key && e.key.toLowerCase() === "k";
      var inPty = self.ptyEl.contains(e.target);
      var isCmdPalette = isK && (e.metaKey || (e.ctrlKey && !inPty));
      if (!isCmdPalette) {
        e.stopPropagation();
      }
    });

    this.ptyEl.addEventListener("mousedown", function () {
      // Leave the editor/visualizer focus when the screen is clicked in split view
      if (self._ptyActive()) setTimeout(function () { self.focus(); }, 0);
    });

    if (this._pty && typeof global.ResizeObserver === "function") {
      this._ptyResizeObserver = new global.ResizeObserver(function () {
        self._queuePtyFit();
      });
      this._ptyResizeObserver.observe(this.ptyEl);
    }
  };

  Terminal.prototype._syncBridgeBindings = function () {
    var self = this;
    if (!this.bridge) {
      this.btnBridge.disabled = true;
      this.btnBridge.title = "Real cluster bridge client unavailable";
      return;
    }

    if (!this._pty && typeof this.bridge.onOutput === "function") {
      this._unsubOutput = this.bridge.onOutput(function (chunk) {
        if (self.destroyed) return;
        self._appendBridgeStream(chunk);
      });
    }

    if (typeof this.bridge.onStatusChange === "function") {
      this._unsubStatus = this.bridge.onStatusChange(function () {
        if (self.destroyed) return;
        self._updateModeUI();
      });
    }

    this._updateModeUI();
  };

  Terminal.prototype._getMode = function () {
    if (this.bridge && typeof this.bridge.getMode === "function") {
      return this.bridge.getMode() || "sandbox";
    }
    return "sandbox";
  };

  Terminal.prototype._getBridgeState = function () {
    if (!this.bridge || typeof this.bridge.getStatus !== "function") return "disconnected";
    var st = this.bridge.getStatus();
    if (typeof st === "string") return st;
    if (st && typeof st === "object") {
      if (st.connected) return "connected";
      if (st.state) return st.state;
    }
    return "disconnected";
  };

  Terminal.prototype._ptyActive = function () {
    return !!this._pty && this._getMode() === "bridge" && this._getBridgeState() === "connected";
  };

  Terminal.prototype._syncPtyView = function () {
    var active = this._ptyActive();
    var wasActive = this.rootEl.classList.contains("is-pty");
    this.rootEl.classList.toggle("is-pty", active);
    if (!active) return;

    var self = this;
    var screen = this._pty;
    if (screen.host.parentNode !== this.ptyEl) this.ptyEl.appendChild(screen.host);
    screen.open(this.rootEl, function () {
      if (self.destroyed || !self._ptyActive()) return;
      self._queuePtyFit();
      if (!wasActive) screen.term.scrollToBottom();
    });
  };

  Terminal.prototype._queuePtyFit = function () {
    var self = this;
    if (this._ptyFitQueued || this.destroyed) return;
    this._ptyFitQueued = true;
    var raf = global.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
    raf(function () {
      self._ptyFitQueued = false;
      if (self.destroyed || !self._ptyActive() || !self._pty.opened) return;
      // A hidden tab panel measures 0x0; fitting then would shrink the PTY to
      // a couple of columns and make a running editor redraw into that.
      if (self.ptyEl.clientWidth < 80 || self.ptyEl.clientHeight < 40) return;
      try { self._pty.fit.fit(); } catch (e) { /* renderer not ready yet */ }
    });
  };

  Terminal.prototype.setMode = function (mode) {
    if (mode !== "sandbox" && mode !== "bridge") return;
    if (this.bridge && typeof this.bridge.setMode === "function") {
      this.bridge.setMode(mode);
    }
    this._bridgeStreamEl = null;
    this._updateModeUI();
    this._updatePrompt();

    if (mode === "bridge" && this.bridge) {
      var st = this._getBridgeState();
      if (st === "disconnected" || st === "error") {
        this.appendOutput(
          "Switched to Real Cluster Bridge (currently disconnected). Opening cluster setup…",
          "info"
        );
        if (typeof this.onOpenClusterModal === "function") {
          this.onOpenClusterModal();
        }
      }
    }

    if (typeof this.onModeChange === "function") {
      this.onModeChange(mode);
    }
  };

  Terminal.prototype._updateModeUI = function () {
    var mode = this._getMode();
    var bridgeStatus = this._getBridgeState();

    this.btnSandbox.classList.toggle("is-active", mode === "sandbox");
    this.btnBridge.classList.toggle("is-active", mode === "bridge");

    this.statusDot.className = "term-status-dot";
    if (mode === "sandbox") {
      this.statusDot.classList.add("is-sandbox");
      this.statusLabel.textContent = "Browser Sandbox";
    } else {
      if (bridgeStatus === "connected") {
        this.statusDot.classList.add("is-connected");
        this.statusLabel.textContent = "Real Cluster (Connected)";
      } else if (bridgeStatus === "connecting") {
        this.statusDot.classList.add("is-connecting");
        this.statusLabel.textContent = "Real Cluster (Connecting...)";
      } else {
        this.statusDot.classList.add("is-disconnected");
        this.statusLabel.textContent = "Real Cluster (Disconnected)";
      }
    }

    this._syncPtyView();
  };

  Terminal.prototype._getCwd = function () {
    if (this.shell) {
      if (typeof this.shell.cwd === "string") return this.shell.cwd;
      if (this.shell.cluster && this.shell.cluster.vfs && typeof this.shell.cluster.vfs.cwd === "string") {
        return this.shell.cluster.vfs.cwd;
      }
    }
    return "~";
  };

  Terminal.prototype._formatPromptText = function () {
    var cwd = this._getCwd();
    if (cwd === "/home/student" || cwd === "/root") cwd = "~";
    return "student@ckad:" + cwd + "$";
  };

  Terminal.prototype._updatePrompt = function () {
    this.promptEl.innerHTML = "";
    if (this._getMode() === "bridge") {
      this.promptEl.appendChild(el("span", "term-prompt-badge", "bridge"));
    }
    this.promptEl.appendChild(document.createTextNode(this._formatPromptText()));
  };

  Terminal.prototype.setPromptCwd = function () {
    this._updatePrompt();
  };

  Terminal.prototype._printWelcome = function () {
    this.appendOutput(
      "CKAD Workbench ready — preloaded aliases: k=kubectl, $do='--dry-run=client -o yaml', $now='--force --grace-period 0'. Press Tab for completions.",
      "info"
    );
  };

  Terminal.prototype._autoResizeInput = function () {
    this.inputEl.style.height = "auto";
    var next = Math.min(this.inputEl.scrollHeight, 140);
    this.inputEl.style.height = Math.max(next, 22) + "px";
  };

  Terminal.prototype.focus = function () {
    if (this.destroyed) return;
    if (this._ptyActive()) {
      if (this._pty.opened) this._pty.term.focus();
      return;
    }
    if (this.inputEl) {
      this.inputEl.focus();
    }
  };

  Terminal.prototype.clear = function () {
    if (this._ptyActive()) {
      // Ctrl+L: the shell clears and reprints its prompt, an editor redraws.
      this._pty.send("\x0c");
      return;
    }
    this.outputEl.innerHTML = "";
    this._bridgeStreamEl = null;
  };

  Terminal.prototype.insertText = function (text) {
    if (this._ptyActive()) {
      var before = this._pty.charBeforeCursor();
      var lead = before && !/\s/.test(before) && !/^\s/.test(text) ? " " : "";
      this._pty.send(lead + text);
      this.focus();
      return;
    }

    var input = this.inputEl;
    var start = typeof input.selectionStart === "number" ? input.selectionStart : input.value.length;
    var end = typeof input.selectionEnd === "number" ? input.selectionEnd : input.value.length;
    var val = input.value;

    // Add a leading space if cursor follows non-whitespace text
    var prefix = "";
    if (start > 0 && !/\s/.test(val.charAt(start - 1)) && !/^\s/.test(text)) {
      prefix = " ";
    }

    input.value = val.slice(0, start) + prefix + text + val.slice(end);
    var nextPos = start + prefix.length + text.length;
    input.setSelectionRange(nextPos, nextPos);
    this._autoResizeInput();
    this.focus();
  };

  Terminal.prototype.appendOutput = function (text, kind) {
    if (text === undefined || text === null || text === "") return;
    kind = kind || "stdout";
    var str = String(text);

    var entry = el("div", "term-entry");
    var block = el("div", "term-" + kind);

    if (str.indexOf("\x1b") !== -1) {
      block.appendChild(renderAnsiFragment(str));
    } else if (kind === "stdout") {
      block.appendChild(renderSandboxOutput(str, kind));
    } else {
      block.textContent = str;
    }

    entry.appendChild(block);
    this._pushEntry(entry);
  };

  Terminal.prototype._appendCommandEcho = function (cmdText) {
    var entry = el("div", "term-entry");
    var echo = el("div", "term-cmd-echo");
    echo.appendChild(el("span", "term-prompt-echo", this._formatPromptText()));
    echo.appendChild(el("span", "term-cmd-text", cmdText));
    entry.appendChild(echo);
    this._pushEntry(entry);
  };

  Terminal.prototype._appendBridgeStream = function (chunk) {
    if (chunk === undefined || chunk === null) return;
    var text = String(chunk);

    // Handle clear screen escape sequence from PTY
    if (/\x1b\[2J|\x1b\[3J|\x1bc/.test(text)) {
      this.clear();
      text = text.replace(/\x1b\[[23]J|\x1b\[H|\x1bc/g, "");
      if (!text) return;
    }

    if (!this._bridgeStreamEl) {
      var entry = el("div", "term-entry");
      this._bridgeStreamEl = el("div", "term-stdout term-bridge-stream");
      entry.appendChild(this._bridgeStreamEl);
      this._pushEntry(entry);
    }

    if (text.indexOf("\x1b") !== -1) {
      this._bridgeStreamEl.appendChild(renderAnsiFragment(text));
    } else {
      this._bridgeStreamEl.appendChild(document.createTextNode(normalizeCarriageReturns(text)));
    }
    this._scrollToBottom();
  };

  Terminal.prototype._pushEntry = function (entry) {
    this.outputEl.appendChild(entry);
    while (this.outputEl.children.length > MAX_ENTRIES) {
      this.outputEl.removeChild(this.outputEl.firstChild);
    }
    this._scrollToBottom();
  };

  Terminal.prototype._scrollToBottom = function () {
    this.outputEl.scrollTop = this.outputEl.scrollHeight;
  };

  Terminal.prototype._handleKeyDown = function (e) {
    var key = e.key;

    // Let Cmd+K / Ctrl+K reach the global Command Palette
    if ((e.metaKey || e.ctrlKey) && key && key.toLowerCase() === "k") {
      return;
    }

    // Never let global single-key shortcuts steal focus/trigger while in terminal
    e.stopPropagation();

    // Ctrl+L: Clear terminal
    if (e.ctrlKey && !e.metaKey && !e.altKey && key && key.toLowerCase() === "l") {
      e.preventDefault();
      this.clear();
      return;
    }

    // Ctrl+C: Cancel current line (preserve copy if user has selected text)
    if (e.ctrlKey && !e.metaKey && !e.altKey && key && key.toLowerCase() === "c") {
      var winSel = global.getSelection ? String(global.getSelection()) : "";
      var hasInputSel = this.inputEl.selectionStart !== this.inputEl.selectionEnd;
      if (!winSel && !hasInputSel) {
        e.preventDefault();
        this._hideAutocomplete();
        if (this._getMode() === "bridge" && this.bridge) {
          if (this._getBridgeState() === "connected") {
            if (typeof this.bridge.sendInput === "function") this.bridge.sendInput("\x03");
            else if (typeof this.bridge.sendCommand === "function") this.bridge.sendCommand("\x03");
          }
        }
        this._appendCommandEcho(this.inputEl.value + "^C");
        this.inputEl.value = "";
        this.historyIdx = this.history.length;
        this.draft = "";
        this._autoResizeInput();
        return;
      }
    }

    // Autocomplete navigation when popup is visible
    if (this.acState.open) {
      if (key === "ArrowDown") {
        e.preventDefault();
        this.acState.activeIdx = (this.acState.activeIdx + 1) % this.acState.candidates.length;
        this._renderAutocomplete();
        return;
      }
      if (key === "ArrowUp") {
        e.preventDefault();
        this.acState.activeIdx =
          (this.acState.activeIdx - 1 + this.acState.candidates.length) % this.acState.candidates.length;
        this._renderAutocomplete();
        return;
      }
      if (key === "Escape") {
        e.preventDefault();
        this._hideAutocomplete();
        return;
      }
      if (key === "Tab" || (key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        this._acceptAutocomplete(this.acState.activeIdx);
        return;
      }
    }

    // Tab completion
    if (key === "Tab") {
      e.preventDefault();
      this._triggerAutocomplete();
      return;
    }

    // History Up / Down (only when cursor is on first/last line of input)
    if (key === "ArrowUp") {
      var valUp = this.inputEl.value;
      var posUp = this.inputEl.selectionStart || 0;
      if (valUp.slice(0, posUp).indexOf("\n") === -1) {
        e.preventDefault();
        this._navigateHistory(-1);
      }
      return;
    }
    if (key === "ArrowDown") {
      var valDn = this.inputEl.value;
      var posDn = this.inputEl.selectionStart || 0;
      if (valDn.slice(posDn).indexOf("\n") === -1) {
        e.preventDefault();
        this._navigateHistory(1);
      }
      return;
    }

    // Enter executes command (unless Shift+Enter or unclosed heredoc)
    if (key === "Enter" && !e.shiftKey) {
      if (hasUnclosedHeredoc(this.inputEl.value)) {
        return; // allow multi-line heredoc typing
      }
      e.preventDefault();
      var cmd = this.inputEl.value;
      this.inputEl.value = "";
      this._autoResizeInput();
      this.runCommand(cmd);
    }
  };

  Terminal.prototype._navigateHistory = function (dir) {
    if (!this.history.length) return;
    if (this.historyIdx === this.history.length && dir < 0) {
      this.draft = this.inputEl.value;
    }
    var nextIdx = Math.max(0, Math.min(this.history.length, this.historyIdx + dir));
    if (nextIdx === this.historyIdx) return;
    this.historyIdx = nextIdx;
    this.inputEl.value = nextIdx === this.history.length ? this.draft : this.history[nextIdx];
    var len = this.inputEl.value.length;
    this.inputEl.setSelectionRange(len, len);
    this._autoResizeInput();
  };

  Terminal.prototype._recordHistory = function (cmd) {
    var trimmed = cmd.trim();
    if (!trimmed) return;
    if (this.history[this.history.length - 1] !== trimmed) {
      this.history.push(trimmed);
      if (this.history.length > MAX_HISTORY) {
        this.history = this.history.slice(-MAX_HISTORY);
      }
      saveHistory(this.history);
    }
    this.historyIdx = this.history.length;
    this.draft = "";
  };

  Terminal.prototype.runCommand = async function (cmd) {
    var raw = String(cmd || "");
    var trimmed = raw.trim();

    this._hideAutocomplete();

    if (this._ptyActive()) {
      if (trimmed) this._pty.send(raw.replace(/\n$/, "") + "\r");
      return;
    }

    if (!trimmed) {
      this._appendCommandEcho("");
      return;
    }

    this._recordHistory(raw);
    this._appendCommandEcho(raw);

    // Bridge mode
    if (this._getMode() === "bridge" && this.bridge) {
      var status = this._getBridgeState();
      if (status !== "connected") {
        this.appendOutput(
          "Real Cluster Bridge is not connected. Open Cluster Mode to connect, or switch back to Sandbox.",
          "stderr"
        );
        return;
      }
      this._bridgeStreamEl = null;
      try {
        this.bridge.sendCommand(raw);
      } catch (err) {
        this.appendOutput("Bridge send failed: " + (err && err.message ? err.message : String(err)), "stderr");
      }
      if (typeof this.onCommandRan === "function") {
        this.onCommandRan(raw, { exitCode: 0, mode: "bridge" });
      }
      return;
    }

    // Local clear shortcut
    if (trimmed === "clear") {
      this.clear();
      if (this.shell && typeof this.shell.exec === "function") {
        try { await this.shell.exec("clear"); } catch (e) { /* ignore */ }
      }
      return;
    }

    if (!this.shell || typeof this.shell.exec !== "function") {
      this.appendOutput("Shell engine not initialized.", "stderr");
      return;
    }

    this.isRunning = true;
    try {
      var result = await this.shell.exec(raw);
      if (this.destroyed) return;

      if (result) {
        var out = result.stdout || "";
        if (out.indexOf("\x1b[2J") !== -1 || out.indexOf("\x1b[3J") !== -1) {
          this.clear();
          out = out.replace(/\x1b\[[23]J|\x1b\[H/g, "");
        }
        if (out) this.appendOutput(out, "stdout");
        if (result.stderr) this.appendOutput(result.stderr, "stderr");
      }

      this._updatePrompt();

      if (typeof this.onCommandRan === "function") {
        this.onCommandRan(raw, result || { exitCode: 0, mode: "sandbox" });
      }
    } catch (err) {
      if (!this.destroyed) {
        this.appendOutput(err && err.message ? err.message : String(err), "stderr");
      }
    } finally {
      this.isRunning = false;
      this.focus();
    }
  };

  Terminal.prototype._triggerAutocomplete = async function () {
    if (!this.shell || typeof this.shell.complete !== "function") return;
    if (this._getMode() === "bridge") {
      this.insertText("  ");
      return;
    }

    var line = this.inputEl.value;
    var cursorPos = typeof this.inputEl.selectionStart === "number" ? this.inputEl.selectionStart : line.length;

    var res;
    try {
      res = await Promise.resolve(this.shell.complete(line, cursorPos));
    } catch (e) {
      return;
    }
    if (!res || !Array.isArray(res.candidates) || res.candidates.length === 0) {
      this._hideAutocomplete();
      return;
    }

    var replaceFrom = typeof res.replaceFrom === "number" ? res.replaceFrom : cursorPos;
    var candidates = res.candidates;

    if (candidates.length === 1) {
      this._applyCompletion(replaceFrom, cursorPos, candidates[0]);
      this._hideAutocomplete();
      return;
    }

    // Complete shared prefix if it extends what user already typed
    var currentToken = line.slice(replaceFrom, cursorPos);
    var lcp = longestCommonPrefix(candidates.map(function (c) { return c.text || ""; }));
    if (lcp && lcp.length > currentToken.length) {
      this.inputEl.value = line.slice(0, replaceFrom) + lcp + line.slice(cursorPos);
      var newPos = replaceFrom + lcp.length;
      this.inputEl.setSelectionRange(newPos, newPos);
      cursorPos = newPos;
      this._autoResizeInput();
    }

    this.acState = {
      open: true,
      replaceFrom: replaceFrom,
      cursorPos: cursorPos,
      candidates: candidates,
      activeIdx: 0
    };
    this._renderAutocomplete();
  };

  Terminal.prototype._refreshAutocomplete = async function () {
    if (!this.shell || typeof this.shell.complete !== "function") {
      this._hideAutocomplete();
      return;
    }
    var line = this.inputEl.value;
    var cursorPos = typeof this.inputEl.selectionStart === "number" ? this.inputEl.selectionStart : line.length;
    try {
      var res = await Promise.resolve(this.shell.complete(line, cursorPos));
      if (!res || !Array.isArray(res.candidates) || res.candidates.length === 0) {
        this._hideAutocomplete();
        return;
      }
      this.acState.replaceFrom = typeof res.replaceFrom === "number" ? res.replaceFrom : cursorPos;
      this.acState.cursorPos = cursorPos;
      this.acState.candidates = res.candidates;
      this.acState.activeIdx = Math.min(this.acState.activeIdx, res.candidates.length - 1);
      this._renderAutocomplete();
    } catch (e) {
      this._hideAutocomplete();
    }
  };

  Terminal.prototype._renderAutocomplete = function () {
    var self = this;
    var state = this.acState;
    this.acPopupEl.innerHTML = "";
    this.acPopupEl.hidden = false;

    var limit = Math.min(state.candidates.length, 40);
    for (var i = 0; i < limit; i++) {
      (function (idx, cand) {
        var item = el("div", "term-ac-item" + (idx === state.activeIdx ? " is-active" : ""));
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", idx === state.activeIdx ? "true" : "false");

        var kindBadge = el("span", "term-ac-kind", cand.kind || "item");
        kindBadge.setAttribute("data-kind", cand.kind || "item");

        var textEl = el("span", "term-ac-text", cand.text || "");
        var detailEl = el("span", "term-ac-detail", cand.detail || "");

        item.appendChild(kindBadge);
        item.appendChild(textEl);
        item.appendChild(detailEl);

        item.addEventListener("mousedown", function (e) {
          e.preventDefault();
          self._acceptAutocomplete(idx);
        });

        self.acPopupEl.appendChild(item);
      })(i, state.candidates[i]);
    }

    var activeNode = this.acPopupEl.children[state.activeIdx];
    if (activeNode && activeNode.scrollIntoView) {
      activeNode.scrollIntoView({ block: "nearest" });
    }
  };

  Terminal.prototype._acceptAutocomplete = function (idx) {
    var cand = this.acState.candidates[idx];
    if (!cand) return;
    var cursorPos = typeof this.inputEl.selectionStart === "number"
      ? this.inputEl.selectionStart
      : this.acState.cursorPos;
    this._applyCompletion(this.acState.replaceFrom, cursorPos, cand);
    this._hideAutocomplete();
    this.focus();
  };

  Terminal.prototype._applyCompletion = function (replaceFrom, cursorPos, cand) {
    var val = this.inputEl.value;
    var completion = cand.text || "";
    var needsSpace = cand.kind !== "dir" && !/[/=]$/.test(completion);
    var suffix = needsSpace ? " " : "";

    // Don't double-insert trailing space if one already follows cursor
    if (suffix && val.charAt(cursorPos) === " ") suffix = "";

    this.inputEl.value = val.slice(0, replaceFrom) + completion + suffix + val.slice(cursorPos);
    var nextPos = replaceFrom + completion.length + suffix.length;
    this.inputEl.setSelectionRange(nextPos, nextPos);
    this._autoResizeInput();
  };

  Terminal.prototype._hideAutocomplete = function () {
    this.acState.open = false;
    this.acPopupEl.hidden = true;
    this.acPopupEl.innerHTML = "";
  };

  Terminal.prototype.destroy = function () {
    this.destroyed = true;
    if (typeof this._unsubOutput === "function") this._unsubOutput();
    if (typeof this._unsubStatus === "function") this._unsubStatus();
    if (this._ptyResizeObserver) this._ptyResizeObserver.disconnect();
    if (this._pty && this._pty.host.parentNode === this.ptyEl) {
      this.ptyEl.removeChild(this._pty.host);
    }
    this.container.innerHTML = "";
  };

  CKAD.ui.Terminal = Terminal;
})(typeof window !== "undefined" ? window : globalThis);
