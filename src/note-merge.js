/**
 * 同页高亮合并（设计稿 §15.12 P1d）。
 *
 * 同一篇文献、同一个附件、同一页上的多条 Zotero 高亮批注，常常说的是同一件事，分开成几条笔记反而拆碎了思路。
 * 合并规则：
 *   · 只合并 Zotero 高亮批注（kind: 'zotero-annotation'，带 itemKey 与页码）；本地笔记、Zotero 笔记、文件段落不参与。
 *   · 同页判定键 = itemKey + attachmentKey（有就带）+ page。
 *   · 保留组里最早创建的那条（它的 id 不变，章节材料 / 段落卡依据 / 详情打开都继续有效），
 *     其余成员正文按顺序用空行拼接、标签取并集，备份到项目回收站（.trash/notes）后移出。
 *   · 合并后的笔记 source.annotationIds 记录全部成员批注 id（annotationId 仍是第一条，用于在 Zotero 中打开），
 *     source.merged = true、edited = true：同步 Zotero 改动时只对照、不覆盖（合并稿由用户主持）。
 *   · 大纲里指向被合并笔记的引用（章节 noteIds、段落卡 evidence）改指保留的那条并去重。
 */
import { HttpError } from './http.js'
import { flattenOutline } from './outline.js'
import { sanitizeNoteOrder, pruneNoteRank } from './note-order.js'

/** 一条 Zotero 来源笔记对应的全部批注 id（合并过的笔记有多个）。 */
export function annotationIdsOf(note) {
  const src = (note && note.source) || {}
  const ids = []
  if (typeof src.annotationId === 'string' && src.annotationId) ids.push(src.annotationId)
  for (const id of Array.isArray(src.annotationIds) ? src.annotationIds : []) {
    if (typeof id === 'string' && id && !ids.includes(id)) ids.push(id)
  }
  return ids
}

/** 是否是合并过的笔记（source.merged 或 annotationIds 多于一条）。 */
export function isMergedNote(note) {
  const src = (note && note.source) || {}
  return src.merged === true || (Array.isArray(src.annotationIds) && src.annotationIds.length > 1)
}

/** A per-annotation snapshot: enough to tell later which member of a merged note changed in Zotero. */
export function memberSnapshotOf(note, annotationId) {
  const src = (note && note.source) || {}
  return {
    annotationId: String(annotationId || src.annotationId || ''),
    title: String((note && note.title) || ''),
    content: String((note && note.content) || ''),
    tags: Array.isArray(note && note.tags) ? note.tags.filter(t => typeof t === 'string') : [],
    color: String(src.color || ''),
    page: src.page ?? null,
    annotationType: String(src.annotationType || ''),
    attachmentKey: String(src.attachmentKey || ''),
  }
}

/**
 * All member snapshots for a note. New merged notes carry source.memberSnapshots.
 * Old merged notes did not: when their content splits cleanly into one paragraph
 * group per annotation, use a content-only legacy fallback (never guess titles/tags).
 */
export function memberSnapshotsOf(note) {
  const src = (note && note.source) || {}
  const ids = annotationIdsOf(note)
  if (Array.isArray(src.memberSnapshots) && src.memberSnapshots.length) {
    return src.memberSnapshots.filter(s => s && s.annotationId).map(s => ({
      annotationId: String(s.annotationId),
      title: String(s.title || ''),
      content: String(s.content || ''),
      tags: Array.isArray(s.tags) ? s.tags.filter(t => typeof t === 'string') : [],
      color: String(s.color || ''),
      page: s.page ?? null,
      annotationType: String(s.annotationType || ''),
      attachmentKey: String(s.attachmentKey || ''),
      ...(s.legacy === true ? { legacy: true } : {}),
    }))
  }
  if (ids.length <= 1) return ids.length ? [memberSnapshotOf(note, ids[0])] : []
  const parts = String((note && note.content) || '').split(/\n{2,}/).map(s => s.trim()).filter(Boolean)
  if (parts.length !== ids.length) return []
  return ids.map((id, i) => ({ ...memberSnapshotOf(note, id), title: '', tags: [], content: parts[i], legacy: true }))
}

