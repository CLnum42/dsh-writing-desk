# Zotero 数据交换方案：设计背景与实施记录（归档）

> 归档说明（2026-12-23）：本文由原《[Zotero数据交换方案.md](../Zotero数据交换方案.md)》§6–§10 拆出（改造前基线、分期实施、明确不做、四个选择、P0–P2 / 第六轮 / 第七轮实施记录），已归档、正文冻结，仅作设计背景与验收追溯。现行原则、四个问题方案、数据模型与接口以规范文档 §0–§6 为准；文中相对链接为归档前口径。

## 6. 改造前现状基线（2026-12-20 改造前，已由 P0–P2 解决，仅作背景）

> 下表记录改造前的能力缺口，用来解释 §7–§9 的设计依据，**不代表当前实现**；当前行为见 §10 与架构文档。

| 能力 | 改造前现状 | 当时差距 |
| --- | --- | --- |
| 批注 / 笔记改动检查 | `checkZoteroSync` 已有，分 changed / edited / deleted / orphaned / failed | `edited` 是单向闩锁无出口；无冲突三选（只能是「永远保留我的」）；tags 混用；合并笔记只能整条 skip |
| 本地编辑判定 | `PUT /notes` 凡标题 / 正文变了就 `edited=true`；整理状态、挂章节不算 | 无基线，无法区分「两边都改」；无可视化的「来源有新版」徽标 |
| 文献元信息同步 | `syncRefs` 整表替换，覆盖式落盘 | 无 diff、无变更提示；无 missing / leftProject 留痕；移出集合的文献直接从文献池消失，章节 refKeys 变成悬空 |
| 文献删除 | 只是不在列表里 | 无法区分「移出集合」与「Zotero 已删」；`checkZoteroSync` 把它们都算 orphaned 跳过 |
| 集合变化 | 每次重建 `zoteroTree` | 绑定集合被删时行为未定义（可能清空可见范围） |
| 附件 / 文件 | 打开按 key 拼 `zotero://`；截图按 key 找本机文件 | 附件替换后 `open-pdf/attachmentKey` 不回退；无「附件缺失 / 已更换」提示 |
| 版本快照 | 只存章节（`versions.js`） | 不含引用文献表，历史提交的参考文献不可重现 |
| 写回 Zotero | 仅 `createCollection`；其余只读 | `write_note` 未封装；无发布映射 |
| 同步日志 / 回滚 | 无 | apply 前未备份 |

---

## 7. 分期实施（P0–P2 均已落地，见 §10）

| 期 | 范围 | 关键改动 | 验收 |
| --- | --- | --- | --- |
| **P0 口径与安全底线** | 文献同步从「整表替换」改「比较合并」；ref 状态（active / leftProject / missing）+ fieldsHash；`changes` 返回与文献页提示；缺失文献不删、引用检查区分口径；笔记 `localDirty` 派生 + 取消手动标记 + 「转为独立笔记」；`sourceTags` / `hiddenSourceTags` / `tags` 拆分；同步前自动备份 + 同步日志；版本提交冻结引用文献表 | `zotero-sync.js`、`store.js`、`api/notes.js`、`api/meta.js`、`versions.js`、`19p / 19e / 19g / 19d` | 移出集合的文献仍可引、可查、有徽标；Zotero 删条目后本地不丢；改过的笔记不会被同步覆盖且可查看来源新版；已提交版本参考文献不变 |
| **P1 三方合并与附件健康** | 冲突三选 UI（保留 / 采用 / 并存）；`sourceBase` 基线；附件替换时链接回退条目级、截图缺失占位、附件可能变更提示；合并笔记的成员改动查看 | `19p-zotero-sync.js`、`open.js`/`zoteroNoteUrl`、`zotero-media.js`、`api/notes.js` | 两边都改时出现冲突并有三个可执行选项；替换 PDF 后打开胶囊不报死链；截图缺失有明确占位 |
| **P2 可选增强** | 「发布为 Zotero 子笔记」（`write_note` 封装 + `zoteroPublished` 映射 + 冲突提示）；本地元数据字段覆盖；增量同步（如 MCP 提供 version） | `zotero.js`、`api/notes.js`、`router.js`、文献详情 UI | 发布生成子笔记可跳转、重复发布不重复建；本地覆盖可恢复；同步耗时随条目数不线性增长 |

