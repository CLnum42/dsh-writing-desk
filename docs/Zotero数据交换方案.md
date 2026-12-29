# 写作台 ↔ Zotero 数据交换方案

> 状态：**现行专题文档**（最后更新 2026-12-24）。本文回答四个问题——Zotero 端已同步笔记有更新怎么办、写作台笔记改动要不要回写 Zotero、文献文件变化（变更 / 删除 / 移动）怎么办、文献元信息变化要不要同步——并给出数据主权原则与数据模型。§0–§5 为现行有效原则、方案与数据模型，§6 为明确不做；现行实现总览见 [架构与实现现状.md](./架构与实现现状.md) §6。

## 0. 结论速览

| 问题 | 结论 | 一句话理由 |
| --- | --- | --- |
| Zotero 里已同步的批注 / 笔记有更新 | **拉取、先看后更新、三方判断**：本地没改过 → 可直接更新（提示 N 条有更新）；本地改过 → 本地优先、不覆盖，只标「来源有新版本」；两边都改 → 冲突，三选（保留我的 / 采用 Zotero / 并存两条）；Zotero 里删了 → 不自动删，标「来源已删除」 | 阅读痕迹是 Zotero 的，但作者在写作台里的加工是作者资产，机器不能替他扔 |
| 写作台里笔记改了，要不要同步回 Zotero | **默认不回写**。批注永不回写；Zotero 来源笔记只提供显式单向动作「发布为 Zotero 子笔记」（create / update，记映射，不覆盖原批注，不自动触发） | 写作台是写作现场，Zotero 是阅读与文献现场；双向同步会制造双重写冲突，且 MCP 没有改批注的写接口 |
| Zotero 里文献文件变化（替换 / 删除 / 移动） | **写作台不托管、不复制 PDF；只按 key 解析式访问，运行时不匹配再回退**。附件 key 变了 → 打开回退到条目级；附件删了 → 标「附件缺失」，文献身份仍在；条目移出项目集合 → 标「已移出集合」，不删记录、不删引文 | 引用的身份是文献条目（itemKey），不是某一个 PDF 文件 |
| Zotero 里文献元信息变化 | **自动跟随**（书目字段以 Zotero 为权威，参考文献必须跟库一致），同步结果给出字段级 diff 与「N 条元信息已更新」提示；可选的本地字段覆盖（P2）；提交 / 导出时冻结一份「引用文献表」 | 引文错了是硬伤，需要跟随修正；但历史提交必须可重现 |

四条原则一句话版：**分域主权、投影不复制、拉取不覆盖、删除不静默**。

---

## 1. 先界定两边的资产与权威边界

学术写作里，写作台和 Zotero 不是「同一个库的两个副本」，而是两个不同职能的现场。先分清每类数据归谁，后面的问题才有答案。

