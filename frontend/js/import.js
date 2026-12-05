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

  /** 主入口：file → Promise<Dataset> */
  function parseFile(file, opts) {
    opts = opts || {};
    var ext = extOf(file.name);
    var kind = EXT_MAP[ext];
    if (!kind) {
      return Promise.reject(new Error("不支持的格式 ." + ext + "（支持 .xlsx .xls .csv .tsv .txt .json）"));
    }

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
        return buildDataset(parsed, file.name, {
          encoding: parsed.encoding || opts.encoding ||
            (kind === "csv" ? Viz.parse.detectEncoding(buf) : undefined),
          sheetName: parsed.sheetName,
        });
      });
    });
  }

  Viz.import = {
    parseFile: parseFile,
    extOf: extOf,
    canUseWorker: canUseWorker,
  };
})(typeof self !== "undefined" ? self : globalThis);
