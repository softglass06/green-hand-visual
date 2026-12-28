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
    cleanSeq: 0,                              // 清洗请求序号（防异步回包乱序）
    chartSeq: 0,                              // 图表聚合请求序号（防异步回包乱序）
    recSeq: 0,                                // 推荐重排请求序号（防异步回包乱序）
    anomaly: null,                            // P13 离群点检测结果
    forecast: null,                           // P13 趋势预测结果
    report: null,                             // P13 智能洞察报告
    stageDash: null,                          // P14 全屏大屏数据
    stagePlaying: false,
    stageTimer: null,
    stageIdx: 0,
    stageDragFrom: null,
    stagePrevTheme: null,
  };

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function showError(message, detail) {
    Viz.ui.notice(message, detail, "error");
  }
  function clearError() { $("toast").querySelectorAll(".notice.error").forEach(function (el) { el.remove(); }); }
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
    if (state.raw !== item.raw) clearTable();
    state.raw = item.raw;
    state.chain = item.chain;
    Viz.analyze.inferTypes(state.raw);
    if (!state.raw.rows.length) {
      $("fileName").textContent = item.name || "空数据";
      $("importHint").textContent = "这个文件没有数据行，请换一个文件";
      showError("没有可分析的数据", "文件里没有数据行，请确认内容后重试");
      return Promise.resolve();
    }
    $("fileName").textContent = item.name;
    if (item.file && item.raw.meta && item.raw.meta.encoding === "utf-8") $("encoding").value = "utf-8";
    else if (item.file && item.raw.meta && item.raw.meta.encoding === "gb18030") $("encoding").value = "gb18030";
    else $("encoding").value = "";
    $("reparse").disabled = !item.file || !/\.(csv|tsv|json)$/i.test(item.file.name);
    $("encoding").disabled = $("reparse").disabled;
    return applyCleanChain();
  }

  function activateItem(item) {
    Viz.pool.setActive(state.workspace, item.id);
    var ready;
    if (item.kind === "text") {
      clearTable();
      switchMode("text");
      Viz.app.loadText(item.text || "", item.name);
      ready = Promise.resolve();
    } else {
      ready = activateTable(item);
      switchMode("table");
    }
    renderPool();
    return ready;
  }

  function addRawTable(ds) {
    Viz.analyze.inferTypes(ds); // 先推断列类型，buildDefaultChain 才能识别数值列（否则 fillMissing 无法自动加入）
    var item = Viz.pool.addItem(state.workspace, {
      kind: "table", name: ds.meta?.sheetName && ds.name.replace(/\.[^.]+$/, "") !== ds.meta.sheetName ?
        ds.meta.sheetName + " · " + ds.name : ds.name, source: ds.source || "upload", raw: ds,
    });
    item.chain = Viz.clean.buildDefaultChain(ds);
    if (ds.meta?.auditSource || ds.meta?.filenameIndex) {
      item.chain.forEach(function (op) { if (op.type === "dedupe") op.enabled = false; });
    }
    return item;
  }

  function loadTableDataset(ds, file) {
    var item = addRawTable(ds);
    if (file) item.file = file;
    item.ready = activateItem(item);   // 清洗是异步的，调用方可等 item.ready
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
        var item = loadTableDataset(ds, file);
        return item.ready || Promise.resolve();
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
      if (okN === 0 && errN > 0) { $("importHint").textContent = "未能导入文件，请检查格式和内容后重试。"; return; }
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
      Viz.ui.notice("已导入 " + okN + " 个文件" + (errN ? "，" + errN + " 个失败" : ""), msg, "success");
    });
  }

  async function reparse() {
    var item = Viz.pool.getActive(state.workspace);
    if (!item || item.kind !== "table" || !item.file) return;
    if (Viz.audit.related(item.id).length) {
      $("encoding").value = item.raw.meta?.encoding || "";
      showError("这张表正在用于名单核对", "为保留原始证据，请另行导入一份副本后再更改编码。");
      return;
    }
    var enc = $("encoding").value || undefined;
    var opts = { forceSync: true };
    if (enc) opts.encoding = enc;
    $("fileName").textContent = "正在重新解析 " + item.file.name + " …";
    Viz.import.parseFile(item.file, opts).then(function (ds) {
      if (item !== Viz.pool.getActive(state.workspace)) return;
      item.raw = ds;
      item.chain = Viz.clean.buildDefaultChain(ds);
      return activateTable(item);
    }).then(function () {
      if (item !== Viz.pool.getActive(state.workspace)) return;
      var ds = item.raw;
      $("importHint").textContent = "原始 " + ds.rows.length + " 行 · 清洗后 " + state.cleaned.rows.length + " 行（编码 " + (ds.meta.encoding || "—") + "）";
    }).catch(function (err) { showError("重新解析失败", err.message); });
  }

  // ---------- 数据源池面板（P7.1） ----------
  function clearTable() {
    state.cleanSeq++; state.chartSeq++; state.recSeq++;
    if (state.chart && !state.chart.isDisposed()) state.chart.dispose();
    if (Viz.ask && Viz.ask.clear) Viz.ask.clear();
    state.raw = null; state.cleaned = null; state.chain = [];
    state.spec = null; state.chart = null;
    state.anomaly = null; state.forecast = null;
    $("viewCharts").disabled = $("reparse").disabled = $("encoding").disabled = true;
    ["xCol","yCol","zCol","cleanList","previewTable","recChips","insightText"].forEach(function (id) { $(id).replaceChildren(); });
    $("fileName").textContent = "尚未选择文件";
    $("importHint").textContent = "";
    $("previewWrap").style.display = "none";
    $("previewEmpty").style.display = "";
    $("recBar").style.display = "none";
    $("chartTitle").textContent = "图表";
    $("chartHint").style.display = "flex";
    $("chartHint").textContent = "上传文件并选择列后，这里会生成图表";
    $("insightBox").style.display = "none";
    showDetectNote("");
    ["exportPng", "exportCsv", "exportJson", "addDash", "anomalyBtn", "forecastBtn"].forEach(function (id) { $(id).disabled = true; });
  }

  function clearOutputs() {
    if (state.presenting) stopPresent();
    if ($("stage").style.display !== "none") closeStage();
    state.dashboard = []; state.autoDash = null; state.report = null; state.dashMode = "manual";
    document.querySelectorAll("#reportGrid [_echarts_instance_], #dashGrid [_echarts_instance_]").forEach(function (el) {
      root.echarts?.getInstanceByDom(el)?.dispose();
    });
    $("reportCard").style.display = "none"; $("reportGrid").replaceChildren();
    $("exportDashHtml").disabled = true;
    renderDashboard();
  }
  function resetAnalysis() {
    clearOutputs();
    clearTable();
    Viz.app.clearText();
    clearRelationResult();
  }

  function renderPool() {
    var box = $("poolList");
    var clearBtn = $("poolClear");
    var items = state.workspace.items;
    $("sourceCount").hidden = !items.length;
    $("sourceCount").textContent = items.length;
    $("startFromPool").hidden = items.filter(function (it) { return it.kind === "table"; }).length < 2;
    if (!box) return;
    if (!items.length) {
      box.innerHTML = '<div class="pool-empty">项目中还没有数据源。导入表格或文本后，可在这里切换。示例任务与项目数据独立。</div>';
      if (clearBtn) clearBtn.disabled = true;
      renderRelation();
      return;
    }
    if (clearBtn) clearBtn.disabled = false;
    box.innerHTML = items.map(function (it) {
      var active = it.id === state.workspace.activeId ? " active" : "";
      var icon = Viz.ui.icon(it.kind === "table" ? "table" : "text", 16);
      var kindLabel = it.kind === "table" ? "表格" : "文本";
      var meta = "";
      if (it.kind === "table" && it.raw) meta = it.raw.rows.length + " 行 × " + it.raw.columns.length + " 列";
      else if (it.kind === "text") meta = (it.text || "").length + " 字";
      return '<div class="pool-item' + active + '" data-id="' + esc(it.id) + '" role="button" tabindex="0">'
        + '<span class="picon">' + icon + '</span>'
        + '<span class="pname" title="' + esc(it.name) + '">' + esc(it.name) + '</span>'
        + '<span class="pkind">' + kindLabel + '</span>'
        + '<span class="pmeta">' + esc(meta) + '</span>'
        + '<button class="pdel" data-del="' + esc(it.id) + '" aria-label="移除' + esc(it.name) + '" title="移除">&times;</button>'
        + '</div>';
    }).join("");

    box.querySelectorAll(".pool-item").forEach(function (el) {
      el.addEventListener("keydown", function (e) { if (e.target === el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); el.click(); } });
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

  async function removeItemFromPool(id) {
    var item = Viz.pool.getItem(state.workspace, id);
    if (!item) return;
    var n = Viz.audit.related(id).length;
    var outputs = state.dashboard.length || state.autoDash || state.report;
    if (!(await Viz.ui.confirm("移除数据源？", "将从项目移除「" + item.name + "」。" +
      (n ? "同时删除依赖此表的 " + n + " 个核对任务和人工复核记录。" : "") +
      (outputs ? "当前通用大屏和报告快照也会清空，以免保留已移除的数据。" : "") + "本地原文件不受影响。", "移除", true))) return;
    var wasActive = state.workspace.activeId === id;
    Viz.pool.removeItem(state.workspace, id);
    if (outputs) clearOutputs();
    if (item.kind === "text" && $("textInput").value === item.text) Viz.app.clearText();
    Viz.audit.unlink(id);
    clearRelationResult();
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

  function finishRelation(merged) {
    if (!merged.rows.length) {
      $("relResult").textContent = "合并结果为空（没有匹配到的共同值），请换一组字段或数据。";
      return;
    }
    loadTableDataset(merged);
    $("relAction").style.display = "none";
    state.relation = null;
    $("relResult").textContent = "已生成「" + merged.name + "」并加入数据源池（共 " + merged.rows.length + " 行），已自动出图。";
  }

  function relDo() {
    if (!state.relation) return;
    var a = Viz.pool.getItem(state.workspace, state.relation.aId);
    var b = Viz.pool.getItem(state.workspace, state.relation.bId);
    if (!a || !b) { clearRelationResult(); renderRelation(); return; }
    var dsA = cleanedOf(a), dsB = cleanedOf(b);
    Viz.analyze.inferTypes(dsA); Viz.analyze.inferTypes(dsB);
    var top = state.relation.sug.candidates[0];
    var kp = top.type === "concat" ? null : (top.keyPairs[+($("relKey").value || 0)] || top.keyPairs[0]);

    // 后端在线走 pandas merge/concat（P8），离线回退本地实现
    var be = Viz.backend;
    if (be && be.online && be.analysis && be.relate) {
      be.relate(dsA, dsB, top.type, kp && kp.leftKey, kp && kp.rightKey).then(finishRelation)
        .catch(function (e) { $("relResult").textContent = "合并失败：" + ((e && e.message) || e); });
      return;
    }

    var merged;
    try {
      if (top.type === "concat") {
        merged = Viz.relate.concat(dsA, dsB);
      } else {
        merged = Viz.relate.innerJoin(dsA, dsB, kp.leftKey, kp.rightKey);
      }
    } catch (e) {
      $("relResult").textContent = "合并失败：" + e.message;
      return;
    }
    finishRelation(merged);
  }

  // ---------- 清洗 ----------
  function localCleanResult() {
    var forced = state.chain.map(function (op) { return Object.assign({}, op, { enabled: true }); });
    return {
      dataset: Viz.clean.applyChain(state.raw, state.chain).dataset,
      previewLog: Viz.clean.applyChain(state.raw, forced).log,
    };
  }

  function finishClean(result) {
    state.cleaned = result.dataset;
    Viz.analyze.inferTypes(state.cleaned);
    state.previewLog = result.previewLog || [];
    state.page = 1;
    state.anomaly = null;
    state.forecast = null;
    showDetectNote("");
    $("viewCharts").disabled = false;
    if (Viz.ask && Viz.ask.examples) Viz.ask.examples(state.cleaned);
    renderCleanList();
    renderPreview();
    populateSelects();
    autoRender();
  }

  /** 清洗：后端在线走 pandas（P8），离线/失败回退前端本地实现。返回 Promise（清洗完成时 resolve）。 */
  function applyCleanChain() {
    if (!state.raw) return Promise.resolve();
    var seq = ++state.cleanSeq;
    var be = Viz.backend;
    if (be && be.online && be.analysis && be.clean) {
      return be.clean(state.raw, state.chain).then(function (result) {
        if (seq === state.cleanSeq) finishClean(result);
      }).catch(function () {
        if (seq === state.cleanSeq) finishClean(localCleanResult());
      });
    }
    finishClean(localCleanResult());
    return Promise.resolve();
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
    var anomalyRows = {};
    if (state.anomaly && state.anomaly.indices) {
      state.anomaly.indices.forEach(function (i) { anomalyRows[i] = true; });
    }
    var body = "";
    for (var i = start; i < end; i++) {
      var row = ds.rows[i];
      body += '<tr' + (anomalyRows[i] ? ' class="row-anomaly" title="异常检测标记的离群点"' : "") + ">" + ds.columns.map(function (c) {
        var v = row[c.key];
        var s = v == null ? "" : String(v);
        return '<td title="' + esc(s) + '">' + esc(s) + "</td>";
      }).join("") + "</tr>";
    }
    $("previewTable").innerHTML = head + body;
    $("pageInfo").textContent = "第 " + state.page + " / " + totalPages + " 页 · 共 " + ds.rows.length + " 行"
      + (state.anomaly ? " · 红色 " + state.anomaly.indices.length + " 行为离群点" : "");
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

  function renderChips(candidates) {
    var labels = ["推荐", "也可以试试", "其他"];
    var html = candidates.map(function (c, i) {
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

  /** P9：后端在线时用 sklearn 逻辑回归概率重排（规则 0.5 + 模型 0.5），失败保持规则结果 */
  function rerankRemote(candidates, features, seq) {
    var be = Viz.backend;
    if (!be || !be.online || !be.ml || !be.recommend) return;
    Viz.personal.listEvents().then(function (events) {
      return be.recommend(events, features);
    }).then(function (res) {
      if (seq !== state.recSeq || !res || !res.probabilities) return;
      var map = {};
      res.probabilities.forEach(function (p) { map[p.type] = p.probability; });
      var blended = candidates.map(function (c) {
        var p = map[c.type];
        var out = { type: c.type, reason: c.reason, confidence: c.confidence };
        if (p != null) { out.confidence = c.confidence * 0.5 + p * 0.5; out.modelConfidence = p; }
        return out;
      }).sort(function (a, b) { return b.confidence - a.confidence; });
      renderChips(blended);
    }).catch(function () { /* 后端不可用：保持规则推荐 */ });
  }

  function renderRec() {
    var ds = state.cleaned;
    var xKey = $("xCol").value, yKey = $("yCol").value;
    if (!ds || !xKey || !yKey) { $("recBar").style.display = "none"; return; }
    var rec = getRecommendation(ds, xKey, yKey);
    var seq = ++state.recSeq;
    renderChips(rec.candidates);
    rerankRemote(rec.candidates, rec.features, seq);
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
    $("agg").value = pick.agg || "sum";
    $("topN").value = pick.agg === "count" && Viz.analyze.distinctCount(ds, pick.xKey) > 30 ? 15 : 0;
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

  function drawChart(ds, sel) {
    var hint = $("chartHint");
    try {
      var spec = Viz.charts.buildSpec(ds, sel);
      if (state.anomaly && sel.chartType === "scatter") spec.anomalyPoints = anomalyPoints(ds, sel);
      if (state.forecast && state.forecast.xKey === sel.xKey && state.forecast.yKey === sel.yKey) {
        spec.forecast = {
          categories: state.forecast.forecastCategories || [],
          values: state.forecast.forecastValues || [],
        };
      }
      state.spec = spec;
      state.chart = Viz.charts.render($("chart"), spec);
      $("chartTitle").textContent = spec.title;
      hint.style.display = "none";
      // P7.3 图文解读 + P13 异常 / 预测结论
      $("insightBox").style.display = "";
      $("insightText").textContent = Viz.insight.describeTable(ds, { xKey: sel.xKey, yKey: sel.yKey, agg: sel.agg })
        + detectionInsight();
      ["exportPng", "exportCsv", "exportJson", "addDash", "anomalyBtn", "forecastBtn"].forEach(function (id) { $(id).disabled = false; });
    } catch (err) {
      hint.style.display = "flex";
      hint.textContent = "无法生成图表：" + err.message;
      $("insightBox").style.display = "none";
    }
  }

  function renderChart() {
    var ds = state.cleaned;
    var xKey = $("xCol").value, yKey = $("yCol").value, zKey = $("zCol").value;
    if (!ds || !xKey || !yKey) return;
    var measure = Viz.analyze.columnByKey(ds, yKey);
    if (!measure) return;
    var countOnly = !Viz.analyze.isNumericLike(measure.type);
    if (countOnly) $("agg").value = "count";
    $("agg").disabled = countOnly;
    $("agg").title = countOnly ? "文本和编号仅用于计数" : "";
    if (state.forecast && (state.forecast.xKey !== xKey || state.forecast.yKey !== yKey || state.forecast.agg !== $("agg").value)) {
      state.forecast = null;
      showDetectNote("");
    }
    var limit = parseInt($("topN").value, 10) || 0;
    var sel = {
      xKey: xKey, yKey: yKey, zKey: zKey,
      agg: $("agg").value, chartType: $("chartType").value, limit: limit,
    };
    var seq = ++state.chartSeq;
    var be = Viz.backend;
    // P8.2：后端在线时所有图型的数据都由 /api/chart 算（pandas），离线自动回退本地
    if (be && be.online && be.charts && be.chart) {
      var ask = {
        chartType: sel.chartType, xKey: xKey, yKey: yKey, zKey: zKey,
        agg: sel.agg, limit: limit,
      };
      // 热力图：Y 轴是第二分类列，色值才是数值列（与 charts.js 的本地实现一致）
      if (sel.chartType === "heatmap") { ask.yKey = zKey; ask.zKey = yKey; }
      be.chart(ds, ask).then(function (data) {
        if (seq !== state.chartSeq) return;
        sel.preaggregated = data;
        drawChart(ds, sel);
      }).catch(function () {
        if (seq === state.chartSeq) drawChart(ds, sel);
      });
      return;
    }
    drawChart(ds, sel);
  }

  // ---------- 仪表盘 ----------
  function genDash() {
    if (state.presenting) stopPresent();
    if (!state.workspace.items.length) { showError("请先导入数据", "数据源池是空的，无法生成大屏。"); return; }
    state.autoDash = Viz.dashboard.generate(state.workspace);
    state.dashMode = "auto";
    Viz.dashboard.render($("dashGrid"), state.autoDash);
    $("clearDash").disabled = false;
    $("saveTpl").disabled = true;
    $("openStage").disabled = !(state.autoDash && state.autoDash.sections.length);
    $("exportDashHtml").disabled = !(state.autoDash && state.autoDash.sections.length);
    openStage();
  }

  function startPresent() {
    if (!state.autoDash || !state.autoDash.sections.length) {
      if (!state.workspace.items.length) { showError("请先导入数据"); return; }
      state.autoDash = Viz.dashboard.generate(state.workspace);
      state.dashMode = "auto";
      Viz.dashboard.render($("dashGrid"), state.autoDash);
      $("clearDash").disabled = $("openStage").disabled = $("exportDashHtml").disabled = false;
      $("saveTpl").disabled = true;
    }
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

  function exportDashHtml(dash) {
    if (dash === undefined) dash = state.autoDash;
    if (!dash || !dash.sections.length) { showError("还没有大屏，请先一键生成"); return; }
    fetch("vendor/echarts.min.js").then(function (r) { return r.text(); }).catch(function () { return null; }).then(function (src) {
      var opts = {};
      if (src && src.indexOf("echarts") >= 0) opts.inlineEcharts = src;
      try { Viz.export.exportDashboardHtmlFile(dash, dash.title || "数据大屏报告", opts); }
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
      $("openStage").disabled = true;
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
    $("openStage").disabled = false;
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
  async function saveTpl() {
    var name = await Viz.ui.prompt("保存大屏模板", "模板名称", "我的大屏");
    if (!name) return;
    var all = loadTemplates();
    if (Object.prototype.hasOwnProperty.call(all, name) && !(await Viz.ui.confirm("覆盖模板？", "已有同名模板「" + name + "」。", "覆盖"))) return;
    all[name] = state.dashboard.map(function (i) { return i.spec; });
    localStorage.setItem(TPL_KEY, JSON.stringify(all));
    refreshTplList(name);
    Viz.ui.notice("模板已保存", "模板包含当前图表数据，仅保存在这台设备上。", "success");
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
  async function delTpl() {
    var name = $("tplList").value;
    if (!name) return;
    var all = loadTemplates();
    if (!(await Viz.ui.confirm("删除模板？", "将从本机移除「" + name + "」，此操作无法撤销。", "删除", true))) return;
    delete all[name];
    localStorage.setItem(TPL_KEY, JSON.stringify(all));
    refreshTplList();
  }

  // ---------- 导出 ----------
  function exportPng() { if (state.chart) { try { Viz.export.exportChartPng(state.chart, baseName(state.cleaned.name) + "_图表"); } catch (e) { showError("导出图片失败", e.message); } } }
  function exportCsv() { if (state.cleaned) { try { Viz.export.exportCsv(state.cleaned, baseName(state.cleaned.name)); } catch (e) { showError("导出 CSV 失败", e.message); } } }
  function exportJson() { if (state.cleaned) { try { Viz.export.exportJson(state.cleaned, baseName(state.cleaned.name)); } catch (e) { showError("导出 JSON 失败", e.message); } } }

  // ---------- P13 异常检测 / 趋势预测 / 洞察报告 ----------

  function showDetectNote(text, on) {
    var el = $("detectNote");
    if (!el) return;
    if (!text) {
      el.textContent = "";
      el.style.display = "none";
      el.classList.remove("on");
      return;
    }
    el.textContent = text;
    el.style.display = "";
    el.classList.toggle("on", !!on);
  }

  function colNameOf(key) {
    var c = state.cleaned ? Viz.analyze.columnByKey(state.cleaned, key) : null;
    return c ? c.name : key;
  }

  function anomalyPoints(ds, sel) {
    var pts = [];
    var rows = ds.rows || [];
    (state.anomaly.indices || []).forEach(function (i) {
      var row = rows[i];
      if (!row) return;
      var x = Viz.analyze.toNumber(row[sel.xKey]);
      var y = Viz.analyze.toNumber(row[sel.yKey]);
      if (x != null && y != null) pts.push([x, y]);
    });
    return pts;
  }

  function anomalySummary() {
    var names = (state.anomaly.columns || []).map(colNameOf).join("、") || "数值列";
    var name = (state.cleaned && state.cleaned.name) || "当前数据";
    return "异常检测（" + (state.anomaly.method || "IsolationForest") + "）在「" + name + "」的 "
      + names + " 列上检出 " + state.anomaly.indices.length + " 个离群点。";
  }

  /** 拼在图表解读后面的异常 / 预测结论 */
  function detectionInsight() {
    var parts = [];
    if (state.anomaly && state.anomaly.indices && state.anomaly.indices.length) parts.push(anomalySummary());
    if (state.forecast && state.forecast.available) {
      parts.push(Viz.forecast.describe(state.forecast, state.forecast.yName));
    }
    return parts.length ? " " + parts.join(" ") : "";
  }

  function runAnomaly() {
    var ds = state.cleaned;
    if (!ds) { showError("请先导入数据"); return; }
    var be = Viz.backend;
    if (!be || !be.online || !be.ml || !be.anomaly) {
      showError("异常检测需要本地服务（start.bat 启动）", "IsolationForest 在后端 Python 中运行，离线页面只能做基础分析。");
      return;
    }
    var btn = $("anomalyBtn");
    btn.disabled = true;
    showDetectNote("正在用 IsolationForest 检测离群点…");
    be.anomaly(ds, null, 0.05).then(function (res) {
      if (ds !== state.cleaned) return;
      if (!res || !res.indices || !res.indices.length) {
        state.anomaly = null;
        renderPreview();
        showDetectNote("没有检出明显离群点（" + ((res && res.reason) || "数据分布较均匀") + "）。");
      } else {
        state.anomaly = res;
        renderPreview();
        var hint = ($("chartType").value === "scatter") ? "" : " 切换到散点图可在图上看到红点。";
        showDetectNote("已标出 " + res.indices.length + " 个离群点：" + anomalySummary() + hint);
      }
      renderChart();
      logEvent("anomaly", "detect");
    }).catch(function (e) {
      showError("异常检测失败", (e && e.message) || String(e));
    }).then(function () { if (ds === state.cleaned) btn.disabled = false; });
  }

  function runForecast() {
    var ds = state.cleaned;
    var xKey = $("xCol").value, yKey = $("yCol").value;
    if (!ds || !xKey || !yKey) { showError("请先选择 X 轴与数值列"); return; }
    var xCol = Viz.analyze.columnByKey(ds, xKey), yCol = Viz.analyze.columnByKey(ds, yKey);
    if (!xCol || xCol.type !== "datetime") {
      showError("趋势预测需要时间列", "当前 X 轴「" + (xCol ? xCol.name : xKey) + "」不是日期类型，请把 X 轴换成日期列。");
      return;
    }
    if (!Viz.analyze.isNumericLike(yCol.type)) {
      showError("趋势预测需要数值列", "当前数值列 Y「" + yCol.name + "」不是数值类型。");
      return;
    }
    var agg = $("agg").value || "sum";
    var be = Viz.backend;

    function finish(res) {
      if (ds !== state.cleaned || xKey !== $("xCol").value || yKey !== $("yCol").value || agg !== $("agg").value) return;
      if (!res || !res.available) {
        state.forecast = null;
        showDetectNote("暂时无法预测：" + ((res && res.reason) || "数据不足"), true);
        renderChart();
        return;
      }
      res.xKey = xKey;
      res.yKey = yKey;
      res.agg = agg;
      res.yName = yCol.name;
      state.forecast = res;
      if ($("chartType").value !== "line" && $("chartType").value !== "area" && $("chartType").value !== "bar") {
        $("chartType").value = "line";
        updateCtlVisibility();
      }
      renderChart();
      showDetectNote(Viz.forecast.describe(res, yCol.name), true);
      logEvent("forecast", "run");
    }

    if (be && be.online && be.ml && be.forecast) {
      showDetectNote("正在用后端线性回归外推…");
      be.forecast(ds, xKey, yKey, agg, 3)
        .then(finish)
        .catch(function () { finish(Viz.forecast.compute(ds, xKey, yKey, agg, 3)); });
      return;
    }
    finish(Viz.forecast.compute(ds, xKey, yKey, agg, 3));
  }

  function genReport() {
    var count = Viz.pool.count(state.workspace);
    if (!count.total) { showError("请先导入数据", "数据源池是空的，无法生成报告。"); return; }
    var notes = [];
    if (state.anomaly && state.anomaly.indices && state.anomaly.indices.length) notes.push(anomalySummary());
    if (state.forecast && state.forecast.available) notes.push(Viz.forecast.describe(state.forecast, state.forecast.yName));
    state.report = Viz.report.generate(state.workspace, { title: "数据分析报告", notes: notes });
    Viz.shell.go("board");
    $("reportCard").style.display = "";
    Viz.dashboard.render($("reportGrid"), state.report);
    $("reportMd").disabled = false;
    $("reportHtml").disabled = false;
    $("reportCard").scrollIntoView({ behavior: "smooth", block: "start" });
    logEvent("report", "generate");
  }

  function exportReportMd() {
    if (!state.report) return;
    try {
      var md = Viz.report.toMarkdown(state.report);
      Viz.export.saveFile(Viz.export.safeFilename(state.report.title) + ".md",
        new Blob([md], { type: "text/markdown;charset=utf-8" }));
    } catch (e) { showError("导出 Markdown 失败", e.message); }
  }

  function exportReportHtml() {
    if (!state.report) return;
    fetch("vendor/echarts.min.js").then(function (r) { return r.text(); }).catch(function () { return null; }).then(function (src) {
      var opts = {};
      if (src && src.indexOf("echarts") >= 0) opts.inlineEcharts = src;
      try { Viz.export.exportDashboardHtmlFile(state.report, state.report.title || "数据分析报告", opts); }
      catch (e) { showError("导出 HTML 失败", e.message); }
    });
  }

  // ---------- P14 独立全屏大屏 ----------

  function stageSectionsFromManual() {
    return state.dashboard.map(function (item, i) {
      var spec = item.spec || {};
      return {
        id: "manual_" + i, moduleType: "chart", title: spec.title || ("图表 " + (i + 1)),
        size: "half", spec: spec,
      };
    });
  }

  function openStage(override) {
    var dash = override?.audit && Array.isArray(override.sections) ? override : null;
    if (!dash && state.dashMode === "manual" && state.dashboard.length) {
      dash = { title: "智能数据大屏", generatedAt: Date.now(), sections: stageSectionsFromManual() };
    } else if (!dash && state.autoDash && state.autoDash.sections.length) {
      dash = state.autoDash;
    }
    if (!dash || !dash.sections.length) {
      if (!state.autoDash && state.workspace.items.length) { genDash(); return; }
      showError("还没有可展示的大屏", "先导入数据，再点「一键生成智能大屏」。");
      return;
    }
    state.stageDash = dash;
    state.stageFocus = document.activeElement;
    document.querySelectorAll(".main-shell,.sidebar").forEach(function (el) { el.inert = true; });
    $("stage").classList.toggle("audit-stage", !!dash.audit);
    $("stageExport").textContent = dash.audit ? "导出简报" : "导出 HTML";
    state.stagePrevTheme = Viz.charts.getTheme();
    Viz.charts.setTheme("dark");
    $("stageTitle").textContent = dash.title || "智能数据大屏";
    $("stageSub").textContent = (dash.generatedAt ? new Date(dash.generatedAt).toLocaleString() + " · " : "")
      + "共 " + dash.sections.length + " 个模块 · 拖拽可编排顺序";
    $("stage").style.display = "flex";
    $("stageBack").focus({preventScroll:true});
    document.body.classList.add("stage-open");
    Viz.dashboard.render($("stageGrid"), dash);
    enableStageDrag();
    logEvent("dashboard", "stage");
  }

  function closeStage() {
    stopStagePlay();
    $("stage").style.display = "none";
    document.querySelectorAll(".main-shell,.sidebar").forEach(function (el) { el.inert = false; });
    $("stageGrid").querySelectorAll("[_echarts_instance_]").forEach(function (el) { root.echarts?.getInstanceByDom(el)?.dispose(); });
    $("stageGrid").replaceChildren();
    if (state.stageFocus?.isConnected) state.stageFocus.focus({preventScroll:true});
    state.stageFocus = null;
    document.body.classList.remove("stage-open");
    state.stageDash = null;
    state.stageDragFrom = null;
    if (document.fullscreenElement && document.exitFullscreen) {
      try { document.exitFullscreen().catch(function () {}); } catch (e) { /* 忽略 */ }
    }
    // 舞台强制深色，退出后恢复工作台原主题
    Viz.charts.setTheme(state.stagePrevTheme || $("theme").value || "dark");
    if (state.cleaned) renderChart();
    if (state.autoDash && state.dashMode === "auto") Viz.dashboard.render($("dashGrid"), state.autoDash);
    else if (state.dashboard.length) renderDashboard();
  }

  function stopStagePlay() {
    state.stagePlaying = false;
    if (state.stageTimer) { clearInterval(state.stageTimer); state.stageTimer = null; }
    var items = $("stageGrid").querySelectorAll(".dsec");
    items.forEach(function (el) { el.classList.remove("spotlight"); });
    $("stagePlay").textContent = "▶ 自动轮播";
  }

  function startStagePlay() {
    var items = $("stageGrid").querySelectorAll(".dsec");
    if (!items.length) return;
    state.stagePlaying = true;
    state.stageIdx = 0;
    $("stagePlay").textContent = "⏸ 暂停轮播";
    function tick() {
      var list = $("stageGrid").querySelectorAll(".dsec");
      if (!list.length) return;
      list.forEach(function (el, i) { el.classList.toggle("spotlight", i === state.stageIdx); });
      if (list[state.stageIdx]) list[state.stageIdx].scrollIntoView({ behavior: "smooth", block: "center" });
      state.stageIdx = (state.stageIdx + 1) % list.length;
    }
    tick();
    state.stageTimer = setInterval(tick, 3200);
  }

  function clearDragOver() {
    $("stageGrid").querySelectorAll(".dsec.drag-over").forEach(function (el) { el.classList.remove("drag-over"); });
  }

  /** P14：全屏大屏内拖拽编排（只调整 sections 顺序，不影响底层数据契约） */
  function enableStageDrag() {
    var items = $("stageGrid").querySelectorAll(".dsec");
    items.forEach(function (el, idx) {
      el.setAttribute("draggable", "true");
      el.addEventListener("dragstart", function (e) {
        state.stageDragFrom = idx;
        el.classList.add("dragging");
        try {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", String(idx));
        } catch (err) { /* 老浏览器忽略 */ }
      });
      el.addEventListener("dragend", function () {
        el.classList.remove("dragging");
        clearDragOver();
        state.stageDragFrom = null;
      });
      el.addEventListener("dragover", function (e) { e.preventDefault(); el.classList.add("drag-over"); });
      el.addEventListener("dragleave", function () { el.classList.remove("drag-over"); });
      el.addEventListener("drop", function (e) {
        e.preventDefault();
        el.classList.remove("drag-over");
        var from = state.stageDragFrom;
        if (from == null || from === idx) return;
        Viz.dashboard.reorder(state.stageDash.sections, from, idx);
        Viz.dashboard.render($("stageGrid"), state.stageDash);
        enableStageDrag();
        state.stageDragFrom = null;
      });
    });
  }

  function toggleStageFullscreen() {
    var el = $("stage");
    if (document.fullscreenElement) {
      if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
      return;
    }
    if (el.requestFullscreen) {
      el.requestFullscreen().catch(function () {
        showError("无法进入系统全屏", "可以按 F11 全屏；大屏本身已经铺满窗口。");
      });
    } else {
      showError("当前环境不支持系统全屏", "可以按 F11 全屏。");
    }
  }

  // ---------- P13 项目保存 / 打开 ----------

  function uiState() {
    return {
      page: document.body.dataset.page,
      audit: Viz.audit.snapshot(),
      theme: $("theme").value, palette: $("palette").value,
      xKey: $("xCol").value, yKey: $("yCol").value, zKey: $("zCol").value,
      chartType: $("chartType").value, agg: $("agg").value,
      limit: parseInt($("topN").value, 10) || 0,
    };
  }

  function saveProject() {
    var count = Viz.pool.count(state.workspace);
    if (!count.total && !state.dashboard.length && !state.autoDash && document.body.dataset.page !== "audit") {
      showError("还没有可保存的内容", "先导入数据或生成大屏再保存项目。");
      return;
    }
    try {
      var proj = Viz.project.serialize({
        name: document.body.dataset.page === "audit" ? Viz.audit.state.current.title : state.workspace.name,
        workspace: state.workspace,
        dashboard: state.dashboard,
        autoDash: state.autoDash,
        dashMode: state.dashMode,
        ui: uiState(),
        app: (Viz.backend.online ? "desktop" : "offline"),
      });
      Viz.export.saveFile(Viz.export.safeFilename(proj.name) + ".xbviz.json",
        new Blob([JSON.stringify(proj, null, 2)], { type: "application/json" }));
      Viz.ui.notice("项目文件已生成", "包含原始数据和复核记录，请妥善保存。通过“打开项目”可继续。", "success");
      logEvent("project", "save");
    } catch (e) {
      showError("保存项目失败", e.message);
    }
  }

  function openProjectFile(file) {
    if (!file) return;
    file.text().then(async function (text) {
      var proj = Viz.project.parse(text);
      if ((state.workspace.items.length || Object.keys(Viz.audit.state.current.decisions).length) &&
        !(await Viz.ui.confirm("打开另一个项目？", "当前工作区将被替换。若有未保存的更改，请先取消并保存项目。", "打开项目"))) return;
      applyProject(proj);
      Viz.ui.notice("已打开项目", proj.name, "success");
      $("importHint").textContent = "已打开项目「" + proj.name + "」：共 " + proj.workspace.items.length + " 个数据源";
    }).catch(function (e) {
      showError("打开项目失败", (e && e.message) || String(e));
    });
  }

  function applyProject(proj) {
    if (state.presenting) stopPresent();
    resetAnalysis();
    state.workspace = proj.workspace;
    state.dashboard = (proj.dashboard.items || []).map(function (spec) { return { spec: spec }; });
    state.autoDash = proj.dashboard.auto || null;
    state.dashMode = (proj.dashboard.mode === "auto" && state.autoDash) ? "auto" : "manual";
    renderPool();

    var ui = proj.ui || {};
    Viz.audit.restore(ui.audit);
    if (ui.theme) {
      $("theme").value = ui.theme;
      document.body.setAttribute("data-theme", ui.theme);
      Viz.charts.setTheme(ui.theme);
    }
    if (ui.palette != null) {
      $("palette").value = ui.palette;
      Viz.charts.setPalette(parseInt(ui.palette, 10) || 0);
    }

    if (state.dashMode === "auto" && state.autoDash && state.autoDash.sections.length) {
      Viz.dashboard.render($("dashGrid"), state.autoDash);
      $("clearDash").disabled = false;
      $("saveTpl").disabled = true;
      $("openStage").disabled = false;
      $("exportDashHtml").disabled = false;
    } else {
      renderDashboard();
      $("exportDashHtml").disabled = true;
    }

    var item = Viz.pool.getActive(state.workspace);
    if (!item) { Viz.shell.go(ui.page || "audit"); return; }
    var ready = activateItem(item) || Promise.resolve();
    Viz.shell.go(ui.page || (item.kind === "table" ? "data" : "text"));
    Promise.resolve(ready).then(function () {
      if (!state.cleaned) return;
      if (ui.xKey) setSelectValue("xCol", ui.xKey);
      if (ui.yKey) setSelectValue("yCol", ui.yKey);
      if (ui.zKey) setSelectValue("zCol", ui.zKey);
      if (ui.chartType && hasOption($("chartType"), ui.chartType)) $("chartType").value = ui.chartType;
      if (ui.agg && hasOption($("agg"), ui.agg)) $("agg").value = ui.agg;
      $("topN").value = ui.limit || 0;
      updateCtlVisibility();
      renderChart();
    });
  }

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

    $("poolClear").addEventListener("click", async function () {
      if (!(await Viz.ui.confirm("清空当前项目？", "将移除所有项目数据源、核对任务、复核记录、大屏和报告。本地文件不受影响。", "清空项目", true))) return;
      state.workspace = Viz.pool.createWorkspace();
      resetAnalysis();
      Viz.audit.restore(null);
      renderPool();
    });
    $("projectSave").addEventListener("click", saveProject);
    $("projectOpen").addEventListener("click", function () { $("projectFile").click(); });
    $("projectFile").addEventListener("change", function (e) {
      openProjectFile(e.target.files && e.target.files[0]);
      e.target.value = "";
    });
    $("anomalyBtn").addEventListener("click", runAnomaly);
    $("forecastBtn").addEventListener("click", runForecast);
    $("genReport").addEventListener("click", genReport);
    $("reportMd").addEventListener("click", exportReportMd);
    $("reportHtml").addEventListener("click", exportReportHtml);
    $("reportClose").addEventListener("click", function () { $("reportCard").style.display = "none"; });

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
      Viz.ui.notice("图表已加入大屏", "前往“大屏与报告”查看。", "success");
    });
    $("clearDash").addEventListener("click", async function () {
      if (!(await Viz.ui.confirm("清空大屏？", "将移除当前编排的图表，数据源会保留。", "清空", true))) return;
      if (state.presenting) stopPresent();
      if ($("stage").style.display !== "none") closeStage();
      state.dashboard = [];
      state.autoDash = null;
      state.dashMode = "manual";
      $("exportDashHtml").disabled = true;
      renderDashboard();
    });
    $("genDash").addEventListener("click", genDash);
    $("presentBtn").addEventListener("click", function () { if (state.presenting) stopPresent(); else startPresent(); });
    $("openStage").addEventListener("click", openStage);
    $("stageBack").addEventListener("click", closeStage);
    $("stagePlay").addEventListener("click", function () { if (state.stagePlaying) stopStagePlay(); else startStagePlay(); });
    $("stageFull").addEventListener("click", toggleStageFullscreen);
    $("stageExport").addEventListener("click", function () {
      if (state.stageDash?.audit) Viz.audit.downloadSummary();
      else exportDashHtml(state.stageDash || state.autoDash);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && $("stage").style.display !== "none" && !document.fullscreenElement) closeStage();
    });
    $("exportDashHtml").addEventListener("click", function () { exportDashHtml(); });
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
    $("prefReset").addEventListener("click", async function () {
      if (!(await Viz.ui.confirm("重置图表偏好？", "将清除本机上已学习的图表选择记录。", "重置", true))) return;
      Viz.personal.clearEvents().then(function () { refreshModel(); });
    });
    $("prefExport").addEventListener("click", function () {
      Viz.personal.listEvents().then(function (events) {
        var data = { type: "viz-model", version: 1, events: events, model: Viz.ml.getModel() };
        var blob = new Blob([JSON.stringify(data)], { type: "application/json" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "数览模型.json";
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

  }

  function switchMode(m) {
    var page = document.body.dataset.page;
    Viz.shell.go(m === "text" ? "text" : page === "charts" ? "charts" : "data", false);
  }

  // ---------- P10 问数：读取/回填当前选择 ----------
  function getAskState() {
    return {
      cleaned: state.cleaned,
      xKey: $("xCol").value, yKey: $("yCol").value, zKey: $("zCol").value,
      chartType: $("chartType").value, agg: $("agg").value,
      limit: parseInt($("topN").value, 10) || 0,
    };
  }

  function setSelectValue(id, key) {
    var sel = $(id);
    if (!sel || !key) return;
    for (var i = 0; i < sel.options.length; i++) {
      if (sel.options[i].value === key) { sel.value = key; return; }
    }
  }

  /** 把 /api/ask 的识别结果回填到控件并重绘；返回是否成功 */
  function applyAsk(res) {
    var ds = state.cleaned;
    if (!ds || !res || !res.fields) return false;
    var f = res.fields, it = res.intent || {};
    if (!f.xKey || !f.yKey) return false;
    if (!hasOption($("xCol"), f.xKey) || !hasOption($("yCol"), f.yKey)) return false;
    setSelectValue("xCol", f.xKey);
    setSelectValue("yCol", f.yKey);
    if (f.zKey) setSelectValue("zCol", f.zKey);
    if (it.chartType && hasOption($("chartType"), it.chartType)) $("chartType").value = it.chartType;
    if (it.agg && hasOption($("agg"), it.agg)) $("agg").value = it.agg;
    $("topN").value = it.limit || 0;
    updateCtlVisibility();
    renderRec();
    renderChart();
    return true;
  }

  // 供 backend.js 等跨模块调用
  Viz.app = Viz.app || {};
  Viz.app.loadTableDataset = loadTableDataset;
  Viz.app.addRawTable = addRawTable;
  Viz.app.workspace = function () { return state.workspace; };
  Viz.app.ensureTable = function () {
    var ws = state.workspace, item = Viz.pool.getActive(ws);
    if (!item || item.kind !== "table") item = ws.items.find(function (it) { return it.kind === "table"; });
    if (item && state.raw !== item.raw) {
      Viz.pool.setActive(ws, item.id);
      activateTable(item);
      renderPool();
    }
  };
  Viz.app.loadFiles = loadFiles;
  Viz.app.addTextItem = addTextItem;
  Viz.app.renderPool = renderPool;
  Viz.app.genDash = genDash;
  Viz.app.switchMode = switchMode;
  Viz.app.getState = getAskState;
  Viz.app.applyAsk = applyAsk;
  Viz.app.autoRender = autoRender;
  Viz.app.showError = showError;
  Viz.app.runAnomaly = runAnomaly;
  Viz.app.runForecast = runForecast;
  Viz.app.genReport = genReport;
  Viz.app.saveProject = saveProject;
  Viz.app.openStage = openStage;
  Viz.app.closeStage = closeStage;

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})(typeof self !== "undefined" ? self : globalThis);
