# 写作台（dsh-writing-desk）

面向学术写作的 DSH 插件：把 Zotero 文献、笔记资料、章节大纲和 AI 初稿放在同一张桌面上。入口在左栏「写作台」。

> **当前状态（2026-12-19）**：正文与笔记编辑面已升级为 ProseMirror 结构化富文本（`src/editor/` + `src/shared/rich-text.js`）：多文献夹注与前后文字、注释卡片内引用（连续同文献自动“同上/ibid.”）、文献/注释卡片、公式、图片与表格粘贴及自动题注槽位（点击图题/表题原位编辑）、编辑器查找替换（⌘F）、工具栏保存/撤销/重做（⌘S / 保存按钮立即落盘，自动保存继续兜底）。章节富文本主文档存 `chapters/<章节ID>.json`，`chapters/<章节ID>.md` 保留为派生缓存；方案与落地差异见 `docs/富文本改造方案.md`。
>
> **四段工作流（2026-12-18）**：资料库 → 整理 → 整合 → 正文的 P0–P5 已全部落地（三级大纲语义与材料继承、整合同屏、核心观点、正文连续视图、顶栏四段与 inbox 三态），口径与分期见 `docs/四段工作流改版设计稿.md`。
>
> **历史状态**：写作界面改版 P0–P3 与「笔记采纳与整理」P0–P3 已落地；文件来源 / 回源 / Zotero 改动同步 / 同页合并 / AI 相关性排序等功能保留。资料库页签为「笔记」+ 次级「引用」，整理页为左大纲 / 中本章资料板 / 右全部笔记三栏，章节挂接走显式「挂到章节…」菜单。`docs/写作界面改版设计稿.md` 与 `docs/章节为中心改造方案.md` 均为历史设计文档，现行入口与交互以本 README、`docs/四段工作流改版设计稿.md` 与 `docs/富文本改造方案.md` 为准。

## 功能

