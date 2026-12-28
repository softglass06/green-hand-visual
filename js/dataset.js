/* dataset.js —— 统一数据模型 Dataset
 * 契约见 docs/数据模型与接口约定.md。全部模块共用这一份结构。
 * 浏览器 / Worker / Node 三处都能加载（挂到 self / globalThis 的 Viz 命名空间）。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  var COL_TYPES = [
    "categorical", "numeric", "datetime", "percent", "currency", "text", "mixed",
  ];

  /** 列的内部键：与原表头解耦，固定用 c0 / c1 / ... */
  function colKey(i) {
    return "c" + i;
  }

  /** 生成一个 Column 的骨架（type/confidence 由 analyze.inferTypes 回填） */
  function makeColumn(key, name) {
    return { key: key, name: name, type: "text", confidence: 0, sample: [] };
  }

  /** 取某一列的所有值（按行序） */
  function columnValues(dataset, key) {
    var out = [];
    for (var i = 0; i < dataset.rows.length; i++) out.push(dataset.rows[i][key]);
    return out;
  }

  /**
   * 由「表头 + 二维单元格矩阵」生成一个 table 型 Dataset。
   * opts: { name, source, headers: string[], rows: string[][], meta }
   * 单元格里的空字符串统一规范为 null，便于后续清洗/推断。
   */
  function makeTableDataset(opts) {
    opts = opts || {};
    var headers = opts.headers || [];
    var matrix = opts.rows || [];

    var ncols = headers.length;
    for (var i = 0; i < matrix.length; i++) {
      if (matrix[i] && matrix[i].length > ncols) ncols = matrix[i].length;
    }
    if (ncols === 0) ncols = 1;

    var columns = [];
    for (var c = 0; c < ncols; c++) {
      var rawName = headers[c] == null ? "" : String(headers[c]).trim();
      columns.push(makeColumn(colKey(c), rawName === "" ? "列" + (c + 1) : rawName));
    }

    var rows = [];
    for (var r = 0; r < matrix.length; r++) {
      var src = matrix[r] || [];
      var row = {};
      for (var c2 = 0; c2 < ncols; c2++) {
        var v = src[c2];
        row[colKey(c2)] = v == null || v === "" ? null : v;
      }
      rows.push(row);
    }

    return {
      id: "ds_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8),
      name: opts.name || "未命名数据",
      source: opts.source || "upload",
      kind: "table",
      columns: columns,
      rows: rows,
      text: "",
      tokens: [],
      tfidf: [],
      clusters: [],
      sentiment: null,
      meta: opts.meta || { createdAt: Date.now() },
    };
  }

  Viz.dataset = {
    COL_TYPES: COL_TYPES,
    colKey: colKey,
    makeColumn: makeColumn,
    columnValues: columnValues,
    makeTableDataset: makeTableDataset,
  };
})(typeof self !== "undefined" ? self : globalThis);
