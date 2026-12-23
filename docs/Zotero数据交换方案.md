# 写作台 ↔ Zotero 数据交换方案

> 状态：**现行专题文档**（最后更新 2026-12-22）。本文回答四个问题——Zotero 端已同步笔记有更新怎么办、写作台笔记改动要不要回写 Zotero、文献文件变化（变更 / 删除 / 移动）怎么办、文献元信息变化要不要同步——并给出数据主权原则与数据模型。§1–§5 为现行有效原则与数据模型，§6–§10 保留设计期基线与落地记录，仅作背景；现行实现总览见 [架构与实现现状.md](./架构与实现现状.md) §6。

## 0. 结论速览

| 问题 | 结论 | 一句话理由 |
| --- | --- | --- |
| Zotero 里已同步的批注 / 笔记有更新 | **拉取、先看后更新、三方判断**：本地没改过 → 可直接更新（提示 N 条有更新）；本地改过 → 本地优先、不覆盖，只标「来源有新版本」；两边都改 → 冲突，三选（保留我的 / 采用 Zotero / 并存两条）；Zotero 里删了 → 不自动删，标「来源已删除」 | 阅读痕迹是 Zotero 的，但作者在写作台里的加工是作者资产，机器不能替他扔 |
| 写作台里笔记改了，要不要同步回 Zotero | **默认不回写**。批注永不回写；笔记只提供显式单向动作「发布为 Zotero 子笔记」（新建子笔记，记映射，不覆盖原批注，不自动触发） | 写作台是写作现场，Zotero 是阅读与文献现场；双向同步会制造双重写冲突，且 MCP 没有改批注的写接口 |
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
| 阅读批注（高亮 / 下划线 / 文本框、颜色、页码、位置、comment、标签） | **Zotero** | 导入后的**快照**（批注页签，只读） | Zotero → 写作台，快照 + 可更新 |
| Zotero 条目的子笔记（`zotero-note`） | **Zotero** | 导入后成为一条笔记的快照 | 同上；另有可选「发布」写回 |
| 写作者笔记（新建、由批注提炼、合并同页、自己的判断） | **写作台** | 主数据 | 不回写（默认） |
| 整理状态 `processedAt`、写作主题标签、AI 摘要、章节关联、笔记顺序 | **写作台** | 主数据 | 不出写作台 |
| 大纲、规划稿、章节草稿、注释卡片、版本快照 | **写作台** | 主数据 | 不出写作台 |
| 正文中的引用（`citation` 节点，按 citationKey 指回条目） | **写作台**保存「引用谁、引在哪」；**Zotero** 提供 CSL 渲染 | 权威在写作台，渲染现场向 Zotero 要 | 写作台 → Zotero 只读调用 `get_citation` |
| 项目绑定集合及子树 | **Zotero** | 项目范围与来源血缘（`zoteroTree`） | Zotero → 写作台 |

由此得到的边界：**Zotero 的归 Zotero，写作台的归写作台；跨边界默认只读；任何跨边界写操作必须是用户显式动作、可撤销、且只做「新增」不做「覆盖删除」。**

---

## 2. 学术研究与写作的六个特征（设计依据）

1. **阅读是长期、反复、会修改的。** 一篇文献可能读几周：先高亮，后改颜色，补评论，删掉误标，换更好的版本 PDF。写作台里的批注快照只是「当时读到的那一眼」，必然落后于 Zotero。
2. **写作是解释而不是抄录。** 从批注到笔记有一步「提炼」（现有「转为笔记」）：之后笔记里是写作者自己的判断、结构、措辞和章节归属。它一旦经过作者加工，就与 Zotero 原批注分家，Zotero 那边再怎么改，也不应把它改回去。
3. **参考文献是硬约束，元数据会持续被修正。** 作者名拼写、出版年、期刊卷期页、DOI 在写作全程都可能被更正；参考文献样式（GB/T 7714、APA 7）由 Zotero CSL 现场渲染。引用若固化成当时抓到的副本，交稿时参考文献就会错。
4. **已提交版本必须可重现。** 期刊送审、答辩稿、投稿版一旦定稿，参考文献表不能因为三个月后 Zotero 里改了一条元数据而变样。
5. **Zotero 库是长期、多端同步的资产；写作台是单机项目。** Zotero 自己已有同步与冲突机制；写作台若成为第二个写者，会产生二重冲突并可能污染用户最宝贵的文献库。
6. **项目范围 ≠ 阅读范围。** 写作者会整理集合（「已读归档」「待读」「综述用」），条目会被移出项目绑定集合，但论文里可能还要引它。「移出集合」不等于「删掉文献」。

