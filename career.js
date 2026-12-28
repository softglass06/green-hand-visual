/* 人才需求洞察与培养决策模块。
 * 计算保持为可审计的纯函数，页面只负责展示和交互。
 */
(function (root) {
  "use strict";
  var V = (root.Viz = root.Viz || {});

  var SKILLS = [
    { key: "english", name: "英语沟通", aliases: ["英语", "英文", "跨文化", "english"] },
    { key: "excel", name: "Excel 数据处理", aliases: ["excel", "表格", "数据透视"] },
    { key: "python", name: "Python 数据分析", aliases: ["python", "pandas", "数据分析"] },
    { key: "ai", name: "AI 工具应用", aliases: ["人工智能", "ai", "大模型", "提示词"] },
    { key: "research", name: "市场研究", aliases: ["市场研究", "用户研究", "调研"] },
    { key: "operation", name: "运营策划", aliases: ["运营", "活动策划", "内容运营"] },
    { key: "trade", name: "跨境电商", aliases: ["跨境", "外贸", "国际贸易", "亚马逊"] },
    { key: "visual", name: "数据可视化", aliases: ["可视化", "echarts", "大屏", "仪表盘"] },
    { key: "sql", name: "SQL 数据库", aliases: ["sql", "数据库", "mysql"] },
    { key: "communication", name: "沟通与协作", aliases: ["沟通", "协作", "团队"] }
  ];

  var DEMO_JOBS = [
    ["J001", "跨境电商运营", "星河贸易", "负责海外市场运营、商品分析和英文客户沟通", "运营策划|跨境电商|英语沟通|Excel 数据处理|沟通与协作"],
    ["J002", "市场研究助理", "城市观察", "完成用户调研、问卷分析和可视化汇报", "市场研究|Excel 数据处理|数据可视化|沟通与协作"],
    ["J003", "AI 产品运营", "知行科技", "使用 AI 工具完成内容策划，跟踪产品数据并协调团队", "AI 工具应用|运营策划|Excel 数据处理|沟通与协作"],
    ["J004", "国际商务专员", "远洋供应链", "负责国际贸易跟单、英文邮件和跨境客户关系", "英语沟通|跨境电商|沟通与协作|Excel 数据处理"],
    ["J005", "数据分析实习生", "云图咨询", "用 Python、SQL 和可视化工具完成业务数据分析", "Python 数据分析|SQL 数据库|数据可视化|Excel 数据处理"],
    ["J006", "内容运营", "新声传媒", "进行内容运营、活动策划和用户反馈分析", "运营策划|市场研究|AI 工具应用|沟通与协作"],
    ["J007", "海外市场专员", "拓海品牌", "分析海外市场，使用英文沟通并推进跨境电商活动", "英语沟通|市场研究|跨境电商|运营策划"],
    ["J008", "商业分析助理", "明镜咨询", "整理业务数据，使用 SQL、Python 和图表解释变化", "Python 数据分析|SQL 数据库|数据可视化|沟通与协作"],
    ["J009", "电商数据专员", "好物生活", "分析平台数据、维护 Excel 报表并协助运营决策", "Excel 数据处理|数据可视化|运营策划|市场研究"],
    ["J010", "智能营销专员", "风向标", "使用 AI 生成营销方案，进行客户研究和团队协同", "AI 工具应用|市场研究|运营策划|沟通与协作"],
    ["J011", "外贸业务助理", "海桥国际", "负责外贸订单、英文沟通和跨境客户服务", "英语沟通|跨境电商|沟通与协作"],
    ["J012", "数据产品助理", "数智实验室", "整理数据需求，制作可视化看板并参与产品协作", "数据可视化|AI 工具应用|Excel 数据处理|沟通与协作"],
    ["J013", "用户研究专员", "人本研究", "设计调研方案，分析访谈材料并输出研究报告", "市场研究|英语沟通|数据可视化|沟通与协作"],
    ["J014", "跨境内容策划", "出海品牌", "面向海外平台策划内容，使用英文和 AI 工具提高效率", "跨境电商|英语沟通|AI 工具应用|运营策划"],
    ["J015", "BI 分析实习生", "知数服务", "使用 Excel、SQL 和 Python 完成指标分析与异常排查", "Python 数据分析|SQL 数据库|Excel 数据处理|数据可视化"],
    ["J016", "项目协调专员", "协同创新", "协调多方资源，撰写项目材料并跟踪任务进度", "沟通与协作|英语沟通|Excel 数据处理|运营策划"],
    ["J017", "电商市场研究", "潮流消费", "分析消费趋势、竞品和平台数据，提出运营建议", "市场研究|跨境电商|Excel 数据处理|数据可视化"],
    ["J018", "AI 数据助理", "启明智能", "使用 AI 和 Python 处理数据，生成可复核的分析报告", "AI 工具应用|Python 数据分析|数据可视化|SQL 数据库"]
  ];

  var DEMO_COURSES = [
    ["大学英语", "英语沟通", 64, 78],
    ["商务英语", "英语沟通", 48, 28],
    ["办公软件高级应用", "Excel 数据处理", 32, 72],
    ["市场营销学", "市场研究", 48, 46],
    ["新媒体运营", "运营策划", 48, 62],
    ["国际贸易实务", "跨境电商", 48, 58],
    ["Python 程序设计", "Python 数据分析", 32, 18],
    ["数据可视化实践", "数据可视化", 24, 20],
    ["数据库基础", "SQL 数据库", 32, 14],
    ["创新创业训练", "沟通与协作", 32, 52],
    ["人工智能通识", "AI 工具应用", 16, 18]
  ];

  var state = { jobs: null, courses: null, scenario: { python: 0, ai: 0, practice: false, enterprise: false }, backendResult: null, syncSerial: 0 };
  var esc = function (s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); };
  var skillByKey = Object.fromEntries(SKILLS.map(function (s) { return [s.key, s]; }));
  var skillByName = Object.fromEntries(SKILLS.map(function (s) { return [s.name, s]; }));

  function extractSkills(text) {
    var source = String(text || "").toLowerCase();
    return SKILLS.filter(function (skill) {
      return skill.aliases.some(function (alias) { return source.indexOf(alias.toLowerCase()) >= 0; });
    }).map(function (skill) { return skill.key; });
  }

  function normalizeJobs(rows) {
    return rows.map(function (r, i) {
      var values = Array.isArray(r) ? r : Object.values(r);
      var description = values[3] || values[2] || "";
      var explicit = values[4] || "";
      return { id: String(values[0] || "J" + String(i + 1).padStart(3, "0")), title: String(values[1] || "未命名岗位"), company: String(values[2] || "未知企业"), description: String(description), skills: explicit ? explicit.split(/[|,，、]/).map(function (v) { return skillByName[v.trim()]?.key || v.trim(); }).filter(Boolean) : extractSkills(description), source: "岗位数据导入" };
    });
  }

  function demandBySkill(jobs) {
    var counts = Object.fromEntries(SKILLS.map(function (s) { return [s.key, 0]; }));
    jobs.forEach(function (job) { Array.from(new Set(job.skills || [])).forEach(function (key) { if (counts[key] != null) counts[key]++; }); });
    return counts;
  }

  function coverageBySkill(courses, scenario) {
    var out = Object.fromEntries(SKILLS.map(function (s) { return [s.key, 0]; }));
    courses.forEach(function (course) { var skill = skillByName[course.skill] || skillByKey[course.skill]; if (skill) out[skill.key] = Math.max(out[skill.key], Number(course.coverage) || 0); });
    out.python = Math.min(100, out.python + Number(scenario.python || 0) * 7 + (scenario.practice ? 18 : 0) + (scenario.enterprise ? 6 : 0));
    out.ai = Math.min(100, out.ai + Number(scenario.ai || 0) * 7 + (scenario.practice ? 10 : 0) + (scenario.enterprise ? 8 : 0));
    out.visual = Math.min(100, out.visual + (scenario.practice ? 10 : 0));
    return out;
  }

  function evaluate(jobs, courses, scenario) {
    var demand = demandBySkill(jobs), coverage = coverageBySkill(courses, scenario), total = jobs.length || 1;
    var rows = SKILLS.map(function (skill) {
      var wanted = Math.round(demand[skill.key] / total * 100), covered = coverage[skill.key];
      return { key: skill.key, name: skill.name, demand: demand[skill.key], wanted: wanted, coverage: covered, gap: Math.max(0, wanted - covered), evidence: jobs.filter(function (j) { return (j.skills || []).includes(skill.key); }).map(function (j) { return j.id; }) };
    }).sort(function (a, b) { return b.gap - a.gap || b.demand - a.demand; });
    var matchRate = Math.round(rows.reduce(function (sum, r) { return sum + Math.min(r.coverage, r.wanted || 0); }, 0) / Math.max(1, rows.reduce(function (sum, r) { return sum + (r.wanted || 0); }, 0)) * 100);
    return { rows: rows, demand: demand, coverage: coverage, matchRate: matchRate, gapCount: rows.filter(function (r) { return r.gap >= 10; }).length, trackedJobs: jobs.length, generatedAt: new Date().toISOString() };
  }

  function sample() { return { jobs: normalizeJobs(DEMO_JOBS), courses: DEMO_COURSES.map(function (r) { return { name: r[0], skill: r[1], hours: r[2], coverage: r[3] }; }) }; }

  function bar(value, max, color) { var width = max ? Math.max(4, Math.round(value / max * 100)) : 0; return '<span class="career-bar"><i style="width:' + width + '%;background:' + color + '"></i></span>'; }
  function metric(label, value, sub, tone) { return '<div class="career-metric"><span>' + esc(label) + '</span><strong class="' + (tone || '') + '">' + esc(value) + '</strong><small>' + esc(sub || "") + '</small></div>'; }
  function getRows() { return state.backendResult || evaluate(state.jobs || sample().jobs, state.courses || sample().courses, state.scenario); }

  function render() {
    var el = document.getElementById("careerPage"); if (!el) return;
    var result = getRows(), max = Math.max.apply(null, result.rows.map(function (r) { return r.wanted; }).concat([1]));
    var topGaps = result.rows.filter(function (r) { return r.gap > 0; }).slice(0, 6);
    var current = state.jobs ? "当前数据" : "内置脱敏演示数据";
    var computeMode = state.backendResult ? "后端可复核计算" : "本地可复核计算";
    el.innerHTML = '<div class="career-head"><div><p class="career-kicker">数览（DataLens）· 人才需求分析</p><h1>从岗位需求到培养决策</h1><p class="career-lead">把岗位数据、课程覆盖和培养方案放进同一条可追溯分析链，先发现技能缺口，再模拟改方案后的影响。</p></div><div class="career-actions"><button class="ghost" id="careerSample">载入演示数据</button><label class="career-upload">导入岗位表<input id="careerFile" type="file" accept=".csv,.xlsx,.xls" hidden></label><button class="primary" id="careerReport">生成决策摘要</button></div></div>' +
      '<div class="career-source-note"><span class="career-dot"></span>' + esc(current) + ' · ' + esc(computeMode) + ' · 结果只基于当前可见数据 · <button class="text-link" id="careerLineageBtn">查看数据血缘</button></div>' +
      '<section class="career-metrics">' + metric("跟踪岗位", result.trackedJobs, "岗位记录") + metric("识别技能", SKILLS.length, "技能词表") + metric("培养匹配度", result.matchRate + "%", "按技能需求加权", result.matchRate >= 70 ? "good" : "warn") + metric("重点缺口", result.gapCount, "需求占比高于课程覆盖", result.gapCount ? "warn" : "good") + '</section>' +
      '<section class="career-grid"><article class="card career-card career-demand"><div class="career-card-title"><div><h2>技能需求与课程覆盖</h2><p>需求来自岗位描述和技能标签，覆盖率来自课程与培养活动记录。</p></div><span class="career-legend"><i class="legend-demand"></i>岗位需求 <i class="legend-cover"></i>课程覆盖</span></div><div class="career-table"><div class="career-row career-row-head"><span>技能</span><span>需求占比</span><span>岗位数</span><span>覆盖率</span><span>缺口</span></div>' + result.rows.map(function (r) { return '<div class="career-row"><strong>' + esc(r.name) + '</strong><span>' + bar(r.wanted, max, "var(--career-blue)") + '<b>' + r.wanted + '%</b></span><span>' + r.demand + '</span><span>' + bar(r.coverage, 100, "var(--career-green)") + '<b>' + r.coverage + '%</b></span><span class="' + (r.gap >= 10 ? "gap-high" : "") + '">' + (r.gap ? "+" + r.gap + "%" : "—") + '</span></div>'; }).join("") + '</div></article>' +
      '<article class="card career-card career-gap"><div class="career-card-title"><div><h2>优先培养建议</h2><p>系统把需求证据和课程覆盖差距合并排序。</p></div></div><div class="career-gap-list">' + (topGaps.length ? topGaps.map(function (r, i) { return '<div class="career-gap-item"><b>' + (i + 1) + '</b><div><strong>' + esc(r.name) + '</strong><p>岗位需求 ' + r.wanted + '%，课程覆盖 ' + r.coverage + '%，建议补足 ' + r.gap + ' 个百分点</p></div><button class="text-link career-evidence" data-skill="' + r.key + '">证据 ' + r.evidence.length + ' 条</button></div>'; }).join("") : '<p class="career-empty">当前没有明显技能缺口。</p>') + '</div></article></section>' +
      '<section class="career-grid career-bottom"><article class="card career-card career-sim"><div class="career-card-title"><div><h2>培养方案情景推演</h2><p>拖动方案参数，观察技能匹配度和重点缺口如何变化。</p></div><span class="scenario-tag">可撤销模拟</span></div><div class="scenario-controls"><label>Python 数据分析实践课 <input id="careerPython" type="range" min="0" max="4" step="1" value="' + state.scenario.python + '"><b id="careerPythonValue">' + state.scenario.python + ' 学时单元</b></label><label>AI 工具应用工作坊 <input id="careerAi" type="range" min="0" max="4" step="1" value="' + state.scenario.ai + '"><b id="careerAiValue">' + state.scenario.ai + ' 学时单元</b></label><label class="scenario-check"><input id="careerPractice" type="checkbox" ' + (state.scenario.practice ? "checked" : "") + '> 增加跨专业数据分析实践项目</label><label class="scenario-check"><input id="careerEnterprise" type="checkbox" ' + (state.scenario.enterprise ? "checked" : "") + '> 引入企业真实案例周</label></div><div id="careerScenarioResult" class="scenario-result"><strong>当前方案匹配度 ' + result.matchRate + '%</strong><span>改变参数后，系统会重算课程覆盖并标出新的缺口。</span></div></article>' +
      '<article class="card career-card career-lineage" id="careerLineage"><div class="career-card-title"><div><h2>数据血缘与结论依据</h2><p>每个结论都能回到数据源和处理步骤。</p></div></div><div class="lineage-list"><div><b>01</b><span><strong>岗位数据</strong><small>' + result.trackedJobs + ' 条脱敏岗位记录</small></span><em>已载入</em></div><div><b>02</b><span><strong>技能抽取</strong><small>词表匹配与岗位技能标签合并</small></span><em>可复核</em></div><div><b>03</b><span><strong>课程覆盖</strong><small>' + (state.courses || sample().courses).length + ' 条课程与培养活动记录</small></span><em>已计算</em></div><div><b>04</b><span><strong>决策建议</strong><small>需求占比 − 课程覆盖率，模拟方案可追踪</small></span><em>已生成</em></div></div></article></section>';
    bind();
  }

  function bind() {
    var file = document.getElementById("careerFile");
    document.getElementById("careerSample").onclick = function () { var s = sample(); state.jobs = s.jobs; state.courses = s.courses; state.scenario = { python: 0, ai: 0, practice: false, enterprise: false }; state.backendResult = null; render(); syncBackend(); };
    document.getElementById("careerReport").onclick = exportReport;
    document.getElementById("careerLineageBtn").onclick = function () { document.getElementById("careerLineage").scrollIntoView({ behavior: "smooth", block: "center" }); };
    ["careerPython", "careerAi", "careerPractice", "careerEnterprise"].forEach(function (id) { var x = document.getElementById(id); x.oninput = x.onchange = function () { state.scenario.python = Number(document.getElementById("careerPython").value); state.scenario.ai = Number(document.getElementById("careerAi").value); state.scenario.practice = document.getElementById("careerPractice").checked; state.scenario.enterprise = document.getElementById("careerEnterprise").checked; state.backendResult = null; var r = evaluate(state.jobs || sample().jobs, state.courses || sample().courses, state.scenario); document.getElementById("careerPythonValue").textContent = state.scenario.python + " 学时单元"; document.getElementById("careerAiValue").textContent = state.scenario.ai + " 学时单元"; var base = evaluate(state.jobs || sample().jobs, state.courses || sample().courses, { python: 0, ai: 0, practice: false, enterprise: false }); var delta = r.matchRate - base.matchRate; document.getElementById("careerScenarioResult").innerHTML = "<strong>模拟方案匹配度 " + r.matchRate + "%（" + (delta >= 0 ? "+" : "") + delta + "）</strong><span>缺口技能 " + r.gapCount + " 项，调整只影响当前推演，不会改写原始数据。</span>"; syncBackend(); }; });
    document.querySelectorAll(".career-evidence").forEach(function (button) {
      button.onclick = function () {
        var key = button.dataset.skill;
        var r = getRows().rows.find(function (x) { return x.key === key; });
        var names = (state.jobs || sample().jobs).filter(function (j) { return j.skills.includes(key); }).slice(0, 8).map(function (j) { return j.id + " evidence " + j.title; });
        var box = document.createElement("dialog");
        box.className = "surface compact";
        box.innerHTML = '<div class="surface-inner"><div class="surface-head"><h2>' + esc(r.name) + ' evidence</h2><button class="icon-btn" data-close>×</button></div><div class="surface-content"><p class="muted">岗位被技能词表识别，导出前请人工抽查原始文本。</p><ul class="career-evidence-list">' + names.map(esc).map(function (n) { return "<li>" + n + "</li>"; }).join("") + '</ul></div><div class="surface-actions"><button data-close class="primary">关闭</button></div></div>';
        document.body.appendChild(box);
        box.querySelectorAll("[data-close]").forEach(function (x) { x.onclick = function () { box.close(); box.remove(); }; });
        box.showModal();
      };
    });
    file.onchange = function () { var f = file.files && file.files[0]; if (!f) return; var reader = new FileReader(); reader.onload = function (e) { try { var wb = root.XLSX.read(e.target.result, { type: "array" }); var rows = root.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" }); state.jobs = normalizeJobs(rows.slice(1)); state.courses = state.courses || sample().courses; state.backendResult = null; render(); syncBackend(); } catch (err) { window.alert("岗位表解析失败：" + err.message); } }; reader.readAsArrayBuffer(f); };
  }

  function syncBackend() {
    var backend = V.backend;
    if (!backend || !backend.online || !backend.career || typeof backend.careerAnalyze !== "function") return;
    var id = ++state.syncSerial;
    var s = sample();
    var jobs = state.jobs || s.jobs;
    var courses = state.courses || s.courses;
    backend.careerAnalyze(jobs, courses, state.scenario).then(function (result) {
      if (id !== state.syncSerial || !result || !Array.isArray(result.rows)) return;
      state.backendResult = result;
      render();
    }).catch(function () {
      // 本地计算已经完整可用，后端暂时不可达时保持当前结果。
    });
  }

  function exportReport() {
    var r = getRows(), lines = ["# 数览人才需求决策摘要", "", "生成时间：" + new Date().toLocaleString(), "", "## 核心结果", "", "- 跟踪岗位：" + r.trackedJobs + " 条", "- 技能培养匹配度：" + r.matchRate + "%", "- 重点缺口：" + r.gapCount + " 项", "", "## 优先培养建议", ""];
    r.rows.filter(function (x) { return x.gap > 0; }).slice(0, 6).forEach(function (x) { lines.push("- " + x.name + "：岗位需求 " + x.wanted + "%，课程覆盖 " + x.coverage + "%，缺口 " + x.gap + " 个百分点"); });
    lines.push("", "## 数据血缘", "", "岗位数据 → 技能抽取 → 课程覆盖计算 → 缺口排序 → 情景推演。", "", "说明：本摘要只表达数据支持的相关关系，不把相关性解释为因果关系。");
    var blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" }), a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "数览_人才需求决策摘要.md"; a.click(); URL.revokeObjectURL(a.href);
  }

  V.career = { SKILLS: SKILLS, extractSkills: extractSkills, normalizeJobs: normalizeJobs, demandBySkill: demandBySkill, coverageBySkill: coverageBySkill, evaluate: evaluate, sample: sample, init: function () { var s = sample(); state.jobs = null; state.courses = s.courses; state.backendResult = null; render(); syncBackend(); } };
})(window);
