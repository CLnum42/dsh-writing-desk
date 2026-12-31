/* ───────────────────────── rich text editor lifecycle / note toolbar (P0–P1) ───────────────────────── */

/*
 * ProseMirror 运行时由 scripts/editor-bundle.mjs 用 esbuild 打成 IIFE，嵌在 client.js 的闭包变量
 * __WD_RICH_EDITOR__ 里；这里只做生命周期管理、错误保护和笔记详情页的轻工具条。
 * 纯 Node 测试加载源码模块时没有该变量：richEditorRuntime() 返回 null，调用方退回纯文本编辑器。
 */

function richEditorRuntime() {
  try {
    if (typeof __wdRichEditorEnsure === 'function') __wdRichEditorEnsure() // 生产产物里 ProseMirror 运行时是延迟求值工厂；纯源码测试环境没有该函数
    if (typeof __WD_RICH_EDITOR__ !== 'undefined' && __WD_RICH_EDITOR__) {
      if (typeof __WD_RICH_EDITOR__.setEditorTranslator === 'function') __WD_RICH_EDITOR__.setEditorTranslator(tr)
      return __WD_RICH_EDITOR__
    }
  } catch { /* ignore */ }
  return null
}

function richEditorAvailable() { return !!richEditorRuntime() }

/**
 * 调用 ProseMirror 运行时桥接方法的统一入口：取运行时、判实例 / 视图 / 方法是否存在、try/catch 兜底。
 * 各包装函数只声明自己的方法名、参数、默认值与可选转换；默认返回对象不要共享同一引用。
 */
function callRichEditor(handle, method, args = [], fallback, coerce) {
  const rt = richEditorRuntime()
  if (!rt || !handle || !handle.view || typeof rt[method] !== 'function') return fallback
  try {
    const value = rt[method](handle.view, ...(args || []))
    return typeof coerce === 'function' ? coerce(value) : value
  } catch { return fallback }
}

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
    const { onRelease, ...editorOpts } = opts || {}
    const readOnly = opts.readOnly === true || !!(S.data.project && S.data.project.archivedAt)
    handle = rt.createRichEditor({
      mount,
      ...editorOpts,
      writingLanguage: writingLanguageIsEnglish() ? 'en' : 'zh',
      // #8 智能引号：默认跟随应用偏好（可在 设置 → 编辑器 关闭）；调用方显式传入时优先
      smartQuotes: opts.smartQuotes === undefined ? (() => { try { return appPref('smartQuotes', true) !== false } catch { return true } }) : opts.smartQuotes,
      readOnly,
      onChange(...args) {
        if (handle && handle.view) ensureKatexCssIfMath(handle.view.dom)
        if (typeof opts.onChange === 'function') return opts.onChange(...args)
      },
      // 只读（归档项目 / ③ 右栏大纲规划只读查看）下双击公式也不进入编辑
      onMathEdit: readOnly ? undefined : (opts.onMathEdit || ((node, pos) => editRichMathAt(handle, node, pos))),
      // 富文本内按 Esc：ProseMirror 会 preventDefault（document 冒泡监听会跳过），因此由键位直接交给专注模式分层退出
      onEscape: typeof editorOpts.onEscape === 'function' ? editorOpts.onEscape : (() => { try { focusHandleEscape({}) } catch { /* ignore */ } }),
    })
    if (handle) {
      if (typeof onRelease === 'function') handle._wdOnRelease = onRelease
      S.transient.richEditorHandles.add(handle)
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
  { try { closeRichInlineCitePop(handle) } catch { /* ignore */ } }
  try { handle.destroy() } catch { /* ignore */ }
  S.transient.richEditorHandles.delete(handle)
  { try { if (typeof handle._wdOnRelease === 'function') handle._wdOnRelease(handle) } catch { /* ignore */ } }
}

function destroyRichEditors(container, except) {
  for (const handle of Array.from(S.transient.richEditorHandles)) {
    if (except && except.has && except.has(handle)) continue; const dom = handle && handle.view && handle.view.dom
    if (container && dom && !container.contains(dom)) continue
    releaseRichEditorHandle(handle)
  }
}

/**
 * 服务端返回的整棵大纲替换本地状态前调用：释放正在挂载的章节富文本编辑器。
 * refreshRegion 默认会把中栏里的编辑器 DOM 原样搬进新宿主（保留撤销栈），但实例绑的是旧章节对象；
 * 不先释放，界面仍显示旧正文，之后输入会写进已脱离 S.data.outline 的旧节点而被当作「无改动」丢弃。
 */
function releaseLiveRichChapterEditors() {
  try {
    const eds = S.transient.richChapterEditors
    if (!eds || typeof eds.forEach !== 'function') return
    for (const en of Array.from(eds.values())) { if (en && en.handle) releaseRichEditorHandle(en.handle) }
  } catch { /* ignore */ }
}

