# AI 助手优化 · 开发规划（B1–B3）

> 归档说明（2026-12-23）：本文为 B1–B3 并行开发计划与合并记录（已完成），正文冻结仅作历史背景；配套设计见 [AI助手对话与上下文优化方案.md](./AI助手对话与上下文优化方案.md)，现行口径见 [架构与实现现状.md](../架构与实现现状.md) §8 与 [../README.md](../README.md)。

> 状态：**已实施并合并（2026-12-22，`main @ 31f5267`）** · 规划 2026-12-22 09:10 · 起点 `main @ 11d7e8f`（《文献全文与资料池方案》P0 已提交；另一 agent 继续其 P1/P2）
> 配套设计稿：[AI助手对话与上下文优化方案.md](./AI助手对话与上下文优化方案.md)（四项决策已拍板：默认宽 420 / 钉住入口先两处 / 自动延伸默认关 / 对话页签在全文层 P1 之后）：默认宽 420 / 钉住入口先两处 / 自动延伸默认关 / 对话页签在全文层 P1 之后）
> 本文只排计划、不做代码。

---

## 0. 结论先行：并行还是等？

**建议：开 worktree 并行做 B1（4 个小提交），B2 接着做；B3 等全文层 P1 提交后再做。不要等对方全部做完再动手，也不要直接在共享目录里改。**

| 选项 | 判断 |
| --- | --- |
| 等全文层 P1 全部做完再开始 | ❌ 不必要。P1 是「四页签文案 + DeepSeek OCR 适配器 / 队列 + 设置面板 + 阅读器增强」，主战场在 `src/fulltext/*`、`src/api/fulltext.js`、`12d-fulltext.js`、`19g`、`18b-settings.js`、`19e-render-library.js`；这些文件 B1 基本不碰。干等可能浪费好几小时 |
| 在共享目录里直接改 | ❌ 会打架（单工作树、单 `main`、`client.js` 构建产物互相覆盖、`/tmp` 测试目录互相清） |
| **worktree + 分支并行（推荐）** | ✅ B1 的四个子批与 P1 无硬重叠（见 §2 矩阵）；B3 与 P1 在 `19e` 硬重叠，等 P1 落地后再做；B2 的两个设置类小项（自动延伸开关）也放到 P1 之后 |

**具体做法**

```bash
cd /Users/chenlin/Desktop/dsh-writing-desk
git worktree add ../dsh-writing-desk-ai -b feat/assistant-b1 11d7e8f
cd ../dsh-writing-desk-ai && npm install     # node_modules 不跨 worktree 共享
```

- 每个 B1-x 一个 commit（小步、可单独回滚）；P1 提交后立刻 `git rebase main`（或 `git merge main`），有冲突按 §5 原则处理，再合回 `main`。
- **运行时注意**：`host-test` 等用固定目录 `/tmp/wd-test-data*` 并会 `rmSync`。两个 agent **不要同时跑 `npm test`**：错峰跑（各跑各的相关脚本；合并前再各自跑一次全量）。
- 不动共享目录里的 `main`；我的 worktree 里 `git add -A` 是安全的。设计稿文件（未跟踪）随后一并提交进我的分支。

---

## 1. 起点状态（09:10 核查）

- `11d7e8f 文献全文层 P0` 已提交：27 files, +2487/−205。含 `src/fulltext/*`、`src/api/fulltext.js`、`src/retrieval-index.js`、`src/client/12d-fulltext.js`、`19z-ai-workspace.js`（refFulltext 标签 + 定位分支，共 12 行）、`01d-styles-paper-rich.js`（+60 行）、`assistant-retrieval.js`（+90 行，`refFulltext` 来源 / 每篇 2 条上限 / 持久索引）、`package.json` test 链加 `fulltext-test`。
- 工作树干净，唯一未跟踪文件是设计稿 `docs/AI助手对话与上下文优化方案.md`。
- 对方下一步 = 全文方案 P1：① 素材「笔记｜批注｜文献｜资料」四页签与全部文案清点；DeepSeek OCR 适配器 + 队列 + 确认弹窗 + 断点续跑；设置面板（Key / Base URL / 识别模式 / 批页数 / 并发 / 测速 / 清缓存）；阅读层目录 / 进度 / 记忆。会改 `19e-render-library.js`、`19d`、`11b`、`18b-settings.js`、`12d-fulltext.js`、`19g`、`api/fulltext.js`、`src/fulltext/*`、测试与三份文档。

