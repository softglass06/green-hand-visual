# 小白可视化 · 多源数据智能分析助手

一个**本地离线**的智能数据分析工具：一次拖入**多个不同类型的数据**（Excel/CSV/JSON + 文本），就能自动完成**清洗 → 分析 → 图文解读 → 一键生成智能大屏**。无需编程，双击即用，数据不出本机。

## ✨ 能做什么

| 能力 | 说明 |
|------|------|
| 🗂️ 数据源池 | 一次拖入多个文件、多个不同类型（表格 + 文本）同台共存，点击切换 |
| 🧹 自动清洗 | 删空行、去重、规整表头、数字标准化（万/亿/%）、填充缺失值，每步可撤销 |
| 🔗 关联分析 | 两个表自动发现共同字段，一键横向关联合并 / 纵向拼接，做综合测试 |
| 📝 文本分析 | 粘贴/上传文本，自动分词 → 词云 + 关键词排行（TF-IDF）+ 情感 + 主题聚类 |
| 📖 图文解读 | 每张图自动配一段中文结论（合计/占比/趋势/相关性/情感） |
| 📊 智能大屏 | 一键自动编排成多模块大屏：KPI 指标卡 + 图表 + 关联 + 词云 |
| ▶ 动态演示 | 演示模式自动高亮轮播模块；整屏可导出独立 HTML 报告 |
| 🕷️ 网页抓取 | 输入网址，自动抓表格/正文，判断形态后直接出图或分词 |
| 🧠 越用越准 | 轻量机器学习分类器，记住你的图表偏好，推荐越来越贴合 |

## 🚀 快速开始

### 方式一：exe 一键版（推荐给新手）

双击 `dist/小白可视化.exe`，浏览器自动打开，无需安装 Python。

> 首次双击若弹出 Windows「已保护你的电脑」，点「更多信息 → 仍要运行」即可（未做代码签名，属正常）。

### 方式二：start.bat（已装 Python 的电脑）

1. 先装依赖：`pip install -r backend/requirements.txt`
2. 双击 `start.bat`，浏览器自动打开。

### 方式三：直接双击 HTML（最轻量）

双击 `frontend/index.html`，可上传/粘贴出图（不能抓网页）。

## 🔬 效果验证（`test/verify.js` 实测）

| 指标 | 结果 |
|------|------|
| 图表推荐 Top-1 准确率（规则） | 2/3 = 67% |
| 图表推荐 Top-1 准确率（个性化分类器） | 3/3 = 100% |
| 脏数据清洗耗时 | < 1 ms |
| GBK 编码自动识别 | ✓（gb18030） |
| 自动化测试 | 前端单测 104 个 + 后端 12 个，全通过 |

## 🛠️ 技术栈

- 前端：原生 HTML/JS + ECharts + SheetJS + Segmentit（中文分词）+ wordcloud2 + mammoth（docx）
- 后端：Python Flask + requests + BeautifulSoup（仅负责爬虫）
- AI/ML：前端 TF-IDF + 文本聚类（k-means）+ 逻辑回归图表推荐分类器 + 模板化自然语言生成（图文解读）
- 存储：IndexedDB（个性化埋点，本地）

## 📖 文档导航（按角色选）

| 我是谁 | 看这篇 |
|--------|--------|
| 第一次用、想照着操作 | `docs/使用教程.md` |
| 老师/评委，想快速看懂这是什么 | `docs/项目说明（小白专属）.md`（人话版） |
| 老师，想了解这次 P7 更新了什么 | `docs/P7更新说明.md`（版本留档） |
| 想了解技术架构、模块、数据流 | `docs/架构设计.md` |
| 开发者，要改代码/接口 | `docs/数据模型与接口约定.md`（契约） |
| 现场演示前排练 | `docs/演示脚本.md` |
| 看踩过的坑和怎么修的 | `docs/开发问题与修复记录.md` |
| 看还能怎么改进 | `docs/待改进与优化清单.md` |

> 旧版设计文档已归档在 `docs/archive/`，仅作历史参考。

## 📁 目录结构

```
小白可视化/
├── frontend/          前端（普通 script + window.Viz 命名空间，离线可跑）
│   ├── index.html / css / js
│   │   ├── dataset / import / clean / analyze / nlp / ml  核心分析
│   │   ├── pool / relate / insight / dashboard            P7 数据池/关联/解读/大屏
│   │   ├── charts / export / personal / main / backend     渲染/导出/偏好/交互/爬虫
│   │   └── workers/    parse.worker.js / segment.worker.js
│   └── vendor/        ECharts / SheetJS / Segmentit / wordcloud2 / mammoth
├── backend/           后端 Flask（爬虫采集 + 安全边界）
├── docs/              文档（见上方导航）
├── test/              单测 + e2e + 效果验证脚本 + 测试集
└── start.bat          一键启动（已装 Python 时用）
```

## 📄 许可

本项目代码仅供学习与个人使用；内置第三方库（ECharts、SheetJS、Segmentit、wordcloud2、mammoth）各自保留原许可证，详见 `frontend/vendor/LICENSES.md`。
