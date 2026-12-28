/* 投屏只接收固定文案与汇总数字，复用大屏的全屏、轮播与编排。 */
(function (root) {
  "use strict";
  const V = root.Viz, R = V.reconcile, F = V.auditFiles;
  const palette = ["#5ce0c7", "#ffc365", "#ff807f"];
  const states = ["ok", "missing", "review"];
  function generate(result, demo, delta) {
    const { counts: c, flow: f } = result;
    const groups = F.publicGroups(result).sort((a, b) => (b.total - b.ok) - (a.total - a.ok));
    const causes = Array.from(f.reasons, ([k, n]) => ({ label: R.reasons[k], n })).sort((a, b) => b.n - a.n);
    const kpis = [["应交记录", c.total], ["回收记录", f.received], ["已核验", c.ok],
      ["未匹配", c.missing], ["待复核", c.review], ["未归属", c.extra]].map(([label, value]) => ({ label, value }));
    const first = groups[0];
    const detail = first && first.total > first.ok && groups.length > 1 ?
      first.name + " 有 " + (first.total - first.ok) + " 条待处理，" +
        (first.review ? "建议先核实其中 " + first.review + " 条异常。" : "提醒前请确认是否使用了最新回收记录。") :
      c.ok === c.total ? "应交记录已全部核验。" : "请先复核异常，再联系未匹配人员。";
    return {
      audit: true, title: "名单核对进度" + (demo ? " · 模拟数据" : ""), generatedAt: Date.now(),
      sections: [
        { moduleType: "kpi", size: "full", title: "本轮概况", kpis },
        { moduleType: "audit", kind: "status", size: "half", title: "核验率",
          rate: F.pct(c.ok, c.total), values: states.map(k => c[k]) },
        { moduleType: "audit", kind: "groups", size: "half", title: groups.length > 8 ? "待处理最多的 8 组" : "分组进度",
          groups: groups.slice(0, 8) },
        { moduleType: "audit", kind: "causes", size: "half", title: "待复核原因", causes, count: c.review },
        { moduleType: "audit", kind: "flow", size: "full", title: "核验数计算",
          values: [f.received, f.unassigned, f.repeats, f.held, f.adopted], text: F.deltaText(delta) || detail },
      ],
    };
  }
  const color = "#bdd0e7";
  const tooltip = { confine: true, backgroundColor: "#122338", borderColor: "#39516e", textStyle: { color:"#fff" } };
  function statusChart(section) {
    return {
      color: palette, animationDuration: 500,
      tooltip: { ...tooltip, trigger: "item", formatter: "{b}　{c} 条 · {d}%" },
      title: { text: section.rate, subtext: "已核验 / 应交", left: "center", top: "32%", itemGap: 8,
        textStyle: { color: "#e7f3ff", fontSize: 32 }, subtextStyle: { color, fontSize: 12 } },
      legend: { bottom: 4, icon: "circle", itemWidth: 9, itemGap: 15, selectedMode: false, textStyle: {color} },
      series: [{type: "pie", radius: ["56%", "73%"], center: ["50%", "43%"], label: {show:false}, avoidLabelOverlap: true,
        itemStyle:{borderWidth: 3, borderColor:"#142138", borderRadius: 4},
        data: states.map((k,i) => ({ name:R.labels[k], value:section.values[i] })) }],
    };
  }
  function groupsChart(groups) {
    return {
      color: palette, animationDuration: 450, tooltip:{ ...tooltip, trigger:"axis", axisPointer:{type:"shadow"} },
      grid: { left: 64, right: 58, top: 10, bottom: 12 },
      yAxis: {type:"category", data:groups.map(g => g.name), inverse:true, axisLine:{show:false},
        axisLabel:{color, interval:0}, axisTick:{show:false}},
      xAxis:{ type:"value", show:false, max:100 },
      series: states.map((k,i) => ({
        type: "bar", name:R.labels[k], stack:"progress", barMaxWidth:18, itemStyle:{borderRadius:i === 0 ? [5,0,0,5] : [0,0,0,0]},
        data: groups.map(g => 100 * g[k] / g.total),
        tooltip: { valueFormatter: n => +n.toFixed(1) + "%" },
        label: { show: i === 2, position:"right", distance:8, color:"#e9f4ff", formatter: p => F.pct(groups[p.dataIndex].ok, groups[p.dataIndex].total) },
      })),
    };
  }
  function render(el, sec) {
    const {esc} = V.ui;
    el.classList.add("ab-" + sec.kind);
    el.innerHTML = '<div class="dsec-head"><span class="dsec-title">' + esc(sec.title) + "</span></div>";
    const note = text => el.insertAdjacentHTML("beforeend", '<div class="ab-note">' + esc(text) + "</div>");
    const empty = text => el.insertAdjacentHTML("beforeend", '<div class="ab-empty">' + esc(text) + "</div>");
    if (sec.kind === "flow") {
      const labels = ["回收记录","未归属","重复多交","未通过编号","已核验"];
      el.insertAdjacentHTML("beforeend", '<div class="ab-equation">' + sec.values.map((value, i) =>
        (i ? '<span aria-hidden="true">' + (i === 4 ? "=" : "−") + "</span>" : "") +
        "<div><b>" + esc(value) + "</b>" + labels[i] + "</div>").join("") + "</div>");
      note(sec.text);
    } else if (sec.kind === "causes") {
      if (!sec.causes.length) empty("目前没有待复核记录");
      else el.insertAdjacentHTML("beforeend", '<div class="ab-reasons">' + sec.causes.map(c =>
        '<div><span>' + esc(c.label) + '</span><b>' + esc(c.n) + '</b><div><i style="width:' +
        Number(100 * c.n / sec.count) + '%"></i></div></div>').join("") + "</div>");
      note("每条名单记录按首个未通过的原因计一次");
    } else if (sec.kind === "groups" && !sec.groups.length) {
      empty("存在不足 5 条记录的组，已隐藏分组明细");
      note("小组人数较少时请谨慎分享统计结果");
    } else {
      const box = document.createElement("div");
      box.className = "dchart";
      el.append(box);
      const status = sec.kind === "status";
      const chart = root.echarts.init(box);
      chart.setOption(status ? statusChart(sec) : groupsChart(sec.groups));
      note(status ? "未归属回收记录不计入应交总数" : "数字为核验率，组号依名单首次出现顺序排列");
    }
  }
  V.auditBoard = { generate, render };
})(typeof self !== "undefined" ? self : globalThis);
