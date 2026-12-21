import { DOMParser as PMDOMParser, DOMSerializer, Fragment, Slice } from 'prosemirror-model'
import { EditorState, Plugin, PluginKey, TextSelection, NodeSelection, Selection } from 'prosemirror-state'
import { EditorView, Decoration, DecorationSet } from 'prosemirror-view'
import { baseKeymap, toggleMark, setBlockType, wrapIn, lift, chainCommands, exitCode, createParagraphNear, liftEmptyBlock, splitBlock, joinBackward, selectNodeBackward } from 'prosemirror-commands'
import { keymap } from 'prosemirror-keymap'
import { history, undo, redo, undoDepth, redoDepth } from 'prosemirror-history'
import { inputRules, wrappingInputRule, textblockTypeInputRule, undoInputRule, InputRule } from 'prosemirror-inputrules'
import { wrapInList, splitListItem, liftListItem, sinkListItem } from 'prosemirror-schema-list'
import { addRowBefore, addRowAfter, addColumnBefore, addColumnAfter, deleteRow, deleteColumn, deleteTable, isInTable } from 'prosemirror-tables'
import { richSchema, commentSchema, renderMathHtml } from './schema.js'
import { normalizeCommentDoc } from '../shared/citations-format.js'
import { normalizeRichDoc, richDocIsEmpty } from '../shared/rich-text.js'
import { createPastePlugin } from './paste.js'
import { normalizePasteText } from '../shared/paste-format.js'
import { planZoteroNoteInline } from '../shared/zotero-note-inline.js'
import { captionTargetFromEvent, openCaptionEditor, closeCaptionEditor } from './caption-edit.js'

function safeNormalize(doc) {
  try { return normalizeRichDoc(doc) } catch { return { type: 'doc', content: [{ type: 'paragraph' }] } }
}

function docFromJSON(input) {
  const normalized = safeNormalize(input)
  try {
    let node = richSchema.nodeFromJSON(normalized)
    // 旧文档可能以图片/表格/公式块结尾；补一个空段落，保证末尾和图片下方有可放置文本光标的位置
    const last = node.lastChild
    if (last && (last.isAtom || last.isLeaf || last.type.name === 'table')) {
      node = richSchema.nodes.doc.create(null, node.content.append(Fragment.from(richSchema.nodes.paragraph.create())))
    }
    return node
  } catch { return richSchema.node('doc', null, [richSchema.node('paragraph')]) }
}

const WD_SEARCH_KEY = new PluginKey('wdSearch')

function collectTextMatches(doc, query) {
  const q = String(query || '')
  if (!q) return []
  const lower = q.toLowerCase()
  const out = []
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return
    const text = node.text
    const hay = text.toLowerCase()
    let at = 0
    while (at <= hay.length) {
      const i = hay.indexOf(lower, at)
      if (i < 0) break
      out.push({ from: pos + i, to: pos + i + q.length, isAtom: false })
      at = i + Math.max(1, q.length)
    }
  })
  return out
}

/** 文本节点 + 原子行内对象（引用、互指等）的可见文字一起参与查找。 */
function findMatchesInView(view, query) {
  const q = String(query || '')
  if (!view || !q) return []
  const lower = q.toLowerCase()
  const out = collectTextMatches(view.state.doc, q)
  view.state.doc.descendants((node, pos) => {
    if (node.isText || !node.isInline || !node.isAtom) return
    let visible = ''
    try {
      const dom = view.nodeDOM(pos)
      visible = dom && dom.textContent ? String(dom.textContent) : ''
    } catch { visible = '' }
    if (!visible) return
    if (visible.toLowerCase().includes(lower)) out.push({ from: pos, to: pos + node.nodeSize, isAtom: true })
  })
  out.sort((a, b) => a.from - b.from || a.to - b.to)
  return out
}

function searchPlugin() {
  return new Plugin({
    key: WD_SEARCH_KEY,
    state: {
      init() { return { matches: [], active: -1 } },
      apply(tr, prev) {
        const meta = tr.getMeta(WD_SEARCH_KEY)
        if (meta) return { matches: Array.isArray(meta.matches) ? meta.matches : [], active: Number(meta.active) || 0 }
        if (tr.docChanged && prev.matches.length) {
          const matches = prev.matches.map(m => ({ ...m, from: tr.mapping.map(m.from), to: tr.mapping.map(m.to, 1) })).filter(m => m.to > m.from)
          return { matches, active: matches.length ? Math.min(Math.max(0, prev.active), matches.length - 1) : -1 }
        }
        return prev
      },
    },
    props: {
      decorations(state) {
        const st = WD_SEARCH_KEY.getState(state)
        if (!st || !st.matches.length) return null
        const decos = []
        st.matches.forEach((m, i) => {
          const cls = 'wd-find-hit' + (i === st.active ? ' is-active' : '')
          try {
            if (m.isAtom) decos.push(Decoration.node(m.from, m.to, { class: cls }))
            else decos.push(Decoration.inline(m.from, m.to, { class: cls }))
          } catch { /* skip invalid */ }
        })
        return decos.length ? DecorationSet.create(state.doc, decos) : null
      },
    },
  })
}


function encodeCommentClipboardPayload(payload) {
  try { return encodeURIComponent(JSON.stringify(payload)) } catch { return '' }
}

function decodeCommentClipboardPayload(raw) {
  try { return JSON.parse(decodeURIComponent(String(raw || ''))) } catch { return null }
}

