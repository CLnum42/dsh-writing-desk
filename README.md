# 写作台（dsh-writing-desk）

面向学术写作的 DSH 插件：把 Zotero 文献、笔记资料、章节大纲和 AI 初稿放在同一张桌面上。入口在左栏「写作台」。

> **当前状态（2026-12-19）**：正文与笔记编辑面已升级为 ProseMirror 结构化富文本（`src/editor/` + `src/shared/rich-text.js`）：多文献夹注（支持引用前后文字与页码范围 / 定位，点击引用卡片编辑预览；APA 写在圆括号内、GB/T 紧跟方括号，前缀保留末尾空格防止预览/正文粘连）、注释卡片内引用（连续同文献自动“同上/ibid.”）、文献/注释卡片、公式、图片与表格粘贴及自动题注槽位（点击图题/表题原位编辑）、编辑器查找替换（⌘F）。卡片式编辑器工具栏收敛为「文字格式｜学术插入｜编辑工具」三组单行排列；文稿级的保存 / 撤销键入 / 重做键入上移到章节与全文共用的顶部操作行（`buildDocTopbar`）：最左依次是纯图标保存（悬停「立即保存全部修改（⌘S）」，点击后短暂显示绿色 ✓）与撤销 / 重做（按当前编辑器历史可用性启用或禁用，采用更清晰的圆角回退箭头图标），中间不显示提交状态提示，最右统一为「✦ AI 辅助」与黑色主按钮「版本提交」（带 ✓ 图标；无修改时按钮显示「版本已提交」并禁用）；字数与引用检查数统一移到编辑框底部状态栏（`buildEditorFoot`：左侧字数 / 目标进度，右侧「⚠ N 处引用需检查」，点击查看引用检查），不再在全文顶栏重复显示。文字格式保留 B / I / H2 / H3 / 引用块 / 无序列表 / 有序列表；学术插入保留「注释 / 引用」主操作，并把表、图、公式按此顺序统一收进一个「插入」图标菜单（图和表只提供带自动题注的插入，不再单独提供「仅插入图题占位 / 插入表题」，公式保留行内 / 独立两种选择；光标在表格内时插入菜单追加当前表格增删行列操作）；编辑工具保留查找 / 清除格式 / 更多（链接能力归入更多菜单）。所有表格经 `normalizeRichDoc` 自动绑定紧邻的 `table_caption` 槽位（已有题注不重复添加），所有 `figure` 由 schema 固定输出 `figcaption`。**2026-12-19 题目与编辑框统一**：① 章节大纲顶部新增独立「论文或专著题目 / 副标题」题目框（创建项目默认显示项目名称，写作者可自由修改，改动只存 `docTitle`，不回写项目名称；导出仍优先用该题名）；② ③ 章节与 ④ 全文编辑框保持一致——编辑区上方不再放题目和固定章节标题，章节标题移入编辑框内部（工具栏下方、正文上方），可直接编辑并随正文一起滚动，编辑操作按钮位于编辑框最顶部。**注释清理**：在正文中删除注释标记 `[^n]` 后，对应的注释内容会从章节 `comments` 与右栏卡片中同步移除（不再保留「正文标记已移除」孤注）；打开旧项目时也会自动清理历史遗留的无标记注释。章节富文本主文档存 `chapters/<章节ID>.json`，`chapters/<章节ID>.md` 保留为派生缓存；方案与落地差异见 `docs/富文本改造方案.md`。**2026-12-19 交互修正**：章节编辑区上方不再显示「章 / 节」路径提示；顶栏提交按钮统一为「版本提交 / 版本已提交」并移除「有修改」状态提示；右侧文献拖入正文按当前 citation style 生成结构化引用胶囊（旧文本 `[[cite:key]]` 加载时自动迁移），笔记拖入正文只写入纯文字段落（旧 `> 【摘录 · …】` 标题与引用前缀加载时自动清理）；工具栏插入表格后自动在表后补空段落，表格下方可直接点击续写；工具栏「插入」等下拉菜单再次点击同一按钮即收起；查找条同样支持再次点击查找按钮关闭并恢复正文焦点，按钮高亮同步开关状态；「更多」「引用」按钮同步展开状态。 **笔记卡片内容优先（2026-12-19）**：所有页面的笔记卡片（①笔记清单、②整理页卡片与右栏池、③章节右栏资料、关联笔记弹窗、速读/停靠头部、笔记详情）统一以内容为主行（用户标题 > AI 摘要 > 正文首句），文献名/文件名及页码段号降为次要来源行；Zotero 批注有评论时评论优先、文件段落正文优先、图片笔记保留缩略/占位优先。AI 摘要按需生成：短笔记与单段文件笔记不调用 AI，仅约 240 字以上长笔记在详情页提供「生成 AI 摘要 / 刷新 AI 摘要」按钮（`POST /projects/:pid/notes/:id/summary`），摘要单独存储于 `aiSummary`（含 `baseUpdatedAt`）、不覆盖正文，并在卡片上显示「AI 摘要 / 摘要待更新」徽标。
>
> **四段工作流（2026-12-18；P6 起顶栏文案为 笔记 → 大纲 → 章节 → 全文）**：原设计稿里的 ① 资料库 → ② 整理 → ③ 整合 → ④ 正文 已全部落地（三级大纲语义与材料继承、整合同屏、核心观点、正文连续视图、顶栏四段；旧 inbox 三态已并入 ① 左栏分类目录）；P6 把界面文案改成现在更直白的 笔记 / 大纲 / 章节 / 全文，四段状态仍由 `mode` + `noteView` 派生。**2026-12-19 UI 层级改版**：顶栏导航只保留序号与名称（数量细节在悬停提示里）、① 子栏改成「笔记｜引用」分段、② 中栏分「内容规划 / 参考笔记」、③ / ④ 右栏统一为「资料 + 本节 / 全书」、历史抽屉与菜单互斥、导出弹窗精简、恢复 AI 辅助浮层 / 选区浮条 / AI 排序 / 本章设定 / 核心观点（随后 ② 大纲中栏改为连续规划稿，AI 排序 / 核心观点在 ② 不再有入口）；快捷键补充 ⌥1–⌥4（备用切段）、⌥⌘[ / ⌥⌘]（折叠栏）。记录见 `docs/archive/四段工作流改版设计稿.md` §15，现行总览见 `docs/架构与实现现状.md`。
>
> **历史状态**：写作界面改版 P0–P3 与「笔记采纳与整理」P0–P3 已落地；文件来源 / 回源 / Zotero 改动同步 / 同页合并 / AI 相关性排序等功能保留。① 笔记页签为「笔记」+ 次级「引用」，② 大纲当时为「左大纲 / 中内容规划·参考笔记 / 右全部笔记（·全书）」三栏（2026-12-19 晚已改为「左大纲 / 中连续规划稿 / 右全部笔记」），章节挂接走显式「挂到章节…」菜单。`docs/archive/写作界面改版设计稿.md` 与 `docs/archive/章节为中心改造方案.md` 均为历史设计文档，现行入口与交互以本 README、`docs/架构与实现现状.md` 与 `docs/富文本改造方案.md` 为准。

