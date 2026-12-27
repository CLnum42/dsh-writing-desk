import { genId } from './store.js'
import { countWords, flattenOutline, findChapter, draftFingerprint, OUTLINE_MAX_DEPTH, levelName, nodeTitle, numberingOf, subtreeHeight, clampOutlineDepth, ancestorNodes, ancestorIds, descendantIds, scopeNodes, scopeNoteIds, scopeFileIds, effectiveRequirement, commentMarkerPositions, stripCommentMarkers, commentFingerprint, cloneOutline, selectChapters } from './shared/outline-core.js'
import { normalizeRichDoc, richDocToMarkdown } from './shared/rich-text.js'
import { normalizeCommentDoc, commentDocMarkerText, expandCitationKeys } from './shared/citations-format.js'

// 章节树的纯函数与客户端共用同一份实现（src/shared/outline-core.js），这里只做再导出，调用方不变。
export { countWords, flattenOutline, findChapter, draftFingerprint, OUTLINE_MAX_DEPTH, levelName, nodeTitle, numberingOf, subtreeHeight, clampOutlineDepth, ancestorNodes, ancestorIds, descendantIds, scopeNodes, scopeNoteIds, scopeFileIds, effectiveRequirement, commentMarkerPositions, stripCommentMarkers, commentFingerprint, cloneOutline, selectChapters }

const STORYBOARD_ROLES = new Set(['claim', 'reason', 'evidence', 'rebuttal', 'transition', 'summary', 'other'])

/** 段落板（storyboard）：每张卡是一段的写作计划——功能、一句话要点、提醒、挂为依据的笔记/资料。 */
function normalizeStoryboard(input) {
  if (!Array.isArray(input)) return []
  const seen = new Set()
  const cards = []
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue
    let id = typeof raw.id === 'string' && raw.id ? raw.id : ''
    if (!id || seen.has(id)) id = genId('sb')
    seen.add(id)
    const evidence = []
    const evSeen = new Set()
    for (const e of Array.isArray(raw.evidence) ? raw.evidence : []) {
      if (!e || typeof e !== 'object') continue
      const kind = e.kind === 'note' ? 'note' : e.kind === 'file' ? 'file' : ''
      if (!kind || typeof e.id !== 'string' || !e.id) continue
      const k = kind + ':' + e.id
      if (evSeen.has(k)) continue
      evSeen.add(k)
      evidence.push({ kind, id: e.id })
    }
    const anchors = []
    const anchorSeen = new Set()
    const rawAnchors = Array.isArray(raw.anchors) ? raw.anchors : (raw.anchor != null ? [raw.anchor] : [])
    for (const a of rawAnchors) {
      let item = null
      if (Number.isInteger(a) && a >= 0) item = { index: a }
      else if (a && typeof a === 'object' && Number.isInteger(a.index) && a.index >= 0) {
        item = { index: a.index }
        if (typeof a.lead === 'string' && a.lead.trim()) item.lead = a.lead.trim().slice(0, 80)
      }
      if (!item) continue
      const k = item.index + '|' + (item.lead || '')
      if (anchorSeen.has(k)) continue
      anchorSeen.add(k)
      if (anchors.length < 60) anchors.push(item)
    }
    cards.push({
      id,
      role: STORYBOARD_ROLES.has(raw.role) ? raw.role : 'other',
      claim: typeof raw.claim === 'string' ? raw.claim : '',
      note: typeof raw.note === 'string' ? raw.note : '',
      evidence,
      ...(anchors.length ? { anchors } : {}),
      ...(raw.done === true ? { done: true } : {}),
    })
  }
  return cards
}

