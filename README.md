# 写作台（dsh-writing-desk）

面向学术写作的 DSH 插件：把 Zotero 文献、批注与笔记、章节大纲、结构化文稿和 AI 辅助放在同一张桌面上。入口在 DSH 左栏「写作台」。

- 四个工作视图：**① 素材 → ② 大纲 → ③ 章节 → ④ 全文**
- 数据保存在本机 `~/.dsh/writing-desk`（可用 `WRITING_DESK_DATA_DIR` 覆盖），并与 Zotero 本机数据协同
- 支持本机自动备份、完整项目备份包、修订历史，以及 Git / GitHub 私有仓库云备份

## 功能

### 项目与 Zotero

- **项目 ↔ Zotero 集合**：新建项目时自动在 Zotero 根目录「写作项目」下创建同名集合（可选包含子集合），也可绑定已有集合；插件不会擅自改动 Zotero 文献内容。
- **资料池（资料页签）**：从绑定集合（含子集合）同步条目，比较合并后保留移出集合 / 已不在 Zotero 的文献并标记状态（`已移出项目集合` / `已不在 Zotero`），同步结果弹窗列出字段级变化与附件变化。
- **只读引用与回源**：资料、批注、Zotero 笔记均可跳转到 Zotero 对应条目 / 深链；Zotero 笔记里的内嵌截图从 `~/Zotero/storage`（或 `~/Zotero/cache/library`）按 key 解析，不复制附件。
- **显式回写**：写作台笔记默认不回写 Zotero；Zotero 来源笔记可手动「发布到 Zotero / 更新 Zotero 子笔记」。文献元信息可在本地做字段覆盖（文字书目字段、作者、类型、标签、摘要），不写回 Zotero。

### 四个工作视图

- **① 素材（笔记｜批注｜资料）**：三个同构三栏页签。
  - **笔记**只放写作者自己的输出（新建笔记、Zotero 独立笔记、文件段落、图片笔记、由批注提炼的笔记）。左栏为「视图（全部 / 收件箱 / 已整理）+ 主题标签 + 来源 / 章节 / 颜色筛选」；中栏为索引卡式清单与「新建 / 导入 / 选择」模式；右栏就地编辑标题、标签与 ProseMirror 正文（550ms 防抖自动保存），支持整理状态、挂到章节、AI「建议挂到…」、插入笔记全文、按需 AI 摘要与 AI 要点（3–5 条，独立字段不覆盖正文）。
  - **批注**是 Zotero 阅读痕迹的只读快照，按文献 / 颜色定位，可「转为笔记」（带入原文引文、来源、页码与「我的判断」空位，并记录来源批注，不重复新建）；点「选择」进入多选模式后，可把 2–20 条批注「合并为阅读小结」（先预览可编辑，确认后新建独立笔记，不改原批注）。
  - **资料**是 Zotero 项目资料池，左栏按集合树（含多级子集合）、类型、Zotero 标签、当前章节可引 / 已引筛选，右栏查看详情、修正引用字段与在 Zotero 中打开。
  - **统一导入面板**：从 Zotero 文献挑选批注 / 笔记、从本机文件整份导入或挑选段落、以及「同步 Zotero 改动…」先看后更新；同步时本地改过的笔记不会被覆盖，出现冲突时可选择保留我的 / 采用 Zotero / 并存两条。
