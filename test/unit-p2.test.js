// unit-p2.test.js —— P2 纯逻辑单元测试：清洗操作链 / 推荐 / TopN / 全图型
"use strict";
const assert = require("assert");
const path = require("path");
const FRONT = path.resolve(__dirname, "..", "frontend");

require(path.join(FRONT, "js", "dataset.js"));
require(path.join(FRONT, "js", "parse-core.js"));
require(path.join(FRONT, "js", "analyze.js"));
require(path.join(FRONT, "js", "ml.js"));
require(path.join(FRONT, "js", "clean.js"));
require(path.join(FRONT, "js", "charts.js"));

const Viz = globalThis.Viz;
const A = Viz.analyze;
const C = Viz.clean;

let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failed++; console.log("  ✗ " + name + "\n      " + e.message); }
}
function mk(headers, rows) {
  const ds = Viz.dataset.makeTableDataset({ headers: headers, rows: rows, name: "t" });
  A.inferTypes(ds);
  return ds;
}

console.log("== clean 操作链 ==");
t("buildDefaultChain：4 个安全项默认启用", () => {
  const ds = mk(["城市", "人口"], [["北京", "100"], ["上海", "200"]]);
  const chain = C.buildDefaultChain(ds);
  assert.strictEqual(chain.length, 4);
  assert.ok(chain.every((op) => op.enabled));
});
t("带单位数值列时追加 normalizeNumeric（默认关）", () => {
  const ds = mk(["指标", "值"], [["A", "3.5万"], ["B", "45%"]]);
  const chain = C.buildDefaultChain(ds);
  const op = chain.find((o) => o.type === "normalizeNumeric");
  assert.ok(op);
  assert.strictEqual(op.enabled, false);
});
t("dropEmptyRows 删除空行", () => {
  const ds = mk(["城市", "人口"], [["北京", "100"], ["", ""], ["上海", "200"]]);
  const r = C.applyOp(ds, { type: "dropEmptyRows" });
  assert.strictEqual(r.dataset.rows.length, 2);
  assert.strictEqual(r.diff.removedRows, 1);
});
t("dedupe 删除重复行", () => {
  const ds = mk(["城市", "人口"], [["北京", "100"], ["北京", "100"], ["上海", "200"]]);
  const r = C.applyOp(ds, { type: "dedupe" });
  assert.strictEqual(r.dataset.rows.length, 2);
  assert.strictEqual(r.diff.removedRows, 1);
});
t("trimHeader 规整空格/空/重名", () => {
  const ds = mk([" 城市 ", "城市", ""], [["北京", "100", "x"]]);
  const r = C.applyOp(ds, { type: "trimHeader" });
  assert.deepStrictEqual(r.dataset.columns.map((c) => c.name), ["城市", "城市2", "列3"]);
});
t("normalizeNumeric 把 3.5万/45% 转数值", () => {
  const ds = mk(["指标", "值"], [["A", "3.5万"], ["B", "45%"]]);
  const r = C.applyOp(ds, { type: "normalizeNumeric", params: { allNumeric: true } });
  assert.strictEqual(r.dataset.rows[0].c1, 35000);
  assert.strictEqual(r.dataset.rows[1].c1, 0.45);
});
t("fillMissing zero / mean / drop", () => {
  const ds = mk(["城市", "人口"], [["北京", "100"], ["上海", ""], ["广州", "200"]]);
  const z = C.applyOp(ds, { type: "fillMissing", targetColumn: "c1", params: { targetColumn: "c1", strategy: "zero" } });
  assert.strictEqual(z.dataset.rows[1].c1, 0);
  const m = C.applyOp(ds, { type: "fillMissing", targetColumn: "c1", params: { targetColumn: "c1", strategy: "mean" } });
  assert.strictEqual(m.dataset.rows[1].c1, 150);
  const d = C.applyOp(ds, { type: "fillMissing", targetColumn: "c1", params: { targetColumn: "c1", strategy: "drop" } });
  assert.strictEqual(d.dataset.rows.length, 2);
});
t("操作链可撤销：关掉 dedupe 即恢复", () => {
  const ds = mk(["城市", "人口"], [["北京", "100"], ["北京", "100"], ["上海", "200"]]);
  const chain = C.buildDefaultChain(ds);
  const on = C.applyChain(ds, chain).dataset;
  const dedupeOp = chain.find((o) => o.type === "dedupe");
  dedupeOp.enabled = false;
  const off = C.applyChain(ds, chain).dataset;
  assert.strictEqual(on.rows.length, 2);
  assert.strictEqual(off.rows.length, 3);
});

