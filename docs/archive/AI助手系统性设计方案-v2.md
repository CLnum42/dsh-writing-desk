# 写作台 AI 助手优化方案 v2

> 归档说明（2026-12-23）：本文已与《AI助手对话与上下文优化方案》（v3）合并并归档，正文冻结、仅作设计背景与实施追溯；合并摘要见 [AI助手工作区设计与实施记录（v2+v3合并稿）.md](./AI助手工作区设计与实施记录（v2+v3合并稿）.md)，现行口径见 [架构与实现现状.md](../架构与实现现状.md) §8 与 [../README.md](../README.md)。文中相对链接为移动前路径。

> 版本：v2.0 · 2026-12-21  
> 替代：[AI助手系统性设计方案.md](./archive/AI助手系统性设计方案.md)（v1，已归档，保留作讨论记录）  
> 审计依据：[AI助手系统性设计方案-审计意见.md](./archive/AI助手系统性设计方案-审计意见.md)（已归档）  
> 当前基线：`HEAD c072bbe`。本版把审计里的阻塞项落成明确取舍和批次；不再沿用 v1 的 `b55de85` 现状数字。  
> 状态：R1–R6 的切换收口已完成（R3–R5 默认开启，逐能力保留旧入口回退）；P3 首版（项目记忆、审稿回应、研究缺口 / 理论框架比较入口）已完成，见 §12。
> 后续调整（2026-12-22）：文献全文与素材「资料」池已整体下线并摘除，`refFulltext` / `fileChunk` 不再索引或读取，检索为纯关键词 BM25（索引版本 `r6-notes-refs`，缓存于 `derived/index/`）；文中相关类型示例为设计期记录，现行口径见 [架构与实现现状.md](./架构与实现现状.md) §8。

## 0. 一页结论

保留 v1 的产品方向：**一个贯穿项目、能找依据、能交付成果、把决定权留给作者的助手**。不再把“统一入口”理解成“先删旧入口”；不再用“语义检索”“持续成果”这类没有契约的词直接排期。

本版新增七个工程规则：

1. **先并行、后收口**：新工作区在开关后上线，旧入口保留到对应能力逐项对账通过。P0 不承担删除全部旧弹窗的承诺。
2. **项目级会话有独立文件**：新建 `ai-workspace.json`，承载会话、每轮的对象快照、实际采用的参考片段与成果索引；旧 `ai-threads.json` 不改写成不可读的新形状，按旧历史只读承接。
3. **每次任务有明确对象和范围**：对象属于这一轮，不随页面切换重算；旧消息不回填当前对象。参考托盘列出的是“实际送入的片段”，不是能力清单。
4. **检索先做可验证的本地 v1**：先分块索引 + 关键词召回 + 透明限额；模型重排是可选增强，不把关键词冒充语义检索。没有检索到就报没有，不用最近条目填满。
5. **成果是持久实体，写回是事务**：每项有 id、锚点、基础指纹、状态；应用前服务端校验，失败不半写；多选修改按事务处理，支持持久撤销。
6. **隐私只有一个出口口径**：关闭“AI 对话历史随项目保存”后，会话、成果、任务记录都不再新增可还原的提示词 / 回答内容；可留无内容的调用元数据用于诊断。
7. **数字必须真实可复核**：笔记、批注、文献、文件分类型计数；界面数字与真正送进模型的片段一致。

已完成 **R1（可信计数 + 隐私护栏）**、**R2（项目级工作区数据）**、**R3（单一助手壳）**、**R4（证据检索 v1）**、**R5（持续成果与写回事务）**、**R6 的切换收口**，以及 **P3 首版**。R1–R6 的实施记录见 §6–§11，P3 见 §12；外部网页检索不在本轮。

---

## 1. 产品方案（v1 定稿部分）

### 1.1 定位与边界

助手是了解当前项目、能找依据、能交付工作成果的学术写作搭档。它只提交成果与变更提案，**最终判断在作者**；不自动改写、不自动挂接、不自动保存为素材、不后台跑模型、不自动记住作者未确认的偏好。

目标仍是四个阶段——素材、章节、大纲、全文——加上贯穿其中的讨论、核对与项目记忆。**没有依据就说没有；没有覆盖就显示未覆盖。**

### 1.2 一个入口、一个工作区、四种对象

- 顶栏「助手」（保留 `⌥⌘A`）是唯一常驻主入口。正文选区保留「修改」点对点动作；空章节 / 空规划只有一次温和邀请。笔记上的摘要、要点、建议挂接与归类不再各占一排星标，而是从对象菜单进入同一工作区。
- 助手右栏只有一份。打开助手时占用全项目右轨；素材笔记详情、章节规划、注释、来源查看是同一右轨上的**临时层**，有返回栈，返回后会话位置不变。不采用“原右栏 + 助手右栏”并排的四栏布局。
- 默认断点：`≥ 1440px` 显示常驻右轨（初始 400px，可调到 480px）；`1024–1439px` 默认收起，点按后以 420px 侧滑层打开且不挤压正文；`< 1024px` 同宽侧滑并覆盖整个写作区。实际 1280×820 宿主窗口按中档验收。任何模式都保持原滚动位置。

四个固定对象（v1 的五层归并为四个）：**会话、本次对象、本次参考、成果**；项目约定（写作要求、术语、语气、Style Profile）属于项目设置，在助手内可查看状态，但不与单条问题争位置。

| 对象 | 约束 |
| --- | --- |
| 会话 | 项目级的连续工作记录，可新建 / 切换 / 重命名 / 删除；切换视图不换会话。 |
| 本次对象 | 一轮工作针对哪里：一节、子树、多节、选区、一条笔记、材料组、全文或整个项目。新建会话取当前位置；重开旧会话保留原对象；下一次任务前可明确切换。 |
| 本次参考 | 实际送入模型的依据：固定加入 + 检索采用；带类型、定位、片段、字数、覆盖状态和省略原因。 |
| 成果 | 可重开还原的工作结果：回答分析、证据表、结构提案、工作稿、审阅报告、修改提案。会话消息只保存对成果的引用；成果本体不埋在一段长文本里。 |

### 1.3 问、做、改

用户不选模式，但有疑义先问、先出任务单：

- **问**：没有明确交付物或对象是范围查询；可自动检索本地材料，结论附可点击依据。
- **做**：有清楚交付物时，先展示一确认单——对象、范围、预计调用模型次数、能看到的参考、产出形式。确认后才发起贵调用；不隐式猜“你要我全章重写”。
- **改**：有选区、某段或某结构节点时，产出一组**修改提案**（diff）而不是直接改。选区和锚点属于这一轮；原文变化就标“无法定位 / 已过期”。

用户说“改一下”却没有目标、或任务需要外部检索 / 写入时，先澄清。**“用户提出修改”不等于允许直接写回。**

