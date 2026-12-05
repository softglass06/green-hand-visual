/* backend.js —— 后端探测 + 网页爬取入口（P4）。
 * 后端在线（start.bat 启动、Flask 托管前端）时，index.html 的 <head> 里会被注入
 * window.__VIZ_CONFIG__ = { token, capabilities }；前端据此判断后端在线并显示「网页爬取」入口。
 * file:// 双击打开时无此配置 → 后端离线 → 隐藏爬取入口，仍可上传/粘贴出图。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});
  if (typeof document === "undefined") return;

  var config = root.__VIZ_CONFIG__ || null;

  var backend = {
    online: !!config,
    token: config ? config.token : null,
    capabilities: config ? (config.capabilities || {}) : {},
  };

  /** POST /api/crawl → Dataset（带 X-Viz-Token 头，支持 AbortController 取消） */
  function crawl(url, options, signal) {
    if (!backend.online) return Promise.reject(new Error("本地服务未启动，请用 start.bat 打开"));
    return fetch("/api/crawl", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Viz-Token": backend.token },
      body: JSON.stringify({ url: url, options: options || {} }),
      signal: signal,
    }).then(function (resp) {
      return resp.json().then(function (data) {
        if (!resp.ok) {
          var err = new Error(data.message || "抓取失败");
          err.code = data.code;
          err.detail = data.detail;
          throw err;
        }
        return data.dataset;
      });
    });
  }

  Viz.backend = backend;

  // ---------- 界面接线 ----------
  function bind() {
    if (!backend.online) return;
    var bar = document.getElementById("crawlBar");
    if (!bar) return;
    bar.style.display = "";

    var urlInput = document.getElementById("crawlUrl");
    var btn = document.getElementById("crawlBtn");
    var cancelBtn = document.getElementById("crawlCancel");
    var note = document.getElementById("crawlNote");
    var controller = null;

    btn.addEventListener("click", function () {
      var url = (urlInput.value || "").trim();
      if (!url) { note.textContent = "请先输入网址"; return; }
      if (!/^https?:\/\//i.test(url)) url = "https://" + url;

      controller = new AbortController();
      var timer = setTimeout(function () { controller.abort(); }, 60000);
      btn.disabled = true;
      cancelBtn.style.display = "";
      note.textContent = "正在抓取 " + url + " …";

      crawl(url, { pages: 1 }, controller.signal).then(function (dataset) {
        clearTimeout(timer);
        if (dataset.kind === "table") {
          Viz.app.loadTableDataset(dataset);
          Viz.app.switchMode("table");
        } else {
          Viz.app.loadText(dataset.text || "", dataset.name || "网页正文");
          Viz.app.switchMode("text");
        }
        note.textContent = "抓取完成：" + (dataset.name || url);
      }).catch(function (err) {
        clearTimeout(timer);
        if (err && err.name === "AbortError") note.textContent = "已取消抓取";
        else note.textContent = (err && err.message) || "抓取失败";
      }).then(function () {
        btn.disabled = false;
        cancelBtn.style.display = "none";
      });
    });

    cancelBtn.addEventListener("click", function () {
      if (controller) controller.abort();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})(typeof self !== "undefined" ? self : globalThis);