---

## 3. 设计原则

- **P1 分域主权（单写者）**：每个字段只有一个写者。书目元数据、附件、批注、Zotero 子笔记归 Zotero；作者的笔记、标签、整理状态、大纲、草稿、引用位置归写作台。**默认 Zotero 对写作台只读。**
- **P2 投影不复制，身份用 key**：元数据是可刷新的投影；PDF 不搬不拷；引用、回链、截图默认按 `itemKey / attachmentKey / annotationId` 解析式定位，不按路径记忆。**唯一例外（批次 11）**：把截图（或带截图的整条笔记）插入正文时，才按需把这一张原图复制进项目文件库（`kind:'image'`，附 `zoteroShot: { sig, key, att, page, itemKey }`），正文此后引用项目内副本、离线可用；查看笔记仍走实时路由，不批量复制。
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
- **新增批注不自动入库**：只进「导入」候选，显示新条数，由用户挑选导入，避免每次同步把清单灌满。
- **合并同页的笔记**（`annotationIds` 多条）：结构化产物，永久按「只检查、不覆盖」处理。

### 4.2 写作台笔记修改后要不要同步回 Zotero

**结论：默认不回写。**

理由按优先级：

1. **分域**：Zotero 是文献与阅读现场，不是写作产出地。把写作台笔记写回 Zotero，会让 Zotero 变成写作台的备份副本，破坏它作为「文献库」的单一用途。
2. **能力边界**：本机 Zotero MCP 的写接口只有 `write_note`（只作用于 Zotero 笔记条目）、`write_tag`、`write_metadata`、`write_item`、`trash_item` 与集合增删；**没有任何修改 PDF 批注（comment / 颜色 / 内容）的接口**。想回写批注只能删了重建，位置锚点与阅读器展示都会丢，风险极高。
3. **冲突与可逆**：Zotero 自身多端同步已有冲突处理；写作台再写一笔会制造两套冲突。且写作台数据在 `~/.dsh/writing-desk`，不需要借 Zotero 云备份。
4. **作者资产**：笔记里的「我的判断」往往未定稿，不适合实时暴露到文献库里。

**保留一个显式单向出口：「发布为 Zotero 子笔记」（P2，可选）。**

- 对象：写作台里的任意笔记（原创或由批注提炼后的成品）。
- 做法：调用 `write_note` 在来源文献条目下 `create` 一条子笔记，首行带固定标识（如「〔写作台〕<标题>」），写入本笔记正文的纯文本 / Markdown 渲染；没有来源文献的笔记可发布为独立笔记。
- 映射：笔记上记 `published = { noteKey, itemKey, publishedHash, publishedAt }`。
- 再次发布：Zotero 侧该子笔记仍在、内容哈希仍等于 `publishedHash` → `update` 覆盖；Zotero 侧被改过 → 不覆盖，提示「Zotero 副本已被修改」，二选（另存为新子笔记 / 以写作台为准覆盖）；Zotero 副本被删 → 标「副本已删除」，可重新发布。
- **单向**：写作台始终是该笔记的主版本；Zotero 对已发布子笔记的修改不回拉（只提示被改过）。发布前弹确认，发布后 toast 可跳转。
- 永不回写：批注本体、Zotero 子笔记导入后在本地的镜像修改、整理状态、写作标签（除非发布时用户显式勾选「同时写入标签」）。

### 4.3 Zotero 中文献文件变化（附件替换 / 删除 / 移动）