---

## 2. 并行冲突面矩阵

| 文件 | 全文层 P1（对方） | 我（B1 / B2 / B3） | 冲突等级 | 处置 |
| --- | --- | --- | --- | --- |
| `src/fulltext/*`、`src/api/fulltext.js`、`src/client/12d-fulltext.js`、`src/client/19g-render-lib-detail.js` | 主战场 | **不碰**（只调用 `openFulltextReaderForAttachment`） | 无 | — |
| `src/client/18b-settings.js` | 加 OCR 设置面板 | B2 的「自动延伸阅读」开关要加一行 | 中 | 该开关挪到 P1 落地后（B2 收尾或 P2），B2 主体不等 |
| `src/client/19e-render-library.js` | 四页签改名 + 新增「资料」页签 | B3 加「对话」页签 | **高（硬重叠）** | **B3 等 P1 提交后**在其上追加 |
| `src/client/19z-ai-workspace.js` | 可能小改（阅读层联动，P0 已改 12 行） | B1 / B2 / B3 都改 | 中（同文件不同函数区） | B1 先做、小步提交；rebase 时按 §5 重放 |
| `src/client/01d-styles-paper-rich.js` | P1 会继续加全文阅读层样式 | B1 加 `.wd-aw-*` 新样式（集中在我方区块） | 低–中 | 只追加 `.wd-aw-*` / 不改全文区块；一般能自动合 |
| `src/client/19i-pane-resize.js` | 不会碰 | B1-1 | 无 | — |
| `src/client/19a-render-shell.js` / `19n-organize-board.js` / `19r-body-flow.js` | 不会碰 | B1-1（aw 分隔条改 `renderPaneSplitter('ai')`，各 1 行）；B3（`libTab` 白名单 19a 1 行） | 低 | — |
| `src/client/09a-note-render.js` | 不会碰 | B1-2 | 无 | — |
| `src/assistant-workspace.js` | 大概率不碰（P0 只改 1 行） | B2（ContextRef / session.pins）、B3（消息编辑） | 低 | — |
| `src/assistant-retrieval.js` | 大概率不碰（OCR 不改检索） | B2-1（地图 / 多查询 / pins / 配额 / citeIndex） | 低 | — |
| `src/api/assistant.js` | 大概率不碰（P0 改过 9 行） | B1-3（citeIndex）、B2（retrieve 扩展 / read）、B3（消息接口） | 低 | — |
| `src/router.js` | P1 大概率不加路由（P0 已加 6 条） | B2-2 加 1 条 `POST /assistant/read` | 低–中 | 不同行，易合 |
| `package.json`（test 链单行） | P1 会加 OCR 测试脚本 | B1-2 加 `markdown-chat-test`，B2 加 `assistant-context-test` | 中 | 同一行字符串，合并时两边都保留、手工拼一次 |
| `scripts/client-flow-test.mjs`、`scripts/host-test.mjs` | P1 改文案断言 + 加 OCR 断言（大文件） | B1–B3 都在各自区段追加断言 | 中–高（大文件，末尾追加易撞） | 每批只追加在对应测试段；rebase 冲突时两边都保留 |
| `README.md`、`docs/架构与实现现状.md`、`docs/README.md` | P1 必改 | 我落地时改 | 中 | 文案段落不同，手工合；**不在并行期间先改** |
| `docs/AI助手对话与上下文优化方案.md`、本文件 | 不会 | 我 | 无 | 随 B1 一起提交 |

