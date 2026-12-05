# -*- coding: utf-8 -*-
"""生成 P1 验收用测试数据：中文表头 xlsx / GBK csv / UTF-8 csv。
用法：python make_fixtures.py
"""
import os
from openpyxl import Workbook

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "fixtures")
os.makedirs(OUT, exist_ok=True)

# ---------- 1. 中文表头 xlsx（覆盖 分类/日期/数值/百分比/文本 多种类型） ----------
wb = Workbook()
ws = wb.active
ws.title = "销售数据"
ws.append(["城市", "月份", "销售额(元)", "增长率", "负责人"])
rows = [
    ["北京", "2024-01", 1200000, "12.5%", "张三"],
    ["上海", "2024-02", 980000, "8.3%", "李四"],
    ["广州", "2024-03", 750000, "-2.1%", "王五"],
    ["深圳", "2024-04", 1100000, "15.0%", "赵六"],
    ["北京", "2024-05", 1300000, "9.0%", "张三"],
    ["上海", "2024-06", 1020000, "6.7%", "李四"],
    ["广州", "2024-07", 860000, "4.4%", "王五"],
    ["深圳", "2024-08", 1180000, "10.1%", "赵六"],
    ["成都", "2024-09", 690000, "3.2%", "孙七"],
    ["杭州", "2024-10", 910000, "11.8%", "周八"],
]
for r in rows:
    ws.append(r)
xlsx_path = os.path.join(OUT, "样例-中文表头.xlsx")
wb.save(xlsx_path)
print("写入", xlsx_path)

# ---------- 2. GBK csv（测试中文编码 + 万/亿 单位） ----------
gbk_rows = [
    ["城市", "人口(万)", "GDP(亿元)"],
    ["北京", "2184", "43760"],
    ["上海", "2487", "47218"],
    ["广州", "1882", "30355"],
    ["深圳", "1779", "34606"],
    ["成都", "2126", "22074"],
    ["杭州", "1252", "20059"],
]
gbk_path = os.path.join(OUT, "样例-GBK.csv")
with open(gbk_path, "w", encoding="gbk", newline="") as f:
    for r in gbk_rows:
        f.write(",".join(r) + "\n")
print("写入", gbk_path, "(编码 gbk)")

# ---------- 3. UTF-8 csv（对照，含引号包裹与逗号测试） ----------
utf8_rows = [
    ["城市", "人口(万)", "GDP(亿元)"],
    ["北京", "2184", "43760"],
    ["上海", "2487", "47218"],
    ['"广州,天河"', "1882", "30355"],
    ["深圳", "1779", "34606"],
]
utf8_path = os.path.join(OUT, "样例-UTF8.csv")
with open(utf8_path, "w", encoding="utf-8-sig", newline="") as f:
    for r in utf8_rows:
        f.write(",".join(r) + "\n")
print("写入", utf8_path, "(编码 utf-8-sig)")

# 顺带输出一份 GBK 的 base64，供 file:// 场景（fetch 被禁）内嵌测试用
import base64
with open(gbk_path, "rb") as f:
    b64 = base64.b64encode(f.read()).decode("ascii")
b64_path = os.path.join(OUT, "样例-GBK.b64.txt")
with open(b64_path, "w", encoding="ascii") as f:
    f.write(b64)
print("写入", b64_path, "(GBK 的 base64，供 file:// 内嵌测试)")
