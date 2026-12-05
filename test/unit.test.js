// unit.test.js —— 纯逻辑单元测试（Node 直接加载模块，不依赖浏览器）
// 用法：node unit.test.js
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const FRONT = path.resolve(__dirname, "..", "frontend");
const FIX = path.resolve(__dirname, "fixtures");

// 依序加载模块（挂到 globalThis.Viz）
require(path.join(FRONT, "js", "dataset.js"));
require(path.join(FRONT, "js", "parse-core.js"));
require(path.join(FRONT, "js", "analyze.js"));
require(path.join(FRONT, "js", "ml.js"));
require(path.join(FRONT, "js", "charts.js"));
// SheetJS 供 parseXlsx 使用
global.XLSX = require(path.join(FRONT, "vendor", "xlsx.full.min.js"));

const Viz = globalThis.Viz;
const P = Viz.parse;

let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failed++; console.log("  ✗ " + name + "\n      " + e.message); }
}

function buf(bytes) { return Uint8Array.from(bytes).buffer; }

console.log("== parse-core 编码/分隔符 ==");
t("UTF-8 无 BOM 判 utf-8", () => {
  const b = new TextEncoder().encode("城市,人口\n北京,2184").buffer;
  assert.strictEqual(P.detectEncoding(b), "utf-8");
});
t("UTF-8 BOM 判 utf-8 并去 BOM", () => {
  const b = Uint8Array.from([0xef, 0xbb, 0xbf, 0xe5, 0x8c, 0x97]).buffer;
  assert.strictEqual(P.detectEncoding(b), "utf-8");
  assert.strictEqual(P.decodeText(b, "utf-8"), "北");
});
t("GBK 字节判 gb18030 且正确解码", () => {
  const b = fs.readFileSync(path.join(FIX, "样例-GBK.csv"));
  assert.strictEqual(P.detectEncoding(b), "gb18030");
  const text = P.decodeText(b, "gb18030");
  assert.ok(text.includes("城市"));
  assert.ok(text.includes("北京"));
});
t("GBK 整文件解析 headers/rows 正确", () => {
  const b = fs.readFileSync(path.join(FIX, "样例-GBK.csv"));
  const r = P.parseCsvBuffer(b);
  assert.deepStrictEqual(r.headers, ["城市", "人口(万)", "GDP(亿元)"]);
  assert.strictEqual(r.rows.length, 6);
  assert.deepStrictEqual(r.rows[0], ["北京", "2184", "43760"]);
  assert.strictEqual(r.encoding, "gb18030");
});
t("分隔符探测：制表符", () => {
  assert.strictEqual(P.detectDelimiter("a\tb\tc\n1\t2\t3"), "\t");
});
t("CSV 引号包裹含分隔符", () => {
  const r = P.parseCsv('城市,人口\n"广州,天河",1882');
  assert.deepStrictEqual(r.rows[0], ["广州,天河", "1882"]);
});
t("JSON 对象数组解析", () => {
  const r = P.parseJsonText('[{"城市":"北京","人口":"2184"},{"城市":"上海","人口":"2487"}]');
  assert.deepStrictEqual(r.headers, ["城市", "人口"]);
  assert.strictEqual(r.rows.length, 2);
});