| 资产 | 事实源（唯一写者） | 写作台的角色 | 交换方向 |
| --- | --- | --- | --- |
| 文献条目与元数据（题名、作者、年份、期刊、卷期页、DOI…） | **Zotero** | 可刷新投影（`S.data.refs`） | Zotero → 写作台，自动跟随 |
| 附件文件（PDF、EPUB、补充材料）与存储位置 | **Zotero**（本机 `~/Zotero/storage`） | 只按 key 现场解析，不存副本 | 不交换，运行时读取 |
| 阅读批注（高亮 / 下划线 / 文本框 / 图片 / 手写、颜色、页码、位置、comment、标签） | **Zotero** | 按文献归并成一条内部只读派生**文献批注记录**（`zotero-annotations`，条目在 `note.annotations[]`，正文由条目派生；图片 / 手写批注没有文字也收成条目；它不在 ①「我的笔记」露出，也不进 AI 助手来源） | Zotero → 写作台，只有用户显式点「导入批注…」或某篇的「导入此篇批注」时才按文献对账（check → 确认 → apply，写前备份，来源端删除先标 `sourceDeleted` 再手动清理）；**带 comment 的高亮 / 下划线等批注只留在文献批注，不再自动识别为笔记，也不进子笔记导入候选**；旧逐条 `zotero-annotation` 笔记在项目打开时幂等折叠迁移（改过 / 合并过的转普通笔记保留 `originalSource`）；批注条目逐条「在 Zotero 中定位」走 `POST /projects/:pid/open`（`kind:'annotation'`）打开 PDF 对应页并锚定批注（文字 / 图片 / 手写批注同一套），① 素材「文献批注」右栏可「转为笔记」；附件健康优先核对 `ref.attachmentKeys` 多附件清单，缺清单才回退 `pdfKey`，附件失效 / 缺失时回退条目页并提示 |
| Zotero 条目的子笔记（`zotero-note`） | **Zotero** | 导入后成为 ①「我的笔记」里的一条笔记快照（只导 `kind === 'zotero-note'` 的真正子笔记；导入、候选池、再同步检查 / 应用 / 采纳 / 冲突处理都经 `noteDraftsOnly` 过滤） | 同上；另有可选「发布」写回 |
| 写作者笔记（新建、由批注提炼、合并同页、自己的判断） | **写作台** | 主数据 | 不回写（默认） |
| 整理状态 `processedAt`、写作主题标签、AI 摘要、章节关联、笔记顺序 | **写作台** | 主数据 | 不出写作台 |
| 大纲、规划稿、章节草稿、注释卡片、版本快照 | **写作台** | 主数据 | 不出写作台 |
| 正文中的引用（`citation` 节点，按 citationKey 指回条目） | **写作台**保存「引用谁、引在哪」；**Zotero** 提供 CSL 渲染 | 权威在写作台，渲染现场向 Zotero 要 | 写作台 → Zotero 只读调用 `get_citation` |
| 项目绑定集合及子树（可选） | **Zotero**（绑定时） | 项目范围与来源血缘（`zoteroTree`）；选择「暂不绑定 Zotero」只创建本地项目，不建立集合绑定、不调用 Zotero MCP | Zotero → 写作台（仅绑定项目） |

由此得到的边界：**Zotero 的归 Zotero，写作台的归写作台；跨边界默认只读；任何跨边界写操作必须是用户显式动作、可撤销、且只做「新增」不做「覆盖删除」。**

---

## 2. 学术研究与写作的六个特征（设计依据）

1. **阅读是长期、反复、会修改的。** 一篇文献可能读几周：先高亮，后改颜色，补评论，删掉误标，换更好的版本 PDF。写作台里的批注快照只是「当时读到的那一眼」，必然落后于 Zotero。
2. **写作是解释而不是抄录。** 从批注到笔记有一步「提炼」（① 素材「文献批注」右栏批注卡上的「转为笔记」，写入 `fromAnnotationId`）：之后笔记里是写作者自己的判断、结构、措辞和章节归属。它一旦经过作者加工，就与 Zotero 原批注分家，Zotero 那边再怎么改，也不应把它改回去。① 右栏点「转为笔记」后原地停留、按钮变为「打开已提炼的笔记」，再次点击才打开新笔记。
3. **参考文献是硬约束，元数据会持续被修正。** 作者名拼写、出版年、期刊卷期页、DOI 在写作全程都可能被更正；参考文献样式（GB/T 7714、APA 7）由 Zotero CSL 现场渲染。引用若固化成当时抓到的副本，交稿时参考文献就会错。
4. **已提交版本必须可重现。** 期刊送审、答辩稿、投稿版一旦定稿，参考文献表不能因为三个月后 Zotero 里改了一条元数据而变样。
5. **Zotero 库是长期、多端同步的资产；写作台是单机项目。** Zotero 自己已有同步与冲突机制；写作台若成为第二个写者，会产生二重冲突并可能污染用户最宝贵的文献库。
6. **项目范围 ≠ 阅读范围。** 写作者会整理集合（「已读归档」「待读」「综述用」），条目会被移出项目绑定集合，但论文里可能还要引它。「移出集合」不等于「删掉文献」。

---

## 3. 设计原则

