// run_crawl_test.mjs —— 用 CDP 驱动 Flask 服务的真实 index.html，跑 P4 爬取链路测试。
// 用法：node run_crawl_test.mjs <Flask地址，如 http://127.0.0.1:8765/>
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const url = process.argv[2];
if (!url) { console.error("缺少 Flask 地址参数"); process.exit(2); }

const PORT = 9225;
const profile = (process.env.TEMP || "/tmp") + "/cdp-crawl-" + process.pid;
const chrome = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--no-sandbox",
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, url,
], { stdio: "ignore" });

const TEST_EXPR = `(async function(){
  var results = [];
  function ok(n,c){ results.push({ name:n, pass: !!c }); }
  function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
  async function waitFor(fn, t){ var t0=Date.now(); while(Date.now()-t0<(t||15000)){ var v=fn(); if(v) return v; await sleep(150); } return null; }

  // 1. 后端在线
  ok("后端配置注入", !!window.__VIZ_CONFIG__);
  await waitFor(function(){ var b=document.getElementById('crawlBar'); return b && b.style.display !== 'none'; });
  ok("爬取入口可见(后端在线)", document.getElementById('crawlBar').style.display !== 'none');

  // 2. 内网 URL 被拒
  document.getElementById('crawlUrl').value = 'http://127.0.0.1';
  document.getElementById('crawlBtn').click();
  var note = document.getElementById('crawlNote');
  await waitFor(function(){ return note.textContent.indexOf('不支持') >= 0; });
  ok("内网 URL 被拒(中文提示)", note.textContent.indexOf('不支持') >= 0);

  // 3. mock fetch → 表格 dataset → 预览+出图
  var fakeTable = { kind:'table', name:'测试榜单', source:'crawl',
    columns:[{key:'c0',name:'城市',type:'text',confidence:0,sample:[]},{key:'c1',name:'人口',type:'text',confidence:0,sample:[]}],
    rows:[{c0:'北京',c1:'2184'},{c0:'上海',c1:'2487'},{c0:'广州',c1:'1882'}],
    text:'', tokens:[], tfidf:[], clusters:[], sentiment:null, meta:{url:'http://x', createdAt: Date.now()} };
  var origFetch = window.fetch;
  window.fetch = function(){ return Promise.resolve({ ok:true, json:function(){ return Promise.resolve({ dataset: fakeTable }); } }); };
  document.getElementById('crawlUrl').value = 'http://example.com';
  document.getElementById('crawlBtn').click();
  await waitFor(function(){ var t=document.getElementById('previewTable'); return t && t.querySelectorAll('tr').length > 1; });
  ok("爬表格 → 预览渲染", document.getElementById('previewTable').querySelectorAll('tr').length > 1);
  await waitFor(function(){ return document.getElementById('chart').querySelector('canvas'); });
  ok("爬表格 → 图表出图", !!document.getElementById('chart').querySelector('canvas'));

  // 4. mock fetch → 文本 dataset → 分词
  var fakeText = { kind:'text', name:'网页正文', source:'crawl',
    columns:[], rows:[], text:'人工智能推动产业发展，产业创新持续加速。',
    tokens:[], tfidf:[], clusters:[], sentiment:null, meta:{url:'http://x', createdAt: Date.now()} };
  window.fetch = function(){ return Promise.resolve({ ok:true, json:function(){ return Promise.resolve({ dataset: fakeText }); } }); };
  document.getElementById('crawlUrl').value = 'http://example.org';
  document.getElementById('crawlBtn').click();
  await waitFor(function(){ return document.getElementById('wordList').querySelectorAll('.witem').length > 0; });
  ok("爬正文 → 分词(候选词)", document.getElementById('wordList').querySelectorAll('.witem').length > 0);
  window.fetch = origFetch;

  return results;
})()`;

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
  await sleep(1500); // 等页面加载 + 脚本执行
  const r = await send("Runtime.evaluate", { expression: TEST_EXPR, awaitPromise: true, returnByValue: true });
  const results = (r && r.result && r.result.value) || [];
  const passed = results.filter((x) => x.pass).length;
  const allPass = passed === results.length;

  console.log("通过 " + passed + "/" + results.length);
  results.forEach((x) => console.log((x.pass ? "[通过] " : "[失败] ") + x.name));
  process.exitCode = allPass && results.length > 0 ? 0 : 1;
} catch (e) {
  console.error("驱动失败: " + e.message);
  process.exitCode = 2;
} finally {
  try { if (ws) ws.close(); } catch (e) {}
  chrome.kill();
}