**前提：写作台不托管 Zotero 的 PDF。** 当前所有 Zotero 文件访问都是解析式的（本地文件导入 PDF 转为笔记时，原件仅作为内部附件存储，不参与 Zotero 回链）：打开位置 `zotero://…` 按 key 拼；笔记内嵌截图按 `annotationKey / attachmentKey` 去 `~/Zotero/storage/<att>/image.*` 或 `~/Zotero/cache/library/<key>.png` 现场找；引文与参考文献通过 MCP 实时生成。所以大部分「文件移动」不需要同步动作。

**按需固化（批次 11）**：上述解析式访问仍是默认；只有把某张截图（或带截图的整条笔记）插入正文时，客户端才调 `POST /projects/:pid/zotero-image/materialize` 把那一张原图复制为项目 `files/` 里的图片文件（`zoteroShot.sig = key || 'att:' + att` 去重复用），正文的 `figure` 节点从此引用项目内副本。之后即使 Zotero 原附件被删 / 被替换，已插入正文的截图不受影响（相当于插入当时的快照）；未插入的截图继续走解析式实时路由与缺失占位。

| 情形 | 判定 | 处置 |
| --- | --- | --- |
| 附件仅被重命名 / 存储目录变化（key 不变） | 无感知，按 key 重新解析即可 | 无需动作（天然自愈） |
| 附件被替换（新 `attachmentKey`，旧批注多随之消失） | 打开旧 `open-pdf/attachmentKey` 链接可能失效；截图按 annotationKey 找不到 | ① 打开回退：先核对该条目的当前附件列表（`get_item_details` 可返回附件），旧 key 不在就改跳 `zotero://select/library/items/<itemKey>` 条目级，并提示「PDF 附件已更换，原批注位置可能失效」；② 来源批注走 4.1 的「来源已删除」；③ 截图缺失时显示占位 + 跳转 Zotero |
| 同一附件内容被改（重新 OCR、加页导致页码偏移；key 不变） | Zotero 不通知；写作台最多能从附件元数据（`dateModified` / 大小，若 MCP 提供则用，否则不做）发现 | 不自动改任何批注页码；文献 / 批注上最多提示「附件可能已变更，请核对页码」；已有截图作为当时快照保留不动；引用校验只卡 cite key，不卡页码 |
| 附件被删（条目还在） | 回链与截图失效 | 条目身份仍在 → 文献不标 missing；只是打开位置降级到条目页；笔记截图显示缺失占位 |
| 条目被移出项目绑定集合（移到别处 / 取消分类） | 本次集合遍历不再返回该 key | **不删 ref、不删引文**：ref 标 `status:'leftProject'` + `leftAt`；文献页「全部文献」仍可见，详情显示「已移出项目集合」说明；引用检查不报错（仍在项目文献池）；移回集合后自动恢复 `active` |
| 条目被移入 Zotero 回收站 / 彻底删除 | 集合遍历不再返回，且 `get_item_details` 也查不到 | ref 标 `status:'missing'`（区分于 leftProject）；引用检查报「文献已不在 Zotero」；章节 `refKeys` 与正文 cite 节点保留，不提供自动清理 / 批量删除入口；文献详情显示「已不在 Zotero」说明，条目在 Zotero 恢复后下次同步自动恢复 `active` |
| 条目在子集合之间移动 | 集合遍历仍返回，`collectionKeys` 变化 | 只更新 `collectionKeys` 与左栏树计数，无副作用 |
| 项目绑定集合被改名 / 移动 / 删除 | `getCollections` 树里找 `collectionKey` | 改名 / 移动 → 更新 `zoteroTree` 名称与路径，不动 ref；集合已删除 → 同步返回明确错误并提示「重新绑定集合」，**不自动清空 refs** |
| 条目被 Zotero 合并去重（旧 key 失效） | 旧 key 查不到，且引用仍指着旧 key | 先按 `missing` 处理；当前不提供单独的手动重新关联入口，记录与引用保留，需人工按原 key 处理或等待 Zotero 侧恢复。Zotero 是否保留 key 重定向需实机核验，不依赖它 |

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
- **冻结（P1）**：`createSnapshot` 时把当前被引文献的 `mapRef` 精简表一并存入版本（`refsSnapshot`），查看 / 导出历史版本时用冻结表渲染，保证已提交版本的参考文献可重现；导出弹窗提供「按当前文献库重新渲染」。当前快照只含章节，需补这一层。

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

