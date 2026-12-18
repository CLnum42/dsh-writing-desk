/**
 * 写作台 — DSH client half.
 * Self-contained browser bundle: no runtime dependency beyond the `react` the shell provides.
 * All UI is rendered as plain DOM inside one React host element, styled with DSH theme tokens
 * (with light fallbacks so the page stays readable in any scheme).
 *
 * AUTO-GENERATED from src/shared/*.js + src/client/*.js via `node scripts/build-client.mjs`.
 * Edit the source modules under src/client/ and src/shared/ instead of this bundle.
 */
window.__ModuleLoader__.load({
  id: 'dsh-writing-desk',
  factory: require => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')

    const inject = ['slots']


/* ── shared/outline-core.js（服务端与客户端共用，勿在客户端另写一份） ── */
// 服务端与客户端共用的章节树纯函数（无依赖、无副作用）。
//   · 服务端：src/outline.js 从这里 import 并再导出，调用方不变。
//   · 客户端：scripts/build-client.mjs 把本文件去掉 export 后拼进 client.js 的同一个闭包，
//     所以这里的函数名在客户端就是闭包内的普通函数（countWords / flattenOutline / findChapter）。
// 约束：不要 import 任何模块，不要使用 DOM / Node API，不要读写全局状态。
// 改这里等于同时改服务端和客户端——这正是建这个目录的目的：同一语义只保留一份实现。

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/g

/** Count CJK characters + Latin/number word tokens, ignoring markdown noise and citation markers. */
function countWords(text) {
  if (!text) return 0
  const plain = String(text)
    .replace(/\[\[cite:[^\]]*\]\]/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~]/g, ' ')
  const cjk = (plain.match(CJK_RE) || []).length
  const latin = (plain.replace(CJK_RE, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length
  return cjk + latin
}

/** Depth-first traversal in reading order. */
function flattenOutline(nodes, depth = 0, path = []) {
  const result = []
  if (!Array.isArray(nodes)) return result
  for (const node of nodes) {
    const here = [...path, node.title]
    result.push({ node, depth, path: here })
    if (node.children?.length) {
      result.push(...flattenOutline(node.children, depth + 1, here))
    }
  }
  return result
}

/**
 * 在章节树里按 id 找节点。返回 { node, parent, siblings, index, depth }：
 * siblings 是节点所在的那一层数组，index 是节点在 siblings 里的下标，depth 是层数（顶层为 0）。
 * （index 必须用本层循环的 i；早先误用了形参默认值 -1，导致
 *   新建同级 / 上移下移 / 拖拽 / 删除都作用在错误的章节上。）
 */
function findChapter(nodes, id, parent = null, depth = 0) {
  if (!Array.isArray(nodes)) return null
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    if (node.id === id) return { node, parent, siblings: nodes, index: i, depth }
    if (node.children?.length) {
      const hit = findChapter(node.children, id, node, depth + 1)
      if (hit) return hit
    }
  }
  return null
}

/**
 * 章节草稿的轻量指纹（cyrb53，53 位结果转 36 进制字符串）。
 * 服务端与客户端共用：按章保存时，客户端把它上次同步到的草稿指纹当作 baseHash 发给服务端，
 * 服务端比对不一致就返回 409（这一章在别处被改过）。
 * 只用于冲突检测，不用于安全用途；落盘时判断「这一章要不要重写」用的是服务端自己的 sha256。
 */
function draftFingerprint(text) {
  const s = String(text ?? '')
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

    /* ───────────────────────── 常量与工具 ───────────────────────── */

    const BASE = (() => {
      try {
        return new URL('api/writing-desk/', document.baseURI).pathname.replace(/\/$/, '')
      } catch {
        return '/api/writing-desk'
      }
    })()

    const MODEL_KEY = 'wd:model'
    const MODELS_CACHE_KEY = 'wd:models'

    const ICONS = {
      plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
      close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
      trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
      up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>',
      down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
      right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
      spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>',
      merge: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="11" height="11" rx="2"/><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M8 11h4M11 8v4"/></svg>',
      note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h14v13l-4 4H5z"/><path d="M15 21v-4h4M8 9h8M8 13h5"/></svg>',
      file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>',
      image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="M5 17l4-4 3 3 3-4 4 5"/></svg>',
      book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5a2 2 0 0 1 2-2h12v16H7a2 2 0 0 0-2 2z"/><path d="M5 19a2 2 0 0 1 2-2h12"/></svg>',
      external: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/></svg>',
      folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
      history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 5v4h4"/><path d="M12 8v4l3 2"/></svg>',
      refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.6-4"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.6 4"/><path d="M20 20v-4h-4"/></svg>',
      settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/></svg>',
      download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>',
      upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V5M7 9l5-5 5 5M5 20h14"/></svg>',
      stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
      check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
      warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/></svg>',
      pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/></svg>',
      pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/></svg>',
      link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5"/></svg>',
      more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>',
      grip: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>',
      search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
      eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/></svg>',
      rows: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
      board: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="5" height="16" rx="1.2"/><rect x="9.5" y="4" width="5" height="11" rx="1.2"/><rect x="16" y="4" width="5" height="14" rx="1.2"/></svg>',
      focus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/></svg>',
      tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="7.5" r="1.4"/></svg>',
    }

    /* 样式表（STYLE_SHEET）在 01a-styles.js */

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
.wd-node-row { display: flex; align-items: center; gap: 2px; border-radius: 7px; padding: 4px 4px 4px 0; cursor: pointer; min-height: 30px; position: relative; }
.wd-node-row:hover { background: var(--wd-hover); }
.wd-node-row.active { background: var(--wd-accent-soft); box-shadow: inset 3px 0 0 var(--wd-accent); }
.wd-node-row.active .wd-node-title { color: var(--wd-accent); font-weight: 600; }
/* 拖拽手柄：悬停时出现在行首，仅作视觉提示（整行都可拖）。 */
.wd-node-grip { flex: none; width: 10px; height: 16px; margin-left: -2px; display: inline-flex; align-items: center; justify-content: center; color: var(--wd-text3); opacity: 0; pointer-events: none; transition: opacity .12s ease-out; }
.wd-node-row:hover .wd-node-grip { opacity: .7; }
.wd-node-caret { flex: none; width: 18px; height: 18px; display: inline-flex; align-items: center; justify-content: center; border: none; background: transparent; color: var(--wd-text3); cursor: pointer; padding: 0; border-radius: 4px; }
.wd-node-caret:hover { background: var(--wd-hover); }
.wd-node-caret.leaf { visibility: hidden; }
/* 标题最多两行：长标题不必靠悬停提示才看得到全。 */
.wd-node-title { flex: 1; min-width: 0; font-size: 12.5px; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.wd-node-words { flex: none; font-size: 11px; color: var(--wd-text3); margin-right: 2px; font-variant-numeric: tabular-nums; }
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
.wd-draft { position: relative; z-index: 1; flex: 1; min-height: 0; width: 100%; border: none; outline: none; resize: none; padding: 16px 24px 16px 40px; font: inherit; font-family: var(--wd-font-body); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); background: transparent; color: var(--wd-text); }
/* 镜像层：与正文逐字对齐的装饰层（引用胶囊 / 段落槽标记 / 段落高亮），垫在 textarea 下面，不接收点击。 */
.wd-paper-mirror { position: absolute; top: 0; left: 0; bottom: 0; z-index: 0; overflow: hidden; pointer-events: none; color: transparent; white-space: pre-wrap; overflow-wrap: break-word; padding: 16px 24px 16px 40px; font-family: var(--wd-font-body); font-size: var(--wd-fs-body); line-height: var(--wd-lh-body); }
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
.wd-mat-count { margin-left: auto; min-width: 18px; padding: 0 6px; height: 17px; line-height: 17px; border-radius: 9px; background: var(--wd-bg2); color: var(--wd-text3); font-size: 11px; text-align: center; }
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
.wd-lib-nav .wd-faint { font-size: 11.5px; padding-bottom: 6px; }
.wd-lib-tab { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px; border: 0; background: transparent; color: var(--wd-text2); font-size: 13px; border-bottom: 2px solid transparent; cursor: pointer; }
.wd-lib-tab:hover { color: var(--wd-text); }
.wd-lib-tab.active { color: var(--wd-accent); border-bottom-color: var(--wd-accent); font-weight: 600; }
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
.wd-root[data-narrow] .wd-draft, .wd-root[data-narrow] .wd-paper-mirror { padding-left: 32px; }
.wd-root[data-narrow] .wd-gutter-dot { left: 9px; }
.wd-root[data-narrow="2"] .wd-draft, .wd-root[data-narrow="2"] .wd-paper-mirror { padding-left: 28px; }
.wd-root[data-narrow="2"] .wd-gutter-dot { left: 7px; }

/* ── 笔记采纳与整理：色块 / 主题 / Zotero 挑选面板 ── */
/* 颜色没有固定含义：色块只做视觉区分，不带语义，也不映射主题 */
.wd-swatch { display: inline-block; flex: none; border-radius: 3px; box-shadow: inset 0 0 0 1px rgba(15, 23, 42, .16); vertical-align: -1px; }
.wd-swatch.none { background: transparent; border-radius: 50%; box-shadow: inset 0 0 0 1.5px var(--wd-border); }
.wd-topic-chip { display: inline-flex; align-items: center; height: 18px; padding: 0 7px; border-radius: 9px; background: var(--wd-accent-soft); color: var(--wd-accent); font-size: 11px; white-space: nowrap; }
.wd-topic-count { font-size: 10.5px; color: var(--wd-text3); margin-left: 3px; }
.wd-chip.half { border-style: dashed; border-color: var(--wd-accent); color: var(--wd-accent); }
.wd-topic-new { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 10px; }
.wd-topic-row { display: flex; align-items: center; gap: 6px; padding: 5px 0; border-bottom: 1px solid var(--wd-border-soft); }
.wd-topic-n { flex: none; min-width: 46px; text-align: right; font-size: 11.5px; }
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
.wd-picker-foottopics { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.wd-picker-list:focus-visible, .wd-colorpick:focus-visible, .wd-topic-pick:focus-visible, .wd-pk-row:focus-visible { outline: 2px solid var(--wd-accent); outline-offset: 1px; }

/* ── 整理视图：按主题分列的卡片墙（资料库·笔记 → 整理） ── */
.wd-lib-viewseg { margin: 0 0 6px 10px; }
.wd-lib-body.board { max-width: none; }
.wd-lib-body.board > .wd-left-col { flex: 1 1 auto; min-width: 0; max-width: none; }
.wd-lib-body.board.has-detail > .wd-left-col { flex: 1 1 0; min-width: 0; max-width: none; }
.wd-lib-body.board .wd-lib-detail { flex: 0 1 420px; min-width: 320px; }
.wd-board-host { display: flex; flex-direction: column; overflow: auto; padding: 0 10px 12px; }
.wd-board-wrap { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.wd-board-bar { flex: none; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 2px 2px 8px; font-size: 11.5px; }
.wd-board-bar .grow { flex: 1; min-width: 8px; }
.wd-board { flex: 1 1 auto; min-height: 220px; display: flex; align-items: stretch; gap: 10px; }
.wd-board-col { flex: 0 0 264px; width: 264px; max-height: 100%; display: flex; flex-direction: column; background: var(--wd-bg2); border: 1px solid var(--wd-border-soft); border-radius: 12px; }
.wd-board-col.none { background: transparent; border-style: dashed; }
.wd-board-col.drop-into { border-color: var(--wd-accent); box-shadow: 0 0 0 2px var(--wd-accent-soft); }
.wd-board-head { flex: none; display: flex; align-items: center; gap: 6px; padding: 7px 6px 6px 10px; }
.wd-board-head > input[type=checkbox] { flex: none; margin: 0; cursor: pointer; }
.wd-board-title { flex: 0 1 auto; min-width: 0; font-size: 12.5px; font-weight: 600; color: var(--wd-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-board-head .wd-mat-count { flex: none; }
.wd-board-head .grow { flex: 1; min-width: 0; }
.wd-board-cards { flex: 1 1 auto; min-height: 36px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding: 0 8px 8px; }
.wd-board-empty { flex: none; padding: 10px 10px 12px; text-align: center; font-size: 11.5px; color: var(--wd-text3); }
.wd-bcard { position: relative; flex: none; padding: 8px 9px 7px; border: 1px solid var(--wd-border-soft); border-radius: 10px; background: var(--wd-panel); cursor: grab; }
.wd-bcard:hover { border-color: var(--wd-border); }
.wd-bcard.active { border-color: var(--wd-accent); }
.wd-bcard.selected { background: var(--wd-accent-soft); border-color: var(--wd-accent); }
.wd-bcard.dragging { opacity: .45; cursor: grabbing; }
.wd-bcard.drop-before::before, .wd-bcard.drop-after::after { content: ''; position: absolute; left: 6px; right: 6px; height: 2px; border-radius: 2px; background: var(--wd-accent); pointer-events: none; }
.wd-bcard.drop-before::before { top: -4px; }
.wd-bcard.drop-after::after { bottom: -4px; }
.wd-bcard-top { display: flex; align-items: flex-start; gap: 6px; }
.wd-bcard-top > input[type=checkbox] { flex: none; margin: 2px 0 0; cursor: pointer; }
.wd-bcard-title { flex: 1; min-width: 0; padding: 0; border: 0; background: transparent; color: var(--wd-text); font: inherit; font-size: 12.5px; font-weight: 600; line-height: 1.45; text-align: left; cursor: pointer; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.wd-bcard-title:hover { color: var(--wd-accent); }
.wd-bcard-x { margin: 3px 0 0; font-size: 12px; line-height: 1.55; color: var(--wd-text2); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; cursor: pointer; }
.wd-bcard-meta { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; margin-top: 5px; font-size: 11px; color: var(--wd-text3); }
.wd-bcard-src { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-bcard-acts { position: absolute; top: 4px; right: 4px; display: flex; gap: 1px; padding: 2px; border-radius: 8px; background: var(--wd-panel); box-shadow: var(--wd-shadow-pop); opacity: 0; pointer-events: none; transition: opacity .12s; }
.wd-bcard:hover .wd-bcard-acts, .wd-bcard:focus-within .wd-bcard-acts { opacity: 1; pointer-events: auto; }
.wd-board-addcol { flex: 0 0 168px; display: flex; align-items: center; justify-content: center; gap: 6px; height: 34px; padding: 0 10px; border: 1px dashed var(--wd-border); border-radius: 10px; background: transparent; color: var(--wd-text3); font-size: 12px; cursor: pointer; }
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
.wd-bcard-why { display: flex; align-items: flex-start; gap: 4px; margin-top: 4px; font-size: 11px; line-height: 1.45; color: var(--wd-text2); }
.wd-bcard-why .wd-ic { flex: none; margin-top: 2px; color: var(--wd-accent); }
.wd-bcard-why-t { min-width: 0; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
@media (prefers-reduced-motion: reduce) { .wd-bcard-acts { transition: none; } }
`

    /* ───────────────────────── DOM 工具 ───────────────────────── */

    function appendChildren(el, children) {
      for (const c of children.flat(Infinity)) {
        if (c === null || c === undefined || c === false) continue
        el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c)
      }
    }

    function h(tag, props, ...children) {
      const el = document.createElement(tag)
      let refFn = null
      if (props) {
        for (const [k, v] of Object.entries(props)) {
          if (v === undefined || v === null || v === false) continue
          if (k === 'ref') { if (typeof v === 'function') refFn = v; continue }
          if (k === 'class') el.className = v
          else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v)
          else if (k === 'dataset') Object.assign(el.dataset, v)
          else if (k === 'html') el.innerHTML = v
          else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v)
          else if (k === 'value') el.value = v
          else if (k === 'checked') el.checked = !!v
          else if (k === 'disabled') el.disabled = !!v
          else if (k === 'title') el.title = String(v)
          else if (k === 'type') el.type = v
          else if (k === 'placeholder') el.placeholder = v
          else el.setAttribute(k, v === true ? '' : String(v))
        }
      }
      appendChildren(el, children)
      if (refFn) { try { refFn(el) } catch { /* ignore */ } }
      return el
    }

    function ic(name, size = 15) {
      const s = document.createElement('span')
      s.className = 'wd-ic'
      s.style.width = size + 'px'
      s.style.height = size + 'px'
      s.innerHTML = ICONS[name] || ''
      return s
    }

    function fmtTime(iso) {
      if (!iso) return ''
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return ''
      const p = n => String(n).padStart(2, '0')
      return `${d.getMonth() + 1}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
    }

    function fmtSize(n) {
      if (n === undefined || n === null) return ''
      if (n < 1024) return `${n} B`
      if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
      return `${(n / 1024 / 1024).toFixed(1)} MB`
    }

    /* 章节树的纯函数 countWords / flattenOutline / findChapter 来自 src/shared/outline-core.js
       （由 scripts/build-client.mjs 拼进同一个闭包），服务端用的是同一份实现。
       客户端历史沿用的短名 flatten 在这里做别名，不再另写一份。 */
    const flatten = flattenOutline

    function newChapter(title = '新章节') {
      return { id: 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), title, requirement: '', targetWords: 0, draft: '', noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [] }
    }

    /** Derived chapter state: 定稿（手动）> 接近目标（≥80%）> 草稿（>0 字）> 空白。 */
    function chapterStatus(node) {
      if (node && node.done === true) return { key: 'done', label: '定稿', cls: 'wd-badge-ok' }
      const words = countWords(node && node.draft)
      if (!words) return { key: 'empty', label: '空白', cls: '' }
      const target = Number(node && node.targetWords) || 0
      if (target && words >= target * 0.8) return { key: 'near', label: '接近目标', cls: 'wd-badge-accent' }
      return { key: 'draft', label: '草稿', cls: 'wd-badge-warn' }
    }

    /** 状态点的悬停说明：把「颜色 + 状态名 + 判定依据」一次说清。 */
    const STATUS_TIP = {
      done: '已手动标记为定稿',
      near: '已达到目标字数的 80% 以上',
      draft: '已有草稿，尚未接近目标字数',
      empty: '还没有正文',
    }

    function statusTip(st) {
      return st.label + '：' + (STATUS_TIP[st.key] || '')
    }

    /** 章节状态点（8px 圆点）：空白 = 空心灰环、草稿 = 灰蓝、接近目标 = 蓝、定稿 = 绿。 */
    function statusDot(node, extraClass = '') {
      const st = chapterStatus(node)
      return h('span', {
        class: 'wd-dot wd-dot-' + st.key + (extraClass ? ' ' + extraClass : ''),
        title: statusTip(st),
        'aria-label': st.label,
      })
    }

    /** 就地把一个已有的状态点元素刷成 node 的当前状态（用于局部重绘，不重建整行）。 */
    function setStatusDot(el, node) {
      if (!el) return
      const st = chapterStatus(node)
      el.className = 'wd-dot wd-dot-' + st.key + (el.classList.contains('wd-node-dot') ? ' wd-node-dot' : '')
      el.title = statusTip(st)
      el.setAttribute('aria-label', st.label)
    }

    function splitCiteKeys(raw) {
      return String(raw || '').split(/[,，;；\s]+/).map(s => s.trim()).filter(Boolean)
    }

    /** 某个笔记 / 资料被哪些章节关联（用于「已用于 N 章」标记）。 */
    function usageOf(kind, id) {
      const key = kind === 'note' ? 'noteIds' : 'fileIds'
      const out = []
      for (const x of flatten(S.data.outline)) {
        if ((x.node[key] || []).includes(id)) out.push(x)
      }
      return out
    }

    /** 某章正文里已经引用的文献键。 */
    function citedKeysOf(node) {
      const out = new Set()
      for (const m of String((node && node.draft) || '').matchAll(/\[\[cite:([^\]]+)\]\]/g)) {
        for (const k of splitCiteKeys(m[1])) out.add(k)
      }
      return out
    }

    /* ───────────────────────── API ───────────────────────── */

    async function api(path, opts = {}) {
      const { method = 'GET', body, signal, raw = false, timeout = 0 } = opts
      const finalSignal = signal || (timeout > 0 ? AbortSignal.timeout(timeout) : undefined)
      const res = await fetch(BASE + path, {
        method,
        headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        credentials: 'same-origin',
        signal: finalSignal,
      })
      if (!res.ok) {
        let msg = ''
        let code = ''
        try {
          const txt = await res.text()
          try {
            const j = JSON.parse(txt)
            msg = j.error || j.message || txt
            code = j.code || ''
          } catch { msg = txt }
        } catch { /* ignore */ }
        const err = new Error(msg || `请求失败（${res.status}）`)
        err.status = res.status
        err.code = code
        throw err
      }
      if (raw) return res
      return res.json()
    }

    /** POST + read a text/event-stream response; `onEvent` receives each parsed `data:` frame. */
    async function postSse(path, body, signal, onEvent) {
      const res = await fetch(BASE + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
        body: JSON.stringify(body || {}),
        signal,
        credentials: 'same-origin',
      })
      if (!res.ok || !res.body) {
        let msg = ''
        try { const j = await res.json(); msg = j.error || '' } catch { /* ignore */ }
        throw new Error(msg || `请求失败（HTTP ${res.status}）`)
      }
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let idx
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const frame = buf.slice(0, idx)
          buf = buf.slice(idx + 2)
          for (const line of frame.split('\n')) {
            if (!line.startsWith('data:')) continue
            let evt
            try { evt = JSON.parse(line.slice(5).trim()) } catch { continue }
            await onEvent(evt)
          }
        }
      }
    }

    /* ───────────────────────── App state ───────────────────────── */

    /**
     * 全部状态按归属分四组，新增字段必须放进其中一组（scripts/client-state-test.mjs 会检查）：
     *   data      —— 服务端数据的本地副本，只在 API 返回后整体替换
     *   ui        —— 视图与用户偏好（部分按项目存在 localStorage）
     *   transient —— 一次交互期间的临时状态，离开项目 / 卸载时清空
     *   cache     —— 懒加载的客户端缓存（笔记全文、文件文本），数据变更时失效
     */
    const S = {
      data: {
        health: null,
        dataDir: '',
        models: [],
        zoteroCollections: null,
        projects: [],
        project: null,
        stats: null,
        refs: [],
        notes: [],
        files: [],
        versions: [],
        outline: [],
        outlineRevision: 0,
      },
      ui: {
        model: null,
        view: 'home',
        mode: 'write',            // 'write' | 'library'
        libTab: 'notes',          // 资料库子页签：notes | files | refs
        leftOpen: true,
        rightOpen: true,
        focusMode: false,
        historyOpen: false,
        matOpen: { note: true, file: true, ref: true },
        nextStepDismissed: false,
        selectedChapterId: null,
        collapsed: {},            // 大纲折叠状态：chapterId -> true
        noteFilter: '',
        fileFilter: '',
        refFilter: '',
        noteKindFilter: 'all',    // 资料库·笔记：all | zotero-note | zotero-annotation | local | unused
        noteSort: 'updated',      // 资料库·笔记：updated | title | page
        noteGroupBy: 'source',     // 资料库·笔记分组：none | source（按来源文献）| topic（按主题）| color（按颜色）
        noteColorFilter: '',       // 资料库·笔记：只看某个颜色（hex）或 'none'（无颜色）；'' = 全部
        noteTopicFilter: '',       // 资料库·笔记：只看某个主题（topicId）或 'none'（未归类）；'' = 全部
        noteView: 'list',         // 资料库·笔记呈现：list（清单）| board（整理：按主题分列的卡片墙）
        boardHideUsed: false,     // 整理视图：隐藏已经用进大纲/章节的笔记
        noteCollapsed: {},        // 资料库·笔记：分组折叠状态
        fileSort: 'name',         // 资料库·资料：name | size | updated
        refSort: 'year',          // 资料库·文献：year | yearAsc | title
        versionFilter: 'all',     // 历史版本筛选
        libDetail: null,          // 资料库右栏正在阅读/编辑的条目：{ kind: 'note'|'file'|'ref', id }
        helperOpen: false,        // 写作模式「写作设定 / AI 辅助」折叠区：默认收起，按项目记住
        dockNote: null,           // 停靠在右栏的笔记 id（边读边写）；null 时右栏显示「本章材料」
        rightWidth: 320,          // 右栏宽度（px，材料面板与停靠阅读共用，可拖动分隔条调整，按项目记住）
        outlineWidth: 260,        // 大纲栏宽度（px，可拖动分隔条调整，按项目记住）
        refsShowAll: false,       // 材料区「可引文献」是否已展开全部（默认只列前 10 条）
        bodyFont: 'sans',         // 正文字体偏好：'sans'（黑体，默认）| 'serif'（宋体）
      },
      transient: {
        ready: false,
        initError: '',
        healthPending: false,
        loadingProject: false,
        matPreview: null,         // { kind: 'note' | 'file' | 'ref', id }
        matQuery: '',             // 材料区搜索框内容（搜索即添加：筛选 + 从资料库直接关联）
        peek: null,               // 写作模式速读抽屉：{ kind: 'note', id, list: [noteId] }（只读查阅，不改稿）
        sbPaneOpen: false,        // 当前章节段落板是否显示（默认显示；手动收起只钉住本章）
        sbForm: '',               // 段落板形态：'' 自动（有正文→段落轨，无正文→卡片列）｜'cards'｜'rail'；手动切换只钉住本章
        sbPinnedChapterId: null,  // 用户在本章手动开关过段落板：本章保持手动状态，切章后恢复自动
        sbBarOpen: true,          // 窄窗口段落条是否展开
        sbCardId: null,           // 正文视图里当前选中的段落卡 id（显示要点与依据详情）
        caret: null,              // { chapterId, start, end } 上次记录的光标位置
        picker: null,             // 输入 [[ 时的引用选择器状态
        notePicker: null,         // 「挑选笔记」面板（Zotero 批注 / 文件段落）：{ source, scope, fileId, files, candidates, items, sel, colors, type, q, hideImported, topics, focusKey, loading, error }
        aiInstruction: '',        // 生成 / 续写 / 修订共用的内联指令
        noteSel: new Set(),       // 资料库·笔记：多选
        fileSel: new Set(),       // 资料库·资料：多选
        dragChapterId: null,      // 大纲拖拽中的章节 id
        preview: null,            // AI 结果预览
        previewH: 0.38,           // 预览底部面板高度（占编辑区比例，0.2–0.6）
        previewMin: false,        // 预览是否折叠成一行状态条
        sel: null,                // 正文选区
        run: null,                // 全文生成进度
        abort: null,              // 当前 AI 请求的 AbortController
        saveState: 'saved',
        lastSavedAt: null,
        importProgress: null,
        _importingFiles: false,
        _importingNotes: false,
        _syncingRefs: false,
        versionPicks: [],
      },
      cache: {
        fileText: {},             // fileId -> 提取出的文本（懒加载）
        noteFull: {},             // noteId -> 笔记全文（列表里只有 120 字预览）
      },
    }

    let rootEl = null
    let disposed = false
    let saveTimer = null
    let saveDirty = false
    let toastTimer = null
    const modalStack = []
    const els = {}

    function modelValue(m) {
      return m ? `${m.provider}\u0000${m.model}` : ''
    }

    function currentModel() {
      return S.ui.model
    }

    function requireModel() {
      if (S.ui.model && S.ui.model.provider && S.ui.model.model) return true
      toast('请先在右上角选择一个模型（用于 AI 生成与修订）', 'warn')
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
    function toast(message, kind = '', opts = {}) {
      const o = opts || {}
      const host = toastHost()
      const action = o.action && typeof o.action.onClick === 'function' ? o.action : null
      const interactive = Boolean(action) || o.sticky === true
      const t = h('div', {
        class: 'wd-toast ' + (kind || '') + (interactive ? ' wd-toast-interactive' : ''),
        title: interactive ? null : '点击关闭',
        role: kind === 'err' ? 'alert' : null,
      },
        h('div', { class: 'wd-toast-msg' }, String(message || '')),
        action ? h('button', {
          class: 'wd-toast-btn',
          type: 'button',
          onClick: e => {
            e.stopPropagation()
            try { action.onClick() } finally { if (action.dismiss !== false) t.remove() }
          },
        }, action.label) : null,
        interactive ? h('button', { class: 'wd-toast-close', type: 'button', title: '关闭', 'aria-label': '关闭通知', onClick: e => { e.stopPropagation(); t.remove() } }, '×') : null,
      )
      if (!interactive) t.addEventListener('click', () => t.remove())
      host.appendChild(t)
      while (host.children.length > 4) host.firstElementChild.remove()
      if (o.sticky !== true) {
        setTimeout(() => t.remove(), typeof o.duration === 'number' ? o.duration : (TOAST_MS[kind] || 3800))
      }
      return t
    }

    /**
     * 长任务进度通知：update(done, total, text) 刷新进度；finish(message, kind, opts) 收起并换成结果提示；
     * onCancel 给出时显示取消按钮。调用方在 finally 里用 dismiss() 兜底，避免异常时残留。
     */
    function progressToast({ title, onCancel, cancelLabel = '取消' } = {}) {
      const host = toastHost()
      const msg = h('div', { class: 'wd-toast-msg' }, title || '处理中…')
      const fill = h('i')
      const track = h('div', { class: 'wd-toast-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, fill)
      const btn = onCancel ? h('button', {
        class: 'wd-toast-btn',
        type: 'button',
        onClick: () => {
          if (btn.disabled) return
          btn.disabled = true
          btn.textContent = '正在取消…'
          try { onCancel() } catch { /* ignore */ }
        },
      }, cancelLabel) : null
      const el = h('div', { class: 'wd-toast wd-toast-progress' }, msg, btn, track)
      host.appendChild(el)
      while (host.children.length > 4) host.firstElementChild.remove()
      let closed = false
      return {
        update(done, total, text) {
          if (closed) return
          if (text) msg.textContent = text
          const pct = total > 0 ? Math.max(0, Math.min(100, Math.round(done / total * 100))) : 0
          fill.style.width = pct + '%'
          track.setAttribute('aria-valuenow', String(pct))
        },
        finish(message, kind = '', opts = {}) {
          if (closed) return
          closed = true
          el.remove()
          toast(message, kind, opts)
        },
        dismiss() {
          if (closed) return
          closed = true
          el.remove()
        },
      }
    }

    /* ───────────────────────── modal system (stackable, with unsaved-input guard) ───────────────────────── */

    const FOCUSABLE_SEL = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

    function topModal() {
      return modalStack.length ? modalStack[modalStack.length - 1] : null
    }

    let modalSeq = 0

    /** 弹窗打开期间把应用主体和下层弹窗设为 inert：读屏与 Tab 都进不到背景里。 */
    function syncModalInert() {
      const top = topModal()
      const root = rootEl || null
      if (root) {
        if (top) root.setAttribute('inert', '')
        else root.removeAttribute('inert')
      }
      for (const m of modalStack) {
        if (top && m !== top) m.overlay.setAttribute('inert', '')
        else m.overlay.removeAttribute('inert')
      }
    }

    function popModal(m, silent = false) {
      const idx = modalStack.indexOf(m)
      if (idx < 0) return
      modalStack.splice(idx, 1)
      document.removeEventListener('keydown', m.keyHandler, true)
      m.overlay.remove()
      syncModalInert()
      if (m.prevFocus && document.contains(m.prevFocus)) {
        try { m.prevFocus.focus({ preventScroll: true }) } catch { /* ignore */ }
      }
      if (!silent && typeof m.onClose === 'function') m.onClose()
    }

    function closeAllModals() {
      while (modalStack.length) popModal(modalStack[modalStack.length - 1], true)
    }

    /** Close the top modal. `silent` skips the unsaved-input guard and the onClose callback. */
    function closeModal(silent = false) {
      const m = topModal()
      if (!m) return
      if (!silent && m.guard && m.dirty) {
        confirmDialog({
          title: '放弃未保存的修改？',
          message: '当前内容尚未保存，关闭后会丢失。',
          confirmText: '放弃修改',
          cancelText: '继续编辑',
          danger: true,
        }).then(ok => { if (ok && modalStack.includes(m)) popModal(m) })
        return
      }
      popModal(m, silent)
    }

    /**
     * Open a modal on top of any existing ones.
     * `guard: true` asks for confirmation before closing when the user has typed/changed something.
     */
    function showModal({ title, content, footer, width = 640, onClose, guard = false }) {
      const titleId = 'wd-modal-title-' + (++modalSeq)
      const overlay = h('div', {
        class: 'wd-overlay',
        style: { zIndex: String(10050 + modalStack.length * 2) },
        onMousedown: e => { if (e.target === overlay) closeModal() },
      },
        h('div', { class: 'wd-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1', style: { width: width + 'px' } },
          h('div', { class: 'wd-modal-head' },
            h('div', { class: 'wd-modal-title', id: titleId }, title),
            h('button', { class: 'wd-iconbtn', html: ICONS.close, title: '关闭', 'aria-label': '关闭', onClick: () => closeModal() }),
          ),
          h('div', { class: 'wd-modal-body' }, content),
          footer ? h('div', { class: 'wd-modal-foot' }, footer) : null,
        ),
      )
      const entry = { overlay, onClose, guard, dirty: false, keyHandler: null, prevFocus: document.activeElement }
      entry.keyHandler = e => {
        if (topModal() !== entry) return
        if (e.key === 'Escape') {
          e.stopPropagation()
          e.preventDefault()
          closeModal()
          return
        }
        if (e.key !== 'Tab') return
        const focusables = [...overlay.querySelectorAll(FOCUSABLE_SEL)].filter(el => el.offsetParent !== null)
        if (!focusables.length) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (e.shiftKey && (document.activeElement === first || !overlay.contains(document.activeElement))) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && (document.activeElement === last || !overlay.contains(document.activeElement))) {
          e.preventDefault()
          first.focus()
        }
      }
      if (guard) {
        const mark = e => {
          const t = e.target
          if (t && t.closest && t.closest('.wd-modal-body') && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) entry.dirty = true
        }
        overlay.addEventListener('input', mark, true)
        overlay.addEventListener('change', mark, true)
      }
      document.body.appendChild(overlay)
      modalStack.push(entry)
      document.addEventListener('keydown', entry.keyHandler, true)
      syncModalInert()
      // 初始焦点：正文里第一个可聚焦控件，其次是底部按钮，最后才是关闭按钮。
      // 底部第一个按钮若是危险操作（如「恢复此版本」「删除」），跳过它落到下一个安全按钮 / 关闭按钮——
      // 这些按钮都有确认框兜底，但默认焦点不该停在破坏性操作上。
      const focusables = [...overlay.querySelectorAll(FOCUSABLE_SEL)].filter(el => el.offsetParent !== null)
      const safe = el => !el.classList.contains('wd-btn-danger')
      const init = focusables.find(el => el.closest('.wd-modal-body'))
        || focusables.find(el => el.closest('.wd-modal-foot') && safe(el))
        || focusables.find(safe)
        || focusables[0]
      if (init) { try { init.focus({ preventScroll: true }) } catch { /* ignore */ } }
      return overlay
    }

    function confirmDialog({ title, message, confirmText = '确定', cancelText = '取消', danger = false }) {
      return new Promise(resolve => {
        let settled = false
        // `close` is false when the dialog was already popped by Esc / overlay click (onClose path).
        const finish = (v, close = true) => {
          if (settled) return
          settled = true
          if (close) closeModal(true)
          resolve(v)
        }
        showModal({
          title,
          width: 440,
          onClose: () => finish(false, false),
          content: h('div', { class: 'wd-dialog-text' }, message),
          footer: [
            h('button', { class: 'wd-btn', onClick: () => finish(false) }, cancelText),
            h('button', { class: 'wd-btn ' + (danger ? 'wd-btn-danger' : 'wd-btn-primary'), onClick: () => finish(true) }, confirmText),
          ],
        })
      })
    }

    function promptDialog({ title, label, placeholder = '', defaultValue = '', quick = [], multiline = true, confirmText = '确定' }) {
      return new Promise(resolve => {
        let settled = false
        const finish = (v, close = true) => {
          if (settled) return
          settled = true
          if (close) closeModal(true)
          resolve(v)
        }
        const input = multiline
          ? h('textarea', { class: 'wd-textarea', rows: 3, placeholder, style: { width: '100%' } })
          : h('input', { class: 'wd-input', placeholder, style: { width: '100%' } })
        input.value = defaultValue || ''
        const quickRow = quick.length
          ? h('div', { class: 'wd-chips', style: { marginTop: '8px' } }, quick.map(q =>
              h('button', { class: 'wd-chip', onClick: () => { input.value = q; input.focus() } }, q)))
          : null
        const okBtn = h('button', { class: 'wd-btn wd-btn-primary', onClick: () => finish(input.value.trim()) }, confirmText)
        showModal({
          title,
          width: 520,
          onClose: () => finish(null, false),
          content: h('div', null,
            h('div', { class: 'wd-form-row' },
              h('label', null, label),
              input,
              quickRow,
            ),
          ),
          footer: [
            h('button', { class: 'wd-btn', onClick: () => finish(null) }, '取消'),
            okBtn,
          ],
        })
        setTimeout(() => input.focus(), 30)
      })
    }

    /* ───────────────────────── save queue ───────────────────────── */

    /**
     * 串行执行器：后一个任务排在前一个之后；前一个失败（reject）也不影响后一个。
     * run() 返回任务自己的结果（失败会 reject）；idle() 永远 resolve，用来等队列排空。
     */
    function createSerialQueue() {
      let tail = Promise.resolve()
      return {
        run(fn) {
          const run = tail.then(fn)
          tail = run.then(() => {}, () => {})
          return run
        },
        idle() { return tail },
      }
    }

    const saveQueue = createSerialQueue()
    let lastSaveOk = true       // 最近一次保存是否成功
    /** 上次与服务端同步成功时的快照：结构指纹 + 每章草稿指纹；null 表示还没同步过（第一次保存走整棵 PUT）。 */
    let synced = null

    function setSaveState(state) {
      S.transient.saveState = state
      if (state === 'saved') S.transient.lastSavedAt = new Date().toISOString()
      updateSaveIndicator()
    }

    function updateSaveIndicator() {
      const el = document.querySelector('.wd-savedot')
      if (!el) return
      el.classList.toggle('saving', S.transient.saveState === 'saving')
      el.classList.toggle('err', S.transient.saveState === 'error')
      const lbl = el.querySelector('span')
      if (lbl) lbl.textContent = S.transient.saveState === 'saving' ? '保存中…' : S.transient.saveState === 'error' ? '保存失败' : `已保存 ${fmtTime(S.transient.lastSavedAt)}`
    }

    function scheduleSave() {
      if (!S.data.project) return
      saveDirty = true
      setSaveState('saving')
      clearTimeout(saveTimer)
      saveTimer = setTimeout(() => { saveTimer = null; flushSave() }, 700)
    }

    /* —— 同步快照：结构变了走整棵 PUT，只有草稿变了就逐章 PUT —— */

    function structureKey(nodes) {
      return JSON.stringify((Array.isArray(nodes) ? nodes : []).map(n => [
        n.id, n.title, n.requirement, n.targetWords, n.noteIds || [], n.fileIds || [], n.refKeys || [], JSON.stringify(n.storyboard || []), !!n.done, structureKey(n.children),
      ]))
    }

    function fingerprintAll(nodes) {
      const drafts = new Map()
      for (const x of flatten(nodes)) drafts.set(x.node.id, draftFingerprint(x.node.draft))
      return drafts
    }

    /** 把当前大纲记为「已与服务端一致」：打开项目、采用对方版本、恢复版本、导入大纲之后调用。 */
    function markOutlineSynced() {
      if (!S.data.project) { synced = null; return }
      synced = { structure: structureKey(S.data.outline), drafts: fingerprintAll(S.data.outline) }
    }

    function outlineSyncPlan() {
      if (!synced) return { structure: true, chapters: [] }
      const chapters = []
      for (const x of flatten(S.data.outline)) {
        if (synced.drafts.get(x.node.id) !== draftFingerprint(x.node.draft)) chapters.push(x.node)
      }
      return { structure: structureKey(S.data.outline) !== synced.structure, chapters }
    }

    /**
     * 按计划落盘：结构变了走整棵 PUT（带 baseRevision），只有草稿变了就逐章 PUT（带 baseHash）。
     * latest 不为空表示冲突后「保留我的修改」：整棵 PUT 用对方的 revision 作基准，逐章 PUT 用对方当前草稿的指纹作基准。
     * 指纹在发请求前记下，所以保存期间继续输入的内容会留到下一次保存。
     */
    async function pushOutline(projectId, plan, latest = null) {
      if (plan.structure) {
        const structure = structureKey(S.data.outline)
        const drafts = fingerprintAll(S.data.outline)
        const r = await api(`/projects/${projectId}/outline`, {
          method: 'PUT',
          body: { chapters: S.data.outline, baseRevision: latest ? latest.revision : S.data.outlineRevision },
        })
        if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        synced = { structure, drafts }
        return
      }
      for (const node of plan.chapters) {
        const text = String(node.draft || '')
        let baseHash = synced ? synced.drafts.get(node.id) : undefined
        if (latest) {
          const hit = findChapter(latest.chapters || [], node.id)
          baseHash = draftFingerprint(hit ? hit.node.draft : '')
        }
        const r = await api(`/projects/${projectId}/chapters/${node.id}/draft`, { method: 'PUT', body: { draft: text, baseHash } })
        if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        if (synced) synced.drafts.set(node.id, r && typeof r.hash === 'string' ? r.hash : draftFingerprint(text))
      }
    }

    /**
     * 立即保存一次（只发真正变化的部分）。排队执行，计划在轮到时才取，所以总是存最新的 S.data.outline；
     * 轮到时如果项目已经切走就跳过——排队期间新增的修改由它们自己排队的保存带上。
     */
    function saveOutlineNow() {
      const projectId = S.data.project && S.data.project.id
      if (!projectId) return Promise.resolve(false)
      return saveQueue.run(() => {
        if (!S.data.project || S.data.project.id !== projectId) return true
        return saveOutlineOnce(projectId)
      })
    }

    async function saveOutlineOnce(projectId) {
      saveDirty = false
      setSaveState('saving')
      const plan = outlineSyncPlan()
      if (!plan.structure && !plan.chapters.length) {
        // 没有真正变化（例如输入后又改回原样）：不发请求
        lastSaveOk = true
        setSaveState('saved')
        return true
      }
      try {
        await pushOutline(projectId, plan)
        lastSaveOk = true
        setSaveState('saved')
        return true
      } catch (e) {
        if (e && (e.code === 'OUTLINE_CONFLICT' || e.code === 'CHAPTER_CONFLICT' || e.status === 409)) {
          return resolveOutlineConflict(projectId, plan, e)
        }
        saveDirty = true
        lastSaveOk = false
        setSaveState('error')
        toast('保存失败：' + (e.message || String(e)), 'err')
        return false
      }
    }

    /** 409 冲突：先取对方版本，再让用户选「保留我的修改」或「采用最新内容」。 */
    async function resolveOutlineConflict(projectId, plan, e) {
      let latest = null
      try {
        latest = await api(`/projects/${projectId}/outline`)
      } catch (err) {
        saveDirty = true
        lastSaveOk = false
        setSaveState('error')
        toast('保存失败：' + (err.message || e.message), 'err')
        return false
      }
      const keep = await confirmDialog({
        title: '大纲冲突',
        message: '这份大纲已在别处被修改（另一个窗口、恢复版本或导入操作）。\n\n「保留我的修改」：先把对方版本存为历史版本，再用你的修改覆盖。\n「采用最新内容」：放弃你刚才的修改，刷新为对方版本。',
        confirmText: '保留我的修改',
        cancelText: '采用最新内容',
      })
      if (keep) {
        try {
          await api(`/projects/${projectId}/versions`, { method: 'POST', body: { label: '冲突前（其他窗口的版本）', reason: 'before-conflict-overwrite' } })
          await pushOutline(projectId, plan, latest)
          try { S.data.versions = (await api(`/projects/${projectId}/versions`)).versions || S.data.versions } catch { /* ignore */ }
          lastSaveOk = true
          setSaveState('saved')
          refreshChapterView()
          toast('已保留你的修改（对方版本已存为历史版本）')
          return true
        } catch (err) {
          saveDirty = true
          lastSaveOk = false
          setSaveState('error')
          toast('保存失败：' + (err.message || String(err)), 'err')
          return false
        }
      }
      S.data.outline = latest.chapters || []
      S.data.outlineRevision = typeof latest.revision === 'number' ? latest.revision : S.data.outlineRevision
      markOutlineSynced()
      if (!findChapter(S.data.outline, S.ui.selectedChapterId)) {
        const flat = flatten(S.data.outline)
        S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
      }
      saveDirty = false
      lastSaveOk = true
      setSaveState('saved')
      refreshChapterView()
      toast('已刷新为最新版本，你刚才的修改未保存', 'warn')
      return false
    }

    /**
     * 确保当前大纲已落盘：有未保存的修改（或上次保存失败）就排一次保存，否则只等队列里已有的保存完成。
     * 返回 false 表示大纲没有保存成功，调用方应中止后续操作。
     */
    async function flushSave() {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null }
      if (!S.data.project) return true
      if (saveDirty || !lastSaveOk) return saveOutlineNow()
      await saveQueue.idle()
      return lastSaveOk
    }

    function mutateChapter(chapterId, fn) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return null
      fn(hit.node, hit)
      scheduleSave()
      return hit
    }

    /* ───────────────────────── bootstrap & project loading ───────────────────────── */

    function normalizeModels(list) {
      if (!Array.isArray(list)) return []
      return list.filter(m => m && typeof m.provider === 'string' && typeof m.model === 'string' && m.provider && m.model)
    }

    function chooseModel(models) {
      try {
        const saved = JSON.parse(localStorage.getItem(MODEL_KEY) || 'null')
        if (saved && models.some(m => m.provider === saved.provider && m.model === saved.model)) return saved
      } catch { /* ignore */ }
      if (!models.length) return null
      // prefer deepseek provider if present
      const pref = models.find(m => /deepseek/i.test(m.provider)) || models.find(m => /deepseek/i.test(m.model)) || models[0]
      return { provider: pref.provider, model: pref.model }
    }

    async function bootstrap() {
      // 1) 先用缓存，保证界面尽快可用（模型列表与 Zotero 状态都在后台刷新）
      try {
        const cached = normalizeModels(JSON.parse(localStorage.getItem(MODELS_CACHE_KEY) || '[]'))
        if (cached.length) {
          S.data.models = cached
          S.ui.model = chooseModel(cached)
        }
      } catch { /* ignore */ }
      S.transient.healthPending = true

      const healthPromise = api('/health', { timeout: 6000 })
        .then(h => { if (!disposed) S.data.health = h })
        .catch(e => {
          if (!disposed) S.data.health = { ok: false, zotero: false, error: e && e.name === 'TimeoutError' ? '连接超时' : (e && e.message) || '连接失败' }
        })
        .finally(() => {
          if (disposed) return
          S.transient.healthPending = false
          if (S.transient.ready) render()
        })

      const modelsPromise = api('/models', { timeout: 8000 })
        .then(r => {
          if (disposed) return
          const models = normalizeModels(r && r.models)
          if (!models.length) return
          S.data.models = models
          try { localStorage.setItem(MODELS_CACHE_KEY, JSON.stringify(models)) } catch { /* ignore */ }
          if (!S.ui.model || !models.some(m => m.provider === S.ui.model.provider && m.model === S.ui.model.model)) S.ui.model = chooseModel(models)
          if (S.transient.ready) render()
        })
        .catch(() => { /* 模型列表读取失败不阻塞界面；保留缓存或显示无可用模型 */ })

      // 2) 只等待本地项目列表（纯本地读取，毫秒级）即可渲染
      try {
        const r = await api('/projects', { timeout: 8000 })
        if (disposed) return
        S.data.projects = (r && r.projects) || []
        S.data.dataDir = (r && r.dataDir) || ''
        S.transient.ready = true
        render()
      } catch (e) {
        if (disposed) return
        S.transient.initError = e && e.name === 'TimeoutError' ? '加载超时，请点击「刷新」重试' : (e && e.message) || '加载失败'
        S.transient.ready = true
        render()
      }
      await Promise.allSettled([healthPromise, modelsPromise])
    }

    async function loadProjects() {
      try {
        const r = await api('/projects')
        S.data.projects = r.projects || []
        render()
      } catch (e) { toast(e.message, 'err') }
    }

    /**
     * 离开当前项目前把大纲落盘；有未保存的修改且保存失败时，先问用户是否仍然离开。
     * 返回 false 表示应当留在当前项目。
     */
    async function flushBeforeLeave() {
      if (!S.data.project) return true
      let ok = true
      try { ok = await flushSave() } catch { ok = false }
      if (ok || !saveDirty) return true
      return confirmDialog({
        title: '当前修改尚未保存',
        message: '当前大纲保存失败，继续离开会丢失尚未保存的修改。',
        confirmText: '仍然离开',
        cancelText: '留在当前项目',
      })
    }

    async function selectProject(id) {
      if (!id) return
      if (!(await flushBeforeLeave())) return
      if (disposed) return
      S.transient.loadingProject = true
      S.transient.preview = null
      S.transient.run = null
      S.transient.sel = null
      render()
      try {
        const [pr, refs, notes, files, versions, outline] = await Promise.all([
          api(`/projects/${id}`),
          api(`/projects/${id}/refs`),
          api(`/projects/${id}/notes?summary=1`),
          api(`/projects/${id}/files`),
          api(`/projects/${id}/versions`),
          api(`/projects/${id}/outline`),
        ])
        if (disposed) return
        S.data.project = pr.project
        S.data.stats = pr.stats
        S.data.refs = refs.refs || []
        S.data.notes = notes.notes || []
        S.data.files = files.files || []
        S.data.versions = versions.versions || []
        S.data.outline = outline.chapters || []
        S.data.outlineRevision = typeof outline.revision === 'number' ? outline.revision : (typeof S.data.project.outlineRevision === 'number' ? S.data.project.outlineRevision : 0)
        markOutlineSynced()
        S.ui.view = 'project'
        S.transient.loadingProject = false
        S.ui.collapsed = {}
        S.transient.preview = null
        S.transient.run = null
        S.transient.sel = null
        S.transient.saveState = 'saved'
        lastSaveOk = true
        S.transient.lastSavedAt = S.data.project.updatedAt || null
        if (S.data.project.model && S.data.project.model.provider && S.data.project.model.model) {
          S.ui.model = { ...S.data.project.model }
          try { localStorage.setItem(MODEL_KEY, JSON.stringify(S.ui.model)) } catch { /* ignore */ }
        }
        const flat = flatten(S.data.outline)
        S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
        S.ui.historyOpen = false
        S.transient.matPreview = null
        S.transient.matQuery = ''
        S.transient.peek = null
        S.transient.sbPaneOpen = false
        S.transient.sbForm = ''
        S.transient.sbPinnedChapterId = null
        S.transient.sbBarOpen = true
        S.transient.sbCardId = null
        S.ui.matOpen = { note: true, file: true, ref: true }
        S.cache.fileText = {}
        S.cache.noteFull = {}
        S.transient.caret = null
        S.transient.picker = null
        S.transient.notePicker = null
        S.transient.aiInstruction = ''
        S.ui.noteFilter = ''
        S.ui.fileFilter = ''
        S.ui.refFilter = ''
        S.ui.noteKindFilter = 'all'
        S.ui.noteSort = 'updated'
        S.ui.noteGroupBy = 'source'
        S.ui.noteColorFilter = ''
        S.ui.noteTopicFilter = ''
        S.ui.noteCollapsed = {}
        S.transient.noteSel = new Set()
        S.ui.fileSort = 'name'
        S.transient.fileSel = new Set()
        S.ui.refSort = 'year'
        S.ui.libDetail = null
        resetLibDetail()
        S.transient.dragChapterId = null
        loadUiPrefs()
        syncSbPaneForChapter(findChapter(S.data.outline, S.ui.selectedChapterId)?.node || null)
        render()
      } catch (e) {
        S.transient.loadingProject = false
        S.ui.view = 'home'
        render()
        toast('打开项目失败：' + e.message, 'err')
      }
    }

    async function backHome() {
      if (!(await flushBeforeLeave())) return
      S.ui.view = 'home'
      S.ui.libDetail = null
      resetLibDetail()
      S.transient.peek = null
      S.transient.sbBarOpen = true
      S.transient.sbCardId = null
      S.data.project = null
      markOutlineSynced()
      S.transient.preview = null
      S.transient.run = null
      S.transient.sel = null
      render()
      loadProjects()
    }

    /* ───────────────────────── actions: projects ───────────────────────── */

    function openNewProjectModal() {
      const nameInput = h('input', { class: 'wd-input', placeholder: '例如：英语抗战小说研究', style: { width: '100%' } })
      const subInput = h('input', { class: 'wd-input', placeholder: '可选，例如：霍克思与闵福德的译笔比较', style: { width: '100%' } })
      const styleSel = h('select', { class: 'wd-select', style: { width: '100%' } },
        h('option', { value: 'gb7714' }, 'GB/T 7714-2015（顺序编码制）'),
        h('option', { value: 'apa' }, 'APA 7'),
      )
      const subChk = h('input', { type: 'checkbox' })
      const errBox = h('div', { class: 'wd-err-text', style: { marginTop: '8px' } })
      let mode = 'new'
      const radioNew = h('input', { type: 'radio', name: 'wd-zmode', checked: true })
      const radioOld = h('input', { type: 'radio', name: 'wd-zmode' })
      const existingSelect = h('select', { class: 'wd-select', style: { width: '100%' } },
        h('option', { value: '' }, '加载 Zotero 集合中…'))
      const existingWrap = h('div', { style: { display: 'none', marginTop: '2px' } },
        h('div', { class: 'wd-form-hint', style: { marginBottom: '4px' } }, '绑定 Zotero 中已有的集合（不新建集合）'),
        existingSelect,
        h('label', { class: 'wd-radio-row' }, subChk, h('span', null, '包含子集合中的文献')),
      )
      radioNew.addEventListener('change', () => { if (radioNew.checked) { mode = 'new'; existingWrap.style.display = 'none' } })
      radioOld.addEventListener('change', () => {
        if (radioOld.checked) {
          mode = 'existing'
          existingWrap.style.display = 'block'
          ensureCollections(existingSelect)
        }
      })

      const createBtn = h('button', { class: 'wd-btn wd-btn-primary' }, '创建项目')
      createBtn.addEventListener('click', async () => {
        const name = nameInput.value.trim()
        if (!name) { errBox.textContent = '请填写题目'; nameInput.focus(); return }
        const zBody = { mode, includeSubcollections: subChk.checked }
        if (mode === 'existing') {
          if (!existingSelect.value) { errBox.textContent = '请选择一个 Zotero 集合'; return }
          zBody.collectionKey = existingSelect.value
        }
        createBtn.disabled = true
        createBtn.textContent = mode === 'new' ? '正在创建 Zotero 集合并同步文献…' : '正在创建项目并同步文献…'
        errBox.textContent = ''
        try {
          const r = await api('/projects', { method: 'POST', body: { name, subtitle: subInput.value.trim(), citationStyle: styleSel.value, zotero: zBody, model: S.ui.model } })
          closeModal(true)
          S.data.projects = (await api('/projects')).projects || []
          await selectProject(r.project.id)
          if (r.warning) toast(r.warning, 'warn')
          else toast(`已创建项目，并同步 ${r.refs?.length || 0} 条文献`)
        } catch (e) {
          errBox.textContent = e.message
          createBtn.disabled = false
          createBtn.textContent = '创建项目'
        }
      })

      showModal({
        title: '新建写作项目',
        width: 540,
        guard: true,
        content: h('div', null,
          h('div', { class: 'wd-form-row' },
            h('label', null, '题目'),
            nameInput,
            h('div', { class: 'wd-form-hint' }, '论文或专著的题名；也用作导出文件名和 Zotero 集合名，之后可在写作区顶部随时修改。'),
          ),
          h('div', { class: 'wd-form-row' },
            h('label', null, '副标题（可选）'),
            subInput,
          ),
          h('div', { class: 'wd-form-row' },
            h('label', null, 'Zotero 文献集合'),
            h('label', { class: 'wd-radio-row' }, radioNew, h('span', null, '自动新建集合：在 Zotero 的「写作项目」下新建同名文件夹')),
            h('label', { class: 'wd-radio-row' }, radioOld, h('span', null, '绑定已有的 Zotero 集合')),
            existingWrap,
            h('div', { class: 'wd-form-hint' }, '项目与 Zotero 集合一一对应；文献池来自该集合，插件不会改动 Zotero 中的文献内容。'),
          ),
          h('div', { class: 'wd-form-row' },
            h('label', null, '默认引用样式（之后可随时切换）'),
            styleSel,
          ),
          errBox,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          createBtn,
        ],
      })
      setTimeout(() => nameInput.focus(), 30)
    }

    async function ensureCollections(selectEl) {
      if (!S.data.zoteroCollections) {
        try {
          const r = await api('/zotero/collections')
          S.data.zoteroCollections = r.collections || []
        } catch (e) {
          if (selectEl) selectEl.innerHTML = `<option value="">加载失败：${escapeText(e.message)}</option>`
          return
        }
      }
      if (selectEl) {
        selectEl.innerHTML = ''
        selectEl.appendChild(h('option', { value: '' }, '请选择 Zotero 集合…'))
        for (const c of S.data.zoteroCollections) {
          selectEl.appendChild(h('option', { value: c.key }, c.path))
        }
      }
    }

    function escapeText(s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    }

    function openProjectSettings() {
      if (!S.data.project) return
      const nameInput = h('input', { class: 'wd-input', value: S.data.project.name, style: { width: '100%' } })
      const subInput = h('input', { class: 'wd-input', value: S.data.project.subtitle || '', placeholder: '可选', style: { width: '100%' } })
      const includeChk = h('input', { type: 'checkbox', checked: !!S.data.project.zotero?.includeSubcollections })
      const styleSel = h('select', { class: 'wd-select' },
        h('option', { value: 'gb7714' }, 'GB/T 7714-2015（顺序编码制）'),
        h('option', { value: 'apa' }, 'APA 7'),
      )
      styleSel.value = S.data.project.citationStyle || 'gb7714'
      const status = h('div', { class: 'wd-form-hint' })
      showModal({
        title: '项目设置',
        width: 520,
        guard: true,
        content: h('div', null,
          h('div', { class: 'wd-form-row' }, h('label', null, '题目'), nameInput),
          h('div', { class: 'wd-form-row' }, h('label', null, '副标题（可选）'), subInput),
          h('div', { class: 'wd-form-row' }, h('label', null, '默认引用样式'), styleSel),
          h('div', { class: 'wd-form-row' },
            h('label', { class: 'wd-radio-row' }, includeChk, h('span', null, '同步时包含 Zotero 子集合中的文献')),
            h('div', { class: 'wd-form-hint' }, `Zotero 集合键：${S.data.project.zotero?.collectionKey || '—'}（文库 ${S.data.project.zotero?.libraryID ?? '—'}）`),
          ),
          status,
        ),
        footer: [
          h('button', { class: 'wd-btn wd-btn-danger', style: { marginRight: 'auto' }, onClick: async () => {
            const ok = await confirmDialog({ title: '删除项目', message: `确定删除项目「${S.data.project.name}」吗？\n将删除本插件保存的本地数据（大纲、笔记、资料、版本），但不会删除 Zotero 中的集合。`, confirmText: '删除项目', danger: true })
            if (!ok) return
            try {
              await api(`/projects/${S.data.project.id}`, { method: 'DELETE' })
              closeAllModals()
              S.data.project = null   // 项目已删除：不要再为它排队保存
              backHome()
              toast('项目已删除')
            } catch (e) { status.textContent = e.message; status.className = 'wd-err-text' }
          } }, '删除项目'),
          h('button', { class: 'wd-btn', onClick: async () => {
            status.textContent = '正在同步 Zotero 文献…'; status.className = 'wd-form-hint'
            try {
              const r = await api(`/projects/${S.data.project.id}/sync`, { method: 'POST', body: {} })
              S.data.refs = r.refs || []
              S.data.project.lastSyncAt = r.lastSyncAt
              status.textContent = `已同步 ${r.count} 条文献`
              render()
            } catch (e) { status.textContent = '同步失败：' + e.message; status.className = 'wd-err-text' }
          } }, '立即同步文献'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: async () => {
            try {
              const body = { name: nameInput.value.trim() || S.data.project.name, subtitle: subInput.value.trim(), includeSubcollections: includeChk.checked, citationStyle: styleSel.value }
              const r = await api(`/projects/${S.data.project.id}`, { method: 'PATCH', body })
              S.data.project = r.project
              S.data.stats = r.stats || S.data.stats
              closeModal(true)
              render()
              toast('已保存项目设置')
            } catch (e) { status.textContent = e.message; status.className = 'wd-err-text' }
          } }, '保存'),
        ],
      })
    }

    /* ───────────────────────── actions: notes ───────────────────────── */

    /** Mirrors the server-side check so legacy notes imported before the flag existed still get a warning. */
    function noteLooksTruncated(content) {
      const s = String(content || '').trim()
      if (!s || s.length > 400) return false
      if (!/^<[a-zA-Z!]/.test(s)) return false
      return !/<\/[a-zA-Z][^>]*>\s*$/.test(s)
    }

    function isNoteTruncated(note) {
      return !!(note && (note.truncated || noteLooksTruncated(note.content)))
    }

    /** Full body when it is loaded, otherwise the 120-char preview carried by the list. */
    function noteText(n) {
      if (!n) return ''
      return String(n.content !== undefined ? n.content : (n.preview || ''))
    }

    /** Lazily fetch one note's full body (the project list only carries previews). */
    async function ensureNoteFull(noteId) {
      if (!S.data.project || !noteId) return null
      const idx = S.data.notes.findIndex(n => n.id === noteId)
      const cur = idx >= 0 ? S.data.notes[idx] : null
      if (cur && cur.content !== undefined) return cur
      if (S.cache.noteFull[noteId]) {
        if (idx >= 0) S.data.notes[idx] = { ...S.data.notes[idx], ...S.cache.noteFull[noteId] }
        return idx >= 0 ? S.data.notes[idx] : S.cache.noteFull[noteId]
      }
      try {
        const r = await api(`/projects/${S.data.project.id}/notes/${noteId}`)
        if (r && r.note) {
          S.cache.noteFull[noteId] = r.note
          const i = S.data.notes.findIndex(n => n.id === noteId)
          if (i >= 0) S.data.notes[i] = { ...S.data.notes[i], ...r.note }
          return r.note
        }
      } catch (e) { toast('读取笔记全文失败：' + e.message, 'err') }
      return null
    }

    /**
     * 打开一条笔记（含新建）：统一在资料库右栏阅读 / 编辑，不再弹模态窗。
     * 写作模式的「本章材料」里点「打开编辑」会切到资料库并直接显示这条笔记。
     */
    async function openNoteModal(noteId) {
      if (!S.data.project) return
      const id = noteId || null
      if (id && !(await ensureNoteFull(id))) return
      if (!S.data.project) return
      if (!(await flushLibDetailNote())) return
      if (S.ui.mode === 'library') { openLibDetail('note', id); return }
      resetLibDetail()
      S.ui.mode = 'library'
      S.ui.libTab = 'notes'
      S.ui.libDetail = { kind: 'note', id }
      syncLibDetailState()
      saveUiPrefs()
      render()
      if (libDetailState && libDetailState.mode === 'edit') focusLibDetailNote(!id)
    }

    async function importZoteroNotes() {
      if (!S.data.project) return
      if (S.transient._importingNotes) return
      S.transient._importingNotes = true
      const ac = new AbortController()
      const note = progressToast({ title: '正在从 Zotero 导入阅读笔记与批注…', onCancel: () => ac.abort() })
      const refreshNotes = async () => {
        try { S.data.notes = (await api(`/projects/${S.data.project.id}/notes?summary=1`)).notes || S.data.notes } catch { /* ignore */ }
        S.cache.noteFull = {}
        S.ui.libTab = 'notes'
        refreshChapterView()
      }
      let result = null
      try {
        await postSse(`/projects/${S.data.project.id}/notes/import-zotero`, { stream: true }, ac.signal, evt => {
          if (evt.type === 'progress') {
            note.update(evt.done, evt.total, `正在从 Zotero 导入批注 ${Math.min(evt.done + 1, evt.total)}/${evt.total}${evt.title ? '\n' + evt.title : ''}`)
          } else if (evt.type === 'done') {
            result = evt
          }
        })
        if (!result) throw new Error('导入中断：没有收到完成事件')
        await refreshNotes()
        const r = result
        const summary = r.added || r.updated || r.skipped
          ? `新增 ${r.added} 条，更新 ${r.updated} 条${r.skipped ? `，跳过 ${r.skipped} 条（你手动修改过，已保留）` : ''}`
          : ''
        note.finish(summary ? `已导入 Zotero 批注：${summary}` : '没有找到可导入的 Zotero 批注（仅导入有文字或评论的批注）')
      } catch (e) {
        if (ac.signal.aborted || (e && e.name === 'AbortError')) {
          // 断开后服务端会停止抓取，并把已抓到的批注入库；稍后刷新两次列表以反映最终结果
          note.finish('已取消导入：已抓到的批注会随后入库', 'warn')
          setTimeout(refreshNotes, 3000)
          setTimeout(refreshNotes, 10000)
        } else {
          note.finish('导入失败：' + e.message, 'err')
        }
      } finally { S.transient._importingNotes = false }
    }

/* ───────────────────────── 笔记内容渲染：纯文本 / 轻 Markdown / Zotero HTML ───────────────────────── */

    /*
     * 笔记正文有三种来源，渲染层统一处理，界面上不该出现原始标签或 HTML 实体：
     *   1. 新导入的 Zotero 笔记 / 批注：已是纯文本或「轻 Markdown」（### 标题、**粗体**、- 列表、> 引用）；
     *   2. 旧版导入、尚未重新导入的 Zotero 笔记：正文仍是 Zotero 的 HTML（<p> <h3> <strong> …）；
     *   3. 本地 Markdown 笔记。
     * 预览行一律走 notePlainText()（去标签、解码实体、去 Markdown 记号）；
     * 正文阅读区走 buildNoteRendered()：HTML 白名单净化后渲染，Markdown 转成 HTML 再渲染。
     */

    const NOTE_HTML_RE = /^\s*<(?:[a-zA-Z][a-zA-Z0-9]*[\s/>]|!--|!doctype)/i
    const NOTE_ENTITIES = {
      nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ',
      lt: '<', gt: '>', amp: '&', quot: '"', apos: "'",
      mdash: '—', ndash: '–', hellip: '…', middot: '·', bull: '•',
      lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
      copy: '©', reg: '®', deg: '°', times: '×',
    }
    const NOTE_ALLOW_TAGS = new Set([
      'P', 'DIV', 'SECTION', 'SPAN', 'BR', 'HR', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'INS',
      'SUB', 'SUP', 'MARK', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
      'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE',
      'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'CAPTION',
      'DL', 'DT', 'DD', 'FIGURE', 'FIGCAPTION', 'A',
    ])
    const NOTE_DROP_TAGS = new Set([
      'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'BASE', 'TEMPLATE', 'NOSCRIPT',
      'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'OPTION', 'PROGRESS', 'METER',
      'SVG', 'MATH', 'CANVAS', 'VIDEO', 'AUDIO', 'SOURCE', 'TRACK', 'PICTURE', 'IMG',
    ])

    function noteLooksHtml(s) {
      return NOTE_HTML_RE.test(String(s == null ? '' : s))
    }

    function decodeNoteEntities(s) {
      const str = String(s == null ? '' : s)
      if (!str || str.indexOf('&') < 0) return str
      return str.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, g) => {
        if (g[0] === '#') {
          const hex = g[1] === 'x' || g[1] === 'X'
          const n = hex ? parseInt(g.slice(2), 16) : Number(g.slice(1))
          return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
        }
        const v = NOTE_ENTITIES[g.toLowerCase()]
        return v === undefined ? m : v
      })
    }

    /** HTML 正文 → 单行纯文本（不解析 DOM，只按块级边界留空格）。 */
    function noteHtmlToPlain(html) {
      let s = String(html || '')
      if (!noteLooksHtml(s)) return s
      s = s
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
        .replace(/<img\b[^>]*>/gi, ' [图片] ')
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<\/?(?:p|div|section|article|h[1-6]|li|ul|ol|blockquote|pre|tr|td|th|table|figure|figcaption|dl|dt|dd|header|footer|main|aside)\b[^>]*>/gi, ' ')
        .replace(/<[^>]+>/g, '')
      return decodeNoteEntities(s)
    }

    /** 列表摘要 / 搜索用的纯文本：去标签、解码实体、去掉轻 Markdown 记号。 */
    function notePlainText(content) {
      let s = noteLooksHtml(content) ? noteHtmlToPlain(content) : decodeNoteEntities(content)
      s = s
        .replace(/^[ \t]*(#{1,6}|>+|[-*+]|\d+[.)])[ \t]+/gm, '')
        .replace(/\[([^\]\n]+)\]\((?:https?:\/\/|mailto:)[^)\s]+\)/g, '$1')
        .replace(/[*_`~]{1,3}/g, '')
      return s.replace(/\s+/g, ' ').trim()
    }

    /** 小面板里的多行阅读文本：保留换行，去标签 / 解码实体 / 去掉 Markdown 记号。 */
    function noteReadableText(content) {
      const raw = String(content == null ? '' : content)
      if (noteLooksHtml(raw)) return noteHtmlToPlain(raw)
      return decodeNoteEntities(raw)
        .replace(/^[ \t]*(#{1,6}|>+)[ \t]+/gm, '')
        .replace(/^[ \t]*[-*+][ \t]+/gm, '· ')
        .replace(/\[([^\]\n]+)\]\((?:https?:\/\/|mailto:)[^)\s]+\)/g, '$1')
        .replace(/[*_`~]{1,3}/g, '')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    }

    function escapeNoteHtml(s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    }

    /** 白名单净化：丢弃危险标签，未知标签拆掉外壳保留文字，属性只留链接 href / 表格 colspan。 */
    function sanitizeNoteFragment(html) {
      let doc
      try { doc = new DOMParser().parseFromString(String(html || ''), 'text/html') } catch { return document.createTextNode(notePlainText(html)) }
      const out = document.createDocumentFragment()
      const walk = (src, dst) => {
        for (const node of Array.from(src.childNodes)) {
          if (node.nodeType === 3) { dst.appendChild(document.createTextNode(node.nodeValue)); continue }
          if (node.nodeType !== 1) continue
          const tag = node.tagName.toUpperCase()
          if (NOTE_DROP_TAGS.has(tag)) continue
          if (!NOTE_ALLOW_TAGS.has(tag)) { walk(node, dst); continue }
          const el = document.createElement(tag.toLowerCase())
          if (tag === 'A') {
            const href = node.getAttribute('href') || ''
            if (/^(https?:|mailto:)/i.test(href.trim())) {
              el.setAttribute('href', href.trim())
              el.setAttribute('target', '_blank')
              el.setAttribute('rel', 'noopener noreferrer')
            }
          } else if (tag === 'TD' || tag === 'TH') {
            const cs = node.getAttribute('colspan') || ''
            if (/^\d{1,2}$/.test(cs)) el.setAttribute('colspan', cs)
          }
          walk(node, el)
          dst.appendChild(el)
        }
      }
      walk(doc.body, out)
      return out
    }

    /** 行内 Markdown（输入已转义）：`code`、**粗体**、*斜体*、[文字](http 链接)。 */
    function noteInlineMd(escaped) {
      return escaped
        .replace(/`([^`\n]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
        .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
        .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
        .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    }

    /** 轻 Markdown → HTML 字符串（先转义再套行内规则，所以不会带进任意 HTML）。 */
    function markdownLiteToHtml(md) {
      const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n')
      const out = []
      let para = []
      let quote = []
      let list = null   // { type: 'ul' | 'ol', items: string[] }
      let code = null   // 代码块行缓冲
      const flushPara = () => { if (para.length) { out.push('<p>' + para.map(noteInlineMd).join('<br>') + '</p>'); para = [] } }
      const flushQuote = () => { if (quote.length) { out.push('<blockquote>' + quote.map(noteInlineMd).join('<br>') + '</blockquote>'); quote = [] } }
      const flushList = () => {
        if (list) { out.push(`<${list.type}>` + list.items.map(i => '<li>' + noteInlineMd(i) + '</li>').join('') + `</${list.type}>`); list = null }
      }
      const flushAll = () => { flushPara(); flushQuote(); flushList() }
      for (const rawLine of lines) {
        const line = rawLine.replace(/\s+$/, '')
        if (code !== null) {
          if (/^\s*```/.test(line)) {
            out.push('<pre><code>' + escapeNoteHtml(code.join('\n')) + '</code></pre>')
            code = null
          } else code.push(rawLine)
          continue
        }
        if (/^\s*```/.test(line)) { flushAll(); code = []; continue }
        if (!line.trim()) { flushAll(); continue }
        let m
        if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
          flushAll()
          const level = Math.min(6, m[1].length + 0)
          out.push(`<h${level}>` + noteInlineMd(escapeNoteHtml(m[2])) + `</h${level}>`)
          continue
        }
        if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) { flushAll(); out.push('<hr>'); continue }
        if ((m = /^\s*>\s?(.*)$/.exec(line))) {
          flushPara(); flushList()
          quote.push(noteInlineMd(escapeNoteHtml(m[1])))
          continue
        }
        if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) {
          flushPara(); flushQuote()
          if (!list || list.type !== 'ul') { flushList(); list = { type: 'ul', items: [] } }
          list.items.push(noteInlineMd(escapeNoteHtml(m[1])))
          continue
        }
        if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) {
          flushPara(); flushQuote()
          if (!list || list.type !== 'ol') { flushList(); list = { type: 'ol', items: [] } }
          list.items.push(noteInlineMd(escapeNoteHtml(m[1])))
          continue
        }
        flushList(); flushQuote()
        para.push(noteInlineMd(escapeNoteHtml(line.trim())))
      }
      if (code !== null) out.push('<pre><code>' + escapeNoteHtml(code.join('\n')) + '</code></pre>')
      flushAll()
      return out.join('')
    }

    /** 把笔记正文渲染进给定容器（阅读视图）。 */
    function renderNoteInto(box, content) {
      box.innerHTML = ''
      const raw = String(content == null ? '' : content)
      if (!raw.trim()) { box.appendChild(h('div', { class: 'wd-note-empty' }, '（这条笔记没有正文）')); return }
      if (noteLooksHtml(raw)) {
        box.appendChild(sanitizeNoteFragment(raw))
      } else {
        const tpl = document.createElement('template')
        tpl.innerHTML = markdownLiteToHtml(raw)
        box.appendChild(tpl.content)
      }
    }

    function buildNoteRendered(content) {
      const box = h('div', { class: 'wd-note-rich' })
      renderNoteInto(box, content)
      return box
    }

    /* ───────────────────────── actions: 主题（这条笔记写到哪去） ───────────────────────── */

    /*
     * 主题是笔记之上的扁平标签层：project.topics = [{ id, name }]，note.topics = [topicId]。
     * 它只回答「这条笔记写到哪去」，层级留给大纲；颜色是另一套独立信号（纯色块，不带语义）。
     * 采纳与打标签是同一个动作：挑选面板底部选主题、资料库批量打主题，走的都是这里的接口。
     */

    /** 一键铺一套骨架主题；用户可以随手改名、删除。 */
    const TOPIC_SEED = ['研究对象', '研究方法', '理论视角', '文献综述', '案例与数据', '局限与展望']

    /** Zotero 默认高亮色 → 色名。颜色没有固定含义，只用来区分色块。 */
    const NOTE_COLOR_NAMES = {
      '#ffd400': '黄', '#ff6666': '红', '#5fb236': '绿', '#2ea8e5': '蓝',
      '#a28ae5': '紫', '#e56eee': '粉', '#f19837': '橙', '#aaaaaa': '灰',
    }

    function noteColorOf(note) {
      const c = note && note.source && note.source.color
      return typeof c === 'string' ? c.trim().toLowerCase() : ''
    }

    function colorLabel(hex) {
      const key = String(hex || '').trim().toLowerCase()
      if (!key) return '无颜色'
      return NOTE_COLOR_NAMES[key] || key
    }

    /** 一个纯色块（颜色只做视觉区分，不带语义）。 */
    function colorSwatch(hex, size = 10) {
      const key = String(hex || '').trim().toLowerCase()
      const el = h('span', { class: 'wd-swatch' + (key ? '' : ' none'), title: colorLabel(key) })
      el.style.width = size + 'px'
      el.style.height = size + 'px'
      if (key) el.style.background = key
      return el
    }

    function projectTopics() {
      const p = S.data.project
      return p && Array.isArray(p.topics) ? p.topics.filter(t => t && typeof t.id === 'string') : []
    }

    function topicById(id) {
      return projectTopics().find(t => t.id === id) || null
    }

    function noteTopicIds(note) {
      return Array.isArray(note && note.topics) ? note.topics.filter(t => typeof t === 'string') : []
    }

    /** 笔记行 / 详情里显示的主题（按项目主题顺序，最多 max 个）。 */
    function noteTopicChips(note, max = 3) {
      const ids = noteTopicIds(note)
      if (!ids.length) return []
      const out = []
      for (const t of projectTopics()) {
        if (!ids.includes(t.id)) continue
        out.push(h('span', { class: 'wd-topic-chip', title: '主题：' + t.name }, t.name))
        if (out.length >= max) break
      }
      return out
    }

    async function saveProjectTopics(next) {
      if (!S.data.project) return []
      const r = await api(`/projects/${S.data.project.id}`, { method: 'PATCH', body: { topics: next } })
      if (r && r.project) S.data.project = r.project
      return projectTopics()
    }

    async function createTopic(name) {
      const clean = String(name || '').replace(/\s+/g, ' ').trim()
      if (!clean) return null
      const hit = projectTopics().find(t => t.name === clean)
      if (hit) return hit
      const next = await saveProjectTopics([...projectTopics().map(t => ({ id: t.id, name: t.name })), { name: clean }])
      return next.find(t => t.name === clean) || null
    }

    async function renameTopic(id, name) {
      const clean = String(name || '').replace(/\s+/g, ' ').trim()
      if (!clean) return false
      await saveProjectTopics(projectTopics().map(t => ({ id: t.id, name: t.id === id ? clean : t.name })))
      return true
    }

    async function deleteTopic(id) {
      await saveProjectTopics(projectTopics().filter(t => t.id !== id).map(t => ({ id: t.id, name: t.name })))
      // 服务端已经把笔记上失效的主题剥掉；本地列表同步清一次，筛选器指向它时回到「全部」
      S.data.notes = S.data.notes.map(n => (noteTopicIds(n).includes(id) ? { ...n, topics: noteTopicIds(n).filter(x => x !== id) } : n))
      for (const nid of Object.keys(S.cache.noteFull)) {
        const full = S.cache.noteFull[nid]
        if (full && noteTopicIds(full).includes(id)) S.cache.noteFull[nid] = { ...full, topics: noteTopicIds(full).filter(x => x !== id) }
      }
      if (S.ui.noteTopicFilter === id) S.ui.noteTopicFilter = ''
    }

    async function seedTopics() {
      const cur = projectTopics()
      const have = new Set(cur.map(t => t.name))
      const add = TOPIC_SEED.filter(n => !have.has(n))
      if (!add.length) return 0
      await saveProjectTopics([...cur.map(t => ({ id: t.id, name: t.name })), ...add.map(name => ({ name }))])
      return add.length
    }

    /** 批量打 / 取消主题：只动主题，不改笔记的更新时间（否则「最近更新」排序会被打乱）。 */
    async function batchSetNoteTopics(noteIds, { add = [], remove = [] } = {}) {
      if (!S.data.project || !noteIds.length) return { changed: 0 }
      const r = await api(`/projects/${S.data.project.id}/notes/topics`, { method: 'POST', body: { noteIds, add, remove } })
      const byId = new Map((r.notes || []).map(n => [n.id, n]))
      S.data.notes = S.data.notes.map(n => (byId.has(n.id) ? { ...n, topics: byId.get(n.id).topics || [] } : n))
      for (const [id, n] of byId) {
        if (S.cache.noteFull[id]) S.cache.noteFull[id] = { ...S.cache.noteFull[id], topics: n.topics || [] }
      }
      return r
    }

    /** 给一批笔记打 / 取消主题（单条与批量共用）。 */
    function openTopicAssignModal(noteIds, opts = {}) {
      const ids = [...new Set((noteIds || []).filter(Boolean))]
      if (!ids.length || !S.data.project) return
      const notes = ids.map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      if (!notes.length) return
      const want = { add: new Set(), remove: new Set() }
      const body = h('div', { class: 'wd-topic-assign' })
      const nameInput = h('input', { class: 'wd-input', placeholder: '新建主题（回车添加）…', style: { flex: '1', minWidth: '140px' } })
      const status = h('div', { class: 'wd-form-hint' })
      const paint = () => {
        body.innerHTML = ''
        const topics = projectTopics()
        const chips = topics.map(t => {
          const have = notes.filter(n => noteTopicIds(n).includes(t.id)).length
          const desired = want.add.has(t.id) ? 'all' : want.remove.has(t.id) ? 'none' : have === notes.length ? 'all' : have > 0 ? 'some' : 'none'
          return h('button', {
            class: 'wd-chip wd-topic-pick' + (desired === 'all' ? ' on' : '') + (desired === 'some' ? ' half' : ''),
            title: desired === 'all' ? '已选：再点一次取消'
              : desired === 'some' ? `${have}/${notes.length} 条笔记已有这个主题：点一下全部打上`
                : '点击给这些笔记打上这个主题',
            onClick: () => {
              if (desired === 'all') { want.add.delete(t.id); want.remove.add(t.id) }
              else { want.remove.delete(t.id); want.add.add(t.id) }
              paint()
            },
          }, t.name, desired === 'some' ? h('span', { class: 'wd-topic-count' }, `${have}/${notes.length}`) : null)
        })
        appendChildren(body, [
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, `给 ${notes.length} 条笔记打主题（可多选，再点一次取消）。主题只回答「这条写到哪去」，层级留给大纲。`),
          topics.length
            ? h('div', { class: 'wd-chips' }, chips)
            : h('div', { class: 'wd-empty', style: { padding: '14px 0' } }, '这个项目还没有主题。\n在下面新建一个，或点「管理主题…」铺一套骨架主题。'),
          h('div', { class: 'wd-topic-new' },
            nameInput,
            h('button', { class: 'wd-btn wd-btn-sm', onClick: addNew }, ic('plus', 12), '新建主题'),
            h('button', { class: 'wd-linkbtn', onClick: () => openTopicManager({ onClose: paint }) }, '管理主题…'),
          ),
          status,
        ])
      }
      const addNew = async () => {
        const name = nameInput.value.trim()
        if (!name) return
        try {
          const t = await createTopic(name)
          if (t) {
            want.remove.delete(t.id)
            want.add.add(t.id)
            nameInput.value = ''
            status.textContent = `已新建主题「${t.name}」，点「应用」后生效`
          }
        } catch (e) {
          status.textContent = '新建主题失败：' + (e && e.message ? e.message : String(e))
        }
        paint()
      }
      nameInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addNew() }
      })
      paint()
      const apply = async () => {
        try {
          const r = await batchSetNoteTopics(ids, { add: [...want.add], remove: [...want.remove] })
          closeModal()
          toast(r.changed ? `已更新 ${r.changed} 条笔记的主题` : '主题没有变化')
          if (opts.onDone) opts.onDone()
          else refreshRegion('lib')
        } catch (e) {
          status.textContent = '保存失败：' + (e && e.message ? e.message : String(e))
        }
      }
      showModal({
        title: opts.title || `打主题（${notes.length} 条笔记）`,
        width: 520,
        content: body,
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: apply }, '应用'),
        ],
      })
    }

    /** 主题管理：新建 / 改名 / 删除 / 一键铺骨架主题。 */
    function openTopicManager(opts = {}) {
      if (!S.data.project) return
      const body = h('div', { class: 'wd-topic-mgr' })
      const status = h('div', { class: 'wd-form-hint' })
      const nameInput = h('input', { class: 'wd-input', placeholder: '新主题名称…', style: { flex: '1', minWidth: '140px' } })
      const paint = () => {
        body.innerHTML = ''
        const topics = projectTopics()
        const rows = topics.map(t => {
          const input = h('input', { class: 'wd-input', value: t.name, style: { flex: '1', minWidth: '120px' } })
          const count = S.data.notes.filter(n => noteTopicIds(n).includes(t.id)).length
          const run = async (fn, okText) => {
            try { await fn(); status.textContent = okText } catch (e) { status.textContent = '操作失败：' + (e && e.message ? e.message : String(e)) }
            paint()
          }
          return h('div', { class: 'wd-topic-row' },
            input,
            h('span', { class: 'wd-faint wd-topic-n' }, `${count} 条`),
            h('button', {
              class: 'wd-btn wd-btn-sm',
              onClick: () => {
                const next = input.value.replace(/\s+/g, ' ').trim()
                if (!next) { status.textContent = '名称不能为空'; return }
                if (next === t.name) { status.textContent = '名称没有变化'; return }
                run(() => renameTopic(t.id, next), `已改名为「${next}」`)
              },
            }, '改名'),
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-danger',
              title: '只删除主题本身：笔记不会删，只是失去这个主题',
              onClick: async () => {
                const ok = await confirmDialog({
                  title: '删除主题',
                  message: `确定删除主题「${t.name}」吗？\n${count} 条笔记会失去这个主题（笔记本身不会删）。`,
                  confirmText: '删除主题',
                  danger: true,
                })
                if (ok) run(() => deleteTopic(t.id), '已删除')
              },
            }, '删除'),
          )
        })
        appendChildren(body, [
          topics.length ? h('div', null, rows) : h('div', { class: 'wd-empty', style: { padding: '12px 0' } }, '还没有主题。'),
          h('div', { class: 'wd-topic-new' },
            nameInput,
            h('button', { class: 'wd-btn wd-btn-sm', onClick: add }, ic('plus', 12), '添加'),
          ),
          h('div', { class: 'wd-topic-new' },
            h('button', {
              class: 'wd-btn wd-btn-sm',
              title: '铺一套常用骨架主题：' + TOPIC_SEED.join(' / '),
              onClick: async () => {
                try {
                  const n = await seedTopics()
                  status.textContent = n ? `已添加 ${n} 个骨架主题` : '骨架主题都已经存在'
                } catch (e) {
                  status.textContent = '添加失败：' + (e && e.message ? e.message : String(e))
                }
                paint()
              },
            }, '铺一套骨架主题'),
            status,
          ),
        ])
      }
      const add = async () => {
        const name = nameInput.value.trim()
        if (!name) return
        try {
          const t = await createTopic(name)
          nameInput.value = ''
          status.textContent = t ? `已添加「${t.name}」` : ''
        } catch (e) {
          status.textContent = '添加失败：' + (e && e.message ? e.message : String(e))
        }
        paint()
      }
      nameInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); add() }
      })
      paint()
      showModal({
        title: '管理主题',
        width: 560,
        content: body,
        onClose: () => {
          if (opts.onClose) opts.onClose()
          if (!opts.keepList) refreshRegion('lib')
        },
        footer: [h('button', { class: 'wd-btn wd-btn-primary', onClick: () => closeModal() }, '完成')],
      })
    }

    /* ───────────────────────── actions: open externally ───────────────────────── */

    async function openExternal(kind, id) {
      if (!S.data.project) return
      try {
        const r = await api(`/projects/${S.data.project.id}/open`, { method: 'POST', body: { kind, id } })
        if (r && r.note) {
          const idx = S.data.notes.findIndex(n => n.id === r.note.id)
          if (idx >= 0) S.data.notes[idx] = r.note
          closeModal(true)
          render()
          toast('已读取默认应用中的修改并同步到笔记，随后用默认应用打开')
        } else if (r && r.mode === 'zotero') toast('已在 Zotero 中打开')
        else if (r && r.mode === 'default-app') toast('已用默认应用打开')
      } catch (e) { toast('打开失败：' + e.message, 'err') }
    }

    /* ───────────────────────── actions: files ───────────────────────── */

    function kindLabel(kind) {
      switch (kind) {
        case 'docx': return 'Word'
        case 'doc': return 'Word'
        case 'image': return '图片'
        case 'markdown': return 'Markdown'
        case 'txt': return '文本'
        case 'pdf': return 'PDF'
        case 'audio': return '音频'
        case 'video': return '视频'
        default: return (kind || '文件').toString().toUpperCase()
      }
    }

    function isIgnoredLocalFile(f) {
      const rel = f.webkitRelativePath || f.name || ''
      const parts = rel.split('/')
      const base = parts[parts.length - 1] || ''
      if (!base) return true
      if (base === '.DS_Store' || base === 'Thumbs.db' || /^~\$/.test(base) || base.startsWith('.')) return true
      if (parts.some(p => p === '.git' || p === 'node_modules' || p === '.Trash' || p === '__MACOSX')) return true
      return false
    }

    function pickFiles(folder = false) {
      if (!S.data.project || S.transient._importingFiles) return
      const input = h('input', { type: 'file', multiple: true, style: { display: 'none' } })
      if (folder) {
        input.setAttribute('webkitdirectory', '')
        input.setAttribute('directory', '')
        input.webkitdirectory = true
      }
      document.body.appendChild(input)
      input.addEventListener('change', async () => {
        const list = [...input.files]
        input.remove()
        if (!list.length) return
        await importFileList(list, folder)
      })
      input.click()
    }

    const UPLOAD_CONCURRENCY = 3

    async function importFileList(fileList, fromFolder) {
      if (!S.data.project || S.transient._importingFiles) return
      const items = []
      for (const f of fileList) {
        if (isIgnoredLocalFile(f)) continue
        const rel = fromFolder ? (f.webkitRelativePath || f.name) : f.name
        items.push({ file: f, relPath: rel })
      }
      if (!items.length) { toast('没有可导入的文件', 'warn'); return }
      S.transient._importingFiles = true
      const beforeIds = new Set((S.data.files || []).map(f => f.id))
      let cancelled = false
      const controllers = new Set()
      const progress = { done: 0, total: items.length, name: items[0].relPath, cancelling: false, cancel: null }
      progress.cancel = () => {
        if (cancelled) return
        cancelled = true
        progress.cancelling = true
        progress.name = '正在取消…'
        for (const ac of controllers) { try { ac.abort() } catch { /* ignore */ } }
        refresh()
      }
      S.transient.importProgress = progress
      const note = progressToast({ title: `正在上传资料 0/${items.length}`, onCancel: () => progress.cancel() })
      const refresh = () => {
        note.update(progress.done, progress.total, `正在上传资料 ${progress.done}/${progress.total}\n${progress.name}`)
        if (S.ui.mode === 'library' && S.ui.libTab === 'files') refreshRegion('lib')
      }
      refresh()
      let ok = 0
      const failures = []
      let next = 0
      const worker = async () => {
        while (next < items.length && !cancelled) {
          const it = items[next++]
          progress.name = it.relPath
          refresh()
          const ac = new AbortController()
          controllers.add(ac)
          try {
            await uploadFileRaw(it.file, it.relPath, ac.signal)
            ok++
          } catch (e) {
            if (cancelled || (e && e.name === 'AbortError')) return
            failures.push(`${it.relPath}：${e.message}`)
          } finally {
            controllers.delete(ac)
            progress.done++
            refresh()
          }
        }
      }
      try {
        await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, items.length) }, () => worker()))
        // 取消后给服务端一点时间把已断开的在途请求收尾；提示里的“已导入”数以最终列表为准。
        if (cancelled) await new Promise(r => setTimeout(r, 400))
        const r = await api(`/projects/${S.data.project.id}/files`)
        S.data.files = r.files || []
      } catch (e) {
        toast('刷新资料列表失败：' + e.message, 'err')
      } finally {
        S.transient._importingFiles = false
        S.transient.importProgress = null
        note.dismiss()
        refreshChapterView()
      }
      if (cancelled) {
        const landed = Math.max(ok, (S.data.files || []).filter(f => !beforeIds.has(f.id)).length)
        toast(landed ? `已取消：${landed} 个文件已导入，其余未导入` : '已取消导入', landed ? '' : 'warn')
      }
      else if (ok && !failures.length) toast(fromFolder ? `已导入文件夹中的 ${ok} 个文件` : `已导入 ${ok} 个文件`)
      else if (ok && failures.length) toast(`已导入 ${ok} 个文件，${failures.length} 个失败（${failures[0]}）`, 'warn')
      else if (failures.length) toast(`导入失败：${failures[0]}`, 'err')
    }

    async function uploadFileRaw(file, relPath, signal) {
      if (!S.data.project) return
      const qs = new URLSearchParams({ name: file.name, relPath: relPath || file.name, mime: file.type || '' })
      const url = `${BASE}/projects/${S.data.project.id}/files/raw-upload?${qs.toString()}`
      let res
      try {
        res = await fetch(url, { method: 'POST', body: file, credentials: 'same-origin', signal })
      } catch (e) {
        if (e && e.name === 'AbortError') throw e
        throw new Error('网络错误或文件过大')
      }
      if (!res.ok) {
        let msg = ''
        try {
          const txt = await res.text()
          try { const j = JSON.parse(txt); msg = j.error || j.message || txt } catch { msg = txt }
        } catch { /* ignore */ }
        throw new Error(msg || `上传失败（${res.status}）`)
      }
      return res.json()
    }

    function fileRawUrl(file) {
      return `${BASE}/projects/${S.data.project.id}/files/${file.id}/raw`
    }

    function openFileModal(fileId) {
      const file = S.data.files.find(f => f.id === fileId)
      if (!file) return
      const body = h('div', null)
      const status = h('span', { class: 'wd-form-hint' })
      if (file.kind === 'image') {
        const wrap = h('div', { class: 'wd-mediawrap' }, '加载图片中…')
        body.appendChild(wrap)
        api(`/projects/${S.data.project.id}/files/${file.id}/raw`, { raw: true })
          .then(res => res.blob())
          .then(blob => {
            const url = URL.createObjectURL(blob)
            wrap.innerHTML = ''
            wrap.appendChild(h('img', { src: url, alt: file.name }))
          })
          .catch(e => { wrap.textContent = '图片加载失败：' + e.message })
      } else if (file.kind === 'audio') {
        const wrap = h('div', { class: 'wd-mediawrap' })
        wrap.appendChild(h('audio', { controls: true, preload: 'metadata', src: fileRawUrl(file) }))
        body.appendChild(wrap)
      } else if (file.kind === 'video') {
        const wrap = h('div', { class: 'wd-mediawrap' })
        wrap.appendChild(h('video', { controls: true, preload: 'metadata', src: fileRawUrl(file) }))
        body.appendChild(wrap)
      } else if (file.kind === 'pdf') {
        const wrap = h('iframe', { class: 'wd-pdfwrap', src: fileRawUrl(file), title: file.name })
        body.appendChild(wrap)
        if (file.hasText || file.text) {
          body.appendChild(h('div', { class: 'wd-form-hint', style: { marginTop: '8px' } }, '已提取 PDF 文字，可用于导入章节大纲；如需完整阅读或批注，请点击「用默认应用打开」。'))
        }
      } else if (file.kind === 'docx' || file.kind === 'markdown' || file.kind === 'txt' || file.kind === 'doc' || file.hasText || file.text) {
        const hasText = Boolean(file.hasText || file.text)
        body.appendChild(h('div', { class: 'wd-form-hint', style: { marginBottom: '6px' } },
          hasText ? `已提取的可编辑文字（${fmtSize(file.size)}）—— 可用于导入大纲或复制片段到笔记：` : `文件类型：${kindLabel(file.kind)}（未提取文字，可用默认应用打开查看）`))
        const pre = h('pre', { class: 'wd-filepre' }, file.text || (hasText ? '加载文字中…' : '（无文字内容）'))
        body.appendChild(pre)
        if (!file.text && file.id && hasText) {
          api(`/projects/${S.data.project.id}/files/${file.id}/text`)
            .then(r => { pre.textContent = r.text || '（无文字内容）' })
            .catch(e => { pre.textContent = '读取文字失败：' + e.message })
        }
      } else {
        body.appendChild(h('div', { class: 'wd-form-hint' }, `文件类型：${kindLabel(file.kind)}（${fmtSize(file.size)}），不支持内置预览，请点击「用默认应用打开」查看。`))
      }
      const canOutline = file.kind === 'docx' || file.kind === 'markdown' || file.kind === 'txt' || (file.kind === 'pdf' && Boolean(file.hasText || file.text))
      const footer = [
        h('button', { class: 'wd-btn wd-btn-danger', style: { marginRight: 'auto' }, onClick: async () => {
          const ok = await confirmDialog({ title: '删除资料', message: `确定删除资料「${file.name}」吗？`, confirmText: '删除', danger: true })
          if (!ok) return
          try {
            const r = await api(`/projects/${S.data.project.id}/files/${file.id}`, { method: 'DELETE' })
            S.data.files = S.data.files.filter(f => f.id !== file.id)
            if (r && Array.isArray(r.chapters)) { S.data.outline = r.chapters; markOutlineSynced() }
            if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
            closeAllModals()
            refreshChapterView()
            toast('资料已删除（原文件已备份到项目 .trash 目录）')
          } catch (e) { status.textContent = e.message; status.className = 'wd-err-text' }
        } }, '删除'),
        status,
        canOutline ? h('button', { class: 'wd-btn', onClick: async () => {
          try {
            if (!(await flushSave())) { status.textContent = '当前大纲尚未保存成功，请先处理保存问题'; status.className = 'wd-err-text'; return }
            const r = await api(`/projects/${S.data.project.id}/outline/import`, { method: 'POST', body: { fileId: file.id, mode: S.data.outline.length ? 'append' : 'replace', baseRevision: S.data.outlineRevision } })
            S.data.outline = r.chapters
            markOutlineSynced()
            if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
            setSaveState('saved')
            closeModal(true)
            refreshChapterView()
            toast(`已从资料导入 ${r.imported} 个章节`)
          } catch (e) {
            status.textContent = e.message
            status.className = 'wd-err-text'
            if (e && e.code === 'OUTLINE_CONFLICT') { try { const latest = await api(`/projects/${S.data.project.id}/outline`); S.data.outline = latest.chapters || []; S.data.outlineRevision = latest.revision || 0; markOutlineSynced(); refreshChapterView() } catch { /* ignore */ } }
          }
        } }, '导入为章节大纲') : null,
        h('button', { class: 'wd-btn', onClick: () => openExternal('file', file.id) }, ic('external', 13), '用默认应用打开'),
        h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
      ]
      showModal({ title: file.name, width: 760, content: body, footer })
    }

    /* ───────────────────────── actions: refs ───────────────────────── */

    const REF_TYPE_LABELS = {
      journalArticle: '期刊论文',
      magazineArticle: '杂志文章',
      newspaperArticle: '报纸文章',
      book: '图书',
      bookSection: '图书章节',
      conferencePaper: '会议论文',
      thesis: '学位论文',
      report: '报告',
      webpage: '网页',
      manuscript: '手稿',
      letter: '信件',
      interview: '访谈',
      presentation: '演示文稿',
      computerProgram: '软件',
      dataset: '数据集',
      document: '文档',
      standard: '标准',
      patent: '专利',
      encyclopediaArticle: '百科条目',
      dictionaryEntry: '词典条目',
      artwork: '艺术作品',
      audioRecording: '录音',
      videoRecording: '视频',
      podcast: '播客',
      blogPost: '博客文章',
      forumPost: '论坛帖子',
      preprint: '预印本',
      annotation: '批注',
      note: '笔记',
      attachment: '附件',
    }

    function refTypeLabel(itemType) {
      return REF_TYPE_LABELS[itemType] || itemType || '文献'
    }

    /** Zotero 日期原样可能是 2017 / 2017-5 / 2017-5-1 / 2017-05-01 12:00:00，统一成 2017 / 2017-05 / 2017-05-01。 */
    function fmtRefDate(date) {
      const s = String(date || '').trim()
      if (!s) return 'n.d.'
      let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s)
      if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
      m = /^(\d{4})[-/.](\d{1,2})$/.exec(s)
      if (m) return `${m[1]}-${m[2].padStart(2, '0')}`
      m = /^(\d{4})/.exec(s)
      if (m) return m[1]
      return s
    }

    function refYear(ref) {
      const m = /(\d{4})/.exec(String((ref && ref.date) || ''))
      return m ? Number(m[1]) : 0
    }

    function openRefModal(refKey) {
      const ref = S.data.refs.find(r => r.key === refKey)
      if (!ref) return
      const authors = (ref.creators || []).map(c => (c.lastName && c.firstName ? `${c.lastName} ${c.firstName}` : c.lastName || c.name || c.firstName || '')).filter(Boolean).join('; ')
      const row = (k, v) => (v ? h('div', { class: 'row' }, h('span', { class: 'k' }, k), String(v)) : null)
      showModal({
        title: '文献详情',
        width: 620,
        content: h('div', { class: 'wd-refdetail' },
          row('标题：', ref.title),
          row('作者：', authors),
          row('年份：', fmtRefDate(ref.date)),
          row('来源：', ref.publication || ref.publisher),
          row('卷期页：', [ref.volume, ref.issue, ref.pages].filter(Boolean).join(' / ')),
          row('类型：', refTypeLabel(ref.itemType)),
          row('DOI：', ref.DOI),
          row('Zotero 键：', ref.key),
          row('标签：', (ref.tags || []).join('；')),
          ref.abstractNote ? h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'k' }, '摘要：'), h('div', null, ref.abstractNote)) : null,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => openExternal('ref', ref.key) }, ic('external', 13), '在 Zotero 中打开'),
        ],
      })
    }

    /** Insert [[cite:KEY]] at the draft caret (falls back to the end of the chapter). */
    function insertCitation(key) {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) { toast('请先选择一个章节', 'warn'); return }
      const chapter = hit.node
      const ta = document.querySelector('.wd-draft')
      const cur = String(chapter.draft || '')
      const focused = ta && document.activeElement === ta
      const pos = focused ? ta.selectionStart : (S.transient.caret && S.transient.caret.chapterId === chapter.id ? S.transient.caret.start : cur.length)
      const marker = `[[cite:${key}]]`
      chapter.draft = cur.slice(0, pos) + marker + cur.slice(pos)
      let addedToPool = false
      if (Array.isArray(chapter.refKeys) && chapter.refKeys.length && !chapter.refKeys.includes(key)) {
        chapter.refKeys = [...chapter.refKeys, key]
        addedToPool = true
      }
      scheduleSave()
      refreshChapterView()
      const ta2 = document.querySelector('.wd-draft')
      const caret = pos + marker.length
      if (ta2) {
        ta2.focus()
        ta2.setSelectionRange(caret, caret)
        S.transient.caret = { chapterId: chapter.id, start: caret, end: caret }
      }
      toast(addedToPool ? '已插入引用，并加入本章可引文献' : '已插入引用')
    }

    async function syncRefsFromZotero() {
      if (!S.data.project || S.transient._syncingRefs) return
      S.transient._syncingRefs = true
      toast('正在同步 Zotero 文献…')
      try {
        const r = await api(`/projects/${S.data.project.id}/sync`, { method: 'POST', body: {} })
        S.data.refs = r.refs || []
        S.data.project.lastSyncAt = r.lastSyncAt
        refreshChapterView()
        toast(`已同步 ${r.count} 条文献`)
      } catch (e) { toast('同步失败：' + e.message, 'err') } finally { S.transient._syncingRefs = false }
    }

    /* ───────────────────────── cite picker（正文输入 [[ 触发） ───────────────────────── */

    let pickerEl = null
    let pickerBlurTimer = null

    function closeCitePicker() {
      if (pickerBlurTimer) { clearTimeout(pickerBlurTimer); pickerBlurTimer = null }
      if (pickerEl) { pickerEl.remove(); pickerEl = null }
      S.transient.picker = null
    }

    function pickerMatches(query) {
      const q = String(query || '').trim().toLowerCase()
      const list = S.data.refs.filter(r => {
        if (!q) return true
        const authors = (r.creators || []).map(c => `${c.lastName || ''} ${c.firstName || ''} ${c.name || ''}`).join(' ')
        return `${r.title || ''} ${authors} ${r.date || ''} ${r.key} ${r.publication || ''}`.toLowerCase().includes(q)
      })
      return list.slice(0, 12)
    }

    /** Pixel offset of the caret inside a textarea, measured with a hidden mirror element. */
    function caretCoords(ta, pos) {
      const cs = getComputedStyle(ta)
      const mirror = document.createElement('div')
      const props = ['boxSizing', 'width', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'textTransform', 'wordSpacing', 'tabSize', 'textIndent', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth']
      for (const k of props) mirror.style[k] = cs[k]
      mirror.style.position = 'fixed'
      mirror.style.left = '-99999px'
      mirror.style.top = '0'
      mirror.style.visibility = 'hidden'
      mirror.style.whiteSpace = 'pre-wrap'
      mirror.style.wordBreak = 'break-word'
      mirror.style.overflowWrap = 'break-word'
      mirror.style.height = 'auto'
      mirror.style.overflow = 'hidden'
      mirror.textContent = ta.value.slice(0, pos)
      const marker = document.createElement('span')
      marker.textContent = '\u200b'
      mirror.appendChild(marker)
      document.body.appendChild(mirror)
      const out = { left: marker.offsetLeft, top: marker.offsetTop, height: parseFloat(cs.lineHeight) || marker.offsetHeight || 20 }
      mirror.remove()
      return out
    }

    function drawCitePicker(ta) {
      const p = S.transient.picker
      if (!p || !ta) return
      if (!pickerEl) {
        pickerEl = h('div', { class: 'wd-citepicker', role: 'listbox' })
        document.body.appendChild(pickerEl)
      }
      pickerEl.innerHTML = ''
      pickerEl.appendChild(h('div', { class: 'wd-cp-head' },
        h('span', null, p.query ? `搜索「${p.query}」` : '选择要引用的文献'),
        h('span', { class: 'grow' }),
        h('span', { class: 'wd-faint' }, '↑↓ 选择 · Enter 插入 · Esc 关闭'),
      ))
      if (!p.items.length) {
        pickerEl.appendChild(h('div', { class: 'wd-cp-empty' }, S.data.refs.length ? '没有匹配的文献' : '项目文献池为空，请先到「资料库 · 文献」同步'))
      } else {
        p.items.forEach((r, i) => {
          const authors = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean).slice(0, 2).join(', ')
          pickerEl.appendChild(h('div', {
            class: 'wd-cp-item' + (i === p.index ? ' on' : ''),
            role: 'option',
            onMousedown: e => { e.preventDefault(); pickCite(ta, r) },
          },
            h('div', { class: 't' }, r.title || r.key),
            h('div', { class: 's' }, `${authors || '佚名'} · ${r.date || 'n.d.'} · ${r.key}`),
          ))
        })
      }
      const rect = ta.getBoundingClientRect()
      const c = caretCoords(ta, ta.selectionStart)
      const w = pickerEl.offsetWidth || 360
      const hgt = pickerEl.offsetHeight || 220
      const left = Math.max(8, Math.min(rect.left + c.left - ta.scrollLeft, window.innerWidth - w - 8))
      let top = rect.top + c.top - ta.scrollTop + c.height + 6
      if (top + hgt > window.innerHeight - 8) top = Math.max(8, rect.top + c.top - ta.scrollTop - hgt - 6)
      pickerEl.style.left = `${Math.round(left)}px`
      pickerEl.style.top = `${Math.round(top)}px`
    }

    /** Re-evaluate the unclosed [[ token before the caret: open, update or close the picker. */
    function updateCitePicker(ta) {
      const chapterId = S.ui.selectedChapterId
      if (!ta || !chapterId || !S.data.project) { closeCitePicker(); return }
      if (ta.selectionStart !== ta.selectionEnd) { closeCitePicker(); return }
      const pos = ta.selectionStart
      const before = ta.value.slice(0, pos)
      const m = /\[\[([^\[\]\n]*)$/.exec(before)
      if (!m) { closeCitePicker(); return }
      const raw = m[1]
      const hasPrefix = /^cite:/i.test(raw)
      const body = hasPrefix ? raw.slice(5) : raw
      const parts = body.split(/[,，;；]/)
      const query = parts[parts.length - 1].trim()
      // Keys already typed after `cite:` are kept; the new pick is appended to them.
      const existing = hasPrefix ? parts.slice(0, -1).map(s => s.trim()).filter(Boolean) : []
      const items = pickerMatches(query)
      const keepIndex = S.transient.picker && S.transient.picker.query === query ? Math.min(S.transient.picker.index, Math.max(0, items.length - 1)) : 0
      S.transient.picker = { chapterId, tokenStart: pos - m[0].length, query, existing, items, index: keepIndex }
      drawCitePicker(ta)
    }

    function pickCite(ta, ref) {
      const p = S.transient.picker
      if (!p || !ref) return
      const keys = [...new Set([...p.existing, ref.key])]
      const marker = `[[cite:${keys.join(',')}]]`
      const pos = ta.selectionStart
      const next = ta.value.slice(0, p.tokenStart) + marker + ta.value.slice(pos)
      ta.value = next
      const hit = findChapter(S.data.outline, p.chapterId)
      if (hit) {
        hit.node.draft = next
        const pool = Array.isArray(hit.node.refKeys) ? hit.node.refKeys : []
        if (pool.length && keys.some(k => !pool.includes(k))) hit.node.refKeys = [...new Set([...pool, ...keys])]
        scheduleSave()
      }
      const caret = p.tokenStart + marker.length
      closeCitePicker()
      ta.focus()
      ta.setSelectionRange(caret, caret)
      S.transient.caret = { chapterId: p.chapterId, start: caret, end: caret }
      refreshDraftMeta()
    }

    /** Keyboard handling while the picker is open; returns true when the key was consumed. */
    function citePickerKey(e, ta) {
      const p = S.transient.picker
      if (!p) return false
      if (e.key === 'Escape') { e.preventDefault(); closeCitePicker(); return true }
      const n = p.items.length
      if (e.key === 'ArrowDown') { e.preventDefault(); if (n) { p.index = (p.index + 1) % n; drawCitePicker(ta) } return true }
      if (e.key === 'ArrowUp') { e.preventDefault(); if (n) { p.index = (p.index - 1 + n) % n; drawCitePicker(ta) } return true }
      if (e.key === 'Enter' || e.key === 'Tab') {
        if (!n) return false
        e.preventDefault()
        pickCite(ta, p.items[Math.min(p.index, n - 1)])
        return true
      }
      return false
    }

    function blurCitePicker() {
      if (pickerBlurTimer) clearTimeout(pickerBlurTimer)
      pickerBlurTimer = setTimeout(closeCitePicker, 150)
    }

    /** ⌘K：在正文光标处插入「[[」并立即唤起文献选择器（有选区时替换选区）。 */
    function openCitePickerAtCaret() {
      if (!S.data.project) return
      const ta = rootEl ? rootEl.querySelector('.wd-draft') : document.querySelector('.wd-draft')
      const chapterId = S.ui.selectedChapterId
      if (!ta || !chapterId) { toast('先在大纲选择一个章节，并在正文里点一下', 'warn'); return }
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const start = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length
      const end = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : start
      const next = ta.value.slice(0, start) + '[[' + ta.value.slice(end)
      ta.value = next
      hit.node.draft = next
      scheduleSave()
      const caret = start + 2
      ta.focus()
      ta.setSelectionRange(caret, caret)
      S.transient.caret = { chapterId, start: caret, end: caret }
      S.transient.sel = null
      refreshDraftMeta()
      updateReviseBtn()
      updateCitePicker(ta)
    }

    /* ───────────────────────── actions: outline ───────────────────────── */

    function addChapter(parentId = null) {
      if (!S.data.project) return
      const node = newChapter('新章节')
      if (parentId) {
        const hit = findChapter(S.data.outline, parentId)
        if (!hit) return
        hit.node.children = hit.node.children || []
        hit.node.children.push(node)
        S.ui.collapsed[parentId] = false
      } else {
        S.data.outline.push(node)
      }
      S.ui.selectedChapterId = node.id
      if (typeof syncSbPaneForChapter === 'function') syncSbPaneForChapter(node)
      S.transient.preview = null
      scheduleSave()
      refreshChapterView()
      setTimeout(() => { const inp = document.querySelector('.wd-chapter-title'); if (inp) { inp.focus(); inp.select() } }, 40)
    }

    function deleteChapter(chapterId) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      confirmDialog({ title: '删除章节', message: `确定删除章节「${hit.node.title}」${hit.node.children?.length ? `及其 ${hit.node.children.length} 个子章节` : ''}吗？\n（该操作会随自动保存生效；需要找回时可从历史版本恢复）`, confirmText: '删除', danger: true }).then(ok => {
        if (!ok) return
        const again = findChapter(S.data.outline, chapterId)
        if (!again) return
        again.siblings.splice(again.index, 1)
        if (S.ui.selectedChapterId === chapterId) {
          const flat = flatten(S.data.outline)
          S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
          if (typeof syncSbPaneForChapter === 'function') syncSbPaneForChapter(findChapter(S.data.outline, S.ui.selectedChapterId)?.node || null)
        }
        if (S.transient.preview && S.transient.preview.chapterId === chapterId) S.transient.preview = null
        scheduleSave()
        refreshChapterView()
      })
    }

    function moveChapter(chapterId, dir) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const j = hit.index + dir
      if (j < 0 || j >= hit.siblings.length) return
      const arr = hit.siblings
      ;[arr[hit.index], arr[j]] = [arr[j], arr[hit.index]]
      scheduleSave()
      refreshChapterView()
      setTimeout(focusOutlineRow, 20)
    }

    /** id 是否等于 maybeChildId，或它位于 id 的子树里。 */
    function isDescendantOrSelf(id, maybeChildId) {
      const hit = findChapter(S.data.outline, id)
      if (!hit) return false
      if (id === maybeChildId) return true
      return flatten(hit.node.children || []).some(x => x.node.id === maybeChildId)
    }

    /** 拖拽落点：before / after 放到目标同级，inside 放进目标成为最后一个子章节。 */
    function moveChapterTo(id, targetId, position) {
      if (!S.data.project || !id || !targetId || id === targetId) return false
      if (isDescendantOrSelf(id, targetId)) { toast('不能把章节移到它自己的子章节里', 'warn'); return false }
      const src = findChapter(S.data.outline, id)
      if (!src || !findChapter(S.data.outline, targetId)) return false
      const node = src.node
      src.siblings.splice(src.index, 1)
      const tgt = findChapter(S.data.outline, targetId)
      if (!tgt) return false
      if (position === 'inside') {
        tgt.node.children = tgt.node.children || []
        tgt.node.children.push(node)
        S.ui.collapsed[targetId] = false
      } else {
        tgt.siblings.splice(position === 'before' ? tgt.index : tgt.index + 1, 0, node)
      }
      scheduleSave()
      refreshChapterView()
      const verb = position === 'inside' ? '移入' : position === 'before' ? '移到上方' : '移到下方'
      toast(`「${node.title || '未命名章节'}」已${verb}「${tgt.node.title || '未命名章节'}」`)
      return true
    }

    function addSiblingChapter(chapterId) {
      if (!S.data.project) return
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const node = newChapter('新章节')
      hit.siblings.splice(hit.index + 1, 0, node)
      S.ui.selectedChapterId = node.id
      if (typeof syncSbPaneForChapter === 'function') syncSbPaneForChapter(node)
      S.transient.preview = null
      scheduleSave()
      refreshChapterView()
      setTimeout(() => { const inp = document.querySelector('.wd-chapter-title'); if (inp) { inp.focus(); inp.select() } }, 40)
    }

    /** 展开某个章节的所有祖先（键盘切换章节时保证目标行可见）。 */
    function expandAncestors(chapterId) {
      const walk = (nodes, chain) => {
        for (const n of nodes || []) {
          if (n.id === chapterId) { for (const a of chain) S.ui.collapsed[a.id] = false; return true }
          if (n.children && n.children.length && walk(n.children, [...chain, n])) return true
        }
        return false
      }
      walk(S.data.outline, [])
    }

    function selectChapter(chapterId, keepFocusInOutline = false) {
      if (S.ui.selectedChapterId === chapterId) return
      S.ui.selectedChapterId = chapterId
      S.transient.peek = null
      S.transient.sbCardId = null
      if (typeof syncSbPaneForChapter === 'function') syncSbPaneForChapter(findChapter(S.data.outline, chapterId)?.node || null)
      S.transient.sel = null
      S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
      refreshChapterView()
      setTimeout(keepFocusInOutline ? focusOutlineRow : focusSelectedChapter, 20)
    }

    /** ⌥↑ / ⌥↓：按大纲顺序切换到上一章 / 下一章。 */
    function selectAdjacentChapter(dir, keepFocusInOutline = false) {
      const flat = flatten(S.data.outline)
      if (!flat.length) return
      const i = flat.findIndex(x => x.node.id === S.ui.selectedChapterId)
      const j = i < 0 ? 0 : Math.min(flat.length - 1, Math.max(0, i + dir))
      const id = flat[j].node.id
      if (id === S.ui.selectedChapterId) { if (keepFocusInOutline) focusOutlineRow(); return }
      expandAncestors(id)
      S.ui.selectedChapterId = id
      S.transient.peek = null
      S.transient.sbCardId = null
      if (typeof syncSbPaneForChapter === 'function') syncSbPaneForChapter(findChapter(S.data.outline, id)?.node || null)
      S.transient.sel = null
      S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
      refreshChapterView()
      setTimeout(keepFocusInOutline ? focusOutlineRow : focusSelectedChapter, 20)
    }

    function toggleChapterDone(chapterId) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      if (hit.node.done === true) delete hit.node.done
      else hit.node.done = true
      const marked = hit.node.done === true
      scheduleSave()
      refreshChapterView()
      toast(marked ? `「${hit.node.title}」已标记为定稿` : `「${hit.node.title}」已取消定稿标记`)
    }

    function openImportOutlineModal() {
      const ta = h('textarea', { class: 'wd-textarea', rows: 10, placeholder: '# 一级标题\n## 1.1 二级标题\n# 下一章…', style: { width: '100%' } })
      const modeSel = h('select', { class: 'wd-select' }, h('option', { value: 'replace' }, '替换现有大纲'), h('option', { value: 'append' }, '追加到现有大纲末尾'))
      const fileSel = h('select', { class: 'wd-select' }, h('option', { value: '' }, '（或选择已上传的资料文件）'))
      for (const f of S.data.files) {
        if (f.kind === 'docx' || f.kind === 'markdown' || f.kind === 'txt') fileSel.appendChild(h('option', { value: f.id }, f.name))
      }
      const status = h('div', { class: 'wd-form-hint' })
      const okBtn = h('button', { class: 'wd-btn wd-btn-primary' }, '导入大纲')
      okBtn.addEventListener('click', async () => {
        const body = { mode: modeSel.value }
        if (fileSel.value) body.fileId = fileSel.value
        else {
          if (!ta.value.trim()) { status.textContent = '请粘贴 Markdown 标题，或选择一个资料文件'; status.className = 'wd-err-text'; return }
          body.markdown = ta.value
        }
        okBtn.disabled = true
        try {
          if (!(await flushSave())) { status.textContent = '当前大纲尚未保存成功，请先处理保存问题'; status.className = 'wd-err-text'; okBtn.disabled = false; return }
          body.baseRevision = S.data.outlineRevision
          const r = await api(`/projects/${S.data.project.id}/outline/import`, { method: 'POST', body })
          S.data.outline = r.chapters
          markOutlineSynced()
          if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
          setSaveState('saved')
          closeModal(true)
          if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) {
            const flat = flatten(S.data.outline)
            S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
          }
          refreshChapterView()
          toast(`已导入 ${r.imported} 个章节（标题按 # 层级生成）`)
        } catch (e) { status.textContent = e.message; status.className = 'wd-err-text'; okBtn.disabled = false }
      })
      showModal({
        title: '导入大纲',
        width: 620,
        guard: true,
        content: h('div', null,
          h('div', { class: 'wd-form-row' }, h('label', null, 'Markdown 标题文本'), ta,
            h('div', { class: 'wd-form-hint' }, '以「# 」开头的行会生成对应层级的章节。Word 文档需在 Word 中应用「标题 1/2/3」样式后上传，再在这里选择该文件。')),
          h('div', { class: 'wd-form-row' }, h('label', null, '已有资料文件（Word / Markdown / txt）'), fileSel),
          h('div', { class: 'wd-form-row' }, h('label', null, '导入方式'), modeSel),
          status,
        ),
        footer: [h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'), okBtn],
      })
    }

    async function aiSuggestOutline() {
      if (!S.data.project) return
      if (!requireModel()) return
      const instruction = await promptDialog({
        title: 'AI 建议大纲',
        label: '补充要求（可选）：例如研究对象、章节数量、目标读者、需要涵盖的章节…',
        placeholder: '例如：写一本关于《射雕英雄传》英译本引语翻译策略的专著大纲，分 8 章，每章目标 3000 字',
        quick: ['按学术专著体例，8–10 章，每章目标 3000 字', '按期刊论文体例：引言、文献综述、研究方法、分析、结论', '突出理论框架与案例分析两大部分'],
        confirmText: '生成建议',
      })
      if (instruction === null) return
      toast('AI 正在生成大纲建议…')
      try {
        const r = await api(`/projects/${S.data.project.id}/outline/suggest`, { method: 'POST', body: { provider: S.ui.model.provider, model: S.ui.model.model, instruction } })
        openSuggestPreview(r.chapters)
      } catch (e) { toast('生成大纲建议失败：' + e.message, 'err') }
    }

    function openSuggestPreview(chapters) {
      const renderTree = (nodes, depth = 0) => h('div', { style: { marginLeft: depth * 14 + 'px' } }, nodes.map(n =>
        h('div', { style: { padding: '3px 0' } },
          h('div', { style: { fontWeight: depth === 0 ? 600 : 500 } }, `${'· '.repeat(Math.min(depth, 2))}${n.title}`, n.targetWords ? h('span', { class: 'wd-badge', style: { marginLeft: '6px' } }, `目标 ${n.targetWords} 字`) : null),
          n.requirement ? h('div', { class: 'wd-faint', style: { fontSize: '11.5px', marginLeft: '10px' } }, n.requirement) : null,
          n.children?.length ? renderTree(n.children, depth + 1) : null,
        )))
      const modeSel = h('select', { class: 'wd-select' }, h('option', { value: 'replace' }, '替换现有大纲'), h('option', { value: 'append' }, '追加到现有大纲末尾'))
      const body = h('div', null,
        h('div', { class: 'wd-form-hint', style: { marginBottom: '6px' } }, '这是 AI 建议的大纲，尚未应用。确认后才会写入你的大纲：'),
        h('div', { style: { border: '1px solid var(--wd-border-soft)', borderRadius: '8px', padding: '8px 10px', maxHeight: '46vh', overflow: 'auto' } }, renderTree(chapters)),
        h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '应用方式'), modeSel),
      )
      showModal({
        title: 'AI 大纲建议预览',
        width: 660,
        content: body,
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '放弃'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => {
            const next = modeSel.value === 'append' ? [...S.data.outline, ...chapters] : chapters
            S.data.outline = next
            const flat = flatten(S.data.outline)
            if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
            scheduleSave()
            closeModal(true)
            refreshChapterView()
            toast('已应用 AI 大纲')
          } }, '应用为我的大纲'),
        ],
      })
    }

    /* ───────────────────────── actions: chapter materials (notes / files / refs) ───────────────────────── */

    /** Group label for the picker: notes by their Zotero source item, files by kind. */
    function materialGroupLabel(kind, it) {
      if (kind === 'file') return kindLabel(it.kind)
      const src = it.source
      if (src && src.itemKey) {
        const ref = S.data.refs.find(r => r.key === src.itemKey)
        return (ref && ref.title) || `条目 ${src.itemKey}`
      }
      return '本地笔记'
    }

    /** 拖进正文 / 行内「插入」时写入正文的文本：文献插引用标记，笔记 / 资料插一段待改写的摘录。 */
    function materialInsertText(kind, it) {
      if (kind === 'ref') return `[[cite:${it.key}]]`
      if (kind === 'note') {
        const body = notePlainText(noteText(it)).slice(0, 200)
        return `\n> 【摘录 · ${it.title || '笔记'}】\n> ${body || '（空）'}\n\n`
      }
      return `\n> 【资料 · ${it.name}】\n> （请在此改写为正文引述）\n\n`
    }

    /** Drag a material into the draft: refs insert a cite marker, notes/files insert an excerpt block to rewrite. */
    function startMaterialDrag(e, kind, it) {
      if (!e.dataTransfer) return
      const text = materialInsertText(kind, it)
      e.dataTransfer.effectAllowed = 'copy'
      e.dataTransfer.setData('text/plain', text)
      try { e.dataTransfer.setData('application/x-wd-material', JSON.stringify({ kind, id: kind === 'ref' ? it.key : it.id })) } catch { /* ignore */ }
    }

    /** 行内「插入」：在正文光标处插入引用标记 / 摘录块（光标不在正文时追加到本章末尾）。 */
    function insertMaterial(kind, it) {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) { toast('请先选择一个章节', 'warn'); return }
      if (kind === 'ref') { insertCitation(it.key); return }
      const chapter = hit.node
      const ta = document.querySelector('.wd-draft')
      const cur = String(chapter.draft || '')
      const focused = ta && document.activeElement === ta
      const pos = focused ? ta.selectionStart : (S.transient.caret && S.transient.caret.chapterId === chapter.id ? S.transient.caret.start : cur.length)
      const text = materialInsertText(kind, it)
      chapter.draft = cur.slice(0, pos) + text + cur.slice(pos)
      scheduleSave()
      refreshChapterView()
      const ta2 = document.querySelector('.wd-draft')
      const caret = pos + text.length
      if (ta2) {
        ta2.focus()
        ta2.setSelectionRange(caret, caret)
        S.transient.caret = { chapterId: chapter.id, start: caret, end: caret }
      }
      toast(kind === 'note' ? '已插入摘录块（改写后即可作为正文引述）' : '已插入资料占位（请改写为正文引述）')
    }

    /** 搜索即添加：把资料库里的笔记 / 资料（或已限定范围内的文献）挂到本章，不经过弹窗。 */
    function linkMaterial(kind, id) {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) return
      const node = hit.node
      if (kind === 'ref') {
        if (!(node.refKeys || []).includes(id)) node.refKeys = [...(node.refKeys || []), id]
      } else {
        const key = kind === 'note' ? 'noteIds' : 'fileIds'
        if (!(node[key] || []).includes(id)) node[key] = [...(node[key] || []), id]
      }
      scheduleSave()
      refreshRegion('materials')
      toast(kind === 'note' ? '已关联到本章' : kind === 'file' ? '已关联到本章' : '已加入本章可引文献')
    }

    function openLinksModal(kind) {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) return
      const chapter = hit.node
      const isNote = kind === 'note'
      const key = isNote ? 'noteIds' : 'fileIds'
      const selected = new Set(chapter[key] || [])
      const items = isNote ? S.data.notes : S.data.files
      const expanded = new Set()
      let closed = false

      const titleOf = it => (isNote ? it.title || '未命名笔记' : it.name) || ''
      const textOf = it => (isNote ? `${it.title || ''} ${notePlainText(noteText(it))}` : `${it.name || ''} ${it.relPath || ''}`).toLowerCase()
      const filter = h('input', { class: 'wd-input', placeholder: isNote ? '搜索标题或内容…' : '搜索文件名或路径…', style: { flex: 1, minWidth: 0 } })
      const countEl = h('span', { class: 'wd-faint', style: { fontSize: '11.5px', whiteSpace: 'nowrap' } })
      const listEl = h('div', { class: 'wd-pick-list wd-scroll' })
      const shown = () => {
        const q = filter.value.trim().toLowerCase()
        return items.filter(it => !q || textOf(it).includes(q))
      }
      const updateCount = () => { countEl.textContent = `已选 ${selected.size} / ${items.length}` }

      const renderList = () => {
        listEl.innerHTML = ''
        const list = shown()
        updateCount()
        if (!list.length) {
          listEl.appendChild(h('div', { class: 'wd-empty' }, items.length
            ? '没有匹配的项目。'
            : isNote ? '还没有笔记。可在「资料库 · 笔记」中新建或从 Zotero 导入。' : '还没有资料。可在「资料库 · 资料」中上传文件或导入文件夹。'))
          return
        }
        const groups = new Map()
        for (const it of list) {
          const g = materialGroupLabel(kind, it)
          if (!groups.has(g)) groups.set(g, [])
          groups.get(g).push(it)
        }
        for (const [g, arr] of groups) {
          listEl.appendChild(h('div', { class: 'wd-pick-group' }, h('span', null, g), h('span', { class: 'wd-mat-count' }, String(arr.length))))
          for (const it of arr) {
            const id = it.id
            const cb = h('input', { type: 'checkbox', checked: selected.has(id) })
            cb.addEventListener('change', () => { if (cb.checked) selected.add(id); else selected.delete(id); updateCount() })
            const isOpen = expanded.has(id)
            const usage = usageOf(kind, id)
            const previewText = isNote
              ? notePlainText(noteText(it)).slice(0, 140)
              : `${kindLabel(it.kind)} · ${fmtSize(it.size)}${it.relPath && it.relPath.includes('/') ? ' · ' + it.relPath : ''}`
            listEl.appendChild(h('div', { class: 'wd-pick-row' },
              cb,
              h('div', { class: 'wd-pick-main', onClick: () => { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')) } },
                h('div', { class: 'wd-pick-title' }, titleOf(it),
                  isNote ? h('span', { class: 'wd-badge', style: { marginLeft: '6px' } }, noteKindLabel(it)) : null,
                  isNote && isNoteTruncated(it) ? h('span', { class: 'wd-badge wd-badge-err', style: { marginLeft: '4px' } }, '内容异常') : null,
                  usage.length ? h('span', { class: 'wd-badge', style: { marginLeft: '4px' }, title: '已关联：' + usage.map(x => x.node.title || '未命名章节').join('、') }, `已用于 ${usage.length} 章`) : null,
                  isNote && it.source && it.source.page ? h('span', { class: 'wd-faint', style: { marginLeft: '6px', fontSize: '11px' } }, `p.${it.source.page}`) : null,
                ),
                h('div', { class: 'wd-pick-x' }, previewText),
                isOpen ? h('div', { class: 'wd-pick-full' }, isNote
                  ? (it.content !== undefined ? noteReadableText(noteText(it)) || '（空）' : '正在读取全文…')
                  : (it.text ? String(it.text).slice(0, 1200) : '（未提取文字）')) : null,
              ),
              isNote ? h('button', { class: 'wd-linkbtn', onClick: () => {
                if (isOpen) { expanded.delete(id); renderList(); return }
                expanded.add(id)
                renderList()
                if (it.content === undefined) ensureNoteFull(id).then(() => { if (!closed) renderList() })
              } }, isOpen ? '收起' : '预览') : null,
            ))
          }
        }
      }

      const selectShown = on => {
        for (const it of shown()) { if (on) selected.add(it.id); else selected.delete(it.id) }
        renderList()
      }
      filter.addEventListener('input', renderList)
      showModal({
        title: isNote ? '关联笔记到本章' : '关联资料到本章',
        width: 680,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, 'AI 生成这一章时会参考已关联的笔记/资料；关联只影响本章，不会修改原始内容。'),
          h('div', { class: 'wd-pick-tools' },
            filter,
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => selectShown(true) }, '全选当前'),
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => selectShown(false) }, '清空'),
            countEl,
          ),
          listEl,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => {
            chapter[key] = [...selected]
            scheduleSave()
            closeModal(true)
            refreshChapterView()
          } }, '确定'),
        ],
      })
      renderList()
      setTimeout(() => filter.focus(), 30)
    }

    function openRefPickerModal() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) return
      const chapter = hit.node
      const selected = new Set(chapter.refKeys || [])
      const filter = h('input', { class: 'wd-input', placeholder: '搜索文献（标题 / 作者 / 年份 / 键）…', style: { flex: 1, minWidth: 0 } })
      const countEl = h('span', { class: 'wd-faint', style: { fontSize: '11.5px', whiteSpace: 'nowrap' } })
      const listEl = h('div', { class: 'wd-pick-list wd-scroll' })
      const textOf = r => `${r.title || ''} ${(r.creators || []).map(c => `${c.lastName || ''} ${c.firstName || ''} ${c.name || ''}`).join(' ')} ${r.date || ''} ${r.publication || ''} ${r.key}`.toLowerCase()
      const shown = () => {
        const q = filter.value.trim().toLowerCase()
        return S.data.refs.filter(r => !q || textOf(r).includes(q))
      }
      const updateCount = () => { countEl.textContent = selected.size ? `已限定 ${selected.size} 篇` : `未限定（全部 ${S.data.refs.length} 篇）` }
      const cited = citedKeysOf(chapter)
      const renderList = () => {
        listEl.innerHTML = ''
        const list = shown()
        updateCount()
        if (!list.length) {
          listEl.appendChild(h('div', { class: 'wd-empty' }, S.data.refs.length ? '没有匹配的文献' : '项目文献池为空。可在「资料库 · 文献」中点击「同步」。'))
          return
        }
        for (const r of list) {
          const cb = h('input', { type: 'checkbox', checked: selected.has(r.key) })
          cb.addEventListener('change', () => { if (cb.checked) selected.add(r.key); else selected.delete(r.key); updateCount() })
          const authors = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean).slice(0, 3).join(', ')
          listEl.appendChild(h('div', { class: 'wd-pick-row' },
            cb,
            h('div', { class: 'wd-pick-main', onClick: () => { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')) } },
              h('div', { class: 'wd-pick-title' }, r.title || r.key,
                cited.has(r.key) ? h('span', { class: 'wd-badge wd-badge-ok', style: { marginLeft: '6px' }, title: '本章正文已经引用了这篇文献' }, '本章已引') : null,
              ),
              h('div', { class: 'wd-pick-x' }, `${authors || '佚名'} · ${fmtRefDate(r.date)} · ${refTypeLabel(r.itemType)} · ${r.key}`),
            ),
          ))
        }
      }
      const selectShown = on => {
        for (const r of shown()) { if (on) selected.add(r.key); else selected.delete(r.key) }
        renderList()
      }
      filter.addEventListener('input', renderList)
      showModal({
        title: '为本章分配参考文献（来自 Zotero 集合）',
        width: 680,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, 'AI 生成本章时只能引用这里勾选的文献（且必须是项目 Zotero 集合内的真实条目）。不勾选任何文献时，可使用项目文献池中的全部文献。'),
          h('div', { class: 'wd-pick-tools' },
            filter,
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => selectShown(true) }, '全选当前'),
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => selectShown(false) }, '清空'),
            countEl,
          ),
          listEl,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => {
            chapter.refKeys = [...selected]
            scheduleSave()
            closeModal(true)
            refreshChapterView()
          } }, '确定'),
        ],
      })
      renderList()
      setTimeout(() => filter.focus(), 30)
    }

    /** 资料库批量操作：把选中的笔记 / 资料关联到章节（可多选章节，只增不删）。 */
    function openSendToChapterModal(kind) {
      if (!S.data.project) return
      const isNote = kind === 'note'
      const ids = [...(isNote ? S.transient.noteSel : S.transient.fileSel)]
      if (!ids.length) return
      const key = isNote ? 'noteIds' : 'fileIds'
      const flat = flatten(S.data.outline)
      if (!flat.length) { toast('还没有章节，先在大纲里建立章节', 'warn'); return }
      const selected = new Set()
      // 默认勾选当前章节：搜索 → 勾选 → 发送到章节… → 回车，四步就能挂上。
      if (S.ui.selectedChapterId && flat.some(x => x.node.id === S.ui.selectedChapterId)) selected.add(S.ui.selectedChapterId)
      const countEl = h('span', { class: 'wd-faint', style: { fontSize: '11.5px', whiteSpace: 'nowrap' } })
      let okBtn = null
      const listEl = h('div', { class: 'wd-pick-list wd-scroll' })
      const updateCount = () => { countEl.textContent = `已选 ${selected.size} / ${flat.length} 章` }
      const renderList = () => {
        listEl.innerHTML = ''
        updateCount()
        for (const x of flat) {
          const already = (x.node[key] || []).filter(id => ids.includes(id)).length
          const cb = h('input', { type: 'checkbox', checked: selected.has(x.node.id) })
          cb.addEventListener('change', () => { if (cb.checked) selected.add(x.node.id); else selected.delete(x.node.id); updateCount() })
          listEl.appendChild(h('div', { class: 'wd-pick-row' },
            cb,
            h('div', { class: 'wd-pick-main', onClick: () => { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')) } },
              h('div', { class: 'wd-pick-title', style: { paddingLeft: (x.depth * 14) + 'px' } }, x.node.title || '未命名章节'),
              h('div', { class: 'wd-pick-x' }, already ? `已有其中 ${already} 条` : '尚未关联'),
            ),
          ))
        }
      }
      showModal({
        title: `把 ${ids.length} 条${isNote ? '笔记' : '资料'}发送到章节`,
        width: 560,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, '可多选章节，默认选中当前章节，回车即可确定。只新增关联，不会改动章节已有内容，也不会修改原始材料。'),
          h('div', { class: 'wd-pick-tools' },
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => { for (const x of flat) selected.add(x.node.id); renderList() } }, '全选'),
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => { selected.clear(); renderList() } }, '清空'),
            countEl,
          ),
          listEl,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', ref: el => { okBtn = el }, onClick: () => {
            let chapters = 0
            let linked = 0
            for (const x of flat) {
              if (!selected.has(x.node.id)) continue
              const cur = new Set(x.node[key] || [])
              const before = cur.size
              for (const id of ids) cur.add(id)
              x.node[key] = [...cur]
              linked += cur.size - before
              chapters++
            }
            if (!chapters) { toast('没有选择章节', 'warn'); return }
            if (isNote) S.transient.noteSel.clear(); else S.transient.fileSel.clear()
            scheduleSave()
            closeModal(true)
            refreshChapterView()
            toast(`已把 ${ids.length} 条${isNote ? '笔记' : '资料'}发送到 ${chapters} 个章节（新增关联 ${linked} 处）`)
          } }, '确定'),
        ],
      })
      renderList()
      setTimeout(() => { if (okBtn) okBtn.focus() }, 30)
    }

    /** 逐条移出笔记（服务端会把章节里的关联一并解除），返回 { done, failed, lastError }。 */
    async function removeNotesByIds(ids) {
      if (!S.data.project) return { done: 0, failed: 0, lastError: '' }
      if (!(await flushSave())) return { done: 0, failed: ids.length, lastError: '当前大纲尚未保存成功，请先处理保存问题' }
      let done = 0
      let failed = 0
      let lastError = ''
      for (const id of ids) {
        try {
          const r = await api(`/projects/${S.data.project.id}/notes/${id}`, { method: 'DELETE' })
          S.data.notes = S.data.notes.filter(n => n.id !== id)
          delete S.cache.noteFull[id]
          if (r && Array.isArray(r.chapters)) { S.data.outline = r.chapters; markOutlineSynced() }
          if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
          done++
        } catch (e) { failed++; lastError = e && e.message ? e.message : String(e) }
      }
      S.transient.noteSel.clear()
      if (S.transient.matPreview && ids.includes(S.transient.matPreview.id)) S.transient.matPreview = null
      refreshChapterView()
      return { done, failed, lastError }
    }

    /** 资料库批量删除：逐条走现有删除接口（服务端会把章节里的关联一并解除）。 */
    async function batchDeleteMaterials(kind) {
      if (!S.data.project) return
      const isNote = kind === 'note'
      const ids = [...(isNote ? S.transient.noteSel : S.transient.fileSel)]
      if (!ids.length) return
      const label = isNote ? '笔记' : '资料'
      const ok = await confirmDialog({ title: `删除${label}`, message: `确定删除选中的 ${ids.length} 条${label}吗？关联它们的章节会自动解除关联。`, confirmText: '删除', danger: true })
      if (!ok) return
      if (isNote) {
        const r = await removeNotesByIds(ids)
        if (r.failed) toast(`已删除 ${r.done} 条，${r.failed} 条失败（${r.lastError}）`, 'warn')
        else toast(`已删除 ${r.done} 条笔记（原数据已备份到项目 .trash 目录）`)
        return
      }
      if (!(await flushSave())) { toast('当前大纲尚未保存成功，请先处理保存问题', 'err'); return }
      let done = 0
      let failed = 0
      let lastError = ''
      for (const id of ids) {
        try {
          const r = await api(`/projects/${S.data.project.id}/files/${id}`, { method: 'DELETE' })
          S.data.files = S.data.files.filter(f => f.id !== id)
          delete S.cache.fileText[id]
          if (r && Array.isArray(r.chapters)) { S.data.outline = r.chapters; markOutlineSynced() }
          if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
          done++
        } catch (e) { failed++; lastError = e && e.message ? e.message : String(e) }
      }
      S.transient.fileSel.clear()
      if (S.transient.matPreview && ids.includes(S.transient.matPreview.id)) S.transient.matPreview = null
      refreshChapterView()
      if (failed) toast(`已删除 ${done} 条，${failed} 条失败（${lastError}）`, 'warn')
      else toast(`已删除 ${done} 条资料（原数据已备份到项目 .trash 目录）`)
    }

    /** 这条笔记来自候选池（Zotero 批注 / 笔记，或资料文件的某个段落）——移出项目后会回到候选池，可再次被采纳。 */
    function noteHasSourcePool(n) {
      const k = n && n.source && n.source.kind
      return k === 'zotero-annotation' || k === 'zotero-note' || k === 'file-block'
    }

    /**
     * 批量「退回候选池」：把来自 Zotero / 资料文件的笔记移出项目，它们重新出现在「挑选批注…」的候选里。
     * 本地笔记没有候选池，跳过并说明。章节里的关联一并解除（与删除同一条接口，服务端仍留 .trash 备份）。
     */
    async function batchReturnToPool() {
      if (!S.data.project) return
      const ids = [...S.transient.noteSel]
      if (!ids.length) return
      const notes = ids.map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      const pool = notes.filter(noteHasSourcePool)
      const skip = notes.length - pool.length
      if (!pool.length) { toast('选中的都是本地笔记，没有候选池可退', 'warn'); return }
      const ok = await confirmDialog({
        title: '退回候选池',
        message: `把选中的 ${pool.length} 条笔记退回候选池？\n\n它们会从项目笔记里移出（章节里的关联一并解除），回到 Zotero / 资料的候选池：以后在「挑选批注…」里还能重新采纳，但这次打的主题不会保留。${skip ? `\n另有 ${skip} 条本地笔记没有候选池，会跳过不动。` : ''}`,
        confirmText: `退回 ${pool.length} 条`,
      })
      if (!ok) return
      const r = await removeNotesByIds(pool.map(n => n.id))
      if (r.failed && !r.done) { toast(`退回失败：${r.lastError}`, 'err'); return }
      if (r.failed) toast(`已退回 ${r.done} 条，${r.failed} 条失败（${r.lastError}）`, 'warn')
      else toast(`已把 ${r.done} 条笔记退回候选池${skip ? `（跳过 ${skip} 条本地笔记）` : ''}，可在「挑选批注…」里重新采纳`)
    }

    /* ── P1d：同页高亮合并 ── */

    /**
     * 同页合并键：同一篇文献（itemKey）+ 同一附件 + 同一页的 Zotero 高亮批注；其余笔记返回 ''（不参与合并）。
     * 与服务端 note-merge.js 的 mergeKeyOf 保持一致。
     */
    function noteMergeKeyOf(n) {
      if (!n || n.kind !== 'zotero-annotation') return ''
      const src = n.source || {}
      if (src.kind !== 'zotero-annotation' || !src.itemKey) return ''
      const page = src.page
      if (page === null || page === undefined || page === '') return ''
      return `${src.itemKey}::${src.attachmentKey || ''}::${page}`
    }

    /** 从一组笔记里挑出可合并的同页分组（每组 ≥2 条，按首次出现顺序）。 */
    function mergeGroupsForNotes(notes) {
      const groups = new Map()
      for (const n of notes || []) {
        const key = noteMergeKeyOf(n)
        if (!key) continue
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push(n)
      }
      return [...groups.values()].filter(g => g.length >= 2)
    }

    /** 当前选中的笔记里可合并的同页分组（批操作条用）。 */
    function mergeGroupsForSelection() {
      if (!S.data.notes || !S.transient.noteSel || !S.transient.noteSel.size) return []
      const sel = S.transient.noteSel
      return mergeGroupsForNotes(S.data.notes.filter(n => sel.has(n.id)))
    }

    /**
     * 批量「合并同页」：把选中笔记里每一组「同一页 ≥2 条 Zotero 高亮批注」各合并成一条（保留最早的那条）。
     * 其余笔记不动；确认框里逐组列出。合并后章节材料 / 段落卡引用由服务端改指保留的笔记。
     */
    async function batchMergeSamePage() {
      if (!S.data.project) return
      const ids = [...S.transient.noteSel]
      if (!ids.length) return
      const groups = mergeGroupsForNotes(ids.map(id => S.data.notes.find(n => n.id === id)).filter(Boolean))
      if (!groups.length) { toast('选中的笔记里没有同一页的 2 条以上 Zotero 高亮批注', 'warn'); return }
      const lines = groups.map(g => {
        const src = g[0].source || {}
        const page = src.page !== null && src.page !== undefined && src.page !== '' ? ` p.${src.page}` : ''
        return `· ${materialGroupLabel('note', g[0])}${page}：${g.length} 条 → 1 条`
      })
      const ok = await confirmDialog({
        title: '合并同页批注',
        message: `把同一页的批注合并成一条笔记？\n\n${lines.join('\n')}\n\n合并后：正文按顺序拼接，标签与主题取并集；保留最早的那条笔记（章节材料、段落卡里的关联会自动跟过去），被合并的原笔记进回收站备份。合并后的笔记在「同步 Zotero 改动」里只对照、不会被自动覆盖。`,
        confirmText: `合并 ${groups.length} 组`,
      })
      if (!ok) return
      if (!(await flushSave())) { toast('当前大纲尚未保存成功，请先处理保存问题', 'err'); return }
      try {
        const r = await api(`/projects/${S.data.project.id}/notes/merge`, { method: 'POST', body: { noteIds: ids } })
        const merged = (r && Array.isArray(r.merged)) ? r.merged : []
        const removed = new Set()
        const keepIds = new Set()
        for (const m of merged) {
          keepIds.add(m.keepId)
          for (const id of m.removedIds || []) removed.add(id)
        }
        if (r && r.project) S.data.project = r.project
        if (r && Array.isArray(r.chapters)) { S.data.outline = r.chapters; markOutlineSynced() }
        if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        // 刷新笔记清单（合并后的笔记字段与顺序以服务端为准）
        try {
          const sum = await api(`/projects/${S.data.project.id}/notes?summary=1`)
          if (sum && Array.isArray(sum.notes)) S.data.notes = sum.notes
        } catch { /* 拉清单失败时保留旧清单，下次刷新会补齐 */ }
        for (const id of [...removed, ...keepIds]) delete S.cache.noteFull[id]
        S.transient.noteSel.clear()
        if (S.transient.matPreview && (removed.has(S.transient.matPreview.id) || keepIds.has(S.transient.matPreview.id))) S.transient.matPreview = null
        const d = S.ui.libDetail
        if (d && d.kind === 'note' && (removed.has(d.id) || keepIds.has(d.id))) {
          const m = merged.find(x => x.keepId === d.id || (x.removedIds || []).includes(d.id))
          S.ui.libDetail = m ? { kind: 'note', id: m.keepId } : null
          if (typeof resetLibDetail === 'function') resetLibDetail()
        }
        refreshChapterView()
        const fromCount = merged.reduce((s, m) => s + (m.count || 0), 0)
        toast(`已合并 ${merged.length} 组同页批注（${fromCount} 条 → ${merged.length} 条），原笔记已备份到回收站`)
      } catch (e) {
        toast('合并失败：' + (e && e.message ? e.message : String(e)), 'err')
      }
    }

/* ───────────────────────── 速读抽屉：在写作窗口里查阅笔记（不关联、不改稿） ───────────────────────── */

    /*
     * 三个动作分开、各管各的：
     *   查阅      —— 单击笔记 → 右侧「速读抽屉」（本文件的 peek 状态），只读，不写正文也不改关联
     *   挂到本章  —— toggleChapterLinkNote：只进「本章材料」，正文一个字不动
     *   写入正文  —— insertNoteExcerpt：在光标处（或正文末尾）插入摘录块；速读里选中文字则只插选中的那段
     */

    function currentChapterForLink() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      return hit ? hit.node : null
    }

    /** 停靠到右栏：右栏「本章材料」临时换成这条笔记的阅读视图，编辑区不被遮挡（边读边写）。 */
    function pinNoteToDock(noteId) {
      const n = S.data.notes.find(x => x.id === noteId)
      if (!n) { toast('笔记不存在或已被删除', 'warn'); return }
      S.ui.dockNote = noteId
      S.transient.peek = null
      if (S.ui.focusMode) { S.ui.focusMode = false; S.ui.leftOpen = true; S.ui.rightOpen = true; panePrefs = { left: true, right: true } }
      if (!S.ui.rightOpen) { S.ui.rightOpen = true; panePrefs.right = true }
      saveUiPrefs()
      // 右栏要从「本章材料」整块换成阅读视图（或反过来）：这是结构变化，分区重绘碰不到还没出现的 dock 区，必须整树重绘
      render()
      if (n.content === undefined) ensureNoteFull(noteId).then(() => { if (S.ui.dockNote === noteId) refreshRegion('dock') })
    }

    /** 取消停靠：右栏回到「本章材料」。 */
    function unpinNoteDock() {
      if (!S.ui.dockNote) return
      S.ui.dockNote = null
      saveUiPrefs()
      render()
    }

    /** 停靠阅读的前后翻页顺序：优先当前章节的笔记列表，否则资料库全部笔记。 */
    function dockNavList(noteId) {
      const ch = currentChapterForLink()
      const linked = ch ? (ch.noteIds || []).filter(id => S.data.notes.some(n => n.id === id)) : []
      const base = linked.includes(noteId) && linked.length > 1 ? linked : S.data.notes.map(n => n.id)
      return base.includes(noteId) ? base : [noteId, ...base]
    }

    /** 打开速读抽屉；listIds 是「上一条 / 下一条」的翻阅顺序（缺省为资料库完整笔记列表）。 */
    function openNotePeek(noteId, listIds) {
      const n = S.data.notes.find(x => x.id === noteId)
      if (!n) { toast('笔记不存在或已被删除', 'warn'); return }
      // 已经停靠到右栏时：直接换右栏里显示的那条，不再弹抽屉
      if (S.ui.dockNote) {
        S.ui.dockNote = noteId
        S.transient.peek = null
        saveUiPrefs()
        if (n.content === undefined) ensureNoteFull(noteId).then(() => refreshRegion('dock'))
        refreshRegion('dock')
        return
      }
      const list = (Array.isArray(listIds) && listIds.length ? listIds : S.data.notes.map(x => x.id))
        .filter(id => S.data.notes.some(x => x.id === id))
      if (!list.includes(noteId)) list.unshift(noteId)
      S.transient.peek = { kind: 'note', id: noteId, list }
      if (n.content === undefined) {
        ensureNoteFull(noteId).then(() => {
          if (S.transient.peek && S.transient.peek.kind === 'note' && S.transient.peek.id === noteId) refreshRegion('center')
        })
      }
      refreshRegion('center')
    }

    function closeNotePeek() {
      if (!S.transient.peek) return
      S.transient.peek = null
      refreshRegion('center')
    }

    function peekStep(dir) {
      if (S.ui.dockNote) {
        const list = dockNavList(S.ui.dockNote)
        if (list.length < 2) return
        const i = list.indexOf(S.ui.dockNote)
        const j = (i < 0 ? 0 : i + dir + list.length) % list.length
        if (list[j] === S.ui.dockNote) return
        S.ui.dockNote = list[j]
        saveUiPrefs()
        const next = S.data.notes.find(x => x.id === S.ui.dockNote)
        if (next && next.content === undefined) ensureNoteFull(next.id).then(() => refreshRegion('dock'))
        refreshRegion('dock')
        return
      }
      const pk = S.transient.peek
      if (!pk || pk.kind !== 'note') return
      const list = pk.list || []
      if (list.length < 2) return
      const i = list.indexOf(pk.id)
      const j = (i < 0 ? 0 : i + dir + list.length) % list.length
      if (list[j] === pk.id) return
      openNotePeek(list[j], list)
    }

    /** 把笔记挂到 / 移出当前章节的「本章材料」。只改关联，不碰正文。返回操作后是否已关联。 */
    function toggleChapterLinkNote(noteId) {
      const ch = currentChapterForLink()
      if (!ch) { toast('请先在左侧大纲选择一个章节', 'warn'); return false }
      const ids = ch.noteIds || []
      const had = ids.includes(noteId)
      ch.noteIds = had ? ids.filter(x => x !== noteId) : [...ids, noteId]
      scheduleSave()
      refreshChapterView()
      toast(had ? `已从「${ch.title}」的材料中移除` : `已加入「${ch.title}」的材料（不写入正文）`)
      return !had
    }

    /** 摘录块文本。pickedText 有值时只摘选中的那段（多行每行都加引用前缀）。 */
    function noteExcerptText(note, pickedText) {
      let body
      if (pickedText !== undefined && pickedText !== null) {
        body = String(pickedText).replace(/\r\n/g, '\n').trim().split('\n').map(l => l.trim()).filter(Boolean).join('\n> ')
      } else {
        body = notePlainText(noteText(note)).slice(0, 200)
      }
      return `\n> 【摘录 · ${note.title || '笔记'}】\n> ${body || '（空）'}\n\n`
    }

    /** 在正文光标处插入摘录；正文没有焦点 / 没有记录光标时插到本章末尾。 */
    function insertNoteExcerpt(note, pickedText) {
      const ch = currentChapterForLink()
      if (!ch) { toast('请先在左侧大纲选择一个章节', 'warn'); return }
      const text = noteExcerptText(note, pickedText)
      const ta = document.querySelector('.wd-draft')
      const cur = String(ch.draft || '')
      const focused = ta && document.activeElement === ta
      let pos
      let appended = false
      if (focused) pos = ta.selectionStart
      else if (S.transient.caret && S.transient.caret.chapterId === ch.id) pos = Math.min(S.transient.caret.start, cur.length)
      else { pos = cur.length; appended = true }
      ch.draft = cur.slice(0, pos) + text + cur.slice(pos)
      scheduleSave()
      refreshChapterView()
      const ta2 = document.querySelector('.wd-draft')
      const caret = pos + text.length
      if (ta2) {
        ta2.focus()
        ta2.setSelectionRange(caret, caret)
        S.transient.caret = { chapterId: ch.id, start: caret, end: caret }
      }
      toast(pickedText ? '已插入选中的文字' : (appended ? '已把摘录插到正文末尾' : '已插入摘录'))
    }

    /** 速读正文里当前选中的文字（不在速读正文里选的就不算）。 */
    function peekSelectionText() {
      const box = rootEl && rootEl.querySelector('.wd-peek-body')
      if (!box) return ''
      const sel = window.getSelection && window.getSelection()
      if (!sel || sel.isCollapsed || !sel.rangeCount) return ''
      const range = sel.getRangeAt(0)
      if (!box.contains(range.commonAncestorContainer)) return ''
      return String(sel.toString() || '').trim()
    }

    function renderNotePeekDrawer() {
      const pk = S.transient.peek
      if (!pk || pk.kind !== 'note' || S.ui.mode !== 'write' || !S.data.project) return null
      const note = S.data.notes.find(x => x.id === pk.id)
      if (!note) return null
      const list = pk.list || []
      const idx = list.indexOf(pk.id)
      const multi = list.length > 1
      const ch = currentChapterForLink()
      const linked = !!(ch && (ch.noteIds || []).includes(note.id))

      const bodyBox = h('div', { class: 'wd-peek-body wd-scroll', 'data-scroll-key': 'peek:' + note.id, tabindex: '0' })
      bodyBox.appendChild(noteReadMeta(note))
      if (isNoteTruncated(note)) {
        bodyBox.appendChild(h('div', { class: 'wd-err-text', style: { margin: '0 0 10px' } }, '这条笔记在导入时只拿到一小段内容（可能被截断），内容不完整。可点「在 Zotero 中打开」查看原文，或重新导入。'))
      }
      if (note.content === undefined) bodyBox.appendChild(h('div', { class: 'wd-empty' }, '正在读取全文…'))
      else bodyBox.appendChild(buildNoteRendered(note.content))
      const srcHint = noteSourceHint(note)
      if (srcHint) bodyBox.appendChild(h('div', { class: 'wd-form-hint', style: { marginTop: '14px' } }, srcHint))

      const insLabel = h('span', null, '插入摘录')
      const insBtn = h('button', {
        class: 'wd-btn wd-btn-sm',
        title: '插入到当前章节正文的光标处（光标不在正文时插到末尾）。在速读里选中一段文字后，只插入选中的那段。',
        onClick: () => {
          const picked = peekSelectionText()
          insertNoteExcerpt(note, picked || undefined)
        },
      }, ic('note', 12), insLabel)
      // 点按钮时不抢走速读正文里的文字选区（否则选中的那段会先被折叠，读不到）
      insBtn.addEventListener('mousedown', e => e.preventDefault())
      const syncInsLabel = () => {
        if (!insBtn.isConnected) return
        const picked = peekSelectionText()
        insLabel.textContent = picked ? '插入选中的文字' : '插入摘录'
        insBtn.classList.toggle('wd-btn-primary', !!picked)
      }
      for (const ev of ['mouseup', 'keyup', 'touchend']) bodyBox.addEventListener(ev, () => setTimeout(syncInsLabel, 0))
      bodyBox.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); closeNotePeek() } })

      const linkBtn = h('button', {
        class: 'wd-btn wd-btn-sm' + (linked ? ' wd-btn-primary' : ''),
        disabled: !ch,
        title: !ch ? '先在左侧大纲选择一个章节' : linked ? `已关联到「${ch.title}」，点击从本章材料移除` : `加入「${ch.title}」的材料（不写入正文）`,
        onClick: () => toggleChapterLinkNote(note.id),
      }, ic(linked ? 'check' : 'plus', 12), linked ? '已在本章' : '加入本章')

      const head = h('div', { class: 'wd-peek-head' },
        h('div', { class: 'wd-peek-headmain' },
          h('span', { class: 'wd-peek-kicker' }, '速读'),
          h('div', { class: 'wd-peek-title', title: note.title || '未命名笔记' }, note.title || '未命名笔记'),
        ),
        h('div', { class: 'wd-peek-nav' },
          multi ? h('button', { class: 'wd-iconbtn', title: '上一条（↑ / ←）', 'aria-label': '上一条笔记', onClick: () => peekStep(-1) }, ic('up', 13)) : null,
          multi ? h('span', { class: 'wd-peek-pos' }, `${idx < 0 ? 1 : idx + 1} / ${list.length}`) : null,
          multi ? h('button', { class: 'wd-iconbtn', title: '下一条（↓ / →）', 'aria-label': '下一条笔记', onClick: () => peekStep(1) }, ic('down', 13)) : null,
          h('button', { class: 'wd-iconbtn', title: '停靠到右栏（边读边写，不遮挡编辑区）', 'aria-label': '停靠到右栏', onClick: () => pinNoteToDock(note.id) }, ic('pin', 13)),
          h('button', { class: 'wd-iconbtn', title: '关闭（Esc）', 'aria-label': '关闭速读', onClick: closeNotePeek }, ic('close', 13)),
        ),
      )

      const foot = h('div', { class: 'wd-peek-foot' },
        linkBtn,
        insBtn,
        h('span', { class: 'grow' }),
        note.source && note.source.kind === 'file-block'
          ? h('button', { class: 'wd-btn wd-btn-sm', title: '回到原文：在文件里定位这一段（黄色标记）', onClick: () => openSourceLocateModal(note) }, ic('file', 12), '回到原文')
          : note.source ? h('button', { class: 'wd-btn wd-btn-sm', title: '在 Zotero 中打开这条笔记的来源', onClick: () => openExternal('note', note.id) }, ic('external', 12)) : null,
        h('button', { class: 'wd-btn wd-btn-sm', title: '切到资料库阅读 / 编辑这条笔记', onClick: () => { closeNotePeek(); openNoteModal(note.id) } }, ic('pen', 12), '编辑'),
      )

      return h('aside', { class: 'wd-peek', role: 'complementary', 'aria-label': '速读抽屉' }, head, bodyBox, foot)
    }

    /* —— 停靠到右栏的阅读视图（右栏宽可拖，边读边写） —— */

    /** 停靠阅读的头 / 正文 / 动作条三件套（由 renderDockPane 与 REGION_BUILDERS.dock 共用）。 */
    function buildDockParts(note) {
      if (!note) return null
      const list = dockNavList(note.id)
      const idx = list.indexOf(note.id)
      const multi = list.length > 1
      const ch = currentChapterForLink()
      const linked = !!(ch && (ch.noteIds || []).includes(note.id))

      const head = h('div', { class: 'wd-peek-head' },
        h('button', { class: 'wd-btn wd-btn-sm', title: '取消停靠，回到本章材料列表', onClick: unpinNoteDock }, '‹ 材料'),
        h('div', { class: 'wd-peek-headmain' },
          h('span', { class: 'wd-peek-kicker' }, '停靠阅读'),
          h('div', { class: 'wd-peek-title', title: note.title || '未命名笔记' }, note.title || '未命名笔记'),
        ),
        h('div', { class: 'wd-peek-nav' },
          multi ? h('button', { class: 'wd-iconbtn', title: '上一条（↑ / ←）', 'aria-label': '上一条笔记', onClick: () => peekStep(-1) }, ic('up', 13)) : null,
          multi ? h('span', { class: 'wd-peek-pos' }, `${idx < 0 ? 1 : idx + 1} / ${list.length}`) : null,
          multi ? h('button', { class: 'wd-iconbtn', title: '下一条（↓ / →）', 'aria-label': '下一条笔记', onClick: () => peekStep(1) }, ic('down', 13)) : null,
          h('button', { class: 'wd-iconbtn wd-dock-unpin', title: '取消停靠（回到本章材料）', 'aria-label': '取消停靠', onClick: unpinNoteDock }, ic('pin', 13)),
        ),
      )

      const bodyBox = h('div', { class: 'wd-peek-body wd-scroll wd-dock-body', 'data-scroll-key': 'dock:' + note.id, tabindex: '0' })
      bodyBox.appendChild(noteReadMeta(note))
      if (isNoteTruncated(note)) {
        bodyBox.appendChild(h('div', { class: 'wd-err-text', style: { margin: '0 0 10px' } }, '这条笔记在导入时只拿到一小段内容（可能被截断），内容不完整。可点「在 Zotero 中打开」查看原文，或重新导入。'))
      }
      if (note.content === undefined) bodyBox.appendChild(h('div', { class: 'wd-empty' }, '正在读取全文…'))
      else bodyBox.appendChild(buildNoteRendered(note.content))
      const srcHint = noteSourceHint(note)
      if (srcHint) bodyBox.appendChild(h('div', { class: 'wd-form-hint', style: { marginTop: '14px' } }, srcHint))

      const insLabel = h('span', null, '插入摘录')
      const insBtn = h('button', {
        class: 'wd-btn wd-btn-sm',
        title: '插入到当前章节正文的光标处（光标不在正文时插到末尾）。在阅读区选中一段文字后，只插入选中的那段。',
        onClick: () => {
          const picked = peekSelectionText()
          insertNoteExcerpt(note, picked || undefined)
        },
      }, ic('note', 12), insLabel)
      insBtn.addEventListener('mousedown', e => e.preventDefault())
      const syncInsLabel = () => {
        if (!insBtn.isConnected) return
        const picked = peekSelectionText()
        insLabel.textContent = picked ? '插入选中的文字' : '插入摘录'
        insBtn.classList.toggle('wd-btn-primary', !!picked)
      }
      for (const ev of ['mouseup', 'keyup', 'touchend']) bodyBox.addEventListener(ev, () => setTimeout(syncInsLabel, 0))
      bodyBox.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); unpinNoteDock() } })

      const foot = h('div', { class: 'wd-peek-foot' },
        h('button', {
          class: 'wd-btn wd-btn-sm' + (linked ? ' wd-btn-primary' : ''),
          disabled: !ch,
          title: !ch ? '先在左侧大纲选择一个章节' : linked ? `已关联到「${ch.title}」，点击从本章材料移除` : `加入「${ch.title}」的材料（不写入正文）`,
          onClick: () => toggleChapterLinkNote(note.id),
        }, ic(linked ? 'check' : 'plus', 12), linked ? '已在本章' : '加入本章'),
        insBtn,
        h('span', { class: 'grow' }),
        note.source && note.source.kind === 'file-block'
          ? h('button', { class: 'wd-btn wd-btn-sm', title: '回到原文：在文件里定位这一段（黄色标记）', onClick: () => openSourceLocateModal(note) }, ic('file', 12), '回到原文')
          : note.source ? h('button', { class: 'wd-btn wd-btn-sm', title: '在 Zotero 中打开这条笔记的来源', onClick: () => openExternal('note', note.id) }, ic('external', 12)) : null,
        h('button', { class: 'wd-btn wd-btn-sm', title: '切到资料库阅读 / 编辑这条笔记', onClick: () => openNoteModal(note.id) }, ic('pen', 12), '编辑'),
      )
      return [head, bodyBox, foot]
    }

    function renderDockPane() {
      const note = S.data.notes.find(x => x.id === S.ui.dockNote)
      if (!note) { S.ui.dockNote = null; return renderMaterialsPane() }
      const w = paneWidthPx('right')
      return h('aside', { class: 'wd-peek-dock', 'aria-label': '停靠在右栏阅读的笔记', style: { width: w + 'px' } },
        h('div', { class: 'wd-dock-inner', 'data-region': 'dock' }, buildDockParts(note)),
      )
    }

    /* 右栏（材料面板 / 停靠阅读）的分隔条与拖拽逻辑见 19i-pane-resize.js：renderPaneSplitter('right') */

    /* ───────────────────────── actions: AI generate / continue / revise / polish ───────────────────────── */

    function updatePreviewText() {
      const el = els.previewText
      if (!el || !S.transient.preview) return
      el.textContent = S.transient.preview.text || ''
      el.parentElement.scrollTop = el.parentElement.scrollHeight
      if (els.previewCount) els.previewCount.textContent = `${countWords(S.transient.preview.text)} 字`
    }

    function previewLabel(p) {
      if (!p) return ''
      if (p.kind === 'generate') return p.mode === 'continue' ? 'AI 续写' : 'AI 生成初稿'
      return p.mode === 'polish' ? 'AI 润色' : 'AI 修订'
    }

    /** Keep the finished result so a regeneration can be compared against it. */
    function snapshotPrev(p) {
      if (!p || p.streaming || p.error || !p.text) return null
      return { text: p.text, issues: p.issues || [], wordCount: p.wordCount || countWords(p.text), instruction: p.instruction || '' }
    }

    async function startGenerate(chapterId, opts = {}) {
      if (!S.data.project || !requireModel()) return null
      if (S.transient.preview && S.transient.preview.streaming) { toast('已有生成任务正在进行，请稍候或先停止', 'warn'); return null }
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return null
      const mode = opts.mode === 'continue' ? 'continue' : 'draft'
      const hasDraft = String(hit.node.draft || '').trim().length > 0
      if (mode === 'continue' && !hasDraft) { toast('本章还没有正文，续写需要先有内容；可以先「生成初稿」', 'warn'); return null }
      if (mode === 'draft' && hasDraft && !opts.regenerate) {
        const ok = await confirmDialog({ title: 'AI 生成本节初稿', message: `本章已有 ${countWords(hit.node.draft)} 字草稿。\n生成的内容会先显示在预览区，不会直接覆盖现有草稿；确认后可以选择「替换本章 / 插入到光标 / 追加到末尾 / 另存为新章节」。`, confirmText: '开始生成' })
        if (!ok) return null
      }
      const prev = opts.regenerate ? snapshotPrev(S.transient.preview) : null
      S.transient.previewMin = false
      S.transient.preview = { kind: 'generate', mode, chapterId, chapterTitle: hit.node.title, text: '', streaming: true, error: null, issues: [], wordCount: 0, instruction: opts.instruction || '', prev, showPrev: false, final: null }
      S.transient.abort = new AbortController()
      refreshRegions(['center'])
      try {
        await postSse(`/projects/${S.data.project.id}/chapters/${chapterId}/generate`, {
          provider: S.ui.model.provider, model: S.ui.model.model, mode, instruction: opts.instruction || '',
        }, S.transient.abort.signal, evt => {
          if (!S.transient.preview) return
          if (evt.type === 'delta') {
            S.transient.preview.text += evt.text || ''
            updatePreviewText()
          } else if (evt.type === 'done') {
            S.transient.preview.final = evt
          } else if (evt.type === 'error') {
            throw new Error(evt.message || '模型生成失败')
          }
        })
        if (!S.transient.preview) return null
        S.transient.preview.streaming = false
        const final = S.transient.preview.final
        if (final) {
          S.transient.preview.text = final.text ?? S.transient.preview.text
          S.transient.preview.issues = final.issues || []
          S.transient.preview.wordCount = final.wordCount ?? countWords(S.transient.preview.text)
        }
        S.transient.preview.final = null
        refreshRegions(['center'])
        return S.transient.preview.text || ''
      } catch (e) {
        if (!S.transient.preview) return null
        S.transient.preview.streaming = false
        S.transient.preview.final = null
        if (e && e.name === 'AbortError') {
          S.transient.preview.aborted = true
          refreshRegions(['center'])
          return S.transient.preview.text || ''
        }
        S.transient.preview.error = e?.message || String(e)
        refreshRegions(['center'])
        return null
      } finally {
        S.transient.abort = null
      }
    }

    function stopGeneration() {
      if (S.transient.run) S.transient.run.running = false
      if (S.transient.abort) {
        try { S.transient.abort.abort() } catch { /* ignore */ }
      }
    }

    /** mode: 'revise'（按修改要求改写选段）| 'polish'（默认润色指令，不需要要求）。opts.instruction 优先，其次才是上次在 ✦ AI 浮层里填的要求。 */
    async function reviseSelection(mode = 'revise', opts = {}) {
      if (!S.data.project || !requireModel()) return
      if (S.transient.preview && S.transient.preview.streaming) { toast('请等待当前生成完成', 'warn'); return }
      const sel = opts.sel || S.transient.sel
      if (!sel || sel.chapterId !== S.ui.selectedChapterId || !sel.text || !sel.text.trim()) {
        toast('请先在草稿中选中要修改的文字', 'warn')
        return
      }
      const instruction = mode === 'polish' ? '' : String(opts.instruction !== undefined ? opts.instruction : (S.transient.aiInstruction || '')).trim()
      if (mode !== 'polish' && !instruction) {
        // 没有修改要求：就地弹出输入框（工具条内），不再提示去填一个可能根本不存在的「AI 指示」框
        openRevisePrompt(sel)
        return
      }
      const hit = findChapter(S.data.outline, sel.chapterId)
      if (!hit) return
      const prev = opts.regenerate ? snapshotPrev(S.transient.preview) : null
      S.transient.previewMin = false
      S.transient.preview = {
        kind: 'revise', mode, chapterId: sel.chapterId, chapterTitle: hit.node.title,
        streaming: true, error: null, text: '',
        selection: sel.text, start: sel.start, end: sel.end, draftAtRequest: sel.draft, instruction, prev, showPrev: false, final: null,
      }
      refreshRegions(['center'])
      S.transient.abort = new AbortController()
      try {
        await postSse(`/projects/${S.data.project.id}/revise`, {
          provider: S.ui.model.provider, model: S.ui.model.model,
          selection: sel.text, instruction,
          chapterTitle: hit.node.title,
          contextBefore: sel.draft.slice(Math.max(0, sel.start - 400), sel.start),
          contextAfter: sel.draft.slice(sel.end, sel.end + 200),
          stream: true,
        }, S.transient.abort.signal, evt => {
          if (!S.transient.preview) return
          if (evt.type === 'delta') {
            S.transient.preview.text += evt.text || ''
            updatePreviewText()
          } else if (evt.type === 'done') {
            S.transient.preview.final = evt
          } else if (evt.type === 'error') {
            throw new Error(evt.message || '模型修订失败')
          }
        })
        if (!S.transient.preview) return
        S.transient.preview.streaming = false
        if (S.transient.preview.final && typeof S.transient.preview.final.text === 'string') S.transient.preview.text = S.transient.preview.final.text
        S.transient.preview.final = null
        refreshRegions(['center'])
      } catch (e) {
        if (!S.transient.preview) return
        S.transient.preview.streaming = false
        S.transient.preview.final = null
        if (e && e.name === 'AbortError') {
          S.transient.preview.aborted = true
        } else {
          S.transient.preview.error = e?.message || String(e)
        }
        refreshRegions(['center'])
      } finally {
        S.transient.abort = null
      }
    }

    /** Re-run the last request, keeping its result for comparison. */
    function regeneratePreview() {
      const p = S.transient.preview
      if (!p || p.streaming) return
      if (p.kind === 'generate') {
        startGenerate(p.chapterId, { mode: p.mode, instruction: p.instruction, regenerate: true })
      } else {
        const sel = { chapterId: p.chapterId, start: p.start, end: p.end, text: p.selection, draft: p.draftAtRequest }
        reviseSelection(p.mode === 'polish' ? 'polish' : 'revise', { regenerate: true, sel, instruction: p.instruction })
      }
    }

    /**
     * how: 'replace'（生成/续写＝替换本章；修订＝替换选段）| 'insert'（插入到光标）| 'append'（追加到末尾）| 'newChapter'（另存为新章节）
     */
    async function applyPreview(how = 'replace') {
      const p = S.transient.preview
      if (!p || p.streaming || !p.text) return
      const text = p.showPrev && p.prev ? p.prev.text : p.text
      if (!text) return
      const hit = findChapter(S.data.outline, p.chapterId)
      if (!hit) { toast('章节已不存在', 'err'); S.transient.preview = null; refreshRegions(['center']); return }
      const node = hit.node
      const isRevise = p.kind === 'revise'
      try { await flushSave() } catch { /* ignore */ }
      try {
        const cur = String(node.draft || '')
        const hadContent = cur.trim().length > 0
        if (how === 'newChapter') {
          const suffix = isRevise ? '修订稿' : p.mode === 'continue' ? '续写' : 'AI 稿'
          const created = newChapter(`${node.title}（${suffix}）`)
          created.draft = text
          hit.siblings.splice(hit.index + 1, 0, created)
          S.ui.selectedChapterId = created.id
          S.transient.preview = null
          S.transient.sel = null
          await saveOutlineNow()
          refreshChapterView()
          toast(`已另存为新章节「${created.title}」`)
          return
        }
        if (how === 'append') {
          node.draft = cur.trimEnd() ? `${cur.trimEnd()}\n\n${text}` : text
        } else if (how === 'insert') {
          const pos = S.transient.caret && S.transient.caret.chapterId === node.id ? S.transient.caret.start : cur.length
          const before = cur.slice(0, pos)
          const after = cur.slice(pos)
          const sep1 = before && !before.endsWith('\n') ? '\n\n' : ''
          const sep2 = after && !after.startsWith('\n') ? '\n\n' : ''
          node.draft = before + sep1 + text + sep2 + after
        } else {
          if (hadContent || isRevise) {
            const r = await api(`/projects/${S.data.project.id}/versions`, { method: 'POST', body: { reason: isRevise ? 'before-revise' : 'before-generate' } })
            S.data.versions = r.versions || S.data.versions
          }
          if (isRevise) {
            let next = null
            if (cur === p.draftAtRequest) {
              next = cur.slice(0, p.start) + text + cur.slice(p.end)
            } else {
              const i = cur.indexOf(p.selection)
              if (i >= 0) next = cur.slice(0, i) + text + cur.slice(i + p.selection.length)
            }
            if (next === null) { toast('原选段已变化，无法定位替换位置；可改用「插入到光标」或「追加到末尾」', 'err'); return }
            node.draft = next
          } else {
            node.draft = text
          }
        }
        S.transient.preview = null
        S.transient.sel = null
        await saveOutlineNow()
        refreshChapterView()
        toast(how === 'append' ? '已追加到本章末尾'
          : how === 'insert' ? '已插入到光标处'
            : isRevise ? '已应用修订（修订前状态已保存为历史版本）'
              : '已替换本章草稿' + (hadContent ? '（原草稿已保存为历史版本）' : ''))
      } catch (e) {
        toast('应用失败：' + e.message, 'err')
      }
    }

    async function runFullDraft() {
      if (!S.data.project || !requireModel()) return
      if (S.transient.run && S.transient.run.running) return
      const flat = flatten(S.data.outline)
      if (!flat.length) { toast('请先建立章节大纲', 'warn'); return }
      const todo = flat.filter(x => !String(x.node.draft || '').trim())
      if (!todo.length) { toast('所有章节都已有内容，已跳过（不会覆盖已有草稿）'); return }
      const ok = await confirmDialog({
        title: '生成全文初稿',
        message: `将按大纲顺序为 ${todo.length} 个空白章节逐节生成初稿。\n已有内容的 ${flat.length - todo.length} 个章节会被跳过，不会被覆盖。\n开始前会自动保存一个版本快照；生成过程中可随时停止。`,
        confirmText: '开始生成',
      })
      if (!ok) return
      try {
        await flushSave()
        await api(`/projects/${S.data.project.id}/versions`, { method: 'POST', body: { reason: 'before-full-generate' } })
        S.data.versions = (await api(`/projects/${S.data.project.id}/versions`)).versions || S.data.versions
      } catch (e) { toast('创建版本快照失败：' + e.message, 'err'); return }
      S.transient.run = { running: true, index: 0, total: todo.length, currentId: null, title: '' }
      const note = progressToast({ title: `正在生成全文初稿 0/${todo.length}`, cancelLabel: '停止', onCancel: () => stopGeneration() })
      let failed = false
      let thrown = null
      try {
        for (let i = 0; i < todo.length; i++) {
          if (!S.transient.run || !S.transient.run.running) break
          const target = todo[i].node
          if (!findChapter(S.data.outline, target.id)) continue
          S.transient.run.index = i + 1
          S.transient.run.currentId = target.id
          S.transient.run.title = target.title
          note.update(i, todo.length, `正在生成全文初稿 ${i + 1}/${todo.length}\n${target.title || '未命名章节'}`)
          S.ui.selectedChapterId = target.id
          if (S.transient.preview) S.transient.preview = null
          refreshChapterView()
          const text = await startGenerate(target.id)
          if (!S.transient.run || !S.transient.run.running) break
          if (text && String(text).trim()) {
            const hit = findChapter(S.data.outline, target.id)
            if (hit && !String(hit.node.draft || '').trim()) {
              hit.node.draft = String(text).trim()
              S.transient.preview = null
              await saveOutlineNow()
            }
          } else if (S.transient.preview && S.transient.preview.error) {
            failed = true
            break
          }
          refreshChapterView()
        }
      } catch (e) {
        thrown = e
      }
      const stopped = S.transient.run && !S.transient.run.running && !failed
      S.transient.run = null
      if (S.transient.preview && !S.transient.preview.error) S.transient.preview = null
      refreshChapterView()
      if (thrown) note.finish('生成出错，已停止：' + (thrown.message || String(thrown)), 'err')
      else if (failed) note.finish('生成出错，已停止：' + (S.transient.preview?.error || '未知错误'), 'err')
      else note.finish(stopped ? '已停止生成' : '全文初稿已生成')
    }

    /* ───────────────────────── actions: versions ───────────────────────── */

    async function createManualVersion() {
      if (!S.data.project) return
      const label = await promptDialog({ title: '保存历史版本', label: '版本说明（可选）', placeholder: '例如：完成第一章初稿', multiline: false, confirmText: '保存快照' })
      if (label === null) return
      try {
        await flushSave()
        const r = await api(`/projects/${S.data.project.id}/versions`, { method: 'POST', body: { label, reason: 'manual' } })
        S.data.versions = r.versions || S.data.versions
        refreshRegions(['history'])
        toast('已保存历史版本')
      } catch (e) { toast('保存版本失败：' + e.message, 'err') }
    }

    function lineDiff(a, b) {
      const A = String(a || '').split('\n')
      const B = String(b || '').split('\n')
      const n = A.length, m = B.length
      // protect against huge matrices
      if (n * m > 4000000) {
        const out = []
        for (const l of A) out.push({ t: 'del', s: l })
        for (const l of B) out.push({ t: 'add', s: l })
        return out
      }
      const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
        }
      }
      const out = []
      let i = 0, j = 0
      while (i < n && j < m) {
        if (A[i] === B[j]) { out.push({ t: 'same', s: A[i] }); i++; j++ }
        else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ t: 'del', s: A[i] }); i++ }
        else { out.push({ t: 'add', s: B[j] }); j++ }
      }
      while (i < n) out.push({ t: 'del', s: A[i++] })
      while (j < m) out.push({ t: 'add', s: B[j++] })
      return out
    }

    async function loadVersion(versionId) {
      const r = await api(`/projects/${S.data.project.id}/versions/${versionId}`)
      return r.version
    }

    /**
     * 版本对比：baseId 为基准版本（左侧），otherId 为 'current'（当前内容）或另一个版本 id（右侧）。
     * 只列出有差异的章节；底部可以把大纲与草稿恢复到基准版本。
     */
    function openVersionCompare(baseId, otherId = 'current') {
      const baseMeta = S.data.versions.find(v => v.id === baseId)
      const otherMeta = otherId === 'current' ? null : S.data.versions.find(v => v.id === otherId)
      if (!baseMeta || (otherId !== 'current' && !otherMeta)) return
      const state = { base: null, other: null, loading: true, error: null }
      const body = h('div', null, h('div', { class: 'wd-empty' }, '加载版本快照中…'))
      const draw = () => {
        body.innerHTML = ''
        if (state.loading) { body.appendChild(h('div', { class: 'wd-empty' }, '加载中…')); return }
        if (state.error) { body.appendChild(h('div', { class: 'wd-err-text' }, state.error)); return }
        const baseChapters = state.base.chapters || []
        const otherChapters = otherId === 'current' ? S.data.outline : (state.other.chapters || [])
        const otherMap = new Map(flatten(otherChapters).map(x => [x.node.id, x.node]))
        const baseMap = new Map(flatten(baseChapters).map(x => [x.node.id, x.node]))
        const ids = []
        const seen = new Set()
        for (const { node } of flatten(baseChapters)) { if (!seen.has(node.id)) { seen.add(node.id); ids.push(node.id) } }
        for (const { node } of flatten(otherChapters)) { if (!seen.has(node.id)) { seen.add(node.id); ids.push(node.id) } }
        let diffCount = 0
        for (const id of ids) {
          const oldNode = baseMap.get(id)
          const newNode = otherMap.get(id)
          const oldText = oldNode ? oldNode.draft || '' : ''
          const newText = newNode ? newNode.draft || '' : ''
          const changed = !oldNode || !newNode || oldText !== newText || oldNode.title !== newNode.title || (oldNode.requirement || '') !== (newNode.requirement || '') || (oldNode.targetWords || 0) !== (newNode.targetWords || 0)
          if (!changed) continue
          diffCount++
          const diffEl = h('div', { class: 'wd-diff' })
          for (const op of lineDiff(oldText, newText)) {
            const tag = op.t === 'same' ? ' ' : op.t === 'add' ? '+' : '−'
            diffEl.appendChild(h('div', { class: 'ln ' + op.t }, h('span', { class: 'tag' }, tag), op.s, '\n'))
          }
          body.appendChild(h('div', { class: 'wd-diff-chapter' },
            h('h4', null, `「${newNode ? newNode.title : oldNode.title}」`),
            h('div', { class: 'wd-faint', style: { fontSize: '11.5px', marginBottom: '4px' } },
              `基准：${oldNode ? `${countWords(oldText)} 字${oldNode.requirement ? ' · 有写作要求' : ''}` : '无此章节'}  →  ${otherMeta ? '对比版本' : '当前'}：${newNode ? `${countWords(newText)} 字` : '已删除'}`),
            diffEl,
          ))
        }
        if (!diffCount) {
          body.appendChild(h('div', { class: 'wd-empty' }, otherMeta ? '两个版本完全一致。' : '该版本与当前内容完全一致。'))
        } else if (diffCount > 1) {
          body.insertBefore(h('div', { class: 'wd-faint', style: { marginBottom: '8px' } }, `共 ${diffCount} 个章节有差异`), body.firstChild)
        }
      }
      const footer = [
        h('button', { class: 'wd-btn wd-btn-danger', style: { marginRight: 'auto' }, onClick: async () => {
          const ok = await confirmDialog({ title: '恢复历史版本', message: `确定将大纲与草稿恢复到「${baseMeta.label}」（${fmtTime(baseMeta.createdAt)}）吗？\n当前状态会先自动备份为一个新版本，恢复操作不会删除任何历史版本。`, confirmText: '恢复此版本' })
          if (!ok) return
          try {
            if (!(await flushSave())) { toast('当前大纲尚未保存成功，已取消恢复版本', 'err'); return }
            const r = await api(`/projects/${S.data.project.id}/versions/${baseMeta.id}/restore`, { method: 'POST', body: {} })
            S.data.outline = r.chapters
            markOutlineSynced()
            if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
            S.data.versions = r.versions || S.data.versions
            S.transient.versionPicks = []
            setSaveState('saved')
            S.transient.preview = null
            const flat = flatten(S.data.outline)
            if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
            closeAllModals()
            refreshChapterView()
            refreshRegions(['history'])
            toast('已恢复到该版本（恢复前状态已自动备份）')
          } catch (e) { toast('恢复失败：' + e.message, 'err') }
        } }, otherMeta ? '恢复基准版本' : '恢复此版本'),
        h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
      ]
      const otherTitle = otherMeta ? `${otherMeta.label}（${fmtTime(otherMeta.createdAt)}）` : '当前内容'
      showModal({ title: `版本对比：${baseMeta.label}（${fmtTime(baseMeta.createdAt)}）  ⟷  ${otherTitle}`, width: 860, content: body, footer })
      Promise.all([loadVersion(baseId), otherId === 'current' ? null : loadVersion(otherId)]).then(([base, other]) => {
        state.base = base
        state.other = other
        state.loading = false
        draw()
      }).catch(e => {
        state.loading = false
        state.error = e.message
        draw()
      })
    }

    /* ───────────────────────── actions: export ───────────────────────── */

    /** 引用检查：不传 chapters 时检查整书。 */
    function clientIssues(chapters) {
      const pool = new Set(S.data.refs.map(r => r.key))
      let missing = 0, unassigned = 0
      const details = []
      const re = /\[\[cite:([^\]]+)\]\]/g
      for (const { node } of flatten(chapters || S.data.outline)) {
        const draft = String(node.draft || '')
        let m
        re.lastIndex = 0
        while ((m = re.exec(draft))) {
          for (const key of splitCiteKeys(m[1])) {
            if (!pool.has(key)) { missing++; details.push(`「${node.title}」引用了不在文献池中的键 ${key}`) }
            else if (node.refKeys?.length && !node.refKeys.includes(key)) { unassigned++; details.push(`「${node.title}」引用了未分配给本章的文献 ${key}`) }
          }
        }
      }
      return { missing, unassigned, total: missing + unassigned, details }
    }

    function downloadBlob(blob, filename) {
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename || 'download'
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url) }, 4000)
    }

    function cloneNodes(nodes) {
      return (nodes || []).map(n => ({ ...n, children: cloneNodes(n.children) }))
    }

    /** 导出范围：选中的章节连同其子章节，保持大纲顺序；ids 为空返回 null（整书）。与服务端 selectChapters 同构。
     *  只勾选了子章节时，把它（连同它自己的子树）提升为本次导出范围的顶层。 */
    function scopeChapters(ids) {
      if (!Array.isArray(ids) || !ids.length) return null
      const wanted = new Set(ids)
      const walk = nodes => (nodes || []).flatMap(n => {
        if (wanted.has(n.id)) return [{ ...n, children: cloneNodes(n.children) }]
        return walk(n.children)
      })
      return walk(S.data.outline)
    }

    function subtreeIds(node) {
      const out = []
      const walk = n => { out.push(n.id); (n.children || []).forEach(walk) }
      walk(node)
      return out
    }

    /** 调导出接口但不下载。返回 { blob, filename, markdown?, warnings, referenceCount }。 */
    async function requestExport({ format = 'md', chapterIds = null, styleKey, signal } = {}) {
      const payload = { format }
      if (Array.isArray(chapterIds) && chapterIds.length) payload.chapterIds = chapterIds
      if (styleKey) payload.styleKey = styleKey
      const res = await fetch(BASE + `/projects/${S.data.project.id}/export`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'same-origin',
        signal,
      })
      if (!res.ok) {
        let msg = ''
        try { const j = await res.json(); msg = j.error || '' } catch { /* ignore */ }
        throw new Error(msg || `导出失败（HTTP ${res.status}）`)
      }
      if (format === 'md') {
        const r = await res.json()
        return {
          blob: new Blob([r.markdown], { type: 'text/markdown;charset=utf-8' }),
          filename: r.filename || `${S.data.project.name}.md`,
          markdown: r.markdown,
          warnings: r.warnings || [],
          referenceCount: r.referenceCount || 0,
        }
      }
      const warnings = []
      const warnRaw = res.headers.get('x-writing-desk-warnings')
      if (warnRaw) { try { warnings.push(...JSON.parse(decodeURIComponent(warnRaw))) } catch { /* ignore */ } }
      const fnRaw = res.headers.get('x-writing-desk-filename')
      return { blob: await res.blob(), filename: fnRaw ? decodeURIComponent(fnRaw) : `${S.data.project.name}.docx`, warnings, referenceCount: 0 }
    }

    /** 导出并下载：带进度通知，可取消。成功返回 true。 */
    async function runExport({ format = 'md', chapterIds = null, styleKey } = {}) {
      if (!S.data.project) return false
      try { await flushSave() } catch { /* ignore */ }
      const ac = new AbortController()
      const note = progressToast({ title: format === 'docx' ? '正在生成 Word 文档…' : '正在生成 Markdown…', onCancel: () => ac.abort() })
      try {
        const r = await requestExport({ format, chapterIds, styleKey, signal: ac.signal })
        downloadBlob(r.blob, r.filename)
        if (r.warnings.length) toast(r.warnings[0], 'warn')
        const scoped = Array.isArray(chapterIds) && chapterIds.length ? '（所选章节）' : ''
        note.finish(format === 'docx' ? `已导出 Word 文档${scoped}` : `已导出 Markdown${scoped}（${r.referenceCount || 0} 条参考文献）`)
        return true
      } catch (e) {
        if (ac.signal.aborted || (e && e.name === 'AbortError')) note.finish('已取消导出', 'warn')
        else note.finish('导出失败：' + e.message, 'err')
        return false
      }
    }

    async function exportProject(format) {
      if (!S.data.project) return
      try { await flushSave() } catch { /* ignore */ }
      const issues = clientIssues()
      if (issues.total > 0) {
        const ok = await confirmDialog({
          title: '引用检查提醒',
          message: `发现 ${issues.total} 处引用问题：\n${issues.details.slice(0, 8).join('\n')}${issues.details.length > 8 ? '\n…' : ''}\n\n仍要继续导出吗？（缺失文献会在正文中显示为 [?缺失文献:键]）`,
          confirmText: '仍然导出',
        })
        if (!ok) return
      }
      await runExport({ format })
    }

    /**
     * 导出弹窗：可选范围（整书 / 当前章节 / 所选章节）、本次引用样式，先看引用检查与 Markdown 预览，再导出。
     * 范围导出时参考文献按导出范围重新编号。
     */
    function openExportModal({ scope = 'all' } = {}) {
      if (!S.data.project) return
      const hit = S.ui.selectedChapterId ? findChapter(S.data.outline, S.ui.selectedChapterId) : null
      let mode = scope === 'current' && !hit ? 'all' : scope
      let styleKey = S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
      const selected = new Set(hit ? subtreeIds(hit.node) : [])
      let focusId = null
      let btnMd = null, btnDocx = null, btnPreview = null
      // 上一次预览对应的「范围 + 样式」；变了就撤掉旧预览，免得照着旧内容导出新范围
      let previewKey = null
      const scopeKey = () => { const ids = idsFor(); return JSON.stringify([mode, ids ? [...ids].sort() : null, styleKey]) }
      const seg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': '导出范围' })
      const styleSeg = h('div', { class: 'wd-seg', role: 'group', 'aria-label': '引用样式' })
      const list = h('div', { class: 'wd-pick-list', style: { maxHeight: '32vh', overflow: 'auto' } })
      const summary = h('div', { class: 'wd-form-hint', style: { marginTop: '8px' } })
      const issueBox = h('div', { class: 'wd-form-hint', style: { marginTop: '6px' } })
      const previewBox = h('div', { style: { marginTop: '8px' } })
      const idsFor = () => (mode === 'all' ? null : mode === 'current' ? (hit ? [hit.node.id] : null) : [...selected])
      const emptyScope = () => { const ids = idsFor(); return ids !== null && !ids.length }

      const refresh = () => {
        seg.replaceChildren()
        ;[['all', '整书'], ['current', '当前章节'], ['selected', '所选章节']].forEach(([k, label]) => {
          seg.appendChild(h('button', {
            class: 'wd-seg-btn' + (mode === k ? ' on' : ''),
            type: 'button',
            disabled: k === 'current' && !hit,
            'aria-pressed': mode === k ? 'true' : 'false',
            onClick: () => { mode = k; refresh() },
          }, label))
        })
        styleSeg.replaceChildren()
        ;[['gb7714', 'GB/T 7714-2015'], ['apa', 'APA 7']].forEach(([k, label]) => {
          styleSeg.appendChild(h('button', {
            class: 'wd-seg-btn' + (styleKey === k ? ' on' : ''),
            type: 'button',
            'aria-pressed': styleKey === k ? 'true' : 'false',
            onClick: () => { styleKey = k; refresh() },
          }, label))
        })
        const ids = idsFor()
        const locked = mode !== 'selected'
        const curIds = hit ? new Set(subtreeIds(hit.node)) : new Set()
        list.replaceChildren()
        flatten(S.data.outline).forEach(({ node, depth }) => {
          const checked = ids === null ? true : mode === 'current' ? curIds.has(node.id) : selected.has(node.id)
          const partial = mode === 'selected' && !checked && subtreeIds(node).some(id => selected.has(id))
          const words = countWords(node.draft)
          const cb = h('input', {
            type: 'checkbox',
            checked,
            disabled: locked,
            dataset: { id: node.id },
            'aria-label': `导出「${node.title || '未命名章节'}」`,
            ref: el => { el.indeterminate = partial },
            onChange: e => {
              const own = subtreeIds(node)
              if (e.target.checked) own.forEach(id => selected.add(id))
              else own.forEach(id => selected.delete(id))
              focusId = node.id
              refresh()
            },
          })
          list.appendChild(h('label', { class: 'wd-pick-row', style: { paddingLeft: (6 + depth * 16) + 'px', cursor: locked ? 'default' : 'pointer' } },
            cb,
            h('span', { class: 'wd-pick-main' },
              h('span', { class: 'wd-pick-title' }, node.title || '未命名章节'),
              h('span', { class: 'wd-node-words', style: { marginLeft: '8px' } }, words ? `${words} 字` : '空白'),
            ),
          ))
        })
        if (focusId) {
          // 勾选后重绘会把复选框换掉，这里按 data-id 找回并还焦点（不依赖全局 CSS.escape）。
          // 焦点找回只是锦上添花，绝不能因为它抛错而跳过后面的摘要 / 引用检查 / 按钮状态刷新。
          try {
            const again = [...list.querySelectorAll('input[data-id]')].find(el => el.dataset.id === focusId)
            if (again) again.focus()
          } catch { /* ignore */ }
          focusId = null
        }
        const nodes = scopeChapters(ids)
        const flat = nodes ? flatten(nodes) : flatten(S.data.outline)
        // 「所选章节」一个都没勾时 scopeChapters 返回 null（整书），但导出按钮是禁用的，
        // 这里不能显示整书摘要，必须明说「请至少勾选一个章节」。
        if (emptyScope() || (nodes && !nodes.length)) {
          summary.textContent = '请至少勾选一个章节。'
          issueBox.replaceChildren()
        } else {
          const pool = new Set(S.data.refs.map(r => r.key))
          const keys = new Set()
          flat.forEach(({ node }) => {
            for (const m of String(node.draft || '').matchAll(/\[\[cite:([^\]]+)\]\]/g)) splitCiteKeys(m[1]).forEach(k => keys.add(k))
          })
          const cited = [...keys].filter(k => pool.has(k)).length
          const words = flat.reduce((sum, { node }) => sum + countWords(node.draft), 0)
          summary.textContent = `将导出 ${flat.length} 个章节 · 约 ${words} 字 · 正文引用 ${cited} 篇文献（参考文献按导出范围重新编号）`
          const issues = clientIssues(nodes || S.data.outline)
          issueBox.replaceChildren()
          if (!issues.total) {
            issueBox.appendChild(h('div', null, '✓ 所选范围内没有发现引用问题'))
          } else {
            issueBox.appendChild(h('div', { style: { color: 'var(--wd-error)' } }, `⚠ 发现 ${issues.total} 处引用问题（缺失文献在正文中会显示为 [?缺失文献:键]）：`))
            const ul = h('ul', { style: { margin: '4px 0 0', paddingLeft: '18px' } })
            issues.details.slice(0, 12).forEach(d => ul.appendChild(h('li', null, d)))
            if (issues.details.length > 12) ul.appendChild(h('li', null, `… 共 ${issues.details.length} 处`))
            issueBox.appendChild(ul)
          }
        }
        if (btnMd) btnMd.disabled = emptyScope()
        if (btnDocx) btnDocx.disabled = emptyScope()
        if (btnPreview) btnPreview.disabled = emptyScope()
        if (previewKey !== null && previewKey !== scopeKey()) {
          previewKey = null
          previewBox.replaceChildren(h('div', { class: 'wd-form-hint' }, '范围或引用样式已变化，上次预览已失效，请重新点击「预览 Markdown」。'))
        }
      }

      btnPreview = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: async () => {
        if (emptyScope()) return
        const key = scopeKey()
        btnPreview.disabled = true
        previewBox.replaceChildren(h('div', { class: 'wd-form-hint' }, '正在生成预览…'))
        try {
          try { await flushSave() } catch { /* ignore */ }
          const r = await requestExport({ format: 'md', chapterIds: idsFor(), styleKey })
          if (scopeKey() !== key) {
            // 请求在途时范围 / 样式又变了：这份预览已经不对应现在的导出内容
            previewBox.replaceChildren(h('div', { class: 'wd-form-hint' }, '范围或引用样式已变化，上次预览已失效，请重新点击「预览 Markdown」。'))
            return
          }
          previewKey = key
          previewBox.replaceChildren(
            h('div', { class: 'wd-form-hint', style: { marginBottom: '4px' } }, `预览（未下载）· ${r.filename} · 参考文献 ${r.referenceCount} 条${r.warnings.length ? ' · ' + r.warnings[0] : ''}`),
            h('pre', { class: 'wd-filepre', style: { maxHeight: '30vh' } }, r.markdown),
          )
        } catch (e) {
          previewBox.replaceChildren(h('div', { class: 'wd-err-text' }, '预览失败：' + e.message))
        } finally { btnPreview.disabled = emptyScope() }
      } }, '预览 Markdown')

      const doExport = async format => {
        if (emptyScope()) return
        const ok = await runExport({ format, chapterIds: idsFor(), styleKey })
        if (ok) closeModal()
      }
      const footer = [
        h('span', { class: 'wd-form-hint', style: { marginRight: 'auto' } }, '引用样式只影响本次导出，不改动项目设置。'),
        h('button', { class: 'wd-btn', type: 'button', onClick: () => closeModal() }, '取消'),
        h('button', { class: 'wd-btn', type: 'button', ref: el => { btnDocx = el }, onClick: () => doExport('docx') }, ic('download', 13), '导出 Word'),
        h('button', { class: 'wd-btn wd-btn-primary', type: 'button', ref: el => { btnMd = el }, onClick: () => doExport('md') }, ic('download', 13), '导出 Markdown'),
      ]
      refresh()
      showModal({
        title: '导出',
        width: 720,
        content: h('div', null,
          h('div', { class: 'wd-form-row' }, h('label', null, '范围'), seg),
          list,
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } }, h('label', null, '引用样式'), styleSeg),
          summary,
          issueBox,
          h('div', { style: { marginTop: '8px' } }, btnPreview),
          previewBox,
        ),
        footer,
      })
      // 初始焦点落在当前生效的范围按钮上（从菜单「导出当前章节… / 导出所选章节…」进来时不该停在「整书」）
      const activeScope = seg.querySelector('.wd-seg-btn.on')
      if (activeScope) { try { activeScope.focus({ preventScroll: true }) } catch { /* ignore */ } }
    }

    /* ───────────────────────── actions: trash / recycle bin ───────────────────────── */

    async function openTrashModal() {
      try { await flushSave() } catch { /* ignore */ }
      let data
      try {
        data = await api('/trash')
      } catch (e) {
        toast(e.message || '读取回收站失败', 'err')
        return
      }
      showTrashModal(data)
    }

    function showTrashModal(data) {
      const body = h('div', { class: 'wd-trash' })

      async function reload() {
        try {
          const next = await api('/trash')
          paint(next)
        } catch (e) {
          toast(e.message || '读取回收站失败', 'err')
        }
      }

      async function restoreItem(type, item, btn) {
        if (btn) btn.disabled = true
        try {
          await api('/trash/restore', {
            method: 'POST',
            body: { type, backupId: item.backupId, projectId: item.projectId },
          })
          const label = type === 'project' ? `项目「${item.name}」` : type === 'note' ? `笔记「${item.title}」` : `资料「${item.name}」`
          toast(`已恢复${label}`)
          if (type !== 'project' && S.data.project && item.projectId === S.data.project.id) {
            if (type === 'note') {
              const r = await api(`/projects/${item.projectId}/notes?summary=1`)
              S.data.notes = r.notes || []
              S.cache.noteFull = {}
            } else if (type === 'file') {
              const r = await api(`/projects/${item.projectId}/files`)
              S.data.files = r.files || []
            }
            render()
          }
          await loadProjects()
          await reload()
        } catch (e) {
          toast(e.message || '恢复失败', 'err')
          if (btn) btn.disabled = false
        }
      }

      function itemRow(type, item, iconName) {
        const title = type === 'project' ? item.name : type === 'note' ? item.title : item.name
        const metaParts = []
        if (type === 'project') {
          metaParts.push(`${item.noteCount || 0} 笔记`, `${item.fileCount || 0} 资料`, `${item.refCount || 0} 文献`)
        } else {
          metaParts.push(item.projectName || '')
          if (type === 'file' && item.size) metaParts.push(fmtSize(item.size))
        }
        metaParts.push('删除于 ' + (fmtTime(item.deletedAt) || '未知时间'))
        const detail = type === 'note' ? (item.preview || '') : type === 'file' ? (item.relPath || '') : ''
        return h('div', { class: 'wd-trash-item' },
          h('div', { class: 'wd-trash-item-main' },
            h('div', { class: 't' }, ic(iconName, 13), h('span', null, title || '未命名')),
            h('div', { class: 's' }, metaParts.filter(Boolean).join(' · ')),
            detail ? h('div', { class: 'x' }, detail) : null,
          ),
          h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary',
            onClick: e => { e.stopPropagation(); restoreItem(type, item, e.currentTarget) },
          }, '恢复'),
        )
      }

      function group(title, count, children) {
        return h('div', { class: 'wd-trash-group' },
          h('div', { class: 'wd-trash-group-title' }, title, h('span', { class: 'wd-badge' }, String(count || 0))),
          children.length ? h('div', null, children) : h('div', { class: 'wd-faint', style: { padding: '6px 2px 10px', fontSize: '12px' } }, '暂无'),
        )
      }

      function paint(d) {
        const projects = d.projects || []
        const notes = d.notes || []
        const files = d.files || []
        body.innerHTML = ''
        const total = projects.length + notes.length + files.length
        if (!total) {
          body.appendChild(h('div', { class: 'wd-empty' }, '回收站是空的。\n删除的项目、笔记和资料会先保存在这里，可随时恢复。'))
          return
        }
        body.appendChild(h('div', { class: 'wd-form-hint', style: { marginBottom: '10px' } }, '删除的项目、笔记和资料会先进入回收站；点击「恢复」可还原。恢复项目时，其笔记、资料与大纲会一并恢复。'))
        body.appendChild(group('项目', projects.length, projects.map(x => itemRow('project', x, 'folder'))))
        body.appendChild(group('笔记', notes.length, notes.map(x => itemRow('note', x, 'note'))))
        body.appendChild(group('资料', files.length, files.map(x => itemRow('file', x, 'file'))))
      }

      paint(data)

      showModal({
        title: '回收站',
        width: 620,
        content: body,
        footer: [
          h('button', { class: 'wd-btn wd-btn-danger', style: { marginRight: 'auto' }, onClick: async () => {
            const ok = await confirmDialog({
              title: '清空回收站',
              message: '确定永久删除回收站中的所有项目、笔记和资料吗？此操作不可撤销。',
              confirmText: '清空回收站',
              danger: true,
            })
            if (!ok) return
            try {
              await api('/trash', { method: 'DELETE' })
              toast('回收站已清空')
              await reload()
            } catch (e) { toast(e.message || '清空失败', 'err') }
          } }, ic('trash', 13), '清空回收站'),
          h('button', { class: 'wd-btn', onClick: () => reload() }, ic('refresh', 13), '刷新'),
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
        ],
      })
    }

    /* ───────────────────────── render: shell (topbar / home / workspace) ───────────────────────── */

    /* —— per-project UI prefs (localStorage only, never written into project data) —— */
    function uiPrefsKey(id) { return `writing-desk:ui:${id}` }

    /* 用户显式的面板开关与面板宽度。窄窗口 / 纸面预算的自动收起只改 S.ui.leftOpen / S.ui.rightOpen，不改这里，
       所以切标签页、关引导条等任何 saveUiPrefs() 都不会把「自动收起」写进偏好。 */
    let panePrefs = { left: true, right: true, outlineWidth: 260, rightWidth: 320 }

    function saveUiPrefs() {
      if (!S.data.project) return
      try {
        localStorage.setItem(uiPrefsKey(S.data.project.id), JSON.stringify({
          mode: S.ui.mode, libTab: S.ui.libTab, leftOpen: panePrefs.left, rightOpen: panePrefs.right, focusMode: S.ui.focusMode,
          nextStepDismissed: S.ui.nextStepDismissed === true,
          helperOpen: S.ui.helperOpen === true,
          dockNote: S.ui.dockNote || null,
          rightWidth: S.ui.rightWidth,
          outlineWidth: S.ui.outlineWidth,
          bodyFont: S.ui.bodyFont === 'serif' ? 'serif' : 'sans',
          noteView: S.ui.noteView === 'board' ? 'board' : 'list',
          boardHideUsed: S.ui.boardHideUsed === true,
        }))
      } catch { /* ignore */ }
    }

    function loadUiPrefs() {
      S.ui.mode = 'write'
      S.ui.libTab = 'notes'
      panePrefs = { left: true, right: true, outlineWidth: PANE_LIMITS.left.def, rightWidth: PANE_LIMITS.right.def }
      S.ui.focusMode = false
      S.ui.nextStepDismissed = false
      S.ui.helperOpen = false
      S.ui.dockNote = null
      S.ui.rightWidth = PANE_LIMITS.right.def
      S.ui.outlineWidth = PANE_LIMITS.left.def
      S.ui.refsShowAll = false
      S.ui.bodyFont = 'sans'
      S.ui.noteView = 'list'
      S.ui.boardHideUsed = false
      if (S.data.project) {
        try {
          const p = JSON.parse(localStorage.getItem(uiPrefsKey(S.data.project.id)) || 'null')
          if (p && typeof p === 'object') {
            if (p.mode === 'library') S.ui.mode = 'library'
            if (['notes', 'files', 'refs'].includes(p.libTab)) S.ui.libTab = p.libTab
            if (p.leftOpen === false) panePrefs.left = false
            if (p.rightOpen === false) panePrefs.right = false
            if (p.focusMode === true) S.ui.focusMode = true
            if (p.nextStepDismissed === true) S.ui.nextStepDismissed = true
            if (p.helperOpen === true) S.ui.helperOpen = true
            if (typeof p.dockNote === 'string' && p.dockNote) S.ui.dockNote = p.dockNote
            if (typeof p.rightWidth === 'number' && isFinite(p.rightWidth)) S.ui.rightWidth = clampPaneWidth('right', p.rightWidth)
            if (typeof p.outlineWidth === 'number' && isFinite(p.outlineWidth)) S.ui.outlineWidth = clampPaneWidth('left', p.outlineWidth)
            if (p.bodyFont === 'serif' || p.bodyFont === 'sans') S.ui.bodyFont = p.bodyFont
            if (p.noteView === 'board' || p.noteView === 'list') S.ui.noteView = p.noteView
            if (p.boardHideUsed === true) S.ui.boardHideUsed = true
          }
        } catch { /* ignore */ }
      }
      panePrefs.outlineWidth = S.ui.outlineWidth
      panePrefs.rightWidth = S.ui.rightWidth
      S.ui.leftOpen = panePrefs.left
      S.ui.rightOpen = panePrefs.right
      // 换了项目 / 重新读了偏好：让窄窗口布局与纸面预算按当前宽度重新判定一次（即使宽度档位没变）
      invalidateNarrowLayout()
      resetPaneBudget()
    }

    function setMode(mode) {
      if (S.ui.mode === mode) return
      S.transient.peek = null
      // 离开资料库前把右栏未保存的笔记草稿存掉（失败会 toast，草稿仍留在内存里，切回来还在）
      if (S.ui.mode === 'library') flushLibDetailNote()
      S.ui.mode = mode
      saveUiPrefs()
      render()
    }

    function togglePane(which) {
      if (which === 'focus') {
        S.ui.focusMode = !S.ui.focusMode
        if (!S.ui.focusMode) { S.ui.leftOpen = true; S.ui.rightOpen = true; panePrefs.left = true; panePrefs.right = true }
      } else if (S.ui.focusMode) {
        // Clicking a rail while focused leaves focus mode and opens just that pane.
        S.ui.focusMode = false
        S.ui.leftOpen = which === 'left'
        S.ui.rightOpen = which === 'right'
        panePrefs.left = S.ui.leftOpen
        panePrefs.right = S.ui.rightOpen
      } else if (which === 'left') {
        S.ui.leftOpen = !S.ui.leftOpen
        panePrefs.left = S.ui.leftOpen
      } else if (which === 'right') {
        S.ui.rightOpen = !S.ui.rightOpen
        panePrefs.right = S.ui.rightOpen
      }
      // 手动开关之后，纸面预算不再自动恢复 / 收起这一栏（同一宽度下尊重用户的选择）
      if (which === 'left' || which === 'right') notePaneToggled(which)
      saveUiPrefs()
      render()
    }

    /* —— dropdown menu (closes on outside click / Esc / re-render) —— */
    let menuCloser = null

    function closeMenus() {
      if (menuCloser) { const c = menuCloser; menuCloser = null; c() }
    }

    function openMenu(anchor, items, align) {
      closeMenus()
      const menu = h('div', { class: 'wd-menu', role: 'menu' }, items.map(it => it.divider
        ? h('div', { class: 'wd-menu-sep', role: 'separator' })
        : h('button', {
            class: 'wd-menu-item' + (it.checked ? ' checked' : ''),
            role: 'menuitem',
            disabled: !!it.disabled,
            // 先把焦点还给触发按钮：菜单项马上会被移除，若它打开了弹窗，弹窗关闭时才能把焦点还回触发按钮
            onClick: () => { closeMenus(); try { anchor.focus({ preventScroll: true }) } catch { /* ignore */ } if (it.onClick) it.onClick() },
          },
            it.icon ? ic(it.icon, 14) : null,
            h('span', { class: 'wd-menu-label' }, it.label),
            it.hint ? h('span', { class: 'wd-menu-hint' }, it.hint) : null,
            it.checked ? ic('check', 13) : null,
          )))
      document.body.appendChild(menu)
      const r = anchor.getBoundingClientRect()
      menu.style.top = `${Math.round(r.bottom + 6)}px`
      if (align === 'left') {
        const mw = menu.offsetWidth || 200
        menu.style.left = `${Math.max(8, Math.min(Math.round(r.left), window.innerWidth - mw - 8))}px`
      } else {
        menu.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`
      }
      anchor.setAttribute('aria-haspopup', 'menu')
      anchor.setAttribute('aria-expanded', 'true')
      const off = e => { if (!menu.contains(e.target) && !anchor.contains(e.target)) closeMenus() }
      // 键盘：Esc 关闭并把焦点还给触发按钮；↑/↓/Home/End 在菜单项间移动；Tab 收起菜单后从触发按钮继续
      const key = e => {
        if (e.key === 'Escape') { closeMenus(); anchor.focus(); return }
        if (e.key === 'Tab') { closeMenus(); anchor.focus(); return }
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
        const all = [...menu.querySelectorAll('.wd-menu-item:not(:disabled)')]
        if (!all.length) return
        e.preventDefault()
        const i = all.indexOf(document.activeElement)
        const next = e.key === 'Home' ? 0
          : e.key === 'End' ? all.length - 1
          : e.key === 'ArrowDown' ? (i + 1) % all.length
          : (i - 1 + all.length) % all.length
        all[next].focus()
      }
      setTimeout(() => {
        document.addEventListener('mousedown', off)
        document.addEventListener('keydown', key, true)
      }, 0)
      menuCloser = () => {
        document.removeEventListener('mousedown', off)
        document.removeEventListener('keydown', key, true)
        menu.remove()
        anchor.setAttribute('aria-expanded', 'false')
      }
      const first = menu.querySelector('.wd-menu-item:not(:disabled)')
      if (first) first.focus()
    }

    function buildModelSelect() {
      const modelSel = h('select', { class: 'wd-select wd-model-select', title: 'AI 模型（用于生成与修订）' },
        h('option', { value: '' }, S.data.models.length ? '选择模型…' : '无可用模型'),
        S.data.models.map(m => h('option', { value: modelValue(m) }, m.name === m.model ? m.model : `${m.name} · ${m.model}`)),
      )
      modelSel.value = modelValue(S.ui.model)
      modelSel.addEventListener('change', () => {
        const hit = S.data.models.find(m => modelValue(m) === modelSel.value)
        S.ui.model = hit ? { provider: hit.provider, model: hit.model } : null
        try { localStorage.setItem(MODEL_KEY, JSON.stringify(S.ui.model)) } catch { /* ignore */ }
        if (S.data.project && S.ui.model) {
          api(`/projects/${S.data.project.id}`, { method: 'PATCH', body: { model: S.ui.model } }).catch(() => {})
        }
      })
      return modelSel
    }

    async function setCitationStyle(styleKey) {
      if (!S.data.project || S.data.project.citationStyle === styleKey) return
      try {
        const r = await api(`/projects/${S.data.project.id}`, { method: 'PATCH', body: { citationStyle: styleKey } })
        S.data.project = r.project
        toast('引用样式已切换为 ' + (styleKey === 'apa' ? 'APA 7' : 'GB/T 7714-2015'))
        render()
      } catch (e) { toast(e.message, 'err') }
    }

    function renderTopbar() {
      const projSel = h('select', { class: 'wd-select wd-proj-select', title: '切换项目' },
        h('option', { value: '' }, S.data.projects.length ? '切换项目…' : '暂无项目'),
        S.data.projects.map(p => h('option', { value: p.id }, p.name)),
      )
      projSel.value = S.data.project ? S.data.project.id : ''
      projSel.addEventListener('change', () => {
        const id = projSel.value
        if (!id) {
          if (S.ui.view === 'project') backHome()
          return
        }
        if (S.data.project && id === S.data.project.id) return
        selectProject(id)
      })

      const savedLbl = h('span', null, S.transient.saveState === 'saving' ? '保存中…' : S.transient.saveState === 'error' ? '保存失败' : `已保存 ${fmtTime(S.transient.lastSavedAt)}`)
      const savedot = h('span', { class: 'wd-savedot' + (S.transient.saveState === 'saving' ? ' saving' : S.transient.saveState === 'error' ? ' err' : '') }, h('i'), savedLbl)
      if (!S.data.project) savedot.style.display = 'none'

      const modeSwitch = S.data.project
        ? h('div', { class: 'wd-seg', role: 'tablist', title: '写作 / 资料库' },
            h('button', { class: 'wd-seg-btn' + (S.ui.mode === 'write' ? ' on' : ''), role: 'tab', 'aria-selected': String(S.ui.mode === 'write'), onClick: () => setMode('write') }, ic('pen', 13), '写作'),
            h('button', { class: 'wd-seg-btn' + (S.ui.mode === 'library' ? ' on' : ''), role: 'tab', 'aria-selected': String(S.ui.mode === 'library'), onClick: () => setMode('library') }, ic('book', 13), '资料库'),
          )
        : null

      const historyBtn = S.data.project
        ? h('button', { class: 'wd-btn wd-btn-sm', title: '历史版本（对比 / 恢复）', 'aria-haspopup': 'dialog', 'aria-expanded': String(!!S.ui.historyOpen), dataset: { historyBtn: '1' }, onClick: () => toggleHistory() }, ic('history', 14), '历史')
        : null

      const exportBtn = S.data.project
        ? h('button', { class: 'wd-btn wd-btn-sm', title: '导出（范围 / 预览 / 格式）', 'aria-haspopup': 'menu', onClick: e => openMenu(e.currentTarget, [
            { label: '导出…（范围 / 预览）', icon: 'download', onClick: () => openExportModal({ scope: 'all' }) },
            { label: '导出当前章节…', icon: 'download', disabled: !S.ui.selectedChapterId, hint: S.ui.selectedChapterId ? '' : '先选章节', onClick: () => openExportModal({ scope: 'current' }) },
            { label: '导出所选章节…', icon: 'download', onClick: () => openExportModal({ scope: 'selected' }) },
          ]) }, ic('download', 14), '导出', ic('down', 11))
        : null

      const focusBtn = S.data.project
        ? h('button', {
            class: 'wd-iconbtn' + (S.ui.focusMode ? ' on' : ''), type: 'button',
            title: S.ui.focusMode ? '退出专注模式（⌘\\）' : '专注模式：收起两侧面板（⌘\\）',
            'aria-label': '专注模式', 'aria-pressed': String(!!S.ui.focusMode),
            onClick: () => togglePane('focus'),
          }, ic('focus', 15))
        : null

      const moreItems = []
      if (S.data.project) {
        moreItems.push({ label: '项目设置…', icon: 'settings', onClick: openProjectSettings })
        moreItems.push({ label: '快捷键一览', icon: 'note', onClick: openShortcutsModal })
        moreItems.push({ divider: true })
        moreItems.push({ label: '引用样式：GB/T 7714', checked: (S.data.project.citationStyle || 'gb7714') === 'gb7714', onClick: () => setCitationStyle('gb7714') })
        moreItems.push({ label: '引用样式：APA 7', checked: S.data.project.citationStyle === 'apa', onClick: () => setCitationStyle('apa') })
        moreItems.push({ divider: true })
        moreItems.push({ label: '正文字体：黑体', icon: 'pen', checked: S.ui.bodyFont !== 'serif', onClick: () => setBodyFont('sans') })
        moreItems.push({ label: '正文字体：宋体', icon: 'pen', checked: S.ui.bodyFont === 'serif', onClick: () => setBodyFont('serif') })
        moreItems.push({ divider: true })
      }
      moreItems.push({ label: '回收站', icon: 'trash', onClick: openTrashModal })
      const moreBtn = h('button', { class: 'wd-iconbtn', type: 'button', title: '更多（项目设置 / 快捷键 / 引用样式 / 正文字体 / 回收站）', 'aria-label': '更多', 'aria-haspopup': 'menu', onClick: e => openMenu(e.currentTarget, moreItems) }, ic('more', 15))

      return h('header', { class: 'wd-topbar' },
        h('div', { class: 'wd-brand' }, h('span', { class: 'wd-brand-ic', html: ICONS.pen }), h('span', null, '写作台')),
        S.data.project ? projSel : null,
        savedot,
        h('div', { class: 'wd-topbar-spacer' }),
        modeSwitch,
        historyBtn,
        exportBtn,
        focusBtn,
        moreBtn,
      )
    }

    /** 正文字体偏好：黑体（默认）/ 宋体；只影响纸面与镜像层，按项目记住。 */
    function setBodyFont(font) {
      const next = font === 'serif' ? 'serif' : 'sans'
      if (S.ui.bodyFont === next) return
      S.ui.bodyFont = next
      saveUiPrefs()
      const app = rootEl && rootEl.querySelector('.wd-app')
      if (app) app.dataset.bodyFont = next
      toast(next === 'serif' ? '正文字体：宋体' : '正文字体：黑体')
    }

    function renderRail(side) {
      return h('button', {
        class: 'wd-rail',
        title: side === 'left' ? '展开章节大纲' : '展开本章材料',
        onClick: () => togglePane(side),
      }, side === 'left' ? '大纲' : '材料')
    }

    /** The single most useful next action for the current project state. */
    function nextStep() {
      if (!S.data.project) return null
      const flat = flatten(S.data.outline)
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!S.data.refs.length) return { label: '同步 Zotero 文献', hint: '项目文献池还是空的', btn: '同步', run: syncRefsFromZotero }
      if (!S.data.notes.length) return { label: '导入 Zotero 批注', hint: '还没有笔记，写正文时没有可引的摘录', btn: '导入', run: importZoteroNotes }
      if (!flat.length) return { label: '建立章节大纲', hint: '还没有章节', btn: '新建章节', run: () => addChapter(null), alt: 'AI 建议大纲', altRun: aiSuggestOutline }
      if (hit && !(hit.node.noteIds || []).length && !(hit.node.fileIds || []).length) return { label: '为本章挂材料', hint: `「${hit.node.title}」还没有关联材料`, btn: '添加笔记', run: () => openLinksModal('note') }
      if (hit && !String(hit.node.draft || '').trim()) return { label: `写「${hit.node.title}」的正文`, hint: '这一节还没有正文', btn: '开始写', run: focusDraftInput }
      const emptyCh = flat.find(x => !String(x.node.draft || '').trim())
      if (emptyCh) return { label: '继续写下一节', hint: `「${emptyCh.node.title}」还没有正文`, btn: '写下一节', run: () => { expandAncestors(emptyCh.node.id); S.ui.selectedChapterId = emptyCh.node.id; S.transient.sel = null; refreshChapterView(); setTimeout(focusDraftInput, 40) } }
      return { label: '导出', hint: '所有章节都有内容了', btn: '导出 Markdown', run: () => exportProject('md') }
    }

    /** 「下一步」引导：渲染成大纲面板底部的一行按钮（整行可点），不再占用正文上方的高度。 */
    function renderNextStepBar() {
      if (S.ui.nextStepDismissed) return null
      const step = nextStep()
      if (!step) return null
      return h('button', {
        class: 'wd-nextstep',
        title: (step.hint ? step.hint + '。' : '') + `点击：${step.btn}`,
        onClick: () => step.run(),
      },
        h('span', { class: 'lbl' }, '下一步'),
        h('span', { class: 't' }, step.label),
        h('span', { class: 'go' }, ic('right', 12)),
      )
    }

    /** 重命名章节等「就地更新」之后只重绘引导条，不触发整页重绘（避免打断正在输入的标题框）。 */
    function refreshNextStepBar() {
      if (!rootEl) return
      const old = rootEl.querySelector('.wd-nextstep')
      if (!old) return
      const next = renderNextStepBar()
      if (next) old.replaceWith(next)
      else old.remove()
    }

    function renderWorkspace() {
      if (S.transient.loadingProject) {
        return h('div', { class: 'wd-loading' }, '正在载入项目…')
      }
      if (S.ui.mode === 'library') {
        return h('div', { class: 'wd-ws lib' }, renderLibrary(), renderHistoryDrawer())
      }
      const showLeft = S.ui.leftOpen && !S.ui.focusMode
      const showRight = S.ui.rightOpen && !S.ui.focusMode
      return h('div', { class: 'wd-ws' + (S.ui.focusMode ? ' focus' : '') },
        showLeft ? [renderOutlinePane(), renderPaneSplitter('left')] : renderRail('left'),
        h('div', { class: 'wd-center', 'data-region': 'center' }, renderRunBar(), renderEditorPane(), renderNotePeekDrawer()),
        showRight ? [renderPaneSplitter('right'), S.ui.dockNote ? renderDockPane() : renderMaterialsPane()] : renderRail('right'),
        renderHistoryDrawer(),
      )
    }

    function renderHome() {
      const zOk = S.data.health && S.data.health.zotero
      const zPending = !S.data.health && S.transient.healthPending
      return h('div', { class: 'wd-home wd-scroll', 'data-scroll-key': 'home' },
        h('div', { class: 'wd-home-inner' },
          h('h1', null, '写作台'),
          h('div', { class: 'wd-sub' }, '把 Zotero 文献、笔记资料、章节大纲和 AI 初稿放在同一张桌面上。'),
          h('div', { class: 'wd-home-status' + (zOk ? '' : ' off') },
            h('span', { class: 'dot' }),
            zPending
              ? h('span', null, '正在检查本地 Zotero MCP 连接…')
              : zOk
                ? h('span', null, '本地 Zotero MCP 已连接，可以创建项目并同步文献。')
                : h('span', null, '未连接到本地 Zotero MCP 服务（http://127.0.0.1:23120/mcp）。请确认 Zotero 与 Zotero MCP 插件正在运行。', S.data.health?.error ? `（${S.data.health.error}）` : ''),
          ),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
            h('button', { class: 'wd-btn wd-btn-primary', onClick: openNewProjectModal }, ic('plus', 15), '新建写作项目'),
            h('button', { class: 'wd-btn', onClick: loadProjects }, ic('refresh', 14), '刷新'),
            h('button', { class: 'wd-btn', onClick: openTrashModal }, ic('trash', 14), '回收站'),
            h('span', { class: 'wd-faint', style: { fontSize: '12px' } }, `数据保存在本机 ${S.data.dataDir || S.data.health?.dataDir || ''}`),
          ),
          S.data.projects.length
            ? h('div', { class: 'wd-cards' }, S.data.projects.map(p =>
                h('div', { class: 'wd-card', onClick: () => selectProject(p.id) },
                  h('div', { class: 'wd-card-title' }, p.name),
                  h('div', { class: 'wd-card-meta' },
                    h('span', { class: 'wd-badge' }, `${p.chapterCount || 0} 节`),
                    h('span', { class: 'wd-badge' }, `${p.wordCount || 0} 字`),
                    h('span', { class: 'wd-badge' }, `${p.refCount || 0} 文献`),
                    h('span', { class: 'wd-badge' }, `${p.noteCount || 0} 笔记`),
                    p.fileCount ? h('span', { class: 'wd-badge' }, `${p.fileCount} 资料`) : null,
                  ),
                  h('div', { class: 'wd-card-foot' },
                    h('span', null, `更新于 ${fmtTime(p.updatedAt)}`),
                    h('span', null, p.citationStyle === 'apa' ? 'APA 7' : 'GB/T 7714'),
                  ),
                )))
            : h('div', { class: 'wd-empty' }, '还没有写作项目。点击「新建写作项目」开始：项目会自动在 Zotero 的「写作项目」文件夹下建立对应集合。'),
        ))
    }

    /* ───────────────────────── render: outline pane ───────────────────────── */

    function renderOutlineTree(nodes, depth = 0) {
      const flatAll = flatten(S.data.outline)
      return h('div', { class: depth ? 'wd-node-children' : null }, (nodes || []).map(node => {
        const flatIdx = flatAll.findIndex(x => x.node.id === node.id)
        const words = countWords(node.draft)
        const active = S.ui.selectedChapterId === node.id
        const hasKids = node.children && node.children.length > 0
        const collapsed = !!S.ui.collapsed[node.id]
        const matCount = (node.noteIds?.length || 0) + (node.fileIds?.length || 0)
        const caret = h('button', {
          class: 'wd-node-caret' + (hasKids ? '' : ' leaf'),
          title: collapsed ? '展开' : '折叠',
          onClick: e => { e.stopPropagation(); S.ui.collapsed[node.id] = !collapsed; refreshRegion('outline') },
        }, ic(collapsed ? 'right' : 'down', 12))
        const row = h('div', {
          class: 'wd-node-row' + (active ? ' active' : ''),
          style: { paddingLeft: '2px' },
          tabindex: '0',
          role: 'treeitem',
          'aria-selected': String(active),
          draggable: 'true',
          dataset: { chapterId: node.id },
          title: '单击选中（键盘焦点留在大纲）；Enter 进入正文，⇧Enter 新建同级，⌥↑/⌥↓ 上下移动，⌘⌫ 删除，Space 折叠',
          // 单击只选中、不抢焦点：想用 ↑↓ 切换章节不必先点两次
          onClick: () => { if (S.ui.selectedChapterId !== node.id) selectChapter(node.id, true) },
          onDblclick: () => setTimeout(focusSelectedChapter, 20),
          onKeydown: e => {
            if (e.target !== row) return
            if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); e.stopPropagation(); addSiblingChapter(node.id) }
            else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); focusSelectedChapter() }
            else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); moveChapter(node.id, -1) }
            else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); moveChapter(node.id, 1) }
            else if ((e.metaKey || e.ctrlKey) && e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); deleteChapter(node.id) }
            else if (e.key === ' ' && hasKids) { e.preventDefault(); e.stopPropagation(); S.ui.collapsed[node.id] = !collapsed; refreshRegion('outline') }
            else if (!e.altKey && !e.metaKey && !e.ctrlKey && e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); selectAdjacentChapter(-1, true) }
            else if (!e.altKey && !e.metaKey && !e.ctrlKey && e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); selectAdjacentChapter(1, true) }
          },
          onDragstart: e => startChapterDrag(e, node.id),
          onDragover: e => overChapterDrag(e, row, node.id),
          onDragleave: e => { if (!row.contains(e.relatedTarget)) delete row.dataset.dropPos },
          onDrop: e => dropChapterDrag(e, row, node.id),
          onDragend: () => endChapterDrag(),
        },
          h('span', { class: 'wd-node-grip', 'aria-hidden': 'true' }, ic('grip', 10)),
          caret,
          statusDot(node, 'wd-node-dot'),
          h('span', { class: 'wd-node-title', title: node.title }, node.title || '未命名章节'),
          h('span', { class: 'wd-node-words', title: matCount ? `已关联 ${matCount} 项材料` : '' }, words ? `${words}字` : (node.targetWords ? `/ ${node.targetWords}` : '')),
          h('button', {
            class: 'wd-iconbtn wd-node-more',
            title: '更多操作',
            'aria-label': '更多操作',
            onClick: e => {
              e.stopPropagation()
              openMenu(e.currentTarget, [
                { icon: 'plus', label: '新建同级章节', hint: '⇧Enter', onClick: () => addSiblingChapter(node.id) },
                { icon: 'plus', label: '新建子章节', onClick: () => addChapter(node.id) },
                { divider: true },
                { icon: 'check', label: node.done ? '取消定稿标记' : '标记为定稿', onClick: () => toggleChapterDone(node.id) },
                { icon: 'up', label: '上移', hint: '⌥↑', disabled: flatIdx <= 0, onClick: () => moveChapter(node.id, -1) },
                { icon: 'down', label: '下移', hint: '⌥↓', disabled: flatIdx < 0 || flatIdx >= flatAll.length - 1, onClick: () => moveChapter(node.id, 1) },
                { divider: true },
                { icon: 'trash', label: '删除章节', hint: '⌘⌫', onClick: () => deleteChapter(node.id) },
              ])
            },
          }, ic('more', 13)),
        )
        return h('div', null, row, hasKids && !collapsed ? renderOutlineTree(node.children, depth + 1) : null)
      }))
    }

    /** 大纲树主体（可由 refreshRegion('outline') 就地重绘）。 */
    function buildOutlineTreeRegion() {
      return S.data.outline.length
        ? renderOutlineTree(S.data.outline)
        : h('div', { class: 'wd-empty' }, '还没有章节。\n点右上角「＋ 章节」手动添加、粘贴 Markdown 大纲导入，或让 AI 先给一份大纲建议。')
    }

    /** 大纲面板主体（可由 refreshRegion('outline') 就地重绘）：标题栏、进度条、章节树、页脚。 */
    function buildOutlineRegion() {
      const flat = flatten(S.data.outline)
      const totalW = flat.reduce((s, x) => s + countWords(x.node.draft), 0)
      const totalT = flat.reduce((s, x) => s + (Number(x.node.targetWords) || 0), 0)
      const pct = totalT > 0 ? Math.min(100, Math.round(totalW / totalT * 100)) : 0
      const issues = clientIssues()
      return [
        h('div', { class: 'wd-pane-head' },
          h('span', { class: 'wd-pane-title' }, '章节大纲'),
          h('span', { class: 'wd-faint wd-outline-total', style: { fontSize: '11.5px' }, title: '已写字数 / 目标字数' }, `${totalW}${totalT ? ' / ' + totalT : ''} 字`),
          h('span', { style: { flex: 1 } }),
          h('button', {
            class: 'wd-btn wd-btn-sm',
            title: '添加章节 / 导入大纲 / AI 建议大纲',
            onClick: e => openMenu(e.currentTarget, [
              { icon: 'plus', label: '手动添加一级章节', onClick: () => addChapter(null) },
              { icon: 'upload', label: '导入大纲（Markdown）', onClick: openImportOutlineModal },
              { icon: 'spark', label: 'AI 建议大纲', disabled: !S.ui.model, hint: S.ui.model ? '' : '未选模型', onClick: aiSuggestOutline },
            ], 'left'),
          }, ic('plus', 13), '章节 ▾'),
          h('button', { class: 'wd-iconbtn', title: '收起大纲', onClick: () => togglePane('left') }, ic('close', 13)),
        ),
        totalT > 0 ? h('div', { style: { padding: '0 10px 8px' } },
          h('div', { style: { height: '5px', borderRadius: '3px', background: 'var(--wd-bg2)', overflow: 'hidden' } },
            h('div', { style: { width: pct + '%', height: '100%', background: 'var(--wd-accent)', opacity: .75 } }))) : null,
        h('div', { class: 'wd-tree wd-scroll', 'data-scroll-key': 'outline-tree' }, buildOutlineTreeRegion()),
        h('div', { class: 'wd-outline-foot' },
          renderNextStepBar(),
          h('div', { class: 'wd-outline-foot-row' },
            h('button', {
              class: 'wd-btn wd-btn-sm',
              disabled: !S.ui.model || !flat.length || !!(S.transient.run && S.transient.run.running),
              title: '按大纲顺序为空白章节逐节生成初稿（不会覆盖已有内容）',
              onClick: runFullDraft,
            }, ic('spark', 12), '全文初稿'),
            h('span', { class: 'grow' }),
            h('button', {
              class: 'wd-iconbtn',
              title: '更多：引用检查、显示 / 隐藏「下一步」引导',
              'aria-label': '更多',
              onClick: e => openMenu(e.currentTarget, [
                { icon: 'warn', label: issues.total ? `引用检查（${issues.total} 处待处理）` : '引用检查', onClick: checkIssuesDialog },
                { divider: true },
                S.ui.nextStepDismissed
                  ? { icon: 'plus', label: '显示「下一步」引导', onClick: () => { S.ui.nextStepDismissed = false; saveUiPrefs(); refreshRegion('outline') } }
                  : { icon: 'close', label: '不再提示「下一步」', onClick: () => { S.ui.nextStepDismissed = true; saveUiPrefs(); refreshRegion('outline') } },
              ], 'right'),
            }, ic('more', 14)),
          ),
          flat.length ? h('div', { class: 'wd-outline-legend' }, '↑↓ 切换 · Enter 写正文 · ⇧Enter 新建同级 · ⌥↑↓ 移动') : null,
        ),
      ]
    }

    function renderOutlinePane() {
      return h('div', { class: 'wd-outline', 'data-region': 'outline', style: { width: paneWidthPx('left') + 'px' } }, buildOutlineRegion())
    }

    function focusSelectedChapter() {
      const ta = document.querySelector('.wd-draft')
      if (ta && S.ui.selectedChapterId) ta.focus()
    }

    function focusOutlineRow() {
      if (!rootEl) return
      const row = rootEl.querySelector('.wd-node-row.active')
      if (row) { try { row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'nearest' }) } catch { /* ignore */ } }
    }

    /* —— 拖拽排序 —— */

    function startChapterDrag(e, chapterId) {
      S.transient.dragChapterId = chapterId
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move'
        try { e.dataTransfer.setData('text/plain', chapterId) } catch { /* ignore */ }
      }
      const row = e.currentTarget
      if (row && row.classList) row.classList.add('dragging')
    }

    function overChapterDrag(e, row, targetId) {
      const id = S.transient.dragChapterId
      if (!id || id === targetId) return
      if (isDescendantOrSelf(id, targetId)) { delete row.dataset.dropPos; return }
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
      const rect = row.getBoundingClientRect()
      const ratio = (e.clientY - rect.top) / Math.max(1, rect.height)
      row.dataset.dropPos = ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside'
    }

    function dropChapterDrag(e, row, targetId) {
      const id = S.transient.dragChapterId
      const pos = row.dataset.dropPos
      delete row.dataset.dropPos
      if (!id || !pos || id === targetId) return
      e.preventDefault()
      e.stopPropagation()
      S.transient.dragChapterId = null
      moveChapterTo(id, targetId, pos)
    }

    function endChapterDrag() {
      S.transient.dragChapterId = null
      if (!rootEl) return
      for (const el of rootEl.querySelectorAll('.wd-node-row[data-drop-pos]')) delete el.dataset.dropPos
      for (const el of rootEl.querySelectorAll('.wd-node-row.dragging')) el.classList.remove('dragging')
    }

    /* ───────────────────────── render: editor / preview / run bar ───────────────────────── */

    function currentDraftRoot() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) return null
      return hit
    }

    function refreshDraftMeta() {
      const hit = currentDraftRoot()
      if (!hit) return
      const words = countWords(hit.node.draft)
      const w = document.querySelector('.wd-draft-words')
      if (w) w.textContent = hit.node.targetWords ? `${words} / ${hit.node.targetWords} 字` : `${words} 字`
      const iss = document.querySelector('.wd-draft-issues')
      if (iss) {
        const s = clientIssues()
        iss.textContent = s.total ? `⚠ ${s.total} 处引用需检查` : ''
        iss.style.display = s.total ? '' : 'none'
      }
      const bar = document.querySelector('.wd-draft-progress > i')
      if (bar) {
        const t = Number(hit.node.targetWords) || 0
        bar.style.width = t ? `${Math.min(100, Math.round(words / t * 100))}%` : '0%'
      }
      const flat = flatten(S.data.outline)
      const total = flat.reduce((sum, x) => sum + countWords(x.node.draft), 0)
      const totalT = flat.reduce((sum, x) => sum + (Number(x.node.targetWords) || 0), 0)
      const totEl = document.querySelector('.wd-outline-total')
      if (totEl) totEl.textContent = `${total}${totalT ? ' / ' + totalT : ''} 字`
      const row = document.querySelector('.wd-node-row.active')
      if (row) {
        setStatusDot(row.querySelector('.wd-node-dot'), hit.node)
        const rw = row.querySelector('.wd-node-words')
        if (rw) rw.textContent = words ? `${words}字` : (hit.node.targetWords ? `/ ${hit.node.targetWords}` : '')
      }
      // 正文内容变了（键入 / 插入引用 / 应用预览）：镜像层跟着重建
      scheduleMirrorRefresh()
    }

    function renderPreview() {
      const p = S.transient.preview
      if (!p) return null
      const isGen = p.kind === 'generate'
      const label = previewLabel(p)
      const headText = p.streaming ? `${label}中：${p.chapterTitle}` : p.error ? `${label}出错：${p.chapterTitle}` : p.aborted ? `${label}已停止` : `${label}预览：${p.chapterTitle}`
      const showingPrev = !!(p.showPrev && p.prev)
      const shownText = showingPrev ? p.prev.text : p.text
      // 折叠态：一行状态条（点一下展开），不占正文高度
      if (S.transient.previewMin) {
        return h('div', { class: 'wd-preview wd-preview-min' },
          h('button', {
            class: 'wd-preview-minbar', type: 'button', title: '展开预览', 'aria-label': '展开预览',
            onClick: () => { S.transient.previewMin = false; refreshRegions(['center']) },
          },
            ic('spark', 13),
            h('span', { class: 't' }, `${label}${p.streaming ? '中' : ''} · ${p.chapterTitle}`),
            h('span', { class: 'grow' }),
            h('span', { class: 'wd-faint' }, `${countWords(shownText)} 字`),
            h('span', { class: 'wd-faint' }, '展开'),
            ic('up', 12),
          ),
        )
      }
      const head = h('div', { class: 'wd-preview-head' },
        ic('spark', 14),
        h('span', { class: p.streaming ? 'wd-dots' : null }, headText + (showingPrev ? '（上次结果）' : '')),
        h('span', { class: 'grow' }),
        h('span', { class: 'wd-faint', style: { fontWeight: 400 }, ref: el => { els.previewCount = el } }, `${countWords(shownText)} 字`),
        p.streaming
          ? h('button', { class: 'wd-btn wd-btn-sm', onClick: stopGeneration }, ic('stop', 11), '停止')
          : h('button', { class: 'wd-btn wd-btn-sm', title: '保留这次结果，再生成一次用于对比', onClick: regeneratePreview }, ic('refresh', 12), '重新生成'),
        p.prev && !p.streaming
          ? h('button', { class: 'wd-btn wd-btn-sm' + (showingPrev ? ' wd-btn-primary' : ''), title: '在「本次结果」和「上次结果」之间切换', onClick: () => { p.showPrev = !p.showPrev; refreshRegions(['center']) } }, showingPrev ? '看本次结果' : '看上次结果')
          : null,
        h('button', { class: 'wd-iconbtn', title: '折叠成一行状态条', 'aria-label': '折叠预览', onClick: () => { S.transient.previewMin = true; refreshRegions(['center']) } }, ic('down', 13)),
        h('button', { class: 'wd-iconbtn', title: '放弃预览', onClick: () => { if (p.streaming) stopGeneration(); S.transient.preview = null; refreshRegions(['center']) } }, ic('close', 13)),
      )
      const body = h('div', { class: 'wd-preview-body wd-scroll', 'data-scroll-key': 'preview' })
      if (p.aborted && !p.text && !showingPrev) {
        body.appendChild(h('div', { class: 'wd-faint', style: { padding: '6px 2px' } }, '已停止，本次没有产生结果。可以在 ✦ AI 里调整要求后重试。'))
      } else if (!isGen && !p.streaming && !p.error) {
        body.appendChild(h('div', { class: 'wd-preview-diff' },
          h('div', null,
            h('div', { class: 'lbl' }, `原文（选中的 ${p.selection.length} 字符）`),
            h('div', { class: 'box old' }, p.selection),
          ),
          h('div', null,
            h('div', { class: 'lbl' }, (showingPrev ? '上次结果' : '修改后') + (p.instruction ? ' · ' + p.instruction : p.mode === 'polish' ? ' · 润色' : '')),
            h('div', { class: 'box new' }, shownText || ''),
          ),
        ))
      } else if (p.error) {
        if (shownText) {
          const pre = h('pre', { class: 'wd-preview-text wd-preview-text-er' }, shownText)
          body.appendChild(pre)
        }
        body.appendChild(h('div', { class: 'wd-preview-err', style: { marginTop: '8px' } }, `错误：${p.error}`))
      } else {
        const pre = h('pre', { class: 'wd-preview-text', ref: el => { els.previewText = el } }, (p.streaming ? p.text : shownText) || '')
        body.appendChild(pre)
      }
      const hit = findChapter(S.data.outline, p.chapterId)
      const hadContent = !!(hit && String(hit.node.draft || '').trim())
      const canApply = !p.streaming && !p.error && !!shownText
      const primaryHow = isGen ? (hadContent ? 'append' : 'replace') : 'replace'
      const APPLY_LABEL = {
        replace: isGen ? '替换本章' : '替换选段',
        append: '追加到末尾',
        insert: '插入到光标',
        newChapter: '另存为新章节',
      }
      const APPLY_TITLE = {
        replace: isGen ? '用这段内容替换本章现有草稿（会先保存历史版本）' : '用修改后的文字替换原选段（会先保存历史版本）',
        append: '接在本章正文末尾',
        insert: '插到正文光标所在位置',
        newChapter: '不动本章，新建一个章节保存这段结果',
      }
      const footText = showingPrev ? '当前显示的是上次结果。'
        : p.error ? '生成失败，可调整后「重新生成」。'
          : p.aborted ? (shownText ? '已停止：保留的是停止前生成的部分，可直接应用或「重新生成」。' : '已停止，本次没有产生结果。')
            : isGen
              ? (p.issues && p.issues.length
                ? `⚠ ${p.issues.length} 处引用问题：${p.issues.slice(0, 2).map(i => i.key).join(', ')}${p.issues.length > 2 ? '…' : ''}`
                : p.streaming ? '生成中…' : hadContent ? '本章已有内容：默认「追加到末尾」，不会覆盖。' : '预览内容尚未写入草稿。')
              : (p.streaming ? '正在修订…' : '确认后才会修改草稿中的选段。')
      // 动作条收敛：一个主按钮（最常用）+「其他应用方式」菜单
      const moreBtn = h('button', {
        class: 'wd-btn wd-btn-sm', type: 'button', disabled: !canApply,
        title: '其他应用方式', 'aria-haspopup': 'menu',
        onClick: e => openMenu(e.currentTarget, ['replace', 'append', 'insert', 'newChapter']
          .filter(how => how !== primaryHow)
          .map(how => ({ label: APPLY_LABEL[how], hint: how === 'replace' ? '会先保存历史版本' : '', onClick: () => applyPreview(how) }))),
      }, '其他应用方式', ic('down', 11))
      const foot = h('div', { class: 'wd-preview-foot' },
        h('span', { class: p.error || (isGen && p.issues && p.issues.length) ? 'wd-err-text' : 'wd-faint' }, footText),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-sm', disabled: p.streaming, onClick: () => { S.transient.preview = null; refreshRegions(['center']) } }, '放弃'),
        moreBtn,
        h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', disabled: !canApply,
          title: APPLY_TITLE[primaryHow], onClick: () => applyPreview(primaryHow),
        }, APPLY_LABEL[primaryHow]),
      )
      return h('div', { class: 'wd-preview wd-preview-sheet', style: { height: `${Math.round(Math.max(0.2, Math.min(0.6, S.transient.previewH || 0.38)) * 100)}%` } },
        h('div', {
          class: 'wd-preview-grip', role: 'separator', 'aria-orientation': 'horizontal', 'aria-label': '拖动调整预览高度',
          title: '拖动调整预览高度（双击恢复默认）',
          onPointerdown: e => startPreviewResize(e),
          onDblclick: () => { S.transient.previewH = 0.38; refreshRegions(['center']) },
        }),
        head, body, foot,
      )
    }

    /** 预览底部面板：拖上沿改高度（20%–60%），双击恢复默认 38%。 */
    function startPreviewResize(e) {
      if (!e || (e.button !== undefined && e.button !== 0)) return
      e.preventDefault()
      const sheet = e.currentTarget && e.currentTarget.closest ? e.currentTarget.closest('.wd-preview') : null
      const host = rootEl && rootEl.querySelector('.wd-editor-main')
      if (!sheet || !host) return
      const rect = host.getBoundingClientRect()
      const onMove = ev => {
        const hgt = Math.max(0.2, Math.min(0.6, (rect.bottom - ev.clientY) / Math.max(1, rect.height)))
        S.transient.previewH = hgt
        sheet.style.height = `${Math.round(hgt * 100)}%`
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        document.body.classList.remove('wd-row-resizing')
      }
      document.body.classList.add('wd-row-resizing')
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }

    /** No chapter selected: guide the first step (empty outline) or list the chapters to pick from. */
    function renderEditorEmpty() {
      if (!S.data.outline.length) {
        return h('div', { class: 'wd-editor-wrap' },
          h('div', { class: 'wd-editor-empty' },
            h('div', { class: 'wd-empty-cards' },
              h('div', { class: 'wd-empty-card' },
                h('div', { class: 't' }, 'AI 建议大纲'),
                h('div', { class: 's' }, '根据项目里的笔记自动给一份章节框架'),
                h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', disabled: !S.ui.model, title: S.ui.model ? '' : '未选择模型', onClick: aiSuggestOutline }, '生成建议'),
              ),
              h('div', { class: 'wd-empty-card' },
                h('div', { class: 't' }, '导入大纲'),
                h('div', { class: 's' }, '粘贴 Markdown 标题，或选择已上传的 Word 文件'),
                h('button', { class: 'wd-btn wd-btn-sm', onClick: openImportOutlineModal }, '导入'),
              ),
              h('div', { class: 'wd-empty-card' },
                h('div', { class: 't' }, '手动添加'),
                h('div', { class: 's' }, '先建一个章节，边写边补'),
                h('button', { class: 'wd-btn wd-btn-sm', onClick: () => addChapter(null) }, '添加章节'),
              ),
            ),
          ))
      }
      const flat = flatten(S.data.outline)
      return h('div', { class: 'wd-editor-wrap' },
        h('div', { class: 'wd-editor-empty' },
          h('div', { class: 'wd-chapter-cards' },
            h('div', { class: 'wd-faint', style: { marginBottom: '4px' } }, '选择一个章节开始写作：'),
            flat.map(x => {
              return h('button', { class: 'wd-chapter-card', onClick: () => { S.ui.selectedChapterId = x.node.id; S.transient.sel = null; refreshChapterView(); setTimeout(focusSelectedChapter, 20) } },
                statusDot(x.node),
                h('span', { class: 't' }, x.node.title || '未命名章节'),
                h('span', { class: 'wd-faint' }, `${countWords(x.node.draft)} 字`),
              )
            }),
          ),
        ))
    }

    /** 文稿题名：论文 / 专著题目（project.name）+ 可选副标题（project.subtitle），常驻编辑区顶部，不随章节切换。 */
    function renderDocTitleBlock() {
      const p = S.data.project
      if (!p) return null
      const nameInput = h('input', { class: 'wd-doc-title', value: p.name || '', placeholder: '论文 / 专著题目', 'aria-label': '论文或专著题目', 'data-focus-key': 'project-title', spellcheck: 'false' })
      const subInput = h('input', { class: 'wd-doc-subtitle', value: p.subtitle || '', placeholder: '副标题（可选，点击填写）', 'aria-label': '副标题（可选）', 'data-focus-key': 'project-subtitle', spellcheck: 'false' })
      const savedTip = h('span', { class: 'wd-doc-savedtip' })
      const commit = async () => {
        const cur = S.data.project
        if (!cur) return
        const name = nameInput.value.trim() || cur.name
        const subtitle = subInput.value.trim()
        if (name === cur.name && subtitle === (cur.subtitle || '')) { nameInput.value = name; subInput.value = subtitle; return }
        try {
          const r = await api(`/projects/${cur.id}`, { method: 'PATCH', body: { name, subtitle } })
          if (S.data.project && S.data.project.id === cur.id) {
            S.data.project = r.project
            if (r.stats) S.data.stats = r.stats
          }
          const pi = S.data.projects.findIndex(x => x.id === cur.id)
          if (pi >= 0) S.data.projects[pi] = { ...S.data.projects[pi], name: r.project.name }
          nameInput.value = r.project.name
          subInput.value = r.project.subtitle || ''
          // 顶栏的项目下拉同步显示新题目
          const sel = rootEl && rootEl.querySelector('.wd-proj-select')
          if (sel) { const opt = [...sel.options].find(o => o.value === cur.id); if (opt) opt.textContent = r.project.name }
          savedTip.textContent = '题目已保存'
          setTimeout(() => { if (savedTip.isConnected) savedTip.textContent = '' }, 1600)
        } catch (e) {
          toast('题目保存失败：' + e.message, 'err')
          nameInput.value = cur.name
          subInput.value = cur.subtitle || ''
        }
      }
      for (const inp of [nameInput, subInput]) {
        inp.addEventListener('blur', commit)
        inp.addEventListener('keydown', e => {
          if (e.key === 'Enter') { e.preventDefault(); inp.blur() }
          else if (e.key === 'Escape') {
            e.preventDefault()
            const cur = S.data.project || p
            nameInput.value = cur.name || ''
            subInput.value = cur.subtitle || ''
            inp.blur()
          }
        })
      }
      return h('div', { class: 'wd-doctitle' }, nameInput, subInput, savedTip)
    }

    /** 把焦点放到正文编辑框末尾（「开始写 / 写下一节」和空章节引导用）。 */
    function focusDraftInput() {
      if (!rootEl) return
      const ta = rootEl.querySelector('.wd-draft')
      if (!ta) return
      try {
        ta.focus()
        const n = ta.value.length
        ta.setSelectionRange(n, n)
      } catch { /* ignore */ }
    }

    function renderEditorPane() {
      return h('div', { class: 'wd-editor-wrap' }, renderDocTitleBlock(), renderEditorBody())
    }

    function renderEditorBody() {
      const hit = currentDraftRoot()
      if (!hit) return renderEditorEmpty()
      const chapter = hit.node
      const isTop = hit.siblings === S.data.outline
      const pathEl = isTop ? null : h('div', { class: 'wd-chapter-path' }, flatten(S.data.outline).find(x => x.node.id === chapter.id)?.path.join(' / ') || chapter.title)

      const titleInput = h('input', { class: 'wd-chapter-title', value: chapter.title, placeholder: '章节标题', 'aria-label': '章节标题', 'data-focus-key': 'chapter-title' })
      titleInput.addEventListener('input', () => {
        chapter.title = titleInput.value
        scheduleSave()
        const t = document.querySelector('.wd-node-row.active .wd-node-title')
        if (t) t.textContent = titleInput.value || '未命名章节'
        if (pathEl) {
          const p = flatten(S.data.outline).find(x => x.node.id === chapter.id)
          if (p) pathEl.textContent = p.path.join(' / ')
        }
        refreshNextStepBar()
      })
      titleInput.addEventListener('blur', () => { if (!chapter.title.trim()) { chapter.title = '未命名章节'; refreshRegions(['center', 'outline']) } })

      const helperOpen = S.ui.helperOpen === true

      const reqArea = h('textarea', { class: 'wd-textarea wd-req', rows: 2, placeholder: '写作要求：这一节要写什么、论证什么、用什么材料、避免什么…', 'aria-label': '写作要求', 'data-focus-key': 'requirement' })
      reqArea.value = chapter.requirement || ''
      reqArea.addEventListener('input', () => { chapter.requirement = reqArea.value; scheduleSave(); autoGrow(reqArea) })

      const targetInput = h('input', { class: 'wd-input', type: 'number', min: '0', step: '100', value: String(chapter.targetWords || 0), 'aria-label': '目标字数' })
      targetInput.addEventListener('change', () => {
        chapter.targetWords = Math.max(0, Math.round(Number(targetInput.value) || 0))
        scheduleSave()
        refreshDraftMeta()
      })

      const openHelperAtReq = () => {
        S.ui.helperOpen = true
        saveUiPrefs()
        refreshRegion('center')
        setTimeout(() => { const el = rootEl && rootEl.querySelector('[data-focus-key="requirement"]'); if (el) el.focus() }, 40)
      }

      const emptyHint = !String(chapter.draft || '').trim() && !String(chapter.requirement || '').trim()
        ? h('div', { class: 'wd-empty-hints' },
            h('span', { class: 'wd-faint' }, '这一节还是空的：'),
            h('button', { class: 'wd-chip', onClick: openHelperAtReq }, '① 写写作要求'),
            h('button', { class: 'wd-chip', onClick: () => openLinksModal('note') }, '② 挂材料'),
            h('button', { class: 'wd-chip', onClick: () => addStoryboardCard(chapter.id) }, '③ 摆段落板'),
            h('button', { class: 'wd-chip', onClick: focusDraftInput }, '④ 从正文开始写'),
          )
        : null

      const draft = h('textarea', {
        class: 'wd-draft', placeholder: '在这里撰写本章正文（Markdown）…\n\n输入「[[」可搜索并插入文献引用。',
        'data-focus-key': 'draft', 'data-scroll-key': 'draft:' + chapter.id, spellcheck: 'false', 'aria-label': '本章正文（Markdown）',
      })
      draft.value = chapter.draft || ''
      const trackCaret = () => { S.transient.caret = { chapterId: chapter.id, start: draft.selectionStart, end: draft.selectionEnd } }
      draft.addEventListener('input', () => {
        chapter.draft = draft.value
        scheduleSave()
        refreshDraftMeta()
        updateReviseBtn()
        trackCaret()
        updateCitePicker(draft)
        scheduleAutoBind(chapter)
        if (emptyHint && emptyHint.parentNode) emptyHint.remove()
      })
      const onSel = () => {
        const s = draft.selectionStart, e = draft.selectionEnd
        if (e > s) S.transient.sel = { chapterId: chapter.id, start: s, end: e, text: draft.value.slice(s, e), draft: draft.value }
        else S.transient.sel = null
        updateReviseBtn()
        trackCaret()
        updateCitePicker(draft)
      }
      draft.addEventListener('select', onSel)
      draft.addEventListener('keyup', onSel)
      draft.addEventListener('mouseup', onSel)
      draft.addEventListener('click', onSel)
      draft.addEventListener('keydown', e => { if (citePickerKey(e, draft)) return })
      draft.addEventListener('blur', blurCitePicker)
      draft.addEventListener('focus', () => setTimeout(autoGrow, 0))
      draft.addEventListener('scroll', () => {
        const m = rootEl && rootEl.querySelector('.wd-paper-mirror')
        if (m) m.scrollTop = draft.scrollTop
      })

      const aiBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-ai-btn', type: 'button',
        title: 'AI 辅助：选择模型、补充要求，生成初稿或续写',
        onClick: e => toggleAiPopover(e.currentTarget, chapter),
      }, ic('spark', 13), 'AI')

      const sbOpen = S.transient.sbPaneOpen === true
      const sbToggle = renderSbToggle(chapter)

      const helperToggle = h('button', {
        class: 'wd-btn wd-btn-sm' + (helperOpen ? ' wd-btn-primary' : ''),
        title: helperOpen ? '收起本节设定与 AI 辅助' : '展开本节设定（写作要求 / 目标字数）与 AI 辅助；默认收起',
        'aria-expanded': String(helperOpen),
        'data-focus-key': 'helper-toggle',
        onClick: () => { S.ui.helperOpen = !helperOpen; saveUiPrefs(); refreshRegion('center') },
      }, ic(helperOpen ? 'up' : 'down', 12), '写作设定')

      const helperPanel = helperOpen
        ? h('div', { class: 'wd-helper' },
            h('div', { class: 'wd-helper-group' },
              h('div', { class: 'wd-helper-title' }, '本节设定', h('span', { class: 'wd-faint' }, '给自己看：这一节写什么、论证什么、写多长')),
              h('div', { class: 'wd-reqrow' }, reqArea, h('div', { class: 'wd-target' }, '目标', targetInput, '字')),
            ),
          )
        : null

      const words = countWords(chapter.draft)
      const iss = clientIssues()
      const target = Number(chapter.targetWords) || 0
      // 页脚：字数 / 目标字数 + 4px 进度条；引用检查只在有问题时出现（通过时不常驻绿色 ✓，少一点噪音）
      const foot = h('div', { class: 'wd-editor-foot' },
        h('span', { class: 'wd-draft-words' }, target ? `${words} / ${target} 字` : `${words} 字`),
        target ? h('span', { class: 'wd-draft-progress', title: `目标 ${target} 字，已完成 ${Math.min(100, Math.round(words / target * 100))}%` }, h('i', { style: { width: `${Math.min(100, Math.round(words / target * 100))}%` } })) : null,
        h('span', { class: 'grow' }),
        h('span', { class: 'wd-draft-issues wd-issue-link', title: '点击查看引用检查', style: { display: iss.total ? '' : 'none' }, onClick: () => { if (clientIssues().total) checkIssuesDialog() } }, iss.total ? `⚠ ${iss.total} 处引用需检查` : ''),
      )

      const editor = h('div', { class: 'wd-editor' },
        h('div', { class: 'wd-chapter-head' },
          titleInput,
          h('div', { class: 'wd-chapter-actions' },
            aiBtn,
            sbToggle,
            helperToggle,
            h('button', { class: 'wd-btn wd-btn-sm' + (chapter.done ? ' wd-btn-primary' : ''), title: chapter.done ? '已定稿：点击取消定稿标记' : '标记本节为定稿', onClick: () => toggleChapterDone(chapter.id) }, chapter.done ? ic('check', 12) : null, chapter.done ? '已定稿' : '标记定稿'),
          ),
        ),
        pathEl,
        helperPanel,
        h('div', { class: 'wd-editor-split' },
          sbOpen ? renderStoryboardPane(chapter) : null,
          h('div', { class: 'wd-editor-main' },
            sbOpen ? renderStoryboardBar(chapter) : null,
            emptyHint,
            h('div', { class: 'wd-draft-wrap' },
              // 镜像层（引用胶囊 / 段落槽标记 / 段落高亮）与正文逐字对齐，垫在 textarea 下面；见 19l-paper-mirror.js
              h('div', { class: 'wd-paper-mirror' }),
              // 选中文字后的「润色 / 修订 / 引用」由浮动工具条承担（见 19j-selection-toolbar.js），正文上方不再留工具行
              draft,
            ),
            // AI 预览改为底部面板（可拖高、可折叠成一行状态条），不再从上方挤压正文
            renderPreview(),
          ),
        ),
        foot,
      )
      setTimeout(() => {
        autoGrow(reqArea)
        if (rootEl) rootEl.querySelectorAll('.wd-sb-claiminput, .wd-sb-contentinput').forEach(autoGrow)
        updateReviseBtn()
        refreshPaperMirror()
      }, 0)
      return editor
    }

    function autoGrow(ta) {
      ta.style.height = 'auto'
      ta.style.height = Math.min(120, Math.max(34, ta.scrollHeight + 2)) + 'px'
    }

    async function checkIssuesDialog() {
      try {
        const r = await api(`/projects/${S.data.project.id}/citations/check`)
        const issues = r.issues || []
        const lines = issues.map(i => `「${i.chapterTitle}」${i.reason === 'missing' ? '引用了不在 Zotero 文献池中的键' : '引用了未分配给本章的文献'}：${i.key}`)
        showModal({
          title: `引用检查（${issues.length} 处）`,
          width: 560,
          content: issues.length
            ? h('div', { class: 'wd-dialog-text' }, lines.join('\n') + '\n\n说明：「缺失」表示该文献键不在项目 Zotero 集合中，导出时会显示为 [?缺失文献:键]；「未分配」表示该文献在文献池中但未勾选到本章可引文献，仅作提醒。')
            : h('div', { class: 'wd-dialog-text' }, '没有发现引用问题。'),
          footer: [h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭')],
        })
      } catch (e) { toast(e.message, 'err') }
    }

    function renderRunBar() {
      if (!S.transient.run) return null
      return h('div', { class: 'wd-runbar' },
        ic('spark', 14),
        h('span', { class: 'grow' }, `正在生成全文初稿：第 ${S.transient.run.index}/${S.transient.run.total} 节「${S.transient.run.title || ''}」…（已有内容的章节会跳过，不会覆盖）`),
        h('button', { class: 'wd-btn wd-btn-sm', onClick: stopGeneration }, ic('stop', 11), '停止'),
      )
    }

    /* ───────────────────────── render: chapter materials (right pane) ───────────────────────── */

    /** 「可引文献」默认只列前若干条，点「展开全部」再看剩下的（未限定时列出的是整个文献池）。 */
    const REF_PREVIEW_N = 10

    function chapterMaterials(chapter) {
      const notes = (chapter.noteIds || []).map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      const files = (chapter.fileIds || []).map(id => S.data.files.find(f => f.id === id)).filter(Boolean)
      const refKeys = chapter.refKeys || []
      const refs = refKeys.map(k => S.data.refs.find(r => r.key === k)).filter(Boolean)
      return { notes, files, refs, refLimited: refKeys.length > 0 }
    }

    function refAuthorsLine(r) {
      const names = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      return `${names.slice(0, 2).join(', ') || '佚名'} · ${r.date || 'n.d.'}`
    }

    function noteKindLabel(n) {
      return n.kind === 'zotero-annotation' ? 'Zotero 批注' : n.kind === 'zotero-note' ? 'Zotero 笔记' : n.kind === 'file-block' ? '文件段落' : '笔记'
    }

    function unlinkMaterial(kind, id) {
      const hit = currentDraftRoot()
      if (!hit) return
      const key = kind === 'note' ? 'noteIds' : kind === 'file' ? 'fileIds' : 'refKeys'
      hit.node[key] = (hit.node[key] || []).filter(x => x !== id)
      if (S.transient.matPreview && S.transient.matPreview.id === id) S.transient.matPreview = null
      scheduleSave()
      refreshChapterView()
    }

    function toggleMatPreview(kind, id) {
      if (S.transient.matPreview && S.transient.matPreview.kind === kind && S.transient.matPreview.id === id) {
        S.transient.matPreview = null
        refreshRegion('materials')
        return
      }
      S.transient.matPreview = { kind, id }
      if (kind === 'file') loadFileText(id)
      if (kind === 'note') {
        const n = S.data.notes.find(x => x.id === id)
        if (n && n.content === undefined) {
          ensureNoteFull(id).then(note => {
            if (note && S.transient.matPreview && S.transient.matPreview.kind === 'note' && S.transient.matPreview.id === id) refreshRegion('materials')
          })
        }
      }
      refreshRegion('materials')
    }

    async function loadFileText(fileId) {
      if (!S.data.project || S.cache.fileText[fileId] !== undefined) return
      S.cache.fileText[fileId] = null // loading
      try {
        const r = await api(`/projects/${S.data.project.id}/files/${fileId}/text`)
        S.cache.fileText[fileId] = r.text || ''
      } catch { S.cache.fileText[fileId] = '' }
      if (S.transient.matPreview && S.transient.matPreview.kind === 'file' && S.transient.matPreview.id === fileId) refreshRegion('materials')
    }

    function matDetail(kind, it) {
      const id = kind === 'ref' ? it.key : it.id
      let body = null
      const actions = []
      if (kind === 'note') {
        body = h('div', { class: 'wd-mat-text' }, it.content === undefined ? '正在读取全文…' : (noteReadableText(noteText(it)) || '（空）'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openNoteModal(it.id) }, '打开编辑'))
        if (it.source && it.source.kind === 'file-block') actions.push(h('button', { class: 'wd-btn wd-btn-sm', title: '在原文里定位这一段（黄色标记）', onClick: () => openSourceLocateModal(it) }, ic('file', 12), '回到原文'))
        else if (it.source) actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openExternal('note', it.id) }, ic('external', 12), '在 Zotero 中打开'))
      } else if (kind === 'file') {
        const t = S.cache.fileText[id]
        body = h('div', { class: 'wd-mat-text' }, t === null || t === undefined ? '正在读取…' : (t.trim() ? t.slice(0, 1200) : '（没有可提取的文字）'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openFileModal(it.id) }, '打开预览'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openExternal('file', it.id) }, ic('external', 12), '用默认应用打开'))
      } else {
        body = h('div', { class: 'wd-mat-text' },
          h('div', null, refAuthorsLine(it)),
          it.publication ? h('div', { class: 'wd-faint' }, it.publication) : null,
          it.abstract ? h('div', { style: { marginTop: '4px' } }, String(it.abstract).slice(0, 400)) : null,
          h('div', { class: 'wd-faint', style: { marginTop: '4px' } }, `文献键：${it.key}`),
        )
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openRefModal(it.key) }, '查看详情'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', title: '在正文光标处插入 [[cite:键]]', onClick: () => insertCitation(it.key) }, ic('link', 12), '插入引用'))
        actions.push(h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openExternal('ref', it.key) }, ic('external', 12), '在 Zotero 中打开'))
      }
      actions.push(h('button', { class: 'wd-btn wd-btn-sm wd-btn-danger', onClick: () => unlinkMaterial(kind, id) }, '解除关联'))
      return h('div', { class: 'wd-mat-detail' }, body, h('div', { class: 'wd-mat-actions' }, actions))
    }

    /** 读一条笔记：材料面板开着就在右栏就地阅读（不遮正文）；面板收起 / 专注模式时退回速读浮层。 */
    function readNote(id, noteList) {
      if (S.ui.rightOpen && !S.ui.focusMode) pinNoteToDock(id)
      else openNotePeek(id, noteList)
    }

    function matItem(kind, it) {
      const id = kind === 'ref' ? it.key : it.id
      const expanded = !!(S.transient.matPreview && S.transient.matPreview.kind === kind && S.transient.matPreview.id === id)
      const title = kind === 'note' ? (it.title || '未命名笔记') : kind === 'file' ? it.name : (it.title || it.key)
      const sub = kind === 'note' ? noteKindLabel(it) + (isNoteTruncated(it) ? ' · 内容异常' : '')
        : kind === 'file' ? `${kindLabel(it.kind)} · ${fmtSize(it.size)}`
          : refAuthorsLine(it)
      const preview = kind === 'note' ? notePlainText(noteText(it)).slice(0, 80)
        : kind === 'ref' ? (it.publication || '') : ''
      const isNote = kind === 'note'
      const ch = currentChapterForLink()
      const noteList = ch ? (ch.noteIds || []).filter(x => S.data.notes.some(n => n.id === x)) : []
      const usedIn = ch && (kind === 'note' || kind === 'file') ? storyboardCardRefs(ch, kind, id) : []
      const citedHere = !!(ch && kind === 'ref' && citedKeysOf(ch).has(id))
      // 未限定可引文献时，文献池里的条目本来就能用，没有「解除关联」可言
      const canUnlink = kind !== 'ref' || !!(ch && (ch.refKeys || []).length)
      return h('div', { class: 'wd-mat-item' + (expanded ? ' open' : '') },
        h('div', {
          class: 'wd-mat-row' + (isNote ? ' wd-mat-note' : ''), draggable: 'true',
          title: isNote ? '点击在右栏阅读（边读边写）；拖到正文里可插入摘录' : '点击展开预览；也可以拖到正文里插入引用/摘录',
          onClick: () => { if (isNote) readNote(id, noteList); else toggleMatPreview(kind, id) },
          onDragstart: e => startMaterialDrag(e, kind, it),
        },
          h('div', { class: 't' }, title),
          h('div', { class: 's' }, sub,
            citedHere ? h('span', { class: 'wd-mat-tag', title: '本章正文已经引用了这篇文献' }, '已引') : null,
            usedIn.length ? h('span', { class: 'wd-sb-used', title: '挂在段落板的这些段落卡上作为依据' }, usedIn.map(n => '段' + n).join(' ')) : null),
          preview ? h('div', { class: 'x' }, preview) : null,
          // 行内操作：三类材料统一为「阅读 / 插入 / 解除」，悬停或键盘聚焦时出现
          h('div', { class: 'wd-mat-rowacts', onClick: e => e.stopPropagation() },
            h('button', {
              class: 'wd-iconbtn',
              title: isNote ? '在右栏阅读这条笔记（边读边写）' : expanded ? '收起预览' : '展开预览',
              'aria-label': isNote ? '在右栏阅读' : '展开或收起预览',
              onClick: e => { e.stopPropagation(); if (isNote) readNote(id, noteList); else toggleMatPreview(kind, id) },
            }, ic('eye', 13)),
            h('button', {
              class: 'wd-iconbtn',
              title: kind === 'ref' ? '在正文光标处插入引用' : '在正文光标处插入摘录块（改写后作为正文引述）',
              'aria-label': kind === 'ref' ? '插入引用' : '插入摘录',
              onClick: e => { e.stopPropagation(); insertMaterial(kind, it) },
            }, ic('link', 13)),
            canUnlink ? h('button', {
              class: 'wd-iconbtn wd-danger',
              title: kind === 'ref' ? '从本章可引文献中移除' : '从本章材料中移除',
              'aria-label': '解除关联',
              onClick: e => { e.stopPropagation(); unlinkMaterial(kind, id) },
            }, ic('close', 12)) : null,
          ),
        ),
        expanded ? matDetail(kind, it) : null,
      )
    }

    function matGroup(title, count, items, kind, emptyNode, headExtra, moreNode) {
      const open = S.ui.matOpen[kind] !== false
      return h('div', { class: 'wd-mat-group' },
        h('div', { class: 'wd-mat-grouphead' },
          h('button', {
            class: 'wd-mat-grouptoggle', 'aria-expanded': String(open),
            onClick: () => { S.ui.matOpen[kind] = !open; refreshRegion('materials') },
          },
            ic(open ? 'down' : 'right', 12),
            h('span', null, title),
            h('span', { class: 'wd-mat-count' }, String(count)),
          ),
          headExtra || null,
        ),
        open ? (items.length ? [items.map(it => matItem(kind, it)), moreNode || null] : emptyNode) : null,
      )
    }

    /** 搜索框的匹配文本：标题 + 内容 / 路径 / 作者 + 年份 + 键。 */
    function matSearchText(kind, it) {
      if (kind === 'note') return `${it.title || ''} ${notePlainText(noteText(it))}`.toLowerCase()
      if (kind === 'file') return `${it.name || ''} ${it.relPath || ''}`.toLowerCase()
      return `${it.title || ''} ${(it.creators || []).map(c => `${c.lastName || ''} ${c.firstName || ''} ${c.name || ''}`).join(' ')} ${it.date || ''} ${it.publication || ''} ${it.key}`.toLowerCase()
    }

    /** 搜索结果里的「可添加」行：点击即关联到本章，不经过弹窗。 */
    function matAddRow(kind, it) {
      const id = kind === 'ref' ? it.key : it.id
      const title = kind === 'note' ? (it.title || '未命名笔记') : kind === 'file' ? it.name : (it.title || it.key)
      const sub = kind === 'note' ? noteKindLabel(it) : kind === 'file' ? `${kindLabel(it.kind)} · ${fmtSize(it.size)}` : refAuthorsLine(it)
      return h('button', {
        class: 'wd-mat-addrow', type: 'button', title: '点击关联到本章',
        onClick: () => linkMaterial(kind, id),
      },
        h('span', { class: 't' }, title),
        h('span', { class: 's' }, sub),
        h('span', { class: 'plus' }, ic('plus', 12)),
      )
    }

    const MAT_SEARCH_LIMIT = 12

    /** 搜索模式：上半部分是资料库里「可添加」的匹配项（点击即关联），下半部分是本章已关联 / 可用的匹配项。 */
    function buildMaterialsSearch(chapter, m, q) {
      const linkedNote = new Set(chapter.noteIds || [])
      const linkedFile = new Set(chapter.fileIds || [])
      const linkedRef = new Set(chapter.refKeys || [])
      const addRows = []
      const pick = (kind, list, linked) => {
        const hits = list.filter(it => !linked.has(kind === 'ref' ? it.key : it.id) && matSearchText(kind, it).includes(q)).slice(0, MAT_SEARCH_LIMIT)
        for (const it of hits) addRows.push(matAddRow(kind, it))
      }
      pick('note', S.data.notes, linkedNote)
      pick('file', S.data.files, linkedFile)
      if (m.refLimited) pick('ref', S.data.refs, linkedRef)
      const linkedRows = []
      for (const it of m.notes) if (matSearchText('note', it).includes(q)) linkedRows.push(matItem('note', it))
      for (const it of m.files) if (matSearchText('file', it).includes(q)) linkedRows.push(matItem('file', it))
      if (m.refLimited) for (const it of m.refs) if (matSearchText('ref', it).includes(q)) linkedRows.push(matItem('ref', it))
      // 未限定时文献池里的条目本来就可用：列出来供直接插入引用，但不属于「已关联」
      const poolRows = []
      if (!m.refLimited) for (const it of S.data.refs) if (matSearchText('ref', it).includes(q)) poolRows.push(matItem('ref', it))
      const nothing = !addRows.length && !linkedRows.length && !poolRows.length
      return [
        h('div', { class: 'wd-mat-sec' }, addRows.length ? '可添加（点击即关联到本章）' : '资料库里没有匹配且未关联的项目'),
        addRows.length ? addRows : null,
        linkedRows.length ? h('div', { class: 'wd-mat-sec' }, '已关联') : null,
        linkedRows.length ? linkedRows : null,
        poolRows.length ? h('div', { class: 'wd-mat-sec' }, '可引文献（未限定，全部可用）') : null,
        poolRows.length ? poolRows.slice(0, MAT_SEARCH_LIMIT) : null,
        nothing ? h('div', { class: 'wd-mat-empty' }, '没有匹配的材料。') : null,
      ]
    }

    /** 本章材料面板主体（可由 refreshRegion('materials') 就地重绘）。 */
    function buildMaterialsBody() {
      const hit = currentDraftRoot()
      const chapter = hit ? hit.node : null
      if (!chapter) return h('div', { class: 'wd-empty' }, '在左侧大纲选择一个章节，\n这里会列出它关联的笔记、资料和可引文献。')
      const m = chapterMaterials(chapter)
      const q = String(S.transient.matQuery || '').trim().toLowerCase()
      if (q) return buildMaterialsSearch(chapter, m, q)
      // 「可引文献」：限定了就列本章选中的；没限定就列整个文献池（计数与列表必须一致，之前未限定时只显示计数、列表为空）
      const refPool = m.refLimited ? m.refs : S.data.refs
      const refShown = m.refLimited || S.ui.refsShowAll === true ? refPool : refPool.slice(0, REF_PREVIEW_N)
      const refMore = m.refLimited || refPool.length <= REF_PREVIEW_N ? null
        : S.ui.refsShowAll === true
          ? h('button', { class: 'wd-mat-more', onClick: () => { S.ui.refsShowAll = false; refreshRegion('materials') } }, `收起，只看前 ${REF_PREVIEW_N} 篇`)
          : h('button', { class: 'wd-mat-more', onClick: () => { S.ui.refsShowAll = true; refreshRegion('materials') } }, `展开全部 ${refPool.length} 篇`)
      const refEmpty = m.refLimited
        ? h('div', { class: 'wd-mat-empty' }, '已限定范围，但所选文献不在当前文献池中。',
            h('button', { class: 'wd-linkbtn', onClick: () => openRefPickerModal() }, '重新选择'))
        : h('div', { class: 'wd-mat-empty' }, '项目文献池还是空的。可在「资料库 · 文献」同步 Zotero 文献。')
      const refHeadExtra = h('button', {
        class: 'wd-linkbtn',
        title: m.refLimited ? '修改本章可引用的文献范围' : `本章默认可用文献池全部 ${S.data.refs.length} 篇；可以限定为其中一部分`,
        onClick: () => openRefPickerModal(),
      }, m.refLimited ? '已限定 · 修改' : '限定范围')
      return [
        matGroup('笔记', m.notes.length, m.notes, 'note',
          h('div', { class: 'wd-mat-empty' }, '这一节还没有关联笔记。',
            h('button', { class: 'wd-linkbtn', onClick: () => openLinksModal('note') }, '添加笔记'))),
        matGroup('资料', m.files.length, m.files, 'file',
          h('div', { class: 'wd-mat-empty' }, '这一节还没有关联资料。',
            h('button', { class: 'wd-linkbtn', onClick: () => openLinksModal('file') }, '添加资料'))),
        matGroup('可引文献', refPool.length, refShown, 'ref', refEmpty, refHeadExtra, refMore),
      ]
    }

    function renderMaterialsPane() {
      const hit = currentDraftRoot()
      const chapter = hit ? hit.node : null
      const head = h('div', { class: 'wd-mat-head' },
        h('span', { class: 'wd-mat-title' }, '本章材料'),
        h('span', { class: 'grow' }),
        chapter
          ? h('button', { class: 'wd-btn wd-btn-sm', title: '批量添加笔记 / 资料，或限定可引文献（搜索框也能直接添加）', onClick: e => openMenu(e.currentTarget, [
              { label: '批量添加笔记…', icon: 'note', onClick: () => openLinksModal('note') },
              { label: '批量添加资料…', icon: 'file', onClick: () => openLinksModal('file') },
              { label: '限定可引文献…', icon: 'book', onClick: () => openRefPickerModal() },
            ]) }, ic('plus', 12), '添加')
          : null,
        h('button', { class: 'wd-iconbtn', title: '收起材料面板', onClick: () => togglePane('right') }, ic('close', 13)),
      )
      // 搜索即添加：输入即筛选；「可添加」的结果点一下就关联到本章（搜索框在分区之外，重绘材料区不会丢焦点）
      const searchInput = h('input', {
        class: 'wd-input wd-mat-search', type: 'search', value: S.transient.matQuery || '',
        placeholder: '搜索本章材料，或从资料库添加…', 'aria-label': '搜索本章材料或从资料库添加',
        'data-focus-key': 'mat-search',
      })
      searchInput.addEventListener('input', () => { S.transient.matQuery = searchInput.value; refreshRegion('materials') })
      searchInput.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          if (searchInput.value) { searchInput.value = ''; S.transient.matQuery = ''; refreshRegion('materials') } else searchInput.blur()
        } else if (e.key === 'Enter') {
          const first = rootEl && rootEl.querySelector('.wd-mat-addrow')
          if (first) { e.preventDefault(); first.click() }
        }
      })
      const searchRow = chapter
        ? h('div', { class: 'wd-mat-searchrow' }, h('span', { class: 'wd-mat-searchic' }, ic('search', 13)), searchInput,
            S.transient.matQuery ? h('button', { class: 'wd-linkbtn', onClick: () => { S.transient.matQuery = ''; refreshRegion('materials') } }, '清除') : null)
        : null
      const body = chapter
        ? h('div', { class: 'wd-mat-body wd-scroll', 'data-scroll-key': 'materials', 'data-region': 'materials' }, buildMaterialsBody())
        : h('div', { class: 'wd-mat-body wd-scroll', 'data-scroll-key': 'materials' }, buildMaterialsBody())
      return h('aside', { class: 'wd-materials', style: { width: paneWidthPx('right') + 'px' } }, head, searchRow, body)
    }

    /* ───────────────────────── render: library mode (notes / files / refs) ───────────────────────── */

    let libListRefresh = null   // 当前资料库列表的局部重绘（由各 tab 渲染时登记）
    let libBarRefresh = null    // 当前批量操作条的局部重绘
    let noteRowEls = new Map()  // noteId -> { cb, row }（当前笔记列表里已渲染的行，用于就地更新勾选状态）
    let noteGroupEls = new Map() // 分组名 -> { cb, ids }（当前列表里的分组头复选框）
    let noteShownIds = []        // 当前清单里可见（已过筛选 / 搜索 / 主题）的笔记 id，供「全选当前」用

    function renderLibrary() {
      return h('div', { class: 'wd-lib', 'data-region': 'lib' }, buildLibraryInner())
    }

    function buildLibraryInner() {
      const tabs = [['notes', '笔记', S.data.notes.length], ['files', '资料', S.data.files.length], ['refs', '文献', S.data.refs.length]]
      // 右栏：当前条目的阅读 / 编辑区（点列表条目只换右栏，不再弹窗，方便连续切换）
      const detail = S.ui.libDetail ? renderLibDetail() : null
      const board = S.ui.libTab === 'notes' && S.ui.noteView === 'board'
      return [
        h('div', { class: 'wd-lib-nav' },
          tabs.map(([k, label, n]) => h('button', {
            class: 'wd-lib-tab' + (S.ui.libTab === k ? ' active' : ''),
            onClick: () => switchLibTab(k),
          }, label, h('span', { class: 'wd-lib-count' }, String(n)))),
          S.ui.libTab === 'notes' ? noteViewSwitch() : null,
          h('span', { class: 'grow' }),
          h('span', { class: 'wd-faint' }, board
            ? '整理：按主题分列，拖动归类与排序；一列理顺了，点列头图标提升为大纲骨架。'
            : '在这里整理、导入和管理材料；写作时在右侧「本章材料」按章节取用。'),
        ),
        h('div', { class: 'wd-lib-body' + (detail ? ' has-detail' : '') + (board ? ' board' : '') },
          S.ui.libTab === 'notes' ? renderNotesTab() : S.ui.libTab === 'files' ? renderFilesTab() : renderRefsTab(),
          detail,
        ),
      ]
    }

    /** 笔记页的呈现方式：清单（列表）/ 整理（按主题分列的卡片墙，见 19n-organize-board.js）。 */
    function noteViewSwitch() {
      const board = S.ui.noteView === 'board'
      return h('div', { class: 'wd-seg wd-lib-viewseg', role: 'group', 'aria-label': '笔记呈现方式' },
        h('button', { class: 'wd-seg-btn' + (board ? '' : ' on'), title: '清单：按文献 / 主题 / 颜色分组的列表', onClick: () => setNoteView('list') }, ic('rows', 13), '清单'),
        h('button', { class: 'wd-seg-btn' + (board ? ' on' : ''), title: '整理：按主题分列的卡片墙，可拖动归类、排序，再提升为大纲骨架', onClick: () => setNoteView('board') }, ic('board', 13), '整理'),
      )
    }

    function setNoteView(v) {
      const next = v === 'board' ? 'board' : 'list'
      if (S.ui.noteView === next) return
      S.ui.noteView = next
      saveUiPrefs()
      refreshRegion('lib')
    }

    function libSelect(options, value, title, onChange) {
      const sel = h('select', { class: 'wd-select wd-select-sm', title }, options.map(([v, label]) => h('option', { value: v }, label)))
      sel.value = value
      sel.addEventListener('change', () => onChange(sel.value))
      return sel
    }

    /** 批量操作条：只在有选中项时出现。 */
    function buildBatchBar(kind, rebuild) {
      const sel = kind === 'note' ? S.transient.noteSel : S.transient.fileSel
      if (!sel.size) return null
      const label = kind === 'note' ? '笔记' : '资料'
      const poolCount = kind === 'note' ? [...sel].filter(id => noteHasSourcePool(S.data.notes.find(n => n.id === id))).length : 0
      const mergeGroups = kind === 'note' ? mergeGroupsForSelection() : []
      const mergeCount = mergeGroups.length
      const moreShown = kind === 'note' && noteShownIds.length > sel.size
      return h('div', { class: 'wd-batchbar' },
        h('span', { class: 'wd-batch-count' }, `已选 ${sel.size} 条${label}`),
        moreShown ? h('button', { class: 'wd-linkbtn', title: '把当前筛选 / 搜索结果里的笔记全部勾上', onClick: () => { for (const id of noteShownIds) sel.add(id); rebuild() } }, `全选当前 ${noteShownIds.length} 条`) : null,
        h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', title: '把选中的项目关联到章节（可多选章节）', onClick: () => openSendToChapterModal(kind) }, ic('link', 12), '发送到章节…'),
        kind === 'note' ? h('button', { class: 'wd-btn wd-btn-sm', title: '给选中的笔记打 / 取消主题（可多选）', onClick: () => openTopicAssignModal([...sel]) }, ic('tag', 12), '打主题…') : null,
        kind === 'note' ? h('button', {
          class: 'wd-btn wd-btn-sm',
          disabled: !mergeCount,
          title: mergeCount ? `把同一页的 Zotero 高亮批注合并成一条笔记（${mergeCount} 组：${mergeGroups.map(g => g.length).join(' + ')} 条）` : '选中的笔记里没有同一页的 2 条以上 Zotero 高亮批注',
          onClick: () => batchMergeSamePage(),
        }, ic('merge', 12), mergeCount ? `合并同页（${mergeCount} 组）` : '合并同页') : null,
        kind === 'note' ? h('button', {
          class: 'wd-btn wd-btn-sm',
          disabled: !poolCount,
          title: poolCount ? `把选中的 ${poolCount} 条来自 Zotero / 资料文件的笔记移出项目，退回候选池（以后在「挑选批注…」里还能重新采纳）` : '选中的都是本地笔记，没有候选池可退',
          onClick: () => batchReturnToPool(),
        }, ic('up', 12), '退回候选池') : null,
        h('button', { class: 'wd-btn wd-btn-sm wd-btn-danger', onClick: () => batchDeleteMaterials(kind) }, ic('trash', 12), '删除'),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-linkbtn', onClick: () => { sel.clear(); rebuild() } }, '取消选择'),
      )
    }

    function usageBadges(kind, id) {
      const usage = usageOf(kind, id)
      if (!usage.length) return null
      const inCurrent = usage.some(x => x.node.id === S.ui.selectedChapterId)
      return [
        inCurrent ? h('span', { class: 'wd-badge wd-badge-ok', title: '已关联到当前章节' }, '本章') : null,
        h('span', { class: 'wd-badge', title: '已关联：' + usage.map(x => x.node.title || '未命名章节').join('、') }, `已用于 ${usage.length} 章`),
      ]
    }

    /* —— 笔记 —— */

    /** 颜色筛选 / 分组用的键：hex，或 'none'（无颜色）。 */
    function noteColorKeyOf(n) {
      return noteColorOf(n) || 'none'
    }

    function notePassesFilter(n, q) {
      const k = S.ui.noteKindFilter
      if (k === 'zotero-note' && n.kind !== 'zotero-note') return false
      if (k === 'zotero-annotation' && n.kind !== 'zotero-annotation') return false
      if (k === 'file' && n.kind !== 'file-block') return false
      if (k === 'local' && (n.kind === 'zotero-note' || n.kind === 'zotero-annotation' || n.kind === 'file-block')) return false
      if (k === 'unused' && usageOf('note', n.id).length) return false
      const cf = S.ui.noteColorFilter
      if (cf && noteColorKeyOf(n) !== cf) return false
      const tf = S.ui.noteTopicFilter
      if (tf === 'none' && noteTopicIds(n).length) return false
      if (tf && tf !== 'none' && !noteTopicIds(n).includes(tf)) return false
      if (!q) return true
      const topicNames = noteTopicIds(n).map(id => (topicById(id) || {}).name || '').join(' ')
      return `${n.title || ''} ${notePlainText(noteText(n))} ${(n.tags || []).join(' ')} ${topicNames}`.toLowerCase().includes(q)
    }

    function sortedNotes(list) {
      const arr = [...list]
      if (S.ui.noteSort === 'title') arr.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'zh'))
      else if (S.ui.noteSort === 'page') arr.sort((a, b) => ((Number(a.source && a.source.page) || 0) - (Number(b.source && b.source.page) || 0)) || String(a.title || '').localeCompare(String(b.title || ''), 'zh'))
      else arr.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
      return arr
    }

    /** 分组键：按文献 = 文献标题；按主题 = 第一主题 id（一条笔记只出现在一个组里，避免重复行）；按颜色 = 色块。 */
    function noteGroupKeyOf(n) {
      const mode = S.ui.noteGroupBy
      if (mode === 'color') return noteColorKeyOf(n)
      if (mode === 'topic') return noteTopicIds(n)[0] || ''
      return materialGroupLabel('note', n)
    }

    function noteGroupTitleOf(key) {
      const mode = S.ui.noteGroupBy
      if (mode === 'color') return colorLabel(key === 'none' ? '' : key)
      if (mode === 'topic') {
        const t = key ? topicById(key) : null
        return t ? t.name : '未归类'
      }
      return key
    }

    function renderNotesTab() {
      const board = S.ui.noteView === 'board'
      if (S.ui.noteTopicFilter && S.ui.noteTopicFilter !== 'none' && !topicById(S.ui.noteTopicFilter)) S.ui.noteTopicFilter = ''
      // 整理视图里列就是主题，主题筛选没有意义（也无处可清），进去时直接归零
      if (board) S.ui.noteTopicFilter = ''
      const search = h('input', { class: 'wd-input', placeholder: '筛选笔记（标题 / 内容 / 标签 / 主题）…', style: { flex: 1, minWidth: '110px' }, value: S.ui.noteFilter, 'data-focus-key': 'filter-notes' })
      const kindSel = libSelect([['all', '全部类型'], ['zotero-note', 'Zotero 笔记'], ['zotero-annotation', 'Zotero 批注'], ['file', '文件段落'], ['local', '本地笔记'], ['unused', '未挂到章节']], S.ui.noteKindFilter, '按类型筛选', v => { S.ui.noteKindFilter = v; renderList() })
      const sortSel = libSelect([['updated', '最近更新'], ['title', '标题'], ['page', '页码']], S.ui.noteSort, '排序', v => { S.ui.noteSort = v; renderList() })
      const groupSel = libSelect([['source', '按文献分组'], ['topic', '按主题分组'], ['color', '按颜色分组'], ['none', '不分组']], S.ui.noteGroupBy, '分组方式', v => { S.ui.noteGroupBy = v; S.ui.noteCollapsed = {}; renderList() })
      const topicSel = projectTopics().length
        ? libSelect([['', '全部主题'], ['none', '未归类'], ...projectTopics().map(t => [t.id, t.name])], S.ui.noteTopicFilter, '只看某个主题', v => { S.ui.noteTopicFilter = v; renderList() })
        : null
      const colorHost = h('div', { class: 'wd-colorbar-host' })
      const barHost = h('div', { class: 'wd-batch-host' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll' + (board ? ' wd-board-host' : ''), 'data-scroll-key': 'list-notes' })
      const shown = () => sortedNotes(S.data.notes.filter(n => notePassesFilter(n, S.ui.noteFilter.trim().toLowerCase())))
      const paintColors = () => {
        colorHost.innerHTML = ''
        const counts = new Map()
        for (const n of S.data.notes) {
          const key = noteColorKeyOf(n)
          counts.set(key, (counts.get(key) || 0) + 1)
        }
        if (counts.size < 2) return
        const cur = S.ui.noteColorFilter
        colorHost.appendChild(h('div', { class: 'wd-colorbar' },
          h('button', { class: 'wd-colorpick' + (cur ? '' : ' on'), title: '看全部颜色', onClick: () => { S.ui.noteColorFilter = ''; renderList() } }, '全部'),
          [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).map(([key, n]) => h('button', {
            class: 'wd-colorpick' + (cur === key ? ' on' : ''),
            title: `${colorLabel(key === 'none' ? '' : key)}：${n} 条（点击只看这个颜色）`,
            onClick: () => { S.ui.noteColorFilter = cur === key ? '' : key; renderList() },
          }, colorSwatch(key === 'none' ? '' : key, 11), h('span', { class: 'wd-colorpick-n' }, String(n)))),
        ))
      }
      const renderList = () => {
        const top = listEl.scrollTop
        const left = listEl.scrollLeft
        listEl.innerHTML = ''
        noteRowEls = new Map()
        noteGroupEls = new Map()
        const visible = shown()
        noteShownIds = visible.map(n => n.id)
        appendChildren(listEl, [board ? buildNoteBoard(visible) : buildNoteItems(visible)])
        listEl.scrollTop = top
        listEl.scrollLeft = left
        paintColors()
        if (libBarRefresh) libBarRefresh()
      }
      const updateBar = () => {
        barHost.innerHTML = ''
        const bar = buildBatchBar('note', renderList)
        if (bar) barHost.appendChild(bar)
      }
      libListRefresh = renderList
      libBarRefresh = updateBar
      search.addEventListener('input', () => { S.ui.noteFilter = search.value; renderList() })
      renderList()
      return h('div', { class: 'wd-left-col' },
        h('div', { class: 'wd-left-tools' },
          search,
          kindSel,
          board ? null : sortSel,
          board ? null : groupSel,
          board ? null : topicSel,
          h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openLibDetail('note', null) }, ic('plus', 13), '新建'),
          h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary',
            title: '按颜色 / 类型 / 关键词挑选要导入的 Zotero 批注，导入时顺手打上主题',
            onClick: openZoteroPicker,
          }, ic('book', 13), '挑选批注…'),
          h('button', {
            class: 'wd-iconbtn',
            title: '更多：同步 Zotero 改动 / 全部导入 / 管理主题',
            'aria-label': '更多操作',
            onClick: e => openMenu(e.currentTarget, [
              { label: '同步 Zotero 改动…', icon: 'refresh', hint: '先看后更新', onClick: openZoteroSyncModal },
              { label: '全部导入 Zotero 批注', icon: 'book', hint: '不挑选', onClick: importZoteroNotes },
              { label: '管理主题…', icon: 'tag', onClick: () => openTopicManager() },
            ], 'left'),
          }, ic('more', 14)),
        ),
        colorHost,
        barHost,
        listEl,
      )
    }

    function buildNoteItems(list) {
      if (!list.length) return h('div', { class: 'wd-empty' }, S.data.notes.length ? '没有匹配的笔记。' : '还没有笔记。\n可以新建 Markdown 笔记，或点「挑选批注…」从 Zotero 只导入有用的那几条。')
      if (S.ui.noteGroupBy === 'none') return h('div', null, list.map(n => noteRow(n)))
      const groups = new Map()
      for (const n of list) {
        const g = noteGroupKeyOf(n)
        if (!groups.has(g)) groups.set(g, [])
        groups.get(g).push(n)
      }
      let entries = [...groups]
      if (S.ui.noteGroupBy === 'color') {
        entries = entries.sort((a, b) => b[1].length - a[1].length || String(a[0]).localeCompare(String(b[0])))
      } else if (S.ui.noteGroupBy === 'topic') {
        const order = projectTopics().map(t => t.id)
        const rank = k => { if (!k) return 1e9; const i = order.indexOf(k); return i < 0 ? 1e8 : i }
        entries = entries.sort((a, b) => rank(a[0]) - rank(b[0]))
      }
      return h('div', null, entries.map(([g, arr]) => noteGroup(g, arr)))
    }

    /** 让分组头复选框跟随组内勾选情况（全选 / 部分 / 未选）。 */
    function syncGroupCb(label) {
      const g = noteGroupEls.get(label)
      if (!g) return
      const sel = g.ids.filter(id => S.transient.noteSel.has(id)).length
      g.cb.checked = sel === g.ids.length
      g.cb.indeterminate = sel > 0 && sel < g.ids.length
    }

    function noteGroup(key, arr) {
      const collapsed = !!S.ui.noteCollapsed[key]
      const title = noteGroupTitleOf(key)
      const ids = arr.map(n => n.id)
      const cb = h('input', { type: 'checkbox', checked: ids.every(id => S.transient.noteSel.has(id)), title: '全选本组' })
      noteGroupEls.set(key, { cb, ids })
      cb.indeterminate = ids.some(id => S.transient.noteSel.has(id)) && !cb.checked
      cb.addEventListener('change', () => {
        cb.indeterminate = false
        for (const id of ids) {
          if (cb.checked) S.transient.noteSel.add(id); else S.transient.noteSel.delete(id)
          const el = noteRowEls.get(id)
          if (el) { el.cb.checked = cb.checked; el.row.classList.toggle('selected', cb.checked) }
        }
        if (libBarRefresh) libBarRefresh()
      })
      const toggle = () => { S.ui.noteCollapsed[key] = !collapsed; if (libListRefresh) libListRefresh() }
      return h('div', { class: 'wd-lib-group' },
        h('div', { class: 'wd-lib-grouphead' },
          h('button', { class: 'wd-node-caret', title: collapsed ? '展开' : '折叠', onClick: toggle }, ic(collapsed ? 'right' : 'down', 12)),
          cb,
          S.ui.noteGroupBy === 'color' ? colorSwatch(key === 'none' ? '' : key, 10) : null,
          h('span', { class: 'wd-lib-grouptitle', title, onClick: toggle }, title),
          h('span', { class: 'wd-mat-count' }, String(arr.length)),
        ),
        collapsed ? null : h('div', null, arr.map(n => noteRow(n))),
      )
    }

    function noteRow(n) {
      const selected = S.transient.noteSel.has(n.id)
      const cb = h('input', { type: 'checkbox', checked: selected, title: '选择' })
      cb.addEventListener('click', e => e.stopPropagation())
      const active = isActiveLibDetail('note', n.id)
      const linkCh = currentChapterForLink()
      const linkedHere = !!(linkCh && (linkCh.noteIds || []).includes(n.id))
      const linkBtn = h('button', {
        class: 'wd-iconbtn wd-li-link' + (linkedHere ? ' linked' : ''),
        title: !linkCh ? '先在写作模式选择一个章节' : linkedHere ? `已关联到「${linkCh.title}」（点击取消）` : `加入「${linkCh.title}」的材料（不写入正文）`,
        'aria-label': linkedHere ? '取消关联当前章节' : '加入当前章节材料',
        disabled: !linkCh,
        onClick: e => { e.stopPropagation(); toggleChapterLinkNote(n.id) },
      }, ic(linkedHere ? 'check' : 'plus', 13))
      const color = noteColorOf(n)
      const row = h('div', { class: 'wd-listitem wd-li-sel' + (selected ? ' selected' : '') + (active ? ' active' : ''), dataset: { noteId: n.id } },
        cb,
        h('div', { class: 'wd-li-main', onClick: () => openLibDetail('note', n.id) },
          h('div', { class: 't' }, n.title || '未命名笔记'),
          h('div', { class: 's' },
            color ? colorSwatch(color, 9) : null,
            n.kind === 'zotero-annotation' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 批注')
              : n.kind === 'zotero-note' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 笔记')
                : n.kind === 'file-block' ? h('span', { class: 'wd-badge wd-badge-accent', title: (n.source && n.source.fileName) || '' }, '文件段落')
                  : h('span', { class: 'wd-badge' }, '笔记'),
            isNoteTruncated(n) ? h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常') : null,
            n.edited ? h('span', { class: 'wd-badge wd-badge-warn', title: '你手动修改过，重新导入 Zotero 时会保留你的修改' }, '已修改') : null,
            usageBadges('note', n.id),
            noteTopicChips(n, 3),
            (n.tags || []).slice(0, 2).map(t => h('span', null, '#' + t)),
            h('span', null, fmtTime(n.updatedAt)),
          ),
          h('div', { class: 'x' }, notePlainText(noteText(n)).slice(0, 90)),
        ),
        linkBtn,
      )
      noteRowEls.set(n.id, { cb, row })
      cb.addEventListener('change', () => {
        if (cb.checked) S.transient.noteSel.add(n.id); else S.transient.noteSel.delete(n.id)
        row.classList.toggle('selected', cb.checked)
        syncGroupCb(noteGroupKeyOf(n))
        if (libBarRefresh) libBarRefresh()
      })
      return row
    }

    /* —— 资料 —— */

    function dragHasFiles(e) {
      const t = e.dataTransfer && e.dataTransfer.types
      return !!t && Array.prototype.includes.call(t, 'Files')
    }

    function sortedFiles(list) {
      const arr = [...list]
      if (S.ui.fileSort === 'size') arr.sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0))
      else if (S.ui.fileSort === 'updated') arr.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
      else arr.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh'))
      return arr
    }

    function renderFilesTab() {
      const search = h('input', { class: 'wd-input', placeholder: '筛选资料（文件名 / 路径）…', style: { flex: 1, minWidth: '90px' }, value: S.ui.fileFilter, 'data-focus-key': 'filter-files' })
      const sortSel = libSelect([['name', '按名称'], ['size', '按大小'], ['updated', '最近更新']], S.ui.fileSort, '排序', v => { S.ui.fileSort = v; renderList() })
      const barHost = h('div', { class: 'wd-batch-host' })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-files' })
      const shown = () => {
        const q = S.ui.fileFilter.trim().toLowerCase()
        return sortedFiles(S.data.files.filter(f => !q || `${f.name} ${f.relPath || ''}`.toLowerCase().includes(q)))
      }
      const renderList = () => {
        const top = listEl.scrollTop
        listEl.innerHTML = ''
        appendChildren(listEl, [buildFileItems(shown())])
        listEl.scrollTop = top
        if (libBarRefresh) libBarRefresh()
      }
      const updateBar = () => {
        barHost.innerHTML = ''
        const b = buildBatchBar('file', renderList)
        if (b) barHost.appendChild(b)
      }
      libListRefresh = renderList
      libBarRefresh = updateBar
      search.addEventListener('input', () => { S.ui.fileFilter = search.value; renderList() })
      renderList()
      const p = S.transient.importProgress
      const bar = p
        ? h('div', { class: 'wd-import-bar' },
            h('span', null, p.cancelling ? `正在取消…（已完成 ${p.done}/${p.total}）` : `正在导入 ${p.done}/${p.total}：${p.name || ''}`),
            h('span', { class: 'grow' }),
            h('button', { class: 'wd-linkbtn', disabled: !!p.cancelling, onClick: () => { if (p.cancel) p.cancel() } }, '取消'))
        : null
      const wrap = h('div', {
        class: 'wd-left-col wd-dropzone',
        onDragover: e => { if (dragHasFiles(e)) { e.preventDefault(); wrap.classList.add('over') } },
        onDragleave: e => { if (!wrap.contains(e.relatedTarget)) wrap.classList.remove('over') },
        onDrop: e => {
          if (!dragHasFiles(e)) return
          e.preventDefault()
          wrap.classList.remove('over')
          const list = [...(e.dataTransfer.files || [])]
          if (list.length) importFileList(list, false)
        },
      },
        h('div', { class: 'wd-left-tools', style: { flexWrap: 'wrap' } },
          search,
          sortSel,
          h('button', { class: 'wd-btn wd-btn-sm', onClick: () => pickFiles(false), title: '上传一个或多个文件（Word/PDF/文本/图片/音频/视频）', disabled: S.transient._importingFiles }, ic('upload', 13), '上传文件'),
          h('button', { class: 'wd-btn wd-btn-sm', onClick: () => pickFiles(true), title: '导入整个文件夹（含子文件夹）作为资料/数据来源', disabled: S.transient._importingFiles }, ic('folder', 13), '导入文件夹'),
        ),
        bar,
        barHost,
        listEl,
        h('div', { class: 'wd-drop-hint' }, '松开鼠标，把文件上传到资料库'),
      )
      return wrap
    }

    function buildFileItems(list) {
      if (!list.length) {
        return h('div', { class: 'wd-empty' }, S.data.files.length ? '没有匹配的资料。' : '还没有本地资料。\n支持 Word / PDF / 纯文本 / Markdown / 图片 / 音频 / 视频等本地文件和整个文件夹：\n可点击「上传文件」「导入文件夹」，或直接把文件拖到这里。')
      }
      return list.map(f => {
        const selected = S.transient.fileSel.has(f.id)
        const cb = h('input', { type: 'checkbox', checked: selected, title: '选择' })
        cb.addEventListener('click', e => e.stopPropagation())
        const active = isActiveLibDetail('file', f.id)
        const row = h('div', { class: 'wd-listitem wd-li-sel' + (selected ? ' selected' : '') + (active ? ' active' : ''), dataset: { fileId: f.id } },
          cb,
          h('div', { class: 'wd-li-main', onClick: () => openLibDetail('file', f.id) },
            h('div', { class: 't', title: f.relPath || f.name }, f.name),
            f.relPath && f.relPath.includes('/') ? h('div', { class: 'wd-faint', style: { fontSize: '11px', marginTop: '1px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: f.relPath }, f.relPath) : null,
            h('div', { class: 's' },
              h('span', { class: 'wd-badge' }, kindLabel(f.kind)),
              h('span', null, fmtSize(f.size)),
              f.hasText || f.text ? h('span', { class: 'wd-badge wd-badge-accent' }, '已提取文字') : null,
              usageBadges('file', f.id),
              PICKER_FILE_KINDS.includes(f.kind)
                ? h('button', {
                    class: 'wd-linkbtn',
                    title: '把这份文件切成段落，只挑有用的导入为笔记',
                    onClick: e => { e.stopPropagation(); openZoteroPicker({ fileId: f.id }) },
                  }, '挑选笔记…')
                : null,
            ),
            f.text ? h('div', { class: 'x' }, f.text.replace(/\s+/g, ' ').slice(0, 80)) : null,
          ),
        )
        cb.addEventListener('change', () => {
          if (cb.checked) S.transient.fileSel.add(f.id); else S.transient.fileSel.delete(f.id)
          row.classList.toggle('selected', cb.checked)
          if (libBarRefresh) libBarRefresh()
        })
        return row
      })
    }

    /* —— 文献 —— */

    function renderRefsTab() {
      const search = h('input', { class: 'wd-input', placeholder: '筛选文献（标题 / 作者 / 年份 / 类型 / 键）…', style: { flex: 1, minWidth: '110px' }, value: S.ui.refFilter, 'data-focus-key': 'filter-refs' })
      const sortSel = libSelect([['year', '年份（新→旧）'], ['yearAsc', '年份（旧→新）'], ['title', '标题']], S.ui.refSort, '排序', v => { S.ui.refSort = v; renderList() })
      const syncLbl = h('span', { class: 'wd-faint', style: { fontSize: '11.5px', whiteSpace: 'nowrap' } }, S.data.project && S.data.project.lastSyncAt ? `同步于 ${fmtTime(S.data.project.lastSyncAt)}` : '尚未同步')
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-refs' })
      const renderList = () => {
        const top = listEl.scrollTop
        listEl.innerHTML = ''
        appendChildren(listEl, [buildRefItems()])
        listEl.scrollTop = top
      }
      libListRefresh = renderList
      libBarRefresh = null
      search.addEventListener('input', () => { S.ui.refFilter = search.value; renderList() })
      renderList()
      return h('div', { class: 'wd-left-col' },
        h('div', { class: 'wd-left-tools' },
          search,
          sortSel,
          h('button', { class: 'wd-btn wd-btn-sm', onClick: syncRefsFromZotero, title: '重新从 Zotero 集合同步文献' }, ic('refresh', 13), '同步'),
          syncLbl,
        ),
        listEl,
      )
    }

    function buildRefItems() {
      const q = S.ui.refFilter.trim().toLowerCase()
      const workers = (r) => (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      const chapterKeys = new Set(hit ? (hit.node.refKeys || []) : [])
      const cited = hit ? citedKeysOf(hit.node) : new Set()
      const list = S.data.refs.filter(r => {
        if (!q) return true
        return `${r.title} ${workers(r).join(' ')} ${r.date} ${r.publication} ${r.key} ${refTypeLabel(r.itemType)}`.toLowerCase().includes(q)
      })
      list.sort((a, b) => {
        if (S.ui.refSort === 'title') return String(a.title || '').localeCompare(String(b.title || ''), 'zh')
        const ya = refYear(a), yb = refYear(b)
        return S.ui.refSort === 'yearAsc' ? ya - yb : yb - ya
      })
      if (!list.length) {
        return h('div', { class: 'wd-empty' }, S.data.refs.length ? '没有匹配的文献。' : S.data.project && S.data.project.zotero?.collectionKey
          ? `Zotero 集合中还没有文献。\n在 Zotero 中给集合「${S.data.project.name}」添加文献后，点击「同步」。`
          : '暂无文献。')
      }
      return list.map(r => h('div', { class: 'wd-listitem' + (isActiveLibDetail('ref', r.key) ? ' active' : ''), onClick: () => openLibDetail('ref', r.key) },
        h('div', { class: 't' }, r.title || r.key),
        h('div', { class: 's' },
          h('span', null, `${workers(r).slice(0, 2).join(', ') || '佚名'} · ${fmtRefDate(r.date)}`),
          h('span', { class: 'wd-badge', title: r.itemType || '' }, refTypeLabel(r.itemType)),
          cited.has(r.key) ? h('span', { class: 'wd-badge wd-badge-ok', title: '当前章节正文已引用这篇文献' }, '本章已引') : null,
          chapterKeys.has(r.key) ? h('span', { class: 'wd-badge wd-badge-accent', title: '当前章节的可引范围包含这篇文献' }, '本章限定') : null,
        ),
      ))
    }

    /* ───────────────────────── render: history drawer (versions) ───────────────────────── */

    let historyEsc = null

    function toggleHistory(open) {
      const next = open === undefined ? !S.ui.historyOpen : !!open
      if (next === !!S.ui.historyOpen) return
      S.ui.historyOpen = next
      if (!next) S.transient.versionPicks = []
      render()
      if (next) {
        if (!historyEsc) {
          // Esc 关闭抽屉（上面有弹窗时交给弹窗自己处理）
          historyEsc = e => {
            if (e.key !== 'Escape' || !S.ui.historyOpen || document.querySelector('.wd-overlay')) return
            e.stopPropagation()
            toggleHistory(false)
          }
          document.addEventListener('keydown', historyEsc, true)
        }
        const close = document.querySelector('.wd-drawer .wd-iconbtn')
        if (close) close.focus()
      } else {
        if (historyEsc) { document.removeEventListener('keydown', historyEsc, true); historyEsc = null }
        const btn = document.querySelector('[data-history-btn]')
        if (btn) btn.focus()
      }
    }

    function isAutoVersion(v) {
      return String(v.reason || '').startsWith('before')
    }

    function toggleVersionPick(id, on) {
      const picks = (S.transient.versionPicks || []).filter(x => x !== id)
      if (on) {
        if (picks.length >= 2) toast('最多选两个版本进行比对', 'warn')
        else picks.push(id)
      }
      S.transient.versionPicks = picks
      refreshRegions(['history'])
    }

    function comparePickedVersions() {
      const metas = (S.transient.versionPicks || []).map(id => S.data.versions.find(v => v.id === id)).filter(Boolean)
      if (metas.length !== 2) return
      metas.sort((x, y) => new Date(x.createdAt) - new Date(y.createdAt))
      openVersionCompare(metas[0].id, metas[1].id)
    }

    function renderHistoryDrawer() {
      if (!S.ui.historyOpen || !S.data.project) return null
      return h('div', { class: 'wd-drawer-wrap', onMousedown: e => { if (e.target === e.currentTarget) toggleHistory(false) } },
        h('aside', { class: 'wd-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': '历史版本' },
          h('div', { class: 'wd-drawer-head' },
            h('span', { class: 'wd-mat-title' }, '历史版本'),
            h('span', { class: 'grow' }),
            h('button', { class: 'wd-iconbtn', title: '关闭', 'aria-label': '关闭历史版本', onClick: () => toggleHistory(false) }, ic('close', 13)),
          ),
          h('div', { class: 'wd-drawer-body', 'data-region': 'history' }, renderVersionsTab()),
        ),
      )
    }

    function renderVersionsTab() {
      const all = S.data.versions || []
      const manual = all.filter(v => !isAutoVersion(v))
      const auto = all.filter(isAutoVersion)
      const filter = S.ui.versionFilter || 'all'
      const list = filter === 'manual' ? manual : filter === 'auto' ? auto : all
      const picks = (S.transient.versionPicks || []).filter(id => all.some(v => v.id === id))
      const chip = (key, label, n) => h('button', {
        class: 'wd-seg-btn' + (filter === key ? ' on' : ''),
        type: 'button',
        'aria-pressed': String(filter === key),
        onClick: () => { S.ui.versionFilter = key; refreshRegions(['history']) },
      }, `${label} ${n}`)
      return h('div', { class: 'wd-left-col', style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
        h('div', { class: 'wd-left-tools' },
          h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', onClick: createManualVersion }, ic('plus', 13), '保存当前版本'),
          h('span', { class: 'grow', style: { flex: 1 } }),
          h('div', { class: 'wd-seg', role: 'group', 'aria-label': '版本筛选' }, chip('all', '全部', all.length), chip('manual', '手动', manual.length), chip('auto', '自动', auto.length)),
        ),
        picks.length
          ? h('div', { class: 'wd-import-bar', style: { display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 10px' } },
              h('span', { style: { flex: 1 } }, picks.length === 2 ? '已选 2 个版本' : '再选一个版本进行比对'),
              picks.length === 2 ? h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', onClick: comparePickedVersions }, '互相比对') : null,
              h('button', { class: 'wd-btn wd-btn-sm', onClick: () => { S.transient.versionPicks = []; refreshRegions(['history']) } }, '清除'),
            )
          : null,
        h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-versions' },
          list.length
            ? list.map(v => h('div', { class: 'wd-listitem', onClick: () => openVersionCompare(v.id) },
                h('div', { class: 't', style: { display: 'flex', alignItems: 'center', gap: '6px' } },
                  h('input', {
                    type: 'checkbox',
                    checked: picks.includes(v.id),
                    title: '选为比对（最多两个）',
                    'aria-label': `把「${v.label || '未命名版本'}」选为比对`,
                    onClick: e => e.stopPropagation(),
                    onChange: e => toggleVersionPick(v.id, e.target.checked),
                  }),
                  h('span', null, v.label || '未命名版本'),
                ),
                h('div', { class: 's' },
                  h('span', null, fmtTime(v.createdAt)),
                  h('span', { class: 'wd-badge' }, `${v.wordCount || 0} 字`),
                  isAutoVersion(v) ? h('span', { class: 'wd-badge wd-badge-warn' }, '自动') : h('span', { class: 'wd-badge' }, '手动'),
                ),
                h('div', { class: 'x' }, `${v.writtenCount ?? '—'}/${v.chapterCount ?? '—'} 节有内容 · 点击与当前内容对比 / 恢复`),
              ))
            : h('div', { class: 'wd-empty' }, all.length ? '该筛选条件下没有版本。' : '还没有历史版本。\n每次应用 AI 生成/修订前会自动保存，也可以手动「保存当前版本」。'),
        ),
      )
    }

/* ───────────────────────── render: library detail pane (右侧阅读 / 编辑) ───────────────────────── */

    /*
     * 资料库两列布局：左列是紧凑的条目列表（几百条笔记也能快速扫读、批量勾选），右列是当前条目的
     * 阅读 / 编辑区。点列表条目只换右栏内容，不再弹居中模态窗，因此可以快速连续切换条目。
     * 未保存的笔记草稿放在模块级 libDetailState 里：refreshRegion('lib') 会整体重建列表与详情 DOM，
     * 草稿必须活在 DOM 之外；切换条目 / 切换页签 / 关闭详情时先自动保存，保存失败则停留在原处。
     */

    let libDetailState = null   // { kind: 'note', id, isNew, title, tags, content, dirty, error, saving }
    let libDetailObjUrl = null  // 图片预览的 blob URL（切走 / 关闭时 revoke）
    let libDetailReqSeq = 0     // 异步加载序号：慢响应回来时若已切到别的条目就丢弃

    function libDetailTabOf(kind) {
      return kind === 'note' ? 'notes' : kind === 'file' ? 'files' : 'refs'
    }

    function isActiveLibDetail(kind, id) {
      const d = S.ui.libDetail
      return !!(d && d.kind === kind && d.id === id)
    }

    function releaseLibDetailBlob() {
      if (libDetailObjUrl) { try { URL.revokeObjectURL(libDetailObjUrl) } catch { /* ignore */ } }
      libDetailObjUrl = null
    }

    function resetLibDetail() {
      libDetailReqSeq++
      libDetailState = null
      releaseLibDetailBlob()
    }

    /** 按 S.ui.libDetail 把笔记编辑态对齐到当前条目（首次打开或状态丢失时从数据重建）。 */
    function syncLibDetailState() {
      const d = S.ui.libDetail
      if (!d) { libDetailState = null; return false }
      if (d.kind !== 'note') { libDetailState = null; return true }
      if (libDetailState && libDetailState.kind === 'note' && libDetailState.id === d.id && (d.id || libDetailState.isNew)) return true
      const n = d.id ? S.data.notes.find(x => x.id === d.id) : null
      if (d.id && !n) { S.ui.libDetail = null; libDetailState = null; return false }
      libDetailState = {
        kind: 'note',
        id: d.id,
        isNew: !d.id,
        title: n ? (n.title || '') : '',
        tags: n ? (n.tags || []).join(', ') : '',
        // 列表摘要里的 note.preview 是截断过的，没有全文时宁可留空也不拿它冒充全文。
        content: n && n.content !== undefined ? n.content : '',
        mode: d.id ? 'read' : 'edit',   // 已有笔记先看渲染后的阅读视图；新建笔记直接进编辑
        dirty: false,
        error: '',
        saving: false,
      }
      return true
    }

    function libDetailNoteIsBlank(st) {
      return st.isNew && !st.title.trim() && !st.content.trim() && !st.tags.trim()
    }

    /** 保存当前笔记（新建则创建）。返回 false 表示失败，调用方应停留在原处。 */
    async function saveLibDetailNote({ silent = false } = {}) {
      const st = libDetailState
      if (!st || st.kind !== 'note' || !S.data.project) return true
      if (!st.dirty && !st.isNew) return true
      if (libDetailNoteIsBlank(st)) return true
      if (st.saving) return true
      const payload = {
        title: st.title.trim() || '未命名笔记',
        content: st.content,
        tags: st.tags.split(/[,，]/).map(s => s.trim()).filter(Boolean),
      }
      const created = st.isNew
      st.saving = true
      st.error = ''
      try {
        let note
        if (created) {
          const r = await api(`/projects/${S.data.project.id}/notes`, { method: 'POST', body: payload })
          note = r.note
          S.data.notes.unshift(note)
          st.id = note.id
          st.isNew = false
          S.ui.libDetail = { kind: 'note', id: note.id }
        } else {
          const r = await api(`/projects/${S.data.project.id}/notes/${st.id}`, { method: 'PUT', body: payload })
          note = r.note
          const idx = S.data.notes.findIndex(n => n.id === st.id)
          if (idx >= 0) S.data.notes[idx] = r.note
          if (S.cache.noteFull && S.cache.noteFull[st.id]) S.cache.noteFull[st.id] = r.note
        }
        S.cache.noteFull = S.cache.noteFull || {}
        S.cache.noteFull[st.id] = note
        st.title = note.title || ''
        st.tags = (note.tags || []).join(', ')
        st.content = note.content !== undefined ? note.content : st.content
        st.dirty = false
        if (!silent) toast(created ? '笔记已创建' : '笔记已保存')
        return true
      } catch (e) {
        st.error = e && e.message ? e.message : String(e)
        return false
      } finally {
        st.saving = false
      }
    }

    /** 切换 / 关闭 / 切页签之前：把未保存的笔记草稿存掉；空白新笔记直接丢弃。 */
    async function flushLibDetailNote() {
      if (!libDetailState || libDetailState.kind !== 'note') return true
      if (!libDetailState.dirty && !libDetailState.isNew) return true
      if (libDetailNoteIsBlank(libDetailState)) return true
      const ok = await saveLibDetailNote({ silent: true })
      if (!ok) toast('当前笔记保存失败，仍停留在这一条：' + (libDetailState.error || ''), 'err')
      return ok
    }

    async function openLibDetail(kind, id) {
      if (!S.data.project) return
      const targetId = kind === 'note' ? (id || null) : id
      const cur = S.ui.libDetail
      if (cur && cur.kind === kind && cur.id === targetId) return
      if (!(await flushLibDetailNote())) return
      if (!S.data.project) return
      const pid = S.data.project.id
      const seq = ++libDetailReqSeq
      if (kind === 'note' && targetId) {
        const n = await ensureNoteFull(targetId)
        if (!n || seq !== libDetailReqSeq || !S.data.project || S.data.project.id !== pid) return
      } else if (kind === 'file') {
        if (!S.data.files.find(f => f.id === targetId)) return
      } else if (kind === 'ref') {
        if (!S.data.refs.find(r => r.key === targetId)) return
      }
      releaseLibDetailBlob()
      libDetailState = null
      S.ui.libDetail = { kind, id: targetId }
      S.ui.libTab = libDetailTabOf(kind)
      syncLibDetailState()
      refreshRegion('lib')
      if (kind === 'note' && libDetailState && libDetailState.mode === 'edit') focusLibDetailNote(!targetId)
    }

    async function closeLibDetail() {
      if (!(await flushLibDetailNote())) return
      resetLibDetail()
      S.ui.libDetail = null
      refreshRegion('lib')
    }

    async function switchLibTab(k) {
      if (S.ui.libTab === k) return
      if (!(await flushLibDetailNote())) return
      resetLibDetail()
      S.ui.libDetail = null
      S.ui.libTab = k
      saveUiPrefs()
      refreshRegion('lib')
    }

    function focusLibDetailNote(focusTitle) {
      if (!rootEl) return
      const el = rootEl.querySelector(`[data-focus-key="${focusTitle ? 'lib-detail-title' : 'lib-detail-content'}"]`)
      if (!el) return
      try {
        el.focus({ preventScroll: true })
        if (focusTitle) el.setSelectionRange(el.value.length, el.value.length)
        else el.setSelectionRange(0, 0)
      } catch { /* ignore */ }
    }

    function renderLibDetail() {
      if (!syncLibDetailState()) return null
      const d = S.ui.libDetail
      if (!d) return null
      if (d.kind === 'note') return renderNoteDetail()
      if (d.kind === 'file') return renderFileDetail(d.id)
      return renderRefDetail(d.id)
    }

    /* —— 笔记：右侧阅读 / 编辑区 —— */

    function noteSourceHint(note) {
      if (!note || !note.source) return ''
      const desc = note.source.kind === 'zotero-annotation'
        ? `来自 Zotero 批注（条目 ${note.source.itemKey}${note.source.page ? '，第 ' + note.source.page + ' 页' : ''}）`
        : note.source.kind === 'zotero-note' ? `来自 Zotero 笔记（条目 ${note.source.itemKey}）`
          : note.source.kind === 'file-block' ? `来自文件 ${note.source.fileName || ''}${note.source.heading ? ' · ' + note.source.heading : ''}` : ''
      const keep = note.source.kind === 'file-block' ? '再次从这份文件导入时会跳过已导入的段落，保留你的修改。' : '重新导入 Zotero 时会保留你的修改。'
      return desc + (note.edited
        ? '；你已手动修改过这条笔记，' + keep
        : '；手动修改后，' + keep)
    }

    function noteReadMeta(note) {
      const bits = []
      bits.push(note && note.kind === 'zotero-annotation' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 批注')
        : note && note.kind === 'zotero-note' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 笔记')
          : note && note.kind === 'file-block' ? h('span', { class: 'wd-badge wd-badge-accent', title: (note.source && note.source.fileName) || '' }, '文件段落')
            : h('span', { class: 'wd-badge' }, '笔记'))
      if (isNoteTruncated(note)) bits.push(h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常'))
      if (note && note.edited) bits.push(h('span', { class: 'wd-badge wd-badge-warn', title: note.source && note.source.kind === 'file-block' ? '你手动修改过，再次从这份文件导入时会保留你的修改' : '你手动修改过，重新导入 Zotero 时会保留你的修改' }, '已修改'))
      for (const chip of noteTopicChips(note, 8)) bits.push(chip)
      for (const t of (note && note.tags) || []) bits.push(h('span', { class: 'wd-note-tag' }, '#' + t))
      if (note && note.updatedAt) bits.push(h('span', { class: 'wd-note-time' }, '更新于 ' + fmtTime(note.updatedAt)))
      return h('div', { class: 'wd-note-meta' }, bits)
    }

    function setNoteDetailMode(mode) {
      const st = libDetailState
      if (!st || st.kind !== 'note') return
      st.mode = mode
      refreshRegion('lib')
      if (mode === 'edit') focusLibDetailNote(!st.title.trim())
    }

    async function cancelNoteEdit() {
      const st = libDetailState
      if (!st || st.kind !== 'note') return
      if (st.dirty) {
        const ok = await confirmDialog({ title: '放弃修改？', message: '当前修改尚未保存，放弃后会恢复为上次保存的内容。', confirmText: '放弃修改', cancelText: '继续编辑', danger: true })
        if (!ok) return
      }
      if (st.isNew) {
        resetLibDetail()
        S.ui.libDetail = null
        refreshRegion('lib')
        return
      }
      const id = st.id
      libDetailState = null
      S.ui.libDetail = { kind: 'note', id }
      syncLibDetailState()
      refreshRegion('lib')
    }

    async function deleteNoteFromDetail() {
      const st = libDetailState
      if (!st || !st.id || !S.data.project) return
      const cur = S.data.notes.find(x => x.id === st.id)
      if (!cur) return
      const ok = await confirmDialog({ title: '删除笔记', message: `确定删除笔记「${cur.title}」吗？关联它的章节将自动解除关联。`, confirmText: '删除', danger: true })
      if (!ok) return
      try {
        const r = await api(`/projects/${S.data.project.id}/notes/${st.id}`, { method: 'DELETE' })
        S.data.notes = S.data.notes.filter(x => x.id !== st.id)
        if (r && Array.isArray(r.chapters)) { S.data.outline = r.chapters; markOutlineSynced() }
        if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        S.transient.noteSel.delete(st.id)
        resetLibDetail()
        S.ui.libDetail = null
        refreshChapterView()
        toast('笔记已删除（原数据已备份到项目 .trash 目录）')
      } catch (e) {
        st.error = e && e.message ? e.message : String(e)
        toast('删除失败：' + st.error, 'err')
      }
    }

    function renderNoteDetail() {
      const st = libDetailState
      const note = st.id ? S.data.notes.find(n => n.id === st.id) : null
      return st.mode === 'edit' ? renderNoteEdit(st, note) : renderNoteRead(st, note)
    }

    function renderNoteRead(st, note) {
      const zoteroSourced = note && note.source && (note.source.kind === 'zotero-annotation' || note.source.kind === 'zotero-note')
      const srcHint = noteSourceHint(note)
      return h('div', { class: 'wd-lib-detail', 'data-detail-kind': 'note', 'data-mode': 'read' },
        h('div', { class: 'wd-lib-detail-head' },
          h('button', { class: 'wd-btn wd-btn-sm wd-lib-detail-back', onClick: () => closeLibDetail() }, ic('right', 12), '列表'),
          h('div', { class: 'wd-lib-detail-title' }, (note && note.title) || '未命名笔记'),
          h('button', { class: 'wd-iconbtn', title: '关闭', 'aria-label': '关闭笔记阅读', onClick: () => closeLibDetail() }, ic('close', 14)),
        ),
        h('div', { class: 'wd-lib-detail-body wd-scroll', 'data-scroll-key': 'lib-note-read' },
          noteReadMeta(note),
          isNoteTruncated(note) ? h('div', { class: 'wd-err-text', style: { margin: '0 0 10px' } }, '这条笔记在导入时只拿到一小段内容（可能被截断），内容不完整。可点击「在 Zotero 中打开」查看原文，或重新导入。') : null,
          buildNoteRendered(st.content),
          srcHint ? h('div', { class: 'wd-form-hint', style: { marginTop: '14px' } }, srcHint) : null,
        ),
        h('div', { class: 'wd-lib-detail-foot' },
          st.id ? h('button', { class: 'wd-btn wd-btn-danger', onClick: deleteNoteFromDetail }, '删除') : null,
          st.id ? (note && note.source && note.source.kind === 'file-block'
            ? h('button', { class: 'wd-btn', title: '在原文里定位这一段（黄色标记）', onClick: () => openSourceLocateModal(note) }, ic('file', 13), '回到原文')
            : h('button', { class: 'wd-btn', onClick: () => openExternal('note', st.id) }, ic('external', 13), zoteroSourced ? '在 Zotero 中打开' : '用默认应用打开')) : null,
          st.id ? h('button', { class: 'wd-btn', title: '给这条笔记打 / 取消主题', onClick: () => openTopicAssignModal([st.id], { title: '打主题（1 条笔记）' }) }, ic('tag', 13), '主题…') : null,
          h('span', { class: 'grow' }),
          st.id ? (() => {
            const ch = currentChapterForLink()
            const linked = !!(ch && (ch.noteIds || []).includes(st.id))
            return h('button', {
              class: 'wd-btn', disabled: !ch,
              title: !ch ? '先在写作模式选择一个章节' : linked ? `已关联到「${ch.title}」，点击从本章材料移除` : `加入「${ch.title}」的材料（不写入正文）`,
              onClick: () => { toggleChapterLinkNote(st.id) },
            }, ic(linked ? 'check' : 'plus', 13), linked ? '已在本章' : '加入本章')
          })() : null,
          st.id ? h('button', { class: 'wd-btn', title: '把摘录插入当前章节正文的光标处（光标不在正文时插到末尾）', onClick: () => insertNoteExcerpt(note || st, undefined) }, ic('note', 13), '插入摘录') : null,
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => setNoteDetailMode('edit') }, ic('pen', 13), '编辑'),
        ),
      )
    }

    function renderNoteEdit(st, note) {
      const titleInput = h('input', { class: 'wd-input', value: st.title, placeholder: '笔记标题', 'data-focus-key': 'lib-detail-title' })
      const tagsInput = h('input', { class: 'wd-input', value: st.tags, placeholder: '标签（用逗号分隔，可留空）', 'data-focus-key': 'lib-detail-tags' })
      const contentArea = h('textarea', { class: 'wd-textarea wd-lib-detail-text', placeholder: 'Markdown 笔记内容…', 'data-focus-key': 'lib-detail-content' })
      contentArea.value = st.content
      const sourceHint = h('div', { class: 'wd-form-hint' })
      sourceHint.textContent = noteSourceHint(note)
      const warn = h('div', { class: 'wd-err-text' })
      if (isNoteTruncated(note)) {
        warn.textContent = '这条笔记在导入时只拿到一小段内容（可能被截断），内容不完整。可点击「在 Zotero 中打开」查看原文，或重新导入。'
      }
      const stateHint = h('span', { class: 'wd-form-hint' })
      const paintState = () => {
        if (st.error) { stateHint.className = 'wd-err-text'; stateHint.textContent = st.error; return }
        stateHint.className = 'wd-form-hint'
        stateHint.textContent = st.dirty ? '有未保存的修改（切换条目时自动保存）' : ''
      }
      paintState()
      const markDirty = () => {
        st.title = titleInput.value
        st.tags = tagsInput.value
        st.content = contentArea.value
        if (!st.dirty || st.error) { st.dirty = true; st.error = ''; paintState() }
      }
      titleInput.addEventListener('input', markDirty)
      tagsInput.addEventListener('input', markDirty)
      contentArea.addEventListener('input', markDirty)

      const saveNow = async () => {
        const ok = await saveLibDetailNote()
        if (!ok) { paintState(); return }
        if (libDetailState) { libDetailState.mode = 'read'; libDetailState.dirty = false }
        refreshRegion('lib')
      }
      const onKey = e => {
        const mod = e.metaKey || e.ctrlKey
        const key = String(e.key || '').toLowerCase()
        if (mod && !e.altKey && !e.shiftKey && key === 's') {
          e.preventDefault()
          e.stopPropagation()
          saveNow()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          cancelNoteEdit()
        }
      }
      titleInput.addEventListener('keydown', onKey)
      tagsInput.addEventListener('keydown', onKey)
      contentArea.addEventListener('keydown', onKey)

      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary' }, st.isNew ? '创建笔记' : '保存')
      saveBtn.addEventListener('click', saveNow)
      const zoteroSourced = note && note.source && (note.source.kind === 'zotero-annotation' || note.source.kind === 'zotero-note')

      const footer = [
        st.id ? h('button', { class: 'wd-btn wd-btn-danger', onClick: deleteNoteFromDetail }, '删除') : null,
        st.id ? (note && note.source && note.source.kind === 'file-block'
          ? h('button', { class: 'wd-btn', title: '在原文里定位这一段（黄色标记）', onClick: () => openSourceLocateModal(note) }, ic('file', 13), '回到原文')
          : h('button', { class: 'wd-btn', onClick: () => openExternal('note', st.id) }, ic('external', 13), zoteroSourced ? '在 Zotero 中打开' : '用默认应用打开')) : null,
        h('span', { class: 'grow' }),
        stateHint,
        h('button', { class: 'wd-btn', onClick: cancelNoteEdit }, st.isNew ? '取消' : '完成'),
        saveBtn,
      ]

      return h('div', { class: 'wd-lib-detail', 'data-detail-kind': 'note', 'data-mode': 'edit' },
        h('div', { class: 'wd-lib-detail-head' },
          h('button', { class: 'wd-btn wd-btn-sm wd-lib-detail-back', onClick: () => closeLibDetail() }, ic('right', 12), '列表'),
          h('div', { class: 'wd-lib-detail-title' }, st.isNew ? '新建笔记' : '编辑笔记'),
          h('button', { class: 'wd-iconbtn', title: '关闭', 'aria-label': '关闭笔记编辑', onClick: () => closeLibDetail() }, ic('close', 14)),
        ),
        h('div', { class: 'wd-lib-detail-body col' },
          h('div', { class: 'wd-form-row' }, h('label', null, '标题'), titleInput),
          h('div', { class: 'wd-form-row' }, h('label', null, '标签'), tagsInput),
          h('div', { class: 'wd-form-row wd-lib-detail-grow' }, h('label', null, noteLooksHtml(st.content) ? '内容（Zotero HTML 原文）' : '内容（Markdown）'), contentArea),
          noteLooksHtml(st.content) ? h('div', { class: 'wd-form-hint' }, '这条笔记存的是 Zotero 的 HTML 原文（旧版导入）；保存后回到阅读视图会按排版显示。重新从 Zotero 导入一次，正文会规范成轻 Markdown。') : null,
          warn, sourceHint,
        ),
        h('div', { class: 'wd-lib-detail-foot' }, footer),
      )
    }

    /* —— 资料：右侧预览 —— */

    function renderFileDetail(fileId) {
      const file = S.data.files.find(f => f.id === fileId)
      if (!file) { S.ui.libDetail = null; return null }
      const body = h('div', { class: 'wd-lib-detail-body col' })
      const stateHint = h('span', { class: 'wd-form-hint' })
      const state = { error: '' }
      const paintState = () => {
        if (state.error) { stateHint.className = 'wd-err-text'; stateHint.textContent = state.error }
        else { stateHint.className = 'wd-form-hint'; stateHint.textContent = '' }
      }
      const seq = libDetailReqSeq
      if (file.kind === 'image') {
        const wrap = h('div', { class: 'wd-mediawrap wd-lib-detail-media' }, '加载图片中…')
        body.appendChild(wrap)
        if (libDetailObjUrl) {
          wrap.innerHTML = ''
          wrap.appendChild(h('img', { src: libDetailObjUrl, alt: file.name }))
        } else {
          api(`/projects/${S.data.project.id}/files/${file.id}/raw`, { raw: true })
            .then(res => res.blob())
            .then(blob => {
              if (seq !== libDetailReqSeq || !isActiveLibDetail('file', file.id)) return
              releaseLibDetailBlob()
              libDetailObjUrl = URL.createObjectURL(blob)
              wrap.innerHTML = ''
              wrap.appendChild(h('img', { src: libDetailObjUrl, alt: file.name }))
            })
            .catch(e => { wrap.textContent = '图片加载失败：' + e.message })
        }
      } else if (file.kind === 'audio') {
        const wrap = h('div', { class: 'wd-mediawrap wd-lib-detail-media' })
        wrap.appendChild(h('audio', { controls: true, preload: 'metadata', src: fileRawUrl(file) }))
        body.appendChild(wrap)
      } else if (file.kind === 'video') {
        const wrap = h('div', { class: 'wd-mediawrap wd-lib-detail-media' })
        wrap.appendChild(h('video', { controls: true, preload: 'metadata', src: fileRawUrl(file) }))
        body.appendChild(wrap)
      } else if (file.kind === 'pdf') {
        body.classList.add('wd-no-scroll')
        body.appendChild(h('iframe', { class: 'wd-pdfwrap wd-pdfwrap-full', src: fileRawUrl(file), title: file.name }))
        if (file.hasText || file.text) {
          body.appendChild(h('div', { class: 'wd-form-hint wd-lib-detail-fixed' }, '已提取 PDF 文字，可用于导入章节大纲；如需完整阅读或批注，请点击「用默认应用打开」。'))
        }
      } else if (file.kind === 'docx' || file.kind === 'markdown' || file.kind === 'txt' || file.kind === 'doc' || file.hasText || file.text) {
        const hasText = Boolean(file.hasText || file.text)
        body.appendChild(h('div', { class: 'wd-form-hint wd-lib-detail-fixed' },
          hasText ? `已提取的可编辑文字（${fmtSize(file.size)}）—— 可用于导入大纲或复制片段到笔记：` : `文件类型：${kindLabel(file.kind)}（未提取文字，可用默认应用打开查看）`))
        const cached = S.cache.fileText ? S.cache.fileText[file.id] : undefined
        const pre = h('pre', { class: 'wd-filepre wd-filepre-full' }, file.text || (cached !== undefined ? (cached || '（无文字内容）') : (hasText ? '加载文字中…' : '（无文字内容）')))
        body.appendChild(pre)
        if (!file.text && cached === undefined && hasText) {
          api(`/projects/${S.data.project.id}/files/${file.id}/text`)
            .then(r => {
              const txt = r.text || ''
              S.cache.fileText = S.cache.fileText || {}
              S.cache.fileText[file.id] = txt
              pre.textContent = txt || '（无文字内容）'
            })
            .catch(e => { pre.textContent = '读取文字失败：' + e.message })
        }
      } else {
        body.appendChild(h('div', { class: 'wd-form-hint wd-lib-detail-fixed' }, `文件类型：${kindLabel(file.kind)}（${fmtSize(file.size)}），不支持内置预览，请点击「用默认应用打开」查看。`))
      }

      const canOutline = file.kind === 'docx' || file.kind === 'markdown' || file.kind === 'txt' || (file.kind === 'pdf' && Boolean(file.hasText || file.text))
      const footer = [
        h('button', { class: 'wd-btn wd-btn-danger', onClick: async () => {
          const ok = await confirmDialog({ title: '删除资料', message: `确定删除资料「${file.name}」吗？`, confirmText: '删除', danger: true })
          if (!ok) return
          try {
            const r = await api(`/projects/${S.data.project.id}/files/${file.id}`, { method: 'DELETE' })
            S.data.files = S.data.files.filter(f => f.id !== file.id)
            if (r && Array.isArray(r.chapters)) { S.data.outline = r.chapters; markOutlineSynced() }
            if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
            S.transient.fileSel.delete(file.id)
            resetLibDetail()
            S.ui.libDetail = null
            refreshChapterView()
            toast('资料已删除（原文件已备份到项目 .trash 目录）')
          } catch (e) {
            state.error = e && e.message ? e.message : String(e)
            paintState()
          }
        } }, '删除'),
        h('span', { class: 'grow' }),
        stateHint,
        canOutline ? h('button', { class: 'wd-btn', onClick: async () => {
          try {
            if (!(await flushSave())) { state.error = '当前大纲尚未保存成功，请先处理保存问题'; paintState(); return }
            const r = await api(`/projects/${S.data.project.id}/outline/import`, { method: 'POST', body: { fileId: file.id, mode: S.data.outline.length ? 'append' : 'replace', baseRevision: S.data.outlineRevision } })
            S.data.outline = r.chapters
            markOutlineSynced()
            if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
            setSaveState('saved')
            resetLibDetail()
            S.ui.libDetail = null
            refreshChapterView()
            toast(`已从资料导入 ${r.imported} 个章节`)
          } catch (e) {
            state.error = e && e.message ? e.message : String(e)
            paintState()
            if (e && e.code === 'OUTLINE_CONFLICT') { try { const latest = await api(`/projects/${S.data.project.id}/outline`); S.data.outline = latest.chapters || []; S.data.outlineRevision = latest.revision || 0; markOutlineSynced(); refreshChapterView() } catch { /* ignore */ } }
          }
        } }, '导入为章节大纲') : null,
        h('button', { class: 'wd-btn', onClick: () => openExternal('file', file.id) }, ic('external', 13), '用默认应用打开'),
      ]

      return h('div', { class: 'wd-lib-detail', 'data-detail-kind': 'file' },
        h('div', { class: 'wd-lib-detail-head' },
          h('button', { class: 'wd-btn wd-btn-sm wd-lib-detail-back', onClick: () => closeLibDetail() }, ic('right', 12), '列表'),
          h('div', { class: 'wd-lib-detail-title', title: file.relPath || file.name }, file.name),
          h('button', { class: 'wd-iconbtn', title: '关闭（Esc）', 'aria-label': '关闭资料预览', onClick: () => closeLibDetail() }, ic('close', 14)),
        ),
        body,
        h('div', { class: 'wd-lib-detail-foot' }, footer),
      )
    }

    /* —— 文献：右侧详情 —— */

    function renderRefDetail(refKey) {
      const ref = S.data.refs.find(r => r.key === refKey)
      if (!ref) { S.ui.libDetail = null; return null }
      const authors = (ref.creators || []).map(c => (c.lastName && c.firstName ? `${c.lastName} ${c.firstName}` : c.lastName || c.name || c.firstName || '')).filter(Boolean).join('; ')
      const row = (k, v) => (v ? h('div', { class: 'row' }, h('span', { class: 'k' }, k), String(v)) : null)
      return h('div', { class: 'wd-lib-detail', 'data-detail-kind': 'ref' },
        h('div', { class: 'wd-lib-detail-head' },
          h('button', { class: 'wd-btn wd-btn-sm wd-lib-detail-back', onClick: () => closeLibDetail() }, ic('right', 12), '列表'),
          h('div', { class: 'wd-lib-detail-title' }, '文献详情'),
          h('button', { class: 'wd-iconbtn', title: '关闭（Esc）', 'aria-label': '关闭文献详情', onClick: () => closeLibDetail() }, ic('close', 14)),
        ),
        h('div', { class: 'wd-lib-detail-body wd-refdetail' },
          row('标题：', ref.title),
          row('作者：', authors),
          row('年份：', fmtRefDate(ref.date)),
          row('来源：', ref.publication || ref.publisher),
          row('卷期页：', [ref.volume, ref.issue, ref.pages].filter(Boolean).join(' / ')),
          row('类型：', refTypeLabel(ref.itemType)),
          row('DOI：', ref.DOI),
          row('Zotero 键：', ref.key),
          row('标签：', (ref.tags || []).join('；')),
          ref.abstractNote ? h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'k' }, '摘要：'), h('div', null, ref.abstractNote)) : null,
        ),
        h('div', { class: 'wd-lib-detail-foot' },
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => openExternal('ref', ref.key) }, ic('external', 13), '在 Zotero 中打开'),
        ),
      )
    }

/* ───────────────────────── storyboard 段落板（左栏：每张卡 = 计划中的一段） ───────────────────────── */

    /*
     * 大纲（章）→ 段落板（段：主旨 / 内容 / 材料）→ 正文（自由写的 Markdown）。
     * 卡片只是写作计划：不分类“论点/理由”，不校验正文结构；材料只挂素材（笔记/资料），
     * 点材料标签去速读/停靠阅读并选段插入，或直接拖进正文。数据存在章节节点的 storyboard 字段，随大纲保存。
     */

    function storyboardOf(chapter) {
      return chapter && Array.isArray(chapter.storyboard) ? chapter.storyboard : []
    }

    function ensureStoryboard(chapter) {
      if (!Array.isArray(chapter.storyboard)) chapter.storyboard = []
      return chapter.storyboard
    }

    function newSbCardId() {
      return 'sb_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
    }

    function chapterHasDraft(chapter) {
      return !!(chapter && String(chapter.draft || '').trim())
    }

    /**
     * 段落板的双形态：
     *   规划态（cards）——章节还没有正文：256px 卡片列，完整编辑 主旨 / 内容 / 材料 / 正文对应。
     *   写作态（rail） ——章节已有正文：132px 窄轨，每段一行（序号 + 状态点 + 主旨首行），点一下跳到正文对应段。
     * 默认按「有没有正文」自动判断；手动切换只钉住当前章（sbForm），换章后回到自动。
     */
    function sbFormOf(chapter) {
      if (S.transient.sbForm === 'cards' || S.transient.sbForm === 'rail') return S.transient.sbForm
      return chapterHasDraft(chapter) ? 'rail' : 'cards'
    }

    function setSbForm(form) {
      S.transient.sbForm = form === 'cards' || form === 'rail' ? form : ''
      S.transient.sbPinnedChapterId = S.ui.selectedChapterId || null
      refreshRegion('center')
    }

    /** 段落板列占用的横向空间（卡片列 256 + 间距 12；窄轨 132 + 间距 12）；窄窗口下降级为段落条，不占宽。 */
    function sbPaneTotal() {
      if (!S.transient.sbPaneOpen) return 0
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      return sbFormOf(hit && hit.node) === 'rail' ? 144 : 268
    }

    /** 切入某章时决定段落板初始展开：手动钉住优先；否则始终显示，形态按「空章规划、有正文写作」自动判断。 */
    function syncSbPaneForChapter(chapter) {
      const id = chapter && chapter.id ? chapter.id : null
      if (id && S.transient.sbPinnedChapterId === id) return
      S.transient.sbPinnedChapterId = null
      S.transient.sbForm = ''
      S.transient.sbPaneOpen = true
    }

    /** 手动切换：只看当前章（钉住本章）；切到别的章后按「空章规划、有正文写作」自动决定。 */
    function setSbPaneOpen(open) {
      S.transient.sbPaneOpen = !!open
      S.transient.sbPinnedChapterId = S.ui.selectedChapterId || null
      refreshRegion('center')
    }

    /** 正文段落（按空行切分，返回 { start, end, text }）。 */
    function draftParagraphs(chapter) {
      const text = String(chapter && chapter.draft || '')
      const out = []
      let pos = 0
      for (const part of text.split(/\n\s*\n/)) {
        const at = text.indexOf(part, pos)
        const start = at < 0 ? pos : at
        const end = start + part.length
        pos = end
        if (part.trim()) out.push({ start, end, text: part })
      }
      return out
    }

    function normParaText(text) {
      return String(text || '').replace(/\s+/g, ' ').trim()
    }

    /** 卡片对应的正文锚点列表（兼容旧的单 anchor 数字 / 对象写法）。 */
    function cardAnchors(card) {
      if (!card) return []
      if (Array.isArray(card.anchors)) return card.anchors.filter(a => a && typeof a === 'object')
      if (card.anchor != null) {
        if (Number.isInteger(card.anchor) && card.anchor >= 0) return [{ index: card.anchor }]
        if (typeof card.anchor === 'object') return [card.anchor]
      }
      return []
    }

    function ensureCardAnchors(card) {
      if (!Array.isArray(card.anchors)) {
        const old = cardAnchors(card)
        card.anchors = old
      }
      delete card.anchor
      return card.anchors
    }

    /** 用段落开头文字做内容身份（不像段号那样会被前后插入 / 删除带偏）。 */
    function makeAnchor(paragraph, idx) {
      const norm = normParaText(paragraph && paragraph.text)
      const out = { index: idx }
      if (norm) out.lead = norm.slice(0, 40)
      return out
    }

    /** 把锚点解析到当前正文段落：先按开头文字找，找不到再按旧段号兜底；找不到即返回失联。 */
    function resolveAnchor(paras, anchor) {
      if (!anchor || typeof anchor !== 'object') return null
      const idx = Number.isInteger(anchor.index) && anchor.index >= 0 ? anchor.index : -1
      const lead = typeof anchor.lead === 'string' ? normParaText(anchor.lead) : ''
      const norms = paras.map(p => normParaText(p.text))
      if (lead) {
        let hits = []
        for (let i = 0; i < norms.length; i++) if (norms[i].startsWith(lead)) hits.push(i)
        if (!hits.length && lead.length >= 6) {
          const short = lead.slice(0, Math.min(14, Math.max(8, Math.floor(lead.length * 0.5))))
          for (let i = 0; i < norms.length; i++) if (norms[i].startsWith(short)) hits.push(i)
        }
        if (hits.length) {
          let pick = hits[0], best = Infinity
          for (const i of hits) { const d = Math.abs(i - idx); if (d < best) { best = d; pick = i } }
          return { ok: true, idx: pick, p: paras[pick] }
        }
        return { ok: false, idx, lost: true }
      }
      if (idx >= 0 && idx < paras.length) return { ok: true, idx, p: paras[idx] }
      return { ok: false, idx, lost: true }
    }

    /** 软锚点：把当前光标所在的正文段落挂到这张卡上（一张卡可对应多段）。 */
    function bindCardToCaret(chapter, card) {
      const paras = draftParagraphs(chapter)
      if (!paras.length) { toast('正文里还没有段落：先写一段，再回来关联'); return }
      const ta = rootEl && rootEl.querySelector('.wd-draft')
      let caret = ta ? ta.selectionStart : (S.transient.caret && S.transient.caret.chapterId === chapter.id ? S.transient.caret.start : null)
      if (caret == null) caret = 0
      let idx = paras.findIndex(p => caret >= p.start && caret <= p.end)
      if (idx < 0) {
        for (let k = paras.length - 1; k >= 0; k--) { if (paras[k].start <= caret) { idx = k; break } }
      }
      if (idx < 0) idx = 0
      const list = ensureCardAnchors(card)
      if (list.some(a => resolveAnchor(paras, a)?.ok && resolveAnchor(paras, a).idx === idx)) {
        toast('这张卡已经对应正文这一段了'); return
      }
      list.push(makeAnchor(paras[idx], idx))
      scheduleSave()
      refreshRegion('center')
      toast(`已对应到正文第 ${idx + 1} 段（${paras[idx].text.trim().length} 字）`)
    }

    /** 从段落卡跳到正文对应段落（光标落到段首并滚到可视区）。 */
    function focusDraftParagraph(chapter, idx) {
      const paras = draftParagraphs(chapter)
      const p = paras[idx]
      if (!p) { toast(`正文里已没有第 ${idx + 1} 段（正文改动过，可重新关联）`); return }
      const ta = rootEl && rootEl.querySelector('.wd-draft')
      if (!ta) return
      try {
        ta.focus()
        ta.setSelectionRange(p.start, p.start)
        const top = typeof mirrorParagraphTop === 'function' ? mirrorParagraphTop(idx) : null
        if (top != null) ta.scrollTop = Math.max(0, top - 40)
        else ta.scrollTop = Math.max(0, Math.round((p.start / Math.max(1, ta.value.length)) * ta.scrollHeight) - 30)
      } catch { /* ignore */ }
      S.transient.caret = { chapterId: chapter.id, start: p.start, end: p.start }
    }

    /** 从段落开头取一句当作新卡的主旨。 */
    function claimFromParagraph(text) {
      const one = normParaText(text).replace(/^[#>*\-\s]+/, '')
      const m = one.match(/^.*?[。！？!?；;]/)
      const cut = (m ? m[0] : one).replace(/[。！？!?；;]$/, '')
      return cut.length > 44 ? cut.slice(0, 44) + '…' : cut
    }

    function cardAnchorSummary(chapter, card) {
      const paras = draftParagraphs(chapter)
      const anchors = cardAnchors(card)
      const rs = anchors.map(a => ({ a, r: resolveAnchor(paras, a) })).filter(x => x.r)
      const oks = rs.filter(x => x.r.ok).map(x => x.r.idx)
      const lost = rs.some(x => x.r.lost)
      return { oks, lost }
    }

    /* —— 「对照正文」弹窗已取消：未落位 / 失联 / 未归属段落改由段落轨与正文左侧的段落槽就地处理 —— */

    function selectedChapterNode() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      return hit ? hit.node : null
    }

    /** 光标所在的正文段号（正文为空、或光标不在任何段内时返回 -1）。 */
    function caretParagraphIdx(chapter) {
      const paras = draftParagraphs(chapter)
      if (!paras.length) return -1
      const ta = rootEl && rootEl.querySelector('.wd-draft')
      const caret = ta && document.activeElement === ta
        ? ta.selectionStart
        : (S.transient.caret && S.transient.caret.chapterId === chapter.id ? S.transient.caret.start : null)
      if (caret == null) return -1
      let idx = paras.findIndex(p => caret >= p.start && caret <= p.end)
      if (idx < 0) for (let k = paras.length - 1; k >= 0; k--) { if (paras[k].start <= caret) { idx = k; break } }
      return idx
    }

    /**
     * 自动对应：正文写完一段后，为「还没落位」的卡片按主旨去匹配正文段落
     * （先用 resolveAnchor 的段首文字匹配，再用「整段只出现一次」的包含匹配兜底）。
     * 命中即绑定并标「自动」，方便人工纠正；已经被别的卡占住的段落不重复绑定。
     */
    function autoBindCards(chapter) {
      const cards = storyboardOf(chapter)
      const paras = draftParagraphs(chapter)
      if (!cards.length || !paras.length) return 0
      const taken = new Set()
      for (const c of cards) for (const a of cardAnchors(c)) { const r = resolveAnchor(paras, a); if (r && r.ok) taken.add(r.idx) }
      const norms = paras.map(p => normParaText(p.text))
      let bound = 0
      cards.forEach((c, ci) => {
        if (cardAnchors(c).length) return
        const claim = normParaText(c.claim)
        if (claim.length < 6) return
        let r = resolveAnchor(paras, { index: ci, lead: claim.slice(0, 16) })
        if (!r || !r.ok) {
          const hits = []
          for (let i = 0; i < norms.length; i++) if (norms[i].includes(claim.slice(0, 12))) hits.push(i)
          if (hits.length === 1) r = { ok: true, idx: hits[0], p: paras[hits[0]] }
        }
        if (!r || !r.ok || taken.has(r.idx)) return
        const anchor = makeAnchor(paras[r.idx], r.idx)
        anchor.auto = true
        ensureCardAnchors(c).push(anchor)
        taken.add(r.idx)
        bound++
      })
      return bound
    }

    let autoBindTimer = null

    /** 正文输入后 400ms 防抖做一次自动对应；只重绘段落板 / 段落轨与段落槽，不碰正文（不打断输入与输入法组合）。 */
    function scheduleAutoBind(chapter) {
      if (autoBindTimer) clearTimeout(autoBindTimer)
      autoBindTimer = setTimeout(() => {
        autoBindTimer = null
        if (!rootEl || disposed || S.ui.selectedChapterId !== chapter.id) return
        const hit = findChapter(S.data.outline, chapter.id)
        if (!hit) return
        const n = autoBindCards(hit.node)
        if (n) scheduleSave()
        // 正文从空变成有内容时，形态会自动从卡片列切到段落轨：就地重绘一次
        const formChanged = sbFormOf(hit.node) !== renderedSbForm
        if (n || formChanged) refreshStoryboardPane()
        if (n) toast(`已自动对应 ${n} 张段落卡（标了「自动」，可在段落轨里核对）`)
      }, 400)
    }

    /** 只重绘段落板 / 段落轨与窄窗口段落条（不重建正文），并让段落槽标记跟着更新。 */
    function refreshStoryboardPane() {
      if (!rootEl || disposed) return
      const node = selectedChapterNode()
      if (!node) return
      const split = rootEl.querySelector('.wd-editor-split')
      if (split) {
        const old = split.querySelector(':scope > .wd-sb-pane, :scope > .wd-sb-rail')
        const next = renderStoryboardPane(node)
        if (old && next) old.replaceWith(next)
      }
      const main = rootEl.querySelector('.wd-editor-main')
      if (main) {
        const oldBar = main.querySelector(':scope > .wd-sb-bar')
        const nextBar = renderStoryboardBar(node)
        if (oldBar && nextBar) oldBar.replaceWith(nextBar)
      }
      const oldToggle = rootEl.querySelector('.wd-sb-toggle')
      const nextToggle = renderSbToggle(node)
      if (oldToggle && nextToggle) oldToggle.replaceWith(nextToggle)
      if (typeof refreshPaperMirror === 'function') refreshPaperMirror()
    }

    function addStoryboardCard(chapterId, opts = {}) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const list = ensureStoryboard(hit.node)
      const card = { id: newSbCardId(), claim: '', note: '', evidence: [] }
      // 从段落槽「设为新卡」进来：自带锚点与主旨；面板上的「新增」不绑定，保持「先规划」的语义
      const paras = draftParagraphs(hit.node)
      const idx = Number.isInteger(opts.paraIdx) ? opts.paraIdx : -1
      if (idx >= 0 && paras[idx]) {
        card.anchors = [makeAnchor(paras[idx], idx)]
        card.claim = opts.claim || claimFromParagraph(paras[idx].text)
      }
      list.push(card)
      S.transient.sbCardId = card.id
      scheduleSave()
      if (!S.transient.sbPaneOpen) { S.transient.sbPaneOpen = true; S.transient.sbPinnedChapterId = hit.node.id }
      // 从段落槽进来：只重绘段落板与段落槽，不重建正文（保住光标与输入法状态）
      if (Number.isInteger(opts.paraIdx)) refreshStoryboardPane()
      else refreshRegions(['center', 'materials'])
      setTimeout(() => {
        const el = rootEl && rootEl.querySelector(`[data-sb-card="${card.id}"] [data-sb-field="claim"]`)
        if (el) el.focus()
      }, 30)
    }

    function removeStoryboardCard(chapterId, cardId) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      hit.node.storyboard = storyboardOf(hit.node).filter(c => c.id !== cardId)
      if (S.transient.sbCardId === cardId) S.transient.sbCardId = null
      scheduleSave()
      refreshRegions(['center', 'materials'])
      toast('已删除这张段落卡')
    }

    function moveStoryboardCard(chapterId, cardId, dir) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const list = ensureStoryboard(hit.node)
      const i = list.findIndex(c => c.id === cardId)
      const j = i + dir
      if (i < 0 || j < 0 || j >= list.length) return
      const tmp = list[i]; list[i] = list[j]; list[j] = tmp
      scheduleSave()
      refreshRegions(['center', 'materials'])
    }

    function toggleStoryboardDone(chapterId, cardId) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const card = storyboardOf(hit.node).find(c => c.id === cardId)
      if (!card) return
      if (card.done) delete card.done
      else card.done = true
      scheduleSave()
      refreshRegions(['center', 'materials'])
    }

    /** 某条笔记 / 资料被本节哪些段落卡挂为「材料」（返回 1 起的段号数组）。 */
    function storyboardCardRefs(chapter, kind, id) {
      const out = []
      storyboardOf(chapter).forEach((c, i) => {
        if ((c.evidence || []).some(e => e && e.kind === kind && e.id === id)) out.push(i + 1)
      })
      return out
    }

    function evidenceLabel(kind, id) {
      if (kind === 'note') {
        const n = S.data.notes.find(x => x.id === id)
        return n ? (n.title || '未命名笔记') : '（笔记已删除）'
      }
      const f = S.data.files.find(x => x.id === id)
      return f ? f.name : '（资料已删除）'
    }

    function cardHasEvidence(card, kind, id) {
      return (card.evidence || []).some(e => e && e.kind === kind && e.id === id)
    }

    /** 把笔记 / 资料挂到某张段落卡的「材料」里——只挂素材，不写入正文。 */
    function addCardEvidence(chapterId, cardId, kind, id) {
      if (kind !== 'note' && kind !== 'file') return
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const card = storyboardOf(hit.node).find(c => c.id === cardId)
      if (!card) return
      if (cardHasEvidence(card, kind, id)) { toast('这条材料已经挂在这段上了'); return }
      if (!Array.isArray(card.evidence)) card.evidence = []
      card.evidence.push({ kind, id })
      scheduleSave()
      refreshRegions(['center', 'materials'])
      toast('已挂为这一段的材料（不写入正文）')
    }

    function removeCardEvidence(chapterId, cardId, kind, id) {
      const hit = findChapter(S.data.outline, chapterId)
      if (!hit) return
      const card = storyboardOf(hit.node).find(c => c.id === cardId)
      if (!card) return
      card.evidence = (card.evidence || []).filter(e => !(e && e.kind === kind && e.id === id))
      scheduleSave()
      refreshRegions(['center', 'materials'])
    }

    function dragHasMaterial(e) {
      const t = e.dataTransfer && e.dataTransfer.types
      return !!t && Array.prototype.includes.call(t, 'application/x-wd-material')
    }

    function readMaterialDrag(e) {
      try {
        const raw = e.dataTransfer.getData('application/x-wd-material')
        if (!raw) return null
        const data = JSON.parse(raw)
        if (data && (data.kind === 'note' || data.kind === 'file') && typeof data.id === 'string' && data.id) return data
      } catch { /* ignore */ }
      return null
    }

    /** 材料槽的拖放绑定：把右侧「本章材料」的笔记 / 资料拖进来即挂为这段的材料（不写正文）。 */
    function bindEvidenceDrop(el, chapterId, cardId) {
      el.addEventListener('dragover', e => {
        if (!dragHasMaterial(e)) return
        e.preventDefault()
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
        el.classList.add('over')
      })
      el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('over') })
      el.addEventListener('drop', e => {
        if (!dragHasMaterial(e)) return
        e.preventDefault()
        el.classList.remove('over')
        const data = readMaterialDrag(e)
        if (data) addCardEvidence(chapterId, cardId, data.kind, data.id)
      })
      return el
    }

    /** 「＋ 材料」菜单：列出本章已挂的笔记与资料（还没挂到本章的先去右侧「添加」）。 */
    function openSbEvidenceMenu(anchor, chapter, card) {
      const notes = (chapter.noteIds || []).map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      const files = (chapter.fileIds || []).map(id => S.data.files.find(f => f.id === id)).filter(Boolean)
      const items = []
      for (const n of notes) {
        items.push({
          label: n.title || '未命名笔记', icon: 'note',
          disabled: cardHasEvidence(card, 'note', n.id),
          hint: cardHasEvidence(card, 'note', n.id) ? '已挂' : '',
          onClick: () => addCardEvidence(chapter.id, card.id, 'note', n.id),
        })
      }
      for (const f of files) {
        items.push({
          label: f.name, icon: 'file',
          disabled: cardHasEvidence(card, 'file', f.id),
          hint: cardHasEvidence(card, 'file', f.id) ? '已挂' : '',
          onClick: () => addCardEvidence(chapter.id, card.id, 'file', f.id),
        })
      }
      if (!items.length) {
        items.push({ label: '本章还没有挂笔记或资料：先在右侧「本章材料」添加', disabled: true, onClick: () => {} })
      }
      openMenu(anchor, items)
    }

    /** 材料标签：笔记点开速读/停靠（可读全文、选段插入）；资料打开预览；× 移出。 */
    function renderSbEvChip(chapter, card, ev) {
      const label = evidenceLabel(ev.kind, ev.id)
      const openIt = () => {
        if (ev.kind === 'note') {
          const list = (chapter.noteIds || []).filter(id => S.data.notes.some(n => n.id === id))
          openNotePeek(ev.id, list.includes(ev.id) ? list : [ev.id, ...list])
        } else {
          const f = S.data.files.find(x => x.id === ev.id)
          if (f) openFileModal(f.id)
        }
      }
      return h('span', { class: 'wd-sb-evchip', title: ev.kind === 'note' ? '点击速读全文（可选中文字插入正文）；× 移出材料' : '点击查看资料；× 移出材料' },
        h('button', { class: 'wd-sb-evopen', type: 'button', onClick: openIt }, ic(ev.kind === 'note' ? 'note' : 'file', 11), h('span', { class: 't' }, label)),
        h('button', { class: 'wd-iconbtn', type: 'button', title: '移出材料', 'aria-label': '移出材料', onClick: e => { e.stopPropagation(); removeCardEvidence(chapter.id, card.id, ev.kind, ev.id) } }, ic('close', 10)),
      )
    }

    /* —— 单张段落卡（默认折叠只露主旨；点开展开 主旨 / 内容 / 材料 / 正文对应） —— */

    function renderStoryboardCard(chapter, card, i, total, forceOpen) {
      const isOpen = !!forceOpen || S.transient.sbCardId === card.id
      const doneBtn = (cls) => h('button', { class: 'wd-iconbtn wd-sb-donebtn' + (card.done ? ' on' : '') + (cls ? ' ' + cls : ''), type: 'button', title: card.done ? '取消「已写」标记' : '标记这一段已经写进正文', 'aria-label': card.done ? '取消已写' : '标记已写', onClick: e => { e.stopPropagation(); toggleStoryboardDone(chapter.id, card.id) } }, ic('check', 12))

      if (!isOpen) {
        const claimText = String(card.claim || '').trim()
        const evN = (card.evidence || []).length
        const asum = cardAnchorSummary(chapter, card)
        const anchorChip = asum.oks.length
          ? h('span', { class: 'wd-sb-anchorchip', title: '已对应正文第 ' + asum.oks.map(n => n + 1).join('、') + ' 段' }, '¶' + asum.oks.map(n => n + 1).join(','))
          : (asum.lost ? h('span', { class: 'wd-sb-anchorchip lost', title: '对应段落已找不到（可能被删或改写）' }, '失联') : null)
        return h('div', { class: 'wd-sb-card collapsed' + (card.done ? ' done' : ''), dataset: { sbCard: card.id } },
          h('div', { class: 'wd-sb-cardrow' },
            h('button', {
              class: 'wd-sb-summary', type: 'button', 'aria-expanded': 'false',
              title: (claimText || '（还没写主旨）') + '｜点击展开编辑这张卡',
              onClick: () => { S.transient.sbCardId = card.id; refreshRegion('center') },
            },
              h('span', { class: 'wd-sb-num' }, card.done ? '✓' : String(i + 1)),
              h('span', { class: 'wd-sb-summaryclaim' + (claimText ? '' : ' empty') }, claimText || '（还没写主旨）'),
              anchorChip,
              cardAnchors(card).some(a => a && a.auto) ? h('span', { class: 'wd-sb-autotag', title: '自动对应的段落，可在卡片里人工纠正' }, '自动') : null,
              evN ? h('span', { class: 'wd-sb-evcount', title: `材料 ${evN} 条` }, '材 ' + evN) : null,
            ),
            doneBtn(),
          ),
        )
      }

      const claimArea = h('textarea', { class: 'wd-textarea wd-sb-claiminput', rows: 1, placeholder: '主旨：这一段用一句话说什么', 'data-sb-field': 'claim', 'aria-label': '本段主旨' })
      claimArea.value = card.claim || ''
      claimArea.addEventListener('input', () => { card.claim = claimArea.value; scheduleSave(); autoGrow(claimArea) })

      const contentArea = h('textarea', { class: 'wd-textarea wd-sb-contentinput', rows: 2, placeholder: '内容：准备怎么展开（分点 / 例子 / 过渡；可留空）', 'data-sb-field': 'content', 'aria-label': '本段内容' })
      contentArea.value = card.note || ''
      contentArea.addEventListener('input', () => { card.note = contentArea.value; scheduleSave(); autoGrow(contentArea) })

      const evzone = h('div', { class: 'wd-sb-evzone' },
        h('span', { class: 'wd-sb-evlabel' }, '材料'),
        (card.evidence || []).length
          ? card.evidence.map(ev => renderSbEvChip(chapter, card, ev))
          : h('span', { class: 'wd-faint', style: { fontSize: '11px' } }, '还没有材料：把右侧笔记拖到这里'),
        h('button', { class: 'wd-btn wd-btn-sm wd-sb-addbtn', type: 'button', title: '从本章已挂的笔记 / 资料里选一条', onClick: e => openSbEvidenceMenu(e.currentTarget, chapter, card) }, ic('plus', 11), '材料'),
      )
      bindEvidenceDrop(evzone, chapter.id, card.id)

      const parasNow = draftParagraphs(chapter)
      const anchorItems = cardAnchors(card).map((a, ai) => ({ a, ai, r: resolveAnchor(parasNow, a) })).filter(x => x.r)
      const anchorRow = h('div', { class: 'wd-sb-anchor' },
        anchorItems.length
          ? anchorItems.map(({ a, ai, r }) => r.ok
              ? h('span', { class: 'wd-sb-anchoritem', key: 'a' + ai },
                  h('button', { class: 'wd-sb-anchorbtn', type: 'button', title: '跳到正文这一段', onClick: () => focusDraftParagraph(chapter, r.idx) },
                    '正文第 ' + (r.idx + 1) + ' 段（' + normParaText(r.p.text).length + ' 字）'),
                  h('button', { class: 'wd-iconbtn', type: 'button', title: '解除对应', 'aria-label': '解除对应', onClick: () => { const list = ensureCardAnchors(card); const target = list.indexOf(a) >= 0 ? list.indexOf(a) : ai; if (target >= 0 && target < list.length) list.splice(target, 1); scheduleSave(); refreshRegion('center') } }, ic('close', 10)),
                )
              : h('span', { class: 'wd-sb-anchoritem lost', key: 'a' + ai },
                  h('span', { class: 'wd-sb-losttag', title: '原段落可能被删或改写' }, '对应段落已找不到'),
                  h('button', { class: 'wd-iconbtn', type: 'button', title: '清除这条失联对应', 'aria-label': '清除失联对应', onClick: () => { const list = ensureCardAnchors(card); const target = list.indexOf(a) >= 0 ? list.indexOf(a) : ai; if (target >= 0 && target < list.length) list.splice(target, 1); scheduleSave(); refreshRegion('center') } }, ic('close', 10)),
                ))
          : [h('span', { class: 'wd-faint wd-sb-anchortip' }, '还没对应到正文')],
        h('button', { class: 'wd-btn wd-btn-sm wd-sb-addbtn', type: 'button', title: '把当前光标所在的正文段落挂到这张卡上', onClick: () => bindCardToCaret(chapter, card) }, anchorItems.length ? '＋关联光标段' : '关联光标所在段'),
      )

      return h('div', { class: 'wd-sb-card open' + (card.done ? ' done' : ''), dataset: { sbCard: card.id } },
        h('div', { class: 'wd-sb-cardhead' },
          h('span', { class: 'wd-sb-num' }, card.done ? '✓' : String(i + 1)),
          h('span', { class: 'grow' }),
          forceOpen ? null : h('button', { class: 'wd-iconbtn', type: 'button', title: '收起这张卡', 'aria-label': '收起卡片', onClick: () => { S.transient.sbCardId = null; refreshRegion('center') } }, ic('right', 12)),
          doneBtn(),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '上移一段', disabled: i === 0, 'aria-label': '上移', onClick: () => moveStoryboardCard(chapter.id, card.id, -1) }, ic('up', 12)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '下移一段', disabled: i === total - 1, 'aria-label': '下移', onClick: () => moveStoryboardCard(chapter.id, card.id, 1) }, ic('down', 12)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '删除这张段落卡', 'aria-label': '删除段落卡', onClick: () => removeStoryboardCard(chapter.id, card.id) }, ic('trash', 12)),
        ),
        claimArea,
        contentArea,
        anchorRow,
        evzone,
      )
    }

    /* —— 宽窗口：编辑区左栏「段落板」—— 按章节状态切换 卡片列（规划态）/ 窄轨（写作态） —— */

    function renderStoryboardPane(chapter) {
      const form = sbFormOf(chapter)
      renderedSbForm = form
      return form === 'rail' ? renderStoryboardRail(chapter) : renderStoryboardCards(chapter)
    }

    let renderedSbForm = ''

    /** 章节头的段落板开关：形态与计数跟着当前章变化（面板就地重绘时也会替换它）。 */
    function renderSbToggle(chapter) {
      const cards = storyboardOf(chapter)
      const boundN = cards.filter(c => cardAnchorSummary(chapter, c).oks.length).length
      const open = S.transient.sbPaneOpen === true
      const rail = sbFormOf(chapter) === 'rail'
      return h('button', {
        class: 'wd-btn wd-btn-sm wd-sb-toggle' + (open ? ' wd-btn-primary' : ''),
        type: 'button', 'aria-pressed': String(open),
        title: open
          ? (rail ? '收起段落轨（写作态：每段一行）' : '收起段落板（规划态：主旨 / 内容 / 材料）')
          : '展开段落板：先定段（主旨 / 内容 / 材料），再写正文',
        onClick: () => setSbPaneOpen(!open),
      }, ic(rail ? 'rows' : 'note', 12), (rail ? '段落轨' : '段落板') + (cards.length ? ` ${boundN}/${cards.length}` : ''))
    }

    function renderStoryboardCards(chapter) {
      const cards = storyboardOf(chapter)
      const boundN = cards.filter(c => cardAnchorSummary(chapter, c).oks.length).length
      const head = h('div', { class: 'wd-sb-pane-head' },
        h('span', { class: 'wd-sb-bartitle' }, '段落板'),
        h('span', { class: 'wd-faint', style: { fontSize: '11px' }, title: cards.length ? `${cards.length} 张卡 · ${boundN} 张已对应正文` : '' }, cards.length ? `${boundN}/${cards.length}` : '先定段，再写'),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-iconbtn', type: 'button', title: '切到段落轨（写作态：每段一行）', 'aria-label': '切到段落轨', onClick: () => setSbForm('rail') }, ic('rows', 13)),
        h('button', { class: 'wd-btn wd-btn-sm wd-sb-addbtn', type: 'button', title: '给这一节加一张段落卡', onClick: () => addStoryboardCard(chapter.id) }, ic('plus', 12), '新增'),
      )
      const list = cards.length
        ? h('div', { class: 'wd-sb-pane-list wd-scroll', 'data-scroll-key': 'sb-pane:' + chapter.id },
            cards.map((c, i) => renderStoryboardCard(chapter, c, i, cards.length)))
        : h('div', { class: 'wd-sb-pane-list wd-scroll' },
            h('div', { class: 'wd-sb-pane-empty' },
              h('div', null, '这一节还没排段。'),
              h('div', { class: 'wd-faint' }, '每张卡是一段：写主旨、怎么展开（内容），再把要用的笔记拖进材料。'),
              h('button', { class: 'wd-btn wd-btn-sm', type: 'button', style: { marginTop: '8px' }, onClick: () => addStoryboardCard(chapter.id) }, ic('plus', 12), '新增第一段'),
            ))
      return h('div', { class: 'wd-sb-pane' }, head, list)
    }

    /**
     * 段落轨（写作态，132px）：每张卡一行——序号 + 状态点 + 主旨首行。
     * 状态点：实心 = 已对应正文（点击跳到该段并高亮）；空心 = 未落位（点开卡片去关联）；红色虚线 = 失联（就地给「重新关联」）。
     */
    function renderStoryboardRail(chapter) {
      const cards = storyboardOf(chapter)
      const boundN = cards.filter(c => cardAnchorSummary(chapter, c).oks.length).length
      const head = h('div', { class: 'wd-sb-rail-head' },
        h('span', { class: 'wd-sb-bartitle' }, '段落轨'),
        h('span', { class: 'wd-faint', style: { fontSize: '11px' }, title: `${cards.length} 张卡 · ${boundN} 张已对应正文` }, cards.length ? `${boundN}/${cards.length}` : ''),
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-iconbtn', type: 'button', title: '切回卡片形态（规划态：完整编辑）', 'aria-label': '切回卡片形态', onClick: () => setSbForm('cards') }, ic('note', 13)),
        h('button', { class: 'wd-iconbtn', type: 'button', title: '给这一节加一张段落卡', 'aria-label': '新增段落卡', onClick: () => addStoryboardCard(chapter.id) }, ic('plus', 13)),
      )
      const rows = cards.length
        ? cards.map((c, i) => {
            const asum = cardAnchorSummary(chapter, c)
            const state = asum.oks.length ? 'on' : (asum.lost ? 'lost' : 'off')
            const claim = String(c.claim || '').trim()
            const auto = cardAnchors(c).some(a => a && a.auto)
            const main = h('button', {
              class: 'wd-sb-railrow', type: 'button',
              title: state === 'on' ? `跳到正文第 ${asum.oks.map(n => n + 1).join('、')} 段`
                : state === 'lost' ? '对应段落已找不到（可能被删或改写）：用下面的「重新关联」'
                  : '还没对应到正文：点开卡片后关联光标所在段',
              onClick: () => {
                if (asum.oks.length) {
                  focusDraftParagraph(chapter, asum.oks[0])
                  if (typeof highlightDraftParagraph === 'function') highlightDraftParagraph(chapter, asum.oks[0])
                } else {
                  S.transient.sbCardId = c.id
                  setSbForm('cards')
                }
              },
            },
              h('span', { class: 'wd-sb-num' }, String(i + 1)),
              h('span', { class: 'wd-sb-raildot ' + state }),
              h('span', { class: 'wd-sb-railclaim' + (claim ? '' : ' empty') }, claim || '（还没写主旨）'),
              auto ? h('span', { class: 'wd-sb-autotag', title: '自动对应的段落，可在卡片里人工纠正' }, '自动') : null,
            )
            return h('div', { class: 'wd-sb-railitem ' + state + (c.done ? ' done' : '') },
              main,
              state === 'lost'
                ? h('button', { class: 'wd-sb-railfix', type: 'button', title: '关联到正文中最后一次的光标位置', onClick: () => bindCardToCaret(chapter, c) }, '重新关联')
                : null,
            )
          })
        : [h('div', { class: 'wd-sb-pane-empty' },
            h('div', null, '这一节还没排段。'),
            h('div', { class: 'wd-faint' }, '点右上角 ＋ 加一张卡；或在正文左侧的段落标记上「设为新卡」。'),
          )]
      return h('div', { class: 'wd-sb-rail wd-scroll', 'data-scroll-key': 'sb-rail:' + chapter.id },
        head,
        h('div', { class: 'wd-sb-rail-list' }, rows),
      )
    }

    /* —— 窄窗口：收成正文上方的可收起段落条（点开卡片即可就地编辑） —— */

    function renderStoryboardBar(chapter) {
      const cards = storyboardOf(chapter)
      const boundN = cards.filter(c => cardAnchorSummary(chapter, c).oks.length).length
      const open = S.transient.sbBarOpen !== false
      const headBtn = h('button', {
        class: 'wd-sb-barhead', type: 'button', 'aria-expanded': String(open),
        title: open ? '收起段落板' : '展开段落板',
        onClick: () => { S.transient.sbBarOpen = !open; refreshRegion('center') },
      }, ic(open ? 'down' : 'right', 12), h('span', { class: 'wd-sb-bartitle' }, '段落板'),
        h('span', { class: 'wd-faint' }, cards.length ? `${cards.length} 段 · 已对应 ${boundN} 段` : '先定段，再写'))
      const headRow = h('div', { class: 'wd-sb-barheadrow' }, headBtn,
        h('span', { class: 'grow' }),
        h('button', { class: 'wd-btn wd-btn-sm wd-sb-addbtn', type: 'button', title: '给这一节加一张段落卡', onClick: () => addStoryboardCard(chapter.id) }, ic('plus', 12), '新增'))

      const chips = open && cards.length ? h('div', { class: 'wd-sb-chips' }, cards.map((c, i) => {
        const active = S.transient.sbCardId === c.id
        return h('button', {
          class: 'wd-sb-chip' + (c.done ? ' done' : '') + (active ? ' active' : ''),
          type: 'button',
          title: (c.claim || '（未写主旨）') + '｜点击展开编辑这张卡',
          onClick: () => { S.transient.sbCardId = c.id; refreshRegion('center') },
        },
          h('span', { class: 'wd-sb-num' }, c.done ? '✓' : String(i + 1)),
          h('span', { class: 'wd-sb-claim' }, c.claim || '（未写主旨）'),
          (c.evidence && c.evidence.length) ? h('span', { class: 'wd-sb-evcount', title: `材料 ${c.evidence.length} 条` }, '材 ' + c.evidence.length) : null,
        )
      })) : null

      let idx = cards.findIndex(c => c.id === S.transient.sbCardId)
      if (open && idx < 0 && cards.length) idx = 0
      const detail = open && idx >= 0
        ? renderStoryboardCard(chapter, cards[idx], idx, cards.length, true)
        : (open && !cards.length
            ? h('div', { class: 'wd-sb-bar-empty' },
                h('span', null, '这一节还没排段：每张卡是一段，写主旨、内容和材料。'),
                h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => addStoryboardCard(chapter.id) }, ic('plus', 12), '新增第一段'),
              )
            : null)
      return h('div', { class: 'wd-sb-bar wd-sb-mobile' }, headRow, chips, detail)
    }

/* ───────────────────────── 面板宽度：拖拽分隔条 + 纸面预算 ───────────────────────── */

    /**
     * 写作模式的面板宽度与「纸面」预算。
     *
     *  - 大纲栏、材料栏宽度可拖拽（范围见 PANE_LIMITS），双击分隔条恢复默认，宽度写进 panePrefs。
     *  - 纸面（正文）是唯一弹性列：有正文的章节不低于 PAPER_MIN；还没写正文的规划态以段落板为主，
     *    纸面下限降到 PAPER_PLAN_MIN（这时段落板才是主工作区）。
     *  - 空间不够时按「损失最小」的顺序自动让位：
     *      ① 临时压窄两侧栏（先材料栏再大纲栏，只压到自动下限 fit，不写偏好）
     *      ② 段落板降级为正文上方的段落条（卡片仍可点开编辑，信息不丢）
     *      ③ 收材料栏
     *      ④ 收大纲栏
     *    同一档里能把两侧栏放回偏好宽度的，就先放回去（例如段落板降级成段落条之后）。
     *  - 自动让位只改运行时状态（S.ui.leftOpen / rightOpen、paneFit、sbBarFit），不写 panePrefs、不写 localStorage，
     *    所以不会覆盖宽屏下的偏好。只有「几何条件」变化（窗口宽度、面板宽度、段落板开合与形态、专注模式、选中章节）
     *    才重新判定；手动开关某一栏本身不触发重新判定，因此同一宽度下用户仍然可以手动开合。
     */
    const PANE_LIMITS = {
      left: { min: 220, max: 340, def: 260, fit: 200 },
      right: { min: 260, max: 480, def: 320, fit: 230 },
    }
    /** 纸面最小宽度（px）：15px 正文下约 32 字/行。 */
    const PAPER_MIN = 480
    /** 规划态（本章还没有正文、段落板是卡片形态）的纸面下限：占位提示 + 题目还能看全就行。 */
    const PAPER_PLAN_MIN = 320
    /** 编辑区左右内边距（.wd-editor 的 padding-left + padding-right）。 */
    const CENTER_PAD = 28

    /** 自动压窄后的实际宽度（0 = 用偏好宽度）。只活在这一屏，不写偏好。 */
    let paneFit = { left: 0, right: 0 }
    /** 段落板是否因宽度不足降级成了正文上方的段落条（只活在这一屏）。 */
    let sbBarFit = false

    let budgetKey = ''
    let budgetAuto = { left: false, right: false }

    function clampPaneWidth(side, w) {
      const lim = PANE_LIMITS[side]
      const n = Math.round(Number(w) || lim.def)
      return Math.max(lim.min, Math.min(lim.max, n))
    }

    /** 用户偏好里的面板宽度（clamp 后）。 */
    function paneWidth(side) {
      return clampPaneWidth(side, side === 'left' ? S.ui.outlineWidth : S.ui.rightWidth)
    }

    /** 这一屏实际生效的面板宽度：偏好宽度与自动压窄值取较小者。渲染处一律用这个。 */
    function paneWidthPx(side) {
      const pref = paneWidth(side)
      return paneFit[side] > 0 ? Math.min(pref, paneFit[side]) : pref
    }

    function setPaneWidth(side, w) {
      if (side === 'left') S.ui.outlineWidth = w
      else S.ui.rightWidth = w
      // 手动拖过这一栏：这次拖动的结果优先，不再被自动压窄值压回去
      paneFit[side] = 0
    }

    function paneSelector(side) {
      if (side === 'left') return '.wd-outline'
      return S.ui.dockNote ? '.wd-peek-dock' : '.wd-materials'
    }

    function commitPaneWidth(side) {
      if (side === 'left') panePrefs.outlineWidth = S.ui.outlineWidth
      else panePrefs.rightWidth = S.ui.rightWidth
      saveUiPrefs()
    }

    /** 用户手动开关了某一栏：之后的「自动恢复」不再覆盖这个手动决定。 */
    function notePaneToggled(side) {
      budgetAuto[side] = false
    }

    /** 换了项目 / 重新读了偏好：下一次按当前几何重新判定。 */
    function resetPaneBudget() {
      budgetKey = ''
      budgetAuto = { left: false, right: false }
      paneFit = { left: 0, right: 0 }
      sbBarFit = false
    }

    /** 段落板这一屏占用的横向空间：0 = 不占宽（收起，或已降级为段落条）。 */
    function sbBudgetWidth() {
      if (!S.transient.sbPaneOpen || sbBarFit) return 0
      return sbPaneTotal()
    }

    /** 纸面下限：写正文时 480；还没写正文的规划态（卡片形态）降到 320，让段落板占主位。 */
    function paperFloor() {
      if (!S.transient.sbPaneOpen) return PAPER_MIN
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      const ch = hit && hit.node
      return ch && sbFormOf(ch) === 'cards' ? PAPER_PLAN_MIN : PAPER_MIN
    }

    /**
     * 求这一屏的布局：从「损失最小」的形态开始试，第一个放得下纸面的就是答案。
     * 形态顺序：原样（必要时压窄两侧栏）→ 段落板降级段落条 → 收材料栏 → 收大纲栏。
     * 返回 { left, right, fitL, fitR, sbBar }；fitL / fitR 为 0 表示用偏好宽度。
     */
    function solveWidthBudget(W, wantLeft, wantRight) {
      const floor = paperFloor()
      const sbRaw = S.transient.sbPaneOpen ? sbPaneTotal() : 0
      const prefL = paneWidth('left')
      const prefR = paneWidth('right')

      const shapes = [{ left: wantLeft, right: wantRight, sbBar: false, sbw: sbRaw }]
      if (sbRaw > 0) shapes.push({ left: wantLeft, right: wantRight, sbBar: true, sbw: 0 })
      if (wantRight) shapes.push({ left: wantLeft, right: false, sbBar: sbRaw > 0, sbw: sbRaw > 0 ? 0 : sbRaw })
      if (wantLeft) shapes.push({ left: false, right: false, sbBar: sbRaw > 0, sbw: sbRaw > 0 ? 0 : sbRaw })

      for (const sh of shapes) {
        let lw = sh.left ? prefL : 0
        let rw = sh.right ? prefR : 0
        // 超出的宽度：先从材料栏减（下限 fit），再减大纲栏
        let over = lw + rw + sh.sbw + CENTER_PAD + floor - W
        if (over <= 0) return { left: sh.left, right: sh.right, fitL: 0, fitR: 0, sbBar: sh.sbBar }
        if (sh.right) { const cut = Math.min(over, rw - PANE_LIMITS.right.fit); rw -= cut; over -= cut }
        if (over > 0 && sh.left) { const cut = Math.min(over, lw - PANE_LIMITS.left.fit); lw -= cut; over -= cut }
        if (over <= 0) {
          return {
            left: sh.left, right: sh.right, sbBar: sh.sbBar,
            fitL: sh.left && lw < prefL ? lw : 0,
            fitR: sh.right && rw < prefR ? rw : 0,
          }
        }
      }
      // 实在放不下（极窄窗口）：两侧栏都收，段落板能降级就降级
      return { left: false, right: false, fitL: 0, fitR: 0, sbBar: sbRaw > 0 }
    }

    /**
     * 纸面预算判定。返回是否改动了布局（调用方据此重绘）。
     */
    function applyWidthBudget() {
      if (!rootEl || disposed || !S.data.project || S.ui.mode !== 'write') { budgetKey = ''; return false }
      const W = rootEl.clientWidth || 0
      if (!W) return false
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      const sbForm = S.transient.sbPaneOpen && hit && hit.node ? sbFormOf(hit.node) : ''
      const key = [W, S.ui.outlineWidth, S.ui.rightWidth, S.transient.sbPaneOpen ? 1 : 0, sbForm, S.ui.focusMode ? 1 : 0, S.ui.selectedChapterId || ''].join('|')
      if (key === budgetKey) return false
      budgetKey = key
      if (S.ui.focusMode) return false

      // 之前因预算自动收起的栏：这次按「用户偏好」去求解（放得下就自动恢复）
      const wantLeft = budgetAuto.left ? panePrefs.left : S.ui.leftOpen
      const wantRight = budgetAuto.right ? panePrefs.right : S.ui.rightOpen
      const solved = solveWidthBudget(W, wantLeft, wantRight)

      let changed = false
      if (solved.left !== S.ui.leftOpen) { S.ui.leftOpen = solved.left; changed = true }
      if (solved.right !== S.ui.rightOpen) { S.ui.rightOpen = solved.right; changed = true }
      if (paneFit.left !== solved.fitL || paneFit.right !== solved.fitR) { paneFit = { left: solved.fitL, right: solved.fitR }; changed = true }
      if (sbBarFit !== solved.sbBar) { sbBarFit = solved.sbBar; changed = true }
      if (rootEl) {
        if (sbBarFit) rootEl.setAttribute('data-sb-bar', '1')
        else rootEl.removeAttribute('data-sb-bar')
      }
      budgetAuto.left = wantLeft && !solved.left
      budgetAuto.right = wantRight && !solved.right
      return changed
    }

    /** 可拖拽分隔条：拖动调整某一栏宽度，双击恢复默认。 */
    function renderPaneSplitter(side) {
      const lim = PANE_LIMITS[side]
      const name = side === 'left' ? '大纲栏' : '右栏'
      return h('div', {
        class: 'wd-split', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': `拖动调整${name}宽度`,
        title: `拖动调整${name}宽度（${lim.min}–${lim.max}px）；双击恢复默认 ${lim.def}px`,
        onPointerdown: e => startPaneResize(e, side),
        onDblclick: () => {
          setPaneWidth(side, lim.def)
          const pane = rootEl && rootEl.querySelector(paneSelector(side))
          if (pane) pane.style.width = lim.def + 'px'
          commitPaneWidth(side)
          if (applyWidthBudget()) render()
        },
      })
    }

    function startPaneResize(e, side) {
      if (!e || (e.button !== undefined && e.button !== 0)) return
      e.preventDefault()
      const ws = rootEl && rootEl.querySelector('.wd-ws')
      const pane = rootEl && rootEl.querySelector(paneSelector(side))
      if (!ws || !pane) return
      const lim = PANE_LIMITS[side]
      const rect = ws.getBoundingClientRect()
      const other = side === 'left' ? (S.ui.rightOpen ? paneWidthPx('right') : 0) : (S.ui.leftOpen ? paneWidthPx('left') : 0)
      const sb = sbBudgetWidth()
      // 拖动中不让纸面被挤到最小宽度以下：上限同时受「面板上限」与「纸面预算」约束
      const maxByBudget = Math.round(rect.width - other - sb - paperFloor() - CENTER_PAD)
      const max = Math.max(lim.min, Math.min(lim.max, maxByBudget))
      try { if (e.currentTarget && e.currentTarget.setPointerCapture && e.pointerId !== undefined) e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
      document.body.classList.add('wd-col-resizing')
      const onMove = ev => {
        const raw = side === 'left' ? ev.clientX - rect.left : rect.right - ev.clientX
        const w = Math.round(Math.max(lim.min, Math.min(max, raw)))
        setPaneWidth(side, w)
        pane.style.width = w + 'px'
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        document.body.classList.remove('wd-col-resizing')
        commitPaneWidth(side)
        budgetKey = ''
        if (applyWidthBudget()) render()
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }

    /* ───────────────────────── 选中文字浮动工具条 ───────────────────────── */

    /**
     * 在正文里选中 ≥2 个字，工具条就出现在选区上方：润色 / 修订… / 引用。
     * 「修订」不再要求先去别处填「AI 指示」——点它就地在工具条里输入修改要求（Enter 提交、Esc 返回）。
     * 工具条挂在 document.body 上，位置用镜像测量（caretCoords）跟随选区；滚动 / 缩放时重新定位。
     */
    let selBarEl = null
    let selBarOff = null
    /** 用户按 Esc 明确收起过的那一段选区：选区不变就不再弹出来，换一段选区才会重新出现。 */
    let selBarDismissed = ''

    function selKeyOf(sel) {
      return `${sel.chapterId}:${sel.start}:${sel.end}:${sel.text.length}`
    }

    function closeSelToolbar() {
      if (selBarOff) { selBarOff(); selBarOff = null }
      if (selBarEl) { selBarEl.remove(); selBarEl = null }
    }

    function selToolbarOk() {
      const sel = S.transient.sel
      return !!(sel && sel.chapterId === S.ui.selectedChapterId && sel.text && sel.text.trim().length >= 2)
        && !(S.transient.preview && S.transient.preview.streaming)
        && !(S.transient.run && S.transient.run.running)
    }

    /** 选区变化 / 分区重绘之后调用：满足条件就显示（或就地重定位）工具条，否则收起。 */
    function updateReviseBtn() {
      if (!rootEl || disposed || !selToolbarOk()) { closeSelToolbar(); return }
      const sel = S.transient.sel
      const key = selKeyOf(sel)
      if (selBarDismissed === key) { closeSelToolbar(); return }
      if (selBarEl && selBarEl.dataset.sel === key) { positionSelToolbar(); return }
      buildSelToolbar(sel, 'idle')
    }

    /** 没有填写修改要求时由 reviseSelection 调用：直接就地弹出输入框，而不是提示去填一个看不见的框。 */
    function openRevisePrompt(sel) {
      if (!sel || !selToolbarOk()) return
      selBarDismissed = ''
      buildSelToolbar(sel, 'prompt')
    }

    function buildSelToolbar(sel, mode) {
      closeSelToolbar()
      const ta = rootEl && rootEl.querySelector('.wd-draft')
      const keepSel = e => e.preventDefault()   // 按钮不抢走正文的焦点与选区
      const bar = h('div', {
        class: 'wd-selbar' + (mode === 'prompt' ? ' prompt' : ''),
        role: 'toolbar', 'aria-label': '对选中文字的操作',
        dataset: { sel: selKeyOf(sel), mode },
      })
      if (mode === 'prompt') {
        const input = h('input', {
          class: 'wd-input wd-selbar-input', type: 'text',
          placeholder: '怎么改？例如：更简洁、改为学术语气、补充例证',
          'aria-label': '修改要求',
        })
        const submit = () => {
          const instruction = input.value.trim()
          if (!instruction) { input.focus(); return }
          closeSelToolbar()
          reviseSelection('revise', { sel, instruction })
        }
        input.addEventListener('keydown', e => {
          if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); submit() }
          else if (e.key === 'Escape') {
            e.preventDefault(); e.stopPropagation()
            buildSelToolbar(sel, 'idle')
            // 退回按钮态后把焦点交给第一个按钮，键盘用户可以继续操作
            try { const b = selBarEl && selBarEl.querySelector('button'); if (b) b.focus() } catch { /* ignore */ }
          }
        })
        bar.appendChild(ic('pen', 13))
        bar.appendChild(input)
        bar.appendChild(h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button', onClick: submit }, '改写'))
        bar.appendChild(h('button', { class: 'wd-btn wd-btn-sm', type: 'button', onClick: () => buildSelToolbar(sel, 'idle') }, '取消'))
        setTimeout(() => { try { input.focus() } catch { /* ignore */ } }, 0)
      } else {
        bar.appendChild(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', title: '只做润色，不改变原意（不需要填写要求）',
          onMousedown: keepSel,
          onClick: () => { closeSelToolbar(); reviseSelection('polish', { sel }) },
        }, ic('spark', 13), '润色'))
        bar.appendChild(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', title: '告诉 AI 怎么改这一段',
          onMousedown: keepSel,
          onClick: () => buildSelToolbar(sel, 'prompt'),
        }, ic('pen', 13), '修订…'))
        bar.appendChild(h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button', title: '在选区末尾插入文献引用（不改动选中的文字）',
          onMousedown: keepSel,
          onClick: () => {
            closeSelToolbar()
            if (ta) { try { ta.focus(); ta.setSelectionRange(sel.end, sel.end) } catch { /* ignore */ } }
            openCitePickerAtCaret()
          },
        }, ic('link', 13), '引用'))
        bar.appendChild(h('span', { class: 'wd-selbar-count' }, `${sel.text.length} 字`))
      }
      document.body.appendChild(bar)
      selBarEl = bar
      const reposition = () => positionSelToolbar()
      const outside = e => { if (!bar.contains(e.target) && e.target !== ta) closeSelToolbar() }
      // Esc 收起工具条，并把焦点与选区还给正文。挂在冒泡阶段：输入框里的 Esc 先由输入框处理（退回按钮态），
      // 不会把整条工具条关掉；焦点在别处（正文、按钮）时按 Esc 才会整体收起。
      const onEsc = e => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        // 记下这段选区：还原选区会再触发一次 selectionchange，不能让工具条借机重新弹出来
        selBarDismissed = selKeyOf(sel)
        closeSelToolbar()
        try { if (ta) { ta.focus(); ta.setSelectionRange(sel.start, sel.end) } } catch { /* ignore */ }
      }
      window.addEventListener('scroll', reposition, true)
      window.addEventListener('resize', reposition)
      document.addEventListener('mousedown', outside, true)
      document.addEventListener('keydown', onEsc)
      selBarOff = () => {
        window.removeEventListener('scroll', reposition, true)
        window.removeEventListener('resize', reposition)
        document.removeEventListener('mousedown', outside, true)
        document.removeEventListener('keydown', onEsc)
      }
      positionSelToolbar()
    }

    function positionSelToolbar() {
      const bar = selBarEl
      const sel = S.transient.sel
      const ta = rootEl && rootEl.querySelector('.wd-draft')
      if (!bar || !sel || !ta) { closeSelToolbar(); return }
      const rect = ta.getBoundingClientRect()
      const c = caretCoords(ta, sel.start)
      const bw = bar.offsetWidth || 200
      const bh = bar.offsetHeight || 32
      const lineTop = rect.top + c.top - ta.scrollTop
      let top = lineTop - bh - 8
      if (top < 8) top = lineTop + c.height + 8
      const left = Math.max(8, Math.min(rect.left + c.left - ta.scrollLeft, window.innerWidth - bw - 8))
      bar.style.left = `${Math.round(left)}px`
      bar.style.top = `${Math.round(top)}px`
      // 选区已滚出正文可视区时隐藏，避免工具条悬在半空
      bar.style.visibility = lineTop > rect.top - 4 && lineTop < rect.bottom + 4 ? 'visible' : 'hidden'
    }

    /* ───────────────────────── 章节头 ✦ AI 浮层 ───────────────────────── */

    /**
     * AI 辅助从「写作设定」面板里搬出来，收进章节头的一个 ✦ AI 浮层：
     * 模型 + 补充要求 + 生成初稿 / 续写，三样东西在一个小面板里，点完即收。
     * 「写作设定」只留写作要求与目标字数；选中文字的润色 / 修订在浮动工具条里（见 19j）。
     */
    let aiPopEl = null
    let aiPopOff = null

    function closeAiPopover() {
      if (aiPopOff) { aiPopOff(); aiPopOff = null }
      if (aiPopEl) { aiPopEl.remove(); aiPopEl = null }
    }

    function toggleAiPopover(anchor, chapter) {
      if (aiPopEl) { closeAiPopover(); return }
      closeMenus()
      const busy = !!(S.transient.preview && S.transient.preview.streaming) || !!(S.transient.run && S.transient.run.running)
      const hasDraft = !!String(chapter.draft || '').trim()
      const input = h('input', {
        class: 'wd-input wd-ai-instruction', type: 'text',
        value: S.transient.aiInstruction || '',
        placeholder: '补充要求（可选）：例如 语气克制、举例用中国语境',
        'aria-label': 'AI 补充要求',
      })
      input.addEventListener('input', () => { S.transient.aiInstruction = input.value })
      const run = mode => {
        const instruction = input.value
        closeAiPopover()
        startGenerate(chapter.id, { mode, instruction })
      }
      input.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeAiPopover(); try { anchor.focus() } catch { /* ignore */ } }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!busy && S.ui.model) run('draft') }
      })
      const pop = h('div', { class: 'wd-aipop', role: 'dialog', 'aria-label': 'AI 辅助' },
        h('div', { class: 'wd-aipop-row' },
          h('span', { class: 'wd-aipop-label' }, '模型'),
          buildModelSelect(),
        ),
        input,
        h('div', { class: 'wd-aipop-actions' },
          h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary', type: 'button',
            disabled: !S.ui.model || busy,
            title: '按写作要求与关联材料生成本节初稿（会替换现有正文）',
            onClick: () => run('draft'),
          }, ic('spark', 13), '生成初稿'),
          h('button', {
            class: 'wd-btn wd-btn-sm', type: 'button',
            disabled: !S.ui.model || busy || !hasDraft,
            title: hasDraft ? '以正文结尾为上下文继续往下写' : '正文为空时不能续写，请先生成初稿或自己写一段',
            onClick: () => run('continue'),
          }, ic('plus', 13), '续写'),
        ),
        h('div', { class: 'wd-aipop-hint' }, S.ui.model ? '选中正文里的文字，可直接润色或按要求修订。' : '还没有选择模型，先在上面挑一个。'),
      )
      document.body.appendChild(pop)
      aiPopEl = pop
      const r = anchor.getBoundingClientRect()
      const pw = pop.offsetWidth || 320
      const ph = pop.offsetHeight || 160
      let top = r.bottom + 6
      if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6)
      const left = Math.max(8, Math.min(Math.round(r.right - pw), window.innerWidth - pw - 8))
      pop.style.top = `${Math.round(top)}px`
      pop.style.left = `${Math.round(left)}px`
      anchor.setAttribute('aria-haspopup', 'dialog')
      anchor.setAttribute('aria-expanded', 'true')
      const off = e => { if (!pop.contains(e.target) && !anchor.contains(e.target)) closeAiPopover() }
      // Esc 关闭并把焦点还给 ✦ AI 按钮。挂在冒泡阶段：输入框自己的 Esc 处理优先（stopPropagation），不会重复触发。
      const onEsc = e => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        closeAiPopover()
        try { anchor.focus() } catch { /* ignore */ }
      }
      document.addEventListener('keydown', onEsc)
      setTimeout(() => {
        document.addEventListener('mousedown', off)
        try { input.focus(); input.select() } catch { /* ignore */ }
      }, 0)
      aiPopOff = () => {
        document.removeEventListener('mousedown', off)
        document.removeEventListener('keydown', onEsc)
        try { anchor.removeAttribute('aria-haspopup'); anchor.removeAttribute('aria-expanded') } catch { /* ignore */ }
      }
    }

    /* ───────────────────────── 纸面镜像层：引用胶囊 + 段落槽 ───────────────────────── */

    /**
     * textarea 不能画背景块，所以在纸面里垫一层与正文逐字对齐的「镜像层」：
     *   - 引用胶囊：把 [[cite:KEY]] 渲染成浅蓝圆角块（不改 textarea 的 value，保存 / 导出 / 引用校验逻辑全部不变）；
     *   - 段落槽：每个正文段落一个 8px 标记，垂直位置取段落首行；颜色 = 对应段落卡的状态；
     *     没归属卡片的段落是空心灰点，点一下就地「设为新卡 / 并入第 N 卡 / 解除对应」；
     *   - 段落高亮：从段落轨跳到正文时，对应段高亮 1.5s。
     * 镜像层与正文共用同一套字体 / 行高 / 内边距，宽度取 textarea 的 clientWidth（避开滚动条），滚动时同步 scrollTop。
     */
    const CITE_RE = /\[\[cite:[^\[\]\n]*\]\]/g

    function appendWithCites(parent, text) {
      CITE_RE.lastIndex = 0
      let last = 0
      let m
      while ((m = CITE_RE.exec(text))) {
        if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)))
        parent.appendChild(h('span', { class: 'wd-bd-cite' }, m[0]))
        last = m.index + m[0].length
      }
      if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)))
    }

    /** 段落 → 卡片（一张卡可对应多段；一段只归属第一张命中的卡）。 */
    function paragraphCardMap(chapter, paras) {
      const map = new Map()
      storyboardOf(chapter).forEach((card, ci) => {
        for (const a of cardAnchors(card)) {
          const r = resolveAnchor(paras, a)
          if (r && r.ok && !map.has(r.idx)) map.set(r.idx, { card, ci })
        }
      })
      return map
    }

    function buildPaperMirror(chapter) {
      const text = String(chapter.draft || '')
      const paras = draftParagraphs(chapter)
      const flow = h('div', { class: 'wd-bd-flow', 'aria-hidden': 'true' })
      let pos = 0
      paras.forEach((p, idx) => {
        if (p.start > pos) flow.appendChild(document.createTextNode(text.slice(pos, p.start)))
        const span = h('span', { class: 'wd-bd-para', dataset: { para: String(idx) } })
        appendWithCites(span, p.text)
        flow.appendChild(span)
        pos = p.end
      })
      if (pos < text.length) flow.appendChild(document.createTextNode(text.slice(pos)))
      return { flow, paras }
    }

    /** 段落槽标记的菜单：设为新卡 / 并入已有卡 / 解除对应（取代原来的「对照正文」弹窗）。 */
    function openGutterMenu(anchor, chapter, idx) {
      const paras = draftParagraphs(chapter)
      const p = paras[idx]
      if (!p) return
      const cards = storyboardOf(chapter)
      const bound = paragraphCardMap(chapter, paras).get(idx)
      const items = [{
        label: '设为新段落卡', icon: 'plus', hint: `第 ${idx + 1} 段`,
        onClick: () => addStoryboardCard(chapter.id, { paraIdx: idx }),
      }]
      cards.forEach((c, ci) => {
        if (bound && bound.card === c) return
        items.push({
          label: `并入第 ${ci + 1} 张卡`, icon: 'note',
          hint: (String(c.claim || '').trim() || '（还没写主旨）').slice(0, 14),
          onClick: () => {
            const list = ensureCardAnchors(c)
            if (list.some(a => { const r = resolveAnchor(paras, a); return r && r.ok && r.idx === idx })) { toast('这张卡已经对应这一段了'); return }
            list.push(makeAnchor(p, idx))
            scheduleSave()
            refreshStoryboardPane()
            toast(`已并入第 ${ci + 1} 张段落卡`)
          },
        })
      })
      if (bound) {
        items.push({ divider: true }, {
          label: '解除这一段的对应', icon: 'close', hint: `第 ${bound.ci + 1} 张卡`,
          onClick: () => {
            bound.card.anchors = cardAnchors(bound.card).filter(a => { const r = resolveAnchor(paras, a); return !(r && r.ok && r.idx === idx) })
            scheduleSave()
            refreshStoryboardPane()
            toast('已解除这一段的对应')
          },
        })
      }
      openMenu(anchor, items, 'left')
    }

    function renderGutterMarkers(mirror, chapter, paras) {
      const map = paragraphCardMap(chapter, paras)
      const lh = parseFloat(getComputedStyle(mirror).lineHeight) || 28
      const dy = Math.max(0, Math.round((lh - 11) / 2))
      paras.forEach((p, idx) => {
        const span = mirror.querySelector(`[data-para="${idx}"]`)
        if (!span) return
        const hit = map.get(idx)
        const claim = hit ? (String(hit.card.claim || '').trim() || '（还没写主旨）') : ''
        mirror.appendChild(h('button', {
          class: 'wd-gutter-dot' + (hit ? ' on' : '') + (hit && hit.card.done ? ' done' : ''),
          type: 'button',
          style: { top: `${span.offsetTop + dy}px` },
          title: hit ? `第 ${hit.ci + 1} 张段落卡：${claim}（点击改归属）` : `第 ${idx + 1} 段还没归属段落卡：点击设为新卡或并入已有卡`,
          'aria-label': hit ? `第 ${idx + 1} 段，归属第 ${hit.ci + 1} 张段落卡` : `第 ${idx + 1} 段，未归属段落卡`,
          onMousedown: e => e.preventDefault(),
          onClick: e => openGutterMenu(e.currentTarget, chapter, idx),
        }))
      })
    }

    /** 重建镜像层（文本、引用胶囊、段落槽标记）；不改动 textarea 本身。 */
    function refreshPaperMirror() {
      const mirror = rootEl && rootEl.querySelector('.wd-paper-mirror')
      const ta = rootEl && rootEl.querySelector('.wd-draft')
      const node = selectedChapterNode()
      if (!mirror || !ta || !node) return
      const { flow, paras } = buildPaperMirror(node)
      mirror.innerHTML = ''
      mirror.appendChild(flow)
      mirror.style.width = `${ta.clientWidth}px`
      renderGutterMarkers(mirror, node, paras)
      mirror.scrollTop = ta.scrollTop
    }

    let mirrorTimer = null

    /** 输入时防抖重建（120ms）：镜像层只是装饰，稍晚一点不影响输入与输入法组合。 */
    function scheduleMirrorRefresh() {
      if (mirrorTimer) clearTimeout(mirrorTimer)
      mirrorTimer = setTimeout(() => { mirrorTimer = null; refreshPaperMirror() }, 120)
    }

    /** 从段落轨 / 段落卡跳到正文某段时高亮 1.5s。 */
    let mirrorHlTimer = null

    function highlightDraftParagraph(chapter, idx) {
      const mirror = rootEl && rootEl.querySelector('.wd-paper-mirror')
      if (!mirror) return
      mirror.querySelectorAll('.wd-bd-para.hl').forEach(el => el.classList.remove('hl'))
      const span = mirror.querySelector(`[data-para="${idx}"]`)
      if (!span) return
      span.classList.add('hl')
      if (mirrorHlTimer) clearTimeout(mirrorHlTimer)
      mirrorHlTimer = setTimeout(() => { try { span.classList.remove('hl') } catch { /* ignore */ } }, 1500)
    }

    /** 镜像层里某段的首行偏移（用于精确滚动）；没有镜像层时返回 null。 */
    function mirrorParagraphTop(idx) {
      const mirror = rootEl && rootEl.querySelector('.wd-paper-mirror')
      const span = mirror && mirror.querySelector(`[data-para="${idx}"]`)
      return span ? span.offsetTop : null
    }

/* ───────────────────────── 「挑选笔记」面板（Zotero 批注 / 文件段落） ───────────────────────── */

    /*
     * 挑选漏斗：来源（Zotero 文献 | 资料库文件）→ 范围（一篇文献 / 一份文件）→ 筛（颜色 / 类型 / 关键词 / 隐藏已导入）→ 采（整组或单条勾选，采纳时打主题）。
     * 候选只索引、不落盘；采纳时由服务端按 key 重新抓取 / 重新切块再入库，所以这里不需要把正文传回去。
     * 面板状态放在 S.transient.notePicker，关闭即清空；重绘统一走 pickerPaint。
     */

    /** 能切成候选段落的文件类型（与服务端 src/file-sources.js 的 FILE_NOTE_KINDS 对应）。 */
    const PICKER_FILE_KINDS = ['docx', 'markdown', 'txt']

    let pickerPaint = null

    function pickerChunkableFiles() {
      return (S.data.files || []).filter(f => f && PICKER_FILE_KINDS.includes(f.kind))
    }

    function pickerImported(c) {
      return !!(c && (c.noteId || c.adopted))
    }

    /** 类型 + 关键词（不含颜色、不含「隐藏已导入」）：色块计数与空态文案都按它算。 */
    function pickerMatchesText(st, c) {
      if (st.type !== 'all' && c.annotationType !== st.type) return false
      const q = String(st.q || '').trim().toLowerCase()
      if (q && !`${c.content || ''} ${c.itemTitle || ''} ${c.title || ''} ${c.heading || ''}`.toLowerCase().includes(q)) return false
      return true
    }

    /** 只应用「非颜色」的筛选：颜色色块上的计数要按它算，否则勾掉一个颜色其余色块就全变 0。 */
    function pickerBase(st) {
      return (st.candidates || []).filter(c => !(st.hideImported && pickerImported(c)) && pickerMatchesText(st, c))
    }

    function pickerVisible(st) {
      const base = pickerBase(st)
      if (!st.colors.size) return base
      return base.filter(c => st.colors.has(c.color || ''))
    }

    /** 候选按颜色分组（颜色无固定含义，只做色块分组）；组内按文献、页码（文件按段序）排序，组按条数从多到少。 */
    function pickerGroups(st) {
      const byColor = new Map()
      for (const c of pickerVisible(st)) {
        const key = c.color || ''
        if (!byColor.has(key)) byColor.set(key, [])
        byColor.get(key).push(c)
      }
      const groups = [...byColor].map(([color, items]) => {
        items.sort((a, b) => String(a.itemTitle || '').localeCompare(String(b.itemTitle || ''), 'zh')
          || ((Number(a.page) || 0) - (Number(b.page) || 0))
          || ((Number(a.blockIndex) || 0) - (Number(b.blockIndex) || 0))
          || String(a.key).localeCompare(String(b.key), 'zh', { numeric: true }))
        return { color, items }
      })
      groups.sort((a, b) => b.items.length - a.items.length || String(a.color).localeCompare(String(b.color)))
      return groups
    }

    function pickerColorCounts(st) {
      const counts = new Map()
      for (const c of pickerBase(st)) {
        const key = c.color || ''
        counts.set(key, (counts.get(key) || 0) + 1)
      }
      return [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
    }

    /** 在面板里切换来源：清空候选与勾选，再按新来源重新取。 */
    function switchPickerSource(st, src) {
      if (!st || st.source === src) return
      st.source = src
      st.candidates = []
      st.items = []
      st.fileInfo = null
      st.truncated = false
      st.fetchedAt = ''
      st.sel = new Set()
      st.colors = new Set()
      st.type = 'all'
      st.q = ''
      st.error = ''
      st.focusKey = null
      if (src === 'file') {
        if (!st.files || !st.files.length) st.files = pickerChunkableFiles()
        if (!st.fileId || !st.files.some(f => f.id === st.fileId)) st.fileId = st.files[0] ? st.files[0].id : ''
      } else {
        st.scope = ''
      }
      fetchPickerCandidates()
    }

    async function fetchPickerCandidates() {
      const st = S.transient.notePicker
      if (!st || !S.data.project) return
      st.loading = true
      st.error = ''
      if (pickerPaint) pickerPaint()
      const pid = S.data.project.id
      try {
        if (st.source === 'file') {
          if (!st.fileId) {
            st.candidates = []
            st.items = []
            st.fileInfo = null
            st.truncated = false
            st.fetchedAt = ''
            st.sel = new Set()
            st.focusKey = null
            return
          }
          const r = await api(`/projects/${pid}/notes/file-candidates`, { method: 'POST', body: { fileId: st.fileId } })
          if (S.transient.notePicker !== st) return
          // 颜色统一成小写：色块筛选与分组都按小写比
          st.candidates = (Array.isArray(r.candidates) ? r.candidates : []).map(c => ({ ...c, color: String(c.color || '').trim().toLowerCase() }))
          st.items = []
          st.fileInfo = r.file || null
          st.truncated = r.truncated === true
          st.fetchedAt = r.fetchedAt || ''
        } else {
          const r = await api(`/projects/${pid}/notes/zotero-candidates`, {
            method: 'POST',
            body: { itemKeys: st.scope ? [st.scope] : [] },
          })
          if (S.transient.notePicker !== st) return
          st.candidates = (Array.isArray(r.candidates) ? r.candidates : []).map(c => ({ ...c, color: String(c.color || '').trim().toLowerCase() }))
          st.items = Array.isArray(r.items) ? r.items : []
          // 只有全量抓取才知道每篇文献有多少批注：范围下拉要一直能回到别的文献
          if (!st.scope) st.allItems = st.items
          st.fetchedAt = r.fetchedAt || ''
        }
        const alive = new Set(st.candidates.filter(c => !pickerImported(c)).map(c => c.key))
        st.sel = new Set([...st.sel].filter(k => alive.has(k)))
        if (!st.candidates.some(c => c.key === st.focusKey)) st.focusKey = null
      } catch (e) {
        st.error = (st.source === 'file' ? '读取文件失败：' : '抓取 Zotero 批注失败：') + (e && e.message ? e.message : String(e))
      } finally {
        st.loading = false
        if (pickerPaint) pickerPaint()
      }
    }

    async function adoptPicked() {
      const st = S.transient.notePicker
      if (!st || !st.sel.size || st.adopting || !S.data.project) return
      st.adopting = true
      st.error = ''
      if (pickerPaint) pickerPaint()
      const pid = S.data.project.id
      const keys = [...st.sel]
      const isFile = st.source === 'file'
      try {
        const r = isFile
          ? await api(`/projects/${pid}/notes/adopt-files`, { method: 'POST', body: { fileId: st.fileId, keys, topics: [...st.topics] } })
          : await api(`/projects/${pid}/notes/adopt`, { method: 'POST', body: { keys, topics: [...st.topics] } })
        if (S.transient.notePicker !== st) return
        const picked = new Set(keys)
        for (const c of st.candidates) if (picked.has(c.key)) c.adopted = true
        st.sel = new Set()
        try {
          S.data.notes = (await api(`/projects/${pid}/notes?summary=1`)).notes || S.data.notes
        } catch { /* 列表刷新失败不影响已入库的结果 */ }
        S.cache.noteFull = {}
        refreshChapterView()
        const parts = [`已采纳 ${r.added} 条笔记`]
        if (r.skipped) parts.push(`跳过 ${r.skipped} 条（已在项目里）`)
        if (r.ignored) parts.push(isFile ? `${r.ignored} 条在文件里已找不到（文件可能改过）` : `${r.ignored} 条在 Zotero 里已找不到`)
        toast(parts.join('，'))
      } catch (e) {
        st.error = (isFile ? '采纳失败：' : '采纳失败：') + (e && e.message ? e.message : String(e))
      } finally {
        st.adopting = false
        if (pickerPaint) pickerPaint()
      }
    }

    function pickerToggle(st, key) {
      if (st.sel.has(key)) st.sel.delete(key)
      else st.sel.add(key)
    }

    /** 从面板空态直接回资料库整理现有笔记（按颜色分组列出）。 */
    function goOrganizeFromPicker() {
      closeModal()
      S.ui.libTab = 'notes'
      S.ui.noteView = 'list'
      S.ui.noteGroupBy = 'color'
      S.ui.noteCollapsed = {}
      S.ui.noteKindFilter = 'all'
      S.ui.noteColorFilter = ''
      if (S.ui.mode !== 'library') setMode('library')
      else render()
    }

    /**
     * 打开挑选面板。
     * opts 省略 = 从 Zotero 文献挑；opts { fileId } = 从这份文件挑（资料库·文件 tab 的「挑选笔记…」）。
     */
    function openZoteroPicker(opts) {
      if (!S.data.project) return
      const o = opts && typeof opts === 'object' && (opts.source === 'file' || opts.source === 'zotero' || typeof opts.fileId === 'string') ? opts : {}
      const files = pickerChunkableFiles()
      const wantFile = o.source === 'file' || typeof o.fileId === 'string'
      const fileId = wantFile && typeof o.fileId === 'string' && files.some(f => f.id === o.fileId)
        ? o.fileId
        : (wantFile && files[0] ? files[0].id : '')
      S.transient.notePicker = {
        source: wantFile ? 'file' : 'zotero', // 'zotero' | 'file'
        scope: '',              // Zotero：'' = 全部文献；否则某个条目 key
        fileId,                 // 文件来源：选中的文件 id
        fileInfo: null,         // 文件来源：{ id, name, kind, total }
        truncated: false,       // 文件来源：切出的段数被上限截断
        files,                  // 可切块的文件清单（资料库里的 docx / md / txt）
        candidates: [],
        items: [],              // 本次抓取涉及的条目（带批注数与错误）
        allItems: [],           // 全量抓取时记下每篇的批注数：范围下拉要一直能回到别的文献
        fetchedAt: '',
        loading: true,
        error: '',
        adopting: false,
        sel: new Set(),
        colors: new Set(),      // 颜色筛选（空 = 全部）
        type: 'all',            // all | highlight | note
        q: '',
        hideImported: true,
        topics: new Set(),      // 采纳时打上的主题
        focusKey: null,
      }
      const body = h('div', { class: 'wd-picker' })
      const footHost = h('div', { class: 'wd-picker-footwrap' })
      const paint = () => {
        const cur = S.transient.notePicker
        if (!cur) return
        // 重绘会换掉列表与输入框：先记住滚动位置与键盘焦点，重建后还回去（否则勾选一下就跳回顶部、键盘导航会断）
        const oldList = body.querySelector('.wd-picker-list')
        const keepTop = oldList ? oldList.scrollTop : 0
        const hadListFocus = !!(document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('wd-picker-list'))
        body.innerHTML = ''
        footHost.innerHTML = ''
        appendChildren(body, [buildPickerTop(cur), buildPickerBody(cur)])
        appendChildren(footHost, buildPickerFoot(cur))
        const newList = body.querySelector('.wd-picker-list')
        if (newList) {
          newList.scrollTop = keepTop
          if (hadListFocus) { try { newList.focus({ preventScroll: true }) } catch { /* ignore */ } }
        }
      }
      pickerPaint = paint
      paint()
      showModal({
        title: '挑选笔记导入项目',
        width: 1080,
        content: body,
        footer: footHost,
        onClose: () => { S.transient.notePicker = null; pickerPaint = null },
      })
      fetchPickerCandidates()
    }

    /* —— 顶部：来源 + 范围 + 筛选 —— */

    function buildPickerTop(st) {
      const isFile = st.source === 'file'
      const refs = S.data.refs || []
      let scopeSel
      if (isFile) {
        const files = st.files && st.files.length ? st.files : pickerChunkableFiles()
        if (files.length) {
          scopeSel = h('select', {
            class: 'wd-select',
            title: '选一份文件，把它的段落切成候选',
            onChange: () => { st.fileId = scopeSel.value; st.sel = new Set(); st.focusKey = null; fetchPickerCandidates() },
          }, files.map(f => h('option', { value: f.id }, `${f.name}${f.kind === 'docx' ? '（Word）' : f.kind === 'markdown' ? '（Markdown）' : '（文本）'}`)))
          scopeSel.value = st.fileId
        } else {
          scopeSel = h('span', { class: 'wd-faint' }, '项目资料里还没有 Word / Markdown 文件')
        }
      } else {
        const optionItems = st.allItems && st.allItems.length
          ? st.allItems
          : refs.map(r => ({ key: r.key, title: r.title || r.key, count: null, error: '' }))
        scopeSel = h('select', {
          class: 'wd-select',
          title: '只看某一篇文献的批注（默认全部）',
          onChange: () => { st.scope = scopeSel.value; st.sel = new Set(); st.focusKey = null; fetchPickerCandidates() },
        },
          h('option', { value: '' }, `全部文献（${refs.length}）`),
          optionItems.map(it =>
            h('option', { value: it.key }, `${it.title}${it.count === null ? '' : `（${it.count}）`}${it.error ? ' ⚠' : ''}`)),
        )
        scopeSel.value = st.scope
      }
      const typeSel = h('select', {
        class: 'wd-select wd-select-sm',
        title: '按类型筛选',
        onChange: () => { st.type = typeSel.value; paintPicker() },
      },
        h('option', { value: 'all' }, '全部类型'),
        isFile ? h('option', { value: 'highlight' }, '带重点标记') : h('option', { value: 'highlight' }, '高亮批注'),
        isFile ? h('option', { value: 'note' }, '普通段落') : h('option', { value: 'note' }, 'Zotero 笔记'),
      )
      typeSel.value = st.type
      const q = h('input', {
        class: 'wd-input',
        placeholder: isFile ? '筛选段落内容 / 小节…' : '筛选批注内容 / 文献…',
        value: st.q,
        style: { flex: '1', minWidth: '140px' },
      })
      q.addEventListener('input', () => {
        st.q = q.value
        const pos = q.selectionStart
        paintPicker()
        // 重绘会换掉输入框：把焦点与光标还回去
        const next = document.querySelector('.wd-picker [data-picker-q]')
        if (next) { try { next.focus({ preventScroll: true }); next.setSelectionRange(pos, pos) } catch { /* ignore */ } }
      })
      q.setAttribute('data-picker-q', '1')
      const hideCb = h('input', { type: 'checkbox', checked: st.hideImported, onChange: () => { st.hideImported = hideCb.checked; paintPicker() } })
      const counts = pickerColorCounts(st)
      const swatches = counts.map(([color, n]) => {
        const on = st.colors.has(color)
        return h('button', {
          class: 'wd-colorpick' + (on ? ' on' : ''),
          title: `${colorLabel(color)}：${n} 条（点击只看这个颜色，可多选）`,
          onClick: () => {
            if (on) st.colors.delete(color); else st.colors.add(color)
            paintPicker()
          },
        }, colorSwatch(color, 12), h('span', null, colorLabel(color)), h('span', { class: 'wd-colorpick-n' }, String(n)))
      })
      const failed = isFile ? [] : (st.items || []).filter(it => it.error)
      return h('div', { class: 'wd-picker-top' },
        h('div', { class: 'wd-picker-row' },
          h('span', { class: 'wd-picker-label' }, '来源'),
          h('div', { class: 'wd-seg', role: 'group', 'aria-label': '笔记来源' },
            h('button', { class: 'wd-seg-btn' + (!isFile ? ' on' : ''), role: 'tab', 'aria-selected': String(!isFile), title: '从 Zotero 文献的批注和笔记里挑', onClick: () => switchPickerSource(st, 'zotero') }, ic('book', 12), 'Zotero 文献'),
            h('button', { class: 'wd-seg-btn' + (isFile ? ' on' : ''), role: 'tab', 'aria-selected': String(isFile), title: '从资料库里的 Word / Markdown 文件切出段落来挑', onClick: () => switchPickerSource(st, 'file') }, ic('file', 12), '文件（Word / Markdown）'),
          ),
          h('span', { class: 'grow' }),
          st.fetchedAt ? h('span', { class: 'wd-faint' }, `${isFile ? '读取于' : '抓取于'} ${fmtTime(st.fetchedAt)}`) : null,
        ),
        h('div', { class: 'wd-picker-row' },
          h('span', { class: 'wd-picker-label' }, isFile ? '文件' : '范围'),
          scopeSel,
          h('button', { class: 'wd-btn wd-btn-sm', title: isFile ? '重新读取这份文件并切块' : '重新从 Zotero 抓取批注', disabled: st.loading, onClick: () => fetchPickerCandidates() }, ic('refresh', 12), st.loading ? (isFile ? '读取中…' : '抓取中…') : (isFile ? '重新读取' : '重新抓取')),
          isFile && st.fileInfo && st.truncated ? h('span', { class: 'wd-faint' }, `只切出了前 ${(st.candidates || []).length} 段（共 ${st.fileInfo.total} 段）`) : null,
        ),
        h('div', { class: 'wd-picker-row' },
          h('span', { class: 'wd-picker-label' }, '筛选'),
          typeSel,
          q,
          h('label', { class: 'wd-picker-check' }, hideCb, '隐藏已导入'),
        ),
        h('div', { class: 'wd-picker-row' },
          h('span', { class: 'wd-picker-label' }, '颜色'),
          swatches.length ? h('div', { class: 'wd-colorpicks' }, swatches) : h('span', { class: 'wd-faint' }, (st.candidates || []).length ? '当前筛选下没有可挑的颜色' : '没有可筛选的颜色'),
          st.colors.size ? h('button', { class: 'wd-linkbtn', onClick: () => { st.colors = new Set(); paintPicker() } }, '清除颜色筛选') : null,
        ),
        failed.length ? h('div', { class: 'wd-err-text' }, `${failed.length} 篇文献抓取失败：${failed.map(f => f.title).join('、')}`) : null,
      )
    }

    /* —— 主体：左候选列表 + 右预览 —— */

    function buildPickerBody(st) {
      const isFile = st.source === 'file'
      if (st.loading) return h('div', { class: 'wd-picker-empty' }, isFile ? '正在读取文件并切块…' : '正在从 Zotero 抓取批注…')
      if (st.error) return h('div', { class: 'wd-picker-empty' }, h('div', { class: 'wd-err-text' }, st.error), h('button', { class: 'wd-btn', style: { marginTop: '10px' }, onClick: () => fetchPickerCandidates() }, '重试'))
      const groups = pickerGroups(st)
      const visibleCount = groups.reduce((n, g) => n + g.items.length, 0)
      if (!visibleCount) {
        // 空态要按当前筛选（类型 / 关键词 / 颜色）算：否则「204 条都已导入」会在只筛出 18 条时误导人。
        const pool = st.candidates || []
        const matching = pool.filter(c => pickerMatchesText(st, c) && (!st.colors.size || st.colors.has(c.color || '')))
        const allImported = matching.length > 0 && matching.every(pickerImported)
        const msg = isFile
          ? !st.fileId
            ? '项目资料里还没有能切块的文件。\n先到「资料库 · 文件」上传 Word（.docx）或 Markdown 文件，再回来挑选。'
            : !pool.length
              ? '这份文件没有切出可挑选的段落（标题之外的正文可能是表格、代码块，或文件还没读出文本）。'
              : !matching.length
                ? '没有符合当前筛选条件的段落。'
                : allImported
                  ? `这 ${matching.length} 段都已经导入为笔记了。\n取消勾选「隐藏已导入」可以查看它们；或去资料库整理现有笔记。`
                  : '没有符合当前筛选条件的段落。'
          : !pool.length
            ? (st.scope ? '这篇文献在 Zotero 里没有可导入的批注或笔记。' : '项目的文献在 Zotero 里没有可导入的批注或笔记。')
            : !matching.length
              ? '没有符合当前筛选条件的批注。'
              : allImported
                ? `这 ${matching.length} 条批注都已经在项目里了。\n取消勾选「隐藏已导入」可以查看它们；或回资料库按颜色 / 主题整理现有笔记。`
                : '没有符合当前筛选条件的批注。'
        return h('div', { class: 'wd-picker-empty' },
          msg,
          allImported && st.hideImported
            ? h('div', null, h('button', { class: 'wd-btn wd-btn-sm', style: { marginTop: '10px' }, title: '回资料库按颜色分组查看现有笔记', onClick: goOrganizeFromPicker }, ic('book', 12), '去资料库按颜色整理'))
            : null,
        )
      }
      const list = h('div', { class: 'wd-picker-list wd-scroll', tabindex: '0' })
      list.addEventListener('keydown', e => pickerOnKey(e, st))
      for (const g of groups) {
        const ids = g.items.filter(c => !pickerImported(c)).map(c => c.key)
        const selectedN = ids.filter(k => st.sel.has(k)).length
        const cb = ids.length
          ? h('input', { type: 'checkbox', checked: selectedN === ids.length, title: '全选本组（已导入的不算）' })
          : null
        if (cb) {
          cb.indeterminate = selectedN > 0 && selectedN < ids.length
          cb.addEventListener('change', () => {
            for (const k of ids) { if (cb.checked) st.sel.add(k); else st.sel.delete(k) }
            paintPicker()
          })
        }
        list.appendChild(h('div', { class: 'wd-picker-group' },
          h('div', { class: 'wd-picker-grouphead' },
            cb,
            colorSwatch(g.color, 10),
            h('span', { class: 'wd-picker-groupname' }, colorLabel(g.color)),
            h('span', { class: 'wd-mat-count' }, String(g.items.length)),
            selectedN ? h('span', { class: 'wd-faint' }, `已选 ${selectedN}`) : null,
          ),
          g.items.map(c => pickerRow(st, c)),
        ))
      }
      return h('div', { class: 'wd-picker-body' }, list, buildPickerPreview(st))
    }

    function pickerSignalBadge(signal) {
      if (signal === 'highlight') return h('span', { class: 'wd-badge wd-badge-accent' }, '重点')
      if (signal === 'bold') return h('span', { class: 'wd-badge' }, '加粗')
      if (signal === 'quote') return h('span', { class: 'wd-badge' }, '引用')
      return null
    }

    function pickerRow(st, c) {
      const isFile = st.source === 'file'
      const selected = st.sel.has(c.key)
      const imported = pickerImported(c)
      const cb = h('input', { type: 'checkbox', checked: selected || imported, disabled: imported, title: imported ? '已经在项目里了' : '选择这条' })
      cb.addEventListener('click', e => e.stopPropagation())
      cb.addEventListener('change', () => { pickerToggle(st, c.key); paintPicker() })
      const where = isFile ? (c.heading || `第 ${c.blockIndex || '?'} 段`) : (c.itemTitle || c.itemKey)
      return h('div', {
        class: 'wd-pk-row' + (selected ? ' selected' : '') + (st.focusKey === c.key ? ' focus' : '') + (imported ? ' imported' : ''),
        dataset: { key: c.key },
        onClick: () => { st.focusKey = c.key; paintPicker() },
      },
        cb,
        h('div', { class: 'wd-pk-main' },
          h('div', { class: 'x' }, notePlainText(c.content).slice(0, 180) || '（没有文字）'),
          h('div', { class: 's' },
            colorSwatch(c.color, 9),
            h('span', { class: 'wd-pk-item', title: isFile ? `${c.fileName || ''}${c.heading ? ' · ' + c.heading : ''}` : c.itemTitle }, where),
            isFile
              ? [pickerSignalBadge(c.signal)]
              : [
                  c.page ? h('span', null, `p.${c.page}`) : null,
                  c.annotationType === 'note' ? h('span', { class: 'wd-badge' }, 'Zotero 笔记') : null,
                ],
            imported ? h('span', { class: 'wd-badge wd-badge-ok' }, '已导入') : null,
            c.truncated ? h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容' }, '内容异常') : null,
          ),
        ),
      )
    }

    function buildPickerPreview(st) {
      const isFile = st.source === 'file'
      const c = st.candidates.find(x => x.key === st.focusKey)
      if (!c || (st.hideImported && pickerImported(c))) {
        return h('div', { class: 'wd-picker-preview wd-scroll' },
          h('div', { class: 'wd-picker-empty' }, `点左侧任意一条查看全文。\n勾选后点右下角「采纳所选」把它们导入项目。`),
        )
      }
      const selected = st.sel.has(c.key)
      const imported = pickerImported(c)
      const meta = isFile
        ? [
            h('span', null, `文件：${c.fileName || ''}`),
            h('span', null, `小节：${c.heading || '—'}`),
            h('span', null, `类型：${c.signal === 'highlight' ? '带重点标记' : c.signal === 'bold' ? '整段加粗' : c.signal === 'quote' ? '引用' : '普通段落'}`),
            c.color ? h('span', null, `颜色：${colorLabel(c.color)}`) : null,
          ]
        : [
            h('span', null, `文献：${c.itemTitle || c.itemKey}`),
            h('span', null, `页码：${c.page ?? '—'}`),
            h('span', null, `颜色：${colorLabel(c.color)}`),
            h('span', null, `类型：${c.annotationType === 'note' ? 'Zotero 笔记' : '高亮批注'}`),
          ]
      return h('div', { class: 'wd-picker-preview' },
        h('div', { class: 'wd-pk-pv-head' },
          colorSwatch(c.color, 12),
          h('div', { class: 'wd-pk-pv-title' }, c.title || (isFile ? '段落' : '批注')),
        ),
        h('div', { class: 'wd-pk-pv-meta' }, meta),
        h('div', { class: 'wd-pk-pv-body wd-scroll' }, buildNoteRendered(c.content || '')),
        h('div', { class: 'wd-pk-pv-foot' },
          isFile
            ? h('span', { class: 'wd-pk-pv-actions' },
                h('button', { class: 'wd-btn wd-btn-sm', title: '在原文里定位这一段（黄色标记）', onClick: () => openSourceLocateModal({ source: { kind: 'file-block', fileId: c.fileId, blockId: c.blockId, heading: c.heading }, content: c.content }) }, ic('search', 12), '定位原文'),
                h('button', { class: 'wd-btn wd-btn-sm', title: '用系统默认程序打开这份文件', onClick: () => openExternal('file', c.fileId) }, ic('external', 12), '打开原文件'))
            : h('button', { class: 'wd-btn wd-btn-sm', title: '在 Zotero 中打开这篇文献（批注级跳转待后续支持）', onClick: () => openExternal('ref', c.itemKey) }, ic('external', 12), '在 Zotero 中打开'),
          h('span', { class: 'grow' }),
          imported
            ? h('span', { class: 'wd-badge wd-badge-ok' }, '已在项目里')
            : h('button', {
                class: 'wd-btn wd-btn-sm' + (selected ? '' : ' wd-btn-primary'),
                onClick: () => { pickerToggle(st, c.key); paintPicker() },
              }, selected ? '取消选择' : '加入选择'),
        ),
      )
    }

    /* —— 底部：已选 + 主题 + 动作 —— */

    function buildPickerFoot(st) {
      const isFile = st.source === 'file'
      const n = st.sel.size
      const pool = st.candidates || []
      const allImported = !pool.length || pool.every(pickerImported)
      const chips = projectTopics().map(t => {
        const on = st.topics.has(t.id)
        return h('button', {
          class: 'wd-chip' + (on ? ' on' : ''),
          title: on ? '采纳时打上这个主题（再点一次取消）' : '采纳时打上这个主题',
          onClick: () => { if (on) st.topics.delete(t.id); else st.topics.add(t.id); paintPicker() },
        }, t.name)
      })
      const newInput = h('input', { class: 'wd-input wd-input-sm', placeholder: '新建主题…', style: { width: '110px' } })
      const addTopic = async () => {
        const name = newInput.value.trim()
        if (!name) return
        try {
          const t = await createTopic(name)
          if (t) st.topics.add(t.id)
          newInput.value = ''
        } catch (e) {
          toast('新建主题失败：' + (e && e.message ? e.message : String(e)), 'err')
        }
        paintPicker()
      }
      newInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addTopic() }
      })
      return [
        h('div', { class: 'wd-picker-footsel' },
          h('span', { class: 'wd-picker-selcount' }, n ? `已选 ${n} 条` : '还没选'),
          n ? h('button', { class: 'wd-linkbtn', onClick: () => { st.sel = new Set(); paintPicker() } }, '清空选择') : null,
        ),
        h('div', { class: 'wd-picker-foottopics' },
          h('span', { class: 'wd-picker-label' }, '采纳时打主题'),
          chips.length ? h('div', { class: 'wd-chips' }, chips) : h('span', { class: 'wd-faint' }, '还没有主题'),
          newInput,
          h('button', { class: 'wd-btn wd-btn-sm', onClick: addTopic }, ic('plus', 12), '新建'),
          h('button', { class: 'wd-linkbtn', title: '新建 / 改名 / 删除主题', onClick: () => openTopicManager({ onClose: paintPicker, keepList: true }) }, '管理…'),
        ),
        h('span', { class: 'grow' }),
        isFile ? null : h('button', {
          class: 'wd-btn wd-btn-sm',
          title: allImported ? '没有可全部导入的批注：候选都已经在项目里了（或这篇文献在 Zotero 里没有批注）' : '把所选文献的批注全部导入（不做挑选）',
          disabled: st.loading || st.adopting || allImported,
          onClick: async () => {
            const ok = await confirmDialog({
              title: '全部导入？',
              message: '这会把所选文献的批注全部导入项目，不做挑选。\n读得细的专著往往有上百条批注，建议用上面的勾选只导入有用的。',
              confirmText: '仍然全部导入',
              cancelText: '返回挑选',
            })
            if (!ok) return
            closeModal()
            importZoteroNotes()
          },
        }, '全部导入…'),
        h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
        h('button', {
          class: 'wd-btn wd-btn-primary',
          disabled: !n || st.adopting || st.loading,
          title: n ? `把这 ${n} 条导入项目${st.topics.size ? '并打上所选主题' : ''}` : '先在左侧勾选要导入的条目',
          onClick: () => adoptPicked(),
        }, st.adopting ? '正在采纳…' : n ? `采纳所选（${n}）` : '采纳所选'),
      ]
    }

    /* —— 键盘：↑↓ 移动焦点、空格勾选、⌘A 全选可见 —— */

    function pickerOnKey(e, st) {
      const visible = pickerVisible(st)
      if (!visible.length) return
      const idx = visible.findIndex(c => c.key === st.focusKey)
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const next = e.key === 'ArrowDown'
          ? visible[Math.min(visible.length - 1, idx + 1)]
          : visible[Math.max(0, idx < 0 ? 0 : idx - 1)]
        if (next) {
          st.focusKey = next.key
          paintPicker()
          const row = document.querySelector('.wd-picker .wd-pk-row.focus')
          if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' })
        }
        return
      }
      if (e.key === ' ' || e.key === 'Spacebar') {
        if (!st.focusKey) return
        e.preventDefault()
        const c = visible.find(x => x.key === st.focusKey)
        if (c && !pickerImported(c)) { pickerToggle(st, c.key); paintPicker() }
        return
      }
      if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 'a') {
        e.preventDefault()
        for (const c of visible) if (!pickerImported(c)) st.sel.add(c.key)
        paintPicker()
      }
    }

    function paintPicker() {
      if (pickerPaint) pickerPaint()
    }

    /* ───────────────────────── render: 整理视图（按主题分列的卡片墙） ───────────────────────── */

    /*
     * 资料库·笔记的「整理」子视图（设计稿 §15.4）：列 = 主题（+ 未归类），卡片 = 笔记。
     *   · 一条笔记只出现在它的第一个主题列里（与清单「按主题分组」一致，避免重复行）；
     *   · 列内拖动 = 调序，跨列拖动 = 改主主题；顺序写进 project.topicOrder；
     *   · 列头「提升为大纲…」把一列笔记变成章节骨架（段落卡 + 材料），这一步才是「第二步 → 第三步」的桥。
     * 颜色仍然只是色块：卡片上带一个色块方便认人，不映射主题、没有固定含义。
     * 拖拽之外，↑/↓ 与「移到…」菜单提供键盘可达的同一套操作。
     */

    const BOARD_NONE = 'none'          // 「未归类」列键（与服务端 topics.js 的 UNCLASSIFIED_KEY 一致）
    const BOARD_GIST_MAX = 60          // 段落卡要点 / 卡片摘录的截断长度

    let boardDrag = null               // 正在拖动的卡片：{ noteId }
    let boardMarkEl = null             // 当前显示落点指示的元素
    let boardMarkCls = ''
    let boardColEls = new Map()        // 列键 -> { cb, ids }（当前卡片墙里的列头复选框）
    let boardRankBusy = null           // 正在让 AI 排序的列键（排序中禁用该列按钮）
    let boardRankUndo = null           // 最近一次 AI 排序前的状态：{ colKey, order: [...], rank: 旧理由|null }（供「撤销 AI 排序」）

    function boardErr(e) {
      return e && e.message ? e.message : String(e)
    }

    /** 卡片 / 段落卡上的一句话：取正文首句，超长截断。 */
    function noteGist(n, max = BOARD_GIST_MAX) {
      const plain = notePlainText(noteText(n)).replace(/\s+/g, ' ').trim()
      if (!plain) return ''
      const m = plain.match(/^[^。！？；.!?;]+[。！？；.!?;]?/)
      const first = m ? m[0].trim() : plain
      return first.length > max ? first.slice(0, max) + '…' : first
    }

    /** 卡片上的来源：文献标题（+ 页码）。 */
    function boardSourceLabel(n) {
      const src = (n && n.source) || {}
      const base = materialGroupLabel('note', n)
      const page = Number(src.page)
      return Number.isFinite(page) && page > 0 ? `${base} · p.${page}` : base
    }

    /** 一条笔记落在哪一列：它的第一个（仍然存在的）主题；没有就是「未归类」。 */
    function boardKeyOf(n) {
      const ids = noteTopicIds(n).filter(id => topicById(id))
      return ids[0] || BOARD_NONE
    }

    function boardColumns() {
      return [...projectTopics().map(t => ({ key: t.id, title: t.name, topic: t })), { key: BOARD_NONE, title: '未归类', topic: null }]
    }

    function boardColTitle(key) {
      if (key === BOARD_NONE) return '未归类'
      const t = topicById(key)
      return t ? t.name : '未归类'
    }

    /* —— 顺序：project.topicOrder 里显式排过的在前，没排过的按当前清单顺序跟在后面 —— */

    function boardOrderMap(key) {
      const order = (S.data.project && S.data.project.topicOrder && S.data.project.topicOrder[key]) || []
      const m = new Map()
      order.forEach((id, i) => m.set(id, i))
      return m
    }

    function boardSortByOrder(list, key) {
      const rank = boardOrderMap(key)
      if (!rank.size) return [...list]
      // Array.prototype.sort 是稳定排序：没排过的笔记保持清单里的相对顺序
      return [...list].sort((a, b) => (rank.has(a.id) ? rank.get(a.id) : 1e9) - (rank.has(b.id) ? rank.get(b.id) : 1e9))
    }

    /** 某一列里当前可见（已筛选）的笔记，按列顺序。 */
    function boardColumnNotes(list, key) {
      return boardSortByOrder(list.filter(n => boardKeyOf(n) === key), key)
    }

    /** 某一列里全部笔记（不受筛选影响），按列顺序。写顺序时用它，隐藏的笔记不会被丢掉。 */
    function boardColumnAll(key) {
      return boardSortByOrder(sortedNotes(S.data.notes).filter(n => boardKeyOf(n) === key), key)
    }

    /** 整张卡片墙的顺序（每列都覆盖）。服务端是整体替换，所以每次都发全量。 */
    function boardFullOrder() {
      const out = {}
      for (const col of boardColumns()) {
        const ids = boardColumnAll(col.key).map(x => x.id)
        if (ids.length) out[col.key] = ids
      }
      return out
    }

    async function boardSaveTopicOrder(next) {
      if (!S.data.project) return
      const r = await api(`/projects/${S.data.project.id}`, { method: 'PATCH', body: { topicOrder: next } })
      if (r && r.project) S.data.project = r.project
    }

    /** 改主主题：目标主题排到最前（其余主题保留在后面）；拖到「未归类」= 清空主题。返回落库后的主题。 */
    async function boardSetPrimaryTopic(noteId, toKey) {
      const n = S.data.notes.find(x => x.id === noteId)
      if (!n || !S.data.project) return null
      const rest = noteTopicIds(n).filter(id => id !== toKey && topicById(id))
      // 「未归类」不是真实主题 id，filter 掉它等于没滤：这里必须整列清空，否则会把原主题原样发回去。
      const topics = toKey === BOARD_NONE ? [] : [toKey, ...rest]
      const r = await api(`/projects/${S.data.project.id}/notes/${noteId}`, { method: 'PUT', body: { topics } })
      const got = (r && r.note && r.note.topics) || topics
      const idx = S.data.notes.findIndex(x => x.id === noteId)
      if (idx >= 0) S.data.notes[idx] = { ...S.data.notes[idx], topics: got }
      if (S.cache.noteFull && S.cache.noteFull[noteId]) S.cache.noteFull[noteId] = { ...S.cache.noteFull[noteId], topics: got }
      return got
    }

    /* —— 落点指示 —— */

    function boardSetMark(el, cls) {
      if (boardMarkEl === el && boardMarkCls === cls) return
      if (boardMarkEl) boardMarkEl.classList.remove(boardMarkCls)
      boardMarkEl = el
      boardMarkCls = cls
      if (el) el.classList.add(cls)
    }

    function boardClearMark() {
      boardSetMark(null, '')
    }

    function boardRefocus(noteId) {
      if (!rootEl || !noteId) return
      const el = rootEl.querySelector(`.wd-bcard[data-note-id="${noteId}"]`)
      if (el) { try { el.focus({ preventScroll: true }) } catch { /* ignore */ } }
    }

    /** 列头复选框跟随列内勾选情况（全选 / 部分 / 未选）。 */
    function boardSyncColCb(key) {
      const g = boardColEls.get(key)
      if (!g) return
      const sel = g.ids.filter(id => S.transient.noteSel.has(id)).length
      g.cb.checked = g.ids.length > 0 && sel === g.ids.length
      g.cb.indeterminate = sel > 0 && sel < g.ids.length
    }

    /* —— 移动：拖放 / ↑↓ / 「移到…」共用 —— */

    /**
     * 把一条笔记放到某列的某个位置。targetId 为空 = 放到该列末尾；where = 'before' | 'after'。
     * 跨列时先改主主题再写顺序（改完主题后它自然不在原列的顺序里）。
     */
    async function boardDrop(noteId, toKey, targetId, where) {
      const n = S.data.notes.find(x => x.id === noteId)
      if (!n) return
      const fromKey = boardKeyOf(n)
      // 拖回自己身上不算数；拖到本列空白处 = 移到本列末尾
      if (targetId && targetId === noteId) return
      let moved = false
      try {
        if (fromKey !== toKey) {
          await boardSetPrimaryTopic(noteId, toKey)
          // 主题没真的改成（比如被服务端过滤掉）就别接着写顺序、也别报成功。
          const after = S.data.notes.find(x => x.id === noteId)
          if (!after || boardKeyOf(after) !== toKey) throw new Error(`主题没有改成「${boardColTitle(toKey)}」`)
          moved = true
        }
        const next = boardFullOrder()
        const ids = (next[toKey] || []).filter(id => id !== noteId)
        const at = targetId ? ids.indexOf(targetId) : -1
        ids.splice(at < 0 ? ids.length : where === 'before' ? at : at + 1, 0, noteId)
        next[toKey] = ids
        await boardSaveTopicOrder(next)
        if (moved) toast(`已归到「${boardColTitle(toKey)}」`)
      } catch (e) {
        toast(moved ? '已归类，但顺序没保存成功：' + boardErr(e) : '移动失败：' + boardErr(e), 'err')
      }
      if (libListRefresh) libListRefresh()
    }

    /** 列内上移 / 下移一格：相邻的那张按「当前可见顺序」算，筛选时也符合直觉。 */
    async function boardMove(noteId, key, dir, visibleIds) {
      const full = boardColumnAll(key).map(x => x.id)
      const vis = visibleIds && visibleIds.length ? visibleIds : full
      const vi = vis.indexOf(noteId)
      if (vi < 0) return
      const neighbor = vis[vi + dir]
      if (!neighbor) return
      const next = full.filter(id => id !== noteId)
      const at = next.indexOf(neighbor)
      if (at < 0) return
      next.splice(dir < 0 ? at : at + 1, 0, noteId)
      try {
        const order = boardFullOrder()
        order[key] = next
        await boardSaveTopicOrder(order)
      } catch (e) {
        toast('顺序没保存成功：' + boardErr(e), 'err')
      }
      if (libListRefresh) libListRefresh()
      boardRefocus(noteId)
    }

    /** 「移到…」：不靠拖拽也能换列（键盘可达）。 */
    function openBoardMoveMenu(anchor, n) {
      const cur = boardKeyOf(n)
      const items = boardColumns().map(col => ({
        label: col.key === BOARD_NONE ? '未归类（清空主题）' : col.title,
        icon: col.key === BOARD_NONE ? 'note' : 'tag',
        checked: col.key === cur,
        disabled: col.key === cur,
        onClick: () => boardDrop(n.id, col.key, null, 'after'),
      }))
      items.push({ divider: true })
      items.push({ label: '打主题…', icon: 'tag', hint: '可多选', onClick: () => openTopicAssignModal([n.id]) })
      openMenu(anchor, items, 'right')
    }

    /** 列头 ⋯ → 改名（不改名直接保存不会谎报「已改名」）。 */
    function openBoardRenameTopic(topic) {
      if (!topic) return
      const input = h('input', { class: 'wd-input', value: topic.name })
      const status = h('div', { class: 'wd-form-hint' })
      const apply = async () => {
        const name = input.value.replace(/\s+/g, ' ').trim()
        if (!name) { status.textContent = '名称不能为空'; return }
        if (name === topic.name) { closeModal(); return }
        try {
          await renameTopic(topic.id, name)
          closeModal()
          toast(`已改名为「${name}」`)
          refreshRegion('lib')
        } catch (e) {
          status.textContent = '改名失败：' + boardErr(e)
        }
      }
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); apply() }
      })
      showModal({
        title: '改名主题',
        width: 420,
        content: h('div', null,
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, '改主题名不会动笔记，也不会动已经提升出去的大纲。'),
          input,
          status,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: apply }, '保存'),
        ],
      })
      setTimeout(() => { try { input.focus(); input.select() } catch { /* ignore */ } }, 30)
    }

    /* —— P1e：AI 相关性排序（只排序并解释，不改主题、不改内容） —— */

    function boardRankOf(key) {
      const tr = S.data.project && S.data.project.topicRank
      const v = tr && typeof tr === 'object' ? tr[key] : null
      return v && typeof v === 'object' ? v : null
    }

    function boardRankReason(key, noteId) {
      const r = boardRankOf(key)
      return (r && r.reasons && r.reasons[noteId]) || ''
    }

    function boardRankWhen(iso) {
      try {
        const d = new Date(iso)
        if (isNaN(d.getTime())) return ''
        const pad = n => String(n).padStart(2, '0')
        return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
      } catch { return '' }
    }

    function openBoardRankConfirm(colKey, count) {
      if (!S.data.project || boardRankBusy) return
      if (!requireModel()) return
      const title = boardColTitle(colKey)
      confirmDialog({
        title: 'AI 相关性排序',
        message: `让 AI 按主题「${title}」和项目大纲，给这一列的 ${count} 条笔记排一个相关性顺序，并给每条一句理由。\n\n只调整这一列里的顺序和解释：不会改主题、不会改笔记内容、不会删笔记。排完仍可拖动调整，也可以点「撤销 AI 排序」恢复原来的顺序与理由。`,
        confirmText: '开始排序',
      }).then(ok => { if (ok) boardRankColumn(colKey) })
    }

    async function boardRankColumn(colKey) {
      if (!S.data.project || boardRankBusy) return
      if (!requireModel()) return
      const pid = S.data.project.id
      const prevIds = boardColumnAll(colKey).map(n => n.id)
      const prevRank = boardRankOf(colKey)
      boardRankBusy = colKey
      if (libListRefresh) libListRefresh()
      try {
        const r = await api(`/projects/${pid}/notes/rank`, {
          method: 'POST',
          body: { column: colKey, provider: S.ui.model.provider, model: S.ui.model.model },
        })
        if (r && r.project) S.data.project = r.project
        boardRankUndo = { colKey, order: prevIds, rank: prevRank }
        const n = r && Array.isArray(r.order) ? r.order.length : 0
        toast(`已按相关性重排「${boardColTitle(colKey)}」的 ${n} 条笔记（只调整了顺序，可继续拖动，或点「撤销 AI 排序」恢复）`)
      } catch (e) {
        toast('AI 排序失败：' + boardErr(e), 'err')
      } finally {
        boardRankBusy = null
        if (libListRefresh) libListRefresh()
      }
    }

    async function boardUndoRank() {
      if (!boardRankUndo || !S.data.project || boardRankBusy) return
      const { colKey, order, rank } = boardRankUndo
      const pid = S.data.project.id
      boardRankBusy = colKey
      try {
        // 只恢复这一列：排序期间新拖进这一列的笔记接在旧顺序后面；其他列不动
        const curIds = boardColumnAll(colKey).map(n => n.id)
        const restored = [...order.filter(id => curIds.includes(id)), ...curIds.filter(id => !order.includes(id))]
        const nextOrder = { ...boardFullOrder(), [colKey]: restored }
        const nextRank = { ...(S.data.project.topicRank || {}) }
        if (rank) nextRank[colKey] = rank; else delete nextRank[colKey]
        const r = await api(`/projects/${pid}`, { method: 'PATCH', body: { topicOrder: nextOrder, topicRank: nextRank } })
        if (r && r.project) S.data.project = r.project
        boardRankUndo = null
        toast(`已撤销「${boardColTitle(colKey)}」的 AI 排序，恢复原来的顺序`)
      } catch (e) {
        toast('撤销失败：' + boardErr(e), 'err')
      } finally {
        boardRankBusy = null
        if (libListRefresh) libListRefresh()
      }
    }

    /* —— 卡片 —— */

    function boardCard(n, colKey, siblingIds) {
      const selected = S.transient.noteSel.has(n.id)
      const cb = h('input', { type: 'checkbox', checked: selected, title: '选择' })
      cb.addEventListener('click', e => e.stopPropagation())
      const active = isActiveLibDetail('note', n.id)
      const color = noteColorOf(n)
      const first = siblingIds[0] === n.id
      const last = siblingIds[siblingIds.length - 1] === n.id
      const card = h('article', {
        class: 'wd-bcard' + (selected ? ' selected' : '') + (active ? ' active' : ''),
        draggable: 'true',
        tabIndex: 0,
        dataset: { noteId: n.id },
        'aria-label': `笔记：${n.title || '未命名笔记'}`,
      },
        h('div', { class: 'wd-bcard-top' },
          cb,
          h('button', { class: 'wd-bcard-title', type: 'button', title: n.title || '未命名笔记', onClick: () => openLibDetail('note', n.id) }, n.title || '未命名笔记'),
        ),
        h('div', { class: 'wd-bcard-x', title: '点击阅读 / 编辑', onClick: () => openLibDetail('note', n.id) }, noteGist(n, 90) || '（空笔记）'),
        (() => {
          const why = colKey === BOARD_NONE ? '' : boardRankReason(colKey, n.id)
          return why ? h('div', { class: 'wd-bcard-why', title: 'AI 排序理由：' + why }, ic('spark', 10), h('span', { class: 'wd-bcard-why-t' }, why)) : null
        })(),
        h('div', { class: 'wd-bcard-meta' },
          color ? colorSwatch(color, 9) : null,
          h('span', { class: 'wd-bcard-src', title: boardSourceLabel(n) }, boardSourceLabel(n)),
          usageBadges('note', n.id),
          isNoteTruncated(n) ? h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常') : null,
          noteTopicChips(n, 2),
        ),
        h('div', { class: 'wd-bcard-acts' },
          h('button', { class: 'wd-iconbtn', type: 'button', title: '上移', 'aria-label': '上移', disabled: first, onClick: () => boardMove(n.id, colKey, -1, siblingIds) }, ic('up', 12)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '下移', 'aria-label': '下移', disabled: last, onClick: () => boardMove(n.id, colKey, 1, siblingIds) }, ic('down', 12)),
          h('button', { class: 'wd-iconbtn', type: 'button', title: '移到…', 'aria-label': '移到其他主题', onClick: e => openBoardMoveMenu(e.currentTarget, n) }, ic('more', 12)),
        ),
      )
      noteRowEls.set(n.id, { cb, row: card })
      cb.addEventListener('change', () => {
        if (cb.checked) S.transient.noteSel.add(n.id); else S.transient.noteSel.delete(n.id)
        card.classList.toggle('selected', cb.checked)
        boardSyncColCb(colKey)
        if (libBarRefresh) libBarRefresh()
      })
      // 复选框与右上角按钮上按下鼠标不该开始拖卡片
      let noDrag = false
      card.addEventListener('mousedown', e => {
        const t = e.target
        noDrag = !!(t && t.closest && t.closest('input, .wd-bcard-acts'))
      }, true)
      card.addEventListener('dragstart', e => {
        if (noDrag) { e.preventDefault(); noDrag = false; return }
        boardDrag = { noteId: n.id }
        card.classList.add('dragging')
        try {
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', n.id)
        } catch { /* ignore */ }
      })
      card.addEventListener('dragend', () => {
        boardDrag = null
        noDrag = false
        card.classList.remove('dragging')
        boardClearMark()
      })
      card.addEventListener('dragover', e => {
        if (!boardDrag || boardDrag.noteId === n.id) return
        e.preventDefault()
        e.stopPropagation()
        const r = card.getBoundingClientRect()
        boardSetMark(card, e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after')
      })
      card.addEventListener('drop', e => {
        if (!boardDrag || boardDrag.noteId === n.id) return
        e.preventDefault()
        e.stopPropagation()
        const r = card.getBoundingClientRect()
        const before = e.clientY < r.top + r.height / 2
        const dragged = boardDrag.noteId
        boardDrag = null
        boardClearMark()
        boardDrop(dragged, colKey, n.id, before ? 'before' : 'after')
      })
      card.addEventListener('keydown', e => {
        if (e.target !== card) return
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLibDetail('note', n.id) }
        else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); boardMove(n.id, colKey, -1, siblingIds) }
        else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); boardMove(n.id, colKey, 1, siblingIds) }
      })
      return card
    }

    /* —— 卡片墙 —— */

    /** 末尾的「新建主题」：点一下变成输入框，回车创建（比开弹窗快）。 */
    function boardAddCol() {
      const input = h('input', { class: 'wd-input wd-input-sm', placeholder: '主题名称，回车创建' })
      let done = false
      const finish = async ok => {
        if (done) return
        done = true
        const name = input.value.replace(/\s+/g, ' ').trim()
        if (ok && name) {
          try {
            const t = await createTopic(name)
            if (t) toast(`已新建主题「${t.name}」`)
          } catch (e) {
            toast('新建主题失败：' + boardErr(e), 'err')
          }
        }
        if (libListRefresh) libListRefresh()
      }
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true) }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false) }
      })
      input.addEventListener('blur', () => finish(true))
      const el = h('div', { class: 'wd-board-addcol editing' }, input)
      setTimeout(() => { try { input.focus() } catch { /* ignore */ } }, 0)
      return el
    }

    function buildNoteBoard(list) {
      boardColEls = new Map()
      boardDrag = null
      boardClearMark()
      if (!S.data.notes.length) {
        return h('div', { class: 'wd-empty' }, '还没有笔记。\n可以新建 Markdown 笔记，或点「挑选批注…」从 Zotero 只导入有用的那几条。')
      }
      if (!list.length) return h('div', { class: 'wd-empty' }, '没有匹配的笔记。')
      let notes = list
      if (S.ui.boardHideUsed) notes = list.filter(n => !usageOf('note', n.id).length)
      const wrap = h('div', { class: 'wd-board' })
      for (const col of boardColumns()) {
        const colNotes = boardColumnNotes(notes, col.key)
        const ids = colNotes.map(n => n.id)
        const cb = h('input', { type: 'checkbox', checked: ids.length > 0 && ids.every(id => S.transient.noteSel.has(id)), title: '全选本列' })
        cb.indeterminate = ids.some(id => S.transient.noteSel.has(id)) && !cb.checked
        cb.addEventListener('change', () => {
          cb.indeterminate = false
          for (const id of ids) {
            if (cb.checked) S.transient.noteSel.add(id); else S.transient.noteSel.delete(id)
            const el = noteRowEls.get(id)
            if (el) { el.cb.checked = cb.checked; el.row.classList.toggle('selected', cb.checked) }
          }
          if (libBarRefresh) libBarRefresh()
        })
        boardColEls.set(col.key, { cb, ids })
        const colEl = h('section', { class: 'wd-board-col' + (col.topic ? '' : ' none'), dataset: { colKey: col.key }, 'aria-label': `主题列：${col.title}` },
          h('header', { class: 'wd-board-head' },
            cb,
            h('span', { class: 'wd-board-title', title: col.title }, col.title),
            h('span', { class: 'wd-mat-count' }, String(colNotes.length)),
            h('span', { class: 'grow' }),
            col.topic ? (() => {
              const busy = boardRankBusy === col.key
              const ranked = boardRankOf(col.key)
              const hasModel = !!(S.ui.model && S.ui.model.provider && S.ui.model.model)
              const ttl = busy ? 'AI 正在排序…'
                : colNotes.length < 2 ? '这一列至少要有 2 条笔记才能用 AI 排序'
                : !hasModel ? 'AI 排序：请先在右上角选择一个模型'
                : ranked ? `AI 已排序${boardRankWhen(ranked.at) ? `（${boardRankWhen(ranked.at)}）` : ''} · 点击重新按相关性排序（只排序并给理由，不改主题）`
                : 'AI 排序：按主题和大纲给这一列排相关性顺序并给理由（只排序，不改主题）'
              return h('button', {
                class: 'wd-iconbtn wd-board-ai' + (ranked ? ' is-on' : ''),
                type: 'button',
                title: ttl,
                'aria-label': 'AI 相关性排序',
                'aria-pressed': ranked ? 'true' : 'false',
                disabled: busy || colNotes.length < 2,
                onClick: () => openBoardRankConfirm(col.key, colNotes.length),
              }, ic('spark', 13))
            })() : null,
            h('button', {
              class: 'wd-iconbtn',
              type: 'button',
              title: '把这一列提升为大纲骨架…',
              'aria-label': '提升为大纲骨架',
              disabled: !colNotes.length,
              onClick: () => openPromoteModal(col.key, ids),
            }, ic('rows', 13)),
            col.topic ? h('button', {
              class: 'wd-iconbtn',
              type: 'button',
              title: '主题操作',
              'aria-label': '主题操作',
              onClick: e => openMenu(e.currentTarget, [
                { label: '改名…', icon: 'pen', onClick: () => openBoardRenameTopic(col.topic) },
                { label: '管理主题…', icon: 'tag', onClick: () => openTopicManager() },
              ], 'right'),
            }, ic('more', 13)) : null,
          ),
          h('div', { class: 'wd-board-cards' }, colNotes.map(n => boardCard(n, col.key, ids))),
          colNotes.length ? null : h('div', { class: 'wd-board-empty' }, col.topic ? '把笔记拖到这里' : '没有未归类的笔记'),
        )
        // 拖到列的空白处 = 归到这一列（卡片之间的落点由卡片自己处理）
        colEl.addEventListener('dragover', e => {
          if (!boardDrag) return
          e.preventDefault()
          boardSetMark(colEl, 'drop-into')
        })
        colEl.addEventListener('drop', e => {
          if (!boardDrag) return
          e.preventDefault()
          const dragged = boardDrag.noteId
          boardDrag = null
          boardClearMark()
          boardDrop(dragged, col.key, null, 'after')
        })
        wrap.appendChild(colEl)
      }
      const addBtn = h('button', {
        class: 'wd-board-addcol',
        type: 'button',
        title: '新建一个主题列',
        onClick: () => { try { addBtn.replaceWith(boardAddCol()) } catch { openTopicManager() } },
      }, ic('plus', 13), '新建主题')
      wrap.appendChild(addBtn)
      const hideUsed = h('input', { type: 'checkbox', checked: S.ui.boardHideUsed, title: '隐藏已经关联到章节的笔记' })
      hideUsed.addEventListener('change', () => {
        S.ui.boardHideUsed = hideUsed.checked
        saveUiPrefs()
        if (libListRefresh) libListRefresh()
      })
      return h('div', { class: 'wd-board-wrap' },
        h('div', { class: 'wd-board-bar' },
          h('span', { class: 'wd-faint' }, `共 ${notes.length} 条 · 拖动卡片归类或排序；Alt+↑/↓ 也能调序；列头 ✦ 让 AI 排相关性。`),
          boardRankUndo && boardRankOf(boardRankUndo.colKey)
            ? h('button', { class: 'wd-linkbtn', title: '恢复 AI 排序前的列内顺序与理由', onClick: () => boardUndoRank() }, `撤销 AI 排序（${boardColTitle(boardRankUndo.colKey)}）`)
            : null,
          h('span', { class: 'grow' }),
          h('label', { class: 'wd-picker-check' }, hideUsed, '隐藏已用'),
          h('button', { class: 'wd-linkbtn', onClick: () => openTopicManager() }, '管理主题…'),
        ),
        wrap,
      )
    }

    /* —— 提升为大纲骨架 —— */

    /**
     * 把一列笔记变成章节骨架：每条笔记一张段落卡（要点 = 笔记首句，材料 = 这条笔记）。
     * 位置有三种：新建一章放在末尾 / 新建子章节 / 并入已有章节（只追加段落卡）。
     */
    function openPromoteModal(colKey, noteIds) {
      if (!S.data.project) return
      const col = boardColumns().find(c => c.key === colKey)
      const notes = (noteIds || []).map(id => S.data.notes.find(n => n.id === id)).filter(Boolean)
      if (!col || !notes.length) return
      const chapters = flatten(S.data.outline)
      const same = chapters.find(x => String(x.node.title || '').trim() === col.title)
      const indent = depth => '　'.repeat(Math.max(0, depth))
      const titleOf = x => x.node.title || '未命名章节'
      const titleInput = h('input', { class: 'wd-input', value: col.title, placeholder: '章节标题' })
      const posSel = h('select', { class: 'wd-select' },
        h('optgroup', { label: '新建一章' },
          h('option', { value: 'end' }, '放在大纲末尾'),
          chapters.map(x => h('option', { value: 'child:' + x.node.id }, `${indent(x.depth)}作为「${titleOf(x)}」的子章节`)),
        ),
        chapters.length ? h('optgroup', { label: '并入已有章节（只追加段落卡）' },
          chapters.map(x => h('option', { value: 'into:' + x.node.id }, `${indent(x.depth)}${titleOf(x)}`)),
        ) : null,
      )
      posSel.value = same ? 'into:' + same.node.id : 'end'
      // 并入已有章节时沿用该章标题：标题框置灰，免得以为会改掉那一章
      const syncTitle = () => {
        const into = String(posSel.value || '').startsWith('into:')
        titleInput.disabled = into
        titleInput.title = into ? '并入已有章节时沿用该章标题' : ''
      }
      posSel.addEventListener('change', syncTitle)
      syncTitle()
      const linkCb = h('input', { type: 'checkbox', checked: true })
      const status = h('div', { class: 'wd-form-hint' })
      const preview = h('div', { class: 'wd-promote-preview' }, notes.slice(0, 5).map(n => h('div', { class: 'wd-promote-row' },
        colorSwatch(noteColorOf(n), 9),
        h('span', { class: 't' }, noteGist(n, 70) || n.title || '未命名笔记'),
      )))
      const apply = () => {
        const title = titleInput.value.trim() || col.title
        const pos = String(posSel.value || 'end')
        const mode = pos.startsWith('child:') ? 'child' : pos.startsWith('into:') ? 'into' : 'end'
        const targetId = pos.slice(pos.indexOf(':') + 1)
        let node = null
        let created = false
        if (mode === 'into') {
          node = (findChapter(S.data.outline, targetId) || {}).node || null
          if (!node) { status.textContent = '目标章节已不存在，请重新选择'; return }
        } else {
          node = newChapter(title)
          if (mode === 'child') {
            const parent = (findChapter(S.data.outline, targetId) || {}).node
            if (!parent) { status.textContent = '目标章节已不存在，请重新选择'; return }
            parent.children = parent.children || []
            parent.children.push(node)
            S.ui.collapsed[parent.id] = false
          } else {
            S.data.outline.push(node)
          }
          created = true
        }
        const list = ensureStoryboard(node)
        const haveEv = new Set()
        for (const c of list) for (const e of (c.evidence || [])) if (e && e.kind === 'note') haveEv.add(e.id)
        let added = 0
        let skipped = 0
        for (const n of notes) {
          if (haveEv.has(n.id)) { skipped++; continue }
          list.push({ id: newSbCardId(), role: 'other', claim: noteGist(n), note: boardSourceLabel(n), evidence: [{ kind: 'note', id: n.id }] })
          added++
        }
        if (linkCb.checked) {
          const have = new Set(node.noteIds || [])
          for (const n of notes) have.add(n.id)
          node.noteIds = [...have]
        }
        S.ui.selectedChapterId = node.id
        S.ui.collapsed[node.id] = false
        S.transient.preview = null
        if (typeof syncSbPaneForChapter === 'function') syncSbPaneForChapter(node)
        scheduleSave()
        closeModal()
        refreshChapterView()
        const tail = skipped ? `，跳过 ${skipped} 条已在该章段落卡里的笔记` : ''
        toast(created ? `已新增章节「${node.title}」并写入 ${added} 张段落卡${tail}` : `已把 ${added} 张段落卡加入「${node.title}」${tail}`)
      }
      showModal({
        title: '提升为大纲骨架',
        width: 560,
        content: h('div', { class: 'wd-promote' },
          h('div', { class: 'wd-form-hint' }, `把「${col.title}」里的 ${notes.length} 条笔记变成章节骨架：每条笔记生成一张段落卡（要点 = 笔记首句，材料 = 这条笔记）。`),
          h('div', { class: 'wd-form-row' }, h('label', { class: 'wd-form-label' }, '章节标题'), titleInput),
          h('div', { class: 'wd-form-row' }, h('label', { class: 'wd-form-label' }, '放在哪里'), posSel),
          h('label', { class: 'wd-picker-check' }, linkCb, '同时把这些笔记加入该章材料'),
          h('div', { class: 'wd-form-label', style: { marginTop: '8px' } }, `预览（前 ${Math.min(5, notes.length)} 条）`),
          preview,
          notes.length > 5 ? h('div', { class: 'wd-faint' }, `… 另有 ${notes.length - 5} 条`) : null,
          status,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: apply }, '提升'),
        ],
      })
    }

/* ───────────────────────── 回源：在原文里定位一个文件段落 ───────────────────────── */

    /*
     * 文件段落笔记（kind: 'file-block'）来自项目资料里的 Word / Markdown / 纯文本的某一块。
     * 「回到原文」= 打开原文预览，把这一块在原文里用黄色标记标出来并滚到视野中间。
     *
     * 定位是纯客户端做的：把原文与块正文都做同一套归一化（去掉空白、Markdown 记号与括号类标点），
     * 在归一化后的原文里找块正文（先整段，找不到就退到前缀），再用索引映射还原回原文区间。
     * 不依赖服务端存偏移量，因此文件被改写过也不会错位——找不到就老实说找不到。
     * 块正文取「服务端现切出来的原文段落」优先（笔记正文被用户改过时仍能定位到原文位置），
     * 备选才是笔记自己的正文（文件可能在导入后改过）。
     */

    /** 归一化时跳过的字符：空白、Markdown 记号、列表符号、括号类标点。两端同一套规则，所以不会错位。 */
    const SOURCE_SKIP_RE = /[\s\u3000\u00a0*_`~=#>|\[\]()（）【】「」『』!•·\-]/

    function sourceNormalizeWithMap(text) {
      const raw = String(text == null ? '' : text)
      let norm = ''
      const map = []
      for (let i = 0; i < raw.length; i++) {
        const ch = raw[i]
        if (SOURCE_SKIP_RE.test(ch)) continue
        norm += ch
        map.push(i)
      }
      return { norm, map }
    }

    function sourceNormalize(text) {
      return sourceNormalizeWithMap(text).norm
    }

    /**
     * 在原文里找块正文。needles 按优先级排列（原文段落 → 笔记正文）。
     * @returns {{ start: number, end: number, exact: boolean } | null} start/end 是原文里的字符下标（end 不含）
     */
    function locateInSource(rawText, needles) {
      const raw = String(rawText == null ? '' : rawText)
      const { norm, map } = sourceNormalizeWithMap(raw)
      if (!norm) return null
      const span = (idx, len, exact) => {
        let start = map[idx]
        let end = map[idx + len - 1] + 1
        // 把紧贴两端的 Markdown 记号（** == ` 等）一并纳入标记，免得标记外残留半截记号
        while (start > 0 && /[*_=~`]/.test(raw[start - 1])) start--
        while (end < raw.length && /[*_=~`]/.test(raw[end])) end++
        // 行首是列表 / 引用记号（- • > 1.）时从记号处开始标，整行看起来是一整块
        const lineStart = raw.lastIndexOf('\n', start - 1) + 1
        const prefix = raw.slice(lineStart, start)
        if (/^[ \t]{0,6}(?:[-*+•]|>|\d+[.)])[ \t]+$/.test(prefix)) start = lineStart + (/^[ \t]*/.exec(prefix)[0].length)
        return { start, end, exact }
      }
      const list = Array.isArray(needles) ? needles : [needles]
      for (const rawNeedle of list) {
        const needle = sourceNormalize(rawNeedle)
        if (needle.length < 4) continue
        // ① 整段命中：直接把整块标出来
        if (needle.length >= 10) {
          const idx = norm.indexOf(needle)
          if (idx >= 0) return span(idx, needle.length, true)
        }
        // ② 退到前缀（笔记被改过 / 原文中间有出入时，仍能落到这一块的开头）
        for (const len of [48, 28, 16, 10]) {
          if (needle.length <= len) continue
          const idx = norm.indexOf(needle.slice(0, len))
          if (idx >= 0) return span(idx, len, false)
        }
        // ③ 短正文（4–9 字）整段找
        if (needle.length < 10) {
          const idx = norm.indexOf(needle)
          if (idx >= 0) return span(idx, needle.length, true)
        }
      }
      return null
    }

    /** 把原文填进 <pre>：命中就用 <mark class="wd-filemark"> 包住。返回 { found, exact, mark }。 */
    function paintFilePre(pre, text, needles) {
      const raw = String(text == null ? '' : text)
      pre.textContent = ''
      if (!raw) {
        pre.textContent = '（无文字内容）'
        return { found: false, exact: false, mark: null }
      }
      const hit = locateInSource(raw, needles)
      if (!hit) {
        pre.textContent = raw
        return { found: false, exact: false, mark: null }
      }
      pre.appendChild(document.createTextNode(raw.slice(0, hit.start)))
      const mark = h('mark', { class: 'wd-filemark', id: 'wd-filemark' }, raw.slice(hit.start, hit.end))
      pre.appendChild(mark)
      pre.appendChild(document.createTextNode(raw.slice(hit.end)))
      return { found: true, exact: hit.exact, mark }
    }

    /** 等一帧布局稳定后再把标记滚到视野中间（弹窗刚插入 DOM 时 offsetTop 还没算出来）。 */
    function scrollMarkIntoView(mark) {
      if (!mark) return
      setTimeout(() => { try { mark.scrollIntoView({ block: 'center' }) } catch { /* ignore */ } }, 30)
    }

    /**
     * 「回到原文」弹窗。thing 可以是笔记（{ source, content }）或挑选面板里的候选（同形）。
     * 只读：不改任何数据。
     */
    function openSourceLocateModal(thing) {
      const s = thing && thing.source
      if (!s || s.kind !== 'file-block' || !s.fileId) return
      const file = (S.data.files || []).find(f => f.id === s.fileId)
      if (!file) { toast('原始文件已经不在项目资料里了（可能被删除）', 'err'); return }
      const pid = S.data.project.id
      const banner = h('div', { class: 'wd-form-hint wd-fileloc-hint' }, '正在读取原文…')
      const pre = h('pre', { class: 'wd-filepre wd-filepre-locate' })
      const body = h('div', { class: 'wd-fileloc' }, banner, pre)
      showModal({
        title: `回到原文 · ${file.name}`,
        width: 860,
        content: body,
        footer: [
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn', title: '用系统默认程序打开这份原文件', onClick: () => openExternal('file', file.id) }, ic('external', 13), '用默认应用打开原文件'),
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
        ],
      })
      const render = (text, origContent) => {
        const needles = []
        if (origContent) needles.push(origContent)
        needles.push(thing.content || '')
        const r = paintFilePre(pre, text, needles)
        if (r.found) {
          banner.className = 'wd-form-hint wd-fileloc-hint'
          banner.textContent = `黄色标记处即这一段（${s.heading || '原文'}）` + (r.exact ? '' : '：笔记与原文略有出入，只标到了开头')
          scrollMarkIntoView(r.mark)
        } else {
          banner.className = 'wd-form-hint wd-fileloc-hint wd-fileloc-miss'
          banner.textContent = '在原文里没有找到这一段（文件可能已被改写过）。可以自己翻看，或用默认应用打开原文件对照。'
        }
      }
      const cachedText = S.cache.fileText ? S.cache.fileText[file.id] : undefined
      const textReq = typeof cachedText === 'string'
        ? Promise.resolve(cachedText)
        : api(`/projects/${pid}/files/${file.id}/text`).then(r => {
            const txt = (r && r.text) || ''
            S.cache.fileText = S.cache.fileText || {}
            S.cache.fileText[file.id] = txt
            return txt
          })
      // 现切一块原文段落作定位锚：笔记正文被改过时，原始段落仍能把位置找回来
      const candReq = api(`/projects/${pid}/notes/file-candidates`, { method: 'POST', body: { fileId: file.id } })
        .then(r => {
          const c = (r && Array.isArray(r.candidates) ? r.candidates : []).find(x => x.blockId === s.blockId)
          return c && c.content ? c.content : ''
        })
        .catch(() => '')
      Promise.all([textReq, candReq])
        .then(([text, orig]) => render(text, orig))
        .catch(e => {
          banner.className = 'wd-err-text'
          banner.textContent = '读取原文失败：' + (e && e.message ? e.message : String(e))
        })
    }

/* ───────────────────────── Zotero 改动同步（再同步） ───────────────────────── */

    /*
     * 采纳过来的批注是「当时那一刻」的快照。之后在 Zotero 里改了批注内容 / 颜色 / 页码 / 标签，
     * 或者把批注删了，项目这边并不知道。这里给出一个可先看后更新的入口：
     *   check → 分成「有改动（可直接更新）」「你手动改过（保留你的版本）」「Zotero 里已找不到（不自动删）」三组
     *   apply → 只更新勾选的那些；服务端重新抓取，手动改过的、已经找不到的一律跳过
     * 只读 Zotero，不写 Zotero。
     */

    const SYNC_CHANGE_LABEL = { content: '内容', title: '标题', tags: '标签', color: '颜色', page: '页码', type: '类型' }

    function syncClip(text, n) {
      const s = String(text == null ? '' : text)
      return s.length > n ? s.slice(0, n) + '…' : s
    }

    function openZoteroSyncModal() {
      if (!S.data.project) return
      const pid = S.data.project.id
      const st = { loading: true, error: '', data: null, sel: new Set(), applying: false }
      const body = h('div', { class: 'wd-sync' })
      const foot = h('div', { class: 'wd-sync-foot' })

      const chip = (n, text, cls) => h('span', { class: 'wd-sync-stat' + (cls ? ' ' + cls : '') },
        h('b', null, String(n)), ' ', text)

      const diffBlock = (oldText, newText) => h('div', { class: 'wd-sync-diff' },
        h('div', { class: 'wd-sync-old', title: '项目里现在的（旧）' }, syncClip(oldText, 240) || '（空）'),
        h('div', { class: 'wd-sync-new', title: 'Zotero 里的（新）' }, syncClip(newText, 360) || '（空）'),
      )

      const changeDetail = row => {
        const out = []
        if (row.changes.includes('content')) out.push(diffBlock(row.from.content, row.to.content))
        if (row.changes.includes('title')) out.push(h('div', { class: 'wd-sync-inline' }, h('span', { class: 'wd-sync-old' }, syncClip(row.from.title, 90)), ' → ', h('span', { class: 'wd-sync-new' }, syncClip(row.to.title, 90))))
        if (row.changes.includes('color')) out.push(h('div', { class: 'wd-sync-inline' }, '颜色：', colorSwatch(row.from.color, 11), ' ', h('span', { class: 'wd-faint' }, colorLabel(row.from.color)), ' → ', colorSwatch(row.to.color, 11), ' ', h('span', null, colorLabel(row.to.color))))
        if (row.changes.includes('page')) out.push(h('div', { class: 'wd-sync-inline' }, `页码：${row.from.page === null || row.from.page === undefined ? '无' : 'p.' + row.from.page} → ${row.to.page === null || row.to.page === undefined ? '无' : 'p.' + row.to.page}`))
        if (row.changes.includes('tags')) out.push(h('div', { class: 'wd-sync-inline' }, `标签：${(row.from.tags || []).join('、') || '无'} → ${(row.to.tags || []).join('、') || '无'}`))
        if (row.changes.includes('type')) out.push(h('div', { class: 'wd-sync-inline' }, '类型（批注 / 笔记）有变化'))
        return out
      }

      const badges = row => (row.changes || []).map(c => h('span', { class: 'wd-badge' + (c === 'content' ? ' wd-badge-accent' : '') }, SYNC_CHANGE_LABEL[c] || c))

      const changedRow = row => {
        const on = st.sel.has(row.noteId)
        const cb = h('input', { type: 'checkbox', checked: on, 'aria-label': `更新「${row.title || '未命名笔记'}」` })
        cb.addEventListener('change', () => {
          if (cb.checked) st.sel.add(row.noteId); else st.sel.delete(row.noteId)
          rowWrap.classList.toggle('on', cb.checked)
          paintFoot()
        })
        const rowWrap = h('label', { class: 'wd-sync-row' + (on ? ' on' : '') },
          cb,
          h('div', { class: 'wd-sync-main' },
            h('div', { class: 'wd-sync-head' }, h('span', { class: 'wd-sync-title' }, row.title || '未命名笔记'), ...badges(row)),
            ...changeDetail(row),
          ),
        )
        return rowWrap
      }

      const sectionHead = (title, hint, action) => h('div', { class: 'wd-sync-sec' },
        h('span', { class: 'wd-sync-sec-title' }, title),
        hint ? h('span', { class: 'wd-faint' }, hint) : null,
        action || null,
      )

      const paintFoot = () => {
        foot.innerHTML = ''
        if (st.loading || st.error || !st.data) {
          foot.appendChild(h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'))
          return
        }
        const n = st.sel.size
        const total = (st.data.changed || []).length
        foot.appendChild(h('span', { class: 'wd-faint', style: { marginRight: 'auto' } }, total ? `已选 ${n} / ${total} 条可更新` : ''))
        foot.appendChild(h('button', {
          class: 'wd-btn wd-btn-primary',
          disabled: !n || st.applying,
          title: !n ? '先勾选要更新的笔记' : '把勾选的笔记更新为 Zotero 现在的内容（你手动改过的不会动）',
          onClick: applySync,
        }, st.applying ? '正在更新…' : (n ? `更新所选（${n}）` : '更新所选')))
        foot.appendChild(h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'))
      }

      const paint = () => {
        body.innerHTML = ''
        if (st.loading) {
          body.appendChild(h('div', { class: 'wd-empty' }, '正在对照 Zotero 检查项目里的笔记……'))
          paintFoot()
          return
        }
        if (st.error) {
          body.appendChild(h('div', { class: 'wd-err-text' }, st.error))
          paintFoot()
          return
        }
        const d = st.data
        const hasAny = d.changed.length || d.edited.length || d.deleted.length
        body.appendChild(h('div', { class: 'wd-sync-stats' },
          d.changed.length ? chip(d.changed.length, '条有改动', 'accent') : null,
          d.edited.length ? chip(d.edited.length, '条你手动改过（保留你的版本）', 'warn') : null,
          d.deleted.length ? chip(d.deleted.length, '条在 Zotero 里已找不到', 'err') : null,
          d.unchanged ? chip(d.unchanged, '条一致') : null,
          d.failed ? chip(d.failed, '条所属文献抓取失败') : null,
          d.orphaned ? chip(d.orphaned, '条所属文献不在项目里') : null,
        ))
        if (d.errors && d.errors.length) {
          body.appendChild(h('div', { class: 'wd-form-hint' }, `${d.errors.length} 篇文献这次没抓到：${d.errors.slice(0, 3).map(e => e.title || e.key).join('、')}${d.errors.length > 3 ? ' 等' : ''}（这些文献下的笔记没有参与检查）`))
        }
        if (!d.checked && !d.edited.length && !d.deleted.length) {
          body.appendChild(h('div', { class: 'wd-empty' }, d.orphaned ? '项目里来自 Zotero 的笔记所属的文献条目都已经不在项目文献列表里了，没法对照。' : '项目里还没有从 Zotero 采纳的笔记。'))
        } else if (!hasAny) {
          body.appendChild(h('div', { class: 'wd-empty' }, `对照了 ${d.checked} 条来自 Zotero 的笔记，和 Zotero 现在的内容一致，没有需要同步的改动。`))
        }
        if (d.changed.length) {
          const allOn = d.changed.every(r => st.sel.has(r.noteId))
          const toggle = h('button', {
            class: 'wd-linkbtn',
            onClick: () => {
              if (allOn) st.sel.clear()
              else for (const r of d.changed) st.sel.add(r.noteId)
              paint()
            },
          }, allOn ? '取消全选' : '全选')
          body.appendChild(sectionHead(`有改动（${d.changed.length}）`, '勾选后点右下「更新所选」；更新后内容、标题、标签、颜色、页码都会对齐 Zotero', toggle))
          const list = h('div', { class: 'wd-sync-list' }, d.changed.map(changedRow))
          body.appendChild(list)
        }
        if (d.edited.length) {
          body.appendChild(sectionHead(`你手动改过（${d.edited.length}）`, '这些笔记你在写作台里改过，同步不会覆盖它们；想更新可以在笔记里取消手动修改标记，或直接编辑'))
          body.appendChild(h('div', { class: 'wd-sync-list locked' }, d.edited.map(row => h('div', { class: 'wd-sync-row locked' },
            h('span', { class: 'wd-sync-lock', title: '你手动改过，保留你的版本' }, ic('pen', 12)),
            h('div', { class: 'wd-sync-main' },
              h('div', { class: 'wd-sync-head' }, h('span', { class: 'wd-sync-title' }, row.title || '未命名笔记'), ...badges(row)),
              ...changeDetail(row),
            ),
          ))))
        }
        if (d.deleted.length) {
          body.appendChild(sectionHead(`在 Zotero 里已找不到（${d.deleted.length}）`, '批注可能被删了或移出了集合。不会自动删除；不需要的话可在笔记清单里勾选它们，点「退回候选池」或删除'))
          body.appendChild(h('div', { class: 'wd-sync-list locked' }, d.deleted.map(row => h('div', { class: 'wd-sync-row locked' },
            h('span', { class: 'wd-sync-lock' }, ic('warn', 12)),
            h('div', { class: 'wd-sync-main' },
              h('div', { class: 'wd-sync-head' }, h('span', { class: 'wd-sync-title' }, row.title || '未命名笔记'), row.page !== null && row.page !== undefined ? h('span', { class: 'wd-badge' }, 'p.' + row.page) : null),
            ),
          ))))
        }
        paintFoot()
      }

      const applySync = async () => {
        if (st.applying || !st.sel.size) return
        st.applying = true
        paintFoot()
        try {
          const r = await api(`/projects/${pid}/notes/zotero-sync/apply`, { method: 'POST', body: { noteIds: [...st.sel] } })
          try { S.data.notes = (await api(`/projects/${pid}/notes?summary=1`)).notes || S.data.notes } catch { /* ignore */ }
          S.cache.noteFull = {}
          refreshChapterView()
          closeModal(true)
          const parts = [`已更新 ${r.updated} 条笔记`]
          if (r.skipped) parts.push(`跳过 ${r.skipped} 条（你手动改过，或 Zotero 里已找不到）`)
          if (r.errors && r.errors.length) parts.push(`${r.errors.length} 篇文献抓取失败`)
          toast(parts.join('，'))
        } catch (e) {
          st.applying = false
          st.error = '更新失败：' + (e && e.message ? e.message : String(e))
          paint()
        }
      }

      showModal({ title: '同步 Zotero 改动', width: 820, content: body, footer: foot })
      paint()
      api(`/projects/${pid}/notes/zotero-sync/check`, { method: 'POST' })
        .then(d => {
          st.loading = false
          st.data = d
          st.sel = new Set((d.changed || []).map(r => r.noteId))
          paint()
        })
        .catch(e => {
          st.loading = false
          st.error = '检查失败：' + (e && e.message ? e.message : String(e))
          paint()
        })
    }

    /* ───────────────────────── render root ───────────────────────── */

    function captureFocus() {
      const ae = document.activeElement
      if (!ae || !rootEl || !rootEl.contains(ae)) return null
      const key = ae.dataset && ae.dataset.focusKey
      if (!key) return null
      const state = { key, start: null, end: null }
      try { state.start = ae.selectionStart; state.end = ae.selectionEnd } catch { /* ignore */ }
      return state
    }

    function restoreFocus(state) {
      if (!state) return
      const el = rootEl.querySelector(`[data-focus-key="${state.key}"]`)
      if (!el) return
      try {
        el.focus({ preventScroll: true })
        if (state.start !== null && typeof el.setSelectionRange === 'function') {
          el.setSelectionRange(state.start, state.end)
        }
      } catch { /* ignore */ }
    }

    function captureScroll() {
      const map = {}
      if (!rootEl) return map
      for (const el of rootEl.querySelectorAll('[data-scroll-key]')) {
        map[el.dataset.scrollKey] = { top: el.scrollTop, left: el.scrollLeft }
      }
      return map
    }

    function restoreScroll(map) {
      if (!rootEl || !map) return
      for (const el of rootEl.querySelectorAll('[data-scroll-key]')) {
        const v = map[el.dataset.scrollKey]
        if (!v) continue
        if (v.top) el.scrollTop = v.top
        if (v.left) el.scrollLeft = v.left
      }
    }

    const REGION_BUILDERS = {
      lib: () => buildLibraryInner(),
      outline: () => buildOutlineRegion(),
      materials: () => buildMaterialsBody(),
      center: () => [renderRunBar(), renderEditorPane(), renderNotePeekDrawer()],
      history: () => renderVersionsTab(),
      dock: () => (S.ui.dockNote ? buildDockParts(S.data.notes.find(x => x.id === S.ui.dockNote)) : null),
    }

    /** 分区重绘前清掉指向旧节点的缓存（如 AI 预览的流式输出节点、引用选择器）。 */
    const REGION_RESET = {
      center: () => { els.previewText = null; els.previewCount = null; closeCitePicker(); closeSelToolbar(); closeAiPopover() },
    }

    /**
     * 就地重绘某个带 data-region 的分区，保留该分区内的滚动位置与焦点；找不到宿主时回退整树 render()。
     * focusState 省略时自己捕获并还原焦点；refreshRegions() 会先捕获一次、统一在最后还原。
     */
    function refreshRegion(name, focusState) {
      if (!rootEl || disposed) return
      const host = rootEl.querySelector(`[data-region="${name}"]`)
      const build = REGION_BUILDERS[name]
      if (!host || !build) { render(); return }
      closeMenus()
      const ownFocus = focusState === undefined
      const focus = ownFocus ? captureFocus() : focusState
      const scroll = {}
      for (const el of host.querySelectorAll('[data-scroll-key]')) {
        scroll[el.dataset.scrollKey] = { top: el.scrollTop, left: el.scrollLeft }
      }
      const reset = REGION_RESET[name]
      if (reset) reset()
      try {
        host.innerHTML = ''
        appendChildren(host, [build()])
      } catch (e) {
        host.innerHTML = ''
        host.appendChild(h('div', { class: 'wd-loading' }, '界面渲染出错：' + (e && e.message ? e.message : String(e))))
      }
      for (const el of host.querySelectorAll('[data-scroll-key]')) {
        const v = scroll[el.dataset.scrollKey]
        if (!v) continue
        if (v.top) el.scrollTop = v.top
        if (v.left) el.scrollLeft = v.left
      }
      if (ownFocus) restoreFocus(focus)
      // 段落板开合会改变纸面预算：放不下时自动让位（重绘后几何签名不变，不会递归）
      if (applyWidthBudget()) { render(); return }
    }

    /** 依次就地重绘若干分区：只重绘当前存在的分区（宿主不在就跳过），一个都没有才整树 render()。 */
    function refreshRegions(names) {
      if (!rootEl || disposed) return
      const present = names.filter(n => REGION_BUILDERS[n] && rootEl.querySelector(`[data-region="${n}"]`))
      if (!present.length) { render(); return }
      const focus = captureFocus()
      for (const n of present) refreshRegion(n, focus)
      restoreFocus(focus)
    }

    /** 章节相关的变化（选中、增删、移动、定稿、导入、恢复、挂接材料）会波及的分区。 */
    function refreshChapterView() {
      refreshRegions(['outline', 'center', 'materials', 'dock', 'lib'])
    }

    function render() {
      if (!rootEl || disposed) return
      closeMenus()
      closeCitePicker()
      closeSelToolbar()
      closeAiPopover()
      const focus = captureFocus()
      const scroll = captureScroll()
      els.previewText = null
      els.previewCount = null
      try {
        rootEl.innerHTML = ''
        const app = h('div', { class: 'wd-app' },
          renderTopbar(),
          !S.transient.ready
            ? h('div', { class: 'wd-loading' }, '正在加载写作台…')
            : S.transient.initError
              ? h('div', { class: 'wd-loading' }, `初始化失败：${S.transient.initError}`)
              : S.ui.view === 'project' && S.data.project
                ? renderWorkspace()
                : renderHome(),
        )
        app.dataset.bodyFont = S.ui.bodyFont === 'serif' ? 'serif' : 'sans'
        rootEl.appendChild(app)
      } catch (e) {
        rootEl.innerHTML = ''
        rootEl.appendChild(h('div', { class: 'wd-loading' }, '界面渲染出错：' + (e && e.message ? e.message : String(e))))
      }
      restoreScroll(scroll)
      if (S.transient.preview && S.transient.preview.streaming && els.previewText) {
        const pb = els.previewText.parentElement
        if (pb) pb.scrollTop = pb.scrollHeight
      }
      restoreFocus(focus)
      // 整树重绘后旧正文节点已不存在：浮动工具条与 AI 浮层都已收起，等下一次真实选区再出现
      // 窄窗口自动收起/恢复面板：开关有变化时再重绘一次（第二次调用 level 不变，不会递归）
      if (applyNarrowLayout()) queueMicrotask(render)
      // 纸面预算：面板组合把正文挤到最小宽度以下时自动让位（重绘后几何签名不变，不会递归）
      if (applyWidthBudget()) queueMicrotask(render)
    }

    /* ───────────────────────── keyboard shortcuts ───────────────────────── */

    let shortcutsBound = false

    /** 快捷键只在焦点位于写作台内（或没有任何其他元素持有焦点）时生效，避免抢宿主的按键。 */
    function shortcutInScope(e) {
      if (!rootEl || disposed) return false
      const t = e.target
      if (t && t !== document && t !== window && rootEl.contains(t)) return true
      const ae = document.activeElement
      if (ae && ae !== document.body && ae !== document.documentElement) return false
      return rootEl.getClientRects().length > 0
    }

    async function handleShortcut(e) {
      if (!S.transient.ready || S.ui.view !== 'project' || !S.data.project) return
      if (modalStack.length) return
      if (e.defaultPrevented) return
      if (!shortcutInScope(e)) return
      const mod = e.metaKey || e.ctrlKey
      const key = String(e.key || '').toLowerCase()

      // 速读抽屉：Esc 关闭；焦点不在输入框里时 ↑↓←→ 翻上一条 / 下一条
      if (S.transient.peek) {
        if (e.key === 'Escape' && !mod && !e.altKey) { e.preventDefault(); closeNotePeek(); return }
        if (!mod && !e.altKey && !e.shiftKey && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
          const t = e.target
          const typing = t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes(String(t.type || '').toLowerCase()))) || (t && t.isContentEditable)
          if (!typing) {
            e.preventDefault()
            peekStep((e.key === 'ArrowUp' || e.key === 'ArrowLeft') ? -1 : 1)
            return
          }
        }
      }

      if (mod && !e.altKey && key === 's') {
        e.preventDefault()
        if (e.shiftKey) { await createManualVersion(); return }
        const ok = await flushSave()
        toast(ok ? '已保存' : '保存失败', ok ? '' : 'err')
        return
      }
      if (mod && !e.altKey && !e.shiftKey && key === 'e') {
        e.preventDefault()
        exportProject('md')
        return
      }
      if (mod && !e.altKey && !e.shiftKey && key === 'j') {
        e.preventDefault()
        if (!S.ui.selectedChapterId) { toast('先在大纲选择一个章节', 'warn'); return }
        startGenerate(S.ui.selectedChapterId, { mode: 'draft', instruction: S.transient.aiInstruction || '' })
        return
      }
      // ⌘B / ⇧⌘B：展开 / 收起大纲栏、材料栏
      if (mod && !e.altKey && key === 'b') {
        e.preventDefault()
        togglePane(e.shiftKey ? 'right' : 'left')
        return
      }
      // ⌘⇧P / ⌘⇧R：润色 / 修订选中的文字（没有修改要求时，修订会就地弹出输入框）
      if (mod && !e.altKey && e.shiftKey && (key === 'p' || key === 'r')) {
        e.preventDefault()
        if (S.ui.mode !== 'write') { toast('请先切到写作模式', 'warn'); return }
        reviseSelection(key === 'p' ? 'polish' : 'revise')
        return
      }
      // ⌘1 / ⌘2：写作模式 / 资料库（改造方案 §4.9）。宿主如果占用了这两个键（例如切换会话），这里收不到事件。
      const digit = e.code === 'Digit1' || key === '1' ? 1 : e.code === 'Digit2' || key === '2' ? 2 : 0
      if (mod && !e.altKey && !e.shiftKey && digit) {
        e.preventDefault()
        setMode(digit === 1 ? 'write' : 'library')
        return
      }
      // ⌘K 在 DSH 宿主里被「搜索会话」占用，文献选择改用 ⇧⌘K；⌘K 仍保留给不拦截它的宿主。
      if (mod && !e.altKey && key === 'k') {
        e.preventDefault()
        openCitePickerAtCaret()
        return
      }
      if (mod && !e.altKey && !e.shiftKey && (e.code === 'Backslash' || e.key === '\\')) {
        e.preventDefault()
        togglePane('focus')
        return
      }
      if (e.altKey && !mod && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        selectAdjacentChapter(e.key === 'ArrowUp' ? -1 : 1)
      }
    }

    function bindShortcuts() {
      if (shortcutsBound) return
      document.addEventListener('keydown', handleShortcut)
      shortcutsBound = true
    }

    function unbindShortcuts() {
      if (!shortcutsBound) return
      document.removeEventListener('keydown', handleShortcut)
      shortcutsBound = false
    }

    /** 快捷键一览（帮助弹窗用）。 */
    const SHORTCUT_HELP = [
      ['⌘S', '立即保存'],
      ['⇧⌘S', '保存历史版本'],
      ['⌘E', '导出 Markdown'],
      ['⌘J', '为本章生成初稿'],
      ['⌘1 / ⌘2', '写作模式 / 资料库'],
      ['⇧⌘K', '在光标处插入 [[ 并选择文献'],
      ['⌘B / ⇧⌘B', '展开 / 收起大纲栏、材料栏'],
      ['⌘\\', '专注模式'],
      ['⌥↑ / ⌥↓', '上一章 / 下一章'],
      ['⇧⌘P / ⇧⌘R', '润色 / 修订选中的正文'],
      ['大纲行 Enter', '进入正文（⇧Enter 新建同级）'],
      ['大纲行 ⌥↑ / ⌥↓', '章节上移 / 下移'],
      ['大纲行 ↑ / ↓', '切换章节'],
      ['大纲行 Space / ⌘⌫', '折叠 / 删除章节'],
      ['正文 [[', '搜索并插入文献引用'],
      ['段落槽标记', '点击：设为新卡 / 并入已有卡 / 解除对应'],
      ['速读抽屉', 'Esc 关闭；↑ ↓ ← → 翻上一条 / 下一条'],
    ]

    function openShortcutsModal() {
      showModal({
        title: '快捷键',
        width: 460,
        content: h('div', { class: 'wd-shortcut-list' },
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, '快捷键只在焦点位于写作台内、且没有打开弹窗时生效。⌘K 被宿主「搜索会话」占用，插入文献请用 ⇧⌘K；⌘1 / ⌘2 如果被宿主占用（切换会话）不会生效，可改用顶栏的「写作 / 资料库」按钮。⌘B / ⇧⌘B 与 ⇧⌘P / ⇧⌘R 同理：被宿主拦截时改用界面上的按钮（大纲 / 材料栏的折叠按钮、选中文字后的浮动工具条）。'),
          SHORTCUT_HELP.map(([k, label]) => h('div', { class: 'wd-shortcut-row' }, h('kbd', null, k), h('span', null, label)))),
        footer: [h('button', { class: 'wd-btn wd-btn-primary', onClick: () => closeModal() }, '知道了')],
      })
    }

    /* ───────────────────────── mount / dispose ───────────────────────── */

    let accentObserver = null

    /**
     * 宿主主题里的 brand-primary 可能是浅色（深色模式下它等于 label-primary，即近白）。
     * 主按钮用主色做底，文字颜色必须跟着主色亮度走，否则会白底白字。
     */
    function syncAccentContrast() {
      try {
        const scope = (rootEl && (rootEl.querySelector('.wd-app') || rootEl)) || document.body
        if (!scope) return
        const probe = document.createElement('span')
        probe.style.cssText = 'position:absolute;left:-9999px;top:-9999px;visibility:hidden;color:var(--wd-accent)'
        scope.appendChild(probe)
        const color = getComputedStyle(probe).color
        probe.remove()
        const cv = document.createElement('canvas')
        cv.width = cv.height = 1
        const g = cv.getContext('2d', { willReadFrequently: true })
        if (!g) return
        g.fillStyle = color
        g.fillRect(0, 0, 1, 1)
        const d = g.getImageData(0, 0, 1, 1).data
        if (!d[3]) return
        const lin = v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4) }
        const lum = 0.2126 * lin(d[0]) + 0.7152 * lin(d[1]) + 0.0722 * lin(d[2])
        const next = lum > 0.4 ? '#0f1115' : '#ffffff'
        const de = document.documentElement
        if (de.style.getPropertyValue('--wd-on-accent') !== next) de.style.setProperty('--wd-on-accent', next)
      } catch { /* 保持默认白字 */ }
    }

    function watchAccentContrast() {
      if (accentObserver) return
      try {
        accentObserver = new MutationObserver(() => syncAccentContrast())
        const opts = { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] }
        accentObserver.observe(document.documentElement, opts)
        if (document.body) accentObserver.observe(document.body, opts)
      } catch { accentObserver = null }
      const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)')
      if (mq && mq.addEventListener) mq.addEventListener('change', () => syncAccentContrast())
    }

    /* ───────────────────────── narrow layout ───────────────────────── */
    let resizeTimer = null
    let resizeObserver = null

    /** 重新读了偏好 / 切换项目后调用：下一次渲染按当前宽度重新写 data-narrow（applyNarrowLayout 每次都会比对当前值）。 */
    function invalidateNarrowLayout() { /* applyNarrowLayout 已按当前宽度比对，无需额外失效 */ }

    /**
     * 窄窗口：按插件面板的实际宽度写 data-narrow（1 ≤940，2 ≤760），只做 CSS 层的收紧
     * （内边距、字号、资料库主从栏合并等）。面板的开关与宽度交给纸面预算（19i-pane-resize.js）统一决定，
     * 这里不再自动收栏——两套阈值同时管一件事，会在常见宽度（1100 上下）来回跳。
     * 返回是否改动了状态（只影响 data-narrow / data-flush，不需要重绘）。
     */
    function applyNarrowLayout() {
      const w = (rootEl && rootEl.clientWidth) || window.innerWidth || 0
      const level = w < 760 ? 2 : w < 940 ? 1 : 0
      if (rootEl) {
        const cur = rootEl.getAttribute('data-narrow')
        const next = level ? String(level) : null
        if (cur !== next) { if (next) rootEl.setAttribute('data-narrow', next); else rootEl.removeAttribute('data-narrow') }
        // 宿主收起侧栏时，写作台面板贴到窗口左缘：左上角是宿主的红绿灯 + 侧栏开关 / 新建会话按钮，
        // 顶栏要往下让位，否则「写作台」和项目下拉会和它们叠在一起。
        let flush = false
        try { flush = rootEl.getBoundingClientRect().left < 16 } catch { flush = false }
        if (flush) rootEl.setAttribute('data-flush', '1'); else rootEl.removeAttribute('data-flush')
      }
      return false
    }

    function onWindowResize() {
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        applyNarrowLayout()
        if (applyWidthBudget()) render()
        // 宽度变化会改变正文折行：镜像层（引用胶囊 / 段落槽标记）需要重新对齐
        else if (typeof scheduleMirrorRefresh === 'function') scheduleMirrorRefresh()
      }, 150)
    }

    function mountApp(el) {
      rootEl = el
      rootEl.innerHTML = ''
      rootEl.appendChild(h('div', { class: 'wd-app' }, h('div', { class: 'wd-loading' }, '正在加载写作台…')))
      syncAccentContrast()
      watchAccentContrast()
      bindShortcuts()
      window.addEventListener('resize', onWindowResize)
      // 面板从隐藏变为显示、或宿主改动了面板宽度时不会触发 window resize，这里一并监听。
      try {
        if (typeof ResizeObserver !== 'undefined') { resizeObserver = new ResizeObserver(onWindowResize); resizeObserver.observe(rootEl) }
      } catch { resizeObserver = null }
      bootstrap()
      return {
        dispose() {
          disposed = true
          if (accentObserver) { try { accentObserver.disconnect() } catch { /* ignore */ } accentObserver = null }
          unbindShortcuts()
          window.removeEventListener('resize', onWindowResize)
          if (resizeObserver) { try { resizeObserver.disconnect() } catch { /* ignore */ } resizeObserver = null }
          clearTimeout(resizeTimer)
          if (historyEsc) { document.removeEventListener('keydown', historyEsc, true); historyEsc = null }
          clearTimeout(saveTimer)
          clearTimeout(toastTimer)
          if (S.transient.abort) { try { S.transient.abort.abort() } catch { /* ignore */ } }
          closeAllModals()
          const host = document.getElementById('wd-toasts')
          if (host) host.remove()
          rootEl = null
        },
      }
    }

    /* ───────────────────────── React components ───────────────────────── */

    function WritingDeskPage() {
      const hostRef = React.useRef(null)
      React.useEffect(() => {
        const el = hostRef.current
        if (!el) return undefined
        const app = mountApp(el)
        return () => { if (app) app.dispose() }
      }, [])
      return React.createElement('div', { className: 'wd-root', ref: hostRef })
    }

    function WritingDeskIcon(props) {
      const size = (props && props.size) || 20
      return React.createElement('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        React.createElement('path', { d: 'M4.5 5.2A2.2 2.2 0 0 1 6.7 3H19v15.5H6.7a2.2 2.2 0 0 0-2.2 2.2z' }),
        React.createElement('path', { d: 'M4.5 20.7A2.2 2.2 0 0 1 6.7 18.5H19' }),
        React.createElement('path', { d: 'M9 7.4l4.6 4.6-1.7 1.7-4.6-4.6z' }),
        React.createElement('path', { d: 'M8.2 8.2l1.7 1.7' }),
      )
    }

    /* ───────────────────────── plugin entry ───────────────────────── */

    function apply(ctx) {
      const slots = ctx.slots
      ctx.effect(() => {
        const style = document.createElement('style')
        style.id = 'wd-styles'
        style.textContent = STYLE_SHEET
        document.head.appendChild(style)
        return () => { style.remove() }
      }, 'writing-desk: styles')

      slots.inject('sidebar.panellist', () =>
        slots.register({ name: 'sidebar.panellist', id: 'writing-desk', order: 70, label: '写作台' }, WritingDeskIcon))

      slots.inject('main', () =>
        slots.register({ name: 'main', key: 'writing-desk' }, WritingDeskPage))
    }

    exports.name = 'writing-desk'
    exports.inject = inject
    exports.apply = apply

    return module.exports
  },
})