function execRichEditorCommand(handle, name, arg) {
  return callRichEditor(handle, 'execRichCommand', [name, arg], false)
}

function richEditorActiveState(handle) {
  return callRichEditor(handle, 'richActiveState', [], {}, value => value || {})
}

function richEditorTableInfo(handle) {
  const empty = () => ({ inTable: false, canMerge: false, canSplit: false, cells: 0 })
  return callRichEditor(handle, 'richTableInfo', [], empty(), value => value || empty())
}

function richEditorCanUndo(handle) {
  return callRichEditor(handle, 'richCanUndo', [], false, value => !!value)
}

function richEditorCanRedo(handle) {
  return callRichEditor(handle, 'richCanRedo', [], false, value => !!value)
}

/** 在编辑器当前选区末尾插入注释锚点 / 文献引用节点（不改动选中的文字）。 */
function insertRichEditorMarker(handle, type, attrs, pos) {
  return callRichEditor(handle, 'insertRichMarker', [type, attrs, pos], false, value => !!value)
}

/** 删除规划稿里指定 id 的笔记链接节点。 */
function removeRichEditorNoteRefs(handle, ids) {
  return callRichEditor(handle, 'removeRichNoteRefs', [ids], false, value => !!value)
}

/** 在当前顶层块之后插入块级学术对象（如图题 figure）。 */
/** 在编辑器当前位置（或指定位置）插入纯文本段落，不加引用块 / Markdown 符号。 */
function insertRichEditorPlainText(handle, text, pos) {
  return callRichEditor(handle, 'insertRichPlainText', [text, pos], false, value => !!value)
}

/** P0-2：把批注摘录插成引文块（blockquote + 结构化 citation），光标落到块后可继续写评论。 */
function insertRichEditorTextWithCitation(handle, text, citationAttrs, pos) {
  return callRichEditor(handle, 'insertRichExcerptWithCitation', [text, citationAttrs, pos], false, value => !!value)
}

/** 批次 11：在光标 / 指定位置一次插入多个块（段落 + figure），用于带 Zotero 截图的笔记整条插入。 */
function insertRichEditorBlocks(handle, blocks, pos) {
  return callRichEditor(handle, 'insertRichBlocks', [blocks, pos], false, value => !!value)
}

function insertRichEditorBlock(handle, type, attrs) {
  return callRichEditor(handle, 'insertRichBlock', [type, attrs], false, value => !!value)
}

