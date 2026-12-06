// unit-p7-export.test.js —— 整屏导出 HTML 纯逻辑单元测试（P7.5）
// 用法：node unit-p7-export.test.js
"use strict";
const assert = require("assert");
const path = require("path");

const FRONT = path.resolve(__dirname, "..", "frontend");
require(path.join(FRONT, "js", "dataset.js"));
require(path.join(FRONT, "js", "analyze.js"));
require(path.join(FRONT, "js", "charts.js"));
require(path.join(FRONT, "js", "export.js"));
const E = globalThis.Viz.export;

let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failed++; console.log("  ✗ " + name + "\n      " + e.message); }
}

console.log("== export 整屏导出（P7.5） ==");
t("导出 HTML 含标题/章节/图文解读/图表初始化", () => {
  const dash = { title: "测试大屏", generatedAt: 1700000000000, sections: [
    { moduleType: "kpi", title: "核心指标", kpis: [{ label: "数据源", value: "2 个" }] },
    { moduleType: "insight", title: "总览", text: "共导入 2 个数据源。" },
    { moduleType: "chart", title: "占比", spec: { type: "pie", title: "占比", data: { categories: ["a", "b"], values: [1, 2] }, options: {} }, insight: "a 占比 33%。" },
    { moduleType: "text", title: "舆情", text: "一段文本内容。" },
  ]};
  const html = E.exportDashboardHtml(dash, {});
  assert.ok(html.indexOf("测试大屏") >= 0);
  assert.ok(html.indexOf("核心指标") >= 0);
  assert.ok(html.indexOf("共导入 2 个数据源") >= 0);
  assert.ok(html.indexOf("a 占比 33%") >= 0);
  assert.ok(html.indexOf("echarts.init") >= 0);
  assert.ok(html.indexOf("bootcdn") >= 0); // 未内联 → CDN
});
t("内联 echarts 时不再引用 CDN", () => {
  const html = E.exportDashboardHtml({ title: "t", sections: [] }, { inlineEcharts: "var echarts={version:'x'};" });
  assert.ok(html.indexOf("var echarts={version:'x'};") >= 0);
  assert.ok(html.indexOf("bootcdn") < 0);
});
t("内联源码里的 </script> 被转义", () => {
  const html = E.exportDashboardHtml({ title: "t", sections: [] }, { inlineEcharts: "x</script>y" });
  assert.ok(html.indexOf("x</script>y") < 0);
});
t("章节标题里的 HTML 被转义（防注入）", () => {
  const html = E.exportDashboardHtml({ title: "<b>x</b>", sections: [{ moduleType: "insight", title: "<script>t</script>", text: "ok" }] }, {});
  assert.ok(html.indexOf("<script>t</script>") < 0);
  assert.ok(html.indexOf("&lt;script&gt;") >= 0);
});
t("文本模块超长自动截断", () => {
  const long = "长".repeat(1000);
  const html = E.exportDashboardHtml({ title: "t", sections: [{ moduleType: "text", title: "文本", text: long }] }, {});
  assert.ok(html.indexOf("…") >= 0);
});

console.log("\n通过 " + passed + "/" + (passed + failed) + (failed ? "（有失败）" : "（全部通过）"));
process.exit(failed ? 1 : 0);
