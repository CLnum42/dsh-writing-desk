    /* ───────────────────────── 样式表 · 纸面 / 四段流程 / 大纲重设计 / 主旨简报 / 富文本编辑器 / 学术对象 / 注释 / 查找替换 ───────────────────────── */
    const STYLE_SHEET_PART_4 = `
/* ── 纸面：③ 章节页中间只留正文写作编辑窗口（19q-paper-flow.js） ── */
.wd-paper { flex: 1; min-height: 120px; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; display: flex; flex-direction: column; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); overflow: hidden; background: var(--wd-bg); box-shadow: var(--wd-shadow-paper); transition: border-color .12s ease-out, box-shadow .12s ease-out; }
.wd-paper:focus-within { border-color: var(--wd-accent-ring); box-shadow: var(--wd-shadow-paper), 0 0 0 3px var(--wd-accent-soft); }
.wd-pf-write { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.wd-pf-write .wd-draft-wrap { flex: 1; min-height: 0; max-width: none; margin: 0; border: 0; border-radius: 0; box-shadow: none; }
.wd-pf-write .wd-draft-wrap:focus-within { box-shadow: none; }
/* 回退文本面：标题与正文共用外层滚动区，标题随正文滚走 */
.wd-pf-fallback { overflow-y: auto; gap: 0; }
.wd-pf-fallback > .wd-draft-wrap { flex: none; overflow: visible; }
.wd-pf-fallback .wd-draft { overflow: visible; resize: none; }
.wd-pf-fallback .wd-paper-mirror { overflow: visible; }

/* —— ④ 全文：连续纸面（设计稿 §7） —— */
.wd-body-main { flex: 1; min-height: 0; display: flex; flex-direction: column; }
/* 章节 / 全文共用的编辑器顶行（buildDocTopbar）：历史按钮放左，AI 辅助 + 版本提交放右 */
.wd-doc-toolbar { display: flex; align-items: center; gap: 8px; min-width: 0; }
.wd-doc-toolbar .grow { flex: 1; min-width: 8px; }
.wd-doc-toolbar-left { display: flex; align-items: center; gap: 8px; flex: none; min-width: 0; }
.wd-doc-toolbar .wd-ai-trigger { margin-left: 2px; }
.wd-doc-toolbar .wd-btn { height: 24px; padding: 0 9px; font-size: 11.5px; }
.wd-body-totalbar { flex: none; padding: 8px 22px 0; font-size: 11.5px; color: var(--wd-text3); }
/* 章节 / 全文共用的编辑器底栏（buildEditorFoot）：字数 + 进度 + 引用检查数固定在下方 */
.wd-body-foot { flex: none; padding: 5px 16px 8px; }
/* 顶行文稿级操作：保存（纯图标）/ 撤销键入 / 重做键入；与 AI 辅助、版本提交同一行 */
.wd-history-bar { display: inline-flex; align-items: center; gap: 2px; flex: none; }
.wd-history-btn { width: 24px; height: 24px; color: var(--wd-text2); }
.wd-history-btn[data-rich-action="save"] { color: var(--wd-text); }
.wd-history-btn:hover:not(:disabled) { background: var(--wd-hover); color: var(--wd-text); }
.wd-history-btn:disabled { opacity: .32; cursor: default; }
.wd-history-btn:disabled:hover { background: transparent; color: var(--wd-text3); }
.wd-history-btn.is-saved { color: var(--wd-ok); background: var(--wd-ok-soft); }
.wd-history-btn.is-saved:hover:not(:disabled) { color: var(--wd-ok); background: var(--wd-ok-soft); }
.wd-history-btn:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-history-btn .wd-ic { width: 16px; height: 16px; }
.wd-body-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 18px 0 120px; }
.wd-body-paper { width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; padding: 0 24px; }
.wd-root[data-narrow] .wd-body-paper { padding: 0 18px; }
.wd-body-sec { padding: 4px 0 16px; }
.wd-body-h { display: flex; align-items: baseline; gap: 8px; margin: 20px 0 6px; font-family: var(--wd-font-body); font-weight: 600; color: var(--wd-text); line-height: 1.35; }
.wd-body-sec:first-of-type .wd-body-h { margin-top: 6px; }
h1.wd-body-h { font-size: 1.42em; }
h2.wd-body-h { font-size: 1.2em; }
h3.wd-body-h { font-size: 1.06em; }
.wd-body-num { flex: none; color: var(--wd-text3); font-variant-numeric: tabular-nums; font-weight: 500; }
.wd-body-title { min-width: 0; overflow-wrap: anywhere; }
.wd-body-h .wd-body-title-input { flex: 1; min-width: 0; width: auto; box-sizing: border-box; margin: 0; padding: 1px 4px; border: 1px solid transparent; border-radius: 5px; background: transparent; color: inherit; font: inherit; line-height: inherit; letter-spacing: inherit; outline: none; }
.wd-body-h .wd-body-title-input:hover { background: var(--wd-hover); }
.wd-body-h .wd-body-title-input:focus { border-color: var(--wd-accent); background: var(--wd-bg); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-body-hmeta { flex: none; margin-left: auto; display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 400; color: var(--wd-text3); }
.wd-body-lazy { display: flex; align-items: center; justify-content: center; color: var(--wd-text3); font-size: 12px; border: 1px dashed var(--wd-border-soft); border-radius: 8px; }
.wd-body-write { max-width: none; margin: 0; border: 0; border-radius: 0; box-shadow: none; background: transparent; overflow: visible; min-height: 0; display: block; }
.wd-body-write:focus-within { box-shadow: inset 0 0 0 1px var(--wd-accent-soft); border-radius: 8px; }
.wd-body-write .wd-draft { display: block; overflow: hidden; resize: none; padding: 4px 8px; min-height: 132px; }
.wd-body-write .wd-paper-mirror { padding: 4px 8px; }
.wd-body-nav-body { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 6px 14px; }
.wd-body-nav-row { display: flex; align-items: center; gap: 6px; width: 100%; padding: 5px 8px; border: 0; background: transparent; border-radius: 7px; font: inherit; font-size: 12.5px; color: var(--wd-text2); text-align: left; cursor: pointer; }
.wd-body-nav-row:hover { background: var(--wd-bg3); }
.wd-body-nav-row.active { background: var(--wd-accent-soft); color: var(--wd-text); }
.wd-body-nav-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-body-nav-w { flex: none; font-size: 11px; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-body-checks > .wd-pane-body { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 10px 18px; display: flex; flex-direction: column; gap: 10px; }
.wd-body-card { border: 1px solid var(--wd-border-soft); border-radius: 10px; padding: 9px 10px; background: var(--wd-bg); display: flex; flex-direction: column; gap: 6px; }
.wd-body-card-h { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: var(--wd-text2); }
.wd-body-issues { display: flex; flex-direction: column; gap: 4px; }
.wd-body-issue { font-size: 11.5px; line-height: 1.5; color: var(--wd-text2); overflow-wrap: anywhere; }
.wd-body-stats { display: flex; flex-direction: column; gap: 1px; }
.wd-body-stat-row { display: flex; align-items: center; gap: 6px; width: 100%; padding: 4px 6px; border: 0; background: transparent; border-radius: 6px; font: inherit; font-size: 12px; color: var(--wd-text2); text-align: left; cursor: pointer; }
.wd-body-stat-row:hover { background: var(--wd-bg3); }
.wd-body-stat-w { flex: none; font-size: 11px; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-body-stat-s { flex: none; min-width: 3.4em; text-align: right; font-size: 11px; }

/* —— 四段流程导航 + inbox 三态（设计稿 §3 / §4） —— */
.wd-flowseg { gap: 1px; padding: 2px 3px; }
.wd-flowseg-btn { gap: 4px; padding: 0 9px; }
.wd-flowseg-no { flex: none; color: var(--wd-text3); font-size: 11.5px; line-height: 1; }
.wd-flowseg-btn:hover .wd-flowseg-no { color: var(--wd-text2); }
.wd-flowseg-btn.on .wd-flowseg-no { color: var(--wd-accent); }
.wd-flowseg-label { flex: none; line-height: 1; }
.wd-flowseg-arrow { flex: none; display: inline-flex; align-items: center; color: var(--wd-text3); opacity: .55; padding: 0; user-select: none; }
.wd-flowseg-arrow svg { width: 10px; height: 10px; display: block; }
.wd-flowseg-badge { flex: none; color: var(--wd-text3); font-size: 10.5px; font-weight: 500; line-height: 1; font-variant-numeric: tabular-nums; margin-left: 1px; }
.wd-flowseg-btn.on .wd-flowseg-badge { color: var(--wd-accent); font-weight: 600; }
.wd-triad-host { flex: none; padding: 8px 12px 0; }
.wd-triad { width: auto; max-width: 560px; }
.wd-triad-btn { flex: 0 1 auto; min-width: 104px; justify-content: center; gap: 6px; padding: 0 14px; }

/* ═══ 章节大纲重设计（整理页 / 写作页共用同一套视觉与操作） ═══
   层次：① 标题与计数收在一行，次要操作居中；② 行内按「层级箭头 → 编号 → 标题 → 状态点 / 字数 / ⋯」排布，
   状态点移到右侧避免像单选按钮；③ 选中用左侧 3px 圆角色条 + 淡底色；④ 底部操作分组：新建类按钮两枚并排、
   「＋ 新建章节」为主按钮、图例单行截断（完整说明在 tooltip）。 */
.wd-outline .wd-pane-head, .wd-org-head { padding: 10px 10px 8px; gap: 6px; }
.wd-outline .wd-pane-title, .wd-org-head .wd-pane-title { font-size: 12px; font-weight: 600; color: var(--wd-text); letter-spacing: .2px; }
.wd-outline-total { font-size: 11px; color: var(--wd-text3); }
.wd-outline .wd-pane-head .wd-btn, .wd-org-head .wd-btn {
  height: var(--wd-ctl-h-sm); padding: 0 6px 0 7px; gap: 2px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm);
  background: var(--wd-bg); color: var(--wd-text2); font-size: 11.5px; font-weight: 500; box-shadow: 0 1px 1px rgba(15, 23, 42, .03);
}
.wd-outline .wd-pane-head .wd-btn:hover, .wd-org-head .wd-btn:hover { color: var(--wd-accent); border-color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-outline .wd-pane-head .wd-iconbtn:hover, .wd-org-head .wd-iconbtn:hover { background: var(--wd-hover); }

.wd-tree { padding: 2px 7px 12px; }
.wd-tree .wd-node-row { gap: 0 3px; min-height: 34px; padding: 5px 3px 5px 0; border-radius: 8px; flex-wrap: wrap; }
.wd-tree .wd-node-row::before {
  content: ''; position: absolute; left: 0; top: 7px; bottom: 7px; width: 2px; border-radius: 2px;
  background: var(--wd-accent); opacity: 0; pointer-events: none; transition: opacity .12s ease-out;
}
.wd-tree .wd-node-row.active { background: color-mix(in srgb, var(--wd-accent) 8%, var(--wd-bg)); box-shadow: none; }
.wd-tree .wd-node-row.active::before { opacity: 1; }
.wd-tree .wd-node-row.active:hover { background: color-mix(in srgb, var(--wd-accent) 10%, var(--wd-bg)); }
.wd-tree .wd-node-row:hover:not(.active) { background: var(--wd-hover); }
.wd-tree .wd-node-grip { width: 9px; margin-left: -1px; }
.wd-tree .wd-node-caret { width: 18px; height: 18px; border-radius: 5px; }
.wd-tree .wd-node-caret:hover { background: rgba(15, 23, 42, .07); color: var(--wd-text); }
.wd-tree .wd-node-num { min-width: 12px; margin: 0 3px 0 0; font-size: 10.5px; font-weight: 400; color: var(--wd-text3); opacity: .55; letter-spacing: .1px; }
.wd-tree .wd-node-row.active .wd-node-num { color: var(--wd-text3); opacity: .7; }
.wd-tree .wd-node-title { display: block; line-height: 1.45; font-size: 12.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; -webkit-line-clamp: unset; user-select: none; -webkit-user-select: none; }
.wd-tree .wd-node-num { user-select: none; -webkit-user-select: none; }
.wd-tree .wd-node-row.active .wd-node-title { color: var(--wd-text); font-weight: 600; }
.wd-tree .wd-node-row .wd-node-dot { flex: none; width: 6px; height: 6px; margin: 0 2px 0 1px; }
.wd-tree .wd-node-row .wd-dot-empty { box-shadow: inset 0 0 0 1px var(--wd-state-empty); }
.wd-tree .wd-node-words { flex: none; margin: 0; font-size: 10.5px; color: var(--wd-text3); white-space: nowrap; }
.wd-tree .wd-node-more { width: 20px; height: 20px; border-radius: 5px; }
.wd-tree .wd-node-more:hover { background: rgba(15, 23, 42, .08); }
.wd-tree .wd-node-meta { width: calc(100% - 52px); margin: -2px 0 1px 49px; font-size: 10.5px; color: var(--wd-text3); }
.wd-tree .wd-node-row.active .wd-node-meta { color: var(--wd-text2); }
.wd-node-edit {
  flex: 1; min-width: 0; height: 22px; padding: 0 5px; margin: -1px 0; border: 1px solid var(--wd-accent); border-radius: 5px;
  background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: 12.5px; font-weight: 500; line-height: 1.45;
  outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring);
}
.wd-tree .wd-node-row[data-editing="1"] { background: var(--wd-bg); cursor: default; }
.wd-tree .wd-node-row[data-editing="1"] .wd-node-grip { opacity: 0; }
.wd-tree .wd-node-children { margin-left: 11px; padding-left: 6px; border-left: 1px solid var(--wd-border); }

/* 整理页「未归类」：轻量投放行，不再用一整块大虚线框抢视线 */
.wd-tree .wd-org-none {
  appearance: none; -webkit-appearance: none; width: 100%; margin: 10px 0 2px; padding: 0 7px 0 10px; height: 32px; min-height: 32px;
  flex-wrap: nowrap; border: 1px dashed var(--wd-border); border-radius: 8px; background: transparent; color: var(--wd-text2);
  font: inherit; text-align: left; cursor: pointer;
}
.wd-tree .wd-org-none::before { display: none; }
.wd-tree .wd-org-none:hover { background: var(--wd-hover); border-color: var(--wd-border); }
.wd-tree .wd-org-none .wd-node-title { flex: 1; display: block; font-size: 12px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: inherit; }
.wd-tree .wd-org-none .wd-mat-count { flex: none; margin-left: 0; height: 18px; line-height: 18px; background: var(--wd-bg2); color: var(--wd-text2); }
.wd-tree .wd-org-none.active { background: color-mix(in srgb, var(--wd-accent) 6%, var(--wd-bg)); border-color: var(--wd-accent); }

/* 大纲底部：两枚轻量新建按钮并排 + 主按钮「＋ 新建章节」+ 单行快捷键提示 */
.wd-outline-foot.wd-org-foot { gap: 7px; padding: 9px 10px 10px; }
.wd-outline-newrow.wd-org-newrow { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 0; }
.wd-outline-newrow .wd-linkbtn {
  display: inline-flex; align-items: center; justify-content: center; height: 26px; padding: 0 6px;
  border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg);
  color: var(--wd-text2); font-size: 11.5px; font-weight: 500; white-space: nowrap; text-decoration: none;
  transition: color .12s ease-out, border-color .12s ease-out, background-color .12s ease-out;
}
.wd-outline-newrow .wd-linkbtn:hover:not(:disabled) { color: var(--wd-accent); border-color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-outline-newrow .wd-linkbtn:disabled { background: transparent; border-color: var(--wd-border-soft); color: var(--wd-text3); opacity: .55; cursor: not-allowed; }
.wd-outline-foot .wd-board-addcol {
  height: 30px; border: 1px solid var(--wd-border-soft); border-style: solid; border-radius: 8px; background: var(--wd-bg);
  color: var(--wd-text); font-size: 12px; font-weight: 500; box-shadow: 0 1px 2px rgba(15, 23, 42, .05);
  transition: color .12s ease-out, border-color .12s ease-out, background-color .12s ease-out, box-shadow .12s ease-out;
}
.wd-outline-foot .wd-board-addcol > svg { color: var(--wd-accent); }
.wd-outline-foot .wd-board-addcol:hover { color: var(--wd-accent); border-color: var(--wd-accent); background: var(--wd-accent-soft); box-shadow: none; }
.wd-outline-foot .wd-board-addcol.editing { height: auto; padding: 4px; background: var(--wd-bg); border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-outline-foot .wd-outline-foot-row .wd-btn { height: 26px; font-size: 11.5px; }
.wd-outline-legend { font-size: 10.5px; line-height: 1.4; color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 1px 2px 0; }
.wd-root[data-narrow="2"] .wd-tree { padding-left: 4px; padding-right: 4px; }
.wd-root[data-narrow="2"] .wd-tree .wd-node-words { display: none; }

.wd-root[data-narrow="1"] .wd-org-outline { flex-basis: 216px; }
.wd-root[data-narrow="2"] .wd-org-outline { flex-basis: 184px; }

/* ═══ 主旨（gist）+ 本节简报：大纲到草稿之间的规划过渡层（不进入正文 / 不计字数 / 不进导出） ═══ */
.wd-tree .wd-node-gist-btn { width: 20px; height: 20px; border-radius: 5px; opacity: 0; flex: none; transition: opacity .12s ease-out; }
.wd-tree .wd-node-row:hover .wd-node-gist-btn,
.wd-tree .wd-node-row.active .wd-node-gist-btn,
.wd-tree .wd-node-row:focus-within .wd-node-gist-btn { opacity: 1; }
.wd-tree .wd-node-gist-btn:hover { background: rgba(15, 23, 42, .08); }
.wd-tree .wd-node-gist-line { display: none; align-items: center; gap: 4px; width: calc(100% - 52px); margin: -2px 0 1px 49px; min-width: 0; font-size: 10.5px; line-height: 1.45; }
.wd-tree .wd-node-row.has-gist .wd-node-gist-line { display: flex; }
.wd-tree .wd-node-row.has-gist .wd-node-meta { display: none; }
.wd-tree .wd-node-gist { flex: 1; min-width: 0; color: var(--wd-text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: text; }
.wd-tree .wd-node-gist:hover { color: var(--wd-accent); }
.wd-tree .wd-node-gist-line .wd-node-gist-edit { width: 100%; flex: 1; }

/* ② 大纲页中栏：本节简报（主旨 + 核心观点） */
.wd-org-brief { flex: none; margin: 0 8px 8px; padding: 9px 10px 10px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); display: flex; flex-direction: column; gap: 8px; }

/* ② 大纲页中栏：一张连续的大纲规划稿（大纲框架 + 可编辑正文 + 笔记链接） */
.wd-plan-sub { flex: none; padding: 0 12px 7px; font-size: 11px; line-height: 1.55; color: var(--wd-text3); }
.wd-plan-paper { flex: 1 1 0; min-height: 0; overflow-y: auto; padding: 4px 24px 36px; background: var(--wd-bg); }
.wd-plan-meta { margin: 3px 0 2px; padding: 0; font-size: 11.5px; color: var(--wd-text3); }
.wd-plan-sec > .wd-plan-meta:first-child { margin-top: 0; }
.wd-plan-meta-sum { display: flex; align-items: center; gap: 5px; padding: 3px 0; color: var(--wd-text3); cursor: pointer; list-style: none; user-select: none; -webkit-user-select: none; }
.wd-plan-meta-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-plan-meta-sum::-webkit-details-marker { display: none; }
.wd-plan-meta-sum::before { content: '▸'; flex: none; font-size: 10px; }
.wd-plan-meta[open] .wd-plan-meta-sum::before { content: '▾'; }
.wd-plan-meta-sum:hover { color: var(--wd-text2); }
.wd-plan-meta-grid { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 8px 10px; margin-top: 4px; padding: 6px 0 2px; border-top: 1px dashed var(--wd-border-soft); }
.wd-plan-meta-hint { flex: 1 1 100%; font-size: 10.5px; line-height: 1.5; color: var(--wd-text3); }
.wd-plan-field { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.wd-plan-field.wide { flex: 1 1 100%; }
.wd-plan-field.narrow { flex: 0 0 128px; }
.wd-plan-field.grow { flex: 1 1 220px; }
.wd-plan-field > span { font-size: 11px; font-weight: 600; color: var(--wd-text2); }
.wd-plan-field .wd-textarea, .wd-plan-field .wd-input { font-size: 12px; }
.wd-plan-req { min-height: 56px; resize: vertical; line-height: 1.55; }
.wd-plan-sec { position: relative; max-width: 760px; margin: 0 auto; padding: 10px 0 12px; border-bottom: 1px solid var(--wd-border-soft); transition: background-color .12s ease-out; }
.wd-plan-sec:last-child { border-bottom: 0; }
.wd-plan-sec.depth-1 { padding-left: 16px; }
.wd-plan-sec.depth-2 { padding-left: 32px; }
.wd-plan-sec.depth-3 { padding-left: 42px; }
.wd-plan-sec.drop-into { border-radius: 8px; background: var(--wd-accent-soft); box-shadow: inset 0 0 0 1px var(--wd-accent-ring); }
.wd-plan-sec-head { display: flex; align-items: baseline; gap: 7px; min-width: 0; }
.wd-plan-sec-no { flex: none; font-size: 10.5px; font-weight: 400; color: var(--wd-text3); opacity: .6; font-variant-numeric: tabular-nums; }
.wd-plan-sec-title { flex: 1; min-width: 0; margin: 0; font-size: 14px; font-weight: 600; line-height: 1.45; color: var(--wd-text); word-break: break-word; }
.wd-plan-sec:not(.is-root) .wd-plan-sec-title { font-size: 13px; }
.wd-plan-sec-note-n { flex: none; font-size: 10.5px; color: var(--wd-text3); white-space: nowrap; }
.wd-plan-body { display: block; width: 100%; min-height: 30px; margin-top: 5px; padding: 0; border: 0; outline: none; resize: none; overflow: hidden; background: transparent; box-shadow: none; color: var(--wd-text); font: inherit; font-size: 13px; line-height: 1.85; }
.wd-plan-body::placeholder { color: var(--wd-text3); }
/* 一节的笔记：按 node.noteGaps 分成若干组；组内相邻笔记共用一条批注区，组与组之间留空。 */
.wd-plan-notes { display: flex; flex-direction: column; margin-top: 8px; }
.wd-plan-notes.is-empty { margin-top: 2px; }
.wd-plan-note-block { position: relative; display: flex; flex-direction: column; min-width: 0; }
.wd-plan-note-block + .wd-plan-note-block { margin-top: 10px; }
.wd-plan-note-block-notes { position: relative; display: flex; flex-direction: column; padding: 3px 0 3px 9px; border-left: 2px solid rgba(59, 108, 245, .42); border-radius: 0 6px 6px 0; background: linear-gradient(90deg, rgba(59, 108, 245, .055) 0%, rgba(59, 108, 245, .028) 68%, rgba(59, 108, 245, 0) 100%); }
/* 分组标题 / 说明：用户自己写的文字，正文色 + 稍重字重，与笔记链接和规划正文都不同 */
.wd-plan-note-text { display: block; width: 100%; box-sizing: border-box; margin: 0 0 4px; padding: 3px 8px 4px 9px; border: 1px solid transparent; border-radius: 5px; background: transparent; color: var(--wd-text); font: inherit; font-size: 13px; font-weight: 500; line-height: 1.7; resize: none; overflow: hidden; outline: none; transition: background-color .12s ease-out, border-color .12s ease-out; }
.wd-plan-note-text::placeholder { color: var(--wd-text3); font-weight: 400; }
.wd-plan-note-text:hover { background: rgba(15, 23, 42, .035); }
.wd-plan-note-text:focus { background: #fff; border-color: rgba(59, 108, 245, .32); box-shadow: 0 0 0 2px rgba(59, 108, 245, .09); }
.wd-plan-note-block.is-text-only .wd-plan-note-text { margin-bottom: 0; padding-left: 11px; }
.wd-plan-note { position: relative; display: flex; align-items: flex-start; gap: 6px; margin: 0 0 2px; padding: 5px 30px 5px 8px; border: 0; border-radius: 4px; background: transparent; color: #22345c; cursor: pointer; transition: background-color .12s ease-out, color .12s ease-out; }
.wd-plan-note:last-child { margin-bottom: 0; }
.wd-plan-note:hover, .wd-plan-note.active { background: rgba(59, 108, 245, .085); color: #14284f; }
.wd-plan-note.active { background: rgba(59, 108, 245, .105); }
.wd-plan-note.active::before { content: ''; position: absolute; left: -11px; top: 0; bottom: 0; width: 3px; border-radius: 2px; background: var(--wd-accent); pointer-events: none; }
.wd-plan-note:focus-visible { outline: 2px solid var(--wd-accent-ring); outline-offset: 1px; }
.wd-plan-note.dragging { opacity: .45; cursor: grabbing; }
.wd-plan-note.drop-before { box-shadow: inset 0 2px 0 var(--wd-accent); }
.wd-plan-note.drop-after { box-shadow: inset 0 -2px 0 var(--wd-accent); }
.wd-plan-note-ic { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; margin-top: 3px; color: var(--wd-accent); }
.wd-plan-note-t { flex: 1; min-width: 0; font-size: 13px; font-weight: 400; line-height: 1.7; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; text-decoration-line: underline; text-decoration-style: solid; text-decoration-color: rgba(59, 108, 245, .32); text-decoration-thickness: 1px; text-underline-offset: 3px; text-decoration-skip-ink: auto; }
.wd-plan-note:hover .wd-plan-note-t, .wd-plan-note.active .wd-plan-note-t { text-decoration-color: var(--wd-accent); }
.wd-plan-note-x { position: absolute; top: 50%; right: 3px; transform: translateY(-50%); width: 21px; height: 21px; opacity: 0; pointer-events: none; color: var(--wd-text3); transition: opacity .12s ease-out, background-color .12s ease-out, color .12s ease-out; }
.wd-plan-note:hover .wd-plan-note-x, .wd-plan-note:focus-within .wd-plan-note-x { opacity: .8; pointer-events: auto; }
.wd-plan-note-x:hover { opacity: 1; background: rgba(15, 23, 42, .07); color: var(--wd-text); }
/* 笔记之间 / 首尾的轻量插入点：不占高度、不打断相邻笔记；悬停或聚焦才出现「＋ 文字 / 分段」 */
.wd-plan-gap-slot { position: relative; height: 0; z-index: 4; }
.wd-plan-gap-slot.is-top, .wd-plan-gap-slot.is-bottom { height: 4px; }
.wd-plan-gap-slot::before { content: ''; position: absolute; left: 0; right: 0; top: -5px; height: 10px; }
.wd-plan-gap-slot.is-top::before { top: -4px; height: 12px; }
.wd-plan-gap-slot.is-bottom::before { top: -4px; height: 12px; }
.wd-plan-gap-btn { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: inline-flex; align-items: center; gap: 3px; height: 18px; padding: 0 8px; border: 1px solid rgba(59, 108, 245, .26); border-radius: 999px; background: #fff; color: var(--wd-accent); font: inherit; font-size: 10.5px; line-height: 1; white-space: nowrap; opacity: 0; pointer-events: none; cursor: pointer; box-shadow: 0 1px 3px rgba(15, 23, 42, .08); transition: opacity .12s ease-out, background-color .12s ease-out, border-color .12s ease-out; }
.wd-plan-gap-slot:hover .wd-plan-gap-btn, .wd-plan-gap-slot:focus-within .wd-plan-gap-btn { opacity: 1; pointer-events: auto; }
.wd-plan-gap-btn:hover { background: var(--wd-accent-soft); border-color: rgba(59, 108, 245, .46); }
.wd-org-board.is-dragging .wd-plan-gap-btn { display: none; }
.wd-plan-empty-note { display: none; align-items: center; gap: 4px; margin-top: 0; padding: 3px 2px; font-size: 11px; color: var(--wd-text3); }
.wd-plan-sec:hover > .wd-plan-notes > .wd-plan-empty-note,
.wd-plan-sec.drop-into > .wd-plan-notes > .wd-plan-empty-note,
.wd-org-board.is-dragging .wd-plan-empty-note { display: flex; }
.wd-org-board.is-dragging .wd-plan-sec { border-radius: 8px; }
.wd-org-board.is-dragging .wd-plan-sec:hover { background: var(--wd-accent-soft); }

/* ③ 章节页：标题下的可折叠「本节简报」条 */
.wd-brief { flex: none; margin: 6px 0 8px; border: 1px solid var(--wd-border-soft); border-radius: 10px; background: var(--wd-bg1); overflow: hidden; }
.wd-brief-bar { display: flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 8px 5px 10px; font-size: 11.5px; color: var(--wd-text2); cursor: pointer; user-select: none; -webkit-user-select: none; }
.wd-brief-bar:hover { background: var(--wd-hover); }
.wd-brief-bar:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: -2px; }
.wd-brief-tag { flex: none; display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 5px; background: var(--wd-bg2); color: var(--wd-text2); font-size: 10.5px; font-weight: 600; letter-spacing: .2px; }
.wd-brief-summary { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wd-text); font-size: 12px; }
.wd-brief-gist-add { flex: none; height: 22px; padding: 0 7px; border: 1px dashed var(--wd-border); border-radius: 6px; background: transparent; color: var(--wd-text2); font: inherit; font-size: 11px; cursor: pointer; }
.wd-brief-gist-add:hover { color: var(--wd-accent); border-color: var(--wd-accent); border-style: solid; background: var(--wd-accent-soft); }
.wd-brief-count { flex: none; font-size: 10.5px; color: var(--wd-text3); white-space: nowrap; }
.wd-brief-count + .wd-brief-count::before { content: '·'; margin-right: 5px; color: var(--wd-text3); opacity: .6; }
.wd-brief-bar .grow { flex: 1 1 auto; min-width: 4px; }
.wd-brief-panel { display: flex; flex-direction: column; gap: 9px; padding: 8px 10px 10px; border-top: 1px dashed var(--wd-border-soft); max-height: 38vh; overflow: auto; }
.wd-brief-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.wd-brief-subhead { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; color: var(--wd-text2); min-width: 0; }
.wd-brief-subhead .wd-faint { font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-brief-subhead .grow { flex: 1; }
.wd-brief-gist { width: 100%; min-height: 36px; max-height: 96px; font-size: 12.5px; line-height: 1.6; padding: 6px 8px; resize: none; }
.wd-brief-claims { display: flex; flex-direction: column; gap: 3px; }
.wd-brief-claim { display: flex; align-items: flex-start; gap: 6px; padding: 4px 6px; border-radius: 6px; background: var(--wd-bg); border: 1px solid var(--wd-border-soft); cursor: pointer; }
.wd-brief-claim:hover { background: var(--wd-hover); }
.wd-brief-claim input { margin: 2px 0 0; flex: none; }
.wd-brief-claim-idx { flex: none; min-width: 14px; font-size: 10.5px; line-height: 18px; text-align: right; color: var(--wd-text3); }
.wd-brief-claim-text { flex: 1; min-width: 0; font-size: 12px; line-height: 18px; color: var(--wd-text); word-break: break-word; }
.wd-brief-claim.done .wd-brief-claim-text { color: var(--wd-text3); text-decoration: line-through; }
.wd-brief-empty { font-size: 11.5px; color: var(--wd-text3); line-height: 1.5; padding: 2px 0; }
.wd-brief-n { flex: none; display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 16px; padding: 0 5px; border-radius: 999px; background: var(--wd-bg2); color: var(--wd-text2); font-size: 10px; font-weight: 500; }
.wd-brief-go { flex: none; font-size: 10.5px; color: var(--wd-text2); }
.wd-brief-go:hover { color: var(--wd-accent); }
.wd-brief .wd-reqrow .wd-req { min-height: 34px; max-height: 100px; font-size: 12.5px; }

/* rich text editor (note view, P1) */
.wd-rich-box { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; gap: 6px; }
.wd-rich-toolbar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 3px; padding: 4px 5px; border: 1px solid var(--wd-border-soft); border-radius: 8px; background: var(--wd-bg1); }
.wd-rich-tool { height: 24px; padding: 0 7px; border: 0; border-radius: 5px; background: transparent; color: var(--wd-text2); font: inherit; font-size: 11.5px; font-weight: 500; line-height: 24px; cursor: pointer; white-space: nowrap; }
.wd-rich-tool:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-rich-tool.on { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-rich-tool:disabled { opacity: .34; cursor: default; }
.wd-rich-tool:disabled:hover { background: transparent; color: var(--wd-text2); }
/* 章节 / 全文统一工具栏：文字格式 ｜ 学术插入（含插入菜单）｜ 编辑工具；保存与撤销重做在顶行；按钮单行不折行 */
.wd-rich-cmd-toolbar { flex-wrap: nowrap; gap: 3px; padding: 2px 4px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
.wd-rich-cmd-toolbar::-webkit-scrollbar { display: none; }
.wd-rich-group { flex: none; display: flex; align-items: center; gap: 0; }
.wd-rich-group-insert { gap: 2px; }
.wd-rich-cmd-toolbar .wd-rich-sep { flex: none; width: 1px; height: 14px; margin: 0; background: var(--wd-border-soft); }
.wd-rich-cmd-toolbar .wd-rich-tool { flex: none; height: 24px; padding: 0 4px; border-radius: 5px; font-size: 10.5px; line-height: 24px; transition: background-color .12s ease-out, color .12s ease-out, box-shadow .12s ease-out; }
.wd-rich-cmd-toolbar .wd-rich-tool:hover:not(:disabled) { background: var(--wd-hover); color: var(--wd-text); }
.wd-rich-cmd-toolbar .wd-rich-tool.on,
.wd-rich-cmd-toolbar .wd-rich-tool[aria-expanded="true"] { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-rich-cmd-toolbar .wd-rich-tool:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-rich-cmd-toolbar .wd-rich-tool:disabled { opacity: .34; cursor: default; }
.wd-rich-cmd-toolbar .wd-rich-icon { width: 22px; padding: 0; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; }
.wd-rich-cmd-toolbar .wd-rich-icon .wd-ic { width: 13px; height: 13px; display: inline-flex; }
.wd-rich-cmd-toolbar .wd-rich-icon .wd-ic svg { width: 100%; height: 100%; display: block; }
.wd-rich-cmd-toolbar .wd-rich-primary { padding: 0 5px; font-weight: 600; color: var(--wd-text); background: var(--wd-panel); box-shadow: inset 0 0 0 1px var(--wd-border-soft); }
.wd-rich-cmd-toolbar .wd-rich-primary:hover:not(:disabled) { color: var(--wd-accent); background: var(--wd-accent-soft); box-shadow: inset 0 0 0 1px var(--wd-accent-soft); }
.wd-rich-editor { flex: 1 1 0; min-height: 0; overflow: auto; border: 1px solid var(--wd-border); border-radius: 8px; background: var(--wd-panel); padding: 12px 14px; cursor: text; }
.wd-rich-editor:focus-within { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-ring, rgba(59, 130, 246, .18)); }
.wd-rich-editor .wd-rich-pm { min-height: 100%; outline: none; font-size: 13.5px; line-height: 1.85; color: var(--wd-text); word-break: break-word; }
.wd-rich-editor .wd-rich-pm > :first-child { margin-top: 0; }
.wd-rich-editor .wd-rich-pm p { margin: 0 0 0.7em; }
.wd-rich-editor .wd-rich-pm h1, .wd-rich-editor .wd-rich-pm h2, .wd-rich-editor .wd-rich-pm h3, .wd-rich-editor .wd-rich-pm h4 { margin: 1em 0 0.45em; line-height: 1.45; font-weight: 600; }
.wd-rich-editor .wd-rich-pm h1 { font-size: 1.35em; }
.wd-rich-editor .wd-rich-pm h2 { font-size: 1.2em; }
.wd-rich-editor .wd-rich-pm h3 { font-size: 1.08em; }
.wd-rich-editor .wd-rich-pm h4 { font-size: 1em; }
.wd-rich-editor .wd-rich-pm ul, .wd-rich-editor .wd-rich-pm ol { margin: 0 0 0.7em; padding-left: 1.55em; }
.wd-rich-editor .wd-rich-pm ul { list-style: disc; }
.wd-rich-editor .wd-rich-pm ol { list-style: decimal; }
.wd-rich-editor .wd-rich-pm li { margin: 0.2em 0; }
.wd-rich-editor .wd-rich-pm li > p { margin: 0; }
.wd-rich-editor .wd-rich-pm blockquote { margin: 0 0 0.7em; padding: 3px 0 3px 12px; border-left: 3px solid var(--wd-border); color: var(--wd-text2); }
.wd-rich-editor .wd-rich-pm code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; background: var(--wd-bg2); border-radius: 4px; padding: 1px 4px; }
.wd-rich-editor .wd-rich-pm pre { margin: 0 0 0.7em; padding: 10px 12px; background: var(--wd-bg1); border-radius: 8px; overflow: auto; }
.wd-rich-editor .wd-rich-pm pre code { background: transparent; padding: 0; }
.wd-rich-editor .wd-rich-pm a { color: var(--wd-accent); text-decoration: underline; text-underline-offset: 2px; }
.wd-rich-editor .wd-rich-pm hr { border: 0; border-top: 1px solid var(--wd-border-soft); margin: 1em 0; }
.wd-rich-editor .wd-rich-pm table { width: 100%; border-collapse: collapse; margin: 0 0 0.7em; font-size: 0.95em; table-layout: auto; }
.wd-rich-editor .wd-rich-pm td, .wd-rich-editor .wd-rich-pm th { border: 1px solid var(--wd-border); padding: 4px 8px; vertical-align: top; min-width: 32px; }
.wd-rich-editor .wd-rich-pm th { background: var(--wd-bg1); font-weight: 600; }
.wd-rich-editor .wd-rich-pm .selectedCell { background: var(--wd-accent-soft); }
.wd-rich-editor .wd-rich-pm ::selection { background: var(--wd-accent-ring, rgba(59, 130, 246, .2)); }
.wd-rich-box.is-empty .wd-rich-editor .wd-rich-pm::before { content: '在这里写笔记…'; color: var(--wd-text3); pointer-events: none; float: left; height: 0; }

/* chapter rich editor (P2) */
.wd-draft-wrap.wd-draft-wrap-rich { border: 0; border-radius: 0; box-shadow: none; background: transparent; overflow: hidden; }
.wd-rich-chapter-host { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; }
.wd-rich-chapter-editor { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; gap: 6px; padding: 0 24px 14px; }
.wd-rich-chapter-bar { flex: none; padding: 3px 4px; border-radius: 8px; background: var(--wd-bg1); }
/* 章节与全文工具条：单行排列，窄宽度时横向滚动，避免按钮折到第二行 */
.wd-rich-chapter-bar.wd-rich-toolbar { flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; gap: 3px; }
.wd-body-editbar .wd-rich-toolbar { flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; gap: 3px; }
.wd-rich-chapter-bar.wd-rich-toolbar::-webkit-scrollbar, .wd-body-editbar .wd-rich-toolbar::-webkit-scrollbar { display: none; }
.wd-rich-chapter-mount { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
/* 章节页选中上级节点：自身 + 所有后代按大纲顺序铺成连续纸面（与全文页同构，作用域限定子树） */
.wd-paper.wd-paper-subtree { min-height: 0; }
.wd-chapter-flow-bar { flex: none; padding: 8px 24px 0; min-width: 0; }
.wd-chapter-flow-bar .wd-rich-toolbar { flex: 1 1 auto; min-width: 0; flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; gap: 3px; padding: 3px 4px; border: 1px solid var(--wd-border-soft); border-radius: 8px; background: var(--wd-bg1); }
.wd-chapter-flow-bar .wd-rich-toolbar::-webkit-scrollbar { display: none; }
.wd-subtree-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 2px 24px 48px; }
.wd-subtree-sec { padding: 4px 0 18px; }
.wd-subtree-sec .wd-body-h { margin: 14px 0 6px; }
.wd-subtree-sec:first-of-type .wd-body-h { margin-top: 4px; }
.wd-root[data-narrow] .wd-chapter-flow-bar, .wd-root[data-narrow] .wd-subtree-scroll { padding-left: 18px; padding-right: 18px; }
.wd-rich-chapter-mount > .wd-rich-chapter-editor { padding: 0; }
/* ③ 章节页：标题与 ProseMirror 正文放进同一个滚动区，标题随正文滚走；工具条留在滚动区上方（编辑框最顶部） */
.wd-rich-chapter-editor:not(.wd-rich-body-editor) .wd-rich-chapter-mount { overflow-y: auto; }
.wd-rich-chapter-editor:not(.wd-rich-body-editor) .wd-rich-chapter-mount .wd-rich-pm { flex: none; min-height: 0; overflow: visible; }
.wd-rich-chapter-mount .wd-rich-pm { flex: 1 1 0; min-height: 0; overflow-y: auto; outline: none; padding: 16px 2px 28px; font-family: var(--wd-font-body); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-rich-chapter-mount .wd-rich-pm > :first-child { margin-top: 0; }
.wd-rich-chapter-mount .wd-rich-pm p { margin: 0 0 0.75em; }
.wd-rich-chapter-mount .wd-rich-pm h1, .wd-rich-chapter-mount .wd-rich-pm h2, .wd-rich-chapter-mount .wd-rich-pm h3, .wd-rich-chapter-mount .wd-rich-pm h4 { margin: 1.1em 0 0.45em; line-height: 1.45; font-weight: 600; }
.wd-rich-chapter-mount .wd-rich-pm h1 { font-size: 1.35em; }
.wd-rich-chapter-mount .wd-rich-pm h2 { font-size: 1.2em; }
.wd-rich-chapter-mount .wd-rich-pm h3 { font-size: 1.08em; }
.wd-rich-chapter-mount .wd-rich-pm h4 { font-size: 1em; }
.wd-rich-chapter-mount .wd-rich-pm ul, .wd-rich-chapter-mount .wd-rich-pm ol { margin: 0 0 0.75em; padding-left: 1.55em; }
.wd-rich-chapter-mount .wd-rich-pm blockquote { margin: 0 0 0.75em; padding: 3px 0 3px 12px; border-left: 3px solid var(--wd-border); color: var(--wd-text2); }
.wd-rich-chapter-mount .wd-rich-pm code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; background: var(--wd-bg2); border-radius: 4px; padding: 1px 4px; }
.wd-rich-chapter-mount .wd-rich-pm pre { margin: 0 0 0.75em; padding: 10px 12px; background: var(--wd-bg1); border-radius: 8px; overflow: auto; }
.wd-rich-chapter-mount .wd-rich-pm pre code { background: transparent; padding: 0; }
.wd-rich-chapter-mount .wd-rich-pm a { color: var(--wd-accent); text-decoration: underline; text-underline-offset: 2px; }
.wd-rich-chapter-mount .wd-rich-pm hr { border: 0; border-top: 1px solid var(--wd-border-soft); margin: 1em 0; }
.wd-rich-chapter-mount .wd-rich-pm table { width: 100%; border-collapse: collapse; margin: 0 0 0.75em; font-size: 0.95em; }
.wd-rich-chapter-mount .wd-rich-pm td, .wd-rich-chapter-mount .wd-rich-pm th { border: 1px solid var(--wd-border); padding: 4px 8px; vertical-align: top; }
.wd-rich-chapter-mount .wd-rich-pm th { background: var(--wd-bg1); font-weight: 600; }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-comment { display: inline; padding: 0 2px; color: var(--wd-accent); font-size: 0.78em; font-weight: 600; line-height: 0; vertical-align: super; cursor: pointer; border-radius: 3px; }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-comment:hover { background: var(--wd-accent-soft); }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-comment.is-located { background: var(--wd-accent); color: var(--wd-on-accent); box-shadow: 0 0 0 3px var(--wd-accent-soft); transition: background .2s, color .2s, box-shadow .2s; }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-cite { display: inline; padding: 1px 5px; margin: 0 1px; border-radius: 4px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: 0.86em; white-space: nowrap; }
.wd-rich-chapter-mount .wd-rich-pm .ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; border-radius: 4px; }
.wd-rich-chapter-mount .wd-rich-pm .is-empty::before, .wd-rich-chapter-mount .wd-rich-pm:empty::before { content: '在这里写这一章的正文…'; color: var(--wd-text3); pointer-events: none; float: left; height: 0; }
.wd-root[data-narrow] .wd-rich-chapter-editor { padding-left: 20px; padding-right: 20px; }
.wd-root[data-narrow="2"] .wd-rich-chapter-editor { padding-left: 16px; padding-right: 16px; }
.wd-rich-cite-pop { position: fixed; z-index: 10086; width: 340px; max-height: 280px; overflow-y: auto; padding: 4px; background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: 10px; box-shadow: 0 10px 30px rgba(0,0,0,.18); }
.wd-rich-cite-head { padding: 5px 8px; font-size: 11px; color: var(--wd-text3); }
.wd-rich-cite-item { display: flex; flex-direction: column; gap: 2px; width: 100%; padding: 6px 8px; border: 0; border-radius: 6px; background: transparent; color: var(--wd-text); text-align: left; font: inherit; cursor: pointer; }
.wd-rich-cite-item:hover { background: var(--wd-hover); }
.wd-rich-cite-item .t { font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-rich-cite-item .s { font-size: 11px; color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* full-text rich editor (P3) */
.wd-body-write-rich { min-height: 0; }
.wd-rich-body-host { display: block; width: 100%; min-height: 132px; }
.wd-rich-body-editor { padding: 0; gap: 2px; }
.wd-rich-body-bar { margin: 2px 0 2px; padding: 2px 3px; border-color: transparent; background: transparent; opacity: .72; }
.wd-rich-body-bar:hover, .wd-rich-body-bar:focus-within { opacity: 1; background: var(--wd-bg1); border-color: var(--wd-border-soft); }
.wd-rich-body-editor .wd-rich-chapter-mount { flex: none; min-height: 0; }
.wd-rich-body-editor .wd-rich-chapter-mount .wd-rich-pm { flex: none; overflow: visible; min-height: 100px; padding: 2px 8px 10px; font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); }
.wd-body-write:focus-within { box-shadow: none; }


/* full-text unified edit bar */
.wd-body-editbar { flex: none; display: flex; flex-wrap: wrap; align-items: center; min-width: 0; max-width: 100%; box-sizing: border-box; overflow: hidden; min-height: 38px; padding: 2px 16px 6px; border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-panel); }
.wd-body-editbar .wd-rich-toolbar { flex: 1 1 100%; min-width: 0; max-width: var(--wd-paper-max); margin: 0 auto; padding: 3px 4px; border: 1px solid var(--wd-border-soft); border-radius: 8px; background: var(--wd-bg1); }
.wd-body-bar-idle { flex: 0 1 auto; margin-left: auto; color: var(--wd-text3); font-size: 11px; padding: 0 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-body-rich-toolbar.is-idle .wd-rich-tool { opacity: .32; pointer-events: none; }
.wd-body-rich-toolbar.is-idle .wd-rich-sep { opacity: .4; }
.wd-body-editbar .wd-rich-tool:disabled { opacity: .34; cursor: default; }
.wd-body-editbar .wd-rich-tool:disabled:hover { background: transparent; color: inherit; }
.wd-rich-body-editor { gap: 0; }
.wd-rich-body-editor .wd-rich-chapter-mount .wd-rich-pm { min-height: 96px; padding-top: 2px; }


/* academic objects: cross references & figures */
.wd-rd-xref { display: inline; padding: 1px 5px; margin: 0 1px; border-radius: 4px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: .9em; white-space: nowrap; border-bottom: 1px dotted var(--wd-accent); }
.wd-rich-pm { counter-reset: wd-fig 0 wd-tbl 0; }
.wd-rd-figure { counter-increment: wd-fig; margin: 12px 0; padding: 16px 14px; border: 1px dashed var(--wd-border); border-radius: 8px; background: var(--wd-bg1); text-align: center; }
.wd-rd-figure figcaption { font-size: 13px; line-height: 1.6; color: var(--wd-text2); cursor: text; }
.wd-rd-figure .wd-fig-num::before { content: "图 " counter(wd-fig); font-weight: 600; color: var(--wd-text); }
.wd-rd-figure.ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-note-richdoc .wd-rd-figure { margin: 10px 0; }


.wd-rich-ref-pop { width: 360px; max-width: calc(100vw - 16px); max-height: min(70vh, 520px); overflow-y: auto; padding: 6px; }
.wd-rich-ref-pop .wd-rich-cite-head { padding: 7px 8px 6px; }
.wd-rich-ref-pop, .wd-comment-cite-pop { display: flex; flex-direction: column; max-height: min(480px, calc(100vh - 16px)); overflow: hidden; width: 360px; }
.wd-rich-cite-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
.wd-rich-cite-search { display: block; width: calc(100% - 16px); margin: 0 8px 6px; height: 28px; padding: 0 8px; border: 1px solid var(--wd-border); border-radius: 6px; background: var(--wd-bg); color: var(--wd-text); font-size: 12px; outline: none; }
.wd-rich-cite-search:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-rich-cite-list { max-height: 210px; overflow-y: auto; padding: 0 2px; }
.wd-rich-cite-item.wd-multi { flex-direction: row; align-items: center; gap: 8px; }
.wd-rich-cite-item.picked { background: var(--wd-accent-soft); }
.wd-rich-cite-check { flex: none; width: 14px; height: 14px; border-radius: 3px; border: 1px solid var(--wd-border); display: inline-flex; align-items: center; justify-content: center; color: var(--wd-on-accent); background: var(--wd-bg); }
.wd-rich-cite-check.on { background: var(--wd-accent); border-color: var(--wd-accent); }
.wd-rich-cite-check .wd-ic svg { width: 100%; height: 100%; }
.wd-rich-cite-txt { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
.wd-rich-cite-txt .t { font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-rich-cite-txt .s { font-size: 11px; color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-rich-cite-morefaint { padding: 4px 8px; font-size: 11px; color: var(--wd-text3); }
.wd-rich-cite-foot { flex: none; display: flex; align-items: center; gap: 8px; padding: 7px 8px; border-top: 1px solid var(--wd-border-soft); background: var(--wd-panel); }
.wd-rich-cite-count { font-size: 11px; color: var(--wd-text3); }
.wd-rich-cite-section { padding: 6px 8px 3px; font-size: 11px; font-weight: 600; letter-spacing: .04em; color: var(--wd-text3); }
.wd-rich-cite-sep { height: 1px; margin: 6px 4px; background: var(--wd-border-soft); }
.wd-rich-cite-empty { padding: 8px 10px; font-size: 12px; color: var(--wd-text3); }
.wd-rich-ref-pop .wd-rd-cite, .wd-rich-ref-pop .wd-rd-xref { cursor: default; }

/* 表格操作菜单 */
.wd-table-menu { position: fixed; z-index: 10086; min-width: 148px; padding: 5px; border: 1px solid var(--wd-border-soft); border-radius: 9px; background: var(--wd-panel); box-shadow: 0 10px 30px rgba(0,0,0,.14); display: flex; flex-direction: column; gap: 1px; }
.wd-table-menu-item { border: 0; background: transparent; text-align: left; padding: 6px 10px; border-radius: 6px; font: inherit; font-size: 12px; color: var(--wd-text); cursor: pointer; white-space: nowrap; }
.wd-table-menu-item:hover { background: var(--wd-hover); }
.wd-table-menu-item.is-danger { color: var(--wd-danger, #c94a4a); }
.wd-table-menu-sep { height: 1px; margin: 4px 4px; background: var(--wd-border-soft); }
.wd-rich-tool-menu { position: fixed; z-index: 10086; min-width: 188px; max-width: 260px; padding: 5px; border: 1px solid var(--wd-border-soft); border-radius: 10px; background: var(--wd-panel); box-shadow: 0 10px 30px rgba(0,0,0,.16); display: flex; flex-direction: column; gap: 1px; }
.wd-rich-tool-menu-heading { padding: 5px 9px 3px; font-size: 10.5px; color: var(--wd-text3); }
.wd-rich-tool-menu-item { display: flex; flex-direction: column; gap: 1px; width: 100%; border: 0; background: transparent; text-align: left; padding: 6px 9px; border-radius: 6px; font: inherit; font-size: 12px; color: var(--wd-text); cursor: pointer; white-space: nowrap; }
.wd-rich-tool-menu-item:hover, .wd-rich-tool-menu-item:focus-visible { background: var(--wd-hover); outline: none; }
.wd-rich-tool-menu-label { font-size: 12px; line-height: 1.35; }
.wd-rich-tool-menu-desc { font-size: 10.5px; line-height: 1.35; color: var(--wd-text3); white-space: normal; }
.wd-rich-tool-menu-item.is-danger { color: var(--wd-danger, #c94a4a); }
.wd-rich-tool-menu-item.is-danger .wd-rich-tool-menu-desc { color: inherit; opacity: .8; }
.wd-rich-tool-menu-sep { height: 1px; margin: 4px 4px; background: var(--wd-border-soft); }

/* 写作右栏：统一的信息层级（稳定头部 / 分段页签 / 轻量分区，不再堆大卡片） */
.wd-side-head { padding: 11px 12px 8px; gap: 8px; }
.wd-side-head .wd-mat-title, .wd-side-head .wd-pane-title { font-size: 13px; font-weight: 650; color: var(--wd-text); letter-spacing: .1px; }
.wd-scope-chip { flex: none; display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: 10.5px; font-weight: 600; letter-spacing: .2px; white-space: nowrap; }
.wd-side-context { min-width: 0; padding-left: 8px; border-left: 1px solid var(--wd-border-soft); font-size: 11.5px; font-weight: 400; color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-materials .wd-mat-tabs { margin: 0 10px 8px; height: 30px; padding: 2px; gap: 2px; }
.wd-materials .wd-mat-tab { height: 26px; font-size: 12px; gap: 4px; }
.wd-materials .wd-mat-tab.on { background: var(--wd-panel); box-shadow: 0 1px 2px rgba(15, 23, 42, .08), 0 0 0 1px var(--wd-border-soft); }
.wd-materials .wd-mat-tab-n { background: transparent; color: var(--wd-text3); }
.wd-materials .wd-mat-tab-n.is-warn { background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-materials .wd-mat-tab.on .wd-mat-tab-n { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-materials .wd-mat-tab.on .wd-mat-tab-n.is-warn { background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-mat-head .wd-mat-action, .wd-linkbtn.wd-mat-action { flex: none; font-size: 11.5px; color: var(--wd-accent); }
.wd-mat-searchrow { padding: 0 10px 10px; }
.wd-mat-search { height: 30px; background: var(--wd-panel); }
.wd-mat-body { padding: 4px 10px 16px; }
.wd-comments-empty { margin: 6px 0; padding: 13px 12px; border: 1px solid var(--wd-border-soft); border-radius: 10px; background: var(--wd-panel); }
.wd-comments-empty-t { margin-bottom: 3px; font-size: 12.5px; font-weight: 600; color: var(--wd-text); }
.wd-comments-empty-d { font-size: 11.5px; line-height: 1.6; color: var(--wd-text3); }
.wd-comments-empty-act { margin-top: 10px; }
.wd-comments-actionrow { padding: 1px 2px 8px; }
.wd-comments-actionrow .grow { flex: 1; }
.wd-side-actionrow { display: flex; align-items: center; gap: 6px; padding: 0 1px 2px; }
.wd-side-actionmeta { font-size: 11.5px; color: var(--wd-text3); }
.wd-body-checks > .wd-pane-body.wd-side-body { padding: 3px 12px 18px; gap: 14px; }
.wd-side-summary { display: flex; flex-direction: column; gap: 6px; padding-top: 1px; }
.wd-side-summary-top { display: flex; align-items: baseline; gap: 8px; }
.wd-side-stat { font-size: 12px; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-side-stat b { font-size: 17px; font-weight: 650; color: var(--wd-text); }
.wd-side-stat-muted { font-size: 11.5px; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-side-progress { height: 4px; margin: 0; }
.wd-side-section { display: flex; flex-direction: column; gap: 5px; }
.wd-side-section-h { display: flex; align-items: center; gap: 5px; min-height: 20px; font-size: 11px; font-weight: 600; letter-spacing: .03em; color: var(--wd-text3); }
.wd-side-section-h.is-warn { color: var(--wd-warn); }
.wd-side-count { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 5px; border-radius: 999px; background: var(--wd-warn-soft); font-size: 10px; font-variant-numeric: tabular-nums; }
.wd-side-hint { font-size: 10.5px; font-weight: 400; color: var(--wd-text3); opacity: .75; }
.wd-side-issues-list { display: flex; flex-direction: column; padding-left: 8px; border-left: 2px solid var(--wd-warn-soft); }
.wd-side-issue { padding: 2px 0; font-size: 11.5px; line-height: 1.55; color: var(--wd-text2); overflow-wrap: anywhere; }
.wd-side-ok { display: flex; align-items: center; gap: 6px; padding: 2px 1px; font-size: 11.5px; line-height: 1.5; color: var(--wd-text3); }
.wd-side-ok svg { color: var(--wd-ok); opacity: .85; }
.wd-side-list { display: flex; flex-direction: column; gap: 1px; }
.wd-side-list .wd-body-stat-row { padding: 5px 7px; gap: 5px; border-radius: 7px; color: var(--wd-text2); }
.wd-side-list .wd-body-stat-row .wd-body-nav-t { flex: 1 1 auto; color: var(--wd-text); font-weight: 500; }
.wd-side-list .wd-body-stat-row > .grow { display: none; }
.wd-side-list .wd-body-stat-row.on { background: var(--wd-accent-soft); }
.wd-side-list .wd-body-stat-row.on .wd-body-nav-t { font-weight: 600; }
.wd-side-list .wd-body-stat-row .wd-body-stat-w { flex: none; min-width: 4.2em; text-align: right; font-size: 10.5px; color: var(--wd-text3); }
.wd-side-list .wd-body-stat-row .wd-body-stat-s { min-width: 2.6em; font-size: 10.5px; color: var(--wd-text3); }
.wd-side-list .wd-body-stat-row .wd-node-num { margin-right: 0; font-size: 10.5px; }

/* 学术公式与图片图题 */
.wd-rd-math { display: inline; padding: 0 1px; border-radius: 3px; }
.wd-rd-math .katex { font-size: 1.04em; }
.wd-rd-mathblock { margin: 12px 0; padding: 10px 8px; text-align: center; overflow-x: auto; border-radius: 6px; background: color-mix(in srgb, var(--wd-bg1) 72%, transparent); }
.wd-rd-mathblock .katex-display { margin: 0; }
.wd-rd-tablecap { counter-increment: wd-tbl; margin: 14px 0 6px; text-align: center; font-size: 13px; line-height: 1.6; font-weight: 600; color: var(--wd-text); cursor: text; }
.wd-rd-tablecap .wd-tbl-num::before { content: "表 " counter(wd-tbl); }
.wd-rd-tablecap.ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 2px; border-radius: 4px; }
/* 题注占位与可编辑提示 */
.wd-caption-text, .wd-caption-ph { cursor: text; }
.wd-caption-ph { color: var(--wd-text3); font-weight: 400; }
.wd-caption-text:hover, .wd-caption-ph:hover { text-decoration: underline dotted var(--wd-border); text-underline-offset: 3px; }
.wd-caption-host-editing { visibility: hidden !important; }
.wd-caption-editor { position: fixed; z-index: 10082; box-sizing: border-box; margin: 0; padding: 0 2px; text-align: center; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; outline: none; font-size: 13px; line-height: 1.6; color: var(--wd-text2); background: var(--wd-bg); box-shadow: 0 1px 0 var(--wd-accent), 0 0 0 2px var(--wd-accent-soft); border-radius: 3px; }
.wd-caption-editor.is-table { color: var(--wd-text); font-weight: 600; }
.wd-caption-editor.is-figure { color: var(--wd-text2); font-weight: 400; }
.wd-caption-edit-prefix { font-weight: 600; color: var(--wd-text); white-space: pre; }
.wd-caption-edit-text { outline: none; white-space: pre-wrap; caret-color: var(--wd-accent); }
.wd-caption-edit-text.is-empty::before { content: attr(data-placeholder); color: var(--wd-text3); font-weight: 400; pointer-events: none; }
.wd-rd-figure-img { display: block; max-width: 100%; max-height: 520px; margin: 0 auto 10px; border-radius: 6px; object-fit: contain; background: var(--wd-bg2); }
.wd-rd-figure-img.is-loading { display: block; width: 100%; height: 96px; visibility: hidden; }
.wd-rd-figure-img.is-missing { display: inline-block; min-width: 120px; min-height: 36px; padding: 8px 12px; color: var(--wd-text3); font-size: 12px; background: var(--wd-bg2); }
.wd-rd-figure[data-missing-image] figcaption::after { content: "（原图缺失）"; color: var(--wd-text3); }

/* 注释卡片（正文处弹出，替代右栏激活） */
.wd-comment-pop { position: fixed; z-index: 10085; display: flex; flex-direction: column; gap: 6px; width: 360px; max-width: calc(100vw - 20px); max-height: min(480px, calc(100vh - 20px)); overflow: hidden; padding: 10px; background: var(--wd-panel, #ffffff); background-color: var(--wd-panel, #ffffff); border: 1px solid var(--wd-border, rgba(15, 23, 42, .12)); border-radius: 11px; box-shadow: 0 14px 38px rgba(15, 23, 42, .20), 0 2px 7px rgba(15, 23, 42, .08); backdrop-filter: blur(14px) saturate(1.1); -webkit-backdrop-filter: blur(14px) saturate(1.1); font-family: var(--wd-font-ui); font-size: 12px; line-height: 1.45; color: var(--wd-text, #1b1f24); isolation: isolate; }
.wd-comment-pop-head { display: flex; align-items: center; gap: 6px; padding: 0 1px 1px; }
.wd-comment-pop-title { font-size: 11px; color: var(--wd-text3); }
.wd-comment-pop-x { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--wd-text3); cursor: pointer; }
.wd-comment-pop-x:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-comment-pop-quote { padding: 4px 8px; border-left: 2px solid var(--wd-comment-ring); border-radius: 4px; background: var(--wd-bg1, #f7f8fa); font-size: 11.5px; color: var(--wd-text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-comment-pop-text { width: 100%; min-height: 84px; max-height: 220px; resize: vertical; padding: 7px 8px; border: 1px solid var(--wd-border); border-radius: 7px; background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: 12.5px; line-height: 1.55; outline: none; box-sizing: border-box; }
.wd-comment-pop-text:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-comment-pop-preview { padding: 4px 6px; border-radius: 5px; background: var(--wd-bg1); font-size: 11px; color: var(--wd-text3); line-height: 1.5; word-break: break-word; }
.wd-comment-pop-foot { display: flex; align-items: center; gap: 8px; padding-top: 7px; border-top: 1px solid var(--wd-border-soft); }
.wd-comment-pop-pm { width: 100%; min-height: 96px; max-height: 240px; overflow-y: auto; box-sizing: border-box; padding: 7px 8px; border: 1px solid var(--wd-border); border-radius: 7px; background: var(--wd-bg); transition: border-color .12s ease-out, box-shadow .12s ease-out; }
.wd-comment-pop-pm:focus-within { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-comment-pm { min-height: 80px; outline: none; font-size: 12.5px; line-height: 1.6; color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-comment-pm p { margin: 0 0 4px; }
.wd-comment-pm p:last-child { margin-bottom: 0; }
.wd-note-cite { display: inline; padding: 1px 4px; margin: 0 1px; border-radius: 4px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: .94em; border-bottom: 1px dotted var(--wd-accent); cursor: pointer; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.wd-note-cite[data-form="ibid"] { background: var(--wd-comment-soft); color: var(--wd-comment); border-bottom-color: var(--wd-comment); }
.wd-note-cite:hover { filter: brightness(.97); }
.wd-note-cite.ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-comment-rendered { cursor: pointer; white-space: pre-wrap; word-break: break-word; }
.wd-comment-rendered:hover { border-color: var(--wd-comment-ring); background: var(--wd-bg); }
.wd-comment-rendered.is-empty { color: var(--wd-text3); font-style: italic; }
.wd-comment-locator { display: flex; flex-direction: column; gap: 3px; padding: 6px 8px 2px; font-size: 11px; color: var(--wd-text3); }
.wd-comment-locator-in { width: 100%; box-sizing: border-box; height: 28px; padding: 0 8px; border: 1px solid var(--wd-border); border-radius: 6px; background: var(--wd-bg); color: var(--wd-text); font-size: 12px; outline: none; }
.wd-comment-locator-in:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }

/* 编辑器内查找 / 替换条 */
.wd-findbar { position: sticky; top: 0; z-index: 20; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin: 0 0 8px; padding: 5px 6px; background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: 8px; box-shadow: 0 3px 10px rgba(0,0,0,.08); }
.wd-find-input { flex: 0 1 138px; min-width: 90px; height: 24px; padding: 0 7px; border: 1px solid var(--wd-border); border-radius: 6px; background: var(--wd-bg); color: var(--wd-text); font-size: 11.5px; outline: none; }
.wd-find-input:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-find-count { min-width: 42px; text-align: center; font-size: 11px; color: var(--wd-text3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.wd-find-sep { width: 1px; height: 16px; margin: 0 2px; background: var(--wd-border-soft); }
.wd-find-btn { display: inline-flex; align-items: center; justify-content: center; height: 24px; padding: 0 7px; border: 1px solid var(--wd-border-soft); border-radius: 6px; background: var(--wd-bg); color: var(--wd-text); font-size: 11.5px; line-height: 1; cursor: pointer; white-space: nowrap; }
.wd-find-btn:hover:not(:disabled) { background: var(--wd-hover); }
.wd-find-btn:disabled { opacity: .4; cursor: default; }
.wd-find-icon { width: 24px; padding: 0; }
.wd-find-hit { background: rgba(250, 204, 21, .38); border-radius: 2px; }
.wd-find-hit.is-active { background: var(--wd-accent); color: var(--wd-on-accent); }
/* 夹注编辑：前后文字输入 + 拖放定位光标 */
.wd-rich-cite-extra { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 7px 8px 4px; }
.wd-rich-cite-extra label { display: flex; flex-direction: column; gap: 3px; font-size: 10.5px; color: var(--wd-text3); min-width: 0; }
.wd-rich-cite-extra .wd-rich-cite-locator-field { grid-column: 1 / -1; }
.wd-rich-cite-preview-wrap { margin: 2px 8px 0; padding: 7px 9px; border: 1px solid var(--wd-border-soft); border-radius: 8px; background: var(--wd-bg); }
.wd-rich-cite-preview-label { font-size: 10.5px; color: var(--wd-text3); margin-bottom: 3px; }
.wd-rich-cite-preview { font-size: 12.5px; line-height: 1.6; color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-rich-cite-preview.is-empty { color: var(--wd-text3); font-size: 11.5px; }
.wd-rich-cite-hint { margin-top: 4px; font-size: 10.5px; line-height: 1.5; color: var(--wd-text3); }
.wd-rich-ref-pop { width: 360px; max-height: 470px; }
.wd-rich-cite-textin { width: 100%; height: 26px; padding: 0 6px; border: 1px solid var(--wd-border); border-radius: 6px; background: var(--wd-bg); color: var(--wd-text); font-size: 11.5px; outline: none; }
.wd-rich-cite-textin:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-drop-caret { position: fixed; z-index: 10087; width: 2px; background: var(--wd-accent); border-radius: 1px; pointer-events: none; box-shadow: 0 0 0 1px rgba(59,108,245,.15); animation: wd-drop-blink .9s steps(1,end) infinite; }
@keyframes wd-drop-blink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0; } }
.wd-drop-hint { position: fixed; z-index: 10088; padding: 3px 8px; border-radius: 6px; background: #22345c; color: #fff; font-size: 11px; line-height: 1.45; white-space: nowrap; pointer-events: none; box-shadow: 0 2px 8px rgba(34,52,92,.22); }
.wd-rich-pm.is-material-drop { border-radius: 8px; box-shadow: 0 0 0 2px var(--wd-accent-ring); background: rgba(59,108,245,.025); }
.wd-rich-pm.is-material-just-dropped { animation: wd-material-drop-pulse .72s ease-out; }
@keyframes wd-material-drop-pulse { 0% { box-shadow: 0 0 0 3px var(--wd-accent-ring); } 100% { box-shadow: 0 0 0 0 transparent; } }
.wd-rich-pm .wd-rd-cite.is-cite-drop { outline: 2px solid var(--wd-accent); outline-offset: 1px; background: var(--wd-accent-soft); }

/* ── ② 大纲中栏：与章节 / 全文一致的外框 + 规划稿富文本 + 行内笔记链接 ── */
.wd-org-board-rich { overflow: hidden; }
.wd-plan-chrome { flex: none; display: flex; flex-direction: column; gap: 6px; padding: 7px 10px 6px; border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg); }
.wd-plan-chrome .wd-plan-toolbar { padding: 0 1px; }
.wd-plan-rich-toolbar.wd-rich-toolbar { padding: 2px 4px; }
.wd-rich-note-label { display: inline-flex; align-items: center; gap: 3px; }
.wd-rich-note-label .wd-ic { display: inline-flex; color: var(--wd-accent); }
.wd-rich-primary.wd-rich-note-btn { color: var(--wd-text); }
.wd-org-board-rich .wd-plan-scroll { flex: 1 1 0; min-height: 0; overflow-y: auto; }
.wd-org-board-rich .wd-board-head { padding: 12px 24px 4px; }
.wd-org-board-rich .wd-board-title-input { height: 32px; max-width: min(460px, calc(100% - 88px)); margin: -2px 0 -2px -6px; padding: 2px 6px; font-size: 17px; font-weight: 700; line-height: 1.45; }
.wd-org-board-rich .wd-plan-paper { flex: none; max-width: none; overflow: visible; padding: 0 24px 28px; }
.wd-org-board-rich .wd-plan-foot { flex: none; padding: 5px 12px 7px; border-top: 1px solid var(--wd-border-soft); border-radius: 0 0 var(--wd-r-lg) var(--wd-r-lg); background: var(--wd-bg); }
.wd-plan-foot-note { font-size: 11.5px; color: var(--wd-text3); white-space: nowrap; }
.wd-plan-foot-hint { font-size: 11px; color: var(--wd-text3); opacity: .8; white-space: nowrap; }
.wd-plan-foot .wd-draft-words { font-size: 11.5px; }
.wd-plan-setting-btn { position: relative; }
.wd-plan-setting-btn.has-value { color: var(--wd-accent); border-color: var(--wd-accent-soft); background: var(--wd-accent-soft); }
.wd-plan-setdot { display: none; width: 5px; height: 5px; margin-left: 1px; border-radius: 50%; background: var(--wd-accent); }
.wd-plan-setting-btn.has-value .wd-plan-setdot { display: inline-block; }
.wd-plan-goto-btn { white-space: nowrap; }
.wd-plan-setpop { gap: 7px; }
.wd-plan-setpop-head { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.wd-plan-setpop-target { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; color: var(--wd-text3); }
.wd-plan-setpop .wd-plan-field.wide { flex: none; }
.wd-plan-setpop .wd-plan-field.narrow { flex: none; width: 132px; }
.wd-plan-setpop .wd-textarea { width: 100%; min-height: 68px; box-sizing: border-box; resize: vertical; font-size: 12.5px; line-height: 1.6; }
.wd-plan-setpop .wd-input { width: 100%; box-sizing: border-box; height: 30px; font-size: 12.5px; }

/* 规划小节：富文本宿主 */
.wd-plan-rich-host { position: relative; margin-top: 5px; border-radius: 8px; transition: background-color .12s ease-out, box-shadow .12s ease-out; }
.wd-plan-rich-host.is-note-over { background: rgba(59, 108, 245, .045); box-shadow: 0 0 0 2px var(--wd-accent-ring, rgba(59, 108, 245, .24)); }
.wd-plan-rich-mount { position: relative; min-height: 32px; }
.wd-plan-rich-mount.is-empty::before { content: attr(data-placeholder); position: absolute; left: 1px; top: 0; right: 0; color: var(--wd-text3); font-size: 13px; line-height: 1.85; pointer-events: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-plan-rich-mount .wd-rich-pm,
.wd-plan-static { outline: none; color: var(--wd-text); font-family: var(--wd-font-body); font-size: 14px; line-height: 1.85; white-space: pre-wrap; word-break: break-word; }
.wd-plan-rich-mount .wd-rich-pm > :first-child, .wd-plan-static > :first-child { margin-top: 0; }
.wd-plan-rich-mount .wd-rich-pm p, .wd-plan-static p { margin: 0 0 0.6em; }
.wd-plan-rich-mount .wd-rich-pm h1, .wd-plan-rich-mount .wd-rich-pm h2, .wd-plan-rich-mount .wd-rich-pm h3, .wd-plan-rich-mount .wd-rich-pm h4 { margin: .9em 0 .4em; line-height: 1.45; font-weight: 600; }
.wd-plan-rich-mount .wd-rich-pm h1 { font-size: 1.35em; }
.wd-plan-rich-mount .wd-rich-pm h2 { font-size: 1.2em; }
.wd-plan-rich-mount .wd-rich-pm h3 { font-size: 1.08em; }
.wd-plan-rich-mount .wd-rich-pm h4 { font-size: 1em; }
.wd-plan-rich-mount .wd-rich-pm ul, .wd-plan-rich-mount .wd-rich-pm ol { margin: 0 0 .6em; padding-left: 1.55em; }
.wd-plan-rich-mount .wd-rich-pm ul { list-style: disc; }
.wd-plan-rich-mount .wd-rich-pm ol { list-style: decimal; }
.wd-plan-rich-mount .wd-rich-pm li { margin: .15em 0; }
.wd-plan-rich-mount .wd-rich-pm li > p { margin: 0; }
.wd-plan-rich-mount .wd-rich-pm blockquote { margin: 0 0 .6em; padding: 2px 0 2px 12px; border-left: 3px solid var(--wd-border); color: var(--wd-text2); }
.wd-plan-rich-mount .wd-rich-pm code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .92em; background: var(--wd-bg2); border-radius: 4px; padding: 1px 4px; }
.wd-plan-rich-mount .wd-rich-pm a { color: var(--wd-accent); text-decoration: underline; text-underline-offset: 2px; }
.wd-plan-rich-mount .wd-rich-pm hr { border: 0; border-top: 1px solid var(--wd-border-soft); margin: .9em 0; }
.wd-plan-rich-mount .wd-rich-pm table { width: 100%; border-collapse: collapse; margin: 0 0 .6em; font-size: .95em; }
.wd-plan-rich-mount .wd-rich-pm td, .wd-plan-rich-mount .wd-rich-pm th { border: 1px solid var(--wd-border); padding: 4px 8px; vertical-align: top; }
.wd-plan-rich-mount .wd-rich-pm th { background: var(--wd-bg1); font-weight: 600; }
.wd-plan-rich-mount .wd-rich-pm ::selection { background: var(--wd-accent-ring, rgba(59, 130, 246, .2)); }

/* 行内笔记链接：正文同色 + 强调色下划线 + 行内浅底，区别于普通文字，又不是灰色辅助信息 */
.wd-plan-rich-mount .wd-rd-note,
.wd-plan-static .wd-rd-note {
  display: inline; padding: 0 2px; border-radius: 2px;
  color: var(--wd-text); font-weight: 500; text-decoration-line: underline; text-decoration-style: solid;
  text-decoration-color: rgba(59, 108, 245, .5); text-decoration-thickness: 1.5px; text-underline-offset: 3px; text-decoration-skip-ink: auto;
  background: rgba(59, 108, 245, .045); cursor: pointer;
  box-decoration-break: clone; -webkit-box-decoration-break: clone;
  transition: background-color .12s ease-out, color .12s ease-out, text-decoration-color .12s ease-out;
}
.wd-plan-rich-mount .wd-rd-note::before,
.wd-plan-static .wd-rd-note::before {
  content: ''; display: inline-block; width: 5px; height: 5px; margin: 0 4px 1px 1px; border-radius: 50%;
  background: var(--wd-accent); opacity: .62; vertical-align: middle;
}
.wd-plan-rich-mount .wd-rd-note:hover,
.wd-plan-static .wd-rd-note:hover { color: #14284f; background: var(--wd-accent-soft); text-decoration-color: var(--wd-accent); }
.wd-plan-rich-host .wd-rd-note.is-dragging { opacity: .55; }
.wd-plan-rich-mount .wd-rd-note:hover::before, .wd-plan-static .wd-rd-note:hover::before { opacity: 1; }
.wd-plan-rich-mount .wd-rich-pm .ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; border-radius: 4px; }

/* ③ 章节右栏的规划页：更紧凑的字号，保留同一套富文本与行内笔记链接 */
.wd-mat-planpaper .wd-plan-rich-host { margin-top: 3px; }
.wd-mat-planpaper .wd-plan-rich-mount .wd-rich-pm,
.wd-mat-planpaper .wd-plan-static { font-size: 12.5px; line-height: 1.75; }
.wd-mat-planpaper .wd-plan-rich-mount { min-height: 26px; }
.wd-plan-sec.is-active > .wd-plan-sec-head .wd-plan-sec-title { color: var(--wd-text); }
.wd-plan-sec-head-acts { flex: none; display: inline-flex; align-items: center; gap: 4px; }
.wd-plan-sec-head-acts .wd-plan-addbtn { width: 22px; height: 22px; opacity: .55; }
.wd-plan-sec:hover .wd-plan-sec-head-acts .wd-plan-addbtn, .wd-plan-sec-head-acts .wd-plan-addbtn:focus-visible { opacity: 1; }
@media (max-width: 900px) {
  .wd-org-board-rich .wd-board-head, .wd-org-board-rich .wd-plan-paper { padding-left: 16px; padding-right: 16px; }
}
`

    /* 样式表按区域拆成 4 个源文件（01a–01d），按上面的顺序直接拼接；顺序即 CSS 级联顺序。 */
    const STYLE_SHEET = [STYLE_SHEET_PART_1, STYLE_SHEET_PART_2, STYLE_SHEET_PART_3, STYLE_SHEET_PART_4].join('')
