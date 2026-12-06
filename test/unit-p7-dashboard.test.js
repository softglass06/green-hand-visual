// unit-p7-dashboard.test.js —— 智能大屏生成器 generate 纯逻辑单元测试（P7.4）
// 用法：node unit-p7-dashboard.test.js
"use strict";
const assert = require("assert");
const path = require("path");

const FRONT = path.resolve(__dirname, "..", "frontend");
require(path.join(FRONT, "js", "dataset.js"));
require(path.join(FRONT, "js", "analyze.js"));
require(path.join(FRONT, "js", "clean.js"));
require(path.join(FRONT, "js", "charts.js"));
require(path.join(FRONT, "js", "insight.js"));
require(path.join(FRONT, "js", "relate.js"));
require(path.join(FRONT, "js", "dashboard.js"));
const Viz = globalThis.Viz;

let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failed++; console.log("  ✗ " + name + "\n      " + e.message); }
}

function tableItem(name, headers, rows) {
  const ds = Viz.dataset.makeTableDataset({ headers: headers, rows: rows, name: name });
  Viz.analyze.inferTypes(ds);
  return { id: name, kind: "table", name: name, raw: ds, chain: Viz.clean.buildDefaultChain(ds) };
}
function textItem(name, text) {
  return { id: name, kind: "text", name: name, text: text };
}
function ws(items) { return { items: items, activeId: null }; }

console.log("== dashboard 智能大屏生成（P7.4） ==");
t("空数据池 → 无模块", () => {
  const d = Viz.dashboard.generate(ws([]));
  assert.strictEqual(d.sections.length, 0);
});
t("单表 → KPI + 总览 + 图表，且 KPI 数值正确", () => {
  const d = Viz.dashboard.generate(ws([tableItem("销售", ["城市", "销售额"], [["北京", 100], ["上海", 200], ["广州", 150]])]));
  const types = d.sections.map((s) => s.moduleType);
  assert.strictEqual(types[0], "kpi");
  assert.ok(types.indexOf("insight") >= 0);
  assert.ok(types.indexOf("chart") >= 0);
  const kpi = d.sections[0];
  assert.strictEqual(kpi.kpis[0].label, "数据源");
  assert.strictEqual(kpi.kpis[0].value, "1 个");
  assert.strictEqual(kpi.kpis[1].value, "3"); // 数据行
  assert.ok(kpi.kpis.some((k) => k.label.indexOf("销售额") >= 0 && k.label.indexOf("合计") >= 0));
  const chart = d.sections.find((s) => s.moduleType === "chart");
  assert.ok(chart.spec && chart.spec.type);
  assert.ok(chart.insight.length > 0);
});
t("两表共享键 → 生成关联模块", () => {
  const d = Viz.dashboard.generate(ws([
    tableItem("销售", ["城市", "销售额"], [["北京", 100], ["上海", 200]]),
    tableItem("人口", ["城市", "人口"], [["北京", 2184], ["广州", 1882]]),
  ]));
  const rel = d.sections.find((s) => s.moduleType === "relation");
  assert.ok(rel, "应有 relation 模块");
  assert.ok(rel.spec && rel.insight.indexOf("关联") >= 0);
});
t("文本 → 生成文本模块", () => {
  const d = Viz.dashboard.generate(ws([textItem("舆情", "人工智能是培育新质生产力的关键抓手。")]));
  const tsec = d.sections.find((s) => s.moduleType === "text");
  assert.ok(tsec);
  assert.ok(tsec.text.length > 0);
});
t("无数值列的表 → 有 KPI 但不出图表", () => {
  const d = Viz.dashboard.generate(ws([tableItem("名单", ["姓名"], [["张三"], ["李四"]])]));
  assert.ok(d.sections.some((s) => s.moduleType === "kpi"));
  assert.ok(!d.sections.some((s) => s.moduleType === "chart"));
});
t("KPI 数据源统计多表多文本", () => {
  const d = Viz.dashboard.generate(ws([
    tableItem("A", ["城市", "人口"], [["北京", 2184]]),
    tableItem("B", ["城市", "人口"], [["上海", 2487]]),
    textItem("C", "一些文本内容"),
  ]));
  const kpi = d.sections[0];
  assert.strictEqual(kpi.kpis[0].value, "3 个");
  assert.strictEqual(kpi.kpis[1].value, "2"); // 数据行 = 1+1
});

console.log("\n通过 " + passed + "/" + (passed + failed) + (failed ? "（有失败）" : "（全部通过）"));
process.exit(failed ? 1 : 0);