- **② 大纲**：左栏为多级大纲树与投放目标；中栏是连续的大纲规划稿，使用与章节 / 全文相同的 ProseMirror 编辑器，规划正文存 `node.planDoc`，笔记以行内 `note_ref` 链接嵌入；顶栏提供「✦ AI 规划」（预览确认后写入，替换保留笔记链接）、只读「检查大纲」、当前小节「写作设定」与「章节正文」入口；右栏是全书笔记池（搜索、筛选、拖入规划稿或点选挂接）。
- **③ 章节**：左栏为文稿题目 / 副标题与章节大纲，中栏是章节纸面；选中带子章节的上级节点时按大纲先序聚合成连续纸面；右栏为「规划 / 文献 / 注释」三页签：规划复用大纲的 `planDoc`（可拖入笔记链接、原地停靠阅读笔记），文献区可搜索并插入当前引用样式的文献引用，注释卡片可定位正文并编辑。章节标题位于工具栏下方、正文之前，可直接修改。
- **④ 全文**：按大纲顺序把各节汇成连续纸面，每节独立 ProseMirror 实例并按视口懒挂载；右栏为「检查 / 文献 / 注释」，检查页汇总全书字数、目标进度、各节状态与引用检查。

### 富文本与学术写作

- ProseMirror 结构化编辑器（`src/editor/` + `src/shared/rich-text.js`），章节主文档为 `chapters/<章节ID>.json`，`chapters/<章节ID>.md` 仅作派生缓存。
- 工具栏按「文字格式｜学术插入｜编辑工具」三组单行排列：粗体 / 斜体 / 标题 / 引用块 / 列表；注释、引用，以及「插入」菜单（表、图、公式，表与图自动带题注槽位，公式支持行内 / 独立）；查找替换、清除格式、链接。
- 学术对象：多文献夹注（支持前后文字与页码范围 / 定位）、注释及注释内引用（连续同文献自动同上 / ibid.）、交叉引用、图（固定 `figcaption`）、表（紧邻 `table_caption`）、KaTeX 公式；粘贴支持安全富文本、图片、Markdown / Word / Excel 表格；支持 Word / Markdown 标题大纲导入。
- 正文选区浮条提供「注释 / 引用 / 润色 / AI 改写 ▾」；「AI 改写」含更学术、压缩、扩写、加强论证、改善衔接与按要求修订…，章节页与全文页都可使用。Zotero 笔记中的内嵌截图与引文在原文位置内联显示，点击引文直达 Zotero 对应页与批注。
- 文稿级操作统一在章节与全文顶部操作行：保存（`⌘S`）、撤销 / 重做、AI 辅助（③）/ AI 统稿（④）、版本提交；字数与引用检查数显示在底栏。

### AI 辅助

