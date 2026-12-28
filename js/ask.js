/* ask.js —— P10 AI 问数（对话输入框 + 识别回显 + 大模型洞察）。
 * 在线（start.bat）走 POST /api/ask：后端规则 NLU 识别意图与字段、算好图数据；
 * 前端只把结果回填到下拉框并渲染，失败/未启动则回退现有自动推荐。
 * 大模型洞察为可选增强：Key 只存本机后端，未配置时继续用模板解读。
 */
(function (root) {
  "use strict";
  var Viz = (root.Viz = root.Viz || {});
  if (typeof document === "undefined") return;

  var $ = function (id) { return document.getElementById(id); };
  var seq = 0;

  function backend() { return Viz.backend || {}; }

  function toast(message, detail) {
    if (Viz.app && Viz.app.showError) Viz.app.showError(message, detail);
  }

  function setEcho(text, warn) {
    var el = $("askEcho");
    if (!el) return;
    el.textContent = text || "";
    el.className = "ask-echo" + (warn ? " warn" : "");
    el.style.display = text ? "" : "none";
  }

  function setInsight(text) {
    var el = $("askInsight");
    if (!el) return;
    el.textContent = text || "";
    el.style.display = text ? "" : "none";
  }

  function offlineHint() {
    if ($("askInput")) $("askInput").disabled = true;
    if ($("askBtn")) $("askBtn").disabled = true;
    var ex = $("askExamples");
    if (ex) ex.style.display = "none";
    setEcho("本地服务未启动：AI 问数需要 start.bat；上传文件后的自动推荐仍可正常使用。", true);
  }

  function submit(question) {
    var q = String(question || "").trim();
    var b = backend();
    var st = (Viz.app && Viz.app.getState) ? Viz.app.getState() : {};
    if (!st.cleaned) {
      toast("请先上传数据", "载入数据后就能用一句话问数了");
      return;
    }
    if (!b.online || !b.canAsk) {
      offlineHint();
      return;
    }
    if (!q) {
      toast("请先输入问题", "例如「不同城市和人口的关系」");
      return;
    }

    var my = ++seq;
    $("askBtn").disabled = true;
    setInsight("");
    setEcho("正在识别问题…");

    b.ask(q, st.cleaned, {
      xKey: st.xKey, yKey: st.yKey, zKey: st.zKey,
      chartType: st.chartType, agg: st.agg, limit: st.limit,
    }).then(function (res) {
      if (my !== seq) return;
      var ok = Viz.app.applyAsk(res);
      setEcho(res.echo || "已按你的问题生成图表", !res.confident);
      setInsight(res.insight || "");
      if (!ok) toast("识别到的字段不在当前数据里", "已回退自动推荐，可换一种说法");
      if (b.llm) {
        Viz.ui.confirm("使用 DeepSeek 补充解读？",
          "问题、数据摘要和图表分析结果将发送至外部服务。含身份信息时请取消，保留本地解读。", "发送并解读")
          .then(function (yes) { if (yes && my === seq) askLlm(q, st.cleaned, res, my); });
      }
    }).catch(function (err) {
      if (my !== seq) return;
      setEcho("没完全听懂，已按自动推荐出图；可以换个说法，例如「各城市销售额占比」。", true);
      if (Viz.app && Viz.app.autoRender) Viz.app.autoRender();
      toast((err && err.message) || "问数失败", err && err.detail);
    }).then(function () {
      if (my === seq) $("askBtn").disabled = false;
    });
  }

  /** 模板解读先上屏，再异步换成大模型深度洞察；失败则保留模板 */
  function askLlm(question, ds, answer, my) {
    var b = backend();
    if (!b.llmInsight) return;
    var base = answer.insight || "";
    setInsight(base + (base ? "\n\n" : "") + "正在生成大模型深度洞察…");
    b.llmInsight(question, ds, answer).then(function (r) {
      if (my !== seq) return;
      setInsight("【大模型洞察】" + (r.insight || base));
    }).catch(function () {
      if (my === seq) setInsight(base);
    });
  }

  function refreshLlmStatus() {
    var b = backend();
    var el = $("llmStatus");
    if (!el) return;
    if (!b.online) { el.textContent = "大模型洞察：本地服务未启动"; return; }
    if (!b.llmStatus) { el.textContent = ""; return; }
    b.llmStatus().then(function (s) {
      b.llm = !!s.available;
      el.textContent = s.available
        ? "大模型洞察：已启用（" + s.model + "）"
        : (s.configured ? "大模型洞察：已配置但已关闭，当前用模板解读"
          : "大模型洞察：未配置，当前用模板解读（可选增强）");
      if (s.model && $("llmModel")) $("llmModel").value = s.model;
    }).catch(function () {
      el.textContent = "大模型洞察：状态读取失败";
    });
  }

  function bind() {
    if (!$("askCard")) return;
    var b = backend();
    if (!b.online || !b.canAsk) {
      offlineHint();
    } else {
      refreshLlmStatus();
    }

    $("askBtn").addEventListener("click", function () { submit($("askInput").value); });
    $("askInput").addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        submit($("askInput").value);
      }
    });

    var ex = $("askExamples");
    if (ex) {
      ex.addEventListener("click", function (e) {
        var t = e.target.closest ? e.target.closest(".ask-ex") : null;
        if (!t) return;
        $("askInput").value = t.getAttribute("data-q") || t.textContent;
        submit($("askInput").value);
      });
    }

    $("llmToggle").addEventListener("click", function () {
      var p = $("llmPanel");
      p.style.display = p.style.display === "none" ? "flex" : "none";
    });

    $("llmSave").addEventListener("click", function () {
      var key = $("llmKey").value.trim();
      if (!key) {
        toast("请先填写 API Key", "Key 只保存在本机后端，不会进入浏览器");
        return;
      }
      b.llmConfig({ apiKey: key, model: $("llmModel").value, enabled: true }).then(function (s) {
        $("llmKey").value = "";
        $("llmPanel").style.display = "none";
        b.llm = !!s.available;
        refreshLlmStatus();
        setEcho("大模型洞察已保存（" + (s.keyMasked || "已配置") + "）");
      }).catch(function (err) {
        toast((err && err.message) || "保存失败", err && err.detail);
      });
    });

    $("llmClear").addEventListener("click", function () {
      b.llmConfig({ apiKey: "", enabled: false }).then(function () {
        b.llm = false;
        refreshLlmStatus();
        setEcho("已清除大模型配置，继续使用模板解读。");
      }).catch(function (err) {
        toast((err && err.message) || "清除失败", err && err.detail);
      });
    });
  }

  Viz.ask = Viz.ask || {};
  Viz.ask.submit = submit;
  Viz.ask.refreshLlmStatus = refreshLlmStatus;
  Viz.ask.clear = function () {
    seq++;
    $("askInput").value = "";
    if (backend().canAsk) { $("askBtn").disabled = false; setEcho(""); }
    setInsight("");
  };
  Viz.ask.examples = function (ds) {
    if (!backend().canAsk) return;
    var pick = Viz.analyze.autoPick(ds);
    var x = Viz.analyze.columnByKey(ds, pick.xKey), y = Viz.analyze.columnByKey(ds, pick.yKey);
    var box = $("askExamples");
    box.replaceChildren();
    if (!x || !y) return;
    var prompts = pick.agg === "count" ? ["按" + x.name + "计数", "各" + x.name + "记录数占比"] :
      x.type === "datetime" ? [y.name + "随" + x.name + "变化趋势"] :
      ["各" + x.name + "的" + y.name, "各" + x.name + "的" + y.name + "占比", "各" + x.name + "的" + y.name + "排名前10"];
    prompts.forEach(function (q) {
      var button = document.createElement("button");
      button.className = "ask-ex"; button.dataset.q = button.textContent = q; box.append(button);
    });
    $("askInput").placeholder = "例如：" + prompts[0];
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})(typeof self !== "undefined" ? self : globalThis);