- **P1 分域主权（单写者）**：每个字段只有一个写者。书目元数据、附件、批注、Zotero 子笔记归 Zotero；作者的笔记、标签、整理状态、大纲、草稿、引用位置归写作台。**默认 Zotero 对写作台只读。**
- **P2 投影不复制，身份用 key**：元数据是可刷新的投影；PDF 不搬不拷；引用、回链、截图默认按 `itemKey / attachmentKey / annotationId` 解析式定位，不按路径记忆。**唯一例外**：把截图（或带截图的整条笔记）插入正文时，才按需把这一张原图复制进项目文件库（`kind:'image'`，附 `zoteroShot: { sig, key, att, page, itemKey }`），正文此后引用项目内副本、离线可用；查看笔记仍走实时路由，不批量复制。
- **P3 拉取 + 显式采纳，不静默覆盖、不静默删除**：改了要能看见 diff，删了要留痕（missing / source-deleted），由用户决定是否清理。
- **P4 本地创作优先（作者劳动不可被机器覆盖）**：写作台里改过的笔记就是作者资产，冲突时本地默认胜；源头新版以 diff 形式提供参考，而不是直接盖上去。
- **P5 阅读痕迹与写作输出分离**：批注是证据，笔记是观点。提炼即分家，只保留血缘（`source` 键），不再同步内容。
- **P6 可追溯、可重现**：每条笔记记得从哪来（itemKey / annotationId）；提交版本冻结当时的引用文献表；同步操作留日志、可回滚。
- **P7 最小变更、幂等、可离线**：同步只动受影响条目；同一同步重复执行结果一致；断网照常写作，联网后再检查。
- **P8 透明**：界面明确告诉用户「哪里变了、影响哪里、默认会怎么做」，批量操作默认只勾选安全项。

---

## 4. 四个问题的具体方案

### 4.1 Zotero 端已同步的笔记 / 批注有更新

**机制：三方比较（base / Zotero 现在 / 写作台现在）。**

现在只有 `note.edited` 一个单向闩锁（改过就永远是 true，且界面文案说「可以取消手动修改标记」但并无入口）和内容快照对比。升级为：

- 每条 Zotero 来源笔记记一个**基线** `sourceBase = { contentHash, titleHash, tagsHash, color, page, syncedAt }`（来源快照的指纹，必要时留精简旧文用于 diff）。
- `localDirty = hash(本地内容) ≠ base`（派生，不再靠闩锁）；`remoteChanged = hash(Zotero 现在) ≠ base`。
- 四个格子：

| 本地 | Zotero | 判定 | 处置 |
| --- | --- | --- | --- |
| 没改 | 没改 | 一致 | 无动作 |
| 没改 | 改了 | 可更新（`changed`） | 同步面板列出 diff，默认勾选，一键更新；同步后刷新基线 |
| 改了 | 没改 | 本地已改（`local`） | 不动；Zotero 端无变化，无需提示 |
| 改了 | 改了 | 冲突（`conflict`） | 不自动覆盖。三选：① 保留我的（默认，来源标「Zotero 有新版本」，可稍后在面板看 diff 再拉取）；② 采用 Zotero（覆盖前自动备份旧版到回收站 / 快照）；③ 并存（把 Zotero 新版另存为一条新笔记并挂同一来源，我的版本保留并标「已分家」） |
| — | 删了 / 移出集合 | 来源已删除（`sourceDeleted`） | 不删本地。本地有改动 → 保留并标「来源已删除」；没改动 → 提示可「转为独立笔记（保留来源记录）」或删除本地副本。合并同页的笔记永不自动更新，只提示「成员有更新」并可展开看成员 diff |
| — | 之前删了现在又出现 | 恢复 | 回到正常比较 |

补充口径：

- **写作台专有动作不算「本地改过」**：标为已整理、挂章节、打写作主题标签、生成 AI 摘要、插入到正文、加笔记链接，都不置 `localDirty`，不影响以后快进更新。
- **标题、正文、结构化文档改动才算 `localDirty`**；行内截图 / 引文回链属于渲染层，不进正文哈希。
- **标签拆分**：现在 `note.tags` 既是 Zotero 标签镜像又接受写作台编辑，同步时整组覆盖——这是隐患。拆成 `sourceTags`（Zotero 只读镜像，随批注更新）、`hiddenSourceTags`（写作台删掉的镜像标签）与 `tags`（写作台标签；读取时与未隐藏的镜像标签合并展示），界面以来源区分。
- **新增子笔记 / 批注都不自动入库**：新增的 Zotero 子笔记只进「挑选 Zotero 笔记…」候选，显示新条数、由用户挑选导入；新增批注由用户显式点 ① 文献批注页头「导入批注…」（按当前列表范围，按 50 篇一批分批向 Zotero 只读核对并显示进度，覆盖全部可见文献而不是只查前 300 篇；不再放在「我的笔记」的导入中心）或右栏「导入此篇批注 / 读取此篇批注」（单篇）先看差异再确认写入 ①「文献批注」，不自动后台写入。
- **合并同页的笔记**（`annotationIds` 多条）：结构化产物，永久按「只检查、不覆盖」处理。

