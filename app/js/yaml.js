(function (global) {
  'use strict';

  var CKAD = global.CKAD = global.CKAD || {};

  function YamlError(message, line) {
    var err = new Error(message + (line ? ' (line ' + line + ')' : ''));
    err.name = 'YamlError';
    err.line = line || 1;
    return err;
  }

  function stripBom(str) {
    if (str && str.charCodeAt(0) === 0xFEFF) return str.slice(1);
    return str;
  }

  function countLeadingSpaces(line) {
    var i = 0;
    while (i < line.length && line[i] === ' ') i++;
    return i;
  }

  // Find index of inline comment (# preceded by whitespace) outside quotes/brackets
  function stripInlineComment(str) {
    var inSingle = false;
    var inDouble = false;
    var braceDepth = 0;
    var bracketDepth = 0;
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (inSingle) {
        if (ch === "'") {
          if (str[i + 1] === "'") { i++; continue; }
          inSingle = false;
        }
        continue;
      }
      if (inDouble) {
        if (ch === '\\') { i++; continue; }
        if (ch === '"') inDouble = false;
        continue;
      }
      if (ch === "'") { inSingle = true; continue; }
      if (ch === '"') { inDouble = true; continue; }
      if (ch === '{') { braceDepth++; continue; }
      if (ch === '}') { if (braceDepth > 0) braceDepth--; continue; }
      if (ch === '[') { bracketDepth++; continue; }
      if (ch === ']') { if (bracketDepth > 0) bracketDepth--; continue; }
      if (ch === '#' && braceDepth === 0 && bracketDepth === 0) {
        if (i === 0 || str[i - 1] === ' ' || str[i - 1] === '\t') {
          return str.slice(0, i).replace(/[ \t]+$/, '');
        }
      }
    }
    return str;
  }

  function unescapeDoubleQuoted(str, lineNum) {
    var out = '';
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (ch !== '\\') {
        out += ch;
        continue;
      }
      i++;
      if (i >= str.length) throw YamlError('Trailing backslash in double-quoted string', lineNum);
      var esc = str[i];
      switch (esc) {
        case 'n': out += '\n'; break;
        case 'r': out += '\r'; break;
        case 't': out += '\t'; break;
        case 'b': out += '\b'; break;
        case 'f': out += '\f'; break;
        case '0': out += '\0'; break;
        case '"': out += '"'; break;
        case '\\': out += '\\'; break;
        case '/': out += '/'; break;
        case ' ': out += ' '; break;
        case 'x': {
          var hex2 = str.slice(i + 1, i + 3);
          if (!/^[0-9a-fA-F]{2}$/.test(hex2)) throw YamlError('Invalid \\x escape', lineNum);
          out += String.fromCharCode(parseInt(hex2, 16));
          i += 2;
          break;
        }
        case 'u': {
          var hex4 = str.slice(i + 1, i + 5);
          if (!/^[0-9a-fA-F]{4}$/.test(hex4)) throw YamlError('Invalid \\u escape', lineNum);
          out += String.fromCharCode(parseInt(hex4, 16));
          i += 4;
          break;
        }
        case '\n':
          // Escaped newline: skip leading whitespace on next line
          while (i + 1 < str.length && (str[i + 1] === ' ' || str[i + 1] === '\t')) i++;
          break;
        default:
          out += esc;
      }
    }
    return out;
  }

  function parseScalar(raw, lineNum) {
    var s = raw.trim();
    if (s === '') return null;

    // Double-quoted
    if (s[0] === '"') {
      if (s.length < 2 || s[s.length - 1] !== '"') {
        throw YamlError('Unterminated double-quoted string', lineNum);
      }
      // Verify closing quote is not escaped
      var backslashes = 0;
      for (var j = s.length - 2; j >= 1 && s[j] === '\\'; j--) backslashes++;
      if (backslashes % 2 === 1) {
        throw YamlError('Unterminated double-quoted string', lineNum);
      }
      return unescapeDoubleQuoted(s.slice(1, -1), lineNum);
    }

    // Single-quoted
    if (s[0] === "'") {
      if (s.length < 2 || s[s.length - 1] !== "'") {
        throw YamlError('Unterminated single-quoted string', lineNum);
      }
      return s.slice(1, -1).replace(/''/g, "'");
    }

    // Null / Boolean / Number
    if (s === 'null' || s === 'Null' || s === 'NULL' || s === '~') return null;
    if (s === 'true' || s === 'True' || s === 'TRUE') return true;
    if (s === 'false' || s === 'False' || s === 'FALSE') return false;
    if (/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/.test(s)) {
      var n = Number(s);
      if (!Number.isNaN(n)) return n;
    }
    if (/^0x[0-9a-fA-F]+$/.test(s)) return parseInt(s, 16);
    if (/^0o[0-7]+$/.test(s)) return parseInt(s.slice(2), 8);
    if (s === '.inf' || s === '.Inf' || s === '.INF' || s === '+.inf') return Infinity;
    if (s === '-.inf' || s === '-.Inf' || s === '-.INF') return -Infinity;
    if (s === '.nan' || s === '.NaN' || s === '.NAN') return NaN;

    return s;
  }

  // Split key: value at the first unquoted colon followed by space, tab, or EOL
  function findMappingColon(str) {
    var inSingle = false;
    var inDouble = false;
    var braceDepth = 0;
    var bracketDepth = 0;
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (inSingle) {
        if (ch === "'") {
          if (str[i + 1] === "'") { i++; continue; }
          inSingle = false;
        }
        continue;
      }
      if (inDouble) {
        if (ch === '\\') { i++; continue; }
        if (ch === '"') inDouble = false;
        continue;
      }
      if (ch === "'") { inSingle = true; continue; }
      if (ch === '"') { inDouble = true; continue; }
      if (ch === '{') { braceDepth++; continue; }
      if (ch === '}') { if (braceDepth > 0) braceDepth--; continue; }
      if (ch === '[') { bracketDepth++; continue; }
      if (ch === ']') { if (bracketDepth > 0) bracketDepth--; continue; }
      if (ch === ':' && braceDepth === 0 && bracketDepth === 0) {
        var next = str[i + 1];
        if (next === undefined || next === ' ' || next === '\t') {
          return i;
        }
      }
    }
    return -1;
  }

  // Parse flow sequence [...] or flow mapping {...}
  function parseFlow(text, lineNum) {
    var i = 0;
    var n = text.length;

    function skipWs() {
      while (i < n && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r')) {
        i++;
      }
    }

    function parseVal() {
      skipWs();
      if (i >= n) throw YamlError('Unexpected end of flow collection', lineNum);
      var ch = text[i];
      if (ch === '[') return parseArr();
      if (ch === '{') return parseObj();
      if (ch === '"') return parseDQ();
      if (ch === "'") return parseSQ();
      // Plain scalar until , ] }
      var start = i;
      while (i < n && text[i] !== ',' && text[i] !== ']' && text[i] !== '}') {
        i++;
      }
      var raw = text.slice(start, i).trim();
      if (raw === '') throw YamlError('Expected value in flow collection', lineNum);
      return parseScalar(raw, lineNum);
    }

    function parseDQ() {
      var start = i;
      i++; // skip "
      while (i < n) {
        if (text[i] === '\\') { i += 2; continue; }
        if (text[i] === '"') {
          i++;
          return unescapeDoubleQuoted(text.slice(start + 1, i - 1), lineNum);
        }
        i++;
      }
      throw YamlError('Unterminated double-quoted string in flow collection', lineNum);
    }

    function parseSQ() {
      var start = i;
      i++; // skip '
      while (i < n) {
        if (text[i] === "'") {
          if (text[i + 1] === "'") { i += 2; continue; }
          i++;
          return text.slice(start + 1, i - 1).replace(/''/g, "'");
        }
        i++;
      }
      throw YamlError('Unterminated single-quoted string in flow collection', lineNum);
    }

    function parseArr() {
      i++; // skip [
      var arr = [];
      skipWs();
      if (i < n && text[i] === ']') { i++; return arr; }
      while (i < n) {
        arr.push(parseVal());
        skipWs();
        if (i < n && text[i] === ',') {
          i++;
          skipWs();
          if (i < n && text[i] === ']') { i++; return arr; }
          continue;
        }
        if (i < n && text[i] === ']') { i++; return arr; }
        throw YamlError('Expected "," or "]" in inline array', lineNum);
      }
      throw YamlError('Unclosed "[" in inline array', lineNum);
    }

    function parseObjKey() {
      skipWs();
      if (i >= n) throw YamlError('Unexpected end of inline object', lineNum);
      if (text[i] === '"') return parseDQ();
      if (text[i] === "'") return parseSQ();
      var start = i;
      while (i < n) {
        if (text[i] === ':' && (text[i + 1] === ' ' || text[i + 1] === '\t' || text[i + 1] === undefined || text[i + 1] === ',' || text[i + 1] === '}' || text[i + 1] === '\n')) {
          break;
        }
        if (text[i] === '}' || text[i] === ',') break;
        i++;
      }
      return String(parseScalar(text.slice(start, i), lineNum));
    }

    function parseObj() {
      i++; // skip {
      var obj = {};
      skipWs();
      if (i < n && text[i] === '}') { i++; return obj; }
      while (i < n) {
        var key = parseObjKey();
        skipWs();
        if (i >= n || text[i] !== ':') {
          throw YamlError('Expected ":" after key "' + key + '" in inline object', lineNum);
        }
        i++; // skip :
        skipWs();
        var val;
        if (i < n && (text[i] === ',' || text[i] === '}')) {
          val = null;
        } else {
          val = parseVal();
        }
        obj[key] = val;
        skipWs();
        if (i < n && text[i] === ',') {
          i++;
          skipWs();
          if (i < n && text[i] === '}') { i++; return obj; }
          continue;
        }
        if (i < n && text[i] === '}') { i++; return obj; }
        throw YamlError('Expected "," or "}" in inline object', lineNum);
      }
      throw YamlError('Unclosed "{" in inline object', lineNum);
    }

    var res = parseVal();
    skipWs();
    if (i < n) {
      throw YamlError('Unexpected trailing characters after flow collection: ' + text.slice(i), lineNum);
    }
    return res;
  }

  function flowBalance(str) {
    var inSingle = false;
    var inDouble = false;
    var depth = 0;
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (inSingle) {
        if (ch === "'") {
          if (str[i + 1] === "'") { i++; continue; }
          inSingle = false;
        }
        continue;
      }
      if (inDouble) {
        if (ch === '\\') { i++; continue; }
        if (ch === '"') inDouble = false;
        continue;
      }
      if (ch === "'") { inSingle = true; continue; }
      if (ch === '"') { inDouble = true; continue; }
      if (ch === '#' && (i === 0 || str[i - 1] === ' ' || str[i - 1] === '\t')) break;
      if (ch === '[' || ch === '{') depth++;
      if (ch === ']' || ch === '}') depth--;
    }
    return depth;
  }

  function quoteBalance(str) {
    var inSingle = false;
    var inDouble = false;
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (inSingle) {
        if (ch === "'") {
          if (str[i + 1] === "'") { i++; continue; }
          inSingle = false;
        }
        continue;
      }
      if (inDouble) {
        if (ch === '\\') { i++; continue; }
        if (ch === '"') inDouble = false;
        continue;
      }
      if (ch === "'") inSingle = true;
      else if (ch === '"') inDouble = true;
      else if (ch === '#' && (i === 0 || str[i - 1] === ' ' || str[i - 1] === '\t')) break;
    }
    return inSingle ? "'" : (inDouble ? '"' : null);
  }

  // Split text into documents with original 1-based line numbers preserved
  function splitDocuments(text) {
    var clean = stripBom(String(text == null ? '' : text)).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    var rawLines = clean.split('\n');
    var docs = [];
    var current = [];
    var hasStarted = false;

    for (var i = 0; i < rawLines.length; i++) {
      var line = rawLines[i];
      var lineNum = i + 1;
      if (/^---(?:\s|$)/.test(line)) {
        if (hasStarted && current.length > 0) {
          docs.push(current);
          current = [];
        } else if (current.some(function (l) {
          var t = stripInlineComment(l.raw).trim();
          return t !== '';
        })) {
          docs.push(current);
          current = [];
        } else {
          current = [];
        }
        hasStarted = true;
        var rest = line.slice(3).trim();
        if (rest && rest[0] !== '#') {
          current.push({ raw: rest, lineNum: lineNum });
        }
        continue;
      }
      if (/^\.\.\.(?:\s|$)/.test(line)) {
        if (current.length > 0 || hasStarted) {
          docs.push(current);
          current = [];
        }
        hasStarted = false;
        continue;
      }
      current.push({ raw: line, lineNum: lineNum });
    }
    if (current.length > 0 || hasStarted) {
      docs.push(current);
    }
    return docs;
  }

  function parseDocumentLines(docLines, diagnostics) {
    // Check tab indentation on all lines up front, while building preprocessed entries
    var entries = [];
    for (var i = 0; i < docLines.length; i++) {
      var raw = docLines[i].raw;
      var lineNum = docLines[i].lineNum;
      var leadMatch = raw.match(/^([ \t]*)/);
      var lead = leadMatch ? leadMatch[1] : '';
      if (lead.indexOf('\t') !== -1) {
        throw YamlError('Tab characters cannot be used for indentation', lineNum);
      }
      var indent = lead.length;
      var stripped = stripInlineComment(raw.slice(indent));
      var trimmed = stripped.trim();
      entries.push({
        raw: raw,
        lineNum: lineNum,
        indent: indent,
        content: trimmed,
        rawAfterIndent: raw.slice(indent)
      });
    }

    var idx = 0;

    function skipEmptyAndComments() {
      while (idx < entries.length && entries[idx].content === '') {
        idx++;
      }
    }

    function readMultilineFlow(firstText, startLine) {
      var buf = firstText;
      var bal = flowBalance(buf);
      while (bal > 0) {
        idx++;
        if (idx >= entries.length) {
          throw YamlError('Unclosed inline collection', startLine);
        }
        var nextLine = stripInlineComment(entries[idx].raw).trim();
        if (nextLine !== '') {
          buf += '\n' + nextLine;
          bal = flowBalance(buf);
        }
      }
      idx++;
      return parseFlow(buf, startLine);
    }

    function readMultilineQuoted(firstText, startLine, quoteChar) {
      var buf = firstText;
      while (quoteBalance(buf) !== null) {
        idx++;
        if (idx >= entries.length) {
          throw YamlError('Unterminated ' + (quoteChar === '"' ? 'double' : 'single') + '-quoted string', startLine);
        }
        buf += '\n' + entries[idx].raw.trim();
      }
      idx++;
      return parseScalar(buf, startLine);
    }

    function readBlockScalar(header, parentIndent, headerLine) {
      var style = header[0]; // '|' or '>'
      var chomp = 'clip';
      var explicitIndent = 0;
      var rest = header.slice(1);
      // Extract modifier characters before optional inline comment
      var modMatch = rest.match(/^([+-]?[1-9]?|[1-9]?[+-]?)(?:\s+(?:#.*)?)?$/);
      if (!modMatch) {
        throw YamlError('Invalid block scalar header: ' + header, headerLine);
      }
      var mods = modMatch[1] || '';
      for (var m = 0; m < mods.length; m++) {
        if (mods[m] === '-') chomp = 'strip';
        else if (mods[m] === '+') chomp = 'keep';
        else if (mods[m] >= '1' && mods[m] <= '9') explicitIndent = parseInt(mods[m], 10);
      }

      idx++; // move past header line
      var lines = [];
      var blockIndent = explicitIndent > 0 ? parentIndent + explicitIndent : -1;

      while (idx < entries.length) {
        var e = entries[idx];
        // Blank line
        if (e.raw.trim() === '') {
          lines.push({ blank: true, text: '', indent: e.indent });
          idx++;
          continue;
        }
        if (blockIndent === -1) {
          if (e.indent <= parentIndent) break;
          blockIndent = e.indent;
        }
        if (e.indent < blockIndent) break;
        lines.push({ blank: false, text: e.raw.slice(blockIndent), indent: e.indent });
        idx++;
      }

      // Trim trailing blank lines depending on chomping
      var trailingBlanks = 0;
      while (lines.length > 0 && lines[lines.length - 1].blank) {
        lines.pop();
        trailingBlanks++;
      }

      if (lines.length === 0) {
        if (chomp === 'keep') {
          var emptyOut = '';
          for (var tb = 0; tb < trailingBlanks; tb++) emptyOut += '\n';
          return emptyOut;
        }
        return '';
      }

      var result = '';
      if (style === '|') {
        result = lines.map(function (l) { return l.blank ? '' : l.text; }).join('\n');
      } else {
        // Folded '>'
        var outParts = [];
        var prevWasFoldable = false;
        for (var k = 0; k < lines.length; k++) {
          var ln = lines[k];
          if (ln.blank) {
            if (outParts.length > 0 && prevWasFoldable) {
              // Blank line becomes a single newline instead of space
            }
            outParts.push('\n');
            prevWasFoldable = false;
          } else {
            var moreIndented = ln.text.length > 0 && (ln.text[0] === ' ' || ln.text[0] === '\t');
            if (outParts.length > 0) {
              var last = outParts[outParts.length - 1];
              if (last === '\n') {
                // Keep newline after blank line
              } else if (moreIndented || !prevWasFoldable) {
                outParts.push('\n');
              } else {
                outParts.push(' ');
              }
            }
            outParts.push(ln.text);
            prevWasFoldable = !moreIndented;
          }
        }
        result = outParts.join('');
      }

      if (chomp === 'clip') result += '\n';
      else if (chomp === 'keep') {
        result += '\n';
        for (var t = 0; t < trailingBlanks; t++) result += '\n';
      }
      return result;
    }

    function isSequenceLine(content) {
      return content === '-' || content.indexOf('- ') === 0 || content.indexOf('-\t') === 0;
    }

    function parseValue(valText, parentIndent, lineNum) {
      if (valText === '' || valText === undefined) {
        idx++;
        skipEmptyAndComments();
        if (idx < entries.length) {
          var next = entries[idx];
          if (next.indent > parentIndent || (next.indent === parentIndent && isSequenceLine(next.content))) {
            return parseNode(next.indent);
          }
        }
        return null;
      }

      if (valText[0] === '|' || valText[0] === '>') {
        return readBlockScalar(valText, parentIndent, lineNum);
      }

      if (valText[0] === '[' || valText[0] === '{') {
        return readMultilineFlow(valText, lineNum);
      }

      var openQuote = quoteBalance(valText);
      if (openQuote !== null && (valText[0] === '"' || valText[0] === "'")) {
        return readMultilineQuoted(valText, lineNum, openQuote);
      }

      idx++;
      return parseScalar(valText, lineNum);
    }

    function parseSequence(seqIndent) {
      var arr = [];
      while (idx < entries.length) {
        skipEmptyAndComments();
        if (idx >= entries.length) break;
        var e = entries[idx];
        if (e.indent < seqIndent) break;
        if (e.indent > seqIndent) {
          throw YamlError('Unexpected indentation in sequence', e.lineNum);
        }
        if (!isSequenceLine(e.content)) break;

        var afterDash = e.content.slice(1).trim();
        var itemLine = e.lineNum;
        if (afterDash === '') {
          idx++;
          skipEmptyAndComments();
          if (idx < entries.length && entries[idx].indent > seqIndent) {
            arr.push(parseNode(entries[idx].indent));
          } else {
            arr.push(null);
          }
        } else if (afterDash[0] === '|' || afterDash[0] === '>') {
          arr.push(readBlockScalar(afterDash, seqIndent, itemLine));
        } else if (afterDash[0] === '[' || afterDash[0] === '{') {
          arr.push(readMultilineFlow(afterDash, itemLine));
        } else if (isSequenceLine(afterDash)) {
          // Nested inline sequence `- - a`
          var nestedIndent = seqIndent + e.rawAfterIndent.indexOf(afterDash);
          entries[idx] = {
            raw: e.raw,
            lineNum: e.lineNum,
            indent: nestedIndent,
            content: afterDash,
            rawAfterIndent: e.raw.slice(nestedIndent)
          };
          arr.push(parseSequence(nestedIndent));
        } else {
          var colonIdx = findMappingColon(afterDash);
          if (colonIdx !== -1) {
            // Object inside sequence: `- name: foo`
            // Compute column of the key in the original line
            var dashPos = e.rawAfterIndent.indexOf('-');
            var afterDashRaw = e.rawAfterIndent.slice(dashPos + 1);
            var spacesAfterDash = countLeadingSpaces(afterDashRaw);
            var itemIndent = seqIndent + dashPos + 1 + spacesAfterDash;
            entries[idx] = {
              raw: e.raw,
              lineNum: e.lineNum,
              indent: itemIndent,
              content: afterDash,
              rawAfterIndent: e.raw.slice(itemIndent)
            };
            arr.push(parseMapping(itemIndent));
          } else {
            arr.push(parseValue(afterDash, seqIndent, itemLine));
          }
        }
      }
      return arr;
    }

    function parseMapping(mapIndent) {
      var obj = {};
      var seenKeys = Object.create(null);

      while (idx < entries.length) {
        skipEmptyAndComments();
        if (idx >= entries.length) break;
        var e = entries[idx];
        if (e.indent < mapIndent) break;
        if (e.indent > mapIndent) {
          throw YamlError('Unexpected indentation', e.lineNum);
        }
        if (isSequenceLine(e.content)) {
          break;
        }

        var colonIdx = findMappingColon(e.content);
        if (colonIdx === -1) {
          throw YamlError('Invalid YAML mapping line (expected "key: value")', e.lineNum);
        }

        var rawKey = e.content.slice(0, colonIdx).trim();
        var key;
        if (rawKey === '') {
          key = '';
        } else {
          var parsedKey = parseScalar(rawKey, e.lineNum);
          key = parsedKey === null ? 'null' : String(parsedKey);
        }

        if (seenKeys[key]) {
          if (diagnostics) {
            diagnostics.push({
              line: e.lineNum,
              severity: 'warning',
              message: 'Duplicate key "' + key + '"'
            });
          }
        }
        seenKeys[key] = true;

        var rawVal = e.content.slice(colonIdx + 1).trim();
        obj[key] = parseValue(rawVal, mapIndent, e.lineNum);
      }
      return obj;
    }

    function parseNode(expectedIndent) {
      skipEmptyAndComments();
      if (idx >= entries.length) return null;
      var e = entries[idx];
      if (isSequenceLine(e.content)) {
        return parseSequence(e.indent);
      }
      if (findMappingColon(e.content) !== -1) {
        return parseMapping(e.indent);
      }
      if (e.content[0] === '[' || e.content[0] === '{') {
        return readMultilineFlow(e.content, e.lineNum);
      }
      if (e.content[0] === '|' || e.content[0] === '>') {
        return readBlockScalar(e.content, Math.max(-1, expectedIndent - 1), e.lineNum);
      }
      return parseValue(e.content, e.indent, e.lineNum);
    }

    skipEmptyAndComments();
    if (idx >= entries.length) return undefined;
    var rootVal = parseNode(entries[idx].indent);
    skipEmptyAndComments();
    if (idx < entries.length) {
      throw YamlError('Unexpected content at line ' + entries[idx].lineNum, entries[idx].lineNum);
    }
    return rootVal;
  }

  function parseAll(text) {
    var docs = splitDocuments(text);
    var out = [];
    for (var i = 0; i < docs.length; i++) {
      var val = parseDocumentLines(docs[i], null);
      if (val !== undefined) out.push(val);
    }
    return out;
  }

  function parse(text) {
    var docs = splitDocuments(text);
    if (docs.length === 0) return null;
    for (var i = 0; i < docs.length; i++) {
      var val = parseDocumentLines(docs[i], null);
      if (val !== undefined) {
        // Validate remaining docs for syntax errors too if someone passed trailing content
        for (var j = i + 1; j < docs.length; j++) {
          parseDocumentLines(docs[j], null);
        }
        return val;
      }
    }
    return null;
  }

  function needsQuotes(str) {
    if (str === '') return true;
    if (/^\s|\s$/.test(str)) return true;
    if (str === 'true' || str === 'True' || str === 'TRUE' ||
        str === 'false' || str === 'False' || str === 'FALSE' ||
        str === 'null' || str === 'Null' || str === 'NULL' || str === '~') return true;
    if (/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/.test(str)) return true;
    if (/^0x[0-9a-fA-F]+$|^0o[0-7]+$/.test(str)) return true;
    if (/^[-?:,\[\]{}#&*!|>'"%@`]/.test(str)) return true;
    if (/:\s|:$|\s#/.test(str)) return true;
    if (/[\x00-\x1f]/.test(str)) return true;
    return false;
  }

  function formatScalar(val) {
    if (val === null || val === undefined) return 'null';
    if (typeof val === 'boolean') return val ? 'true' : 'false';
    if (typeof val === 'number') {
      if (Number.isNaN(val)) return '.nan';
      if (val === Infinity) return '.inf';
      if (val === -Infinity) return '-.inf';
      return String(val);
    }
    var str = String(val);
    if (needsQuotes(str)) {
      return '"' + str
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\t/g, '\\t')
        .replace(/\r/g, '\\r')
        .replace(/\n/g, '\\n') + '"';
    }
    return str;
  }

  function dumpValue(val, indent) {
    var pad = ' '.repeat(indent);
    if (val === null || val === undefined || typeof val === 'boolean' || typeof val === 'number') {
      return formatScalar(val);
    }
    if (typeof val === 'string') {
      if (val.indexOf('\n') !== -1 && !/[\x00-\x08\x0b-\x1f]/.test(val)) {
        var lines = val.split('\n');
        var chomp = '';
        if (lines[lines.length - 1] === '') {
          lines.pop();
        } else {
          chomp = '-';
        }
        var childPad = ' '.repeat(indent + 2);
        return '|' + chomp + '\n' + lines.map(function (l) {
          return l === '' ? '' : childPad + l;
        }).join('\n');
      }
      return formatScalar(val);
    }
    if (Array.isArray(val)) {
      if (val.length === 0) return '[]';
      var arrLines = [];
      for (var i = 0; i < val.length; i++) {
        var item = val[i];
        if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
          var keys = Object.keys(item).filter(function (k) { return item[k] !== undefined; });
          if (keys.length === 0) {
            arrLines.push(pad + '- {}');
          } else {
            for (var ki = 0; ki < keys.length; ki++) {
              var k = keys[ki];
              var v = item[k];
              var keyStr = formatKey(k);
              var prefix = ki === 0 ? (pad + '- ') : (pad + '  ');
              if (v !== null && typeof v === 'object') {
                if ((Array.isArray(v) && v.length === 0) || (!Array.isArray(v) && Object.keys(v).length === 0)) {
                  arrLines.push(prefix + keyStr + ': ' + (Array.isArray(v) ? '[]' : '{}'));
                } else {
                  arrLines.push(prefix + keyStr + ':');
                  arrLines.push(dumpValue(v, indent + 4));
                }
              } else if (typeof v === 'string' && v.indexOf('\n') !== -1) {
                arrLines.push(prefix + keyStr + ': ' + dumpValue(v, indent + 2));
              } else {
                arrLines.push(prefix + keyStr + ': ' + formatScalar(v));
              }
            }
          }
        } else if (Array.isArray(item)) {
          if (item.length === 0) {
            arrLines.push(pad + '- []');
          } else {
            arrLines.push(pad + '-');
            arrLines.push(dumpValue(item, indent + 2));
          }
        } else {
          arrLines.push(pad + '- ' + dumpValue(item, indent + 2));
        }
      }
      return arrLines.join('\n');
    }

    // Plain object
    var objKeys = Object.keys(val).filter(function (k) { return val[k] !== undefined; });
    if (objKeys.length === 0) return '{}';
    var objLines = [];
    for (var j = 0; j < objKeys.length; j++) {
      var ok = objKeys[j];
      var ov = val[ok];
      var ks = formatKey(ok);
      if (ov !== null && typeof ov === 'object') {
        var isEmpty = Array.isArray(ov)
          ? ov.length === 0
          : Object.keys(ov).filter(function (x) { return ov[x] !== undefined; }).length === 0;
        if (isEmpty) {
          objLines.push(pad + ks + ': ' + (Array.isArray(ov) ? '[]' : '{}'));
        } else {
          objLines.push(pad + ks + ':');
          var subIndent = Array.isArray(ov) ? indent : indent + 2;
          objLines.push(dumpValue(ov, subIndent));
        }
      } else if (typeof ov === 'string' && ov.indexOf('\n') !== -1) {
        objLines.push(pad + ks + ': ' + dumpValue(ov, indent));
      } else {
        objLines.push(pad + ks + ': ' + formatScalar(ov));
      }
    }
    return objLines.join('\n');
  }

  function formatKey(k) {
    var s = String(k);
    if (s === '' || needsQuotes(s) || /[:{}\[\],&*#?|\-<>=!%@`]/.test(s)) {
      if (/^[a-zA-Z0-9_.\-/]+$/.test(s) && !needsQuotes(s)) return s;
      return formatScalar(s);
    }
    return s;
  }

  function dump(obj) {
    if (obj === undefined || obj === null) return '';
    var text = dumpValue(obj, 0);
    return text ? text + '\n' : '';
  }

  var DEPRECATED_APIS = {
    'extensions/v1beta1': 'apps/v1 (Deployment/ReplicaSet/DaemonSet) or networking.k8s.io/v1 (Ingress)',
    'networking.k8s.io/v1beta1': 'networking.k8s.io/v1',
    'batch/v1beta1': 'batch/v1',
    'policy/v1beta1': 'policy/v1'
  };

  function findLineForKey(rawLines, key, startLine, endLine) {
    var re = new RegExp('^\\s*' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:');
    for (var i = Math.max(0, startLine - 1); i < Math.min(rawLines.length, endLine); i++) {
      if (re.test(rawLines[i])) return i + 1;
    }
    return startLine;
  }

  function lint(text) {
    var results = [];
    var rawText = stripBom(String(text == null ? '' : text)).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    var rawLines = rawText.split('\n');

    // 1. Check tab indentation line by line
    for (var i = 0; i < rawLines.length; i++) {
      var leadMatch = rawLines[i].match(/^([ \t]*)/);
      if (leadMatch && leadMatch[1].indexOf('\t') !== -1) {
        results.push({
          line: i + 1,
          severity: 'error',
          message: 'Tab indentation is not allowed in YAML; use spaces'
        });
      }
    }

    // 2. Parse each document and run K8s structural checks
    var docs = splitDocuments(rawText);
    for (var d = 0; d < docs.length; d++) {
      var docLines = docs[d];
      if (!docLines.length) continue;
      var docStart = docLines[0].lineNum;
      var docEnd = docLines[docLines.length - 1].lineNum;
      var diags = [];
      var parsed;
      try {
        parsed = parseDocumentLines(docLines, diags);
      } catch (err) {
        // Avoid duplicate tab message if already reported
        if (!/Tab characters/.test(err.message)) {
          results.push({
            line: err.line || docStart,
            severity: 'error',
            message: err.message
          });
        }
        continue;
      }

      for (var k = 0; k < diags.length; k++) {
        results.push(diags[k]);
      }

      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        var looksLikeK8s = Boolean(
          parsed.apiVersion || parsed.kind || parsed.metadata || parsed.spec ||
          parsed.data || parsed.rules || parsed.subjects || parsed.roleRef
        );
        if (!looksLikeK8s) continue;

        if (!parsed.apiVersion) {
          results.push({
            line: docStart,
            severity: 'error',
            message: 'Missing required field "apiVersion"'
          });
        } else if (DEPRECATED_APIS[String(parsed.apiVersion)]) {
          var apiLine = findLineForKey(rawLines, 'apiVersion', docStart, docEnd);
          results.push({
            line: apiLine,
            severity: 'warning',
            message: 'Deprecated/removed API version "' + parsed.apiVersion + '"; use ' + DEPRECATED_APIS[String(parsed.apiVersion)]
          });
        }

        if (!parsed.kind) {
          results.push({
            line: docStart,
            severity: 'error',
            message: 'Missing required field "kind"'
          });
        }

        var kindStr = parsed.kind ? String(parsed.kind) : '';
        if (kindStr !== 'Kustomization' && kindStr !== 'List') {
          if (!parsed.metadata || typeof parsed.metadata !== 'object' || (!parsed.metadata.name && !parsed.metadata.generateName)) {
            var metaLine = findLineForKey(rawLines, 'metadata', docStart, docEnd);
            results.push({
              line: metaLine,
              severity: 'error',
              message: 'Missing required field "metadata.name"'
            });
          }
        }

        if (parsed.apiVersion === 'apps/v1' &&
            (kindStr === 'Deployment' || kindStr === 'ReplicaSet' || kindStr === 'StatefulSet' || kindStr === 'DaemonSet') &&
            (!parsed.spec || !parsed.spec.selector)) {
          var specLine = findLineForKey(rawLines, 'spec', docStart, docEnd);
          results.push({
            line: specLine,
            severity: 'error',
            message: kindStr + ' in apps/v1 requires "spec.selector"'
          });
        }
      }
    }

    // Sort diagnostics by line number
    results.sort(function (a, b) { return a.line - b.line; });
    return results;
  }

  var api = {
    parse: parse,
    parseAll: parseAll,
    dump: dump,
    lint: lint
  };

  CKAD.yaml = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
