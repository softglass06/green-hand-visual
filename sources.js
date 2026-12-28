/* sources.js —— P11 真·多源：数据库 / 开放数据 / AI 数据搜索。
 * 三路都在后端完成（SQLAlchemy / Open-Meteo 白名单 / 关键词匹配），前端只负责
 * 收集参数、展示结果、把 Dataset 放进数据池。file:// 离线打开时整块隐藏。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});
  if (typeof document === "undefined") return;

  var $ = function (id) { return document.getElementById(id); };
  var state = { connectionId: null, adapters: [] };

  function backend() { return Viz.backend || {}; }
  function toast(message, detail) {
    if (Viz.app && Viz.app.showError) Viz.app.showError(message, detail);
  }

  function note(id, text, warn) {
    var el = $(id);
    if (!el) return;
    el.textContent = text || "";
    el.className = "src-note" + (warn ? " warn" : "");
  }

  function tabBtn(src) { return document.querySelector('.src-tab[data-src="' + src + '"]'); }

  function switchTab(src) {
    Array.prototype.forEach.call(document.querySelectorAll(".src-tab"), function (t) {
      var on = t.getAttribute("data-src") === src;
      t.className = "src-tab" + (on ? " active" : "");
    });
    Array.prototype.forEach.call(document.querySelectorAll(".src-pane"), function (p) {
      p.style.display = p.getAttribute("data-src") === src ? "" : "none";
    });
  }

  function hideTab(src) {
    var t = tabBtn(src);
    if (t) t.style.display = "none";
  }

  function loadDataset(ds, message) {
    if (!ds) { toast("没有拿到数据", "请稍后重试"); return; }
    Viz.app.loadTableDataset(ds);
    Viz.ui.notice("已读入数据池", message || ds.name, "success");
  }

  // ---------- 数据库 ----------

  function bindDb(b) {
    if (!b.canDb) { hideTab("db"); return; }

    $("dbConnectBtn").addEventListener("click", function () {
      var url = ($("dbUrl").value || "").trim();
      if (!url) {
        note("dbNote", "请先填写连接串，例如 sqlite:///C:/data/demo.db", true);
        return;
      }
      var btn = $("dbConnectBtn");
      btn.disabled = true;
      note("dbNote", "正在连接数据库…");
      b.dbConnect(url).then(function (info) {
        state.connectionId = info.connectionId;
        var sel = $("dbTable");
        sel.innerHTML = "";
        (info.tables || []).forEach(function (t) {
          var o = document.createElement("option");
          o.value = t.name;
          o.textContent = t.name + (t.type === "view" ? "（视图）" : "");
          sel.appendChild(o);
        });
        var has = (info.tables || []).length > 0;
        $("dbTableRow").style.display = has ? "" : "none";
        note("dbNote", has
          ? "已连接 " + info.dialect + " · " + (info.database || "") + " · 共 " + info.tableCount + " 张表/视图，选表后读入数据池。"
          : "已连接，但这个库里没有表或视图。");
      }).catch(function (err) {
        note("dbNote", (err && err.message) || "连接失败", true);
      }).then(function () {
        btn.disabled = false;
      });
    });

    $("dbReadBtn").addEventListener("click", function () {
      if (!state.connectionId) {
        note("dbNote", "请先连接数据库", true);
        return;
      }
      var table = $("dbTable").value;
      if (!table) {
        note("dbNote", "请先选择一张表", true);
        return;
      }
      var btn = $("dbReadBtn");
      btn.disabled = true;
      note("dbNote", "正在读取 " + table + " …");
      b.dbQuery(state.connectionId, { table: table }).then(function (res) {
        loadDataset(res.dataset, "读入「" + table + "」共 " + res.rowCount + " 行");
        note("dbNote", "已读入「" + table + "」" + res.rowCount + " 行"
          + (res.truncated ? "，超出部分已截断（单次上限 5000 行）" : ""));
      }).catch(function (err) {
        note("dbNote", (err && err.message) || "读取失败", true);
      }).then(function () {
        btn.disabled = false;
      });
    });
  }

  // ---------- 开放数据 ----------

  function currentAdapter() {
    var id = $("apiAdapter").value;
    for (var i = 0; i < state.adapters.length; i++) {
      if (state.adapters[i].id === id) return state.adapters[i];
    }
    return null;
  }

  function renderParams(adapter, values) {
    var box = $("apiParams");
    box.innerHTML = "";
    if (!adapter) return;
    (adapter.params || []).forEach(function (p) {
      var input = document.createElement("input");
      input.type = "text";
      input.setAttribute("data-key", p.key);
      input.placeholder = (p.label || p.key) + (p.placeholder ? "：" + p.placeholder : "");
      var v = values ? values[p.key] : "";
      if (v !== undefined && v !== null && v !== "") input.value = v;
      box.appendChild(input);
    });
  }

  function collectParams() {
    var out = {};
    Array.prototype.forEach.call($("apiParams").querySelectorAll("input[data-key]"), function (el) {
      var v = (el.value || "").trim();
      if (v) out[el.getAttribute("data-key")] = v;
    });
    return out;
  }

  function runAdapter(adapterId, params) {
    var btn = $("apiBtn");
    btn.disabled = true;
    note("apiNote", "正在拉取数据…");
    backend().openapiRun(adapterId, params).then(function (res) {
      loadDataset(res.dataset, res.summary);
      note("apiNote", res.summary || "已读入数据池");
    }).catch(function (err) {
      note("apiNote", (err && err.message) || "拉取失败", true);
    }).then(function () {
      btn.disabled = false;
    });
  }

  function bindOpenapi(b) {
    if (!b.canOpenapi) { hideTab("openapi"); return; }
    var sel = $("apiAdapter");

    b.openapiAdapters().then(function (res) {
      state.adapters = res.adapters || [];
      state.adapters.forEach(function (a) {
        var o = document.createElement("option");
        o.value = a.id;
        o.textContent = a.name + "（" + a.provider + "）";
        sel.appendChild(o);
      });
      renderParams(state.adapters[0]);
      if (state.adapters[0]) note("apiNote", state.adapters[0].desc || "");
    }).catch(function (err) {
      note("apiNote", (err && err.message) || "开放数据列表读取失败", true);
      $("apiBtn").disabled = true;
    });

    sel.addEventListener("change", function () {
      var a = currentAdapter();
      renderParams(a);
      note("apiNote", a ? a.desc || "" : "");
    });

    $("apiBtn").addEventListener("click", function () {
      var a = currentAdapter();
      if (!a) {
        note("apiNote", "请先选择数据源", true);
        return;
      }
      runAdapter(a.id, collectParams());
    });
  }

  // ---------- AI 数据搜索 ----------

  function applyPlan(adapterId, params) {
    switchTab("openapi");
    $("apiAdapter").value = adapterId;
    var a = currentAdapter();
    renderParams(a, params || {});
    if (a) note("apiNote", "来自 AI 数据搜索：" + a.name + "。" + (a.desc || "") + " 确认参数后点「拉取数据」。");
  }

  function showCandidates(list) {
    var box = $("searchCandidates");
    box.innerHTML = "";
    (list || []).forEach(function (c) {
      var el = document.createElement("button");
      el.type = "button";
      el.className = "src-chip";
      el.textContent = c.name + (c.provider ? " · " + c.provider : "");
      el.title = c.desc || "";
      el.addEventListener("click", function () {
        applyPlan(c.id, {});
        note("searchNote", "已选择「" + c.name + "」，补全参数后点「拉取数据」。");
      });
      box.appendChild(el);
    });
  }

  function bindSearch(b) {
    if (!b.canSearch) { hideTab("search"); return; }

    function submit() {
      var q = ($("searchInput").value || "").trim();
      if (!q) {
        note("searchNote", "请输入想找的数据，例如「北京未来 7 天天气」", true);
        return;
      }
      var btn = $("searchBtn");
      btn.disabled = true;
      note("searchNote", "正在匹配数据源…");
      $("searchCandidates").innerHTML = "";
      b.searchSources(q).then(function (res) {
        note("searchNote", res.message || (res.matched ? "已匹配到数据源" : "没有匹配到数据源"));
        showCandidates(res.candidates || []);
        if (res.matched && res.adapter) applyPlan(res.adapter, res.params || {});
      }).catch(function (err) {
        note("searchNote", (err && err.message) || "搜索失败", true);
      }).then(function () {
        btn.disabled = false;
      });
    }

    $("searchBtn").addEventListener("click", submit);
    $("searchInput").addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        submit();
      }
    });
  }

  // ---------- 接线 ----------

  function firstTab() {
    var tabs = document.querySelectorAll(".src-tab");
    for (var i = 0; i < tabs.length; i++) {
      if (tabs[i].style.display !== "none") return tabs[i].getAttribute("data-src");
    }
    return "db";
  }

  function bind() {
    var bar = $("sourceBar");
    if (!bar) return;
    var b = backend();
    if (!b.online || !(b.canDb || b.canOpenapi || b.canSearch)) {
      bar.style.display = "none";
      return;
    }
    bar.style.display = "";

    bindDb(b);
    bindOpenapi(b);
    bindSearch(b);

    Array.prototype.forEach.call(document.querySelectorAll(".src-tab"), function (t) {
      t.addEventListener("click", function () { switchTab(t.getAttribute("data-src")); });
    });
    switchTab(firstTab());
  }

  Viz.sources = { switchTab: switchTab, applyPlan: applyPlan, currentAdapter: currentAdapter };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})(typeof self !== "undefined" ? self : globalThis);
