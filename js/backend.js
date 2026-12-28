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
  backend.analysis = !!backend.capabilities.analysis;
  backend.charts = !!backend.capabilities.charts;
  backend.nlp = !!backend.capabilities.nlp;
  backend.ml = !!backend.capabilities.ml;
  backend.forecast = !!backend.capabilities.forecast;
  backend.ask = !!backend.capabilities.ask;
  backend.canAsk = backend.ask;
  backend.llm = !!backend.capabilities.llm;
  backend.canDb = !!backend.capabilities.db;
  backend.canOpenapi = !!backend.capabilities.openapi;
  backend.canSearch = !!backend.capabilities.search;
  backend.career = !!backend.capabilities.career;

  /** 统一请求：解析 JSON 错误体，转成带 code/message 的 Error */
  function request(path, options) {
    return fetch(path, options).then(function (resp) {
      return resp.json().catch(function () { return {}; }).then(function (data) {
        if (!resp.ok) {
          var err = new Error(data.message || "本地服务请求失败");
          err.code = data.code;
          err.detail = data.detail;
          throw err;
        }
        return data;
      });
    });
  }

  function postJSON(path, body) {
    return request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Viz-Token": backend.token },
      body: JSON.stringify(body || {}),
    });
  }

  /** POST /api/import → Dataset（后端 pandas 读取） */
  function importFile(file, encoding) {
    if (!backend.online) return Promise.reject(new Error("本地服务未启动，请用 start.bat 打开"));
    var form = new FormData();
    form.append("file", file, file.name);
    if (encoding) form.append("encoding", encoding);
    return request("/api/import", {
      method: "POST",
      headers: { "X-Viz-Token": backend.token },
      body: form,
    }).then(function (data) { return data.dataset; });
  }

  /** POST /api/clean → { dataset, log, previewLog }（后端 pandas 清洗） */
  function clean(dataset, chain) {
    return postJSON("/api/clean", { dataset: dataset, chain: chain || [] });
  }

  /** POST /api/aggregate → 聚合结果（后端 pandas groupby） */
  function aggregate(dataset, xKey, yKey, agg, limit) {
    return postJSON("/api/aggregate", {
      dataset: dataset, xKey: xKey, yKey: yKey, agg: agg || "sum", limit: limit || 0,
    }).then(function (data) { return data.aggregate; });
  }

  /** POST /api/chart → 图表 data（后端按图型算好，含散点/雷达/热力/仪表盘） */
  function chart(dataset, sel) {
    return postJSON("/api/chart", {
      dataset: dataset,
      chartType: sel.chartType, xKey: sel.xKey, yKey: sel.yKey, zKey: sel.zKey,
      agg: sel.agg || "sum", limit: sel.limit || 0,
    }).then(function (data) { return data.data; });
  }

  /** POST /api/nlp → 文本分析结果（后端 jieba 分词 + sklearn TF-IDF/KMeans） */
  function nlpText(kind, payload) {
    if (!backend.online) return Promise.reject(new Error("本地服务未启动，请用 start.bat 打开"));
    payload = payload || {};
    return postJSON("/api/nlp", {
      kind: kind, text: payload.text, texts: payload.texts, opts: payload.opts || {},
    }).then(function (data) { return data.result; });
  }

  /** POST /api/recommend → sklearn 图型概率（样本不足时 probabilities 为 null） */
  function recommend(events, features) {
    return postJSON("/api/recommend", { events: events || [], features: features || {} });
  }

  /** P10：POST /api/ask → 规则问数结果（intent/fields/chartSpec/insight） */
  function ask(question, dataset, context) {
    if (!backend.online) return Promise.reject(new Error("本地服务未启动，请用 start.bat 打开"));
    return postJSON("/api/ask", {
      question: question, dataset: dataset, context: context || {},
    });
  }

  /** P10：POST /api/insight → 大模型深度洞察（需先配置 DeepSeek Key） */
  function llmInsight(question, dataset, answer) {
    if (!backend.online) return Promise.reject(new Error("本地服务未启动，请用 start.bat 打开"));
    return postJSON("/api/insight", { question: question, dataset: dataset, answer: answer || {} });
  }

  /** P10：GET /api/llm/status → { available, configured, model, keyMasked } */
  function llmStatus() {
    return request("/api/llm/status", { headers: { "X-Viz-Token": backend.token } });
  }

  /** P10：POST /api/llm/config → 保存/清除大模型配置（返回最新状态） */
  function llmConfig(cfg) {
    return postJSON("/api/llm/config", cfg || {});
  }

  /** POST /api/relate → 新 Dataset（后端 pandas join / concat） */
  function relate(left, right, type, leftKey, rightKey) {
    return postJSON("/api/relate", {
      left: left, right: right, type: type, leftKey: leftKey, rightKey: rightKey,
    }).then(function (data) { return data.dataset; });
  }

  /** P11：POST /api/db/connect → { connectionId, dialect, tables, ... } */
  function dbConnect(url) {
    if (!backend.online) return Promise.reject(new Error("本地服务未启动，请用 start.bat 打开"));
    return postJSON("/api/db/connect", { url: url });
  }

  /** P11：POST /api/db/tables → 刷新表清单 */
  function dbTables(connectionId) {
    return postJSON("/api/db/tables", { connectionId: connectionId });
  }

  /** P11：POST /api/db/query → { dataset, sql, rowCount, truncated } */
  function dbQuery(connectionId, target) {
    if (!backend.online) return Promise.reject(new Error("本地服务未启动，请用 start.bat 打开"));
    target = target || {};
    return postJSON("/api/db/query", {
      connectionId: connectionId, table: target.table, sql: target.sql, limit: target.limit,
    });
  }

  /** P11：GET /api/openapi/adapters → { adapters, count } */
  function openapiAdapters() {
    return request("/api/openapi/adapters", { headers: { "X-Viz-Token": backend.token } });
  }

  /** P11：POST /api/openapi → { dataset, summary } */
  function openapiRun(adapter, params) {
    if (!backend.online) return Promise.reject(new Error("本地服务未启动，请用 start.bat 打开"));
    return postJSON("/api/openapi", { adapter: adapter, params: params || {} });
  }

  /** P11：POST /api/search → 匹配白名单数据源（未命中返回候选，不编造） */
  function searchSources(query) {
    if (!backend.online) return Promise.reject(new Error("本地服务未启动，请用 start.bat 打开"));
    return postJSON("/api/search", { query: query });
  }

  /** P13：POST /api/anomaly → IsolationForest 离群行（indices 为 Dataset 行号） */
  function anomaly(dataset, keys, contamination) {
    if (!backend.online) return Promise.reject(new Error("本地服务未启动，请用 start.bat 打开"));
    return postJSON("/api/anomaly", {
      dataset: dataset, keys: keys || null, contamination: contamination || 0.05,
    });
  }

  /** P13：POST /api/forecast → 时间序列线性回归外推 */
  function forecast(dataset, xKey, yKey, agg, periods) {
    if (!backend.online) return Promise.reject(new Error("本地服务未启动，请用 start.bat 打开"));
    return postJSON("/api/forecast", {
      dataset: dataset, xKey: xKey, yKey: yKey, agg: agg || "sum", periods: periods || 3,
    });
  }

  /** P15：POST /api/career/analyze → 岗位需求、课程覆盖与培养情景结果 */
  function careerAnalyze(jobs, courses, scenario) {
    if (!backend.online) return Promise.reject(new Error("本地服务未启动，请用 start.bat 打开"));
    return postJSON("/api/career/analyze", {
      jobs: jobs || [], courses: courses || [], scenario: scenario || {},
    });
  }

  backend.importFile = importFile;
  backend.clean = clean;
  backend.aggregate = aggregate;
  backend.chart = chart;
  backend.nlpText = nlpText;
  backend.recommend = recommend;
  backend.ask = ask;
  backend.llmInsight = llmInsight;
  backend.llmStatus = llmStatus;
  backend.llmConfig = llmConfig;
  backend.relate = relate;
  backend.dbConnect = dbConnect;
  backend.dbTables = dbTables;
  backend.dbQuery = dbQuery;
  backend.openapiAdapters = openapiAdapters;
  backend.openapiRun = openapiRun;
  backend.searchSources = searchSources;
  backend.anomaly = anomaly;
  backend.forecast = forecast;
  backend.careerAnalyze = careerAnalyze;
  backend.linkage = backend.capabilities.linkage
    ? function (data) { return postJSON("/api/linkage", data); } : null;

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
        } else {
          Viz.app.addTextItem(dataset.text || "", dataset.name || "网页正文", "crawl");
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