### 1.4 保留的安静规则

- 只有点击、快捷键或明确的选区动作才调用模型；切视图、空态建议、打开历史都不调用。
- 不自动插入文字、不自动创建笔记 / 关联、不推送窗口、不把输入拽回底部。
- 用户发起的任务可在收起面板后继续；完成只在按钮上显示一个进度点。取消 / 失败如实显示，不伪造思考过程。
- 会话清空、删除、应用到正文均为显式操作；主按钮至多一个实心按钮。长结果先成果卡，再展开到并排工作稿。

---

## 2. 工程契约

### 2.1 新的持久层

新增项目文件 `projects/<pid>/ai-workspace.json`，`schema: 1`。旧 `ai-threads.json` 原样保留，打开时作为“旧对话历史”只读展示；不把 80 条按 scope 的线程拼成新会话。`ai-tasks.json` 仍是调用记录，`audit-cache.json` 仍是可再生缓存，三者不得互相充当会话 / 成果。

```text
Workspace
  schema: 1
  revision: number                   # 每次写入 +1；请求可带 baseRevision，冲突 409
  updatedAt: string
  activeSessionId: string
  sessions: Session[]                 # 最多 50 条；新会话显式创建
  artifacts: Artifact[]               # 最多 200 条；大 payload 可按类型另存

Session
  id, title, createdAt, updatedAt
  messages: Message[]                 # 每条会话最多 200 条

Message
  id, role(user|assistant), at, content
  status: done|error|aborted          # 流式中的状态不入盘
  turn?: TurnSnapshot                 # 本轮 user 消息上
  turnId?: string                     # assistant 消息凭它归属同一轮
  refs?: ContextRef[]                 # 只存实际送入过的；省略项单独列 omitted
  artifactIds?: string[]
  model?: {provider, model}
  error?: string

TurnSnapshot                            # 放在每轮 user 消息上；assistant 继承同 turnId
  id, object: ObjectRef

ObjectRef
  kind: chapter|subtree|chapters|selection|note|note-group|full|project
  targetId / targetIds?, title?
  pathAtTime?: string
  baseFingerprint: string             # 当时的正文 / 规划 / 大纲摘要版本
  selection?: {start, end, excerpt, occurrence?}   # 选区有防漂移锚点

ContextRef
  id, sourceType: chapter|plan|outline|note|annotation|ref|fileChunk
  sourceId, chunkId?, title?, locator?
  excerpt, excerptHash, chars
  mode: fixed|retrieved|omitted
  included: boolean
  omitReason?: off|budget|duplicate|notRelevant|other

Artifact
  id, sessionId, type, title, schemaVersion, version
  status: ready|partially_applied|applied|rejected|stale
  createdAt, updatedAt, base: {fingerprints...}
  payload                         # 类型专属；由服务端归一化，不直接执行
  refs?: ContextRef[]
  items?: ArtifactItem[]

ArtifactItem
  id, status: pending|accepted|rejected|applied|stale
  target: {documentType, documentId, nodeId?, anchor, baseHash}
  before, after, reason?, evidenceIds?, dependsOn?
```

硬规则：

- 服务端归一化、截断和校验全部字段；未知字段丢弃，不存入任意 JSON。内容与计数上限写进实现测试（默认沿用旧历史的内容预算，防止一个文件无限增长）。
- 新会话、追加消息、修改状态、删除都在 `store.withProject` 排队后写入；写入前已知不可读旧数据不静默覆盖（沿用 `readJson` 的损坏备份）。
- R2 的接口：`GET /projects/:pid/assistant/workspace`（`?summary=1` 只返回会话摘要）、`GET /projects/:pid/assistant/legacy-threads`（旧 `ai-threads` 只读）、`POST /projects/:pid/assistant/sessions`、`PATCH|DELETE /projects/:pid/assistant/sessions/:sid`、`POST /projects/:pid/assistant/sessions/:sid/messages`、`POST /projects/:pid/assistant/artifacts`、`PATCH|DELETE /projects/:pid/assistant/artifacts/:aid`。全部小粒度写入走 `withProject`，可选 `baseRevision`，不接受客户端覆盖整份文件。
- 备份、Git、恢复会自然带上 `ai-workspace.json`，但“关闭保存对话历史”时它不得继续写内容；恢复 / 换机仍能恢复用户选择保留的会话。

### 2.2 上下文：对象、参考、实际发送

每次发送由服务端基于本轮请求重算一个 `TurnContext`，再生成提示词：

1. **对象**：来自已验证的 `ObjectRef`；对象必须属于当前项目且仍存在，否则 400 并给定位错误。
2. **固定参考**：作者勾选 / @ 加入的片段。
3. **检索采用**：匹配查询的候选，经预算后最多采用 N 项，分别标 `retrieved`；未采用的候选保留为 `omitted / notRelevant|budget`。
4. **未发送**：作者关闭的项、无命中、范围外不显示 "included"。

`ContextRef.excerpt` 是确实送进提示词的原文片段，有字符范围、页码 / 块 / 段落定位与哈希。界面 “本次参考” 只展示 `ContextRef` 和预算结果，不自己另算一套数字。服务端回传 `contextReceipt`（每项 id / 实际字符数 / 是否截断）；客户端在回答下方可展开“这次送了什么”，与实际 prompt 完全一致。

**旧消息只作为对话文本，不把旧对象或旧参考自动当成本轮上下文。** `history` 是本会话最近 8 个用户-助手往返的文本裁剪；`turn` 决定本轮注入哪一篇正文 / 规划 / 选区。上一轮成果如需作为参考，必须作为成果引用重新进入 `ContextRef`，并在托盘列出。

### 2.3 检索 v1

先把“能找到、能核对”做对，再追求语义。

- 分段对象：作者笔记、Zotero 批注、文献题录 + 摘要、文件文字（`filesText`）。每段保存 `sourceId / chunkId / text / locator / hash`；不把图片当成已读文字。
- 本地索引存项目内可再生的 `ai-index.json`（或 R4 选定的等价文件）；由内容哈希 + 模型 / 分词版本决定失效，不进入版本快照。
- 第一版排序：本地关键词 / BM25（可借现有 `rankNotesForQuery` 的分词，而不是直接复用其字符串命中算法），按来源类型分别召回和分组；**无命中返回空，不能回退最近 4 条**。如做“总体概览”，是用户明确选择的抽样，不与检索混在一起。
- “语义”单独作为可选步骤：有 embeddings 或允许进行有界模型重排时才启用，显示实际使用了哪种；无服务就标“关键词检索”。当前 DSH `llm` 只有流式接口，不能假定有 embeddings。
- 默认预算（R4 用评测校准）：单次最多 12 条候选、最终采用 6 条；每条原文摘录最多 600 字；总注入不超过 8,000 字或模型上下文允许值的 30%，两者取小。超出按“按段落顺序裁、标 omitted / budget”，永不把截断叫全文。
- 评测集：不少于 20 个有答案 + 5 个无答案的查询，覆盖笔记 / 批注 / 文献 / 文件；验收看目标来源命中、定位可恢复、无答案不胡找、调用次数和耗时。达到门槛才接“语义”增强。