/** 同页合并键；不可合并的返回 ''。 */
export function mergeKeyOf(note) {
  if (!note || note.kind !== 'zotero-annotation') return ''
  const src = note.source || {}
  if (src.kind !== 'zotero-annotation' || !src.itemKey) return ''
  const page = src.page
  if (page === null || page === undefined || page === '') return ''
  return `${src.itemKey}::${src.attachmentKey || ''}::${page}`
}

/** 从一组笔记里挑出可合并的同页分组（每组 ≥2 条，按首次出现顺序）。 */
export function groupMergeableNotes(notes) {
  const groups = new Map()
  for (const n of notes || []) {
    const key = mergeKeyOf(n)
    if (!key) continue
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(n)
  }
  return [...groups.values()].filter(g => g.length >= 2)
}

const TITLE_TAIL_RE = /\s*·\s*(?:合并批注（\d+\s*条）|批注|笔记)$/

/** 合并后的标题：去掉原来的「· 批注 / · 合并批注（n 条）」尾巴，换成「· 合并批注（n 条）」。 */
export function mergedTitle(firstTitle, count) {
  const base = String(firstTitle || '').trim().replace(TITLE_TAIL_RE, '') || '未命名笔记'
  return `${base} · 合并批注（${count} 条）`
}

/**
 * 由若干成员（笔记或 Zotero 草稿，字段同形：title / content / tags / source）算出一条合并笔记的字段。
 * 同步检查时也用它对成员草稿合成「合并后的样子」。
 */
export function buildMergedFields(members, now) {
  const list = Array.isArray(members) ? members.filter(Boolean) : []
  const first = list[0] || {}
  const ids = []
  for (const m of list) {
    for (const id of annotationIdsOf(m)) if (!ids.includes(id)) ids.push(id)
  }
  const content = list.map(m => String(m.content || '').trim()).filter(Boolean).join('\n\n')
  const tags = []
  for (const m of list) for (const t of Array.isArray(m.tags) ? m.tags : []) if (typeof t === 'string' && !tags.includes(t)) tags.push(t)
  const color = list.map(m => (m.source && m.source.color) || '').find(Boolean) || ''
  const firstSrc = first.source || {}
  const count = ids.length || list.length
  const memberSnapshots = []
  for (const m of list) {
    for (const snap of memberSnapshotsOf(m)) {
      if (!memberSnapshots.some(x => x.annotationId === snap.annotationId)) memberSnapshots.push(snap)
    }
  }
  return {
    title: mergedTitle(first.title, count),
    content,
    kind: 'zotero-annotation',
    tags,
    truncated: list.some(m => m.truncated === true),
    edited: true,
    mergedAt: now || '',
    updatedAt: now || first.updatedAt || '',
    source: {
      ...firstSrc,
      kind: 'zotero-annotation',
      annotationId: ids[0] || firstSrc.annotationId || '',
      annotationIds: ids,
      annotationType: firstSrc.annotationType || 'highlight',
      color,
      page: firstSrc.page ?? null,
      merged: true,
      ...(memberSnapshots.length ? { memberSnapshots } : {}),
    },
  }
}

