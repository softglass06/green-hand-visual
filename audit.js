/* 核对任务与项目的衔接。项目中只存来源引用、规则、复核选择与上轮状态。 */
(function (root) {
  "use strict";
  const V = root.Viz, R = V.reconcile, F = V.auditFiles;
  const { $, esc, icon, notice, dialog } = V.ui;
  const demo = F.sample();
  const state = { tasks: [], current: null, masked: false, filter: null };
  const all = () => state.tasks.concat(demo);
  const byId = id => all().find(t => t.id === id);
  const reset = () => state.filter = { status: "all", group: "", query: "", reason: "", sort: "list", page: 1 };
  function refresh() {
    const t = state.current;
    state.result = R.resolve(state.ctx, t.decisions, t.suggestions);
    state.delta = R.changes(state.result, t.previous);
    const c = state.result.counts;
    $("briefName").textContent = t.title + (t.demo || t.demoSource ? " · 示例数据" : "");
    $("briefStatus").textContent = "已核验 " + c.ok + " / " + c.total + "　·　未匹配 " + c.missing + "　·　待复核 " + c.review;
    V.auditView.render();
  }
  function taskList() {
    $("taskList").innerHTML = all().map(t =>
      '<button data-task="' + esc(t.id) + '" title="' + esc(t.title) + '"' + (t === state.current ? ' class="chosen"' : "") +
      '><span class="task-dot"></span><span>' + esc(t.title) + "</span>" +
      (t.demo || t.demoSource ? "<small>示例</small>" : "") + "</button>").join("");
  }
  function select(t, navigate = true, prepared) {
    if (!t) return;
    state.ctx = prepared || R.prepare(t.a, t.b, t.cfg);
    state.current = t;
    if (navigate && !t.demo) V.pool.setActive(V.app.workspace(), t.aId);
    reset();
    refresh();
    taskList();
    if (navigate) V.shell.go("audit");
    if (navigate) V.app.renderPool();
  }
  function create({ a, b, title, cfg, suggestions, stats, prior, demoSource, prepared, carry }) {
    const ctx = prepared || R.prepare(a, b, cfg);
    if (prior && (prior !== state.current || prior.a !== a)) throw new Error("上轮任务已切换，请重新选择要更新的任务。");
    const decisions = carry && prior ? R.carryDecisions(state.ctx, state.result, ctx) : {};
    const ws = V.app.workspace();
    function link(ds) {
      const saved = ws.items.find(it => it.raw === ds);
      return (saved || V.app.addRawTable(ds)).id;
    }
    const task = {
      id: V.pool.uid("task"), title, aId: link(a), bId: link(b), a, b, cfg, decisions,
      suggestions: suggestions || {}, stats, demoSource: !!demoSource,
      previous: prior && prior.a === a ? state.result.rows.map(r => r.status) : null,
    };
    state.tasks.unshift(task);
    select(task, true, ctx);
  }
  function decide(i, decision) {
    const task = state.current;
    if (decision) task.decisions[i] = decision;
    else delete task.decisions[i];
    refresh();
    notice(decision ? "已更新核对结果" : "已撤销人工复核",
      decision ? "原始表格未修改。可从详情撤销，保存项目后可继续复核。" : "已恢复按原规则计算的结果。", "success");
  }
  function snapshot() {
    const tasks = state.tasks.map(t => ({
      id: t.id, title: t.title, aId: t.aId, bId: t.bId, cfg: t.cfg, decisions: t.decisions,
      previous: t.previous, suggestions: t.suggestions, stats: t.stats, demoSource: t.demoSource,
    }));
    return { tasks, active: state.current.id, demoDecisions: demo.decisions, masked: state.masked };
  }
  function restore(data) {
    state.tasks = [];
    state.masked = !!data?.masked;
    demo.decisions = data?.demoDecisions || {};
    let skipped = 0;
    for (const t of Array.isArray(data?.tasks) ? data.tasks : []) {
      try {
        const ws = V.app.workspace();
        const a = V.pool.getItem(ws, t.aId)?.raw, b = V.pool.getItem(ws, t.bId)?.raw;
        R.validate(a, b, t.cfg);
        if (typeof t.id !== "string" || byId(t.id) || typeof t.title !== "string") throw new Error();
        state.tasks.push({ ...t, demo: false, a, b, decisions: t.decisions && typeof t.decisions === "object" ? t.decisions : {} });
      } catch (_) { skipped++; }
    }
    select(byId(data?.active) || state.tasks[0] || demo, false);
    if (skipped) notice("有 " + skipped + " 个核对任务缺少数据或规则", "已保留可读取的原表，请重新核对。", "error");
  }
  const related = id => state.tasks.filter(t => id === t.aId || id === t.bId);
  function unlink(id) {
    state.tasks = state.tasks.filter(t => id !== t.aId && id !== t.bId);
    if (!byId(state.current.id)) select(state.tasks[0] || demo, false);
    else taskList();
  }

  function manage() {
    const dlg = dialog("管理核对任务", '<p class="muted">删除任务只移除核对规则和复核结果，原始表格仍保留在数据管理中。</p>' +
      '<div class="task-rows">' + all().map(t =>
        '<div><button class="text-link" data-open="' + esc(t.id) + '">' + esc(t.title) + '</button>' +
        '<button class="ghost" data-remove="' + esc(t.id) + '">' + (t.demo ? "重置示例" : "删除") + "</button></div>").join("") +
      "</div>", '<button data-close>完成</button>');
    dlg.addEventListener("click", async e => {
      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.dataset.open) { dlg.close(); select(byId(btn.dataset.open)); }
      if (btn.dataset.remove) {
        const task = byId(btn.dataset.remove);
        if (!(await V.ui.confirm(task.demo ? "重置示例？" : "删除任务？", "将丢弃「" + task.title + "」的人工复核结果。", task.demo ? "重置" : "删除", true))) return;
        if (task.demo) demo.decisions = {};
        else state.tasks.splice(state.tasks.indexOf(task), 1);
        if (task === state.current) select(task.demo ? demo : state.tasks[0] || demo, false);
        else taskList();
        dlg.close();
        notice(task.demo ? "已恢复示例" : "已删除任务", "", "success");
      }
    });
  }

  function present() {
    const t = state.current;
    V.app.openStage(V.auditBoard.generate(state.result, t.demo || t.demoSource, state.delta));
  }
  function downloadSummary() {
    const t = state.current;
    const html = F.summary(state.result, t.demo || t.demoSource, state.delta);
    V.export.saveFile("名单核对进度简报.html", new Blob([html], { type: "text/html;charset=utf-8" }));
  }
  function exportDialog() {
    const { current: t, ctx, result } = state;
    const follow = V.auditView.filtered().filter(r => ["missing", "review"].includes(r.status));
    const choices = [
      ["stage", "board", "打开进度大屏", "投屏 · 仅展示汇总数字和组号，支持全屏和轮播。"],
      ["summary", "export", "汇总简报", "HTML · 省略姓名、编号和备注，使用组号。可离线打开或打印。"],
      ["follow", "list", "跟进清单（" + follow.length + " 条）", "Excel · 当前筛选下未匹配和待复核的记录，保留姓名、编号及复核备注。"],
      ["all", "table", "完整核对结果", "Excel · 全部进度、分状态明细、每条回收记录的去向和核对条件，共 7 张工作表。"],
    ];
    const dlg = dialog("导出核对结果", '<div class="export-choices">' +
      choices.map(([kind, ico, name, desc]) =>
        '<button data-kind="' + kind + '"' + (kind === "follow" && !follow.length ? " disabled" : "") + '>' + icon(ico, 22) +
        "<span><b>" + name + "</b><small>" + desc + "</small></span>" + icon("right", 16) + "</button>").join("") +
      '</div><p class="privacy-note">' + icon("lock", 16) + "Excel 含原始身份字段，屏幕打码不会改变文件。仅向经授权的人员提供。</p>",
      '<button data-close>取消</button>');
    dlg.addEventListener("click", e => {
      const btn = e.target.closest("[data-kind]");
      if (!btn) return;
      const kind = btn.dataset.kind;
      try {
        if (kind === "stage") { dlg.close(); present(); return; }
        if (kind === "summary") downloadSummary();
        else F.downloadBook(F.workbook(t, ctx, result, kind === "follow" ? follow : null), t.title + (kind === "follow" ? "_跟进清单" : "_核对结果"));
        dlg.close();
        notice("已生成导出文件", "请在下载位置查看。", "success");
      } catch (err) { dlg.error(err.message); }
    });
  }
  function downloadDemo() {
    try {
      F.downloadBook(F.sampleBook(), "数览_模拟核对源表");
      notice("已生成示例工作簿", "内含应交名单和回收记录。新建核对时选取这个工作簿即可体验。", "success");
    } catch (err) { notice("生成示例失败", err.message, "error"); }
  }
  function init() {
    select(demo, false);
    $("taskList").onclick = e => select(byId(e.target.closest("button")?.dataset.task));
    $("taskManage").onclick = manage;
    $("sampleFiles").onclick = downloadDemo;
    $("briefPresent").onclick = present;
    $("briefDownload").onclick = () => {
      try { downloadSummary(); notice("已生成汇总简报", "请在下载位置查看。", "success"); }
      catch (err) { notice("简报生成失败", err.message, "error"); }
    };
    $("newTask").onclick = () => { V.shell.closeSide(); V.auditWizard.open("new"); };
    $("mobileNew").onclick = () => $("newTask").click();
    $("startFromPool").onclick = () => V.auditWizard.open("pool");
    V.auditView.bind();
  }
  V.audit = { state, init, select, create, decide, refresh, snapshot, restore, related, unlink, exportDialog, downloadDemo,
    reset, downloadSummary, present };
})(window);
