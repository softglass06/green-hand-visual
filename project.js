/* project.js —— 项目保存 / 打开（P13.1）。
 * 把整个工作区（数据源池 + 清洗链 + 手拼大屏 + 自动大屏 + 界面选择）序列化成一个本地
 * 项目文件（*.xbviz.json），下次打开接着干。纯函数，可在 Node 单测；文件读写由 main.js 负责。
 *
 * 项目文件结构：
 * { type:"xbviz-project", version:1, name, savedAt,
 *   workspace:{ name, activeId, items:[ { id,name,kind,source,addedAt, raw?,chain? | text? } ] },
 *   dashboard:{ mode:"manual"|"auto", items:[ChartSpec], auto:Dashboard|null },
 *   ui:{ theme, palette, xKey, yKey, zKey, chartType, agg, limit } }
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  var TYPE = "xbviz-project";
  var VERSION = 1;

  function clone(v) {
    return v == null ? v : JSON.parse(JSON.stringify(v));
  }

  function serialize(input) {
    input = input || {};
    var ws = input.workspace || {};
    var items = (ws.items || []).map(function (it) {
      var out = {
        id: it.id,
        name: it.name || "未命名数据",
        kind: it.kind === "text" ? "text" : "table",
        source: it.source || "upload",
        addedAt: it.addedAt || Date.now(),
      };
      if (out.kind === "text") {
        out.text = String(it.text || "");
      } else {
        out.raw = it.raw ? clone(it.raw) : null;
        out.chain = clone(it.chain || []);
      }
      return out;
    });
    return {
      type: TYPE,
      version: VERSION,
      app: input.app || "",
      name: input.name || ws.name || "未命名项目",
      savedAt: input.savedAt || Date.now(),
      workspace: {
        name: ws.name || "我的数据源",
        activeId: ws.activeId || null,
        items: items,
      },
      dashboard: {
        mode: input.dashMode || "manual",
        items: clone(input.dashboard || []).map(function (it) { return it && it.spec ? clone(it.spec) : clone(it); }),
        auto: input.autoDash ? clone(input.autoDash) : null,
      },
      ui: clone(input.ui || {}),
    };
  }

  function parse(text) {
    var obj;
    try {
      obj = JSON.parse(String(text || ""));
    } catch (e) {
      throw new Error("项目文件不是有效的 JSON");
    }
    if (!obj || obj.type !== TYPE) throw new Error("这不是数览项目文件（缺少 type 标记）");
    var ws = obj.workspace || {};
    if (!Array.isArray(ws.items)) throw new Error("项目文件缺少数据源列表");

    var items = [];
    ws.items.forEach(function (it, i) {
      if (!it || typeof it !== "object") return;
      var kind = it.kind === "text" ? "text" : "table";
      var item = {
        id: it.id || ("it_" + i + "_" + Date.now().toString(36)),
        name: it.name || "未命名数据",
        kind: kind,
        source: it.source || "upload",
        addedAt: it.addedAt || Date.now(),
      };
      if (kind === "text") {
        item.text = String(it.text || "");
      } else {
        if (!it.raw || !Array.isArray(it.raw.rows) || !Array.isArray(it.raw.columns)) return;
        item.raw = clone(it.raw);
        item.chain = Array.isArray(it.chain) ? clone(it.chain) : [];
      }
      items.push(item);
    });

    var hasActive = items.some(function (it) { return it.id === ws.activeId; });
    var dash = obj.dashboard || {};
    var dashItems = Array.isArray(dash.items) ? dash.items.filter(function (s) { return s && s.type; }) : [];

    return {
      type: TYPE,
      version: obj.version || VERSION,
      name: obj.name || "未命名项目",
      savedAt: obj.savedAt || null,
      workspace: {
        id: ws.id || ("ws_" + Date.now().toString(36)),
        name: ws.name || "我的数据源",
        items: items,
        activeId: hasActive ? ws.activeId : (items.length ? items[0].id : null),
      },
      dashboard: {
        mode: dash.mode === "auto" ? "auto" : "manual",
        items: dashItems,
        auto: dash.auto && Array.isArray(dash.auto.sections) ? clone(dash.auto) : null,
      },
      ui: obj.ui && typeof obj.ui === "object" ? obj.ui : {},
    };
  }

  function summary(project) {
    var items = (project && project.workspace && project.workspace.items) || [];
    var table = items.filter(function (i) { return i.kind === "table"; }).length;
    var text = items.length - table;
    return {
      name: (project && project.name) || "未命名项目",
      total: items.length,
      table: table,
      text: text,
    };
  }

  Viz.project = {
    TYPE: TYPE,
    VERSION: VERSION,
    serialize: serialize,
    parse: parse,
    summary: summary,
  };
})(typeof self !== "undefined" ? self : globalThis);