console.log("== analyze TopN + 推荐 ==");
t("aggregate limit 取 TopN（按值降序）", () => {
  const ds = mk(["城市", "销量"], [["北京", "100"], ["上海", "20"], ["广州", "30"]]);
  const r = A.aggregate(ds, "c0", "c1", "sum", 2);
  assert.deepStrictEqual(r.categories, ["北京", "广州"]);
  assert.deepStrictEqual(r.values, [100, 30]);
});
t("recommendCharts：时间+数值 → 折线优先", () => {
  const ds = mk(["月份", "销量"], [["2024-01", "100"], ["2024-02", "200"], ["2024-03", "150"]]);
  assert.strictEqual(A.recommendCharts(ds, "c0", "c1").candidates[0].type, "line");
});
t("recommendCharts：少分类+数值 → 饼图优先", () => {
  const ds = mk(["城市", "人口"], [["北京", "100"], ["上海", "200"], ["广州", "150"]]);
  assert.strictEqual(A.recommendCharts(ds, "c0", "c1").candidates[0].type, "pie");
});
t("recommendCharts：两数值列 → 散点优先", () => {
  const ds = mk(["身高", "体重"], [["170", "60"], ["180", "75"], ["165", "55"]]);
  assert.strictEqual(A.recommendCharts(ds, "c0", "c1").candidates[0].type, "scatter");
});

console.log("== charts 全图型 buildSpec / option ==");
t("buildSpec scatter 产出点集", () => {
  const ds = mk(["身高", "体重"], [["170", "60"], ["180", "75"]]);
  const spec = Viz.charts.buildSpec(ds, { xKey: "c0", yKey: "c1", chartType: "scatter" });
  assert.strictEqual(spec.type, "scatter");
  assert.deepStrictEqual(spec.data.points[0], [170, 60]);
});
t("buildSpec radar 产出指标", () => {
  const ds = mk(["城市", "销量", "利润"], [["北京", "100", "20"], ["上海", "200", "40"]]);
  const spec = Viz.charts.buildSpec(ds, { xKey: "c0", yKey: "c1", chartType: "radar" });
  assert.ok(spec.data.indicators.length >= 2);
  assert.ok(spec.data.series.length >= 1);
});
t("buildSpec heatmap 产出矩阵", () => {
  const ds = mk(["城市", "月份", "销量"], [["北京", "1月", "10"], ["北京", "2月", "20"], ["上海", "1月", "30"]]);
  const spec = Viz.charts.buildSpec(ds, { xKey: "c0", yKey: "c2", zKey: "c1", agg: "sum", chartType: "heatmap" });
  assert.deepStrictEqual(spec.data.xCats, ["北京", "上海"]);
  assert.deepStrictEqual(spec.data.yCats, ["1月", "2月"]);
  assert.strictEqual(spec.data.values.length, 4);
});
t("buildSpec gauge 产出单值", () => {
  const ds = mk(["销量"], [["100"], ["200"]]);
  const spec = Viz.charts.buildSpec(ds, { yKey: "c0", agg: "sum", chartType: "gauge" });
  assert.strictEqual(spec.data.value, 300);
});
t("toEChartsOption 各图型含 series", () => {
  const ds = mk(["城市", "销量"], [["北京", "10"], ["上海", "20"]]);
  ["bar", "pie", "line", "area", "scatter", "radar", "gauge"].forEach((type) => {
    const sel = { xKey: "c0", yKey: "c1", agg: "sum", chartType: type };
    if (type === "gauge") sel.xKey = null;
    const spec = Viz.charts.buildSpec(ds, sel);
    const opt = Viz.charts.toEChartsOption(spec);
    assert.ok(opt.series && opt.series.length, type + " 应有 series");
  });
});
t("主题切换改变配色", () => {
  Viz.charts.setTheme("light");
  assert.strictEqual(Viz.charts.getTheme(), "light");
  Viz.charts.setTheme("dark");
  assert.strictEqual(Viz.charts.getTheme(), "dark");
});

console.log("\n结果：" + passed + " 通过，" + failed + " 失败");
if (failed > 0) process.exit(1);
