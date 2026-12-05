// smoke.mjs —— 加载任意页面并执行一段探针表达式，返回结果。
// 用法：node smoke.mjs <URL> <probeExpr>
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const url = process.argv[2];
const probe = process.argv[3];
if (!url || !probe) { console.error("用法: node smoke.mjs <URL> <probeExpr>"); process.exit(2); }

const PORT = 9224;
const profile = (process.env.TEMP || "/tmp") + "/cdp-smoke-" + process.pid;
const chrome = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--no-sandbox",
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, url,
], { stdio: "ignore" });

let ws;
try {
  let target = null;
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      target = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (target) break;
    } catch (e) {}
    await sleep(500);
  }
  if (!target) throw new Error("无法连接 DevTools");
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let id = 0; const pending = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } };
  const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });

  await send("Runtime.enable");
  await sleep(800); // 等脚本执行完
  const r = await send("Runtime.evaluate", { expression: probe, returnByValue: true });
  console.log(JSON.stringify(r.result ? r.result.value : null));
  // 顺带抓取是否有未捕获异常（简单检查页面仍有 Viz 即可）
} catch (e) {
  console.error("驱动失败: " + e.message);
  process.exitCode = 2;
} finally {
  try { if (ws) ws.close(); } catch (e) {}
  chrome.kill();
}
