/* insight.js —— 图文解读（P7.3）。
 * 纯模板化自然语言生成（NLG），离线可跑、不依赖外部大模型。
 * 从"表"或"文本"产出一段中文结论，配在图表/词云旁边，实现"图文分析"。
 * 纯数据 + 纯函数（可在 Node 单测）；边界情况只输出"数据不足以判断"，绝不编造结论。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  var SENT = { positive: "正面", negative: "负面", neutral: "中性" };

  // ---------- 数字格式化 ----------
  function round(x, p) {
    var s = x.toFixed(p);
    if (s.indexOf(".") >= 0) s = s.replace(/0+$/, "").replace(/\.$/, "");
    return s;
  }
  /** 人类可读数字：万 / 亿 缩略，去掉多余小数尾零 */
  function humanNum(n) {
    if (n == null || !isFinite(n)) return "—";
    var a = Math.abs(n), sign = n < 0 ? "-" : "";
    if (a >= 1e8) return sign + round(a / 1e8, 2) + " 亿";
    if (a >= 1e4) return sign + round(a / 1e4, 1) + " 万";
    if (a >= 100) return sign + Math.round(a);
    return sign + round(a, 2);
  }

  // ---------- 统计 ----------
  /** 皮尔逊相关系数（成对非空），样本 < 2 或零方差时返回 null */
  function pearson(xs, ys) {
    var pairs = [], sx = 0, sy = 0;
    for (var i = 0; i < xs.length; i++) {
      var x = Viz.analyze.toNumber(xs[i]), y = Viz.analyze.toNumber(ys[i]);
      if (x == null || y == null) continue;
      pairs.push([x, y]); sx += x; sy += y;
    }
    if (pairs.length < 2) return null;
    var mx = sx / pairs.length, my = sy / pairs.length;
    var sxy = 0, sxx = 0, syy = 0;
    for (var j = 0; j < pairs.length; j++) {
      var dx = pairs[j][0] - mx, dy = pairs[j][1] - my;
      sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
    }
    if (sxx === 0 || syy === 0) return null;
    return sxy / Math.sqrt(sxx * syy);
  }

  function corrLabel(r) {
    var a = Math.abs(r);
    var s = a >= 0.7 ? "强" : (a >= 0.3 ? "中等" : "弱");
    return s + (r >= 0 ? "正相关" : "负相关");
  }

  /** 时间序列趋势：按时间排序后比较首末值。返回描述句或 null。 */
  function trendOfSeries(ds, xKey, yKey, yName) {
    var rows = [];
    for (var i = 0; i < ds.rows.length; i++) {
      var x = ds.rows[i][xKey], y = Viz.analyze.toNumber(ds.rows[i][yKey]);
      if (x == null || y == null) continue;
      var t = new Date(String(x)).getTime();
      if (isNaN(t)) continue;
      rows.push({ t: t, y: y });
    }
    if (rows.length < 3) return null;
    rows.sort(function (a, b) { return a.t - b.t; });
    var first = rows[0].y, last = rows[rows.length - 1].y;
    var base = Math.abs(first) || 1;
    var change = (last - first) / base;
    var label = change > 0.05 ? "上升" : (change < -0.05 ? "下降" : "基本平稳");
    return "近 " + rows.length + " 期「" + yName + "」整体呈" + label + "趋势。";
  }

  // ---------- 表格解读 ----------
  /** 依据当前 X/Y 选择生成一段表格解读。sel = { xKey, yKey, agg } */
  function describeTable(ds, sel) {
    sel = sel || {};
    if (!ds || !ds.columns || !ds.rows) return "暂无数据，无法解读。";
    if (!ds.rows.length) return "这个数据没有数据行，无法解读。";
    if (!sel.xKey || !sel.yKey) return "请选择 X 轴列和数值列 Y 后，这里会自动生成解读。";

    var parts = [];
    parts.push("共 " + ds.rows.length + " 行、 " + ds.columns.length + " 列数据。");

    var xCol = Viz.analyze.columnByKey(ds, sel.xKey);
    var yCol = Viz.analyze.columnByKey(ds, sel.yKey);
    if (!yCol) return parts.join("");

    if (sel.agg === "count" && xCol) {
      var counts = Viz.analyze.aggregate(ds, xCol.key, yCol.key, "count", 0);
      var peak = counts.values.reduce(function (a, v) { return Math.max(a, v); }, 0);
      var winners = counts.categories.filter(function (_, i) { return counts.values[i] === peak; });
      parts.push("按「" + xCol.name + "」分为 " + counts.categories.length + " 组。");
      if (winners.length === counts.categories.length) parts.push("每组均有 " + peak + " 条记录。");
      else if (winners.length) parts.push("最多的是「" + winners[0] + "」" + (winners.length > 1 ? "等 " + winners.length + " 组" : "") +
        "，" + (winners.length > 1 ? "各" : "共") + peak + " 条。");
      return parts.join("");
    }
    if (!Viz.analyze.isNumericLike(yCol.type)) {
      parts.push("「" + yCol.name + "」不是数值列，暂只能做计数类解读。");
      return parts.join("");
    }

    var vals = Viz.dataset.columnValues(ds, sel.yKey)
      .map(Viz.analyze.toNumber).filter(function (n) { return n != null; });
    if (!vals.length) {
      parts.push("「" + yCol.name + "」没有可计算的数值，无法做量化解读。");
      return parts.join("");
    }

    var sum = vals.reduce(function (a, b) { return a + b; }, 0);
    var avg = sum / vals.length;
    var max = vals.reduce(function (a, v) { return Math.max(a, v); }, -Infinity);
    var min = vals.reduce(function (a, v) { return Math.min(a, v); }, Infinity);
    var agg = sel.agg || "sum";

    parts.push("「" + yCol.name + "」" + (agg === "sum" ? "合计 " + humanNum(sum) + "、" : "") + "平均 " + humanNum(avg)
      + "，最高 " + humanNum(max) + "、最低 " + humanNum(min) + "。");

    if (xCol && sel.xKey !== sel.yKey) {
      var ag = Viz.analyze.aggregate(ds, sel.xKey, sel.yKey, agg, 0);
      if (ag.categories.length) {
        var topIdx = 0;
        for (var i = 1; i < ag.values.length; i++) if (ag.values[i] > ag.values[topIdx]) topIdx = i;
        var topCat = ag.categories[topIdx], topVal = ag.values[topIdx];
        if (agg === "sum" && topVal > 0 && sum > 0 && min >= 0) {
          parts.push("其中「" + topCat + "」最高（" + humanNum(topVal) + "），占 " + Math.round(topVal / sum * 100) + "%。");
        } else {
          var which = { avg: "组均值", min: "组内最小值", max: "组内最大值", sum: "合计" }[agg] || "";
          parts.push("其中「" + topCat + "」" + which + "最高（" + humanNum(topVal) + "）。");
        }
      }
    }

    if (xCol && xCol.type === "datetime") {
      var trend = trendOfSeries(ds, sel.xKey, sel.yKey, yCol.name);
      if (trend) parts.push(trend);
    }

    if (xCol && Viz.analyze.isNumericLike(xCol.type) && sel.xKey !== sel.yKey) {
      var r = pearson(Viz.dataset.columnValues(ds, sel.xKey), Viz.dataset.columnValues(ds, sel.yKey));
      if (r != null) parts.push("「" + xCol.name + "」与「" + yCol.name + "」相关系数约 " + r.toFixed(2) + "，呈" + corrLabel(r) + "。");
    }

    return parts.join("");
  }

  // ---------- 文本解读 ----------
  /** 依据文本 NLP 结果生成解读。res = { chars, tokenCount, sentiment, keywords } */
  function describeText(res) {
    res = res || {};
    if (!res.chars && !res.tokenCount) return "尚未分析文本，暂无解读。";
    var parts = [];
    parts.push("全文共 " + (res.chars || 0) + " 字、约 " + (res.tokenCount || 0) + " 个分词。");
    if (res.sentiment) {
      var label = SENT[res.sentiment.label] || res.sentiment.label;
      parts.push("情感倾向为「" + label + "」（正 " + (res.sentiment.positive || 0) + " / 负 " + (res.sentiment.negative || 0) + "）。");
    }
    var kws = res.keywords || [];
    if (kws.length) {
      var top = kws.slice(0, 5).map(function (k) { return k.term || k.word; }).join("、");
      parts.push("高频关键词： " + top + "。");
    }
    return parts.join("");
  }

  Viz.insight = {
    humanNum: humanNum,
    pearson: pearson,
    corrLabel: corrLabel,
    trendOfSeries: trendOfSeries,
    describeTable: describeTable,
    describeText: describeText,
  };
})(typeof self !== "undefined" ? self : globalThis);
