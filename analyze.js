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
  // 纯数字的身份标识不是可加指标，与 backend/analysis.py 保持一致。
  var ID_RE = /(?:学号|工号|证件号(?:码)?|身份证(?:号(?:码)?)?|手机号(?:码)?|电话号码|编号|订单号|条码|邮编|编码|(?:^|[_\s])id|studentid|userid|employeeid|^code)$/i;
  function isId(col) { return !!col && ID_RE.test(String(col.name || "").trim()); }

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
        var dkeys = Object.keys(distinct);
        var d = dkeys.length;
        var maxLen = 0;
        for (var k = 0; k < dkeys.length; k++) if (dkeys[k].length > maxLen) maxLen = dkeys[k].length;
        // 分类信号：有重复，或值都很短（城市/月份/部门名等），且类别数不过大
        var isCat = d <= 50 && (d < total || maxLen <= 8);
        if (isCat) return { type: "categorical", confidence: d < total ? 1 - d / total : 0.5 };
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
      col.type = isId(col) ? "text" : r.type;
      col.confidence = r.confidence;
      col.sample = vals.slice(0, 5);
    }
    return ds;
  }

  function isNumericLike(type) {
    return type === "numeric" || type === "percent" || type === "currency";
  }

  /** 聚合：按 x 列分组，对 y 列做 sum/avg/count/min/max；limit>0 时按值降序取前 N（Top N） */
  function aggregate(ds, xKey, yKey, agg, limit) {
    agg = agg || "sum";
    var groups = {};
    for (var i = 0; i < ds.rows.length; i++) {
      var row = ds.rows[i];
      var x = row[xKey];
      var label = x == null || String(x).trim() === "" ? "(空)" : String(x).trim();
      if (agg === "count") {
        // 计数 = 分组行数（与后端 P10 一致，不要求 Y 是数值）
        if (!groups[label]) groups[label] = [];
        groups[label].push(1);
        continue;
      }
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
    if (limit && limit > 0 && cats.length > limit) {
      var order = cats.map(function (_, i) { return i; })
        .sort(function (a, b) { return values[b] - values[a]; })
        .slice(0, limit);
      cats = order.map(function (i) { return cats[i]; });
      values = order.map(function (i) { return values[i]; });
    }
    return { categories: cats, values: values, agg: agg, xKey: xKey, yKey: yKey };
  }

  function distinctCount(ds, key) {
    var s = new Set();
    for (var i = 0; i < ds.rows.length; i++) {
      var v = ds.rows[i][key];
      if (v != null && String(v).trim() !== "") s.add(String(v).trim());
    }
    return s.size;
  }

  function columnByKey(ds, key) {
    for (var i = 0; i < ds.columns.length; i++) if (ds.columns[i].key === key) return ds.columns[i];
    return null;
  }

  /**
   * 规则版图表推荐（冷启动）：根据 X/Y 列类型与分类数给出 Top-3 候选 + 人话理由。
   * 返回 { candidates: [{ type, confidence, reason }] }，UI 层翻译成「推荐 / 也可以试试 / 其他」三档。
   */
  function recommendCharts(ds, xKey, yKey) {
    var x = columnByKey(ds, xKey), y = columnByKey(ds, yKey);
    var xType = x ? x.type : "text";
    var yType = y ? y.type : "text";
    var catCount = xKey ? distinctCount(ds, xKey) : 0;
    var yNum = isNumericLike(yType);
    var cands;

    if (xType === "datetime" && yNum) {
      cands = [
        { type: "line", confidence: 0.9, reason: "检测到时间列，适合看趋势" },
        { type: "area", confidence: 0.72, reason: "也可以用面积图看趋势量级" },
        { type: "bar", confidence: 0.5, reason: "也可以看按时间的柱状对比" },
      ];
    } else if (xType === "categorical" && yNum && catCount <= 8) {
      cands = [
        { type: "pie", confidence: 0.9, reason: "分类不多（" + catCount + " 类），适合看占比" },
        { type: "bar", confidence: 0.78, reason: "也可以看各类大小对比" },
        { type: "line", confidence: 0.45, reason: "分类间有顺序时也可用折线" },
      ];
    } else if (xType === "categorical" && yNum) {
      cands = [
        { type: "bar", confidence: 0.9, reason: "分类较多（" + catCount + " 类），柱状图最清晰" },
        { type: "line", confidence: 0.55, reason: "也可以看整体走势" },
        { type: "pie", confidence: 0.35, reason: "分类偏多，饼图会显得挤" },
      ];
    } else if (isNumericLike(xType) && yNum) {
      cands = [
        { type: "scatter", confidence: 0.9, reason: "两个数值列，适合看相关性 / 分布" },
        { type: "line", confidence: 0.5, reason: "也可以按 X 排序的折线" },
        { type: "bar", confidence: 0.35, reason: "也可分桶看对比" },
      ];
    } else if (yNum) {
      cands = [
        { type: "bar", confidence: 0.7, reason: "数值列配分类，柱状图最通用" },
        { type: "pie", confidence: 0.5, reason: "想看重占比可用饼图" },
        { type: "line", confidence: 0.4, reason: "也可用折线看趋势" },
      ];
    } else {
      cands = [
        { type: "bar", confidence: 0.55, reason: "默认柱状图（计数）最直观" },
        { type: "pie", confidence: 0.4, reason: "也可以看占比" },
        { type: "line", confidence: 0.3, reason: "也可用折线" },
      ];
    }
    return { candidates: cands.slice(0, 3) };
  }

  /** 给一个「推荐 X / Y / 图型」的初始猜测（P1 只做初始填充，非 P2 推荐引擎） */
  function autoPick(ds) {
    var xKey = null, yKey = null, chartType = "bar";
    var dimension = ds.columns.find(function (col) {
      return /班级|学院|部门|小组|分组|年级|专业|校区/.test(col.name) && !isId(col);
    });
    if (dimension) xKey = dimension.key;
    for (var i = 0; i < ds.columns.length; i++) {
      var t = ds.columns[i].type;
      if (!xKey && (t === "categorical" || t === "datetime")) xKey = ds.columns[i].key;
    }
    for (var j = 0; j < ds.columns.length; j++) {
      if (isNumericLike(ds.columns[j].type) && !isId(ds.columns[j]) && ds.columns[j].key !== xKey) { yKey = ds.columns[j].key; break; }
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
    if (!yKey) yKey = xKey;
    var y = columnByKey(ds, yKey);
    return { xKey: xKey, yKey: yKey, chartType: chartType, agg: y && isNumericLike(y.type) && !isId(y) ? "sum" : "count" };
  }

  Viz.analyze = {
    inferCellType: inferCellType,
    inferColumn: inferColumn,
    inferTypes: inferTypes,
    toNumber: toNumber,
    isNumericLike: isNumericLike,
    isId: isId,
    aggregate: aggregate,
    distinctCount: distinctCount,
    columnByKey: columnByKey,
    recommendCharts: recommendCharts,
    autoPick: autoPick,
  };
})(typeof self !== "undefined" ? self : globalThis);
