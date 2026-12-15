(function (global) {
  'use strict';

  const CKAD = (global.CKAD = global.CKAD || {});

  function getYaml() {
    return CKAD.yaml || {
      parse: (s) => JSON.parse(s),
      parseAll: (s) => [JSON.parse(s)],
      dump: (o) => JSON.stringify(o, null, 2),
      lint: () => []
    };
  }

  function deepClone(obj) {
    return obj == null ? obj : JSON.parse(JSON.stringify(obj));
  }

  function padRight(str, len) {
    const s = String(str == null ? '' : str);
    return s.length >= len ? s : s + ' '.repeat(len - s.length);
  }

  function formatTable(headers, rows, noHeaders) {
    const allRows = noHeaders ? rows : [headers, ...rows];
    if (!allRows.length) return '';
    const widths = headers.map((_, i) =>
      allRows.reduce((max, r) => Math.max(max, String(r[i] != null ? r[i] : '').length), 0)
    );
    return allRows
      .map((r) =>
        r
          .map((cell, i) => (i === r.length - 1 ? String(cell != null ? cell : '') : padRight(cell, widths[i])))
          .join('   ')
      )
      .join('\n');
  }

  function formatAge(ts) {
    if (!ts) return '1m';
    const ms = Math.max(0, Date.now() - new Date(ts).getTime());
    const s = Math.floor(ms / 1000);
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h`;
    return `${Math.floor(h / 24)}d`;
  }

  function encodeBase64(str) {
    const s = String(str == null ? '' : str);
    if (typeof btoa === 'function') {
      const bytes = new TextEncoder().encode(s);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    }
    return Buffer.from(s, 'utf8').toString('base64');
  }

  function decodeBase64(b64) {
    const clean = String(b64 || '').replace(/\s+/g, '');
    if (typeof atob === 'function') {
      const bin = atob(clean);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    }
    return Buffer.from(clean, 'base64').toString('utf8');
  }

  function globToRegex(pat) {
    let re = '^';
    for (let i = 0; i < pat.length; i++) {
      const c = pat[i];
      if (c === '*') re += '.*';
      else if (c === '?') re += '.';
      else if ('.+^${}()|[]\\'.includes(c)) re += '\\' + c;
      else re += c;
    }
    return new RegExp(re + '$');
  }

  function getByPath(obj, pathStr) {
    if (!pathStr) return obj;
    const clean = pathStr.replace(/^\./, '');
    if (!clean) return obj;
    const parts = [];
    let i = 0;
    while (i < clean.length) {
      if (clean[i] === '[') {
        const end = clean.indexOf(']', i);
        if (end === -1) break;
        parts.push(clean.slice(i + 1, end));
        i = end + 1;
        if (clean[i] === '.') i++;
      } else if (clean[i] === '.') {
        i++;
      } else {
        let j = i;
        while (j < clean.length && clean[j] !== '.' && clean[j] !== '[') j++;
        parts.push(clean.slice(i, j));
        i = j;
      }
    }
    let cur = [obj];
    for (const part of parts) {
      const next = [];
      for (const item of cur) {
        if (item == null) continue;
        if (part === '*') {
          if (Array.isArray(item)) next.push(...item);
          else if (typeof item === 'object') next.push(...Object.values(item));
        } else if (/^-?\d+$/.test(part) && Array.isArray(item)) {
          const idx = parseInt(part, 10);
          const realIdx = idx < 0 ? item.length + idx : idx;
          if (realIdx >= 0 && realIdx < item.length) next.push(item[realIdx]);
        } else if (part.startsWith('?(@.')) {
          const m = part.match(/^\?\(@\.([^=!<>]+)(==|!=)"?([^"\])]+)"?\)$/);
          if (m && Array.isArray(item)) {
            const [, field, op, val] = m;
            for (const el of item) {
              const fv = getByPath(el, '.' + field);
              const match = op === '==' ? String(fv) === val : String(fv) !== val;
              if (match) next.push(el);
            }
          }
        } else if (typeof item === 'object' && part in item) {
          next.push(item[part]);
        }
      }
      cur = next;
    }
    if (cur.length === 0) return undefined;
    return cur.length === 1 ? cur[0] : cur;
  }

  function evalJsonPath(obj, expr) {
    let template = String(expr || '').trim();
    if (template.startsWith("'") && template.endsWith("'")) template = template.slice(1, -1);
    if (template.startsWith('"') && template.endsWith('"')) template = template.slice(1, -1);

    function renderSegment(seg, ctx) {
      return seg.replace(/\{([^}]+)\}/g, (_, inner) => {
        const t = inner.trim();
        if (t === '"\\n"' || t === "'\\n'") return '\n';
        if (t === '"\\t"' || t === "'\\t'") return '\t';
        if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
          return t.slice(1, -1).replace(/\\n/g, '\n').replace(/\\t/g, '\t');
        }
        const val = getByPath(ctx, t);
        if (val === undefined || val === null) return '';
        if (Array.isArray(val)) return val.map((v) => (typeof v === 'object' ? JSON.stringify(v) : String(v))).join(' ');
        if (typeof val === 'object') return JSON.stringify(val);
        return String(val);
      });
    }

    // Expand balanced {range <path>}...{end} blocks (supports nesting + surrounding fields)
    let out = '';
    let idx = 0;
    while (idx < template.length) {
      const start = template.indexOf('{range ', idx);
      if (start === -1) {
        out += renderSegment(template.slice(idx), obj);
        break;
      }
      out += renderSegment(template.slice(idx, start), obj);
      const pathEnd = template.indexOf('}', start);
      if (pathEnd === -1) {
        out += renderSegment(template.slice(start), obj);
        break;
      }
      const pathExpr = template.slice(start + 7, pathEnd).trim();
      // Find matching {end} accounting for nested {range ...}
      let scan = pathEnd + 1;
      let depth = 1;
      let bodyEnd = -1;
      while (scan < template.length) {
        const nextRange = template.indexOf('{range ', scan);
        const nextEnd = template.indexOf('{end}', scan);
        if (nextEnd === -1) break;
        if (nextRange !== -1 && nextRange < nextEnd) {
          depth++;
          scan = nextRange + 7;
        } else {
          depth--;
          if (depth === 0) {
            bodyEnd = nextEnd;
            break;
          }
          scan = nextEnd + 5;
        }
      }
      if (bodyEnd === -1) {
        out += renderSegment(template.slice(start), obj);
        break;
      }
      const body = template.slice(pathEnd + 1, bodyEnd);
      const list = getByPath(obj, pathExpr);
      const arr = Array.isArray(list) ? list : list !== undefined ? [list] : [];
      out += arr.map((item) => evalJsonPath(item, body)).join('');
      idx = bodyEnd + 5;
    }
    return out;
  }

  function parseSelector(selStr) {
    if (!selStr) return [];
    const parts = [];
    let cur = '';
    let depth = 0;
    for (let i = 0; i < selStr.length; i++) {
      const c = selStr[i];
      if (c === '(') depth++;
      else if (c === ')') depth = Math.max(0, depth - 1);
      if (c === ',' && depth === 0) {
        if (cur.trim()) parts.push(cur.trim());
        cur = '';
      } else {
        cur += c;
      }
    }
    if (cur.trim()) parts.push(cur.trim());
    return parts.map((p) => {
      let m = p.match(/^([A-Za-z0-9_.\-/]+)\s+in\s+\(([^)]+)\)$/);
      if (m) return { key: m[1], op: 'in', values: m[2].split(',').map((s) => s.trim()) };
      m = p.match(/^([A-Za-z0-9_.\-/]+)\s+notin\s+\(([^)]+)\)$/);
      if (m) return { key: m[1], op: 'notin', values: m[2].split(',').map((s) => s.trim()) };
      m = p.match(/^([A-Za-z0-9_.\-/]+)!=(.+)$/);
      if (m) return { key: m[1], op: '!=', value: m[2].trim() };
      m = p.match(/^([A-Za-z0-9_.\-/]+)==?(.+)$/);
      if (m) return { key: m[1], op: '=', value: m[2].trim() };
      m = p.match(/^!([A-Za-z0-9_.\-/]+)$/);
      if (m) return { key: m[1], op: '!exists' };
      return { key: p, op: 'exists' };
    });
  }

  function matchLabels(labels, selStr) {
    if (!selStr) return true;
    const lbls = labels || {};
    const rules = parseSelector(selStr);
    return rules.every((r) => {
      const has = Object.prototype.hasOwnProperty.call(lbls, r.key);
      const val = lbls[r.key];
      if (r.op === '=') return has && String(val) === r.value;
      if (r.op === '!=') return !has || String(val) !== r.value;
      if (r.op === 'in') return has && r.values.includes(String(val));
      if (r.op === 'notin') return !has || !r.values.includes(String(val));
      if (r.op === 'exists') return has;
      if (r.op === '!exists') return !has;
      return true;
    });
  }

  function matchFieldSelector(obj, fsStr) {
    if (!fsStr) return true;
    const rules = parseSelector(fsStr);
    return rules.every((r) => {
      const v = getByPath(obj, '.' + r.key);
      if (r.op === '=') return String(v) === r.value;
      if (r.op === '!=') return String(v) !== r.value;
      return true;
    });
  }

  function parseCsvList(s) {
    return String(s || '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  }

  function parseKeyValuePairs(items) {
    const out = {};
    for (const item of items) {
      const idx = item.indexOf('=');
      if (idx > 0) out[item.slice(0, idx)] = item.slice(idx + 1);
    }
    return out;
  }

  function parseResourceSpec(str) {
    const out = {};
    for (const part of parseCsvList(str)) {
      const idx = part.indexOf('=');
      if (idx > 0) out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
    }
    return out;
  }

  function parseCpuMilli(v) {
    const s = String(v || '0').trim();
    if (s.endsWith('m')) return parseFloat(s.slice(0, -1)) || 0;
    return (parseFloat(s) || 0) * 1000;
  }

  function parseMemMi(v) {
    const s = String(v || '0').trim();
    if (s.endsWith('Ki')) return (parseFloat(s) || 0) / 1024;
    if (s.endsWith('Mi')) return parseFloat(s) || 0;
    if (s.endsWith('Gi')) return (parseFloat(s) || 0) * 1024;
    if (s.endsWith('M')) return parseFloat(s) || 0;
    if (s.endsWith('G')) return (parseFloat(s) || 0) * 1000;
    return (parseFloat(s) || 0) / (1024 * 1024);
  }

  // ==================== Shell Lexer & Parser ====================

  function preprocessHeredocs(raw) {
    const lines = raw.replace(/\r\n/g, '\n').split('\n');
    const out = [];
    const heredocs = [];
    let i = 0;
    while (i < lines.length) {
      let line = lines[i];
      // Handle line continuations when not in heredoc
      while (line.endsWith('\\') && !line.endsWith('\\\\') && i + 1 < lines.length) {
        line = line.slice(0, -1) + lines[++i];
      }
      // Scan line for <<DELIM outside single/double quotes
      const found = [];
      let inS = false;
      let inD = false;
      for (let j = 0; j < line.length; j++) {
        const ch = line[j];
        if (ch === '\\' && !inS) {
          j++;
          continue;
        }
        if (ch === "'" && !inD) inS = !inS;
        else if (ch === '"' && !inS) inD = !inD;
        else if (!inS && !inD && ch === '#') break;
        else if (!inS && !inD && ch === '<' && line[j + 1] === '<') {
          let stripTabs = false;
          let k = j + 2;
          if (line[k] === '-') {
            stripTabs = true;
            k++;
          }
          while (k < line.length && (line[k] === ' ' || line[k] === '\t')) k++;
          let quoted = false;
          let delim = '';
          if (line[k] === "'" || line[k] === '"') {
            const q = line[k++];
            quoted = true;
            while (k < line.length && line[k] !== q) delim += line[k++];
            if (line[k] === q) k++;
          } else {
            while (k < line.length && !/[\s;|&<>]/.test(line[k])) delim += line[k++];
          }
          if (delim) {
            const id = heredocs.length;
            found.push({ id, delim, quoted, stripTabs, start: j, end: k });
            heredocs.push({ delim, quoted, stripTabs, body: '' });
            j = k - 1;
          }
        }
      }
      if (found.length > 0) {
        // Replace <<DELIM tokens with <<__HD_id__
        let rebuilt = '';
        let pos = 0;
        for (const f of found) {
          rebuilt += line.slice(pos, f.start) + `<<__HD_${f.id}__`;
          pos = f.end;
        }
        rebuilt += line.slice(pos);
        out.push(rebuilt);
        for (const f of found) {
          const bodyLines = [];
          while (i + 1 < lines.length) {
            i++;
            const cand = f.stripTabs ? lines[i].replace(/^\t+/, '') : lines[i];
            if (cand === f.delim) break;
            bodyLines.push(cand);
          }
          heredocs[f.id].body = bodyLines.length ? bodyLines.join('\n') + '\n' : '';
        }
      } else {
        out.push(line);
      }
      i++;
    }
    return { script: out.join('\n'), heredocs };
  }

  function tokenizeLine(input) {
    const tokens = [];
    let i = 0;
    const len = input.length;

    while (i < len) {
      const ch = input[i];
      if (ch === ' ' || ch === '\t') {
        i++;
        continue;
      }
      if (ch === '\n' || ch === ';') {
        tokens.push({ type: 'op', value: ';' });
        i++;
        continue;
      }
      if (ch === '#') {
        while (i < len && input[i] !== '\n') i++;
        continue;
      }
      if (ch === '&' && input[i + 1] === '&') {
        tokens.push({ type: 'op', value: '&&' });
        i += 2;
        continue;
      }
      if (ch === '|' && input[i + 1] === '|') {
        tokens.push({ type: 'op', value: '||' });
        i += 2;
        continue;
      }
      if (ch === '|') {
        tokens.push({ type: 'op', value: '|' });
        i++;
        continue;
      }
      if (ch === '2' && input[i + 1] === '>' && input[i + 2] === '&' && input[i + 3] === '1') {
        tokens.push({ type: 'redir', value: '2>&1' });
        i += 4;
        continue;
      }
      if (ch === '2' && input[i + 1] === '>') {
        tokens.push({ type: 'redir', value: input[i + 2] === '>' ? '2>>' : '2>' });
        i += input[i + 2] === '>' ? 3 : 2;
        continue;
      }
      if (ch === '>' && input[i + 1] === '>') {
        tokens.push({ type: 'redir', value: '>>' });
        i += 2;
        continue;
      }
      if (ch === '>') {
        tokens.push({ type: 'redir', value: '>' });
        i++;
        continue;
      }
      if (ch === '<' && input[i + 1] === '<') {
        tokens.push({ type: 'redir', value: '<<' });
        i += 2;
        continue;
      }
      if (ch === '<') {
        tokens.push({ type: 'redir', value: '<' });
        i++;
        continue;
      }

      // Word token preserving raw quote segments for accurate expansion
      const parts = [];
      let raw = '';
      while (i < len) {
        const c = input[i];
        if (/[\s;|&<>]/.test(c)) break;
        if (c === "'") {
          i++;
          let buf = '';
          while (i < len && input[i] !== "'") {
            buf += input[i++];
          }
          if (i < len && input[i] === "'") i++;
          parts.push({ kind: 'single', text: buf });
          raw += "'" + buf + "'";
        } else if (c === '"') {
          i++;
          let buf = '';
          while (i < len && input[i] !== '"') {
            if (input[i] === '\\' && i + 1 < len) {
              const nxt = input[i + 1];
              if (nxt === '"' || nxt === '\\' || nxt === '$' || nxt === '`') {
                buf += nxt === '$' || nxt === '`' ? '\x00ESC' + nxt : nxt;
                i += 2;
                continue;
              }
            }
            if (input[i] === '$' && input[i + 1] === '(') {
              const sub = readCommandSub(input, i + 2);
              buf += '$(' + sub.body + ')';
              i = sub.nextIdx;
              continue;
            }
            buf += input[i++];
          }
          if (i < len && input[i] === '"') i++;
          parts.push({ kind: 'double', text: buf });
          raw += '"' + buf + '"';
        } else if (c === '\\' && i + 1 < len) {
          const nxt = input[i + 1];
          parts.push({ kind: 'single', text: nxt });
          raw += '\\' + nxt;
          i += 2;
        } else if (c === '$' && input[i + 1] === '(') {
          const sub = readCommandSub(input, i + 2);
          parts.push({ kind: 'unquoted', text: '$(' + sub.body + ')' });
          raw += '$(' + sub.body + ')';
          i = sub.nextIdx;
        } else {
          let buf = '';
          while (i < len && !/[\s;|&<>'"\\]/.test(input[i])) {
            if (input[i] === '$' && input[i + 1] === '(') {
              const sub = readCommandSub(input, i + 2);
              buf += '$(' + sub.body + ')';
              i = sub.nextIdx;
            } else {
              buf += input[i++];
            }
          }
          parts.push({ kind: 'unquoted', text: buf });
          raw += buf;
        }
      }
      tokens.push({ type: 'word', parts, raw });
    }
    return tokens;
  }

  function readCommandSub(str, startIdx) {
    let i = startIdx;
    let depth = 1;
    let inS = false;
    let inD = false;
    let body = '';
    while (i < str.length && depth > 0) {
      const c = str[i];
      if (c === '\\' && !inS && i + 1 < str.length) {
        body += c + str[i + 1];
        i += 2;
        continue;
      }
      if (c === "'" && !inD) inS = !inS;
      else if (c === '"' && !inS) inD = !inD;
      else if (!inS && !inD) {
        if (c === '(') depth++;
        else if (c === ')') {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
      }
      body += c;
      i++;
    }
    return { body, nextIdx: i };
  }

  function expandBrace(str) {
    const m = str.match(/^(.*)\{([^{},]+(?:,[^{},]+)+)\}(.*)$/);
    if (!m) return [str];
    const [, prefix, inner, suffix] = m;
    const alts = inner.split(',');
    const results = [];
    for (const a of alts) {
      for (const sub of expandBrace(prefix + a + suffix)) results.push(sub);
    }
    return results;
  }

  // ==================== ShellSession ====================

  function ShellSession(cluster, callbacks) {
    this.cluster = cluster;
    this.callbacks = callbacks || {};
    this.env = {
      do: '--dry-run=client -o yaml',
      now: '--force --grace-period 0',
      repo: 'localhost:5000',
      ns: 'default',
      HOME: '/root',
      USER: 'root',
      SHELL: '/bin/bash',
      PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
      VIMINIT: 'set expandtab tabstop=2 shiftwidth=2 autoindent number | syntax on'
    };
    this.aliases = {
      k: 'kubectl'
    };
    this.lastExitCode = 0;
    this.positional = [];
    this.currentContext = 'ckad';
    this.portForwards = [];
    if (this.cluster && this.cluster.vfs && !this.cluster.vfs.cwd) {
      this.cluster.vfs.cwd = '/root';
    }
  }

  ShellSession.prototype.getCwd = function () {
    return (this.cluster && this.cluster.vfs && this.cluster.vfs.cwd) || '/root';
  };

  ShellSession.prototype.setCwd = function (dir) {
    if (this.cluster && this.cluster.vfs) {
      this.cluster.vfs.cwd = dir;
    }
  };

  ShellSession.prototype.resolvePath = function (p) {
    if (!p) return this.getCwd();
    if (this.cluster && this.cluster.vfs && typeof this.cluster.vfs.resolve === 'function') {
      return this.cluster.vfs.resolve(p, this.getCwd());
    }
    const base = p.startsWith('/') ? '' : this.getCwd();
    const parts = (base + '/' + p).split('/');
    const stack = [];
    for (const seg of parts) {
      if (!seg || seg === '.') continue;
      if (seg === '..') stack.pop();
      else stack.push(seg);
    }
    return '/' + stack.join('/');
  };

  ShellSession.prototype.getNamespace = function () {
    return this.env.ns || 'default';
  };

  ShellSession.prototype.setNamespace = function (ns) {
    this.env.ns = ns || 'default';
  };

  ShellSession.prototype._expandString = async function (text, heredocUnquoted) {
    let out = '';
    let i = 0;
    while (i < text.length) {
      if (text.startsWith('\x00ESC', i)) {
        out += text[i + 4];
        i += 5;
        continue;
      }
      const c = text[i];
      if (c === '$' && text[i + 1] === '(' && text[i + 2] === '(') {
        // Arithmetic $(( ... ))
        const end = text.indexOf('))', i + 3);
        if (end !== -1) {
          const expr = text.slice(i + 3, end);
          out += String(this._evalArith(expr));
          i = end + 2;
          continue;
        }
      }
      if (c === '$' && text[i + 1] === '(') {
        const sub = readCommandSub(text, i + 2);
        const res = await this.exec(sub.body);
        out += (res.stdout || '').replace(/\n+$/, '');
        i = sub.nextIdx;
        continue;
      }
      if (c === '$' && text[i + 1] === '{') {
        const end = text.indexOf('}', i + 2);
        if (end !== -1) {
          const expr = text.slice(i + 2, end);
          const sepIdx = expr.indexOf(':-');
          if (sepIdx !== -1) {
            const varName = expr.slice(0, sepIdx);
            const fallback = expr.slice(sepIdx + 2);
            const val = this._lookupVar(varName);
            out += val ? val : await this._expandString(fallback);
          } else {
            out += this._lookupVar(expr);
          }
          i = end + 1;
          continue;
        }
      }
      if (c === '$' && i + 1 < text.length && /[A-Za-z_?0-9@]/.test(text[i + 1])) {
        if (text[i + 1] === '?' || text[i + 1] === '@' || /[0-9]/.test(text[i + 1])) {
          out += this._lookupVar(text[i + 1]);
          i += 2;
          continue;
        }
        let j = i + 1;
        while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) j++;
        const varName = text.slice(i + 1, j);
        out += this._lookupVar(varName);
        i = j;
        continue;
      }
      if (c === '~' && i === 0 && (text.length === 1 || text[1] === '/') && !heredocUnquoted) {
        out += this.env.HOME || '/root';
        i++;
        continue;
      }
      out += c;
      i++;
    }
    return out;
  };

  ShellSession.prototype._lookupVar = function (name) {
    if (name === '?') return String(this.lastExitCode);
    if (name === '@') return this.positional.join(' ');
    if (/^\d+$/.test(name)) {
      const idx = parseInt(name, 10);
      if (idx === 0) return 'bash';
      return this.positional[idx - 1] || '';
    }
    return Object.prototype.hasOwnProperty.call(this.env, name) ? String(this.env[name]) : '';
  };

  ShellSession.prototype._evalArith = function (expr) {
    const replaced = expr.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (name) => {
      const v = this._lookupVar(name);
      return /^-?\d+$/.test(v) ? v : '0';
    });
    if (!/^[\d\s+\-*/%()]+$/.test(replaced)) return 0;
    try {
      return Math.trunc(Function('"use strict"; return (' + replaced + ');')());
    } catch (_) {
      return 0;
    }
  };

  ShellSession.prototype._expandWordToken = async function (tok) {
    // Returns array of strings (unquoted variable/sub expansions split on whitespace)
    let segments = [{ text: '', splittable: false }];
    let hasQuotes = false;

    for (const part of tok.parts) {
      if (part.kind === 'single') {
        hasQuotes = true;
        segments[segments.length - 1].text += part.text;
      } else if (part.kind === 'double') {
        hasQuotes = true;
        const expanded = await this._expandString(part.text);
        segments[segments.length - 1].text += expanded;
      } else {
        // Unquoted: check if braces or variables present
        const expanded = await this._expandString(part.text);
        // Word split if expanded differs from raw (or contains whitespace from var/$())
        if (expanded !== part.text && /\s/.test(expanded)) {
          const words = expanded.trim().split(/\s+/).filter(Boolean);
          if (words.length === 0) continue;
          segments[segments.length - 1].text += words[0];
          for (let w = 1; w < words.length; w++) {
            segments.push({ text: words[w], splittable: false });
          }
          if (/\s$/.test(expanded)) {
            segments.push({ text: '', splittable: false });
          }
        } else {
          segments[segments.length - 1].text += expanded;
        }
      }
    }

    const rawOut = segments.map((s) => s.text).filter((t, idx) => t !== '' || hasQuotes || idx === 0);
    if (!hasQuotes && rawOut.length === 1 && rawOut[0] === '' && tok.parts.every((p) => p.kind === 'unquoted')) {
      return [];
    }
    const finalOut = [];
    for (const item of rawOut) {
      if (!hasQuotes && /\{[^},]+,[^}]+\}/.test(item)) {
        for (const b of expandBrace(item)) finalOut.push(b);
      } else {
        finalOut.push(item);
      }
    }
    return finalOut;
  };

  ShellSession.prototype.exec = async function (cmdLine) {
    const raw = String(cmdLine || '');
    if (!raw.trim()) return { stdout: '', stderr: '', exitCode: 0 };

    const { script, heredocs } = preprocessHeredocs(raw);
    const trimmed = script.trim();

    // Handle `for VAR in ...; do ...; done`
    const forMatch = trimmed.match(/^for\s+([A-Za-z_][A-Za-z0-9_]*)\s+in\s+([\s\S]+?);\s*do\s+([\s\S]+?);\s*done$/);
    if (forMatch) {
      const [, varName, listExpr, body] = forMatch;
      const listTokens = tokenizeLine(listExpr).filter((t) => t.type === 'word');
      const items = [];
      for (const t of listTokens) {
        const exp = await this._expandWordToken(t);
        items.push(...exp);
      }
      let stdout = '';
      let stderr = '';
      let exitCode = 0;
      for (const item of items) {
        this.env[varName] = item;
        const r = await this.exec(body);
        if (r.stdout) stdout += r.stdout;
        if (r.stderr) stderr += r.stderr;
        exitCode = r.exitCode;
      }
      this.lastExitCode = exitCode;
      return { stdout, stderr, exitCode };
    }

    const tokens = tokenizeLine(script);
    if (!tokens.length) return { stdout: '', stderr: '', exitCode: 0 };

    // Split by ;, &&, ||
    const lists = [];
    let current = [];
    let nextOp = null;
    for (const t of tokens) {
      if (t.type === 'op' && (t.value === ';' || t.value === '&&' || t.value === '||')) {
        if (current.length) lists.push({ tokens: current, op: nextOp });
        current = [];
        nextOp = t.value;
      } else {
        current.push(t);
      }
    }
    if (current.length) lists.push({ tokens: current, op: nextOp });

    let totalOut = '';
    let totalErr = '';
    let exitCode = 0;

    for (const entry of lists) {
      if (entry.op === '&&' && exitCode !== 0) continue;
      if (entry.op === '||' && exitCode === 0) continue;
      const res = await this._execPipeline(entry.tokens, heredocs);
      if (res.stdout) totalOut += res.stdout;
      if (res.stderr) totalErr += res.stderr;
      exitCode = res.exitCode;
      this.lastExitCode = exitCode;
    }

    return { stdout: totalOut, stderr: totalErr, exitCode };
  };

  ShellSession.prototype._execPipeline = async function (tokens, heredocs) {
    const stages = [];
    let cur = [];
    for (const t of tokens) {
      if (t.type === 'op' && t.value === '|') {
        if (cur.length) stages.push(cur);
        cur = [];
      } else {
        cur.push(t);
      }
    }
    if (cur.length) stages.push(cur);

    let pipeStdin = '';
    let combinedErr = '';
    let lastCode = 0;

    for (let s = 0; s < stages.length; s++) {
      const stageTokens = stages[s];
      const res = await this._execSimple(stageTokens, pipeStdin, heredocs);
      pipeStdin = res.stdout || '';
      if (res.stderr) combinedErr += res.stderr;
      lastCode = res.exitCode;
    }
    return { stdout: pipeStdin, stderr: combinedErr, exitCode: lastCode };
  };

  ShellSession.prototype._execSimple = async function (tokens, stdinData, heredocs) {
    const redirs = [];
    const wordTokens = [];

    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type === 'redir') {
        if (t.value === '2>&1') {
          redirs.push({ op: '2>&1' });
        } else if (i + 1 < tokens.length && tokens[i + 1].type === 'word') {
          const targetWords = await this._expandWordToken(tokens[++i]);
          redirs.push({ op: t.value, target: targetWords[0] || '' });
        }
      } else if (t.type === 'word') {
        wordTokens.push(t);
      }
    }

    // Check stdin redirs (< or <<)
    let effectiveStdin = stdinData || '';
    for (const r of redirs) {
      if (r.op === '<<') {
        const m = r.target.match(/^__HD_(\d+)__$/);
        if (m) {
          const hd = heredocs[parseInt(m[1], 10)];
          if (hd) {
            effectiveStdin = hd.quoted ? hd.body : await this._expandString(hd.body, true);
          }
        }
      } else if (r.op === '<') {
        const p = this.resolvePath(r.target);
        if (!this.cluster.vfs.exists(p)) {
          return { stdout: '', stderr: `bash: ${r.target}: No such file or directory\n`, exitCode: 1 };
        }
        effectiveStdin = this.cluster.vfs.readFile(p) || '';
      }
    }

    // Handle leading env assignments: VAR=val
    const tempEnv = {};
    let idx = 0;
    while (idx < wordTokens.length) {
      const wt = wordTokens[idx];
      if (wt.parts.length >= 1 && wt.parts[0].kind === 'unquoted' && /^[A-Za-z_][A-Za-z0-9_]*=/.test(wt.raw)) {
        const eq = wt.raw.indexOf('=');
        const k = wt.raw.slice(0, eq);
        const expanded = await this._expandWordToken(wt);
        const val = expanded.length ? expanded.join(' ').slice(eq + 1) : '';
        tempEnv[k] = val;
        idx++;
      } else {
        break;
      }
    }

    if (idx >= wordTokens.length) {
      Object.assign(this.env, tempEnv);
      return { stdout: '', stderr: '', exitCode: 0 };
    }

    // Expand command name & check alias
    const firstWords = await this._expandWordToken(wordTokens[idx]);
    if (!firstWords.length) return { stdout: '', stderr: '', exitCode: 0 };
    let cmd = firstWords[0];
    const extraPrefix = firstWords.slice(1);
    if (this.aliases[cmd] && !wordTokens[idx].raw.startsWith('\\')) {
      const aliasParts = this.aliases[cmd].trim().split(/\s+/);
      cmd = aliasParts[0];
      extraPrefix.unshift(...aliasParts.slice(1));
    }

    const args = [...extraPrefix];
    for (let i = idx + 1; i < wordTokens.length; i++) {
      const exp = await this._expandWordToken(wordTokens[i]);
      args.push(...exp);
    }

    // Save/apply tempEnv
    const savedEnv = {};
    for (const k of Object.keys(tempEnv)) {
      savedEnv[k] = Object.prototype.hasOwnProperty.call(this.env, k) ? this.env[k] : undefined;
      this.env[k] = tempEnv[k];
    }

    let res;
    try {
      res = await this._dispatch(cmd, args, effectiveStdin);
    } finally {
      for (const k of Object.keys(tempEnv)) {
        if (savedEnv[k] === undefined) delete this.env[k];
        else this.env[k] = savedEnv[k];
      }
    }

    let stdout = res.stdout || '';
    let stderr = res.stderr || '';
    const exitCode = res.exitCode || 0;

    // Apply output redirections
    for (const r of redirs) {
      if (r.op === '2>&1') {
        stdout += stderr;
        stderr = '';
      } else if (r.op === '2>' || r.op === '2>>') {
        if (r.target !== '/dev/null' && r.target) {
          const p = this.resolvePath(r.target);
          const prev = r.op === '2>>' && this.cluster.vfs.exists(p) ? this.cluster.vfs.readFile(p) || '' : '';
          this._writeVfs(p, prev + stderr);
        }
        stderr = '';
      } else if (r.op === '>' || r.op === '>>') {
        if (r.target !== '/dev/null' && r.target) {
          const p = this.resolvePath(r.target);
          const prev = r.op === '>>' && this.cluster.vfs.exists(p) ? this.cluster.vfs.readFile(p) || '' : '';
          this._writeVfs(p, prev + stdout);
        }
        stdout = '';
      }
    }

    return { stdout, stderr, exitCode };
  };

  ShellSession.prototype._writeVfs = function (absPath, content) {
    const parent = absPath.slice(0, absPath.lastIndexOf('/')) || '/';
    if (parent && parent !== '/' && !this.cluster.vfs.exists(parent)) {
      this.cluster.vfs.mkdir(parent);
    }
    this.cluster.vfs.writeFile(absPath, content);
    if (typeof this.cluster.emitChange === 'function') {
      this.cluster.emitChange();
    }
  };

  ShellSession.prototype._dispatch = async function (cmd, args, stdin) {
    if (cmd === 'sudo') {
      if (!args.length) return { stdout: '', stderr: 'usage: sudo command\n', exitCode: 1 };
      return this._dispatch(args[0], args.slice(1), stdin);
    }
    switch (cmd) {
      case 'kubectl':
      case 'k':
        return this._kubectl(args, stdin);
      case 'helm':
        return this._helm(args, stdin);
      case 'docker':
      case 'podman':
        return this._docker(cmd, args, stdin);
      case 'minikube':
        return this._minikube(args, stdin);
      case 'cat':
        return this._cmdCat(args, stdin);
      case 'ls':
        return this._cmdLs(args);
      case 'mkdir':
        return this._cmdMkdir(args);
      case 'cd':
        return this._cmdCd(args);
      case 'pwd':
        return { stdout: this.getCwd() + '\n', stderr: '', exitCode: 0 };
      case 'echo':
        return this._cmdEcho(args);
      case 'printf':
        return this._cmdPrintf(args);
      case 'grep':
      case 'egrep':
        return this._cmdGrep(cmd === 'egrep' ? ['-E', ...args] : args, stdin);
      case 'sed':
        return this._cmdSed(args, stdin);
      case 'awk':
        return this._cmdAwk(args, stdin);
      case 'head':
        return this._cmdHead(args, stdin);
      case 'tail':
        return this._cmdTail(args, stdin);
      case 'wc':
        return this._cmdWc(args, stdin);
      case 'sort':
        return this._cmdSort(args, stdin);
      case 'uniq':
        return this._cmdUniq(args, stdin);
      case 'cut':
        return this._cmdCut(args, stdin);
      case 'tr':
        return this._cmdTr(args, stdin);
      case 'base64':
        return this._cmdBase64(args, stdin);
      case 'rm':
        return this._cmdRm(args);
      case 'cp':
        return this._cmdCp(args);
      case 'mv':
        return this._cmdMv(args);
      case 'touch':
        return this._cmdTouch(args);
      case 'find':
        return this._cmdFind(args);
      case 'tar':
        return this._cmdTar(args);
      case 'export':
        return this._cmdExport(args);
      case 'env':
        return {
          stdout: Object.entries(this.env)
            .map(([k, v]) => `${k}=${v}`)
            .join('\n') + '\n',
          stderr: '',
          exitCode: 0
        };
      case 'alias':
        return this._cmdAlias(args);
      case 'unalias':
        for (const a of args) delete this.aliases[a];
        return { stdout: '', stderr: '', exitCode: 0 };
      case 'type':
      case 'which':
        return this._cmdType(args);
      case 'set':
        if (args[0] === '--') {
          this.positional = args.slice(1);
        }
        return { stdout: '', stderr: '', exitCode: 0 };
      case 'true':
        return { stdout: '', stderr: '', exitCode: 0 };
      case 'false':
        return { stdout: '', stderr: '', exitCode: 1 };
      case '[':
      case 'test':
        return this._cmdTest(cmd, args);
      case 'sleep': {
        const secs = Math.min(0.15, Math.max(0, parseFloat(args[0]) || 0));
        if (secs > 0) await new Promise((r) => setTimeout(r, secs * 1000));
        if (typeof this.cluster.reconcile === 'function') this.cluster.reconcile();
        return { stdout: '', stderr: '', exitCode: 0 };
      }
      case 'curl':
        return this._cmdCurl(args);
      case 'wget':
        return this._cmdWget(args);
      case 'nslookup':
        return this._cmdNslookup(args);
      case 'nc':
        return this._cmdNc(args);
      case 'vi':
      case 'vim':
      case 'nano':
        return this._cmdEditor(cmd, args);
      case 'less':
      case 'more':
        return this._cmdCat(args, stdin);
      case 'clear':
        if (this.callbacks && typeof this.callbacks.onClear === 'function') {
          this.callbacks.onClear();
        }
        return { stdout: '', stderr: '', exitCode: 0 };
      case 'help':
        return {
          stdout:
            'CKAD Interactive Sandbox Shell\n' +
            'Pre-seeded: alias k=kubectl, $do="--dry-run=client -o yaml", $now="--force --grace-period 0", $repo="localhost:5000", $ns="default"\n' +
            'Commands: kubectl (k), helm, docker, podman, minikube, vim/nano, cat, ls, mkdir, cd, pwd, grep, sed, awk, head, tail, wc, sort, uniq, cut, tr, base64, rm, cp, mv, touch, find, curl, wget, nslookup, export, env, alias, clear, help\n',
          stderr: '',
          exitCode: 0
        };
      default:
        return { stdout: '', stderr: `bash: ${cmd}: command not found\n`, exitCode: 127 };
    }
  };

  // ==================== KUBECTL ====================

  ShellSession.prototype._parseKubectlArgs = function (rawArgs) {
    const opts = {
      ns: null,
      allNamespaces: false,
      output: null,
      selector: null,
      fieldSelector: null,
      files: [],
      kustomize: null,
      dryRun: null,
      showLabels: false,
      noHeaders: false,
      sortBy: null,
      showEvents: true,
      watch: false,
      force: false,
      gracePeriod: null,
      overwrite: false,
      patchType: 'strategic',
      patch: null,
      container: null,
      previous: false,
      tail: null,
      since: null,
      rm: false,
      restart: null,
      image: null,
      port: null,
      replicas: null,
      labels: null,
      env: [],
      command: false,
      asUser: null,
      recursive: false,
      revision: null,
      toRevision: null,
      timeout: null,
      waitFor: null,
      extra: {},
      fromLiteral: [],
      fromFile: [],
      fromEnvFile: [],
      positional: [],
      dashDash: null
    };

    const ddIdx = rawArgs.indexOf('--');
    const mainArgs = ddIdx === -1 ? rawArgs : rawArgs.slice(0, ddIdx);
    if (ddIdx !== -1) opts.dashDash = rawArgs.slice(ddIdx + 1);

    const valueFlags = new Set([
      '-n', '--namespace', '-o', '--output', '-l', '--selector', '--field-selector',
      '-f', '--filename', '-k', '--kustomize', '--dry-run', '--sort-by', '--show-events',
      '--grace-period', '--type', '-p', '--patch', '-c', '--container', '--tail', '--since',
      '--restart', '--image', '--port', '--replicas', '--labels', '--env', '--as',
      '--revision', '--to-revision', '--timeout', '--for', '--from', '--schedule',
      '--tcp', '--node-port', '--target-port', '--name', '--protocol', '--verb',
      '--resource', '--resource-name', '--role', '--clusterrole', '--serviceaccount',
      '--user', '--group', '--hard', '--class', '--rule', '--annotation',
      '--from-literal', '--from-file', '--from-env-file', '--docker-server',
      '--docker-username', '--docker-password', '--docker-email', '--cert', '--key',
      '--duration', '--requests', '--limits', '--min', '--max', '--cpu-percent',
      '--min-available', '--max-unavailable', '--target', '--serviceaccount-name',
      '--overrides'
    ]);

    for (let i = 0; i < mainArgs.length; i++) {
      const a = mainArgs[i];
      if (a === '-A' || a === '--all-namespaces') { opts.allNamespaces = true; continue; }
      if (a === '--show-labels') { opts.showLabels = true; continue; }
      if (a === '--no-headers') { opts.noHeaders = true; continue; }
      if (a === '-w' || a === '--watch') { opts.watch = true; continue; }
      if (a === '--force') { opts.force = true; continue; }
      if (a === '--overwrite') { opts.overwrite = true; continue; }
      if (a === '--previous') { opts.previous = true; continue; }
      if (a === '--rm') { opts.rm = true; continue; }
      if (a === '--command') { opts.command = true; continue; }
      if (a === '--recursive') { opts.recursive = true; continue; }
      if (a === '--current') { opts.extra.current = true; continue; }
      if (a === '--minify') { opts.extra.minify = true; continue; }
      if (a === '--server-side') { continue; }
      if (a === '--all') { opts.extra.all = true; continue; }
      if (a === '--ignore-not-found') { opts.extra.ignoreNotFound = true; continue; }
      if (a === '-it' || a === '-ti' || a === '-i' || a === '-t') { continue; }

      // Combined short flags like -nns, -n=ns, -p='[...]' or -ojson
      if (/^-[noflcp]/.test(a) && a.length > 2 && !a.startsWith('--')) {
        const flag = a.slice(0, 2);
        const val = a[2] === '=' ? a.slice(3) : a.slice(2);
        this._applyKubectlFlag(opts, flag, val);
        continue;
      }

      if (a.startsWith('--') && a.includes('=')) {
        const eq = a.indexOf('=');
        const flag = a.slice(0, eq);
        const val = a.slice(eq + 1);
        this._applyKubectlFlag(opts, flag, val);
        continue;
      }

      if (valueFlags.has(a) && i + 1 < mainArgs.length) {
        this._applyKubectlFlag(opts, a, mainArgs[++i]);
        continue;
      }

      if (a === '--dry-run') { opts.dryRun = 'client'; continue; }
      if (a === '--show-events') { opts.showEvents = true; continue; }
      if (a === '-p' && i + 1 < mainArgs.length) {
        // Note: -p could be --previous (in logs) or --patch (in patch)
        opts.extra._pVal = mainArgs[++i];
        opts.patch = opts.extra._pVal;
        continue;
      }
      if (a === '-p') { opts.previous = true; continue; }

      opts.positional.push(a);
    }

    if (opts.positional[0] === 'logs' && opts.extra._pVal && !opts.patch) {
      // Handle `k logs pod -p` where -p was followed by another arg
      opts.previous = true;
      opts.positional.push(opts.extra._pVal);
    }

    return opts;
  };

  ShellSession.prototype._applyKubectlFlag = function (opts, flag, val) {
    switch (flag) {
      case '-n':
      case '--namespace': opts.ns = val; break;
      case '-o':
      case '--output': opts.output = val; break;
      case '-l':
      case '--selector': opts.selector = val; break;
      case '--field-selector': opts.fieldSelector = val; break;
      case '-f':
      case '--filename': opts.files.push(val); break;
      case '-k':
      case '--kustomize': opts.kustomize = val; break;
      case '--dry-run': opts.dryRun = val || 'client'; break;
      case '--sort-by': opts.sortBy = val; break;
      case '--show-events': opts.showEvents = val !== 'false'; break;
      case '--grace-period': opts.gracePeriod = parseInt(val, 10); break;
      case '--type': opts.patchType = val; opts.extra.type = val; break;
      case '-p':
      case '--patch': opts.patch = val; break;
      case '-c':
      case '--container': opts.container = val; break;
      case '--tail': opts.tail = parseInt(val, 10); break;
      case '--since': opts.since = val; break;
      case '--restart': opts.restart = val; break;
      case '--image': opts.image = val; break;
      case '--port': opts.port = val; break;
      case '--replicas': opts.replicas = parseInt(val, 10); break;
      case '--labels': opts.labels = val; break;
      case '--env': opts.env.push(val); break;
      case '--as': opts.asUser = val; break;
      case '--revision': opts.revision = parseInt(val, 10); break;
      case '--to-revision': opts.toRevision = parseInt(val, 10); break;
      case '--timeout': opts.timeout = val; break;
      case '--for': opts.waitFor = val; break;
      case '--from-literal': opts.fromLiteral.push(val); break;
      case '--from-file': opts.fromFile.push(val); break;
      case '--from-env-file': opts.fromEnvFile.push(val); break;
      default: {
        const key = flag.replace(/^--?/, '');
        if (opts.extra[key] === undefined) opts.extra[key] = val;
        else if (Array.isArray(opts.extra[key])) opts.extra[key].push(val);
        else opts.extra[key] = [opts.extra[key], val];
      }
    }
  };

  ShellSession.prototype._resolveTarget = function (posArgs) {
    if (!posArgs.length) return { kind: null, name: null, rest: [] };
    const first = posArgs[0];
    if (first.includes('/')) {
      const idx = first.indexOf('/');
      return { kind: first.slice(0, idx), name: first.slice(idx + 1), rest: posArgs.slice(1) };
    }
    return { kind: first, name: posArgs[1] || null, rest: posArgs.slice(2) };
  };

  ShellSession.prototype._normKind = function (k) {
    if (this.cluster && typeof this.cluster.normalizeKind === 'function') {
      return this.cluster.normalizeKind(k);
    }
    if (CKAD.k8s && typeof CKAD.k8s.normalizeKind === 'function') {
      return CKAD.k8s.normalizeKind(k);
    }
    return k;
  };

  ShellSession.prototype._apiVersionForKind = function (kind) {
    const table = (CKAD.k8s && CKAD.k8s.API_RESOURCES) || (this.cluster && this.cluster.API_RESOURCES) || [];
    const entry = table.find((r) => r.kind === kind);
    return entry ? entry.apiVersion : 'v1';
  };

  ShellSession.prototype._isNamespacedKind = function (kind) {
    const table = (CKAD.k8s && CKAD.k8s.API_RESOURCES) || (this.cluster && this.cluster.API_RESOURCES) || [];
    const entry = table.find((r) => r.kind === kind);
    return entry ? entry.namespaced !== false : !['Node', 'Namespace', 'PersistentVolume', 'ClusterRole', 'ClusterRoleBinding', 'IngressClass', 'StorageClass', 'CustomResourceDefinition'].includes(kind);
  };

  ShellSession.prototype._formatK8sObj = function (obj, output, noHeaders) {
    const yaml = getYaml();
    if (!output) return '';
    if (output === 'yaml') return yaml.dump(obj);
    if (output === 'json') return JSON.stringify(obj, null, 2) + '\n';
    if (output === 'name') {
      const kindLower = (obj.kind || 'resource').toLowerCase();
      return `${kindLower}/${obj.metadata.name}\n`;
    }
    if (output.startsWith('jsonpath=')) {
      return evalJsonPath(obj, output.slice('jsonpath='.length));
    }
    if (output.startsWith('custom-columns=')) {
      const cols = output.slice('custom-columns='.length).split(',').map((c) => {
        const idx = c.indexOf(':');
        return { header: c.slice(0, idx), path: c.slice(idx + 1) };
      });
      const items = obj.kind === 'List' && Array.isArray(obj.items) ? obj.items : [obj];
      const rows = items.map((item) =>
        cols.map((c) => {
          const v = getByPath(item, c.path);
          return v === undefined || v === null ? '<none>' : String(v);
        })
      );
      return formatTable(cols.map((c) => c.header), rows, noHeaders) + '\n';
    }
    return '';
  };

  ShellSession.prototype._kubectl = async function (rawArgs, stdin) {
    const opts = this._parseKubectlArgs(rawArgs);
    const sub = opts.positional[0];
    const subArgs = opts.positional.slice(1);
    const ns = opts.ns || this.getNamespace();

    if (!sub) {
      return { stdout: 'kubectl controls the Kubernetes cluster manager.\nSubcommands: get, describe, create, apply, replace, delete, edit, patch, scale, set, label, annotate, expose, rollout, autoscale, logs, exec, debug, top, wait, events, api-resources, api-versions, explain, auth, kustomize, config, port-forward, cp\n', stderr: '', exitCode: 0 };
    }

    switch (sub) {
      case 'run': return this._kRun(subArgs, opts, ns);
      case 'create': return this._kCreate(subArgs, opts, ns);
      case 'apply': return this._kApply(opts, ns, stdin);
      case 'replace': return this._kReplace(opts, ns, stdin);
      case 'delete': return this._kDelete(subArgs, opts, ns, stdin);
      case 'edit': return this._kEdit(subArgs, opts, ns);
      case 'patch': return this._kPatch(subArgs, opts, ns);
      case 'scale': return this._kScale(subArgs, opts, ns);
      case 'set': return this._kSet(subArgs, opts, ns);
      case 'label': return this._kLabelAnnotate('labels', subArgs, opts, ns);
      case 'annotate': return this._kLabelAnnotate('annotations', subArgs, opts, ns);
      case 'expose': return this._kExpose(subArgs, opts, ns);
      case 'rollout': return this._kRollout(subArgs, opts, ns);
      case 'autoscale': return this._kAutoscale(subArgs, opts, ns);
      case 'get': return this._kGet(subArgs, opts, ns);
      case 'describe': return this._kDescribe(subArgs, opts, ns);
      case 'events': return this._kEvents(opts, ns);
      case 'logs': return this._kLogs(subArgs, opts, ns);
      case 'exec': return this._kExec(subArgs, opts, ns);
      case 'debug': return this._kDebug(subArgs, opts, ns);
      case 'top': return this._kTop(subArgs, opts, ns);
      case 'wait': return this._kWait(subArgs, opts, ns);
      case 'api-resources': return this._kApiResources(opts);
      case 'api-versions': return this._kApiVersions();
      case 'explain': return this._kExplain(subArgs, opts);
      case 'auth': return this._kAuth(subArgs, opts, ns);
      case 'kustomize': return this._kKustomize(subArgs[0] || '.');
      case 'config': return this._kConfig(subArgs, opts);
      case 'port-forward': return this._kPortForward(subArgs, opts, ns);
      case 'cp': return this._kCp(subArgs, opts, ns);
      default:
        return { stdout: '', stderr: `error: unknown command "${sub}" for "kubectl"\n`, exitCode: 1 };
    }
  };

  ShellSession.prototype._kDryOrApply = function (obj, opts, ns, msgNoun) {
    if (opts.dryRun === 'client') {
      const outFmt = opts.output || 'yaml';
      return { stdout: this._formatK8sObj(obj, outFmt, opts.noHeaders), stderr: '', exitCode: 0 };
    }
    try {
      const res = this.cluster.apply(obj, ns);
      this.cluster.reconcile();
      if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
      if (opts.output) {
        return { stdout: this._formatK8sObj(res.obj || obj, opts.output, opts.noHeaders), stderr: '', exitCode: 0 };
      }
      const verb = res.action === 'configured' ? 'configured' : 'created';
      return { stdout: `${msgNoun || (obj.kind.toLowerCase() + '/' + obj.metadata.name)} ${verb}\n`, stderr: '', exitCode: 0 };
    } catch (e) {
      return { stdout: '', stderr: `Error from server: ${e.message}\n`, exitCode: 1 };
    }
  };

  ShellSession.prototype._kRun = async function (subArgs, opts, ns) {
    const name = subArgs[0];
    if (!name) return { stdout: '', stderr: 'error: NAME is required for run\n', exitCode: 1 };
    const image = opts.image || 'nginx:latest';
    const labelStr = opts.labels || opts.selector;
    const labels = labelStr ? parseKeyValuePairs(parseCsvList(labelStr)) : { run: name };
    const container = { image, name };
    if (opts.port) container.ports = [{ containerPort: parseInt(opts.port, 10) || 80 }];
    if (opts.env.length) {
      container.env = opts.env.map((e) => {
        const idx = e.indexOf('=');
        return { name: e.slice(0, idx), value: e.slice(idx + 1) };
      });
    }
    if (opts.extra.requests || opts.extra.limits) {
      container.resources = {};
      if (opts.extra.requests) container.resources.requests = parseResourceSpec(opts.extra.requests);
      if (opts.extra.limits) container.resources.limits = parseResourceSpec(opts.extra.limits);
    }
    const trailingArgs = opts.dashDash || (subArgs.length > 1 ? subArgs.slice(1) : null);
    if (trailingArgs && trailingArgs.length) {
      if (opts.command) container.command = trailingArgs;
      else container.args = trailingArgs;
    }

    const pod = {
      apiVersion: 'v1',
      kind: 'Pod',
      metadata: { name, namespace: ns, labels },
      spec: {
        containers: [container],
        restartPolicy: opts.restart || 'Always'
      }
    };
    if (opts.extra.serviceaccount || opts.extra['serviceaccount-name']) {
      pod.spec.serviceAccountName = opts.extra.serviceaccount || opts.extra['serviceaccount-name'];
    }
    if (opts.extra.overrides) {
      try {
        const ov = JSON.parse(opts.extra.overrides);
        Object.assign(pod, ov);
      } catch (_) {}
    }

    if (opts.dryRun === 'client') {
      return { stdout: this._formatK8sObj(pod, opts.output || 'yaml', opts.noHeaders), stderr: '', exitCode: 0 };
    }

    // Ephemeral test pod: `k run t --rm -it --restart=Never --image=busybox -- <cmd>`
    if (opts.rm && trailingArgs && trailingArgs.length) {
      this.cluster.apply(pod, ns);
      this.cluster.reconcile();
      const execRes = await this._execInPod(pod, container.name, trailingArgs, ns);
      this.cluster.delete('Pod', name, ns);
      this.cluster.reconcile();
      if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
      return {
        stdout: (execRes.stdout || '') + (execRes.exitCode === 0 ? `pod "${name}" deleted\n` : `pod "${name}" deleted\n`),
        stderr: execRes.stderr || '',
        exitCode: execRes.exitCode
      };
    }

    return this._kDryOrApply(pod, opts, ns, `pod/${name}`);
  };

  ShellSession.prototype._kCreate = function (subArgs, opts, ns) {
    const kindArg = subArgs[0];
    const name = subArgs[1];
    if (!kindArg) return { stdout: '', stderr: 'error: resource type is required\n', exitCode: 1 };
    const kindLow = kindArg.toLowerCase();

    if (kindLow === 'ns' || kindLow === 'namespace') {
      if (!name) return { stdout: '', stderr: 'error: exactly one NAME is required\n', exitCode: 1 };
      const obj = { apiVersion: 'v1', kind: 'Namespace', metadata: { name, labels: { 'kubernetes.io/metadata.name': name } } };
      return this._kDryOrApply(obj, opts, undefined, `namespace/${name}`);
    }

    if (kindLow === 'deploy' || kindLow === 'deployment') {
      if (!name) return { stdout: '', stderr: 'error: NAME is required\n', exitCode: 1 };
      const image = opts.image || 'nginx:latest';
      const replicas = opts.replicas != null ? opts.replicas : 1;
      const container = { name: image.split('/').pop().split(':')[0] || 'app', image };
      if (opts.port) container.ports = [{ containerPort: parseInt(opts.port, 10) || 80 }];
      if (opts.dashDash && opts.dashDash.length) container.command = opts.dashDash;
      const obj = {
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: { name, namespace: ns, labels: { app: name } },
        spec: {
          replicas,
          selector: { matchLabels: { app: name } },
          template: {
            metadata: { labels: { app: name } },
            spec: { containers: [container] }
          }
        }
      };
      return this._kDryOrApply(obj, opts, ns, `deployment.apps/${name}`);
    }

    if (kindLow === 'svc' || kindLow === 'service') {
      const subType = (subArgs[1] || '').toLowerCase();
      const svcName = subArgs[2];
      if (!svcName) return { stdout: '', stderr: 'error: service name is required\n', exitCode: 1 };
      const tcpRaw = opts.extra.tcp || '80:80';
      const tcpParts = String(Array.isArray(tcpRaw) ? tcpRaw[0] : tcpRaw).split(':');
      const port = parseInt(tcpParts[0], 10) || 80;
      const targetPort = parseInt(tcpParts[1] || tcpParts[0], 10) || port;
      const portObj = { name: `${port}-${targetPort}`, port, protocol: 'TCP', targetPort };
      if (opts.extra['node-port']) portObj.nodePort = parseInt(opts.extra['node-port'], 10);
      const svcType = subType === 'nodeport' ? 'NodePort' : subType === 'loadbalancer' ? 'LoadBalancer' : 'ClusterIP';
      const obj = {
        apiVersion: 'v1',
        kind: 'Service',
        metadata: { name: svcName, namespace: ns, labels: { app: svcName } },
        spec: {
          type: svcType,
          selector: { app: svcName },
          ports: [portObj]
        }
      };
      return this._kDryOrApply(obj, opts, ns, `service/${svcName}`);
    }

    if (kindLow === 'job') {
      if (!name) return { stdout: '', stderr: 'error: NAME is required\n', exitCode: 1 };
      let template;
      if (opts.extra.from) {
        const fromParts = String(opts.extra.from).split('/');
        const cjName = fromParts.length > 1 ? fromParts[1] : fromParts[0];
        const cj = this.cluster.get('CronJob', cjName, ns);
        if (!cj) return { stdout: '', stderr: `error: cronjobs.batch "${cjName}" not found\n`, exitCode: 1 };
        template = deepClone(cj.spec.jobTemplate.spec.template);
      } else {
        const container = { name, image: opts.image || 'busybox:1.36' };
        if (opts.dashDash && opts.dashDash.length) container.command = opts.dashDash;
        template = { spec: { containers: [container], restartPolicy: 'Never' } };
      }
      const obj = {
        apiVersion: 'batch/v1',
        kind: 'Job',
        metadata: { name, namespace: ns },
        spec: { template }
      };
      return this._kDryOrApply(obj, opts, ns, `job.batch/${name}`);
    }

    if (kindLow === 'cj' || kindLow === 'cronjob') {
      if (!name) return { stdout: '', stderr: 'error: NAME is required\n', exitCode: 1 };
      const container = { name, image: opts.image || 'busybox:1.36' };
      if (opts.dashDash && opts.dashDash.length) container.command = opts.dashDash;
      const obj = {
        apiVersion: 'batch/v1',
        kind: 'CronJob',
        metadata: { name, namespace: ns },
        spec: {
          schedule: opts.extra.schedule || '* * * * *',
          jobTemplate: {
            spec: {
              template: {
                spec: { containers: [container], restartPolicy: 'OnFailure' }
              }
            }
          }
        }
      };
      return this._kDryOrApply(obj, opts, ns, `cronjob.batch/${name}`);
    }

    if (kindLow === 'cm' || kindLow === 'configmap') {
      if (!name) return { stdout: '', stderr: 'error: NAME is required\n', exitCode: 1 };
      const dataRes = this._collectFromSources(opts);
      if (dataRes.err) return { stdout: '', stderr: dataRes.err, exitCode: 1 };
      const obj = { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name, namespace: ns }, data: dataRes.data };
      return this._kDryOrApply(obj, opts, ns, `configmap/${name}`);
    }

    if (kindLow === 'secret') {
      const secType = (subArgs[1] || '').toLowerCase();
      const secName = subArgs[2];
      if (!secName) return { stdout: '', stderr: 'error: secret name is required\n', exitCode: 1 };
      if (secType === 'generic') {
        const dataRes = this._collectFromSources(opts);
        if (dataRes.err) return { stdout: '', stderr: dataRes.err, exitCode: 1 };
        const data = {};
        for (const [k, v] of Object.entries(dataRes.data)) data[k] = encodeBase64(v);
        const obj = { apiVersion: 'v1', kind: 'Secret', metadata: { name: secName, namespace: ns }, type: 'Opaque', data };
        return this._kDryOrApply(obj, opts, ns, `secret/${secName}`);
      }
      if (secType === 'docker-registry') {
        const auth = {
          auths: {
            [opts.extra['docker-server'] || 'https://index.docker.io/v1/']: {
              username: opts.extra['docker-username'] || '',
              password: opts.extra['docker-password'] || '',
              email: opts.extra['docker-email'] || '',
              auth: encodeBase64(`${opts.extra['docker-username'] || ''}:${opts.extra['docker-password'] || ''}`)
            }
          }
        };
        const obj = {
          apiVersion: 'v1',
          kind: 'Secret',
          metadata: { name: secName, namespace: ns },
          type: 'kubernetes.io/dockerconfigjson',
          data: { '.dockerconfigjson': encodeBase64(JSON.stringify(auth)) }
        };
        return this._kDryOrApply(obj, opts, ns, `secret/${secName}`);
      }
      if (secType === 'tls') {
        const certPath = opts.extra.cert ? this.resolvePath(opts.extra.cert) : null;
        const keyPath = opts.extra.key ? this.resolvePath(opts.extra.key) : null;
        const certData = certPath && this.cluster.vfs.exists(certPath) ? this.cluster.vfs.readFile(certPath) : '---CERT---';
        const keyData = keyPath && this.cluster.vfs.exists(keyPath) ? this.cluster.vfs.readFile(keyPath) : '---KEY---';
        const obj = {
          apiVersion: 'v1',
          kind: 'Secret',
          metadata: { name: secName, namespace: ns },
          type: 'kubernetes.io/tls',
          data: { 'tls.crt': encodeBase64(certData), 'tls.key': encodeBase64(keyData) }
        };
        return this._kDryOrApply(obj, opts, ns, `secret/${secName}`);
      }
      return { stdout: '', stderr: `error: unknown secret type "${secType}"\n`, exitCode: 1 };
    }

    if (kindLow === 'sa' || kindLow === 'serviceaccount') {
      if (!name) return { stdout: '', stderr: 'error: NAME is required\n', exitCode: 1 };
      const obj = { apiVersion: 'v1', kind: 'ServiceAccount', metadata: { name, namespace: ns } };
      return this._kDryOrApply(obj, opts, ns, `serviceaccount/${name}`);
    }

    if (kindLow === 'token') {
      if (!name) return { stdout: '', stderr: 'error: serviceaccount NAME is required\n', exitCode: 1 };
      const sa = this.cluster.get('ServiceAccount', name, ns);
      if (!sa) return { stdout: '', stderr: `error: serviceaccounts "${name}" not found\n`, exitCode: 1 };
      const header = encodeBase64(JSON.stringify({ alg: 'RS256', kid: 'ckad-sim' })).replace(/=+$/, '');
      const payload = encodeBase64(JSON.stringify({
        iss: 'kubernetes/serviceaccount',
        sub: `system:serviceaccount:${ns}:${name}`,
        'kubernetes.io/serviceaccount/namespace': ns,
        'kubernetes.io/serviceaccount/service-account.name': name,
        exp: Math.floor(Date.now() / 1000) + 3600
      })).replace(/=+$/, '');
      return { stdout: `${header}.${payload}.ckad-simulated-signature\n`, stderr: '', exitCode: 0 };
    }

    if (kindLow === 'role' || kindLow === 'clusterrole') {
      if (!name) return { stdout: '', stderr: 'error: NAME is required\n', exitCode: 1 };
      const isCluster = kindLow === 'clusterrole';
      const verbs = parseCsvList(opts.extra.verb || 'get,list');
      const rawRes = parseCsvList(opts.extra.resource || 'pods');
      const groupSet = new Set();
      const resources = rawRes.map((r) => {
        const dot = r.indexOf('.');
        if (dot !== -1) {
          groupSet.add(r.slice(dot + 1));
          return r.slice(0, dot);
        }
        groupSet.add('');
        return r;
      });
      const rule = { apiGroups: Array.from(groupSet), verbs, resources };
      if (opts.extra['resource-name']) rule.resourceNames = parseCsvList(opts.extra['resource-name']);
      const obj = {
        apiVersion: 'rbac.authorization.k8s.io/v1',
        kind: isCluster ? 'ClusterRole' : 'Role',
        metadata: isCluster ? { name } : { name, namespace: ns },
        rules: [rule]
      };
      return this._kDryOrApply(obj, opts, isCluster ? undefined : ns, `${kindLow}.rbac.authorization.k8s.io/${name}`);
    }

    if (kindLow === 'rolebinding' || kindLow === 'clusterrolebinding') {
      if (!name) return { stdout: '', stderr: 'error: NAME is required\n', exitCode: 1 };
      const isCluster = kindLow === 'clusterrolebinding';
      const roleRef = opts.extra.clusterrole
        ? { apiGroup: 'rbac.authorization.k8s.io', kind: 'ClusterRole', name: opts.extra.clusterrole }
        : { apiGroup: 'rbac.authorization.k8s.io', kind: 'Role', name: opts.extra.role || '' };
      const subjects = [];
      const saList = Array.isArray(opts.extra.serviceaccount) ? opts.extra.serviceaccount : opts.extra.serviceaccount ? [opts.extra.serviceaccount] : [];
      for (const sa of saList) {
        const parts = sa.split(':');
        subjects.push({ kind: 'ServiceAccount', name: parts.length > 1 ? parts[1] : parts[0], namespace: parts.length > 1 ? parts[0] : ns });
      }
      if (opts.extra.user) subjects.push({ kind: 'User', name: opts.extra.user, apiGroup: 'rbac.authorization.k8s.io' });
      const obj = {
        apiVersion: 'rbac.authorization.k8s.io/v1',
        kind: isCluster ? 'ClusterRoleBinding' : 'RoleBinding',
        metadata: isCluster ? { name } : { name, namespace: ns },
        roleRef,
        subjects
      };
      return this._kDryOrApply(obj, opts, isCluster ? undefined : ns, `${kindLow}.rbac.authorization.k8s.io/${name}`);
    }

    if (kindLow === 'quota' || kindLow === 'resourcequota') {
      if (!name) return { stdout: '', stderr: 'error: NAME is required\n', exitCode: 1 };
      const hard = parseResourceSpec(opts.extra.hard || '');
      const obj = { apiVersion: 'v1', kind: 'ResourceQuota', metadata: { name, namespace: ns }, spec: { hard } };
      return this._kDryOrApply(obj, opts, ns, `resourcequota/${name}`);
    }

    if (kindLow === 'ing' || kindLow === 'ingress') {
      if (!name) return { stdout: '', stderr: 'error: NAME is required\n', exitCode: 1 };
      const rawRules = Array.isArray(opts.extra.rule) ? opts.extra.rule : opts.extra.rule ? [opts.extra.rule] : [];
      const hostMap = new Map();
      for (const r of rawRules) {
        const eqIdx = r.indexOf('=');
        const left = eqIdx >= 0 ? r.slice(0, eqIdx) : r;
        const right = eqIdx >= 0 ? r.slice(eqIdx + 1) : '';
        const slashIdx = left.indexOf('/');
        const host = slashIdx >= 0 ? left.slice(0, slashIdx) : left;
        let path = slashIdx >= 0 ? left.slice(slashIdx) : '/';
        let pathType = 'Exact';
        if (path.endsWith('*')) {
          path = path.slice(0, -1) || '/';
          pathType = 'Prefix';
        }
        const [svcName, svcPortRaw] = right.split(':');
        const portNum = /^\d+$/.test(svcPortRaw) ? { number: parseInt(svcPortRaw, 10) } : { name: svcPortRaw || 'http' };
        if (!hostMap.has(host)) hostMap.set(host, []);
        hostMap.get(host).push({
          path,
          pathType,
          backend: { service: { name: svcName, port: portNum } }
        });
      }
      const rules = [];
      for (const [host, paths] of hostMap.entries()) {
        const ruleObj = { http: { paths } };
        if (host) ruleObj.host = host;
        rules.push(ruleObj);
      }
      const obj = {
        apiVersion: 'networking.k8s.io/v1',
        kind: 'Ingress',
        metadata: { name, namespace: ns },
        spec: {
          ingressClassName: opts.extra.class || undefined,
          rules
        }
      };
      if (opts.extra['default-backend']) {
        const [dbSvc, dbPortRaw] = String(opts.extra['default-backend']).split(':');
        const dbPort = /^\d+$/.test(dbPortRaw) ? { number: parseInt(dbPortRaw, 10) } : { name: dbPortRaw || 'http' };
        obj.spec.defaultBackend = { service: { name: dbSvc, port: dbPort } };
      }
      if (opts.extra.annotation) {
        const anns = Array.isArray(opts.extra.annotation) ? opts.extra.annotation : [opts.extra.annotation];
        obj.metadata.annotations = parseKeyValuePairs(anns);
      }
      return this._kDryOrApply(obj, opts, ns, `ingress.networking.k8s.io/${name}`);
    }

    if (kindLow === 'pdb' || kindLow === 'poddisruptionbudget') {
      if (!name) return { stdout: '', stderr: 'error: NAME is required\n', exitCode: 1 };
      const spec = { selector: { matchLabels: parseKeyValuePairs(parseCsvList(opts.selector || '')) } };
      if (opts.extra['min-available'] != null) spec.minAvailable = isNaN(opts.extra['min-available']) ? opts.extra['min-available'] : parseInt(opts.extra['min-available'], 10);
      if (opts.extra['max-unavailable'] != null) spec.maxUnavailable = isNaN(opts.extra['max-unavailable']) ? opts.extra['max-unavailable'] : parseInt(opts.extra['max-unavailable'], 10);
      const obj = { apiVersion: 'policy/v1', kind: 'PodDisruptionBudget', metadata: { name, namespace: ns }, spec };
      return this._kDryOrApply(obj, opts, ns, `poddisruptionbudget.policy/${name}`);
    }

    return { stdout: '', stderr: `error: unknown create resource "${kindArg}"\n`, exitCode: 1 };
  };

  ShellSession.prototype._collectFromSources = function (opts) {
    const data = {};
    for (const lit of opts.fromLiteral) {
      const idx = lit.indexOf('=');
      if (idx === -1) return { err: `error: invalid --from-literal "${lit}"\n` };
      data[lit.slice(0, idx)] = lit.slice(idx + 1);
    }
    for (const ff of opts.fromFile) {
      const idx = ff.indexOf('=');
      const key = idx >= 0 ? ff.slice(0, idx) : null;
      const rawPath = idx >= 0 ? ff.slice(idx + 1) : ff;
      const p = this.resolvePath(rawPath);
      if (!this.cluster.vfs.exists(p)) return { err: `error: reading "${rawPath}": no such file or directory\n` };
      if (this.cluster.vfs.isDir && this.cluster.vfs.isDir(p)) {
        const entries = this.cluster.vfs.listDir(p) || [];
        for (const ent of entries) {
          const entryName = typeof ent === 'string' ? ent : ent.name;
          const childPath = p === '/' ? '/' + entryName : p + '/' + entryName;
          if (!this.cluster.vfs.isDir(childPath)) {
            data[entryName] = (this.cluster.vfs.readFile(childPath) || '').replace(/\n$/, '');
          }
        }
      } else {
        const k = key || p.split('/').pop();
        data[k] = (this.cluster.vfs.readFile(p) || '').replace(/\n$/, '');
      }
    }
    for (const ef of opts.fromEnvFile) {
      const p = this.resolvePath(ef);
      if (!this.cluster.vfs.exists(p)) return { err: `error: reading "${ef}": no such file or directory\n` };
      const lines = (this.cluster.vfs.readFile(p) || '').split('\n');
      for (const line of lines) {
        const t = line.trim();
        if (!t || t.startsWith('#')) continue;
        const eq = t.indexOf('=');
        if (eq > 0) data[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
      }
    }
    return { data };
  };

  ShellSession.prototype._readManifestDocs = function (opts, stdin) {
    const yaml = getYaml();
    const docs = [];
    if (opts.kustomize) {
      const kRes = this._renderKustomize(opts.kustomize);
      if (kRes.err) return { err: kRes.err };
      docs.push(...kRes.docs);
    }
    for (const f of opts.files) {
      let text = '';
      if (f === '-') {
        text = stdin || '';
      } else {
        const p = this.resolvePath(f);
        if (!this.cluster.vfs.exists(p)) {
          return { err: `error: the path "${f}" does not exist\n` };
        }
        if (this.cluster.vfs.isDir && this.cluster.vfs.isDir(p)) {
          const all = this.cluster.vfs.listDir(p) || [];
          for (const ent of all) {
            const name = typeof ent === 'string' ? ent : ent.name;
            if (name.endsWith('.yaml') || name.endsWith('.yml') || name.endsWith('.json')) {
              const cp = p === '/' ? '/' + name : p + '/' + name;
              const parsed = yaml.parseAll(this.cluster.vfs.readFile(cp) || '');
              docs.push(...parsed.filter(Boolean));
            }
          }
          continue;
        }
        text = this.cluster.vfs.readFile(p) || '';
      }
      try {
        const parsed = yaml.parseAll(text);
        docs.push(...parsed.filter(Boolean));
      } catch (e) {
        return { err: `error: error parsing ${f}: ${e.message}\n` };
      }
    }
    return { docs };
  };

  ShellSession.prototype._kApply = function (opts, ns, stdin) {
    if (!opts.files.length && !opts.kustomize) {
      return { stdout: '', stderr: 'error: must specify one of -f and -k\n', exitCode: 1 };
    }
    const { docs, err } = this._readManifestDocs(opts, stdin);
    if (err) return { stdout: '', stderr: err, exitCode: 1 };
    const out = [];
    for (const doc of docs) {
      if (!doc || !doc.kind || !doc.metadata || !doc.metadata.name) {
        return { stdout: out.join(''), stderr: 'error: resource must have kind and metadata.name\n', exitCode: 1 };
      }
      if (opts.dryRun === 'client') {
        out.push(this._formatK8sObj(doc, opts.output || 'yaml', opts.noHeaders));
      } else {
        try {
          const res = this.cluster.apply(doc, ns);
          const k = (doc.kind || '').toLowerCase();
          out.push(`${k}/${doc.metadata.name} ${res.action === 'configured' ? 'configured' : 'created'}\n`);
        } catch (e) {
          return { stdout: out.join(''), stderr: `Error from server: ${e.message}\n`, exitCode: 1 };
        }
      }
    }
    if (opts.dryRun !== 'client') {
      this.cluster.reconcile();
      if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
    }
    return { stdout: out.join(''), stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._kReplace = function (opts, ns, stdin) {
    if (!opts.files.length) return { stdout: '', stderr: 'error: must specify -f\n', exitCode: 1 };
    const { docs, err } = this._readManifestDocs(opts, stdin);
    if (err) return { stdout: '', stderr: err, exitCode: 1 };
    const out = [];
    for (const doc of docs) {
      if (!doc || !doc.kind || !doc.metadata || !doc.metadata.name) {
        return { stdout: out.join(''), stderr: 'error: resource must have kind and metadata.name\n', exitCode: 1 };
      }
      const targetNs = (doc.metadata && doc.metadata.namespace) || ns;
      try {
        if (opts.force) {
          this.cluster.delete(doc.kind, doc.metadata.name, targetNs);
          out.push(`${doc.kind.toLowerCase()} "${doc.metadata.name}" deleted\n`);
        }
        this.cluster.apply(doc, targetNs);
        out.push(`${doc.kind.toLowerCase()}/${doc.metadata.name} replaced\n`);
      } catch (e) {
        return { stdout: out.join(''), stderr: `Error from server: ${e.message}\n`, exitCode: 1 };
      }
    }
    this.cluster.reconcile();
    if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
    return { stdout: out.join(''), stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._kDelete = function (subArgs, opts, ns, stdin) {
    if (opts.files.length || opts.kustomize) {
      const { docs, err } = this._readManifestDocs(opts, stdin);
      if (err) return { stdout: '', stderr: err, exitCode: 1 };
      const out = [];
      for (const doc of docs) {
        if (!doc || !doc.kind || !doc.metadata || !doc.metadata.name) continue;
        const tns = doc.metadata.namespace || ns;
        const ok = this.cluster.delete(doc.kind, doc.metadata.name, tns);
        if (ok) out.push(`${doc.kind.toLowerCase()} "${doc.metadata.name}" deleted\n`);
      }
      this.cluster.reconcile();
      if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
      return { stdout: out.join(''), stderr: '', exitCode: 0 };
    }

    if (!subArgs.length) return { stdout: '', stderr: 'error: resource type is required\n', exitCode: 1 };
    const out = [];
    const targets = [];

    // Support `k delete pod/a pod/b` or `k delete pod a b` or `k delete pod -l app=x`
    if (subArgs[0].includes('/')) {
      for (const item of subArgs) {
        const idx = item.indexOf('/');
        targets.push({ kind: this._normKind(item.slice(0, idx)), name: item.slice(idx + 1) });
      }
    } else {
      const kind = this._normKind(subArgs[0]);
      if (opts.selector || opts.extra.all) {
        const list = this.cluster.get(kind, undefined, opts.allNamespaces ? '*' : ns) || [];
        for (const item of list) {
          if (opts.selector && !matchLabels(item.metadata && item.metadata.labels, opts.selector)) continue;
          targets.push({ kind, name: item.metadata.name, ns: item.metadata.namespace });
        }
      } else {
        for (const n of subArgs.slice(1)) targets.push({ kind, name: n });
      }
    }

    for (const t of targets) {
      const ok = this.cluster.delete(t.kind, t.name, t.ns || ns);
      if (ok) {
        out.push(`${t.kind.toLowerCase()} "${t.name}" deleted\n`);
      } else if (!opts.extra.ignoreNotFound) {
        return { stdout: out.join(''), stderr: `Error from server (NotFound): ${t.kind.toLowerCase()} "${t.name}" not found\n`, exitCode: 1 };
      }
    }
    this.cluster.reconcile();
    if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
    return { stdout: out.join(''), stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._kEdit = async function (subArgs, opts, ns) {
    const { kind: rawKind, name } = this._resolveTarget(subArgs);
    if (!rawKind || !name) return { stdout: '', stderr: 'error: you must specify the type and name of the resource to edit\n', exitCode: 1 };
    const kind = this._normKind(rawKind);
    const obj = this.cluster.get(kind, name, this._isNamespacedKind(kind) ? ns : undefined);
    if (!obj) return { stdout: '', stderr: `Error from server (NotFound): ${kind.toLowerCase()} "${name}" not found\n`, exitCode: 1 };

    const yaml = getYaml();
    const content = yaml.dump(obj);
    if (!this.callbacks || typeof this.callbacks.onOpenEditor !== 'function') {
      return { stdout: '', stderr: 'error: integrated editor callback is not configured\n', exitCode: 1 };
    }

    let resultMsg = `${kind.toLowerCase()}/${name} edited\n`;
    let errMsg = '';
    let code = 0;
    let savedInvoked = false;

    const ret = this.callbacks.onOpenEditor({
      path: `/tmp/kubectl-edit-${kind.toLowerCase()}-${name}.yaml`,
      title: `Edit ${kind}/${name} (${ns})`,
      content,
      kind,
      ns,
      name,
      onSave: async (newText) => {
        savedInvoked = true;
        if (newText === content) {
          resultMsg = 'Edit cancelled, no changes made.\n';
          return { ok: true };
        }
        try {
          const parsed = yaml.parse(newText);
          this.cluster.apply(parsed, ns);
          this.cluster.reconcile();
          if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
          return { ok: true };
        } catch (e) {
          this._writeVfs(`/tmp/kubectl-edit-${name}.yaml`, newText);
          errMsg = `error: ${e.message}\nA copy of your changes has been stored to "/tmp/kubectl-edit-${name}.yaml"\n`;
          code = 1;
          return { ok: false, error: e.message };
        }
      }
    });

    if (ret && typeof ret.then === 'function') {
      await ret;
    } else if (!savedInvoked) {
      resultMsg = `Opened ${kind.toLowerCase()}/${name} in Editor — click "Save & Apply Edit" when done.\n`;
    }

    return { stdout: code === 0 ? resultMsg : '', stderr: errMsg, exitCode: code };
  };

  ShellSession.prototype._kPatch = function (subArgs, opts, ns) {
    const { kind: rawKind, name } = this._resolveTarget(subArgs);
    if (!rawKind || !name) return { stdout: '', stderr: 'error: resource kind and name required\n', exitCode: 1 };
    if (!opts.patch) return { stdout: '', stderr: 'error: --patch (-p) is required\n', exitCode: 1 };
    const kind = this._normKind(rawKind);
    let patchObj;
    try {
      patchObj = getYaml().parse(opts.patch);
    } catch (e) {
      return { stdout: '', stderr: `error: invalid patch: ${e.message}\n`, exitCode: 1 };
    }
    try {
      const updated = this.cluster.patch(kind, name, this._isNamespacedKind(kind) ? ns : undefined, patchObj, opts.patchType);
      if (!updated) return { stdout: '', stderr: `Error from server (NotFound): ${kind.toLowerCase()} "${name}" not found\n`, exitCode: 1 };
      this.cluster.reconcile();
      if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
      return { stdout: `${kind.toLowerCase()}/${name} patched\n`, stderr: '', exitCode: 0 };
    } catch (e) {
      return { stdout: '', stderr: `error: ${e.message}\n`, exitCode: 1 };
    }
  };

  ShellSession.prototype._kScale = function (subArgs, opts, ns) {
    const { kind: rawKind, name } = this._resolveTarget(subArgs);
    if (!rawKind || !name || opts.replicas == null) {
      return { stdout: '', stderr: 'error: usage: kubectl scale <kind> <name> --replicas=N\n', exitCode: 1 };
    }
    const kind = this._normKind(rawKind);
    const obj = this.cluster.get(kind, name, ns);
    if (!obj) return { stdout: '', stderr: `Error from server (NotFound): ${kind.toLowerCase()} "${name}" not found\n`, exitCode: 1 };
    this.cluster.patch(kind, name, ns, { spec: { replicas: opts.replicas } }, 'merge');
    this.cluster.reconcile();
    if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
    return { stdout: `${kind.toLowerCase()}.apps/${name} scaled\n`, stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._kSet = function (subArgs, opts, ns) {
    const what = subArgs[0];
    const target = this._resolveTarget(subArgs.slice(1));
    if (!what || !target.kind || !target.name) {
      return { stdout: '', stderr: 'error: usage: kubectl set <image|env|resources|serviceaccount> <kind/name> ...\n', exitCode: 1 };
    }
    const kind = this._normKind(target.kind);
    const obj = deepClone(this.cluster.get(kind, target.name, ns));
    if (!obj) return { stdout: '', stderr: `Error from server (NotFound): ${kind.toLowerCase()} "${target.name}" not found\n`, exitCode: 1 };

    const podSpec = kind === 'Pod' ? obj.spec : obj.spec && obj.spec.template && obj.spec.template.spec;
    if (!podSpec || !Array.isArray(podSpec.containers)) {
      return { stdout: '', stderr: `error: ${kind}/${target.name} has no containers\n`, exitCode: 1 };
    }

    if (what === 'image') {
      for (const pair of target.rest) {
        const eq = pair.indexOf('=');
        if (eq <= 0) continue;
        const cName = pair.slice(0, eq);
        const img = pair.slice(eq + 1);
        for (const c of podSpec.containers) {
          if (cName === '*' || c.name === cName) c.image = img;
        }
      }
      this.cluster.apply(obj, ns);
      this.cluster.reconcile();
      if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
      return { stdout: `${kind.toLowerCase()}.apps/${target.name} image updated\n`, stderr: '', exitCode: 0 };
    }

    if (what === 'env') {
      const fromArg = opts.extra.from;
      const targetContainers = opts.container ? podSpec.containers.filter((c) => c.name === opts.container) : podSpec.containers;
      for (const c of targetContainers) {
        c.env = c.env || [];
        if (fromArg) {
          const [refKindRaw, refName] = String(fromArg).split('/');
          const refKind = this._normKind(refKindRaw);
          const refObj = this.cluster.get(refKind, refName, ns);
          if (!refObj) return { stdout: '', stderr: `error: ${refKind} "${refName}" not found\n`, exitCode: 1 };
          for (const key of Object.keys(refObj.data || {})) {
            const envName = key.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
            const valFrom = refKind === 'ConfigMap'
              ? { configMapKeyRef: { name: refName, key } }
              : { secretKeyRef: { name: refName, key } };
            c.env = c.env.filter((e) => e.name !== envName);
            c.env.push({ name: envName, valueFrom: valFrom });
          }
        }
        for (const kv of target.rest) {
          if (kv.endsWith('-')) {
            const k = kv.slice(0, -1);
            c.env = c.env.filter((e) => e.name !== k);
          } else {
            const eq = kv.indexOf('=');
            if (eq > 0) {
              const k = kv.slice(0, eq);
              const v = kv.slice(eq + 1);
              c.env = c.env.filter((e) => e.name !== k);
              c.env.push({ name: k, value: v });
            }
          }
        }
      }
      this.cluster.apply(obj, ns);
      this.cluster.reconcile();
      if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
      return { stdout: `${kind.toLowerCase()}.apps/${target.name} env updated\n`, stderr: '', exitCode: 0 };
    }

    if (what === 'resources') {
      const targetContainers = opts.container ? podSpec.containers.filter((c) => c.name === opts.container) : podSpec.containers;
      for (const c of targetContainers) {
        c.resources = c.resources || {};
        if (opts.extra.requests) c.resources.requests = Object.assign(c.resources.requests || {}, parseResourceSpec(opts.extra.requests));
        if (opts.extra.limits) c.resources.limits = Object.assign(c.resources.limits || {}, parseResourceSpec(opts.extra.limits));
      }
      this.cluster.apply(obj, ns);
      this.cluster.reconcile();
      if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
      return { stdout: `${kind.toLowerCase()}.apps/${target.name} resource requirements updated\n`, stderr: '', exitCode: 0 };
    }

    if (what === 'serviceaccount' || what === 'sa') {
      const sa = target.rest[0];
      if (!sa) return { stdout: '', stderr: 'error: serviceaccount name required\n', exitCode: 1 };
      podSpec.serviceAccountName = sa;
      this.cluster.apply(obj, ns);
      this.cluster.reconcile();
      if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
      return { stdout: `${kind.toLowerCase()}.apps/${target.name} serviceaccount updated\n`, stderr: '', exitCode: 0 };
    }

    return { stdout: '', stderr: `error: unknown set subcommand "${what}"\n`, exitCode: 1 };
  };

  ShellSession.prototype._kLabelAnnotate = function (field, subArgs, opts, ns) {
    const { kind: rawKind, name, rest } = this._resolveTarget(subArgs);
    if (!rawKind || !name) return { stdout: '', stderr: `error: resource and name required\n`, exitCode: 1 };
    const kind = this._normKind(rawKind);
    const tns = this._isNamespacedKind(kind) ? ns : undefined;
    const obj = deepClone(this.cluster.get(kind, name, tns));
    if (!obj) return { stdout: '', stderr: `Error from server (NotFound): ${kind.toLowerCase()} "${name}" not found\n`, exitCode: 1 };

    obj.metadata[field] = obj.metadata[field] || {};
    for (const arg of rest) {
      if (arg.endsWith('-')) {
        delete obj.metadata[field][arg.slice(0, -1)];
      } else {
        const eq = arg.indexOf('=');
        if (eq > 0) {
          const k = arg.slice(0, eq);
          const v = arg.slice(eq + 1);
          if (Object.prototype.hasOwnProperty.call(obj.metadata[field], k) && !opts.overwrite) {
            return { stdout: '', stderr: `error: '${k}' already has a value (${obj.metadata[field][k]}), and --overwrite is false\n`, exitCode: 1 };
          }
          obj.metadata[field][k] = v;
        }
      }
    }
    this.cluster.apply(obj, tns);
    this.cluster.reconcile();
    if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
    const verb = field === 'labels' ? 'labeled' : 'annotated';
    return { stdout: `${kind.toLowerCase()}/${name} ${verb}\n`, stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._kExpose = function (subArgs, opts, ns) {
    const { kind: rawKind, name } = this._resolveTarget(subArgs);
    if (!rawKind || !name) return { stdout: '', stderr: 'error: resource kind and name required\n', exitCode: 1 };
    const kind = this._normKind(rawKind);
    const target = this.cluster.get(kind, name, ns);
    if (!target) return { stdout: '', stderr: `Error from server (NotFound): ${kind.toLowerCase()} "${name}" not found\n`, exitCode: 1 };

    let selector = null;
    if (kind === 'Deployment' || kind === 'ReplicaSet') {
      selector = target.spec && target.spec.selector && target.spec.selector.matchLabels;
    } else if (kind === 'Pod') {
      const lbls = target.metadata && target.metadata.labels;
      if (!lbls || !Object.keys(lbls).length) {
        return { stdout: '', stderr: `error: couldn't retrieve selectors via --selector flag or introspection: the pod has no labels and cannot be exposed\n`, exitCode: 1 };
      }
      selector = deepClone(lbls);
    }

    const svcName = opts.extra.name || name;
    const port = parseInt(opts.port, 10) || 80;
    const rawTargetPort = opts.extra['target-port'];
    const targetPort = rawTargetPort ? (/^\d+$/.test(rawTargetPort) ? parseInt(rawTargetPort, 10) : rawTargetPort) : port;
    const svcType = opts.extra.type || 'ClusterIP';
    const portObj = { port, protocol: opts.extra.protocol || 'TCP', targetPort };
    if (svcType === 'NodePort' || svcType === 'LoadBalancer') {
      portObj.nodePort = opts.extra['node-port'] ? parseInt(opts.extra['node-port'], 10) : 32001;
    }

    const svc = {
      apiVersion: 'v1',
      kind: 'Service',
      metadata: { name: svcName, namespace: ns, labels: deepClone(selector || { app: svcName }) },
      spec: {
        type: svcType,
        selector: deepClone(selector || { app: name }),
        ports: [portObj]
      }
    };
    return this._kDryOrApply(svc, opts, ns, `service/${svcName}`);
  };

  ShellSession.prototype._kRollout = function (subArgs, opts, ns) {
    const action = subArgs[0];
    const { kind: rawKind, name } = this._resolveTarget(subArgs.slice(1));
    if (!action || !rawKind || !name) return { stdout: '', stderr: 'error: usage: kubectl rollout <status|history|undo|restart|pause|resume> deploy/<name>\n', exitCode: 1 };
    const kind = this._normKind(rawKind);
    const dep = this.cluster.get(kind, name, ns);
    if (!dep) return { stdout: '', stderr: `Error from server (NotFound): ${kind.toLowerCase()} "${name}" not found\n`, exitCode: 1 };

    if (action === 'status') {
      const desired = (dep.spec && dep.spec.replicas != null) ? dep.spec.replicas : 1;
      const ready = (dep.status && dep.status.readyReplicas) || 0;
      const pods = (this.cluster.get('Pod', undefined, ns) || []).filter((p) => matchLabels(p.metadata && p.metadata.labels, Object.entries((dep.spec && dep.spec.selector && dep.spec.selector.matchLabels) || {}).map(([k, v]) => `${k}=${v}`).join(',')));
      const failed = pods.find((p) => p.status && p.status.phase !== 'Running' && p.status.reason && /ImagePull|CrashLoop|Err/.test(p.status.reason));
      if (failed) {
        return { stdout: `Waiting for deployment "${name}" rollout to finish: ${ready} of ${desired} updated replicas are available...\n`, stderr: `error: deployment "${name}" exceeded its progress deadline (${failed.status.reason})\n`, exitCode: 1 };
      }
      return { stdout: `deployment "${name}" successfully rolled out\n`, stderr: '', exitCode: 0 };
    }

    if (action === 'history') {
      const revs = typeof this.cluster.rolloutHistory === 'function'
        ? this.cluster.rolloutHistory(name, ns)
        : (dep._revisions || (dep.status && dep.status.revisions) || []);
      if (opts.revision != null) {
        const entry = revs.find((r) => r.revision === opts.revision) || revs[opts.revision - 1];
        if (!entry) return { stdout: '', stderr: `error: unable to find the specified revision ${opts.revision}\n`, exitCode: 1 };
        const tpl = entry.template || dep.spec.template;
        const cs = (tpl && tpl.spec && tpl.spec.containers) || [];
        let out = `deployment.apps/${name} with revision #${opts.revision}\nPod Template:\n  Containers:\n`;
        for (const c of cs) {
          out += `   ${c.name}:\n    Image:\t${c.image}\n`;
        }
        return { stdout: out, stderr: '', exitCode: 0 };
      }
      let out = `deployment.apps/${name}\nREVISION  CHANGE-CAUSE\n`;
      if (revs.length) {
        for (const r of revs) {
          out += `${padRight(r.revision, 10)}${r.changeCause || '<none>'}\n`;
        }
      } else {
        const cause = (dep.metadata && dep.metadata.annotations && dep.metadata.annotations['kubernetes.io/change-cause']) || '<none>';
        out += `1         ${cause}\n`;
      }
      return { stdout: out, stderr: '', exitCode: 0 };
    }

    if (action === 'undo') {
      try {
        if (typeof this.cluster.rolloutUndo === 'function') {
          this.cluster.rolloutUndo(name, ns, opts.toRevision);
        } else {
          const revs = dep._revisions || [];
          if (revs.length < 2) return { stdout: '', stderr: 'error: no previous revision to roll back to\n', exitCode: 1 };
          const targetRev = opts.toRevision != null ? revs.find((r) => r.revision === opts.toRevision) : revs[revs.length - 2];
          if (!targetRev) return { stdout: '', stderr: `error: revision ${opts.toRevision} not found\n`, exitCode: 1 };
          const copy = deepClone(dep);
          copy.spec.template = deepClone(targetRev.template);
          this.cluster.apply(copy, ns);
        }
      } catch (e) {
        return { stdout: '', stderr: `error: ${e.message}\n`, exitCode: 1 };
      }
      this.cluster.reconcile();
      if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
      return { stdout: `deployment.apps/${name} rolled back\n`, stderr: '', exitCode: 0 };
    }

    if (action === 'pause' || action === 'resume') {
      if (action === 'pause' && typeof this.cluster.rolloutPause === 'function') {
        this.cluster.rolloutPause(name, ns);
      } else if (action === 'resume' && typeof this.cluster.rolloutResume === 'function') {
        this.cluster.rolloutResume(name, ns);
      } else {
        this.cluster.patch(kind, name, ns, { spec: { paused: action === 'pause' } }, 'merge');
      }
      this.cluster.reconcile();
      if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
      return { stdout: `deployment.apps/${name} ${action === 'pause' ? 'paused' : 'resumed'}\n`, stderr: '', exitCode: 0 };
    }

    if (action === 'restart') {
      if (typeof this.cluster.rolloutRestart === 'function') {
        this.cluster.rolloutRestart(name, ns);
      } else {
        const copy = deepClone(dep);
        copy.spec.template.metadata = copy.spec.template.metadata || {};
        copy.spec.template.metadata.annotations = copy.spec.template.metadata.annotations || {};
        copy.spec.template.metadata.annotations['kubectl.kubernetes.io/restartedAt'] = new Date().toISOString();
        this.cluster.apply(copy, ns);
      }
      this.cluster.reconcile();
      if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
      return { stdout: `deployment.apps/${name} restarted\n`, stderr: '', exitCode: 0 };
    }

    return { stdout: '', stderr: `error: unknown rollout action "${action}"\n`, exitCode: 1 };
  };

  ShellSession.prototype._kAutoscale = function (subArgs, opts, ns) {
    const { kind: rawKind, name } = this._resolveTarget(subArgs);
    if (!rawKind || !name) return { stdout: '', stderr: 'error: target deployment required\n', exitCode: 1 };
    const kind = this._normKind(rawKind);
    const hpa = {
      apiVersion: 'autoscaling/v2',
      kind: 'HorizontalPodAutoscaler',
      metadata: { name, namespace: ns },
      spec: {
        scaleTargetRef: { apiVersion: 'apps/v1', kind, name },
        minReplicas: opts.extra.min ? parseInt(opts.extra.min, 10) : 1,
        maxReplicas: opts.extra.max ? parseInt(opts.extra.max, 10) : 10,
        metrics: [
          {
            type: 'Resource',
            resource: {
              name: 'cpu',
              target: { type: 'Utilization', averageUtilization: opts.extra['cpu-percent'] ? parseInt(opts.extra['cpu-percent'], 10) : 80 }
            }
          }
        ]
      }
    };
    return this._kDryOrApply(hpa, opts, ns, `horizontalpodautoscaler.autoscaling/${name}`);
  };

  ShellSession.prototype._kGet = function (subArgs, opts, ns) {
    if (!subArgs.length) return { stdout: '', stderr: 'error: you must specify the type of resource to get\n', exitCode: 1 };
    const effectiveNs = opts.allNamespaces ? '*' : ns;

    // Support `k get deploy,rs,po`
    if (subArgs[0].includes(',') && subArgs.length === 1) {
      const kinds = subArgs[0].split(',').map((k) => this._normKind(k.trim()));
      const blocks = [];
      for (const k of kinds) {
        const items = this._filterItems(this.cluster.get(k, undefined, effectiveNs) || [], opts);
        if (items.length) blocks.push(this._renderGetList(k, items, opts));
      }
      return { stdout: blocks.join('\n'), stderr: '', exitCode: 0 };
    }

    const { kind: rawKind, name } = this._resolveTarget(subArgs);
    const kind = this._normKind(rawKind);
    const qNs = this._isNamespacedKind(kind) ? effectiveNs : undefined;

    if (name) {
      const obj = this.cluster.get(kind, name, qNs === '*' ? undefined : qNs);
      if (!obj) return { stdout: '', stderr: `Error from server (NotFound): ${kind.toLowerCase()} "${name}" not found\n`, exitCode: 1 };
      if (opts.output && (opts.output === 'yaml' || opts.output === 'json' || opts.output === 'name' || opts.output.startsWith('jsonpath=') || opts.output.startsWith('custom-columns='))) {
        return { stdout: this._formatK8sObj(obj, opts.output, opts.noHeaders), stderr: '', exitCode: 0 };
      }
      return { stdout: this._renderGetList(kind, [obj], opts), stderr: '', exitCode: 0 };
    }

    let items = kind === 'Event' && typeof this.cluster.getEvents === 'function'
      ? this._filterItems(this.cluster.getEvents(qNs) || [], opts)
      : this._filterItems(this.cluster.get(kind, undefined, qNs) || [], opts);
    if (opts.sortBy) {
      items = items.slice().sort((a, b) => {
        const va = String(getByPath(a, opts.sortBy) || '');
        const vb = String(getByPath(b, opts.sortBy) || '');
        return va.localeCompare(vb);
      });
    }

    if (opts.output && (opts.output === 'yaml' || opts.output === 'json' || opts.output.startsWith('jsonpath=') || opts.output.startsWith('custom-columns='))) {
      const listObj = { apiVersion: 'v1', kind: 'List', items };
      return { stdout: this._formatK8sObj(listObj, opts.output, opts.noHeaders), stderr: '', exitCode: 0 };
    }
    if (opts.output === 'name') {
      return { stdout: items.map((o) => `${kind.toLowerCase()}/${o.metadata.name}\n`).join(''), stderr: '', exitCode: 0 };
    }
    if (!items.length) {
      const msg = opts.allNamespaces ? 'No resources found\n' : `No resources found in ${ns} namespace.\n`;
      return { stdout: '', stderr: msg, exitCode: 0 };
    }
    return { stdout: this._renderGetList(kind, items, opts), stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._filterItems = function (items, opts) {
    return items.filter((o) => {
      if (opts.selector && !matchLabels(o.metadata && o.metadata.labels, opts.selector)) return false;
      if (opts.fieldSelector && !matchFieldSelector(o, opts.fieldSelector)) return false;
      return true;
    });
  };

  ShellSession.prototype._renderGetList = function (kind, items, opts) {
    const showNs = opts.allNamespaces;
    const wide = opts.output === 'wide';
    const showLabels = opts.showLabels;
    const headers = [];
    if (showNs) headers.push('NAMESPACE');
    headers.push('NAME');

    if (kind === 'Pod') {
      headers.push('READY', 'STATUS', 'RESTARTS', 'AGE');
      if (wide) headers.push('IP', 'NODE');
    } else if (kind === 'Deployment') {
      headers.push('READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE');
      if (wide) headers.push('CONTAINERS', 'IMAGES', 'SELECTOR');
    } else if (kind === 'ReplicaSet') {
      headers.push('DESIRED', 'CURRENT', 'READY', 'AGE');
    } else if (kind === 'Service') {
      headers.push('TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE');
      if (wide) headers.push('SELECTOR');
    } else if (kind === 'EndpointSlice') {
      headers.push('ADDRESSTYPE', 'PORTS', 'ENDPOINTS', 'AGE');
    } else if (kind === 'Endpoints') {
      headers.push('ENDPOINTS', 'AGE');
    } else if (kind === 'Job') {
      headers.push('COMPLETIONS', 'DURATION', 'AGE');
    } else if (kind === 'CronJob') {
      headers.push('SCHEDULE', 'SUSPEND', 'ACTIVE', 'LAST SCHEDULE', 'AGE');
    } else if (kind === 'Node') {
      headers.push('STATUS', 'ROLES', 'AGE', 'VERSION');
    } else if (kind === 'Namespace') {
      headers.push('STATUS', 'AGE');
    } else if (kind === 'ConfigMap') {
      headers.push('DATA', 'AGE');
    } else if (kind === 'Secret') {
      headers.push('TYPE', 'DATA', 'AGE');
    } else if (kind === 'Ingress') {
      headers.push('CLASS', 'HOSTS', 'ADDRESS', 'PORTS', 'AGE');
    } else if (kind === 'PersistentVolume') {
      headers.push('CAPACITY', 'ACCESS MODES', 'RECLAIM POLICY', 'STATUS', 'CLAIM', 'STORAGECLASS', 'AGE');
    } else if (kind === 'PersistentVolumeClaim') {
      headers.push('STATUS', 'VOLUME', 'CAPACITY', 'ACCESS MODES', 'STORAGECLASS', 'AGE');
    } else if (kind === 'Event') {
      headers.push('LAST SEEN', 'TYPE', 'REASON', 'OBJECT', 'MESSAGE');
    } else {
      headers.push('AGE');
    }
    if (showLabels) headers.push('LABELS');

    const rows = items.map((o) => {
      const m = o.metadata || {};
      const st = o.status || {};
      const sp = o.spec || {};
      const row = [];
      if (showNs) row.push(m.namespace || 'default');
      row.push(m.name);

      if (kind === 'Pod') {
        const cs = st.containerStatuses || [];
        const total = (sp.containers || []).length || cs.length || 1;
        const ready = cs.filter((c) => c.ready).length;
        const restarts = cs.reduce((acc, c) => acc + (c.restartCount || 0), 0);
        const phase = st.reason || st.phase || 'Running';
        row.push(`${ready}/${total}`, phase, String(restarts), formatAge(m.creationTimestamp));
        if (wide) row.push(st.podIP || '<none>', sp.nodeName || '<none>');
      } else if (kind === 'Deployment') {
        const desired = sp.replicas != null ? sp.replicas : 1;
        const ready = st.readyReplicas != null ? st.readyReplicas : 0;
        const updated = st.updatedReplicas != null ? st.updatedReplicas : ready;
        row.push(`${ready}/${desired}`, String(updated), String(ready), formatAge(m.creationTimestamp));
        if (wide) {
          const conts = (sp.template && sp.template.spec && sp.template.spec.containers) || [];
          row.push(conts.map((c) => c.name).join(','), conts.map((c) => c.image).join(','));
          const sel = (sp.selector && sp.selector.matchLabels) || {};
          row.push(Object.entries(sel).map(([k, v]) => `${k}=${v}`).join(',') || '<none>');
        }
      } else if (kind === 'ReplicaSet') {
        const desired = sp.replicas != null ? sp.replicas : 1;
        const ready = st.readyReplicas != null ? st.readyReplicas : 0;
        row.push(String(desired), String(st.replicas != null ? st.replicas : desired), String(ready), formatAge(m.creationTimestamp));
      } else if (kind === 'Service') {
        const ports = (sp.ports || []).map((p) => (p.nodePort ? `${p.port}:${p.nodePort}/${p.protocol || 'TCP'}` : `${p.port}/${p.protocol || 'TCP'}`)).join(',');
        row.push(sp.type || 'ClusterIP', sp.clusterIP || '10.96.0.100', sp.type === 'LoadBalancer' ? (st.loadBalancerIP || '127.0.0.1') : '<none>', ports || '<none>', formatAge(m.creationTimestamp));
        if (wide) {
          const sel = sp.selector || {};
          row.push(Object.entries(sel).map(([k, v]) => `${k}=${v}`).join(',') || '<none>');
        }
      } else if (kind === 'EndpointSlice') {
        const ports = (o.ports || []).map((p) => p.port).join(',') || '<unset>';
        const eps = (o.endpoints || []).flatMap((e) => e.addresses || []).join(',') || '<unset>';
        row.push(o.addressType || 'IPv4', ports, eps, formatAge(m.creationTimestamp));
      } else if (kind === 'Endpoints') {
        const subsets = o.subsets || [];
        const eps = subsets.flatMap((s) => (s.addresses || []).map((a) => `${a.ip}:${(s.ports && s.ports[0] && s.ports[0].port) || 80}`)).join(',') || '<none>';
        row.push(eps, formatAge(m.creationTimestamp));
      } else if (kind === 'Job') {
        const comp = sp.completions || 1;
        const succ = st.succeeded || 0;
        row.push(`${succ}/${comp}`, '3s', formatAge(m.creationTimestamp));
      } else if (kind === 'CronJob') {
        row.push(sp.schedule || '* * * * *', String(Boolean(sp.suspend)), String((st.active || []).length), '1m', formatAge(m.creationTimestamp));
      } else if (kind === 'Node') {
        row.push('Ready', m.labels && m.labels['node-role.kubernetes.io/control-plane'] !== undefined ? 'control-plane' : '<none>', formatAge(m.creationTimestamp), 'v1.37.0');
      } else if (kind === 'Namespace') {
        row.push((st.phase || 'Active'), formatAge(m.creationTimestamp));
      } else if (kind === 'ConfigMap') {
        row.push(String(Object.keys(o.data || {}).length), formatAge(m.creationTimestamp));
      } else if (kind === 'Secret') {
        row.push(o.type || 'Opaque', String(Object.keys(o.data || {}).length), formatAge(m.creationTimestamp));
      } else if (kind === 'Ingress') {
        const hosts = (sp.rules || []).map((r) => r.host || '*').join(',') || '*';
        row.push(sp.ingressClassName || '<none>', hosts, '127.0.0.1', '80', formatAge(m.creationTimestamp));
      } else if (kind === 'PersistentVolume') {
        row.push((sp.capacity && sp.capacity.storage) || '1Gi', (sp.accessModes || []).join(','), sp.persistentVolumeReclaimPolicy || 'Retain', st.phase || 'Available', sp.claimRef ? `${sp.claimRef.namespace}/${sp.claimRef.name}` : '', sp.storageClassName || '', formatAge(m.creationTimestamp));
      } else if (kind === 'PersistentVolumeClaim') {
        row.push(st.phase || 'Bound', sp.volumeName || '', (sp.resources && sp.resources.requests && sp.resources.requests.storage) || '', (sp.accessModes || []).join(','), sp.storageClassName || '', formatAge(m.creationTimestamp));
      } else if (kind === 'Event') {
        row.push(formatAge(o.lastTimestamp || m.creationTimestamp), o.type || 'Normal', o.reason || '', o.involvedObject ? `${(o.involvedObject.kind || '').toLowerCase()}/${o.involvedObject.name}` : '', o.message || '');
      } else {
        row.push(formatAge(m.creationTimestamp));
      }

      if (showLabels) {
        const lbls = m.labels || {};
        row.push(Object.keys(lbls).length ? Object.entries(lbls).map(([k, v]) => `${k}=${v}`).join(',') : '<none>');
      }
      return row;
    });

    return formatTable(headers, rows, opts.noHeaders) + '\n';
  };

  ShellSession.prototype._kDescribe = function (subArgs, opts, ns) {
    if (!subArgs.length) return { stdout: '', stderr: 'error: resource kind required\n', exitCode: 1 };
    const { kind: rawKind, name } = this._resolveTarget(subArgs);
    const kind = this._normKind(rawKind);
    const qNs = this._isNamespacedKind(kind) ? (opts.allNamespaces ? '*' : ns) : undefined;
    let items = [];
    if (name) {
      const single = this.cluster.get(kind, name, qNs === '*' ? undefined : qNs);
      if (!single) return { stdout: '', stderr: `Error from server (NotFound): ${kind.toLowerCase()} "${name}" not found\n`, exitCode: 1 };
      items = [single];
    } else {
      items = this._filterItems(this.cluster.get(kind, undefined, qNs) || [], opts);
    }

    const out = items.map((o) => this._describeSingle(o, opts)).join('\n\n');
    return { stdout: out ? out + '\n' : '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._describeSingle = function (o, opts) {
    const m = o.metadata || {};
    const sp = o.spec || {};
    const st = o.status || {};
    const lines = [];
    lines.push(`Name:         ${m.name}`);
    if (m.namespace) lines.push(`Namespace:    ${m.namespace}`);
    if (sp.nodeName) lines.push(`Node:         ${sp.nodeName}/10.244.0.2`);
    const lbls = Object.entries(m.labels || {}).map(([k, v]) => `${k}=${v}`);
    lines.push(`Labels:       ${lbls.length ? lbls.join('\n              ') : '<none>'}`);
    const anns = Object.entries(m.annotations || {}).map(([k, v]) => `${k}: ${v}`);
    lines.push(`Annotations:  ${anns.length ? anns.join('\n              ') : '<none>'}`);
    if (st.phase) lines.push(`Status:       ${st.phase}${st.reason ? ' (' + st.reason + ')' : ''}`);
    if (st.podIP) lines.push(`IP:           ${st.podIP}`);

    if (o.kind === 'Pod') {
      lines.push('Containers:');
      const cs = st.containerStatuses || [];
      for (const c of sp.containers || []) {
        const cst = cs.find((x) => x.name === c.name) || {};
        lines.push(`  ${c.name}:`);
        lines.push(`    Image:          ${c.image}`);
        if (c.ports) lines.push(`    Port:           ${c.ports.map((p) => `${p.containerPort}/${p.protocol || 'TCP'}`).join(', ')}`);
        if (cst.state) {
          const sk = Object.keys(cst.state)[0];
          lines.push(`    State:          ${sk}${cst.state[sk] && cst.state[sk].reason ? '\n      Reason:       ' + cst.state[sk].reason : ''}`);
        }
        if (cst.lastState && cst.lastState.terminated) {
          lines.push(`    Last State:     Terminated`);
          lines.push(`      Reason:       ${cst.lastState.terminated.reason || 'Error'}`);
          lines.push(`      Exit Code:    ${cst.lastState.terminated.exitCode != null ? cst.lastState.terminated.exitCode : 1}`);
        }
        lines.push(`    Ready:          ${Boolean(cst.ready)}`);
        lines.push(`    Restart Count:  ${cst.restartCount || 0}`);
        if (c.livenessProbe) lines.push(`    Liveness:       ${JSON.stringify(c.livenessProbe)}`);
        if (c.readinessProbe) lines.push(`    Readiness:      ${JSON.stringify(c.readinessProbe)}`);
      }
    } else if (o.kind === 'Service') {
      const sel = Object.entries(sp.selector || {}).map(([k, v]) => `${k}=${v}`).join(',');
      lines.push(`Selector:          ${sel || '<none>'}`);
      lines.push(`Type:              ${sp.type || 'ClusterIP'}`);
      lines.push(`IP:                ${sp.clusterIP || '10.96.0.100'}`);
      for (const p of sp.ports || []) {
        lines.push(`Port:              ${p.name || '<unset>'}  ${p.port}/${p.protocol || 'TCP'}`);
        lines.push(`TargetPort:        ${p.targetPort || p.port}/${p.protocol || 'TCP'}`);
        if (p.nodePort) lines.push(`NodePort:          ${p.name || '<unset>'}  ${p.nodePort}/${p.protocol || 'TCP'}`);
      }
      const slices = (this.cluster.get('EndpointSlice', undefined, m.namespace) || []).filter(
        (es) => es.metadata && es.metadata.labels && es.metadata.labels['kubernetes.io/service-name'] === m.name
      );
      const addrs = slices.flatMap((s) => (s.endpoints || []).filter((e) => !e.conditions || e.conditions.ready !== false).flatMap((e) => e.addresses || []));
      const port = sp.ports && sp.ports[0] ? sp.ports[0].targetPort || sp.ports[0].port : 80;
      lines.push(`Endpoints:         ${addrs.length ? addrs.map((a) => `${a}:${port}`).join(',') : '<none>'}`);
    } else if (o.kind === 'Deployment') {
      const sel = Object.entries((sp.selector && sp.selector.matchLabels) || {}).map(([k, v]) => `${k}=${v}`).join(',');
      lines.push(`Selector:               ${sel}`);
      lines.push(`Replicas:               ${sp.replicas || 1} desired | ${st.updatedReplicas || 0} updated | ${st.replicas || 0} total | ${st.readyReplicas || 0} available`);
    } else if (o.kind === 'Node') {
      lines.push(`Capacity:\n  cpu:     2\n  memory:  3Gi\n  pods:    110`);
    }

    if (opts.showEvents) {
      const evs = typeof this.cluster.getEvents === 'function' ? this.cluster.getEvents(m.namespace, m.name) : [];
      lines.push('Events:');
      if (!evs || !evs.length) {
        lines.push('  <none>');
      } else {
        lines.push('  Type     Reason     Age   From               Message');
        lines.push('  ----     ------     ----  ----               -------');
        for (const ev of evs) {
          lines.push(`  ${padRight(ev.type || 'Normal', 8)} ${padRight(ev.reason || '', 10)} ${padRight(formatAge(ev.lastTimestamp), 5)} ${padRight(ev.source || 'kubelet', 18)} ${ev.message || ''}`);
        }
      }
    }
    return lines.join('\n');
  };

  ShellSession.prototype._kEvents = function (opts, ns) {
    const evs = typeof this.cluster.getEvents === 'function'
      ? this.cluster.getEvents(opts.allNamespaces ? '*' : ns)
      : [];
    const typesFilter = opts.extra.types ? parseCsvList(opts.extra.types).map((t) => t.toLowerCase()) : null;
    const filtered = (evs || []).filter((e) => {
      if (typesFilter && !typesFilter.includes((e.type || 'Normal').toLowerCase())) return false;
      return true;
    });
    if (!filtered.length) return { stdout: `No events found in ${ns} namespace.\n`, stderr: '', exitCode: 0 };
    const rows = filtered.map((e) => [
      formatAge(e.lastTimestamp),
      e.type || 'Normal',
      e.reason || '',
      e.involvedObject ? `${(e.involvedObject.kind || '').toLowerCase()}/${e.involvedObject.name}` : '<none>',
      e.message || ''
    ]);
    return { stdout: formatTable(['LAST SEEN', 'TYPE', 'REASON', 'OBJECT', 'MESSAGE'], rows, opts.noHeaders) + '\n', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._kLogs = function (subArgs, opts, ns) {
    if (!subArgs.length) return { stdout: '', stderr: 'error: pod name required\n', exitCode: 1 };
    let podName = subArgs[0];
    if (podName.includes('/')) {
      const [rk, rn] = podName.split('/');
      const nk = this._normKind(rk);
      if (nk === 'Deployment' || nk === 'Job') {
        const pods = this.cluster.get('Pod', undefined, ns) || [];
        const match = pods.find((p) => {
          const lbls = (p.metadata && p.metadata.labels) || {};
          return lbls.app === rn || lbls['job-name'] === rn || (p.metadata.ownerReferences || []).some((o) => o.name === rn);
        });
        if (!match) return { stdout: '', stderr: `error: no pods found for ${rk}/${rn}\n`, exitCode: 1 };
        podName = match.metadata.name;
      } else {
        podName = rn;
      }
    }
    if (typeof this.cluster.getLogs === 'function') {
      const logs = this.cluster.getLogs(podName, ns, {
        container: opts.container,
        previous: opts.previous,
        tail: opts.tail
      });
      if (logs == null) return { stdout: '', stderr: `Error from server (NotFound): pods "${podName}" not found\n`, exitCode: 1 };
      return { stdout: logs.endsWith('\n') || !logs ? logs : logs + '\n', stderr: '', exitCode: 0 };
    }
    return { stdout: '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._kExec = async function (subArgs, opts, ns) {
    if (!subArgs.length) return { stdout: '', stderr: 'error: pod name required\n', exitCode: 1 };
    let targetPod = null;
    const rawTarget = subArgs[0];
    if (rawTarget.includes('/')) {
      const [rk, rn] = rawTarget.split('/');
      const nk = this._normKind(rk);
      if (nk === 'Pod') {
        targetPod = this.cluster.get('Pod', rn, ns);
      } else {
        const pods = this.cluster.get('Pod', undefined, ns) || [];
        targetPod = pods.find((p) => {
          const lbls = (p.metadata && p.metadata.labels) || {};
          return lbls.app === rn || (p.metadata.ownerReferences || []).some((o) => o.name === rn);
        });
      }
    } else {
      targetPod = this.cluster.get('Pod', rawTarget, ns);
    }
    if (!targetPod) return { stdout: '', stderr: `Error from server (NotFound): "${rawTarget}" not found\n`, exitCode: 1 };
    const execCmd = opts.dashDash || subArgs.slice(1);
    if (!execCmd.length) return { stdout: '', stderr: 'error: you must specify at least one command for the container\n', exitCode: 1 };
    const cName = opts.container || (targetPod.spec && targetPod.spec.containers && targetPod.spec.containers[0] && targetPod.spec.containers[0].name);
    return this._execInPod(targetPod, cName, execCmd, ns);
  };

  ShellSession.prototype._kDebug = async function (subArgs, opts, ns) {
    const podName = subArgs[0];
    if (!podName) return { stdout: '', stderr: 'error: pod name required\n', exitCode: 1 };
    const pod = deepClone(this.cluster.get('Pod', podName, ns));
    if (!pod) return { stdout: '', stderr: `Error from server (NotFound): pods "${podName}" not found\n`, exitCode: 1 };

    const ephName = `debugger-${Math.random().toString(36).slice(2, 7)}`;
    pod.spec.ephemeralContainers = pod.spec.ephemeralContainers || [];
    pod.spec.ephemeralContainers.push({
      name: ephName,
      image: opts.image || 'busybox:1.36',
      targetContainerName: opts.extra.target || (pod.spec.containers[0] && pod.spec.containers[0].name),
      command: opts.dashDash || ['sh']
    });
    pod._containerLogs = pod._containerLogs || {};
    const cmdStr = (opts.dashDash || []).join(' ');
    let out = `Targeting container "${opts.extra.target || pod.spec.containers[0].name}".\n`;
    let ephLog = '';
    if (cmdStr.includes('ps')) {
      ephLog = 'PID   USER     TIME  COMMAND\n    1 65535     0:00 /pause\n   12 root      0:00 ps aux\n';
    } else {
      const r = opts.dashDash ? await this._execInPod(pod, ephName, opts.dashDash, ns) : { stdout: '' };
      ephLog = r.stdout || '';
    }
    pod._containerLogs[ephName] = ephLog;
    this.cluster.apply(pod, ns);
    this.cluster.reconcile();
    if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
    return { stdout: out + ephLog, stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._execInPod = async function (pod, containerName, execArgs, ns) {
    const cSpec = ((pod.spec && pod.spec.containers) || []).find((c) => c.name === containerName) || (pod.spec && pod.spec.containers && pod.spec.containers[0]) || {};
    const img = cSpec.image || '';
    if (img.includes('distroless') || img.includes('pause')) {
      return { stdout: '', stderr: `OCI runtime exec failed: exec: "${execArgs[0]}": executable file not found in $PATH: unknown\n`, exitCode: 126 };
    }

    // Handle `sh -c '...'`
    if ((execArgs[0] === 'sh' || execArgs[0] === 'bash') && execArgs[1] === '-c' && execArgs[2] != null) {
      const lines = execArgs[2].split(/;|\n/).map((s) => s.trim()).filter(Boolean);
      let out = '';
      let err = '';
      let code = 0;
      for (const line of lines) {
        const parts = line.split(/\s+/);
        const r = await this._execInPod(pod, containerName, parts, ns);
        out += r.stdout;
        err += r.stderr;
        code = r.exitCode;
      }
      return { stdout: out, stderr: err, exitCode: code };
    }

    const bin = execArgs[0];
    const rest = execArgs.slice(1);

    if (bin === 'id') {
      const pSc = (pod.spec && pod.spec.securityContext) || {};
      const cSc = cSpec.securityContext || {};
      const uid = cSc.runAsUser != null ? cSc.runAsUser : pSc.runAsUser != null ? pSc.runAsUser : img.includes('unprivileged') ? 101 : 0;
      const gid = cSc.runAsGroup != null ? cSc.runAsGroup : pSc.runAsGroup != null ? pSc.runAsGroup : uid;
      const groups = [gid, ...(pSc.supplementalGroups || []), ...(pSc.fsGroup ? [pSc.fsGroup] : [])].filter((v, i, a) => a.indexOf(v) === i);
      return { stdout: `uid=${uid} gid=${gid} groups=${groups.join(',')}\n`, stderr: '', exitCode: 0 };
    }

    if (bin === 'env') {
      const envObj = this._resolvePodEnv(pod, cSpec, ns);
      return { stdout: Object.entries(envObj).map(([k, v]) => `${k}=${v}`).join('\n') + '\n', stderr: '', exitCode: 0 };
    }

    if (bin === 'echo') {
      const envObj = this._resolvePodEnv(pod, cSpec, ns);
      const rendered = rest.map((a) => a.replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (_, k) => envObj[k] || '')).join(' ');
      return { stdout: rendered + '\n', stderr: '', exitCode: 0 };
    }

    if (bin === 'touch') {
      const cSc = cSpec.securityContext || {};
      if (cSc.readOnlyRootFilesystem && rest.some((p) => p.startsWith('/etc') || p.startsWith('/usr'))) {
        return { stdout: '', stderr: `touch: ${rest[0]}: Read-only file system\n`, exitCode: 1 };
      }
      if (typeof this.cluster.setContainerFile === 'function') {
        for (const p of rest) this.cluster.setContainerFile(pod.metadata.name, ns, containerName, p, '');
      } else {
        pod._fs = pod._fs || {};
        for (const p of rest) pod._fs[p] = pod._fs[p] || '';
        this.cluster.apply(pod, ns);
      }
      this.cluster.reconcile();
      if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
      return { stdout: '', stderr: '', exitCode: 0 };
    }

    if (bin === 'cat') {
      const path = rest[0];
      if (!path) return { stdout: '', stderr: '', exitCode: 0 };
      if (path === '/etc/resolv.conf') {
        return { stdout: `search ${ns}.svc.cluster.local svc.cluster.local cluster.local\nnameserver 10.96.0.10\noptions ndots:5\n`, stderr: '', exitCode: 0 };
      }
      const mounted = this._resolvePodMountFile(pod, cSpec, path, ns);
      if (mounted != null) return { stdout: mounted, stderr: '', exitCode: 0 };
      return { stdout: '', stderr: `cat: ${path}: No such file or directory\n`, exitCode: 1 };
    }

    if (bin === 'ls') {
      const path = rest.filter((a) => !a.startsWith('-'))[0] || '/';
      const files = this._listPodMountDir(pod, cSpec, path, ns);
      return { stdout: files.join('\n') + (files.length ? '\n' : ''), stderr: '', exitCode: 0 };
    }

    if (bin === 'grep') {
      const pat = rest.find((a) => !a.startsWith('-')) || '';
      const path = rest.filter((a) => !a.startsWith('-'))[1];
      if (path === '/proc/1/status' && pat === 'CapEff') {
        const caps = (cSpec.securityContext && cSpec.securityContext.capabilities && cSpec.securityContext.capabilities.add) || [];
        return { stdout: `CapEff:\t${caps.length ? '0000000002001000' : '00000000a80425fb'} (${caps.join(',') || 'default'})\n`, stderr: '', exitCode: 0 };
      }
      const txt = path ? (this._resolvePodMountFile(pod, cSpec, path, ns) || '') : '';
      const re = new RegExp(pat);
      const matched = txt.split('\n').filter((l) => re.test(l)).join('\n');
      return { stdout: matched ? matched + '\n' : '', stderr: '', exitCode: matched ? 0 : 1 };
    }

    if (bin === 'wget' || bin === 'curl') {
      const targetUrl = rest.find((a) => !a.startsWith('-')) || '';
      return this._simulateClusterHttp(pod, ns, targetUrl, bin);
    }

    if (bin === 'nslookup') {
      return this._cmdNslookup(rest, ns);
    }

    if (bin === 'nc') {
      const host = rest.filter((a) => !a.startsWith('-'))[0];
      const port = parseInt(rest.filter((a) => !a.startsWith('-'))[1] || '80', 10);
      return this._simulateClusterTcp(pod, ns, host, port);
    }

    return { stdout: `${execArgs.join(' ')} (executed in ${pod.metadata.name})\n`, stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._resolvePodEnv = function (pod, cSpec, ns) {
    const out = { PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', HOSTNAME: pod.metadata.name };
    for (const ef of cSpec.envFrom || []) {
      if (ef.configMapRef) {
        const cm = this.cluster.get('ConfigMap', ef.configMapRef.name, ns);
        if (cm && cm.data) Object.assign(out, cm.data);
      } else if (ef.secretRef) {
        const sec = this.cluster.get('Secret', ef.secretRef.name, ns);
        if (sec && sec.data) {
          for (const [k, v] of Object.entries(sec.data)) out[k] = decodeBase64(v);
        }
      }
    }
    for (const e of cSpec.env || []) {
      if (e.value != null) out[e.name] = e.value;
      else if (e.valueFrom && e.valueFrom.configMapKeyRef) {
        const cm = this.cluster.get('ConfigMap', e.valueFrom.configMapKeyRef.name, ns);
        if (cm && cm.data) out[e.name] = cm.data[e.valueFrom.configMapKeyRef.key] || '';
      } else if (e.valueFrom && e.valueFrom.secretKeyRef) {
        const sec = this.cluster.get('Secret', e.valueFrom.secretKeyRef.name, ns);
        if (sec && sec.data) out[e.name] = decodeBase64(sec.data[e.valueFrom.secretKeyRef.key] || '');
      }
    }
    return out;
  };

  ShellSession.prototype._resolvePodMountFile = function (pod, cSpec, path, ns) {
    if (pod._fs && path in pod._fs) return pod._fs[path];
    for (const vm of cSpec.volumeMounts || []) {
      const mp = vm.mountPath.replace(/\/+$/, '');
      if (path === mp || path.startsWith(mp + '/')) {
        const rel = path === mp ? (vm.subPath || '') : path.slice(mp.length + 1);
        const vol = (pod.spec.volumes || []).find((v) => v.name === vm.name);
        if (!vol) continue;
        if (vol.configMap) {
          const cm = this.cluster.get('ConfigMap', vol.configMap.name, ns);
          if (cm && cm.data && rel in cm.data) return cm.data[rel];
        }
        if (vol.secret) {
          const sec = this.cluster.get('Secret', vol.secret.secretName, ns);
          if (sec && sec.data && rel in sec.data) return decodeBase64(sec.data[rel]);
        }
      }
    }
    return null;
  };

  ShellSession.prototype._listPodMountDir = function (pod, cSpec, path, ns) {
    const mpTarget = path.replace(/\/+$/, '');
    const items = [];
    for (const vm of cSpec.volumeMounts || []) {
      if (vm.mountPath.replace(/\/+$/, '') === mpTarget) {
        const vol = (pod.spec.volumes || []).find((v) => v.name === vm.name);
        if (vol && vol.configMap) {
          const cm = this.cluster.get('ConfigMap', vol.configMap.name, ns);
          if (cm && cm.data) items.push(...Object.keys(cm.data));
        }
        if (vol && vol.secret) {
          const sec = this.cluster.get('Secret', vol.secret.secretName, ns);
          if (sec && sec.data) items.push(...Object.keys(sec.data));
        }
      }
    }
    return items;
  };

  ShellSession.prototype._simulateClusterHttp = function (fromPod, fromNs, urlStr, tool) {
    const cleaned = urlStr.replace(/^https?:\/\//, '');
    const hostPort = cleaned.split('/')[0];
    const [host, portStr] = hostPort.split(':');
    const port = parseInt(portStr || '80', 10);

    if (host === 'localhost' || host === '127.0.0.1') {
      return { stdout: '<!DOCTYPE html><html><head><title>Welcome to nginx!</title></head><body><h1>Welcome to nginx!</h1></body></html>\n', stderr: '', exitCode: 0 };
    }

    const parts = host.split('.');
    const svcName = parts[0];
    const targetNs = parts.length >= 2 && parts[1] !== 'svc' ? parts[1] : fromNs;
    const svc = this.cluster.get('Service', svcName, targetNs);
    if (!svc) {
      return { stdout: '', stderr: `${tool}: bad address '${host}'\n`, exitCode: 1 };
    }

    // Check NetworkPolicy if cluster provides canConnect
    if (typeof this.cluster.canConnect === 'function') {
      const connRes = this.cluster.canConnect(fromPod || fromNs, svc, port);
      const allowed = typeof connRes === 'object' && connRes !== null ? connRes.allowed !== false : Boolean(connRes);
      if (!allowed) {
        const reason = (connRes && connRes.reason) || 'blocked by NetworkPolicy';
        return { stdout: '', stderr: `${tool}: download timed out (${reason})\n`, exitCode: 1 };
      }
    }

    // Check EndpointSlice ready addresses
    const slices = (this.cluster.get('EndpointSlice', undefined, targetNs) || []).filter(
      (es) => es.metadata && es.metadata.labels && es.metadata.labels['kubernetes.io/service-name'] === svcName
    );
    const hasReady = slices.some((s) => (s.endpoints || []).some((e) => !e.conditions || e.conditions.ready !== false));
    if (!hasReady) {
      return { stdout: '', stderr: `${tool}: can't connect to remote host: Connection refused (no ready endpoints)\n`, exitCode: 1 };
    }

    return { stdout: '<!DOCTYPE html>\n<html>\n<head>\n<title>Welcome to nginx!</title>\n</head>\n<body><h1>Welcome to nginx!</h1></body>\n</html>\n', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._simulateClusterTcp = function (fromPod, fromNs, host, port) {
    if (!host) return { stdout: '', stderr: 'nc: missing host\n', exitCode: 1 };
    const svcName = host.split('.')[0];
    const targetNs = host.split('.')[1] && host.split('.')[1] !== 'svc' ? host.split('.')[1] : fromNs;
    const svc = this.cluster.get('Service', svcName, targetNs);
    if (!svc) return { stdout: '', stderr: `nc: bad address '${host}'\n`, exitCode: 1 };
    if (typeof this.cluster.canConnect === 'function') {
      const connRes = this.cluster.canConnect(fromPod || fromNs, svc, port);
      const allowed = typeof connRes === 'object' && connRes !== null ? connRes.allowed !== false : Boolean(connRes);
      if (!allowed) {
        return { stdout: '', stderr: `nc: ${host} (${svc.spec.clusterIP}:${port}): Operation timed out\n`, exitCode: 1 };
      }
    }
    return { stdout: `Connection to ${host} ${port} port [tcp/*] succeeded!\n`, stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._kTop = function (subArgs, opts, ns) {
    const kind = (subArgs[0] || 'pod').toLowerCase();
    if (kind === 'node' || kind === 'nodes') {
      const nodes = this.cluster.get('Node') || [];
      const rows = nodes.map((n) => [n.metadata.name, '180m', '9%', '940Mi', '31%']);
      return { stdout: formatTable(['NAME', 'CPU(cores)', 'CPU%', 'MEMORY(bytes)', 'MEMORY%'], rows, opts.noHeaders) + '\n', stderr: '', exitCode: 0 };
    }
    let pods = this.cluster.get('Pod', undefined, opts.allNamespaces ? '*' : ns) || [];
    pods = this._filterItems(pods, opts).filter((p) => !p.status || p.status.phase === 'Running');
    const metrics = pods.map((p, idx) => {
      const limMem = p.spec && p.spec.containers && p.spec.containers[0] && p.spec.containers[0].resources && p.spec.containers[0].resources.limits && p.spec.containers[0].resources.limits.memory;
      const memMi = limMem ? Math.max(8, Math.round(parseMemMi(limMem) * 0.4)) : 12 + ((idx * 7) % 45);
      const cpuM = 2 + ((idx * 5) % 30);
      return { pod: p, cpuM, memMi };
    });
    if (opts.sortBy === 'memory') metrics.sort((a, b) => b.memMi - a.memMi);
    else if (opts.sortBy === 'cpu') metrics.sort((a, b) => b.cpuM - a.cpuM);
    const headers = opts.allNamespaces ? ['NAMESPACE', 'NAME', 'CPU(cores)', 'MEMORY(bytes)'] : ['NAME', 'CPU(cores)', 'MEMORY(bytes)'];
    const rows = metrics.map((m) => opts.allNamespaces ? [m.pod.metadata.namespace || 'default', m.pod.metadata.name, `${m.cpuM}m`, `${m.memMi}Mi`] : [m.pod.metadata.name, `${m.cpuM}m`, `${m.memMi}Mi`]);
    return { stdout: formatTable(headers, rows, opts.noHeaders) + '\n', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._kWait = function (subArgs, opts, ns) {
    const { kind: rawKind, name } = this._resolveTarget(subArgs);
    if (!rawKind || !name) return { stdout: '', stderr: 'error: resource must be specified\n', exitCode: 1 };
    const kind = this._normKind(rawKind);
    this.cluster.reconcile();
    const obj = this.cluster.get(kind, name, ns);
    if (!obj) return { stdout: '', stderr: `Error from server (NotFound): ${kind.toLowerCase()} "${name}" not found\n`, exitCode: 1 };
    return { stdout: `${kind.toLowerCase()}/${name} condition met\n`, stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._kApiResources = function (opts) {
    const table = (CKAD.k8s && CKAD.k8s.API_RESOURCES) || (this.cluster && this.cluster.API_RESOURCES) || [];
    const rows = table.map((r) => [
      r.plural || r.kind.toLowerCase() + 's',
      (r.shortNames || []).join(','),
      r.apiVersion || 'v1',
      String(r.namespaced !== false),
      r.kind
    ]);
    return { stdout: formatTable(['NAME', 'SHORTNAMES', 'APIVERSION', 'NAMESPACED', 'KIND'], rows, opts.noHeaders) + '\n', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._kApiVersions = function () {
    const versions = [
      'admissionregistration.k8s.io/v1',
      'apiextensions.k8s.io/v1',
      'apps/v1',
      'authentication.k8s.io/v1',
      'authorization.k8s.io/v1',
      'autoscaling/v2',
      'batch/v1',
      'coordination.k8s.io/v1',
      'crd.projectcalico.org/v1',
      'discovery.k8s.io/v1',
      'events.k8s.io/v1',
      'gateway.networking.k8s.io/v1',
      'networking.k8s.io/v1',
      'policy/v1',
      'rbac.authorization.k8s.io/v1',
      'scheduling.k8s.io/v1',
      'storage.k8s.io/v1',
      'v1'
    ];
    return { stdout: versions.join('\n') + '\n', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._kExplain = function (subArgs, opts) {
    const path = subArgs[0];
    if (!path) return { stdout: '', stderr: 'error: you must specify the type of resource to explain\n', exitCode: 1 };
    if (typeof this.cluster.explain === 'function') {
      const txt = this.cluster.explain(path, { recursive: opts.recursive });
      if (txt) return { stdout: txt.endsWith('\n') ? txt : txt + '\n', stderr: '', exitCode: 0 };
    }
    return {
      stdout: `KIND:       ${path.split('.')[0]}\nVERSION:    v1\n\nFIELD: ${path}\nDESCRIPTION:\n    Simulated Kubernetes API field documentation for ${path}.\n`,
      stderr: '',
      exitCode: 0
    };
  };

  ShellSession.prototype._kAuth = function (subArgs, opts, ns) {
    if (subArgs[0] !== 'can-i') return { stdout: '', stderr: 'error: unknown auth subcommand\n', exitCode: 1 };
    const verb = subArgs[1];
    const resource = (subArgs[2] || '').split('.')[0];
    if (!verb || !resource) return { stdout: '', stderr: 'error: usage: kubectl auth can-i VERB RESOURCE\n', exitCode: 1 };
    const subject = opts.asUser || 'system:admin';
    let allowed = true;
    if (opts.asUser && typeof this.cluster.canI === 'function') {
      allowed = this.cluster.canI(subject, verb, resource, opts.allNamespaces ? '*' : ns);
    }
    return { stdout: (allowed ? 'yes' : 'no') + '\n', stderr: '', exitCode: allowed ? 0 : 1 };
  };

  ShellSession.prototype._renderKustomize = function (dirArg) {
    const yaml = getYaml();
    const dir = this.resolvePath(dirArg);
    const kFile = this.cluster.vfs.exists(dir + '/kustomization.yaml')
      ? dir + '/kustomization.yaml'
      : this.cluster.vfs.exists(dir + '/kustomization.yml')
      ? dir + '/kustomization.yml'
      : null;
    if (!kFile) return { err: `error: unable to find kustomization.yaml in '${dirArg}'\n` };

    let kust;
    try {
      kust = yaml.parse(this.cluster.vfs.readFile(kFile) || '');
    } catch (e) {
      return { err: `error: invalid kustomization.yaml: ${e.message}\n` };
    }

    let docs = [];
    for (const resRef of kust.resources || []) {
      const target = this.cluster.vfs.resolve ? this.cluster.vfs.resolve(resRef, dir) : dir + '/' + resRef;
      if (this.cluster.vfs.isDir && this.cluster.vfs.isDir(target)) {
        const sub = this._renderKustomize(target);
        if (sub.err) return sub;
        docs.push(...sub.docs);
      } else if (this.cluster.vfs.exists(target)) {
        const parsed = yaml.parseAll(this.cluster.vfs.readFile(target) || '');
        docs.push(...parsed.filter(Boolean));
      } else {
        return { err: `error: resource '${resRef}' not found\n` };
      }
    }

    // ConfigMapGenerator
    for (const cmg of kust.configMapGenerator || []) {
      const data = {};
      for (const lit of cmg.literals || []) {
        const eq = lit.indexOf('=');
        if (eq > 0) data[lit.slice(0, eq)] = lit.slice(eq + 1);
      }
      for (const f of cmg.files || []) {
        const fp = this.cluster.vfs.resolve ? this.cluster.vfs.resolve(f, dir) : dir + '/' + f;
        if (this.cluster.vfs.exists(fp)) data[f.split('/').pop()] = this.cluster.vfs.readFile(fp) || '';
      }
      docs.push({
        apiVersion: 'v1',
        kind: 'ConfigMap',
        metadata: { name: `${cmg.name}${cmg.options && cmg.options.disableNameSuffixHash ? '' : '-k8d4f2'}` },
        data
      });
    }

    // Transform docs
    for (const d of docs) {
      d.metadata = d.metadata || {};
      if (kust.namespace && this._isNamespacedKind(d.kind)) {
        d.metadata.namespace = kust.namespace;
      }
      if (kust.namePrefix) d.metadata.name = kust.namePrefix + d.metadata.name;
      if (kust.nameSuffix) d.metadata.name = d.metadata.name + kust.nameSuffix;
      const lbls = kust.commonLabels || {};
      if (Object.keys(lbls).length) {
        d.metadata.labels = Object.assign({}, d.metadata.labels || {}, lbls);
        if (d.spec && d.spec.template) {
          d.spec.template.metadata = d.spec.template.metadata || {};
          d.spec.template.metadata.labels = Object.assign({}, d.spec.template.metadata.labels || {}, lbls);
        }
      }
      if (Array.isArray(kust.images) && d.spec) {
        const cs = (d.spec.template && d.spec.template.spec && d.spec.template.spec.containers) || d.spec.containers || [];
        for (const c of cs) {
          for (const im of kust.images) {
            const curRepo = (c.image || '').split(':')[0];
            if (curRepo === im.name || c.image === im.name) {
              const newRepo = im.newName || curRepo;
              const newTag = im.newTag || (c.image.includes(':') ? c.image.split(':')[1] : 'latest');
              c.image = `${newRepo}:${newTag}`;
            }
          }
        }
      }
      if (Array.isArray(kust.replicas) && d.kind === 'Deployment') {
        for (const rep of kust.replicas) {
          if (rep.name === d.metadata.name || (kust.namePrefix && kust.namePrefix + rep.name === d.metadata.name)) {
            d.spec.replicas = rep.count;
          }
        }
      }
    }

    // Apply strategic patches
    for (const p of kust.patches || []) {
      const pFile = p.path ? (this.cluster.vfs.resolve ? this.cluster.vfs.resolve(p.path, dir) : dir + '/' + p.path) : null;
      const pContent = p.patch || (pFile && this.cluster.vfs.exists(pFile) ? this.cluster.vfs.readFile(pFile) : null);
      if (!pContent) continue;
      try {
        const pObj = yaml.parse(pContent);
        for (const d of docs) {
          const matchesKind = !pObj.kind || pObj.kind === d.kind;
          const matchesName = !pObj.metadata || !pObj.metadata.name || d.metadata.name === pObj.metadata.name || (kust.namePrefix && d.metadata.name === kust.namePrefix + pObj.metadata.name);
          if (matchesKind && matchesName && pObj.spec) {
            d.spec = Object.assign({}, d.spec || {}, pObj.spec);
          }
        }
      } catch (_) {}
    }

    return { docs };
  };

  ShellSession.prototype._kKustomize = function (dirArg) {
    const { docs, err } = this._renderKustomize(dirArg);
    if (err) return { stdout: '', stderr: err, exitCode: 1 };
    const yaml = getYaml();
    return { stdout: docs.map((d) => yaml.dump(d).trimEnd()).join('\n---\n') + '\n', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._kConfig = function (subArgs, opts) {
    const action = subArgs[0];
    if (action === 'current-context') {
      return { stdout: this.currentContext + '\n', stderr: '', exitCode: 0 };
    }
    if (action === 'get-contexts') {
      const rows = [['*', this.currentContext, 'ckad-cluster', 'kubernetes-admin', this.getNamespace()]];
      return { stdout: formatTable(['CURRENT', 'NAME', 'CLUSTER', 'AUTHINFO', 'NAMESPACE'], rows, opts.noHeaders) + '\n', stderr: '', exitCode: 0 };
    }
    if (action === 'use-context') {
      if (!subArgs[1]) return { stdout: '', stderr: 'error: context name required\n', exitCode: 1 };
      this.currentContext = subArgs[1];
      return { stdout: `Switched to context "${this.currentContext}".\n`, stderr: '', exitCode: 0 };
    }
    if (action === 'set-context') {
      if (opts.ns) this.setNamespace(opts.ns);
      return { stdout: `Context "${this.currentContext}" modified.\n`, stderr: '', exitCode: 0 };
    }
    if (action === 'view') {
      return { stdout: `apiVersion: v1\nkind: Config\ncurrent-context: ${this.currentContext}\ncontexts:\n- context:\n    cluster: ckad-cluster\n    namespace: ${this.getNamespace()}\n    user: kubernetes-admin\n  name: ${this.currentContext}\n`, stderr: '', exitCode: 0 };
    }
    return { stdout: '', stderr: `error: unknown config subcommand "${action}"\n`, exitCode: 1 };
  };

  ShellSession.prototype._kPortForward = function (subArgs, opts, ns) {
    const target = subArgs[0];
    const ports = subArgs[1] || '8080:80';
    if (!target) return { stdout: '', stderr: 'error: target required\n', exitCode: 1 };
    const [localPort, remotePort] = ports.split(':');
    this.portForwards.push({ target, ns, localPort: parseInt(localPort, 10), remotePort: parseInt(remotePort || localPort, 10) });
    return { stdout: `Forwarding from 127.0.0.1:${localPort} -> ${remotePort || localPort}\n(Running in simulated background)\n`, stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._kCp = function (subArgs, opts, ns) {
    if (subArgs.length < 2) return { stdout: '', stderr: 'error: source and destination required\n', exitCode: 1 };
    const [src, dst] = subArgs;
    if (src.includes(':')) {
      const [, podFile] = src.split(':');
      this._writeVfs(this.resolvePath(dst), `copied from ${src} (${podFile})\n`);
    } else {
      const p = this.resolvePath(src);
      if (!this.cluster.vfs.exists(p)) return { stdout: '', stderr: `error: ${src}: no such file\n`, exitCode: 1 };
    }
    return { stdout: '', stderr: '', exitCode: 0 };
  };

  // ==================== HELM ====================

  ShellSession.prototype._helm = function (rawArgs) {
    let ns = this.getNamespace();
    let allNs = false;
    let createNs = false;
    let version = null;
    let reuseValues = false;
    let failed = false;
    let pending = false;
    let shortOut = false;
    const sets = [];
    const valueFiles = [];
    const pos = [];

    for (let i = 0; i < rawArgs.length; i++) {
      const a = rawArgs[i];
      if ((a === '-n' || a === '--namespace') && i + 1 < rawArgs.length) { ns = rawArgs[++i]; continue; }
      if (a === '-A' || a === '--all-namespaces') { allNs = true; continue; }
      if (a === '--create-namespace') { createNs = true; continue; }
      if (a === '--reuse-values') { reuseValues = true; continue; }
      if (a === '--failed') { failed = true; continue; }
      if (a === '--pending') { pending = true; continue; }
      if (a === '-q' || a === '--short') { shortOut = true; continue; }
      if (a === '-a' || a === '--all' || a === '--install') { continue; }
      if (a === '--version' && i + 1 < rawArgs.length) { version = rawArgs[++i]; continue; }
      if (a === '--set' && i + 1 < rawArgs.length) { sets.push(rawArgs[++i]); continue; }
      if ((a === '-f' || a === '--values') && i + 1 < rawArgs.length) { valueFiles.push(rawArgs[++i]); continue; }
      pos.push(a);
    }

    const helm = this.cluster.helm || { repos: new Map(), releases: new Map() };
    const sub = pos[0];
    if (!sub) return { stdout: 'Helm package manager for Kubernetes.\n', stderr: '', exitCode: 0 };

    try {
      if (sub === 'repo') {
        const act = pos[1];
        if (act === 'add') {
          const name = pos[2];
          const url = pos[3] || '';
          if (typeof helm.addRepo === 'function') helm.addRepo(name, url);
          else helm.repos.set(name, { name, url, updatedAt: new Date().toISOString() });
          return { stdout: `"${name}" has been added to your repositories\n`, stderr: '', exitCode: 0 };
        }
        if (act === 'update') {
          if (typeof helm.updateRepos === 'function') helm.updateRepos();
          const names = pos.slice(2).length ? pos.slice(2) : Array.from(helm.repos.keys());
          const out = names.map((n) => `...Successfully got an update from the "${n}" chart repository\n`).join('');
          return { stdout: out + 'Update Complete. ⎈Happy Helming!⎈\n', stderr: '', exitCode: 0 };
        }
        if (act === 'list') {
          const rows = Array.from(helm.repos.values()).map((r) => [r.name, r.url]);
          if (!rows.length) return { stdout: '', stderr: 'Error: no repositories to show\n', exitCode: 1 };
          return { stdout: formatTable(['NAME', 'URL'], rows) + '\n', stderr: '', exitCode: 0 };
        }
      }

      if (sub === 'search' && pos[1] === 'repo') {
        const term = pos[2] || '';
        const matches = typeof helm.searchRepo === 'function'
          ? helm.searchRepo(term)
          : [];
        const rows = matches.map((c) => [c.name, c.chartVersion || c.version, c.appVersion, c.description || c.desc]);
        return { stdout: formatTable(['NAME', 'CHART VERSION', 'APP VERSION', 'DESCRIPTION'], rows) + '\n', stderr: '', exitCode: 0 };
      }

      if (sub === 'show' && pos[1] === 'values') {
        const chart = pos[2] || 'podinfo/podinfo';
        if (typeof helm.showValues === 'function') {
          const valYaml = helm.showValues(chart);
          if (valYaml == null) return { stdout: '', stderr: `Error: chart "${chart}" not found\n`, exitCode: 1 };
          return { stdout: valYaml.endsWith('\n') ? valYaml : valYaml + '\n', stderr: '', exitCode: 0 };
        }
        return { stdout: this._defaultHelmValuesYaml(chart), stderr: '', exitCode: 0 };
      }

      if (sub === 'template') {
        const rel = pos[1] || 'release';
        const chart = pos[2] || 'podinfo/podinfo';
        const vals = this._mergeHelmValues({}, sets, valueFiles);
        if (typeof helm.template === 'function') {
          return { stdout: helm.template(rel, chart, { namespace: ns, values: vals }), stderr: '', exitCode: 0 };
        }
        const objs = this._buildHelmManifests(rel, ns, chart, vals);
        return { stdout: objs.map((o) => getYaml().dump(o).trimEnd()).join('\n---\n') + '\n', stderr: '', exitCode: 0 };
      }

      if (sub === 'install' || sub === 'upgrade') {
        const rel = pos[1];
        const chart = pos[2];
        if (!rel || !chart) return { stdout: '', stderr: `Error: release name and chart required\n`, exitCode: 1 };
        const vals = this._mergeHelmValues({}, sets, valueFiles);
        if (typeof helm[sub] === 'function') {
          const entry = helm[sub](rel, chart, {
            namespace: ns,
            createNamespace: createNs,
            version,
            reuseValues,
            install: rawArgs.includes('--install'),
            values: vals
          });
          return {
            stdout: `NAME: ${entry.name}\nLAST DEPLOYED: ${new Date().toUTCString()}\nNAMESPACE: ${entry.namespace}\nSTATUS: ${entry.status}\nREVISION: ${entry.revision}\n`,
            stderr: '',
            exitCode: 0
          };
        }
      }

      if (sub === 'uninstall') {
        const rel = pos[1];
        if (!rel) return { stdout: '', stderr: 'Error: release name required\n', exitCode: 1 };
        if (typeof helm.uninstall === 'function') {
          helm.uninstall(rel, { namespace: ns });
          return { stdout: `release "${rel}" uninstalled\n`, stderr: '', exitCode: 0 };
        }
      }

      if (sub === 'list' || sub === 'ls') {
        const rels = typeof helm.list === 'function'
          ? helm.list({ namespace: ns, allNamespaces: allNs, failed, pending })
          : Array.from(helm.releases.values());
        if (shortOut) return { stdout: rels.map((r) => r.name).join('\n') + (rels.length ? '\n' : ''), stderr: '', exitCode: 0 };
        const rows = rels.map((r) => [r.name, r.namespace, String(r.revision), (r.updated || new Date().toISOString()).slice(0, 19) + 'Z', r.status, r.chart, r.appVersion || '1.0.0']);
        return { stdout: formatTable(['NAME', 'NAMESPACE', 'REVISION', 'UPDATED', 'STATUS', 'CHART', 'APP VERSION'], rows) + '\n', stderr: '', exitCode: 0 };
      }

      if (sub === 'history') {
        const rel = pos[1];
        const hist = typeof helm.history === 'function' ? helm.history(rel, { namespace: ns }) : [];
        const rows = hist.map((h) => [String(h.revision), h.updated, h.status, h.chart, h.appVersion, h.description]);
        return { stdout: formatTable(['REVISION', 'UPDATED', 'STATUS', 'CHART', 'APP VERSION', 'DESCRIPTION'], rows) + '\n', stderr: '', exitCode: 0 };
      }

      if (sub === 'rollback') {
        const rel = pos[1];
        const targetRev = pos[2] ? parseInt(pos[2], 10) : undefined;
        if (typeof helm.rollback === 'function') {
          helm.rollback(rel, targetRev, { namespace: ns });
          return { stdout: `Rollback was a success! Happy Helming!\n`, stderr: '', exitCode: 0 };
        }
      }

      if (sub === 'get' && pos[1] === 'values') {
        const rel = pos[2];
        if (typeof helm.getValues === 'function') {
          const vals = helm.getValues(rel, { namespace: ns, all: rawArgs.includes('--all') || rawArgs.includes('-a') });
          return { stdout: `USER-SUPPLIED VALUES:\n` + getYaml().dump(vals || {}), stderr: '', exitCode: 0 };
        }
      }
    } catch (e) {
      return { stdout: '', stderr: `Error: ${e.message}\n`, exitCode: 1 };
    }

    return { stdout: '', stderr: `Error: unknown helm command "${sub}"\n`, exitCode: 1 };
  };

  ShellSession.prototype._defaultHelmValuesYaml = function (chart) {
    if (chart.includes('ingress-nginx')) {
      return 'controller:\n  kind: Deployment\n  replicaCount: 1\n  service:\n    type: LoadBalancer\n';
    }
    return 'replicaCount: 1\nimage:\n  repository: ghcr.io/stefanprodan/podinfo\n  tag: 6.17.0\nservice:\n  type: ClusterIP\n  externalPort: 9898\nui:\n  message: ""\nredis:\n  enabled: false\n';
  };

  ShellSession.prototype._mergeHelmValues = function (base, sets, files) {
    const res = deepClone(base || {});
    for (const f of files) {
      const p = this.resolvePath(f);
      if (this.cluster.vfs.exists(p)) {
        try {
          Object.assign(res, getYaml().parse(this.cluster.vfs.readFile(p) || '') || {});
        } catch (_) {}
      }
    }
    for (const s of sets) {
      for (const part of parseCsvList(s)) {
        const eq = part.indexOf('=');
        if (eq <= 0) continue;
        const path = part.slice(0, eq).split('.');
        let rawVal = part.slice(eq + 1);
        let val = rawVal;
        if (rawVal === 'true') val = true;
        else if (rawVal === 'false') val = false;
        else if (/^\d+$/.test(rawVal)) val = parseInt(rawVal, 10);
        let cur = res;
        for (let i = 0; i < path.length - 1; i++) {
          if (typeof cur[path[i]] !== 'object' || cur[path[i]] == null) cur[path[i]] = {};
          cur = cur[path[i]];
        }
        cur[path[path.length - 1]] = val;
      }
    }
    return res;
  };

  ShellSession.prototype._buildHelmManifests = function (rel, ns, chart, vals) {
    const isIng = chart.includes('ingress-nginx');
    const kind = isIng && vals.controller && vals.controller.kind === 'DaemonSet' ? 'DaemonSet' : 'Deployment';
    const replicas = vals.replicaCount != null ? vals.replicaCount : 1;
    const appName = isIng ? 'ingress-nginx-controller' : rel;
    const img = isIng
      ? 'registry.k8s.io/ingress-nginx/controller:v1.12.0'
      : `${(vals.image && vals.image.repository) || 'ghcr.io/stefanprodan/podinfo'}:${(vals.image && vals.image.tag) || '6.17.0'}`;
    const port = isIng ? 80 : (vals.service && vals.service.externalPort) || 9898;
    const workload = {
      apiVersion: 'apps/v1',
      kind,
      metadata: { name: appName, namespace: ns, labels: { 'app.kubernetes.io/instance': rel, app: appName } },
      spec: {
        selector: { matchLabels: { app: appName } },
        template: {
          metadata: { labels: { app: appName } },
          spec: { containers: [{ name: appName, image: img, ports: [{ containerPort: port }] }] }
        }
      }
    };
    if (kind === 'Deployment') workload.spec.replicas = replicas;
    const svc = {
      apiVersion: 'v1',
      kind: 'Service',
      metadata: { name: appName, namespace: ns, labels: { 'app.kubernetes.io/instance': rel } },
      spec: {
        type: (vals.service && vals.service.type) || 'ClusterIP',
        selector: { app: appName },
        ports: [{ port, targetPort: port, protocol: 'TCP' }]
      }
    };
    const out = [workload, svc];
    if (isIng) {
      out.push({ apiVersion: 'networking.k8s.io/v1', kind: 'IngressClass', metadata: { name: 'nginx' }, spec: { controller: 'k8s.io/ingress-nginx' } });
    }
    return out;
  };

  // ==================== DOCKER / PODMAN ====================

  ShellSession.prototype._docker = function (bin, rawArgs) {
    const sub = rawArgs[0];
    const docker = this.cluster.docker;
    if (!sub || !docker) return { stdout: `${bin}: container runtime\n`, stderr: '', exitCode: 0 };

    if (sub === 'build') {
      let tag = 'latest';
      let dirArg = '.';
      for (let i = 1; i < rawArgs.length; i++) {
        if ((rawArgs[i] === '-t' || rawArgs[i] === '--tag') && i + 1 < rawArgs.length) tag = rawArgs[++i];
        else if (rawArgs[i] === '-f' && i + 1 < rawArgs.length) i++;
        else if (!rawArgs[i].startsWith('-')) dirArg = rawArgs[i];
      }
      const dir = this.resolvePath(dirArg);
      const res = docker.build(dir, tag);
      if (res && res.error) return { stdout: '', stderr: res.error + '\n', exitCode: 1 };
      if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
      return { stdout: `Successfully built ${(res && res.id) || 'sha256:sim'}\nSuccessfully tagged ${tag}\n`, stderr: '', exitCode: 0 };
    }

    if (sub === 'images') {
      const rows = [];
      for (const [ref, img] of docker.images.entries()) {
        rows.push([img.repo || ref.split(':')[0], img.tag || ref.split(':')[1] || 'latest', (img.id || 'abcdef123456').slice(0, 12), '1 minute ago', img.size || '128MB']);
      }
      return { stdout: formatTable(['REPOSITORY', 'TAG', 'IMAGE ID', 'CREATED', 'SIZE'], rows) + '\n', stderr: '', exitCode: 0 };
    }

    if (sub === 'tag') {
      const [src, dst] = rawArgs.slice(1);
      if (!src || !dst) return { stdout: '', stderr: `Error: "${bin} tag" requires exactly 2 arguments.\n`, exitCode: 1 };
      const res = docker.tag(src, dst);
      if (!res || res.ok === false) return { stdout: '', stderr: ((res && res.error) || `Error response from daemon: No such image: ${src}`) + '\n', exitCode: 1 };
      return { stdout: '', stderr: '', exitCode: 0 };
    }

    if (sub === 'save') {
      let outPath = null;
      let imgRef = null;
      for (let i = 1; i < rawArgs.length; i++) {
        if ((rawArgs[i] === '-o' || rawArgs[i] === '--output') && i + 1 < rawArgs.length) outPath = rawArgs[++i];
        else if (!rawArgs[i].startsWith('-')) imgRef = rawArgs[i];
      }
      if (!outPath || !imgRef) return { stdout: '', stderr: `usage: ${bin} save -o <path> <image>\n`, exitCode: 1 };
      const absOut = this.resolvePath(outPath);
      const res = docker.save(absOut, imgRef);
      if (!res || res.ok === false) return { stdout: '', stderr: ((res && res.error) || `Error response from daemon: No such image: ${imgRef}`) + '\n', exitCode: 1 };
      if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
      return { stdout: '', stderr: '', exitCode: 0 };
    }

    if (sub === 'push') {
      const imgRef = rawArgs.slice(1).find((a) => !a.startsWith('-'));
      if (!imgRef) return { stdout: '', stderr: `usage: ${bin} push <image>\n`, exitCode: 1 };
      const res = docker.push(imgRef);
      if (!res || res.ok === false) return { stdout: '', stderr: ((res && res.error) || `An image does not exist locally with the tag: ${imgRef}`) + '\n', exitCode: 1 };
      return { stdout: `The push refers to repository [${imgRef}]\nlatest: digest: ${(res && res.digest) || 'sha256:ckadsim1234567890'} size: 1204\n`, stderr: '', exitCode: 0 };
    }

    if (sub === 'run') {
      let name = null;
      let detach = false;
      let imgRef = null;
      const cmd = [];
      for (let i = 1; i < rawArgs.length; i++) {
        const a = rawArgs[i];
        if (!imgRef) {
          if (a === '-d' || a === '--detach') detach = true;
          else if (a === '--name' && i + 1 < rawArgs.length) name = rawArgs[++i];
          else if ((a === '-p' || a === '--publish' || a === '-e') && i + 1 < rawArgs.length) i++;
          else if (!a.startsWith('-')) imgRef = a;
        } else {
          cmd.push(a);
        }
      }
      if (!imgRef) return { stdout: '', stderr: `${bin}: image required\n`, exitCode: 1 };
      const res = docker.run({ name: name || 'c-' + Math.random().toString(36).slice(2, 7), image: imgRef, detach, cmd });
      if (res && res.error) return { stdout: '', stderr: res.error + '\n', exitCode: 1 };
      return { stdout: detach ? `${(res && res.id) || 'cid12345'}\n` : (res && res.output) || '', stderr: '', exitCode: 0 };
    }

    if (sub === 'exec') {
      const clean = rawArgs.slice(1).filter((a) => a !== '-it' && a !== '-i' && a !== '-t');
      const cName = clean[0];
      const cmd = clean.slice(1);
      const res = docker.exec(cName, cmd);
      if (res && res.error) return { stdout: '', stderr: res.error + '\n', exitCode: 1 };
      return { stdout: (res && res.stdout) || '', stderr: (res && res.stderr) || '', exitCode: (res && res.exitCode) || 0 };
    }

    if (sub === 'rm') {
      const targets = rawArgs.slice(1).filter((a) => !a.startsWith('-'));
      for (const t of targets) docker.rm(t);
      return { stdout: targets.map((t) => t + '\n').join(''), stderr: '', exitCode: 0 };
    }

    if (sub === 'ps') {
      const rows = [];
      for (const [name, c] of docker.containers.entries()) {
        rows.push([(c.id || 'abc123').slice(0, 12), c.image, (c.cmd || []).join(' ') || '"/bin/sh"', 'Up 10 seconds', '', name]);
      }
      return { stdout: formatTable(['CONTAINER ID', 'IMAGE', 'COMMAND', 'STATUS', 'PORTS', 'NAMES'], rows) + '\n', stderr: '', exitCode: 0 };
    }

    return { stdout: '', stderr: `${bin}: '${sub}' is not a ${bin} command.\n`, exitCode: 1 };
  };

  // ==================== MINIKUBE & NETWORK ====================

  ShellSession.prototype._minikube = async function (args) {
    const sub = args[0];
    if (sub === 'ssh') {
      const dd = args.indexOf('--');
      const remoteArgs = dd !== -1 ? args.slice(dd + 1) : args.slice(1);
      const cmdStr = remoteArgs.join(' ');
      if (cmdStr.includes('mkdir')) {
        const m = cmdStr.match(/mkdir(?:\s+-p)?\s+(\S+)/);
        if (m) this.cluster.vfs.mkdir(m[1]);
        return { stdout: '', stderr: '', exitCode: 0 };
      }
      if (cmdStr.includes('curl')) {
        const urlMatch = cmdStr.match(/(https?:\/\/[^\s'"]+|localhost:\d+[^\s'"]*)/);
        const url = urlMatch ? urlMatch[1] : 'localhost:30080';
        return this._cmdCurl([url]);
      }
      return { stdout: '', stderr: '', exitCode: 0 };
    }
    if (sub === 'image' && args[1] === 'load') {
      const img = args[2];
      if (!img) return { stdout: '', stderr: 'error: image name required\n', exitCode: 1 };
      return { stdout: `Loaded image ${img} into ckad cluster nodes (ckad, ckad-m02)\n`, stderr: '', exitCode: 0 };
    }
    if (sub === 'service') {
      const svcName = args[1];
      if (args.includes('--url')) {
        return { stdout: `http://127.0.0.1:32000\n`, stderr: '', exitCode: 0 };
      }
      return { stdout: `Opening service ${svcName}...\n`, stderr: '', exitCode: 0 };
    }
    if (sub === 'status') {
      return { stdout: 'ckad\ntype: Control Plane\nhost: Running\nkubelet: Running\napiserver: Running\nkubeconfig: Configured\n', stderr: '', exitCode: 0 };
    }
    return { stdout: 'minikube v1.37.0 simulated\n', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdCurl = function (args) {
    const url = args.find((a) => !a.startsWith('-')) || '';
    const repo = this.env.repo || 'localhost:5000';
    if (url.includes(repo) && url.includes('/v2/_catalog')) {
      const repos = this.cluster.docker && this.cluster.docker.registry ? Array.from(this.cluster.docker.registry.keys()) : [];
      return { stdout: JSON.stringify({ repositories: repos }) + '\n', stderr: '', exitCode: 0 };
    }
    const m = url.match(/localhost:(\d+)/) || url.match(/127\.0\.0\.1:(\d+)/);
    if (m) {
      const port = parseInt(m[1], 10);
      const svcs = this.cluster.get('Service', undefined, '*') || [];
      const matchingSvc = svcs.find((s) => (s.spec.ports || []).some((p) => p.nodePort === port || p.port === port));
      const pf = this.portForwards.find((p) => p.localPort === port);
      if (matchingSvc || pf || port === 80) {
        return { stdout: '<!DOCTYPE html>\n<html>\n<head>\n<title>Welcome to nginx!</title>\n</head>\n<body><h1>Welcome to nginx!</h1></body>\n</html>\n', stderr: '', exitCode: 0 };
      }
      return { stdout: '', stderr: `curl: (7) Failed to connect to localhost port ${port}: Connection refused\n`, exitCode: 7 };
    }
    return this._simulateClusterHttp(null, this.getNamespace(), url, 'curl');
  };

  ShellSession.prototype._cmdWget = function (args) {
    const url = args.find((a) => !a.startsWith('-')) || '';
    return this._simulateClusterHttp(null, this.getNamespace(), url, 'wget');
  };

  ShellSession.prototype._cmdNslookup = function (args, overrideNs) {
    const host = args.find((a) => !a.startsWith('-')) || '';
    if (!host) return { stdout: '', stderr: 'Usage: nslookup HOST\n', exitCode: 1 };
    const parts = host.split('.');
    const svcName = parts[0];
    const targetNs = parts.length >= 2 && parts[1] !== 'svc' ? parts[1] : overrideNs || this.getNamespace();
    const svc = this.cluster.get('Service', svcName, targetNs);
    if (!svc) {
      return { stdout: `Server:\t\t10.96.0.10\nAddress:\t10.96.0.10:53\n\n`, stderr: `** server can't find ${host}: NXDOMAIN\n`, exitCode: 1 };
    }
    const ip = (svc.spec && svc.spec.clusterIP) || '10.96.0.100';
    return {
      stdout: `Server:\t\t10.96.0.10\nAddress:\t10.96.0.10:53\n\nName:\t${svcName}.${targetNs}.svc.cluster.local\nAddress: ${ip}\n`,
      stderr: '',
      exitCode: 0
    };
  };

  ShellSession.prototype._cmdNc = function (args) {
    const pos = args.filter((a) => !a.startsWith('-'));
    return this._simulateClusterTcp(null, this.getNamespace(), pos[0], parseInt(pos[1] || '80', 10));
  };

  // ==================== UNIX TOOLS ====================

  ShellSession.prototype._cmdCat = function (args, stdin) {
    const files = args.filter((a) => !a.startsWith('-'));
    if (!files.length) return { stdout: stdin || '', stderr: '', exitCode: 0 };
    let out = '';
    for (const f of files) {
      if (f === '-') { out += stdin || ''; continue; }
      const p = this.resolvePath(f);
      if (!this.cluster.vfs.exists(p)) return { stdout: out, stderr: `cat: ${f}: No such file or directory\n`, exitCode: 1 };
      out += this.cluster.vfs.readFile(p) || '';
    }
    return { stdout: out, stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdLs = function (args) {
    let longFmt = false;
    let showAll = false;
    const targets = [];
    for (const a of args) {
      if (a.startsWith('-')) {
        if (a.includes('l')) longFmt = true;
        if (a.includes('a')) showAll = true;
      } else {
        targets.push(a);
      }
    }
    if (!targets.length) targets.push('.');
    const lines = [];
    for (const t of targets) {
      const p = this.resolvePath(t);
      if (!this.cluster.vfs.exists(p)) return { stdout: '', stderr: `ls: cannot access '${t}': No such file or directory\n`, exitCode: 2 };
      if (this.cluster.vfs.isDir && this.cluster.vfs.isDir(p)) {
        const entries = (this.cluster.vfs.listDir(p) || []).map((e) => (typeof e === 'string' ? e : e.name));
        const filtered = showAll ? ['.', '..', ...entries] : entries.filter((n) => !n.startsWith('.'));
        if (longFmt) {
          for (const n of filtered) {
            const cp = p === '/' ? '/' + n : p + '/' + n;
            const isD = n === '.' || n === '..' || (this.cluster.vfs.isDir && this.cluster.vfs.isDir(cp));
            const size = isD ? 4096 : ((this.cluster.vfs.readFile(cp) || '').length);
            lines.push(`${isD ? 'drwxr-xr-x' : '-rw-r--r--'} 1 root root ${padRight(size, 6)} Dec 10 11:00 ${n}`);
          }
        } else {
          lines.push(...filtered);
        }
      } else {
        const size = (this.cluster.vfs.readFile(p) || '').length;
        lines.push(longFmt ? `-rw-r--r-- 1 root root ${padRight(size, 6)} Dec 10 11:00 ${t}` : t);
      }
    }
    return { stdout: lines.join('\n') + (lines.length ? '\n' : ''), stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdMkdir = function (args) {
    const dirs = args.filter((a) => !a.startsWith('-'));
    for (const d of dirs) {
      this.cluster.vfs.mkdir(this.resolvePath(d));
    }
    if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
    return { stdout: '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdCd = function (args) {
    const target = args[0] || this.env.HOME || '/root';
    const p = this.resolvePath(target);
    if (!this.cluster.vfs.exists(p)) return { stdout: '', stderr: `bash: cd: ${target}: No such file or directory\n`, exitCode: 1 };
    if (this.cluster.vfs.isDir && !this.cluster.vfs.isDir(p)) return { stdout: '', stderr: `bash: cd: ${target}: Not a directory\n`, exitCode: 1 };
    this.setCwd(p);
    return { stdout: '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdEcho = function (args) {
    let noNewline = false;
    let interp = false;
    let idx = 0;
    while (idx < args.length && /^-[ne]+$/.test(args[idx])) {
      if (args[idx].includes('n')) noNewline = true;
      if (args[idx].includes('e')) interp = true;
      idx++;
    }
    let txt = args.slice(idx).join(' ');
    if (interp) txt = txt.replace(/\\n/g, '\n').replace(/\\t/g, '\t');
    return { stdout: txt + (noNewline ? '' : '\n'), stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdPrintf = function (args) {
    if (!args.length) return { stdout: '', stderr: '', exitCode: 0 };
    let fmt = args[0].replace(/\\n/g, '\n').replace(/\\t/g, '\t');
    let i = 1;
    const out = fmt.replace(/%[sd]/g, (spec) => {
      const v = args[i++] || '';
      return spec === '%d' ? String(parseInt(v, 10) || 0) : v;
    });
    return { stdout: out, stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdGrep = function (args, stdin) {
    let ignoreCase = false;
    let invert = false;
    let lineNum = false;
    let countOnly = false;
    let quiet = false;
    let after = 0;
    let before = 0;
    const patterns = [];
    const files = [];

    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '-e' && i + 1 < args.length) { patterns.push(args[++i]); continue; }
      if (a === '-A' && i + 1 < args.length) { after = parseInt(args[++i], 10) || 0; continue; }
      if (a === '-B' && i + 1 < args.length) { before = parseInt(args[++i], 10) || 0; continue; }
      if (a === '-C' && i + 1 < args.length) { after = before = parseInt(args[++i], 10) || 0; continue; }
      if (/^-[A-Za-z0-9]+$/.test(a)) {
        if (a.includes('i')) ignoreCase = true;
        if (a.includes('v')) invert = true;
        if (a.includes('n')) lineNum = true;
        if (a.includes('c')) countOnly = true;
        if (a.includes('q')) quiet = true;
        const am = a.match(/^-A(\d+)$/); if (am) after = parseInt(am[1], 10);
        const bm = a.match(/^-B(\d+)$/); if (bm) before = parseInt(bm[1], 10);
        continue;
      }
      if (!patterns.length) patterns.push(a);
      else files.push(a);
    }

    if (!patterns.length) return { stdout: '', stderr: 'usage: grep PATTERN [FILE...]\n', exitCode: 2 };
    let re;
    try {
      re = new RegExp(patterns.join('|'), ignoreCase ? 'i' : '');
    } catch (e) {
      return { stdout: '', stderr: `grep: invalid pattern: ${e.message}\n`, exitCode: 2 };
    }

    const inputs = [];
    if (!files.length) {
      inputs.push({ name: null, text: stdin || '' });
    } else {
      for (const f of files) {
        const p = this.resolvePath(f);
        if (!this.cluster.vfs.exists(p)) return { stdout: '', stderr: `grep: ${f}: No such file or directory\n`, exitCode: 2 };
        inputs.push({ name: files.length > 1 ? f : null, text: this.cluster.vfs.readFile(p) || '' });
      }
    }

    const outLines = [];
    let totalMatches = 0;
    for (const inp of inputs) {
      const lines = inp.text.split('\n');
      if (lines.length && lines[lines.length - 1] === '') lines.pop();
      const emitIdx = new Set();
      lines.forEach((line, idx) => {
        const hit = re.test(line);
        if (invert ? !hit : hit) {
          totalMatches++;
          for (let k = Math.max(0, idx - before); k <= Math.min(lines.length - 1, idx + after); k++) {
            emitIdx.add(k);
          }
        }
      });
      if (countOnly) {
        outLines.push(inp.name ? `${inp.name}:${totalMatches}` : String(totalMatches));
      } else {
        const sorted = Array.from(emitIdx).sort((a, b) => a - b);
        for (const idx of sorted) {
          let l = lines[idx];
          if (lineNum) l = `${idx + 1}:${l}`;
          if (inp.name) l = `${inp.name}:${l}`;
          outLines.push(l);
        }
      }
    }
    if (quiet) return { stdout: '', stderr: '', exitCode: totalMatches > 0 ? 0 : 1 };
    return { stdout: outLines.length ? outLines.join('\n') + '\n' : '', stderr: '', exitCode: totalMatches > 0 ? 0 : 1 };
  };

  ShellSession.prototype._cmdSed = function (args, stdin) {
    let inPlace = false;
    const exprs = [];
    const files = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '-i' || a.startsWith('-i')) { inPlace = true; continue; }
      if (a === '-e' && i + 1 < args.length) { exprs.push(args[++i]); continue; }
      if (a === '-E' || a === '-r') continue;
      if (!exprs.length) exprs.push(a);
      else files.push(a);
    }

    const applyExprs = (text) => {
      const hadTrailing = text.endsWith('\n');
      const lines = text.split('\n');
      if (hadTrailing) lines.pop();
      for (const expr of exprs) {
        // Parse s<delim>pat<delim>rep<delim>flags
        if (expr.startsWith('s') && expr.length > 3) {
          const delim = expr[1];
          const parts = [];
          let cur = '';
          let esc = false;
          for (let j = 2; j < expr.length; j++) {
            const c = expr[j];
            if (esc) { cur += '\\' + c; esc = false; }
            else if (c === '\\') esc = true;
            else if (c === delim) { parts.push(cur); cur = ''; }
            else cur += c;
          }
          parts.push(cur);
          const [pat, rep = '', flags = ''] = parts;
          const re = new RegExp(pat, flags.includes('g') ? 'g' : '');
          for (let k = 0; k < lines.length; k++) {
            lines[k] = lines[k].replace(re, rep);
          }
        }
      }
      return lines.join('\n') + (hadTrailing ? '\n' : '');
    };

    if (!files.length) return { stdout: applyExprs(stdin || ''), stderr: '', exitCode: 0 };
    let out = '';
    for (const f of files) {
      const p = this.resolvePath(f);
      if (!this.cluster.vfs.exists(p)) return { stdout: '', stderr: `sed: can't read ${f}: No such file or directory\n`, exitCode: 2 };
      const res = applyExprs(this.cluster.vfs.readFile(p) || '');
      if (inPlace) this._writeVfs(p, res);
      else out += res;
    }
    return { stdout: out, stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdAwk = function (args, stdin) {
    let fs = null;
    let prog = null;
    const files = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-F' && i + 1 < args.length) { fs = args[++i]; continue; }
      if (args[i].startsWith('-F')) { fs = args[i].slice(2); continue; }
      if (!prog) prog = args[i];
      else files.push(args[i]);
    }
    let text = stdin || '';
    if (files.length) {
      text = files.map((f) => this.cluster.vfs.readFile(this.resolvePath(f)) || '').join('');
    }
    const lines = text.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const out = [];
    const m = (prog || '').match(/^(?:\/([^/]+)\/\s*)?\{(.*)\}$/);
    const patRe = m && m[1] ? new RegExp(m[1]) : null;
    const body = m ? m[2].trim() : '';

    for (const line of lines) {
      if (patRe && !patRe.test(line)) continue;
      const fields = fs ? line.split(fs) : line.trim().split(/\s+/);
      if (body.startsWith('print')) {
        const expr = body.slice(5).trim();
        if (!expr) out.push(line);
        else {
          const evalExpr = (part) => {
            // Handle concatenated strings and $N tokens like $1"/"$2 or $1 " " $2
            let res = '';
            let i = 0;
            const s = part.trim();
            while (i < s.length) {
              if (s[i] === '"' || s[i] === "'") {
                const q = s[i++];
                let lit = '';
                while (i < s.length && s[i] !== q) lit += s[i++];
                if (s[i] === q) i++;
                res += lit;
              } else if (s[i] === '$') {
                i++;
                let num = '';
                while (i < s.length && /\d/.test(s[i])) num += s[i++];
                const idx = parseInt(num || '0', 10);
                res += idx === 0 ? line : fields[idx - 1] || '';
              } else if (/\s/.test(s[i])) {
                i++;
              } else {
                res += s[i++];
              }
            }
            return res;
          };
          // Split by top-level commas outside quotes
          const cols = [];
          let cur = '';
          let inQ = null;
          for (let j = 0; j < expr.length; j++) {
            const c = expr[j];
            if (!inQ && (c === '"' || c === "'")) inQ = c;
            else if (inQ === c) inQ = null;
            if (c === ',' && !inQ) { cols.push(cur); cur = ''; }
            else cur += c;
          }
          if (cur) cols.push(cur);
          out.push(cols.map(evalExpr).join(' '));
        }
      }
    }
    return { stdout: out.length ? out.join('\n') + '\n' : '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdHead = function (args, stdin) {
    let n = 10;
    let bytes = null;
    const files = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '-n' && i + 1 < args.length) n = parseInt(args[++i], 10);
      else if (a === '-c' && i + 1 < args.length) bytes = parseInt(args[++i], 10);
      else if (/^-\d+$/.test(a)) n = parseInt(a.slice(1), 10);
      else files.push(a);
    }
    let text = stdin || '';
    if (files.length) {
      const p = this.resolvePath(files[0]);
      if (!this.cluster.vfs.exists(p)) return { stdout: '', stderr: `head: cannot open '${files[0]}': No such file or directory\n`, exitCode: 1 };
      text = this.cluster.vfs.readFile(p) || '';
    }
    if (bytes != null) return { stdout: text.slice(0, bytes), stderr: '', exitCode: 0 };
    const lines = text.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const sliced = lines.slice(0, n);
    return { stdout: sliced.length ? sliced.join('\n') + '\n' : '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdTail = function (args, stdin) {
    let n = 10;
    const files = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '-n' && i + 1 < args.length) n = parseInt(args[++i], 10);
      else if (/^-\d+$/.test(a)) n = parseInt(a.slice(1), 10);
      else files.push(a);
    }
    let text = stdin || '';
    if (files.length) {
      const p = this.resolvePath(files[0]);
      if (!this.cluster.vfs.exists(p)) return { stdout: '', stderr: `tail: cannot open '${files[0]}': No such file or directory\n`, exitCode: 1 };
      text = this.cluster.vfs.readFile(p) || '';
    }
    const lines = text.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const sliced = lines.slice(-n);
    return { stdout: sliced.length ? sliced.join('\n') + '\n' : '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdWc = function (args, stdin) {
    const flags = args.filter((a) => a.startsWith('-')).join('');
    const files = args.filter((a) => !a.startsWith('-'));
    let text = stdin || '';
    if (files.length) {
      const p = this.resolvePath(files[0]);
      if (!this.cluster.vfs.exists(p)) return { stdout: '', stderr: `wc: ${files[0]}: No such file or directory\n`, exitCode: 1 };
      text = this.cluster.vfs.readFile(p) || '';
    }
    const lines = (text.match(/\n/g) || []).length;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const chars = text.length;
    if (flags.includes('l')) return { stdout: `${lines}\n`, stderr: '', exitCode: 0 };
    if (flags.includes('w')) return { stdout: `${words}\n`, stderr: '', exitCode: 0 };
    if (flags.includes('c')) return { stdout: `${chars}\n`, stderr: '', exitCode: 0 };
    return { stdout: `${lines} ${words} ${chars}\n`, stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdSort = function (args, stdin) {
    const flags = args.filter((a) => a.startsWith('-')).join('');
    const files = args.filter((a) => !a.startsWith('-'));
    let text = files.length ? (this.cluster.vfs.readFile(this.resolvePath(files[0])) || '') : (stdin || '');
    let lines = text.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    lines.sort((a, b) => (flags.includes('n') ? parseFloat(a) - parseFloat(b) : a.localeCompare(b)));
    if (flags.includes('r')) lines.reverse();
    if (flags.includes('u')) lines = Array.from(new Set(lines));
    return { stdout: lines.length ? lines.join('\n') + '\n' : '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdUniq = function (args, stdin) {
    const count = args.includes('-c');
    const lines = (stdin || '').split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const out = [];
    for (let i = 0; i < lines.length; ) {
      let j = i + 1;
      while (j < lines.length && lines[j] === lines[i]) j++;
      out.push(count ? `${padRight(j - i, 4)} ${lines[i]}` : lines[i]);
      i = j;
    }
    return { stdout: out.length ? out.join('\n') + '\n' : '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdCut = function (args, stdin) {
    let delim = '\t';
    let fields = null;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-d' && i + 1 < args.length) delim = args[++i];
      else if (args[i].startsWith('-d')) delim = args[i].slice(2);
      else if (args[i] === '-f' && i + 1 < args.length) fields = args[++i];
      else if (args[i].startsWith('-f')) fields = args[i].slice(2);
    }
    const idxs = (fields || '1').split(',').map((x) => parseInt(x, 10) - 1);
    const lines = (stdin || '').split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const out = lines.map((l) => {
      const parts = l.split(delim);
      return idxs.map((idx) => parts[idx] || '').join(delim);
    });
    return { stdout: out.length ? out.join('\n') + '\n' : '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdTr = function (args, stdin) {
    const del = args.includes('-d');
    const pos = args.filter((a) => !a.startsWith('-'));
    const s1 = pos[0] || '';
    const s2 = pos[1] || '';
    let out = stdin || '';
    if (del) {
      out = out.split('').filter((c) => !s1.includes(c)).join('');
    } else if (s1 && s2) {
      out = out.split('').map((c) => {
        const idx = s1.indexOf(c);
        return idx >= 0 ? s2[Math.min(idx, s2.length - 1)] : c;
      }).join('');
    }
    return { stdout: out, stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdBase64 = function (args, stdin) {
    const decode = args.includes('-d') || args.includes('--decode');
    const file = args.find((a) => !a.startsWith('-'));
    const data = file ? (this.cluster.vfs.readFile(this.resolvePath(file)) || '') : (stdin || '');
    if (decode) {
      try {
        return { stdout: decodeBase64(data), stderr: '', exitCode: 0 };
      } catch (e) {
        return { stdout: '', stderr: 'base64: invalid input\n', exitCode: 1 };
      }
    }
    return { stdout: encodeBase64(data) + '\n', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdRm = function (args) {
    const targets = args.filter((a) => !a.startsWith('-'));
    const force = args.some((a) => a.startsWith('-') && a.includes('f'));
    for (const t of targets) {
      const p = this.resolvePath(t);
      if (!this.cluster.vfs.exists(p)) {
        if (!force) return { stdout: '', stderr: `rm: cannot remove '${t}': No such file or directory\n`, exitCode: 1 };
        continue;
      }
      this.cluster.vfs.remove(p);
    }
    if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
    return { stdout: '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdCp = function (args) {
    const pos = args.filter((a) => !a.startsWith('-'));
    if (pos.length < 2) return { stdout: '', stderr: 'cp: missing file operand\n', exitCode: 1 };
    const src = this.resolvePath(pos[0]);
    const dst = this.resolvePath(pos[1]);
    if (!this.cluster.vfs.exists(src)) return { stdout: '', stderr: `cp: cannot stat '${pos[0]}': No such file or directory\n`, exitCode: 1 };
    this._writeVfs(dst, this.cluster.vfs.readFile(src) || '');
    return { stdout: '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdMv = function (args) {
    const r = this._cmdCp(args);
    if (r.exitCode !== 0) return r;
    const pos = args.filter((a) => !a.startsWith('-'));
    this.cluster.vfs.remove(this.resolvePath(pos[0]));
    if (typeof this.cluster.emitChange === 'function') this.cluster.emitChange();
    return { stdout: '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdTouch = function (args) {
    for (const a of args) {
      const p = this.resolvePath(a);
      if (!this.cluster.vfs.exists(p)) this._writeVfs(p, '');
    }
    return { stdout: '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdFind = function (args) {
    const base = this.resolvePath(args[0] && !args[0].startsWith('-') ? args[0] : '.');
    let namePat = null;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-name' && i + 1 < args.length) namePat = globToRegex(args[++i]);
    }
    const all = this.cluster.vfs.listAllFiles ? this.cluster.vfs.listAllFiles() : [];
    const matched = all.filter((f) => {
      if (base !== '/' && f !== base && !f.startsWith(base + '/')) return false;
      if (namePat && !namePat.test(f.split('/').pop())) return false;
      return true;
    });
    return { stdout: matched.length ? matched.join('\n') + '\n' : '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdTar = function (args) {
    const fileIdx = args.findIndex((a) => a.includes('f'));
    const tarFile = args[fileIdx + 1] || args.find((a) => a.endsWith('.tar') || a.endsWith('.tar.gz'));
    if (!tarFile || !this.cluster.vfs.exists(this.resolvePath(tarFile))) {
      return { stdout: '', stderr: `tar: ${tarFile || ''}: Cannot open: No such file or directory\n`, exitCode: 2 };
    }
    return { stdout: 'manifest.json\nblobs/\nrepositories\n', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdExport = function (args) {
    for (const a of args) {
      const eq = a.indexOf('=');
      if (eq > 0) this.env[a.slice(0, eq)] = a.slice(eq + 1);
    }
    return { stdout: '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdAlias = function (args) {
    if (!args.length) {
      return { stdout: Object.entries(this.aliases).map(([k, v]) => `alias ${k}='${v}'\n`).join(''), stderr: '', exitCode: 0 };
    }
    for (const a of args) {
      const eq = a.indexOf('=');
      if (eq > 0) this.aliases[a.slice(0, eq)] = a.slice(eq + 1);
    }
    return { stdout: '', stderr: '', exitCode: 0 };
  };

  ShellSession.prototype._cmdType = function (args) {
    const out = [];
    let code = 0;
    for (const a of args) {
      if (this.aliases[a]) out.push(`${a} is aliased to \`${this.aliases[a]}'`);
      else if (['kubectl', 'helm', 'docker', 'podman', 'minikube', 'grep', 'sed', 'awk', 'cat', 'ls'].includes(a)) out.push(`${a} is /usr/bin/${a}`);
      else { out.push(`bash: type: ${a}: not found`); code = 1; }
    }
    return { stdout: out.join('\n') + '\n', stderr: '', exitCode: code };
  };

  ShellSession.prototype._cmdTest = function (cmd, args) {
    const clean = cmd === '[' && args[args.length - 1] === ']' ? args.slice(0, -1) : args;
    if (clean.length === 2 && (clean[0] === '-s' || clean[0] === '-f' || clean[0] === '-e')) {
      const p = this.resolvePath(clean[1]);
      if (!this.cluster.vfs.exists(p)) return { stdout: '', stderr: '', exitCode: 1 };
      if (clean[0] === '-s') {
        const content = this.cluster.vfs.readFile(p) || '';
        return { stdout: '', stderr: '', exitCode: content.length > 0 ? 0 : 1 };
      }
      return { stdout: '', stderr: '', exitCode: 0 };
    }
    if (clean.length === 2 && clean[0] === '-d') {
      const p = this.resolvePath(clean[1]);
      return { stdout: '', stderr: '', exitCode: this.cluster.vfs.exists(p) && this.cluster.vfs.isDir(p) ? 0 : 1 };
    }
    return { stdout: '', stderr: '', exitCode: 1 };
  };

  ShellSession.prototype._cmdEditor = async function (cmd, args) {
    const fileArg = args[0];
    if (!fileArg) return { stdout: '', stderr: `${cmd}: filename required\n`, exitCode: 1 };
    const absPath = this.resolvePath(fileArg);
    const existing = this.cluster.vfs.exists(absPath) ? this.cluster.vfs.readFile(absPath) || '' : '';
    if (!this.callbacks || typeof this.callbacks.onOpenEditor !== 'function') {
      return { stdout: '', stderr: 'error: integrated editor is not configured\n', exitCode: 1 };
    }
    let saved = false;
    const ret = this.callbacks.onOpenEditor({
      path: absPath,
      title: `${cmd} ${fileArg}`,
      editor: cmd,
      content: existing,
      onSave: async (newText) => {
        saved = true;
        this._writeVfs(absPath, newText);
        return { ok: true };
      }
    });
    if (ret && typeof ret.then === 'function') {
      await ret;
      return { stdout: '', stderr: '', exitCode: 0 };
    }
    return { stdout: saved ? '' : `Opened ${absPath} in Editor — click "Save & Exit" when done.\n`, stderr: '', exitCode: 0 };
  };

  // ==================== AUTOCOMPLETE ====================

  ShellSession.prototype.complete = function (line, cursorPos) {
    const pos = cursorPos != null ? cursorPos : line.length;
    const before = line.slice(0, pos);
    const m = before.match(/([^\s|;&<>]*)$/);
    const prefix = m ? m[1] : '';
    const replaceFrom = pos - prefix.length;

    // Determine current segment after last | ; && ||
    const segMatch = before.match(/(?:^|[|;&]{1,2})\s*(.*)$/);
    const seg = segMatch ? segMatch[1] : before;
    const words = seg.trim().split(/\s+/).filter(Boolean);
    const atNewWord = /\s$/.test(before);
    const wordIdx = atNewWord ? words.length : Math.max(0, words.length - 1);
    const prevWord = atNewWord ? words[words.length - 1] : words[words.length - 2];

    const candidates = [];
    const add = (text, detail, kind) => {
      if (!prefix || text.startsWith(prefix)) candidates.push({ text, detail, kind });
    };

    // Env variable completion
    if (prefix.startsWith('$')) {
      for (const [k, v] of Object.entries(this.env)) {
        add('$' + k, String(v), 'env');
      }
      return { replaceFrom, candidates };
    }

    // First command word
    if (wordIdx === 0 && !prefix.includes('/')) {
      const cmds = [
        ['k', 'alias for kubectl', 'alias'],
        ['kubectl', 'Kubernetes CLI', 'command'],
        ['helm', 'Helm package manager', 'command'],
        ['docker', 'Container builder/runtime', 'command'],
        ['podman', 'Daemonless container engine', 'command'],
        ['minikube', 'Local Kubernetes cluster', 'command'],
        ['vim', 'Edit VFS file', 'command'],
        ['cat', 'Print file contents', 'command'],
        ['ls', 'List directory', 'command'],
        ['cd', 'Change directory', 'command'],
        ['mkdir', 'Create directory', 'command'],
        ['grep', 'Search text', 'command'],
        ['sed', 'Stream editor', 'command'],
        ['curl', 'HTTP client', 'command'],
        ['clear', 'Clear terminal', 'command']
      ];
      for (const [t, d, k] of cmds) add(t, d, k);
      return { replaceFrom, candidates };
    }

    // Namespace completion after -n or --namespace
    if (prevWord === '-n' || prevWord === '--namespace') {
      const namespaces = (this.cluster && this.cluster.get('Namespace')) || [];
      for (const n of namespaces) add(n.metadata.name, 'Namespace', 'namespace');
      return { replaceFrom, candidates };
    }

    // File path completion
    if (prevWord === '-f' || prevWord === '-k' || ['cat', 'ls', 'cd', 'vim', 'vi', 'nano', 'rm', 'cp', 'mv', 'sed', 'grep'].includes(words[0]) || prefix.startsWith('/') || prefix.startsWith('./')) {
      const lastSlash = prefix.lastIndexOf('/');
      const dirPart = lastSlash >= 0 ? prefix.slice(0, lastSlash + 1) : '';
      const filePart = lastSlash >= 0 ? prefix.slice(lastSlash + 1) : prefix;
      const absDir = this.resolvePath(dirPart || '.');
      if (this.cluster && this.cluster.vfs && this.cluster.vfs.exists(absDir)) {
        const entries = this.cluster.vfs.listDir(absDir) || [];
        for (const ent of entries) {
          const name = typeof ent === 'string' ? ent : ent.name;
          const cp = absDir === '/' ? '/' + name : absDir + '/' + name;
          const isD = this.cluster.vfs.isDir && this.cluster.vfs.isDir(cp);
          const full = dirPart + name + (isD ? '/' : '');
          if (!filePart || name.startsWith(filePart)) {
            candidates.push({ text: full, detail: isD ? 'directory' : 'file', kind: isD ? 'dir' : 'file' });
          }
        }
      }
      return { replaceFrom, candidates };
    }

    const rootCmd = this.aliases[words[0]] || words[0];
    if (rootCmd === 'kubectl') {
      // Extract active -n flag and non-flag positional tokens before current token
      let activeNs = this.getNamespace();
      const priorWords = atNewWord ? words.slice(1) : words.slice(1, -1);
      const nonFlags = [];
      for (let i = 0; i < priorWords.length; i++) {
        const w = priorWords[i];
        if ((w === '-n' || w === '--namespace') && i + 1 < priorWords.length) {
          activeNs = priorWords[++i];
        } else if (w.startsWith('--namespace=')) {
          activeNs = w.slice('--namespace='.length);
        } else if (w === '-o' || w === '--output' || w === '-l' || w === '--selector' || w === '-f' || w === '--filename') {
          i++;
        } else if (!w.startsWith('-')) {
          nonFlags.push(w);
        }
      }

      const sub = nonFlags[0];
      if (nonFlags.length === 0 && !prefix.startsWith('-')) {
        for (const s of ['get', 'describe', 'create', 'apply', 'replace', 'delete', 'edit', 'patch', 'scale', 'set', 'label', 'annotate', 'expose', 'rollout', 'autoscale', 'logs', 'exec', 'debug', 'top', 'wait', 'events', 'api-resources', 'api-versions', 'explain', 'auth', 'kustomize', 'config', 'port-forward', 'run']) {
          add(s, 'kubectl subcommand', 'subcommand');
        }
        return { replaceFrom, candidates };
      }

      if (sub === 'create' && nonFlags.length === 1) {
        for (const s of ['namespace', 'deployment', 'service', 'job', 'cronjob', 'configmap', 'secret', 'serviceaccount', 'role', 'rolebinding', 'clusterrole', 'clusterrolebinding', 'quota', 'ingress', 'pdb', 'token']) {
          add(s, 'create resource', 'resource');
        }
        return { replaceFrom, candidates };
      }
      if (sub === 'rollout' && nonFlags.length === 1) {
        for (const s of ['status', 'history', 'undo', 'restart', 'pause', 'resume']) add(s, 'rollout action', 'subcommand');
        return { replaceFrom, candidates };
      }
      if (sub === 'set' && nonFlags.length === 1) {
        for (const s of ['image', 'env', 'resources', 'serviceaccount']) add(s, 'set field', 'subcommand');
        return { replaceFrom, candidates };
      }

      if (['logs', 'exec', 'debug', 'port-forward'].includes(sub)) {
        const pods = (this.cluster && this.cluster.get('Pod', undefined, activeNs)) || [];
        for (const p of pods) add(p.metadata.name, `Pod (${(p.status && p.status.phase) || 'Running'})`, 'resource');
        return { replaceFrom, candidates };
      }

      // Check if user typed kind/name prefix
      if (prefix.includes('/')) {
        const [rk, rPrefix] = prefix.split('/');
        const nk = this._normKind(rk);
        const objs = (this.cluster && this.cluster.get(nk, undefined, this._isNamespacedKind(nk) ? activeNs : undefined)) || [];
        for (const o of objs) {
          if (!rPrefix || o.metadata.name.startsWith(rPrefix)) {
            candidates.push({ text: `${rk}/${o.metadata.name}`, detail: nk, kind: 'resource' });
          }
        }
        return { replaceFrom, candidates };
      }

      // Check if previous non-flag word is a resource kind
      if (nonFlags.length >= 2 && ['get', 'describe', 'delete', 'edit', 'patch', 'scale', 'label', 'annotate', 'expose', 'rollout', 'set'].includes(nonFlags[0])) {
        const nk = this._normKind(nonFlags[nonFlags.length - 1]);
        const objs = (this.cluster && this.cluster.get(nk, undefined, this._isNamespacedKind(nk) ? activeNs : undefined)) || [];
        for (const o of objs) add(o.metadata.name, nk, 'resource');
        if (candidates.length) return { replaceFrom, candidates };
      }

      // Resource kinds completion
      const kinds = ['pods', 'deployments', 'services', 'configmaps', 'secrets', 'namespaces', 'serviceaccounts', 'roles', 'rolebindings', 'clusterroles', 'clusterrolebindings', 'networkpolicies', 'ingresses', 'jobs', 'cronjobs', 'replicasets', 'daemonsets', 'statefulsets', 'persistentvolumes', 'persistentvolumeclaims', 'endpointslices', 'events', 'nodes', 'gateways', 'httproutes', 'hpa', 'pdb', 'quota'];
      for (const k of kinds) add(k, 'resource kind', 'kind');
      return { replaceFrom, candidates };
    }

    if (rootCmd === 'helm' && wordIdx === 1) {
      for (const s of ['repo', 'search', 'show', 'install', 'upgrade', 'uninstall', 'list', 'history', 'rollback', 'template', 'get']) {
        add(s, 'helm subcommand', 'subcommand');
      }
      return { replaceFrom, candidates };
    }

    if ((rootCmd === 'docker' || rootCmd === 'podman') && wordIdx === 1) {
      for (const s of ['build', 'images', 'tag', 'save', 'push', 'run', 'exec', 'rm', 'ps']) {
        add(s, `${rootCmd} subcommand`, 'subcommand');
      }
      return { replaceFrom, candidates };
    }

    return { replaceFrom, candidates };
  };

  CKAD.shell = { ShellSession };
})(typeof window !== 'undefined' ? window : globalThis);