/** 把大纲里指向被合并笔记的引用改指保留的笔记并去重；返回 { chapters, changed }。 */
export function remapOutlineNoteRefs(chapters, replace) {
  let changed = false
  const walk = nodes =>
    (Array.isArray(nodes) ? nodes : []).map(node => {
      if (!node || typeof node !== 'object') return node
      let next = node
      let nodeChanged = false
      if (Array.isArray(node.noteIds)) {
        const seen = new Set()
        const out = []
        for (const id of node.noteIds) {
          const mapped = replace.get(id) || id
          if (seen.has(mapped)) { nodeChanged = true; continue }
          seen.add(mapped)
          if (mapped !== id) nodeChanged = true
          out.push(mapped)
        }
        if (nodeChanged) next = { ...next, noteIds: out }
      }
      if (node.noteGaps && typeof node.noteGaps === 'object' && !Array.isArray(node.noteGaps)) {
        let gChanged = false
        const gaps = {}
        for (const key of Object.keys(node.noteGaps)) {
          const val = node.noteGaps[key]
          if (typeof val !== 'string' || !val) { gChanged = true; continue }
          const mapped = replace.get(key) || key
          if (Object.prototype.hasOwnProperty.call(gaps, mapped)) {
            gaps[mapped] = (val + '\n' + gaps[mapped]).slice(0, 5000)
            gChanged = true
          } else {
            gaps[mapped] = val
            if (mapped !== key) gChanged = true
          }
        }
        if (gChanged) { next = { ...next, noteGaps: gaps }; nodeChanged = true }
      }
      if (Array.isArray(node.storyboard)) {
        let sbChanged = false
        const cards = node.storyboard.map(card => {
          if (!card || typeof card !== 'object' || !Array.isArray(card.evidence)) return card
          let cCh = false
          const out = []
          const seen = new Set()
          for (const ev of card.evidence) {
            let nv = ev
            if (ev && ev.kind === 'note' && replace.has(ev.id)) { nv = { ...ev, id: replace.get(ev.id) }; cCh = true }
            if (nv && nv.kind === 'note') {
              const k = 'note:' + nv.id
              if (seen.has(k)) { cCh = true; continue }
              seen.add(k)
            }
            out.push(nv)
          }
          if (!cCh) return card
          sbChanged = true
          return { ...card, evidence: out }
        })
        if (sbChanged) { next = { ...next, storyboard: cards }; nodeChanged = true }
      }
      if (Array.isArray(node.children)) {
        const kids = walk(node.children)
        if (kids.some((k, i) => k !== node.children[i])) { next = { ...next, children: kids }; nodeChanged = true }
      }
      if (nodeChanged) changed = true
      return next
    })
  const out = walk(chapters)
  return { chapters: out, changed }
}

/**
 * 合并选中笔记里所有「同页 ≥2 条」的 Zotero 高亮批注。
 * body: { noteIds: string[] }
 * 返回 { ok, merged: [{ keepId, removedIds, title, count }], chapters, revision }。
 */
export function mergeSamePageNotes(store, trash, project, body = {}) {
  const wanted = new Set((Array.isArray(body.noteIds) ? body.noteIds : []).filter(x => typeof x === 'string'))
  if (!wanted.size) throw new HttpError(400, '没有选择要合并的笔记')
  return store.withProject(project.id, async () => {
    const projectNow = store.getProject(project.id) || project
    const notes = store.getNotes(project.id)
    const selected = notes.filter(n => wanted.has(n.id))
    const groups = groupMergeableNotes(selected)
    if (!groups.length) throw new HttpError(400, '选中的笔记里没有同一页的 2 条以上 Zotero 批注')
    const now = new Date().toISOString()
    const removeIds = new Set()
    const replace = new Map()
    const merged = []
    for (const group of groups) {
      // 保留最早创建的那条（同一时间按项目内顺序），它的 id 不变
      const members = [...group].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')))
      const survivor = members[0]
      const fields = buildMergedFields(members, now)
      const removedIds = []
      for (const m of members.slice(1)) {
        if (trash && typeof trash.backupNote === 'function') trash.backupNote(project.id, m)
        removeIds.add(m.id)
        replace.set(m.id, survivor.id)
        removedIds.push(m.id)
      }
      // 保留原有 createdAt（合并的是已有笔记）
      Object.assign(survivor, fields)
      merged.push({ keepId: survivor.id, removedIds, title: fields.title, count: members.length })
    }
    const nextNotes = notes.filter(n => !removeIds.has(n.id))
    const refs = remapOutlineNoteRefs(store.getOutline(project.id), replace)
    const chapters = refs.chapters
    if (refs.changed) {
      store.saveOutline(project.id, chapters)
      projectNow.outlineRevision = (typeof projectNow.outlineRevision === 'number' ? projectNow.outlineRevision : 0) + 1
    }
    const chapterIds = flattenOutline(chapters).map(x => x.node.id)
    const noteIds = nextNotes.map(n => n.id)
    if (projectNow.noteOrder) projectNow.noteOrder = sanitizeNoteOrder(projectNow.noteOrder, { chapterIds, noteIds })
    if (projectNow.noteRank) projectNow.noteRank = pruneNoteRank(projectNow.noteRank, { chapterIds, noteIds })
    projectNow.updatedAt = now
    store.saveNotes(project.id, nextNotes)
    store.saveProject(projectNow)
    return { ok: true, merged, chapters, revision: projectNow.outlineRevision || 0, project: projectNow }
  })
}