/** 剪贴板：复制时把注释内容一起带走；粘贴时由宿主回调创建/复用注释并换成新编号，避免重复或断链。 */
function clipboardPlugin(opts) {
  const cb = opts && opts.commentClipboard
  if (!cb) return null
  const baseSerializer = DOMSerializer.fromSchema(richSchema)
  const commentRefSerializer = node => {
    const marker = Math.max(1, Math.round(Number(node.attrs && node.attrs.marker) || 1))
    const attrs = { class: 'wd-rd-comment', 'data-comment-marker': String(marker), title: `注释 ${marker}` }
    let payload = null
    try { if (typeof cb.getPayload === 'function') payload = cb.getPayload({ ...(node.attrs || {}), marker }) } catch { payload = null }
    const encoded = payload ? encodeCommentClipboardPayload(payload) : ''
    if (encoded) attrs['data-comment-payload'] = encoded
    return ['sup', attrs, String(marker)]
  }
  const serializer = new DOMSerializer({ ...baseSerializer.nodes, comment_ref: commentRefSerializer }, baseSerializer.marks)
  const mapFragment = (fragment, view) => {
    let changed = false
    const out = []
    fragment.forEach(child => {
      if (child.type === richSchema.nodes.comment_ref) {
        const oldMarker = Math.max(1, Math.round(Number(child.attrs && child.attrs.marker) || 1))
        const hasPayload = !!(child.attrs && child.attrs.payload)
        // 没有 payload：多半是编辑器内部拖动 / 旧剪贴板，保留原标记（不重复创建注释）
        if (!hasPayload) {
          const clean = child.attrs && child.attrs.payload ? richSchema.nodes.comment_ref.create({ marker: oldMarker }, child.marks) : child
          out.push(clean)
          return
        }
        const payload = decodeCommentClipboardPayload(child.attrs.payload)
        let nextMarker = 0
        try { if (typeof cb.onPaste === 'function') nextMarker = Math.max(0, Math.round(Number(cb.onPaste(payload, oldMarker)) || 0)) } catch { nextMarker = 0 }
        if (nextMarker > 0) out.push(richSchema.nodes.comment_ref.create({ marker: nextMarker }, child.marks))
        changed = true
        return
      }
      if (child.isLeaf) { out.push(child); return }
      const mapped = mapFragment(child.content, view)
      if (mapped !== child.content) { out.push(child.copy(mapped)); changed = true } else out.push(child)
    })
    return changed ? Fragment.fromArray(out) : fragment
  }
  const leafText = node => {
    const name = node.type && node.type.name
    const a = node.attrs || {}
    if (name === 'comment_ref') return `[^${Math.max(1, Math.round(Number(a.marker) || 1))}]`
    if (name === 'citation') {
      const key = String(a.key || '')
      const p = String(a.prefix || '')
      const sf = String(a.suffix || '')
      const lc = String(a.locator || '')
      return `[[cite:${key}${(p || sf || lc) ? '|' + encodeURIComponent(p) + '|' + encodeURIComponent(sf) + (lc ? '|' + encodeURIComponent(lc) : '') : ''}]]`
    }
    if (name === 'xref') return `[[xref:${String(a.targetId || '')}|${String(a.label || '')}]]`
    if (name === 'math_inline') return `$${String(a.tex || '')}$`
    return ''
  }
  return new Plugin({
    props: {
      clipboardSerializer: serializer,
      transformPasted(slice) {
        try {
          const mapped = mapFragment(slice.content)
          if (mapped === slice.content) return slice
          return new Slice(mapped, slice.openStart, slice.openEnd)
        } catch { return slice }
      },
      clipboardTextSerializer(slice) {
        try {
          const fragment = slice && slice.content ? slice.content : slice
          return fragment.textBetween(0, fragment.size, '\n\n', leafText)
        } catch { return '' }
      },
    },
  })
}

/* ── Zotero 笔记内联层（P9）：截图原位显示 + 引文回链 ──
 * 不改持久化文档：占位符 `[图片批注 · p.5]` 的文字被隐藏，段前插一个块级 widget 显示原图（点开看大图）；
 * 正文里与 Zotero 引文原文一致的区间加 .wd-zcite，点击按 zotero:// 链接跳到 Zotero 对应页 / 批注位置。 */
const WD_NOTE_ZOTERO_KEY = new PluginKey('wdNoteZotero')

function buildNoteShotWidget(shot, im, opts) {
  const d = typeof document !== 'undefined' ? document : null
  if (!d) return null
  const pageTxt = shot.page ? 'p.' + shot.page : ''
  const wrap = d.createElement('div')
  wrap.setAttribute('contenteditable', 'false')
  if (im && im.exists) {
    const cap = 'Zotero 截图' + (shot.page ? ' · 第 ' + shot.page + ' 页' : '')
    wrap.className = 'wd-zshot'
    const btn = d.createElement('button')
    btn.type = 'button'
    btn.className = 'wd-zshot-open'
    btn.title = '点击看大图：' + cap
    btn.setAttribute('aria-label', '查看大图：' + cap)
    const img = d.createElement('img')
    img.src = opts && typeof opts.shotUrl === 'function' ? opts.shotUrl(im) : ''
    img.alt = cap
    img.draggable = false
    img.loading = 'lazy'
    btn.appendChild(img)
    if (pageTxt) { const badge = d.createElement('span'); badge.className = 'wd-shot-page'; badge.textContent = pageTxt; btn.appendChild(badge) }
    const zoom = d.createElement('span'); zoom.className = 'wd-shot-zoom'; zoom.setAttribute('aria-hidden', 'true'); zoom.textContent = '看大图'; btn.appendChild(zoom)
    btn.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation() })
    btn.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation()
      if (opts && typeof opts.onOpenShot === 'function') opts.onOpenShot(shot.imageIndex)
    })
    wrap.appendChild(btn)
    return wrap
  }
  // 本机没找到原图：显示一个可点的提示块，点了直接去 Zotero 对应位置
  wrap.className = 'wd-zshot is-missing'
  const url = im && im.url ? String(im.url) : ''
  const box = d.createElement(url ? 'button' : 'div')
  if (url) box.type = 'button'
  box.className = 'wd-zshot-miss'
  box.textContent = (pageTxt ? pageTxt + ' 截图未找到' : 'Zotero 截图未找到') + (url ? ' · 在 Zotero 中查看' : '')
  if (url) {
    box.title = '本机 Zotero 数据目录里没找到这张截图的原图；点击在 Zotero 中打开对应位置'
    box.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation() })
    box.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation()
      if (opts && typeof opts.onOpenCite === 'function') opts.onOpenCite(url)
    })
  }
  wrap.appendChild(box)
  return wrap
}

