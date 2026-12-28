/* workers/segment.worker.js —— 后台分词 / 词频 / TF-IDF / 聚类。
 * 与主线程共用 nlp.js 的纯逻辑，Segmentit 通过 importScripts 引入。
 * file:// 下 Worker 不可用时，主线程回退同步执行。
 */
importScripts("../../vendor/segmentit.js");
importScripts("../nlp.js");

self.onmessage = function (e) {
  var msg = e.data || {};
  try {
    var opts = msg.opts || {};
    if (opts.stopText) opts.stopWords = self.Viz.nlp.parseStopWords(opts.stopText);
    var result;
    if (msg.kind === "analyze") result = self.Viz.nlp.analyzeText(msg.text, opts);
    else if (msg.kind === "cluster") result = self.Viz.nlp.clusterTexts(msg.texts, opts);
    else throw new Error("未知任务：" + msg.kind);
    self.postMessage({ id: msg.id, ok: true, result: result });
  } catch (err) {
    self.postMessage({ id: msg.id, ok: false, error: err && err.message ? err.message : String(err) });
  }
};