### 4.2 写作台笔记修改后要不要同步回 Zotero

**结论：默认不回写。**

理由按优先级：

1. **分域**：Zotero 是文献与阅读现场，不是写作产出地。把写作台笔记写回 Zotero，会让 Zotero 变成写作台的备份副本，破坏它作为「文献库」的单一用途。
2. **能力边界**：本机 Zotero MCP 的写接口只有 `write_note`（只作用于 Zotero 笔记条目）、`write_tag`、`write_metadata`、`write_item`、`trash_item` 与集合增删；**没有任何修改 PDF 批注（comment / 颜色 / 内容）的接口**。想回写批注只能删了重建，位置锚点与阅读器展示都会丢，风险极高。
3. **冲突与可逆**：Zotero 自身多端同步已有冲突处理；写作台再写一笔会制造两套冲突。且写作台数据在 `~/.dsh/writing-desk`，不需要借 Zotero 云备份。
4. **作者资产**：笔记里的「我的判断」往往未定稿，不适合实时暴露到文献库里。

**保留一个显式单向出口：「发布为 Zotero 子笔记」。**

- 对象：仅 Zotero 来源笔记（`source.kind` 为 `zotero-note`，旧 `zotero-annotation` / `zotero` 兼容，且存在 `source.itemKey`）；独立笔记不回写。
- 做法：调用 `write_note` 在来源文献条目下生成子笔记，正文为本笔记的 Zotero HTML 渲染（标题作 `h2`，末尾带「由写作台发布」）；首次 `create`，之后按上次 `noteKey` 走 `update`。
- 映射：笔记记 `zoteroPublished = { noteKey, parentKey, at, contentHash, mode, recreated? }`，`contentHash` 为当前标题 + 正文指纹。
- 重复发布：本地内容未变（`contentHash` 相同）时不调用 Zotero，返回 `same:true`；上次写回的 `noteKey` 在 Zotero 已查不到（被删 / 进回收站）时重新 `create` 并标记 `recreated:true`。发布按「项目 + 笔记」使用跨进程命名锁串行，并发双击 / 重试的第二个请求会等待第一个落盘后再比较指纹并返回 `same`，不会重复 create。已知边界：Zotero `write_note` 成功但本地保存失败时，MCP 没有删除接口，远程可能留下一条孤儿笔记。
- **单向**：写作台始终是该笔记的主版本，不回读 Zotero 侧对已发布子笔记的修改。发布由用户点击触发，发布动作写入同步日志 `note-publish`。
- 永不回写：批注本体、Zotero 子笔记导入后在本地的镜像修改、整理状态、写作标签（除非发布时用户显式勾选「同时写入标签」）。

### 4.3 Zotero 中文献文件变化（附件替换 / 删除 / 移动）

**前提：写作台不托管 Zotero 的 PDF。** 当前所有 Zotero 文件访问都是解析式的（本地文件导入 PDF 转为笔记时，原件仅作为内部附件存储，不参与 Zotero 回链）：打开位置 `zotero://…` 按 key 拼；笔记内嵌截图按 `annotationKey / attachmentKey` 去 `~/Zotero/storage/<att>/image.*` 或 `~/Zotero/cache/library/<key>.png` 现场找；引文与参考文献通过 MCP 实时生成。所以大部分「文件移动」不需要同步动作。

**按需固化**：上述解析式访问仍是默认；只有把某张截图（或带截图的整条笔记）插入正文时，客户端才调 `POST /projects/:pid/zotero-image/materialize` 把那一张原图复制为项目 `files/` 里的图片文件（`zoteroShot.sig = key || 'att:' + att` 去重复用），正文的 `figure` 节点从此引用项目内副本。之后即使 Zotero 原附件被删 / 被替换，已插入正文的截图不受影响（相当于插入当时的快照）；未插入的截图继续走解析式实时路由与缺失占位。