**总结**：B1 与 P1 的硬重叠几乎为零（只有 19z / 01d / 测试文件 / package.json 这类"都改但不同区"的文件）；**B2 服务端为主、低重叠**；**B3 有 1 处硬重叠（19e）→ 等 P1**。

---

## 3. 批次任务清单

> 每项 = 要改的文件 + 关键点；验收以设计稿对应小节为准（列在内）。

### B1（并行做，建议顺序 B1-1 → B1-2 → B1-3 → B1-4；B1-2 与 B1-1 可换序）

**B1-1 助手面板可拖宽**（设计稿 §2；工作量 S–M）
- [ ] `19i-pane-resize.js`：新增 `ASSISTANT_PANE_LIMITS = { min: 320, max: 720, def: 420, fit: 300 }`、`panePrefs.aiWidth` 读写、`aiPaneWidthPx()`、`setAiWidth()`、`commitAiWidth()`；`applyWidthBudget` 增加 `aiFit` 求解（先压助手栏→再压左栏；`assistantV2DockedRail()` 的 1100 阈值不变）；`renderPaneSplitter('ai')` 分支 + `startAiPaneResize`（复用 pointer capture / `wd-col-resizing` / 键盘 ±16、Shift ±64 / 双击复原 420）。
- [ ] `19a-render-shell.js` / `19e-render-library.js` / `19n-organize-board.js` / `19r-body-flow.js`：`awDock` 时右栏分隔条由 `renderPaneSplitter('right')` 改为 `renderPaneSplitter('ai')`（各 1 行）。
- [ ] `19z-ai-workspace.js`：`renderAssistantV2DockPane()` 宽度改用 `aiPaneWidthPx()`；覆盖层 `.wd-aw-sheet` 左上角加 `.wd-aw-resize` 手柄（pointer / 键盘 / 双击，写同一 `aiWidth`；`<640px` 禁用）。
- [ ] `01d-styles-paper-rich.js`：`.wd-aw-resize`、拖动态光标 / 高亮。
- [ ] 测试：`client-flow-test.mjs` 断言（拖动写偏好 / 重载恢复 / 窗口变窄压窄不写偏好 / 双击复原 / 覆盖层拖动 / `<640` 不可拖）。

**B1-2 回答 Markdown 渲染**（设计稿 §3；工作量 M）
- [ ] 新建 `src/shared/markdown-lite.js`：`renderChatMarkdown(src, { mode, streaming })` → HTML 字符串；块级（标题 h1–h4、段落、无序/有序/任务列表（1 级嵌套）、引用、hr、围栏代码、GFM 表格）+ 行内（`code` / 粗体 / 斜体 / 删除线 / https 链接）+ `[R#]` / `[M#]` 输出 `<span data-cite="R2"></span>` 占位 + 先转义后套规则 + 未闭合标记防御。
- [ ] `09a-note-render.js`：`markdownLiteToHtml` 改为复用 `renderChatMarkdown(src, { mode: 'note' })`，笔记页输出保持兼容。
- [ ] `19z-ai-workspace.js`：`assistantV2RenderMessage` 改用渲染器；`assistantV2PaintLive` 改 rAF 合帧 + `streaming` 模式 + 贴底判断（距底 ≤40px 才吸底）。
- [ ] `01d-styles-paper-rich.js`：`.wd-aw-md` 内 h3/h4 / p / ul / ol / blockquote / table / pre code 的排版令牌与 `.wd-aw-text` 去掉 `pre-wrap`（只留助手消息）。
- [ ] 测试：新建 `scripts/markdown-chat-test.mjs`（块级 / 注入 / 流式 / 引用占位）→ 加进 `package.json` test 链；`client-flow-test.mjs` 断言（`<strong>` 存在、无字面 `**`、未闭合围栏）。