### 2.4 写回协议

先支持正文选段 / 本章规划两类；结构节点 diff 要等节点身份与链接归属的验证器写好后才能启用。所有类型共用外壳，不共用一把“改文本”的万能锁。

```text
PREVIEW   服务端生成提案：目标、baseHash、逐项 diff、依据、风险；保存为 ready 成果。
APPLY     作者逐项 / 全部确认；服务端在 withProject 内重新校验 baseHash 与锚点。
         — 文档变化：409 / stale，不应用。
         — 锚点不唯一：要求重新定位，不能改“第一处”。
         — 前置项被拒绝：依赖项不能单独应用。
         — 通过：写前建立版本快照 → 应用整批（或明确的部分批）→ 记 applied → 返回可恢复版本 id。
UNDO      恢复版本，并把受影响成果还原到可再审阅状态；重开后仍能从成果卡找到。
```

- 文本锚点至少是 `documentId + blockId 或精确 offset + baseHash + quote + 邻近上下文`；优先用编辑器节点 / 字符偏移，不以全局 `indexOf` 唯一依据。
- 一次确认包含多项时，服务端先全部预检，再按偏移逆序 / 分区应用；重叠冲突拒绝整批并指出冲突项。每项状态单独记账，不做半写。
- 应用前版本快照复用现有版本系统。持久撤销不是 9 秒 toast：版本历史和成果卡都能回到“应用前”。
- 幂等键 `requestId` 防重复点击 / 重放；成果状态、定位信息与正文版本一起校验过期。
- 结构提案要含新节点服务端分配的稳定 id、移动不改 id、拆分 / 合并后 `noteIds` 与 `note_ref` 的保留/转移清单；删除节点必须有单独确认，不能只凭模型一句“建议合并”。

### 2.5 隐私、留存与费用

这是一条横跨旧功能与新功能的规则，不只是设置页的文案：

| 数据 | 用途 | 关闭会话历史后 |
| --- | --- | --- |
| `ai-workspace.json` 会话 / 成果内容 | 用户主动保留的长期工作 | 不新增可还原的正文 / 提示词 / 回答内容；未来产物也不写 |
| `ai-threads.json` | 旧对话历史，只读迁移 | 同旧行为：不保存 / 不读取，切项目清内存线程 |
| `ai-tasks.json` | 调试 / 审计调用 | 只保留时间、模型、耗时、状态、字数与 route；清空 system / prompt / response / error 文本 |
| `audit-cache.json` | 可重生审阅缓存 | 继续是缓存；带正文片段，清空会话历史不自动抹掉（需单独清缓存），设置里写清 |

设置只保留 **“AI 对话历史随项目保存”** 一个总开关，默认开启。开关写回服务端 `/data/settings`，保证“当前会话内存里能看”和“磁盘上还能不能还原”不是两套互相矛盾的答案。新增模型调用前必须在界面上说明这次会发送哪些上下文；外部检索为单独动作，结果只成为候选。

---

## 3. 批次计划

每批都必须带：可回退开关、测试、实际 UI 走查、文档同步。没有通过的验收项不得开始依赖它的下一批。

### R1 · 基线与护栏（已完成）

**范围**

- 修正 AI 抽屉、全文 / 大纲检查里的笔记口径：作者笔记、批注、文献、文件分开计数；菜单文案与真实范围一致。
- 将 `aiRetainChats` 同步到服务端设置；关闭后 `ai-tasks` 只写无内容元数据，标记 `contentRedacted:true`；任务记录界面说明“内容未保存”。
- 设置页明确总开关覆盖哪些文件；文档更新到当前 `HEAD`。

**验收**

- 25 条作者笔记 + 186 条批注时，素材抽屉不再写“笔记库 211 条”；大纲检查范围与素材页统计一致。
- 关闭开关并保存后新发一个调用，`ai-tasks.json` 的新记录没有 prompt / system / response 文本、仍有 route 与耗时；打开开关后恢复正常；自动/脚本测试覆盖。
- 不改变模型调用顺序、当前会话逻辑或旧接口；既有回归全部通过。

### R2 · 项目级工作区核心（已完成）

**范围**

- `src/assistant-workspace.js` 归一化 + 生命周期；`store` 读写 + 小粒度接口；新文件不进 `ai-threads.json`。
- 会话、消息、TurnSnapshot、ContextRef、Artifact 的最小 schema；迁移旧线程为只读历史；不接 UI 替换。
- 服务端能保存与重开：跨进程往返后 session id、对象快照、参考回执与成果状态一致。

**验收**

- 新建 / 重命名 / 删除 / 过期 / 部分应用的状态机单元测试；损坏文件走备份而不静默清空。
- 用 fixture 保存三个不同视图的对象，消息之间不串对象；未知 kind/id 被拒绝；旧 `ai-threads` 仍能读取。
- 预算：超限数量能预期淘汰并记录原因；无模型调用。

### R3 · 单一助手壳（已完成）

**范围**

- 在开关 `assistantWorkspaceV2` 后，展示项目级右轨 / 侧滑层、会话标题、对象条、参考托盘、成果卡空壳。
- 旧入口保留；把「检查本节」「检查大纲」「AI 规划」「AI 统稿」变成工作区任务发射器，结果先存成果卡，底层复用现有接口。
- 切视图 / 折叠 / 重开验证同一会话；当前右栏详情走返回栈。

**验收**

- 四视图切 10 次 / 关开面板 / 重开项目：会话 id 不变，消息历史与滚动位置可还原；不新增模型调用。
- 每条消息的对象和参考是当时的快照；旧问题不改对象。
- 旧入口仍可完成原任务；关开关回到原布局；无数据迁移遗留。

### R4 · 证据检索 v1（已完成）

**范围**

- 分块索引、来源分组、无命中直说、预算回执、定位打开原文。先接本地关键词；语义重排先做离线实验。
- 增加证据表成果（按观点 / 材料 / 页码 / 关系），保存需确认。

**验收**

- 固定查询集通过门槛；无答案查询的最近条目回退为 0；每个 included 片段能定位到原段；被省略项写明原因。
- 全稿 / 大笔记库不把“已包含”写成“全文已读”；同样的查询在相同索引版本下结果可复现。

### R5 · 持续成果与写回事务（已完成）

**范围**

- 审阅报告持久化、过期失效、逐项处理与重查；文本 / 规划两类写入先落事务协议。
- 修改提案的耐久锚点、冲突 409、幂等、部分接受、持久撤销；开始回收旧检查 / 规划弹窗入口。

