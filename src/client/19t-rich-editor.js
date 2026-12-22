/* ───────────────────────── rich text editor lifecycle / note toolbar (P0–P1) ───────────────────────── */

/*
 * ProseMirror 运行时由 scripts/editor-bundle.mjs 用 esbuild 打成 IIFE，嵌在 client.js 的闭包变量
 * __WD_RICH_EDITOR__ 里；这里只做生命周期管理、错误保护和笔记详情页的轻工具条。
 * 纯 Node 测试加载源码模块时没有该变量：richEditorRuntime() 返回 null，调用方退回纯文本编辑器。
 */

const richEditorHandles = new Set()

function richEditorRuntime() {
  try {
    if (typeof __WD_RICH_EDITOR__ !== 'undefined' && __WD_RICH_EDITOR__) return __WD_RICH_EDITOR__
  } catch { /* ignore */ }
  return null
}

function richEditorAvailable() { return !!richEditorRuntime() }

function ensureKatexCss() {
  try {
    if (typeof document === 'undefined' || document.getElementById('wd-katex-css')) return
    const head = document.head || document.documentElement
    // 样式表由本地服务端按需下发（GET /assets/katex.css，字体内联），client.js 不再携带 400KB+ 的 CSS。
    if (typeof BASE !== 'undefined' && BASE) {
      const link = document.createElement('link')
      link.id = 'wd-katex-css'
      link.rel = 'stylesheet'
      link.href = `${BASE}/assets/katex.css`
      head.appendChild(link)
      return
    }
    if (typeof __WD_KATEX_CSS === 'undefined' || !__WD_KATEX_CSS) return
    const style = document.createElement('style')
    style.id = 'wd-katex-css'
    style.textContent = __WD_KATEX_CSS
    head.appendChild(style)
  } catch { /* ignore */ }
}

/** 文档里真的出现公式节点才挂 KaTeX 样式表，不写公式的项目不付这笔请求与解析成本。 */
function ensureKatexCssIfMath(dom) {
  if (!dom || typeof dom.querySelector !== 'function') return
  if (dom.querySelector('[data-math-tex], .wd-rd-math, .wd-rd-mathblock')) ensureKatexCss()
}

function mountRichEditor(mount, opts) {
  const rt = richEditorRuntime()
  if (!rt || !mount) return null
  try {
    let handle = null
    handle = rt.createRichEditor({
      mount,
      ...opts,
      // #8 智能引号：默认跟随应用偏好（可在 设置 → 编辑器 关闭）；调用方显式传入时优先
      smartQuotes: opts.smartQuotes || (() => { try { return typeof appPref !== 'function' || appPref('smartQuotes', true) !== false } catch { return true } }),
      readOnly: opts.readOnly === true || !!(S.data.project && S.data.project.archivedAt),
      onChange(...args) {
        if (handle && handle.view) ensureKatexCssIfMath(handle.view.dom)
        if (typeof opts.onChange === 'function') return opts.onChange(...args)
      },
      onMathEdit: opts.onMathEdit || ((node, pos) => editRichMathAt(handle, node, pos)),
    })
    if (handle) {
      richEditorHandles.add(handle)
      ensureKatexCssIfMath(handle.view && handle.view.dom)
      hydrateRichMedia(handle.view && handle.view.dom)
      // 外部 setDoc（AI 应用、结构同步等）会整篇重建 DOM，引用节点会退回原始 [key]；统一在这里补一次渲染
      if (typeof handle.setDoc === 'function') {
        const rawSetDoc = handle.setDoc.bind(handle)
        handle.setDoc = nextDoc => {
          rawSetDoc(nextDoc)
          try { hydrateRichMedia(handle.view && handle.view.dom) } catch { /* ignore */ }
        }
      }
    }
    return handle
  } catch (e) {
    console.error('[writing-desk] rich editor mount failed', e)
    return null
  }
}

function mountCommentNoteEditor(mount, opts = {}) {
  const rt = richEditorRuntime()
  if (!rt || !mount || typeof rt.createCommentEditor !== 'function') return null
  try { return rt.createCommentEditor({ mount, ...opts }) } catch (e) { console.error('[writing-desk] comment editor mount failed', e); return null }
}

