# 写作台 AI 助手优化方案（v3 · 对话体验 / 上下文 / 对话素材）

> 归档说明（2026-12-23）：本文已与《AI助手系统性设计方案-v2》合并并归档，正文冻结、仅作设计背景与实施追溯；合并摘要见 [AI助手工作区设计与实施记录（v2+v3合并稿）.md](./AI助手工作区设计与实施记录（v2+v3合并稿）.md)，现行口径见 [架构与实现现状.md](../架构与实现现状.md) §8 与 [../README.md](../README.md)。文中相对链接为移动前路径。

> 状态：**已实施（2026-12-22，B1–B3 全部落地并合入 `main` @ `31f5267`）** · 设计定稿 2026-12-22 · 设计基线 `main` @ `11d7e8f`（实施期间另一 agent 的《文献全文与资料池方案》P1/P2 已合入 `7759de4`，本方案分支 rebase 后再合并；实施记录与偏差见文末 §13）
> 范围：助手 v2 工作区（`19z-ai-workspace.js`）的六项反馈：① 右栏拖宽 ② 回答 Markdown 渲染 ③ 引用素材可点、弹窗预览 ④ 上下文管理（核心）⑤ 窗口放大与精简 ⑥ 素材新增「对话」类型。
> 依据：`src/client/19z-ai-workspace.js`、`src/client/19i-pane-resize.js`、`src/client/19d-render-materials.js`、`src/client/19e-render-library.js`、`src/client/19g-render-lib-detail.js`、`src/client/09a-note-render.js`、`src/assistant-workspace.js`、`src/assistant-retrieval.js`、`src/api/assistant.js`、`src/llm.js`、`docs/AI助手系统性设计方案-v2.md`。
> 本文只谈方案，不改代码；实施另起分支 / 提交。旧版 AI 抽屉（`19v-ai-chat.js`）不在本轮改造范围（保留为回退路径）。
>
> 后续调整（2026-12-22）：文献全文（`refFulltext` / 全文阅读层 / 摘要卡）与素材「资料」池（`fileChunk` / 资料文件）已整体下线并摘除；助手当前只覆盖 chapter / plan / outline / note / annotation / ref，证据检索为纯关键词 BM25 并把索引缓存到 `derived/index/`。文中涉及全文 / 资料的类型与入口为设计期记录，现行口径见 [架构与实现现状.md](./架构与实现现状.md) §8。

---

## 0. 一页结论

| # | 用户反馈 | 诊断（代码依据） | 方案一句话 | 批次 |
| --- | --- | --- | --- | --- |
| 1 | 右栏不能拖宽 | 停靠形态**有**分隔条，但 `PANE_LIMITS.right.max = 480`；覆盖层 `.wd-aw-sheet`（`min(460px,96vw)`）完全没有拖拽 | 助手接管右栏时用独立宽度偏好 `aiWidth`（320–720，默认 420，双击复原），覆盖层左缘加拖拽手柄；窗口不够时让纸面优先、自动压窄 | B1 |
| 2 | 回答里还有 Markdown 标记 | `.wd-aw-text` 是 `white-space: pre-wrap` 纯文本，直接塞 `msg.content`/`textContent`，没有任何解析 | 新建共享 `src/shared/markdown-lite.js`（转义安全，支持标题 / 列表 / 表格 / 代码 / 引用），流式按帧重绘 | B1 |
| 3 | 引用素材应可点、弹窗打开 | 回答里的 `[R1]…[R6]` 原样显示、不解析；「本次参考」托盘无编号，点「定位」会**关闭助手**并整页跳走 | 统一引用渲染器（`[R#]` → 可点 chip）+ 统一「素材预览弹窗」`openMaterialPeek()`（笔记 / 批注 / 文献 / 全文 / 资料）；窄屏才关助手 | B1 |
| 4 | 上下文管理不够（整本书场景） | 只有「单对象 + 一次 BM25（≤6 条 × 600 字）+ 最近 15 条历史」；无固定参考、无目录、无法让 AI 继续读 | **三层混合**：固定层（对象 + 作者钉住）＋ 自动层（项目地图 + 检索 + 「申请阅读」渐进式披露）＋ 作者覆盖（可移除、可钉住） | B2 |
| 5 | 对话区太小、提示多、按钮挤 | 头部 + 对象条 + 一行说明 + 约定条 + 参考托盘（最高 178px）+ 每次回答后的 notice + 任务按钮行 + 输入框 + 尾注，常驻占掉一半高度 | 删除成功类 notice / 说明文字 / 尾注，任务按钮收进「任务 ▾」菜单，约定条与参考托盘折叠成细行；默认宽 420 可拖到 720 | B1 |
| 6 | 素材加「对话」类型，历史可看可改 | 会话存在 `ai-workspace.json` 的 `sessions[]`，但只能从面板下拉切换；「存为笔记」是手动、一次性的 | ① 素材新增**对话**页签（三栏：分类｜列表｜对话详情），直接以 `ai-workspace.sessions` 为唯一事实源；支持查看、继续、重命名、逐条编辑 / 删除、星标、搜索 | B3 |

**分期一句话**：B1 = 界面与渲染（需求 1/2/3/5，体感提升最快）；B2 = 上下文（需求 4，核心）；B3 = 对话素材（需求 6）。B1 的四项互不依赖，可拆成 4 个小提交。

---

## 1. 现状与依据（读代码得出的事实）

### 1.1 助手 v2 面板的形态与布局

- 宽屏（`rootEl.clientWidth ≥ 1100` 且非专注）`assistantV2DockedRail()` 为真：`renderWorkspace` / `renderBodyWorkspace` / `buildNoteOrganize` / `buildLibraryInner` 在**原右栏同一槽位**渲染 `renderPaneSplitter('right')` + `renderAssistantV2DockPane()`，宽度 `paneWidthPx('right')`。
- 窄屏 / 专注：覆盖层 `renderAssistantWorkspaceLayer()` → `.wd-aw-layer`（fixed 全屏）+ `.wd-aw-sheet`（`width: min(460px, 96vw)`，无拖拽）。
- 右栏宽度体系（`19i-pane-resize.js`）：`PANE_LIMITS.right = { min: 280, max: 480, def: 320, fit: 230 }`；`PAPER_MIN = 480`；拖动上限还受 `maxByBudget = ws.width − other − paperFloor − CENTER_PAD` 约束；偏好存 `panePrefs.rightWidth`（`saveUiPrefs()`）。拖动中给 `body` 加 `wd-col-resizing`。

### 1.2 面板内从上到下的常驻元素（`assistantV2SheetNode()`）

| 块 | 元素 / 选择器 | 占位 |
| --- | --- | --- |
| 头部 | `.wd-aw-head`：标题「✦ 助手」+ 会话 `<select>` + 新会话 + 关闭 | 1 行 |
| 对象条 | `.wd-aw-object-bar`：「在写」+ 对象 `<select>` + 可选「用当前」 | 1 行 |
| 说明 | `.wd-aw-ctx-hint`：「先检索项目里的笔记、文献与正文，只把采用的片段（最多 6 条）交给模型。」 | 1 行 |
| 约定条 | `.wd-aw-memory`：「项目约定 · N 条已确认」/「还没有项目约定」+ 管理 | 1 行 |
| 消息区 | `.wd-aw-list`（`flex: 1`）+ 成果卡 | 弹性 |
| 参考托盘 | `<details class="wd-aw-refs">`：采用 n · 省略 m，展开后 `max-height: 178px` 滚动 | 折叠 1 行 / 展开最多 178px |
| 提示 | `.wd-aw-notice`：每次回答后写入「回答已保存到当前会话。本次带入 N 条项目约定。」 | 1–2 行 |
| 任务 | `.wd-aw-tasks`：2 个主任务 + `更多任务` details | 1 行 |
| 输入 | `.wd-aw-composer`：`textarea rows=3` + 「Enter 发送 · Shift+Enter 换行」+ 发送 | 3 行 + 尾注 |

### 1.3 回答渲染与引用

- `assistantV2RenderMessage()` → `h('div', { class: 'wd-aw-text' }, msg.content)`；CSS `.wd-aw-text { white-space: pre-wrap; … }`。**没有任何 Markdown 解析**，`**`、`###`、`-`、表格 `|` 原样显示。
- 流式：`assistantV2PaintLive()` 每个 SSE `delta` 直接 `el.textContent = streamingText`。
- 提示词（`buildWorkspaceAssistantPrompt`）明确要求模型「关键判断在该句末尾附上对应的 `[R1]、[R2]` 标记」，`[R#]` 按 `included` 顺序编号；但前端完全不解析 `[R#]`。
- 来源托盘 `assistantV2RefNode()`：只有类型标签 / 标题 / 定位 / 字数 / 摘录，**没有 R 编号**，与正文 `[R#]` 对不上；点「定位」→ `assistantV2LocateReference()` 先 `assistantV2State.open = false` 再跳走（笔记 → `openNoteModal` 切到素材页右栏；文献 → `openLibDetail('ref')`；全文 → `openFulltextReaderForAttachment`（弹窗阅读层）；资料 → `openFileModal`（弹窗）；正文 → 跳章节并恢复选区）。
- 已有的弹窗能力：`showModal / closeModal`、`openRefModal`（文献详情）、`openFileModal`（资料）、`openFulltextReader`（全文阅读层，全文层 P0 新增）、`buildNoteRendered / renderNoteInto`（笔记富文本 / Markdown 只读渲染）。`openNoteModal` **不是**弹窗——它会切到素材页。

