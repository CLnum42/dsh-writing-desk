import { HttpError } from './http.js'
import { str } from './util.js'
import { genId } from './store.js'
import { makeChapter, countWords } from './outline.js'
import { createNoteRecord } from './note-service.js'
import { createSnapshot, chapterRestoreFingerprint } from './versions.js'
import { RICH_DOC_VERSION, markdownToRichDoc, richDocToPlainText } from './shared/rich-text.js'
import { WRITING_AI_APPLY_LABELS, writingAiAction } from './shared/writing-ai-actions.js'
import {
  resolveWritingTarget, afterValueForState, structureDelta, citationDelta,
  markdownDocForNoteText, planDocForText, chapterDocForText,
} from './writing-ai-context.js'

const LIMIT = 160000

function applyError(status, message, code, extra) {
  const err = new HttpError(status, message)
  if (code) err.code = code
  if (extra && typeof extra === 'object') Object.assign(err, extra)
  return err
}

function assertFresh(state, body) {
  const fp = str(body.targetFingerprint)
  if (!fp) throw new HttpError(400, '缺少目标指纹，请重新生成预览')
  if (fp !== state.fingerprint) throw applyError(409, '目标内容在预览后已经发生变化，请重新生成预览后再应用', 'TARGET_STALE')
}

export function allowedModesFor(state, action) {
  let modes = action.applyModes.filter(m => {
    if (m === 'replace_selection' || m === 'insert_after_selection') return state.kind === 'selection'
    return state.kind !== 'selection'
  })
  // 规划有子节时默认追加，但仍允许用户明确选择替换（走确认保护）
  if (state.kind !== 'selection') modes = modes.filter(m => ['replace', 'append', 'new_note', 'new_chapter'].includes(m))
  if (state.kind === 'plan') modes = modes.filter(m => m !== 'new_note')
  return modes
}

function selectionReplacementFor(state, text, applyMode) {
  if (state.kind !== 'selection' || !state.range) return null
  const start = applyMode === 'insert_after_selection' ? state.range.end + 1 : state.range.start
  return { start, length: String(text || '').length }
}

function isDestructive(applyMode) {
  return applyMode === 'replace' || applyMode === 'replace_selection'
}

function noteIdsFromPlanDoc(doc) {
  const ids = []
  const seen = new Set()
  const walk = n => {
    if (!n || typeof n !== 'object') return
    if (n.type === 'note_ref' && n.attrs && typeof n.attrs.noteId === 'string' && n.attrs.noteId && !seen.has(n.attrs.noteId)) {
      seen.add(n.attrs.noteId); ids.push(n.attrs.noteId)
    }
    if (Array.isArray(n.content)) n.content.forEach(walk)
  }
  walk(doc)
  return ids
}

function replaceChapterNode(nodes, cid, nextNode) {
  return (Array.isArray(nodes) ? nodes : []).map(n => {
    if (!n || typeof n !== 'object') return n
    if (n.id === cid) return nextNode
    if (Array.isArray(n.children) && n.children.length) return { ...n, children: replaceChapterNode(n.children, cid, nextNode) }
    return n
  })
}

function snapshotOrThrow(store, id, opts) {
  let snap
  try {
    snap = createSnapshot(store, id, opts)
  } catch (error) {
    throw applyError(500, `未能保存写前快照，已取消写入：${error && error.message ? error.message : String(error)}`, 'SNAPSHOT_FAILED')
  }
  if (!snap || !snap.id) throw applyError(500, '未能保存写前快照，已取消写入', 'SNAPSHOT_FAILED')
  return snap
}

