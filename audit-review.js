/* Evidence panel. Never write changes to a source cell. */
(function (root) {
  "use strict";
  const V = root.Viz, A = V.audit, S = A.state, R = V.reconcile;
  const { esc, dialog, icon } = V.ui;
  const tips = {
    duplicate: "一人有多次提交。请对照原始时间和附件，选出应采用的一条。",
    conflict: "同一编号下的核验值不同，请先与填表人确认身份。",
    required: "必填项缺失。请联系补填，再更新回收表。",
    blank: "辅助核验字段缺失。请先核实身份，或要求补填。",
    similar: "同名或编号格式相近只能作为线索。确认身份后再采纳。",
    near: "编号和核验字段各相差一次编辑。候选按罕见字符重合度排序，不能据此认定是同一人。",
    missing: "当前回收表没有可匹配记录，请先核实是否填错编号或使用了旧表。",
    invalid: "请补全名单中的编号，再用更正后的名单新建核对。",
    duplicateKey: "名单编号不唯一，无法判断记录归属。请更换唯一字段或修正名单后重新核对。",
    unsafe: "编号可能经过科学计数或精度转换，请从原始系统导出文本格式的编号再核对。",
    extra: "回收表有这条记录，但没有对应的应交编号。请核实范围或原始填写信息。",
    pending: "该记录与名单中某条记录相似，请从相应的待复核记录核实归属。",
    unkeyed: "回收表中的编号为空，请核实填表人。",
    emptyFile: "文件为 0 字节，请联系提交人补交完整文件。",
    temporaryFile: "该名称可能属于系统或临时文件，不能采纳。请核对正式版本。",
    ambiguousFile: "一个文件名包含多个名单编号或核验值。请本人确认归属并更名后重新核对。",
  };
  function record(ds, i, key, check, required, reference) {
    const r = ds.rows[i];
    const cols = [...new Set([key, check, ...required, ...ds.columns.map(c => c.key)].filter(Boolean))];
    return '<dl class="source-fields">' + cols.map(k => {
      const mismatch = reference && ((k === key && reference.key !== R.norm(r[k])) ||
        (k === check && (!reference.check || reference.check !== R.norm(r[k]))));
      const missing = required.includes(k) && !R.norm(r[k]);
      return '<div' + (mismatch || missing ? ' class="difference"' : "") + "><dt>" + esc(R.field(ds, k)) +
        (required.includes(k) ? ' <small>必填</small>' : "") + "</dt><dd>" +
        (R.norm(r[k]) ? esc(r[k]) : '<span class="blank">（空）</span>') + "</dd></div>";
    }).join("") + "</dl>";
  }
  function heading(ds, i, label) {
    const sheet = ds.meta?.sheetName;
    return '<div class="source-head"><strong>' + label + "</strong><span>" + esc(ds.name) +
      (sheet ? " / " + esc(sheet) : "") + " · " + esc(R.sourceLabel(ds, i)) + "</span></div>";
  }
  async function open(row) {
    if (!row) return;
    if (S.masked && !(await V.ui.confirm("查看原始信息？", "复核需要显示此条记录及相关的原始字段。关闭后名单仍会打码。", "查看此条"))) return;
    const { a, b, cfg } = S.ctx;
    const extra = row.status === "extra", review = row.status === "review";
    const possible = review && !["invalid", "duplicateKey", "unsafe"].includes(row.reason);
    const note = row.decision;
    const matches = extra ? [row.j] : row.candidates;
    let pick = null;
    const msg = note ? "复核前为“" + R.explain({ ...row, reason: row.originalReason }, S.ctx) + "”。" +
      (note.carried ? "本轮已沿用上轮的采纳决定。" : "") + (note.note ? "备注：" + note.note : "") : tips[row.reason] || "本条按当前规则完成核验。";
    const conclusion = '<div class="review-title">' + V.auditView.badge(row.status) +
      "<strong>" + esc(R.explain(row, S.ctx)) + "</strong></div><p class=\"muted\">" + esc(msg) +
      (b.meta?.filenameIndex ? " 本次只核对文件名和文件大小，未读取文件内容。" : "") + "</p>";
    const master = extra ? "" : '<section class="evidence">' + heading(a, row.i, "应交名单") +
      record(a, row.i, cfg.key, cfg.check, [], null) + "</section>";
    let conflict = "";
    if (row.reason === "duplicateKey") {
      const dup = S.ctx.masters.get(row.key);
      conflict = '<p class="form-warning">编号重复，共 ' + dup.length + " 条。名单位置为 " + dup.slice(0, 15).map(i => esc(R.sourceLabel(a, i))).join("、") + (dup.length > 15 ? " 等" : "") + "。</p>";
    }
    if (extra && (row.reason === "pending" || b.meta?.filenameIndex)) {
      const related = S.result.rows.filter(r => r.status === "review" && r.candidates.includes(row.j));
      conflict = '<div class="review-links">' + related.slice(0, 12).map(r =>
        '<button class="text-link" data-related="' + r.i + '">复核 ' + esc(r.name) + " · " + esc(R.sourceLabel(a, r.i)) + icon("right", 15) + "</button>").join("") + "</div>";
    }
    const actions = note ? '<button data-undo>撤销人工复核</button><button class="primary" data-close>完成</button>' :
      possible ? '<button data-reject>确认未交</button><button class="primary" data-accept' + (pick == null ? " disabled" : "") + ">采纳所选记录</button>" :
        '<button class="primary" data-close>完成</button>';
    const dlg = dialog(extra ? "未归属记录" : review ? "复核记录" : "核对详情", conclusion + master + conflict +
      '<div class="candidates"></div>' + (!matches.length ? '<div class="no-evidence">没有关联的回收记录</div>' : "") +
      (possible ? '<label class="field">复核备注（选填）<input maxlength="180" type="text" placeholder="例如：已向本人确认，以第二次提交为准"></label>' : "") +
      (note?.at ? '<div class="muted">人工复核时间　' + esc(new Date(note.at).toLocaleString()) + "</div>" : ""),
      actions, { className: "drawer", backdrop: !possible });
    const area = dlg.querySelector(".candidates");
    let loaded = 0;
    function show() {
      area.querySelector("[data-more]")?.remove();
      for (const j of matches.slice(loaded, loaded + 8)) {
        const can = possible && R.canAccept(S.ctx, row, j, S.result.owners);
        const missing = S.ctx.missingFields[j].length;
        const owner = S.result.owners.get(j);
        const locked = (owner != null && owner !== row.i) ||
          (S.ctx.masters.has(S.ctx.rightKeys[j]) && S.ctx.rightKeys[j] !== row.key);
        const adopted = !extra && row.accepted === j;
        let hint = "";
        if (adopted) hint = '<span class="adopted">' + icon("ok", 15) + "已采用</span>";
        else if (possible && can) hint = '<label class="pick"><input type="radio" name="adopt" value="' + j + '"' +
          (pick === j ? " checked" : "") + ">选择这条记录</label>";
        else if (possible && !can) hint = '<p class="block-hint">' + (locked ? "该编号或记录已关联另一条名单，不能重复采纳。" :
          b.meta?.filenameIndex?.problems?.[j] ? esc(R.reasons[b.meta.filenameIndex.problems[j]]) + "，不能采纳。" :
          missing ? "请先补齐必填项。" : "请先更正记录的编号。") + "</p>";
        else if (row.decision) hint = '<small class="muted">未采用</small>';
        const near = row.near?.find(item => item.j === j);
        if (near) hint += '<small class="muted">字符相似度 ' + Math.round(near.similarity * 100) + "%（非正确概率）</small>";
        area.insertAdjacentHTML("beforeend", '<section class="evidence' + (adopted || pick === j ? " selected" : "") + '">' +
          heading(b, j, "回收表" + (matches.length > 1 ? " " + (loaded + 1) + "/" + matches.length : "")) +
          record(b, j, cfg.replyKey, cfg.replyCheck, cfg.required, extra ? null : row) + hint + "</section>");
        loaded++;
      }
      if (matches.length > loaded) area.insertAdjacentHTML("beforeend", '<button data-more>查看更多（剩余 ' + (matches.length - loaded) + " 条）</button>");
    }
    show();
    area.onchange = e => {
      if (e.target.name !== "adopt") return;
      pick = +e.target.value;
      dlg.querySelector("[data-accept]").disabled = false;
      area.querySelectorAll(".evidence").forEach(el => el.classList.toggle("selected", el.contains(e.target)));
    };
    dlg.addEventListener("click", async e => {
      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.hasAttribute("data-more")) show();
      if (btn.dataset.related) { dlg.close(); open(S.result.rows[+btn.dataset.related]); }
      if (btn.hasAttribute("data-undo")) { dlg.close(); A.decide(row.i, null); }
      const accept = btn.hasAttribute("data-accept"), reject = btn.hasAttribute("data-reject");
      if (!accept && !reject) return;
      if (accept && !R.canAccept(S.ctx, row, pick, S.result.owners)) { dlg.error("请选择可以采纳的回收记录。"); return; }
      if (reject && !(await V.ui.confirm("确认此人未交？", "所有候选都将不被采用，此人将列入未匹配清单。可在详情撤销。", "确认未交"))) return;
      const decision = { kind: accept ? "accept" : "missing", j: accept ? pick : null,
        note: dlg.querySelector('input[type="text"]').value.trim(), at: Date.now() };
      dlg.close();
      A.decide(row.i, decision);
    });
  }
  V.auditReview = { open };
})(window);
