    /* ───────────────────────── 样式表 · 纸面 / 四段流程 / 大纲重设计 / 主旨简报 / 富文本编辑器 / 学术对象 / 注释 / 查找替换 ───────────────────────── */
    const STYLE_SHEET_PART_4 = `
/* ── 纸面：③ 章节页中间只留正文写作编辑窗口（19q-paper-flow.js） ──
 * 与 ④ 全稿同构：滚动在纸外的 .wd-paper-scroll 上（滚动条位于纸张外侧最右），纸卡随内容增高、至少占满一屏。 */
.wd-paper-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: var(--wd-s-2) var(--wd-s-u14) var(--wd-s-6); }
.wd-paper { position: relative; flex: none; min-height: 100%; box-sizing: border-box; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; display: flex; flex-direction: column; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); overflow: clip; background: var(--wd-bg); box-shadow: var(--wd-shadow-paper); transition: var(--wd-t);; }
/* ③ 纸面底部「下一节预告」：吸在滚动视口底边（纸面最下方时落回纸底），不随正文滚走；点击进入下一节 */
.wd-paper .wd-next-sec-preview { position: sticky; bottom: 0; z-index: 2; flex: none; display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-2) var(--wd-s-5); border: 0; border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); line-height: 1.5; text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-paper .wd-next-sec-preview:hover { background: var(--wd-bg1); color: var(--wd-text); }
.wd-paper .wd-next-sec-preview:focus-visible { outline: 2px solid var(--wd-accent-ring); outline-offset: -2px; }
.wd-paper .wd-next-sec-k { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); letter-spacing: .04em; white-space: nowrap; }
.wd-paper .wd-next-sec-t { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; color: var(--wd-text); }
.wd-paper .wd-next-sec-go { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-u2); color: var(--wd-accent); font-weight: 500; white-space: nowrap; }
.wd-paper .wd-next-sec-go .wd-ic { opacity: .8; }
.wd-paper:focus-within { border-color: color-mix(in srgb, var(--wd-accent) 45%, transparent); box-shadow: var(--wd-shadow-paper), var(--wd-shadow-paper-focus); }
.wd-pf-write { flex: none; min-height: 0; display: flex; flex-direction: column; }
.wd-pf-write .wd-draft-wrap { flex: none; min-height: 0; max-width: none; margin: 0; border: 0; border-radius: 0; box-shadow: none; }
.wd-pf-write .wd-draft-wrap:focus-within { box-shadow: none; }
/* 回退文本面：标题与正文共用外层滚动区，标题随正文滚走 */
.wd-pf-fallback { overflow-y: auto; gap: 0; }
.wd-pf-fallback > .wd-draft-wrap { flex: none; overflow: visible; }
.wd-pf-fallback .wd-draft { overflow: visible; resize: none; }
.wd-pf-fallback .wd-paper-mirror { overflow: visible; }

/* —— ④ 全文：连续纸面（设计稿 §7） —— */
.wd-body-main { flex: 1; min-height: 0; display: flex; flex-direction: column; }
/* 章节 / 全文共用的编辑器顶行（buildDocTopbar）：历史按钮放左，AI 辅助 + 版本提交放右 */
.wd-doc-toolbar { display: flex; align-items: center; gap: var(--wd-s-2); min-width: 0; }
.wd-doc-toolbar .grow { flex: 1; min-width: 8px; }
.wd-doc-toolbar-left { display: flex; align-items: center; gap: var(--wd-s-2); flex: none; min-width: 0; }
/* 左簇分隔线：历史图标（保存 / 撤销 / 重做）｜ 专注模式（同属纯图标按钮，和右侧文字按钮分开） */
.wd-doc-sep { flex: none; width: 1px; height: 14px; margin: 0 var(--wd-s-u2); background: var(--wd-border-soft); }
.wd-doc-toolbar-left .wd-focus-toggle { color: var(--wd-text2); }
.wd-doc-toolbar .wd-ai-trigger { margin-left: var(--wd-s-u2); }
/* AI 入口统一：✦ + 文字，紫藤色（与批注层同色系），全站一致 */
.wd-ai-trigger:not(.wd-btn-primary) { border-color: var(--wd-comment-ring); background: var(--wd-comment-soft); color: var(--wd-ai); }
.wd-ai-trigger:not(.wd-btn-primary) .wd-ic { color: var(--wd-ai); }
.wd-ai-trigger:not(.wd-btn-primary):hover:not(:disabled) { border-color: var(--wd-comment); background: color-mix(in srgb, var(--wd-comment) 18%, transparent); color: var(--wd-ai); }
.wd-doc-toolbar .wd-btn { height: 24px; padding: 0 var(--wd-s-u9); font-size: var(--wd-fs-pane); }
.wd-body-totalbar { flex: none; width: 100%; max-width: calc(var(--wd-paper-max) + 28px); margin: 0 auto; box-sizing: border-box; padding: var(--wd-s-2) var(--wd-s-u14) var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text3); }
/* 章节 / 全文共用的编辑器底栏（buildEditorFoot）：字数 + 进度 + 引用检查数固定在下方 */
.wd-body-foot { flex: none; padding: var(--wd-s-2) var(--wd-s-5) var(--wd-s-3); }
/* 顶行文稿级操作：保存（纯图标）/ 撤销键入 / 重做键入；与 AI 辅助、版本提交同一行 */
.wd-history-bar { display: inline-flex; align-items: center; gap: var(--wd-s-u2); flex: none; }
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
.wd-body-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: var(--wd-s-2) var(--wd-s-u14) var(--wd-s-6); }
.wd-body-paper { width: 100%; max-width: var(--wd-paper-max); min-height: 100%; box-sizing: border-box; margin: 0 auto; padding: var(--wd-s-u44) var(--wd-s-12) var(--wd-s-u72); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); background: var(--wd-bg); box-shadow: var(--wd-shadow-paper); transition: var(--wd-t);; }
.wd-body-paper:focus-within { border-color: color-mix(in srgb, var(--wd-accent) 45%, transparent); box-shadow: var(--wd-shadow-paper), var(--wd-shadow-paper-focus); }
.wd-root[data-narrow] .wd-body-paper { padding: var(--wd-s-8) var(--wd-s-u36) var(--wd-s-12); }
.wd-body-sec { padding: 0 0 var(--wd-s-3); }
.wd-body-sec .wd-rich-pm > :last-child, .wd-subtree-sec .wd-rich-pm > :last-child { margin-bottom: 0; }
.wd-body-h { display: flex; align-items: baseline; gap: var(--wd-s-2); margin: var(--wd-s-u28) 0 var(--wd-s-u10); font-family: var(--wd-font-body); font-weight: 600; color: var(--wd-text); line-height: 1.35; }
.wd-body-sec:first-of-type .wd-body-h { margin-top: 0; }
h1.wd-body-h { font-size: var(--wd-fs-h2); }
h2.wd-body-h { font-size: 1.2em; margin-top: var(--wd-s-u10); margin-bottom: var(--wd-s-2); }
h3.wd-body-h { font-size: 1.06em; margin-top: var(--wd-s-u10); margin-bottom: var(--wd-s-2); }
.wd-body-num { flex: none; color: var(--wd-text3); font-variant-numeric: tabular-nums; font-weight: 500; }
.wd-body-title { min-width: 0; overflow-wrap: anywhere; }
.wd-body-h .wd-body-title-input { flex: 1; min-width: 0; width: auto; box-sizing: border-box; margin: 0; padding: var(--wd-s-u1) var(--wd-s-1); border: 1px solid transparent; border-radius: var(--wd-r-xs); background: transparent; color: inherit; font: inherit; line-height: inherit; letter-spacing: inherit; outline: none; }
.wd-body-h .wd-body-title-input:hover { background: var(--wd-hover); }
.wd-body-h .wd-body-title-input:focus { border-color: var(--wd-accent); background: var(--wd-bg); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-body-hmeta { flex: none; margin-left: auto; display: inline-flex; align-items: center; gap: var(--wd-s-u6); font-size: var(--wd-fs-micro); font-weight: 400; color: var(--wd-text3); }
.wd-body-lazy { display: flex; align-items: center; justify-content: center; color: var(--wd-text3); font-size: var(--wd-fs-pane); border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-sm); }
.wd-body-write { max-width: none; margin: 0; border: 0; border-radius: 0; box-shadow: none; background: transparent; overflow: visible; min-height: 0; display: block; }
.wd-body-write:focus-within { box-shadow: inset 0 0 0 1px var(--wd-accent-soft); border-radius: var(--wd-r-sm); }
.wd-body-write .wd-draft { display: block; overflow: hidden; resize: none; padding: var(--wd-s-1) var(--wd-s-2); min-height: 132px; }
.wd-body-write .wd-paper-mirror { padding: var(--wd-s-1) var(--wd-s-2); }
/* ④ 左栏已与 ② / ③ 共用同一套大纲（头部 / 进度 / .wd-tree 行），这里只留右栏统计行用到的标题样式 */
.wd-body-nav-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-body-checks > .wd-pane-body { flex: 1; min-height: 0; overflow-y: auto; padding: var(--wd-s-2) var(--wd-s-u10) var(--wd-s-u18); display: flex; flex-direction: column; gap: var(--wd-s-u10); }
.wd-body-card { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); padding: var(--wd-s-u9) var(--wd-s-u10); background: var(--wd-bg); display: flex; flex-direction: column; gap: var(--wd-s-u6); }
.wd-body-card-h { display: flex; align-items: center; gap: var(--wd-s-u6); font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text2); }
.wd-body-issues { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-body-issue { font-size: var(--wd-fs-pane); line-height: 1.5; color: var(--wd-text2); overflow-wrap: anywhere; }
.wd-body-stats { display: flex; flex-direction: column; gap: var(--wd-s-u1); }
.wd-body-stat-row { display: flex; align-items: center; gap: var(--wd-s-u6); width: 100%; padding: var(--wd-s-1) var(--wd-s-u6); border: 0; background: transparent; border-radius: var(--wd-r-sm); font: inherit; font-size: var(--wd-fs-pane); color: var(--wd-text2); text-align: left; cursor: pointer; }
.wd-body-stat-row:hover { background: var(--wd-bg3); }
.wd-body-stat-w { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-body-stat-s { flex: none; min-width: 3.4em; text-align: right; font-size: var(--wd-fs-micro); }

/* —— 四段流程导航 + inbox 三态（设计稿 §3 / §4） —— */
.wd-flowseg { gap: var(--wd-s-u1); padding: var(--wd-s-u2) var(--wd-s-u3); }
.wd-flowseg-btn { gap: var(--wd-s-1); padding: 0 var(--wd-s-u9); }
.wd-flowseg-no { flex: none; color: var(--wd-text3); font-size: var(--wd-fs-pane); line-height: 1; }
.wd-flowseg-label { flex: none; line-height: 1; }
.wd-flowseg-arrow { flex: none; display: inline-flex; align-items: center; color: var(--wd-text3); opacity: .55; padding: 0; user-select: none; }
.wd-flowseg-arrow svg { width: 10px; height: 10px; display: block; }
.wd-flowseg-badge { flex: none; color: var(--wd-text3); font-size: var(--wd-fs-micro); font-weight: 500; line-height: 1; font-variant-numeric: tabular-nums; margin-left: var(--wd-s-u1); }
.wd-flowseg-btn.on .wd-flowseg-badge { color: var(--wd-accent); font-weight: 600; }
.wd-triad-host { flex: none; padding: var(--wd-s-2) var(--wd-s-3) 0; }
.wd-triad { width: auto; max-width: 560px; }
.wd-triad-btn { flex: 0 1 auto; min-width: 104px; justify-content: center; gap: var(--wd-s-u6); padding: 0 var(--wd-s-u14); }

/* ═══ 章节大纲重设计（整理页 / 写作页共用同一套视觉与操作） ═══
   层次：① 标题与计数收在一行，次要操作居中；② 行内按「层级箭头 → 编号 → 标题 → 状态点 / 字数 / ⋯」排布，
   状态点移到右侧避免像单选按钮；③ 选中用左侧 3px 圆角色条 + 淡底色；④ 底部操作分组：新建类按钮两枚并排、
   「＋ 新建章节」为主按钮、图例单行截断（完整说明在 tooltip）。 */
.wd-outline .wd-pane-head, .wd-org-head { padding: var(--wd-s-u10) var(--wd-s-u10) var(--wd-s-2); gap: var(--wd-s-u6); }
.wd-outline .wd-pane-title, .wd-org-head .wd-pane-title { font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text); letter-spacing: .2px; }
.wd-outline-total { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-outline .wd-pane-head .wd-btn, .wd-org-head .wd-btn {
  height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-u6) 0 var(--wd-s-u7); gap: var(--wd-s-u2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm);
  background: var(--wd-bg); color: var(--wd-text2); font-size: var(--wd-fs-pane); font-weight: 500; box-shadow: var(--wd-shadow-1);
}
.wd-outline .wd-pane-head .wd-btn:hover, .wd-org-head .wd-btn:hover { color: var(--wd-accent); border-color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-outline .wd-pane-head .wd-iconbtn:hover, .wd-org-head .wd-iconbtn:hover { background: var(--wd-hover); }

.wd-tree { padding: var(--wd-s-u2) var(--wd-s-u7) var(--wd-s-3); }
.wd-tree .wd-node-row { gap: 0 var(--wd-s-u3); min-height: 34px; padding: var(--wd-s-u5) var(--wd-s-u3) var(--wd-s-u5) 0; border-radius: var(--wd-r-sm); flex-wrap: wrap; }
.wd-tree .wd-node-row::before {
  content: ''; position: absolute; left: 0; top: 7px; bottom: 7px; width: 2px; border-radius: var(--wd-r-xs);
  background: var(--wd-accent); opacity: 0; pointer-events: none; transition: var(--wd-t);;
}
.wd-tree .wd-node-row.active { background: color-mix(in srgb, var(--wd-accent) 8%, var(--wd-bg)); box-shadow: none; }
.wd-tree .wd-node-row.active::before { opacity: 1; }
.wd-tree .wd-node-row.active:hover { background: color-mix(in srgb, var(--wd-accent) 10%, var(--wd-bg)); }
.wd-tree .wd-node-row:hover:not(.active) { background: var(--wd-hover); }
.wd-tree .wd-node-grip { width: 9px; margin-left: calc(-1 * var(--wd-s-u1)); }
.wd-tree .wd-node-caret { width: 18px; height: 18px; border-radius: var(--wd-r-xs); }
.wd-tree .wd-node-caret:hover { background: var(--wd-hover-strong); color: var(--wd-text); }
.wd-tree .wd-node-num { min-width: 12px; margin: 0 var(--wd-s-u3) 0 0; font-size: var(--wd-fs-micro); font-weight: 400; color: var(--wd-text3); opacity: .55; letter-spacing: .1px; }
.wd-tree .wd-node-row.active .wd-node-num { color: var(--wd-text3); opacity: .7; }
.wd-tree .wd-node-title { display: block; line-height: 1.45; font-size: var(--wd-fs-ui); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; -webkit-line-clamp: unset; user-select: none; -webkit-user-select: none; }
.wd-tree .wd-node-num { user-select: none; -webkit-user-select: none; }
.wd-tree .wd-node-row.active .wd-node-title { color: var(--wd-text); font-weight: 600; }
.wd-tree .wd-node-row .wd-node-dot { flex: none; width: 6px; height: 6px; margin: 0 var(--wd-s-u2) 0 var(--wd-s-u1); }
.wd-tree .wd-node-row .wd-dot-empty { box-shadow: inset 0 0 0 1px var(--wd-state-empty); }
.wd-tree .wd-node-words { flex: none; margin: 0; font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; }
.wd-tree .wd-node-more { width: 20px; height: 20px; border-radius: var(--wd-r-xs); }
.wd-tree .wd-node-more:hover { background: var(--wd-hover-strong); }
.wd-tree .wd-node-meta { width: calc(100% - 52px); margin: calc(-1 * var(--wd-s-u2)) 0 var(--wd-s-u1) var(--wd-s-u49); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-tree .wd-node-row.active .wd-node-meta { color: var(--wd-text2); }
.wd-node-edit {
  flex: 1; min-width: 0; height: 22px; padding: 0 var(--wd-s-u5); margin: calc(-1 * var(--wd-s-u1)) 0; border: 1px solid var(--wd-accent); border-radius: var(--wd-r-xs);
  background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); font-weight: 500; line-height: 1.45;
  outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring);
}
.wd-tree .wd-node-row[data-editing="1"] { background: var(--wd-bg); cursor: default; }
.wd-tree .wd-node-row[data-editing="1"] .wd-node-grip { opacity: 0; }
.wd-tree .wd-node-children { margin-left: var(--wd-s-u11); padding-left: var(--wd-s-u6); border-left: 1px solid var(--wd-border); }

/* 大纲底部：两枚轻量新建按钮并排 + 主按钮「＋ 新建章节」+ 单行快捷键提示 */
.wd-outline-foot.wd-org-foot { gap: var(--wd-s-u7); padding: var(--wd-s-u9) var(--wd-s-u10) var(--wd-s-u10); }
.wd-outline-newrow.wd-org-newrow { display: grid; grid-template-columns: 1fr 1fr; gap: var(--wd-s-u6); padding: 0; }
.wd-outline-newrow .wd-linkbtn {
  display: inline-flex; align-items: center; justify-content: center; height: 26px; padding: 0 var(--wd-s-u6);
  border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg);
  color: var(--wd-text2); font-size: var(--wd-fs-pane); font-weight: 500; white-space: nowrap; text-decoration: none;
  transition: var(--wd-t);;
}
.wd-outline-newrow .wd-linkbtn:hover:not(:disabled) { color: var(--wd-accent); border-color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-outline-newrow .wd-linkbtn:disabled { background: transparent; border-color: var(--wd-border-soft); color: var(--wd-text3); opacity: .55; cursor: not-allowed; }
.wd-outline-foot .wd-board-addcol {
  height: 30px; border: 1px solid var(--wd-border-soft); border-style: solid; border-radius: var(--wd-r-sm); background: var(--wd-bg);
  color: var(--wd-text); font-size: var(--wd-fs-pane); font-weight: 500; box-shadow: var(--wd-shadow-1);
  transition: var(--wd-t);;
}
.wd-outline-foot .wd-board-addcol > svg { color: var(--wd-accent); }
.wd-outline-foot .wd-board-addcol:hover { color: var(--wd-accent); border-color: var(--wd-accent); background: var(--wd-accent-soft); box-shadow: none; }
.wd-outline-foot .wd-board-addcol.editing { height: auto; padding: var(--wd-s-1); background: var(--wd-bg); border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-outline-foot .wd-outline-foot-row .wd-btn { height: 26px; font-size: var(--wd-fs-pane); }
.wd-root[data-narrow="2"] .wd-tree { padding-left: var(--wd-s-1); padding-right: var(--wd-s-1); }
.wd-root[data-narrow="2"] .wd-tree .wd-node-words { display: none; }

.wd-root[data-narrow="1"] .wd-org-outline { flex-basis: 216px; }
.wd-root[data-narrow="2"] .wd-org-outline { flex-basis: 184px; }

/* ═══ 主旨（gist）+ 本节简报：大纲到草稿之间的规划过渡层（不进入正文 / 不计字数 / 不进导出） ═══ */
.wd-tree .wd-node-gist-btn { width: 20px; height: 20px; border-radius: var(--wd-r-xs); opacity: 0; flex: none; transition: var(--wd-t);; }
.wd-tree .wd-node-row:hover .wd-node-gist-btn,
.wd-tree .wd-node-row.active .wd-node-gist-btn,
.wd-tree .wd-node-row:focus-within .wd-node-gist-btn { opacity: 1; }
.wd-tree .wd-node-gist-btn:hover { background: var(--wd-hover-strong); }
.wd-tree .wd-node-gist-line { display: none; align-items: center; gap: var(--wd-s-1); width: calc(100% - 52px); margin: calc(-1 * var(--wd-s-u2)) 0 var(--wd-s-u1) var(--wd-s-u49); min-width: 0; font-size: var(--wd-fs-micro); line-height: 1.45; }
.wd-tree .wd-node-row.has-gist .wd-node-gist-line { display: flex; }
.wd-tree .wd-node-row.has-gist .wd-node-meta { display: none; }
.wd-tree .wd-node-gist { flex: 1; min-width: 0; color: var(--wd-text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: text; }
.wd-tree .wd-node-gist:hover { color: var(--wd-accent); }
.wd-tree .wd-node-gist-line .wd-node-gist-edit { width: 100%; flex: 1; }

/* ② 大纲页中栏：本节简报（主旨 + 核心观点） */
.wd-org-brief { flex: none; margin: 0 var(--wd-s-2) var(--wd-s-2); padding: var(--wd-s-u9) var(--wd-s-u10) var(--wd-s-u10); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); display: flex; flex-direction: column; gap: var(--wd-s-2); }

/* ② 大纲页中栏：一张连续的大纲规划稿（大纲框架 + 可编辑正文 + 笔记链接） */
.wd-plan-sub { flex: none; padding: 0 var(--wd-s-3) var(--wd-s-u7); font-size: var(--wd-fs-micro); line-height: 1.55; color: var(--wd-text3); }
.wd-plan-paper { flex: 1 1 0; min-height: 0; overflow-y: auto; padding: var(--wd-s-1) var(--wd-s-6) var(--wd-s-u36); background: var(--wd-bg); }
.wd-plan-meta { margin: var(--wd-s-u3) 0 var(--wd-s-u2); padding: 0; font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-plan-sec > .wd-plan-meta:first-child { margin-top: 0; }
.wd-plan-meta-sum { display: flex; align-items: center; gap: var(--wd-s-u5); padding: var(--wd-s-u3) 0; color: var(--wd-text3); cursor: pointer; list-style: none; user-select: none; -webkit-user-select: none; }
.wd-plan-meta-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-plan-meta-sum::-webkit-details-marker { display: none; }
.wd-plan-meta-sum::before { content: '▸'; flex: none; font-size: var(--wd-fs-micro); }
.wd-plan-meta[open] .wd-plan-meta-sum::before { content: '▾'; }
.wd-plan-meta-sum:hover { color: var(--wd-text2); }
.wd-plan-meta-grid { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--wd-s-2) var(--wd-s-u10); margin-top: var(--wd-s-1); padding: var(--wd-s-u6) 0 var(--wd-s-u2); border-top: 1px dashed var(--wd-border-soft); }
.wd-plan-meta-hint { flex: 1 1 100%; font-size: var(--wd-fs-micro); line-height: 1.5; color: var(--wd-text3); }
.wd-plan-field { display: flex; flex-direction: column; gap: var(--wd-s-u3); min-width: 0; }
.wd-plan-field.wide { flex: 1 1 100%; }
.wd-plan-field.narrow { flex: 0 0 128px; }
.wd-plan-field.grow { flex: 1 1 220px; }
.wd-plan-field > span { font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-text2); }
.wd-plan-field .wd-textarea, .wd-plan-field .wd-input { font-size: var(--wd-fs-pane); }
.wd-plan-req { min-height: 56px; resize: vertical; line-height: 1.55; }
.wd-plan-sec { position: relative; max-width: 760px; margin: 0 auto; padding: var(--wd-s-u10) 0 var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); transition: var(--wd-t);; }
.wd-plan-sec:last-child { border-bottom: 0; }
.wd-plan-sec.depth-1 { padding-left: var(--wd-s-4); }
.wd-plan-sec.depth-2 { padding-left: var(--wd-s-8); }
.wd-plan-sec.depth-3 { padding-left: var(--wd-s-u42); }
.wd-plan-sec.drop-into { border-radius: var(--wd-r-sm); background: var(--wd-accent-soft); box-shadow: inset 0 0 0 1px var(--wd-accent-ring); }
.wd-plan-sec-head { display: flex; align-items: baseline; gap: var(--wd-s-u7); min-width: 0; }
/* ② 规划稿：当前小节的标题行吸顶（编号 + 标题 + 笔记数），长规划滚动时不丢上下文；③ 右栏紧凑规划页不吸 */
.wd-org-board-rich .wd-plan-paper:not(.wd-mat-planpaper) .wd-plan-sec-head { position: sticky; top: 0; z-index: 6; padding: var(--wd-s-u5) 0 var(--wd-s-u6); background: var(--wd-bg); box-shadow: inset 0 -1px 0 var(--wd-border-soft); }
.wd-plan-sec-no { flex: none; font-size: var(--wd-fs-micro); font-weight: 400; color: var(--wd-text3); opacity: .6; font-variant-numeric: tabular-nums; }
.wd-plan-sec-title { flex: 1; min-width: 0; margin: 0; font-size: var(--wd-fs-title); font-weight: 600; line-height: 1.45; color: var(--wd-text); word-break: break-word; }
.wd-plan-sec:not(.is-root) .wd-plan-sec-title { font-size: var(--wd-fs-ui); }
.wd-plan-sec-note-n { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; }
.wd-org-board.is-dragging .wd-plan-sec { border-radius: var(--wd-r-sm); }
/* 拖起笔记后：每个小节左缘亮起 accent 虚线放置带，悬停 / 悬停中的小节整块浅蓝底（落点 = 挂到该节） */
.wd-org-board.is-dragging .wd-plan-sec::before { content: ''; position: absolute; left: 0; top: 8px; bottom: 8px; width: 3px; border-radius: var(--wd-r-xs); background: repeating-linear-gradient(to bottom, var(--wd-accent) 0 5px, transparent 5px 10px); opacity: 0; pointer-events: none; transition: var(--wd-t);; }
.wd-org-board.is-dragging .wd-plan-sec:hover::before, .wd-org-board.is-dragging .wd-plan-sec.drop-into::before { opacity: .8; }
.wd-org-board.is-dragging .wd-plan-sec:hover { background: color-mix(in srgb, var(--wd-accent) 5%, transparent); }

/* ③ 章节页：标题下的可折叠「本节简报」条 */
.wd-brief { flex: none; margin: var(--wd-s-u6) 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); overflow: hidden; }
.wd-brief-bar { display: flex; align-items: center; gap: var(--wd-s-u6); min-height: 32px; padding: var(--wd-s-u5) var(--wd-s-2) var(--wd-s-u5) var(--wd-s-u10); font-size: var(--wd-fs-pane); color: var(--wd-text2); cursor: pointer; user-select: none; -webkit-user-select: none; }
.wd-brief-bar:hover { background: var(--wd-hover); }
.wd-brief-bar:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: -2px; }
.wd-brief-tag { flex: none; display: inline-flex; align-items: center; height: 18px; padding: 0 var(--wd-s-u6); border-radius: var(--wd-r-xs); background: var(--wd-bg2); color: var(--wd-text2); font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .2px; }
.wd-brief-summary { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wd-text); font-size: var(--wd-fs-pane); }
.wd-brief-gist-add { flex: none; height: 22px; padding: 0 var(--wd-s-u7); border: 1px dashed var(--wd-border); border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; }
.wd-brief-gist-add:hover { color: var(--wd-accent); border-color: var(--wd-accent); border-style: solid; background: var(--wd-accent-soft); }
.wd-brief-count { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; }
.wd-brief-count + .wd-brief-count::before { content: '·'; margin-right: var(--wd-s-u5); color: var(--wd-text3); opacity: .6; }
.wd-brief-bar .grow { flex: 1 1 auto; min-width: 4px; }
.wd-brief-panel { display: flex; flex-direction: column; gap: var(--wd-s-u9); padding: var(--wd-s-2) var(--wd-s-u10) var(--wd-s-u10); border-top: 1px dashed var(--wd-border-soft); max-height: 38vh; overflow: auto; }
.wd-brief-field { display: flex; flex-direction: column; gap: var(--wd-s-u5); min-width: 0; }
.wd-brief-subhead { display: flex; align-items: center; gap: var(--wd-s-u6); font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-text2); min-width: 0; }
.wd-brief-subhead .wd-faint { font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-brief-subhead .grow { flex: 1; }
.wd-brief-gist { width: 100%; min-height: 36px; max-height: 96px; font-size: var(--wd-fs-ui); line-height: 1.6; padding: var(--wd-s-u6) var(--wd-s-2); resize: none; }
.wd-brief-claims { display: flex; flex-direction: column; gap: var(--wd-s-u3); }
.wd-brief-claim { display: flex; align-items: flex-start; gap: var(--wd-s-u6); padding: var(--wd-s-1) var(--wd-s-u6); border-radius: var(--wd-r-sm); background: var(--wd-bg); border: 1px solid var(--wd-border-soft); cursor: pointer; }
.wd-brief-claim:hover { background: var(--wd-hover); }
.wd-brief-claim input { margin: var(--wd-s-u2) 0 0; flex: none; }
.wd-brief-claim-idx { flex: none; min-width: 14px; font-size: var(--wd-fs-micro); line-height: 18px; text-align: right; color: var(--wd-text3); }
.wd-brief-claim-text { flex: 1; min-width: 0; font-size: var(--wd-fs-pane); line-height: 18px; color: var(--wd-text); word-break: break-word; }
.wd-brief-claim.done .wd-brief-claim-text { color: var(--wd-text3); text-decoration: line-through; }
.wd-brief-empty { font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.5; padding: var(--wd-s-u2) 0; }
.wd-brief-n { flex: none; display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 16px; padding: 0 var(--wd-s-u5); border-radius: 999px; background: var(--wd-bg2); color: var(--wd-text2); font-size: var(--wd-fs-micro); font-weight: 500; }
.wd-brief-go { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-brief-go:hover { color: var(--wd-accent); }
.wd-brief .wd-reqrow .wd-req { min-height: 34px; max-height: 100px; font-size: var(--wd-fs-ui); }

/* rich text editor (note view, P1) */
.wd-rich-box { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; gap: var(--wd-s-u6); }
.wd-rich-toolbar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-u2) var(--wd-s-u3); padding: var(--wd-s-1) var(--wd-s-u5); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-rich-tool { height: 24px; padding: 0 var(--wd-s-u7); border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); font-weight: 500; line-height: 24px; cursor: pointer; white-space: nowrap; }
.wd-rich-tool:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-rich-tool.on { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-rich-tool:disabled { opacity: .34; cursor: default; }
.wd-rich-tool:disabled:hover { background: transparent; color: var(--wd-text2); }
/* 章节 / 全文统一工具栏：文字格式 ｜ 学术插入（含插入菜单）｜ 编辑工具；保存与撤销重做在顶行；按钮单行不折行 */
.wd-rich-cmd-toolbar { flex-wrap: nowrap; gap: var(--wd-s-u3); padding: var(--wd-s-u2) var(--wd-s-1); overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
.wd-rich-cmd-toolbar::-webkit-scrollbar { display: none; }
.wd-rich-group { flex: none; display: flex; align-items: center; gap: 0; }
.wd-rich-group-insert { gap: var(--wd-s-u2); }
.wd-rich-cmd-toolbar .wd-rich-sep { flex: none; width: 1px; height: 14px; margin: 0; background: var(--wd-border-soft); }
.wd-rich-cmd-toolbar .wd-rich-tool { flex: none; height: 24px; padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); font-size: var(--wd-fs-micro); line-height: 24px; transition: var(--wd-t);; }
.wd-rich-cmd-toolbar .wd-rich-tool:hover:not(:disabled) { background: var(--wd-hover); color: var(--wd-text); }
.wd-rich-cmd-toolbar .wd-rich-tool.on,
.wd-rich-cmd-toolbar .wd-rich-tool[aria-expanded="true"] { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-rich-cmd-toolbar .wd-rich-tool:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-rich-cmd-toolbar .wd-rich-tool:disabled { opacity: .34; cursor: default; }
.wd-rich-cmd-toolbar .wd-rich-icon { width: 22px; padding: 0; display: inline-flex; align-items: center; justify-content: center; font-size: var(--wd-fs-pane); }
.wd-rich-cmd-toolbar .wd-rich-icon .wd-ic { width: 13px; height: 13px; display: inline-flex; }
.wd-rich-cmd-toolbar .wd-rich-icon .wd-ic svg { width: 100%; height: 100%; display: block; }
.wd-rich-cmd-toolbar .wd-rich-primary { padding: 0 var(--wd-s-u6); font-weight: 600; color: var(--wd-text); background: transparent; box-shadow: none; }
.wd-rich-cmd-toolbar .wd-rich-primary:hover:not(:disabled) { color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-rich-editor { position: relative; flex: 1 1 0; min-height: 0; overflow: auto; border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-panel); padding: var(--wd-s-3) var(--wd-s-u14); cursor: text; }
.wd-rich-editor:focus-within { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-rich-editor .wd-rich-pm { min-height: 100%; outline: none; font-size: var(--wd-fs-ui); line-height: 1.85; color: var(--wd-text); word-break: break-word; }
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
.wd-rich-editor .wd-rich-pm blockquote { margin: 0 0 0.7em; padding: var(--wd-s-u3) 0 var(--wd-s-u3) var(--wd-s-3); border-left: 3px solid var(--wd-border); color: var(--wd-text2); }
.wd-rich-editor .wd-rich-pm code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; background: var(--wd-bg2); border-radius: var(--wd-r-xs); padding: var(--wd-s-u1) var(--wd-s-1); }
.wd-rich-editor .wd-rich-pm pre { margin: 0 0 0.7em; padding: var(--wd-s-u10) var(--wd-s-3); background: var(--wd-bg1); border-radius: var(--wd-r-sm); overflow: auto; }
.wd-rich-editor .wd-rich-pm pre code { background: transparent; padding: 0; }
.wd-rich-editor .wd-rich-pm a { color: var(--wd-accent); text-decoration: underline; text-underline-offset: 2px; }
.wd-rich-editor .wd-rich-pm hr { border: 0; border-top: 1px solid var(--wd-border-soft); margin: 1em 0; }
.wd-rich-editor .wd-rich-pm table { width: 100%; border-collapse: collapse; margin: 0 0 0.7em; font-size: 0.95em; table-layout: auto; }
.wd-rich-editor .wd-rich-pm td, .wd-rich-editor .wd-rich-pm th { border: 1px solid var(--wd-border); padding: var(--wd-s-1) var(--wd-s-2); vertical-align: top; min-width: 32px; }
.wd-rich-editor .wd-rich-pm th { background: var(--wd-bg1); font-weight: 600; }
.wd-rich-editor .wd-rich-pm .selectedCell { background: var(--wd-accent-soft); }
.wd-rich-editor .wd-rich-pm ::selection { background: var(--wd-accent-ring); }
/* 统一富文本空态占位：createRichEditor 在挂载容器里放一个独立节点，随空/非空实时显隐 */
.wd-rich-placeholder { display: none; position: absolute; z-index: 1; margin: 0; color: var(--wd-text3); font-family: var(--wd-font-body); font-size: var(--wd-fs-ui); line-height: 1.85; white-space: pre-wrap; overflow-wrap: break-word; pointer-events: none; user-select: none; }
.is-empty > .wd-rich-placeholder { display: block; }
.wd-rich-chapter-mount > .wd-rich-placeholder { font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); }
.wd-plan-rich-mount > .wd-rich-placeholder { font-size: var(--wd-fs-lead); line-height: 1.85; }

/* chapter rich editor (P2) */
.wd-draft-wrap.wd-draft-wrap-rich { border: 0; border-radius: 0; box-shadow: none; background: transparent; overflow: hidden; }
.wd-rich-chapter-host { flex: none; min-height: 0; display: flex; flex-direction: column; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; }
.wd-rich-chapter-editor { flex: none; min-height: 0; display: flex; flex-direction: column; gap: var(--wd-s-u6); padding: 0 var(--wd-s-12) var(--wd-s-6); }
.wd-rich-chapter-bar { flex: none; padding: var(--wd-s-u3) var(--wd-s-1); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
/* 章节与全文工具条：单行排列，窄宽度时横向滚动，避免按钮折到第二行 */
.wd-rich-chapter-bar.wd-rich-toolbar { flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; gap: var(--wd-s-u3); }
.wd-rich-chapter-bar.wd-rich-toolbar::-webkit-scrollbar { display: none; }
.wd-rich-chapter-mount { position: relative; flex: none; min-height: 0; display: flex; flex-direction: column; }
/* 章节页选中上级节点：自身 + 所有后代按大纲顺序铺成连续纸面（与全文页同构，作用域限定子树） */
.wd-chapter-flow-bar { flex: none; padding: var(--wd-s-2) var(--wd-s-6) 0; min-width: 0; }
.wd-chapter-flow-bar .wd-rich-toolbar { flex: 1 1 auto; min-width: 0; flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; gap: var(--wd-s-u3); padding: var(--wd-s-u3) var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-chapter-flow-bar .wd-rich-toolbar::-webkit-scrollbar { display: none; }
/* 子树纸面的滚动也已交给外层 .wd-paper-scroll，这里只负责内边距、不再自己滚 */
.wd-subtree-scroll { flex: none; min-height: 0; overflow: visible; padding: var(--wd-s-u2) var(--wd-s-12) var(--wd-s-12); }
.wd-subtree-sec { padding: 0 0 var(--wd-s-3); }
.wd-subtree-sec .wd-body-h { margin: var(--wd-s-u28) 0 var(--wd-s-u10); }
.wd-subtree-sec h2.wd-body-h, .wd-subtree-sec h3.wd-body-h { margin-top: var(--wd-s-u10); margin-bottom: var(--wd-s-2); }
.wd-subtree-sec:first-of-type .wd-body-h { margin-top: 0; }
.wd-subtree-sec:first-of-type h2.wd-body-h, .wd-subtree-sec:first-of-type h3.wd-body-h { margin-top: 0; }
.wd-root[data-narrow] .wd-chapter-flow-bar, .wd-root[data-narrow] .wd-subtree-scroll { padding-left: var(--wd-s-u18); padding-right: var(--wd-s-u18); }
.wd-rich-chapter-mount > .wd-rich-chapter-editor { padding: 0; }
/* ③ 章节页：标题与 ProseMirror 正文随纸面自然长高（滚动在外层 .wd-paper-scroll），工具条留在滚动区上方（编辑框最顶部） */
.wd-rich-chapter-editor:not(.wd-rich-body-editor) .wd-rich-chapter-mount { overflow: visible; }
.wd-rich-chapter-editor:not(.wd-rich-body-editor) .wd-rich-chapter-mount .wd-rich-pm { flex: none; min-height: 0; overflow: visible; }
.wd-rich-chapter-mount .wd-rich-pm { flex: none; min-height: 0; overflow: visible; outline: none; padding: var(--wd-s-2) 0 var(--wd-s-u48); font-family: var(--wd-font-body); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-rich-chapter-mount .wd-rich-pm > :first-child { margin-top: 0; }
.wd-rich-chapter-mount .wd-rich-pm p { margin: 0 0 0.9em; }
.wd-rich-chapter-mount .wd-rich-pm h1, .wd-rich-chapter-mount .wd-rich-pm h2, .wd-rich-chapter-mount .wd-rich-pm h3, .wd-rich-chapter-mount .wd-rich-pm h4 { margin: 1.1em 0 0.45em; line-height: 1.45; font-weight: 600; }
.wd-rich-chapter-mount .wd-rich-pm h1 { font-size: 1.35em; }
.wd-rich-chapter-mount .wd-rich-pm h2 { font-size: 1.2em; }
.wd-rich-chapter-mount .wd-rich-pm h3 { font-size: 1.08em; }
.wd-rich-chapter-mount .wd-rich-pm h4 { font-size: 1em; }
.wd-rich-chapter-mount .wd-rich-pm ul, .wd-rich-chapter-mount .wd-rich-pm ol { margin: 0 0 0.9em; padding-left: 1.55em; }
.wd-rich-chapter-mount .wd-rich-pm blockquote { margin: 0 0 0.9em; padding: var(--wd-s-u3) 0 var(--wd-s-u3) var(--wd-s-3); border-left: 3px solid var(--wd-border); color: var(--wd-text2); }
.wd-rich-chapter-mount .wd-rich-pm code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; background: var(--wd-bg2); border-radius: var(--wd-r-xs); padding: var(--wd-s-u1) var(--wd-s-1); }
.wd-rich-chapter-mount .wd-rich-pm pre { margin: 0 0 0.9em; padding: var(--wd-s-u10) var(--wd-s-3); background: var(--wd-bg1); border-radius: var(--wd-r-sm); overflow: auto; }
.wd-rich-chapter-mount .wd-rich-pm pre code { background: transparent; padding: 0; }
.wd-rich-chapter-mount .wd-rich-pm a { color: var(--wd-accent); text-decoration: underline; text-underline-offset: 2px; }
.wd-rich-chapter-mount .wd-rich-pm hr { border: 0; border-top: 1px solid var(--wd-border-soft); margin: 1em 0; }
.wd-rich-chapter-mount .wd-rich-pm table { width: 100%; border-collapse: collapse; margin: 0 0 0.9em; font-size: 0.95em; }
.wd-rich-chapter-mount .wd-rich-pm td, .wd-rich-chapter-mount .wd-rich-pm th { border: 1px solid var(--wd-border); padding: var(--wd-s-1) var(--wd-s-2); vertical-align: top; }
.wd-rich-chapter-mount .wd-rich-pm th { background: var(--wd-bg1); font-weight: 600; }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-comment { display: inline; padding: 0 var(--wd-s-u1); color: var(--wd-text2); background: transparent; font-size: 0.78em; font-weight: 500; line-height: 0; vertical-align: super; cursor: pointer; border-radius: var(--wd-r-xs); }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-comment:hover { color: var(--wd-text); text-decoration: underline; }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-comment.is-located { background: var(--wd-accent); color: var(--wd-on-accent); box-shadow: 0 0 0 3px var(--wd-accent-soft); transition: background .2s, color .2s, box-shadow .2s; }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-cite:hover { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-cite { display: inline; padding: var(--wd-s-u1) var(--wd-s-u5); margin: 0 var(--wd-s-u1); border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text2); transition: var(--wd-t); font-size: 0.86em; white-space: nowrap; }
.wd-rich-chapter-mount .wd-rich-pm .ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; border-radius: var(--wd-r-xs); }
.wd-root[data-narrow] .wd-rich-chapter-editor { padding-left: var(--wd-s-5); padding-right: var(--wd-s-5); }
.wd-root[data-narrow="2"] .wd-rich-chapter-editor { padding-left: var(--wd-s-4); padding-right: var(--wd-s-4); }
.wd-rich-cite-pop { position: fixed; z-index: 10086; width: 340px; max-height: 280px; overflow-y: auto; padding: var(--wd-s-1); background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-menu); }
.wd-rich-cite-head { padding: var(--wd-s-u5) var(--wd-s-2); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-rich-cite-item { display: flex; flex-direction: column; gap: var(--wd-s-u2); width: 100%; padding: var(--wd-s-u6) var(--wd-s-2); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text); text-align: left; font: inherit; cursor: pointer; }
.wd-rich-cite-item:hover { background: var(--wd-hover); }
.wd-rich-cite-item .t { font-size: var(--wd-fs-ui); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-rich-cite-item .s { font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-rich-cite-item.on { background: var(--wd-accent-soft); }
.wd-rich-cite-item.on .t { color: var(--wd-accent); }
/* 行内触发（正文里打 [[ 或 @）的文献候选：贴着光标弹出 */
.wd-inline-cite { position: fixed; z-index: 10087; width: 360px; max-width: calc(100vw - 16px); max-height: min(52vh, 340px); overflow-y: auto; padding: var(--wd-s-1); background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-menu); }
.wd-inline-cite-head { display: flex; align-items: baseline; gap: var(--wd-s-u2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-inline-cite-list { display: flex; flex-direction: column; gap: var(--wd-s-u1); }
.wd-inline-cite-hint { display: flex; align-items: center; gap: var(--wd-s-u3); padding: var(--wd-s-u6) var(--wd-s-2) var(--wd-s-1); margin-top: var(--wd-s-u2); border-top: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-inline-cite-hint kbd { margin: 0 var(--wd-s-u2) 0 var(--wd-s-u3); padding: 0 var(--wd-s-u5); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-xs); background: var(--wd-bg2); font: inherit; font-size: var(--wd-fs-micro); color: var(--wd-text2); }

/* full-text rich editor (P3) */
.wd-body-write-rich { min-height: 0; }
.wd-rich-body-host { display: block; width: 100%; min-height: 132px; }
.wd-rich-body-editor { padding: 0; gap: var(--wd-s-u2); }
.wd-rich-body-bar { margin: var(--wd-s-u2) 0 var(--wd-s-u2); padding: var(--wd-s-u2) var(--wd-s-u3); border-color: transparent; background: transparent; opacity: .72; }
.wd-rich-body-bar:hover, .wd-rich-body-bar:focus-within { opacity: 1; background: var(--wd-bg1); border-color: var(--wd-border-soft); }
.wd-rich-body-editor .wd-rich-chapter-mount { flex: none; min-height: 0; }
.wd-rich-body-editor .wd-rich-chapter-mount .wd-rich-pm { flex: none; overflow: visible; min-height: 100px; padding: var(--wd-s-u2) var(--wd-s-2) var(--wd-s-1); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); }
.wd-body-write:focus-within { box-shadow: none; }


/* 统一工具条并入全文顶栏一行（与 ②③ 同一结构）：失去焦点时整条淡显，点击正文后恢复 */
/* A7 ④ 未聚焦工具栏：不再整行压暗（像坏掉），保持可见、颜色退到 text3，并在工具条末尾给一行提示 */
/* A7 未聚焦（is-idle）：整排格式工具收起（渐进披露），只留一行「点任意一节正文开始编辑」提示；点进任一节正文后工具条才出现 */
.wd-body-rich-toolbar.is-idle { gap: 0; }
.wd-body-rich-toolbar.is-idle .wd-rich-group,
.wd-body-rich-toolbar.is-idle .wd-rich-sep { display: none; }
.wd-doc-toolbar-tools .wd-body-rich-toolbar .wd-rich-tool:disabled { opacity: 1; color: var(--wd-text3); cursor: default; }
.wd-doc-toolbar-tools .wd-body-rich-toolbar .wd-rich-tool:disabled:hover { background: transparent; color: var(--wd-text3); }
.wd-body-idle-hint { display: none; align-items: center; flex: none; font-size: var(--wd-fs-pane); line-height: 1; color: var(--wd-text3); white-space: nowrap; }
.wd-body-rich-toolbar.is-idle .wd-body-idle-hint { display: inline-flex; }
.wd-doc-toolbar-tools:has(> .wd-body-rich-toolbar.is-idle) { order: 0; flex: 0 1 auto; margin-left: var(--wd-s-u6); padding-left: 0; border-left: 0; }
.wd-chapter-flow-bar .wd-rich-toolbar.is-idle { border-color: transparent; background: transparent; padding: 0 0 var(--wd-s-2); }
.wd-rich-body-editor { gap: 0; }
.wd-rich-body-editor .wd-rich-chapter-mount .wd-rich-pm { min-height: 96px; padding-top: var(--wd-s-u2); }

/* ②③④ 顶行并为一行：纸签 ｜ 历史按钮 ｜ 格式工具条（窄宽时横向滚动，不换行）｜ 尾部主操作 */
.wd-doc-toolbar-tools { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; margin-left: var(--wd-s-u2); padding-left: var(--wd-s-u6); border-left: 1px solid var(--wd-border-soft); }
.wd-doc-toolbar-tools:empty { display: none; }
.wd-doc-toolbar .wd-doc-toolbar-tools > .wd-rich-toolbar { flex: 1 1 auto; min-width: 0; flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; padding: 0; border: 0; border-radius: 0; background: transparent; gap: var(--wd-s-u3); }
.wd-doc-toolbar .wd-doc-toolbar-tools > .wd-rich-toolbar::-webkit-scrollbar { display: none; }
/* 「AI 辅助」保留 ✦ + 文字；只有中栏很窄时才退回纯图标 */
/* 中栏过窄时（如 ② 三栏并排）优雅退化为两行：顶行保留纸签 / 历史 / 主操作，格式工具条整行落到第二行，避免半截工具被裁掉 */
.wd-editor, .wd-body-center, .wd-org-board-rich { container-type: inline-size; }
@container (max-width: 640px) {
  .wd-doc-toolbar { flex-wrap: wrap; row-gap: var(--wd-s-u6); }
  .wd-doc-toolbar-tools { order: 9; flex: 1 1 100%; margin-left: 0; padding-left: 0; border-left: 0; }
}


/* academic objects: cross references & figures */
.wd-rd-xref { display: inline; padding: var(--wd-s-u1) var(--wd-s-u5); margin: 0 var(--wd-s-u1); border-radius: var(--wd-r-xs); background: var(--wd-accent-soft); color: var(--wd-accent); font-size: .9em; white-space: nowrap; border-bottom: 1px dotted var(--wd-accent); cursor: pointer; }
.wd-rich-pm { counter-reset: wd-fig 0 wd-tbl 0; }
.wd-rd-figure { counter-increment: wd-fig; margin: var(--wd-s-3) 0; padding: var(--wd-s-4) var(--wd-s-u14); border: 1px dashed var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg1); text-align: center; }
.wd-rd-figure figcaption { font-size: var(--wd-fs-ui); line-height: 1.6; color: var(--wd-text2); cursor: text; }
.wd-rd-figure .wd-fig-num::before { content: "图 " counter(wd-fig); font-weight: 600; color: var(--wd-text); }
.wd-rd-figure.ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-note-richdoc .wd-rd-figure { margin: var(--wd-s-u10) 0; }


.wd-rich-ref-pop { width: 360px; max-width: calc(100vw - 16px); max-height: min(70vh, 520px); overflow-y: auto; padding: var(--wd-s-u6); }
.wd-rich-ref-pop .wd-rich-cite-head { padding: var(--wd-s-u7) var(--wd-s-2) var(--wd-s-u6); }
.wd-rich-ref-pop, .wd-comment-cite-pop { display: flex; flex-direction: column; max-height: min(480px, calc(100vh - 16px)); overflow: hidden; width: 360px; }
.wd-rich-cite-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
.wd-rich-cite-search { display: block; width: calc(100% - 16px); margin: 0 var(--wd-s-2) var(--wd-s-u6); height: 28px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: var(--wd-fs-pane); outline: none; }
.wd-rich-cite-search:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-rich-cite-list { max-height: 210px; overflow-y: auto; padding: 0 var(--wd-s-u2); }
.wd-rich-cite-item.wd-multi { flex-direction: row; align-items: center; gap: var(--wd-s-2); }
.wd-rich-cite-item.picked { background: var(--wd-accent-soft); }
.wd-rich-cite-check { flex: none; width: 14px; height: 14px; border-radius: var(--wd-r-xs); border: 1px solid var(--wd-border); display: inline-flex; align-items: center; justify-content: center; color: var(--wd-on-accent); background: var(--wd-bg); }
.wd-rich-cite-check.on { background: var(--wd-accent); border-color: var(--wd-accent); }
.wd-rich-cite-check .wd-ic svg { width: 100%; height: 100%; }
.wd-rich-cite-txt { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: var(--wd-s-u2); }
.wd-rich-cite-txt .t { font-size: var(--wd-fs-ui); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-rich-cite-txt .s { font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-rich-cite-morefaint { padding: var(--wd-s-1) var(--wd-s-2); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-rich-cite-foot { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-u7) var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); background: var(--wd-panel); }
.wd-rich-cite-count { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-rich-cite-section { padding: var(--wd-s-u6) var(--wd-s-2) var(--wd-s-u3); font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .04em; color: var(--wd-text3); }
.wd-rich-cite-sep { height: 1px; margin: var(--wd-s-u6) var(--wd-s-1); background: var(--wd-border-soft); }
.wd-rich-cite-empty { padding: var(--wd-s-2) var(--wd-s-u10); font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-rich-ref-pop .wd-rd-cite, .wd-rich-ref-pop .wd-rd-xref { cursor: default; }

/* 表格操作菜单 */
.wd-table-menu { position: fixed; z-index: 10086; min-width: 148px; padding: var(--wd-s-u5); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-panel); box-shadow: var(--wd-shadow-menu); display: flex; flex-direction: column; gap: var(--wd-s-u1); }
.wd-table-menu-item { border: 0; background: transparent; text-align: left; padding: var(--wd-s-u6) var(--wd-s-u10); border-radius: var(--wd-r-sm); font: inherit; font-size: var(--wd-fs-pane); color: var(--wd-text); cursor: pointer; white-space: nowrap; }
.wd-table-menu-item:hover { background: var(--wd-hover); }
.wd-table-menu-item.is-danger { color: var(--wd-error); }
.wd-table-menu-sep { height: 1px; margin: var(--wd-s-1) var(--wd-s-1); background: var(--wd-border-soft); }
.wd-rich-tool-menu { position: fixed; z-index: 10086; min-width: 188px; max-width: 260px; padding: var(--wd-s-u5); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-panel); box-shadow: var(--wd-shadow-menu); display: flex; flex-direction: column; gap: var(--wd-s-u1); }
.wd-rich-tool-menu-heading { padding: var(--wd-s-u5) var(--wd-s-u9) var(--wd-s-u3); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-rich-tool-menu-item { display: flex; flex-direction: column; gap: var(--wd-s-u1); width: 100%; border: 0; background: transparent; text-align: left; padding: var(--wd-s-u6) var(--wd-s-u9); border-radius: var(--wd-r-sm); font: inherit; font-size: var(--wd-fs-pane); color: var(--wd-text); cursor: pointer; white-space: nowrap; }
.wd-rich-tool-menu-item:hover, .wd-rich-tool-menu-item:focus-visible { background: var(--wd-hover); outline: none; }
.wd-rich-tool-menu-label { font-size: var(--wd-fs-pane); line-height: 1.35; }
.wd-rich-tool-menu-desc { font-size: var(--wd-fs-micro); line-height: 1.35; color: var(--wd-text3); white-space: normal; }
.wd-rich-tool-menu-item.is-danger { color: var(--wd-error); }
.wd-rich-tool-menu-item.is-danger .wd-rich-tool-menu-desc { color: inherit; opacity: .8; }
.wd-rich-tool-menu-sep { height: 1px; margin: var(--wd-s-1) var(--wd-s-1); background: var(--wd-border-soft); }

/* 写作右栏：统一的信息层级（稳定头部 / 分段页签 / 轻量分区，不再堆大卡片） */
.wd-side-head { padding: var(--wd-s-u11) var(--wd-s-3) var(--wd-s-2); gap: var(--wd-s-2); }
.wd-side-head .wd-mat-title, .wd-side-head .wd-pane-title { font-size: var(--wd-fs-ui); font-weight: 650; color: var(--wd-text); letter-spacing: .1px; }
.wd-scope-chip { flex: none; display: inline-flex; align-items: center; height: 18px; padding: 0 var(--wd-s-u6); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .2px; white-space: nowrap; }
.wd-materials .wd-mat-tabs { margin: 0 var(--wd-s-u10) var(--wd-s-2); height: 32px; padding: var(--wd-s-u2); gap: var(--wd-s-u2); }
.wd-materials .wd-mat-tab { height: 28px; font-size: var(--wd-fs-pane); gap: var(--wd-s-1); }
.wd-materials .wd-mat-tab.on { background: var(--wd-panel); box-shadow: var(--wd-shadow-seg), 0 0 0 1px var(--wd-border-soft); }
.wd-materials .wd-mat-tab-n { background: transparent; color: var(--wd-text3); }
.wd-materials .wd-mat-tab-n.is-warn { background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-materials .wd-mat-tab.on .wd-mat-tab-n { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-materials .wd-mat-tab.on .wd-mat-tab-n.is-warn { background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-mat-head .wd-mat-action, .wd-linkbtn.wd-mat-action { flex: none; font-size: var(--wd-fs-pane); color: var(--wd-accent); }
.wd-mat-searchrow { padding: 0 var(--wd-s-u10) var(--wd-s-u10); }
.wd-mat-search { height: 30px; background: var(--wd-panel); }
.wd-mat-body { padding: var(--wd-s-1) var(--wd-s-u10) var(--wd-s-4); }
.wd-comments-empty { margin: var(--wd-s-u6) 0; padding: var(--wd-s-u13) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-panel); }
.wd-comments-empty-t { margin-bottom: var(--wd-s-u3); font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-comments-empty-d { font-size: var(--wd-fs-pane); line-height: 1.6; color: var(--wd-text3); }
.wd-comments-empty-act { margin-top: var(--wd-s-u10); }
.wd-comments-actionrow { padding: var(--wd-s-u1) var(--wd-s-u2) var(--wd-s-2); }
.wd-comments-actionrow .grow { flex: 1; }
.wd-side-actionrow { display: flex; align-items: center; gap: var(--wd-s-u6); padding: 0 var(--wd-s-u1) var(--wd-s-u2); }
.wd-side-actionmeta { font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-body-checks > .wd-pane-body.wd-side-body { padding: var(--wd-s-u3) var(--wd-s-3) var(--wd-s-u18); gap: var(--wd-s-u14); }
.wd-side-summary { display: flex; flex-direction: column; gap: var(--wd-s-u6); padding-top: var(--wd-s-u1); }
.wd-side-summary-top { display: flex; align-items: baseline; gap: var(--wd-s-2); }
.wd-side-stat { font-size: var(--wd-fs-pane); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-side-stat b { font-size: var(--wd-fs-stat); font-weight: 650; color: var(--wd-text); }
.wd-side-stat-muted { font-size: var(--wd-fs-pane); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-side-progress { height: 4px; margin: 0; }
.wd-side-section { display: flex; flex-direction: column; gap: var(--wd-s-u5); }
.wd-side-section-h { display: flex; align-items: center; gap: var(--wd-s-u5); min-height: 20px; font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .03em; color: var(--wd-text3); }
.wd-side-section-h.is-warn { color: var(--wd-warn); }
.wd-side-count { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 var(--wd-s-u5); border-radius: 999px; background: var(--wd-warn-soft); font-size: var(--wd-fs-micro); font-variant-numeric: tabular-nums; }
.wd-side-hint { font-size: var(--wd-fs-micro); font-weight: 400; color: var(--wd-text3); opacity: .75; }
.wd-side-issues-list { display: flex; flex-direction: column; padding-left: var(--wd-s-2); border-left: 2px solid var(--wd-warn-soft); }
.wd-side-issue { padding: var(--wd-s-u2) 0; font-size: var(--wd-fs-pane); line-height: 1.55; color: var(--wd-text2); overflow-wrap: anywhere; }
/* 可点的引用问题条目：整行打开说明弹窗，行尾 › 提示可点 */
button.wd-side-issue-btn { display: flex; align-items: flex-start; gap: var(--wd-s-u5); width: 100%; padding: var(--wd-s-u5) var(--wd-s-u2); border: 0; border-radius: var(--wd-r-sm); background: transparent; font: inherit; font-size: var(--wd-fs-pane); line-height: 1.55; text-align: left; color: var(--wd-text2); cursor: pointer; overflow-wrap: anywhere; }
button.wd-side-issue-btn:hover { background: var(--wd-hover); color: var(--wd-text); }
button.wd-side-issue-btn:focus-visible { outline: 2px solid var(--wd-accent-ring); outline-offset: 1px; }
.wd-side-issue-btn .wd-side-issue-text { flex: 1 1 auto; min-width: 0; }
.wd-side-issue-btn .wd-ic { flex: none; margin-top: var(--wd-s-u3); opacity: .45; }
.wd-cite-issues-list { display: flex; flex-direction: column; gap: var(--wd-s-u2); }
.wd-cite-issues-list .wd-side-issue-btn { border: 1px solid var(--wd-border-soft); padding: var(--wd-s-u6) var(--wd-s-2); }
.wd-side-ok { display: flex; align-items: flex-start; gap: var(--wd-s-u6); padding: var(--wd-s-u7) var(--wd-s-u9); border-radius: var(--wd-r-sm); background: color-mix(in srgb, var(--wd-ok-soft) 55%, transparent); border: 1px solid color-mix(in srgb, var(--wd-ok) 18%, transparent); font-size: var(--wd-fs-pane); line-height: 1.5; color: var(--wd-text2); }
.wd-side-ok svg { flex: none; margin-top: var(--wd-s-u2); color: var(--wd-ok); opacity: .9; }
.wd-side-list { display: flex; flex-direction: column; gap: var(--wd-s-u2); }
/* 各节状态行：两行式——主行只放编号 + 标题（标题不再被字数和状态挤到截断），次行放状态与字数 */
.wd-side-list .wd-body-stat-row { flex-direction: column; align-items: stretch; gap: var(--wd-s-u2); padding: var(--wd-s-u6) var(--wd-s-2); border-radius: var(--wd-r-sm); color: var(--wd-text2); }
.wd-side-list .wd-body-stat-top { display: flex; align-items: baseline; gap: var(--wd-s-u6); min-width: 0; }
.wd-side-list .wd-body-stat-row .wd-node-num { flex: none; margin-right: 0; font-size: var(--wd-fs-micro); }
.wd-side-list .wd-body-stat-row .wd-body-nav-t { flex: 1 1 auto; min-width: 0; color: var(--wd-text); font-weight: 500; line-height: 1.45; white-space: normal; overflow: visible; text-overflow: clip; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.wd-side-list .wd-body-stat-meta { display: flex; align-items: center; gap: var(--wd-s-u5); min-height: 16px; font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-side-list .wd-body-stat-row .wd-body-stat-s { min-width: 0; font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-side-list .wd-body-stat-row .wd-body-stat-w { flex: none; margin-left: auto; min-width: 0; text-align: right; font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-side-list .wd-body-stat-row.on { background: var(--wd-accent-soft); box-shadow: inset 2px 0 0 var(--wd-accent); }
.wd-side-list .wd-body-stat-row.on .wd-body-nav-t { font-weight: 600; }

/* 学术公式与图片图题 */
.wd-rd-math { display: inline; padding: 0 var(--wd-s-u1); border-radius: var(--wd-r-xs); }
.wd-rd-math .katex { font-size: 1.04em; }
.wd-rd-mathblock { margin: var(--wd-s-3) 0; padding: var(--wd-s-u10) var(--wd-s-2); text-align: center; overflow-x: auto; border-radius: var(--wd-r-sm); background: color-mix(in srgb, var(--wd-bg1) 72%, transparent); }
.wd-rd-mathblock .katex-display { margin: 0; }
.wd-rd-tablecap { counter-increment: wd-tbl; margin: var(--wd-s-u14) 0 var(--wd-s-u6); text-align: center; font-size: var(--wd-fs-ui); line-height: 1.6; font-weight: 600; color: var(--wd-text); cursor: text; }
.wd-rd-tablecap .wd-tbl-num::before { content: "表 " counter(wd-tbl); }
.wd-rd-tablecap.is-xref-target { border-radius: var(--wd-r-xs); box-shadow: 0 0 0 3px var(--wd-accent-soft); background: var(--wd-accent-soft); transition: background .25s ease, box-shadow .25s ease; }
.wd-rd-tablenote { margin: var(--wd-s-1) 0 var(--wd-s-3); font-size: var(--wd-fs-pane); line-height: 1.6; color: var(--wd-text2); text-align: left; cursor: text; }
.wd-rd-tablenote .wd-tbl-note-label { font-weight: 600; color: var(--wd-text2); }
.wd-rd-tablenote .wd-tbl-note-ph { color: var(--wd-text3); }
.wd-rd-tablenote .wd-tbl-note-text:hover, .wd-rd-tablenote .wd-tbl-note-ph:hover { text-decoration: underline dotted var(--wd-border); text-underline-offset: 3px; }
.wd-rd-tablenote.ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 2px; border-radius: var(--wd-r-xs); }
.wd-rd-tablecap.ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 2px; border-radius: var(--wd-r-xs); }
/* 题注占位与可编辑提示 */
.wd-caption-text, .wd-caption-ph { cursor: text; }
.wd-caption-ph { color: var(--wd-text3); font-weight: 400; }
.wd-caption-text:hover, .wd-caption-ph:hover { text-decoration: underline dotted var(--wd-border); text-underline-offset: 3px; }
.wd-caption-host-editing { visibility: hidden !important; }
.wd-caption-editor { position: fixed; z-index: 10082; box-sizing: border-box; margin: 0; padding: 0 var(--wd-s-u2); text-align: center; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; outline: none; font-size: var(--wd-fs-ui); line-height: 1.6; color: var(--wd-text2); background: var(--wd-bg); box-shadow: 0 1px 0 var(--wd-accent), 0 0 0 2px var(--wd-accent-soft); border-radius: var(--wd-r-xs); }
.wd-caption-editor.is-table { color: var(--wd-text); font-weight: 600; }
.wd-caption-editor.is-figure { color: var(--wd-text2); font-weight: 400; }
.wd-caption-editor.is-tablenote { text-align: left; color: var(--wd-text2); font-weight: 400; font-size: var(--wd-fs-pane); }
.wd-caption-edit-prefix { font-weight: 600; color: var(--wd-text); white-space: pre; }
.wd-caption-edit-text { outline: none; white-space: pre-wrap; caret-color: var(--wd-accent); }
.wd-caption-edit-text.is-empty::before { content: attr(data-placeholder); color: var(--wd-text3); font-weight: 400; pointer-events: none; }
.wd-rd-figure-img { display: block; max-width: 100%; max-height: 520px; margin: 0 auto var(--wd-s-u10); border-radius: var(--wd-r-sm); object-fit: contain; background: var(--wd-bg2); }
.wd-rd-figure-img.is-loading { display: block; width: 100%; height: 96px; visibility: hidden; }
.wd-rd-figure-img.is-missing { display: inline-block; min-width: 120px; min-height: 36px; padding: var(--wd-s-2) var(--wd-s-3); color: var(--wd-text3); font-size: var(--wd-fs-pane); background: var(--wd-bg2); }
.wd-rd-figure[data-missing-image] figcaption::after { content: "（原图缺失）"; color: var(--wd-text3); }

/* 注释卡片（正文处弹出，替代右栏激活） */
.wd-comment-pop { position: fixed; z-index: 10085; display: flex; flex-direction: column; gap: var(--wd-s-u6); width: 360px; max-width: calc(100vw - 20px); max-height: min(480px, calc(100vh - 20px)); overflow: hidden; padding: var(--wd-s-u10); background: var(--wd-panel); background-color: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-pop-soft); backdrop-filter: blur(14px) saturate(1.1); -webkit-backdrop-filter: blur(14px) saturate(1.1); font-family: var(--wd-font-ui); font-size: var(--wd-fs-pane); line-height: 1.45; color: var(--wd-text); isolation: isolate; }
.wd-comment-pop-head { display: flex; align-items: center; gap: var(--wd-s-u6); padding: 0 var(--wd-s-u1) var(--wd-s-u1); }
.wd-comment-pop-title { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-comment-pop-x { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); cursor: pointer; }
.wd-comment-pop-x:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-comment-pop-quote { padding: var(--wd-s-1) var(--wd-s-2); border-left: 2px solid var(--wd-border); border-radius: var(--wd-r-xs); background: var(--wd-bg1); font-size: var(--wd-fs-pane); color: var(--wd-text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-comment-pop-text { width: 100%; min-height: 84px; max-height: 220px; resize: vertical; padding: var(--wd-s-u7) var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); line-height: 1.55; outline: none; box-sizing: border-box; }
.wd-comment-pop-text:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-comment-pop-preview { padding: var(--wd-s-1) var(--wd-s-u6); border-radius: var(--wd-r-xs); background: var(--wd-bg1); font-size: var(--wd-fs-micro); color: var(--wd-text3); line-height: 1.5; word-break: break-word; }
.wd-comment-pop-foot { display: flex; align-items: center; gap: var(--wd-s-2); padding-top: var(--wd-s-u7); border-top: 1px solid var(--wd-border-soft); }
.wd-comment-pop-pm { width: 100%; min-height: 96px; max-height: 240px; overflow-y: auto; box-sizing: border-box; padding: var(--wd-s-u7) var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); transition: var(--wd-t);; }
.wd-comment-pop-pm:focus-within { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-comment-pm { min-height: 80px; outline: none; font-size: var(--wd-fs-ui); line-height: 1.6; color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-comment-pm p { margin: 0 0 var(--wd-s-1); }
.wd-comment-pm p:last-child { margin-bottom: 0; }
.wd-note-cite { display: inline; padding: var(--wd-s-u1) var(--wd-s-1); margin: 0 var(--wd-s-u1); border-radius: var(--wd-r-xs); background: var(--wd-accent-soft); color: var(--wd-accent); font-size: .94em; border-bottom: 1px dotted var(--wd-accent); cursor: pointer; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.wd-note-cite[data-form="ibid"] { background: var(--wd-comment-soft); color: var(--wd-comment); border-bottom-color: var(--wd-comment); }
.wd-note-cite:hover { filter: brightness(.97); }
.wd-note-cite.ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-comment-rendered { min-height: 0; padding: var(--wd-s-u5) var(--wd-s-2); cursor: pointer; white-space: pre-wrap; word-break: break-word; }
.wd-comment-rendered:hover { border-color: var(--wd-border); background: var(--wd-bg); }
.wd-comment-rendered.is-empty { color: var(--wd-text3); font-style: italic; }
.wd-comment-locator { display: flex; flex-direction: column; gap: var(--wd-s-u3); padding: var(--wd-s-u6) var(--wd-s-2) var(--wd-s-u2); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-comment-locator-in { width: 100%; box-sizing: border-box; height: 28px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: var(--wd-fs-pane); outline: none; }
.wd-comment-locator-in:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }

/* 编辑器内查找 / 替换条 */
.wd-findbar { position: sticky; top: 0; z-index: 20; display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-1); margin: 0 0 var(--wd-s-2); padding: var(--wd-s-u5) var(--wd-s-u6); background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); box-shadow: var(--wd-shadow-2); }
.wd-find-input { flex: 0 1 138px; min-width: 90px; height: 24px; padding: 0 var(--wd-s-u7); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: var(--wd-fs-pane); outline: none; }
.wd-find-input:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-find-count { min-width: 42px; text-align: center; font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.wd-find-sep { width: 1px; height: 16px; margin: 0 var(--wd-s-u2); background: var(--wd-border-soft); }
.wd-find-btn { display: inline-flex; align-items: center; justify-content: center; height: 24px; padding: 0 var(--wd-s-u7); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: var(--wd-fs-pane); line-height: 1; cursor: pointer; white-space: nowrap; }
.wd-find-btn:hover:not(:disabled) { background: var(--wd-hover); }
.wd-find-btn:disabled { opacity: .4; cursor: default; }
.wd-find-icon { width: 24px; padding: 0; }
.wd-find-hit { background: var(--wd-find-bg); border-radius: var(--wd-r-xs); }
.wd-find-hit.is-active { background: var(--wd-accent); color: var(--wd-on-accent); }
/* 夹注编辑：前后文字输入 + 拖放定位光标 */
.wd-rich-cite-extra { display: grid; grid-template-columns: 1fr 1fr; gap: var(--wd-s-u6); padding: var(--wd-s-u7) var(--wd-s-2) var(--wd-s-1); }
.wd-rich-cite-extra label { display: flex; flex-direction: column; gap: var(--wd-s-u3); font-size: var(--wd-fs-micro); color: var(--wd-text3); min-width: 0; }
.wd-rich-cite-extra .wd-rich-cite-locator-field { grid-column: 1 / -1; }
.wd-rich-cite-preview-wrap { margin: var(--wd-s-u2) var(--wd-s-2) 0; padding: var(--wd-s-u7) var(--wd-s-u9); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); }
.wd-rich-cite-preview-label { font-size: var(--wd-fs-micro); color: var(--wd-text3); margin-bottom: var(--wd-s-u3); }
.wd-rich-cite-preview { font-size: var(--wd-fs-ui); line-height: 1.6; color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-rich-cite-preview.is-empty { color: var(--wd-text3); font-size: var(--wd-fs-pane); }
.wd-rich-cite-hint { margin-top: var(--wd-s-1); font-size: var(--wd-fs-micro); line-height: 1.5; color: var(--wd-text3); }
.wd-rich-ref-pop { width: 360px; max-height: 470px; }
.wd-rich-cite-textin { width: 100%; height: 26px; padding: 0 var(--wd-s-u6); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: var(--wd-fs-pane); outline: none; }
.wd-rich-cite-textin:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-drop-caret { position: fixed; z-index: 10087; width: 2px; background: var(--wd-accent); border-radius: var(--wd-r-xs); pointer-events: none; box-shadow: 0 0 0 1px color-mix(in srgb, var(--wd-accent) 15%, transparent); animation: wd-drop-blink .9s steps(1,end) infinite; }
@keyframes wd-drop-blink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0; } }
.wd-drop-hint { position: fixed; z-index: 10088; padding: var(--wd-s-u3) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-tip-bg); color: var(--wd-tip-fg); font-size: var(--wd-fs-micro); line-height: 1.45; white-space: nowrap; pointer-events: none; box-shadow: 0 2px 8px color-mix(in srgb, var(--wd-tip-bg) 22%, transparent); }
.wd-rich-pm.is-material-drop { border-radius: var(--wd-r-sm); box-shadow: 0 0 0 2px var(--wd-accent-ring); background: color-mix(in srgb, var(--wd-accent) 3%, transparent); }
.wd-rich-pm.is-material-just-dropped { animation: wd-material-drop-pulse .72s ease-out; }
@keyframes wd-material-drop-pulse { 0% { box-shadow: 0 0 0 3px var(--wd-accent-ring); } 100% { box-shadow: 0 0 0 0 transparent; } }
.wd-rich-pm .wd-rd-cite.is-cite-drop { outline: 2px solid var(--wd-accent); outline-offset: 1px; background: var(--wd-accent-soft); }

/* ── ② 大纲中栏：与章节 / 全文一致的外框 + 规划稿富文本 + 行内笔记链接 ── */
.wd-org-board-rich { overflow: hidden; }
.wd-plan-chrome { flex: none; display: flex; flex-direction: column; gap: 0; padding: var(--wd-s-u6) var(--wd-s-u10); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg); }
.wd-plan-chrome .wd-plan-toolbar { padding: 0 var(--wd-s-u1); }
.wd-plan-rich-toolbar.wd-rich-toolbar { padding: 0; }
.wd-rich-note-label { display: inline-flex; align-items: center; gap: var(--wd-s-u3); }
.wd-rich-note-label .wd-ic { display: inline-flex; color: var(--wd-accent); }
.wd-rich-primary.wd-rich-note-btn { color: var(--wd-text); }
.wd-org-board-rich .wd-plan-scroll { flex: 1 1 0; min-height: 0; overflow-y: auto; }
.wd-org-board-rich .wd-board-head { padding: var(--wd-s-3) var(--wd-s-6) var(--wd-s-1); }
.wd-org-board-rich .wd-board-title-input { height: 32px; max-width: min(460px, calc(100% - 88px)); margin: calc(-1 * var(--wd-s-u2)) 0 calc(-1 * var(--wd-s-u2)) calc(-1 * var(--wd-s-u6)); padding: var(--wd-s-u2) var(--wd-s-u6); font-size: var(--wd-fs-stat); font-weight: 700; line-height: 1.45; }
.wd-org-board-rich .wd-plan-paper { flex: none; max-width: none; overflow: visible; padding: 0 var(--wd-s-6) var(--wd-s-u28); }
.wd-org-board-rich .wd-plan-foot { flex: none; padding: var(--wd-s-u5) var(--wd-s-3) var(--wd-s-u7); border-top: 1px solid var(--wd-border-soft); border-radius: 0 0 var(--wd-r-lg) var(--wd-r-lg); background: var(--wd-bg); }
.wd-plan-foot.wd-editor-foot { gap: var(--wd-s-2); }
.wd-plan-foot-note { font-size: var(--wd-fs-pane); color: var(--wd-text3); white-space: nowrap; }
.wd-plan-foot-sep { flex: none; font-size: var(--wd-fs-pane); color: var(--wd-text3); opacity: .55; }
.wd-plan-foot .wd-draft-words { font-size: var(--wd-fs-pane); }
.wd-plan-setting-btn.has-value { color: var(--wd-accent); background: var(--wd-accent-soft); border-color: transparent; }
.wd-plan-setting-btn.has-value:hover { color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-plan-goto-btn { white-space: nowrap; }
.wd-plan-setpop { gap: var(--wd-s-u7); }
.wd-plan-setpop-head { display: flex; align-items: baseline; gap: var(--wd-s-u6); min-width: 0; }
.wd-plan-setpop-target { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-plan-setpop .wd-plan-field.wide { flex: none; }
.wd-plan-setpop .wd-plan-field.narrow { flex: none; width: 132px; }
.wd-plan-setpop .wd-textarea { width: 100%; min-height: 68px; box-sizing: border-box; resize: vertical; font-size: var(--wd-fs-ui); line-height: 1.6; }
.wd-plan-setpop .wd-input { width: 100%; box-sizing: border-box; height: 30px; font-size: var(--wd-fs-ui); }

/* 规划小节：富文本宿主 */
.wd-plan-rich-host { position: relative; margin-top: var(--wd-s-u5); border-radius: var(--wd-r-sm); transition: var(--wd-t);; }
.wd-plan-rich-host.is-note-over { background: color-mix(in srgb, var(--wd-accent) 5%, transparent); box-shadow: 0 0 0 2px var(--wd-accent-ring, color-mix(in srgb, var(--wd-accent) 24%, transparent)); }
.wd-plan-rich-mount { position: relative; min-height: 32px; }
.wd-plan-rich-mount .wd-rich-pm,
.wd-plan-static { outline: none; color: var(--wd-text); font-family: var(--wd-font-body); font-size: var(--wd-fs-lead); line-height: 1.85; white-space: pre-wrap; word-break: break-word; }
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
.wd-plan-rich-mount .wd-rich-pm blockquote { margin: 0 0 .6em; padding: var(--wd-s-u2) 0 var(--wd-s-u2) var(--wd-s-3); border-left: 3px solid var(--wd-border); color: var(--wd-text2); }
.wd-plan-rich-mount .wd-rich-pm code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .92em; background: var(--wd-bg2); border-radius: var(--wd-r-xs); padding: var(--wd-s-u1) var(--wd-s-1); }
.wd-plan-rich-mount .wd-rich-pm a { color: var(--wd-accent); text-decoration: underline; text-underline-offset: 2px; }
.wd-plan-rich-mount .wd-rich-pm hr { border: 0; border-top: 1px solid var(--wd-border-soft); margin: .9em 0; }
.wd-plan-rich-mount .wd-rich-pm table { width: 100%; border-collapse: collapse; margin: 0 0 .6em; font-size: .95em; }
.wd-plan-rich-mount .wd-rich-pm td, .wd-plan-rich-mount .wd-rich-pm th { border: 1px solid var(--wd-border); padding: var(--wd-s-1) var(--wd-s-2); vertical-align: top; }
.wd-plan-rich-mount .wd-rich-pm th { background: var(--wd-bg1); font-weight: 600; }
.wd-plan-rich-mount .wd-rich-pm ::selection { background: var(--wd-accent-ring); }

/* 行内笔记链接：正文同色 + 强调色下划线 + 行内浅底，区别于普通文字，又不是灰色辅助信息 */
.wd-plan-rich-mount .wd-rd-note,
.wd-plan-static .wd-rd-note {
  display: inline; padding: 0 var(--wd-s-u2); border-radius: var(--wd-r-xs);
  color: var(--wd-text); font-weight: 500; text-decoration-line: underline; text-decoration-style: solid;
  text-decoration-color: color-mix(in srgb, var(--wd-accent) 50%, transparent); text-decoration-thickness: 1.5px; text-underline-offset: 3px; text-decoration-skip-ink: auto;
  background: color-mix(in srgb, var(--wd-accent) 5%, transparent); cursor: pointer;
  box-decoration-break: clone; -webkit-box-decoration-break: clone;
  transition: var(--wd-t);;
}
.wd-plan-rich-mount .wd-rd-note::before,
.wd-plan-static .wd-rd-note::before {
  content: ''; display: inline-block; width: 5px; height: 5px; margin: 0 var(--wd-s-1) var(--wd-s-u1) var(--wd-s-u1); border-radius: 50%;
  background: var(--wd-accent); opacity: .62; vertical-align: middle;
}
.wd-plan-rich-mount .wd-rd-note:hover,
.wd-plan-static .wd-rd-note:hover { color: var(--wd-accent); background: var(--wd-accent-soft); text-decoration-color: var(--wd-accent); }
.wd-plan-rich-host .wd-rd-note.is-dragging { opacity: .55; }
.wd-plan-rich-mount .wd-rd-note:hover::before, .wd-plan-static .wd-rd-note:hover::before { opacity: 1; }
.wd-plan-rich-mount .wd-rich-pm .ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; border-radius: var(--wd-r-xs); }

/* ③ 章节右栏的规划页：更紧凑的字号，保留同一套富文本与行内笔记链接 */
.wd-mat-planpaper .wd-plan-rich-host { margin-top: var(--wd-s-u3); }
.wd-mat-planpaper .wd-plan-rich-mount .wd-rich-pm,
.wd-mat-planpaper .wd-plan-static { font-size: var(--wd-fs-ui); line-height: 1.75; }
.wd-mat-planpaper .wd-plan-rich-mount { min-height: 26px; }
.wd-plan-sec.is-active > .wd-plan-sec-head .wd-plan-sec-title { color: var(--wd-text); }
.wd-plan-sec-head-acts { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); }
.wd-plan-sec-head-acts .wd-plan-addbtn { width: 22px; height: 22px; opacity: .55; }
.wd-plan-sec:hover .wd-plan-sec-head-acts .wd-plan-addbtn, .wd-plan-sec-head-acts .wd-plan-addbtn:focus-visible { opacity: 1; }
@media (max-width: 900px) {
  .wd-org-board-rich .wd-board-head, .wd-org-board-rich .wd-plan-paper { padding-left: var(--wd-s-4); padding-right: var(--wd-s-4); }
}
/* —— A6 ② 行内笔记链接：降为轻标记（细左线 + 极淡底、小半号字），让视觉重心回到作者自己的规划正文 —— */
.wd-plan-rich-mount .wd-rd-note,
.wd-plan-static .wd-rd-note {
  display: inline; padding: 0 var(--wd-s-u5) 0 var(--wd-s-u6); border-radius: 0 var(--wd-r-xs) var(--wd-r-xs) 0;
  color: var(--wd-text2); font-weight: 400; font-size: .92em; text-decoration: none;
  background: color-mix(in srgb, var(--wd-comment) 4%, transparent);
  box-shadow: inset 2px 0 0 color-mix(in srgb, var(--wd-comment) 38%, transparent);
  cursor: pointer; box-decoration-break: clone; -webkit-box-decoration-break: clone; transition: var(--wd-t);
}
.wd-plan-rich-mount .wd-rd-note::before,
.wd-plan-static .wd-rd-note::before {
  content: ''; display: inline-block; width: 4px; height: 4px; margin: 0 var(--wd-s-1) var(--wd-s-u1) 0; border-radius: 50%;
  background: var(--wd-comment); opacity: .45; vertical-align: middle;
}
.wd-plan-rich-mount .wd-rd-note:hover,
.wd-plan-static .wd-rd-note:hover { color: var(--wd-comment); background: var(--wd-comment-soft); box-shadow: inset 2px 0 0 var(--wd-comment); }
/* —— ④ 全文纸面开头的文章 / 书籍标题（= 项目名称，可就地修改，与顶栏同一数据源） —— */
.wd-book-head { padding: var(--wd-s-u10) 0 var(--wd-s-u26); text-align: center; }
/* 选择器带 .wd-app 前缀：压过「.wd-app button { font: inherit }」（否则书名会退回继承的 16px 正文字号） */
.wd-app .wd-book-title { display: inline-block; max-width: 100%; margin: 0; padding: var(--wd-s-1) var(--wd-s-u10); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text); font-family: var(--wd-font-body); font-size: var(--wd-fs-book); font-weight: 650; line-height: 1.4; letter-spacing: .5px; text-align: center; white-space: normal; overflow-wrap: anywhere; cursor: text; }
.wd-app .wd-book-title:hover { background: var(--wd-hover); }
.wd-app .wd-book-title:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 2px; }
.wd-book-subtitle { margin-top: var(--wd-s-2); font-family: var(--wd-font-body); font-size: var(--wd-fs-lead); line-height: 1.6; color: var(--wd-text2); }
.wd-book-title-en { margin-top: var(--wd-s-u2); font-family: var(--wd-font-body); font-size: var(--wd-fs-lead); line-height: 1.5; letter-spacing: .2px; color: var(--wd-text2); }
/* 题名编辑弹窗：三行实时排版预览（主标题 / 副标题 / 英文标题） */
.wd-title-modal .wd-form-hint { margin-bottom: var(--wd-s-u4); font-size: var(--wd-fs-caption); line-height: 1.6; color: var(--wd-text2); }
.wd-title-preview { margin-top: var(--wd-s-u3); padding: var(--wd-s-u6) var(--wd-s-5); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); text-align: center; }
.wd-title-preview-cap { margin-bottom: var(--wd-s-u4); font-size: var(--wd-fs-micro); letter-spacing: .4px; color: var(--wd-text3); }
.wd-title-preview-main { font-family: var(--wd-font-body); font-size: var(--wd-fs-book); font-weight: 650; line-height: 1.4; letter-spacing: .5px; color: var(--wd-text); overflow-wrap: anywhere; }
.wd-title-preview-main.is-empty { color: var(--wd-text3); font-weight: 400; }
.wd-title-preview-sub { margin-top: var(--wd-s-u2); font-family: var(--wd-font-body); font-size: var(--wd-fs-lead); line-height: 1.5; color: var(--wd-text2); }
.wd-title-preview-en { margin-top: var(--wd-s-u2); font-family: var(--wd-font-body); font-size: var(--wd-fs-lead); line-height: 1.5; letter-spacing: .2px; color: var(--wd-text2); }

/* ── 本机文字体检 + 统一用词（第二批 #5） ── */
.wd-lint-head .wd-side-count.is-warn { color: var(--wd-warn); }
.wd-lint-hint { padding: var(--wd-s-1) var(--wd-s-u2); font-size: var(--wd-fs-pane); color: var(--wd-text2); line-height: 1.6; }
.wd-lint-list { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-app .wd-lint-row { display: flex; flex-direction: column; align-items: stretch; gap: var(--wd-s-u2); width: 100%; padding: var(--wd-s-u6) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-pane); line-height: 1.5; text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-app .wd-lint-row:hover { border-color: var(--wd-accent-ring); background: var(--wd-accent-soft); }
.wd-app .wd-lint-row:focus-visible { outline: 2px solid var(--wd-accent-ring); outline-offset: 1px; }
.wd-app .wd-lint-row.is-compact { padding: var(--wd-s-u5) var(--wd-s-u7); }
.wd-lint-row-top { display: flex; align-items: center; gap: var(--wd-s-u5); min-width: 0; }
.wd-lint-tag { flex: 0 0 auto; padding: 0 var(--wd-s-u5); border-radius: var(--wd-r-xs); font-size: var(--wd-fs-micro); line-height: 1.7; font-weight: 600; }
.wd-lint-tag.is-terminology { color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-lint-tag.is-punctuation { color: var(--wd-warn); background: color-mix(in srgb, var(--wd-warn) 14%, transparent); }
.wd-lint-tag.is-typo { color: var(--wd-comment); background: var(--wd-comment-soft); }
.wd-lint-chap { flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-lint-match { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--wd-text); }
.wd-lint-problem { color: var(--wd-text); overflow-wrap: anywhere; }
.wd-lint-suggest { color: var(--wd-text2); font-size: var(--wd-fs-pane); overflow-wrap: anywhere; }
.wd-lint-quote { color: var(--wd-text3, var(--wd-text2)); font-size: var(--wd-fs-micro); line-height: 1.5; overflow-wrap: anywhere; }
.wd-lint-more { display: flex; align-items: center; gap: var(--wd-s-2); margin-top: var(--wd-s-u5); }
.wd-lint-more-hint { font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-lint-modal-inner { display: flex; flex-direction: column; min-height: 120px; }
.wd-lint-modal-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); margin-bottom: var(--wd-s-2); }
.wd-lint-modal-list { display: flex; flex-direction: column; gap: var(--wd-s-u6); max-height: 52vh; overflow: auto; padding-right: var(--wd-s-u2); }
.wd-lint-empty { padding: var(--wd-s-u22) var(--wd-s-2); text-align: center; font-size: var(--wd-fs-ui); color: var(--wd-text2); }
.wd-term-rows { display: flex; flex-direction: column; gap: var(--wd-s-u6); max-height: 46vh; overflow: auto; padding-right: var(--wd-s-u2); }
.wd-term-row { display: flex; align-items: center; gap: var(--wd-s-u6); }
.wd-term-row .wd-input { flex: 1 1 0; min-width: 0; font-size: var(--wd-fs-pane); }
.wd-term-row .wd-input[data-term-field="term"] { flex: 0 0 150px; font-weight: 600; }

/* ── 第三批 #6 写作节奏与统计 · 会话计时 · 统稿分批继续（01d 末尾追加） ── */
.wd-proj-rhythm { display: flex; align-items: center; gap: var(--wd-s-1); margin-top: var(--wd-s-u6); font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-proj-rhythm .wd-ic { color: var(--wd-accent); opacity: .8; }
.wd-side-rhythm { display: flex; align-items: center; gap: var(--wd-s-u6); width: 100%; margin: 0 0 var(--wd-s-2); padding: var(--wd-s-u7) var(--wd-s-u9); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-sm); cursor: pointer; text-align: left; transition: var(--wd-t); }
.wd-side-rhythm:hover { border-color: var(--wd-accent-ring); background: var(--wd-accent-soft); color: var(--wd-text); }
.wd-side-rhythm .wd-ic { color: var(--wd-accent); opacity: .8; flex: none; }
.wd-side-rhythm-main { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-side-rhythm-go { font-size: var(--wd-fs-caption); color: var(--wd-text3); flex: none; }
.wd-session-timer { font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; margin-right: var(--wd-s-2); }
.wd-session-timer:empty { display: none; }
.wd-ms-continue { margin-left: var(--wd-s-2); vertical-align: middle; }
.wd-ms-deferred { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1) 0; }
.wd-ws-modal { display: flex; flex-direction: column; gap: var(--wd-s-1); min-height: 120px; }
.wd-ws-summary { padding: var(--wd-s-1) 0 var(--wd-s-u2); }
.wd-ws-today { display: flex; align-items: baseline; gap: var(--wd-s-u10); flex-wrap: wrap; font-size: var(--wd-fs-mid); color: var(--wd-text); }
.wd-ws-today b { font-weight: 650; }
.wd-ws-streak { display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-accent); background: var(--wd-accent-soft); border-radius: 999px; padding: var(--wd-s-u2) var(--wd-s-u9); }
.wd-ws-streak.idle { color: var(--wd-text3); background: transparent; padding-left: 0; }
.wd-ws-sub { margin-top: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-ws-sec { margin-top: var(--wd-s-u14); }
.wd-ws-sec-h { display: flex; align-items: baseline; justify-content: space-between; gap: var(--wd-s-2); font-size: var(--wd-fs-sub); color: var(--wd-text); margin-bottom: var(--wd-s-u6); }
.wd-ws-sec-sub { font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-ws-bars { display: flex; align-items: flex-end; gap: var(--wd-s-u3); height: 118px; padding: var(--wd-s-u6) var(--wd-s-u2) 0; border-bottom: 1px solid var(--wd-border-soft); }
.wd-ws-barcol { flex: 1 1 0; height: 100%; display: flex; align-items: flex-end; min-width: 0; }
.wd-ws-bar { width: 100%; border-radius: 3px 3px 1px 1px; background: transparent; }
.wd-ws-barcol.has .wd-ws-bar { background: color-mix(in srgb, var(--wd-accent) 55%, transparent); }
.wd-ws-barcol.is-today.has .wd-ws-bar { background: var(--wd-accent); }
.wd-ws-barcol.is-today { background: color-mix(in srgb, var(--wd-accent) 7%, transparent); border-radius: 3px 3px 0 0; }
.wd-ws-axis { display: flex; justify-content: space-between; margin-top: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-ws-chlist { display: flex; flex-direction: column; gap: var(--wd-s-1); max-height: 190px; overflow: auto; padding-right: var(--wd-s-u2); }
.wd-ws-chrow { display: flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-pane); color: var(--wd-text2); min-height: 22px; }
.wd-ws-chrow.is-empty { color: var(--wd-text3); }
.wd-ws-chtitle { flex: 0 0 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-ws-chtrack { flex: 1 1 0; height: 8px; border-radius: 999px; background: var(--wd-bg-soft); overflow: hidden; }
.wd-ws-chtrack > i { display: block; height: 100%; border-radius: inherit; background: color-mix(in srgb, var(--wd-accent) 62%, transparent); }
.wd-ws-chnum { flex: 0 0 56px; text-align: right; font-variant-numeric: tabular-nums; color: var(--wd-text3); }
.wd-ws-slots { display: flex; flex-direction: column; gap: var(--wd-s-u6); }
.wd-ws-slot { display: flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-ws-slot-label { flex: 0 0 150px; }
.wd-ws-slot.is-best .wd-ws-slot-label { color: var(--wd-accent); font-weight: 600; }
.wd-ws-slot-track { flex: 1 1 0; height: 9px; border-radius: 999px; background: var(--wd-bg-soft); overflow: hidden; }
.wd-ws-slot-track > i { display: block; height: 100%; border-radius: inherit; background: color-mix(in srgb, var(--wd-accent) 45%, transparent); }
.wd-ws-slot.is-best .wd-ws-slot-track > i { background: var(--wd-accent); }
.wd-ws-slot-num { flex: 0 0 60px; text-align: right; font-variant-numeric: tabular-nums; color: var(--wd-text3); }
.wd-ws-empty { margin: var(--wd-s-3) 0; padding: var(--wd-s-u10) var(--wd-s-3); border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-md); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-ws-empty-inline { font-size: var(--wd-fs-pane); color: var(--wd-text3); }

/* ── 第三批 #7：专注模式 2.0（浮条 / 段落聚焦 / 真正全屏） ── */
.wd-focus-dock { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 45; display: flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-u5) var(--wd-s-u6); border-radius: 999px; background: var(--wd-bg-elev, var(--wd-bg)); border: 1px solid var(--wd-border-soft); box-shadow: var(--wd-shadow-3); opacity: .62; transition: opacity .18s ease; max-width: calc(100vw - 32px); }
.wd-focus-dock:hover, .wd-focus-dock:focus-within { opacity: 1; }
.wd-focus-chip { display: inline-flex; align-items: center; gap: var(--wd-s-u5); height: 26px; padding: 0 var(--wd-s-u10); border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-sm); cursor: pointer; white-space: nowrap; }
.wd-focus-chip:hover { background: var(--wd-bg-soft); color: var(--wd-text); }
.wd-focus-chip.on { color: var(--wd-accent, var(--wd-text)); background: var(--wd-accent-ring, var(--wd-bg-soft)); border-color: var(--wd-border-soft); }
.wd-focus-chip .wd-ic { opacity: .7; flex: 0 0 auto; }
.wd-focus-chip.on .wd-ic { opacity: 1; }
.wd-rich-pm > .wd-focus-dim { opacity: .3; transition: opacity .18s ease; }
.wd-rich-pm > .wd-focus-dim:hover { opacity: .78; }
.wd-app.is-focus-full .wd-topbar { display: none; }
.wd-app.is-focus-full .wd-center { padding-top: 0; }
.wd-app.is-focus .wd-session-timer { opacity: .5; }
.wd-app:fullscreen { background: var(--wd-bg, #fbf8f2); }
.wd-app:fullscreen .wd-topbar { display: none; }
@media (prefers-reduced-motion: reduce) { .wd-focus-dock, .wd-rich-pm > .wd-focus-dim, .wd-focus-chip { transition: none; } }

/* ── 第三批 #3：右栏 AI 对话抽屉 ── */
.wd-mat-body.is-ai { padding: 0; overflow: hidden; display: flex; flex-direction: column; }
.wd-ai-chat { display: flex; flex-direction: column; min-height: 0; flex: 1; width: 100%; }
.wd-ai-modes { display: flex; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-u10) var(--wd-s-u6); border-bottom: 1px solid var(--wd-border-soft); flex: 0 0 auto; }
.wd-ai-mode { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: var(--wd-s-u5); height: 28px; border: 1px solid transparent; border-radius: var(--wd-r-sm, 7px); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-sm); cursor: pointer; }
.wd-ai-mode:hover { background: var(--wd-bg-soft); color: var(--wd-text); }
.wd-ai-mode.on { background: var(--wd-accent-ring, var(--wd-bg-soft)); border-color: var(--wd-border-soft); color: var(--wd-accent, var(--wd-text)); font-weight: 600; }
.wd-ai-context { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-u7) var(--wd-s-u10) var(--wd-s-2); border-bottom: 1px solid var(--wd-border-soft); flex: 0 0 auto; font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-ai-context.is-notes { display: flex; align-items: flex-start; gap: var(--wd-s-u6); line-height: 1.5; }
.wd-ai-context.is-notes .wd-ai-context-label { padding-top: var(--wd-s-u1); }
.wd-ai-context-label { color: var(--wd-text3); margin-right: var(--wd-s-u2); white-space: nowrap; }
.wd-ai-chip { display: inline-flex; align-items: center; gap: var(--wd-s-1); height: 22px; padding: 0 var(--wd-s-u7); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; opacity: .62; }
.wd-ai-chip:hover:not(:disabled) { border-color: var(--wd-text3); color: var(--wd-text2); }
.wd-ai-chip.on { opacity: 1; background: var(--wd-accent-ring, var(--wd-bg-soft)); color: var(--wd-text); }
.wd-ai-chip:disabled { cursor: not-allowed; opacity: .35; }
.wd-ai-chip-n { font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-ai-list { flex: 1; min-height: 0; overflow-y: auto; padding: var(--wd-s-u10) var(--wd-s-u10) var(--wd-s-3); display: flex; flex-direction: column; gap: var(--wd-s-u10); }
.wd-ai-empty { padding: var(--wd-s-2) var(--wd-s-u2) var(--wd-s-1); color: var(--wd-text2); }
.wd-ai-empty-t { display: flex; align-items: center; gap: var(--wd-s-u6); font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); margin-bottom: var(--wd-s-u6); }
.wd-ai-empty-s { font-size: var(--wd-fs-pane); line-height: 1.65; color: var(--wd-text2); margin-bottom: var(--wd-s-u10); }
.wd-ai-quicks { display: flex; flex-direction: column; gap: var(--wd-s-u6); }
.wd-ai-quick { text-align: left; padding: var(--wd-s-u6) var(--wd-s-u9); border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-md); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); line-height: 1.45; cursor: pointer; }
.wd-ai-quick:hover { border-style: solid; background: var(--wd-bg-soft); color: var(--wd-text); }
.wd-ai-msg { display: flex; flex-direction: column; gap: var(--wd-s-u6); max-width: 100%; }
.wd-ai-msg.is-user { align-self: flex-end; max-width: 88%; background: var(--wd-bg-soft); border: 1px solid var(--wd-border-soft); border-radius: 12px 12px 4px 12px; padding: var(--wd-s-u7) var(--wd-s-u10); }
.wd-ai-msg.is-assistant { align-self: stretch; }
.wd-ai-msg .wd-ai-text { font-size: var(--wd-fs-ui); line-height: 1.72; color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-ai-msg.is-assistant .wd-ai-text { padding: var(--wd-s-2) var(--wd-s-u10); border-radius: var(--wd-r-md); background: var(--wd-bg-soft); border: 1px solid var(--wd-border-soft); }
.wd-ai-msg.is-assistant .wd-ai-text.is-waiting { color: var(--wd-text3); }
.wd-ai-msg.is-assistant .wd-ai-text.is-waiting:empty::before { content: '正在思考…'; }
.wd-ai-msg.is-error .wd-ai-text { border-color: var(--wd-error); }
.wd-ai-err { display: flex; align-items: flex-start; gap: var(--wd-s-u5); font-size: var(--wd-fs-pane); line-height: 1.5; color: var(--wd-error); }
.wd-ai-err-bar { padding: var(--wd-s-u6) var(--wd-s-3); border-top: 1px solid var(--wd-border-soft); }
.wd-ai-cite { display: inline; padding: 0 var(--wd-s-u2); margin: 0 var(--wd-s-u1); border: 0; border-radius: 3px; background: var(--wd-accent-ring, var(--wd-bg-soft)); color: var(--wd-accent, #3b6ea5); font: inherit; font-size: var(--wd-fs-micro); font-weight: 600; vertical-align: 1px; cursor: pointer; }
.wd-ai-cite:hover { text-decoration: underline; }
.wd-ai-sources { display: flex; flex-direction: column; gap: var(--wd-s-u3); padding: var(--wd-s-u6) var(--wd-s-2); border-radius: var(--wd-r-md); background: var(--wd-bg); border: 1px solid var(--wd-border-soft); }
.wd-ai-sources-head { display: flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); margin-bottom: var(--wd-s-u1); }
.wd-ai-source { display: flex; align-items: baseline; gap: var(--wd-s-u5); text-align: left; padding: var(--wd-s-u2) var(--wd-s-u3); border: 0; border-radius: 4px; background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); line-height: 1.45; cursor: pointer; }
.wd-ai-source:hover { background: var(--wd-bg-soft); color: var(--wd-text); }
.wd-ai-source-n { flex: 0 0 auto; font-size: var(--wd-fs-micro); color: var(--wd-accent, #3b6ea5); font-variant-numeric: tabular-nums; }
.wd-ai-source-t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-ai-sug-list { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-ai-suggest { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); padding: var(--wd-s-2) var(--wd-s-u9); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-ai-sug-head { display: flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-accent, var(--wd-text)); }
.wd-ai-sug-reason { font-weight: 400; color: var(--wd-text2); margin-left: var(--wd-s-1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-ai-sug-orig { font-size: var(--wd-fs-pane); line-height: 1.55; color: var(--wd-text3); text-decoration: line-through; text-decoration-color: var(--wd-border-soft); white-space: pre-wrap; word-break: break-word; padding: var(--wd-s-1) var(--wd-s-u6); border-radius: 4px; background: var(--wd-bg-soft); }
.wd-ai-sug-arrow { font-size: var(--wd-fs-micro); color: var(--wd-text3); text-align: center; line-height: 1; }
.wd-ai-sug-rev { font-size: var(--wd-fs-sub); line-height: 1.6; color: var(--wd-text); white-space: pre-wrap; word-break: break-word; padding: var(--wd-s-u5) var(--wd-s-u7); border-radius: 4px; background: var(--wd-accent-ring, var(--wd-bg-soft)); }
.wd-ai-sug-foot { display: flex; justify-content: flex-end; margin-top: var(--wd-s-u2); }
.wd-ai-composer { flex: 0 0 auto; padding: var(--wd-s-2) var(--wd-s-u10) var(--wd-s-u10); border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg); display: flex; flex-direction: column; gap: var(--wd-s-u6); }
.wd-ai-input { width: 100%; box-sizing: border-box; resize: none; min-height: 46px; max-height: 140px; padding: var(--wd-s-u7) var(--wd-s-u9); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg-soft); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); line-height: 1.5; outline: none; }
.wd-ai-input:focus { border-color: var(--wd-accent, var(--wd-text3)); box-shadow: 0 0 0 2px var(--wd-accent-ring, transparent); }
.wd-ai-composer-foot { display: flex; align-items: center; gap: var(--wd-s-1); }
.wd-ai-hint { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-ai-clear { width: 24px; height: 24px; }
.wd-ai-send { display: inline-flex; align-items: center; gap: var(--wd-s-1); }
@media (prefers-reduced-motion: reduce) { .wd-ai-mode, .wd-ai-chip, .wd-ai-quick, .wd-ai-source { transition: none; } }

/* ═══════════════════ 第二批 #6 / #9 / #17：全窗口壳、统一三栏、专注 2.1、双域设置 ═══════════════════ */
/* #6 占满 DSH 窗口的视觉独立写作台壳 */
/* #8 界面密度：紧凑（data-density=compact；只收紧间距/控件高度/表单字号，不改纸面与导出） */
/* #8 界面密度选项卡片（设置 → 外观） */
.wd-density-opts { display: flex; gap: var(--wd-s-2); flex-wrap: wrap; margin: var(--wd-s-1) 0 var(--wd-s-u6); }
.wd-density-opt { flex: 1 1 190px; display: flex; flex-direction: column; align-items: flex-start; gap: var(--wd-s-u2); padding: var(--wd-s-2) var(--wd-s-u10); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); cursor: pointer; text-align: left; }
.wd-density-opt b { font-size: var(--wd-fs-ui); }
.wd-density-opt span { font-size: var(--wd-fs-caption); color: var(--wd-text2); line-height: 1.4; }
.wd-density-opt.is-active { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-root[data-density="compact"] { --wd-ctl-h: 24px; }
.wd-root[data-density="compact"] .wd-topbar { padding: var(--wd-s-u18) var(--wd-s-u14) var(--wd-s-2); column-gap: var(--wd-s-2); }
.wd-root[data-density="compact"] .wd-btn { height: 24px; padding: 0 var(--wd-s-2); font-size: var(--wd-fs-pane); gap: var(--wd-s-1); }
.wd-root[data-density="compact"] .wd-btn-sm { height: 22px; padding: 0 var(--wd-s-u7); font-size: var(--wd-fs-caption); }
.wd-root[data-density="compact"] .wd-input { height: 26px; font-size: var(--wd-fs-pane); }
.wd-root[data-density="compact"] .wd-pane-head { padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-u5); }
.wd-root[data-density="compact"] .wd-outline .wd-pane-head, .wd-root[data-density="compact"] .wd-org-head { padding: var(--wd-s-u7) var(--wd-s-2) var(--wd-s-u5); }
.wd-root[data-density="compact"] .wd-set-field { margin: var(--wd-s-u2) 0 var(--wd-s-u5); gap: var(--wd-s-u2); }
.wd-root[data-density="compact"] .wd-set-stack { margin-bottom: var(--wd-s-u5); }
.wd-root[data-density="compact"] .wd-set-check { line-height: 1.4; }
.wd-root[data-density="compact"] .wd-ac-issue { padding: var(--wd-s-u3) var(--wd-s-u2); line-height: 1.4; }
.wd-root[data-density="compact"] .wd-data-sub { line-height: 1.45; }
/* 设置：顶栏右侧的安静齿轮（不再是左下角浮片） */
.wd-app .wd-settings-btn { color: var(--wd-text3); }
.wd-app .wd-settings-btn:hover, .wd-app .wd-settings-btn:focus-visible { color: var(--wd-accent); background: var(--wd-hover); }
/* #9 三栏统一壳：栏头 / 竖轨 / 分隔条 / 右侧面板 */
.wd-pane-head-u { flex: none; display: flex; align-items: center; gap: var(--wd-s-u6); padding: var(--wd-s-u10) var(--wd-s-3) var(--wd-s-2); min-height: 38px; }
.wd-pane-head-u .wd-pane-title { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-pane-head-u .wd-scope-chip { flex: none; }
.wd-pane-head-u .grow { flex: 1; min-width: 4px; }
.wd-pane-head-u .wd-pane-close { flex: none; }
.wd-lib-body.notes3 { gap: var(--wd-s-u10); padding: var(--wd-s-u10) var(--wd-s-3) var(--wd-s-3); align-items: stretch; }
.wd-lib-body.notes3 > .wd-note-nav { flex: 0 0 auto; min-width: 220px; max-width: 340px; padding: 0 0 var(--wd-s-u14); overflow: hidden; display: flex; flex-direction: column; }
.wd-lib-body.notes3 > .wd-note-nav > .wd-note-nav-head-u { margin: 0; padding: var(--wd-s-u10) var(--wd-s-2) var(--wd-s-2) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); }
.wd-lib-body.notes3 .wd-note-nav-close { display: inline-flex; margin-left: 0; }
.wd-lib-body.notes3 > .wd-note-nav > .wd-note-nav-sec, .wd-lib-body.notes3 > .wd-note-nav > .wd-note-nav-list, .wd-lib-body.notes3 > .wd-note-nav > div:not(.wd-note-nav-head-u) { padding-left: var(--wd-s-u10); padding-right: var(--wd-s-u10); }
.wd-lib-body.notes3 > .wd-left-col { flex: 1 1 auto; min-width: 280px; max-width: none; }
.wd-lib-body.notes3 > .wd-lib-right { flex: 0 0 auto; min-width: 280px; max-width: 480px; min-height: 0; display: flex; flex-direction: column; background: var(--wd-bg1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); overflow: hidden; }
.wd-lib-right > .wd-lib-right-head { padding: var(--wd-s-u10) var(--wd-s-2) var(--wd-s-2) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); }
.wd-lib-right > .wd-lib-detail { flex: 1 1 auto; min-height: 0; border: 0; border-radius: 0; }
.wd-lib-right > .wd-lib-detail-empty { flex: 1 1 auto; }
.wd-lib-body.notes3 > .wd-wd-rail-u, .wd-lib-body.notes3 > .wd-rail-u { align-self: stretch; display: none; border-radius: var(--wd-r-md); border: 1px solid var(--wd-border-soft); background: var(--wd-bg1); width: 30px; }
.wd-lib-body.notes3.nav-collapsed > .wd-rail-u[data-pane-rail="left"] { display: inline-flex; }
.wd-lib-body.notes3.right-collapsed > .wd-rail-u[data-pane-rail="right"] { display: inline-flex; }
.wd-lib-body.notes3.nav-collapsed > .wd-split-left, .wd-lib-body.notes3.right-collapsed > .wd-split-right { display: none; }
.wd-root[data-narrow] .wd-lib-body.notes3 > .wd-rail-u, .wd-root[data-narrow] .wd-lib-body.notes3 > .wd-split { display: none !important; }
.wd-root[data-narrow] .wd-lib-body.notes3.nav-collapsed > .wd-note-nav { display: none; }
.wd-root[data-narrow] .wd-lib-body.notes3.right-collapsed > .wd-lib-right { display: none; }
.wd-root[data-narrow="2"] .wd-lib-body.notes3 > .wd-left-col { flex: 1 1 auto; }
/* 统一分隔条：默认极淡握柄，悬停高亮，双击复位 */
.wd-split { flex: none; width: 6px; margin-left: calc(-1 * var(--wd-s-u3)); margin-right: calc(-1 * var(--wd-s-u3)); cursor: col-resize; }
.wd-split::after { content: ''; position: absolute; top: 50%; left: 2px; width: 2px; height: 26px; margin-top: calc(-1 * var(--wd-s-u13)); border-radius: 2px; background: var(--wd-border-soft); opacity: .55; transition: var(--wd-t); }
.wd-split:hover::after, .wd-split:active::after, body.wd-col-resizing .wd-split::after { opacity: 1; height: 42px; margin-top: calc(-1 * var(--wd-s-u21)); background: var(--wd-accent); }

/* #17 专注模式 2.1：两侧竖轨隐藏，边缘把手 / 覆盖侧栏 */
.wd-app.is-focus .wd-ws > .wd-rail { display: none !important; }
.wd-focus-edge { display: none; }
.wd-app.is-focus .wd-focus-edge { position: absolute; top: 50%; z-index: 31; transform: translateY(-50%); display: flex; align-items: center; justify-content: center; width: 18px; height: 76px; padding: 0; border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg-elev, var(--wd-bg)); color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-micro); letter-spacing: 2px; writing-mode: vertical-rl; cursor: pointer; opacity: .38; box-shadow: var(--wd-shadow-2); transition: opacity .16s ease, color .16s ease; }
.wd-app.is-focus .wd-focus-edge.is-left { left: 4px; }
.wd-app.is-focus .wd-focus-edge.is-right { right: 4px; }
.wd-app.is-focus .wd-focus-edge:hover, .wd-app.is-focus .wd-focus-edge:focus-visible, .wd-app.is-focus .wd-focus-edge.on { opacity: 1; color: var(--wd-accent); }
.wd-focus-overlay { position: absolute; inset: 0; z-index: 34; display: flex; align-items: stretch; }
.wd-focus-overlay.is-left { justify-content: flex-start; }
.wd-focus-overlay.is-right { justify-content: flex-end; }
.wd-focus-overlay-backdrop { position: absolute; inset: 0; padding: 0; border: 0; background: var(--wd-scrim-soft, rgba(30, 24, 16, .16)); cursor: pointer; }
.wd-focus-pane { position: relative; z-index: 1; width: min(320px, 86%); height: 100%; min-height: 0; display: flex; flex-direction: column; background: var(--wd-bg); overflow: hidden; box-shadow: var(--wd-shadow-3); }
.wd-focus-overlay.is-left .wd-focus-pane { border-right: 1px solid var(--wd-border); }
.wd-focus-overlay.is-right .wd-focus-pane { border-left: 1px solid var(--wd-border); }
.wd-focus-pane > .wd-left, .wd-focus-pane > .wd-outline, .wd-focus-pane > .wd-materials, .wd-focus-pane > .wd-body-checks { width: 100% !important; max-width: none !important; flex: 1 1 auto !important; min-height: 0; border: 0; }
.wd-focus-dock { max-width: calc(100vw - 24px); flex-wrap: wrap; justify-content: center; row-gap: var(--wd-s-u3); }
.wd-focus-dock-tip { padding: 0 var(--wd-s-u6) 0 var(--wd-s-2); font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; }
.wd-focus-dock-sep { width: 1px; height: 16px; margin: 0 var(--wd-s-u2); background: var(--wd-border-soft); }
.wd-focus-exit { color: var(--wd-text2); border-color: var(--wd-border-soft); }
.wd-focus-exit:hover { color: var(--wd-err, #b4533a); border-color: var(--wd-err, #b4533a); background: transparent; }

/* #8 双域设置弹窗 */
.wd-set-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: var(--wd-s-u10) var(--wd-s-3); }
@media (max-width: 640px) { .wd-set-grid2 { grid-template-columns: 1fr; } }

/* #16 全局统一 AI 助手抽屉 + AI 对话笔记 */
.wd-ai-global-btn { display: inline-flex; align-items: center; gap: var(--wd-s-u5); height: 28px; padding: 0 var(--wd-s-u10); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-accent-soft, var(--wd-bg1)); color: var(--wd-accent); font: inherit; font-size: var(--wd-fs-pane); font-weight: 600; cursor: pointer; transition: var(--wd-t); }
.wd-ai-global-btn:hover { border-color: var(--wd-accent); background: var(--wd-bg1); }
.wd-ai-drawer-layer { position: fixed; inset: 0; z-index: 92; display: flex; justify-content: flex-end; }
.wd-ai-drawer-backdrop { position: absolute; inset: 0; background: var(--wd-scrim-soft, rgba(30, 24, 16, .18)); }
.wd-ai-drawer { position: relative; z-index: 1; width: min(470px, 94vw); height: 100%; display: flex; flex-direction: column; background: var(--wd-bg); border-left: 1px solid var(--wd-border); box-shadow: var(--wd-shadow-drawer); }
.wd-ai-drawer-body { flex: 1 1 auto; min-height: 0; height: 100%; display: flex; flex-direction: column; }
.wd-ai-drawer-head { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-3) var(--wd-s-3) var(--wd-s-u10) var(--wd-s-4); border-bottom: 1px solid var(--wd-border-soft); }
.wd-ai-drawer-title { display: inline-flex; align-items: center; gap: var(--wd-s-u6); font-size: var(--wd-fs-title); font-weight: 700; color: var(--wd-text); white-space: nowrap; }
.wd-ai-drawer-mark { display: inline-flex; color: var(--wd-accent); }
.wd-ai-drawer-scope { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: var(--wd-s-u2) var(--wd-s-2); border-radius: 999px; background: var(--wd-bg-soft, var(--wd-bg1)); color: var(--wd-text2); font-size: var(--wd-fs-micro); }
.wd-ai-ctx-chips { display: flex; flex-wrap: wrap; gap: var(--wd-s-u5); padding: var(--wd-s-2) var(--wd-s-4) var(--wd-s-1); }
.wd-ai-ctx-chip { display: inline-flex; align-items: center; gap: var(--wd-s-u5); max-width: 100%; padding: var(--wd-s-u2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg1); font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-ai-ctx-chip b { font-weight: 600; color: var(--wd-text3); }
.wd-ai-ctx-chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 180px; }
.wd-ai-drawer-tools { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-u6); padding: var(--wd-s-u6) var(--wd-s-4) var(--wd-s-2); }
.wd-ai-quick-tasks { display: flex; flex-wrap: wrap; gap: var(--wd-s-u6); flex: 1 1 220px; }
.wd-ai-quick-task { display: inline-flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-u9); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; }
.wd-ai-quick-task:hover { color: var(--wd-accent); border-color: var(--wd-accent); background: var(--wd-accent-soft, var(--wd-bg1)); }
.wd-ai-quick-task.is-action { border-style: dashed; color: var(--wd-accent); }
.wd-ai-inc-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-u5); padding: 0 var(--wd-s-4) var(--wd-s-u6); }
.wd-ai-ctx-label { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-ai-inc-chip { display: inline-flex; align-items: center; gap: var(--wd-s-u3); padding: var(--wd-s-u2) var(--wd-s-2); border: 1px dashed var(--wd-border-soft); border-radius: 999px; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; }
.wd-ai-inc-chip.is-on { border-style: solid; color: var(--wd-accent); background: var(--wd-accent-soft, var(--wd-bg1)); }
.wd-ai-inc-chip.is-disabled { opacity: .45; cursor: not-allowed; }
.wd-ai-attach { display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text2); cursor: pointer; white-space: nowrap; }
.wd-note-ai-src { margin: var(--wd-s-1) 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); font-size: var(--wd-fs-caption); color: var(--wd-text2); }
.wd-note-ai-src > summary { padding: var(--wd-s-u5) var(--wd-s-u9); cursor: pointer; list-style: none; display: flex; align-items: center; gap: var(--wd-s-1); color: var(--wd-text2); }
.wd-note-ai-src-body { padding: var(--wd-s-u2) var(--wd-s-u9) var(--wd-s-2); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-note-ai-row { display: flex; gap: var(--wd-s-2); align-items: baseline; }
.wd-note-ai-row .k { flex: none; width: 64px; color: var(--wd-text3); }
.wd-note-ai-row .v { flex: 1 1 auto; min-width: 0; color: var(--wd-text); overflow-wrap: anywhere; }
.wd-note-ai-refs { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); }
.wd-note-ai-ref { display: inline-flex; align-items: center; padding: var(--wd-s-u1) var(--wd-s-u7); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg2); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-micro); }
button.wd-note-ai-ref { cursor: pointer; }
button.wd-note-ai-ref:hover { color: var(--wd-accent); border-color: var(--wd-accent); }
.wd-note-ai-src-note { color: var(--wd-text3); line-height: 1.5; }
.wd-ai-drawer-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: var(--wd-s-1) var(--wd-s-4) var(--wd-s-3); }
.wd-ai-drawer .wd-ai-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
.wd-ai-drawer .wd-ai-composer { margin: 0 var(--wd-s-3) var(--wd-s-3); padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); }
.wd-ai-drawer .wd-ai-input { width: 100%; min-height: 62px; max-height: 160px; resize: vertical; border: 0; background: transparent; color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); line-height: 1.55; outline: none; }
.wd-ai-drawer .wd-ai-msg-actions { display: flex; justify-content: flex-end; margin-top: var(--wd-s-u6); }
.wd-ai-mini { display: inline-flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-u2) var(--wd-s-u7); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; }
.wd-ai-mini:hover { color: var(--wd-accent); border-color: var(--wd-accent); }
@media (max-width: 640px) { .wd-ai-drawer { width: 100vw; } }


/* ── #11 / #12 导出格式设置、规范检查、Word 版式预览 ── */
.wd-style-tab .wd-set-inline { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-u6); margin: 0; }
.wd-style-tab .wd-set-inline .wd-input { flex: none; width: auto; min-width: 0; max-width: 110px; }
.wd-style-tab .wd-set-inline .wd-set-check { white-space: nowrap; font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-style-rule-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: var(--wd-s-u2) var(--wd-s-u10); margin: var(--wd-s-u2) 0 var(--wd-s-2); }
.wd-style-rule-grid .wd-set-check { font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-ac-block { gap: var(--wd-s-u6); }
.wd-ac-profile-line { font-size: var(--wd-fs-micro); color: var(--wd-text3); line-height: 1.5; padding: 0 var(--wd-s-u2) var(--wd-s-u2); overflow-wrap: anywhere; }
.wd-ac-group { display: flex; flex-direction: column; gap: var(--wd-s-u3); }
.wd-ac-group-h { display: flex; align-items: center; gap: var(--wd-s-u5); width: 100%; padding: var(--wd-s-u3) var(--wd-s-u2); border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); font-weight: 600; text-align: left; cursor: pointer; }
.wd-ac-group-h:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-ac-group-h .wd-side-count { margin-left: auto; font-weight: 400; }
.wd-ac-group.is-collapsed .wd-ac-group-h { opacity: .85; }
.wd-ac-group-list { display: flex; flex-direction: column; gap: var(--wd-s-u2); padding-left: var(--wd-s-3); border-left: 2px solid var(--wd-border-soft); }
.wd-ac-issue { display: flex; align-items: flex-start; gap: var(--wd-s-u6); padding: var(--wd-s-1) var(--wd-s-u2); font-size: var(--wd-fs-pane); line-height: 1.5; }
.wd-ac-issue + .wd-ac-issue { border-top: 1px dashed var(--wd-border-soft); }
.wd-ac-sev { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; margin-top: var(--wd-s-u1); border-radius: 50%; font-size: var(--wd-fs-sev); font-weight: 700; line-height: 1; }
.wd-ac-sev.is-block { background: var(--wd-error, #c0392b); color: var(--wd-on-accent); }
.wd-ac-sev.is-warn { background: var(--wd-warn, #b7791f); color: var(--wd-on-accent); }
.wd-ac-sev.is-info { background: var(--wd-bg3, #ddd); color: var(--wd-text2); }
.wd-ac-issue-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-u1); }
/* 整行可点：能定位的一键跳正文，其余打开说明弹窗；按钮外观完全融入列表行 */
button.wd-ac-issue-main { align-items: stretch; margin: calc(var(--wd-s-u2) * -1) 0; padding: var(--wd-s-u2) 0; border: 0; border-radius: var(--wd-r-sm); background: transparent; font: inherit; text-align: left; color: inherit; cursor: pointer; }
button.wd-ac-issue-main:hover .wd-ac-issue-title { color: var(--wd-accent); }
button.wd-ac-issue-main:focus-visible { outline: 2px solid var(--wd-accent-ring); outline-offset: 2px; }
.wd-ac-issue-title { color: var(--wd-text); font-weight: 500; overflow-wrap: anywhere; transition: color var(--wd-dur) var(--wd-ease); }
.wd-ac-issue-loc { color: var(--wd-text3); font-size: var(--wd-fs-micro); overflow-wrap: anywhere; }
.wd-ac-issue-detail { color: var(--wd-text2); font-size: var(--wd-fs-caption); line-height: 1.55; overflow-wrap: anywhere; }
.wd-ac-issue-actions { flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--wd-s-1); max-width: 46%; }
.wd-ac-issue-actions .wd-linkbtn { font-size: var(--wd-fs-micro); }
.wd-ac-checkmark { display: inline-flex; align-items: center; gap: var(--wd-s-u3); font-size: var(--wd-fs-micro); color: var(--wd-text2); white-space: nowrap; }
.wd-ac-more { align-self: flex-start; font-size: var(--wd-fs-micro); }
/* 规范检查 · 问题说明弹窗 */
.wd-ac-detail { display: flex; flex-direction: column; gap: var(--wd-s-u7); font-size: var(--wd-fs-pane); line-height: 1.6; color: var(--wd-text2); }
.wd-ac-detail-head { display: flex; align-items: center; gap: var(--wd-s-u5); }
.wd-ac-detail-sev { font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .02em; }
.wd-ac-detail-sev.is-block { color: var(--wd-error, #c0392b); }
.wd-ac-detail-sev.is-warn { color: var(--wd-warn, #b7791f); }
.wd-ac-detail-sev.is-info { color: var(--wd-text3); }
.wd-ac-detail-title { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); overflow-wrap: anywhere; }
.wd-ac-detail-loc { font-size: var(--wd-fs-caption); color: var(--wd-text3); overflow-wrap: anywhere; }
.wd-ac-detail-body { color: var(--wd-text2); overflow-wrap: anywhere; }
.wd-ac-detail-howto { color: var(--wd-text); }
.wd-ac-detail-hint { padding: var(--wd-s-u6) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-bg1); border: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-caption); color: var(--wd-text2); overflow-wrap: anywhere; }
.wd-ac-detail-check { display: inline-flex; align-items: center; gap: var(--wd-s-u5); font-size: var(--wd-fs-pane); color: var(--wd-text); cursor: pointer; }
.wd-ac-modal { display: flex; flex-direction: column; gap: var(--wd-s-u10); }
.wd-ac-modal-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2); }
.wd-ac-modal-sum { font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-ac-modal-list { max-height: 58vh; overflow-y: auto; display: flex; flex-direction: column; gap: var(--wd-s-u10); }
.wd-ac-modal .wd-ac-group-list { padding-left: 0; border-left: 0; gap: var(--wd-s-1); }
.wd-ac-modal .wd-ac-issue { padding: var(--wd-s-u6) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-ac-modal .wd-ac-issue + .wd-ac-issue { border-top: 1px solid var(--wd-border-soft); }
.wd-wp { display: flex; flex-direction: column; gap: var(--wd-s-u10); }
.wd-wp-head { font-size: var(--wd-fs-pane); color: var(--wd-text2); line-height: 1.6; }
.wd-wp-head b { color: var(--wd-text); }
.wd-wp-hint { font-size: var(--wd-fs-micro); color: var(--wd-text3); margin-top: var(--wd-s-u2); }
.wd-wp-warnings { margin: var(--wd-s-u6) 0 0; padding-left: var(--wd-s-u18); color: var(--wd-warn); font-size: var(--wd-fs-caption); }
.wd-wp-sheet-wrap { max-height: 64vh; overflow: auto; padding: var(--wd-s-u14); background: var(--wd-bg2); border-radius: var(--wd-r-md); }
.wd-wp-sheet { min-height: 560px; }
.wd-wp-linenums { position: absolute; left: 8px; top: 24px; white-space: pre; line-height: 2.2; text-align: right; color: #9a9a9a; font-family: monospace; user-select: none; }


/* ── #4 表格编辑：列宽拖拽把手、选区高亮、学术三线表外观 ── */
.wd-rich-pm .tableWrapper { overflow-x: auto; }
.wd-rich-pm .resize-cursor { cursor: col-resize; }
.wd-rich-pm .column-resize-handle { position: absolute; right: -2px; top: 0; bottom: 0; width: 4px; background: var(--wd-accent); pointer-events: none; }
.wd-rich-pm .selectedCell { position: relative; background: var(--wd-accent-soft) !important; }
.wd-rich-editor .wd-rich-pm table, .wd-rich-chapter-mount .wd-rich-pm table, .wd-plan-rich-mount .wd-rich-pm table { border: 1px solid var(--wd-border); }
.wd-rich-editor .wd-rich-pm td, .wd-rich-editor .wd-rich-pm th,
.wd-rich-chapter-mount .wd-rich-pm td, .wd-rich-chapter-mount .wd-rich-pm th,
.wd-plan-rich-mount .wd-rich-pm td, .wd-plan-rich-mount .wd-rich-pm th { border: 1px solid var(--wd-border); padding: var(--wd-s-u5) var(--wd-s-2); }
.wd-rich-editor .wd-rich-pm th, .wd-rich-chapter-mount .wd-rich-pm th, .wd-plan-rich-mount .wd-rich-pm th { background: var(--wd-bg1); font-weight: 600; }
.wd-rich-editor .wd-rich-pm table .selectedCell, .wd-rich-chapter-mount .wd-rich-pm table .selectedCell, .wd-plan-rich-mount .wd-rich-pm table .selectedCell { background: var(--wd-accent-soft) !important; }
/* 可选「三线表」：导出格式里把表格样式选回三线表时，编辑器同步显示三线外观 */
.wd-app[data-table-style="three-line"] .wd-rich-editor .wd-rich-pm table, .wd-app[data-table-style="three-line"] .wd-rich-chapter-mount .wd-rich-pm table, .wd-app[data-table-style="three-line"] .wd-plan-rich-mount .wd-rich-pm table { border: 0; border-top: 1.5px solid var(--wd-text); border-bottom: 1.5px solid var(--wd-text); }
.wd-app[data-table-style="three-line"] .wd-rich-editor .wd-rich-pm td, .wd-app[data-table-style="three-line"] .wd-rich-editor .wd-rich-pm th,
.wd-app[data-table-style="three-line"] .wd-rich-chapter-mount .wd-rich-pm td, .wd-app[data-table-style="three-line"] .wd-rich-chapter-mount .wd-rich-pm th { border: 0; border-bottom: 1px solid var(--wd-border-soft); }
.wd-app[data-table-style="three-line"] .wd-rich-editor .wd-rich-pm th, .wd-app[data-table-style="three-line"] .wd-rich-chapter-mount .wd-rich-pm th { border-bottom: 1px solid var(--wd-text); background: transparent; }
.wd-app[data-table-style="three-line"] .wd-rich-editor .wd-rich-pm tr:last-child td, .wd-app[data-table-style="three-line"] .wd-rich-chapter-mount .wd-rich-pm tr:last-child td { border-bottom: 0; }


/* ── 第七轮：AI 任务记录独立页面（项目级 ai-tasks.json） ── */
.wd-aitasks { display: flex; flex-direction: column; gap: var(--wd-s-2); min-height: 320px; }
.wd-aitasks-hero-t { display: flex; align-items: center; gap: var(--wd-s-u6); font-size: var(--wd-fs-title); font-weight: 650; }
.wd-aitasks-hero-s { margin-top: var(--wd-s-u2); color: var(--wd-text3); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-aitasks-tools { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-aitasks-kind { width: auto; max-width: 280px; }
.wd-aitasks-list { display: flex; flex-direction: column; gap: var(--wd-s-2); max-height: 58vh; overflow: auto; padding-right: var(--wd-s-u2); }
.wd-aitasks-empty { padding: var(--wd-s-5) var(--wd-s-3); text-align: center; color: var(--wd-text3); font-size: var(--wd-fs-pane); border: 1px dashed var(--wd-border); border-radius: var(--wd-r-sm); }
.wd-aitasks-error { color: var(--wd-error); font-size: var(--wd-fs-pane); margin-bottom: var(--wd-s-2); }
.wd-aitask { flex: none; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); padding: var(--wd-s-2) var(--wd-s-3); }
.wd-aitask.is-open { border-color: var(--wd-border); background: var(--wd-bg); }
.wd-aitask.is-bad { border-left: 2px solid var(--wd-error); }
.wd-aitask-head { display: flex; align-items: flex-start; gap: var(--wd-s-2); }
.wd-aitask-main { flex: 1 1 auto; min-width: 0; }
.wd-aitask-title { display: flex; align-items: center; gap: var(--wd-s-u6); flex-wrap: wrap; }
.wd-aitask-label { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-aitask-status { padding: 0 var(--wd-s-u5); border-radius: 999px; font-size: var(--wd-fs-caption); line-height: 1.7; }
.wd-aitask-status.is-ok { color: var(--wd-ok); background: color-mix(in srgb, var(--wd-ok) 14%, transparent); }
.wd-aitask-status.is-bad { color: var(--wd-error); background: color-mix(in srgb, var(--wd-error) 14%, transparent); }
.wd-aitask-meta { margin-top: var(--wd-s-u2); color: var(--wd-text3); font-size: var(--wd-fs-pane); line-height: 1.5; word-break: break-word; }
.wd-aitask-scope { margin-top: var(--wd-s-u1); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.5; word-break: break-word; }
.wd-aitask-acts { display: flex; align-items: center; gap: var(--wd-s-u2); flex: none; }
.wd-aitask-detail { margin-top: var(--wd-s-2); padding-top: var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); }
.wd-aitask-sec-t { margin: var(--wd-s-2) 0 var(--wd-s-u1); color: var(--wd-text3); font-size: var(--wd-fs-pane); font-weight: 600; }
.wd-aitask-pre { margin: 0; padding: var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-bg1); color: var(--wd-text2); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--wd-fs-pane); line-height: 1.6; white-space: pre-wrap; word-break: break-word; max-height: 240px; overflow: auto; }

/* ── R3：项目级助手工作区（开关 assistantWorkspaceV2；带底色的旧抽屉 / 右栏原样保留） ── */
.wd-aw-layer { position: fixed; inset: 0; z-index: 93; display: flex; justify-content: flex-end; }
.wd-aw-backdrop { position: absolute; inset: 0; background: var(--wd-scrim-soft, rgba(30, 22, 12, .18)); }
.wd-aw-sheet { position: relative; z-index: 1; width: min(460px, 96vw); height: 100%; display: flex; flex-direction: column; background: var(--wd-bg); border-left: 1px solid var(--wd-border); box-shadow: var(--wd-shadow-drawer); color: var(--wd-text); font-size: var(--wd-fs-ui); }
/* 覆盖层助手面板左缘的拖宽手柄（停靠形态用 .wd-split-ai） */
.wd-aw-resize { position: absolute; z-index: 4; top: 0; bottom: 0; left: -5px; width: 10px; cursor: col-resize; touch-action: none; }
.wd-aw-resize::after { content: ''; position: absolute; top: 0; bottom: 0; left: 4px; width: 2px; background: transparent; transition: var(--wd-t); }
.wd-aw-resize:hover::after, .wd-aw-resize:focus-visible::after, body.wd-col-resizing .wd-aw-resize::after { background: var(--wd-accent); }
.wd-aw-resize:focus-visible { outline: none; }
.wd-split-ai:focus-visible { outline: none; }
.wd-split-ai:focus-visible::after { background: var(--wd-accent); opacity: 1; }
.wd-aw-head { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-3) var(--wd-s-3) var(--wd-s-2) var(--wd-s-4); border-bottom: 1px solid var(--wd-border-soft); }
.wd-aw-head-main { flex: 1 1 auto; min-width: 0; }
.wd-aw-title { display: inline-flex; align-items: center; gap: var(--wd-s-u6); font-size: var(--wd-fs-title); font-weight: 700; }
.wd-aw-project { margin-top: var(--wd-s-u3); color: var(--wd-text2); font-size: var(--wd-fs-pane); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-aw-head-actions { display: flex; align-items: center; gap: var(--wd-s-u5); flex: none; }
.wd-aw-session-bar, .wd-aw-object-bar { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-u6); padding: var(--wd-s-u7) var(--wd-s-4); border-bottom: 1px solid var(--wd-border-soft); }
.wd-aw-object-bar { background: var(--wd-bg1); }
.wd-aw-kicker { color: var(--wd-text3); font-size: var(--wd-fs-pane); font-weight: 600; flex: none; }
.wd-aw-select { min-width: 0; max-width: 100%; flex: 1 1 180px; height: 30px; padding: 0 var(--wd-s-u6); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); }
.wd-aw-session-date, .wd-aw-object-fp { color: var(--wd-text3); font-size: var(--wd-fs-caption); white-space: nowrap; }
.wd-aw-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: var(--wd-s-2) var(--wd-s-3); display: flex; flex-direction: column; gap: var(--wd-s-2); background: var(--wd-bg1); }
.wd-aw-empty { margin: auto; padding: var(--wd-s-4) var(--wd-s-2); text-align: center; max-width: 330px; }
.wd-aw-empty-t { font-weight: 650; color: var(--wd-text); }
.wd-aw-empty-s { margin-top: var(--wd-s-u6); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.65; }
.wd-aw-msg { max-width: 90%; padding: var(--wd-s-u10) var(--wd-s-2); border-radius: var(--wd-r-md); }
.wd-aw-msg.is-user { align-self: flex-end; background: var(--wd-accent-soft); }
.wd-aw-msg.is-assistant { align-self: stretch; max-width: 100%; padding-left: var(--wd-s-2); border-left: 2px solid var(--wd-accent-ring); background: var(--wd-bg); }
.wd-aw-msg.is-assistant.is-live { border-left-color: var(--wd-accent); color: var(--wd-text2); }
.wd-aw-msg.is-error { border-left-color: var(--wd-error); }
.wd-aw-who { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-u5); margin-bottom: var(--wd-s-u3); color: var(--wd-text3); font-size: var(--wd-fs-caption); font-weight: 600; }
.wd-aw-object-tag, .wd-aw-model-tag { padding: 0 var(--wd-s-u5); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); font-size: var(--wd-fs-caption); font-weight: 400; line-height: 1.7; }
.wd-aw-text { white-space: pre-wrap; word-break: break-word; line-height: 1.65; color: var(--wd-text); }
/* 助手回答的 Markdown 排版（shared/markdown-lite.js 渲染；用户消息仍是 pre-wrap 纯文本） */
.wd-aw-text.wd-aw-md { white-space: normal; }
.wd-aw-md > :first-child { margin-top: 0; }
.wd-aw-md > :last-child { margin-bottom: 0; }
.wd-aw-md p { margin: 0 0 var(--wd-s-u6); }
.wd-aw-md h3, .wd-aw-md h4 { margin: var(--wd-s-2) 0 var(--wd-s-u5); font-weight: 700; line-height: 1.45; color: var(--wd-text); }
.wd-aw-md h3 { font-size: var(--wd-fs-lead); }
.wd-aw-md h4 { font-size: var(--wd-fs-ui); }
.wd-aw-md ul, .wd-aw-md ol { margin: 0 0 var(--wd-s-u6); padding-left: 1.4em; }
.wd-aw-md li { margin: 0 0 var(--wd-s-u2); }
.wd-aw-md li > ul, .wd-aw-md li > ol { margin: var(--wd-s-u2) 0 0; }
.wd-aw-md blockquote { margin: 0 0 var(--wd-s-u6); padding: var(--wd-s-u2) var(--wd-s-2); border-left: 2px solid var(--wd-border-soft); color: var(--wd-text2); }
.wd-aw-md hr { margin: var(--wd-s-2) 0; border: 0; border-top: 1px solid var(--wd-border-soft); }
.wd-aw-md code { padding: 0 var(--wd-s-u3); border-radius: var(--wd-r-xs); background: var(--wd-bg1); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .92em; }
.wd-aw-md .wd-md-pre { margin: 0 0 var(--wd-s-u6); padding: var(--wd-s-u10) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-bg1); overflow-x: auto; }
.wd-aw-md .wd-md-pre code { padding: 0; background: transparent; white-space: pre; }
.wd-aw-md .wd-md-tablewrap { margin: 0 0 var(--wd-s-u6); overflow-x: auto; }
.wd-aw-md .wd-md-table { border-collapse: collapse; width: 100%; font-size: var(--wd-fs-pane); }
.wd-aw-md .wd-md-table th, .wd-aw-md .wd-md-table td { padding: var(--wd-s-u5) var(--wd-s-u10); border: 1px solid var(--wd-border-soft); text-align: left; vertical-align: top; }
.wd-aw-md .wd-md-table th { background: var(--wd-bg1); font-weight: 650; }
.wd-aw-md a { color: var(--wd-accent); text-decoration: underline; }
.wd-aw-md del { color: var(--wd-text3); }
.wd-aw-msg-error, .wd-aw-error, .wd-aw-state.is-error { color: var(--wd-error); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-aw-msg-refs { margin-top: var(--wd-s-u6); display: flex; flex-wrap: wrap; gap: var(--wd-s-u5); }
.wd-aw-msg-ref { padding: 0 var(--wd-s-u6); border-radius: 999px; background: var(--wd-bg1); color: var(--wd-text2); font-size: var(--wd-fs-caption); }
.wd-aw-section-title, .wd-aw-sec-h { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); margin-top: var(--wd-s-u6); color: var(--wd-text2); font-size: var(--wd-fs-pane); font-weight: 650; }
.wd-aw-muted { color: var(--wd-text3); font-size: var(--wd-fs-caption); font-weight: 400; line-height: 1.55; }
.wd-aw-artifact { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); overflow: hidden; }
.wd-aw-art-head { display: flex; align-items: center; gap: var(--wd-s-u6); width: 100%; padding: var(--wd-s-u10) var(--wd-s-2); border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.wd-aw-art-head:hover { background: var(--wd-bg1); }
.wd-aw-art-ic { flex: none; display: inline-flex; color: var(--wd-accent); }
.wd-aw-art-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.wd-aw-art-state { flex: none; padding: 0 var(--wd-s-u5); border-radius: 999px; background: var(--wd-bg1); color: var(--wd-text2); font-size: var(--wd-fs-caption); line-height: 1.7; }
.wd-aw-art-count, .wd-aw-art-open { flex: none; color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-aw-art-body { padding: 0 var(--wd-s-2) var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); }
.wd-aw-art-empty { margin-top: var(--wd-s-u6); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-aw-plan-text { white-space: pre-wrap; word-break: break-word; }
.wd-aw-art-issues { display: flex; flex-direction: column; gap: var(--wd-s-u7); margin-top: var(--wd-s-u7); }
.wd-aw-art-issue { padding: var(--wd-s-u7); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); line-height: 1.55; font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-aw-art-issue-head { display: flex; flex-wrap: wrap; gap: var(--wd-s-u5); align-items: center; margin-bottom: var(--wd-s-u3); color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-aw-art-tag { padding: 0 var(--wd-s-u5); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-aw-art-quote { margin-bottom: var(--wd-s-u3); padding-left: var(--wd-s-u7); border-left: 2px solid var(--wd-border); color: var(--wd-text3); }
.wd-aw-art-sug { margin-top: var(--wd-s-u3); color: var(--wd-text); }
.wd-aw-refs { flex: none; max-height: 178px; overflow-y: auto; padding: var(--wd-s-u7) var(--wd-s-4); border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg); }
.wd-aw-refs .wd-aw-sec-h { margin-top: 0; }
.wd-aw-ref-list { display: flex; flex-direction: column; gap: var(--wd-s-u6); margin-top: var(--wd-s-u6); }
.wd-aw-ref { padding: var(--wd-s-u6) var(--wd-s-u7); border-radius: var(--wd-r-sm); background: var(--wd-bg1); font-size: var(--wd-fs-caption); line-height: 1.5; }
.wd-aw-ref.is-omitted { opacity: .66; }
.wd-aw-ref-line { display: flex; align-items: baseline; flex-wrap: wrap; gap: var(--wd-s-u5); }
.wd-aw-ref-kind { flex: none; padding: 0 var(--wd-s-u5); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); }
.wd-aw-ref-title { font-weight: 600; color: var(--wd-text); }
.wd-aw-ref-title.is-link { padding: 0; border: 0; background: transparent; font: inherit; font-weight: 600; color: var(--wd-text); text-align: left; cursor: pointer; }
.wd-aw-ref-title.is-link:hover { color: var(--wd-accent); text-decoration: underline; }
/* 引用 chip：回答正文里的 [R#]（可点）与托盘 / 约定 [M#]（不可点） */
.wd-aw-cite { display: inline-flex; align-items: center; justify-content: center; min-width: 1.9em; height: 1.45em; margin: 0 var(--wd-s-u1); padding: 0 var(--wd-s-u5); border: 0; border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font: inherit; font-size: .82em; font-weight: 600; line-height: 1; vertical-align: baseline; cursor: pointer; }
.wd-aw-cite:hover { text-decoration: underline; }
.wd-aw-cite:focus-visible { outline: 2px solid var(--wd-accent-ring); outline-offset: 1px; }
.wd-aw-cite.is-mem { background: var(--wd-bg1); color: var(--wd-text2); cursor: help; }
.wd-aw-cite.is-mem:hover { text-decoration: none; }
/* P2：文献全文引用 chip 上的页码 / 小节短标 */
.wd-aw-cite-loc { margin-left: var(--wd-s-u3); font-weight: 500; opacity: .78; font-size: .9em; white-space: nowrap; }
.wd-aw-ref-cite { flex: none; cursor: default; }
.wd-aw-ref-cite:hover { text-decoration: none; }
/* 素材预览弹窗（19zc-material-peek） */
.wd-mpeek-kicker { margin-bottom: var(--wd-s-2); color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-mpeek-raw { max-height: 52vh; overflow-y: auto; padding-right: var(--wd-s-u5); font-size: var(--wd-fs-pane); line-height: 1.65; color: var(--wd-text); }
.wd-mpeek-raw .wd-note-meta { margin-bottom: var(--wd-s-2); }
.wd-mpeek-hint { margin-top: var(--wd-s-3); }
.wd-mpeek-trunc { margin: var(--wd-s-2) 0; }
.wd-mpeek-empty, .wd-mpeek-missing { color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-mpeek-quote { margin-top: var(--wd-s-3); padding: var(--wd-s-u6) var(--wd-s-2); border-left: 2px solid var(--wd-accent-ring); background: var(--wd-bg1); border-radius: 0 var(--wd-r-sm) var(--wd-r-sm) 0; }
.wd-mpeek-quote-k { margin-bottom: var(--wd-s-u3); color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-mpeek-quote-t { color: var(--wd-text2); font-size: var(--wd-fs-caption); line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
.wd-mpeek-quote-ref { margin-top: 0; }
.wd-mpeek-quote-ref .wd-mpeek-quote-t { color: var(--wd-text); font-size: var(--wd-fs-pane); line-height: 1.8; }
.wd-aw-ref-meta { color: var(--wd-text3); }
.wd-aw-ref-ex { margin-top: var(--wd-s-u3); color: var(--wd-text2); }
.wd-aw-ref-hint { margin-top: var(--wd-s-u5); color: var(--wd-text3); font-size: var(--wd-fs-caption); line-height: 1.55; }
.wd-aw-ref-locate { margin-left: auto; flex: none; padding: 0 var(--wd-s-u5); border: 0; background: transparent; color: var(--wd-accent); font: inherit; font-size: var(--wd-fs-caption); cursor: pointer; }
.wd-aw-ref-locate:hover { text-decoration: underline; }
.wd-aw-ref-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); margin-top: var(--wd-s-u6); }
.wd-aw-ref-actions .wd-aw-ref-hint { margin-top: 0; }
.wd-aw-sec-actions { display: flex; align-items: center; gap: var(--wd-s-u6); min-width: 0; }
.wd-aw-evidence-btn { padding: var(--wd-s-u3) var(--wd-s-u7); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-caption); cursor: pointer; }
.wd-aw-evidence-btn:hover { border-color: var(--wd-accent-ring); }
.wd-aw-evidence { display: flex; flex-direction: column; gap: var(--wd-s-u7); margin-top: var(--wd-s-u7); }
.wd-aw-evidence-row { display: flex; gap: var(--wd-s-u7); padding: var(--wd-s-u7); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); }
.wd-aw-evidence-n { flex: none; color: var(--wd-accent); font-size: var(--wd-fs-caption); font-weight: 650; }
.wd-aw-evidence-main { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: var(--wd-s-u3); }
.wd-aw-evidence-claim { font-weight: 600; color: var(--wd-text); line-height: 1.55; }
.wd-aw-evidence-material { white-space: pre-wrap; word-break: break-word; color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-aw-art-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); margin-top: var(--wd-s-u6); }
.wd-aw-mini-btn { padding: var(--wd-s-u3) var(--wd-s-u7); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-caption); cursor: pointer; }
.wd-aw-mini-btn:hover { border-color: var(--wd-accent-ring); }
.wd-aw-mini-btn:disabled { opacity: .5; cursor: default; }
.wd-aw-item-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-u5); margin-top: var(--wd-s-u5); }
.wd-aw-item-state { flex: none; padding: 0 var(--wd-s-u5); border-radius: 999px; background: var(--wd-bg1); color: var(--wd-text3); font-size: var(--wd-fs-caption); line-height: 1.7; }
.wd-aw-item-state.is-accepted, .wd-aw-item-state.is-applied { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-aw-item-state.is-done { background: var(--wd-ok-soft); color: var(--wd-ok); }
.wd-aw-art-issue.is-done > div:last-child { color: var(--wd-text3); text-decoration: line-through; }
.wd-aw-item-state.is-rejected { color: var(--wd-text3); text-decoration: line-through; }
.wd-aw-item-state.is-stale { color: var(--wd-error); }
.wd-aw-art-issue.is-rejected { opacity: .58; }
.wd-aw-proposal { display: flex; flex-direction: column; gap: var(--wd-s-u7); margin-top: var(--wd-s-u7); }
.wd-aw-proposal-item { padding: var(--wd-s-u7); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); font-size: var(--wd-fs-pane); line-height: 1.55; }
.wd-aw-memory { flex: none; padding: var(--wd-s-u6) var(--wd-s-4); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg); font-size: var(--wd-fs-caption); }
.wd-aw-memory-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-u6); }
.wd-aw-memory-head .wd-aw-mini-btn { margin-left: auto; }
.wd-aw-memory-preview { margin-top: var(--wd-s-u5); color: var(--wd-text2); line-height: 1.5; }
.wd-aw-memory-line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-memory-dialog { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-aw-memory-list { display: flex; flex-direction: column; gap: var(--wd-s-u6); max-height: 260px; overflow-y: auto; }
.wd-aw-memory-row { display: flex; align-items: flex-start; gap: var(--wd-s-u6); padding: var(--wd-s-u7); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); }
.wd-aw-memory-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: var(--wd-s-u3); }
.wd-aw-memory-text { color: var(--wd-text); line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
.wd-aw-memory-acts { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-u3); }
.wd-aw-memory-form { display: flex; flex-direction: column; gap: var(--wd-s-u6); padding-top: var(--wd-s-u7); border-top: 1px solid var(--wd-border-soft); }
.wd-aw-response-plan { display: flex; flex-direction: column; gap: var(--wd-s-u7); margin-top: var(--wd-s-u7); }
.wd-aw-response-tasks { display: flex; flex-direction: column; gap: var(--wd-s-u6); }
.wd-aw-response-letter { margin-top: var(--wd-s-u2); padding: var(--wd-s-u7); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); color: var(--wd-text); font-size: var(--wd-fs-pane); line-height: 1.7; }
.wd-aw-notice { margin: 0 var(--wd-s-4) var(--wd-s-u6); padding: var(--wd-s-u6) var(--wd-s-u7); border-radius: var(--wd-r-sm); background: var(--wd-accent-soft); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.5; }
.wd-aw-busy { flex: none; display: flex; align-items: center; gap: var(--wd-s-u6); padding: var(--wd-s-u6) var(--wd-s-4); background: var(--wd-accent-soft); color: var(--wd-text2); font-size: var(--wd-fs-pane); }
.wd-aw-error { margin: 0 var(--wd-s-4) var(--wd-s-u6); padding: var(--wd-s-u6) var(--wd-s-u7); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); font-size: var(--wd-fs-pane); line-height: 1.5; }
.wd-aw-task { min-height: 28px; }
.wd-aw-composer { flex: none; margin: 0 var(--wd-s-3) var(--wd-s-3); padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); }
.wd-aw-input { width: 100%; min-height: 62px; max-height: 160px; resize: vertical; border: 0; background: transparent; color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); line-height: 1.55; outline: none; }
.wd-aw-composer-foot { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-u6); margin-top: var(--wd-s-u6); }
.wd-aw-send { flex: none; }
.wd-aw-state { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--wd-s-2); padding: var(--wd-s-4); text-align: center; color: var(--wd-text2); line-height: 1.6; }
.wd-aw-state-empty { max-width: 360px; margin: 0 auto; }
.wd-aw-state-actions { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: var(--wd-s-1); margin-top: var(--wd-s-2); }
@media (max-width: 640px) { .wd-aw-sheet { width: 100vw; } .wd-aw-resize { display: none; } }
@media (prefers-reduced-motion: reduce) { .wd-aw-art-head { transition: none; } }


/* ═══════════════════ P1 设置中心（4 组 12 面板） ═══════════════════ */
.wd-settings-center-modal .wd-modal-body { padding: 0; overflow: hidden; display: flex; flex-direction: column; }
.wd-set { display: flex; flex: 1 1 auto; width: 100%; min-height: 0; height: min(590px, calc(100vh - 170px)); background: var(--wd-bg); }
.wd-set-side { flex: none; width: 196px; min-height: 0; display: flex; flex-direction: column; padding: var(--wd-s-u14) var(--wd-s-u10) var(--wd-s-u10); border-right: 1px solid var(--wd-border-soft); background: var(--wd-bg1); overflow-y: auto; }
.wd-set-group { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-u6); margin: var(--wd-s-4) var(--wd-s-u10) var(--wd-s-u5); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-set-side > .wd-set-group:first-child { margin-top: var(--wd-s-u2); }
.wd-set-group-t { font-weight: 600; letter-spacing: .02em; }
.wd-set-group-sub { max-width: 104px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-tiny); font-weight: 400; }
.wd-set-nav { flex: none; width: 100%; height: 29px; display: flex; align-items: center; padding: 0 var(--wd-s-u10); border: 0; border-radius: var(--wd-s-u6); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-ui); text-align: left; cursor: pointer; }
.wd-set-nav:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-set-nav.is-active { background: var(--wd-accent-soft); color: var(--wd-accent); font-weight: 600; }
.wd-set-main { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.wd-set-head { flex: none; padding: var(--wd-s-u21) var(--wd-s-u30) 0; }
.wd-set-title { margin: 0; font-size: var(--wd-fs-mid); font-weight: 600; line-height: 1.4; letter-spacing: .2px; }
.wd-set-lead { margin: var(--wd-s-u3) 0 0; font-size: var(--wd-fs-sub); line-height: 1.55; color: var(--wd-text2); }
.wd-settings-panel { flex: 1 1 auto; min-height: 0; max-height: none; overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable; padding: var(--wd-s-4) var(--wd-s-u30) var(--wd-s-u26); }
.wd-set-sec { padding: var(--wd-s-4) 0 var(--wd-s-u2); border-top: 1px solid var(--wd-border-soft); }
.wd-set-sec:first-child { border-top: 0; padding-top: var(--wd-s-2); }
.wd-set-sec-t { margin: 0 0 var(--wd-s-u10); font-size: var(--wd-fs-pane); font-weight: 600; letter-spacing: .02em; color: var(--wd-text3); }
.wd-set-subsec { margin-top: var(--wd-s-4); }
.wd-set-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: var(--wd-s-5); padding: var(--wd-s-u10) 0; border-bottom: 1px solid var(--wd-border-soft); }
.wd-set-row:last-child { border-bottom: 0; }
.wd-set-row-main { min-width: 0; }
.wd-set-row-t { font-size: var(--wd-fs-ui); font-weight: 500; line-height: 1.5; color: var(--wd-text); }
.wd-set-row-d { margin-top: var(--wd-s-u2); font-size: var(--wd-fs-caption); line-height: 1.55; color: var(--wd-text3); }
.wd-set-row-ctl { display: flex; align-items: center; justify-content: flex-end; gap: var(--wd-s-2); min-width: 0; }
.wd-set-row-ctl > .wd-input, .wd-set-row-ctl > .wd-select { width: 210px; max-width: 100%; }
.wd-set-row-ctl > .wd-input.wd-input-num { width: 110px; }
.wd-set-note { margin: var(--wd-s-2) 0 0; font-size: var(--wd-fs-caption); line-height: 1.6; color: var(--wd-text3); }
.wd-set-inline { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); margin: var(--wd-s-2) 0; }
.wd-set-inline .wd-set-note { margin: 0; }
.wd-set-tab { display: flex; flex-direction: column; }
.wd-set-inline .wd-input { flex: 1; min-width: 0; }
.wd-set-inline .wd-btn { flex: none; }
.wd-set-branch-row { max-width: 200px; }
.wd-set-check { display: flex; align-items: flex-start; gap: var(--wd-s-u6); margin: var(--wd-s-u5) 0; font-size: var(--wd-fs-pane); line-height: 1.55; color: var(--wd-text2); cursor: pointer; }
.wd-set-check input { margin-top: var(--wd-s-u2); flex: none; }
.wd-set-stack { display: flex; flex-direction: column; margin-bottom: var(--wd-s-2); }
.wd-set-actions { display: flex; align-items: center; gap: var(--wd-s-2); margin: var(--wd-s-2) 0; }
.wd-set-field { display: flex; flex-direction: column; gap: var(--wd-s-u5); margin: var(--wd-s-u10) 0; }
.wd-set-field > label { font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-set-field > .wd-input, .wd-set-field > textarea, .wd-set-field > select { width: 100%; }
.wd-set-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: var(--wd-s-u10) var(--wd-s-4); }
.wd-set-adv { margin: var(--wd-s-u10) 0; padding: var(--wd-s-2) 0; border-top: 1px solid var(--wd-border-soft); }
.wd-set-adv > summary { cursor: pointer; font-size: var(--wd-fs-pane); color: var(--wd-text3); outline: none; }
.wd-set-adv[open] > summary { color: var(--wd-text2); margin-bottom: var(--wd-s-2); }
.wd-set-adv > .wd-data-sub, .wd-set-adv > .wd-set-note { margin-top: var(--wd-s-u6); }
.wd-style-intro { margin: 0 0 var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); color: var(--wd-text2); }
.wd-style-lib { margin: var(--wd-s-2) 0; }
.wd-style-lib-row .wd-input { flex: 1 1 220px; }
.wd-style-guide { margin-top: var(--wd-s-2); padding-top: var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); }
.wd-style-full > summary { font-weight: 500; }
.wd-style-full-body { display: flex; flex-direction: column; }
.wd-set-switch { -webkit-appearance: none; appearance: none; position: relative; flex: none; width: 30px; height: 18px; margin: 0; border: 0; border-radius: 999px; background: var(--wd-bg3); cursor: pointer; transition: var(--wd-t); }
.wd-set-switch::after { content: ''; position: absolute; top: var(--wd-s-u2); left: var(--wd-s-u2); width: 14px; height: 14px; border-radius: 50%; background: var(--wd-bg); box-shadow: 0 1px 2px color-mix(in srgb, var(--wd-text) 24%, transparent); transition: transform var(--wd-dur) var(--wd-ease); }
.wd-set-switch:checked { background: var(--wd-accent); }
.wd-set-switch:checked::after { transform: translateX(12px); }
.wd-set-switch:focus-visible { outline: 2px solid var(--wd-accent-ring); outline-offset: 2px; }
.wd-set-switch:disabled { opacity: .45; cursor: default; }
.wd-set-numgrid { display: grid; grid-template-columns: 1fr 1fr; gap: var(--wd-s-u6) var(--wd-s-4); margin: var(--wd-s-2) 0 var(--wd-s-2); font-size: var(--wd-fs-caption); color: var(--wd-text2); }
.wd-set-numgrid > label { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-u5); line-height: 1.7; }
.wd-set-numgrid .wd-input-num { width: 70px; text-align: center; }
.wd-set-summary { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-4); margin: var(--wd-s-u2) 0 var(--wd-s-4); padding: var(--wd-s-u10) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-set-summary-main { min-width: 0; }
.wd-set-summary-t { font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-set-summary-t code { font-family: var(--wd-mono); font-size: var(--wd-fs-caption); color: var(--wd-text); overflow-wrap: anywhere; }
.wd-set-summary-s { margin-top: var(--wd-s-u3); font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-set-summary-acts { flex: none; display: flex; align-items: center; gap: var(--wd-s-u6); }
.wd-set-termcount { font-size: var(--wd-fs-ui); color: var(--wd-text2); }
.wd-shortcut-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-u2); border-bottom: 1px solid var(--wd-border-soft); }
.wd-shortcut-keys { display: inline-flex; align-items: center; gap: var(--wd-s-u6); }
.wd-set-status { font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-set-status.wd-ok-text, .wd-set-status.wd-warn-text, .wd-set-status.wd-err-text { font-size: var(--wd-fs-pane); }
.wd-set-group + .wd-set-nav { margin-top: 0; }
@media (max-width: 760px) {
  .wd-set-side { width: 150px; }
  .wd-set-head { padding-left: var(--wd-s-4); padding-right: var(--wd-s-4); }
  .wd-settings-panel { padding-left: var(--wd-s-4); padding-right: var(--wd-s-4); }
  .wd-set-grid2, .wd-set-numgrid { grid-template-columns: 1fr; }
}


/* ═══════════════════ P2 首页书单 + 宿主安全区 ═══════════════════ */
.wd-home { padding: var(--wd-s-8) var(--wd-s-12) var(--wd-s-u72); background: var(--wd-canvas); }
.wd-home-inner { max-width: 960px; }
.wd-home-headrow { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--wd-s-4); margin-bottom: var(--wd-s-u22); }
.wd-home-heading h1 { margin: 0; font-size: var(--wd-fs-h2); line-height: 1.35; font-weight: 600; letter-spacing: .2px; }
.wd-home-sub { margin-top: var(--wd-s-u3); color: var(--wd-text3); font-size: var(--wd-fs-pane); }
.wd-home-actions { flex: none; display: flex; align-items: center; gap: var(--wd-s-4); padding-top: var(--wd-s-u2); }
.wd-home-status { border: 0; background: transparent; box-shadow: none; padding: 0; height: auto; }
.wd-proj-list { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-panel); overflow: hidden; }
.wd-proj-list .wd-proj-wrap { position: relative; display: flex; min-width: 0; }
.wd-proj-list .wd-proj-wrap + .wd-proj-wrap { border-top: 1px solid var(--wd-border-soft); }
.wd-proj-list .wd-proj-card { flex: 1; min-width: 0; width: 100%; display: flex; flex-direction: column; gap: var(--wd-s-u6); padding: var(--wd-s-u17) var(--wd-s-5); border: 0; border-radius: 0; background: transparent; box-shadow: none; transform: none; text-align: left; }
.wd-proj-list .wd-proj-card:hover { border-color: transparent; box-shadow: none; transform: none; background: var(--wd-hover); }
.wd-proj-list .wd-proj-card:focus-visible { outline: none; border-color: transparent; box-shadow: inset 0 0 0 2px var(--wd-accent-ring); }
.wd-proj-titleline { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-u6); min-width: 0; padding-right: var(--wd-s-u26); }
.wd-proj-list .wd-card-title { font-size: var(--wd-fs-lead); font-weight: 600; line-height: 1.45; word-break: break-word; }
.wd-proj-list .wd-proj-badge { flex: none; }
.wd-proj-style { margin-left: auto; color: var(--wd-text3); font-size: var(--wd-fs-micro); white-space: nowrap; }
.wd-proj-meta1 { color: var(--wd-text2); font-size: var(--wd-fs-pane); }
.wd-proj-meta2 { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-u6) var(--wd-s-4); color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-proj-list .wd-proj-rhythm { margin-top: 0; color: var(--wd-accent); font-size: var(--wd-fs-caption); }
.wd-proj-list .wd-proj-rhythm .wd-ic { opacity: .8; }
.wd-proj-counts { color: var(--wd-text3); }
.wd-proj-list .wd-proj-more { position: absolute; top: var(--wd-s-u14); right: var(--wd-s-u14); width: 26px; height: 26px; border-radius: var(--wd-r-sm); color: var(--wd-text3); background: transparent; }
.wd-proj-list .wd-proj-more:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-proj-list .wd-proj-wrap.archived .wd-proj-card { background: transparent; }
.wd-proj-list.is-archived .wd-card-title { color: var(--wd-text2); }
.wd-home-archived { margin-top: var(--wd-s-4); }
.wd-home-archived > summary { cursor: pointer; list-style: none; display: flex; align-items: center; gap: var(--wd-s-u5); padding: var(--wd-s-u6) 0; color: var(--wd-text3); font-size: var(--wd-fs-pane); }
.wd-home-archived > summary::-webkit-details-marker { display: none; }
.wd-home-archived > summary::before { content: '▸'; font-size: var(--wd-fs-micro); }
.wd-home-archived[open] > summary::before { content: '▾'; }
.wd-home-archived .wd-proj-list { margin-top: var(--wd-s-u6); }
.wd-home-foot { justify-content: space-between; flex-wrap: wrap; }
.wd-home-footlinks { display: inline-flex; align-items: center; gap: var(--wd-s-u6); white-space: nowrap; }
.wd-home-foot .wd-linkbtn { margin-left: 0; color: var(--wd-text3); font-size: var(--wd-fs-pane); }
.wd-home-foot .wd-linkbtn:hover { color: var(--wd-accent); }
.wd-home-footsep { color: var(--wd-text3); }
.wd-home-actions .wd-home-status { flex: none; }
.wd-root .wd-topbar { padding-top: calc(var(--wd-s-6) + var(--dsh-frame-top-clearance, 0px)); }
.wd-root[data-density="compact"] .wd-topbar { padding-top: calc(var(--wd-s-u18) + var(--dsh-frame-top-clearance, 0px)); }
.wd-root[data-narrow="2"] .wd-topbar { padding-top: calc(var(--wd-s-u26) + var(--dsh-frame-top-clearance, 0px)); }
.wd-root[data-narrow="2"] .wd-home-headrow { flex-direction: column; align-items: flex-start; gap: var(--wd-s-u10); }
.wd-root[data-narrow="2"] .wd-home-actions { flex-wrap: wrap; padding-top: 0; }
.wd-root[data-narrow="2"] .wd-home-sub { margin-top: var(--wd-s-u2); }

/* P3：设置搜索 · 恢复默认 · 找键高亮 */
.wd-modal-head .wd-set-search { margin-left: auto; margin-right: var(--wd-s-u6); width: 220px; max-width: 40vw; height: 26px; padding: 0 var(--wd-s-2); font-size: var(--wd-fs-pane); }
.wd-set-results { display: flex; flex-direction: column; }
.wd-set-result { display: flex; align-items: baseline; justify-content: space-between; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-2) var(--wd-s-u10); border: 0; border-bottom: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.wd-set-result:hover, .wd-set-result:focus-visible { background: var(--wd-hover); }
.wd-set-result-t { font-size: var(--wd-fs-ui); color: var(--wd-text); }
.wd-set-result-p { flex: none; font-size: var(--wd-fs-caption); color: var(--wd-text3); white-space: nowrap; }
.wd-set-empty { padding: var(--wd-s-6) 0; color: var(--wd-text3); font-size: var(--wd-fs-ui); }
.wd-set-row.is-found, .wd-set-field.is-found, .wd-set-sec.is-found, details.is-found { background: var(--wd-accent-soft); transition: background-color .18s var(--wd-ease); }
.wd-set-side-foot { margin-top: auto; padding-top: var(--wd-s-3); }
.wd-set-side-foot .wd-linkbtn { margin-left: 0; color: var(--wd-text3); font-size: var(--wd-fs-pane); }
.wd-set-reset { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; margin-left: var(--wd-s-u6); padding: 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-pane); line-height: 1; vertical-align: middle; cursor: pointer; opacity: .78; }
.wd-set-reset:hover, .wd-set-reset:focus-visible { background: var(--wd-hover); color: var(--wd-accent); opacity: 1; }
.wd-set-side-foot .wd-linkbtn:hover { color: var(--wd-text); }
.wd-set-reset-group { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-2) 0; border-bottom: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-ui); color: var(--wd-text); cursor: pointer; }
.wd-set-reset-group input { margin-top: var(--wd-s-u2); accent-color: var(--wd-accent); }
.wd-set-reset-group b { margin-right: var(--wd-s-u6); }
.wd-set-reset-group .wd-set-row-d { display: inline; }

/* P3 补齐：窄窗左导航改为顶部 select */
.wd-set-navselect { display: none; width: 100%; height: var(--wd-ctl-h); padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); }
@media (max-width: 760px) {
  .wd-set { flex-direction: column; }
  .wd-set-side { display: block; width: 100%; max-height: none; padding: var(--wd-s-2) var(--wd-s-3); border-right: 0; border-bottom: 1px solid var(--wd-border-soft); overflow: visible; }
  .wd-set-side .wd-set-group, .wd-set-side .wd-set-nav { display: none; }
  .wd-set-navselect { display: block; }
  .wd-set-side-foot { display: flex; justify-content: flex-end; padding-top: var(--wd-s-2); }
  .wd-set-head { padding-top: var(--wd-s-4); }
}

/* 宽屏：助手接管原有的右栏（规划 / 文献 / 注释 的同一个槽），不再在右栏右边再开一栏 */
.wd-aw-layer.is-pane { position: relative; inset: auto; z-index: 1; flex: none; min-width: 0; height: 100%; display: flex; }
.wd-aw-layer.is-pane .wd-aw-sheet { width: 100%; max-width: none; height: 100%; border-left: 1px solid var(--wd-border-soft); box-shadow: none; background: var(--wd-bg1); }
/* 停靠态降一阶：底色退到并列栏的 bg1、工具条与建议 chip 去掉白卡底，让纸面仍是唯一亮面 */
.wd-aw-layer.is-pane .wd-aw-object-bar { background: transparent; }
/* 贴顶的「已读 N 段」细行是 sticky：必须保持不透明（与停靠栏同底色），否则滚动时下方消息文字会透出来和它叠在一起 */
.wd-aw-layer.is-pane .wd-aw-refrow { background: var(--wd-bg1); }
.wd-aw-layer.is-pane .wd-aw-suggest { background: transparent; border-color: var(--wd-border-soft); }
.wd-aw-layer.is-pane .wd-aw-suggest:hover { border-color: var(--wd-accent-ring); background: var(--wd-hover); }
.wd-aw-research-points { margin: var(--wd-s-u5) 0; padding-left: var(--wd-s-5); color: var(--wd-text); line-height: 1.65; }
.wd-aw-research-points li { margin-bottom: var(--wd-s-u2); }
.wd-aw-web-results { max-height: 46vh; overflow-y: auto; margin-top: var(--wd-s-2); display: flex; flex-direction: column; gap: var(--wd-s-u6); }
.wd-aw-web-result { display: flex; align-items: flex-start; gap: var(--wd-s-u6); padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); cursor: pointer; }
.wd-aw-web-result input { margin-top: var(--wd-s-u2); flex: none; }
.wd-aw-web-result > span { display: flex; flex-direction: column; gap: var(--wd-s-u3); min-width: 0; line-height: 1.5; word-break: break-word; }
.wd-aw-web-result .wd-aw-muted { font-size: var(--wd-fs-caption); overflow-wrap: anywhere; }
/* ── 新一轮：助手收起冗余元素（无指纹 / 无技术脚注），按写作步骤给任务与提问示例 ── */
.wd-aw-head { align-items: center; padding: var(--wd-s-2) var(--wd-s-3); gap: var(--wd-s-2); }
.wd-aw-session-select { flex: 1 1 auto; width: auto; min-width: 0; height: 28px; font-size: var(--wd-fs-pane); }
.wd-aw-object-follow { flex: none; font-size: var(--wd-fs-caption); }
.wd-aw-object-bar { padding-top: var(--wd-s-u5); padding-bottom: var(--wd-s-u5); border-bottom: 0; }
.wd-aw-suggests { display: flex; flex-direction: column; align-items: flex-start; gap: var(--wd-s-u5); margin-top: var(--wd-s-2); }
.wd-aw-suggest { text-align: left; padding: var(--wd-s-u6) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); line-height: 1.45; cursor: pointer; }
.wd-aw-suggest:hover { border-color: var(--wd-accent-ring); color: var(--wd-text); }
.wd-aw-msg-actions { display: flex; align-items: center; gap: var(--wd-s-u6); margin-top: var(--wd-s-u5); }
.wd-aw-msg-act { padding: 0; border: 0; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-caption); cursor: pointer; }
.wd-aw-msg-act:hover { color: var(--wd-accent); }
/* ── B1-4：助手窗口放大与精简（去 who / 去常驻提示 / 约定芯片 / 贴顶参考细行 / 任务菜单 / 输入区收紧） ── */
.wd-aw-head { padding: var(--wd-s-u5) var(--wd-s-3); }
.wd-aw-object-bar { flex-wrap: nowrap; gap: var(--wd-s-u5); padding: var(--wd-s-u5) var(--wd-s-3) var(--wd-s-u6); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg); }
.wd-aw-object-bar .wd-aw-select { flex: 1 1 auto; width: auto; min-width: 0; height: 28px; font-size: var(--wd-fs-pane); }
.wd-aw-memory-chip { flex: none; height: 24px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-caption); white-space: nowrap; cursor: pointer; }
.wd-aw-memory-chip:hover { border-color: var(--wd-accent-ring); color: var(--wd-text); }
.wd-aw-memory-chip.is-empty { border-style: dashed; color: var(--wd-text3); }
.wd-aw-list { padding: var(--wd-s-u10); }
.wd-aw-empty-hint { margin-top: var(--wd-s-2); color: var(--wd-text3); font-size: var(--wd-fs-caption); line-height: 1.5; }
/* 消息：助手变成通栏正文流（无卡片底），用户气泡保持轻底色 */
.wd-aw-msg { padding: var(--wd-s-u7) var(--wd-s-2); }
.wd-aw-msg.is-user { align-self: flex-end; max-width: 90%; padding: var(--wd-s-2) var(--wd-s-3); background: var(--wd-accent-soft); }
.wd-aw-msg.is-assistant { align-self: stretch; max-width: 100%; padding: 0 var(--wd-s-u2) 0 var(--wd-s-2); border-left: 2px solid var(--wd-accent-ring); background: transparent; line-height: 1.7; }
.wd-aw-msg.is-assistant .wd-aw-text { line-height: 1.7; }
.wd-aw-msg-actions { display: flex; align-items: center; gap: var(--wd-s-2); margin-top: var(--wd-s-u6); opacity: .55; transition: var(--wd-t); }
.wd-aw-msg:hover .wd-aw-msg-actions, .wd-aw-msg-actions:focus-within { opacity: 1; }
/* 本次参考：消息区顶部贴顶细行（有回执才出现），点开才是内联面板 */
.wd-aw-refrow { position: sticky; top: 0; z-index: 3; flex: none; margin: calc(-1 * var(--wd-s-u10)) calc(-1 * var(--wd-s-u10)) 0; border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg); }
.wd-aw-refrow-toggle { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); width: 100%; height: 26px; padding: 0 var(--wd-s-3); border: 0; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-caption); text-align: left; cursor: pointer; }
.wd-aw-refrow-toggle:hover, .wd-aw-refrow.is-open .wd-aw-refrow-toggle { color: var(--wd-text); }
.wd-aw-refrow-main { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-refrow-caret { flex: none; color: var(--wd-text3); }
.wd-aw-refrow-panel { max-height: 42vh; overflow-y: auto; padding: var(--wd-s-u6) var(--wd-s-3) var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg1); }
.wd-aw-refrow-panel .wd-aw-ref-list { margin-top: 0; }
.wd-aw-refrow-panel .wd-aw-ref { background: var(--wd-bg); }
/* 任务菜单：输入框左下「✦ 任务 ▾」→ 浮层菜单（主任务在前） */
.wd-aw-taskmenu-wrap { position: relative; flex: none; }
.wd-aw-tasktoggle { display: inline-flex; align-items: center; gap: var(--wd-s-u3); height: 26px; padding: 0 var(--wd-s-2); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-caption); cursor: pointer; }
.wd-aw-tasktoggle:hover, .wd-aw-tasktoggle.is-open { color: var(--wd-text); background: var(--wd-hover); }
.wd-aw-caret { font-size: var(--wd-fs-tiny); }
.wd-aw-taskmenu { position: absolute; left: 0; bottom: calc(100% + 6px); z-index: 6; display: flex; flex-direction: column; align-items: stretch; gap: var(--wd-s-u2); min-width: 168px; padding: var(--wd-s-u5); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); box-shadow: var(--wd-shadow-3); }
.wd-aw-task { display: flex; align-items: center; gap: var(--wd-s-u5); width: 100%; min-height: 28px; padding: 0 var(--wd-s-2); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); text-align: left; cursor: pointer; }
.wd-aw-task:hover:not(:disabled) { background: var(--wd-hover); color: var(--wd-text); }
.wd-aw-task:disabled { opacity: .5; cursor: default; }
.wd-aw-task.is-primary { color: var(--wd-accent); font-weight: 600; }
/* 输入区：rows=2 + 自动增高，尾注删掉，padding 收紧 */
.wd-aw-composer { flex: none; margin: 0 var(--wd-s-u10) var(--wd-s-u10); padding: var(--wd-s-u6) var(--wd-s-2) var(--wd-s-u5); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-aw-composer:focus-within { border-color: var(--wd-accent-ring); }
.wd-aw-input { width: 100%; min-height: 40px; max-height: 160px; resize: none; overflow-y: auto; border: 0; background: transparent; color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); line-height: 1.55; outline: none; }
.wd-aw-composer-foot { display: flex; align-items: center; gap: var(--wd-s-u6); margin-top: var(--wd-s-u3); }
/* ── B2：钉住参考（面板钉住区 / 钉住按钮 / 添加参考选择器） ── */
.wd-aw-pinbox { flex: none; margin-bottom: var(--wd-s-u6); padding: var(--wd-s-u6); border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-aw-pinbox-head { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); }
.wd-aw-pinbox-head .wd-aw-sec-h { margin-top: 0; }
.wd-aw-pinbox .wd-aw-ref-hint { margin-top: var(--wd-s-u5); line-height: 1.5; }
.wd-aw-pinlist { display: flex; flex-direction: column; gap: var(--wd-s-u3); margin-top: var(--wd-s-u5); }
.wd-aw-pinrow { display: flex; align-items: center; gap: var(--wd-s-u5); min-width: 0; }
.wd-aw-pin-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wd-text2); font-size: var(--wd-fs-pane); }
.wd-aw-ref-pin { flex: none; height: 22px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-caption); cursor: pointer; }
.wd-aw-ref-pin:hover { border-color: var(--wd-accent-ring); color: var(--wd-accent); }
.wd-aw-ref-pinmark { flex: none; padding: 0 var(--wd-s-u5); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-caption); line-height: 18px; white-space: nowrap; }
.wd-aw-pinpicker-list { display: flex; flex-direction: column; gap: var(--wd-s-u2); max-height: 46vh; overflow-y: auto; margin-top: var(--wd-s-u6); padding: var(--wd-s-u5); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); }
.wd-aw-pinpick-row { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-u3) var(--wd-s-u5); border-radius: var(--wd-r-sm); cursor: pointer; font-size: var(--wd-fs-pane); }
.wd-aw-pinpick-row:hover { background: var(--wd-hover); }
.wd-aw-pinpick-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* ── B2-2：阅读申请卡片（wd-need）与续读标签 ── */
.wd-aw-readtag { display: inline-flex; align-items: center; margin-bottom: var(--wd-s-u5); padding: 0 var(--wd-s-u6); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-caption); line-height: 20px; }
/* 批次 3 #1：续读回答下的可展开轻状态（已按需读取哪些材料 / 只读 / 字数预算） */
.wd-aw-readstatus { margin: calc(-1 * var(--wd-s-u2)) 0 var(--wd-s-u6); font-size: var(--wd-fs-caption); color: var(--wd-text2); }
.wd-aw-readstatus-sum { padding: var(--wd-s-1) var(--wd-s-u6); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); line-height: 1.6; color: var(--wd-text2); cursor: pointer; list-style: none; overflow-wrap: anywhere; }
.wd-aw-readstatus-sum::-webkit-details-marker { display: none; }
.wd-aw-readstatus-sum::before { content: '▸ '; color: var(--wd-text3); }
.wd-aw-readstatus[open] .wd-aw-readstatus-sum::before { content: '▾ '; }
.wd-aw-readstatus-sum:hover { border-color: var(--wd-border); color: var(--wd-text); }
.wd-aw-readstatus-list { margin-top: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-u6); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-reads-row { display: flex; align-items: baseline; gap: var(--wd-s-u6); min-width: 0; line-height: 1.6; }
.wd-aw-reads-title { flex: 1; min-width: 0; color: var(--wd-text); overflow-wrap: anywhere; }
.wd-aw-reads-meta { flex: none; color: var(--wd-text3); font-size: var(--wd-fs-micro); white-space: nowrap; }
.wd-aw-need { margin-top: var(--wd-s-u7); padding: var(--wd-s-u7); border: 1px solid var(--wd-accent-ring); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-aw-need.is-done, .wd-aw-need.is-dismissed { border-color: var(--wd-border-soft); background: var(--wd-bg1); }
.wd-aw-need-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-aw-need-t { color: var(--wd-text); font-size: var(--wd-fs-pane); font-weight: 650; }
.wd-aw-need-state { color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-aw-need-q { margin-top: var(--wd-s-u5); color: var(--wd-text2); font-size: var(--wd-fs-caption); line-height: 1.5; }
.wd-aw-need-list { display: flex; flex-direction: column; gap: var(--wd-s-u5); margin-top: var(--wd-s-u6); }
.wd-aw-need-row { display: flex; align-items: center; gap: var(--wd-s-2); min-width: 0; }
.wd-aw-need-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wd-text2); font-size: var(--wd-fs-pane); }
.wd-aw-need-actions { display: flex; align-items: center; gap: var(--wd-s-2); margin-top: var(--wd-s-u7); }
/* ── B3：素材 →「对话」页签（列表 / 详情 / 逐条编辑） ── */
.wd-chat-row { position: relative; }
.wd-chat-row.is-pinned .wd-chat-row-title { color: var(--wd-text); }
.wd-chat-row-acts { display: flex; align-items: center; gap: var(--wd-s-u5); margin-top: var(--wd-s-u3); opacity: 0; transition: opacity var(--wd-t); }
.wd-chat-row:hover .wd-chat-row-acts, .wd-chat-row.active .wd-chat-row-acts, .wd-chat-row:focus-within .wd-chat-row-acts { opacity: 1; }
.wd-chat-act { color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-chat-act:hover { color: var(--wd-accent); }
.wd-chats-banner { margin: var(--wd-s-2) 0 0; padding: var(--wd-s-u5) var(--wd-s-u7); border: 1px solid var(--wd-warn); border-radius: var(--wd-r-sm); background: var(--wd-warn-soft); color: var(--wd-text2); font-size: var(--wd-fs-caption); line-height: 1.5; }
.wd-chats-detail { display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
.wd-chats-detail-head { display: flex; flex-direction: column; gap: var(--wd-s-u5); padding: var(--wd-s-u7) var(--wd-s-u9); border-bottom: 1px solid var(--wd-border-soft); flex: none; }
.wd-chats-detail-title-row { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-chats-title-input { flex: 1; min-width: 120px; font-size: var(--wd-fs-pane); font-weight: 600; }
.wd-chats-detail-meta { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: wrap; color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-chats-arts-toggle { color: var(--wd-text2); font-size: var(--wd-fs-caption); white-space: nowrap; }
.wd-chats-arts-toggle:hover { color: var(--wd-accent); }
.wd-chats-msgs { display: flex; flex-direction: column; gap: var(--wd-s-u7); padding: var(--wd-s-u9); overflow-y: auto; min-height: 0; flex: 1 1 60%; }
.wd-chats-msgs .wd-aw-msg { max-width: 100%; }
.wd-chats-msgs .wd-aw-msg-actions { opacity: .78; }
.wd-aw-msg-act.is-danger:hover { color: var(--wd-error); }
.wd-chats-edit { display: flex; flex-direction: column; gap: var(--wd-s-u6); padding: var(--wd-s-u7); border: 1px solid var(--wd-accent-ring); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-chats-edit-head { color: var(--wd-text2); font-size: var(--wd-fs-caption); font-weight: 600; }
.wd-chats-edit-input { width: 100%; min-height: 120px; resize: vertical; font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-chats-edit-actions { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-chats-arts { flex: none; max-height: 38%; overflow-y: auto; padding: var(--wd-s-u7) var(--wd-s-u9); border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg); }
.wd-chats-arts-title { margin-bottom: var(--wd-s-u5); color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-chats-detail-actions { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: wrap; padding: var(--wd-s-u7) var(--wd-s-u9); border-top: 1px solid var(--wd-border-soft); flex: none; }
@media (max-width: 760px) { .wd-app.is-focus .wd-center { padding-bottom: calc(var(--wd-s-12) + var(--wd-s-6)); } }

/* ═══ P0 文献全文派生层：资料详情附件全文区（12d）+ 只读阅读层（12d） ═══ */
.wd-ft-panel { margin-top: var(--wd-s-4); padding-top: var(--wd-s-3); border-top: 1px solid var(--wd-border-soft); }
.wd-ft-panel-file { flex: none; margin-top: var(--wd-s-4); padding-top: var(--wd-s-4); }
.wd-ft-panel-head { display: flex; flex-direction: column; gap: var(--wd-s-u3); margin-bottom: var(--wd-s-2); }
.wd-ft-panel-title { font-size: var(--wd-fs-sm); font-weight: 600; color: var(--wd-text); }
.wd-ft-panel-hint { font-size: var(--wd-fs-caption); color: var(--wd-text3); line-height: 1.55; }
.wd-ft-att { padding: var(--wd-s-u9) var(--wd-s-u11); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg-soft); }
.wd-ft-att + .wd-ft-att { margin-top: var(--wd-s-2); }
.wd-ft-att-top { display: flex; align-items: center; gap: var(--wd-s-2); min-width: 0; }
.wd-ft-att-name { flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--wd-s-u5); font-size: var(--wd-fs-ui); color: var(--wd-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-ft-att-name .wd-ic { flex: none; color: var(--wd-text3); }
.wd-ft-pill { flex: none; font-size: var(--wd-fs-caption); line-height: 1.5; padding: 0 var(--wd-s-u7); border-radius: 999px; white-space: nowrap; }
.wd-ft-pill.is-ok { background: var(--wd-ok-soft); color: var(--wd-ok); }
.wd-ft-pill.is-info { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-ft-pill.is-warn { background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-ft-pill.is-err { background: var(--wd-error-soft); color: var(--wd-error); }
.wd-ft-pill.is-mute { background: var(--wd-fill-subtle); color: var(--wd-text2); }
.wd-ft-att-meta { margin-top: var(--wd-s-u5); font-size: var(--wd-fs-caption); color: var(--wd-text2); line-height: 1.55; word-break: break-word; }
.wd-ft-att-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); margin-top: var(--wd-s-2); }
.wd-ft-empty { font-size: var(--wd-fs-caption); color: var(--wd-text3); line-height: 1.55; }

.wd-ft-reader { display: flex; height: min(72vh, 720px); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); overflow: hidden; background: var(--wd-bg); }
.wd-ft-toc { flex: none; width: 232px; overflow-y: auto; padding: var(--wd-s-3) var(--wd-s-2); border-right: 1px solid var(--wd-border-soft); background: var(--wd-bg-soft); }
.wd-ft-toc-title { padding: 0 var(--wd-s-2) var(--wd-s-2); font-size: var(--wd-fs-caption); font-weight: 600; color: var(--wd-text3); letter-spacing: .04em; }
.wd-ft-toc-list { display: flex; flex-direction: column; gap: var(--wd-s-u1); }
.wd-ft-toc-item { display: block; width: 100%; text-align: left; border: 0; background: transparent; border-radius: var(--wd-r-xs); padding: var(--wd-s-u5) var(--wd-s-2); font-size: var(--wd-fs-sm); color: var(--wd-text2); line-height: 1.45; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-ft-toc-item:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-ft-toc-item.is-active { background: var(--wd-accent-soft); color: var(--wd-accent); font-weight: 600; }
.wd-ft-toc-item[data-ft-level="2"] { padding-left: var(--wd-s-4); }
.wd-ft-toc-item[data-ft-level="3"] { padding-left: var(--wd-s-5); color: var(--wd-text3); }
.wd-ft-toc-snip { color: var(--wd-text3); font-weight: 400; }
.wd-ft-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.wd-ft-toolbar { flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); padding: var(--wd-s-u7) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-panel); }
.wd-ft-badge { font-size: var(--wd-fs-caption); line-height: 1.5; padding: 0 var(--wd-s-u7); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); white-space: nowrap; }
.wd-ft-meta { font-size: var(--wd-fs-caption); color: var(--wd-text3); white-space: nowrap; }
.wd-ft-search { display: flex; align-items: center; gap: var(--wd-s-u5); margin-left: auto; min-width: 0; }
.wd-ft-search .wd-ic { flex: none; color: var(--wd-text3); }
.wd-ft-searchinput { width: 148px; height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: var(--wd-fs-ui); outline: none; }
.wd-ft-searchinput:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-ft-searchgo { flex: none; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text2); font-size: var(--wd-fs-ui); line-height: 1; cursor: pointer; }
.wd-ft-searchgo:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-ft-searchcount { flex: none; min-width: 38px; font-size: var(--wd-fs-caption); color: var(--wd-text3); text-align: center; }
.wd-ft-scroll { flex: 1; min-height: 0; overflow-y: auto; background: var(--wd-bg); }
.wd-ft-paper { max-width: 760px; margin: 0 auto; padding: var(--wd-s-5) var(--wd-s-6) var(--wd-s-8); }
.wd-ft-h { margin: var(--wd-s-4) 0 var(--wd-s-2); font-weight: 600; color: var(--wd-text); line-height: 1.4; }
.wd-ft-h[data-ft-level="1"], .wd-ft-h[data-ft-level="2"] { font-size: var(--wd-fs-lead); }
.wd-ft-h[data-ft-level="3"] { font-size: var(--wd-fs-ui); }
.wd-ft-h[data-ft-level="4"], .wd-ft-h[data-ft-level="5"], .wd-ft-h[data-ft-level="6"] { font-size: var(--wd-fs-sm); color: var(--wd-text2); }
.wd-ft-p { margin: 0 0 var(--wd-s-2); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); color: var(--wd-text); text-align: justify; }
.wd-ft-quote { margin: var(--wd-s-2) 0; padding: var(--wd-s-u5) var(--wd-s-3); border-left: 3px solid var(--wd-border); background: var(--wd-bg-soft); color: var(--wd-text2); font-size: var(--wd-fs-sm); line-height: 1.75; }
.wd-ft-list { margin: 0 0 var(--wd-s-2); padding-left: var(--wd-s-5); }
.wd-ft-list li { font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); color: var(--wd-text); }
.wd-ft-code { margin: var(--wd-s-2) 0; padding: var(--wd-s-2) var(--wd-s-3); border-radius: var(--wd-r-sm); background: var(--wd-bg-soft); font-family: var(--wd-mono); font-size: var(--wd-fs-caption); white-space: pre-wrap; overflow-x: auto; }
.wd-ft-pagebar { display: flex; align-items: center; gap: var(--wd-s-2); margin: var(--wd-s-5) 0 var(--wd-s-3); color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-ft-pagebar::before, .wd-ft-pagebar::after { content: ''; flex: 1; height: 1px; background: var(--wd-border-soft); }
.wd-ft-pagebar.is-first { margin-top: var(--wd-s-1); }
.wd-ft-zopen { display: inline-flex; align-items: center; gap: var(--wd-s-u3); border: 1px solid var(--wd-border); background: var(--wd-bg); color: var(--wd-text2); border-radius: 999px; padding: 0 var(--wd-s-u7); height: 22px; font-size: var(--wd-fs-caption); cursor: pointer; white-space: nowrap; }
.wd-ft-zopen:hover { border-color: var(--wd-accent); color: var(--wd-accent); }
.wd-ft-hit { background: var(--wd-find-bg); color: var(--wd-mark-fg); border-radius: 2px; padding: 0 var(--wd-s-u1); }
.wd-ft-hit.is-cur { box-shadow: 0 0 0 2px var(--wd-accent); }
.wd-ft-progress { flex: none; font-size: var(--wd-fs-caption); color: var(--wd-text2); white-space: nowrap; font-variant-numeric: tabular-nums; }
.wd-ft-warn { flex: none; padding: var(--wd-s-u7) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-warn-soft); color: var(--wd-warn); font-size: var(--wd-fs-caption); line-height: 1.5; }
.wd-ft-empty-page { margin: 0 0 var(--wd-s-2); padding: var(--wd-s-u7) var(--wd-s-2); border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-sm); color: var(--wd-text3); font-size: var(--wd-fs-caption); text-align: center; }
/* P1 阅读质感：结构化重建说明 / 质量提示 / 表格 / 更多操作 */
.wd-ft-quality { flex: none; padding: var(--wd-s-u5) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-panel); color: var(--wd-text2); font-size: var(--wd-fs-caption); line-height: 1.55; }
.wd-ft-conf { flex: none; font-size: var(--wd-fs-caption); line-height: 1.5; padding: 0 var(--wd-s-u7); border-radius: 999px; background: var(--wd-ok-soft); color: var(--wd-ok); white-space: nowrap; }
.wd-ft-tablewrap { overflow-x: auto; margin: 0 0 var(--wd-s-2); }
.wd-ft-table { border-collapse: collapse; width: 100%; font-size: var(--wd-fs-sm); }
.wd-ft-table th, .wd-ft-table td { border: 1px solid var(--wd-border-soft); padding: var(--wd-s-u5) var(--wd-s-u7); text-align: left; vertical-align: top; }
.wd-ft-table th { background: var(--wd-panel); font-weight: 600; }
.wd-ft-more { position: relative; flex: none; margin-left: auto; }
.wd-ft-more > summary { list-style: none; cursor: pointer; width: 26px; height: 24px; display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); color: var(--wd-text2); background: var(--wd-bg); user-select: none; }
.wd-ft-more > summary::-webkit-details-marker { display: none; }
.wd-ft-more-menu { position: absolute; right: 0; top: 28px; z-index: 30; min-width: 168px; display: flex; flex-direction: column; padding: var(--wd-s-u5); background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); box-shadow: var(--wd-shadow-pop); }
.wd-ft-more-menu button { text-align: left; border: 0; background: transparent; color: var(--wd-text); font-size: var(--wd-fs-sm); padding: var(--wd-s-u7) var(--wd-s-2); border-radius: var(--wd-r-sm); cursor: pointer; }
.wd-ft-more-menu button:hover { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-ft-confirm { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-ft-confirm-facts { display: flex; flex-wrap: wrap; gap: var(--wd-s-2); }
.wd-ft-confirm-pill { display: inline-flex; align-items: center; padding: var(--wd-s-u5) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-sm); font-weight: 600; }
.wd-ft-confirm-note { margin: 0; font-size: var(--wd-fs-caption); color: var(--wd-text3); line-height: 1.6; }
.wd-ft-confirm-skip { display: inline-flex; align-items: center; gap: var(--wd-s-u5); font-size: var(--wd-fs-sm); color: var(--wd-text2); cursor: pointer; }

/* ── P2 第二批：阅读层批注高亮 / 文献摘要卡 ── */
.wd-ft-annot { background: color-mix(in srgb, var(--wd-accent) 16%, transparent); color: inherit; border-bottom: 1px solid var(--wd-accent); border-radius: 2px; padding: 0 var(--wd-s-u1); cursor: pointer; }
.wd-ft-annot:hover { background: color-mix(in srgb, var(--wd-accent) 26%, transparent); }
.wd-ft-annotlegend { display: inline-flex; align-items: center; gap: var(--wd-s-u3); font-size: var(--wd-fs-caption); color: var(--wd-accent); background: var(--wd-accent-soft); border-radius: 999px; padding: 0 var(--wd-s-u7); height: 22px; cursor: pointer; white-space: nowrap; }
.wd-ft-annotlegend .wd-ic { flex: none; }
.wd-ft-pageannot { font-size: var(--wd-fs-caption); color: var(--wd-accent); white-space: nowrap; }
.wd-ft-pcard { margin-top: var(--wd-s-4); padding-top: var(--wd-s-3); border-top: 1px dashed var(--wd-border-soft); }
.wd-ft-pcard-head { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); margin-bottom: var(--wd-s-u5); }
.wd-ft-pcard-card { margin-top: var(--wd-s-2); padding: var(--wd-s-u9) var(--wd-s-u11); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg-soft); }
.wd-ft-pcard-cardhead { display: flex; align-items: center; gap: var(--wd-s-2); margin-bottom: var(--wd-s-u5); }
.wd-ft-pcard-cardtitle { flex: 1; min-width: 0; font-size: var(--wd-fs-sm); font-weight: 600; color: var(--wd-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-ft-pcard-model { flex: none; font-size: var(--wd-fs-caption); color: var(--wd-text3); white-space: nowrap; }
.wd-ft-pc-row { display: flex; gap: var(--wd-s-2); padding: var(--wd-s-u3) 0; font-size: var(--wd-fs-caption); line-height: 1.6; }
.wd-ft-pc-label { flex: none; width: 76px; color: var(--wd-text3); font-weight: 600; }
.wd-ft-pc-val { flex: 1; min-width: 0; color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-ft-pc-list { flex: 1; min-width: 0; margin: 0; padding-left: var(--wd-s-4); color: var(--wd-text); }
.wd-ft-pc-list li { margin-bottom: var(--wd-s-u2); }
.wd-ft-pceditor { display: flex; flex-direction: column; gap: var(--wd-s-2); max-height: 56vh; overflow-y: auto; }
.wd-ft-pc-field { display: flex; flex-direction: column; gap: var(--wd-s-u3); }
.wd-ft-pc-fieldlabel { font-size: var(--wd-fs-caption); font-weight: 600; color: var(--wd-text2); }
.wd-ft-pc-input { width: 100%; box-sizing: border-box; resize: vertical; font-size: var(--wd-fs-sm); line-height: 1.6; }

/* ── ③/④ 正文滚动条：默认完全隐形，只在滚动时短暂出现，停手约 0.9 秒后淡出（21-mount.js 切 .is-scroll-active） ──
 * 同时写标准属性（scrollbar-color/width）与 ::-webkit-scrollbar，兼容新旧 Chromium；
 * 轨道与滑块都设透明 → 视觉上不占注意，但宽度恒定为 8px，避免滚动时出现/消失导致正文重排。 */
.wd-paper-scroll,
.wd-body-scroll { scrollbar-width: thin; scrollbar-color: transparent transparent; }
.wd-paper-scroll::-webkit-scrollbar,
.wd-body-scroll::-webkit-scrollbar { width: 8px; height: 8px; background: transparent; }
.wd-paper-scroll::-webkit-scrollbar-track,
.wd-body-scroll::-webkit-scrollbar-track { background: transparent; }
.wd-paper-scroll::-webkit-scrollbar-thumb,
.wd-body-scroll::-webkit-scrollbar-thumb { background: transparent; border-radius: 999px; border: 2px solid transparent; background-clip: padding-box; }
.wd-paper-scroll.is-scroll-active,
.wd-body-scroll.is-scroll-active { scrollbar-color: var(--wd-border) transparent; }
.wd-paper-scroll.is-scroll-active::-webkit-scrollbar-thumb,
.wd-body-scroll.is-scroll-active::-webkit-scrollbar-thumb { background: var(--wd-border); background-clip: padding-box; }

/* —— 顶栏步骤条（Stepper）：圆形节点 + 细连接线 + 步骤名；待办用节点右上角琥珀角标 —— */
.wd-flowseg { gap: 0; padding: var(--wd-s-u2) var(--wd-s-3); }
.wd-flowseg-btn { position: relative; gap: var(--wd-s-u6); height: 32px; padding: 0 var(--wd-s-u6); border-radius: var(--wd-r-sm); }
.wd-flowseg-btn:hover { background: transparent; color: var(--wd-text); }
.wd-flowseg-btn.on { background: transparent; box-shadow: none; color: var(--wd-accent); font-weight: 650; }
.wd-flowseg-btn.on:hover { background: transparent; }
.wd-flowseg-btn.on::after { content: ''; position: absolute; left: 8px; right: 8px; bottom: 1px; height: 2px; border-radius: 999px; background: var(--wd-accent); }
.wd-flowseg-node { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 999px; border: 1.5px solid var(--wd-border); background: var(--wd-bg); color: var(--wd-text3); transition: var(--wd-t); }
.wd-flowseg-no { flex: none; color: inherit; font-size: var(--wd-fs-micro); font-weight: 650; line-height: 1; font-variant-numeric: tabular-nums; }
.wd-flowseg-btn:hover .wd-flowseg-node { border-color: var(--wd-text3); color: var(--wd-text2); }
.wd-flowseg-btn.is-done .wd-flowseg-node { border-color: var(--wd-accent); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-flowseg-btn.on .wd-flowseg-node { border-color: var(--wd-accent); background: var(--wd-accent); color: var(--wd-on-accent); box-shadow: 0 0 0 3px var(--wd-accent-soft); }
/* 当前步的编号写在实心蓝底上，必须是反白字（早期规则把它染成 accent，蓝底蓝字看不见） */
.wd-flowseg-btn.on .wd-flowseg-no, .wd-flowseg-btn.on:hover .wd-flowseg-no { color: var(--wd-on-accent); }
.wd-flowseg-btn.on:hover .wd-flowseg-node { border-color: var(--wd-accent); color: var(--wd-on-accent); }
.wd-flowseg-label { flex: none; line-height: 1; }
.wd-flowseg-link { flex: none; display: inline-block; width: 22px; height: 1.5px; margin: 0 var(--wd-s-u1); border-radius: 999px; background: var(--wd-border); user-select: none; }
.wd-flowseg-link.is-done { background: color-mix(in srgb, var(--wd-accent) 32%, transparent); }

/* —— ④ 检查页 · 论证结构（确定性提炼 + 按需 AI） —— */
.wd-arg-head .wd-arg-ai { display: inline-flex; align-items: center; gap: var(--wd-s-u3); flex: none; font-size: var(--wd-fs-micro); }
.wd-arg-head .wd-side-count { background: var(--wd-fill-subtle); color: var(--wd-text3); }
.wd-arg-head .wd-side-count.is-warn { background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-arg-block .wd-side-hint { line-height: 1.5; }
.wd-arg-list { display: flex; flex-direction: column; gap: var(--wd-s-u1); }
.wd-arg-row { display: flex; flex-direction: column; gap: var(--wd-s-u2); width: 100%; padding: var(--wd-s-u6) var(--wd-s-2); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font: inherit; text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-arg-row:hover { background: var(--wd-hover); }
.wd-arg-row.on { background: var(--wd-accent-soft); }
.wd-arg-top { display: flex; align-items: baseline; gap: var(--wd-s-u6); min-width: 0; }
.wd-arg-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text); }
.wd-arg-row.is-empty .wd-arg-title { color: var(--wd-text3); font-weight: 500; }
.wd-arg-meta { font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-arg-topic { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: var(--wd-fs-micro); line-height: 1.5; color: var(--wd-text3); overflow-wrap: anywhere; }
.wd-arg-topic.is-empty { font-style: italic; opacity: .8; }

/* —— ② 大纲右栏三页签（笔记 / 体检 / 本章） —— */
.wd-board-side .wd-mat-tabs { margin: 0 var(--wd-s-3) var(--wd-s-u6); }
.wd-board-tabs .wd-mat-tab { gap: var(--wd-s-u3); }
.wd-board-health, .wd-board-chapter { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 var(--wd-s-3) var(--wd-s-u18); display: flex; flex-direction: column; gap: var(--wd-s-u14); }
.wd-board-health-group { gap: var(--wd-s-u4); }
.wd-board-health-list { display: flex; flex-direction: column; gap: var(--wd-s-u1); }
.wd-board-health-row { display: flex; flex-direction: column; gap: var(--wd-s-u1); width: 100%; padding: var(--wd-s-u5) var(--wd-s-u7); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font: inherit; text-align: left; cursor: pointer; }
.wd-board-health-row:hover { background: var(--wd-hover); }
.wd-board-health-t { font-size: var(--wd-fs-pane); font-weight: 550; color: var(--wd-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-board-health-d { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-board-health-ai { gap: var(--wd-s-u6); padding-top: var(--wd-s-u6); border-top: 1px dashed var(--wd-border-soft); }
.wd-board-health-aibtn { align-self: flex-start; gap: var(--wd-s-u5); }
.wd-board-chapter { gap: var(--wd-s-u12); }
.wd-board-chapter-card { display: flex; flex-direction: column; gap: var(--wd-s-u5); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-board-chapter-path { font-size: var(--wd-fs-micro); color: var(--wd-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-board-chapter-title { font-size: var(--wd-fs-ui); font-weight: 650; color: var(--wd-text); line-height: 1.4; }
.wd-board-chapter-stats { display: flex; flex-wrap: wrap; gap: var(--wd-s-u3) var(--wd-s-u10); font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-board-progress { height: 4px; margin: var(--wd-s-u2) 0 0; }
.wd-board-chapter .wd-board-req { width: 100%; box-sizing: border-box; min-height: 66px; font-size: var(--wd-fs-pane); line-height: 1.55; resize: vertical; }
.wd-board-target-row { flex-direction: row; align-items: center; gap: var(--wd-s-u6); }
.wd-side-section-h-inline { font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-text3); }
.wd-board-target { width: 88px; height: 28px; }
.wd-board-chapter-notes, .wd-board-chapter-kids { display: flex; flex-direction: column; gap: var(--wd-s-u1); }
.wd-board-chapter-note, .wd-board-chapter-kid { display: flex; flex-direction: column; align-items: stretch; gap: var(--wd-s-u1); width: 100%; padding: var(--wd-s-u5) var(--wd-s-u7); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font: inherit; text-align: left; cursor: pointer; }
.wd-board-chapter-note:hover, .wd-board-chapter-kid:hover { background: var(--wd-hover); }
.wd-board-chapter-note .t { font-size: var(--wd-fs-pane); font-weight: 550; color: var(--wd-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-board-chapter-note .x { font-size: var(--wd-fs-micro); color: var(--wd-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-board-chapter-kid { flex-direction: row; align-items: baseline; gap: var(--wd-s-u6); }
.wd-board-chapter-actions { display: flex; align-items: center; gap: var(--wd-s-2); padding-top: var(--wd-s-2); border-top: 1px dashed var(--wd-border-soft); }
.wd-board-chapter-actions .grow { flex: 1; }

/* 批次 3 · 对话页签收敛：即改即存标题 / 图标星标 / 行 hover 动作 / ⋯ 菜单 */
.wd-chats-title-input { flex: 1; min-width: 120px; font-size: var(--wd-fs-pane); font-weight: 600; border-color: transparent; background: transparent; padding: var(--wd-s-u2) var(--wd-s-u4); height: 30px; }
.wd-chats-title-input:hover { border-color: var(--wd-border-soft); }
.wd-chats-title-input:focus { border-color: var(--wd-accent-ring); background: var(--wd-bg); }
.wd-chats-star { flex: none; width: 28px; height: 28px; color: var(--wd-text3); display: inline-flex; align-items: center; justify-content: center; border-radius: var(--wd-r-sm); }
.wd-chats-star:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-chats-star.is-on { color: var(--wd-accent); }
.wd-chats-more { position: relative; flex: none; }
.wd-chats-more > summary, .wd-chat-row-more > summary { list-style: none; cursor: pointer; }
.wd-chats-more > summary::-webkit-details-marker, .wd-chat-row-more > summary::-webkit-details-marker { display: none; }
.wd-chats-more-btn { width: 28px; height: 28px; color: var(--wd-text2); border-radius: var(--wd-r-sm); display: inline-flex; align-items: center; justify-content: center; }
.wd-chats-more-btn:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-chats-more-menu { position: absolute; right: 0; z-index: 30; min-width: 132px; padding: var(--wd-s-u3); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); background: var(--wd-panel); box-shadow: 0 8px 24px rgba(0, 0, 0, .14); display: flex; flex-direction: column; gap: var(--wd-s-u2); }
.wd-chats-detail-actions .wd-chats-more-menu { bottom: calc(100% + 4px); }
.wd-chat-row .wd-chats-more-menu { top: calc(100% + 2px); }
.wd-chats-more-item { display: block; width: 100%; padding: var(--wd-s-u4) var(--wd-s-u6); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-caption); text-align: left; cursor: pointer; white-space: nowrap; }
.wd-chats-more-item:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-chats-more-item.is-danger { color: var(--wd-err); }
.wd-chats-more-item.is-danger:hover { background: var(--wd-error-soft); }
.wd-chat-row { padding-right: var(--wd-s-u48); }
.wd-chat-row-preview { margin-top: var(--wd-s-u1); font-size: var(--wd-fs-caption); color: var(--wd-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-chat-row-sub { margin-top: var(--wd-s-u2); display: flex; align-items: center; gap: var(--wd-s-u4); flex-wrap: nowrap; overflow: hidden; }
.wd-chat-row-acts { position: absolute; top: 5px; right: 5px; margin: 0; gap: var(--wd-s-u2); }
.wd-chat-act { width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; border-radius: var(--wd-r-sm); color: var(--wd-text3); background: var(--wd-panel); }
.wd-chat-act:hover { background: var(--wd-hover-strong); color: var(--wd-text); }
.wd-chat-row-more { position: relative; display: inline-flex; }
.wd-chats-object-sel { flex: none; max-width: 42%; }

/* 批次 3 · 导入中心四区与素材页常驻入口 */
.wd-lib-nav { align-items: center; gap: var(--wd-s-2); }
.wd-lib-import-btn { flex: none; margin-left: auto; }
.wd-import-center { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-import-sections { align-self: flex-start; }
.wd-import-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: var(--wd-s-2); }
.wd-import-card { display: flex; flex-direction: column; gap: var(--wd-s-u5); padding: var(--wd-s-u7); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-import-card-t { display: flex; align-items: center; gap: var(--wd-s-u6); font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-import-card-d { flex: 1; font-size: var(--wd-fs-caption); line-height: 1.55; color: var(--wd-text2); }
.wd-import-card-a { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-import-kind { flex: none; padding: var(--wd-s-u1) var(--wd-s-u5); border-radius: 999px; font-size: var(--wd-fs-micro); font-weight: 600; }
.wd-import-kind.is-import { background: var(--wd-accent-soft, rgba(60, 100, 160, .12)); color: var(--wd-accent); }
.wd-import-kind.is-sync { background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-import-form { display: flex; flex-direction: column; gap: var(--wd-s-u5); }
.wd-import-form-a { display: flex; align-items: center; gap: var(--wd-s-2); }

/* 批次 4 · 表格上下文工具条 / 摘要关键词 chips 与 AI 生成弹窗 */
.wd-table-ctxbar { display: inline-flex; align-items: center; gap: var(--wd-s-u4); margin-left: var(--wd-s-u6); padding-left: var(--wd-s-u7); border-left: 1px dashed var(--wd-border); flex: none; flex-wrap: nowrap; }
.wd-table-ctxbar[style*="none"] { display: none !important; }
.wd-table-ctx-label { font-size: var(--wd-fs-caption); color: var(--wd-text3); font-weight: 600; }
.wd-table-ctx-btn { height: 26px; padding: 0 var(--wd-s-u6); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-caption); line-height: 1; cursor: pointer; white-space: nowrap; }
.wd-table-ctx-btn:hover { border-color: var(--wd-accent); color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-table-ctx-btn.is-danger:hover { border-color: var(--wd-error); color: var(--wd-error); background: var(--wd-error-soft); }
.wd-table-ctx-btn:disabled { opacity: .4; cursor: default; pointer-events: none; }
.wd-meta-field-label { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-meta-ai-acts { display: inline-flex; align-items: center; gap: var(--wd-s-u4); flex-wrap: wrap; }
.wd-meta-ai-btn { gap: var(--wd-s-u3); }
.wd-project-abstract { width: 100%; min-height: 110px; line-height: 1.7; resize: vertical; }
.wd-kw-editor { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-u4); padding: var(--wd-s-u4) var(--wd-s-u6); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-kw-editor:focus-within { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-kw-chips { display: contents; }
.wd-kw-chip { display: inline-flex; align-items: center; gap: var(--wd-s-u2); padding: var(--wd-s-u1) var(--wd-s-u3) var(--wd-s-u1) var(--wd-s-u6); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-caption); line-height: 1.6; }
.wd-kw-x { border: 0; background: transparent; color: inherit; cursor: pointer; font-size: var(--wd-fs-caption); line-height: 1; padding: 0 var(--wd-s-u2); opacity: .7; }
.wd-kw-x:hover { opacity: 1; }
.wd-kw-empty { font-size: var(--wd-fs-caption); color: var(--wd-text3); padding-left: var(--wd-s-u2); }
.wd-kw-entry { flex: 1 1 120px; min-width: 120px; border: 0 !important; box-shadow: none !important; padding: var(--wd-s-u1) var(--wd-s-u2) !important; height: 24px; background: transparent !important; }
.wd-meta-gen { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-meta-gen-loading { display: flex; align-items: center; gap: var(--wd-s-u6); padding: var(--wd-s-5); color: var(--wd-text2); font-size: var(--wd-fs-ui); }
.wd-meta-gen-err { display: flex; align-items: flex-start; gap: var(--wd-s-u6); padding: var(--wd-s-2) var(--wd-s-3); border-radius: var(--wd-r-sm); background: var(--wd-error-soft); color: var(--wd-error); font-size: var(--wd-fs-ui); line-height: 1.6; }
.wd-meta-gen-lead { font-size: var(--wd-fs-caption); color: var(--wd-text2); line-height: 1.6; }
.wd-meta-gen .wd-set-field { display: flex; flex-direction: column; gap: var(--wd-s-u4); }
.wd-meta-gen .wd-set-field > label { display: flex; align-items: center; justify-content: space-between; font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-meta-gen-abstract { width: 100%; min-height: 150px; line-height: 1.8; resize: vertical; }
.wd-meta-gen-keywords { width: 100%; }
.wd-meta-gen-count { font-size: var(--wd-fs-caption); font-weight: 400; color: var(--wd-text3); }
.wd-meta-gen-foot { display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; }

/* 批次 5 · 首页「写作记录」写作日历（GitHub 贡献图式五档色阶，暖纸主题） */
.wd-wc-home-slot { margin: 0 0 var(--wd-s-5); }
.wd-wc-card { padding: var(--wd-s-4) var(--wd-s-5); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-panel); }
.wd-wc-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--wd-s-3); flex-wrap: wrap; margin-bottom: var(--wd-s-3); }
.wd-wc-title-wrap { min-width: 0; }
.wd-wc-title-row { display: flex; align-items: baseline; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-wc-title { font-size: var(--wd-fs-ui); font-weight: 650; color: var(--wd-text); }
.wd-wc-sum { font-size: var(--wd-fs-caption); color: var(--wd-text2); }
.wd-wc-sub { margin-top: var(--wd-s-u2); font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-wc-tools { display: flex; align-items: center; gap: var(--wd-s-2); flex: none; }
.wd-wc-proj { max-width: 240px; }
.wd-wc-loading { padding: var(--wd-s-5); font-size: var(--wd-fs-ui); color: var(--wd-text3); }
.wd-wc-empty { padding: var(--wd-s-5) var(--wd-s-3); font-size: var(--wd-fs-ui); color: var(--wd-text3); text-align: center; }
.wd-wc-scroll { overflow-x: auto; padding: var(--wd-s-u2) var(--wd-s-u1) var(--wd-s-u3); }
.wd-wc-body { display: flex; align-items: flex-start; gap: var(--wd-s-u6); min-width: max-content; }
.wd-wc-weekdays { display: grid; grid-template-rows: repeat(7, 11px); gap: var(--wd-s-u3); padding-top: var(--wd-s-u17); flex: none; }
.wd-wc-wd { width: 12px; font-size: var(--wd-fs-micro); line-height: 11px; color: transparent; }
.wd-wc-wd.is-shown { color: var(--wd-text3); }
.wd-wc-gridwrap { display: flex; flex-direction: column; gap: var(--wd-s-u3); }
.wd-wc-months { display: grid; grid-template-columns: repeat(53, 11px); column-gap: var(--wd-s-u3); height: 14px; }
.wd-wc-month { font-size: var(--wd-fs-micro); line-height: 14px; color: var(--wd-text3); white-space: nowrap; grid-row: 1; }
.wd-wc-grid { display: grid; grid-template-rows: repeat(7, 11px); grid-auto-flow: column; grid-auto-columns: 11px; gap: var(--wd-s-u3); }
.wd-wc-cell { width: 11px; height: 11px; padding: 0; border: 0; border-radius: 2px; background: color-mix(in srgb, var(--wd-text3) 14%, transparent); cursor: pointer; display: inline-block; box-sizing: border-box; }
.wd-wc-cell.lv0 { background: color-mix(in srgb, var(--wd-text3) 13%, transparent); }
.wd-wc-cell.lv1 { background: color-mix(in srgb, var(--wd-ok) 26%, var(--wd-panel)); }
.wd-wc-cell.lv2 { background: color-mix(in srgb, var(--wd-ok) 46%, var(--wd-panel)); }
.wd-wc-cell.lv3 { background: color-mix(in srgb, var(--wd-ok) 68%, var(--wd-panel)); }
.wd-wc-cell.lv4 { background: color-mix(in srgb, var(--wd-ok) 92%, var(--wd-panel)); }
.wd-wc-cell.is-out { background: transparent; border: 1px dashed var(--wd-border-soft); cursor: default; }
.wd-wc-cell.is-today { box-shadow: 0 0 0 1px var(--wd-text2); }
.wd-wc-grid .wd-wc-cell:hover { outline: 1.5px solid var(--wd-accent); outline-offset: 1px; }
.wd-wc-grid .wd-wc-cell.is-sel { outline: 2px solid var(--wd-accent); outline-offset: 1px; box-shadow: 0 0 0 3px var(--wd-accent-soft); }
.wd-wc-foot { display: flex; align-items: center; justify-content: flex-end; margin-top: var(--wd-s-u2); }
.wd-wc-legend { display: inline-flex; align-items: center; gap: var(--wd-s-u3); font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-wc-legend-cell { width: 11px; height: 11px; cursor: default; }
.wd-wc-legend-sep { opacity: .5; }
.wd-wc-legend-note { white-space: nowrap; }
.wd-wc-detail { margin-top: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); }
.wd-wc-detail-head { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-wc-detail-date { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-wc-detail-total { font-size: var(--wd-fs-caption); color: var(--wd-text2); }
.wd-wc-detail-list { margin-top: var(--wd-s-u4); display: flex; flex-direction: column; gap: var(--wd-s-u3); }
.wd-wc-detail-row { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); font-size: var(--wd-fs-caption); }
.wd-wc-detail-name { color: var(--wd-text2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-wc-detail-words { flex: none; font-weight: 600; color: var(--wd-ok); }
.wd-wc-detail-empty { font-size: var(--wd-fs-caption); color: var(--wd-text3); }

/* 批次 7：英文界面排版适配（拉丁无衬线 UI / 拉丁衬线正文；收紧字距与窄屏内边距） */
.wd-app[data-wd-lang="en"] {
  --wd-font-ui: -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif;
  --wd-font-body: "Iowan Old Style", "Palatino Linotype", Palatino, "Times New Roman", Georgia, serif;
}
.wd-app[data-wd-lang="en"] .wd-proj-title,
.wd-app[data-wd-lang="en"] .wd-chapter-title-editor,
.wd-app[data-wd-lang="en"] .wd-btn,
.wd-app[data-wd-lang="en"] .wd-pane-head,
.wd-app[data-wd-lang="en"] .wd-tab,
.wd-app[data-wd-lang="en"] .wd-seg-btn,
.wd-app[data-wd-lang="en"] .wd-workflow-nav,
.wd-app[data-wd-lang="en"] .wd-stepbar { letter-spacing: 0; }
.wd-app[data-wd-lang="en"] .wd-pane-head { gap: var(--wd-s-1); }
.wd-app[data-wd-lang="en"] .wd-root[data-narrow="1"] .wd-btn { padding-left: var(--wd-s-2); padding-right: var(--wd-s-2); }
.wd-app[data-wd-lang="en"] .wd-root[data-narrow="2"] .wd-pane-head { padding-left: var(--wd-s-1); padding-right: var(--wd-s-1); }
.wd-app[data-wd-lang="en"] .wd-root[data-narrow="2"] .wd-left { width: 196px; }
html[lang="en"] .wd-modal,
html[lang="en"] .wd-modal button,
html[lang="en"] .wd-modal input,
html[lang="en"] .wd-modal select,
html[lang="en"] .wd-modal textarea { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif; }
`


    /* 样式表按区域拆成 4 个源文件（01a–01d），按上面的顺序直接拼接；顺序即 CSS 级联顺序。 */
    const STYLE_SHEET = [STYLE_SHEET_PART_1, STYLE_SHEET_PART_2, STYLE_SHEET_PART_3, STYLE_SHEET_PART_4].join('')