function noteStandardApply({ store, history, id, state, owner, target, action, text, applyMode, beforeCompare, afterCompare, requestId }) {
  const noteId = owner.targetId
  const note = owner.note
  if (applyMode === 'new_note') {
    // 新建笔记不改变源笔记指纹：用调用方稳定的 requestId 去重，双击 / 重试不会造出两条相同的 AI 笔记。
    if (requestId) {
      const existing = store.getNotes(id).find(n => n && n.writingAiRequestId === requestId)
      if (existing) {
        return {
          updated: { id: existing.id, title: existing.title, updatedAt: existing.updatedAt, createdAt: existing.createdAt },
          result: { wordCount: countWords(text), citationDelta: citationDelta(beforeCompare, afterCompare, store.getEffectiveRefs(id)), structureDelta: structureDelta(beforeCompare, null, afterCompare, null) },
          undo: { kind: 'trash', noteId: existing.id, afterUpdatedAt: existing.updatedAt || '' },
          replayed: true,
        }
      }
    }
    const titleBase = String(note.title || '未命名笔记').replace(/\s+$/, '')
    const created = createNoteRecord(store, id, { title: `${titleBase}（AI 写作）`, content: text, tags: Array.isArray(note.tags) ? note.tags : [], ...(requestId ? { writingAiRequestId: requestId } : {}) })
    const fresh = created.note
    return {
      updated: { id: fresh.id, title: fresh.title, updatedAt: fresh.updatedAt, createdAt: fresh.createdAt },
      result: { wordCount: countWords(text), citationDelta: citationDelta(beforeCompare, afterCompare, store.getEffectiveRefs(id)), structureDelta: structureDelta(beforeCompare, null, afterCompare, null) },
      undo: { kind: 'trash', noteId: fresh.id, afterUpdatedAt: fresh.updatedAt || '' },
    }
  }
  const nextText = afterValueForState(state, text, applyMode)
  const nextDoc = markdownDocForNoteText(note, nextText)
  const beforeDoc = state.kind === 'selection' ? null : (note.doc && typeof note.doc === 'object' ? note.doc : null)
  const afterDoc = state.kind === 'selection' ? null : nextDoc
  const sDelta = structureDelta(beforeCompare, beforeDoc, afterCompare, afterDoc)
  if (isDestructive(applyMode) && sDelta.removedTotal > 0 && !state._confirmLoss) {
    throw applyError(409, `这次写入会丢失 ${sDelta.removedTotal} 个结构节点（${Object.keys(sDelta.removedTypes).join('、')}），请确认后再应用`, 'APPLY_NEEDS_CONFIRM', { confirmation: { structureDelta: sDelta } })
  }
  if (state.isZotero && applyMode !== 'append' && !state._confirmLoss) {
    throw applyError(409, '这条笔记来自 Zotero，改写正文会标记为本地修改并可能影响后续同步；确认后再应用', 'APPLY_NEEDS_CONFIRM', { confirmation: { zotero: true } })
  }
  let entry = null
  try {
    entry = history.captureNote(id, note, { reason: 'before-ai-write', force: true })
  } catch (error) {
    throw applyError(500, `未能保存修订历史，已取消写入：${error && error.message ? error.message : String(error)}`, 'SNAPSHOT_FAILED')
  }
  if (!entry || !entry.entryId) throw applyError(500, '未能保存修订历史，已取消写入', 'SNAPSHOT_FAILED')
  const notes = store.getNotes(id)
  const fresh = notes.find(n => n && n.id === noteId)
  if (!fresh) throw applyError(409, '目标笔记已不存在', 'TARGET_STALE')
  fresh.content = nextText
  if (nextDoc) { fresh.doc = nextDoc; fresh.docVersion = RICH_DOC_VERSION } else if (fresh.doc) { fresh.doc = markdownToRichDoc(nextText); fresh.docVersion = RICH_DOC_VERSION }
  else { delete fresh.doc; delete fresh.docVersion }
  if (fresh.source && (fresh.source.kind === 'zotero-annotation' || fresh.source.kind === 'zotero-note')) { fresh.edited = true; fresh.editedAt = new Date().toISOString() }
  fresh.updatedAt = new Date().toISOString()
  store.saveNotes(id, notes)
  store.touchProject(id)
  return {
    updated: { id: fresh.id, title: fresh.title, updatedAt: fresh.updatedAt },
    result: { wordCount: countWords(nextText), ...(selectionReplacementFor(state, text, applyMode) ? { replacement: selectionReplacementFor(state, text, applyMode) } : {}), citationDelta: citationDelta(beforeCompare, afterCompare, store.getEffectiveRefs(id)), structureDelta: sDelta },
    undo: { kind: 'history', noteId, entryId: entry.entryId, afterUpdatedAt: fresh.updatedAt || '' },
  }
}

