import { markdownToRichDoc, richDocToMarkdown, normalizeRichDoc, richDocWordCount } from './shared/rich-text.js'

export function toRichDoc(markdown) {
  return normalizeRichDoc(markdownToRichDoc(String(markdown || '')))
}

function blockMarkdown(block) {
  return richDocToMarkdown({ type: 'doc', content: [block] }).replace(/\s+/g, ' ').trim()
}

function contentBlocks(doc) {
  const norm = normalizeRichDoc(doc)
  return (norm.content || []).filter(b => {
    if (!b) return false
    if (b.type === 'horizontal_rule') return true
    return blockMarkdown(b) !== ''
  })
}

function lcsPairs(a, b) {
  const n = a.length, m = b.length
  if (!n || !m) return []
  if (n * m > 2500000) return []
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const pairs = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { pairs.push([i, j]); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++
    else j++
  }
  return pairs
}

/* —— 修改块内的结构化引用还原 ——
 * 导出的正文里文献引用 / 交叉引用已变成显示文字（如 [1]、（见 第 3 节））。
 * 回导时未修改块直接保留原结构化节点；修改块则用「原块 vs 导出版基线」推断每个结构化节点
 * 在导出时对应的显示文字，再在导入文本里按顺序找回这些显示文字，替换回原结构化节点。
 * 找不到的（被改写 / 删除 / 相邻引用无法拆分）保留为普通文字并计入风险。 */

const RESTORE_INLINE_TYPES = new Set(['text', 'hard_break', 'comment_ref', 'note_ref', 'citation', 'xref', 'math_inline'])
const RESTORABLE_STRUCT_TYPES = new Set(['citation', 'xref'])
const INLINE_SEP = '\u0000'

function collectInlineNodes(node, out = []) {
  if (!node || typeof node !== 'object') return out
  if (RESTORE_INLINE_TYPES.has(node.type)) { out.push(node); return out }
  if (node.type === 'code_block' || node.type === 'figure' || node.type === 'table_caption' || node.type === 'table_note' || node.type === 'math_block' || node.type === 'horizontal_rule') return out
  if (Array.isArray(node.content)) for (const child of node.content) collectInlineNodes(child, out)
  return out
}

function countRestorableStructs(block) {
  let n = 0
  for (const t of collectInlineNodes(block)) if (RESTORABLE_STRUCT_TYPES.has(t.type)) n++
  return n
}

function noteRefMarkdown(node) {
  const id = String(node.attrs && node.attrs.noteId || '')
  const lb = String(node.attrs && node.attrs.label || '笔记')
  const sc = String(node.attrs && node.attrs.source || '')
  return `[[note:${id}|${lb}${sc ? `|${sc}` : ''}]]`
}

/** 导出版基线块 → 纯文本（结构化节点按其字面标记计入，文献 / 交叉引用此时已是显示文字）。 */
function baselineFlatText(tokens) {
  let s = ''
  for (const n of tokens) {
    if (n.type === 'text') s += String(n.text || '')
    else if (n.type === 'hard_break') s += '\n'
    else if (n.type === 'comment_ref') s += `[^${Math.max(1, Math.round(Number(n.attrs && n.attrs.marker) || 1))}]`
    else if (n.type === 'note_ref') s += noteRefMarkdown(n)
    else if (n.type === 'math_inline') s += `$${String(n.attrs && n.attrs.tex || '')}$`
  }
  return s
}

/**
 * 推断原块中每个 citation / xref 在导出版基线里对应的显示文字。
 * 文本片段按顺序在基线纯文本里定位，两个片段之间的基线文字就是夹在中间的结构化节点显示文字。
 * 相邻的结构化节点无法拆分显示文字，一律记为不可还原（display 为空）。
 * @returns {Array<{node: object, display: string}> | null} null 表示基线对不齐（放弃还原）
 */
function inferStructuredDisplay(originalBlock, baseBlock) {
  const oToks = collectInlineNodes(originalBlock)
  const bFlat = baselineFlatText(collectInlineNodes(baseBlock))
  const structs = []
  let cursor = 0
  let pending = null
  let ambiguous = false
  let failed = false
  const flushAt = (end) => {
    if (pending) {
      if (ambiguous || end <= cursor) structs.push({ node: pending, display: '' })
      else structs.push({ node: pending, display: bFlat.slice(cursor, end) })
      pending = null
      ambiguous = false
    }
    cursor = end
  }
  const expectLiteral = (lit) => {
    const idx = bFlat.indexOf(lit, cursor)
    if (idx < 0) { failed = true; return }
    flushAt(idx)
    cursor = idx + lit.length
  }
  for (const t of oToks) {
    if (failed) break
    if (t.type === 'text') {
      const txt = String(t.text || '')
      if (txt) expectLiteral(txt)
    } else if (t.type === 'hard_break') expectLiteral('\n')
    else if (t.type === 'math_inline') expectLiteral(`$${String(t.attrs && t.attrs.tex || '')}$`)
    else if (t.type === 'comment_ref') expectLiteral(`[^${Math.max(1, Math.round(Number(t.attrs && t.attrs.marker) || 1))}]`)
    else if (t.type === 'note_ref') expectLiteral(noteRefMarkdown(t))
    else if (RESTORABLE_STRUCT_TYPES.has(t.type)) {
      if (pending) { structs.push({ node: pending, display: '' }); ambiguous = true }
      pending = t
    }
  }
  if (failed) return null
  if (pending) flushAt(bFlat.length)
  return structs
}