### 1.4 上下文（检索）现状

- 流程：`assistantV2Send` → `POST /assistant/retrieve { query, object }` → 回执 `receipt`（`candidates ≤12`，`included ≤6`，每条 ≤600 字，总 ≤8000 字，`omitted` 记 `budget`）→ `POST /assistant/chat { mode:'workspace', object, references: receipt.included, messages }`。
- 索引（`buildRetrievalIndex`）：章节正文 `chapter`、规划 `plan`、大纲 `outline`、笔记 `note`、批注 `annotation`、文献题录 + 摘要 `ref`、文献全文 `refFulltext`（全文层 P0 新增，按页 / 章节切段，每篇最多 2 条候选）、资料文字 `fileChunk`。中文二元切片 + 英文词 BM25，无 embedding。
- 固定片段 `fixedChunksForObject`：`chapter` → 该章正文 ≤2 块；`note` → 该笔记 / 批注 ≤2 块；`selection` → 选区 1 块（≤600 字，**超出的选区会被截掉**）；`full` / `project` / `subtree` / `chapters` / `note-group` **没有固定片段**，全靠 query 检索。
- 历史：客户端 `assistantV2ApiHistory` 取最近 15 条全文进 `messages`；服务端 system prompt 里 `history` 只取最近 8 条、每条压成 500 字。没有会话摘要 / 压缩。
- 项目约定（`assistant-memory.json`）：≤30 条带入 prompt，`[M#]` 标号，非证据。
- 没有：作者固定参考（pin）、项目目录 / 地图、多查询、来源间配额（除全文 2 条外）、让模型「再读一点」的机制、上下文大小的可见性（只有折叠的「本次参考」）。

### 1.5 对话存储现状

- `ai-workspace.json`（每项目一份，随项目备份 / Git）：`{ schema:1, revision, activeSessionId, sessions[], artifacts[] }`；上限：会话 50、每会话消息 200、成果 200、单条消息 12000 字、payload 20 万、总字符 300 万（超预算按 `updatedAt` 淘汰最旧）。
- 一条消息字段：`id / role / at / content / status / turn / turnId / refs[]（ContextRef）/ artifactIds / model / error`。
- `ContextRef`：`id / sourceType / sourceId / chunkId / title / locator / excerpt / excerptHash / chars / mode(fixed|retrieved|omitted) / included / omitReason`。
- 会话只在助手面板头部下拉里可见；`PATCH /assistant/sessions/:sid` 目前只支持 `title` 与 `active`；没有消息级编辑 / 删除接口。
- 另有一条独立的「存为笔记」路径：`kind: 'ai-chat'` 的笔记（`21z` 的 `assistantV2SaveMessageAsNote` / `aiDrawerSaveNote`），进 `notes.json`、收件箱、可挂章节、会进检索索引。这是**手动摘录**，不是会话本体。

### 1.6 能力边界

