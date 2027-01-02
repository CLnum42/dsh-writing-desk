    /* ───────────────────────── 样式表 · 纸面 / 四段流程 / 大纲重设计 / 主旨简报 / 富文本编辑器 / 学术对象 / 注释 / 查找替换 ───────────────────────── */
    const STYLE_SHEET_PART_4 = `
/* ── 纸面：③ 章节页中间只留正文写作编辑窗口（19q-paper-flow.js） ──
 * 与 ④ 全稿同构：滚动在纸外的 .wd-paper-scroll 上（滚动条位于纸张外侧最右），纸卡随内容增高、至少占满一屏。 */
/* 四视图统一卡片外壳：③ 章节 / ④ 全稿与 ①② 共用画布留白（12px）与卡片间距（10px）；
   侧栏面板统一 12px 圆角，中栏稿纸卡片 16px 圆角；专注模式退回归零满幅。 */
/* 助手停靠右栏的卡片外壳写在 .wd-aw-layer.is-pane 自身（见下），不再按父视图分别打补丁，
   ② 提纲 / ① 素材 / ③ 章节 / ④ 全稿 四视图轮廓一致。 */
.wd-ws.write, .wd-ws.body { gap: var(--wd-s-3); padding: var(--wd-s-3); }
.wd-ws.write > .wd-outline, .wd-ws.body > .wd-outline { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); overflow: hidden; }
.wd-ws.write > .wd-materials, .wd-ws.write > .wd-body-checks, .wd-ws.body > .wd-materials, .wd-ws.body > .wd-body-checks { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); overflow: hidden; }
.wd-ws.write > .wd-center, .wd-ws.body > .wd-body-center { background: var(--wd-bg); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); box-shadow: var(--wd-shadow-paper); overflow: hidden; }
/* 批次 12：纸面通高（与左右栏卡片等高），中栏卡片即稿纸；内层纸面同底无缝 */
.wd-editor .wd-paper-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: var(--wd-s-1) var(--wd-s-4) var(--wd-s-1); }
.wd-editor .wd-paper { border-color: transparent; border-radius: 0; box-shadow: none; }
.wd-editor .wd-paper:focus-within { border-color: transparent; box-shadow: none; }
.wd-paper-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: var(--wd-s-2) var(--wd-s-4) var(--wd-s-6); }
.wd-paper { position: relative; flex: none; min-height: 100%; box-sizing: border-box; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; display: flex; flex-direction: column; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); overflow: clip; background: var(--wd-bg); box-shadow: var(--wd-shadow-paper); transition: var(--wd-t);; }
/* ③ 章节底栏的下一节极简入口（批次 12）：原先吸在纸面底边的预告条会遮正文，已改为底栏内的小胶囊 */
.wd-next-sec-mini { flex: 0 1 auto; min-width: 0; max-width: 240px; display: inline-flex; align-items: center; gap: var(--wd-s-1); height: 22px; padding: 0 var(--wd-s-2); border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-micro); line-height: 1; cursor: pointer; transition: var(--wd-t); }
.wd-next-sec-mini:hover { color: var(--wd-accent); border-color: color-mix(in srgb, var(--wd-accent) 40%, transparent); background: var(--wd-accent-soft); }
.wd-next-sec-mini:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-next-sec-mini-k { flex: none; color: var(--wd-text3); letter-spacing: .04em; white-space: nowrap; }
.wd-next-sec-mini-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; color: var(--wd-text); }
.wd-next-sec-mini:hover .wd-next-sec-mini-t { color: var(--wd-accent); }
.wd-next-sec-mini .wd-ic { flex: none; opacity: .7; }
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
.wd-body-center { background: var(--wd-bg); }
.wd-body-main { flex: 1; min-height: 0; display: flex; flex-direction: column; }
/* 章节 / 全文共用的编辑器顶行（buildDocTopbar）：历史按钮放左，AI 辅助 + 版本提交放右 */
.wd-doc-toolbar { display: flex; align-items: center; flex-wrap: nowrap; gap: var(--wd-s-2); min-width: 0; overflow: hidden; }
.wd-doc-toolbar .grow { flex: 1; min-width: 8px; }
.wd-doc-toolbar-left { display: flex; align-items: center; gap: var(--wd-s-2); flex: none; min-width: 0; white-space: nowrap; }
/* 左簇分隔线：历史图标（保存 / 撤销 / 重做）｜ 专注模式（同属纯图标按钮，和右侧文字按钮分开） */
.wd-doc-sep { flex: none; width: 1px; height: 14px; margin: 0 var(--wd-s-1); background: var(--wd-border-soft); }
.wd-doc-toolbar-left .wd-focus-toggle { color: var(--wd-text2); }
.wd-doc-toolbar .wd-ai-trigger { margin-left: var(--wd-s-1); }
/* AI 入口统一：✦ + 文字，紫藤色（与批注层同色系），全站一致 */
.wd-ai-trigger:not(.wd-btn-primary) { border-color: var(--wd-comment-ring); background: var(--wd-comment-soft); color: var(--wd-ai); }
.wd-ai-trigger:not(.wd-btn-primary) .wd-ic { color: var(--wd-ai); }
.wd-ai-trigger:not(.wd-btn-primary):hover:not(:disabled) { border-color: var(--wd-comment); background: color-mix(in srgb, var(--wd-comment) 18%, transparent); color: var(--wd-ai); }
/* 顶行右侧文字按钮（AI 起草 / AI 审读 / 章节正文 / 版本提交 / AI 写作）唯一外观：同高同字号同内边距同色调，由 buildDocActionBtn 统一产出 */
.wd-doc-toolbar .wd-doc-btn { height: 24px; padding: 0 var(--wd-s-2); gap: var(--wd-s-1); font-size: var(--wd-fs-pane); font-weight: 500; line-height: 1; color: var(--wd-text); }
.wd-doc-toolbar .wd-doc-btn.wd-btn-primary { color: var(--wd-on-accent); }
.wd-body-totalbar { flex: none; width: 100%; max-width: calc(var(--wd-paper-max) + 28px); margin: 0 auto; box-sizing: border-box; padding: var(--wd-s-3) var(--wd-s-4) var(--wd-s-2); font-size: var(--wd-fs-pane); color: var(--wd-text3); }
/* 章节 / 全文共用的编辑器底栏（buildEditorFoot）：字数 + 进度 + 引用检查数固定在下方 */
.wd-body-foot { flex: none; padding: var(--wd-s-1) var(--wd-s-4) var(--wd-s-3); }
/* 顶行文稿级操作：保存（纯图标）/ 撤销键入 / 重做键入；与 AI 辅助、版本提交同一行 */
.wd-history-bar { display: inline-flex; align-items: center; gap: var(--wd-s-1); flex: none; }
.wd-history-btn { width: 24px; height: 24px; color: var(--wd-text2); }
.wd-history-btn[data-rich-action="save"] { color: var(--wd-text2); }
.wd-history-btn[data-rich-action="save"].is-dirty { color: var(--wd-accent); }
.wd-history-btn:hover:not(:disabled) { background: var(--wd-hover); color: var(--wd-text); }
.wd-history-btn:disabled { opacity: .24; cursor: default; }
.wd-history-btn:disabled:hover { background: transparent; color: var(--wd-text3); }
.wd-history-btn.is-saved { color: var(--wd-ok); background: var(--wd-ok-soft); }
.wd-history-btn.is-saved:hover:not(:disabled) { color: var(--wd-ok); background: var(--wd-ok-soft); }
.wd-history-btn:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-history-btn .wd-ic { width: 16px; height: 16px; }
/* ④ 全文：与 ②③ 同一张中栏稿纸卡片（16px 圆角、纸张投影、--wd-paper-max 正文列） */
.wd-body-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: var(--wd-s-1) var(--wd-s-4) var(--wd-s-1); }
.wd-body-paper { width: 100%; max-width: var(--wd-paper-max); min-height: 100%; box-sizing: border-box; margin: 0 auto; padding: var(--wd-paper-pt) var(--wd-paper-px) var(--wd-paper-pb); border-color: transparent; border-radius: 0; background: var(--wd-bg); box-shadow: none; transition: var(--wd-t); }
.wd-body-paper:focus-within { border-color: transparent; box-shadow: none; }
.wd-body-sec { padding: 0 0 var(--wd-s-3); }
.wd-body-sec .wd-rich-pm > :last-child, .wd-subtree-sec .wd-rich-pm > :last-child { margin-bottom: 0; }
.wd-body-h { display: flex; align-items: baseline; gap: var(--wd-s-2); margin: var(--wd-s-8) 0 var(--wd-s-3); font-family: var(--wd-font-body); font-weight: 600; color: var(--wd-text); line-height: 1.35; }
.wd-body-sec:first-of-type .wd-body-h { margin-top: 0; }
h1.wd-body-h { font-size: var(--wd-fs-h2); }
h2.wd-body-h { font-size: 1.2em; margin-top: var(--wd-s-3); margin-bottom: var(--wd-s-2); }
h3.wd-body-h { font-size: 1.06em; margin-top: var(--wd-s-3); margin-bottom: var(--wd-s-2); }
.wd-body-num { flex: none; color: var(--wd-text3); font-variant-numeric: tabular-nums; font-weight: 500; }
.wd-body-title { min-width: 0; overflow-wrap: anywhere; }
.wd-body-h .wd-body-title-input { flex: 1; min-width: 0; width: auto; box-sizing: border-box; margin: 0; padding: var(--wd-s-1) var(--wd-s-1); border: 1px solid transparent; border-radius: var(--wd-r-xs); background: transparent; color: inherit; font: inherit; line-height: inherit; letter-spacing: inherit; outline: none; }
.wd-body-h .wd-body-title-input:hover { background: var(--wd-hover); }
.wd-body-h .wd-body-title-input:focus { border-color: var(--wd-accent); background: var(--wd-bg); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-body-hmeta { flex: none; margin-left: auto; display: inline-flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-micro); font-weight: 400; color: var(--wd-text3); }
.wd-body-lazy { display: flex; align-items: center; justify-content: center; color: var(--wd-text3); font-size: var(--wd-fs-pane); border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-sm); }
.wd-body-write { max-width: none; margin: 0; border: 0; border-radius: 0; box-shadow: none; background: transparent; overflow: visible; min-height: 0; display: block; }
.wd-body-write:focus-within { box-shadow: inset 0 0 0 1px var(--wd-accent-soft); border-radius: var(--wd-r-sm); }
.wd-body-write .wd-draft { display: block; overflow: hidden; resize: none; padding: var(--wd-s-1) var(--wd-s-2); min-height: 132px; }
.wd-body-write .wd-paper-mirror { padding: var(--wd-s-1) var(--wd-s-2); }
/* ④ 左栏已与 ② / ③ 共用同一套大纲（头部 / 进度 / .wd-tree 行），这里只留右栏统计行用到的标题样式 */
.wd-body-nav-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-body-checks > .wd-pane-body { flex: 1; min-height: 0; overflow-y: auto; padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-5); display: flex; flex-direction: column; gap: var(--wd-s-3); }
.wd-body-card { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); padding: var(--wd-s-2) var(--wd-s-3); background: var(--wd-bg); display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-body-card-h { display: flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text2); }
.wd-body-issues { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-body-issue { font-size: var(--wd-fs-pane); line-height: 1.5; color: var(--wd-text2); overflow-wrap: anywhere; }
.wd-body-stats { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-body-stat-row { display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-1) var(--wd-s-2); border: 0; background: transparent; border-radius: var(--wd-r-sm); font: inherit; font-size: var(--wd-fs-pane); color: var(--wd-text2); text-align: left; cursor: pointer; }
.wd-body-stat-row:hover { background: var(--wd-bg3); }
.wd-body-stat-w { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-body-stat-s { flex: none; min-width: 3.4em; text-align: right; font-size: var(--wd-fs-micro); }

/* —— 四段流程导航 + inbox 三态（设计稿 §3 / §4） —— */
.wd-flowseg { gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-1); }
.wd-flowseg-btn { gap: var(--wd-s-1); padding: 0 var(--wd-s-2); }
.wd-flowseg-no { flex: none; color: var(--wd-text3); font-size: var(--wd-fs-pane); line-height: 1; }
.wd-flowseg-label { flex: none; line-height: 1; }
.wd-flowseg-arrow { flex: none; display: inline-flex; align-items: center; color: var(--wd-text3); opacity: .55; padding: 0; user-select: none; }
.wd-flowseg-arrow svg { width: 10px; height: 10px; display: block; }
.wd-flowseg-badge { flex: none; color: var(--wd-text3); font-size: var(--wd-fs-micro); font-weight: 500; line-height: 1; font-variant-numeric: tabular-nums; margin-left: var(--wd-s-1); }
.wd-flowseg-btn.on .wd-flowseg-badge { color: var(--wd-accent); font-weight: 600; }
.wd-triad-host { flex: none; padding: var(--wd-s-2) var(--wd-s-3) 0; }
.wd-triad { width: auto; max-width: 560px; }
.wd-triad-btn { flex: 0 1 auto; min-width: 104px; justify-content: center; gap: var(--wd-s-2); padding: 0 var(--wd-s-4); }

/* ═══ 章节大纲重设计（整理页 / 写作页共用同一套视觉与操作） ═══
   层次：① 标题与计数收在一行，次要操作居中；② 行内按「层级箭头 → 编号 → 标题 → 状态点 / 字数 / ⋯」排布，
   状态点移到右侧避免像单选按钮；③ 选中用左侧 3px 圆角色条 + 淡底色；④ 底部操作分组：新建类按钮两枚并排、
   「＋ 新建章节」为主按钮、图例单行截断（完整说明在 tooltip）。 */
.wd-outline .wd-pane-head, .wd-org-head { padding: var(--wd-s-3) var(--wd-s-3) var(--wd-s-2); gap: var(--wd-s-2); }
.wd-outline .wd-pane-title, .wd-org-head .wd-pane-title { font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text); letter-spacing: .2px; }
.wd-outline-total { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-outline .wd-pane-head .wd-btn, .wd-org-head .wd-btn {
  height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2) 0 var(--wd-s-2); gap: var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm);
  background: var(--wd-bg); color: var(--wd-text2); font-size: var(--wd-fs-pane); font-weight: 500; box-shadow: var(--wd-shadow-1);
}
.wd-outline .wd-pane-head .wd-btn:hover, .wd-org-head .wd-btn:hover { color: var(--wd-accent); border-color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-outline .wd-pane-head .wd-iconbtn:hover, .wd-org-head .wd-iconbtn:hover { background: var(--wd-hover); }

.wd-tree { padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-3); }
.wd-tree .wd-node-row { gap: 0 var(--wd-s-1); min-height: 34px; padding: var(--wd-s-1) var(--wd-s-1) var(--wd-s-1) 0; border-radius: var(--wd-r-sm); flex-wrap: wrap; }
.wd-tree .wd-node-row::before {
  content: ''; position: absolute; left: 0; top: 7px; bottom: 7px; width: 2px; border-radius: var(--wd-r-xs);
  background: var(--wd-accent); opacity: 0; pointer-events: none; transition: var(--wd-t);;
}
/* 5.1 章节行选中与列表 / 页签同一符号：浅蓝底 + 2px 墨蓝描边（不再用左侧竖条） */
.wd-tree .wd-node-row.active { background: var(--wd-sel-bg); box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
.wd-tree .wd-node-row.active::before { opacity: 0; }
.wd-tree .wd-node-row.active:hover { background: var(--wd-sel-bg); }
.wd-tree .wd-node-row:hover:not(.active) { background: var(--wd-hover); }
.wd-tree .wd-node-grip { width: 9px; margin-left: calc(-1 * var(--wd-s-1)); }
.wd-tree .wd-node-caret { width: 18px; height: 18px; border-radius: var(--wd-r-xs); }
.wd-tree .wd-node-caret:hover { background: var(--wd-hover-strong); color: var(--wd-text); }
.wd-tree .wd-node-num { min-width: 12px; margin: 0 var(--wd-s-1) 0 0; font-size: var(--wd-fs-micro); font-weight: 400; color: var(--wd-text3); opacity: .55; letter-spacing: .1px; }
.wd-tree .wd-node-row.active .wd-node-num { color: var(--wd-text3); opacity: .7; }
.wd-tree .wd-node-title { display: block; line-height: 1.45; font-size: var(--wd-fs-ui); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; -webkit-line-clamp: unset; user-select: none; -webkit-user-select: none; }
.wd-tree .wd-node-num { user-select: none; -webkit-user-select: none; }
.wd-tree .wd-node-row.active .wd-node-title { color: var(--wd-text); font-weight: 600; }
.wd-tree .wd-node-row .wd-node-dot { flex: none; width: 6px; height: 6px; margin: 0 var(--wd-s-1) 0 var(--wd-s-1); }
.wd-tree .wd-node-row .wd-dot-empty { box-shadow: inset 0 0 0 1px var(--wd-state-empty); }
.wd-tree .wd-node-words { flex: none; margin: 0; font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; }
.wd-tree .wd-node-more { width: 20px; height: 20px; border-radius: var(--wd-r-xs); }
.wd-tree .wd-node-more:hover { background: var(--wd-hover-strong); }
/* 目录行内摘要（②③④ 同一套）：素材数 + 规划字数 + 正文状态点，弱色小字常驻行右侧；行保持单行，就地改名时让位给输入框 */
.wd-tree .wd-node-summary { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); margin-left: var(--wd-s-1); font-size: var(--wd-fs-micro); line-height: 1; color: var(--wd-text3); white-space: nowrap; font-variant-numeric: tabular-nums; }
.wd-tree .wd-node-row.active .wd-node-summary { color: var(--wd-text2); }
.wd-tree .wd-node-summary .wd-node-meta-item { flex: none; white-space: nowrap; }
.wd-tree .wd-node-body-dot { flex: none; display: inline-block; width: 6px; height: 6px; border-radius: 50%; box-sizing: border-box; }
.wd-tree .wd-node-body-dot.has-body { background: var(--wd-accent); }
.wd-tree .wd-node-body-dot.no-body { box-shadow: inset 0 0 0 1px var(--wd-state-empty); }
.wd-tree .wd-node-row:not([data-editing="1"]) { flex-wrap: nowrap; }
.wd-tree .wd-node-row[data-editing="1"] .wd-node-summary { display: none; }
.wd-tree .wd-node-meta { width: calc(100% - 52px); margin: calc(-1 * var(--wd-s-1)) 0 var(--wd-s-1) var(--wd-s-12); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-tree .wd-node-row.active .wd-node-meta { color: var(--wd-text2); }
.wd-node-edit {
  flex: 1; min-width: 0; height: 22px; padding: 0 var(--wd-s-1); margin: calc(-1 * var(--wd-s-1)) 0; border: 1px solid var(--wd-accent); border-radius: var(--wd-r-xs);
  background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); font-weight: 500; line-height: 1.45;
  outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring);
}
/* 4.5 就地改名的字数计数器：正常贴右下方灰字，超过 60 字标红并说明 */
.wd-node-edit-count { flex: 0 0 100%; padding-left: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-node-edit-count.is-over { color: var(--wd-error); }
.wd-node-edit.is-invalid { border-color: var(--wd-error); box-shadow: 0 0 0 2px color-mix(in srgb, var(--wd-error) 22%, transparent); }
.wd-tree .wd-node-row[data-editing="1"] { background: var(--wd-bg); cursor: default; }
.wd-tree .wd-node-row[data-editing="1"] .wd-node-grip { opacity: 0; }
.wd-tree .wd-node-children { margin-left: var(--wd-s-3); padding-left: var(--wd-s-2); border-left: 1px solid var(--wd-border); }

/* 大纲底部：两枚轻量新建按钮并排 + 主按钮「＋ 新建章节」+ 单行快捷键提示 */
.wd-outline-foot.wd-org-foot { gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-3); }
.wd-outline-newrow.wd-org-newrow { display: grid; grid-template-columns: 1fr 1fr; gap: var(--wd-s-2); padding: 0; }
.wd-outline-newrow .wd-linkbtn {
  display: inline-flex; align-items: center; justify-content: center; height: 26px; padding: 0 var(--wd-s-2);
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
.wd-tree .wd-node-gist-line { display: none; align-items: center; gap: var(--wd-s-1); width: calc(100% - 52px); margin: calc(-1 * var(--wd-s-1)) 0 var(--wd-s-1) var(--wd-s-12); min-width: 0; font-size: var(--wd-fs-micro); line-height: 1.45; }
.wd-tree .wd-node-row.has-gist .wd-node-gist-line { display: flex; }
.wd-tree .wd-node-row.has-gist .wd-node-meta { display: none; }
.wd-tree .wd-node-gist { flex: 1; min-width: 0; color: var(--wd-text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: text; }
.wd-tree .wd-node-gist:hover { color: var(--wd-accent); }
.wd-tree .wd-node-gist-line .wd-node-gist-edit { width: 100%; flex: 1; }

/* ② 大纲页中栏：本节简报（主旨 + 核心观点） */
.wd-org-brief { flex: none; margin: 0 var(--wd-s-2) var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); display: flex; flex-direction: column; gap: var(--wd-s-2); }

/* ② 大纲页中栏：一张连续的大纲规划稿（大纲框架 + 可编辑正文 + 笔记链接） */
.wd-plan-sub { flex: none; padding: 0 var(--wd-s-3) var(--wd-s-2); font-size: var(--wd-fs-micro); line-height: 1.55; color: var(--wd-text3); }
.wd-plan-paper { flex: 1 1 0; min-height: 0; overflow-y: auto; padding: var(--wd-s-1) var(--wd-s-6) var(--wd-s-10); background: var(--wd-bg); }
.wd-plan-sec { position: relative; max-width: 760px; margin: 0 auto; padding: var(--wd-s-3) 0 var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); transition: var(--wd-t);; }
.wd-plan-sec:last-child { border-bottom: 0; }
.wd-plan-sec.depth-1 { padding-left: var(--wd-s-4); }
.wd-plan-sec.depth-2 { padding-left: var(--wd-s-8); }
.wd-plan-sec.depth-3 { padding-left: var(--wd-s-10); }
.wd-plan-sec.drop-into { border-radius: var(--wd-r-sm); background: var(--wd-accent-soft); box-shadow: inset 0 0 0 1px var(--wd-accent-ring); }
.wd-plan-sec-head { display: flex; align-items: baseline; gap: var(--wd-s-2); min-width: 0; }
/* ② 规划稿：当前小节的标题行吸顶（编号 + 标题 + 笔记数），长规划滚动时不丢上下文；③ 右栏紧凑规划页不吸 */
.wd-org-board-rich .wd-plan-paper:not(.wd-mat-planpaper) .wd-plan-sec-head { position: sticky; top: 0; z-index: 6; padding: var(--wd-s-1) 0 var(--wd-s-2); background: var(--wd-bg); box-shadow: inset 0 -1px 0 var(--wd-border-soft); }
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
.wd-brief { flex: none; margin: var(--wd-s-2) 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); overflow: hidden; }
.wd-brief-bar { display: flex; align-items: center; gap: var(--wd-s-2); min-height: 32px; padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-1) var(--wd-s-3); font-size: var(--wd-fs-pane); color: var(--wd-text2); cursor: pointer; user-select: none; -webkit-user-select: none; }
.wd-brief-bar:hover { background: var(--wd-hover); }
.wd-brief-bar:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: -2px; }
.wd-brief-tag { flex: none; display: inline-flex; align-items: center; height: 18px; padding: 0 var(--wd-s-2); border-radius: var(--wd-r-xs); background: var(--wd-bg2); color: var(--wd-text2); font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .2px; }
.wd-brief-summary { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wd-text); font-size: var(--wd-fs-pane); }
.wd-brief-gist-add { flex: none; height: 22px; padding: 0 var(--wd-s-2); border: 1px dashed var(--wd-border); border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; }
.wd-brief-gist-add:hover { color: var(--wd-accent); border-color: var(--wd-accent); border-style: solid; background: var(--wd-accent-soft); }
.wd-brief-count { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; }
.wd-brief-count + .wd-brief-count::before { content: '·'; margin-right: var(--wd-s-1); color: var(--wd-text3); opacity: .6; }
.wd-brief-bar .grow { flex: 1 1 auto; min-width: 4px; }
.wd-brief-panel { display: flex; flex-direction: column; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-3); border-top: 1px dashed var(--wd-border-soft); max-height: 38vh; overflow: auto; }
.wd-brief-field { display: flex; flex-direction: column; gap: var(--wd-s-1); min-width: 0; }
.wd-brief-subhead { display: flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-text2); min-width: 0; }
.wd-brief-subhead .wd-faint { font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-brief-subhead .grow { flex: 1; }
.wd-brief-gist { width: 100%; min-height: 36px; max-height: 96px; font-size: var(--wd-fs-ui); line-height: 1.6; padding: var(--wd-s-2) var(--wd-s-2); resize: none; }
.wd-brief-claims { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-brief-claim { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-bg); border: 1px solid var(--wd-border-soft); cursor: pointer; }
.wd-brief-claim:hover { background: var(--wd-hover); }
.wd-brief-claim input { margin: var(--wd-s-1) 0 0; flex: none; }
.wd-brief-claim-idx { flex: none; min-width: 14px; font-size: var(--wd-fs-micro); line-height: 18px; text-align: right; color: var(--wd-text3); }
.wd-brief-claim-text { flex: 1; min-width: 0; font-size: var(--wd-fs-pane); line-height: 18px; color: var(--wd-text); word-break: break-word; }
.wd-brief-claim.done .wd-brief-claim-text { color: var(--wd-text3); text-decoration: line-through; }
.wd-brief-empty { font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.5; padding: var(--wd-s-1) 0; }
.wd-brief-n { flex: none; display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 16px; padding: 0 var(--wd-s-1); border-radius: 999px; background: var(--wd-bg2); color: var(--wd-text2); font-size: var(--wd-fs-micro); font-weight: 500; }
.wd-brief-go { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-brief-go:hover { color: var(--wd-accent); }
.wd-brief .wd-reqrow .wd-req { min-height: 34px; max-height: 100px; font-size: var(--wd-fs-ui); }

/* rich text editor (note view, P1) */
.wd-rich-box { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-rich-toolbar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-1) var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-rich-tool { height: 24px; padding: 0 var(--wd-s-2); border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); font-weight: 500; line-height: 24px; cursor: pointer; white-space: nowrap; }
.wd-rich-tool:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-rich-tool.on { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-rich-tool:disabled { opacity: .34; cursor: default; }
.wd-rich-tool:disabled:hover { background: transparent; color: var(--wd-text2); }
/* 章节 / 全文统一工具栏：文字格式 ｜ 学术插入（含插入菜单）｜ 编辑工具；保存与撤销重做在顶行；按钮单行不折行 */
.wd-rich-cmd-toolbar { flex-wrap: nowrap; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-1); overflow: hidden; }
.wd-rich-tool.is-overflowed, .wd-rich-sep.is-overflowed { display: none !important; }
.wd-rich-cmd-toolbar::-webkit-scrollbar { display: none; }
.wd-rich-group { flex: none; display: flex; align-items: center; gap: 0; }
.wd-rich-group-insert { gap: var(--wd-s-1); }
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
.wd-rich-cmd-toolbar .wd-rich-primary { padding: 0 var(--wd-s-2); font-weight: 600; color: var(--wd-text); background: transparent; box-shadow: none; }
.wd-rich-cmd-toolbar .wd-rich-primary:hover:not(:disabled) { color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-rich-editor { position: relative; flex: 1 1 0; min-height: 0; overflow: auto; border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-panel); padding: var(--wd-s-3) var(--wd-s-4); cursor: text; }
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
.wd-rich-editor .wd-rich-pm blockquote { margin: 0 0 0.7em; padding: var(--wd-s-1) 0 var(--wd-s-1) var(--wd-s-3); border-left: 3px solid var(--wd-border); color: var(--wd-text2); }
.wd-rich-editor .wd-rich-pm code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; background: var(--wd-bg2); border-radius: var(--wd-r-xs); padding: var(--wd-s-1) var(--wd-s-1); }
.wd-rich-editor .wd-rich-pm pre { margin: 0 0 0.7em; padding: var(--wd-s-3) var(--wd-s-3); background: var(--wd-bg1); border-radius: var(--wd-r-sm); overflow: auto; }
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
.wd-plan-rich-mount > .wd-rich-placeholder { font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); }

/* chapter rich editor (P2) */
.wd-draft-wrap.wd-draft-wrap-rich { border: 0; border-radius: 0; box-shadow: none; background: transparent; overflow: hidden; }
.wd-rich-chapter-host { flex: none; min-height: 0; display: flex; flex-direction: column; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; }
.wd-rich-chapter-editor { flex: none; min-height: 0; display: flex; flex-direction: column; gap: var(--wd-s-2); padding: var(--wd-paper-pt) var(--wd-paper-px) var(--wd-paper-pb); }
.wd-rich-chapter-bar { flex: none; padding: var(--wd-s-1) var(--wd-s-1); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
/* 章节与全文工具条：单行排列，窄宽度时横向滚动，避免按钮折到第二行 */
.wd-rich-chapter-bar.wd-rich-toolbar { flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; gap: var(--wd-s-1); }
.wd-rich-chapter-bar.wd-rich-toolbar::-webkit-scrollbar { display: none; }
.wd-rich-chapter-mount { position: relative; flex: none; min-height: 0; display: flex; flex-direction: column; }
/* 章节页选中上级节点：自身 + 所有后代按大纲顺序铺成连续纸面（与全文页同构，作用域限定子树） */
.wd-chapter-flow-bar { flex: none; padding: var(--wd-s-2) var(--wd-paper-px) 0; min-width: 0; }
.wd-chapter-flow-bar .wd-rich-toolbar { flex: 1 1 auto; min-width: 0; flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-chapter-flow-bar .wd-rich-toolbar::-webkit-scrollbar { display: none; }
/* 子树纸面的滚动也已交给外层 .wd-paper-scroll，这里只负责内边距、不再自己滚 */
.wd-subtree-scroll { flex: none; min-height: 0; overflow: visible; padding: var(--wd-s-1) var(--wd-paper-px) var(--wd-paper-pb); }
.wd-subtree-sec { padding: 0 0 var(--wd-s-3); }
.wd-subtree-sec .wd-body-h { margin: var(--wd-s-8) 0 var(--wd-s-3); }
.wd-subtree-sec h2.wd-body-h, .wd-subtree-sec h3.wd-body-h { margin-top: var(--wd-s-3); margin-bottom: var(--wd-s-2); }
.wd-subtree-sec:first-of-type .wd-body-h { margin-top: 0; }
.wd-subtree-sec:first-of-type h2.wd-body-h, .wd-subtree-sec:first-of-type h3.wd-body-h { margin-top: 0; }
.wd-rich-chapter-mount > .wd-rich-chapter-editor { padding: 0; }
/* ③ 章节页：标题与 ProseMirror 正文随纸面自然长高（滚动在外层 .wd-paper-scroll），工具条留在滚动区上方（编辑框最顶部） */
.wd-rich-chapter-editor:not(.wd-rich-body-editor) .wd-rich-chapter-mount { overflow: visible; }
.wd-rich-chapter-editor:not(.wd-rich-body-editor) .wd-rich-chapter-mount .wd-rich-pm { flex: none; min-height: 0; overflow: visible; }
.wd-rich-chapter-mount .wd-rich-pm { flex: none; min-height: 0; overflow: visible; outline: none; padding: var(--wd-s-2) 0 var(--wd-s-12); font-family: var(--wd-font-body); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-rich-chapter-mount .wd-rich-pm > :first-child { margin-top: 0; }
.wd-rich-chapter-mount .wd-rich-pm p { margin: 0 0 0.9em; }
.wd-rich-chapter-mount .wd-rich-pm h1, .wd-rich-chapter-mount .wd-rich-pm h2, .wd-rich-chapter-mount .wd-rich-pm h3, .wd-rich-chapter-mount .wd-rich-pm h4 { margin: 1.1em 0 0.45em; line-height: 1.45; font-weight: 600; }
.wd-rich-chapter-mount .wd-rich-pm h1 { font-size: 1.35em; }
.wd-rich-chapter-mount .wd-rich-pm h2 { font-size: 1.2em; }
.wd-rich-chapter-mount .wd-rich-pm h3 { font-size: 1.08em; }
.wd-rich-chapter-mount .wd-rich-pm h4 { font-size: 1em; }
.wd-rich-chapter-mount .wd-rich-pm ul, .wd-rich-chapter-mount .wd-rich-pm ol { margin: 0 0 0.9em; padding-left: 1.55em; }
.wd-rich-chapter-mount .wd-rich-pm blockquote { margin: 0 0 0.9em; padding: var(--wd-s-1) 0 var(--wd-s-1) var(--wd-s-3); border-left: 3px solid var(--wd-border); color: var(--wd-text2); }
.wd-rich-chapter-mount .wd-rich-pm code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; background: var(--wd-bg2); border-radius: var(--wd-r-xs); padding: var(--wd-s-1) var(--wd-s-1); }
.wd-rich-chapter-mount .wd-rich-pm pre { margin: 0 0 0.9em; padding: var(--wd-s-3) var(--wd-s-3); background: var(--wd-bg1); border-radius: var(--wd-r-sm); overflow: auto; }
.wd-rich-chapter-mount .wd-rich-pm pre code { background: transparent; padding: 0; }
.wd-rich-chapter-mount .wd-rich-pm a { color: var(--wd-accent); text-decoration: underline; text-underline-offset: 2px; }
.wd-rich-chapter-mount .wd-rich-pm hr { border: 0; border-top: 1px solid var(--wd-border-soft); margin: 1em 0; }
.wd-rich-chapter-mount .wd-rich-pm table { width: 100%; border-collapse: collapse; margin: 0 0 0.9em; font-size: 0.95em; }
.wd-rich-chapter-mount .wd-rich-pm td, .wd-rich-chapter-mount .wd-rich-pm th { border: 1px solid var(--wd-border); padding: var(--wd-s-1) var(--wd-s-2); vertical-align: top; }
.wd-rich-chapter-mount .wd-rich-pm th { background: var(--wd-bg1); font-weight: 600; }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-comment { display: inline; padding: 0 var(--wd-s-1); color: var(--wd-text2); background: transparent; font-size: 0.78em; font-weight: 500; line-height: 0; vertical-align: super; cursor: pointer; border-radius: var(--wd-r-xs); }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-comment:hover { color: var(--wd-text); text-decoration: underline; }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-comment.is-located { background: var(--wd-accent); color: var(--wd-on-accent); box-shadow: 0 0 0 3px var(--wd-accent-soft); transition: background var(--wd-dur-2) var(--wd-ease), color var(--wd-dur-2) var(--wd-ease), box-shadow var(--wd-dur-2) var(--wd-ease); }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-cite:hover { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-cite { display: inline; padding: var(--wd-s-1) var(--wd-s-1); margin: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text2); transition: var(--wd-t); font-size: 0.86em; white-space: nowrap; }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-anno { display: inline; padding: var(--wd-s-1) var(--wd-s-1); margin: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-accent-soft); color: var(--wd-accent); border-bottom: 1px dashed color-mix(in srgb, var(--wd-accent) 45%, transparent); font-size: .92em; line-height: 1.45; cursor: pointer; box-decoration-break: clone; -webkit-box-decoration-break: clone; transition: var(--wd-t); }
.wd-rich-chapter-mount .wd-rich-pm .wd-rd-anno:hover { background: color-mix(in srgb, var(--wd-accent) 16%, transparent); border-bottom-style: solid; }
.wd-rich-chapter-mount .wd-rich-pm .ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; border-radius: var(--wd-r-xs); }
/* 批次 8：窄屏下三编辑器统一收紧页边距（令牌在窄屏档位整体覆盖，②③④ 一起生效） */
.wd-root[data-narrow], .wd-root[data-narrow] .wd-app { --wd-paper-px: var(--wd-s-8); --wd-paper-pt: var(--wd-s-8); --wd-paper-pb: var(--wd-s-12); }
.wd-root[data-narrow="2"], .wd-root[data-narrow="2"] .wd-app { --wd-paper-px: var(--wd-s-5); --wd-paper-pt: var(--wd-s-5); --wd-paper-pb: var(--wd-s-10); }
.wd-rich-cite-pop { position: fixed; z-index: var(--wd-z-subpop); width: 340px; max-height: 280px; overflow-y: auto; padding: var(--wd-s-1); background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-menu); }
.wd-rich-cite-head { padding: var(--wd-s-1) var(--wd-s-2); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-rich-cite-item { display: flex; flex-direction: column; gap: var(--wd-s-1); width: 100%; padding: var(--wd-s-2) var(--wd-s-2); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text); text-align: left; font: inherit; cursor: pointer; }
.wd-rich-cite-item:hover { background: var(--wd-hover); }
.wd-rich-cite-item .t { font-size: var(--wd-fs-ui); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-rich-cite-item .s { font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-rich-cite-item.on { background: var(--wd-accent-soft); }
.wd-rich-cite-item.on .t { color: var(--wd-accent); }
/* 行内触发（正文里打 [[ 或 @）的文献候选：贴着光标弹出 */
.wd-inline-cite { position: fixed; z-index: var(--wd-z-inline); width: 360px; max-width: calc(100vw - 16px); max-height: min(52vh, 340px); overflow-y: auto; padding: var(--wd-s-1); background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-menu); }
.wd-inline-cite-head { display: flex; align-items: baseline; gap: var(--wd-s-1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-inline-cite-list { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-inline-cite-hint { display: flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-1); margin-top: var(--wd-s-1); border-top: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-inline-cite-hint kbd { margin: 0 var(--wd-s-1) 0 var(--wd-s-1); padding: 0 var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-xs); background: var(--wd-bg2); font: inherit; font-size: var(--wd-fs-micro); color: var(--wd-text2); }

/* full-text rich editor (P3) */
.wd-body-write-rich { min-height: 0; }
.wd-rich-body-host { display: block; width: 100%; min-height: 132px; }
.wd-rich-body-editor { padding: 0; gap: var(--wd-s-1); }
.wd-rich-body-bar { margin: var(--wd-s-1) 0 var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-1); border-color: transparent; background: transparent; opacity: .72; }
.wd-rich-body-bar:hover, .wd-rich-body-bar:focus-within { opacity: 1; background: var(--wd-bg1); border-color: var(--wd-border-soft); }
.wd-rich-body-editor .wd-rich-chapter-mount { flex: none; min-height: 0; }
.wd-rich-body-editor .wd-rich-chapter-mount .wd-rich-pm { flex: none; overflow: visible; min-height: 100px; padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-1); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); }
.wd-body-write:focus-within { box-shadow: none; }


/* ②③④ 统一：未聚焦（无激活编辑器，is-idle）时保留整套完整工具栏骨架，不收起、不换行；
 * 按钮不再 disabled，只退到 .55 待命态（悬停提示「点击正文后生效」），点一下先聚焦当前编辑器再执行命令；归档只读仍 disabled。 */
.wd-doc-toolbar-tools .wd-rich-cmd-toolbar.is-idle .wd-rich-tool:not(:disabled) { opacity: .55; color: var(--wd-text2); }
.wd-doc-toolbar-tools .wd-rich-cmd-toolbar.is-idle .wd-rich-tool:not(:disabled):hover { opacity: .85; background: var(--wd-hover); color: var(--wd-text); }
.wd-rich-body-editor { gap: 0; }
.wd-rich-body-editor .wd-rich-chapter-mount .wd-rich-pm { min-height: 96px; padding-top: var(--wd-s-1); }

/* ②③④ 顶行并为一行：纸签 ｜ 历史按钮 ｜ 格式工具条（始终单行；放不下的按钮由 JS 收进「⋯」菜单）｜ 尾部主操作 */
.wd-doc-toolbar-tools { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; margin-left: var(--wd-s-1); padding-left: var(--wd-s-2); border-left: 1px solid var(--wd-border-soft); }
.wd-doc-toolbar-tools:empty { display: none; }
.wd-doc-toolbar .wd-doc-toolbar-tools > .wd-rich-toolbar { flex: 1 1 auto; min-width: 0; flex-wrap: nowrap; overflow: hidden; padding: 0; border: 0; border-radius: 0; background: transparent; gap: var(--wd-s-1); }
.wd-doc-toolbar .wd-doc-toolbar-tools > .wd-rich-toolbar::-webkit-scrollbar { display: none; }
/* 「AI 辅助」保留 ✦ + 文字；只有中栏很窄时才退回纯图标 */
/* 批次 12：顶栏与工具条不论中栏多窄都保持一行（不再换成两行）；放不下的工具按钮收进「⋯」下拉菜单 */
.wd-editor, .wd-body-center, .wd-org-board-rich { container-type: inline-size; }
/* ② 提纲中栏显式命名容器：窄宽判定只量中栏本身，不被外层 / 宿主宽度误伤 */
.wd-org-board-rich { container-name: wd-board-col; }


/* academic objects: cross references & figures */
.wd-rd-xref { display: inline; padding: var(--wd-s-1) var(--wd-s-1); margin: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-accent-soft); color: var(--wd-accent); font-size: .9em; white-space: nowrap; border-bottom: 1px dotted var(--wd-accent); cursor: pointer; }
.wd-rich-pm { counter-reset: wd-fig 0 wd-tbl 0; }
.wd-rd-figure { counter-increment: wd-fig; margin: var(--wd-s-3) 0; padding: var(--wd-s-4) var(--wd-s-4); border: 1px dashed var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg1); text-align: center; }
.wd-rd-figure figcaption { font-size: var(--wd-fs-ui); line-height: 1.6; color: var(--wd-text2); cursor: text; }
.wd-rd-figure .wd-fig-num::before { content: "图 " counter(wd-fig); font-weight: 600; color: var(--wd-text); }
[data-writing-lang="en"] .wd-rd-figure .wd-fig-num::before { content: "Figure " counter(wd-fig); }
.wd-rd-figure.ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-note-richdoc .wd-rd-figure { margin: var(--wd-s-3) 0; }


.wd-rich-ref-pop { width: 360px; max-width: calc(100vw - 16px); max-height: min(70vh, 520px); overflow-y: auto; padding: var(--wd-s-2); }
.wd-rich-ref-pop .wd-rich-cite-head { padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-2); }
.wd-rich-ref-pop, .wd-comment-cite-pop { display: flex; flex-direction: column; max-height: min(480px, calc(100vh - 16px)); overflow: hidden; width: 360px; }
.wd-rich-cite-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
.wd-rich-cite-search { display: block; width: calc(100% - 16px); margin: 0 var(--wd-s-2) var(--wd-s-2); height: 28px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: var(--wd-fs-pane); outline: none; }
.wd-rich-cite-search:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-rich-cite-list { max-height: 210px; overflow-y: auto; padding: 0 var(--wd-s-1); }
.wd-rich-cite-item.wd-multi { flex-direction: row; align-items: center; gap: var(--wd-s-2); }
.wd-rich-cite-item.picked { background: var(--wd-accent-soft); }
.wd-rich-cite-check { flex: none; width: 14px; height: 14px; border-radius: var(--wd-r-xs); border: 1px solid var(--wd-border); display: inline-flex; align-items: center; justify-content: center; color: var(--wd-on-accent); background: var(--wd-bg); }
.wd-rich-cite-check.on { background: var(--wd-accent); border-color: var(--wd-accent); }
.wd-rich-cite-check .wd-ic svg { width: 100%; height: 100%; }
.wd-rich-cite-txt { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-rich-cite-txt .t { font-size: var(--wd-fs-ui); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-rich-cite-txt .s { font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-rich-cite-morefaint { padding: var(--wd-s-1) var(--wd-s-2); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-rich-cite-foot { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); background: var(--wd-panel); }
.wd-rich-cite-count { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-rich-cite-section { padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-1); font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .04em; color: var(--wd-text3); }
.wd-rich-cite-sep { height: 1px; margin: var(--wd-s-2) var(--wd-s-1); background: var(--wd-border-soft); }
.wd-rich-cite-empty { padding: var(--wd-s-2) var(--wd-s-3); font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-rich-ref-pop .wd-rd-cite, .wd-rich-ref-pop .wd-rd-xref { cursor: default; }

/* 引用弹层：文献引用 / 从批注 两个来源页签（批注行点击即插入为引文块） */
.wd-rich-cite-tabs { display: flex; align-items: center; gap: var(--wd-s-1); padding: 0 var(--wd-s-2) var(--wd-s-1); }
.wd-rich-cite-tab { border: 0; background: transparent; padding: var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-sm); font: inherit; font-size: var(--wd-fs-pane); color: var(--wd-text2); cursor: pointer; }
.wd-rich-cite-tab:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-rich-cite-tab.on { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-rich-cite-tab:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-rich-cite-anno-tools { display: flex; align-items: center; gap: var(--wd-s-1); padding: 0 var(--wd-s-2) var(--wd-s-2); }
.wd-rich-cite-anno-tools .wd-rich-cite-search { width: auto; flex: 1 1 auto; min-width: 0; margin: 0; }
.wd-rich-cite-select { flex: none; max-width: 132px; height: 28px; padding: 0 var(--wd-s-1); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-pane); outline: none; cursor: pointer; }
.wd-rich-cite-select:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-rich-cite-anno-list { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: 0 var(--wd-s-1) var(--wd-s-2); }
.wd-rich-cite-item.wd-rich-cite-anno { gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2); }
.wd-rich-cite-anno-quote { font-size: var(--wd-fs-ui); line-height: 1.55; color: var(--wd-text); white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-rich-cite-anno-meta { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-rich-cite-anno-src { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-rich-cite-anno-cite { flex: none; max-width: 58%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wd-accent); }
.wd-rich-cite-anno-go { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-accent); }

/* 长摘录插入前的截断选择弹窗 */
.wd-anno-excerpt-edit { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-anno-excerpt-input { box-sizing: border-box; width: 100%; min-height: 180px; padding: var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-pane); line-height: 1.65; outline: none; resize: vertical; }
.wd-anno-excerpt-input:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-anno-excerpt-count { color: var(--wd-text3); }

/* 表格操作菜单 */
.wd-table-menu { position: fixed; z-index: var(--wd-z-subpop); min-width: 148px; padding: var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-panel); box-shadow: var(--wd-shadow-menu); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-table-menu-item { border: 0; background: transparent; text-align: left; padding: var(--wd-s-2) var(--wd-s-3); border-radius: var(--wd-r-sm); font: inherit; font-size: var(--wd-fs-pane); color: var(--wd-text); cursor: pointer; white-space: nowrap; }
.wd-table-menu-item:hover { background: var(--wd-hover); }
.wd-table-menu-item.is-danger { color: var(--wd-error); }
.wd-table-menu-sep { height: 1px; margin: var(--wd-s-1) var(--wd-s-1); background: var(--wd-border-soft); }
.wd-rich-tool-menu { position: fixed; z-index: var(--wd-z-subpop); min-width: 188px; max-width: 260px; padding: var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-panel); box-shadow: var(--wd-shadow-menu); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-rich-tool-menu-heading { padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-rich-tool-menu-item { display: flex; flex-direction: column; gap: var(--wd-s-1); width: 100%; border: 0; background: transparent; text-align: left; padding: var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-sm); font: inherit; font-size: var(--wd-fs-pane); color: var(--wd-text); cursor: pointer; white-space: nowrap; }
.wd-rich-tool-menu-item:hover, .wd-rich-tool-menu-item:focus-visible { background: var(--wd-hover); outline: none; }
.wd-rich-tool-menu-label { font-size: var(--wd-fs-pane); line-height: 1.35; }
.wd-rich-tool-menu-desc { font-size: var(--wd-fs-micro); line-height: 1.35; color: var(--wd-text3); white-space: normal; }
.wd-rich-tool-menu-item.is-danger { color: var(--wd-error); }
.wd-rich-tool-menu-item.is-danger .wd-rich-tool-menu-desc { color: inherit; opacity: .8; }
.wd-rich-tool-menu-sep { height: 1px; margin: var(--wd-s-1) var(--wd-s-1); background: var(--wd-border-soft); }

/* 写作右栏：统一的信息层级（稳定头部 / 分段页签 / 轻量分区，不再堆大卡片） */
.wd-side-head { padding: var(--wd-s-3) var(--wd-s-3) var(--wd-s-2); gap: var(--wd-s-2); }
.wd-side-head .wd-mat-title, .wd-side-head .wd-pane-title { font-size: var(--wd-fs-ui); font-weight: 650; color: var(--wd-text); letter-spacing: .1px; }
.wd-scope-chip { flex: none; display: inline-flex; align-items: center; height: 18px; padding: 0 var(--wd-s-2); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .2px; white-space: nowrap; }
.wd-mat-head .wd-mat-action, .wd-linkbtn.wd-mat-action { flex: none; font-size: var(--wd-fs-pane); color: var(--wd-accent); }
.wd-mat-searchrow { padding: 0 var(--wd-s-3) var(--wd-s-3); }
.wd-mat-search { height: 30px; background: var(--wd-panel); }
.wd-mat-body { padding: var(--wd-s-1) var(--wd-s-3) var(--wd-s-4); }
.wd-comments-empty { margin: var(--wd-s-2) 0; padding: var(--wd-s-3) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-panel); }
.wd-comments-empty-t { margin-bottom: var(--wd-s-1); font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-comments-empty-d { font-size: var(--wd-fs-pane); line-height: 1.6; color: var(--wd-text3); }
.wd-comments-empty-act { margin-top: var(--wd-s-3); }
.wd-side-actionrow { display: flex; align-items: center; gap: var(--wd-s-2); padding: 0 var(--wd-s-1) var(--wd-s-1); }
.wd-side-actionmeta { font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-body-checks > .wd-pane-body.wd-side-body { padding: var(--wd-s-1) var(--wd-s-3) var(--wd-s-5); gap: var(--wd-s-4); }
.wd-side-summary { display: flex; flex-direction: column; gap: var(--wd-s-2); padding-top: var(--wd-s-1); }
.wd-side-summary-top { display: flex; align-items: baseline; gap: var(--wd-s-2); }
.wd-side-stat { font-size: var(--wd-fs-pane); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-side-stat b { font-size: var(--wd-fs-stat); font-weight: 650; color: var(--wd-text); }
.wd-side-stat-muted { font-size: var(--wd-fs-pane); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-side-progress { height: 4px; margin: 0; }
.wd-side-section { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-side-section-h { display: flex; align-items: center; gap: var(--wd-s-1); min-height: 20px; font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .03em; color: var(--wd-text3); }
.wd-side-section-h.is-warn { color: var(--wd-warn); }
.wd-side-count { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 var(--wd-s-1); border-radius: 999px; background: var(--wd-warn-soft); font-size: var(--wd-fs-micro); font-variant-numeric: tabular-nums; }
.wd-side-hint { font-size: var(--wd-fs-micro); font-weight: 400; color: var(--wd-text3); opacity: .75; }
.wd-side-issues-list { display: flex; flex-direction: column; padding-left: var(--wd-s-2); border-left: 2px solid var(--wd-warn-soft); }
.wd-side-issue { padding: var(--wd-s-1) 0; font-size: var(--wd-fs-pane); line-height: 1.55; color: var(--wd-text2); overflow-wrap: anywhere; }
/* 可点的引用问题条目：整行打开说明弹窗，行尾 › 提示可点 */
button.wd-side-issue-btn { display: flex; align-items: flex-start; gap: var(--wd-s-1); width: 100%; padding: var(--wd-s-1) var(--wd-s-1); border: 0; border-radius: var(--wd-r-sm); background: transparent; font: inherit; font-size: var(--wd-fs-pane); line-height: 1.55; text-align: left; color: var(--wd-text2); cursor: pointer; overflow-wrap: anywhere; }
button.wd-side-issue-btn:hover { background: var(--wd-hover); color: var(--wd-text); }
button.wd-side-issue-btn:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-side-issue-btn .wd-side-issue-text { flex: 1 1 auto; min-width: 0; }
.wd-side-issue-btn .wd-ic { flex: none; margin-top: var(--wd-s-1); opacity: .45; }
.wd-cite-issues-list { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-cite-issues-list .wd-side-issue-btn { border: 1px solid var(--wd-border-soft); padding: var(--wd-s-2) var(--wd-s-2); }
.wd-side-ok { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-sm); background: color-mix(in srgb, var(--wd-ok-soft) 55%, transparent); border: 1px solid color-mix(in srgb, var(--wd-ok) 18%, transparent); font-size: var(--wd-fs-pane); line-height: 1.5; color: var(--wd-text2); }
.wd-side-ok svg { flex: none; margin-top: var(--wd-s-1); color: var(--wd-ok); opacity: .9; }
.wd-side-list { display: flex; flex-direction: column; gap: var(--wd-s-1); }
/* 各节状态行：两行式——主行只放编号 + 标题（标题不再被字数和状态挤到截断），次行放状态与字数 */
.wd-side-list .wd-body-stat-row { flex-direction: column; align-items: stretch; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-sm); color: var(--wd-text2); }
.wd-side-list .wd-body-stat-top { display: flex; align-items: baseline; gap: var(--wd-s-2); min-width: 0; }
.wd-side-list .wd-body-stat-row .wd-node-num { flex: none; margin-right: 0; font-size: var(--wd-fs-micro); }
.wd-side-list .wd-body-stat-row .wd-body-nav-t { flex: 1 1 auto; min-width: 0; color: var(--wd-text); font-weight: 500; line-height: 1.45; white-space: normal; overflow: visible; text-overflow: clip; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.wd-side-list .wd-body-stat-meta { display: flex; align-items: center; gap: var(--wd-s-1); min-height: 16px; font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-side-list .wd-body-stat-row .wd-body-stat-s { min-width: 0; font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-side-list .wd-body-stat-row .wd-body-stat-w { flex: none; margin-left: auto; min-width: 0; text-align: right; font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-side-list .wd-body-stat-row.on { background: var(--wd-sel-bg); box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
.wd-side-list .wd-body-stat-row.on .wd-body-nav-t { font-weight: 600; }

/* 学术公式与图片图题 */
.wd-rd-math { display: inline; padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); }
.wd-rd-math .katex { font-size: 1.04em; }
.wd-rd-mathblock { margin: var(--wd-s-3) 0; padding: var(--wd-s-3) var(--wd-s-2); text-align: center; overflow-x: auto; border-radius: var(--wd-r-sm); background: color-mix(in srgb, var(--wd-bg1) 72%, transparent); }
.wd-rd-mathblock .katex-display { margin: 0; }
.wd-rd-tablecap { counter-increment: wd-tbl; margin: var(--wd-s-4) 0 var(--wd-s-2); text-align: center; font-size: var(--wd-fs-ui); line-height: 1.6; font-weight: 600; color: var(--wd-text); cursor: text; }
.wd-rd-tablecap .wd-tbl-num::before { content: "表 " counter(wd-tbl); }
[data-writing-lang="en"] .wd-rd-tablecap .wd-tbl-num::before { content: "Table " counter(wd-tbl); }
.wd-rd-tablecap.is-xref-target { border-radius: var(--wd-r-xs); box-shadow: 0 0 0 3px var(--wd-accent-soft); background: var(--wd-accent-soft); transition: background var(--wd-dur-3) var(--wd-ease), box-shadow var(--wd-dur-3) var(--wd-ease); }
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
.wd-caption-editor { position: fixed; z-index: var(--wd-z-caption); box-sizing: border-box; margin: 0; padding: 0 var(--wd-s-1); text-align: center; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; outline: none; font-size: var(--wd-fs-ui); line-height: 1.6; color: var(--wd-text2); background: var(--wd-bg); box-shadow: 0 1px 0 var(--wd-accent), 0 0 0 2px var(--wd-accent-soft); border-radius: var(--wd-r-xs); }
.wd-caption-editor.is-table { color: var(--wd-text); font-weight: 600; }
.wd-caption-editor.is-figure { color: var(--wd-text2); font-weight: 400; }
.wd-caption-editor.is-tablenote { text-align: left; color: var(--wd-text2); font-weight: 400; font-size: var(--wd-fs-pane); }
.wd-caption-edit-prefix { font-weight: 600; color: var(--wd-text); white-space: pre; }
.wd-caption-edit-text { outline: none; white-space: pre-wrap; caret-color: var(--wd-accent); }
.wd-caption-edit-text.is-empty::before { content: attr(data-placeholder); color: var(--wd-text3); font-weight: 400; pointer-events: none; }
.wd-rd-figure-img { display: block; max-width: 100%; max-height: 520px; margin: 0 auto var(--wd-s-3); border-radius: var(--wd-r-sm); object-fit: contain; background: var(--wd-bg2); }
.wd-rd-figure-img.is-loading { display: block; width: 100%; height: 96px; visibility: hidden; }
.wd-rd-figure-img.is-missing { display: inline-block; min-width: 120px; min-height: 36px; padding: var(--wd-s-2) var(--wd-s-3); color: var(--wd-text3); font-size: var(--wd-fs-pane); background: var(--wd-bg2); }
.wd-rd-figure[data-missing-image] figcaption::after { content: "（原图缺失）"; color: var(--wd-text3); }

/* 注释卡片（正文处弹出，替代右栏激活） */
.wd-comment-pop { position: fixed; z-index: var(--wd-z-comment); display: flex; flex-direction: column; gap: var(--wd-s-2); width: 360px; max-width: calc(100vw - 20px); max-height: min(480px, calc(100vh - 20px)); overflow: hidden; padding: var(--wd-s-3); background: var(--wd-panel); background-color: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-pop-soft); backdrop-filter: blur(14px) saturate(1.1); -webkit-backdrop-filter: blur(14px) saturate(1.1); font-family: var(--wd-font-ui); font-size: var(--wd-fs-pane); line-height: 1.45; color: var(--wd-text); isolation: isolate; }
.wd-comment-pop-head { display: flex; align-items: center; gap: var(--wd-s-2); padding: 0 var(--wd-s-1) var(--wd-s-1); }
.wd-comment-pop-title { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-comment-pop-x { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); cursor: pointer; }
.wd-comment-pop-x:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-comment-pop-quote { padding: var(--wd-s-1) var(--wd-s-2); border-left: 2px solid var(--wd-border); border-radius: var(--wd-r-xs); background: var(--wd-bg1); font-size: var(--wd-fs-pane); color: var(--wd-text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-comment-pop-text { width: 100%; min-height: 84px; max-height: 220px; resize: vertical; padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); line-height: 1.55; outline: none; box-sizing: border-box; }
.wd-comment-pop-text:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-comment-pop-preview { padding: var(--wd-s-1) var(--wd-s-2); border-radius: var(--wd-r-xs); background: var(--wd-bg1); font-size: var(--wd-fs-micro); color: var(--wd-text3); line-height: 1.5; word-break: break-word; }
.wd-comment-pop-foot { display: flex; align-items: center; gap: var(--wd-s-2); padding-top: var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); }
.wd-comment-pop-pm { width: 100%; min-height: 96px; max-height: 240px; overflow-y: auto; box-sizing: border-box; padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); transition: var(--wd-t);; }
.wd-comment-pop-pm:focus-within { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-comment-pm { min-height: 80px; outline: none; font-size: var(--wd-fs-ui); line-height: 1.6; color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-comment-pm p { margin: 0 0 var(--wd-s-1); }
.wd-comment-pm p:last-child { margin-bottom: 0; }
.wd-note-cite { display: inline; padding: var(--wd-s-1) var(--wd-s-1); margin: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-accent-soft); color: var(--wd-accent); font-size: .94em; border-bottom: 1px dotted var(--wd-accent); cursor: pointer; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.wd-note-cite[data-form="ibid"] { background: var(--wd-comment-soft); color: var(--wd-comment); border-bottom-color: var(--wd-comment); }
.wd-note-cite:hover { filter: brightness(.97); }
.wd-note-cite.ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-comment-rendered { min-height: 0; padding: var(--wd-s-1) var(--wd-s-2); border: 0; border-left: 2px solid var(--wd-border-soft); border-radius: 0; background: transparent; color: var(--wd-text2); cursor: pointer; white-space: pre-wrap; word-break: break-word; }
.wd-comment-rendered:hover { border-left-color: var(--wd-accent); background: var(--wd-hover); color: var(--wd-text); }
.wd-comment-rendered:focus, .wd-comment-rendered:focus-visible { border-color: transparent; border-left-color: var(--wd-accent); background: transparent; box-shadow: none; }
.wd-comment-rendered:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-comment-rendered.is-empty { color: var(--wd-text3); font-style: italic; }
.wd-comment-locator { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-comment-locator-in { width: 100%; box-sizing: border-box; height: 28px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: var(--wd-fs-pane); outline: none; }
.wd-comment-locator-in:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }

/* 编辑器内查找 / 替换条 */
.wd-findbar { position: sticky; top: 0; z-index: 20; display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-1); margin: 0 0 var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-2); background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); box-shadow: var(--wd-shadow-2); }
/* 查找条浮层：挂在当前编辑器滚动视口（.wd-paper-scroll / .wd-body-scroll / .wd-plan-scroll / .wd-mat-body）的最前面，
 * sticky 贴在工具栏正下方；高度 0 不撑开正文，子查找条自身铺满列宽、浮在内容之上。 */
.wd-findbar-layer { position: sticky; top: 0; z-index: 30; height: 0; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; display: flex; justify-content: center; align-items: flex-start; overflow: visible; pointer-events: none; box-sizing: border-box; }
.wd-findbar-layer > .wd-findbar { position: static; pointer-events: auto; width: 100%; box-sizing: border-box; margin: var(--wd-s-1) 0 0; }
.wd-materials .wd-findbar-layer { max-width: none; padding: 0 var(--wd-s-2); }
.wd-materials .wd-findbar-layer > .wd-findbar { margin-top: 0; border-radius: var(--wd-r-sm); }
.wd-find-input { flex: 0 1 138px; min-width: 90px; height: 24px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: var(--wd-fs-pane); outline: none; }
.wd-find-input:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-find-count { min-width: 42px; text-align: center; font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.wd-find-sep { width: 1px; height: 16px; margin: 0 var(--wd-s-1); background: var(--wd-border-soft); }
.wd-find-btn { display: inline-flex; align-items: center; justify-content: center; height: 24px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: var(--wd-fs-pane); line-height: 1; cursor: pointer; white-space: nowrap; }
.wd-find-btn:hover:not(:disabled) { background: var(--wd-hover); }
.wd-find-btn:disabled { opacity: .4; cursor: default; }
.wd-find-icon { width: 24px; padding: 0; }
.wd-find-hit { background: var(--wd-find-bg); border-radius: var(--wd-r-xs); }
.wd-find-hit.is-active { background: var(--wd-accent); color: var(--wd-on-accent); }
/* 夹注编辑：前后文字输入 + 拖放定位光标 */
.wd-rich-cite-extra { display: grid; grid-template-columns: 1fr 1fr; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-1); }
.wd-rich-cite-extra label { display: flex; flex-direction: column; gap: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); min-width: 0; }
.wd-rich-cite-extra .wd-rich-cite-locator-field { grid-column: 1 / -1; }
.wd-rich-cite-preview-wrap { margin: var(--wd-s-1) var(--wd-s-2) 0; padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); }
.wd-rich-cite-preview-label { font-size: var(--wd-fs-micro); color: var(--wd-text3); margin-bottom: var(--wd-s-1); }
.wd-rich-cite-preview { font-size: var(--wd-fs-ui); line-height: 1.6; color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-rich-cite-preview.is-empty { color: var(--wd-text3); font-size: var(--wd-fs-pane); }
.wd-rich-cite-hint { margin-top: var(--wd-s-1); font-size: var(--wd-fs-micro); line-height: 1.5; color: var(--wd-text3); }
.wd-rich-ref-pop { width: 360px; max-height: 470px; }
.wd-rich-cite-textin { width: 100%; height: 26px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font-size: var(--wd-fs-pane); outline: none; }
.wd-rich-cite-textin:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-drop-caret { position: fixed; z-index: var(--wd-z-inline); inset: auto; width: 3px; min-height: 16px; background: var(--wd-accent); border-radius: var(--wd-r-xs); pointer-events: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--wd-accent) 18%, transparent), 0 0 12px color-mix(in srgb, var(--wd-accent) 38%, transparent); animation: wd-drop-breathe 1.1s ease-in-out infinite; }
.wd-drop-caret::before { content: ''; position: absolute; left: 50%; top: -4px; width: 7px; height: 7px; border-radius: 50%; background: var(--wd-accent); transform: translateX(-50%); box-shadow: 0 0 0 2px var(--wd-bg); }
@keyframes wd-drop-breathe { 0%, 100% { opacity: 1; } 50% { opacity: .62; } }
/* 挂在 body 上的拖拽纸签虚影：小号、离鼠标一段距离，避免整张卡片虚影盖住落点光标与提示气泡。 */
.wd-drag-ghost { position: fixed; left: -1000px; top: -1000px; z-index: var(--wd-z-subpop); display: inline-flex; align-items: center; gap: var(--wd-s-1); max-width: 188px; height: 28px; padding: 0 var(--wd-s-3) 0 var(--wd-s-2); border: 1px solid var(--wd-accent-ring, var(--wd-border)); border-radius: 999px; background: var(--wd-panel); color: var(--wd-text); font-size: var(--wd-fs-micro); line-height: 1; white-space: nowrap; pointer-events: none; box-shadow: var(--wd-shadow-2), 0 0 0 3px color-mix(in srgb, var(--wd-accent) 8%, transparent); }
.wd-drag-ghost-ic { flex: none; width: 13px; height: 13px; display: inline-flex; align-items: center; justify-content: center; color: var(--wd-accent); }
.wd-drag-ghost-type { flex: none; font-weight: 600; color: var(--wd-text2); }
.wd-drag-ghost-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-drop-hint { display: none; position: fixed; inset: auto; z-index: var(--wd-z-peek); max-width: 240px; padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid color-mix(in srgb, var(--wd-tip-fg) 14%, transparent); border-radius: var(--wd-r-sm); background: var(--wd-tip-bg); color: var(--wd-tip-fg); font-size: var(--wd-fs-micro); line-height: 1.45; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; box-shadow: 0 4px 14px color-mix(in srgb, var(--wd-tip-bg) 24%, transparent); }
.wd-rich-pm.is-material-drop { border-radius: var(--wd-r-sm); box-shadow: 0 0 0 2px var(--wd-accent-ring); background: color-mix(in srgb, var(--wd-accent) 3%, transparent); }
.wd-rich-pm.is-material-just-dropped { animation: wd-material-drop-pulse .72s ease-out; }
@keyframes wd-material-drop-pulse { 0% { box-shadow: 0 0 0 3px var(--wd-accent-ring); } 100% { box-shadow: 0 0 0 0 transparent; } }
.wd-rich-pm .wd-rd-cite.is-cite-drop { outline: 2px solid var(--wd-accent); outline-offset: 1px; background: var(--wd-accent-soft); }

/* ── ② 大纲中栏：与 ③ 章节 / ④ 全稿同构（顶栏在纸外 → 滚动区 → 纸卡 → 底栏）+ 规划稿富文本 + 行内笔记链接 ── */
/* 批次 12：大纲中栏与左右卡片等高，中栏本身成为通高纸面卡片 */
.wd-org-board-rich { background: var(--wd-bg); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); box-shadow: var(--wd-shadow-paper); overflow: hidden; padding: 0 var(--wd-s-4); gap: 0; }
.wd-plan-chrome { flex: none; display: flex; flex-direction: column; gap: 0; padding: var(--wd-s-3) 0 0; background: transparent; }
.wd-plan-chrome .wd-plan-toolbar { width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; padding: 0; }
.wd-plan-rich-toolbar.wd-rich-toolbar { padding: 0; }
.wd-rich-note-label { display: inline-flex; align-items: center; gap: var(--wd-s-1); }
.wd-rich-note-label .wd-ic { display: inline-flex; color: currentColor; }
.wd-rich-cmd-toolbar .wd-rich-primary.wd-rich-note-btn { padding: 0 var(--wd-s-1); font-weight: 500; font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-rich-cmd-toolbar .wd-rich-primary.wd-rich-note-btn:hover:not(:disabled) { color: var(--wd-text); background: var(--wd-hover); }
.wd-org-board-rich .wd-plan-scroll { flex: 1 1 0; min-height: 0; overflow-y: auto; padding: var(--wd-s-1) 0 var(--wd-s-1); }
.wd-org-board-rich .wd-board-head { padding: 0; margin: 0 0 var(--wd-s-1); gap: var(--wd-s-2); }
/* 标题随内容宽度（镜像文字撑开同一网格格），右侧「⋯」紧贴标题，剩余空间由按钮后的 grow 吃掉 */
.wd-org-board-rich .wd-board-title-wrap { flex: 0 1 auto; display: inline-grid; min-width: 64px; max-width: calc(100% - 40px); }
.wd-org-board-rich .wd-board-title-wrap > * { grid-area: 1 / 1; }
.wd-org-board-rich .wd-board-title-size { visibility: hidden; pointer-events: none; white-space: pre; overflow: hidden; box-sizing: border-box; margin: 0; padding: var(--wd-s-2) 0 var(--wd-s-4); border: 0; font-family: var(--wd-font-body); font-size: var(--wd-fs-h2); font-weight: 650; line-height: 1.4; letter-spacing: .2px; }
.wd-org-board-rich .wd-board-title-input { width: 100%; max-width: none; min-width: 0; height: auto; box-sizing: border-box; margin: 0; padding: var(--wd-s-2) 0 var(--wd-s-4); border: 0; border-bottom: 1px solid var(--wd-border-soft); border-radius: 0; background: transparent; color: var(--wd-text); font-family: var(--wd-font-body); font-size: var(--wd-fs-h2); font-weight: 650; line-height: 1.4; letter-spacing: .2px; outline: none; }
.wd-org-board-rich .wd-board-title-input:hover { background: var(--wd-hover); }
.wd-org-board-rich .wd-board-title-input:focus { border-bottom-color: var(--wd-accent); background: var(--wd-bg); box-shadow: inset 0 -2px 0 var(--wd-accent-soft); }
.wd-org-board-rich .wd-board-title-input::placeholder { color: var(--wd-text3); }
.wd-org-board-rich .wd-plan-parent { flex: none; margin: var(--wd-s-2) 0 var(--wd-s-4); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-plan-parent > summary { display: flex; align-items: center; gap: var(--wd-s-2); cursor: pointer; font-size: var(--wd-fs-pane); font-weight: 500; color: var(--wd-text2); }
.wd-plan-parent-hint { font-size: var(--wd-fs-micro); font-weight: 400; color: var(--wd-text3); }
.wd-plan-parent-body { margin-top: var(--wd-s-2); max-height: 132px; overflow: auto; white-space: pre-wrap; word-break: break-word; font-size: var(--wd-fs-pane); line-height: 1.65; color: var(--wd-text2); }
.wd-note-draft-row { border-left: 2px solid var(--wd-accent); background: var(--wd-accent-soft); cursor: pointer; }
.wd-note-draft-row .wd-note-flag.is-draft { background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-note-draft-hint { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border-radius: var(--wd-r-sm); background: var(--wd-warn-soft); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.5; }
.wd-note-draft-hint > .wd-ic { flex: none; color: var(--wd-warn); }
.wd-org-board-rich .wd-board-head .wd-iconbtn { flex: none; color: var(--wd-text3); }
.wd-org-board-rich .wd-plan-paper:not(.wd-mat-planpaper) { flex: none; width: 100%; max-width: var(--wd-paper-max); min-height: 100%; box-sizing: border-box; margin: 0 auto; overflow: visible; padding: var(--wd-paper-pt) var(--wd-paper-px) var(--wd-paper-pb); border-color: transparent; border-radius: 0; background: var(--wd-bg); box-shadow: none; transition: var(--wd-t); }
.wd-org-board-rich .wd-plan-paper:not(.wd-mat-planpaper):focus-within { border-color: transparent; box-shadow: none; }
.wd-org-board-rich .wd-plan-paper:not(.wd-mat-planpaper) .wd-plan-sec { max-width: none; margin: 0; }
.wd-org-board-rich .wd-plan-foot { flex: none; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-3); border-top: 0; border-radius: 0; background: transparent; }
.wd-plan-foot.wd-editor-foot { gap: var(--wd-s-2); }
.wd-plan-foot-note { font-size: var(--wd-fs-pane); color: var(--wd-text3); white-space: nowrap; }
.wd-plan-foot-sep { flex: none; font-size: var(--wd-fs-pane); color: var(--wd-text3); opacity: .55; }
.wd-plan-foot .wd-draft-words { font-size: var(--wd-fs-pane); }
.wd-plan-goto-btn { white-space: nowrap; }
/* 中栏变窄（约 530–650px）时，规划顶栏右侧的次按钮「章节正文」只留图标，把横向空间让给格式工具条；
   主按钮「AI 写作」始终保留文字标签（主操作不能只剩图标），空间不够时由 JS 把格式工具收进「⋯」。 */
@container wd-board-col (max-width: 720px) {
  .wd-plan-toolbar .wd-doc-toolbar-left { gap: var(--wd-s-1); }
  .wd-plan-toolbar .wd-doc-toolbar-tools { margin-left: var(--wd-s-1); padding-left: var(--wd-s-1); }
  .wd-plan-toolbar .wd-doc-toolbar-tools > .wd-rich-toolbar { gap: var(--wd-s-1); }
  .wd-plan-toolbar .wd-rich-cmd-toolbar .wd-rich-tool { padding-left: var(--wd-s-1); padding-right: var(--wd-s-1); }
  .wd-plan-toolbar .wd-rich-cmd-toolbar .wd-rich-primary { padding-left: var(--wd-s-1); padding-right: var(--wd-s-1); }
  .wd-plan-toolbar .wd-rich-cmd-toolbar .wd-rich-note-label { gap: var(--wd-s-1); }
  .wd-plan-toolbar .wd-rich-cmd-toolbar .wd-rich-sep { margin: 0 var(--wd-s-1); }
}
/* 极窄中栏（≤560px）才把次按钮「写正文」收成纯图标，把宽度让给格式工具条 */
@container wd-board-col (max-width: 560px) {
  .wd-plan-toolbar .wd-plan-goto-btn .wd-doc-btn-label { display: none; }
  .wd-plan-toolbar .wd-plan-goto-btn { padding-left: var(--wd-s-2); padding-right: var(--wd-s-2); gap: 0; }
}
/* ③ 章节顶栏：宽屏尽量让格式按钮常显；中栏变窄时先收紧间距，仅把次按钮「版本提交」收成纯图标，
 * 主按钮「AI 写作」始终保留文字标签；放不下的格式工具仍由 JS 收进「⋯」。 */
@container (max-width: 900px) {
  .wd-chapter-actions .wd-doc-toolbar-left { gap: var(--wd-s-1); }
  .wd-chapter-actions .wd-doc-toolbar-tools { margin-left: var(--wd-s-1); padding-left: var(--wd-s-1); }
  .wd-chapter-actions .wd-doc-toolbar-tools > .wd-rich-toolbar { gap: var(--wd-s-1); }
  .wd-chapter-actions .wd-rich-cmd-toolbar .wd-rich-tool { padding-left: var(--wd-s-1); padding-right: var(--wd-s-1); }
  .wd-chapter-actions .wd-rich-cmd-toolbar .wd-rich-primary { padding-left: var(--wd-s-1); padding-right: var(--wd-s-1); }
  .wd-chapter-actions .wd-rich-cmd-toolbar .wd-rich-note-label { gap: var(--wd-s-1); }
  .wd-chapter-actions .wd-rich-cmd-toolbar .wd-rich-sep { margin: 0 var(--wd-s-1); }
}
@container (max-width: 760px) {
  .wd-chapter-actions .wd-commit-btn-label { display: none; }
  .wd-chapter-actions .wd-commit-btn { padding-left: var(--wd-s-2); padding-right: var(--wd-s-2); gap: 0; }
}

/* 规划小节：富文本宿主 */
.wd-plan-rich-host { position: relative; margin-top: var(--wd-s-1); border-radius: var(--wd-r-sm); transition: var(--wd-t);; }
.wd-plan-rich-host.is-note-over { background: color-mix(in srgb, var(--wd-accent) 5%, transparent); box-shadow: 0 0 0 2px var(--wd-accent-ring, color-mix(in srgb, var(--wd-accent) 24%, transparent)); }
.wd-plan-rich-mount { position: relative; min-height: 32px; }
.wd-plan-rich-mount .wd-rich-pm,
.wd-plan-static { outline: none; color: var(--wd-text); font-family: var(--wd-font-body); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); white-space: pre-wrap; word-break: break-word; }
.wd-plan-rich-mount .wd-rich-pm > :first-child, .wd-plan-static > :first-child { margin-top: 0; }
.wd-plan-rich-mount .wd-rich-pm p, .wd-plan-static p { margin: 0 0 0.9em; }
.wd-plan-rich-mount .wd-rich-pm h1, .wd-plan-rich-mount .wd-rich-pm h2, .wd-plan-rich-mount .wd-rich-pm h3, .wd-plan-rich-mount .wd-rich-pm h4 { margin: 1.1em 0 .45em; line-height: 1.45; font-weight: 600; }
.wd-plan-rich-mount .wd-rich-pm h1 { font-size: 1.35em; }
.wd-plan-rich-mount .wd-rich-pm h2 { font-size: 1.2em; }
.wd-plan-rich-mount .wd-rich-pm h3 { font-size: 1.08em; }
.wd-plan-rich-mount .wd-rich-pm h4 { font-size: 1em; }
.wd-plan-rich-mount .wd-rich-pm ul, .wd-plan-rich-mount .wd-rich-pm ol { margin: 0 0 0.9em; padding-left: 1.55em; }
.wd-plan-rich-mount .wd-rich-pm ul { list-style: disc; }
.wd-plan-rich-mount .wd-rich-pm ol { list-style: decimal; }
.wd-plan-rich-mount .wd-rich-pm li { margin: .15em 0; }
.wd-plan-rich-mount .wd-rich-pm li > p { margin: 0; }
.wd-plan-rich-mount .wd-rich-pm blockquote { margin: 0 0 0.9em; padding: var(--wd-s-1) 0 var(--wd-s-1) var(--wd-s-3); border-left: 3px solid var(--wd-border); color: var(--wd-text2); }
.wd-plan-rich-mount .wd-rich-pm code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .92em; background: var(--wd-bg2); border-radius: var(--wd-r-xs); padding: var(--wd-s-1) var(--wd-s-1); }
.wd-plan-rich-mount .wd-rich-pm a { color: var(--wd-accent); text-decoration: underline; text-underline-offset: 2px; }
.wd-plan-rich-mount .wd-rich-pm hr { border: 0; border-top: 1px solid var(--wd-border-soft); margin: 1em 0; }
.wd-plan-rich-mount .wd-rich-pm table { width: 100%; border-collapse: collapse; margin: 0 0 .6em; font-size: .95em; }
.wd-plan-rich-mount .wd-rich-pm td, .wd-plan-rich-mount .wd-rich-pm th { border: 1px solid var(--wd-border); padding: var(--wd-s-1) var(--wd-s-2); vertical-align: top; }
.wd-plan-rich-mount .wd-rich-pm th { background: var(--wd-bg1); font-weight: 600; }
.wd-plan-rich-mount .wd-rich-pm ::selection { background: var(--wd-accent-ring); }

.wd-plan-rich-host .wd-rd-note.is-dragging { opacity: .55; }
.wd-plan-rich-mount .wd-rich-pm .ProseMirror-selectednode { outline: 2px solid var(--wd-accent); outline-offset: 1px; border-radius: var(--wd-r-xs); }

/* ③ 章节右栏的规划页：更紧凑的字号，保留同一套富文本与行内笔记链接 */
.wd-mat-planpaper .wd-plan-rich-host { margin-top: var(--wd-s-1); }
.wd-mat-planpaper .wd-plan-rich-mount .wd-rich-pm,
.wd-mat-planpaper .wd-plan-static { font-size: var(--wd-fs-ui); line-height: 1.75; }
.wd-mat-planpaper .wd-plan-rich-mount { min-height: 26px; }
.wd-plan-sec.is-active > .wd-plan-sec-head .wd-plan-sec-title { color: var(--wd-text); }
.wd-plan-sec-head-acts { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); }
.wd-plan-sec-head-acts .wd-plan-addbtn { width: 22px; height: 22px; opacity: .55; }
.wd-plan-sec:hover .wd-plan-sec-head-acts .wd-plan-addbtn, .wd-plan-sec-head-acts .wd-plan-addbtn:focus-visible { opacity: 1; }
@media (max-width: 900px) {
  .wd-org-board-rich { padding-left: var(--wd-s-4); padding-right: var(--wd-s-4); }
  .wd-org-board-rich .wd-plan-paper:not(.wd-mat-planpaper) { padding-left: var(--wd-s-4); padding-right: var(--wd-s-4); }
}
/* —— A6 ② 大纲行内素材引用块：正文（墨色主层）> 素材引用块（类型图标 + 单行标题 + 弱色来源）> 文献夹注（更小的中性轻标记） ——
 * 引用块整块一个单元、不折行、不逐行描线：标题与右栏卡片同名，正文细节进只读预览浮层，不再和作者写的规划抢戏；
 * 三种材料沿用「细左线 + 极淡底 + 次墨色」的语法，以图标形状 + 色相区分，hover 才提亮到各自强调色。 */
.wd-plan-rich-mount .wd-rd-note,
.wd-plan-static .wd-rd-note,
.wd-plan-rich-mount .wd-rd-anno,
.wd-plan-static .wd-rd-anno,
.wd-plan-rich-mount .wd-rd-chat,
.wd-plan-static .wd-rd-chat {
  display: inline-flex; align-items: center; gap: var(--wd-s-1); max-width: 100%;
  margin: var(--wd-s-1) 0; padding: 0 var(--wd-s-2) 0 var(--wd-s-2); border-radius: 0 var(--wd-r-xs) var(--wd-r-xs) 0;
  color: var(--wd-text2); font-weight: 400; font-size: .92em; line-height: 1.6; text-decoration: none;
  vertical-align: baseline; cursor: pointer; transition: var(--wd-t);
}
.wd-plan-rich-mount .wd-rd-note .wd-rd-label,
.wd-plan-static .wd-rd-note .wd-rd-label,
.wd-plan-rich-mount .wd-rd-anno .wd-rd-label,
.wd-plan-static .wd-rd-anno .wd-rd-label,
.wd-plan-rich-mount .wd-rd-chat .wd-rd-label,
.wd-plan-static .wd-rd-chat .wd-rd-label { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-plan-rich-mount .wd-rd-note .wd-rd-src,
.wd-plan-static .wd-rd-note .wd-rd-src,
.wd-plan-rich-mount .wd-rd-anno .wd-rd-src,
.wd-plan-static .wd-rd-anno .wd-rd-src {
  flex: 0 1 auto; min-width: 0; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--wd-text3); font-size: .86em; opacity: .92;
}
/* 类型图标：note / anno = 小文档框（note 内一条短线、anno 内一条粗线），chat = 圆气泡；纯 CSS 绘制，颜色继承当前文字色 */
.wd-plan-rich-mount .wd-rd-ic,
.wd-plan-static .wd-rd-ic {
  flex: none; position: relative; display: inline-block; box-sizing: border-box; width: 10px; height: 10px;
  border: 1.5px solid currentColor; border-radius: 2px; opacity: .62;
}
.wd-plan-rich-mount .wd-rd-chat .wd-rd-ic,
.wd-plan-static .wd-rd-chat .wd-rd-ic { border-radius: 50%; }
.wd-plan-rich-mount .wd-rd-ic::after,
.wd-plan-static .wd-rd-ic::after {
  content: ''; position: absolute; left: 1.5px; right: 1.5px; top: 2.5px; height: 1px; background: currentColor;
}
.wd-plan-rich-mount .wd-rd-chat .wd-rd-ic::after,
.wd-plan-static .wd-rd-chat .wd-rd-ic::after { left: 2px; right: 2px; top: 3px; }
.wd-plan-rich-mount .wd-rd-note:hover .wd-rd-ic,
.wd-plan-static .wd-rd-note:hover .wd-rd-ic,
.wd-plan-rich-mount .wd-rd-anno:hover .wd-rd-ic,
.wd-plan-static .wd-rd-anno:hover .wd-rd-ic,
.wd-plan-rich-mount .wd-rd-chat:hover .wd-rd-ic,
.wd-plan-static .wd-rd-chat:hover .wd-rd-ic { opacity: 1; }
.wd-plan-rich-mount .wd-rd-note,
.wd-plan-static .wd-rd-note {
  background: color-mix(in srgb, var(--wd-comment) 4%, transparent);
  box-shadow: inset 2px 0 0 color-mix(in srgb, var(--wd-comment) 42%, transparent);
}
.wd-plan-rich-mount .wd-rd-note:hover,
.wd-plan-static .wd-rd-note:hover {
  color: var(--wd-comment); background: var(--wd-comment-soft); box-shadow: inset 2px 0 0 var(--wd-comment);
}
.wd-plan-rich-mount .wd-rd-anno,
.wd-plan-static .wd-rd-anno {
  background: color-mix(in srgb, var(--wd-accent) 4%, transparent);
  box-shadow: inset 2px 0 0 color-mix(in srgb, var(--wd-accent) 46%, transparent);
}
.wd-plan-rich-mount .wd-rd-anno:hover,
.wd-plan-static .wd-rd-anno:hover {
  color: var(--wd-accent); background: var(--wd-accent-soft); box-shadow: inset 2px 0 0 0 var(--wd-accent);
}
.wd-plan-rich-mount .wd-rd-chat,
.wd-plan-static .wd-rd-chat {
  background: color-mix(in srgb, var(--wd-text) 3%, transparent);
  box-shadow: inset 2px 0 0 color-mix(in srgb, var(--wd-text3) 45%, transparent);
}
.wd-plan-rich-mount .wd-rd-chat:hover,
.wd-plan-static .wd-rd-chat:hover {
  color: var(--wd-text); background: var(--wd-hover); box-shadow: inset 2px 0 0 var(--wd-text3);
}
/* 文献夹注：比笔记 / 批注再轻一级——更小字号、中性淡底、无左线，像学术正文里的引文角标 */
.wd-plan-rich-mount .wd-rd-cite,
.wd-plan-static .wd-rd-cite {
  display: inline; padding: 0 var(--wd-s-1); margin: 0 var(--wd-s-1); border-radius: var(--wd-r-xs);
  color: var(--wd-text2); font-size: .84em; line-height: 1.35; white-space: nowrap;
  background: color-mix(in srgb, var(--wd-text) 4%, transparent);
  cursor: pointer; transition: var(--wd-t);
}
.wd-plan-rich-mount .wd-rd-cite:hover,
.wd-plan-static .wd-rd-cite:hover { color: var(--wd-accent); background: var(--wd-accent-soft); }
/* —— ④ 全文纸面开头的文章 / 书籍标题（= 项目名称，可就地修改，与顶栏同一数据源） —— */
.wd-book-head { padding: var(--wd-s-3) 0 var(--wd-s-6); text-align: center; }
/* 选择器带 .wd-app 前缀：压过「.wd-app button { font: inherit }」（否则书名会退回继承的 16px 正文字号） */
.wd-app .wd-book-title { display: inline-block; max-width: 100%; margin: 0; padding: var(--wd-s-1) var(--wd-s-3); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text); font-family: var(--wd-font-body); font-size: var(--wd-fs-book); font-weight: 650; line-height: 1.4; letter-spacing: .5px; text-align: center; white-space: normal; overflow-wrap: anywhere; cursor: text; }
.wd-app .wd-book-title:hover { background: var(--wd-hover); }
.wd-app .wd-book-title:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 2px; }
.wd-book-subtitle { margin-top: var(--wd-s-2); font-family: var(--wd-font-body); font-size: var(--wd-fs-lead); line-height: 1.6; color: var(--wd-text2); }
/* 题名编辑弹窗：两行实时排版预览（主标题 / 副标题） */
.wd-title-modal .wd-form-hint { margin-bottom: var(--wd-s-1); font-size: var(--wd-fs-caption); line-height: 1.6; color: var(--wd-text2); }
.wd-title-preview { margin-top: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-5); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); text-align: center; }
.wd-title-preview-cap { margin-bottom: var(--wd-s-1); font-size: var(--wd-fs-micro); letter-spacing: .4px; color: var(--wd-text3); }
.wd-title-preview-main { font-family: var(--wd-font-body); font-size: var(--wd-fs-book); font-weight: 650; line-height: 1.4; letter-spacing: .5px; color: var(--wd-text); overflow-wrap: anywhere; }
.wd-title-preview-main.is-empty { color: var(--wd-text3); font-weight: 400; }
.wd-title-preview-sub { margin-top: var(--wd-s-1); font-family: var(--wd-font-body); font-size: var(--wd-fs-lead); line-height: 1.5; color: var(--wd-text2); }

/* ── 本机文字体检 + 统一用词（第二批 #5） ── */
.wd-lint-head .wd-side-count.is-warn { color: var(--wd-warn); }
.wd-lint-hint { padding: var(--wd-s-1) var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text2); line-height: 1.6; }
.wd-lint-list { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-app .wd-lint-row { display: flex; flex-direction: column; align-items: stretch; gap: var(--wd-s-1); width: 100%; padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-pane); line-height: 1.5; text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-app .wd-lint-row:hover { border-color: var(--wd-accent-ring); background: var(--wd-accent-soft); }
.wd-app .wd-lint-row:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-app .wd-lint-row.is-compact { padding: var(--wd-s-1) var(--wd-s-2); }
.wd-lint-row-top { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; }
.wd-lint-tag { flex: 0 0 auto; padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); font-size: var(--wd-fs-micro); line-height: 1.7; font-weight: 600; }
.wd-lint-tag.is-terminology { color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-lint-tag.is-punctuation { color: var(--wd-warn); background: color-mix(in srgb, var(--wd-warn) 14%, transparent); }
.wd-lint-tag.is-typo { color: var(--wd-comment); background: var(--wd-comment-soft); }
.wd-lint-chap { flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-lint-match { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--wd-text); }
.wd-lint-problem { color: var(--wd-text); overflow-wrap: anywhere; }
.wd-lint-suggest { color: var(--wd-text2); font-size: var(--wd-fs-pane); overflow-wrap: anywhere; }
.wd-lint-quote { color: var(--wd-text3, var(--wd-text2)); font-size: var(--wd-fs-micro); line-height: 1.5; overflow-wrap: anywhere; }
.wd-lint-more { display: flex; align-items: center; gap: var(--wd-s-2); margin-top: var(--wd-s-1); }
.wd-lint-more-hint { font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-lint-modal-inner { display: flex; flex-direction: column; min-height: 120px; }
.wd-lint-modal-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); margin-bottom: var(--wd-s-2); }
.wd-lint-modal-list { display: flex; flex-direction: column; gap: var(--wd-s-2); max-height: 52vh; overflow: auto; padding-right: var(--wd-s-1); }
.wd-lint-empty { padding: var(--wd-s-6) var(--wd-s-2); text-align: center; font-size: var(--wd-fs-ui); color: var(--wd-text2); }
.wd-term-rows { display: flex; flex-direction: column; gap: var(--wd-s-2); max-height: 46vh; overflow: auto; padding-right: var(--wd-s-1); }
.wd-term-row { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-term-row .wd-input { flex: 1 1 0; min-width: 0; font-size: var(--wd-fs-pane); }
.wd-term-row .wd-input[data-term-field="term"] { flex: 0 0 150px; font-weight: 600; }

/* ── 第三批 #6 写作节奏与统计 · 会话计时 · 统稿分批继续（01d 末尾追加） ── */
.wd-proj-rhythm { display: inline-flex; align-items: center; gap: var(--wd-s-1); margin: 0; padding: 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; font: inherit; font-size: var(--wd-fs-caption); color: var(--wd-text3); cursor: pointer; text-align: left; transition: color var(--wd-dur) var(--wd-ease); }
.wd-proj-rhythm:hover { color: var(--wd-accent); }
.wd-proj-rhythm:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 2px; }
.wd-proj-rhythm .wd-ic { color: var(--wd-accent); opacity: .8; flex: none; }
.wd-proj-rhythm-go { margin-left: var(--wd-s-1); color: var(--wd-text3); font-size: var(--wd-fs-micro); }
.wd-proj-rhythm:hover .wd-proj-rhythm-go { color: var(--wd-accent); }
.wd-ws-proj { margin-bottom: var(--wd-s-2); font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-session-timer { font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; margin-right: var(--wd-s-2); }
.wd-session-timer:empty { display: none; }
.wd-ms-continue { margin-left: var(--wd-s-2); vertical-align: middle; }
.wd-ms-deferred { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1) 0; }
.wd-ws-modal { display: flex; flex-direction: column; gap: var(--wd-s-1); min-height: 120px; }
.wd-ws-summary { padding: var(--wd-s-1) 0 var(--wd-s-1); }
.wd-ws-today { display: flex; align-items: baseline; gap: var(--wd-s-3); flex-wrap: wrap; font-size: var(--wd-fs-mid); color: var(--wd-text); }
.wd-ws-today b { font-weight: 650; }
.wd-ws-streak { display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-accent); background: var(--wd-accent-soft); border-radius: 999px; padding: var(--wd-s-1) var(--wd-s-2); }
.wd-ws-streak.idle { color: var(--wd-text3); background: transparent; padding-left: 0; }
.wd-ws-sub { margin-top: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-ws-plan { display: flex; align-items: center; gap: var(--wd-s-1); margin-top: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg-soft); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.45; }
.wd-ws-plan .wd-ic { color: var(--wd-text3); opacity: .85; flex: none; }
.wd-ws-sec { margin-top: var(--wd-s-4); }
.wd-ws-sec-h { display: flex; align-items: baseline; justify-content: space-between; gap: var(--wd-s-2); font-size: var(--wd-fs-sub); color: var(--wd-text); margin-bottom: var(--wd-s-2); }
.wd-ws-sec-sub { font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-ws-bars { display: flex; align-items: flex-end; gap: var(--wd-s-1); height: 118px; padding: var(--wd-s-2) var(--wd-s-1) 0; border-bottom: 1px solid var(--wd-border-soft); }
.wd-ws-barcol { flex: 1 1 0; height: 100%; display: flex; align-items: flex-end; min-width: 0; }
.wd-ws-bar { width: 100%; border-radius: 3px 3px 1px 1px; background: transparent; }
.wd-ws-barcol.has .wd-ws-bar { background: color-mix(in srgb, var(--wd-accent) 55%, transparent); }
.wd-ws-barcol.is-today.has .wd-ws-bar { background: var(--wd-accent); }
.wd-ws-barcol.is-today { background: color-mix(in srgb, var(--wd-accent) 7%, transparent); border-radius: 3px 3px 0 0; }
.wd-ws-axis { display: flex; justify-content: space-between; margin-top: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-ws-chlist { display: flex; flex-direction: column; gap: var(--wd-s-1); max-height: 190px; overflow: auto; padding-right: var(--wd-s-1); }
.wd-ws-chrow { display: flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-pane); color: var(--wd-text2); min-height: 22px; }
.wd-ws-chrow.is-empty { color: var(--wd-text3); }
.wd-ws-chtitle { flex: 0 0 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-ws-chtrack { flex: 1 1 0; height: 8px; border-radius: 999px; background: var(--wd-bg-soft); overflow: hidden; }
.wd-ws-chtrack > i { display: block; height: 100%; border-radius: inherit; background: color-mix(in srgb, var(--wd-accent) 62%, transparent); }
.wd-ws-chnum { flex: 0 0 56px; text-align: right; font-variant-numeric: tabular-nums; color: var(--wd-text3); }
.wd-ws-slots { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-ws-slot { display: flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-ws-slot-label { flex: 0 0 150px; }
.wd-ws-slot.is-best .wd-ws-slot-label { color: var(--wd-accent); font-weight: 600; }
.wd-ws-slot-track { flex: 1 1 0; height: 9px; border-radius: 999px; background: var(--wd-bg-soft); overflow: hidden; }
.wd-ws-slot-track > i { display: block; height: 100%; border-radius: inherit; background: color-mix(in srgb, var(--wd-accent) 45%, transparent); }
.wd-ws-slot.is-best .wd-ws-slot-track > i { background: var(--wd-accent); }
.wd-ws-slot-num { flex: 0 0 60px; text-align: right; font-variant-numeric: tabular-nums; color: var(--wd-text3); }
.wd-ws-empty { margin: var(--wd-s-3) 0; padding: var(--wd-s-3) var(--wd-s-3); border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-md); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-ws-empty-inline { font-size: var(--wd-fs-pane); color: var(--wd-text3); }

/* ── 第三批 #7：专注模式 3.0（浮条 / 段落聚焦 / 句式聚焦 / 真正全屏） ── */
.wd-focus-dock { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 45; display: flex; align-items: center; justify-content: center; flex-wrap: wrap; row-gap: var(--wd-s-1); gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2); border-radius: var(--wd-r-lg); background: var(--wd-bg-elev, var(--wd-bg)); border: 1px solid var(--wd-border-soft); box-shadow: var(--wd-shadow-3); opacity: .62; transition: opacity var(--wd-dur-2) var(--wd-ease); max-width: calc(100vw - 32px); }
.wd-focus-dock:hover, .wd-focus-dock:focus-within { opacity: 1; }
.wd-focus-chip { display: inline-flex; align-items: center; gap: var(--wd-s-1); height: 26px; padding: 0 var(--wd-s-3); border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-sm); cursor: pointer; white-space: nowrap; }
.wd-focus-chip:hover { background: var(--wd-bg-soft); color: var(--wd-text); }
.wd-focus-chip.on { color: var(--wd-accent, var(--wd-text)); background: var(--wd-accent-ring, var(--wd-bg-soft)); border-color: var(--wd-border-soft); }
.wd-focus-chip .wd-ic { opacity: .7; flex: 0 0 auto; }
.wd-focus-chip.on .wd-ic { opacity: 1; }
.wd-rich-pm .wd-focus-paragraph { background: color-mix(in srgb, var(--wd-accent) 6%, transparent); border-radius: var(--wd-r-xs); transition: background var(--wd-dur-2) var(--wd-ease); }
.wd-rich-pm .wd-focus-sentence { background: var(--wd-accent-soft); border-radius: var(--wd-r-xs); box-decoration-break: clone; -webkit-box-decoration-break: clone; transition: background var(--wd-dur-2) var(--wd-ease); }
.wd-rich-pm .wd-focus-other { opacity: .42; transition: opacity var(--wd-dur-2) var(--wd-ease); }
.wd-rich-pm .wd-focus-other-block { opacity: .42; transition: opacity var(--wd-dur-2) var(--wd-ease); }
.wd-rich-pm .wd-focus-other-block:hover { opacity: .72; }
.wd-app.is-focus-full .wd-topbar { display: none; }
.wd-app.is-focus-full .wd-center { padding-top: 0; }
.wd-app.is-focus .wd-session-timer { opacity: .5; }
.wd-app:fullscreen { background: var(--wd-bg); }
.wd-app:fullscreen .wd-topbar { display: none; }
@media (prefers-reduced-motion: reduce) { .wd-focus-dock, .wd-rich-pm .wd-focus-paragraph, .wd-rich-pm .wd-focus-sentence, .wd-rich-pm .wd-focus-other, .wd-rich-pm .wd-focus-other-block, .wd-focus-chip { transition: none; } }

/* ── 第三批 #3：右栏 AI 对话抽屉 ── */
.wd-mat-body.is-ai { padding: 0; overflow: hidden; display: flex; flex-direction: column; }
.wd-mat-body.wd-lit-host { padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-1); overflow: hidden; display: flex; flex-direction: column; }
.wd-ai-chat { display: flex; flex-direction: column; min-height: 0; flex: 1; width: 100%; }
.wd-ai-modes { display: flex; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-2); border-bottom: 1px solid var(--wd-border-soft); flex: 0 0 auto; }
.wd-ai-mode { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: var(--wd-s-1); height: 28px; border: 1px solid transparent; border-radius: var(--wd-r-sm, 7px); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-sm); cursor: pointer; }
.wd-ai-mode:hover { background: var(--wd-bg-soft); color: var(--wd-text); }
.wd-ai-mode.on { background: var(--wd-accent-ring, var(--wd-bg-soft)); border-color: var(--wd-border-soft); color: var(--wd-accent, var(--wd-text)); font-weight: 600; }
.wd-ai-context { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-2); border-bottom: 1px solid var(--wd-border-soft); flex: 0 0 auto; font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-ai-context.is-notes { display: flex; align-items: flex-start; gap: var(--wd-s-2); line-height: 1.5; }
.wd-ai-context.is-notes .wd-ai-context-label { padding-top: var(--wd-s-1); }
.wd-ai-context-label { color: var(--wd-text3); margin-right: var(--wd-s-1); white-space: nowrap; }
.wd-ai-chip { display: inline-flex; align-items: center; gap: var(--wd-s-1); height: 22px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; opacity: .62; }
.wd-ai-chip:hover:not(:disabled) { border-color: var(--wd-text3); color: var(--wd-text2); }
.wd-ai-chip.on { opacity: 1; background: var(--wd-accent-ring, var(--wd-bg-soft)); color: var(--wd-text); }
.wd-ai-chip:disabled { cursor: not-allowed; opacity: .35; }
.wd-ai-chip-n { font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-ai-list { flex: 1; min-height: 0; overflow-y: auto; padding: var(--wd-s-3) var(--wd-s-3) var(--wd-s-3); display: flex; flex-direction: column; gap: var(--wd-s-3); }
.wd-ai-empty { padding: var(--wd-s-2) var(--wd-s-1) var(--wd-s-1); color: var(--wd-text2); }
.wd-ai-empty-t { display: flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); margin-bottom: var(--wd-s-2); }
.wd-ai-empty-s { font-size: var(--wd-fs-pane); line-height: 1.65; color: var(--wd-text2); margin-bottom: var(--wd-s-3); }
.wd-ai-quicks { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-ai-quick { text-align: left; padding: var(--wd-s-2) var(--wd-s-2); border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-md); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); line-height: 1.45; cursor: pointer; }
.wd-ai-quick:hover { border-style: solid; background: var(--wd-bg-soft); color: var(--wd-text); }
.wd-ai-msg { display: flex; flex-direction: column; gap: var(--wd-s-2); max-width: 100%; }
.wd-ai-msg.is-user { align-self: flex-end; max-width: 88%; background: var(--wd-bg-soft); border: 1px solid var(--wd-border-soft); border-radius: 12px 12px 4px 12px; padding: var(--wd-s-2) var(--wd-s-3); }
.wd-ai-msg.is-assistant { align-self: stretch; }
.wd-ai-msg .wd-ai-text { font-size: var(--wd-fs-ui); line-height: 1.72; color: var(--wd-text); white-space: pre-wrap; word-break: break-word; }
.wd-ai-msg.is-assistant .wd-ai-text { padding: var(--wd-s-2) var(--wd-s-3); border-radius: var(--wd-r-md); background: var(--wd-bg-soft); border: 1px solid var(--wd-border-soft); }
.wd-ai-msg.is-assistant .wd-ai-text.is-waiting { color: var(--wd-text3); }
.wd-ai-msg.is-assistant .wd-ai-text.is-waiting:empty::before { content: '正在思考…'; }
.wd-ai-msg.is-error .wd-ai-text { border-color: var(--wd-error); }
.wd-ai-err { display: flex; align-items: flex-start; gap: var(--wd-s-1); font-size: var(--wd-fs-pane); line-height: 1.5; color: var(--wd-error); }
.wd-ai-err-bar { padding: var(--wd-s-2) var(--wd-s-3); border-top: 1px solid var(--wd-border-soft); }
.wd-ai-cite { display: inline; padding: 0 var(--wd-s-1); margin: 0 var(--wd-s-1); border: 0; border-radius: 3px; background: var(--wd-accent-ring, var(--wd-bg-soft)); color: var(--wd-accent); font: inherit; font-size: var(--wd-fs-micro); font-weight: 600; vertical-align: 1px; cursor: pointer; }
.wd-ai-cite:hover { text-decoration: underline; }
.wd-ai-sources { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-md); background: var(--wd-bg); border: 1px solid var(--wd-border-soft); }
.wd-ai-sources-head { display: flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); margin-bottom: var(--wd-s-1); }
.wd-ai-source { display: flex; align-items: baseline; gap: var(--wd-s-1); text-align: left; padding: var(--wd-s-1) var(--wd-s-1); border: 0; border-radius: 4px; background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); line-height: 1.45; cursor: pointer; }
.wd-ai-source:hover { background: var(--wd-bg-soft); color: var(--wd-text); }
.wd-ai-source-n { flex: 0 0 auto; font-size: var(--wd-fs-micro); color: var(--wd-accent); font-variant-numeric: tabular-nums; }
.wd-ai-source-t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-ai-sug-list { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-ai-suggest { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); padding: var(--wd-s-2) var(--wd-s-2); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-ai-sug-head { display: flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-accent, var(--wd-text)); }
.wd-ai-sug-reason { font-weight: 400; color: var(--wd-text2); margin-left: var(--wd-s-1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-ai-sug-orig { font-size: var(--wd-fs-pane); line-height: 1.55; color: var(--wd-text3); text-decoration: line-through; text-decoration-color: var(--wd-border-soft); white-space: pre-wrap; word-break: break-word; padding: var(--wd-s-1) var(--wd-s-2); border-radius: 4px; background: var(--wd-bg-soft); }
.wd-ai-sug-arrow { font-size: var(--wd-fs-micro); color: var(--wd-text3); text-align: center; line-height: 1; }
.wd-ai-sug-rev { font-size: var(--wd-fs-sub); line-height: 1.6; color: var(--wd-text); white-space: pre-wrap; word-break: break-word; padding: var(--wd-s-1) var(--wd-s-2); border-radius: 4px; background: var(--wd-accent-ring, var(--wd-bg-soft)); }
.wd-ai-sug-foot { display: flex; justify-content: flex-end; margin-top: var(--wd-s-1); }
.wd-ai-composer { flex: 0 0 auto; padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-3); border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg); display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-ai-input { width: 100%; box-sizing: border-box; resize: none; min-height: 46px; max-height: 140px; padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg-soft); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); line-height: 1.5; outline: none; }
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
.wd-density-opts { display: flex; gap: var(--wd-s-2); flex-wrap: wrap; margin: var(--wd-s-1) 0 var(--wd-s-2); }
.wd-density-opt { flex: 1 1 190px; display: flex; flex-direction: column; align-items: flex-start; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); cursor: pointer; text-align: left; }
.wd-density-opt b { font-size: var(--wd-fs-ui); }
.wd-density-opt span { font-size: var(--wd-fs-caption); color: var(--wd-text2); line-height: 1.4; }
.wd-density-opt.is-active { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-root[data-density="compact"] { --wd-ctl-h: 24px; }
.wd-root[data-density="compact"] .wd-topbar { padding: var(--wd-s-2) var(--wd-s-4) var(--wd-s-2); column-gap: var(--wd-s-2); }
.wd-root[data-density="compact"] .wd-btn:not(.wd-doc-btn) { height: 26px; padding: 0 var(--wd-s-2); font-size: var(--wd-fs-pane); gap: var(--wd-s-1); }
.wd-root[data-density="compact"] .wd-btn-sm:not(.wd-doc-btn) { height: 24px; padding: 0 var(--wd-s-2); font-size: var(--wd-fs-caption); }
.wd-root[data-density="compact"] .wd-input { height: 26px; font-size: var(--wd-fs-pane); }
.wd-root[data-density="compact"] .wd-pane-head { padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-1); }
.wd-root[data-density="compact"] .wd-outline .wd-pane-head, .wd-root[data-density="compact"] .wd-org-head { padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-1); }
.wd-root[data-density="compact"] .wd-set-field { margin: var(--wd-s-1) 0 var(--wd-s-1); gap: var(--wd-s-1); }
.wd-root[data-density="compact"] .wd-set-stack { margin-bottom: var(--wd-s-1); }
.wd-root[data-density="compact"] .wd-set-check { line-height: 1.4; }
.wd-root[data-density="compact"] .wd-ac-issue { padding: var(--wd-s-1) var(--wd-s-1); line-height: 1.4; }
.wd-root[data-density="compact"] .wd-data-sub { line-height: 1.45; }
/* 设置：顶栏右侧的安静齿轮（不再是左下角浮片） */
.wd-app .wd-settings-btn { color: var(--wd-text3); }
.wd-app .wd-settings-btn:hover, .wd-app .wd-settings-btn:focus-visible { color: var(--wd-accent); background: var(--wd-hover); }
/* #9 三栏统一壳：栏头 / 竖轨 / 分隔条 / 右侧面板 */
.wd-pane-head-u { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-3) var(--wd-s-3) var(--wd-s-2); min-height: 38px; }
.wd-pane-head-u .wd-pane-title { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-pane-head-u .wd-scope-chip { flex: none; }
.wd-pane-head-u .grow { flex: 1; min-width: 4px; }
/* 右栏详情卡：栏头标题（列表名：笔记 / 批注 / 文献 / 对话 / 大纲）本身就是返回列表的按钮，不再另设返回箭头 */
.wd-pane-back { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); margin: calc(-1 * var(--wd-s-1)) 0 calc(-1 * var(--wd-s-1)) calc(-1 * var(--wd-s-1)); padding: var(--wd-s-1) var(--wd-s-1) var(--wd-s-1) var(--wd-s-1); border: 0; border-radius: var(--wd-r-sm); background: transparent; font-family: inherit; color: var(--wd-text); text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-pane-back .wd-ic { flex: none; color: var(--wd-text3); transition: var(--wd-t); }
.wd-pane-back .wd-pane-back-t { white-space: nowrap; }
.wd-pane-back:hover { background: var(--wd-hover); color: var(--wd-accent); }
.wd-pane-back:hover .wd-ic { color: var(--wd-accent); }
.wd-pane-back:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-lib-body.notes3 { gap: var(--wd-s-3); padding: var(--wd-s-3); align-items: stretch; }
.wd-lib-body.notes3 > .wd-note-nav { flex: 0 0 auto; min-width: 0; max-width: none; padding: 0; overflow: hidden; display: flex; flex-direction: column; }
.wd-lib-body.notes3 > .wd-note-nav > .wd-note-nav-head-u { margin: 0; padding: var(--wd-s-3) var(--wd-s-2) var(--wd-s-2) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); }
.wd-lib-body.notes3 > .wd-note-nav > .wd-note-nav-sec, .wd-lib-body.notes3 > .wd-note-nav > .wd-note-nav-list, .wd-lib-body.notes3 > .wd-note-nav > div:not(.wd-note-nav-head-u) { padding-left: var(--wd-s-3); padding-right: var(--wd-s-3); }
/* 素材左栏公共骨架：四类导航（替掉顶部水平页签）→ 可滚动筛选区 */
.wd-lib-body.notes3 > .wd-note-nav > .wd-lib-cats { flex: none; display: flex; flex-direction: column; gap: var(--wd-s-1); padding-top: var(--wd-s-2); padding-bottom: var(--wd-s-2); }
.wd-lib-cats .wd-note-nav-item { padding: var(--wd-s-2) var(--wd-s-3); }
.wd-lib-cats .wd-note-nav-item > svg { flex: none; opacity: .78; }
.wd-lib-cats .wd-note-nav-item.active > svg { opacity: 1; }
.wd-lib-body.notes3 > .wd-note-nav > .wd-note-nav-scroll { flex: 1 1 auto; min-height: 0; overflow: auto; padding-top: var(--wd-s-2); padding-bottom: var(--wd-s-2); }
.wd-lib-body.notes3 > .wd-left-col { flex: 1 1 auto; min-width: 280px; max-width: none; }
.wd-lib-body.notes3 > .wd-lib-right { flex: 0 0 auto; min-width: 0; max-width: none; min-height: 0; display: flex; flex-direction: column; background: var(--wd-bg1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); overflow: hidden; }
.wd-lib-right > .wd-lib-right-head { padding: var(--wd-s-3) var(--wd-s-2) var(--wd-s-2) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); }
.wd-lib-right > .wd-lib-detail { flex: 1 1 auto; min-height: 0; border: 0; border-radius: 0; }
.wd-lib-right > .wd-lib-detail-empty { flex: 1 1 auto; }
.wd-lib-body.notes3.nav-collapsed > .wd-split-left, .wd-lib-body.notes3.right-collapsed > .wd-split-right { display: none; }
.wd-root[data-narrow] .wd-lib-body.notes3 > .wd-split { display: none !important; }
.wd-root[data-narrow] .wd-lib-body.notes3.nav-collapsed > .wd-note-nav { display: none; }
/* 批次 12：窄窗抽屉打开时优先级高于 nav-collapsed，避免左栏收起后缩小窗口再也打不开 */
.wd-root[data-narrow] .wd-lib-body.notes3.nav-drawer-open > .wd-note-nav { display: flex !important; }
.wd-root[data-narrow] .wd-lib-body.notes3.right-collapsed > .wd-lib-right { display: none; }
.wd-root[data-narrow="2"] .wd-lib-body.notes3 > .wd-left-col { flex: 1 1 auto; }
/* 分隔条的主体视觉（整高强调线）统一在 01a-styles.js 的「可拖栏缝统一视觉」里维护 */
.wd-split:hover > .wd-pane-edge, .wd-split:active > .wd-pane-edge, .wd-split.is-resizing > .wd-pane-edge, body.wd-col-resizing .wd-split > .wd-pane-edge { opacity: 1; color: var(--wd-accent); border-color: var(--wd-border); }

/* #17 专注模式 2.1：覆盖侧栏；无竖轨（两侧把手复用 01a 的 .wd-pane-edge，专注时贴工作区边缘） */
.wd-focus-overlay { position: absolute; inset: 0; z-index: 34; display: flex; align-items: stretch; }
.wd-focus-overlay.is-left { justify-content: flex-start; }
.wd-focus-overlay.is-right { justify-content: flex-end; }
.wd-focus-overlay-backdrop { position: absolute; inset: 0; padding: 0; border: 0; background: var(--wd-scrim-soft, rgba(30, 24, 16, .16)); cursor: pointer; }
.wd-focus-pane { position: relative; z-index: 1; width: min(320px, 86%); height: 100%; min-height: 0; display: flex; flex-direction: column; padding-top: calc(var(--dsh-frame-top-clearance, 0px) + var(--wd-s-2)); background: var(--wd-bg); overflow: hidden; box-shadow: var(--wd-shadow-3); }
.wd-focus-overlay.is-left .wd-focus-pane { border-right: 1px solid var(--wd-border); }
.wd-focus-overlay.is-right .wd-focus-pane { border-left: 1px solid var(--wd-border); }
.wd-focus-pane > .wd-left, .wd-focus-pane > .wd-outline, .wd-focus-pane > .wd-materials, .wd-focus-pane > .wd-body-checks { width: 100% !important; max-width: none !important; flex: 1 1 auto !important; min-height: 0; border: 0; }
.wd-focus-dock { max-width: calc(100vw - 24px); flex-wrap: wrap; justify-content: center; row-gap: var(--wd-s-1); }
.wd-focus-dock-tip { padding: 0 var(--wd-s-2) 0 var(--wd-s-2); font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; }
.wd-focus-dock-sep { width: 1px; height: 16px; margin: 0 var(--wd-s-1); background: var(--wd-border-soft); }
.wd-focus-exit { color: var(--wd-text2); border-color: var(--wd-border-soft); }
.wd-focus-exit:hover { color: var(--wd-err); border-color: var(--wd-err); background: transparent; }

/* #8 双域设置弹窗 */
.wd-set-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: var(--wd-s-3) var(--wd-s-3); }
@media (max-width: 640px) { .wd-set-grid2 { grid-template-columns: 1fr; } }

/* #16 全局统一 AI 助手抽屉 + AI 对话笔记 */
.wd-ai-global-btn { display: inline-flex; align-items: center; gap: var(--wd-s-1); height: 28px; padding: 0 var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-accent-soft, var(--wd-bg1)); color: var(--wd-accent); font: inherit; font-size: var(--wd-fs-pane); font-weight: 600; cursor: pointer; transition: var(--wd-t); }
.wd-ai-global-btn:hover { border-color: var(--wd-accent); background: var(--wd-bg1); }
.wd-ai-global-btn.is-on { border-color: transparent; background: var(--wd-sel-bg); color: var(--wd-accent); box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
.wd-ai-global-btn.is-on:hover { background: var(--wd-sel-bg); }
.wd-ai-global-btn:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-ai-drawer-layer { position: fixed; inset: 0; z-index: var(--wd-z-ai); display: flex; justify-content: flex-end; }
.wd-ai-drawer-backdrop { position: absolute; inset: 0; background: var(--wd-scrim-soft, rgba(30, 24, 16, .18)); }
.wd-ai-drawer { position: relative; z-index: 1; width: min(470px, 94vw); height: 100%; display: flex; flex-direction: column; background: var(--wd-bg); border-left: 1px solid var(--wd-border); box-shadow: var(--wd-shadow-drawer); }
.wd-ai-drawer-body { flex: 1 1 auto; min-height: 0; height: 100%; display: flex; flex-direction: column; }
.wd-ai-drawer-head { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-3) var(--wd-s-3) var(--wd-s-3) var(--wd-s-4); border-bottom: 1px solid var(--wd-border-soft); }
.wd-ai-drawer-title { display: inline-flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-title); font-weight: 700; color: var(--wd-text); white-space: nowrap; }
.wd-ai-drawer-mark { display: inline-flex; color: var(--wd-accent); }
.wd-ai-drawer-scope { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: var(--wd-s-1) var(--wd-s-2); border-radius: 999px; background: var(--wd-bg-soft, var(--wd-bg1)); color: var(--wd-text2); font-size: var(--wd-fs-micro); }
.wd-ai-ctx-chips { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-4) var(--wd-s-1); }
.wd-ai-ctx-chip { display: inline-flex; align-items: center; gap: var(--wd-s-1); max-width: 100%; padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg1); font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-ai-ctx-chip b { font-weight: 600; color: var(--wd-text3); }
.wd-ai-ctx-chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 180px; }
.wd-ai-drawer-tools { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-4) var(--wd-s-2); }
.wd-ai-quick-tasks { display: flex; flex-wrap: wrap; gap: var(--wd-s-2); flex: 1 1 220px; }
.wd-ai-quick-task { display: inline-flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; }
.wd-ai-quick-task:hover { color: var(--wd-accent); border-color: var(--wd-accent); background: var(--wd-accent-soft, var(--wd-bg1)); }
.wd-ai-quick-task.is-action { border-style: dashed; color: var(--wd-accent); }
.wd-ai-inc-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-1); padding: 0 var(--wd-s-4) var(--wd-s-2); }
.wd-ai-ctx-label { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-ai-inc-chip { display: inline-flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2); border: 1px dashed var(--wd-border-soft); border-radius: 999px; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; }
.wd-ai-inc-chip.is-on { border-style: solid; color: var(--wd-accent); background: var(--wd-accent-soft, var(--wd-bg1)); }
.wd-ai-inc-chip.is-disabled { opacity: .45; cursor: not-allowed; }
.wd-ai-attach { display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text2); cursor: pointer; white-space: nowrap; }
.wd-note-ai-src { margin: var(--wd-s-1) 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); font-size: var(--wd-fs-caption); color: var(--wd-text2); }
.wd-note-ai-src > summary { padding: var(--wd-s-1) var(--wd-s-2); cursor: pointer; list-style: none; display: flex; align-items: center; gap: var(--wd-s-1); color: var(--wd-text2); }
.wd-note-ai-src-body { padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-2); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-note-ai-row { display: flex; gap: var(--wd-s-2); align-items: baseline; }
.wd-note-ai-row .k { flex: none; width: 64px; color: var(--wd-text3); }
.wd-note-ai-row .v { flex: 1 1 auto; min-width: 0; color: var(--wd-text); overflow-wrap: anywhere; }
.wd-note-ai-refs { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); }
.wd-note-ai-ref { display: inline-flex; align-items: center; padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg2); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-micro); }
button.wd-note-ai-ref { cursor: pointer; }
button.wd-note-ai-ref:hover { color: var(--wd-accent); border-color: var(--wd-accent); }
.wd-note-ai-src-note { color: var(--wd-text3); line-height: 1.5; }
.wd-ai-drawer-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: var(--wd-s-1) var(--wd-s-4) var(--wd-s-3); }
.wd-ai-drawer .wd-ai-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
.wd-ai-drawer .wd-ai-composer { margin: 0 var(--wd-s-3) var(--wd-s-3); padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); }
.wd-ai-drawer .wd-ai-input { width: 100%; min-height: 62px; max-height: 160px; resize: vertical; border: 0; background: transparent; color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); line-height: 1.55; outline: none; }
.wd-ai-drawer .wd-ai-msg-actions { display: flex; justify-content: flex-end; margin-top: var(--wd-s-2); }
.wd-ai-mini { display: inline-flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; }
.wd-ai-mini:hover { color: var(--wd-accent); border-color: var(--wd-accent); }
@media (max-width: 640px) { .wd-ai-drawer { width: 100vw; } }


/* ── #11 / #12 导出格式设置、规范检查、Word 版式预览 ── */
.wd-style-tab .wd-set-inline { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2); margin: 0; }
.wd-style-tab .wd-set-inline .wd-input { flex: none; width: auto; min-width: 0; max-width: 110px; }
.wd-style-tab .wd-set-inline .wd-set-check { white-space: nowrap; font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-style-rule-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: var(--wd-s-1) var(--wd-s-3); margin: var(--wd-s-1) 0 var(--wd-s-2); }
.wd-style-rule-grid .wd-set-check { font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-ac-block { gap: var(--wd-s-2); }
.wd-ac-profile-line { font-size: var(--wd-fs-micro); color: var(--wd-text3); line-height: 1.5; padding: 0 var(--wd-s-1) var(--wd-s-1); overflow-wrap: anywhere; }
.wd-ac-group { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-ac-group-h { display: flex; align-items: center; gap: var(--wd-s-1); width: 100%; padding: var(--wd-s-1) var(--wd-s-1); border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); font-weight: 600; text-align: left; cursor: pointer; }
.wd-ac-group-h:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-ac-group-h .wd-side-count { margin-left: auto; font-weight: 400; }
.wd-ac-group.is-collapsed .wd-ac-group-h { opacity: .85; }
.wd-ac-group-list { display: flex; flex-direction: column; gap: var(--wd-s-1); padding-left: var(--wd-s-3); border-left: 2px solid var(--wd-border-soft); }
.wd-ac-issue { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-1); font-size: var(--wd-fs-pane); line-height: 1.5; }
.wd-ac-issue + .wd-ac-issue { border-top: 1px dashed var(--wd-border-soft); }
.wd-ac-sev { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; margin-top: var(--wd-s-1); border-radius: 50%; font-size: var(--wd-fs-sev); font-weight: 700; line-height: 1; }
.wd-ac-sev.is-block { background: var(--wd-error); color: var(--wd-on-accent); }
.wd-ac-sev.is-warn { background: var(--wd-warn); color: var(--wd-on-accent); }
.wd-ac-sev.is-info { background: var(--wd-bg3); color: var(--wd-text2); }
.wd-ac-issue-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-1); }
/* 整行可点：能定位的一键跳正文，其余打开说明弹窗；按钮外观完全融入列表行 */
button.wd-ac-issue-main { align-items: stretch; margin: calc(var(--wd-s-1) * -1) 0; padding: var(--wd-s-1) 0; border: 0; border-radius: var(--wd-r-sm); background: transparent; font: inherit; text-align: left; color: inherit; cursor: pointer; }
button.wd-ac-issue-main:hover .wd-ac-issue-title { color: var(--wd-accent); }
button.wd-ac-issue-main:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 2px; }
.wd-ac-issue-title { color: var(--wd-text); font-weight: 500; overflow-wrap: anywhere; transition: color var(--wd-dur) var(--wd-ease); }
.wd-ac-issue-loc { color: var(--wd-text3); font-size: var(--wd-fs-micro); overflow-wrap: anywhere; }
.wd-ac-issue-detail { color: var(--wd-text2); font-size: var(--wd-fs-caption); line-height: 1.55; overflow-wrap: anywhere; }
.wd-ac-issue-actions { flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--wd-s-1); max-width: 46%; }
.wd-ac-issue-actions .wd-linkbtn { font-size: var(--wd-fs-micro); }
.wd-ac-checkmark { display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text2); white-space: nowrap; }
.wd-ac-more { align-self: flex-start; font-size: var(--wd-fs-micro); }
/* 规范检查 · 问题说明弹窗 */
.wd-ac-detail { display: flex; flex-direction: column; gap: var(--wd-s-2); font-size: var(--wd-fs-pane); line-height: 1.6; color: var(--wd-text2); }
.wd-ac-detail-head { display: flex; align-items: center; gap: var(--wd-s-1); }
.wd-ac-detail-sev { font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .02em; }
.wd-ac-detail-sev.is-block { color: var(--wd-error); }
.wd-ac-detail-sev.is-warn { color: var(--wd-warn); }
.wd-ac-detail-sev.is-info { color: var(--wd-text3); }
.wd-ac-detail-title { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); overflow-wrap: anywhere; }
.wd-ac-detail-loc { font-size: var(--wd-fs-caption); color: var(--wd-text3); overflow-wrap: anywhere; }
.wd-ac-detail-body { color: var(--wd-text2); overflow-wrap: anywhere; }
.wd-ac-detail-howto { color: var(--wd-text); }
.wd-ac-detail-hint { padding: var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-bg1); border: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-caption); color: var(--wd-text2); overflow-wrap: anywhere; }
.wd-ac-detail-check { display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text); cursor: pointer; }
.wd-ac-modal { display: flex; flex-direction: column; gap: var(--wd-s-3); }
.wd-ac-modal-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2); }
.wd-ac-modal-sum { font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-ac-modal-list { max-height: 58vh; overflow-y: auto; display: flex; flex-direction: column; gap: var(--wd-s-3); }
.wd-ac-modal .wd-ac-group-list { padding-left: 0; border-left: 0; gap: var(--wd-s-1); }
.wd-ac-modal .wd-ac-issue { padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-ac-modal .wd-ac-issue + .wd-ac-issue { border-top: 1px solid var(--wd-border-soft); }
.wd-wp { display: flex; flex-direction: column; gap: var(--wd-s-3); }
.wd-wp-head { font-size: var(--wd-fs-pane); color: var(--wd-text2); line-height: 1.6; }
.wd-wp-head b { color: var(--wd-text); }
.wd-wp-hint { font-size: var(--wd-fs-micro); color: var(--wd-text3); margin-top: var(--wd-s-1); }
.wd-wp-warnings { margin: var(--wd-s-2) 0 0; padding-left: var(--wd-s-5); color: var(--wd-warn); font-size: var(--wd-fs-caption); }
.wd-wp-sheet-wrap { max-height: 64vh; overflow: auto; padding: var(--wd-s-4); background: var(--wd-bg2); border-radius: var(--wd-r-md); }
.wd-wp-sheet { min-height: 560px; }
.wd-wp-linenums { position: absolute; left: 8px; top: 24px; white-space: pre; line-height: 2.2; text-align: right; color: var(--wd-text3); font-family: monospace; user-select: none; }


/* ── #4 表格编辑：列宽拖拽把手、选区高亮、学术三线表外观 ── */
.wd-rich-pm .tableWrapper { overflow-x: auto; }
.wd-rich-pm .resize-cursor { cursor: col-resize; }
.wd-rich-pm .column-resize-handle { position: absolute; right: -2px; top: 0; bottom: 0; width: 4px; background: var(--wd-accent); pointer-events: none; }
.wd-rich-pm .selectedCell { position: relative; background: var(--wd-accent-soft) !important; }
.wd-rich-editor .wd-rich-pm table, .wd-rich-chapter-mount .wd-rich-pm table, .wd-plan-rich-mount .wd-rich-pm table { border: 1px solid var(--wd-border); }
.wd-rich-editor .wd-rich-pm td, .wd-rich-editor .wd-rich-pm th,
.wd-rich-chapter-mount .wd-rich-pm td, .wd-rich-chapter-mount .wd-rich-pm th,
.wd-plan-rich-mount .wd-rich-pm td, .wd-plan-rich-mount .wd-rich-pm th { border: 1px solid var(--wd-border); padding: var(--wd-s-1) var(--wd-s-2); }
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
.wd-aitasks-hero-t { display: flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-title); font-weight: 650; }
.wd-aitasks-hero-s { margin-top: var(--wd-s-1); color: var(--wd-text3); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-aitasks-tools { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-aitasks-kind { width: auto; max-width: 280px; }
.wd-aitasks-list { display: flex; flex-direction: column; gap: var(--wd-s-2); max-height: 58vh; overflow: auto; padding-right: var(--wd-s-1); }
.wd-aitasks-empty { padding: var(--wd-s-5) var(--wd-s-3); text-align: center; color: var(--wd-text3); font-size: var(--wd-fs-pane); border: 1px dashed var(--wd-border); border-radius: var(--wd-r-sm); }
.wd-aitasks-error { color: var(--wd-error); font-size: var(--wd-fs-pane); margin-bottom: var(--wd-s-2); }
.wd-aitask { flex: none; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); padding: var(--wd-s-2) var(--wd-s-3); }
.wd-aitask.is-open { border-color: var(--wd-border); background: var(--wd-bg); }
.wd-aitask.is-bad { border-left: 2px solid var(--wd-error); }
.wd-aitask-head { display: flex; align-items: flex-start; gap: var(--wd-s-2); }
.wd-aitask-main { flex: 1 1 auto; min-width: 0; }
.wd-aitask-title { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-aitask-label { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-aitask-status { padding: 0 var(--wd-s-1); border-radius: 999px; font-size: var(--wd-fs-caption); line-height: 1.7; }
.wd-aitask-status.is-ok { color: var(--wd-ok); background: color-mix(in srgb, var(--wd-ok) 14%, transparent); }
.wd-aitask-status.is-bad { color: var(--wd-error); background: color-mix(in srgb, var(--wd-error) 14%, transparent); }
.wd-aitask-meta { margin-top: var(--wd-s-1); color: var(--wd-text3); font-size: var(--wd-fs-pane); line-height: 1.5; word-break: break-word; }
.wd-aitask-scope { margin-top: var(--wd-s-1); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.5; word-break: break-word; }
.wd-aitask-acts { display: flex; align-items: center; gap: var(--wd-s-1); flex: none; }
.wd-aitask-detail { margin-top: var(--wd-s-2); padding-top: var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); }
.wd-aitask-sec-t { margin: var(--wd-s-2) 0 var(--wd-s-1); color: var(--wd-text3); font-size: var(--wd-fs-pane); font-weight: 600; }
.wd-aitask-pre { margin: 0; padding: var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-bg1); color: var(--wd-text2); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--wd-fs-pane); line-height: 1.6; white-space: pre-wrap; word-break: break-word; max-height: 240px; overflow: auto; }

/* ── R3：项目级助手工作区（开关 assistantWorkspaceV2；带底色的旧抽屉 / 右栏原样保留） ── */
.wd-aw-layer { position: fixed; inset: 0; z-index: var(--wd-z-ai); display: flex; justify-content: flex-end; }
.wd-aw-backdrop { position: absolute; inset: 0; background: var(--wd-scrim-soft, rgba(30, 22, 12, .18)); }
.wd-aw-sheet { position: relative; z-index: 1; width: min(460px, 96vw); height: 100%; display: flex; flex-direction: column; background: var(--wd-bg); border-left: 1px solid var(--wd-border); box-shadow: var(--wd-shadow-drawer); color: var(--wd-text); font-size: var(--wd-fs-ui); }
/* 覆盖层助手面板左缘的拖宽手柄（停靠形态用 .wd-split-ai） */
.wd-aw-resize { position: absolute; z-index: 4; top: 0; bottom: 0; left: -5px; width: 10px; cursor: col-resize; touch-action: none; }
.wd-aw-resize:focus-visible { outline: none; }
.wd-split-ai:focus-visible { outline: none; }
.wd-split-ai:focus-visible::after { background: var(--wd-accent); opacity: 1; }
.wd-aw-head { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-3) var(--wd-s-3) var(--wd-s-2) var(--wd-s-4); border-bottom: 1px solid var(--wd-border-soft); }
.wd-aw-head-main { flex: 1 1 auto; min-width: 0; }
.wd-aw-title { display: inline-flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-title); font-weight: 700; }
.wd-aw-project { margin-top: var(--wd-s-1); color: var(--wd-text2); font-size: var(--wd-fs-pane); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-aw-head-actions { display: flex; align-items: center; gap: var(--wd-s-1); flex: none; }
/* 覆盖层关闭按钮：视觉 28×28，再用 ::before 向外扩 6px 命中区（实际可点 40×40 ≥ 24×24 最小目标） */
.wd-aw-close { position: relative; width: 28px; height: 28px; }
.wd-aw-close::before { content: ''; position: absolute; inset: -6px; border-radius: var(--wd-r-sm); }
.wd-aw-session-bar, .wd-aw-object-bar { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-4); border-bottom: 1px solid var(--wd-border-soft); }
.wd-aw-object-bar { background: var(--wd-bg1); }
.wd-aw-kicker { color: var(--wd-text3); font-size: var(--wd-fs-pane); font-weight: 600; flex: none; }
.wd-aw-select { min-width: 0; max-width: 100%; flex: 1 1 180px; height: 30px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); }
.wd-aw-session-date, .wd-aw-object-fp { color: var(--wd-text3); font-size: var(--wd-fs-caption); white-space: nowrap; }
.wd-aw-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: var(--wd-s-2) var(--wd-s-3); display: flex; flex-direction: column; gap: var(--wd-s-2); background: var(--wd-bg1); }
.wd-aw-empty { margin: auto; padding: var(--wd-s-4) var(--wd-s-2); text-align: center; max-width: 330px; }
.wd-aw-empty-t { font-weight: 650; color: var(--wd-text); }
.wd-aw-empty-s { margin-top: var(--wd-s-2); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.65; }
.wd-aw-msg { max-width: 90%; padding: var(--wd-s-3) var(--wd-s-2); border-radius: var(--wd-r-md); }
.wd-aw-msg.is-user { align-self: flex-end; background: var(--wd-accent-soft); }
.wd-aw-msg.is-assistant { align-self: stretch; max-width: 100%; padding-left: var(--wd-s-2); border-left: 2px solid var(--wd-accent-ring); background: var(--wd-bg); }
.wd-aw-msg.is-assistant.is-live { border-left-color: var(--wd-accent); }
.wd-aw-msg.is-error { border-left-color: var(--wd-error); }
.wd-aw-who { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1); margin-bottom: var(--wd-s-1); color: var(--wd-text3); font-size: var(--wd-fs-caption); font-weight: 600; }
.wd-aw-object-tag, .wd-aw-model-tag { padding: 0 var(--wd-s-1); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); font-size: var(--wd-fs-caption); font-weight: 400; line-height: 1.7; }
.wd-aw-text { white-space: pre-wrap; word-break: break-word; line-height: 1.65; color: var(--wd-text); }
/* 助手回答的 Markdown 排版（shared/markdown-lite.js 渲染；用户消息仍是 pre-wrap 纯文本） */
.wd-aw-text.wd-aw-md { white-space: normal; line-break: strict; overflow-wrap: break-word; }
.wd-aw-md > :first-child { margin-top: 0; }
.wd-aw-md > :last-child { margin-bottom: 0; }
.wd-aw-md p { margin: 0 0 var(--wd-s-3); }
.wd-aw-md h3, .wd-aw-md h4 { margin: var(--wd-s-4) 0 var(--wd-s-2); line-height: 1.4; color: var(--wd-text); }
.wd-aw-md h3 { font-weight: 600; }
.wd-aw-md h4 { font-weight: 650; }
.wd-aw-md h3 { font-size: var(--wd-fs-h3); }
.wd-aw-md h4 { font-size: var(--wd-fs-h4); }
.wd-aw-md ul, .wd-aw-md ol { margin: 0 0 var(--wd-s-3); padding-left: 1.4em; }
.wd-aw-md li { margin: 0 0 var(--wd-s-1); }
.wd-aw-md li > ul, .wd-aw-md li > ol { margin: var(--wd-s-1) 0 0; }
.wd-aw-md blockquote { margin: 0 0 var(--wd-s-3); padding: var(--wd-s-1) var(--wd-s-2); border-left: 2px solid var(--wd-border-soft); color: var(--wd-text2); }
.wd-aw-md hr { margin: var(--wd-s-2) 0; border: 0; border-top: 1px solid var(--wd-border-soft); }
.wd-aw-md code { padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-bg1); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .92em; }
.wd-aw-md .wd-md-pre { position: relative; margin: 0 0 var(--wd-s-2); padding: var(--wd-s-3) var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-bg1); overflow: auto; max-height: 40vh; }
.wd-aw-md .wd-md-pre[data-lang]::before { content: attr(data-lang); position: absolute; top: var(--wd-s-u5); left: var(--wd-s-2); color: var(--wd-text3); font-size: var(--wd-fs-micro); font-family: var(--wd-font-ui); pointer-events: none; }
.wd-aw-md .wd-md-pre[data-lang] { padding-top: var(--wd-s-4); }
.wd-aw-md .wd-md-copy { position: absolute; top: var(--wd-s-u3); right: var(--wd-s-u3); padding: 0 var(--wd-s-2); height: var(--wd-s-5); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text3); font: inherit; font-family: var(--wd-font-ui); font-size: var(--wd-fs-micro); cursor: pointer; }
.wd-aw-md .wd-md-pre code { padding: 0; background: transparent; white-space: pre; }
.wd-aw-md .wd-md-copy:hover { border-color: var(--wd-accent-ring); color: var(--wd-accent); }
.wd-aw-md .wd-md-tablewrap { margin: 0 0 var(--wd-s-2); overflow-x: auto; }
.wd-aw-md .wd-md-table { border-collapse: collapse; width: 100%; font-size: var(--wd-fs-pane); }
.wd-aw-md .wd-md-table th, .wd-aw-md .wd-md-table td { padding: var(--wd-s-1) var(--wd-s-3); border: 1px solid var(--wd-border-soft); text-align: left; vertical-align: top; }
.wd-aw-md .wd-md-table th { background: var(--wd-bg1); font-weight: 650; }
.wd-aw-md a { color: var(--wd-accent); text-decoration: underline; }
/* 流式生成中：只让最后一行尾部有一根光标，正文颜色不整体变灰 */
.wd-aw-md.is-streaming > :last-child::after { content: ''; display: inline-block; width: 2px; height: 1em; margin-left: var(--wd-s-1); vertical-align: -.12em; background: var(--wd-accent); animation: wd-aw-caret 1s steps(1, end) infinite; }
@keyframes wd-aw-caret { 0%, 55% { opacity: 1; } 56%, 100% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .wd-aw-md.is-streaming > :last-child::after { animation: none; } }
.wd-aw-md del { color: var(--wd-text3); }
.wd-aw-msg-error, .wd-aw-error, .wd-aw-state.is-error { color: var(--wd-error); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-aw-msg-refs { margin-top: var(--wd-s-2); display: flex; flex-wrap: wrap; gap: var(--wd-s-1); }
.wd-aw-msg-ref { padding: 0 var(--wd-s-2); border-radius: 999px; background: var(--wd-bg1); color: var(--wd-text2); font-size: var(--wd-fs-caption); }
.wd-aw-section-title, .wd-aw-sec-h { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); margin-top: var(--wd-s-2); color: var(--wd-text2); font-size: var(--wd-fs-pane); font-weight: 650; }
.wd-aw-muted { color: var(--wd-text3); font-size: var(--wd-fs-caption); font-weight: 400; line-height: 1.55; }
.wd-aw-artifact { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); overflow: hidden; }
.wd-aw-art-head { display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-3) var(--wd-s-2); border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.wd-aw-art-head:hover { background: var(--wd-bg1); }
.wd-aw-art-ic { flex: none; display: inline-flex; color: var(--wd-accent); }
.wd-aw-art-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.wd-aw-art-state { flex: none; padding: 0 var(--wd-s-1); border-radius: 999px; background: var(--wd-bg1); color: var(--wd-text2); font-size: var(--wd-fs-caption); line-height: 1.7; }
.wd-aw-art-count, .wd-aw-art-open { flex: none; color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-aw-art-body { padding: 0 var(--wd-s-2) var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); }
.wd-aw-art-empty { margin-top: var(--wd-s-2); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-aw-plan-text { white-space: pre-wrap; word-break: break-word; }
.wd-aw-art-issues { display: flex; flex-direction: column; gap: var(--wd-s-2); margin-top: var(--wd-s-2); }
.wd-aw-art-issue { padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); line-height: 1.55; font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-aw-art-issue-head { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); align-items: center; margin-bottom: var(--wd-s-1); color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-aw-art-tag { padding: 0 var(--wd-s-1); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-aw-art-quote { margin-bottom: var(--wd-s-1); padding-left: var(--wd-s-2); border-left: 2px solid var(--wd-border); color: var(--wd-text3); }
.wd-aw-art-sug { margin-top: var(--wd-s-1); color: var(--wd-text); }
.wd-aw-refs { flex: none; max-height: 178px; overflow-y: auto; padding: var(--wd-s-2) var(--wd-s-4); border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg); }
.wd-aw-refs .wd-aw-sec-h { margin-top: 0; }
.wd-aw-ref-list { display: flex; flex-direction: column; gap: var(--wd-s-2); margin-top: var(--wd-s-2); }
.wd-aw-ref { padding: var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-bg1); font-size: var(--wd-fs-caption); line-height: 1.5; }
.wd-aw-ref.is-omitted { opacity: .66; }
.wd-aw-ref-line { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; }
.wd-aw-ref-title { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.wd-aw-ref-foot { display: flex; align-items: center; flex-wrap: nowrap; gap: var(--wd-s-1); margin-top: var(--wd-s-1); }
.wd-aw-ref-foot .wd-aw-ref-meta { flex: 1 1 0; min-width: 0; }
.wd-aw-ref-kind { flex: none; padding: 0 var(--wd-s-1); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); }
.wd-aw-ref-title { font-weight: 600; color: var(--wd-text); }
.wd-aw-ref-title.is-link { padding: 0; border: 0; background: transparent; font: inherit; font-weight: 600; color: var(--wd-text); text-align: left; cursor: pointer; }
.wd-aw-ref-title.is-link:hover { color: var(--wd-accent); text-decoration: underline; }
/* 引用 chip：回答正文里的 [R#]（可点）与托盘 / 约定 [M#]（不可点） */
.wd-aw-cite { display: inline-flex; align-items: center; justify-content: center; min-width: 1.9em; height: 1.45em; margin: 0 var(--wd-s-1); padding: 0 var(--wd-s-1); border: 0; border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font: inherit; font-size: .82em; font-weight: 600; line-height: 1; vertical-align: baseline; cursor: pointer; }
.wd-aw-cite:hover { text-decoration: underline; }
.wd-aw-cite:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-aw-cite.is-mem { background: var(--wd-bg1); color: var(--wd-text2); cursor: help; }
.wd-aw-cite.is-mem:hover { text-decoration: none; }
/* P2：文献全文引用 chip 上的页码 / 小节短标 */
.wd-aw-cite-loc { margin-left: var(--wd-s-1); font-weight: 500; opacity: .78; font-size: .9em; white-space: nowrap; }
.wd-aw-ref-cite { flex: none; cursor: default; }
.wd-aw-ref-cite:hover { text-decoration: none; }
/* 素材预览弹窗（19zc-material-peek） */
.wd-mpeek-kicker { margin-bottom: var(--wd-s-2); color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-mpeek-raw { max-height: 52vh; overflow-y: auto; padding-right: var(--wd-s-1); font-size: var(--wd-fs-pane); line-height: 1.65; color: var(--wd-text); }
.wd-mpeek-raw .wd-note-meta { margin-bottom: var(--wd-s-2); }
.wd-mpeek-hint { margin-top: var(--wd-s-3); }
.wd-mpeek-trunc { margin: var(--wd-s-2) 0; }
.wd-mpeek-empty, .wd-mpeek-missing { color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-mpeek-quote { margin-top: var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-2); border-left: 2px solid var(--wd-accent-ring); background: var(--wd-bg1); border-radius: 0 var(--wd-r-sm) var(--wd-r-sm) 0; }
.wd-mpeek-quote-k { margin-bottom: var(--wd-s-1); color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-mpeek-quote-t { color: var(--wd-text2); font-size: var(--wd-fs-caption); line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
.wd-mpeek-quote-ref { margin-top: 0; }
.wd-mpeek-quote-ref .wd-mpeek-quote-t { color: var(--wd-text); font-size: var(--wd-fs-pane); line-height: 1.8; }
.wd-aw-ref-meta { color: var(--wd-text3); }
.wd-aw-ref-ex { margin-top: var(--wd-s-1); color: var(--wd-text2); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
.wd-aw-ref-hint { margin-top: var(--wd-s-1); color: var(--wd-text3); font-size: var(--wd-fs-caption); line-height: 1.55; }
.wd-aw-ref-locate { margin-left: auto; flex: none; padding: 0 var(--wd-s-1); border: 0; background: transparent; color: var(--wd-accent); font: inherit; font-size: var(--wd-fs-caption); cursor: pointer; }
.wd-aw-ref-locate:hover { text-decoration: underline; }
.wd-aw-ref-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); margin-top: var(--wd-s-2); }
.wd-aw-ref-actions .wd-aw-ref-hint { margin-top: 0; }
.wd-aw-sec-actions { display: flex; align-items: center; gap: var(--wd-s-2); min-width: 0; }
.wd-aw-evidence-btn { padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-caption); cursor: pointer; }
.wd-aw-evidence-btn:hover { border-color: var(--wd-accent-ring); }
.wd-aw-evidence { display: flex; flex-direction: column; gap: var(--wd-s-2); margin-top: var(--wd-s-2); }
.wd-aw-evidence-row { display: flex; gap: var(--wd-s-2); padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); }
.wd-aw-evidence-n { flex: none; color: var(--wd-accent); font-size: var(--wd-fs-caption); font-weight: 650; }
.wd-aw-evidence-main { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-evidence-claim { font-weight: 600; color: var(--wd-text); line-height: 1.55; }
.wd-aw-evidence-material { white-space: pre-wrap; word-break: break-word; color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-aw-art-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); margin-top: var(--wd-s-2); }
.wd-aw-mini-btn { padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-caption); cursor: pointer; }
.wd-aw-mini-btn:hover { border-color: var(--wd-accent-ring); }
.wd-aw-mini-btn:disabled { opacity: .5; cursor: default; }
.wd-aw-item-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1); margin-top: var(--wd-s-1); }
/* 5.4 审读成果卡：状态是无边框灰字（纯信息），动作用带描边的按钮，两者不再同款胶囊 */
.wd-aw-item-state { flex: none; padding: 0; border-radius: 0; background: transparent; color: var(--wd-text3); font-size: var(--wd-fs-caption); line-height: 1.7; }
.wd-aw-item-state.is-accepted, .wd-aw-item-state.is-applied { background: transparent; color: var(--wd-accent); }
.wd-aw-item-state.is-done { background: transparent; color: var(--wd-ok); }
.wd-aw-art-issue.is-done > div:last-child { color: var(--wd-text3); text-decoration: line-through; }
.wd-aw-item-state.is-rejected { color: var(--wd-text3); text-decoration: line-through; }
.wd-aw-item-state.is-stale { color: var(--wd-error); }
.wd-aw-art-issue.is-rejected { opacity: .58; }
.wd-aw-proposal { display: flex; flex-direction: column; gap: var(--wd-s-2); margin-top: var(--wd-s-2); }
.wd-aw-proposal-item { padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); font-size: var(--wd-fs-pane); line-height: 1.55; }
.wd-aw-memory { flex: none; padding: var(--wd-s-2) var(--wd-s-4); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg); font-size: var(--wd-fs-caption); }
.wd-aw-memory-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); }
.wd-aw-memory-head .wd-aw-mini-btn { margin-left: auto; }
.wd-aw-memory-preview { margin-top: var(--wd-s-1); color: var(--wd-text2); line-height: 1.5; }
.wd-aw-memory-line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-memory-dialog { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-aw-memory-list { display: flex; flex-direction: column; gap: var(--wd-s-2); max-height: calc(var(--wd-s-12) * 4); overflow-y: auto; }
.wd-aw-memory-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); }
.wd-aw-memory-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: var(--wd-s-1); }
.wd-aw-memory-text { color: var(--wd-text); line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
.wd-aw-memory-acts { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); }
.wd-aw-memory-form { display: flex; flex-direction: column; gap: var(--wd-s-2); padding-top: var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); }
.wd-aw-response-plan { display: flex; flex-direction: column; gap: var(--wd-s-2); margin-top: var(--wd-s-2); }
.wd-aw-response-tasks { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-aw-response-letter { margin-top: var(--wd-s-1); padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); color: var(--wd-text); font-size: var(--wd-fs-pane); line-height: 1.7; }
.wd-aw-notice { margin: 0 var(--wd-s-4) var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-accent-soft); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.5; }
.wd-aw-busy { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-4); background: var(--wd-accent-soft); color: var(--wd-text2); font-size: var(--wd-fs-pane); }
.wd-aw-error { margin: 0 var(--wd-s-4) var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); font-size: var(--wd-fs-pane); line-height: 1.5; }
.wd-aw-task { min-height: 28px; }
.wd-aw-composer { flex: none; margin: 0 var(--wd-s-3) var(--wd-s-3); padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); }
.wd-aw-input { width: 100%; min-height: 62px; max-height: 160px; resize: vertical; border: 0; background: transparent; color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); line-height: 1.55; outline: none; }
.wd-aw-composer-foot { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); margin-top: var(--wd-s-2); }
.wd-aw-send { flex: none; }
.wd-aw-state { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--wd-s-2); padding: var(--wd-s-4); text-align: center; color: var(--wd-text2); line-height: 1.6; }
.wd-aw-state-empty { max-width: 360px; margin: 0 auto; }
.wd-aw-state-actions { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: var(--wd-s-1); margin-top: var(--wd-s-2); }
@media (max-width: 640px) { .wd-aw-sheet { width: 100vw; } .wd-aw-resize { display: none; } }
@media (prefers-reduced-motion: reduce) { .wd-aw-art-head { transition: none; } }


/* ═══════════════════ P1 设置中心（4 组 12 面板） ═══════════════════ */
.wd-settings-center-modal .wd-modal-body { padding: 0; overflow: hidden; display: flex; flex-direction: column; }
.wd-set { display: flex; flex: 1 1 auto; width: 100%; min-height: 0; height: min(590px, calc(100vh - 170px)); background: var(--wd-bg); }
.wd-set-side { flex: none; width: 196px; min-height: 0; display: flex; flex-direction: column; padding: var(--wd-s-4) var(--wd-s-3) var(--wd-s-3); border-right: 1px solid var(--wd-border-soft); background: var(--wd-bg1); overflow-y: auto; }
.wd-set-group { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); margin: var(--wd-s-4) var(--wd-s-3) var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-set-side > .wd-set-group:first-child { margin-top: var(--wd-s-1); }
.wd-set-group-t { font-weight: 600; letter-spacing: .02em; }
.wd-set-group-sub { max-width: 104px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-tiny); font-weight: 400; }
.wd-set-nav { flex: none; width: 100%; height: 29px; display: flex; align-items: center; padding: 0 var(--wd-s-3); border: 0; border-radius: var(--wd-s-u6); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-ui); text-align: left; cursor: pointer; }
.wd-set-nav:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-set-nav.is-active { background: var(--wd-accent-soft); color: var(--wd-accent); font-weight: 600; }
.wd-set-main { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.wd-set-head { flex: none; padding: var(--wd-s-5) var(--wd-s-8) 0; }
.wd-set-title { margin: 0; font-size: var(--wd-fs-mid); font-weight: 600; line-height: 1.4; letter-spacing: .2px; }
.wd-set-lead { margin: var(--wd-s-1) 0 0; font-size: var(--wd-fs-sub); line-height: 1.55; color: var(--wd-text2); }
.wd-settings-panel { flex: 1 1 auto; min-height: 0; max-height: none; overflow-y: auto; overscroll-behavior: auto; scrollbar-gutter: stable; padding: var(--wd-s-4) var(--wd-s-8) var(--wd-s-6); }
.wd-set-sec { padding: var(--wd-s-4) 0 var(--wd-s-1); border-top: 1px solid var(--wd-border-soft); }
.wd-set-sec:first-child { border-top: 0; padding-top: var(--wd-s-2); }
.wd-set-sec-t { margin: 0 0 var(--wd-s-3); font-size: var(--wd-fs-pane); font-weight: 600; letter-spacing: .02em; color: var(--wd-text3); }
.wd-set-subsec { margin-top: var(--wd-s-4); }
.wd-set-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: var(--wd-s-5); padding: var(--wd-s-3) 0; border-bottom: 1px solid var(--wd-border-soft); }
.wd-set-row:last-child { border-bottom: 0; }
.wd-set-row-main { min-width: 0; }
.wd-set-row-t { font-size: var(--wd-fs-ui); font-weight: 500; line-height: 1.5; color: var(--wd-text); }
.wd-set-row-d { margin-top: var(--wd-s-1); font-size: var(--wd-fs-caption); line-height: 1.55; color: var(--wd-text3); }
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
.wd-set-check { display: flex; align-items: flex-start; gap: var(--wd-s-2); margin: var(--wd-s-1) 0; font-size: var(--wd-fs-pane); line-height: 1.55; color: var(--wd-text2); cursor: pointer; }
.wd-set-check input { margin-top: var(--wd-s-1); flex: none; }
.wd-set-stack { display: flex; flex-direction: column; margin-bottom: var(--wd-s-2); }
.wd-set-actions { display: flex; align-items: center; gap: var(--wd-s-2); margin: var(--wd-s-2) 0; }
.wd-set-field { display: flex; flex-direction: column; gap: var(--wd-s-1); margin: var(--wd-s-3) 0; }
.wd-set-field > label { font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-set-field > .wd-input, .wd-set-field > textarea, .wd-set-field > select { width: 100%; }
.wd-set-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: var(--wd-s-3) var(--wd-s-4); }
.wd-set-adv { margin: var(--wd-s-3) 0; padding: var(--wd-s-2) 0; border-top: 1px solid var(--wd-border-soft); }
.wd-set-adv > summary { cursor: pointer; font-size: var(--wd-fs-pane); color: var(--wd-text3); outline: none; }
.wd-set-adv[open] > summary { color: var(--wd-text2); margin-bottom: var(--wd-s-2); }
.wd-set-adv > .wd-data-sub, .wd-set-adv > .wd-set-note { margin-top: var(--wd-s-2); }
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
.wd-set-switch:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 2px; }
.wd-set-switch:disabled { opacity: .45; cursor: default; }
.wd-set-numgrid { display: grid; grid-template-columns: 1fr 1fr; gap: var(--wd-s-2) var(--wd-s-4); margin: var(--wd-s-2) 0 var(--wd-s-2); font-size: var(--wd-fs-caption); color: var(--wd-text2); }
.wd-set-numgrid > label { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1); line-height: 1.7; }
.wd-set-numgrid .wd-input-num { width: 70px; text-align: center; }
.wd-set-summary { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-4); margin: var(--wd-s-1) 0 var(--wd-s-4); padding: var(--wd-s-3) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-set-summary-main { min-width: 0; }
.wd-set-summary-t { font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-set-summary-t code { font-family: var(--wd-mono); font-size: var(--wd-fs-caption); color: var(--wd-text); overflow-wrap: anywhere; }
.wd-set-summary-s { margin-top: var(--wd-s-1); font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-set-summary-acts { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-set-termcount { font-size: var(--wd-fs-ui); color: var(--wd-text2); }
.wd-shortcut-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-1); border-bottom: 1px solid var(--wd-border-soft); }
.wd-shortcut-keys { display: inline-flex; align-items: center; gap: var(--wd-s-2); }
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
.wd-home { padding: var(--wd-s-8) var(--wd-s-12) var(--wd-s-12); background: var(--wd-canvas); }
.wd-home-inner { max-width: 960px; }
.wd-home-headrow { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--wd-s-4); margin-bottom: var(--wd-s-6); }
.wd-home-heading h1 { margin: 0; font-size: var(--wd-fs-h2); line-height: 1.35; font-weight: 600; letter-spacing: .2px; }
.wd-home-sub { margin-top: var(--wd-s-1); color: var(--wd-text3); font-size: var(--wd-fs-pane); }
.wd-home-actions { flex: none; display: flex; align-items: center; gap: var(--wd-s-4); padding-top: var(--wd-s-1); }
.wd-home-status { border: 0; background: transparent; box-shadow: none; padding: 0; height: auto; }
.wd-proj-list { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-panel); overflow: hidden; }
.wd-proj-list .wd-proj-wrap { position: relative; display: flex; min-width: 0; }
.wd-proj-list .wd-proj-wrap + .wd-proj-wrap { border-top: 1px solid var(--wd-border-soft); }
.wd-proj-list .wd-proj-card { flex: 1; min-width: 0; width: 100%; display: flex; flex-direction: column; gap: var(--wd-s-2); padding: var(--wd-s-4) var(--wd-s-5); border: 0; border-radius: 0; background: transparent; box-shadow: none; transform: none; text-align: left; }
.wd-proj-list .wd-proj-card:hover { border-color: transparent; box-shadow: none; transform: none; background: var(--wd-hover); }
.wd-proj-list .wd-proj-card:focus-visible { outline: none; border-color: transparent; box-shadow: inset 0 0 0 2px var(--wd-accent-ring); }
.wd-proj-titleline { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); min-width: 0; padding-right: var(--wd-s-6); }
.wd-proj-list .wd-card-title { font-size: var(--wd-fs-lead); font-weight: 600; line-height: 1.45; word-break: break-word; }
.wd-proj-list .wd-proj-badge { flex: none; }
.wd-proj-style { margin-left: auto; color: var(--wd-text3); font-size: var(--wd-fs-micro); white-space: nowrap; }
.wd-proj-meta1 { color: var(--wd-text2); font-size: var(--wd-fs-pane); }
.wd-proj-meta2 { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2) var(--wd-s-4); color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-proj-continue { display: inline-flex; align-items: center; gap: var(--wd-s-1); margin-left: auto; padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid transparent; border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font: inherit; font-size: var(--wd-fs-caption); line-height: 1.4; cursor: pointer; white-space: nowrap; transition: background var(--wd-dur) var(--wd-ease), border-color var(--wd-dur) var(--wd-ease); }
.wd-proj-continue:hover { background: var(--wd-accent-ring); border-color: var(--wd-accent-ring); }
.wd-proj-continue:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 2px; }
.wd-proj-continue .wd-ic { opacity: .85; flex: none; }
.wd-proj-list .wd-proj-rhythm { margin-top: 0; color: var(--wd-accent); font-size: var(--wd-fs-caption); }
.wd-proj-list .wd-proj-rhythm .wd-ic { opacity: .8; }
.wd-proj-counts { color: var(--wd-text3); }
.wd-proj-list .wd-proj-more { position: absolute; top: var(--wd-s-u14); right: var(--wd-s-u14); width: 26px; height: 26px; border-radius: var(--wd-r-sm); color: var(--wd-text3); background: transparent; }
.wd-proj-list .wd-proj-more:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-proj-list .wd-proj-wrap.archived .wd-proj-card { background: transparent; }
.wd-proj-list.is-archived .wd-card-title { color: var(--wd-text2); }
.wd-home-archived { margin-top: var(--wd-s-4); }
.wd-home-archived > summary { cursor: pointer; list-style: none; display: flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-2) 0; color: var(--wd-text3); font-size: var(--wd-fs-pane); }
.wd-home-archived > summary::-webkit-details-marker { display: none; }
.wd-home-archived > summary::before { content: '▸'; font-size: var(--wd-fs-micro); }
.wd-home-archived[open] > summary::before { content: '▾'; }
.wd-home-archived .wd-proj-list { margin-top: var(--wd-s-2); }
.wd-home-foot { justify-content: space-between; flex-wrap: wrap; }
.wd-home-footlinks { display: inline-flex; align-items: center; gap: var(--wd-s-2); white-space: nowrap; }
.wd-home-foot .wd-linkbtn { margin-left: 0; color: var(--wd-text3); font-size: var(--wd-fs-pane); }
.wd-home-foot .wd-linkbtn:hover { color: var(--wd-accent); }
.wd-home-footsep { color: var(--wd-text3); }
.wd-home-actions .wd-home-status { flex: none; }
.wd-root .wd-topbar { padding-top: calc(var(--wd-s-2) + var(--dsh-frame-top-clearance, 0px)); }
.wd-root[data-density="compact"] .wd-topbar { padding-top: calc(var(--wd-s-2) + var(--dsh-frame-top-clearance, 0px)); }
.wd-root[data-narrow="2"] .wd-topbar { padding-top: calc(var(--wd-s-2) + var(--dsh-frame-top-clearance, 0px)); }
.wd-root[data-narrow="2"] .wd-home-headrow { flex-direction: column; align-items: flex-start; gap: var(--wd-s-3); }
.wd-root[data-narrow="2"] .wd-home-actions { flex-wrap: wrap; padding-top: 0; }
.wd-root[data-narrow="2"] .wd-home-sub { margin-top: var(--wd-s-1); }

/* P3：设置搜索 · 恢复默认 · 找键高亮 */
.wd-modal-head .wd-set-search { margin-left: auto; margin-right: var(--wd-s-2); width: 220px; max-width: 40vw; height: 26px; padding: 0 var(--wd-s-2); font-size: var(--wd-fs-pane); }
.wd-set-results { display: flex; flex-direction: column; }
.wd-set-result { display: flex; align-items: baseline; justify-content: space-between; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-2) var(--wd-s-3); border: 0; border-bottom: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.wd-set-result:hover, .wd-set-result:focus-visible { background: var(--wd-hover); }
.wd-set-result-t { font-size: var(--wd-fs-ui); color: var(--wd-text); }
.wd-set-result-p { flex: none; font-size: var(--wd-fs-caption); color: var(--wd-text3); white-space: nowrap; }
.wd-set-empty { padding: var(--wd-s-6) 0; color: var(--wd-text3); font-size: var(--wd-fs-ui); }
.wd-set-row.is-found, .wd-set-field.is-found, .wd-set-sec.is-found, details.is-found { background: var(--wd-accent-soft); transition: background-color var(--wd-dur-2) var(--wd-ease); }
.wd-set-side-foot { margin-top: auto; padding-top: var(--wd-s-3); }
.wd-set-side-foot .wd-linkbtn { margin-left: 0; color: var(--wd-text3); font-size: var(--wd-fs-pane); }
.wd-set-reset { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; margin-left: var(--wd-s-2); padding: 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-pane); line-height: 1; vertical-align: middle; cursor: pointer; opacity: .78; }
.wd-set-reset:hover, .wd-set-reset:focus-visible { background: var(--wd-hover); color: var(--wd-accent); opacity: 1; }
.wd-set-side-foot .wd-linkbtn:hover { color: var(--wd-text); }
.wd-set-reset-group { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-2) 0; border-bottom: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-ui); color: var(--wd-text); cursor: pointer; }
.wd-set-reset-group input { margin-top: var(--wd-s-1); accent-color: var(--wd-accent); }
.wd-set-reset-group b { margin-right: var(--wd-s-2); }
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
.wd-aw-layer.is-pane { position: relative; inset: auto; z-index: 1; flex: none; min-width: 0; height: 100%; display: flex; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); overflow: hidden; }
.wd-aw-layer.is-pane .wd-aw-sheet { width: 100%; max-width: none; height: 100%; border-left: 0; box-shadow: none; background: var(--wd-bg1); }
/* 停靠态降一阶：底色退到并列栏的 bg1、工具条与建议 chip 去掉白卡底，让纸面仍是唯一亮面 */
.wd-aw-layer.is-pane .wd-aw-object-bar { background: transparent; }
/* 贴顶的「已读 N 段」细行是 sticky：必须保持不透明（与停靠栏同底色），否则滚动时下方消息文字会透出来和它叠在一起 */
.wd-aw-layer.is-pane .wd-aw-refrow { background: var(--wd-bg1); }
.wd-aw-layer.is-pane .wd-aw-suggest { background: transparent; border-color: var(--wd-border-soft); }
.wd-aw-layer.is-pane .wd-aw-suggest:hover { border-color: var(--wd-accent-ring); background: var(--wd-hover); }
.wd-aw-research-points { margin: var(--wd-s-1) 0; padding-left: var(--wd-s-5); color: var(--wd-text); line-height: 1.65; }
.wd-aw-research-points li { margin-bottom: var(--wd-s-1); }
.wd-aw-web-results { max-height: 46vh; overflow-y: auto; margin-top: var(--wd-s-2); display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-aw-web-result { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); cursor: pointer; }
.wd-aw-web-result input { margin-top: var(--wd-s-1); flex: none; }
.wd-aw-web-result > span { display: flex; flex-direction: column; gap: var(--wd-s-1); min-width: 0; line-height: 1.5; word-break: break-word; }
.wd-aw-web-result .wd-aw-muted { font-size: var(--wd-fs-caption); overflow-wrap: anywhere; }
/* ── 新一轮：助手收起冗余元素（无指纹 / 无技术脚注），按写作步骤给任务与提问示例 ── */
.wd-aw-head { align-items: center; padding: var(--wd-s-2) var(--wd-s-3); gap: var(--wd-s-2); }
.wd-aw-object-follow { flex: none; font-size: var(--wd-fs-caption); }
.wd-aw-object-bar { padding-top: var(--wd-s-1); padding-bottom: var(--wd-s-1); border-bottom: 0; }
.wd-aw-suggests { display: flex; flex-direction: column; align-items: flex-start; gap: var(--wd-s-1); margin-top: var(--wd-s-2); }
.wd-aw-suggest { text-align: left; padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); line-height: 1.45; cursor: pointer; }
.wd-aw-suggest:hover { border-color: var(--wd-accent-ring); color: var(--wd-text); }
.wd-aw-msg-actions { display: flex; align-items: center; gap: var(--wd-s-2); margin-top: var(--wd-s-1); }
.wd-aw-msg-act { display: inline-flex; align-items: center; min-height: var(--wd-s-6); padding: 0; border: 0; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-caption); cursor: pointer; }
/* 长回答顶部的就地操作（只有复制）：读到一半也能复制，不必滚到底 */
.wd-aw-msg-help { display: flex; align-items: center; justify-content: flex-end; margin-bottom: var(--wd-s-1); }
.wd-aw-msg-help .wd-aw-msg-act { gap: var(--wd-s-1); }
.wd-aw-msg-act:hover { color: var(--wd-accent); }
/* ── B1-4：助手窗口放大与精简（去 who / 去常驻提示 / 约定芯片 / 贴顶参考细行 / 任务菜单 / 输入区收紧） ── */
.wd-aw-head { padding: var(--wd-s-1) var(--wd-s-3); }
.wd-aw-object-bar { flex-wrap: nowrap; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-3) var(--wd-s-2); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg); }
.wd-aw-object-bar .wd-aw-select { flex: 1 1 auto; width: auto; min-width: 0; height: 28px; font-size: var(--wd-fs-pane); }
.wd-aw-list { padding: var(--wd-s-3); }
.wd-aw-empty-hint { margin-top: var(--wd-s-2); color: var(--wd-text3); font-size: var(--wd-fs-caption); line-height: 1.5; }
/* 消息：助手变成通栏正文流（无卡片底），用户气泡保持轻底色 */
.wd-aw-msg { padding: var(--wd-s-2) var(--wd-s-2); }
.wd-aw-msg.is-user { align-self: flex-end; max-width: 90%; padding: var(--wd-s-2) var(--wd-s-3); background: var(--wd-accent-soft); }
.wd-aw-msg.is-assistant { align-self: stretch; max-width: 100%; padding: 0 var(--wd-s-1) 0 var(--wd-s-2); border-left: 2px solid var(--wd-accent-ring); background: transparent; line-height: 1.7; }
.wd-aw-msg.is-assistant .wd-aw-text { line-height: 1.7; }
.wd-aw-msg-actions { display: flex; align-items: center; gap: var(--wd-s-2); margin-top: var(--wd-s-2); opacity: .75; transition: var(--wd-t); }
.wd-aw-msg:hover .wd-aw-msg-actions, .wd-aw-msg-actions:focus-within { opacity: 1; }
/* 本次参考：消息区顶部贴顶细行（有回执才出现），点开才是内联面板 */
.wd-aw-refrow { position: sticky; top: 0; z-index: 3; flex: none; margin: calc(-1 * var(--wd-s-3)) calc(-1 * var(--wd-s-3)) 0; border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg); }
.wd-aw-refrow-toggle { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); width: 100%; height: 26px; padding: 0 var(--wd-s-3); border: 0; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-caption); text-align: left; cursor: pointer; }
.wd-aw-refrow-toggle:hover, .wd-aw-refrow.is-open .wd-aw-refrow-toggle { color: var(--wd-text); }
.wd-aw-refrow-main { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-refrow-caret { flex: none; color: var(--wd-text3); }
.wd-aw-refrow-panel { max-height: 42vh; overflow-y: auto; padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg1); }
.wd-aw-refrow-panel .wd-aw-ref-list { margin-top: 0; }
.wd-aw-refrow-panel .wd-aw-ref { background: var(--wd-bg); }
/* 输入区：rows=2 + 自动增高，尾注删掉，padding 收紧 */
.wd-aw-composer { flex: none; margin: 0 var(--wd-s-3) var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-aw-composer:focus-within { border-color: var(--wd-accent-ring); }
.wd-aw-input { width: 100%; min-height: 40px; max-height: 160px; resize: none; overflow-y: auto; border: 0; background: transparent; color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); line-height: 1.55; outline: none; }
.wd-aw-composer-foot { display: flex; align-items: center; gap: var(--wd-s-2); margin-top: var(--wd-s-1); }
/* ── B2：钉住参考（面板钉住区 / 钉住按钮 / 添加参考选择器） ── */
.wd-aw-pinbox { flex: none; margin-bottom: var(--wd-s-2); padding: var(--wd-s-2); border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-aw-pinbox-head { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); }
.wd-aw-pinbox-head .wd-aw-sec-h { margin-top: 0; }
.wd-aw-pinbox .wd-aw-ref-hint { margin-top: var(--wd-s-1); line-height: 1.5; }
.wd-aw-pinlist { display: flex; flex-direction: column; gap: var(--wd-s-1); margin-top: var(--wd-s-1); }
.wd-aw-pinrow { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; }
.wd-aw-pin-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wd-text2); font-size: var(--wd-fs-pane); }
.wd-aw-ref-pin { flex: none; height: 22px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-caption); cursor: pointer; }
.wd-aw-ref-pin:hover { border-color: var(--wd-accent-ring); color: var(--wd-accent); }
.wd-aw-ref-pinmark { flex: none; padding: 0 var(--wd-s-1); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-caption); line-height: 18px; white-space: nowrap; }
.wd-aw-pinpicker-list { display: flex; flex-direction: column; gap: var(--wd-s-1); max-height: 46vh; overflow-y: auto; margin-top: var(--wd-s-2); padding: var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); }
.wd-aw-pinpick-row { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-1); border-radius: var(--wd-r-sm); cursor: pointer; font-size: var(--wd-fs-pane); }
.wd-aw-pinpick-row:hover { background: var(--wd-hover); }
.wd-aw-pinpick-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* ── B2-2：阅读申请卡片（wd-need）与续读标签 ── */
.wd-aw-readtag { display: inline-flex; align-items: center; margin-bottom: var(--wd-s-1); padding: 0 var(--wd-s-2); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-caption); line-height: 20px; }
/* 批次 3 #1：续读回答下的可展开轻状态（已按需读取哪些材料 / 只读 / 字数预算） */
.wd-aw-readstatus { margin: calc(-1 * var(--wd-s-1)) 0 var(--wd-s-2); font-size: var(--wd-fs-caption); color: var(--wd-text2); }
.wd-aw-readstatus-sum { padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); line-height: 1.6; color: var(--wd-text2); cursor: pointer; list-style: none; overflow-wrap: anywhere; }
.wd-aw-readstatus-sum::-webkit-details-marker { display: none; }
.wd-aw-readstatus-sum::before { content: '▸ '; color: var(--wd-text3); }
.wd-aw-readstatus[open] .wd-aw-readstatus-sum::before { content: '▾ '; }
.wd-aw-readstatus-sum:hover { border-color: var(--wd-border); color: var(--wd-text); }
.wd-aw-readstatus-list { margin-top: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-reads-row { display: flex; align-items: baseline; gap: var(--wd-s-2); min-width: 0; line-height: 1.6; }
.wd-aw-reads-title { flex: 1; min-width: 0; color: var(--wd-text); overflow-wrap: anywhere; }
.wd-aw-reads-meta { flex: none; color: var(--wd-text3); font-size: var(--wd-fs-micro); white-space: nowrap; }
.wd-aw-need { margin-top: var(--wd-s-2); padding: var(--wd-s-2); border: 1px solid var(--wd-accent-ring); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-aw-need.is-done, .wd-aw-need.is-dismissed { border-color: var(--wd-border-soft); background: var(--wd-bg1); }
.wd-aw-need-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-aw-need-t { color: var(--wd-text); font-size: var(--wd-fs-pane); font-weight: 650; }
.wd-aw-need-state { color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-aw-need-q { margin-top: var(--wd-s-1); color: var(--wd-text2); font-size: var(--wd-fs-caption); line-height: 1.5; }
.wd-aw-need-list { display: flex; flex-direction: column; gap: var(--wd-s-1); margin-top: var(--wd-s-2); }
.wd-aw-need-row { display: flex; align-items: center; gap: var(--wd-s-2); min-width: 0; }
.wd-aw-need-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wd-text2); font-size: var(--wd-fs-pane); }
.wd-aw-need-actions { display: flex; align-items: center; gap: var(--wd-s-2); margin-top: var(--wd-s-2); }
/* ── B3：素材 →「对话」页签（列表 / 详情 / 逐条编辑） ── */
.wd-chat-row { position: relative; }
.wd-chat-row.is-pinned .wd-chat-row-title { color: var(--wd-text); }
.wd-chat-row-acts { display: flex; align-items: center; gap: var(--wd-s-1); margin-top: var(--wd-s-1); opacity: 0; transition: opacity var(--wd-t); }
.wd-chat-row:hover .wd-chat-row-acts, .wd-chat-row.active .wd-chat-row-acts, .wd-chat-row:focus-within .wd-chat-row-acts { opacity: 1; }
.wd-chat-act { color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-chat-act:hover { color: var(--wd-accent); }
.wd-chats-banner { margin: var(--wd-s-2) 0 0; padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-warn); border-radius: var(--wd-r-sm); background: var(--wd-warn-soft); color: var(--wd-text2); font-size: var(--wd-fs-caption); line-height: 1.5; }
.wd-chats-detail { display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
.wd-chats-detail-head { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); flex: none; }
.wd-chats-detail-title-row { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: nowrap; }
.wd-chats-title-input { flex: 1; min-width: 120px; font-size: var(--wd-fs-pane); font-weight: 600; }
.wd-chats-detail-meta { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: wrap; color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-chats-arts-toggle { color: var(--wd-text2); font-size: var(--wd-fs-caption); white-space: nowrap; }
.wd-chats-arts-toggle:hover { color: var(--wd-accent); }
.wd-chats-msgs { display: flex; flex-direction: column; gap: var(--wd-s-2); padding: var(--wd-s-3); overflow-y: auto; min-height: 0; flex: 1 1 60%; }
.wd-chats-msgs .wd-aw-msg { max-width: 100%; }
.wd-chats-msgs .wd-aw-msg-actions { opacity: .78; }
.wd-aw-msg-act.is-danger:hover { color: var(--wd-error); }
.wd-chats-edit { display: flex; flex-direction: column; gap: var(--wd-s-2); padding: var(--wd-s-2); border: 1px solid var(--wd-accent-ring); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-chats-edit-head { color: var(--wd-text2); font-size: var(--wd-fs-caption); font-weight: 600; }
.wd-chats-edit-input { width: 100%; min-height: 120px; resize: vertical; font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-chats-edit-actions { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-chats-arts { flex: none; max-height: 38%; overflow-y: auto; padding: var(--wd-s-2) var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg); }
.wd-chats-arts-title { margin-bottom: var(--wd-s-1); color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-chats-detail-actions { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); flex-wrap: nowrap; padding: var(--wd-s-2) var(--wd-s-3); border-top: 1px solid var(--wd-border-soft); flex: none; }
.wd-chats-detail-actions .wd-btn { height: var(--wd-ctl-h-sm); font-size: var(--wd-fs-pane); }
.wd-chats-detail-actions .grow { flex: 1; }
@media (max-width: 760px) { .wd-app.is-focus .wd-center { padding-bottom: calc(var(--wd-s-12) + var(--wd-s-6)); } }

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
.wd-flowseg { gap: 0; padding: var(--wd-s-1) var(--wd-s-3); }
.wd-flowseg-btn { position: relative; gap: var(--wd-s-2); height: 32px; padding: 0 var(--wd-s-2); border-radius: var(--wd-r-sm); }
.wd-flowseg-btn:hover { background: transparent; color: var(--wd-text); }
.wd-flowseg-btn.on { background: var(--wd-sel-bg); box-shadow: inset 0 0 0 2px var(--wd-sel-ring); color: var(--wd-accent); font-weight: 650; }
.wd-flowseg-btn.on:hover { background: var(--wd-sel-bg); }
.wd-flowseg-btn.on::after { content: none; }
.wd-flowseg-node { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 999px; border: 1.5px solid var(--wd-border); background: var(--wd-bg); color: var(--wd-text3); transition: var(--wd-t); }
.wd-flowseg-no { flex: none; color: inherit; font-size: var(--wd-fs-micro); font-weight: 650; line-height: 1; font-variant-numeric: tabular-nums; }
.wd-flowseg-btn:hover .wd-flowseg-node { border-color: var(--wd-text3); color: var(--wd-text2); }
.wd-flowseg-btn.is-done .wd-flowseg-node { border-color: var(--wd-accent); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-flowseg-btn.on .wd-flowseg-node { border-color: var(--wd-accent); background: var(--wd-accent); color: var(--wd-on-accent); box-shadow: 0 0 0 3px var(--wd-accent-soft); }
/* 当前步的编号写在实心蓝底上，必须是反白字（早期规则把它染成 accent，蓝底蓝字看不见） */
.wd-flowseg-btn.on .wd-flowseg-no, .wd-flowseg-btn.on:hover .wd-flowseg-no { color: var(--wd-on-accent); }
.wd-flowseg-btn.on:hover .wd-flowseg-node { border-color: var(--wd-accent); color: var(--wd-on-accent); }
.wd-flowseg-label { flex: none; line-height: 1; }
.wd-flowseg-link { flex: none; display: inline-block; width: 22px; height: 1.5px; margin: 0 var(--wd-s-1); border-radius: 999px; background: var(--wd-border); user-select: none; }
.wd-flowseg-link.is-done { background: color-mix(in srgb, var(--wd-accent) 32%, transparent); }

/* —— ④ 检查页 · 论证结构（确定性提炼 + 按需 AI） —— */
.wd-arg-head .wd-arg-ai { display: inline-flex; align-items: center; gap: var(--wd-s-1); flex: none; font-size: var(--wd-fs-micro); }
.wd-arg-head .wd-side-count { background: var(--wd-fill-subtle); color: var(--wd-text3); }
.wd-arg-head .wd-side-count.is-warn { background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-arg-block .wd-side-hint { line-height: 1.5; }
.wd-arg-list { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-arg-row { display: flex; flex-direction: column; gap: var(--wd-s-1); width: 100%; padding: var(--wd-s-2) var(--wd-s-2); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font: inherit; text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-arg-row:hover { background: var(--wd-hover); }
.wd-arg-row.on { background: var(--wd-accent-soft); }
.wd-arg-top { display: flex; align-items: baseline; gap: var(--wd-s-2); min-width: 0; }
.wd-arg-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text); }
.wd-arg-row.is-empty .wd-arg-title { color: var(--wd-text3); font-weight: 500; }
.wd-arg-meta { font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-arg-topic { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: var(--wd-fs-micro); line-height: 1.5; color: var(--wd-text3); overflow-wrap: anywhere; }
.wd-arg-topic.is-empty { font-style: italic; opacity: .8; }

/* —— ② 大纲右栏「材料」池的对话行（文献批注复用 ③ 的 .wd-lit-* 样式） —— */
.wd-chat-pool-row .s .wd-badge { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-chat-pool-preview { -webkit-line-clamp: 2; }
/* 静态回退（无富文本运行时）拖到规划稿上的落点高亮 */
.wd-plan-rich-host.is-material-drop { border-radius: var(--wd-r-sm); box-shadow: 0 0 0 2px var(--wd-accent-ring); background: color-mix(in srgb, var(--wd-accent) 3%, transparent); }

/* 批次 3 · 对话页签收敛：即改即存标题 / 图标星标 / 行 hover 动作 / ⋯ 菜单 */
.wd-chats-title-input { flex: 1 1 auto; min-width: 0; font-size: var(--wd-fs-ui); font-weight: 600; border-color: transparent; background: transparent; padding: var(--wd-s-1) var(--wd-s-1); height: var(--wd-ctl-h); }
.wd-chats-title-input:hover { border-color: var(--wd-border-soft); }
.wd-chats-title-input:focus { border-color: var(--wd-accent-ring); background: var(--wd-bg); }
.wd-chats-star { flex: none; width: var(--wd-ctl-h-sm); height: var(--wd-ctl-h-sm); color: var(--wd-text3); display: inline-flex; align-items: center; justify-content: center; border-radius: var(--wd-r-sm); }
.wd-chats-star:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-chats-star.is-on { color: var(--wd-accent); }
.wd-chats-more { position: relative; flex: none; }
.wd-chats-more > summary, .wd-chat-row-more > summary { list-style: none; cursor: pointer; }
.wd-chats-more > summary::-webkit-details-marker, .wd-chat-row-more > summary::-webkit-details-marker { display: none; }
.wd-chats-more-btn { width: var(--wd-ctl-h-sm); height: var(--wd-ctl-h-sm); color: var(--wd-text2); border: 1px solid var(--wd-border-soft); background: var(--wd-panel); border-radius: var(--wd-r-sm); display: inline-flex; align-items: center; justify-content: center; }
.wd-chats-more-btn:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-chats-more-menu { position: absolute; right: 0; z-index: 30; min-width: 132px; padding: var(--wd-s-1); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); background: var(--wd-panel); box-shadow: 0 8px 24px rgba(0, 0, 0, .14); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-chats-detail-actions .wd-chats-more-menu { bottom: calc(100% + 4px); }
.wd-chat-row .wd-chats-more-menu { top: calc(100% + 2px); }
.wd-chats-more-item { display: block; width: 100%; padding: var(--wd-s-1) var(--wd-s-2); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-caption); text-align: left; cursor: pointer; white-space: nowrap; }
.wd-chats-more-item:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-chats-more-item.is-danger { color: var(--wd-err); }
.wd-chats-more-item.is-danger:hover { background: var(--wd-error-soft); }
.wd-chat-row { padding-right: var(--wd-s-12); }
.wd-chat-row-preview { margin-top: var(--wd-s-1); font-size: var(--wd-fs-caption); color: var(--wd-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-chat-row-sub { margin-top: var(--wd-s-1); display: flex; align-items: center; gap: var(--wd-s-1); flex-wrap: nowrap; overflow: hidden; }
.wd-chat-row-acts { position: absolute; top: 5px; right: 5px; margin: 0; gap: var(--wd-s-1); }
.wd-chat-act { width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; border-radius: var(--wd-r-sm); color: var(--wd-text3); background: var(--wd-panel); }
.wd-chat-act:hover { background: var(--wd-hover-strong); color: var(--wd-text); }
.wd-chat-row-more { position: relative; display: inline-flex; }
.wd-chats-object-sel { flex: none; max-width: 42%; }

/* 批次 3 · 导入中心四区与素材页常驻入口 */
.wd-lib-nav { align-items: center; gap: var(--wd-s-2); }
.wd-lib-import-btn { flex: none; margin-left: auto; }
.wd-import-center { position: relative; display: flex; flex-direction: column; gap: var(--wd-s-2); border-radius: var(--wd-r-md); }
.wd-import-center.is-file-drag { outline: 2px dashed var(--wd-accent); outline-offset: 6px; }
.wd-import-dropzone { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-3); border: 1px dashed var(--wd-border); border-radius: var(--wd-r-md); background: var(--wd-panel); transition: border-color var(--wd-dur-1) var(--wd-ease), background var(--wd-dur-1) var(--wd-ease); }
.wd-import-dropzone-t { display: flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-import-dropzone-d { font-size: var(--wd-fs-caption); line-height: 1.55; color: var(--wd-text2); }
.wd-import-dropzone-hint { display: none; font-size: var(--wd-fs-caption); font-weight: 600; color: var(--wd-accent); }
.wd-import-center.is-file-drag .wd-import-dropzone { border-color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-import-center.is-file-drag .wd-import-dropzone-hint { display: block; }
.wd-import-sections { align-self: flex-start; }
.wd-import-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: var(--wd-s-2); }
.wd-import-card { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-import-card-t { display: flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-import-card-d { flex: 1; font-size: var(--wd-fs-caption); line-height: 1.55; color: var(--wd-text2); }
.wd-import-card-a { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-import-kind { flex: none; padding: var(--wd-s-1) var(--wd-s-1); border-radius: 999px; font-size: var(--wd-fs-micro); font-weight: 600; }
.wd-import-kind.is-import { background: var(--wd-accent-soft, rgba(60, 100, 160, .12)); color: var(--wd-accent); }
.wd-import-kind.is-sync { background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-import-form { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-import-form-a { display: flex; align-items: center; gap: var(--wd-s-2); }

/* 批次 4 · 表格上下文工具条 / 摘要关键词 chips 与 AI 生成弹窗 */
.wd-table-ctxbar { display: inline-flex; align-items: center; gap: var(--wd-s-1); margin-left: var(--wd-s-2); padding-left: var(--wd-s-2); border-left: 1px dashed var(--wd-border); flex: none; flex-wrap: nowrap; }
.wd-table-ctxbar[style*="none"] { display: none !important; }
.wd-table-ctx-label { font-size: var(--wd-fs-caption); color: var(--wd-text3); font-weight: 600; }
.wd-table-ctx-btn { height: 26px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-caption); line-height: 1; cursor: pointer; white-space: nowrap; }
.wd-table-ctx-btn:hover { border-color: var(--wd-accent); color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-table-ctx-btn.is-danger:hover { border-color: var(--wd-error); color: var(--wd-error); background: var(--wd-error-soft); }
.wd-table-ctx-btn:disabled { opacity: .4; cursor: default; pointer-events: none; }
.wd-meta-field-label { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-meta-ai-acts { display: inline-flex; align-items: center; gap: var(--wd-s-1); flex-wrap: wrap; }
.wd-meta-ai-btn { gap: var(--wd-s-1); }
.wd-project-abstract { width: 100%; min-height: 110px; line-height: 1.7; resize: vertical; }
.wd-kw-editor { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-kw-editor:focus-within { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-kw-chips { display: contents; }
.wd-kw-chip { display: inline-flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-1) var(--wd-s-1) var(--wd-s-2); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-caption); line-height: 1.6; }
.wd-kw-x { border: 0; background: transparent; color: inherit; cursor: pointer; font-size: var(--wd-fs-caption); line-height: 1; padding: 0 var(--wd-s-1); opacity: .7; }
.wd-kw-x:hover { opacity: 1; }
.wd-kw-empty { font-size: var(--wd-fs-caption); color: var(--wd-text3); padding-left: var(--wd-s-1); }
.wd-kw-entry { flex: 1 1 120px; min-width: 120px; border: 0 !important; box-shadow: none !important; padding: var(--wd-s-1) var(--wd-s-1) !important; height: 24px; background: transparent !important; }
.wd-meta-gen { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-meta-gen-loading { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-5); color: var(--wd-text2); font-size: var(--wd-fs-ui); }
.wd-meta-gen-err { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border-radius: var(--wd-r-sm); background: var(--wd-error-soft); color: var(--wd-error); font-size: var(--wd-fs-ui); line-height: 1.6; }
.wd-meta-gen-lead { font-size: var(--wd-fs-caption); color: var(--wd-text2); line-height: 1.6; }
.wd-meta-gen .wd-set-field { display: flex; flex-direction: column; gap: var(--wd-s-1); }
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
.wd-wc-scope { padding: 0 var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-caption); font-weight: 600; white-space: nowrap; }
.wd-wc-sub { margin-top: var(--wd-s-1); font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-wc-at { color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-wc-tools { display: flex; align-items: center; gap: var(--wd-s-2); flex: none; }
.wd-wc-proj { max-width: 240px; }
.wd-wc-proj.wd-select-sm { max-width: 240px; }
.wd-wc-loading { padding: var(--wd-s-5); font-size: var(--wd-fs-ui); color: var(--wd-text3); }
.wd-wc-empty { padding: var(--wd-s-5) var(--wd-s-3); font-size: var(--wd-fs-ui); color: var(--wd-text3); text-align: center; }
.wd-wc-scroll { overflow-x: auto; padding: var(--wd-s-1) var(--wd-s-1) var(--wd-s-1); }
.wd-wc-body { display: flex; align-items: flex-start; gap: var(--wd-s-2); min-width: max-content; }
.wd-wc-weekdays { display: grid; grid-template-rows: repeat(7, 11px); gap: var(--wd-s-1); padding-top: var(--wd-s-4); flex: none; }
.wd-wc-wd { width: 12px; font-size: var(--wd-fs-micro); line-height: 11px; color: transparent; }
.wd-wc-wd.is-shown { color: var(--wd-text3); }
.wd-wc-gridwrap { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-wc-months { display: grid; grid-template-columns: repeat(53, 11px); column-gap: var(--wd-s-1); height: 14px; }
.wd-wc-month { font-size: var(--wd-fs-micro); line-height: 14px; color: var(--wd-text3); white-space: nowrap; grid-row: 1; }
.wd-wc-grid { display: grid; grid-template-rows: repeat(7, 11px); grid-auto-flow: column; grid-auto-columns: 11px; gap: var(--wd-s-1); }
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
.wd-wc-foot { display: flex; align-items: center; justify-content: flex-end; margin-top: var(--wd-s-1); }
.wd-wc-legend { display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-wc-legend-cell { width: 11px; height: 11px; cursor: default; }
.wd-wc-legend-sep { opacity: .5; }
.wd-wc-legend-note { white-space: nowrap; }
.wd-wc-detail { margin-top: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); }
.wd-wc-detail-head { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-wc-detail-date { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-wc-detail-total { font-size: var(--wd-fs-caption); color: var(--wd-text2); }
.wd-wc-detail-list { margin-top: var(--wd-s-1); display: flex; flex-direction: column; gap: var(--wd-s-1); }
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
.wd-app[data-wd-lang="en"] [data-region="materials-pane"] .wd-mat-tabs { gap: var(--wd-s-1); margin-left: var(--wd-s-2); margin-right: var(--wd-s-2); padding: var(--wd-s-1); }
.wd-app[data-wd-lang="en"] [data-region="materials-pane"] .wd-mat-tab { gap: var(--wd-s-1); padding: 0 var(--wd-s-1); font-size: var(--wd-fs-micro); }
.wd-app[data-wd-lang="en"] [data-region="materials-pane"] .wd-mat-tab-n { min-width: 14px; padding: 0 var(--wd-s-1); }
html[lang="en"] .wd-modal,
html[lang="en"] .wd-modal button,
html[lang="en"] .wd-modal input,
html[lang="en"] .wd-modal select,
html[lang="en"] .wd-modal textarea { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif; }
/* 窄窗收紧卡片外壳：画布留白与栏距降到 8px（与 ① 素材窄窗节奏一致） */
.wd-root[data-narrow="1"] .wd-ws.write, .wd-root[data-narrow="1"] .wd-ws.body,
.wd-root[data-narrow="2"] .wd-ws.write, .wd-root[data-narrow="2"] .wd-ws.body { gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-3); }
/* 专注模式：撤掉卡片外壳，中栏回归满幅稿纸（边框 / 圆角 / 投影清零） */
.wd-app .wd-ws.write.focus, .wd-app .wd-ws.body.focus { gap: 0; padding: 0; }
.wd-app .wd-ws.write.focus > .wd-center, .wd-app .wd-ws.body.focus > .wd-body-center { border: 0; border-radius: 0; box-shadow: none; }
/* 项目总览：顶栏安静入口 + 居中纸面弹层（只读派生，独立于四段步骤条） */
.wd-ov-trigger { display: inline-flex; align-items: center; flex: none; gap: var(--wd-s-1); height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border: 1px solid transparent; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); font-weight: 500; line-height: 1; white-space: nowrap; cursor: pointer; transition: var(--wd-t); }
.wd-ov-trigger:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-ov-trigger:focus-visible { outline: none; border-color: var(--wd-accent); box-shadow: 0 0 0 3px var(--wd-accent-ring); color: var(--wd-text); }
.wd-ov-topbar-sep { flex: none; width: 1px; height: var(--wd-s-u14); margin: 0 calc(-1 * var(--wd-s-2)); background: var(--wd-border-soft); }
.wd-root[data-narrow="2"] .wd-ov-trigger { padding: 0 var(--wd-s-2); }
.wd-root[data-narrow="2"] .wd-ov-trigger-t { display: none; }
.wd-ov-modal .wd-modal-body { padding: var(--wd-s-4); }
.wd-ov { display: flex; flex-direction: column; gap: var(--wd-s-4); min-height: min(48vh, 420px); }
.wd-ov-project { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-ov-project-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); }
.wd-ov-project-title { margin: 0; font-size: var(--wd-fs-mid); font-weight: 650; line-height: 1.4; color: var(--wd-text); word-break: break-word; }
.wd-ov-project-meta { color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.6; font-variant-numeric: tabular-nums; }
.wd-ov-stages { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--wd-s-1); }
.wd-ov-stage { display: flex; flex-direction: column; align-items: flex-start; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-3); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-ov-stage:hover { background: var(--wd-hover); }
.wd-ov-stage:focus-visible { outline: none; background: var(--wd-hover); box-shadow: 0 0 0 3px var(--wd-accent-ring); }
.wd-ov-stage-top { display: flex; align-items: center; gap: var(--wd-s-1); color: var(--wd-text3); font-size: var(--wd-fs-micro); font-weight: 600; line-height: 1.4; }
.wd-ov-stage-no { font-variant-numeric: tabular-nums; opacity: .7; }
.wd-ov-stage-val { color: var(--wd-text); font-size: var(--wd-fs-ui); line-height: 1.5; font-variant-numeric: tabular-nums; }
.wd-ov-sec-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--wd-s-2); }
.wd-ov-sec-title { font-size: var(--wd-fs-title); font-weight: 600; line-height: 1.5; color: var(--wd-text); }
.wd-ov-sec-count { font-size: var(--wd-fs-pane); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-ov-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--wd-s-3); }
.wd-ov-card { display: flex; flex-direction: column; align-items: stretch; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); color: var(--wd-text); font: inherit; text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-ov-card:hover { border-color: var(--wd-accent); background: var(--wd-bg); box-shadow: var(--wd-shadow-2); transform: translateY(-1px); }
.wd-ov-card:focus-visible { outline: none; border-color: var(--wd-accent); box-shadow: 0 0 0 3px var(--wd-accent-ring); }
.wd-ov-card.on { border-color: transparent; background: var(--wd-sel-bg); box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
.wd-ov-card.on:hover { box-shadow: inset 0 0 0 2px var(--wd-sel-ring), var(--wd-shadow-2); }
.wd-ov-card-top { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-ov-card-num { font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-ov-card-state { display: inline-flex; align-items: center; gap: var(--wd-s-1); margin-left: auto; color: var(--wd-text3); font-size: var(--wd-fs-micro); line-height: 1.4; white-space: nowrap; }
.wd-ov-card-title { font-size: var(--wd-fs-lead); font-weight: 650; line-height: 1.45; color: var(--wd-text); word-break: break-word; }
.wd-ov-card-meta, .wd-ov-card-mats { font-size: var(--wd-fs-pane); line-height: 1.5; font-variant-numeric: tabular-nums; }
.wd-ov-card-meta { color: var(--wd-text2); }
.wd-ov-card-mats { color: var(--wd-text3); }
.wd-ov-card-hint { margin-top: auto; color: var(--wd-text3); font-size: var(--wd-fs-micro); line-height: 1.5; }
.wd-ov-empty { padding: var(--wd-s-6) var(--wd-s-3); border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-md); }
.wd-ov-foot-hint { margin-right: auto; color: var(--wd-text3); font-size: var(--wd-fs-pane); line-height: 1.5; }
@media (max-width: 940px) {
  .wd-ov-stages { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .wd-ov-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 760px) {
  .wd-ov-modal .wd-modal-body { padding: var(--wd-s-3); }
  .wd-ov-stages, .wd-ov-grid { grid-template-columns: minmax(0, 1fr); }
  .wd-ov-foot-hint { display: none; }
}

/* ── P0-3 修订清单（④ 检查页顶部 / 弹窗） ── */
.wd-rev-block { padding-bottom: var(--wd-s-1); }
.wd-rev-summary { color: var(--wd-text3); font-size: var(--wd-fs-micro); line-height: 1.5; font-variant-numeric: tabular-nums; }
.wd-rev-list { display: flex; flex-direction: column; }
.wd-rev-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-2) 0; border-top: 1px dashed var(--wd-border-soft); }
.wd-rev-row.is-compact { padding: var(--wd-s-1) 0; }
.wd-rev-row:first-child { border-top: 0; }
.wd-rev-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: var(--wd-s-1); padding: 0; border: 0; background: transparent; font: inherit; text-align: left; color: inherit; cursor: pointer; }
.wd-rev-main:hover .wd-rev-title { color: var(--wd-accent); }
.wd-rev-main:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 2px; border-radius: var(--wd-r-xs); }
.wd-rev-title { color: var(--wd-text); font-size: var(--wd-fs-pane); font-weight: 500; line-height: 1.45; overflow-wrap: anywhere; transition: color var(--wd-dur) var(--wd-ease); }
.wd-rev-row.is-compact .wd-rev-title { font-size: var(--wd-fs-caption); }
.wd-rev-meta { color: var(--wd-text3); font-size: var(--wd-fs-micro); line-height: 1.4; overflow-wrap: anywhere; }
.wd-rev-detail { color: var(--wd-text2); font-size: var(--wd-fs-caption); line-height: 1.55; overflow-wrap: anywhere; }
.wd-rev-quote { color: var(--wd-text3); font-size: var(--wd-fs-micro); line-height: 1.5; overflow-wrap: anywhere; }
.wd-rev-sev { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; margin-top: var(--wd-s-1); border-radius: 50%; font-size: var(--wd-fs-micro); font-weight: 700; line-height: 1; }
.wd-rev-sev.is-block { color: var(--wd-error); background: var(--wd-error-soft, var(--wd-bg2)); }
.wd-rev-sev.is-warn { color: var(--wd-warn); background: var(--wd-warn-soft, var(--wd-bg2)); }
.wd-rev-sev.is-info { color: var(--wd-text3); background: var(--wd-bg2); }
.wd-rev-right { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: var(--wd-s-1); max-width: 46%; }
.wd-rev-status-sel { height: 24px; padding: 0 var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-xs); background: var(--wd-bg1); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; }
.wd-rev-status-sel.is-ignored, .wd-rev-status-sel.is-resolved { color: var(--wd-text3); }
.wd-rev-status-sel:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-rev-stale-tag { color: var(--wd-warn); font-size: var(--wd-fs-micro); line-height: 1.35; text-align: right; }
.wd-rev-remove { font-size: var(--wd-fs-micro); }
.wd-rev-more { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-1); padding-top: var(--wd-s-1); }
.wd-rev-more-hint { color: var(--wd-text3); font-size: var(--wd-fs-micro); }
.wd-rev-modal-inner { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-rev-modal-sum { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-1); color: var(--wd-text2); font-size: var(--wd-fs-caption); font-variant-numeric: tabular-nums; }
.wd-rev-modal-sep { color: var(--wd-text3); }
.wd-rev-filters { display: flex; flex-wrap: wrap; align-items: flex-end; gap: var(--wd-s-1); padding: var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-rev-filter-field { display: flex; flex-direction: column; gap: var(--wd-s-1); color: var(--wd-text3); font-size: var(--wd-fs-micro); }
.wd-rev-filter-sel { min-width: 120px; max-width: 220px; height: 28px; font-size: var(--wd-fs-caption); }
.wd-rev-only { display: inline-flex; align-items: center; gap: var(--wd-s-1); min-height: 28px; color: var(--wd-text2); font-size: var(--wd-fs-caption); cursor: pointer; }
.wd-rev-modal-list { display: flex; flex-direction: column; max-height: 52vh; overflow-y: auto; padding-right: var(--wd-s-1); }
.wd-rev-modal-list .wd-rev-row:first-child { border-top: 1px dashed var(--wd-border-soft); }
.wd-rev-empty { padding: var(--wd-s-5) 0; }
.wd-rev-pager { display: flex; align-items: center; justify-content: center; gap: var(--wd-s-1); }

/* ── P0-3 行内体检标记与悬停卡片 ── */
.wd-lint-mark { text-decoration-line: underline; text-decoration-style: solid; text-decoration-thickness: 1px; text-underline-offset: 3px; text-decoration-color: color-mix(in srgb, var(--wd-accent) 62%, transparent); cursor: text; }
.wd-lint-mark:hover { text-decoration-color: var(--wd-accent); }
.wd-lint-pop { position: fixed; z-index: var(--wd-z-lint); width: 288px; max-width: calc(100vw - 16px); padding: var(--wd-s-1); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); background: var(--wd-panel); box-shadow: var(--wd-shadow-menu); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-lint-pop-head { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; }
.wd-lint-pop-tag { flex: none; padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-micro); line-height: 20px; }
.wd-lint-pop-match { flex: 1 1 auto; min-width: 0; color: var(--wd-text3); font-size: var(--wd-fs-micro); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-lint-pop-x { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); cursor: pointer; }
.wd-lint-pop-x:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-lint-pop-problem { color: var(--wd-text); font-size: var(--wd-fs-pane); line-height: 1.45; overflow-wrap: anywhere; }
.wd-lint-pop-suggest { color: var(--wd-text2); font-size: var(--wd-fs-micro); line-height: 1.5; overflow-wrap: anywhere; }
.wd-lint-pop-actions { display: flex; align-items: center; gap: var(--wd-s-1); padding-top: var(--wd-s-1); border-top: 1px dashed var(--wd-border-soft); }
.wd-lint-pop-btn { height: 24px; padding: 0 var(--wd-s-1); border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; }
.wd-lint-pop-btn:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-lint-pop-btn.is-primary { background: var(--wd-accent-soft); color: var(--wd-accent); font-weight: 600; }
.wd-lint-pop-btn:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }

/* ── P1-6 ③ 行内参考链接只读浮层（笔记 / 批注 / 对话） ── */
.wd-ref-peek { position: fixed; z-index: var(--wd-z-peek); display: flex; flex-direction: column; width: 352px; max-width: calc(100vw - 16px); max-height: min(64vh, 440px); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); background: var(--wd-panel); box-shadow: var(--wd-shadow-menu); color: var(--wd-text); overflow: hidden; }
.wd-ref-peek-head { flex: none; display: flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-1) var(--wd-s-1) var(--wd-s-2); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-panel); }
.wd-ref-peek-kind { flex: none; padding: 0 var(--wd-s-1); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-micro); font-weight: 600; line-height: 20px; white-space: nowrap; }
.wd-ref-peek.is-annotation .wd-ref-peek-kind { background: var(--wd-bg2); color: var(--wd-text2); }
.wd-ref-peek.is-chat .wd-ref-peek-kind { background: var(--wd-comment-soft); color: var(--wd-comment); }
.wd-ref-peek-heading { flex: 1 1 auto; min-width: 0; color: var(--wd-text3); font-size: var(--wd-fs-micro); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-ref-peek-x { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); cursor: pointer; transition: var(--wd-t); }
.wd-ref-peek-x:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-ref-peek-x:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-ref-peek-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: var(--wd-s-2); padding: var(--wd-s-2); overflow-y: auto; }
.wd-ref-peek-title { color: var(--wd-text); font-size: var(--wd-fs-ui); font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.wd-ref-peek-meta { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1); min-width: 0; color: var(--wd-text3); font-size: var(--wd-fs-caption); line-height: 1.4; }
.wd-ref-peek-pill, .wd-ref-peek-page { flex: none; padding: 0 var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg1); color: var(--wd-text2); font-size: var(--wd-fs-micro); line-height: 19px; white-space: nowrap; }
.wd-ref-peek-page { border-color: var(--wd-accent-ring); color: var(--wd-accent); background: var(--wd-accent-soft); font-variant-numeric: tabular-nums; }
.wd-ref-peek-meta-t { min-width: 0; overflow-wrap: anywhere; }
.wd-ref-peek-sec { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-ref-peek-k { color: var(--wd-text3); font-size: var(--wd-fs-caption); line-height: 1.3; }
.wd-ref-peek-quote { padding: var(--wd-s-2) var(--wd-s-2); border-left: 2px solid var(--wd-accent-ring); border-radius: 0 var(--wd-r-sm) var(--wd-r-sm) 0; background: var(--wd-bg1); color: var(--wd-text); font-size: var(--wd-fs-pane); line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; }
.wd-ref-peek-text { color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; }
.wd-ref-peek-cite { padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); color: var(--wd-text); font-size: var(--wd-fs-pane); line-height: 1.55; overflow-wrap: anywhere; }
.wd-ref-peek-hint { color: var(--wd-text3); font-size: var(--wd-fs-caption); line-height: 1.45; }
.wd-ref-peek-foot { flex: none; display: flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); background: var(--wd-panel); }
.wd-ref-peek-foot .wd-btn { flex: none; }
/* 文献夹注浮层：与笔记 / 批注 / 对话浮层同壳，信息按「夹注 → 文献信息」两段排；合引逐篇列出可单点 */
.wd-ref-peek.is-citation .wd-ref-peek-kind { background: var(--wd-bg2); color: var(--wd-text2); }
.wd-ref-peek-refrows { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-ref-peek-refrow { display: flex; align-items: baseline; gap: var(--wd-s-2); font-size: var(--wd-fs-pane); line-height: 1.5; }
.wd-ref-peek-refk { flex: none; width: 48px; color: var(--wd-text3); font-size: var(--wd-fs-caption); }
.wd-ref-peek-refv { flex: 1 1 auto; min-width: 0; color: var(--wd-text); overflow-wrap: anywhere; }
.wd-ddrawer-body .wd-ref-peek-refk { width: 72px; white-space: nowrap; }
.wd-ref-peek-citelist { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-ref-peek-citerow { display: flex; flex-direction: column; align-items: flex-start; gap: var(--wd-s-1); width: 100%; padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); color: var(--wd-text); text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-ref-peek-citerow:hover { border-color: var(--wd-border); background: var(--wd-hover); }
.wd-ref-peek-citerow:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-ref-peek-citerow-t { width: 100%; font-size: var(--wd-fs-pane); line-height: 1.45; overflow-wrap: anywhere; }
.wd-ref-peek-citerow-m { width: 100%; color: var(--wd-text3); font-size: var(--wd-fs-caption); line-height: 1.4; overflow-wrap: anywhere; }

/* ── 版本对比 2.0（16b）：词级/行级、并排、差异章导航、按章/按段恢复 ── */
.wd-vcmp { display: flex; flex-direction: column; height: min(70vh, 660px); min-height: 360px; min-width: 0; }
.wd-vcmp-wrap { display: flex; flex-direction: column; min-height: 0; height: 100%; min-width: 0; }
.wd-vcmp-bar { flex: none; display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); flex-wrap: wrap; padding-bottom: var(--wd-s-2); }
.wd-vcmp-pick { display: flex; align-items: center; gap: var(--wd-s-2); min-width: 0; flex: 1 1 420px; }
.wd-vcmp-picklabel { flex: none; font-size: var(--wd-fs-caption); color: var(--wd-text3); white-space: nowrap; }
.wd-vcmp-arrow { flex: none; color: var(--wd-text3); font-size: var(--wd-fs-pane); }
.wd-vcmp-sel { flex: 1 1 0; min-width: 0; max-width: 250px; height: 30px; font-size: var(--wd-fs-pane); }
.wd-vcmp-tools { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-vcmp-seg { background: var(--wd-bg2); border-radius: var(--wd-r-sm); }
.wd-vcmp-seg .wd-seg-btn { height: 26px; padding: 0 var(--wd-s-2); font-size: var(--wd-fs-pane); }
.wd-vcmp-notes { flex: none; display: flex; flex-direction: column; gap: var(--wd-s-1); margin-bottom: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); font-size: var(--wd-fs-caption); line-height: 1.5; color: var(--wd-text2); overflow-wrap: anywhere; }
.wd-vcmp-note b { font-weight: 600; color: var(--wd-text3); margin-right: var(--wd-s-1); }
.wd-vcmp-body { flex: 1; min-height: 0; display: flex; gap: var(--wd-s-2); }
.wd-vcmp-nav { flex: none; width: 188px; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--wd-s-1); padding-right: var(--wd-s-2); border-right: 1px solid var(--wd-border-soft); }
.wd-vcmp-navtitle { padding: var(--wd-s-1) var(--wd-s-2); font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-vcmp-navitem { flex: none; display: flex; flex-direction: column; gap: var(--wd-s-1); width: 100%; padding: var(--wd-s-2) var(--wd-s-2); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-vcmp-navitem:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-vcmp-navitem.active { background: var(--wd-sel-bg); color: var(--wd-text); box-shadow: inset 0 0 0 1px var(--wd-accent-ring); }
.wd-vcmp-navname { min-width: 0; font-size: var(--wd-fs-pane); line-height: 1.4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-vcmp-navmeta { display: flex; align-items: center; gap: var(--wd-s-1); flex-wrap: wrap; font-size: var(--wd-fs-micro); }
.wd-vcmp-main { flex: 1 1 0; min-width: 0; min-height: 0; overflow-y: auto; padding-left: var(--wd-s-2); scroll-padding-top: var(--wd-s-3); }
.wd-vcmp-ch { padding: var(--wd-s-2) 0; border-bottom: 1px solid var(--wd-border-soft); }
.wd-vcmp-ch:last-child { border-bottom: 0; }
.wd-vcmp-chhead { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); flex-wrap: wrap; margin-bottom: var(--wd-s-2); }
.wd-vcmp-chtitle { display: flex; align-items: center; gap: var(--wd-s-1); flex-wrap: wrap; min-width: 0; }
.wd-vcmp-chtitle h4 { margin: 0; font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); line-height: 1.4; overflow-wrap: anywhere; }
.wd-vcmp-chacts { display: flex; align-items: center; gap: var(--wd-s-1); flex-wrap: wrap; }
.wd-vcmp-meta, .wd-vcmp-sameline, .wd-vcmp-linehint { margin-bottom: var(--wd-s-2); font-size: var(--wd-fs-caption); line-height: 1.5; color: var(--wd-text3); }
.wd-vcmp-tag { display: inline-flex; align-items: center; height: 18px; padding: 0 var(--wd-s-1); border-radius: 999px; font-size: var(--wd-fs-micro); line-height: 1; white-space: nowrap; }
.wd-vcmp-tag.add { background: var(--wd-ok-soft); color: var(--wd-ok); }
.wd-vcmp-tag.del { background: var(--wd-error-soft); color: var(--wd-error); }
.wd-vcmp-stat { font-size: var(--wd-fs-micro); font-variant-numeric: tabular-nums; white-space: nowrap; }
.wd-vcmp-stat.add { color: var(--wd-ok); }
.wd-vcmp-stat.del { color: var(--wd-error); }
.wd-vcmp-rows { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-vcmp-row { display: flex; flex-direction: column; gap: var(--wd-s-1); min-width: 0; }
.wd-vcmp-cell { position: relative; min-width: 0; padding: var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-sm); }
.wd-vcmp-cell.empty { display: none; }
.wd-vcmp-cell.has-restore { padding-top: var(--wd-s-5); }
.wd-vcmp-row.del .wd-vcmp-cell.old, .wd-vcmp-row.change .wd-vcmp-cell.old { background: color-mix(in srgb, var(--wd-error) 7%, transparent); }
.wd-vcmp-row.add .wd-vcmp-cell.new, .wd-vcmp-row.change .wd-vcmp-cell.new { background: color-mix(in srgb, var(--wd-ok) 8%, transparent); }
.wd-vcmp-row.same .wd-vcmp-cell { padding-top: var(--wd-s-1); padding-bottom: var(--wd-s-1); background: transparent; }
.wd-vcmp-row.same .wd-vcmp-text { color: var(--wd-text3); }
.wd-vcmp-text { white-space: pre-wrap; overflow-wrap: anywhere; font-size: var(--wd-fs-pane); line-height: 1.7; color: var(--wd-text); }
.wd-vcmp-del { background: color-mix(in srgb, var(--wd-error) 20%, transparent); color: inherit; text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--wd-error) 55%, transparent); border-radius: var(--wd-r-xs); }
.wd-vcmp-add { background: var(--wd-diff-add-bg); color: inherit; text-decoration: none; border-radius: var(--wd-r-xs); }
.wd-vcmp-linetext { font-variant-numeric: tabular-nums; font-size: var(--wd-fs-caption); line-height: 1.6; }
.wd-vcmp-linetext.line-del { background: color-mix(in srgb, var(--wd-error) 12%, transparent); }
.wd-vcmp-linetext.line-add { background: color-mix(in srgb, var(--wd-ok) 13%, transparent); }
.wd-vcmp-restore { position: absolute; top: var(--wd-s-u3); right: var(--wd-s-u5); height: 22px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-xs); background: var(--wd-panel); color: var(--wd-text2); font-size: var(--wd-fs-micro); line-height: 1; cursor: pointer; opacity: .82; transition: var(--wd-t); }
.wd-vcmp-restore:hover { border-color: var(--wd-accent-ring); color: var(--wd-accent); opacity: 1; }
.wd-vcmp-colheads { position: sticky; top: 0; z-index: 2; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--wd-s-2); padding: var(--wd-s-1) 0; background: var(--wd-bg); border-bottom: 1px solid var(--wd-border-soft); }
.wd-vcmp-colhead { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; padding: 0 var(--wd-s-2); font-size: var(--wd-fs-caption); color: var(--wd-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-vcmp-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; }
.wd-vcmp-dot.old { background: var(--wd-error); }
.wd-vcmp-dot.new { background: var(--wd-ok); }
.wd-vcmp.is-side .wd-vcmp-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--wd-s-2); align-items: start; }
.wd-vcmp.is-side .wd-vcmp-cell.empty { display: block; background: transparent; }
.wd-vcmp.is-side .wd-vcmp-row.same .wd-vcmp-cell.new { padding-top: var(--wd-s-1); padding-bottom: var(--wd-s-1); }
.wd-vcmp-state { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--wd-s-2); min-height: 200px; color: var(--wd-text3); font-size: var(--wd-fs-pane); text-align: center; }
.wd-vcmp-state.err { color: var(--wd-error); }
.wd-vcmp-state-sub { font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-vcmp-metaform .wd-form-hint { margin-top: var(--wd-s-2); font-size: var(--wd-fs-caption); line-height: 1.5; color: var(--wd-text3); }
.wd-vhist-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.wd-vhist-name:hover { color: var(--wd-accent); }
.wd-vhist-name:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 2px; }
.wd-vhist-edit { flex: none; width: 22px; height: 22px; opacity: .5; }
.wd-listitem:hover .wd-vhist-edit, .wd-vhist-edit:focus-visible { opacity: 1; }
.wd-vhist-note { margin-top: var(--wd-s-1); font-size: var(--wd-fs-micro); line-height: 1.45; color: var(--wd-text3); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-root[data-narrow="2"] .wd-vcmp { height: min(76vh, 620px); }
.wd-root[data-narrow="2"] .wd-vcmp-body { flex-direction: column; }
.wd-root[data-narrow="2"] .wd-vcmp-nav { width: auto; max-height: 104px; flex-direction: row; flex-wrap: wrap; border-right: 0; border-bottom: 1px solid var(--wd-border-soft); padding: 0 0 var(--wd-s-1); }
.wd-root[data-narrow="2"] .wd-vcmp-navtitle { display: none; }
.wd-root[data-narrow="2"] .wd-vcmp-navitem { width: auto; max-width: 160px; flex-direction: row; align-items: center; }
.wd-root[data-narrow="2"] .wd-vcmp-main { padding-left: 0; padding-top: var(--wd-s-2); }
.wd-root[data-narrow="2"] .wd-vcmp.is-side .wd-vcmp-row { grid-template-columns: minmax(0, 1fr); }
.wd-root[data-narrow="2"] .wd-vcmp-colheads { display: none; }
/* ── P1：AI 助手工作区（共享写作台顶栏 + 三栏：左对话列表 / 中对话纸面 / 右来源列表） ── */
.wd-app.is-aw-studio { background: var(--wd-canvas); }
.wd-aw-st { --wd-aw-st-left-w: 256px; --wd-aw-st-right-w: 332px; --wd-aw-st-read-w: 672px; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; color: var(--wd-text); }
.wd-aw-st-midtools .wd-aw-st-model-select { flex: 0 1 160px; min-width: 96px; max-width: 170px; height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border-color: var(--wd-border-soft); font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-aw-st-narrowbar { flex: none; display: flex; justify-content: center; padding: var(--wd-s-2) var(--wd-s-2) 0; }
.wd-aw-st-narrowseg { display: inline-flex; gap: var(--wd-s-1); padding: var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-aw-st-narrowbtn { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-3); border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); font-size: var(--wd-fs-pane); cursor: pointer; }
.wd-aw-st-narrowbtn.is-on { background: var(--wd-bg); color: var(--wd-text); box-shadow: var(--wd-shadow-seg); }
.wd-aw-st-body { position: relative; flex: 1 1 auto; min-height: 0; display: flex; align-items: stretch; padding: var(--wd-s-3); }
/* 左右栏与中栏之间留 --wd-s-u10（10px）栏距；收起时栏宽 / 外距 / 透明度一起过渡到 0，栏间 10px 随之让给中栏 */
.wd-aw-st-left, .wd-aw-st-right { min-height: 0; min-width: 0; flex: 0 0 auto; display: flex; flex-direction: column; background: var(--wd-bg); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); overflow: hidden; transition: flex-basis var(--wd-dur) var(--wd-ease), width var(--wd-dur) var(--wd-ease), margin var(--wd-dur) var(--wd-ease), opacity var(--wd-dur) var(--wd-ease), border-width var(--wd-dur) var(--wd-ease), border-color var(--wd-dur) var(--wd-ease); }
.wd-aw-st-left { flex-basis: var(--wd-aw-st-left-w); width: var(--wd-aw-st-left-w); margin-right: var(--wd-s-1); }
.wd-aw-st-right { flex-basis: var(--wd-aw-st-right-w); width: var(--wd-aw-st-right-w); margin-left: var(--wd-s-1); }
.wd-aw-st-mid { flex: 1 1 0; margin: 0 var(--wd-s-1); transition: margin var(--wd-dur) var(--wd-ease); }
.wd-aw-st.is-left-off .wd-aw-st-left { flex-basis: 0; width: 0; margin-right: 0; border-width: 0; opacity: 0; pointer-events: none; }
.wd-aw-st.is-left-off .wd-aw-st-mid { margin-left: 0; }
.wd-aw-st.is-right-off .wd-aw-st-right { flex-basis: 0; width: 0; margin-left: 0; border-width: 0; opacity: 0; pointer-events: none; }
.wd-aw-st.is-right-off .wd-aw-st-mid { margin-right: 0; }
/* 边界把手：与 ② 大纲 / ④ 全稿同一枚 .wd-pane-edge；开时骑在栏间 10px 栏距中线上，收起后贴工作区边缘（同 .wd-ws > .wd-pane-edge 的 4px） */
.wd-aw-st-edge { transition: left var(--wd-dur) var(--wd-ease), right var(--wd-dur) var(--wd-ease), opacity var(--wd-dur) var(--wd-ease), color var(--wd-dur) var(--wd-ease), background-color var(--wd-dur) var(--wd-ease), border-color var(--wd-dur) var(--wd-ease); }
.wd-aw-st-body > .wd-pane-edge.is-left { left: calc(var(--wd-aw-st-left-w) + var(--wd-s-u5)); }
.wd-aw-st-body > .wd-pane-edge.is-right { right: calc(var(--wd-aw-st-right-w) + var(--wd-s-u5)); }
.wd-aw-st.is-left-off .wd-aw-st-body > .wd-pane-edge.is-left { left: var(--wd-s-1); }
.wd-aw-st.is-right-off .wd-aw-st-body > .wd-pane-edge.is-right { right: var(--wd-s-1); }
/* 整条栏缝拖拽热区：从顶到底覆盖栏间 20px 留白的中线，强调线视觉与四步骤共用 01a「可拖栏缝统一视觉」 */
.wd-aw-st-split { position: absolute; top: 0; bottom: 0; width: var(--wd-s-4); z-index: 6; cursor: col-resize; touch-action: none; }
.wd-aw-st-split.is-left { left: calc(var(--wd-aw-st-left-w) + var(--wd-s-3) + var(--wd-s-u5)); margin-left: calc(-1 * var(--wd-s-2)); }
.wd-aw-st-split.is-right { right: calc(var(--wd-aw-st-right-w) + var(--wd-s-3) + var(--wd-s-u5)); margin-right: calc(-1 * var(--wd-s-2)); }
.wd-aw-st.is-left-off .wd-aw-st-split.is-left, .wd-aw-st.is-right-off .wd-aw-st-split.is-right { display: none; }
/* 窄窗：单栏（顶条分段切换），唯一一栏撑满、不留栏距 */
.wd-aw-st.is-narrow .wd-aw-st-body { padding: var(--wd-s-2); }
.wd-aw-st.is-narrow .wd-aw-st-left, .wd-aw-st.is-narrow .wd-aw-st-right, .wd-aw-st.is-narrow .wd-aw-st-mid { flex: 1 1 auto; width: auto; margin: 0; transition: none; }
.wd-aw-st.is-narrow .wd-aw-st-midhead { flex-wrap: wrap; }
.wd-aw-st.is-narrow .wd-aw-kicker { display: none; }
.wd-aw-st.is-narrow .wd-aw-st-model-select { max-width: 110px; min-width: 0; }
.wd-aw-st.is-narrow .wd-aw-st-composer { width: calc(100% - var(--wd-s-4) * 2); }
.wd-aw-st-lefthead { flex: none; display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); }
.wd-aw-st-lefttitle { display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-title); font-weight: 600; color: var(--wd-text); }
.wd-aw-st-new { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); }
.wd-aw-st-new:hover { border-color: var(--wd-accent-ring); background: var(--wd-sel-bg); color: var(--wd-accent); }
.wd-aw-st-count { font-size: var(--wd-fs-micro); font-weight: 400; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-aw-st-search { flex: none; margin: 0 var(--wd-s-3) var(--wd-s-2); width: auto; }
.wd-aw-st-sesslist { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 var(--wd-s-2) var(--wd-s-2); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-st-sess { display: flex; align-items: stretch; gap: var(--wd-s-1); border: 1px solid transparent; border-radius: var(--wd-r-sm); transition: var(--wd-t); }
.wd-aw-st-sess:hover { background: var(--wd-hover); }
.wd-aw-st-sess.is-on { background: var(--wd-sel-bg); border-color: transparent; box-shadow: inset 0 0 0 1px var(--wd-sel-ring); }
.wd-aw-st-sess-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2); border: 0; background: transparent; color: inherit; text-align: left; cursor: pointer; }
.wd-aw-st-sess-title { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-ui); color: var(--wd-text); }
.wd-aw-st-sess-meta { font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-aw-st-sess-more { flex: none; align-self: center; width: 24px; height: 24px; opacity: .5; }
.wd-aw-st-sess:hover .wd-aw-st-sess-more, .wd-aw-st-sess-more:focus-visible { opacity: 1; }
.wd-aw-st-mid { min-height: 0; min-width: 0; display: flex; flex-direction: column; background: var(--wd-bg); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); overflow: hidden; box-shadow: var(--wd-shadow-paper); }
.wd-aw-st-midhead { flex: none; display: flex; align-items: center; justify-content: space-between; flex-wrap: nowrap; gap: var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-4); border-bottom: 1px solid var(--wd-border-soft); }
.wd-aw-st-midtitle { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-title); font-weight: 600; color: var(--wd-text); }
.wd-aw-st-midtools { flex: 0 1 auto; display: flex; align-items: center; justify-content: flex-end; gap: var(--wd-s-1); min-width: 0; }
.wd-aw-st-midtools .wd-aw-object-select { max-width: 200px; }
.wd-aw-st-midtools .wd-aw-kicker, .wd-aw-st-midtools .wd-aw-ctx-off { white-space: nowrap; }
.wd-aw-st-list { padding: var(--wd-s-4) max(var(--wd-s-6), calc((100% - var(--wd-aw-st-read-w)) / 2)) var(--wd-s-6); gap: var(--wd-s-4); background: var(--wd-bg); }
.wd-aw-st-list > * { width: 100%; max-width: var(--wd-aw-st-read-w); margin-left: 0; margin-right: 0; }
.wd-aw-st-list > .wd-aw-empty { max-width: var(--wd-aw-st-read-w); }
/* 用户上滚看历史时的「跳到最新」：贴在列表底边、不占布局高度，点一下回到正在生成的那一行 */
.wd-aw-st-jump { display: none; position: sticky; bottom: var(--wd-s-2); align-self: center; width: auto; max-width: none; margin-top: calc(-1 * var(--wd-ctl-h-sm)); z-index: 1; height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg); color: var(--wd-accent); font: inherit; font-size: var(--wd-fs-caption); cursor: pointer; box-shadow: var(--wd-shadow-paper); }
.wd-aw-st-jump.is-on { display: inline-flex; align-items: center; }
.wd-aw-st-jump:hover { border-color: var(--wd-accent-ring); background: var(--wd-sel-bg); }
.wd-aw-st .wd-aw-msg.is-user { align-self: flex-end; width: fit-content; max-width: 78%; margin-left: auto; margin-right: 0; padding: var(--wd-s-2) var(--wd-s-3); border-radius: var(--wd-r-md) var(--wd-r-md) var(--wd-r-sm) var(--wd-r-md); background: var(--wd-bg1); font-size: var(--wd-fs-ui); line-height: 1.6; }
.wd-aw-st .wd-aw-msg.is-assistant { border-left: 0; padding: 0; background: transparent; font-size: var(--wd-fs-ui); line-height: 1.7; }
.wd-aw-st .wd-aw-msg.is-assistant .wd-aw-text { font-size: var(--wd-fs-ui); line-height: 1.7; }
.wd-aw-st-welcome { max-width: 440px; margin: auto; }
.wd-aw-st-welcome .wd-aw-empty-t { display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-lead); font-weight: 700; }
.wd-aw-st-welcome .wd-aw-empty-s { color: var(--wd-text2); line-height: 1.7; }
.wd-aw-st .wd-aw-trace { border-color: transparent; background: var(--wd-bg1); }
.wd-aw-st .wd-aw-trace[open] { border-color: var(--wd-border-soft); }
.wd-aw-st .wd-aw-trace.is-live { border-color: var(--wd-accent-ring); }
.wd-aw-st-composer { flex: none; width: min(calc(100% - var(--wd-s-4) * 2), var(--wd-aw-st-read-w)); margin: var(--wd-s-2) auto var(--wd-s-4); padding: var(--wd-s-3) var(--wd-s-3) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); background: var(--wd-bg); box-shadow: var(--wd-shadow-paper); transition: var(--wd-t); }
.wd-aw-st-composer:focus-within { border-color: var(--wd-accent-ring); box-shadow: var(--wd-shadow-paper), 0 0 0 2px var(--wd-accent-soft); }
.wd-aw-st-composer .wd-aw-input { min-height: 44px; max-height: 160px; resize: none; overflow-y: auto; font-size: var(--wd-fs-ui); line-height: 1.55; }
.wd-aw-st-composer .wd-aw-input::placeholder { color: var(--wd-text3); }
.wd-aw-st-composer .wd-aw-send { height: var(--wd-ctl-h); min-width: 60px; padding: 0 var(--wd-s-3); border-radius: var(--wd-r-sm); }
.wd-aw-st-composer-foot { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--wd-s-1); margin-top: var(--wd-s-1); }
.wd-aw-st-composer-left, .wd-aw-st-composer-right { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1); min-width: 0; }
.wd-aw-st-composer-left { flex: 1 1 auto; }
.wd-aw-st-composer-right { flex: none; margin-left: auto; }
.wd-aw-st-addbtn { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-caption); line-height: 1; white-space: nowrap; cursor: pointer; transition: var(--wd-t); }
.wd-aw-st-addbtn:hover { border-color: var(--wd-accent-ring); background: var(--wd-sel-bg); color: var(--wd-accent); }
.wd-aw-st-addbtn:focus-visible, .wd-aw-scope-chip:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-aw-scope-chip { display: inline-flex; align-items: center; gap: var(--wd-s-1); max-width: 240px; height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); font-size: var(--wd-fs-micro); cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: var(--wd-t); }
.wd-aw-scope-chip:hover { border-color: var(--wd-accent-ring); color: var(--wd-accent); }
.wd-aw-stop { border-color: var(--wd-border); color: var(--wd-text2); }
.wd-aw-led { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: var(--wd-s-2); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-led-sec { border-radius: var(--wd-r-sm); }
.wd-aw-led-sec + .wd-aw-led-sec { border-top: 1px solid var(--wd-border-soft); }
.wd-aw-led-sec-h { width: 100%; display: flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2); border: 0; background: transparent; color: var(--wd-text); font-size: var(--wd-fs-ui); font-weight: 600; text-align: left; cursor: default; }
.wd-aw-led-sec-h[data-aw-led-toggle="receipt"], .wd-aw-led-sec-h[data-aw-led-toggle="history"], .wd-aw-led-sec-h[data-aw-led-toggle="conventions"] { cursor: pointer; }
.wd-aw-led-sec-t { flex: none; }
.wd-aw-led-sec-n { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-micro); font-weight: 400; color: var(--wd-text3); }
.wd-aw-led-sec-caret { flex: none; color: var(--wd-text3); font-size: var(--wd-fs-micro); }
.wd-aw-led-sec-body { padding: 0 var(--wd-s-2) var(--wd-s-3); display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-aw-led-row { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); }
.wd-aw-led-meta { font-size: var(--wd-fs-caption); color: var(--wd-text2); font-variant-numeric: tabular-nums; }
.wd-aw-led-hint { font-size: var(--wd-fs-micro); line-height: 1.55; color: var(--wd-text3); }
.wd-aw-scope-head { gap: var(--wd-s-1); }
.wd-aw-scope-addbtn { flex: none; display: inline-flex; align-items: center; justify-content: center; height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-accent); font: inherit; font-size: var(--wd-fs-micro); font-weight: 600; line-height: 1; white-space: nowrap; cursor: pointer; transition: var(--wd-t); }
.wd-aw-scope-addbtn:hover { border-color: var(--wd-accent-ring); background: var(--wd-sel-bg); }
.wd-aw-scope-addbtn:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-aw-scope-sec { gap: var(--wd-s-3); }
.wd-aw-scope-empty { display: flex; flex-direction: column; align-items: flex-start; gap: var(--wd-s-1); padding: var(--wd-s-3); border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-aw-scope-empty-t { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-aw-scope-empty-s { font-size: var(--wd-fs-micro); line-height: 1.55; color: var(--wd-text3); }
.wd-aw-scope-quick { align-self: flex-start; padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-accent-ring); border-radius: var(--wd-r-sm); background: var(--wd-sel-bg); color: var(--wd-accent); font: inherit; font-size: var(--wd-fs-caption); font-weight: 600; cursor: pointer; transition: var(--wd-t); }
.wd-aw-scope-quick:hover { border-color: var(--wd-accent); }
.wd-aw-scope-group { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-scope-grouphead { display: flex; align-items: baseline; gap: var(--wd-s-1); padding: 0 var(--wd-s-2); }
.wd-aw-scope-gname { font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-text2); }
.wd-aw-scope-gn { margin-left: var(--wd-s-1); font-weight: 400; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-aw-scope-ghint { margin-left: auto; font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-aw-scope-list { display: flex; flex-direction: column; gap: 0; }
.wd-aw-scope-row { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2); border: 0; border-radius: var(--wd-r-sm); background: transparent; transition: var(--wd-t); }
.wd-aw-scope-row + .wd-aw-scope-row { border-top: 1px solid var(--wd-border-soft); border-radius: 0; }
.wd-aw-scope-row:hover, .wd-aw-scope-row:focus-within { background: var(--wd-hover); }
.wd-aw-scope-row.is-warn { background: var(--wd-warn-soft, var(--wd-bg2)); }
.wd-aw-scope-rowtop { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; }
.wd-aw-scope-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-pane); color: var(--wd-text); }
.wd-aw-scope-x { flex: none; width: 20px; height: 20px; padding: 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-ui); line-height: 1; cursor: pointer; transition: var(--wd-t); }
.wd-aw-scope-x:hover { background: var(--wd-bg2); color: var(--wd-error); }
.wd-aw-scope-x:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-aw-scope-rowfoot { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; }
.wd-aw-scope-rowloc { flex: 1 1 auto; min-width: 0; display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-aw-scope-itemloc { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-scope-rowsub { flex: 1 1 auto; min-width: 0; font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-aw-scope-rowacts { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); margin-left: auto; }
.wd-aw-scope-linkbtn { flex: none; padding: 0; border: 0; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-tiny); line-height: 1.5; white-space: nowrap; cursor: pointer; }
.wd-aw-scope-linkbtn:hover { color: var(--wd-accent); text-decoration: underline; }
.wd-aw-scope-actbtn { flex: none; height: 22px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-tiny); white-space: nowrap; cursor: pointer; transition: var(--wd-t); }
.wd-aw-scope-actbtn:hover { border-color: var(--wd-accent-ring); background: var(--wd-sel-bg); color: var(--wd-accent); }
.wd-aw-scope-optrow { padding: var(--wd-s-1) var(--wd-s-2) 0; border-top: 1px solid var(--wd-border-soft); }
.wd-aw-scope-sub { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1); }
.wd-aw-scope-sublabel { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-aw-scope-bound { display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text2); cursor: pointer; }
.wd-aw-scope-bound.is-off { opacity: .6; cursor: default; }
.wd-aw-rolebtn { height: 22px; padding: 0 var(--wd-s-2); border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); font-size: var(--wd-fs-micro); cursor: pointer; }
.wd-aw-rolebtn.is-on { background: var(--wd-sel-bg); color: var(--wd-accent); }
.wd-aw-budget { height: 4px; border-radius: 999px; background: var(--wd-bg2); overflow: hidden; }
.wd-aw-budget-fill { display: block; height: 100%; background: var(--wd-accent); border-radius: 999px; }
.wd-aw-budget.is-warn .wd-aw-budget-fill { background: var(--wd-warn); }
.wd-aw-ctx-head { flex: none; display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg2); }
.wd-aw-ctx-head-top { display: flex; align-items: center; gap: var(--wd-s-1); }
.wd-aw-ctx-title-wrap { flex: 1 1 auto; min-width: 0; display: flex; align-items: baseline; gap: var(--wd-s-1); }
.wd-aw-ctx-title { flex: none; font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-aw-ctx-count { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-aw-ctx-gate { display: flex; align-items: center; gap: var(--wd-s-1); margin: 0; font-size: var(--wd-fs-caption); color: var(--wd-text); cursor: pointer; }
.wd-aw-ctx-gate.is-off { cursor: default; color: var(--wd-text2); }
.wd-aw-ctx-gate input { flex: none; margin: 0; accent-color: var(--wd-accent); }
.wd-aw-ctx-gate-label { flex: none; font-weight: 600; }
.wd-aw-ctx-gate-hint { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-tiny); color: var(--wd-text3); text-align: right; font-weight: 400; }
.wd-aw-ctx-budget { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-ctx-budget-main { font-size: var(--wd-fs-micro); line-height: 1.45; color: var(--wd-text); font-variant-numeric: tabular-nums; }
.wd-aw-ctx-budget-sub { font-size: var(--wd-fs-tiny); line-height: 1.45; color: var(--wd-text3); }
.wd-aw-ctx-limits { font-size: var(--wd-fs-tiny); line-height: 1.45; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-aw-ctx-anomalies { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-ctx-anomaly { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2); border-radius: var(--wd-r-xs); background: var(--wd-warn-soft, var(--wd-bg1)); color: var(--wd-warn, var(--wd-text2)); font-size: var(--wd-fs-tiny); line-height: 1.45; }
.wd-aw-ctx-anomaly > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.wd-aw-qbadge { flex: none; display: inline-flex; align-items: center; padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); font-size: var(--wd-fs-tiny); line-height: 1.5; white-space: nowrap; }
.wd-aw-qbadge.is-ocr { background: var(--wd-warn-soft, var(--wd-bg2)); color: var(--wd-warn, var(--wd-text2)); }
.wd-aw-qbadge.is-dup { background: var(--wd-bg2); color: var(--wd-text3); border: 1px solid var(--wd-border-soft); }
.wd-aw-locchips { flex: 1 1 auto; min-width: 0; display: inline-flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1); }
.wd-aw-loc-lead { flex: none; font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-aw-locchip { display: inline-flex; align-items: center; gap: var(--wd-s-1); max-width: 100%; padding: 0 var(--wd-s-1) 0 var(--wd-s-1); border-radius: 999px; background: var(--wd-sel-bg); color: var(--wd-accent); font-size: var(--wd-fs-tiny); line-height: 1.7; }
.wd-aw-locchip-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-locchip-x { flex: none; width: 16px; height: 16px; padding: 0; border: 0; border-radius: 999px; background: transparent; color: var(--wd-accent); font: inherit; line-height: 1; cursor: pointer; }
.wd-aw-locchip-x:hover { background: var(--wd-bg); color: var(--wd-error); }
.wd-aw-attach-row { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2); border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); }
.wd-aw-attach-row .wd-aw-scope-title { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.wd-aw-delivery { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-delivery .wd-aw-led-sec-body { padding: 0; }
.wd-aw-delivery-head { display: flex; align-items: baseline; gap: var(--wd-s-1); }
.wd-aw-delivery-title { font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-text2); }
.wd-aw-delivery-sep { display: flex; align-items: center; gap: var(--wd-s-1); margin-top: var(--wd-s-1); font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-aw-delivery-sep::before, .wd-aw-delivery-sep::after { content: ''; height: 1px; flex: 1 1 auto; background: var(--wd-border-soft); }
.wd-aw-scope-rowloc { align-items: flex-start; }
.wd-aw-led-histlist { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-led-histrow { display: flex; gap: var(--wd-s-2); align-items: baseline; }
.wd-aw-led-histrole { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-aw-led-histtext { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-aw-scope-pickbar { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-aw-scope-seg { display: inline-flex; gap: var(--wd-s-1); padding: var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-aw-scope-segbtn { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); font-size: var(--wd-fs-pane); cursor: pointer; }
.wd-aw-scope-segbtn.is-on { background: var(--wd-bg); color: var(--wd-accent); box-shadow: var(--wd-shadow-seg); }
/* ── ③ 右栏「大纲规划」范围搜索（只搜当前大纲规划与其中链接的笔记全文） ── */
.wd-planfind { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: 0 0 var(--wd-s-1); border-bottom: 1px solid var(--wd-border-soft); }
.wd-planfind-row { display: flex; align-items: center; gap: var(--wd-s-1); }
.wd-planfind-input { flex: 1 1 auto; min-width: 0; }
.wd-planfind-results { display: flex; flex-direction: column; gap: var(--wd-s-1); max-height: calc(var(--wd-s-u28) * 3); overflow: auto; }
.wd-planfind-results:empty { display: none; }
.wd-planfind-group { font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .02em; color: var(--wd-text3); padding-top: var(--wd-s-1); }
.wd-planfind-hit { display: flex; flex-direction: column; gap: var(--wd-s-1); width: 100%; box-sizing: border-box; padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: inherit; text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-planfind-hit:hover, .wd-planfind-hit:focus-visible { border-color: var(--wd-border); box-shadow: var(--wd-shadow-1); }
.wd-planfind-hit-top { display: flex; align-items: baseline; gap: var(--wd-s-1); min-width: 0; }
.wd-planfind-hit-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-pane); font-weight: 600; line-height: 1.45; color: var(--wd-text); }
.wd-planfind-hit-n { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-planfind-hit-src { font-size: var(--wd-fs-micro); line-height: 1.4; color: var(--wd-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-planfind-snip { font-size: var(--wd-fs-pane); line-height: 1.65; color: var(--wd-text2); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.wd-planfind-mark { border-radius: var(--wd-r-xs); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-planfind-loading, .wd-planfind-none { font-size: var(--wd-fs-pane); line-height: 1.6; color: var(--wd-text3); padding: var(--wd-s-1) 0; }
.wd-planfind-err { font-size: var(--wd-fs-pane); color: var(--wd-error); }
.wd-rd-note.wd-planfind-pulse, .wd-rd-anno.wd-planfind-pulse, .wd-rd-chat.wd-planfind-pulse { background: var(--wd-accent-soft); box-shadow: inset 2px 0 0 0 var(--wd-accent); }
.wd-plan-sec.wd-planfind-pulse { background: var(--wd-bg1); }
@media (prefers-reduced-motion: reduce) { .wd-aw-st-sess, .wd-aw-st-composer, .wd-aw-scope-chip, .wd-aw-st-left, .wd-aw-st-right, .wd-aw-st-mid, .wd-aw-st-edge, .wd-aw-src-group, .wd-aw-src-gbody, .wd-aw-src-chev, .wd-aw-src-chev .wd-ic, .wd-aw-src-gbody > .wd-aw-src-rows-wrap, .wd-aw-src-ghead, .wd-aw-src-gn { transition: none; } }
/* P2：素材整理 / 关联分析 / 起草本节 */
.wd-aw-digest-field { display: flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-ui); color: var(--wd-text); }
.wd-aw-digest-label { flex: none; font-weight: 600; }
.wd-aw-digest-pick { flex: 1 1 auto; min-width: 0; }
.wd-aw-p2-digest, .wd-aw-p2-structure, .wd-aw-p2-workdraft, .wd-aw-p2-relations { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-aw-p2-overview { padding: var(--wd-s-2) var(--wd-s-2); border-left: 2px solid var(--wd-border-soft); color: var(--wd-text2); }
.wd-aw-p2-cards, .wd-aw-p2-groups, .wd-aw-p2-relations { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-p2-card, .wd-aw-p2-sec, .wd-aw-p2-relrow, .wd-aw-p2-para { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-aw-p2-sec.is-missing { border-color: var(--wd-warn); }
.wd-aw-p2-relrow.is-unsupported { background: var(--wd-bg2); }
.wd-aw-p2-para .wd-aw-plan-text { white-space: pre-wrap; }
.wd-aw-p2-points { margin: 0; padding-left: 1.2em; display: flex; flex-direction: column; gap: var(--wd-s-1); font-size: var(--wd-fs-pane); line-height: 1.6; color: var(--wd-text2); }
.wd-aw-p2-quotes { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-p2-missing { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-art-tag.is-muted { color: var(--wd-text3); }
.wd-aw-art-tag.is-warn { color: var(--wd-warn); border-color: var(--wd-warn); }

/* 项目总览两页签：概览 / 规范检查（宽弹层双列纸面） */
.wd-ov-tabs { display: flex; align-items: stretch; gap: var(--wd-s-1); margin-top: calc(-1 * var(--wd-s-2)); border-bottom: 1px solid var(--wd-border-soft); }
.wd-ov-tab { position: relative; padding: var(--wd-s-2) var(--wd-s-3); border: 0; border-radius: var(--wd-r-sm) var(--wd-r-sm) 0 0; background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-ui); font-weight: 600; line-height: 1.5; cursor: pointer; transition: var(--wd-t); }
.wd-ov-tab:hover { color: var(--wd-text); background: var(--wd-hover); }
.wd-ov-tab.on { color: var(--wd-accent); }
.wd-ov-tab.on::after { content: ""; position: absolute; left: var(--wd-s-3); right: var(--wd-s-3); bottom: 0; height: 2px; border-radius: 2px; background: var(--wd-accent); }
.wd-ov-tab:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--wd-accent-ring); }
.wd-ov-tabbody { display: flex; flex-direction: column; min-width: 0; }
.wd-ov-overview { display: flex; flex-direction: column; gap: var(--wd-s-4); }
.wd-ov-checks { display: flex; flex-direction: column; gap: var(--wd-s-4); min-width: 0; }
.wd-ov-checks-grid { display: grid; grid-template-columns: minmax(0, 1.12fr) minmax(0, 1fr); gap: var(--wd-s-4); align-items: start; }
.wd-ov-checks-col { display: flex; flex-direction: column; gap: var(--wd-s-4); min-width: 0; }
.wd-ov-checks .wd-side-summary { padding: var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); }
.wd-ov-checks .wd-side-section { padding: var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); }
.wd-ov-checks .wd-side-section-h { margin-bottom: var(--wd-s-2); }
.wd-ov-checks .wd-body-stat-row { padding-top: var(--wd-s-2); padding-bottom: var(--wd-s-2); }
.wd-ov-checks .wd-side-list { gap: 0; }
@media (max-width: 760px) {
  .wd-ov-checks-grid { grid-template-columns: minmax(0, 1fr); }
}

/* ④ 全稿右栏「引用」页：正文与注释实际引用清单（按文献去重，可展开出现位置） */
.wd-cite-poolbtn { flex: none; font-size: var(--wd-fs-micro); }
.wd-cite-list { display: flex; flex-direction: column; gap: var(--wd-s-2); margin-top: var(--wd-s-2); }
.wd-cite-item { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); transition: var(--wd-t); overflow: hidden; }
.wd-cite-item:hover { border-color: var(--wd-accent); background: var(--wd-bg); box-shadow: var(--wd-shadow-2); }
.wd-cite-item.is-cite-target { border-color: var(--wd-accent); background: var(--wd-sel-bg); box-shadow: 0 0 0 2px var(--wd-sel-ring); }
.wd-cite-item.is-missing, .wd-cite-item.is-unassigned { border-color: color-mix(in srgb, var(--wd-warn) 45%, var(--wd-border-soft)); }
.wd-cite-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-2); border: 0; background: transparent; color: var(--wd-text); text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-cite-row:hover { background: transparent; box-shadow: none; }
.wd-cite-row:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--wd-accent-ring); }
.wd-cite-row.is-cite-target { background: transparent; box-shadow: none; }
.wd-cite-no { flex: none; min-width: var(--wd-s-4); height: var(--wd-s-4); padding: 0 var(--wd-s-1); margin-top: var(--wd-s-1); display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; background: var(--wd-bg2); color: var(--wd-text3); font-size: var(--wd-fs-tiny); font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums; }
.wd-cite-item.is-missing .wd-cite-no, .wd-cite-item.is-unassigned .wd-cite-no { color: var(--wd-warn); background: var(--wd-warn-soft); }
.wd-cite-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-cite-titleline { display: flex; align-items: flex-start; flex-wrap: wrap; gap: var(--wd-s-1); }
.wd-cite-title { flex: 1 1 auto; min-width: 0; font-size: var(--wd-fs-pane); font-weight: 600; line-height: 1.45; color: var(--wd-text); overflow-wrap: anywhere; }
.wd-cite-badge { flex: none; display: inline-flex; align-items: center; padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); font-size: var(--wd-fs-tiny); font-weight: 600; line-height: 1.7; white-space: nowrap; }
.wd-cite-badge.is-missing { color: var(--wd-error); background: var(--wd-error-soft); }
.wd-cite-badge.is-unassigned { color: var(--wd-warn); background: var(--wd-warn-soft); }
.wd-cite-badge.is-note { color: var(--wd-text2); background: var(--wd-bg2); }
.wd-cite-meta { font-size: var(--wd-fs-micro); line-height: 1.5; color: var(--wd-text3); overflow-wrap: anywhere; }
.wd-cite-chapters { display: flex; align-items: baseline; gap: var(--wd-s-2); font-size: var(--wd-fs-micro); line-height: 1.5; color: var(--wd-text2); }
.wd-cite-chapnames { flex: 1 1 auto; min-width: 0; overflow-wrap: break-word; }
.wd-cite-count { flex: none; white-space: nowrap; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-cite-go { flex: none; margin-top: var(--wd-s-1); display: inline-flex; color: var(--wd-text3); }
.wd-cite-row:hover .wd-cite-go { color: var(--wd-accent); }
.wd-cite-go.is-need { color: var(--wd-warn); }
.wd-cite-toggle { display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-2) var(--wd-s-3); border: 0; border-top: 1px solid var(--wd-border-soft); background: transparent; color: var(--wd-text3); font-size: var(--wd-fs-micro); line-height: 1.4; text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-cite-toggle:hover { color: var(--wd-accent); background: var(--wd-hover); }
.wd-cite-toggle:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--wd-accent-ring); }
.wd-cite-caret { flex: none; display: inline-flex; align-items: center; justify-content: center; transition: transform var(--wd-t); }
.wd-cite-item.is-open .wd-cite-caret { transform: rotate(90deg); }
.wd-cite-toggle-label { flex: 1 1 auto; min-width: 0; font-weight: 600; color: inherit; }
.wd-cite-occs { display: flex; flex-direction: column; padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-3); border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg); }
.wd-cite-occ { display: flex; flex-direction: column; align-items: stretch; gap: var(--wd-s-1); width: 100%; padding: var(--wd-s-2) var(--wd-s-2); border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text); text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-cite-occ:hover { background: var(--wd-hover); }
.wd-cite-occ:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--wd-accent-ring); }
.wd-cite-occ-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1); font-size: var(--wd-fs-tiny); line-height: 1.4; color: var(--wd-text3); }
.wd-cite-occ-chap { color: var(--wd-text2); font-weight: 600; overflow-wrap: anywhere; }
.wd-cite-occ-tag { flex: none; display: inline-flex; align-items: center; padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-bg2); font-size: var(--wd-fs-tiny); font-weight: 600; line-height: 1.7; white-space: nowrap; }
.wd-cite-occ-tag.is-note { color: var(--wd-text2); }
.wd-cite-occ-tag.is-group { color: var(--wd-accent); background: var(--wd-sel-bg); }
.wd-cite-occ-quote { display: block; font-size: var(--wd-fs-micro); line-height: 1.55; color: var(--wd-text2); overflow-wrap: anywhere; }
.wd-cite-occ-hit { display: inline-flex; align-items: center; padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-sel-bg); color: var(--wd-accent); font-size: var(--wd-fs-tiny); font-weight: 600; vertical-align: baseline; }
.wd-cite-occ-go { flex: none; margin-left: auto; display: inline-flex; color: var(--wd-text3); }
.wd-cite-occ:hover .wd-cite-occ-go { color: var(--wd-accent); }
.wd-cite-peek { display: flex; flex-direction: column; align-items: flex-start; gap: var(--wd-s-2); }
.wd-cite-peek-row { text-align: left; white-space: normal; line-height: 1.5; }
/* 引用选择器：本节限定 / 本章已引 提示 */
.wd-cp-scope { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg2); font-size: var(--wd-fs-micro); line-height: 1.4; color: var(--wd-text3); }
.wd-cp-scope-t { min-width: 0; overflow-wrap: anywhere; }
.wd-cp-scope-btn { flex: none; font-size: var(--wd-fs-micro); }
.wd-cp-tag { display: inline-flex; align-items: center; margin-left: var(--wd-s-1); padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); font-size: var(--wd-fs-tiny); font-weight: 600; line-height: 1.65; vertical-align: middle; }
.wd-cp-tag.is-cited { color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-rich-cite-scope { margin: 0 0 var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); }
/* ── 引用卡片（19zk）：右栏栈式只读预览；全屏工作台替换账本，停靠助手替换对话 ── */
.wd-aw-st-cardcol { padding: 0; overflow: hidden; }
.wd-aw-card { flex: 1 1 auto; min-height: 0; min-width: 0; display: flex; flex-direction: column; background: var(--wd-bg); }
.wd-aw-card.is-dock { height: 100%; }
.wd-aw-card-head { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-3) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg2); }
.wd-aw-card-back { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2); }
.wd-aw-card-count { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-micro); color: var(--wd-text3); text-align: center; }
.wd-aw-card-close { flex: none; }
.wd-aw-card-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: var(--wd-s-3); display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-aw-card-ttl-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); }
.wd-aw-card-ttl { flex: 1 1 auto; min-width: 0; font-size: var(--wd-fs-title); font-weight: 600; line-height: 1.4; color: var(--wd-text); overflow-wrap: anywhere; }
.wd-aw-card-meta { font-size: var(--wd-fs-micro); line-height: 1.5; color: var(--wd-text3); overflow-wrap: anywhere; }
.wd-aw-card-warn { padding: var(--wd-s-1) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-warn-soft, var(--wd-bg2)); color: var(--wd-warn, var(--wd-text2)); font-size: var(--wd-fs-micro); line-height: 1.5; }
.wd-aw-card-miss { padding: var(--wd-s-3); border: 1px dashed var(--wd-border); border-radius: var(--wd-r-sm); font-size: var(--wd-fs-ui); line-height: 1.6; color: var(--wd-text3); }
.wd-aw-card-hit { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-left: 3px solid var(--wd-accent); border-radius: var(--wd-r-sm); background: var(--wd-bg2); }
.wd-aw-card-hit-k { font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-accent); }
.wd-aw-card-hit-t { font-size: var(--wd-fs-ui); line-height: 1.7; color: var(--wd-text); white-space: pre-wrap; overflow-wrap: anywhere; }
.wd-aw-card-prose { font-size: var(--wd-fs-ui); line-height: 1.75; color: var(--wd-text); overflow-wrap: anywhere; }
.wd-aw-card-ctx { padding: var(--wd-s-2) var(--wd-s-3); border-radius: var(--wd-r-sm); background: var(--wd-bg2); white-space: pre-wrap; }
.wd-aw-card-ctx-dim { color: var(--wd-text2); }
.wd-aw-card-mark { padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-sel-bg); color: inherit; }
.wd-aw-card-kv { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-card-kvrow { display: flex; gap: var(--wd-s-2); font-size: var(--wd-fs-micro); line-height: 1.5; }
.wd-aw-card-k { flex: none; width: 3.2em; color: var(--wd-text3); }
.wd-aw-card-v { flex: 1 1 auto; min-width: 0; color: var(--wd-text2); overflow-wrap: anywhere; }
.wd-aw-card-abs { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-card-sub { margin-top: var(--wd-s-2); font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-text3); }
.wd-aw-card-links { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-card-link { display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-2) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); text-align: left; cursor: pointer; }
.wd-aw-card-link:hover { border-color: var(--wd-accent-ring); background: var(--wd-hover); }
.wd-aw-card-chat { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-aw-card-chatmsg { padding: var(--wd-s-2) var(--wd-s-2); border-left: 2px solid var(--wd-border-soft); }
.wd-aw-card-chatmsg.is-user { background: var(--wd-bg2); border-radius: var(--wd-r-sm); }
.wd-aw-card-chatmsg.is-hit { border-left-color: var(--wd-accent); background: var(--wd-sel-bg); }
.wd-aw-card-chatrole { font-size: var(--wd-fs-micro); color: var(--wd-text3); margin-bottom: var(--wd-s-1); }
.wd-aw-card-chattext { font-size: var(--wd-fs-ui); line-height: 1.65; color: var(--wd-text); white-space: pre-wrap; overflow-wrap: anywhere; }
.wd-aw-card-foot { flex: none; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg); }
.wd-aw-card-foot .wd-aw-ref-locate { margin-left: 0; }
.wd-aw-card-footacts { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); }
.wd-aw-card-in { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-aw-card-foot .wd-btn { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); font-size: var(--wd-fs-pane); border-radius: var(--wd-r-sm); }
.wd-aw-card-foot .wd-aw-rolebtn { height: var(--wd-ctl-h-sm); border: 1px solid var(--wd-border-soft); }
.wd-aw-card-sheet { display: flex; flex-direction: column; overflow: hidden; }
.wd-aw-ref-group { margin: var(--wd-s-2) 0 var(--wd-s-1); font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-text3); }
.wd-aw-receipt-misses { display: flex; flex-direction: column; gap: var(--wd-s-1); margin-top: var(--wd-s-2); }
.wd-aw-receipt-miss { display: flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2); border-radius: var(--wd-r-xs); background: var(--wd-bg2); font-size: var(--wd-fs-tiny); line-height: 1.45; }
.wd-aw-receipt-miss-t { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wd-text); }
.wd-aw-receipt-miss-r { flex: none; color: var(--wd-text3); }
.wd-aw-receipt-turn { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-bg2); font-size: var(--wd-fs-micro); color: var(--wd-text2); }
/* 上下文选择器（19zl）与预检 */
.wd-aw-picker, .wd-aw-picker * { box-sizing: border-box; }
.wd-aw-cite-pop, .wd-aw-cite-pop * { box-sizing: border-box; }
.wd-aw-picker button, .wd-aw-picker input { font-family: inherit; }
.wd-aw-picker-top { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); }
.wd-aw-picker-topt { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-aw-picker-x { flex: none; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); cursor: pointer; }
.wd-aw-picker-x:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-aw-picker { position: fixed; z-index: var(--wd-z-ai-inner); display: flex; flex-direction: column; width: 440px; max-width: calc(100vw - 16px); max-height: min(70vh, 560px); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); background: var(--wd-bg); box-shadow: var(--wd-shadow-menu); overflow: hidden; }
.wd-aw-picker-head { flex: none; display: flex; flex-direction: column; gap: var(--wd-s-2); padding: var(--wd-s-2); border-bottom: 1px solid var(--wd-border-soft); }
.wd-aw-picker-search { width: 100%; }
.wd-aw-picker-tabs { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); }
.wd-aw-picker-tab { padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid transparent; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; }
.wd-aw-picker-tab.is-on { border-color: var(--wd-border-soft); background: var(--wd-bg2); color: var(--wd-text); font-weight: 600; }
.wd-aw-picker-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: var(--wd-s-2); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-picker-group { margin: var(--wd-s-2) var(--wd-s-1) var(--wd-s-1); font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-text3); }
.wd-aw-picker-row { display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-2) var(--wd-s-2); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text); font: inherit; text-align: left; cursor: pointer; }
.wd-aw-picker-row:hover, .wd-aw-picker-row.is-cur { background: var(--wd-hover); }
.wd-aw-picker-row.is-in { opacity: .55; }
.wd-aw-picker-rowm { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-picker-rowt { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; font-size: var(--wd-fs-ui); line-height: 1.4; }
.wd-aw-picker-rowtitle { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-picker-row.is-checked { background: var(--wd-sel-bg); }
.wd-aw-picker-rowh { font-size: var(--wd-fs-micro); color: var(--wd-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-picker-add { flex: none; padding: var(--wd-s-1) var(--wd-s-1); border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-accent); font: inherit; font-size: var(--wd-fs-micro); white-space: nowrap; cursor: pointer; }
.wd-aw-picker-add:hover { background: var(--wd-sel-bg); }
.wd-aw-picker-prev { flex: none; padding: var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg2); font-size: var(--wd-fs-micro); line-height: 1.55; color: var(--wd-text2); white-space: pre-wrap; overflow-wrap: anywhere; }
.wd-aw-picker-foot { flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); padding: var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); }
.wd-aw-picker-hint { flex: 1 1 100%; font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-aw-picker-seg { display: inline-flex; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); overflow: hidden; }
.wd-aw-picker-seg button { padding: var(--wd-s-1) var(--wd-s-2); border: 0; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; }
.wd-aw-picker-seg button.is-on { background: var(--wd-sel-bg); color: var(--wd-accent); font-weight: 600; }
.wd-aw-picker-back { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2); border-bottom: 1px solid var(--wd-border-soft); }
.wd-aw-picker-sec { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-sm); }
.wd-aw-picker-sec:hover { background: var(--wd-hover); }
.wd-aw-picker-sec.is-on { background: var(--wd-sel-bg); }
.wd-aw-picker-sec input { flex: none; }
.wd-aw-picker-sectext { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-picker-sect { font-size: var(--wd-fs-ui); line-height: 1.4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-picker-sech { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-aw-picker-pg { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-2); background: var(--wd-bg2); border-radius: var(--wd-r-sm); font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-aw-card-stacktag { display: inline-flex; align-items: center; padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-bg2); font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-aw-scope-sum { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-aw-scope-pre-wrap { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-scope-pre { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2); border-radius: var(--wd-r-sm); background: var(--wd-bg2); font-size: var(--wd-fs-micro); line-height: 1.45; color: var(--wd-text2); }
.wd-aw-scope-pre-main { color: var(--wd-text); font-weight: 600; }
.wd-aw-scope-pre-bits { color: var(--wd-text3); }
.wd-aw-scope-predet { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-scope-presum { font-size: var(--wd-fs-tiny); color: var(--wd-text3); cursor: pointer; user-select: none; }
.wd-aw-scope-presum::marker { color: var(--wd-text3); }
.wd-aw-scope-pre.is-warn { background: var(--wd-warn-soft, var(--wd-bg2)); color: var(--wd-warn, var(--wd-text2)); }
.wd-aw-scope-pre.is-warn .wd-aw-mini-btn { flex: none; }
.wd-aw-scope-preetail { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2) 0; font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-aw-scope-itemloc { font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-aw-scope-ext-btn { flex: none; font-size: var(--wd-fs-tiny); color: var(--wd-accent); background: transparent; border: 0; cursor: pointer; padding: 0 var(--wd-s-1); }
.wd-aw-scope-item-more { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border: 0; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; border-radius: var(--wd-r-xs); }
.wd-aw-scope-item-more:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-aw-chips { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-1) 0; }
.wd-aw-chip { display: inline-flex; align-items: center; gap: var(--wd-s-1); max-width: 100%; padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); background: var(--wd-bg2); font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-aw-chip-tag { flex: none; color: var(--wd-accent); font-weight: 600; }
.wd-aw-chip-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-chip-x { flex: none; border: 0; background: transparent; color: var(--wd-text3); cursor: pointer; padding: 0; font: inherit; }
.wd-aw-chip-x:hover { color: var(--wd-text); }
.wd-aw-selbar .wd-aw-selask { color: var(--wd-accent); }
.wd-aw-chips-lead { align-self: center; font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-aw-picker-title { flex: 1 1 auto; min-width: 0; font-size: var(--wd-fs-ui); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-picker-in { flex: none; padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-bg2); font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-aw-picker-picked { flex: none; padding: 0 var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-sel-bg); font-size: var(--wd-fs-tiny); color: var(--wd-accent); font-weight: 600; }
.wd-aw-picker-scopesum { display: flex; align-items: center; padding: 0 var(--wd-s-1) var(--wd-s-1); font-size: var(--wd-fs-tiny); }
.wd-aw-picker-filters { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); padding: 0 var(--wd-s-1) var(--wd-s-1); }
.wd-aw-picker-filter { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-tiny); cursor: pointer; }
.wd-aw-picker-filter:hover { border-color: var(--wd-accent-ring); color: var(--wd-accent); }
.wd-aw-picker-filter.is-on { border-color: var(--wd-accent-ring); background: var(--wd-sel-bg); color: var(--wd-accent); font-weight: 600; }
.wd-aw-picker-filters-sub { padding-top: 0; align-items: center; }
.wd-aw-picker-filterlab { flex: none; align-self: center; font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-aw-picker-fcount { font-size: var(--wd-fs-tiny); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-color-meaning-label { display: inline-flex; align-items: center; gap: var(--wd-s-1); }
.wd-aw-picker-plus { flex: none; width: 18px; height: 18px; display: inline-flex; align-items: center; justify-content: center; border-radius: var(--wd-r-xs); background: var(--wd-sel-bg); color: var(--wd-accent); font-weight: 600; }
.wd-aw-picker-bundle { border: 1px dashed var(--wd-border-soft); margin-bottom: var(--wd-s-1); }
.wd-aw-picker-bundle .wd-aw-picker-rowt { color: var(--wd-accent); font-weight: 600; }
.wd-aw-picker-empty, .wd-aw-picker-status { padding: var(--wd-s-4) var(--wd-s-2); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-aw-picker-status.is-warn { color: var(--wd-warn, var(--wd-text2)); }

/* 19zr：助手「来源」选择面板（body 挂载轻量浮层，借鉴 Gemini Notebook） */
.wd-aw-src-head { flex: none; display: flex; flex-direction: column; gap: var(--wd-s-2); padding: var(--wd-s-2); border-bottom: 1px solid var(--wd-border-soft); }
.wd-aw-src-top { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-aw-src-topt { flex: none; font-size: var(--wd-fs-title); font-weight: 700; color: var(--wd-text); }
.wd-aw-src-search { width: 100%; }
.wd-aw-src-bar { flex: none; display: flex; align-items: center; gap: var(--wd-s-1); flex-wrap: wrap; padding: var(--wd-s-2) var(--wd-s-2); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg2); }
.wd-aw-src-all, .wd-aw-src-gcheck { display: inline-flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-1); border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-caption); cursor: pointer; }
.wd-aw-src-all:hover, .wd-aw-src-gcheck:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-aw-src-all:disabled, .wd-aw-src-gcheck:disabled { opacity: .4; cursor: default; }
.wd-aw-src-act { flex: none; padding: var(--wd-s-1) var(--wd-s-1); border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-caption); white-space: nowrap; cursor: pointer; }
.wd-aw-src-act:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-aw-src-act.is-on { background: var(--wd-sel-bg); color: var(--wd-accent); font-weight: 600; }
.wd-aw-src-act:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-aw-src-box { flex: none; width: var(--wd-s-4); height: var(--wd-s-4); display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--wd-border); border-radius: var(--wd-r-xs); background: var(--wd-bg); color: var(--wd-on-accent); font-size: var(--wd-fs-tiny); line-height: 1; }
.wd-aw-src-box.is-on { border-color: var(--wd-accent); background: var(--wd-accent); }
.wd-aw-src-box.is-mixed { border-color: var(--wd-accent); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-aw-src-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: auto; padding: var(--wd-s-2); display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-aw-src-body > * { flex: none; }
.wd-aw-st-right { align-self: stretch; }
.wd-aw-src-group { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); overflow: hidden; transition: border-color var(--wd-dur) var(--wd-ease), box-shadow var(--wd-dur) var(--wd-ease); }
.wd-aw-src-group.is-open { border-color: var(--wd-border); box-shadow: var(--wd-shadow-1); }
.wd-aw-src-group.is-single { border-color: transparent; background: transparent; overflow: visible; }
.wd-aw-src-group.is-single > .wd-aw-src-rows-wrap { padding: 0; }
.wd-aw-src-ghead { display: flex; align-items: center; gap: var(--wd-s-2); min-height: 42px; padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-1) var(--wd-s-2); background: var(--wd-bg2); transition: background-color var(--wd-dur) var(--wd-ease); }
.wd-aw-src-ghead:hover { background: var(--wd-bg3); }
.wd-aw-src-group.is-open .wd-aw-src-ghead { border-bottom: 1px solid var(--wd-border-soft); }
.wd-aw-src-ghead .wd-aw-src-gcheck { flex: none; padding: var(--wd-s-1); margin: calc(-1 * var(--wd-s-1)); }
.wd-aw-src-gtoggle { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: var(--wd-s-2); min-height: 32px; padding: var(--wd-s-1) 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text); font: inherit; font-size: var(--wd-fs-ui); font-weight: 600; text-align: left; cursor: pointer; }
.wd-aw-src-gtoggle[aria-disabled="true"] { cursor: default; }
.wd-aw-src-chev { flex: none; display: inline-flex; align-items: center; justify-content: center; width: var(--wd-s-5); height: var(--wd-s-5); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); transition: background-color var(--wd-dur) var(--wd-ease), border-color var(--wd-dur) var(--wd-ease), color var(--wd-dur) var(--wd-ease); }
.wd-aw-src-chev .wd-ic { display: block; transition: transform var(--wd-dur) var(--wd-ease); }
.wd-aw-src-group.is-open .wd-aw-src-chev .wd-ic { transform: rotate(90deg); }
.wd-aw-src-group.is-open .wd-aw-src-chev, .wd-aw-src-gtoggle:hover .wd-aw-src-chev { border-color: var(--wd-accent-ring); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-aw-src-gname { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-src-gn { flex: none; padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg); font-size: var(--wd-fs-micro); font-weight: 500; color: var(--wd-text2); font-variant-numeric: tabular-nums; white-space: nowrap; transition: background-color var(--wd-dur) var(--wd-ease), border-color var(--wd-dur) var(--wd-ease), color var(--wd-dur) var(--wd-ease); }
.wd-aw-src-gn.is-on, .wd-aw-src-gn.is-partial { border-color: var(--wd-accent-ring); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-aw-src-gbody { display: grid; grid-template-rows: 1fr; opacity: 1; transition: grid-template-rows var(--wd-dur-2) var(--wd-ease), opacity var(--wd-dur) var(--wd-ease); }
.wd-aw-src-gbody > .wd-aw-src-rows-wrap { min-height: 0; overflow: hidden; }
.wd-aw-src-gbody.is-enter, .wd-aw-src-gbody.is-leave { grid-template-rows: 0fr; opacity: 0; }
.wd-aw-src-gbody.is-enter > .wd-aw-src-rows-wrap, .wd-aw-src-gbody.is-leave > .wd-aw-src-rows-wrap { transform: translateY(-2px); }
.wd-aw-src-gbody > .wd-aw-src-rows-wrap { transition: transform var(--wd-dur) var(--wd-ease); }
.wd-aw-src-subs { flex: 1 1 auto; min-width: 0; display: inline-flex; align-items: center; gap: var(--wd-s-1); flex-wrap: wrap; justify-content: flex-end; }
.wd-aw-src-sub { padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-micro); white-space: nowrap; cursor: pointer; }
.wd-aw-src-sub:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-aw-src-sub.is-on { border-color: var(--wd-border-soft); background: var(--wd-sel-bg); color: var(--wd-accent); font-weight: 600; }
.wd-aw-src-rows-wrap { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-1); }
.wd-aw-src-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-2) var(--wd-s-2); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text); font: inherit; text-align: left; cursor: pointer; }
.wd-aw-src-row:hover { background: var(--wd-hover); }
.wd-aw-src-row:focus-visible, .wd-aw-src-all:focus-visible, .wd-aw-src-gcheck:focus-visible, .wd-aw-src-gtoggle:focus-visible, .wd-aw-src-sub:focus-visible, .wd-aw-src-more:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-aw-src-row.is-on { background: var(--wd-sel-bg); }
.wd-aw-src-gtoggle.is-static, .wd-aw-src-row.is-static { cursor: default; }
.wd-aw-src-row.is-static:hover { background: transparent; }
.wd-aw-src-row.is-static { align-items: center; }
.wd-aw-attach-group { border-style: dashed; background: var(--wd-bg2); }
.wd-aw-attach-group .wd-aw-src-rows-wrap { background: var(--wd-bg); }
/* 19zk1：助手引用悬浮预览（借鉴 Gemini Notebook） */
.wd-aw-cite-pop { position: fixed; z-index: var(--wd-z-subpop); display: flex; flex-direction: column; gap: var(--wd-s-2); width: 352px; max-width: calc(100vw - 16px); padding: var(--wd-s-3); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); background: var(--wd-panel); box-shadow: var(--wd-shadow-menu); color: var(--wd-text); font-family: var(--wd-font-ui); font-size: var(--wd-fs-pane); line-height: 1.5; }
.wd-aw-cite-pop-head { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-cite-pop-kicker { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-aw-cite-pop-title { font-size: var(--wd-fs-sub); font-weight: 600; line-height: 1.45; color: var(--wd-text); overflow-wrap: anywhere; }
.wd-aw-cite-pop-body { max-height: 220px; overflow-y: auto; font-size: var(--wd-fs-caption); line-height: 1.65; color: var(--wd-text2); white-space: pre-wrap; overflow-wrap: anywhere; }
.wd-aw-cite-pop-foot { display: flex; justify-content: flex-end; padding-top: var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); }
.wd-aw-cite-pop-open { flex: none; }
.wd-aw-src-row .wd-aw-src-box { margin-top: var(--wd-s-1); }
/* 全屏助手右栏：标题行放已选计数，工具行只留全选与筛选动作，减少多行挤压 */
.wd-aw-st-right .wd-aw-src-head { gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border-bottom: 0; }
.wd-aw-st-right .wd-aw-src-top { justify-content: space-between; }
.wd-aw-st-right .wd-aw-src-topt { font-size: var(--wd-fs-title); }
.wd-aw-st-right-count { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; font-size: var(--wd-fs-micro); color: var(--wd-text2); font-variant-numeric: tabular-nums; }
.wd-aw-st-right-count.is-empty { color: var(--wd-text3); }
.wd-aw-st-right .wd-aw-src-search { height: var(--wd-ctl-h-sm); }
.wd-aw-st-right .wd-aw-src-bar { justify-content: space-between; flex-wrap: wrap; row-gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-3); background: transparent; border-bottom: 1px solid var(--wd-border-soft); }
.wd-aw-src-acts { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); margin-left: auto; }
.wd-aw-st-right .wd-aw-src-body { padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-3); }
.wd-aw-st-right .wd-aw-src-group { border-radius: var(--wd-r-sm); }
.wd-aw-st-right .wd-aw-src-row { padding: var(--wd-s-2) var(--wd-s-2); }
.wd-aw-st-right .wd-aw-src-row.is-on { box-shadow: inset 0 0 0 1px var(--wd-sel-ring); }

.wd-aw-src-rowm { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-src-rowt { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; font-size: var(--wd-fs-ui); line-height: 1.4; }
.wd-aw-src-rowtitle { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.wd-aw-src-rows { font-size: var(--wd-fs-micro); color: var(--wd-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-src-tag { flex: none; padding: var(--wd-s-1) var(--wd-s-1); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-tiny); line-height: 1.3; white-space: nowrap; }
.wd-aw-src-more { display: block; width: 100%; padding: var(--wd-s-1) var(--wd-s-2); border: 0; border-top: 1px solid var(--wd-border-soft); background: transparent; color: var(--wd-accent); font: inherit; font-size: var(--wd-fs-micro); cursor: pointer; }
.wd-aw-src-more:hover { background: var(--wd-hover); }
.wd-aw-src-empty { padding: var(--wd-s-3) var(--wd-s-2); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-aw-src-empty.is-all { padding: var(--wd-s-6) var(--wd-s-2); text-align: center; }
.wd-aw-src-footsum { flex: none; font-size: var(--wd-fs-caption); font-weight: 600; color: var(--wd-text); }
.wd-aw-source-pill-extra { flex: none; color: var(--wd-text3); font-size: var(--wd-fs-tiny); }
.wd-aw-picker-sec.is-cur { outline: 1px solid var(--wd-accent); outline-offset: -1px; }
.wd-aw-scope-title.is-link { border: 0; background: transparent; padding: 0; font: inherit; color: inherit; text-align: left; cursor: pointer; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-scope-title.is-link:hover { color: var(--wd-accent); text-decoration: underline; }
.wd-aw-scope-stale { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); font-size: var(--wd-fs-tiny); color: var(--wd-warn, var(--wd-text2)); }
.wd-aw-scope-pre-head { display: flex; align-items: baseline; gap: var(--wd-s-1); margin-top: var(--wd-s-1); font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-text3); }
.wd-aw-scope-pre-tag { font-weight: 400; color: var(--wd-text3); opacity: .8; }
.wd-aw-scope-pre-warns { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2) 0; font-size: var(--wd-fs-micro); color: var(--wd-warn, var(--wd-text2)); }
.wd-aw-scope-pre-row { display: flex; align-items: baseline; gap: var(--wd-s-2); padding: var(--wd-s-1) 0; font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-aw-scope-pre-row.is-warn { color: var(--wd-warn, var(--wd-text2)); }
.wd-aw-scope-pre-t { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-scope-pre-n { flex: none; color: var(--wd-text3); font-size: var(--wd-fs-tiny); }
.wd-aw-preset-sel { flex: 1 1 120px; min-width: 0; height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); font-size: var(--wd-fs-micro); }
.wd-aw-preset-link { padding: 0; border: 0; background: transparent; color: var(--wd-text3); font: inherit; font-size: var(--wd-fs-tiny); white-space: nowrap; cursor: pointer; }
.wd-aw-preset-link:hover { color: var(--wd-accent); text-decoration: underline; }
.wd-aw-preset-row { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) 0; border-bottom: 1px solid var(--wd-border-soft); }
.wd-aw-preset-meta { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-preset-name { font-size: var(--wd-fs-ui); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* ── 右栏范围行：hover 图标 / ⋯ 菜单 / 内联选段 / 撤销条 / 组头整组操作 ── */
.wd-aw-row-tools { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); margin-left: auto; }
.wd-aw-scope-icon, .wd-aw-row-more { flex: none; display: inline-flex; align-items: center; justify-content: center; width: var(--wd-ctl-h-sm); height: var(--wd-ctl-h-sm); padding: 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); cursor: pointer; transition: var(--wd-t); }
.wd-aw-scope-icon:hover, .wd-aw-row-more:hover { background: var(--wd-bg2); color: var(--wd-accent); }
.wd-aw-scope-icon:focus-visible, .wd-aw-row-more:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-aw-row-quick { opacity: 0; pointer-events: none; }
.wd-aw-row-more { opacity: .4; }
.wd-aw-scope-row:hover .wd-aw-row-quick, .wd-aw-scope-row:focus-within .wd-aw-row-quick, .wd-aw-scope-row.is-menu-open .wd-aw-row-quick { opacity: 1; pointer-events: auto; }
.wd-aw-scope-row:hover .wd-aw-row-more, .wd-aw-scope-row:focus-within .wd-aw-row-more, .wd-aw-scope-row.is-menu-open .wd-aw-row-more { opacity: 1; }
.wd-aw-row-more[aria-expanded="true"] { background: var(--wd-sel-bg); color: var(--wd-accent); opacity: 1; }
.wd-aw-row-menu { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); box-shadow: var(--wd-shadow-2); }
.wd-aw-row-menu-item { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-tiny); white-space: nowrap; cursor: pointer; transition: var(--wd-t); }
.wd-aw-row-menu-item:hover, .wd-aw-row-menu-item:focus-visible { outline: none; background: var(--wd-sel-bg); color: var(--wd-accent); }
.wd-aw-row-menu-item.is-danger { color: var(--wd-error); }
.wd-aw-row-menu-item.is-danger:hover, .wd-aw-row-menu-item.is-danger:focus-visible { background: var(--wd-error-soft); color: var(--wd-error); }
.wd-aw-inline { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); }
.wd-aw-inline-head { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; }
.wd-aw-inline-headt { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-tiny); color: var(--wd-text2); }
.wd-aw-inline-x { flex: none; display: inline-flex; align-items: center; justify-content: center; width: var(--wd-ctl-h-sm); height: var(--wd-ctl-h-sm); padding: 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); cursor: pointer; }
.wd-aw-inline-x:hover { background: var(--wd-bg2); color: var(--wd-text); }
.wd-aw-inline-hint { font-size: var(--wd-fs-tiny); color: var(--wd-text3); line-height: 1.5; }
.wd-aw-inline-hint.is-warn { color: var(--wd-warn); }
.wd-aw-inline-list { display: flex; flex-direction: column; max-height: calc(var(--wd-s-12) * 4); overflow-y: auto; border-top: 1px solid var(--wd-border-soft); }
.wd-aw-inline-sec { display: flex; align-items: flex-start; gap: var(--wd-s-2); width: 100%; padding: var(--wd-s-1) var(--wd-s-1); border: 0; border-bottom: 1px solid var(--wd-border-soft); background: transparent; color: var(--wd-text); font: inherit; text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-aw-inline-sec:hover { background: var(--wd-hover); }
.wd-aw-inline-sec.is-on { background: var(--wd-sel-bg); }
.wd-aw-inline-sec:disabled { opacity: .55; cursor: default; }
.wd-aw-inline-check { flex: none; display: inline-flex; align-items: center; justify-content: center; width: var(--wd-s-u14); height: var(--wd-s-u14); margin-top: var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-xs); font-size: var(--wd-fs-sev); color: var(--wd-accent); background: var(--wd-bg); }
.wd-aw-inline-sec.is-on .wd-aw-inline-check { border-color: var(--wd-accent-ring); background: var(--wd-accent); color: var(--wd-bg); }
.wd-aw-inline-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aw-inline-t { font-size: var(--wd-fs-micro); color: var(--wd-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-inline-h { font-size: var(--wd-fs-tiny); color: var(--wd-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-inline-meta { flex: none; font-size: var(--wd-fs-tiny); color: var(--wd-text3); white-space: nowrap; font-variant-numeric: tabular-nums; }
.wd-aw-inline-pager { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-1); font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-aw-inline-foot { font-size: var(--wd-fs-tiny); color: var(--wd-text3); line-height: 1.5; }
.wd-aw-ctx-undo { display: flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); font-size: var(--wd-fs-tiny); color: var(--wd-text2); }
.wd-aw-ctx-undo-t { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-scope-groupacts { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-2); margin-left: auto; }
.wd-aw-scope-grouphead .wd-aw-scope-ghint { margin-left: 0; }
/* AI 助手：上下文开关（写作正文 / 网页搜索）与「思考与读取过程」折叠轨迹 */
.wd-aw-ctx-toggle { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-caption); line-height: 1; white-space: nowrap; cursor: pointer; transition: var(--wd-t); }
.wd-aw-ctx-toggle:hover { border-color: var(--wd-accent-ring); color: var(--wd-text); }
.wd-aw-ctx-toggle.is-on { border-color: var(--wd-accent-ring); background: var(--wd-sel-bg); color: var(--wd-accent); }
.wd-aw-ctx-toggle:disabled { opacity: .5; cursor: default; }
.wd-aw-ctx-toggle:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-aw-ctx-off { display: inline-flex; align-items: center; height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border: 1px dashed var(--wd-border); border-radius: 999px; font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-aw-trace { margin: 0 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); font-size: var(--wd-fs-caption); }
.wd-aw-trace-sum { display: flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2); color: var(--wd-text2); cursor: pointer; list-style: none; user-select: none; }
.wd-aw-trace-sum::-webkit-details-marker { display: none; }
.wd-aw-trace-sum:hover { color: var(--wd-text); }
.wd-aw-trace-caret { flex: none; display: inline-block; color: var(--wd-text3); transition: var(--wd-t); }
.wd-aw-trace[open] .wd-aw-trace-caret { transform: rotate(90deg); }
.wd-aw-trace-body { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: 0 var(--wd-s-2) var(--wd-s-2); }
.wd-aw-trace-row { display: flex; align-items: baseline; gap: var(--wd-s-1); width: 100%; padding: var(--wd-s-1) var(--wd-s-1); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-caption); line-height: 1.55; text-align: left; text-decoration: none; overflow-wrap: anywhere; }
.wd-aw-trace-row.is-clickable { cursor: pointer; }
.wd-aw-trace-row.is-clickable:hover { background: var(--wd-hover); color: var(--wd-accent); }
.wd-aw-trace-row.is-web { color: var(--wd-accent); }
.wd-aw-trace-dot { flex: none; width: 5px; height: 5px; margin-top: 0.5em; border-radius: 50%; background: var(--wd-text3); opacity: .65; }
.wd-aw-trace-row.is-search .wd-aw-trace-dot, .wd-aw-trace-row.is-webSearch .wd-aw-trace-dot { background: var(--wd-accent); }
.wd-aw-trace-row.is-web .wd-aw-trace-dot { background: var(--wd-accent); }
.wd-aw-trace.is-live { border-color: var(--wd-accent-ring); }

/* ── 统一「AI 写作」面板：宽屏锚定浮层 / 窄窗居中弹层；只用 --wd-* 令牌 ── */
.wd-aiw-backdrop, .wd-aiw-backdrop * { box-sizing: border-box; }
.wd-aiw-panel button, .wd-aiw-panel select, .wd-aiw-panel textarea, .wd-aiw-panel input { font-family: inherit; }
.wd-aiw-backdrop { position: absolute; inset: 0; z-index: var(--wd-z-panel); display: flex; justify-content: flex-end; background: var(--wd-scrim-drawer); -webkit-app-region: no-drag; }
.wd-aiw-panel { position: relative; display: flex; flex-direction: column; width: 420px; max-width: 92vw; height: 100%; min-height: 0; max-height: none; overflow: hidden; border: 0; border-left: 1px solid var(--wd-border); border-radius: 0; background: var(--wd-panel); color: var(--wd-text); box-shadow: var(--wd-shadow-drawer); font-family: var(--wd-font-ui); }
.wd-aiw-panel:focus { outline: none; }
/* ②③④ 宽屏：AI 写作作为临时右栏放在视图右栏槽位，和右栏同宽同圆角；无遮罩，正文让位并保持可读 */
/* AI 写作占用临时右栏期间：正文仍可滚动，但编辑面不接受点击 / 输入（ProseMirror 会把 contenteditable 重置回 true，因此同时靠属性 + pointer-events + 事件守卫） */
.wd-ws.write > .wd-aiw-slot, .wd-ws.body > .wd-aiw-slot, .wd-org > .wd-aiw-slot { flex: 0 0 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--wd-bg1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); overflow: hidden; container-type: inline-size; container-name: wd-aiw-slot; }
.wd-aiw-slot .wd-aiw-backdrop.is-slot { position: relative; inset: auto; z-index: auto; flex: 1 1 auto; width: 100%; height: 100%; min-height: 0; display: flex; justify-content: stretch; background: transparent; }
.wd-aiw-slot .wd-aiw-panel { flex: 1 1 auto; width: 100%; max-width: none; height: 100%; min-height: 0; border-left: 0; box-shadow: none; background: transparent; }
.wd-aiw-slot .wd-aiw-head { padding: var(--wd-s-2) var(--wd-s-3); }
.wd-aiw-slot .wd-aiw-config, .wd-aiw-slot .wd-aiw-preview { padding: var(--wd-s-3); }
@container wd-aiw-slot (max-width: 360px) {
  .wd-aiw-slot .wd-aiw-head { flex-wrap: nowrap; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-3); }
  .wd-aiw-slot .wd-aiw-titlewrap { flex: 1 1 auto; min-width: 0; overflow: hidden; }
  .wd-aiw-slot .wd-aiw-title { flex: none; }
  .wd-aiw-slot .wd-aiw-target { flex: 0 1 auto; min-width: 0; }
  .wd-aiw-slot .wd-aiw-head-right { margin-left: 0; gap: var(--wd-s-1); }
  .wd-aiw-slot .wd-aiw-model { max-width: 96px; }
  .wd-aiw-slot .wd-aiw-statusbar { padding: var(--wd-s-1) var(--wd-s-3); }
  .wd-aiw-slot .wd-aiw-config, .wd-aiw-slot .wd-aiw-preview { padding: var(--wd-s-3); gap: var(--wd-s-2); }
  .wd-aiw-slot .wd-aiw-foot { align-items: center; gap: var(--wd-s-2); }
  .wd-aiw-slot .wd-aiw-foot-right { margin-left: auto; }
  .wd-aiw-slot .wd-aiw-mode { max-width: 120px; }
}
/* ④ 全稿 AI 审读确认卡：同样放进右侧抽屉层（与提交历史 / 文献详情 / AI 写作同层），不再贴按钮浮层 */
.wd-aipop-drawer { position: absolute; inset: 0; z-index: var(--wd-z-panel); display: flex; justify-content: flex-end; background: var(--wd-scrim-drawer); -webkit-app-region: no-drag; }
.wd-aipop-drawer .wd-aipop.wd-auditcard { position: relative; width: 420px; max-width: 92vw; height: 100%; max-height: none; display: flex; flex-direction: column; gap: 0; padding: 0; overflow: hidden; border: 0; border-left: 1px solid var(--wd-border); border-radius: 0; background: var(--wd-panel); box-shadow: var(--wd-shadow-drawer); container-type: inline-size; container-name: wd-auditcard; }
@container wd-auditcard (max-width: 360px) { .wd-aipop-drawer .wd-ac-checks { grid-template-columns: 1fr; } .wd-aipop-drawer .wd-dc-head { flex-wrap: wrap; } .wd-aipop-drawer .wd-dc-model { max-width: 140px; } .wd-aipop-drawer .wd-audit-drawer-body { padding: var(--wd-s-3); } }
.wd-audit-drawer-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--wd-s-3); padding: var(--wd-s-4); }
.wd-aiw-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-panel); }
.wd-aiw-titlewrap { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: var(--wd-s-1); }
.wd-aiw-mark { flex: none; display: inline-flex; align-items: center; justify-content: center; color: var(--wd-ai); }
.wd-aiw-title { flex: none; font-size: var(--wd-fs-ui); font-weight: 600; letter-spacing: .01em; }
.wd-aiw-target { flex: 0 1 auto; min-width: 0; height: var(--wd-ctl-h-sm); display: inline-flex; align-items: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 var(--wd-s-1); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font-size: var(--wd-fs-pane); }
.wd-aiw-head-right { flex: none; display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; }
.wd-aiw-model { max-width: 128px; height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border-color: var(--wd-border-soft); font-size: var(--wd-fs-micro); color: var(--wd-text2); }
.wd-aiw-statusbar { flex: none; display: flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg1); font-size: var(--wd-fs-tiny); color: var(--wd-text3); }
.wd-aiw-action-tag { flex: none; padding: var(--wd-s-1) var(--wd-s-2); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-micro); font-weight: 500; }
.wd-aiw-modelinfo { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aiw-live { margin-left: auto; flex: none; color: var(--wd-ai); }
.wd-aiw-live.is-ok { color: var(--wd-ok); }
.wd-aiw-config, .wd-aiw-preview { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: var(--wd-s-3); padding: var(--wd-s-3); overflow-y: auto; }
.wd-aiw-acts-wrap { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-aiw-group { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); }
.wd-aiw-group-t { font-size: var(--wd-fs-caption); font-weight: 600; color: var(--wd-text2); letter-spacing: .01em; }
.wd-aiw-acts { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); }
.wd-aiw-act { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); line-height: 1; cursor: pointer; transition: border-color var(--wd-dur) var(--wd-ease), background var(--wd-dur) var(--wd-ease), color var(--wd-dur) var(--wd-ease); }
.wd-aiw-act:hover { border-color: var(--wd-accent-ring); color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-aiw-act.is-on { border-color: var(--wd-accent-ring); background: var(--wd-accent-soft); color: var(--wd-accent); font-weight: 500; }
.wd-aiw-act:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-aiw-act:disabled { opacity: .45; cursor: not-allowed; }
.wd-aiw-selcount { flex: none; font-size: var(--wd-fs-tiny); color: var(--wd-text3); white-space: nowrap; }
.wd-rich-pm .wd-aiw-body-hl { background: var(--wd-accent-soft); border-radius: var(--wd-r-xs); }
.wd-aiw-selcard { flex: none; display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); }
.wd-aiw-selcard-head { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); }
.wd-aiw-selcard-label { font-size: var(--wd-fs-tiny); color: var(--wd-text3); letter-spacing: .02em; }
.wd-aiw-selcard-count { font-size: var(--wd-fs-tiny); color: var(--wd-text3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.wd-aiw-selcard-body { position: relative; }
.wd-aiw-selcard-text { margin: 0; max-height: calc(1.55em * 10); overflow: hidden; white-space: pre-wrap; overflow-wrap: anywhere; font-family: var(--wd-font-body); font-size: var(--wd-fs-caption); line-height: 1.55; color: var(--wd-text); }
.wd-aiw-selcard.is-expanded .wd-aiw-selcard-text { max-height: 38vh; overflow-y: auto; }
.wd-aiw-selcard-fade { position: absolute; left: 0; right: 0; bottom: 0; height: calc(var(--wd-s-3) * 2); background: linear-gradient(to bottom, transparent, var(--wd-bg1)); pointer-events: none; }
.wd-aiw-selcard-toggle { flex: none; align-self: flex-start; }
.wd-aiw-field { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aiw-field-head { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); }
.wd-aiw-field-t { font-size: var(--wd-fs-caption); font-weight: 600; color: var(--wd-text2); }
.wd-aiw-req-count { flex: none; font-size: var(--wd-fs-tiny); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-aiw-field-err { display: none; align-items: center; gap: var(--wd-s-1); color: var(--wd-err); font-size: var(--wd-fs-tiny); line-height: 1.4; }
.wd-aiw-field-err.is-on { display: flex; }
.wd-aiw-field-err svg { flex: none; }
.wd-aiw-req { width: 100%; min-height: calc(var(--wd-ctl-h) * 2); padding: var(--wd-s-2) var(--wd-s-3); border-radius: var(--wd-r-sm); background: var(--wd-bg1); font-size: var(--wd-fs-pane); line-height: 1.6; resize: vertical; }
.wd-aiw-hint { display: flex; align-items: flex-start; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); color: var(--wd-text2); font-size: var(--wd-fs-caption); line-height: 1.55; }
.wd-aiw-hint svg { flex: none; margin-top: var(--wd-s-1); color: var(--wd-text3); }
.wd-aiw-emptyhint { border-color: transparent; background: var(--wd-accent-soft); color: var(--wd-text2); }
.wd-aiw-foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); flex-wrap: wrap; margin-top: auto; padding-top: var(--wd-s-2); border-top: 1px solid var(--wd-border-soft); }
.wd-aiw-foot .wd-btn { height: var(--wd-ctl-h); padding: 0 var(--wd-s-3); gap: var(--wd-s-1); border-radius: var(--wd-r-sm); font-size: var(--wd-fs-pane); }
.wd-aiw-foot-left, .wd-aiw-foot-right { display: flex; align-items: center; gap: var(--wd-s-1); flex-wrap: wrap; }
.wd-aiw-foot-right { margin-left: auto; }
.wd-aiw-mode-row { display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-tiny); color: var(--wd-text3); white-space: nowrap; }
.wd-aiw-mode { max-width: 148px; height: var(--wd-ctl-h-sm); font-size: var(--wd-fs-tiny); }
.wd-aiw-msg { flex: none; display: flex; align-items: flex-start; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); font-size: var(--wd-fs-caption); line-height: 1.5; }
.wd-aiw-msg svg { flex: none; margin-top: var(--wd-s-1); }
.wd-aiw-msg.is-err { border-color: var(--wd-err); background: var(--wd-error-soft); color: var(--wd-err); }
.wd-aiw-msg.is-warn { border-color: var(--wd-warn); background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-aiw-msg.is-ok { border-color: var(--wd-ok); background: var(--wd-ok-soft); color: var(--wd-ok); }
.wd-aiw-warns { flex: none; display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-warn); border-radius: var(--wd-r-md); background: var(--wd-warn-soft); color: var(--wd-warn); font-size: var(--wd-fs-caption); line-height: 1.5; }
.wd-aiw-warnline { display: flex; align-items: flex-start; gap: var(--wd-s-1); }
.wd-aiw-warnline svg { flex: none; margin-top: var(--wd-s-1); }
.wd-aiw-warnline.is-err { color: var(--wd-err); }
.wd-aiw-stats { flex: none; display: flex; align-items: center; gap: var(--wd-s-1); flex-wrap: wrap; }
.wd-aiw-stat { display: inline-flex; align-items: center; height: 22px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg1); color: var(--wd-text2); font-size: var(--wd-fs-micro); font-variant-numeric: tabular-nums; }
.wd-aiw-stat.is-warn { border-color: var(--wd-warn); background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-aiw-text { flex: 1 1 auto; min-height: 160px; max-height: 360px; margin: 0; padding: var(--wd-s-3); overflow: auto; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); color: var(--wd-text); font-family: var(--wd-font-body); font-size: var(--wd-fs-caption); line-height: var(--wd-lh-body); white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 2; }
.wd-aiw-text:focus-visible { outline: none; border-color: var(--wd-accent-ring); box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-aiw-diff { flex: 1 1 auto; min-height: 160px; max-height: 360px; padding: var(--wd-s-3); overflow: auto; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); color: var(--wd-text); font-family: var(--wd-font-body); font-size: var(--wd-fs-caption); line-height: var(--wd-lh-body); }
.wd-aiw-diff:focus-visible { outline: none; border-color: var(--wd-accent-ring); box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-aiw-diff.is-same { display: flex; align-items: center; gap: var(--wd-s-1); color: var(--wd-text2); }
.wd-aiw-diff.is-same svg { flex: none; color: var(--wd-ok); }
.wd-aiw-diff-legend { display: flex; align-items: center; gap: var(--wd-s-1); margin-bottom: var(--wd-s-2); color: var(--wd-text3); font-size: var(--wd-fs-tiny); }
.wd-aiw-diff-tag { padding: var(--wd-s-1) var(--wd-s-1); border-radius: var(--wd-r-xs); }
.wd-aiw-diff-tag.is-del { background: var(--wd-error-soft); color: var(--wd-err); }
.wd-aiw-diff-tag.is-add { background: var(--wd-ok-soft); color: var(--wd-ok); }
.wd-aiw-diff-body { white-space: pre-wrap; overflow-wrap: anywhere; }
.wd-aiw-diff-del { background: var(--wd-error-soft); color: var(--wd-err); text-decoration: line-through; }
.wd-aiw-diff-add { background: var(--wd-diff-add-bg); text-decoration: underline; text-underline-offset: 2px; }
.wd-aiw-draftwrap { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-aiw-draft-tabs { flex: none; display: flex; align-items: center; gap: var(--wd-s-1); }
.wd-aiw-draft-tab.is-on { border-color: var(--wd-accent); color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-aiw-draft { flex: 1 1 auto; width: 100%; min-height: 160px; max-height: 320px; resize: vertical; white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 2; }
.wd-aiw-draft-meta { flex: none; display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); min-height: var(--wd-s-8); }
.wd-aiw-restore[hidden] { display: none; }
.wd-aiw-validate-host { display: flex; align-items: center; min-height: var(--wd-s-u6); }
.wd-aiw-validate { font-size: var(--wd-fs-tiny); line-height: 1.5; color: var(--wd-text3); }
.wd-aiw-validate.is-hidden { visibility: hidden; }
.wd-aiw-validate.is-err { color: var(--wd-warn); }
.wd-plan-aiw-btn { flex: none; }
@media (prefers-reduced-motion: reduce) { .wd-aiw-act { transition: none; } }

/* —— 右栏统一卡片与工具区（② 我的笔记 / 文献批注 / AI 对话、①③ 文献批注共享；见 docs/视觉规范.md） —— */
.wd-rp-card { padding: var(--wd-s-3); border: 1px solid transparent; border-left: 2px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); transition: var(--wd-t); }
.wd-rp-card:hover { background: var(--wd-hover); }
.wd-rp-main { flex: 1 1 auto; min-width: 0; }
.wd-rp-card .t, .wd-rp-card .wd-lit-anno-quote { font-size: var(--wd-fs-ui); font-weight: 500; line-height: 1.5; color: var(--wd-text); word-break: break-word; }
.wd-rp-card .x, .wd-rp-card .wd-lit-anno-comment { font-size: var(--wd-fs-pane); line-height: 1.5; color: var(--wd-text2); margin-top: var(--wd-s-1); word-break: break-word; }
.wd-rp-card .wd-rp-badges { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1); margin-top: var(--wd-s-2); }
.wd-rp-card .wd-rp-badges:empty { display: none; }
.wd-rp-card .wd-rp-foot { display: flex; align-items: center; flex-wrap: nowrap; gap: var(--wd-s-2); margin-top: var(--wd-s-2); }
.wd-rp-card .wd-rp-meta { flex: 1 1 0; min-width: 0; display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.45; }
.wd-rp-card .wd-rp-acts { flex: 0 0 auto; display: flex; align-items: center; justify-content: flex-end; flex-wrap: nowrap; gap: var(--wd-s-2); margin-left: auto; }
.wd-rp-card .wd-rp-acts .wd-btn { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); gap: var(--wd-s-1); font-size: var(--wd-fs-pane); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); color: var(--wd-text2); line-height: 1; white-space: nowrap; }
/* 右栏页脚文字按钮（挂到本章 / 插入）：宽度随内容，不再继承旧列表行尾图标钮 .wd-li-link 的 22px 定宽；描边小钮 + 已挂状态浅蓝胶囊 */
.wd-rp-card .wd-rp-acts .wd-btn.wd-rp-action { flex: none; width: auto; height: var(--wd-ctl-h-sm); margin: 0; padding: 0 var(--wd-s-2); gap: var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); color: var(--wd-text2); font-size: var(--wd-fs-pane); font-weight: 500; line-height: 1; white-space: nowrap; opacity: 1; }
.wd-rp-card .wd-rp-acts .wd-btn.wd-rp-action:hover { color: var(--wd-text); background: var(--wd-hover); }
.wd-rp-card .wd-rp-acts .wd-btn.wd-rp-action.linked { color: var(--wd-accent); background: var(--wd-accent-soft); border-color: transparent; }
.wd-rp-card .wd-rp-acts .wd-btn.wd-rp-action.linked:hover { background: var(--wd-sel-bg); }
.wd-rp-card .wd-rp-acts .wd-zlink { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1; gap: var(--wd-s-1); white-space: nowrap; }
.wd-rp-card .wd-rp-acts .wd-iconbtn { width: var(--wd-ctl-h-sm); height: var(--wd-ctl-h-sm); opacity: .8; }
.wd-rp-card .wd-rp-acts .wd-iconbtn:hover { opacity: 1; }
/* 右栏卡片里的「用默认应用打开」小钮：常显、与文字按钮同高描边，不再靠 hover 才出现 */
.wd-rp-card .wd-rp-acts .wd-iconbtn.wd-note-open { flex: none; width: var(--wd-ctl-h-sm); height: var(--wd-ctl-h-sm); margin-top: 0; opacity: .68; pointer-events: auto; color: var(--wd-text2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); }
.wd-rp-card .wd-rp-acts .wd-iconbtn.wd-note-open:hover, .wd-rp-card .wd-rp-acts .wd-iconbtn.wd-note-open:focus-visible { opacity: 1; color: var(--wd-accent); background: var(--wd-hover); }
.wd-rp-card .wd-rp-when { margin-left: 0; white-space: nowrap; }
.wd-lit-anno-foot.wd-rp-foot { flex-wrap: wrap; align-items: center; row-gap: var(--wd-s-2); column-gap: var(--wd-s-2); }
.wd-lit-anno-foot.wd-rp-foot .wd-rp-meta { flex: 0 1 auto; }
.wd-lit-anno-foot.wd-rp-foot .wd-rp-acts { flex: 1 1 auto; max-width: 100%; }
.wd-org-row.wd-rp-card { gap: var(--wd-s-2); }
.wd-org-pool .wd-org-row.wd-rp-card { margin-bottom: var(--wd-s-2); }
.wd-org-pool .wd-org-row.wd-rp-card:last-child { margin-bottom: 0; }
/* ② 右栏素材池卡片瘦身（仅限 .wd-org-pool，不动 ①③ 共用的 .wd-rp-card 外壳）：主行 ≤2 行、来源与徽标合并一行、页脚只留时间与动作 */
.wd-org-pool .wd-org-row.wd-rp-card { padding: var(--wd-s-2); gap: var(--wd-s-2); }
.wd-org-pool .wd-org-row.wd-rp-card .t { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-org-pool .wd-rp-subline { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; margin-top: var(--wd-s-1); }
.wd-org-pool .wd-rp-subline .wd-note-srcline { flex: 0 1 auto; min-width: 0; margin-top: 0; }
.wd-org-pool .wd-rp-subline .wd-rp-badges { flex: 0 0 auto; margin-top: 0; flex-wrap: nowrap; }
.wd-org-pool .wd-org-row.wd-rp-card .wd-note-preview { margin-top: var(--wd-s-1); display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
.wd-org-pool .wd-org-row.wd-rp-card .wd-rp-foot { margin-top: var(--wd-s-1); }
.wd-org-pool .wd-org-row.wd-rp-card .wd-rp-meta { flex-wrap: nowrap; overflow: hidden; white-space: nowrap; }
.wd-org-pool .wd-notes-tools .wd-left-tools,
.wd-org-pool .wd-notes-tools .wd-rp-searchrow { gap: var(--wd-s-1); }
.wd-org-pool .wd-org-row.wd-rp-card .wd-rp-acts .wd-btn.wd-rp-unlink { opacity: 0; pointer-events: none; }
.wd-org-pool .wd-org-row.wd-rp-card:hover .wd-rp-acts .wd-btn.wd-rp-unlink,
.wd-org-pool .wd-org-row.wd-rp-card:focus-within .wd-rp-acts .wd-btn.wd-rp-unlink { opacity: 1; pointer-events: auto; }
.wd-org-row.in-chapter.wd-rp-card { border-left-color: var(--wd-accent); box-shadow: none; }
.wd-org-row.active.wd-rp-card { background: var(--wd-sel-bg); box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
.wd-rp-card .wd-li-link { opacity: 1; }
.wd-lit-anno-entry.wd-rp-card { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-3); }
.wd-rp-card > .wd-drag-handle { margin-left: 0; }
.wd-rp-card.wd-lit-row { position: relative; display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-3) calc(var(--wd-s-5) * 2) var(--wd-s-3) var(--wd-s-3); }
.wd-rp-card .wd-lit-acts { top: var(--wd-s-2); right: var(--wd-s-2); opacity: .85; background: transparent; }
.wd-rp-card .wd-lit-acts .wd-rp-iconbtn { width: var(--wd-ctl-h-sm); height: var(--wd-ctl-h-sm); color: var(--wd-text2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); opacity: .8; }
.wd-rp-card .wd-lit-acts .wd-rp-iconbtn:hover, .wd-rp-card .wd-lit-acts .wd-rp-iconbtn:focus-visible { opacity: 1; color: var(--wd-accent); border-color: var(--wd-accent-ring); background: var(--wd-hover); }
.wd-rp-card:hover .wd-lit-acts, .wd-rp-card:focus-within .wd-lit-acts { opacity: 1; }
.wd-rp-card .wd-lit-anno-acts .wd-btn, .wd-rp-card .wd-lit-anno-acts .wd-zlink { font-size: var(--wd-fs-pane); }
.wd-rp-card .wd-lit-anno-acts .wd-btn, .wd-rp-card .wd-lit-anno-acts .wd-zlink { height: var(--wd-ctl-h-sm); min-height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); gap: var(--wd-s-1); font-size: var(--wd-fs-pane); line-height: 1; }
.wd-root[data-density="compact"] .wd-rp-card .wd-rp-acts .wd-btn, .wd-root[data-density="compact"] .wd-rp-card .wd-lit-anno-acts .wd-btn { height: var(--wd-ctl-h-sm); min-height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); font-size: var(--wd-fs-pane); }
/* —— ③ 章节 / ④ 全稿右栏统一（第三批）：分段页签下 = 固定工具行 + 独立滚动卡片列表；注释与引用卡套 .wd-rp-card —— */
.wd-mat-body.wd-rp-host, .wd-side-body.wd-rp-host { padding: 0; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
.wd-rp-host > .wd-rp-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-3) var(--wd-s-4); }
.wd-mat-body.wd-rp-host > .wd-rp-scroll { padding-left: var(--wd-s-3); padding-right: var(--wd-s-3); padding-bottom: var(--wd-s-2); }
.wd-side-body.wd-rp-host > .wd-rp-scroll { padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-5); gap: var(--wd-s-4); }
/* 注释卡：与 ② 我的笔记 / 文献批注同壳（左色条 + 浅底圆角），引文在上作为定位线索，注释正文为主行，底部右侧统一按钮 */
.wd-comment-card.wd-rp-card { gap: 0; padding: var(--wd-s-3); border: 1px solid transparent; border-left: 2px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); }
.wd-comment-card.wd-rp-card:hover { border-color: transparent; border-left-color: var(--wd-border); background: var(--wd-hover); }
.wd-comment-card.wd-rp-card.on { border-color: transparent; border-left-color: var(--wd-accent); background: var(--wd-sel-bg); box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
.wd-comment-card.wd-rp-card.on:hover { background: var(--wd-sel-bg); }
.wd-comment-card.wd-rp-card.orphan { border-left-color: var(--wd-warn); }
/* 卡片层次：注号徽标 → 注释正文（主行）→ 引文线索（辅助）→ 元信息 + 动作页脚 */
.wd-comment-card.wd-rp-card .wd-comment-top { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-1); margin-bottom: var(--wd-s-1); }
.wd-comment-card.wd-rp-card .wd-comment-badge { display: inline-flex; align-items: center; height: 18px; padding: 0 var(--wd-s-2); border: 0; border-radius: var(--wd-r-xs); background: var(--wd-bg2); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-micro); font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1; white-space: nowrap; cursor: pointer; }
.wd-comment-card.wd-rp-card .wd-comment-badge:hover { background: var(--wd-accent-soft); color: var(--wd-accent); text-decoration: none; }
.wd-comment-card.wd-rp-card .wd-comment-badge.orphan { background: var(--wd-warn-soft); color: var(--wd-warn); cursor: default; }
.wd-comment-card.wd-rp-card .wd-comment-text.wd-comment-rendered { display: block; min-height: 0; padding: 0; border: 0; border-radius: 0; background: transparent; color: var(--wd-text); font-size: var(--wd-fs-ui); font-weight: 500; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; cursor: pointer; }
.wd-comment-card.wd-rp-card .wd-comment-text.wd-comment-rendered:hover { background: transparent; color: var(--wd-text); }
.wd-comment-card.wd-rp-card .wd-comment-text.wd-comment-rendered:focus, .wd-comment-card.wd-rp-card .wd-comment-text.wd-comment-rendered:focus-visible { border: 0; background: transparent; box-shadow: none; outline: none; }
.wd-comment-card.wd-rp-card .wd-comment-text.wd-comment-rendered:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-comment-card.wd-rp-card .wd-comment-text.wd-comment-rendered.is-empty { color: var(--wd-text3); font-style: italic; font-weight: 400; }
.wd-comment-card.wd-rp-card .wd-comment-quote { flex: none; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; margin-top: var(--wd-s-1); padding: 0 0 0 var(--wd-s-2); border: 0; border-left: 2px solid var(--wd-border-soft); font-size: var(--wd-fs-pane); line-height: 1.5; color: var(--wd-text3); overflow-wrap: anywhere; }
.wd-comment-card.wd-rp-card .wd-comment-foot.wd-rp-foot { margin-top: var(--wd-s-2); align-items: center; min-height: 0; }
.wd-comment-card.wd-rp-card .wd-comment-markmeta { font-size: var(--wd-fs-pane); color: var(--wd-text3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.wd-comment-card.wd-rp-card .wd-rp-acts .wd-btn { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); gap: var(--wd-s-1); font-size: var(--wd-fs-pane); }
.wd-root[data-density="compact"] .wd-comment-card .wd-rp-acts .wd-btn { height: var(--wd-ctl-h-sm); font-size: var(--wd-fs-pane); }
.wd-comment-card.wd-rp-card .wd-rp-acts .wd-iconbtn.wd-comment-delbtn { flex: none; width: var(--wd-ctl-h-sm); height: var(--wd-ctl-h-sm); opacity: .68; pointer-events: auto; color: var(--wd-text2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); }
.wd-comment-card.wd-rp-card .wd-rp-acts .wd-iconbtn.wd-comment-delbtn:hover, .wd-comment-card.wd-rp-card .wd-rp-acts .wd-iconbtn.wd-comment-delbtn:focus-visible { opacity: 1; color: var(--wd-error); background: var(--wd-error-soft); border-color: transparent; }
/* 引用卡：套统一卡片外壳，字号 / 间距与笔记、批注卡一致；需处理项用左侧警示色条区分 */
.wd-cite-item.wd-rp-card { padding: 0; border: 1px solid transparent; border-left: 2px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); box-shadow: none; overflow: hidden; }
.wd-cite-item.wd-rp-card:hover { border-color: transparent; border-left-color: var(--wd-border); background: var(--wd-hover); box-shadow: none; }
.wd-cite-item.wd-rp-card.is-missing, .wd-cite-item.wd-rp-card.is-unassigned { border-left-color: var(--wd-warn); }
.wd-cite-item.wd-rp-card.is-cite-target { border-color: transparent; border-left-color: var(--wd-accent); background: var(--wd-sel-bg); box-shadow: 0 0 0 2px var(--wd-sel-ring); }
.wd-cite-item.wd-rp-card .wd-cite-row { padding: var(--wd-s-3); }
.wd-cite-item.wd-rp-card .wd-cite-no { margin-top: var(--wd-s-1); }
.wd-cite-item.wd-rp-card .wd-cite-title { font-size: var(--wd-fs-ui); font-weight: 500; line-height: 1.5; }
.wd-cite-item.wd-rp-card .wd-cite-meta, .wd-cite-item.wd-rp-card .wd-cite-chapters { font-size: var(--wd-fs-pane); line-height: 1.45; }
.wd-cite-item.wd-rp-card .wd-cite-toggle { padding: var(--wd-s-2) var(--wd-s-3); font-size: var(--wd-fs-pane); border-top: 1px solid var(--wd-border-soft); }

/* ═══ 本轮统一：滚动边界回弹 / 右栏节奏 / 目录左栏视觉 ═══ */
/* 滚动回弹：回弹只位移「内容子元素」，滚动容器与滚动条始终固定在原位。
 * 位移由 JS 直接写直接子元素的内联 translate（独立属性，不进 --wd-t 里 transform 过渡、不覆盖子元素自身 transform；
 * 不走会向下继承的 CSS 变量，避免 85 条批注这类重列表每帧重算整棵子树样式而掉到 30Hz），
 * 不写死作用域在 .wd-app 内：挂在 body 上的弹窗 / 抽屉 / 浮层滚动区共用同一套回弹。 */
.wd-app .wd-scroll, .wd-app .wd-tree, .wd-app .wd-paper-scroll, .wd-app .wd-body-scroll, .wd-app .wd-plan-paper,
.wd-app .wd-org-list, .wd-app .wd-lit-anno-scroll, .wd-app .wd-lit-results, .wd-app .wd-rp-scroll,
.wd-app .wd-settings-panel, .wd-app .wd-aw-src-body { overscroll-behavior: auto; }
.is-overscroll { overscroll-behavior-y: none; }
.is-overscroll > * { will-change: transform; }
.wd-paper-scroll.is-overscroll,
.wd-body-scroll.is-overscroll { scrollbar-color: var(--wd-border) transparent; }
.wd-paper-scroll.is-overscroll::-webkit-scrollbar-thumb,
.wd-body-scroll.is-overscroll::-webkit-scrollbar-thumb { background: var(--wd-border); background-clip: padding-box; }

/* 右栏统一节奏：栏头 12 / 12 / 8；页签与工具行左右各 12、底部 8；滚动列表左右 12；卡片纵向间距 8。 */
.wd-mat-head.wd-side-head.wd-pane-head-u,
.wd-org-head,
.wd-lib-right > .wd-lib-right-head { padding: var(--wd-s-3) var(--wd-s-3) var(--wd-s-2); gap: var(--wd-s-2); }
.wd-mat-tabs,
.wd-org-pool .wd-board-typeseg { margin: 0 var(--wd-s-3) var(--wd-s-2); }
.wd-org-pool .wd-board-typeseg { display: flex; }
.wd-left-tools,
.wd-org-pool .wd-left-tools { padding: 0 var(--wd-s-3) var(--wd-s-2); }
.wd-mat-body.wd-rp-host,
.wd-side-body.wd-rp-host,
.wd-body-checks > .wd-pane-body.wd-rp-host.wd-side-body { padding: 0; gap: 0; }
.wd-rp-host > .wd-rp-scroll,
.wd-mat-body.wd-rp-host > .wd-rp-scroll,
.wd-side-body.wd-rp-host > .wd-rp-scroll { padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-3); gap: var(--wd-s-2); }
.wd-comments-list { gap: var(--wd-s-2); }
.wd-org-list { padding: var(--wd-s-1) var(--wd-s-3) var(--wd-s-3); }
.wd-org-pool .wd-org-row.wd-rp-card { margin-bottom: var(--wd-s-2); }
.wd-org-pool .wd-org-row.wd-rp-card:last-child { margin-bottom: 0; }
.wd-left-tools, .wd-org-pool .wd-pool-tools,
.wd-lit-tools, .wd-annolib-tools { gap: var(--wd-s-2); }

/* 文献批注面板：②③ 由宿主左右留白，① 由 .wd-refanno-pane 留白；内部统一 12px，不再层层叠加。 */
.wd-mat-body.wd-lit-host { padding: var(--wd-s-1) 0 0; }
.wd-lib-right > .wd-lib-detail.wd-refanno-pane { padding: 0; }
.wd-lit-fixed { padding: 0 var(--wd-s-3); }
.wd-lit-tools { padding: 0 0 var(--wd-s-2); }
.wd-lit-list { padding: 0 var(--wd-s-3) var(--wd-s-2); gap: var(--wd-s-2); }
.wd-lit-anno-head { padding: var(--wd-s-2) 0 var(--wd-s-3); margin-bottom: 0; gap: var(--wd-s-1); }
.wd-lit-anno-list { padding: 0 var(--wd-s-3) var(--wd-s-3); gap: var(--wd-s-2); }
.wd-annolib-tools { padding: 0 0 var(--wd-s-2); }
.wd-annolib-selbar { margin: 0 0 var(--wd-s-2); }
.wd-lit-anno-noresult { padding: var(--wd-s-3) 0; }

/* ═══ 右栏卡片与详情面板统一收口（留白对称、按钮同高同族、换行稳定） ═══ */
/* 紧凑密度下右栏卡片页脚与详情按钮仍保持 --wd-ctl-h-sm（26px）与 --wd-fs-pane，避免与 .wd-zlink 一高一矮 */
.wd-root[data-density="compact"] .wd-pane-detail-acts.wd-note-head .wd-btn,
.wd-root[data-density="compact"] .wd-note-foot .wd-btn,
.wd-root[data-density="compact"] .wd-aw-card-foot .wd-btn,
.wd-root[data-density="compact"] .wd-chats-detail-actions .wd-btn { height: var(--wd-ctl-h-sm); font-size: var(--wd-fs-pane); }

/* 详情外层面板头：返回按钮与 12px 内缘对齐，右侧动作按钮同高、描边一致 */
.wd-pane-head-u .wd-pane-back { margin-left: calc(-1 * var(--wd-s-1)); padding-left: var(--wd-s-1); }
.wd-pane-detail-acts.wd-note-head { flex: 0 0 auto; gap: var(--wd-s-1); }
.wd-pane-detail-acts.wd-note-head .wd-btn-sm,
.wd-pane-detail-acts.wd-note-head .wd-iconbtn.wd-note-ai-menu-btn,
.wd-pane-detail-acts.wd-note-head .wd-note-refs-btn { height: var(--wd-ctl-h-sm); font-size: var(--wd-fs-pane); flex: none; }
.wd-pane-detail-acts.wd-note-head .wd-btn-sm { padding: 0 var(--wd-s-2); }
.wd-pane-detail-acts.wd-note-head .wd-iconbtn.wd-note-more-btn { flex: none; width: var(--wd-ctl-h-sm); height: var(--wd-ctl-h-sm); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); color: var(--wd-text2); }

/* 笔记详情页脚：左组（整理 / 挂章节）+ 右组（保存状态 / 外部打开）原子成组，换行不随机漂移；次要动作统一收进头部「更多」菜单 */
.wd-note-detail .wd-note-foot { justify-content: space-between; flex-wrap: wrap; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); }
.wd-note-foot-left, .wd-note-foot-right { display: flex; align-items: center; flex-wrap: nowrap; gap: var(--wd-s-2); min-width: 0; }
.wd-note-foot-right { margin-left: auto; }
.wd-note-foot-right .wd-note-savehint { flex: 0 1 auto; max-width: 10em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-note-foot .wd-btn { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); font-size: var(--wd-fs-pane); border-radius: var(--wd-r-sm); white-space: nowrap; }
.wd-lib-detail-body { padding: var(--wd-s-3); }

/* 目录左栏（③ 章节目录 / ② 大纲目录 / ④ 全稿目录共用）：顶部进度卡留出呼吸空间；
 * 目录树给一条常显、看得见也点得着的滚动条——11px 槽 + 7px 拇指，默认 55% 文字灰，
 * 鼠标进左栏加深到 68%，直接悬停拇指 85%；scrollbar-gutter 稳定保留槽宽，出现 / 消失不抖字。 */
.wd-outline-progress { flex-direction: column; align-items: stretch; margin: 0 var(--wd-s-3) var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); gap: var(--wd-s-2); }
.wd-outline-progress-line { display: flex; align-items: baseline; justify-content: space-between; gap: var(--wd-s-2); min-width: 0; }
.wd-outline-progress-text { flex: 0 0 auto; font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-outline-progress b { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text2); white-space: nowrap; font-variant-numeric: tabular-nums; }
/* 进度条两段叠加：规划浅色底段 + 正文深色段（左起对齐，深色盖在浅色上） */
.wd-outline-progress-bar { position: relative; }
.wd-outline-progress-bar i { position: absolute; left: 0; top: 0; }
.wd-outline-progress-bar i.is-plan { background: var(--wd-accent); opacity: .26; }
.wd-outline-progress-bar i.is-body { background: var(--wd-accent); opacity: .82; }
.wd-outline .wd-tree, .wd-org-outline .wd-tree { padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-4); overflow-y: auto; scrollbar-gutter: stable; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--wd-text3) 55%, transparent) transparent; }
.wd-outline .wd-tree::-webkit-scrollbar, .wd-org-outline .wd-tree::-webkit-scrollbar { width: 11px; }
.wd-outline .wd-tree::-webkit-scrollbar-track, .wd-org-outline .wd-tree::-webkit-scrollbar-track { background: transparent; }
.wd-outline .wd-tree::-webkit-scrollbar-thumb, .wd-org-outline .wd-tree::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--wd-text3) 55%, transparent); border-radius: 999px; border: 2px solid transparent; background-clip: padding-box; }
.wd-outline:hover .wd-tree::-webkit-scrollbar-thumb, .wd-org-outline:hover .wd-tree::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--wd-text3) 68%, transparent); background-clip: padding-box; }
.wd-outline .wd-tree::-webkit-scrollbar-thumb:hover, .wd-org-outline .wd-tree::-webkit-scrollbar-thumb:hover { background: color-mix(in srgb, var(--wd-text3) 85%, transparent); background-clip: padding-box; }
.wd-tree .wd-node-grip { opacity: .28; }
.wd-tree .wd-node-row:hover .wd-node-grip, .wd-tree .wd-node-row:focus-within .wd-node-grip { opacity: .85; }

/* 从规划稿夹注跳到右栏文献批注时，短暂高亮目标文献 / 批注头卡，便于一眼对上。 */
.wd-lit-anno-head.is-cite-target,
.wd-lit-row.is-cite-target { border-color: var(--wd-accent); background: var(--wd-sel-bg); box-shadow: 0 0 0 2px var(--wd-sel-ring); transition: background var(--wd-dur-2) var(--wd-ease), box-shadow var(--wd-dur-2) var(--wd-ease); }


/* AI 助手页视觉与排版统一收口（三栏助手页为主，引用 chip 与消息操作按钮同步覆盖抽屉；压过 .wd-app button 重置与紧凑密度 24px 规则） */
/* 1) 左栏：对话标题 + 通栏主按钮「新对话」+ 带图标搜索 + 时间分组会话卡 */
.wd-aw-st-left .wd-aw-st-lefthead { padding: var(--wd-s-3) var(--wd-s-3) var(--wd-s-2); margin-bottom: 0; align-items: center; }
.wd-aw-st-left .wd-aw-st-lefttitle { display: inline-flex; align-items: center; font-size: var(--wd-fs-ui); font-weight: 650; letter-spacing: .2px; color: var(--wd-text); }
.wd-aw-st-left .wd-aw-st-count { margin-left: var(--wd-s-1); padding: 0 var(--wd-s-1); border-radius: 999px; background: var(--wd-bg2); color: var(--wd-text2); font-size: var(--wd-fs-caption); font-weight: 500; line-height: 1.5; }
.wd-root .wd-aw-st .wd-aw-st-new.wd-btn { display: inline-flex; align-items: center; justify-content: center; align-self: stretch; flex: 0 0 auto; height: var(--wd-ctl-h); min-height: var(--wd-ctl-h); margin: var(--wd-s-1) var(--wd-s-3) var(--wd-s-2); padding: 0 var(--wd-s-3); gap: var(--wd-s-1); border: 1px solid var(--wd-accent); border-radius: var(--wd-r-sm); background: var(--wd-accent); color: var(--wd-on-accent) !important; font-size: var(--wd-fs-ui); font-weight: 600; box-shadow: var(--wd-shadow-1); }
.wd-root .wd-aw-st .wd-aw-st-new.wd-btn:hover:not(:disabled) { background: var(--wd-accent); border-color: var(--wd-accent); filter: brightness(1.06); color: var(--wd-on-accent) !important; }
.wd-root .wd-aw-st .wd-aw-st-new.wd-btn:active:not(:disabled) { filter: brightness(.96); }
.wd-aw-st-searchwrap { position: relative; flex: 0 0 auto; margin: 0 var(--wd-s-3) var(--wd-s-2); }
.wd-aw-st-searchwrap .wd-aw-st-search { box-sizing: border-box; width: 100%; height: var(--wd-ctl-h-sm); margin: 0; padding: 0 var(--wd-s-2) 0 var(--wd-s-6); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); color: var(--wd-text); font-size: var(--wd-fs-pane); }
.wd-aw-st-searchwrap .wd-aw-st-search:focus { border-color: var(--wd-accent); background: var(--wd-bg); box-shadow: 0 0 0 var(--wd-s-u2) var(--wd-accent-soft); }
.wd-aw-st-search-ic { position: absolute; left: var(--wd-s-2); top: 50%; transform: translateY(-50%); display: inline-flex; color: var(--wd-text3); pointer-events: none; }
.wd-aw-st-left .wd-aw-st-sesslist { gap: var(--wd-s-1); padding: 0 var(--wd-s-2) var(--wd-s-3); }
.wd-aw-st-grouphead { flex: 0 0 auto; padding: var(--wd-s-3) var(--wd-s-2) var(--wd-s-1); font-size: var(--wd-fs-caption); font-weight: 600; line-height: 1.3; color: var(--wd-text3); user-select: none; }
.wd-aw-st-grouphead:first-child { padding-top: var(--wd-s-2); }
.wd-aw-st-left .wd-aw-st-sess { flex: 0 0 auto; display: flex; align-items: center; gap: 0; border: 1px solid transparent; border-radius: var(--wd-r-sm); background: transparent; box-shadow: none; transition: var(--wd-t); }
.wd-aw-st-left .wd-aw-st-sess:hover { background: var(--wd-hover); border-color: transparent; }
.wd-aw-st-left .wd-aw-st-sess.is-on { background: var(--wd-sel-bg); border-color: transparent; box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
.wd-aw-st-left .wd-aw-st-sess-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; align-items: stretch; gap: var(--wd-s-1); padding: var(--wd-s-2); border: 0; border-radius: inherit; background: transparent; text-align: left; }
.wd-aw-st-sess-headline { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; }
.wd-aw-st-pin { flex: 0 0 auto; display: inline-flex; color: var(--wd-accent); }
.wd-aw-st-left .wd-aw-st-sess-title { flex: 1 1 auto; min-width: 0; max-width: 100%; font-size: var(--wd-fs-ui); font-weight: 500; line-height: 1.35; color: var(--wd-text); }
.wd-aw-st-left .wd-aw-st-sess.is-on .wd-aw-st-sess-title { color: var(--wd-accent); font-weight: 600; }
.wd-aw-st-left .wd-aw-st-sess-meta { display: flex; align-items: center; gap: var(--wd-s-2); min-width: 0; font-size: var(--wd-fs-caption); color: var(--wd-text3); line-height: 1.35; font-variant-numeric: tabular-nums; }
.wd-aw-st-sess-preview { flex: 1 1 auto; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.wd-aw-st-sess-count { flex: 0 0 auto; font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; }
.wd-aw-st-left .wd-aw-st-sess-more.wd-iconbtn { flex: 0 0 auto; align-self: center; width: calc(var(--wd-ctl-h-sm) - var(--wd-s-u2)); height: calc(var(--wd-ctl-h-sm) - var(--wd-s-u2)); margin: 0 var(--wd-s-1) 0 var(--wd-s-1); padding: 0; border: 0; border-radius: var(--wd-r-xs); background: transparent; color: var(--wd-text3); opacity: 0; transition: var(--wd-t); }
.wd-aw-st-sess:hover .wd-aw-st-sess-more, .wd-aw-st-sess:focus-within .wd-aw-st-sess-more, .wd-aw-st-sess-more:focus-visible { opacity: 1; }
.wd-aw-st-left .wd-aw-st-sess.is-on .wd-aw-st-sess-more { opacity: .85; }
.wd-app .wd-aw-st-sess-more:hover { background: var(--wd-bg2); color: var(--wd-accent); }

/* 2) 中栏消息流：回合呼吸感、纸感标题层级、列表 / 引用 / 表格 / 代码排版 */
.wd-aw-st .wd-aw-list { gap: var(--wd-s-5); padding-top: var(--wd-s-4); padding-bottom: var(--wd-s-6); }
.wd-aw-st .wd-aw-msg.is-user + .wd-aw-msg.is-assistant { margin-top: calc(-1 * var(--wd-s-2)); }
.wd-aw-st .wd-aw-msg.is-user { padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); }
.wd-aw-st .wd-aw-msg.is-assistant .wd-aw-text { color: var(--wd-text); }
.wd-aw-st .wd-aw-md p { margin: 0 0 var(--wd-s-3); line-height: 1.7; }
.wd-aw-st .wd-aw-md > :first-child { margin-top: 0; }
.wd-aw-st .wd-aw-md > :last-child { margin-bottom: 0; }
.wd-aw-st .wd-aw-md strong { font-weight: 650; color: var(--wd-text); background-image: linear-gradient(transparent 62%, var(--wd-accent-soft) 62%, var(--wd-accent-soft) 94%, transparent 94%); -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.wd-aw-st .wd-aw-md h3 strong, .wd-aw-st .wd-aw-md h4 strong, .wd-aw-st .wd-aw-md h5 strong { background-image: none; }
.wd-aw-st .wd-aw-md h3 { margin: var(--wd-s-5) 0 var(--wd-s-2); padding-bottom: var(--wd-s-2); border-bottom: 1px solid var(--wd-border-soft); font-size: var(--wd-fs-lead); font-weight: 650; line-height: 1.35; letter-spacing: .2px; color: var(--wd-text); }
.wd-aw-st .wd-aw-md h4 { margin: var(--wd-s-4) 0 var(--wd-s-2); font-size: var(--wd-fs-ui); font-weight: 650; line-height: 1.4; color: var(--wd-accent); }
.wd-aw-st .wd-aw-md h5 { margin: var(--wd-s-3) 0 var(--wd-s-1); font-size: var(--wd-fs-ui); font-weight: 650; line-height: 1.4; color: var(--wd-text); }
.wd-aw-st .wd-aw-md ul, .wd-aw-st .wd-aw-md ol { margin: 0 0 var(--wd-s-3); padding-left: var(--wd-s-5); line-height: 1.7; }
.wd-aw-st .wd-aw-md li { margin: 0 0 var(--wd-s-2); padding-left: var(--wd-s-1); }
.wd-aw-st .wd-aw-md ul > li::marker { color: var(--wd-accent); font-weight: 600; }
.wd-aw-st .wd-aw-md ol > li::marker { color: var(--wd-accent); font-weight: 600; }
.wd-aw-st .wd-aw-md li li::marker { color: var(--wd-text3); }
.wd-aw-st .wd-aw-md li > ul, .wd-aw-st .wd-aw-md li > ol { margin: var(--wd-s-1) 0 0; padding-left: var(--wd-s-4); }
.wd-aw-st .wd-aw-md blockquote { margin: 0 0 var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-3); border-left: 3px solid var(--wd-accent-ring); border-radius: 0 var(--wd-r-sm) var(--wd-r-sm) 0; background: var(--wd-bg1); color: var(--wd-text2); line-height: 1.7; }
.wd-aw-st .wd-aw-md blockquote p:last-child { margin-bottom: 0; }
.wd-aw-st .wd-aw-md hr { margin: var(--wd-s-4) 0; border: 0; border-top: 1px solid var(--wd-border-soft); }
.wd-aw-st .wd-aw-md code { padding: var(--wd-s-1) var(--wd-s-1); border-radius: var(--wd-r-xs); background: var(--wd-bg2); color: var(--wd-text); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .88em; }
.wd-aw-st .wd-aw-md .wd-md-pre, .wd-aw-st .wd-aw-md .wd-md-pre[data-lang] { margin: 0 0 var(--wd-s-3); padding: var(--wd-s-6) var(--wd-s-3) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-aw-st .wd-aw-md .wd-md-pre[data-lang]::before { top: var(--wd-s-u5); left: var(--wd-s-3); font-size: var(--wd-fs-micro); line-height: 1.8; }
.wd-aw-st .wd-aw-md .wd-md-pre code { padding: 0; background: transparent; font-size: var(--wd-fs-pane); line-height: 1.65; }
.wd-app .wd-aw-st .wd-aw-md .wd-md-copy { top: var(--wd-s-u5); right: var(--wd-s-u5); height: var(--wd-s-5); padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-xs); background: var(--wd-bg); color: var(--wd-text2); font-size: var(--wd-fs-micro); }
.wd-app .wd-aw-st .wd-aw-md .wd-md-copy:hover { border-color: var(--wd-accent-ring); background: var(--wd-bg); color: var(--wd-accent); }
.wd-aw-st .wd-aw-md .wd-md-tablewrap { margin: 0 0 var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); }
.wd-aw-st .wd-aw-md .wd-md-table { border-collapse: separate; border-spacing: 0; font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-aw-st .wd-aw-md .wd-md-table th, .wd-aw-st .wd-aw-md .wd-md-table td { padding: var(--wd-s-2) var(--wd-s-3); border: 0; border-bottom: 1px solid var(--wd-border-soft); text-align: left; vertical-align: top; }
.wd-aw-st .wd-aw-md .wd-md-table th { background: var(--wd-bg1); color: var(--wd-text); font-weight: 650; }
.wd-aw-st .wd-aw-md .wd-md-table tr:last-child td { border-bottom: 0; }

/* 3) 引用 chip、思考过程与消息操作按钮：压过 .wd-app button（font/color inherit），不撑大行高 */
.wd-app .wd-aw-cite { display: inline-flex; align-items: center; justify-content: center; gap: var(--wd-s-1); min-width: 1.5em; height: 1.45em; margin: 0 var(--wd-s-1); padding: 0 var(--wd-s-1); border: 1px solid transparent; border-radius: var(--wd-r-xs); background: var(--wd-accent-soft); color: var(--wd-accent); font-family: var(--wd-font-ui); font-size: var(--wd-fs-caption); font-weight: 600; line-height: 1; vertical-align: text-bottom; transform: translateY(calc(-1 * var(--wd-s-u1))); cursor: pointer; transition: var(--wd-t); }
.wd-app .wd-aw-cite:hover { background: color-mix(in srgb, var(--wd-accent) 18%, transparent); border-color: var(--wd-accent-ring); color: var(--wd-accent); text-decoration: none; }
.wd-app .wd-aw-cite.is-mem { background: var(--wd-bg2); color: var(--wd-text2); }
.wd-app .wd-aw-cite .wd-aw-cite-loc { margin-left: 0; font-weight: 500; font-size: .9em; opacity: .85; }
.wd-app .wd-aw-trace { margin: 0 0 var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-app .wd-aw-trace-sum { padding: var(--wd-s-2) var(--wd-s-3); font-size: var(--wd-fs-caption); color: var(--wd-text2); }
.wd-app .wd-aw-trace-row { padding: var(--wd-s-1) var(--wd-s-2); font-size: var(--wd-fs-caption); color: var(--wd-text2); }
.wd-app .wd-aw-msg-actions { gap: var(--wd-s-2); margin-top: var(--wd-s-3); margin-left: calc(-1 * var(--wd-s-2)); opacity: 1; }
.wd-app .wd-aw-msg-help .wd-aw-msg-act { margin-bottom: var(--wd-s-1); }
.wd-app .wd-aw-msg-act { display: inline-flex; align-items: center; justify-content: center; gap: var(--wd-s-1); min-height: var(--wd-ctl-h-sm); height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border: 1px solid transparent; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text3); font-family: var(--wd-font-ui); font-size: var(--wd-fs-caption); font-weight: 500; line-height: 1; cursor: pointer; }
.wd-app .wd-aw-msg-act:hover { background: var(--wd-hover); border-color: var(--wd-border-soft); color: var(--wd-accent); }
.wd-app .wd-aw-msg-act.is-danger:hover { background: var(--wd-hover); border-color: var(--wd-border-soft); color: var(--wd-error); }

/* 4) 输入框底栏：来源 / 开关 / 发送统一 30px（--wd-ctl-h）高、--wd-r-sm 圆角 */
.wd-aw-st-composer-foot { margin-top: var(--wd-s-3); gap: var(--wd-s-2); align-items: center; }
.wd-aw-st-composer-left { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2); min-width: 0; }
.wd-aw-st-composer-right { flex: 0 0 auto; display: flex; align-items: center; margin-left: auto; }
.wd-app .wd-aw-st-composer .wd-aw-source-pill { display: inline-flex; align-items: center; gap: var(--wd-s-1); height: var(--wd-ctl-h); min-height: var(--wd-ctl-h); padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text2); font-family: var(--wd-font-ui); font-size: var(--wd-fs-pane); font-weight: 500; line-height: 1; }
.wd-app .wd-aw-st-composer .wd-aw-source-pill:not(.is-empty) { background: var(--wd-accent-soft); border-color: var(--wd-accent-ring); color: var(--wd-accent); }
.wd-app .wd-aw-st-composer .wd-aw-source-pill:hover { border-color: var(--wd-accent); color: var(--wd-accent); }
.wd-aw-source-pill-chev { display: inline-flex; margin-left: var(--wd-s-1); color: currentColor; opacity: .7; }
.wd-app .wd-aw-st-composer .wd-aw-ctx-toggle { display: inline-flex; align-items: center; gap: var(--wd-s-2); height: var(--wd-ctl-h); padding: 0 var(--wd-s-2) 0 var(--wd-s-3); border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text2); font-family: var(--wd-font-ui); font-size: var(--wd-fs-pane); font-weight: 500; line-height: 1; white-space: nowrap; }
.wd-app .wd-aw-st-composer .wd-aw-ctx-toggle:hover { border-color: var(--wd-accent-ring); color: var(--wd-text); }
.wd-app .wd-aw-st-composer .wd-aw-ctx-toggle.is-on { border-color: var(--wd-accent-ring); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-aw-ctx-label { line-height: 1; }
.wd-aw-st-composer .wd-aw-ctx-label { max-width: 11em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-st-midtools .wd-aw-st-collapse { flex: none; }
.wd-aw-ctx-track { box-sizing: border-box; flex: 0 0 auto; display: inline-flex; align-items: center; width: var(--wd-s-6); height: var(--wd-s-4); padding: var(--wd-s-1); border-radius: 999px; background: var(--wd-bg3); transition: background-color var(--wd-dur) var(--wd-ease); }
.wd-aw-ctx-thumb { display: block; width: var(--wd-s-3); height: var(--wd-s-3); border-radius: 999px; background: var(--wd-panel); box-shadow: var(--wd-shadow-1); transition: transform var(--wd-dur) var(--wd-ease); }
.wd-aw-ctx-toggle.is-on .wd-aw-ctx-track { background: var(--wd-accent); }
.wd-aw-ctx-toggle.is-on .wd-aw-ctx-thumb { transform: translateX(var(--wd-s-2)); }
.wd-root .wd-aw-st .wd-aw-composer .wd-aw-send.wd-btn { display: inline-flex; align-items: center; justify-content: center; height: var(--wd-ctl-h); min-height: var(--wd-ctl-h); padding: 0 var(--wd-s-3); gap: var(--wd-s-1); border: 1px solid var(--wd-accent); border-radius: var(--wd-r-sm); font-size: var(--wd-fs-ui); font-weight: 600; line-height: 1; white-space: nowrap; }
.wd-root .wd-aw-st .wd-aw-composer .wd-aw-send.wd-aw-stop.wd-btn { background: var(--wd-bg); border-color: var(--wd-border); color: var(--wd-error) !important; box-shadow: none; }
.wd-root .wd-aw-st .wd-aw-composer .wd-aw-send.wd-aw-stop.wd-btn:hover { background: var(--wd-accent-soft); border-color: var(--wd-error); filter: none; color: var(--wd-error) !important; }
.wd-aw-st .wd-aw-suggests { gap: var(--wd-s-2); }
.wd-app .wd-aw-suggest { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text2); font-family: var(--wd-font-ui); font-size: var(--wd-fs-pane); line-height: 1.5; text-align: left; }
.wd-app .wd-aw-st .wd-aw-suggest { width: 100%; max-width: 100%; }
.wd-app .wd-aw-suggest:hover { border-color: var(--wd-accent-ring); background: var(--wd-accent-soft); color: var(--wd-text); }
.wd-aw-suggest-t { flex: 1 1 auto; min-width: 0; }
.wd-aw-suggest-arrow { flex: 0 0 auto; display: inline-flex; color: var(--wd-text3); transition: var(--wd-t); }
.wd-app .wd-aw-suggest:hover .wd-aw-suggest-arrow { color: var(--wd-accent); transform: translateX(var(--wd-s-u1)); }
@media (prefers-reduced-motion: reduce) { .wd-aw-ctx-thumb, .wd-aw-ctx-track, .wd-aw-suggest-arrow { transition: none; } }


/* ═══ 右栏分段页签、注释工具行与笔记详情头部统一收口 ═══ */
/* 1) ② 大纲素材类型切换、③ 章节、④ 全稿的横向分段页签同高（28px）、同字号（12px）、同字重与徽标胶囊 */
.wd-root .wd-app .wd-mat-tabs { gap: var(--wd-s-1); margin: 0 var(--wd-s-3) var(--wd-s-2); padding: var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg2); }
.wd-root .wd-app .wd-board-typeseg { gap: var(--wd-s-1); margin: 0 var(--wd-s-3) var(--wd-s-2); padding: var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg2); }
.wd-root .wd-app .wd-mat-tab,
.wd-root .wd-app .wd-board-typeseg .wd-seg-btn { flex: 1 1 0; min-width: 0; height: 28px; min-height: 28px; padding: 0 var(--wd-s-2); gap: var(--wd-s-1); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font-family: var(--wd-font-ui); font-size: var(--wd-fs-pane); font-weight: 500; line-height: 1; box-shadow: none; }
.wd-root .wd-app .wd-mat-tab { flex: 1 1 auto; }
.wd-root .wd-app .wd-mat-tab:hover,
.wd-root .wd-app .wd-board-typeseg .wd-seg-btn:hover { color: var(--wd-text); background: var(--wd-bg3); }
.wd-root .wd-app .wd-mat-tab.on,
.wd-root .wd-app .wd-board-typeseg .wd-seg-btn.on { background: var(--wd-sel-bg); color: var(--wd-accent); font-weight: 600; box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
.wd-root .wd-app .wd-mat-tab-n,
.wd-root .wd-app .wd-seg-n.wd-mat-tab-n { flex: none; display: inline-flex; align-items: center; justify-content: center; min-width: 15px; height: 15px; line-height: 1; padding: 0 var(--wd-s-1); border-radius: 999px; background: var(--wd-fill-subtle); color: var(--wd-text3); font-size: var(--wd-fs-micro); font-weight: 500; font-variant-numeric: tabular-nums; opacity: 1; }
.wd-root .wd-app .wd-mat-tab.on .wd-mat-tab-n,
.wd-root .wd-app .wd-seg-btn.on .wd-seg-n.wd-mat-tab-n { background: var(--wd-accent-soft); color: var(--wd-accent); opacity: 1; }
.wd-root .wd-app .wd-mat-tab .wd-mat-tab-n.is-warn,
.wd-root .wd-app .wd-mat-tab.on .wd-mat-tab-n.is-warn { background: var(--wd-warn-soft); color: var(--wd-warn); }


/* 3) 笔记详情头部紧凑化：来源胶囊轻量化、标签按钮与 chips 同一行内联（chips 容器 display: contents 同级排布） */
.wd-app .wd-note-body { padding-top: var(--wd-s-2); }
.wd-app .wd-note-detail .wd-note-srcrow { margin-bottom: var(--wd-s-1); gap: var(--wd-s-2); }
.wd-app .wd-note-detail .wd-note-srcrow .wd-note-prov { height: 20px; max-width: 100%; font-size: var(--wd-fs-caption); }
.wd-app .wd-note-detail .wd-note-titlerow { flex-wrap: nowrap; align-items: flex-start; margin-bottom: var(--wd-s-1); }
.wd-app .wd-note-detail .wd-note-titlerow .wd-note-titlewrap { flex: 1 1 auto; min-width: 0; }
.wd-app .wd-note-detail .wd-note-tagrow,
.wd-app .wd-note-detail .wd-note-tagrow.is-empty { display: flex; align-items: center; min-height: 22px; margin-bottom: var(--wd-s-2); }
.wd-app .wd-note-detail .wd-note-tagrow .wd-note-tag-edit { flex: 1 1 auto; min-width: 0; align-items: center; gap: var(--wd-s-1); }
.wd-app .wd-note-detail .wd-note-tagrow:not(.is-editing) .wd-note-tag-edit { flex-wrap: nowrap; overflow: hidden; }
.wd-app .wd-note-detail .wd-note-tagrow .wd-note-tagchip { font-size: var(--wd-fs-caption); }
.wd-app .wd-note-detail .wd-note-tag-toggle { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); height: 20px; min-height: 20px; margin-left: var(--wd-s-1); padding: 0 var(--wd-s-2); border: 1px dashed var(--wd-border); border-radius: 999px; background: transparent; color: var(--wd-text3); font-family: var(--wd-font-ui); font-size: var(--wd-fs-caption); font-weight: 400; line-height: 1; white-space: nowrap; }
.wd-app .wd-note-detail .wd-note-tag-toggle:hover { color: var(--wd-accent); background: var(--wd-accent-soft); border-color: var(--wd-accent-ring); }
.wd-app .wd-note-detail .wd-note-tag-toggle.on { color: var(--wd-accent); background: var(--wd-accent-soft); border-style: solid; border-color: var(--wd-accent-ring); }
.wd-app .wd-note-detail .wd-note-tags-input { flex: 0 1 96px; min-width: 72px; height: 20px; font-size: var(--wd-fs-caption); }
/* ═══ 右栏列表统一搜索规范：搜索行固定在列表正上方（不随列表滚），左放大镜 + 通栏输入 + 右侧一键清空 × ═══ */
.wd-rp-searchrow { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); min-width: 0; padding: 0 var(--wd-s-3) var(--wd-s-2); }
.wd-rp-search { position: relative; flex: 1 1 auto; min-width: 0; display: flex; align-items: center; }
.wd-rp-search-ic { position: absolute; left: var(--wd-s-2); top: 50%; transform: translateY(-50%); display: inline-flex; color: var(--wd-text3); pointer-events: none; }
.wd-root .wd-app .wd-rp-search-input,
.wd-rp-search-input { width: 100%; height: var(--wd-ctl-h); min-height: var(--wd-ctl-h); box-sizing: border-box; padding: 0 calc(var(--wd-s-3) * 2) 0 calc(var(--wd-s-3) * 2 + var(--wd-s-1)); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); color: var(--wd-text); font-size: var(--wd-fs-pane); font-weight: 400; line-height: 1.2; }
.wd-root .wd-app .wd-rp-search-input:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-ring); outline: none; }
.wd-rp-search-input::placeholder { color: var(--wd-text3); }
.wd-rp-search-input::-webkit-search-cancel-button,
.wd-rp-search-input::-webkit-search-decoration { -webkit-appearance: none; appearance: none; display: none; }
.wd-root .wd-app .wd-rp-search-clear { position: absolute; right: var(--wd-s-u4); top: 50%; transform: translateY(-50%); width: calc(var(--wd-s-2) * 2 + var(--wd-s-u2)); height: calc(var(--wd-s-2) * 2 + var(--wd-s-u2)); display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 999px; background: transparent; color: var(--wd-text3); cursor: pointer; }
.wd-root .wd-app .wd-rp-search-clear:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-rp-mark { padding: 0; border-radius: var(--wd-r-xs); background: var(--wd-accent-soft); color: var(--wd-accent); font-weight: 600; }
.wd-rp-search-pulse { animation: wd-cite-flash 1.2s ease-out; }
.wd-rp-noresult { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--wd-s-3); padding: var(--wd-s-6) var(--wd-s-3); text-align: center; }
.wd-root .wd-app .wd-rp-noresult-t { font-size: var(--wd-fs-pane); font-weight: 400; color: var(--wd-text2); line-height: 1.5; overflow-wrap: anywhere; }
/* 各列表宿主内搜索行与卡片左右边线对齐 */
.wd-lit-fixed > .wd-rp-searchrow { padding: 0 0 var(--wd-s-2); }
.wd-root .wd-lit-tools.wd-lit-search-tools { display: block; padding: 0 0 var(--wd-s-2); }
.wd-root .wd-lit-tools.wd-lit-search-tools > .wd-rp-searchrow { padding: 0; }
/* ③ 大纲规划：搜索区固定在页签下不滚动，结果面板限高内部滚动，下方规划稿独立滚动且始终挂载 */
.wd-mat-body.is-plan.wd-rp-host { padding: var(--wd-s-1) var(--wd-s-3) var(--wd-s-4); overflow: hidden; }
.wd-mat-body.is-plan > .wd-mat-planfind { flex: none; padding: 0 0 var(--wd-s-2); display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-mat-body.is-plan > .wd-mat-planfind .wd-rp-searchrow { padding: 0; align-items: center; }
.wd-mat-body.is-plan .wd-planfind-results { max-height: calc(var(--wd-s-3) * 14); overflow-y: auto; }
.wd-org-pool .wd-rp-main > .wd-note-preview { margin-top: var(--wd-s-1); font-size: var(--wd-fs-pane); line-height: 1.55; color: var(--wd-text2); }
.wd-mat-plan-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--wd-s-2); padding: 0; }

.wd-org-pool .wd-left-tools.wd-pool-tools { flex-direction: column; flex-wrap: nowrap; gap: 0; padding: 0; }
.wd-aw-src-head .wd-aw-src-searchrow { padding: 0; }
.wd-root .wd-app .wd-aw-st-right .wd-rp-search-input { height: var(--wd-ctl-h); }

/* ═══ 右栏「搜索框 + 操作按钮」统一一行：按钮与搜索框同高（30px）、同描边同圆角；筛选排序生效时淡蓝底 + 数字徽标 ═══ */
.wd-root .wd-app .wd-rp-searchrow .wd-rp-actbtn { flex: none; display: inline-flex; align-items: center; justify-content: center; gap: var(--wd-s-1); width: auto; height: var(--wd-ctl-h); min-height: var(--wd-ctl-h); margin: 0; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); color: var(--wd-text2); font-family: var(--wd-font-ui); font-size: var(--wd-fs-pane); font-weight: 500; line-height: 1; box-shadow: none; white-space: nowrap; cursor: pointer; }
.wd-root .wd-app .wd-rp-searchrow .wd-rp-actbtn .wd-ic { width: 12px; height: 12px; flex: none; color: var(--wd-text3); }
.wd-root .wd-app .wd-rp-searchrow .wd-rp-actbtn:hover:not(:disabled) { background: var(--wd-accent-soft); border-color: var(--wd-accent-ring); color: var(--wd-accent); }
.wd-root .wd-app .wd-rp-searchrow .wd-rp-actbtn:hover:not(:disabled) .wd-ic { color: var(--wd-accent); }
.wd-root .wd-app .wd-rp-searchrow .wd-rp-actbtn.is-on { background: var(--wd-accent-soft); border-color: var(--wd-accent-ring); color: var(--wd-accent); }
.wd-root .wd-app .wd-rp-searchrow .wd-rp-actbtn.is-on .wd-ic { color: var(--wd-accent); }
.wd-root .wd-app .wd-rp-searchrow .wd-rp-actbtn:disabled { opacity: .45; cursor: default; }
.wd-root .wd-app .wd-rp-searchrow .wd-rp-actbtn-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.wd-root .wd-app .wd-rp-searchrow .wd-rp-actbtn-n { flex: none; display: inline-flex; align-items: center; justify-content: center; min-width: 15px; height: 15px; padding: 0 var(--wd-s-1); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-micro); font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums; }
.wd-root .wd-app .wd-rp-searchrow .wd-rp-actbtn.is-on .wd-rp-actbtn-n { background: var(--wd-panel); }
.wd-root .wd-app .wd-rp-searchrow .wd-rp-actwarn { flex: none; display: inline-flex; align-items: center; justify-content: center; height: 22px; padding: 0 var(--wd-s-2); border: 0; border-radius: 999px; background: var(--wd-warn-soft); color: var(--wd-warn); font-family: var(--wd-font-ui); font-size: var(--wd-fs-micro); font-weight: 600; line-height: 1; white-space: nowrap; }
.wd-root .wd-app button.wd-rp-actwarn { cursor: pointer; }
.wd-root .wd-app button.wd-rp-actwarn:hover { filter: brightness(0.96); }
.wd-root .wd-app span.wd-rp-actwarn { cursor: default; }

/* ── 项目总览升级：抬头 / 关键指标 / 写作统计与版本记录 / 检查摘要 ── */
.wd-ov-modal .wd-modal-body { padding: var(--wd-s-5); }
.wd-ov { gap: var(--wd-s-4); }
.wd-ov-project { padding: var(--wd-s-4); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); background: linear-gradient(135deg, var(--wd-bg1), var(--wd-bg) 58%, var(--wd-accent-soft)); }
.wd-ov-project-head { align-items: flex-start; justify-content: space-between; gap: var(--wd-s-3); }
.wd-ov-project-titlewrap { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2) var(--wd-s-2); min-width: 0; }
.wd-ov-project-kicker { flex-basis: 100%; display: inline-flex; align-items: center; gap: var(--wd-s-1); color: var(--wd-accent); font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .04em; }
.wd-ov-project-title { font-size: var(--wd-fs-h3); line-height: 1.35; }
.wd-ov-project-meta { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--wd-s-2); max-width: 58%; }
.wd-ov-chip { display: inline-flex; align-items: center; height: var(--wd-s-6); padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); font-size: var(--wd-fs-micro); font-variant-numeric: tabular-nums; white-space: nowrap; }
.wd-ov-chip.is-kind { color: var(--wd-accent); border-color: var(--wd-accent-ring); background: var(--wd-accent-soft); font-weight: 600; }
.wd-ov-project-progress { display: flex; align-items: center; gap: var(--wd-s-2); margin-top: var(--wd-s-3); }
.wd-ov-project-progressbar { flex: 1 1 auto; height: var(--wd-s-u6); border-radius: 999px; background: var(--wd-bg); overflow: hidden; box-shadow: inset 0 0 0 1px var(--wd-border-soft); }
.wd-ov-project-progressbar i { display: block; height: 100%; border-radius: inherit; background: var(--wd-accent); }
.wd-ov-project-progress b { flex: none; font-size: var(--wd-fs-micro); font-weight: 600; color: var(--wd-text2); font-variant-numeric: tabular-nums; }
.wd-ov-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--wd-s-2); }
.wd-ov-kpi { display: flex; flex-direction: column; align-items: stretch; gap: var(--wd-s-1); padding: var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); color: var(--wd-text); font: inherit; text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-ov-kpi:hover { border-color: var(--wd-accent); box-shadow: var(--wd-shadow-2); transform: translateY(-1px); }
.wd-ov-kpi:focus-visible { outline: none; border-color: var(--wd-accent); box-shadow: 0 0 0 3px var(--wd-accent-ring); }
.wd-ov-kpi-head { display: inline-flex; align-items: center; gap: var(--wd-s-1); color: var(--wd-text2); font-size: var(--wd-fs-pane); font-weight: 600; }
.wd-ov-kpi-ic { display: inline-flex; align-items: center; justify-content: center; width: var(--wd-s-6); height: var(--wd-s-6); border-radius: var(--wd-r-sm); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-ov-kpi-val { font-size: var(--wd-fs-mid); font-weight: 650; line-height: 1.3; font-variant-numeric: tabular-nums; word-break: break-word; }
.wd-ov-kpi-sub { color: var(--wd-text3); font-size: var(--wd-fs-micro); line-height: 1.5; font-variant-numeric: tabular-nums; }
.wd-ov-insights { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: var(--wd-s-3); align-items: stretch; }
.wd-ov-panel { display: flex; flex-direction: column; gap: var(--wd-s-2); min-width: 0; padding: var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-ov-panel-h { display: flex; align-items: center; gap: var(--wd-s-2); min-height: var(--wd-s-5); }
.wd-ov-panel-title { display: inline-flex; align-items: center; gap: var(--wd-s-1); color: var(--wd-text); font-size: var(--wd-fs-sub); font-weight: 650; }
.wd-ov-panel-title .wd-ic { color: var(--wd-accent); }
.wd-ov-panel-count { color: var(--wd-text3); font-size: var(--wd-fs-micro); font-variant-numeric: tabular-nums; }
.wd-ov-panel-empty { padding: var(--wd-s-3); color: var(--wd-text3); font-size: var(--wd-fs-pane); line-height: 1.6; text-align: center; border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-sm); }
.wd-ov-stats-metrics { display: flex; flex-wrap: wrap; gap: var(--wd-s-2) var(--wd-s-3); padding-top: var(--wd-s-1); }
.wd-ov-metric { display: inline-flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-ov-metric-k { color: var(--wd-text3); font-size: var(--wd-fs-micro); line-height: 1.3; }
.wd-ov-metric-v { color: var(--wd-text); font-size: var(--wd-fs-ui); font-weight: 650; line-height: 1.35; font-variant-numeric: tabular-nums; }
.wd-ov-spark { display: flex; align-items: flex-end; gap: var(--wd-s-1); height: var(--wd-s-10); padding-top: var(--wd-s-1); }
.wd-ov-sparkbar { flex: 1 1 0; min-width: 2px; border-radius: 999px; background: var(--wd-border-soft); opacity: .55; }
.wd-ov-sparkbar.has { background: var(--wd-accent); opacity: .72; }
.wd-ov-sparkbar.is-today { opacity: 1; box-shadow: 0 0 0 1px var(--wd-accent-ring); }
.wd-ov-records-list { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-ov-record { display: flex; align-items: flex-start; gap: var(--wd-s-2); min-width: 0; }
.wd-ov-record-dot { flex: none; width: var(--wd-s-u7); height: var(--wd-s-u7); margin-top: var(--wd-s-2); border-radius: 999px; background: var(--wd-accent); box-shadow: 0 0 0 3px var(--wd-accent-soft); }
.wd-ov-record-main { display: flex; flex-direction: column; gap: var(--wd-s-1); min-width: 0; }
.wd-ov-record-title { color: var(--wd-text); font-size: var(--wd-fs-pane); font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.wd-ov-record-meta { color: var(--wd-text3); font-size: var(--wd-fs-micro); line-height: 1.45; font-variant-numeric: tabular-nums; }
.wd-ov-stage { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); padding: var(--wd-s-2) var(--wd-s-3); }
.wd-ov-stage:hover { border-color: var(--wd-accent); background: var(--wd-bg); box-shadow: var(--wd-shadow-2); transform: translateY(-1px); }
.wd-ov-stage-top { width: 100%; justify-content: flex-start; color: var(--wd-text2); }
.wd-ov-stage-no { display: inline-flex; align-items: center; justify-content: center; width: var(--wd-s-5); height: var(--wd-s-5); border-radius: 999px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-tiny); font-weight: 700; opacity: 1; }
.wd-ov-stage-arrow { margin-left: auto; color: var(--wd-text3); opacity: .5; transition: var(--wd-t); }
.wd-ov-stage:hover .wd-ov-stage-arrow { color: var(--wd-accent); opacity: 1; transform: translateX(2px); }
.wd-ov-card { background: var(--wd-bg); }
.wd-ov-card:hover { background: var(--wd-bg); }
.wd-ov-card.is-draftish { border-color: var(--wd-accent-ring); }

/* 总览 · 检查页：全稿检查摘要 + 手动检查 + 两张分组列 */
.wd-ov-checks { gap: var(--wd-s-3); }
.wd-ov-check-hero { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-3); padding: var(--wd-s-3) var(--wd-s-4); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); background: var(--wd-bg1); }
.wd-ov-check-hero.is-warn { background: linear-gradient(135deg, var(--wd-warn-soft), var(--wd-bg) 72%); }
.wd-ov-check-hero.is-ok { background: linear-gradient(135deg, var(--wd-accent-soft), var(--wd-bg) 72%); }
.wd-ov-check-hero-main { display: flex; align-items: center; gap: var(--wd-s-3); min-width: 0; }
.wd-ov-check-hero-ic { flex: none; display: inline-flex; align-items: center; justify-content: center; width: var(--wd-s-8); height: var(--wd-s-8); border-radius: 999px; background: var(--wd-bg); border: 1px solid var(--wd-border-soft); color: var(--wd-accent); }
.wd-ov-check-hero.is-warn .wd-ov-check-hero-ic { color: var(--wd-warn); }
.wd-ov-check-hero-txt { display: flex; flex-direction: column; gap: var(--wd-s-1); min-width: 0; }
.wd-ov-check-hero-title { color: var(--wd-text); font-size: var(--wd-fs-lead); font-weight: 650; line-height: 1.35; }
.wd-ov-check-hero-sub { color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.4; font-variant-numeric: tabular-nums; }
.wd-ov-check-run { flex: none; gap: var(--wd-s-1); }
.wd-ov-check-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--wd-s-2); }
.wd-ov-check-kpi { display: flex; flex-direction: column; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg); }
.wd-ov-check-kpi-k { color: var(--wd-text3); font-size: var(--wd-fs-micro); font-weight: 600; line-height: 1.4; }
.wd-ov-check-kpi-v { color: var(--wd-text); font-size: var(--wd-fs-stat); font-weight: 650; line-height: 1.2; font-variant-numeric: tabular-nums; }
.wd-ov-check-kpi-v small { color: var(--wd-text3); font-size: var(--wd-fs-micro); font-weight: 400; }
.wd-ov-check-kpi.has .wd-ov-check-kpi-v { color: var(--wd-warn); }
.wd-ov-check-kpi-sub { color: var(--wd-text3); font-size: var(--wd-fs-micro); line-height: 1.4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-ov-check-grouplabel { display: inline-flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-1) 0; color: var(--wd-text3); font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .04em; }
.wd-ov-check-grouplabel .wd-ic { color: var(--wd-accent); }
.wd-ov-checks-grid { gap: var(--wd-s-4); }
.wd-ov-checks-col { gap: var(--wd-s-3); }
.wd-ov-checks .wd-side-section, .wd-ov-checks .wd-side-summary { background: var(--wd-bg); }

/* 全屏助手工作台：左右栏加宽拖动时禁用过渡、宽栏边界给调宽光标 */
body.wd-col-resizing .wd-aw-st-left, body.wd-col-resizing .wd-aw-st-right, body.wd-col-resizing .wd-aw-st-edge { transition: none; }
.wd-aw-st-edge.on-split.is-open { cursor: col-resize; }

/* 助手回答正文（含草稿建议）：明确用正文色，避免部分主题 / 嵌套容器下继承到浅灰 */
.wd-aw-md > p, .wd-aw-md > ul, .wd-aw-md > ol, .wd-aw-md li, .wd-aw-md li > p { color: var(--wd-text); -webkit-text-fill-color: var(--wd-text); opacity: 1; }
.wd-aw-md blockquote, .wd-aw-md blockquote p { color: var(--wd-text2); -webkit-text-fill-color: var(--wd-text2); }

@media (max-width: 940px) {
  .wd-ov-kpis, .wd-ov-check-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .wd-ov-insights { grid-template-columns: minmax(0, 1fr); }
  .wd-ov-project-head { flex-direction: column; }
  .wd-ov-project-meta { justify-content: flex-start; max-width: none; }
}
@media (max-width: 760px) {
  .wd-ov-kpis, .wd-ov-check-kpis { grid-template-columns: minmax(0, 1fr); }
  .wd-ov-check-hero { flex-direction: column; align-items: stretch; }
  .wd-ov-check-run { justify-content: center; }
}

/* ── 阶段 C：助手右侧对话（停靠右栏 / 窄窗覆盖层） ── */
.wd-aw-side { container-type: inline-size; container-name: aw-side; }
.wd-aw-side-head { flex-wrap: nowrap; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); }
.wd-aw-side-head .wd-aw-title { flex: none; gap: var(--wd-s-1); font-size: var(--wd-fs-ui); }
/* 当前会话标题即「会话下拉」开关：标题自适应省略 + ▾ 固定在标题框右缘（不紧随短标题停在中间），点开锚定浮层就地切换最近对话；草稿态弱化。不再另设与顶栏「提交历史」撞车的时钟图标钮。 */
.wd-aw-side-title-btn { flex: 1 1 auto; min-width: 0; max-width: 100%; display: inline-flex; align-items: center; gap: var(--wd-s-1); height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); border: 1px solid transparent; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-pane); line-height: 1; cursor: pointer; transition: var(--wd-t); }
.wd-aw-side-title-btn:hover:not(:disabled), .wd-aw-side-title-btn[aria-expanded="true"] { background: var(--wd-hover); color: var(--wd-text); }
.wd-aw-side-title-btn:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--wd-accent-ring); }
.wd-aw-side-title-btn:disabled { opacity: .5; cursor: default; }
.wd-aw-side-title-btn.is-draft { color: var(--wd-text3); }
.wd-aw-side-title-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-side-title-btn > .wd-ic { flex: none; margin-left: auto; color: var(--wd-text3); transition: transform var(--wd-dur) var(--wd-ease), color var(--wd-dur) var(--wd-ease); }
.wd-aw-side-title-btn[aria-expanded="true"] > .wd-ic { transform: rotate(180deg); color: var(--wd-text2); }
.wd-aw-side-head .wd-aw-head-actions { gap: var(--wd-s-1); margin-left: auto; }
.wd-aw-side-head .wd-aw-head-actions .wd-iconbtn:disabled { opacity: .45; cursor: default; }
.wd-aw-side-head .wd-aw-head-actions .wd-iconbtn:disabled:hover { background: transparent; color: var(--wd-text3); }
/* 会话下拉浮层（挂 document.body）：标题下方最近 8 条对话（当前高亮打勾）+ 底部「全部对话（N）→」入口；搜索 / 分组 / 重命名 / 删除仍在全部对话页 */
.wd-aw-sesspop { position: fixed; z-index: var(--wd-z-menu); display: flex; flex-direction: column; min-width: 240px; max-width: 320px; padding: var(--wd-s-1); background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-menu); color: var(--wd-text); font-size: var(--wd-fs-pane); }
.wd-aw-sesspop, .wd-aw-sesspop * { box-sizing: border-box; }
.wd-aw-sesspop-list { display: flex; flex-direction: column; max-height: 300px; overflow-y: auto; overscroll-behavior: contain; }
.wd-aw-sesspop-empty { padding: var(--wd-s-2) var(--wd-s-3); color: var(--wd-text3); font-size: var(--wd-fs-pane); }
.wd-aw-sesspop-item, .wd-aw-sesspop-all { display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; min-width: 0; padding: var(--wd-s-2) var(--wd-s-3); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text); font: inherit; font-size: var(--wd-fs-pane); text-align: left; cursor: pointer; transition: var(--wd-t); }
.wd-aw-sesspop-item:hover, .wd-aw-sesspop-all:hover { background: var(--wd-hover); }
.wd-aw-sesspop-item.is-on { background: var(--wd-accent-soft); }
.wd-aw-sesspop-item:focus-visible, .wd-aw-sesspop-all:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--wd-accent-ring); }
.wd-aw-sesspop-t { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-sesspop-item.is-on .wd-aw-sesspop-t { color: var(--wd-accent); font-weight: 500; }
.wd-aw-sesspop-time { flex: none; color: var(--wd-text3); font-size: var(--wd-fs-tiny); font-variant-numeric: tabular-nums; }
.wd-aw-sesspop-ck { flex: none; width: var(--wd-s-3); height: var(--wd-s-3); display: inline-flex; align-items: center; justify-content: center; color: var(--wd-accent); }
.wd-aw-sesspop-sep { height: 1px; margin: var(--wd-s-1) var(--wd-s-1); background: var(--wd-border-soft); }
.wd-aw-sesspop-all { color: var(--wd-text2); }
.wd-aw-sesspop-all:hover { color: var(--wd-text); }
.wd-aw-sesspop-all-t { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-sesspop-count { flex: none; min-width: var(--wd-s-4); height: var(--wd-s-4); padding: 0 var(--wd-s-1); display: inline-flex; align-items: center; justify-content: center; border-radius: 99px; background: var(--wd-fill-subtle); color: var(--wd-text3); font-size: var(--wd-fs-tiny); line-height: 1; }
.wd-aw-sesspop-all > .wd-ic { flex: none; color: var(--wd-text3); }
@media (prefers-reduced-motion: reduce) { .wd-aw-side-title-btn, .wd-aw-side-title-btn > .wd-ic, .wd-aw-sesspop-item, .wd-aw-sesspop-all { transition: none; } }
.wd-aw-side-list { padding: var(--wd-s-3); gap: var(--wd-s-2); }
.wd-aw-side-list .wd-aw-refrow { margin: calc(-1 * var(--wd-s-3)) calc(-1 * var(--wd-s-3)) 0; }
.wd-aw-side-empty { padding: var(--wd-s-4) var(--wd-s-2); }
.wd-aw-side-empty .wd-aw-empty-t { display: inline-flex; align-items: center; gap: var(--wd-s-1); }
.wd-aw-side .wd-aw-composer { width: auto; margin: 0 var(--wd-s-3) var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-1); border-radius: var(--wd-r-md); box-shadow: none; }
.wd-app .wd-aw-side .wd-aw-st-composer-foot { flex-wrap: nowrap; gap: var(--wd-s-1); align-items: center; }
.wd-app .wd-aw-side .wd-aw-st-composer-left { flex: 1 1 auto; flex-wrap: nowrap; gap: var(--wd-s-1); min-width: 0; }
.wd-app .wd-aw-side .wd-aw-st-composer-right { flex: 0 0 auto; margin-left: 0; }
.wd-app .wd-aw-side .wd-aw-st-composer .wd-aw-source-pill,
.wd-app .wd-aw-side .wd-aw-st-composer .wd-aw-ctx-toggle { flex: 0 1 auto; min-width: 0; padding: 0 var(--wd-s-2); gap: var(--wd-s-1); font-size: var(--wd-fs-caption); }
.wd-app .wd-aw-side .wd-aw-st-composer .wd-aw-ctx-toggle { padding-right: var(--wd-s-1); }
.wd-app .wd-aw-side .wd-aw-st-composer .wd-aw-source-pill-main,
.wd-app .wd-aw-side .wd-aw-st-composer .wd-aw-ctx-label { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-app .wd-aw-side .wd-aw-st-composer .wd-aw-source-pill-chev { margin-left: 0; }
.wd-app .wd-aw-side .wd-aw-st-composer .wd-aw-send.wd-btn { width: auto; padding: 0 var(--wd-s-2); gap: var(--wd-s-1); font-size: var(--wd-fs-pane); }
.wd-app .wd-aw-side .wd-aw-st-composer .wd-aw-send.wd-btn > span { max-width: 5em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aw-side .wd-aw-notice, .wd-aw-side .wd-aw-error { margin: 0 var(--wd-s-3) var(--wd-s-1); }
.wd-aw-side .wd-aw-state { padding: var(--wd-s-4) var(--wd-s-3); }
/* 侧栏右栏内部页面（对话历史 / 来源选择）：替换右栏内容而非浮层，容器宽度仍随右栏拖动；关闭即回到对话 */
.wd-aw-side-page { flex: 1 1 auto; min-height: 0; min-width: 0; display: flex; flex-direction: column; overflow: hidden; }
.wd-aw-side-page:focus { outline: none; }
.wd-aw-side .wd-aw-side-historycol, .wd-aw-side .wd-aw-side-sourcecol { flex: 1 1 auto; width: auto; flex-basis: auto; min-height: 0; margin: 0; border: 0; border-radius: 0; background: transparent; box-shadow: none; transition: none; }
/* 对话历史页头：返回 + 标题与总数 + 右侧紧凑「新对话」小钮，下方紧贴搜索行（与来源页同构，不再用通栏蓝底大按钮） */
.wd-aw-side-pagehead { flex: none; display: flex; flex-direction: column; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border-bottom: 1px solid var(--wd-border-soft); }
.wd-aw-side-pagetop { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; }
.wd-aw-side-pagetop .wd-aw-st-lefttitle { flex: 1 1 auto; min-width: 0; overflow: hidden; white-space: nowrap; }
.wd-aw-side-pagehead .wd-aw-st-searchwrap { margin: 0; }
.wd-aw-side-historycol .wd-aw-st-sesslist { padding-top: var(--wd-s-2); }
.wd-aw-side-back { flex: none; }
.wd-aw-side-historycol .wd-aw-side-page-new.wd-btn { flex: none; display: inline-flex; align-items: center; justify-content: center; gap: var(--wd-s-1); height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2) 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text2); font-size: var(--wd-fs-pane); font-weight: 500; white-space: nowrap; box-shadow: none; }
.wd-aw-side-historycol .wd-aw-side-page-new.wd-btn:hover:not(:disabled) { border-color: var(--wd-accent-ring); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-aw-side-historycol .wd-aw-side-page-new.wd-btn:active:not(:disabled) { filter: brightness(.96); }
.wd-aw-side-sources .wd-aw-st-right .wd-aw-src-top { justify-content: flex-start; }
.wd-aw-side-sources .wd-aw-src-topt { flex: 1 1 auto; min-width: 0; }
.wd-aw-side-pagefoot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg2); }
.wd-aw-side-pagefoot .wd-aw-src-footsum { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-ai-global-btn.is-busy { position: relative; }
.wd-ai-global-btn.is-busy::after { content: ''; position: absolute; top: var(--wd-s-2); right: var(--wd-s-2); width: var(--wd-s-2); height: var(--wd-s-2); border-radius: 50%; background: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-bg); }
@container aw-side (max-width: 340px) {
  .wd-aw-side-head { gap: var(--wd-s-1); padding-left: var(--wd-s-2); padding-right: var(--wd-s-2); }
  .wd-aw-side-head .wd-aw-title span:not(.wd-ic) { display: none; }
  .wd-aw-side-head .wd-aw-head-actions { gap: var(--wd-s-1); }
  .wd-aw-side-pagetop { gap: var(--wd-s-1); }
}

/* ≥1600 宽屏：写作工作区居中限宽 1680，超大屏不再把侧栏与中栏留白无限拉长；专注模式与助手工作区不参与 */
@media (min-width: 1600px) {
  .wd-app:not(.is-aw-studio) .wd-ws:not(.focus) { width: 100%; max-width: 1680px; margin-left: auto; margin-right: auto; }
}

/* 触屏 / 手写笔（pointer: coarse）：行高与命中区放大到 44px 级，按钮不低于 32–36px，便于手指点按 */
@media (pointer: coarse) {
  .wd-listitem, .wd-node-row, .wd-org-row { min-height: 44px; }
  .wd-btn { min-height: 36px; }
  .wd-btn-sm { min-height: 32px; }
  .wd-iconbtn { width: 36px; height: 36px; }
  .wd-li-main { padding-top: var(--wd-s-1); padding-bottom: var(--wd-s-1); }
}

/* 触屏 / 手写笔没有 hover：行内动作常显为弱化态（可点），不靠悬停才出现。
   放在样式表最末，压过前面按区段定义的 opacity:0 悬停显隐规则。 */
@media (hover: none), (pointer: coarse) {
  .wd-li-link, .wd-li-done, .wd-note-open, .wd-anno-zopen, .wd-anno-excerpt-btn { opacity: .68; pointer-events: auto; }
  .wd-node-grip, .wd-node-more, .wd-tree .wd-node-gist-btn, .wd-note-tag-rename { opacity: .55; pointer-events: auto; }
  .wd-mat-rowacts, .wd-chat-row-acts, .wd-aw-row-quick, .wd-aw-st-left .wd-aw-st-sess-more.wd-iconbtn { opacity: 1; pointer-events: auto; }
  .wd-shot-zoom { opacity: .85; pointer-events: auto; }
  /* ① 笔记行：触屏没有悬停，行内整理 / 挂章节浮钮常显（日期让位） */
  .wd-li-note .wd-note-rowacts { opacity: 1; pointer-events: auto; }
  .wd-li-note .wd-note-when { opacity: 0; }
}

/* 焦点可见性（WCAG 2.4.11）：键盘聚焦统一用实色墨蓝描边，半透明 --wd-accent-ring 只作外晕 / 选中底，不再充当唯一焦点指示；
   输入类与 contenteditable（含富文本编辑器）由各自的聚焦框负责，不叠外描边。放在最末，压过前面以半透明 ring 当焦点框的规则。 */
.wd-root :focus-visible:not(input):not(textarea):not(select):not([contenteditable="true"]),
.wd-overlay :focus-visible:not(input):not(textarea):not(select):not([contenteditable="true"]) {
  outline: 2px solid var(--wd-accent);
  outline-offset: 1px;
}

/* 动效降级：浮动层 / 弹窗入场在「减少动态效果」下直接显示，不做位移动画 */
@media (prefers-reduced-motion: reduce) {
  .wd-menu, .wd-filter-pop, .wd-citepicker, .wd-anno-picker, .wd-selbar, .wd-ref-peek, .wd-lint-pop, .wd-aw-sesspop,
  .wd-rich-tool-menu, .wd-table-menu, .wd-overlay, .wd-modal, .wd-tooltip { animation: none !important; }
}

/* 提纲版本（独立版本线）弹窗与列表 */
.wd-pver-body { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-pver-list { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-pver-item { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-2) var(--wd-s-3); background: var(--wd-panel); }
.wd-pver-head { display: flex; align-items: center; gap: var(--wd-s-2); min-width: 0; }
.wd-pver-name { flex: 1; min-width: 0; font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-pver-meta { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-2); margin-top: var(--wd-s-1); font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-pver-acts { display: flex; align-items: center; justify-content: flex-end; gap: var(--wd-s-1); margin-top: var(--wd-s-2); }
.wd-pver-pickbar { border-radius: var(--wd-r-sm); }
.wd-pver-form .wd-form-hint { font-size: var(--wd-fs-caption); line-height: 1.5; color: var(--wd-text3); }
.wd-pver-compare { display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-pver-compare .wd-vcmp-ch { padding: var(--wd-s-2) 0; }

/* ── ② AI 提纲面板（壳层 + 结构诊断） ── */
.wd-pai-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--wd-s-3); padding: var(--wd-s-4); }
.wd-pai-head { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-pai-notice { display: flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.5; }
.wd-pai-meta { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-pai-target { font-weight: 600; color: var(--wd-text); }
.wd-pai-mounts { color: var(--wd-text3); }
.wd-pai-sel { font-size: var(--wd-fs-pane); color: var(--wd-text2); background: var(--wd-panel2); border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-2) var(--wd-s-3); line-height: 1.5; }
.wd-pai-cards { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-pai-card { display: flex; flex-direction: column; gap: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-3); background: var(--wd-panel); }
.wd-pai-card.is-primary { border-color: var(--wd-accent); }
.wd-pai-card-head { display: flex; align-items: center; gap: var(--wd-s-2); color: var(--wd-text); }
.wd-pai-card-t { font-weight: 600; font-size: var(--wd-fs-ui); }
.wd-pai-card-d { font-size: var(--wd-fs-pane); color: var(--wd-text2); line-height: 1.6; }
.wd-pai-card-acts { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--wd-s-2); }
.wd-pai-diag { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-pai-loading { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-4) var(--wd-s-1); color: var(--wd-text2); }
.wd-pai-hint { font-size: var(--wd-fs-pane); color: var(--wd-text3); }

.wd-pai-work { display: flex; flex-direction: column; gap: var(--wd-s-3); }
.wd-pai-field { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-pai-label { font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text2); }
.wd-pai-original { font-size: var(--wd-fs-ui); color: var(--wd-text); line-height: 1.6; background: var(--wd-panel2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-2) var(--wd-s-3); white-space: pre-wrap; max-height: 160px; overflow-y: auto; }
.wd-pai-protected { font-size: var(--wd-fs-pane); color: var(--wd-accent); line-height: 1.5; }
.wd-pai-textarea { width: 100%; box-sizing: border-box; font: inherit; font-size: var(--wd-fs-ui); color: var(--wd-text); background: var(--wd-panel); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-2) var(--wd-s-3); line-height: 1.6; resize: vertical; }
.wd-pai-textarea:focus { outline: none; border-color: var(--wd-accent); }
.wd-pai-acts { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); }
.wd-pai-chip { font-size: var(--wd-fs-pane); color: var(--wd-text2); background: var(--wd-panel2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-1) var(--wd-s-2); cursor: pointer; }
.wd-pai-chip.is-on { color: var(--wd-accent); border-color: var(--wd-accent); background: var(--wd-accent-soft, var(--wd-panel)); }
.wd-pai-stale { font-size: var(--wd-fs-pane); color: var(--wd-warn, var(--wd-text2)); background: var(--wd-panel2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-2) var(--wd-s-3); line-height: 1.5; }
.wd-pai-applied { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); font-size: var(--wd-fs-pane); color: var(--wd-text2); background: var(--wd-panel2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-2) var(--wd-s-3); }
.wd-pai-org-summary { font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text); line-height: 1.5; }
.wd-pai-org-tabs { display: flex; gap: var(--wd-s-1); }
.wd-pai-org-list { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-pai-org-block { display: flex; flex-direction: column; gap: var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-2) var(--wd-s-3); background: var(--wd-panel); }
.wd-pai-org-block.is-rewritten, .wd-pai-org-block.is-added, .wd-pai-org-block.is-moved { border-color: var(--wd-accent); }
.wd-pai-org-heading { background: var(--wd-panel2); }
.wd-pai-org-badge { align-self: flex-start; font-size: var(--wd-fs-tiny); color: var(--wd-text3); background: var(--wd-panel2); border-radius: var(--wd-r-xs); padding: var(--wd-s-1) var(--wd-s-2); line-height: 1.2; }
.wd-pai-org-badge.is-rewritten, .wd-pai-org-badge.is-added, .wd-pai-org-badge.is-moved { color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-pai-org-text { font-size: var(--wd-fs-ui); color: var(--wd-text); line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
.wd-pai-org-atoms { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); }
.wd-pai-org-atom { font-size: var(--wd-fs-pane); color: var(--wd-text2); background: var(--wd-panel2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-xs); padding: var(--wd-s-1) var(--wd-s-2); }
.wd-pai-cross-card { display: flex; flex-direction: column; gap: var(--wd-s-1); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-2) var(--wd-s-3); background: var(--wd-panel); }
.wd-pai-cross-line { font-size: var(--wd-fs-ui); color: var(--wd-text); line-height: 1.5; }
.wd-pai-invalid { display: flex; flex-direction: column; gap: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-3); background: var(--wd-panel2); }
.wd-pai-invalid-t { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-pai-invalid-list { margin: 0; padding-left: var(--wd-s-5); display: flex; flex-direction: column; gap: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text2); line-height: 1.5; }

`

    /* 样式表按区域拆成 4 个源文件（01a–01d），按上面的顺序直接拼接；顺序即 CSS 级联顺序。 */
    const STYLE_SHEET = [STYLE_SHEET_PART_1, STYLE_SHEET_PART_2, STYLE_SHEET_PART_3, STYLE_SHEET_PART_4].join('')
