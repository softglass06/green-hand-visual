/* forecast.js —— 趋势预测（P13.4）。
 * 时间列先按 X 聚合，再做线性回归外推未来 N 期；返回斜率、R²（可信度）与预测段。
 * 后端在线时由 /api/forecast 用 numpy 计算，离线时这里用同一套算法兜底（结果结构一致）。
 * 纯函数，可在 Node 单测。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  var TIME_RE = /^(\d{4})\s*[-/.年]\s*(\d{1,2})(?:\s*[-/.月]\s*(\d{1,2}))?/;

  /** '2024-01' / '2024/1/5' / '2024年1月' → UTC 毫秒；失败返回 null */
  function parseTime(label) {
    var m = TIME_RE.exec(String(label == null ? "" : label).trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +(m[3] || 1);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return Date.UTC(y, mo - 1, d);
  }

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  /** 按间隔粒度输出未来标签：年 / 月 / 日 */
  function formatTime(ms, stepDays) {
    var dt = new Date(ms);
    if (stepDays >= 300) return String(dt.getUTCFullYear());
    if (stepDays >= 25) return dt.getUTCFullYear() + "-" + pad(dt.getUTCMonth() + 1);
    return dt.getUTCFullYear() + "-" + pad(dt.getUTCMonth() + 1) + "-" + pad(dt.getUTCDate());
  }

  function round(v, p) {
    var k = Math.pow(10, p || 0);
    return Math.round(v * k) / k;
  }

  function median(arr) {
    if (!arr.length) return 0;
    var a = arr.slice().sort(function (x, y) { return x - y; });
    var mid = Math.floor(a.length / 2);
    return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
  }

  /** 本地回退实现：与后端 forecast_series 同结构 */
  function compute(ds, xKey, yKey, agg, periods) {
    periods = Math.min(Math.max(parseInt(periods, 10) || 3, 1), 12);
    if (!ds || !ds.rows || !ds.rows.length) return { available: false, reason: "没有可预测的数据" };
    var data = Viz.analyze.aggregate(ds, xKey, yKey, agg || "sum", 0);
    var pts = [];
    for (var i = 0; i < data.categories.length; i++) {
      var t = parseTime(data.categories[i]);
      var v = Number(data.values[i]);
      if (t == null || !isFinite(v)) continue;
      pts.push({ t: t, v: v, cat: data.categories[i] });
    }
    if (pts.length < 4) {
      return { available: false, method: "linear-regression", reason: "可用于预测的时间点太少（至少 4 个）" };
    }
    pts.sort(function (a, b) { return a.t - b.t; });

    var n = pts.length, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (var j = 0; j < n; j++) {
      sx += j; sy += pts[j].v; sxx += j * j; sxy += j * pts[j].v;
    }
    var den = n * sxx - sx * sx;
    var slope = den === 0 ? 0 : (n * sxy - sx * sy) / den;
    var intercept = (sy - slope * sx) / n;

    var mean = sy / n, ssTot = 0, ssRes = 0;
    for (var k = 0; k < n; k++) {
      var fit = slope * k + intercept;
      ssTot += Math.pow(pts[k].v - mean, 2);
      ssRes += Math.pow(pts[k].v - fit, 2);
    }
    var r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0;

    var diffs = [];
    for (var d = 1; d < n; d++) diffs.push(pts[d].t - pts[d - 1].t);
    var stepMs = median(diffs) || 30 * 86400000;
    var stepDays = stepMs / 86400000;

    var forecastCategories = [], forecastValues = [];
    for (var p = 1; p <= periods; p++) {
      forecastCategories.push(formatTime(pts[n - 1].t + stepMs * p, stepDays));
      forecastValues.push(round(slope * (n - 1 + p) + intercept, 6));
    }

    return {
      available: true,
      method: "linear-regression",
      categories: pts.map(function (o) { return o.cat; }),
      values: pts.map(function (o) { return round(o.v, 6); }),
      forecastCategories: forecastCategories,
      forecastValues: forecastValues,
      slope: round(slope, 6),
      r2: round(r2, 4),
      periods: periods,
    };
  }

  /** R² → 人话可信度 */
  function confidenceLabel(r2) {
    var r = Number(r2);
    if (!isFinite(r)) return "可信度未知";
    if (r >= 0.85) return "历史拟合较好，不能代表预测准确率";
    if (r >= 0.6) return "历史拟合一般，外推仅供参考";
    return "历史拟合较差，预测可信度低";
  }

  /** 生成一句解读：未来 N 期方向 + 可信度 */
  function describe(res, yName) {
    if (!res || !res.available) return (res && res.reason) || "暂时无法预测";
    var vals = res.forecastValues || [];
    if (!vals.length) return "暂时无法预测";
    var last = vals[vals.length - 1];
    var dir = (res.slope || 0) > 0 ? "上升" : ((res.slope || 0) < 0 ? "下降" : "持平");
    var name = yName || "数值";
    return "按线性回归外推，未来 " + (res.periods || vals.length) + " 期「" + name + "」整体" + dir
      + "，末期约 " + Viz.insight.humanNum(last) + "；R² = " + res.r2 + "（" + confidenceLabel(res.r2) + "）。";
  }

  Viz.forecast = {
    parseTime: parseTime,
    formatTime: formatTime,
    compute: compute,
    describe: describe,
    confidenceLabel: confidenceLabel,
  };
})(typeof self !== "undefined" ? self : globalThis);
