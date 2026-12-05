// unit-p5.test.js —— P5 机器学习个性化：特征(含 timeSpan) / 分类器训练/预测/重排
"use strict";
const assert = require("assert");
const path = require("path");
const FRONT = path.resolve(__dirname, "..", "frontend");

require(path.join(FRONT, "js", "dataset.js"));
require(path.join(FRONT, "js", "analyze.js"));
require(path.join(FRONT, "js", "ml.js"));

const N = globalThis.Viz.ml;
let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failed++; console.log("  ✗ " + name + "\n      " + e.message); }
}

console.log("== 特征提取 ==");
t("extractFeatures 含 timeSpan（日期列）", () => {
  const ds = Viz.dataset.makeTableDataset({
    headers: ["月份", "销量"],
    rows: [["2024-01", "10"], ["2024-02", "20"], ["2024-03", "30"]],
  });
  Viz.analyze.inferTypes(ds);
  const f = N.extractFeatures(ds);
  assert.strictEqual(f.hasDatetime, true);
  assert.ok(f.timeSpan > 50 && f.timeSpan < 70, "timeSpan 应约 60 天，实际 " + f.timeSpan);
  assert.strictEqual(f.rowCount, 3);
});

console.log("== 分类器训练 / 预测 ==");
t("样本 <3 时 train 返回 null（冷启动）", () => {
  const feats = { colCount: 2, hasDatetime: false, dispersion: 0.2, rowCount: 10, timeSpan: null, typeDistribution: { categorical: 1, numeric: 1 } };
  assert.strictEqual(N.train([{ action: "chartChoice", choice: "pie", features: feats }]), null);
});
t("训练后预测偏好为 pie", () => {
  const feats = { colCount: 2, hasDatetime: false, dispersion: 0.2, rowCount: 10, timeSpan: null, typeDistribution: { categorical: 1, numeric: 1 } };
  const events = [];
  for (let i = 0; i < 20; i++) events.push({ action: "chartChoice", choice: "pie", features: feats });
  const model = N.train(events);
  assert.ok(model);
  assert.strictEqual(model.sampleCount, 20);
  N.setModel(model);
  const pred = N.predict(feats);
  assert.strictEqual(pred[0].type, "pie");
  assert.ok(pred[0].confidence > 0.5, "pie 置信度应较高，实际 " + pred[0].confidence);
});
t("rerank 把模型偏好提到第一", () => {
  const feats = { colCount: 2, hasDatetime: false, dispersion: 0.2, rowCount: 10, timeSpan: null, typeDistribution: { categorical: 1, numeric: 1 } };
  const candidates = [
    { type: "bar", confidence: 0.9, reason: "x" },
    { type: "pie", confidence: 0.78, reason: "y" },
    { type: "line", confidence: 0.45, reason: "z" },
  ];
  const ranked = N.rerank(candidates, feats);
  assert.strictEqual(ranked[0].type, "pie");
});
t("无模型时 rerank 回退规则（不改顺序）", () => {
  const feats = { colCount: 2, hasDatetime: false, dispersion: 0.2, rowCount: 10, timeSpan: null, typeDistribution: { categorical: 1, numeric: 1 } };
  const candidates = [
    { type: "bar", confidence: 0.9, reason: "x" },
    { type: "pie", confidence: 0.78, reason: "y" },
  ];
  N.setModel(null);
  const ranked = N.rerank(candidates, feats);
  assert.strictEqual(ranked[0].type, "bar");
});

console.log("\n结果：" + passed + " 通过，" + failed + " 失败");
if (failed > 0) process.exit(1);
