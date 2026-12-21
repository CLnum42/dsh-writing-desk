/**
 * R5：AI 写回事务的纯校验 / 应用部分。
 *
 * - text_revision：在章节 draft 上以「精确 offset + 原句 + 上下文 + 全文基线 hash + occurrence」定位；
 * - plan_append：把规划追加到章节规划末尾，保留已有 planDoc 的节点（含 note_ref）；
 * - 不调用模型、不写盘；路由层在 withProject 里统一预检、快照、写入。
 */
import { HttpError } from './http.js'
import { draftFingerprint, findChapter, flattenOutline } from './outline.js'
import { markdownToRichDoc, normalizeRichDoc, richDocToPlainText } from './shared/rich-text.js'

export const WRITEBACK_VERSION = 'r5-writeback-v1'
export const WRITEBACK_CONTEXT_CHARS = 60

function fail(code, message, status = 409) {
  const error = new HttpError(status, message)
  error.code = code
  return error
}

export function planningTextOf(node) {
  const plan = String(node && node.plan || '').trim()
  if (plan) return plan
  try {
    if (node && node.planDoc) return richDocToPlainText(node.planDoc).trim()
  } catch { /* ignore broken legacy planning doc */ }
  return ''
}

/** 审阅报告的过期基线：客户端生成报告时用同一公式存到 artifact.base.fingerprint。 */
export function reviewBaseFingerprint(kind, chapters, chapterId = '') {
  const flat = flattenOutline(chapters)
  if (kind === 'section_audit') {
    const hit = findChapter(chapters, chapterId)
    return hit ? draftFingerprint(String(hit.node.draft || '')) : ''
  }
  if (kind === 'outline_audit') {
    return draftFingerprint(JSON.stringify(flat.map(({ node }) => [
      node.id, node.title || '', node.requirement || '', Number(node.targetWords) || 0,
      node.plan || '', Array.isArray(node.noteIds) ? node.noteIds : [], Array.isArray(node.fileIds) ? node.fileIds : [],
    ])))
  }
  if (kind === 'manuscript_audit') {
    return draftFingerprint(JSON.stringify(flat.map(({ node }) => [node.id, node.draft || ''])))
  }
  return ''
}

/** 只用 exact offset 找句，不调用全局 indexOf 把重复原句当成第一处。 */
export function buildTextAnchor(draft, start, end) {
  const text = String(draft || '')
  const s = Number(start)
  const e = Number(end)
  if (!Number.isInteger(s) || !Number.isInteger(e) || s < 0 || e <= s || e > text.length) throw fail('ASSISTANT_ANCHOR_INVALID', '修改锚点范围无效', 400)
  const quote = text.slice(s, e)
  if (!quote.trim()) throw fail('ASSISTANT_ANCHOR_INVALID', '修改锚点原句为空', 400)
  let occurrence = 0
  for (let i = text.indexOf(quote); i >= 0 && i < s; i = text.indexOf(quote, i + 1)) occurrence++
  return {
    start: s, end: e, quote, quoteHash: draftFingerprint(quote), occurrence,
    contextBefore: text.slice(Math.max(0, s - WRITEBACK_CONTEXT_CHARS), s),
    contextAfter: text.slice(e, e + WRITEBACK_CONTEXT_CHARS),
    baseHash: draftFingerprint(text),
  }
}

function occurrencesStartAt(draft, quote, occurrence, expectedStart) {
  let i = draft.indexOf(quote)
  for (let n = 0; i >= 0; n++) {
    if (n === occurrence) return i === expectedStart
    i = draft.indexOf(quote, i + 1)
  }
  return false
}

function checkTextItem(item, draft, baseHash, chapterId) {
  const target = item.target && typeof item.target === 'object' ? item.target : {}
  if (target.documentType !== 'chapterDraft') throw fail('ASSISTANT_TARGET_INVALID', '这条提案不是章节正文修改')
  if (String(target.documentId || '') !== String(chapterId)) throw fail('ASSISTANT_TARGET_INVALID', '提案目标与章节不一致')
  const anchor = target.anchor && typeof target.anchor === 'object' ? target.anchor : {}
  const start = Number(anchor.start)
  const end = Number(anchor.end)
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > draft.length) {
    throw fail('ASSISTANT_ANCHOR_INVALID', `锚点范围无效：${item.id || '条目'}`)
  }
  const quote = String(anchor.quote || item.before || '')
  if (!quote || draft.slice(start, end) !== quote || String(item.before || '') !== quote) {
    throw fail('ASSISTANT_ANCHOR_STALE', `原句已变化：${item.id || '条目'}`)
  }
  if (anchor.quoteHash && String(anchor.quoteHash) !== draftFingerprint(quote)) throw fail('ASSISTANT_ANCHOR_STALE', `原句哈希已变化：${item.id || '条目'}`)
  if (anchor.baseHash && String(anchor.baseHash) !== baseHash) throw fail('ASSISTANT_ANCHOR_STALE', `全文基线已变化：${item.id || '条目'}`)
  if (anchor.contextBefore != null) {
    const cb = String(anchor.contextBefore)
    if (draft.slice(Math.max(0, start - cb.length), start) !== cb) throw fail('ASSISTANT_ANCHOR_STALE', `前文上下文已变化：${item.id || '条目'}`)
  }
  if (anchor.contextAfter != null) {
    const ca = String(anchor.contextAfter)
    if (draft.slice(end, end + ca.length) !== ca) throw fail('ASSISTANT_ANCHOR_STALE', `后文上下文已变化：${item.id || '条目'}`)
  }
  if (Number.isInteger(Number(anchor.occurrence)) && !occurrencesStartAt(draft, quote, Number(anchor.occurrence), start)) {
    throw fail('ASSISTANT_ANCHOR_STALE', `重复原句的 occurrence 已变化：${item.id || '条目'}`)
  }
}

