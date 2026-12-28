/* dashboard.js —— 智能大屏生成器（P7.4）。
 * 一键把数据源池自动编排成多模块大屏：KPI 指标卡 + 图表（含图文解读）+ 关联模块 + 文本模块。
 * generate() 是纯函数（可在 Node 单测）；render() 负责浏览器 DOM 渲染（ECharts / 词云）。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  function uid() { return "ds_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7); }

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function cleanedOf(item) {
    return Viz.clean.applyChain(item.raw, item.chain).dataset;
  }

  // ================= 生成（纯函数，Node 可测） =================

  function buildKpiSection(tables, texts) {
    var kpis = [];
    var totalRows = 0;
    tables.forEach(function (it) { totalRows += (it.raw ? it.raw.rows.length : 0); });
    kpis.push({ label: "数据源", value: (tables.length + texts.length) + " 个", detail: tables.length + " 表 · " + texts.length + " 文本" });
    kpis.push({ label: "数据行", value: Viz.insight.humanNum(totalRows), detail: "全部表格行数合计" });
    if (tables.length) {
      var ds = cleanedOf(tables[0]);
      Viz.analyze.inferTypes(ds);
      var pick = Viz.analyze.autoPick(ds);
      if (pick.yKey && pick.xKey !== pick.yKey && pick.agg !== "count") {
        var vals = Viz.dataset.columnValues(ds, pick.yKey).map(Viz.analyze.toNumber).filter(function (n) { return n != null; });
        if (vals.length) {
          var sum = vals.reduce(function (a, b) { return a + b; }, 0);
          var avg = sum / vals.length;
          var yName = (Viz.analyze.columnByKey(ds, pick.yKey) || {}).name || "数值";
          kpis.push({ label: yName + " 合计", value: Viz.insight.humanNum(sum) });
          kpis.push({ label: yName + " 平均", value: Viz.insight.humanNum(avg) });
        }
      }
    }
    return { id: uid(), moduleType: "kpi", title: "核心指标", size: "full", kpis: kpis };
  }

  function buildOverviewSection(tables, texts) {
    var rows = 0;
    tables.forEach(function (it) { rows += it.raw.rows.length; });
    var parts = ["共导入 " + (tables.length + texts.length) + " 个数据源"];
    if (tables.length) parts.push("（表格 " + tables.length + " 个、共 " + rows + " 行；文本 " + texts.length + " 篇）");
    parts.push("。以下为自动生成的综合分析大屏。");
    return { id: uid(), moduleType: "insight", title: "总览", size: "full", text: parts.join("") };
  }

  function chartSection(ds, name, xKey, yKey, chartType, size) {
    var limit = (chartType === "bar" || chartType === "pie") ? 10 : 0;
    var agg = Viz.analyze.isNumericLike(Viz.analyze.columnByKey(ds, yKey).type) ? "sum" : "count";
    var spec;
    try {
      spec = Viz.charts.buildSpec(ds, { xKey: xKey, yKey: yKey, agg: agg, chartType: chartType, limit: limit });
    } catch (e) { return null; }
    var insight = Viz.insight.describeTable(ds, { xKey: xKey, yKey: yKey, agg: agg });
    return { id: uid(), moduleType: "chart", title: spec.title + "（" + name + "）", size: size || "half", spec: spec, insight: insight };
  }

  function buildTableCharts(tables) {
    var out = [], cap = 8;
    tables.forEach(function (it) {
      if (out.length >= cap) return;
      var ds = cleanedOf(it);
      Viz.analyze.inferTypes(ds);
      if (!ds.rows.length) return;
      var pick = Viz.analyze.autoPick(ds);
      if (!pick.xKey || !pick.yKey || pick.xKey === pick.yKey) return;
      if (pick.agg === "count" && Viz.analyze.distinctCount(ds, pick.xKey) === ds.rows.length) return;

      var rec = Viz.analyze.recommendCharts(ds, pick.xKey, pick.yKey);
      var primary = rec.candidates.length ? rec.candidates[0].type : "bar";
      var s1 = chartSection(ds, it.name, pick.xKey, pick.yKey, primary, "half");
      if (s1) out.push(s1);

      // 第二个数值列 → 第二张图（多模块）
      var numKeys = ds.columns.filter(function (c) { return Viz.analyze.isNumericLike(c.type); }).map(function (c) { return c.key; });
      var secondY = null;
      for (var i = 0; i < numKeys.length; i++) { if (numKeys[i] !== pick.yKey) { secondY = numKeys[i]; break; } }
      if (secondY && out.length < cap) {
        var rec2 = Viz.analyze.recommendCharts(ds, pick.xKey, secondY);
        var t2 = rec2.candidates.length ? rec2.candidates[0].type : "bar";
        var s2 = chartSection(ds, it.name, pick.xKey, secondY, t2, "half");
        if (s2) out.push(s2);
      }
    });
    return out;
  }

  function buildRelationSection(tables) {
    if (tables.length < 2) return null;
    for (var i = 0; i < tables.length; i++) {
      for (var j = i + 1; j < tables.length; j++) {
        var dsA = cleanedOf(tables[i]), dsB = cleanedOf(tables[j]);
        Viz.analyze.inferTypes(dsA); Viz.analyze.inferTypes(dsB);
        var sug = Viz.relate.suggestRelation(dsA, dsB);
        var join = null;
        for (var k = 0; k < sug.candidates.length; k++) if (sug.candidates[k].type === "join") { join = sug.candidates[k]; break; }
        if (!join || !join.keyPairs || !join.keyPairs.length) continue;
        var kp = join.keyPairs[0];
        var merged = Viz.relate.innerJoin(dsA, dsB, kp.leftKey, kp.rightKey);
        if (!merged.rows.length) continue;
        Viz.analyze.inferTypes(merged);
        var pick = Viz.analyze.autoPick(merged);
        if (!pick.xKey || !pick.yKey || pick.xKey === pick.yKey || pick.agg === "count") continue;
        var rec = Viz.analyze.recommendCharts(merged, pick.xKey, pick.yKey);
        var t = rec.candidates.length ? rec.candidates[0].type : "bar";
        var spec = Viz.charts.buildSpec(merged, { xKey: pick.xKey, yKey: pick.yKey, agg: "sum", chartType: t, limit: 10 });
        var insight = "按「" + kp.leftName + "」关联了「" + tables[i].name + "」与「" + tables[j].name + "」，合并后 " + merged.rows.length + " 行。 "
          + Viz.insight.describeTable(merged, { xKey: pick.xKey, yKey: pick.yKey, agg: "sum" });
        return { id: uid(), moduleType: "relation", title: "跨表关联分析", size: "full", spec: spec, insight: insight };
      }
    }
    return null;
  }

  function buildTextSections(texts) {
    return texts.map(function (it) {
      return { id: uid(), moduleType: "text", title: it.name || "文本分析", size: "half", text: it.text || "" };
    });
  }

  function generate(workspace, opts) {
    opts = opts || {};
    var items = (workspace && workspace.items) || [];
    var tables = items.filter(function (i) { return i.kind === "table"; });
    var texts = items.filter(function (i) { return i.kind === "text"; });
    var sections = [];

    if (tables.length || texts.length) {
      var kpi = buildKpiSection(tables, texts);
      if (kpi && kpi.kpis.length) sections.push(kpi);
      sections.push(buildOverviewSection(tables, texts));
      sections = sections.concat(buildTableCharts(tables));
      var rel = buildRelationSection(tables);
      if (rel) sections.push(rel);
      sections = sections.concat(buildTextSections(texts));
    }

    return { title: opts.title || "智能数据大屏", generatedAt: Date.now(), sections: sections };
  }

  // ================= 渲染（浏览器） =================

  function secHead(title) {
    return '<div class="dsec-head"><span class="dsec-title">' + esc(title) + "</span></div>";
  }

  function renderKpi(el, sec) {
    el.innerHTML = secHead(sec.title) + '<div class="kpi-row">' + sec.kpis.map(function (k) {
      return '<div class="kpi"><div class="kpi-val">' + esc(k.value) + "</div><div class=\"kpi-label\">" + esc(k.label) + "</div>"
        + (k.detail ? '<div class="kpi-detail">' + esc(k.detail) + "</div>" : "") + "</div>";
    }).join("") + "</div>";
    // P14：KPI 数字滚动（带单位/百分号的原样保留，只滚动数字部分）
    el.querySelectorAll(".kpi-val").forEach(function (node) { animateKpi(node, node.textContent); });
  }

  function animateKpi(el, text) {
    var m = /^([-+]?[\d,]+(?:\.[\d]+)?)(.*)$/.exec(String(text == null ? "" : text));
    if (!m || typeof requestAnimationFrame !== "function") return;
    var target = parseFloat(m[1].replace(/,/g, ""));
    var suffix = m[2] || "";
    if (!isFinite(target)) return;
    var decimals = (m[1].split(".")[1] || "").length;
    var dur = 720, start = null;
    function frame(ts) {
      if (start == null) start = ts;
      var p = Math.min(1, (ts - start) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = (target * eased).toFixed(decimals) + suffix;
      if (p < 1) requestAnimationFrame(frame);
      else el.textContent = text;
    }
    requestAnimationFrame(frame);
  }

  /** P14：拖拽编排——把 sections 里的 from 项移动到 to（原地修改并返回） */
  function reorder(list, from, to) {
    if (!Array.isArray(list)) return list;
    if (from < 0 || to < 0 || from >= list.length || to >= list.length || from === to) return list;
    var item = list.splice(from, 1)[0];
    list.splice(to, 0, item);
    return list;
  }

  function renderInsight(el, sec) {
    el.innerHTML = secHead(sec.title) + '<div class="dtext">' + esc(sec.text) + "</div>";
  }

  function renderChart(el, sec) {
    el.innerHTML = secHead(sec.title) + '<div class="dchart"></div>'
      + (sec.insight ? '<div class="dinsight"><span class="dinsight-label">📖</span>' + esc(sec.insight) + "</div>" : "");
    var box = el.querySelector(".dchart");
    try { Viz.charts.render(box, sec.spec); }
    catch (e) { box.textContent = "图表渲染失败：" + e.message; }
  }

  function renderText(el, sec) {
    el.innerHTML = secHead(sec.title) + '<div class="dtext">正在分析文本…</div>';
    var txt = el.querySelector(".dtext");
    try {
      var opts = { stopWords: Viz.nlp.parseStopWords(Viz.nlp.DEFAULT_STOP), usePos: true };
      var res = Viz.nlp.analyzeText(sec.text, opts);
      var list = (res.freq || []).slice(0, 60).map(function (f) { return [f.word, f.count]; });
      var insight = Viz.insight.describeText({ chars: res.chars, tokenCount: res.tokenCount, sentiment: res.sentiment, keywords: res.keywords });
      txt.textContent = insight;
      if (list.length) {
        var canvas = document.createElement("canvas");
        canvas.className = "dwordcloud";
        var w = el.clientWidth ? Math.max(260, el.clientWidth - 20) : 480;
        var h = Math.round(w * 0.5);
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = w * dpr; canvas.height = h * dpr;
        canvas.style.width = w + "px"; canvas.style.height = h + "px";
        el.appendChild(canvas);
        Viz.charts.renderWordcloud(canvas, list, { palette: Viz.charts.PALETTES[0], shape: "circle", backgroundColor: "transparent" });
      }
    } catch (e) {
      txt.textContent = "文本分析失败：" + e.message;
    }
  }

  function renderSection(el, sec) {
    if (sec.moduleType === "audit") { Viz.auditBoard.render(el, sec); return; }
    if (sec.moduleType === "kpi") { renderKpi(el, sec); return; }
    if (sec.moduleType === "insight") { renderInsight(el, sec); return; }
    if (sec.moduleType === "chart" || sec.moduleType === "relation") { renderChart(el, sec); return; }
    if (sec.moduleType === "text") { renderText(el, sec); return; }
  }

  function render(grid, dashboard) {
    if (!grid) return;
    if (root.echarts) grid.querySelectorAll("[_echarts_instance_]").forEach(function (el) {
      root.echarts.getInstanceByDom(el)?.dispose();
    });
    grid.innerHTML = "";
    if (!dashboard || !dashboard.sections.length) {
      grid.innerHTML = '<div class="dash-empty">没有可生成的数据，请先在数据源池导入文件。</div>';
      return;
    }
    dashboard.sections.forEach(function (sec, idx) {
      var el = document.createElement("div");
      el.className = "dsec dsec-" + sec.moduleType + " dsize-" + (sec.size || "full");
      el.style.animationDelay = (idx * 0.05) + "s";
      grid.appendChild(el);
      renderSection(el, sec);
    });
  }

  Viz.dashboard = {
    generate: generate,
    cleanedOf: cleanedOf,
    render: render,
    reorder: reorder,
  };
})(typeof self !== "undefined" ? self : globalThis);
