# 小白可视化 · 多源数据智能分析助手

一个**本地离线**的智能数据分析工具：上传 Excel/CSV、粘贴文本、或输入网址，就能自动完成**清洗 → 分析 → 推荐图表 → 可视化出图**。无需编程，双击即用，数据不出本机。

## ✨ 能做什么

| 能力 | 说明 |
|------|------|
| 📊 表格出图 | 上传 Excel/CSV/JSON，自动识别列类型，推荐柱状/饼/折线/面积/散点/雷达/热力图/仪表盘 |
| 🧹 自动清洗 | 删空行、去重、规整表头、数字标准化（万/亿/%）、填充缺失值，每步可撤销 |
| 📝 文本分析 | 粘贴/上传文本，自动分词 → 词云 + 关键词排行（TF-IDF）+ 情感 + 主题聚类 |
| 🕷️ 网页抓取 | 输入网址，自动抓表格/正文，判断形态后直接出图或分词 |
| 🧠 越用越准 | 轻量机器学习分类器，记住你的图表偏好，推荐越来越贴合 |
| 🖼️ 数据大屏 | 多图拼一屏，导出 PNG/CSV/JSON，保存/加载模板 |

## 🚀 快速开始

### 方式一：exe 一键版（推荐给新手）

双击 `dist/小白可视化.exe`，浏览器会自动打开，全程无需安装 Python。

> 首次双击若弹出 Windows「已保护你的电脑」，点「更多信息 → 仍要运行」即可（未做代码签名，属正常现象）。

### 方式二：start.bat（已装 Python 的电脑）

1. 先装依赖：`pip install -r backend/requirements.txt`
2. 双击 `start.bat`，浏览器自动打开。

### 方式三：直接双击 HTML（最轻量）

双击 `frontend/index.html`，可上传/粘贴出图（不能抓网页）。

## 📖 使用与文档

- **使用教程**：`docs/使用教程.md`
- **现场演示脚本**：`docs/演示脚本.md`
- **需求与架构设计**：`docs/需求与架构设计.md`
- **数据模型与接口约定**：`docs/数据模型与接口约定.md`
- **开发计划（P0.5～P6）**：`docs/开发计划.md`

## 🔬 效果验证（`test/verify.js` 实测）

| 指标 | 结果 |
|------|------|
| 图表推荐 Top-1 准确率（规则） | 2/3 = 67% |
| 图表推荐 Top-1 准确率（个性化分类器） | 3/3 = 100% |
| 脏数据清洗耗时 | < 1 ms |
| GBK 编码自动识别 | ✓（gb18030） |

## 🛠️ 技术栈

- 前端：原生 HTML/JS + ECharts + SheetJS + Segmentit（中文分词）+ wordcloud2 + mammoth（docx）
- 后端：Python Flask + requests + BeautifulSoup（仅负责爬虫）
- AI/ML：前端 TF-IDF + 文本聚类（k-means）+ 逻辑回归图表推荐分类器
- 存储：IndexedDB（个性化埋点，本地）

## 📁 目录结构

```
小白可视化/
├── frontend/          前端（普通 script + window.Viz 命名空间，离线可跑）
│   ├── index.html / css / js
│   └── vendor/        ECharts / SheetJS / Segmentit / wordcloud2 / mammoth
├── backend/           后端 Flask（爬虫采集 + 安全边界）
│   ├── app.py / dataset.py
│   └── crawler/       crawler.py / exporter.py / renderer.py
├── docs/              使用教程 / 演示脚本 / 需求架构 / 契约 / 开发计划
├── test/              单测 + e2e + 效果验证脚本 + 测试集
└── start.bat          一键启动（已装 Python 时用）
```

## 📄 许可

本项目代码仅供学习与个人使用；内置第三方库（ECharts、SheetJS、Segmentit、wordcloud2、mammoth）各自保留原许可证，详见 `frontend/vendor/LICENSES.md`。
