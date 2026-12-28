/* report.js —— 智能洞察报告（P13.2）。
 * 复用 dashboard.generate 自动编排结果，在最前面补一段「分析结论」，可选并入异常检测 /
 * 趋势预测的结论，形成一份"带结论"的报告；支持导出 Markdown，HTML 复用 export.js。
 * 纯函数，可在 Node 单测。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function cell(s) {
    return String(s == null ? "" : s).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  }

  function buildSummary(kpi, sections, notes) {
    var parts = [];
    var kpis = (kpi && kpi.kpis) || [];
    var dataKpi = null, rowKpi = null;
    kpis.forEach(function (k) {
      if (k.label === "数据源") dataKpi = k;
      if (k.label === "数据行") rowKpi = k;
    });
    parts.push("本次分析共 " + (dataKpi ? dataKpi.value : "若干") + " 数据源"
      + (rowKpi ? "、" + rowKpi.value + " 数据行" : "") + "。");

    sections.filter(function (s) { return s.moduleType === "chart" || s.moduleType === "relation"; })
      .slice(0, 3)
      .forEach(function (s) { if (s.insight) parts.push(s.insight); });

    (notes || []).forEach(function (n) { if (n) parts.push(n); });
    return parts.join(" ");
  }

  function chartDataLine(spec) {
    if (!spec) return "";
    var name = (Viz.charts && Viz.charts.TYPE_NAMES[spec.type]) || spec.type || "图表";
    var d = spec.data || {};
    if (d.categories && d.values) {
      var topIdx = 0;
      for (var i = 1; i < d.values.length; i++) if (d.values[i] > d.values[topIdx]) topIdx = i;
      var top = d.categories.length
        ? "最高「" + d.categories[topIdx] + "」（" + Viz.insight.humanNum(d.values[topIdx]) + "）"
        : "暂无分类";
      return "- 图型：" + name + "；共 " + d.categories.length + " 个分类，" + top + "。";
    }
    if (d.points) return "- 图型：" + name + "；共 " + d.points.length + " 个数据点。";
    if (d.indicators) return "- 图型：" + name + "；" + d.indicators.length + " 个指标。";
    if (d.xCats) return "- 图型：" + name + "；" + d.xCats.length + " × " + d.yCats.length + " 个单元格。";
    if (typeof d.value === "number") return "- 图型：" + name + "；当前值 " + d.value + "。";
    return "- 图型：" + name + "。";
  }

  /** 生成报告（Dashboard 结构 + isReport 标记 + 分析结论段） */
  function generate(workspace, opts) {
    opts = opts || {};
    var base = Viz.dashboard.generate(workspace, { title: opts.title || "数据分析报告" });
    var sections = (base.sections || []).slice();
    var kpi = sections.length && sections[0].moduleType === "kpi" ? sections.shift() : null;
    var notes = (opts.notes || []).filter(Boolean);
    var summarySec = {
      id: "rp_summary", moduleType: "insight", title: "分析结论", size: "full",
      text: buildSummary(kpi, sections, notes),
    };
    sections.unshift(summarySec);
    if (kpi) sections.unshift(kpi);
    return {
      id: "report_" + Date.now(),
      title: base.title,
      generatedAt: base.generatedAt,
      sections: sections,
      isReport: true,
    };
  }

  /** 报告 → Markdown（结论 + KPI 表 + 每图解读） */
  function toMarkdown(report) {
    var lines = [];
    lines.push("# " + (report.title || "数据分析报告"));
    lines.push("");
    lines.push("> 生成时间：" + new Date(report.generatedAt || Date.now()).toLocaleString() + " · 由数览（DataLens）——多源数据智能分析助手自动生成");
    lines.push("");

    (report.sections || []).forEach(function (sec) {
      lines.push("## " + (sec.title || ""));
      lines.push("");
      if (sec.moduleType === "kpi") {
        lines.push("| 指标 | 数值 | 说明 |");
        lines.push("| --- | --- | --- |");
        (sec.kpis || []).forEach(function (k) {
          lines.push("| " + cell(k.label) + " | " + cell(k.value) + " | " + cell(k.detail || "") + " |");
        });
        lines.push("");
        return;
      }
      if (sec.moduleType === "chart" || sec.moduleType === "relation") {
        lines.push(chartDataLine(sec.spec));
        if (sec.insight) {
          lines.push("");
          lines.push("**解读：** " + sec.insight);
        }
        lines.push("");
        return;
      }
      var text = String(sec.text || "");
      if (text.length > 1200) text = text.slice(0, 1200) + "…";
      if (text) lines.push(text);
      lines.push("");
    });
    return lines.join("\n");
  }

  Viz.report = {
    generate: generate,
    toMarkdown: toMarkdown,
    chartDataLine: chartDataLine,
  };
})(typeof self !== "undefined" ? self : globalThis);