> 下表「方案」列已按落地命名校正（与《架构与实现现状》§6 一致）；「现在」列保留 2026-12-20 改造前的状态。

| 位置 | 现在 | 方案 |
| --- | --- | --- |
| `notes[]`（`source` 之外） | `{kind,itemKey,attachmentKey,annotationId,annotationType,page,color}` | 增 `sourceBase`（`{hash, syncedAt}`，`hash` 为标题 + 正文指纹）；转为独立笔记时把来源移入 `originalSource` 并记 `detachedAt`；发布为 Zotero 子笔记后记 `zoteroPublished` |
| `notes[].edited` | 单向闩锁，写入即真 | 保留兼容读，改为派生 `localDirty`；提供「以 Zotero 为准」「转为独立笔记」「取消手动标记」入口 |
| `notes[].tags` | Zotero 标签与写作标签混用 | 拆 `sourceTags`（Zotero 标签镜像）、`hiddenSourceTags`（写作台删掉的镜像标签）与 `tags`（写作台标签；读取时与未隐藏的镜像标签合并）；旧数据读时把现有 tags 视为两者并集 |
| `refs[]` | 每次同步整体替换 | 增 `fieldsHash`、`status`（`active` / `leftProject` / `missing`）、`leftAt / missingAt`、`lastSeenAt` |
| `project` | `lastSyncAt`、`zoteroTree` | 增 `zoteroSync = { lastRefSyncAt, incremental: { refsVersion, notesVersion } }` |
| 同步日志 | 无 | `sync-log.json`（项目内最近 50 条）：时间、动作、计数、备份位置 |

### 5.3 接口（新增 / 调整，均不动现有成功路径）

| 接口 | 变化 |
| --- | --- |
| `POST /projects/:pid/sync` | 改为比较合并；返回加 `changes`；不回删 missing / leftProject 的 ref |
| `POST /projects/:pid/notes/zotero-sync/check` | 分组加 `conflicts`、`sourceDeleted`、`recovered`，每条带 `localDirty/remoteChanged/lastSyncedAt`；`edited` 兼容保留 |
| `POST /projects/:pid/notes/zotero-sync/apply` | body 支持逐条 `action`：`take-remote`（采用 Zotero）/ `keep-local`（保留我的）/ `fork-both`（并存两条）；`keep-local` 只清「来源有新版」标记不改内容；`fork-both` 新建一条挂同来源 |
| `POST /projects/:pid/notes/:nid/zotero-sync/detach` | 新增：把来源已删除的笔记转为独立笔记（保留 `originalSource` 记录） |
| `POST /projects/:pid/notes/:nid/zotero-publish`（P2） | 新增：显式发布为 Zotero 子笔记（`create/update`，先查后写） |
| `PATCH /projects/:pid/refs/:key/override`（P2） | 新增：本地字段覆盖 |

### 5.4 同步入口与交互口径

- **两个入口（动作分开）**：文献页「同步」只同步文献元信息（`POST /projects/:pid/sync`，弹窗展示字段 diff 与分组计数）；导入中心「同步批注与笔记改动…」只检查并回填已导入的批注 / 笔记（不改文献题录），分「有改动 / 你手动改过 / 在 Zotero 里已找不到」三组。两组均先看后应用，默认只勾安全项。
- **触发时机**：均由用户点击触发；不后台轮询、不自动应用、不自动写 Zotero。
- **状态词表**：一致 / 本地已改 / 来源有新版 / 来源已删除 / 已移出项目集合 / 文献已不在 Zotero / 已转为独立笔记 / 已发布到 Zotero。

---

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
