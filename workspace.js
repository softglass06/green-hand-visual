/* Page navigation and presentation settings for the desktop and file:// editions. */
(function (root) {
  "use strict";
  const V = root.Viz, { $, icon, dialog, hydrate } = V.ui;
  const pages = { audit: "名单核对", data: "数据管理", charts: "图表分析", text: "文本分析", board: "大屏与报告", career: "人才决策" };
  const mobile = () => matchMedia("(max-width: 940px)").matches;

  function closeSide() {
    document.body.classList.remove("show-side");
    $("sideToggle").setAttribute("aria-expanded", String(!mobile() && !document.body.classList.contains("no-side")));
  }
  function resizeCharts() {
    if (!root.echarts) return;
    document.querySelectorAll("[_echarts_instance_]").forEach(el => {
      if (el.clientWidth && el.clientHeight) root.echarts.getInstanceByDom(el)?.resize({width:"auto", height:"auto"});
    });
  }
  function go(page, ensure = true) {
    if (!Object.hasOwn(pages, page)) page = "data";
    const changed = document.body.dataset.page !== page;
    document.body.dataset.page = page;
    closeSide();
    $("currentPage").textContent = $("analysisTitle").textContent = pages[page];
    document.querySelectorAll(".nav-list button").forEach(el => {
      if (el.dataset.page === page) el.setAttribute("aria-current", "page");
      else el.removeAttribute("aria-current");
    });
    $("tableMode").style.display = page === "text" ? "none" : "";
    $("textMode").style.display = page === "text" ? "" : "none";
    if (ensure && ["data", "charts"].includes(page)) V.app.ensureTable();
    if (page === "charts") {
      const empty = !V.app.workspace().items.some(it => it.kind === "table");
      $("chartEmpty").hidden = !empty;
      $("chartPanel").hidden = empty;
      $("askCard").hidden = empty;
    }
    if (changed || ensure) window.scrollTo(0, 0);
    if (changed) resizeCharts();
    else requestAnimationFrame(resizeCharts);
  }
  function themeIcon() {
    $("themeToggle").innerHTML = icon($("theme").value === "light" ? "moon" : "sun", 18);
  }
  function help() {
    const el = dialog("使用指南", '<div class="guide-copy">' +
      "<h3>1　导入两张表</h3><p>点击“新建核对”，选择应交名单与回收表。可分别上传、选择同一工作簿的两张表，或用项目中已有的数据源。</p>" +
      "<p>只有文件时，点“按文件名核对”，选择多份材料或一个文件夹。请用 202501001_林知夏.pdf 这类文件名，只会保存文件名、大小、修改时间和识别结果。</p>" +
      "<h3>2　选好规则</h3><p>优先用学号、工号等唯一编号匹配，再选姓名等字段交叉核验。勾选必填附件列可发现只填了名字的空提交。</p>" +
      "<h3>3　检查疑点</h3><p>点击进度图或分组条查看名单，点“复核”对照原表。确认后采纳一条，或标记未交。复核记录可以撤销。</p>" +
      "<h3>4　跟进与汇报</h3><p>按班级筛选后可导出跟进清单。有新提交时用“更新回收表”导入最新全表，比较变化。通过“保存项目”保留任务，下次打开继续。</p>" +
      "<h3>人才决策</h3><p>从“人才决策”载入岗位和课程演示数据，查看技能缺口、证据和培养方案推演。推演只改变当前方案，不改写原始数据。</p>" +
      "<h3>其他分析</h3><p>从“数据管理”导入单表、添加文本或关联多表。再到“图表分析”选择图型、预测趋势，或打开“大屏与报告”汇总项目数据。示例任务不会自动混入项目。</p></div>",
      '<button data-close>关闭</button><button class="primary" id="guideNew">新建核对</button>');
    el.querySelector("#guideNew").onclick = () => { el.close(); V.auditWizard.open("new"); };
  }
  function privacy() {
    dialog("数据和隐私", '<div class="guide-copy"><h3>名单核对在本机完成</h3>' +
      "<p>表格读取、编号匹配和复核不会调用外部大模型。桌面版在本机额外排查编号和姓名同时存在笔误的候选。</p>" +
      "<h3>离开前请保存项目</h3><p>当前任务只在本次会话中。项目文件含原始表格、图表和复核记录，未加密。通用分析的图表偏好和大屏模板保存在本机。</p>" +
      "<h3>投屏和分享</h3><p>明细旁的眼睛按钮可以遮住名单身份字段。内部 Excel 仍含原始信息。对外可使用汇总简报，导出前请判断小组人数是否过少。</p>" +
      "<h3>可选联网功能</h3><p>抓取网页、远程数据库、开放数据和第三方大模型会访问相应服务。请勿把敏感数据用于外部问数。</p></div>",
      '<button data-close class="primary">知道了</button>');
  }

  function bind() {
    hydrate();
    $("extraSources").hidden = !V.backend.online;
    $("runtime").textContent = V.backend.online ? "本地服务已连接" : "本地离线模式";
    $("localStatus").onclick = privacy;
    $("help").onclick = help;
    $("quickAdd").onclick = () => $("file").click();
    $("drop").onkeydown = e => {
      if (["Enter", " "].includes(e.key)) { e.preventDefault(); $("file").click(); }
    };
    $("viewCharts").onclick = () => go("charts");
    $("theme").onchange = themeIcon;
    $("themeToggle").onclick = () => {
      $("theme").value = $("theme").value === "light" ? "dark" : "light";
      $("theme").dispatchEvent(new Event("change"));
    };
    new MutationObserver(themeIcon).observe(document.body, { attributes: true, attributeFilter: ["data-theme"] });
    V.charts.setTheme($("theme").value);
    document.querySelectorAll(".nav-list button").forEach(el => { el.onclick = () => go(el.dataset.page); });
    $("sideToggle").onclick = () => {
      if (mobile()) {
        document.body.classList.toggle("show-side");
        $("sideToggle").setAttribute("aria-expanded", String(document.body.classList.contains("show-side")));
        $("closeSide").focus();
      } else {
        document.body.classList.toggle("no-side");
        closeSide(); requestAnimationFrame(resizeCharts);
      }
    };
    $("closeSide").onclick = $("sideShade").onclick = closeSide;
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) closeSide(); });
    let delay;
    window.addEventListener("resize", () => {
      clearTimeout(delay);
      delay = setTimeout(() => { if (!mobile()) closeSide(); resizeCharts(); }, 150);
    });
    $("chartEmpty").onclick = () => $("file").click();
    V.app.renderPool();
    V.audit.init();
    V.career?.init();
    go("audit");
  }
  V.shell = { go, closeSide, resizeCharts };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})(window);