| 情形 | 判定 | 处置 |
| --- | --- | --- |
| 附件仅被重命名 / 存储目录变化（key 不变） | 无感知，按 key 重新解析即可 | 无需动作（天然自愈） |
| 附件被替换（新 `attachmentKey`，旧批注多随之消失） | 打开旧 `open-pdf/attachmentKey` 链接可能失效；截图按 annotationKey 找不到 | ① 打开回退：先核对该条目的当前附件列表（`get_item_details` 可返回附件），`ref.attachmentKeys` 包含批注所在附件即视为健康（多附件不再只看 `pdfKey`），旧 key 不在就改跳 `zotero://select/library/items/<itemKey>` 条目级，并提示「PDF 附件已更换，原批注位置可能失效」；② 来源批注走 4.1 的「来源已删除」；③ 截图缺失时显示占位 + 跳转 Zotero |
| 同一附件内容被改（重新 OCR、加页导致页码偏移；key 不变） | Zotero 不通知；写作台最多能从附件元数据（`dateModified` / 大小，若 MCP 提供则用，否则不做）发现 | 不自动改任何批注页码；文献 / 批注上最多提示「附件可能已变更，请核对页码」；已有截图作为当时快照保留不动；引用校验只卡 cite key，不卡页码 |
| 附件被删（条目还在） | 回链与截图失效 | 条目身份仍在 → 文献不标 missing；只是打开位置降级到条目页；笔记截图显示缺失占位 |
| 条目被移出项目绑定集合（移到别处 / 取消分类） | 本次集合遍历不再返回该 key | **不删 ref、不删引文**：ref 标 `status:'leftProject'` + `leftAt`；文献页「全部文献」仍可见，详情显示「已移出项目集合」说明；引用检查不报错（仍在项目文献池）；移回集合后自动恢复 `active` |
| 条目被移入 Zotero 回收站 / 彻底删除 | 集合遍历不再返回，且 `get_item_details` 也查不到 | ref 标 `status:'missing'`（区分于 leftProject）；引用检查报「文献已不在 Zotero」；章节 `refKeys` 与正文 cite 节点保留，不提供自动清理 / 批量删除入口；文献详情显示「已不在 Zotero」说明，条目在 Zotero 恢复后下次同步自动恢复 `active` |
| 条目在子集合之间移动 | 集合遍历仍返回，`collectionKeys` 变化 | 只更新 `collectionKeys` 与左栏树计数，无副作用 |
| 项目绑定集合被改名 / 移动 / 删除 | `getCollections` 树里找 `collectionKey` | 改名 / 移动 → 更新 `zoteroTree` 名称与路径，不动 ref；集合已删除 → 同步返回明确错误并提示「重新绑定集合」，**不自动清空 refs** |
| 条目被 Zotero 合并去重（旧 key 失效） | 旧 key 查不到，且引用仍指着旧 key | 先按 `missing` 处理；当前不提供单独的手动重新关联入口，记录与引用保留，需人工按原 key 处理或等待 Zotero 侧恢复。Zotero 是否保留 key 重定向需实机核验，不依赖它 |

**并发与选择变更**：文献同步的远程抓取 / 前序核验在写锁外，锁内基于最新 `refs` 重新合并，不覆盖并发同步写入的新文献；若同步期间项目绑定的 Zotero 集合（`libraryID / collectionKey / includeSubcollections`）发生变化，返回 409 `ZOTERO_SELECTION_CHANGED`（「项目 Zotero 集合已变更，请重新同步」），不写回旧选择结果。冲突处置（`keep-local / take-remote / fork-both`）并发重复提交时，锁内重新核对笔记来源状态，已处理过的请求返回 `changed:false, reason:'already-handled'`（接口 200），不会重复创建并存副本。

**一致性检查时机**：文献同步（集合遍历）时顺带产出 diff；「打开条目 / 卡片截图的 zotero:// 链接」时若目标失效再按需回退，不为此批量调 MCP。

### 4.4 Zotero 中文献元信息变化

**结论：书目字段自动跟随 Zotero。** 理由：引文 / 参考文献由 CSL 实时渲染，引用节点只存 key，不存作者年份——所以元数据一更新，全书写、导出、预览自然跟上；这也是学术写作最需要的「改一处，全书对」。

