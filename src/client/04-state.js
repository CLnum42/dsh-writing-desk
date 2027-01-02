    /* ───────────────────────── App state ───────────────────────── */
    /* 纸面主题（批次 8）：8 种具体纸色 + 2 个自动模式（auto 跟随宿主 / auto-time 时段自动）。
       ink / nightblue 是深色纸色：整站切到深色令牌（data-wd-theme="dark"），纸色令牌再在 .wd-app[data-paper] 上覆盖。 */
    const WD_PAPER_THEMES = ['xuan', 'warm', 'ivory', 'bamboo', 'lotus', 'gujuan', 'ink', 'nightblue'];
    const WD_DARK_PAPER_THEMES = ['ink', 'nightblue'];
    const WD_PAPER_THEME_VALUES = ['auto', 'auto-time'].concat(WD_PAPER_THEMES);
    function isDarkPaperTheme(key) { return WD_DARK_PAPER_THEMES.includes(key) }
    /* 全部状态按归属分四组，新增字段必须放进其中一组（scripts/client-state-test.mjs 会检查）：
       data=服务端数据本地副本（API 返回后整体替换）；ui=视图与用户偏好；transient=一次交互期间的临时状态（离开项目清空）；cache=懒加载缓存（数据变更时失效）。 */
    const S = {
      data: {
        health: null, models: [], zoteroCollections: null,
        backupHealth: null,        // GET /data/health：首页备份健康提醒（只读、可忽略）
        dataDir: '', dataLocation: null, projects: [], project: null, stats: null,
        refs: [], notes: [], files: [], versions: [], planVersions: [], outline: [],
        outlineRevision: 0, planRevision: 0,
        reviewList: { schema: 1, items: {} },  // P0-3 修订清单：项目级 review-list.json 的本地副本（只含已忽略 / 已解决）
      },
      ui: {
        model: null,
        view: 'home',
        writingCalendarProject: 'all', // 首页写作记录：按项目筛选（'all' = 全部项目）
        writingCalendarDay: '',        // 首页写作记录：当前点开明细的日期 YYYY-MM-DD
        mode: 'write',            // 'write' | 'library'
        libTab: 'notes',          // ① 素材类别：notes（我的笔记）| refs（文献批注）| chats（AI 对话）
        leftOpen: true,
        rightOpen: true,
        focusMode: false,
        historyOpen: false,
        matTab: 'plan',            // ③ 章节右栏页签：plan（大纲规划，默认：只读复用大纲规划稿 + 笔记链接 + 范围搜索）| lit（文献批注：文献列表 / 批注列表）| comments（正文注释）
        nextStepDismissed: false,
        selectedChapterId: null,
        collapsed: {},            // 大纲折叠状态：chapterId -> true
        noteFilter: '',
        fileFilter: '',
        fileTypeFilter: '',
        chatScope: 'all',
        chatFilter: '',
        refFilter: '',
        refCollectionKey: '',     // 引用左栏：当前选中的 Zotero 集合键；'' = 全部文献
        refTypeFilters: [],       // 引用左栏：文献类型筛选（多选 OR，Zotero itemType）
        refTagFilters: [],        // 引用左栏：Zotero 标签筛选（多选 AND）
        refOnlyCited: false,      // 引用左栏：只看当前章节正文已引
        refOnlyChapter: false,    // 引用左栏：只看当前章节可引范围
        refNavOpen: true,         // 引用左栏分类目录是否展开（按项目记住；窄窗口自动改为抽屉）
        refCollapsed: {},         // 引用左栏集合树折叠：collectionKey -> true
        noteScope: 'all',          // ① 笔记左栏「视图」：all（全部笔记）| inbox（收件箱，未标已整理）| processed（已整理）
        noteTagFilters: [],        // ① 笔记主题标签筛选（可多选，组内 AND；'__none__' = 未标主题）
        noteSourceFilters: [],     // ① 笔记来源筛选（可多选，组内 OR）：file | image | ai-chat | local（Zotero 笔记改由「文献」单选筛选）
        noteLitFilter: '',         // ① 笔记左栏 / ② 大纲右栏文献筛选：'' = 不限；其它 = 所属文献条目 key（source.itemKey，单选，再点取消）
        noteChapterFilter: '',     // ① 笔记章节归属筛选：'' = 不限；'__none__' = 未挂章节；其它 = 章节节点 id
        noteNavOpen: true,         // ① 笔记左栏分类目录是否展开（按项目记住；窄窗口自动改为抽屉）
        noteKindFilter: 'all',    // ① 笔记左栏「类型」/ ② 大纲右栏类型筛选：all | zotero-note | file | image | local
        noteSort: 'updated',      // ① 笔记排序：updated | title | page
        noteColorFilter: '',       // ① 笔记左栏「颜色」/ ② 大纲右栏：只看某个颜色（hex）或 'none'（无颜色）；'' = 全部
        noteView: 'list',         // ① 笔记 / ② 大纲呈现：list（① 笔记）| board（② 大纲：左大纲 / 中统一规划稿编辑器 / 右全部笔记）
        boardNoteScope: 'all',     // ② 大纲右栏我的笔记范围：all 全部 | unused 未归类 | chapter 已挂本章
        boardPoolKind: 'notes',   // ② 大纲右栏「材料」池的类型：notes（我的笔记，默认）| annos（文献批注，与 ③ 文献批注共用）| chats（对话）
        boardChatFilter: '',      // ② 大纲右栏「材料 → 对话」：关键词筛选
        boardChatScope: 'all',    // ② 大纲右栏「材料 → 对话」：对象范围 all | chapter | full | material | project | starred
        boardChatSort: 'updated', // ② 大纲右栏「材料 → 对话」：排序 updated 最近更新 | title 标题 | messages 消息数
        orgPicked: false,         // ② 大纲是否已在左栏显式点选过章节（没点过就不预设投放目标；选中项与 ③ 章节页共用 selectedChapterId）
        fileSort: 'name',         // 资料文件：name | size | updated
        refSort: 'year',          // 资料页签：year | yearAsc | title
        versionFilter: 'all',     // 历史版本筛选
        libDetail: null,          // ① 笔记右栏正在阅读/编辑的条目：{ kind: 'note'|'file'|'ref', id }
        helperOpen: false,        // 旧版写作辅助折叠区偏好：仅兼容读取，界面已不再使用
        rightWidth: 320,          // 右栏宽度（px，材料面板 / 整理池 / 正文检查共用，可拖动分隔条调整，按项目记住）
        outlineWidth: 260,        // 大纲栏宽度（px，可拖动分隔条调整，按项目记住）
        refsShowAll: false,       // 材料区「可引文献」是否已展开全部（默认只列前 10 条）
        paperTheme: 'xuan',       // P4 外观 · 纸面主题（批次 8）：'auto' 跟随宿主 | 'auto-time' 时段自动（白天宣纸 / 夜间灯下墨）| 纸色：'xuan' 宣纸（默认）| 'warm' 暖纸 | 'ivory' 象牙白 | 'bamboo' 竹青 | 'lotus' 藕荷 | 'gujuan' 古卷 | 'ink' 灯下墨 | 'nightblue' 夜读蓝；正文字体随纸色（宣纸等 = 宋体，暖纸 / 象牙白 = 界面黑体）
        firstLineIndent: true,    // P4 外观 · 正文首行缩进 2 字符（只影响显示）
        paperGrain: true,         // P4 外观 · 纸纹微噪点
        noteNavTagOpen: undefined, // A9：① 左栏主题标签组是否展开（undefined = 默认：有生效筛选时展开）
        bodyPane: true,            // ④ 全文视图右栏是否展开（按项目记住）
        bodyRightTab: 'comments',  // ④ 全稿右栏页签：comments（注释，首次默认，之后记忆上次）| cites（全稿引用清单与需处理项）
        shellOverlay: true,        // 自动收起 DSH 侧栏；可在「设置 → 写作习惯」关闭
        focusPane: '',             // #17 专注模式覆盖面板：'' | 'left' | 'right'
        lastSettingsPanel: '',
        textLintFilter: 'all',
        aiChatMode: 'chapter',
        assistantFull: false,     // AI 助手全屏工作台：true 时工作区整屏换成三栏工作台（左对话 / 中对话 / 右范围账本）
        aiw: { open: false, target: null, targetKey: '', actionId: '', requirement: '', customInstruction: '', applyMode: '', viewKey: '', drafts: {} }, // 统一 AI 写作面板配置与按目标草稿（viewKey 绑定打开时所属视图）
        awStudio: {
          left: true,             // 三栏工作台：左栏（对话列表）是否展开
          right: true,            // 三栏工作台：右栏（范围账本）是否展开
          leftW: 256,             // 三栏工作台：左栏（对话列表）宽度（可拖到窗口一半，做双栏对照）
          rightW: 332,            // 三栏工作台：右栏（来源列表）宽度（同上）
          narrow: 'center',       // 窄窗（<980）只显示一栏：'left' | 'center' | 'right'
          sidePage: '', sideHistoryQuery: '', // 侧栏右栏内部页面（'' 对话 | history 对话历史 | sources 来源选择）与历史页搜索词
          sourceQuery: '', sourceExpanded: {}, sourceOnlySelected: false, // 来源面板（全屏右栏与侧栏来源页共用）：搜索词（含笔记全文）/ 已展开分组 / 只看已选
          sourceQueue: null,      // 来源勾选串行保存队列（Promise，内部）
          focusComposer: false,   // 下一次渲染后把焦点交给中栏输入框（打开 / 新建 / 切换会话时）
          digestType: 'keypoints', // P2 素材整理类型（keypoints / group / argument / duplicate / outline）
          cardStack: [],          // 右栏引用卡片栈（栈顶显示；关闭即恢复范围账本）；元素是回执/来源 ref 对象
          cardRestore: null,      // 打开卡片前的右栏快照：{ right, narrow, ledgerTop }；关闭时原样恢复
          receiptMsgId: '',       // 账本回执当前查看的是哪一条用户消息（'' = 最近一轮）
          pickerOpen: false,      // 上下文选择器（19zl）是否打开（仅用于 aria / 焦点标记）
          returnToDock: false,    // 从侧栏「全屏」进入工作台：关闭 / Esc 时恢复侧栏
          rowMenu: '',            // 右栏范围条目展开的「⋯」菜单键：sessionId|kind|id|locKey
          inlineLoc: null,        // 右栏条目内联选段面板：{ key, sessionId, kind, id, title, loading, error, sections, totalMessages, chars, page }
          scopeUndo: null,        // 最近一次范围改动的撤销快照：{ sessionId, label, scope }
        },
      },
      transient: {
        ready: false,
        initError: '',
        fullCheckState: { running: false, lastAt: 0 }, // 项目总览「检查全稿」：是否正在检查 + 上次手动检查时间戳
        healthPending: false,
        backupHealthDismissed: false, // 首页备份健康细条「忽略本次」（仅本次会话）
        locationBusy: false, locationError: '', locationInput: '', locationSuggest: '', // 数据目录引导 / 更改 / 重试 / 降级页暂态（进行中 / 错误 / 路径输入 / 非空目录建议）
        loadingProject: false,
        projectReqSeq: 0,         // 项目选择请求序号：只让最后一次 selectProject 生效
        matPreview: null,         // { kind: 'note' | 'file' | 'ref', id }
        matQuery: '',             // 材料区搜索框内容（搜索即添加：筛选 + 从素材页直接关联）
        matRefQuery: '',          // 文献批注（② 大纲右栏 / ③ 章节右栏共用）：文献筛选词
        matRefType: '',           // 文献批注第一层（文献列表）「筛选排序」：类型筛选（'' 全部 / refTypeLabel 文本）
        matRefSort: '',           // 文献批注第一层（文献列表）「筛选排序」：排序（'' 默认顺序 / title / year / annos）
        matAnnoQuery: '',         // 文献批注第二层（单篇文献的批注列表）：批注搜索词（仅本次会话）
        matAnnoColor: '',         // 文献批注第二层：颜色筛选（'' 全部 / 'none' 无颜色 / 具体色值）
        matAnnoType: '',          // 文献批注第二层：类型筛选（'' 全部 / highlight 等类型键）
        matAnnoSort: '',          // 文献批注第二层「筛选排序」：排序（'' 文档顺序 / page 页码升序）
        matCommentQuery: '',      // ③ 章节右栏「正文注释」搜索词（本次会话保留）
        bodyCommentQuery: '',     // ④ 全稿右栏「注释」搜索词（本次会话保留）
        bodyCiteQuery: '',        // ④ 全稿右栏「引用」搜索词（本次会话保留）
        matRefKey: '',            // 文献批注（② / ③ 共用）：当前展开批注的文献 key（'' = 全部文献列表）
        noteSearchHits: null,     // 笔记清单全文搜索命中：{ q, ids }（服务端按全文筛选后回填，见 scheduleNoteSearch）
        citePinnedKeys: [],        // 刚点击正文引用跳转时临时置顶的文献键列表（章节限定范围之外也能看到）
        dragMaterial: null,        // 正在从右栏拖动的材料：{ kind, id }（供编辑器拖放指示与落点处理）
        caret: null,              // { chapterId, start, end } 上次记录的光标位置
        picker: null,             // 输入 [[ 时的引用选择器状态
        notePicker: null,         // 「挑选笔记」面板（Zotero 批注 / 文件段落）：{ source, scope, fileId, files, candidates, items, sel, colors, type, q, hideImported, focusKey, loading, error }
        aiInstruction: '',        // 生成 / 续写 / 修订共用的内联指令
        aiInstructionChapterId: '', // aiInstruction 所属章节 id（切换章节不串用上一章的要求）
        aiPopOutline: '',         // 起草卡「本节提纲」草稿（生成前可改，按章节隔离）
        aiPopOutlineChapterId: '', // aiPopOutline 所属章节 id
        aiAudit: null,            // 本节 AI 检查状态：{ chapterId, loading, error, result }（只读）
        noteSel: new Set(),       // 素材页·笔记：多选
        noteSelectMode: false,    // 素材页·笔记：选择模式（顶栏「选择」开启，行前才显示复选框）
        fileSel: new Set(),       // 素材页·资料文件：多选
        annoSel: new Set(),       // 批注笔记详情卡：多选条目（用于合并为阅读小结）
        annoSelectMode: false,    // 批注笔记详情卡：选择模式（条目行前显示复选框）
        annoAnchor: '',           // 点批注引用跳到批注笔记详情时要定位 / 高亮的那条批注 annotationId
        dragChapterId: null,      // 大纲拖拽中的章节 id
        preview: null,            // AI 结果预览
        bodyFocusId: null,        // 正文视图里当前聚焦的那一节（与 selectedChapterId 同步，渲染时用）
        previewH: 0.38,           // 预览底部面板高度（占编辑区比例，0.2–0.6）
        previewMin: false,        // 预览是否折叠成一行状态条
        sel: null,                // 正文选区
        activeCommentId: null,    // 当前高亮/正在编辑的注释 id
        abort: null,              // 当前 AI 请求的 AbortController
        saveState: 'saved',
        lastSavedAt: null,
        importProgress: null,
        _importingFiles: false,
        _importingNotes: false,
        _syncingRefs: false,
        versionPicks: [],
        briefOpen: {},            // ③ 章节页「本节简报」折叠状态：chapterId -> true/false（未设置时：无正文默认展开）
        manuscriptAuditModal: null,
        manuscriptAuditBodyEl: null,
        noteLinkModal: null,
        noteLinkBodyEl: null,
        noteLinkConfirmBtn: null,
        noteKeypointsBusy: null,
        classifyModal: null,
        classifyBodyEl: null,
        classifyConfirmBtn: null,
        readingSummaryModal: null,
        readingBodyEl: null,
        readingCancelBtn: null,
        readingRegenBtn: null,
        readingConfirmBtn: null,
        auditBodyEl: null,
        settingsMetaUI: null,
        settingsMetaPending: null,
        libListRefresh: null,
        libNavRefresh: null,
        libBarRefresh: null,
        noteRowEls: new Map(),
        noteLitExpanded: false,   // ① 笔记左栏「文献」筛选是否展开全部
        noteLitQuery: '',         // ① 笔记左栏「文献」筛选内的搜索词（仅本次会话）
        noteShownIds: [],
        libFilterPopEl: null,
        libFilterPopAnchor: null,
        panePrefs: { left: true, right: true, outlineWidth: 260, rightWidth: 320 },
        activePaneLayoutKey: '',
        focusPaneSnapshot: null,
        menuCloser: null,
        outlineLastTitleClick: null,
        heavyMetaTimer: null,
        historyEsc: null,
        libDetailState: null,
        libDetailObjUrl: null,
        libDetailReqSeq: 0,
        zoteroPrefetchPending: [],
        zoteroPrefetchTimer: 0,
        zoteroPrefetchBusy: 0,
        zoteroMediaPid: '',
        paneFit: { left: 0, right: 0 },
        paneManual: { side: '', other: '', W: 0 }, // 四步骤手动拖宽：side 为被拖栏，other 为临时让位栏（只活到开关/重置/下次拖动）
        awFit: { left: 0, right: 0 }, // AI 助手工作台手动拖宽时另一侧临时让位值（不覆盖偏好）
        budgetKey: '',
        budgetAuto: { left: false, right: false },
        selBarEl: null,
        selBarOff: null,
        selBarDismissed: '',
        richSelBarEl: null,
        richSelBarOff: null,
        richSelBarSel: null,
        richSelBarPrompt: false,
        planAi: null, aiwTask: null, aiwEl: null, aiwOff: null, aiwFocusBack: null, aiwSelExpanded: false, aiwBodyHighlight: null, // AI 写作生成 / 预览任务与右栏挂载句柄（仅本次会话）
        aiPopEl: null, aiPopOff: null, awSessionPop: null, // 小浮层句柄；awSessionPop：{ el, anchor, off }（助手侧栏「会话下拉」浮层）
        mirrorTimers: new Map(),
        pickerPaint: null,
        boardDrag: null,
        boardMarkEl: null,
        boardMarkCls: '',
        boardColEls: new Map(),
        boardBarHost: null,
        boardPoolEls: null,
        boardPlanEditors: new Map(),
        boardActivePlanKey: null,
    planScrollMem: {},
    planCaretMem: {},
        boardPlanChrome: null,
        pendingNewCommentId: null,
        currentPaper: { chapterId: null, blocks: [] },
        bodyMounted: new Set(),
        bodyHeights: new Map(),
        bodyObserver: null,
        bodyChecksTimer: null,
        bodyCacheKey: null,
        bodyCiteOpen: '',
        richEditorHandles: new Set(),
        richMediaBlobProject: '',
        richChapterEditors: new Map(),
        richDocStructureSyncing: false,
        activeRichBodyId: null,
        unifiedBodyBar: null,
        activeRichCommentCloser: null,
        activeCommentCitePopCloser: null,
        activeRichCiteCloser: null,
        activeRefPeekCloser: null,
        activeDetailDrawerCloser: null,
        activeDetailDrawerSpec: null,
        activeAnnoPickerCloser: null,
        wdDropCaretEl: null,
        wdDropHintEl: null,
        richToolbarMenuCleanup: null,
        richToolbarMenuAnchor: null,
        inlineCiteState: null,
        inlineCiteDismissed: null,
        textLintModalBody: null,
        aiHistorySaveWarned: false,
        aiDrawer: { open: false, attachChapter: false },
        writingStatsModal: null,
        writingStatsBodyEl: null,
        writingSession: { projectId: '', chapterId: '', dayKey: '', startedAt: 0, baselineWords: 0, timer: null },
        writingCaret: { projectId: '', chapterId: '', offset: 0, pos: null, via: '' },
        writingCaretTimer: null,
        resumeWriting: null,
        homeWcPending: false,
        homeWcForcePending: false,
        focusFullscreenFallback: false,
        aiTasksModalState: null,
        aiTasksBodyEl: null,
        lastWebQuery: '',
        libChatsState: { pid: '', workspace: null, loading: false, error: '', loadedAt: '', editingId: '', editDraft: '', editError: '', saving: '' },
        noteSummaryBusy: null,
        noteTagEditing: '',
        noteTagRenaming: false,   // 左栏标签重命名（逐条 PUT）是否在途：防重入
        noteSearchTimer: null,
        noteSearchSeq: 0,
        importPanelRepaint: null,
        importPanelTabKey: 'zotero',
        importCenterSection: 'zotero',
        pickerEl: null,
        pickerBlurTimer: null,
        qiSeq: 0,
        assistantV2State: {
          open: false,
          freshDraft: false, freshScope: null, freshScopeSet: false, freshContext: null, // 新对话草稿：不预建空会话，发送时才懒建；草稿里手动改过的来源 / 开关（未改时继承上一会话）
          projectId: '',
          workspace: null,
          loading: false,
          error: '',
          busy: '',
          draft: '',
          researchKind: '',
          object: null,
          scrollTop: 0,
          scrollWrote: -1,       // 最近一次「程序写入」的 scrollTop（用来区分用户滚动与程序滚动）
          pendingScrollAnchor: null, chatListStash: null, // 全屏 ↔ 侧栏切换暂存：阅读锚点（消息 key + 视口内偏移）与对话列表 DOM/签名，由下一次列表挂载消费
          paintFrame: 0,         // 流式重绘的 rAF 句柄（一帧最多画一次）
          traceFrame: 0,         // 过程块局部更新的 rAF 句柄
          streamingText: '',
          liveTrace: [],       // 本轮流式期间的「思考与读取过程」事件（系统真实操作）
          liveRefs: [],        // 本轮流式期间已读到的引用（供实时引用 chip / 轨迹预览）
          liveStick: true,
          scrollGestureAt: 0,    // 最近一次用户滚动意图（滚轮 / 触摸 / 按住滚动条 / 键盘）的时间戳；0 = 没有
          refsOpen: false,
          expandedArtifactId: '',
          notice: '',
          lastReceipt: null,
          memories: [],
          memoryLoaded: false,
          cardStack: [],       // 停靠 / 覆盖层助手的引用卡片栈（与全屏工作台栈分开）
          cardOrigin: '',      // 'dock' = 停靠 / 覆盖层助手；空 = 无卡片
          cardTriggerEl: null, // 打开卡片的触发元素（关闭后还焦点；仅本次会话）
          attachments: [],     // 本轮附加：只在下一轮送入，随本轮消息保存进 refs，不进会话 scope
          attachmentNotice: '',
          scopePreview: null,  // 发送前预检：{ key, loading, data, error }
          _scopePreviewTimer: null,   // 预检防抖定时器（内部）
          _scopePreviewInflight: '',  // 正在请求的预检键（同键不重复发，内部）
          pickerSessionId: '', // 上下文选择器当前会话（关闭清空）
          openTriggerEl: null, // 打开侧栏前的焦点元素（用户关闭后归还焦点）
        },
        acUiState: { projectId: '', ignored: {}, collapsed: {}, checked: {}, profileName: '' },
        planFind: { chapterId: '', query: '', results: null, busy: false, open: false, error: '', token: 0, timer: 0 }, // ③ 右栏「大纲规划」范围内搜索：只搜规划正文与规划中链接的笔记全文
        inlineLintPop: null,      // P0-3 行内体检悬停卡片：{ el, timer, handle }
        modalSeq: 0,
        lastSaveOk: true,
        synced: null,
        shortcutsBound: false,
      },
      cache: {
        fileText: {},             // fileId -> 提取出的文本（懒加载）
        noteFull: {},             // noteId -> 笔记全文（列表里只有 120 字预览）
        noteFullPending: new Map(), // noteId -> 进行中的全文请求，避免同一笔记并发重复拉取
        noteFullFailed: new Set(), // noteId -> 本次会话里拉取全文失败的笔记（避免每次重绘反复重试）
        noteFullEpoch: 0,         // 全文缓存代次：清空缓存时递增，丢弃清空之前发出、之后才回来的旧响应
        assistantSourceLowerCache: {}, // noteId -> { raw, preview, lower }，来源面板搜索时避免每次按键都重新小写整篇全文
        writingActivity: null,    // 首页写作记录：GET /data/writing-activity 的跨项目聚合缓存
        writingActivityAt: 0,     // 上次拉取时间戳
        writingActivityError: '', // 上次拉取失败信息（有缓存时不覆盖显示）
        candidateCount: null,     // 导入面板「挑选批注与笔记…」里还没导入的候选数（候选不落盘，打开面板时现算并写进这里；null = 还没算过）
        settingsGitCache: null,
        settingsDataCache: null,
        settingsGitErrorCache: '',
        zoteroMediaMemo: new Map(),
        zoteroMediaReady: new Map(),
        aiWidthCache: null,
        removedCommentUndoCache: new Map(),
        richMediaBlobCache: new Map(),
        textLintState: null,
        aiThreads: new Map(),
        aiThreadSaveChains: new Map(),
        writingStatsCaches: {},
        writingStatsPending: {},
        focusPlusPrefs: null,
        qjPlainCache: new WeakMap(),
        wordCountCache: new Map(),
        draftHashCache: new Map(),
        planStatCache: new Map(),
      },
    }
    /** 当前项目是否已归档（只读）：编辑入口统一用它拦截写入。 */
    function projectIsArchived() { return !!(S.data.project && S.data.project.archivedAt) }

    /* 大纲 / 笔记摘要的唯一写入口：其余模块只读，避免跨文件直写 S.data.outline / S.data.notes。 */
    function setOutlineData(chapters) {
      S.data.outline = Array.isArray(chapters) ? chapters : []
    }

    function appendOutlineRoot(node) {
      if (!Array.isArray(S.data.outline)) S.data.outline = []
      S.data.outline.push(node)
    }

    function setNotesData(notes) {
      if (Array.isArray(notes)) S.data.notes = notes
    }

    /** 详情编辑态的乐观并发基线跟随服务端最新版本，避免同一客户端自判冲突。 */
    const syncOpenNoteBaseUpdatedAt = (noteId, updatedAt) => { const st = noteId && updatedAt && S.transient && S.transient.libDetailState; if (st && st.kind === 'note' && st.id === noteId) st.baseUpdatedAt = updatedAt }
    function updateNoteSummary(noteId, patch) {
      if (!noteId || !patch || !Array.isArray(S.data.notes)) return
      const idx = S.data.notes.findIndex(n => n && n.id === noteId)
      if (idx >= 0) S.data.notes[idx] = { ...S.data.notes[idx], ...patch }
      if (patch.updatedAt) syncOpenNoteBaseUpdatedAt(noteId, patch.updatedAt)
    }

    function replaceNoteSummary(noteId, note) {
      if (!noteId || !note || !Array.isArray(S.data.notes)) return
      const idx = S.data.notes.findIndex(n => n && n.id === noteId)
      if (idx >= 0) S.data.notes[idx] = note
      if (note.updatedAt) syncOpenNoteBaseUpdatedAt(noteId, note.updatedAt)
    }

    function addNoteSummary(note, options) {
      if (!note || !note.id) return
      if (!Array.isArray(S.data.notes)) S.data.notes = []
      const idx = S.data.notes.findIndex(n => n && n.id === note.id)
      if (idx >= 0) {
        if (options && options.merge) S.data.notes[idx] = { ...S.data.notes[idx], ...note }
        else S.data.notes[idx] = note
        return
      }
      if (options && options.unshift) S.data.notes.unshift(note)
      else S.data.notes.push(note)
    }

    function prependNoteSummary(note) {
      if (!note || !note.id) return
      if (!Array.isArray(S.data.notes)) S.data.notes = []
      S.data.notes.unshift(note)
    }

    function removeNoteSummary(noteId) {
      S.data.notes = (Array.isArray(S.data.notes) ? S.data.notes : []).filter(n => n && n.id !== noteId)
    }

    /* 助手工作区状态统一寄存在 S.transient.assistantV2State，这里仅保留同名引用便于调用。 */
    const assistantV2State = S.transient.assistantV2State

    let rootEl = null
    let disposed = false
    let saveTimer = null
    let saveDirty = false
    let toastTimer = null
    const modalStack = []
    const els = {}

    /* ───────────────────────── device / app preferences (#8) ───────────────────────── */

    /**
     * 跨项目的设备级偏好（localStorage）：外观、启动、自动保存延迟、写作台壳。
     * 项目级偏好仍按项目存 writing-desk:ui:<id>；旧偏好第一次读取时自动迁移到本对象。
     */
    const APP_PREFS_KEY = 'writing-desk:appPrefs'
    const DEFAULT_APP_PREFS = Object.freeze({
      paperTheme: 'xuan',
      firstLineIndent: true,
      paperGrain: true,
      startup: 'home',          // 'home' | 'lastProject'
      autoSaveDelay: 700,       // 700 | 1500 | 3000
      shellOverlay: true,
      lastProjectId: '',
      focusParagraph: true,     // 专注模式：默认段落聚焦（当前段浅色高亮，其余段略弱）
      focusHintSeen: false,     // 首次进入专注是否已提示
      // #16 AI 应用级默认（跨项目；项目设置的模型 / 语气 / 术语会覆盖）
      aiDefaultModel: null,     // { provider, model } | null
      aiTone: '',               // 默认学术语气（与 /data/settings 同步，服务端提示词生效）
      aiTerminology: '',        // 默认术语偏好
      aiSendNotes: true,        // 默认允许把挂接笔记送给模型
      aiSendFullText: true,     // 默认允许 ④ 全文对话把全稿正文送给模型
      aiRetainChats: true,      // 是否随项目保存 / 恢复 AI 对话历史（关闭则仅当前会话内存，切项目即清空）
      assistantWorkspaceV2: true, // R6：项目级助手工作区默认开启；关闭回退旧 AI 抽屉与旧入口
      assistantAutoRead: true,    // 批次 3 #1：助手按需延伸阅读项目内材料时默认自动读取并续读（只读、限本项目、单轮 1 次、总 ≤8000 字）；关＝回到确认卡
      // #8 导出默认（导出弹窗初始化时读取，可在弹窗里逐次覆盖）
      exportFormat: 'docx',     // 'docx' | 'md'
      exportScope: 'all',       // 'all' | 'current' | 'selected'
      exportUseProfile: true,   // 默认按项目导出格式排版
      exportTemplate: 'standard', // 取消 Profile 时的旧模板：standard | thesis | manuscript
      exportToc: true,
      exportPageNumbers: true,
      // #8 写作规范与检查：默认导出格式预设（空 = 按项目体裁自动）
      defaultStylePreset: '',
      // #8 编辑器与写作：新建章节默认目标字数
      defaultChapterTarget: 0,
      // #8 本机文字体检规则开关与忽略词
      lintRules: { terminology: true, punctuation: true, typo: true },
      lintIgnoreWords: [],
      // #8 界面密度 / 语言 / 智能引号 / 导出后自动打开 / 快捷键自定义
      uiDensity: 'comfortable',  // 'comfortable' | 'compact'
      uiLanguage: 'auto',        // 'auto'（默认跟随宿主 DSH 语言）| 'zh-CN' | 'en'（写作台独立覆盖；设置 → 外观 第一行）
      smartQuotes: true,         // 直引号自动替换为中文弯引号
      exportOpenAfter: false,    // 导出后把副本写到项目 exports/ 并用系统默认应用打开
      shortcutOverrides: {},     // { [actionId]: 'Mod+Alt+KeyK' }
    })

    function readAppPrefs(source) {
      let raw = null
      if (source !== undefined) raw = source && typeof source === 'object' ? source : null
      else { try { raw = JSON.parse(localStorage.getItem(APP_PREFS_KEY) || 'null') } catch { raw = null } }
      const out = { ...DEFAULT_APP_PREFS }
      out.shortcutOverrides = {}
      if (raw && typeof raw === 'object') {
        if (WD_PAPER_THEME_VALUES.includes(raw.paperTheme)) out.paperTheme = raw.paperTheme
        if (typeof raw.firstLineIndent === 'boolean') out.firstLineIndent = raw.firstLineIndent
        if (typeof raw.paperGrain === 'boolean') out.paperGrain = raw.paperGrain
        if (raw.startup === 'home' || raw.startup === 'lastProject') out.startup = raw.startup
        if ([700, 1500, 3000].includes(Number(raw.autoSaveDelay))) out.autoSaveDelay = Number(raw.autoSaveDelay)
        if (typeof raw.shellOverlay === 'boolean') out.shellOverlay = raw.shellOverlay
        if (typeof raw.lastProjectId === 'string') out.lastProjectId = raw.lastProjectId
        if (typeof raw.focusParagraph === 'boolean') out.focusParagraph = raw.focusParagraph
        else if (typeof raw.focusDim === 'boolean') out.focusParagraph = raw.focusDim
        if (typeof raw.focusHintSeen === 'boolean') out.focusHintSeen = raw.focusHintSeen
        if (raw.aiDefaultModel && typeof raw.aiDefaultModel === 'object' && raw.aiDefaultModel.provider && raw.aiDefaultModel.model) {
          out.aiDefaultModel = { provider: String(raw.aiDefaultModel.provider), model: String(raw.aiDefaultModel.model) }
        } else out.aiDefaultModel = null
        if (typeof raw.aiTone === 'string') out.aiTone = raw.aiTone.slice(0, 500)
        if (typeof raw.aiTerminology === 'string') out.aiTerminology = raw.aiTerminology.slice(0, 1000)
        if (typeof raw.aiSendNotes === 'boolean') out.aiSendNotes = raw.aiSendNotes
        if (typeof raw.aiSendFullText === 'boolean') out.aiSendFullText = raw.aiSendFullText
        if (typeof raw.aiRetainChats === 'boolean') out.aiRetainChats = raw.aiRetainChats
        if (typeof raw.assistantWorkspaceV2 === 'boolean') out.assistantWorkspaceV2 = raw.assistantWorkspaceV2
        if (typeof raw.assistantAutoRead === 'boolean') out.assistantAutoRead = raw.assistantAutoRead
        if (raw.exportFormat === 'docx' || raw.exportFormat === 'md') out.exportFormat = raw.exportFormat
        if (['all', 'current', 'selected'].includes(raw.exportScope)) out.exportScope = raw.exportScope
        if (typeof raw.exportUseProfile === 'boolean') out.exportUseProfile = raw.exportUseProfile
        if (['standard', 'thesis', 'manuscript'].includes(raw.exportTemplate)) out.exportTemplate = raw.exportTemplate
        if (typeof raw.exportToc === 'boolean') out.exportToc = raw.exportToc
        if (typeof raw.exportPageNumbers === 'boolean') out.exportPageNumbers = raw.exportPageNumbers
        if (typeof raw.defaultStylePreset === 'string') out.defaultStylePreset = raw.defaultStylePreset.slice(0, 80)
        if (Number.isFinite(Number(raw.defaultChapterTarget)) && Number(raw.defaultChapterTarget) >= 0) out.defaultChapterTarget = Math.min(1000000, Math.round(Number(raw.defaultChapterTarget)))
        if (raw.lintRules && typeof raw.lintRules === 'object') {
          out.lintRules = {
            terminology: raw.lintRules.terminology !== false,
            punctuation: raw.lintRules.punctuation !== false,
            typo: raw.lintRules.typo !== false,
          }
        }
        if (Array.isArray(raw.lintIgnoreWords)) out.lintIgnoreWords = raw.lintIgnoreWords.map(x => String(x || '').trim()).filter(Boolean).slice(0, 200)
        if (raw.uiDensity === 'compact' || raw.uiDensity === 'comfortable') out.uiDensity = raw.uiDensity
        out.uiLanguage = raw.uiLanguage === 'en' ? 'en' : raw.uiLanguage === 'zh-CN' ? 'zh-CN' : 'auto'
        if (typeof raw.smartQuotes === 'boolean') out.smartQuotes = raw.smartQuotes
        if (typeof raw.exportOpenAfter === 'boolean') out.exportOpenAfter = raw.exportOpenAfter
        if (raw.shortcutOverrides && typeof raw.shortcutOverrides === 'object') {
          out.shortcutOverrides = sanitizeShortcutOverrides(raw.shortcutOverrides)
        }
      }
      return out
    }

    function hasAppPref(key) {
      try {
        const raw = JSON.parse(localStorage.getItem(APP_PREFS_KEY) || 'null')
        return !!(raw && typeof raw === 'object' && Object.prototype.hasOwnProperty.call(raw, key))
      } catch { return false }
    }

    function saveAppPrefs(patch) {
      const next = { ...readAppPrefs(), ...(patch || {}) }
      try { localStorage.setItem(APP_PREFS_KEY, JSON.stringify(next)) } catch { /* ignore */ }
      return next
    }

    /** 整份替换应用偏好（设置包导入用）：先经 readAppPrefs 规范化。 */
    function replaceAppPrefs(source) {
      const next = readAppPrefs(source && typeof source === 'object' ? source : {})
      try { localStorage.setItem(APP_PREFS_KEY, JSON.stringify(next)) } catch { /* ignore */ }
      return next
    }

    /** 上次选用的生成模型（localStorage: wd:model）。 */
    function readSavedModel() {
      try { return JSON.parse(localStorage.getItem(MODEL_KEY) || 'null') } catch { return null }
    }
    function saveModelPref(model) {
      try { localStorage.setItem(MODEL_KEY, JSON.stringify(model || null)) } catch { /* ignore */ }
    }

    function appPref(key, fallback) {
      const ap = readAppPrefs()
      return Object.prototype.hasOwnProperty.call(ap, key) ? ap[key] : fallback
    }

    /** R6 升级：把此前默认关闭的 R3 预览开关一次性切到「默认开」。用户之后仍可在设置里关闭并保持。 */
    function migrateR6AssistantDefaultOn() {
      try {
        const marker = 'writing-desk:r6AssistantDefaultOn'
        if (localStorage.getItem(marker) === '1') return false
        saveAppPrefs({ assistantWorkspaceV2: true })
        localStorage.setItem(marker, '1')
        return true
      } catch { return false }
    }

    function appPrefAutoSaveMs() {
      const ap = readAppPrefs()
      return [700, 1500, 3000].includes(Number(ap.autoSaveDelay)) ? Number(ap.autoSaveDelay) : 700
    }

    function modelValue(m) { return m ? `${m.provider}\u0000${m.model}` : '' }

    function requireModel() {
      if (S.ui.model && S.ui.model.provider && S.ui.model.model) return true
      toast(tr('common.selectModelAtTopRight'), 'warn')
      return false
    }

    const TOAST_MS = { err: 6500, warn: 5200 }

    /** 通知容器（toast 与进度通知共用，不重复创建）。 */
    function toastHost() {
      let host = document.getElementById('wd-toasts')
      if (!host) {
        host = h('div', { id: 'wd-toasts', class: 'wd-toasts', role: 'status', 'aria-live': 'polite' })
        document.body.appendChild(host)
      }
      return host
    }

    /**
     * 通知。opts.action = { label, onClick } 时附带操作按钮（点击后默认收起提示，action.dismiss=false 可保留）；
     * opts.sticky 时不自动消失；opts.duration 覆盖停留时长。带操作或常驻的提示只能通过「×」关闭。
     */
