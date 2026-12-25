// 全书搜索与替换：只读搜索 / 替换预览 / 带快照与受影响校验的批量替换。
// 替换只改正文里的文本片段；citation / note_ref / anno_ref / xref / 公式 / 代码块等结构化内容保持原样。
import { HttpError } from './http.js'
import { flattenOutline, numberingOf, draftFingerprint, totalWords } from './outline.js'
import { normalizeRichDoc, richDocToMarkdown, planningPlainText } from './shared/rich-text.js'
import {
  normalizeBookSearchOptions, findTextMatches, searchRichDoc, replaceRichDocMatches,
  searchMarkdownText, replaceMarkdownMatches, noteContentToSearchText, refSearchText,
  BOOK_REPLACE_MAX_PREVIEW,
} from './shared/book-search.js'
import { createSnapshot } from './versions.js'

function chapterMeta(chapters) {
  const nums = numberingOf(chapters)
  return new Map(flattenOutline(chapters).map(({ node }) => {
    const n = nums.get(node.id)
    return [node.id, { title: String(node.title || '（未命名章节）'), number: n ? String(n.number || '') : '' }]
  }))
}

/** 读一章正文及其可搜索/可替换形态：有富文本 JSON 就以 JSON 为源，否则退回 Markdown 草稿。 */
function loadChapterBody(store, id, node) {
  const stored = store.readChapterDoc(id, node.id)
  if (stored) {
    const doc = normalizeRichDoc(stored)
    const markdown = richDocToMarkdown(doc)
    return { mode: 'doc', doc, markdown, baseHash: draftFingerprint(markdown) }
  }
  const markdown = String(node.draft == null ? '' : node.draft)
  return { mode: 'markdown', doc: null, markdown, baseHash: draftFingerprint(markdown) }
}

function withIds(chapterId, rows) {
  return rows.map(r => ({ id: `${chapterId}:${r.ordinal}`, ...r }))
}

function searchBodyGroups(store, id, chapters, query, opts) {
  const meta = chapterMeta(chapters)
  const groups = []
  for (const { node } of flattenOutline(chapters)) {
    const body = loadChapterBody(store, id, node)
    const rows = body.mode === 'doc' ? searchRichDoc(body.doc, query, opts) : searchMarkdownText(body.markdown, query, opts)
    if (!rows.length) continue
    const m = meta.get(node.id) || { title: '（未命名章节）', number: '' }
    groups.push({
      scope: 'body', chapterId: node.id, targetId: node.id, title: m.title, number: m.number,
      matches: withIds(node.id, rows.map(r => ({ ordinal: r.ordinal, matchText: r.matchText, before: r.before, after: r.after }))),
    })
  }
  return groups
}

function searchPlanGroups(chapters, query, opts) {
  const meta = chapterMeta(chapters)
  const groups = []
  for (const { node } of flattenOutline(chapters)) {
    const plain = planningPlainText(node)
    if (!plain) continue
    const rows = findTextMatches(plain, query, opts).map((m, i) => {
      const ctx = snippetCtx(plain, m.start, m.end)
      return { ordinal: i, matchText: plain.slice(m.start, m.end), before: ctx.before, after: ctx.after }
    })
    if (!rows.length) continue
    const m = meta.get(node.id) || { title: '（未命名章节）', number: '' }
    groups.push({
      scope: 'plan', chapterId: node.id, targetId: node.id, title: m.title, number: m.number,
      matches: rows.map(r => ({ id: `plan:${node.id}:${r.ordinal}`, ...r, replaceable: false })),
    })
  }
  return groups
}

function snippetCtx(src, start, end, left = 26, right = 42) {
  const a = Math.max(0, start - left)
  const b = Math.min(src.length, end + right)
  const before = src.slice(a, start).replace(/\s+/g, ' ').replace(/^\s+/, '')
  const after = src.slice(end, b).replace(/\s+/g, ' ').replace(/\s+$/, '')
  return { before: (a > 0 ? '…' : '') + before, after: after + (b < src.length ? '…' : '') }
}

function searchNoteGroups(store, id, query, opts) {
  const groups = []
  for (const note of store.getNotes(id) || []) {
    if (!note || typeof note !== 'object') continue
    const title = String(note.title || '').trim()
    const bodyText = noteContentToSearchText(note.content)
    const text = [title, bodyText].filter(Boolean).join(' · ')
    if (!text) continue
    const rows = findTextMatches(text, query, opts).map((m, i) => {
      const ctx = snippetCtx(text, m.start, m.end)
      return { id: `note:${note.id}:${i}`, ordinal: i, matchText: text.slice(m.start, m.end), before: ctx.before, after: ctx.after, replaceable: false }
    })
    if (!rows.length) continue
    groups.push({
      scope: 'notes', noteId: note.id, targetId: note.id,
      title: title || bodyText.slice(0, 36) || '（无标题笔记）', number: '',
      matches: rows,
    })
  }
  return groups
}