function noteZoteroPlugin(holder, opts) {
  const buildSet = doc => {
    if (!holder || !holder.data) return null
    let plan
    try { plan = planZoteroNoteInline(doc.toJSON(), holder.data) } catch { return null }
    const images = Array.isArray(holder.data.images) ? holder.data.images : []
    const decos = []
    for (const s of plan.shots) {
      const im = images[s.imageIndex] || { exists: !!s.exists, page: s.page }
      try { if (s.from < s.to) decos.push(Decoration.inline(s.from, s.to, { class: 'wd-zph-hide' })) } catch { /* ignore */ }
      try {
        const widget = buildNoteShotWidget(s, im, opts)
        if (widget) decos.push(Decoration.widget(s.pos, widget, { side: -1, stopEvent: () => true, ignoreSelection: true, key: 'wdzshot-' + s.imageIndex }))
      } catch { /* ignore */ }
    }
    for (const c of plan.cites) {
      try {
        decos.push(Decoration.inline(c.from, c.to, {
          class: 'wd-zcite',
          'data-zurl': c.url,
          title: '在 Zotero 中打开' + (c.page ? '第 ' + c.page + ' 页' : '原文位置'),
          role: 'link',
        }))
      } catch { /* ignore */ }
    }
    try { return decos.length ? DecorationSet.create(doc, decos) : null } catch { return null }
  }
  return new Plugin({
    key: WD_NOTE_ZOTERO_KEY,
    state: {
      init(_cfg, state) { return { set: buildSet(state.doc) } },
      apply(tr, prev, _old, newState) {
        const meta = tr.getMeta(WD_NOTE_ZOTERO_KEY)
        if (meta) return { set: buildSet(newState.doc) }
        if (tr.docChanged && prev.set) {
          // 普通编辑（如正文打字）只做位置映射，保留已加载的图片 widget，不重建 DOM、不重新请求图片
          try { return { set: prev.set.map(tr.mapping, tr.doc) } } catch { return { set: buildSet(newState.doc) } }
        }
        return prev
      },
    },
    props: {
      decorations(state) {
        const st = WD_NOTE_ZOTERO_KEY.getState(state)
        return st ? st.set : null
      },
      handleDOMEvents: {
        mousedown(view, event) {
          const t = event && event.target && event.target.closest ? event.target.closest('.wd-zcite') : null
          if (!t || (typeof event.button === 'number' && event.button !== 0)) return false
          if (event.preventDefault) event.preventDefault()
          return true
        },
        click(view, event) {
          const t = event && event.target && event.target.closest ? event.target.closest('.wd-zcite') : null
          if (!t) return false
          if (event.preventDefault) event.preventDefault()
          if (event.stopPropagation) event.stopPropagation()
          const url = t.getAttribute('data-zurl')
          if (url && opts && typeof opts.onOpenCite === 'function') { try { opts.onOpenCite(url) } catch { /* ignore */ } }
          return true
        },
      },
    },
  })
}

