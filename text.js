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

  var SAMPLE = [
    "这次社会实践让我第一次参与社区调研。分组走访时，居民愿意分享意见，但问卷收集和录入耗时较长。",
    "希望下次能提前公布实践报告的命名规则和提交截止时间，上传后也能收到确认，避免重复提交。",
    "活动报名方便，现场签到很快。部分同学在提交报告时忘记附件，希望系统能提醒补交。",
    "问卷里的开放题收到了不少有价值的反馈。小组分工明确，数据整理顺利，实践成果展示也很精彩。",
    "报告修改后又上传了一次，担心老师看到旧版本。希望能显示最后确认的文件名和提交时间。",
    "建议给每个实践小组提供一份进度汇总，收集材料时仅提醒还需要补交的同学。"
  ].join("\n");

  var state = { base: [], manual: [], blocked: new Set(), chars: 0, tokens: 0, freq: [], keywords: [], sentiment: null, docs: null, clusters: null };
  var drawTimer = null, kwChart = null, textVersion = 0;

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

  // ---------- NLP 执行（后端优先，其次 Worker，file:// 回退同步） ----------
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
  function runNlpLocal(kind, payload) {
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

  /** P9：后端在线时用 jieba + sklearn 分析，失败自动回退本地 Worker/同步实现 */
  function runNlp(kind, payload) {
    var be = Viz.backend;
    if (be && be.online && be.nlp && be.nlpText) {
      return be.nlpText(kind, payload).catch(function () { return runNlpLocal(kind, payload); });
    }
    return runNlpLocal(kind, payload);
  }

  // ---------- 分析 ----------
  function clearText(keepInput) {
    textVersion++;
    clearTimeout(drawTimer);
    state = { base: [], manual: [], blocked: new Set(), chars: 0, tokens: 0, freq: [], keywords: [], sentiment: null, docs: null, clusters: null };
    if (keepInput !== true) $("textInput").value = "";
    ["addWord","addWeight","blockWord"].forEach(function (id) { $(id).value = ""; });
    ["textFileNote","kwTable","sentimentBadge","textInsight","clusterBox","blockList"].forEach(function (id) { $(id).replaceChildren(); });
    $("textInsightCard").style.display = $("clusterCard").style.display = "none";
    if (kwChart && !kwChart.isDisposed()) kwChart.dispose();
    kwChart = null;
    // 替换正在异步绘制的画布，防止上一份文本的词被绘入新项目。
    $("cloud").replaceWith($("cloud").cloneNode(false));
    $("cloudHint").style.display = "flex";
    $("cloudHint").textContent = "尚未生成词云";
    $("cloudPng").disabled = $("cloudCsv").disabled = true;
    renderWords();
  }
  function analyze() {
    var text = $("textInput").value.trim();
    if (!text) { Viz.ui.notice("请先粘贴文本或上传文件", "也可以点“载入模拟反馈”体验分析。"); $("textInput").focus(); return; }
    var opts = { stopText: $("stopText").value, userDict: userDict(), usePos: $("usePos").checked };
    var version = ++textVersion;
    $("textFileNote").textContent = "正在分析…";
    runNlp("analyze", { text: text, opts: opts }).then(function (res) {
      if (textVersion !== version) return;
      state.chars = res.chars;
      state.tokens = res.tokenCount;
      state.freq = res.freq || [];
      state.keywords = res.keywords || [];
      state.sentiment = res.sentiment || null;
      var old = Object.create(null);
      state.base.concat(state.manual).forEach(function (w) { old[w.word] = w; });
      state.base = state.freq.map(function (f) {
        var o = old[f.word];
        return { word: f.word, count: f.count, weight: o && o.weight > 0 ? o.weight : f.count, enabled: o ? o.enabled : true, source: "auto" };
      });
      state.manual = state.manual.filter(function (w) { return !state.freq.some(function (f) { return f.word === w.word; }); });
      $("textFileNote").textContent = "共 " + res.tokenCount + " 个分词 · " + res.sentenceCount + " 句 · 正文 " + res.chars + " 字";
      renderAll();
    }).catch(function (err) { if (version === textVersion) $("textFileNote").textContent = "分析失败：" + err.message; });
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
    $("cloudPng").disabled = $("cloudCsv").disabled = sel === 0;
    $("wordStat").textContent = "共 " + list.length + " 词 · 已选 " + sel + " · " + state.chars + " 字 / " + state.tokens + " 分词";
  }

  function renderBlockTags() {
    $("blockList").innerHTML = Array.from(state.blocked).map(function (w) {
      return '<span class="tag" data-w="' + esc(w) + '" title="点击取消屏蔽">' + esc(w) + " &times;</span>";
    }).join("");
  }

  // ---------- 关键词排行（词频 + TF-IDF） ----------
  function kwRows() {
    var wmap = Object.create(null);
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
    var data = kwRows().sort(function (a,b) { return metric === "weight" ? b.weight - a.weight : b.count - a.count; }).slice(0, 15).map(function (r) {
      return { name: r.name, value: metric === "weight" ? r.weight : r.count };
    });
    var el = $("kwChart");
    kwChart = echarts.getInstanceByDom(el) || echarts.init(el,null,el.clientWidth ? undefined : {width:420,height:260});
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
    var version = ++textVersion;
    var arr = Array.prototype.slice.call(files);
    $("textFileNote").textContent = "正在读取 " + arr.length + " 个文件…";
    Promise.all(arr.map(readFile)).then(function (texts) {
      if (version !== textVersion) return;
      clearText();
      version = textVersion;
      if (texts.length === 1) {
        $("textInput").value = texts[0];
        $("textFileNote").textContent = "已读取 1 个文件（" + texts[0].length + " 字）";
        analyze();
      } else {
        state.docs = texts;
        $("textInput").value = texts[0];
        var opts = { stopText: $("stopText").value, userDict: userDict(), usePos: $("usePos").checked };
        runNlp("cluster", { texts: texts, opts: opts }).then(function (res) {
          if (version !== textVersion) return;
          state.clusters = res;
          renderClusters();
          $("textFileNote").textContent = "已读取 " + texts.length + " 篇，完成主题聚类";
          analyze();
        }).catch(function (err) { if (version === textVersion) $("textFileNote").textContent = "聚类失败：" + err.message; });
      }
    }).catch(function (err) { if (version === textVersion) $("textFileNote").textContent = "读取失败：" + err.message; });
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
    }).catch(function (e) { Viz.ui.notice("导入失败", e.message, "error"); });
  }

  // ---------- 事件 ----------
  function addWord() {
    var w = $("addWord").value.trim();
    if (!w) return;
    if (state.base.concat(state.manual).some(function (x) { return x.word === w; })) { Viz.ui.notice("该词已在候选列表中"); return; }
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
    $("cloudPng").disabled = $("cloudCsv").disabled = true;
    $("textSample").addEventListener("click", function () { loadText(SAMPLE, "模拟实践反馈"); });
    $("textClear").addEventListener("click", clearText);
    $("textInput").addEventListener("input", function () {
      if (state.chars || state.docs) clearText(true);
      textVersion++;
      $("textFileNote").textContent = "";
    });
    $("textFile").addEventListener("change", function (e) { handleFiles(e.target.files); e.target.value = ""; });
    $("applyDict").addEventListener("click", analyze);
    $("resetDict").addEventListener("click", function () { $("stopText").value = Viz.nlp.DEFAULT_STOP; $("dictText").value = ""; if ($("textInput").value.trim()) analyze(); });
    $("exportDict").addEventListener("click", exportDict);
    $("importDict").addEventListener("click", function () { $("dictFile").click(); });
    $("dictFile").addEventListener("change", function (e) { if (e.target.files[0]) importDict(e.target.files[0]); e.target.value = ""; });

    ["wordTopN", "minCount", "minLen"].forEach(function (id) {
      $(id).addEventListener("input", function () { $(id + "Val").textContent = $(id).value; renderWords(); renderKwChart(); scheduleDraw(); });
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
    window.addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(function () {
      if ($("textMode").offsetWidth && state.base.length) { drawCloud(); renderKwChart(); }
    }, 220); });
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
    clearText();
    $("textInput").value = text || "";
    if (name) $("textFileNote").textContent = "已载入：" + name;
    if ((text || "").trim()) analyze();
  }
  Viz.app = Viz.app || {};
  Viz.app.loadText = loadText;
  Viz.app.clearText = clearText;

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})(typeof self !== "undefined" ? self : globalThis);
