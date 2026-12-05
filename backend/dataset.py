# -*- coding: utf-8 -*-
"""dataset.py —— 把爬虫结果翻译成统一 Dataset（极简翻译层）。

crawler.crawl() 返回的字典里有 表格/列表/正文/图片 等多类数据；
前端只认统一 Dataset（契约见 docs/数据模型与接口约定.md）。
这里做「形态判定」：优先取第一个有数据的表格 → kind='table'；
否则取正文段落拼成文本 → kind='text'。
列类型推断/清洗/分析都在前端做，后端不重复实现。
"""
import time


def _key(i):
    return "c%d" % i


def _now():
    return int(time.time() * 1000)


def _base(source, kind, name, meta):
    return {
        "id": "ds_crawl_%d" % _now(),
        "name": name,
        "source": source,
        "kind": kind,
        "columns": [],
        "rows": [],
        "text": "",
        "tokens": [],
        "tfidf": [],
        "clusters": [],
        "sentiment": None,
        "meta": {
            "url": meta.get("url"),
            "title": meta.get("title"),
            "createdAt": _now(),
        },
    }


def make_table_dataset(headers, rows, meta):
    # 列数 = 表头数（表头缺失时按最宽行）
    ncols = len(headers)
    if ncols == 0:
        ncols = max((len(r) for r in rows), default=0) or 1

    columns = []
    for i in range(ncols):
        name = ""
        if i < len(headers):
            name = str(headers[i]).strip()
        columns.append({
            "key": _key(i),
            "name": name or ("列%d" % (i + 1)),
            "type": "text",
            "confidence": 0,
            "sample": [],
        })

    data_rows = []
    for r in rows:
        row = {}
        for i in range(ncols):
            v = r[i] if i < len(r) else ""
            if v is None or str(v).strip() == "":
                v = None
            row[_key(i)] = v
        data_rows.append(row)

    ds = _base("crawl", "table", meta.get("title") or "网页数据", meta)
    ds["columns"] = columns
    ds["rows"] = data_rows
    return ds


def make_text_dataset(text, meta):
    ds = _base("crawl", "text", meta.get("title") or "网页正文", meta)
    ds["text"] = text
    return ds


def crawl_to_dataset(result):
    """crawler.crawl() 结果字典 → 统一 Dataset（自动判定形态）。"""
    meta = {"url": result.get("网址"), "title": result.get("标题")}

    # 优先表格：取第一个有数据的表格
    for table in result.get("表格", []):
        rows = table.get("行") or []
        headers = table.get("表头") or []
        if not rows:
            continue
        # 网页表格常把表头也塞进第一行；无显式表头时用第一行当表头
        if not headers and rows:
            headers = rows[0]
            rows = rows[1:]
        if rows:
            return make_table_dataset(headers, rows, meta)

    # 否则正文
    paragraphs = result.get("正文") or []
    text = "\n".join(p for p in paragraphs if p and str(p).strip())
    if not text.strip():
        # 正文也空时，退化为列表条目
        text = "\n".join(str(x) for x in (result.get("列表") or []))
    return make_text_dataset(text, meta)