## 功能

- **项目 ↔ Zotero 集合一一对应**：新建项目时自动在 Zotero 根目录「写作项目」下建立同名子集合（可选包含子集合中的文献），也可绑定已有集合；插件只在新建项目时创建集合，不改动 Zotero 中的文献内容。
- **文献池**：从 Zotero 集合（含子集合）同步条目，随时手动重新同步；文献详情可一键「在 Zotero 中打开」（`zotero://select/library/items/<key>`）。
- **笔记与候选池**：笔记分两层——**候选池**（Zotero 批注 / 独立笔记、上传的 Word / Markdown / 纯文本切块，只在挑选时现抓现切、不落盘）与**项目笔记**（采纳进来、可挂到章节作材料）。① 笔记页采用**左中右三栏**：左栏分类目录（状态：全部笔记 / 待分拣 / 已挂章节 + 候选池入口；主题标签直接复用 `note.tags`，含「未标主题」与计数；章节归属按大纲列出章节 + 未挂章节；类型；出现多色时显示颜色）每次只选一个主分类、再点取消，宽屏可折叠左栏，窄窗口自动收起为抽屉；中栏是笔记清单（当前范围 / 条数 / 清除筛选、搜索 / 排序、新建 / 导入 / 挑选批注 / 更多、批量操作条），「全部笔记」按来源文献分组（颜色整理入口按颜色分组），选中任一主分类后自动平铺；右栏是阅读 / 编辑区，未选笔记时显示空状态。批量操作条支持「打标签…」：给所选笔记批量追加或替换标签（只改 `tags`，不覆盖标题与正文，可点选项目已有标签）。笔记卡片统一「内容优先、来源次要」；支持关键词与「退回候选池」（Zotero / 文件来源笔记移出项目并解除章节关联，以后可重新采纳；本地笔记跳过并说明）。「挑选批注…」面板可按范围 / 颜色 / 类型 / 关键词筛选，整组或单条勾选、右侧预览、已导入默认隐藏；文件来源用笔记页（① 笔记工具栏与 ② 大纲右栏都有）的**「导入笔记」**：从本机选 Word（.docx）/ Markdown / 纯文本文件（支持多选）→ 每份转成一条完整的独立 Markdown 笔记（Word 转为 Markdown，不切段挑选；笔记行带「导入文档」徽标）；选图片文件则每张直接生成一条**图片笔记**，并直接进入编辑态（可改标题、补充说明；详情里「打开原图」）。同一工具条上的**「新建笔记」**从零新建空白 Markdown 笔记。应用内新建 Markdown 本地笔记；Zotero 来源的笔记可在 Zotero 中打开（批注带深链定位到页码与批注），本地笔记用系统默认应用打开；文件段落笔记可「回到原文」（只读原文弹窗里黄色高亮这一段并滚到视口）。「更多操作 → 同步 Zotero 改动…」先看后更新：对照 Zotero 现内容分「有改动 / 你手动改过（保留你的版本）/ 在 Zotero 里已找不到 / 一致」，只更新勾选的有改动项，手动改过的永不覆盖、已找不到的不自动删。旧的全量导入保留为菜单项（候选都已导入时置灰）。所有页面的笔记卡片统一「内容优先、来源次要」：主行按「用户标题 > AI 摘要 > 正文首句」显示，文献名 / 文件名及页码段号降为次要来源行；约 240 字以上长笔记可在详情页按需「生成 AI 摘要 / 刷新 AI 摘要」，短笔记与单段文件不调用 AI，摘要单独存储、不覆盖正文。
- **② 大纲（左中右三栏）**：由顶栏 ② 大纲进入（原「清单｜整理」切换已移除）；**左栏 = 大纲**（每章一行只显示标题与层级，既是章节选择器也是投放目标：拖到章节行 = 挂到这一章，从选中节点拖来 = 改挂过去；底部「未归类」= 解除全部章节关联，点它 = 右栏只看未归类；有章节时左下角可「新建章节」）。
  - **中栏 = 一张连续的大纲规划稿**：选中节点及其全部后代按大纲先序展开为一张稿（与 ③ 章节父节点聚合逻辑一致），每个节点一节（编号 + 标题 + 可直接编辑的规划正文，正文绑定 `node.plan`，只作参考，不同步到章节和全文）；顶部是默认折叠的「章节设定」（根节点的写作要求 / 目标字数 / 主旨）。不再有「内容规划 / 参考笔记」双页签，也不再设独立「核心观点」编辑区（观点直接写进规划正文；旧 `storyboard` 数据与 AI 排序 / 核心观点后端接口保留兼容，② 无入口）。
  - **笔记链接与分块**：每个小节下方挂该节点的笔记，显示为墨蓝批注条里的轻量文本行（笔记图标 + 要点，最多 2 行，不是卡片；来源与落点说明在悬停提示）：点击 / 回车在右栏打开该笔记详情，× 只从当前节点移出（不删笔记、不动其它章节）；链接可拖动到别的小节或左栏章节行改挂，也可拖到另一条链接前 / 后调序，顺序存 `project.noteOrder`，一条笔记可同时挂多章。相邻笔记默认合并为同一块；每条缝（首条之前 / 两两之间 / 末条之后）悬停或键盘聚焦出现「＋ 文字 / 分段」，点开即可在该笔记前输入分组标题或说明（可回车换行，亦可补在末条之后的 `$` 块），前后笔记分成不同组；分组文字存于节点稀疏字段 `node.noteGaps`（key 为笔记 id 表示写在该笔记前，`$` 为末尾），清空并失焦或按 Esc 自动合并回去。移出 / 删除带分组文字的笔记时，文字顺延给同节点下一条笔记（没有则给 `$`），不会随笔记丢失；同页合并笔记时 key 同步重映射并合并冲突。
  **右栏 = 全部笔记清单（作用域「全书」）**（搜索 / 类型 / 颜色 / 排序 / 只看未归类；拖到中栏某个小节 = 挂到该节点，拖到已有链接上 = 插到它前 / 后，从右栏拖入不改笔记本身、也不影响其它章节关联；行尾 ＋ / ✓ 只切换当前选中根节点的挂接；单击某条笔记（整行可点）时右栏换成阅读 / 编辑区）。还没有大纲时中栏提示「先在大纲里搭出章节」并给出「去编辑大纲」，右栏仍可浏览但没有投放目标。② 大纲不预设章节：没在左栏点选节点时中栏提示「先在左侧选择一个节点」，不会回退到 ③ 章节页当前章节或第一章；新建 / 导入的笔记不会自动挂到任何章节。笔记详情页脚的「挂到章节…」菜单可勾选 / 取消任意章节（可挂多章）。② 大纲与 ③ 章节页共用 `S.ui.selectedChapterId`（`orgPicked` 记是否显式点选过）。批操作条「合并同页」把同一文献同一页的多条 Zotero 高亮批注合成一条（保留最早的那条，其余进回收站，章节材料里的引用自动跟过去，同步 Zotero 改动时只对照不覆盖）。