- **③ 章节 AI 浮层**：③ 章节顶栏「✦ AI 辅助」按正文状态给出明确动作——空章为「生成初稿」，已有正文为「从文末续写」为主并保留「重写本章」；浮层内去掉重复的模型下拉（统一右上角选择），显示当前模型名与可展开的「本次参考」（本节规划 / 写作要求 / 前置正文 / 挂接笔记与文献数）；补充要求按章节记忆，切章不串用。
- **先预览再应用**：生成与修订都先进入底部预览面板，显示本次模型、字数变化；修订默认显示词句级差异（红删绿增，可切并排对比），并标出引用标注「保留 / 丢失 / 新增」与不可用引用警告。生成期间若原选段已变化，预览会提前提示并把主按钮退为「插入到光标」，不再等点击应用才报错；预览内可展开「本次参考」完整清单（含仅标题 / 篇幅截断说明）。
- **统一快照与撤销**：替换本章 / 替换选段 / 替换这一段 / 追加 / 插入 / 另存新章在写入前统一保存版本快照，应用后的提示条带「撤销」按钮，一键恢复到应用前快照；修订丢失或引入不可用引用时会再次确认。
- **选区 AI 改写**：章节页与全文页的正文选区浮条保留「润色」，并提供「AI 改写 ▾」预设（更学术 / 压缩 / 扩写 / 加强论证 / 改善衔接 / 按要求修订…）；结果只替换 / 插入所选文字，先预览后应用。
- **检查本节（只读）**：AI 浮层「检查本节」调用 `POST /projects/:pid/chapters/:cid/audit`，列出论证与证据、结构衔接、语言表达、引用、篇幅方面的问题；每条可「定位」到原文，或「生成修改建议」送入修订预览。检查本身不改正文、不建版本。
- **② 大纲 AI 规划**：顶栏「✦ AI 规划」根据本节及下级的写作要求、现有规划、挂接笔记 / 资料生成规划建议——先预览、可修改，确认后选「替换本节规划 / 追加到末尾 / 插入到光标」；替换会保留原有 `note_ref` 与 `noteIds`（不丢笔记挂接），写入前自动建 `before-plan` 快照，成功提示条可撤销。只读「检查大纲」列出空材料、笔记可能挂错、相邻主题重复、规划偏离要求，可定位章节或打开笔记。
- **④ 全文 AI 统稿（只读）**：顶栏「✦ AI 统稿」调用 `POST /projects/:pid/audit`，做结构（空章、目标字数失衡）与引用（未知 / 越界引用键、文献池未引用条目）确定性检查，加上分章局部扫描与跨章一致性（衔接、重复与矛盾、术语与人名、规划完成度）；按类别筛选、定位原句，带原句的问题可「生成修改建议」送入修订预览（作者确认后才写入），检查本身不改正文、不建版本。
- **① 笔记建议挂到…**：笔记详情底部「✦ 建议挂到…」根据笔记与大纲给出 1–3 个候选章节 + 理由；勾选确认后只追加关联（同步 `planDoc` 的 `note_ref` 与 `noteIds`，不改正文、不解除已有挂接），写入前自动建 `before-links` 快照，可撤销。
- **按需 AI 摘要**：约 240 字以上的长笔记（或已有摘要的笔记）可在详情页手动生成 12–24 字卡片摘要，写入独立字段 `aiSummary`，不覆盖正文。
- **AI 设置与审计（P2）**：设置页新增「AI 辅助」页签，可为当前项目固定默认模型（或跟随右上角当前模型），并设置长期学术语气（≤500 字）与术语 / 人名偏好（≤1000 字）；偏好随之后发起的 AI 调用（规划、生成、修订、检查、笔记摘要 / 要点、挂接 / 归类、阅读小结）的系统提示发送，不自动改写任何内容。版本历史支持按「AI」筛选，查看 AI 写入前自动保存的快照。
- **未挂章节笔记批量建议归类（P2）**：素材页「未挂章节」筛选下出现「✦ 建议归类」；AI 根据大纲与笔记给出按章节分组的候选，弹窗可逐条或按章节取消勾选，确认后只追加章节关联（不改正文、不解除已有挂接），写入前自动建 `before-links` 快照，可撤销。
- **笔记 AI 要点（P2）**：正文纯文字约 120 字以上（或已有点要）的笔记，可在详情右上角点「✦」手动提炼 3–5 条要点，保存在独立字段 `aiKeypoints`，不覆盖正文；正文更新后会标「要点待更新」，需手动刷新。
- **批注合并为阅读小结（P2）**：批注页「选择」进入多选模式，勾选 2–20 条批注后可「合并为阅读小结」；先展示只读预览并可修改标题与正文，确认后新建一条独立笔记，不修改或删除原批注。

### 版本与导出

