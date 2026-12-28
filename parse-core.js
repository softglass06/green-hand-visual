/* parse-core.js —— 纯解析逻辑：编码探测、分隔符探测、CSV / XLSX / JSON 解析。
 * 只依赖 TextDecoder / ArrayBuffer（浏览器与 Worker 都有），不碰 DOM。
 * import.js（主线程）与 workers/parse.worker.js（后台）共用同一份实现。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  var BOM_UTF8 = [0xef, 0xbb, 0xbf];

  /** 去掉可能存在的 BOM */
  function stripBom(text) {
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  }

  /**
   * 编码探测：先看 BOM，再用 UTF-8 解码并检查替换符 �，出现则回退 gb18030。
   * 返回 'utf-8' | 'gb18030' | 'utf-16le' | 'utf-16be'。
   */
  function detectEncoding(buf) {
    var bytes = new Uint8Array(buf);
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return "utf-8";
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
    try {
      var text = new TextDecoder("utf-8").decode(bytes);
      if (text.indexOf("�") === -1) return "utf-8";
    } catch (e) {
      /* 继续回退 */
    }
    return "gb18030";
  }

  /** 按指定编码把字节解成文本，并去掉 BOM */
  function decodeText(buf, encoding) {
    var t = new TextDecoder(encoding || "utf-8").decode(buf);
    return stripBom(t);
  }

  /** 统计 text 中分隔符 d 出现的次数（忽略引号内的分隔符） */
  function countDelim(line, d) {
    var inQ = false, n = 0;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (ch === '"') inQ = !inQ;
      else if (ch === d && !inQ) n++;
    }
    return n;
  }

  /** 分隔符探测：候选（逗号/制表符/分号）里选「列数最稳定」的那个 */
  function detectDelimiter(text) {
    var lines = text.split(/\r\n|\r|\n/).filter(function (l) { return l.trim() !== ""; });
    if (!lines.length) return ",";
    var candidates = [",", "\t", ";"];
    var best = ",", bestScore = -1, bestCols = 0;
    for (var d = 0; d < candidates.length; d++) {
      var del = candidates[d];
      var counts = lines.slice(0, 50).map(function (l) { return countDelim(l, del); });
      var mode = modeOf(counts);
      if (mode < 1) continue; // 根本没分列，跳过
      var score = 0;
      for (var i = 0; i < counts.length; i++) if (counts[i] === mode) score++;
      if (score > bestScore || (score === bestScore && mode > bestCols)) {
        bestScore = score; bestCols = mode; best = del;
      }
    }
    return best;
  }

  /** 取数组里出现次数最多的值（并列取较大者） */
  function modeOf(arr) {
    if (!arr.length) return 0;
    var m = {}, bestV = arr[0], bestN = 0;
    for (var i = 0; i < arr.length; i++) {
      var v = arr[i]; m[v] = (m[v] || 0) + 1;
      if (m[v] > bestN || (m[v] === bestN && v > bestV)) { bestN = m[v]; bestV = v; }
    }
    return bestV;
  }

  /** 规范一行：每个单元格 trim 掉首尾空白 */
  function trimRow(row) {
    return row.map(function (c) { return c == null ? "" : String(c).trim(); });
  }

  /** 一行是否完全为空 */
  function isEmptyRow(row) {
    for (var i = 0; i < row.length; i++) if (row[i] !== "") return false;
    return true;
  }

  /** 解析 CSV 文本（支持引号包裹、引号转义、CRLF）。返回 { headers, rows }（rows 为 string[][]） */
  function parseCsv(text, delimiter) {
    text = stripBom(text);
    if (!delimiter) delimiter = detectDelimiter(text);
    var rows = [], rowNumbers = [], line = 1, recordLine = 1, cur = [], field = "", inQ = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQ = false;
        } else {
          if (ch === "\n" || (ch === "\r" && text[i + 1] !== "\n")) line++;
          field += ch;
        }
      } else {
        if (ch === '"') inQ = true;
        else if (ch === delimiter) { cur.push(field); field = ""; }
        else if (ch === "\n" || ch === "\r") {
          if (ch === "\r" && text[i + 1] === "\n") i++;
          cur.push(field); field = "";
          if (!isEmptyRow(trimRow(cur))) { rows.push(trimRow(cur)); rowNumbers.push(recordLine); }
          recordLine = ++line;
          cur = [];
        } else field += ch;
      }
    }
    cur.push(field);
    if (!isEmptyRow(trimRow(cur))) { rows.push(trimRow(cur)); rowNumbers.push(recordLine); }

    var headers = rows.length ? rows[0] : [];
    var body = rows.slice(1);
    return { headers: headers, rows: body, delimiter: delimiter, rowNumbers: rowNumbers.slice(1), unclosedQuote: inQ };
  }

  /** 解析 XLSX / XLS（依赖全局 XLSX，即 SheetJS）。返回 { headers, rows, sheetName } */
  function parseXlsx(buf) {
    if (typeof XLSX === "undefined") throw new Error("Excel 解析组件未加载");
    var wb = XLSX.read(buf, { type: "array" });
    var sheetName = wb.SheetNames[0] || "";
    var ws = wb.Sheets[sheetName];
    // raw:false 用单元格显示格式（"45%"、"￥99"、"2024/1/1" 保持原样），利于类型推断
    var aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" });
    var rows = aoa.map(trimRow).filter(function (r) { return !isEmptyRow(r); });
    var headers = rows.length ? rows[0] : [];
    return { headers: headers, rows: rows.slice(1), sheetName: sheetName };
  }

  /** 解析 JSON（对象数组）。返回 { headers, rows } */
  function parseJsonText(text) {
    var data;
    try { data = JSON.parse(stripBom(text)); }
    catch (e) { throw new Error("JSON 格式不正确：" + e.message); }
    if (!Array.isArray(data)) throw new Error("JSON 需要是一个对象数组，例如 [{列:值}, ...]");
    var headers = [];
    for (var i = 0; i < data.length; i++) {
      if (data[i] && typeof data[i] === "object") {
        Object.keys(data[i]).forEach(function (k) {
          if (headers.indexOf(k) === -1) headers.push(k);
        });
      }
    }
    var rows = data.map(function (obj) {
      return headers.map(function (h) {
        var v = (obj && typeof obj === "object") ? obj[h] : null;
        return v == null ? "" : String(v);
      });
    });
    return { headers: headers, rows: rows };
  }

  /** 便捷：对字节直接走「探测编码 → 解码 → 探测分隔符 → 解析 CSV」 */
  function parseCsvBuffer(buf, encoding) {
    var enc = encoding || detectEncoding(buf);
    var text = decodeText(buf, enc);
    var parsed = parseCsv(text);
    parsed.encoding = enc;
    return parsed;
  }

  Viz.parse = {
    detectEncoding: detectEncoding,
    decodeText: decodeText,
    detectDelimiter: detectDelimiter,
    parseCsv: parseCsv,
    parseXlsx: parseXlsx,
    parseJsonText: parseJsonText,
    parseCsvBuffer: parseCsvBuffer,
  };
})(typeof self !== "undefined" ? self : globalThis);
