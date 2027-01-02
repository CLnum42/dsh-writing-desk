    /* ───────────────────────── 样式表 · 写作动线 / 窄窗口适配 / 笔记采纳 / 整理视图三栏 / AI 排序与核心观点 ───────────────────────── */
    const STYLE_SHEET_PART_3 = `
/* —— 第 2 期：写作动线 —— */
.wd-outline-foot { flex: none; display: flex; flex-direction: column; align-items: stretch; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-pane); }
.wd-outline-foot-row { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-outline-foot-row .grow { flex: 1; min-width: 0; }
.wd-node-dot { margin: 0 var(--wd-s-1) 0 var(--wd-s-1); }
.wd-linkbtn.wd-issue-link { color: var(--wd-warn); }
.wd-ai-bar { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: 0 var(--wd-s-4) var(--wd-s-2); }
.wd-ai-instruction { flex: 1; min-width: 0; height: 26px; font-size: var(--wd-fs-pane); }
.wd-empty-cards { display: flex; gap: var(--wd-s-3); flex-wrap: wrap; justify-content: center; max-width: 720px; }
.wd-empty-card { width: 210px; padding: var(--wd-s-4); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); display: flex; flex-direction: column; gap: var(--wd-s-2); text-align: left; }
.wd-empty-card .t { font-weight: 600; font-size: var(--wd-fs-ui); color: var(--wd-text); }
.wd-empty-card .s { font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.55; flex: 1; }
.wd-chapter-cards { display: flex; flex-direction: column; gap: var(--wd-s-2); width: min(460px, 100%); text-align: left; }
.wd-chapter-card { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); cursor: pointer; font-size: var(--wd-fs-ui); color: var(--wd-text); }
.wd-chapter-card:hover { background: var(--wd-hover); }
.wd-chapter-card .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-btn-label { white-space: nowrap; }
.wd-mat-row[draggable] { cursor: grab; }
/* cite picker（输入 [[ 弹出） */
.wd-citepicker { position: fixed; z-index: var(--wd-z-picker); width: 380px; max-height: 280px; overflow: auto; padding: var(--wd-s-1); background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-menu); }
.wd-cp-head { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-2); margin-bottom: var(--wd-s-1); border-bottom: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-cp-head .grow { flex: 1; min-width: 0; }
.wd-cp-item { padding: var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-sm); cursor: pointer; }
.wd-cp-item.on, .wd-cp-item:hover { background: var(--wd-accent-soft); }
.wd-cp-item .t { font-size: var(--wd-fs-ui); line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-cp-item .s { font-size: var(--wd-fs-micro); color: var(--wd-text3); margin-top: var(--wd-s-1); }
.wd-cp-empty { padding: var(--wd-s-3) var(--wd-s-2); font-size: var(--wd-fs-pane); color: var(--wd-text3); }
/* 批注引用选择器（浮层「换一条批注」）：与引用选择器同一层、同一视觉语言 */
.wd-anno-picker { position: fixed; z-index: var(--wd-z-picker); width: 360px; max-height: 340px; display: flex; flex-direction: column; padding: var(--wd-s-1); background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-pop); }
.wd-anno-picker-head { flex: none; padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-2); margin-bottom: var(--wd-s-1); border-bottom: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text2); }
.wd-anno-picker-tools { flex: none; padding: 0 var(--wd-s-1) var(--wd-s-2); }
.wd-anno-picker-search { width: 100%; height: 28px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-pane); }
.wd-anno-picker-search:focus { border-color: var(--wd-accent); outline: none; }
.wd-anno-picker-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-anno-picker-row { display: flex; flex-direction: column; gap: var(--wd-s-1); width: 100%; padding: var(--wd-s-2) var(--wd-s-2); border: 0; border-radius: var(--wd-r-sm); background: transparent; text-align: left; cursor: pointer; }
.wd-anno-picker-row:hover, .wd-anno-picker-row.is-current { background: var(--wd-accent-soft); }
.wd-anno-picker-quote { font-size: var(--wd-fs-ui); line-height: 1.5; color: var(--wd-text); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-anno-picker-meta { display: flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-anno-picker-src { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-anno-picker-page { flex: none; font-variant-numeric: tabular-nums; }
.wd-anno-picker-empty { padding: var(--wd-s-3) var(--wd-s-2); font-size: var(--wd-fs-pane); color: var(--wd-text3); }
/* 材料选择器 */
.wd-pick-tools { display: flex; align-items: center; gap: var(--wd-s-2); margin-bottom: var(--wd-s-2); }
.wd-pick-list { max-height: 46vh; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-1); }
.wd-pick-group { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-1); font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text2); }
.wd-pick-group > span:first-child { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-pick-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-2); border-radius: var(--wd-r-sm); }
.wd-pick-row:hover { background: var(--wd-hover); }
.wd-pick-row input { margin-top: var(--wd-s-1); flex: none; }
.wd-pick-row.is-out { opacity: .42; }
.wd-pick-mark { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 13px; height: 13px; margin-top: var(--wd-s-1); border-radius: var(--wd-r-xs); font-size: var(--wd-fs-micro); line-height: 1; color: transparent; border: 1px solid var(--wd-border-soft); }
.wd-pick-mark.on { color: var(--wd-accent); border-color: var(--wd-accent); background: var(--wd-accent-soft); font-weight: 700; }
.wd-pick-main { flex: 1; min-width: 0; cursor: pointer; }
.wd-pick-title { font-size: var(--wd-fs-ui); line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-pick-x { font-size: var(--wd-fs-pane); color: var(--wd-text3); margin-top: var(--wd-s-1); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-pick-full { margin-top: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2); background: var(--wd-bg1); border-radius: var(--wd-r-sm); font-size: var(--wd-fs-pane); line-height: 1.7; white-space: pre-wrap; word-break: break-word; max-height: 220px; overflow: auto; }

/* —— 第 3 期：① 笔记三栏（左分类目录 / 中笔记清单 / 右阅读编辑） —— */
.wd-lib-body.notes3 { max-width: none; flex-direction: row; align-items: stretch; gap: var(--wd-s-3); margin: 0; padding: var(--wd-s-3); position: relative; }
.wd-note-nav { flex: 0 0 216px; min-width: 184px; max-width: 236px; min-height: 0; display: flex; flex-direction: column; padding: var(--wd-s-3) var(--wd-s-3) var(--wd-s-4); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); overflow: auto; }
.wd-lib-body.notes3.nav-collapsed > .wd-note-nav { display: none; }
.wd-note-nav-head { flex: none; display: flex; align-items: center; padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-2); }
.wd-note-nav-heading { font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .04em; color: var(--wd-text3); }
.wd-note-nav-backdrop { display: none; }
.wd-note-nav-sec { flex: none; margin-bottom: var(--wd-s-3); }
.wd-note-nav-sec + .wd-note-nav-sec { padding-top: var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); }
.wd-note-nav-title { padding: var(--wd-s-2) var(--wd-s-3); font-size: var(--wd-fs-micro); font-weight: 500; letter-spacing: .04em; color: var(--wd-text3); }
.wd-note-nav-item { display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; border: none; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); padding: var(--wd-s-2) var(--wd-s-3); font-size: var(--wd-fs-ui); line-height: 1.35; text-align: left; cursor: pointer; }
.wd-note-nav-item:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-note-nav-item.active { background: var(--wd-sel-bg); color: var(--wd-accent); font-weight: 600; box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
.wd-note-tag-row { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; }
.wd-note-tag-row > .wd-note-nav-item { flex: 1; min-width: 0; }
.wd-note-tag-rename { flex: none; border: none; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text3); font-size: var(--wd-fs-micro); padding: var(--wd-s-1) var(--wd-s-2); cursor: pointer; opacity: 0; pointer-events: none; transition: var(--wd-t), opacity var(--wd-dur) var(--wd-ease); }
.wd-note-tag-row:hover .wd-note-tag-rename, .wd-note-tag-row:focus-within .wd-note-tag-rename { opacity: 1; pointer-events: auto; }
.wd-note-tag-rename:hover { background: var(--wd-hover); color: var(--wd-text); }
@media (hover: none) { .wd-note-tag-rename { opacity: 1; pointer-events: auto; } }
.wd-note-nav-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-note-nav-n { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; opacity: .72; }
.wd-note-nav-item.active .wd-note-nav-n { color: var(--wd-accent); opacity: 1; }
.wd-note-nav-ch { font-size: var(--wd-fs-pane); }
.wd-note-nav-cand { color: var(--wd-text3); }
/* 引用页左栏：Zotero 集合树（带子集合折叠）与同步行 */
.wd-ref-nav { flex-basis: 220px; }
.wd-ref-chapter-name { padding: 0 var(--wd-s-2) var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-ref-tree-row { display: flex; align-items: center; min-width: 0; }
.wd-ref-tree-row .wd-note-nav-item { flex: 1; min-width: 0; }
.wd-ref-tree-toggle { flex: none; width: 20px; height: 24px; padding: 0; border: none; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
.wd-ref-tree-toggle:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-ref-tree-spacer { flex: none; width: 20px; }
.wd-ref-sync-lbl { flex: 1; min-width: 0; font-size: var(--wd-fs-pane); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-lib-body.notes3 > .wd-left-col { flex: 0 1 380px; min-width: 280px; max-width: 420px; background: var(--wd-bg1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); padding: var(--wd-s-3) var(--wd-s-3); }
.wd-note-list-head { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); min-height: 32px; padding: var(--wd-s-2) var(--wd-s-2) 0; }
.wd-note-list-head-main { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: var(--wd-s-2); overflow: hidden; }
.wd-note-scope-title { min-width: 0; font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-note-scope-count { flex: none; font-size: var(--wd-fs-pane); color: var(--wd-text3); white-space: nowrap; }
.wd-note-list-head .wd-linkbtn { flex: none; font-size: var(--wd-fs-pane); }
.wd-note-list-col .wd-note-tools-row.wd-rp-searchrow { padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-2); gap: var(--wd-s-2); align-items: center; }
/* 清单栏头右端操作簇（四类共用）：选择 / 建议归类 / 新建笔记 / 筛选 / 同步 / 新建对话 —— 统一靠右、同一尺寸 */
.wd-note-actions { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); margin-left: auto; }
.wd-note-actions .wd-btn { padding-left: var(--wd-s-2); padding-right: var(--wd-s-2); white-space: nowrap; }
/* 次要动作（选择 / 导入）弱化为幽灵按钮：只保留文字与图标，只突出右端蓝底的「＋ 新建笔记」 */
.wd-note-actions .wd-btn:not(.wd-btn-primary) { border-color: transparent; background: transparent; color: var(--wd-text2); }
.wd-note-actions .wd-btn:not(.wd-btn-primary):hover:not(:disabled) { background: var(--wd-hover); color: var(--wd-text); }
.wd-note-actions .wd-note-select-btn[aria-pressed="true"], .wd-note-actions .wd-note-select-btn[aria-pressed="true"]:hover:not(:disabled) { background: var(--wd-accent-soft); border-color: transparent; color: var(--wd-accent); }
.wd-note-actions .wd-btn.is-busy { opacity: .6; pointer-events: none; }
.wd-anno-select-btn[aria-pressed="true"] { background: var(--wd-accent-soft); border-color: transparent; color: var(--wd-accent); }
.wd-anno-select-btn[aria-pressed="true"]:hover:not(:disabled) { background: var(--wd-accent-soft); }
.wd-ref-filter-n { flex: none; display: inline-flex; align-items: center; justify-content: center; min-width: 14px; height: 14px; padding: 0 var(--wd-s-1); border-radius: 999px; background: var(--wd-accent); color: var(--wd-bg); font-size: var(--wd-fs-micro); line-height: 1; font-variant-numeric: tabular-nums; }
/* 笔记：整理状态文字页签（全部 / 收件箱 / 已整理）常驻清单栏头下方——无外框、无底色块，选中只留强调色文字 + 2px 底线。 */
.wd-note-state-host { flex: none; padding: var(--wd-s-2) var(--wd-s-2) 0; }
.wd-note-state-seg { display: flex; width: 100%; padding: 0; gap: var(--wd-s-4); background: transparent; border: 0; border-bottom: 1px solid var(--wd-border-soft); border-radius: 0; }
.wd-note-state-seg .wd-seg-btn { flex: 0 0 auto; height: 30px; padding: 0 var(--wd-s-1); gap: var(--wd-s-1); font-size: var(--wd-fs-pane); font-weight: 500; color: var(--wd-text2); background: transparent; border-radius: 0; box-shadow: none; }
.wd-note-state-seg .wd-seg-btn:hover { background: transparent; color: var(--wd-text); }
.wd-note-state-seg .wd-seg-btn.on, .wd-note-state-seg .wd-seg-btn.on:hover { background: transparent; color: var(--wd-accent); font-weight: 600; box-shadow: inset 0 -2px 0 var(--wd-accent); }
.wd-note-state-seg .wd-seg-n { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-note-state-seg .wd-seg-btn.on .wd-seg-n { color: var(--wd-accent); }
/* 批注：颜色色点行（● 黄 12 · ● 蓝 5 …）在搜索行下方 */
.wd-anno-colorbar-host { padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-1); }
/* 文献：上次同步时间降为标题旁的细字行 */
.wd-ref-list-col .wd-ref-sync-lbl { display: block; flex: none; padding: 0 var(--wd-s-2) var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* 文献筛选浮层（类型 / 主题标签多选）：挂 body，点外部 / Esc / 再点按钮关闭 */
.wd-filter-pop { position: fixed; z-index: var(--wd-z-filter); width: 292px; max-width: calc(100vw - 16px); max-height: min(420px, calc(100vh - 24px)); display: flex; flex-direction: column; background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-menu); overflow: hidden; -webkit-app-region: no-drag; }
.wd-filter-pop-head { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-1) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); }
.wd-filter-pop-title { flex: 1; min-width: 0; font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-filter-pop-body { flex: 1 1 auto; min-height: 0; overflow: auto; padding: var(--wd-s-2) var(--wd-s-3); display: flex; flex-direction: column; gap: var(--wd-s-3); }
.wd-filter-pop-sec { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-filter-pop-label { font-size: var(--wd-fs-micro); font-weight: 500; letter-spacing: .04em; color: var(--wd-text3); }
.wd-filter-pop-chips { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); }
.wd-filter-pop-sec.wd-filter-lit .wd-filter-pop-chips { max-height: calc(var(--wd-s-8) * 4); overflow-y: auto; padding-right: var(--wd-s-1); }
.wd-filter-chip { display: inline-flex; align-items: center; gap: var(--wd-s-1); max-width: 100%; min-width: 0; overflow: hidden; height: 26px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); font-size: var(--wd-fs-pane); cursor: pointer; white-space: nowrap; }
.wd-filter-chip-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-filter-chip:hover { border-color: var(--wd-accent); color: var(--wd-accent); }
.wd-filter-chip.on { border-color: var(--wd-accent); background: var(--wd-accent-soft); color: var(--wd-accent); font-weight: 600; }
.wd-filter-chip-n { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-filter-chip.on .wd-filter-chip-n { color: var(--wd-accent); }
.wd-filter-pop-foot { flex: none; padding: var(--wd-s-2) var(--wd-s-3); border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg1); }
.wd-filter-pop-foot-inner { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-filter-pop-foot .grow { flex: 1; }
.wd-note-list-col .wd-left-list { padding: 0 var(--wd-s-2) var(--wd-s-6); }
.wd-note-list-col .wd-batch-host { flex: none; padding: 0 var(--wd-s-2) var(--wd-s-2); }
.wd-note-list-col .wd-batchbar > * { flex: none; white-space: nowrap; }
.wd-lib-detail.wd-lib-detail-empty { align-items: center; justify-content: center; }
.wd-tag-suggest { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); max-height: 110px; overflow: auto; padding: var(--wd-s-1) 0; }
.wd-tag-chip { border: 1px solid var(--wd-border); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); padding: var(--wd-s-1) var(--wd-s-2); font-size: var(--wd-fs-pane); cursor: pointer; }
.wd-tag-chip:hover { border-color: var(--wd-accent); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-form-col { display: flex; flex-direction: column; }
.wd-form-label { font-size: var(--wd-fs-pane); font-weight: 500; color: var(--wd-text2); }

@media (max-width: 1120px) {
  .wd-left { width: 210px; }
  .wd-outline { width: 196px; }
  /* 右栏不写死 width：由 paneWidthPx 内联宽度与纸面预算 paneFit 统一决定（PANE_LIMITS.right.min 为 280，旧 240 规则既被内联覆盖又低于下限） */
}

/* 窄窗口：脚本按插件面板的实际宽度写 data-narrow（1 ≤940，2 ≤760），只做 CSS 收紧；面板开关由纸面预算统一决定（19i） */
.wd-root[data-narrow="1"] .wd-left { width: 210px; }
.wd-root[data-narrow="1"] .wd-lib-body.has-detail > .wd-left-col { flex-basis: 280px; min-width: 210px; }
.wd-root[data-narrow] .wd-outline-total { display: none; }
.wd-root[data-narrow="2"] .wd-left { width: 184px; }
.wd-root[data-narrow="2"] .wd-pane-head { gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-2); }
.wd-root[data-narrow="2"] .wd-home { padding: var(--wd-s-5) var(--wd-s-4) var(--wd-s-10); }
.wd-root[data-narrow="2"] .wd-cards { grid-template-columns: 1fr; }
.wd-root[data-narrow="1"] .wd-flowseg-link { width: 12px; }
.wd-root[data-narrow="1"] .wd-flowseg-btn { padding: 0 var(--wd-s-2); }
.wd-root[data-narrow="1"] .wd-flowseg-label { display: none; }
.wd-root[data-narrow="2"] .wd-flowseg-link { display: none; }
.wd-root[data-narrow="1"] .wd-brand { font-size: var(--wd-fs-ui); gap: var(--wd-s-1); }
.wd-root[data-narrow="1"] .wd-proj-title { font-size: var(--wd-fs-title); padding: var(--wd-s-1) var(--wd-s-2); }
.wd-root[data-narrow="2"] .wd-topbar { gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-2); }
.wd-root[data-narrow="2"] .wd-topbar .wd-seg-btn { padding: 0 var(--wd-s-2); }
.wd-root[data-narrow="2"] .wd-brand > span:last-child { display: none; }
.wd-root[data-narrow="2"] .wd-topbar .wd-brand-home { padding: 0 var(--wd-s-2); }
.wd-root[data-narrow="2"] .wd-topbar .wd-select { max-width: 150px; }
.wd-root[data-narrow="2"] .wd-reqrow { flex-direction: column; align-items: stretch; }
.wd-root[data-narrow="2"] .wd-chapter-head { flex-wrap: wrap; }
.wd-root[data-narrow="2"] .wd-lib-body.has-detail { padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-3); }
.wd-root[data-narrow="2"] .wd-lib-body.has-detail > .wd-left-col { display: none; }
/* ① 笔记三栏：窄窗口先收起左栏分类（改为抽屉），极窄时打开笔记只保留右栏阅读 / 编辑 */
.wd-root[data-narrow="1"] .wd-lib-body.notes3 { gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-3); }
.wd-root[data-narrow="1"] .wd-lib-body.notes3 > .wd-note-nav,
.wd-root[data-narrow="2"] .wd-lib-body.notes3 > .wd-note-nav { display: none; position: absolute; left: 8px; top: 8px; bottom: 10px; z-index: 20; width: 220px; max-width: calc(100% - 16px); box-shadow: var(--wd-shadow-nav); }
.wd-root[data-narrow="1"] .wd-lib-body.notes3.nav-drawer-open > .wd-note-nav,
.wd-root[data-narrow="2"] .wd-lib-body.notes3.nav-drawer-open > .wd-note-nav { display: flex; }
.wd-root[data-narrow="1"] .wd-lib-body.notes3.nav-drawer-open > .wd-note-nav-backdrop,
.wd-root[data-narrow="2"] .wd-lib-body.notes3.nav-drawer-open > .wd-note-nav-backdrop { display: block; position: absolute; inset: 0; z-index: 19; border-radius: var(--wd-r-md); background: var(--wd-scrim-soft); }
.wd-root[data-narrow="1"] .wd-lib-body.notes3 > .wd-left-col { flex: 1 1 280px; min-width: 240px; max-width: none; }
.wd-root[data-narrow="1"] .wd-lib-body.notes3 .wd-lib-detail-empty { display: none; }
.wd-root[data-narrow="1"] .wd-lib-body.notes3:not(.has-detail) > .wd-left-col { flex: 1 1 auto; }
.wd-root[data-narrow="2"] .wd-lib-body.notes3 { padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-3); gap: var(--wd-s-2); }
.wd-root[data-narrow="2"] .wd-lib-body.notes3 > .wd-left-col { flex: 1 1 auto; min-width: 0; max-width: none; }
.wd-root[data-narrow="2"] .wd-lib-body.notes3 .wd-lib-detail-empty { display: none; }
/* 整理视图三栏在窄窗口下只收紧宽度，不收栏：右 → 中拖动是这套布局的核心动作 */
.wd-root[data-narrow="1"] .wd-org-outline { flex-basis: 180px; min-width: 150px; }
.wd-root[data-narrow="1"] .wd-org-pool { flex-basis: 280px; min-width: 240px; }
.wd-root[data-narrow="2"] .wd-lib-body.board { padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-3); }
.wd-root[data-narrow="2"] .wd-org-outline { flex-basis: 148px; min-width: 132px; }
.wd-root[data-narrow="2"] .wd-org-board { min-width: 300px; }
.wd-root[data-narrow="2"] .wd-org-pool { flex-basis: 236px; min-width: 220px; }
.wd-root[data-narrow="2"] .wd-org-bar .wd-faint { display: none; }
.wd-root[data-narrow="2"] .wd-modal { max-width: calc(100vw - 24px); }
/* 宿主侧栏收起时面板贴到窗口左缘：左上角是宿主的红绿灯与侧栏/新建会话按钮，顶栏整体下移让位 */

/* 可访问性：键盘焦点可见、减少动效 */
.wd-btn:focus-visible, .wd-iconbtn:focus-visible, .wd-seg-btn:focus-visible, .wd-tab:focus-visible, .wd-menu-item:focus-visible, .wd-toast-btn:focus-visible, .wd-toast-close:focus-visible, .wd-modal .wd-iconbtn:focus-visible, .wd-sb-railrow:focus-visible, .wd-gutter-dot:focus-visible, .wd-preview-minbar:focus-visible, .wd-preview-grip:focus-visible, .wd-mat-addrow:focus-visible, .wd-node-caret:focus-visible, .wd-linkbtn:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
@media (prefers-reduced-motion: reduce) {
  .wd-dots::after { animation: none; content: '…'; }
  .wd-toast-bar > i { transition: none; }
  /* P4：统一 140ms 过渡在「减少动效」下一律关掉（含 body 上的浮层：菜单 / 浮层 / 吐司） */
  .wd-overlay, .wd-root *, .wd-root *::before, .wd-root *::after,
  .wd-overlay *, .wd-menu *, .wd-toasts *, .wd-citepicker *, .wd-selbar *, .wd-aipop *, .wd-rich-cite-pop *, .wd-inline-cite *, .wd-comment-cite-pop *, .wd-comment-pop *, .wd-table-menu *, .wd-rich-tool-menu *, .wd-drop-hint *, .wd-ref-peek * { transition-duration: 1ms !important; animation-duration: 1ms !important; }
  .wd-mat-rowacts, .wd-gutter-dot, .wd-bd-para, .wd-selbar, .wd-aipop, .wd-node-menu, .wd-split::after, .wd-aw-st-split::after, .wd-aw-resize::after, .wd-pane-edge, .wd-drop-caret { transition: none !important; animation: none !important; }
}
/* 窄窗口（data-narrow）：段落槽与镜像层跟着收窄；工具条输入框不超出视口 */
.wd-root[data-narrow] .wd-draft, .wd-root[data-narrow] .wd-paper-mirror { padding-left: var(--wd-s-5); padding-right: var(--wd-s-5); }
.wd-root[data-narrow] .wd-gutter-dot { left: 9px; }
.wd-root[data-narrow="2"] .wd-draft, .wd-root[data-narrow="2"] .wd-paper-mirror { padding-left: var(--wd-s-4); padding-right: var(--wd-s-4); }
.wd-root[data-narrow="2"] .wd-gutter-dot { left: 7px; }

/* ── 笔记采纳与整理：色块 / Zotero 挑选面板 ── */
/* 颜色没有固定含义：色块只做视觉区分，不带语义，也不映射章节 */
.wd-swatch { display: inline-block; flex: none; border-radius: var(--wd-r-xs); box-shadow: inset 0 0 0 1px var(--wd-border); vertical-align: -1px; }
.wd-swatch.none { background: transparent; border-radius: 50%; box-shadow: inset 0 0 0 1.5px var(--wd-border); }
.wd-input-sm { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); font-size: var(--wd-fs-pane); }
/* 资料库·笔记：颜色筛选条 */
.wd-colorbar-host { flex: none; padding: 0 var(--wd-s-2) var(--wd-s-1); }
.wd-colorbar { display: flex; flex-wrap: wrap; gap: var(--wd-s-1) var(--wd-s-1); }
.wd-colorpick { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); height: 24px; padding: 0 var(--wd-s-2); border-radius: 999px; border: 1px solid var(--wd-border); background: var(--wd-bg); color: var(--wd-text2); font-size: var(--wd-fs-pane); cursor: pointer; white-space: nowrap; }
.wd-colorpick:hover { border-color: var(--wd-accent); color: var(--wd-accent); }
.wd-colorpick.on { border-color: var(--wd-accent); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-colorpick-n { color: var(--wd-text3); font-size: var(--wd-fs-micro); }
/* Zotero 挑选面板：左候选（按颜色分组）+ 右预览；两栏各自滚动 */
.wd-picker { display: flex; flex-direction: column; gap: var(--wd-s-2); height: min(640px, calc(100vh - 240px)); min-height: 380px; }
.wd-picker-top { flex: none; display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-picker-row { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-picker-label { flex: none; min-width: 28px; font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-picker-check { display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text2); cursor: pointer; }
.wd-colorpicks { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); }
.wd-picker-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: var(--wd-s-6) var(--wd-s-4); text-align: center; color: var(--wd-text3); font-size: var(--wd-fs-ui); white-space: pre-line; }
.wd-picker-body { flex: 1; min-height: 0; display: flex; gap: var(--wd-s-3); }
.wd-picker-list { flex: none; width: 440px; max-width: 46%; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); padding: var(--wd-s-2); outline: none; }
.wd-picker-list:focus-visible { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-picker-group { margin-bottom: var(--wd-s-2); }
.wd-picker-grouphead { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-bg); font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text2); }
.wd-picker-groupname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-pk-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid transparent; border-radius: var(--wd-r-sm); cursor: pointer; }
.wd-pk-row:hover { background: var(--wd-hover); }
.wd-pk-row.selected { background: var(--wd-accent-soft); }
.wd-pk-row.focus { border-color: var(--wd-accent); }
.wd-pk-row.imported { opacity: .6; }
.wd-pk-row > input[type=checkbox] { flex: none; margin: var(--wd-s-1) 0 0; cursor: pointer; }
.wd-pk-main { flex: 1; min-width: 0; }
.wd-pk-main .x { font-size: var(--wd-fs-ui); line-height: 1.5; color: var(--wd-text); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.wd-pk-main .s { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: wrap; margin-top: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-pk-item { max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-picker-preview { flex: 1; min-width: 0; display: flex; flex-direction: column; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); padding: var(--wd-s-3) var(--wd-s-3); }
.wd-pk-pv-head { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-pk-pv-title { min-width: 0; font-size: var(--wd-fs-ui); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-pk-pv-meta { flex: none; display: flex; flex-wrap: wrap; gap: var(--wd-s-1) var(--wd-s-3); margin: var(--wd-s-2) 0 var(--wd-s-2); font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-pk-pv-body { flex: 1; min-height: 0; font-size: var(--wd-fs-ui); line-height: 1.75; }
.wd-pk-pv-foot { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); margin-top: var(--wd-s-2); padding-top: var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); }
.wd-picker-footwrap { flex: 1; display: flex; align-items: center; gap: var(--wd-s-3); flex-wrap: wrap; }
.wd-picker-footsel { display: flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-ui); }
.wd-picker-selcount { font-weight: 600; }
.wd-picker-list:focus-visible, .wd-colorpick:focus-visible, .wd-pk-row:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }

/* ── ② 大纲：左章节树 / 中统一规划稿编辑器 / 右全部笔记 ── */
.wd-lib-viewseg { margin: 0 0 var(--wd-s-2) var(--wd-s-3); }
.wd-lib-body.board { max-width: none; flex-direction: row; align-items: stretch; padding: var(--wd-s-3); }
.wd-org { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; align-items: stretch; gap: var(--wd-s-3); overflow-x: auto; }
.wd-org-head { flex: none; padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-2); }
.wd-org-head-t { flex: none; white-space: nowrap; }
.wd-org-head .wd-mat-count { flex: none; }
.wd-org-head .grow { flex: 1; min-width: 4px; }
/* 左栏：大纲（选择器 + 投放目标） */
.wd-org-outline { flex: 0 0 248px; min-width: 190px; min-height: 0; display: flex; flex-direction: column; background: var(--wd-bg1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); overflow: hidden; }
/* 整理左栏的章节行与写作页共用 .wd-node-row */
.wd-org-ch { width: 100%; text-align: left; }
.wd-org-ch.drop-into, .wd-org-board.drop-into { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-org-empty { padding: var(--wd-s-3) var(--wd-s-3); font-size: var(--wd-fs-pane); line-height: 1.6; color: var(--wd-text3); }
.wd-org-foot { flex: none; padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-3); }
/* 中栏：本章资料板 */
.wd-org-board { flex: 1 1 0; min-width: 340px; min-height: 0; display: flex; flex-direction: column; background: var(--wd-bg); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); box-shadow: var(--wd-shadow-paper); }
.wd-org-bar { flex: none; display: flex; align-items: center; gap: var(--wd-s-3); flex-wrap: wrap; padding: 0 var(--wd-s-3) var(--wd-s-2); font-size: var(--wd-fs-pane); }
.wd-org-bar .wd-faint { min-width: 0; }
.wd-org-board .wd-batch-host { flex: none; padding: 0 var(--wd-s-2) var(--wd-s-2); }
.wd-org-board.gate { align-items: stretch; justify-content: flex-start; }
.wd-org-gate { max-width: 420px; margin: auto; padding: var(--wd-s-6) var(--wd-s-5); text-align: center; }
.wd-org-gate-t { font-size: var(--wd-fs-title); font-weight: 600; color: var(--wd-text); }
.wd-org-gate-s { margin: var(--wd-s-2) 0 var(--wd-s-4); font-size: var(--wd-fs-ui); line-height: 1.7; color: var(--wd-text2); }
/* 右栏：全部笔记清单（或正在阅读 / 编辑的那一条） */
.wd-org-pool { flex: 0 0 340px; min-width: 280px; min-height: 0; display: flex; flex-direction: column; background: var(--wd-bg1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); overflow: hidden; container-type: inline-size; container-name: wd-org-pool; }
.wd-org-pool .wd-left-tools { padding: 0 var(--wd-s-2) var(--wd-s-2); }
.wd-org-pool .wd-left-tools .wd-input { flex: 1 1 100%; min-width: 0; }
.wd-org-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 var(--wd-s-2) var(--wd-s-3); }
.wd-org-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid transparent; border-radius: var(--wd-r-sm); cursor: pointer; }
.wd-org-row:hover { background: var(--wd-hover); }
.wd-org-row.in-chapter { box-shadow: inset 2px 0 0 var(--wd-accent-soft); }
.wd-org-row.active { background: var(--wd-sel-bg); box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
.wd-org-row.dragging { opacity: .45; cursor: grabbing; }
.wd-org-row .t { font-size: var(--wd-fs-ui); font-weight: 500; line-height: 1.45; word-break: break-word; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-org-row .s { font-size: var(--wd-fs-pane); color: var(--wd-text3); margin-top: var(--wd-s-1); display: flex; gap: var(--wd-s-1); align-items: center; flex-wrap: wrap; }
.wd-org-row .x { font-size: var(--wd-fs-pane); color: var(--wd-text2); margin-top: var(--wd-s-1); line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.wd-org-pool.detail .wd-lib-detail { flex: 1 1 auto; border: 0; border-radius: 0; }
.wd-board-head { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-2) var(--wd-s-3); }
.wd-board-head > input[type=checkbox] { flex: none; margin: 0; cursor: pointer; }
.wd-board-title-input { flex: 0 1 auto; min-width: 64px; max-width: min(460px, calc(100% - 96px)); height: 24px; box-sizing: border-box; margin: calc(-1 * var(--wd-s-1)) 0 calc(-1 * var(--wd-s-1)) calc(-1 * var(--wd-s-1)); padding: var(--wd-s-1) var(--wd-s-1); border: 1px solid transparent; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); font-weight: 600; line-height: 1.4; outline: none; text-overflow: ellipsis; }
.wd-board-title-input:hover { background: var(--wd-hover); }
.wd-board-title-input:focus { border-color: var(--wd-accent); background: var(--wd-bg); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-board-title-input::placeholder { color: var(--wd-text3); font-weight: 500; }
.wd-board-head .wd-mat-count { flex: none; }
.wd-board-head .grow { flex: 1; min-width: 0; }
.wd-claims { flex: none; margin: 0 var(--wd-s-2) var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-2); background: var(--wd-bg1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); display: flex; flex-direction: column; gap: var(--wd-s-1); max-height: 38%; }
.wd-claims-head { display: flex; align-items: center; gap: var(--wd-s-2); min-width: 0; }
.wd-claims-title { flex: none; font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text2); letter-spacing: .3px; }
.wd-claims-head .wd-faint { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-micro); }
.wd-claims-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-claim-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-1) var(--wd-s-1) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-bg2); transition: var(--wd-t);; }
.wd-claim-row:hover { background: var(--wd-accent-soft); }
.wd-claim-idx { flex: none; min-width: 14px; font-size: var(--wd-fs-micro); line-height: 18px; color: var(--wd-text3); text-align: right; font-variant-numeric: tabular-nums; }
.wd-claim-text { flex: 1 1 auto; min-width: 0; font-size: var(--wd-fs-ui); line-height: 18px; color: var(--wd-text); word-break: break-word; }
.wd-claim-del { width: 20px; height: 20px; flex: none; opacity: .45; }
.wd-claim-row:hover .wd-claim-del, .wd-claim-del:focus-visible { opacity: 1; }
.wd-board-addcol { flex: none; width: 100%; display: flex; align-items: center; justify-content: center; gap: var(--wd-s-1); height: var(--wd-ctl-h); padding: 0 var(--wd-s-3); border: 1px dashed var(--wd-border); border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text3); font-size: var(--wd-fs-pane); cursor: pointer; transition: var(--wd-t);; }
.wd-board-addcol:hover { color: var(--wd-accent); border-color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-board-addcol.editing { height: auto; padding: var(--wd-s-1); border-style: solid; cursor: default; }
.wd-board-addcol.editing:hover { color: var(--wd-text3); border-color: var(--wd-border); background: var(--wd-bg); }
.wd-board-addcol .wd-input { width: 100%; }
.wd-promote { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-promote .wd-form-row { display: flex; align-items: center; gap: var(--wd-s-2); margin: 0; }
.wd-promote .wd-form-label { flex: none; min-width: 62px; font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-promote .wd-form-row .wd-input, .wd-promote .wd-form-row .wd-select { flex: 1; min-width: 0; }
.wd-board-addcol:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
/* AI 相关性排序：列头按钮的已排序态 */
.wd-board-head .wd-board-ai.is-on { color: var(--wd-accent); }
.wd-board-head .wd-board-insight.is-busy { color: var(--wd-accent); opacity: .6; }
/* 「生成核心观点」预览弹窗 */
.wd-insight { display: flex; flex-direction: column; gap: var(--wd-s-3); }
.wd-insight-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg2); }
.wd-insight-row.is-off { opacity: .55; }
.wd-insight-pick { display: flex; align-items: center; gap: var(--wd-s-1); padding-top: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-insight-idx { min-width: 14px; text-align: right; }
.wd-insight-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-insight-claim { width: 100%; box-sizing: border-box; resize: vertical; font-size: var(--wd-fs-ui); line-height: 1.55; }
.wd-insight-notes { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-1) var(--wd-s-2); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-insight-note { display: inline-flex; align-items: center; gap: var(--wd-s-1); max-width: 100%; padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; }
.wd-insight-note .t { min-width: 0; max-width: 230px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-insight-reason { font-size: var(--wd-fs-pane); line-height: 1.55; color: var(--wd-text2); }
/* —— 大纲中栏：AI 工具条 / 本章设定 / 核心观点（P1 恢复的功能区） —— */
.wd-board-ai { flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-3) var(--wd-s-2); border-bottom: 1px solid var(--wd-border-soft); }
.wd-board-ai .wd-btn { gap: var(--wd-s-1); }
.wd-set-grid { display: flex; flex-wrap: wrap; gap: var(--wd-s-2) var(--wd-s-3); padding: var(--wd-s-1) var(--wd-s-1) var(--wd-s-1); }
.wd-set-field { display: flex; flex-direction: column; gap: var(--wd-s-1); min-width: 0; }
.wd-set-wide { flex: 1 1 100%; }
.wd-set-narrow { flex: 0 0 128px; }
.wd-set-grow { flex: 1 1 200px; }
.wd-set-label { font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text2); }
.wd-set-requirement { width: 100%; min-height: 64px; resize: vertical; font-size: var(--wd-fs-ui); line-height: 1.55; }
.wd-set-target { width: 100%; }
.wd-claim-list { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-claim-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); }
.wd-claim-idx { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; margin-top: var(--wd-s-1); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-micro); font-weight: 700; }
.wd-claim-input { flex: 1; min-width: 0; font-size: var(--wd-fs-ui); line-height: 1.5; resize: vertical; min-height: 40px; }
.wd-claim-ev { flex: none; margin-top: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; }
.wd-plan-empty { padding: var(--wd-s-1) var(--wd-s-1) var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-ai-trigger { color: var(--wd-accent); }
.wd-ai-trigger:hover { background: var(--wd-accent-soft); border-color: var(--wd-accent); }
.wd-selbar-sep { flex: none; width: 1px; height: 16px; margin: 0 var(--wd-s-1); background: var(--wd-border-soft); }

/* —— ① 笔记：已选筛选筹码 / 叠加筛选分组 / 可折叠的更多筛选 —— */
.wd-note-chips { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); padding: 0 var(--wd-s-3) var(--wd-s-2); }
.wd-note-chips:empty { display: none; }
.wd-note-chip { display: inline-flex; align-items: center; gap: var(--wd-s-1); max-width: 100%; padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-accent); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-micro); line-height: 1.5; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-note-chip:hover { filter: brightness(.96); }
.wd-note-chip-x { opacity: .7; font-weight: 700; }
.wd-note-filter-label { padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-1); font-size: var(--wd-fs-micro); font-weight: 500; letter-spacing: .04em; color: var(--wd-text3); }
/* ① 笔记左栏「文献」筛选：单选列表 + 超过 5 篇时展开后的页内搜索 */
.wd-note-lit-search { width: 100%; box-sizing: border-box; margin: var(--wd-s-1) 0 var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: var(--wd-fs-pane); outline: none; }
.wd-note-lit-search:focus { border-color: var(--wd-accent); box-shadow: inset 0 0 0 1px var(--wd-accent); }
.wd-note-lit-more { display: block; width: 100%; border: none; background: transparent; padding: var(--wd-s-1) var(--wd-s-3); border-radius: var(--wd-r-sm); color: var(--wd-text3); font-size: var(--wd-fs-pane); text-align: left; cursor: pointer; }
.wd-note-lit-more:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-note-lit-empty { padding: var(--wd-s-1) var(--wd-s-3); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-note-nav-group { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-note-nav-group-wrap { flex-direction: row; flex-wrap: wrap; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-1); }
.wd-note-nav-src { width: auto; padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; gap: var(--wd-s-1); }
.wd-note-nav-src .wd-note-nav-n { margin-left: 0; font-size: var(--wd-fs-micro); }
/* 左栏二级筛选：选中态用浅底 + 强调色文字、不加整圈描边，与一级类目的描边胶囊区分层级；来源胶囊保留强调色细描边 */
.wd-note-nav-item.wd-nav-sub.active { background: var(--wd-accent-soft); color: var(--wd-accent); font-weight: 600; box-shadow: none; }
.wd-note-nav-item.wd-note-nav-src.wd-nav-sub.active { box-shadow: none; border-color: var(--wd-accent); border-radius: 999px; }
.wd-note-nav-pick { color: var(--wd-text2); gap: var(--wd-s-1); }
.wd-note-nav-caret { flex: none; display: inline-flex; align-items: center; color: var(--wd-text3); }
/* 章节归属的过滤开关：可见的勾选框形态（关闭为空心方框，开启为强调色实底 + 勾） */
.wd-nav-check { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 13px; height: 13px; border: 1px solid var(--wd-border); border-radius: var(--wd-r-xs); background: var(--wd-panel); color: var(--wd-bg); }
.wd-nav-check.on { background: var(--wd-accent); border-color: var(--wd-accent); }
.wd-note-filter-empty { padding: 0 var(--wd-s-2); }
.wd-note-nav-more { margin-top: var(--wd-s-1); }
.wd-note-nav-more > summary { cursor: pointer; list-style: none; }
.wd-note-nav-more > summary:hover { color: var(--wd-text2); }
.wd-note-nav-more > summary::-webkit-details-marker { display: none; }

/* —— 统一导入面板 —— */
.wd-import-panel { display: flex; flex-direction: column; gap: var(--wd-s-3); }
.wd-import-tabs { align-self: flex-start; }
.wd-import-tabbody { display: flex; flex-direction: column; gap: var(--wd-s-3); }
.wd-import-lead { font-size: var(--wd-fs-ui); line-height: 1.65; color: var(--wd-text2); }
.wd-import-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2); }
.wd-import-sub { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--wd-s-3); padding-top: var(--wd-s-2); border-top: 1px dashed var(--wd-border-soft); }
.wd-import-listhead { display: flex; align-items: center; gap: var(--wd-s-2); padding-top: var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text2); }
.wd-import-filelist { display: flex; flex-direction: column; gap: var(--wd-s-2); max-height: 300px; overflow: auto; }
.wd-import-file { display: flex; align-items: center; gap: var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); }
.wd-import-file-main { flex: 1; min-width: 0; }
.wd-import-file-name { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-import-file-sub { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2); margin-top: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-import-file-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--wd-s-2); }
.wd-import-empty { padding: var(--wd-s-5) var(--wd-s-3); white-space: pre-line; }
.wd-import-foot-hint { flex: 1; }

/* —— ① 笔记：详情就地编辑（标题输入 / 标签 chip / 自动保存提示） —— */
.wd-note-title-input { font-size: var(--wd-fs-title); font-weight: 600; }
.wd-note-tag-edit { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2); }
.wd-note-tagchips { display: contents; }
.wd-note-tagchip { display: inline-flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-1) var(--wd-s-1) var(--wd-s-2); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-pane); line-height: 1.5; }
.wd-note-tagchip-x { padding: 0 var(--wd-s-1); border: none; background: transparent; color: inherit; font-size: var(--wd-fs-ui); line-height: 1; cursor: pointer; opacity: .7; }
.wd-note-tagchip-x:hover { opacity: 1; }
.wd-chip-input { flex: 1; min-width: 120px; }
.wd-note-savehint { white-space: nowrap; }

/* —— ① 批注：Zotero 原始阅读痕迹（只读阅读 + 转为笔记） —— */
.wd-anno-nav-hint { margin: var(--wd-s-2) var(--wd-s-2) var(--wd-s-1); padding-top: var(--wd-s-2); border-top: 1px dashed var(--wd-border-soft); font-size: var(--wd-fs-micro); line-height: 1.6; color: var(--wd-text3); }
/* P5 批注清单行：引文式——左侧 2px 批注色竖条 + 较轻的引文正文；元信息一行（页码 / 非高亮类型 / 一个标签 / 已提炼） */
.wd-anno-row .wd-li-main { border-left: 2px solid var(--wd-border); padding-left: var(--wd-s-2); }
.wd-anno-row .wd-anno-quote-t { font-size: var(--wd-fs-ui); font-weight: 400; line-height: 1.6; color: var(--wd-text2); }
.wd-anno-row:hover .wd-anno-quote-t, .wd-anno-row.active .wd-anno-quote-t { color: var(--wd-text); }
.wd-anno-detail-body { gap: var(--wd-s-3); }
.wd-anno-detail-source { display: flex; align-items: baseline; gap: var(--wd-s-2); font-size: var(--wd-fs-ui); line-height: 1.5; }
.wd-anno-detail-label { flex: none; font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-anno-detail-work { min-width: 0; font-weight: 600; color: var(--wd-text); word-break: break-word; }
.wd-anno-meta { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2); }
.wd-anno-color-chip { display: inline-flex; align-items: center; gap: var(--wd-s-1); }
.wd-anno-quote { margin-top: var(--wd-s-1); padding: var(--wd-s-4) var(--wd-s-4); border: 1px solid var(--wd-border-soft); border-left: 4px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg1); color: var(--wd-text); font-size: var(--wd-fs-ui); line-height: 1.85; white-space: pre-wrap; word-break: break-word; overflow: auto; max-height: 52vh; }
.wd-anno-detail-hint { line-height: 1.65; }
.wd-anno-promoted-hint { display: flex; align-items: center; gap: var(--wd-s-1); flex-wrap: wrap; padding: var(--wd-s-2) var(--wd-s-3); border-radius: var(--wd-r-sm); background: var(--wd-accent-soft); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-anno-convert { flex: none; }

/* ── P7/P10 笔记右栏：内容优先的文档式编辑面板（紧凑头部 / 标题 / 标签 / 可折叠 AI 摘要 / 编辑区填满剩余高度 / 精简页脚） ── */
/* 批次 13：详情操作挂进外层面板头同一行（合并两层头部）；没有外层宿主时旧的内层头部仍可用 */
.wd-pane-detail-acts { flex: 0 1 auto; min-width: 0; display: flex; align-items: center; gap: var(--wd-s-1); }
.wd-pane-detail-acts .wd-note-headmeta { flex: 0 1 auto; }
.wd-note-detail .wd-note-head { min-height: 36px; padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-1) var(--wd-s-3); gap: var(--wd-s-1); }
.wd-note-headmeta { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: var(--wd-s-2); overflow: hidden; }
.wd-note-prov { flex: 0 1 auto; min-width: 0; display: inline-flex; align-items: center; gap: var(--wd-s-1); height: 22px; padding: 0 var(--wd-s-2) 0 var(--wd-s-2); border-radius: 999px; background: var(--wd-bg1); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1; }
.wd-note-prov .wd-ic { flex: none; width: 12px; height: 12px; color: var(--wd-text3); }
.wd-note-prov-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-note-updated { flex: none; font-size: var(--wd-fs-pane); color: var(--wd-text3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.wd-note-headmeta .wd-note-flag { flex: none; font-size: var(--wd-fs-micro); }
.wd-iconbtn.wd-note-ai-menu-btn { flex: none; width: auto; height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); gap: var(--wd-s-1); color: var(--wd-text2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); font-size: var(--wd-fs-pane); }
.wd-iconbtn.wd-note-ai-menu-btn:hover { color: var(--wd-accent); background: var(--wd-hover); }
.wd-note-ai-menu-t { font-size: var(--wd-fs-pane); font-weight: 500; letter-spacing: 0; line-height: 1; }
.wd-note-ai-menu-btn .wd-ic:last-child { width: 9px; height: 9px; opacity: .7; }
.wd-note-more-btn, .wd-note-close-btn { flex: none; width: 24px; height: 24px; }
/* P10：被引用于回链收成头部一枚「链环 + 条数」图标按钮，点开弹窗列出（无回链时不占位） */
.wd-note-headrefs { flex: none; display: inline-flex; align-items: center; }
.wd-note-headrefs:empty { display: none; }
.wd-note-refs-btn { display: inline-flex; align-items: center; justify-content: center; gap: var(--wd-s-1); width: auto; min-width: 24px; height: 24px; padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); color: var(--wd-text2); }
.wd-note-refs-btn .wd-ic { width: 13px; height: 13px; }
.wd-note-refs-btn:hover { color: var(--wd-accent); }
.wd-note-refs-n { font-size: var(--wd-fs-micro); line-height: 1; color: inherit; font-variant-numeric: tabular-nums; }
.wd-note-body { padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-2); overflow-x: hidden; overflow-y: auto; }
/* 批次 13：标题行与标签开关同一行；标签折叠（有标签最多 3 枚 chip，其余收进「+N」；无标签只在标题右侧留小按钮） */
.wd-note-titlerow { flex: none; display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--wd-s-1); }
.wd-note-titlerow .wd-note-titlewrap { flex: 1 1 100%; min-width: 0; }
.wd-note-srcrow { flex: none; display: flex; align-items: center; min-width: 0; margin-bottom: var(--wd-s-2); }
.wd-note-srcrow .wd-note-headmeta { flex: 0 1 auto; overflow: visible; }
.wd-note-srcrow .wd-note-prov { max-width: 100%; }
.wd-note-tag-toggle { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); height: 22px; margin-left: auto; margin-top: 0; padding: 0 var(--wd-s-1); border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-micro); line-height: 1; white-space: nowrap; cursor: pointer; transition: var(--wd-t); }
.wd-note-tag-toggle:hover { color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-note-tag-toggle.on { color: var(--wd-accent); background: var(--wd-accent-soft); border-color: var(--wd-accent-soft); }
.wd-note-tag-toggle .wd-ic { width: 11px; height: 11px; }
.wd-note-titlewrap { flex: none; margin-bottom: 0; }
.wd-note-detail .wd-note-title-input { display: block; width: 100%; height: auto; min-height: 24px; max-height: calc(1.4em * 4 + 6px); margin-left: calc(-1 * var(--wd-s-2)); padding: var(--wd-s-1) var(--wd-s-1) var(--wd-s-1); border: 1px solid transparent; border-radius: var(--wd-r-sm); background: transparent; box-shadow: none; font-size: var(--wd-fs-lead); font-weight: 600; line-height: 1.4; color: var(--wd-text); resize: none; overflow: hidden; transition: var(--wd-t); }
.wd-note-detail .wd-note-title-input:hover { background: var(--wd-bg1); }
.wd-note-detail .wd-note-title-input:focus { background: var(--wd-bg1); border-color: var(--wd-accent); box-shadow: 0 0 0 3px var(--wd-accent-soft); }
.wd-note-detail .wd-note-title-input::placeholder { font-size: var(--wd-fs-title); font-weight: 400; color: var(--wd-text3); }
.wd-note-tagrow { flex: none; display: flex; align-items: center; min-height: 22px; margin-bottom: var(--wd-s-2); padding-bottom: 0; border-bottom: 0; }
.wd-note-tagrow.is-empty { display: none; }
.wd-note-tagrow .wd-note-tag-edit { flex: 1 1 auto; min-width: 0; gap: var(--wd-s-1); }
.wd-note-tagrow:not(.is-editing) .wd-note-tag-edit { flex-wrap: nowrap; overflow: hidden; }
.wd-note-detail .wd-note-tagchip { padding: var(--wd-s-1) var(--wd-s-1) var(--wd-s-1) var(--wd-s-2); font-size: var(--wd-fs-pane); }
.wd-note-detail .wd-note-tagmore { border: 0; background: var(--wd-fill-subtle); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); cursor: pointer; }
.wd-note-detail .wd-note-tagmore:hover { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-note-detail .wd-note-tags-input { flex: 0 1 100px; min-width: 60px; height: 22px; padding: 0 var(--wd-s-1); border: 0; background: transparent; box-shadow: none; font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-note-detail .wd-note-tags-input::placeholder { color: var(--wd-text3); }
.wd-note-detail .wd-note-tags-input:focus { border: 0; box-shadow: none; }
.wd-note-origin { flex: none; display: flex; align-items: flex-start; gap: var(--wd-s-2); margin-bottom: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-bg1); color: var(--wd-text3); font-size: var(--wd-fs-pane); line-height: 1.5; }
.wd-note-origin .wd-ic { flex: none; margin-top: var(--wd-s-1); }
/* 批次 13：AI 摘要与 AI 要点合成一条单行信息条（.wd-note-aibloc），点开才展开全文 / 要点列表 */
.wd-note-aibloc { flex: none; margin-bottom: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-note-aisum-head { display: flex; align-items: center; gap: var(--wd-s-2); min-height: 20px; cursor: pointer; list-style: none; user-select: none; }
.wd-note-aisum-head::-webkit-details-marker { display: none; }
.wd-note-aisum-head::after { content: ''; flex: none; width: 5px; height: 5px; margin: 0 var(--wd-s-1) var(--wd-s-1) 0; border-right: 1.5px solid var(--wd-text3); border-bottom: 1.5px solid var(--wd-text3); transform: rotate(45deg); transition: var(--wd-t); }
.wd-note-aibloc[open] .wd-note-aisum-head::after { transform: rotate(-135deg); margin-bottom: calc(-1 * var(--wd-s-1)); }
.wd-note-aisum-tag { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .02em; color: var(--wd-accent); white-space: nowrap; }
.wd-note-aisum-tag .wd-ic { width: 11px; height: 11px; }
.wd-note-aisum-stale { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-warn); white-space: nowrap; }
.wd-note-aisum-preview { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-note-aisum-kpn { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); height: 18px; padding: 0 var(--wd-s-1); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-micro); line-height: 1; white-space: nowrap; }
.wd-note-aisum-kpn .wd-ic { width: 10px; height: 10px; }
.wd-note-aibloc-body { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-note-aisum-body { margin-top: var(--wd-s-1); padding-top: var(--wd-s-1); border-top: 1px dashed var(--wd-border-soft); }
.wd-note-aisum-acts { display: flex; justify-content: flex-end; margin-top: var(--wd-s-1); }
.wd-note-aisum-refresh { height: 22px; padding: 0 var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-note-aisum-text { font-size: var(--wd-fs-ui); line-height: 1.65; color: var(--wd-text2); white-space: pre-wrap; word-break: break-word; }
.wd-note-aibloc .wd-note-keypoints-body { margin-top: 0; }
.wd-note-media-host { flex: none; }
.wd-note-imagerow { flex: none; margin-bottom: var(--wd-s-2); }
/* 批次 13：正文编辑区设最低高度保底（至少占正文区约 46%，不低于 200px），上方块再多也不会把阅读区挤没 */
.wd-note-editorwrap { flex: 1 1 0; min-height: clamp(200px, 46%, 560px); display: flex; flex-direction: column; gap: var(--wd-s-2); margin-bottom: var(--wd-s-1); }
.wd-note-fieldlabel { flex: none; font-size: var(--wd-fs-pane); font-weight: 500; color: var(--wd-text2); }
.wd-note-editorwrap.is-plain .wd-lib-detail-text { flex: 1 1 0; min-height: 0; border-radius: var(--wd-r-sm); resize: none; }
.wd-note-richbox { display: flex; flex-direction: column; flex: 1 1 0; min-height: 0; gap: 0; border-radius: var(--wd-r-sm); transition: var(--wd-t); }
.wd-note-detail .wd-note-richbox:focus-within { box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-note-detail .wd-note-richbox .wd-rich-toolbar { flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-1); border: 1px solid var(--wd-border); border-bottom: 0; border-radius: var(--wd-r-sm) var(--wd-r-sm) 0 0; background: var(--wd-bg1); }
.wd-note-detail .wd-note-richbox .wd-rich-toolbar::-webkit-scrollbar { display: none; }
.wd-note-detail .wd-note-richbox .wd-rich-tool { flex: none; height: 24px; padding: 0 var(--wd-s-2); border-radius: var(--wd-r-xs); font-size: var(--wd-fs-pane); transition: var(--wd-t); }
.wd-note-detail .wd-note-richbox .wd-rich-tool.wd-rich-tool-ico { display: inline-flex; align-items: center; justify-content: center; width: 24px; padding: 0; }
.wd-note-detail .wd-note-richbox .wd-rich-tool:hover:not(:disabled) { background: var(--wd-hover); color: var(--wd-text); }
.wd-note-detail .wd-note-richbox .wd-rich-tool.on { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-note-detail .wd-note-richbox .wd-rich-sep { flex: none; width: 1px; height: 13px; margin: 0 var(--wd-s-1); background: var(--wd-border); }
.wd-note-detail .wd-note-richbox .wd-rich-editor { border: 1px solid var(--wd-border); border-top: 0; border-radius: 0 0 var(--wd-r-sm) var(--wd-r-sm); background: var(--wd-panel); padding: var(--wd-s-3) var(--wd-s-3) var(--wd-s-4); }
.wd-note-detail .wd-note-richbox:focus-within .wd-rich-toolbar, .wd-note-detail .wd-note-richbox .wd-rich-editor:focus-within { border-color: var(--wd-accent); box-shadow: none; }
/* 静态阅读时收起格式工具条：正文直接从标题接下去，不再被「来源 / 标题 / 标签 / 工具条」四层顶到折叠线以下。
   点进正文（:focus-within）才展开，此时用户已明确进入编辑意图；收起时补回编辑器上边框与圆角，保持卡片完整。 */
.wd-note-detail .wd-note-richbox:not(:focus-within) .wd-rich-toolbar { display: none; }
.wd-note-detail .wd-note-richbox:not(:focus-within) .wd-rich-editor { border-top: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); }
.wd-note-detail .wd-rich-editor .wd-rich-pm { font-size: var(--wd-fs-title); line-height: 1.8; }
.wd-note-detail .wd-rich-editor .wd-rich-pm h1 { font-size: 1.18em; }
.wd-note-detail .wd-rich-editor .wd-rich-pm h2 { font-size: 1.1em; }
.wd-note-detail .wd-rich-editor .wd-rich-pm h3 { font-size: 1.03em; }
.wd-note-detail .wd-rich-editor .wd-rich-pm p { margin: 0 0 0.55em; }
.wd-note-detail .wd-rich-editor .wd-rich-pm blockquote { padding: var(--wd-s-1) var(--wd-s-3); border-left: 3px solid var(--wd-accent); border-radius: 0 var(--wd-r-xs) var(--wd-r-xs) 0; background: var(--wd-bg1); color: var(--wd-text2); }
.wd-note-detail .wd-rich-editor .wd-rich-pm a { text-decoration-thickness: 1px; text-underline-offset: 3px; }
.wd-note-detail .wd-note-foot { padding: var(--wd-s-2) var(--wd-s-3); gap: var(--wd-s-2); }
.wd-note-detail .wd-note-foot .wd-note-savehint { font-size: var(--wd-fs-pane); color: var(--wd-text3); white-space: nowrap; }

/* ═══ P8：Zotero 关联层 —— 统一跳转胶囊 .wd-zlink / 截图带 / 被引用于 / 批注清单跳转 ═══ */
/* 「书 + 标签 + ↗」是全站唯一的「在 Zotero 中打开」外观：笔记来源胶囊、批注文献、资料详情页脚、大图弹窗都用它 */
.wd-zlink { flex: 0 1 auto; display: inline-flex; align-items: center; gap: var(--wd-s-1); min-width: 0; max-width: 100%; height: 22px; padding: 0 var(--wd-s-2) 0 var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: 999px; background: var(--wd-bg1); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); font-weight: 500; line-height: 1; white-space: nowrap; cursor: pointer; vertical-align: middle; transition: var(--wd-t); }
.wd-zlink .wd-ic { flex: none; width: 12px; height: 12px; color: var(--wd-text3); transition: var(--wd-t); }
.wd-zlink > .wd-ic:last-child { width: 10px; height: 10px; }
.wd-zlink-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-zlink:hover, .wd-zlink:focus-visible { border-color: var(--wd-accent); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-zlink:hover .wd-ic, .wd-zlink:focus-visible .wd-ic { color: var(--wd-accent); }
.wd-zlink:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-zlink:disabled { opacity: .5; cursor: not-allowed; }
.wd-zlink:disabled:hover { border-color: var(--wd-border); background: var(--wd-bg1); color: var(--wd-text2); }
.wd-zlink:disabled:hover .wd-ic { color: var(--wd-text3); }
.wd-zlink-lg { height: 28px; padding: 0 var(--wd-s-3) 0 var(--wd-s-2); font-size: var(--wd-fs-pane); background: var(--wd-panel); }
.wd-note-head .wd-zlink.wd-note-prov { padding: 0 var(--wd-s-2); gap: var(--wd-s-1); }
.wd-anno-worklink { height: 24px; padding: 0 var(--wd-s-2) 0 var(--wd-s-2); font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text); }
.wd-zlink-icon { flex: none; display: inline-flex; align-items: center; justify-content: center; gap: var(--wd-s-1); width: 24px; height: 22px; padding: 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); cursor: pointer; transition: var(--wd-t); }
.wd-zlink-icon .wd-ic { width: 11px; height: 11px; }
.wd-zlink-icon .wd-ic:last-child { width: 9px; height: 9px; }
.wd-zlink-icon:hover, .wd-zlink-icon:focus-visible { color: var(--wd-accent); background: var(--wd-hover); }
.wd-zlink-icon:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }

/* 笔记右栏：Zotero 截图带（按原文顺序，点开看大图） */
.wd-note-media-host:empty { display: none; }
.wd-note-shots { flex: none; margin-bottom: var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-note-shots-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--wd-s-2); min-width: 0; margin-bottom: var(--wd-s-2); }
.wd-shots-label { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-text2); }
.wd-shots-label .wd-ic { width: 12px; height: 12px; color: var(--wd-text3); }
.wd-shots-hint { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-micro); font-weight: 400; color: var(--wd-text3); }
.wd-note-shots-row { display: flex; gap: var(--wd-s-2); overflow-x: auto; overflow-y: hidden; padding-bottom: var(--wd-s-1); scrollbar-width: thin; }
.wd-shot { position: relative; flex: none; height: 88px; max-width: 180px; padding: 0; border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); overflow: hidden; background: var(--wd-panel); cursor: zoom-in; transition: var(--wd-t); }
.wd-shot img { display: block; width: auto; max-width: 180px; height: 100%; object-fit: cover; }
.wd-shot:hover, .wd-shot:focus-visible { border-color: var(--wd-accent); box-shadow: var(--wd-shadow-1); }
.wd-shot:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-shot-page { position: absolute; left: 4px; bottom: 4px; padding: var(--wd-s-1) var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-scrim); color: var(--wd-on-scrim); font-size: var(--wd-fs-micro); line-height: 1; font-variant-numeric: tabular-nums; }
.wd-shot-zoom { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: var(--wd-scrim-soft); color: var(--wd-on-scrim); font-size: var(--wd-fs-micro); font-weight: 500; opacity: 0; transition: var(--wd-t); }
.wd-shot:hover .wd-shot-zoom, .wd-shot:focus-visible .wd-shot-zoom { opacity: 1; }
.wd-shot.is-missing { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--wd-s-1); width: 96px; border-style: dashed; background: transparent; color: var(--wd-text3); font-size: var(--wd-fs-micro); cursor: default; }
.wd-shot.is-missing .wd-ic { width: 16px; height: 16px; }

/* 大图弹窗 */
.wd-shotview { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-shotview-frame { display: flex; align-items: center; justify-content: center; max-height: 62vh; padding: var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-media-bg); overflow: auto; }
.wd-shotview-img { display: block; max-width: 100%; max-height: 60vh; object-fit: contain; border-radius: var(--wd-r-xs); background: var(--wd-panel); box-shadow: var(--wd-shadow-2); }
.wd-shotview-meta { display: flex; align-items: center; gap: var(--wd-s-2); min-width: 0; }
.wd-shotview-cap { font-size: var(--wd-fs-pane); color: var(--wd-text2); font-variant-numeric: tabular-nums; }
.wd-shotview-nav { display: inline-flex; align-items: center; gap: var(--wd-s-2); }
.wd-shotview-count { font-size: var(--wd-fs-pane); color: var(--wd-text3); font-variant-numeric: tabular-nums; white-space: nowrap; }

/* 批次 11：编辑器「插入 → Zotero 截图…」挑选弹窗 + 大图弹窗「插入到正文」 */
.wd-zshot-pick { display: flex; flex-direction: column; gap: var(--wd-s-2); min-height: 200px; }
.wd-zshot-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: var(--wd-s-2); max-height: 52vh; overflow: auto; padding: var(--wd-s-1); }
.wd-zshot-tile { display: flex; flex-direction: column; gap: var(--wd-s-1); min-width: 0; padding: var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); color: var(--wd-text2); font: inherit; text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-zshot-tile:hover, .wd-zshot-tile:focus-visible { border-color: var(--wd-accent); box-shadow: var(--wd-shadow-1); }
.wd-zshot-tile:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-zshot-tile.is-busy { opacity: .55; cursor: progress; }
.wd-zshot-thumb { display: flex; align-items: center; justify-content: center; height: 104px; border-radius: var(--wd-r-xs); background: var(--wd-media-bg); overflow: hidden; }
.wd-zshot-thumb img { display: block; max-width: 100%; max-height: 100%; object-fit: contain; }
.wd-zshot-meta { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; }
.wd-zshot-page { flex: none; padding: var(--wd-s-1) var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-fill-subtle); font-size: var(--wd-fs-micro); font-variant-numeric: tabular-nums; }
.wd-zshot-note { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-shotview-insert { flex: none; }

/* 被引用于（Zotero 回链）弹窗：头部图标按钮点开后列出 */
.wd-note-refs-modal { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-note-refs-lead { display: flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-note-refs-lead .wd-ic { flex: none; color: var(--wd-text3); }
.wd-note-refs-modal .wd-note-refs-list { max-height: 46vh; overflow: auto; gap: var(--wd-s-1); }
.wd-note-refs-modal .wd-zref { padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); font-size: var(--wd-fs-pane); }
.wd-note-refs-modal .wd-zref:hover { border-color: var(--wd-accent); }
.wd-note-refs-list { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-zref { display: flex; align-items: center; gap: var(--wd-s-1); width: 100%; min-width: 0; padding: var(--wd-s-1) var(--wd-s-1); border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); line-height: 1.4; text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-zref .wd-ic { flex: none; width: 11px; height: 11px; color: var(--wd-text3); transition: var(--wd-t); }
.wd-zref > .wd-ic:last-child { width: 9px; height: 9px; }
.wd-zref-t { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-zref:hover, .wd-zref:focus-visible { background: var(--wd-hover); color: var(--wd-accent); }
.wd-zref:hover .wd-ic, .wd-zref:focus-visible .wd-ic { color: var(--wd-accent); }
.wd-zref:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }

/* 批注清单：行尾悬停跳转（插入为摘录 + 跳转 Zotero）+ 文献组头跳转 */
.wd-anno-zopen { width: 22px; height: 22px; margin-top: var(--wd-s-1); opacity: 0; pointer-events: none; transition: var(--wd-t); }
.wd-anno-row:hover .wd-anno-zopen, .wd-anno-row:focus-within .wd-anno-zopen, .wd-anno-row.active .wd-anno-zopen { opacity: .9; pointer-events: auto; }
.wd-anno-zopen:hover, .wd-anno-zopen:focus-visible { opacity: 1; color: var(--wd-accent); background: var(--wd-hover); }
.wd-anno-excerpt-btn { width: 22px; height: 22px; margin-top: var(--wd-s-1); opacity: 0; pointer-events: none; transition: var(--wd-t); }
.wd-anno-row:hover .wd-anno-excerpt-btn, .wd-anno-row:focus-within .wd-anno-excerpt-btn { opacity: .9; pointer-events: auto; }
.wd-anno-excerpt-btn:hover, .wd-anno-excerpt-btn:focus-visible { opacity: 1; color: var(--wd-accent); background: var(--wd-hover); }
.wd-group-zopen { flex: none; margin-left: auto; color: var(--wd-text3); opacity: .7; }

/* ═══ P9：Zotero 笔记内联层 —— 截图原位显示（替换 [图片批注 · p.N] 占位）/ 行内引文回链 ═══ */
/* 占位符文字隐藏但保留在文档里：不破坏保存与再次导入时的结构 */
.wd-rich-pm .wd-zph-hide { font-size: 0; line-height: 0; letter-spacing: 0; color: transparent; -webkit-user-select: none; user-select: none; }
/* 原位截图：块级 widget 插在占位符所在段落之前；点图看大图，悬停出「看大图」蒙层 */
.wd-rich-pm .wd-zshot { margin: var(--wd-s-2) 0 var(--wd-s-1); max-width: 100%; line-height: 0; }
.wd-zshot-open { position: relative; display: inline-flex; max-width: 100%; padding: 0; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); overflow: hidden; cursor: zoom-in; vertical-align: top; transition: var(--wd-t); }
.wd-zshot-open img { display: block; width: auto; max-width: min(100%, 360px); height: auto; max-height: 300px; object-fit: contain; }
.wd-zshot-open .wd-shot-page { left: 6px; bottom: 6px; }
.wd-zshot-open:hover, .wd-zshot-open:focus-visible { border-color: var(--wd-accent); box-shadow: var(--wd-shadow-1); }
.wd-zshot-open:hover .wd-shot-zoom, .wd-zshot-open:focus-visible .wd-shot-zoom { opacity: 1; }
.wd-zshot-open:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
/* 原图未找到：虚线提示块，整块可点直达 Zotero 对应位置 */
.wd-zshot-miss { display: inline-flex; align-items: center; gap: var(--wd-s-1); max-width: 100%; padding: var(--wd-s-2) var(--wd-s-3); border: 1px dashed var(--wd-border); border-radius: var(--wd-r-md); background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-pane); line-height: 1.4; text-align: left; }
button.wd-zshot-miss { cursor: pointer; transition: var(--wd-t); }
button.wd-zshot-miss:hover, button.wd-zshot-miss:focus-visible { border-color: var(--wd-accent); background: var(--wd-accent-soft); color: var(--wd-accent); }
button.wd-zshot-miss:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
/* 行内引文回链：与正文引文胶囊同语言（accent + 虚线下划线），悬停变实线并浮出浅底，末尾小 ↗ 提示会在外部打开 */
.wd-rich-pm .wd-zcite { color: var(--wd-accent); cursor: pointer; padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); text-decoration: underline; text-decoration-style: dotted; text-decoration-thickness: 1px; text-underline-offset: 3px; transition: var(--wd-t); }
.wd-rich-pm .wd-zcite::after { content: '↗'; margin-left: var(--wd-s-1); font-size: 0.72em; vertical-align: super; opacity: .7; }
.wd-rich-pm .wd-zcite:hover { background: var(--wd-accent-soft); text-decoration-style: solid; }
.wd-shotview-foot { display: inline-flex; align-items: center; gap: var(--wd-s-2); }
/* —— A9 ① 左栏：可折叠的筛选组（主题标签 / 颜色） —— */
.wd-note-nav-more > summary { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-note-nav-more > summary .wd-note-nav-n { order: 1; }
.wd-note-nav-more > summary::after { content: '▾'; order: 2; margin-left: auto; font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-note-nav-more[open] > summary::after { content: '▴'; }
/* —— 批注笔记化：① 笔记「类型」筛选与只读批注笔记详情卡（条目卡沿用 .wd-anno-row 语汇） —— */
.wd-note-nav-scope { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-note-nav-scope.active { color: var(--wd-accent); font-weight: 600; }
.wd-anno-book-detail { display: flex; flex-direction: column; gap: var(--wd-s-3); min-width: 0; }
.wd-anno-book-tools { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); }
.wd-anno-book-tools .wd-select { min-width: 0; }
.wd-anno-selbar { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-accent-soft); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-anno-selbar .grow { flex: 1; }
.wd-anno-list { display: flex; flex-direction: column; gap: var(--wd-s-2); min-width: 0; }
.wd-anno-entry { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg, transparent); min-width: 0; cursor: grab; }
.wd-anno-entry:hover { border-color: var(--wd-accent); }
.wd-anno-entry.is-anchor { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-anno-entry.is-deleted { opacity: .62; }
.wd-anno-entry.is-static { cursor: default; }
.wd-anno-entry-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-anno-entry-head .wd-anno-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; }
.wd-anno-entry-page { font-weight: 600; color: var(--wd-text2); }
.wd-anno-entry-badge { padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-tiny); }
.wd-anno-entry-badge.is-deleted { background: transparent; color: var(--wd-text3); border: 1px solid var(--wd-border); }
.wd-anno-entry-quote { padding-left: var(--wd-s-2); border-left: 2px solid var(--wd-border); font-size: var(--wd-fs-ui); line-height: 1.65; color: var(--wd-text2); white-space: pre-wrap; word-break: break-word; }
.wd-anno-entry-quote.is-visual { color: var(--wd-text3); font-style: italic; }
.wd-anno-entry-comment { font-size: var(--wd-fs-pane); line-height: 1.6; color: var(--wd-text2); }
.wd-anno-entry-tags { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-anno-entry-foot { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); }
.wd-anno-promoted-link { font-size: var(--wd-fs-pane); color: var(--wd-ok); }
.wd-anno-foot { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); padding-top: var(--wd-s-2); border-top: 1px solid var(--wd-border); }
.wd-anno-foot .grow { flex: 1; }
.wd-anno-cleanup-btn { color: var(--wd-text3); }
.wd-anno-sync-list { display: flex; flex-direction: column; gap: var(--wd-s-1); max-height: 50vh; overflow: auto; }
.wd-anno-sync-row { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-1); border-radius: var(--wd-r-xs); cursor: pointer; }
.wd-anno-sync-row:hover { background: var(--wd-accent-soft); }
.wd-anno-sync-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-ui); }
.wd-anno-sync-diff { flex: none; font-size: var(--wd-fs-pane); color: var(--wd-text3); }
/* 文献详情里的批注笔记入口：名称 / 条数 / 同步时间 + 打开 / 同步此篇 / 生成批注笔记 */
.wd-ref-anno { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); margin-top: var(--wd-s-2); padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-ref-anno-main { flex: 1; min-width: 0; display: flex; align-items: baseline; flex-wrap: wrap; gap: var(--wd-s-1) var(--wd-s-2); font-size: var(--wd-fs-ui); }
.wd-ref-anno-label { flex: none; color: var(--wd-text3); font-size: var(--wd-fs-pane); }
.wd-ref-anno-link { font-weight: 600; color: var(--wd-accent); text-align: left; }
.wd-ref-anno-meta { color: var(--wd-text3); font-size: var(--wd-fs-pane); }
`

