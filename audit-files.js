/* 核对专用读表与导出。保留原显示文本、空编号行、重交行和原表位置。 */
(function (root) {
  "use strict";
  const Viz = root.Viz = root.Viz || {};
  const R = Viz.reconcile;
  const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const pct = (n, total) => total ? +(n * 100 / total).toFixed(1) + "%" : "—";

  function make(name, headers, rows, rowNumbers, sheetName, source = "upload") {
    if (!headers.length || headers.every(v => !R.norm(v))) throw new Error("没有读到表头，请检查工作表。");
    if (rows.length > 200000 || headers.length > 200) throw new Error("每张表最多 20 万行、200 列，请先拆分。");
    if (rows.some(r => r.length > headers.length))
      throw new Error("数据列数超过了表头，请检查分隔符和第一行。");
    return Viz.dataset.makeTableDataset({ name, headers, rows, source, meta: { sheetName, rowNumbers, auditSource:true } });
  }

  // 返回可选工作表，只将选中页转换为 Dataset。保留用户在 Excel 中看到的编号格式。
  async function read(file) {
    const ext = Viz.import.extOf(file.name);
    if (!["csv", "tsv", "xlsx", "xls"].includes(ext)) throw new Error("请选择 Excel、CSV 或 TSV 表格。");
    if (file.size > 64 * 1024 * 1024) throw new Error("文件超过 64 MB，请按班级或部门拆分。");
    const buf = await file.arrayBuffer();
    if (ext === "csv" || ext === "tsv") {
      const p = Viz.parse.parseCsvBuffer(buf);
      if (p.unclosedQuote) throw new Error("引号没有闭合，请检查文件或另存为 Excel。");
      const demo = file.name === "数览_模拟文件名单.csv" && p.headers.join("/") === "学号/姓名/班级";
      const ds = make(file.name, p.headers, p.rows, p.rowNumbers, undefined, demo ? "sample" : "upload");
      ds.meta.encoding = p.encoding;
      return { name: file.name, sheets: [], get: () => ds };
    }
    if (!root.XLSX) throw new Error("Excel 组件未加载，请重新打开应用。");
    let wb;
    try { wb = root.XLSX.read(buf, { type: "array" }); }
    catch (_) { throw new Error("无法读取 Excel，请检查文件是否损坏或加密。"); }
    if (!wb.SheetNames.length) throw new Error("工作簿没有可读的工作表。");
    return { name: file.name, sheets: wb.SheetNames, get(index = 0) {
      const sheetName = wb.SheetNames[index], sheet = wb.Sheets[sheetName];
      if (!sheet || !sheet["!ref"]) throw new Error("这张工作表为空，请换一张。");
      const range = root.XLSX.utils.decode_range(sheet["!ref"]);
      if (range.e.r - range.s.r > 200000 || range.e.c - range.s.c >= 200)
        throw new Error("工作表范围超过 20 万行或 200 列，请移除多余的空白格式或拆分。");
      const cells = root.XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, blankrows: true, defval: "" });
      const rows = [], nums = [], riskyNumbers = {};
      cells.forEach((r, i) => {
        if (!r.some(v => R.norm(v))) return;
        // Excel 数值可能已在写入时被舍入，转为显示文本也无法还原原编号。
        if (rows.length) for (let c = 0; c < r.length; c++) {
          if (String(r[c]).length < 16 && !/[eE][+-]?\d+$/.test(r[c])) continue;
          const cell = sheet[root.XLSX.utils.encode_cell({ r: range.s.r + i, c: range.s.c + c })];
          if (cell?.t === "n" && Math.abs(cell.v) >= 1e15)
            (riskyNumbers[rows.length - 1] ||= []).push("c" + c);
        }
        rows.push(r); nums.push(range.s.r + i + 1);
      });
      const sample = (file.name.startsWith("数览_模拟核对源表") || file.name.startsWith("数览_模拟补交")) &&
        (sheetName === "应交名单" || rows[0]?.[3] === "报告附件");
      const ds = make(file.name, rows[0] || [], rows.slice(1), nums.slice(1), sheetName, sample ? "sample" : "upload");
      if (Object.keys(riskyNumbers).length) ds.meta.riskyNumbers = riskyNumbers;
      return ds;
    } };
  }

  // 全部为构造数据。既可直接体验，也可导出两张源表后从导入步骤重跑。
  function sample() {
    const classes = ["计科 1 班", "计科 2 班", "软件 1 班", "软件 2 班", "数媒 1 班"];
    const surnames = "林陈周张许刘黄郭李杨孙沈徐郑苏江宋赵谢王唐吴叶陆梁顾季夏方何";
    const names = ["知夏","亦辰","子涵","雨桐","明远","梓宁","予安","思源","嘉禾","一帆","文博","沐阳","心悦","晨曦","语晴","思齐","清越","可欣","云舒","安然","昊然","若溪","之遥","悦然","承宇","奕然","子墨","诗涵","景行","可心","思远"];
    const issue = { 0: "dup", 2: "check", 31: "id", 34: "blank", 61: "dup", 90: "required",
      92: "id", 94: "dup", 98: "check", 120: "required", 123: "check", 124: "dup" };
    const missing = new Set([1, 13, 30, 36, 49, 72, 91, 93, 97, 103, 110, 116, 121, 126, 135, 144, 147]);
    const left = [], right = [];
    for (let i = 0; i < 150; i++) {
      const group = classes[Math.floor(i / 30)];
      const id = "2025" + String(1001 + i).padStart(5, "0");
      const name = surnames[i % 30] + names[i % names.length];
      const time = "11-" + (15 + (i * 7 % 11)) + " " + String(8 + i % 13).padStart(2, "0") + ":" + String(i * 23 % 60).padStart(2, "0");
      left.push([id, name, group]);
      if (missing.has(i)) continue;
      right.push([time, issue[i] === "id" ? id.slice(0, 6) + "9" + id.slice(7) : id,
        issue[i] === "check" ? name.slice(0, 2) + "文" : issue[i] === "blank" ? "" : name,
        issue[i] === "required" ? "" : "实践报告_" + id + ".pdf"]);
      if (issue[i] === "dup") right.push(["11-26 14:30", id, name, "实践报告_" + id + "_修订.pdf"]);
    }
    right.push(["11-25 15:12", "202498765", "吕南星", "实践总结.pdf"], ["11-26 10:18", "", "阮芸", "实践报告.pdf"]);
    const numbers = rows => rows.map((r, i) => i + 2);
    const a = make("应交名单.xlsx", ["学号","姓名","班级"], left, numbers(left), "应交名单", "sample");
    const b = make("回收记录.xlsx", ["提交时间","学生学号","学生姓名","报告附件"], right, numbers(right), "回收记录", "sample");
    const cfg = R.recommend(a, b);
    cfg.required = ["c3"];
    return { id: "demo", demo: true, title: "社会实践报告收集", a, b, cfg, decisions: {}, suggestions: {} };
  }

  // 一次完整补交快照，供双轮演示。末尾保留编号和姓名各错一个字的例子。
  function sampleUpdate() {
    const { a, b } = sample();
    const rows = b.rows.map(r => [r.c0, r.c1, r.c2, r.c3]);
    for (const i of [2, 34, 90, 120]) {
      const { c0: id, c1: name } = a.rows[i];
      const row = rows.find(r => r[1] === id);
      row[2] = name; row[3] = "实践报告_" + id + ".pdf";
    }
    for (const i of [1, 13, 36, 72, 91, 93, 97, 121, 5, 116]) {
      const { c0: id, c1: name } = a.rows[i];
      const file = "实践报告_" + id + (i === 5 ? "_补充" : "") + ".pdf";
      rows.push(["11-27 10:30", i === 116 ? id.slice(0, 4) + "8" + id.slice(5) : id,
        i === 116 ? name.slice(0, 2) + "青" : name, file]);
    }
    return make("第二轮回收记录.xlsx", b.columns.map(c => c.name), rows, rows.map((_, i) => i + 2), "回收记录", "sample");
  }

  function book(sheets) {
    const x = root.XLSX;
    if (!x) throw new Error("Excel 组件未加载，请重新打开应用。");
    const wb = x.utils.book_new();
    for (const [title, rows] of sheets) {
      const ws = x.utils.aoa_to_sheet(rows);
      ws["!cols"] = rows[0].map((_, i) => ({ wch: Math.min(50, Math.max(13, ...rows.slice(0, 60).map(row =>
        String(row[i] ?? "").replace(/[^\x00-\xff]/g, "xx").length + 4))) }));
      if (ws["!ref"] && rows.length > 1) ws["!autofilter"] = { ref: ws["!ref"] };
      x.utils.book_append_sheet(wb, ws, title);
    }
    return wb;
  }
  function downloadBook(wb, name) {
    const data = root.XLSX.write(wb, { type: "array", bookType: "xlsx", compression: true });
    Viz.export.saveFile(Viz.export.safeFilename(name) + ".xlsx",
      new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  }
  function sampleBook(secondRound = false) {
    const rows = ds => [ds.columns.map(c => c.name), ...ds.rows.map(r => ds.columns.map(c => r[c.key]))];
    if (secondRound) return book([["回收记录", rows(sampleUpdate())]]);
    const { a, b } = sample();
    return book([["应交名单", rows(a)], ["回收记录", rows(b)]]);
  }
  function workbook(task, ctx, result, selection) {
    const { a, b, cfg } = ctx;
    const base = [R.field(a, cfg.key)];
    if (cfg.check) base.push(R.field(a, cfg.check));
    if (cfg.group) base.push(R.field(a, cfg.group));
    const details = [base.concat(["状态", "核对依据", "名单位置", "采用记录位置", "候选回收记录", "人工备注", "复核时间", "上轮状态", "复核来源", "跟进建议"])];
    if (b.meta?.filenameIndex) details[0].push("采用文件名", "候选文件名（最多 25 项）");
    const rows = selection || result.rows;
    for (const r of rows) {
      const raw = a.rows[r.i], d = r.decision;
      const line = [String(raw[cfg.key] ?? "")];
      if (cfg.check) line.push(String(raw[cfg.check] ?? ""));
      if (cfg.group) line.push(r.group);
      const candidates = r.candidates.slice(0, 25).map(j => R.sourceLabel(b, j)).join("、") + (r.candidates.length > 25 ? " 等 " + r.candidates.length + " 条" : "");
      details.push(line.concat([R.labels[r.status], R.explain(r, ctx), R.sourceLabel(a, r.i),
        r.accepted == null ? "" : R.sourceLabel(b, r.accepted), candidates, String(d?.note || ""),
        d?.at ? new Date(d.at).toLocaleString() : "", R.labels[task.previous?.[r.i]] || "",
        d ? (d.carried ? "沿用上轮采纳" : "本轮人工复核") : "", R.nextStep(r, ctx)]));
      if (b.meta?.filenameIndex) details.at(-1).push(b.rows[r.accepted]?.c2 || "", r.candidates.slice(0, 25).map(j => b.rows[j].c2).join("、"));
    }
    if (selection) return book([["跟进清单", details]]);
    const recap = [["分组", "应交", "已核验", "未匹配", "待复核", "核验率"]];
    for (const g of result.groups.concat({ ...result.counts, name: "总计" })) {
      recap.push([g.name, g.total, g.ok, g.missing, g.review, pct(g.ok, g.total)]);
    }
    const notAssigned = [["回收位置", R.field(b, cfg.replyKey), cfg.replyCheck ? R.field(b, cfg.replyCheck) : "核验值", "核对依据"]];
    for (const r of result.extras) notAssigned.push([R.sourceLabel(b, r.j), String(b.rows[r.j][cfg.replyKey] ?? ""),
      String(b.rows[r.j][cfg.replyCheck] ?? ""), R.explain(r, ctx)]);
    if (b.meta?.filenameIndex) notAssigned.forEach((line, i) => line.push(i ? b.rows[result.extras[i - 1].j].c2 : "文件名"));
    const fields = [...new Set([cfg.replyKey, cfg.replyCheck, ...cfg.required, b.meta?.filenameIndex ? "c2" : ""].filter(Boolean))];
    const ledger = [["回收位置", "计数归类", "关联名单位置", "核对依据", ...fields.map(k => R.field(b, k))]];
    const labels = {adopted: "已采用", unassigned: "未归属", repeats: "重复多交", held: "未通过编号"};
    const unassigned = new Map(result.extras.map(r => [r.j, r]));
    R.ledger(ctx, result).forEach((kind, j) => {
      const i = result.owners.get(j);
      const refs = i != null ? [i] : ctx.masters.get(ctx.rightKeys[j]) || [];
      const linked = refs.slice(0, 25).map(idx => R.sourceLabel(a, idx)).join("、") + (refs.length > 25 ? " 等 " + refs.length + " 条" : "");
      const why = kind === "repeats" ? "同一编号仅保留一个计数名额" :
        R.explain(unassigned.get(j) || result.rows[refs[0]], ctx);
      ledger.push([R.sourceLabel(b, j), labels[kind], linked, why, ...fields.map(k => String(b.rows[j][k] ?? ""))]);
    });
    const subset = status => [details[0]].concat(details.slice(1).filter(row => row[base.length] === R.labels[status]));
    const source = ds => ds.name + (ds.meta?.sheetName ? " / " + ds.meta.sheetName : "");
    const settings = [["核对条件", "内容"], ["任务", task.title], ["应交名单", source(a)], ["回收表", source(b)],
      ["数据性质", task.demo || task.demoSource ? "含模拟数据" : "用户导入"],
      ["匹配编号", R.field(a, cfg.key) + " ↔ " + R.field(b, cfg.replyKey)],
      ["辅助核验", cfg.check ? R.field(a, cfg.check) + " ↔ " + R.field(b, cfg.replyCheck) : "不核验"],
      ["必填项", cfg.required.map(k => R.field(b, k)).join("、") || "未设置"],
      ["计数复算", flowText(result)],
      ["回收去向", "每条回收记录仅出现一次。未采纳的同号重交以首行计作未通过编号，其他行计作多交。首行不代表正确版本。"],
      ["统计口径", "按应交名单记录计数。未匹配指尚未找到对应记录，提醒前请复查。未归属按回收记录另计。"],
      ["位置", "行指源文件行号，条指导入后记录序号。候选位置较多时仅展示前 25 条。"]];
    return book([["进度汇总", recap], ["未匹配", subset("missing")], ["待复核", subset("review")],
      ["已核验", subset("ok")], ["未归属", notAssigned], ["回收去向", ledger], ["核对条件", settings]]);
  }

  // 只从白名单读取汇总数，投屏和简报使用相同口径。小组过小时整张分组表都不显示。
  function publicGroups(result) {
    if (result.groups.some(g => g.total < 5)) return [];
    return result.groups.map((g, i) => ({ name: "第 " + (i + 1) + " 组", total: g.total, ok: g.ok, missing: g.missing, review: g.review }));
  }
  function flowText(result) {
    const f = result.flow;
    return f.received + " 条回收记录 − " + f.unassigned + " 条未归属 − " + f.repeats + " 条多交 − " +
      f.held + " 个未通过编号 = " + f.adopted + " 条已核验";
  }
  function deltaText(delta) {
    return delta ? "与上轮相比，新增核验 " + delta.gained + " 条，转回待处理 " + delta.lost + " 条，共 " + delta.rows.size + " 条状态发生变化。" : "";
  }
  // 固定标题和组号。报告不复制姓名、学号、组名、文件名、备注或任何行级对象。
  function summary(result, demo, delta) {
    const c = result.counts;
    const values = [["应交记录", c.total], ["已核验", c.ok], ["未匹配", c.missing], ["待复核", c.review]];
    const cells = values.map(([k, v]) => "<div>" + k + "<b>" + v + "</b></div>").join("");
    const groups = publicGroups(result).map(g => "<tr><td>" + g.name + "</td><td>" + g.total + "</td><td>" +
      g.ok + "</td><td>" + g.missing + "</td><td>" + g.review + '</td><td><progress max="' + g.total +
      '" value="' + g.ok + '"></progress> ' + pct(g.ok, g.total) + "</td></tr>").join("");
    return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>名单核对进度简报</title><style>body{margin:5vw auto;padding:0 5vw;max-width:880px;font:15px/1.7 "Microsoft YaHei",sans-serif;color:#1c2945}' +
      'small{color:#505fcf}section{display:grid;grid-template-columns:repeat(4,1fr);background:#f2f5ff;border-radius:13px;padding:20px;gap:12px}b{display:block;font-size:26px}' +
      'article{overflow:auto}table{border-collapse:collapse;width:100%;white-space:nowrap}th,td{padding:12px 8px;border-bottom:1px solid #dee3ef;text-align:left}' +
      'p,footer{color:#516280}progress{accent-color:#5164dc;max-width:15vw}footer{font-size:13px;margin-top:24px}@media(max-width:550px){section{grid-template-columns:1fr 1fr}}' +
      '@media print{article{overflow:visible}tr{break-inside:avoid}}</style><body><small>数览　 /　 汇总简报' +
      (demo ? "　·　模拟数据" : "") + "</small><h1>名单核验率 " + pct(c.ok, c.total) + "</h1><section>" + cells +
      "</section><p>" + flowText(result) + "。</p>" + (delta ? "<p>" + deltaText(delta) + "</p>" : "") +
      (groups ? "<article><table><thead><tr><th>分组</th><th>应交</th><th>已核验</th><th>未匹配</th><th>待复核</th><th>核验率</th></tr></thead><tbody>" +
      groups + "</tbody></table></article>" : "<p>存在不足 5 条记录的组，简报已隐藏分组明细。</p>") +
      (c.review ? "<h3>待复核原因</h3><p>" + Array.from(result.flow.reasons, ([k, v]) => esc(R.reasons[k]) + " " + v + " 条").join("　·　") + "</p>" : "") +
      "<footer>按应交名单的记录数统计，组号依照原名单首次出现次序排列。未匹配不等于未提交。" +
      "<br>本简报仅含汇总数。生成于 " + esc(new Date().toLocaleString()) + "</footer></body></html>";
  }
  Viz.auditFiles = { read, sample, sampleUpdate, sampleBook, workbook, downloadBook, summary, pct, publicGroups, deltaText, flowText };
})(typeof self !== "undefined" ? self : globalThis);
