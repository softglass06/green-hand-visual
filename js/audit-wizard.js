/* Two-step, non-destructive import. Nothing enters the workspace until commit. */
(function (root) {
  "use strict";
  const V = root.Viz, A = V.audit, R = V.reconcile, F = V.auditFiles;
  const { icon, esc, notice, dialog } = V.ui;

  function mapReply(old, next) {
    const byName = key => next.columns.find(c => R.norm(c.name) === R.norm(R.field(old.b, key)))?.key || "";
    return { ...old.cfg, replyKey: byName(old.cfg.replyKey), replyCheck: old.cfg.replyCheck ? byName(old.cfg.replyCheck) : "",
      required: old.cfg.required.map(byName).filter(Boolean) };
  }
  function open(mode) {
    const rules = mode === "rules", update = mode === "update", prior = A.state.current;
    const tables = V.app.workspace().items.filter(t => t.kind === "table" && t.raw);
    const sources = [{}, {}];
    if (rules || update) sources[0].ds = prior.a;
    if (rules) sources[1].ds = prior.b;
    if (update && prior.b.meta?.filenameIndex) sources[1].fileMode = true;
    if (mode === "pool") tables.slice(0, 2).forEach((t, i) => { sources[i].ds = t.raw; });
    let step = rules ? 2 : 1, cfg, warned = false, working = false;
    const name = rules ? "核对设置" : update ? "更新回收表" : "新建核对";
    const title = rules ? prior.title : update ? prior.title.replace(/ · 第(\d+)轮$/, "") +
      " · 第" + (Number(prior.title.match(/ · 第(\d+)轮$/)?.[1] || 1) + 1) + "轮" : "";
    const dlg = dialog(name, '<div class="steps-label"></div><label class="field">任务名称<input id="taskName" type="text" maxlength="80" value="' +
      esc(title) + '" placeholder="例如：社会实践报告收集"></label><div id="wizardContent"></div>',
      '<button data-close>取消</button><button id="wizardBack">上一步</button><button class="primary" id="wizardNext"></button>',
      { className: "wizard", backdrop: false });
    const find = s => dlg.querySelector(s), content = find("#wizardContent");
    const next = find("#wizardNext"), back = find("#wizardBack");
    const taskName = find("#taskName");

    function heading() {
      find(".steps-label").innerHTML = rules ? "" : '<span class="' + (step === 1 ? "active" : "complete") +
        '"><b>' + (step === 1 ? "1" : icon("check", 15)) + '</b>选择表格</span><i></i><span class="' + (step === 2 ? "active" : "") + '"><b>2</b>确认核对规则</span>';
      back.hidden = rules || step === 1;
      next.textContent = step === 1 ? "下一步" : rules ? "另存为新任务" : update ? "核对并比较" : "开始核对";
      next.disabled = false;
      dlg.error("");
    }
    function picker(i) {
      const item = sources[i], ds = item.ds, locked = update && i === 0;
      const file = item.file;
      const top = '<div class="sheet-pick" data-pick="' + i + '"><div class="slot-label"><h3>' +
        (i ? item.fileMode ? "已收文件" : "回收表" : "应交名单") + "</h3>" +
        (i ? '<button class="text-link" data-mode>' + (item.fileMode ? "改用回收表" : "按文件名核对") + "</button>" : "") + "</div>";
      if (item.fileMode) return top + '<small>按文件名中的编号和姓名识别归属</small>' +
        '<button class="file-slot' + (item.entries ? " filled" : "") + '" data-entries>' + icon("folder", 25) +
        "<b>" + (item.entries ? "已选 " + item.entries.length + " 份文件" : "点击选择多个文件或拖入") +
        "</b><small>" + (item.entries ? "点击重新选择" : "例　202501001_林知夏.pdf") +
        '</small></button><input type="file" data-files multiple hidden>' +
        ("webkitdirectory" in document.createElement("input") ?
          '<button class="text-link pick-folder" data-folder>' + icon("folder", 15) + '也可选整个文件夹</button><input type="file" webkitdirectory multiple hidden>' : "") +
        (item.error ? '<p class="slot-error" role="alert">' + esc(item.error) + "</p>" : "") + "</div>";
      return top + "<small>" +
        (i ? "实际收到的填表、签到或提交记录" : "需要逐一核对的人员或项目") + "</small>" +
        '<button class="file-slot' + (ds ? " filled" : "") + '" data-browse' + (locked || item.loading ? " disabled" : "") + ">" +
        icon(item.loading ? "refresh" : ds ? "table" : "upload", 24) + "<b>" +
        (item.loading ? "正在读取…" : ds ? esc(ds.name) : "点击选择或拖入文件") + "</b><small>" +
        (ds ? ds.rows.length + " 行 · " + ds.columns.length + " 列" + (locked ? " · 沿用上轮" : " · 点击更换") : "Excel / CSV / TSV") +
        '</small></button><input type="file" accept=".xls,.xlsx,.csv,.tsv" hidden>' +
        (file && file.sheets.length > 1 ? '<select aria-label="选择工作表" data-sheet>' +
          file.sheets.map((s, k) => '<option value="' + k + '"' + (item.sheet === k ? " selected" : "") + ">" + esc(s) + "</option>").join("") + "</select>" : "") +
        (!locked && tables.length ? '<select aria-label="从项目选表" data-pool><option value="">从项目数据源选择…</option>' +
          tables.map((t, k) => '<option value="' + k + '"' + (ds === t.raw ? " selected" : "") + ">" + esc(t.raw.name) +
            (t.raw.meta?.sheetName ? " · " + esc(t.raw.meta.sheetName) : "") + " (" + t.raw.rows.length + " 行)</option>").join("") + "</select>" : "") +
        (item.error ? '<p class="slot-error" role="alert">' + esc(item.error) + "</p>" : "") + "</div>";
    }
    function showSources() {
      heading();
      const byName = sources[1].fileMode;
      content.innerHTML = '<div class="source-slots">' + picker(0) + picker(1) + "</div>" +
        '<div class="picker-notes"><span>' + icon("shield", 16) +
        (byName ? "只取文件名、大小和修改时间，不读取正文或保存路径。" : "仅在本机读取原表，保留重复行和前导零。") + "</span>" +
        (byName ? "" : !update ? '<button class="text-link" data-example>填入示例</button>' :
          prior.a.source === "sample" ? '<button class="text-link" data-round>填入模拟补交表</button>' : "") + "</div>" +
        (byName ? '<p class="muted">' + (update ? "请选择本轮全部文件，包含此前提交的文件。" : "") +
          "请只选择本次收集的材料。编号和姓名建议用空格、短横线或下划线分隔。子文件夹名不参与识别。</p>" :
          update ? '<p class="form-warning">请提供最新的完整回收表，包含先前已交的记录。系统保留上轮任务，并单独比较两轮结果。</p>' :
          '<p class="muted">请将字段名放在首行。两张表可以在同一个 Excel 工作簿里。建议用学号、工号等唯一编号匹配。</p>');
      next.disabled = sources.some(s => s.loading);
    }
    function chooseFiles(files) {
      if (!files?.length) return;
      const item = sources[1] = { fileMode: true };
      try { item.entries = V.auditNames.describe(files); }
      catch (err) { item.error = err.message; }
      showSources();
    }
    function setSheet(i, file, sheet) {
      sources[i] = { file, sheet };
      try { sources[i].ds = file.get(sheet); }
      catch (err) { sources[i].error = err.message; }
    }
    async function upload(i, file) {
      if (!file || update && i === 0) return;
      const src = sources[i] = { loading: true };
      showSources();
      try {
        const book = await F.read(file);
        if (src !== sources[i] || !dlg.open) return;
        const same = sources[0].file;
        const useSecond = i === 1 && same?.name === book.name && book.sheets.length > 1;
        setSheet(i, book, useSecond ? 1 : 0);
        if (i === 0 && book.sheets.length > 1 && !sources[1].ds && !sources[1].loading && !sources[1].fileMode) setSheet(1, book, 1);
        if (!taskName.value.trim() && sources[0].ds) taskName.value = sources[0].ds.name.replace(/\.[^.]+$/, "").slice(0, 65) + "核对";
      } catch (err) { if (src === sources[i]) sources[i] = { error: err.message }; }
      if (dlg.open) showSources();
    }
    function select(ds, key, label, optional) {
      return '<label class="field">' + label + '<select data-field="' + key + '">' +
        (optional || !cfg[key] ? '<option value="">' + (optional || "请选择匹配列") + "</option>" : "") +
        ds.columns.map((c, i) => '<option value="' + esc(c.key) + '"' + (cfg[key] === c.key ? " selected" : "") + ">" +
          (i + 1) + " · " + esc(c.name) + "</option>").join("") + "</select></label>";
    }
    function preview() {
      const a = sources[0].ds;
      warned = false;
      dlg.error(""); next.disabled = false;
      const box = find("#fieldPreview");
      try {
        const item = sources[1];
        if (item.fileMode && (item.ds?.meta?.filenameIndex?.key !== cfg.key || item.ds?.meta?.filenameIndex?.check !== cfg.check))
          item.ds = V.auditNames.toTable(a, item.entries, cfg.key, cfg.check);
        const b = item.ds;
        R.validate(a, b, cfg);
        const keys = new Set(a.rows.map(r => R.norm(r[cfg.key])).filter(Boolean));
        const matches = new Set(b.rows.map(r => R.norm(r[cfg.replyKey])).filter(k => keys.has(k)));
        const diff = a.rows.length - keys.size;
        const wrong = R.role(R.field(a, cfg.key)) === "check" || R.role(R.field(b, cfg.replyKey)) === "check";
        const issues = [];
        if (wrong) issues.push("名称可能重复，建议改用学号或工号");
        if (!matches.size && b.rows.length) issues.push("两侧没有相同编号，请检查是否选错列");
        if (diff) issues.push("名单中 " + diff + " 条为空或重复出现的编号");
        if (!cfg.check) issues.push("仅使用编号将无法发现同号异名");
        if (b.meta?.filenameIndex) {
          const failed = Object.keys(b.meta.filenameIndex.problems).length;
          if (failed) issues.push(failed + " 份为空文件、临时文件或文件名有歧义，不能采纳");
        }
        box.innerHTML = '<b>编号预检</b>　名单中有 ' + keys.size + " 个不同编号，回收表命中 " + matches.size + " 个。" +
          (issues.length ? '<div class="slot-error">' + issues.join("。") + "。</div>" : "");
        if (wrong || (!matches.size && b.rows.length) || !keys.size) {
          box.insertAdjacentHTML("beforeend", '<label class="check"><input type="checkbox" id="confirmFields">已检查以上风险，仍按当前字段核对</label>');
          next.disabled = true;
          find("#confirmFields").onchange = e => { warned = e.target.checked; next.disabled = !warned; };
        }
      } catch (err) { box.textContent = err.message; next.disabled = true; }
    }
    function showConfig(initial) {
      heading();
      const [a, b] = sources.map(s => s.ds);
      const files = b.meta?.filenameIndex;
      cfg = initial || (rules ? { ...prior.cfg, required: [...prior.cfg.required] } : update ? mapReply(prior, b) : R.recommend(a, b));
      if (files && !initial && !rules) {
        cfg = { ...cfg, key: files.key, check: files.check, replyKey: "c0", replyCheck: files.check ? "c1" : "", required: [] };
        if (cfg.key === cfg.group) cfg.group = "";
      }
      if (!rules && !update && b.source === "sample" && R.field(b, "c3") === "报告附件") cfg.required = ["c3"];
      const missing = update && prior.cfg.required.length !== cfg.required.length;
      content.innerHTML = '<div class="mapping"><div><h3>应交名单 <small>' + a.rows.length + " 行</small></h3>" +
        select(a, "key", "匹配编号") + select(a, "check", "辅助核验", "不核验") + "</div>" +
        (files ? '<div class="file-rules"><h3>已收文件 <small>' + b.rows.length + ' 份</small></h3><p>按左侧字段在文件名中查找完整值。重名、重交、姓名不符和空文件需要复核。</p><p>文件内容和格式是否合格需另行检查。</p></div>' :
          '<div><h3>回收表 <small>' + b.rows.length + " 行</small></h3>" +
          select(b, "replyKey", "匹配编号") + select(b, "replyCheck", "辅助核验", "不核验") + "</div>") + "</div>" +
        select(a, "group", "按名单字段分组", "不分组") +
        (files ? "" : '<fieldset class="required-fields"><legend>回收表必填项 <small>选填，任一缺失会转入待复核</small></legend>' +
        b.columns.map(c => '<label><input type="checkbox" data-require="' + esc(c.key) + '"' + (cfg.required.includes(c.key) ? " checked" : "") + ">" +
          esc(c.name) + "</label>").join("") + "</fieldset>") +
        (missing ? '<p class="form-warning">有上轮必填列在新表中未找到，请重新选择。</p>' : "") +
        '<div id="fieldPreview" role="status"></div>' +
        (files ? "" : V.backend.linkage ? '<label class="check near-toggle"><input type="checkbox" id="nearToggle" checked>对未匹配记录做本机近似排查，仅提示候选，不自动采纳</label>' :
          '<p class="muted">离线模式会检查同名和编号格式差异。使用桌面版还可排查两个字段都填错的情况。</p>') +
        (update && !files && !prior.b.meta?.filenameIndex && A.state.result.flow.manual ?
          '<label class="check near-toggle"><input type="checkbox" id="carryToggle">沿用上轮对相同编号的采纳决定</label>' +
          '<p class="muted">仅在核对规则、列名、该编号的所有记录都保持不变，且能唯一定位原记录时沿用。同名、近似、确认未交等情况须重新核实。</p>' : "") +
        (rules ? '<p class="muted">原任务和人工复核记录会保留。另存后按所选规则重新计算。</p>' : "");
      if (update) {
        for (const f of ["key", "check", "group"]) find('[data-field="' + f + '"]').disabled = true;
      }
      if (files && !sources[1].fileMode) {
        for (const f of ["key", "check"]) find('[data-field="' + f + '"]').disabled = true;
      }
      preview();
      find(".surface-content").scrollTop = 0;
    }
    async function commit() {
      if (working || next.disabled || (find("#confirmFields") && !warned)) return;
      const [a, b] = sources.map(s => s.ds);
      const titleBase = taskName.value.trim() || a.name.replace(/\.[^.]+$/, "").slice(0, 65) + "核对";
      const name = rules && titleBase === prior.title ? titleBase + " · 副本" : titleBase;
      let suggestions, stats, fallback;
      const initial = next.textContent;
      working = true;
      next.textContent = "正在核对…"; next.disabled = true;
      back.disabled = true;
      content.inert = true;
      try {
        const ctx = R.prepare(a, b, cfg);
        if (find("#nearToggle")?.checked && cfg.check) {
          const data = R.nearInput(ctx);
          if (data.left.length && data.right.length) {
            try {
              const res = await V.backend.linkage(data);
              suggestions = res.matches; stats = res.stats;
            } catch (err) { fallback = err.message; }
          }
        }
        if (!dlg.open) return;
        A.create({ a, b, title: name, cfg, suggestions, stats, prepared: ctx, carry: !!find("#carryToggle")?.checked,
          prior: update ? prior : null, demoSource: a.source === "sample" || b.source === "sample" });
        dlg.close();
        if (fallback) notice("基础核对已完成，近似排查未运行", fallback, "error");
        else if (stats?.limited || stats?.skipped || stats?.crowded) notice("已完成基础核对", "近似排查跳过了部分过短、过长或候选过多的记录，仍需人工核实。");
        else notice(update ? "已生成新一轮结果" : "核对完成", update && find("#carryToggle")?.checked ?
          "本轮沿用 " + A.state.result.flow.carried + " 条人工采纳记录，其余记录按新表核对。" :
          b.meta?.filenameIndex ? "已生成文件清单，文件内容和路径未保存。" : "两张原表都已保留，可在数据管理中查看。", "success");
      } catch (err) {
        working = false; back.disabled = false; next.disabled = false; next.textContent = initial;
        content.inert = false; dlg.error(err.message);
      }
    }
    content.addEventListener("click", e => {
      const pick = e.target.closest("[data-pick]");
      if (e.target.closest("[data-mode]")) { sources[1] = { fileMode: !sources[1].fileMode }; showSources(); return; }
      if (e.target.closest("[data-entries]")) pick.querySelector("[data-files]").click();
      if (e.target.closest("[data-folder]")) pick.querySelector("[webkitdirectory]").click();
      if (pick && e.target.closest("[data-browse]")) pick.querySelector("input").click();
      if (e.target.closest("[data-round]")) {
        sources[1] = { ds: F.sampleUpdate() };
        showSources();
      }
      if (e.target.closest("[data-example]")) {
        const sample = F.sample();
        sources[0] = { ds: sample.a }; sources[1] = { ds: sample.b };
        taskName.value = sample.title;
        showSources();
      }
    });
    content.addEventListener("change", e => {
      const el = e.target, pick = el.closest("[data-pick]");
      if (pick) {
        const i = +pick.dataset.pick;
        if (el.type === "file" && i && sources[1].fileMode) return chooseFiles(el.files);
        if (el.type === "file") upload(i, el.files[0]);
        if (el.hasAttribute("data-pool")) { sources[i] = el.value === "" ? {} : { ds: tables[+el.value].raw }; showSources(); }
        if (el.hasAttribute("data-sheet")) { setSheet(i, sources[i].file, +el.value); showSources(); }
      } else if (el.dataset.field) {
        cfg[el.dataset.field] = el.value;
        if (sources[1].fileMode) { cfg.replyCheck = cfg.check ? "c1" : ""; preview(); return; }
        if (!el.value && ["check", "replyCheck"].includes(el.dataset.field) && !update) {
          cfg.check = cfg.replyCheck = "";
          find('[data-field="check"]').value = find('[data-field="replyCheck"]').value = "";
        }
        preview();
      } else if (el.dataset.require) {
        cfg.required = Array.from(content.querySelectorAll("[data-require]:checked"), cb => cb.dataset.require);
        preview();
      }
    });
    for (const type of ["dragover", "dragleave", "drop"]) {
      content.addEventListener(type, e => {
        e.preventDefault();
        const pick = e.target.closest("[data-pick]");
        if (!pick) return;
        pick.classList.toggle("over", type === "dragover");
        if (type === "drop") {
          const files = e.dataTransfer.files;
          if (sources[1].fileMode && +pick.dataset.pick === 1) {
            if (Array.from(e.dataTransfer.items).some(item => item.webkitGetAsEntry?.()?.isDirectory))
              dlg.error("请点“也可选整个文件夹”读取文件夹中的文件。");
            else chooseFiles(files);
          } else if (files.length === 2 && !update && !sources[1].fileMode) { upload(0, files[0]); upload(1, files[1]); }
          else if (files.length === 1) upload(+pick.dataset.pick, files[0]);
          else dlg.error("请分别选择两张表格。");
        }
      });
    }
    next.onclick = () => {
      if (step === 2) return commit();
      if (sources[1].fileMode) {
        const a = sources[0].ds, entries = sources[1].entries;
        if (!a?.rows.length || !entries) return dlg.error("请选择有效的应交名单和需要核对的文件。");
        const initial = update ? { ...prior.cfg, replyKey: "c0", replyCheck: prior.cfg.check ? "c1" : "", required: [] } : R.rosterDefaults(a);
        try { sources[1].ds = V.auditNames.toTable(a, entries, initial.key, initial.check); }
        catch (err) { return dlg.error(err.message); }
        step = 2;
        showConfig(initial);
        return;
      }
      const [a, b] = sources.map(s => s.ds);
      if (!a || !b) return dlg.error("请同时选择应交名单和回收表。");
      if (!a.rows.length) return dlg.error("应交名单只有表头，请至少提供一条记录。");
      if (a === b || (a.name === b.name && sources[0].file && sources[1].file &&
        sources[0].sheet === sources[1].sheet && a.rows.length === b.rows.length && JSON.stringify(a.rows) === JSON.stringify(b.rows)))
        return dlg.error("两侧选中了同一张表，请选择不同的文件或工作表。");
      if (!taskName.value.trim()) taskName.value = a.name.replace(/\.[^.]+$/, "").slice(0, 65) + "核对";
      step = 2;
      showConfig();
    };
    back.onclick = () => { step = 1; showSources(); };
    if (rules) showConfig(); else showSources();
  }
  V.auditWizard = { open };
})(window);