**B1-3 引用可点 + 素材预览弹窗**（设计稿 §4；工作量 M）
- [ ] `src/assistant-retrieval.js`：`buildRetrievalReceipt` 给每个 `included` 候选加 `citeIndex: i + 1`（`omitted` 不加）。
- [ ] 新建 `src/client/19zc-material-peek.js`：`openMaterialPeek(ref)` 按 `sourceType` 分发（note / annotation → 只读预览弹窗（`ensureNoteFull` + `renderNoteInto`）+「在素材中打开 / 编辑」；ref → `openRefModal`；refFulltext → `openFulltextReaderForAttachment(key, { locator, page })`；fileChunk → `openFileModal`；chapter/plan/outline → 不弹窗，走定位）。
- [ ] `19z-ai-workspace.js`：`[R#]` chip 渲染 + `.wd-aw-list` 事件委托点击 → `openMaterialPeek`；`assistantV2RefNode` 加 `R#` 编号 + 标题可点；`assistantV2LocateReference` 在 `assistantV2DockedRail()` 时不关助手；历史消息无 `citeIndex` 时回退按 `included` 顺序编号。
- [ ] `01d-styles-paper-rich.js`：`.wd-aw-cite`、弹窗内只读笔记排版（复用 `.wd-note-rich`）。
- [ ] 测试：`host-test.mjs`（retrieve 回执 `citeIndex` 连续 1..n）；`client-flow-test.mjs`（chip 点击 → 弹窗节点、Esc 关闭后仍在原视图 / 助手仍开）。

**B1-4 窗口放大与精简**（设计稿 §6；工作量 S–M，与 B1-1 同文件，建议紧随其后）
- [ ] `19z-ai-workspace.js`：删 `wd-aw-ctx-hint`（只在空会话保留一句短说明）；删成功类 `notice`；删每条 `wd-aw-who`；约定条改对象条右侧芯片 `约定 N`；`details.wd-aw-refs` 改消息区顶部 sticky 细行（展开内联面板）；任务按钮收进 composer 左下「✦ 任务 ▾」菜单；`textarea rows=2`、删尾注、placeholder 改「问助手…」；助手消息去卡片背景改通栏。
- [ ] `01d-styles-paper-rich.js`：对应样式（`.wd-aw-task-menu`、`.wd-aw-refs-line`、`.wd-aw-memory-chip` 等）；助手消息 `max-width: 68ch` 可选。
- [ ] 测试：`client-flow-test.mjs` 更新旧断言（`ctx-hint`/notice/who 不再渲染；`[data-aw-task-menu]`、`[data-aw-refs-line]` 存在）；既有 `[data-aw-input]`、`[data-aw-send]`、`[data-aw-object-select]`、`[data-aw-close]`、`[data-aw-new]` 等钩子不变。

### B2（B1 之后，同一 worktree 接着做；服务端为主）

