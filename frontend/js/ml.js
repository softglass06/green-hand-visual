/* ml.js —— 特征工程 + 轻量分类器（P5 完整实现）。
 * P1 只落地 extractFeatures，供 personal.logEvent 埋点写特征；分类器留到 P5。
 * 契约见 docs/数据模型与接口约定.md 第 4 节。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  function numericCols(ds) {
    return ds.columns.filter(function (c) {
      return c.type === "numeric" || c.type === "percent" || c.type === "currency";
    });
  }

  // 数值规整统一用 analyze.toNumber，避免两处实现漂移
  function toNumber(v) {
    return (Viz.analyze && Viz.analyze.toNumber) ? Viz.analyze.toNumber(v) : null;
  }

  /** 某一数值列的离散程度：变异系数（标准差/均值），无意义时返回 0 */
  function cv(vals) {
    var nums = [];
    for (var i = 0; i < vals.length; i++) {
      var n = toNumber(vals[i]);
      if (n != null) nums.push(n);
    }
    if (nums.length < 2) return 0;
    var sum = 0;
    for (var j = 0; j < nums.length; j++) sum += nums[j];
    var mean = sum / nums.length;
    if (mean === 0) return 0;
    var ss = 0;
    for (var k = 0; k < nums.length; k++) ss += (nums[k] - mean) * (nums[k] - mean);
    return Math.sqrt(ss / nums.length) / Math.abs(mean);
  }

  /** 提取 Dataset 特征（供分类器/埋点使用） */
  function extractFeatures(ds) {
    var typeDist = {};
    for (var i = 0; i < ds.columns.length; i++) {
      var t = ds.columns[i].type || "text";
      typeDist[t] = (typeDist[t] || 0) + 1;
    }
    var ncols = numericCols(ds);
    var dispersion = 0, n = 0;
    for (var j = 0; j < ncols.length; j++) {
      dispersion += cv(Viz.dataset.columnValues(ds, ncols[j].key));
      n++;
    }
    if (n > 0) dispersion = dispersion / n;

    return {
      colCount: ds.columns.length,
      typeDistribution: typeDist,
      hasDatetime: ds.columns.some(function (c) { return c.type === "datetime"; }),
      dispersion: dispersion,
      timeSpan: null, // P1 埋点阶段不强制计算时间跨度，P5 再补
      rowCount: ds.rows.length,
    };
  }

  Viz.ml = {
    extractFeatures: extractFeatures,
    toNumber: toNumber,
  };
})(typeof self !== "undefined" ? self : globalThis);
