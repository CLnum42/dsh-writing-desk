# 写作台（dsh-writing-desk）

简体中文 | [English](./README.en.md)

面向学术写作的 DSH 插件：把 Zotero 文献与批注、研究笔记、章节大纲、成稿和 AI 辅助放进同一张桌面。入口在 DSH 左栏「写作台」。

四步工作流：**① 素材 → ② 大纲 → ③ 章节 → ④ 全稿**；顶栏「总览」随时查看项目进度与检查结果。项目数据保存在本机你自己选定的数据文件夹（首次启动向导选择，默认沿用老位置 `~/.dsh/writing-desk`；可在设置 → 数据与备份里迁移 / 切换，环境变量 `WRITING_DESK_DATA_DIR` 可固定位置；每个项目是一个可读题名的文件夹），并与 Zotero 本机数据协同。

## 功能概览

- **① 素材**：Zotero 集合同步来的文献池与阅读批注、我的笔记、AI 对话三类素材统一归拢；支持从 Zotero 导入子笔记，或把本地 Word / Markdown / TXT / PDF / 图片转为笔记，批注可一键「转为笔记」。
- **② 大纲**：多级目录 + 连续规划稿；笔记、批注、对话以行内链接嵌入，可插入文献夹注；「章节」菜单支持导入 Markdown 大纲或完整 Word / Markdown 稿件。
- **③ 章节**：ProseMirror 富文本稿纸；文献夹注、批注引用、注释、交叉引用、图、表、KaTeX 公式；单章查找替换与全书搜索替换（`⌃⌥F`）；底栏实时引用检查。
- **④ 全稿**：按大纲汇成连续纸面；右栏「注释 / 引用」按文献去重列出参考文献，并可逐处定位正文；项目总览「检查」页签汇总引用核对、规范检查与文字体检。
- **AI 助手**（`⌥⌘A`）：共享顶栏下的三栏工作区。只读三类上下文——右栏勾选的来源笔记、当前写作正文（可关）、网页搜索（默认关）；先拿来源目录索引，再按需自动调用只读工具读原文；引用带编号可回看原文；可在项目设置里手动建本地向量库补充语义召回。
- **AI 写作**：笔记、规划、章节与正文选区共用「选动作 → 预览 → 应用 → 可撤销」流程，支持固定动作加一句要求或自定义指令；应用前自动留快照，模型不会直接改动文稿。
- **版本与导出**：自动保存；`⇧⌘S` 创建版本快照，支持词级 / 行级差异对比与按段、按章局部恢复；导出 Markdown / DOCX（真实脚注、GB/T 7714-2015 与 APA 7、Word 原生 OMML 公式、Word 版式近似预览），外部改过的导出文件可「导入外部修改」逐块回导。
- **数据安全**：回收站、修订历史、本机自动滚动备份、完整备份包（可口令加密），以及 Git / GitHub 私有仓库云备份与换机一键恢复。
- **写作体验**：写作统计与首页写作记录（近一年热力图）、专注模式（`⌘\`）、八种纸色与深色模式、中英文界面、全书统一的橡皮筋滚动回弹。

## 环境要求

- **DSH desktop**：兼容 0.2.0-rc.2+ / 0.2.1-rc.2+ / 0.2.2-rc.1+ / 0.3.0-rc.2+（已在 0.3.0-rc.3 验证）。
- **Node.js**：22.19+ 或 24+。
- **Zotero**（推荐）：本机 Zotero 运行中并安装 `zotero-mcp-plugin`（默认 `http://127.0.0.1:23120/mcp`）。未连接时仍可管理本地项目，只是不能同步 Zotero 集合或生成引用。
- **可选工具**：`poppler`（本地 PDF 转笔记时的文字提取）、`git` 与 GitHub CLI `gh`（GitHub 云备份）。

## 安装

插件目录登记在 `~/.dsh/profiles/desktop/package.json`，安装副本位于 `~/.dsh/profiles/desktop/node_modules/dsh-writing-desk`。修改源码后先完全退出 DSH，再同步并重新打开：

```bash
rsync -a --delete --delete-excluded --exclude .git --exclude node_modules ./ ~/.dsh/profiles/desktop/node_modules/dsh-writing-desk/
```

数据保存在本机选定的数据目录（老用户默认 `~/.dsh/writing-desk`，新用户首次启动时选择；可在设置 → 数据与备份中迁移）。Zotero 连接、Git / GitHub 云备份、设置中心与外观等详细配置见 [docs/使用说明.md](./docs/使用说明.md)。

## 不使用 Zotero 也能写作

新建项目时选「暂不绑定 Zotero」，在素材页「导入」里把 Word / Markdown / TXT / PDF / 图片直接转为笔记即可。步骤见 [docs/使用说明.md · 没有 Zotero 也能用](./docs/使用说明.md)。

## 文档

| 文档 | 内容 |
| --- | --- |
| [docs/使用说明.md](./docs/使用说明.md) | 完整功能说明、常用快捷键、Zotero / Git / 设置中心与外观配置 |
| [docs/架构与实现现状.md](./docs/架构与实现现状.md) | 现行架构与实现总览：导航、四视图、存储、Zotero 同步、备份、AI、导出 |
| [docs/AI助手功能与设计.md](./docs/AI助手功能与设计.md) | AI 助手来源模型、上下文边界、只读工具、引用与数据接口 |
| [docs/数据保存与安全方案.md](./docs/数据保存与安全方案.md) | 防误删、备份、修订历史与 Git 云备份 |
| [docs/Zotero数据交换方案.md](./docs/Zotero数据交换方案.md) | 写作台 ↔ Zotero 的数据主权边界与同步模型 |
| [docs/富文本改造方案.md](./docs/富文本改造方案.md) | 富文本 Schema、存储与交互规范 |
| [docs/视觉规范.md](./docs/视觉规范.md) | 纸色、字号、间距、圆角、图标、动效与叠层规范 |
| [docs/开发与测试.md](./docs/开发与测试.md) | 构建与测试脚本、环境变量开关、目录结构 |
| [docs/README.md](./docs/README.md) | 文档索引、维护约定与历史归档 |

开发红线、分层与文档同步约定见 [AGENTS.md](./AGENTS.md)。

## 开发

```bash
node scripts/build-client.mjs     # 构建客户端（拼接 src/shared + src/client + 编辑器 bundle）
npm test                          # 构建并运行全部测试
```

不要直接编辑生成的 `client.js` / `client.js.map`。

## 许可

本项目采用 [MIT 许可](./LICENSE)。欢迎提交 Issue 与 Pull Request。
