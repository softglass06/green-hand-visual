/* 名单核对的纯计算层。始终读取原始 Dataset，所有位置均用从 0 开始的记录索引。
 * 一条名单记录只占一个状态。未归属的回收行单列，不能加到应交分母。
 */
(function (root) {
  "use strict";
  const Viz = root.Viz = root.Viz || {};
  const labels = { ok: "已核验", missing: "未匹配", review: "待复核", extra: "未归属" };
  const reasons = {
    exact: "编号与核验字段一致", unique: "编号唯一匹配", missing: "未找到回收记录",
    invalid: "名单编号为空", unsafe: "编号可能丢失精度", duplicateKey: "名单编号重复",
    duplicate: "重复提交", conflict: "核验字段不一致", blank: "核验字段为空",
    required: "必填项缺失", similar: "疑似编号填错", near: "近似记录待确认",
    manual: "人工确认", rejected: "人工确认未交", extra: "名单中无此编号",
    unkeyed: "回收编号为空", unused: "复核后未采用", pending: "候选记录待核实",
    ambiguousFile: "文件名含多个候选", emptyFile: "空文件", temporaryFile: "疑似临时文件",
  };

  // 保留内部空格、标点和前导零。只统一常见中英文输入法差异。
  function norm(v) {
    return String(v == null ? "" : v).replace(/[\u200B\uFEFF]/g, "").trim()
      .replace(/[！-～]/g, s => String.fromCharCode(s.charCodeAt(0) - 65248))
      .replace(/[a-z]/g, s => s.toUpperCase());
  }
  function unsafe(v) {
    return (typeof v === "number" && !Number.isSafeInteger(v)) || /^[+-]?\d+(\.\d+)?E[+-]?\d+$/.test(norm(v));
  }
  function riskyKey(ds, i, key) {
    return unsafe(ds.rows[i][key]) || !!ds.meta?.riskyNumbers?.[i]?.includes(key);
  }
  function loose(v) {
    const s = norm(v).replace(/[\s_-]/g, "");
    return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, "") : s;
  }
  function field(ds, key) {
    const c = ds.columns.find(col => col.key === key);
    return c ? c.name : "";
  }
  function line(ds, i) {
    return ds.meta && ds.meta.rowNumbers && ds.meta.rowNumbers[i] || null;
  }
  function sourceLabel(ds, i) {
    const n = line(ds, i);
    return n ? "第 " + n + " 行" : "第 " + (i + 1) + " 条";
  }
  function push(map, key, value) {
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
  }

  // 先用列名语义和唯一性筛选，再比较两列的值域。只给建议，界面必须允许改列。
  const rolePatterns = {
    key: /学号|工号|编号|学籍号|证件号|订单号|编码|条码|报名号|会员号|手机|电话|(^|[_\s])ID$|STUDENTID|USERID|CODE$/,
    check: /姓名|名字|名称|品名|^NAME$|FULLNAME/,
    group: /班级|行政班|所在班|分组|小组|部门|学院|校区|年级|地区|专业|^班$|CLASS|GROUP|DEPARTMENT/,
  };
  function role(name) {
    const n = norm(name).replace(/\s/g, "");
    return Object.keys(rolePatterns).find(k => rolePatterns[k].test(n)) || "";
  }
  function profile(ds) {
    const sample = ds.rows.slice(0, 1500);
    return ds.columns.map(c => {
      const values = sample.map(r => norm(r[c.key])).filter(Boolean);
      const set = new Set(values);
      const type = role(c.name);
      const quality = set.size / Math.max(1, sample.length);
      return { key: c.key, name: norm(c.name), type, set, quality,
        rank: quality + (type === "key" ? 2 : type === "check" ? -0.1 : type === "group" ? -1 : 0) };
    });
  }
  function recommend(a, b) {
    const left = profile(a).sort((x, y) => y.rank - x.rank);
    const right = profile(b).sort((x, y) => y.rank - x.rank);
    let best = -Infinity, pair;
    for (const x of left.slice(0, 12)) for (const y of right.slice(0, 12)) {
      let same = 0;
      x.set.forEach(v => { if (y.set.has(v)) same++; });
      const overlap = same / Math.max(1, Math.min(x.set.size, y.set.size));
      const semantic = x.type === "key" && y.type === "key" ? 3 : (x.type === "key") !== (y.type === "key") ? -1 : 0;
      const score = semantic + (x.name === y.name ? 0.8 : 0) + 1.8 * x.quality + y.quality + 2 * overlap;
      if (score > best) { pair = [x, y]; best = score; }
    }
    if (!pair) throw new Error("没有可选择的列，请检查表头。");
    const [x, y] = pair;
    const check = left.find(c => c.type === "check" && c !== x);
    const replyCheck = right.find(c => c.type === "check" && c !== y);
    const group = left.find(c => c.type === "group" && c !== x);
    return {
      key: x.key, replyKey: y.key, check: check && replyCheck ? check.key : "",
      replyCheck: check && replyCheck ? replyCheck.key : "", group: group ? group.key : "", required: [],
    };
  }
  function rosterDefaults(a) {
    const cols = profile(a).sort((x, y) => y.rank - x.rank);
    const key = cols[0]?.key;
    const check = cols.find(c => c.type === "check" && c.key !== key)?.key || "";
    const group = cols.find(c => c.type === "group" && c.key !== key)?.key || "";
    return { key, check, group, replyKey: "c0", replyCheck: check ? "c1" : "", required: [] };
  }
  function validate(a, b, cfg) {
    if (!a || !b || !a.rows.length || !a.columns.length || !b.columns.length)
      throw new Error("请提供有数据的应交名单和带表头的回收表。");
    if (a === b || (a.id && a.id === b.id)) throw new Error("两侧选中了同一张表，请更换其中一张。");
    if (!cfg || !field(a, cfg.key) || !field(b, cfg.replyKey)) throw new Error("请为两张表各选一个匹配编号。");
    if (!!cfg.check !== !!cfg.replyCheck) throw new Error("请在两侧都选择核验字段，或都选“不核验”。");
    if (cfg.check && (!field(a, cfg.check) || !field(b, cfg.replyCheck) || cfg.check === cfg.key || cfg.replyCheck === cfg.replyKey))
      throw new Error("核验字段要与匹配编号不同，例如用学号匹配、姓名核验。");
    if (cfg.group && (!field(a, cfg.group) || cfg.group === cfg.key)) throw new Error("请用班级等分类列分组，或选“不分组”。");
    if (!Array.isArray(cfg.required) || cfg.required.some(k => !field(b, k))) throw new Error("必填列不存在，请重新选择。");
    const index = b.meta?.filenameIndex;
    if (index && (a.id !== index.roster || index.key !== cfg.key || index.check !== cfg.check ||
        cfg.replyKey !== "c0" || cfg.replyCheck !== (cfg.check ? "c1" : "")))
      throw new Error("文件清单与原名单的提取规则绑定。更换名单或字段时，请重新选择文件。");
  }

  // 仅索引精确编号、辅助字段和编号格式变体。人员重复的桶由所有相关名单行共享。
  function prepare(a, b, cfg) {
    validate(a, b, cfg);
    const masters = new Map(), replies = new Map(), byCheck = new Map(), byFormat = new Map();
    const fileIndex = b.meta?.filenameIndex;
    const leftKeys = a.rows.map(r => norm(r[cfg.key]));
    const rightKeys = b.rows.map(r => norm(r[cfg.replyKey]));
    leftKeys.forEach((k, i) => push(masters, k, i));
    rightKeys.forEach((k, i) => {
      push(replies, k, i);
      if (cfg.replyCheck) push(byCheck, norm(b.rows[i][cfg.replyCheck]), i);
      if (!masters.has(k)) push(byFormat, loose(k), i);
      const possible = fileIndex?.ambiguous?.[i];
      if (possible) {
        if (!k) for (const id of possible.keys) push(byFormat, loose(id), i);
        if (cfg.replyCheck && !norm(b.rows[i][cfg.replyCheck])) for (const v of possible.names) push(byCheck, v, i);
      }
    });
    const missingFields = b.rows.map(r => cfg.required.filter(k => !norm(r[k])));
    const rows = a.rows.map((row, i) => {
      const key = leftKeys[i], check = cfg.check ? norm(row[cfg.check]) : "";
      const exact = replies.get(key) || [];
      const r = { i, key, check, exact, candidates: exact,
        group: cfg.group ? String(row[cfg.group] ?? "").trim() || "（未分组）" : "全部",
        name: String(row[cfg.check || cfg.key] ?? "").trim() || "（空）" };
      if (!key) r.reason = "invalid";
      else if (riskyKey(a, i, cfg.key)) r.reason = "unsafe";
      else if (masters.get(key).length > 1) r.reason = "duplicateKey";
      else if (exact.length > 1) r.reason = "duplicate";
      else if (exact.length === 1) {
        const j = exact[0], other = b.rows[j];
        if (fileIndex?.problems?.[j]) r.reason = fileIndex.problems[j];
        else if (riskyKey(b, j, cfg.replyKey)) r.reason = "unsafe";
        else if (cfg.check && (!check || !norm(other[cfg.replyCheck]))) r.reason = "blank";
        else if (cfg.check && check !== norm(other[cfg.replyCheck])) r.reason = "conflict";
        else if (missingFields[j].length) r.reason = "required";
        else r.reason = cfg.check ? "exact" : "unique";
      } else {
        // 同名、编号少前导零等只提示；已有精确归属的回收行不能被另一人采纳。
        const names = byCheck.get(check) || [], forms = byFormat.get(loose(key)) || [];
        r.candidates = forms.length && names.length ? Array.from(new Set(forms.concat(names))) : forms.length ? forms : names;
        r.reason = r.candidates.length ? "similar" : "missing";
        if (r.candidates.length === 1 && fileIndex?.problems?.[r.candidates[0]]) r.reason = fileIndex.problems[r.candidates[0]];
      }
      r.status = ["exact", "unique"].includes(r.reason) ? "ok" : r.reason === "missing" ? "missing" : "review";
      return r;
    });
    return { a, b, cfg, rows, leftKeys, rightKeys, masters, replies, missingFields };
  }

  function explain(row, ctx) {
    const cfg = ctx.cfg;
    if (row.reason === "conflict") return field(ctx.a, cfg.check) + "不一致";
    if (row.reason === "duplicate") return "重复提交 " + row.exact.length + " 次";
    if (row.reason === "required") return "缺少" + ctx.missingFields[row.exact[0]].map(k => field(ctx.b, k)).join("、");
    if (row.reason === "exact") return field(ctx.a, cfg.key) + "与" + field(ctx.a, cfg.check) + "一致";
    if (row.reason === "unique") return field(ctx.a, cfg.key) + "唯一匹配";
    return reasons[row.reason] || "";
  }

  function nextStep(row, ctx) {
    if (row.status === "ok") return "无需跟进";
    if (row.reason === "required") return "请补充" + ctx.missingFields[row.exact[0]].map(k => field(ctx.b, k)).join("、");
    if (row.reason === "duplicate") return "确认应采用哪次提交";
    if (row.reason === "emptyFile") return "请重新提交非空文件";
    if (row.reason === "temporaryFile") return "核实是否有正式文件";
    if (row.reason === "ambiguousFile") return "请核对并规范文件名";
    if (row.reason === "rejected") return "已确认未交，可提醒补交";
    if (row.reason === "missing") return "请先核实是否已提交或填错编号";
    if (["duplicateKey", "unsafe", "invalid"].includes(row.reason)) return "核实原表编号后重新核对";
    return "核实原始信息，确认记录归属";
  }

  function canAccept(ctx, row, j, owners) {
    if (row.status !== "review" || ["invalid", "duplicateKey", "unsafe"].includes(row.reason)) return false;
    if (!Number.isInteger(j) || !row.candidates.includes(j) || ctx.missingFields[j].length) return false;
    if (riskyKey(ctx.b, j, ctx.cfg.replyKey) || ctx.b.meta?.filenameIndex?.problems?.[j]) return false;
    const own = ctx.masters.get(ctx.rightKeys[j]);
    if (own && (own.length !== 1 || own[0] !== row.i)) return false;
    return !owners.has(j) || owners.get(j) === row.i;
  }

  // 桌面近似检索只能把原来的未匹配行提到“待复核”，不能自动核验。
  function resolve(ctx, decisions = {}, suggestions = {}) {
    const counts = { ok: 0, review: 0, missing: 0 }, groups = new Map(), owners = new Map();
    const pending = new Set(), pendingBuckets = new Set();
    const rows = ctx.rows.map(original => {
      const row = { ...original };
      if (row.status === "ok") { row.accepted = row.exact[0]; owners.set(row.accepted, row.i); }
      const hints = suggestions[row.i];
      if (row.status === "missing" && Array.isArray(hints)) {
        const near = hints.filter(h => h && Number.isInteger(h.j) && h.j >= 0 && h.j < ctx.b.rows.length &&
          !ctx.masters.has(ctx.rightKeys[h.j])).slice(0, 3);
        if (near.length) {
          row.status = "review"; row.reason = "near"; row.near = near; row.candidates = near.map(h => h.j);
        }
      }
      return row;
    });

    for (const row of rows) {
      row.originalStatus = row.status; row.originalReason = row.reason;
      const d = decisions[row.i];
      if (d && row.status === "review" && !["invalid", "duplicateKey", "unsafe"].includes(row.reason)) {
        if (d.kind === "accept" && canAccept(ctx, row, d.j, owners)) {
          owners.set(d.j, row.i);
          row.accepted = d.j; row.decision = d; row.reason = "manual"; row.status = "ok";
        } else if (d.kind === "missing") {
          row.decision = d; row.reason = "rejected"; row.status = "missing";
        }
      }
      if (row.status === "review" && !pendingBuckets.has(row.candidates)) {
        row.candidates.forEach(j => pending.add(j));
        pendingBuckets.add(row.candidates);
      }
      counts[row.status]++;
      if (!groups.has(row.group)) groups.set(row.group, { name: row.group, total: 0, ok: 0, review: 0, missing: 0 });
      const g = groups.get(row.group);
      g[row.status]++; g.total++;
    }
    const extras = [];
    ctx.b.rows.forEach((r, j) => {
      // 其余精确回收记录（包括重交）可在对应名单的详情中找到，不重复记作表外记录。
      if (owners.has(j) || ctx.masters.has(ctx.rightKeys[j])) return;
      const reason = ctx.b.meta?.filenameIndex?.problems?.[j] ||
        (pending.has(j) ? "pending" : !ctx.rightKeys[j] ? "unkeyed" : "extra");
      extras.push({ j, status: "extra", reason, key: ctx.rightKeys[j], group: "",
        name: String(r[ctx.cfg.replyCheck || ctx.cfg.replyKey] ?? "").trim() || "（空）" });
    });
    counts.extra = extras.length;
    counts.total = rows.length;
    // 按回收行拆解，等式右侧各项互斥。一个精确匹配的编号只保留一个名额。
    const flow = { received: ctx.b.rows.length, unassigned: extras.length, repeats: 0, held: 0,
      adopted: owners.size, manual: 0, carried: 0, reasons: new Map() };
    ctx.replies.forEach((bucket, key) => {
      if (!ctx.masters.has(key)) return;
      flow.repeats += bucket.length - 1;
      if (!bucket.some(j => owners.has(j))) flow.held++;
    });
    for (const row of rows) {
      if (row.status === "review") flow.reasons.set(row.reason, (flow.reasons.get(row.reason) || 0) + 1);
      if (row.decision) flow.manual++;
      if (row.decision?.carried) flow.carried++;
    }
    return { counts, groups: Array.from(groups.values()), rows, extras, owners, flow };
  }

  // 与计算过程逐项对应。未采用的重交桶以首行承载“未通过编号”这一计数，
  // 其余行记为多交，不代表首行就是正确版本。
  function ledger(ctx, result) {
    const roles = Array(ctx.b.rows.length);
    result.owners.forEach((i, j) => { roles[j] = "adopted"; });
    for (const extra of result.extras) roles[extra.j] = "unassigned";
    ctx.replies.forEach((bucket, key) => {
      if (!ctx.masters.has(key)) return;
      const chosen = bucket.find(j => roles[j] === "adopted");
      for (const j of bucket) if (chosen !== j)
        roles[j] = chosen == null && j === bucket[0] ? "held" : "repeats";
    });
    return roles;
  }

  function nearInput(ctx) {
    const left = [], right = [];
    const { cfg, b } = ctx;
    if (cfg.check) {
      for (const r of ctx.rows) if (r.reason === "missing" && r.check) left.push([r.i, r.key, r.check]);
      ctx.rightKeys.forEach((key, j) => {
        const name = norm(b.rows[j][cfg.replyCheck]);
        if (key && name && !riskyKey(b, j, cfg.replyKey) && !ctx.masters.has(key)) right.push([j, key, name]);
      });
    }
    return { left, right };
  }

  // 只迁移对同一编号的明确采纳。每张表的全部列名一一对应且该编号下的
  // 所有原始值都相同时才复用。行号、列顺序可变，空缺判断和近似候选永不继承。
  function carryDecisions(priorCtx, priorResult, nextCtx) {
    const a = priorCtx, b = nextCtx, decisions = {};
    if (a.b.meta?.filenameIndex || b.b.meta?.filenameIndex || a.a !== b.a || a.cfg.key !== b.cfg.key || a.cfg.check !== b.cfg.check ||
        a.cfg.group !== b.cfg.group || a.b.columns.length !== b.b.columns.length) return decisions;
    const sorted = ds => ds.columns.map(c => [norm(c.name), c.key]).sort((x, y) => x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0);
    const colA = sorted(a.b), colB = sorted(b.b);
    if (colA.some(([v], i) => !v || v !== colB[i][0] || v === colA[i - 1]?.[0])) return decisions;
    const mapped = new Map(colA.map(([, k], i) => [k, colB[i][1]]));
    if (mapped.get(a.cfg.replyKey) !== b.cfg.replyKey || (a.cfg.replyCheck && mapped.get(a.cfg.replyCheck) !== b.cfg.replyCheck) ||
        a.cfg.required.length !== b.cfg.required.length || a.cfg.required.some(k => !b.cfg.required.includes(mapped.get(k)))) return decisions;
    const signature = (ds, j, cols) => JSON.stringify(cols.map(([, k]) => ds.rows[j][k]));
    const reserved = new Map();
    for (const r of priorResult.rows) {
      const d = r.decision, next = b.rows[r.i];
      if (d?.kind !== "accept" || !r.exact.length || r.originalReason !== next.reason ||
          r.key !== next.key || r.exact.length !== next.exact.length) continue;
      const before = r.exact.map(j => signature(a.b, j, colA));
      const after = new Map(next.exact.map(j => [signature(b.b, j, colB), j]));
      if (after.size !== before.length || new Set(before).size !== before.length || before.some(s => !after.has(s))) continue;
      const j = after.get(signature(a.b, d.j, colA));
      if (!canAccept(b, next, j, reserved)) continue;
      decisions[r.i] = { ...d, j, carried: true };
      reserved.set(j, r.i);
    }
    return decisions;
  }

  // 仅与同一份名单的上轮结果对比，不跨名单按相似姓名推断。
  function changes(result, previous) {
    const delta = { gained: 0, lost: 0, rows: new Set() };
    if (!previous || previous.length !== result.rows.length) return null;
    result.rows.forEach(r => {
      if (previous[r.i] === r.status) return;
      delta.rows.add(r.i);
      if (r.status === "ok") delta.gained++;
      if (previous[r.i] === "ok") delta.lost++;
    });
    return delta;
  }
  Viz.reconcile = { labels, reasons, norm, field, line, sourceLabel, recommend, validate, prepare, resolve,
    explain, canAccept, nearInput, changes, role, carryDecisions, nextStep, rosterDefaults, ledger };
})(typeof self !== "undefined" ? self : globalThis);