function isInlineNode(n) { return !!n && typeof n === 'object' && RESTORE_INLINE_TYPES.has(n.type) }

/** 收集块内所有「直接装行内节点的数组」（段落 / 标题 / 表格单元格 / 列表项里的段落）。 */
function collectInlineArrays(block, out = []) {
  if (!block || typeof block !== 'object' || !Array.isArray(block.content)) return out
  if (block.content.length && block.content.every(isInlineNode)) { out.push(block.content); return out }
  for (const child of block.content) {
    if (child && typeof child === 'object' && Array.isArray(child.content)) collectInlineArrays(child, out)
  }
  return out
}

function makeTextNode(src, text) {
  const node = { type: 'text', text }
  if (Array.isArray(src.marks) && src.marks.length) node.marks = src.marks
  return node
}

function cloneStructuredNode(node) {
  return { type: node.type, attrs: node.attrs ? JSON.parse(JSON.stringify(node.attrs)) : {} }
}

/** 在一个行内数组里按顺序找回各结构化节点的显示文字并换回结构化节点；命中的队列项置 null。 */
function restoreStructuredInInlineArray(arr, queue) {
  let flat = ''
  for (const n of arr) flat += (n.type === 'text' ? String(n.text || '') : '') + INLINE_SEP
  const matches = []
  let cursor = 0
  for (let qi = 0; qi < queue.length; qi++) {
    const item = queue[qi]
    if (!item || !item.display) continue
    const idx = flat.indexOf(item.display, cursor)
    if (idx < 0) continue
    matches.push({ start: idx, end: idx + item.display.length, node: item.node, qi })
    cursor = idx + item.display.length
  }
  if (!matches.length) return 0
  const out = []
  let offset = 0
  let mi = 0
  for (const n of arr) {
    if (n.type !== 'text') { out.push(n); offset += 1; continue }
    const txt = String(n.text || '')
    const nodeStart = offset
    const nodeEnd = nodeStart + txt.length
    let pos = 0
    while (mi < matches.length && matches[mi].end <= nodeStart) mi++
    while (mi < matches.length && matches[mi].start < nodeEnd) {
      const m = matches[mi]
      const ls = Math.max(0, m.start - nodeStart)
      const le = Math.min(txt.length, m.end - nodeStart)
      if (ls > pos) out.push(makeTextNode(n, txt.slice(pos, ls)))
      out.push(cloneStructuredNode(m.node))
      queue[m.qi] = null
      pos = le
      mi++
    }
    if (pos < txt.length) out.push(makeTextNode(n, txt.slice(pos)))
    offset = nodeEnd + 1
  }
  arr.splice(0, arr.length, ...out)
  return matches.length
}

function restoreStructuredIntoBlock(block, queue) {
  let restored = 0
  for (const arr of collectInlineArrays(block)) restored += restoreStructuredInInlineArray(arr, queue)
  return restored
}

function bigramDice(a, b) {
  const x = String(a || '').replace(/\s+/g, ' ').trim()
  const y = String(b || '').replace(/\s+/g, ' ').trim()
  if (!x || !y) return 0
  if (x === y) return 1
  const grams = (s) => {
    const m = new Map()
    for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1) }
    return m
  }
  const mx = grams(x)
  const my = grams(y)
  let inter = 0
  let total = 0
  for (const [g, n] of mx) { inter += Math.min(n, my.get(g) || 0); total += n }
  for (const n of my.values()) total += n
  return total ? (2 * inter) / total : 0
}

/** 非对齐区段内的块配对：数量相同按顺序一一对应；否则用保序的相似度对齐（低于阈值的不配对）。 */
function pairGapBlocks(baseKeys, baseGap, impKeys, impGap) {
  if (!baseGap.length || !impGap.length) return []
  if (baseGap.length === impGap.length) return baseGap.map((i, k) => [i, impGap[k]])
  const n = baseGap.length
  const m = impGap.length
  const TH = 0.3
  const sim = Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => bigramDice(baseKeys[baseGap[i]], impKeys[impGap[j]])))
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      let best = Math.max(dp[i + 1][j], dp[i][j + 1])
      if (sim[i][j] >= TH) best = Math.max(best, dp[i + 1][j + 1] + sim[i][j])
      dp[i][j] = best
    }
  }
  const out = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (sim[i][j] >= TH && dp[i][j] === dp[i + 1][j + 1] + sim[i][j]) { out.push([baseGap[i], impGap[j]]); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++
    else j++
  }
  return out
}

