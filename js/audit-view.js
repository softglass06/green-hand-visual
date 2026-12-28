/* Interactive, keyboard-accessible progress and record list. */
(function (root) {
  "use strict";
  const V = root.Viz, R = V.reconcile, A = V.audit, S = A.state;
  const { $, esc, icon, dialog } = V.ui;
  const { pct } = V.auditFiles;
  const pageSize = 10;
  const colors = ["ok", "missing", "review"];
  const statusLabel = { all: "全部", ...R.labels, open: "待处理", changed: "本轮变化" };
  const fmt = v => Number(v).toLocaleString("zh-CN");
  const unit = () => R.role(R.field(S.ctx.a, S.ctx.cfg.key)) === "key" &&
    /学号|工号|会员|人员|学生|职工|报名/.test(R.field(S.ctx.a, S.ctx.cfg.key)) &&
    S.ctx.masters.size === S.ctx.a.rows.length ? "人" : "条";
  const groupLabel = () => R.field(S.ctx.a, S.ctx.cfg.group) || "分组";
  const groupName = (g, index) => S.masked ? "第 " + (index + 1) + " 组" : g.name;
  const display = (s, id) => {
    const t = String(s || "—");
    if (!S.masked || t === "—" || t === "（空）") return t;
    return id ? (t.length < 6 ? "••••" : "••••" + t.slice(-3)) : (t.length > 1 ? t[0] + "**" : "**");
  };

  function header() {
    const t = S.current, cfg = t.cfg;
    const source = ds => t.a.name === t.b.name && ds.meta?.sheetName ? ds.meta.sheetName : ds.name;
    return '<div class="audit-header"><div class="task-title"><div><h1>' + esc(t.title) + "</h1>" +
      (t.demo || t.demoSource ? '<span class="sample-flag">示例数据</span>' : "") +
      '</div><div class="source-pair"><button data-action="rules" aria-label="查看核对设置">' +
      icon("table", 15) + '<span>' + esc(source(t.a)) + "</span>" + icon("swap", 15) + '<span>' + esc(source(t.b)) +
      '</span></button><span class="vline"></span><button data-action="rules" title="按' + esc(R.field(t.a, cfg.key)) + '匹配">' +
      icon("settings", 15) + "核对设置</button></div></div>" +
      '<div class="audit-actions"><button data-action="update">' + icon("refresh", 16) + (t.b.meta?.filenameIndex ? "更新已收文件" : "更新回收表") + "</button>" +
      '<button class="primary" data-action="export">' + icon("export", 17) + "导出结果" + icon("down", 14) + "</button></div></div>";
  }

  function overview() {
    const c = S.result.counts, n = c.total, single = colors.filter(k => c[k] > 0).length === 1;
    let off = 0;
    const ring = colors.map(k => {
      if (!c[k]) return "";
      const len = 100 * c[k] / n;
      const gap = single ? 0 : Math.min(0.7, len * .25);
      const path = '<circle class="arc ' + k + '" cx="85" cy="85" r="72" pathLength="100" stroke-dasharray="' +
        (len - gap) + ' ' + (100 - len + gap) + '" stroke-dashoffset="' + (-off - gap / 2) + '" data-status="' + k +
        '"><title>' + R.labels[k] + " " + fmt(c[k]) + " · " + pct(c[k], n) + "</title></circle>";
      off += len;
      return path;
    }).join("");
    return '<section class="panel overall"><div class="panel-head"><h2>核对概览' +
      '<button class="icon-btn" data-action="method" aria-label="统计口径" title="统计口径">' + icon("info", 16) +
      '</button></h2><button class="text-link explain-count" data-action="explain">计算过程' + icon("right", 14) + "</button></div>" +
      '<div class="overall-body"><div class="ring"><svg viewBox="0 0 170 170" role="img" aria-label="核验率 ' +
      pct(c.ok, n) + '"><g transform="rotate(-90 85 85)" fill="none" stroke-width="20">' + ring + "</g></svg>" +
      '<div class="ring-text"><b>' + pct(c.ok, n).slice(0, -1) + '<small>%</small></b><span>核验率</span></div></div>' +
      '<div class="legend"><div class="expected">应交 <b>' + fmt(n) + "</b> " + unit() + "　回收 <b>" +
      fmt(S.result.flow.received) + "</b> 条</div>" + colors.map(k => '<button data-status="' + k + '" class="' + k +
      '"><i class="dot"></i><span>' + R.labels[k] + "</span><strong>" + fmt(c[k]) + "</strong><small>" +
      pct(c[k], n) + "</small></button>").join("") + "</div></div></section>";
  }

  function groups() {
    const arr = S.result.groups.map((g, index) => ({ ...g, index }));
    if (S.filter.sort === "rate") arr.sort((a, b) => a.ok / a.total - b.ok / b.total);
    if (S.filter.sort === "open") arr.sort((a, b) => b.total - b.ok - a.total + a.ok);
    const page = S.filter.groupPage || 0;
    const size = 60;
    const pager = arr.length > size ? '<div class="group-pager"><button data-shift="-1" aria-label="上一批分组"' +
      (!page ? " disabled" : "") + ">" + icon("left",14) + "</button>" +
      (page * size + 1) + "–" + Math.min(page * size + size, arr.length) + " / " + fmt(arr.length) +
      '<button data-shift="1" aria-label="下一批分组"' + ((page + 1) * size >= arr.length ? " disabled" : "") +
      ">" + icon("right",14) + "</button></div>" : "";
    const rows = arr.slice(page * size, (page + 1) * size).map(g => {
      const text = groupName(g, g.index);
      const title = text + " · 应交 " + g.total + " · 已核验 " + g.ok + " · 未匹配 " + g.missing + " · 待复核 " + g.review;
      return '<button class="group-row" data-group="' + g.index + '" title="' + esc(title) + '" aria-label="' + esc(title) +
        '" aria-pressed="' + (g.name === S.filter.group) + '"><span>' + esc(text) + '</span><span class="track">' +
        colors.map(k => g[k] ? '<span class="' + k + '" style="flex:' + g[k] + '"></span>' : "").join("") +
        '</span><span class="g-count"><b>' + fmt(g.ok) + "</b> / " + fmt(g.total) + "</span><strong>" +
        pct(g.ok, g.total) + "</strong></button>";
    }).join("");
    return '<section class="panel by-group"><div class="panel-head"><h2>' + esc(groupLabel()) +
      '进度</h2><label class="sort-label">' + icon("sort", 16) +
      '<select id="groupSort" aria-label="进度排序">' +
      [["list", "名单顺序"], ["rate", "核验率从低到高"], ["open", "待处理最多"]].map(([k, text]) =>
        '<option value="' + k + '"' + (S.filter.sort === k ? " selected" : "") + ">" + text + "</option>").join("") +
      "</select></label></div><div class=\"group-rows\">" + rows + "</div>" + pager + "</section>";
  }

  function insight() {
    const { result, delta } = S, c = result.counts;
    let words, action = "";
    if (delta) {
      words = "与上轮相比，新增核验 <b>" + delta.gained + "</b> " + unit() +
        "，转回待处理 <b>" + delta.lost + "</b> " + unit() + "。共 " + delta.rows.size + " 条状态发生变化。";
      if (result.flow.carried) words += "已沿用 " + result.flow.carried + " 条人工采纳记录。";
      if (delta.rows.size) action = '<button data-status="changed">查看变化' + icon("arrow", 16) + "</button>";
    } else if (c.ok === c.total) {
      words = "应交名单已全部核验。" + (c.extra ? "还有 " + c.extra + " 条回收记录未归属，可继续检查。" : "");
      if (c.extra) action = '<button data-status="extra">检查记录' + icon("arrow", 16) + "</button>";
    } else {
      const open = g => g.total - g.ok;
      const top = result.groups.reduce((g, next) => open(next) > open(g) ? next : g);
      const i = result.groups.indexOf(top);
      words = (result.groups.length > 1 ? "<b>" + esc(groupName(top, i)) + "</b> 待处理最多，" : "") +
        "还有 <b>" + open(top) + "</b> " + unit() + "未核验";
      words += top.review ? "，建议先复核 " + top.review + " 条异常，再提醒未匹配人员。" : "，提醒前请检查编号是否填错。";
      action = '<button data-follow="' + i + '">查看名单' + icon("arrow", 16) + "</button>";
    }
    return '<div class="audit-insight">' + icon("sparkle", 18) + "<span>" + words + "</span>" + action + "</div>";
  }

  function listing() {
    const { cfg, a } = S.ctx;
    const what = cfg.check ? R.field(a, cfg.check) + "或" + R.field(a, cfg.key) : R.field(a, cfg.key);
    return '<section class="panel records" id="records"><div class="records-head"><h2>核对明细' +
      '<button class="icon-btn" aria-pressed="' + S.masked + '" data-action="mask" title="' + (S.masked ? "显示完整信息" : "姓名和编号打码") +
      '" aria-label="名单打码">' + icon(S.masked ? "hidden" : "eye", 17) + "</button></h2>" +
      '<div class="record-tools"><label class="search-box">' + icon("search", 16) +
      '<input type="search" aria-label="搜索名单" placeholder="搜索' + esc(what) + '" id="auditSearch" value="' + esc(S.filter.query) + '"></label>' +
      (cfg.group && S.result.groups.length > 500 ? '<button id="findGroup" data-action="findGroup">筛选分组</button>' :
       cfg.group ? '<select id="groupSelect" aria-label="按组筛选"><option value="">全部' + esc(groupLabel()) + "</option>" +
        S.result.groups.map((g, i) => '<option value="' + i + '"' + (S.filter.group === g.name ? " selected" : "") + ">" +
          esc(groupName(g, i)) + "</option>").join("") + "</select>" : "") + "</div></div>" +
      '<div id="statusTabs" class="status-tabs"></div><div id="auditRows"></div></section>';
  }
  function filtered(options) {
    const { status, group, query, reason } = options || S.filter;
    const q = R.norm(query);
    const source = status === "extra" ? S.result.extras : S.result.rows;
    return source.filter(r =>
      (!group || r.group === group) &&
      (!reason || r.reason === reason) &&
      (status === "all" || status === r.status || (status === "open" && r.status !== "ok") ||
        (status === "changed" && S.delta?.rows.has(r.i))) &&
      (!q || R.norm(r.name).includes(q) || r.key.includes(q) ||
        (status === "extra" && !S.masked && S.ctx.b.meta?.filenameIndex && R.norm(S.ctx.b.rows[r.j].c2).includes(q))));
  }
  function badge(k) {
    return '<span class="status-badge ' + k + '"><i class="dot"></i>' + esc(R.labels[k]) + "</span>";
  }
  function renderRows() {
    const { result, filter: f, ctx } = S, c = result.counts;
    const extra = f.status === "extra", cfg = ctx.cfg;
    const tabs = ["all", "missing", "review", "ok", "extra"];
    if (f.status === "open") tabs.unshift("open");
    if (S.delta) tabs.push("changed");
    const counts = { ...c, all: c.total, open: c.missing + c.review, changed: S.delta?.rows.size };
    if (f.group || f.query) {
      const matches = filtered({ ...f, status: "all", reason: "" });
      counts.all = matches.length;
      counts.ok = counts.missing = counts.review = counts.changed = 0;
      for (const r of matches) {
        counts[r.status]++;
        if (S.delta?.rows.has(r.i)) counts.changed++;
      }
      counts.open = counts.missing + counts.review;
      if (f.query) counts.extra = filtered({ ...f, group: "", status: "extra", reason: "" }).length;
    }
    $("statusTabs").innerHTML = tabs.map(k =>
      '<button data-status="' + k + '" aria-pressed="' + (f.status === k) + '">' + statusLabel[k] +
      "<span>" + fmt(counts[k]) + "</span></button>").join("");
    if ($("groupSelect")) {
      $("groupSelect").disabled = extra;
      $("groupSelect").value = f.group ? String(result.groups.findIndex(g => g.name === f.group)) : "";
    }
    if ($("findGroup")) {
      $("findGroup").disabled = extra;
      const i = result.groups.findIndex(g => g.name === f.group);
      $("findGroup").textContent = i < 0 ? "筛选分组" : groupName(result.groups[i], i);
    }
    const list = filtered(), total = list.length, pages = Math.max(1, Math.ceil(total / pageSize));
    f.page = Math.max(1, Math.min(f.page, pages));
    const start = (f.page - 1) * pageSize;
    const rows = list.slice(start, start + pageSize);
    const head = [];
    if (cfg.check) head.push(R.field(extra ? ctx.b : ctx.a, extra ? cfg.replyCheck : cfg.check));
    head.push(R.field(extra ? ctx.b : ctx.a, extra ? cfg.replyKey : cfg.key));
    if (cfg.group && !extra) head.push(groupLabel());
    if (extra) head.push(ctx.b.meta?.filenameIndex ? "文件名" : "回收位置");
    if (S.delta && !extra) head.push("上轮状态");
    head.push("核对状态", "核对依据", "操作");
    const body = rows.map(r => {
      const index = extra ? r.j : r.i;
      const raw = (extra ? ctx.b : ctx.a).rows[index];
      const code = String(raw[extra ? cfg.replyKey : cfg.key] ?? "");
      let columns = "";
      if (cfg.check) columns += '<td class="name-cell"><span class="avatar tint' + (index % 5) + '" aria-hidden="true">' +
        esc(S.masked ? "·" : r.name.slice(0, 1)) + "</span>" + esc(display(r.name)) + "</td>";
      columns += '<td class="key-cell">' + esc(display(code, true)) + "</td>";
      if (!extra && cfg.group) columns += '<td class="group-cell">' + esc(S.masked ? "•••" : r.group) + "</td>";
      if (extra) columns += '<td class="group-cell">' + esc(ctx.b.meta?.filenameIndex && !S.masked ? raw.c2 : R.sourceLabel(ctx.b, index)) + "</td>";
      if (S.delta && !extra) columns += '<td class="prev-cell">' + esc(R.labels[S.current.previous[index]] || "—") + "</td>";
      const reason = R.explain(r, ctx);
      return '<tr data-row="' + index + '">' + columns + '<td class="status-cell">' + badge(r.status) +
        '</td><td class="reason-cell" title="' + esc(reason) + '">' + esc(reason) +
        '</td><td><button class="text-link" aria-label="' + esc("查看" + display(r.name) + "详情") + '">' +
        (r.status === "review" ? "复核" : "详情") + icon("right", 14) + "</button></td></tr>";
    }).join("");
    const resetBtn = '<button data-action="reset" class="text-link">重置筛选</button>';
    $("auditRows").innerHTML =
      (extra ? '<div class="filter-note">这些回收记录还未归入名单，包含尚待确认的候选，不计入应交总数。</div>' : "") +
      (f.group || f.query || f.reason || f.status === "open" ? '<div class="filter-note">' +
        (f.reason ? esc(R.reasons[f.reason]) + " · " : "") + "当前筛选共 " + fmt(total) + " 条 " + resetBtn + "</div>" : "") +
      (total ? '<div class="audit-scroll"><table class="result-table' + (cfg.check ? "" : " no-name") + '"><thead><tr>' +
        head.map(h => "<th>" + esc(h) + "</th>").join("") + "</tr></thead><tbody>" + body + "</tbody></table></div>" :
        '<div class="empty-list">' + icon("search", 25) + "<b>没有符合条件的记录</b>" + resetBtn + "</div>") +
      '<div class="audit-pager"><span role="status">共 ' + fmt(total) + " 条" + (total ? "，显示 " + (start + 1) + "–" + (start + rows.length) + " 条" : "") +
      '</span><div><button class="icon-btn" data-step="-1" aria-label="上一页"' + (f.page <= 1 ? " disabled" : "") + ">" +
      icon("left", 15) + "</button><label><input type=\"number\" min=\"1\" max=\"" + pages + '" value="' + f.page +
      '" id="auditPageNum" aria-label="页码"> / ' + pages + '</label><button class="icon-btn" data-step="1" aria-label="下一页"' +
      (f.page >= pages ? " disabled" : "") + ">" + icon("right", 15) + "</button></div></div>";
  }

  function render() {
    $("auditPage").innerHTML = header() + '<div class="audit-charts">' + overview() + groups() + "</div>" + insight() + listing();
    renderRows();
  }
  function filter(status, group, scroll = false, reason = "") {
    const f = S.filter;
    f.reason = reason;
    f.status = status; f.group = status === "extra" ? "" : group; f.page = 1;
    if (scroll) { f.query = ""; $("auditSearch").value = ""; }
    document.querySelectorAll(".group-row").forEach(el => {
      el.setAttribute("aria-pressed", String(f.group === S.result.groups[+el.dataset.group].name));
    });
    renderRows();
    if (scroll && $("records").getBoundingClientRect().top > window.innerHeight * .38)
      $("records").scrollIntoView({ block: "start" });
  }
  function explain() {
    const { flow: f, counts: c } = S.result;
    const subtract = (n, label, desc) => '<div class="calc-line"><b>− ' + fmt(n) + "</b><div><strong>" + label +
      "</strong><p>" + desc + "</p></div></div>";
    const causes = Array.from(f.reasons).sort((a,b) => b[1] - a[1]).map(([k, count]) =>
      '<button data-reason="' + k + '">' + R.reasons[k] + " <b>" + count + "</b>" + icon("right", 14) + "</button>").join("");
    const stats = S.current.stats;
    const dlg = dialog("从回收记录到核验结果", '<div class="calc-panel">' +
      '<div class="calc-total"><span>回收表原始记录</span><b>' + fmt(f.received) + " 条</b></div>" +
      subtract(f.unassigned, "未归属的回收记录", "未对应到名单编号，且尚未被人工采纳。") +
      subtract(f.repeats, "同一编号多交的记录", "已对应到名单的编号每个最多计一次。重交的每条原始记录都可回查。") +
      subtract(f.held, "仍未通过的编号", "与名单编号一致，因信息冲突、缺项、重交待选或人工排除等原因暂未采用。") +
      '<div class="calc-total"><span>核验通过</span><b>' + fmt(f.adopted) + " / " + fmt(c.total) + "　" + pct(c.ok, c.total) + "</b></div></div>" +
      '<p class="muted">按回收行数直接相除会得到 ' + pct(f.received, c.total) + "。核验率只统计已经确认、可一一对应的名单记录。</p>" +
      (causes ? '<h3 class="cause-title">待复核原因 · 按名单行统计</h3><div class="cause-list">' + causes + "</div>" : "") +
      (f.manual ? '<p class="muted">已人工复核 ' + f.manual + " 条" + (f.carried ? "，其中 " + f.carried + " 条沿用上轮决定" : "") + "。</p>" : "") +
      (stats ? '<p class="muted">本机近似排查比较了 ' + fmt(stats.examined) + " 对记录。" +
        (stats.limited || stats.skipped || stats.crowded ? "部分值长度不适用或候选过多，未覆盖全部记录。" : "") + "</p>" : ""),
      '<button data-extra>查看未归属 ' + fmt(c.extra) + '</button><button class="primary" data-close>完成</button>');
    dlg.addEventListener("click", e => {
      const btn = e.target.closest("[data-extra],[data-reason]");
      if (!btn) return;
      dlg.close();
      filter(btn.dataset.reason ? "review" : "extra", "", true, btn.dataset.reason);
    });
  }
  function findGroup() {
    const dlg = dialog("筛选分组", '<label class="field">按分组查找<input type="search" autofocus></label>' +
      '<div class="group-options"></div>', '<button data-clear>全部分组</button><button data-close>取消</button>');
    const input = dlg.querySelector("input"), output = dlg.querySelector(".group-options");
    function draw() {
      const text = R.norm(input.value), names = [];
      for (let i = 0; i < S.result.groups.length && names.length < 60; i++) {
        const g = S.result.groups[i], label = groupName(g, i);
        if (!R.norm(label).includes(text)) continue;
        names.push('<button data-choose="' + i + '">' + esc(label) + '　' + g.ok + " / " + g.total + "</button>");
      }
      output.innerHTML = names.join("") + (names.length === 60 ? '<p class="muted">仅列出前 60 组，请输入更完整的组名。</p>' : names.length ? "" : "未找到分组");
    }
    input.oninput = draw; draw();
    dlg.addEventListener("click", e => {
      const btn = e.target.closest("[data-choose],[data-clear]");
      if (!btn) return;
      dlg.close();
      filter(S.filter.status, S.result.groups[+btn.dataset.choose]?.name || "", false, S.filter.reason);
    });
  }
  function method() {
    dialog("统计口径", '<div class="guide-copy">' +
      "<h3>应交名单是分母</h3><p>每行只计一次。核验率为已核验行数除以应交行数。原表中的重复、空编号不会在核对前自动清除。</p>" +
      "<h3>什么时候会通过？</h3><p>两侧编号均唯一且一致，启用的核验字段一致，所选必填项不为空。系统统一首尾空格、全半角字母数字和英文字母大小写，保留前导零。人工采纳的记录也计入已核验。</p>" +
      "<h3>未匹配不等于未交</h3><p>没有找到对应记录时列入未匹配。重交、字段冲突、编号疑似填错等情况进入待复核。未归属按回收表计数，可能与候选重叠，请勿与应交数相加。</p>" +
      "<h3>附件与文件名</h3><p>表格必填项只检查有无内容。按文件名核对会拦截空文件、疑似临时文件和文件名有歧义的记录，正文是否合格需另行检查。</p></div>",
      '<button class="primary" data-close>知道了</button>');
  }
  function bind() {
    const page = $("auditPage");
    page.addEventListener("input", e => {
      if (e.target.id !== "auditSearch") return;
      S.filter.query = e.target.value; S.filter.page = 1; renderRows();
    });
    page.addEventListener("change", e => {
      const el = e.target;
      if (el.id === "groupSort") {
        S.filter.sort = el.value;
        S.filter.groupPage = 0;
        page.querySelector(".by-group").outerHTML = groups();
        $("groupSort").focus({ preventScroll: true });
      } else if (el.id === "groupSelect") filter(S.filter.status, el.value === "" ? "" : S.result.groups[+el.value].name, false, S.filter.reason);
      else if (el.id === "auditPageNum") { S.filter.page = parseInt(el.value, 10) || 1; renderRows(); }
    });
    page.addEventListener("click", e => {
      const row = e.target.closest("[data-row]");
      if (row) {
        const i = +row.dataset.row;
        return V.auditReview.open(S.filter.status === "extra" ? S.result.extras.find(r => r.j === i) : S.result.rows[i]);
      }
      const btn = e.target.closest("button, [data-status]");
      if (!btn) return;
      const d = btn.dataset;
      if (d.status) {
        const fromChart = !!btn.closest(".audit-charts,.audit-insight");
        filter(d.status, fromChart ? "" : S.filter.group, fromChart);
      } else if (d.group != null) {
        const g = S.result.groups[+d.group].name;
        filter("all", g === S.filter.group ? "" : g, true);
      } else if (d.follow != null) filter("open", S.result.groups[+d.follow].name, true);
      else if (d.shift) {
        S.filter.groupPage = (S.filter.groupPage || 0) + +d.shift;
        page.querySelector(".by-group").outerHTML = groups();
      } else if (d.step) {
        S.filter.page += +d.step;
        renderRows();
        if ($("records").getBoundingClientRect().top < 40) $("records").scrollIntoView({ block: "start" });
      } else if (d.action === "reset") { A.reset(); render(); }
      else if (d.action === "mask") { S.masked = !S.masked; S.filter.query = ""; render(); }
      else if (d.action === "method") method();
      else if (d.action === "findGroup") findGroup();
      else if (d.action === "explain") explain();
      else if (d.action === "rules") V.auditWizard.open("rules");
      else if (d.action === "update") V.auditWizard.open("update");
      else if (d.action === "export") A.exportDialog();
    });
  }

  V.auditView = { render, bind, badge, filtered, display };
})(window);