**验收**

- 重复原句可唯一定位；应用前改一字 → stale；一项失败不写半；重开后撤销仍可用；成功 / 拒绝 / 过期状态与版本一致。
- 没有旧入口尚未被替代就删除的情况（逐能力对账表可查）。

### R6 · 切换收口与后续（切换收口与 P3 后续首版已完成）

- R3–R5 的开关默认开启；逐能力确认后才移除旧按钮 / 右栏 AI 标签 / 重复弹窗；仍保留一条回退说明。
- P3：项目记忆（确认、可删、带来源）、审稿意见 → 任务 → 回应稿、研究缺口 / 理论框架比较。外部网页检索单独立项，不计入 R4 的完成条件。

---

## 4. 每批的完成定义

- 新契约（schema / 路由 / 开关 / 错误码）先写进测试；测试与文档使用同一数字口径。
- 所有模型调用可取消、失败可见；取消不写假回答；无自动后台调用。
- 所有写回均可预览、拒绝、留快照与撤销；无静默写入、无半写。
- 未覆盖、被截断、未采用、范围外必须是四种不同状态；不能只显示一个 "已带入"。
- 视觉：沿用纸与墨与现有令牌；改变不抢输入焦点，不强行滚动；键盘可完成发送 / 停止 / 关闭 / 返回。
- 每批通过：对应脚本测试、更新后 `npm test`、现有窗口 Computer Use 走查、文档同步。未实机验证的项写明“未验证”，不写成通过。

---

## 5. 本版明确不做

- 不做“研究 / 大纲 / 写作 / 审稿”四个机器人或第二套并行 UI。
- 不在 R1–R3 接外部模型 embeddings、网页检索或代理式后台任务。
- 不把模型事实判断伪装成确定性检查；不自动挂接、不自动保存素材、不自动改写。
- 不在没有逐项验收前删除旧入口；不给结构调整配“一次接受全部并覆盖”的大按钮。
- 不用“带上了多少条”替代“具体带了哪些片段”；不把截断片段命名为全文。

---

## 6. R1 实施记录（2026-12-21）

- 计数：`projectStats.noteCount` 只计作者笔记并单独返回 `annotationCount`；项目首页、删除确认、AI 素材抽屉与大纲检查按类型显示。实机首页由「211 笔记」改为「25 笔记 / 186 批注」，AI 抽屉显示「25 条笔记 · 186 条批注，按问题检索」。
- 隐私：`aiRetainChats` 同步到服务端 `data settings`；服务端路由在每次 AI 调用前读取该开关并传递给任务上下文。关闭后新记录 `contentRedacted:true`，清空 `prompt / system / response / error / scope`，保留 route / 模型 / 耗时 / 状态 / 字数；界面显示「提示词 / 回复内容未保存」，旧记录不自动删除。启动时也会把本机偏好同步到服务端，覆盖升级前已关闭的用户。
- 测试：`ai-tasks-test` 24 项（新增 4 项脱敏断言）、`host-test` 增项目分类型统计与关闭后的真实路由任务记录断言、`client-flow-test` 504 项（新增 AI 作用域分类型计数）；完整 `npm test` 通过。R2 尚未开始。

---

## 7. R2 实施记录（2026-12-21）

- 新增 [`src/assistant-workspace.js`](../src/assistant-workspace.js)：会话 / 消息 / TurnSnapshot / ContextRef / Artifact / ArtifactItem 的白名单归一化与生命周期；`revision` 乐观并发、未知 key 丢弃、原型键拒绝、payload 大小、会话 50 / 消息 200 / 成果 200 / 总字符 300 万上限。
- `store` 新增 `ai-workspace.json` 的读写；`src/api/assistant.js` 与 `router.js` 提供 v2 约定的小粒度会话 / 消息 / 成果接口，全部写入经 `store.withProject` 并支持 `baseRevision` 409。旧 `ai-threads.json` 以及 `GET /projects/:pid` 的 `assistantThreads` 保持原样；新 `legacy-threads` 接口只读返回旧线程。
- 对象必须属于当前项目的真实章节 / 笔记：`chapter|subtree|selection|chapters|note|note-group` 校验；未知 kind / target 返回 400 编码，且不改 revision。成果通过 `items` 的逐项状态派生 `ready / partially_applied / applied / rejected / stale`。
- 测试：新增 `scripts/assistant-workspace-test.mjs` 25 项（已接入 `npm test`）；`host-test` 追加工作区接口端到端断言：创建 / 重命名 / 删除 / 切换、三种对象快照不串、参考 omitted / budget、成果部分应用、`baseRevision` 409、坏对象不入库、旧线程只读、损坏文件保留 `.corrupt-*` 备份。未接 UI 替换（按计划留给 R3）。

---

## 8. R3 实施记录（2026-12-21）

- **开关与回退**：应用设置 → AI 辅助新增「启用项目级助手工作区（R3 预览）」(`assistantWorkspaceV2`，R3 时默认关、R6 起默认开)。开启后顶栏「AI」→「助手」，顶栏按钮 / `⌥⌘A` / 命令面板的 AI 入口打开新工作区；`⌥⌘A` 仍可切换。关闭后立即隐藏新侧层、清除内存状态；旧 AI 抽屉、右栏 AI 页签与编辑器 AI 辅助等原入口仍可用。**隐私前置门**：`aiRetainChats=false` 时新工作区开关不生效，不读取 / 写入 `ai-workspace.json`，仍走旧入口；设置标签注明该依赖。
- **项目级壳**：新增 `src/client/19z-ai-workspace.js` 与配套样式。全局右侧侧层（460px；当前 1280 窗口落在中档断点）在素材 / 大纲 / 章节 / 全文四视图保持同一会话；包含会话下拉 / 新会话、本次对象条、消息、参考托盘与成果卡。直接改视图不改对象；对象只能由对象条显式切换，旧消息保存旧对象快照。
- **加载与持久化**：`selectProject` 仅在开关生效时并行请求 `GET /assistant/workspace`，`backHome` / 切项目清空状态。打开 / 切视图 / 折叠面板不调用模型；重新打开项目后恢复原 active session、消息、对象、滚动位置与成果。
- **发送**：R3 仍复用旧 `POST /assistant/chat` 的 SSE；按对象映射到 chapter / library / outline / body。用户消息经新接口带 `turn.object` 落盘；完成后另存一条 assistant 消息（带同 `turnId`、模型，以及 note 模式实际返回的 sources 映射 refs）。R4 会替换为真正的统一检索 / 回执。
- **任务发射器**：工作区的「检查本节」「检查大纲」「AI 统稿」「AI 规划」复用旧只读 API 与模型选择，将响应保存为 `review_report` / `structure_proposal` 成果卡（payload 内标注 `section_audit` / `outline_audit` / `manuscript_audit` / `chapter_plan`）。R3 只读展示摘要、数量与状态；**AI 规划不写入规划**，逐项应用、重查、完整报告页留给 R5。旧 AI 规划弹窗仍从编辑器入口可达。
- **参考托盘**：有实际 refs（如「问我的笔记」返回的 sources）时逐项显示 kind / 标题 / 位置 / 字数 / included；否则明示「暂无逐条回执，沿用旧接口组装」，不把预测写成已发送。R4 才把真正上下文回执接进托盘。
- **验证**：`client-flow-test` 520 项通过（R3 新增 16 项：切四视图 10 次同会话、无额外模型调用、滚动/折叠/重开恢复、对象切换旧消息不改写、旧接口发送落新工作区、四项任务成果、新会话/切换、关开关回滚、隐私前置门）。完整 `npm test` 通过（exit 0；`host-test` ALL OK，`assistant-workspace-test` 25 项、`ai-tasks-test` 24 项、`omml-test` 14 项）。实机：在设置勾选并保存后顶栏显示「助手」；新建项目会话并实际跑通大纲检查（10 项）、切到章节视图后同一成果仍在、选章后跑通本节检查（7 项）、输入问题收到回答并保存（2 条消息）；刷新插件后同一会话与 2 个成果可恢复。
- **已知边界（留 R4–R6）**：新壳是全局侧层而非替换视图现有右轨；宽屏常驻 / 窄屏挤出等单右轨收口在 R6。旧右栏 AI 页签与 AI 辅助仍保留（开关打开时不隐藏），用于逐能力对账；R3 的 AI 回答仍可能包含未解析的 `wd-revise` 文本块，没有在壳内一键采纳，写回在 R5 接管。