**B2-1 上下文基础：项目地图 + 钉住 + 检索升级**（设计稿 §5.3–§5.5；工作量 L）
- [ ] `src/assistant-retrieval.js`（或新建 `src/assistant-context.js`，推荐新建）：`buildAssistantProjectMap({...})`（≤2000 字，当前路径全展开 / 其余折叠 / 挂接笔记 ≤20 标题 / 有全文文献 ≤30 / `kind:id` 可读取清单）；`expandQueries(question, object, lastUser)` 多查询；来源配额（每来源 ≤2）；范围加权 ×1.2；`resolvePins(store, pid, pins)`。
- [ ] `assistant-retrieval.js` `buildRetrievalReceipt`：接 `pins`、`budgetMode: 'qa' | 'read'`；pin 项 `mode:'fixed'`、`origin:'pin'` 优先 included；选区 / 长文被截断时 `truncated: true`。
- [ ] `assistant-workspace.js`：`normalizeContextRef` 加 `origin` / `citeIndex` / `truncated`；session 加 `pins`（≤20）+ 更新函数；`normalizeAssistantWorkspace` 兼容旧数据。
- [ ] `api/assistant.js`：`retrieveAssistantEvidence` 接 `pins` / `budgetMode`；`updateAssistantSession` 支持 `pins`（或单独 `PUT .../pins`）。
- [ ] `src/assistant-retrieval.js` `buildWorkspaceAssistantPrompt` / `src/prompts.js`：system 注入【项目地图】+「地图不是证据」规则 + 钉住说明；地图文本含 `kind:id`。
- [ ] `19z-ai-workspace.js`：参考细行内联面板（钉住区 + 本轮已读区 + 省略区）；`＋ 添加参考` 选择器弹窗（搜索笔记 / 批注 / 文献 / 全文 / 资料 / 章节正文 / 章节规划 → 勾选钉住）；每条已读的「钉住 / 查看 / 移除」；「移除并重答」可放 B2-1 末尾或 P2；发送 payload 带 `pins`。
- [ ] `01d-styles-paper-rich.js`：参考面板 / 选择器样式。
- [ ] 测试：新建 `scripts/assistant-context-test.mjs`（地图输出 / 长度 / 多查询 / 配额 / pins 预算）→ 加 `package.json`；`host-test.mjs`（retrieve pins → included/citeIndex/origin；20 pin 预算截断）；`client-flow-test.mjs`（钉住 → 保存 → 重载仍在）。

**B2-2 渐进式披露：延伸阅读（wd-need + `/assistant/read`）**（设计稿 §5.6；工作量 M）
- [ ] `src/shared/assistant-format.js`：`extractReadRequests(text, { validIds })`（与 `extractReviseSuggestions` 同风格，≤3 项、校验 kind/id、返回 `displayText` 去代码块）。
- [ ] `api/assistant.js`：workspace chat `done` 带 `requests`；新增 `readAssistantMaterials`（`POST /assistant/read`，按 kind 取原文，`budgetMode:'read'` ≤12 条 / ≤8000 字，返回 references + receipt）；`router.js` 加 1 条路由。
- [ ] `assistant-workspace.js`：`normalizeMessage` 加 `readRequests` / `readReceipts`。
- [ ] `19z-ai-workspace.js`：渲染「阅读申请」卡片（想继续读清单 + 允许并继续 / 不用了）；允许 → `/assistant/read` → 用返回 references 自动再问一轮 → 追加 assistant 消息（`origin:'read'`、续读标签、各自 refs 独立编号）。
- [ ] 测试：`host-test.mjs`（fd 校验：伪造 id 被丢弃、read 预算、续读 references）、`client-flow-test.mjs`（申请卡片 → 点允许 → 第二条回答）。
- [ ] 「自动延伸阅读」设置开关：**等全文层 P1 落地后**再在 `18b-settings.js` 加（默认关）。

**B2-3 长会话摘要（可选，P2）**（设计稿 §5.8；工作量 S–M）
- [ ] `assistant-workspace.js` `session.summary / summarizedUntil`；后台摘要生成；`api/assistant.js` history 用摘要 + 最近 8 条；发送估算显示。

### B3（等全文层 P1 提交后；先 rebase 到新 `main`）

