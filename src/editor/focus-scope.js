import { Plugin, PluginKey } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'

/* P0-6 专注模式：段落聚焦 + 句式聚焦。
 * 单位统一为文本块：句式聚焦高亮当前句、弱化同块其余句与其他块；段落聚焦高亮当前块、弱化其他块。
 * 只做 Decoration，不改文档、不写 Markdown、不进撤销栈。 */
export const WD_FOCUS_SCOPE_KEY = new PluginKey('wdFocusScope')

const SENTENCE_END_RE = /[。！？!?…\n]/
const SENTENCE_CLOSE_RE = /[”’"」』）)\]】]/

/** 纯函数：返回光标/选区所在的句子区间 [start, end]（相对 textblock 的纯文本偏移）；空文本返回 null。 */
export function focusSentenceRange(text, offset) {
  const s = String(text == null ? '' : text)
  if (!s.length) return null
  const ranges = []
  let start = 0
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    const end = SENTENCE_END_RE.test(ch) || (ch === '.' && (i + 1 >= s.length || /\s/.test(s[i + 1])))
    if (!end) continue
    let j = i + 1
    while (j < s.length && SENTENCE_CLOSE_RE.test(s[j])) j++
    if (j > start) ranges.push([start, j])
    start = j
    i = j - 1
  }
  if (start < s.length) ranges.push([start, s.length])
  if (!ranges.length) return null
  const pos = Math.max(0, Math.min(s.length, Math.round(Number(offset) || 0)))
  for (const [a, b] of ranges) {
    if (pos >= a && pos < b) return { from: a, to: b }
  }
  if (pos >= ranges[ranges.length - 1][1]) return { from: ranges[ranges.length - 1][0], to: ranges[ranges.length - 1][1] }
  return { from: ranges[0][0], to: ranges[0][1] }
}

/** 把 textblock 的纯文本偏移换算成 ProseMirror 文档位置（跨过行内引用等原子节点时不丢位置）。 */
function textOffsetToPos(node, blockStart, offset) {
  let acc = 0
  let result = null
  node.forEach((child, childOffset) => {
    if (result != null) return
    const abs = blockStart + childOffset
    if (child.isText) {
      const len = child.text.length
      if (offset <= acc + len) result = abs + (offset - acc)
      acc += len
    } else if (offset <= acc) {
      result = abs
    }
  })
  if (result == null) result = blockStart + node.content.size
  return result
}

/** 把 textblock 内的 parentOffset（含行内原子节点占位）换算成纯文本偏移（只累计 text 节点字数）。 */
function textOffsetOfParentPos(node, parentOffset) {
  const target = Math.max(0, Math.min(node.content.size, Number(parentOffset) || 0))
  let pos = 0
  let textOffset = 0
  node.forEach(child => {
    if (pos >= target) return
    if (child.isText) textOffset += Math.min(child.text.length, target - pos)
    pos += child.nodeSize
  })
  return textOffset
}

function buildDecorations(doc, selection, opts) {
  try {
    const wantSentence = !!(opts && opts.sentence)
    const wantParagraph = !!(opts && opts.paragraph)
    if (!wantSentence && !wantParagraph) return DecorationSet.empty
    const $from = selection && selection.$from
    if (!$from || !$from.parent || !$from.parent.isTextblock || !$from.parent.content.size) return DecorationSet.empty
    const node = $from.parent
    const depth = $from.depth
    const blockPos = depth > 0 ? $from.before(depth) : 0
    const blockStart = blockPos + 1
    const contentEnd = blockStart + node.content.size
    const decos = []
    if (wantParagraph) {
      decos.push(Decoration.node(blockPos, blockPos + node.nodeSize, { class: 'wd-focus-paragraph' }))
    }
    if (wantSentence) {
      const offset = Math.max(0, Math.min(node.textContent.length, textOffsetOfParentPos(node, $from.parentOffset)))
      const range = focusSentenceRange(node.textContent, offset)
      if (range) {
        let from = textOffsetToPos(node, blockStart, range.from)
        let to = textOffsetToPos(node, blockStart, range.to)
        from = Math.max(blockStart, Math.min(contentEnd, from))
        to = Math.max(from, Math.min(contentEnd, to))
        if (to > from) decos.push(Decoration.inline(from, to, { class: 'wd-focus-sentence' }))
        if (from > blockStart) decos.push(Decoration.inline(blockStart, from, { class: 'wd-focus-other' }))
        if (contentEnd > to) decos.push(Decoration.inline(to, contentEnd, { class: 'wd-focus-other' }))
      }
    }
    doc.descendants((n, pos) => {
      if (n.isTextblock && pos !== blockPos && n.content.size > 0) {
        decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'wd-focus-other-block' }))
      }
      return true
    })
    return decos.length ? DecorationSet.create(doc, decos) : DecorationSet.empty
  } catch { return DecorationSet.empty }
}

export function focusScopePlugin() {
  return new Plugin({
    key: WD_FOCUS_SCOPE_KEY,
    state: {
      init() { return { sentence: false, paragraph: false, decorations: DecorationSet.empty } },
      apply(tr, prev, oldState, newState) {
        const meta = tr.getMeta(WD_FOCUS_SCOPE_KEY)
        if (meta) {
          const sentence = !!meta.sentence
          const paragraph = !!meta.paragraph
          const on = sentence || paragraph
          return { sentence, paragraph, decorations: on ? buildDecorations(newState.doc, newState.selection, { sentence, paragraph }) : DecorationSet.empty }
        }
        if (!prev.sentence && !prev.paragraph) return prev
        if (tr.docChanged || tr.selectionSet) {
          return { sentence: prev.sentence, paragraph: prev.paragraph, decorations: buildDecorations(newState.doc, newState.selection, prev) }
        }
        return prev
      },
    },
    props: {
      decorations(state) {
        const st = WD_FOCUS_SCOPE_KEY.getState(state)
        return st && st.decorations ? st.decorations : null
      },
    },
  })
}

export function setFocusScope(view, config) {
  if (!view || !view.state) return
  const sentence = !!(config && config.sentence)
  const paragraph = !!(config && config.paragraph)
  try { view.dispatch(view.state.tr.setMeta(WD_FOCUS_SCOPE_KEY, { sentence, paragraph })) } catch { /* ignore */ }
}
