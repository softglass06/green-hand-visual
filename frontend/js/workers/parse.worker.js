/* workers/parse.worker.js —— 后台解析（XLSX / CSV）。
 * 与主线程共用 parse-core.js 的纯解析逻辑，SheetJS 通过 importScripts 引入。
 * file:// 下 Chrome 无法创建 Worker，此时 import.js 会自动回退主线程同步解析。
 */
importScripts("../../vendor/xlsx.full.min.js");
importScripts("../parse-core.js");

self.onmessage = function (e) {
  var msg = e.data || {};
  try {
    var result;
    if (msg.kind === "xlsx") {
      result = self.Viz.parse.parseXlsx(msg.buffer);
    } else if (msg.kind === "csv") {
      result = self.Viz.parse.parseCsvBuffer(msg.buffer, msg.encoding);
    } else {
      throw new Error("未知解析类型：" + msg.kind);
    }
    self.postMessage({ ok: true, result: result });
  } catch (err) {
    self.postMessage({ ok: false, error: err && err.message ? err.message : String(err) });
  }
};