/**
 * 验证一次应用请求。不会修改 chapters / artifact。
 * 返回 intent：{kind, chapterId, itemIds, selected}；调用方据此先建版本快照再应用。
 */
export function validateRevisionProposal(artifact, chapters, { itemIds = null } = {}) {
  if (!artifact || artifact.type !== 'revision_proposal') throw fail('ASSISTANT_PROPOSAL_NOT_REVISION', '这只能是修改提案成果，不能把它当写回提案', 400)
  const payload = artifact.payload && typeof artifact.payload === 'object' ? artifact.payload : {}
  const all = Array.isArray(artifact.items) ? artifact.items : []
  if (!all.length) throw fail('ASSISTANT_NO_PROPOSAL_ITEMS', '修改提案没有可应用条目', 400)
  const allowedStatuses = new Set(['pending', 'accepted'])
  const requested = Array.isArray(itemIds)
    ? [...new Set(itemIds.map(String).filter(Boolean))]
    : all.filter(i => allowedStatuses.has(i.status)).map(i => i.id)
  if (!requested.length) throw fail('ASSISTANT_NO_ITEMS_SELECTED', '没有可应用的条目（已拒绝 / 已应用的不会重放）', 400)
  const selected = requested.map(id => all.find(i => i.id === id)).filter(Boolean)
  if (selected.length !== requested.length) throw fail('ASSISTANT_ITEM_NOT_FOUND', '提案条目不存在', 404)
  for (const item of selected) {
    if (item.status === 'applied') throw fail('ASSISTANT_ITEM_ALREADY_APPLIED', '该条目已经应用过', 409)
    if (item.status === 'rejected') throw fail('ASSISTANT_ITEM_REJECTED', '被拒绝的条目不能再应用', 409)
    if (item.status === 'stale') throw fail('ASSISTANT_ANCHOR_STALE', '该条目已过期，请重查')
    if (!allowedStatuses.has(item.status)) throw fail('ASSISTANT_ITEM_STATUS_INVALID', '该条目状态不能应用')
    if (!String(item.after || '').trim()) throw fail('ASSISTANT_ITEM_EMPTY_AFTER', '这条提案的改写结果为空', 400)
  }
  const chapterId = String(payload.chapterId || '')
  const hit = findChapter(chapters, chapterId)
  const kind = String(payload.kind || '')
  if (!hit) throw fail('ASSISTANT_TARGET_NOT_FOUND', '目标章节已不存在', 404)
  const node = hit.node
  if (kind === 'text_revision') {
    const draft = String(node.draft || '')
    const baseHash = draftFingerprint(draft)
    const base = artifact.base && typeof artifact.base === 'object' ? artifact.base.fingerprint : ''
    if (base && String(base) !== baseHash) throw fail('ASSISTANT_ANCHOR_STALE', '正文在你检查后已改变，请重新检查再生成提案')
    for (const item of selected) checkTextItem(item, draft, baseHash, chapterId)
    const spans = selected.map(i => [Number(i.target.anchor.start), Number(i.target.anchor.end)]).sort((a, b) => a[0] - b[0])
    for (let i = 1; i < spans.length; i++) if (spans[i][0] < spans[i - 1][1]) throw fail('ASSISTANT_ANCHOR_OVERLAP', '选中的修改范围重叠，整批未应用，请分项处理')
    for (const item of selected) {
      for (const dep of Array.isArray(item.dependsOn) ? item.dependsOn : []) {
        const d = all.find(i => i.id === dep)
        if (!d) throw fail('ASSISTANT_DEPENDENCY_MISSING', `依赖条目不存在：${dep}`)
        if (d.status === 'rejected') throw fail('ASSISTANT_DEPENDENCY_REJECTED', '前置条目已被拒绝，依赖它的条目不能单独应用')
        if (!requested.includes(dep) && d.status !== 'applied') throw fail('ASSISTANT_DEPENDENCY_PENDING', '前置条目尚未应用，不能单独应用依赖项')
      }
    }
    return { kind, chapterId, chapterTitle: node.title || '', itemIds: requested, selected }
  }
  if (kind === 'plan_append') {
    const planText = planningTextOf(node)
    const baseHash = draftFingerprint(planText)
    const base = artifact.base && typeof artifact.base === 'object' ? artifact.base.fingerprint : ''
    if (base && String(base) !== baseHash) throw fail('ASSISTANT_ANCHOR_STALE', '章节规划在你检查后已改变，请重新生成提案')
    for (const item of selected) {
      const target = item.target && typeof item.target === 'object' ? item.target : {}
      if (target.documentType !== 'chapterPlan' || String(target.documentId || '') !== chapterId) throw fail('ASSISTANT_TARGET_INVALID', '这条提案不是本章规划修改')
      const anchor = target.anchor && typeof target.anchor === 'object' ? target.anchor : {}
      if (anchor.mode !== 'append') throw fail('ASSISTANT_PLAN_MODE_UNSUPPORTED', 'R5 只支持把规划追加到本章规划末尾')
      if (anchor.baseHash && String(anchor.baseHash) !== baseHash) throw fail('ASSISTANT_ANCHOR_STALE', '章节规划基线已变化')
    }
    for (const item of selected) {
      for (const dep of Array.isArray(item.dependsOn) ? item.dependsOn : []) {
        const d = all.find(i => i.id === dep)
        if (!d) throw fail('ASSISTANT_DEPENDENCY_MISSING', `依赖条目不存在：${dep}`)
        if (d.status === 'rejected') throw fail('ASSISTANT_DEPENDENCY_REJECTED', '前置条目已被拒绝，依赖它的条目不能单独应用')
        if (!requested.includes(dep) && d.status !== 'applied') throw fail('ASSISTANT_DEPENDENCY_PENDING', '前置条目尚未应用，不能单独应用依赖项')
      }
    }
    return { kind, chapterId, chapterTitle: node.title || '', itemIds: requested, selected }
  }
  throw fail('ASSISTANT_PROPOSAL_KIND_UNSUPPORTED', '未知的写回提案类型', 400)
}