- **正文写作（③ 章节 / ④ 全文）**：③ 章节页顶部操作区保留「✦ AI 辅助」与「版本提交」等按钮（点开浮层选模型 / 填要求 / 生成或续写）；编辑区上方不再固定显示题目或章节标题。左栏章节大纲顶部提供独立的题目 / 副标题输入框（默认取项目名称，改动不同步到项目名称）。章节编辑框内工具栏固定在最顶部，章节标题位于工具栏下方、正文之前，可直接修改、随正文一起滚动（修改后同步左栏章节标题与全文视图）；回退纯文本编辑面同样把标题放在编辑框内并共用一个滚动容器。顶部操作行在章节与全文由同一模块 `buildDocTopbar` 生成，结构与交互完全一致：最左为保存（纯图标，`⌘S` 立即落盘，自动保存兜底，点击后短暂显示 ✓）/ 撤销键入 / 重做键入；中间不显示提交状态提示；最右为「✦ AI 辅助」与主按钮「版本提交」（带 ✓ 图标；已提交时显示「版本已提交」并禁用）。未激活任何一节正文时撤销 / 重做禁用而保存仍可用；全文页「AI 辅助」作用于当前聚焦 / 选中的一节，未聚焦时取第一节。底栏由同一模块 `buildEditorFoot` 生成：章节页显示本章字数 / 目标进度 + 引用检查数，全文页显示全书总字数（有目标时为总目标进度）+ 引用检查数；全文页不再在顶栏显示字数。编辑区工具栏（`buildRichCommandToolbar`）在章节页和全文页也共用同一组件，全文空闲态额外提示「点正文启用」。编辑区工具栏按「文字格式｜学术插入｜编辑工具」三组单行显示（窄宽度横向滚动不折行）：文字格式（B / I / H2 / H3 / 引用块 / 无序列表 / 有序列表，字体字号由项目 / 排版设置统一控制，不放入主工具栏）；学术插入（注释 / 引用 主操作，以及一个「插入」图标菜单，按 表 → 图 → 公式 排列：表 / 图直接插入并自动绑定表题 / 图题，公式分「行内公式 / 独立公式」；光标在表格内时「插入」进入上下文状态，菜单追加当前表格增删行列与删除表格）；编辑工具（查找 / 清除格式 / 更多；更多菜单提供「链接…」）；整章一个连续 ProseMirror 编辑面（撤销/重做、跨段选择、回车分段、查找替换由编辑器接管；⌘F 或工具栏「查找」调出查找替换条）。章节视图选中带子节点的上级节点时，编辑区按大纲先序聚合该节点自身及全部后代的标题与正文为一张连续纸面（复用全文视图的编辑面与统一工具条，标题可就地修改、共用滚动区），底栏字数 / 目标进度按整棵子树汇总（顶栏「版本提交」可用性仍按全书是否存在未提交改动判断）；叶子节点仍保持单章编辑面。选中正文文字后出现**选区浮条**（注释 / 引用 / 润色 / 修订…，修订要求就地输入）。外部粘贴按纯文本、安全富文本清洗，支持图片、Markdown 表格、Word / Excel 表格；图片与表格自动带题注槽位（图题在下、表题在上），点击题注原位编辑，空题注在正式内容与导出中只保留编号；旧文档、Markdown / HTML 迁移得到的无题注表格也会在 `normalizeRichDoc` 时补上表题槽位，已有题注保持不重复。旧版纸面上方的「本章计划」段落板已不再作为写作页入口（`storyboard` 数据与旧接口保留兼容，② 大纲不再设核心观点编辑入口）。右栏标题统一为「资料」+ 作用域标签「本节」，固定三个页签（**笔记 / 文献 / 注释**）：本节点挂接的笔记与可引文献、继承自上级节点的只读材料、以及本章注释都在这里（注释卡片单击正文/卡片只定位正文，不自动打开编辑卡片；底部不再单放多余的「定位」按钮，编辑通过卡片「编辑」按钮或双击触发），搜索即添加、拖拽调序；笔记「用没用上」由正文派生（摘录标题或来源引用键出现在正文里标「已用」）。④ 全文页把各章草稿按大纲顺序连成连续纸面（懒挂载、可定位到节；章节标题在纸面中可编辑输入框，左栏顶部同样有题目框；标题自带编号时不再叠加派生编号），右栏标题「资料」+ 作用域标签「全书」，页签为全书检查（待写 / 未提交 / 引用问题）、文献、注释。
- **章节大纲**：手动新增/调整多级章节，在 ② 大纲中栏折叠的「章节设定」里设置写作要求与目标字数，关联笔记/资料/可引文献；支持导入 Markdown 标题、上传的 Word 标题大纲（替换或追加）。
- **AI 辅助**：③ 章节与 ④ 全文顶行的「✦ AI 辅助」浮层按当前章节流式生成（可生成 / 继续写 / 按指令改写），先生成预览，确认后才写入草稿，不覆盖已有内容。
- **AI 润色 / 修订选中**：正文选中文字后通过选区浮条「润色 / 修订…」只修改选中的文字，原文/修改后对比预览，应用或放弃；应用前自动保存历史版本。
- **保存与版本**：编辑改动 700ms 防抖自动保存；`⌘S` 会立即清空等待中的防抖计时并把全部待保存修改落盘（弹出「已保存」提示），`⇧⌘S` 手动创建版本快照；版本对比与恢复（恢复前自动备份，不删除任何历史版本）。历史抽屉可按「全部 / 手动 / 自动」筛选，勾选任意两个版本互相比对（只列出有差异的章节），也可以点单个版本与当前内容对比。
- **导出**：Markdown 与 DOCX（Word），支持 GB/T 7714-2015（顺序编码制）与 APA 7 引用样式切换；正文中的 `[[cite:文献键]]` 会通过本机 Zotero 生成规范文内引用与参考文献，并校验引用是否在文献池内。顶栏「导出」下拉只有两项——「导出…（范围 / 预览）」「导出当前章节…」——都进入同一个导出弹窗；弹窗内可选**范围**（整书 / 当前章节 / 所选章节；父章节连同子章节一起导出，参考文献按导出范围重新编号）与本次导出的引用样式（不改动项目设置），并在导出前**预览** Markdown 与引用问题清单（问题较多时默认只列前 4 条，可展开全部）。导出操作以「导出 Word」为主按钮、「导出 Markdown」为次按钮。只勾选子章节时，该子章节连同其下级会提升为本次导出范围的顶层（「导出当前章节…」对子章节同样有效）；范围或样式变了，旧预览会自动作废，避免照着旧内容导出新范围；一个章节都没勾时明确提示「请至少勾选一个章节」并禁用导出与预览。
- **本地存储与数据保护**：数据保存在 `~/.dsh/writing-desk`（可用环境变量 `WRITING_DESK_DATA_DIR` 覆盖）。项目内 `files.json` 只存资料元数据，提取文字放在 `filesText/<fid>.txt`（旧数据首次读取时自动迁移）；`outline.json` 只存章节结构与派生元数据（标题、写作要求、目标字数、关联材料与笔记分组文字 `noteGaps`、定稿标记、子章节，以及 `draftHash` / `wordCount`），每章正文主文档存为 `chapters/<章节ID>.json`（结构化富文本 doc），同时写出派生的 `chapters/<章节ID>.md` 兼容缓存（旧格式首次读取时自动拆分，原文件备份为 `outline.json.pre-split-<时间戳>`；被删除或清空的草稿移入 `.trash/chapters`；章节文件缺失时告警并按空草稿处理，不阻塞打开项目）。`project.json` 带 `schemaVersion` 与 `outlineRevision`，大纲保存采用乐观锁，冲突返回 409 并提示刷新。JSON 损坏时会改名备份为 `*.corrupt-*` 并明确报错，不再静默当空数据。删除项目/资料/笔记采用软删除或备份：项目移至 `~/.dsh/writing-desk/trash/projects`，笔记与资料备份到项目内 `.trash/notes` 与 `.trash/files`（资料备份含原件、提取文字与 `meta.json`）。用默认应用打开本地笔记时，若检测到外部修改会先回读同步到 `notes.json` 再打开。
- **回收站**：首页与项目顶栏都有「回收站」入口，按项目 / 笔记 / 资料分组展示已删除内容，可单项「恢复」或「清空回收站」。恢复项目会连同其笔记、资料、大纲与版本一并还原；恢复笔记/资料会回到原项目（恢复后需在章节中重新关联，原关联在删除时已清理）。
- **长任务通知**：资料上传、Zotero 批注导入、导出都会在底部弹出带进度条的通知，可随时取消；上传进度与取消都在底部进度通知里。
- **可访问性与宽度预算**：弹窗带焦点陷阱、`aria-modal`、标题关联与焦点归还，打开期间背景不可聚焦；下拉菜单与历史抽屉支持键盘操作（Esc / ↑↓ / Tab）；按钮有键盘焦点样式。宽度按「正文纸面优先」求解（`src/client/19i-pane-resize.js`，规则见 `docs/archive/写作界面改版设计稿.md` §2.2 v2）：纸面恒定 ≥ 480px，不够时按「临时压窄两侧栏（材料→大纲，只到 230 / 200）→ 收材料栏 → 收大纲栏」自动让位，宽度回来后恢复偏好；自动收起只改运行时状态不写偏好，用户手动关掉的栏不会被预算重新打开。`data-narrow` 断点（<940 / <760）只做 CSS 收紧，不再自动收栏。大纲栏 / 右栏宽度可拖拽、双击复位并写入 `panePrefs`。
- **测试**：`WRITING_DESK_DISABLE_OPEN=1` 可禁用调用系统应用打开，`WRITING_DESK_DISABLE_PDFTOTEXT=1` 可禁用 PDF 文字提取。