function searchRefGroups(store, id, query, opts) {
  const groups = []
  for (const ref of store.getEffectiveRefs(id) || []) {
    if (!ref || typeof ref !== 'object') continue
    const text = refSearchText(ref)
    if (!text) continue
    const rows = findTextMatches(text, query, opts).map((m, i) => {
      const ctx = snippetCtx(text, m.start, m.end)
      return { id: `ref:${ref.key}:${i}`, ordinal: i, matchText: text.slice(m.start, m.end), before: ctx.before, after: ctx.after, replaceable: false }
    })
    if (!rows.length) continue
    groups.push({
      scope: 'refs', refKey: ref.key, targetId: ref.key,
      title: String(ref.title || ref.shortTitle || ref.key || '（无题文献）'), number: '',
      matches: rows,
    })
  }
  return groups
}

function paginateGroups(groups, page, pageSize) {
  const all = []
  groups.forEach((g, gi) => g.matches.forEach((m, mi) => all.push({ gi, mi })))
  const total = all.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const p = Math.min(Math.max(1, page), totalPages)
  const start = (p - 1) * pageSize
  const end = Math.min(total, start + pageSize)
  const picked = all.slice(start, end)
  const byGroup = new Map()
  for (const x of picked) {
    if (!byGroup.has(x.gi)) byGroup.set(x.gi, [])
    byGroup.get(x.gi).push(groups[x.gi].matches[x.mi])
  }
  const out = []
  for (const [gi, matches] of byGroup) {
    const g = groups[gi]
    out.push({ ...g, matchTotal: g.matches.length, matches })
  }
  return { groups: out, total, totalGroups: groups.length, page: p, pageSize, totalPages }
}

/** 全书搜索（正文 / 大纲规划 / 笔记 / 文献题录，按命中分页）。 */
export function searchProjectBook(store, id, body) {
  const opts = normalizeBookSearchOptions(body || {})
  if (!opts.query) {
    return {
      query: '', scopes: opts.scopes, caseSensitive: opts.caseSensitive, wholeWord: opts.wholeWord,
      page: 1, pageSize: opts.pageSize, totalPages: 1, total: 0, totalGroups: 0, groups: [],
    }
  }
  const chapters = store.getOutline(id)
  let groups = []
  for (const scope of opts.scopes) {
    if (scope === 'body') groups = groups.concat(searchBodyGroups(store, id, chapters, opts.query, opts))
    else if (scope === 'plan') groups = groups.concat(searchPlanGroups(chapters, opts.query, opts))
    else if (scope === 'notes') groups = groups.concat(searchNoteGroups(store, id, opts.query, opts))
    else if (scope === 'refs') groups = groups.concat(searchRefGroups(store, id, opts.query, opts))
  }
  const paged = paginateGroups(groups, opts.page, opts.pageSize)
  return {
    query: opts.query, scopes: opts.scopes, caseSensitive: opts.caseSensitive, wholeWord: opts.wholeWord,
    ...paged,
  }
}

function collectBodyMatches(store, id, chapters, query, opts) {
  const meta = chapterMeta(chapters)
  const list = []
  for (const { node } of flattenOutline(chapters)) {
    const body = loadChapterBody(store, id, node)
    const rows = body.mode === 'doc' ? searchRichDoc(body.doc, query, opts) : searchMarkdownText(body.markdown, query, opts)
    const m = meta.get(node.id) || { title: '（未命名章节）', number: '' }
    list.push({ node, body, meta: m, matches: rows })
  }
  return list
}

function requireQueryReplacement(body) {
  const o = body && typeof body === 'object' ? body : {}
  const query = String(o.query == null ? '' : o.query).trim().slice(0, 500)
  if (!query) throw new HttpError(400, '请输入要搜索的内容')
  if (o.replacement != null && typeof o.replacement !== 'string') throw new HttpError(400, '替换内容必须是文本')
  const replacement = String(o.replacement == null ? '' : o.replacement).slice(0, 10000)
  const opts = { caseSensitive: o.caseSensitive === true, wholeWord: o.wholeWord === true }
  return { query, replacement, opts }
}

/** 全书替换预览：列出正文里每一处命中及替换前后的片段，返回受影响章节的 baseHash 防并发修改。 */
export function previewProjectReplace(store, id, body) {
  const { query, replacement, opts } = requireQueryReplacement(body)
  const chapters = store.getOutline(id)
  const collected = collectBodyMatches(store, id, chapters, query, opts)
  const baseHashes = {}
  const groups = []
  let total = 0
  let shown = 0
  let truncated = false
  for (const item of collected) {
    if (!item.matches.length) continue
    baseHashes[item.node.id] = item.body.baseHash
    total += item.matches.length
    if (shown >= BOOK_REPLACE_MAX_PREVIEW) { truncated = true; continue }
    const room = BOOK_REPLACE_MAX_PREVIEW - shown
    const rows = item.matches.slice(0, room).map(r => {
      const oldText = r.before + r.matchText + r.after
      const newText = r.before + replacement + r.after
      return {
        id: `${item.node.id}:${r.ordinal}`, ordinal: r.ordinal,
        before: r.before, matchText: r.matchText, after: r.after,
        oldText, newText, replaceable: true,
      }
    })
    if (room < item.matches.length) truncated = true
    shown += rows.length
    groups.push({
      chapterId: item.node.id, title: item.meta.title, number: item.meta.number,
      total: item.matches.length, matches: rows,
    })
  }
  return {
    query, replacement, caseSensitive: opts.caseSensitive, wholeWord: opts.wholeWord,
    total, totalChapters: Object.keys(baseHashes).length, shown, truncated, baseHashes, groups,
  }
}

