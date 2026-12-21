    /* ───────────────────────── 样式表 · 纸面 / 四段流程 / 大纲重设计 / 主旨简报 / 富文本编辑器 / 学术对象 / 注释 / 查找替换 ───────────────────────── */
    const STYLE_SHEET_PART_4 = `
/* ── 纸面：③ 章节页中间只留正文写作编辑窗口（19q-paper-flow.js） ── */
.wd-paper { position: relative; flex: 1; min-height: 120px; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; display: flex; flex-direction: column; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); overflow: hidden; background: var(--wd-bg); box-shadow: var(--wd-shadow-paper); transition: var(--wd-t);; }
/* ③ 纸面右上角「下一节 →」：写完一节一次点击（或 ⌥↓）进入下一节；最后一节不渲染 */
.wd-paper .wd-next-sec-btn { position: absolute; top: 16px; right: 14px; z-index: 8; display: inline-flex; align-items: center; gap: 1px; height: 24px; padding: 0 4px 0 10px; border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); font: inherit; font-size: 12px; line-height: 1; white-space: nowrap; cursor: pointer; box-shadow: var(--wd-shadow-1); transition: var(--wd-t);; }
.wd-paper .wd-next-sec-btn:hover { color: var(--wd-accent); border-color: var(--wd-accent-ring); background: var(--wd-accent-soft); }
.wd-paper .wd-next-sec-btn:focus-visible { outline: 2px solid var(--wd-accent-ring); outline-offset: 1px; }
.wd-paper .wd-next-sec-btn .wd-ic { opacity: .7; }
.wd-paper:has(.wd-next-sec-btn) .wd-chapter-title-editor:not(.wd-body-title-input) { padding-right: 96px; }
.wd-paper:has(.wd-next-sec-btn) .wd-subtree-sec:first-of-type .wd-body-title-input { padding-right: 88px; }
.wd-paper:focus-within { border-color: color-mix(in srgb, var(--wd-accent) 45%, transparent); box-shadow: var(--wd-shadow-paper), var(--wd-shadow-paper-focus); }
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
/* 纸签：规划 / 正文 / 全文——说明这张纸的身份，替代原来的脚注说明句 */
.wd-paper-tag { flex: none; display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border-radius: var(--wd-r-xs); background: var(--wd-accent-soft); color: var(--wd-accent); font-size: 11px; font-weight: 600; letter-spacing: .04em; white-space: nowrap; }
.wd-doc-toolbar .grow { flex: 1; min-width: 8px; }
.wd-doc-toolbar-left { display: flex; align-items: center; gap: 8px; flex: none; min-width: 0; }
.wd-doc-toolbar .wd-ai-trigger { margin-left: 2px; }
/* AI 入口统一：✦ + 文字，紫藤色（与批注层同色系），全站一致 */
.wd-ai-trigger:not(.wd-btn-primary) { border-color: var(--wd-comment-ring); background: var(--wd-comment-soft); color: var(--wd-ai); }
.wd-ai-trigger:not(.wd-btn-primary) .wd-ic { color: var(--wd-ai); }
.wd-ai-trigger:not(.wd-btn-primary):hover:not(:disabled) { border-color: var(--wd-comment); background: color-mix(in srgb, var(--wd-comment) 18%, transparent); color: var(--wd-ai); }
.wd-doc-toolbar .wd-btn { height: 24px; padding: 0 9px; font-size: 12px; }
.wd-body-totalbar { flex: none; width: 100%; max-width: calc(var(--wd-paper-max) + 28px); margin: 0 auto; box-sizing: border-box; padding: 8px 14px 4px; font-size: 12px; color: var(--wd-text3); }
/* 章节 / 全文共用的编辑器底栏（buildEditorFoot）：字数 + 进度 + 引用检查数固定在下方 */
.wd-body-foot { flex: none; padding: 8px 20px 12px; }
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
/* ④ 全文：与 ②③ 同一张纸卡片——同宽（--wd-paper-max）、同边距（14px 外边 + 24px 内边）、同边框圆角阴影 */
.wd-body-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 14px 24px; }
.wd-body-paper { width: 100%; max-width: var(--wd-paper-max); min-height: 100%; box-sizing: border-box; margin: 0 auto; padding: 44px 56px 72px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); background: var(--wd-bg); box-shadow: var(--wd-shadow-paper); transition: var(--wd-t);; }
.wd-body-paper:focus-within { border-color: color-mix(in srgb, var(--wd-accent) 45%, transparent); box-shadow: var(--wd-shadow-paper), var(--wd-shadow-paper-focus); }
.wd-root[data-narrow] .wd-body-paper { padding: 32px 36px 56px; }
.wd-body-sec { padding: 24px 0 40px; }
.wd-body-h { display: flex; align-items: baseline; gap: 8px; margin: 32px 0 8px; font-family: var(--wd-font-body); font-weight: 600; color: var(--wd-text); line-height: 1.35; }
.wd-body-sec:first-of-type .wd-body-h { margin-top: 8px; }
h1.wd-body-h { font-size: 24px; }
h2.wd-body-h { font-size: 1.2em; }
h3.wd-body-h { font-size: 1.06em; }
.wd-body-num { flex: none; color: var(--wd-text3); font-variant-numeric: tabular-nums; font-weight: 500; }
.wd-body-title { min-width: 0; overflow-wrap: anywhere; }
.wd-body-h .wd-body-title-input { flex: 1; min-width: 0; width: auto; box-sizing: border-box; margin: 0; padding: 1px 4px; border: 1px solid transparent; border-radius: var(--wd-r-xs); background: transparent; color: inherit; font: inherit; line-height: inherit; letter-spacing: inherit; outline: none; }
.wd-body-h .wd-body-title-input:hover { background: var(--wd-hover); }
.wd-body-h .wd-body-title-input:focus { border-color: var(--wd-accent); background: var(--wd-bg); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-body-hmeta { flex: none; margin-left: auto; display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 400; color: var(--wd-text3); }
.wd-body-lazy { display: flex; align-items: center; justify-content: center; color: var(--wd-text3); font-size: 12px; border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-sm); }
.wd-body-write { max-width: none; margin: 0; border: 0; border-radius: 0; box-shadow: none; background: transparent; overflow: visible; min-height: 0; display: block; }
.wd-body-write:focus-within { box-shadow: inset 0 0 0 1px var(--wd-accent-soft); border-radius: var(--wd-r-sm); }
.wd-body-write .wd-draft { display: block; overflow: hidden; resize: none; padding: 4px 8px; min-height: 132px; }
.wd-body-write .wd-paper-mirror { padding: 4px 8px; }
/* ④ 左栏已与 ② / ③ 共用同一套大纲（头部 / 进度 / .wd-tree 行），这里只留右栏统计行用到的标题样式 */
.wd-body-nav-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-body-checks > .wd-pane-body { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 10px 18px; display: flex; flex-direction: column; gap: 10px; }
.wd-body-card { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); padding: 9px 10px; background: var(--wd-bg); display: flex; flex-direction: column; gap: 6px; }
.wd-body-card-h { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: var(--wd-text2); }
.wd-body-issues { display: flex; flex-direction: column; gap: 4px; }
.wd-body-issue { font-size: 12px; line-height: 1.5; color: var(--wd-text2); overflow-wrap: anywhere; }
.wd-body-stats { display: flex; flex-direction: column; gap: 1px; }
.wd-body-stat-row { display: flex; align-items: center; gap: 6px; width: 100%; padding: 4px 6px; border: 0; background: transparent; border-radius: var(--wd-r-sm); font: inherit; font-size: 12px; color: var(--wd-text2); text-align: left; cursor: pointer; }
.wd-body-stat-row:hover { background: var(--wd-bg3); }
.wd-body-stat-w { flex: none; font-size: 11px; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-body-stat-s { flex: none; min-width: 3.4em; text-align: right; font-size: 11px; }

/* —— 四段流程导航 + inbox 三态（设计稿 §3 / §4） —— */
.wd-flowseg { gap: 1px; padding: 2px 3px; }
.wd-flowseg-btn { gap: 4px; padding: 0 9px; }
.wd-flowseg-no { flex: none; color: var(--wd-text3); font-size: 12px; line-height: 1; }
.wd-flowseg-btn:hover .wd-flowseg-no { color: var(--wd-text2); }
.wd-flowseg-btn.on .wd-flowseg-no { color: var(--wd-accent); }
.wd-flowseg-label { flex: none; line-height: 1; }
.wd-flowseg-arrow { flex: none; display: inline-flex; align-items: center; color: var(--wd-text3); opacity: .55; padding: 0; user-select: none; }
.wd-flowseg-arrow svg { width: 10px; height: 10px; display: block; }
.wd-flowseg-badge { flex: none; color: var(--wd-text3); font-size: 11px; font-weight: 500; line-height: 1; font-variant-numeric: tabular-nums; margin-left: 1px; }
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
  background: var(--wd-bg); color: var(--wd-text2); font-size: 12px; font-weight: 500; box-shadow: var(--wd-shadow-1);
}
.wd-outline .wd-pane-head .wd-btn:hover, .wd-org-head .wd-btn:hover { color: var(--wd-accent); border-color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-outline .wd-pane-head .wd-iconbtn:hover, .wd-org-head .wd-iconbtn:hover { background: var(--wd-hover); }

.wd-tree { padding: 2px 7px 12px; }
.wd-tree .wd-node-row { gap: 0 3px; min-height: 34px; padding: 5px 3px 5px 0; border-radius: var(--wd-r-sm); flex-wrap: wrap; }
.wd-tree .wd-node-row::before {
  content: ''; position: absolute; left: 0; top: 7px; bottom: 7px; width: 2px; border-radius: var(--wd-r-xs);
  background: var(--wd-accent); opacity: 0; pointer-events: none; transition: var(--wd-t);;
}
.wd-tree .wd-node-row.active { background: color-mix(in srgb, var(--wd-accent) 8%, var(--wd-bg)); box-shadow: none; }
.wd-tree .wd-node-row.active::before { opacity: 1; }
.wd-tree .wd-node-row.active:hover { background: color-mix(in srgb, var(--wd-accent) 10%, var(--wd-bg)); }
.wd-tree .wd-node-row:hover:not(.active) { background: var(--wd-hover); }
.wd-tree .wd-node-grip { width: 9px; margin-left: -1px; }
.wd-tree .wd-node-caret { width: 18px; height: 18px; border-radius: var(--wd-r-xs); }
.wd-tree .wd-node-caret:hover { background: var(--wd-hover-strong); color: var(--wd-text); }
.wd-tree .wd-node-num { min-width: 12px; margin: 0 3px 0 0; font-size: 11px; font-weight: 400; color: var(--wd-text3); opacity: .55; letter-spacing: .1px; }
.wd-tree .wd-node-row.active .wd-node-num { color: var(--wd-text3); opacity: .7; }
.wd-tree .wd-node-title { display: block; line-height: 1.45; font-size: 13px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; -webkit-line-clamp: unset; user-select: none; -webkit-user-select: none; }
.wd-tree .wd-node-num { user-select: none; -webkit-user-select: none; }
.wd-tree .wd-node-row.active .wd-node-title { color: var(--wd-text); font-weight: 600; }
.wd-tree .wd-node-row .wd-node-dot { flex: none; width: 6px; height: 6px; margin: 0 2px 0 1px; }
.wd-tree .wd-node-row .wd-dot-empty { box-shadow: inset 0 0 0 1px var(--wd-state-empty); }
.wd-tree .wd-node-words { flex: none; margin: 0; font-size: 11px; color: var(--wd-text3); white-space: nowrap; }
.wd-tree .wd-node-more { width: 20px; height: 20px; border-radius: var(--wd-r-xs); }
.wd-tree .wd-node-more:hover { background: var(--wd-hover-strong); }
.wd-tree .wd-node-meta { width: calc(100% - 52px); margin: -2px 0 1px 49px; font-size: 11px; color: var(--wd-text3); }
.wd-tree .wd-node-row.active .wd-node-meta { color: var(--wd-text2); }
.wd-node-edit {
  flex: 1; min-width: 0; height: 22px; padding: 0 5px; margin: -1px 0; border: 1px solid var(--wd-accent); border-radius: var(--wd-r-xs);
  background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: 13px; font-weight: 500; line-height: 1.45;
  outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring);
}
.wd-tree .wd-node-row[data-editing="1"] { background: var(--wd-bg); cursor: default; }
.wd-tree .wd-node-row[data-editing="1"] .wd-node-grip { opacity: 0; }
.wd-tree .wd-node-children { margin-left: 11px; padding-left: 6px; border-left: 1px solid var(--wd-border); }

/* 大纲底部：两枚轻量新建按钮并排 + 主按钮「＋ 新建章节」+ 单行快捷键提示 */
.wd-outline-foot.wd-org-foot { gap: 7px; padding: 9px 10px 10px; }
.wd-outline-newrow.wd-org-newrow { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 0; }
.wd-outline-newrow .wd-linkbtn {
  display: inline-flex; align-items: center; justify-content: center; height: 26px; padding: 0 6px;
  border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg);
  color: var(--wd-text2); font-size: 12px; font-weight: 500; white-space: nowrap; text-decoration: none;
  transition: var(--wd-t);;
}
.wd-outline-newrow .wd-linkbtn:hover:not(:disabled) { color: var(--wd-accent); border-color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-outline-newrow .wd-linkbtn:disabled { background: transparent; border-color: var(--wd-border-soft); color: var(--wd-text3); opacity: .55; cursor: not-allowed; }
.wd-outline-foot .wd-board-addcol {
  height: 30px; border: 1px solid var(--wd-border-soft); border-style: solid; border-radius: var(--wd-r-sm); background: var(--wd-bg);
  color: var(--wd-text); font-size: 12px; font-weight: 500; box-shadow: var(--wd-shadow-1);
  transition: var(--wd-t);;
}
.wd-outline-foot .wd-board-addcol > svg { color: var(--wd-accent); }
.wd-outline-foot .wd-board-addcol:hover { color: var(--wd-accent); border-color: var(--wd-accent); background: var(--wd-accent-soft); box-shadow: none; }
.wd-outline-foot .wd-board-addcol.editing { height: auto; padding: 4px; background: var(--wd-bg); border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-outline-foot .wd-outline-foot-row .wd-btn { height: 26px; font-size: 12px; }
.wd-root[data-narrow="2"] .wd-tree { padding-left: 4px; padding-right: 4px; }
.wd-root[data-narrow="2"] .wd-tree .wd-node-words { display: none; }

.wd-root[data-narrow="1"] .wd-org-outline { flex-basis: 216px; }
.wd-root[data-narrow="2"] .wd-org-outline { flex-basis: 184px; }

/* ═══ 主旨（gist）+ 本节简报：大纲到草稿之间的规划过渡层（不进入正文 / 不计字数 / 不进导出） ═══ */
.wd-tree .wd-node-gist-btn { width: 20px; height: 20px; border-radius: var(--wd-r-xs); opacity: 0; flex: none; transition: var(--wd-t);; }
.wd-tree .wd-node-row:hover .wd-node-gist-btn,
.wd-tree .wd-node-row.active .wd-node-gist-btn,
.wd-tree .wd-node-row:focus-within .wd-node-gist-btn { opacity: 1; }
.wd-tree .wd-node-gist-btn:hover { background: var(--wd-hover-strong); }
.wd-tree .wd-node-gist-line { display: none; align-items: center; gap: 4px; width: calc(100% - 52px); margin: -2px 0 1px 49px; min-width: 0; font-size: 11px; line-height: 1.45; }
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
.wd-plan-meta { margin: 3px 0 2px; padding: 0; font-size: 12px; color: var(--wd-text3); }
.wd-plan-sec > .wd-plan-meta:first-child { margin-top: 0; }
.wd-plan-meta-sum { display: flex; align-items: center; gap: 5px; padding: 3px 0; color: var(--wd-text3); cursor: pointer; list-style: none; user-select: none; -webkit-user-select: none; }
.wd-plan-meta-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-plan-meta-sum::-webkit-details-marker { display: none; }
.wd-plan-meta-sum::before { content: '▸'; flex: none; font-size: 11px; }
.wd-plan-meta[open] .wd-plan-meta-sum::before { content: '▾'; }
.wd-plan-meta-sum:hover { color: var(--wd-text2); }
.wd-plan-meta-grid { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 8px 10px; margin-top: 4px; padding: 6px 0 2px; border-top: 1px dashed var(--wd-border-soft); }
.wd-plan-meta-hint { flex: 1 1 100%; font-size: 11px; line-height: 1.5; color: var(--wd-text3); }
.wd-plan-field { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.wd-plan-field.wide { flex: 1 1 100%; }
.wd-plan-field.narrow { flex: 0 0 128px; }
.wd-plan-field.grow { flex: 1 1 220px; }
.wd-plan-field > span { font-size: 11px; font-weight: 600; color: var(--wd-text2); }
.wd-plan-field .wd-textarea, .wd-plan-field .wd-input { font-size: 12px; }
.wd-plan-req { min-height: 56px; resize: vertical; line-height: 1.55; }
.wd-plan-sec { position: relative; max-width: 760px; margin: 0 auto; padding: 10px 0 12px; border-bottom: 1px solid var(--wd-border-soft); transition: var(--wd-t);; }
.wd-plan-sec:last-child { border-bottom: 0; }
.wd-plan-sec.depth-1 { padding-left: 16px; }
.wd-plan-sec.depth-2 { padding-left: 32px; }
.wd-plan-sec.depth-3 { padding-left: 42px; }
.wd-plan-sec.drop-into { border-radius: var(--wd-r-sm); background: var(--wd-accent-soft); box-shadow: inset 0 0 0 1px var(--wd-accent-ring); }
.wd-plan-sec-head { display: flex; align-items: baseline; gap: 7px; min-width: 0; }
/* ② 规划稿：当前小节的标题行吸顶（编号 + 标题 + 笔记数），长规划滚动时不丢上下文；③ 右栏紧凑规划页不吸 */
.wd-org-board-rich .wd-plan-paper:not(.wd-mat-planpaper) .wd-plan-sec-head { position: sticky; top: 0; z-index: 6; padding: 5px 0 6px; background: var(--wd-bg); box-shadow: inset 0 -1px 0 var(--wd-border-soft); }
.wd-plan-sec-no { flex: none; font-size: 11px; font-weight: 400; color: var(--wd-text3); opacity: .6; font-variant-numeric: tabular-nums; }
.wd-plan-sec-title { flex: 1; min-width: 0; margin: 0; font-size: 14px; font-weight: 600; line-height: 1.45; color: var(--wd-text); word-break: break-word; }
.wd-plan-sec:not(.is-root) .wd-plan-sec-title { font-size: 13px; }
.wd-plan-sec-note-n { flex: none; font-size: 11px; color: var(--wd-text3); white-space: nowrap; }
.wd-org-board.is-dragging .wd-plan-sec { border-radius: var(--wd-r-sm); }
/* 拖起笔记后：每个小节左缘亮起 accent 虚线放置带，悬停 / 悬停中的小节整块浅蓝底（落点 = 挂到该节） */
.wd-org-board.is-dragging .wd-plan-sec::before { content: ''; position: absolute; left: 0; top: 8px; bottom: 8px; width: 3px; border-radius: var(--wd-r-xs); background: repeating-linear-gradient(to bottom, var(--wd-accent) 0 5px, transparent 5px 10px); opacity: 0; pointer-events: none; transition: var(--wd-t);; }
.wd-org-board.is-dragging .wd-plan-sec:hover::before, .wd-org-board.is-dragging .wd-plan-sec.drop-into::before { opacity: .8; }
.wd-org-board.is-dragging .wd-plan-sec:hover { background: color-mix(in srgb, var(--wd-accent) 5%, transparent); }

/* ③ 章节页：标题下的可折叠「本节简报」条 */
.wd-brief { flex: none; margin: 6px 0 8px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); overflow: hidden; }
.wd-brief-bar { display: flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 8px 5px 10px; font-size: 12px; color: var(--wd-text2); cursor: pointer; user-select: none; -webkit-user-select: none; }
.wd-brief-bar:hover { background: var(--wd-hover); }
.wd-brief-bar:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: -2px; }
.wd-brief-tag { flex: none; display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: var(--wd-r-xs); background: var(--wd-bg2); color: var(--wd-text2); font-size: 11px; font-weight: 600; letter-spacing: .2px; }
.wd-brief-summary { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wd-text); font-size: 12px; }
.wd-brief-gist-add { flex: none; height: 22px; padding: 0 7px; border: 1px dashed var(--wd-border); border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font: inherit; font-size: 11px; cursor: pointer; }
.wd-brief-gist-add:hover { color: var(--wd-accent); border-color: var(--wd-accent); border-style: solid; background: var(--wd-accent-soft); }
.wd-brief-count { flex: none; font-size: 11px; color: var(--wd-text3); white-space: nowrap; }
.wd-brief-count + .wd-brief-count::before { content: '·'; margin-right: 5px; color: var(--wd-text3); opacity: .6; }
.wd-brief-bar .grow { flex: 1 1 auto; min-width: 4px; }
.wd-brief-panel { display: flex; flex-direction: column; gap: 9px; padding: 8px 10px 10px; border-top: 1px dashed var(--wd-border-soft); max-height: 38vh; overflow: auto; }
.wd-brief-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.wd-brief-subhead { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; color: var(--wd-text2); min-width: 0; }
.wd-brief-subhead .wd-faint { font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-brief-subhead .grow { flex: 1; }
.wd-brief-gist { width: 100%; min-height: 36px; max-height: 96px; font-size: 13px; line-height: 1.6; padding: 6px 8px; resize: none; }
.wd-brief-claims { display: flex; flex-direction: column; gap: 3px; }
.wd-brief-claim { display: flex; align-items: flex-start; gap: 6px; padding: 4px 6px; border-radius: var(--wd-r-sm); background: var(--wd-bg); border: 1px solid var(--wd-border-soft); cursor: pointer; }
.wd-brief-claim:hover { background: var(--wd-hover); }
.wd-brief-claim input { margin: 2px 0 0; flex: none; }
.wd-brief-claim-idx { flex: none; min-width: 14px; font-size: 11px; line-height: 18px; text-align: right; color: var(--wd-text3); }
.wd-brief-claim-text { flex: 1; min-width: 0; font-size: 12px; line-height: 18px; color: var(--wd-text); word-break: break-word; }
.wd-brief-claim.done .wd-brief-claim-text { color: var(--wd-text3); text-decoration: line-through; }
.wd-brief-empty { font-size: 12px; color: var(--wd-text3); line-height: 1.5; padding: 2px 0; }
.wd-brief-n { flex: none; display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 16px; padding: 0 5px; border-radius: 999px; background: var(--wd-bg2); color: var(--wd-text2); font-size: 11px; font-weight: 500; }
.wd-brief-go { flex: none; font-size: 11px; color: var(--wd-text2); }
.wd-brief-go:hover { color: var(--wd-accent); }
.wd-brief .wd-reqrow .wd-req { min-height: 34px; max-height: 100px; font-size: 13px; }

/* rich text editor (note view, P1) */
.wd-rich-box { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; gap: 6px; }
.wd-rich-toolbar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 3px; padding: 4px 5px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-rich-tool { height: 24px; padding: 0 7px; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text2); font: inherit; font-size: 12px; font-weight: 500; line-height: 24px; cursor: pointer; white-space: nowrap; }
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
.wd-rich-cmd-toolbar .wd-rich-tool { flex: none; height: 24px; padding: 0 4px; border-radius: var(--wd-r-xs); font-size: 11px; line-height: 24px; transition: var(--wd-t);; }
.wd-rich-cmd-toolbar .wd-rich-tool:hover:not(:disabled) { background: var(--wd-hover); color: var(--wd-text); }
.wd-rich-cmd-toolbar .wd-rich-tool.on,
.wd-rich-cmd-toolbar .wd-rich-tool[aria-expanded="true"] { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-rich-cmd-toolbar .wd-rich-tool:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-rich-cmd-toolbar .wd-rich-tool:disabled { opacity: .34; cursor: default; }
.wd-rich-cmd-toolbar .wd-rich-icon { width: 22px; padding: 0; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; }
.wd-rich-cmd-toolbar .wd-rich-icon .wd-ic { width: 13px; height: 13px; display: inline-flex; }
.wd-rich-cmd-toolbar .wd-rich-icon .wd-ic svg { width: 100%; height: 100%; display: block; }
.wd-rich-cmd-toolbar .wd-rich-primary { padding: 0 6px; font-weight: 600; color: var(--wd-text); background: transparent; box-shadow: none; }
.wd-rich-cmd-toolbar .wd-rich-primary:hover:not(:disabled) { color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-rich-editor { flex: 1 1 0; min-height: 0; overflow: auto; border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-panel); padding: 12px 14px; cursor: text; }
.wd-rich-editor:focus-within { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-rich-editor .wd-rich-pm { min-height: 100%; outline: none; font-size: 13px; line-height: 1.85; color: var(--wd-text); word-break: break-word; }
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
.wd-rich-editor .wd-rich-pm code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; background: var(--wd-bg2); border-radius: var(--wd-r-xs); padding: 1px 4px; }
.wd-rich-editor .wd-rich-pm pre { margin: 0 0 0.7em; padding: 10px 12px; background: var(--wd-bg1); border-radius: var(--wd-r-sm); overflow: auto; }
.wd-rich-editor .wd-rich-pm pre code { background: transparent; padding: 0; }
.wd-rich-editor .wd-rich-pm a { color: var(--wd-accent); text-decoration: underline; text-underline-offset: 2px; }
.wd-rich-editor .wd-rich-pm hr { border: 0; border-top: 1px solid var(--wd-border-soft); margin: 1em 0; }
.wd-rich-editor .wd-rich-pm table { width: 100%; border-collapse: collapse; margin: 0 0 0.7em; font-size: 0.95em; table-layout: auto; }
.wd-rich-editor .wd-rich-pm td, .wd-rich-editor .wd-rich-pm th { border: 1px solid var(--wd-border); padding: 4px 8px; vertical-align: top; min-width: 32px; }
.wd-rich-editor .wd-rich-pm th { background: var(--wd-bg1); font-weight: 600; }
.wd-rich-editor .wd-rich-pm .selectedCell { background: var(--wd-accent-soft); }
.wd-rich-editor .wd-rich-pm ::selection { background: var(--wd-accent-ring); }
.wd-rich-box.is-empty .wd-rich-editor .wd-rich-pm::before { content: '在这里写笔记…'; color: var(--wd-text3); pointer-events: none; float: left; height: 0; }

/* chapter rich editor (P2) */
.wd-draft-wrap.wd-draft-wrap-rich { border: 0; border-radius: 0; box-shadow: none; background: transparent; overflow: hidden; }
.wd-rich-chapter-host { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; }
.wd-rich-chapter-editor { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; gap: 6px; padding: 0 56px 24px; }
.wd-rich-chapter-bar { flex: none; padding: 3px 4px; border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
/* 章节与全文工具条：单行排列，窄宽度时横向滚动，避免按钮折到第二行 */
.wd-rich-chapter-bar.wd-rich-toolbar { flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; gap: 3px; }
.wd-rich-chapter-bar.wd-rich-toolbar::-webkit-scrollbar { display: none; }
.wd-rich-chapter-mount { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
/* 章节页选中上级节点：自身 + 所有后代按大纲顺序铺成连续纸面（与全文页同构，作用域限定子树） */
.wd-paper.wd-paper-subtree { min-height: 0; }
.wd-chapter-flow-bar { flex: none; padding: 8px 24px 0; min-width: 0; }
.wd-chapter-flow-bar .wd-rich-toolbar { flex: 1 1 auto; min-width: 0; flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; gap: 3px; padding: 3px 4px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-chapter-flow-bar .wd-rich-toolbar::-webkit-scrollbar { display: none; }
.wd-subtree-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 2px 56px 56px; }
.wd-subtree-sec { padding: 24px 0 40px; }
.wd-subtree-sec .wd-body-h { margin: 32px 0 8px; }
.wd-subtree-sec:first-of-type .wd-body-h { margin-top: 4px; }
.wd-root[data-narrow] .wd-chapter-flow-bar, .wd-root[data-narrow] .wd-subtree-scroll { padding-left: 18px; padding-right: 18px; }
.wd-rich-chapter-mount > .wd-rich-chapter-editor { padding: 0; }
/* ③ 章节页：标题与 ProseMirror 正文放进同一个滚动区，标题随正文滚走；工具条留在滚动区上方（编辑框最顶部） */
.wd-rich-chapter-editor:not(.wd-rich-body-editor) .wd-rich-chapter-mount { overflow-y: auto; }
.wd-rich-chapter-editor:not(.wd-rich-body-editor) .wd-rich-chapter-mount .wd-rich-pm { flex: none; min-height: 0; overflow: visible; }
.wd-rich-chapter-mount .wd-rich-pm { flex: 1 1 0; min-height: 0; overflow-y: auto; outline: none; padding: 8px 0 48px; font-family: var(--wd-font-body); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-rich-chapter-mount .wd-rich-pm > :first-child { margin-top: 0; }
.wd-rich-chapter-mount .wd-rich-pm p { margin: 0 0 0.9em; }
.wd-rich-chapter-mount .wd-rich-pm h1, .wd-rich-chapter-mount .wd-rich-pm h2, .wd-rich-chapter-mount .wd-rich-pm h3, .wd-rich-chapter-mount .wd-rich-pm h4 { margin: 1.1em 0 0.45em; line-height: 1.45; font-weight: 600; }
.wd-rich-chapter-mount .wd-rich-pm h1 { font-size: 1.35em; }
.wd-rich-chapter-mount .wd-rich-pm h2 { font-size: 1.2em; }
.wd-rich-chapter-mount .wd-rich-pm h3 { font-size: 1.08em; }
.wd-rich-chapter-mount .wd-rich-pm h4 { font-size: 1em; }
.wd-rich-chapter-mount .wd-rich-pm ul, .wd-rich-chapter-mount .wd-rich-pm ol { margin: 0 0 0.9em; padding-left: 1.55em; }
.wd-rich-chapter-mount .wd-rich-pm blockquote { margin: 0 0 0.9em; padding: 3px 0 3px 12px; border-left: 3px solid var(--wd-border); color: var(--wd-text2); }
.wd-rich-chapter-mount .wd-rich-pm code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; background: var(--wd-bg2); border-radius: var(--wd-r-xs); padding: 1px 4px; }
.wd-rich-chapter-mount .wd-rich-pm pre { margin: 0 0 0.9em; padding: 10px 12px; background: var(--wd-bg1); border-radius: var(--wd-r-sm); overflow: auto; }
.wd-rich-chapter-mount .wd-rich-pm pre code { background: transparent; padding: 0; }
.wd-rich-chapter-mount .wd-rich-pm a { color: var(--wd-accent); text-decoration: underline; text-underline-offset: 2px; }
.wd-rich-chapter-mount .wd-rich-pm hr { border: 0; border-top: 1px solid var(--wd-border-soft); margin: 1em 0; }
.wd-rich-chapter-mount .wd-rich-pm table { width: 100%; border-collapse: collapse; margin: 0 0 0.9em; font-size: 0.95em; }
.wd-rich-chapter-mount .wd-rich-pm td, .wd-rich-chapter-mount .wd-rich-pm th { border: 1px solid var(--wd-border); padding: 4px 8px; vertical-align: top; }
.wd-rich-chapter-mount .wd-rich-pm th { background: var(--wd-bg1); font-weight: 600; }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-comment { display: inline; padding: 0 3px; color: var(--wd-comment); background: var(--wd-comment-soft); font-size: 0.78em; font-weight: 600; line-height: 0; vertical-align: super; cursor: pointer; border-radius: var(--wd-r-xs); }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-comment:hover { background: color-mix(in srgb, var(--wd-comment) 20%, transparent); }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-comment.is-located { background: var(--wd-comment); color: var(--wd-on-comment); box-shadow: 0 0 0 3px var(--wd-comment-soft); transition: background .2s, color .2s, box-shadow .2s; }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-cite:hover { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-cite { display: inline; padding: 1px 5px; margin: 0 1px; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text2); transition: var(--wd-t); font-size: 0.86em; white-space: nowrap; }
.wd-rich-chapter-mount .wd-rich-pm .ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; border-radius: var(--wd-r-xs); }
.wd-rich-chapter-mount .wd-rich-pm .is-empty::before, .wd-rich-chapter-mount .wd-rich-pm:empty::before { content: '在这里写这一章的正文…'; color: var(--wd-text3); pointer-events: none; float: left; height: 0; }
.wd-root[data-narrow] .wd-rich-chapter-editor { padding-left: 20px; padding-right: 20px; }
.wd-root[data-narrow="2"] .wd-rich-chapter-editor { padding-left: 16px; padding-right: 16px; }
.wd-rich-cite-pop { position: fixed; z-index: 10086; width: 340px; max-height: 280px; overflow-y: auto; padding: 4px; background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-menu); }
.wd-rich-cite-head { padding: 5px 8px; font-size: 11px; color: var(--wd-text3); }
.wd-rich-cite-item { display: flex; flex-direction: column; gap: 2px; width: 100%; padding: 6px 8px; border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text); text-align: left; font: inherit; cursor: pointer; }
.wd-rich-cite-item:hover { background: var(--wd-hover); }
.wd-rich-cite-item .t { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-rich-cite-item .s { font-size: 11px; color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-rich-cite-item.on { background: var(--wd-accent-soft); }
.wd-rich-cite-item.on .t { color: var(--wd-accent); }
/* 行内触发（正文里打 [[ 或 @）的文献候选：贴着光标弹出 */
.wd-inline-cite { position: fixed; z-index: 10087; width: 360px; max-width: calc(100vw - 16px); max-height: min(52vh, 340px); overflow-y: auto; padding: 4px; background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-menu); }
.wd-inline-cite-head { display: flex; align-items: baseline; gap: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-inline-cite-list { display: flex; flex-direction: column; gap: 1px; }
.wd-inline-cite-hint { display: flex; align-items: center; gap: 3px; padding: 6px 8px 4px; margin-top: 2px; border-top: 1px solid var(--wd-border-soft); font-size: 11px; color: var(--wd-text3); }
.wd-inline-cite-hint kbd { margin: 0 2px 0 3px; padding: 0 5px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-xs); background: var(--wd-bg2); font: inherit; font-size: var(--wd-fs-micro); color: var(--wd-text2); }

/* full-text rich editor (P3) */
.wd-body-write-rich { min-height: 0; }
.wd-rich-body-host { display: block; width: 100%; min-height: 132px; }
.wd-rich-body-editor { padding: 0; gap: 2px; }
.wd-rich-body-bar { margin: 2px 0 2px; padding: 2px 3px; border-color: transparent; background: transparent; opacity: .72; }
.wd-rich-body-bar:hover, .wd-rich-body-bar:focus-within { opacity: 1; background: var(--wd-bg1); border-color: var(--wd-border-soft); }
.wd-rich-body-editor .wd-rich-chapter-mount { flex: none; min-height: 0; }
.wd-rich-body-editor .wd-rich-chapter-mount .wd-rich-pm { flex: none; overflow: visible; min-height: 100px; padding: 2px 8px 10px; font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); }
.wd-body-write:focus-within { box-shadow: none; }


/* 统一工具条并入全文顶栏一行（与 ②③ 同一结构）：失去焦点时整条淡显，点击正文后恢复 */
/* A7 ④ 未聚焦工具栏：不再整行压暗（像坏掉），保持可见、颜色退到 text3，并在工具条末尾给一行提示 */
.wd-body-rich-toolbar.is-idle .wd-rich-tool { opacity: 1; color: var(--wd-text3); pointer-events: none; }
.wd-body-rich-toolbar.is-idle .wd-rich-tool.wd-rich-primary { color: var(--wd-text3); background: transparent; }
.wd-body-rich-toolbar.is-idle .wd-rich-sep { opacity: .7; }
.wd-doc-toolbar-tools .wd-body-rich-toolbar .wd-rich-tool:disabled { opacity: 1; color: var(--wd-text3); cursor: default; }
.wd-doc-toolbar-tools .wd-body-rich-toolbar .wd-rich-tool:disabled:hover { background: transparent; color: var(--wd-text3); }
.wd-body-idle-hint { display: none; align-items: center; flex: none; margin-left: 10px; padding-left: 12px; border-left: 1px solid var(--wd-border-soft); font-size: 12px; line-height: 1; color: var(--wd-text3); white-space: nowrap; }
.wd-body-rich-toolbar.is-idle .wd-body-idle-hint { display: inline-flex; }
.wd-rich-body-editor { gap: 0; }
.wd-rich-body-editor .wd-rich-chapter-mount .wd-rich-pm { min-height: 96px; padding-top: 2px; }

/* ②③④ 顶行并为一行：纸签 ｜ 历史按钮 ｜ 格式工具条（窄宽时横向滚动，不换行）｜ 尾部主操作 */
.wd-doc-toolbar-tools { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; margin-left: 2px; padding-left: 6px; border-left: 1px solid var(--wd-border-soft); }
.wd-doc-toolbar-tools:empty { display: none; }
.wd-doc-toolbar .wd-doc-toolbar-tools > .wd-rich-toolbar { flex: 1 1 auto; min-width: 0; flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; padding: 0; border: 0; border-radius: 0; background: transparent; gap: 3px; }
.wd-doc-toolbar .wd-doc-toolbar-tools > .wd-rich-toolbar::-webkit-scrollbar { display: none; }
/* 「AI 辅助」保留 ✦ + 文字；只有中栏很窄时才退回纯图标 */
/* 中栏过窄时（如 ② 三栏并排）优雅退化为两行：顶行保留纸签 / 历史 / 主操作，格式工具条整行落到第二行，避免半截工具被裁掉 */
.wd-editor, .wd-body-center, .wd-org-board-rich { container-type: inline-size; }
@container (max-width: 640px) {
  .wd-doc-toolbar { flex-wrap: wrap; row-gap: 6px; }
  .wd-doc-toolbar-tools { order: 9; flex: 1 1 100%; margin-left: 0; padding-left: 0; border-left: 0; }
}


/* academic objects: cross references & figures */
.wd-rd-xref { display: inline; padding: 1px 5px; margin: 0 1px; border-radius: var(--wd-r-xs); background: var(--wd-accent-soft); color: var(--wd-accent); font-size: .9em; white-space: nowrap; border-bottom: 1px dotted var(--wd-accent); }
.wd-rich-pm { counter-reset: wd-fig 0 wd-tbl 0; }
.wd-rd-figure { counter-increment: wd-fig; margin: 12px 0; padding: 16px 14px; border: 1px dashed var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg1); text-align: center; }
.wd-rd-figure figcaption { font-size: 13px; line-height: 1.6; color: var(--wd-text2); cursor: text; }
.wd-rd-figure .wd-fig-num::before { content: "图 " counter(wd-fig); font-weight: 600; color: var(--wd-text); }
.wd-rd-figure.ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-note-richdoc .wd-rd-figure { margin: 10px 0; }


.wd-rich-ref-pop { width: 360px; max-width: calc(100vw - 16px); max-height: min(70vh, 520px); overflow-y: auto; padding: 6px; }
.wd-rich-ref-pop .wd-rich-cite-head { padding: 7px 8px 6px; }
.wd-rich-ref-pop, .wd-comment-cite-pop { display: flex; flex-direction: column; max-height: min(480px, calc(100vh - 16px)); overflow: hidden; width: 360px; }
.wd-rich-cite-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
.wd-rich-cite-search { display: block; width: calc(100% - 16px); margin: 0 8px 6px; height: 28px; padding: 0 8px; border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: 12px; outline: none; }
.wd-rich-cite-search:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-rich-cite-list { max-height: 210px; overflow-y: auto; padding: 0 2px; }
.wd-rich-cite-item.wd-multi { flex-direction: row; align-items: center; gap: 8px; }
.wd-rich-cite-item.picked { background: var(--wd-accent-soft); }
.wd-rich-cite-check { flex: none; width: 14px; height: 14px; border-radius: var(--wd-r-xs); border: 1px solid var(--wd-border); display: inline-flex; align-items: center; justify-content: center; color: var(--wd-on-accent); background: var(--wd-bg); }
.wd-rich-cite-check.on { background: var(--wd-accent); border-color: var(--wd-accent); }
.wd-rich-cite-check .wd-ic svg { width: 100%; height: 100%; }
.wd-rich-cite-txt { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
.wd-rich-cite-txt .t { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-rich-cite-txt .s { font-size: 11px; color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-rich-cite-morefaint { padding: 4px 8px; font-size: 11px; color: var(--wd-text3); }
.wd-rich-cite-foot { flex: none; display: flex; align-items: center; gap: 8px; padding: 7px 8px; border-top: 1px solid var(--wd-border-soft); background: var(--wd-panel); }
.wd-rich-cite-count { font-size: 11px; color: var(--wd-text3); }
.wd-rich-cite-section { padding: 6px 8px 3px; font-size: 11px; font-weight: 600; letter-spacing: .04em; color: var(--wd-text3); }
.wd-rich-cite-sep { height: 1px; margin: 6px 4px; background: var(--wd-border-soft); }
.wd-rich-cite-empty { padding: 8px 10px; font-size: 12px; color: var(--wd-text3); }
.wd-rich-ref-pop .wd-rd-cite, .wd-rich-ref-pop .wd-rd-xref { cursor: default; }

/* 表格操作菜单 */
.wd-table-menu { position: fixed; z-index: 10086; min-width: 148px; padding: 5px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-panel); box-shadow: var(--wd-shadow-menu); display: flex; flex-direction: column; gap: 1px; }
.wd-table-menu-item { border: 0; background: transparent; text-align: left; padding: 6px 10px; border-radius: var(--wd-r-sm); font: inherit; font-size: 12px; color: var(--wd-text); cursor: pointer; white-space: nowrap; }
.wd-table-menu-item:hover { background: var(--wd-hover); }
.wd-table-menu-item.is-danger { color: var(--wd-error); }
.wd-table-menu-sep { height: 1px; margin: 4px 4px; background: var(--wd-border-soft); }
.wd-rich-tool-menu { position: fixed; z-index: 10086; min-width: 188px; max-width: 260px; padding: 5px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-panel); box-shadow: var(--wd-shadow-menu); display: flex; flex-direction: column; gap: 1px; }
.wd-rich-tool-menu-heading { padding: 5px 9px 3px; font-size: 11px; color: var(--wd-text3); }
.wd-rich-tool-menu-item { display: flex; flex-direction: column; gap: 1px; width: 100%; border: 0; background: transparent; text-align: left; padding: 6px 9px; border-radius: var(--wd-r-sm); font: inherit; font-size: 12px; color: var(--wd-text); cursor: pointer; white-space: nowrap; }
.wd-rich-tool-menu-item:hover, .wd-rich-tool-menu-item:focus-visible { background: var(--wd-hover); outline: none; }
.wd-rich-tool-menu-label { font-size: 12px; line-height: 1.35; }
.wd-rich-tool-menu-desc { font-size: 11px; line-height: 1.35; color: var(--wd-text3); white-space: normal; }
.wd-rich-tool-menu-item.is-danger { color: var(--wd-error); }
.wd-rich-tool-menu-item.is-danger .wd-rich-tool-menu-desc { color: inherit; opacity: .8; }
.wd-rich-tool-menu-sep { height: 1px; margin: 4px 4px; background: var(--wd-border-soft); }

/* 写作右栏：统一的信息层级（稳定头部 / 分段页签 / 轻量分区，不再堆大卡片） */
.wd-side-head { padding: 11px 12px 8px; gap: 8px; }
.wd-side-head .wd-mat-title, .wd-side-head .wd-pane-title { font-size: 13px; font-weight: 650; color: var(--wd-text); letter-spacing: .1px; }
.wd-scope-chip { flex: none; display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: 11px; font-weight: 600; letter-spacing: .2px; white-space: nowrap; }
.wd-side-context { min-width: 0; padding-left: 8px; border-left: 1px solid var(--wd-border-soft); font-size: 12px; font-weight: 400; color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-materials .wd-mat-tabs { margin: 0 10px 8px; height: 32px; padding: 2px; gap: 2px; }
.wd-materials .wd-mat-tab { height: 28px; font-size: 12px; gap: 4px; }
.wd-materials .wd-mat-tab.on { background: var(--wd-panel); box-shadow: var(--wd-shadow-seg), 0 0 0 1px var(--wd-border-soft); }
.wd-materials .wd-mat-tab-n { background: transparent; color: var(--wd-text3); }
.wd-materials .wd-mat-tab-n.is-warn { background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-materials .wd-mat-tab.on .wd-mat-tab-n { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-materials .wd-mat-tab.on .wd-mat-tab-n.is-warn { background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-mat-head .wd-mat-action, .wd-linkbtn.wd-mat-action { flex: none; font-size: 12px; color: var(--wd-accent); }
.wd-mat-searchrow { padding: 0 10px 10px; }
.wd-mat-search { height: 30px; background: var(--wd-panel); }
.wd-mat-body { padding: 4px 10px 16px; }
.wd-comments-empty { margin: 6px 0; padding: 13px 12px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-panel); }
.wd-comments-empty-t { margin-bottom: 3px; font-size: 13px; font-weight: 600; color: var(--wd-text); }
.wd-comments-empty-d { font-size: 12px; line-height: 1.6; color: var(--wd-text3); }
.wd-comments-empty-act { margin-top: 10px; }
.wd-comments-actionrow { padding: 1px 2px 8px; }
.wd-comments-actionrow .grow { flex: 1; }
.wd-side-actionrow { display: flex; align-items: center; gap: 6px; padding: 0 1px 2px; }
.wd-side-actionmeta { font-size: 12px; color: var(--wd-text3); }
.wd-body-checks > .wd-pane-body.wd-side-body { padding: 3px 12px 18px; gap: 14px; }
.wd-side-summary { display: flex; flex-direction: column; gap: 6px; padding-top: 1px; }
.wd-side-summary-top { display: flex; align-items: baseline; gap: 8px; }
.wd-side-stat { font-size: 12px; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-side-stat b { font-size: 17px; font-weight: 650; color: var(--wd-text); }
.wd-side-stat-muted { font-size: 12px; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-side-progress { height: 4px; margin: 0; }
.wd-side-section { display: flex; flex-direction: column; gap: 5px; }
.wd-side-section-h { display: flex; align-items: center; gap: 5px; min-height: 20px; font-size: 11px; font-weight: 600; letter-spacing: .03em; color: var(--wd-text3); }
.wd-side-section-h.is-warn { color: var(--wd-warn); }
.wd-side-count { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 5px; border-radius: 999px; background: var(--wd-warn-soft); font-size: 11px; font-variant-numeric: tabular-nums; }
.wd-side-hint { font-size: 11px; font-weight: 400; color: var(--wd-text3); opacity: .75; }
.wd-side-issues-list { display: flex; flex-direction: column; padding-left: 8px; border-left: 2px solid var(--wd-warn-soft); }
.wd-side-issue { padding: 2px 0; font-size: 12px; line-height: 1.55; color: var(--wd-text2); overflow-wrap: anywhere; }
.wd-side-ok { display: flex; align-items: flex-start; gap: 6px; padding: 7px 9px; border-radius: var(--wd-r-sm); background: color-mix(in srgb, var(--wd-ok-soft) 55%, transparent); border: 1px solid color-mix(in srgb, var(--wd-ok) 18%, transparent); font-size: 12px; line-height: 1.5; color: var(--wd-text2); }
.wd-side-ok svg { flex: none; margin-top: 2px; color: var(--wd-ok); opacity: .9; }
.wd-side-list { display: flex; flex-direction: column; gap: 2px; }
/* 各节状态行：两行式——主行只放编号 + 标题（标题不再被字数和状态挤到截断），次行放状态与字数 */
.wd-side-list .wd-body-stat-row { flex-direction: column; align-items: stretch; gap: 2px; padding: 6px 8px; border-radius: var(--wd-r-sm); color: var(--wd-text2); }
.wd-side-list .wd-body-stat-top { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.wd-side-list .wd-body-stat-row .wd-node-num { flex: none; margin-right: 0; font-size: 11px; }
.wd-side-list .wd-body-stat-row .wd-body-nav-t { flex: 1 1 auto; min-width: 0; color: var(--wd-text); font-weight: 500; line-height: 1.45; white-space: normal; overflow: visible; text-overflow: clip; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.wd-side-list .wd-body-stat-meta { display: flex; align-items: center; gap: 5px; min-height: 16px; font-size: 11px; color: var(--wd-text3); }
.wd-side-list .wd-body-stat-row .wd-body-stat-s { min-width: 0; font-size: 11px; color: var(--wd-text3); }
.wd-side-list .wd-body-stat-row .wd-body-stat-w { flex: none; margin-left: auto; min-width: 0; text-align: right; font-size: 11px; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-side-list .wd-body-stat-row.on { background: var(--wd-accent-soft); box-shadow: inset 2px 0 0 var(--wd-accent); }
.wd-side-list .wd-body-stat-row.on .wd-body-nav-t { font-weight: 600; }

/* 学术公式与图片图题 */
.wd-rd-math { display: inline; padding: 0 1px; border-radius: var(--wd-r-xs); }
.wd-rd-math .katex { font-size: 1.04em; }
.wd-rd-mathblock { margin: 12px 0; padding: 10px 8px; text-align: center; overflow-x: auto; border-radius: var(--wd-r-sm); background: color-mix(in srgb, var(--wd-bg1) 72%, transparent); }
.wd-rd-mathblock .katex-display { margin: 0; }
.wd-rd-tablecap { counter-increment: wd-tbl; margin: 14px 0 6px; text-align: center; font-size: 13px; line-height: 1.6; font-weight: 600; color: var(--wd-text); cursor: text; }
.wd-rd-tablecap .wd-tbl-num::before { content: "表 " counter(wd-tbl); }
.wd-rd-tablecap.ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 2px; border-radius: var(--wd-r-xs); }
/* 题注占位与可编辑提示 */
.wd-caption-text, .wd-caption-ph { cursor: text; }
.wd-caption-ph { color: var(--wd-text3); font-weight: 400; }
.wd-caption-text:hover, .wd-caption-ph:hover { text-decoration: underline dotted var(--wd-border); text-underline-offset: 3px; }
.wd-caption-host-editing { visibility: hidden !important; }
.wd-caption-editor { position: fixed; z-index: 10082; box-sizing: border-box; margin: 0; padding: 0 2px; text-align: center; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; outline: none; font-size: 13px; line-height: 1.6; color: var(--wd-text2); background: var(--wd-bg); box-shadow: 0 1px 0 var(--wd-accent), 0 0 0 2px var(--wd-accent-soft); border-radius: var(--wd-r-xs); }
.wd-caption-editor.is-table { color: var(--wd-text); font-weight: 600; }
.wd-caption-editor.is-figure { color: var(--wd-text2); font-weight: 400; }
.wd-caption-edit-prefix { font-weight: 600; color: var(--wd-text); white-space: pre; }
.wd-caption-edit-text { outline: none; white-space: pre-wrap; caret-color: var(--wd-accent); }
.wd-caption-edit-text.is-empty::before { content: attr(data-placeholder); color: var(--wd-text3); font-weight: 400; pointer-events: none; }
.wd-rd-figure-img { display: block; max-width: 100%; max-height: 520px; margin: 0 auto 10px; border-radius: var(--wd-r-sm); object-fit: contain; background: var(--wd-bg2); }
.wd-rd-figure-img.is-loading { display: block; width: 100%; height: 96px; visibility: hidden; }
.wd-rd-figure-img.is-missing { display: inline-block; min-width: 120px; min-height: 36px; padding: 8px 12px; color: var(--wd-text3); font-size: 12px; background: var(--wd-bg2); }
.wd-rd-figure[data-missing-image] figcaption::after { content: "（原图缺失）"; color: var(--wd-text3); }

/* 注释卡片（正文处弹出，替代右栏激活） */
.wd-comment-pop { position: fixed; z-index: 10085; display: flex; flex-direction: column; gap: 6px; width: 360px; max-width: calc(100vw - 20px); max-height: min(480px, calc(100vh - 20px)); overflow: hidden; padding: 10px; background: var(--wd-panel); background-color: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-pop-soft); backdrop-filter: blur(14px) saturate(1.1); -webkit-backdrop-filter: blur(14px) saturate(1.1); font-family: var(--wd-font-ui); font-size: 12px; line-height: 1.45; color: var(--wd-text); isolation: isolate; }
.wd-comment-pop-head { display: flex; align-items: center; gap: 6px; padding: 0 1px 1px; }
.wd-comment-pop-title { font-size: 11px; color: var(--wd-text3); }
.wd-comment-pop-x { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); cursor: pointer; }
.wd-comment-pop-x:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-comment-pop-quote { padding: 4px 8px; border-left: 2px solid var(--wd-comment-ring); border-radius: var(--wd-r-xs); background: var(--wd-bg1); font-size: 12px; color: var(--wd-text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-comment-pop-text { width: 100%; min-height: 84px; max-height: 220px; resize: vertical; padding: 7px 8px; border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: 13px; line-height: 1.55; outline: none; box-sizing: border-box; }
.wd-comment-pop-text:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-comment-pop-preview { padding: 4px 6px; border-radius: var(--wd-r-xs); background: var(--wd-bg1); font-size: 11px; color: var(--wd-text3); line-height: 1.5; word-break: break-word; }
.wd-comment-pop-foot { display: flex; align-items: center; gap: 8px; padding-top: 7px; border-top: 1px solid var(--wd-border-soft); }
.wd-comment-pop-pm { width: 100%; min-height: 96px; max-height: 240px; overflow-y: auto; box-sizing: border-box; padding: 7px 8px; border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); transition: var(--wd-t);; }
.wd-comment-pop-pm:focus-within { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-comment-pm { min-height: 80px; outline: none; font-size: 13px; line-height: 1.6; color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-comment-pm p { margin: 0 0 4px; }
.wd-comment-pm p:last-child { margin-bottom: 0; }
.wd-note-cite { display: inline; padding: 1px 4px; margin: 0 1px; border-radius: var(--wd-r-xs); background: var(--wd-accent-soft); color: var(--wd-accent); font-size: .94em; border-bottom: 1px dotted var(--wd-accent); cursor: pointer; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.wd-note-cite[data-form="ibid"] { background: var(--wd-comment-soft); color: var(--wd-comment); border-bottom-color: var(--wd-comment); }
.wd-note-cite:hover { filter: brightness(.97); }
.wd-note-cite.ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-comment-rendered { min-height: 0; padding: 5px 8px; cursor: pointer; white-space: pre-wrap; word-break: break-word; }
.wd-comment-rendered:hover { border-color: var(--wd-comment-ring); background: var(--wd-bg); }
.wd-comment-rendered.is-empty { color: var(--wd-text3); font-style: italic; }
.wd-comment-locator { display: flex; flex-direction: column; gap: 3px; padding: 6px 8px 2px; font-size: 11px; color: var(--wd-text3); }
.wd-comment-locator-in { width: 100%; box-sizing: border-box; height: 28px; padding: 0 8px; border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: 12px; outline: none; }
.wd-comment-locator-in:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }

/* 编辑器内查找 / 替换条 */
.wd-findbar { position: sticky; top: 0; z-index: 20; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin: 0 0 8px; padding: 5px 6px; background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); box-shadow: var(--wd-shadow-2); }
.wd-find-input { flex: 0 1 138px; min-width: 90px; height: 24px; padding: 0 7px; border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: 12px; outline: none; }
.wd-find-input:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-find-count { min-width: 42px; text-align: center; font-size: 11px; color: var(--wd-text3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.wd-find-sep { width: 1px; height: 16px; margin: 0 2px; background: var(--wd-border-soft); }
.wd-find-btn { display: inline-flex; align-items: center; justify-content: center; height: 24px; padding: 0 7px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: 12px; line-height: 1; cursor: pointer; white-space: nowrap; }
.wd-find-btn:hover:not(:disabled) { background: var(--wd-hover); }
.wd-find-btn:disabled { opacity: .4; cursor: default; }
.wd-find-icon { width: 24px; padding: 0; }
.wd-find-hit { background: var(--wd-find-bg); border-radius: var(--wd-r-xs); }
.wd-find-hit.is-active { background: var(--wd-accent); color: var(--wd-on-accent); }
/* 夹注编辑：前后文字输入 + 拖放定位光标 */
.wd-rich-cite-extra { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 7px 8px 4px; }
.wd-rich-cite-extra label { display: flex; flex-direction: column; gap: 3px; font-size: 11px; color: var(--wd-text3); min-width: 0; }
.wd-rich-cite-extra .wd-rich-cite-locator-field { grid-column: 1 / -1; }
.wd-rich-cite-preview-wrap { margin: 2px 8px 0; padding: 7px 9px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); }
.wd-rich-cite-preview-label { font-size: 11px; color: var(--wd-text3); margin-bottom: 3px; }
.wd-rich-cite-preview { font-size: 13px; line-height: 1.6; color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-rich-cite-preview.is-empty { color: var(--wd-text3); font-size: 12px; }
.wd-rich-cite-hint { margin-top: 4px; font-size: 11px; line-height: 1.5; color: var(--wd-text3); }
.wd-rich-ref-pop { width: 360px; max-height: 470px; }
.wd-rich-cite-textin { width: 100%; height: 26px; padding: 0 6px; border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: 12px; outline: none; }
.wd-rich-cite-textin:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-drop-caret { position: fixed; z-index: 10087; width: 2px; background: var(--wd-accent); border-radius: var(--wd-r-xs); pointer-events: none; box-shadow: 0 0 0 1px color-mix(in srgb, var(--wd-accent) 15%, transparent); animation: wd-drop-blink .9s steps(1,end) infinite; }
@keyframes wd-drop-blink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0; } }
.wd-drop-hint { position: fixed; z-index: 10088; padding: 3px 8px; border-radius: var(--wd-r-sm); background: var(--wd-tip-bg); color: var(--wd-tip-fg); font-size: 11px; line-height: 1.45; white-space: nowrap; pointer-events: none; box-shadow: 0 2px 8px color-mix(in srgb, var(--wd-tip-bg) 22%, transparent); }
.wd-rich-pm.is-material-drop { border-radius: var(--wd-r-sm); box-shadow: 0 0 0 2px var(--wd-accent-ring); background: color-mix(in srgb, var(--wd-accent) 3%, transparent); }
.wd-rich-pm.is-material-just-dropped { animation: wd-material-drop-pulse .72s ease-out; }
@keyframes wd-material-drop-pulse { 0% { box-shadow: 0 0 0 3px var(--wd-accent-ring); } 100% { box-shadow: 0 0 0 0 transparent; } }
.wd-rich-pm .wd-rd-cite.is-cite-drop { outline: 2px solid var(--wd-accent); outline-offset: 1px; background: var(--wd-accent-soft); }

/* ── ② 大纲中栏：与章节 / 全文一致的外框 + 规划稿富文本 + 行内笔记链接 ── */
.wd-org-board-rich { overflow: hidden; }
.wd-plan-chrome { flex: none; display: flex; flex-direction: column; gap: 0; padding: 6px 10px; border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg); }
.wd-plan-chrome .wd-plan-toolbar { padding: 0 1px; }
.wd-plan-rich-toolbar.wd-rich-toolbar { padding: 0; }
.wd-rich-note-label { display: inline-flex; align-items: center; gap: 3px; }
.wd-rich-note-label .wd-ic { display: inline-flex; color: var(--wd-accent); }
.wd-rich-primary.wd-rich-note-btn { color: var(--wd-text); }
.wd-org-board-rich .wd-plan-scroll { flex: 1 1 0; min-height: 0; overflow-y: auto; }
.wd-org-board-rich .wd-board-head { padding: 12px 24px 4px; }
.wd-org-board-rich .wd-board-title-input { height: 32px; max-width: min(460px, calc(100% - 88px)); margin: -2px 0 -2px -6px; padding: 2px 6px; font-size: 17px; font-weight: 700; line-height: 1.45; }
.wd-org-board-rich .wd-plan-paper { flex: none; max-width: none; overflow: visible; padding: 0 24px 28px; }
.wd-org-board-rich .wd-plan-foot { flex: none; padding: 5px 12px 7px; border-top: 1px solid var(--wd-border-soft); border-radius: 0 0 var(--wd-r-lg) var(--wd-r-lg); background: var(--wd-bg); }
.wd-plan-foot-note { font-size: 12px; color: var(--wd-text3); white-space: nowrap; }
.wd-plan-foot .wd-draft-words { font-size: 12px; }
.wd-plan-setting-btn { position: relative; }
.wd-plan-setting-btn.has-value { color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-plan-setting-btn.has-value:hover { color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-plan-setdot { display: none; position: absolute; top: 3px; right: 3px; width: 5px; height: 5px; border-radius: 50%; background: var(--wd-accent); }
.wd-plan-setting-btn.has-value .wd-plan-setdot { display: inline-block; }
.wd-plan-goto-btn { white-space: nowrap; }
.wd-plan-setpop { gap: 7px; }
.wd-plan-setpop-head { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.wd-plan-setpop-target { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--wd-text3); }
.wd-plan-setpop .wd-plan-field.wide { flex: none; }
.wd-plan-setpop .wd-plan-field.narrow { flex: none; width: 132px; }
.wd-plan-setpop .wd-textarea { width: 100%; min-height: 68px; box-sizing: border-box; resize: vertical; font-size: 13px; line-height: 1.6; }
.wd-plan-setpop .wd-input { width: 100%; box-sizing: border-box; height: 30px; font-size: 13px; }

/* 规划小节：富文本宿主 */
.wd-plan-rich-host { position: relative; margin-top: 5px; border-radius: var(--wd-r-sm); transition: var(--wd-t);; }
.wd-plan-rich-host.is-note-over { background: color-mix(in srgb, var(--wd-accent) 5%, transparent); box-shadow: 0 0 0 2px var(--wd-accent-ring, color-mix(in srgb, var(--wd-accent) 24%, transparent)); }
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
.wd-plan-rich-mount .wd-rich-pm code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .92em; background: var(--wd-bg2); border-radius: var(--wd-r-xs); padding: 1px 4px; }
.wd-plan-rich-mount .wd-rich-pm a { color: var(--wd-accent); text-decoration: underline; text-underline-offset: 2px; }
.wd-plan-rich-mount .wd-rich-pm hr { border: 0; border-top: 1px solid var(--wd-border-soft); margin: .9em 0; }
.wd-plan-rich-mount .wd-rich-pm table { width: 100%; border-collapse: collapse; margin: 0 0 .6em; font-size: .95em; }
.wd-plan-rich-mount .wd-rich-pm td, .wd-plan-rich-mount .wd-rich-pm th { border: 1px solid var(--wd-border); padding: 4px 8px; vertical-align: top; }
.wd-plan-rich-mount .wd-rich-pm th { background: var(--wd-bg1); font-weight: 600; }
.wd-plan-rich-mount .wd-rich-pm ::selection { background: var(--wd-accent-ring); }

/* 行内笔记链接：正文同色 + 强调色下划线 + 行内浅底，区别于普通文字，又不是灰色辅助信息 */
.wd-plan-rich-mount .wd-rd-note,
.wd-plan-static .wd-rd-note {
  display: inline; padding: 0 2px; border-radius: var(--wd-r-xs);
  color: var(--wd-text); font-weight: 500; text-decoration-line: underline; text-decoration-style: solid;
  text-decoration-color: color-mix(in srgb, var(--wd-accent) 50%, transparent); text-decoration-thickness: 1.5px; text-underline-offset: 3px; text-decoration-skip-ink: auto;
  background: color-mix(in srgb, var(--wd-accent) 5%, transparent); cursor: pointer;
  box-decoration-break: clone; -webkit-box-decoration-break: clone;
  transition: var(--wd-t);;
}
.wd-plan-rich-mount .wd-rd-note::before,
.wd-plan-static .wd-rd-note::before {
  content: ''; display: inline-block; width: 5px; height: 5px; margin: 0 4px 1px 1px; border-radius: 50%;
  background: var(--wd-accent); opacity: .62; vertical-align: middle;
}
.wd-plan-rich-mount .wd-rd-note:hover,
.wd-plan-static .wd-rd-note:hover { color: var(--wd-accent); background: var(--wd-accent-soft); text-decoration-color: var(--wd-accent); }
.wd-plan-rich-host .wd-rd-note.is-dragging { opacity: .55; }
.wd-plan-rich-mount .wd-rd-note:hover::before, .wd-plan-static .wd-rd-note:hover::before { opacity: 1; }
.wd-plan-rich-mount .wd-rich-pm .ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; border-radius: var(--wd-r-xs); }

/* ③ 章节右栏的规划页：更紧凑的字号，保留同一套富文本与行内笔记链接 */
.wd-mat-planpaper .wd-plan-rich-host { margin-top: 3px; }
.wd-mat-planpaper .wd-plan-rich-mount .wd-rich-pm,
.wd-mat-planpaper .wd-plan-static { font-size: 13px; line-height: 1.75; }
.wd-mat-planpaper .wd-plan-rich-mount { min-height: 26px; }
.wd-plan-sec.is-active > .wd-plan-sec-head .wd-plan-sec-title { color: var(--wd-text); }
.wd-plan-sec-head-acts { flex: none; display: inline-flex; align-items: center; gap: 4px; }
.wd-plan-sec-head-acts .wd-plan-addbtn { width: 22px; height: 22px; opacity: .55; }
.wd-plan-sec:hover .wd-plan-sec-head-acts .wd-plan-addbtn, .wd-plan-sec-head-acts .wd-plan-addbtn:focus-visible { opacity: 1; }
@media (max-width: 900px) {
  .wd-org-board-rich .wd-board-head, .wd-org-board-rich .wd-plan-paper { padding-left: 16px; padding-right: 16px; }
}
/* —— A6 ② 行内笔记链接：紫藤左竖线 + 纸底 + 圆角（归入批注层，不再像「被选中的文字」） —— */
.wd-plan-rich-mount .wd-rd-note,
.wd-plan-static .wd-rd-note {
  display: inline; padding: 1px 6px 1px 7px; border-radius: 0 var(--wd-r-xs) var(--wd-r-xs) 0;
  color: var(--wd-text); font-weight: 500; text-decoration: none;
  background: var(--wd-bg); box-shadow: inset 2px 0 0 var(--wd-comment);
  cursor: pointer; box-decoration-break: clone; -webkit-box-decoration-break: clone; transition: var(--wd-t);
}
.wd-plan-rich-mount .wd-rd-note::before,
.wd-plan-static .wd-rd-note::before {
  content: ''; display: inline-block; width: 5px; height: 5px; margin: 0 5px 1px 0; border-radius: 50%;
  background: var(--wd-comment); opacity: .85; vertical-align: middle;
}
.wd-plan-rich-mount .wd-rd-note:hover,
.wd-plan-static .wd-rd-note:hover { color: var(--wd-comment); background: var(--wd-comment-soft); }
/* —— ④ 全文纸面开头的文章 / 书籍标题（= 项目名称，可就地修改，与顶栏同一数据源） —— */
.wd-book-head { padding: 10px 0 26px; text-align: center; }
/* 选择器带 .wd-app 前缀：压过「.wd-app button { font: inherit }」（否则书名会退回继承的 16px 正文字号） */
.wd-app .wd-book-title { display: inline-block; max-width: 100%; margin: 0; padding: 4px 10px; border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text); font-family: var(--wd-font-body); font-size: 26px; font-weight: 650; line-height: 1.4; letter-spacing: .5px; text-align: center; white-space: normal; overflow-wrap: anywhere; cursor: text; }
.wd-app .wd-book-title:hover { background: var(--wd-hover); }
.wd-app .wd-book-title:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 2px; }
.wd-app .wd-book-title.wd-proj-title-edit { display: block; width: 100%; font-size: 26px; font-weight: 650; letter-spacing: .5px; text-align: center; }
.wd-book-subtitle { margin-top: 8px; font-family: var(--wd-font-body); font-size: 15px; line-height: 1.6; color: var(--wd-text2); }
/* ── 本机文字体检 + 术语表（第二批 #5） ── */
.wd-lint-head .wd-side-count.is-warn { color: var(--wd-warn); }
.wd-lint-hint { padding: 4px 2px; font-size: var(--wd-fs-pane); color: var(--wd-text2); line-height: 1.6; }
.wd-lint-list { display: flex; flex-direction: column; gap: 4px; }
.wd-app .wd-lint-row { display: flex; flex-direction: column; align-items: stretch; gap: 2px; width: 100%; padding: 6px 8px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-pane); line-height: 1.5; text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-app .wd-lint-row:hover { border-color: var(--wd-accent-ring); background: var(--wd-accent-soft); }
.wd-app .wd-lint-row:focus-visible { outline: 2px solid var(--wd-accent-ring); outline-offset: 1px; }
.wd-app .wd-lint-row.is-compact { padding: 5px 7px; }
.wd-lint-row-top { display: flex; align-items: center; gap: 5px; min-width: 0; }
.wd-lint-tag { flex: 0 0 auto; padding: 0 5px; border-radius: var(--wd-r-xs); font-size: var(--wd-fs-micro); line-height: 1.7; font-weight: 600; }
.wd-lint-tag.is-terminology { color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-lint-tag.is-punctuation { color: var(--wd-warn); background: color-mix(in srgb, var(--wd-warn) 14%, transparent); }
.wd-lint-tag.is-typo { color: var(--wd-comment); background: var(--wd-comment-soft); }
.wd-lint-chap { flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-lint-match { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--wd-text); }
.wd-lint-problem { color: var(--wd-text); overflow-wrap: anywhere; }
.wd-lint-suggest { color: var(--wd-text2); font-size: var(--wd-fs-pane); overflow-wrap: anywhere; }
.wd-lint-quote { color: var(--wd-text3, var(--wd-text2)); font-size: var(--wd-fs-micro); line-height: 1.5; overflow-wrap: anywhere; }
.wd-lint-more { display: flex; align-items: center; gap: 8px; margin-top: 5px; }
.wd-lint-more-hint { font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-lint-modal-inner { display: flex; flex-direction: column; min-height: 120px; }
.wd-lint-modal-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.wd-lint-modal-list { display: flex; flex-direction: column; gap: 6px; max-height: 52vh; overflow: auto; padding-right: 2px; }
.wd-lint-empty { padding: 22px 8px; text-align: center; font-size: var(--wd-fs-ui); color: var(--wd-text2); }
.wd-term-rows { display: flex; flex-direction: column; gap: 6px; max-height: 46vh; overflow: auto; padding-right: 2px; }
.wd-term-row { display: flex; align-items: center; gap: 6px; }
.wd-term-row .wd-input { flex: 1 1 0; min-width: 0; font-size: var(--wd-fs-pane); }
.wd-term-row .wd-input[data-term-field="term"] { flex: 0 0 150px; font-weight: 600; }

/* ── 第三批 #6 写作节奏与统计 · 会话计时 · 统稿分批继续（01d 末尾追加） ── */
.wd-proj-rhythm { display: flex; align-items: center; gap: 4px; margin-top: 6px; font-size: 11.5px; color: var(--wd-text3); }
.wd-proj-rhythm .wd-ic { color: var(--wd-accent); opacity: .8; }
.wd-side-rhythm { display: flex; align-items: center; gap: 6px; width: 100%; margin: 0 0 8px; padding: 7px 9px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-sm); cursor: pointer; text-align: left; transition: var(--wd-t); }
.wd-side-rhythm:hover { border-color: var(--wd-accent-ring); background: var(--wd-accent-soft); color: var(--wd-text); }
.wd-side-rhythm .wd-ic { color: var(--wd-accent); opacity: .8; flex: none; }
.wd-side-rhythm-main { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-side-rhythm-go { font-size: 11.5px; color: var(--wd-text3); flex: none; }
.wd-session-timer { font-size: 11px; color: var(--wd-text3); white-space: nowrap; margin-right: 8px; }
.wd-session-timer:empty { display: none; }
.wd-ms-continue { margin-left: 8px; vertical-align: middle; }
.wd-ms-deferred { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 0; }
.wd-ws-modal { display: flex; flex-direction: column; gap: 4px; min-height: 120px; }
.wd-ws-summary { padding: 4px 0 2px; }
.wd-ws-today { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; font-size: 18px; color: var(--wd-text); }
.wd-ws-today b { font-weight: 650; }
.wd-ws-streak { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--wd-accent); background: var(--wd-accent-soft); border-radius: 999px; padding: 2px 9px; }
.wd-ws-streak.idle { color: var(--wd-text3); background: transparent; padding-left: 0; }
.wd-ws-sub { margin-top: 4px; font-size: 12px; color: var(--wd-text2); }
.wd-ws-sec { margin-top: 14px; }
.wd-ws-sec-h { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: 12.5px; color: var(--wd-text); margin-bottom: 6px; }
.wd-ws-sec-sub { font-size: 11.5px; color: var(--wd-text3); }
.wd-ws-bars { display: flex; align-items: flex-end; gap: 3px; height: 118px; padding: 6px 2px 0; border-bottom: 1px solid var(--wd-border-soft); }
.wd-ws-barcol { flex: 1 1 0; height: 100%; display: flex; align-items: flex-end; min-width: 0; }
.wd-ws-bar { width: 100%; border-radius: 3px 3px 1px 1px; background: transparent; }
.wd-ws-barcol.has .wd-ws-bar { background: color-mix(in srgb, var(--wd-accent) 55%, transparent); }
.wd-ws-barcol.is-today.has .wd-ws-bar { background: var(--wd-accent); }
.wd-ws-barcol.is-today { background: color-mix(in srgb, var(--wd-accent) 7%, transparent); border-radius: 3px 3px 0 0; }
.wd-ws-axis { display: flex; justify-content: space-between; margin-top: 4px; font-size: 11px; color: var(--wd-text3); }
.wd-ws-chlist { display: flex; flex-direction: column; gap: 4px; max-height: 190px; overflow: auto; padding-right: 2px; }
.wd-ws-chrow { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--wd-text2); min-height: 22px; }
.wd-ws-chrow.is-empty { color: var(--wd-text3); }
.wd-ws-chtitle { flex: 0 0 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-ws-chtrack { flex: 1 1 0; height: 8px; border-radius: 999px; background: var(--wd-bg-soft); overflow: hidden; }
.wd-ws-chtrack > i { display: block; height: 100%; border-radius: inherit; background: color-mix(in srgb, var(--wd-accent) 62%, transparent); }
.wd-ws-chnum { flex: 0 0 56px; text-align: right; font-variant-numeric: tabular-nums; color: var(--wd-text3); }
.wd-ws-slots { display: flex; flex-direction: column; gap: 6px; }
.wd-ws-slot { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--wd-text2); }
.wd-ws-slot-label { flex: 0 0 150px; }
.wd-ws-slot.is-best .wd-ws-slot-label { color: var(--wd-accent); font-weight: 600; }
.wd-ws-slot-track { flex: 1 1 0; height: 9px; border-radius: 999px; background: var(--wd-bg-soft); overflow: hidden; }
.wd-ws-slot-track > i { display: block; height: 100%; border-radius: inherit; background: color-mix(in srgb, var(--wd-accent) 45%, transparent); }
.wd-ws-slot.is-best .wd-ws-slot-track > i { background: var(--wd-accent); }
.wd-ws-slot-num { flex: 0 0 60px; text-align: right; font-variant-numeric: tabular-nums; color: var(--wd-text3); }
.wd-ws-empty { margin: 12px 0; padding: 10px 12px; border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-md); font-size: 12px; color: var(--wd-text2); }
.wd-ws-empty-inline { font-size: 12px; color: var(--wd-text3); }

/* ── 第三批 #7：专注模式 2.0（浮条 / 段落聚焦 / 真正全屏） ── */
.wd-focus-dock { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 45; display: flex; align-items: center; gap: 4px; padding: 5px 6px; border-radius: 999px; background: var(--wd-bg-elev, var(--wd-bg)); border: 1px solid var(--wd-border-soft); box-shadow: 0 6px 22px rgba(30, 24, 16, .14); opacity: .62; transition: opacity .18s ease; max-width: calc(100vw - 32px); }
.wd-focus-dock:hover, .wd-focus-dock:focus-within { opacity: 1; }
.wd-focus-chip { display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 10px; border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-sm, 12px); cursor: pointer; white-space: nowrap; }
.wd-focus-chip:hover { background: var(--wd-bg-soft); color: var(--wd-text); }
.wd-focus-chip.on { color: var(--wd-accent, var(--wd-text)); background: var(--wd-accent-ring, var(--wd-bg-soft)); border-color: var(--wd-border-soft); }
.wd-focus-chip .wd-ic { opacity: .7; flex: 0 0 auto; }
.wd-focus-chip.on .wd-ic { opacity: 1; }
.wd-rich-pm > .wd-focus-dim { opacity: .3; transition: opacity .18s ease; }
.wd-rich-pm > .wd-focus-dim:hover { opacity: .78; }
.wd-app.is-focus-full .wd-topbar { display: none; }
.wd-app.is-focus-full .wd-center { padding-top: 14px; }
.wd-app.is-focus .wd-session-timer { opacity: .5; }
.wd-app:fullscreen { background: var(--wd-bg, #fbf8f2); }
.wd-app:fullscreen .wd-topbar { display: none; }
@media (prefers-reduced-motion: reduce) { .wd-focus-dock, .wd-rich-pm > .wd-focus-dim, .wd-focus-chip { transition: none; } }

/* ── 第三批 #3：右栏 AI 对话抽屉 ── */
.wd-mat-body.is-ai { padding: 0; overflow: hidden; display: flex; flex-direction: column; }
.wd-ai-chat { display: flex; flex-direction: column; min-height: 0; flex: 1; width: 100%; }
.wd-ai-modes { display: flex; gap: 4px; padding: 8px 10px 6px; border-bottom: 1px solid var(--wd-border-soft); flex: 0 0 auto; }
.wd-ai-mode { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 28px; border: 1px solid transparent; border-radius: var(--wd-r-sm, 7px); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-sm, 12px); cursor: pointer; }
.wd-ai-mode:hover { background: var(--wd-bg-soft); color: var(--wd-text); }
.wd-ai-mode.on { background: var(--wd-accent-ring, var(--wd-bg-soft)); border-color: var(--wd-border-soft); color: var(--wd-accent, var(--wd-text)); font-weight: 600; }
.wd-ai-context { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 7px 10px 8px; border-bottom: 1px solid var(--wd-border-soft); flex: 0 0 auto; font-size: 11px; color: var(--wd-text3); }
.wd-ai-context.is-notes { display: flex; align-items: flex-start; gap: 6px; line-height: 1.5; }
.wd-ai-context.is-notes .wd-ai-context-label { padding-top: 1px; }
.wd-ai-context-label { color: var(--wd-text3); margin-right: 2px; white-space: nowrap; }
.wd-ai-chip { display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 7px; border: 1px solid var(--wd-border-soft); border-radius: 999px; background: transparent; color: var(--wd-text3); font: inherit; font-size: 11px; cursor: pointer; opacity: .62; }
.wd-ai-chip:hover:not(:disabled) { border-color: var(--wd-text3); color: var(--wd-text2); }
.wd-ai-chip.on { opacity: 1; background: var(--wd-accent-ring, var(--wd-bg-soft)); color: var(--wd-text); }
.wd-ai-chip:disabled { cursor: not-allowed; opacity: .35; }
.wd-ai-chip-n { font-size: 10px; color: var(--wd-text3); }
.wd-ai-list { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 10px 12px; display: flex; flex-direction: column; gap: 10px; }
.wd-ai-empty { padding: 8px 2px 4px; color: var(--wd-text2); }
.wd-ai-empty-t { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: var(--wd-text); margin-bottom: 6px; }
.wd-ai-empty-s { font-size: 12px; line-height: 1.65; color: var(--wd-text2); margin-bottom: 10px; }
.wd-ai-quicks { display: flex; flex-direction: column; gap: 6px; }
.wd-ai-quick { text-align: left; padding: 6px 9px; border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-md); background: transparent; color: var(--wd-text2); font: inherit; font-size: 12px; line-height: 1.45; cursor: pointer; }
.wd-ai-quick:hover { border-style: solid; background: var(--wd-bg-soft); color: var(--wd-text); }
.wd-ai-msg { display: flex; flex-direction: column; gap: 6px; max-width: 100%; }
.wd-ai-msg.is-user { align-self: flex-end; max-width: 88%; background: var(--wd-bg-soft); border: 1px solid var(--wd-border-soft); border-radius: 12px 12px 4px 12px; padding: 7px 10px; }
.wd-ai-msg.is-assistant { align-self: stretch; }
.wd-ai-msg .wd-ai-text { font-size: 13px; line-height: 1.72; color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-ai-msg.is-assistant .wd-ai-text { padding: 8px 10px; border-radius: var(--wd-r-md); background: var(--wd-bg-soft); border: 1px solid var(--wd-border-soft); }
.wd-ai-msg.is-assistant .wd-ai-text.is-waiting { color: var(--wd-text3); }
.wd-ai-msg.is-assistant .wd-ai-text.is-waiting:empty::before { content: '正在思考…'; }
.wd-ai-msg.is-error .wd-ai-text { border-color: var(--wd-error); }
.wd-ai-err { display: flex; align-items: flex-start; gap: 5px; font-size: 12px; line-height: 1.5; color: var(--wd-error); }
.wd-ai-err-bar { padding: 6px 12px; border-top: 1px solid var(--wd-border-soft); }
.wd-ai-cite { display: inline; padding: 0 2px; margin: 0 1px; border: 0; border-radius: 3px; background: var(--wd-accent-ring, var(--wd-bg-soft)); color: var(--wd-accent, #3b6ea5); font: inherit; font-size: 11px; font-weight: 600; vertical-align: 1px; cursor: pointer; }
.wd-ai-cite:hover { text-decoration: underline; }
.wd-ai-sources { display: flex; flex-direction: column; gap: 3px; padding: 6px 8px; border-radius: var(--wd-r-md); background: var(--wd-bg); border: 1px solid var(--wd-border-soft); }
.wd-ai-sources-head { display: flex; align-items: center; gap: 4px; font-size: 11px; color: var(--wd-text3); margin-bottom: 1px; }
.wd-ai-source { display: flex; align-items: baseline; gap: 5px; text-align: left; padding: 2px 3px; border: 0; border-radius: 4px; background: transparent; color: var(--wd-text2); font: inherit; font-size: 12px; line-height: 1.45; cursor: pointer; }
.wd-ai-source:hover { background: var(--wd-bg-soft); color: var(--wd-text); }
.wd-ai-source-n { flex: 0 0 auto; font-size: 11px; color: var(--wd-accent, #3b6ea5); font-variant-numeric: tabular-nums; }
.wd-ai-source-t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-ai-sug-list { display: flex; flex-direction: column; gap: 8px; }
.wd-ai-suggest { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); padding: 8px 9px; display: flex; flex-direction: column; gap: 4px; }
.wd-ai-sug-head { display: flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 600; color: var(--wd-accent, var(--wd-text)); }
.wd-ai-sug-reason { font-weight: 400; color: var(--wd-text2); margin-left: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-ai-sug-orig { font-size: 12px; line-height: 1.55; color: var(--wd-text3); text-decoration: line-through; text-decoration-color: var(--wd-border-soft); white-space: pre-wrap; word-break: break-word; padding: 4px 6px; border-radius: 4px; background: var(--wd-bg-soft); }
.wd-ai-sug-arrow { font-size: 11px; color: var(--wd-text3); text-align: center; line-height: 1; }
.wd-ai-sug-rev { font-size: 12.5px; line-height: 1.6; color: var(--wd-text); white-space: pre-wrap; word-break: break-word; padding: 5px 7px; border-radius: 4px; background: var(--wd-accent-ring, var(--wd-bg-soft)); }
.wd-ai-sug-foot { display: flex; justify-content: flex-end; margin-top: 2px; }
.wd-ai-composer { flex: 0 0 auto; padding: 8px 10px 10px; border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg); display: flex; flex-direction: column; gap: 6px; }
.wd-ai-input { width: 100%; box-sizing: border-box; resize: none; min-height: 46px; max-height: 140px; padding: 7px 9px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg-soft); color: var(--wd-text); font: inherit; font-size: 13px; line-height: 1.5; outline: none; }
.wd-ai-input:focus { border-color: var(--wd-accent, var(--wd-text3)); box-shadow: 0 0 0 2px var(--wd-accent-ring, transparent); }
.wd-ai-composer-foot { display: flex; align-items: center; gap: 4px; }
.wd-ai-hint { font-size: 11px; color: var(--wd-text3); }
.wd-ai-clear { width: 24px; height: 24px; }
.wd-ai-send { display: inline-flex; align-items: center; gap: 4px; }
@media (prefers-reduced-motion: reduce) { .wd-ai-mode, .wd-ai-chip, .wd-ai-quick, .wd-ai-source { transition: none; } }
`


    /* 样式表按区域拆成 4 个源文件（01a–01d），按上面的顺序直接拼接；顺序即 CSS 级联顺序。 */
    const STYLE_SHEET = [STYLE_SHEET_PART_1, STYLE_SHEET_PART_2, STYLE_SHEET_PART_3, STYLE_SHEET_PART_4].join('')

