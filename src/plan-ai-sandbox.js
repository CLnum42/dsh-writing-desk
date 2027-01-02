import { createHash } from 'node:crypto'
import { planStableStringify } from './shared/plan-version.js'
import { isAtomic } from './plan-ai.js'

const MATERIAL_TYPES = ['note_ref', 'anno_ref', 'chat_ref']

function labelOfNode(n) {
  const a = (n && n.attrs && typeof n.attrs === 'object') ? n.attrs : {}
  let label = ''
  if (n.type === 'note_ref' || n.type === 'anno_ref' || n.type === 'chat_ref') label = String(a.label || a.noteId || a.chatId || '')
  else if (n.type === 'citation') label = String(a.text || a.keys || a.key || '')
  else if (n.type === 'xref') label = String(a.text || a.targetId || '')
  else if (n.type === 'math_inline' || n.type === 'math_block') label = String(a.tex || '')
  else if (n.type === 'figure') label = String(a.caption || a.label || '')
  else if (n.type === 'comment_ref') label = String(a.id || '')
  else if (n.type === 'image') label = String(a.alt || a.src || '')
  else if (a.label) label = String(a.label)
  return label.slice(0, 80)
}

function labelOfToken(t) {
  const label = t && t.node ? labelOfNode(t.node) : ''
  return label || (t && t.node ? String(t.node.type || '') : '')
}

/** 顶层块能否拆成可编辑的文字模板；嵌套异常或整块受保护对象按块级原子冻结。 */
function inlineShape(block) {
  if (!block || typeof block !== 'object') return null
  if (block.type === 'paragraph') return { type: 'paragraph', runs: Array.isArray(block.content) ? block.content : [] }
  if (block.type === 'heading') return { type: 'heading', level: Number(block.attrs && block.attrs.level) || 1, runs: Array.isArray(block.content) ? block.content : [] }
  if (block.type === 'blockquote') {
    const inner = Array.isArray(block.content) ? block.content : []
    if (inner.length === 1 && inner[0] && inner[0].type === 'paragraph') return { type: 'blockquote', runs: Array.isArray(inner[0].content) ? inner[0].content : [] }
    return null
  }
  if (block.type === 'bullet_list' || block.type === 'ordered_list') {
    const items = Array.isArray(block.content) ? block.content : []
    const runsList = []
    for (const li of items) {
      if (!li || li.type !== 'list_item') return null
      const parts = Array.isArray(li.content) ? li.content : []
      if (parts.length !== 1 || !parts[0] || parts[0].type !== 'paragraph') return null
      runsList.push(Array.isArray(parts[0].content) ? parts[0].content : [])
    }
    return { type: block.type, items: runsList }
  }
  return null
}

export function tokenizeDoc(doc) {
  const tokens = new Map()
  let next = 0
  const source = []
  const addTemplate = runs => {
    let template = ''
    const walk = n => {
      if (!n || typeof n !== 'object') return
      if (n.type === 'text') { template += String(n.text || ''); return }
      if (Array.isArray(n.content)) { n.content.forEach(walk); return }
      if (isAtomic(n)) {
        next++
        tokens.set(next, { kind: 'inline', node: n, label: labelOfNode(n) })
        template += `⟦${next}⟧`
      }
    }
    ;(Array.isArray(runs) ? runs : []).forEach(walk)
    return template
  }
  const blocks = Array.isArray(doc && doc.content) ? doc.content : []
  blocks.forEach((block, i) => {
    const shape = inlineShape(block)
    if (!shape) {
      next++
      tokens.set(next, { kind: 'block', node: block, label: labelOfNode(block) })
      source.push({ index: i, type: 'atom', token: next, label: labelOfToken(tokens.get(next)) })
      return
    }
    if (shape.type === 'bullet_list' || shape.type === 'ordered_list') {
      source.push({ index: i, type: shape.type, items: shape.items.map(addTemplate) })
      return
    }
    const item = { index: i, type: shape.type, template: addTemplate(shape.runs) }
    if (shape.type === 'heading') item.level = shape.level
    source.push(item)
  })
  return { tokens, count: next, source }
}

