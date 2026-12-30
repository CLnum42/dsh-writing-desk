import { DOMParser as PMDOMParser, DOMSerializer, Fragment, Slice } from 'prosemirror-model'
import { EditorState, Plugin, PluginKey, TextSelection, NodeSelection, Selection } from 'prosemirror-state'
import { EditorView, Decoration, DecorationSet } from 'prosemirror-view'
import { baseKeymap, toggleMark, setBlockType, wrapIn, lift, chainCommands, exitCode, createParagraphNear, liftEmptyBlock, splitBlock, joinBackward, selectNodeBackward } from 'prosemirror-commands'
import { keymap } from 'prosemirror-keymap'
import { history, undo, redo, closeHistory, undoDepth, redoDepth } from 'prosemirror-history'
import { inputRules, wrappingInputRule, textblockTypeInputRule, undoInputRule, InputRule } from 'prosemirror-inputrules'
import { wrapInList, splitListItem, liftListItem, sinkListItem } from 'prosemirror-schema-list'
import { addRowBefore, addRowAfter, addColumnBefore, addColumnAfter, deleteRow, deleteColumn, isInTable, mergeCells, splitCell, toggleHeaderRow, toggleHeaderColumn, setCellAttr, goToNextCell, columnResizing, tableEditing, moveTableRow, moveTableColumn, selectedRect } from 'prosemirror-tables'
import { richSchema, commentSchema, renderMathHtml } from './schema.js'
import { etr } from './i18n-bridge.js'
export { setEditorTranslator } from './i18n-bridge.js'
import { normalizeCommentDoc } from '../shared/citations-format.js'
import { normalizeRichDoc, richDocIsEmpty } from '../shared/rich-text.js'
import { createPastePlugin } from './paste.js'
import { normalizePasteText } from '../shared/paste-format.js'
import { smartQuoteChar } from '../shared/smart-quotes.js'
import { planZoteroNoteInline } from '../shared/zotero-note-inline.js'
import { captionTargetFromEvent, openCaptionEditor, closeCaptionEditor } from './caption-edit.js'
import { searchPlugin, findRichMatches, highlightRichSearch, selectRichRange, replaceRichRange, replaceAllRichText } from './find.js'
import { clipboardPlugin } from './clipboard.js'
import { noteZoteroPlugin, WD_NOTE_ZOTERO_KEY } from './note-zotero.js'
import { caretAfterBlock, insertRichTable, richTableInfo, richInTable, insertRichTableCaption, insertRichTableNote, openRichCaptionEditor, deleteRichTable, tableBlockDeletePlugin } from './tables.js'
import { createCommentEditor } from './comment-editor.js'
import { lintMarksPlugin, setLintMarks as applyEditorLintMarks, getLintIssueAt, focusLintIssue as focusEditorLintIssue } from './lint-marks.js'
import { focusScopePlugin, setFocusScope as applyEditorFocusScope, WD_FOCUS_SCOPE_KEY } from './focus-scope.js'
import { aiwHighlightPlugin } from './aiw-highlight.js'
export { aiwHighlightPlugin, setRichAiwHighlight, clearRichAiwHighlight, scrollRichVisibleOffsetIntoView } from './aiw-highlight.js'
export { findRichMatches, highlightRichSearch, selectRichRange, replaceRichRange, replaceAllRichText } from './find.js'
export { caretAfterBlock, insertRichTable, richTableInfo, richInTable, insertRichTableCaption, insertRichTableNote, openRichCaptionEditor } from './tables.js'
export { createCommentEditor } from './comment-editor.js'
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
/* ── Zotero 笔记内联层（P9）：截图原位显示 + 引文回链 ──
 * 不改持久化文档：占位符 `[图片批注 · p.5]` 的文字被隐藏，段前插一个块级 widget 显示原图（点开看大图）；
 * 正文里与 Zotero 引文原文一致的区间加 .wd-zcite，点击按 zotero:// 链接跳到 Zotero 对应页 / 批注位置。 */