- **保存与版本**：编辑自动保存，`⌘S` 立即落盘，`⇧⌘S` 手动创建版本快照；版本提交汇总整书，历史抽屉支持按来源（提交 / 自动 / AI / 手动）筛选、两版本比对或与当前内容比对、恢复到旧版本（恢复前自动留快照，不删除历史版本）。
- **版本冻结引用**：版本快照冻结当时的引用文献表，后续 Zotero 元信息变化不影响历史版本；导出弹窗可按历史版本导出。
- **导出**：Markdown 与 DOCX（Word），支持 GB/T 7714-2015（顺序编码制）与 APA 7；导出弹窗可选范围（整书 / 当前章节 / 所选章节）、引用样式与历史版本。预览显示章节数、字数与完整 Markdown，并列出引用问题及导出检查提醒（失效交叉引用 / 缺图 / Word 公式为 LaTeX 文本说明），参考文献按范围或快照重新编号。Word 输出真实脚注 / 尾注部件与可点击超链接，单章 / 节选不再重复题名。
- **外部修改回导**：导出的 Markdown / Word 内嵌不可见导出清单（项目、版本、导出时间、格式 / 范围 / 引用样式 / 注释方式、章节锚点 / 书签、图题表题清单、草稿指纹）。在导出弹窗点「导入外部修改…」选择外部改过的 `.md` / `.docx`：预览显示来源元信息、分章状态（有修改 / 未变化）、标题变化、改动段落数与字数变化、注释更新 / 新增数、保留的结构化段落数，以及缺章 / 结构降级等提醒。回导按块合并——**未修改段落保留当前引用、交叉引用、注释锚点等结构化对象**，只有修改 / 新增的段落按导入文本重建（其中的引用会变为导出显示文字）；同时更新导入文件里的注释正文。导出后本地又改过的章节会标出「导出后本地有修改」，必须勾选确认才能应用；应用前自动保存「导入外部修改前」快照，应用后生成新的版本提交并默认同步 Git。导入只更新文件中出现的章节，不删除本地章节；旧文件无导出标记时按章节标题回退匹配并提示。
- **Git 同步**：配置 Git 后，「版本提交」默认立即 `git commit` 并推送到 GitHub 私有仓库；推送失败不回滚版本，界面会提示并在之后自动重试。

### 数据安全与备份

- **防误删**：项目可标记「重要」（首页置顶，删除时必须输入完整项目名）或「归档」（单独分组、默认只读，可一键取消归档）；删除项目 / 笔记 / 资料 / 章节进入回收站可恢复；永久删除单条或清空回收站前自动写入 `backups/pre-purge/` 快照，清空需输入确认文字。
- **修订历史**：笔记、章节草稿 / 富文本 / 批注在保存前自动保留旧版（节流 + 哈希去重 + gzip，存 `.history/`，每笔记 20 份 / 每章节 30 份 / 30 天 / 项目 50MB 上限），可在界面查看并恢复，恢复前强制留档。
- **完整备份包**：`.wdbackup.zip` 带 `manifest.json` v1、逐文件 SHA-256 与可选 `files/` 原件；支持校验、恢复为副本、覆盖恢复（需输入项目名并先写 `backups/pre-restore/`）；手动导出可选口令加密为 `.wdbackup.enc`（scrypt + AES-256-GCM，自动备份与 pre-restore 保持明文 ZIP）。
- **本机自动滚动备份**：有写入变化时自动留存（每项目默认保留最近 24 份 + 14 天每日一份，保留策略在设置页调整；仅文本，不含 `.history`）。
- **Git / GitHub 云备份**：在「设置 → Git / GitHub 云备份」配置；数据目录本身作为 Git 工作区，自动提交并推送到 GitHub 私有仓库（默认最多每 10 分钟一次），支持一键创建私有仓库或连接已有私有仓库；详见下文「配置」。
- **数据状态与健康提醒**：首页齿轮「设置」与「数据与备份」面板可查看数据目录占用、回收站、历史占用、备份包与 Git 状态；本机备份失败、人工校验失败或 GitHub 推送异常时，首页显示可忽略的非阻断提醒细条。

### 常用快捷键

| 快捷键 | 作用 |
| --- | --- |
| `⌘S` / `⇧⌘S` | 立即保存全部修改 / 手动创建版本快照 |
| `⌘1`–`⌘4`（备用 `⌥1`–`⌥4`） | 切换 素材 / 大纲 / 章节 / 全文 |
| `⌥↑` / `⌥↓` | 按纸面单位切换到上一节 / 下一节 |
| `⌘K`（备用 `⌥⌘K`） | 快速跳转（章节 / 笔记 / 文献） |
| `⌘E` | 快速导出 Markdown（有引用问题时先确认） |
| `⇧⌘K` | 在正文插入文献引用 |
| `⌘F` | 编辑器内查找替换 |
| `⌥⌘[` / `⌥⌘]` | 折叠 / 展开左栏 / 右栏（`⇧⌘B` 兼容左栏） |

