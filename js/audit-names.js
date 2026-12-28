/* 用一份名单扫描用户选中的文件名。只读取 File 的名称、字节数和修改时间。
 * Aho–Corasick 自动机同时查找整列编号及姓名，避免为每个文件遍历全名单。
 */
(function (root) {
  "use strict";
  const V = root.Viz, R = V.reconcile;
  const MAX_FILES = 50000, MAX_NODES = 600000;
  const node = () => ({ next: new Map(), fail: null, output: null, words: [] });
  function dictionary(a, key, check) {
    const head = node();
    let nodeCount = 1;
    for (const field of [key, check].filter(Boolean)) {
      const words = new Set(a.rows.map(r => R.norm(r[field])).filter(v => v && v.length <= 96));
      for (const value of words) {
        let p = head;
        for (const ch of value) {
          if (!p.next.has(ch)) {
            if (++nodeCount > MAX_NODES) throw new Error("文件名检索字典过大，请选短编号、姓名或分组核对。");
            p.next.set(ch, node());
          }
          p = p.next.get(ch);
        }
        p.words.push({ field, value, size: Array.from(value).length });
      }
    }
    const queue = [...head.next.values()];
    for (const p of queue) p.fail = head;
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i];
      for (const [ch, child] of current.next) {
        let fail = current.fail;
        while (fail && !fail.next.has(ch)) fail = fail.fail;
        child.fail = fail ? fail.next.get(ch) : head;
        child.output = child.fail.words.length ? child.fail : child.fail.output;
        queue.push(child);
      }
    }
    return function search(filename) {
      const text = Array.from(R.norm(filename.replace(/\.[^.]+$/, "")));
      const keys = new Set(), names = new Set();
      let p = head;
      for (let i = 0; i < text.length; i++) {
        while (p !== head && !p.next.has(text[i])) p = p.fail;
        p = p.next.get(text[i]) || head;
        for (let out = p; out; out = out.output) for (const word of out.words) {
          const prev = text[i - word.size] || "", next = text[i + 1] || "";
          // 不允许把 001 识别成 1001 的一部分，或把王小识别成王小明。
          // 数字学号与汉字姓名可紧挨，其他情况鼓励用分隔符避免歧义。
          const id = word.field === key;
          if (id && (/[A-Z0-9]/.test(prev) || /[A-Z0-9]/.test(next))) continue;
          if (!id && (/\p{L}/u.test(prev) || /\p{L}/u.test(next))) continue;
          (id ? keys : names).add(word.value);
        }
      }
      return { keys: [...keys], names: [...names] };
    };
  }

  function describe(files) {
    if (!files?.length) throw new Error("请选择需要核对的文件。");
    if (files.length > MAX_FILES) throw new Error("一次最多核对 5 万个文件，请分批选择。");
    return Array.from(files, f => ({ name: f.name, size: f.size, lastModified: f.lastModified }));
  }
  function toTable(a, files, key, check) {
    if (!R.field(a, key) || (check && (!R.field(a, check) || check === key)))
      throw new Error("请选择名单中的匹配编号和不同的辅助核验列。");
    const scan = dictionary(a, key, check);
    const problems = {}, ambiguous = {};
    const rows = files.map((file, j) => {
      const { keys, names } = scan(file.name);
      const one = arr => arr.length === 1 ? arr[0] : null;
      let note = "";
      if (keys.length > 1 || names.length > 1) {
        problems[j] = "ambiguousFile"; note = "多个候选，需分开或重命名";
        ambiguous[j] = { keys, names };
      } else if (file.size === 0) {
        problems[j] = "emptyFile"; note = "文件大小为 0 字节";
      } else if (/^(~\$|\.|thumbs\.db$|desktop\.ini$)/i.test(file.name)) {
        problems[j] = "temporaryFile"; note = "可能是系统或临时文件";
      } else if (!keys.length) note = "未识别到完整编号";
      else if (check && !names.length) note = "未识别到完整核验值";
      else note = "已提取名单字段";
      const modified = Number.isFinite(file.lastModified) ? new Date(file.lastModified).toISOString() : "";
      return [one(keys), one(names), file.name, file.size, modified, note];
    });
    return V.dataset.makeTableDataset({
      name: "文件清单（" + files.length + " 份）", source: "filenames",
      headers: [R.field(a, key), check ? R.field(a, check) : "核验值", "文件名", "大小（字节）", "修改时间（UTC）", "识别说明"],
      rows, meta: { filenameIndex: { key, check, roster: a.id, problems, ambiguous } },
    });
  }
  V.auditNames = { describe, toTable, dictionary };
})(typeof self !== "undefined" ? self : globalThis);
