    /* ───────────────────────── 样式表 · 基础与主布局（变量 / 顶栏 / 首页 / 三栏 / 大纲 / 段落板 / 纸面 / 章节头） ───────────────────────── */

    /* 令牌作用域：凡是挂在 document.body 上的浮层（菜单 / 引用选择器 / 选中工具条 / AI 浮层 / 弹层 / 提示条）
       都必须列在这里，否则 var(--wd-*) 解析失败 → 背景透明、边框消失、字号回退（浮层会「透字」）。 */
    const WD_TOKEN_SCOPE = '.wd-root, .wd-app, .wd-overlay, .wd-toasts, .wd-menu, .wd-citepicker, .wd-selbar, .wd-aipop, .wd-rich-cite-pop, .wd-inline-cite, .wd-comment-cite-pop, .wd-comment-pop, .wd-table-menu, .wd-rich-tool-menu, .wd-drop-caret, .wd-drop-hint, .wd-drag-ghost, .wd-caption-editor, .wd-filter-pop, .wd-lint-pop, .wd-ref-peek, .wd-aw-picker, .wd-aw-cite-pop, .wd-aw-sesspop, .wd-aiw-backdrop, .wd-aipop-drawer, .wd-ddrawer-wrap, .wd-anno-picker, .wd-tooltip'
    const WD_SCOPE_LIST = WD_TOKEN_SCOPE.split(',').map(s => s.trim()).filter(Boolean)
    /* 深色「灯下墨」：只覆盖基础令牌；soft / ring / fill 等派生色用 color-mix() 自动跟随。
       两处引用同一份令牌：宿主判定为深色时走 [data-wd-theme="dark"]，宿主未提供 --dsw-alias-* 时退回系统偏好。 */
    const WD_DARK_TOKENS = `
    --wd-canvas: #171614;
    --wd-bg: #24221F;
    --wd-bg1: #1E1D1A;
    --wd-bg2: #2C2A26;
    --wd-bg3: #36332E;
    --wd-panel: #24221F;
    --wd-border: rgba(236, 232, 225, .14);
    --wd-border-soft: rgba(236, 232, 225, .08);
    --wd-text: #ECE8E1;
    --wd-text2: #B4AEA4;
    --wd-text3: #918B81;
    --wd-accent: #7FA6E8;
    --wd-on-accent: #171614;
    --wd-on-comment: #171614;
    --wd-on-scrim: #FFFDF9;
    --wd-hover: rgba(236, 232, 225, .07);
    --wd-error: #F08A7C;
    --wd-ok: #6FCF9F;
    --wd-warn: #E0B45C;
    --wd-comment: #A99BF0;
    --wd-state-empty: #4A4741;
    --wd-state-draft: #8C867C;
    --wd-scrim: rgba(0, 0, 0, .55);
    --wd-scrim-soft: rgba(0, 0, 0, .45);
    --wd-scrim-drawer: rgba(0, 0, 0, .4);
    --wd-shadow-1: 0 1px 2px rgba(0, 0, 0, .3);
    --wd-shadow-2: 0 2px 8px rgba(0, 0, 0, .32);
    --wd-shadow-3: 0 6px 20px rgba(0, 0, 0, .4);
    --wd-shadow-paper: 0 1px 2px rgba(0, 0, 0, .3), 0 18px 44px rgba(0, 0, 0, .28);
    --wd-shadow-paper-focus: 0 4px 14px rgba(0, 0, 0, .45);
    --wd-shadow-pop: 0 14px 40px rgba(0, 0, 0, .5);
    --wd-shadow-pop-soft: 0 14px 38px rgba(0, 0, 0, .5), 0 2px 7px rgba(0, 0, 0, .3);
    --wd-shadow-menu: 0 12px 34px rgba(0, 0, 0, .5);
    --wd-shadow-modal: 0 20px 64px rgba(0, 0, 0, .6);
    --wd-shadow-drawer: -8px 0 28px rgba(0, 0, 0, .45);
    --wd-shadow-peek: -10px 0 28px rgba(0, 0, 0, .4);
    --wd-shadow-nav: 0 12px 32px rgba(0, 0, 0, .5);
    --wd-shadow-toast: 0 6px 22px rgba(0, 0, 0, .5);
    --wd-shadow-seg: 0 1px 2px rgba(0, 0, 0, .4);
    --wd-find-bg: rgba(250, 204, 21, .32);
    --wd-tip-bg: #ECE8E1;
    --wd-tip-fg: #24211D;
    --wd-toast-bg: rgba(52, 49, 45, .96);
    --wd-toast-fg: #ECE8E1;
    --wd-toast-err: rgba(190, 70, 52, .96);
    --wd-toast-warn: rgba(160, 112, 30, .96);`
    const WD_DARK_SCOPE = WD_SCOPE_LIST.map(s => `[data-wd-theme="dark"] ${s}`).join(', ')
    const WD_DARK_SCOPE_MEDIA = WD_SCOPE_LIST.map(s => `:root:not([data-wd-theme]) ${s}`).join(', ')

    /* 注意：不要把这个常量叫 CSS——所有模块共用一个闭包，会遮蔽全局 CSS 对象（CSS.escape 等）。 */
    const STYLE_SHEET_PART_1 = `
.wd-root { position: relative; height: 100%; width: 100%; min-height: 0; display: flex; overflow: hidden; }
${WD_TOKEN_SCOPE} {
  /* 材质三层：桌面 canvas → 面板 bg1 → 纸 bg。写作台自带表面色，不再继承宿主 --dsw-alias-*
     （宿主品牌色在当前 DSH 主题下近黑，继承它会让整站只剩黑白）；宿主主题只用于判定明暗，见 21-mount.js 的 applyHostTheme。 */
  --wd-canvas: #F1EDE6;
  --wd-bg: #FFFDF9;
  --wd-bg1: #F8F5F0;
  --wd-bg2: #EFEBE4;
  --wd-bg3: #E4DFD6;
  --wd-panel: #FFFDF9;
  --wd-panel2: var(--wd-bg1);
  --wd-bg-soft: var(--wd-bg2);
  --wd-bg-elev: var(--wd-bg);
  --wd-border: rgba(36, 33, 29, .14);
  --wd-border-soft: rgba(36, 33, 29, .08);
  --wd-text: #24211D;
  --wd-text2: #5C574F;
  --wd-text3: #706A60;
  /* 五个色相各司其职：墨蓝 = 我的操作与选中；紫藤 = 批注层（注释 + 全部 AI 入口）；松绿 = 完成；琥珀 = 注意；朱砂 = 危险。 */
  --wd-accent: #2F5AA8;
  --wd-accent-soft: color-mix(in srgb, var(--wd-accent) 10%, transparent);
  --wd-accent-ring: color-mix(in srgb, var(--wd-accent) 24%, transparent);
  /* 5.1 选中态统一符号：浅蓝底 + 2px 墨蓝描边（行 / 列表项 / 页签 / 步骤条共用） */
  --wd-sel-bg: var(--wd-accent-soft);
  --wd-sel-ring: var(--wd-accent);
  --wd-on-accent: #FFFFFF;
  --wd-on-comment: #FFFFFF;
  --wd-on-scrim: #FFFFFF;
  --wd-hover: rgba(36, 33, 29, .05);
  --wd-error: #C2452D;
  --wd-err: var(--wd-error);
  --wd-error-soft: color-mix(in srgb, var(--wd-error) 10%, transparent);
  --wd-ok: #2F7D5B;
  --wd-ok-soft: color-mix(in srgb, var(--wd-ok) 12%, transparent);
  /* 差异预览的新增底色：比 --wd-ok-soft 深一档（约 22%），与面板底对比 ≥ 1.3:1，灰度下也能看出「这块多了字」 */
  --wd-diff-add-bg: color-mix(in srgb, var(--wd-ok) 22%, transparent);
  --wd-warn: #B7791F;
  --wd-warn-soft: color-mix(in srgb, var(--wd-warn) 10%, transparent);
  --wd-comment: #6B5BC7;
  --wd-ai: var(--wd-comment);
  --wd-comment-soft: color-mix(in srgb, var(--wd-comment) 11%, transparent);
  --wd-comment-ring: color-mix(in srgb, var(--wd-comment) 22%, transparent);
  --wd-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  /* 统一的设计语言：一套界面字体；圆角四档（微标 5 / 控件 8 / 卡片 12 / 纸面与浮层 16）；控件高度三档（30 / 26 / 紧凑 24）。 */
  --wd-font-ui: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
  --wd-r-xs: 5px;
  --wd-r-sm: 8px;
  --wd-r-md: 12px;
  --wd-r-lg: 16px;
  --wd-ctl-h: 30px;
  --wd-ctl-h-sm: 26px;
  /* 章节状态（相对最近一次提交派生）：空心灰 = 空白、蓝 = 有未提交修改、绿 = 已提交、红 = 失联或错误。
     橙色（--wd-warn）只留给真正的警告（引用问题、保存失败）。 */
  --wd-state-empty: #C9C3B8;
  --wd-state-draft: var(--wd-text3);
  --wd-state-near: var(--wd-accent);
  --wd-state-done: var(--wd-ok);
  --wd-state-lost: var(--wd-error);
  /* 阴影用暖色（墨褐）而不是冷蓝黑：暖纸上的冷阴影会发灰。纸面与浮层各一档，其余用边框。 */
  --wd-shadow-paper: 0 1px 2px rgba(58, 45, 25, .06), 0 18px 44px rgba(58, 45, 25, .10);
  --wd-shadow-paper-focus: 0 4px 14px rgba(58, 45, 25, .10);
  --wd-shadow-pop: 0 14px 40px rgba(58, 45, 25, .20);
  /* P4：中性色令牌（阴影 / 遮罩 / 悬停 / 高亮 / 提示条）—— 样式里不再散写 rgba/hex，深色主题只需覆盖这一组。 */
  --wd-fill-subtle: color-mix(in srgb, var(--wd-text) 5%, transparent);
  --wd-hover-strong: color-mix(in srgb, var(--wd-text) 8%, transparent);
  --wd-scrim: rgba(36, 33, 29, .34);
  --wd-scrim-soft: rgba(36, 33, 29, .18);
  --wd-scrim-drawer: rgba(36, 33, 29, .18);
  --wd-shadow-1: 0 1px 2px rgba(58, 45, 25, .06);
  --wd-shadow-2: 0 2px 8px rgba(58, 45, 25, .08);
  --wd-shadow-3: 0 6px 20px rgba(58, 45, 25, .10);
  --wd-shadow-menu: 0 12px 34px rgba(58, 45, 25, .20);
  --wd-shadow-modal: 0 20px 64px rgba(58, 45, 25, .28);
  --wd-shadow-drawer: -8px 0 28px rgba(58, 45, 25, .16);
  --wd-shadow-peek: -10px 0 28px rgba(58, 45, 25, .12);
  --wd-shadow-nav: 0 12px 32px rgba(58, 45, 25, .20);
  --wd-shadow-toast: 0 6px 22px rgba(36, 33, 29, .26);
  --wd-shadow-pop-soft: 0 14px 38px rgba(58, 45, 25, .20), 0 2px 7px rgba(58, 45, 25, .08);
  --wd-shadow-seg: 0 1px 2px rgba(58, 45, 25, .10);
  /* 高亮与提示（不受主题影响的固定色：荧光笔、查找命中、深色气泡、吐司） */
  --wd-mark-file: #FFE873;
  --wd-mark-note: #FFF3B0;
  --wd-mark-fg: #24211D;
  --wd-find-bg: rgba(250, 204, 21, .38);
  --wd-tip-bg: #2B2825;
  --wd-tip-fg: #FFFDF9;
  --wd-toast-bg: rgba(36, 33, 29, .94);
  --wd-toast-fg: #FFFDF9;
  --wd-toast-err: rgba(168, 52, 34, .96);
  --wd-toast-warn: rgba(140, 96, 20, .96);
  --wd-toast-line: rgba(255, 253, 249, .28);
  --wd-toast-btn-line: rgba(255, 253, 249, .55);
  --wd-toast-btn-hover: rgba(255, 253, 249, .16);
  --wd-media-bg: #000000;
  /* P4：统一的悬停 / 聚焦过渡（约 140ms，标准缓出曲线） */
  --wd-dur: 140ms;
  /* 动效分级：1 微交互（hover / press / chip）· 2 浮层 / 菜单 / 折叠 / 淡入 · 3 抽屉 / 面板 / 弹窗 / 视图切换 */
  --wd-dur-1: 120ms;
  --wd-dur-2: 180ms;
  --wd-dur-3: 240ms;
  --wd-ease: cubic-bezier(.2, 0, 0, 1);
  --wd-t: background-color var(--wd-dur) var(--wd-ease), border-color var(--wd-dur) var(--wd-ease), color var(--wd-dur) var(--wd-ease), box-shadow var(--wd-dur) var(--wd-ease), opacity var(--wd-dur) var(--wd-ease), transform var(--wd-dur) var(--wd-ease);
  /* 字号标尺：只保留 8 档 —— 11 / 12 / 13 / 14 / 16 / 19 / 24 / 28px（界面 13、面板 12、正文 16 行高 1.95）。
     其余语义名（tiny / caption / sub / lead / stat / mid / book 等）全部是这 8 档的别名，不再切 9/10/11.5/12.5/14.5/16.5/17/18/26 这类半档；
     弱层级用字色 / 字重区分，需要新字号时先评审是否复用现有档位（scripts/design-tokens-test.mjs 守门）。 */
  --wd-fs-micro: 11px;
  --wd-fs-sev: 11px;
  --wd-fs-tiny: 11px;
  --wd-fs-pane: 12px;
  --wd-fs-sm: var(--wd-fs-pane);
  --wd-fs-caption: 12px;
  --wd-fs-ui: 13px;
  --wd-fs-sub: 13px;
  --wd-fs-title: 14px;
  --wd-fs-h: 16px;
  --wd-fs-body: 16px;
  --wd-fs-lead: 16px;
  --wd-fs-h4: 16px;
  --wd-fs-stat: 19px;
  --wd-fs-mid: 19px;
  --wd-fs-h3: 19px;
  --wd-fs-h2: 24px;
  --wd-fs-book: 28px;
  --wd-fs-display: 28px;
  --wd-lh-body: 1.95;
  /* 正文字体：默认跟随界面字体；宣纸 / 竹青 / 藕荷 / 古卷 / 灯下墨 / 夜读蓝 六种纸色改为宋体（Songti SC / Noto Serif CJK SC），暖纸 / 象牙白 用界面黑体。 */
  --wd-font-body: inherit;
  --wd-paper-max: 760px;
  /* 三编辑器（② 大纲 / ③ 章节 / ④ 全稿）统一页边距——纸边到正文的距离；正文列宽 = 纸宽 − 2 × 左右（760 − 112 = 648px ≈ 40 字/行，中文舒适阅读行宽） */
  --wd-paper-px: 56px;
  --wd-paper-pt: 40px;
  --wd-paper-pb: 60px;
  /* 层序令牌：跨区域的浮层 / 弹窗 / 面板只按语义取令牌，不再写数字（数值与 01-constants.js 的 WD_Z 同步，护栏测试比对）。
     内容区内部的局部堆叠（定位父容器里的 1–9）不进这张表，也不参与比较。 */
  /* 基线留在 10000 段：宿主页面自身占用低段 z-index，挂在 body 上的弹窗压不过宿主层会被拦截鼠标 */
  --wd-z-panel: 10040;      /* 贴边面板 / 抽屉外壳（修订历史） */
  --wd-z-ai: 10042;         /* AI 浮层外壳（写作 AI 面板 / AI 抽屉 / 助手工作区） */
  --wd-z-ai-inner: 10044;   /* AI 浮层内部面板（来源选择器、对话历史浮层） */
  --wd-z-modal: 10050;      /* 整窗弹窗；叠加时每层 +2（05-modal.js） */
  --wd-z-filter: 10064;     /* 筛选浮层 */
  --wd-z-menu: 10070;       /* 菜单 */
  --wd-z-selbar: 10072;     /* 选区工具条 / AI 小浮层 */
  --wd-z-picker: 10074;     /* 引用选择器 / 批注选择器 */
  --wd-z-caption: 10076;    /* 题注编辑 */
  --wd-z-comment: 10078;    /* 注释浮层 */
  --wd-z-subpop: 10080;     /* 浮层里的浮层（引用编辑、表格菜单、拖拽影子） */
  --wd-z-inline: 10082;     /* 行内引用 / 拖拽落点 */
  --wd-z-peek: 10084;       /* 只读参考浮层 / 详情抽屉 */
  --wd-z-lint: 10086;       /* 检查浮层 / AI 引用浮层 */
  --wd-z-toast: 10090;      /* 提示条，永远最上 */
  /* 间距标尺：元素内 padding 用 s-2/s-3，组间 gap 用 s-2/s-3，分区之间 s-4/s-6，页面留白 s-8 以上。 */
  --wd-s-1: 4px;
  --wd-s-2: 8px;
  --wd-s-3: 12px;
  --wd-s-4: 16px;
  --wd-s-5: 20px;
  --wd-s-6: 24px;
  --wd-s-8: 32px;
  --wd-s-10: 40px;
  --wd-s-12: 56px;
  /* 微距令牌（例外清单）：间距（padding / margin / gap）已全量回到 4/8 主标尺，不再使用 --wd-s-u*；
     这里只保留非间距场景的少量微调值——1–3px 细边 / 偏移、图标与徽章尺寸、小圆点与进度条高度、阴影扩散、1px 描边偏移。
     新代码不得新增 --wd-s-u* 取值，也不得在 padding / margin / gap 里再引用它们（scripts/design-tokens-test.mjs 守门）。 */
  --wd-s-u1: 1px;
  --wd-s-u2: 2px;
  --wd-s-u3: 3px;
  --wd-s-u4: var(--wd-s-1);
  --wd-s-u5: 5px;
  --wd-s-u6: 6px;
  --wd-s-u7: 7px;
  --wd-s-u14: 14px;
  --wd-s-u28: 28px;
  font-family: var(--wd-font-ui); font-size: var(--wd-fs-ui); line-height: 1.5; color: var(--wd-text); -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;
}
${WD_DARK_SCOPE} {${WD_DARK_TOKENS}}
/* 宿主未提供 --dsw-alias-*（独立预览 / 无主题环境）时退回系统偏好。 */
@media (prefers-color-scheme: dark) {
  ${WD_DARK_SCOPE_MEDIA} {${WD_DARK_TOKENS}}
}
.wd-app { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--wd-canvas); }
/* 3.1 跳到正文：skip link 平时移出视口，首次 Tab 聚焦时出现在顶栏中央；回车把焦点交给当前章节正文 */
.wd-skip-link { position: fixed; top: var(--wd-s-u6); left: 50%; z-index: var(--wd-z-toast); transform: translate(-50%, -300%); padding: var(--wd-s-2) var(--wd-s-4); border-radius: var(--wd-r-sm); background: var(--wd-accent); color: var(--wd-on-accent); font-size: var(--wd-fs-sm); font-weight: 600; text-decoration: none; box-shadow: var(--wd-shadow-menu); }
.wd-skip-link:focus, .wd-skip-link:focus-visible { transform: translate(-50%, 0); outline: 2px solid var(--wd-accent); outline-offset: 2px; }
.wd-iconbtn.on { color: var(--wd-accent); background: var(--wd-accent-soft); }
.wd-app * { box-sizing: border-box; }
.wd-app button, .wd-app input, .wd-app select, .wd-app textarea { font-family: inherit; }
.wd-app .grow { flex: 1 1 auto; min-width: 0; }
.wd-ic { display: inline-flex; align-items: center; justify-content: center; flex: none; }
.wd-ic svg { width: 100%; height: 100%; display: block; }
.wd-app button { font: inherit; color: inherit; }
/* 非按钮的可点元素（role=button + data-pressable，由 02-dom.js 的 pressableProps 产出）：手型 + 按下时的轻微反馈 */
.wd-app [data-pressable] { cursor: pointer; }
.wd-app [data-pressable]:active { background: var(--wd-hover); }
.wd-app button, .wd-app input, .wd-app select, .wd-app textarea, .wd-app summary, .wd-app [role="button"], .wd-app .wd-listitem, .wd-app .wd-tag-chip, .wd-app .wd-mat-row, .wd-app .wd-org-row, .wd-app .wd-cp-item, .wd-app .wd-pick-row { transition: var(--wd-t); }
.wd-btn { display: inline-flex; align-items: center; justify-content: center; gap: var(--wd-s-1); height: var(--wd-ctl-h); padding: 0 var(--wd-s-3); border-radius: var(--wd-r-sm); border: 1px solid var(--wd-border); background: var(--wd-bg); color: var(--wd-text); cursor: pointer; white-space: nowrap; font-size: var(--wd-fs-ui); font-weight: 500; line-height: 1; transition: var(--wd-t); }
.wd-app .wd-btn { color: var(--wd-text); }
.wd-btn:hover:not(:disabled) { background: var(--wd-hover); }
.wd-btn:disabled { opacity: .45; cursor: default; }
.wd-btn:active:not(:disabled) { background: var(--wd-bg2); }
.wd-btn-primary:active:not(:disabled) { background: var(--wd-accent); filter: brightness(.94); }
.wd-btn-danger:active:not(:disabled) { background: var(--wd-error-soft); }
.wd-btn-primary { background: var(--wd-accent); border-color: var(--wd-accent); color: var(--wd-on-accent) !important; box-shadow: 0 1px 2px color-mix(in srgb, var(--wd-accent) 28%, transparent); }
.wd-btn-primary:hover:not(:disabled) { filter: brightness(1.06); background: var(--wd-accent); }
.wd-btn-danger { color: var(--wd-error) !important; border-color: color-mix(in srgb, var(--wd-error) 35%, transparent); }
.wd-btn-ghost { border-color: transparent; background: transparent; }
.wd-btn-ghost:hover:not(:disabled) { background: var(--wd-hover); }
.wd-btn-sm { height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); font-size: var(--wd-fs-pane); border-radius: var(--wd-r-sm); }
.wd-iconbtn { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: var(--wd-r-sm); border: none; background: transparent; color: var(--wd-text3); cursor: pointer; transition: var(--wd-t); }
.wd-iconbtn:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-iconbtn:active:not(:disabled) { background: var(--wd-hover-strong); color: var(--wd-text); }
.wd-iconbtn.wd-danger:hover { color: var(--wd-error); background: var(--wd-error-soft); }

/* 边界把手（左右栏开合的唯一控件）：竖胶囊 24×44，位置恒定——栏开着骑分隔条、收起后贴工作区边缘。
   不做按下态高亮：栏在不在一眼可见，把手只表达「点了往哪边走」（chevron 随状态反向）。 */
.wd-pane-edge { position: absolute; top: 50%; z-index: 32; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 44px; padding: 0; border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg-elev, var(--wd-bg)); color: var(--wd-text3); box-shadow: var(--wd-shadow-2); cursor: pointer; opacity: .5; transform: translateY(-50%); transition: opacity var(--wd-dur) var(--wd-ease), color var(--wd-dur) var(--wd-ease), background-color var(--wd-dur) var(--wd-ease), border-color var(--wd-dur) var(--wd-ease); }
/* 命中区 28×48：比可见胶囊大一圈 */
.wd-pane-edge::before { content: ''; position: absolute; top: -2px; right: -2px; bottom: -2px; left: -2px; }
.wd-pane-edge:hover, .wd-pane-edge:focus-visible { opacity: 1; color: var(--wd-accent); border-color: var(--wd-border); }
.wd-pane-edge:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }
.wd-pane-edge .wd-ic { display: inline-flex; }
/* 骑在分隔条上：居中于分隔条；栏缝蓝线与把手并存（悬停 / 拖动时同一套视觉） */
.wd-split > .wd-pane-edge { left: 50%; margin-left: calc(-1 * var(--wd-s-3)); }
/* 贴工作区边缘（栏收起 / 专注模式 / 素材页窄窗抽屉） */
.wd-ws > .wd-pane-edge.is-left, .wd-org > .wd-pane-edge.is-left, .wd-lib-body > .wd-pane-edge.is-left { left: 4px; }
.wd-ws > .wd-pane-edge.is-right, .wd-org > .wd-pane-edge.is-right, .wd-lib-body > .wd-pane-edge.is-right { right: 4px; }
.wd-input, .wd-select, .wd-textarea { border: 1px solid var(--wd-border); border-radius: var(--wd-r-sm); background: var(--wd-bg); color: var(--wd-text); padding: var(--wd-s-1) var(--wd-s-2); font: inherit; outline: none; transition: var(--wd-t); }
.wd-input:focus, .wd-select:focus, .wd-textarea:focus { border-color: var(--wd-accent); box-shadow: 0 0 0 3px var(--wd-accent-soft); }
.wd-input { height: var(--wd-ctl-h); padding: 0 var(--wd-s-2); }
.wd-textarea { resize: vertical; line-height: 1.7; }
.wd-select { height: var(--wd-ctl-h); padding: 0 var(--wd-s-2); }
.wd-select.wd-select-sm { height: var(--wd-ctl-h-sm); font-size: var(--wd-fs-pane); padding: 0 var(--wd-s-2); max-width: 150px; }
.wd-muted { color: var(--wd-text2); }
.wd-faint { color: var(--wd-text3); }
.wd-badge { display: inline-flex; align-items: center; height: 18px; padding: 0 var(--wd-s-2); border-radius: var(--wd-r-xs); background: var(--wd-bg2); color: var(--wd-text2); font-size: var(--wd-fs-micro); white-space: nowrap; }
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
.wd-scroll::-webkit-scrollbar-thumb { background: var(--wd-border); border-radius: var(--wd-r-xs); }

/* top bar */
.wd-topbar { flex: none; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; column-gap: var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-5) var(--wd-s-2); border-bottom: 1px solid var(--wd-border-soft); background: var(--wd-canvas); -webkit-app-region: drag; }
.wd-topbar-left, .wd-topbar-center, .wd-topbar-right { display: flex; align-items: center; gap: var(--wd-s-3); min-width: 0; -webkit-app-region: drag; }
.wd-topbar-center { justify-content: center; }
.wd-topbar-right { justify-content: flex-end; }
.wd-topbar-left > *, .wd-topbar-center > *, .wd-topbar-right > * { -webkit-app-region: no-drag; }
.wd-brand { display: flex; align-items: center; gap: var(--wd-s-2); font-weight: 650; font-size: var(--wd-fs-title); letter-spacing: .3px; white-space: nowrap; }
.wd-brand > .wd-ic { flex: none; color: var(--wd-accent); }
.wd-side-logo { display: inline-flex; align-items: center; justify-content: center; flex: none; }
.wd-side-logo svg { width: 100%; height: 100%; display: block; }
.wd-savedot { display: inline-flex; align-items: center; gap: var(--wd-s-1); padding: 0; border: 0; background: transparent; font: inherit; font-size: var(--wd-fs-pane); color: var(--wd-text3); white-space: nowrap; cursor: default; }
.wd-savedot.err { cursor: pointer; }
.wd-savedot.err:hover .wd-savedot-txt { text-decoration: underline; }
.wd-savedot i { width: 6px; height: 6px; border-radius: 50%; background: var(--wd-ok); display: inline-block; }
.wd-savedot.saving i { background: var(--wd-warn); }
.wd-savedot.err i { background: var(--wd-error); }
.wd-savedot-txt { font-size: var(--wd-fs-micro); color: var(--wd-error); white-space: nowrap; }
.wd-topbar .wd-select { max-width: 200px; }
/* 自动保存圆点：已保存时不在顶栏常驻显示，只在保存中 / 失败时出现（成功状态不再占用标题旁位置） */
.wd-topbar .wd-savedot.compact { display: none; }
.wd-topbar .wd-savedot.compact.saving, .wd-topbar .wd-savedot.compact.err { display: inline-flex; }
/* 文章标题 = 项目名称：顶栏单行省略（完整题名在题名弹窗里编辑）；返回首页由左侧「写作台」按钮承担 */
.wd-proj-title-wrap { display: flex; align-items: center; gap: var(--wd-s-1); min-width: 0; flex: 0 1 auto; }
/* 选择器带 .wd-app 前缀：压过「.wd-app button { font: inherit }」（否则标题会退回继承的 13px 界面字体） */
.wd-app .wd-proj-title { display: block; flex: 0 1 auto; min-width: 0; max-width: 100%; margin: 0; padding: var(--wd-s-1) var(--wd-s-2); border: 0; border-radius: var(--wd-r-sm); background: transparent; color: var(--wd-text); font-family: var(--wd-font-body); font-size: var(--wd-fs-h); font-weight: 600; line-height: 1.4; letter-spacing: .2px; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.wd-app .wd-proj-title:hover { background: var(--wd-hover); }
.wd-app .wd-proj-title:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }

/* home（P11 首页改版：标题 + Zotero 状态胶囊 / 项目工具条 / 信息更完整的项目卡片） */
.wd-brand-home { display: inline-flex; align-items: center; gap: var(--wd-s-1); height: 28px; padding: 0 var(--wd-s-3) 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-panel); color: var(--wd-text2); font-size: var(--wd-fs-pane); font-weight: 600; letter-spacing: 0; cursor: pointer; box-shadow: var(--wd-shadow-1); transition: var(--wd-t); }
.wd-brand-home > .wd-ic { flex: none; color: var(--wd-text3); transition: transform var(--wd-dur-1) var(--wd-ease), color var(--wd-dur-1) var(--wd-ease); }
.wd-brand-home:hover { color: var(--wd-accent); border-color: color-mix(in srgb, var(--wd-accent) 35%, var(--wd-border-soft)); background: var(--wd-accent-soft); }
.wd-brand-home:hover > .wd-ic { color: var(--wd-accent); transform: translateX(-2px); }
.wd-brand-home:active { transform: translateY(0.5px); }
.wd-brand-home:focus-visible { outline: none; border-color: var(--wd-accent); box-shadow: 0 0 0 3px var(--wd-accent-ring); }
.wd-home { flex: 1; min-height: 0; overflow: auto; padding: var(--wd-s-12) var(--wd-s-12) var(--wd-s-12); background: linear-gradient(180deg, var(--wd-bg1) 0, transparent 260px); }
.wd-home-inner { max-width: 1040px; margin: 0 auto; }
.wd-home-hero { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--wd-s-4); margin-bottom: var(--wd-s-6); }
.wd-home-head { display: flex; align-items: center; gap: var(--wd-s-3); min-width: 0; }
.wd-home-logo { flex: none; width: 40px; height: 40px; display: inline-flex; align-items: center; justify-content: center; color: var(--wd-accent); }
.wd-home-titles { min-width: 0; }
.wd-home h1 { font-size: var(--wd-fs-display); line-height: 1.25; margin: 0 0 var(--wd-s-1); font-weight: 680; letter-spacing: .2px; }
.wd-home .wd-sub { margin: 0; color: var(--wd-text2); font-size: var(--wd-fs-ui); }
.wd-home-status { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-2); height: 28px; padding: 0 var(--wd-s-3); border-radius: 999px; border: 1px solid var(--wd-border-soft); background: var(--wd-panel); color: var(--wd-text2); font-size: var(--wd-fs-pane); white-space: nowrap; box-shadow: var(--wd-shadow-1); }
.wd-home-status .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--wd-ok); box-shadow: 0 0 0 3px var(--wd-ok-soft); }
.wd-home-status.pending .dot { background: var(--wd-accent); box-shadow: 0 0 0 3px var(--wd-accent-soft); }
.wd-home-status.off { color: var(--wd-error); border-color: color-mix(in srgb, var(--wd-error) 28%, transparent); }
.wd-home-status.off .dot { background: var(--wd-error); box-shadow: 0 0 0 3px var(--wd-error-soft); }
/* 设置中心 → 项目信息 → Zotero：MCP 连接状态卡片 */
.wd-zotero-card { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-3); flex-wrap: wrap; padding: var(--wd-s-3) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); background: var(--wd-bg1); }
.wd-zotero-info { display: flex; align-items: flex-start; gap: var(--wd-s-2); min-width: 0; flex: 1 1 260px; }
.wd-zotero-dot { flex: none; width: 8px; height: 8px; margin-top: var(--wd-s-1); border-radius: 50%; background: var(--wd-ok); box-shadow: 0 0 0 3px var(--wd-ok-soft); }
.wd-zotero-card[data-zotero-status="pending"] .wd-zotero-dot { background: var(--wd-accent); box-shadow: 0 0 0 3px var(--wd-accent-soft); }
.wd-zotero-card[data-zotero-status="off"] .wd-zotero-dot { background: var(--wd-error); box-shadow: 0 0 0 3px var(--wd-error-soft); }
.wd-zotero-main { min-width: 0; }
.wd-zotero-title { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); line-height: 1.45; }
.wd-zotero-card[data-zotero-status="off"] .wd-zotero-title { color: var(--wd-error); }
.wd-zotero-sub { margin-top: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.55; word-break: break-word; }
.wd-zotero-acts { display: flex; align-items: center; gap: var(--wd-s-2); flex: none; flex-wrap: wrap; }
.wd-home-notice { display: flex; align-items: flex-start; gap: var(--wd-s-2); margin: calc(-1 * var(--wd-s-2)) 0 var(--wd-s-5); padding: var(--wd-s-3) var(--wd-s-3); border-radius: var(--wd-r-md); background: var(--wd-error-soft); border: 1px solid color-mix(in srgb, var(--wd-error) 22%, transparent); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.6; }
.wd-home-notice .wd-ic { flex: none; margin-top: var(--wd-s-1); color: var(--wd-error); }
.wd-home-notice-main { min-width: 0; }
.wd-home-notice-t { font-weight: 600; color: var(--wd-text); }
.wd-home-bar { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-3); margin-bottom: var(--wd-s-3); }
.wd-home-bar-t { display: flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-home-count { display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 18px; padding: 0 var(--wd-s-2); border-radius: 999px; background: var(--wd-bg1); color: var(--wd-text3); font-size: var(--wd-fs-micro); font-weight: 500; }
.wd-home-bar-a { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-home-tool { width: 28px; height: 28px; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-panel); color: var(--wd-text2); }
.wd-home-tool:hover { border-color: var(--wd-accent); color: var(--wd-accent); background: var(--wd-panel); }
.wd-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: var(--wd-s-5); }
.wd-card { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-lg); padding: var(--wd-s-5) var(--wd-s-6) var(--wd-s-5); background: var(--wd-panel); display: flex; flex-direction: column; gap: var(--wd-s-3); cursor: pointer; transition: var(--wd-t); }
button.wd-card, .wd-card[role="button"] { width: 100%; text-align: left; font: inherit; color: inherit; }
.wd-card:hover { border-color: var(--wd-accent); box-shadow: var(--wd-shadow-3); transform: translateY(-1px); }
button.wd-card:focus-visible { outline: none; border-color: var(--wd-accent); box-shadow: 0 0 0 3px var(--wd-accent-ring); }
.wd-proj-head { display: flex; align-items: flex-start; gap: var(--wd-s-3); }
.wd-proj-ic { flex: none; width: 32px; height: 32px; border-radius: var(--wd-r-sm); display: inline-flex; align-items: center; justify-content: center; background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-proj-main { flex: 1 1 0; min-width: 0; }
.wd-card-title { font-size: var(--wd-fs-lead); font-weight: 650; line-height: 1.45; word-break: break-word; }
.wd-proj-go { flex: none; margin-top: var(--wd-s-1); color: var(--wd-text3); transition: var(--wd-t); }
.wd-card:hover .wd-proj-go { color: var(--wd-accent); transform: translateX(2px); }
.wd-proj-stats { display: flex; flex-wrap: wrap; gap: var(--wd-s-2) var(--wd-s-5); padding-top: var(--wd-s-3); border-top: 1px solid var(--wd-border-soft); }
.wd-proj-stat { display: flex; flex-direction: column; gap: var(--wd-s-1); min-width: 42px; }
.wd-proj-stat b { font-size: var(--wd-fs-stat); font-weight: 650; line-height: 1.25; color: var(--wd-text); font-variant-numeric: tabular-nums; }
.wd-proj-stat span { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-proj-foot { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); color: var(--wd-text3); font-size: var(--wd-fs-pane); }
.wd-proj-time { display: inline-flex; align-items: center; gap: var(--wd-s-1); min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wd-proj-time .wd-ic { width: 11px; height: 11px; }
.wd-proj-foot .wd-badge { background: var(--wd-bg1); border: 1px solid var(--wd-border-soft); color: var(--wd-text2); }
.wd-home-empty { border: 1px dashed var(--wd-border); border-radius: var(--wd-r-lg); background: var(--wd-bg1); padding: var(--wd-s-6) var(--wd-s-4); }
.wd-home-foot { display: flex; align-items: center; gap: var(--wd-s-2); margin-top: var(--wd-s-6); color: var(--wd-text3); font-size: var(--wd-fs-pane); min-width: 0; }
.wd-home-path { display: inline-flex; align-items: center; gap: var(--wd-s-1); min-width: 0; }
.wd-home-path span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-proj-wrap { position: relative; display: flex; min-width: 0; }
.wd-proj-wrap .wd-proj-card { flex: 1; min-width: 0; }
.wd-proj-wrap .wd-proj-head { padding-right: var(--wd-s-5); }
.wd-proj-more { position: absolute; top: 10px; right: 10px; width: 26px; height: 26px; border-radius: var(--wd-r-sm); color: var(--wd-text3); background: transparent; }
.wd-proj-more:hover { background: var(--wd-hover); color: var(--wd-text); }
.wd-proj-wrap.important .wd-proj-ic { background: var(--wd-warn-soft); color: var(--wd-warn); }
.wd-proj-wrap.archived .wd-proj-card { background: var(--wd-bg1); }
.wd-proj-wrap.archived .wd-proj-ic { background: var(--wd-bg); color: var(--wd-text3); }
.wd-proj-wrap.archived .wd-proj-stats { opacity: .78; }
.wd-proj-tags { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-1); margin-top: var(--wd-s-1); }
.wd-proj-badge { display: inline-flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-2); border-radius: 999px; font-size: var(--wd-fs-micro); line-height: 1.5; background: var(--wd-bg1); color: var(--wd-text2); border: 1px solid var(--wd-border-soft); }
.wd-proj-badge.important { background: var(--wd-warn-soft); color: var(--wd-warn); border-color: transparent; }
.wd-proj-badge.archived { background: var(--wd-bg); color: var(--wd-text3); }
.wd-home-group-head { margin: var(--wd-s-6) 0 var(--wd-s-3); }
.wd-home-group-empty { padding: var(--wd-s-4) var(--wd-s-1) var(--wd-s-1); color: var(--wd-text3); font-size: var(--wd-fs-ui); }
.wd-home-archived { margin-top: var(--wd-s-1); }
.wd-archive-banner { flex: none; display: flex; align-items: center; gap: var(--wd-s-3); padding: var(--wd-s-2) var(--wd-s-4); background: var(--wd-warn-soft); border-bottom: 1px solid color-mix(in srgb, var(--wd-warn) 24%, transparent); color: var(--wd-text); font-size: var(--wd-fs-ui); }
.wd-archive-banner > .wd-ic { color: var(--wd-warn); flex: none; }
.wd-archive-banner-main { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; gap: var(--wd-s-1) var(--wd-s-3); align-items: baseline; }
.wd-archive-banner-main span { color: var(--wd-text2); }
.wd-archive-note { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); margin-bottom: var(--wd-s-3); border-radius: var(--wd-r-sm); background: var(--wd-warn-soft); color: var(--wd-text2); font-size: var(--wd-fs-pane); line-height: 1.5; }
.wd-archive-note .wd-ic { flex: none; color: var(--wd-warn); margin-top: var(--wd-s-1); }
/* P4：统一空态（emptyState()）—— 图标 + 标题 + 说明 + 动作；compact 为窄栏分组里的一行提示 */
.wd-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--wd-s-2); padding: var(--wd-s-12) var(--wd-s-6); text-align: center; color: var(--wd-text3); font-size: var(--wd-fs-ui); line-height: 1.6; }
.wd-empty .wd-ic { color: var(--wd-text3); opacity: .5; margin-bottom: var(--wd-s-1); }
.wd-empty-t { font-size: var(--wd-fs-ui); font-weight: 600; line-height: 1.5; color: var(--wd-text2); }
.wd-empty-s { max-width: 300px; font-size: var(--wd-fs-ui); line-height: 1.65; color: var(--wd-text3); white-space: pre-line; }
.wd-empty-a { display: flex; align-items: center; flex-wrap: wrap; justify-content: center; gap: var(--wd-s-2); margin-top: var(--wd-s-2); }
.wd-empty.is-block { padding: var(--wd-s-12) var(--wd-s-6); }
.wd-materials .wd-empty:not(.is-compact), .wd-left-col .wd-empty:not(.is-compact) { margin: var(--wd-s-3); padding: var(--wd-s-8) var(--wd-s-5); border: 1px dashed var(--wd-border); border-radius: var(--wd-r-md); background: color-mix(in srgb, var(--wd-bg) 55%, transparent); }
.wd-empty.is-compact { flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: flex-start; gap: var(--wd-s-1) var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-2) var(--wd-s-2); text-align: left; font-size: var(--wd-fs-pane); }
.wd-empty.is-compact .wd-ic { margin: 0; opacity: .55; }
.wd-empty.is-compact .wd-empty-t { font-size: var(--wd-fs-pane); font-weight: 400; color: var(--wd-text3); }
.wd-empty.is-compact .wd-empty-s { max-width: none; font-size: var(--wd-fs-pane); }
.wd-empty.is-compact .wd-empty-a { margin: 0; }

/* workspace */
.wd-ws { flex: 1; min-height: 0; display: flex; position: relative; }
.wd-left { flex: none; width: 248px; min-height: 0; display: flex; flex-direction: column; border-right: 1px solid var(--wd-border-soft); background: var(--wd-bg1); }
.wd-tabs { flex: none; display: flex; padding: var(--wd-s-2) var(--wd-s-2) 0; gap: var(--wd-s-1); border-bottom: 1px solid var(--wd-border-soft); }
.wd-tab { flex: 1; height: 30px; border: none; background: transparent; border-radius: var(--wd-r-sm) var(--wd-r-sm) 0 0; cursor: pointer; color: var(--wd-text2); font-size: var(--wd-fs-ui); border-bottom: 2px solid transparent; }
.wd-tab:hover { color: var(--wd-text); background: var(--wd-hover); }
.wd-tab.active { color: var(--wd-accent); background: var(--wd-sel-bg); border-bottom-color: transparent; box-shadow: inset 0 0 0 2px var(--wd-sel-ring); font-weight: 600; }
.wd-left-tools { flex: none; display: flex; flex-wrap: wrap; gap: var(--wd-s-1); padding: var(--wd-s-2) var(--wd-s-2) var(--wd-s-2); }
.wd-left-list { flex: 1; min-height: 0; padding: 0 var(--wd-s-2) var(--wd-s-3); }
/* 不在列表行上用 content-visibility 窗口化：离屏行按估算高度（68px）参与布局，局部重绘恢复滚动位置后
   行高解析回真实值（22–44px），浏览器滚动锚定据此回调 scrollTop，表现为「点开详情列表跳动」。 */
.wd-listitem { border-radius: var(--wd-r-sm); padding: var(--wd-s-3) var(--wd-s-3); cursor: pointer; border: 1px solid transparent; margin-bottom: var(--wd-s-1); }
.wd-listitem:hover { background: var(--wd-hover); }
.wd-listitem:active { background: var(--wd-hover-strong); }
.wd-listitem .t { font-size: var(--wd-fs-title); font-weight: 500; line-height: 1.45; word-break: break-word; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.wd-listitem .s { font-size: var(--wd-fs-pane); color: var(--wd-text3); margin-top: var(--wd-s-1); display: flex; gap: var(--wd-s-1); align-items: center; flex-wrap: wrap; }
.wd-listitem .x { font-size: var(--wd-fs-pane); color: var(--wd-text2); margin-top: var(--wd-s-1); line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.wd-note-srcline { margin-top: var(--wd-s-1); font-size: var(--wd-fs-micro); line-height: 1.45; color: var(--wd-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-listitem .x.wd-note-preview { -webkit-line-clamp: 1; color: var(--wd-text2); }
.wd-org-row .x.wd-note-preview { -webkit-line-clamp: 2; color: var(--wd-text2); }
.wd-note-srcbadge { display: inline-flex; align-items: center; max-width: 100%; padding: var(--wd-s-1) var(--wd-s-2); border-radius: 999px; background: var(--wd-bg1); color: var(--wd-text3); font-size: var(--wd-fs-micro); line-height: 1.45; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-peek-src { margin-top: var(--wd-s-1); font-size: var(--wd-fs-micro); line-height: 1.4; color: var(--wd-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-mat-src { display: inline-block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: bottom; color: var(--wd-text3); font-size: var(--wd-fs-micro); }
.wd-listitem.wd-li-sel { display: flex; align-items: flex-start; gap: 0; }
/* P5/P6：笔记清单日常态完全不显示复选框（hover 也不露）；只有顶栏「选择」打开选择模式（.is-selecting）时所有行前才出现 */
.wd-listitem.wd-li-sel > input[type=checkbox] { flex: none; width: 0; margin: var(--wd-s-1) 0 0; padding: 0; opacity: 0; pointer-events: none; cursor: pointer; accent-color: var(--wd-accent); transition: width var(--wd-dur) var(--wd-ease), opacity var(--wd-dur) var(--wd-ease), margin var(--wd-dur) var(--wd-ease); }
/* 选择模式（顶栏「选择」开启）：所有笔记行前常显复选框，点整行即勾选 / 取消；分组头的「全选本组」也只在此时出现 */
.wd-note-list-col.is-selecting .wd-listitem.wd-li-sel { gap: var(--wd-s-2); }
.wd-note-list-col.is-selecting .wd-listitem.wd-li-sel > input[type=checkbox] { width: 14px; margin-right: 0; opacity: 1; pointer-events: auto; }
.wd-note-list-col.is-selecting .wd-listitem.wd-li-sel .wd-li-main { cursor: pointer; }
.wd-note-list-col .wd-group-cb { display: none; }
.wd-note-list-col.is-selecting .wd-group-cb { display: inline-block; cursor: pointer; accent-color: var(--wd-accent); }
.wd-note-select-btn[aria-pressed="true"] { background: var(--wd-accent-soft); border-color: transparent; color: var(--wd-accent); }
.wd-note-select-btn[aria-pressed="true"]:hover:not(:disabled) { background: var(--wd-accent-soft); }
/* P5：笔记行 = 主行（含行首收件箱空心点）+ 一行轻元信息（颜色点 / 来源 / 异常细字 / 非今天日期） */
.wd-li-head { display: flex; align-items: flex-start; gap: var(--wd-s-2); min-width: 0; }
.wd-li-head .t { flex: 1; min-width: 0; }
.wd-listitem .wd-note-meta, .wd-listitem .wd-anno-rowmeta { display: flex; align-items: center; flex-wrap: nowrap; gap: var(--wd-s-2); min-width: 0; margin-top: var(--wd-s-1); font-size: var(--wd-fs-pane); line-height: 1.45; color: var(--wd-text3); white-space: nowrap; overflow: hidden; }
.wd-note-source, .wd-anno-src, .wd-anno-tag { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-note-meta .wd-swatch, .wd-anno-rowmeta .wd-ic { flex: none; }
.wd-note-flag, .wd-anno-type, .wd-anno-promoted { flex: none; white-space: nowrap; }
.wd-note-flag.is-warn { color: var(--wd-warn); }
.wd-note-flag.is-err { color: var(--wd-error); }
.wd-note-flag.is-ai { padding: 0 var(--wd-s-1); border: 1px solid var(--wd-border); border-radius: var(--wd-r-xs); font-size: var(--wd-fs-micro); font-weight: 600; line-height: 15px; letter-spacing: .04em; color: var(--wd-text3); }
.wd-note-when { flex: none; margin-left: auto; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
/* ① 笔记清单行：两层文字——主行（色点 + 单行标题 + 行尾非今天日期），副行（来源 / 单行预览 / 异常标记，没有就不出）。
   整理「✓」与挂章节「＋」只悬停 / 聚焦时浮在右上角、盖住日期位置，不常驻占宽（日期淡出，动作原地出现）。 */
.wd-li-note { position: relative; padding: var(--wd-s-2) var(--wd-s-3); contain-intrinsic-size: auto 58px; }
.wd-li-note .wd-li-head { align-items: center; gap: var(--wd-s-2); min-height: 22px; }
.wd-li-note .wd-li-head .t { flex: 1; min-width: 0; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.45; }
.wd-li-note .wd-li-head .wd-swatch { flex: none; }
.wd-li-note .wd-note-when { transition: opacity var(--wd-dur) var(--wd-ease); }
.wd-li-note:hover .wd-note-when, .wd-li-note:focus-within .wd-note-when { opacity: 0; }
.wd-li-note .wd-note-sub { display: flex; align-items: center; gap: var(--wd-s-2); min-width: 0; margin-top: var(--wd-s-1); font-size: var(--wd-fs-pane); line-height: 1.45; color: var(--wd-text3); white-space: nowrap; overflow: hidden; }
.wd-note-sub .wd-note-source { flex: none; max-width: 45%; overflow: hidden; text-overflow: ellipsis; }
.wd-note-sub .wd-note-preview { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--wd-text2); }
.wd-note-sub .wd-note-flags { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); margin-left: auto; }
.wd-note-sub > .wd-note-flags:only-child { margin-left: 0; }
.wd-li-note .wd-note-rowacts { position: absolute; top: var(--wd-s-2); right: var(--wd-s-3); display: flex; align-items: center; gap: 0; opacity: 0; pointer-events: none; transition: opacity var(--wd-dur) var(--wd-ease); }
.wd-li-note:hover .wd-note-rowacts, .wd-li-note:focus-within .wd-note-rowacts { opacity: 1; pointer-events: auto; }
.wd-note-rowacts .wd-li-done, .wd-note-rowacts .wd-li-link { margin-top: 0; }
/* 行内 hover 动作（标为已整理 / 挂到章节）放大到 26px 命中区，不再用 22px 小靶 */
.wd-note-rowacts .wd-iconbtn { width: var(--wd-ctl-h-sm); height: var(--wd-ctl-h-sm); }
/* ① 当前打开的笔记：浅蓝底 + 左侧 2px 强调条（标题转强调色），不再整圈 2px 描边；与多选勾选态（浅蓝底）同一套血色。 */
.wd-note-list-col .wd-listitem.wd-li-note.active, .wd-note-list-col .wd-listitem.wd-li-note.active.selected { background: var(--wd-sel-bg); box-shadow: none; }
.wd-note-list-col .wd-listitem.wd-li-note.active::before { content: ''; position: absolute; left: 0; top: var(--wd-s-2); bottom: var(--wd-s-2); width: 2px; border-radius: 2px; background: var(--wd-accent); }
.wd-note-list-col .wd-listitem.wd-li-note.active .wd-li-head .t { color: var(--wd-accent); }
.wd-anno-promoted { margin-left: auto; display: inline-flex; align-items: center; gap: var(--wd-s-1); color: var(--wd-ok); }
.wd-li-main { flex: 1; min-width: 0; cursor: pointer; }
.wd-listitem.selected { background: var(--wd-accent-soft); border-color: var(--wd-accent-soft); }
.wd-listitem.active, .wd-listitem.active.selected { background: var(--wd-sel-bg); box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
/* 批量条：内联在清单顶部（不再悬浮遮挡列表）；动作图标优先，低频动作收进「⋯」菜单。 */
.wd-batch-host { flex: none; }
.wd-batch-host:empty { display: none; }
.wd-batchbar { display: flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-1) var(--wd-s-1) var(--wd-s-3); border-radius: var(--wd-r-sm); background: var(--wd-accent-soft); border: 1px solid transparent; font-size: var(--wd-fs-pane); }
.wd-batch-count { font-weight: 600; color: var(--wd-accent); white-space: nowrap; margin-right: var(--wd-s-1); font-variant-numeric: tabular-nums; }
.wd-batchbar .wd-batch-ico { flex: none; width: 24px; height: 24px; padding: 0; display: inline-flex; align-items: center; justify-content: center; }
.wd-batchbar .grow { flex: 1; }
.wd-lib-group { margin-bottom: var(--wd-s-1); }
.wd-lib-grouphead { display: flex; align-items: center; gap: 0; padding: var(--wd-s-2) var(--wd-s-3) var(--wd-s-2) 0; border-radius: var(--wd-r-sm); position: sticky; top: 0; background: var(--wd-bg1); z-index: 1; }
/* 折叠箭头正好占笔记行左侧的 s-3 内边距，分组标题左缘与下面笔记标题对齐（不再向右缩进一个箭头宽）。 */
.wd-lib-grouphead .wd-node-caret { width: var(--wd-s-3); }
/* 悬停色是半透明的；分组头是 sticky 的，悬停时必须仍然不透明，否则滚到下面的行会透出来。 */
.wd-lib-grouphead:hover { background: linear-gradient(var(--wd-hover), var(--wd-hover)), var(--wd-bg1); }
.wd-lib-grouptitle { flex: 1; min-width: 0; font-size: var(--wd-fs-pane); font-weight: 500; color: var(--wd-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
/* 分组计数：纯文字轻量跟随在标题行尾（不再用胶囊徽标与栏头分段计数抢戏） */
.wd-lib-groupn { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-dropzone.over { outline: 2px dashed var(--wd-accent); outline-offset: -4px; }
.wd-dropzone .wd-drop-hint { display: none; position: absolute; inset: 0; align-items: center; justify-content: center; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: var(--wd-fs-ui); font-weight: 600; pointer-events: none; }
.wd-dropzone.over .wd-drop-hint { display: flex; }

/* center */
.wd-center { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; position: relative; }
.wd-center-body { flex: 1; min-height: 0; display: flex; }
/* 侧栏用浅灰底、纸面用纯白 + 极轻阴影：三列不再都是白底，靠底色和阴影分出「桌面」与「纸」。 */
.wd-outline { flex: none; width: 260px; min-height: 0; display: flex; flex-direction: column; border-right: 1px solid var(--wd-border-soft); background: var(--wd-bg1); }
.wd-pane-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); padding: var(--wd-s-3) var(--wd-s-4) var(--wd-s-2); }
.wd-pane-head > * { flex: none; }
.wd-pane-title { font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text3); letter-spacing: .06em; white-space: nowrap; }
.wd-outline-total { white-space: nowrap; font-size: var(--wd-fs-pane); color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-outline-progress { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); padding: 0 var(--wd-s-4) var(--wd-s-3); }
.wd-outline-progress b { flex: none; font-size: var(--wd-fs-micro); font-weight: 500; line-height: 1; color: var(--wd-text3); font-variant-numeric: tabular-nums; }
.wd-outline-progress-text { flex: 0 0 auto; min-width: 0; white-space: nowrap; font-size: var(--wd-fs-micro); line-height: 1; color: var(--wd-text2); font-variant-numeric: tabular-nums; }
.wd-outline-progress-bar { flex: 1 1 10px; min-width: 4px; display: block; height: 2px; border-radius: 999px; background: var(--wd-bg3); overflow: hidden; }
.wd-outline-progress i { display: block; height: 100%; border-radius: 999px; background: var(--wd-accent); opacity: .55; }
.wd-outline-tools { flex: none; display: flex; flex-wrap: wrap; gap: var(--wd-s-2); padding: 0 var(--wd-s-4) var(--wd-s-3); }
.wd-tree { flex: 1; min-height: 0; padding: 0 var(--wd-s-3) var(--wd-s-4); overflow-x: hidden; }
.wd-node-row { display: flex; align-items: center; flex-wrap: wrap; gap: var(--wd-s-1); border-radius: var(--wd-r-sm); padding: var(--wd-s-2) var(--wd-s-2); cursor: pointer; min-height: 36px; position: relative; transition: var(--wd-t); }
.wd-node-row:hover { background: var(--wd-hover); }
.wd-node-row.active { background: var(--wd-sel-bg); box-shadow: inset 0 0 0 2px var(--wd-sel-ring); }
.wd-node-row.active .wd-node-title { color: var(--wd-accent); font-weight: 600; }
/* 拖拽手柄：悬停时出现在行首，仅作视觉提示（整行都可拖）。 */
.wd-node-grip { flex: none; width: 10px; height: 16px; margin-left: calc(-1 * var(--wd-s-1)); display: inline-flex; align-items: center; justify-content: center; color: var(--wd-text3); opacity: 0; pointer-events: none; transition: var(--wd-t); }
.wd-node-row:hover .wd-node-grip { opacity: .7; }
.wd-node-caret { flex: none; width: 18px; height: 18px; display: inline-flex; align-items: center; justify-content: center; border: none; background: transparent; color: var(--wd-text3); cursor: pointer; padding: 0; border-radius: var(--wd-r-xs); }
.wd-node-caret:hover { background: var(--wd-hover); }
.wd-node-caret.leaf { visibility: hidden; }
/* 派生编号（章 / 节 / 小节，实时算、不落盘）：弱化显示，标题仍是主角。 */
.wd-node-num { flex: none; font-size: var(--wd-fs-micro); line-height: 1.4; color: var(--wd-text3); font-variant-numeric: tabular-nums; margin-right: var(--wd-s-1); }
.wd-node-row.active .wd-node-num { color: var(--wd-accent); }
/* 标题最多两行：长标题不必靠悬停提示才看得到全。 */
.wd-node-title { flex: 1; min-width: 0; font-size: var(--wd-fs-ui); font-weight: 500; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.wd-node-words { flex: none; font-size: var(--wd-fs-micro); color: var(--wd-text3); margin-right: var(--wd-s-1); font-variant-numeric: tabular-nums; }
/* 章行第二行：几条笔记 / 几条计划 / 几段已写——大纲本身就是一张计划表，不用再翻进正文才知道进度 */
.wd-node-meta { flex: 0 0 auto; width: calc(100% - 38px); margin: calc(-1 * var(--wd-s-1)) var(--wd-s-1) var(--wd-s-1) var(--wd-s-10); font-size: var(--wd-fs-micro); line-height: 1.4; color: var(--wd-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.wd-node-row.active .wd-node-meta { color: var(--wd-text2); }
/* 「⋯」菜单：悬停 / 键盘聚焦时淡入；字数不再被它顶掉，行内容不跳变。 */
.wd-node-more { flex: none; width: 20px; height: 20px; opacity: 0; transition: var(--wd-t); }
.wd-node-row:hover .wd-node-more, .wd-node-row:focus-within .wd-node-more, .wd-node-more[aria-expanded="true"] { opacity: 1; }
.wd-node-row:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: -1px; }
.wd-node-row.dragging { opacity: .45; }
.wd-node-row[data-drop-pos="before"] { box-shadow: inset 0 2px 0 var(--wd-accent); }
.wd-node-row[data-drop-pos="after"] { box-shadow: inset 0 -2px 0 var(--wd-accent); }
.wd-node-row[data-drop-pos="inside"], .wd-node-row.drop-into { background: var(--wd-accent-soft); outline: 1px dashed var(--wd-accent); outline-offset: -1px; }
/* 大纲底部的快捷键图例：把藏在悬停提示里的键盘操作摆到明处。 */
.wd-outline-foot { background: var(--wd-bg1); }
.wd-outline-newrow { display: flex; align-items: center; gap: var(--wd-s-3); padding: 0 var(--wd-s-1); font-size: var(--wd-fs-pane); }
.wd-outline-newrow .wd-linkbtn:disabled { color: var(--wd-text3); cursor: not-allowed; opacity: .7; }
.wd-shortcut-list { display: flex; flex-direction: column; gap: var(--wd-s-1); }
/* 类名独立于设置面板的 .wd-shortcut-row（01d 用 grid 两列），两处行结构不同，不能共用同一选择器 */
.wd-shortcut-help-row { display: flex; align-items: center; gap: var(--wd-s-3); padding: var(--wd-s-1) var(--wd-s-1); font-size: var(--wd-fs-ui); border-bottom: 1px solid var(--wd-border-soft); }
.wd-shortcut-help-row kbd { flex: none; min-width: 124px; font: inherit; font-size: var(--wd-fs-pane); color: var(--wd-text2); background: var(--wd-bg2); border-radius: var(--wd-r-xs); padding: var(--wd-s-1) var(--wd-s-2); }
.wd-shortcut-help-row > span { flex: 1; min-width: 0; }
.wd-shortcut-help-col-t { margin-top: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-1) var(--wd-s-1); font-size: var(--wd-fs-caption); font-weight: 600; color: var(--wd-text2); }
.wd-shortcut-help-col-t.is-taken { margin-top: var(--wd-s-3); }
.wd-shortcut-help-row.is-taken, .wd-shortcut-help-row.is-taken kbd { color: var(--wd-text3); }
.wd-shortcut-help-row.is-taken kbd { text-decoration: line-through; }
.wd-node-children { margin-left: var(--wd-s-4); }

.wd-mat-row { position: relative; }
/* 行内操作：悬停 / 键盘聚焦时出现在行右侧，三类材料统一为「阅读 / 插入 / 解除」。 */
.wd-mat-rowacts { position: absolute; top: 4px; right: 4px; display: flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1); border-radius: var(--wd-r-sm); background: var(--wd-bg); box-shadow: 0 0 0 1px var(--wd-border-soft); opacity: 0; transition: var(--wd-t); }
.wd-mat-row:hover .wd-mat-rowacts, .wd-mat-row:focus-within .wd-mat-rowacts { opacity: 1; }
.wd-mat-rowacts .wd-iconbtn { width: 22px; height: 22px; }
.wd-li-link { flex: none; margin-top: var(--wd-s-1); width: 22px; height: 22px; opacity: 0; transition: var(--wd-t); }
.wd-listitem:hover .wd-li-link, .wd-listitem:focus-within .wd-li-link, .wd-org-row:hover .wd-li-link, .wd-org-row:focus-within .wd-li-link, .wd-li-link:focus, .wd-li-link.linked { opacity: .9; }
.wd-org-pool .wd-li-link { opacity: .68; }
.wd-org-pool .wd-li-link:hover, .wd-org-pool .wd-li-link:focus-visible, .wd-org-pool .wd-li-link.linked { opacity: 1; }
.wd-li-link:hover { color: var(--wd-accent); background: var(--wd-hover); }
.wd-li-link.linked { color: var(--wd-accent); }
/* ① 卡片 hover 出现的整理按钮（收件箱 = ✓ 标为已整理；已整理 = ↺ 移回收件箱）；行内不再挂收件箱状态点（状态由栏头分段页签表达） */
.wd-li-done { flex: none; margin-top: var(--wd-s-1); width: 22px; height: 22px; opacity: 0; transition: var(--wd-t); }
.wd-listitem:hover .wd-li-done, .wd-listitem:focus-within .wd-li-done { opacity: .9; }
.wd-li-done:hover { color: var(--wd-accent); background: var(--wd-hover); }
.wd-note-open { flex: none; margin-top: var(--wd-s-1); width: 22px; height: 22px; opacity: 0; pointer-events: none; transition: var(--wd-t); }
.wd-listitem:hover .wd-note-open, .wd-listitem:focus-within .wd-note-open, .wd-listitem.active .wd-note-open, .wd-org-row:hover .wd-note-open, .wd-org-row:focus-within .wd-note-open, .wd-org-row.active .wd-note-open, .wd-note-open:focus-visible { opacity: .9; pointer-events: auto; }
.wd-note-open:hover, .wd-note-open:focus-visible { color: var(--wd-accent); background: var(--wd-hover); }
/* ② 右栏卡片左侧的 6 点拖拽把手（静态可见，悬停加深） */
.wd-drag-handle { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 20px; margin: 0 0 0 calc(-1 * var(--wd-s-1)); color: var(--wd-text3); opacity: .4; cursor: grab; transition: var(--wd-t); }
.wd-org-row:hover .wd-drag-handle { opacity: .9; }
.wd-org-row.dragging .wd-drag-handle { cursor: grabbing; color: var(--wd-accent); opacity: 1; }
.wd-split { flex: none; width: 6px; margin-left: calc(-1 * var(--wd-s-1)); margin-right: calc(-1 * var(--wd-s-1)); position: relative; z-index: 6; cursor: col-resize; touch-action: none; }
/* 可拖栏缝统一视觉（四步骤 .wd-split / 助手工作台 .wd-aw-st-split / 覆盖层助手 .wd-aw-resize）：
   整高 2px 强调线，默认透明，悬停 / 键盘聚焦 / 拖动中（.is-resizing）显现；不得在骑上边界把手时隐藏 */
.wd-split::after, .wd-aw-st-split::after, .wd-aw-resize::after { content: ''; position: absolute; top: 0; bottom: 0; width: 2px; background: var(--wd-accent); opacity: 0; transition: opacity var(--wd-dur) var(--wd-ease); pointer-events: none; }
.wd-split::after { left: 2px; }
.wd-aw-st-split::after { left: 50%; transform: translateX(-50%); }
.wd-aw-resize::after { left: 4px; }
.wd-split:hover::after, .wd-split:focus-visible::after, .wd-split.is-resizing::after,
.wd-aw-st-split:hover::after, .wd-aw-st-split:focus-visible::after, .wd-aw-st-split.is-resizing::after,
.wd-aw-resize:hover::after, .wd-aw-resize:focus-visible::after, .wd-aw-resize.is-resizing::after { opacity: .55; }
body.wd-col-resizing { cursor: col-resize; user-select: none; -webkit-user-select: none; }
body.wd-col-resizing iframe, body.wd-col-resizing textarea { pointer-events: none; }
.wd-editor-split { flex: 1; min-height: 0; display: flex; gap: var(--wd-s-3); }
.wd-editor-main { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: var(--wd-s-2); }
/* 段落板头部：单行不换行（标题 + 计数 + 两个按钮在 244px 内容宽度内放得下）。 */
/* 段落板因纸面预算降级为正文上方的段落条（19i 的 sbBarFit 写 data-sb-bar）：卡片列 / 窄轨收起，段落条显示 */

/* 段落卡默认折叠：只露主旨 + 正文对应 + 材料数 */
/* 段落轨（写作态，132px）：每张卡一行——序号 + 状态点 + 主旨首行 */
.wd-editor-wrap { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.wd-editor-empty { flex: 1; display: flex; align-items: center; justify-content: center; color: var(--wd-text3); font-size: var(--wd-fs-ui); padding: var(--wd-s-8); text-align: center; }
/* 批次 12：中栏编辑器直接是通高纸面（与左右栏等高），去掉上方留白让编辑区更高 */
.wd-editor { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 0; gap: 0; background: var(--wd-bg); }
.wd-chapter-head { flex: none; display: flex; align-items: center; gap: var(--wd-s-2); width: 100%; max-width: calc(var(--wd-paper-max) + 28px); margin: 0 auto; box-sizing: border-box; padding: var(--wd-s-3) var(--wd-s-4) var(--wd-s-2); }
.wd-chapter-head-actions { justify-content: flex-end; }
/* 章节标题在编辑框内部顶部（与正文一起滚动）；章节页 / 全文页共用同一款编辑框 */
.wd-chapter-title-editor { flex: none; width: 100%; box-sizing: border-box; margin: 0; padding: var(--wd-s-2) 0 var(--wd-s-4); border: 0; border-bottom: 1px solid var(--wd-border-soft); border-radius: 0; background: transparent; color: var(--wd-text); font-family: var(--wd-font-body); font-size: var(--wd-fs-h2); font-weight: 650; line-height: 1.4; letter-spacing: .2px; outline: none; }
.wd-chapter-title-editor:hover { background: var(--wd-hover); }
.wd-chapter-title-editor:focus { border-bottom-color: var(--wd-accent); background: var(--wd-bg); box-shadow: inset 0 -2px 0 var(--wd-accent-soft); }
.wd-chapter-title-editor::placeholder { color: var(--wd-text3); }
/* 章节大纲题目框：位于左栏顶部，默认项目名称，独立于 project.name */
/* 文章标题（= 项目名称）已改到顶栏与 ④ 纸面：大纲左栏不再放题目 / 副标题输入框 */
.wd-chapter-title { flex: 1; min-width: 0; font-size: var(--wd-fs-stat); font-weight: 600; border: 1px solid transparent; border-radius: var(--wd-r-sm); padding: var(--wd-s-1) var(--wd-s-2); background: transparent; color: var(--wd-text); outline: none; }
.wd-chapter-title:hover { background: var(--wd-hover); }
.wd-chapter-title:focus { border-color: var(--wd-accent); background: var(--wd-bg); }
.wd-reqrow { flex: none; display: flex; gap: var(--wd-s-2); align-items: flex-start; }
.wd-reqrow .wd-req { flex: 1; min-width: 0; min-height: 34px; max-height: 120px; font-size: var(--wd-fs-ui); padding: var(--wd-s-2) var(--wd-s-2); }
.wd-target { flex: none; display: flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text2); padding-top: var(--wd-s-1); }
/* 写作要求继承提示（设计稿 §8.2）：本节没写要求时显示上级要求，输入即覆盖 */
.wd-req-inherit { flex: none; margin-top: var(--wd-s-1); font-size: var(--wd-fs-pane); line-height: 1.5; padding-left: var(--wd-s-2); border-left: 2px solid var(--wd-border); }
.wd-target .wd-input { width: 68px; height: var(--wd-ctl-h-sm); text-align: right; padding: 0 var(--wd-s-2); }
.wd-chips { flex: none; display: flex; flex-wrap: wrap; gap: var(--wd-s-2); align-items: center; }
.wd-chip { display: inline-flex; align-items: center; gap: var(--wd-s-1); height: 24px; padding: 0 var(--wd-s-2); border-radius: 999px; border: 1px solid var(--wd-border); background: var(--wd-bg); color: var(--wd-text2); font-size: var(--wd-fs-pane); cursor: pointer; transition: var(--wd-t); }
.wd-chip:hover { border-color: var(--wd-accent); color: var(--wd-accent); }
.wd-chip.on { border-color: var(--wd-accent); background: var(--wd-accent-soft); color: var(--wd-accent); }
.wd-chip.plain { cursor: default; }
.wd-chip.plain:hover { border-color: var(--wd-border); color: var(--wd-text2); }
/* 纸面：白底 + 1px 细边 + 极轻阴影，与两侧浅灰侧栏分出层级；宽度上限由 --wd-paper-max 控制，超出居中留白。 */
.wd-draft-wrap { position: relative; flex: 1; min-height: 120px; width: 100%; max-width: var(--wd-paper-max); margin: 0 auto; display: flex; flex-direction: column; border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-md); overflow: hidden; background: var(--wd-bg); box-shadow: var(--wd-shadow-paper); }
/* 选中文字浮动工具条：跟着选区走，不占正文上方的高度。 */
.wd-selbar { position: fixed; z-index: var(--wd-z-selbar); display: flex; align-items: center; gap: var(--wd-s-1); padding: var(--wd-s-1) var(--wd-s-1); background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-pop); }
.wd-selbar .wd-btn { white-space: nowrap; }
.wd-selbar-count { padding: 0 var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; }
.wd-selbar.prompt { padding: var(--wd-s-1) var(--wd-s-2); }
.wd-selbar.prompt > svg { flex: none; margin-left: var(--wd-s-1); color: var(--wd-text3); }
.wd-selbar-input { width: 320px; max-width: 46vw; height: 28px; font-size: var(--wd-fs-pane); }
/* 章节头 ✦ AI 浮层：模型 + 要求 + 生成 / 续写，点完即收。 */
.wd-aipop { position: fixed; z-index: var(--wd-z-selbar); width: 368px; max-width: 92vw; display: flex; flex-direction: column; gap: var(--wd-s-2); padding: var(--wd-s-3); background: var(--wd-panel); border: 1px solid var(--wd-border); border-radius: var(--wd-r-md); box-shadow: var(--wd-shadow-pop); }
.wd-aipop-row { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-aipop-row .wd-select { flex: 1; min-width: 0; max-width: none; width: auto; }
.wd-aipop-label { flex: none; font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-aipop .wd-input { width: 100%; height: 30px; font-size: var(--wd-fs-ui); }
.wd-aipop-actions { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-aipop-title { font-size: var(--wd-fs-pane); font-weight: 600; color: var(--wd-text2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-aipop-context { font-size: var(--wd-fs-micro); color: var(--wd-text2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-1) var(--wd-s-2); background: var(--wd-hover); }
.wd-aipop-context > summary { cursor: pointer; color: var(--wd-text2); line-height: 1.5; }
.wd-aipop-context-list { margin-top: var(--wd-s-1); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-aipop-context-line { line-height: 1.5; color: var(--wd-text2); }
.wd-aipop-context-note { margin-top: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); line-height: 1.5; }
.wd-aipop-hint { font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.5; }
.wd-aipop.wd-draftcard, .wd-aipop.wd-auditcard { width: 460px; max-width: 92vw; max-height: calc(100vh - 16px); overflow-y: auto; gap: var(--wd-s-3); padding: var(--wd-s-4); box-shadow: var(--wd-shadow-pop-soft); }
.wd-dc-head { display: flex; align-items: flex-start; gap: var(--wd-s-3); min-width: 0; }
.wd-dc-titles { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-dc-head .wd-aipop-title { flex: none; margin: 0; font-size: var(--wd-fs-title); font-weight: 600; color: var(--wd-text); line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-dc-sub { font-size: var(--wd-fs-caption); color: var(--wd-text3); line-height: 1.4; }
.wd-dc-model, .wd-ac-model { flex: none; max-width: 190px; height: var(--wd-ctl-h-sm); font-size: var(--wd-fs-caption); padding: 0 var(--wd-s-2); }
.wd-dc-mats { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); padding: var(--wd-s-2) var(--wd-s-3); }
.wd-dc-mats-sum { list-style: none; cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); }
.wd-dc-mats-sum::-webkit-details-marker { display: none; }
.wd-dc-chips { display: flex; flex-wrap: wrap; align-items: center; gap: var(--wd-s-2); }
.wd-dc-chip { display: inline-flex; align-items: center; height: 20px; padding: 0 var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: 999px; background: var(--wd-bg); color: var(--wd-text2); font: inherit; font-size: var(--wd-fs-micro); line-height: 1; white-space: nowrap; }
.wd-dc-chip.is-ok { color: var(--wd-ok); border-color: var(--wd-ok-soft); background: var(--wd-ok-soft); }
.wd-dc-chip.is-gap { color: var(--wd-accent); border-color: var(--wd-accent-ring); background: var(--wd-accent-soft); cursor: pointer; }
.wd-dc-chip.is-gap:hover { border-color: var(--wd-accent); }
.wd-dc-chip.is-warn { color: var(--wd-warn); border-color: var(--wd-warn-soft); background: var(--wd-warn-soft); }
.wd-dc-mats-more { flex: none; display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-dc-mats-more svg { transition: transform var(--wd-dur) var(--wd-ease); }
.wd-dc-mats[open] .wd-dc-mats-more svg { transform: rotate(180deg); }
.wd-dc-mats-list { margin-top: var(--wd-s-2); padding: var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-xs); background: var(--wd-bg); display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-dc-field { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-dc-labelrow { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2); }
.wd-dc-label { font-size: var(--wd-fs-pane); font-weight: 500; color: var(--wd-text); line-height: 1.3; }
.wd-dc-opt { font-size: var(--wd-fs-micro); color: var(--wd-text3); white-space: nowrap; }
.wd-aipop .wd-dc-outline, .wd-aipop .wd-dc-req { width: 100%; height: auto; padding: var(--wd-s-2) var(--wd-s-3); line-height: 1.6; resize: vertical; font-family: var(--wd-font-ui); font-size: var(--wd-fs-ui); background: var(--wd-bg); }
.wd-aipop .wd-dc-outline { min-height: 76px; }
.wd-aipop .wd-dc-req { min-height: 58px; }
.wd-dc-constraints { display: flex; align-items: center; justify-content: space-between; gap: var(--wd-s-2) var(--wd-s-3); flex-wrap: wrap; padding-top: var(--wd-s-1); }
.wd-dc-length-group { display: flex; align-items: center; gap: var(--wd-s-2); min-width: 0; flex-wrap: wrap; }
.wd-dc-length-group > .wd-dc-label { white-space: nowrap; }
.wd-dc-length { flex: none; max-width: 170px; height: var(--wd-ctl-h-sm); font-size: var(--wd-fs-caption); padding: 0 var(--wd-s-2); }
.wd-dc-length-customwrap { display: inline-flex; align-items: center; gap: var(--wd-s-1); }
.wd-dc-length-customwrap[hidden] { display: none; }
.wd-aipop .wd-dc-length-num { width: 72px; height: var(--wd-ctl-h-sm); padding: 0 var(--wd-s-2); font-size: var(--wd-fs-caption); text-align: right; }
.wd-dc-unit { font-size: var(--wd-fs-caption); color: var(--wd-text3); }
.wd-dc-cite { display: inline-flex; align-items: center; gap: var(--wd-s-2); font-size: var(--wd-fs-caption); color: var(--wd-text2); cursor: pointer; user-select: none; line-height: 1.4; }
.wd-dc-cite input { margin: 0; accent-color: var(--wd-accent); }
.wd-dc-actions { margin-top: 0; padding-top: var(--wd-s-3); border-top: 1px solid var(--wd-border-soft); }
.wd-dc-actions .wd-btn { height: var(--wd-ctl-h); padding: 0 var(--wd-s-3); }
.wd-dc-foot { font-size: var(--wd-fs-micro); color: var(--wd-text3); line-height: 1.5; }
/* ④ AI 审读前确认卡：与起草卡共用壳；展示范围、6 类检查与只读说明，确认后再开始 */
.wd-ac-scope { display: flex; flex-direction: column; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-ac-scope-note { font-size: var(--wd-fs-micro); color: var(--wd-text3); line-height: 1.5; }
.wd-ac-checks { display: grid; grid-template-columns: 1fr 1fr; gap: var(--wd-s-2) var(--wd-s-3); padding: var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-ac-check { display: flex; align-items: flex-start; gap: var(--wd-s-2); min-width: 0; }
.wd-ac-dot { flex: none; width: 6px; height: 6px; margin-top: var(--wd-s-2); border-radius: 50%; background: var(--wd-accent); opacity: .6; }
.wd-ac-check-label { font-size: var(--wd-fs-pane); color: var(--wd-text); line-height: 1.4; }
.wd-ac-check-desc { font-size: var(--wd-fs-micro); color: var(--wd-text3); line-height: 1.45; }
.wd-ac-note { font-size: var(--wd-fs-micro); color: var(--wd-text2); line-height: 1.6; padding: 0 var(--wd-s-1); }
.wd-ac-start { min-width: 112px; }
@media (max-width: 480px) {
  .wd-ac-checks { grid-template-columns: 1fr; }
  .wd-dc-model, .wd-ac-model { max-width: 150px; }
}
/* 本节 AI 检查（只读审稿弹窗） */
.wd-audit { display: flex; flex-direction: column; gap: var(--wd-s-2); min-height: 120px; }
.wd-audit-loading { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-5) var(--wd-s-1); color: var(--wd-text2); }
.wd-audit-err { color: var(--wd-error); white-space: pre-wrap; line-height: 1.6; }
.wd-audit-meta { font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.6; }
.wd-audit-list { display: flex; flex-direction: column; gap: var(--wd-s-2); }
.wd-audit-item { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-2) var(--wd-s-3); display: flex; flex-direction: column; gap: var(--wd-s-1); background: var(--wd-panel); }
.wd-audit-item-head { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-audit-idx { font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-audit-quote { font-size: var(--wd-fs-ui); line-height: 1.65; color: var(--wd-text); border-left: 2px solid var(--wd-accent); padding-left: var(--wd-s-2); white-space: pre-wrap; word-break: break-word; }
.wd-audit-problem { font-size: var(--wd-fs-pane); color: var(--wd-text); line-height: 1.6; }
.wd-audit-suggestion { font-size: var(--wd-fs-pane); color: var(--wd-text2); line-height: 1.6; }
.wd-audit-actions { display: flex; align-items: center; gap: var(--wd-s-2); justify-content: flex-end; margin-top: var(--wd-s-1); }
.wd-draft { position: relative; z-index: 1; flex: 1; min-height: 0; width: 100%; border: none; outline: none; resize: none; overflow-y: auto; padding: var(--wd-s-4) var(--wd-s-12); font: inherit; font-family: var(--wd-font-body); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); background: transparent; color: var(--wd-text); }
/* 镜像层：与正文逐字对齐的装饰层（引用胶囊 / 段落槽标记 / 段落高亮），垫在 textarea 下面，不接收点击。 */
.wd-paper-mirror { position: absolute; top: 0; left: 0; right: 0; bottom: 0; z-index: 0; overflow: hidden; pointer-events: none; color: transparent; white-space: pre-wrap; overflow-wrap: break-word; overflow: hidden; padding: var(--wd-s-4) var(--wd-s-12); font-family: var(--wd-font-body); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); }
.wd-bd-cite { background: var(--wd-accent-soft); border-radius: var(--wd-r-xs); box-shadow: 0 0 0 1px color-mix(in srgb, var(--wd-accent) 16%, transparent); }
.wd-bd-comment { background: var(--wd-comment-soft); border-radius: var(--wd-r-xs); box-shadow: 0 0 0 1px var(--wd-comment-ring); color: transparent; }
.wd-bd-para.hl { background: var(--wd-accent-soft); border-radius: var(--wd-r-xs); }
.wd-gutter-dot { position: absolute; left: 13px; width: 11px; height: 11px; padding: 0; border-radius: 50%; border: 1.5px solid var(--wd-state-empty); background: transparent; pointer-events: auto; cursor: pointer; transition: var(--wd-t); }
.wd-gutter-dot.on { background: var(--wd-accent); border-color: var(--wd-accent); }
.wd-gutter-dot.done { background: var(--wd-state-done); border-color: var(--wd-state-done); }
.wd-gutter-dot:hover { transform: scale(1.35); }
.wd-draft::placeholder { color: var(--wd-text3); }
.wd-editor-foot { flex: none; display: flex; align-items: center; gap: var(--wd-s-3); padding: var(--wd-s-1) var(--wd-s-4) var(--wd-s-3); font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-editor-foot .grow { flex: 1; }
.wd-draft-progress { flex: none; width: 72px; height: 4px; border-radius: 999px; background: var(--wd-bg3); overflow: hidden; }
.wd-draft-progress > i { display: block; height: 100%; border-radius: 999px; background: var(--wd-accent); }
.wd-issue-link { cursor: pointer; color: var(--wd-warn); }
.wd-issue-link:hover { text-decoration: underline; }
.wd-plan-ai-btn, .wd-plan-audit-btn { flex: none; }
.wd-plan-ai-btn { color: var(--wd-accent); }
.wd-plan-ai-btn:hover { background: var(--wd-accent-soft); }
.wd-plan-ai { gap: var(--wd-s-3); }
.wd-plan-ai-existing { border: 1px dashed var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-2) var(--wd-s-3); background: var(--wd-panel2, var(--wd-panel)); }
.wd-plan-ai-existing-h { font-size: var(--wd-fs-micro); color: var(--wd-text3); margin-bottom: var(--wd-s-1); }
.wd-plan-ai-existing-b { font-size: var(--wd-fs-pane); line-height: 1.65; color: var(--wd-text2); white-space: pre-wrap; word-break: break-word; }
.wd-plan-ai-textarea { width: 100%; min-height: 180px; resize: vertical; line-height: 1.7; font-family: var(--wd-font-body); }
.wd-plan-ai-preview-head { display: flex; align-items: center; gap: var(--wd-s-2); }
.wd-plan-ai-words { font-variant-numeric: tabular-nums; }
.wd-plan-ai-actions { display: flex; flex-wrap: wrap; gap: var(--wd-s-2); justify-content: flex-end; }
.wd-plan-ai-context { margin-top: var(--wd-s-1); }
.wd-outline-audit-where { font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-outline-audit-note { font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-node-row.is-ai-flash { animation: wdAiFlash 1.8s ease-out; }
@keyframes wdAiFlash { 0% { background: var(--wd-accent-soft); } 100% { background: transparent; } }
.wd-ms-filters { display: flex; flex-wrap: wrap; gap: var(--wd-s-1); margin: var(--wd-s-1) 0 var(--wd-s-1); }
.wd-ms-filter { display: inline-flex; align-items: center; gap: var(--wd-s-1); border: 1px solid var(--wd-border-soft); background: var(--wd-panel); color: var(--wd-text2); border-radius: 999px; padding: var(--wd-s-1) var(--wd-s-2); font-size: var(--wd-fs-pane); cursor: pointer; }
.wd-ms-filter:hover { border-color: var(--wd-accent); color: var(--wd-text); }
.wd-ms-filter.on { background: var(--wd-accent-soft); border-color: var(--wd-accent); color: var(--wd-accent); font-weight: 600; }
.wd-ms-filter-n { font-size: var(--wd-fs-micro); opacity: .85; font-variant-numeric: tabular-nums; }
.wd-ms-warn { font-size: var(--wd-fs-pane); line-height: 1.6; color: var(--wd-warn); }
.wd-ms-relquote { border-left-color: var(--wd-border); color: var(--wd-text2); }
.wd-link-sug-list { display: flex; flex-direction: column; gap: var(--wd-s-2); margin-top: var(--wd-s-1); }
.wd-link-sug-item { display: flex; align-items: flex-start; gap: var(--wd-s-3); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); padding: var(--wd-s-2) var(--wd-s-3); background: var(--wd-panel); cursor: pointer; }
.wd-link-sug-item:hover { border-color: var(--wd-accent); }
.wd-link-sug-item input[type="checkbox"] { margin-top: var(--wd-s-1); accent-color: var(--wd-accent); flex: none; }
.wd-link-sug-body { min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-link-sug-title { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); line-height: 1.5; }
.wd-link-sug-path { font-weight: 400; font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-link-sug-reason { font-size: var(--wd-fs-pane); color: var(--wd-text2); line-height: 1.6; }


/* P2 AI 辅助：设置页 / 批量归类 / 笔记要点 / 批注选择与阅读小结 */
.wd-ai-classify-btn { color: var(--wd-accent); }
.wd-ai-classify-btn:hover { background: var(--wd-accent-soft); }
.wd-anno-row.is-selecting { gap: var(--wd-s-2); }
.wd-anno-row.is-selecting .wd-anno-cb, .wd-anno-cb { flex: none; width: 14px; height: 14px; margin: 0 var(--wd-s-1) 0 0; accent-color: var(--wd-accent); cursor: pointer; }
.wd-anno-row.selected { background: var(--wd-accent-soft); }
.wd-anno-batch-bar { display: flex; align-items: center; gap: var(--wd-s-2); flex-wrap: wrap; }
.wd-anno-batch-count { font-size: var(--wd-fs-pane); color: var(--wd-text2); white-space: nowrap; }
.wd-classify-list { display: flex; flex-direction: column; gap: var(--wd-s-3); }
.wd-classify-group { border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); overflow: hidden; background: var(--wd-panel); }
.wd-classify-group-head { display: flex; align-items: center; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); background: var(--wd-panel2, var(--wd-panel)); border-bottom: 1px solid var(--wd-border-soft); }
.wd-classify-group-head input[type="checkbox"], .wd-classify-row input[type="checkbox"] { flex: none; accent-color: var(--wd-accent); cursor: pointer; }
.wd-classify-chapter { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); }
.wd-classify-path { font-size: var(--wd-fs-micro); color: var(--wd-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-classify-group-head .wd-mat-count { margin-left: auto; flex: none; }
.wd-classify-group-items { display: flex; flex-direction: column; }
.wd-classify-row { display: flex; align-items: flex-start; gap: var(--wd-s-2); padding: var(--wd-s-2) var(--wd-s-3); border-bottom: 1px dashed var(--wd-border-soft); }
.wd-classify-row:last-child { border-bottom: none; }
.wd-classify-row.is-checked { background: color-mix(in srgb, var(--wd-accent-soft) 45%, transparent); }
.wd-classify-row input[type="checkbox"] { margin-top: var(--wd-s-1); }
.wd-classify-row-body { min-width: 0; display: flex; flex-direction: column; gap: var(--wd-s-1); }
.wd-classify-title { font-size: var(--wd-fs-ui); font-weight: 600; color: var(--wd-text); line-height: 1.5; }
.wd-classify-preview { font-size: var(--wd-fs-pane); color: var(--wd-text2); line-height: 1.6; word-break: break-word; }
.wd-classify-reason { display: flex; align-items: flex-start; gap: var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text3); line-height: 1.55; }
.wd-classify-reason .wd-ic { flex: none; margin-top: var(--wd-s-1); color: var(--wd-accent); }
.wd-classify-retry-row { display: flex; justify-content: flex-start; margin-top: var(--wd-s-1); }
.wd-note-keypoints { flex: none; margin-bottom: var(--wd-s-2); padding: var(--wd-s-1) var(--wd-s-2); border: 1px solid var(--wd-border-soft); border-radius: var(--wd-r-sm); background: var(--wd-bg1); }
.wd-note-keypoints-head { display: flex; align-items: center; gap: var(--wd-s-2); min-height: 20px; cursor: pointer; list-style: none; user-select: none; }
.wd-note-keypoints-head::-webkit-details-marker { display: none; }
.wd-note-keypoints-head::after { content: ''; flex: none; width: 5px; height: 5px; margin: 0 var(--wd-s-1) var(--wd-s-1) 0; border-right: 1.5px solid var(--wd-text3); border-bottom: 1.5px solid var(--wd-text3); transform: rotate(45deg); transition: var(--wd-t); }
.wd-note-keypoints[open] .wd-note-keypoints-head::after { transform: rotate(-135deg); margin-bottom: calc(-1 * var(--wd-s-1)); }
.wd-note-keypoints-tag { display: inline-flex; align-items: center; gap: var(--wd-s-1); font-size: var(--wd-fs-micro); font-weight: 600; letter-spacing: .02em; color: var(--wd-accent); }
.wd-note-keypoints-tag .wd-ic { width: 11px; height: 11px; }
.wd-note-keypoints-stale { font-size: var(--wd-fs-micro); color: var(--wd-warn); }
.wd-note-keypoints-preview { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--wd-fs-pane); color: var(--wd-text3); }
.wd-note-keypoints-body { margin-top: var(--wd-s-1); padding-top: var(--wd-s-1); border-top: 1px dashed var(--wd-border-soft); }
.wd-note-keypoints-list { margin: 0; padding-left: var(--wd-s-5); display: flex; flex-direction: column; gap: var(--wd-s-1); font-size: var(--wd-fs-ui); line-height: 1.65; color: var(--wd-text2); }
.wd-note-keypoints-acts { display: flex; align-items: center; justify-content: flex-end; gap: var(--wd-s-2); margin-top: var(--wd-s-1); }
.wd-note-keypoints-time { margin-right: auto; font-size: var(--wd-fs-micro); color: var(--wd-text3); }
.wd-note-keypoints-refresh { height: 22px; padding: 0 var(--wd-s-1); font-size: var(--wd-fs-pane); color: var(--wd-text2); }
.wd-reading { gap: var(--wd-s-2); }
.wd-reading-title { width: 100%; font-weight: 600; }
.wd-reading-textarea { width: 100%; min-height: 210px; resize: vertical; line-height: 1.75; font-family: var(--wd-font-body); }
.wd-reading-hint { line-height: 1.65; }
.wd-batch-host .wd-batch-bar { border-top: 1px solid var(--wd-border-soft); }
/* —— A2 保存状态点：文字默认弱化，只有保存中 / 失败才上色 —— */
.wd-savedot-txt { color: var(--wd-text3); }
.wd-savedot.saving .wd-savedot-txt { color: var(--wd-warn); }
.wd-savedot.err .wd-savedot-txt { color: var(--wd-error); }
.wd-editor-foot .wd-savedot { flex: none; }
/* 顶栏（① 素材）里的保存状态只留圆点：时间在悬停提示里，保存中 / 失败时才出文字，避免挤掉文章标题 */
.wd-topbar .wd-savedot.compact .wd-savedot-txt { display: none; }
.wd-topbar .wd-savedot.compact.saving .wd-savedot-txt, .wd-topbar .wd-savedot.compact.err .wd-savedot-txt { display: inline; }

/* —— A12 专注模式增强：顶栏退场（不再留下整条空位），侧栏轨道淡出；底部浮条占位不压正文 —— */
.wd-app.is-focus .wd-topbar { display: none; }
.wd-app.is-focus .wd-center { padding-top: calc(var(--dsh-frame-top-clearance, 0px) + var(--wd-s-2)); padding-bottom: var(--wd-s-12); }

/* —— P4 外观 · 纸色（批次 8）：8 种纸色，每种同时定义 纸面 / 侧栏浅底 / 画布 三级底色 + 正文字体。
 * 选择器 .wd-app[data-paper=…] 排在深色作用域之后（优先级相同、后者胜），深色纸色（ink / nightblue）能覆盖灯下墨令牌。 —— */
.wd-app[data-paper="xuan"] {
  --wd-canvas: #E9E3D6; --wd-bg: #FCFAF4; --wd-bg1: #F5F1E6; --wd-bg2: #EDE7D9; --wd-bg3: #E2DAC9;
  --wd-state-empty: #C6BEAE;
  --wd-font-body: "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "SimSun", serif;
}
.wd-app[data-paper="warm"] {
  --wd-canvas: #E3D8BF; --wd-bg: #FAF3E3; --wd-bg1: #F2E9D4; --wd-bg2: #E9DEC5; --wd-bg3: #DDD0B3;
  --wd-state-empty: #C9BDA2;
}
.wd-app[data-paper="ivory"] {
  --wd-canvas: #E6E8E3; --wd-bg: #FDFDFB; --wd-bg1: #F4F5F2; --wd-bg2: #EBEDE8; --wd-bg3: #DFE2DC;
  --wd-state-empty: #C4C9C2;
}
.wd-app[data-paper="bamboo"] {
  --wd-canvas: #D8E2DA; --wd-bg: #F3F7F2; --wd-bg1: #E8EFE8; --wd-bg2: #DFE8E0; --wd-bg3: #D1DCD3;
  --wd-text: #232A24; --wd-text2: #4F5A52; --wd-text3: #6B756D;
  --wd-border: rgba(30, 45, 34, .14); --wd-border-soft: rgba(30, 45, 34, .08); --wd-hover: rgba(30, 45, 34, .05);
  --wd-state-empty: #BCCABF;
  --wd-font-body: "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "SimSun", serif;
}
.wd-app[data-paper="lotus"] {
  --wd-canvas: #E5D5CE; --wd-bg: #FBF4F1; --wd-bg1: #F2E7E2; --wd-bg2: #EADDD7; --wd-bg3: #DECEC7;
  --wd-text: #2B2321; --wd-text2: #5D514D; --wd-text3: #786C67;
  --wd-border: rgba(45, 30, 26, .14); --wd-border-soft: rgba(45, 30, 26, .08); --wd-hover: rgba(45, 30, 26, .05);
  --wd-state-empty: #D2C1BA;
  --wd-font-body: "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "SimSun", serif;
}
.wd-app[data-paper="gujuan"] {
  --wd-canvas: #DACBAA; --wd-bg: #F6EFDD; --wd-bg1: #ECE1C7; --wd-bg2: #E4D7BB; --wd-bg3: #D6C7A6;
  --wd-text: #2E2718; --wd-text2: #5E5440; --wd-text3: #7A705A;
  --wd-border: rgba(52, 42, 22, .16); --wd-border-soft: rgba(52, 42, 22, .09); --wd-hover: rgba(52, 42, 22, .05);
  --wd-state-empty: #C6B693;
  --wd-font-body: "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "SimSun", serif;
}
.wd-app[data-paper="ink"] {
  --wd-canvas: #171614; --wd-bg: #24221F; --wd-bg1: #1E1D1A; --wd-bg2: #2C2A26; --wd-bg3: #36332E;
  --wd-panel: #24221F;
  --wd-border: rgba(236, 232, 225, .14); --wd-border-soft: rgba(236, 232, 225, .08);
  --wd-text: #ECE8E1; --wd-text2: #B4AEA4; --wd-text3: #918B81; --wd-hover: rgba(236, 232, 225, .07);
  --wd-state-empty: #4A4741;
  --wd-font-body: "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "SimSun", serif;
}
.wd-app[data-paper="nightblue"] {
  --wd-canvas: #171C22; --wd-bg: #1F252D; --wd-bg1: #1A2027; --wd-bg2: #262E38; --wd-bg3: #2E3844;
  --wd-panel: #1F252D;
  --wd-border: rgba(214, 226, 240, .14); --wd-border-soft: rgba(214, 226, 240, .08);
  --wd-text: #E6EAF0; --wd-text2: #AEB7C2; --wd-text3: #87919D; --wd-hover: rgba(214, 226, 240, .07);
  --wd-state-empty: #434B55;
  --wd-font-body: "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "SimSun", serif;
}

/* —— P4 外观 · 正文首行缩进 2 字符（只影响 ③ 章节与 ④ 全文的纸面正文，不动 ② 规划稿与 ① 笔记） —— */
.wd-app[data-indent="1"] .wd-rich-chapter-mount .wd-rich-pm > p,
.wd-app[data-indent="1"] .wd-rich-body-editor .wd-rich-pm > p { text-indent: 2em; }
.wd-app[data-indent="1"] .wd-rich-chapter-mount .wd-rich-pm li > p,
.wd-app[data-indent="1"] .wd-rich-chapter-mount .wd-rich-pm blockquote > p,
.wd-app[data-indent="1"] .wd-rich-chapter-mount .wd-rich-pm td > p,
.wd-app[data-indent="1"] .wd-rich-chapter-mount .wd-rich-pm th > p,
.wd-app[data-indent="1"] .wd-rich-body-editor .wd-rich-pm li > p,
.wd-app[data-indent="1"] .wd-rich-body-editor .wd-rich-pm blockquote > p,
.wd-app[data-indent="1"] .wd-rich-body-editor .wd-rich-pm td > p,
.wd-app[data-indent="1"] .wd-rich-body-editor .wd-rich-pm th > p { text-indent: 0; }
/* 回退路径（textarea + 镜像层）：两者必须同步，否则镜像层错位 */
.wd-app[data-indent="1"] .wd-draft,
.wd-app[data-indent="1"] .wd-paper-mirror { text-indent: 2em; }
/* 正文两端对齐（Word 式「两端对齐」）：中文行遇到不可断开的长引用夹注会整体换行，上一行右端留出大片空白；两端对齐把行内空隙均匀展开到整行。只作用于 ③/④ 纸面正文段落，标题 / 列表 / 表格 / 规划稿不受影响 */
.wd-rich-chapter-mount .wd-rich-pm > p,
.wd-rich-body-editor .wd-rich-pm > p { text-align: justify; text-justify: inter-character; text-wrap: pretty; }
/* 中文排版精修：字偶距与可读性渲染、行首标点挤压（Chromium 123+）、段尾标点悬挂（Safari）；标题均衡换行避免孤字 */
.wd-rich-chapter-mount .wd-rich-pm,
.wd-rich-body-editor .wd-rich-pm,
.wd-plan-rich-mount .wd-rich-pm { font-kerning: normal; text-rendering: optimizeLegibility; text-spacing-trim: trim-start; hanging-punctuation: allow-end; }
.wd-rich-pm h1, .wd-rich-pm h2, .wd-rich-pm h3, .wd-rich-pm h4 { text-wrap: balance; }
/* 界面数字统一等宽（列表日期 / 字数 / 计时不跳动）；正文保持比例数字 */
.wd-app { font-variant-numeric: tabular-nums; }
.wd-rich-pm { font-variant-numeric: normal; }

/* —— P4 外观 · 纸纹微噪点：两层极淡的暖色点阵，只铺在纸面上，不挡交互 ——
   5.5：透明度压到原值一半（浅色 .055→.028 / .04→.02；深色 .05→.025 / .035→.018），长文写作时不抢正文注意力 */
.wd-app[data-grain="1"] .wd-paper,
.wd-app[data-grain="1"] .wd-body-paper { position: relative; isolation: isolate; }
.wd-app[data-grain="1"] .wd-paper::before,
.wd-app[data-grain="1"] .wd-body-paper::before {
  content: ''; position: absolute; inset: 0; z-index: -1; pointer-events: none; border-radius: inherit;
  background-image:
    radial-gradient(rgba(58, 45, 25, .028) 1px, transparent 1.3px),
    radial-gradient(rgba(58, 45, 25, .02) 1px, transparent 1.3px),
    linear-gradient(180deg, rgba(58, 45, 25, .01), transparent 140px);
  background-size: 23px 23px, 37px 37px, 100% 100%;
  background-position: 0 0, 11px 17px, 0 0;
}
[data-wd-theme="dark"] .wd-app[data-grain="1"] .wd-paper::before,
[data-wd-theme="dark"] .wd-app[data-grain="1"] .wd-body-paper::before {
  background-image:
    radial-gradient(rgba(236, 232, 225, .025) 1px, transparent 1.3px),
    radial-gradient(rgba(236, 232, 225, .018) 1px, transparent 1.3px);
}
@media (prefers-color-scheme: dark) {
  :root:not([data-wd-theme]) .wd-app[data-grain="1"] .wd-paper::before,
  :root:not([data-wd-theme]) .wd-app[data-grain="1"] .wd-body-paper::before {
    background-image:
      radial-gradient(rgba(236, 232, 225, .05) 1px, transparent 1.3px),
      radial-gradient(rgba(236, 232, 225, .035) 1px, transparent 1.3px);
  }
}
`

