/* export.js —— 导出：图表 PNG / 数据 CSV / 数据 JSON。
 * 导出与 charts.js 共用 ChartSpec，保证「看到的」和「导出的」一致。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  function safeFilename(name) {
    return (name || "导出").replace(/[\\/:*?"<>|]+/g, "_");
  }

  function saveFile(name, blob) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      a.remove();
      URL.revokeObjectURL(a.href);
    }, 100);
  }

  /** 图表 → PNG（高清，devicePixelRatio=2，背景跟随当前主题） */
  function exportChartPng(chart, filename) {
    if (!chart) throw new Error("还没有可导出的图表");
    var theme = (Viz.charts && Viz.charts.getTheme()) || "dark";
    var bg = (Viz.charts && Viz.charts.THEMES[theme]) ? Viz.charts.THEMES[theme].bg : "#0d1016";
    var url = chart.getDataURL({
      pixelRatio: 2,
      backgroundColor: bg,
      type: "png",
    });
    saveFile(safeFilename(filename) + ".png", dataUrlToBlob(url));
  }

  function dataUrlToBlob(dataUrl) {
    var parts = dataUrl.split(",");
    var mime = parts[0].match(/:(.*?);/)[1];
    var bstr = atob(parts[1]);
    var n = bstr.length;
    var arr = new Uint8Array(n);
    for (var i = 0; i < n; i++) arr[i] = bstr.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  /** 把当前 Dataset 导出为 CSV（UTF-8 带 BOM，Excel 打开不乱码） */
  function exportCsv(ds, filename) {
    var lines = [];
    var header = ds.columns.map(function (c) { return csvCell(c.name); }).join(",");
    lines.push(header);
    for (var i = 0; i < ds.rows.length; i++) {
      var row = ds.rows[i];
      lines.push(ds.columns.map(function (c) {
        var v = row[c.key];
        return csvCell(v == null ? "" : String(v));
      }).join(","));
    }
    var csv = "﻿" + lines.join("\r\n");
    saveFile(safeFilename(filename) + ".csv", new Blob([csv], { type: "text/csv;charset=utf-8" }));
  }

  function csvCell(s) {
    return '"' + String(s).replace(/"/g, '""') + '"';
  }

  /** 把当前 Dataset 导出为 JSON */
  function exportJson(ds, filename) {
    var obj = {
      name: ds.name,
      kind: ds.kind,
      columns: ds.columns.map(function (c) { return { key: c.key, name: c.name, type: c.type }; }),
      rows: ds.rows,
      meta: ds.meta,
    };
    saveFile(safeFilename(filename) + ".json", new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }));
  }

  Viz.export = {
    exportChartPng: exportChartPng,
    exportCsv: exportCsv,
    exportJson: exportJson,
  };
})(typeof self !== "undefined" ? self : globalThis);
