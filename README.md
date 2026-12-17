# 写作台（dsh-writing-desk）

面向学术写作的 DSH 插件：把 Zotero 文献、笔记资料、章节大纲和 AI 初稿放在同一张桌面上。入口在左栏「写作台」。

## 功能

- **项目 ↔ Zotero 集合一一对应**：新建项目时自动在 Zotero 根目录「写作项目」下建立同名子集合（可选包含子集合中的文献），也可绑定已有集合；插件只在新建项目时创建集合，不改动 Zotero 中的文献内容。
- **文献池**：从 Zotero 集合（含子集合）同步条目，随时手动重新同步；文献详情可一键「在 Zotero 中打开」（`zotero://select/library/items/<key>`）。
- **笔记**：新建 Markdown 笔记；从 Zotero 导入阅读批注/笔记（记录 PDF 附件 key，可「在 Zotero 中打开」定位到对应页与批注）。Zotero 来源的笔记在 Zotero 中打开；本地笔记写入 Markdown 后用系统默认应用打开。
- **本地资料与数据来源**：支持「上传文件」（可多选）和「导入文件夹」（保留相对路径）；支持 Word（.docx/.doc）、PDF、纯文本/Markdown、图片、音频、视频及常见 office/数据文件（单文件上限 1GB，流式上传）。图片/音频/视频/PDF 可内置预览（音频视频支持拖动进度），其他文件可「用默认应用打开」；Word/文本/PDF 自动提取文字（PDF 提取依赖本机 `pdftotext`，不可用时仅保留原文件），文字可用于导入章节大纲，关联章节的已提取资料与文件清单都会进入 AI 写作文本。
- **章节大纲**：手动新增/调整多级章节，设置写作要求与目标字数，关联笔记/资料/可引文献；支持导入 Markdown 标题、上传的 Word 标题大纲（替换或追加），以及 AI 建议大纲（预览确认后写入）。
- **AI 初稿**：按章节流式生成，先生成预览，确认后才写入草稿，不覆盖已有内容。
- **AI 修订选中**：只修改草稿中选中的文字，原文/修改后对比预览，应用或放弃；应用前自动保存历史版本。
- **自动保存与版本**：草稿 700ms 防抖自动保存；手动保存版本；版本对比与恢复（恢复前自动备份，不删除任何历史版本）。
- **导出**：Markdown 与 DOCX（Word），支持 GB/T 7714-2015（顺序编码制）与 APA 7 引用样式切换；正文中的 `[[cite:文献键]]` 会通过本机 Zotero 生成规范文内引用与参考文献，并校验引用是否在文献池内。
- **本地存储与数据保护**：数据保存在 `~/.dsh/writing-desk`（可用环境变量 `WRITING_DESK_DATA_DIR` 覆盖）。项目内 `files.json` 只存资料元数据，提取文字放在 `filesText/<fid>.txt`（旧数据首次读取时自动迁移）；`project.json` 带 `schemaVersion` 与 `outlineRevision`，大纲保存采用乐观锁，冲突返回 409 并提示刷新。JSON 损坏时会改名备份为 `*.corrupt-*` 并明确报错，不再静默当空数据。删除项目/资料/笔记采用软删除或备份到 `.trash`（项目级移至 `~/.dsh/writing-desk/trash/projects`）。用默认应用打开本地笔记时，若检测到外部修改会先回读同步到 `notes.json` 再打开。
- **测试**：`WRITING_DESK_DISABLE_OPEN=1` 可禁用调用系统应用打开，`WRITING_DESK_DISABLE_PDFTOTEXT=1` 可禁用 PDF 文字提取。

## 依赖

- DSH desktop（已在 0.3.0-rc.3 验证）。
- 本机 Zotero 运行中，并装有 `zotero-mcp-plugin`（MCP 端点 `http://127.0.0.1:23120/mcp`）。Zotero 未连接时插件仍可管理本地项目，但无法新建/同步 Zotero 集合与生成引用。

## 安装（desktop profile）

插件目录已登记在 `~/.dsh/profiles/desktop/package.json` 的 `dependencies`（`file:` 指向本目录）与 `dsh.profile.bundles` 中，副本安装在 `~/.dsh/profiles/desktop/node_modules/dsh-writing-desk`。修改源码后同步并重启 DSH：

```bash
rsync -a --delete ./ ~/.dsh/profiles/desktop/node_modules/dsh-writing-desk/
```

## 开发与测试

```bash
WRITING_DESK_DISABLE_OPEN=1 node scripts/host-test.mjs   # 真实 Zotero MCP + 模拟 LLM 的 HTTP 全流程冒烟测试（含流式上传、Range、打开路由）
```

## 目录结构

- `index.js`：宿主 Cordis 插件，注册 `/api/writing-desk` 路由（项目、笔记、资料、大纲、生成、修订、版本、导出）。
- `client.js`：客户端入口（`window.__ModuleLoader__`），注册 `sidebar.panellist` 与 `main` 槽位，原生 DOM 实现全部界面。
- `src/`：`zotero.js`（MCP 客户端）、`store.js`（本地存储）、`outline.js`、`files.js`（docx/txt 解析）、`citations.js`、`docx.js`（DOCX 生成）、`llm.js`（DSH 模型服务适配）、`prompts.js`。
- `cordis.patch.yml`：向 profile 注入宿主插件行。