- `src/llm.js` 的 `streamText` 只处理 `text-delta` 与 `finish` 两类 chunk，**没有 tool-call 通道**。因此「让模型自由调用检索工具」的多步 agent 循环在 P0 不能依赖原生 function calling；渐进式披露用「文本块协议 + 服务端校验执行」（与现有 ` ```wd-revise ` 同构）实现，不新增模型能力依赖。

---

## 2. 需求 1 · 助手面板可拖宽

### 2.1 设计判断

- 停靠形态**已经**有 `renderPaneSplitter('right')` 可拖，用户仍觉得「不能拖 / 太小」，三个原因叠加：① 上限 480px，对长回答太窄；② 拖宽受纸面预算约束，窗口 1100–1400px 时几乎拖不动；③ 覆盖层（窄屏、专注）完全不能拖。另外 `rightWidth` 与「规划 / 文献 / 注释」右栏共用，助手拉宽后切回规划栏也变宽——不一定符合预期。

### 2.2 方案

**① 独立宽度偏好 `aiWidth`**

| 项 | 值 |
| --- | --- |
| 存储 | `panePrefs.aiWidth`（`localStorage`，经 `saveUiPrefs()`），与 `rightWidth` / `outlineWidth` 并列 |
| 范围 | `ASSISTANT_PANE_LIMITS = { min: 320, max: 720, def: 420, fit: 300 }` |
| 生效 | `assistantV2DockedRail()` 为真时：`renderAssistantV2DockPane()` 的 `.wd-aw-layer.is-pane` 宽度用 `aiPaneWidthPx()`（偏好与自动压窄 `aiFit` 取小）；普通右栏仍用 `paneWidthPx('right')`，互不影响 |
| 拖动 | 新增 `startAiPaneResize(e)`（或给 `startPaneResize(side)` 加 `'ai'` 分支，复用同一套 pointer capture / `wd-col-resizing` / `budgetKey` 机制）：上限同时受「720」与「纸面预算」`ws.width − leftWidth − PAPER_MIN − CENTER_PAD` 约束；拖动中只改 DOM inline width，松手写偏好 |
| 双击 | 复原 `def = 420` |
| 窗口变小 | `applyWidthBudget` 增加 `aiFit` 求解：放不下时先压窄助手栏（下限 300）→ 再压左栏 → 最后由 `assistantV2DockedRail()` 的 1100 阈值切回覆盖层；自动压窄不写偏好，窗口恢复后还原 |
| 键盘 | 分隔条 `tabindex=0`、`role=separator`，←/→ 每次 ±16px（Shift ±64px），Home 复原默认 |

**② 覆盖层拖拽**

- `.wd-aw-sheet` 左侧加 8px 手柄 `.wd-aw-resize`（`position:absolute; left:-4px; top:0; bottom:0; cursor:col-resize`；hover/focus 显示 2px `--wd-accent` 竖线）。
- 拖动改 `sheet.style.width`，范围 `min 340 … min(920, 96vw)`，写同一个 `panePrefs.aiWidth`（扣掉 0：覆盖层直接用偏好的 px；`< 640px` 窗口仍 100vw 不可拖）。
- 手柄同样支持键盘与双击复原。

### 2.3 验收

1. 宽屏停靠：拖到 700px 后松手，`panePrefs.aiWidth === 700`；重载后仍为 700；切回「规划」右栏宽度仍是 `rightWidth`。
2. 窗口 1200px 时拖动上限 = `1200 − 左栏 − 480 − 28`；窗口缩到 1150 不写偏好地压窄；缩到 < 1100 切覆盖层；放大回来恢复 700。
3. 覆盖层拖动生效并写同一偏好；`< 640px` 拖不动。
4. 双击分隔条 / 手柄复原 420。
5. `client-flow-test` 新增断言（拖动 → 偏好 → 重渲染宽度）；`host-test` 无接口改动。

---

## 3. 需求 2 · 回答 Markdown 渲染

### 3.1 设计判断

模型输出是标准 Markdown（标题、粗体、列表、表格、代码块、`[R#]`）。现状纯文本显示，**必须**在前端渲染；但不能引入第三方 Markdown 库（仓库无此依赖、离线插件），也不应直接 `innerHTML` 模型输出。项目已有 `markdownLiteToHtml`（`09a-note-render.js`），但它面向笔记：不支持表格 / 删除线 / 引用内引用标记，且没有流式与 `[R#]` 处理。做法：抽到 `src/shared/` 做纯函数库，笔记与助手共用算法、各自决定输出。

### 3.2 渲染器：`src/shared/markdown-lite.js`

纯函数、无 DOM 依赖，导出 `renderChatMarkdown(src, opts)` → HTML 字符串：

**块级**（按行扫描）

| 语法 | 输出 |
| --- | --- |
| `#`…`####` | `<h1>`–`<h4>`（聊天气泡内统一降一档：h1/h2→`h3` 样式，h3/h4→`h4`） |
| 段落 / 换行 | `<p>`（单换行 `<br>`） |
| `-` / `*` / `+` 无序、`1.` / `1)` 有序 | `<ul>` / `<ol>`，支持 1 级缩进嵌套；任务清单 `- [ ]` / `- [x]` → 只读 `☐ / ☑`（不带 checkbox 交互） |
| `>` 引用 | `<blockquote>` |
| `---` / `***` | `<hr>` |
| ```` ```lang ```` 围栏代码 | `<pre data-lang><code>`（转义；不引语法高亮库） |
| GFM 表格（`| a | b |` + 分隔行 `| --- |`） | `<table><thead><tbody>`（列数按表头对齐；列多时外层 `overflow-x:auto`） |

**行内**（先 `escapeHtml` 再套规则，杜绝注入）

- `` `code` ``、`**粗体**` / `__粗体__`、`*斜体*` / `_斜体_`、`~~删除线~~`、`[文字](https://…)`（仅 `http(s)`，`target="_blank" rel="noopener noreferrer"`；其他协议降级为纯文字）；
- **引用标记** `[R#]`、`[M#]` 不在此层处理：渲染器保留为独立占位 `<span data-cite="R2"></span>`，由调用方（`19z`）按本轮 `sources` 替换成可点 chip（见 §4），未知编号的占位直接去掉（不影响排版）；
- 图片语法 `![alt](url)`：不加载外链图，降级为文字链接；
- 孤立标记防御：未闭合 `**`、行首 `#` 后无空格、列表符后无内容等按普通文字输出（保证「不把 `*` 原样露出来」与「不误吞正文」两者都不出错）。

**与笔记页的关系**：`09a-note-render.js` 的 `markdownLiteToHtml` 改为调用 `renderChatMarkdown(src, { mode: 'note' })` 或在 `renderChatMarkdown` 上增加选项（不改变笔记现有输出，回归由 `rich-text-test` / `client-flow-test` 兜底）。

### 3.3 流式渲染

- `assistantV2PaintLive()` 从 `el.textContent = text` 改为：`text` 攒到下一帧，用 `requestAnimationFrame` 合并（一帧最多重绘一次），`el.innerHTML = renderChatMarkdown(text, { streaming: true })`（或替换为 `template.content` 节点）。
- **未闭合围栏**：`streaming: true` 时把未闭合的 ```` ``` ```` 当已开始的 `<pre>` 渲染，避免最后半段代码块退化成正文。
- **表格**：只渲染已闭合的完整表格行；流式到一半的表格先按普通段落显示，闭合后成表。
- **引用 chip**：流式中出现的 `[R#]` 立即替换成 chip（`msg` 还没 `refs` 时用 `assistantV2State.lastReceipt` 的 `included`；结束时以消息里保存的 `refs` 为准）。
- **滚动**：只有列表本来贴底（距底 ≤ 40px）时才在重绘后吸底；用户上滚看历史时不抢滚动。
- 重绘后重新绑定 `data-cite` 的点击（用事件委托挂在 `.wd-aw-list` 上，不逐节点绑）。

### 3.4 其他位置

- 助手消息（`.wd-aw-text`）：完整渲染。
- 成果卡详情里的模型长文本（`.wd-aw-plan-text`，如研究缺口回答、回应稿、审阅问题）：套同一渲染器（`white-space: pre-wrap` 去掉）。
- 用户消息：保持纯文本 + 换行。
- 旧版抽屉 `19v-ai-chat.js`：可选共享同一渲染器，不改其行为。

### 3.5 验收（新增 `scripts/markdown-chat-test.mjs` 纯函数单测 + `client-flow-test` 断言）

1. `**粗体**` → `<strong>`，输出不含字面 `**`；`### 小标题` → 标题节点，不含 `###`。
2. 表格、任务列表、代码块、嵌套列表、引用输出符合上表。
3. `<script>alert(1)</script>`、`<img onerror>`、`[x](javascript:…)` 均被转义 / 屏蔽。
4. 流式：输入 `**粗`（未闭合）不抛错、不露 `**` 以外的坏结构；未闭合围栏输出 `<pre>`；连续 20 个 delta 最多触发一帧重绘（计数断言）。
5. `[R2]` 占位在未提供 sources 时被清掉，提供时变成 `button[data-cite="R2"]`。
6. 既有 `rich-text-test` / `client-flow-test` 全量通过。

---

## 4. 需求 3 · 引用素材可点、弹窗打开

### 4.1 设计判断

三件事要同时成立：**正文 `[R#]` 可点**、**「本次参考」托盘编号与正文一致**、**点击后不离开当前写作现场**（弹窗预览，而不是现在的「关助手 + 切视图」）。

### 4.2 编号统一

- 服务端 `buildRetrievalReceipt`：`included` 按顺序已是 `prompt` 里 `[R{i+1}]` 的顺序。给每个 `included` 候选加 `citeIndex: i+1`；`omitted` 候选没有 `citeIndex`。
- 客户端 `assistantV2Send` 里 `live.refs = receipt.candidates`（现状存的就是候选列表）；渲染时 `R#` 映射 = `candidates.filter(r => r.included && r.citeIndex)`，与托盘共用同一映射。
- 旧消息（此前保存的 `refs` 无 `citeIndex`）：客户端回退为「按 `included === true` 顺序编号」，保证历史会话也能点。

### 4.3 消息内引用 chip

- 渲染：`[R1]` → `<button type="button" class="wd-aw-cite" data-cite="1" title="文献 ·《…》第 12 页">R1</button>`；样式：小号胶囊（`--wd-accent-soft` 底、`--wd-accent` 字、`aria-label` 带来源标题），hover 有下划线；`[M1]`（项目约定）同样渲染为不可点的浅色 chip，title 显示约定文本。
- 点击（事件委托）：`assistantV2OpenRefPreview(ref)` → 见 §4.4。
- 未知编号（模型幻觉出的 `[R9]`）：不出 chip，按普通文字处理并在 hover 提示无来源（不静默给假链接）。
- 来源托盘 `assistantV2RefNode`：`included` 项前面加与正文一致的 `<span class="wd-aw-cite">R1</span>`；标题改为可点按钮（`data-aw-ref-open`），点击同样开弹窗；原来的「定位」保留为行尾次按钮（改成 `定位原文`）。未发送候选不编号，灰态显示「未发送·超预算」。
- 「存为证据表」的 `rows` 不变；证据表里的来源列（`source` / `sourceId` / `sourceType`）也可点开同一弹窗（P1 顺手）。

### 4.4 统一「素材预览弹窗」：`openMaterialPeek(ref)`（新文件 `src/client/19zc-material-peek.js`）

一个入口，按 `sourceType` 分发；统一用 `showModal`（宽 660，`max-height: 80vh`，内容区独立滚动，Esc 关闭），底部固定操作行：

| sourceType | 弹窗内容 | 底部按钮 |
| --- | --- | --- |
| `note` | 标题 + 类型徽章 + 来源提示 + **只读正文**（`renderNoteInto`：富文本 / Markdown 自动适配）+ 更新时间 + 标签 | `在素材中打开`（`openLibDetail('note', id)` 并关闭弹窗）、`编辑`（`openNoteModal` → 切到素材页编辑）、关闭 |
| `annotation` | 同 note（批注即 `kind: 'zotero-annotation'` 的笔记），附 Zotero 回链按钮（有 `zoteroAnnotationUrl` 时） | `在素材中打开`、关闭 |
| `ref` | 复用 `openRefModal(refKey)`（文献详情 + 「在 Zotero 中打开」；全文层 P0 的「读全文」面板已在详情内） | — |
| `refFulltext`（id = 附件 key） | `openFulltextReaderForAttachment(key, { locator: ref.locator, page: ref.page })`（全文层 P0 的只读阅读层弹窗，已定位到命中页 / 章节） | — |
| `fileChunk`（id = 文件 id） | `openFileModal(fileId)`（文本 / PDF / 媒体预览）；locator 有字符段时 P1 高亮滚动 | — |
| `chapter` / `plan` / `outline` | 不弹窗（是写作内容不是素材）→ 走 `assistantV2LocateReference`：**宽屏停靠时不关闭助手**，直接跳章节并恢复选区；仅覆盖层形态关闭助手 | — |

- 笔记 / 批注弹窗的数据：先查 `S.cache.noteFull[id]`，没有则 `ensureNoteFull(id)`（已有函数，内部走 `GET /notes/:nid`），加载中显示骨架；已删除的笔记给「原笔记已不存在」。
- **不改变当前写作视图**：弹窗是纯预览层，不切 `S.ui.mode`、不动 `S.ui.libDetail`；只有点「在素材中打开 / 编辑」才跳转。
- 关闭弹窗后焦点回到触发它的 chip / 托盘项。

### 4.5 验收

1. 问一个只命中文献全文的问题，回答中 `[R1]` 显示为 chip；点开 → 阅读层弹窗并跳到命中页；Esc 关闭后仍在原章节、助手仍打开。
2. 命中笔记 → 点击打开笔记只读弹窗，正文渲染完整（富文本笔记也正常）；点「在素材中打开」→ 切到素材页右栏详情。
3. 命中资料 → 文件弹窗；命中文献题录 → 文献详情弹窗。
4. 托盘第一条带「R1」且与正文编号一致；点击托盘标题与点击正文 chip 等效。
5. 历史会话（无 `citeIndex` 的旧 `refs`）仍可点。
6. 正文、选区类参考点击后跳到章节并选中对应字符范围（宽屏下助手不关闭）。

---

## 5. 需求 4 · 上下文管理（核心设计）

### 5.1 先回答「自动渐进式披露 vs 手动选择」

| 方案 | 优点 | 问题 | 适用 |
| --- | --- | --- | --- |
| A. 给 AI 目录 / 索引，让它自己读（自动渐进式披露） | 省事；问题宽泛时能找到作者没想起的材料；整本书规模下才可行 | 可能读偏 / 漏读；读多少、花多少不可控；模型可能把没读到的内容当已读来编；当前 `llm.js` 无 tool-use 通道 | **默认主体**，但做成「目录 + 申请 → 授权读取」，不是放任自循环 |
| B. 作者手动勾选参考 | 完全可控、可审计 | 整书几百条笔记 / 文献 / 章节，逐次勾选不可行；作者变成「上下文搬运工」 | 只用于补 **少量「必读」**（钉住） |
| **C. 混合（推荐）** | 默认自动；作者随时能钉住、能移除、能看清单；每一步读取都有回执 | 需要多一套 UI 与回执字段 | ✅ |

**一句话**：**默认给 AI 一张「图书馆目录」，它先看目录、再按需检索 / 申请阅读；作者像导师，可以钉住必读、可以划掉不该读的，且始终看得到这一轮到底送了什么。** 三者是一套东西的三层，不是三选一。

### 5.2 上下文四层模型

```
第 1 层  本轮对象（object）        章节 / 子树 / 选区 / 笔记 / 全文 / 项目   —— 现状保留，决定基础范围
第 2 层  项目约定（memory）        作者确认的约定 ≤30 条（[M#]，非证据）        —— 现状保留
第 3 层  参考（references，预算内）  ├─ 钉住 Pin（作者显式，跨轮保留，优先占预算）
                                    ├─ 自动检索 Retrieve（BM25，按 query 从全库取）
                                    └─ 延伸阅读 Read（AI 申请 / 作者批准后读取）
第 4 层  对话历史（history）        最近 15 条；长会话加滚动摘要（B2-3 可选）
```

发送给模型的内容 = **项目地图（system，元数据，不占证据预算）+ 约定 + 参考（≤ 预算）+ 历史 + 问题**。地图与约定都明确标注「不是证据，不能配 `[R#]`」。

### 5.3 项目地图（目录）

- 服务端新函数 `buildAssistantProjectMap({ project, chapters, notes, refs, files, fulltexts, object, pins })`（放 `src/assistant-retrieval.js` 或新 `src/assistant-context.js`，纯函数，便于单测）→ 一段 Markdown 文本，注入 `buildWorkspaceAssistantPrompt` 的 system 开头：

```
【项目地图】（只是目录，不是证据；不得据此编造 [R#]，要引用请从「本次实际参考」取，或按规则申请读取）
《项目书名》｜8 章 42 节｜正文 6.8 万字｜目标 12 万字
章节结构：
- 1 绪论〔4,200 字｜有规划｜目标 8,000〕
  - 1.1 研究背景〔3,100 字〕
  - 1.2 问题提出〔1,100 字｜无规划〕
- 2 文献综述〔0 字｜有规划〕
- …其余 5 章未展开（共 27 节）
本轮对象：章节 · 1.2 问题提出〔1,100 字｜有规划｜挂接笔记 3 条｜可引文献 12 篇〕
素材概况：笔记 186 条｜批注 64 条｜文献 74 篇（31 篇有全文）｜资料 9 个（list: …）
已钉住：笔记《…》、文献《Smith 2019》
可读取（kind:id）：chapter:<章节id> · plan:<章节id> · note:<笔记id> · annotation:<笔记id> · ref:<key> · refFulltext:<附件key> · fileChunk:<文件id>
```

- **长度与展开规则**（总 ≤ 2000 字）：
  - 章节树：当前对象的祖先链 + 自身 + 直属下级**全部展开**；其余只展开顶层章；顶层章 > 15 个时只列前 15 + 「其余 N 章」。
  - 素材：只列「本轮对象挂接的笔记」（≤20 条标题）与「有全文的文献」（≤30 篇标题，标 `refFulltext:<key>`）；其余只给总数。全文层 P0 的 `fulltext` 统计由 `retrieval-index` / `fulltext/store` 提供。
  - `kind:id` 清单只列**可读取的实有 id**（地图里出现而实际不存在的 id 服务端 Read 时拒绝）。
- 地图本身每轮现算（数据都在内存，成本可忽略）；把 `mapVersion = sha256(地图文本)` 记进本轮回执，便于排查。

### 5.4 自动层升级：检索（Retrieve）

1. **多查询扩展（确定性，不调用模型）**：`queries = 去重 [① 用户原句, ② 本轮对象标题 + 用户原句里的实词, ③ 最近 1 条用户消息里的实词]`；各自 BM25 取 top，合并去重后按最高分排序。解决「问『这节还缺什么论证』」这类没有实词的问题在整书里检不出东西。
2. **范围加权（不排除）**：属于本轮对象范围（当前章节 / 挂接笔记 / 可引文献）或已钉住来源的候选，分数 ×1.2；范围外的保留机会，避免「只在本章找」漏掉跨章节材料。
3. **来源配额**：每来源最多 2 条候选（`refFulltext` 已是 2；扩展为对所有来源生效，保证笔记、批注、文献、正文、资料都有机会）；固定片段（对象的正文 ≤2 块）不占「按来源」概念，排在最前。
4. **预算分级 `budgetMode`**：
   - `qa`（默认）= 现状：候选 12 / 采用 6 / 每条 600 字 / 总 8000 字。
   - `read`（延伸阅读单次）：候选 12 / 采用 12 / 每条 600 字 / 总 8000 字。
   - 统稿 / 综述等全稿级任务仍走既有按章批处理，不进对话预算。
5. **选区不截断的提醒**：`selection` 固定片段现在只取前 600 字；回执里标 `truncated: true`，UI 的「本轮参考」对该条显示「选区 1,200 字，仅送前 600 字」并给「让助手读完整选区」的入口（走 Read）。

### 5.5 固定层：钉住（Pin）

- **数据**：`session.pins: ContextRef[]`（会话级，跨轮保留；随 `ai-workspace.json` 保存；`normalizeContextRef` 增加 `origin: 'pin' | 'object' | 'retrieval' | 'read'`、`citeIndex`，旧数据缺省 `origin` 按 mode 推断，schema 不变）。上限 20 条 / 会话。
- **服务端**：`POST /assistant/retrieve` body 增加 `pins: [{ sourceType, sourceId, locator? }]`（或直接传已保存的 `session.pins`）。服务端按 `sourceType` 从 store 取原文（笔记正文 / 批注 / 文献题录 + 摘要 / 文献全文首段或指定页 / 资料文字 / 章节正文或规划），每条裁 ≤600 字，**优先进入 `included`**（`mode: 'fixed'`，`origin: 'pin'`），占用「采用 6 / 8000 字」预算；钉住太多导致自动检索没空间时，回执 `budget` 如实反映。
- **客户端入口**：
  1. 助手面板输入框上方「参考」细行 → 展开面板里的「钉住」区 → `＋ 添加参考` 打开选择器弹窗（搜索并勾选：笔记 / 批注 / 文献 / 全文 / 资料 / 章节正文 / 章节规划）；
  2. 素材详情与章节视图（P1 可选）：`…` 菜单 / 按钮「钉到助手参考」；
  3. 本条回答的「本轮参考」列表里每条右侧有「钉住」小按钮（把这条自动检索到的片段固定到后续轮次）。
- **渲染**：本轮消息的「参考」条里钉住项标 `钉` 徽章；移除即 PATCH 会话 pins 并重算下轮回执。
- **不钉住的默认**：钉住是「明确要它一直看」的少量材料（≤20），不是每个问题都要钉。

### 5.6 渐进式披露：延伸阅读（Read 协议）

**为什么用文本块协议**：`llm.js` 的 `streamText` 只有 `text-delta`，没有 tool-call；复用既有 ` ```wd-revise ` 的「约定 JSON 代码块 + 服务端校验」模式，零新依赖、可测、可回退。

**提示词新增规则**（system 里追加）：

```
当项目地图或本轮参考显示材料不足、而你需要读某份材料才能回答时，不要猜测，也不要用未读到的内容作答；
在回答末尾输出一个 wd-need 代码块申请读取（最多 3 项，只能从项目地图「可读取」清单里选 kind 与 id）：
```wd-need
{"read":[{"kind":"chapter","id":"c12"},{"kind":"refFulltext","id":"ATTKEY","locator":"PDF 第 12 页"}],"question":"为什么需要读"}
```
系统会把申请交给作者确认；在拿到读取结果之前，不要假装已经读过。
```

**服务端**：

- `extractReadRequests(text, { validIds })`（`src/shared/assistant-format.js`，与 `extractReviseSuggestions` 同文件、同风格）：解析、校验 kind ∈ 白名单、id 存在、去重、最多 3 项、每项必须能在索引或大纲里找到；返回 `{ displayText, requests }`；`displayText` 去掉该代码块（回答正文不显示 JSON）。
- `assistantChat(mode='workspace')` 的 `done` 事件新增 `requests`；客户端把它保存到助手消息 `msg.readRequests`（normalizeMessage 新字段，旧消息无此字段）。
- 新接口 `POST /projects/:pid/assistant/read`：body `{ requests: [{kind,id,locator?}], budgetMode: 'read' }` → 返回 `{ references: ContextRef[]（included，每项带 excerpt/chars/locator/citeIndex/origin:'read'）, receipt }`。每种 kind 的取法：
  - `chapter`：该章正文（从 start 起按 600 字切块，一次最多 4 块 → 2400 字）；
  - `plan`：该章规划（≤1200 字）；
  - `note` / `annotation`：该笔记正文（≤1200 字，超长截断并标 `truncated`）；
  - `ref`：题录 + 摘要（≤800 字）；
  - `refFulltext`：命中页 / 指定 locator 所在段（≤2 段 × 600 字），依赖全文层 P0 的派生全文存储；
  - `fileChunk`：该文件文字（≤1200 字）。
  总预算 `read` 模式 ≤8000 字；超出的标 `omitted/budget`，不静默截断。
- **幂等 / 防重复**：同一条消息的同一请求执行后，在消息上记 `readsDone: [...]`（或 `readReceiptId`），重复点不重复扣预算。

**客户端**：

- 回答下方若有 `readRequests` 且未执行，渲染「阅读申请」卡片：
  `想继续读：章节 · 1.2 问题提出（约 1,100 字）｜文献 · Smith 2019 · 第 12 页　[允许并继续] [不用了]`
- 点「允许并继续」：`POST /assistant/read` → 把返回的 references 作为下一轮 `chat` 的 `references`（只送新读到的，不重复送上一轮已读）→ 自动再生成一条回答，追加保存为同一 `turnId` 的 assistant 消息，`origin:'read'`，UI 显示「续读」小标签；两条回答的引用编号各自以自己那轮的 references 为准（`msg.refs` 分别保存）。
- 点「不用了」：清除该申请，不再提示。
- **自动延伸（B2 可选开关）**：设置 → 助手新增「允许助手自动延伸阅读（每次 ≤2 项、≤2400 字）」，默认关；开启后满足小预算的申请不弹卡片直接执行，每轮最多自动延伸 1 次；超过预算的仍弹卡片。防止自循环与费用失控。

### 5.7 作者覆盖层（手动）

- **「参考」细行**（位于输入框正上方，替代现在底部的 `<details class="wd-aw-refs">`）：`参考 · 钉住 2 · 已读 6（3,600 字）▾`。点开为内联面板（不是模态）：
  - 钉住区：每条 `类型 · 标题 · 字数 [移除]`，`＋ 添加`；
  - 本轮已读区：每条 `R1 文献 ·《…》第 12 页 · 600 字 [钉住] [查看] [移除]`；对某条点「移除并重答」（P2）→ 把该条记入 `excludeIds` 重跑本轮；
  - 省略区：`超预算 6 条（未发送）` 折叠显示，可看到被省略的标题（知道 AI 没看到什么）。
- 发送前确认（可选设置「发送前确认参考」，默认关）：在 retrieve 与 chat 两步之间（客户端本来就是两次请求）插入确认面板，作者可剔除条目再生成。默认不打扰。
- 不再有「作者手动勾选一大堆」的界面；手动只有在钉住 / 剔除时出现。

### 5.8 长会话与历史（B2-3 可选）

- 触发：会话消息 > 30 条或估算历史 > 6000 字时，在后台用模型把最早的一半压成 ≤400 字的「此前对话摘要」存 `session.summary`（含 `summarizedUntil` 消息 id）；之后 `history` = 摘要 + 最近 8 条。失败不影响发送（退回现状）。
- 输入框上方参考细行右侧显示本轮「将发送」的估算：`历史 12 条 · 参考 6 段（3,600 字）`（title 提示）。

### 5.9 回执字段扩展（`assistant-workspace.js`）

| 字段 | 位置 | 说明 |
| --- | --- | --- |
| `origin` | ContextRef | `pin` / `object` / `retrieval` / `read`（旧数据缺省：mode=fixed→object，retrieved→retrieval） |
| `citeIndex` | ContextRef | included 的 1 起始序号，与 prompt `[R#]` 一致 |
| `truncated` | ContextRef | 选区 / 长文被按预算截断时 true |
| `pins` | session | `ContextRef[]`（≤20，仅存 sourceType/sourceId/title/locator/excerpt） |
| `readRequests` / `readReceipts` | message | 模型申请的读取与已执行的读取回执 |
| `summary` | session | 可选，滚动摘要 |

### 5.10 验收（B2）

1. `buildAssistantProjectMap`：8 章 42 节样例输出 ≤2000 字；当前路径全展开、其余折叠；挂接笔记 > 20 条只列 20 + 计数；`kind:id` 清单只含存在 id。
2. 检索：多查询下「这节还缺什么论证」类无实词问题能命中本章规划 / 相邻章节（新增 5 条测试句）；范围外加权不改变无答案问句的 0 候选（沿用 21 有答案 / 5 无答案测试集，全部不回退）。
3. 钉住 2 条 + 提问 → 回执中 2 条 pin 为 `included`、`origin:'pin'`、`citeIndex` 1–2 且 prompt `[R1][R2]` 是它们；钉住 20 条 + 自动检索 → included 仍 ≤6、总 ≤8000，`budget.omittedCount` 正确。
4. 模型输出 ` ```wd-need ` → `done.requests` 含 2 项、`displayText` 无代码块；伪造的 id 被丢弃；点「允许并继续」→ `/assistant/read` 返回 references → 第二条 assistant 消息带自己的 refs，引用编号从 R1 重新起。
5. 钉住跨轮保留（会话保存后重新加载仍在）；移除后下一轮回执不再含它。
6. `pnpm test` 全量通过；`host-test` 增加 map / pins / read / wd-need 断言；`client-flow-test` 增加参考细行与阅读申请卡片断言。

---

## 6. 需求 5 · 对话窗口放大与精简

### 6.1 判断

消息区是 `flex: 1`，本身会吃掉剩余高度——问题是**常驻元素太多**：头部 + 对象条 + 说明 + 约定条 + 托盘 + notice + 任务行 + 输入 3 行 + 尾注，约 260–320px 的垂直开销（460px 高窗口里占一半多），叠加 320–480px 的窄宽与 12px 小字、消息内 `who` 行、气泡 padding。做法：**删掉「写着给自己看」的提示，把低频按钮收进菜单，把托盘变成一行**，宽度交给 §2。

### 6.2 逐项处置清单

| 元素 | 现状 | 处置 |
| --- | --- | --- |
| 头部 `.wd-aw-head` | 标题 + 会话下拉 + 新会话 + 关闭 | **保留并压紧**：padding 纵向减 2px；标题「✦ 助手」保留；会话下拉保留（数据源加「对话」页签后仍用） |
| 对象条 `.wd-aw-object-bar` | 「在写」+ 对象下拉 + 用当前 | **保留**（这是上下文的核心控件）；「用当前」从文字按钮变成下拉右侧的小图标按钮（title「用当前」），仅不一致时出现 |
| 说明 `.wd-aw-ctx-hint` | 「先检索项目里的笔记、文献与正文，只把采用的片段（最多 6 条）交给模型。」 | **删除**。这句只在新用户第一次打开时出现一次（空会话空状态底部一行小字），有消息后不再出现 |
| 约定条 `.wd-aw-memory` | 「项目约定 · N 条已确认 / 还没有项目约定」+ 管理/添加 | **折叠成对象条右侧的芯片** `约定 3`（title「作者已确认的项目约定」；点击仍开管理弹窗）；无约定时显示 `约定 +` 的图标按钮；不再单独占一行 |
| 「本次参考」托盘 `details.wd-aw-refs`（底部，max 178px） | 采用 n · 省略 m + 展开列表 | **移到消息区顶部一条细行**（`position: sticky; top: 0`，高 26px）：`已读 6 段 · 3,600 字 · 省略 6 ▾`；展开为内联面板（不是 `<details>` 占位撑开整页），内容同 §5.7；无回执时不显示 |
| `notice` | 每次回答成功都写一条「回答已保存到当前会话。本次带入 N 条项目约定。」 | **删除成功类 notice**；只保留：错误、需要作者动作的提示（如「阅读申请已发送」）、预算/上限提醒；与 `toast` 不重复提示同一件事 |
| 任务按钮 `.wd-aw-tasks`（2 主 + 更多任务） | 一整行常驻 | **收进输入框左下的「✦ 任务 ▾」小按钮**（`wd-aw-task-menu`）：点开菜单列出全部任务（按 `ASSISTANT_V2_STEP_TASKS` 排序，主任务在前）；空会话时提问示例下方可保留 2 个主任务作为文字链接 |
| 空会话 `.wd-aw-empty` | 标题 + 示例问题 | **保留**（有价值）；去掉大段说明文字，示例问题保留 |
| 每条消息 `.wd-aw-who` | 「你 · 章节 · xxx」/「助手 · 模型名」 | **删除**。用户消息的「对象标签」改为气泡 title；助手消息的模型名 / 时间移到答案 footer 的 hover 态与复制按钮 title 里 |
| 消息操作 `.wd-aw-msg-actions`（复制 / 存为笔记） | 每条回答下方常驻两个文字按钮 | **保留但弱化**：默认 `opacity: .55`，hover 消息时到 1；图标 + 短文字（复制 / 存笔记） |
| 用户消息气泡 | `--wd-accent-soft` 气泡，`max-width: 90%` | 保留（右对齐，轻底色），padding 从 10/8 减到 8/10 |
| 助手消息 `.is-assistant` | 左边框 2px + 背景 `--wd-bg` 卡片 | 去掉卡片背景，改为**通栏正文流**（左边框保留 2px 细线作为「助手」标识），宽度用满，行高 1.7 |
| 输入区 `.wd-aw-composer` | `textarea rows=3` + 「Enter 发送 · Shift+Enter 换行」+ 发送 | **`rows=2`**，自动增高到 160px；**删尾注**（快捷键写进 textarea `title` 与 placeholder 最短版「问助手…」）；发送按钮保留右侧主按钮；左下放「✦ 任务 ▾」；输入框整体 padding 收紧 |
| 内容区宽度 | `.wd-aw-msg.is-user { max-width: 90% }` | 保持；列表左右 padding 从 `s-3` 减到 `s-u10` |

### 6.3 结果

- 常驻垂直开销：从约 260–320px 降到约 **110–130px**（头部 + 对象条 + 参考细行 + 输入区）。
- 默认宽度 420px（可拖到 720，见 §2）；专家用户把窗口拉宽后，回答正文按 720px 排版（`max-width: 68ch` 居中可选）。
- 空状态、错误、需要动作的提示仍清楚可见；「安静」不变（不新增任何自动弹窗 / 常驻教育文案）。

### 6.4 验收

- `client-flow-test` 更新：`[data-aw-ctx-hint]`、成功类 `.wd-aw-notice` 不再渲染；`.wd-aw-task-menu` 可开合；`[data-aw-refs]` 变成顶部细行；`.wd-aw-who` 不存在；已有的 `[data-aw-input]` / `[data-aw-send]` / `[data-aw-object-select]` / `[data-aw-new]` / `[data-aw-close]` 等测试钩子全部保留。
- 截图走查：460px 高窗口里，一轮问答 + 回答（300 字）可见，无需滚动即可看到输入框。

---

## 7. 需求 6 · 素材新增「对话」类型

### 7.1 设计判断

- **唯一事实源 = `ai-workspace.json` 的 `sessions[]`**。不再另建 `conversations.json`，也不把会话复制进 `notes.json`：
  - 「默认全部保留」天然成立（会话本来就随项目保存）；
  - 不污染笔记池与检索索引（AI 回答不是证据，仍是既有规则）；
  - 「存为笔记」保留为**手动摘录**动作（`kind: 'ai-chat'` 的笔记，进收件箱、可挂章节、可编辑）——它是「从对话里拿一段出去用」，与「查看 / 编辑对话本身」是两件事。
- 命名区分：素材页签叫 **「对话」**；笔记类型筛选里现有的 `ai-chat` 标签从「AI 对话」改为 **「对话摘录」**（避免和对话页签混淆）。

### 7.2 信息架构：① 素材 页签行

- 现有：笔记 ｜ 批注 ｜ 资料（Zotero 资料池）——全文方案 P1 会把「资料」改名「文献」并新增本机文件页签「资料」。
- 本方案追加第 5 个页签：**对话**（`S.ui.libTab = 'chats'`；`switchLibTab`、`libDetailTabOf`、`saveUiPrefs` / 恢复白名单、`19a-render-shell` 的 `matTab` 式白名单同步放开 `chats`）。
- 布局复用素材现有三栏骨架（`19e-render-library.js` 的 `[nav | backdrop | listCol | … | splitter | rightPane]`），右栏标题「对话详情」，右栏槽位与助手停靠的互斥规则不变（`awDock` 为真时右栏渲染助手面板——此时对话页签的详情改用中间列下钻或关闭助手后看详情，见 7.5）。

#### 左导航（分类）

- 全部对话（默认）/ 已星标
- 按对象类型：章节 / 全文 / 素材 / 项目（按该会话第一条用户消息的 `turn.object.kind` 归类）
- 搜索框（标题 + 全部消息正文子串匹配，本地过滤）

#### 中间列（列表）

每行：`标题`（默认 `新对话`，可改）· `对象标签`（如 `章节 · 1.2 问题提出`）· `消息数` · `更新时间`（今天显示时间，更早显示日期）；星标会话置顶并有 ★；当前激活会话（`workspace.activeSessionId`）高亮。
- 行操作（`…` 菜单或 hover 图标）：重命名、星标 / 取消星标、继续对话、存为笔记、删除（确认弹窗）。
- 空状态：没有对话 →「在助手面板里提问后，对话会自动保存在这里」。

#### 右栏（对话详情）

- 头部：可编辑标题 + 对象标签 + 时间 + 消息数。
- 消息流：**复用助手消息渲染器**——把 `assistantV2RenderMessage(msg, opts)` 抽成可共享的形式（Markdown 渲染、`[R#]` 引用 chip、点击弹窗预览、成果卡关联），对话详情里 `editable: true` 开启逐条编辑；不渲染输入框与任务栏。
- 每条消息 hover 操作：`复制` · `编辑` · `删除`（用户与助手消息都可编辑 / 删除；见 7.4）。
- 底部操作行：`继续这段对话`（主按钮，切到该会话并打开助手面板，恢复它的 `object`）/ `存为笔记`（整段或选中轮次）。
- 成果卡：该会话关联的 `artifacts` 折叠显示标题 + 状态，点击展开（复用 `assistantV2ArtifactCard`）。

### 7.3 服务端接口（`src/assistant-workspace.js` + `src/api/assistant.js`）

| 接口 | 变化 | 说明 |
| --- | --- | --- |
| `GET /projects/:pid/assistant/workspace` | 不变 | 对话页签直接读 `workspace.sessions` |
| `PATCH /projects/:pid/assistant/sessions/:sid` | 扩展：`{ title?, active?, pinned? , updatedAt? 不改 }` | `pinned`（星标，布尔）新字段；`baseRevision` 照旧 |
| `PATCH /projects/:pid/assistant/sessions/:sid/messages/:mid` | **新增** | body `{ content, baseRevision }`；`normalizeMessage` 校验非空、≤12000 字；写 `editedAt`；只改该消息 `content`（`role` / `refs` / `turn` 不动） |
| `DELETE /projects/:pid/assistant/sessions/:sid/messages/:mid` | **新增** | 删除单条消息；若删的是带 `turn` 的用户消息，不级联删助手消息（保持简单，作者自己删）；若删后会话为空，会话保留（可继续用） |
| `POST /projects/:pid/assistant/sessions` | 不变（`title: '新对话'`） | 新建后可自动从第一条问题生成标题（见 7.6） |

- 数据模型补充（`normalizeSession` / `normalizeMessage`）：
  - session：`pinned: boolean`（默认 false）、`pins?: ContextRef[]`（B2 引入）；
  - message：`editedAt?: iso`。
  - 旧数据（无新字段）读入后默认值与原来一致，schema 仍为 1（向后兼容）。
- 权限 / 归档：写操作沿用 `mutateWorkspace` 的 `mustWritableProject` 与 `baseRevision` 冲突（409）。

### 7.4 「编辑」的语义（写清楚边界）

| 操作 | 允许 | 影响 | 不影响 |
| --- | --- | --- | --- |
| 改会话标题 | 任何会话 | 列表 / 下拉显示 | 消息内容 |
| 编辑某条消息正文 | 用户消息（修正提问 / 补字）与助手回答（校订记录） | 之后发送的历史、Markdown 渲染、存为笔记的内容 | 已生成的成果卡、已应用的写回与快照、已保存的 ai-chat 笔记 |
| 删除某条消息 | 任意单条 | 消息流与历史 | 其他消息；删掉带 `refs` 的消息会让那轮引用不可再查（确认弹窗提示） |
| 星标 | 任何会话 | 列表置顶、免于将来按时间淘汰 | — |
| 存为笔记 | 整段 / 单条 | 新建 `ai-chat` 笔记（既有） | 会话本体 |

- 编辑保存后，会话 `updatedAt` 刷新并 `revision+1`；消息显示「已编辑」小标记（hover 显示 `editedAt`）。
- 冲突：打开详情期间另一处改了这个会话 → `baseRevision` 不一致返回 409，提示「会话已被更新，已重新载入」。
- **不进入版本历史 / 快照**（workspace 自身有 revision，是另一种文档）。

### 7.5 与助手面板的关系

- 面板头部会话下拉保留；「对话」页签的「继续这段对话」= `assistantV2SetActiveSession(sid)` + `assistantV2State.object = 该会话最后一个 turn.object` + 打开助手（宽屏停靠 / 窄屏覆盖层）。
- 宽屏停靠时右栏被助手占用：素材 → 对话页签的中间列表仍可见，点某条会话 → 直接切到助手并打开该会话（而不是在右栏开详情）——因为宽屏停靠时右栏本来就是助手。要编辑消息则关闭助手后在右栏详情编辑。窄屏 / 助手未开时右栏正常显示对话详情。这条规则写进 `buildLibraryInner` 的分支，测试断言「`awDock` 为真时 `libTab:'chats'` 的右栏是助手」。

### 7.6 保留策略与上限

- `aiRetainChats !== false`（默认）：新建会话即持久化，全部会话都在「对话」页签；`aiRetainChats === false`：不读写 `ai-workspace`（现状），页签显示「对话历史保存已关闭（设置 → 助手）」。
- 上限调整（B3-2）：
  - `WORKSPACE_SESSIONS_LIMIT` 50 → **200**，`WORKSPACE_MESSAGES_LIMIT` 200 → **500**，`WORKSPACE_TOTAL_CHARS_LIMIT` 300 万 → **800 万**；
  - 淘汰规则：超出时按 `updatedAt` 从最旧淘汰，但**星标（`pinned`）会话不淘汰**（若星标会话已占满预算，则提示作者清理 / 存为笔记）；
  - 淘汰前不静默：客户端在会话数 > 150 或总量 > 600 万时在对话页签顶部给一条黄条提示「对话接近上限，可删除旧对话或存为笔记」。
- 自动标题：`POST /messages` 写入第一条用户消息时，若会话标题仍是 `新对话`，取问题前 24 字作标题（服务端做，不调模型；作者可改）。

### 7.7 验收（B3）

1. 在助手面板发 2 轮 → 素材 → 对话页签出现该会话（标题自动取自第一问、对象标签、2 条消息）；点开右栏详情消息渲染为 Markdown、`[R#]` 可点。
2. 重命名：PATCH 后列表与面板下拉同步；刷新后仍在。
3. 编辑一条助手消息 → 保存 → PATCH 200，`editedAt` 存在，重新加载仍为新内容；发送下一问时历史里用的是编辑后的内容。
4. 删除单条消息 → 列表消息数减 1；删除整个会话 → 确认后从列表消失、`activeSessionId` 落到最近会话。
5. 星标置顶；超上限模拟（≥200 会话）时不淘汰星标会话。
6. 点「继续这段对话」→ 助手打开且 `activeSessionId` 为该会话，`object` 恢复。
7. `aiRetainChats=false` 时页签显示关闭提示，不写 `ai-workspace.json`。
8. 既有 `client-flow-test` 中 `libTab` 三页签断言同步更新（新增 `chats`），旧「AI 对话」笔记类型筛选标签改为「对话摘录」。

---

## 8. 文件与接口改动清单

### 8.1 新增文件

| 文件 | 内容 |
| --- | --- |
| `src/shared/markdown-lite.js` | `renderChatMarkdown(src, opts)` 纯函数（块级 + 行内 + `[R#]` 占位 + streaming 模式）；`extractReadRequests` 可放 `src/shared/assistant-format.js`（同现有 `extractReviseSuggestions`） |
| `src/client/19zc-material-peek.js` | `openMaterialPeek(ref)`：笔记 / 批注 / 文献 / 全文 / 资料 的统一预览弹窗 |
| `scripts/markdown-chat-test.mjs` | Markdown 渲染器单测（块级 / 注入 / 流式 / 引用占位） |
| `scripts/assistant-context-test.mjs`（B2） | 项目地图 / 多查询 / pins 预算 / wd-need 解析 / read 接口断言（纯函数部分）+ host-test 里的接口断言 |

### 8.2 修改文件（按批次）

| 文件 | 批次 | 改动 |
| --- | --- | --- |
| `src/client/01d-styles-paper-rich.js` | B1 / B3 | `.wd-aw-*` 样式：拖拽手柄、引用 chip（`.wd-aw-cite`）、参考细行、任务菜单、去掉卡片背景 / `who`、空状态；`.wd-aw-resize`；对话页签相关样式沿用 `.wd-lib-*` |
| `src/client/19z-ai-workspace.js` | B1–B3 | 渲染（Markdown / chip）、`openMaterialPeek` 调用、精简后的 `assistantV2SheetNode`、拖宽、pins / read 卡片（B2）、`assistantV2RenderMessage` 提取供对话页签复用 |
| `src/client/19i-pane-resize.js` | B1 | `ASSISTANT_PANE_LIMITS` / `aiWidth` / `startAiPaneResize` / `applyWidthBudget` 的 `aiFit` |
| `src/client/19e-render-library.js` | B3 | `chats` 页签：导航 / 列表 / 详情 / 切换 / 计数；`NOTE_TYPE_DEFS` 的 `ai-chat` 标签改「对话摘录」 |
| `src/client/19a-render-shell.js` | B3 | `libTab` 持久化白名单加 `chats` |
| `src/client/09a-note-render.js` | B1 | `markdownLiteToHtml` 改为复用 `renderChatMarkdown`（保持笔记输出兼容） |
| `src/assistant-workspace.js` | B2 / B3 | ContextRef `origin/citeIndex/truncated`、session `pins/pinned/summary`、message `editedAt/readRequests`、上限调整、`updateAssistantMessage` / `deleteAssistantMessage`、自动标题 |
| `src/api/assistant.js` | B2 / B3 | `retrieveAssistantEvidence` 接 `pins/budgetMode`；`POST .../assistant/read`；`PATCH|DELETE .../messages/:mid`；`done` 事件带 `requests` |
| `src/assistant-retrieval.js`（或新 `src/assistant-context.js`） | B2 | `buildAssistantProjectMap`、多查询、来源配额、范围加权、`resolvePins`、`buildReadReceipt` |
| `src/prompts.js` / `buildWorkspaceAssistantPrompt` | B2 | system 注入项目地图 + wd-need 规则 + 钉住说明 |
| `scripts/client-flow-test.mjs` / `scripts/host-test.mjs` | B1–B3 | 断言更新与新增 |
| `README.md` / `docs/架构与实现现状.md` / `docs/README.md` | 落地时 | 按维护约定同步（不先行改，避免与全文层并行改动冲突） |

### 8.3 明确不碰（全文层 P0 正在改的区域）

`src/fulltext/*`、`src/retrieval-index.js`、`src/api/fulltext.js`、`src/client/12d-fulltext.js`、`src/client/19g-render-lib-detail.js` 的全文面板、`src/client/04-state.js` 中与全文相关部分、`scripts/fulltext-test.mjs`。只在弹窗分发里调用 `openFulltextReaderForAttachment`（全文层 P0 已提供）。

---

## 9. 分期与验收

| 批次 | 内容 | 依赖 | 验收（除 §10 对应小节外统一） |
| --- | --- | --- | --- |
| **B0 前置** | 等全文层 P0 提交后 rebase 到最新 `main`；确认 `openFulltextReaderForAttachment(key,{locator,page})` 存在 | 全文层 P0 | `npm test` 基线 exit 0 |
| **B1-1 拖宽** | `aiWidth` / 停靠拖宽上限 720 / 覆盖层手柄 / 预算 `aiFit` / 双击复原 / 键盘 | 无 | §2.3；`client-flow-test` 断言 |
| **B1-2 Markdown** | `markdown-lite.js` + 流式 + 笔记复用 | 无 | §3.5；`markdown-chat-test` + `rich-text-test` 回归 |
| **B1-3 引用弹窗** | `citeIndex`、chip、托盘编号、`openMaterialPeek`、宽屏不关助手 | 全文层 P0（阅读层弹窗） | §4.5 |
| **B1-4 精简** | 删提示 / 折叠 / 任务菜单 / 消息样式 / 默认宽 420 | 与 B1-1 同文件，建议同一提交 | §6.4 |
| **B2-1 上下文基础** | 项目地图、钉住（session.pins + 检索 `pins` + 参考面板 + 选择器）、多查询、来源配额、`citeIndex`、预算分级 | B1-3 的参考细行 | §5.10 的 1–3、5 |
| **B2-2 延伸阅读** | wd-need 解析、`POST /assistant/read`、阅读申请卡片、续读消息、可选自动延伸开关 | B2-1；全文层 P0（refFulltext 读取） | §5.10 的 4 |
| **B2-3 历史压缩（可选）** | `session.summary` 滚动摘要、发送估算 | B2-1 | 长会话摘要后仍能答对首轮事实（1 条测试） |
| **B3-1 对话页签** | `chats` 页签（列表 / 详情 / 继续对话 / 删除 / 重命名）、`assistantV2RenderMessage` 共享、消息编辑 / 删除接口 | B1-2（Markdown）、B1-3（chip） | §7.7 的 1–4、6–8 |
| **B3-2 对话增强** | 星标 / 搜索 / 自动标题 / 上限调整与提示 | B3-1 | §7.7 的 2、5 |

**每批完成定义**：`npm test` 全量 exit 0（含新脚本）；`docs/架构与实现现状.md` 与 `README.md` 同步；全文方案 P0 已落地时跑一次它的 `fulltext-test` 确认无回归；文档索引 `docs/README.md` 增加本方案一行（从「待实施设计稿」转正时移到专题表）。

---

## 10. 与全文层 P0/P1 的协作边界（随时更新）

- 全文层 P0 已提供：`src/fulltext/*`、`src/api/fulltext.js`（`fulltextStatus / fulltextExtract / fulltextDoc / fulltextDelete / derivedStatus / cleanDerived`）、`src/retrieval-index.js`（派生索引持久缓存）、`src/client/12d-fulltext.js`（阅读层弹窗 `openFulltextReaderForAttachment`、`refFulltextPanel`）、`19g` 文献详情里的全文面板。
- 本方案 B1-3 / B2-2 直接**调用**上述已存在的弹窗与索引统计，不复制代码、不改它们的文件。
- 全文层 P1 计划把 ① 素材改成「笔记｜批注｜文献｜资料」四页签并改文案；本方案 B3 再加「对话」为第 5 个页签——**同一段 `19e-render-library.js` 会被两边先后改**：约定由全文层 P1 先落，B3 在其提交上 rebase 后追加；若 B3 先做，则用 `libTab` 白名单同时容纳 `chats` 并标注待全文层改名。两者不要同一天并行改 `19e`。
- `src/client/19g-render-lib-detail.js` 目前只有全文层 P0 的 1 行改动（`refFulltextPanel`）；本方案不改 `19g`（对话页签不复用笔记详情页）。

---

## 11. 明确不做

- 不做原生 function calling / 多步 agent 工具循环（`llm.js` 无 tool-call 通道；留待 DSH llm 服务能力就绪后再评估）。
- 不做 embedding / 语义重排（沿用 BM25 + 多查询 + 配额；v2 §5.2 的口径不变）。
- 不把 AI 回答写回检索索引或 `notes.json`（AI 回答不是证据；「存为笔记」仍只产生笔记）。
- 不新开 `conversations.json` 或双写；对话唯一源是 `ai-workspace.json`。
- 不迁移旧 `ai-threads.json` 到 `ai-workspace.json`（旧线程只在回退路径里继续可用）。
- 不改旧版 AI 抽屉 UI（`19v-ai-chat.js`）的交互；不删旧能力。
- 不在消息里渲染外链图片、不引入第三方 Markdown 库、不做代码语法高亮。
- 不自动把全科文献全文批量读入上下文（仍受每次 ≤8000 字预算约束）。
- 不做「发送前强制确认参考」的默认流程（只作为默认关闭的可选项）。

---

## 12. 决策记录

| # | 决策点 | 结论 | 理由 |
| --- | --- | --- | --- |
| 1 | 自动渐进式披露 vs 手动选择 | **混合**：默认目录 + 检索 + 申请读取；手动只负责钉住 / 剔除 | 整书规模下手动不可行，完全自动不可控 |
| 2 | 延伸阅读的实现方式 | 文本块 ` ```wd-need ` + 服务端校验 + 作者批准（小预算可自动） | `llm.js` 无 tool-use；复用 `wd-revise` 的成熟模式 |
| 3 | 目录（项目地图）是否算证据 | 不算；不进 `[R#]`，不占 8000 字预算 | 地图是元数据，防止模型拿标题 / 统计编引用 |
| 4 | 钉住是会话级还是项目级 | 会话级（`session.pins`，≤20 条） | 一次对话一个目标；跨会话复用少且会让上下文膨胀 |
| 5 | 助手宽度是否共用 `rightWidth` | 否，独立 `panePrefs.aiWidth`（320–720，默认 420） | 助手是主工作区，规划 / 文献右栏是辅助；互不影响 |
| 6 | 引用点击是弹窗还是跳转 | 弹窗预览（`openMaterialPeek`）；「在素材中打开」再跳 | 不离开写作现场；且 `openNoteModal` 现有行为是整页切换，不适合对话内点击 |
| 7 | 对话素材的存储 | 直接用 `ai-workspace.sessions`；不新建文件、不复用 `notes.json` | 单一事实源；AI 回答不进笔记池与检索 |
| 8 | 「编辑对话」的语义 | 会话标题、消息正文、单条删除、星标；不影响成果 / 快照 / 已存笔记 | 对话是过程记录，不是版本化文稿 |
| 9 | 新旧入口 | 旧 `19v` 抽屉保持原样；只改 v2 工作区 | 回退路径必须继续可用 |
| 10 | 上限 | 会话 50→200、消息 200→500、总量 300 万→800 万；星标免淘汰 | 「默认全部保留」要有容量支撑，又不能静默丢 |

**已拍板（2026-12-22，陈老师确认，均按建议）**

1. 助手默认宽度 **420px**（可拖 320–720，双击复原）。
2. 「钉住」入口先做**助手面板内添加 + 从本轮参考钉住**两处；素材详情上的「钉到助手」按钮放后一期。
3. 延伸阅读的「自动延伸」开关**默认关**。
4. 「对话」页签放在全文层 P1「四页签」提交**之后**再加（避免同一天改 `19e-render-library.js`）。


---

## 13. 实施记录（2026-12-22）

分支 `feat/assistant-b1`（worktree `../dsh-writing-desk-ai`），8 个提交 rebase 到全文层 `7759de4` 后快进合入 `main`（`31f5267`）。现行行为以《架构与实现现状》§2 ① / §2 ③ / §8 与 README 为准，本节只记与设计稿的对应和偏差。

| 需求 | 落地 | 文件 | 备注 / 偏差 |
| --- | --- | --- | --- |
| 1 拖宽 | 停靠右栏 320–720（默认 420、双击复原），覆盖层 340–920（≤96vw，<640 全宽） | `19i-pane-resize.js`、`19z`、`19a` / `19e` / `19n` / `19r` 分隔条 | 设备级 localStorage `writing-desk:ai-width`；保留自动压窄 `aiFit`（只活一屏，不写偏好） |
| 2 Markdown | `escapeMdHtml / mdLiteInline / renderChatMarkdown`；流式 rAF 合帧、贴底才吸底 | `src/shared/markdown-lite.js`、`19zb-ai-markdown.js` | 仅渲染助手消息（用户消息保持纯文本换行）；旧消息保存的原文新提问后的回答才生效 |
| 3 引用可点 | `citeIndex` 编号与托盘一致；`[R#]` / `[M#]` 芯片；`openMaterialPeek` 五类预览 | `19z`、`19zc-material-peek.js` | 托盘编号与标题可点；弹窗可「在素材中打开」；宽屏定位不关助手 |
| 4 上下文 | 项目地图（≤2000 字）+ 钉住（≤20）+ 多查询 BM25（可选向量 RRF）+ 来源配额 ≤2 / 范围加权 ×1.2 / 选区截断；`wd-need` 延伸阅读（≤3 条）需作者「允许并继续」→ `/assistant/read`（各 kind 限额，总 ≤8000 字）续读 | `assistant-context.js`、`assistant-retrieval.js`、`assistant-workspace.js`、`api/assistant.js`、`shared/assistant-format.js`、`19z` | 结论：默认自动渐进式披露，但延伸阅读必须作者确认；「自动延伸」开关未单独实现（设计拍板默认关 = 当前始终人工确认）。需要「在新会话中直接读 / 真正按需多轮」的体验优化留待后续 |
| 5 窗口精简 | 去 who / 常驻 ctx-hint / 成功 notice；约定收成芯片；本次参考贴顶细行可展开；任务进「更多任务」菜单；输入框自动增高 | `19z`、`01d` | 保留会话下拉 / 新会话 / 关闭与在写对象 |
| 6 对话素材 | 素材第五页签「对话」三栏；星标、重命名、删除、搜索、按对象分类、新建；右侧详情逐条编辑 / 删除、复制、存为对话摘录笔记、继续对话；会话 auto 标题；上限 200 / 500 / 800 万（星标免淘汰） | `19ze-library-chats.js`、`19e`、`19g`、`19a`、`04-state`、`assistant-workspace.js`、`api/assistant.js`、`router.js` | 存储仍只用 `ai-workspace.json` 的 `sessions`；对话不进笔记池与检索；宽屏助手停靠占右栏时点会话切到助手，关闭助手后回素材右栏编辑 |

**合并与适配（rebase 到 `7759de4`）**：解掉 9 处冲突——`client.js / client.js.map`（每次重建）、`package.json`（合并双方测试脚本）、`assistant-retrieval.js`（保留全文层向量召回 + RRF + `match` 字段，同时保留多查询 / 钉住 / 来源配额 / 范围加权 / 选区截断，并在 `candidateFromChunk` 透传 `match`）、`api/assistant.js`（`buildRetrievalReceipt` 参数合并为 `query, queries, object, pins, budgetMode, vector`）、`04-state.js`（去重 `fileTypeFilter`）、`client-state-test.mjs`、`client-board-test.mjs`（四页签断言 → 五页签「笔记｜批注｜文献｜资料｜对话」）。

**验证**：`npm test` 全链通过（EXIT=0）；`client-flow-test` 821 项、`host-test` ALL OK；`markdown-chat-test` 26、`assistant-context-test` 28、`read-requests-test` 14、`assistant-workspace-test` 40、`assistant-retrieval-test` 16、`embedding-test` 34、`paper-card-test` 31、`client-board-test` 263、`client-state-test` 9 全过。