---

## 9. R4 实施记录（2026-12-21）

- **检索模块**：新增 [`src/assistant-retrieval.js`](../src/assistant-retrieval.js)。`buildRetrievalIndex` 从作者笔记、Zotero 批注、文献题录 + 摘要、文件抽取文字建立 600 字以内片段，也索引章节正文 / 规划 / 大纲以便按正文或规划提问；图片或没有抽取文字的附件不进入索引。记录 `sourceType / sourceId / chunkId / text / locator(字符区间) / hash / start / end`。
- **索引可复现**：按「当前内容重建 + 内存索引」作为 v2 允许的等价产物（不新增 `ai-index.json`、不修改项目内容文件）。`indexVersion = r4idx_<hash>` 由全部 chunk id / 文本 hash / 边界决定；同数据重复构建相同、任一内容变化变化。查询排序为本地中文二元切片 + 英文词的 BM25，标题命中与原句短语少量加分；没有 embeddings / 语义重排，UI 明示「关键词检索 v1」。
- **预算与回执**：默认候选 12、采用 6、每条 ≤600 字、总 ≤8000 字（另保留原 20 万 payload 与 300 万字工作区上限）。本次对象为章节 / 笔记时把前两段作为 `fixed`；选区把选区原文作为 `fixed`。其余按分数补入；超出预算的候选留在回执 `omitted` 并标 `mode:omitted, included:false, omitReason:"budget"`。**零命中即空**，不退回最近 4 / 6 条。回执返回 `version / indexVersion / query / candidates / included / omitted / groups / budget / notFound`。
- **接口与发送链路**：新增 `POST /projects/:pid/assistant/retrieve`（`{query, object}`，对象仍走白名单 / 存在性校验）。`POST /assistant/chat` 新增 `mode:"workspace"`；`assistantV2Send` 现在先 retrieve，再把回执的 **included 子集**放入 `references` 送入 `mode:workspace`，并把全部 candidates（含 omitted）写进 user message 的 `refs` 供托盘核对。`buildWorkspaceAssistantPrompt` 明确「本次实际参考 = 实际送入的全部项目摘录」、要求关键判断带 `[R1]` 编号、禁止把片段说成全文 / 编造来源；旧 chapter / library / outline / body 等模式只有旧入口继续使用，R4 新工作区不再回灌它们隐式组装的正文 / 笔记上下文。
- **无命中**：receipt `notFound` 且没有 included 时，客户端保存 user 消息后直接保存一条明确的「没有检索到相关依据」assistant 消息，不调用 `/assistant/chat`、不调用模型。有 included 才要求模型与发起 workspace 回答。
- **参考托盘 / 定位**：R4 起托盘显示真实回执「采用 n · 省略 m」，按来源类型、标题、locator、字数、excerptHash 展示候选；`定位` 可回笔记 / 批注 / 文献 / 文件 / 章节原文（章节用 locator 的字符范围在可用的当前位置恢复选区；全文视图走 `bodyJumpTo`）。无新 refs 时不再写「沿用旧接口」，改为说明下一次提问才会产生回执。
- **证据表成果**：本次回执底部新增「存为证据表」按钮 → `confirmDialog` 确认（写明确采用 / 省略数和不会改正文）→ `POST /assistant/artifacts` 新增 `type:"evidence_table", payload.kind:"evidence_table"`。payload 带 query / indexVersion / columns / rows（claim=问题、material=摘录、source、locator、relation=`待作者判断`）/ candidateCount / omittedCount / budget；省略候选只记数量，不写成证据。成果卡可展开逐行阅读；「关系」不自动推断，也不写回任何材料。
- **隐私 / 只读**：retrieve 不改 `ai-workspace.json`；发送仍受 `assistantWorkspaceV2 && aiRetainChats` 前置门约束（关闭对话历史时开关不生效、不读取也不落盘）。R4 没有新增项目数据文件。
- **评测**：新增 [`scripts/assistant-retrieval-test.mjs`](../scripts/assistant-retrieval-test.mjs) 15 项，含 21 个有答案查询（note / annotation / ref / fileChunk 各覆盖）和 5 个无答案查询。目标来源 Top-1 **21/21**；5/5 无答案得到空 candidates / included；预算、omitted reason、indexVersion 复现、indexVersion 变化、固定对象、选区、prompt 只含 included 均有断言。`client-flow-test` **526 项**（含 R4 的 retrieve → included-only workspace → evidence_table 确认保存 → 定位选区）；`host-test` 新增真实路由 retrieve、四来源、无命中、只读与 workspace prompt 断言并 ALL OK。完整 `npm test` 通过（exit 0；assistant-workspace 26、ai-tasks 24、omml 14）。
- **实机验证**：在真实项目开启预览（当时开关仍默认关）并新建会话；以「报道动词的选择如何体现译者风格？」在实际项目上检索：回执显示候选 12 / 采用 6 / 省略 6，索引版本显示为 `r4idx_ecf4c36f9a0e6d8422cc`，采用 6 条来源均为批注 / 文献摘要 / 大纲并带 locator；回答带 `[R1]–[R6]`。确认「存为证据表」后出现 6 行证据卡（每行含问题 / 材料 / 来源 / 位置 / 关系：待作者判断，明确「另有 6 条超出预算未写成证据」），未写正文。点击参考「定位」后助手关闭、切回素材 → 对应 Zotero 批注 p.1 的详情。以「整个项目」为对象输入 `zzzzqqqq9999`：无命中回执，托盘显示「本次未命中 · 0 条」，直接得到「没有检索到…未调用模型」回复，未增加 assistantChat 任务记录。插件重载后同一会话 / 消息 / 对象 / 成果恢复。验证结束已把关掉开关并清理验证用的 `ai-workspace.json` / `ai-tasks.json`。
- **已知边界（留 R5–R6）**：没有 embeddings / 语义重排或 learn-to-rank；纯本地 bigram 关键词在词形 / 同义词上会漏召回，评测只作为 v1 校准。索引每次请求重建、不缓存。证据表只有「待作者判断」的关系列，没有逐项编辑验收；写回事务、过期待重查、旧弹窗回收入 R5；单右轨布局收口在 R6。