## 环境要求与安装

- DSH desktop（`package.json` 声明兼容 0.2.0-rc.2+ / 0.2.1-rc.2+ / 0.2.2-rc.1+ / 0.3.0-rc.2+，已在 0.3.0-rc.3 验证），Node.js 22.19+ 或 24+。
- 本机 Zotero 运行中并安装 `zotero-mcp-plugin`（默认 MCP 地址 `http://127.0.0.1:23120/mcp`）；未连接时仍可管理本地项目，但不能同步 Zotero 集合或生成引用。
- 可选：`pdftotext`（poppler）用于 PDF 文本提取；`git` 与 GitHub CLI（`gh`）用于 GitHub 云备份。

插件目录已登记在 `~/.dsh/profiles/desktop/package.json`，副本安装在 `~/.dsh/profiles/desktop/node_modules/dsh-writing-desk`。修改源码后先完全退出 DSH，再同步并重新打开：

```bash
rsync -a --delete --delete-excluded --exclude .git --exclude node_modules ./ ~/.dsh/profiles/desktop/node_modules/dsh-writing-desk/
```

## 配置

### Zotero

- 默认连接 `http://127.0.0.1:23120/mcp`；可用 `WRITING_DESK_ZOTERO_MCP` 覆盖。
- Zotero 笔记截图默认从 `~/Zotero` 读取本地附件；可用 `WRITING_DESK_ZOTERO_DATA_DIR` 指定 Zotero 数据目录（需已开启本地文件同步）。
- PDF 文本提取可设 `PDFTOTEXT_PATH`；设 `WRITING_DESK_DISABLE_PDFTOTEXT=1` 可禁用。

### Git / GitHub 云备份

1. 本机安装 `git` 与 GitHub CLI 并登录：`gh auth login`，再执行 `gh auth setup-git` 让 Git 使用 `gh` 的凭证。
2. 打开写作台右上角齿轮「设置 → Git / GitHub 云备份」。
3. 方式一（推荐）：填仓库名（默认 `writing-desk-data`），点击「创建私有仓库并开启备份」——使用 `gh repo create --private`，创建成功后立即首次提交推送。
4. 方式二：把已有 GitHub 私有仓库地址（`owner/repo` 或 HTTPS / SSH 地址）填入并保存。写作台会核验仓库为私有，公开仓库、带用户名 / 口令的 URL 都会被拒绝；凭证仅由 `gh` / 系统钥匙串保存，不写入设置或日志。若该仓库已有与本地无关的历史，首次推送会被拒绝（不会强制覆盖），换机场景请先按第 7 步 clone 到数据目录。
5. 默认开启「自动推送」与「同步资料原件」（`files/`）；可只做本地提交，或关闭原件纳入 Git。`backups/`、`trash/`、`.history/`、`.sync-backups/` 等运行数据不进入 Git；单个超过 45 MB 的文件会自动跳过并提示。
6. 同步规则：数据写入后自动等待 30 秒，最多每 10 分钟 `commit + push` 一次；版本提交立即触发同步。推送失败不阻断写作，也不回滚版本；远程有新提交时停止推送并提示，**不会强制推送或自动合并**。
7. 换机恢复：在新电脑安装并登录 GitHub CLI 后，把私有仓库 `git clone` 到写作台数据目录（默认 `~/.dsh/writing-desk`，先退出写作台并备份原目录），再启动写作台并在设置页连接同一仓库。

### 本机备份与提醒

设置页含「Git / GitHub 云备份」「本机备份与提醒」「AI 辅助」「外观」四个页签。

设置页「本机备份与提醒」可配置：自动滚动备份开关、手动导出默认包含原件、手动导出默认勾选口令加密（默认关闭）、首页健康提醒开关，以及自动备份保留份数 / 普通项目保留天数 / 重要项目保留天数 / 回收站超期提示天数（默认 0，只提示不自动删除）。