- **跟随字段**（`mapRef` 现有字段）：title、creators、date、publicationTitle / publisher / place、volume、issue、pages、DOI、url、itemType、language、shortTitle、citationKey；以及 abstractNote、tags、collectionKeys。tags / collectionKeys 是**来源标签与范围**，与写作台标签（拆分后的 `tags`）互不覆盖。
- **不跟随**：写作台自有的章节可引 `refKeys`、已引用记录、整理状态、写作标签、未来可能的本地字段覆盖。
- **变更检测**：`syncRefs` 从「整表替换」改为「比较后合并」。refs 增加 `fieldsHash`（mapRef 结果去掉 `collectionKeys` 后哈希；若 `get_collection_items` 的结果带 `version` / `dateModified` 则一并记录，便于快速判断，没有则靠哈希）。同步返回：

  ```json
  {
    "added": 3,
    "metaChanged": [{ "key": "ABCD1234", "title": "…", "fields": ["date", "pages"] }],
    "moved": [{ "key": "…", "from": ["COLL1"], "to": ["COLL2"] }],
    "leftProject": ["…"], "missing": ["…"], "restored": ["…"]
  }
  ```

  现有 `POST /projects/:pid/sync` 的返回字段（`refs` / `count` / `lastSyncAt` / `zoteroTree`）保持兼容，新增 `changes`。
- **影响面**：同步后自动重跑引用检查、刷新导出预览；有元信息变化时文献页顶部出一条可关闭提示「N 条文献信息已更新（查看字段）」，不打断写作；若变化涉及用户已引用文献，列为优先项。
- **本地字段覆盖（P2，可选）**：Zotero 元数据常有错（作者拼写、年份、页码范围）。允许在文献详情里「修正引用字段」，存项目级 `refOverrides[key] = { field: value }`，合并时覆盖优先于 Zotero，并标「本地已修正」；可单字段恢复。默认不启用任何覆盖。
- **冻结（已落地）**：`createSnapshot` 把当时的有效文献表存入版本快照 `snap.refs`（`src/versions.js`）；查看 / 导出历史版本时用冻结表渲染，导出弹窗可选按当前文献库重新渲染，保证已提交版本的参考文献可重现。

---

## 5. 统一机制与数据模型

### 5.1 三方模型（适用于所有 Zotero → 写作台的同步对象）

```
base（上次同步时的源头快照指纹 / 精简内容）
remote（Zotero 现在）
local（写作台现在）

localDirty  = local  ≠ base
remoteMoved = remote ≠ base
```

- 只有 `remoteMoved && !localDirty` 才可直接快进；
- `remoteMoved && localDirty` 一律进冲突，给三选；
- `remote 消失` 一律先留痕，不删；
- 每次 apply 记录前值（同步日志 / 自动快照），支持「撤销上次同步」。

### 5.2 字段变更

> 字段命名与《架构与实现现状》§6 一致；「改造前」保留 2026-12-20 的状态，「现行」为现行持久化字段。

| 位置 | 改造前 | 现行 |
| --- | --- | --- |
| `notes[]`（`source` 之外） | `{kind,itemKey,attachmentKey,annotationId,annotationType,page,color}` | 增 `sourceBase`（`{hash, syncedAt}`，`hash` 为标题 + 正文指纹）；转为独立笔记时把来源移入 `originalSource` 并记 `detachedAt`；发布为 Zotero 子笔记后记 `zoteroPublished` |
| `notes[].edited` | 单向闩锁，写入即真 | 保留兼容读，改为派生 `localDirty`；提供「以 Zotero 为准」「转为独立笔记」「取消手动标记」入口 |
| `notes[].tags` | Zotero 标签与写作标签混用 | 拆 `sourceTags`（Zotero 标签镜像）、`hiddenSourceTags`（写作台删掉的镜像标签）与 `tags`（写作台标签；读取时与未隐藏的镜像标签合并）；旧数据读时把现有 tags 视为两者并集 |
| `refs[]` | 每次同步整体替换 | 增 `fieldsHash`、`status`（`active` / `leftProject` / `missing`）、`leftAt / missingAt`、`lastSeenAt` |
| `project` | `lastSyncAt`、`zoteroTree` | 增 `zoteroSync = { lastRefSyncAt, incremental: { refsVersion, notesVersion } }` |
| 同步日志 | 无 | `sync-log.json`（项目内最近 50 条）：时间、动作、计数、备份位置 |

### 5.3 接口（现行）