function staleError(detail) {
  const err = new HttpError(409, '正文内容已变化，请重新预览后再替换')
  err.code = 'SEARCH_STALE'
  if (detail) err.detail = detail
  return err
}

/** 全书替换：校验预览版本 → 替换前自动快照 → 逐章写回；中途失败回滚已写章节。 */
export async function applyProjectReplace(store, id, body, { mustWritableProject }) {
  const { query, replacement, opts } = requireQueryReplacement(body)
  const raw = body && typeof body === 'object' ? body : {}
  const wantAll = raw.all === true
  const wantedIds = Array.isArray(raw.selections) ? Array.from(new Set(raw.selections.map(x => String(x || '').trim()).filter(Boolean))) : []
  if (!wantAll && !wantedIds.length) throw new HttpError(400, '请选择要替换的条目')
  const baseHashes = raw.baseHashes && typeof raw.baseHashes === 'object' ? raw.baseHashes : null
  if (!baseHashes) throw new HttpError(400, '缺少预览校验信息，请先预览替换')

  return store.withProject(id, async () => {
    const project = mustWritableProject(id)
    const chapters = store.getOutline(id)
    const collected = collectBodyMatches(store, id, chapters, query, opts)
    const currentIds = new Set()
    let totalMatches = 0
    for (const item of collected) {
      for (const m of item.matches) currentIds.add(`${item.node.id}:${m.ordinal}`)
      totalMatches += item.matches.length
    }
    if (totalMatches === 0) throw new HttpError(409, '当前正文里已经没有可替换的匹配，请重新搜索')
    let ids = wantedIds
    if (wantAll) {
      ids = Array.from(currentIds)
    } else {
      const missing = wantedIds.filter(x => !currentIds.has(x))
      if (missing.length) throw staleError({ missing: missing.slice(0, 10) })
    }

    const plans = []
    for (const item of collected) {
      const picked = new Set()
      for (const m of item.matches) if (ids.indexOf(`${item.node.id}:${m.ordinal}`) >= 0) picked.add(m.ordinal)
      if (!picked.size) continue
      if (String(baseHashes[item.node.id] || '') !== item.body.baseHash) throw staleError({ chapterId: item.node.id })
      plans.push({ item, picked })
    }
    if (!plans.length) throw new HttpError(400, '请选择要替换的条目')

    // 先成功建快照，再写正文；快照失败直接抛出，不做任何写入
    const snapshot = createSnapshot(store, id, { label: '全书替换前自动备份', reason: 'before-replace' })
    const originals = plans.map(p => ({
      chapterId: p.item.node.id,
      hadDoc: p.item.body.mode === 'doc',
      doc: p.item.body.mode === 'doc' ? store.readChapterDoc(id, p.item.node.id) : null,
      draft: p.item.body.mode === 'markdown' ? p.item.body.markdown : '',
    }))
    const applied = []
    let replacedCount = 0
    try {
      for (const plan of plans) {
        const cid = plan.item.node.id
        if (plan.item.body.mode === 'doc') {
          const nextDoc = replaceRichDocMatches(plan.item.body.doc, query, opts, plan.picked, replacement)
          store.saveChapterContent(id, cid, { doc: nextDoc })
        } else {
          const nextMd = replaceMarkdownMatches(plan.item.body.markdown, query, opts, plan.picked, replacement)
          store.saveChapterContent(id, cid, { draft: nextMd })
        }
        const rec = { chapterId: cid, title: plan.item.meta.title, number: plan.item.meta.number, count: plan.picked.size }
        applied.push(rec)
        replacedCount += plan.picked.size
      }
    } catch (error) {
      for (const orig of originals.slice().reverse()) {
        try {
          if (orig.hadDoc && orig.doc) store.saveChapterContent(id, orig.chapterId, { doc: orig.doc })
          else store.saveChapterContent(id, orig.chapterId, { draft: orig.draft })
        } catch { /* 回滚尽力而为，原件已在快照里 */ }
      }
      throw error
    }
    const revision = (typeof project.outlineRevision === 'number' ? project.outlineRevision : 0) + 1
    project.outlineRevision = revision
    store.saveProject(project)
    const nextChapters = store.getOutline(id)
    return {
      applied: replacedCount,
      chapters: applied,
      revision,
      wordCount: totalWords(nextChapters),
      outline: nextChapters,
      version: snapshot,
      versions: store.getVersionIndex(id),
      undoVersionId: snapshot && snapshot.id ? snapshot.id : '',
    }
  })
}
