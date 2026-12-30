import { createHash } from 'node:crypto'
import { HttpError } from './http.js'
import { str } from './util.js'
import { findChapter, countWords } from './outline.js'
import { richDocToPlainText, richDocFingerprint, markdownToRichDoc } from './shared/rich-text.js'
import { citationMarkerParts } from './shared/citations-format.js'
import { WRITING_AI_MAX_CHARS, WRITING_AI_SELECTION_MAX_CHARS, WRITING_AI_PLAN_MAX_CHARS, writingAiAction } from './shared/writing-ai-actions.js'

const sha = s => createHash('sha256').update(String(s ?? '')).digest('hex').slice(0, 24)

function writingAiError(status, message, code) {
  const err = new HttpError(status, message)
  if (code) err.code = code
  return err
}

function normalizeTarget(raw) {
  if (!raw || typeof raw !== 'object') throw new HttpError(400, '缺少 AI 写作目标')
  const kind = ['note', 'plan', 'chapter', 'selection'].includes(raw.kind) ? raw.kind : ''
  if (!kind) throw new HttpError(400, '无效的 AI 写作目标类型')
  if (kind === 'selection') {
    const sourceKind = ['note', 'plan', 'chapter'].includes(raw.sourceKind) ? raw.sourceKind : ''
    if (!sourceKind) throw new HttpError(400, '选区缺少所属编辑区')
    const targetId = str(raw.targetId)
    if (!targetId) throw new HttpError(400, '选区缺少所属对象 ID')
    const s = raw.selection && typeof raw.selection === 'object' ? raw.selection : {}
    const quote = str(s.quote)
    if (!quote.trim()) throw new HttpError(400, '选区没有可处理的文字')
    if (quote.length > WRITING_AI_SELECTION_MAX_CHARS) throw new HttpError(400, `选区超过 ${WRITING_AI_SELECTION_MAX_CHARS} 字，请分段处理`)
    return {
      kind, sourceKind, targetId,
      ...(sourceKind === 'chapter' ? { chapterId: targetId } : {}),
      selection: {
        quote,
        before: str(s.before).slice(-80),
        after: str(s.after).slice(0, 80),
        ...(Number.isFinite(Number(s.offsetHint)) && Number(s.offsetHint) >= 0 ? { offsetHint: Math.round(Number(s.offsetHint)) } : {}),
      },
    }
  }
  const targetId = str(raw.targetId)
  if (!targetId) throw new HttpError(400, '缺少 AI 写作目标 ID')
  return { kind, targetId, ...(kind === 'plan' || kind === 'chapter' ? { chapterId: targetId } : {}) }
}

function noteState(store, id, targetId) {
  const note = store.getNotes(id).find(n => n && n.id === targetId)
  if (!note) throw new HttpError(404, '笔记不存在')
  if (note.kind === 'zotero-annotations') throw new HttpError(400, '批注笔记由 Zotero 同步维护，不能在写作台里直接修改；想整理某条批注请先把它提炼为独立笔记')
  const isZotero = !!(note.source && (note.source.kind === 'zotero-annotation' || note.source.kind === 'zotero-note'))
  return {
    ownerKind: 'note', targetId, note, isZotero,
    title: note.title || '未命名笔记',
    text: String(note.content || ''),
    doc: note.doc && typeof note.doc === 'object' ? note.doc : null,
    fingerprint: sha(JSON.stringify(['note', note.id, note.content || '', richDocFingerprint(note.doc || null)])),
  }
}

function chapterNode(store, id, cid) {
  const chapters = store.getOutline(id)
  const hit = findChapter(chapters, cid)
  if (!hit) throw new HttpError(404, '章节不存在')
  return { node: hit.node, chapters }
}

function plainPlanText(node) {
  if (!node) return ''
  if (node.planDoc && typeof node.planDoc === 'object') {
    try {
      const t = richDocToPlainText(node.planDoc)
      if (String(t || '').trim()) return t
    } catch { /* fall through */ }
  }
  return String(node.plan || '')
}

function planState(store, id, targetId) {
  const { node, chapters } = chapterNode(store, id, targetId)
  const text = plainPlanText(node)
  const doc = node.planDoc && typeof node.planDoc === 'object' ? node.planDoc : null
  return {
    ownerKind: 'plan', targetId, chapterId: targetId, node, chapters,
    title: `规划 · ${node.title || '未命名章节'}`,
    text, doc,
    fingerprint: sha(JSON.stringify(['plan', targetId, text, richDocFingerprint(doc)])),
  }
}

function chapterState(store, id, targetId) {
  const { node, chapters } = chapterNode(store, id, targetId)
  const text = String(node.draft || '')
  const doc = store.readChapterDoc(id, targetId)
  return {
    ownerKind: 'chapter', targetId, chapterId: targetId, node, chapters,
    title: node.title || '未命名章节',
    text, doc,
    fingerprint: sha(JSON.stringify(['chapter', targetId, text, richDocFingerprint(doc || null)])),
  }
}