/** 销毁容器内（或全部）编辑实例；整树重绘 / refreshRegion 清理 DOM 前调用，防止监听泄漏。 */
function releaseRichEditorHandle(handle) {
  if (!handle) return
  if (typeof closeRichInlineCitePop === 'function') { try { closeRichInlineCitePop(handle) } catch { /* ignore */ } }
  try { handle.destroy() } catch { /* ignore */ }
  richEditorHandles.delete(handle)
  if (typeof boardPlanForgetHandle === 'function') { try { boardPlanForgetHandle(handle) } catch { /* ignore */ } }
  if (typeof unregisterRichChapterHandle === 'function') { try { unregisterRichChapterHandle(handle) } catch { /* ignore */ } }
}

function destroyRichEditors(container) {
  for (const handle of Array.from(richEditorHandles)) {
    const dom = handle && handle.view && handle.view.dom
    if (container && dom && !container.contains(dom)) continue
    releaseRichEditorHandle(handle)
  }
}

function execRichEditorCommand(handle, name, arg) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view) return false
  try { return rt.execRichCommand(handle.view, name, arg) } catch { return false }
}

function richEditorActiveState(handle) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view) return {}
  try { return rt.richActiveState(handle.view) || {} } catch { return {} }
}

function richEditorTableInfo(handle) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.richTableInfo !== 'function') return { inTable: false, canMerge: false, canSplit: false, cells: 0 }
  try { return rt.richTableInfo(handle.view) || { inTable: false, canMerge: false, canSplit: false, cells: 0 } } catch { return { inTable: false, canMerge: false, canSplit: false, cells: 0 } }
}

function richEditorCanUndo(handle) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.richCanUndo !== 'function') return false
  try { return !!rt.richCanUndo(handle.view) } catch { return false }
}

function richEditorCanRedo(handle) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.richCanRedo !== 'function') return false
  try { return !!rt.richCanRedo(handle.view) } catch { return false }
}

/** 在编辑器当前选区末尾插入注释锚点 / 文献引用节点（不改动选中的文字）。 */
function insertRichEditorMarker(handle, type, attrs, pos) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.insertRichMarker !== 'function') return false
  try { return !!rt.insertRichMarker(handle.view, type, attrs, pos) } catch { return false }
}

/** 删除规划稿里指定 id 的笔记链接节点。 */
function removeRichEditorNoteRefs(handle, ids) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.removeRichNoteRefs !== 'function') return false
  try { return !!rt.removeRichNoteRefs(handle.view, ids) } catch { return false }
}

/** 在当前顶层块之后插入块级学术对象（如图题 figure）。 */
/** 在编辑器当前位置（或指定位置）插入纯文本段落，不加引用块 / Markdown 符号。 */
function insertRichEditorPlainText(handle, text, pos) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.insertRichPlainText !== 'function') return false
  try { return !!rt.insertRichPlainText(handle.view, text, pos) } catch { return false }
}

/** 插入纯文本并在末尾追加文献引用节点（批注拖入 = 摘录 + 自动引用）。 */
function insertRichEditorTextWithCitation(handle, text, citationAttrs, pos) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.insertRichTextWithCitation !== 'function') return false
  try { return !!rt.insertRichTextWithCitation(handle.view, text, citationAttrs, pos) } catch { return false }
}

/** 批次 11：在光标 / 指定位置一次插入多个块（段落 + figure），用于带 Zotero 截图的笔记整条插入。 */
function insertRichEditorBlocks(handle, blocks, pos) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.insertRichBlocks !== 'function') return false
  try { return !!rt.insertRichBlocks(handle.view, blocks, pos) } catch { return false }
}

function insertRichEditorBlock(handle, type, attrs) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.insertRichBlock !== 'function') return false
  try { return !!rt.insertRichBlock(handle.view, type, attrs) } catch { return false }
}