function planApply({ store, id, state, owner, text, applyMode, beforeCompare, afterCompare }) {
  const cid = owner.targetId
  const node = owner.node
  const nextText = afterValueForState(state, text, applyMode)
  const nextDoc = planDocForText(nextText)
  const beforeDoc = state.kind === 'selection' ? null : (node.planDoc && typeof node.planDoc === 'object' ? node.planDoc : null)
  const afterDoc = state.kind === 'selection' ? null : nextDoc
  const sDelta = structureDelta(beforeCompare, beforeDoc, afterCompare, afterDoc)
  if (isDestructive(applyMode) && sDelta.removedTotal > 0 && !state._confirmLoss) {
    throw applyError(409, `这次写入会丢失 ${sDelta.removedTotal} 个规划结构节点（${Object.keys(sDelta.removedTypes).join('、')}），请确认后再应用`, 'APPLY_NEEDS_CONFIRM', { confirmation: { structureDelta: sDelta } })
  }
  const snap = snapshotOrThrow(store, id, { reason: 'before-plan', note: 'AI 写作写回规划前（自动）' })
  const chapters = store.getOutline(id)
  const nextNode = { ...node, planDoc: nextDoc, plan: richDocToPlainText(nextDoc).slice(0, 50000), noteIds: noteIdsFromPlanDoc(nextDoc) }
  if (nextNode.gist) nextNode.gist = ''
  store.saveOutline(id, replaceChapterNode(chapters, cid, nextNode))
  const project = store.getProject(id)
  project.outlineRevision = (Number(project.outlineRevision) || 0) + 1
  store.saveProject(project)
  return {
    updated: { chapterId: cid, revision: project.outlineRevision },
    result: { wordCount: countWords(nextText), ...(selectionReplacementFor(state, text, applyMode) ? { replacement: selectionReplacementFor(state, text, applyMode) } : {}), citationDelta: citationDelta(beforeCompare, afterCompare, store.getEffectiveRefs(id)), structureDelta: sDelta },
    undo: { kind: 'version', versionId: snap.id, chapterId: cid, scope: 'plan', afterHash: chapterRestoreFingerprint(store, id, cid, 'plan') },
  }
}

function chapterApply({ store, id, state, owner, text, applyMode, beforeCompare, afterCompare }) {
  const cid = owner.targetId
  const node = owner.node
  if (applyMode === 'new_chapter') {
    const chapters = store.getOutline(id)
    const created = makeChapter({ id: genId('c'), title: `${node.title || '未命名章节'}（AI 稿）`, draft: text })
    chapters.push(created)
    store.saveOutline(id, chapters)
    const project = store.getProject(id)
    project.outlineRevision = (Number(project.outlineRevision) || 0) + 1
    store.saveProject(project)
    return {
      updated: { chapterId: created.id, title: created.title, revision: project.outlineRevision },
      result: { wordCount: countWords(text), citationDelta: citationDelta(beforeCompare, afterCompare, store.getEffectiveRefs(id)), structureDelta: structureDelta(beforeCompare, null, afterCompare, null) },
      undo: { kind: 'new_chapter', chapterId: created.id },
    }
  }
  const nextText = afterValueForState(state, text, applyMode)
  const beforeHasDoc = !!store.readChapterDoc(id, cid) || node.hasDoc === true
  const afterDoc = beforeHasDoc ? chapterDocForText(node, nextText) : null
  const beforeDoc = state.kind === 'selection' ? null : store.readChapterDoc(id, cid)
  const sDelta = structureDelta(beforeCompare, beforeDoc, afterCompare, state.kind === 'selection' ? null : afterDoc)
  if (isDestructive(applyMode) && sDelta.removedTotal > 0 && !state._confirmLoss) {
    throw applyError(409, `这次写入会丢失 ${sDelta.removedTotal} 个结构节点（${Object.keys(sDelta.removedTypes).join('、')}），请确认后再应用`, 'APPLY_NEEDS_CONFIRM', { confirmation: { structureDelta: sDelta } })
  }
  const hadContent = String(node.draft || '').trim().length > 0
  const reason = state.kind === 'selection' ? 'before-revise' : (hadContent ? 'before-generate' : 'before-generate-empty')
  const snap = snapshotOrThrow(store, id, { reason })
  if (afterDoc) store.saveChapterContent(id, cid, { doc: afterDoc })
  else store.saveChapterContent(id, cid, { draft: nextText })
  const project = store.getProject(id)
  project.outlineRevision = (Number(project.outlineRevision) || 0) + 1
  store.saveProject(project)
  return {
    updated: { chapterId: cid, revision: project.outlineRevision },
    result: { wordCount: countWords(nextText), ...(selectionReplacementFor(state, text, applyMode) ? { replacement: selectionReplacementFor(state, text, applyMode) } : {}), citationDelta: citationDelta(beforeCompare, afterCompare, store.getEffectiveRefs(id)), structureDelta: sDelta },
    undo: { kind: 'version', versionId: snap.id, chapterId: cid, scope: 'chapter', afterHash: chapterRestoreFingerprint(store, id, cid, 'chapter') },
  }
}