function buildPlugins(opts) {
  const rules = [
    textblockTypeInputRule(/^(#{1,4})\s$/, richSchema.nodes.heading, match => ({ level: match[1].length })),
    textblockTypeInputRule(/^```$/, richSchema.nodes.code_block),
    wrappingInputRule(/^\s*>\s$/, richSchema.nodes.blockquote),
    wrappingInputRule(/^\s*([-+*])\s$/, richSchema.nodes.bullet_list),
    wrappingInputRule(/^(\d+)[.)]\s$/, richSchema.nodes.ordered_list, match => ({ start: Number(match[1]) })),
    new InputRule(/\[\[cite:([^\[\]\n]+)\]\]$/, (state, match, start, end) => {
      const segs = String(match[1] || '').split('|')
      const key = String(segs[0] || '').trim()
      if (!key) return null
      let prefix = '', suffix = '', locator = ''
      try { prefix = decodeURIComponent(segs[1] || '') } catch { prefix = segs[1] || '' }
      try { suffix = decodeURIComponent(segs[2] || '') } catch { suffix = segs[2] || '' }
      try { locator = decodeURIComponent(segs[3] || '') } catch { locator = segs[3] || '' }
      const node = richSchema.nodes.citation.create({ key, ...(prefix ? { prefix } : {}), ...(suffix ? { suffix } : {}), ...(locator ? { locator } : {}) })
      return state.tr.replaceWith(start, end, node)
    }),
    new InputRule(/\[\^(\d{1,4})\]$/, (state, match, start, end) => {
      const marker = Math.max(1, Math.min(9999, Number(match[1]) || 1))
      return state.tr.replaceWith(start, end, richSchema.nodes.comment_ref.create({ marker }))
    }),
  ]
  const keys = {}
  keys['Mod-z'] = undo
  keys['Mod-y'] = redo
  keys['Mod-Shift-z'] = redo
  keys['Mod-b'] = toggleMark(richSchema.marks.strong)
  keys['Mod-i'] = toggleMark(richSchema.marks.em)
  keys['Mod-`'] = toggleMark(richSchema.marks.code)
  keys['Enter'] = (state, dispatch, view) => {
    // 列表项内 Enter 拆分；否则用基础行为
    const inList = state.selection.$from.depth > 1 && state.selection.$from.node(-1).type.name === 'list_item'
    if (inList) return splitListItem(richSchema.nodes.list_item)(state, dispatch, view)
    return false
  }
  keys['Tab'] = (state, dispatch, view) => {
    const inList = state.selection.$from.depth > 1 && state.selection.$from.node(-1).type.name === 'list_item'
    if (inList) return sinkListItem(richSchema.nodes.list_item)(state, dispatch, view)
    return false
  }
  keys['Shift-Tab'] = (state, dispatch, view) => {
    const inList = state.selection.$from.depth > 1 && state.selection.$from.node(-1).type.name === 'list_item'
    if (inList) return liftListItem(richSchema.nodes.list_item)(state, dispatch, view)
    return false
  }
  if (opts.onSave) keys['Mod-s'] = () => { opts.onSave(); return true }
  if (opts.onEscape) keys['Escape'] = () => { opts.onEscape(); return true }
  const plugins = [history(), inputRules({ rules }), keymap(keys), keymap(baseKeymap), searchPlugin()]
  const cp = clipboardPlugin(opts)
  if (cp) plugins.push(cp)
  plugins.push(createPastePlugin({
    onPasteImage: opts.onPasteImage,
    onPasted: opts.onPasted,
    onPasteError: opts.onPasteError,
    onPasteStart: opts.onPasteStart,
  }))
  if (opts.noteZotero && opts.noteZHolder) plugins.push(noteZoteroPlugin(opts.noteZHolder, opts.noteZotero))
  return plugins
}

function emptyDocPlugin() {
  return new Plugin({
    props: {
      decorations(state) {
        if (!richDocIsEmpty(state.doc.toJSON())) return null
        // 占位由外层 CSS 根据 .is-empty 显示；这里返回 null 即可（保留插件钩子便于后续扩展）
        return null
      },
    },
  })
}

export function createRichEditor({ mount, doc, readOnly = false, ariaLabel = '笔记正文', focusKey = 'lib-detail-content', onChange, onSelectionChange, onSave, onEscape, onFocus, onBlur, onPasteImage, onPasted, onPasteError, onPasteStart, onMathEdit, onNoteRefClick, noteZotero }) {
  const initial = docFromJSON(doc)
  const noteZHolder = noteZotero ? { data: null } : null
  const pluginOpts = { onSave, onEscape, onPasteImage, onPasted, onPasteError, onPasteStart, noteZotero, noteZHolder }
  let view
  const state = EditorState.create({
    doc: initial,
    schema: richSchema,
    plugins: buildPlugins(pluginOpts),
  })
  view = new EditorView(mount, {
    state,
    editable: () => !readOnly,
    attributes: {
      class: 'wd-rich-pm',
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': ariaLabel,
      spellcheck: 'false',
      'data-focus-key': focusKey,
    },
    dispatchTransaction(tr) {
      const next = view.state.apply(tr)
      view.updateState(next)
      if (tr.docChanged) {
        if (onChange) onChange(view.state.doc.toJSON())
      }
      if (tr.docChanged || tr.selectionSet) {
        if (onSelectionChange) onSelectionChange()
      }
    },
    handleClickOn(view, pos, node, nodePos, event) {
      const cap = captionTargetFromEvent(view, event, node, nodePos)
      if (cap) {
        const opened = openCaptionEditor(view, cap.pos, { clickX: event && event.clientX, clickY: event && event.clientY })
        if (opened) {
          if (event && event.preventDefault) { try { event.preventDefault() } catch { /* ignore */ } }
          return true
        }
      }
      if (node && node.type.name === 'note_ref') {
        if (event && typeof event.preventDefault === 'function') { try { event.preventDefault() } catch { /* ignore */ } }
        if (onNoteRefClick) onNoteRefClick(node.attrs || {}, nodePos, event)
        return true
      }
      if (!node || (node.type.name !== 'math_inline' && node.type.name !== 'math_block')) return false
      if (event && event.detail >= 2 && onMathEdit) { onMathEdit(node, nodePos); return true }
      return false
    },
    handleDOMEvents: {
      focus() { if (onFocus) onFocus(); return false },
      blur() { if (onBlur) onBlur(); return false },
      mousedown(view, event) {
        if (!event || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false
        const cap = captionTargetFromEvent(view, event, null, -1)
        if (!cap) return false
        const opened = openCaptionEditor(view, cap.pos, { clickX: event.clientX, clickY: event.clientY })
        if (opened) {
          try { event.preventDefault() } catch { /* ignore */ }
          return true
        }
        return false
      },
    },
  })
  // 让外部容器知道初始是否为空
  const syncEmpty = () => { if (mount && mount.classList) mount.classList.toggle('is-empty', richDocIsEmpty(view.state.doc.toJSON())) }
  syncEmpty()
  return {
    view,
    getDoc() { return safeNormalize(view.state.doc.toJSON()) },
    setDoc(nextDoc) {
      closeCaptionEditor(false, view)
      const next = EditorState.create({ doc: docFromJSON(nextDoc), schema: richSchema, plugins: buildPlugins(pluginOpts) })
      view.updateState(next)
      syncEmpty()
    },
    /** Zotero 媒体数据（截图 + 引文回链）到位后调用：在正文里原位画出截图、把引文变成可点的回链。 */
    setNoteZotero(data) {
      if (!noteZHolder) return
      noteZHolder.data = data || null
      try { view.dispatch(view.state.tr.setMeta(WD_NOTE_ZOTERO_KEY, { data: noteZHolder.data })) } catch { /* ignore */ }
    },
    focus() { try { view.focus() } catch { /* ignore */ } },
    destroy() { closeCaptionEditor(false, view); try { view.destroy() } catch { /* ignore */ } },
    syncEmpty,
  }
}

export function execRichCommand(view, name, arg) {
  if (!view) return false
  const { state, dispatch } = view
  const schema = richSchema
  const run = cmd => cmd(state, dispatch, view)
  switch (name) {
    case 'bold': return run(toggleMark(schema.marks.strong))
    case 'italic': return run(toggleMark(schema.marks.em))
    case 'code': return run(toggleMark(schema.marks.code))
    case 'paragraph': return run(setBlockType(schema.nodes.paragraph))
    case 'h2': return run(setBlockType(schema.nodes.heading, { level: 2 }))
    case 'h3': return run(setBlockType(schema.nodes.heading, { level: 3 }))
    case 'quote': {
      let inQuote = false
      const { $from } = state.selection
      for (let d = $from.depth; d > 0; d--) if ($from.node(d).type === schema.nodes.blockquote) inQuote = true
      return run(inQuote ? lift : wrapIn(schema.nodes.blockquote))
    }
    case 'bullet': {
      let inList = false
      const { $from } = state.selection
      for (let d = $from.depth; d > 0; d--) if ($from.node(d).type === schema.nodes.bullet_list) inList = true
      if (inList) return run(liftListItem(schema.nodes.list_item))
      return run(wrapInList(schema.nodes.bullet_list))
    }
    case 'ordered': {
      let inList = false
      const { $from } = state.selection
      for (let d = $from.depth; d > 0; d--) if ($from.node(d).type === schema.nodes.ordered_list) inList = true
      if (inList) return run(liftListItem(schema.nodes.list_item))
      return run(wrapInList(schema.nodes.ordered_list))
    }
    case 'link': {
      const href = String(arg == null ? '' : arg).trim()
      if (!href) return run(toggleMark(schema.marks.link))
      if (state.selection.empty) {
        const tr = state.tr.insertText(String(arg)); dispatch(tr); return true
      }
      return run(toggleMark(schema.marks.link, { href }))
    }
    case 'clear': {
      const tr = state.tr.removeMark(state.selection.from, state.selection.to)
      dispatch(tr)
      return run(setBlockType(schema.nodes.paragraph))
    }
    case 'table_add_row': return run(addRowAfter)
    case 'table_add_row_before': return run(addRowBefore)
    case 'table_add_col': return run(addColumnAfter)
    case 'table_add_col_before': return run(addColumnBefore)
    case 'table_del_row': return run(deleteRow)
    case 'table_del_col': return run(deleteColumn)
    case 'table_del': return run(deleteTable)
    case 'hr': return run(chainCommands(schema.nodes.horizontal_rule.create() ? (s, d) => { const n = schema.nodes.horizontal_rule.create(); d(s.tr.replaceSelectionWith(n).scrollIntoView()); return true } : () => false))
    case 'undo': return run(undo)
    case 'redo': return run(redo)
    default: return false
  }
}

/** 在当前选区末尾插入注释锚点 / 文献引用（不替换选中的文字），然后继续编辑。 */
export function insertRichMarker(view, type, attrs, rawPos) {
  if (!view) return false
  const nodeType = richSchema.nodes[type]
  if (!nodeType) return false
  const node = nodeType.create(attrs || {})
  const { state } = view
  let pos = state.selection.to
  if (typeof rawPos === 'number' && isFinite(rawPos)) {
    pos = Math.max(0, Math.min(state.doc.content.size, Math.round(rawPos)))
    try {
      const $p = state.doc.resolve(pos)
      if (!$p.parent.inlineContent) pos = Selection.near($p, 1).from
      else pos = Math.min(pos, $p.end())
    } catch { pos = state.selection.to }
  }
  try {
    const tr = state.tr.insert(pos, node)
    tr.setSelection(TextSelection.create(tr.doc, Math.min(tr.doc.content.size, pos + node.nodeSize)))
    view.dispatch(tr.scrollIntoView())
    return true
  } catch { return false }
}

/** 删除文档里指定 id 的笔记链接节点（只解除规划稿里的链接，不动笔记本身）。 */
export function removeRichNoteRefs(view, ids) {
  if (!view || !view.state) return false
  const wanted = new Set(Array.isArray(ids) ? ids.map(String) : [])
  if (!wanted.size) return false
  const ranges = []
  view.state.doc.descendants((node, pos) => {
    if (node && node.type.name === 'note_ref' && wanted.has(String(node.attrs && node.attrs.noteId || ''))) {
      ranges.push([pos, pos + node.nodeSize])
      return false
    }
    return true
  })
  if (!ranges.length) return false
  try {
    const tr = view.state.tr
    for (let i = ranges.length - 1; i >= 0; i--) tr.delete(ranges[i][0], ranges[i][1])
    view.dispatch(tr.scrollIntoView())
    return true
  } catch { return false }
}

/**
 * 在块级原子对象（图片 figure / 公式块 / 表题等）之后放置可输入的文本光标。
 * 如果后面没有可编辑文本块（结尾或紧跟另一个块级原子），补一个空段落，避免选区落到 NodeSelection 导致看不见光标。
 */
export function caretAfterBlock(tr, pos) {
  try {
    const doc = tr.doc
    const max = doc.content.size
    const p = Math.max(0, Math.min(pos, max))
    const next = p < max ? doc.nodeAt(p) : null
    if (!next) {
      tr.insert(p, richSchema.nodes.paragraph.create())
      return TextSelection.create(tr.doc, p + 1)
    }
    if (next.isTextblock) return TextSelection.create(tr.doc, p + 1)
    if (next.isAtom || next.isLeaf) {
      tr.insert(p, richSchema.nodes.paragraph.create())
      return TextSelection.create(tr.doc, p + 1)
    }
    // 表格 / 列表 / 引用等容器：进入其中第一个文本块
    let inner = -1
    next.descendants((child, rel) => {
      if (inner >= 0) return false
      if (child.isTextblock) { inner = p + 1 + rel + 1; return false }
      return true
    })
    if (inner >= 0 && inner <= tr.doc.content.size) {
      try { return TextSelection.create(tr.doc, inner) } catch { /* ignore */ }
    }
    tr.insert(p, richSchema.nodes.paragraph.create())
    return TextSelection.create(tr.doc, p + 1)
  } catch { return null }
}

/** 在当前顶层块之后插入一个块级学术对象（目前用于图题 figure），光标移到新块之后。 */
export function insertRichBlock(view, type, attrs) {
  if (!view) return false
  const nodeType = richSchema.nodes[type]
  if (!nodeType) return false
  const node = nodeType.create(attrs || {})
  const { state } = view
  const { $from } = state.selection
  let pos = 0
  if ($from.depth >= 1) pos = Math.min(state.doc.content.size, $from.after(1))
  const tr = state.tr.insert(pos, node)
  try {
    const nextPos = Math.min(tr.doc.content.size, pos + node.nodeSize)
    const sel = caretAfterBlock(tr, nextPos)
    if (sel) tr.setSelection(sel)
    else tr.setSelection(Selection.near(tr.doc.resolve(nextPos), 1))
  } catch { /* ignore */ }
  view.dispatch(tr.scrollIntoView())
  return true
}

/** 在指定位置（或当前光标）插入纯文本段落，不解析 Markdown 格式记号；用于右栏笔记拖入正文。 */
export function insertRichPlainText(view, text, rawPos) {
  if (!view || !view.state) return false
  const clean = normalizePasteText(String(text == null ? '' : text))
  const lines = clean.replace(/\r\n?/g, '\n').split(/\n+/).map(line => line.replace(/^>\s?/, '').trim()).filter(Boolean)
  if (!lines.length) return false
  const nodes = lines.map(line => richSchema.nodes.paragraph.create(null, [richSchema.text(line)]))
  try {
    const state = view.state
    const tr = state.tr
    let pos = state.selection.to
    if (typeof rawPos === 'number' && isFinite(rawPos)) pos = Math.max(0, Math.min(state.doc.content.size, Math.round(rawPos)))
    const $pos = tr.doc.resolve(pos)
    if (!$pos.parent.inlineContent) pos = Selection.near($pos, 1).from
    tr.setSelection(TextSelection.create(tr.doc, pos))
    if (nodes.length === 1) tr.replaceSelection(new Slice(nodes[0].content, 0, 0))
    else tr.replaceSelection(new Slice(Fragment.fromArray(nodes), 0, 0))
    view.dispatch(tr.scrollIntoView())
    return true
  } catch { return false }
}

export function richCanUndo(view) {
  try { return !!view && !!view.state && undoDepth(view.state) > 0 } catch { return false }
}
export function richCanRedo(view) {
  try { return !!view && !!view.state && redoDepth(view.state) > 0 } catch { return false }
}

export function richActiveState(view) {
  if (!view) return {}
  const state = view.state
  const { from, to, empty } = state.selection
  const marks = {}
  for (const m of ['strong', 'em', 'code', 'link']) {
    const type = richSchema.marks[m]
    if (empty) marks[m] = !!state.storedMarks && state.storedMarks.some(x => x.type === type) || !!state.doc.resolve(from).marks().some(x => x.type === type)
    else marks[m] = state.doc.rangeHasMark(from, to, type)
  }
  const $from = state.selection.$from
  const block = { paragraph: false, h2: false, h3: false, quote: false, bullet: false, ordered: false }
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d)
    if (node.type === richSchema.nodes.blockquote) block.quote = true
    if (node.type === richSchema.nodes.bullet_list) block.bullet = true
    if (node.type === richSchema.nodes.ordered_list) block.ordered = true
    if (node.type === richSchema.nodes.heading) {
      if (node.attrs.level === 2) block.h2 = true
      if (node.attrs.level === 3) block.h3 = true
      break
    }
    if (node.type === richSchema.nodes.paragraph) { block.paragraph = true; break }
  }
  return { ...marks, ...block }
}

export function richDocJSONFromHtml(html) {
  // 备用：由 DOM 解析 HTML → doc（只信任白名单）
  try {
    const box = document.createElement('div')
    box.innerHTML = html
    const node = PMDOMParser.fromSchema(richSchema).parse(box)
    return safeNormalize(node.toJSON())
  } catch { return safeNormalize([]) }
}

export { richSchema, Fragment, Slice, TextSelection, PMDOMParser, DOMSerializer }

/** 替换指定位置的数学节点内容（双击编辑时用）。 */
export function updateRichMath(view, pos, tex) {
  if (!view) return false
  try {
    const node = view.state.doc.nodeAt(pos)
    if (!node || (node.type.name !== 'math_inline' && node.type.name !== 'math_block')) return false
    const next = node.type.create({ tex: String(tex || '').trim() })
    view.dispatch(view.state.tr.replaceWith(pos, pos + node.nodeSize, next).scrollIntoView())
    return true
  } catch { return false }
}

export { renderMathHtml as renderRichMathHtml }

/** 在当前顶层块后插入一个表格。默认首行为表头，其余为数据行。 */
export function insertRichTable(view, rows = 3, cols = 3) {
  if (!view) return false
  const r = Math.max(1, Math.min(30, Math.round(Number(rows) || 3)))
  const c = Math.max(1, Math.min(12, Math.round(Number(cols) || 3)))
  const cell = (header) => ({
    type: header ? 'table_header' : 'table_cell',
    attrs: { colspan: 1, rowspan: 1, colwidth: null },
    content: [{ type: 'paragraph' }],
  })
  const json = {
    type: 'table',
    content: Array.from({ length: r }, (_, ri) => ({
      type: 'table_row',
      content: Array.from({ length: c }, () => cell(ri === 0)),
    })),
  }
  try {
    const node = richSchema.nodeFromJSON(json)
    const { state } = view
    const { $from } = state.selection
    let pos = 0
    if ($from.depth >= 1) pos = Math.min(state.doc.content.size, $from.after(1))
    const capId = 'tbl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
    const capNode = richSchema.nodes.table_caption.create({ id: capId, caption: '' })
    const tr = state.tr.insert(pos, capNode)
    tr.insert(pos + capNode.nodeSize, node)
    // 表格插入后保证其下方始终有一个可放文本光标的块（通常是空段落），避免文档以表格结尾时点不出光标
    const tableEnd = pos + capNode.nodeSize + node.nodeSize
    let nextAfter = null
    try { nextAfter = tr.doc.nodeAt(tableEnd) } catch { nextAfter = null }
    if (!nextAfter || !nextAfter.isTextblock) tr.insert(tableEnd, richSchema.nodes.paragraph.create())
    try { tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size, pos + capNode.nodeSize + 3)), 1)) } catch { /* ignore */ }
    view.dispatch(tr.scrollIntoView())
    return true
  } catch { return false }
}