/** 注释：正文里用 [^n] 锚定，内容存节点 comments；n 是章节内编号（0 表示标记已丢失、待重新插回）。 */
export function normalizeComments(input) {
  if (!Array.isArray(input)) return []
  const seenIds = new Set()
  const seenMarkers = new Set()
  const out = []
  const now = new Date().toISOString()
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue
    let id = typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id) ? raw.id : ''
    if (!id || seenIds.has(id)) id = genId('cm')
    seenIds.add(id)
    let marker = Number.isInteger(raw.marker) && raw.marker > 0 && raw.marker <= 9999 ? raw.marker : 0
    if (!marker || seenMarkers.has(marker)) marker = 0
    if (marker) seenMarkers.add(marker)
    const hasDoc = !!(raw.doc && typeof raw.doc === 'object' && raw.doc.type === 'doc')
    const doc = hasDoc ? normalizeCommentDoc(raw.doc, '') : null
    const body = doc ? commentDocMarkerText(doc).slice(0, 20000) : (typeof raw.body === 'string' ? raw.body.slice(0, 20000) : '')
    const quote = typeof raw.quote === 'string' ? raw.quote.slice(0, 200) : ''
    const createdAt = typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now
    const updatedAt = typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : createdAt
    out.push({
      id,
      marker,
      body,
      ...(doc ? { doc } : {}),
      quote,
      createdAt,
      updatedAt,
    })
    if (out.length >= 500) break
  }
  return out
}

/** 笔记分组文字：{ [noteId]: '写在这条笔记前面的分组标题 / 说明', '$': '末尾补充' }；只保留当前仍挂着的笔记与 '$'，空字符串不留。 */
function normalizeNoteGaps(raw, noteIds) {
  const out = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  const allowed = new Set(Array.isArray(noteIds) ? noteIds : [])
  if (allowed.size) allowed.add('$')
  let n = 0
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) continue
    const val = raw[key]
    if (typeof val !== 'string') continue
    const text = val.replace(/\r\n?/g, '\n').slice(0, 5000)
    if (!text) continue
    out[key] = text
    if (++n >= 500) break
  }
  return out
}

export function makeChapter(partial = {}) {
  const comments = normalizeComments(partial.comments)
  const doc = partial.doc && typeof partial.doc === 'object' ? normalizeRichDoc(partial.doc) : null
  const noteIds = Array.isArray(partial.noteIds) ? partial.noteIds.filter(x => typeof x === 'string') : []
  const noteGaps = normalizeNoteGaps(partial.noteGaps, noteIds)
  const planDoc = partial.planDoc && typeof partial.planDoc === 'object' && partial.planDoc.type === 'doc'
    ? normalizeRichDoc(partial.planDoc)
    : null
  return {
    id: typeof partial.id === 'string' && partial.id ? partial.id : genId('c'),
    title: typeof partial.title === 'string' ? partial.title : '未命名章节',
    requirement: typeof partial.requirement === 'string' ? partial.requirement : '',
    gist: typeof partial.gist === 'string' ? partial.gist.slice(0, 600) : '',
    plan: typeof partial.plan === 'string' ? partial.plan.slice(0, 50000) : '',
    ...(planDoc ? { planDoc } : {}),
    targetWords: Number.isFinite(Number(partial.targetWords)) ? Math.max(0, Math.round(Number(partial.targetWords))) : 0,
    draft: doc ? richDocToMarkdown(doc) : (typeof partial.draft === 'string' ? partial.draft : ''),
    ...(doc ? { doc } : {}),
    noteIds,
    ...(Object.keys(noteGaps).length ? { noteGaps } : {}),
    fileIds: Array.isArray(partial.fileIds) ? partial.fileIds.filter(x => typeof x === 'string') : [],
    refKeys: Array.isArray(partial.refKeys) ? expandCitationKeys(partial.refKeys) : [],
    storyboard: normalizeStoryboard(partial.storyboard),
    // 注释：只在有内容时写出，旧数据保持原样
    ...(comments.length ? { comments } : {}),
    // 定稿标记：只在为 true 时写出，避免给旧数据平白增加字段
    ...(partial.done === true ? { done: true } : {}),
    children: Array.isArray(partial.children) ? partial.children.map(makeChapter) : [],
  }
}

export function normalizeOutline(input) {
  if (!Array.isArray(input)) return []
  const seen = new Set()
  // 递归处理整棵树：任意层级出现重复 id 都重新生成（makeChapter 内部递归不会经过这里的 seen）
  const walk = nodes =>
    (Array.isArray(nodes) ? nodes : [])
      .filter(n => n && typeof n === 'object')
      .map(n => {
        const node = makeChapter({ ...n, children: [] })
        if (seen.has(node.id)) node.id = genId('c')
        seen.add(node.id)
        node.children = walk(n.children)
        return node
      })
  return walk(input)
}

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