function ownerState(store, id, kind, targetId) {
  if (kind === 'note') return noteState(store, id, targetId)
  if (kind === 'plan') return planState(store, id, targetId)
  if (kind === 'chapter') return chapterState(store, id, targetId)
  throw new HttpError(400, '无效的编辑区')
}

/** 在正文里精确定位选段：优先 offsetHint，其次上下文消歧；重复出现无法唯一匹配时拒绝。 */
function locateSelection(text, selection) {
  const source = String(text || '')
  const quote = String(selection && selection.quote || '')
  if (!quote) throw new HttpError(400, '选区没有可处理的文字')
  const checkCtx = pos => {
    const before = String(selection.before || '')
    const after = String(selection.after || '')
    if (before && source.slice(Math.max(0, pos - before.length), pos) !== before) return false
    if (after && source.slice(pos + quote.length, pos + quote.length + after.length) !== after) return false
    return true
  }
  const hint = Number(selection.offsetHint)
  if (Number.isFinite(hint) && hint >= 0 && source.slice(hint, hint + quote.length) === quote && checkCtx(hint)) {
    return { start: hint, end: hint + quote.length }
  }
  const hits = []
  let from = 0
  while (from <= source.length) {
    const pos = source.indexOf(quote, from)
    if (pos < 0) break
    if (checkCtx(pos)) hits.push(pos)
    from = pos + Math.max(1, quote.length)
  }
  if (!hits.length) throw writingAiError(409, '原文里已找不到这段选中的文字，请重新选择后再试', 'TARGET_STALE')
  if (hits.length > 1) throw writingAiError(409, '选中的文字在原文中出现了多次，无法唯一确定位置，请多选一点上下文', 'TARGET_AMBIGUOUS')
  return { start: hits[0], end: hits[0] + quote.length }
}

/** 解析请求目标 → 当前状态、文本、可应用范围与指纹。 */
export function resolveWritingTarget(store, id, rawTarget) {
  const target = normalizeTarget(rawTarget)
  if (target.kind === 'selection') {
    const owner = ownerState(store, id, target.sourceKind, target.targetId)
    const range = locateSelection(owner.text, target.selection)
    target.selection.offsetHint = range.start
    const currentQuote = owner.text.slice(range.start, range.end)
    return {
      target,
      owner,
      state: {
        ...owner,
        kind: 'selection', sourceKind: owner.ownerKind,
        text: owner.text, selectionText: currentQuote, range,
        title: `${owner.title}（选区）`,
        fingerprint: sha(JSON.stringify(['selection', owner.ownerKind, owner.targetId, currentQuote, str(target.selection.before), str(target.selection.after)])),
      },
    }
  }
  const owner = ownerState(store, id, target.kind, target.targetId)
  return { target, owner, state: { ...owner, kind: target.kind } }
}

export function checkActionForState(actionId, state, requirement, customInstruction) {
  const action = writingAiAction(actionId)
  if (!action) throw new HttpError(400, '未知的 AI 写作动作')
  const wantKind = state.kind === 'selection' ? 'selection' : state.kind
  if (action.target !== wantKind) throw new HttpError(400, '这个动作不适用于当前对象')
  const free = str(customInstruction).trim()
  if (action.custom && !free) throw new HttpError(400, '请填写你的写作要求')
  if (state.kind !== 'selection') {
    const limit = state.kind === 'plan' ? WRITING_AI_PLAN_MAX_CHARS : WRITING_AI_MAX_CHARS
    if (state.text.length > limit) throw new HttpError(400, `当前内容超过 ${limit} 字，请先选中要处理的一段`)
    if (['note.polish', 'note.academic', 'note.concise', 'note.expand', 'note.organize_paragraphs', 'note.organize_outline'].includes(actionId) && !state.text.trim()) {
      throw new HttpError(400, '当前内容为空，没有可处理的文字')
    }
  }
  void requirement
  return action
}

const STRUCT_TYPES = new Set(['note_ref', 'anno_ref', 'chat_ref', 'citation', 'xref', 'comment_ref', 'image', 'math_inline', 'math_block', 'table', 'figure'])