---

## 8. 明确不做

- 默认双向同步、后台自动写 Zotero。
- 回写 PDF 批注（接口不具备，且会破坏阅读锚点）。
- 把 PDF / 附件复制进写作台数据目录（例外：插入正文的截图会按需固化为项目图片文件，见 §3 P2 与 §4.3）。
- 自动删除本地笔记、自动移除正文引文、自动删除 ref。
- 把写作台的整理状态、写作标签、AI 摘要同步到 Zotero 标签。

---

## 9. 四个选择（均已按建议项落地）

1. 写作台笔记回写：**默认不回写 + 显式「发布为 Zotero 子笔记」**（建议）／ 完全不做写回。
2. 元信息更新：**自动跟随 + 提示**（建议）／ 和其他项一样先看后更新。
3. 移出项目集合但仍在 Zotero 的文献：**保留在文献池并标「已移出集合」**（建议）／ 默认移出文献池仅保留引用。
4. 本地元数据覆盖（修正 Zotero 错项）：做（P2）／ 不做，永远跟 Zotero。

---

## 10. 实施记录

### P0 口径与安全底线（2026-12-20 已落地）

| 编号 | 方案条目 | 落地情况 | 主要位置 |
| --- | --- | --- | --- |
| P0-1 | 文献同步改比较合并：`status`（active / leftProject / missing）、`fieldsHash`、`lastSeenAt`、`leftAt` / `missingAt`、`changes` 分组、留痕不删、恢复 | 已完成。`getItemDetails`（`get_item_details` mode complete）核验未返回条目：仍在 → leftProject，查不到 / 回收站 → missing，核验异常 → unverified 且按 leftProject 处理；`POST /projects/:pid/sync` 返回 `changes` | `src/zotero-sync.js`、`src/zotero.js`、`src/api/meta.js` |
| P0-2 | 引用检查口径：leftProject 不报错、missing 按缺失报出；引用池 / 导出排除 missing | 已完成（服务端 `collectIssues` / `formatDocument`；客户端编辑器、弹层、右栏文献页签、导出预览、引用选择器） | `src/citations.js`、`src/api/versions.js`、`src/client/19t`、`19ua`、`19pa`、`17`、`19r`、`12b`、`19m` |
| P0-3 | 文献页状态可见：徽标 + 详情说明 + 同步结果弹窗（字段级 diff 与分组说明） | 已完成 | `src/client/12-actions-refs.js`、`19e`、`19g` |
| P0-4 | 同步前自动备份与同步日志 | 已完成：`.sync-backups/refs-*.json` / `notes-*.json`（各留 10 份），`sync-log.json`（留 50 条） | `src/store.js`、`src/zotero-sync.js` |
| P0-5 | 笔记 `localDirty` 派生 + 取消手动标记 + 转为独立笔记 | 已完成：`sourceBase` 指纹基线、`isNoteLocallyDirty`（旧数据回退 `edited`）；`POST .../zotero-sync/clear-edited`、`POST .../zotero-sync/detach`；同步面板两组行内按钮 | `src/zotero-sync.js`、`src/api/notes.js`、`src/router.js`、`src/client/19p-zotero-sync.js` |
| P0-6 | 标签拆分：Zotero 标签镜像与写作台标签分开 | 已完成（轻量方案）：`sourceTags` 为 Zotero 镜像，`tags` 为展示 / 编辑并集（保留写作台自己的标签，`hiddenSourceTags` 记住被删掉的 Zotero 标签），`diffDraftAgainstNote` 只比镜像 | `src/zotero-sync.js`、`src/api/notes.js` |
| P0-7 | 版本提交冻结引用文献表、按版本导出 | 已完成：快照写入 `refs`（`frozenRefsOf`）；`POST /projects/:pid/export` 支持 `versionId`（章节与参考文献都用快照）；导出弹窗暂无「按版本导出」按钮 | `src/versions.js`、`src/api/versions.js` |
| P0-8 | 测试 | `host-test.mjs` 新增 P0 单元 / 接口断言；`client-flow-test.mjs` 新增同步面板动作与同步结果弹窗断言 | `scripts/host-test.mjs`、`scripts/client-flow-test.mjs`、`scripts/zotero-adopt-test.mjs` |

