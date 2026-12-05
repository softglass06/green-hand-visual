/* charts.js —— ChartSpec 构建 + ECharts 渲染。
 * ChartSpec = { type, title, data, options }，是 charts 与 export 的共用契约。
 * P1 覆盖柱状图 / 饼图 / 折线图；其余图型在 P2 补齐。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  var PALETTE = [
    "#5eead4", "#38bdf8", "#a78bfa", "#f472b6", "#fbbf24",
    "#4ade80", "#f87171", "#93c5fd", "#fda4af", "#86efac",
  ];

  var TYPE_NAMES = { bar: "柱状图", pie: "饼图", line: "折线图" };

  var AGG_NAMES = { sum: "求和", avg: "平均", count: "计数", min: "最小", max: "最大" };

  /** 由用户选择构造 ChartSpec（数据在此处完成聚合） */
  function buildSpec(ds, sel) {
    var agg = sel.agg || "sum";
    var data = Viz.analyze.aggregate(ds, sel.xKey, sel.yKey, agg);
    var xName = columnName(ds, sel.xKey);
    var yName = columnName(ds, sel.yKey);
    var title = yName + " · 按" + xName + AGG_NAMES[agg];
    return {
      type: sel.chartType || "bar",
      title: title,
      data: data,
      options: { xKey: sel.xKey, yKey: sel.yKey, agg: agg },
    };
  }

  function columnName(ds, key) {
    for (var i = 0; i < ds.columns.length; i++) {
      if (ds.columns[i].key === key) return ds.columns[i].name;
    }
    return key;
  }

  /** 把 ChartSpec 翻译成 ECharts option（浅色/深色由 theme 控制配色） */
  function toEChartsOption(spec) {
    var d = spec.data;
    var cats = d.categories, vals = d.values;

    if (spec.type === "pie") {
      return {
        backgroundColor: "transparent",
        color: PALETTE,
        tooltip: { trigger: "item", formatter: "{b}: {c} ({d}%)" },
        legend: {
          type: "scroll", orient: "vertical", right: 10, top: "middle",
          textStyle: { color: "#93a1b5" },
        },
        series: [{
          type: "pie", radius: ["38%", "66%"], center: ["42%", "50%"],
          itemStyle: { borderColor: "#0d1016", borderWidth: 1 },
          label: { color: "#c7d2e0" },
          data: cats.map(function (c, i) { return { name: c, value: vals[i] }; }),
        }],
      };
    }

    var rotate = cats.length > 8 ? 30 : 0;
    var seriesType = spec.type === "line" ? "line" : "bar";
    return {
      backgroundColor: "transparent",
      color: PALETTE,
      tooltip: { trigger: "axis" },
      grid: { left: 8, right: 20, top: 24, bottom: 0, containLabel: true },
      xAxis: {
        type: "category", data: cats,
        axisLabel: { color: "#93a1b5", rotate: rotate, interval: 0 },
        axisLine: { lineStyle: { color: "#2a3341" } },
      },
      yAxis: {
        type: "value",
        axisLabel: { color: "#93a1b5" },
        splitLine: { lineStyle: { color: "#242c39" } },
      },
      series: [{
        name: spec.title, type: seriesType, data: vals,
        smooth: spec.type === "line",
        barMaxWidth: 46,
        itemStyle: { borderColor: "transparent" },
      }],
    };
  }

  /** 渲染到容器，返回 ECharts 实例 */
  function render(el, spec) {
    if (typeof echarts === "undefined") throw new Error("图表组件未加载");
    var chart = echarts.getInstanceByDom(el) || echarts.init(el);
    chart.setOption(toEChartsOption(spec), true);
    return chart;
  }

  Viz.charts = {
    PALETTE: PALETTE,
    TYPE_NAMES: TYPE_NAMES,
    AGG_NAMES: AGG_NAMES,
    buildSpec: buildSpec,
    toEChartsOption: toEChartsOption,
    render: render,
  };
})(typeof self !== "undefined" ? self : globalThis);