**B3-1 「对话」页签 + 消息编辑**（设计稿 §7.2–§7.5；工作量 L）
- [ ] `assistant-workspace.js`：`pinned` 会话字段、`updateAssistantMessage(workspace, sid, mid, patch)`（写 `editedAt`）、`deleteAssistantMessage(workspace, sid, mid)`、自动标题。
- [ ] `api/assistant.js`：`PATCH /assistant/sessions/:sid` 支持 `pinned`；新增 `PATCH|DELETE .../sessions/:sid/messages/:mid`（走 `mutateWorkspace` + `baseRevision`）。
- [ ] `19z-ai-workspace.js`：把 `assistantV2RenderMessage` 抽成可复用（`opts.editable` / 无输入栏形态）。
- [ ] `19e-render-library.js`：`chats` 页签——左导航（全部 / 星标 / 按对象类型 / 搜索）｜列表（标题 / 对象标签 / 条数 / 时间 / 行操作）｜右栏详情（消息流 + 逐条编辑 / 删除 + 继续这段对话 + 存为笔记 + 成果卡）；`libDetailTabOf` / `switchLibTab` / 计数；`awDock` 时右栏是助手 → 点会话直接切到助手打开；`NOTE_TYPE_DEFS` 的 `ai-chat` 标签改「对话摘录」。
- [ ] `19a-render-shell.js`：`libTab` 白名单加 `chats`。
- [ ] `01d-styles-paper-rich.js`：对话列表 / 详情样式（沿用 `.wd-lib-*` 令牌）。
- [ ] 测试：`host-test.mjs`（消息 PATCH / DELETE / pinned / baseRevision 409 / 自动标题）；`client-flow-test.mjs`（页签切换、详情渲染、编辑保存、继续对话、旧 `libTab` 三页签断言更新）。

**B3-2 对话增强**（设计稿 §7.6；工作量 M）
- [ ] 上限调整：`WORKSPACE_SESSIONS_LIMIT` 50→200、`WORKSPACE_MESSAGES_LIMIT` 200→500、`WORKSPACE_TOTAL_CHARS_LIMIT` 300 万→800 万；淘汰时跳过 `pinned` 会话；接近上限的提示条。
- [ ] 对话页签：星标置顶、搜索（标题 + 消息正文）、空状态与 `aiRetainChats=false` 提示。
- [ ] 测试：`host-test.mjs`（上限 / 星标免淘汰）、`client-flow-test.mjs`。

---

## 4. 顺序、依赖与体量

| 顺序 | 批次 | 依赖 | 与 P1 并行？ | 体量 |
| --- | --- | --- | --- | --- |
| 1 | B1-1 拖宽 | 无 | ✅ | S–M |
| 2 | B1-2 Markdown | 无 | ✅ | M |
| 3 | B1-3 引用弹窗 | 全文层 P0 的 `openFulltextReaderForAttachment`（已提交） | ✅ | M |
| 4 | B1-4 精简 | 与 B1-1 同文件 | ✅ | S–M |
| 5 | B2-1 上下文基础 | B1-3 的参考细行 | ✅（设置开关除外） | L |
| 6 | B2-2 延伸阅读 | B2-1；P0 的 refFulltext 读取 | ✅（路由 1 行） | M |
| 7 | B3-1 对话页签 | **全文层 P1 提交**；B1-2 / B1-3 | ❌ 等 P1 | L |
| 8 | B3-2 对话增强 | B3-1 | ❌ | M |
| — | B2-3 摘要（可选） | B2-1 | — | S–M |

每批完成定义：本批新测试 + 相关旧测试通过；`npm test` 全量（错峰）exit 0；文档（README / 架构总览 / docs/README）在合并到 `main` 的那次提交里同步。

---

## 5. 分支、提交与冲突约定

- 分支：`feat/assistant-b1`（B1+B2 可同分支，小步提交）；B3 另起 `feat/assistant-b3` 从 P1 提交后的 `main` 拉。
- 提交粒度：一个子批一个 commit，信息 `<批次>：<中文一句话>`（沿用仓库风格，如 `B1-1：助手右栏拖宽与 aiWidth 偏好`）。
- rebase 原则：`19z` / `01d` / 测试文件 / `package.json` / 文档冲突时，**保留对方全部改动，我在其之上重放我的**（`git rebase main` 逐个解；不 `--ours/--theirs` 整文件覆盖）。
- `19z` 特别提醒：P0 对方加了 `refFulltext` 的 2 处（标签、定位分支）；重放时不能丢。
- 测试：错峰跑；我优先单跑 `markdown-chat-test` / `assistant-context-test` / `client-flow-test`，合并前做一次全量。
- 合并到 `main` 的时机：B1 全部完成后（若 P1 那时也提交了，先 rebase 再合）；B2 完成后再合一次。合并后通知对方 / 或在提交信息里写明影响文件。