/** #8 智能引号：把直接输入（非输入法）的 ASCII 直引号 " ' 替换为中文弯引号 “ ” ‘ ’；代码块 / 行内代码不转换。 */
function smartQuotesPlugin(enabled) {
  const isOn = () => {
    try { return typeof enabled === 'function' ? !!enabled() : enabled !== false } catch { return false }
  }
  return new Plugin({
    props: {
      handleTextInput(view, from, to, text) {
        if (!isOn()) return false
        if (text !== '"' && text !== "'") return false
        let $pos
        try { $pos = view.state.doc.resolve(from) } catch { return false }
        const parent = $pos.parent
        if (!parent) return false
        if (parent.type.name === 'code_block' || (parent.type.spec && parent.type.spec.code)) return false
        // 行内代码 mark 内不转换
        try {
          const marks = typeof $pos.marks === 'function' ? $pos.marks() : []
          if (Array.isArray(marks) && marks.some(m => m && m.type && m.type.name === 'code')) return false
        } catch { /* ignore */ }
        const before = typeof parent.textBetween === 'function'
          ? parent.textBetween(0, Math.max(0, Math.min($pos.parentOffset, parent.content.size)), '', '\ufffc')
          : ''
        const ch = smartQuoteChar(text, before)
        if (!ch || ch === text) return false
        try { view.dispatch(view.state.tr.insertText(ch, from, to)) } catch { return false }
        return true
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
  keys['Mod-Alt-b'] = toggleMark(richSchema.marks.strong)
  keys['Mod-i'] = toggleMark(richSchema.marks.em)
  keys['Mod-`'] = toggleMark(richSchema.marks.code)
  keys['Enter'] = (state, dispatch, view) => {
    // 列表项内 Enter 拆分；否则用基础行为
    const inList = state.selection.$from.depth > 1 && state.selection.$from.node(-1).type.name === 'list_item'
    if (inList) return splitListItem(richSchema.nodes.list_item)(state, dispatch, view)
    return false
  }
  keys['Tab'] = (state, dispatch, view) => {
    // 表格内 Tab：跳到下一格；最后一格自动在表格末尾新增一行并落到新行第一格（#4）
    if (isInTable(state)) {
      if (goToNextCell(1)(state, dispatch, view)) return true
      if (addRowAfter(state, dispatch) && view && view.state) {
        try { goToNextCell(1)(view.state, view.dispatch, view) } catch { /* ignore */ }
      }
      return true
    }
    const inList = state.selection.$from.depth > 1 && state.selection.$from.node(-1).type.name === 'list_item'
    if (inList) return sinkListItem(richSchema.nodes.list_item)(state, dispatch, view)
    return false
  }
  keys['Shift-Tab'] = (state, dispatch, view) => {
    if (isInTable(state)) { goToNextCell(-1)(state, dispatch, view); return true }
    const inList = state.selection.$from.depth > 1 && state.selection.$from.node(-1).type.name === 'list_item'
    if (inList) return liftListItem(richSchema.nodes.list_item)(state, dispatch, view)
    return false
  }
  if (opts.onSave) keys['Mod-s'] = () => { opts.onSave(); return true }
  if (opts.onEscape) keys['Escape'] = () => { opts.onEscape(); return true }
  // tableBlockDeletePlugin 必须排在 keymap(baseKeymap) 之前：NodeSelection 选中整表 / 拖选覆盖整表时，
  // baseKeymap 的 deleteSelection 会先吃掉 Backspace/Delete 并只删表格节点，把自定义整表删除插件挡在后面。
  const plugins = [history(), inputRules({ rules }), columnResizing({ handleWidth: 5, cellMinWidth: 48, defaultCellMinWidth: 90 }), tableBlockDeletePlugin(), keymap(keys), keymap(baseKeymap), searchPlugin(), aiwHighlightPlugin()]
  const cp = clipboardPlugin(opts)
  if (cp) plugins.push(cp)
  plugins.push(createPastePlugin({
    onPasteImage: opts.onPasteImage,
    onPasted: opts.onPasted,
    onPasteError: opts.onPasteError,
    onPasteStart: opts.onPasteStart,
  }))
  if (opts.noteZotero && opts.noteZHolder) plugins.push(noteZoteroPlugin(opts.noteZHolder, opts.noteZotero))
  plugins.push(smartQuotesPlugin(opts.smartQuotes))
  plugins.push(tableEditing())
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

function pmDocIsEmpty(node) {
  if (!node) return true
  if (node.isText) return !String(node.text || '').trim()
  const name = node.type && node.type.name
  if (name === 'hard_break' || name === 'horizontal_rule' || name === 'comment_ref' || name === 'note_ref' || name === 'citation' || name === 'xref' || name === 'figure' || name === 'table_caption' || name === 'table_note' || name === 'math_inline' || name === 'math_block') return false
  if (node.isAtom) return false
  let empty = true
  node.forEach(child => { if (empty) empty = pmDocIsEmpty(child) })
  return empty
}

function richEditorBlankClick(view, event) {
  if (!view || !view.dom || !event) return false
  const root = view.dom
  const t = event.target
  if (t === root) return true
  // 点击在正文文本 / 块级内容上，交给 ProseMirror 自己定位光标
  if (t && t.nodeType === 1 && root.contains && root.contains(t)) {
    const block = typeof t.closest === 'function' ? t.closest('p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th,figure,table,hr') : null
    if (block && root.contains(block)) return false
  }
  return false
}

export function createRichEditor({ mount, doc, readOnly = false, ariaLabel = '', focusKey = 'lib-detail-content', placeholder = '', writingLanguage = 'zh', onChange, onSelectionChange, onSave, onEscape, onFocus, onBlur, onPasteImage, onPasted, onPasteError, onPasteStart, onMathEdit, onNoteRefClick, onChatRefClick, onAnnoRefClick, onCitationClick, onXrefClick, noteZotero, smartQuotes }) {
  const initial = docFromJSON(doc)
  const noteZHolder = noteZotero ? { data: null } : null
  const pluginOpts = { onSave, onEscape, onPasteImage, onPasted, onPasteError, onPasteStart, noteZotero, noteZHolder, smartQuotes }
  let view
  let placeholderEl = null
  let syncEmpty = () => {}
  // 空态同步插件：任何 state 更新（含绕过 dispatchTransaction 的 setDoc / 外部 updateState）后都重算 is-empty 与占位位置，
  // 保证键入内容后「写本小节主旨与思路…」等占位一定消失，清空后恢复。
  const emptySyncPlugin = new Plugin({
    key: new PluginKey('wd-empty-sync'),
    view: () => ({
      update(v, prev) {
        try { if (v.state.doc !== prev.doc) syncEmpty() } catch { /* ignore */ }
      },
    }),
  })
  const pluginsNow = () => [...buildPlugins(pluginOpts), lintMarksPlugin(), focusScopePlugin(), emptySyncPlugin]
  const state = EditorState.create({
    doc: initial,
    schema: richSchema,
    plugins: pluginsNow(),
  })
  view = new EditorView(mount, {
    state,
    editable: () => !readOnly,
    attributes: {
      class: 'wd-rich-pm',
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': ariaLabel || etr('rich.ed.ariaNoteBody', null, '笔记正文'),
      spellcheck: 'false',
      'data-focus-key': focusKey, 'data-writing-lang': writingLanguage === 'en' ? 'en' : 'zh',
    },
    dispatchTransaction(tr) {
      const next = view.state.apply(tr)
      view.updateState(next)
      if (tr.docChanged) {
        syncEmpty()
        if (onChange) onChange(view.state.doc.toJSON())
      }
      if (tr.docChanged || tr.selectionSet) {
        // 空文档里光标点进来 / 主题或缩进切换后，选择变化时顺手把占位层对齐到首行缩进后的起点
        try { if (mount && mount.classList && mount.classList.contains('is-empty')) positionPlaceholder() } catch { /* ignore */ }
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
      if (node && node.type.name === 'chat_ref') {
        if (event && typeof event.preventDefault === 'function') { try { event.preventDefault() } catch { /* ignore */ } }
        if (onChatRefClick) onChatRefClick(node.attrs || {}, nodePos, event)
        return true
      }
      if (node && node.type.name === 'anno_ref') {
        if (event && typeof event.preventDefault === 'function') { try { event.preventDefault() } catch { /* ignore */ } }
        if (onAnnoRefClick) onAnnoRefClick(node.attrs || {}, nodePos, event)
        return true
      }
      if (node && node.type.name === 'citation' && onCitationClick) { try { if (event && typeof event.preventDefault === 'function') event.preventDefault() } catch { /* ignore */ } onCitationClick(node.attrs || {}, nodePos, event); return true }
      if (node && node.type.name === 'xref' && onXrefClick) {
        if (event && typeof event.preventDefault === 'function') { try { event.preventDefault() } catch { /* ignore */ } }
        onXrefClick(node.attrs || {}, nodePos, event)
        return true
      }
      if (!node || (node.type.name !== 'math_inline' && node.type.name !== 'math_block')) return false
      if (!readOnly && event && event.detail >= 2 && onMathEdit) { onMathEdit(node, nodePos); return true }
      return false
    },
    handleDOMEvents: {
      focus() { if (onFocus) onFocus(); return false },
      blur() { if (onBlur) onBlur(); return false },
      mousedown(view, event) {
        if (!event || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false
        const cap = captionTargetFromEvent(view, event, null, -1)
        if (cap) {
          const opened = openCaptionEditor(view, cap.pos, { clickX: event.clientX, clickY: event.clientY })
          if (opened) {
            try { event.preventDefault() } catch { /* ignore */ }
            return true
          }
        }
        // 点击正文末尾下方 / 空白区：聚焦到当前文档末尾，不新建段落
        if (!readOnly && richEditorBlankClick(view, event)) {
          try { event.preventDefault() } catch { /* ignore */ }
          focusEditorEnd()
          return true
        }
        return false
      },
    },
  })
  function focusEditorEnd() {
    if (readOnly) return
    try { view.focus() } catch { /* ignore */ }
    try {
      const sel = Selection.atEnd(view.state.doc)
      view.dispatch(view.state.tr.setSelection(sel).scrollIntoView())
    } catch { /* ignore */ }
  }

  // 占位文案统一由外层容器的独立节点渲染：不进入 contenteditable，随空态实时显示 / 隐藏
  if (placeholder && typeof document !== 'undefined') {
    try {
      const docNode = mount && mount.ownerDocument ? mount.ownerDocument : document
      placeholderEl = docNode.createElement('div')
      placeholderEl.className = 'wd-rich-placeholder'
      placeholderEl.setAttribute('aria-hidden', 'true')
      placeholderEl.textContent = String(placeholder)
      mount.appendChild(placeholderEl)
    } catch { placeholderEl = null }
  }
  // 空文档的唯一段落若带首行缩进（如正文 text-indent: 2em），光标起点在缩进之后；占位文字必须一起右移，否则看起来光标落在占位文字中间
  const firstParagraphIndent = () => {
    try {
      const st = view.state.doc
      if (st.childCount !== 1 || !st.firstChild || st.firstChild.type.name !== 'paragraph') return 0
      if (typeof getComputedStyle !== 'function') return 0
      const first = view.dom && view.dom.firstElementChild
      if (!first) return 0
      const raw = getComputedStyle(first).textIndent
      const val = parseFloat(raw)
      if (!isFinite(val)) return 0
      // 百分比缩进按所在块宽度折算
      if (/%\s*$/.test(String(raw)) && first.clientWidth) return Math.max(0, first.clientWidth * val / 100)
      return Math.max(0, val)
    } catch { return 0 }
  }
  const positionPlaceholder = () => {
    if (!placeholderEl || !view || !view.dom) return
    try {
      const cs = typeof getComputedStyle === 'function' ? getComputedStyle(view.dom) : null
      const pt = cs ? parseFloat(cs.paddingTop) || 0 : 0
      const pl = cs ? parseFloat(cs.paddingLeft) || 0 : 0
      const pr = cs ? parseFloat(cs.paddingRight) || 0 : 0
      const dom = view.dom
      const mountW = mount && typeof mount.clientWidth === 'number' ? mount.clientWidth : 0
      const domL = dom.offsetLeft || 0
      const domT = dom.offsetTop || 0
      const domW = dom.offsetWidth || 0
      const indent = firstParagraphIndent()
      placeholderEl.style.top = `${domT + pt}px`
      placeholderEl.style.left = `${domL + pl + indent}px`
      placeholderEl.style.right = `${Math.max(0, mountW - domL - domW + pr)}px`
      // 规划稿等矮小挂载区：占位文案会随栏宽折成多行，绝对定位不占高度，会把下一节标题盖住；按实际占位高度临时撑开
      if (mount && mount.classList && mount.classList.contains('wd-plan-rich-mount') && mount.style) {
        const phH = placeholderEl.offsetHeight || 0
        if (phH > 0) mount.style.minHeight = `${Math.ceil(domT + pt + phH)}px`
      }
    } catch { /* ignore */ }
  }
  // 点击挂载容器里 ProseMirror 之外的 padding / 空白区，也聚焦到正文末尾
  const onMountMouseDown = event => {
    if (readOnly || !event || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (!view.dom || event.target === view.dom || (view.dom.contains && view.dom.contains(event.target))) return
    const t = event.target
    const interactive = t && typeof t.closest === 'function' ? t.closest('button,input,textarea,select,a,label,[contenteditable="true"]') : null
    if (interactive) return
    try { event.preventDefault() } catch { /* ignore */ }
    focusEditorEnd()
  }
  if (mount && typeof mount.addEventListener === 'function') mount.addEventListener('mousedown', onMountMouseDown)
  // 让外部容器知道当前是否为空（在任意文档变动 / 撤销重做 / setDoc 后都刷新）
  syncEmpty = () => {
    const empty = !readOnly && pmDocIsEmpty(view.state.doc)
    if (mount && mount.classList) mount.classList.toggle('is-empty', empty)
    if (!empty && mount && mount.style && mount.classList && mount.classList.contains('wd-plan-rich-mount')) mount.style.minHeight = ''
    if (empty) positionPlaceholder()
  }
  // 窗口缩放 / 侧栏折叠 / 面板变宽时占位层要跟着文字起点重新定位（首行缩进依赖字体大小与排版）
  const onPlaceholderResize = () => {
    try { if (mount && mount.classList && mount.classList.contains('is-empty')) positionPlaceholder() } catch { /* ignore */ }
  }
  let placeholderRO = null
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', onPlaceholderResize)
  if (mount && typeof ResizeObserver === 'function') {
    try { placeholderRO = new ResizeObserver(onPlaceholderResize); placeholderRO.observe(mount) } catch { placeholderRO = null }
  }
  syncEmpty()
  return {
    view,
    getDoc() { return safeNormalize(view.state.doc.toJSON()) },
    setDoc(nextDoc) {
      closeCaptionEditor(false, view)
      const next = EditorState.create({ doc: docFromJSON(nextDoc), schema: richSchema, plugins: pluginsNow() })
      view.updateState(next)
      syncEmpty()
    },
    /** 以一次可撤销事务替换整篇文档：进入编辑器撤销栈（⌘Z 可退回替换前），不重建 EditorState。 */
    replaceDoc(nextDoc) {
      closeCaptionEditor(false, view)
      view.dispatch(replaceRichDocTr(view.state, nextDoc))
      syncEmpty()
    },
    focusEnd: focusEditorEnd,
    isReadOnly() { return !!readOnly },
    setReadOnly(next) {
      readOnly = next === true
      try { view.setProps({ editable: () => !readOnly }) } catch { /* ignore */ }
      return readOnly
    },
    /** Zotero 媒体数据（截图 + 引文回链）到位后调用：在正文里原位画出截图、把引文变成可点的回链。 */
    setNoteZotero(data) {
      if (!noteZHolder) return
      noteZHolder.data = data || null
      try { view.dispatch(view.state.tr.setMeta(WD_NOTE_ZOTERO_KEY, { data: noteZHolder.data })) } catch (e) { console.error('[writing-desk] setNoteZotero failed', e) }
    },
    /** P0-3 行内体检：按当前章节草稿与 lint 问题清单刷新细下划线标记；不写入文档，不进入撤销栈。 */
    setLintMarks(config) {
      try { applyEditorLintMarks(view, config) } catch { /* ignore */ }
    },
    getLintIssue(idx) { return getLintIssueAt(view, idx) },
    focusLintIssue(idx) { return focusEditorLintIssue(view, idx) },
    /** P0-6 专注 3.0：句式聚焦（当前句轻高亮，其余略弱），只加装饰不改文档。 */
    setFocusScope(config) {
      try { applyEditorFocusScope(view, config) } catch { /* ignore */ }
    },
    getFocusScope() {
      try { const st = WD_FOCUS_SCOPE_KEY.getState(view.state); return { sentence: !!(st && st.sentence), paragraph: !!(st && st.paragraph) } } catch { return { sentence: false, paragraph: false } }
    },
    /** 「继续上次」：把光标放回上次保存的文档位置（越界时就近落点），并聚焦编辑器。 */
    focusAtDocPos(rawPos) {
      try {
        const size = view.state.doc.content.size
        const p = Math.max(0, Math.min(size, Math.round(Number(rawPos) || 0)))
        const sel = TextSelection.near(view.state.doc.resolve(p))
        view.dispatch(view.state.tr.setSelection(sel).scrollIntoView())
        try { view.focus() } catch { /* ignore */ }
        return true
      } catch { return false }
    },
    /** 「继续上次」的纯文本偏移兜底：按文本块顺序累计文本长度定位，适合旧文本面记下的位置。 */
    focusAtPlainOffset(rawOffset) {
      try {
        const target = Math.max(0, Math.round(Number(rawOffset) || 0))
        let acc = 0
        let pos = null
        view.state.doc.descendants((node, nodePos) => {
          if (pos != null) return false
          if (!node.isTextblock) return true
          const len = node.content.size
          if (target <= acc + len) {
            pos = nodePos + 1 + Math.max(0, Math.min(len, target - acc))
            return false
          }
          acc += len + 1
          return false
        })
        if (pos == null) pos = Math.min(view.state.doc.content.size, 1)
        const sel = TextSelection.near(view.state.doc.resolve(Math.max(0, Math.min(view.state.doc.content.size, pos))))
        view.dispatch(view.state.tr.setSelection(sel).scrollIntoView())
        try { view.focus() } catch { /* ignore */ }
        return true
      } catch { return false }
    },
    focus() { try { view.focus() } catch { /* ignore */ } },
    destroy() {
      closeCaptionEditor(false, view)
      if (mount && typeof mount.removeEventListener === 'function') mount.removeEventListener('mousedown', onMountMouseDown)
      if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('resize', onPlaceholderResize)
      if (placeholderRO) { try { placeholderRO.disconnect() } catch { /* ignore */ } placeholderRO = null }
      if (placeholderEl && placeholderEl.parentNode) { try { placeholderEl.parentNode.removeChild(placeholderEl) } catch { /* ignore */ } }
      placeholderEl = null
      try { view.destroy() } catch { /* ignore */ }
    },
    syncEmpty,
  }
}
/* ── #4 表格编辑辅助命令：移动当前行 / 列，设置单元格对齐 ── */
function moveCurrentTableCell(dir, axis) {
  return (state, dispatch, view) => {
    if (!isInTable(state)) return false
    try {
      const rect = selectedRect(state)
      // selectedRect 的 bottom/right 是开区间上界：单格时 bottom = 所在行 + 1
      const from = axis === 'row' ? (dir < 0 ? rect.top : rect.bottom - 1) : (dir < 0 ? rect.left : rect.right - 1)
      const to = from + dir
      const size = axis === 'row' ? rect.map.height : rect.map.width
      if (from < 0 || to < 0 || to >= size) return false
      return (axis === 'row' ? moveTableRow : moveTableColumn)({ from, to })(state, dispatch, view)
    } catch { return false }
  }
}
function moveCurrentTableRow(dir) { return moveCurrentTableCell(dir, 'row') }
function moveCurrentTableColumn(dir) { return moveCurrentTableCell(dir, 'col') }
function setCurrentTableCellAlign(align) {
  return (state, dispatch, view) => {
    if (!isInTable(state)) return false
    return setCellAttr('align', align)(state, dispatch, view)
  }
}
function setCurrentTableCellBackground(color) {
  return (state, dispatch, view) => {
    if (!isInTable(state)) return false
    return setCellAttr('background', color || '')(state, dispatch, view)
  }
}

export function execRichCommand(view, name, arg) {
  if (!view) return false
  const { state, dispatch } = view
  const schema = richSchema
  const run = cmd => cmd(state, dispatch, view)
  switch (name) {
    case 'bold': {
      if (state.selection.empty) { const mt = schema.marks.strong, ms = state.storedMarks || state.selection.$from.marks(); dispatch(ms.some(m => m.type === mt) ? state.tr.removeStoredMark(mt) : state.tr.addStoredMark(mt.create())); return true }
      return run(toggleMark(schema.marks.strong))
    }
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
      // 块类型转换与去 mark 必须在同一个事务里完成：先后对旧 state 分别 dispatch 会触发
      // “Applying a mismatched transaction”，且第二个事务会覆盖第一个事务的结果。
      let tr = state.tr
      let blockConverted = false
      setBlockType(schema.nodes.paragraph)(state, nextTr => { tr = nextTr; blockConverted = true })
      tr.removeMark(state.selection.from, state.selection.to)
      if (!tr.docChanged) return false
      dispatch(tr)
      return blockConverted || tr.docChanged
    }
    case 'table_add_row': return run(addRowAfter)
    case 'table_add_row_before': return run(addRowBefore)
    case 'table_add_col': return run(addColumnAfter)
    case 'table_add_col_before': return run(addColumnBefore)
    case 'table_del_row': return run(deleteRow)
    case 'table_del_col': return run(deleteColumn)
    case 'table_del': return run(deleteRichTable)
    case 'table_row_up': return run(moveCurrentTableRow(-1))
    case 'table_row_down': return run(moveCurrentTableRow(1))
    case 'table_col_left': return run(moveCurrentTableColumn(-1))
    case 'table_col_right': return run(moveCurrentTableColumn(1))
    case 'table_merge': return run(mergeCells)
    case 'table_split': return run(splitCell)
    case 'table_header_row': return run(toggleHeaderRow)
    case 'table_header_col': return run(toggleHeaderColumn)
    case 'table_align_left': return run(setCurrentTableCellAlign('left'))
    case 'table_align_center': return run(setCurrentTableCellAlign('center'))
    case 'table_align_right': return run(setCurrentTableCellAlign('right'))
    case 'table_align_clear': return run(setCurrentTableCellAlign(''))
    case 'table_bg_clear': return run(setCurrentTableCellBackground(''))
    case 'table_bg_gray': return run(setCurrentTableCellBackground('#f2f2f2'))
    case 'table_bg_blue': return run(setCurrentTableCellBackground('#e8eef7'))
    case 'table_bg_yellow': return run(setCurrentTableCellBackground('#fdf3d8'))
    case 'table_bg_green': return run(setCurrentTableCellBackground('#e7f3e7'))
    case 'table_note': return insertRichTableNote(view)
    case 'table_caption': return insertRichTableCaption(view)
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
  const lines = clean.replace(/\r\n?/g, '\n').split(/\n+/).map(line => line.replace(/^>\s/, '').trim()).filter(Boolean)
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

/**
 * 在指定位置（或当前光标）插入纯文本段落，并在最后一段末尾追加一个文献引用节点；
 * 用于把批注（摘录 + 自动引用）拖进规划稿 / 正文。citationAttrs = { key, prefix?, suffix?, locator? }。
 * 没有有效 key 时退化为 insertRichPlainText 的纯文本插入。
 */
export function insertRichTextWithCitation(view, text, citationAttrs, rawPos) {
  if (!view || !view.state) return false
  const clean = normalizePasteText(String(text == null ? '' : text))
  const lines = clean.replace(/\r\n?/g, '\n').split(/\n+/).map(line => line.replace(/^>\s/, '').trim()).filter(Boolean)
  if (!lines.length) return false
  const citeType = richSchema.nodes.citation
  const key = String((citationAttrs && citationAttrs.key) || '').trim()
  const canCite = !!(citeType && key)
  try {
    const nodes = lines.map((line, i) => {
      const content = [richSchema.text(line)]
      if (canCite && i === lines.length - 1) {
        content.push(richSchema.text(' '))
        content.push(citeType.create({
          key,
          prefix: String((citationAttrs && citationAttrs.prefix) || ''),
          suffix: String((citationAttrs && citationAttrs.suffix) || ''),
          locator: String((citationAttrs && citationAttrs.locator) || ''),
        }))
      }
      return richSchema.nodes.paragraph.create(null, content)
    })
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

/**
 * P0-2：把批注摘录插入为「引文块 + 结构化引用」。
 * 引文块 = blockquote（摘录按空行分段，段内单换行保留为 hard_break），最后一段末尾追加 citation 节点
 * （key / prefix / suffix / locator）；块后补一个空段落并把光标放进去，作者可直接写评论。
 * 插入在当前顶层块之后（当前块为空段落时替换它）；整次插入关闭历史分组，⌘Z 可一步撤销。
 */
export function insertRichExcerptWithCitation(view, text, citationAttrs, rawPos) {
  if (!view || !view.state) return false
  const clean = normalizePasteText(String(text == null ? '' : text)).replace(/\r\n?/g, '\n').trim()
  if (!clean) return false
  const chunks = clean.split(/\n{2,}/).map(chunk => chunk.split('\n').map(line => line.replace(/^>\s?/, '').trim()).filter(Boolean)).filter(lines => lines.length)
  if (!chunks.length) return false
  const citeType = richSchema.nodes.citation
  const key = String((citationAttrs && citationAttrs.key) || '').trim()
  const canCite = !!(citeType && key)
  const breakType = richSchema.nodes.hard_break
  try {
    const paras = chunks.map((lines, idx) => {
      const content = []
      lines.forEach((line, i) => {
        if (i && breakType) content.push(breakType.create())
        content.push(richSchema.text(line))
      })
      if (canCite && idx === chunks.length - 1) {
        if (content.length) content.push(richSchema.text(' '))
        content.push(citeType.create({
          key,
          prefix: String((citationAttrs && citationAttrs.prefix) || ''),
          suffix: String((citationAttrs && citationAttrs.suffix) || ''),
          locator: String((citationAttrs && citationAttrs.locator) || ''),
        }))
      }
      return richSchema.nodes.paragraph.create(null, content)
    })
    const quoteNode = richSchema.nodes.blockquote.create(null, paras)
    const afterNode = richSchema.nodes.paragraph.create()
    const state = view.state
    const tr = state.tr
    let pos = state.selection.to
    if (typeof rawPos === 'number' && isFinite(rawPos)) pos = Math.max(0, Math.min(state.doc.content.size, Math.round(rawPos)))
    const $pos = tr.doc.resolve(pos)
    let insertAt = pos
    let replaceFrom = -1
    let replaceTo = -1
    if ($pos.depth >= 1) {
      const top = $pos.node(1)
      const start = $pos.before(1)
      const end = $pos.after(1)
      if (top && top.type.name === 'paragraph' && top.content.size === 0) {
        replaceFrom = start
        replaceTo = end
        insertAt = start
      } else {
        insertAt = end
      }
    } else if ($pos.parent && $pos.parent.type.name === 'paragraph' && $pos.parent.content.size === 0) {
      replaceFrom = 0
      replaceTo = state.doc.content.size
      insertAt = 0
    }
    if (replaceFrom >= 0) tr.replaceWith(replaceFrom, replaceTo, Fragment.fromArray([quoteNode, afterNode]))
    else tr.insert(insertAt, Fragment.fromArray([quoteNode, afterNode]))
    const caret = Math.max(0, Math.min(tr.doc.content.size, insertAt + quoteNode.nodeSize + 1))
    tr.setSelection(TextSelection.create(tr.doc, caret))
    view.dispatch(closeHistory(tr).scrollIntoView())
    return true
  } catch { return false }
}

/**
 * 批次 11：一次插入一组块（段落 + figure 图片块），用于把带 Zotero 截图的笔记整条插入正文：
 * blocks = [{ type:'paragraph', text }, { type:'figure', attrs:{ id, label, caption, fileId } }, ...]
 * 与 insertRichPlainText 相同按落点（rawPos 或当前光标）插入；整组一个事务，可一步撤销。
 */
export function insertRichBlocks(view, blocks, rawPos) {
  if (!view || !view.state || !Array.isArray(blocks) || !blocks.length) return false
  const nodes = []
  try {
    for (const b of blocks) {
      if (!b) continue
      if (b.type === 'figure') {
        const fig = richSchema.nodes.figure.create(b.attrs || {})
        if (fig) nodes.push(fig)
        continue
      }
      const text = String(b.text == null ? '' : b.text).replace(/\r\n?/g, '\n').trim()
      if (!text) continue
      nodes.push(richSchema.nodes.paragraph.create(null, [richSchema.text(text)]))
    }
  } catch { return false }
  if (!nodes.length) return false
  try {
    const state = view.state
    const tr = state.tr
    let pos = state.selection.to
    if (typeof rawPos === 'number' && isFinite(rawPos)) pos = Math.max(0, Math.min(state.doc.content.size, Math.round(rawPos)))
    const $pos = tr.doc.resolve(pos)
    if (!$pos.parent.inlineContent) pos = Selection.near($pos, 1).from
    tr.setSelection(TextSelection.create(tr.doc, pos))
    if (nodes.length === 1 && nodes[0].type.name === 'paragraph') {
      tr.replaceSelection(new Slice(nodes[0].content, 0, 0))
    } else {
      tr.replaceSelection(new Slice(Fragment.fromArray(nodes), 0, 0))
    }
    // 末尾是图片块 / 公式块时把光标落到可输入的文本块里，避免看不见光标
    try {
      const sel = tr.selection
      if (!sel.$from.parent.inlineContent) {
        const fixed = caretAfterBlock(tr, sel.to)
        if (fixed) tr.setSelection(fixed)
      }
    } catch { /* ignore */ }
    view.dispatch(tr.scrollIntoView())
    return true
  } catch { return false }
}

/**
 * 整篇替换为可撤销事务：把文档内容换成 nextDoc，并结束当前撤销分组，让这次替换成为独立的一步历史。
 * 与 setDoc（新建 EditorState、不入历史）相对：AI 写入等「希望用户能 ⌘Z 退回」的整篇替换走这里。
 */
export function replaceRichDocTr(state, nextDoc) {
  const next = docFromJSON(nextDoc)
  // 内容完全相同时不产生步骤，避免给撤销栈塞一条「看不出变化」的记录
  if (next.content.eq(state.doc.content)) return state.tr
  const tr = state.tr.replaceWith(0, state.doc.content.size, next.content)
  return closeHistory(tr)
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

