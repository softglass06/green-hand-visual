// run_browser_test.mjs —— 用 CDP 驱动 headless Chrome，等待异步测试真正跑完。
// 用法：node run_browser_test.mjs <URL>
// 测试页在结束时把 document.title 置为 XXX-PASS / XXX-FAIL，脚本据此判定。
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const url = process.argv[2];
if (!url) { console.error("缺少 URL 参数"); process.exit(2); }

const PORT = 9223;
const profile = process.env.TEMP
  ? process.env.TEMP + "/cdp-profile-" + process.pid
  : "/tmp/cdp-profile-" + process.pid;

const chrome = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--no-sandbox",
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  url,
], { stdio: "ignore" });

let ws;
try {
  // 等待 DevTools 端口就绪
  let target = null;
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      target = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (target) break;
    } catch (e) { /* 还没就绪 */ }
    await sleep(500);
  }
  if (!target) throw new Error("无法连接 DevTools");

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let msgId = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
  };
  function send(method, params) {
    return new Promise((res) => {
      const id = ++msgId;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  await send("Runtime.enable");

  // 轮询 document.title 直到出现 PASS / FAIL
  let finalTitle = "";
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    const r = await send("Runtime.evaluate", { expression: "document.title", returnByValue: true });
    const t = r.result && r.result.value;
    if (t && /(PASS|FAIL)$/.test(t)) { finalTitle = t; break; }
    await sleep(300);
  }

  const rr = await send("Runtime.evaluate", {
    expression: 'document.getElementById("result") ? document.getElementById("result").textContent : "(无结果节点)"',
    returnByValue: true,
  });

  console.log("TITLE: " + (finalTitle || "(超时未完成)"));
  console.log("RESULT:\n" + (rr.result && rr.result.value));
  process.exitCode = (finalTitle && finalTitle.endsWith("PASS")) ? 0 : 1;
} catch (e) {
  console.error("驱动失败: " + e.message);
  process.exitCode = 2;
} finally {
  try { if (ws) ws.close(); } catch (e) {}
  chrome.kill();
}