| 接口 | 变化 |
| --- | --- |
| `POST /projects/:pid/sync` | 改为比较合并；返回加 `changes`；不回删 missing / leftProject 的 ref |
| `POST /projects/:pid/notes/zotero-sync/check` | 分组加 `conflicts`、`sourceDeleted`、`recovered`，每条带 `localDirty/remoteChanged/lastSyncedAt`；`edited` 兼容保留 |
| `POST /projects/:pid/notes/zotero-sync/apply` | body 支持逐条 `action`：`take-remote`（采用 Zotero）/ `keep-local`（保留我的）/ `fork-both`（并存两条）；`keep-local` 只清「来源有新版」标记不改内容；`fork-both` 新建一条挂同来源 |
| `POST /projects/:pid/notes/:nid/zotero-sync/detach` | 把来源已删除的笔记转为独立笔记（保留 `originalSource` 记录） |
| `POST /projects/:pid/notes/:nid/zotero-publish` | 显式发布为 Zotero 子笔记（`create/update`，先查后写；同项目同笔记命名锁串行，重复 / 并发请求返回 `same`） |
| `PATCH /projects/:pid/refs/:key/override` | 本地字段覆盖（`refOverrides`） |

### 5.4 同步入口与交互口径

- **三个入口（动作分开）**：文献批注页「↻ 同步」只同步文献元信息（`POST /projects/:pid/sync`，弹窗展示字段 diff 与分组计数），同页头「导入批注…」按当前列表范围只对账批注（`annotations/sync/check` → 确认 → apply，不改文献题录），笔记导入中心只保留「挑选 Zotero 笔记…」导入 / 回填 Zotero 子笔记（`zotero-note`）；不再有「全部导入 Zotero 批注」或「导入批注与笔记改动」的子笔记 + 批注混合同步入口。均先看后应用，默认只勾安全项。
- **文献批注右栏（替代旧文献详情入口）**：① 素材「文献批注」中栏选一篇文献后，右栏直接列它的 Zotero 批注：头部显示题名、作者 · 年份、批注数，以及「文献详情」（打开右侧统一详情抽屉，标题 / 作者 / 年份 / 类型 / 出版信息 / DOI / URL / 摘要 / 标签 / 集合路径与「修正引用字段」都收在抽屉里）和「Zotero」（点击时先向本机 Zotero API 核对当前条目 / PDF 附件与 library（个人库 / 群组库前缀），用 `zotero://open-pdf/<library|groups/id>/items/<当前附件 key>` 直接在 Zotero 阅读器中打开，无 PDF 才回退条目页；API 不可用回退本地 `pdfKey`）；工具条有「选择条目」「导入此篇批注 / 读取此篇批注」「清理已删除（N）」。还没生成文献批注记录时点「读取此篇批注」，对这篇文献单独走 `sync/check { itemKeys:[key] }` → 确认后 apply（已删除的旧条目不会自动重建）；同步有文献失败时弹窗保留失败项并提示「导入未全部完成」，不静默丢弃。
- **批注定位与素材 / 正文边界**：①「文献批注」右栏每张批注卡（文字 / 图片 / 手写）都有「在 Zotero 中定位」（`openExternal('annotation', bookId, { annotationId })`），按条目 `attachmentKey` + 页码 + `annotationId` 生成 `zotero://open-pdf/...?page=N&annotation=<id>`，在 Zotero 中打开 PDF 并跳到对应页面与批注位置；来源端已删除的条目禁用定位并标「Zotero 已删除」，清理前仍保留在清单里；「转为笔记 / 打开已提炼的笔记」也在同一张卡上。支持「选择条目」多选 2–20 条「合并为阅读小结」（先预览再新建独立笔记）。① 素材只负责查看、归拢与提炼，不提供把批注直接插入正文的入口；正文引用批注仍从 ③ 章节 / ④ 全稿的引用弹层「从批注」页签插入。
- **触发时机**：均由用户点击触发；不后台轮询、不自动应用、不自动写 Zotero。
- **状态词表**：一致 / 本地已改 / 来源有新版 / 来源已删除 / 已移出项目集合 / 文献已不在 Zotero / 已转为独立笔记 / 已发布到 Zotero。

---

> 设计期基线、分期计划、四个选择与 P0–P2 / 第六 / 第七轮实施记录见 [archive/Zotero数据交换方案-设计背景与实施记录.md](./archive/Zotero数据交换方案-设计背景与实施记录.md)。

## 6. 明确不做

- 默认双向同步、后台自动写 Zotero。
- 回写 PDF 批注（接口不具备，且会破坏阅读锚点）。
- 把 PDF / 附件复制进写作台数据目录（例外：插入正文的截图会按需固化为项目图片文件，见 §3 P2 与 §4.3）。
- 自动删除本地笔记、自动移除正文引文、自动删除 ref。
- 把写作台的整理状态、写作标签、AI 摘要同步到 Zotero 标签。

---