### AI 辅助

设置页「AI 辅助」可配置当前项目的默认模型（留空跟随右上角当前模型）、长期学术语气（≤500 字）与术语 / 人名偏好（≤1000 字）；只影响之后发起的 AI 调用，不在后台自动请求，也不改写任何内容。

### 外观

设置页「外观」（或顶栏「更多 → 外观（纸面主题 / 首行缩进 / 纸纹）…」）可切换纸面主题（跟随宿主 / 暖纸 / 宣纸衬线 / 灯下墨）、正文首行缩进 2 字符与纸纹微噪点；默认宣纸衬线 + 首行缩进 + 纸纹，按项目记住，只影响显示，不改文稿内容，也不影响导出。

## 开发与测试

修改 `src/client/` 或 `src/editor/` 后先构建客户端，不要直接编辑生成的 `client.js` / `client.js.map`：

```bash
node scripts/build-client.mjs     # 拼接 src/shared + src/client + 编辑器 bundle，esbuild 压缩并生成 sourcemap；--no-minify 可输出未压缩版
npm test                          # 构建并运行全部测试（最后运行 host-test，应输出 ALL OK）
```

主要测试脚本（均位于 `scripts/`）：

| 脚本 | 覆盖范围 |
| --- | --- |
| `client-state-test.mjs` | 客户端状态 `S` 分组约束（`data / ui / transient / cache`） |
| `rich-text-test.mjs` / `editor-block-test.mjs` / `academic-test.mjs` | 富文本纯函数、块级对象插入与光标、引用样式与题注导出 |
| `export-roundtrip-test.mjs` | 导出完备性与外部修改回导：DOCX 脚注 / 超链接 / 书签 / 清单结构、导出告警与统计响应头、Markdown / DOCX 往返、结构化引用保留、stale 确认、范围 / 无标记回退 / 跨项目校验 |
| `client-save-queue-test.mjs` | 保存队列串行 / 防抖 / 失败重试 / 按章保存 / 409 冲突 |
| `client-outline-test.mjs` / `client-board-test.mjs` | 大纲树、② 大纲与素材页交互（规划稿、行内笔记链接、批注 / 资料三栏、笔记详情） |
| `client-phase4-test.mjs` / `client-paper-test.mjs` / `client-body-test.mjs` | 导出范围与历史比对、纸面数据层、④ 全文连续视图与右栏检查 |
| `client-budget-test.mjs` / `client-source-locate-test.mjs` / `longtext-test.mjs` | 宽度预算、回到原文定位、长文性能回归 |
| `client-flow-test.mjs` | 端到端客户端流程：四段导航、素材 / 大纲 / 章节 / 全文交互、AI 辅助 P0/P1/P2（预览协议、本节检查、AI 规划 / 检查大纲、AI 统稿、建议挂到…、AI 设置、版本历史 AI 筛选、批量建议归类、笔记要点、批注合并阅读小结及快照撤销）、Zotero 同步面板、版本与导出（含预览章节数 / 字数、回导预览 / stale 确认 / 应用）、设置页与 Git 云备份、修订历史 / 加密备份 / 健康提醒 |
| `file-sources-test.mjs` / `zotero-adopt-test.mjs` | Word / Markdown 切块候选与旧数据迁移 / Zotero 采纳 |
| `host-test.mjs` | 服务端 HTTP 全流程：存储与保存协议、Zotero 同步与数据交换、富文本 / 导出、回收站与备份恢复、修订历史、Git / GitHub 备份（本地裸仓库与假 `gh` 模拟，不访问真实 GitHub）、AI 辅助 P0/P1/P2 接口（规划 / 大纲检查 / 全文统稿 / 笔记挂接建议 / 项目 AI 偏好注入 / 笔记要点 / 批量建议归类 / 阅读小结及只读与校验规则） |