/** 笔记编辑区上方的轻量格式工具条（粗体 / 斜体 / 标题 / 引用 / 列表 / 链接 / 清除）。 */
function buildRichNoteToolbar(st, opts = {}) {
  const mk = (cmd, label, title, iconName) => {
    const b = h('button', {
      type: 'button',
      class: 'wd-rich-tool' + (iconName ? ' wd-rich-tool-ico' : ''),
      'data-rich-cmd': cmd,
      title,
      'aria-label': title,
      onClick: async () => {
        const handle = st && st._richEditor
        if (!handle) return
        if (cmd === 'link') {
          const href = await promptDialog({
            title: '插入链接',
            label: '链接地址（以 https://、http:// 或 mailto: 开头）',
            placeholder: 'https://',
            defaultValue: 'https://',
            multiline: false,
            confirmText: '应用链接',
          })
          if (!href) return
          const trimmed = String(href).trim()
          if (!/^(https?:\/\/|mailto:)/i.test(trimmed)) { toast('只支持 https://、http:// 或 mailto: 链接', 'err'); return }
          execRichEditorCommand(handle, 'link', trimmed)
        } else {
          execRichEditorCommand(handle, cmd)
        }
        if (opts.onPainted) opts.onPainted()
        try { handle.focus() } catch { /* ignore */ }
      },
    }, iconName ? ic(iconName, 13) : label)
    // 点工具条不抢走编辑器里的选区
    b.addEventListener('mousedown', e => e.preventDefault())
    return b
  }
  const sep = () => h('span', { class: 'wd-rich-sep', 'aria-hidden': 'true' })
  const bar = h('div', { class: 'wd-rich-toolbar', role: 'toolbar', 'aria-label': '笔记格式工具' },
    mk('bold', 'B', '加粗（⌘B）'),
    mk('italic', 'I', '斜体（⌘I）'),
    sep(),
    mk('h2', 'H2', '二级标题'),
    mk('h3', 'H3', '三级标题'),
    sep(),
    mk('quote', '引用', '引用块'),
    sep(),
    mk('bullet', '• 列表', '无序列表'),
    mk('ordered', '1. 列表', '有序列表'),
    sep(),
    mk('link', null, '插入或切换链接（⌘K）', 'link'),
    mk('clear', null, '清除格式', 'clearFormat'),
  )
  const paint = () => {
    const active = richEditorActiveState(st && st._richEditor)
    for (const btn of bar.querySelectorAll('[data-rich-cmd]')) {
      const k = btn.getAttribute('data-rich-cmd')
      const map = { bold: 'strong', italic: 'em', h2: 'h2', h3: 'h3', quote: 'quote', bullet: 'bullet', ordered: 'ordered', link: 'link' }
      const on = !!(active && map[k] && active[map[k]])
      btn.classList.toggle('on', on)
      btn.setAttribute('aria-pressed', on ? 'true' : 'false')
    }
  }
  return { el: bar, paint }
}

/** 用 KaTeX 渲染展示 HTML 中的公式占位（0.9a 笔记卡片、导出预览等非 ProseMirror 场景）。 */
function hydrateRichMath(root) {
  ensureKatexCss()
  if (!root || typeof root.querySelectorAll !== 'function') return
  const rt = richEditorRuntime()
  if (!rt || typeof rt.renderRichMathHtml !== 'function') return
  for (const el of root.querySelectorAll('[data-math-tex]')) {
    const tex = el.getAttribute('data-math-tex') || ''
    const display = el.getAttribute('data-math-display') === '1'
    el.innerHTML = rt.renderRichMathHtml(tex, display)
  }
}

/** 大纲规划稿里的引用 key（按大纲顺序、planDoc 节点与旧 plan 文本都收），给 GB/T 编号兜底用。 */
function planCitationKeysInOutline() {
  const out = []
  const seen = new Set()
  const pushKey = raw => {
    for (const k of String(raw || '').split(/[,，;；\s]+/).map(s => s.trim()).filter(Boolean)) {
      if (!seen.has(k)) { seen.add(k); out.push(k) }
    }
  }
  const scanDoc = nodes => {
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (!n || typeof n !== 'object') continue
      if (n.type === 'citation') pushKey(n.attrs && n.attrs.key)
      if (Array.isArray(n.content)) scanDoc(n.content)
    }
  }
  const walk = arr => {
    for (const node of Array.isArray(arr) ? arr : []) {
      if (!node) continue
      if (node.planDoc && typeof node.planDoc === 'object') scanDoc(node.planDoc.content)
      const re = /\[\[cite:([^\[\]\n]+)\]\]/g
      let m
      while ((m = re.exec(String(node.plan || '')))) pushKey(m[1])
      walk(node.children)
    }
  }
  try { walk(S.data.outline || []) } catch { /* ignore */ }
  return out
}