## 依赖

- DSH desktop（已在 0.3.0-rc.3 验证）。
- 本机 Zotero 运行中，并装有 `zotero-mcp-plugin`（MCP 端点 `http://127.0.0.1:23120/mcp`）。Zotero 未连接时插件仍可管理本地项目，但无法新建/同步 Zotero 集合与生成引用。

## 安装（desktop profile）

插件目录已登记在 `~/.dsh/profiles/desktop/package.json` 的 `dependencies`（`file:` 指向本目录）与 `dsh.profile.bundles` 中，副本安装在 `~/.dsh/profiles/desktop/node_modules/dsh-writing-desk`。修改源码后同步并重启 DSH：

```bash
rsync -a --delete --delete-excluded --exclude .git --exclude node_modules ./ ~/.dsh/profiles/desktop/node_modules/dsh-writing-desk/
```

## 开发与测试

```bash
node scripts/build-client.mjs                            # 由 src/shared/*.js + src/client/*.js + src/editor（editor-bundle.mjs）生成 client.js（压缩，保留函数名）+ client.js.map；加 --no-minify 输出未压缩版
node scripts/client-state-test.mjs                       # 客户端状态 S 的分组约束（data / ui / transient / cache）
node scripts/rich-text-test.mjs                          # 富文本纯函数：Markdown↔doc、引用/注释、粘贴解析、表格对齐、题注展示与导出
node scripts/editor-block-test.mjs                       # 编辑器块级对象插入/粘贴后的光标落点、撤销/重做状态
node scripts/academic-test.mjs                           # 学术对象导出：引用样式、图题/表题、多文献/同上引用
node scripts/longtext-test.mjs                           # 长文正确性与性能回归
node scripts/client-save-queue-test.mjs                  # 保存队列：串行、防抖、失败重试、按章保存（doc / draft / comments）、409 冲突两条分支、切换项目
node scripts/client-outline-test.mjs                     # 章节树定位 / 重排的纯 Node 回归测试
node scripts/client-phase4-test.mjs                      # 导出范围、范围内引用检查、历史版本筛选 / 比对选择的纯 Node 回归测试
node scripts/client-board-test.mjs                       # ② 大纲三栏（连续规划稿 + 笔记链接与分组，180 项）：右→中挂接 / 链接调序 / 改挂 / 未归类 / 打开右栏详情 / 笔记分块与分组文字自动保存 / 正文自动保存 / 无大纲提示（旧 AI 排序 / 核心观点函数另有兼容用例）
node scripts/client-budget-test.mjs                       # 宽度预算 v2（压窄 → 收材料 → 收大纲）
node scripts/client-paper-test.mjs                        # 纸面数据层 / 旧段落排版与回退编辑面
node scripts/client-body-test.mjs                         # ④ 全文连续视图：分段与懒挂载、全书检查右栏
node scripts/client-flow-test.mjs                         # 顶栏四段导航、段位派生、① 笔记三栏分类 / 批量打标签、统一编辑器外框与工具栏交互、笔记卡片内容优先与按需 AI 摘要
node scripts/client-source-locate-test.mjs               # 文件段落「回到原文」的文本定位与高亮
node scripts/file-sources-test.mjs                       # Word / Markdown 切块候选与采纳
node scripts/zotero-adopt-test.mjs                       # 旧主题迁移、整理视图列顺序、Zotero 挑选采纳
WRITING_DESK_DISABLE_OPEN=1 node scripts/host-test.mjs   # 真实 Zotero MCP + 模拟 LLM 的 HTTP 全流程冒烟测试（含流式上传、Range、打开路由、范围导出、批注挑选 / 采纳、列顺序与旧主题迁移、文件来源候选与采纳、Zotero 改动检查 / 同步、同页合并、AI 相关性排序、回收站恢复、快照去重与保留、写队列、草稿拆分与按章保存、结构-only 大纲 PUT、注释 baseHash 409、笔记 NOTE_CONFLICT 409、全文搜索 q、笔记 AI 摘要按需接口（不覆盖正文）、KaTeX 样式路由）
npm test                                                 # 构建后依次运行以上全部测试
```