- **项目 ↔ Zotero 集合一一对应**：新建项目时自动在 Zotero 根目录「写作项目」下建立同名子集合（可选包含子集合中的文献），也可绑定已有集合；插件只在新建项目时创建集合，不改动 Zotero 中的文献内容。
- **文献池**：从 Zotero 集合（含子集合）同步条目，随时手动重新同步；文献详情可一键「在 Zotero 中打开」（`zotero://select/library/items/<key>`）。
- **笔记与候选池**：笔记分两层——**候选池**（Zotero 批注 / 独立笔记、上传的 Word / Markdown / 纯文本切块，只在挑选时现抓现切、不落盘）与**项目笔记**（采纳进来、可挂到章节作材料）。资料库·笔记页可按「按文献 / 按颜色 / 不分组」查看，支持颜色筛选、关键词与「退回候选池」（Zotero / 文件来源笔记移出项目并解除章节关联，以后可重新采纳；本地笔记跳过并说明）。「挑选批注…」面板可按范围 / 颜色 / 类型 / 关键词筛选，整组或单条勾选、右侧预览、已导入默认隐藏；文件来源用笔记页（清单与整理页右栏都有）的**「导入笔记」**：从本机选 Word（.docx）/ Markdown / 纯文本文件（支持多选）→ 每份转成一条完整的独立 Markdown 笔记（Word 转为 Markdown，不切段挑选；笔记行带「导入文档」徽标）；选图片文件则每张直接生成一条**图片笔记**，并直接进入编辑态（可改标题、补充说明；详情里「打开原图」）。同一工具条上的**「新建笔记」**从零新建空白 Markdown 笔记。应用内新建 Markdown 本地笔记；Zotero 来源的笔记可在 Zotero 中打开（批注带深链定位到页码与批注），本地笔记用系统默认应用打开；文件段落笔记可「回到原文」（只读原文弹窗里黄色高亮这一段并滚到视口）。「更多操作 → 同步 Zotero 改动…」先看后更新：对照 Zotero 现内容分「有改动 / 你手动改过（保留你的版本）/ 在 Zotero 里已找不到 / 一致」，只更新勾选的有改动项，手动改过的永不覆盖、已找不到的不自动删。旧的全量导入保留为菜单项（候选都已导入时置灰）。
- **整理页（左中右三栏）**：资料库·笔记页「清单｜整理」切换；整理页**左栏 = 大纲**（每章一行带笔记数，既是章节选择器也是投放目标：拖到章节行 = 挂到这一章，从中栏拖来 = 从当前章改挂；底部「未归类」= 解除全部章节关联，点它 = 右栏只看未归类；有章节时左下角可「新建章节」）、**中栏 = 选中章节的资料板**（本章挂着的全部笔记，一条笔记可以同时挂在多章；单击卡片任意处在右侧打开阅读 / 编辑（勾选复选框可批量操作）；列内拖拽 / ↑↓ / Alt+↑↓ 调序，顺序存 `project.noteOrder`；列头可全选、「生成计划条目」（按当前顺序给这一章追加计划条目，不新建章节、不改章节材料）、章节操作；✦ 可让 AI 按**本章的写作要求、计划条目和大纲**排相关性顺序并给每条一句理由，只排序不改章节关联，可拖动微调、可「撤销 AI 排序」，理由存 `project.noteRank`）、**右栏 = 全部笔记清单**（搜索 / 类型 / 颜色 / 排序 / 只看未归类；拖到中栏 = 挂到本章并保留其它章节的关联，行尾 ＋ / ✓ 是键盘可达的同一动作；单击某条笔记（整行可点）时右栏换成阅读 / 编辑区）。还没有大纲时中栏提示「先在大纲里搭出章节」并给出「去编辑大纲」，右栏仍可浏览但没有投放目标。整理页不预设章节：没在左栏点选章节时中栏提示「先在左侧选择一个章节」，不会回退到写作页当前章节或第一章；新建 / 导入的笔记不会自动挂到任何章节。笔记清单行尾 ＋ 与笔记详情页脚都是「挂到章节…」菜单（勾选 / 取消任意章节，可挂多章），只有显式点选章节才会挂接。整理页选章节只改整理页自己的选中项，不动写作页的当前章节。批操作条「合并同页」把同一文献同一页的多条 Zotero 高亮批注合成一条（保留最早的那条，其余进回收站，章节材料与计划条目里的引用自动跟过去，同步 Zotero 改动时只对照不覆盖）。
- **本地资料与数据来源**（不再单独成页：资料库只留「笔记」+ 次级入口「引用」；上传入口收在笔记页「更多」里）：「上传文件」（可多选）和「导入文件夹」（保留相对路径）；支持 Word（.docx/.doc）、PDF、纯文本/Markdown、图片、音频、视频及常见 office/数据文件（单文件上限 1GB，流式上传）。图片/音频/视频/PDF 可内置预览（音频视频支持拖动进度），其他文件可「用默认应用打开」；Word/文本/PDF 自动提取文字（PDF 提取依赖本机 `pdftotext`，不可用时仅保留原文件），文字可用于导入章节大纲，关联章节的已提取资料与文件清单都会进入 AI 写作文本。
- **纸面（正文 + 计划条）**：整章一个连续编辑面（ProseMirror 富文本，撤销/重做、跨段选择、回车分段、查找替换由编辑器接管），上方一条可折叠的「本章计划」——折叠时只有一行摘要（几条已写 / 几条待写），展开时一条一段（这一段写什么 / 怎么展开 / 挂了几条材料），正文始终在下半屏，排计划时看得见自己排到第几段。计划里「写了没有」由正文派生（第 i 条对第 i 段），没有手工「已写」开关，也没有第二个编辑面；空章时计划条强制摊开（折叠没有意义）。大纲每章第二行直接显示「N 笔记 · N 计划 · N 段已写」，扫一眼就知道哪章还没排、哪章排了没写。右栏「本章材料」只在**章**这一层（笔记 / 资料 / 可引文献三个分组，不再有「当前段的材料」那一块）：这一章能用的笔记挂在这里，某条笔记「用没用上」由正文派生——摘录标题或引用键出现在正文里就标「已引」，并标出在第几段，不随光标段落闪动。富文本支持：工具栏加粗 / 斜体 / 标题 / 引用 / 列表 / 代码 / 清除、注释、文献引用、行内公式 / 公式块、图题 / 图片 / 表格 / 表题、保存 / 撤销 / 重做；外部粘贴按纯文本、安全富文本清洗，支持图片、Markdown 表格、Word / Excel 表格；图片与表格自动带题注槽位（图题在下、表题在上），点击题注原位编辑，空题注在正式内容与导出中只保留编号；编辑器内 `⌘F` 查找替换。
- **章节大纲**：手动新增/调整多级章节，设置写作要求与目标字数，关联笔记/资料/可引文献；支持导入 Markdown 标题、上传的 Word 标题大纲（替换或追加），以及 AI 建议大纲（预览确认后写入）。
- **AI 初稿**：按章节流式生成，先生成预览，确认后才写入草稿，不覆盖已有内容。
- **AI 修订选中**：只修改草稿中选中的文字，原文/修改后对比预览，应用或放弃；应用前自动保存历史版本。
- **保存与版本**：编辑改动 700ms 防抖自动保存；工具栏「保存」与 `⌘S` 会立即清空等待中的防抖计时并把全部待保存修改落盘（弹出「已保存」提示），`⇧⌘S` 手动创建版本快照；版本对比与恢复（恢复前自动备份，不删除任何历史版本）。历史抽屉可按「全部 / 手动 / 自动」筛选，勾选任意两个版本互相比对（只列出有差异的章节），也可以点单个版本与当前内容对比。
- **导出**：Markdown 与 DOCX（Word），支持 GB/T 7714-2015（顺序编码制）与 APA 7 引用样式切换；正文中的 `[[cite:文献键]]` 会通过本机 Zotero 生成规范文内引用与参考文献，并校验引用是否在文献池内。「导出 ▾」里可选**范围**（整书 / 当前章节 / 所选章节；父章节连同子章节一起导出，参考文献按导出范围重新编号）与本次导出的引用样式（不改动项目设置），并在导出前**预览** Markdown 与引用问题清单。只勾选子章节时，该子章节连同其下级会提升为本次导出范围的顶层（「导出当前章节…」对子章节同样有效）；范围或样式变了，旧预览会自动作废，避免照着旧内容导出新范围；一个章节都没勾时明确提示「请至少勾选一个章节」并禁用导出与预览。
- **本地存储与数据保护**：数据保存在 `~/.dsh/writing-desk`（可用环境变量 `WRITING_DESK_DATA_DIR` 覆盖）。项目内 `files.json` 只存资料元数据，提取文字放在 `filesText/<fid>.txt`（旧数据首次读取时自动迁移）；`outline.json` 只存章节结构（标题、写作要求、目标字数、关联材料、定稿标记、子章节），每章正文主文档存为 `chapters/<章节ID>.json`（结构化富文本 doc），同时写出派生的 `chapters/<章节ID>.md` 兼容缓存（旧格式首次读取时自动拆分，原文件备份为 `outline.json.pre-split-<时间戳>`；被删除或清空的草稿移入 `.trash/chapters`；章节文件缺失时告警并按空草稿处理，不阻塞打开项目）。`project.json` 带 `schemaVersion` 与 `outlineRevision`，大纲保存采用乐观锁，冲突返回 409 并提示刷新。JSON 损坏时会改名备份为 `*.corrupt-*` 并明确报错，不再静默当空数据。删除项目/资料/笔记采用软删除或备份：项目移至 `~/.dsh/writing-desk/trash/projects`，笔记与资料备份到项目内 `.trash/notes` 与 `.trash/files`（资料备份含原件、提取文字与 `meta.json`）。用默认应用打开本地笔记时，若检测到外部修改会先回读同步到 `notes.json` 再打开。
- **回收站**：首页与项目顶栏都有「回收站」入口，按项目 / 笔记 / 资料分组展示已删除内容，可单项「恢复」或「清空回收站」。恢复项目会连同其笔记、资料、大纲与版本一并还原；恢复笔记/资料会回到原项目（恢复后需在章节中重新关联，原关联在删除时已清理）。
- **长任务通知**：资料上传、全文初稿、Zotero 批注导入、导出都会在底部弹出带进度条的通知，可随时取消；上传进度与取消都在底部进度通知里。
- **可访问性与宽度预算**：弹窗带焦点陷阱、`aria-modal`、标题关联与焦点归还，打开期间背景不可聚焦；下拉菜单与历史抽屉支持键盘操作（Esc / ↑↓ / Tab）；按钮有键盘焦点样式。宽度按「正文纸面优先」求解（`src/client/19i-pane-resize.js`，规则见设计稿 §2.2 v2）：纸面恒定 ≥ 480px（计划条开合不影响），不够时按「临时压窄两侧栏（材料→大纲，只到 230 / 200）→ 段落板降级为正文上方段落条 → 收材料栏 → 收大纲栏」自动让位，宽度回来后恢复偏好；自动收起只改运行时状态不写偏好，用户手动关掉的栏不会被预算重新打开。`data-narrow` 断点（<940 / <760）只做 CSS 收紧，不再自动收栏。大纲 / 材料 / 段落板宽度可拖拽、双击复位并写入 `panePrefs`。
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
node scripts/build-client.mjs                            # 由 src/shared/*.js + src/client/*.js + src/editor（editor-bundle.mjs）生成 client.js bundle
node scripts/client-state-test.mjs                       # 客户端状态 S 的分组约束（data / ui / transient / cache）
node scripts/rich-text-test.mjs                          # 富文本纯函数：Markdown↔doc、引用/注释、粘贴解析、表格对齐、题注展示与导出
node scripts/editor-block-test.mjs                       # 编辑器块级对象插入/粘贴后的光标落点、撤销/重做状态
node scripts/academic-test.mjs                           # 学术对象导出：引用样式、图题/表题、多文献/同上引用
node scripts/longtext-test.mjs                           # 长文正确性与性能回归
node scripts/client-save-queue-test.mjs                  # 保存队列：串行、防抖、失败重试、按章保存（doc / draft / comments）、409 冲突两条分支、切换项目
node scripts/client-outline-test.mjs                     # 章节树定位 / 重排的纯 Node 回归测试
node scripts/client-phase4-test.mjs                      # 导出范围、范围内引用检查、历史版本筛选 / 比对选择的纯 Node 回归测试
node scripts/client-board-test.mjs                       # 整理页三栏：右→中挂接 / 中→左改挂 / 调序 / 未归类 / 生成计划条目 / AI 排序 / 无大纲提示
node scripts/client-budget-test.mjs                      # 宽度预算 v2（压窄 → 段落条 → 收材料 → 收大纲）
node scripts/client-source-locate-test.mjs               # 文件段落「回到原文」的文本定位与高亮
node scripts/file-sources-test.mjs                       # Word / Markdown 切块候选与采纳
node scripts/zotero-adopt-test.mjs                       # 旧主题迁移、整理视图列顺序、Zotero 挑选采纳
WRITING_DESK_DISABLE_OPEN=1 node scripts/host-test.mjs   # 真实 Zotero MCP + 模拟 LLM 的 HTTP 全流程冒烟测试（含流式上传、Range、打开路由、范围导出、批注挑选 / 采纳、列顺序与旧主题迁移、文件来源候选与采纳、Zotero 改动检查 / 同步、同页合并、AI 相关性排序、回收站恢复、快照去重与保留、写队列、草稿拆分与按章保存）
npm test                                                 # 构建后依次运行以上全部测试
```

## 开发约定（接手开发请先读）

- **仓库与分支**：远程 `https://github.com/CLnum42/dsh-writing-desk`（私有），主分支 `main`；改动完成并测试通过后提交推送。
- **不要直接编辑 `client.js`**：它由 `src/shared/*.js` + `src/client/*.js` 生成；改客户端请改 `src/client/` 下对应模块，再运行 `node scripts/build-client.mjs`。
- **客户端模块共用一个闭包**：`src/client/*.js` 拼接后同处一个函数作用域，模块级的 `const / let / function` 不要用全局对象的名字（`CSS`、`JSON`、`document`、`window`…），否则会遮蔽全局对象——曾因样式常量叫 `CSS` 遮蔽了 `CSS.escape`，导致导出弹窗勾选后刷新中断、摘要冻结。样式常量现名 `STYLE_SHEET`。
- **面板偏好只记用户显式操作**：窄窗口 / 宽度预算的自动收起只改运行时状态，不写 localStorage；`saveUiPrefs()` 写的是 `panePrefs`（用户显式开关与拖拽宽度），所以切标签页、关引导条等任何保存都不会把自动收起固化。界面偏好（`noteView` / `boardHideUsed` / `boardChapterId` / `bodyFont` 等）按项目保存。
- **后端模块边界**：`index.js` 只做装配；新接口加到 `src/api/` 对应领域模块，并在 `src/router.js` 路由表登记（第 4 列写调用约定：`json` 缺省 / `raw` / `stream` / `export`，`dispatch` 只按约定分支）；写项目数据一律走 `store.withProject(id, fn)` 串行队列并调用 `store` 的读写方法，不要绕过存储层直写 JSON——**读改写必须入队**，耗时的外部调用（LLM、Zotero、导出）放在队列外。
- **服务端与客户端共用的纯函数放 `src/shared/`**（如 `outline-core.js` 的 `countWords` / `flattenOutline` / `findChapter`）：服务端 `import`，构建脚本拼进 `client.js`；不要在两边各写一份。
- **客户端状态分四组**：`S.data`（服务端数据）/ `S.ui`（视图与偏好）/ `S.transient`（临时状态）/ `S.cache`（懒加载缓存）。新增字段必须放进其中一组并在这里登记，`scripts/client-state-test.mjs` 会检查：状态字面量与分组表一致、没有扁平的 `S.<字段>`、没有 `S[...]` 动态下标、没有访问不存在的字段。
- **环境变量开关集中在 `src/config.js`**（Zotero MCP 地址、pdftotext 路径、两个 `WRITING_DESK_DISABLE_*` 测试开关）；不要在模块里散着读 `process.env`。
- **重绘优先走分区局部更新**：带 `data-region` 的分区（`outline` 大纲面板 / `center` 中栏 / `materials` 材料面板 / `lib` 资料库 / `history` 历史抽屉）由 `refreshRegion(name)`、`refreshRegions(names)` 就地重绘，保留分区内的滚动位置与焦点；宿主不在就跳过，一个都没有才回退整树 `render()`。章节相关的变化（选中、增删、移动、定稿、导入、恢复、挂接材料）统一用 `refreshChapterView()`。整树 `render()` 只留给结构性变化（模式与面板切换、打开项目、回首页、历史抽屉开关、窄窗口等级变化）。新功能默认走局部更新。
- **草稿存储与按章保存**：`outline.json` 只存结构（节点带 `draftHash`），每章富文本主文档是 `chapters/<章节ID>.json`，同时写派生的 `chapters/<章节ID>.md` 兼容缓存；`store.getOutline` 负责水合，`store.saveOutline` 逐章比对落盘（被移除或清空的章节文件移入 `.trash/chapters`）。版本快照仍内联整书草稿，恢复时经 `saveOutline` 写回章节文件。客户端保存队列维护一份「上次同步快照」（`markOutlineSynced()`）：富文本 doc 变了走 `PUT /projects/:id/chapters/:cid/doc`（带 `baseHash`），纯文本 `draft` 变了走 `PUT /projects/:id/chapters/:cid/draft`（带 `baseHash`，服务端指纹不一致返回 409 `CHAPTER_CONFLICT`），注释变了走 `PUT /projects/:id/chapters/:cid/comments`，只有结构变了才整棵 `PUT /outline`（带 `baseRevision`，冲突仍是 409 `OUTLINE_CONFLICT`）。**凡是用服务端返回的大纲整体替换 `S.data.outline` 之后，都必须调用 `markOutlineSynced()`**（打开项目、恢复版本、导入大纲、删除资料/笔记后服务端回传的大纲、冲突选「采用最新内容」），否则下一次保存会退化成整棵 PUT。
- **保护真实用户数据**：`~/.dsh/writing-desk` 保存着用户的真实项目，开发/调试不要修改、删除或清空其中的项目、笔记、资料和回收站。自动化测试使用独立临时数据目录（`host-test.mjs` 使用 `/tmp/wd-test-data` 并在开始时清理）；手工验证可设置 `WRITING_DESK_DATA_DIR=/tmp/wd-dev-data`，或只创建临时项目并在结束后清理。
- **测试前先构建**：改动客户端后先 `node scripts/build-client.mjs`，再跑 `npm test`（含 `WRITING_DESK_DISABLE_OPEN=1 node scripts/host-test.mjs`，应输出 `ALL OK`）。测试依赖本机 Zotero MCP 运行；如需新的后端功能覆盖，请同步在 `scripts/host-test.mjs` 增加断言。
- **安装生效**：测试通过后先完全退出 DeepSeek Harness，再执行 `rsync -a --delete --delete-excluded --exclude .git --exclude node_modules ./ ~/.dsh/profiles/desktop/node_modules/dsh-writing-desk/` 并重新打开应用验证；仅刷新页面或关闭窗口不会加载新代码。不要用不带 excludes 的 rsync 把 `.git`、`node_modules` 带进安装副本（旧的 `.git` 副本没有运行作用，应清理）。
- **兼容性**：改动持久化格式时保持对旧数据的兼容或自动迁移（参考 `src/store.js` 中的 `schemaVersion` 与迁移逻辑）；接口错误响应尽量保留 `code`、`currentRevision` 等字段，避免破坏客户端对 409 冲突等情况的处理。

