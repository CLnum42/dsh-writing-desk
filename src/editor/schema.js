import { etr } from './i18n-bridge.js'
import { Schema } from 'prosemirror-model'
import { tableNodes } from 'prosemirror-tables'
import katex from 'katex'
import { richSafeHref } from '../shared/rich-text.js'

function readCellAlign(dom) {
  try {
    const st = String(dom.getAttribute('style') || '')
    const m = /text-align\s*:\s*([a-z-]+)/i.exec(st)
    const raw = (m && m[1] || dom.getAttribute('align') || '').toLowerCase()
    if (raw === 'center' || raw === 'right' || raw === 'left' || raw === 'start' || raw === 'end') {
      return raw === 'end' ? 'right' : raw === 'start' ? 'left' : raw
    }
  } catch { /* ignore */ }
  return ''
}

function readCellBackground(dom) {
  try {
    const st = String(dom.getAttribute('style') || '')
    const m = /background(?:-color)?\s*:\s*([^;]+)/i.exec(st)
    const raw = String((m && m[1]) || '').trim().toLowerCase()
    return /^#[0-9a-f]{3,8}$/.test(raw) ? raw : ''
  } catch { /* ignore */ }
  return ''
}

function appendCellStyle(attrs, rule) {
  const cur = String(attrs.style || '').trim()
  attrs.style = cur ? `${cur.replace(/;\s*$/, '')};${rule}` : rule
}

