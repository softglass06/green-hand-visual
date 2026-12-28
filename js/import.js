/* import.js —— 数据导入：把 .xlsx/.xls/.csv/.tsv/.txt/.json 解析成统一 Dataset。
 * 解析逻辑在 parse-core.js（与 Worker 共用）；大文件解析放到 parse.worker.js，
 * file:// 下 Worker 不可用时自动回退主线程同步解析。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  var EXT_MAP = { xlsx: "xlsx", xls: "xlsx", csv: "csv", tsv: "csv", txt: "csv", json: "json" };

  // 从 import.js 自身位置推导脚本目录，保证无论页面放在哪，Worker 路径都正确
  var BASE = "";
  (function () {
    var cs = (typeof document !== "undefined") ? document.currentScript : null;
    if (cs && cs.src) BASE = cs.src.replace(/[^/]*$/, "");
  })();

  function extOf(name) {
    var m = /\.([^.]+)$/.exec(name || "");
    return m ? m[1].toLowerCase() : "";
  }

  function canUseWorker() {
    var proto = (typeof location !== "undefined" && location.protocol) || "";
    return (proto === "http:" || proto === "https:") && typeof Worker === "function";
  }

  function parseInWorker(kind, buf, encoding) {
    return new Promise(function (resolve, reject) {
      var w = new Worker(BASE + "workers/parse.worker.js");
      var done = false;
      var timer = setTimeout(function () {
        w.terminate();
        if (!done) { done = true; reject(new Error("解析超时")); }
      }, 60000);
      w.onmessage = function (e) {
        clearTimeout(timer);
        if (done) return;
        done = true;
        w.terminate();
        if (e.data && e.data.ok) resolve(e.data.result);
        else reject(new Error((e.data && e.data.error) || "解析失败"));
      };
      w.onerror = function () {
        clearTimeout(timer);
        if (!done) { done = true; w.terminate(); reject(new Error("解析线程出错")); }
      };
      w.postMessage({ kind: kind, buffer: buf, encoding: encoding });
    });
  }

  function parseSync(kind, buf, encoding) {
    if (kind === "xlsx") return Viz.parse.parseXlsx(buf);
    return Viz.parse.parseCsvBuffer(buf, encoding);
  }

  function buildDataset(parsed, fileName, meta) {
    return Viz.dataset.makeTableDataset({
      name: fileName,
      source: "upload",
      headers: parsed.headers,
      rows: parsed.rows,
      meta: meta,
    });
  }

  /** 浏览器本地解析（后端离线 / 后端不支持该格式时的兜底） */
  function parseLocally(file, opts, kind) {
    return file.arrayBuffer().then(function (buf) {
      if (kind === "json") {
        var enc = opts.encoding || Viz.parse.detectEncoding(buf);
        var text = Viz.parse.decodeText(buf, enc);
        return buildDataset(Viz.parse.parseJsonText(text), file.name, { encoding: enc });
      }

      var p;
      if (canUseWorker() && !opts.forceSync) {
        p = parseInWorker(kind, buf, opts.encoding)
          .catch(function () { return parseSync(kind, buf, opts.encoding); });
      } else {
        p = Promise.resolve().then(function () { return parseSync(kind, buf, opts.encoding); });
      }
      return p.then(function (parsed) {
        if (parsed.unclosedQuote) throw new Error("引号没有闭合，请检查 CSV 原文。");
        return buildDataset(parsed, file.name, {
          encoding: parsed.encoding || opts.encoding ||
            (kind === "csv" ? Viz.parse.detectEncoding(buf) : undefined),
          sheetName: parsed.sheetName, rowNumbers: parsed.rowNumbers,
        });
      });
    });
  }

  /** 主入口：file → Promise<Dataset>
   *  后端在线时优先交给后端 pandas 解析（P8）；失败自动回退浏览器解析。 */
  function parseFile(file, opts) {
    opts = opts || {};
    var ext = extOf(file.name);
    var kind = EXT_MAP[ext];
    if (!kind) {
      return Promise.reject(new Error("不支持的格式 ." + ext + "（支持 .xlsx .xls .csv .tsv .txt .json）"));
    }

    var be = Viz.backend;
    var result;
    if (be && be.online && be.analysis && be.importFile) {
      result = be.importFile(file, opts.encoding).catch(function () {
        return parseLocally(file, opts, kind);
      });
    } else result = parseLocally(file, opts, kind);
    // Excel 的“00000”等编号格式不在单元格数值里。数据管理中导入的表
    // 以后也能用来核对，因此保留编号的显示值和精度风险；其他数值仍用原解析器。
    if (kind !== "xlsx" || !Viz.auditFiles || !Viz.analyze) return result;
    return result.then(async function (ds) {
      const idColumns = ds.columns.filter(Viz.analyze.isId);
      if (!idColumns.length) return ds;
      const display = (await Viz.auditFiles.read(file)).get(0);
      if (display.rows.length !== ds.rows.length || display.columns.length !== ds.columns.length ||
          display.columns.some((col, i) => col.name !== ds.columns[i].name)) return display;
      for (const col of idColumns) ds.rows.forEach((row,i) => { row[col.key] = display.rows[i][col.key]; });
      ds.meta = { ...ds.meta, rowNumbers: display.meta.rowNumbers, riskyNumbers: display.meta.riskyNumbers };
      Viz.analyze.inferTypes(ds);
      return ds;
    });
  }

  Viz.import = {
    parseFile: parseFile,
    extOf: extOf,
    canUseWorker: canUseWorker,
  };
})(typeof self !== "undefined" ? self : globalThis);