/** 已通过 validateRevisionProposal 的 intent 才能进这里；按偏移逆序写正文 / 按顺序追加规划。 */
export function applyValidatedRevision(chapters, intent) {
  const next = JSON.parse(JSON.stringify(chapters || []))
  const hit = findChapter(next, intent.chapterId)
  if (!hit) throw fail('ASSISTANT_TARGET_NOT_FOUND', '目标章节已不存在', 404)
  const node = hit.node
  if (intent.kind === 'text_revision') {
    let draft = String(node.draft || '')
    const desc = [...intent.selected].sort((a, b) => Number(b.target.anchor.start) - Number(a.target.anchor.start))
    for (const item of desc) {
      const a = item.target.anchor
      draft = draft.slice(0, Number(a.start)) + String(item.after) + draft.slice(Number(a.end))
    }
    node.draft = draft
    if (node.doc) {
      try { node.doc = normalizeRichDoc(markdownToRichDoc(draft)) } catch { delete node.doc }
    }
    return next
  }
  if (intent.kind === 'plan_append') {
    const oldText = planningTextOf(node)
    let baseDoc
    try {
      baseDoc = node.planDoc ? normalizeRichDoc(node.planDoc) : (oldText ? normalizeRichDoc(markdownToRichDoc(oldText)) : normalizeRichDoc({ type: 'doc', content: [] }))
    } catch {
      baseDoc = normalizeRichDoc({ type: 'doc', content: [] })
    }
    let content = Array.isArray(baseDoc.content) ? [...baseDoc.content] : []
    for (const item of intent.selected) content = [...content, ...(normalizeRichDoc(markdownToRichDoc(String(item.after || ''))).content || [])]
    node.planDoc = normalizeRichDoc({ ...baseDoc, content })
    node.plan = richDocToPlainText(node.planDoc).slice(0, 50000)
    return next
  }
  throw fail('ASSISTANT_PROPOSAL_KIND_UNSUPPORTED', '未知的写回提案类型', 400)
}

/** 撤销冲突检查用：整份大纲的完整指纹；任何别处的手动改动都会使它不同。 */
export function chaptersFingerprint(chapters) {
  return draftFingerprint(JSON.stringify(chapters || []))
}

export function itemStatusAfterApply(items, appliedIds) {
  const set = new Set(appliedIds || [])
  return (Array.isArray(items) ? items : []).map(item => set.has(item.id) ? { ...item, status: 'applied' } : item)
}