console.log("== XLSX 解析 ==");
t("中文表头 xlsx 解析", () => {
  const b = fs.readFileSync(path.join(FIX, "样例-中文表头.xlsx"));
  const r = P.parseXlsx(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  assert.deepStrictEqual(r.headers, ["城市", "月份", "销售额(元)", "增长率", "负责人"]);
  assert.strictEqual(r.rows.length, 10);
  assert.deepStrictEqual(r.rows[0], ["北京", "2024-01", "1200000", "12.5%", "张三"]);
  assert.strictEqual(r.sheetName, "销售数据");
});

console.log("== dataset 模型 ==");
t("makeTableDataset 结构与 key", () => {
  const ds = Viz.dataset.makeTableDataset({
    name: "t", source: "upload",
    headers: ["城市", "人口"], rows: [["北京", "2184"], ["上海", "2487"]],
  });
  assert.strictEqual(ds.kind, "table");
  assert.strictEqual(ds.columns.length, 2);
  assert.strictEqual(ds.columns[0].key, "c0");
  assert.strictEqual(ds.columns[0].name, "城市");
  assert.strictEqual(ds.rows[0].c0, "北京");
  assert.strictEqual(ds.rows.length, 2);
});

console.log("== analyze 列类型推断 ==");
const A = Viz.analyze;
t("纯数字 → numeric", () => {
  assert.strictEqual(A.inferColumn(["1", "2", "3"]).type, "numeric");
});
t("百分比 → percent", () => {
  assert.strictEqual(A.inferColumn(["12.5%", "8.3%", "-2.1%"]).type, "percent");
});
t("货币符号 → currency", () => {
  assert.strictEqual(A.inferColumn(["￥99", "￥100", "￥88"]).type, "currency");
});
t("日期 → datetime", () => {
  assert.strictEqual(A.inferColumn(["2024-01", "2024-02", "2024-03"]).type, "datetime");
});
t("低基数文本 → categorical", () => {
  assert.strictEqual(A.inferColumn(["北京", "上海", "北京", "广州", "上海", "北京"]).type, "categorical");
});
t("高基数文本 → text", () => {
  assert.strictEqual(A.inferColumn(["很长的一段独立文本甲", "完全不同的一段文本乙"]).type, "text");
});
t("数字夹杂文本 → mixed", () => {
  assert.strictEqual(A.inferColumn(["1", "2", "abc", "3"]).type, "mixed");
});

console.log("== analyze 数值规整 toNumber ==");
t("3.5万 → 35000", () => assert.strictEqual(A.toNumber("3.5万"), 35000));
t("45% → 0.45", () => assert.strictEqual(A.toNumber("45%"), 0.45));
t("￥99 → 99", () => assert.strictEqual(A.toNumber("￥99"), 99));
t("1.2亿元 → 120000000", () => assert.strictEqual(A.toNumber("1.2亿元"), 120000000));
t("1,234 → 1234", () => assert.strictEqual(A.toNumber("1,234"), 1234));
t("纯文本 → null", () => assert.strictEqual(A.toNumber("abc"), null));

console.log("== analyze 聚合 ==");
t("聚合 sum/avg/count", () => {
  const ds = Viz.dataset.makeTableDataset({
    headers: ["城市", "销量"],
    rows: [["北京", "10"], ["北京", "20"], ["上海", "5"]],
  });
  A.inferTypes(ds);
  const sum = A.aggregate(ds, "c0", "c1", "sum");
  assert.deepStrictEqual(sum.categories, ["北京", "上海"]);
  assert.deepStrictEqual(sum.values, [30, 5]);
  const avg = A.aggregate(ds, "c0", "c1", "avg");
  assert.deepStrictEqual(avg.values, [15, 5]);
  const cnt = A.aggregate(ds, "c0", "c1", "count");
  assert.deepStrictEqual(cnt.values, [2, 1]);
});
t("autoPick 选中分类 + 数值列", () => {
  const ds = Viz.dataset.makeTableDataset({
    headers: ["城市", "人口"],
    rows: [["北京", "2184"], ["上海", "2487"], ["广州", "1882"]],
  });
  A.inferTypes(ds);
  const p = A.autoPick(ds);
  assert.strictEqual(p.xKey, "c0");
  assert.strictEqual(p.yKey, "c1");
});

console.log("== charts ChartSpec ==");
t("buildSpec 柱状图结构", () => {
  const ds = Viz.dataset.makeTableDataset({
    headers: ["城市", "销量"],
    rows: [["北京", "10"], ["上海", "20"]],
  });
  A.inferTypes(ds);
  const spec = Viz.charts.buildSpec(ds, { xKey: "c0", yKey: "c1", agg: "sum", chartType: "bar" });
  assert.strictEqual(spec.type, "bar");
  assert.strictEqual(spec.data.categories.length, 2);
  assert.strictEqual(spec.data.values.length, 2);
});
t("toEChartsOption 饼图含 series", () => {
  const ds = Viz.dataset.makeTableDataset({
    headers: ["城市", "销量"],
    rows: [["北京", "10"], ["上海", "20"]],
  });
  A.inferTypes(ds);
  const spec = Viz.charts.buildSpec(ds, { xKey: "c0", yKey: "c1", agg: "sum", chartType: "pie" });
  const opt = Viz.charts.toEChartsOption(spec);
  assert.strictEqual(opt.series[0].type, "pie");
});

console.log("\n结果：" + passed + " 通过，" + failed + " 失败");
if (failed > 0) process.exit(1);