/** 当前选区是否在表格内。 */
export function richInTable(view) {
  if (!view) return false
  try { return !!isInTable(view.state) } catch { return false }
}

/** 插入表题：光标在表格内时插到该表格正上方，否则插到当前顶层块之后；已有表题则直接进入编辑。 */
export function insertRichTableCaption(view, attrs) {
  if (!view) return false
  const nodeType = richSchema.nodes.table_caption
  if (!nodeType) return false
  try {
    const { state } = view
    const { $from } = state.selection
    let tablePos = -1
    for (let d = $from.depth; d >= 1; d--) {
      if ($from.node(d).type === richSchema.nodes.table) { tablePos = $from.before(d); break }
    }
    if (tablePos >= 0) {
      try {
        const $t = state.doc.resolve(tablePos)
        const before = $t.nodeBefore
        if (before && before.type === nodeType) {
          const existingPos = tablePos - before.nodeSize
          if (openCaptionEditor(view, existingPos)) return true
        }
      } catch { /* ignore */ }
    }
    const node = nodeType.create(attrs || {})
    const pos = tablePos >= 0 ? tablePos : ($from.depth >= 1 ? Math.min(state.doc.content.size, $from.after(1)) : state.doc.content.size)
    const tr = state.tr.insert(pos, node)
    try {
      const nextPos = Math.min(tr.doc.content.size, pos + node.nodeSize)
      const sel = caretAfterBlock(tr, nextPos)
      if (sel) tr.setSelection(sel)
      else tr.setSelection(Selection.near(tr.doc.resolve(nextPos), 1))
    } catch { /* ignore */ }
    view.dispatch(tr.scrollIntoView())
    return true
  } catch { return false }
}

