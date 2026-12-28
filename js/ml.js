/* ml.js —— 特征工程 + 轻量分类器（P5 完整实现）。
 * 契约见 docs/数据模型与接口约定.md 第 4 节。
 * - extractFeatures：列数/类型分布/离散程度/时间跨度/量级
 * - 分类器：多分类逻辑回归（softmax），前端 JS 实现，可解释、可在线更新
 * - rerank：把规则推荐的候选按「规则置信度 + 模型预测」混合重排，冷启动回退规则
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  var CHART_TYPES = ["bar", "pie", "line", "area", "scatter", "radar", "heatmap", "gauge"];
  var _model = null;

  function numericCols(ds) {
    return ds.columns.filter(function (c) {
      return c.type === "numeric" || c.type === "percent" || c.type === "currency";
    });
  }

  function toNumber(v) {
    return (Viz.analyze && Viz.analyze.toNumber) ? Viz.analyze.toNumber(v) : null;
  }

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

  function parseDate(v) {
    if (v == null) return null;
    if (v instanceof Date) return v;
    var s = String(v).trim();
    var m = s.match(/^(\d{4})[-/.年](\d{1,2})(?:[-/.月](\d{1,2}))?/);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +(m[3] || 1));
  }

  function computeTimeSpan(ds) {
    var min = null, max = null;
    for (var i = 0; i < ds.columns.length; i++) {
      if (ds.columns[i].type !== "datetime") continue;
      var vals = Viz.dataset.columnValues(ds, ds.columns[i].key);
      for (var j = 0; j < vals.length; j++) {
        var d = parseDate(vals[j]);
        if (d) { if (min == null || d < min) min = d; if (max == null || d > max) max = d; }
      }
    }
    if (min == null || max == null || min.getTime() === max.getTime()) return null;
    return (max.getTime() - min.getTime()) / 86400000;
  }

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
      timeSpan: computeTimeSpan(ds),
      rowCount: ds.rows.length,
    };
  }

  // ---------- 分类器（多分类逻辑回归 / softmax） ----------

  function featureVector(f) {
    f = f || {};
    var v = [];
    v.push((f.colCount || 0) / 10);
    v.push(f.hasDatetime ? 1 : 0);
    v.push(Math.min(f.dispersion || 0, 3) / 3);
    v.push(Math.min(Math.log1p(f.rowCount || 0), 12) / 12);
    v.push((f.timeSpan || 0) > 0 ? 1 : 0);
    var types = ["categorical", "numeric", "datetime", "percent", "currency", "text", "mixed"];
    types.forEach(function (t) { v.push((f.typeDistribution && f.typeDistribution[t]) || 0); });
    return v;
  }

  function softmax(scores) {
    var m = -Infinity;
    for (var i = 0; i < scores.length; i++) if (scores[i] > m) m = scores[i];
    var exps = scores.map(function (s) { return Math.exp(s - m); });
    var sum = 0;
    for (var j = 0; j < exps.length; j++) sum += exps[j];
    return exps.map(function (e) { return e / (sum || 1); });
  }

  /** 用埋点事件训练分类器；chartChoice 样本不足时返回 null（冷启动） */
  function train(events) {
    var samples = (events || []).filter(function (e) {
      return e && e.action === "chartChoice" && CHART_TYPES.indexOf(e.choice) >= 0 && e.features;
    });
    if (samples.length < 3) return null;

    var D = featureVector(samples[0].features).length;
    var W = {}, b = {};
    CHART_TYPES.forEach(function (t) { W[t] = new Array(D).fill(0); b[t] = 0; });

    var lr = 0.08, epochs = 300;
    for (var ep = 0; ep < epochs; ep++) {
      for (var s = 0; s < samples.length; s++) {
        var x = featureVector(samples[s].features);
        var scores = CHART_TYPES.map(function (t) {
          var sc = b[t];
          for (var j = 0; j < D; j++) sc += W[t][j] * x[j];
          return sc;
        });
        var probs = softmax(scores);
        for (var ci = 0; ci < CHART_TYPES.length; ci++) {
          var t = CHART_TYPES[ci];
          var err = probs[ci] - (t === samples[s].choice ? 1 : 0);
          for (var j2 = 0; j2 < D; j2++) W[t][j2] -= lr * err * x[j2];
          b[t] -= lr * err;
        }
      }
    }
    return { W: W, b: b, sampleCount: samples.length, trainedAt: Date.now() };
  }

  /** 预测各类图表概率（未训练返回 null） */
  function predict(features) {
    if (!_model) return null;
    var x = featureVector(features);
    var scores = CHART_TYPES.map(function (t) {
      var sc = _model.b[t];
      for (var j = 0; j < x.length; j++) sc += _model.W[t][j] * x[j];
      return sc;
    });
    var probs = softmax(scores);
    return CHART_TYPES.map(function (t, i) { return { type: t, confidence: probs[i] }; })
      .sort(function (a, b) { return b.confidence - a.confidence; });
  }

  /** 把规则候选按「规则置信度 × 0.5 + 模型预测 × 0.5」重排；无模型时原样返回 */
  function rerank(candidates, features) {
    var pred = predict(features);
    if (!pred) return candidates;
    var predMap = {};
    pred.forEach(function (p) { predMap[p.type] = p.confidence; });
    return candidates.map(function (c) {
      var p = predMap[c.type];
      var blended = c.confidence * 0.5 + (p != null ? p * 0.5 : 0);
      var out = Object.assign({}, c, { confidence: blended });
      if (p != null) out.modelConfidence = p;
      return out;
    }).sort(function (a, b) { return b.confidence - a.confidence; });
  }

  function setModel(model) { _model = model; }
  function getModel() { return _model; }

  Viz.ml = {
    CHART_TYPES: CHART_TYPES,
    extractFeatures: extractFeatures,
    toNumber: toNumber,
    featureVector: featureVector,
    train: train,
    predict: predict,
    rerank: rerank,
    setModel: setModel,
    getModel: getModel,
  };
})(typeof self !== "undefined" ? self : globalThis);