- 测试使用独立临时目录（`/tmp/wd-test-data` 等），**不要改动真实数据目录 `~/.dsh/writing-desk`**；手工验证可用 `WRITING_DESK_DATA_DIR=/tmp/wd-dev-data`。
- 常用开关：`WRITING_DESK_DISABLE_OPEN=1`（测试中不调用系统打开）、`WRITING_DESK_DISABLE_PDFTOTEXT=1`；Git 备份可执行文件可用 `WRITING_DESK_GIT_BIN` / `WRITING_DESK_GH_BIN` 覆盖，`WRITING_DESK_GIT_ALLOW_LOCAL=1` 与 `WRITING_DESK_GIT_LOCAL_REMOTE_DIR` 仅用于测试模拟本地远程仓库。

## 开发约定

- **仓库与分支**：远程 `https://github.com/CLnum42/dsh-writing-desk`（私有），主分支 `main`；改动完成、测试通过后同步安装副本并提交推送。
- **客户端构建**：`src/client/*.js` 拼接后共用一个函数作用域，模块级 `const / let / function` 不要遮蔽全局名（如 `CSS`、`JSON`、`document`、`window`），样式常量名为 `STYLE_SHEET`。
- **后端边界**：`index.js` 只做装配；新接口加到 `src/api/` 对应领域模块并在 `src/router.js` 登记。写项目数据一律走 `store.withProject(id, fn)` 串行队列并调用存储方法，读改写必须入队；耗时的 LLM / Zotero / 导出调用放在队列外。服务端与客户端共用的纯函数放 `src/shared/`。
- **客户端状态与局部刷新**：状态只放 `S.data` / `S.ui` / `S.transient` / `S.cache` 四组，`client-state-test.mjs` 会检查字段登记。带 `data-region` 的分区用 `refreshRegion(s)` / `refreshRegions()` 就地重绘；章节变化统一走 `refreshChapterView()`；整树 `render()` 只用于模式 / 项目 / 抽屉等结构性切换。界面偏好只记用户显式操作，自动收起不写偏好。
- **保存协议**：`outline.json` 只存结构与派生元数据，章节正文主文档是 `chapters/<章节ID>.json`；结构保存用结构-only `PUT /outline`（`baseRevision`），正文 / 注释保存分别走章节 `doc` / `draft` / `comments` 接口（带 `baseHash`，冲突 409），均不递增 `outlineRevision`。凡用服务端返回的大纲整体替换 `S.data.outline` 后必须调用 `markOutlineSynced()`。笔记保存带 `baseUpdatedAt`（冲突 409 `NOTE_CONFLICT`）。修改持久化格式须兼容旧数据或自动迁移。
- **文件类型**：`inferMime` 以扩展名映射为准；`fileRaw` 只对内联白名单类型原样返回并带 `X-Content-Type-Options: nosniff`，SVG / HTML 等降级为附件下载；新增类型同步维护 `src/files.js` 的 `INLINE_SAFE_BASES` / `MIME_BY_EXT`。
- **环境变量**：常规开关集中在 `src/config.js`（Zotero MCP 地址、Zotero 数据目录、pdftotext、系统打开开关）；Git / GitHub 备份的可执行文件路径与测试接缝在 `src/git-backup.js`。
- **测试与数据保护**：改动客户端后先构建再跑 `npm test`；自动化测试只用临时数据目录，真实目录 `~/.dsh/writing-desk` 不允许写入或清理。新后端功能在 `host-test.mjs` 补断言，新交互在对应客户端测试补断言。
- **安装生效**：测试通过后先完全退出 DSH，用带 excludes 的 `rsync` 同步到安装副本，再重新打开应用（仅刷新页面不会加载新代码）。

## 目录结构