/** 按 id 找到图题 / 表题并打开原位编辑（供插入图片、插入图题等外部入口调用）。 */
export function openRichCaptionEditor(view, kind, id) {
  if (!view || !view.state) return false
  let pos = -1
  try {
    view.state.doc.descendants((node, p) => {
      if (pos >= 0) return false
      if (node.type.name === kind && (!id || String(node.attrs && node.attrs.id || '') === String(id))) {
        pos = p
        return false
      }
      return true
    })
  } catch { /* ignore */ }
  if (pos < 0) return false
  return openCaptionEditor(view, pos)
}

/** 根据编辑器 DOM 节点找到对应 marker 节点在 doc 中的位置（找不到返回 -1）。 */
export function locateRichMarkerDom(view, dom, type) {
  if (!view || !dom) return -1
  let base = -1
  try { base = view.posAtDOM(dom, 0) } catch { return -1 }
  const doc = view.state.doc
  for (const p of [base, base - 1, base + 1]) {
    if (p < 0 || p > doc.content.size) continue
    try {
      const n = doc.nodeAt(p)
      if (n && n.type.name === type) return p
    } catch { /* ignore */ }
  }
  return -1
}

/** 按节点类型 + 属性找到行内 marker，把光标放到它后面并滚动到视口中间（右栏注释 / 定位跳转用）。 */
export function focusRichMarker(view, type, attrs = {}) {
  if (!view || !view.state) return false
  try {
    let found = -1
    view.state.doc.descendants((node, pos) => {
      if (found >= 0) return false
      if (!node || node.type.name !== type) return true
      const ok = Object.keys(attrs || {}).every(k => String(node.attrs && node.attrs[k]) === String(attrs[k]))
      if (ok) { found = pos; return false }
      return true
    })
    if (found < 0) return false
    const node = view.state.doc.nodeAt(found)
    const size = node ? node.nodeSize : 1
    const safePos = Math.max(0, Math.min(view.state.doc.content.size, found + size))
    let sel = null
    try { sel = Selection.near(view.state.doc.resolve(safePos)) } catch { sel = null }
    if (!sel) return false
    view.dispatch(view.state.tr.setSelection(sel).scrollIntoView())
    try {
      const dom = view.nodeDOM(found)
      if (dom && typeof dom.scrollIntoView === 'function') dom.scrollIntoView({ block: 'center', inline: 'nearest' })
    } catch { /* ignore */ }
    try { view.focus() } catch { /* ignore */ }
    return true
  } catch { return false }
}

