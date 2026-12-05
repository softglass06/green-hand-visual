// unit-p3.test.js —— P3 NLP 单元测试：分词 / 词频 / TF-IDF / 聚类 / 情感
"use strict";
const assert = require("assert");
const path = require("path");
const FRONT = path.resolve(__dirname, "..", "frontend");

// Segmentit 是 UMD（module.exports），在 Node 里挂到 global 供 nlp.js 使用
global.Segmentit = require(path.join(FRONT, "vendor", "segmentit.js"));
require(path.join(FRONT, "js", "nlp.js"));

const N = globalThis.Viz.nlp;
let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failed++; console.log("  ✗ " + name + "\n      " + e.message); }
}

console.log("== 分词 / 词频 ==");
t("tokenize 返回带 w 的分词", () => {
  const toks = N.tokenize("人工智能推动产业发展，产业发展需要人才。", {});
  assert.ok(toks.length > 0);
  assert.ok(toks.every((x) => typeof x.w === "string" && x.w.length > 0));
});
t("分词过滤停用词（的/了 不应出现）", () => {
  const toks = N.tokenize("我们的发展是快速的。", { stopWords: N.parseStopWords(N.DEFAULT_STOP) });
  const words = toks.map((x) => x.w);
  assert.ok(!words.includes("的"));
  assert.ok(!words.includes("是"));
  assert.ok(!words.includes("了"));
});
t("frequency 统计正确且降序", () => {
  const toks = [{ w: "人工智能" }, { w: "人工智能" }, { w: "产业" }];
  const freq = N.frequency(toks);
  assert.strictEqual(freq[0].word, "人工智能");
  assert.strictEqual(freq[0].count, 2);
  assert.strictEqual(freq[1].word, "产业");
  assert.strictEqual(freq[1].count, 1);
});

console.log("== TF-IDF ==");
t("区分词比常见词权重高", () => {
  const docs = [
    [{ w: "人工智能" }, { w: "产业" }, { w: "创新" }],
    [{ w: "人工智能" }, { w: "产业" }, { w: "政策" }],
    [{ w: "篮球" }, { w: "足球" }, { w: "比赛" }],
  ];
  const tfs = N.tfidf(docs);
  const w = {};
  tfs[0].forEach((x) => { w[x.term] = x.weight; });
  assert.ok(w["创新"] > w["人工智能"], "创新(只在1篇) 应比 人工智能(在2篇) 权重高");
});
t("analyzeText 产出 keywords + sentiment", () => {
  const r = N.analyzeText("人工智能产业持续增长，企业盈利提高，发展向好。", {});
  assert.ok(r.freq.length > 0);
  assert.ok(r.keywords.length > 0);
  assert.ok(r.sentiment.label === "positive");
  assert.ok(r.tokenCount > 0);
});

console.log("== 聚类 ==");
t("clusterTexts 结构正确（labels/clusters/keywords）", () => {
  const texts = ["人工智能产业创新发展", "人工智能算法算力政策", "篮球足球比赛运动"];
  const r = N.clusterTexts(texts, { k: 2 });
  assert.strictEqual(r.labels.length, 3);
  assert.strictEqual(r.clusters.length, 2);
  assert.ok(r.clusters.every((c) => Array.isArray(c.members) && Array.isArray(c.terms)));
});
t("聚类能分开不同主题（4 篇：2 AI + 2 体育）", () => {
  const texts = [
    "人工智能产业创新发展数据模型",
    "人工智能产业创新算法算力政策",
    "篮球足球比赛运动冠军球员",
    "篮球足球联赛球队进球教练",
  ];
  const r = N.clusterTexts(texts, { k: 2 });
  assert.strictEqual(r.labels[0], r.labels[1], "两篇 AI 应在同簇");
  assert.strictEqual(r.labels[2], r.labels[3], "两篇体育应在同簇");
  assert.notStrictEqual(r.labels[0], r.labels[2], "AI 与体育应分开");
});

console.log("== 情感 ==");
t("正面文本判 positive", () => {
  assert.strictEqual(N.sentiment("业绩增长，盈利扩大，发展向好").label, "positive");
});
t("负面文本判 negative", () => {
  assert.strictEqual(N.sentiment("业绩下降，出现亏损，面临风险").label, "negative");
});
t("中性文本判 neutral", () => {
  assert.strictEqual(N.sentiment("今天召开会议，讨论有关事项").label, "neutral");
});

console.log("\n结果：" + passed + " 通过，" + failed + " 失败");
if (failed > 0) process.exit(1);