**P0 的简化与遗留（交给 P1 / P2）**

- 冲突处置在 P0 阶段先提供「取消修改标记 → 在『有改动』里勾选更新」两步路径；三选按钮（保留我的 / 采用 Zotero / 并存两条）已在 P1 补齐（见 §10）。
- 旧的「你手动改过」分组字段名仍沿用 `edited`（行内带 `localDirty: true`），接口没有改名以免破坏既有调用与测试。
- 版本冻结已落盘并支持 `exportProject({ versionId })`，但导出弹窗还没有「导出此版本」入口。
- 附件 key 变化后的链接回退、截图缺失占位、附件可能变更提示属于 P1；发布为 Zotero 子笔记、本地元数据覆盖、增量同步属于 P2，均未开始。


### P1 口径与附件 / 冲突处置（2026-12-20 已落地）

| 编号 | 方案条目 | 落地情况 | 主要位置 |
| --- | --- | --- | --- |
| P1-1 | 笔记冲突三选 | 同步面板冲突行（原「你手动改过」→「两边都改过」）提供**保留我的 / 采用 Zotero / 并存两条**：`POST /projects/:pid/notes/:nid/zotero-sync/keep-local`（内容不动，记 `remoteDismissedHash` 为被拒的 Zotero 版本指纹，Zotero 再改前不再提示）、`take-remote`（覆盖为 Zotero 当前版本，覆盖前写 `.sync-backups/notes-*.json`，被覆盖的本地标题 / 正文留在 `note.localBackup`）、`fork-both`（Zotero 新版另存为新笔记并挂同一来源 `forkedFrom`；本地版本保留正文、解除来源改回 `note` 并记 `forkedFromZotero`）。服务端每次重新抓 Zotero 核定，不信任客户端内容；来源已删返回 409 提示转为独立笔记 | `src/zotero-sync.js` `resolveZoteroConflict`、`src/api/notes.js`、`src/router.js`、`src/client/19p-zotero-sync.js` |
| P1-2 | 笔记差异空白规范化 | 真机实测 45 条「有改动」绝大多数只是 Zotero 抽取文本的空格差异。新增 `normalizeNoteText`：折叠连续空白与换行、去掉两个 CJK 字符之间的空格，仅用于比较（不改存储内容，也不改 `noteBaseHash`，避免已有基线失效） | `src/zotero-sync.js` |
| P1-3 | 附件健康 | `mapRef` 增记 `attachmentKeys`、`pdfKey`、`pdfSize`（来自集合条目的 `attachments`）。同步时检测：PDF 被替换（key 变）、被移除、同 key 大小有变（可能重新 OCR / 增删页），进 `changes.attachments`（`replaced` / `modified` / `removed`），不算书目元信息更新，只提示不删记录；文献记 `attachmentChangedAt`、`attachmentChangeKind`。文献列表显示「附件已变更 / 附件可能有变」徽标、详情显示说明，同步结果弹窗单列「附件变化」并给出口径说明 | `src/zotero-sync.js`、`src/zotero.js`（无新增调用）、`src/client/12-actions-refs.js`、`19e`、`19g` |
| P1-4 | 附件 key 失效时打开回退 | `zoteroNoteTarget(note, ref)`：批注笔记记录的 `attachmentKey` 与文献当前 `pdfKey` 不同（或 PDF 已移除）时，不再拼 `open-pdf` 死链，改开 `zotero://select/library/items/<itemKey>`（条目页），`/open` 返回 `notice`，客户端用 warn toast 提示「原批注位置可能失效」。附件未变或文献未同步过附件信息时保持原行为 | `src/open.js`、`src/api/notes.js`、`src/client/10-actions-open.js` |
| P1-5 | 截图缺失占位 | 已有（P8/P9）：`zotero-media` 逐张返回 `exists`，笔记右栏截图带对缺失图显示灰色「p.N 未找到」占位并提示可在 Zotero 中查看；批次 11 补按需固化：仅插入正文时把原图复制进项目文件库（`POST .../zotero-image/materialize`，同 `sig` 复用），缺图时保留占位文字或 404 中文提示 | `src/client/19g-render-lib-detail.js`、`src/api/notes.js`、`src/client/14c-zotero-shots.js` |
| P1-6 | 导出弹窗按版本导出 | 导出弹窗新增「版本」下拉：当前文献库（最新稿件）或任一历史快照；选中快照后范围固定为该版本整份快照（范围按钮禁用），提示「章节与参考文献都用该版本冻结的内容」，预览 / 导出 Word / Markdown 均带 `versionId`。服务端在带 `versionId` 时忽略 `chapterIds` 与其校验 | `src/client/17-actions-export.js`、`src/api/versions.js` |
| P1-7 | 测试 | `host-test.mjs` 新增「P1 zotero data exchange ok」：空白规范化、附件三类变化与日志、打开回退、冲突三选各自的结果与日志 / 备份、Zotero 再变重新提示、异常返回、三个新端点 404；按版本导出补测忽略 `chapterIds`。`client-flow-test.mjs` 同步面板用例改为验证三个按钮与 `keep-local` / `take-remote` / `fork-both` 调用，同步结果弹窗补附件分组 | `scripts/host-test.mjs`、`scripts/client-flow-test.mjs` |