---

## 10. R5 实施记录（2026-12-21）

- **审阅报告不再是死文本**：R5 起的 review_report 在创建时同时写 `items`（逐条 `rv_i` 的 pending 状态 + `target.issueIndex`）和 `base.fingerprint`（section=draft 指纹；outline=结构/要求/规划/挂接指纹；manuscript=全稿草稿指纹）。`POST /assistant/artifacts/:aid/review-item` 只允许 `pending|accepted|rejected`；UI 的「接受 / 忽略 / 恢复待处理」只记态度，不改正文。旧报告没有 items / base 时仍可按旧读取路径显示，退回文本。
- **过期与重查**：读取 / 展示时如果当前指纹 ≠ `base.fingerprint`，徽标派生为「已过期」（不谎报 ready）；对过期报告点审阅操作时服务端重新计算指纹并把报告持久化为 `stale` 后返回 409 `ASSISTANT_REVIEW_STALE`。`重查` 用同一个只读审计接口生成**新** review_report（带新基线），把旧报告 PATCH 为 `stale`，绝不把旧条目直接续命。
- **文本修改提案**：section_audit 中带 start / end 的 issue 可「生成改写提案」：复用 `/revise` 拿改写文本，但只落 `revision_proposal` 成果（`payload.kind:"text_revision"`）。item 锚点 = `documentId + start/end + quote + quoteHash + 60 字前后文 + 全文 baseHash + occurrence`；重复原句按 occurrence 选第 N 处，不用 `indexOf` 第一处。原句在生成后被改、基线 hash 改了、occurrence 改了都会 409 `ASSISTANT_ANCHOR_STALE`（用 `ASSISTANT_ANCHOR_INVALID` / `ASSISTANT_ANCHOR_OVERLAP` 区分坏范围和重叠）。
- **规划修改提案**：structure_proposal（chapter_plan）可点「生成规划写入提案」，只创建 `revision_proposal` (`payload.kind:"plan_append"`)；基线是章节规划指纹，应用时把新规划追加到已有 `planDoc` 节点末尾（保留旧 planning 及 note_ref 节点），并同步 `plan`，不会静默替换 / 删除旧规划。
- **写回事务**：新增 [`src/assistant-writeback.js`](../src/assistant-writeback.js) 与 `POST /assistant/artifacts/:aid/apply`。先 `validateRevisionProposal` 全量预检（基线 / 原句 / offset / context / occurrence / 重叠 / dependsOn 前置被拒或未应用），通过才按 offset 逆序替换正文或追加规划；任何一项预检失败整批不写。写前复用版本系统创建 `before-revise` 自动快照，返回 `versionId`；成功条目 `applied`，成果按 items 派生 `applied|partially_applied`，payload 记 `appliedRequests` 与 `undo`。
- **幂等**：`requestId` 必填；同一 requestId 在检查 `baseRevision` 之前就命中 `appliedRequests` 并返回同一 `versionId / appliedItemIds`，不重复应用、不 bump revision。客户端 requestId 是 artifact id + version + 条目集合，重试天然一致。
- **持久撤销**：`POST /assistant/artifacts/:aid/undo` 从 `payload.undo.versionId` 取应用前版本，校验 `afterOutlineHash`（应用后又改过文稿 → 409 `ASSISTANT_UNDO_CONFLICT`，不静默覆盖），创建 `before-restore` 快照后恢复大纲；受影响 applied 条目回 `pending`，成果回待审阅，`undo.undoneAt`、`undoneRequestId` 留在 workspace。重开项目仍有撤销可用，同一 undo requestId 重放幂等。
- **入口回收**：只有 `assistantWorkspaceV2` 打开且工作区已加载时，旧的「检查本节 / 检查大纲 / AI 统稿 / AI 规划」函数入口转到新工作区任务（`assistantV2TakeoverLegacyTask`）；关开关完整走原函数。旧右栏 / 旧弹窗 UI 本身未删；只转接 `runSectionAudit` / `runOutlineAudit` / `runManuscriptAudit` / `runAiPlanForChapter` 四个函数入口，保证旧路径回退。逐能力对账见下表，R6 才删旧按钮。
- **验证**：新增 [`scripts/assistant-writeback-test.mjs`](../scripts/assistant-writeback-test.mjs) 16 项（重复原句 occurrence、改一字 stale、重叠整批拒绝、依赖拒绝、部分接受、规划追加保旧文档、review 指纹）。`client-flow-test` **537 项**（R5 新增 11 项：审阅 items / base、接受、正文变字识别 stale、重查新报告并标旧 stale、生成 anchor 提案、确认应用、undo 恢复待处理、规划提案与追加）；`host-test` 实际路由断言 apply / 幂等重放 / undo 幂等 / 再应用 / 改一字 409 且不加快照 / review-item / 审阅过期 409 并持久化 stale。完整 `npm test` 通过（exit 0；`assistant-workspace-test` 26、`assistant-retrieval-test` 15、`ai-tasks-test` 24、`omml-test` 14）。
- **实机验证（并修复一处真实 bug）**：在真实项目开全新会话，通过对象条选「一、引言」，点「检查本节」→ 8 条 review_report，逐条展示接受 / 忽略 / 生成改写提案；接受 1 条后对第 1 条生成改写提案并点「应用这条」：确认框说明快照 / 撤销 / 冲突，写入后字数 3690 → 3829，旧审阅卡显示「已过期」，提案 applied，显示快照 `v_mxxcwhwpc5ec6e` 与「撤销应用」。**首次撤销误报 409**：根因是 `undo.afterOutlineHash` 在 write 前拿尚未被 `saveOutline` 规范化的 chapters 计算，和 `store.getOutline` 当前表示不一致。修复为写后取 `store.getOutline(id)` 的规范章纲再算 hash，并把规范 chapters 返回给客户端；对这条已有验证记录按规范 hash 重算后撤销成功：字数回 3690，提案回待审阅 / 条目回待处理，成果卡显示已撤销且快照仍在版本历史。此 bug 只影响 undo 的误判，不影响 apply 的正文结果 / 过期检测。验证后已关闭开关、清理本次 `ai-workspace.json` / `ai-tasks.json` 和两条自动快照，不保留测试数据。
- **已知边界（留 R6）**：R5 只支持正文选段替换与规划末尾追加；没有结构节点 diff、节点拆分 / 删除、split / merge 的 noteIds / note_ref 迁移；没有嵌入或语义重排，审阅 / 提案生成仍需模型。重查是指定报告同范围的新报告，不逐条只复算某一条。旧右栏 / 旧弹窗仍在，默认开关仍关；单右轨布局收口、默认开启与旧入口删除留 R6。