/** 笔记编辑区上方的轻量格式工具条（粗体 / 斜体 / 标题 / 引用 / 列表 / 链接 / 清除）。 */
function buildRichNoteToolbar(st, opts = {}) {
  const mk = (cmd, label, title, iconName) => {
    const b = h('button', {
      type: 'button',
      class: 'wd-rich-tool' + (iconName ? ' wd-rich-tool-ico' : ''),
      'data-rich-cmd': cmd,
      disabled: opts.readOnly === true,
      title: opts.readOnly ? tr('editor.projectIsArchivedReadOnly2') : title,
      'aria-label': title,
      onClick: async () => {
        if (opts.readOnly === true) return
        const handle = st && st._richEditor
        if (!handle) return
        if (cmd === 'link') {
          const href = await promptDialog({
            title: tr('editor.insertLink'),
            label: tr('editor.linkURLStartsHttpsHttp'),
            placeholder: 'https://',
            defaultValue: 'https://',
            multiline: false,
            confirmText: tr('editor.applyLink'),
          })
          if (!href) return
          const trimmed = String(href).trim()
          if (!/^(https?:\/\/|mailto:)/i.test(trimmed)) { toast(tr('editor.onlyHttpsHttpMailtoLinks'), 'err'); return }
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
  const bar = h('div', { class: 'wd-rich-toolbar', role: 'toolbar', 'aria-label': tr('editor.noteFormattingTools') },
    mk('bold', 'B', tr('editor.boldB')),
    mk('italic', 'I', tr('editor.italicI')),
    sep(),
    mk('h2', 'H2', tr('editor.heading')),
    mk('h3', 'H3', tr('editor.heading2')),
    sep(),
    mk('quote', tr('lib.material.citations'), tr('editor.quoteBlock')),
    sep(),
    mk('bullet', tr('editor.list'), tr('editor.bulletList')),
    mk('ordered', tr('editor.list2'), tr('editor.numberedList')),
    sep(),
    mk('link', null, tr('editor.insertEditLinkK'), 'link'),
    mk('clear', null, tr('editor.clearFormatting'), 'clearFormat'),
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
  const numbers = buildCitationNumberMap(S.data.outline || [])
  // 规划稿里的引用不计入正文编号：正文编号算完后，再给只出现在规划稿里的文献顺延编号（不改变章节原有编号）
  try {
    let next = 0
    for (const v of numbers.values()) if (v > next) next = v
    for (const key of planCitationKeysInOutline()) if (key && !numbers.has(key)) numbers.set(key, ++next)
  } catch { /* ignore */ }
  return {
    styleKey: S.data.project && S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714',
    language: writingLanguageIsEnglish() ? 'en' : 'zh',
    refs: (S.data.refs || []).filter(r => r && r.status !== 'missing'),
    numbers,
  }
}

/** 预览区（AI 生成 / 修订）用的编号表：把当前章节的待预览正文临时放进大纲顺序里计算编号。 */
function previewCitationNumberMap(chapterId, previewText, fullDraft) {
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
  const clean = raw.replace(/\[\[cite:[^\[\]\n]*$/, '')
  const styleKey = S.data.project && S.data.project.citationStyle === 'apa' ? 'apa' : 'gb7714'
  const language = writingLanguageIsEnglish() ? 'en' : 'zh'
  const refs = Array.isArray(S.data.refs) ? S.data.refs.filter(r => r && r.status !== 'missing') : []
  const numbers = previewCitationNumberMap(chapterId, raw, fullDraft)
  try { return formatCitationMarkersInText(clean, { styleKey, language, refs, numbers }) } catch { return clean }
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
    const rendered = formatCitationPreview(raw, { ...opts, prefix, suffix, locator })
    el.textContent = rendered
    el.title = tr('editor.citeRefEditTip', { label: rendered })
    el.setAttribute('data-cite-rendered', '1')
  }
}

function refreshRichCitationsInDom() {
  try { hydrateRichCitations(document) } catch { /* ignore */ }
}

/* 正文图片：raw 路由要求鉴权，直接写 img.src 会被 401 拒绝；统一走 fetchFileRawRequest 取 blob 再显示。
 * blob URL 按「项目 + 文件」缓存，题注编辑等操作重建 DOM 后可立即恢复，不闪断也不重复请求。 */

function resetRichMediaBlobCache(pid) {
  if (S.transient.richMediaBlobProject === pid) return
  for (const item of S.cache.richMediaBlobCache.values()) {
    if (item && item.url) { try { URL.revokeObjectURL(item.url) } catch { /* ignore */ } }
  }
  S.cache.richMediaBlobCache.clear()
  S.transient.richMediaBlobProject = pid
}

function richMediaBlobEntry(pid, fid) {
  if (!pid || !fid) return null
  resetRichMediaBlobCache(pid)
  const key = pid + ':' + fid
  let entry = S.cache.richMediaBlobCache.get(key)
  if (entry) return entry
  entry = { url: '', promise: null }
  entry.promise = (async () => {
    const res = await fetchFileRawRequest(pid, fid)
    const blob = await res.blob()
    if (S.transient.richMediaBlobProject !== pid) throw new Error(tr('lib.note.projectSwitched'))
    if (!blob || !blob.size) throw new Error(tr('editor.imageContentIsEmpty'))
    const url = URL.createObjectURL(blob)
    entry.url = url
    return url
  })().catch(err => {
    if (S.cache.richMediaBlobCache.get(key) === entry) S.cache.richMediaBlobCache.delete(key)
    throw err
  })
  S.cache.richMediaBlobCache.set(key, entry)
  return entry
}

function markRichImageMissing(img, msg) {
  try {
    img.removeAttribute('src')
    img.classList.remove('is-loading')
    img.classList.add('is-missing')
    img.alt = msg || tr('editor.imageMissing')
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
    if (!file || file.kind !== 'image') { markRichImageMissing(img, tr('editor.imageMissing')); continue }
    const entry = richMediaBlobEntry(pid, fid)
    if (!entry) { markRichImageMissing(img, tr('editor.imageMissing')); continue }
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
      markRichImageMissing(img, tr('editor.imageFailedLoad'))
    })
  }
}

function updateRichEditorMath(handle, pos, tex) {
  return callRichEditor(handle, 'updateRichMath', [pos, tex], false, value => !!value)
}

function editRichMathAt(handle, node, pos) {
  if (!handle || !node) return
  const display = node.type && node.type.name === 'math_block'
  const current = String(node.attrs && node.attrs.tex || '')
  promptDialog({
    title: display ? tr('editor.editFormulaBlock') : tr('editor.editInlineFormula'),
    label: tr('editor.latexFormulaLabel'),
    placeholder: display ? '\\sum_{i=1}^{n} a_i' : 'x^2 + y^2',
    defaultValue: current,
    multiline: true,
    confirmText: tr('editor.applyFormula'),
  }).then(tex => {
    if (tex === null || tex === undefined) return
    const next = String(tex).trim()
    if (!next) { toast(tr('editor.formulaCannotBeEmpty'), 'warn'); return }
    if (updateRichEditorMath(handle, pos, next)) {
      try { handle.focus() } catch { /* ignore */ }
    }
  }).catch(() => {})
}

function insertRichEditorTable(handle, rows, cols) {
  return callRichEditor(handle, 'insertRichTable', [rows, cols], false, value => !!value)
}

function richEditorInTable(handle) {
  return callRichEditor(handle, 'richInTable', [], false, value => !!value)
}

/** 在当前表格下方插入或打开表注原位编辑（光标需在表格内）。 */
function insertRichEditorTableNote(handle, attrs) {
  return callRichEditor(handle, 'insertRichTableNote', [attrs || {}], false, value => !!value)
}

function openRichEditorCaption(handle, kind, id) {
  return callRichEditor(handle, 'openRichCaptionEditor', [kind, id], false, value => !!value)
}

function locateRichEditorMarker(handle, dom, type) {
  return callRichEditor(handle, 'locateRichMarkerDom', [dom, type], -1, value => Number(value) || -1)
}

/** 按节点类型 + 属性找到 marker（如注释标记），把编辑器选区放到它后面并滚动到视口中间。 */
function focusRichEditorMarker(handle, type, attrs) {
  return callRichEditor(handle, 'focusRichMarker', [type, attrs || {}], false, value => !!value)
}

function updateRichEditorMarker(handle, pos, type, attrs) {
  return callRichEditor(handle, 'updateRichMarker', [pos, type, attrs], false, value => !!value)
}

function removeRichEditorMarkerByAttrs(handle, type, attrs) {
  return callRichEditor(handle, 'removeRichMarkerByAttrs', [type, attrs], false, value => !!value)
}

function appendRichEditorCitationKey(handle, pos, key) {
  return callRichEditor(handle, 'appendRichCitationKey', [pos, key], false)
}

/** 把编辑器里 [from, to) 的触发串（`[[查询` / `@查询`）替换成文献引用节点；返回最终 key 串或 ''。 */
function replaceRichEditorRangeWithCitation(handle, from, to, keys) {
  return callRichEditor(handle, 'insertRichCitationAtRange', [from, to, keys], '', value => String(value || ''))
}

function setRichEditorAiwHighlight(handle, from, to) {
  return callRichEditor(handle, 'setRichAiwHighlight', [from, to], false, value => !!value)
}
function clearRichEditorAiwHighlight(handle) {
  return callRichEditor(handle, 'clearRichAiwHighlight', [], false, value => !!value)
}
function scrollRichEditorVisibleOffset(handle, visibleOffset) {
  return callRichEditor(handle, 'scrollRichVisibleOffsetIntoView', [visibleOffset], false, value => !!value)
}
function findRichEditorMatches(handle, query) {
  return callRichEditor(handle, 'findRichMatches', [query], [], value => value || [])
}
function highlightRichEditorSearch(handle, query, active, matches) {
  return callRichEditor(handle, 'highlightRichSearch', [query, active, matches], undefined)
}
function selectRichEditorRange(handle, from, to, isAtom) {
  return callRichEditor(handle, 'selectRichRange', [from, to, isAtom], false, value => !!value)
}
/** 富文本运行时不可用时的定位兜底（仅当前选区支持文本区间时可用；NodeSelection.create 会丢 to，因此必须在 try 里校验）。 */
function selectRichTextRangeFallback(view, from, to) {
  try {
    const SelCtor = view && view.state && view.state.selection && view.state.selection.constructor
    if (!SelCtor || typeof SelCtor.create !== 'function') return false
    let tr = view.state.tr.setSelection(SelCtor.create(view.state.doc, from, to))
    if (typeof tr.scrollIntoView === 'function') tr = tr.scrollIntoView() || tr
    view.dispatch(tr)
    scrollRichPosToCenter(view, from)
    return true
  } catch { return false }
}
/** 把文档位置对应的 DOM 元素滚到视口中间。 */
function scrollRichPosToCenter(view, pos) {
  try {
    const at = view && typeof view.domAtPos === 'function' ? view.domAtPos(pos) : null
    const node = at && at.node
    const el = node && (node.nodeType === 1 ? node : node.parentElement)
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center' })
  } catch { /* ignore */ }
}
function replaceRichEditorRange(handle, from, to, text) {
  return callRichEditor(handle, 'replaceRichRange', [from, to, text], false, value => !!value)
}
function replaceAllRichEditorText(handle, query, replacement) {
  return callRichEditor(handle, 'replaceAllRichText', [query, replacement], 0, value => Number(value) || 0)
}
