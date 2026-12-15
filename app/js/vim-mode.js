/* CKAD Interactive Workbench — Zero-Dependency Vim Engine (window.CKAD.ui.VimEngine)
 * Pure state machine + key handler usable in both browser DOM and Node VM tests.
 */
(function (global) {
  "use strict";

  var CKAD = (global.CKAD = global.CKAD || {});
  CKAD.ui = CKAD.ui || {};

  var MAX_UNDO = 200;

  function clamp(n, lo, hi) {
    return n < lo ? lo : n > hi ? hi : n;
  }

  function isWordChar(ch) {
    return /[A-Za-z0-9_]/.test(ch);
  }

  function isSpace(ch) {
    return ch === " " || ch === "\t";
  }

  function getLineBounds(text, pos) {
    var len = text.length;
    var p = clamp(pos, 0, len);
    var start = text.lastIndexOf("\n", p - 1) + 1;
    var end = text.indexOf("\n", p);
    if (end === -1) end = len;
    return { start: start, end: end };
  }

  function getLineStarts(text) {
    var starts = [0];
    for (var i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) === 10) starts.push(i + 1);
    }
    return starts;
  }

  function lineColFromPos(text, pos) {
    var p = clamp(pos, 0, text.length);
    var line = 0;
    var lastNl = -1;
    for (var i = 0; i < p; i++) {
      if (text.charCodeAt(i) === 10) {
        line++;
        lastNl = i;
      }
    }
    return { line: line, col: p - (lastNl + 1) };
  }

  function posFromLineCol(text, lineIdx, col) {
    var starts = getLineStarts(text);
    var li = clamp(lineIdx, 0, starts.length - 1);
    var start = starts[li];
    var end = li + 1 < starts.length ? starts[li + 1] - 1 : text.length;
    if (end <= start) return start;
    return clamp(start + col, start, end - 1);
  }

  function firstNonBlankOnLine(text, lineStart, lineEnd) {
    var p = lineStart;
    while (p < lineEnd && isSpace(text.charAt(p))) p++;
    return p < lineEnd ? p : lineStart;
  }

  function computeAutoIndent(currentLine, lang) {
    var m = currentLine.match(/^(\s*)/);
    var indent = m ? m[1] : "";
    if (lang === "yaml") {
      var stripped = currentLine.replace(/\s+#.*$/, "").trim();
      if (/:$/.test(stripped) || /^-\s*$/.test(stripped) || /^-\s+[^:]+:$/.test(stripped)) {
        indent += "  ";
      }
    }
    return indent;
  }

  function findNextWord(text, pos, bigWord) {
    var len = text.length;
    if (pos >= len) return len;
    var i = pos;
    var cur = text.charAt(i);
    if (bigWord) {
      if (!/\s/.test(cur)) {
        while (i < len && !/\s/.test(text.charAt(i))) i++;
      }
      while (i < len && /\s/.test(text.charAt(i))) {
        if (text.charAt(i) === "\n" && (i === len - 1 || text.charAt(i + 1) === "\n")) {
          return i + 1 < len ? i + 1 : i;
        }
        i++;
      }
      return Math.min(i, Math.max(0, len - 1));
    }
    if (cur === "\n") {
      i++;
      while (i < len && isSpace(text.charAt(i))) i++;
      return Math.min(i, Math.max(0, len - 1));
    }
    if (isWordChar(cur)) {
      while (i < len && isWordChar(text.charAt(i))) i++;
    } else if (!isSpace(cur)) {
      while (i < len && !isWordChar(text.charAt(i)) && !/\s/.test(text.charAt(i))) i++;
    }
    while (i < len && /\s/.test(text.charAt(i))) {
      if (text.charAt(i) === "\n" && i + 1 < len && text.charAt(i + 1) === "\n") {
        return i + 1;
      }
      i++;
    }
    return i < len ? i : Math.max(0, len - 1);
  }

  function findNextWordEnd(text, pos, bigWord) {
    var len = text.length;
    if (len === 0) return 0;
    var i = Math.min(pos + 1, len - 1);
    while (i < len && /\s/.test(text.charAt(i))) i++;
    if (i >= len) return len - 1;
    if (bigWord) {
      while (i + 1 < len && !/\s/.test(text.charAt(i + 1))) i++;
      return i;
    }
    if (isWordChar(text.charAt(i))) {
      while (i + 1 < len && isWordChar(text.charAt(i + 1))) i++;
    } else {
      while (i + 1 < len && !isWordChar(text.charAt(i + 1)) && !/\s/.test(text.charAt(i + 1))) i++;
    }
    return i;
  }

  function findPrevWord(text, pos, bigWord) {
    if (pos <= 0) return 0;
    var i = pos - 1;
    while (i > 0 && /\s/.test(text.charAt(i))) i--;
    if (i <= 0) return 0;
    if (bigWord) {
      while (i > 0 && !/\s/.test(text.charAt(i - 1))) i--;
      return i;
    }
    if (isWordChar(text.charAt(i))) {
      while (i > 0 && isWordChar(text.charAt(i - 1))) i--;
    } else {
      while (i > 0 && !isWordChar(text.charAt(i - 1)) && !/\s/.test(text.charAt(i - 1))) i--;
    }
    return i;
  }

  function findMatchingBracket(text, pos) {
    var pairs = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{" };
    var open = { "(": 1, "[": 1, "{": 1 };
    var bounds = getLineBounds(text, pos);
    var p = pos;
    if (!pairs[text.charAt(p)]) {
      var found = -1;
      for (var k = pos; k < bounds.end; k++) {
        if (pairs[text.charAt(k)]) { found = k; break; }
      }
      if (found === -1) return pos;
      p = found;
    }
    var ch = text.charAt(p);
    var match = pairs[ch];
    var dir = open[ch] ? 1 : -1;
    var depth = 0;
    for (var i = p; i >= 0 && i < text.length; i += dir) {
      if (text.charAt(i) === ch) depth++;
      else if (text.charAt(i) === match) {
        depth--;
        if (depth === 0) return i;
      }
    }
    return pos;
  }

  function findParagraph(text, pos, dir) {
    var starts = getLineStarts(text);
    var cur = lineColFromPos(text, pos).line;
    var isBlank = function (li) {
      var s = starts[li];
      var e = li + 1 < starts.length ? starts[li + 1] - 1 : text.length;
      return text.slice(s, e).trim() === "";
    };
    var i = cur + dir;
    while (i >= 0 && i < starts.length && isBlank(i)) i += dir;
    while (i >= 0 && i < starts.length && !isBlank(i)) i += dir;
    if (i < 0) return 0;
    if (i >= starts.length) return Math.max(0, text.length - 1);
    return starts[i];
  }

  function findTextObject(text, pos, kind, around) {
    var len = text.length;
    if (len === 0) return null;
    if (kind === "w" || kind === "W") {
      var big = kind === "W";
      var ch = text.charAt(pos);
      if (ch === "\n") return null;
      var start = pos;
      var end = pos;
      if (big) {
        if (isSpace(ch)) {
          while (start > 0 && isSpace(text.charAt(start - 1))) start--;
          while (end + 1 < len && isSpace(text.charAt(end + 1))) end++;
        } else {
          while (start > 0 && !/\s/.test(text.charAt(start - 1))) start--;
          while (end + 1 < len && !/\s/.test(text.charAt(end + 1))) end++;
        }
      } else if (isWordChar(ch)) {
        while (start > 0 && isWordChar(text.charAt(start - 1))) start--;
        while (end + 1 < len && isWordChar(text.charAt(end + 1))) end++;
      } else if (isSpace(ch)) {
        while (start > 0 && isSpace(text.charAt(start - 1))) start--;
        while (end + 1 < len && isSpace(text.charAt(end + 1))) end++;
      } else {
        while (start > 0 && !isWordChar(text.charAt(start - 1)) && !/\s/.test(text.charAt(start - 1))) start--;
        while (end + 1 < len && !isWordChar(text.charAt(end + 1)) && !/\s/.test(text.charAt(end + 1))) end++;
      }
      end += 1;
      if (around) {
        if (end < len && isSpace(text.charAt(end))) {
          while (end < len && isSpace(text.charAt(end))) end++;
        } else {
          while (start > 0 && isSpace(text.charAt(start - 1))) start--;
        }
      }
      return { start: start, end: end };
    }

    if (kind === '"' || kind === "'" || kind === "`") {
      var b = getLineBounds(text, pos);
      var line = text.slice(b.start, b.end);
      var rel = pos - b.start;
      var quotes = [];
      for (var i = 0; i < line.length; i++) {
        if (line.charAt(i) === kind && (i === 0 || line.charAt(i - 1) !== "\\")) {
          quotes.push(i);
        }
      }
      for (var q = 0; q + 1 < quotes.length; q += 2) {
        if (rel >= quotes[q] && rel <= quotes[q + 1]) {
          return {
            start: b.start + quotes[q] + (around ? 0 : 1),
            end: b.start + quotes[q + 1] + (around ? 1 : 0)
          };
        }
        if (quotes[q] > rel) {
          return {
            start: b.start + quotes[q] + (around ? 0 : 1),
            end: b.start + quotes[q + 1] + (around ? 1 : 0)
          };
        }
      }
      return null;
    }

    var bracketMap = {
      "(": ["(", ")"], ")": ["(", ")"], "b": ["(", ")"],
      "[": ["[", "]"], "]": ["[", "]"],
      "{": ["{", "}"], "}": ["{", "}"], "B": ["{", "}"]
    };
    var pair = bracketMap[kind];
    if (!pair) return null;
    var openCh = pair[0];
    var closeCh = pair[1];

    var depth = 0;
    var openPos = -1;
    var startSearch = text.charAt(pos) === openCh ? pos : pos;
    if (text.charAt(startSearch) === openCh) {
      openPos = startSearch;
    } else {
      for (var L = pos; L >= 0; L--) {
        var cl = text.charAt(L);
        if (cl === closeCh && L !== pos) depth++;
        else if (cl === openCh) {
          if (depth === 0) { openPos = L; break; }
          depth--;
        }
      }
    }
    if (openPos === -1) return null;

    depth = 0;
    var closePos = -1;
    for (var R = openPos; R < len; R++) {
      var cr = text.charAt(R);
      if (cr === openCh) depth++;
      else if (cr === closeCh) {
        depth--;
        if (depth === 0) { closePos = R; break; }
      }
    }
    if (closePos === -1) return null;
    return {
      start: around ? openPos : openPos + 1,
      end: around ? closePos + 1 : closePos
    };
  }

  function parseSubstitute(cmd) {
    // Supports :s/pat/rep/flags and :%s/pat/rep/flags with arbitrary delimiter
    var m = cmd.match(/^(%?)s(.)(.*)$/);
    if (!m) return null;
    var allLines = m[1] === "%";
    var delim = m[2];
    var rest = m[3];
    var parts = [];
    var cur = "";
    for (var i = 0; i < rest.length; i++) {
      var ch = rest.charAt(i);
      if (ch === "\\" && i + 1 < rest.length && rest.charAt(i + 1) === delim) {
        cur += delim;
        i++;
      } else if (ch === delim) {
        parts.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    parts.push(cur);
    if (parts.length < 2) return null;
    return {
      allLines: allLines,
      pattern: parts[0],
      replacement: parts[1],
      flags: parts[2] || ""
    };
  }

  function VimEngine(opts) {
    opts = opts || {};
    this.lang = opts.lang || "yaml";
    this.text = String(opts.text || "");
    this.cursor = 0;
    this.anchor = 0;
    this.mode = "normal"; // normal | insert | visual | visual-line | command | search
    this.register = "";
    this.registerLinewise = false;
    this.undoStack = [];
    this.redoStack = [];
    this.countBuf = "";
    this.opPending = "";
    this.textObjPrefix = "";
    this.lastFind = null; // { kind, ch }
    this.lastSearch = "";
    this.searchDir = 1;
    this.lastEdit = null;
    this.desiredCol = 0;
    this.cmdPrefix = ":";
    this.cmdText = "";
    this.statusMsg = "";
    this.statusError = false;
    this.dirty = false;
    this._insertUndoBase = null;
    this._insertStartPos = 0;
    this._insertReplaySpec = null;
    this._clampNormalCursor();
  }

  VimEngine.prototype.reset = function (text, opts) {
    opts = opts || {};
    if (opts.lang) this.lang = opts.lang;
    this.text = String(text || "");
    this.cursor = clamp(opts.cursor || 0, 0, Math.max(0, this.text.length));
    this.anchor = this.cursor;
    this.mode = opts.mode || "normal";
    this.undoStack = [];
    this.redoStack = [];
    this.countBuf = "";
    this.opPending = "";
    this.textObjPrefix = "";
    this.cmdText = "";
    this.statusMsg = "";
    this.statusError = false;
    this.dirty = false;
    this._insertUndoBase = null;
    this._insertReplaySpec = null;
    if (this.mode === "normal") this._clampNormalCursor();
    this._updateDesiredCol();
  };

  VimEngine.prototype.syncText = function (text, cursor) {
    var nextText = String(text == null ? "" : text);
    if (nextText !== this.text) {
      this.text = nextText;
      this.dirty = true;
    }
    if (typeof cursor === "number") {
      this.cursor = clamp(cursor, 0, this.text.length);
    }
    if (this.mode === "normal") this._clampNormalCursor();
    this._updateDesiredCol();
  };

  VimEngine.prototype._clampNormalCursor = function () {
    var len = this.text.length;
    if (len === 0) {
      this.cursor = 0;
      return;
    }
    this.cursor = clamp(this.cursor, 0, len);
    var b = getLineBounds(this.text, this.cursor);
    if (b.end === b.start) {
      this.cursor = b.start;
    } else if (this.cursor >= b.end) {
      this.cursor = b.end - 1;
    }
  };

  VimEngine.prototype._updateDesiredCol = function () {
    this.desiredCol = lineColFromPos(this.text, this.cursor).col;
  };

  VimEngine.prototype._pushUndo = function (snapshot) {
    var snap = snapshot || { text: this.text, cursor: this.cursor };
    var top = this.undoStack[this.undoStack.length - 1];
    if (top && top.text === snap.text && top.cursor === snap.cursor) return;
    this.undoStack.push(snap);
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
  };

  VimEngine.prototype.commitInsertUndo = function () {
    if (this.mode !== "insert") return;
    if (this._insertUndoBase && this.text !== this._insertUndoBase.text) {
      this._pushUndo(this._insertUndoBase);
      this.dirty = true;
    }
    this._insertUndoBase = null;
  };

  VimEngine.prototype._takeCount = function (def) {
    if (!this.countBuf) return def || 1;
    var n = parseInt(this.countBuf, 10);
    this.countBuf = "";
    return n > 0 ? n : (def || 1);
  };

  VimEngine.prototype._clearPending = function () {
    this.countBuf = "";
    this.opPending = "";
    this.textObjPrefix = "";
  };

  VimEngine.prototype._setMsg = function (msg, isError) {
    this.statusMsg = msg || "";
    this.statusError = !!isError;
  };

  VimEngine.prototype.getLineCol = function () {
    return lineColFromPos(this.text, this.cursor);
  };

  VimEngine.prototype.getVisualRange = function () {
    if (this.mode !== "visual" && this.mode !== "visual-line") return null;
    if (this.mode === "visual-line") {
      var a = getLineBounds(this.text, this.anchor);
      var b = getLineBounds(this.text, this.cursor);
      var start = Math.min(a.start, b.start);
      var end = Math.max(a.end, b.end);
      if (end < this.text.length && this.text.charAt(end) === "\n") end++;
      return { start: start, end: end, linewise: true };
    }
    var lo = Math.min(this.anchor, this.cursor);
    var hi = Math.max(this.anchor, this.cursor);
    if (hi < this.text.length && this.text.charAt(hi) !== "\n") hi++;
    else if (hi === lo && hi < this.text.length) hi++;
    return { start: lo, end: hi, linewise: false };
  };

  VimEngine.prototype.getModeLabel = function () {
    if (this.mode === "insert") return "-- INSERT --";
    if (this.mode === "visual") return "-- VISUAL --";
    if (this.mode === "visual-line") return "-- VISUAL LINE --";
    if (this.mode === "command" || this.mode === "search") return "-- COMMAND --";
    return "-- NORMAL --";
  };

  VimEngine.prototype.getPendingLabel = function () {
    return this.countBuf + this.opPending + this.textObjPrefix;
  };

  VimEngine.prototype._enterInsert = function (replaySpec, preSnapshot) {
    this._insertUndoBase = preSnapshot || { text: this.text, cursor: this.cursor };
    this._insertStartPos = this.cursor;
    this._insertReplaySpec = replaySpec || null;
    this.mode = "insert";
    this._clearPending();
    this._setMsg("");
  };

  VimEngine.prototype._exitInsert = function () {
    var base = this._insertUndoBase;
    var startPos = this._insertStartPos;
    var spec = this._insertReplaySpec;
    if (base && this.text !== base.text) {
      this._pushUndo(base);
      this.dirty = true;
      if (spec) {
        var inserted = "";
        if (this.cursor >= startPos && this.cursor <= this.text.length) {
          inserted = this.text.slice(startPos, this.cursor);
        }
        spec.insertedText = inserted;
        this.lastEdit = spec;
      }
    }
    this._insertUndoBase = null;
    this._insertReplaySpec = null;
    this.mode = "normal";
    this._clearPending();
    var lc = lineColFromPos(this.text, this.cursor);
    if (lc.col > 0) this.cursor--;
    this._clampNormalCursor();
    this._updateDesiredCol();
  };

  VimEngine.prototype._computeMotionTarget = function (key, count) {
    var text = this.text;
    var len = text.length;
    var pos = this.cursor;
    var bounds = getLineBounds(text, pos);
    var lc = lineColFromPos(text, pos);
    var starts = getLineStarts(text);

    if (key === "h" || key === "ArrowLeft") {
      var nl = Math.max(bounds.start, pos - count);
      return { pos: nl, inclusive: false, linewise: false };
    }
    if (key === "l" || key === "ArrowRight") {
      var maxEnd = bounds.end > bounds.start ? bounds.end - 1 : bounds.start;
      var nr = this.mode === "visual" ? Math.min(bounds.end, pos + count) : Math.min(maxEnd, pos + count);
      return { pos: nr, inclusive: false, linewise: false };
    }
    if (key === "j" || key === "ArrowDown") {
      var nextLine = Math.min(starts.length - 1, lc.line + count);
      return { pos: posFromLineCol(text, nextLine, this.desiredCol), inclusive: true, linewise: true, keepDesired: true };
    }
    if (key === "k" || key === "ArrowUp") {
      var prevLine = Math.max(0, lc.line - count);
      return { pos: posFromLineCol(text, prevLine, this.desiredCol), inclusive: true, linewise: true, keepDesired: true };
    }
    if (key === "0" || key === "Home") {
      return { pos: bounds.start, inclusive: false, linewise: false };
    }
    if (key === "^") {
      return { pos: firstNonBlankOnLine(text, bounds.start, bounds.end), inclusive: false, linewise: false };
    }
    if (key === "$" || key === "End") {
      var epos = bounds.end > bounds.start ? bounds.end - 1 : bounds.start;
      if (count > 1) {
        var targetLine = Math.min(starts.length - 1, lc.line + count - 1);
        var tb = getLineBounds(text, starts[targetLine]);
        epos = tb.end > tb.start ? tb.end - 1 : tb.start;
      }
      return { pos: epos, inclusive: true, linewise: false };
    }
    if (key === "w" || key === "W") {
      var p = pos;
      for (var i = 0; i < count; i++) p = findNextWord(text, p, key === "W");
      return { pos: p, inclusive: false, linewise: false, wordForward: true };
    }
    if (key === "b" || key === "B") {
      var pb = pos;
      for (var ib = 0; ib < count; ib++) pb = findPrevWord(text, pb, key === "B");
      return { pos: pb, inclusive: false, linewise: false };
    }
    if (key === "e" || key === "E") {
      var pe = pos;
      for (var ie = 0; ie < count; ie++) pe = findNextWordEnd(text, pe, key === "E");
      return { pos: pe, inclusive: true, linewise: false };
    }
    if (key === "G") {
      var gLine = count > 0 && arguments[2] ? clamp(count - 1, 0, starts.length - 1) : starts.length - 1;
      var gb = getLineBounds(text, starts[gLine]);
      return { pos: firstNonBlankOnLine(text, gb.start, gb.end), inclusive: true, linewise: true };
    }
    if (key === "gg") {
      var ggLine = count > 0 && arguments[2] ? clamp(count - 1, 0, starts.length - 1) : 0;
      var ggb = getLineBounds(text, starts[ggLine]);
      return { pos: firstNonBlankOnLine(text, ggb.start, ggb.end), inclusive: true, linewise: true };
    }
    if (key === "{") {
      var pu = pos;
      for (var iu = 0; iu < count; iu++) pu = findParagraph(text, pu, -1);
      return { pos: pu, inclusive: false, linewise: true };
    }
    if (key === "}") {
      var pd = pos;
      for (var id = 0; id < count; id++) pd = findParagraph(text, pd, 1);
      return { pos: pd, inclusive: false, linewise: true };
    }
    if (key === "%") {
      var mp = findMatchingBracket(text, pos);
      return mp !== pos ? { pos: mp, inclusive: true, linewise: false } : null;
    }
    if (key === "PageDown" || key === "Ctrl+f" || key === "Ctrl+d") {
      var stepDown = key === "Ctrl+d" ? 10 * count : 20 * count;
      var dl = Math.min(starts.length - 1, lc.line + stepDown);
      return { pos: posFromLineCol(text, dl, this.desiredCol), inclusive: true, linewise: true, keepDesired: true };
    }
    if (key === "PageUp" || key === "Ctrl+u" || key === "Ctrl+b") {
      var stepUp = key === "Ctrl+u" ? 10 * count : 20 * count;
      var ul = Math.max(0, lc.line - stepUp);
      return { pos: posFromLineCol(text, ul, this.desiredCol), inclusive: true, linewise: true, keepDesired: true };
    }
    return null;
  };

  VimEngine.prototype._findOnLine = function (kind, ch, count) {
    var b = getLineBounds(this.text, this.cursor);
    var dir = (kind === "f" || kind === "t") ? 1 : -1;
    var p = this.cursor;
    var found = -1;
    for (var c = 0; c < count; c++) {
      var idx = -1;
      for (var i = p + dir; i >= b.start && i < b.end; i += dir) {
        if (this.text.charAt(i) === ch) {
          idx = i;
          break;
        }
      }
      if (idx === -1) return null;
      found = idx;
      p = idx;
    }
    if (kind === "t") found = Math.max(b.start, found - 1);
    if (kind === "T") found = Math.min(b.end - 1, found + 1);
    return { pos: found, inclusive: dir > 0, linewise: false };
  };

  VimEngine.prototype._applyOperatorRange = function (op, start, end, linewise, replaySpec) {
    var s = clamp(start, 0, this.text.length);
    var e = clamp(end, s, this.text.length);

    if (op === "y") {
      this.register = this.text.slice(s, e);
      this.registerLinewise = !!linewise;
      this.cursor = s;
      this._clampNormalCursor();
      this._updateDesiredCol();
      var yLines = linewise ? (this.register.replace(/\n$/, "").split("\n").length) : 0;
      this._setMsg(linewise && yLines > 1 ? yLines + " lines yanked" : "Yanked");
      return { handled: true, changed: false };
    }

    if (op === ">" || op === "<") {
      this._pushUndo();
      var sb = getLineBounds(this.text, s);
      var eb = getLineBounds(this.text, e > s ? e - 1 : e);
      var block = this.text.slice(sb.start, eb.end);
      var lines = block.split("\n");
      for (var i = 0; i < lines.length; i++) {
        if (op === ">") {
          lines[i] = lines[i].length > 0 ? "  " + lines[i] : "";
        } else {
          if (lines[i].slice(0, 2) === "  ") lines[i] = lines[i].slice(2);
          else if (lines[i].charAt(0) === " " || lines[i].charAt(0) === "\t") lines[i] = lines[i].slice(1);
        }
      }
      this.text = this.text.slice(0, sb.start) + lines.join("\n") + this.text.slice(eb.end);
      this.cursor = firstNonBlankOnLine(this.text, sb.start, getLineBounds(this.text, sb.start).end);
      this.dirty = true;
      this._clampNormalCursor();
      this._updateDesiredCol();
      if (replaySpec) this.lastEdit = replaySpec;
      return { handled: true, changed: true };
    }

    if (op === "d" || op === "c") {
      var preSnap = { text: this.text, cursor: this.cursor };
      this.register = this.text.slice(s, e);
      this.registerLinewise = !!linewise;

      if (op === "c" && linewise) {
        // Keep the line, preserve indent if cc, or clear line contents
        var lineBounds = getLineBounds(this.text, s);
        var origIndent = (this.text.slice(lineBounds.start, lineBounds.end).match(/^(\s*)/) || ["", ""])[1];
        var delEnd = e;
        if (delEnd > s && this.text.charAt(delEnd - 1) === "\n") delEnd--;
        this.text = this.text.slice(0, s) + origIndent + this.text.slice(delEnd);
        this.cursor = s + origIndent.length;
        this.dirty = true;
        this._enterInsert(replaySpec, preSnap);
        return { handled: true, changed: true };
      }

      if (op === "d") {
        this._pushUndo(preSnap);
        this.text = this.text.slice(0, s) + this.text.slice(e);
        if (linewise) {
          var nextBounds = getLineBounds(this.text, Math.min(s, this.text.length));
          this.cursor = firstNonBlankOnLine(this.text, nextBounds.start, nextBounds.end);
        } else {
          this.cursor = s;
        }
        this.dirty = true;
        this._clampNormalCursor();
        this._updateDesiredCol();
        if (replaySpec) this.lastEdit = replaySpec;
        return { handled: true, changed: true };
      }

      // op === "c" charwise
      this.text = this.text.slice(0, s) + this.text.slice(e);
      this.cursor = s;
      this.dirty = true;
      this._enterInsert(replaySpec, preSnap);
      return { handled: true, changed: true };
    }

    return { handled: false, changed: false };
  };

  VimEngine.prototype._lineRangeForCount = function (count) {
    var starts = getLineStarts(this.text);
    var curLine = lineColFromPos(this.text, this.cursor).line;
    var endLine = Math.min(starts.length - 1, curLine + count - 1);
    var start = starts[curLine];
    var end = endLine + 1 < starts.length ? starts[endLine + 1] : this.text.length;
    // If deleting the last line and there is a preceding newline, include the preceding newline
    var includesPrevNewline = false;
    if (end === this.text.length && start > 0 && this.text.charAt(start - 1) === "\n") {
      includesPrevNewline = true;
    }
    return { start: start, end: end, includesPrevNewline: includesPrevNewline };
  };

  VimEngine.prototype._deleteLines = function (op, count, replaySpec) {
    var rng = this._lineRangeForCount(count);
    if (op === "y") {
      var yText = this.text.slice(rng.start, rng.end);
      if (!yText.endsWith("\n")) yText += "\n";
      this.register = yText;
      this.registerLinewise = true;
      var linesCount = yText.replace(/\n$/, "").split("\n").length;
      this._setMsg(linesCount > 1 ? linesCount + " lines yanked" : "1 line yanked");
      return { handled: true, changed: false };
    }
    if (op === "c") {
      var preSnap = { text: this.text, cursor: this.cursor };
      var b = getLineBounds(this.text, rng.start);
      var endBounds = getLineBounds(this.text, rng.end > rng.start && this.text.charAt(rng.end - 1) === "\n" ? rng.end - 1 : rng.end);
      var regText = this.text.slice(rng.start, rng.end);
      if (!regText.endsWith("\n")) regText += "\n";
      this.register = regText;
      this.registerLinewise = true;
      var indent = (this.text.slice(b.start, b.end).match(/^(\s*)/) || ["", ""])[1];
      this.text = this.text.slice(0, b.start) + indent + this.text.slice(endBounds.end);
      this.cursor = b.start + indent.length;
      this.dirty = true;
      this._enterInsert(replaySpec, preSnap);
      return { handled: true, changed: true };
    }
    if (op === "d") {
      this._pushUndo();
      var reg = this.text.slice(rng.start, rng.end);
      if (!reg.endsWith("\n")) reg += "\n";
      this.register = reg;
      this.registerLinewise = true;
      var cutStart = rng.includesPrevNewline ? rng.start - 1 : rng.start;
      this.text = this.text.slice(0, cutStart) + this.text.slice(rng.end);
      var nextPos = clamp(rng.includesPrevNewline ? cutStart : rng.start, 0, this.text.length);
      var nb = getLineBounds(this.text, nextPos);
      this.cursor = firstNonBlankOnLine(this.text, nb.start, nb.end);
      this.dirty = true;
      this._clampNormalCursor();
      this._updateDesiredCol();
      if (replaySpec) this.lastEdit = replaySpec;
      return { handled: true, changed: true };
    }
    return this._applyOperatorRange(op, rng.start, rng.end, true, replaySpec);
  };

  VimEngine.prototype._deleteChars = function (count, backwards, replaySpec) {
    var b = getLineBounds(this.text, this.cursor);
    if (b.end === b.start) return { handled: true, changed: false };
    var start, end;
    if (backwards) {
      if (this.cursor <= b.start) return { handled: true, changed: false };
      start = Math.max(b.start, this.cursor - count);
      end = this.cursor;
    } else {
      start = this.cursor;
      end = Math.min(b.end, this.cursor + count);
    }
    if (end <= start) return { handled: true, changed: false };
    return this._applyOperatorRange("d", start, end, false, replaySpec);
  };

  VimEngine.prototype._paste = function (before) {
    if (!this.register) return { handled: true, changed: false };
    this._pushUndo();
    if (this.registerLinewise) {
      var payload = this.register.endsWith("\n") ? this.register.slice(0, -1) : this.register;
      var b = getLineBounds(this.text, this.cursor);
      if (before) {
        this.text = this.text.slice(0, b.start) + payload + "\n" + this.text.slice(b.start);
        this.cursor = firstNonBlankOnLine(this.text, b.start, b.start + payload.length);
      } else {
        this.text = this.text.slice(0, b.end) + "\n" + payload + this.text.slice(b.end);
        var lineStart = b.end + 1;
        this.cursor = firstNonBlankOnLine(this.text, lineStart, lineStart + payload.length);
      }
    } else {
      var b2 = getLineBounds(this.text, this.cursor);
      var insertPos = before ? this.cursor : (b2.end > b2.start ? Math.min(b2.end, this.cursor + 1) : this.cursor);
      this.text = this.text.slice(0, insertPos) + this.register + this.text.slice(insertPos);
      this.cursor = Math.max(insertPos, insertPos + this.register.length - 1);
    }
    this.dirty = true;
    this._clampNormalCursor();
    this._updateDesiredCol();
    this.lastEdit = { kind: "paste", before: before };
    return { handled: true, changed: true };
  };

  VimEngine.prototype._replaceChar = function (ch, count) {
    var b = getLineBounds(this.text, this.cursor);
    if (this.cursor + count > b.end) return { handled: true, changed: false };
    this._pushUndo();
    var rep = new Array(count + 1).join(ch);
    this.text = this.text.slice(0, this.cursor) + rep + this.text.slice(this.cursor + count);
    this.cursor = this.cursor + count - 1;
    this.dirty = true;
    this._clampNormalCursor();
    this._updateDesiredCol();
    this.lastEdit = { kind: "replace", ch: ch, count: count };
    return { handled: true, changed: true };
  };

  VimEngine.prototype._joinLines = function (count) {
    var starts = getLineStarts(this.text);
    var cur = lineColFromPos(this.text, this.cursor).line;
    var merges = Math.max(1, count > 1 ? count - 1 : 1);
    if (cur + 1 >= starts.length) return { handled: true, changed: false };
    this._pushUndo();
    var lastJoinPos = this.cursor;
    for (var m = 0; m < merges; m++) {
      var b1 = getLineBounds(this.text, lastJoinPos);
      if (b1.end >= this.text.length) break;
      var nextStart = b1.end + 1;
      var b2 = getLineBounds(this.text, nextStart);
      var nextContent = this.text.slice(b2.start, b2.end).replace(/^\s+/, "");
      var sep = nextContent.length > 0 && b1.end > b1.start && !/\s$/.test(this.text.slice(b1.start, b1.end)) ? " " : "";
      lastJoinPos = b1.end;
      this.text = this.text.slice(0, b1.end) + sep + nextContent + this.text.slice(b2.end);
    }
    this.cursor = lastJoinPos;
    this.dirty = true;
    this._clampNormalCursor();
    this._updateDesiredCol();
    this.lastEdit = { kind: "join", count: count };
    return { handled: true, changed: true };
  };

  VimEngine.prototype._toggleCase = function (count) {
    var b = getLineBounds(this.text, this.cursor);
    if (b.end === b.start) return { handled: true, changed: false };
    this._pushUndo();
    var end = Math.min(b.end, this.cursor + count);
    var out = "";
    for (var i = this.cursor; i < end; i++) {
      var c = this.text.charAt(i);
      var u = c.toUpperCase();
      out += (c === u) ? c.toLowerCase() : u;
    }
    this.text = this.text.slice(0, this.cursor) + out + this.text.slice(end);
    this.cursor = Math.min(b.end - 1, end);
    this.dirty = true;
    this._clampNormalCursor();
    this._updateDesiredCol();
    this.lastEdit = { kind: "tilde", count: count };
    return { handled: true, changed: true };
  };

  VimEngine.prototype._execSearch = function (query, dir, wrap) {
    if (!query) return false;
    this.lastSearch = query;
    this.searchDir = dir;
    var idx = -1;
    if (dir > 0) {
      idx = this.text.indexOf(query, this.cursor + 1);
      if (idx === -1 && wrap !== false) {
        idx = this.text.indexOf(query, 0);
        if (idx !== -1) this._setMsg("Search hit BOTTOM, continuing at TOP");
      }
    } else {
      idx = this.cursor > 0 ? this.text.lastIndexOf(query, this.cursor - 1) : -1;
      if (idx === -1 && wrap !== false) {
        idx = this.text.lastIndexOf(query);
        if (idx !== -1) this._setMsg("Search hit TOP, continuing at BOTTOM");
      }
    }
    if (idx === -1) {
      this._setMsg("Pattern not found: " + query, true);
      return false;
    }
    this.cursor = idx;
    this._clampNormalCursor();
    this._updateDesiredCol();
    return true;
  };

  VimEngine.prototype._execExCommand = function (rawCmd) {
    var cmd = String(rawCmd || "").trim();
    this.mode = "normal";
    this.cmdText = "";
    this._clearPending();
    if (!cmd) return { handled: true, changed: false };

    if (/^\d+$/.test(cmd)) {
      var starts = getLineStarts(this.text);
      var line = clamp(parseInt(cmd, 10) - 1, 0, starts.length - 1);
      var b = getLineBounds(this.text, starts[line]);
      this.cursor = firstNonBlankOnLine(this.text, b.start, b.end);
      this._updateDesiredCol();
      this._setMsg("");
      return { handled: true, changed: false };
    }

    if (cmd === "w" || cmd === "w!") {
      this.dirty = false;
      this._setMsg("Written");
      return { handled: true, changed: false, action: { type: "write" } };
    }
    if (cmd === "wq" || cmd === "wq!" || cmd === "x" || cmd === "x!") {
      this.dirty = false;
      this._setMsg("Written & closing");
      return { handled: true, changed: false, action: { type: "write-quit" } };
    }
    if (cmd === "q") {
      if (this.dirty) {
        this._setMsg("E37: No write since last change (add ! to override)", true);
        return { handled: true, changed: false };
      }
      return { handled: true, changed: false, action: { type: "quit" } };
    }
    if (cmd === "q!") {
      this.dirty = false;
      return { handled: true, changed: false, action: { type: "force-quit" } };
    }
    if (/^set\b/.test(cmd)) {
      this._setMsg(":" + cmd);
      return { handled: true, changed: false };
    }

    var sub = parseSubstitute(cmd);
    if (sub) {
      var rx;
      try {
        var flags = sub.flags.indexOf("g") !== -1 ? "g" : "";
        if (sub.flags.indexOf("i") !== -1) flags += "i";
        rx = new RegExp(sub.pattern, flags);
      } catch (e) {
        this._setMsg("Invalid pattern: " + (e && e.message ? e.message : String(e)), true);
        return { handled: true, changed: false };
      }
      var count = 0;
      var nextText;
      if (sub.allLines) {
        var lines = this.text.split("\n");
        for (var i = 0; i < lines.length; i++) {
          lines[i] = lines[i].replace(rx, function () { count++; return sub.replacement; });
        }
        nextText = lines.join("\n");
      } else {
        var cb = getLineBounds(this.text, this.cursor);
        var curLine = this.text.slice(cb.start, cb.end);
        var repLine = curLine.replace(rx, function () { count++; return sub.replacement; });
        nextText = this.text.slice(0, cb.start) + repLine + this.text.slice(cb.end);
      }
      if (count === 0) {
        this._setMsg("Pattern not found: " + sub.pattern, true);
        return { handled: true, changed: false };
      }
      this._pushUndo();
      this.text = nextText;
      this.dirty = true;
      this._clampNormalCursor();
      this._updateDesiredCol();
      this._setMsg(count + " substitution" + (count === 1 ? "" : "s"));
      return { handled: true, changed: true };
    }

    this._setMsg("E492: Not an editor command: " + cmd, true);
    return { handled: true, changed: false };
  };

  VimEngine.prototype._replayLastEdit = function () {
    var edit = this.lastEdit;
    if (!edit) return { handled: true, changed: false };
    if (edit.kind === "paste") return this._paste(edit.before);
    if (edit.kind === "replace") return this._replaceChar(edit.ch, edit.count || 1);
    if (edit.kind === "join") return this._joinLines(edit.count || 1);
    if (edit.kind === "tilde") return this._toggleCase(edit.count || 1);
    if (edit.kind === "deleteChars") return this._deleteChars(edit.count || 1, edit.backwards, edit);
    if (edit.kind === "deleteLines") return this._deleteLines(edit.op, edit.count || 1, edit);
    if (edit.kind === "indentLines") {
      var iRng = this._lineRangeForCount(edit.count || 1);
      return this._applyOperatorRange(edit.op, iRng.start, iRng.end, true, edit);
    }
    if (edit.kind === "opMotion") {
      var res = this._applyOperatorMotion(edit.op, edit.motionKey, edit.count || 1, edit.hasCount, edit.findSpec, edit.textObjSpec, true);
      if (edit.op === "c" && this.mode === "insert") {
        var ins = edit.insertedText || "";
        this.text = this.text.slice(0, this.cursor) + ins + this.text.slice(this.cursor);
        this.cursor += ins.length;
        this._exitInsert();
      }
      return res;
    }
    if (edit.kind === "insertEntry") {
      var insText = edit.insertedText || "";
      var preSnap = { text: this.text, cursor: this.cursor };
      this._pushUndo(preSnap);
      if (edit.entry === "i" || edit.entry === "a" || edit.entry === "I" || edit.entry === "A") {
        var b = getLineBounds(this.text, this.cursor);
        var p = this.cursor;
        if (edit.entry === "a") p = b.end > b.start ? Math.min(b.end, this.cursor + 1) : this.cursor;
        else if (edit.entry === "I") p = firstNonBlankOnLine(this.text, b.start, b.end);
        else if (edit.entry === "A") p = b.end;
        this.text = this.text.slice(0, p) + insText + this.text.slice(p);
        this.cursor = Math.max(p, p + insText.length - 1);
      } else if (edit.entry === "o" || edit.entry === "O") {
        var ob = getLineBounds(this.text, this.cursor);
        var indent = computeAutoIndent(this.text.slice(ob.start, ob.end), this.lang);
        if (edit.entry === "o") {
          var lineAdd = "\n" + indent + insText;
          this.text = this.text.slice(0, ob.end) + lineAdd + this.text.slice(ob.end);
          this.cursor = ob.end + lineAdd.length - (insText.length > 0 ? 1 : 0);
        } else {
          var lineAbove = indent + insText + "\n";
          this.text = this.text.slice(0, ob.start) + lineAbove + this.text.slice(ob.start);
          this.cursor = ob.start + indent.length + insText.length - (insText.length > 0 ? 1 : 0);
        }
      }
      this.dirty = true;
      this._clampNormalCursor();
      this._updateDesiredCol();
      return { handled: true, changed: true };
    }
    return { handled: true, changed: false };
  };

  VimEngine.prototype._applyOperatorMotion = function (op, motionKey, count, hasCount, findSpec, textObjSpec, isReplay) {
    var spec = isReplay ? null : {
      kind: "opMotion",
      op: op,
      motionKey: motionKey,
      count: count,
      hasCount: hasCount,
      findSpec: findSpec,
      textObjSpec: textObjSpec
    };

    if (textObjSpec) {
      var obj = findTextObject(this.text, this.cursor, textObjSpec.ch, textObjSpec.around);
      if (!obj) return { handled: true, changed: false };
      return this._applyOperatorRange(op, obj.start, obj.end, false, spec);
    }

    var m = findSpec
      ? this._findOnLine(findSpec.kind, findSpec.ch, count)
      : this._computeMotionTarget(motionKey, count, hasCount);
    if (!m) return { handled: true, changed: false };

    if (m.linewise) {
      var a = getLineBounds(this.text, this.cursor);
      var b = getLineBounds(this.text, m.pos);
      var start = Math.min(a.start, b.start);
      var end = Math.max(a.end, b.end);
      if (end < this.text.length && this.text.charAt(end) === "\n") end++;
      else if (op === "d" && start > 0 && end === this.text.length && this.text.charAt(start - 1) === "\n") start--;
      return this._applyOperatorRange(op, start, end, true, spec);
    }

    var s = Math.min(this.cursor, m.pos);
    var e = Math.max(this.cursor, m.pos);
    if (m.inclusive && e < this.text.length && this.text.charAt(e) !== "\n") {
      e++;
    } else if (m.wordForward && m.pos > this.cursor) {
      // `cw` in Vim does not consume trailing whitespace on the word
      if (op === "c") {
        var bnd = getLineBounds(this.text, this.cursor);
        var wEnd = findNextWordEnd(this.text, this.cursor, motionKey === "W");
        e = Math.min(bnd.end, Math.max(this.cursor + 1, wEnd + 1));
      } else {
        e = m.pos;
      }
    }
    if (e <= s) return { handled: true, changed: false };
    return this._applyOperatorRange(op, s, e, false, spec);
  };

  VimEngine.prototype.handleKey = function (e) {
    var key = e && e.key ? String(e.key) : "";
    var ctrl = !!(e && e.ctrlKey);
    var meta = !!(e && e.metaKey);
    var alt = !!(e && e.altKey);

    if (meta || alt) return { handled: false, changed: false };
    if (key === "Shift" || key === "Control" || key === "Alt" || key === "Meta" || key === "CapsLock") {
      return { handled: false, changed: false };
    }

    // ---- Command / Search bar mode ----
    if (this.mode === "command" || this.mode === "search") {
      if (key === "Escape" || (ctrl && key === "[")) {
        this.mode = "normal";
        this.cmdText = "";
        this._setMsg("");
        return { handled: true, changed: false };
      }
      if (key === "Enter") {
        if (this.mode === "command") {
          return this._execExCommand(this.cmdText);
        }
        var q = this.cmdText;
        var dir = this.cmdPrefix === "?" ? -1 : 1;
        this.mode = "normal";
        this.cmdText = "";
        this._execSearch(q, dir, true);
        return { handled: true, changed: false };
      }
      if (key === "Backspace") {
        if (this.cmdText.length === 0) {
          this.mode = "normal";
          this._setMsg("");
        } else {
          this.cmdText = this.cmdText.slice(0, -1);
        }
        return { handled: true, changed: false };
      }
      if (key.length === 1 && !ctrl) {
        this.cmdText += key;
        return { handled: true, changed: false };
      }
      return { handled: true, changed: false };
    }

    // ---- Insert mode ----
    if (this.mode === "insert") {
      if (key === "Escape" || (ctrl && key === "[")) {
        this._exitInsert();
        return { handled: true, changed: false };
      }
      if (ctrl && key.toLowerCase() === "w") {
        var bStart = getLineBounds(this.text, this.cursor).start;
        var p = this.cursor;
        while (p > bStart && isSpace(this.text.charAt(p - 1))) p--;
        while (p > bStart && !isSpace(this.text.charAt(p - 1))) p--;
        if (p < this.cursor) {
          this.text = this.text.slice(0, p) + this.text.slice(this.cursor);
          this.cursor = p;
          this.dirty = true;
          return { handled: true, changed: true };
        }
        return { handled: true, changed: false };
      }
      if (ctrl && key.toLowerCase() === "u") {
        var lnStart = getLineBounds(this.text, this.cursor).start;
        if (lnStart < this.cursor) {
          this.text = this.text.slice(0, lnStart) + this.text.slice(this.cursor);
          this.cursor = lnStart;
          this.dirty = true;
          return { handled: true, changed: true };
        }
        return { handled: true, changed: false };
      }
      // Printable keys, Backspace, Delete, Tab, Enter, Arrows handled by Editor/textarea
      return { handled: false, changed: false };
    }

    // ---- Visual / Visual-Line mode ----
    if (this.mode === "visual" || this.mode === "visual-line") {
      if (key === "Escape" || (ctrl && key === "[") || (key === "v" && this.mode === "visual") || (key === "V" && this.mode === "visual-line")) {
        this.mode = "normal";
        this._clearPending();
        this._clampNormalCursor();
        this._updateDesiredCol();
        this._setMsg("");
        return { handled: true, changed: false };
      }
      if (key === "v" && this.mode === "visual-line") {
        this.mode = "visual";
        return { handled: true, changed: false };
      }
      if (key === "V" && this.mode === "visual") {
        this.mode = "visual-line";
        return { handled: true, changed: false };
      }

      if (/^[1-9]$/.test(key) || (key === "0" && this.countBuf.length > 0)) {
        this.countBuf += key;
        return { handled: true, changed: false };
      }

      if (this.opPending === "g") {
        this.opPending = "";
        if (key === "g") {
          var gc = this.countBuf.length > 0;
          var gn = this._takeCount(1);
          var gm = this._computeMotionTarget("gg", gn, gc);
          if (gm) {
            this.cursor = gm.pos;
            this._updateDesiredCol();
          }
          return { handled: true, changed: false };
        }
        return { handled: true, changed: false };
      }

      if (key === "g" && !ctrl) {
        this.opPending = "g";
        return { handled: true, changed: false };
      }

      if (key === "d" || key === "x" || key === "Delete" || key === "Backspace" || key === "y" || key === "c" || key === "s" || key === ">" || key === "<") {
        var rng = this.getVisualRange();
        var op = (key === "x" || key === "Delete" || key === "Backspace") ? "d" : (key === "s" ? "c" : key);
        this.mode = "normal";
        this._clearPending();
        if (!rng) return { handled: true, changed: false };
        return this._applyOperatorRange(op, rng.start, rng.end, rng.linewise, null);
      }

      var vHasCount = this.countBuf.length > 0;
      var vCount = this._takeCount(1);
      var vKey = ctrl ? ("Ctrl+" + key.toLowerCase()) : key;
      var vm = this._computeMotionTarget(vKey, vCount, vHasCount);
      if (vm) {
        this.cursor = vm.pos;
        if (!vm.keepDesired) this._updateDesiredCol();
        return { handled: true, changed: false };
      }
      return { handled: true, changed: false };
    }

    // ---- Normal mode ----
    if (key === "Escape" || (ctrl && key === "[")) {
      this._clearPending();
      this._setMsg("");
      return { handled: true, changed: false };
    }

    // Pending single-char operators: r, f, F, t, T
    if (this.opPending === "r") {
      this.opPending = "";
      var rCount = this._takeCount(1);
      if (key.length === 1 && !ctrl) {
        return this._replaceChar(key, rCount);
      }
      return { handled: true, changed: false };
    }

    if (this.opPending === "f" || this.opPending === "F" || this.opPending === "t" || this.opPending === "T" ||
        /^[dc y][fFtT]$/.test(this.opPending)) {
      var pendOp = this.opPending.length === 2 ? this.opPending.charAt(0) : "";
      var findKind = this.opPending.charAt(this.opPending.length - 1);
      this.opPending = "";
      var fHasCount = this.countBuf.length > 0;
      var fCount = this._takeCount(1);
      if (key.length !== 1 || ctrl) return { handled: true, changed: false };
      this.lastFind = { kind: findKind, ch: key };
      if (pendOp) {
        return this._applyOperatorMotion(pendOp, null, fCount, fHasCount, { kind: findKind, ch: key }, null, false);
      }
      var fm = this._findOnLine(findKind, key, fCount);
      if (fm) {
        this.cursor = fm.pos;
        this._updateDesiredCol();
      }
      return { handled: true, changed: false };
    }

    // Pending Z (ZZ / ZQ)
    if (this.opPending === "Z") {
      this._clearPending();
      if (key === "Z") {
        this.dirty = false;
        return { handled: true, changed: false, action: { type: "write-quit" } };
      }
      if (key === "Q") {
        this.dirty = false;
        return { handled: true, changed: false, action: { type: "force-quit" } };
      }
      return { handled: true, changed: false };
    }

    // Pending text object (diw, daw, ci", etc.)
    if (this.textObjPrefix && (this.opPending === "d" || this.opPending === "c" || this.opPending === "y")) {
      var tOp = this.opPending;
      var around = this.textObjPrefix === "a";
      this._clearPending();
      if (key.length === 1 && !ctrl) {
        return this._applyOperatorMotion(tOp, null, 1, false, null, { ch: key, around: around }, false);
      }
      return { handled: true, changed: false };
    }

    // Pending g (gg, dgg, cgg, ygg)
    if (this.opPending === "g" || /^[dcy]g$/.test(this.opPending)) {
      var gOp = this.opPending.length === 2 ? this.opPending.charAt(0) : "";
      this.opPending = "";
      var ggHasCount = this.countBuf.length > 0;
      var ggCount = this._takeCount(1);
      if (key === "g") {
        if (gOp) return this._applyOperatorMotion(gOp, "gg", ggCount, ggHasCount, null, null, false);
        var ggRes = this._computeMotionTarget("gg", ggCount, ggHasCount);
        if (ggRes) {
          this.cursor = ggRes.pos;
          this._updateDesiredCol();
        }
      }
      return { handled: true, changed: false };
    }

    // Numeric count prefix
    if (/^[1-9]$/.test(key) || (key === "0" && this.countBuf.length > 0)) {
      this.countBuf += key;
      return { handled: true, changed: false };
    }

    // Operator-pending handling (d, c, y, >, <)
    if (this.opPending === "d" || this.opPending === "c" || this.opPending === "y" || this.opPending === ">" || this.opPending === "<") {
      var curOp = this.opPending;
      if (key === curOp) {
        this.opPending = "";
        var lineCount = this._takeCount(1);
        if (curOp === ">" || curOp === "<") {
          var lRng = this._lineRangeForCount(lineCount);
          return this._applyOperatorRange(curOp, lRng.start, lRng.end, true, { kind: "indentLines", op: curOp, count: lineCount });
        }
        return this._deleteLines(curOp, lineCount, { kind: "deleteLines", op: curOp, count: lineCount });
      }
      if ((curOp === "d" || curOp === "c" || curOp === "y") && (key === "i" || key === "a")) {
        this.textObjPrefix = key;
        return { handled: true, changed: false };
      }
      if ((curOp === "d" || curOp === "c" || curOp === "y") && (key === "f" || key === "F" || key === "t" || key === "T" || key === "g")) {
        this.opPending = curOp + key;
        return { handled: true, changed: false };
      }
      this.opPending = "";
      var mHasCount = this.countBuf.length > 0;
      var mCount = this._takeCount(1);
      var mKey = ctrl ? ("Ctrl+" + key.toLowerCase()) : key;
      return this._applyOperatorMotion(curOp, mKey, mCount, mHasCount, null, null, false);
    }

    // Undo / Redo
    if (key === "u" && !ctrl) {
      this._clearPending();
      if (!this.undoStack.length) {
        this._setMsg("Already at oldest change");
        return { handled: true, changed: false };
      }
      this.redoStack.push({ text: this.text, cursor: this.cursor });
      var snap = this.undoStack.pop();
      this.text = snap.text;
      this.cursor = snap.cursor;
      this.dirty = this.undoStack.length > 0;
      this._clampNormalCursor();
      this._updateDesiredCol();
      this._setMsg("Undone");
      return { handled: true, changed: true };
    }
    if (ctrl && key.toLowerCase() === "r") {
      this._clearPending();
      if (!this.redoStack.length) {
        this._setMsg("Already at newest change");
        return { handled: true, changed: false };
      }
      this.undoStack.push({ text: this.text, cursor: this.cursor });
      var rsnap = this.redoStack.pop();
      this.text = rsnap.text;
      this.cursor = rsnap.cursor;
      this.dirty = true;
      this._clampNormalCursor();
      this._updateDesiredCol();
      this._setMsg("Redone");
      return { handled: true, changed: true };
    }

    // Repeat last edit
    if (key === "." && !ctrl) {
      this._clearPending();
      return this._replayLastEdit();
    }

    // Start command / search / visual / operator
    if (key === ":" && !ctrl) {
      this._clearPending();
      this.mode = "command";
      this.cmdPrefix = ":";
      this.cmdText = "";
      this._setMsg("");
      return { handled: true, changed: false };
    }
    if ((key === "/" || key === "?") && !ctrl) {
      this._clearPending();
      this.mode = "search";
      this.cmdPrefix = key;
      this.cmdText = "";
      this._setMsg("");
      return { handled: true, changed: false };
    }
    if (key === "n" && !ctrl) {
      var nc = this._takeCount(1);
      for (var ni = 0; ni < nc; ni++) this._execSearch(this.lastSearch, this.searchDir, true);
      return { handled: true, changed: false };
    }
    if (key === "N" && !ctrl) {
      var Nc = this._takeCount(1);
      for (var Ni = 0; Ni < Nc; Ni++) this._execSearch(this.lastSearch, -this.searchDir, true);
      return { handled: true, changed: false };
    }

    if (key === "v" && !ctrl) {
      this._clearPending();
      this.mode = "visual";
      this.anchor = this.cursor;
      this._setMsg("");
      return { handled: true, changed: false };
    }
    if (key === "V" && !ctrl) {
      this._clearPending();
      this.mode = "visual-line";
      this.anchor = this.cursor;
      this._setMsg("");
      return { handled: true, changed: false };
    }

    if (!ctrl && (key === "d" || key === "c" || key === "y" || key === ">" || key === "<" ||
        key === "g" || key === "r" || key === "f" || key === "F" || key === "t" || key === "T" || key === "Z")) {
      this.opPending = key;
      return { handled: true, changed: false };
    }

    if (key === ";" && !ctrl && this.lastFind) {
      var sc1 = this._takeCount(1);
      var fm1 = this._findOnLine(this.lastFind.kind, this.lastFind.ch, sc1);
      if (fm1) { this.cursor = fm1.pos; this._updateDesiredCol(); }
      return { handled: true, changed: false };
    }
    if (key === "," && !ctrl && this.lastFind) {
      var rev = { f: "F", F: "f", t: "T", T: "t" }[this.lastFind.kind];
      var sc2 = this._takeCount(1);
      var fm2 = this._findOnLine(rev, this.lastFind.ch, sc2);
      if (fm2) { this.cursor = fm2.pos; this._updateDesiredCol(); }
      return { handled: true, changed: false };
    }

    var hasCount = this.countBuf.length > 0;
    var count = this._takeCount(1);

    // Backspace in Normal mode moves left 1 character (never deletes text)
    if (key === "Backspace" && !ctrl) {
      var target = this.cursor;
      for (var bi = 0; bi < count; bi++) {
        if (target <= 0) break;
        target--;
        if (target > 0 && this.text.charAt(target) === "\n") {
          var prevB = getLineBounds(this.text, target - 1);
          target = prevB.end > prevB.start ? prevB.end - 1 : prevB.start;
        }
      }
      this.cursor = target;
      this._clampNormalCursor();
      this._updateDesiredCol();
      return { handled: true, changed: false };
    }

    // Single-key delete / change / yank shortcuts
    if ((key === "x" && !ctrl) || key === "Delete") {
      return this._deleteChars(count, false, { kind: "deleteChars", count: count, backwards: false });
    }
    if (key === "X" && !ctrl) {
      return this._deleteChars(count, true, { kind: "deleteChars", count: count, backwards: true });
    }
    if (key === "D" && !ctrl) {
      var db = getLineBounds(this.text, this.cursor);
      return this._applyOperatorRange("d", this.cursor, db.end, false, { kind: "opMotion", op: "d", motionKey: "$", count: 1 });
    }
    if (key === "C" && !ctrl) {
      var cb = getLineBounds(this.text, this.cursor);
      return this._applyOperatorRange("c", this.cursor, cb.end, false, { kind: "opMotion", op: "c", motionKey: "$", count: 1 });
    }
    if (key === "s" && !ctrl) {
      var sb = getLineBounds(this.text, this.cursor);
      var sEnd = Math.min(sb.end, this.cursor + count);
      return this._applyOperatorRange("c", this.cursor, sEnd, false, { kind: "opMotion", op: "c", motionKey: "l", count: count });
    }
    if (key === "S" && !ctrl) {
      return this._deleteLines("c", count, { kind: "deleteLines", op: "c", count: count });
    }
    if (key === "Y" && !ctrl) {
      return this._deleteLines("y", count, null);
    }
    if (key === "p" && !ctrl) return this._paste(false);
    if (key === "P" && !ctrl) return this._paste(true);
    if (key === "J" && !ctrl) return this._joinLines(count);
    if (key === "~" && !ctrl) return this._toggleCase(count);

    // Enter Insert mode commands
    if (!ctrl && (key === "i" || key === "I" || key === "a" || key === "A" || key === "o" || key === "O")) {
      var preSnap = { text: this.text, cursor: this.cursor };
      var lb = getLineBounds(this.text, this.cursor);
      if (key === "i") {
        this._enterInsert({ kind: "insertEntry", entry: "i" }, preSnap);
        return { handled: true, changed: false };
      }
      if (key === "a") {
        if (lb.end > lb.start) this.cursor = Math.min(lb.end, this.cursor + 1);
        this._enterInsert({ kind: "insertEntry", entry: "a" }, preSnap);
        return { handled: true, changed: false };
      }
      if (key === "I") {
        this.cursor = firstNonBlankOnLine(this.text, lb.start, lb.end);
        this._enterInsert({ kind: "insertEntry", entry: "I" }, preSnap);
        return { handled: true, changed: false };
      }
      if (key === "A") {
        this.cursor = lb.end;
        this._enterInsert({ kind: "insertEntry", entry: "A" }, preSnap);
        return { handled: true, changed: false };
      }
      if (key === "o") {
        var indentBelow = computeAutoIndent(this.text.slice(lb.start, lb.end), this.lang);
        var addBelow = "\n" + indentBelow;
        this.text = this.text.slice(0, lb.end) + addBelow + this.text.slice(lb.end);
        this.cursor = lb.end + addBelow.length;
        this.dirty = true;
        this._enterInsert({ kind: "insertEntry", entry: "o" }, preSnap);
        return { handled: true, changed: true };
      }
      if (key === "O") {
        var indentAbove = computeAutoIndent(this.text.slice(lb.start, lb.end), this.lang);
        var addAbove = indentAbove + "\n";
        this.text = this.text.slice(0, lb.start) + addAbove + this.text.slice(lb.start);
        this.cursor = lb.start + indentAbove.length;
        this.dirty = true;
        this._enterInsert({ kind: "insertEntry", entry: "O" }, preSnap);
        return { handled: true, changed: true };
      }
    }

    // Motions
    var mKey = ctrl ? ("Ctrl+" + key.toLowerCase()) : key;
    var motion = this._computeMotionTarget(mKey, count, hasCount);
    if (motion) {
      this.cursor = motion.pos;
      this._clampNormalCursor();
      if (!motion.keepDesired) this._updateDesiredCol();
      return { handled: true, changed: false };
    }

    // Ignore any other printable keys in Normal mode so they don't corrupt buffer
    if (key.length === 1 && !ctrl) {
      return { handled: true, changed: false };
    }

    return { handled: false, changed: false };
  };

  CKAD.ui.VimEngine = VimEngine;
})(typeof window !== "undefined" ? window : globalThis);