/**
 * 把导入的富文本 doc 合并到当前章节 doc：
 * - 与「导出版基线」一致的块保留当前章节原始结构化节点；
 * - 被修改的块替换为导入内容，并在其中按导出时的显示文字把文献引用 / 交叉引用还原为结构化节点；
 * - 实在还原不了的（显示文字被改写 / 删除）保留为普通文字，计入 structuredRefsAtRisk。
 * @returns {{ doc: object, changedBlocks: number, preservedStructured: number, restoredStructured: number, unrestoredStructured: number, structuredRefsAtRisk: boolean }}
 */
export function mergeImportedRichDoc({ originalDoc, baselineText, importedMarkdown }) {
  const originalBlocks = contentBlocks(originalDoc)
  const baseBlocks = contentBlocks(toRichDoc(baselineText))
  const importedDoc = toRichDoc(importedMarkdown)
  const importedBlocks = contentBlocks(importedDoc)
  const baseKeys = baseBlocks.map(blockMarkdown)
  const impKeys = importedBlocks.map(blockMarkdown)
  let mergedBlocks = importedBlocks
  let matchedBaseline = 0
  let preservedStructured = 0
  let restoredStructured = 0
  let unrestoredStructured = 0
  let changedBlocks = 0
  let structuredRefsAtRisk = false
  if (originalBlocks.length === baseBlocks.length) {
    const pairs = lcsPairs(baseKeys, impKeys)
    mergedBlocks = new Array(importedBlocks.length)
    for (const [i, j] of pairs) {
      mergedBlocks[j] = originalBlocks[i]
      if (baseKeys[i] !== blockMarkdown(originalBlocks[i])) preservedStructured++
    }
    matchedBaseline = pairs.length
    // LCS 锚点之间的非对齐区段：原块被修改 / 删除 / 新增，或段落拆分合并
    const anchors = [[-1, -1], ...pairs, [baseBlocks.length, importedBlocks.length]]
    for (let a = 0; a < anchors.length - 1; a++) {
      const [, bj0] = anchors[a]
      const [bi1, bj1] = anchors[a + 1]
      const baseGap = []
      for (let i = anchors[a][0] + 1; i < bi1; i++) baseGap.push(i)
      const impGap = []
      for (let j = bj0 + 1; j < bj1; j++) impGap.push(j)
      for (const j of impGap) mergedBlocks[j] = importedBlocks[j]
      if (!impGap.length || !baseGap.length) continue // 整段删除 / 纯新增：没有可还原的来源，不计入风险
      const gapPairs = pairGapBlocks(baseKeys, baseGap, impKeys, impGap)
      // 每个导入块只还原与它配对的原始块（同数量时按顺序一一对应；拆分 / 合并时按相似度配对），避免跨段误配
      const queues = new Map()
      const pairedBase = new Set()
      for (const [i, j] of gapPairs) { queues.set(j, [i]); pairedBase.add(i) }
      const orphanLost = []
      for (const i of baseGap) {
        if (pairedBase.has(i)) continue
        const cnt = countRestorableStructs(originalBlocks[i])
        if (!cnt) continue
        let nearest = null
        for (const [pi, pj] of gapPairs) {
          if (!nearest || Math.abs(pi - i) < Math.abs(nearest[0] - i)) nearest = [pi, pj]
        }
        if (nearest) queues.get(nearest[1]).push(i)
        else orphanLost.push(...Array.from({ length: cnt }, () => ({ node: null, display: '' })))
      }
      const buildQueue = (baseIdxs) => {
        const q = []
        for (const i of baseIdxs.slice().sort((x, y) => x - y)) {
          const inferred = inferStructuredDisplay(originalBlocks[i], baseBlocks[i])
          if (inferred) for (const s of inferred) q.push({ ...s })
          else for (let k = 0; k < countRestorableStructs(originalBlocks[i]); k++) q.push({ node: null, display: '' })
        }
        return q
      }
      const leftovers = []
      for (const j of impGap) {
        if (!queues.has(j)) continue
        const q = buildQueue(queues.get(j))
        restoredStructured += restoreStructuredIntoBlock(importedBlocks[j], q)
        for (const item of q) if (item) leftovers.push(item)
      }
      // 多出来的导入块（如一段拆成两段）：只在本区段确有配对来源时，接住尚未还原的引用
      if (gapPairs.length) {
        for (const j of impGap) {
          if (queues.has(j)) continue
          restoredStructured += restoreStructuredIntoBlock(importedBlocks[j], leftovers)
        }
      }
      for (const item of leftovers) if (item) unrestoredStructured++
      unrestoredStructured += orphanLost.length
    }
    const changedImported = importedBlocks.length - matchedBaseline
    const changedBaseline = baseBlocks.length - matchedBaseline
    changedBlocks = changedImported + changedBaseline
    structuredRefsAtRisk = unrestoredStructured > 0
  } else {
    changedBlocks = Math.max(originalBlocks.length, importedBlocks.length)
    for (const block of originalBlocks) unrestoredStructured += countRestorableStructs(block)
    structuredRefsAtRisk = unrestoredStructured > 0
  }
  return {
    doc: normalizeRichDoc({ type: 'doc', content: mergedBlocks }),
    changedBlocks,
    preservedStructured,
    restoredStructured,
    unrestoredStructured,
    structuredRefsAtRisk,
  }
}

export { richDocWordCount }