- `index.js`：DSH 插件入口，装配存储、Zotero 客户端、路由与 `/api/writing-desk`。
- `src/router.js`：模块级路由表与统一分发 / 错误处理。
- `src/store.js`：本地存储、项目级写队列、原子写与损坏隔离、同步前备份、写后钩子。
- `src/api/`：接口处理器——`shared.js`、`meta.js`（健康检查 / 项目 / 文献同步 / KaTeX 样式）、`notes.js`、`files.js`、`outline.js`、`versions.js`、`trash.js`、`data.js`（数据状态 / 备份设置 / 健康检查）、`git.js`（Git / GitHub 云备份）、`history.js`（修订历史）。
- 服务模块：`src/trash.js`（回收站）、`src/versions.js`（版本快照与冻结引用）、`src/backup.js`（备份包 / 自动滚动 / 加密 / 健康检查）、`src/git-backup.js`（Git 仓库 / GitHub 私有仓库 / 自动提交推送）、`src/history.js`（本地自动修订历史）、`src/zotero.js`（MCP 客户端）、`src/zotero-sync.js`（文献 / 笔记同步与冲突处理）、`src/zotero-html.js` / `src/zotero-media.js`（Zotero 笔记 HTML 与内嵌媒体解析）、`src/open.js`（打开 Zotero / 本地应用与外部修改回读）、`src/file-sources.js`（文件切块候选）、`src/note-merge.js` / `src/note-rank.js` / `src/note-order.js`、`src/legacy-topics.js`、`src/outline.js`、`src/files.js`、`src/citations.js`、`src/academic.js`、`src/docx.js`、`src/export-roundtrip.js`（导出清单 / Markdown & DOCX 回导解析 / 基线规范化 / 逐块合并）、`src/export-import.js`（回导预览与应用）、`src/llm.js`、`src/prompts.js`、`src/util.js`、`src/http.js`、`src/config.js`、`src/sse.js`。
- `src/shared/`：服务端与客户端共用的纯函数（`outline-core.js`、`rich-text.js`、`paste-format.js`、`citations-format.js`、`zotero-note-inline.js`、`ref-override.js`），构建时拼入 `client.js`。
- `src/editor/`：ProseMirror 编辑器源码（`schema.js`、`index.js`、`paste.js`、`caption-edit.js`），由 `scripts/editor-bundle.mjs` 打包后内嵌进 `client.js`。
- `src/client/`：客户端源码（按文件名序号拼接）：常量与样式表 `01*`、基础与状态 `02–07`、项目 / 笔记 / 打开 / 导入 / 文献 / 大纲 / 素材 / AI / 版本 / 导出 / 回收站 / 设置 `08–18b`、渲染层 `19*`、快捷键与快速跳转 `20b` / `20c`、挂载与宿主入口 `21*` / `22*`。
- `src/assets/katex.css`：自包含 KaTeX 样式（由 `scripts/build-katex-css.mjs` 生成），客户端首次出现公式节点时按需加载。
- `scripts/`：构建脚本、测试脚本与一次性数据修复脚本 `repair-truncated-notes.mjs`。
- `client.js` / `client.js.map`：构建产物；`cordis.patch.yml`：向宿主 profile 注入插件行。
- `docs/`：文档索引见 [docs/README.md](./docs/README.md)。

## 文档

- [docs/README.md](./docs/README.md)：文档索引与维护约定
- [docs/架构与实现现状.md](./docs/架构与实现现状.md)：现行架构与实现总览
- [docs/数据保存与安全方案.md](./docs/数据保存与安全方案.md)：防误删、备份、修订历史与 Git 云备份
- [docs/Zotero数据交换方案.md](./docs/Zotero数据交换方案.md)：写作台 ↔ Zotero 数据交换原则与实现
- [docs/富文本改造方案.md](./docs/富文本改造方案.md)：富文本 Schema、存储协议与实施记录
- [docs/笔记页重构方案.md](./docs/笔记页重构方案.md)：① 素材页重构设计与落地
- [docs/AI辅助功能方案.md](./docs/AI辅助功能方案.md)：四视图 AI 辅助入口、预览协议、分期实施与 P0–P2 落地摘要
- [docs/UI优化方案.md](./docs/UI优化方案.md)：UI / 交互设计诊断与分期改造记录