## 目录结构

- `index.js`：精简后的宿主 Cordis 插件入口，只负责装配存储、Zotero 客户端、路由与注册 `/api/writing-desk`。
- `src/router.js`：模块级路由表（方法、路径正则、处理器、调用约定）与统一分发/错误处理。
- `src/trash.js`：回收站服务（备份、列表、恢复、清空）。
- `src/api/`：按领域拆分的接口处理器——`shared.js`、`meta.js`（健康检查/项目/文献同步）、`notes.js`、`files.js`、`outline.js`（大纲/生成/修订）、`versions.js`（版本/引用校验/导出）、`trash.js`。
- `src/store.js`（本地存储与项目级写队列；`outline.json` 只存结构、每章富文本主文档 `chapters/<id>.json` + 派生 `chapters/<id>.md` 缓存，读取时自动拆分旧格式并水合）、`src/util.js`、`src/http.js`、`src/config.js`（环境变量开关）、`src/sse.js`（SSE 样板：`openSse`）、`src/open.js`（Zotero/默认应用打开与本地笔记同步）、`src/zotero-sync.js`（Zotero 抓取 / 候选 / 采纳 / 改动检查与同步）、`src/zotero-html.js`（Zotero 笔记 HTML → Markdown）、`src/note-order.js`（整理页各章顺序与 AI 排序理由）、`src/note-merge.js` / `src/note-rank.js`（同页合并与相关性排序）、`src/legacy-topics.js`（旧主题层一次性迁移）、`src/file-sources.js`（Word / Markdown / 纯文本切块候选与采纳）、`src/versions.js`（快照：内容未变则跳过、自动快照只留最近 20 个）、`src/zotero.js`（MCP 客户端）、`src/outline.js`、`src/files.js`（docx/txt 解析）、`src/citations.js`、`src/academic.js`（学术对象导出：图题/表题/引用）、`src/docx.js`（DOCX 生成）、`src/llm.js`、`src/prompts.js`。
- `src/shared/`：服务端与客户端共用的纯函数（`outline-core.js`、`rich-text.js`、`paste-format.js`、`citations-format.js`）；服务端 `import`，构建脚本按 `shared-source.mjs` 规则拼进 `client.js`。
- `src/editor/`：ProseMirror 编辑器源码（`schema.js`、`index.js`、`paste.js`、`caption-edit.js`），由 `scripts/editor-bundle.mjs` 用 esbuild 打成 IIFE `__WD_RICH_EDITOR__` 内嵌进 `client.js`。
- `src/client/`：客户端模块源码（`01-常量`、`01a-样式表`、`04-状态`、`06-保存队列` … `19b-大纲` / `19c-编辑框` / `19d-材料` / `19e-资料库` / `19g-库详情` / `19h-段落板` / `19i-面板宽度与预算` / `19j-选区工具条` / `19k-AI 浮层` / `19l-纸面镜像` / `19m-Zotero 挑选` / `19n-整理页三栏` / `19o-回到原文` / `19p-Zotero 改动同步` / `19pa-注释` / `19q-纸面` / `19r-正文连续视图` / `19s-四段导航` / `19t-富文本编辑器生命周期` / `19u-富文本章节/全文` … `22-插件入口`）；`scripts/build-client.mjs` 按序号拼接 `src/shared/*.js` + `src/client/*.js`（并嵌入 `src/editor/` bundle）为 `client.js`。请修改 `src/client/` 或 `src/editor/` 下的源文件后重新运行构建脚本，不要直接编辑生成的 `client.js`。
- `scripts/`：`build-client.mjs`（拼接客户端模块并嵌入编辑器 bundle）、`editor-bundle.mjs`（esbuild 打包 ProseMirror）、`shared-source.mjs`（共用纯函数源码转换）与测试脚本（清单见「开发与测试」）；`repair-truncated-notes.mjs` 为一次性数据修复脚本（需要时手动运行）。
- `docs/`：`四段工作流改版设计稿.md`（**四段工作流现行口径**，P0–P5 实施记录 + 后续富文本变更说明）；`富文本改造方案.md`（富文本架构与实施记录，落地差异见文末）；`写作界面改版设计稿.md`、`章节为中心改造方案.md`（历史设计文档）。
- `client.js`：由 `src/client/*.js` 自动生成的浏览器入口（`window.__ModuleLoader__`），注册 `sidebar.panellist` 与 `main` 槽位。
- `cordis.patch.yml`：向 profile 注入宿主插件行。