/** 结构化节点统计：作为替换前的丢失检查依据，只数节点，不改内容。 */
function structureCounts(text, doc) {
  const counts = {}
  if (doc && typeof doc === 'object') {
    const walk = node => {
      if (!node || typeof node !== 'object') return
      if (STRUCT_TYPES.has(node.type)) counts[node.type] = (counts[node.type] || 0) + 1
      if (Array.isArray(node.content)) node.content.forEach(walk)
    }
    walk(doc)
    return counts
  }
  const s = String(text || '')
  const add = (k, n) => { if (n > 0) counts[k] = (counts[k] || 0) + n }
  add('citation', (s.match(/\[\[cite:/g) || []).length)
  add('note_ref', (s.match(/\[\[note:/g) || []).length)
  add('anno_ref', (s.match(/\[\[anno:/g) || []).length)
  add('chat_ref', (s.match(/\[\[chat:/g) || []).length)
  add('xref', (s.match(/\[\[xref:/g) || []).length)
  add('comment_ref', (s.match(/\[\^\d+\]/g) || []).length)
  return counts
}

export function structureDelta(beforeText, beforeDoc, afterText, afterDoc) {
  const before = structureCounts(beforeText, beforeDoc)
  const after = structureCounts(afterText, afterDoc)
  const types = new Set([...Object.keys(before), ...Object.keys(after)])
  const removedTypes = {}
  const addedTypes = {}
  for (const t of types) {
    const d = (after[t] || 0) - (before[t] || 0)
    if (d < 0) removedTypes[t] = -d
    if (d > 0) addedTypes[t] = d
  }
  return { before, after, removedTypes, addedTypes, removedTotal: Object.values(removedTypes).reduce((a, b) => a + b, 0), addedTotal: Object.values(addedTypes).reduce((a, b) => a + b, 0) }
}

export function citationKeyCounts(text) {
  const map = new Map()
  const raw = String(text || '')
  const re = /\[\[cite:([^\]]+)\]\]/g
  let m
  while ((m = re.exec(raw))) {
    for (const key of citationMarkerParts(m[1]).keys) if (key) map.set(key, (map.get(key) || 0) + 1)
  }
  return map
}

export function citationDelta(beforeText, afterText, refs) {
  const before = citationKeyCounts(beforeText)
  const after = citationKeyCounts(afterText)
  let kept = 0
  const lost = []
  const added = []
  for (const [key, n] of before) {
    const keep = Math.min(n, after.get(key) || 0)
    kept += keep
    if (n > keep) lost.push(key)
  }
  for (const [key, n] of after) {
    const extra = n - Math.min(n, before.get(key) || 0)
    if (extra > 0) added.push(key)
  }
  const pool = new Set((refs || []).filter(r => r && r.status !== 'missing').map(r => r.key))
  const unknown = [...after.keys()].filter(k => !pool.has(k))
  return { kept, lost, added, unknown, beforeTotal: [...before.values()].reduce((a, b) => a + b, 0), afterTotal: [...after.values()].reduce((a, b) => a + b, 0) }
}

export function afterValueForState(state, newText, applyMode, selectionReplacement) {
  const cur = String(state.text || '')
  if (applyMode === 'replace_selection' || applyMode === 'insert_after_selection') {
    const r = state.range
    if (!r) throw new HttpError(400, '选区目标缺少定位信息')
    const next = applyMode === 'replace_selection'
      ? cur.slice(0, r.start) + newText + cur.slice(r.end)
      : cur.slice(0, r.end) + '\n' + newText + cur.slice(r.end)
    return next
  }
  if (applyMode === 'append') return cur.trim() ? `${cur.replace(/\s+$/, '')}\n\n${newText}` : newText
  if (applyMode === 'replace') return newText
  if (applyMode === 'new_note' || applyMode === 'new_chapter') return newText
  throw new HttpError(400, '不支持的写回方式')
}

export function markdownDocForNoteText(note, nextText) {
  if (note && note.doc && typeof note.doc === 'object') return markdownToRichDoc(nextText)
  return null
}

export function planDocForText(nextText) {
  return markdownToRichDoc(nextText)
}

export function chapterDocForText(node, nextText) {
  if (node && (node.doc || node.hasDoc)) return markdownToRichDoc(nextText)
  return null
}


/** 预览 / 校验 / 写回共用的字数基线：选区替换只比选区，其他目标比写回前全文。 */
export function writingAiBaseWords(state, mode) {
  if (state.kind === 'selection') return mode === 'replace_selection' ? countWords(state.selectionText) : 0
  return countWords(state.text)
}

/** 预览阶段的引用 / 结构差量：只统计本次实际会被改动范围，选区不把整章其他位置的引用算进来。 */
export function writingAiPreviewDeltas(state, finalText, mode, refs) {
  const isolatedNew = mode === 'new_note' || mode === 'new_chapter'
  let beforeText = ''
  let afterText = ''
  if (state.kind === 'selection') {
    beforeText = mode === 'replace_selection' ? state.selectionText : ''
    afterText = finalText
  } else {
    beforeText = isolatedNew ? '' : state.text
    afterText = isolatedNew ? finalText : afterValueForState(state, finalText, mode)
  }
  const beforeDoc = state.kind === 'selection' || isolatedNew
    ? null
    : (state.doc && typeof state.doc === 'object' ? state.doc : markdownToRichDoc(beforeText))
  const afterDoc = state.kind === 'selection' ? null : markdownToRichDoc(afterText)
  return {
    citationDelta: citationDelta(beforeText, afterText, refs),
    structureDelta: structureDelta(beforeText, beforeDoc, afterText, afterDoc),
  }
}
