// unit-p7-insight.test.js —— 图文解读 insight 纯逻辑单元测试（P7.3）
// 用法：node unit-p7-insight.test.js
"use strict";
const assert = require("assert");
const path = require("path");

const FRONT = path.resolve(__dirname, "..", "frontend");
require(path.join(FRONT, "js", "dataset.js"));
require(path.join(FRONT, "js", "analyze.js"));
require(path.join(FRONT, "js", "insight.js"));
const Viz = globalThis.Viz;
const I = Viz.insight;

let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failed++; console.log("  ✗ " + name + "\n      " + e.message); }
}

function tbl(headers, rows, name) {
  const ds = Viz.dataset.makeTableDataset({ headers: headers, rows: rows, name: name || "t" });
  Viz.analyze.inferTypes(ds);
  return ds;
}

console.log("== insight 图文解读（P7.3） ==");
t("humanNum 万/亿/尾零", () => {
  assert.strictEqual(I.humanNum(3864000), "386.4 万");
  assert.strictEqual(I.humanNum(150000000), "1.5 亿");
  assert.strictEqual(I.humanNum(450), "450");
  assert.strictEqual(I.humanNum(3.14159), "3.14");
});
t("pearson 完全正相关=1", () => {
  assert.strictEqual(I.pearson([1, 2, 3], [1, 2, 3]), 1);
});
t("pearson 完全负相关=-1", () => {
  assert.strictEqual(I.pearson([1, 2, 3], [3, 2, 1]), -1);
});
t("pearson 零方差 → null", () => {
  assert.strictEqual(I.pearson([1, 1, 1], [1, 2, 3]), null);
});
t("corrLabel 方向与强度", () => {
  assert.strictEqual(I.corrLabel(0.9), "强正相关");
  assert.strictEqual(I.corrLabel(-0.5), "中等负相关");
  assert.strictEqual(I.corrLabel(0.1), "弱正相关");
});
t("describeTable 分类×数值：合计/平均/最高占比", () => {
  const ds = tbl(["城市", "销售额"], [["北京", 100], ["上海", 200], ["广州", 150]]);
  const s = I.describeTable(ds, { xKey: "c0", yKey: "c1", agg: "sum" });
  assert.ok(s.indexOf("共 3 行") >= 0, s);
  assert.ok(s.indexOf("合计 450") >= 0, s);
  assert.ok(s.indexOf("平均 150") >= 0, s);
  assert.ok(s.indexOf("上海") >= 0 && s.indexOf("44%") >= 0, s);
});
t("describeTable 时间序列 → 趋势句", () => {
  const ds = tbl(["月份", "销售额"], [["2024-01", 100], ["2024-02", 120], ["2024-03", 150]]);
  const s = I.describeTable(ds, { xKey: "c0", yKey: "c1", agg: "sum" });
  assert.ok(s.indexOf("上升趋势") >= 0, s);
});
t("describeTable 数值×数值 → 相关性句", () => {
  const ds = tbl(["广告费", "销售额"], [[1, 10], [2, 20], [3, 30]]);
  const s = I.describeTable(ds, { xKey: "c0", yKey: "c1", agg: "sum" });
  assert.ok(s.indexOf("相关系数约 1.00") >= 0, s);
  assert.ok(s.indexOf("强正相关") >= 0, s);
});
t("describeTable 空数据 → 明确提示", () => {
  const ds = Viz.dataset.makeTableDataset({ headers: ["a"], rows: [], name: "空" });
  assert.ok(I.describeTable(ds, { xKey: "c0", yKey: "c0" }).indexOf("没有数据行") >= 0);
});
t("describeTable 非数值 Y → 计数类提示", () => {
  const ds = tbl(["城市", "备注"], [["北京", "x"], ["上海", "y"]]);
  const s = I.describeTable(ds, { xKey: "c0", yKey: "c1", agg: "sum" });
  assert.ok(s.indexOf("不是数值列") >= 0, s);
});
t("describeTable 未选列 → 引导提示", () => {
  const ds = tbl(["城市", "销售额"], [["北京", 100]]);
  const s = I.describeTable(ds, {});
  assert.ok(s.indexOf("请选择") >= 0, s);
});
t("describeText 文本解读", () => {
  const s = I.describeText({
    chars: 100, tokenCount: 20,
    sentiment: { label: "positive", positive: 5, negative: 1 },
    keywords: [{ term: "AI", weight: 0.8 }, { term: "数据", weight: 0.6 }],
  });
  assert.ok(s.indexOf("全文共 100 字") >= 0, s);
  assert.ok(s.indexOf("情感倾向为「积极」") >= 0, s);
  assert.ok(s.indexOf("AI、数据") >= 0, s);
});
t("describeText 无内容 → 提示", () => {
  assert.ok(I.describeText({}).indexOf("尚未分析") >= 0);
});

console.log("\n通过 " + passed + "/" + (passed + failed) + (failed ? "（有失败）" : "（全部通过）"));
process.exit(failed ? 1 : 0);