/** 更新已有行内 marker 节点的属性（如编辑引用的文献列表 / 前后文字）。 */
export function updateRichMarker(view, pos, type, attrs) {
  if (!view) return false
  const n = view.state.doc.nodeAt(pos)
  if (!n || n.type.name !== type) return false
  try {
    const tr = view.state.tr.setNodeMarkup(pos, null, { ...n.attrs, ...(attrs || {}) })
    view.dispatch(tr)
    return true
  } catch { return false }
}

/** 把一篇文献追加到已有 citation 节点；已存在时不重复添加。返回 'added' | 'exists' | false。 */
export function appendRichCitationKey(view, pos, key) {
  if (!view || !key) return false
  const n = view.state.doc.nodeAt(pos)
  if (!n || n.type.name !== 'citation') return false
  const keys = String(n.attrs && n.attrs.key || '').split(/[,，;；\s]+/).map(s => s.trim()).filter(Boolean)
  if (keys.includes(key)) return 'exists'
  keys.push(key)
  try {
    view.dispatch(view.state.tr.setNodeMarkup(pos, null, { ...n.attrs, key: keys.join('; ') }))
    return 'added'
  } catch { return false }
}

/** 把 [from, to) 范围的文字（行内 `[[查询` / `@查询` 触发串）替换成 citation 节点；返回最终 key 串，失败返回 ''。 */
export function insertRichCitationAtRange(view, from, to, keys) {
  if (!view) return ''
  const list = (Array.isArray(keys) ? keys : String(keys || '').split(/[,，;；\s]+/)).map(s => String(s || '').trim()).filter(Boolean)
  const uniq = [...new Set(list)]
  if (!uniq.length) return ''
  try {
    const { state } = view
    const size = state.doc.content.size
    const a = Math.max(0, Math.min(size, Math.round(Number(from))))
    const b = Math.max(a, Math.min(size, Math.round(Number(to))))
    const node = richSchema.nodes.citation.create({ key: uniq.join('; ') })
    const tr = state.tr.replaceWith(a, b, node)
    tr.setSelection(TextSelection.create(tr.doc, Math.min(tr.doc.content.size, a + node.nodeSize))).scrollIntoView()
    view.dispatch(tr)
    return uniq.join('; ')
  } catch { return '' }
}

/* —— 查找 / 替换（ProseMirror 文档级，支持高亮与替换） —— */
export function findRichMatches(view, query) {
  try { return findMatchesInView(view, query) } catch { return [] }
}

export function highlightRichSearch(view, query, active, matches) {
  if (!view) return
  try {
    const list = Array.isArray(matches) ? matches : findMatchesInView(view, query)
    view.dispatch(view.state.tr.setMeta(WD_SEARCH_KEY, { matches: list, active: Number(active) || 0 }))
  } catch { /* ignore */ }
}

export function selectRichRange(view, from, to, isAtom) {
  if (!view) return false
  try {
    const doc = view.state.doc
    const f = Math.max(0, Math.min(doc.content.size, from))
    const t = Math.max(f, Math.min(doc.content.size, to))
    const sel = isAtom ? NodeSelection.create(doc, f) : TextSelection.create(doc, f, t)
    view.dispatch(view.state.tr.setSelection(sel).scrollIntoView())
    return true
  } catch { return false }
}