## 开发约定（接手开发请先读）

- **仓库与分支**：远程 `https://github.com/CLnum42/dsh-writing-desk`（私有），主分支 `main`；改动完成并测试通过后提交推送。
- **不要直接编辑 `client.js` / `client.js.map`**：它们由 `src/shared/*.js` + `src/client/*.js` 生成；改客户端请改 `src/client/` 下对应模块，再运行 `node scripts/build-client.mjs`。构建默认用 esbuild 压缩并保留函数 / 类名（`keepNames`，报错栈仍可读，按名检查产物的测试也仍成立），同时输出外部 sourcemap `client.js.map`；排查压缩后问题时可用 `--no-minify`（或 `WD_NO_MINIFY=1`）构建未压缩版。
- **客户端模块共用一个闭包**：`src/client/*.js` 拼接后同处一个函数作用域，模块级的 `const / let / function` 不要用全局对象的名字（`CSS`、`JSON`、`document`、`window`…），否则会遮蔽全局对象——曾因样式常量叫 `CSS` 遮蔽了 `CSS.escape`，导致导出弹窗勾选后刷新中断、摘要冻结。样式常量现名 `STYLE_SHEET`。
- **面板偏好只记用户显式操作**：窄窗口 / 宽度预算的自动收起只改运行时状态，不写 localStorage；`saveUiPrefs()` 写的是 `panePrefs`（用户显式开关与拖拽宽度），所以切标签页、关引导条等任何保存都不会把自动收起固化。界面偏好（`noteView` / `boardHideUsed` / `orgPicked` / `bodyFont` 等）按项目保存；旧偏好里的 `boardChapterId` 只在读取时迁移为共享选中项，不再写回。
- **后端模块边界**：`index.js` 只做装配；新接口加到 `src/api/` 对应领域模块，并在 `src/router.js` 路由表登记（第 4 列写调用约定：`json` 缺省 / `raw` / `stream` / `export`，`dispatch` 只按约定分支）；写项目数据一律走 `store.withProject(id, fn)` 串行队列并调用 `store` 的读写方法，不要绕过存储层直写 JSON——**读改写必须入队**，耗时的外部调用（LLM、Zotero、导出）放在队列外。
- **服务端与客户端共用的纯函数放 `src/shared/`**（如 `outline-core.js` 的 `countWords` / `flattenOutline` / `findChapter`）：服务端 `import`，构建脚本拼进 `client.js`；不要在两边各写一份。
- **客户端状态分四组**：`S.data`（服务端数据）/ `S.ui`（视图与偏好）/ `S.transient`（临时状态）/ `S.cache`（懒加载缓存）。新增字段必须放进其中一组并在这里登记，`scripts/client-state-test.mjs` 会检查：状态字面量与分组表一致、没有扁平的 `S.<字段>`、没有 `S[...]` 动态下标、没有访问不存在的字段。
- **资料文件的 MIME 与原始流响应**：`inferMime` 以扩展名映射为准（上传端上报的 mime 只用于无扩展名文件）；`fileRaw` 只对内联白名单类型（常见图片 / 音视频 / PDF / 纯文本）原样返回并带 `X-Content-Type-Options: nosniff`，SVG / HTML 等主动类型降级为 `application/octet-stream` + `Content-Disposition: attachment`。新增类型请同步 `src/files.js` 的 `INLINE_SAFE_BASES` / `MIME_BY_EXT`。
- **环境变量开关集中在 `src/config.js`**（Zotero MCP 地址、pdftotext 路径、两个 `WRITING_DESK_DISABLE_*` 测试开关）；不要在模块里散着读 `process.env`。
- **重绘优先走分区局部更新**：带 `data-region` 的分区（`outline` 大纲面板 / `center` 中栏 / `materials` 材料面板 / `lib` 资料库 / `history` 历史抽屉）由 `refreshRegion(name)`、`refreshRegions(names)` 就地重绘，保留分区内的滚动位置与焦点；宿主不在就跳过，一个都没有才回退整树 `render()`。章节相关的变化（选中、增删、移动、定稿、导入、恢复、挂接材料）统一用 `refreshChapterView()`；中栏局部重绘会保留当前章节正在使用的 ProseMirror 实例（把同一个编辑器 DOM 原样搬进新宿主，撤销栈 / 选区不丢），只有切换章节或整树 `render()` 才销毁重建。整树 `render()` 只留给结构性变化（模式与面板切换、打开项目、回首页、历史抽屉开关、窄窗口等级变化）。新功能默认走局部更新。
- **草稿存储与按章保存**：`outline.json` 只存结构（节点带 `draftHash` 与派生 `wordCount`，首页项目统计靠它避免水合全书），每章富文本主文档是 `chapters/<章节ID>.json`，同时写派生的 `chapters/<章节ID>.md` 兼容缓存；`store.getOutline` 负责水合，`store.saveOutline` 逐章比对落盘（被移除或清空的章节文件移入 `.trash/chapters`）；单章自动保存走 `store.getChapterState` / `store.saveChapterContent` / `store.saveChapterComments` 热路径，只读写目标章节，不读、不哈希其他章节。版本快照仍内联整书草稿，恢复时经 `saveOutline` 写回章节文件。客户端保存队列维护一份「上次同步快照」（`markOutlineSynced()`）：富文本 doc 变了走 `PUT /projects/:id/chapters/:cid/doc`（带 `baseHash`），纯文本 `draft` 变了走 `PUT /projects/:id/chapters/:cid/draft`（带 `baseHash`，服务端指纹不一致返回 409 `CHAPTER_CONFLICT`），注释变了走 `PUT /projects/:id/chapters/:cid/comments`（同样带注释 `baseHash`，`commentFingerprint` 来自 `src/shared/outline-core.js`），只有结构变了才整棵 `PUT /outline`（带 `baseRevision`，冲突仍是 409 `OUTLINE_CONFLICT`）。**`PUT /outline` 是结构-only 接口**：客户端用 `outlineStructureNodes()` 只提交结构字段，服务端 `mergeOutlinePayload()` 对未携带 `draft/doc/comments` 的节点沿用磁盘上的正文与注释（旧客户端显式带正文时仍以提交为准）；因此结构保存不会覆盖别处新写的正文，同一次保存里的正文改动由队列随后逐章提交。`outlineRevision` 是**结构修订号**：只有结构变化（`PUT /outline`、导入、恢复、删除联动）才递增，按章保存正文 / 注释不改它，避免另一窗口误报 `OUTLINE_CONFLICT`。**凡是用服务端返回的大纲整体替换 `S.data.outline` 之后，都必须调用 `markOutlineSynced()`**（打开项目、恢复版本、导入大纲、删除资料/笔记后服务端回传的大纲、冲突选「采用最新内容」），否则下一次保存会退化成整棵 PUT。笔记保存同理：`PUT /projects/:id/notes/:nid` 带 `baseUpdatedAt`，基线过期返回 409 `NOTE_CONFLICT` + `currentUpdatedAt`，客户端保留编辑内容并给出「载入最新版本」；摘要列表 `GET /notes?summary=1&q=` 支持服务端全文筛选（标题 / 正文纯文本 / 标签）。
- **保护真实用户数据**：`~/.dsh/writing-desk` 保存着用户的真实项目，开发/调试不要修改、删除或清空其中的项目、笔记、资料和回收站。自动化测试使用独立临时数据目录（`host-test.mjs` 使用 `/tmp/wd-test-data` 并在开始时清理）；手工验证可设置 `WRITING_DESK_DATA_DIR=/tmp/wd-dev-data`，或只创建临时项目并在结束后清理。
- **测试前先构建**：改动客户端后先 `node scripts/build-client.mjs`，再跑 `npm test`（含 `WRITING_DESK_DISABLE_OPEN=1 node scripts/host-test.mjs`，应输出 `ALL OK`）。测试依赖本机 Zotero MCP 运行；如需新的后端功能覆盖，请同步在 `scripts/host-test.mjs` 增加断言。
- **安装生效**：测试通过后先完全退出 DeepSeek Harness，再执行 `rsync -a --delete --delete-excluded --exclude .git --exclude node_modules ./ ~/.dsh/profiles/desktop/node_modules/dsh-writing-desk/` 并重新打开应用验证；仅刷新页面或关闭窗口不会加载新代码。不要用不带 excludes 的 rsync 把 `.git`、`node_modules` 带进安装副本（旧的 `.git` 副本没有运行作用，应清理）。
- **兼容性**：改动持久化格式时保持对旧数据的兼容或自动迁移（参考 `src/store.js` 中的 `schemaVersion` 与迁移逻辑）；接口错误响应尽量保留 `code`、`currentRevision`、`currentUpdatedAt` 等字段，避免破坏客户端对 409 冲突等情况的处理。

