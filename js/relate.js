/* relate.js —— 跨文件关联分析（P7.2）。
 * 让两份表格数据能"综合起来"用：
 *   - suggestRelation(dsA, dsB)  自动发现关联：纵向拼接（同构） / 横向关联（共同键）
 *   - concat(dsA, dsB)           纵向拼接：列结构一致时堆成长表
 *   - innerJoin(dsA, dsB, lk, rk) 横向关联：按共同键把两表并成宽表
 * 纯数据 + 纯函数（可在 Node 单测）；结果都是新 Dataset，可直接进数据源池再走现有出图流水线。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  /** 列名规范化：去首尾空格 + 转小写，用于列名比对 */
  function norm(s) { return String(s == null ? "" : s).trim().toLowerCase(); }

  /** 键值规范化：join 时把左右键都转成统一字符串（null/空 → 空串） */
  function normKey(v) { return String(v == null ? "" : v).trim(); }

  /** 取一列的值（复用 dataset 模块） */
  function colValues(ds, key) { return Viz.dataset.columnValues(ds, key); }

  /** 两列值的 Jaccard 重叠率（采样前 N 个去重非空值），用于"列名不同但值高度重合"的键发现 */
  function valueOverlap(valsA, valsB, sample) {
    sample = sample || 200;
    function sampled(vals) {
      var s = {}, out = [];
      for (var i = 0; i < vals.length && out.length < sample; i++) {
        var v = normKey(vals[i]);
        if (v === "" || s[v]) continue;
        s[v] = true; out.push(v);
      }
      return out;
    }
    var a = sampled(valsA), b = sampled(valsB);
    var setB = {};
    b.forEach(function (v) { setB[v] = true; });
    var inter = 0;
    a.forEach(function (v) { if (setB[v]) inter++; });
    var union = {};
    a.forEach(function (v) { union[v] = true; });
    b.forEach(function (v) { union[v] = true; });
    var u = 0; for (var k in union) u++;
    return u ? inter / u : 0;
  }

  /** 自动发现关联候选。返回 { candidates: [{ type, confidence, reason, keyPairs? }] }，可能为空。 */
  function suggestRelation(dsA, dsB) {
    if (!dsA || !dsB || dsA.kind !== "table" || dsB.kind !== "table" || !dsA.columns || !dsB.columns) {
      return { candidates: [] };
    }
    var cands = [];

    // 1) 纵向拼接：列名集合一致（顺序可不同）
    var namesA = dsA.columns.map(function (c) { return norm(c.name); });
    var namesB = dsB.columns.map(function (c) { return norm(c.name); });
    var sameSchema = namesA.length === namesB.length && namesA.every(function (n) { return namesB.indexOf(n) >= 0; });
    if (sameSchema) {
      cands.push({ type: "concat", confidence: 0.95, reason: "两个表列结构一致（" + dsA.columns.length + " 列同名），适合纵向拼接成一张长表" });
    }

    // 2) 横向关联：找候选键（列名相同 或 值重叠率高）
    var THRESH = 0.5;
    var keyPairs = [];
    dsA.columns.forEach(function (ca) {
      dsB.columns.forEach(function (cb) {
        var sameName = norm(ca.name) === norm(cb.name);
        var overlap = sameName ? 1 : valueOverlap(colValues(dsA, ca.key), colValues(dsB, cb.key));
        if (sameName || overlap >= THRESH) {
          keyPairs.push({
            leftKey: ca.key, rightKey: cb.key,
            leftName: ca.name, rightName: cb.name,
            overlap: sameName ? 1 : overlap, sameName: sameName,
          });
        }
      });
    });
    keyPairs.sort(function (p, q) { return q.overlap - p.overlap; });
    if (keyPairs.length) {
      var top = keyPairs[0];
      cands.push({
        type: "join",
        confidence: top.sameName ? 0.9 : Math.min(0.9, top.overlap),
        keyPairs: keyPairs.slice(0, 5),
        reason: "找到共同字段「" + top.leftName + "」" + (top.sameName ? "" : "（值高度重合 " + Math.round(top.overlap * 100) + "%）") + "，可横向关联合并",
      });
    }

    return { candidates: cands };
  }

  /** 纵向拼接：按列名对齐，A 在前 B 在后；A 有 B 无（或反之）的列补 null。 */
  function concat(dsA, dsB, opts) {
    opts = opts || {};
    // 列并集：A 的顺序在前，B 独有的追加；每列记录它在 A/B 里是否存在
    var cols = [];
    dsA.columns.forEach(function (c) { cols.push({ name: c.name, inA: true, inB: false }); });
    dsB.columns.forEach(function (c) {
      var existing = null;
      for (var i = 0; i < cols.length; i++) if (norm(cols[i].name) === norm(c.name)) { existing = cols[i]; break; }
      if (existing) existing.inB = true;
      else cols.push({ name: c.name, inA: false, inB: true });
    });

    var aKeyByNorm = {};
    dsA.columns.forEach(function (c) { aKeyByNorm[norm(c.name)] = c.key; });
    var bKeyByNorm = {};
    dsB.columns.forEach(function (c) { bKeyByNorm[norm(c.name)] = c.key; });

    var matrix = [];
    dsA.rows.forEach(function (r) {
      matrix.push(cols.map(function (col) { return col.inA ? r[aKeyByNorm[norm(col.name)]] : null; }));
    });
    dsB.rows.forEach(function (r) {
      matrix.push(cols.map(function (col) { return col.inB ? r[bKeyByNorm[norm(col.name)]] : null; }));
    });

    return Viz.dataset.makeTableDataset({
      name: opts.name || (dsA.name + " + " + dsB.name),
      source: "concat",
      headers: cols.map(function (c) { return c.name; }),
      rows: matrix,
      meta: { relation: "concat", leftName: dsA.name, rightName: dsB.name, rows: matrix.length },
    });
  }

  /** 横向关联（内连接）：按左键=右键匹配，左列全部保留 + 右列（去掉右键列）；重名右列自动加序号。 */
  function innerJoin(dsA, dsB, leftKey, rightKey, opts) {
    opts = opts || {};
    var maxRows = opts.maxRows || 5000;

    var idx = {};
    for (var r = 0; r < dsB.rows.length; r++) {
      var k = normKey(dsB.rows[r][rightKey]);
      if (!idx[k]) idx[k] = [];
      idx[k].push(dsB.rows[r]);
    }

    var rightCols = dsB.columns.filter(function (c) { return c.key !== rightKey; });
    var leftNames = dsA.columns.map(function (c) { return c.name; });
    var used = {};
    leftNames.forEach(function (n) { used[norm(n)] = true; });
    var rightNames = rightCols.map(function (c) {
      var n = c.name, base = n, i = 2;
      while (used[norm(n)]) { n = base + "（" + i + "）"; i++; }
      used[norm(n)] = true;
      return n;
    });

    var matrix = [];
    outer:
    for (var i = 0; i < dsA.rows.length; i++) {
      var lr = dsA.rows[i];
      var matches = idx[normKey(lr[leftKey])] || [];
      for (var m = 0; m < matches.length; m++) {
        var rr = matches[m];
        var row = [];
        dsA.columns.forEach(function (c) { row.push(lr[c.key]); });
        rightCols.forEach(function (c) { row.push(rr[c.key]); });
        matrix.push(row);
        if (matrix.length >= maxRows) break outer;
      }
    }

    return Viz.dataset.makeTableDataset({
      name: opts.name || (dsA.name + " × " + dsB.name),
      source: "join",
      headers: leftNames.concat(rightNames),
      rows: matrix,
      meta: { relation: "join", leftKey: leftKey, rightKey: rightKey, matched: matrix.length },
    });
  }

  Viz.relate = {
    norm: norm,
    normKey: normKey,
    valueOverlap: valueOverlap,
    suggestRelation: suggestRelation,
    concat: concat,
    innerJoin: innerJoin,
  };
})(typeof self !== "undefined" ? self : globalThis);