export function replaceRichRange(view, from, to, text) {
  if (!view) return false
  try {
    const node = view.state.doc.nodeAt(from)
    if (node && node.isAtom) return false
    view.dispatch(view.state.tr.insertText(String(text == null ? '' : text), from, to))
    return true
  } catch { return false }
}

export function replaceAllRichText(view, query, replacement) {
  if (!view) return 0
  try {
    const matches = collectTextMatches(view.state.doc, query)
    if (!matches.length) return 0
    const tr = view.state.tr
    const text = String(replacement == null ? '' : replacement)
    for (let i = matches.length - 1; i >= 0; i--) tr.insertText(text, matches[i].from, matches[i].to)
    tr.setMeta(WD_SEARCH_KEY, { matches: [], active: -1 })
    view.dispatch(tr)
    return matches.length
  } catch { return 0 }
}

/** 按节点类型 + 属性匹配移除一个行内标记节点（例如新建后未填写而被取消的注释标记）。 */
export function removeRichMarkerByAttrs(view, type, attrs) {
  if (!view) return false
  try {
    let found = null
    view.state.doc.descendants((node, pos) => {
      if (found) return false
      if (!node || node.type.name !== type) return
      const ok = Object.keys(attrs || {}).every(k => String(node.attrs && node.attrs[k]) === String(attrs[k]))
      if (ok) found = { pos, size: node.nodeSize }
    })
    if (!found) return false
    view.dispatch(view.state.tr.delete(found.pos, found.pos + found.size))
    return true
  } catch { return false }
}


/* ───────────────────────── 注释迷你编辑器（结构化引用对象） ───────────────────────── */

function commentDocFromJSON(input) {
  const normalized = normalizeCommentDoc(input, '')
  try { return commentSchema.nodeFromJSON(normalized) } catch { return commentSchema.node('doc', null, [commentSchema.node('paragraph')]) }
}

export function createCommentEditor({ mount, doc, readOnly = false, ariaLabel = '注释内容', focusKey = 'comment-body', onChange, onCitationClick, onEscape }) {
  let view
  const initial = commentDocFromJSON(doc)
  const keys = { 'Mod-z': undo, 'Mod-y': redo, 'Mod-Shift-z': redo }
  if (onEscape) keys['Escape'] = () => { onEscape(); return true }
  const state = EditorState.create({
    doc: initial,
    schema: commentSchema,
    plugins: [history(), keymap(keys), keymap(baseKeymap)],
  })
  view = new EditorView(mount, {
    state,
    editable: () => !readOnly,
    attributes: {
      class: 'wd-comment-pm',
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': ariaLabel,
      spellcheck: 'false',
      'data-focus-key': focusKey,
    },
    dispatchTransaction(tr) {
      const next = view.state.apply(tr)
      view.updateState(next)
      if (tr.docChanged && onChange) {
        try { onChange(view.state.doc.toJSON()) } catch { /* ignore */ }
      }
    },
    handleClickOn(view2, pos, node, nodePos, event) {
      if (!node || node.type.name !== 'note_citation') return false
      if (event) { try { event.preventDefault() } catch { /* ignore */ } }
      if (onCitationClick) onCitationClick(node, nodePos)
      return true
    },
    handlePaste(view2, event) {
      const cd = event && event.clipboardData
      if (!cd) return false
      const text = normalizePasteText((() => { try { return cd.getData('text/plain') || '' } catch { return '' } })())
      event.preventDefault()
      if (!text) return true
      const paras = text.split(/\n{2,}/).filter(p => p !== '')
      const nodes = []
      for (const para of paras) {
        const content = []
        para.split('\n').forEach((ln, i) => {
          if (i > 0) content.push(commentSchema.nodes.hard_break.create())
          if (ln) content.push(commentSchema.text(ln))
        })
        nodes.push(commentSchema.nodes.paragraph.create(null, content))
      }
      if (!nodes.length) return true
      const tr = view2.state.tr
      if (nodes.length === 1) tr.replaceSelection(new Slice(nodes[0].content, 0, 0))
      else tr.replaceSelection(new Slice(Fragment.fromArray(nodes), 0, 0))
      view2.dispatch(tr.scrollIntoView())
      return true
    },
  })
  return {
    view,
    getDoc() { return view.state.doc.toJSON() },
    setDoc(next) {
      try {
        const n = commentDocFromJSON(next)
        view.updateState(EditorState.create({ doc: n, schema: commentSchema, plugins: [history(), keymap(keys), keymap(baseKeymap)] }))
      } catch { /* ignore */ }
    },
    focus() { try { view.focus() } catch { /* ignore */ } },
    destroy() { try { view.destroy() } catch { /* ignore */ } },
    insertCitation(attrs = {}) {
      try {
        const node = commentSchema.nodes.note_citation.create({
          refKey: String(attrs.refKey || ''),
          locator: String(attrs.locator || ''),
          override: String(attrs.override || ''),
        })
        let tr = view.state.tr
        const sel = tr.selection
        if (sel && sel.to !== sel.from) tr = tr.setSelection(TextSelection.create(tr.doc, sel.to))
        tr = tr.replaceSelectionWith(node).scrollIntoView()
        view.dispatch(tr)
        view.focus()
        return true
      } catch { return false }
    },
    updateCitation(pos, attrs = {}) {
      try {
        const node = view.state.doc.nodeAt(pos)
        if (!node || node.type.name !== 'note_citation') return false
        view.dispatch(view.state.tr.setNodeMarkup(pos, null, {
          ...node.attrs,
          ...(attrs.refKey !== undefined ? { refKey: String(attrs.refKey || '') } : {}),
          ...(attrs.locator !== undefined ? { locator: String(attrs.locator || '') } : {}),
          ...(attrs.override !== undefined ? { override: String(attrs.override || '') } : {}),
        }))
        return true
      } catch { return false }
    },
    removeCitation(pos) {
      try {
        const node = view.state.doc.nodeAt(pos)
        if (!node || node.type.name !== 'note_citation') return false
        view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize))
        return true
      } catch { return false }
    },
  }
}