/** 为公式和图片图题补上运行时渲染：公式用 KaTeX，图片通过当前项目的资料原始地址加载。 */
function richCitationOptions() {
  const numbers = typeof buildCitationNumberMap === 'function' ? buildCitationNumberMap(S.data.outline || []) : new Map()
  // 规划稿里的引用不计入正文编号：正文编号算完后，再给只出现在规划稿里的文献顺延编号（不改变章节原有编号）
  try {
    let next = 0
    for (const v of numbers.values()) if (v > next) next = v
    for (const key of planCitationKeysInOutline()) if (key && !numbers.has(key)) numbers.set(key, ++next)
  } catch { /* ignore */ }
  return {
    styleKey: S.data.project && S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714',
    refs: (S.data.refs || []).filter(r => r && r.status !== 'missing'),
    numbers,
  }
}

/** 预览区（AI 生成 / 修订）用的编号表：把当前章节的待预览正文临时放进大纲顺序里计算编号。 */
function previewCitationNumberMap(chapterId, previewText, fullDraft) {
  if (typeof citationMarkerParts !== 'function') return new Map()
  const map = new Map()
  let n = 0
  const scan = draft => {
    const re = /\[\[cite:([^\]]+)\]\]/g
    let m
    while ((m = re.exec(String(draft || '')))) {
      for (const key of citationMarkerParts(m[1]).keys) {
        if (key && !map.has(key)) map.set(key, ++n)
      }
    }
  }
  const walk = arr => {
    for (const node of Array.isArray(arr) ? arr : []) {
      if (!node) continue
      scan(node.id === chapterId && typeof fullDraft === 'string' ? fullDraft : (node.id === chapterId ? previewText : node.draft))
      if (Array.isArray(node.children)) walk(node.children)
    }
  }
  walk(S.data.outline || [])
  return map
}

/** 预览文本如果被採用后，本章正文会变成什么样（用来让预览里的引用编号与最终正文一致）。 */
function previewFullDraft(p) {
  if (!p) return ''
  const raw = String(p.text || '')
  if (p.kind === 'revise' && typeof p.draftAtRequest === 'string' && p.start != null && p.end != null) {
    return p.draftAtRequest.slice(0, p.start) + raw + p.draftAtRequest.slice(p.end)
  }
  const hit = findChapter(S.data.outline || [], p.chapterId)
  const old = hit ? String(hit.node.draft || '') : ''
  if (p.kind === 'generate' && p.mode === 'continue') return old + (old && raw ? '\n\n' : '') + raw
  return raw
}

/**
 * AI 预览文本的显示格式：[[cite:...]] 按当前项目的引用样式渲染（GB/T 编号或 APA 作者—年份），
 * 流式输出末尾尚未闭合的引用标记先隐藏，闭合后再按样式出现。
 */
