/* analyze.js —— 列类型推断 + 数值规整 + 聚合。
 * 结构化路径 A 的核心：inferTypes 猜每列类型，aggregate 为图表聚合数据。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  var NUM_RE = /^[-+]?[0-9][0-9,，]*(\.[0-9]+)?$/;
  var PCT_RE = /^[-+]?[0-9][0-9,，]*(\.[0-9]+)?\s*%$/;
  var CUR_PREFIX_RE = /^[￥¥$€£]\s*[-+]?[0-9][0-9,，]*(\.[0-9]+)?\s*(万|亿|元)?$/;
  var CUR_SUFFIX_RE = /^[-+]?[0-9][0-9,，]*(\.[0-9]+)?\s*(元|万元|亿元|万|亿)$/;
  var DATE_RE = /^\d{4}\s*[-/.年]\s*\d{1,2}(\s*[-/.月]\s*\d{1,2})?/;

  function isNumeric(s) { return NUM_RE.test(s); }
  function isPercent(s) { return PCT_RE.test(s); }
  function isCurrency(s) { return CUR_PREFIX_RE.test(s) || CUR_SUFFIX_RE.test(s); }
  function isDatetime(s) { return DATE_RE.test(s); }

  /** 单个单元格 → 类型（无法判断返回 null） */
  function inferCellType(v) {
    if (v == null) return null;
    var s = String(v).trim();
    if (s === "") return null;
    if (isPercent(s)) return "percent";
    if (isCurrency(s)) return "currency";
    if (isNumeric(s)) return "numeric";
    if (isDatetime(s)) return "datetime";
    return "text";
  }

  /**
   * 把带单位的数值转成可计算数字：处理千分位、"45%"、"3.5万"、"￥99"、"1.2亿元"。
   * 无法解析返回 null。这是 P2 normalizeNumeric 的最小可用子集。
   */
  function toNumber(v) {
    if (v == null) return null;
    if (typeof v === "number") return isFinite(v) ? v : null;
    var s = String(v).trim();
    if (s === "") return null;

    var neg = false, pct = false;
    var m = s.match(/^([-+]?)([0-9][0-9,，]*)(\.[0-9]+)?\s*(%|万元|亿元|万|亿|元)?\s*$/);
    if (!m) {
      // 货币前缀
      m = s.match(/^[￥¥$€£]\s*([-+]?)([0-9][0-9,，]*)(\.[0-9]+)?\s*(万元|亿元|万|亿|元)?\s*$/);
    }
    if (!m) return null;
    neg = m[1] === "-";
    var num = parseFloat(m[2].replace(/[,，]/g, "") + (m[3] || ""));
    if (!isFinite(num)) return null;
    var unit = m[4] || "";
    if (unit === "%") { pct = true; }
    else if (unit === "万" || unit === "万元") num = num * 10000;
    else if (unit === "亿" || unit === "亿元") num = num * 100000000;
    if (pct) num = num / 100;
    return neg ? -num : num;
  }

  /** 推断单列类型，返回 { type, confidence } */
  function inferColumn(values) {
    var counts = {}, distinct = {}, total = 0;
    for (var i = 0; i < values.length; i++) {
      var t = inferCellType(values[i]);
      if (t) {
        counts[t] = (counts[t] || 0) + 1;
        distinct[String(values[i]).trim()] = true;
        total++;
      }
    }
    if (total === 0) return { type: "text", confidence: 0 };

    var keys = Object.keys(counts);
    if (keys.length === 1) {
      var only = keys[0];
      if (only === "text") {
        var d = Object.keys(distinct).length;
        if (d < total && d <= Math.max(8, Math.round(total * 0.3))) {
          return { type: "categorical", confidence: 1 - d / total };
        }
        return { type: "text", confidence: 1 };
      }
      return { type: only, confidence: 1 };
    }

    var numFam = (counts.numeric || 0) + (counts.percent || 0) + (counts.currency || 0);
    if (numFam >= total * 0.9) return { type: "numeric", confidence: numFam / total };

    var best = "text", bestN = 0;
    keys.forEach(function (k) { if (counts[k] > bestN) { best = k; bestN = counts[k]; } });
    return { type: "mixed", confidence: bestN / total };
  }

  /** 推断 Dataset 所有列类型并回填 columns[].type / confidence / sample */
  function inferTypes(ds) {
    for (var i = 0; i < ds.columns.length; i++) {
      var col = ds.columns[i];
      var vals = Viz.dataset.columnValues(ds, col.key);
      var r = inferColumn(vals);
      col.type = r.type;
      col.confidence = r.confidence;
      col.sample = vals.slice(0, 5);
    }
    return ds;
  }

  function isNumericLike(type) {
    return type === "numeric" || type === "percent" || type === "currency";
  }

  /** 聚合：按 x 列分组，对 y 列做 sum/avg/count/min/max */
  function aggregate(ds, xKey, yKey, agg) {
    agg = agg || "sum";
    var groups = {};
    for (var i = 0; i < ds.rows.length; i++) {
      var row = ds.rows[i];
      var x = row[xKey];
      var label = x == null || String(x).trim() === "" ? "(空)" : String(x).trim();
      var yv = toNumber(row[yKey]);
      if (yv == null) continue;
      if (!groups[label]) groups[label] = [];
      groups[label].push(yv);
    }
    var cats = Object.keys(groups);
    var values = cats.map(function (k) {
      var arr = groups[k];
      if (agg === "avg") return arr.reduce(function (a, b) { return a + b; }, 0) / arr.length;
      if (agg === "count") return arr.length;
      if (agg === "min") return Math.min.apply(null, arr);
      if (agg === "max") return Math.max.apply(null, arr);
      return arr.reduce(function (a, b) { return a + b; }, 0); // sum
    });
    return { categories: cats, values: values, agg: agg, xKey: xKey, yKey: yKey };
  }

  /** 给一个「推荐 X / Y / 图型」的初始猜测（P1 只做初始填充，非 P2 推荐引擎） */
  function autoPick(ds) {
    var xKey = null, yKey = null, chartType = "bar";
    for (var i = 0; i < ds.columns.length; i++) {
      var t = ds.columns[i].type;
      if (!xKey && (t === "categorical" || t === "datetime")) xKey = ds.columns[i].key;
    }
    for (var j = 0; j < ds.columns.length; j++) {
      if (isNumericLike(ds.columns[j].type)) { yKey = ds.columns[j].key; break; }
    }
    if (!xKey) xKey = ds.columns.length ? ds.columns[0].key : null;
    if (!yKey) {
      // 退而求其次：找任意一个非 x 的列
      for (var k = 0; k < ds.columns.length; k++) {
        if (ds.columns[k].key !== xKey) { yKey = ds.columns[k].key; break; }
      }
    }
    if (xKey && xKey === yKey) {
      for (var m = 0; m < ds.columns.length; m++) {
        if (ds.columns[m].key !== xKey) { yKey = ds.columns[m].key; break; }
      }
    }
    return { xKey: xKey, yKey: yKey, chartType: chartType };
  }

  Viz.analyze = {
    inferCellType: inferCellType,
    inferColumn: inferColumn,
    inferTypes: inferTypes,
    toNumber: toNumber,
    isNumericLike: isNumericLike,
    aggregate: aggregate,
    autoPick: autoPick,
  };
})(typeof self !== "undefined" ? self : globalThis);