**P1 简化与遗留（交给 P2）**

- **已补（2026-12-21）**：合并笔记的成员更新不再只有聚合对比。`source.memberSnapshots` 保存逐批注快照，`checkZoteroSync` 返回 `memberDiffs`（成员序号 / annotationId / 变化字段 / from-to），同步面板逐成员列出；仅非首位成员的颜色变化也能检出。旧合并笔记无快照时做内容拆分回退。三选对合并笔记仍可用，`take-remote` 仍是整体采用 Zotero（不做成员级拆分），会同步刷新成员快照。
- `fork-both` 后原本地笔记的 `kind` 一律改回 `note`，不保留批注颜色等展示字段；新副本保留完整来源字段。
- **已补（2026-12-21）**：附件健康改为比较全部附件（`ref.attachments` 快照 + `diffRefAttachments`；`changes.attachments[].details` 列明 removed / added / modified，PDF 主附件字段保留兼容）；Zotero 内批注被删后的清理策略仍只给「转为独立笔记」一个出口。
- 发布为 Zotero 子笔记、本地元数据覆盖回写、增量同步仍属 P2，未开始。


### P2 口径与落地（2026-12-20 已落地）

| 编号 | 方案条目 | 落地情况 | 主要位置 |
| --- | --- | --- | --- |
| P2-1 | 发布为 Zotero 子笔记（显式单向出口） | 只有 Zotero 来源笔记出现「发布到 Zotero / 更新 Zotero 子笔记」按钮（独立笔记不出现、接口 409 拒绝）。`POST /projects/:pid/notes/:nid/zotero-publish` → `publishNoteToZotero`：首次 `write_note(action=create, parentKey=itemKey)`，写回的 `noteKey` 记在 `note.zoteroPublished = {noteKey, parentKey, at, contentHash, mode}`；再次发布先比对标题 + 正文指纹，未变不调用 Zotero；变了走 `action=update` 同一 `noteKey`，不重复建；先查后写：`getItemDetails(prev.noteKey)` 为空（子笔记被删 / 回收站）则重新 `create` 并在结果标 `recreated`。正文转 HTML（转义、标题 `<h2>`、空行分段、段内 `<br>`、末尾注明「由写作台发布」），标签一并以字符串列表写入。发布不影响本地正文与基线；每次发布写 `note-publish` 同步日志。客户端页脚按钮随状态显示「发布到 Zotero / 更新 Zotero 子笔记 / 已发布到 Zotero（禁用）」，已发布有「在 Zotero 中打开子笔记」图标按钮（`zotero://select/library/items/<noteKey>`）。耗时的 Zotero 读写放在项目写队列外，写回后再入队落盘 | `src/zotero.js` `writeNote`、`src/zotero-sync.js` `noteToZoteroHtml` / `isPublishableNote` / `publishNoteToZotero`、`src/api/notes.js`、`src/router.js`、`src/client/19g-render-lib-detail.js` |
| P2-2 | 本地元数据覆盖（修正 Zotero 错项） | 项目级 `ref-overrides.json` 存 `{ [key]: { field: value } }`，`refs.json` 始终保留 Zotero 原始投影；新增 `store.getEffectiveRefs()` 在读取时叠加覆盖并附带 `localOverrides`（被改字段）与 `localOverrideOriginals`（Zotero 原值）。`PATCH /projects/:pid/refs/:key/override` body `{field, value}`：可修正全部书目字段——题名 / **作者 `creators`** / **类型 `itemType`** / 年份 / 来源 / 期刊 / 出版社 / 出版地 / 卷 / 期 / 页码 / DOI / 链接 / 短题名 / 语言 / **标签 `tags`** / **摘要 `abstractNote`** / 引用键。作者按「每行一位」输入（外文写「姓, 名」，中文直接写姓名），规范化存 `{lastName, firstName, creatorType}`（保留原位作者的 `creatorType`，新增行默认 `author`）；标签按分号 / 换行拆分、去空去重；类型做基本标识符校验；与 Zotero 原值等价（如作者「张, 三」、标签「原标签」）不存覆盖；`value` 留空 / 空数组 = 恢复 Zotero 原值；写 `ref-override` 同步日志。归一化与展示函数放在 `src/shared/ref-override.js`，服务端校验与客户端弹窗共用同一套字段标签 / 展示规则。文献详情显示「本地已修正：…」并保留原值提示，底部「修正引用字段」弹窗逐字段编辑：作者多行文本、类型下拉框、标签单行（分号分隔）、摘要多行文本，已覆盖字段显示 Zotero 原值。**所有引用、参考文献、引文检查、导出以及版本快照冻结都使用有效文献表**（`projectRefs` / `syncProject` / `checkCitations` / `exportProject` / `createSnapshot` / 章节生成）；Zotero 同步本身仍比较原始投影，不会被覆盖干扰。**引文格式化口径**：`formatDocument` 遇到含本地修正的文献（`localOverrides` 或快照里的 `localCorrected`）时绕开 Zotero CSL 的 `get_citation`（它只认库内原始元数据，会忽略本地修正），该文内引用与参考文献改用本地格式化；不含修正的文献仍走 Zotero。`frozenRefsOf` 在快照里给含修正的文献加 `localCorrected: true`，保证按版本导出与当时预览一致 | `src/shared/ref-override.js`、`src/store.js`、`src/api/meta.js` `setRefOverride` + `projectRefs` / `syncProject`、`src/citations.js`、`src/zotero-sync.js` `frozenRefsOf`、`src/api/versions.js`、`src/versions.js`、`src/api/outline.js`、`src/client/12-actions-refs.js` `openRefOverrideModal`、`src/client/19g-render-lib-detail.js` |
| P2-3 | 增量同步（第七轮已落地） | 本机 Zotero MCP 仍无 version 参数，改用 Zotero 7 本机 HTTP API（默认 `http://127.0.0.1:23119`，`WRITING_DESK_ZOTERO_LOCAL_URL` 可覆盖）的 `Last-Modified-Version` 与 `?since=<version>`。两个独立游标 `project.zoteroSync.incremental.refsVersion / notesVersion`：无相关改动→文献池跳过逐集合抓取（仍刷新集合树）、批注检查跳过逐条 `get_annotations`（返回 `incremental:true`）；有改动 / 无游标 / 本机 API 不可用 / 改动超 3000 条→回退原全量比较合并。相关改动分别由 `localItemTouchesRefs`（书目 / 附件）与 `localItemTouchesNotes`（批注 / 附件 / 笔记 / 书目）判定；`checkZoteroSync` 只在零差异时推进 `notesVersion`，`applyZoteroSync` 在无跳过 / 错误时推进。见 `src/zotero-local.js`、`src/zotero-sync.js`、`scripts/zotero-incremental-test.mjs` |
| P2-4 | 测试 | `host-test.mjs` 的「P2 zotero data exchange ok」覆盖：HTML 转义与分段、首次 create / 未变不重写 / 更新走同一 noteKey / 子笔记被删后重新 create（recreated） / 独立笔记拒绝 / 不存在 404；覆盖接口写 `ref-overrides.json` 且 `refs.json` 不改写、与 Zotero 原值等价不存覆盖、作者 / 类型 / 标签 / 摘要归一化、非法类型 400、GET refs 返回有效文献、留空恢复原值、非法字段 400、不存在文献 404；含本地修正时 `formatDocument`（GB/T 与 APA）不调用 Zotero `getCitation` 且参考文献 / 文内引用使用修正后的作者与题名、无修正时仍走 Zotero；版本快照冻结扩展修正值并带 `localCorrected`、按版本导出绕开 Zotero；实际 Markdown 导出使用修正作者 / 题名。`client-flow-test.mjs` 新增「P2 前端」断言：Zotero 来源笔记页脚出现「发布到 Zotero」→ 点击调用 `zotero-publish`、写回 `zoteroPublished`、按钮变「已发布到 Zotero」并禁用、出现打开子笔记图标并调 `/open` 传 `zotero://select/library/items/PUBKEY1`；本地再次修改后按钮变「更新 Zotero 子笔记」并走 `update`；独立笔记不显示发布按钮；修正弹窗列出作者 / 类型 / 标签 / 摘要等全部字段且初值正确（多行作者、类型选项、分号标签）；保存只提交改动字段（题名 / 作者 / 类型 / 标签 / 摘要）并从 `/refs` 刷新；文献详情显示「本地已修正：…」与「修正引用字段（5）」；已覆盖字段显示 Zotero 原值（作者 / 类型 / 标签 / 摘要）；留空保存只提交 `title=null` 恢复原值 | `scripts/host-test.mjs`、`scripts/client-flow-test.mjs` |

