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

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /** 把一段要内联进 <script> 的文本里的 "</script" 转义掉，防止提前闭合 */
  function safeScript(s) {
    return String(s == null ? "" : s).replace(/<\/script/gi, "<\\/script");
  }

  /** 生成整屏大屏的独立 HTML 报告（自包含）。opts.inlineEcharts 传入 echarts 源码则内联离线可看，否则走 CDN。 */
  function exportDashboardHtml(dashboard, opts) {
    opts = opts || {};
    var title = (dashboard && dashboard.title) || "智能数据大屏";
    var sections = (dashboard && dashboard.sections) || [];
    var blocks = [], charts = [], chartIdx = 0;

    sections.forEach(function (sec) {
      if (sec.moduleType === "kpi") {
        var kpis = (sec.kpis || []).map(function (k) {
          return '<div class="kpi"><div class="kpi-v">' + esc(k.value) + '</div><div class="kpi-l">' + esc(k.label) + '</div></div>';
        }).join("");
        blocks.push('<section class="m full"><h2>' + esc(sec.title) + '</h2><div class="kpis">' + kpis + '</div></section>');
      } else if (sec.moduleType === "insight") {
        blocks.push('<section class="m full"><h2>' + esc(sec.title) + '</h2><p class="txt">' + esc(sec.text) + '</p></section>');
      } else if (sec.moduleType === "chart" || sec.moduleType === "relation") {
        var id = "c" + (chartIdx++);
        var opt = {};
        try { opt = Viz.charts.toEChartsOption(sec.spec); } catch (e) { opt = {}; }
        charts.push({ id: id, opt: opt });
        blocks.push('<section class="m half"><h2>' + esc(sec.title) + '</h2><div class="chart" id="' + id + '" style="height:300px;"></div>'
          + (sec.insight ? '<p class="ins">' + esc(sec.insight) + '</p>' : '') + '</section>');
      } else if (sec.moduleType === "text") {
        var txt = String(sec.text || "");
        if (txt.length > 600) txt = txt.slice(0, 600) + "…";
        blocks.push('<section class="m half"><h2>' + esc(sec.title) + '</h2><p class="txt">' + esc(txt) + '</p></section>');
      }
    });

    var echartsTag = opts.inlineEcharts
      ? '<script>' + safeScript(opts.inlineEcharts) + '<\/script>'
      : '<script src="https://cdn.bootcdn.net/ajax/libs/echarts/5.5.0/echarts.min.js"><\/script>';

    // 把 option 序列化进 <script>，转义 "<" 防止 </script> 提前闭合
    var renderJs = charts.map(function (c) {
      var json = JSON.stringify(c.opt).replace(/</g, "\\u003c");
      return 'var _el=document.getElementById("' + c.id + '");if(_el&&window.echarts){echarts.init(_el).setOption(' + json + ');}';
    }).join("\n");

    var css = '*{box-sizing:border-box}body{margin:0;background:#0d1016;color:#e6ecf5;font-family:"Microsoft YaHei",sans-serif;line-height:1.6}'
      + 'header{padding:28px 32px 16px;border-bottom:1px solid #2a3341}header h1{margin:0;font-size:22px}header p{margin:6px 0 0;color:#93a1b5;font-size:12px}'
      + 'main{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:16px;padding:20px 24px 48px}.m{background:#151a23;border:1px solid #2a3341;border-radius:12px;padding:16px}'
      + '.m.full{grid-column:1/-1}.m h2{margin:0 0 12px;font-size:14px;color:#93a1b5}.kpis{display:flex;flex-wrap:wrap;gap:12px}'
      + '.kpi{flex:1 1 140px;background:#1b212c;border:1px solid #2a3341;border-radius:9px;padding:12px 14px}.kpi-v{font-size:22px;font-weight:700;color:#5eead4}.kpi-l{font-size:11.5px;color:#93a1b5;margin-top:3px}'
      + '.chart{width:100%}.txt{color:#c7d2e0;font-size:13px}.ins{margin-top:8px;color:#c7d2e0;font-size:12.5px;border-top:1px solid #2a3341;padding-top:7px}';

    var stamp = dashboard.generatedAt ? new Date(dashboard.generatedAt).toLocaleString() : "";

    return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
      + '<title>' + esc(title) + '</title><style>' + css + '</style></head><body>'
      + '<header><h1>' + esc(title) + '</h1><p>' + esc(stamp) + ' · 由数览（DataLens）——多源数据智能分析助手自动生成</p></header>'
      + '<main>' + blocks.join("") + '</main>'
      + echartsTag + '<script>' + renderJs + '<\/script></body></html>';
  }

  function exportDashboardHtmlFile(dashboard, filename, opts) {
    saveFile(safeFilename(filename || "数据大屏报告") + ".html", new Blob([exportDashboardHtml(dashboard, opts)], { type: "text/html;charset=utf-8" }));
  }

  Viz.export = {
    safeFilename: safeFilename,
    saveFile: saveFile,
    exportChartPng: exportChartPng,
    exportCsv: exportCsv,
    exportJson: exportJson,
    exportDashboardHtml: exportDashboardHtml,
    exportDashboardHtmlFile: exportDashboardHtmlFile,
  };
})(typeof self !== "undefined" ? self : globalThis);
