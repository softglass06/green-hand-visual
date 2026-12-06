// unit-p7-relate.test.js —— 跨文件关联 relate 纯逻辑单元测试（P7.2）
// 用法：node unit-p7-relate.test.js
"use strict";
const assert = require("assert");
const path = require("path");

const FRONT = path.resolve(__dirname, "..", "frontend");
require(path.join(FRONT, "js", "dataset.js"));
require(path.join(FRONT, "js", "relate.js"));
const Viz = globalThis.Viz;
const R = Viz.relate;

let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failed++; console.log("  ✗ " + name + "\n      " + e.message); }
}

function tbl(headers, rows, name) {
  return Viz.dataset.makeTableDataset({ headers: headers, rows: rows, name: name || "t" });
}

console.log("== relate 跨文件关联（P7.2） ==");
t("norm / normKey 规范化", () => {
  assert.strictEqual(R.norm(" 城市 "), "城市");
  assert.strictEqual(R.norm("GDP"), "gdp");
  assert.strictEqual(R.normKey(null), "");
  assert.strictEqual(R.normKey(123), "123");
});
t("valueOverlap 完全相同=1", () => {
  assert.strictEqual(R.valueOverlap(["北京", "上海"], ["北京", "上海"]), 1);
});
t("valueOverlap 完全不相交=0", () => {
  assert.strictEqual(R.valueOverlap(["北京"], ["上海"]), 0);
});
t("valueOverlap 部分重合", () => {
  const v = R.valueOverlap(["北京", "上海", "广州"], ["北京", "上海"]);
  assert.ok(Math.abs(v - 2 / 3) < 1e-9, "期望 2/3，实际 " + v);
});
t("suggestRelation 列结构一致 → concat", () => {
  const a = tbl(["城市", "人口"], [["北京", 2184]]);
  const b = tbl(["人口", "城市"], [["广州", 1882]]); // 顺序不同但列名一致
  const s = R.suggestRelation(a, b);
  assert.ok(s.candidates.some((c) => c.type === "concat"));
});
t("suggestRelation 同名列 → join", () => {
  const a = tbl(["城市", "销售额"], [["北京", 100]]);
  const b = tbl(["城市", "人口"], [["北京", 2184]]);
  const s = R.suggestRelation(a, b);
  const j = s.candidates.find((c) => c.type === "join");
  assert.ok(j, "应有 join 候选");
  assert.strictEqual(j.keyPairs[0].leftName, "城市");
});
t("suggestRelation 列名不同但值高度重合 → join", () => {
  const a = tbl(["地区", "销售额"], [["北京", 100], ["上海", 200]]);
  const b = tbl(["城市", "人口"], [["北京", 2184], ["上海", 2487], ["广州", 1882]]);
  const s = R.suggestRelation(a, b);
  const j = s.candidates.find((c) => c.type === "join");
  assert.ok(j, "应有 join 候选");
  assert.strictEqual(j.keyPairs[0].leftName, "地区");
  assert.strictEqual(j.keyPairs[0].rightName, "城市");
});
t("innerJoin 按共同键合并，无匹配的不进结果", () => {
  const a = tbl(["城市", "销售额"], [["北京", 100], ["上海", 200]]);
  const b = tbl(["城市", "人口"], [["北京", 2184], ["广州", 1882]]);
  const m = R.innerJoin(a, b, "c0", "c0");
  assert.strictEqual(m.columns.length, 3);
  assert.strictEqual(m.rows.length, 1);
  assert.strictEqual(m.rows[0]["c0"], "北京");
  assert.strictEqual(m.rows[0]["c1"], 100);
  assert.strictEqual(m.rows[0]["c2"], 2184);
});
t("innerJoin 重名右列自动加序号", () => {
  const a = tbl(["名称", "数值"], [["x", 1]]);
  const b = tbl(["名称", "数值"], [["x", 2]]);
  const m = R.innerJoin(a, b, "c0", "c0");
  assert.deepStrictEqual(m.columns.map((c) => c.name), ["名称", "数值", "数值（2）"]);
  assert.strictEqual(m.rows[0]["c2"], 2);
});
t("innerJoin 完全无匹配 → 空表（0 行）", () => {
  const a = tbl(["城市", "销售额"], [["北京", 100]]);
  const b = tbl(["城市", "人口"], [["上海", 2487]]);
  const m = R.innerJoin(a, b, "c0", "c0");
  assert.strictEqual(m.rows.length, 0);
});
t("concat 纵向拼接并补齐独有列", () => {
  const a = tbl(["城市", "人口"], [["北京", 2184], ["上海", 2487]]);
  const b = tbl(["城市", "人口", "GDP"], [["广州", 1882, 30355]]);
  const m = R.concat(a, b);
  assert.deepStrictEqual(m.columns.map((c) => c.name), ["城市", "人口", "GDP"]);
  assert.strictEqual(m.rows.length, 3);
  assert.strictEqual(m.rows[0]["c2"], null); // 北京没有 GDP
  assert.strictEqual(m.rows[2]["c2"], 30355); // 广州有 GDP
  assert.strictEqual(m.rows[2]["c0"], "广州");
});

console.log("\n通过 " + passed + "/" + (passed + failed) + (failed ? "（有失败）" : "（全部通过）"));
process.exit(failed ? 1 : 0);