export function tokenDisplay(n, t) {
  const material = t && t.node && MATERIAL_TYPES.includes(t.node.type)
  const kind = material ? '素材' : '对象'
  const label = labelOfToken(t)
  return `〔${kind} ${n}${label ? '：' + label : ''}〕`
}

export function displayTemplate(template, tokens) {
  return String(template || '').replace(/⟦\s*(\d+)\s*⟧/g, (m, n) => {
    const t = tokens.get(Number(n))
    return t ? tokenDisplay(Number(n), t) : m
  })
}

export function sourceForModel(item, tokens) {
  if (item.type === 'atom') return { id: 'b' + item.index, type: 'atom', token: item.token, label: tokenDisplay(item.token, tokens.get(item.token)) }
  if (item.type === 'bullet_list' || item.type === 'ordered_list') return { id: 'b' + item.index, type: item.type, items: item.items.slice() }
  const out = { id: 'b' + item.index, type: item.type, text: item.template }
  if (item.type === 'heading') out.level = item.level
  return out
}

export function sourceDisplay(item, tokens) {
  if (item.type === 'atom') return { type: 'atom', text: tokenDisplay(item.token, tokens.get(item.token)) }
  if (item.type === 'bullet_list' || item.type === 'ordered_list') {
    const prefix = i => item.type === 'ordered_list' ? `${i + 1}. ` : '• '
    return { type: item.type, text: item.items.map((t, i) => prefix(i) + displayTemplate(t, tokens)).join('\n') }
  }
  const out = { type: item.type, text: displayTemplate(item.template, tokens) }
  if (item.type === 'heading') out.level = item.level
  return out
}

function sourceSignature(item) {
  if (item.type === 'atom') return `atom|${item.token}`
  if (item.type === 'bullet_list' || item.type === 'ordered_list') return `${item.type}|${item.items.join('\u0001')}`
  if (item.type === 'heading') return `heading|${item.level}|${item.template}`
  return `${item.type}|${item.template}`
}

function normalizeRawBlock(b) {
  if (!b || typeof b !== 'object') return null
  const type = String(b.type || '')
  if (type === 'paragraph' || type === 'blockquote') return { type, text: String(b.text == null ? '' : b.text) }
  if (type === 'heading') return { type, text: String(b.text == null ? '' : b.text), level: Math.min(6, Math.max(1, Number(b.level) || 1)) }
  if (type === 'bullet_list' || type === 'ordered_list') return { type, items: Array.isArray(b.items) ? b.items.map(x => String(x == null ? '' : x)) : [] }
  if (type === 'atom') return { type, token: Number(b.token) }
  return null
}

function rawSignature(raw) {
  if (raw.type === 'atom') return `atom|${raw.token}`
  if (raw.type === 'bullet_list' || raw.type === 'ordered_list') return `${raw.type}|${raw.items.join('\u0001')}`
  if (raw.type === 'heading') return `heading|${raw.level}|${raw.text}`
  return `${raw.type}|${raw.text}`
}

function tokensInText(text) {
  const out = []
  const re = /⟦\s*(\d+)\s*⟧/g
  let m
  while ((m = re.exec(text))) out.push(Number(m[1]))
  return out
}

function hasBrokenBracket(text) {
  return /[⟦⟧]/.test(String(text).replace(/⟦\s*\d+\s*⟧/g, ''))
}