## 目录结构

- `index.js`：精简后的宿主 Cordis 插件入口，只负责装配存储、Zotero 客户端、路由与注册 `/api/writing-desk`。
- `src/router.js`：模块级路由表（方法、路径正则、处理器、调用约定）与统一分发/错误处理。
- `src/trash.js`：回收站服务（备份、列表、恢复、清空）。
- `src/api/`：按领域拆分的接口处理器——`shared.js`、`meta.js`（健康检查 / 项目 / 文献同步 / `GET /assets/katex.css`）、`notes.js`、`files.js`、`outline.js`（大纲/生成/修订）、`versions.js`（版本/引用校验/导出）、`trash.js`。
- `src/store.js`（本地存储与项目级写队列；`outline.json` 只存结构、每章富文本主文档 `chapters/<id>.json` + 派生 `chapters/<id>.md` 缓存，读取时自动拆分旧格式并水合）、`src/util.js`、`src/http.js`、`src/config.js`（环境变量开关）、`src/sse.js`（SSE 样板：`openSse`）、`src/open.js`（Zotero/默认应用打开与本地笔记同步）、`src/zotero-sync.js`（Zotero 抓取 / 候选 / 采纳 / 改动检查与同步）、`src/zotero-html.js`（Zotero 笔记 HTML → Markdown）、`src/note-order.js`（② 大纲各章笔记顺序与 AI 排序理由）、`src/note-merge.js` / `src/note-rank.js`（同页合并与相关性排序）、`src/legacy-topics.js`（旧主题层一次性迁移）、`src/file-sources.js`（Word / Markdown / 纯文本切块候选与采纳）、`src/versions.js`（快照：内容未变则跳过、自动快照只留最近 20 个）、`src/zotero.js`（MCP 客户端）、`src/outline.js`、`src/files.js`（docx/txt 解析）、`src/citations.js`、`src/academic.js`（学术对象导出：图题/表题/引用）、`src/docx.js`（DOCX 生成）、`src/llm.js`、`src/prompts.js`。
- `src/shared/`：服务端与客户端共用的纯函数（`outline-core.js`、`rich-text.js`、`paste-format.js`、`citations-format.js`）；服务端 `import`，构建脚本按 `shared-source.mjs` 规则拼进 `client.js`。
- `src/editor/`：ProseMirror 编辑器源码（`schema.js`、`index.js`、`paste.js`、`caption-edit.js`），由 `scripts/editor-bundle.mjs` 用 esbuild 打成 IIFE `__WD_RICH_EDITOR__` 内嵌进 `client.js`。
- `src/client/`：客户端模块源码（`01-常量`、`01a–01d-样式表`（按区域拆成基础与主布局 / 面板弹窗 / 动线与 ② 大纲三栏 / 纸面与富文本四份，01d 末尾按原顺序拼回 `STYLE_SHEET`）、`04-状态`、`06-保存队列` … `19b-大纲` / `19c-编辑框` / `19d-材料` / `19e-① 笔记` / `19g-库详情` / `19h-核心观点（storyboard）` / `19i-面板宽度与预算` / `19j-选区浮条（旧纸面 + 富文本）` / `19k-AI 浮层` / `19l-旧纸面镜像（引用胶囊）` / `19m-Zotero 挑选` / `19n-② 大纲三栏` / `19o-回到原文` / `19p-Zotero 改动同步` / `19pa-注释` / `19q-编辑器外框（buildDocTopbar / buildEditorFoot）` / `19q-纸面` / `19r-④ 全文连续视图` / `19s-四段导航` / `19t-富文本编辑器生命周期` / `19u-富文本章节/全文（核心状态、结构同步、挂载）` / `19ua-注释与引用弹层（注释卡片、引用编辑、文献选择器、拖放光标）` / `19ub-插入与工具条（图题/公式/图片/表格插入、工具条、查找替换）` … `22-插件入口`）；`scripts/build-client.mjs` 按序号拼接 `src/shared/*.js` + `src/client/*.js`（并嵌入 `src/editor/` bundle）为 `client.js`。KaTeX 样式（约 360 KB，字体内联为 data URI）不再打包进 `client.js`，构建时生成自包含的 `src/assets/katex.css` 随插件分发，由服务端 `GET /api/writing-desk/assets/katex.css` 按需下发（不依赖安装副本里的 `node_modules/katex`；`scripts/build-katex-css.mjs` 可在升级 katex 后重新生成），客户端只在正文首次出现公式节点时才挂 `<link>`。请修改 `src/client/` 或 `src/editor/` 下的源文件后重新运行构建脚本，不要直接编辑生成的 `client.js`。
- `scripts/`：`build-client.mjs`（拼接客户端模块、嵌入编辑器 bundle、esbuild 压缩并生成 sourcemap）、`editor-bundle.mjs`（esbuild 打包 ProseMirror）、`shared-source.mjs`（共用纯函数源码转换）与测试脚本（清单见「开发与测试」）；`repair-truncated-notes.mjs` 为一次性数据修复脚本（需要时手动运行）。
- `docs/`：文档索引见 `docs/README.md`。现行文档：`架构与实现现状.md`（现行实现总览）、`富文本改造方案.md`（富文本架构与实施记录，落地差异见文末 §10）；历史归档：`archive/四段工作流改版设计稿.md`、`archive/写作界面改版设计稿.md`、`archive/章节为中心改造方案.md`（仅作背景参考）。
- `client.js`：由 `src/client/*.js` 自动生成的浏览器入口（`window.__ModuleLoader__`），注册 `sidebar.panellist` 与 `main` 槽位；`client.js.map` 为对应的外部 sourcemap。
- `cordis.patch.yml`：向 profile 注入宿主插件行。
