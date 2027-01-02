    /* ───────────────────────── 样式表 · 面板 / 弹窗 / 提示 / 右栏材料 / 素材页 / 历史与版本弹窗 ───────────────────────── */
    const STYLE_SHEET_PART_2 = `
/* preview */
.wd-preview { flex: none; display: flex; flex-direction: column; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); box-shadow: var(--wd-shadow-paper); overflow: hidden; }
/* 底部面板：默认 38%，可拖到 20%–60%；折叠后只剩一行状态条 */
.wd-preview-sheet { min-height: 96px; }
.wd-preview-grip { flex: none; height: 7px; cursor: row-resize; touch-action: none; position: relative; }
.wd-preview-grip::after { content: ''; position: absolute; left: 50%; top: 2px; width: 34px; height: 3px; margin-left: calc(-1 * var(--wd-s-4)); border-radius: 999px; background: var(--wd-border); opacity: .7; }
.wd-preview-grip:hover::after { background: var(--wd-accent); opacity: 1; }
.wd-preview-min { border-radius: var(--wd-r-md); }
.wd-preview-minbar { display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-2) var(--wd-s-3); border: 0; background: transparent; color: inherit; font: inherit; font-size: var(--wd-fs-pane); text-align: left; cursor: pointer; }
.wd-preview-minbar:hover { background: var(--wd-hover); }
.wd-preview-minbar .t { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-preview-minbar .grow { flex: 1; }
body.wd-row-resizing, body.wd-row-resizing * { cursor: row-resize !important; user-select: none; }
.wd-preview-head { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-2); border-bottom: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-pane); font-weight: 600; }
.wd-preview-head .grow { flex: 1; }
.wd-preview-model { flex: none; font-size: var(--wd-fs-micro); font-weight: 400; color: var(--wd-text3); max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-preview-body { flex: 1; min-height: 0; overflow: auto; padding: var(--wd-s-2) var(--wd-s-3); }
.wd-preview-context { font-size: var(--wd-fs-micro); color: var(--wd-text2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-1) var(--wd-s-2); margin-bottom: var(--wd-s-2); background: var(--wd-hover); }
.wd-preview-context > summary { cursor: pointer; line-height: 1.5; color: var(--wd-text2); }
.wd-preview-context-list { margin-top: var(--wd-s-1); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-preview-context-line { line-height: 1.55; color: var(--wd-text2); }
.wd-preview-text { white-space: pre-wrap; word-break: break-word; font-size: var(--wd-fs-ui); line-height: 1.8; margin: 0; font-family: inherit; }
.wd-preview-diff { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-preview-diff .box { border-radius: var(--wd-r-sm); padding: var(--wd-s-2) var(--wd-s-2); font-size: var(--wd-fs-ui); white-space: pre-wrap; word-break: break-word; }
.wd-preview-diff .old { background: var(--wd-error-soft); }
.wd-preview-diff .new { background: var(--wd-diff-add-bg); }
.wd-preview-diff .lbl, .wd-preview-inline .lbl { font-size: var(--wd-fs-micro); color: var(--wd-text3); margin-bottom: var(--wd-s-1); }
.wd-diff-legend { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); }
.wd-diff-legend-sample { display: inline-flex; align-items: center; gap: var(--wd-s-1); color: var(--wd-text3); }
.wd-preview-inline { margin-bottom: var(--wd-s-2); }
.wd-preview-diff-inline { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-2) var(--wd-s-2); font-size: var(--wd-fs-ui); line-height: 1.8; white-space: pre-wrap; word-break: break-word; background: var(--wd-panel); }
/* 删除与新增用同等强度的三重编码：底色 + 文字色 + 线形（删除 = 删除线，新增 = 下划线），灰度 / 打印下仍可区分 */
.wd-diff-del { background: var(--wd-error-soft); color: var(--wd-error); text-decoration: line-through; text-decoration-thickness: 1.5px; border-radius: var(--wd-r-xs); }
.wd-diff-add { background: var(--wd-diff-add-bg); color: inherit; text-decoration: underline; text-decoration-color: var(--wd-ok); text-decoration-thickness: 1.5px; text-underline-offset: 2px; border-radius: var(--wd-r-xs); }
.wd-preview-cites { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-1) var(--wd-s-2); font-size: var(--wd-fs-pane); line-height: 1.6; color: var(--wd-text2); }
.wd-preview-cites.has-warn { border-color: var(--wd-error); background: var(--wd-error-soft); color: var(--wd-text); }
.wd-preview-cites-sum { font-weight: 500; }
.wd-preview-cite-warn { margin-top: var(--wd-s-1); color: var(--wd-error); }
.wd-preview-stale { margin-top: var(--wd-s-2); border: 1px solid var(--wd-error); border-radius: var(--wd-r-sm); background: var(--wd-error-soft); color: var(--wd-text); padding: var(--wd-s-2) var(--wd-s-2); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-preview-foot { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); }
.wd-preview-foot .grow { flex: 1; }
.wd-preview-err { color: var(--wd-error); font-size: var(--wd-fs-ui); white-space: pre-wrap; }
.wd-dots::after { content: ''; animation: wd-dots 1.2s steps(4, end) infinite; }
@keyframes wd-dots { 0% { content: ''; } 25% { content: '.'; } 50% { content: '..'; } 75% { content: '...'; } }

/* modal */
.wd-overlay { position: fixed; inset: 0; z-index: var(--wd-z-modal); background: var(--wd-scrim); display: flex; align-items: center; justify-content: center; padding: var(--wd-s-6); -webkit-app-region: no-drag; }
.wd-modal { max-width: calc(100vw - 40px); max-height: calc(100vh - 48px); display: flex; flex-direction: column; background: var(--wd-bg); color: var(--wd-text); border-radius: var(--wd-r-lg); box-shadow: var(--wd-shadow-modal); overflow: hidden; font-size: var(--wd-fs-ui); }
.wd-overlay { animation: wdOverlayIn var(--wd-dur-2) var(--wd-ease); }
.wd-modal { animation: wdModalIn var(--wd-dur-3) var(--wd-ease); }
@keyframes wdOverlayIn { from { opacity: 0; } to { opacity: 1; } }
@keyframes wdModalIn { from { opacity: 0; transform: translateY(6px) scale(.985); } to { opacity: 1; transform: none; } }
/* 浮动层入场：菜单 / 筛选浮层 / 选择器 / 选区工具条 / 参考浮层 / 体检卡 统一从锚点方向轻微淡入上移 */
@keyframes wdPopupIn { from { opacity: 0; transform: translateY(-4px) scale(.985); } to { opacity: 1; transform: none; } }
.wd-menu, .wd-filter-pop, .wd-citepicker, .wd-anno-picker, .wd-selbar, .wd-ref-peek, .wd-lint-pop, .wd-aw-sesspop, .wd-rich-tool-menu, .wd-table-menu { animation: wdPopupIn var(--wd-dur-2) var(--wd-ease); }
.wd-modal * { box-sizing: border-box; }
.wd-modal-head { flex: none; display: flex; align-items: center; justify-content: space-between; padding: var(--wd-s-3) var(--wd-s-4) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); }
.wd-modal-title { font-size: var(--wd-fs-title); font-weight: 600; }
.wd-modal-body { flex: 1; min-height: 0; overflow: auto; padding: var(--wd-s-3) var(--wd-s-4); }
.wd-modal-foot { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: var(--wd-s-2); padding: var(--wd-s-3) var(--wd-s-4); border-top: 1px solid var(--wd-border-soft); }
.wd-modal .wd-btn, .wd-modal .wd-iconbtn, .wd-modal .wd-input, .wd-modal .wd-select, .wd-modal .wd-textarea { font-family: inherit; font-size: var(--wd-fs-ui); }
.wd-modal .wd-btn { display: inline-flex; align-items: center; gap: var(--wd-s-1); height: 28px; padding: 0 var(--wd-s-3); border-radius: var(--wd-r-sm); border: 1px solid var(--wd-border); background: var(--wd-bg); color: var(--wd-text); cursor: pointer; white-space: nowrap; }
.wd-modal .wd-btn:hover:not(:disabled) { background: var(--wd-hover); }
.wd-modal .wd-btn:disabled { opacity: .45; cursor: default; }
.wd-modal .wd-btn-primary { background: var(--wd-accent); border-color: var(--wd-accent); color: var(--wd-on-accent) !important; }
.wd-modal .wd-btn-danger { color: var(--wd-error) !important; border-color: color-mix(in srgb, var(--wd-error) 35%, transparent); }
.wd-trash-group { margin-bottom: var(--wd-s-3); }
.wd-trash-group-title { display: flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-ui); font-weight: 600; margin: 0 0 var(--wd-s-2) var(--wd-s-1); }
.wd-trash-item { display: flex; align-items: flex-start; gap: var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); margin-bottom: var(--wd-s-1); }
.wd-trash-item-main { flex: 1; min-width: 0; }
.wd-trash-item .t { display: flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-ui); font-weight: 500; word-break: break-word; }
.wd-trash-item .s { font-size: var(--wd-fs-pane); color: var(--wd-text3); margin-top: var(--wd-s-1); }
.wd-trash-item .x { font-size: var(--wd-fs-pane); color: var(--wd-text2); margin-top: var(--wd-s-1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-trash-item .wd-btn { flex: none; }
.wd-trash-actions { display: flex; align-items: center; gap: var(--wd-s-1); flex: none; }
.wd-modal-foot-left { display: flex; align-items: center; gap: var(--wd-s-2); margin-right: auto; }
.wd-data-panel { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-data-row { display: flex; align-items: flex-start; gap: var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-1); border-bottom: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-ui); }
.wd-data-row .k { flex: 0 0 150px; color: var(--wd-text2); }
.wd-data-row .v { flex: 1; min-width: 0; color: var(--wd-text); word-break: break-word; }
.wd-data-row .x { font-size: var(--wd-fs-pane); color: var(--wd-text3); margin-top: var(--wd-s-1); line-height: 1.5; }
.wd-data-section-t { margin: var(--wd-s-3) 0 var(--wd-s-1); font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text2); }
.wd-data-note { display: flex; align-items: flex-start; gap: var(--wd-s-2); margin-top: var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-3); border-radius: var(--wd-r-sm); background: var(--wd-warn-soft); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-data-note .wd-ic { flex: none; margin-top: var(--wd-s-1); color: var(--wd-warn); }
.wd-data-panel-wrap { max-height: 62vh; overflow-y: auto; padding-right: var(--wd-s-1); }
.wd-data-sub { font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.55; margin: var(--wd-s-1) 0 var(--wd-s-2); }
.wd-data-ext-form { display: flex; gap: var(--wd-s-2); align-items: center; margin: var(--wd-s-1) 0 var(--wd-s-2); }
.wd-data-ext-form .wd-input { flex: 1; min-width: 0; height: var(--wd-ctl-h-sm); font-size: var(--wd-fs-pane); }
.wd-data-ext-opts { display: flex; flex-direction: column; gap: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text2); margin-bottom: var(--wd-s-2); }
.wd-data-ext-opts label { display: flex; align-items: center; gap: var(--wd-s-1); cursor: pointer; }
.wd-data-ext-actions { display: flex; gap: var(--wd-s-2); margin: var(--wd-s-1) 0 var(--wd-s-2); }
.wd-data-pkg { display: flex; align-items: center; gap: var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-1); border-bottom: 1px solid var(--wd-border-soft); }
.wd-data-pkg-main { flex: 1; min-width: 0; }
.wd-data-pkg-main .n { font-size: var(--wd-fs-ui); color: var(--wd-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-data-pkg-main .m { font-size: var(--wd-fs-pane); color: var(--wd-text3); margin-top: var(--wd-s-1); line-height: 1.45; }
.wd-data-pkg-actions { display: flex; gap: var(--wd-s-2); flex: none; }
.wd-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: var(--wd-fs-pane); word-break: break-all; }
.wd-modal .wd-iconbtn { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: var(--wd-r-sm); border: none; background: transparent; color: var(--wd-text3); cursor: pointer; }
.wd-modal .wd-iconbtn:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-modal .wd-input, .wd-modal .wd-select, .wd-modal .wd-textarea { border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); padding: var(--wd-s-1) var(--wd-s-2); outline: none; }
.wd-modal .wd-input:focus, .wd-modal .wd-select:focus, .wd-modal .wd-textarea:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-form-row { display: flex; flex-direction: column; gap: var(--wd-s-1); margin-bottom: var(--wd-s-3); }
.wd-form-row > label { font-size: var(--wd-fs-pane); color: var(--wd-text2); font-weight: 500; }
.wd-form-hint { font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.5; }
.wd-creator-types { display: flex; flex-direction: column; gap: var(--wd-s-1); margin-top: var(--wd-s-2); }
.wd-creator-type-row { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-creator-type-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-creator-type-row select { flex: 0 0 auto; width: auto; min-width: 96px; }
.wd-radio-row { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-1) 0; cursor: pointer; }
.wd-dialog-text { line-height: 1.7; white-space: pre-wrap; }
.wd-err-text { color: var(--wd-error); font-size: var(--wd-fs-pane); white-space: pre-wrap; }
/* 4.1 就近字段错误：空时不占位；出错字段加红框 + aria-invalid */
.wd-field-err { margin-top: var(--wd-s-1); color: var(--wd-error); font-size: var(--wd-fs-pane); white-space: pre-wrap; }
.wd-field-err:empty { display: none; }
.wd-input.is-invalid, .wd-select.is-invalid, .wd-input[aria-invalid="true"], .wd-select[aria-invalid="true"] { border-color: var(--wd-error); box-shadow: 0 0 0 2px color-mix(in srgb, var(--wd-error) 22%, transparent); }
.wd-note-list { display: flex; flex-direction: column; gap: var(--wd-s-1); max-height: 240px; overflow: auto; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-1); }
.wd-check-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-2); border-radius: var(--wd-r-sm); cursor: pointer; font-size: var(--wd-fs-ui); line-height: 1.45; }
.wd-check-row:hover { background: var(--wd-hover); }
.wd-check-row input { margin-top: var(--wd-s-1); }
.wd-filepre { white-space: pre-wrap; word-break: break-word; font-family: inherit; font-size: var(--wd-fs-ui); line-height: 1.8; background: var(--wd-bg1); border-radius: var(--wd-r-sm); padding: var(--wd-s-3) var(--wd-s-3); max-height: 52vh; overflow: auto; margin: 0; }
.wd-filepre-locate { max-height: 58vh; }
.wd-filemark { background: var(--wd-mark-file); color: var(--wd-mark-fg); border-radius: var(--wd-r-xs); padding: var(--wd-s-1) 0; box-shadow: 0 0 0 2px var(--wd-mark-file); scroll-margin: 80px; }
.wd-fileloc { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-fileloc-hint { margin: 0; }
.wd-fileloc-miss { color: var(--wd-warn); }
/* Zotero 改动同步弹窗 */
.wd-sync { display: flex; flex-direction: column; gap: var(--wd-s-3); min-height: 120px; }
.wd-sync-stats { display: flex; flex-wrap: wrap; gap: var(--wd-s-2); }
.wd-sync-stat { display: inline-flex; align-items: baseline; gap: var(--wd-s-1); font-size: var(--wd-fs-pane); padding: var(--wd-s-1) var(--wd-s-3); border-radius: 999px; background: var(--wd-bg1); border: 1px solid var(--wd-border-soft); color: var(--wd-text2); }
.wd-sync-stat b { font-weight: 600; font-size: var(--wd-fs-ui); }
.wd-sync-stat.accent { color: var(--wd-accent); background: var(--wd-accent-soft); border-color: transparent; }
.wd-sync-stat.warn { color: var(--wd-warn); background: var(--wd-warn-soft); border-color: transparent; }
.wd-sync-stat.err { color: var(--wd-error); background: var(--wd-error-soft); border-color: transparent; }
.wd-sync-sec { display: flex; align-items: baseline; gap: var(--wd-s-2); margin-top: var(--wd-s-1); }
.wd-sync-sec-title { font-size: var(--wd-fs-ui); font-weight: 600; white-space: nowrap; }
.wd-sync-sec .wd-faint { flex: 1 1 auto; font-size: var(--wd-fs-pane); }
.wd-sync-list { display: flex; flex-direction: column; gap: var(--wd-s-2); max-height: 44vh; overflow: auto; padding-right: var(--wd-s-1); }
.wd-sync-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); cursor: pointer; }
.wd-sync-row.on { border-color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-sync-row.locked { cursor: default; background: var(--wd-bg1); }
.wd-sync-row input { margin: var(--wd-s-1) 0 0; flex: none; }
.wd-sync-lock { width: 16px; height: 16px; flex: none; display: inline-flex; align-items: center; justify-content: center; color: var(--wd-text3); margin-top: var(--wd-s-1); }
.wd-sync-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-sync-head { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-sync-title { font-size: var(--wd-fs-ui); font-weight: 500; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.wd-sync-diff { display: flex; flex-direction: column; gap: var(--wd-s-1); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-sync-old { color: var(--wd-text3); padding-left: var(--wd-s-2); border-left: 2px solid var(--wd-border); }
.wd-sync-new { color: var(--wd-text); padding-left: var(--wd-s-2); border-left: 2px solid var(--wd-accent); }
.wd-sync-inline { font-size: var(--wd-fs-pane); color: var(--wd-text2); display: flex; align-items: center; gap: var(--wd-s-1); flex-wrap: wrap; }
.wd-sync-inline .wd-sync-old, .wd-sync-inline .wd-sync-new { padding: 0; border: 0; }
.wd-sync-members { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-sync-members-head { font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text2); }
.wd-sync-member { display: flex; flex-direction: column; gap: var(--wd-s-1); padding-top: var(--wd-s-1); border-top: 1px solid var(--wd-border-soft); }
.wd-sync-member-head { display: flex; align-items: center; gap: var(--wd-s-1); flex-wrap: wrap; }
.wd-sync-actions { display: flex; gap: var(--wd-s-2); margin-top: var(--wd-s-2); }
.wd-sync-foot { display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; }
.wd-pk-pv-actions { display: inline-flex; align-items: center; gap: var(--wd-s-2); }
.wd-mediawrap { display: flex; justify-content: center; align-items: center; background: var(--wd-bg1); border-radius: var(--wd-r-sm); padding: var(--wd-s-3); min-height: 80px; }
.wd-mediawrap img { max-width: 100%; max-height: 58vh; border-radius: var(--wd-r-xs); display: block; }
.wd-note-image { display: block; margin: 0 0 var(--wd-s-3); background: transparent; padding: 0; }
.wd-note-image img { max-width: 100%; max-height: 60vh; border-radius: var(--wd-r-sm); display: block; }
.wd-note-image-edit img { max-height: 32vh; }
.wd-mediawrap video { max-width: 100%; max-height: 58vh; border-radius: var(--wd-r-xs); background: var(--wd-media-bg); }
.wd-mediawrap audio { width: 100%; }
.wd-pdfwrap { width: 100%; height: 60vh; border: 0; border-radius: var(--wd-r-sm); background: var(--wd-bg1); display: block; }
.wd-import-bar { font-size: var(--wd-fs-micro); color: var(--wd-text3); padding: var(--wd-s-1) var(--wd-s-3); }
.wd-imgwrap { display: flex; align-items: center; justify-content: center; background: var(--wd-bg1); border-radius: var(--wd-r-sm); padding: var(--wd-s-3); min-height: 120px; }
.wd-imgwrap img { max-width: 100%; max-height: 56vh; border-radius: var(--wd-r-xs); }
.wd-refdetail .row { margin-bottom: var(--wd-s-2); font-size: var(--wd-fs-ui); line-height: 1.65; word-break: break-word; }
.wd-refdetail .k { color: var(--wd-text3); margin-right: var(--wd-s-1); }

/* version diff */
.wd-diff-chapter { margin-bottom: var(--wd-s-4); }
.wd-diff-chapter h4 { margin: 0 0 var(--wd-s-1); font-size: var(--wd-fs-ui); }
.wd-diff { font-family: var(--wd-mono); font-size: var(--wd-fs-pane); line-height: 1.6; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); overflow: auto; max-height: 40vh; background: var(--wd-bg); }
.wd-diff .ln { padding: 0 var(--wd-s-2); white-space: pre-wrap; word-break: break-word; }
.wd-diff .add { background: var(--wd-diff-add-bg); }
.wd-diff .del { background: var(--wd-error-soft); }
.wd-diff .same { color: var(--wd-text2); }
.wd-diff .tag { display: inline-block; width: 12px; color: var(--wd-text3); user-select: none; }

/* toast / 通知 */
.wd-toasts { position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%); z-index: var(--wd-z-toast); display: flex; flex-direction: column; gap: var(--wd-s-2); align-items: center; pointer-events: none; }
.wd-toast { display: flex; align-items: center; gap: var(--wd-s-3); background: var(--wd-toast-bg); color: var(--wd-toast-fg); padding: var(--wd-s-2) var(--wd-s-4); border-radius: var(--wd-r-sm); font-size: var(--wd-fs-ui); line-height: 1.5; box-shadow: var(--wd-shadow-toast); max-width: min(70vw, 520px); pointer-events: auto; cursor: pointer; }
.wd-toast-interactive { cursor: default; }
.wd-char-count { margin-top: var(--wd-s-1); font-variant-numeric: tabular-nums; }
.wd-char-count.is-over { color: var(--wd-error); }
/* 4.7 长文案 toast：限宽 + 任意处折行 + 行高 1.5，不撑到贴右边缘 */
.wd-toast-msg { flex: 1 1 auto; min-width: 0; white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; line-height: 1.5; }
.wd-toast-btn { flex: none; height: 22px; padding: 0 var(--wd-s-2); border-radius: var(--wd-r-sm); border: 1px solid var(--wd-toast-btn-line); background: transparent; color: inherit; font: inherit; font-size: var(--wd-fs-pane); cursor: pointer; }
.wd-toast-btn:hover:not(:disabled) { background: var(--wd-toast-btn-hover); }
.wd-toast-btn:disabled { opacity: .6; cursor: default; }
.wd-toast-close { flex: none; width: 18px; height: 18px; padding: 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: inherit; font-size: var(--wd-fs-title); line-height: 1; cursor: pointer; opacity: .7; }
.wd-toast-close:hover { opacity: 1; background: var(--wd-toast-btn-hover); }
.wd-toast-progress { flex-wrap: wrap; min-width: 280px; cursor: default; }
.wd-toast-bar { flex: 1 0 100%; height: 3px; border-radius: var(--wd-r-xs); background: var(--wd-toast-line); overflow: hidden; }
.wd-toast-bar > i { display: block; height: 100%; width: 0; background: var(--wd-toast-fg); transition: width var(--wd-dur-3) var(--wd-ease); }
.wd-toast.err { background: var(--wd-toast-err); }
.wd-toast.warn { background: var(--wd-toast-warn); }
.wd-loading { flex: 1; display: flex; align-items: center; justify-content: center; color: var(--wd-text3); gap: var(--wd-s-2); }
/* 骨架屏：首次求值 / 切项目时占位，避免整屏空白 + 一行文字；扫光只动 background-position，低对比不抢视线 */
.wd-skel { flex: 1; min-height: 0; display: flex; gap: var(--wd-s-3); padding: var(--wd-s-3); overflow: hidden; }
.wd-skel-col { display: flex; flex-direction: column; gap: var(--wd-s-2); min-width: 0; min-height: 0; }
.wd-skel-side { flex: 0 0 22%; padding: var(--wd-s-3) var(--wd-s-2); }
.wd-skel-main { flex: 1 1 auto; gap: var(--wd-s-3); background: var(--wd-panel); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); padding: var(--wd-s-8) var(--wd-s-10); }
.wd-skel-aside { flex: 0 0 24%; padding: var(--wd-s-3) var(--wd-s-2); }
.wd-skel-project .wd-skel-main { max-width: var(--wd-paper-max); margin: 0 auto; }
.wd-skel-bar { flex: none; height: 10px; border-radius: var(--wd-r-xs); background: linear-gradient(90deg, var(--wd-bg2) 20%, var(--wd-bg3) 40%, var(--wd-bg2) 60%); background-size: 300% 100%; animation: wdSkel 1.4s linear infinite; }
.wd-skel-bar.wd-skel-h { height: 18px; }
.wd-skel-bar.wd-skel-gap { margin-top: var(--wd-s-3); }
.wd-w40 { width: 40%; } .wd-w50 { width: 50%; } .wd-w55 { width: 55%; } .wd-w60 { width: 60%; } .wd-w70 { width: 70%; } .wd-w75 { width: 75%; } .wd-w80 { width: 80%; } .wd-w85 { width: 85%; } .wd-w88 { width: 88%; } .wd-w90 { width: 90%; } .wd-w92 { width: 92%; } .wd-w95 { width: 95%; } .wd-w100 { width: 100%; }
@keyframes wdSkel { from { background-position: 100% 0; } to { background-position: -100% 0; } }
@media (prefers-reduced-motion: reduce) { .wd-skel-bar { animation: none !important; } }
/* 统一 tooltip 层（20c-tooltip.js）：替代原生 title，可样式化、键盘聚焦立即显示；挂在 body，层级低于 toast */
.wd-tooltip { position: fixed; z-index: var(--wd-z-peek); max-width: 280px; padding: var(--wd-s-1) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-toast-bg); color: var(--wd-toast-fg); font-family: var(--wd-font-ui); font-size: var(--wd-fs-caption); line-height: 1.45; text-align: left; white-space: normal; overflow-wrap: anywhere; pointer-events: none; box-shadow: var(--wd-shadow-menu); animation: wdTooltipIn var(--wd-dur-1) var(--wd-ease); }
.wd-tooltip[data-placement="bottom"] { animation-name: wdTooltipInDown; }
@keyframes wdTooltipIn { from { opacity: 0; transform: translateY(2px); } to { opacity: 1; transform: none; } }
@keyframes wdTooltipInDown { from { opacity: 0; transform: translateY(-2px); } to { opacity: 1; transform: none; } }
/* mode switch + menus */
.wd-seg { display: inline-flex; align-items: center; flex: none; padding: var(--wd-s-1); gap: var(--wd-s-1); background: var(--wd-bg2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); white-space: nowrap; }
.wd-seg-btn { flex: none; display: inline-flex; align-items: center; justify-content: center; gap: var(--wd-s-2); height: 30px; padding: 0 var(--wd-s-3); border: 0; background: transparent; color: var(--wd-text2); font-size: var(--wd-fs-ui); line-height: 1; white-space: nowrap; border-radius: var(--wd-r-sm); cursor: pointer; transition: var(--wd-t);; }
.wd-seg-btn:hover { color: var(--wd-text); background: var(--wd-bg3); }
.wd-seg-btn.on { background: var(--wd-sel-bg); color: var(--wd-accent); font-weight: 600; box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
.wd-seg-btn.on:hover { background: var(--wd-sel-bg); }
/* 四段步骤条不再在节点上挂待办小点 / 红点：待办数只放在悬停提示与读屏标签里 */
/* 挂在 body 上的浮层统一继承界面字体与正文色，避免回退到宿主 16px 字体导致内容撑爆、透字。 */
.wd-overlay, .wd-toasts, .wd-menu, .wd-citepicker, .wd-selbar, .wd-aipop, .wd-rich-cite-pop, .wd-inline-cite, .wd-comment-cite-pop, .wd-table-menu, .wd-rich-tool-menu, .wd-drop-caret, .wd-drop-hint, .wd-drag-ghost, .wd-lint-pop, .wd-ref-peek, .wd-aw-cite-pop, .wd-aiw-backdrop, .wd-aipop-drawer { font-family: var(--wd-font-ui); font-size: var(--wd-fs-pane); line-height: 1.45; color: var(--wd-text); }
.wd-menu { position: fixed; z-index: var(--wd-z-menu); min-width: 190px; max-width: 320px; padding: var(--wd-s-1); background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-menu); }
.wd-menu-item { display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-2) var(--wd-s-3); border: 0; background: transparent; color: var(--wd-text); font-size: var(--wd-fs-ui); border-radius: var(--wd-r-sm); cursor: pointer; text-align: left; }
.wd-menu-item:hover:not(:disabled) { background: var(--wd-hover); }
.wd-menu-item:disabled { opacity: .5; cursor: default; }
.wd-menu-item.checked { color: var(--wd-accent); }
.wd-menu-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-menu-hint { color: var(--wd-text3); font-size: var(--wd-fs-pane); }
.wd-menu-sep { height: 1px; margin: var(--wd-s-1) var(--wd-s-1); background: var(--wd-border-soft); }

/* chapter materials (right pane) */
.wd-materials { flex: none; width: 320px; min-height: 0; display: flex; flex-direction: column; border-left: 1px solid var(--wd-border-soft); background: var(--wd-bg1); }
.wd-mat-head { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-3) var(--wd-s-4) var(--wd-s-2); }
/* 搜索即添加：输入即筛选；「可添加」的结果点一下就关联到本章。 */
.wd-mat-searchrow { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: 0 var(--wd-s-4) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); }
.wd-mat-searchic { flex: none; display: inline-flex; color: var(--wd-text3); }
.wd-mat-search { flex: 1; min-width: 0; height: 28px; font-size: var(--wd-fs-pane); }
.wd-mat-sec { padding: var(--wd-s-3) var(--wd-s-3) var(--wd-s-1); font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text2); }
.wd-mat-refsec { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); margin-top: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-1); font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-text3); letter-spacing: .02em; }
.wd-mat-refsec:first-child { margin-top: 0; }
.wd-mat-refsec-n { min-width: 18px; padding: 0 var(--wd-s-1); height: 16px; line-height: 16px; border-radius: 999px; background: var(--wd-bg2); color: var(--wd-text3); font-size: var(--wd-fs-micro); font-weight: 500; text-align: center; font-variant-numeric: tabular-nums; }
.wd-mat-addrow { display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-1) var(--wd-s-2); border: 0; background: transparent; color: inherit; font: inherit; text-align: left; border-radius: var(--wd-r-sm); cursor: pointer; }
.wd-mat-addrow:hover { background: var(--wd-hover); }
.wd-mat-addrow .t { flex: 1; min-width: 0; font-size: var(--wd-fs-ui); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-mat-addrow .s { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; }
.wd-mat-addrow .plus { flex: none; display: inline-flex; color: var(--wd-accent); }
.wd-mat-title { font-size: var(--wd-fs-pane); font-weight: 600; letter-spacing: .3px; color: var(--wd-text2); }
.wd-mat-head .grow { flex: 1; }
/* 右栏页签 = 分段页签（与 ② 大纲右栏类型切换、笔记范围分段同一套语法：浅底槽 + 等宽分段 + 选中浅蓝底/墨蓝描边） */
.wd-mat-tabs { flex: none; display: flex; gap: var(--wd-s-1); margin: 0 var(--wd-s-3) var(--wd-s-2); padding: var(--wd-s-1); border-radius: var(--wd-r-md); border: 1px solid var(--wd-border-soft); background: var(--wd-bg2); }
.wd-mat-tab { position: relative; flex: 1 1 auto; min-width: 0; display: inline-flex; align-items: center; justify-content: center; gap: var(--wd-s-1); height: 28px; padding: 0 var(--wd-s-1); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); font-weight: 500; white-space: nowrap; cursor: pointer; transition: var(--wd-t);; }
.wd-mat-tab:hover { color: var(--wd-text); background: var(--wd-bg3); }
.wd-mat-tab:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--wd-accent-ring); }
/* 5.1 页签选中与行 / 步骤条同一符号：浅蓝底 + 2px 墨蓝描边（不再用底线） */
.wd-mat-tab.on { background: var(--wd-sel-bg); color: var(--wd-accent); font-weight: 600; box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
.wd-mat-tab.on:hover { background: var(--wd-sel-bg); }
.wd-mat-tab.on:focus-visible { box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
.wd-mat-tab.on::after { content: none; }
.wd-mat-tab svg { flex: none; opacity: .7; }
.wd-mat-tab.on svg { opacity: 1; color: var(--wd-accent); }
.wd-mat-tab-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-mat-tab-n { flex: none; min-width: 14px; padding: 0 var(--wd-s-1); height: 15px; line-height: 15px; border-radius: 999px; background: var(--wd-fill-subtle); color: var(--wd-text3); font-size: var(--wd-fs-micro); font-weight: 500; font-variant-numeric: tabular-nums; text-align: center; }
.wd-mat-tab.on .wd-mat-tab-n { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-mat-tab-n.is-warn, .wd-mat-tab.on .wd-mat-tab-n.is-warn { background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-mat-toolbar { display: flex; align-items: center; gap: var(--wd-s-2); min-height: 28px; padding: 0 var(--wd-s-1) var(--wd-s-2); }
.wd-mat-toolbar .grow { flex: 1; min-width: 4px; }
.wd-mat-toolbar .wd-mat-cited { margin-left: 0; font-size: var(--wd-fs-pane); }
.wd-mat-toolbar .wd-linkbtn { font-size: var(--wd-fs-micro); }
.wd-mat-toolbar .wd-board-ai.is-on { color: var(--wd-accent); }
.wd-mat-subhead { display: flex; align-items: center; gap: var(--wd-s-2); min-height: 28px; padding: 0 var(--wd-s-2) var(--wd-s-2); }
.wd-mat-subhead .grow { flex: 1; min-width: 4px; }
.wd-mat-subhead .wd-linkbtn { flex: none; white-space: nowrap; font-size: var(--wd-fs-micro); }
.wd-mat-subtitle { min-width: 0; font-size: var(--wd-fs-pane); color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-mat-subtitle b { color: var(--wd-text2); font-weight: 600; font-variant-numeric: tabular-nums; }
.wd-mat-inherited { margin-top: var(--wd-s-3); padding-top: var(--wd-s-2); border-top: 1px dashed var(--wd-border-soft); }
.wd-mat-inherited .wd-mat-grouphead { padding: 0 var(--wd-s-2) var(--wd-s-1); }
.wd-mat-inherited .wd-mat-count { margin-left: 0; }
.wd-mat-inh-title { font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text2); }
.wd-mat-inh-sub { margin-left: auto; font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-mat-body { flex: 1; min-height: 0; padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-4); }
/* ③ 章节右栏「规划」页：复用大纲规划稿，按右栏宽度收窄留白与缩进 */
.wd-mat-body.is-plan { padding: 0 0 var(--wd-s-5); }
.wd-plan-paper.wd-mat-planpaper { flex: none; min-height: 0; overflow: visible; padding: var(--wd-s-1) var(--wd-s-3) var(--wd-s-5); }
.wd-mat-plan-empty-tip { margin: 0 var(--wd-s-3) var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-bg1); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-mat-planpaper .wd-plan-sec { padding: var(--wd-s-2) 0 var(--wd-s-3); }
.wd-mat-planpaper .wd-plan-sec.depth-1 { padding-left: var(--wd-s-3); }
.wd-mat-planpaper .wd-plan-sec.depth-2 { padding-left: var(--wd-s-5); }
.wd-mat-planpaper .wd-plan-sec.depth-3 { padding-left: var(--wd-s-8); }
.wd-mat-planpaper .wd-plan-sec-title { font-size: var(--wd-fs-ui); }
.wd-plan-addbtn { flex: none; align-self: center; width: 20px; height: 20px; color: var(--wd-text3); opacity: .55; }
.wd-plan-addbtn:hover { opacity: 1; color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-mat-inh.wd-plan-inherited { margin: var(--wd-s-1) var(--wd-s-3) 0; padding: var(--wd-s-2) 0 0; border-top: 1px dashed var(--wd-border-soft); }
.wd-mat-inh-sum { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-1); cursor: pointer; list-style: none; user-select: none; -webkit-user-select: none; }
.wd-mat-inh-sum::-webkit-details-marker { display: none; }
.wd-mat-inh-sum::before { content: '▸'; flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-plan-inherited[open] .wd-mat-inh-sum::before { content: '▾'; }
.wd-mat-inh-sum:hover .wd-mat-inh-title { color: var(--wd-text); }
.wd-mat-inh-list { padding-top: var(--wd-s-1); }
/* —— 注释：右栏卡片（章节 / 全文共用）。编号按正文出现顺序，色相与引用蓝区分开 —— */
.wd-comments-list { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-comments-book { gap: var(--wd-s-3); }
.wd-comments-book .wd-comment-group { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-comment-grouphead { display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-1) var(--wd-s-1) var(--wd-s-1); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); text-align: left; cursor: pointer; }
.wd-comment-grouphead:hover { background: var(--wd-hover); }
.wd-comment-group-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.wd-comment-group-n { flex: none; margin-left: auto; font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-comment-card { position: relative; display: flex; flex-direction: column; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); transition: var(--wd-t);; }
.wd-comment-card:hover { border-color: var(--wd-border); }
.wd-comment-card.on { border-color: var(--wd-border); background: var(--wd-bg1); }
.wd-comment-card.orphan { border-color: var(--wd-warn); border-style: dashed; }
.wd-comment-top { display: flex; align-items: flex-start; gap: var(--wd-s-2); min-width: 0; }
.wd-comment-badge { flex: none; display: inline-flex; align-items: baseline; justify-content: flex-start; min-width: 0; height: auto; padding: 0; border: 0; border-radius: 0; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-micro); font-weight: 500; font-variant-numeric: tabular-nums; line-height: 1.5; white-space: nowrap; cursor: pointer; }
.wd-comment-badge:hover { color: var(--wd-text); text-decoration: underline; }
.wd-comment-badge.orphan { color: var(--wd-warn); cursor: default; }
.wd-comment-quote { flex: 1; min-width: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; padding-left: var(--wd-s-2); border-left: 2px solid var(--wd-border-soft); font-size: var(--wd-fs-pane); line-height: 1.5; color: var(--wd-text3); overflow-wrap: anywhere; }
.wd-comment-text { width: 100%; box-sizing: border-box; min-height: 46px; padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-pane); line-height: 1.6; outline: none; resize: none; overflow-y: auto; transition: var(--wd-t);; }
.wd-comment-text::placeholder { color: var(--wd-text3); }
.wd-comment-preview { padding: var(--wd-s-1) var(--wd-s-2); border-left: 2px solid var(--wd-border); border-radius: var(--wd-r-xs); background: var(--wd-bg1); font-size: var(--wd-fs-pane); line-height: 1.55; color: var(--wd-text2); word-break: break-word; }
.wd-comment-cite-pop { position: fixed; z-index: var(--wd-z-subpop); font-family: var(--wd-font-ui); width: 320px; max-width: calc(100vw - 16px); max-height: min(60vh, 420px); overflow-y: auto; padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-panel); box-shadow: var(--wd-shadow-menu); }
.wd-comment-text:focus { border-color: var(--wd-accent); background: var(--wd-bg); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-comment-foot { display: flex; align-items: center; gap: var(--wd-s-2); min-height: 20px; }
.wd-comment-foot .grow { flex: 1; }
.wd-comment-foot .wd-linkbtn { font-size: var(--wd-fs-micro); }
.wd-comments-empty { margin: var(--wd-s-1) var(--wd-s-1); padding: var(--wd-s-5) var(--wd-s-4); border: 1px dashed var(--wd-border); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-comments-empty-t { margin-bottom: var(--wd-s-1); font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text2); }
.wd-comments-empty-d { font-size: var(--wd-fs-pane); line-height: 1.65; color: var(--wd-text3); }
.wd-mat-group { margin-top: var(--wd-s-2); }
.wd-mat-headextras { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-2); }
/* 分组头：左侧是折叠按钮，右侧可放一个次要动作（如「限定范围」）。 */
.wd-mat-grouphead { display: flex; align-items: center; gap: var(--wd-s-1); width: 100%; padding-right: var(--wd-s-1); }
.wd-mat-grouptoggle { flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-2); border: 0; background: transparent; color: var(--wd-text2); font-size: var(--wd-fs-pane); font-weight: 600; border-radius: var(--wd-r-sm); cursor: pointer; text-align: left; }
.wd-mat-grouptoggle:hover { background: var(--wd-hover); }
.wd-mat-grouphead .wd-linkbtn { flex: none; font-size: var(--wd-fs-micro); }
/* 「展开全部 N 篇」：文献池过长时默认只列前若干条。 */
.wd-mat-more { display: block; width: 100%; padding: var(--wd-s-1) var(--wd-s-2); border: 0; background: transparent; color: var(--wd-accent); font-size: var(--wd-fs-pane); text-align: left; cursor: pointer; border-radius: var(--wd-r-sm); }
.wd-mat-more:hover { background: var(--wd-hover); }
/* 行内小标记：「已引」「段 N」等。 */
.wd-mat-tag { display: inline-flex; align-items: center; height: 15px; padding: 0 var(--wd-s-1); margin-left: var(--wd-s-2); border-radius: var(--wd-r-xs); background: var(--wd-ok-soft); color: var(--wd-ok); font-size: var(--wd-fs-micro); vertical-align: 1px; }
/* 继承自上级节点的材料（设计稿 §8.2）：写作时可见、只读（不能在这里解除关联），仍可点开阅读与拖入正文。 */
.wd-mat-item.inherited .wd-mat-row .t { color: var(--wd-text2); }
.wd-mat-count { margin-left: auto; min-width: 18px; padding: 0 var(--wd-s-2); height: 17px; line-height: 17px; border-radius: 999px; background: var(--wd-bg2); color: var(--wd-text3); font-size: var(--wd-fs-micro); text-align: center; font-variant-numeric: tabular-nums; }
.wd-pane-head-u > .wd-mat-count { margin-left: 0; flex: none; }
/* 组头右端的汇总：「已用 5 / 8」——这一章挂了几条笔记、其中几条已经写进正文。 */
.wd-mat-cited { flex: none; margin-left: var(--wd-s-2); font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; }
.wd-mat-item { border-radius: var(--wd-r-sm); }
.wd-mat-item.open { background: var(--wd-bg2); }
/* 文献行：不折叠抽屉；主操作「引用」常驻右侧 */
.wd-mat-rowacts { position: absolute; top: 5px; right: 5px; display: none; gap: var(--wd-s-1); align-items: center; }
/* 文献行：右侧是纯图标「插入引用」按钮；选择器用三元类压过后面 .wd-mat-row 的 padding 简写，避免按钮压住标题 */
.wd-mat-item .wd-mat-row.wd-mat-refrow { padding-right: var(--wd-s-10); }
.wd-mat-refrow .wd-mat-rowacts { display: none; }
.wd-mat-refact { position: absolute; top: 6px; right: 6px; display: flex; }
.wd-mat-citebtn { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text2); line-height: 1; cursor: pointer; transition: var(--wd-t); }
.wd-mat-citebtn:hover { background: var(--wd-accent-soft); border-color: var(--wd-accent); color: var(--wd-accent); }
.wd-mat-item.is-cite-target { animation: wd-cite-flash 1.7s ease-out; }
.wd-rich-pm .wd-rd-cite.is-cite-target { animation: wd-cite-flash 1.7s ease-out; border-radius: var(--wd-r-xs); }
.wd-rich-pm .wd-rd-cite.is-cite-located { background: var(--wd-accent-soft); color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-ring); border-radius: var(--wd-r-xs); }
@keyframes wd-cite-flash { 0%, 35% { background: var(--wd-accent-soft); box-shadow: inset 0 0 0 1px var(--wd-accent); } 100% { background: transparent; box-shadow: inset 0 0 0 1px transparent; } }
.wd-side-reflist { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-rich-pm .wd-rd-cite[data-cite-key] { cursor: pointer; }
.wd-rich-pm .wd-rd-cite[data-cite-key]:hover { background: var(--wd-accent-soft); text-decoration: underline; }
.wd-mat-row { padding: var(--wd-s-2) var(--wd-s-3); border-radius: var(--wd-r-sm); cursor: pointer; }
.wd-mat-row:hover { background: var(--wd-hover); }
.wd-mat-row .t { font-size: var(--wd-fs-ui); color: var(--wd-text); line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-mat-row .s { margin-top: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-mat-row .x { margin-top: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text2); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-mat-detail { padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-2); }
.wd-mat-text { max-height: 220px; overflow: auto; padding: var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-panel); border: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-pane); line-height: 1.6; color: var(--wd-text2); white-space: pre-wrap; word-break: break-word; }
.wd-mat-actions { display: flex; flex-wrap: wrap; gap: var(--wd-s-2); margin-top: var(--wd-s-2); }
.wd-linkbtn { border: 0; background: transparent; color: var(--wd-accent); font-size: var(--wd-fs-pane); cursor: pointer; padding: 0; margin-left: var(--wd-s-1); }
.wd-linkbtn:hover { text-decoration: underline; }
.wd-linkbtn:disabled { opacity: .45; cursor: default; text-decoration: none; }

/* library mode */
.wd-lib { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.wd-lib-body { flex: 1; min-height: 0; display: flex; flex-direction: column; max-width: 980px; width: 100%; margin: 0 auto; padding: var(--wd-s-2) var(--wd-s-3) 0; }

/* 素材页主从布局：中列紧凑列表，右栏阅读 / 编辑区（点条目只换右栏，不弹窗） */
.wd-lib-body > .wd-left-col { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; position: relative; }
.wd-lib-body.has-detail { max-width: none; flex-direction: row; align-items: stretch; gap: var(--wd-s-3); margin: 0; padding: var(--wd-s-2) var(--wd-s-4) var(--wd-s-3) var(--wd-s-3); }
.wd-lib-body.has-detail > .wd-left-col { flex: 0 1 400px; min-width: 240px; max-width: 440px; }
.wd-lib-detail { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); background: var(--wd-bg); overflow: hidden; }
.wd-lib-detail-head { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-2) var(--wd-s-4); border-bottom: 1px solid var(--wd-border-soft); min-height: 40px; }
.wd-lib-detail-title { flex: 1; min-width: 0; font-size: var(--wd-fs-ui); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-lib-detail-body { flex: 1; min-height: 0; overflow: auto; padding: var(--wd-s-3) var(--wd-s-4); }
.wd-lib-detail-body.col { display: flex; flex-direction: column; }
.wd-lib-detail-body.wd-no-scroll { overflow: hidden; }
.wd-lib-detail-body.col .wd-form-row { flex: none; margin-bottom: var(--wd-s-3); }
.wd-lib-detail-body.col .wd-form-row.wd-lib-detail-grow { flex: 1 1 0; min-height: 180px; margin-bottom: var(--wd-s-2); }
.wd-lib-detail-text { flex: 1 1 0; min-height: 180px; width: 100%; resize: none; line-height: 1.75; }
.wd-lib-detail-foot { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border-top: 1px solid var(--wd-border-soft); flex-wrap: wrap; }
.wd-lib-detail-foot .grow { flex: 1; min-width: 8px; }
.wd-lib-detail-foot .wd-form-hint, .wd-lib-detail-foot .wd-err-text { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-lib-detail .wd-btn, .wd-lib-detail .wd-input, .wd-lib-detail .wd-textarea { font-family: inherit; font-size: var(--wd-fs-ui); }
.wd-lib-detail .wd-textarea { padding: var(--wd-s-2) var(--wd-s-2); }
.wd-lib-detail-media { flex: 1 1 auto; }
.wd-lib-detail-media img, .wd-lib-detail-media video { max-height: calc(100vh - 280px); }
.wd-pdfwrap-full { flex: 1 1 0; min-height: 0; height: auto; }
.wd-lib-detail-fixed { flex: none; margin-bottom: var(--wd-s-2); }
.wd-lib-detail-body.col .wd-filepre-full { flex: 1 1 0; min-height: 0; max-height: none; }

/* 笔记阅读视图：渲染后的正文（轻 Markdown / 净化后的 Zotero HTML 共用一套排版） */
.wd-note-meta { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2); margin-bottom: var(--wd-s-3); }
.wd-note-tag { font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-note-time { font-size: var(--wd-fs-pane); color: var(--wd-text3); margin-left: auto; }
.wd-note-empty { color: var(--wd-text3); font-size: var(--wd-fs-ui); }
.wd-note-rich { font-size: var(--wd-fs-ui); line-height: 1.85; color: var(--wd-text); word-break: break-word; }
.wd-note-rich > :first-child { margin-top: 0; }
.wd-note-rich p { margin: 0 0 0.75em; }
.wd-note-rich h1, .wd-note-rich h2, .wd-note-rich h3, .wd-note-rich h4, .wd-note-rich h5, .wd-note-rich h6 { margin: 1.1em 0 0.5em; line-height: 1.45; font-weight: 600; }
.wd-note-rich h1 { font-size: 1.3em; }
.wd-note-rich h2 { font-size: 1.18em; }
.wd-note-rich h3 { font-size: 1.08em; }
.wd-note-rich h4, .wd-note-rich h5, .wd-note-rich h6 { font-size: 1em; }
.wd-note-rich ul, .wd-note-rich ol { margin: 0 0 0.75em; padding-left: 1.5em; }
.wd-note-rich ul { list-style: disc; }
.wd-note-rich ol { list-style: decimal; }
.wd-note-rich li { margin: 0.25em 0; }
.wd-note-rich li > p { margin: 0; }
.wd-note-rich blockquote { margin: 0 0 0.75em; padding: var(--wd-s-1) 0 var(--wd-s-1) var(--wd-s-3); border-left: 3px solid var(--wd-border); color: var(--wd-text2); }
.wd-note-rich code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; background: var(--wd-bg2); border-radius: var(--wd-r-xs); padding: var(--wd-s-1) var(--wd-s-1); }
.wd-note-rich pre { margin: 0 0 0.75em; padding: var(--wd-s-3) var(--wd-s-3); background: var(--wd-bg1); border-radius: var(--wd-r-sm); overflow: auto; }
.wd-note-rich pre code { background: transparent; padding: 0; }
.wd-note-rich a { color: var(--wd-accent); text-decoration: underline; text-underline-offset: 2px; }
.wd-note-rich hr { border: 0; border-top: 1px solid var(--wd-border-soft); margin: 1em 0; }
.wd-note-rich table { border-collapse: collapse; margin: 0 0 0.75em; font-size: 0.95em; }
.wd-note-rich td, .wd-note-rich th { border: 1px solid var(--wd-border); padding: var(--wd-s-1) var(--wd-s-2); vertical-align: top; }
.wd-note-rich th { background: var(--wd-bg1); font-weight: 600; }
.wd-note-rich mark { background: var(--wd-mark-note); color: var(--wd-mark-fg); }

/* history drawer */
.wd-drawer-wrap { position: absolute; inset: 0; z-index: var(--wd-z-panel); display: flex; justify-content: flex-end; background: var(--wd-scrim-drawer); -webkit-app-region: no-drag; }
.wd-drawer { width: 360px; max-width: 86vw; height: 100%; display: flex; flex-direction: column; background: var(--wd-panel); border-left: 1px solid var(--wd-border); box-shadow: var(--wd-shadow-drawer); }
.wd-drawer-head { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-3) var(--wd-s-3) var(--wd-s-3) var(--wd-s-4); border-bottom: 1px solid var(--wd-border-soft); }
.wd-drawer-head .grow { flex: 1; }
.wd-drawer-body { flex: 1; min-height: 0; display: flex; flex-direction: column; }

/* 详情抽屉（「打开详情」的统一落点）：同一个抽屉壳承载 笔记 / 文献 / 批注 / 对话，只用令牌 */
.wd-ddrawer-wrap { position: absolute; inset: 0; z-index: var(--wd-z-panel); display: flex; justify-content: flex-end; background: var(--wd-scrim-drawer); -webkit-app-region: no-drag; }
.wd-ddrawer { width: 420px; max-width: 92vw; }
.wd-ddrawer-kind { flex: none; padding: 0 var(--wd-s-2); height: 20px; display: inline-flex; align-items: center; border-radius: var(--wd-r-sm); background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-micro); font-weight: 600; }
.wd-ddrawer-head { min-width: 0; }
.wd-ddrawer-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-title); font-weight: 600; color: var(--wd-text); }
.wd-ddrawer-body { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--wd-s-3); padding: var(--wd-s-3) var(--wd-s-4) var(--wd-s-4); }
.wd-ddrawer-meta { font-size: var(--wd-fs-pane); line-height: 1.5; color: var(--wd-text3); overflow-wrap: anywhere; }
.wd-ddrawer-sec { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-ddrawer-k { font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .04em; color: var(--wd-text3); }
.wd-ddrawer-text { font-size: var(--wd-fs-ui); line-height: 1.85; color: var(--wd-text); white-space: pre-wrap; overflow-wrap: anywhere; }
.wd-ddrawer-text.is-muted { color: var(--wd-text3); }
.wd-ddrawer-hint { font-size: var(--wd-fs-pane); line-height: 1.5; color: var(--wd-text3); }
.wd-ddrawer-tags { display: flex; flex-wrap: wrap; gap: var(--wd-s-2); }
.wd-ddrawer-tag { padding: 0 var(--wd-s-2); height: 20px; display: inline-flex; align-items: center; border-radius: var(--wd-r-sm); background: var(--wd-bg2); color: var(--wd-text2); font-size: var(--wd-fs-micro); }
.wd-ddrawer-msgs { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-ddrawer-msg { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-ddrawer-msg-role { font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-text3); }
.wd-ddrawer-msg-text { font-size: var(--wd-fs-ui); line-height: 1.7; color: var(--wd-text2); white-space: pre-wrap; overflow-wrap: anywhere; }
.wd-ddrawer-foot { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-4) var(--wd-s-3); border-top: 1px solid var(--wd-border-soft); }
.wd-ddrawer-foot .grow { flex: 1; }

/* editor action row */
.wd-chapter-actions { flex: 1 1 auto; }

/* 版本提交弹窗 */
.wd-commit-summary { border: 1px solid var(--wd-border-soft); background: var(--wd-bg1); border-radius: var(--wd-r-md); padding: var(--wd-s-3) var(--wd-s-3); }
.wd-commit-summary-head { display: flex; align-items: baseline; gap: var(--wd-s-2); margin-bottom: var(--wd-s-2); }
.wd-commit-summary-title { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-commit-summary-meta { margin-left: auto; font-size: var(--wd-fs-pane); color: var(--wd-text3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.wd-commit-lines { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-commit-line { font-size: var(--wd-fs-pane); line-height: 1.55; color: var(--wd-text2); overflow-wrap: anywhere; }
.wd-commit-warn { margin-top: var(--wd-s-2); font-size: var(--wd-fs-pane); line-height: 1.5; color: var(--wd-warn); }
.wd-commit-note { margin-top: var(--wd-s-2); padding-top: var(--wd-s-2); border-top: 1px dashed var(--wd-border-soft); font-size: var(--wd-fs-micro); line-height: 1.5; color: var(--wd-text3); }
.wd-model-select { max-width: 190px; height: 26px; font-size: var(--wd-fs-pane); }

/* ── 快速跳转（⌘K / ⌥⌘K）：轻量命令面板 ── */
.wd-qj { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-qj-input { width: 100%; height: 34px; padding: 0 var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-title); outline: none; transition: var(--wd-t);; }
.wd-qj-input:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 3px var(--wd-accent-soft); }
.wd-qj-list { display: flex; flex-direction: column; gap: var(--wd-s-1); max-height: min(46vh, 380px); overflow-y: auto; margin: 0 calc(-1 * var(--wd-s-1)); padding: 0 var(--wd-s-1); }
.wd-qj-row { display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; min-height: 40px; padding: var(--wd-s-1) var(--wd-s-2); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text); font: inherit; text-align: left; cursor: pointer; transition: var(--wd-t);; }
.wd-qj-row.on { background: var(--wd-accent-soft); }
.wd-qj-ico { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: var(--wd-r-sm); background: var(--wd-bg2); color: var(--wd-text2); }
.wd-qj-row.on .wd-qj-ico { color: var(--wd-accent); background: var(--wd-bg); }
.wd-qj-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-qj-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-ui); font-weight: 500; line-height: 1.4; color: var(--wd-text); }
.wd-qj-sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-pane); line-height: 1.4; color: var(--wd-text3); }
.wd-qj-kind { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-qj-sub-snippet { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; white-space: normal; overflow: hidden; }
.wd-qj-mark { padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: color-mix(in srgb, var(--wd-accent) 20%, transparent); color: var(--wd-text); font-weight: 600; }
.wd-qj-empty { padding: var(--wd-s-5) var(--wd-s-2); text-align: center; font-size: var(--wd-fs-ui); color: var(--wd-text3); }
.wd-qj-hint { display: flex; align-items: center; gap: var(--wd-s-3); padding-top: var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-qj-hint kbd { margin-right: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-xs); background: var(--wd-bg2); font: inherit; font-size: var(--wd-fs-micro); color: var(--wd-text2); }

/* ── P2：本地修订历史 / 加密备份 / 保留策略 / 首页备份健康提醒 ── */
.wd-home-health { display: flex; align-items: center; gap: var(--wd-s-2); margin: calc(-1 * var(--wd-s-2)) 0 var(--wd-s-4); padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-2) var(--wd-s-3); border-radius: var(--wd-r-md); background: var(--wd-warn-soft); border: 1px solid color-mix(in srgb, var(--wd-warn) 26%, transparent); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.5; }
.wd-home-health > .wd-ic { flex: none; color: var(--wd-warn); }
.wd-home-health-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-home-health-t { font-weight: 600; color: var(--wd-text); font-size: var(--wd-fs-pane); }
.wd-home-health-s { color: var(--wd-text2); font-size: var(--wd-fs-pane); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-home-health .wd-btn { flex: none; }
.wd-home-health-x { flex: none; }
.wd-data-retention { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2) var(--wd-s-4); padding: var(--wd-s-2) var(--wd-s-3); margin: 0 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-data-retention .wd-data-sub { flex: 1 1 100%; margin: 0 0 var(--wd-s-1); }
.wd-data-retention label { display: inline-flex; align-items: center; gap: var(--wd-s-1); white-space: nowrap; }
.wd-input-num { width: 58px; text-align: center; padding: 0 var(--wd-s-1); }
.wd-data-exportbar { display: flex; flex-direction: column; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); margin-bottom: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-data-exportbar label { display: flex; align-items: center; gap: var(--wd-s-1); cursor: pointer; }
.wd-data-pwdwrap { display: flex; }
.wd-data-pwd { flex: 1; min-width: 0; height: var(--wd-ctl-h-sm); font-size: var(--wd-fs-pane); }
.wd-data-encbadge { display: inline-block; margin-left: var(--wd-s-2); padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-micro); line-height: 1.6; vertical-align: 1px; }
.wd-data-pkg-pwd { width: 110px; height: 26px; font-size: var(--wd-fs-pane); }
.wd-data-pkg.is-encrypted .n { white-space: normal; overflow-wrap: anywhere; }
.wd-hist-wrap { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-hist-cols { display: flex; gap: var(--wd-s-3); min-height: 300px; max-height: 52vh; }
.wd-hist-list { flex: 0 0 250px; display: flex; flex-direction: column; gap: var(--wd-s-1); overflow-y: auto; padding-right: var(--wd-s-1); border-right: 1px solid var(--wd-border-soft); }
.wd-hist-item { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text); font: inherit; text-align: left; cursor: pointer; }
.wd-hist-item:hover { background: var(--wd-bg2); }
.wd-hist-item.is-active { background: var(--wd-accent-soft); }
.wd-hist-item-t { font-size: var(--wd-fs-ui); font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-hist-item-m { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-hist-item-p { font-size: var(--wd-fs-pane); color: var(--wd-text2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-hist-detail { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-2); overflow-y: auto; }
.wd-hist-detail-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--wd-s-3); }
.wd-hist-detail-title { font-size: var(--wd-fs-title); font-weight: 600; color: var(--wd-text); }
.wd-hist-detail-meta { font-size: var(--wd-fs-pane); color: var(--wd-text3); margin-top: var(--wd-s-1); }
.wd-hist-restore-btn { flex: none; }
.wd-hist-pre { margin: 0; padding: var(--wd-s-3) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); color: var(--wd-text); font-family: inherit; font-size: var(--wd-fs-ui); line-height: 1.65; white-space: pre-wrap; word-break: break-word; }

.wd-ok-text { color: var(--wd-ok); font-size: var(--wd-fs-pane); white-space: pre-wrap; }
.wd-warn-text { color: var(--wd-warn); font-size: var(--wd-fs-pane); white-space: pre-wrap; }
.wd-data-gitbar { display: flex; align-items: center; gap: var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-3); margin-bottom: var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-data-gitbar .v { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.wd-data-gitbar .wd-btn { flex: none; }
.wd-git-statusbar { display: flex; align-items: center; gap: var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-3); margin-bottom: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-git-statusbar.is-ok { border-color: var(--wd-ok); }
.wd-git-statusbar.is-err { border-color: var(--wd-error); background: var(--wd-error-soft); }
.wd-git-statusbar .main { flex: 1; min-width: 0; }
.wd-git-statusbar .t { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); margin-bottom: var(--wd-s-1); overflow-wrap: anywhere; }
.wd-git-statusbar .s { font-size: var(--wd-fs-pane); color: var(--wd-text2); line-height: 1.5; overflow-wrap: anywhere; }
.wd-git-statusbar .acts { flex: none; display: flex; gap: var(--wd-s-2); }
.wd-git-log { display: flex; flex-direction: column; gap: var(--wd-s-1); max-height: 180px; overflow-y: auto; padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-git-logline { display: flex; align-items: flex-start; gap: var(--wd-s-2); font-size: var(--wd-fs-pane); line-height: 1.5; }
.wd-git-logline .t { flex: none; color: var(--wd-text3); white-space: nowrap; }
.wd-git-logline .k { flex: none; padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-bg2); color: var(--wd-text2); font-size: var(--wd-fs-micro); }
.wd-git-logline .k.is-err { background: var(--wd-error-soft); color: var(--wd-error); }
.wd-git-logline .m { flex: 1; min-width: 0; color: var(--wd-text); overflow-wrap: anywhere; }
/* —— A5 笔记详情页脚：1 主 + 1 次 + 外部打开；其余动作收进头部唯一的「更多」菜单 —— */
.wd-note-foot-overflow { display: none; }

/* —— P4 外观设置页（批次 8）：纸色卡片（小纸片预览）+ 明暗模式 —— */
.wd-look-themes { display: grid; grid-template-columns: repeat(auto-fit, minmax(146px, 1fr)); gap: var(--wd-s-2); margin: var(--wd-s-2) 0 var(--wd-s-1); }
.wd-look-theme { display: flex; flex-direction: column; align-items: flex-start; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-3); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); background: var(--wd-bg); color: var(--wd-text); text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-look-theme:hover { border-color: var(--wd-accent); }
.wd-look-theme.is-active { border-color: var(--wd-accent); box-shadow: inset 0 0 0 1px var(--wd-accent), 0 0 0 2px var(--wd-accent-soft); }
.wd-look-paper { display: flex; align-items: center; justify-content: center; width: 100%; height: 46px; margin-bottom: var(--wd-s-1); border-radius: var(--wd-r-sm); border: 1px solid var(--wd-border-soft); }
.wd-look-paper-sheet { display: inline-flex; align-items: center; justify-content: center; width: 78%; height: 30px; border-radius: var(--wd-r-xs); box-shadow: inset 0 0 0 1px rgba(36, 33, 29, .08); font-size: var(--wd-fs-pane); letter-spacing: .4px; }
.wd-look-theme b { font-size: var(--wd-fs-ui); font-weight: 600; }
.wd-look-theme-hint { font-size: var(--wd-fs-caption); color: var(--wd-text3); line-height: 1.4; }
.wd-look-modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: var(--wd-s-2); margin: var(--wd-s-2) 0 var(--wd-s-1); }
.wd-look-mode { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); background: var(--wd-bg); color: var(--wd-text); text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-look-mode:hover { border-color: var(--wd-accent); }
.wd-look-mode.is-active { border-color: var(--wd-accent); background: var(--wd-accent-soft); box-shadow: inset 0 0 0 1px var(--wd-accent); }
.wd-look-swatch { flex: none; width: 30px; height: 30px; border-radius: var(--wd-r-sm); border: 1px solid var(--wd-border-soft); }
.wd-look-mode-t { display: flex; flex-direction: column; gap: var(--wd-s-1); min-width: 0; }
.wd-look-mode-t b { font-size: var(--wd-fs-ui); font-weight: 600; }
.wd-look-mode-t span { font-size: var(--wd-fs-caption); color: var(--wd-text3); line-height: 1.4; }
/* P2：资料页签表格预览（csv / tsv / xlsx） */
.wd-filetable-tabs { flex: none; display: flex; flex-wrap: wrap; gap: var(--wd-s-1); }
.wd-filetable-tab { border: 1px solid var(--wd-border); background: var(--wd-bg1); color: var(--wd-text2); border-radius: var(--wd-r-sm); padding: var(--wd-s-1) var(--wd-s-2); font-size: var(--wd-fs-sm); cursor: pointer; }
.wd-filetable-tab.is-active { border-color: var(--wd-accent); color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-filetable-host { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
.wd-filetable-wrap { flex: 1 1 0; min-height: 0; overflow: auto; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); }
.wd-filetable { border-collapse: collapse; font-size: var(--wd-fs-sm); color: var(--wd-text); }
.wd-filetable th, .wd-filetable td { padding: var(--wd-s-1) var(--wd-s-2); border-right: 1px solid var(--wd-border-soft); border-bottom: 1px solid var(--wd-border-soft); text-align: left; white-space: nowrap; max-width: 22em; overflow: hidden; text-overflow: ellipsis; }
.wd-filetable th { background: var(--wd-bg1); font-weight: 600; position: sticky; top: 0; z-index: 1; }
.wd-filetable tbody tr:hover { background: var(--wd-hover); }

/* ── P0-4 全书搜索与替换 ── */
.wd-bs { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-bs-searchrow { display: flex; align-items: center; gap: var(--wd-s-2); padding: 0 var(--wd-s-2); height: 38px; border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); background: var(--wd-bg); color: var(--wd-text3); }
.wd-bs-searchrow:focus-within { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-bs-input { flex: 1; min-width: 0; height: 32px; border: none; outline: none; background: transparent; color: var(--wd-text); font-size: var(--wd-fs-ui); font-family: inherit; }
.wd-bs-input::placeholder { color: var(--wd-text3); }
.wd-bs-controls { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2); }
.wd-bs-scopes, .wd-bs-opts { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2); }
.wd-bs-opts { flex: 1; justify-content: flex-end; }
.wd-bs-opts-grow { flex: 1; }
.wd-bs-chip { display: inline-flex; align-items: center; height: 26px; padding: 0 var(--wd-s-3); border: 1px solid var(--wd-border); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); font-size: var(--wd-fs-caption); font-family: inherit; cursor: pointer; white-space: nowrap; transition: var(--wd-t); }
.wd-bs-chip:hover { border-color: var(--wd-accent); color: var(--wd-text); }
.wd-bs-chip.is-active { border-color: var(--wd-accent); background: var(--wd-accent-soft); color: var(--wd-accent); font-weight: 600; }
.wd-bs-chip-replace.is-active { background: var(--wd-accent); color: var(--wd-on-accent); }
.wd-bs-replacerow { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); }
.wd-bs-replacerow .wd-bs-input { height: 28px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); }
.wd-bs-replacehint { font-size: var(--wd-fs-caption); color: var(--wd-text3); line-height: 1.5; margin-top: calc(-1 * var(--wd-s-1)); }
.wd-bs-results { min-height: 180px; max-height: min(52vh, 560px); overflow: auto; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); }
.wd-bs-status { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); font-size: var(--wd-fs-caption); color: var(--wd-text2); border-bottom: 1px solid var(--wd-border-soft); position: sticky; top: 0; background: var(--wd-bg1); z-index: 1; }
.wd-bs-pageinfo { color: var(--wd-text3); }
.wd-bs-empty { padding: var(--wd-s-5) var(--wd-s-4); text-align: center; font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.7; }
.wd-bs-error { padding: var(--wd-s-3) var(--wd-s-4); color: var(--wd-error); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-bs-list { display: flex; flex-direction: column; padding: var(--wd-s-2) 0; }
.wd-bs-group { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-1); font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-bs-group-t { display: inline-flex; align-items: center; gap: var(--wd-s-1); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--wd-text2); }
.wd-bs-group-n { flex: none; }
.wd-bs-scope-tag { flex: none; padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-hover); color: var(--wd-text2); font-weight: 400; }
.wd-bs-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-2) var(--wd-s-3); border: 0; background: transparent; color: var(--wd-text); text-align: left; font-family: inherit; font-size: var(--wd-fs-pane); line-height: 1.7; cursor: pointer; }
.wd-bs-row:hover { background: var(--wd-hover); }
.wd-bs-row.on { background: var(--wd-accent-soft); }
.wd-bs-ico { flex: none; margin-top: var(--wd-s-1); color: var(--wd-text3); }
.wd-bs-row.on .wd-bs-ico { color: var(--wd-accent); }
.wd-bs-row-main { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.wd-bs-snip { color: var(--wd-text2); }
.wd-bs-mark { background: color-mix(in srgb, var(--wd-accent) 26%, transparent); color: inherit; border-radius: var(--wd-r-xs); padding: 0; font-weight: 600; }
.wd-bs-pager { display: flex; align-items: center; justify-content: center; gap: var(--wd-s-2); padding: var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); }
.wd-bs-pager-info { font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-bs-foot-hint { font-size: var(--wd-fs-caption); color: var(--wd-text3); gap: var(--wd-s-1); }
.wd-bs-preview { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-bs-pv-summary { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--wd-s-2); font-size: var(--wd-fs-ui); color: var(--wd-text); line-height: 1.6; }
.wd-bs-pv-replace { color: var(--wd-accent); font-weight: 600; }
.wd-bs-pv-note { width: 100%; font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-bs-pv-warn { padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid color-mix(in srgb, var(--wd-warn, var(--wd-accent)) 40%, transparent); border-radius: var(--wd-r-sm); font-size: var(--wd-fs-caption); color: var(--wd-text2); }
.wd-bs-pv-tools { display: flex; align-items: center; justify-content: flex-end; }
.wd-bs-pv-list { min-height: 180px; max-height: min(48vh, 520px); overflow: auto; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); padding-bottom: var(--wd-s-2); }
.wd-bs-pv-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); cursor: pointer; border-top: 1px solid var(--wd-border-soft); }
.wd-bs-pv-row:hover { background: var(--wd-hover); }
.wd-bs-pv-chk { flex: none; padding-top: var(--wd-s-1); }
.wd-bs-pv-diff { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-bs-diff-row { display: flex; align-items: baseline; gap: var(--wd-s-2); font-size: var(--wd-fs-pane); line-height: 1.65; overflow-wrap: anywhere; }
.wd-bs-diff-tag { flex: none; min-width: 3.2em; font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-bs-diff-row.is-new { color: var(--wd-text); }
.wd-bs-diff-row.is-old { color: var(--wd-text2); }
.wd-bs-diff-row.is-new .wd-bs-mark { background: color-mix(in srgb, var(--wd-accent) 32%, transparent); }
.wd-bs-diff-row.is-old .wd-bs-mark { background: var(--wd-hover); text-decoration: line-through; text-decoration-color: var(--wd-text3); }
.wd-bs-pv-bottom { margin-top: calc(-1 * var(--wd-s-1)); }
.wd-bs-pv-footrow { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); }
.wd-bs-pv-count { font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-bs-pv-hint { font-size: var(--wd-fs-caption); color: var(--wd-text3); line-height: 1.5; }


/* Q-20：AI 审读成果卡的「文献池未引用」提示分组 */
.wd-aw-art-uncited { margin: var(--wd-s-2) 0; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-2) var(--wd-s-3); background: var(--wd-bg2); }
.wd-aw-art-uncited > summary { cursor: pointer; font-size: var(--wd-fs-pane); color: var(--wd-text2); line-height: 1.5; }
.wd-aw-art-uncited[open] > summary { margin-bottom: var(--wd-s-2); }

/* ② 大纲右栏「素材」池：类型切换（宽：我的笔记 / 文献批注 / AI 对话；窄：笔记 / 文献 / 对话） */
.wd-board-typeseg { display: flex; margin: 0 var(--wd-s-2) var(--wd-s-2); }
.wd-board-typeseg .wd-seg-btn { flex: 1 1 0; min-width: 0; height: 28px; padding: 0 var(--wd-s-2); font-size: var(--wd-fs-pane); }
.wd-board-typeseg .wd-seg-long, .wd-board-typeseg .wd-seg-short { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-board-typeseg .wd-seg-short { display: none; }
/* ② 我的笔记范围分段常显在工具行（全部 / 未归类 / 本章，带计数）；≤300px 收起，选项回到筛选弹窗 */
.wd-org-pool .wd-board-scope-seg { flex: none; height: var(--wd-ctl-h-sm); padding: 0; gap: 0; border-radius: var(--wd-r-sm); }
.wd-org-pool .wd-board-scope-seg .wd-seg-btn { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-1); gap: var(--wd-s-1); font-size: var(--wd-fs-micro); font-weight: 500; }
.wd-org-pool .wd-board-scope-seg .wd-seg-n { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-org-pool .wd-board-scope-seg .wd-seg-btn.on .wd-seg-n { color: var(--wd-accent); }
@container wd-org-pool (max-width: 300px) {
  .wd-board-typeseg .wd-seg-long { display: none; }
  .wd-board-typeseg .wd-seg-short { display: inline; }
  .wd-board-scope-seg { display: none; }
}
@container wd-org-pool (max-width: 330px) {
  .wd-notes-tools .wd-pane-filterbtn .wd-rp-actbtn-t { display: none; }
}
/* ④ 全稿「引用」页签：需处理警示徽标与分组标题 */
.wd-mat-tab-warn { flex: none; padding: 0 var(--wd-s-2); height: 15px; line-height: 15px; border-radius: 999px; background: var(--wd-warn-soft); color: var(--wd-warn); font-size: var(--wd-fs-micro); font-weight: 600; font-variant-numeric: tabular-nums; }
.wd-cite-group { display: flex; align-items: center; gap: var(--wd-s-2); margin: var(--wd-s-3) 0 var(--wd-s-1); }
.wd-cite-group-t { font-size: var(--wd-fs-caption); font-weight: 600; color: var(--wd-text2); }
.wd-cite-grouplink { font-size: var(--wd-fs-caption); }
/* ③ 文献批注：文献列表 → 文献的批注列表（写作时取用文献与批注） */
.wd-mat-planfind { padding: var(--wd-s-3) var(--wd-s-3) 0; }
.wd-lit-tools { display: flex; align-items: center; gap: var(--wd-s-2); padding: 0 var(--wd-s-2) var(--wd-s-1); }
.wd-lit-tools .wd-input { flex: 1 1 auto; min-width: 0; }
.wd-lit-list { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: 0 var(--wd-s-2); }
.wd-lit-item { position: relative; border-radius: var(--wd-r-sm); }
.wd-lit-row { padding-right: var(--wd-s-8); cursor: grab; }
.wd-lit-row:active { cursor: grabbing; }
.wd-lit-row .s { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-1); }
.wd-lit-sub { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-lit-acts { position: absolute; top: var(--wd-s-u4); right: var(--wd-s-u2); display: flex; opacity: .65; background: var(--wd-bg); border-radius: var(--wd-r-xs); transition: var(--wd-t); }
.wd-lit-item:hover .wd-lit-acts, .wd-lit-item:focus-within .wd-lit-acts { opacity: 1; }
/* 文献批注统一壳（① 素材 / ② 大纲 / ③ 章节）：头部与筛选冻结，只有条目列表滚动 */
.wd-lit-pane { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.wd-lit-pane .wd-input, .wd-lit-pane .wd-btn, .wd-lit-pane .wd-zlink { font-family: inherit; font-size: var(--wd-fs-pane); }
.wd-lit-fixed { flex: none; display: flex; flex-direction: column; min-width: 0; }
.wd-lit-anno-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
.wd-lit-pane .wd-lit-results { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
.wd-lit-anno-head { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-2); margin-bottom: var(--wd-s-2); border-bottom: 1px solid var(--wd-border-soft); }
.wd-lit-back { align-self: flex-start; margin-left: 0; height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-3) 0 var(--wd-s-2); gap: var(--wd-s-1); }
.wd-lit-anno-title { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); line-height: 1.5; }
.wd-lit-anno-meta { font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.45; }
.wd-lit-anno-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); margin-top: var(--wd-s-1); }
.wd-lit-anno-actions .grow { flex: 1 1 auto; }
.wd-lit-anno-count { font-size: var(--wd-fs-pane); white-space: nowrap; }
.wd-lit-anno-btns { display: inline-flex; align-items: center; gap: var(--wd-s-1); flex: none; }
.wd-lit-anno-actions .wd-btn { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); gap: var(--wd-s-1); }
.wd-lit-anno-list { display: flex; flex-direction: column; gap: var(--wd-s-2); padding: 0 var(--wd-s-2) var(--wd-s-3); }
.wd-lit-anno-entry { position: relative; padding: var(--wd-s-2) var(--wd-s-3); border-radius: var(--wd-r-sm); border-left: 2px solid var(--wd-border-soft); background: var(--wd-panel); cursor: grab; transition: var(--wd-t); }
.wd-lit-anno-entry:hover { background: var(--wd-hover); }
.wd-lit-anno-entry.dragging { opacity: .55; }
.wd-lit-anno-quote { font-size: var(--wd-fs-ui); line-height: 1.55; color: var(--wd-text); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.wd-lit-anno-comment { margin-top: var(--wd-s-1); font-size: var(--wd-fs-pane); line-height: 1.55; color: var(--wd-text2); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.wd-lit-anno-foot { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1); margin-top: var(--wd-s-2); }
.wd-lit-anno-badges { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1); min-width: 0; }
.wd-lit-anno-acts { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: var(--wd-s-1); margin-left: auto; }
.wd-lit-anno-acts .wd-btn { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); gap: var(--wd-s-1); font-size: var(--wd-fs-pane); }
.wd-lit-anno-acts .wd-zlink { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border-radius: var(--wd-r-sm); font-size: var(--wd-fs-pane); gap: var(--wd-s-1); }
.wd-lit-anno-clearbtn { margin-left: auto; font-size: var(--wd-fs-micro); }
.wd-lit-anno-clearrow { display: flex; justify-content: center; padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-2); }
.wd-lit-anno-foot .grow { flex: 1 1 auto; }

/* ① 素材「文献批注」：中栏文献列表可选（不拖拽）+ 右栏批注清单（多选 / 定位 / 转为笔记） */
.wd-lit-row.is-static { padding-right: var(--wd-s-2); cursor: pointer; }
.wd-lit-row.is-static:active { cursor: pointer; }
.wd-lit-row.is-static.active { background: var(--wd-sel-bg); box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
.wd-anno-lib-row { cursor: default; }
.wd-anno-lib-row.selected { background: var(--wd-accent-soft); }
.wd-anno-lib-row.is-deleted { opacity: .55; }
.wd-anno-lib-row.is-deleted .wd-lit-anno-quote { text-decoration: line-through; }
.wd-anno-lib-row.is-anchor { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-annolib-tools { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-1); padding: 0 var(--wd-s-2) var(--wd-s-2); }
.wd-annolib-selbar { margin: 0 var(--wd-s-2) var(--wd-s-2); }
.wd-lit-anno-noresult { padding: var(--wd-s-3) var(--wd-s-2); font-size: var(--wd-fs-caption); color: var(--wd-text3); }

/* 数据目录位置门禁：首次引导 / 目录不可用 / 迁移后只读 */
.wd-app-gate { align-items: flex-start; justify-content: center; overflow-y: auto; }
.wd-loc-gate { display: flex; align-items: flex-start; justify-content: center; width: 100%; min-height: 70vh; padding: var(--wd-s-8) var(--wd-s-5); box-sizing: border-box; }
.wd-loc-card { width: 100%; max-width: 620px; display: flex; flex-direction: column; gap: var(--wd-s-3); padding: var(--wd-s-8); border: 1px solid var(--wd-border); border-radius: var(--wd-r-lg); background: var(--wd-bg); box-shadow: var(--wd-shadow-modal); }
.wd-loc-head { display: flex; align-items: flex-start; gap: var(--wd-s-3); }
.wd-loc-badge { flex: none; display: flex; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: var(--wd-r-md); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-loc-title { margin: 0; font-size: var(--wd-fs-title); font-weight: 600; color: var(--wd-text); line-height: 1.4; }
.wd-loc-sub { margin-top: var(--wd-s-1); font-size: var(--wd-fs-ui); color: var(--wd-text2); line-height: 1.65; }
.wd-loc-field { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-loc-field label { font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-loc-input { width: 100%; height: var(--wd-ctl-h); box-sizing: border-box; font-size: var(--wd-fs-ui); }
.wd-loc-path-row { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-loc-path-row .wd-loc-input { flex: 1; min-width: 0; }
.wd-loc-path-row .wd-btn { flex: none; }
.wd-loc-hint { font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.65; }
.wd-loc-error { padding: var(--wd-s-2) var(--wd-s-3); border-radius: var(--wd-r-sm); background: var(--wd-error-soft); color: var(--wd-error); font-size: var(--wd-fs-pane); line-height: 1.6; white-space: pre-line; }
.wd-loc-suggest { align-self: flex-start; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-loc-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2); }
.wd-loc-field-acts { display: flex; flex-wrap: wrap; gap: var(--wd-s-2); }
.wd-loc-foot { padding-top: var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.6; word-break: break-word; }
.wd-loc-info { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-3); border-radius: var(--wd-r-sm); background: var(--wd-bg-soft); }
.wd-loc-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); font-size: var(--wd-fs-pane); line-height: 1.55; }
.wd-loc-row .k { flex: 0 0 110px; color: var(--wd-text2); }
.wd-loc-row .v { flex: 1; min-width: 0; color: var(--wd-text); word-break: break-all; }
.wd-loc-row code { font-size: var(--wd-fs-pane); }
.wd-loc-steps { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-3); border-radius: var(--wd-r-sm); background: var(--wd-bg-soft); font-size: var(--wd-fs-pane); color: var(--wd-text2); line-height: 1.65; }
.wd-loc-modal { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-loc-inline-meta { margin-top: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.55; }
`
