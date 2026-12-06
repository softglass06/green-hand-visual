/* text.js —— 文本分析模式控制器（P3）。
 * 分词/词频/TF-IDF/聚类/情感逻辑在 nlp.js；这里负责界面交互：
 * 分词 → 候选词筛选/手动干预 → 关键词排行(词频+TF-IDF) → 词云 → 情感 → 聚类 → 词典导入导出。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});
  if (typeof document === "undefined") return;

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); };

  var SAMPLE = "新华社北京11月25日电 国务院总理25日主持召开国务院常务会议，研究部署加快推进人工智能产业创新发展有关工作。会议指出，要深入实施创新驱动发展战略，把人工智能作为培育新质生产力的关键抓手，加强算力基础设施、数据要素市场和核心技术攻关，推动大模型技术在制造、医疗、交通、金融等领域规模化应用。\n近年来，我国人工智能产业规模持续扩大，核心企业超过4500家，算力总规模稳居全球前列。专家表示，下一步应完善产业政策体系，加大基础研究投入，健全数据治理与伦理规范，同时支持专精特新中小企业参与产业链协同攻关，形成上下游联动的产业生态。\n工信部相关负责人透露，将尽快出台算力互联互通行动计划，建设一批国家级人工智能创新应用先导区，并推动低空经济、智能网联汽车、具身智能等新兴领域与人工智能深度融合，培育一批具有国际竞争力的产业集群。\n多位受访专家认为，数据要素市场化配置、算法安全与模型评测标准，将成为下一阶段政策发力重点。地方政府也在加快布局算力中心与人工智能产业园，避免重复建设与低水平竞争，推动创新资源向优势企业集聚。";

  var state = { base: [], manual: [], blocked: new Set(), chars: 0, tokens: 0, freq: [], keywords: [], sentiment: null, docs: null, clusters: null };
  var drawTimer = null, kwChart = null;

  var BASE = "";
  (function () { var cs = document.currentScript; if (cs && cs.src) BASE = cs.src.replace(/[^/]*$/, ""); })();

  function canUseWorker() {
    var proto = (typeof location !== "undefined" && location.protocol) || "";
    return (proto === "http:" || proto === "https:") && typeof Worker === "function";
  }

  function stopSet() {
    var s = new Set();
    $("stopText").value.split(/[\n,，、;；\s]+/).forEach(function (w) { w = w.trim(); if (w) s.add(w); });
    return s;
  }
  function userDict() {
    return $("dictText").value.split(/[\n,，、;；\s]+/).map(function (w) { return w.trim(); }).filter(Boolean);
  }

  // ---------- NLP 执行（Worker 优先，file:// 回退同步） ----------
  function nlpSync(kind, payload) {
    var opts = payload.opts || {};
    opts.stopWords = Viz.nlp.parseStopWords(opts.stopText || "");
    if (kind === "analyze") return Viz.nlp.analyzeText(payload.text, opts);
    return Viz.nlp.clusterTexts(payload.texts, opts);
  }
  var _worker = null, _pending = {}, _msgId = 0, _workerDisabled = false;
  function disableWorker() {
    _workerDisabled = true;
    if (_worker) { try { _worker.terminate(); } catch (e) {} _worker = null; }
    Object.keys(_pending).forEach(function (id) { _pending[id]({ ok: false, error: "回退同步分析" }); delete _pending[id]; });
  }
  function getWorker() {
    if (_worker) return _worker;
    _worker = new Worker(BASE + "workers/segment.worker.js");
    _worker.onmessage = function (e) {
      var d = e.data;
      if (d && d.id && _pending[d.id]) { _pending[d.id](d); delete _pending[d.id]; }
    };
    _worker.onerror = function () { disableWorker(); };
    return _worker;
  }
  function runNlp(kind, payload) {
    if (!canUseWorker() || _workerDisabled) return Promise.resolve().then(function () { return nlpSync(kind, payload); });
    return new Promise(function (resolve, reject) {
      var id = ++_msgId;
      var timer = setTimeout(function () {
        if (_pending[id]) { delete _pending[id]; disableWorker(); reject(new Error("分析超时")); }
      }, 8000);
      _pending[id] = function (d) {
        clearTimeout(timer);
        delete _pending[id];
        if (d.ok) resolve(d.result);
        else reject(new Error(d.error || "分析失败"));
      };
      getWorker().postMessage({ id: id, kind: kind, text: payload.text, texts: payload.texts, opts: payload.opts });
    }).catch(function () { return nlpSync(kind, payload); });
  }

  // ---------- 分析 ----------
  function analyze() {
    var text = $("textInput").value.trim();
    if (!text) { alert("请先粘贴文本或上传文件"); return; }
    var opts = { stopText: $("stopText").value, userDict: userDict(), usePos: $("usePos").checked };
    $("textFileNote").textContent = "正在分析…";
    runNlp("analyze", { text: text, opts: opts }).then(function (res) {
      state.chars = res.chars;
      state.tokens = res.tokenCount;
      state.freq = res.freq || [];
      state.keywords = res.keywords || [];
      state.sentiment = res.sentiment || null;
      var old = {};
      state.base.concat(state.manual).forEach(function (w) { old[w.word] = w; });
      state.base = state.freq.map(function (f) {
        var o = old[f.word];
        return { word: f.word, count: f.count, weight: o && o.weight > 0 ? o.weight : f.count, enabled: o ? o.enabled : true, source: "auto" };
      });
      state.manual = state.manual.filter(function (w) { return !state.freq.some(function (f) { return f.word === w.word; }); });
      $("textFileNote").textContent = "共 " + res.tokenCount + " 个分词 · " + res.sentenceCount + " 句 · 正文 " + res.chars + " 字";
      renderAll();
    }).catch(function (err) { $("textFileNote").textContent = "分析失败：" + err.message; });
  }

  function renderAll() {
    renderWords();
    renderBlockTags();
    renderKwTable();
    renderKwChart();
    renderSentiment();
    renderInsight();
    scheduleDraw();
  }

  // ---------- 候选词 / 手动干预 ----------
  function visible() {
    var topN = +$("wordTopN").value, minC = +$("minCount").value, minL = +$("minLen").value;
    var a = state.base.filter(function (w) { return w.count >= minC && w.word.length >= minL && !state.blocked.has(w.word); }).slice(0, topN);
    var m = state.manual.filter(function (w) { return !state.blocked.has(w.word); });
    return a.concat(m);
  }

  function renderWords() {
    var list = visible(), box = $("wordList");
    if (!list.length) {
      box.innerHTML = '<div class="empty">没有符合条件的候选词，试试降低「最低词频」或「最短词长」</div>';
    } else {
      box.innerHTML = list.map(function (w, i) {
        return '<div class="witem' + (w.enabled ? "" : " off") + '" data-i="' + i + '">'
          + '<input type="checkbox" class="wchk"' + (w.enabled ? " checked" : "") + ' title="是否放入词云">'
          + '<span class="wname" title="' + esc(w.word) + '">' + esc(w.word) + "</span>"
          + (w.source === "manual" ? '<span class="wtag">手动</span>' : '<span class="wcount">×' + w.count + "</span>")
          + '<input class="winput" type="number" min="1" max="99999" value="' + w.weight + '" title="权重，越大字越大">'
          + '<button class="wdel" title="移除该词">&times;</button></div>';
      }).join("");
    }
    var sel = list.filter(function (w) { return w.enabled; }).length;
    $("wordStat").textContent = "共 " + list.length + " 词 · 已选 " + sel + " · " + state.chars + " 字 / " + state.tokens + " 分词";
  }

  function renderBlockTags() {
    $("blockList").innerHTML = Array.from(state.blocked).map(function (w) {
      return '<span class="tag" data-w="' + esc(w) + '" title="点击取消屏蔽">' + esc(w) + " &times;</span>";
    }).join("");
  }

  // ---------- 关键词排行（词频 + TF-IDF） ----------
  function kwRows() {
    var wmap = {};
    (state.keywords || []).forEach(function (k) { wmap[k.term] = k.weight; });
    return (state.freq || []).map(function (f) {
      return { name: f.word, count: f.count, weight: wmap[f.word] || 0 };
    });
  }
  function renderKwTable() {
    var rows = kwRows();
    var head = "<tr><th>排名</th><th>关键词</th><th>词频</th><th>TF-IDF 权重</th></tr>";
    var body = rows.slice(0, 20).map(function (r, i) {
      return "<tr><td>" + (i + 1) + "</td><td>" + esc(r.name) + "</td><td>" + r.count + "</td><td>" + r.weight.toFixed(2) + "</td></tr>";
    }).join("");
    $("kwTable").innerHTML = head + body;
  }
  function renderKwChart() {
    var metric = $("kwMetric").value;
    var data = kwRows().slice(0, 15).map(function (r) {
      return { name: r.name, value: metric === "weight" ? r.weight : r.count };
    });
    var el = $("kwChart");
    kwChart = echarts.getInstanceByDom(el) || echarts.init(el);
    kwChart.setOption(Viz.charts.keywordBarOption(data), true);
  }
  function renderSentiment() {
    var el = $("sentimentBadge");
    if (!state.sentiment) { el.textContent = ""; return; }
    var s = state.sentiment;
    el.textContent = "情感：" + (Viz.nlp.SENTIMENT_LABELS[s.label] || s.label) + "（粗略结果，正 " + s.positive + " / 负 " + s.negative + "）";
  }

  function renderInsight() {
    var card = $("textInsightCard"), el = $("textInsight");
    if (!card || !el) return;
    var txt = Viz.insight.describeText({
      chars: state.chars, tokenCount: state.tokens,
      sentiment: state.sentiment, keywords: state.keywords,
    });
    card.style.display = (txt && state.chars) ? "" : "none";
    el.textContent = txt;
  }

  // ---------- 词云 ----------
  function fitCanvas() {
    var canvas = $("cloud");
    var wrap = canvas.parentElement;
    var w = Math.max(320, Math.floor(wrap.clientWidth) - 2), h = 400;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.height = h + "px";
    return dpr;
  }
  function scheduleDraw() {
    clearTimeout(drawTimer);
    drawTimer = setTimeout(drawCloud, 140);
  }
  function drawCloud() {
    fitCanvas();
    var canvas = $("cloud");
    var ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    var list = visible().filter(function (w) { return w.enabled && w.weight > 0; }).map(function (w) { return [w.word, +w.weight]; });
    var hint = $("cloudHint");
    if (!list.length) { hint.style.display = "flex"; hint.textContent = "没有已选中的词，勾几个试试"; return; }
    hint.style.display = "none";
    var pal = Viz.charts.PALETTES[+$("cloudPalette").value] || Viz.charts.PALETTES[0];
    var bg = (Viz.charts.getTheme() === "light") ? "#ffffff" : "#111620";
    try {
      Viz.charts.renderWordcloud(canvas, list, { palette: pal, shape: $("cloudShape").value, backgroundColor: bg });
    } catch (e) {
      hint.style.display = "flex"; hint.textContent = "词云生成失败：" + e.message;
    }
  }

  // ---------- 聚类 ----------
  function renderClusters() {
    var box = $("clusterBox");
    if (!state.clusters || !state.clusters.clusters || !state.clusters.clusters.length) { $("clusterCard").style.display = "none"; return; }
    $("clusterCard").style.display = "";
    box.innerHTML = state.clusters.clusters.map(function (c) {
      return '<div class="cluster-item"><h4>主题簇 ' + (c.id + 1) + "</h4>"
        + '<div class="cterms">' + c.terms.map(function (t) { return "<span>" + esc(t) + "</span>"; }).join("") + "</div>"
        + '<div class="cmembers">含 ' + c.members.length + " 篇（" + c.members.map(function (m) { return "#" + (m + 1); }).join("、") + "）</div></div>";
    }).join("");
  }

  // ---------- 文件读取 ----------
  function readFile(file) {
    var ext = (file.name.split(".").pop() || "").toLowerCase();
    return file.arrayBuffer().then(function (buf) {
      if (ext === "docx") {
        if (typeof mammoth === "undefined") throw new Error("docx 解析组件未加载");
        return mammoth.extractRawText({ arrayBuffer: buf }).then(function (r) { return r.value; });
      }
      var txt = new TextDecoder("utf-8").decode(buf);
      if (txt.indexOf("�") >= 0) txt = new TextDecoder("gb18030").decode(buf);
      return txt;
    });
  }
  function handleFiles(files) {
    if (!files || !files.length) return;
    var arr = Array.prototype.slice.call(files);
    $("textFileNote").textContent = "正在读取 " + arr.length + " 个文件…";
    Promise.all(arr.map(readFile)).then(function (texts) {
      if (texts.length === 1) {
        $("textInput").value = texts[0];
        $("textFileNote").textContent = "已读取 1 个文件（" + texts[0].length + " 字）";
        analyze();
      } else {
        state.docs = texts;
        $("textInput").value = texts[0];
        var opts = { stopText: $("stopText").value, userDict: userDict(), usePos: $("usePos").checked };
        runNlp("cluster", { texts: texts, opts: opts }).then(function (res) {
          state.clusters = res;
          renderClusters();
          $("textFileNote").textContent = "已读取 " + texts.length + " 篇，完成主题聚类";
          analyze();
        }).catch(function (err) { $("textFileNote").textContent = "聚类失败：" + err.message; });
      }
    }).catch(function (err) { $("textFileNote").textContent = "读取失败：" + err.message; });
  }

  // ---------- 词典导入导出 ----------
  function save(name, blob) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); URL.revokeObjectURL(a.href); }, 100);
  }
  function exportDict() {
    var data = { stopWords: $("stopText").value, dict: $("dictText").value };
    save("词典与停用词.json", new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  }
  function importDict(file) {
    file.text().then(function (t) {
      var d = JSON.parse(t);
      if (d.stopWords != null) $("stopText").value = d.stopWords;
      if (d.dict != null) $("dictText").value = d.dict;
      if ($("textInput").value.trim()) analyze();
    }).catch(function (e) { alert("导入失败：" + e.message); });
  }

  // ---------- 事件 ----------
  function addWord() {
    var w = $("addWord").value.trim();
    if (!w) return;
    if (state.base.concat(state.manual).some(function (x) { return x.word === w; })) { alert("该词已在候选列表中"); return; }
    var wt = parseInt($("addWeight").value, 10);
    if (!wt || wt < 1) wt = Math.max(3, Math.round(state.base.length ? state.base[Math.min(9, state.base.length - 1)].count : 5));
    state.manual.push({ word: w, count: 0, weight: wt, enabled: true, source: "manual" });
    state.blocked.delete(w);
    $("addWord").value = ""; $("addWeight").value = "";
    renderWords(); renderKwChart();
  }
  function blockWord() {
    var w = $("blockWord").value.trim();
    if (!w) return;
    state.blocked.add(w);
    $("blockWord").value = "";
    renderWords(); renderBlockTags();
  }

  function bind() {
    $("textAnalyze").addEventListener("click", analyze);
    $("textSample").addEventListener("click", function () { $("textInput").value = SAMPLE; analyze(); });
    $("textClear").addEventListener("click", function () { $("textInput").value = ""; $("textFileNote").textContent = ""; state = { base: [], manual: [], blocked: new Set(), chars: 0, tokens: 0, freq: [], keywords: [], sentiment: null, docs: null, clusters: null }; renderWords(); });
    $("textFile").addEventListener("change", function (e) { handleFiles(e.target.files); e.target.value = ""; });
    $("applyDict").addEventListener("click", analyze);
    $("resetDict").addEventListener("click", function () { $("stopText").value = Viz.nlp.DEFAULT_STOP; $("dictText").value = ""; if ($("textInput").value.trim()) analyze(); });
    $("exportDict").addEventListener("click", exportDict);
    $("importDict").addEventListener("click", function () { $("dictFile").click(); });
    $("dictFile").addEventListener("change", function (e) { if (e.target.files[0]) importDict(e.target.files[0]); e.target.value = ""; });

    ["wordTopN", "minCount", "minLen"].forEach(function (id) {
      $(id).addEventListener("input", function () { $(id + "Val").textContent = $(id).value; renderWords(); renderKwChart(); });
    });
    $("usePos").addEventListener("change", function () { if ($("textInput").value.trim()) analyze(); });
    $("kwMetric").addEventListener("change", renderKwChart);

    $("addBtn").addEventListener("click", addWord);
    $("addWord").addEventListener("keydown", function (e) { if (e.key === "Enter") addWord(); });
    $("blockBtn").addEventListener("click", blockWord);
    $("blockWord").addEventListener("keydown", function (e) { if (e.key === "Enter") blockWord(); });
    $("blockList").addEventListener("click", function (e) {
      var t = e.target.closest(".tag");
      if (!t) return;
      state.blocked.delete(t.getAttribute("data-w"));
      renderWords(); renderBlockTags();
    });

    $("wordList").addEventListener("change", function (e) {
      var item = e.target.closest(".witem");
      if (!item) return;
      var w = visible()[+item.getAttribute("data-i")];
      if (!w) return;
      if (e.target.classList.contains("wchk")) { w.enabled = e.target.checked; item.classList.toggle("off", !w.enabled); renderWords(); scheduleDraw(); }
      else if (e.target.classList.contains("winput")) { var v = parseInt(e.target.value, 10); if (v > 0) { w.weight = v; scheduleDraw(); } else e.target.value = w.weight; }
    });
    $("wordList").addEventListener("click", function (e) {
      if (!e.target.classList.contains("wdel")) return;
      var item = e.target.closest(".witem");
      if (!item) return;
      var w = visible()[+item.getAttribute("data-i")];
      if (!w) return;
      state.blocked.add(w.word);
      renderWords(); renderBlockTags();
    });
    function setAll(v) { visible().forEach(function (w) { w.enabled = v; }); renderWords(); scheduleDraw(); }
    $("selAll").addEventListener("click", function () { setAll(true); });
    $("selNone").addEventListener("click", function () { setAll(false); });
    $("selInv").addEventListener("click", function () { visible().forEach(function (w) { w.enabled = !w.enabled; }); renderWords(); scheduleDraw(); });
    $("resetW").addEventListener("click", function () { visible().forEach(function (w) { w.weight = w.source === "auto" ? w.count : 5; }); renderWords(); scheduleDraw(); });

    $("cloudPalette").addEventListener("change", scheduleDraw);
    $("cloudShape").addEventListener("change", scheduleDraw);
    $("cloudCsv").addEventListener("click", function () {
      var rows = [["关键词", "词频", "权重", "来源"]].concat(visible().filter(function (w) { return w.enabled; }).map(function (w) {
        return [w.word, w.count, w.weight, w.source === "manual" ? "手动" : "自动"];
      }));
      var csv = "﻿" + rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(","); }).join("\r\n");
      save("关键词表.csv", new Blob([csv], { type: "text/csv;charset=utf-8" }));
    });
    $("cloudPng").addEventListener("click", function () {
      drawCloud();
      setTimeout(function () { save("文本词云.png", dataUrlToBlob($("cloud").toDataURL("image/png"))); }, 350);
    });
    var rz;
    window.addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(function () { drawCloud(); renderKwChart(); }, 220); });
  }

  function dataUrlToBlob(dataUrl) {
    var parts = dataUrl.split(",");
    var mime = parts[0].match(/:(.*?);/)[1];
    var bstr = atob(parts[1]);
    var n = bstr.length, arr = new Uint8Array(n);
    for (var i = 0; i < n; i++) arr[i] = bstr.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  // 初始化默认停用词
  $("stopText").value = Viz.nlp.DEFAULT_STOP;

  // 供 backend.js 等跨模块调用：把文本载入并分析
  function loadText(text, name) {
    $("textInput").value = text || "";
    if (name) $("textFileNote").textContent = "已载入：" + name;
    if ((text || "").trim()) analyze();
  }
  Viz.app = Viz.app || {};
  Viz.app.loadText = loadText;

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})(typeof self !== "undefined" ? self : globalThis);