function formatCitationPreviewText(text, chapterId, fullDraft) {
  const raw = String(text == null ? '' : text)
  if (typeof formatCitationMarkersInText !== 'function') return raw
  const clean = raw.replace(/\[\[cite:[^\[\]\n]*$/, '')
  const styleKey = S.data.project && S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
  const refs = Array.isArray(S.data.refs) ? S.data.refs.filter(r => r && r.status !== 'missing') : []
  const numbers = previewCitationNumberMap(chapterId, raw, fullDraft)
  try { return formatCitationMarkersInText(clean, { styleKey, refs, numbers }) } catch { return clean }
}

function hydrateRichCitations(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return
  const nodes = root.querySelectorAll('.wd-rd-cite[data-cite-key]')
  if (!nodes.length) return
  const opts = richCitationOptions()
  for (const el of nodes) {
    const raw = el.getAttribute('data-cite-key') || ''
    const prefix = el.getAttribute('data-cite-prefix') || ''
    const suffix = el.getAttribute('data-cite-suffix') || ''
    const locator = el.getAttribute('data-cite-locator') || ''
    const rendered = typeof formatCitationPreview === 'function'
      ? formatCitationPreview(raw, { ...opts, prefix, suffix, locator })
      : (prefix + raw + suffix + locator)
    el.textContent = rendered
    el.title = `文献引用：${rendered}（点击可编辑）`
    el.setAttribute('data-cite-rendered', '1')
  }
}

function refreshRichCitationsInDom() {
  try { hydrateRichCitations(document) } catch { /* ignore */ }
}

/* 正文图片：raw 路由要求鉴权，直接写 img.src 会被 401 拒绝；统一走 api(raw) 取 blob 再显示。
 * blob URL 按「项目 + 文件」缓存，题注编辑等操作重建 DOM 后可立即恢复，不闪断也不重复请求。 */
let richMediaBlobProject = ''
const richMediaBlobCache = new Map()

function resetRichMediaBlobCache(pid) {
  if (richMediaBlobProject === pid) return
  for (const item of richMediaBlobCache.values()) {
    if (item && item.url) { try { URL.revokeObjectURL(item.url) } catch { /* ignore */ } }
  }
  richMediaBlobCache.clear()
  richMediaBlobProject = pid
}

function richMediaBlobEntry(pid, fid) {
  if (!pid || !fid) return null
  resetRichMediaBlobCache(pid)
  const key = pid + ':' + fid
  let entry = richMediaBlobCache.get(key)
  if (entry) return entry
  entry = { url: '', promise: null }
  entry.promise = (async () => {
    const res = await api(`/projects/${pid}/files/${fid}/raw`, { raw: true })
    const blob = await res.blob()
    if (richMediaBlobProject !== pid) throw new Error('项目已切换')
    if (!blob || !blob.size) throw new Error('图片内容为空')
    const url = URL.createObjectURL(blob)
    entry.url = url
    return url
  })().catch(err => {
    if (richMediaBlobCache.get(key) === entry) richMediaBlobCache.delete(key)
    throw err
  })
  richMediaBlobCache.set(key, entry)
  return entry
}

function markRichImageMissing(img, msg) {
  try {
    img.removeAttribute('src')
    img.classList.remove('is-loading')
    img.classList.add('is-missing')
    img.alt = msg || '图片缺失'
    img.setAttribute('data-rich-file', img.getAttribute('data-file-id') || '')
    if (img.parentElement) img.parentElement.setAttribute('data-missing-image', '1')
  } catch { /* ignore */ }
}

function hydrateRichMedia(root) {
  hydrateRichMath(root)
  hydrateRichCitations(root)
  if (!root || typeof root.querySelectorAll !== 'function') return
  const pid = (S.data && S.data.project && S.data.project.id) || ''
  if (pid) resetRichMediaBlobCache(pid)
  for (const img of root.querySelectorAll('img.wd-rd-figure-img[data-file-id]')) {
    const fid = img.getAttribute('data-file-id') || ''
    if (!fid) continue
    if (img.getAttribute('data-rich-file') === fid && img.getAttribute('src')) continue
    if (img.getAttribute('data-rich-file') === fid && img.classList.contains('is-loading')) continue
    if (img.getAttribute('data-rich-file') === fid && img.classList.contains('is-missing')) continue
    const file = (S.data.files || []).find(f => f.id === fid)
    if (!file || file.kind !== 'image') { markRichImageMissing(img, '图片缺失'); continue }
    const entry = richMediaBlobEntry(pid, fid)
    if (!entry) { markRichImageMissing(img, '图片缺失'); continue }
    img.setAttribute('data-rich-file', fid)
    const fig = img.closest ? img.closest('figure.wd-rd-figure') : null
    const caption = fig ? (fig.getAttribute('data-figure-caption') || '') : ''
    const altText = caption || file.name || ''
    if (entry.url) {
      if (img.getAttribute('src') !== entry.url) img.src = entry.url
      img.alt = altText
      img.classList.remove('is-loading', 'is-missing')
      if (img.parentElement) img.parentElement.removeAttribute('data-missing-image')
      continue
    }
    img.classList.add('is-loading')
    img.classList.remove('is-missing')
    img.removeAttribute('src')
    img.alt = ''
    entry.promise.then(url => {
      if (!img.isConnected) return
      if ((img.getAttribute('data-file-id') || '') !== fid) return
      const liveFig = img.closest ? img.closest('figure.wd-rd-figure') : null
      const liveCap = liveFig ? (liveFig.getAttribute('data-figure-caption') || '') : caption
      img.src = url
      img.alt = liveCap || file.name || ''
      img.classList.remove('is-loading')
      img.classList.remove('is-missing')
      if (img.parentElement) img.parentElement.removeAttribute('data-missing-image')
    }).catch(() => {
      if (!img.isConnected) return
      if ((img.getAttribute('data-file-id') || '') !== fid) return
      markRichImageMissing(img, '图片加载失败')
    })
  }
}

function updateRichEditorMath(handle, pos, tex) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.updateRichMath !== 'function') return false
  try { return !!rt.updateRichMath(handle.view, pos, tex) } catch { return false }
}