---

## 6. 立即执行清单（您点头后我就开始）

1. `git worktree add ../dsh-writing-desk-ai -b feat/assistant-b1 11d7e8f` + `npm install`
2. 把设计稿与本文提交到该分支（`docs:` commit）
3. 开工 B1-1（`19i` + `19z` + 4 处分隔条 + 样式 + 测试）→ 自测 → commit
4. B1-2 → B1-3 → B1-4，每批自测 + commit
5. B2-1 → B2-2
6. 观察 `main`：P1 提交后 rebase → 全量测试 → 合入；拉 `feat/assistant-b3` 做 B3


---

## 7. 实施记录与合并结果（2026-12-22）

**提交链（`feat/assistant-b1`，最终 rebase 到全文层 `7759de4`）**

| 提交 | 内容 |
| --- | --- |
| `254ef6d` | docs：v3 设计稿 + 本规划 |
| `5b36ea9` | B1-1 助手面板可拖宽（`aiWidth`，覆盖层手柄 `.wd-aw-resize`，分隔条 `ai`） |
| `5afdb96` | B1-2 Markdown 渲染（`markdown-lite.js` + `19zb`，流式 rAF 合帧） |
| `ba9eb70` | B1-3 引用芯片可点 + `openMaterialPeek` 五类弹窗（`19zc-material-peek.js`） |
| `13da889` | B1-4 窗口精简（去 who / 提示 / 成功 notice、约定芯片、参考细行、任务菜单、输入自动增高） |
| `373a0fb` | B2-1 上下文（`assistant-context.js`、多查询 / 钉住 / 来源配额 / 范围加权、钉住 UI） |
| `6618b5a` | B2-2 `wd-need` 延伸阅读（`/assistant/read`、`PATCH messages`、申请卡片 + 允许并继续续读） |
| `434e7c4` | B3 素材「对话」页签 + 消息编辑 / 删除 / 星标 + 上限调整 |
| `31f5267` | 合并适配（补 `match` 字段、五页签测试断言） |

**与并行开发的合并**：另一 agent 已提交全文层 P0–P2（`11d7e8f` → `7759de4`）。本分支逐个提交 rebase 到 `7759de4`，解冲突 9 处：`client.js / client.js.map`（每次重建）、`package.json`（测试链合并，保留双方新脚本）、`src/assistant-retrieval.js`（手工合并：向量召回 + RRF 融合与原 `match` 字段保留，叠加多查询 / 钉住优先 / 来源配额 / 范围加权 / 选区截断）、`src/api/assistant.js`（`buildRetrievalReceipt` 参数合并）、`src/client/04-state.js`（清理自动合并产生的重复 `fileTypeFilter`）、`scripts/client-state-test.mjs`、`scripts/client-board-test.mjs`（四页签断言 → 五页签「笔记｜批注｜文献｜资料｜对话」）。快进合并后 `main` 工作区干净。

**验证**：`npm test` 91 条命令 EXIT=0；`client-flow-test` 821 项、`host-test` ALL OK；新增单测 `markdown-chat-test` 26、`assistant-context-test` 28、`read-requests-test` 14；既有 `assistant-workspace-test` 40、`assistant-retrieval-test` 16、`embedding-test` 34、`paper-card-test` 31、`client-board-test` 263、`client-state-test` 9 全过。

**部署**：测试通过后按 README 同步到 `~/.dsh/profiles/desktop/node_modules/dsh-writing-desk/` 并完全退出重开 DSH（仅刷新页面不加载新代码；已按此执行，`client.js` 哈希一致）。
