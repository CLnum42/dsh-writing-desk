    /* ───────────────────────── 样式表 ───────────────────────── */

    /* 注意：不要把这个常量叫 CSS——所有模块共用一个闭包，会遮蔽全局 CSS 对象（CSS.escape 等）。 */
    const STYLE_SHEET = `
.wd-root { height: 100%; width: 100%; min-height: 0; display: flex; overflow: hidden; }
/* 变量作用域：凡是挂在 document.body 上的浮层（菜单 / 引用选择器 / 选中工具条 / AI 浮层 / 弹层 / 提示条）
   都必须列在这里，否则 var(--wd-*) 解析失败 → 背景透明、边框消失、字号回退（浮层会「透字」）。 */
.wd-root, .wd-app, .wd-overlay, .wd-toasts, .wd-menu, .wd-citepicker, .wd-selbar, .wd-aipop {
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
  --wd-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  /* 章节 / 段落状态：灰 = 空白、灰蓝 = 草稿、蓝 = 接近目标、绿 = 定稿、红 = 失联或错误。
     橙色（--wd-warn）只留给真正的警告（引用问题、保存失败），不再用来表示「草稿」这种正常状态。 */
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
  font-family: inherit; font-size: 13px; line-height: 1.55; color: var(--wd-text);
}
.wd-app { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--wd-bg); }
/* 正文字体偏好：宋体（学术写作常用）；只改纸面与镜像层，界面字体不变 */
.wd-app[data-body-font="serif"] { --wd-font-body: "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "SimSun", serif; }
.wd-iconbtn.on { color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-app * { box-sizing: border-box; }
.wd-ic { display: inline-flex; align-items: center; justify-content: center; flex: none; }
.wd-ic svg { width: 100%; height: 100%; display: block; }
.wd-app button { font: inherit; color: inherit; }
.wd-btn { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--wd-border); background: var(--wd-bg); color: var(--wd-text); cursor: pointer; white-space: nowrap; font-size: 12.5px; }
.wd-btn:hover:not(:disabled) { background: var(--wd-hover); }
.wd-btn:disabled { opacity: .45; cursor: default; }
.wd-btn-primary { background: var(--wd-accent); border-color: var(--wd-accent); color: var(--wd-on-accent, #fff) !important; }
.wd-btn-primary:hover:not(:disabled) { filter: brightness(1.06); background: var(--wd-accent); }
.wd-btn-danger { color: var(--wd-error) !important; border-color: rgba(209, 36, 47, .35); }
.wd-btn-ghost { border-color: transparent; background: transparent; }
.wd-btn-ghost:hover:not(:disabled) { background: var(--wd-hover); }
.wd-btn-sm { height: 24px; padding: 0 7px; font-size: 12px; border-radius: 6px; }
.wd-iconbtn { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: none; background: transparent; color: var(--wd-text3); cursor: pointer; }
.wd-iconbtn:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-iconbtn.wd-danger:hover { color: var(--wd-error); background: var(--wd-error-soft); }
.wd-input, .wd-select, .wd-textarea { border: 1px solid var(--wd-border); border-radius: 7px; background: var(--wd-bg); color: var(--wd-text); padding: 5px 8px; font: inherit; outline: none; }
.wd-input:focus, .wd-select:focus, .wd-textarea:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-textarea { resize: vertical; line-height: 1.7; }
.wd-select { height: 28px; padding: 0 6px; }
.wd-select.wd-select-sm { height: 24px; font-size: 12px; padding: 0 4px; max-width: 124px; }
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
.wd-dot-lost { background: transparent; box-shadow: inset 0 0 0 1.5px var(--wd-state-lost); }
.wd-scroll { overflow: auto; min-height: 0; }
.wd-scroll::-webkit-scrollbar { width: 8px; height: 8px; }
.wd-scroll::-webkit-scrollbar-thumb { background: var(--wd-border); border-radius: 4px; }

/* top bar */
.wd-topbar { flex: none; display: flex; align-items: center; gap: 10px; padding: 26px 16px 10px; border-bottom: 1px solid var(--wd-border-soft); -webkit-app-region: drag; }
.wd-topbar > * { -webkit-app-region: no-drag; }
.wd-brand { display: flex; align-items: center; gap: 7px; font-weight: 600; font-size: 15px; letter-spacing: .5px; white-space: nowrap; }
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
.wd-card { border: 1px solid var(--wd-border); border-radius: 12px; padding: 14px 14px 12px; background: var(--wd-bg); display: flex; flex-direction: column; gap: 8px; cursor: pointer; transition: border-color .12s, box-shadow .12s; }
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
.wd-pane-title { font-size: 12px; font-weight: 600; color: var(--wd-text2); letter-spacing: .4px; white-space: nowrap; }
.wd-outline-total { white-space: nowrap; }
.wd-outline-tools { flex: none; display: flex; flex-wrap: wrap; gap: 5px; padding: 0 10px 8px; }
.wd-tree { flex: 1; min-height: 0; padding: 0 6px 16px; }
.wd-node-row { display: flex; align-items: center; flex-wrap: wrap; gap: 2px; border-radius: 7px; padding: 4px 4px 4px 0; cursor: pointer; min-height: 30px; position: relative; }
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
.wd-node-title { flex: 1; min-width: 0; font-size: 12.5px; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.wd-node-words { flex: none; font-size: 11px; color: var(--wd-text3); margin-right: 2px; font-variant-numeric: tabular-nums; }
/* 章行第二行：几条笔记 / 几条计划 / 几段已写——大纲本身就是一张计划表，不用再翻进正文才知道进度 */
.wd-node-meta { flex: 0 0 100%; margin: -1px 0 1px 36px; font-size: 10.5px; line-height: 1.4; color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.wd-node-row.active .wd-node-meta { color: var(--wd-text2); }
/* 「⋯」菜单：悬停 / 键盘聚焦时淡入；字数不再被它顶掉，行内容不跳变。 */
.wd-node-more { flex: none; width: 20px; height: 20px; opacity: 0; transition: opacity .12s ease-out; }
.wd-node-row:hover .wd-node-more, .wd-node-row:focus-within .wd-node-more, .wd-node-more[aria-expanded="true"] { opacity: 1; }
.wd-node-row:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: -1px; }
.wd-node-row.dragging { opacity: .45; }
.wd-node-row[data-drop-pos="before"] { box-shadow: inset 0 2px 0 var(--wd-accent); }
.wd-node-row[data-drop-pos="after"] { box-shadow: inset 0 -2px 0 var(--wd-accent); }
.wd-node-row[data-drop-pos="inside"] { background: var(--wd-accent-soft); outline: 1px dashed var(--wd-accent); outline-offset: -1px; }
/* 大纲底部的快捷键图例：把藏在悬停提示里的键盘操作摆到明处。 */
.wd-outline-legend { font-size: 11px; color: var(--wd-text3); line-height: 1.5; }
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
.wd-chapter-head { flex: none; display: flex; align-items: center; gap: 8px; }
/* 文稿题名：编辑区最上方常驻的论文 / 专著题目（主标题 + 可选副标题） */
.wd-doctitle { flex: none; position: relative; display: flex; flex-direction: column; gap: 1px; padding: 10px 14px 7px; border-bottom: 1px solid var(--wd-border-soft); }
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
.wd-target .wd-input { width: 68px; text-align: right; padding: 4px 6px; }
.wd-chips { flex: none; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.wd-chip { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 8px; border-radius: 12px; border: 1px solid var(--wd-border); background: var(--wd-bg); color: var(--wd-text2); font-size: 12px; cursor: pointer; }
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
.wd-aipop { position: fixed; z-index: 10072; width: 320px; max-width: 92vw; display: flex; flex-direction: column; gap: 8px; padding: 10px; background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: 12px; box-shadow: var(--wd-shadow-pop, 0 10px 30px rgba(0,0,0,.18)); }
.wd-aipop-row { display: flex; align-items: center; gap: 8px; }
.wd-aipop-row .wd-select { flex: 1; min-width: 0; }
.wd-aipop-label { flex: none; font-size: 12px; color: var(--wd-text2); }
.wd-aipop .wd-input { width: 100%; height: 30px; font-size: 12.5px; }
.wd-aipop-actions { display: flex; align-items: center; gap: 6px; }
.wd-aipop-hint { font-size: 11.5px; color: var(--wd-text3); line-height: 1.5; }
.wd-draft { position: relative; z-index: 1; flex: 1; min-height: 0; width: 100%; border: none; outline: none; resize: none; overflow-y: auto; padding: 16px 24px; font: inherit; font-family: var(--wd-font-body); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); background: transparent; color: var(--wd-text); }
/* 镜像层：与正文逐字对齐的装饰层（引用胶囊 / 段落槽标记 / 段落高亮），垫在 textarea 下面，不接收点击。 */
.wd-paper-mirror { position: absolute; top: 0; left: 0; right: 0; bottom: 0; z-index: 0; overflow: hidden; pointer-events: none; color: transparent; white-space: pre-wrap; overflow-wrap: break-word; overflow: hidden; padding: 16px 24px; font-family: var(--wd-font-body); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); }
.wd-bd-cite { background: var(--wd-accent-soft); border-radius: 4px; box-shadow: 0 0 0 1px rgba(59, 108, 245, .16); }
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

/* preview */
.wd-preview { flex: none; display: flex; flex-direction: column; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; border: 1px solid var(--wd-border-soft); border-radius: 12px; background: var(--wd-bg); box-shadow: var(--wd-shadow-paper); overflow: hidden; }
/* 底部面板：默认 38%，可拖到 20%–60%；折叠后只剩一行状态条 */
.wd-preview-sheet { min-height: 96px; }
.wd-preview-grip { flex: none; height: 7px; cursor: row-resize; touch-action: none; position: relative; }
.wd-preview-grip::after { content: ''; position: absolute; left: 50%; top: 2px; width: 34px; height: 3px; margin-left: -17px; border-radius: 999px; background: var(--wd-border); opacity: .7; }
.wd-preview-grip:hover::after { background: var(--wd-accent); opacity: 1; }
.wd-preview-min { border-radius: 10px; }
.wd-preview-minbar { display: flex; align-items: center; gap: 6px; width: 100%; padding: 6px 10px; border: 0; background: transparent; color: inherit; font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
.wd-preview-minbar:hover { background: var(--wd-hover); }
.wd-preview-minbar .t { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-preview-minbar .grow { flex: 1; }
body.wd-row-resizing, body.wd-row-resizing * { cursor: row-resize !important; user-select: none; }
.wd-preview-head { flex: none; display: flex; align-items: center; gap: 6px; padding: 5px 8px; border-bottom: 1px solid var(--wd-border-soft); font-size: 12px; font-weight: 600; }
.wd-preview-head .grow { flex: 1; }
.wd-preview-body { flex: 1; min-height: 0; overflow: auto; padding: 8px 10px; }
.wd-preview-text { white-space: pre-wrap; word-break: break-word; font-size: 13px; line-height: 1.8; margin: 0; font-family: inherit; }
.wd-preview-diff { display: flex; flex-direction: column; gap: 8px; }
.wd-preview-diff .box { border-radius: 7px; padding: 6px 8px; font-size: 12.5px; white-space: pre-wrap; word-break: break-word; }
.wd-preview-diff .old { background: var(--wd-error-soft); }
.wd-preview-diff .new { background: var(--wd-ok-soft); }
.wd-preview-diff .lbl { font-size: 11px; color: var(--wd-text3); margin-bottom: 2px; }
.wd-preview-foot { flex: none; display: flex; align-items: center; gap: 6px; padding: 6px 8px; border-top: 1px solid var(--wd-border-soft); }
.wd-preview-foot .grow { flex: 1; }
.wd-preview-err { color: var(--wd-error); font-size: 12.5px; white-space: pre-wrap; }
.wd-dots::after { content: ''; animation: wd-dots 1.2s steps(4, end) infinite; }
@keyframes wd-dots { 0% { content: ''; } 25% { content: '.'; } 50% { content: '..'; } 75% { content: '...'; } }

/* modal */
.wd-overlay { position: fixed; inset: 0; z-index: 10050; background: rgba(15, 23, 42, .38); display: flex; align-items: center; justify-content: center; padding: 24px; -webkit-app-region: no-drag; }
.wd-modal { max-width: calc(100vw - 40px); max-height: calc(100vh - 48px); display: flex; flex-direction: column; background: var(--wd-bg, #fff); color: var(--wd-text, #1b1f24); border-radius: 14px; box-shadow: 0 18px 60px rgba(0, 0, 0, .28); overflow: hidden; font-size: 13px; }
.wd-modal * { box-sizing: border-box; }
.wd-modal-head { flex: none; display: flex; align-items: center; justify-content: space-between; padding: 12px 14px 10px; border-bottom: 1px solid var(--wd-border-soft, rgba(15,23,42,.08)); }
.wd-modal-title { font-size: 14px; font-weight: 600; }
.wd-modal-body { flex: 1; min-height: 0; overflow: auto; padding: 12px 14px; }
.wd-modal-foot { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 10px 14px; border-top: 1px solid var(--wd-border-soft, rgba(15,23,42,.08)); }
.wd-modal .wd-btn, .wd-modal .wd-iconbtn, .wd-modal .wd-input, .wd-modal .wd-select, .wd-modal .wd-textarea { font-family: inherit; font-size: 12.5px; }
.wd-modal .wd-btn { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 10px; border-radius: 7px; border: 1px solid var(--wd-border); background: var(--wd-bg); color: var(--wd-text); cursor: pointer; white-space: nowrap; }
.wd-modal .wd-btn:hover:not(:disabled) { background: var(--wd-hover); }
.wd-modal .wd-btn:disabled { opacity: .45; cursor: default; }
.wd-modal .wd-btn-primary { background: var(--wd-accent); border-color: var(--wd-accent); color: var(--wd-on-accent, #fff) !important; }
.wd-modal .wd-btn-danger { color: var(--wd-error) !important; border-color: rgba(209, 36, 47, .35); }
.wd-trash-group { margin-bottom: 12px; }
.wd-trash-group-title { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; margin: 0 0 6px 2px; }
.wd-trash-item { display: flex; align-items: flex-start; gap: 10px; padding: 8px 9px; border: 1px solid var(--wd-border-soft); border-radius: 8px; margin-bottom: 5px; }
.wd-trash-item-main { flex: 1; min-width: 0; }
.wd-trash-item .t { display: flex; align-items: center; gap: 5px; font-size: 12.5px; font-weight: 500; word-break: break-word; }
.wd-trash-item .s { font-size: 11.5px; color: var(--wd-text3); margin-top: 2px; }
.wd-trash-item .x { font-size: 11.5px; color: var(--wd-text2); margin-top: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-trash-item .wd-btn { flex: none; }
.wd-modal .wd-iconbtn { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: none; background: transparent; color: var(--wd-text3); cursor: pointer; }
.wd-modal .wd-iconbtn:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-modal .wd-input, .wd-modal .wd-select, .wd-modal .wd-textarea { border: 1px solid var(--wd-border); border-radius: 7px; background: var(--wd-bg); color: var(--wd-text); padding: 5px 8px; outline: none; }
.wd-modal .wd-input:focus, .wd-modal .wd-select:focus, .wd-modal .wd-textarea:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-form-row { display: flex; flex-direction: column; gap: 4px; margin-bottom: 12px; }
.wd-form-row > label { font-size: 12px; color: var(--wd-text2); font-weight: 500; }
.wd-form-hint { font-size: 11.5px; color: var(--wd-text3); line-height: 1.5; }
.wd-radio-row { display: flex; align-items: center; gap: 6px; padding: 5px 0; cursor: pointer; }
.wd-dialog-text { line-height: 1.7; white-space: pre-wrap; }
.wd-err-text { color: var(--wd-error); font-size: 12px; white-space: pre-wrap; }
.wd-note-list { display: flex; flex-direction: column; gap: 4px; max-height: 240px; overflow: auto; border: 1px solid var(--wd-border-soft); border-radius: 8px; padding: 4px; }
.wd-check-row { display: flex; align-items: flex-start; gap: 7px; padding: 5px 6px; border-radius: 6px; cursor: pointer; font-size: 12.5px; line-height: 1.45; }
.wd-check-row:hover { background: var(--wd-hover); }
.wd-check-row input { margin-top: 2px; }
.wd-filepre { white-space: pre-wrap; word-break: break-word; font-family: inherit; font-size: 13px; line-height: 1.8; background: var(--wd-bg1); border-radius: 8px; padding: 10px 12px; max-height: 52vh; overflow: auto; margin: 0; }
.wd-filepre-locate { max-height: 58vh; }
.wd-filemark { background: #ffe873; color: inherit; border-radius: 3px; padding: 1px 0; box-shadow: 0 0 0 2px #ffe873; scroll-margin: 80px; }
.wd-fileloc { display: flex; flex-direction: column; gap: 8px; }
.wd-fileloc-hint { margin: 0; }
.wd-fileloc-miss { color: var(--wd-warn, #9a6700); }
/* Zotero 改动同步弹窗 */
.wd-sync { display: flex; flex-direction: column; gap: 10px; min-height: 120px; }
.wd-sync-stats { display: flex; flex-wrap: wrap; gap: 6px; }
.wd-sync-stat { display: inline-flex; align-items: baseline; gap: 4px; font-size: 12px; padding: 3px 10px; border-radius: 999px; background: var(--wd-bg1); border: 1px solid var(--wd-border-soft); color: var(--wd-text2); }
.wd-sync-stat b { font-weight: 600; font-size: 13px; }
.wd-sync-stat.accent { color: var(--wd-accent); background: var(--wd-accent-soft); border-color: transparent; }
.wd-sync-stat.warn { color: var(--wd-warn); background: var(--wd-warn-soft); border-color: transparent; }
.wd-sync-stat.err { color: var(--wd-error); background: var(--wd-error-soft); border-color: transparent; }
.wd-sync-sec { display: flex; align-items: baseline; gap: 8px; margin-top: 4px; }
.wd-sync-sec-title { font-size: 13px; font-weight: 600; white-space: nowrap; }
.wd-sync-sec .wd-faint { flex: 1 1 auto; font-size: 12px; }
.wd-sync-list { display: flex; flex-direction: column; gap: 6px; max-height: 44vh; overflow: auto; padding-right: 2px; }
.wd-sync-row { display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px; border: 1px solid var(--wd-border-soft); border-radius: 8px; background: var(--wd-bg); cursor: pointer; }
.wd-sync-row.on { border-color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-sync-row.locked { cursor: default; background: var(--wd-bg1); }
.wd-sync-row input { margin: 3px 0 0; flex: none; }
.wd-sync-lock { width: 16px; height: 16px; flex: none; display: inline-flex; align-items: center; justify-content: center; color: var(--wd-text3); margin-top: 1px; }
.wd-sync-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.wd-sync-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.wd-sync-title { font-size: 13px; font-weight: 500; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.wd-sync-diff { display: flex; flex-direction: column; gap: 2px; font-size: 12px; line-height: 1.6; }
.wd-sync-old { color: var(--wd-text3); padding-left: 7px; border-left: 2px solid var(--wd-border); }
.wd-sync-new { color: var(--wd-text); padding-left: 7px; border-left: 2px solid var(--wd-accent); }
.wd-sync-inline { font-size: 12px; color: var(--wd-text2); display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.wd-sync-inline .wd-sync-old, .wd-sync-inline .wd-sync-new { padding: 0; border: 0; }
.wd-sync-foot { display: flex; align-items: center; gap: 8px; width: 100%; }
.wd-pk-pv-actions { display: inline-flex; align-items: center; gap: 6px; }
.wd-mediawrap { display: flex; justify-content: center; align-items: center; background: var(--wd-bg1); border-radius: 8px; padding: 10px; min-height: 80px; }
.wd-mediawrap img { max-width: 100%; max-height: 58vh; border-radius: 4px; display: block; }
.wd-note-image { display: block; margin: 0 0 12px; background: transparent; padding: 0; }
.wd-note-image img { max-width: 100%; max-height: 60vh; border-radius: 6px; display: block; }
.wd-note-image-edit img { max-height: 32vh; }
.wd-mediawrap video { max-width: 100%; max-height: 58vh; border-radius: 4px; background: #000; }
.wd-mediawrap audio { width: 100%; }
.wd-pdfwrap { width: 100%; height: 60vh; border: 0; border-radius: 8px; background: var(--wd-bg1); display: block; }
.wd-import-bar { font-size: 11px; color: var(--wd-text3); padding: 4px 10px; }
.wd-imgwrap { display: flex; align-items: center; justify-content: center; background: var(--wd-bg1); border-radius: 8px; padding: 10px; min-height: 120px; }
.wd-imgwrap img { max-width: 100%; max-height: 56vh; border-radius: 4px; }
.wd-refdetail .row { margin-bottom: 8px; font-size: 12.5px; line-height: 1.65; word-break: break-word; }
.wd-refdetail .k { color: var(--wd-text3); margin-right: 4px; }

/* version diff */
.wd-diff-chapter { margin-bottom: 14px; }
.wd-diff-chapter h4 { margin: 0 0 4px; font-size: 13px; }
.wd-diff { font-family: var(--wd-mono); font-size: 12px; line-height: 1.6; border: 1px solid var(--wd-border-soft); border-radius: 8px; overflow: auto; max-height: 40vh; background: var(--wd-bg); }
.wd-diff .ln { padding: 0 8px; white-space: pre-wrap; word-break: break-word; }
.wd-diff .add { background: var(--wd-ok-soft); }
.wd-diff .del { background: var(--wd-error-soft); }
.wd-diff .same { color: var(--wd-text2); }
.wd-diff .tag { display: inline-block; width: 12px; color: var(--wd-text3); user-select: none; }

/* toast / 通知 */
.wd-toasts { position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%); z-index: 10080; display: flex; flex-direction: column; gap: 6px; align-items: center; pointer-events: none; }
.wd-toast { display: flex; align-items: center; gap: 10px; background: rgba(20, 24, 31, .92); color: #fff; padding: 7px 14px; border-radius: 8px; font-size: 12.5px; box-shadow: 0 6px 22px rgba(0,0,0,.22); max-width: min(70vw, 560px); pointer-events: auto; cursor: pointer; }
.wd-toast-interactive { cursor: default; }
.wd-toast-msg { flex: 1 1 auto; min-width: 0; white-space: pre-wrap; word-break: break-word; }
.wd-toast-btn { flex: none; height: 22px; padding: 0 9px; border-radius: 6px; border: 1px solid rgba(255,255,255,.55); background: transparent; color: inherit; font: inherit; font-size: 12px; cursor: pointer; }
.wd-toast-btn:hover:not(:disabled) { background: rgba(255,255,255,.16); }
.wd-toast-btn:disabled { opacity: .6; cursor: default; }
.wd-toast-close { flex: none; width: 18px; height: 18px; padding: 0; border: 0; border-radius: 5px; background: transparent; color: inherit; font-size: 15px; line-height: 1; cursor: pointer; opacity: .7; }
.wd-toast-close:hover { opacity: 1; background: rgba(255,255,255,.16); }
.wd-toast-progress { flex-wrap: wrap; min-width: 280px; cursor: default; }
.wd-toast-bar { flex: 1 0 100%; height: 3px; border-radius: 2px; background: rgba(255,255,255,.28); overflow: hidden; }
.wd-toast-bar > i { display: block; height: 100%; width: 0; background: #fff; transition: width .2s ease; }
.wd-toast.err { background: rgba(170, 26, 36, .95); }
.wd-toast.warn { background: rgba(150, 92, 0, .95); }
.wd-loading { flex: 1; display: flex; align-items: center; justify-content: center; color: var(--wd-text3); gap: 8px; }
/* mode switch + menus */
.wd-seg { display: inline-flex; padding: 2px; gap: 2px; background: var(--wd-bg2); border: 1px solid var(--wd-border-soft); border-radius: 9px; }
.wd-seg-btn { display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 11px; border: 0; background: transparent; color: var(--wd-text2); font-size: 12.5px; border-radius: 7px; cursor: pointer; }
.wd-seg-btn:hover { color: var(--wd-text); }
.wd-seg-btn.on { background: var(--wd-panel); color: var(--wd-accent); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.08); }
.wd-menu { position: fixed; z-index: 10070; min-width: 190px; max-width: 320px; padding: 4px; background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: 10px; box-shadow: 0 10px 30px rgba(0,0,0,.18); }
.wd-menu-item { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 10px; border: 0; background: transparent; color: var(--wd-text); font-size: 12.5px; border-radius: 7px; cursor: pointer; text-align: left; }
.wd-menu-item:hover:not(:disabled) { background: var(--wd-hover); }
.wd-menu-item:disabled { opacity: .5; cursor: default; }
.wd-menu-item.checked { color: var(--wd-accent); }
.wd-menu-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-menu-hint { color: var(--wd-text3); font-size: 11.5px; }
.wd-menu-sep { height: 1px; margin: 4px 2px; background: var(--wd-border-soft); }

/* collapsed pane rail */
.wd-rail { flex: none; width: 26px; border: 0; border-right: 1px solid var(--wd-border-soft); background: transparent; color: var(--wd-text3); font-size: 12px; cursor: pointer; writing-mode: vertical-rl; letter-spacing: 2px; }
.wd-rail:hover { color: var(--wd-accent); background: var(--wd-hover); }
.wd-ws > .wd-rail:last-of-type { border-right: 0; border-left: 1px solid var(--wd-border-soft); }

/* chapter materials (right pane) */
.wd-materials { flex: none; width: 320px; min-height: 0; display: flex; flex-direction: column; border-left: 1px solid var(--wd-border-soft); background: var(--wd-bg1); }
.wd-mat-head { flex: none; display: flex; align-items: center; gap: 6px; padding: 10px 10px 8px 12px; }
/* 搜索即添加：输入即筛选；「可添加」的结果点一下就关联到本章。 */
.wd-mat-searchrow { flex: none; display: flex; align-items: center; gap: 6px; padding: 0 10px 8px 12px; border-bottom: 1px solid var(--wd-border-soft); }
.wd-mat-searchic { flex: none; display: inline-flex; color: var(--wd-text3); }
.wd-mat-search { flex: 1; min-width: 0; height: 28px; font-size: 12px; }
.wd-mat-sec { padding: 8px 8px 3px; font-size: 11.5px; font-weight: 600; color: var(--wd-text2); }
.wd-mat-addrow { display: flex; align-items: center; gap: 6px; width: 100%; padding: 5px 8px; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; border-radius: 8px; cursor: pointer; }
.wd-mat-addrow:hover { background: var(--wd-hover); }
.wd-mat-addrow .t { flex: 1; min-width: 0; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-mat-addrow .s { flex: none; font-size: 11px; color: var(--wd-text3); white-space: nowrap; }
.wd-mat-addrow .plus { flex: none; display: inline-flex; color: var(--wd-accent); }
.wd-mat-title { font-size: 12.5px; font-weight: 600; color: var(--wd-text); }
.wd-mat-head .grow { flex: 1; }
.wd-mat-body { flex: 1; min-height: 0; padding: 6px 8px 14px; }
.wd-mat-group { margin-top: 6px; }
/* 笔记组 = 与整理页中栏共用的资料板（设计稿 §6）：卡片直接排在分组头下面。 */
.wd-mat-board { border-radius: 8px; }
.wd-mat-board .wd-mat-group { margin-top: 0; }
.wd-mat-board .wd-bcard { margin-top: 6px; }
.wd-mat-headextras { flex: none; display: inline-flex; align-items: center; gap: 6px; }
/* 分组头：左侧是折叠按钮，右侧可放一个次要动作（如「限定范围」）。 */
.wd-mat-grouphead { display: flex; align-items: center; gap: 4px; width: 100%; padding-right: 4px; }
.wd-mat-grouptoggle { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; padding: 5px 6px; border: 0; background: transparent; color: var(--wd-text2); font-size: 12px; font-weight: 600; border-radius: 7px; cursor: pointer; text-align: left; }
.wd-mat-grouptoggle:hover { background: var(--wd-hover); }
.wd-mat-grouphead .wd-linkbtn { flex: none; font-size: 11px; }
/* 「展开全部 N 篇」：文献池过长时默认只列前若干条。 */
.wd-mat-more { display: block; width: 100%; padding: 5px 8px; border: 0; background: transparent; color: var(--wd-accent); font-size: 12px; text-align: left; cursor: pointer; border-radius: 7px; }
.wd-mat-more:hover { background: var(--wd-hover); }
/* 行内小标记：「已引」「段 N」等。 */
.wd-mat-tag { display: inline-flex; align-items: center; height: 15px; padding: 0 4px; margin-left: 6px; border-radius: 4px; background: var(--wd-ok-soft); color: var(--wd-ok); font-size: 10.5px; vertical-align: 1px; }
/* 继承自上级节点的材料（设计稿 §8.2）：写作时可见、只读（不能在这里解除关联），仍可点开阅读与拖入正文。 */
.wd-mat-item.inherited .wd-mat-row .t { color: var(--wd-text2); }
.wd-mat-count { margin-left: auto; min-width: 18px; padding: 0 6px; height: 17px; line-height: 17px; border-radius: 9px; background: var(--wd-bg2); color: var(--wd-text3); font-size: 11px; text-align: center; }
/* 组头右端的汇总：「已用 5 / 8」——这一章挂了几条笔记、其中几条已经写进正文。 */
.wd-mat-cited { flex: none; margin-left: 8px; font-size: 11px; color: var(--wd-text3); white-space: nowrap; }
.wd-mat-item { border-radius: 8px; }
.wd-mat-item.open { background: var(--wd-bg2); }
.wd-mat-row { padding: 6px 8px; border-radius: 8px; cursor: pointer; }
.wd-mat-row:hover { background: var(--wd-hover); }
.wd-mat-row .t { font-size: 12.5px; color: var(--wd-text); line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-mat-row .s { margin-top: 2px; font-size: 11px; color: var(--wd-text3); }
.wd-mat-row .x { margin-top: 2px; font-size: 11.5px; color: var(--wd-text2); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-mat-detail { padding: 2px 8px 8px; }
.wd-mat-text { max-height: 220px; overflow: auto; padding: 8px; border-radius: 7px; background: var(--wd-panel); border: 1px solid var(--wd-border-soft); font-size: 12px; line-height: 1.6; color: var(--wd-text2); white-space: pre-wrap; word-break: break-word; }
.wd-mat-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.wd-mat-empty { padding: 6px 8px 8px; font-size: 12px; color: var(--wd-text3); line-height: 1.6; }
.wd-linkbtn { border: 0; background: transparent; color: var(--wd-accent); font-size: 12px; cursor: pointer; padding: 0; margin-left: 4px; }
.wd-linkbtn:hover { text-decoration: underline; }
.wd-linkbtn:disabled { opacity: .45; cursor: default; text-decoration: none; }

/* library mode */
.wd-lib { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.wd-lib-nav { flex: none; display: flex; align-items: center; gap: 4px; padding: 10px 16px 0; border-bottom: 1px solid var(--wd-border-soft); }
.wd-lib-nav .grow { flex: 1; }
.wd-lib-nav .wd-faint { font-size: 11.5px; padding-bottom: 6px; min-width: 0; flex: 0 1 auto; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-lib-nav .wd-lib-tab, .wd-lib-nav .wd-seg-btn { flex: none; white-space: nowrap; }
.wd-lib-tab { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px; border: 0; background: transparent; color: var(--wd-text2); font-size: 13px; border-bottom: 2px solid transparent; cursor: pointer; }
.wd-lib-tab:hover { color: var(--wd-text); }
.wd-lib-tab.active { color: var(--wd-accent); border-bottom-color: var(--wd-accent); font-weight: 600; }
.wd-lib-tab-ref { margin-left: 8px; padding-left: 12px; border-left: 1px solid var(--wd-border-soft); gap: 5px; font-size: 12.5px; }
.wd-lib-count { min-width: 18px; padding: 0 6px; height: 17px; line-height: 17px; border-radius: 9px; background: var(--wd-bg2); color: var(--wd-text3); font-size: 11px; text-align: center; }
.wd-lib-body { flex: 1; min-height: 0; display: flex; flex-direction: column; max-width: 980px; width: 100%; margin: 0 auto; padding: 8px 10px 0; }

/* 资料库两列布局：左列紧凑列表，右列阅读 / 编辑区（点条目只换右栏，不弹窗） */
.wd-lib-body > .wd-left-col { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; position: relative; }
.wd-lib-body.has-detail { max-width: none; flex-direction: row; align-items: stretch; gap: 12px; margin: 0; padding: 8px 14px 12px 10px; }
.wd-lib-body.has-detail > .wd-left-col { flex: 0 1 400px; min-width: 240px; max-width: 440px; }
.wd-lib-detail { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; border: 1px solid var(--wd-border); border-radius: 12px; background: var(--wd-bg); overflow: hidden; }
.wd-lib-detail-head { flex: none; display: flex; align-items: center; gap: 6px; padding: 7px 8px 7px 14px; border-bottom: 1px solid var(--wd-border-soft); min-height: 40px; }
.wd-lib-detail-title { flex: 1; min-width: 0; font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-lib-detail-body { flex: 1; min-height: 0; overflow: auto; padding: 12px 14px; }
.wd-lib-detail-body.col { display: flex; flex-direction: column; }
.wd-lib-detail-body.wd-no-scroll { overflow: hidden; }
.wd-lib-detail-body.col .wd-form-row { flex: none; margin-bottom: 10px; }
.wd-lib-detail-body.col .wd-form-row.wd-lib-detail-grow { flex: 1 1 0; min-height: 180px; margin-bottom: 8px; }
.wd-lib-detail-text { flex: 1 1 0; min-height: 180px; width: 100%; resize: none; line-height: 1.75; }
.wd-lib-detail-foot { flex: none; display: flex; align-items: center; gap: 8px; padding: 9px 12px; border-top: 1px solid var(--wd-border-soft); flex-wrap: wrap; }
.wd-lib-detail-foot .grow { flex: 1; min-width: 8px; }
.wd-lib-detail-foot .wd-form-hint, .wd-lib-detail-foot .wd-err-text { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-lib-detail .wd-btn, .wd-lib-detail .wd-input, .wd-lib-detail .wd-textarea { font-family: inherit; font-size: 12.5px; }
.wd-lib-detail .wd-textarea { padding: 7px 9px; }
.wd-lib-detail-back { display: none; }
.wd-lib-detail-media { flex: 1 1 auto; }
.wd-lib-detail-media img, .wd-lib-detail-media video { max-height: calc(100vh - 280px); }
.wd-pdfwrap-full { flex: 1 1 0; min-height: 0; height: auto; }
.wd-lib-detail-fixed { flex: none; margin-bottom: 6px; }
.wd-lib-detail-body.col .wd-filepre-full { flex: 1 1 0; min-height: 0; max-height: none; }

/* 笔记阅读视图：渲染后的正文（轻 Markdown / 净化后的 Zotero HTML 共用一套排版） */
.wd-note-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 12px; }
.wd-note-tag { font-size: 11.5px; color: var(--wd-text3); }
.wd-note-time { font-size: 11.5px; color: var(--wd-text3); margin-left: auto; }
.wd-note-empty { color: var(--wd-text3); font-size: 13px; }
.wd-note-rich { font-size: 13.5px; line-height: 1.85; color: var(--wd-text); word-break: break-word; }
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
.wd-note-rich blockquote { margin: 0 0 0.75em; padding: 4px 0 4px 12px; border-left: 3px solid var(--wd-border); color: var(--wd-text2); }
.wd-note-rich code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; background: var(--wd-bg2); border-radius: 4px; padding: 1px 4px; }
.wd-note-rich pre { margin: 0 0 0.75em; padding: 10px 12px; background: var(--wd-bg1); border-radius: 8px; overflow: auto; }
.wd-note-rich pre code { background: transparent; padding: 0; }
.wd-note-rich a { color: var(--wd-accent); text-decoration: underline; text-underline-offset: 2px; }
.wd-note-rich hr { border: 0; border-top: 1px solid var(--wd-border-soft); margin: 1em 0; }
.wd-note-rich table { border-collapse: collapse; margin: 0 0 0.75em; font-size: 0.95em; }
.wd-note-rich td, .wd-note-rich th { border: 1px solid var(--wd-border); padding: 4px 8px; vertical-align: top; }
.wd-note-rich th { background: var(--wd-bg1); font-weight: 600; }
.wd-note-rich mark { background: #fff3b0; color: inherit; }

/* history drawer */
.wd-drawer-wrap { position: absolute; inset: 0; z-index: 10040; display: flex; justify-content: flex-end; background: rgba(0,0,0,.18); -webkit-app-region: no-drag; }
.wd-drawer { width: 360px; max-width: 86vw; height: 100%; display: flex; flex-direction: column; background: var(--wd-panel); border-left: 1px solid var(--wd-border); box-shadow: -8px 0 28px rgba(0,0,0,.16); }
.wd-drawer-head { flex: none; display: flex; align-items: center; gap: 6px; padding: 12px 10px 10px 14px; border-bottom: 1px solid var(--wd-border-soft); }
.wd-drawer-head .grow { flex: 1; }
.wd-drawer-body { flex: 1; min-height: 0; display: flex; flex-direction: column; }

/* editor action row */
.wd-chapter-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.wd-model-select { max-width: 190px; height: 26px; font-size: 12px; }

/* —— 第 2 期：写作动线 —— */
.wd-outline-foot { flex: none; display: flex; flex-direction: column; align-items: stretch; gap: 6px; padding: 8px 10px; border-top: 1px solid var(--wd-border-soft); font-size: 11.5px; }
.wd-outline-foot-row { display: flex; align-items: center; gap: 6px; }
.wd-outline-foot-row .grow { flex: 1; min-width: 0; }
/* 「下一步」引导：从正文上方移到大纲底部的一行按钮，释放正文区上方的高度。 */
.wd-nextstep { display: flex; align-items: center; gap: 6px; width: 100%; padding: 5px 8px; border: 1px solid var(--wd-border-soft); border-radius: 8px; background: var(--wd-bg); color: inherit; font: inherit; font-size: 12px; text-align: left; cursor: pointer; transition: border-color .12s ease-out; }
.wd-nextstep:hover { border-color: var(--wd-accent); }
.wd-nextstep .lbl { flex: none; display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 5px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: 11px; }
.wd-nextstep .t { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-nextstep .go { flex: none; display: inline-flex; color: var(--wd-text3); }
.wd-node-dot { margin: 0 3px 0 1px; }
.wd-linkbtn.wd-issue-link { color: var(--wd-warn); }
.wd-ai-bar { flex: none; display: flex; align-items: center; gap: 6px; padding: 0 14px 8px; }
.wd-ai-instruction { flex: 1; min-width: 0; height: 26px; font-size: 12px; }
.wd-empty-hints { flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 0 14px 6px; font-size: 12px; }
.wd-chip { display: inline-flex; align-items: center; height: 22px; padding: 0 8px; border-radius: 11px; border: 1px solid var(--wd-border); background: var(--wd-bg); color: var(--wd-text2); font-size: 12px; cursor: pointer; }
.wd-chip:hover { border-color: var(--wd-accent); color: var(--wd-accent); }
.wd-empty-cards { display: flex; gap: 12px; flex-wrap: wrap; justify-content: center; max-width: 720px; }
.wd-empty-card { width: 210px; padding: 14px; border: 1px solid var(--wd-border-soft); border-radius: 10px; background: var(--wd-bg1); display: flex; flex-direction: column; gap: 6px; text-align: left; }
.wd-empty-card .t { font-weight: 600; font-size: 13px; color: var(--wd-text); }
.wd-empty-card .s { font-size: 12px; color: var(--wd-text3); line-height: 1.55; flex: 1; }
.wd-chapter-cards { display: flex; flex-direction: column; gap: 6px; width: min(460px, 100%); text-align: left; }
.wd-chapter-card { display: flex; align-items: center; gap: 8px; padding: 9px 12px; border: 1px solid var(--wd-border-soft); border-radius: 8px; background: var(--wd-bg); cursor: pointer; font-size: 13px; color: var(--wd-text); }
.wd-chapter-card:hover { background: var(--wd-hover); }
.wd-chapter-card .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-btn-label { white-space: nowrap; }
.wd-mat-row[draggable] { cursor: grab; }
/* cite picker（输入 [[ 弹出） */
.wd-citepicker { position: fixed; z-index: 10075; width: 380px; max-height: 280px; overflow: auto; padding: 4px; background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: 10px; box-shadow: 0 10px 30px rgba(0,0,0,.18); }
.wd-cp-head { display: flex; align-items: center; gap: 8px; padding: 5px 8px 6px; margin-bottom: 3px; border-bottom: 1px solid var(--wd-border-soft); font-size: 11.5px; color: var(--wd-text2); }
.wd-cp-head .grow { flex: 1; min-width: 0; }
.wd-cp-item { padding: 6px 8px; border-radius: 7px; cursor: pointer; }
.wd-cp-item.on, .wd-cp-item:hover { background: var(--wd-accent-soft); }
.wd-cp-item .t { font-size: 12.5px; line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-cp-item .s { font-size: 11px; color: var(--wd-text3); margin-top: 1px; }
.wd-cp-empty { padding: 10px 8px; font-size: 12px; color: var(--wd-text3); }
/* 材料选择器 */
.wd-pick-tools { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
.wd-pick-list { max-height: 46vh; border: 1px solid var(--wd-border-soft); border-radius: 8px; padding: 4px; }
.wd-pick-group { display: flex; align-items: center; gap: 6px; padding: 6px 6px 3px; font-size: 11.5px; font-weight: 600; color: var(--wd-text2); }
.wd-pick-group > span:first-child { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-pick-row { display: flex; align-items: flex-start; gap: 8px; padding: 6px; border-radius: 6px; }
.wd-pick-row:hover { background: var(--wd-hover); }
.wd-pick-row input { margin-top: 3px; flex: none; }
.wd-pick-main { flex: 1; min-width: 0; cursor: pointer; }
.wd-pick-title { font-size: 12.5px; line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-pick-x { font-size: 11.5px; color: var(--wd-text3); margin-top: 2px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-pick-full { margin-top: 6px; padding: 6px 8px; background: var(--wd-bg1); border-radius: 6px; font-size: 12px; line-height: 1.7; white-space: pre-wrap; word-break: break-word; max-height: 220px; overflow: auto; }

@media (max-width: 1120px) {
  .wd-left { width: 210px; }
  .wd-outline { width: 196px; }
  .wd-materials { width: 240px; }
  .wd-lib-nav .wd-faint { display: none; }
}

/* 窄窗口：脚本按插件面板的实际宽度写 data-narrow（1 ≤940，2 ≤760），只做 CSS 收紧；面板开关由纸面预算统一决定（19i） */
.wd-root[data-narrow="1"] .wd-left { width: 210px; }
.wd-root[data-narrow="1"] .wd-lib-nav .wd-faint { display: none; }
.wd-root[data-narrow="1"] .wd-lib-body.has-detail > .wd-left-col { flex-basis: 280px; min-width: 210px; }
.wd-root[data-narrow] .wd-outline-total { display: none; }
.wd-root[data-narrow="2"] .wd-left { width: 184px; }
.wd-root[data-narrow="2"] .wd-pane-head { gap: 4px; padding: 9px 8px 6px; }
.wd-root[data-narrow="2"] .wd-home { padding: 20px 14px 36px; }
.wd-root[data-narrow="2"] .wd-topbar { gap: 5px; padding: 26px 8px 10px; }
.wd-root[data-narrow="2"] .wd-topbar .wd-seg-btn { padding: 0 8px; }
.wd-root[data-narrow="2"] .wd-topbar .wd-select { max-width: 150px; }
.wd-root[data-narrow="2"] .wd-reqrow { flex-direction: column; align-items: stretch; }
.wd-root[data-narrow="2"] .wd-chapter-head { flex-wrap: wrap; }
.wd-root[data-narrow="2"] .wd-lib-body.has-detail { padding: 8px 8px 10px; }
.wd-root[data-narrow="2"] .wd-lib-body.has-detail > .wd-left-col { display: none; }
.wd-root[data-narrow="2"] .wd-lib-detail-back { display: inline-flex; }
/* 整理视图三栏在窄窗口下只收紧宽度，不收栏：右 → 中拖动是这套布局的核心动作 */
.wd-root[data-narrow="1"] .wd-org-outline { flex-basis: 180px; min-width: 150px; }
.wd-root[data-narrow="1"] .wd-org-pool { flex-basis: 280px; min-width: 240px; }
.wd-root[data-narrow="2"] .wd-lib-body.board { padding: 8px 8px 10px; }
.wd-root[data-narrow="2"] .wd-org-outline { flex-basis: 148px; min-width: 132px; }
.wd-root[data-narrow="2"] .wd-org-board { min-width: 300px; }
.wd-root[data-narrow="2"] .wd-org-pool { flex-basis: 236px; min-width: 220px; }
.wd-root[data-narrow="2"] .wd-org-bar .wd-faint { display: none; }
.wd-root[data-narrow="2"] .wd-modal { max-width: calc(100vw - 24px); }
/* 宿主侧栏收起时面板贴到窗口左缘：左上角是宿主的红绿灯与侧栏/新建会话按钮，顶栏整体下移让位 */
.wd-root[data-flush] .wd-topbar { padding-top: 54px; }

/* 可访问性：键盘焦点可见、减少动效 */
.wd-btn:focus-visible, .wd-iconbtn:focus-visible, .wd-seg-btn:focus-visible, .wd-tab:focus-visible, .wd-menu-item:focus-visible, .wd-toast-btn:focus-visible, .wd-toast-close:focus-visible, .wd-rail:focus-visible, .wd-modal .wd-iconbtn:focus-visible, .wd-sb-railrow:focus-visible, .wd-gutter-dot:focus-visible, .wd-preview-minbar:focus-visible, .wd-preview-grip:focus-visible, .wd-mat-addrow:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
@media (prefers-reduced-motion: reduce) {
  .wd-dots::after { animation: none; content: '…'; }
  .wd-toast-bar > i { transition: none; }
  /* 新增的悬停淡入 / 缩放 / 高亮过渡在「减少动效」下一律关掉 */
  .wd-mat-rowacts, .wd-gutter-dot, .wd-bd-para, .wd-selbar, .wd-aipop, .wd-node-menu, .wd-split::after { transition: none !important; animation: none !important; }
}
/* 窄窗口（data-narrow）：段落槽与镜像层跟着收窄；工具条输入框不超出视口 */
.wd-root[data-narrow] .wd-draft, .wd-root[data-narrow] .wd-paper-mirror { padding-left: 20px; padding-right: 20px; }
.wd-root[data-narrow] .wd-gutter-dot { left: 9px; }
.wd-root[data-narrow="2"] .wd-draft, .wd-root[data-narrow="2"] .wd-paper-mirror { padding-left: 16px; padding-right: 16px; }
.wd-root[data-narrow="2"] .wd-gutter-dot { left: 7px; }

/* ── 笔记采纳与整理：色块 / Zotero 挑选面板 ── */
/* 颜色没有固定含义：色块只做视觉区分，不带语义，也不映射章节 */
.wd-swatch { display: inline-block; flex: none; border-radius: 3px; box-shadow: inset 0 0 0 1px rgba(15, 23, 42, .16); vertical-align: -1px; }
.wd-swatch.none { background: transparent; border-radius: 50%; box-shadow: inset 0 0 0 1.5px var(--wd-border); }
.wd-input-sm { height: 24px; padding: 0 7px; font-size: 12px; }
/* 资料库·笔记：颜色筛选条 */
.wd-colorbar-host { flex: none; padding: 0 8px 4px; }
.wd-colorbar { display: flex; flex-wrap: wrap; gap: 4px; }
.wd-colorpick { display: inline-flex; align-items: center; gap: 5px; height: 22px; padding: 0 7px; border-radius: 11px; border: 1px solid var(--wd-border); background: var(--wd-bg); color: var(--wd-text2); font-size: 11.5px; cursor: pointer; }
.wd-colorpick:hover { border-color: var(--wd-accent); color: var(--wd-accent); }
.wd-colorpick.on { border-color: var(--wd-accent); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-colorpick-n { color: var(--wd-text3); font-size: 11px; }
/* Zotero 挑选面板：左候选（按颜色分组）+ 右预览；两栏各自滚动 */
.wd-picker { display: flex; flex-direction: column; gap: 8px; height: min(640px, calc(100vh - 240px)); min-height: 380px; }
.wd-picker-top { flex: none; display: flex; flex-direction: column; gap: 6px; }
.wd-picker-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.wd-picker-label { flex: none; min-width: 28px; font-size: 11.5px; color: var(--wd-text3); }
.wd-picker-check { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--wd-text2); cursor: pointer; }
.wd-colorpicks { display: flex; flex-wrap: wrap; gap: 4px; }
.wd-picker-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 26px 14px; text-align: center; color: var(--wd-text3); font-size: 12.5px; white-space: pre-line; }
.wd-picker-body { flex: 1; min-height: 0; display: flex; gap: 10px; }
.wd-picker-list { flex: none; width: 440px; max-width: 46%; border: 1px solid var(--wd-border-soft); border-radius: 10px; padding: 6px; outline: none; }
.wd-picker-list:focus-visible { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-picker-group { margin-bottom: 6px; }
.wd-picker-grouphead { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 6px; background: var(--wd-bg); font-size: 11.5px; font-weight: 600; color: var(--wd-text2); }
.wd-picker-groupname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-pk-row { display: flex; align-items: flex-start; gap: 8px; padding: 6px 7px; border: 1px solid transparent; border-radius: 7px; cursor: pointer; }
.wd-pk-row:hover { background: var(--wd-hover); }
.wd-pk-row.selected { background: var(--wd-accent-soft); }
.wd-pk-row.focus { border-color: var(--wd-accent); }
.wd-pk-row.imported { opacity: .6; }
.wd-pk-row > input[type=checkbox] { flex: none; margin: 3px 0 0; cursor: pointer; }
.wd-pk-main { flex: 1; min-width: 0; }
.wd-pk-main .x { font-size: 12.5px; line-height: 1.5; color: var(--wd-text); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.wd-pk-main .s { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 2px; font-size: 11px; color: var(--wd-text3); }
.wd-pk-item { max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-picker-preview { flex: 1; min-width: 0; display: flex; flex-direction: column; border: 1px solid var(--wd-border-soft); border-radius: 10px; padding: 10px 12px; }
.wd-pk-pv-head { flex: none; display: flex; align-items: center; gap: 8px; }
.wd-pk-pv-title { min-width: 0; font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-pk-pv-meta { flex: none; display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 6px 0 8px; font-size: 11.5px; color: var(--wd-text3); }
.wd-pk-pv-body { flex: 1; min-height: 0; font-size: 13px; line-height: 1.75; }
.wd-pk-pv-foot { flex: none; display: flex; align-items: center; gap: 8px; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--wd-border-soft); }
.wd-picker-footwrap { flex: 1; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.wd-picker-footsel { display: flex; align-items: center; gap: 8px; font-size: 12.5px; }
.wd-picker-selcount { font-weight: 600; }
.wd-picker-list:focus-visible, .wd-colorpick:focus-visible, .wd-pk-row:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }

/* ── 整理视图：左大纲 / 中本章资料板 / 右全部笔记（资料库·笔记 → 整理） ── */
.wd-lib-viewseg { margin: 0 0 6px 10px; }
.wd-lib-body.board { max-width: none; flex-direction: row; align-items: stretch; padding: 8px 12px 12px; }
.wd-org { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; align-items: stretch; gap: 10px; overflow-x: auto; }
.wd-org-head { flex: none; display: flex; align-items: center; gap: 6px; padding: 8px 10px 6px; font-size: 12px; color: var(--wd-text2); }
.wd-org-head-t { font-weight: 600; color: var(--wd-text); white-space: nowrap; }
.wd-org-head .wd-mat-count { flex: none; }
.wd-org-head .grow { flex: 1; min-width: 4px; }
/* 左栏：大纲（选择器 + 投放目标） */
.wd-org-outline { flex: 0 0 216px; min-width: 176px; min-height: 0; display: flex; flex-direction: column; background: var(--wd-bg2); border: 1px solid var(--wd-border-soft); border-radius: 12px; }
.wd-org-chapters { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 6px 6px; display: flex; flex-direction: column; gap: 1px; }
.wd-org-ch { display: flex; align-items: flex-start; gap: 6px; width: 100%; padding: 6px 8px 6px 10px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--wd-text); font: inherit; font-size: 12.5px; line-height: 1.45; text-align: left; cursor: pointer; }
.wd-org-ch:hover { background: var(--wd-hover); }
.wd-org-ch.on { background: var(--wd-accent-soft); border-color: var(--wd-accent-soft); }
.wd-org-ch-t { flex: 1; min-width: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.wd-org-ch .wd-mat-count { flex: none; margin-top: 1px; }
/* 左栏是三级树：行内折叠箭头 + 派生编号（实时算、不落盘） */
.wd-org-ch .wd-node-caret { margin: 1px -2px 0 -4px; }
.wd-org-ch-n { flex: none; margin-top: 1px; font-size: 11px; line-height: 1.45; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-org-ch.on .wd-org-ch-n { color: var(--wd-accent); }
.wd-org-newrow { display: flex; align-items: center; gap: 10px; padding: 0 2px 6px; font-size: 11.5px; }
.wd-org-newrow .wd-linkbtn:disabled { color: var(--wd-text3); cursor: not-allowed; opacity: .7; }
.wd-org-ch.none { margin-top: 4px; border-style: dashed; border-color: var(--wd-border-soft); color: var(--wd-text2); }
.wd-org-ch.drop-into, .wd-org-board.drop-into, .wd-mat-board.drop-into { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-org-empty { padding: 10px 10px 12px; font-size: 12px; color: var(--wd-text3); }
.wd-org-foot { flex: none; padding: 6px 8px 8px; }
/* 中栏：本章资料板 */
.wd-org-board { flex: 1 1 0; min-width: 340px; min-height: 0; display: flex; flex-direction: column; background: var(--wd-bg2); border: 1px solid var(--wd-border-soft); border-radius: 12px; }
.wd-org-bar { flex: none; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 0 10px 6px; font-size: 11.5px; }
.wd-org-bar .wd-faint { min-width: 0; }
.wd-org-board .wd-batch-host { flex: none; padding: 0 8px 6px; }
.wd-org-board.gate { align-items: center; justify-content: center; }
.wd-org-gate { max-width: 420px; padding: 24px 20px; text-align: center; }
.wd-org-gate-t { font-size: 14px; font-weight: 600; color: var(--wd-text); }
.wd-org-gate-s { margin: 8px 0 14px; font-size: 12.5px; line-height: 1.7; color: var(--wd-text2); }
/* 右栏：全部笔记清单（或正在阅读 / 编辑的那一条） */
.wd-org-pool { flex: 0 0 340px; min-width: 280px; min-height: 0; display: flex; flex-direction: column; background: var(--wd-bg); border: 1px solid var(--wd-border-soft); border-radius: 12px; overflow: hidden; }
.wd-org-pool .wd-left-tools { padding: 0 8px 6px; }
.wd-org-pool .wd-left-tools .wd-input { flex: 1 1 100%; min-width: 0; }
.wd-org-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 6px 10px; }
.wd-org-row { display: flex; align-items: flex-start; gap: 8px; padding: 7px 8px; border: 1px solid transparent; border-radius: 8px; cursor: pointer; }
.wd-org-row:hover { background: var(--wd-hover); }
.wd-org-row.in-chapter { box-shadow: inset 2px 0 0 var(--wd-accent-soft); }
.wd-org-row.active { background: var(--wd-accent-soft); box-shadow: inset 2px 0 0 var(--wd-accent); }
.wd-org-row.dragging { opacity: .45; cursor: grabbing; }
.wd-org-row .t { font-size: 12.5px; font-weight: 500; line-height: 1.45; word-break: break-word; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-org-row .s { font-size: 11.5px; color: var(--wd-text3); margin-top: 2px; display: flex; gap: 5px; align-items: center; flex-wrap: wrap; }
.wd-org-row .x { font-size: 11.5px; color: var(--wd-text2); margin-top: 3px; line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.wd-org-pool.detail .wd-lib-detail { flex: 1 1 auto; border: 0; border-radius: 0; }
.wd-org-pool.detail .wd-lib-detail-back { display: inline-flex; }
.wd-board-head { flex: none; display: flex; align-items: center; gap: 6px; padding: 7px 6px 6px 10px; }
.wd-board-head > input[type=checkbox] { flex: none; margin: 0; cursor: pointer; }
.wd-board-title { flex: 0 1 auto; min-width: 0; font-size: 12.5px; font-weight: 600; color: var(--wd-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-board-head .wd-mat-count { flex: none; }
.wd-board-head .grow { flex: 1; min-width: 0; }
.wd-board-cards { flex: 1 1 auto; min-height: 36px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding: 0 8px 8px; }
.wd-board-empty { flex: none; padding: 10px 10px 12px; text-align: center; font-size: 11.5px; color: var(--wd-text3); }
.wd-bcard { position: relative; flex: none; padding: 8px 9px 7px; border: 1px solid var(--wd-border-soft); border-radius: 10px; background: var(--wd-panel); cursor: pointer; }
.wd-bcard:hover { border-color: var(--wd-border); }
.wd-bcard.active { border-color: var(--wd-accent); }
.wd-bcard.selected { background: var(--wd-accent-soft); border-color: var(--wd-accent); }
.wd-bcard.dragging { opacity: .45; cursor: grabbing; }
.wd-bcard.drop-before::before, .wd-bcard.drop-after::after { content: ''; position: absolute; left: 6px; right: 6px; height: 2px; border-radius: 2px; background: var(--wd-accent); pointer-events: none; }
.wd-bcard.drop-before::before { top: -4px; }
.wd-bcard.drop-after::after { bottom: -4px; }
.wd-bcard-top { display: flex; align-items: flex-start; gap: 6px; }
.wd-bcard-top > input[type=checkbox] { flex: none; margin: 2px 0 0; cursor: pointer; }
.wd-bcard-title { flex: 1; min-width: 0; padding: 0; color: var(--wd-text); font-size: 12.5px; font-weight: 600; line-height: 1.45; text-align: left; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.wd-bcard-x { margin: 3px 0 0; font-size: 12px; line-height: 1.55; color: var(--wd-text2); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.wd-bcard-meta { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; margin-top: 5px; font-size: 11px; color: var(--wd-text3); }
.wd-bcard-src { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-bcard-acts { position: absolute; top: 4px; right: 4px; display: flex; gap: 1px; padding: 2px; border-radius: 8px; background: var(--wd-panel); box-shadow: var(--wd-shadow-pop); opacity: 0; pointer-events: none; transition: opacity .12s; }
.wd-bcard:hover .wd-bcard-acts, .wd-bcard:focus-within .wd-bcard-acts { opacity: 1; pointer-events: auto; }
.wd-board-addcol { flex: none; width: 100%; display: flex; align-items: center; justify-content: center; gap: 6px; height: 30px; padding: 0 10px; border: 1px dashed var(--wd-border); border-radius: 10px; background: transparent; color: var(--wd-text3); font-size: 12px; cursor: pointer; }
.wd-board-addcol:hover { color: var(--wd-accent); border-color: var(--wd-accent); }
.wd-board-addcol.editing { height: auto; padding: 4px; border-style: solid; cursor: default; }
.wd-board-addcol.editing:hover { color: var(--wd-text3); border-color: var(--wd-border); }
.wd-board-addcol .wd-input { width: 100%; }
.wd-promote { display: flex; flex-direction: column; gap: 8px; }
.wd-promote .wd-form-row { display: flex; align-items: center; gap: 8px; margin: 0; }
.wd-promote .wd-form-label { flex: none; min-width: 62px; font-size: 12px; color: var(--wd-text2); }
.wd-promote .wd-form-row .wd-input, .wd-promote .wd-form-row .wd-select { flex: 1; min-width: 0; }
.wd-promote-preview { display: flex; flex-direction: column; gap: 4px; max-height: 190px; overflow: auto; padding: 6px 8px; border: 1px solid var(--wd-border-soft); border-radius: 8px; background: var(--wd-bg2); }
.wd-promote-row { display: flex; align-items: flex-start; gap: 6px; font-size: 12px; line-height: 1.5; color: var(--wd-text2); }
.wd-promote-row .t { min-width: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-bcard:focus-visible, .wd-board-addcol:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
/* AI 相关性排序：列头按钮的已排序态 + 卡片上的一句理由 */
.wd-board-head .wd-board-ai.is-on { color: var(--wd-accent); }
.wd-board-head .wd-board-insight.is-busy { color: var(--wd-accent); opacity: .6; }
/* 「生成核心观点」预览弹窗 */
.wd-insight { display: flex; flex-direction: column; gap: 10px; }
.wd-insight-row { display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px; border: 1px solid var(--wd-border-soft); border-radius: 8px; background: var(--wd-bg2); }
.wd-insight-row.is-off { opacity: .55; }
.wd-insight-pick { display: flex; align-items: center; gap: 4px; padding-top: 4px; font-size: 12px; color: var(--wd-text2); }
.wd-insight-idx { min-width: 14px; text-align: right; }
.wd-insight-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.wd-insight-claim { width: 100%; box-sizing: border-box; resize: vertical; font-size: 13px; line-height: 1.55; }
.wd-insight-notes { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; font-size: 12px; color: var(--wd-text2); }
.wd-insight-note { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 1px 7px; border: 1px solid var(--wd-border-soft); border-radius: 999px; }
.wd-insight-note .t { min-width: 0; max-width: 230px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-insight-reason { font-size: 12px; line-height: 1.55; color: var(--wd-text2); }
.wd-bcard-why { display: flex; align-items: flex-start; gap: 4px; margin-top: 4px; font-size: 11px; line-height: 1.45; color: var(--wd-text2); }
.wd-bcard-why .wd-ic { flex: none; margin-top: 2px; color: var(--wd-accent); }
.wd-bcard-why-t { min-width: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
@media (prefers-reduced-motion: reduce) { .wd-bcard-acts { transition: none; } }

/* ── 纸面：整章一个连续编辑面 + 上方一条可折叠的「本章计划」（19q-paper-flow.js） ── */
.wd-paper { flex: 1; min-height: 120px; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; display: flex; flex-direction: column; border: 1px solid var(--wd-border-soft); border-radius: 12px; overflow: hidden; background: var(--wd-bg); box-shadow: var(--wd-shadow-paper); }
.wd-pf-bar { flex: none; display: flex; align-items: center; gap: 8px; padding: 6px 12px; border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg1); font-size: 11.5px; color: var(--wd-text2); }
.wd-pf-bartitle { flex: none; font-weight: 600; color: var(--wd-text); }
.wd-pf-progress { flex: none; white-space: nowrap; }
/* 编辑面：上方一条「本段提示」（光标所在段按位置投影到的那条计划），下面是整章一个连续 textarea */
.wd-pf-write { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.wd-pf-hint { flex: none; display: flex; align-items: baseline; gap: 8px; min-height: 30px; padding: 5px 14px; border-bottom: 1px dashed var(--wd-border-soft); background: var(--wd-bg1); font-size: 12px; line-height: 1.5; color: var(--wd-text2); }
.wd-pf-hintpos { flex: none; font-size: 11px; color: var(--wd-text3); white-space: nowrap; }
.wd-pf-hintclaim { min-width: 0; font-weight: 600; color: var(--wd-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-pf-hintclaim.empty { font-weight: 400; color: var(--wd-text3); }
.wd-pf-hintnote { min-width: 0; flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wd-text3); }
/* 提示条右侧的链接按钮不许被长主旨挤成两行：要缩的是主旨，不是按钮 */
.wd-pf-hint .wd-linkbtn { flex: none; white-space: nowrap; margin-left: 0; }
.wd-pf-write .wd-draft-wrap { flex: 1; min-height: 0; max-width: none; margin: 0; border: 0; border-radius: 0; box-shadow: none; }
.wd-pf-write .wd-draft-wrap:focus-within { box-shadow: inset 0 0 0 1px var(--wd-accent-soft); }
/* 计划条：折叠时 28px 一行头；展开时占上半屏（最多 40vh，内部滚动），正文仍在下半屏 */
.wd-planbar { flex: none; display: flex; flex-direction: column; border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-bg1); }
.wd-planbar-head { flex: none; display: flex; align-items: center; gap: 6px; min-height: 28px; padding: 2px 8px 2px 4px; }
.wd-planbar-toggle { display: inline-flex; align-items: center; gap: 5px; height: 22px; padding: 0 6px; border: 0; border-radius: 6px; background: transparent; font: inherit; font-size: 11.5px; color: var(--wd-text2); cursor: pointer; }
.wd-planbar-toggle:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-planbar-title { font-weight: 600; color: var(--wd-text); }
.wd-planbar-sum { font-size: 11px; color: var(--wd-text3); white-space: nowrap; }
.wd-planbar-add { height: 22px; padding: 0 7px; }
.wd-planbar-body { display: flex; flex-direction: column; gap: 2px; padding: 0 8px 6px; max-height: 40vh; overflow-y: auto; }
.wd-planbar-rows { display: flex; flex-direction: column; gap: 1px; }
.wd-planbar-row { display: flex; align-items: flex-start; gap: 6px; padding: 3px 3px 3px 2px; border: 1px solid transparent; border-radius: 8px; }
.wd-planbar-row:hover { background: var(--wd-bg); border-color: var(--wd-border-soft); }
.wd-planbar-row:focus-within { background: var(--wd-bg); border-color: var(--wd-accent); }
.wd-planbar-num { flex: none; width: 20px; height: 20px; margin-top: 2px; padding: 0; border: 1px solid var(--wd-border); border-radius: 999px; background: var(--wd-bg2); font: inherit; font-size: 10.5px; font-weight: 600; color: var(--wd-text2); cursor: pointer; }
.wd-planbar-num:hover { border-color: var(--wd-accent); color: var(--wd-accent); }
.wd-planbar-row.pending .wd-planbar-num { border-style: dashed; color: var(--wd-text3); }
.wd-planbar-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.wd-planbar-claim, .wd-planbar-note { width: 100%; border: 1px solid transparent; border-radius: 5px; background: transparent; font: inherit; }
.wd-planbar-claim { height: 22px; padding: 0 5px; font-size: 12.5px; font-weight: 600; color: var(--wd-text); }
.wd-planbar-note { height: 20px; padding: 0 5px; font-size: 11.5px; color: var(--wd-text2); }
.wd-planbar-claim:hover, .wd-planbar-note:hover { border-color: var(--wd-border-soft); background: var(--wd-bg); }
.wd-planbar-claim:focus, .wd-planbar-note:focus { outline: none; border-color: var(--wd-accent); background: var(--wd-bg); }
.wd-planbar-claim::placeholder, .wd-planbar-note::placeholder { color: var(--wd-text3); font-weight: 400; }
.wd-planbar-sub { display: flex; align-items: center; gap: 4px; min-width: 0; }
.wd-planbar-sub .wd-planbar-note { flex: 1; min-width: 0; }
.wd-planbar-ev { display: flex; align-items: center; gap: 3px; flex-wrap: wrap; min-width: 0; padding: 1px 0 2px 5px; }
.wd-planbar-ev .wd-sb-evchip { max-width: 150px; font-size: 10.5px; }
.wd-planbar-evadd { flex: none; display: inline-flex; align-items: center; gap: 2px; height: 18px; padding: 0 5px; border: 1px dashed var(--wd-border); border-radius: 999px; background: transparent; font: inherit; font-size: 10.5px; color: var(--wd-text3); cursor: pointer; }
.wd-planbar-evadd:hover { color: var(--wd-accent); border-color: var(--wd-accent); }
/* 状态：已写显示这一段多少字（点了跳过去）；待写是虚线圈——由正文派生，不是手工标记 */
.wd-planbar-state { flex: none; margin-top: 3px; white-space: nowrap; }
.wd-planbar-state.on { padding: 0 2px; border: 0; background: transparent; font: inherit; font-size: 10.5px; color: var(--wd-text3); cursor: pointer; }
.wd-planbar-state.on:hover { color: var(--wd-accent); }
.wd-planbar-state.off { padding: 0 5px; border: 1px dashed var(--wd-border-soft); border-radius: 999px; font-size: 10.5px; line-height: 1.6; color: var(--wd-text3); }
.wd-planbar-more { flex: none; margin-top: 2px; opacity: .35; }
.wd-planbar-row:hover .wd-planbar-more, .wd-planbar-row:focus-within .wd-planbar-more { opacity: 1; }
.wd-planbar-empty { display: flex; flex-direction: column; gap: 3px; padding: 6px 6px 10px; font-size: 12px; line-height: 1.6; color: var(--wd-text2); }
.wd-planbar-foot { display: flex; align-items: center; gap: 8px; padding: 4px 2px 0; }
.wd-planbar-legend { font-size: 10.5px; color: var(--wd-text3); cursor: default; }
/* 旧版顺序提醒：一次性、可关；只提示「现在按顺序对」，不替用户改数据 */
.wd-plan-review { display: flex; align-items: flex-start; gap: 8px; margin: 2px 0 4px; padding: 6px 9px; border: 1px solid var(--wd-border); border-left: 3px solid var(--wd-accent); border-radius: 8px; background: var(--wd-accent-soft); font-size: 11.5px; line-height: 1.55; color: var(--wd-text2); }
.wd-plan-review-t { flex: none; font-weight: 600; color: var(--wd-text); }
.wd-plan-review-x { flex: 1; min-width: 0; }
.wd-plan-review .wd-linkbtn { flex: none; white-space: nowrap; margin-left: 0; }
.wd-pf-matcard { font-size: 11px; color: var(--wd-accent); white-space: nowrap; }
.wd-root[data-narrow] .wd-planbar-legend { display: none; }
.wd-root[data-narrow="2"] .wd-planbar-body { padding-left: 4px; padding-right: 4px; }

/* —— ④ 正文：连续纸面（设计稿 §7） —— */
.wd-body-main { flex: 1; min-height: 0; display: flex; flex-direction: column; }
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
.wd-flowseg { gap: 2px; }
.wd-flowseg-btn { display: inline-flex; align-items: center; gap: 5px; }
.wd-flowseg-no { color: var(--wd-text3); font-size: 12px; }
.wd-flowseg-btn.on .wd-flowseg-no { color: var(--wd-accent); }
.wd-flowseg-arrow { flex: none; color: var(--wd-text3); font-size: 11px; padding: 0 1px; user-select: none; }
.wd-flowseg-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px; background: var(--wd-bg3); color: var(--wd-text2); font-size: 10.5px; font-variant-numeric: tabular-nums; }
.wd-flowseg-btn.on .wd-flowseg-badge { background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-triad-host { flex: none; padding: 8px 12px 0; }
.wd-triad { width: 100%; }
.wd-triad-btn { flex: 1; justify-content: center; gap: 6px; }
`