const table = tableNodes({
  tableGroup: 'block',
  cellContent: 'block+',
  cellAttributes: {
    align: {
      default: '',
      getFromDOM: readCellAlign,
      setDOMAttr(value, attrs) {
        if (value === 'left' || value === 'center' || value === 'right') appendCellStyle(attrs, `text-align:${value}`)
      },
    },
    background: {
      default: '',
      getFromDOM: readCellBackground,
      setDOMAttr(value, attrs) {
        if (/^#[0-9a-f]{3,8}$/i.test(String(value || ''))) appendCellStyle(attrs, `background-color:${value}`)
      },
    },
  },
})

function listItemSpec() {
  return {
    content: 'paragraph block*',
    defining: true,
    parseDOM: [{ tag: 'li' }],
    toDOM() { return ['li', 0] },
  }
}

function mathDom(tex, display) {
  const source = String(tex || '')
  return ['span', { class: `wd-rd-math${display ? ' wd-rd-math-display' : ''}`, 'data-math-display': display ? '1' : '0', 'data-math-tex': source, contenteditable: 'false' }]
}

export function renderMathHtml(tex, display = false) {
  try {
    return katex.renderToString(String(tex || ''), { throwOnError: false, displayMode: !!display, strict: 'ignore', trust: false, output: 'html' })
  } catch {
    return String(tex || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  }
}

export const richSchema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      content: 'inline*',
      group: 'block',
      parseDOM: [{ tag: 'p' }],
      toDOM() { return ['p', 0] },
    },
    heading: {
      attrs: { level: { default: 1 } },
      content: 'inline*',
      group: 'block',
      defining: true,
      parseDOM: [
        { tag: 'h1', attrs: { level: 1 } },
        { tag: 'h2', attrs: { level: 2 } },
        { tag: 'h3', attrs: { level: 3 } },
        { tag: 'h4', attrs: { level: 4 } },
      ],
      toDOM(node) { return [`h${Math.max(1, Math.min(4, Number(node.attrs.level) || 1))}`, 0] },
    },
    blockquote: {
      content: 'block+',
      group: 'block',
      defining: true,
      parseDOM: [{ tag: 'blockquote' }],
      toDOM() { return ['blockquote', 0] },
    },
    horizontal_rule: {
      group: 'block',
      parseDOM: [{ tag: 'hr' }],
      toDOM() { return ['hr'] },
    },
    code_block: {
      content: 'text*',
      marks: '',
      group: 'block',
      code: true,
      defining: true,
      parseDOM: [{ tag: 'pre', preserveWhitespace: 'full' }],
      toDOM() { return ['pre', ['code', 0]] },
    },
    bullet_list: {
      content: 'list_item+',
      group: 'block',
      parseDOM: [{ tag: 'ul' }],
      toDOM() { return ['ul', 0] },
    },
    ordered_list: {
      attrs: { start: { default: 1 } },
      content: 'list_item+',
      group: 'block',
      parseDOM: [{
        tag: 'ol',
        getAttrs(dom) {
          const n = Math.round(Number(dom && dom.getAttribute ? dom.getAttribute('start') : 1) || 1)
          return { start: Math.max(1, Math.min(100000, n)) }
        },
      }],
      toDOM(node) {
        const attrs = Number(node.attrs.start) > 1 ? { start: String(Number(node.attrs.start)) } : null
        return attrs ? ['ol', attrs, 0] : ['ol', 0]
      },
    },
    list_item: listItemSpec(),
    text: { group: 'inline' },
    hard_break: {
      inline: true,
      group: 'inline',
      selectable: false,
      parseDOM: [{ tag: 'br' }],
      toDOM() { return ['br'] },
    },
    comment_ref: {
      inline: true,
      group: 'inline',
      atom: true,
      selectable: true,
      attrs: { marker: { default: 1 }, cid: { default: '' }, payload: { default: '' } },
      parseDOM: [{ tag: 'sup[data-comment-marker]', getAttrs(dom) { return { marker: Number(dom.getAttribute('data-comment-marker')) || 1, cid: dom.getAttribute('data-comment-id') || '', payload: dom.getAttribute('data-comment-payload') || '' } } }],
      toDOM(node) {
        const n = Math.max(1, Math.round(Number(node.attrs.marker) || 1))
        const cid = String(node.attrs.cid || '')
        const attrs = { class: 'wd-rd-comment', 'data-comment-marker': String(n), title: etr('rich.ed.commentTip', { n }, `注释 ${n}`) }
        if (cid) attrs['data-comment-id'] = cid
        return ['sup', attrs, String(n)]
      },
    },
    citation: {
      inline: true,
      group: 'inline',
      atom: true,
      selectable: true,
      attrs: { key: { default: '' }, prefix: { default: '' }, suffix: { default: '' }, locator: { default: '' } },
      parseDOM: [{ tag: 'span[data-cite-key]', getAttrs(dom) { return { key: dom.getAttribute('data-cite-key') || '', prefix: dom.getAttribute('data-cite-prefix') || '', suffix: dom.getAttribute('data-cite-suffix') || '', locator: dom.getAttribute('data-cite-locator') || '' } } }],
      toDOM(node) {
        const key = String(node.attrs.key || '')
        const prefix = String(node.attrs.prefix || '')
        const suffix = String(node.attrs.suffix || '')
        const locator = String(node.attrs.locator || '')
        const domAttrs = { class: 'wd-rd-cite', 'data-cite-key': key, title: etr('rich.ed.citeTip', { key }, `引用：${key}`) }
        if (prefix) domAttrs['data-cite-prefix'] = prefix
        if (suffix) domAttrs['data-cite-suffix'] = suffix
        if (locator) domAttrs['data-cite-locator'] = locator
        return ['span', domAttrs, `[${key}]`]
      },
    },
    note_ref: {
      inline: true,
      group: 'inline',
      atom: true,
      selectable: true,
      draggable: true,
      attrs: { noteId: { default: '' }, label: { default: '' }, source: { default: '' } },
      parseDOM: [{
        tag: 'span[data-note-ref]',
        getAttrs(dom) {
          // 只读 data-* 属性：DOM 里现在是「图标 + 标题 + 来源」三段，回退 textContent 会把来源拼进标题
          return {
            noteId: dom.getAttribute('data-note-id') || '',
            label: dom.getAttribute('data-note-label') || '',
            source: dom.getAttribute('data-note-source') || '',
          }
        },
      }],
      toDOM(node) {
        const noteId = String(node.attrs.noteId || '')
        const label = String(node.attrs.label || '笔记')
        const source = String(node.attrs.source || '')
        const domAttrs = {
          class: 'wd-rd-note',
          'data-note-ref': '1',
          'data-note-id': noteId,
          'data-note-label': label,
          'data-note-source': source,
          title: etr('rich.ed.noteLinkTip', { label, source: source ? ` · ${source}` : '' }, `笔记链接：${label}${source ? ` · ${source}` : ''}（点击预览）`),
          contenteditable: 'false',
          draggable: 'true',
        }
        // 三段结构：类型图标 + 单行标题 + 弱色来源（与静态回退 boardPlanRefChildren 同一结构）
        return ['span', domAttrs,
          ['span', { class: 'wd-rd-ic', 'aria-hidden': 'true' }],
          ['span', { class: 'wd-rd-label' }, label],
          ...(source ? [['span', { class: 'wd-rd-src' }, source]] : [])]
      },
    },
    // 批次 12：大纲里拖入对话 / 批注时生成的行内链接（与 note_ref 同样可点击、可退格解除，不进入正文字数）
    chat_ref: {
      inline: true,
      group: 'inline',
      atom: true,
      selectable: true,
      draggable: true,
      attrs: { chatId: { default: '' }, label: { default: '' } },
      parseDOM: [{
        tag: 'span[data-chat-ref]',
        getAttrs(dom) {
          return {
            chatId: dom.getAttribute('data-chat-id') || '',
            label: dom.getAttribute('data-chat-label') || '',
          }
        },
      }],
      toDOM(node) {
        const chatId = String(node.attrs.chatId || '')
        const label = String(node.attrs.label || '对话')
        return ['span', {
          class: 'wd-rd-chat',
          'data-chat-ref': '1',
          'data-chat-id': chatId,
          'data-chat-label': label,
          title: etr('rich.ed.chatLinkTip', { label }, `对话链接：${label}（点击预览）`),
          contenteditable: 'false',
          draggable: 'true',
        },
        ['span', { class: 'wd-rd-ic', 'aria-hidden': 'true' }],
        ['span', { class: 'wd-rd-label' }, label]]
      },
    },
    anno_ref: {
      inline: true,
      group: 'inline',
      atom: true,
      selectable: true,
      draggable: true,
      attrs: { noteId: { default: '' }, label: { default: '' }, key: { default: '' }, locator: { default: '' }, annotationId: { default: '' }, source: { default: '' } },
      parseDOM: [{
        tag: 'span[data-anno-ref]',
        getAttrs(dom) {
          return {
            noteId: dom.getAttribute('data-anno-id') || '',
            label: dom.getAttribute('data-anno-label') || '',
            key: dom.getAttribute('data-anno-key') || '',
            locator: dom.getAttribute('data-anno-locator') || '',
            annotationId: dom.getAttribute('data-anno-annotation-id') || '',
            source: dom.getAttribute('data-anno-source') || '',
          }
        },
      }],
      toDOM(node) {
        const noteId = String(node.attrs.noteId || '')
        const label = String(node.attrs.label || '批注')
        const key = String(node.attrs.key || '')
        const locator = String(node.attrs.locator || '')
        const annotationId = String(node.attrs.annotationId || '')
        const source = String(node.attrs.source || '')
        return ['span', {
          class: 'wd-rd-anno',
          'data-anno-ref': '1',
          'data-anno-id': noteId,
          'data-anno-label': label,
          ...(key ? { 'data-anno-key': key } : {}),
          ...(locator ? { 'data-anno-locator': locator } : {}),
          ...(annotationId ? { 'data-anno-annotation-id': annotationId } : {}),
          ...(source ? { 'data-anno-source': source } : {}),
          title: etr('rich.ed.annoRefTip', { label }, `批注引用：${label}（点击预览）`),
          contenteditable: 'false',
          draggable: 'true',
        },
        ['span', { class: 'wd-rd-ic', 'aria-hidden': 'true' }],
        ['span', { class: 'wd-rd-label' }, label],
        ...(source ? [['span', { class: 'wd-rd-src' }, source]] : [])]
      },
    },
    xref: {
      inline: true,
      group: 'inline',
      atom: true,
      selectable: true,
      attrs: { targetId: { default: '' }, label: { default: '' } },
      parseDOM: [{ tag: 'span[data-xref-target]', getAttrs(dom) { return { targetId: dom.getAttribute('data-xref-target') || '', label: dom.textContent || '' } } }],
      toDOM(node) {
        const tid = String(node.attrs.targetId || '')
        const label = String(node.attrs.label || tid)
        return ['span', { class: 'wd-rd-xref', 'data-xref-target': tid, title: etr('rich.ed.xrefTip', { label }, `文内引用：${label}`) }, `（见 ${label}）`]
      },
    },
    table_caption: {
      group: 'block',
      atom: true,
      selectable: true,
      draggable: true,
      attrs: { id: { default: '' }, caption: { default: '' } },
      parseDOM: [{
        tag: 'div[data-tablecap-id]',
        getAttrs(dom) {
          const id = dom.getAttribute('data-tablecap-id') || ''
          let caption = ''
          if (dom.hasAttribute && dom.hasAttribute('data-tablecap-caption')) caption = dom.getAttribute('data-tablecap-caption') || ''
          else {
            caption = String(dom.textContent || '')
              .replace(/^\s*表\s*\d+\s*/, '')
              .replace(/^\s*(?:[\u3000 ]*点击添加表题|Add table caption)\s*$/, '')
              .trim()
          }
          return { id, caption }
        },
      }],
      toDOM(node) {
        const id = String(node.attrs.id || '')
        const caption = String(node.attrs.caption || '')
        const capNode = caption
          ? ['span', { class: 'wd-caption-text' }, caption]
          : ['span', { class: 'wd-caption-ph' }, etr('rich.ed.addTableCaption', null, '点击添加表题')]
        return ['div', { class: 'wd-rd-tablecap', 'data-tablecap-id': id, 'data-tablecap-caption': caption, 'data-caption-empty': caption ? 'false' : 'true' },
          ['span', { class: 'wd-tbl-num' }], '　', capNode]
      },
    },
    table_note: {
      group: 'block',
      atom: true,
      selectable: true,
      draggable: true,
      attrs: { id: { default: '' }, note: { default: '' } },
      parseDOM: [{
        tag: 'div[data-tablenote-id]',
        getAttrs(dom) {
          const id = dom.getAttribute('data-tablenote-id') || ''
          let note = ''
          if (dom.hasAttribute && dom.hasAttribute('data-tablenote-text')) note = dom.getAttribute('data-tablenote-text') || ''
          else note = String(dom.textContent || '').replace(/^\s*(?:注[：:]|Note:)\s*/i, '').replace(/^\s*(?:点击添加表注|Add table note)\s*$/, '').trim()
          return { id, note }
        },
      }],
      toDOM(node) {
        const id = String(node.attrs.id || '')
        const note = String(node.attrs.note || '')
        const body = note ? ['span', { class: 'wd-tbl-note-text' }, note] : ['span', { class: 'wd-tbl-note-ph' }, etr('rich.ed.addTableNote', null, '点击添加表注')]
        return ['div', { class: 'wd-rd-tablenote', 'data-tablenote-id': id, 'data-tablenote-text': note, 'data-caption-empty': note ? 'false' : 'true' },
          ['span', { class: 'wd-tbl-note-label' }, etr('rich.ed.tableNoteLabel', null, '注：')], body]
      },
    },
    math_inline: {
      inline: true,
      group: 'inline',
      atom: true,
      selectable: true,
      attrs: { tex: { default: '' } },
      parseDOM: [{ tag: 'span[data-math-display="0"]', getAttrs(dom) { return { tex: dom.getAttribute('data-math-tex') || dom.textContent || '' } } }],
      toDOM(node) {
        const tex = String(node.attrs.tex || '')
        return ['span', { class: 'wd-rd-math', 'data-math-display': '0', 'data-math-tex': tex, title: etr('rich.ed.dblClickEditMath', null, '双击编辑公式'), contenteditable: 'false' }, ['span', { class: 'wd-math-render', innerHTML: renderMathHtml(tex, false) }]]
      },
    },
    math_block: {
      group: 'block',
      atom: true,
      selectable: true,
      draggable: true,
      attrs: { tex: { default: '' } },
      parseDOM: [{ tag: 'div[data-math-display="1"]', getAttrs(dom) { return { tex: dom.getAttribute('data-math-tex') || dom.textContent || '' } } }],
      toDOM(node) {
        const tex = String(node.attrs.tex || '')
        return ['div', { class: 'wd-rd-mathblock', 'data-math-display': '1', 'data-math-tex': tex, title: etr('rich.ed.dblClickEditMath', null, '双击编辑公式'), contenteditable: 'false' }, ['span', { class: 'wd-math-render', innerHTML: renderMathHtml(tex, true) }]]
      },
    },
    figure: {
      group: 'block',
      atom: true,
      selectable: true,
      draggable: true,
      attrs: { id: { default: '' }, label: { default: '' }, caption: { default: '' }, fileId: { default: '' } },
      parseDOM: [{
        tag: 'figure[data-figure-id]',
        getAttrs(dom) {
          const id = dom.getAttribute('data-figure-id') || ''
          let caption = ''
          if (dom.hasAttribute && dom.hasAttribute('data-figure-caption')) caption = dom.getAttribute('data-figure-caption') || ''
          else {
            const capEl = dom.querySelector ? dom.querySelector('figcaption') : null
            caption = String((capEl || dom).textContent || '')
              .replace(/^\s*图\s*\d+\s*/, '')
              .replace(/^\s*(?:[\u3000 ]*点击添加图题|Add figure caption)\s*$/, '')
              .trim()
          }
          return { id, label: '', caption, fileId: dom.getAttribute('data-file-id') || '' }
        },
      }],
      toDOM(node) {
        const id = String(node.attrs.id || '')
        const caption = String(node.attrs.caption || '')
        const fileId = String(node.attrs.fileId || '')
        const img = fileId ? ['img', { class: 'wd-rd-figure-img', 'data-file-id': fileId, alt: caption }] : ''
        const capNode = caption
          ? ['span', { class: 'wd-caption-text' }, caption]
          : ['span', { class: 'wd-caption-ph' }, etr('rich.ed.addFigureCaption', null, '点击添加图题')]
        return ['figure', { class: 'wd-rd-figure', 'data-figure-id': id, 'data-file-id': fileId, 'data-figure-caption': caption, 'data-caption-empty': caption ? 'false' : 'true' },
          img, ['figcaption', {}, ['span', { class: 'wd-fig-num' }], '　', capNode]]
      },
    },
    table: table.table,
    table_row: table.table_row,
    table_cell: table.table_cell,
    table_header: table.table_header,
  },
  marks: {
    strong: {
      parseDOM: [
        { tag: 'strong' },
        {
          tag: 'b',
          getAttrs: node => {
            const fw = node && node.style ? String(node.style.fontWeight || '').trim().toLowerCase() : ''
            return fw === 'normal' || fw === '400' ? false : null
          },
        },
        { style: 'font-weight=400', clearMark: m => m.type.name === 'strong' },
        { style: 'font-weight', getAttrs: value => /^(bold(er)?|[5-9]\d{2,})$/.test(value) ? null : false },
      ],
      toDOM() { return ['strong', 0] },
    },
    em: {
      parseDOM: [{ tag: 'i' }, { tag: 'em' }, { style: 'font-style=italic' }],
      toDOM() { return ['em', 0] },
    },
    code: {
      code: true,
      parseDOM: [{ tag: 'code' }],
      toDOM() { return ['code', 0] },
    },
    link: {
      attrs: { href: { default: '' } },
      inclusive: false,
      parseDOM: [{
        tag: 'a[href]',
        getAttrs(dom) {
          const href = richSafeHref(dom.getAttribute('href'))
          return href ? { href } : false
        },
      }],
      toDOM(node) {
        const href = richSafeHref(node.attrs.href)
        return href ? ['a', { href, target: '_blank', rel: 'noopener noreferrer' }, 0] : ['span', 0]
      },
    },
  },
})


