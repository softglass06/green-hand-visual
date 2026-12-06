/* pool.js —— 数据源池 Workspace（P7.1）。
 * 让多份异构数据（表格 / 文本）同台共存，解决"单文件覆盖、图文割裂"的问题。
 * 纯数据 + 纯函数（可在 Node 单测），UI 状态由 main.js 持有。
 *
 * Workspace      = { id, name, items: [ WorkspaceItem ], activeId }
 * WorkspaceItem  = { id, name, kind: 'table'|'text', source, addedAt,
 *                    raw?, chain?,   // table 型：原始 Dataset + 清洗操作链（cleaned 按需重算）
 *                    text? }        // text 型：正文
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  function uid(prefix) {
    return (prefix || "id") + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
  }

  function createWorkspace(name) {
    return { id: uid("ws"), name: name || "我的数据源", items: [], activeId: null };
  }

  function addItem(ws, item) {
    if (!ws) ws = createWorkspace();
    var it = Object.assign({
      id: uid("it"),
      name: "未命名数据",
      kind: "table",
      source: "upload",
      addedAt: Date.now(),
    }, item || {});
    ws.items.push(it);
    if (!ws.activeId) ws.activeId = it.id;
    return it;
  }

  function removeItem(ws, id) {
    var idx = -1;
    for (var i = 0; i < ws.items.length; i++) if (ws.items[i].id === id) { idx = i; break; }
    if (idx < 0) return ws;
    ws.items.splice(idx, 1);
    if (ws.activeId === id) ws.activeId = ws.items.length ? ws.items[0].id : null;
    return ws;
  }

  function getItem(ws, id) {
    for (var i = 0; i < ws.items.length; i++) if (ws.items[i].id === id) return ws.items[i];
    return null;
  }

  function getActive(ws) {
    return ws && ws.activeId ? getItem(ws, ws.activeId) : null;
  }

  function setActive(ws, id) {
    if (getItem(ws, id)) ws.activeId = id;
    return ws;
  }

  function count(ws) {
    var table = 0, text = 0;
    (ws.items || []).forEach(function (i) { if (i.kind === "table") table++; else text++; });
    return { total: (ws.items || []).length, table: table, text: text };
  }

  /** 判型：由文件名扩展名决定一个数据源是 table 还是 text（.txt/.md/.docx 归 text，其余归 table）。 */
  function kindOfFilename(name) {
    var m = /\.([^.]+)$/.exec(name || "");
    var ext = m ? m[1].toLowerCase() : "";
    if (ext === "txt" || ext === "md" || ext === "docx") return "text";
    return "table";
  }

  Viz.pool = {
    uid: uid,
    createWorkspace: createWorkspace,
    addItem: addItem,
    removeItem: removeItem,
    getItem: getItem,
    getActive: getActive,
    setActive: setActive,
    count: count,
    kindOfFilename: kindOfFilename,
  };
})(typeof self !== "undefined" ? self : globalThis);