**逐能力对账表（R5）**

| 能力 | 新工作区入口（R5） | 旧入口现状 |
| --- | --- | --- |
| 本节检查 | 工作区「检查本节」→ review_report + 逐项 / 重查 / 改写提案 | 右侧 AI / 检查浮层按钮：开关开时 `runSectionAudit` 转接新任务，关时原弹窗；R6 再删 |
| 检查大纲 / AI 统稿 | 工作区任务 → review_report + 重查 | 旧按钮保留；开关开时 `runOutlineAudit` / `runManuscriptAudit` 转接，关时原弹窗 |
| AI 规划 | 工作区「AI 规划」→ structure_proposal；再生成 plan_append 提案；确认才追加 | 旧规划弹窗按钮保留；开关开时 `runAiPlanForChapter` 转接新任务，关时原弹窗 |
| 审阅逐项处理 | review_report 的接受 / 忽略 / 恢复 / 重查 / 过期 | 原检查弹窗只有文本清单，无逐项状态；R5 未删 |
| 文本修改 | section_audit 条目生成 revision_proposal → apply → undo | 原 `wd-revise` 修订预览仍可用；R5 不替换不走新工作区的旧入口 |
| 全局对话 / 参考 / 成果 | 顶栏「助手」、工作区内会话 / 对象条 / 回执 / 成果 | 关 `assistantWorkspaceV2` 恢复旧顶栏 AI / 右栏；旧入口未删作回退 |

---

## 11. R6 实施记录（2026-12-21，切换收口）

- **默认开启**：`DEFAULT_APP_PREFS.assistantWorkspaceV2` 改为 `true`；`assistantV2Enabled()` 与设置 checkbox 的默认读取改为「缺省即开」（仍要求 `aiRetainChats !== false`）。R6 启动时 `migrateR6AssistantDefaultOn` 做一次升级迁移（写 marker `writing-desk:r6AssistantDefaultOn`）把此前预览默认 false 的旧值切到 true；用户之后在设置里关闭会保持关闭，迁移不再强制。设置文案改成「默认开；需保留对话历史；关闭回退旧 AI 抽屉与旧入口」，并加一行回退说明；工作区底栏文案同步改为「项目级助手 · 默认开启 … 设置中可回退旧版 AI」。
- **右栏 AI 页签收口**：`assistantV2Enabled()` 时 `matTabNow()` 不再返回旧 `ai` 页签（之前存过 ai 偏好会落回 plan），右栏 tablist 只渲染「规划 / 文献 / 注释」；关开关完整恢复旧的「AI」页签。以前 R5 已转接的检查 / 统稿 / 规划函数入口继续生效，其余旧 AI 辅助（修订 / 续写等）因新工作区尚未逐项覆盖而保留，未满足「替代前不删除」的按钮不删。全局顶栏旧 AI 抽屉入口只在回退时回来。
- **单右轨边界**：打开时仍为覆盖最右区域的全局侧层，不再同时出现旧右栏 AI 页签（同一时刻只有一个 AI 右栏入口）；没有把现有三栏 grid 改成常驻右轨，也未重排宽屏。此项如实保留为布局边界，R6 只完成「一个 AI 入口」的收口。
- **验证**：`client-flow-test` **542 项**（R6 新增 5 项：新安装默认开、旧右栏 AI 页签默认隐藏、关闭开关回退旧右栏、升级迁移只发生一次、用户关闭后不被二次强开）；`client-board-test` 为旧右栏断言显式设 legacy 基线，避免产品默认变化污染回归。完整 `npm test` 通过（exit 0；`client-flow-test 542`、`assistant-workspace-test 26`、`assistant-retrieval-test 15`、`assistant-writeback-test 16`、`ai-tasks-test 24`、`omml-test 14`、`host-test ALL OK`）。实机：插件重载后旧预览 false + 无 R6 marker 的项目经迁移自动变为开启（顶栏显示「助手」），切到章节视图右栏只显示「规划 / 文献 / 注释」，无旧「AI」页签；设置中关闭回退的 UI 文案与开关代码存在。
- **当时未做 / 后续（P3 后续见 §12）**：R6 切换收口时未实现 P3 的「项目记忆（确认、可删、带来源）」「审稿意见 → 任务 → 回应稿」「研究缺口 / 理论框架比较」，也不把外部网页检索算进 R6。未删除仍未被替代的旧 AI 辅助按钮；单右轨常驻布局 / 宽屏断点收口未做。默认开启后关闭开关的完整旧路径回归由 `client-flow-test` 覆盖，实际用户界面保留一条设置里的回退说明。

---

## 12. P3 后续项实施记录（2026-12-21，首版）