/** 注释正文的迷你 schema：段落 + 文字 + 换行 + 结构化引用对象（不存“同上”文本，由上下文解析）。 */
export const commentSchema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: {
      content: 'inline*',
      group: 'block',
      parseDOM: [{ tag: 'p' }],
      toDOM() { return ['p', 0] },
    },
    text: { group: 'inline' },
    hard_break: {
      inline: true, group: 'inline', selectable: false,
      parseDOM: [{ tag: 'br' }],
      toDOM() { return ['br'] },
    },
    note_citation: {
      inline: true, group: 'inline', atom: true, selectable: true,
      attrs: { refKey: { default: '' }, locator: { default: '' }, override: { default: '' } },
      parseDOM: [{
        tag: 'span[data-note-cite]',
        getAttrs(dom) {
          return {
            refKey: dom.getAttribute('data-ref-key') || '',
            locator: dom.getAttribute('data-locator') || '',
            override: dom.getAttribute('data-override') || '',
          }
        },
      }],
      toDOM(node) {
        const a = node.attrs || {}
        const attrs = {
          class: 'wd-note-cite',
          'data-note-cite': '1',
          'data-ref-key': String(a.refKey || ''),
          'data-locator': String(a.locator || ''),
          'data-override': String(a.override || ''),
          contenteditable: 'false',
        }
        return ['span', attrs, '引用']
      },
    },
  },
})
