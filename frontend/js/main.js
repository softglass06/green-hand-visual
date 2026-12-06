/* main.js —— 界面交互：导入、清洗操作链、推荐、出图、仪表盘、埋点。 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});
  if (typeof document === "undefined") return;

  var $ = function (id) { return document.getElementById(id); };

  var TYPE_NAMES = {
    categorical: ["分类", "cat"], numeric: ["数值", "num"], datetime: ["日期", "date"],
    percent: ["百分比", "pct"], currency: ["金额", "cur"], text: ["文本", ""], mixed: ["混合", "mix"],
  };
  var TPL_KEY = "viz-dashboards";

  var state = {
    raw: null,        // 原始 Dataset（上传后未清洗）
    cleaned: null,    // 清洗后的 Dataset（供预览/出图）
    chain: [],        // 清洗操作链
    previewLog: [],   // 预览 diff（每步会做什么）
    spec: null,       // 当前图表 spec
    chart: null,      // 当前图表实例
    dashboard: [],    // 大屏：[{ spec }]
    page: 1,
    pageSize: 50,
    lastFile: null,
    workspace: Viz.pool.createWorkspace(),   // 数据源池（P7.1）
    relation: null,                           // 关联分析暂存（P7.2）
    autoDash: null,                           // 自动生成的大屏（P7.4）
    dashMode: "manual",                       // 'manual' | 'auto'
    presenting: false,                        // 演示模式（P7.5）
    presentIdx: 0,
    presentTimer: null,
  };

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function showError(message, detail) {
    var t = $("toast");
    var html = "<div>" + esc(message) + "</div>";
    if (detail) html += "<details><summary>详情</summary>" + esc(detail) + "</details>";
    t.innerHTML = html;
    t.style.display = "block";
    clearTimeout(showError._t);
    showError._t = setTimeout(function () { t.style.display = "none"; }, 6000);
  }
  function clearError() { $("toast").style.display = "none"; }
  function baseName(name) { return (name || "数据").replace(/\.[^.]+$/, ""); }

  function logEvent(action, choice) {
    if (!state.cleaned) return;
    Viz.personal.logEvent({ features: Viz.ml.extractFeatures(state.cleaned), action: action, choice: choice })
      .then(function () { if (action === "chartChoice") refreshModel(); });
  }

  function findOp(id) {
    for (var i = 0; i < state.chain.length; i++) if (state.chain[i].id === id) return state.chain[i];
    return null;
  }

  // ---------- 载入（多文件 → 数据源池，P7.1） ----------
  var TABLE_EXT = { xlsx: 1, xls: 1, csv: 1, tsv: 1, json: 1 };
  var TEXT_EXT = { txt: 1, md: 1, docx: 1 };

  function activateTable(item) {
    state.raw = item.raw;
    state.chain = item.chain;
    Viz.analyze.inferTypes(state.raw);
    if (!state.raw.rows.length) {
      $("fileName").textContent = item.name || "空数据";
      $("importHint").textContent = "这个文件没有数据行，请换一个文件";
      showError("没有可分析的数据", "文件里没有数据行，请确认内容后重试");
      return;
    }
    $("fileName").textContent = item.name;
    if (item.file && item.raw.meta && item.raw.meta.encoding === "utf-8") $("encoding").value = "utf-8";
    else if (item.file && item.raw.meta && item.raw.meta.encoding === "gb18030") $("encoding").value = "gb18030";
    else $("encoding").value = "";
    $("reparse").disabled = !item.file;
    applyCleanChain();
  }

  function activateItem(item) {
    Viz.pool.setActive(state.workspace, item.id);
    if (item.kind === "text") {
      Viz.app.loadText(item.text || "", item.name);
      switchMode("text");
    } else {
      activateTable(item);
      switchMode("table");
    }
    renderPool();
  }

  function loadTableDataset(ds) {
    Viz.analyze.inferTypes(ds); // 先推断列类型，buildDefaultChain 才能识别数值列（否则 fillMissing 无法自动加入）
    var item = Viz.pool.addItem(state.workspace, {
      kind: "table", name: ds.name, source: ds.source || "upload", raw: ds,
    });
    item.chain = Viz.clean.buildDefaultChain(ds);
    activateItem(item);
    return item;
  }

  function addTextItem(text, name, source) {
    var item = Viz.pool.addItem(state.workspace, {
      kind: "text", name: name || "文本", source: source || "paste", text: text || "",
    });
    activateItem(item);
    return item;
  }

  function readTextFile(file) {
    var ext = Viz.import.extOf(file.name);
    return file.arrayBuffer().then(function (buf) {
      if (ext === "docx") {
        if (typeof mammoth === "undefined") throw new Error("docx 解析组件未加载");
        return mammoth.extractRawText({ arrayBuffer: buf }).then(function (r) { return r.value; });
      }
      var txt = new TextDecoder("utf-8").decode(buf);
      if (txt.indexOf("�") >= 0) txt = new TextDecoder("gb18030").decode(buf);
      return txt;
    });
  }

  function loadOneFile(file) {
    var ext = Viz.import.extOf(file.name);
    if (TABLE_EXT[ext]) {
      return Viz.import.parseFile(file).then(function (ds) {
        state.lastFile = file;
        var item = loadTableDataset(ds);
        item.file = file;
      });
    }
    if (TEXT_EXT[ext]) {
      return readTextFile(file).then(function (text) { addTextItem(text, file.name, "upload"); });
    }
    return Promise.reject(new Error("不支持的格式 ." + ext + "（支持 xlsx/xls/csv/tsv/json/txt/md/docx）"));
  }

  function loadFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    clearError();
    $("importHint").textContent = "正在解析 " + files.length + " 个文件…";
    var okN = 0, errN = 0;
    var p = Promise.resolve();
    files.forEach(function (file) {
      p = p.then(function () {
        return loadOneFile(file).then(function () { okN++; }).catch(function (err) {
          errN++;
          showError("「" + file.name + "」解析失败：" + ((err && err.message) || err), "");
        });
      });
    });
    p.then(function () {
      renderPool();
      if (okN === 0 && errN > 0) return;
      var msg;
      if (files.length === 1 && errN === 0) {
        var it = Viz.pool.getActive(state.workspace);
        if (it && it.kind === "table" && it.raw) msg = "原始 " + it.raw.rows.length + " 行 × " + it.raw.columns.length + " 列 · 清洗后 " + (state.cleaned ? state.cleaned.rows.length : 0) + " 行";
        else if (it && it.kind === "text") msg = "已载入文本，共 " + (it.text || "").length + " 字";
      }
      if (!msg) {
        var c = Viz.pool.count(state.workspace);
        msg = "数据源池共 " + c.total + " 个（表格 " + c.table + "、文本 " + c.text + "）";
      }
      $("importHint").textContent = msg;
    });
  }

  function reparse() {
    var item = Viz.pool.getActive(state.workspace);
    if (!item || item.kind !== "table" || !item.file) return;
    var enc = $("encoding").value || undefined;
    var opts = { forceSync: true };
    if (enc) opts.encoding = enc;
    $("fileName").textContent = "正在重新解析 " + item.file.name + " …";
    Viz.import.parseFile(item.file, opts).then(function (ds) {
      item.raw = ds;
      item.chain = Viz.clean.buildDefaultChain(ds);
      activateTable(item);
      $("importHint").textContent = "原始 " + ds.rows.length + " 行 · 清洗后 " + state.cleaned.rows.length + " 行（编码 " + (ds.meta.encoding || "—") + "）";
    }).catch(function (err) { showError("重新解析失败", err.message); });
  }

  // ---------- 数据源池面板（P7.1） ----------
  function resetAnalysis() {
    state.raw = null; state.cleaned = null; state.chain = [];
    state.spec = null; state.chart = null;
    $("fileName").textContent = "尚未选择文件";
    $("importHint").textContent = "";
    $("previewWrap").style.display = "none";
    $("previewEmpty").style.display = "";
    $("recBar").style.display = "none";
    $("chartTitle").textContent = "图表";
    $("chartHint").style.display = "flex";
    $("chartHint").textContent = "上传文件并选择列后，这里会生成图表";
    $("insightBox").style.display = "none";
    ["exportPng", "exportCsv", "exportJson", "addDash"].forEach(function (id) { $(id).disabled = true; });
  }

  function renderPool() {
    var box = $("poolList");
    var clearBtn = $("poolClear");
    var items = state.workspace.items;
    if (!box) return;
    if (!items.length) {
      box.innerHTML = '<div class="pool-empty">还没有数据源。拖入多个文件（Excel / CSV / 文本），会在这里列出。</div>';
      if (clearBtn) clearBtn.disabled = true;
      renderRelation();
      return;
    }
    if (clearBtn) clearBtn.disabled = false;
    box.innerHTML = items.map(function (it) {
      var active = it.id === state.workspace.activeId ? " active" : "";
      var icon = it.kind === "table" ? "📊" : "📝";
      var kindLabel = it.kind === "table" ? "表格" : "文本";
      var meta = "";
      if (it.kind === "table" && it.raw) meta = it.raw.rows.length + " 行 × " + it.raw.columns.length + " 列";
      else if (it.kind === "text") meta = (it.text || "").length + " 字";
      return '<div class="pool-item' + active + '" data-id="' + esc(it.id) + '">'
        + '<span class="picon">' + icon + '</span>'
        + '<span class="pname" title="' + esc(it.name) + '">' + esc(it.name) + '</span>'
        + '<span class="pkind">' + kindLabel + '</span>'
        + '<span class="pmeta">' + esc(meta) + '</span>'
        + '<button class="pdel" data-del="' + esc(it.id) + '" title="移除">&times;</button>'
        + '</div>';
    }).join("");

    box.querySelectorAll(".pool-item").forEach(function (el) {
      el.addEventListener("click", function (e) {
        if (e.target.closest(".pdel")) return;
        var item = Viz.pool.getItem(state.workspace, el.getAttribute("data-id"));
        if (item) activateItem(item);
      });
    });
    box.querySelectorAll(".pdel").forEach(function (btn) {
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        removeItemFromPool(btn.getAttribute("data-del"));
      });
    });

    renderRelation();
  }

  function removeItemFromPool(id) {
    var wasActive = state.workspace.activeId === id;
    Viz.pool.removeItem(state.workspace, id);
    if (!state.workspace.items.length) {
      resetAnalysis();
      renderPool();
      return;
    }
    if (wasActive) activateItem(Viz.pool.getActive(state.workspace));
    else renderPool();
  }

  // ---------- 关联分析（P7.2） ----------
  function cleanedOf(item) {
    return Viz.clean.applyChain(item.raw, item.chain).dataset;
  }

  function clearRelationResult() {
    $("relResult").textContent = "";
    $("relAction").style.display = "none";
    $("relKeyWrap").style.display = "none";
    state.relation = null;
  }

  function renderRelation() {
    var card = $("relationCard");
    if (!card) return;
    var tables = state.workspace.items.filter(function (it) { return it.kind === "table"; });
    if (tables.length < 2) { card.style.display = "none"; return; }
    card.style.display = "";
    ["relA", "relB"].forEach(function (id) {
      var sel = $(id), prev = sel.value;
      sel.innerHTML = "";
      tables.forEach(function (it) {
        var o = document.createElement("option");
        o.value = it.id;
        o.textContent = it.name + "（" + it.raw.rows.length + "行×" + it.raw.columns.length + "列）";
        sel.appendChild(o);
      });
      if (prev && hasOption(sel, prev)) sel.value = prev;
    });
    if ($("relA").value === $("relB").value) {
      for (var i = 0; i < tables.length; i++) {
        if (tables[i].id !== $("relA").value) { $("relB").value = tables[i].id; break; }
      }
    }
  }

  function relAnalyze() {
    var aId = $("relA").value, bId = $("relB").value;
    clearRelationResult();
    var a = Viz.pool.getItem(state.workspace, aId);
    var b = Viz.pool.getItem(state.workspace, bId);
    if (!a || !b || a.id === b.id) { $("relResult").textContent = "请选择两个不同的表格数据源"; return; }
    var dsA = cleanedOf(a), dsB = cleanedOf(b);
    Viz.analyze.inferTypes(dsA); Viz.analyze.inferTypes(dsB);
    var sug = Viz.relate.suggestRelation(dsA, dsB);
    state.relation = { aId: aId, bId: bId, sug: sug };
    if (!sug.candidates.length) {
      $("relResult").textContent = "这两个表没有找到明显的共同字段或一致结构，暂不自动合并，请换一组试试。";
      return;
    }
    var top = sug.candidates[0];
    if (top.type === "concat") {
      $("relKeyWrap").style.display = "none";
      $("relResult").textContent = "建议：纵向拼接。" + top.reason;
    } else {
      var ksel = $("relKey");
      ksel.innerHTML = top.keyPairs.map(function (kp, i) {
        return '<option value="' + i + '">' + esc(kp.leftName) + " ← " + esc(kp.rightName) + "</option>";
      }).join("");
      $("relKeyWrap").style.display = "";
      $("relResult").textContent = "建议：横向关联。" + top.reason;
    }
    $("relAction").style.display = "";
  }

  function relDo() {
    if (!state.relation) return;
    var a = Viz.pool.getItem(state.workspace, state.relation.aId);
    var b = Viz.pool.getItem(state.workspace, state.relation.bId);
    if (!a || !b) { clearRelationResult(); renderRelation(); return; }
    var dsA = cleanedOf(a), dsB = cleanedOf(b);
    Viz.analyze.inferTypes(dsA); Viz.analyze.inferTypes(dsB);
    var top = state.relation.sug.candidates[0];
    var merged;
    try {
      if (top.type === "concat") {
        merged = Viz.relate.concat(dsA, dsB);
      } else {
        var kp = top.keyPairs[+($("relKey").value || 0)] || top.keyPairs[0];
        merged = Viz.relate.innerJoin(dsA, dsB, kp.leftKey, kp.rightKey);
      }
    } catch (e) {
      $("relResult").textContent = "合并失败：" + e.message;
      return;
    }
    if (!merged.rows.length) {
      $("relResult").textContent = "合并结果为空（没有匹配到的共同值），请换一组字段或数据。";
      return;
    }
    loadTableDataset(merged);
    $("relAction").style.display = "none";
    state.relation = null;
    $("relResult").textContent = "已生成「" + merged.name + "」并加入数据源池（共 " + merged.rows.length + " 行），已自动出图。";
  }

  // ---------- 清洗 ----------
  function previewChain() {
    var forced = state.chain.map(function (op) { return Object.assign({}, op, { enabled: true }); });
    return Viz.clean.applyChain(state.raw, forced).log;
  }

  function applyCleanChain() {
    state.cleaned = Viz.clean.applyChain(state.raw, state.chain).dataset;
    Viz.analyze.inferTypes(state.cleaned);
    state.previewLog = previewChain();
    state.page = 1;
    renderCleanList();
    renderPreview();
    populateSelects();
    autoRender();
  }

  function renderCleanList() {
    var box = $("cleanList");
    var logMap = {};
    (state.previewLog || []).forEach(function (l) { logMap[l.id] = l.diff; });
    var stratNames = { zero: "填 0", mean: "填均值", drop: "删行" };

    box.innerHTML = state.chain.map(function (op) {
      var meta = Viz.clean.OP_META[op.type] || { name: op.type, desc: "", safe: true };
      var diff = logMap[op.id];
      var sum = diff ? Viz.clean.describeDiff(op.type, diff) : "";
      var tag = meta.safe ? '<span class="ctag safe">自动</span>' : '<span class="ctag agg">需确认</span>';
      var extra = "";
      if (op.type === "fillMissing") {
        var tgt = op.params && op.params.targetColumn;
        var strat = (op.params && op.params.strategy) || "zero";
        extra = '<select class="f-target">' + state.cleaned.columns.map(function (c) {
          return '<option value="' + c.key + '"' + (c.key === tgt ? " selected" : "") + ">" + esc(c.name) + "</option>";
        }).join("") + "</select>";
        extra += '<select class="f-strat">' + Object.keys(stratNames).map(function (s) {
          return '<option value="' + s + '"' + (s === strat ? " selected" : "") + ">" + stratNames[s] + "</option>";
        }).join("") + "</select>";
      }
      return '<div class="clean-item' + (op.enabled ? "" : " off") + (meta.safe ? "" : " agg") + '" data-id="' + op.id + '">'
        + '<input type="checkbox" class="cchk"' + (op.enabled ? " checked" : "") + ">"
        + '<span class="cname">' + meta.name + "</span>"
        + extra
        + '<span class="cdesc">' + meta.desc + "</span>"
        + '<span class="csum' + (sum ? "" : " gray") + '">' + (sum || "（无变化）") + "</span>"
        + tag + "</div>";
    }).join("");

    box.querySelectorAll(".cchk").forEach(function (cb) {
      cb.addEventListener("change", function () {
        var op = findOp(cb.closest(".clean-item").getAttribute("data-id"));
        if (!op) return;
        op.enabled = cb.checked;
        applyCleanChain();
        logEvent("cleanStep", op.type + (op.enabled ? ":on" : ":off"));
      });
    });
    box.querySelectorAll(".f-target").forEach(function (sel) {
      sel.addEventListener("change", function () {
        var op = findOp(sel.closest(".clean-item").getAttribute("data-id"));
        if (!op) return;
        op.targetColumn = sel.value;
        op.params.targetColumn = sel.value;
        applyCleanChain();
      });
    });
    box.querySelectorAll(".f-strat").forEach(function (sel) {
      sel.addEventListener("change", function () {
        var op = findOp(sel.closest(".clean-item").getAttribute("data-id"));
        if (!op) return;
        op.params.strategy = sel.value;
        applyCleanChain();
      });
    });
  }

  // ---------- 预览 ----------
  function renderPreview() {
    var ds = state.cleaned;
    if (!ds) return;
    var totalPages = Math.max(1, Math.ceil(ds.rows.length / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;
    var start = (state.page - 1) * state.pageSize;
    var end = Math.min(ds.rows.length, start + state.pageSize);

    var head = "<tr>" + ds.columns.map(function (c) {
      var t = TYPE_NAMES[c.type] || ["文本", ""];
      return "<th>" + esc(c.name) + '<span class="tbadge ' + t[1] + '">' + t[0] + "</span></th>";
    }).join("") + "</tr>";
    var body = "";
    for (var i = start; i < end; i++) {
      var row = ds.rows[i];
      body += "<tr>" + ds.columns.map(function (c) {
        var v = row[c.key];
        var s = v == null ? "" : String(v);
        return '<td title="' + esc(s) + '">' + esc(s) + "</td>";
      }).join("") + "</tr>";
    }
    $("previewTable").innerHTML = head + body;
    $("pageInfo").textContent = "第 " + state.page + " / " + totalPages + " 页 · 共 " + ds.rows.length + " 行";
    $("prevPage").disabled = state.page <= 1;
    $("nextPage").disabled = state.page >= totalPages;
    $("previewEmpty").style.display = "none";
    $("previewWrap").style.display = "block";
  }

  // ---------- 下拉 ----------
  function makeOpt(value, text) {
    var o = document.createElement("option");
    o.value = value; o.textContent = text;
    return o;
  }
  function hasOption(sel, value) {
    for (var i = 0; i < sel.options.length; i++) if (sel.options[i].value === value) return true;
    return false;
  }

  function populateSelects() {
    var ds = state.cleaned;
    if (!ds) return;
    ["xCol", "yCol", "zCol"].forEach(function (id) {
      var sel = $(id), prev = sel.value;
      sel.innerHTML = "";
      ds.columns.forEach(function (c) {
        var t = TYPE_NAMES[c.type] || ["文本", ""];
        sel.appendChild(makeOpt(c.key, c.name + "（" + t[0] + "）"));
      });
      if (prev && hasOption(sel, prev)) sel.value = prev;
    });
  }

  function defaultZ() {
    var ds = state.cleaned, x = $("xCol").value;
    for (var i = 0; i < ds.columns.length; i++) {
      var c = ds.columns[i];
      if (c.key !== x && (c.type === "categorical" || c.type === "text")) return c.key;
    }
    for (var j = 0; j < ds.columns.length; j++) if (ds.columns[j].key !== x) return ds.columns[j].key;
    return x;
  }

  // ---------- 推荐 ----------
  function getRecommendation(ds, xKey, yKey) {
    var rec = Viz.analyze.recommendCharts(ds, xKey, yKey);
    var features = Viz.ml.extractFeatures(ds);
    return { candidates: Viz.ml.rerank(rec.candidates, features), features: features };
  }

  function refreshModel() {
    Viz.personal.listEvents().then(function (events) {
      Viz.ml.setModel(Viz.ml.train(events));
      var el = $("prefInfo");
      if (!el) return;
      var chartN = (events || []).filter(function (e) { return e.action === "chartChoice"; }).length;
      var model = Viz.ml.getModel();
      el.textContent = model
        ? "已学习 " + model.sampleCount + " 次图表选择，个性化推荐已启用"
        : "已记录 " + chartN + " 次图表选择（数据少，暂用规则推荐）";
    });
  }

  function renderRec() {
    var ds = state.cleaned;
    var xKey = $("xCol").value, yKey = $("yCol").value;
    if (!ds || !xKey || !yKey) { $("recBar").style.display = "none"; return; }
    var rec = getRecommendation(ds, xKey, yKey);
    var labels = ["推荐", "也可以试试", "其他"];
    var html = rec.candidates.map(function (c, i) {
      var name = Viz.charts.TYPE_NAMES[c.type] || c.type;
      return '<span class="rec-chip lv' + (i + 1) + '" data-type="' + c.type + '" title="' + esc(c.reason) + '">' + name + "<small>" + labels[i] + "</small></span>";
    }).join("");
    $("recChips").innerHTML = html;
    $("recBar").style.display = "flex";
    $("recChips").querySelectorAll(".rec-chip").forEach(function (ch) {
      ch.addEventListener("click", function () {
        $("chartType").value = ch.getAttribute("data-type");
        updateCtlVisibility();
        renderChart();
        logEvent("chartChoice", ch.getAttribute("data-type"));
      });
    });
  }

  function updateCtlVisibility() {
    var t = $("chartType").value;
    $("zWrap").style.display = t === "heatmap" ? "" : "none";
    var needAgg = t === "bar" || t === "pie" || t === "line" || t === "area" || t === "gauge";
    $("aggWrap").style.display = needAgg ? "" : "none";
    var needLimit = t === "bar" || t === "pie" || t === "line" || t === "area";
    $("limitWrap").style.display = needLimit ? "" : "none";
  }

  function autoRender() {
    var ds = state.cleaned;
    if (!ds) return;
    var pick = Viz.analyze.autoPick(ds);
    if (pick.xKey) $("xCol").value = pick.xKey;
    if (pick.yKey) $("yCol").value = pick.yKey;
    if ($("zCol").value === $("xCol").value || !$("zCol").value) $("zCol").value = defaultZ();
    var rec = getRecommendation(ds, pick.xKey, pick.yKey);
    if (rec.candidates.length) $("chartType").value = rec.candidates[0].type;
    updateCtlVisibility();
    renderRec();
    renderChart();
  }

  // ---------- 出图 ----------
  function renderChart() {
    var ds = state.cleaned;
    var xKey = $("xCol").value, yKey = $("yCol").value, zKey = $("zCol").value;
    var hint = $("chartHint");
    if (!ds || !xKey || !yKey) return;
    try {
      var limit = parseInt($("topN").value, 10) || 0;
      var spec = Viz.charts.buildSpec(ds, {
        xKey: xKey, yKey: yKey, zKey: zKey,
        agg: $("agg").value, chartType: $("chartType").value, limit: limit,
      });
      state.spec = spec;
      state.chart = Viz.charts.render($("chart"), spec);
      $("chartTitle").textContent = spec.title;
      hint.style.display = "none";
      // P7.3 图文解读
      $("insightBox").style.display = "";
      $("insightText").textContent = Viz.insight.describeTable(ds, { xKey: xKey, yKey: yKey, agg: $("agg").value });
      ["exportPng", "exportCsv", "exportJson", "addDash"].forEach(function (id) { $(id).disabled = false; });
    } catch (err) {
      hint.style.display = "flex";
      hint.textContent = "无法生成图表：" + err.message;
      $("insightBox").style.display = "none";
    }
  }

  // ---------- 仪表盘 ----------
  function genDash() {
    if (state.presenting) stopPresent();
    state.autoDash = Viz.dashboard.generate(state.workspace);
    state.dashMode = "auto";
    Viz.dashboard.render($("dashGrid"), state.autoDash);
    $("clearDash").disabled = false;
    $("saveTpl").disabled = true;
    $("exportDashHtml").disabled = !(state.autoDash && state.autoDash.sections.length);
  }

  function startPresent() {
    if (!state.autoDash || !state.autoDash.sections.length) genDash();
    if (!state.autoDash || !state.autoDash.sections.length) return;
    state.presenting = true;
    state.presentIdx = 0;
    $("presentBtn").textContent = "⏹ 退出演示";
    $("presentBtn").classList.add("on");
    highlightPresent();
    state.presentTimer = setInterval(advancePresent, 3000);
  }
  function advancePresent() {
    var items = $("dashGrid").querySelectorAll(".dsec");
    if (!items.length) return;
    state.presentIdx = (state.presentIdx + 1) % items.length;
    highlightPresent();
    items[state.presentIdx].scrollIntoView({ behavior: "smooth", block: "center" });
  }
  function highlightPresent() {
    var items = $("dashGrid").querySelectorAll(".dsec");
    items.forEach(function (el, i) { el.classList.toggle("present-on", i === state.presentIdx); });
  }
  function stopPresent() {
    state.presenting = false;
    if (state.presentTimer) { clearInterval(state.presentTimer); state.presentTimer = null; }
    var items = $("dashGrid").querySelectorAll(".dsec");
    items.forEach(function (el) { el.classList.remove("present-on"); });
    $("presentBtn").textContent = "▶ 演示模式";
    $("presentBtn").classList.remove("on");
  }

  function exportDashHtml() {
    if (!state.autoDash || !state.autoDash.sections.length) { showError("还没有大屏，请先一键生成"); return; }
    fetch("vendor/echarts.min.js").then(function (r) { return r.text(); }).catch(function () { return null; }).then(function (src) {
      var opts = {};
      if (src && src.indexOf("echarts") >= 0) opts.inlineEcharts = src;
      try { Viz.export.exportDashboardHtmlFile(state.autoDash, "数据大屏报告", opts); }
      catch (e) { showError("导出失败", e.message); }
    });
  }

  function renderDashboard() {
    var grid = $("dashGrid");
    grid.innerHTML = "";
    if (!state.dashboard.length) {
      grid.innerHTML = '<div class="dash-empty">还没有图表，点上面「＋ 加入大屏」把当前图加进来</div>';
      $("clearDash").disabled = true;
      $("saveTpl").disabled = true;
      return;
    }
    state.dashboard.forEach(function (item, idx) {
      var wrap = document.createElement("div");
      wrap.className = "dash-item";
      wrap.innerHTML = '<div class="dhead"><span></span><button class="dclose">×</button></div><div class="dchart"></div>';
      wrap.querySelector("span").textContent = item.spec.title;
      wrap.querySelector(".dclose").addEventListener("click", function () {
        state.dashboard.splice(idx, 1);
        renderDashboard();
      });
      grid.appendChild(wrap);
      item.chart = Viz.charts.render(wrap.querySelector(".dchart"), item.spec);
    });
    $("clearDash").disabled = false;
    $("saveTpl").disabled = false;
  }

  function loadTemplates() {
    try { return JSON.parse(localStorage.getItem(TPL_KEY) || "{}"); } catch (e) { return {}; }
  }
  function refreshTplList(sel) {
    var all = loadTemplates();
    var names = Object.keys(all);
    $("tplList").innerHTML = '<option value="">加载模板…</option>' + names.map(function (n) {
      return '<option value="' + esc(n) + '">' + esc(n) + "</option>";
    }).join("");
    $("loadTpl").disabled = names.length === 0;
    $("delTpl").disabled = names.length === 0;
    if (sel && hasOption($("tplList"), sel)) $("tplList").value = sel;
  }
  function saveTpl() {
    var name = prompt("给这个模板起个名字：", "我的大屏");
    if (!name) return;
    var all = loadTemplates();
    all[name] = state.dashboard.map(function (i) { return i.spec; });
    localStorage.setItem(TPL_KEY, JSON.stringify(all));
    refreshTplList(name);
    logEvent("template", name);
  }
  function loadTpl() {
    var name = $("tplList").value;
    if (!name) return;
    var all = loadTemplates();
    state.dashboard = (all[name] || []).map(function (spec) { return { spec: spec }; });
    renderDashboard();
    logEvent("template", name);
  }
  function delTpl() {
    var name = $("tplList").value;
    if (!name) return;
    var all = loadTemplates();
    delete all[name];
    localStorage.setItem(TPL_KEY, JSON.stringify(all));
    refreshTplList();
  }

  // ---------- 导出 ----------
  function exportPng() { if (state.chart) { try { Viz.export.exportChartPng(state.chart, baseName(state.cleaned.name) + "_图表"); } catch (e) { showError("导出图片失败", e.message); } } }
  function exportCsv() { if (state.cleaned) { try { Viz.export.exportCsv(state.cleaned, baseName(state.cleaned.name)); } catch (e) { showError("导出 CSV 失败", e.message); } } }
  function exportJson() { if (state.cleaned) { try { Viz.export.exportJson(state.cleaned, baseName(state.cleaned.name)); } catch (e) { showError("导出 JSON 失败", e.message); } } }

  // ---------- 绑定 ----------
  function bind() {
    var drop = $("drop");
    drop.addEventListener("click", function () { $("file").click(); });
    drop.addEventListener("dragover", function (e) { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", function () { drop.classList.remove("over"); });
    drop.addEventListener("drop", function (e) { e.preventDefault(); drop.classList.remove("over"); loadFiles(e.dataTransfer && e.dataTransfer.files); });
    $("file").addEventListener("change", function (e) { loadFiles(e.target.files); e.target.value = ""; });
    $("reparse").addEventListener("click", reparse);
    $("encoding").addEventListener("change", reparse);

    $("poolClear").addEventListener("click", function () {
      state.workspace = Viz.pool.createWorkspace();
      resetAnalysis();
      renderPool();
    });

    $("relAnalyze").addEventListener("click", relAnalyze);
    $("relDo").addEventListener("click", relDo);
    $("relA").addEventListener("change", clearRelationResult);
    $("relB").addEventListener("change", clearRelationResult);

    $("resetChain").addEventListener("click", function () {
      state.chain = Viz.clean.buildDefaultChain(state.raw);
      applyCleanChain();
    });

    $("xCol").addEventListener("change", function () { renderRec(); renderChart(); logEvent("columnPick", this.value); });
    $("yCol").addEventListener("change", function () { renderRec(); renderChart(); logEvent("columnPick", this.value); });
    $("zCol").addEventListener("change", function () { renderChart(); });
    $("agg").addEventListener("change", renderChart);
    $("topN").addEventListener("change", renderChart);
    $("chartType").addEventListener("change", function () { updateCtlVisibility(); renderChart(); logEvent("chartChoice", this.value); });

    $("theme").addEventListener("change", function () {
      document.body.setAttribute("data-theme", this.value);
      Viz.charts.setTheme(this.value);
      renderChart();
      if (state.dashMode === "auto" && state.autoDash) Viz.dashboard.render($("dashGrid"), state.autoDash);
      else renderDashboard();
    });
    $("palette").addEventListener("change", function () {
      Viz.charts.setPalette(parseInt(this.value, 10));
      renderChart();
      if (state.dashMode === "auto" && state.autoDash) Viz.dashboard.render($("dashGrid"), state.autoDash);
      else renderDashboard();
      logEvent("palette", this.value);
    });

    $("exportPng").addEventListener("click", exportPng);
    $("exportCsv").addEventListener("click", exportCsv);
    $("exportJson").addEventListener("click", exportJson);

    $("addDash").addEventListener("click", function () {
      if (!state.spec) return;
      state.dashMode = "manual";
      state.autoDash = null;
      state.dashboard.push({ spec: state.spec });
      renderDashboard();
    });
    $("clearDash").addEventListener("click", function () {
      if (state.presenting) stopPresent();
      state.dashboard = [];
      state.autoDash = null;
      state.dashMode = "manual";
      $("exportDashHtml").disabled = true;
      renderDashboard();
    });
    $("genDash").addEventListener("click", genDash);
    $("presentBtn").addEventListener("click", function () { if (state.presenting) stopPresent(); else startPresent(); });
    $("exportDashHtml").addEventListener("click", exportDashHtml);
    $("saveTpl").addEventListener("click", saveTpl);
    $("loadTpl").addEventListener("click", loadTpl);
    $("delTpl").addEventListener("click", delTpl);
    $("tplList").addEventListener("change", function () {
      $("loadTpl").disabled = !this.value;
      $("delTpl").disabled = !this.value;
    });

    $("prevPage").addEventListener("click", function () { state.page--; renderPreview(); });
    $("nextPage").addEventListener("click", function () { state.page++; renderPreview(); });

    refreshTplList();

    // 个性化偏好面板
    refreshModel();
    $("prefReset").addEventListener("click", function () {
      Viz.personal.clearEvents().then(function () { refreshModel(); });
    });
    $("prefExport").addEventListener("click", function () {
      Viz.personal.listEvents().then(function (events) {
        var data = { type: "viz-model", version: 1, events: events, model: Viz.ml.getModel() };
        var blob = new Blob([JSON.stringify(data)], { type: "application/json" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "小白可视化模型.json";
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { a.remove(); URL.revokeObjectURL(a.href); }, 100);
      });
    });
    $("prefImport").addEventListener("click", function () { $("prefFile").click(); });
    $("prefFile").addEventListener("change", function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      f.text().then(function (t) {
        var d = JSON.parse(t);
        var events = (d && d.events) || [];
        Promise.all(events.map(function (ev) {
          return Viz.personal.logEvent({ features: ev.features, action: ev.action, choice: ev.choice });
        })).then(function () { refreshModel(); });
      }).catch(function (err) { showError("导入失败", err.message); });
      e.target.value = "";
    });

    // 模式切换（表格 / 文本）
    $("modeTable").addEventListener("click", function () { switchMode("table"); });
    $("modeText").addEventListener("click", function () { switchMode("text"); });
  }

  function switchMode(m) {
    $("modeTable").classList.toggle("active", m === "table");
    $("modeText").classList.toggle("active", m === "text");
    $("tableMode").style.display = m === "table" ? "" : "none";
    $("textMode").style.display = m === "text" ? "" : "none";
    if (m === "table" && state.chart) setTimeout(function () { state.chart.resize(); }, 60);
  }

  // 供 backend.js 等跨模块调用
  Viz.app = Viz.app || {};
  Viz.app.loadTableDataset = loadTableDataset;
  Viz.app.loadFiles = loadFiles;
  Viz.app.addTextItem = addTextItem;
  Viz.app.renderPool = renderPool;
  Viz.app.genDash = genDash;
  Viz.app.switchMode = switchMode;

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})(typeof self !== "undefined" ? self : globalThis);