/** 校验并重建候选方案：占位编号必须逐一出现且只出现一次，原子节点永远取原提纲对象。 */
export function buildCandidate(tokens, count, rawBlocks) {
  const reasons = []
  const seenReason = new Set()
  const addReason = r => {
    const k = r.code + '|' + (r.token === undefined ? '' : r.token)
    if (seenReason.has(k)) return
    seenReason.add(k)
    reasons.push(r)
  }
  const usage = new Map()
  const useToken = (num, kind) => {
    const t = tokens.get(num)
    if (!t || t.kind !== kind) {
      addReason({ code: 'atomUnknown', token: num })
      return
    }
    usage.set(num, (usage.get(num) || 0) + 1)
  }
  const normalized = []
  if (!Array.isArray(rawBlocks)) {
    addReason({ code: 'badFormat' })
    return { valid: false, reasons, blocks: [], doc: null }
  }
  rawBlocks.forEach(b => {
    const raw = normalizeRawBlock(b)
    if (!raw) { addReason({ code: 'badBlock' }); return }
    if (raw.type === 'atom') {
      if (!Number.isInteger(raw.token)) { addReason({ code: 'badBlock' }); return }
      useToken(raw.token, 'block')
    } else if (raw.type === 'bullet_list' || raw.type === 'ordered_list') {
      if (!raw.items.length) { addReason({ code: 'badBlock' }); return }
      for (const it of raw.items) {
        if (hasBrokenBracket(it)) addReason({ code: 'placeholderBroken' })
        for (const n of tokensInText(it)) useToken(n, 'inline')
      }
    } else {
      if (hasBrokenBracket(raw.text)) addReason({ code: 'placeholderBroken' })
      for (const n of tokensInText(raw.text)) useToken(n, 'inline')
    }
    normalized.push(raw)
  })
  for (let i = 1; i <= count; i++) {
    const u = usage.get(i) || 0
    const t = tokens.get(i)
    if (u === 0) addReason({ code: 'atomMissing', token: i, label: labelOfToken(t), material: MATERIAL_TYPES.includes(t.node.type) })
    else if (u > 1) addReason({ code: 'atomDuplicated', token: i, label: labelOfToken(t), material: MATERIAL_TYPES.includes(t.node.type) })
  }
  if (!normalized.length) addReason({ code: 'empty' })
  if (reasons.length) return { valid: false, reasons, blocks: normalized, doc: null }
  const splitContent = text => {
    const content = []
    const re = /⟦\s*(\d+)\s*⟧/g
    let last = 0
    let m
    const pushText = t => { if (t) content.push({ type: 'text', text: t }) }
    while ((m = re.exec(text))) {
      pushText(text.slice(last, m.index))
      content.push(tokens.get(Number(m[1])).node)
      last = m.index + m[0].length
    }
    pushText(text.slice(last))
    return content
  }
  const contentOf = content => content.some(n => n.type !== 'text' || String(n.text || '').trim())
  const out = []
  for (const raw of normalized) {
    if (raw.type === 'atom') { out.push(tokens.get(raw.token).node); continue }
    if (raw.type === 'bullet_list' || raw.type === 'ordered_list') {
      const items = []
      for (const text of raw.items) {
        const c = splitContent(text)
        if (!contentOf(c)) continue
        items.push({ type: 'list_item', content: [{ type: 'paragraph', content: c }] })
      }
      if (!items.length) continue
      out.push(raw.type === 'ordered_list' ? { type: 'ordered_list', attrs: { start: 1 }, content: items } : { type: 'bullet_list', content: items })
      continue
    }
    const c = splitContent(raw.text)
    if (!contentOf(c)) continue
    if (raw.type === 'paragraph') out.push({ type: 'paragraph', content: c })
    else if (raw.type === 'heading') out.push({ type: 'heading', attrs: { level: raw.level }, content: c })
    else out.push({ type: 'blockquote', content: [{ type: 'paragraph', content: c }] })
  }
  if (!out.length) addReason({ code: 'empty' })
  if (reasons.length) return { valid: false, reasons, blocks: normalized, doc: null }
  return { valid: true, reasons: [], blocks: normalized, doc: { type: 'doc', content: out } }
}