**P2 遗留**

- 发布为子笔记时正文会带上「由写作台发布」尾注；目前不做「已发布子笔记在 Zotero 被人工修改后同步回写作台」的环回（方案原则就是不回读已发布子笔记，避免双向循环）。
- **已补（2026-12-21）**：本地覆盖的 `creators` 逐作者 `creatorType` 可编辑（修正弹窗按作者顺序显示类型下拉，API 接受 `{lastName,firstName,creatorType}` 数组，值随覆盖、快照与文献详情回显；非 `author` 角色在详情显示「（译者）」等标签）；标签仍不能覆盖成空列表（留空语义是恢复 Zotero 原值）。
- 附件健康与合并笔记成员级差异的旧缺口已在 2026-12-21 补齐（见 P1 遗留）。

### 第六轮（2026-12-21）Zotero 残余补齐

- **合并笔记成员级差异**：`mergeSamePageNotes` / `buildMergedFields` 在 `source.memberSnapshots` 保存逐批注快照（标题 / 内容 / 标签 / 颜色 / 页码 / 类型 / 附件键）；`checkZoteroSync` 返回 `memberDiffs`（`annotationId / index / changes / from / to`，旧合并笔记只用内容拆分回退），客户端同步面板在聚合项前逐成员展示；仅有非首位成员的颜色变化也能发现。`resolveZoteroConflict` 的 take-remote / keep-local 会刷新成员快照基线。测试覆盖再次合并快照顺延、仅第二位成员颜色变化、缺失成员的 `missingMemberIds`。
- **全部附件健康**：`refAttachments` 新增 `attachments: [{key,title,filename,contentType,size}]`；`diffRefAttachments` 比较所有附件的替换 / 移除 / 新增 / 大小、类型、文件名变化，`changes.attachments[].details` 列出明细；PDF 主附件的 `pdfKey / pdfSize` 与打开回退保持兼容。测试覆盖没有 PDF 的文献、非 PDF 附件变化、PDF 不变但另一附件被移除、新增非 PDF 附件。
- **逐作者 creatorType**：修正引用字段弹窗的作者文本域下方，按作者顺序显示 creatorType 下拉（作者 / 编者 / 译者 / 丛书编者 / 书作者 / 被评作者 / 编纂者 / 导演 / 访谈者 / 收件人 / 表演者）；保存时发送 `creators` 数组，服务端保留每位作者的 `creatorType`；仅类型不同也算本地覆盖，并随版本快照冻结；文献详情对非默认角色显示「（译者）」等标签。测试覆盖 API 数组归一化、UI 下拉、数组提交、类型回显与快照。
- **保留的边界**：MCP 没有 version / since / modified 参数（第七轮改用 Zotero 本机 HTTP API 的版本游标实现了增量）；`take-remote` 对合并笔记仍是整体采用，不做成员级拆分；已发布子笔记仍不回读。