/** 应用 AI 写作结果（调用方已在 store.withProject 内并校验可写）。 */
export function applyWritingAi({ store, history, id, body }) {
  const action = writingAiAction(body && body.actionId)
  if (!action) throw new HttpError(400, '未知的 AI 写作动作')
  const requestId = str(body && (body.requestId || body.idempotencyKey)).trim().slice(0, 120)
  const text = str(body.text)
  if (!text.trim()) throw new HttpError(400, '没有可应用的文字')
  if (text.length > LIMIT) throw new HttpError(400, '待写入文字过长')
  const applyMode = str(body.applyMode)
  if (!WRITING_AI_APPLY_LABELS[applyMode]) throw new HttpError(400, '不支持的写回方式')
  const { target, owner, state } = resolveWritingTarget(store, id, body.target)
  const allowed = allowedModesFor(state, action)
  if (!allowed.includes(applyMode)) throw new HttpError(400, '当前目标不允许这种写回方式')
  if (state.kind === 'selection' && action.target !== 'selection') throw new HttpError(400, '选区目标只能使用选区动作')
  if (state.kind !== 'selection' && action.target === 'selection') throw new HttpError(400, '选区动作只能用于选中的文字')
  assertFresh(state, body)
  state._confirmLoss = body.confirmLoss === true
  // 与 writingAiPreviewDeltas 同一口径：选区只比选区；新建类动作以空基线比新内容；
  // 追加 / 整段替换比合并后的全文（否则会把原有引用误报成丢失）。
  const isolatedNew = applyMode === 'new_note' || applyMode === 'new_chapter'
  const beforeCompare = state.kind === 'selection'
    ? (applyMode === 'replace_selection' ? state.selectionText : '')
    : (isolatedNew ? '' : state.text)
  const afterCompare = state.kind === 'selection' || isolatedNew ? text : afterValueForState(state, text, applyMode)
  const cDelta = citationDelta(beforeCompare, afterCompare, store.getEffectiveRefs(id))
  const sCheckBase = state.kind === 'selection' ? null : (state.kind === 'note' ? owner.doc : (state.kind === 'plan' ? owner.doc : (state.kind === 'chapter' ? owner.doc : null)))
  const preliminaryDelta = structureDelta(beforeCompare, sCheckBase, afterCompare, null)
  const needs = isDestructive(applyMode) && (
    cDelta.lost.length > 0 || cDelta.unknown.length > 0 || preliminaryDelta.removedTotal > 0 ||
    ((state.kind === 'note' || state.sourceKind === 'note') && state.isZotero)
  )
  if (needs && !state._confirmLoss) {
    const why = []
    if (cDelta.lost.length) why.push(`丢失引用：${cDelta.lost.join('、')}`)
    if (cDelta.unknown.length) why.push(`出现项目里没有的引用：${cDelta.unknown.join('、')}`)
    if (preliminaryDelta.removedTotal > 0) why.push(`丢失结构节点：${Object.keys(preliminaryDelta.removedTypes).join('、')}`)
    throw applyError(409, `这次写入需要二次确认：${why.join('；')}`, 'APPLY_NEEDS_CONFIRM', { confirmation: { citationDelta: cDelta, structureDelta: preliminaryDelta } })
  }
  let applied
  if (state.kind === 'note' || state.sourceKind === 'note') {
    applied = noteStandardApply({ store, history, id, state, owner, target, action, text, applyMode, beforeCompare, afterCompare, requestId })
  } else if (state.kind === 'plan' || state.sourceKind === 'plan') {
    applied = planApply({ store, id, state, owner, text, applyMode, beforeCompare, afterCompare })
  } else {
    applied = chapterApply({ store, id, state, owner, text, applyMode, beforeCompare, afterCompare })
  }
  return { applied: true, target: { kind: state.kind, targetId: target.kind === 'selection' ? target.targetId : target.targetId, sourceKind: state.sourceKind || state.kind }, ...applied }
}