- **项目记忆（经作者确认、可删、带来源）**：新增 `src/assistant-memory.js` 与 project 文件 `project-memory.json`（`schema:1` / `revision` / `updatedAt` / `items`；只存作者点「保存为约定」的条目，不做模型自动抽取）。条目类型：核心研究问题 / 中心论点 / 概念定义 / 术语约定 / 反例及拟回应 / 写作要求（`question|thesis|concept|term|counterargument|constraint`）；text ≤1000 字、最多 200 条；`source` 记录 `manual` / `message` / `artifact` / `note` / `requirement` / `style` + label，并保留可得的 messageId / artifactId / noteId / excerpt。API：`GET/POST /projects/:pid/assistant/memory`、`PATCH/DELETE .../memory/:mid`；错误码 `ASSISTANT_MEMORY_LIMIT` / `ASSISTANT_MEMORY_TEXT_REQUIRED` / `ASSISTANT_MEMORY_NOT_FOUND` / `ASSISTANT_MEMORY_EMPTY_PATCH`。工作区新增「项目约定 n 条已确认 · 每次提问带入」条与「管理」弹窗：列条目（类型、原文、来源、删除）、按类型新增并填来源说明。每次新项目 hydrate 读回，新增 / 删除即时持久化；删除不影响过去回答。
- **记忆进入上下文**：`buildWorkspaceAssistantPrompt` 新增 `memories` 段，在服务端 workspace chat 每次从 store 读取，最多带 30 条 / 6000 字；编号 `[M1]…`、带来源，system 明确「作者要求、不是证据，不要为它编 [R#]；与本轮冲突时以本轮要求为准」。回应稿提示词也带（最多 20 条）。成功回答 notice 显示「本次带入 N 条项目约定」，工作区条一直显示「每次提问带入」和当前条数。
- **审稿意见 → 任务 → 回应稿**：工作区任务栏新增「审稿回应」。弹窗粘贴审稿意见（一行一条），前 80 条拆成 `task = {id: rt_N, text, status: pending}`，存为新的成果类型 `response_plan`（payload `kind:'reviewer_response'`，含原意见、tasks、letter、model、generatedAt）——不写正文。成果卡展示任务与「生成回应稿」；点击后 `POST /projects/:pid/assistant/reviewer-response` 走当前模型，`assistant-p3.js` 的 system 明确不得编造已完成的修改 / 数据 / 文献、不确定的写「请作者核实」；返回的 letter 只 PATCH 回本成果，可重新生成。新增 AI 任务类型标签 `reviewerResponseLetter: 审稿回应`。
- **研究缺口 / 理论框架比较**：任务栏新增两个入口，只把提问写进输入框（不自动发送 / 不自动调模型）；提问要求基于本次实际参考，核心概念 / 分析层次 / 适用边界与 [R#] 来源，并写明「没有检索到就直说，不要编造」。复用 R4 receipt。
- **测试**：新 `assistant-p3-test.mjs` **12 项**（记忆规范化 / 新增 / 修改 / 删除 / 上限 / 来源、prompt 带 [M] 且非证据、审稿任务拆分与回应稿提示词）；`client-flow-test` **551 项**（P3 新增 9 项：读回记忆、管理弹窗 / 增删、研究缺口 / 框架预填不调用模型、审稿拆任务、生成回应稿只更新成果）；`host-test` 新增 P3 CRUD、来源保留、reviewer-response 与 workspace prompt 真实注入断言；完整 `npm test` exit 0（`assistant-workspace-test 26`、`assistant-retrieval-test 15`、`assistant-writeback-test 16`、`ai-tasks-test 24`、`omml-test 14`、`host-test ALL OK`）。
- **实机验证**：在工作区通过「管理」新增一条带来源的文字约定 → 条数 1 且 `project-memory.json` 落盘；点「研究缺口」只见输入框预填与提示，不调用模型；`审稿回应` 粘贴 2 条意见 → 2 条 task 成果 → 点「生成回应稿」约 8 秒返回回应稿（提到中文弯引号约定），提示「回应稿草稿已保存到成果」；全程正文未变（依旧 3692 字，未改用户刚输入的正文）。验证后已删除本次 `ai-workspace.json` / `ai-tasks.json` / `project-memory.json` 并重载插件，回到写作台。
- **边界（未冒充完成；P3 早先边界已由 §13 补齐）**：项目记忆目前只有 GUI「新增 / 删除」，单条编辑的 PATCH 接口与纯函数已具备但管理弹窗未接编辑；没有自动从对话 / 文件提取记忆（符合「不自动推断」）。审稿任务只读展示 pending，尚无逐条完成状态或重排；回应稿是草稿而非写回正文。研究缺口 / 理论框架比较本轮只是预填提问入口，不是持久的结构化比较成果；外部网页检索仍单独立项。


---

## 13. P3 遗留补齐 + P4 首版（2026-12-21）

- **项目记忆单条编辑**：管理弹窗每条约定旁新增「编辑」（`data-aw-memory-edit`）→ `assistantV2EditMemoryDialog()`；回显 `kind` / `text`，保存走已有 PATCH `.../assistant/memory/:mid`（body `{ kind, text }`），来源保留；更新后状态、总条数和弹窗同步。没有自动从对话提取记忆（仍遵守只由作者确认）。
- **审稿回应逐条任务状态**：`response_plan.payload.tasks[i].status` 支持 `pending` / `done`；`assistantV2SetResponseTaskStatus()` PATCH 成果 payload（带 baseRevision），头部显示「已完成 N/M」，每条有「标为完成 / 标为待办」按钮（`data-aw-response-task-toggle`）——只改任务状态，不改正文，也不代表实际修改已完成。
- **研究缺口 / 框架比较结构化成果**：新增成果类型 `research_gap` / `framework_compare`（server `WORKSPACE_ARTIFACT_TYPES` + labels 同步）。从 `assistantV2ResearchPrompt(kind)` 进入的提问（`assistantV2State.researchKind`）在回答保存后将 answer 存成新成果：payload `{ kind, question, answer, points: string[], model, generatedAt }`；`points` 按行/列表前缀切分；`assistantV2ResearchArtifactDetail` 展示问题、要点、原回答与「模型分析、不是证据」提示。不自动发问、不自动调模型（仍由作者点发送）。
- **外部网页检索（P4 首版）**：`src/assistant-web.js` 的 `searchWeb()` 用 Bing RSS（`https://www.bing.com/search?format=rss&q=`，只发送查询词，带 UA / timeout），`parseBingRss` 解码 HTML 实体、去标签、去重、限 5 条；`POST /projects/:pid/assistant/web-search`（`assistantWebSearch`）只做检索、不存盘。客户端任务栏新增「外部网页检索」→ 弹窗输入关键词 → 显示标题 / URL / 摘要 → 作者勾选后点「保存所选线索为成果」才 `POST assistant/artifacts` 为 `web_search` 成果（payload `{ kind:'web_search', query, provider:'bing-rss', results, generatedAt }`）。明示不外发正文 / 笔记，结果只作线索不当证据，不写正文。新增 `scripts/assistant-web-test.mjs` 8 项（RSS 解析 / 空查询 / 超长 / 非 2xx / 网络异常）。
- **宽屏助手接管右栏（2026-12-22 改）**：`assistantV2DockedRail()`（内容宽度 `rootEl.clientWidth ≥1100` 且非专注）；不再加 `has-aw-rail` / `padding-right`，改为在 ① ② ③ ④ 的原右栏槽位就地渲染 `renderAssistantV2DockPane()`（`.wd-aw-layer.is-docked.is-pane`，宽 `paneWidthPx('right')`），关闭后恢复原右栏；窄宽度仍回退覆盖侧层。同轮精简与步骤化见《架构与实现现状》§2。
- **测试**：`client-flow-test` 610 项；`academic-profile-test` 74 项；`assistant-web-test` 8 项；`host-test ALL OK`；`npm test` exit 0。
- **边界**：外部网页检索首版仅 Bing RSS（不保证中文全量）；没有网页正文抓取 / 引用自动带进模型。宽屏右轨阈值用插件内容宽度（宿主展开侧栏时可能回退侧层）。导出格式内场布局重排仍留后。
