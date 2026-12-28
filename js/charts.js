/* charts.js —— ChartSpec 构建 + ECharts 渲染（P2 补全全图型）。
 * ChartSpec = { type, title, data, options }，是 charts 与 export 的共用契约。
 * 图型：bar / pie / line / area / scatter / radar / heatmap / gauge。
 * 支持浅色/深色主题与多套配色。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});

  var PALETTES = [
    ["#5eead4", "#38bdf8", "#a78bfa", "#f472b6", "#fbbf24", "#4ade80", "#f87171", "#93c5fd", "#fda4af", "#86efac"],
    ["#f97316", "#fbbf24", "#fde68a", "#fb7185", "#f43f5e", "#fda4af", "#f87171", "#fca5a5", "#fcd34d", "#fed7aa"],
    ["#93c5fd", "#60a5fa", "#3b82f6", "#c4b5fd", "#a78bfa", "#e0e7ff", "#7dd3fc", "#818cf8", "#38bdf8", "#a5b4fc"],
    ["#86efac", "#4ade80", "#22c55e", "#a3e635", "#facc15", "#2dd4bf", "#99f6e4", "#d9f99d", "#bef264", "#6ee7b7"],
  ];

  var THEMES = {
    dark: { text: "#e6ecf5", dim: "#93a1b5", line: "#2a3341", split: "#242c39", bg: "#0d1016" },
    light: { text: "#1f2937", dim: "#6b7280", line: "#d1d5db", split: "#f3f4f6", bg: "#ffffff" },
  };

  var TYPE_NAMES = {
    bar: "柱状图", pie: "饼图", line: "折线图", area: "面积图",
    scatter: "散点图", radar: "雷达图", heatmap: "热力图", gauge: "仪表盘",
  };
  var AGG_NAMES = { sum: "求和", avg: "平均", count: "计数", min: "最小", max: "最大" };

  var _theme = "dark";
  var _palette = 0;

  function setTheme(t) { if (THEMES[t]) _theme = t; }
  function getTheme() { return _theme; }
  function setPalette(i) { if (PALETTES[i]) _palette = i; }
  function getPalette() { return _palette; }

  function colName(ds, key) {
    var c = Viz.analyze.columnByKey(ds, key);
    return c ? c.name : key;
  }

  // ---------- 各图型的数据构建 ----------

  function scatterPoints(ds, xKey, yKey) {
    var pts = [];
    for (var i = 0; i < ds.rows.length; i++) {
      var x = Viz.analyze.toNumber(ds.rows[i][xKey]);
      var y = Viz.analyze.toNumber(ds.rows[i][yKey]);
      if (x != null && y != null) pts.push([x, y]);
      if (pts.length >= 500) break;
    }
    return pts;
  }

  function radarData(ds, xKey) {
    var numCols = ds.columns.filter(function (c) { return Viz.analyze.isNumericLike(c.type); }).slice(0, 8);
    var indicators = numCols.map(function (c) {
      var vals = Viz.dataset.columnValues(ds, c.key);
      var max = 0;
      for (var i = 0; i < vals.length; i++) { var n = Viz.analyze.toNumber(vals[i]); if (n != null && n > max) max = n; }
      return { name: c.name, max: Math.ceil(max * 1.2) || 1 };
    });
    var groups = {};
    var hasX = xKey && ds.columns.some(function (c) { return c.key === xKey; });
    ds.rows.forEach(function (r) {
      var g = hasX ? (String(r[xKey]).trim() || "(空)") : "整体";
      if (!groups[g]) groups[g] = numCols.map(function () { return []; });
      numCols.forEach(function (c, idx) {
        var n = Viz.analyze.toNumber(r[c.key]);
        if (n != null) groups[g][idx].push(n);
      });
    });
    var series = Object.keys(groups).map(function (g) {
      var value = groups[g].map(function (arr) {
        return arr.length ? arr.reduce(function (a, b) { return a + b; }, 0) / arr.length : 0;
      });
      return { name: g, value: value };
    });
    return { indicators: indicators, series: series };
  }

  function heatmapData(ds, xKey, yKey, zKey, agg) {
    var xCats = [], yCats = [], seenX = {}, seenY = {}, cells = {};
    ds.rows.forEach(function (r) {
      var x = String(r[xKey]).trim() || "(空)";
      var y = String(r[yKey]).trim() || "(空)";
      var z = Viz.analyze.toNumber(r[zKey]);
      if (z == null) return;
      if (!seenX[x]) { seenX[x] = true; xCats.push(x); }
      if (!seenY[y]) { seenY[y] = true; yCats.push(y); }
      var k = x + "\u0001" + y;
      if (!cells[k]) cells[k] = [];
      cells[k].push(z);
    });
    var values = [];
    for (var i = 0; i < xCats.length; i++) {
      for (var j = 0; j < yCats.length; j++) {
        var arr = cells[xCats[i] + "\u0001" + yCats[j]] || [];
        var v = 0;
        if (arr.length) {
          if (agg === "avg") v = arr.reduce(function (a, b) { return a + b; }, 0) / arr.length;
          else if (agg === "count") v = arr.length;
          else if (agg === "max") v = Math.max.apply(null, arr);
          else if (agg === "min") v = Math.min.apply(null, arr);
          else v = arr.reduce(function (a, b) { return a + b; }, 0);
        }
        values.push([i, j, v]);
      }
    }
    return { xCats: xCats, yCats: yCats, values: values };
  }

  function gaugeValue(ds, yKey, agg) {
    var vals = Viz.dataset.columnValues(ds, yKey).map(Viz.analyze.toNumber).filter(function (n) { return n != null; });
    if (!vals.length) return 0;
    if (agg === "avg") return vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
    if (agg === "count") return vals.length;
    if (agg === "min") return Math.min.apply(null, vals);
    if (agg === "max") return Math.max.apply(null, vals);
    return vals.reduce(function (a, b) { return a + b; }, 0);
  }

  /** 由用户选择构造 ChartSpec（后端在线时数据由 /api/chart 算好，离线在此本地算） */
  function buildSpec(ds, sel) {
    var type = sel.chartType || "bar";
    var agg = sel.agg || "sum";
    var pre = sel.preaggregated || null;
    var data, title;

    if (type === "scatter") {
      data = pre || { points: scatterPoints(ds, sel.xKey, sel.yKey) };
      title = colName(ds, sel.yKey) + " 与 " + colName(ds, sel.xKey) + " 的关系";
    } else if (type === "radar") {
      data = pre || radarData(ds, sel.xKey);
      title = "多指标对比（雷达图）";
    } else if (type === "heatmap") {
      data = pre || heatmapData(ds, sel.xKey, sel.zKey, sel.yKey, agg);
      title = colName(ds, sel.yKey) + " 热力图（" + colName(ds, sel.xKey) + " × " + colName(ds, sel.zKey) + "）";
    } else if (type === "gauge") {
      data = pre || { value: gaugeValue(ds, sel.yKey, agg), name: colName(ds, sel.yKey) };
      title = colName(ds, sel.yKey) + "（" + (AGG_NAMES[agg] || agg) + "）";
    } else {
      data = pre || Viz.analyze.aggregate(ds, sel.xKey, sel.yKey, agg, sel.limit);
      title = (agg === "count" ? "记录数" : colName(ds, sel.yKey)) + " · 按" + colName(ds, sel.xKey) + (AGG_NAMES[agg] || agg);
    }

    return {
      type: type,
      title: title,
      data: data,
      options: { xKey: sel.xKey, yKey: sel.yKey, zKey: sel.zKey, agg: agg },
    };
  }

  // ---------- ChartSpec → ECharts option ----------

  function themeColors() { return THEMES[_theme] || THEMES.dark; }
  var LIGHT_PALETTE = ["#4263e9", "#18a991", "#ee9c31", "#ef716c", "#8365df", "#329fd2", "#db6097", "#81b44b"];
  function palette() {
    if (_theme === "light" && _palette === 0) return LIGHT_PALETTE;
    return PALETTES[_palette] || PALETTES[0];
  }

  function baseOption() {
    var c = themeColors();
    return { backgroundColor: "transparent", color: palette(), textStyle: { color: c.text } };
  }

  function axisCategory(data, rotate) {
    var c = themeColors();
    return {
      type: "category", data: data,
      axisLabel: { color: c.dim, rotate: rotate, interval: 0 },
      axisLine: { lineStyle: { color: c.line } },
    };
  }
  function axisValue() {
    var c = themeColors();
    return { type: "value", axisLabel: { color: c.dim }, splitLine: { lineStyle: { color: c.split } } };
  }

  function toEChartsOption(spec) {
    var d = spec.data;
    var c = themeColors();
    var opt = baseOption();

    if (spec.type === "pie") {
      opt.tooltip = { trigger: "item", formatter: "{b}: {c} ({d}%)" };
      opt.legend = { type: "scroll", orient: "vertical", right: 8, top: "middle", textStyle: { color: c.dim } };
      opt.series = [{
        type: "pie", radius: ["38%", "66%"], center: ["42%", "50%"],
        itemStyle: { borderColor: c.bg, borderWidth: 1 },
        label: { color: c.text },
        data: d.categories.map(function (cat, i) { return { name: cat, value: d.values[i] }; }),
      }];
      return opt;
    }

    if (spec.type === "scatter") {
      opt.tooltip = { trigger: "item" };
      opt.grid = { left: 8, right: 20, top: 24, bottom: 0, containLabel: true };
      opt.xAxis = axisValue();
      opt.yAxis = axisValue();
      var scatterSeries = [{ type: "scatter", data: d.points, symbolSize: 9 }];
      if (spec.anomalyPoints && spec.anomalyPoints.length) {
        // P13：异常检测命中的离群点单独一层，红色放大
        opt.legend = { top: 0, textStyle: { color: c.dim } };
        scatterSeries[0].name = "正常点";
        scatterSeries.push({
          name: "离群点", type: "scatter", data: spec.anomalyPoints, symbolSize: 14,
          itemStyle: { color: "#f87171", borderColor: "#7f1d1d", borderWidth: 1 },
        });
      }
      opt.series = scatterSeries;
      return opt;
    }

    if (spec.type === "radar") {
      opt.tooltip = { trigger: "item" };
      opt.radar = {
        indicator: d.indicators,
        axisName: { color: c.dim },
        splitArea: { areaStyle: { color: ["transparent"] } },
        splitLine: { lineStyle: { color: c.split } },
        axisLine: { lineStyle: { color: c.line } },
      };
      opt.series = [{ type: "radar", data: d.series.map(function (s) { return { name: s.name, value: s.value }; }) }];
      return opt;
    }

    if (spec.type === "heatmap") {
      opt.tooltip = { trigger: "item" };
      opt.grid = { left: 8, right: 20, top: 10, bottom: 40, containLabel: true };
      opt.xAxis = axisCategory(d.xCats, d.xCats.length > 8 ? 30 : 0);
      opt.yAxis = axisCategory(d.yCats, 0);
      opt.visualMap = {
        min: 0, max: maxOf(d.values), calculable: true, orient: "horizontal", left: "center", bottom: 0,
        textStyle: { color: c.dim }, inRange: { color: ["#1b212c", "#2dd4bf", "#fbbf24"] },
      };
      opt.series = [{ type: "heatmap", data: d.values, label: { show: false } }];
      return opt;
    }

    if (spec.type === "gauge") {
      var mx = Math.max(10, Math.ceil(d.value * 1.3));
      opt.series = [{
        type: "gauge", min: 0, max: mx,
        progress: { show: true, width: 12 },
        axisLine: { lineStyle: { width: 12, color: [[1, c.split]] } },
        axisLabel: { color: c.dim },
        pointer: { itemStyle: { color: palette()[0] } },
        detail: { valueAnimation: true, formatter: "{value}", color: c.text, fontSize: 26, offsetCenter: [0, "80%"] },
        data: [{ value: Math.round(d.value * 100) / 100, name: d.name }],
      }];
      return opt;
    }

    // bar / line / area
    var rotate = d.categories.length > 8 ? 30 : 0;
    var seriesType = spec.type === "line" || spec.type === "area" ? "line" : "bar";
    opt.tooltip = { trigger: "axis" };
    opt.grid = { left: 8, right: 20, top: 24, bottom: 0, containLabel: true };
    opt.xAxis = axisCategory(d.categories, rotate);
    opt.yAxis = axisValue();
    var series = [{
      name: spec.title, type: seriesType, data: d.values,
      smooth: seriesType === "line",
      areaStyle: spec.type === "area" ? { opacity: 0.25 } : undefined,
      barMaxWidth: 46,
    }];
    var fc = spec.forecast;
    if (fc && fc.categories && fc.categories.length && fc.values) {
      // P13：预测段拼在真实数据后面，用黄色虚线区分；真实系列尾部留空
      var fcCats = d.categories.concat(fc.categories);
      series[0].data = d.values.concat(fc.categories.map(function () { return null; }));
      var pred = d.values.map(function (v, i) { return i === d.values.length - 1 ? v : null; })
        .concat(fc.values);
      series.push({
        name: "预测", type: "line", data: pred, smooth: true,
        symbol: "circle", symbolSize: 5,
        lineStyle: { type: "dashed", width: 2 },
        itemStyle: { color: "#fbbf24" },
      });
      opt.xAxis = axisCategory(fcCats, fcCats.length > 8 ? 30 : 0);
      opt.legend = { top: 0, textStyle: { color: c.dim } };
    }
    opt.series = series;
    return opt;
  }

  function maxOf(values) {
    var m = 0;
    for (var i = 0; i < values.length; i++) if (values[i][2] > m) m = values[i][2];
    return m;
  }

  /** 渲染到容器，返回 ECharts 实例 */
  function render(el, spec) {
    if (typeof echarts === "undefined") throw new Error("图表组件未加载");
    var chart = echarts.getInstanceByDom(el) || echarts.init(el, null,
      el.clientWidth && el.clientHeight ? undefined : { width: 800, height: 350 });
    var option = toEChartsOption(spec);
    if (option.tooltip) option.tooltip.confine = true;
    chart.setOption(option, true);
    return chart;
  }

  /** 词云渲染（wordcloud2.js）。list = [[word, weight], ...]，opts = { palette, shape, backgroundColor } */
  function renderWordcloud(canvas, list, opts) {
    opts = opts || {};
    if (typeof WordCloud === "undefined") throw new Error("词云组件未加载");
    var pal = opts.palette || palette();
    var dpr = Math.min((typeof window !== "undefined" && window.devicePixelRatio) || 1, 2);
    var maxW = 1;
    for (var i = 0; i < list.length; i++) if (list[i][1] > maxW) maxW = list[i][1];
    WordCloud(canvas, {
      list: list,
      gridSize: Math.round(8 * dpr),
      weightFactor: function (size) { return (Math.pow(size / maxW, 0.6) * 58 + 13) * dpr; },
      fontFamily: '"Microsoft YaHei","PingFang SC","SimHei",sans-serif',
      fontWeight: 600,
      color: function () { return pal[Math.floor(Math.random() * pal.length)]; },
      backgroundColor: opts.backgroundColor || "#111620",
      rotateRatio: 0,
      shape: opts.shape || "circle",
      drawOutOfBound: false,
      shrinkToFit: true,
      minFontSize: 11 * dpr,
      wait: 0,
      clearCanvas: true,
    });
  }

  /** 关键词排行（横向条形图）的 ECharts option。rows = [{ name, value }] */
  function keywordBarOption(rows) {
    var c = themeColors();
    rows = rows || [];
    return {
      backgroundColor: "transparent",
      color: palette(),
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      grid: { left: 8, right: 30, top: 10, bottom: 0, containLabel: true },
      xAxis: { type: "value", axisLabel: { color: c.dim }, splitLine: { lineStyle: { color: c.split } } },
      yAxis: { type: "category", data: rows.map(function (r) { return r.name; }).reverse(), axisLabel: { color: c.dim }, axisLine: { lineStyle: { color: c.line } } },
      series: [{ type: "bar", data: rows.map(function (r) { return r.value; }).reverse(), barMaxWidth: 20 }],
    };
  }

  Viz.charts = {
    PALETTES: PALETTES,
    THEMES: THEMES,
    TYPE_NAMES: TYPE_NAMES,
    AGG_NAMES: AGG_NAMES,
    setTheme: setTheme,
    getTheme: getTheme,
    setPalette: setPalette,
    getPalette: getPalette,
    buildSpec: buildSpec,
    toEChartsOption: toEChartsOption,
    render: render,
    renderWordcloud: renderWordcloud,
    keywordBarOption: keywordBarOption,
  };
})(typeof self !== "undefined" ? self : globalThis);