### 第七轮（2026-12-21）增量同步（本机 API version / since）

- **数据来源**：`src/zotero-local.js` 只调用 Zotero 7 内置的只读本机 HTTP API（`/api/users/0/items?limit=…` 读 `Last-Modified-Version`；`?since=<version>&limit=100&start=n` 取此后的改动）。MCP 仍是书目 / 批注详情的唯一来源；本机 API 只用于「有没有变」的判断。本机 API 读不到时所有函数返回 `{ok:false}`，同步退回原全量逻辑，不报错。
- **两个游标**：`project.zoteroSync.incremental.refsVersion`（文献池）与 `notesVersion`（Zotero 来源笔记检查）。文献池快路径仍调用一次 `getCollections` 刷新集合树（集合改名 / 增删子集合也在这个结果里；集合树键集变化时直接回退全量）；批注检查快路径直接返回 `{incremental:true, checked, unchanged}` 不需要任何 MCP 调用。
- **相关改动**：`localItemTouchesRefs` 只认书目条目 / 附件（批注、笔记不触发文献池全量）；`localItemTouchesNotes` 认批注 / 附件 / 笔记 / 书目条目 / 集合归属变化。改动超过 30 页（3000 条）标 `truncated` 并回退全量。
- **推进规则**：全量成功后写 `refsVersion`（用探测到的 `Last-Modified-Version`，宁重看不漏看）；`checkZoteroSync` 只在 `changed / edited / deleted / failed / orphaned` 全为 0 时推进 `notesVersion`；`applyZoteroSync` 只在 `errors=0 && skipped=0` 时推进。有差异时保留旧游标，直至用户处理。
- **界面**：文献同步无变化 toast 显示「（增量检查：无改动）」；「同步 Zotero 改动」弹窗在 `d.incremental` 时提示本机版本比对无相关改动。
- **测试**：`scripts/zotero-incremental-test.mjs` 用本地 HTTP 模拟 `/api/users/0/items?since=` 与假 MCP：首次全量 + 游标、无改动快路径不调用 `get_collection_items` / `get_annotations`、书目 / 附件改动回退全量并推进游标、批注改动不触发文献池全量、批注改动触发全量检查、有差异不推进游标。