/**
 * 「保存大纲结构」（PUT /outline）的节点合并：
 *  - 结构字段（标题、要求、计划、关联、段落板、定稿、子章节…）一律以提交为准；
 *  - 正文（draft / doc / 注释）只有在提交里**明确带了**这些字段时才采纳（旧客户端 / 兼容调用）；
 *  - 结构-only 提交（现行客户端）不含正文键：沿用磁盘上已有的草稿与注释，避免改个标题就把正文清空，
 *    也让多窗口冲突「保留我的修改」不会覆盖别人刚写的章节正文。
 */
export function mergeOutlinePayload(input, existingChapters) {
  const existingById = new Map(flattenOutline(existingChapters).map(x => [x.node.id, x.node]))
  const walk = nodes => (Array.isArray(nodes) ? nodes : []).filter(n => n && typeof n === 'object').map(n => {
    const prev = typeof n.id === 'string' && n.id ? existingById.get(n.id) : null
    const next = { ...n, children: walk(n.children) }
    if (prev) {
      if (!hasOwn(n, 'draft') && !hasOwn(n, 'doc')) next.draft = typeof prev.draft === 'string' ? prev.draft : ''
      // 提交带 draft 但不带 doc（旧文本调用）时不能把旧 doc 带进来：makeChapter 会以 doc 为准重算 draft，覆盖提交的新正文
      if (!hasOwn(n, 'doc') && !hasOwn(n, 'draft') && prev.doc && typeof prev.doc === 'object') next.doc = prev.doc
      if (!hasOwn(n, 'planDoc') && prev.planDoc && typeof prev.planDoc === 'object') next.planDoc = prev.planDoc
      if (!hasOwn(n, 'comments') && Array.isArray(prev.comments)) next.comments = prev.comments
    }
    return next
  })
  return walk(input)
}

export function totalWords(outline) {
  return flattenOutline(outline).reduce((sum, { node }) => sum + countWords(node.draft), 0)
}

export function totalTarget(outline) {
  return flattenOutline(outline).reduce((sum, { node }) => sum + (Number(node.targetWords) || 0), 0)
}

/**
 * 去掉标题开头自带的编号前缀（「第一章」「1.1」「2.1.1」「一、」「（一）」等），避免导入后目录出现双重编号。
 * 只剥离明确像编号的前缀；「2024 年…」这类数字开头的正文标题保持原样。
 */
function stripHeadingNumbering(title) {
  const raw = String(title || '').trim()
  let t = raw
  t = t.replace(/^第\s*[0-9０-９一二三四五六七八九十百千零〇两]+\s*[章节節篇部分]\s*[：:、.．\-—]?\s*/, '')
  t = t.replace(/^\d+(?:\.\d+)+(?:[.．、:：\-—]?)\s*/, '')
  t = t.replace(/^\d{1,3}\s*[.．、:：]\s*/, '')
  t = t.replace(/^[一二三四五六七八九十]+\s*[、.．]\s*/, '')
  t = t.replace(/^[（(]\s*[一二三四五六七八九十0-9０-９]+\s*[）)]\s*/, '')
  const out = t.trim()
  return out || raw
}

/** Parse `#`-style Markdown headings into a chapter tree (fenced code is ignored). */
export function parseMarkdownHeadings(markdown) {
  const text = String(markdown || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const lines = text.split('\n')
  const root = []
  const stack = [] // { level, node }
  let fence = false
  for (const raw of lines) {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence
      continue
    }
    if (fence) continue
    const m = raw.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
    if (!m) continue
    const level = m[1].length
    const rawTitle = m[2].trim()
    if (!rawTitle) continue
    const node = makeChapter({ title: stripHeadingNumbering(rawTitle) })
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop()
    if (stack.length === 0) root.push(node)
    else stack[stack.length - 1].node.children.push(node)
    stack.push({ level, node })
  }
  return root
}