/* clean.js —— 数据清洗操作链（P2）。
 * 契约见 docs/数据模型与接口约定.md 第 2 节：
 *   CleanOperation = { id, type, targetColumn?, params?, enabled }
 * 清洗 = 一串操作顺序执行；每步可开关（=回退）、可预览 diff。
 * 只有 dropEmptyRows / dropEmptyCols / dedupe / trimHeader 是安全自动操作（默认启用）；
 * normalizeNumeric / fillMissing 为激进操作，默认关闭、需使用者确认。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  var OP_META = {
    dropEmptyRows: { name: "删除空行", safe: true, desc: "整行都是空的才删" },
    dropEmptyCols: { name: "删除空列", safe: true, desc: "整列都是空的才删" },
    dedupe: { name: "删除重复行", safe: true, desc: "完全相同（含表头）的行只留第一条" },
    trimHeader: { name: "规整表头", safe: true, desc: "去掉表头空格，空表头补「列N」，重名自动加序号" },
    normalizeNumeric: { name: "数字标准化", safe: false, desc: "把「1,234 / 45% / 3.5万 / ￥99 / 1.2亿」转成可计算数值" },
    fillMissing: { name: "填充缺失值", safe: false, desc: "对缺失值填 0 / 均值 / 删行（激进，默认关）" },
  };

  function makeOp(type, params, enabled) {
    return {
      id: "op_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
      type: type,
      targetColumn: params && params.targetColumn ? params.targetColumn : undefined,
      params: params || undefined,
      enabled: enabled !== false,
    };
  }

  /** 根据数据构造默认操作链：安全项默认开；检测到带单位数值列则追加 normalizeNumeric（默认关）；
   *  数值列存在缺失值时追加 fillMissing（默认关）。 */
  function buildDefaultChain(ds) {
    var chain = [
      makeOp("dropEmptyRows", null, true),
      makeOp("dropEmptyCols", null, true),
      makeOp("dedupe", null, true),
      makeOp("trimHeader", null, true),
    ];
    var hasUnit = ds.columns.some(function (c) {
      return Viz.dataset.columnValues(ds, c.key).some(function (v) {
        var t = Viz.analyze.inferCellType(v);
        return t === "percent" || t === "currency";
      });
    });
    if (hasUnit) chain.push(makeOp("normalizeNumeric", { allNumeric: true }, false));

    var numWithMissing = ds.columns.filter(function (c) {
      return Viz.analyze.isNumericLike(c.type);
    }).find(function (c) {
      return ds.rows.some(function (r) { return isEmptyCell(r[c.key]); });
    });
    if (numWithMissing) {
      chain.push(makeOp("fillMissing", { targetColumn: numWithMissing.key, strategy: "zero" }, false));
    }
    return chain;
  }

  // ---------- 数据集工具 ----------
  function cloneDs(ds, newRows, newColumns) {
    return {
      id: ds.id, name: ds.name, source: ds.source, kind: ds.kind,
      columns: newColumns || ds.columns.slice(),
      rows: newRows || ds.rows.slice(),
      text: ds.text, tokens: ds.tokens, tfidf: ds.tfidf, clusters: ds.clusters,
      sentiment: ds.sentiment, meta: ds.meta,
    };
  }

  function isEmptyCell(v) { return v == null || String(v).trim() === ""; }
  function rowIsEmpty(row, cols) {
    for (var i = 0; i < cols.length; i++) if (!isEmptyCell(row[cols[i].key])) return false;
    return true;
  }

  // ---------- 各清洗步骤 ----------
  function opDropEmptyRows(ds) {
    var keep = ds.rows.filter(function (r) { return !rowIsEmpty(r, ds.columns); });
    return { dataset: cloneDs(ds, keep), diff: { removedRows: ds.rows.length - keep.length } };
  }

  function opDropEmptyCols(ds) {
    var keepCols = ds.columns.filter(function (c) {
      return ds.rows.some(function (r) { return !isEmptyCell(r[c.key]); });
    });
    var removed = ds.columns.length - keepCols.length;
    if (removed === 0) return { dataset: cloneDs(ds), diff: { removedCols: 0 } };
    var keys = keepCols.map(function (c) { return c.key; });
    var newRows = ds.rows.map(function (r) {
      var o = {};
      for (var i = 0; i < keys.length; i++) o[keys[i]] = r[keys[i]];
      return o;
    });
    return { dataset: cloneDs(ds, newRows, keepCols), diff: { removedCols: removed } };
  }

  function rowKey(r, cols) {
    var parts = cols.map(function (c) { return c.key + "=" + String(r[c.key]); });
    return parts.join("\u0001");
  }

  function opDedupe(ds) {
    var seen = new Set(), keep = [];
    for (var i = 0; i < ds.rows.length; i++) {
      var k = rowKey(ds.rows[i], ds.columns);
      if (!seen.has(k)) { seen.add(k); keep.push(ds.rows[i]); }
    }
    return { dataset: cloneDs(ds, keep), diff: { removedRows: ds.rows.length - keep.length } };
  }

  function opTrimHeader(ds) {
    var used = {}, renamed = 0;
    var cols = ds.columns.map(function (c, i) {
      var name = String(c.name || "").trim();
      if (name === "") { name = "列" + (i + 1); renamed++; }
      if (used[name]) { var n = name + (used[name] + 1); used[name]++; name = n; renamed++; }
      else used[name] = 1;
      var nc = Viz.dataset.makeColumn(c.key, name);
      nc.type = c.type; nc.confidence = c.confidence; nc.sample = c.sample;
      return nc;
    });
    return { dataset: cloneDs(ds, null, cols), diff: { renamed: renamed } };
  }

  function opNormalizeNumeric(ds, op) {
    var p = op.params || {};
    var targets = p.allNumeric
      ? ds.columns.filter(function (c) { return Viz.analyze.isNumericLike(c.type); })
      : ds.columns.filter(function (c) { return c.key === op.targetColumn; });
    if (!targets.length) return { dataset: cloneDs(ds), diff: { normalized: 0 } };
    var keySet = {};
    targets.forEach(function (c) { keySet[c.key] = true; });
    var normalized = 0;
    var newRows = ds.rows.map(function (r) {
      var changed = false, o = {};
      for (var i = 0; i < ds.columns.length; i++) {
        var k = ds.columns[i].key;
        var v = r[k];
        if (keySet[k] && !isEmptyCell(v)) {
          var n = Viz.analyze.toNumber(v);
          if (n != null && n !== v) { o[k] = n; changed = true; normalized++; }
          else o[k] = v;
        } else o[k] = v;
      }
      return changed ? o : r;
    });
    return { dataset: cloneDs(ds, newRows), diff: { normalized: normalized } };
  }

  function opFillMissing(ds, op) {
    var p = op.params || {};
    var strategy = p.strategy || "zero";
    var targetCols = op.targetColumn
      ? ds.columns.filter(function (c) { return c.key === op.targetColumn; })
      : ds.columns.filter(function (c) { return Viz.analyze.isNumericLike(c.type); });
    if (!targetCols.length) return { dataset: cloneDs(ds), diff: { filled: 0, removedRows: 0 } };

    // 均值需先算
    var meanMap = {};
    if (strategy === "mean") {
      targetCols.forEach(function (c) {
        var vals = Viz.dataset.columnValues(ds, c.key);
        var nums = [];
        for (var i = 0; i < vals.length; i++) {
          var n = Viz.analyze.toNumber(vals[i]);
          if (n != null) nums.push(n);
        }
        meanMap[c.key] = nums.length ? nums.reduce(function (a, b) { return a + b; }, 0) / nums.length : 0;
      });
    }

    if (strategy === "drop") {
      var keySet = {};
      targetCols.forEach(function (c) { keySet[c.key] = true; });
      var keep = ds.rows.filter(function (r) {
        return targetCols.every(function (c) { return !isEmptyCell(r[c.key]); });
      });
      return { dataset: cloneDs(ds, keep), diff: { filled: 0, removedRows: ds.rows.length - keep.length } };
    }

    var filled = 0;
    var newRows = ds.rows.map(function (r) {
      var changed = false, o = {};
      for (var i = 0; i < ds.columns.length; i++) {
        var k = ds.columns[i].key;
        var v = r[k];
        var isTarget = targetCols.some(function (c) { return c.key === k; });
        if (isTarget && isEmptyCell(v)) {
          o[k] = strategy === "mean" ? meanMap[k] : 0;
          changed = true; filled++;
        } else o[k] = v;
      }
      return changed ? o : r;
    });
    return { dataset: cloneDs(ds, newRows), diff: { filled: filled, removedRows: 0 } };
  }

  // ---------- 单步分发 ----------
  function applyOp(ds, op) {
    switch (op.type) {
      case "dropEmptyRows": return opDropEmptyRows(ds);
      case "dropEmptyCols": return opDropEmptyCols(ds);
      case "dedupe": return opDedupe(ds);
      case "trimHeader": return opTrimHeader(ds);
      case "normalizeNumeric": return opNormalizeNumeric(ds, op);
      case "fillMissing": return opFillMissing(ds, op);
    }
    return null;
  }

  /** 执行整条操作链，返回 { dataset, log }。log 每项含该步的 diff 摘要（供 UI 预览）。 */
  function applyChain(ds, chain) {
    var cur = ds;
    var log = [];
    (chain || []).forEach(function (op) {
      if (!op.enabled) return;
      var r = applyOp(cur, op);
      if (r) {
        cur = r.dataset;
        log.push({ id: op.id, type: op.type, diff: r.diff });
      }
    });
    return { dataset: cur, log: log };
  }

  /** 把 diff 摘要翻译成人话（供 UI 显示「这一步会做什么」） */
  function describeDiff(type, diff) {
    diff = diff || {};
    switch (type) {
      case "dropEmptyRows": return "删除 " + (diff.removedRows || 0) + " 个空行";
      case "dropEmptyCols": return "删除 " + (diff.removedCols || 0) + " 个空列";
      case "dedupe": return "删除 " + (diff.removedRows || 0) + " 个重复行";
      case "trimHeader": return "规整 " + (diff.renamed || 0) + " 个表头";
      case "normalizeNumeric": return "标准化 " + (diff.normalized || 0) + " 个带单位数值";
      case "fillMissing":
        if (diff.removedRows) return "删除 " + diff.removedRows + " 个含缺失值的行";
        return "填充 " + (diff.filled || 0) + " 个缺失值";
    }
    return "";
  }

  Viz.clean = {
    OP_META: OP_META,
    makeOp: makeOp,
    buildDefaultChain: buildDefaultChain,
    applyOp: applyOp,
    applyChain: applyChain,
    describeDiff: describeDiff,
  };
})(typeof self !== "undefined" ? self : globalThis);