function lisKeepIndices(seq) {
  const n = seq.length
  if (!n) return new Set()
  const tails = []
  const prev = new Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    let lo = 0, hi = tails.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (seq[tails[mid]] < seq[i]) lo = mid + 1; else hi = mid }
    if (lo > 0) prev[i] = tails[lo - 1]
    tails[lo] = i
  }
  const keep = new Set()
  let k = tails.length ? tails[tails.length - 1] : -1
  while (k >= 0) { keep.add(k); k = prev[k] }
  return keep
}

/** 对比原稿与备选：给候选块打变化标记、统计节内移动的素材块与保留素材数。 */
export function diffCandidate(source, tokens, rawBlocks) {
  const usedOrig = new Set()
  const queues = new Map()
  source.forEach(it => {
    const sig = sourceSignature(it)
    if (!queues.has(sig)) queues.set(sig, [])
    queues.get(sig).push(it.index)
  })
  const matchedOrigIndex = new Map()
  rawBlocks.forEach((raw, j) => {
    const sig = rawSignature(raw)
    const q = queues.get(sig)
    if (q && q.length) {
      const oi = q.shift()
      matchedOrigIndex.set(j, oi)
      usedOrig.add(oi)
    }
  })
  const origByIndex = new Map(source.map(it => [it.index, it]))
  // 未精确匹配的候选块与未匹配的原块按先后顺序配对，用来判断是改写还是节内移动
  const freeOrig = source.filter(it => !usedOrig.has(it.index)).map(it => it.index)
  let freeCursor = 0
  for (let j = 0; j < rawBlocks.length; j++) {
    if (matchedOrigIndex.has(j) || freeCursor >= freeOrig.length) continue
    const oi = freeOrig[freeCursor++]
    matchedOrigIndex.set(j, oi)
    usedOrig.add(oi)
  }
  const paired = []
  rawBlocks.forEach((raw, j) => { if (matchedOrigIndex.has(j)) paired.push({ j, oi: matchedOrigIndex.get(j) }) })
  const keep = lisKeepIndices(paired.map(p => p.oi))
  const keepCand = new Set()
  paired.forEach((p, k) => { if (keep.has(k)) keepCand.add(p.j) })
  let rewritten = 0, added = 0, movedBlocks = 0
  const statuses = rawBlocks.map((raw, j) => {
    if (!matchedOrigIndex.has(j)) { added++; return 'added' }
    if (keepCand.has(j)) {
      const oi = matchedOrigIndex.get(j)
      const orig = origByIndex.get(oi)
      if (orig && sourceSignature(orig) === rawSignature(raw)) return 'unchanged'
      rewritten++
      return 'rewritten'
    }
    const oi = matchedOrigIndex.get(j)
    const orig = origByIndex.get(oi)
    if (orig && sourceSignature(orig) === rawSignature(raw)) { movedBlocks++; return 'moved' }
    rewritten++
    return 'rewritten'
  })
  let removed = 0, merged = 0
  for (const it of source) {
    if (usedOrig.has(it.index)) continue
    const raw = sourceToRaw(it)
    if ((raw.type === 'atom' ? 1 : tokensInText(raw.type === 'bullet_list' || raw.type === 'ordered_list' ? raw.items.join('') : raw.text).length) > 0) merged++
    else removed++
  }
  // 素材块节内移动：所在源段落改变，或在同段内的相对顺序改变
  const origBlockOfToken = new Map()
  const origOrdinalOfToken = new Map()
  const origTokensByBlock = new Map()
  source.forEach(it => {
    const raw = sourceToRaw(it)
    const toks = raw.type === 'atom' ? [raw.token] : (raw.type === 'bullet_list' || raw.type === 'ordered_list' ? raw.items.flatMap(tokensInText) : tokensInText(raw.text))
    origTokensByBlock.set(it.index, toks)
    toks.forEach((n, k) => { origBlockOfToken.set(n, it.index); origOrdinalOfToken.set(n, k) })
  })
  const movedAtoms = []
  rawBlocks.forEach((raw, j) => {
    const toks = raw.type === 'atom' ? [raw.token] : (raw.type === 'bullet_list' || raw.type === 'ordered_list' ? raw.items.flatMap(tokensInText) : tokensInText(raw.text))
    const toOrig = matchedOrigIndex.has(j) ? matchedOrigIndex.get(j) : null
    toks.forEach((n, k) => {
      const t = tokens.get(n)
      if (!t || t.kind !== 'inline') return
      const fromBlock = origBlockOfToken.get(n)
      const sameBlock = toOrig !== null && toOrig === fromBlock
      const blockDisplaced = !matchedOrigIndex.has(j) || !keepCand.has(j)
      if (!sameBlock || origOrdinalOfToken.get(n) !== k || blockDisplaced) {
        movedAtoms.push({ token: n, label: tokenDisplay(n, t), material: MATERIAL_TYPES.includes(t.node.type), fromBlock, toBlock: j })
      }
    })
  })
  const materialsKept = rawBlocks.reduce((sum, raw) => {
    if (raw.type === 'atom') return sum + (tokens.get(raw.token) && MATERIAL_TYPES.includes(tokens.get(raw.token).node.type) ? 1 : 0)
    const toks = raw.type === 'bullet_list' || raw.type === 'ordered_list' ? raw.items.flatMap(tokensInText) : tokensInText(raw.text)
    return sum + toks.filter(n => { const t = tokens.get(n); return t && t.kind === 'inline' && MATERIAL_TYPES.includes(t.node.type) }).length
  }, 0)
  return {
    statuses,
    stats: { rewritten, added, removed, merged, movedBlocks, movedAtoms, materialsKept, blockCount: rawBlocks.length },
  }
}

