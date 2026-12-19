    /* ───────────────────────── 样式表 · 基础与主布局（变量 / 顶栏 / 首页 / 三栏 / 大纲 / 段落板 / 纸面 / 章节头） ───────────────────────── */

    /* 注意：不要把这个常量叫 CSS——所有模块共用一个闭包，会遮蔽全局 CSS 对象（CSS.escape 等）。 */
    const STYLE_SHEET_PART_1 = `
.wd-root { height: 100%; width: 100%; min-height: 0; display: flex; overflow: hidden; }
/* 变量作用域：凡是挂在 document.body 上的浮层（菜单 / 引用选择器 / 选中工具条 / AI 浮层 / 弹层 / 提示条）
   都必须列在这里，否则 var(--wd-*) 解析失败 → 背景透明、边框消失、字号回退（浮层会「透字」）。 */
.wd-root, .wd-app, .wd-overlay, .wd-toasts, .wd-menu, .wd-citepicker, .wd-selbar, .wd-aipop, .wd-rich-cite-pop, .wd-comment-cite-pop, .wd-comment-pop, .wd-table-menu, .wd-drop-caret, .wd-caption-editor {
  --wd-bg: var(--dsw-alias-bg-base, #ffffff);
  --wd-bg1: var(--dsw-alias-bg-layer-1, #f7f8fa);
  --wd-bg2: var(--dsw-alias-bg-layer-2, #f0f2f5);
  --wd-bg3: var(--dsw-alias-bg-layer-3, #e8ebef);
  --wd-panel: var(--dsw-alias-bg-base, #ffffff);
  --wd-border: var(--dsw-alias-border-l2, rgba(15, 23, 42, .12));
  --wd-border-soft: var(--dsw-alias-border-l1, rgba(15, 23, 42, .07));
  --wd-text: var(--dsw-alias-label-primary, #1b1f24);
  --wd-text2: var(--dsw-alias-label-secondary, #5b6470);
  --wd-text3: var(--dsw-alias-label-tertiary, #8a93a0);
  --wd-accent: var(--dsw-alias-brand-primary, #3b6cf5);
  --wd-accent-soft: rgba(59, 108, 245, .1);
  --wd-hover: var(--dsw-alias-interactive-bg-hover, rgba(15, 23, 42, .05));
  --wd-error: var(--dsw-alias-state-error-primary, #d1242f);
  --wd-error-soft: rgba(209, 36, 47, .08);
  --wd-ok: var(--dsw-alias-state-success-primary, #1a7f37);
  --wd-ok-soft: rgba(26, 127, 55, .1);
  --wd-warn: #b26a00;
  --wd-warn-soft: rgba(178, 106, 0, .1);
  --wd-comment: #6455c7;
  --wd-comment-soft: rgba(100, 85, 199, .11);
  --wd-comment-ring: rgba(100, 85, 199, .20);
  --wd-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  /* 统一的设计语言：一套界面字体、一套圆角（控件 7 / 卡片 10 / 纸面与浮层 12）、一套控件高度（28 / 24）。 */
  --wd-font-ui: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
  --wd-on-accent: #ffffff;
  --wd-accent-ring: rgba(59, 108, 245, .22);
  --wd-r-sm: 7px;
  --wd-r-md: 10px;
  --wd-r-lg: 12px;
  --wd-ctl-h: 28px;
  --wd-ctl-h-sm: 24px;
  /* 章节状态（相对最近一次提交派生）：空心灰 = 空白、蓝 = 有未提交修改、绿 = 已提交、红 = 失联或错误。
     橙色（--wd-warn）只留给真正的警告（引用问题、保存失败）。 */
  --wd-state-empty: var(--dsw-alias-border-l2, #c9ced6);
  --wd-state-draft: var(--dsw-alias-label-tertiary, #8a93a0);
  --wd-state-near: var(--wd-accent);
  --wd-state-done: var(--wd-ok);
  --wd-state-lost: var(--wd-error);
  /* 阴影只有三档：纸面、浮层、抽屉；其余一律 1px 边框。 */
  --wd-shadow-paper: 0 1px 2px rgba(15, 23, 42, .04), 0 12px 32px rgba(15, 23, 42, .05);
  --wd-shadow-pop: 0 10px 30px rgba(15, 23, 42, .16);
  /* 字号层级：界面 12.5 / 面板标题 11.5 / 正文 15（行高 1.9）。 */
  --wd-fs-ui: 12.5px;
  --wd-fs-pane: 11.5px;
  --wd-fs-body: 15px;
  --wd-lh-body: 1.9;
  /* 正文字体：默认跟随界面字体；偏好里可切到宋体（Songti SC / Noto Serif CJK SC）。 */
  --wd-font-body: inherit;
  --wd-paper-max: 760px;
  font-family: var(--wd-font-ui); font-size: var(--wd-fs-ui); line-height: 1.5; color: var(--wd-text); -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;
}
.wd-app { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--wd-bg); }
/* 正文字体偏好：宋体（学术写作常用）；只改纸面与镜像层，界面字体不变 */
.wd-app[data-body-font="serif"] { --wd-font-body: "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "SimSun", serif; }
.wd-iconbtn.on { color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-app * { box-sizing: border-box; }
.wd-app button, .wd-app input, .wd-app select, .wd-app textarea { font-family: inherit; }
.wd-app .grow { flex: 1 1 auto; min-width: 0; }
.wd-ic { display: inline-flex; align-items: center; justify-content: center; flex: none; }
.wd-ic svg { width: 100%; height: 100%; display: block; }
.wd-app button { font: inherit; color: inherit; }
.wd-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: var(--wd-ctl-h); padding: 0 10px; border-radius: var(--wd-r-sm); border: 1px solid var(--wd-border); background: var(--wd-bg); color: var(--wd-text); cursor: pointer; white-space: nowrap; font-size: 12.5px; font-weight: 500; line-height: 1; transition: background-color .12s ease-out, border-color .12s ease-out, color .12s ease-out, box-shadow .12s ease-out; }
.wd-btn:hover:not(:disabled) { background: var(--wd-hover); }
.wd-btn:disabled { opacity: .45; cursor: default; }
.wd-btn-primary { background: var(--wd-accent); border-color: var(--wd-accent); color: var(--wd-on-accent) !important; box-shadow: 0 1px 2px rgba(59, 108, 245, .28); }
.wd-btn-primary:hover:not(:disabled) { filter: brightness(1.06); background: var(--wd-accent); }
.wd-btn-danger { color: var(--wd-error) !important; border-color: rgba(209, 36, 47, .35); }
.wd-btn-ghost { border-color: transparent; background: transparent; }
.wd-btn-ghost:hover:not(:disabled) { background: var(--wd-hover); }
.wd-btn-sm { height: var(--wd-ctl-h-sm); padding: 0 8px; font-size: 12px; border-radius: 6px; }
.wd-iconbtn { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: none; background: transparent; color: var(--wd-text3); cursor: pointer; transition: background-color .12s ease-out, color .12s ease-out; }
.wd-iconbtn:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-iconbtn.wd-danger:hover { color: var(--wd-error); background: var(--wd-error-soft); }
.wd-input, .wd-select, .wd-textarea { border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); padding: 5px 8px; font: inherit; outline: none; transition: border-color .12s ease-out, box-shadow .12s ease-out; }
.wd-input:focus, .wd-select:focus, .wd-textarea:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 3px var(--wd-accent-soft); }
.wd-input { height: var(--wd-ctl-h); padding: 0 8px; }
.wd-textarea { resize: vertical; line-height: 1.7; }
.wd-select { height: var(--wd-ctl-h); padding: 0 8px; }
.wd-select.wd-select-sm { height: var(--wd-ctl-h-sm); font-size: 12px; padding: 0 6px; max-width: 124px; }
.wd-muted { color: var(--wd-text2); }
.wd-faint { color: var(--wd-text3); }
.wd-badge { display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 5px; background: var(--wd-bg2); color: var(--wd-text2); font-size: 11px; white-space: nowrap; }
.wd-badge-accent { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-badge-warn { background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-badge-err { background: var(--wd-error-soft); color: var(--wd-error); }
.wd-badge-ok { background: var(--wd-ok-soft); color: var(--wd-ok); }
/* 状态点：一个 8px 圆点说清章节 / 段落状态，不再用文字徽章。 */
.wd-dot { flex: none; display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--wd-state-draft); }
.wd-dot-empty { background: transparent; box-shadow: inset 0 0 0 1.5px var(--wd-state-empty); }
.wd-dot-draft { background: var(--wd-state-draft); }
.wd-dot-near { background: var(--wd-state-near); }
.wd-dot-done { background: var(--wd-state-done); }
.wd-dot-dirty { background: var(--wd-state-near); }
.wd-dot-committed { background: var(--wd-state-done); }
.wd-dot-lost { background: transparent; box-shadow: inset 0 0 0 1.5px var(--wd-state-lost); }
.wd-scroll { overflow: auto; min-height: 0; }
.wd-scroll::-webkit-scrollbar { width: 8px; height: 8px; }
.wd-scroll::-webkit-scrollbar-thumb { background: var(--wd-border); border-radius: 4px; }

/* top bar */
.wd-topbar { flex: none; display: flex; align-items: center; gap: 8px; padding: 24px 16px 10px; border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg); -webkit-app-region: drag; }
.wd-topbar > * { -webkit-app-region: no-drag; }
.wd-brand { display: flex; align-items: center; gap: 7px; font-weight: 650; font-size: 14.5px; letter-spacing: .3px; white-space: nowrap; }
.wd-brand .wd-brand-ic { width: 22px; height: 22px; color: var(--wd-accent); }
.wd-topbar-spacer { flex: 1; min-width: 8px; -webkit-app-region: drag; align-self: stretch; }
.wd-savedot { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--wd-text3); white-space: nowrap; }
.wd-savedot i { width: 6px; height: 6px; border-radius: 50%; background: var(--wd-ok); display: inline-block; }
.wd-savedot.saving i { background: var(--wd-warn); }
.wd-savedot.err i { background: var(--wd-error); }
.wd-topbar .wd-select { max-width: 200px; }
.wd-topbar .wd-select.wd-proj-select { max-width: 190px; min-width: 110px; }

/* home */
.wd-home { flex: 1; min-height: 0; overflow: auto; padding: 32px 40px 48px; }
.wd-home-inner { max-width: 920px; margin: 0 auto; }
.wd-home h1 { font-size: 26px; margin: 0 0 6px; font-weight: 650; letter-spacing: .5px; }
.wd-home .wd-sub { color: var(--wd-text2); margin-bottom: 22px; font-size: 13.5px; }
.wd-home-status { display: flex; align-items: center; gap: 8px; padding: 9px 12px; border-radius: 10px; background: var(--wd-bg1); border: 1px solid var(--wd-border-soft); margin-bottom: 22px; font-size: 12.5px; }
.wd-home-status .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--wd-ok); }
.wd-home-status.off .dot { background: var(--wd-error); }
.wd-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; margin-top: 14px; }
.wd-card { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); padding: 14px 14px 12px; background: var(--wd-bg); display: flex; flex-direction: column; gap: 8px; cursor: pointer; transition: border-color .12s, box-shadow .12s; }
.wd-card:hover { border-color: var(--wd-accent); box-shadow: 0 4px 18px rgba(15, 23, 42, .07); }
.wd-card-title { font-size: 15px; font-weight: 600; line-height: 1.4; word-break: break-word; }
.wd-card-meta { display: flex; flex-wrap: wrap; gap: 6px; color: var(--wd-text2); font-size: 12px; }
.wd-card-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 4px; color: var(--wd-text3); font-size: 11.5px; }
.wd-empty { padding: 26px 14px; text-align: center; color: var(--wd-text3); font-size: 12.5px; white-space: pre-line; }

/* workspace */
.wd-ws { flex: 1; min-height: 0; display: flex; position: relative; }
.wd-left { flex: none; width: 248px; min-height: 0; display: flex; flex-direction: column; border-right: 1px solid var(--wd-border-soft); background: var(--wd-bg1); }
.wd-tabs { flex: none; display: flex; padding: 6px 6px 0; gap: 2px; border-bottom: 1px solid var(--wd-border-soft); }
.wd-tab { flex: 1; height: 30px; border: none; background: transparent; border-radius: 7px 7px 0 0; cursor: pointer; color: var(--wd-text2); font-size: 12.5px; border-bottom: 2px solid transparent; }
.wd-tab:hover { color: var(--wd-text); background: var(--wd-hover); }
.wd-tab.active { color: var(--wd-accent); border-bottom-color: var(--wd-accent); font-weight: 600; }
.wd-left-tools { flex: none; display: flex; flex-wrap: wrap; gap: 5px; padding: 8px 8px 6px; }
.wd-left-list { flex: 1; min-height: 0; padding: 0 8px 12px; }
.wd-listitem { border-radius: 8px; padding: 8px 9px; cursor: pointer; border: 1px solid transparent; margin-bottom: 2px; }
.wd-listitem:hover { background: var(--wd-hover); }
.wd-listitem .t { font-size: 12.5px; font-weight: 500; line-height: 1.45; word-break: break-word; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-listitem .s { font-size: 11.5px; color: var(--wd-text3); margin-top: 2px; display: flex; gap: 5px; align-items: center; flex-wrap: wrap; }
.wd-listitem .x { font-size: 11.5px; color: var(--wd-text2); margin-top: 3px; line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.wd-listitem.wd-li-sel { display: flex; align-items: flex-start; gap: 8px; }
.wd-listitem.wd-li-sel > input[type=checkbox] { flex: none; margin: 3px 0 0; cursor: pointer; }
.wd-li-main { flex: 1; min-width: 0; cursor: pointer; }
.wd-listitem.selected { background: var(--wd-accent-soft); border-color: var(--wd-accent-soft); }
.wd-listitem.active { background: var(--wd-accent-soft); box-shadow: inset 2px 0 0 var(--wd-accent); }
.wd-listitem.active.selected { box-shadow: inset 2px 0 0 var(--wd-accent), inset 0 0 0 1px var(--wd-accent-soft); }
.wd-batch-host { position: absolute; left: 8px; right: 8px; bottom: 10px; z-index: 5; pointer-events: none; }
.wd-batchbar { pointer-events: auto; display: flex; align-items: center; gap: 6px; padding: 7px 10px; border-radius: 10px; background: var(--wd-bg); border: 1px solid var(--wd-border); box-shadow: 0 6px 20px rgba(0, 0, 0, .14); font-size: 12px; }
.wd-batch-count { font-weight: 600; color: var(--wd-accent); white-space: nowrap; }
.wd-lib-group { margin-bottom: 4px; }
.wd-lib-grouphead { display: flex; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 6px; position: sticky; top: 0; background: var(--wd-bg); z-index: 1; }
/* 悬停色是半透明的；分组头是 sticky 的，悬停时必须仍然不透明，否则滚到下面的行会透出来。 */
.wd-lib-grouphead:hover { background: linear-gradient(var(--wd-hover), var(--wd-hover)), var(--wd-bg); }
.wd-lib-grouptitle { flex: 1; min-width: 0; font-size: 11.5px; font-weight: 600; color: var(--wd-text2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
.wd-dropzone.over { outline: 2px dashed var(--wd-accent); outline-offset: -4px; }
.wd-drop-hint { display: none; position: absolute; inset: 0; align-items: center; justify-content: center; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: 13px; font-weight: 600; pointer-events: none; }
.wd-dropzone.over .wd-drop-hint { display: flex; }

/* center */
.wd-center { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; position: relative; }
.wd-runbar { flex: none; display: flex; align-items: center; gap: 8px; padding: 7px 12px; background: var(--wd-accent-soft); border-bottom: 1px solid var(--wd-border-soft); font-size: 12.5px; }
.wd-runbar .grow { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-center-body { flex: 1; min-height: 0; display: flex; }
/* 侧栏用浅灰底、纸面用纯白 + 极轻阴影：三列不再都是白底，靠底色和阴影分出「桌面」与「纸」。 */
.wd-outline { flex: none; width: 260px; min-height: 0; display: flex; flex-direction: column; border-right: 1px solid var(--wd-border-soft); background: var(--wd-bg1); }
.wd-pane-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 9px 10px 6px; }
.wd-pane-head > * { flex: none; }
.wd-pane-title { font-size: 12px; font-weight: 600; color: var(--wd-text2); letter-spacing: .3px; white-space: nowrap; }
.wd-outline-total { white-space: nowrap; font-size: 11.5px; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-outline-progress { flex: none; padding: 0 10px 8px; }
.wd-outline-progress > span { display: block; height: 4px; border-radius: 999px; background: var(--wd-bg3); overflow: hidden; }
.wd-outline-progress i { display: block; height: 100%; border-radius: 999px; background: var(--wd-accent); opacity: .85; }
.wd-outline-tools { flex: none; display: flex; flex-wrap: wrap; gap: 5px; padding: 0 10px 8px; }
.wd-tree { flex: 1; min-height: 0; padding: 0 6px 12px; overflow-x: hidden; }
.wd-node-row { display: flex; align-items: center; flex-wrap: wrap; gap: 2px; border-radius: 8px; padding: 5px 4px 5px 0; cursor: pointer; min-height: 32px; position: relative; transition: background-color .12s ease-out; }
.wd-node-row:hover { background: var(--wd-hover); }
.wd-node-row.active { background: var(--wd-accent-soft); box-shadow: inset 3px 0 0 var(--wd-accent); }
.wd-node-row.active .wd-node-title { color: var(--wd-accent); font-weight: 600; }
/* 拖拽手柄：悬停时出现在行首，仅作视觉提示（整行都可拖）。 */
.wd-node-grip { flex: none; width: 10px; height: 16px; margin-left: -2px; display: inline-flex; align-items: center; justify-content: center; color: var(--wd-text3); opacity: 0; pointer-events: none; transition: opacity .12s ease-out; }
.wd-node-row:hover .wd-node-grip { opacity: .7; }
.wd-node-caret { flex: none; width: 18px; height: 18px; display: inline-flex; align-items: center; justify-content: center; border: none; background: transparent; color: var(--wd-text3); cursor: pointer; padding: 0; border-radius: 4px; }
.wd-node-caret:hover { background: var(--wd-hover); }
.wd-node-caret.leaf { visibility: hidden; }
/* 派生编号（章 / 节 / 小节，实时算、不落盘）：弱化显示，标题仍是主角。 */
.wd-node-num { flex: none; font-size: 11px; line-height: 1.4; color: var(--wd-text3); font-variant-numeric: tabular-nums; margin-right: 2px; }
.wd-node-row.active .wd-node-num { color: var(--wd-accent); }
/* 标题最多两行：长标题不必靠悬停提示才看得到全。 */
.wd-node-title { flex: 1; min-width: 0; font-size: 12.5px; font-weight: 500; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.wd-node-words { flex: none; font-size: 11px; color: var(--wd-text3); margin-right: 2px; font-variant-numeric: tabular-nums; }
/* 章行第二行：几条笔记 / 几条计划 / 几段已写——大纲本身就是一张计划表，不用再翻进正文才知道进度 */
.wd-node-meta { flex: 0 0 auto; width: calc(100% - 38px); margin: -1px 2px 2px 36px; font-size: 11px; line-height: 1.4; color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.wd-node-row.active .wd-node-meta { color: var(--wd-text2); }
/* 「⋯」菜单：悬停 / 键盘聚焦时淡入；字数不再被它顶掉，行内容不跳变。 */
.wd-node-more { flex: none; width: 20px; height: 20px; opacity: 0; transition: opacity .12s ease-out; }
.wd-node-row:hover .wd-node-more, .wd-node-row:focus-within .wd-node-more, .wd-node-more[aria-expanded="true"] { opacity: 1; }
.wd-node-row:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: -1px; }
.wd-node-row.dragging { opacity: .45; }
.wd-node-row[data-drop-pos="before"] { box-shadow: inset 0 2px 0 var(--wd-accent); }
.wd-node-row[data-drop-pos="after"] { box-shadow: inset 0 -2px 0 var(--wd-accent); }
.wd-node-row[data-drop-pos="inside"], .wd-node-row.drop-into { background: var(--wd-accent-soft); outline: 1px dashed var(--wd-accent); outline-offset: -1px; }
/* 大纲底部的快捷键图例：把藏在悬停提示里的键盘操作摆到明处。 */
.wd-outline-legend { font-size: 11px; color: var(--wd-text3); line-height: 1.5; }
.wd-outline-foot { background: var(--wd-bg1); }
.wd-outline-newrow { display: flex; align-items: center; gap: 10px; padding: 0 2px; font-size: 11.5px; }
.wd-outline-newrow .wd-linkbtn:disabled { color: var(--wd-text3); cursor: not-allowed; opacity: .7; }
.wd-shortcut-list { display: flex; flex-direction: column; gap: 2px; }
.wd-shortcut-row { display: flex; align-items: center; gap: 10px; padding: 5px 2px; font-size: 12.5px; border-bottom: 1px solid var(--wd-border-soft); }
.wd-shortcut-row kbd { flex: none; min-width: 124px; font: inherit; font-size: 12px; color: var(--wd-text2); background: var(--wd-bg2); border-radius: 5px; padding: 2px 6px; }
.wd-node-children { margin-left: 14px; }

/* 速读抽屉：贴着编辑区右侧滑出，只读查阅笔记，不遮暗背景、不挤大纲与本章材料 */
.wd-peek { position: absolute; top: 0; right: 0; bottom: 0; z-index: 8; display: flex; flex-direction: column; width: clamp(300px, 44%, 440px); max-width: 100%; background: var(--wd-bg); border-left: 1px solid var(--wd-border); box-shadow: -10px 0 28px rgba(0, 0, 0, .12); }
.wd-peek-head { flex: none; display: flex; align-items: flex-start; gap: 8px; padding: 12px 12px 8px 14px; border-bottom: 1px solid var(--wd-border-soft); }
.wd-peek-headmain { flex: 1; min-width: 0; }
.wd-peek-kicker { display: block; font-size: 10.5px; font-weight: 600; letter-spacing: .6px; color: var(--wd-accent); }
.wd-peek-title { margin-top: 2px; font-size: 14px; font-weight: 600; line-height: 1.4; color: var(--wd-text); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-peek-nav { flex: none; display: flex; align-items: center; gap: 2px; }
.wd-peek-pos { font-size: 11px; color: var(--wd-text3); white-space: nowrap; padding: 0 2px; }
.wd-peek-body { flex: 1; min-height: 0; overflow-y: auto; padding: 12px 16px 18px; font-size: 13.5px; line-height: 1.75; color: var(--wd-text); outline: none; }
.wd-peek-body::selection, .wd-peek-body *::selection { background: var(--wd-accent-soft); }
.wd-peek-foot { flex: none; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 8px 12px; border-top: 1px solid var(--wd-border-soft); background: var(--wd-bg1); }
.wd-mat-row { position: relative; }
/* 行内操作：悬停 / 键盘聚焦时出现在行右侧，三类材料统一为「阅读 / 插入 / 解除」。 */
.wd-mat-rowacts { position: absolute; top: 4px; right: 4px; display: flex; align-items: center; gap: 1px; padding: 1px; border-radius: 8px; background: var(--wd-bg); box-shadow: 0 0 0 1px var(--wd-border-soft); opacity: 0; transition: opacity .12s ease-out; }
.wd-mat-row:hover .wd-mat-rowacts, .wd-mat-row:focus-within .wd-mat-rowacts { opacity: 1; }
.wd-mat-rowacts .wd-iconbtn { width: 22px; height: 22px; }
.wd-li-link { flex: none; margin-top: 1px; width: 22px; height: 22px; opacity: .35; }
.wd-listitem:hover .wd-li-link, .wd-li-link:focus, .wd-li-link.linked { opacity: .9; }
.wd-li-link.linked { color: var(--wd-accent); }
@media (max-width: 900px) {
  .wd-peek { width: min(420px, 78%); }
}
/* 停靠到右栏：笔记阅读占右栏（替代本章材料），编辑区自然让出宽度，不被遮挡；分隔条可拖拽调宽 */
.wd-peek-dock { flex: none; min-width: 260px; max-width: 58%; min-height: 0; display: flex; flex-direction: column; border-left: 1px solid var(--wd-border-soft); background: var(--wd-bg); }
.wd-dock-inner { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.wd-peek-dock .wd-peek-head { align-items: center; padding: 8px 8px 8px 10px; }
.wd-peek-dock .wd-peek-headmain { margin-left: 2px; }
.wd-peek-dock .wd-peek-body { padding: 12px 14px 18px; }
.wd-peek-dock .wd-dock-unpin { color: var(--wd-accent); }
.wd-split { flex: none; width: 6px; margin-left: -3px; margin-right: -3px; position: relative; z-index: 6; cursor: col-resize; touch-action: none; }
.wd-split::after { content: ''; position: absolute; top: 0; bottom: 0; left: 2px; width: 2px; background: transparent; transition: background .12s; }
.wd-split:hover::after, .wd-split:active::after, body.wd-col-resizing .wd-split::after { background: var(--wd-accent); }
body.wd-col-resizing { cursor: col-resize; user-select: none; -webkit-user-select: none; }
body.wd-col-resizing iframe, body.wd-col-resizing textarea { pointer-events: none; }
/* 段落板 storyboard：正文视图上方的段落条 + 整页卡片编辑 */
/* —— 段落板（storyboard）：编辑区左栏「段落板」+ 右正文并排；窄窗口收成正文上方段落条 —— */
.wd-editor-split { flex: 1; min-height: 0; display: flex; gap: 12px; }
.wd-editor-main { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.wd-sb-pane { flex: none; width: 256px; min-height: 0; display: flex; flex-direction: column; gap: 6px; padding-right: 12px; border-right: 1px solid var(--wd-border-soft); }
/* 段落板头部：单行不换行（标题 + 计数 + 两个按钮在 244px 内容宽度内放得下）。 */
.wd-sb-pane-head { flex: none; display: flex; flex-wrap: nowrap; align-items: center; gap: 6px; min-height: 26px; }
.wd-sb-pane-head > * { flex: none; white-space: nowrap; }
.wd-sb-pane-head .grow { flex: 1; min-width: 0; }
.wd-sb-pane-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding: 1px 2px 14px 1px; }
.wd-sb-pane-empty { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--wd-text2); padding: 10px; border: 1px dashed var(--wd-border-soft); border-radius: 10px; line-height: 1.55; }
.wd-sb-bar { flex: none; display: flex; flex-direction: column; gap: 6px; padding: 6px 8px; border: 1px solid var(--wd-border-soft); border-radius: 10px; background: var(--wd-bg1); }
.wd-sb-bar.wd-sb-mobile { display: none; }
/* 段落板因纸面预算降级为正文上方的段落条（19i 的 sbBarFit 写 data-sb-bar）：卡片列 / 窄轨收起，段落条显示 */
.wd-root[data-sb-bar] .wd-sb-pane { display: none; }
.wd-root[data-sb-bar] .wd-sb-bar.wd-sb-mobile { display: flex; }
.wd-sb-barhead { display: inline-flex; align-items: center; gap: 6px; border: none; background: transparent; cursor: pointer; padding: 2px; font: inherit; color: inherit; width: fit-content; max-width: 100%; }
.wd-sb-barhead .wd-faint { font-size: 11px; }
.wd-sb-bartitle { font-size: 12px; font-weight: 600; color: var(--wd-text); }
.wd-sb-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.wd-sb-chip { display: inline-flex; align-items: center; gap: 5px; max-width: 230px; border: 1px solid var(--wd-border); border-radius: 999px; background: var(--wd-bg); padding: 3px 8px 3px 4px; font: inherit; font-size: 11.5px; color: var(--wd-text2); cursor: pointer; line-height: 1.3; }
.wd-sb-chip:hover { border-color: var(--wd-accent); }
.wd-sb-chip.active { border-color: var(--wd-accent); background: var(--wd-accent-soft); color: var(--wd-text); }
.wd-sb-chip.done { opacity: .72; }
.wd-sb-chip.done .wd-sb-num { background: var(--wd-accent); color: var(--wd-on-accent); border-color: var(--wd-accent); }
.wd-sb-num { flex: none; display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 999px; border: 1px solid var(--wd-border); font-size: 10.5px; font-weight: 600; color: var(--wd-text2); background: var(--wd-bg2); }
.wd-sb-claim { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-sb-evcount { flex: none; font-size: 10.5px; color: var(--wd-text3); }
.wd-sb-card { display: flex; flex-direction: column; gap: 5px; padding: 6px 8px 8px; border: 1px solid var(--wd-border-soft); border-radius: 10px; background: var(--wd-bg); }
.wd-sb-card:focus-within { border-color: var(--wd-accent); }
.wd-sb-card.done { background: var(--wd-bg1); }
.wd-sb-card.done .wd-sb-claiminput { color: var(--wd-text2); }
.wd-sb-cardhead { display: flex; align-items: center; gap: 2px; }
.wd-sb-cardhead .grow { flex: 1; }
.wd-sb-cardhead .wd-iconbtn { width: 20px; height: 20px; }
.wd-sb-donebtn.on { color: var(--wd-accent); }
.wd-sb-claiminput { resize: none; min-height: 32px; padding: 4px 6px; font-size: 12.5px; line-height: 1.5; font-weight: 600; }
.wd-sb-contentinput { resize: none; min-height: 36px; padding: 4px 6px; font-size: 11.5px; line-height: 1.55; background: var(--wd-bg2); }
.wd-sb-evzone { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 4px 5px; border: 1px dashed var(--wd-border-soft); border-radius: 8px; min-height: 28px; }
.wd-sb-evzone.over { border-color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-sb-evlabel { font-size: 11px; color: var(--wd-text3); font-weight: 600; margin-right: 1px; }
.wd-sb-evchip { display: inline-flex; align-items: center; gap: 1px; padding: 1px 2px 1px 2px; border-radius: 999px; background: var(--wd-bg2); font-size: 11px; color: var(--wd-text); max-width: 200px; }
.wd-sb-evopen { display: inline-flex; align-items: center; gap: 3px; min-width: 0; border: none; background: transparent; padding: 2px 3px; font: inherit; font-size: 11px; color: var(--wd-text); cursor: pointer; }
.wd-sb-evopen:hover .t { text-decoration: underline; }
.wd-sb-evchip .t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.wd-sb-evchip .wd-iconbtn { width: 16px; height: 16px; }
.wd-sb-addbtn { padding: 0 6px; height: 22px; font-size: 11px; gap: 3px; }
.wd-sb-bar .wd-sb-card { margin-top: 2px; }

/* 段落卡默认折叠：只露主旨 + 正文对应 + 材料数 */
.wd-sb-card.collapsed { padding: 4px 5px 4px 7px; }
.wd-sb-cardrow { display: flex; align-items: center; gap: 2px; }
.wd-sb-cardrow .wd-sb-donebtn { width: 22px; height: 22px; }
.wd-sb-summary { flex: 1; min-width: 0; display: flex; align-items: center; gap: 5px; border: none; background: transparent; padding: 2px 2px 2px 0; font: inherit; color: inherit; cursor: pointer; text-align: left; }
.wd-sb-summary:hover .wd-sb-summaryclaim { color: var(--wd-accent); }
.wd-sb-summaryclaim { flex: 1; min-width: 0; font-size: 12px; color: var(--wd-text); line-height: 1.45; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; word-break: break-word; }
.wd-sb-summaryclaim.empty { color: var(--wd-text3); }
.wd-sb-anchorchip { flex: none; font-size: 10.5px; color: var(--wd-text2); background: var(--wd-bg2); border-radius: 999px; padding: 1px 5px; }
.wd-sb-card.collapsed.done .wd-sb-summaryclaim { color: var(--wd-text2); }
.wd-sb-anchor { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; font-size: 11px; padding: 1px 2px; }
.wd-sb-anchorbtn { border: none; background: transparent; padding: 2px 3px; border-radius: 6px; font: inherit; font-size: 11px; color: var(--wd-text2); cursor: pointer; text-align: left; }
.wd-sb-anchorbtn:hover { color: var(--wd-accent); text-decoration: underline; }
.wd-sb-anchortip { font-size: 11px; }
.wd-sb-anchoritem { display: inline-flex; align-items: center; gap: 1px; min-width: 0; max-width: 100%; }
.wd-sb-anchoritem .wd-sb-anchorbtn { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 180px; }
.wd-sb-anchoritem.lost .wd-sb-losttag { font-size: 11px; color: var(--wd-error, #b42318); background: rgba(180, 35, 24, .07); border-radius: 6px; padding: 1px 5px; }
.wd-sb-anchorchip.lost { color: var(--wd-error, #b42318); background: rgba(180, 35, 24, .07); }
.wd-sb-barheadrow { display: flex; align-items: center; gap: 6px; }
.wd-sb-barheadrow .grow { flex: 1; }
/* 段落轨（写作态，132px）：每张卡一行——序号 + 状态点 + 主旨首行 */
.wd-sb-rail { flex: none; width: 132px; min-height: 0; display: flex; flex-direction: column; gap: 6px; padding-right: 12px; border-right: 1px solid var(--wd-border-soft); overflow-y: auto; }
.wd-sb-rail-head { flex: none; display: flex; align-items: center; gap: 4px; min-height: 26px; }
.wd-sb-rail-head .grow { flex: 1; min-width: 0; }
.wd-sb-rail-head .wd-iconbtn { width: 22px; height: 22px; }
.wd-sb-rail-list { display: flex; flex-direction: column; gap: 2px; padding-bottom: 14px; }
.wd-sb-railitem { display: flex; flex-direction: column; gap: 2px; border-radius: 8px; }
.wd-sb-railrow { display: flex; align-items: center; gap: 5px; width: 100%; padding: 4px 4px; border: 0; background: transparent; border-radius: 8px; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.wd-sb-railrow:hover { background: var(--wd-hover); }
.wd-sb-railclaim { flex: 1; min-width: 0; font-size: 11.5px; line-height: 1.45; color: var(--wd-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-sb-railclaim.empty { color: var(--wd-text3); }
.wd-sb-railitem.done .wd-sb-railclaim { color: var(--wd-text2); }
.wd-sb-raildot { flex: none; width: 8px; height: 8px; border-radius: 50%; border: 1.5px solid var(--wd-state-empty, #C9CED6); background: transparent; }
.wd-sb-raildot.on { background: var(--wd-accent); border-color: var(--wd-accent); }
.wd-sb-raildot.lost { border: 1.5px dashed var(--wd-state-lost, #D1242F); background: transparent; }
.wd-sb-railfix { align-self: flex-start; margin: 0 0 2px 22px; border: 0; background: transparent; padding: 1px 2px; font: inherit; font-size: 11px; color: var(--wd-state-lost, #D1242F); cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.wd-sb-autotag { flex: none; font-size: 10px; color: var(--wd-text3); border: 1px solid var(--wd-border-soft); border-radius: 999px; padding: 0 4px; line-height: 1.5; }
.wd-root[data-sb-bar] .wd-sb-rail { display: none; }
.wd-sb-bar-empty { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12px; color: var(--wd-text2); padding: 4px 2px 2px; line-height: 1.5; }
.wd-sb-bar-empty .wd-btn { flex: none; }
.wd-editor-wrap { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.wd-editor-empty { flex: 1; display: flex; align-items: center; justify-content: center; color: var(--wd-text3); font-size: 13px; padding: 30px; text-align: center; }
.wd-editor { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 10px 14px 0; gap: 8px; }
.wd-chapter-head { flex: none; display: flex; align-items: center; gap: 8px; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; }
.wd-editor > .wd-chapter-path, .wd-editor > .wd-empty-hints { width: 100%; max-width: var(--wd-paper-max); margin-left: auto; margin-right: auto; }
/* 文稿题名：编辑区最上方常驻的论文 / 专著题目（主标题 + 可选副标题） */
.wd-doctitle { flex: none; position: relative; display: flex; flex-direction: column; gap: 1px; padding: 10px 14px 7px; border-bottom: 1px solid var(--wd-border-soft); width: 100%; max-width: calc(var(--wd-paper-max) + 28px); margin: 0 auto; box-sizing: border-box; }
.wd-doc-title { width: 100%; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--wd-text); font-family: inherit; font-size: 19px; font-weight: 700; line-height: 1.4; letter-spacing: .2px; padding: 3px 6px; outline: none; }
.wd-doc-subtitle { width: 100%; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--wd-text2); font-family: inherit; font-size: 13px; line-height: 1.5; padding: 2px 6px; outline: none; }
.wd-doc-title:hover, .wd-doc-subtitle:hover { background: var(--wd-hover); }
.wd-doc-title:focus, .wd-doc-subtitle:focus { border-color: var(--wd-accent); background: var(--wd-bg); }
.wd-doc-title::placeholder { color: var(--wd-text3); }
/* 副标题placeholder 平时不显示，悬停 / 聚焦才提示，保持稿纸题名区干净 */
.wd-doc-subtitle::placeholder { color: transparent; }
.wd-doc-subtitle:hover::placeholder, .wd-doc-subtitle:focus::placeholder { color: var(--wd-text3); }
.wd-doc-savedtip { position: absolute; right: 16px; top: 16px; font-size: 11px; color: var(--wd-text3); pointer-events: none; }
/* 写作设定 / AI 辅助折叠区（默认收起） */
.wd-helper { flex: none; display: flex; flex-direction: column; gap: 8px; padding: 8px 10px 10px; border: 1px solid var(--wd-border-soft); border-radius: 10px; background: var(--wd-bg1); }
.wd-helper-group { display: flex; flex-direction: column; gap: 6px; }
.wd-helper-group + .wd-helper-group { padding-top: 8px; border-top: 1px dashed var(--wd-border-soft); }
.wd-helper-title { display: flex; align-items: baseline; gap: 6px; font-size: 11.5px; font-weight: 600; color: var(--wd-text2); }
.wd-helper-title .wd-faint { font-weight: 400; font-size: 11px; }
.wd-helper .wd-ai-bar { padding: 0; flex-wrap: wrap; }
.wd-helper .wd-ai-instruction { flex: 1 1 220px; min-width: 150px; }
.wd-chapter-title { flex: 1; min-width: 0; font-size: 16px; font-weight: 600; border: 1px solid transparent; border-radius: 7px; padding: 4px 7px; background: transparent; color: var(--wd-text); outline: none; }
.wd-chapter-title:hover { background: var(--wd-hover); }
.wd-chapter-title:focus { border-color: var(--wd-accent); background: var(--wd-bg); }
.wd-chapter-path { flex: none; font-size: 11.5px; color: var(--wd-text3); margin-top: -2px; }
.wd-reqrow { flex: none; display: flex; gap: 8px; align-items: flex-start; }
.wd-reqrow .wd-req { flex: 1; min-width: 0; min-height: 34px; max-height: 120px; font-size: 12.5px; padding: 6px 8px; }
.wd-target { flex: none; display: flex; align-items: center; gap: 4px; font-size: 12px; color: var(--wd-text2); padding-top: 4px; }
/* 写作要求继承提示（设计稿 §8.2）：本节没写要求时显示上级要求，输入即覆盖 */
.wd-req-inherit { flex: none; margin-top: 4px; font-size: 11.5px; line-height: 1.5; padding-left: 8px; border-left: 2px solid var(--wd-border); }
.wd-target .wd-input { width: 68px; height: var(--wd-ctl-h-sm); text-align: right; padding: 0 6px; }
.wd-chips { flex: none; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.wd-chip { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 9px; border-radius: 999px; border: 1px solid var(--wd-border); background: var(--wd-bg); color: var(--wd-text2); font-size: 12px; cursor: pointer; transition: border-color .12s ease-out, color .12s ease-out, background-color .12s ease-out; }
.wd-chip:hover { border-color: var(--wd-accent); color: var(--wd-accent); }
.wd-chip.on { border-color: var(--wd-accent); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-chip.plain { cursor: default; }
.wd-chip.plain:hover { border-color: var(--wd-border); color: var(--wd-text2); }
/* 纸面：白底 + 1px 细边 + 极轻阴影，与两侧浅灰侧栏分出层级；宽度上限由 --wd-paper-max 控制，超出居中留白。 */
.wd-draft-wrap { position: relative; flex: 1; min-height: 120px; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; display: flex; flex-direction: column; border: 1px solid var(--wd-border-soft); border-radius: 12px; overflow: hidden; background: var(--wd-bg); box-shadow: var(--wd-shadow-paper); }
/* 选中文字浮动工具条：跟着选区走，不占正文上方的高度。 */
.wd-selbar { position: fixed; z-index: 10072; display: flex; align-items: center; gap: 4px; padding: 4px 5px; background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: 10px; box-shadow: var(--wd-shadow-pop, 0 10px 30px rgba(0,0,0,.18)); }
.wd-selbar .wd-btn { white-space: nowrap; }
.wd-selbar-count { padding: 0 5px; font-size: 11px; color: var(--wd-text3); white-space: nowrap; }
.wd-selbar.prompt { padding: 5px 6px; }
.wd-selbar.prompt > svg { flex: none; margin-left: 3px; color: var(--wd-text3); }
.wd-selbar-input { width: 320px; max-width: 46vw; height: 28px; font-size: 12px; }
/* 章节头 ✦ AI 浮层：模型 + 要求 + 生成 / 续写，点完即收。 */
.wd-aipop { position: fixed; z-index: 10072; width: 368px; max-width: 92vw; display: flex; flex-direction: column; gap: 8px; padding: 10px; background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: 12px; box-shadow: var(--wd-shadow-pop, 0 10px 30px rgba(0,0,0,.18)); }
.wd-aipop-row { display: flex; align-items: center; gap: 8px; }
.wd-aipop-row .wd-select { flex: 1; min-width: 0; max-width: none; width: auto; }
.wd-aipop-label { flex: none; font-size: 12px; color: var(--wd-text2); }
.wd-aipop .wd-input { width: 100%; height: 30px; font-size: 12.5px; }
.wd-aipop-actions { display: flex; align-items: center; gap: 6px; }
.wd-aipop-hint { font-size: 11.5px; color: var(--wd-text3); line-height: 1.5; }
.wd-draft { position: relative; z-index: 1; flex: 1; min-height: 0; width: 100%; border: none; outline: none; resize: none; overflow-y: auto; padding: 16px 24px; font: inherit; font-family: var(--wd-font-body); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); background: transparent; color: var(--wd-text); }
/* 镜像层：与正文逐字对齐的装饰层（引用胶囊 / 段落槽标记 / 段落高亮），垫在 textarea 下面，不接收点击。 */
.wd-paper-mirror { position: absolute; top: 0; left: 0; right: 0; bottom: 0; z-index: 0; overflow: hidden; pointer-events: none; color: transparent; white-space: pre-wrap; overflow-wrap: break-word; overflow: hidden; padding: 16px 24px; font-family: var(--wd-font-body); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); }
.wd-bd-cite { background: var(--wd-accent-soft); border-radius: 4px; box-shadow: 0 0 0 1px rgba(59, 108, 245, .16); }
.wd-bd-comment { background: var(--wd-comment-soft); border-radius: 4px; box-shadow: 0 0 0 1px var(--wd-comment-ring); color: transparent; }
.wd-bd-para.hl { background: rgba(59, 108, 245, .10); border-radius: 3px; }
.wd-gutter-dot { position: absolute; left: 13px; width: 11px; height: 11px; padding: 0; border-radius: 50%; border: 1.5px solid var(--wd-state-empty, #C9CED6); background: transparent; pointer-events: auto; cursor: pointer; transition: transform .12s ease-out; }
.wd-gutter-dot.on { background: var(--wd-accent); border-color: var(--wd-accent); }
.wd-gutter-dot.done { background: var(--wd-state-done, #1A7F37); border-color: var(--wd-state-done, #1A7F37); }
.wd-gutter-dot:hover { transform: scale(1.35); }
.wd-draft::placeholder { color: var(--wd-text3); }
.wd-editor-foot { flex: none; display: flex; align-items: center; gap: 10px; padding: 5px 2px 8px; font-size: 12px; color: var(--wd-text3); }
.wd-editor-foot .grow { flex: 1; }
.wd-draft-progress { flex: none; width: 72px; height: 4px; border-radius: 999px; background: var(--wd-bg3); overflow: hidden; }
.wd-draft-progress > i { display: block; height: 100%; border-radius: 999px; background: var(--wd-accent); }
.wd-issue-link { cursor: pointer; color: var(--wd-warn); }
.wd-issue-link:hover { text-decoration: underline; }
`
