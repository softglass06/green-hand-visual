// unit-p7.test.js —— 数据源池 Workspace 纯逻辑单元测试（P7.1）
// 用法：node unit-p7.test.js
"use strict";
const assert = require("assert");
const path = require("path");

const FRONT = path.resolve(__dirname, "..", "frontend");
require(path.join(FRONT, "js", "pool.js"));
const pool = globalThis.Viz.pool;

let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failed++; console.log("  ✗ " + name + "\n      " + e.message); }
}

console.log("== pool 数据源池（P7.1） ==");
t("createWorkspace 生成空池", () => {
  const ws = pool.createWorkspace("测试");
  assert.strictEqual(ws.items.length, 0);
  assert.strictEqual(ws.activeId, null);
  assert.strictEqual(ws.name, "测试");
});
t("addItem 首个自动设为 active 且生成 id", () => {
  const ws = pool.createWorkspace();
  const it = pool.addItem(ws, { kind: "table", name: "销售表" });
  assert.strictEqual(ws.items.length, 1);
  assert.strictEqual(ws.activeId, it.id);
  assert.ok(it.id);
});
t("addItem 第二个不抢占 active", () => {
  const ws = pool.createWorkspace();
  const a = pool.addItem(ws, { kind: "table", name: "A" });
  pool.addItem(ws, { kind: "text", name: "B" });
  assert.strictEqual(ws.activeId, a.id);
  assert.strictEqual(ws.items.length, 2);
});
t("setActive / getActive", () => {
  const ws = pool.createWorkspace();
  pool.addItem(ws, { kind: "table", name: "A" });
  const b = pool.addItem(ws, { kind: "text", name: "B" });
  pool.setActive(ws, b.id);
  assert.strictEqual(pool.getActive(ws).id, b.id);
  assert.strictEqual(pool.getActive(ws).kind, "text");
});
t("setActive 对不存在 id 不生效", () => {
  const ws = pool.createWorkspace();
  const a = pool.addItem(ws, { kind: "table", name: "A" });
  pool.setActive(ws, "不存在");
  assert.strictEqual(ws.activeId, a.id);
});
t("removeItem 删除非 active 不影响 active", () => {
  const ws = pool.createWorkspace();
  const a = pool.addItem(ws, { kind: "table", name: "A" });
  const b = pool.addItem(ws, { kind: "text", name: "B" });
  pool.setActive(ws, a.id);
  pool.removeItem(ws, b.id);
  assert.strictEqual(ws.items.length, 1);
  assert.strictEqual(ws.activeId, a.id);
});
t("removeItem 删除 active 后自动切到下一个", () => {
  const ws = pool.createWorkspace();
  const a = pool.addItem(ws, { kind: "table", name: "A" });
  const b = pool.addItem(ws, { kind: "text", name: "B" });
  pool.removeItem(ws, a.id);
  assert.strictEqual(ws.items.length, 1);
  assert.strictEqual(ws.activeId, b.id);
});
t("removeItem 删空后 activeId 归 null", () => {
  const ws = pool.createWorkspace();
  const a = pool.addItem(ws, { kind: "table", name: "A" });
  pool.removeItem(ws, a.id);
  assert.strictEqual(ws.items.length, 0);
  assert.strictEqual(ws.activeId, null);
});
t("count 正确统计 table/text", () => {
  const ws = pool.createWorkspace();
  pool.addItem(ws, { kind: "table", name: "A" });
  pool.addItem(ws, { kind: "table", name: "B" });
  pool.addItem(ws, { kind: "text", name: "C" });
  const c = pool.count(ws);
  assert.strictEqual(c.total, 3);
  assert.strictEqual(c.table, 2);
  assert.strictEqual(c.text, 1);
});
t("kindOfFilename 判型", () => {
  assert.strictEqual(pool.kindOfFilename("a.xlsx"), "table");
  assert.strictEqual(pool.kindOfFilename("a.csv"), "table");
  assert.strictEqual(pool.kindOfFilename("a.json"), "table");
  assert.strictEqual(pool.kindOfFilename("a.txt"), "text");
  assert.strictEqual(pool.kindOfFilename("a.md"), "text");
  assert.strictEqual(pool.kindOfFilename("a.docx"), "text");
  assert.strictEqual(pool.kindOfFilename("noext"), "table");
});

console.log("\n通过 " + passed + "/" + (passed + failed) + (failed ? "（有失败）" : "（全部通过）"));
process.exit(failed ? 1 : 0);