function sourceToRaw(item) {
  if (item.type === 'atom') return { type: 'atom', token: item.token }
  if (item.type === 'bullet_list' || item.type === 'ordered_list') return { type: item.type, items: item.items.slice() }
  if (item.type === 'heading') return { type: 'heading', text: item.template, level: item.level }
  return { type: item.type, text: item.template }
}

export function parseJsonObject(raw) {
  let text = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim()
  const a = text.indexOf('{')
  const b = text.lastIndexOf('}')
  if (a >= 0 && b > a) text = text.slice(a, b + 1)
  try {
    const obj = JSON.parse(text)
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : null
  } catch { return null }
}

export function sourceHashOf(doc, node) {
  return createHash('sha256').update(planStableStringify({ doc, noteIds: Array.isArray(node.noteIds) ? node.noteIds : [] })).digest('hex')
}

export function allChapters(nodes, out = []) {
  for (const n of Array.isArray(nodes) ? nodes : []) {
    if (!n || typeof n !== 'object') continue
    if (n.id) out.push(n)
    if (Array.isArray(n.children)) allChapters(n.children, out)
  }
  return out
}

export function collectCrossSuggestions(obj, tokens, others, cid) {
  const list = Array.isArray(obj && obj.crossSectionSuggestions) ? obj.crossSectionSuggestions : (Array.isArray(obj && obj.crossSuggestions) ? obj.crossSuggestions : [])
  const byId = new Map(others.map(c => [c.id, c]))
  const byTitle = new Map(others.map(c => [String(c.title || '').trim(), c]))
  const out = []
  const seen = new Set()
  for (const s of list) {
    if (!s || typeof s !== 'object' || out.length >= 5) continue
    const token = Number(s.token)
    const t = tokens.get(token)
    if (!t || t.kind !== 'inline' || !MATERIAL_TYPES.includes(t.node.type)) continue
    const target = byId.get(String(s.targetChapterId || '')) || byTitle.get(String(s.targetChapterTitle || '').trim())
    if (!target || target.id === cid) continue
    const key = token + '|' + target.id
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      atomIndex: token,
      label: labelOfToken(t),
      targetChapterId: target.id,
      targetChapterTitle: target.title || '',
      reason: String(s.reason || '').trim().slice(0, 200),
    })
  }
  return out
}