function editRichMathAt(handle, node, pos) {
  if (!handle || !node) return
  const display = node.type && node.type.name === 'math_block'
  const current = String(node.attrs && node.attrs.tex || '')
  promptDialog({
    title: display ? '编辑公式块' : '编辑行内公式',
    label: 'LaTeX 公式（支持 x^2、\\frac{a}{b}、\\int_0^1 等标准写法）',
    placeholder: display ? '\\sum_{i=1}^{n} a_i' : 'x^2 + y^2',
    defaultValue: current,
    multiline: true,
    confirmText: '应用公式',
  }).then(tex => {
    if (tex === null || tex === undefined) return
    const next = String(tex).trim()
    if (!next) { toast('公式内容不能为空', 'warn'); return }
    if (updateRichEditorMath(handle, pos, next)) {
      try { handle.focus() } catch { /* ignore */ }
    }
  }).catch(() => {})
}

function insertRichEditorTable(handle, rows, cols) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.insertRichTable !== 'function') return false
  try { return !!rt.insertRichTable(handle.view, rows, cols) } catch { return false }
}

function richEditorInTable(handle) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.richInTable !== 'function') return false
  try { return !!rt.richInTable(handle.view) } catch { return false }
}

/** 在当前表格下方插入或打开表注原位编辑（光标需在表格内）。 */
function insertRichEditorTableNote(handle, attrs) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.insertRichTableNote !== 'function') return false
  try { return !!rt.insertRichTableNote(handle.view, attrs || {}) } catch { return false }
}

function openRichEditorCaption(handle, kind, id) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.openRichCaptionEditor !== 'function') return false
  try { return !!rt.openRichCaptionEditor(handle.view, kind, id) } catch { return false }
}

function locateRichEditorMarker(handle, dom, type) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.locateRichMarkerDom !== 'function') return -1
  try { return Number(rt.locateRichMarkerDom(handle.view, dom, type)) || -1 } catch { return -1 }
}

/** 按节点类型 + 属性找到 marker（如注释标记），把编辑器选区放到它后面并滚动到视口中间。 */
function focusRichEditorMarker(handle, type, attrs) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.focusRichMarker !== 'function') return false
  try { return !!rt.focusRichMarker(handle.view, type, attrs || {}) } catch { return false }
}

function updateRichEditorMarker(handle, pos, type, attrs) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.updateRichMarker !== 'function') return false
  try { return !!rt.updateRichMarker(handle.view, pos, type, attrs) } catch { return false }
}

function removeRichEditorMarkerByAttrs(handle, type, attrs) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.removeRichMarkerByAttrs !== 'function') return false
  try { return !!rt.removeRichMarkerByAttrs(handle.view, type, attrs) } catch { return false }
}

function appendRichEditorCitationKey(handle, pos, key) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.appendRichCitationKey !== 'function') return false
  try { return rt.appendRichCitationKey(handle.view, pos, key) } catch { return false }
}

/** 把编辑器里 [from, to) 的触发串（`[[查询` / `@查询`）替换成文献引用节点；返回最终 key 串或 ''。 */
function replaceRichEditorRangeWithCitation(handle, from, to, keys) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.insertRichCitationAtRange !== 'function') return ''
  try { return String(rt.insertRichCitationAtRange(handle.view, from, to, keys) || '') } catch { return '' }
}

function findRichEditorMatches(handle, query) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.findRichMatches !== 'function') return []
  try { return rt.findRichMatches(handle.view, query) || [] } catch { return [] }
}
function highlightRichEditorSearch(handle, query, active, matches) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.highlightRichSearch !== 'function') return
  try { rt.highlightRichSearch(handle.view, query, active, matches) } catch { /* ignore */ }
}
function selectRichEditorRange(handle, from, to, isAtom) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.selectRichRange !== 'function') return false
  try { return !!rt.selectRichRange(handle.view, from, to, isAtom) } catch { return false }
}
function replaceRichEditorRange(handle, from, to, text) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.replaceRichRange !== 'function') return false
  try { return !!rt.replaceRichRange(handle.view, from, to, text) } catch { return false }
}
function replaceAllRichEditorText(handle, query, replacement) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt.replaceAllRichText !== 'function') return 0
  try { return Number(rt.replaceAllRichText(handle.view, query, replacement)) || 0 } catch { return 0 }
}
