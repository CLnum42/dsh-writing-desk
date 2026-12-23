import { Plugin } from 'prosemirror-state'
import { DOMSerializer, Fragment, Slice } from 'prosemirror-model'
import { richSchema } from './schema.js'

/** 把片段里的表格序列化为 TSV（Tab 分列、换行分行），用于复制表格到 Excel / 其他表格软件。 */
export function fragmentToTsv(fragment) {
  try {
    const nodes = []
    fragment.forEach(n => nodes.push(n))
    if (nodes.length !== 1 || nodes[0].type.name !== 'table') return ''
    const rows = []
    nodes[0].forEach(row => {
      const cells = []
      row.forEach(cell => {
        const text = String(cell.textContent || '').replace(/\s+/g, ' ').trim()
        cells.push(text)
      })
      rows.push(cells.join('\t'))
    })
    return rows.join('\n')
  } catch { return '' }
}

function encodeCommentClipboardPayload(payload) {
  try { return encodeURIComponent(JSON.stringify(payload)) } catch { return '' }
}

function decodeCommentClipboardPayload(raw) {
  try { return JSON.parse(decodeURIComponent(String(raw || ''))) } catch { return null }
}

/** 剪贴板：复制时把注释内容一起带走；粘贴时由宿主回调创建/复用注释并换成新编号，避免重复或断链。 */
export function clipboardPlugin(opts) {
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
          const tsv = fragmentToTsv(fragment)
          if (tsv) return tsv
          return fragment.textBetween(0, fragment.size, '\n\n', leafText)
        } catch { return '' }
      },
    },
  })
}
