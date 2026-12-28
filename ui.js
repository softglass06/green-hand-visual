/* Shared controls. Native dialogs provide keyboard focus containment and Escape. */
(function (root) {
  "use strict";
  const Viz = root.Viz = root.Viz || {};
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
  const paths = {
    plus: "M12 5v14M5 12h14", close: "M6 6l12 12M6 18 18 6", check: "m5 12 4 4L19 6",
    right: "m9 6 6 6-6 6", left: "m15 6-6 6 6 6", down: "m6 9 6 6 6-6", arrow: "M4 12h16m-6-6 6 6-6 6",
    menu: "M3 5h18M3 12h18M3 19h18", side: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 4v16",
    audit: "M9 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 3h6v4H9ZM8.5 14l2.3 2.3 5-5",
    data: "M4 6a8 3 0 1 0 16 0A8 3 0 1 0 4 6Zm0 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0",
    bars: "M4 3v16a1 1 0 0 0 1 1h16M9 15V9m5 6V4m5 11v-4",
    text: "M6 3h9l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm8 0v6h6M8 12h8m-8 4h6",
    board: "M4 4h16a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 16V5.5A1.5 1.5 0 0 1 4 4ZM12 18v3m-4 0h8M6 13l4-4 3 3 5-5",
    table: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM3 9h18M3 14h18M10 9v11",
    folder: "M3 17V6a2 2 0 0 1 2-2h5l2 3h6a2 2 0 0 1 2 2v2M3 18l2.5-7H22l-2 7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z",
    save: "M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 0v6h9V3M7 21v-8h10v8",
    question: "M21.5 12A9.5 9.5 0 1 1 2.5 12a9.5 9.5 0 0 1 19 0ZM9.5 9a2.5 2.5 0 1 1 4 2c-1 .7-1.5 1-1.5 2v.5M12 17h.01",
    info: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5m0-9v.2",
    moon: "M20.8 14.2A9 9 0 1 1 9.8 3.1a7.7 7.7 0 0 0 11 11.1Z",
    sun: "M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
    refresh: "M20.5 10A8.5 8.5 0 0 0 6 6L3 9m0 0h6M3 9V3m.5 11A8.5 8.5 0 0 0 18 18l3-3m0 0h-6m6 0v6",
    export: "M12 3v12m-4.5-4 4.5 4.5 4.5-4.5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4",
    upload: "M12 16V4m-5 5 5-5 5 5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4",
    settings: "M4 7h4m4 0h8M4 17h9m4 0h3M12 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z",
    shield: "M12 2.5 20 6v6c0 4.5-4.5 8-8 9.5C8.5 20 4 16.5 4 12V6ZM8.5 12l2.4 2.3 4.8-5",
    lock: "M7 10V7a5 5 0 0 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Zm6 4v3",
    search: "M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM16 16l5 5",
    link: "m9 15 6-6M10 7l2.5-2.5a5 5 0 1 1 7 7L17 14M7 10l-2.5 2.5a5 5 0 1 0 7 7L14 17",
    swap: "M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4",
    eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
    hidden: "M3 3l18 18M10 5.3 12 5c6 0 10 7 10 7s-.9 1.6-2.7 3.5M6 7C3.4 9 2 12 2 12s4 7 10 7c2 0 3.4-.6 5-1.5M9.8 10a3 3 0 0 0 4.2 4.2",
    sparkle: "M10 4c1.1 5.7 2.3 7 8 8-5.7 1.2-6.9 2.3-8 8-1.1-5.7-2.3-6.8-8-8 5.7-1 6.9-2.3 8-8ZM19 2v6m-3-3h6",
    warn: "M10 4.5a2.3 2.3 0 0 1 4 0l8 14a1.7 1.7 0 0 1-1.6 2.5H3.6A1.7 1.7 0 0 1 2 18.5ZM12 9v5m0 3h.01",
    ok: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-13 0 3 3 5-6",
    trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7",
    history: "M3 5v5h5M3 10a9 9 0 1 1 1 7M12 7v5l3 2",
    sort: "M3 6h11M3 11h8M3 16h5M18 5v14m-3-3 3 3 3-3",
    edit: "m4 15 11-11a2.8 2.8 0 0 1 4 4L8 19l-5 1ZM13 6l4 4",
    list: "M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1",
  };
  const icon = (name, size = 18) => '<svg class="ico" aria-hidden="true" width="' + size + '" height="' + size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    (paths[name] || paths.info) + '"/></svg>';
  function hydrate(el = document) {
    el.querySelectorAll("[data-icon]").forEach(s => { s.innerHTML = icon(s.dataset.icon, +s.dataset.size || 18); });
  }

  function notice(message, detail, type = "info") {
    const box = $("toast");
    const el = document.createElement("div");
    el.className = "notice " + type;
    el.setAttribute("role", type === "error" ? "alert" : "status");
    el.innerHTML = icon(type === "success" ? "ok" : type === "error" ? "warn" : "info", 21) +
      "<div><strong>" + esc(message) + "</strong>" + (detail ? "<p>" + esc(detail) + "</p>" : "") +
      '</div><button class="icon-btn" aria-label="关闭提示">' + icon("close", 17) + "</button>";
    while (box.children.length >= 3) box.firstChild.remove();
    box.append(el);
    const dismiss = () => { clearTimeout(el.timer); el.remove(); };
    function schedule() { clearTimeout(el.timer); el.timer = setTimeout(dismiss, type === "error" ? 10000 : 4200); }
    el.querySelector("button").onclick = dismiss;
    el.addEventListener("pointerenter", () => clearTimeout(el.timer));
    el.addEventListener("focusin", () => clearTimeout(el.timer));
    el.addEventListener("pointerleave", () => { if (!el.matches(":focus-within")) schedule(); });
    el.addEventListener("focusout", () => { if (!el.matches(":hover")) schedule(); });
    schedule();
  }

  let dialogCount = 0;
  function dialog(title, body, actions, opts = {}) {
    const el = document.createElement("dialog"), id = "dialog" + ++dialogCount;
    const focus = document.activeElement;
    el.className = "surface " + (opts.className || "");
    el.setAttribute("aria-labelledby", id);
    el.innerHTML = '<div class="surface-inner"><div class="surface-head"><h2 id="' + id + '">' + esc(title) +
      '</h2><button class="icon-btn" data-close aria-label="关闭">' + icon("close", 20) + '</button></div>' +
      '<div class="surface-content">' + body + '</div><div class="form-error" role="alert" hidden></div>' +
      (actions ? '<div class="surface-actions">' + actions + "</div>" : "") + "</div>";
    el.error = msg => {
      const item = el.querySelector(".form-error");
      item.textContent = msg || ""; item.hidden = !msg;
    };
    el.onclick = e => {
      if (e.target.closest("[data-close]") || (e.target === el && opts.backdrop !== false)) el.close();
    };
    el.onclose = () => {
      el.remove();
      if (!document.querySelector("dialog[open]")) document.body.classList.remove("modal-open");
      if (focus?.isConnected && !document.querySelector("dialog[open]")) focus.focus({ preventScroll: true });
      if (opts.onClose) opts.onClose(el.returnValue);
    };
    document.body.append(el);
    document.body.classList.add("modal-open");
    el.showModal();
    el.querySelector("[autofocus]")?.focus();
    return el;
  }
  const cancel = '<button data-close>取消</button>';
  function confirm(title, message, ok = "确定", danger = false) {
    return new Promise(resolve => {
      const dlg = dialog(title, '<p class="confirm-text">' + esc(message) + "</p>",
        cancel + '<button class="' + (danger ? "danger" : "primary") + '" data-accept>' + esc(ok) + "</button>",
        { className: "compact", onClose: value => resolve(value === "ok") });
      dlg.querySelector("[data-accept]").onclick = () => dlg.close("ok");
    });
  }
  function prompt(title, label, value = "") {
    return new Promise(resolve => {
      let input;
      const dlg = dialog(title, '<label class="field">' + esc(label) +
        '<input autofocus type="text" value="' + esc(value) + '" maxlength="64"></label>',
        cancel + '<button class="primary" data-accept>保存</button>',
        { className: "compact", onClose: v => resolve(v === "ok" ? input.value.trim() : null) });
      input = dlg.querySelector("input");
      input.select();
      function accept() { if (!input.value.trim()) dlg.error("请输入名称。"); else dlg.close("ok"); }
      dlg.querySelector("[data-accept]").onclick = accept;
      input.onkeydown = e => { if (e.key === "Enter" && !e.isComposing) accept(); };
    });
  }
  Viz.ui = { $, esc, icon, hydrate, notice, dialog, confirm, prompt, cancel };
})(typeof self !== "undefined" ? self : globalThis);
