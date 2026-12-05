/* main.js —— 界面交互：把导入、预览、出图、埋点串起来。 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});
  if (typeof document === "undefined") return;

  var $ = function (id) { return document.getElementById(id); };

  var TYPE_NAMES = {
    categorical: ["分类", "cat"],
    numeric: ["数值", "num"],
    datetime: ["日期", "date"],
    percent: ["百分比", "pct"],
    currency: ["金额", "cur"],
    text: ["文本", ""],
    mixed: ["混合", "mix"],
  };

  var state = {
    dataset: null,
    chart: null,
    page: 1,
    pageSize: 50,
    lastFile: null,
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

  function baseName(name) {
    return (name || "数据").replace(/\.[^.]+$/, "");
  }

  function logEvent(action, choice) {
    if (!state.dataset) return;
    var features = Viz.ml.extractFeatures(state.dataset);
    Viz.personal.logEvent({ features: features, action: action, choice: choice });
  }

  // ---------- 载入文件 ----------
  function loadFile(file) {
    if (!file) return;
    clearError();
    state.lastFile = file;
    $("fileName").textContent = "正在解析 " + file.name + " …";
    $("importHint").textContent = "";
    $("reparse").disabled = true;

    Viz.import.parseFile(file).then(function (ds) {
      state.dataset = ds;
      Viz.analyze.inferTypes(ds);
      state.page = 1;
      $("fileName").textContent = file.name;
      var enc = ds.meta.encoding ? " · 编码 " + ds.meta.encoding : "";
      var sheet = ds.meta.sheetName ? " · 工作表「" + ds.meta.sheetName + "」" : "";
      $("importHint").textContent = "已载入 " + ds.rows.length + " 行 × " + ds.columns.length + " 列" + enc + sheet;
      if (ds.meta.encoding === "utf-8") $("encoding").value = "utf-8";
      else if (ds.meta.encoding === "gb18030") $("encoding").value = "gb18030";
      else $("encoding").value = "";
      $("reparse").disabled = false;
      renderPreview();
      populateSelects();
      autoRender();
    }).catch(function (err) {
      $("fileName").textContent = "解析失败";
      showError("文件解析失败，请确认格式正确后重试", err.message);
    });
  }

  function reparse() {
    if (!state.lastFile) return;
    var enc = $("encoding").value || undefined;
    var opts = { forceSync: true };
    if (enc) opts.encoding = enc;
    $("fileName").textContent = "正在重新解析 " + state.lastFile.name + " …";
    Viz.import.parseFile(state.lastFile, opts).then(function (ds) {
      state.dataset = ds;
      Viz.analyze.inferTypes(ds);
      state.page = 1;
      $("fileName").textContent = state.lastFile.name;
      $("importHint").textContent = "已载入 " + ds.rows.length + " 行 × " + ds.columns.length + " 列（编码 " + (ds.meta.encoding || "—") + "）";
      renderPreview();
      populateSelects();
      autoRender();
    }).catch(function (err) { showError("重新解析失败", err.message); });
  }

  // ---------- 预览 ----------
  function renderPreview() {
    var ds = state.dataset;
    if (!ds) return;
    var totalPages = Math.max(1, Math.ceil(ds.rows.length / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;
    var start = (state.page - 1) * state.pageSize;
    var end = Math.min(ds.rows.length, start + state.pageSize);

    var head = "<tr>" + ds.columns.map(function (c) {
      var t = TYPE_NAMES[c.type] || ["文本", ""];
      return "<th>" + esc(c.name) + "<span class=\"tbadge " + t[1] + "\">" + t[0] + "</span></th>";
    }).join("") + "</tr>";

    var body = "";
    for (var i = start; i < end; i++) {
      var row = ds.rows[i];
      body += "<tr>" + ds.columns.map(function (c) {
        var v = row[c.key];
        var s = v == null ? "" : String(v);
        return "<td title=\"" + esc(s) + "\">" + esc(s) + "</td>";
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
  function populateSelects() {
    var ds = state.dataset;
    if (!ds) return;
    var xSel = $("xCol"), ySel = $("yCol");
    var prevX = xSel.value, prevY = ySel.value;
    xSel.innerHTML = "";
    ySel.innerHTML = "";
    ds.columns.forEach(function (c) {
      var t = TYPE_NAMES[c.type] || ["文本", ""];
      xSel.appendChild(makeOpt(c.key, c.name + "（" + t[0] + "）"));
      ySel.appendChild(makeOpt(c.key, c.name + "（" + t[0] + "）"));
    });
    if (prevX && hasOption(xSel, prevX)) xSel.value = prevX;
    if (prevY && hasOption(ySel, prevY)) ySel.value = prevY;
  }

  function makeOpt(value, text) {
    var o = document.createElement("option");
    o.value = value;
    o.textContent = text;
    return o;
  }
  function hasOption(sel, value) {
    for (var i = 0; i < sel.options.length; i++) if (sel.options[i].value === value) return true;
    return false;
  }

  function autoRender() {
    var ds = state.dataset;
    if (!ds) return;
    var pick = Viz.analyze.autoPick(ds);
    if (pick.xKey) $("xCol").value = pick.xKey;
    if (pick.yKey) $("yCol").value = pick.yKey;
    renderChart();
  }

  // ---------- 出图 ----------
  function renderChart() {
    var ds = state.dataset;
    var xKey = $("xCol").value, yKey = $("yCol").value;
    var hint = $("chartHint");
    if (!ds || !xKey || !yKey) return;
    try {
      var spec = Viz.charts.buildSpec(ds, {
        xKey: xKey, yKey: yKey,
        agg: $("agg").value,
        chartType: $("chartType").value,
      });
      state.chart = Viz.charts.render($("chart"), spec);
      $("chartTitle").textContent = spec.title;
      hint.style.display = "none";
      $("exportPng").disabled = false;
      $("exportCsv").disabled = false;
      $("exportJson").disabled = false;
    } catch (err) {
      hint.style.display = "flex";
      hint.textContent = "无法生成图表：" + err.message;
    }
  }

  // ---------- 导出 ----------
  function exportPng() {
    if (!state.chart) return;
    try { Viz.export.exportChartPng(state.chart, baseName(state.dataset.name) + "_图表"); }
    catch (e) { showError("导出图片失败", e.message); }
  }
  function exportCsv() {
    if (!state.dataset) return;
    try { Viz.export.exportCsv(state.dataset, baseName(state.dataset.name)); }
    catch (e) { showError("导出 CSV 失败", e.message); }
  }
  function exportJson() {
    if (!state.dataset) return;
    try { Viz.export.exportJson(state.dataset, baseName(state.dataset.name)); }
    catch (e) { showError("导出 JSON 失败", e.message); }
  }

  // ---------- 绑定事件 ----------
  function bind() {
    var drop = $("drop");
    drop.addEventListener("click", function () { $("file").click(); });
    drop.addEventListener("dragover", function (e) { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", function () { drop.classList.remove("over"); });
    drop.addEventListener("drop", function (e) {
      e.preventDefault();
      drop.classList.remove("over");
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      loadFile(f);
    });

    $("file").addEventListener("change", function (e) {
      loadFile(e.target.files && e.target.files[0]);
      e.target.value = "";
    });

    $("reparse").addEventListener("click", reparse);
    $("encoding").addEventListener("change", reparse);

    $("xCol").addEventListener("change", function () { renderChart(); logEvent("columnPick", $("xCol").value); });
    $("yCol").addEventListener("change", function () { renderChart(); logEvent("columnPick", $("yCol").value); });
    $("agg").addEventListener("change", renderChart);
    $("chartType").addEventListener("change", function () { renderChart(); logEvent("chartChoice", $("chartType").value); });

    $("exportPng").addEventListener("click", exportPng);
    $("exportCsv").addEventListener("click", exportCsv);
    $("exportJson").addEventListener("click", exportJson);

    $("prevPage").addEventListener("click", function () { state.page--; renderPreview(); });
    $("nextPage").addEventListener("click", function () { state.page++; renderPreview(); });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bind);
  } else {
    bind();
  }
})(typeof self !== "undefined" ? self : globalThis);
