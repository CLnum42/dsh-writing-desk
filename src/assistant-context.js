/**
 * B2：AI 助手的上下文管理（纯函数 + 数据装配）。
 *
 * 四层上下文模型：本轮对象 → 项目约定 → 参考（钉住 / 自动检索 / 延伸阅读）→ 对话历史。
 * 本文件负责：
 *   - buildAssistantProjectMap：给助手一张「图书馆目录」（只读元数据，≤2000 字；不是证据，不能配 [R#]）；
 *   - expandQueries：确定性多查询扩展（不调模型）；
 *   - resolvePinRefs：把会话里钉住的参考解析成可送入的片段（优先占「采用」预算）；
 *   - readAssistantMaterials：延伸阅读（wd-need 申请被批准后读取指定材料，读多少有上限）；
 *   - collectAssistantContextData：从 store 装配地图 / 钉住 / 阅读需要的数据。
 */
import { createHash } from 'node:crypto'
import { flattenOutline, findChapter, numberingOf, countWords, descendantIds, ancestorIds } from './outline.js'
import { retrievalTokens, RETRIEVAL_CHUNK_CHARS, refProfileOf, cleanText, cleanLabel, planPlainOf } from './assistant-retrieval.js'
import { notePreviewText } from './util.js'
import { buildMaterialTitleMap, materialTitleOf, detectOcrNoise } from './shared/assistant-material-meta.js'

export const PROJECT_MAP_MAX_CHARS = 2000
export const ASSISTANT_PINS_LIMIT = 20
export const ASSISTANT_READ_MAX_REQUESTS = 3
export const READABLE_KINDS = Object.freeze(['chapter', 'plan', 'note', 'annotation', 'ref', 'chat'])
export const READ_MATERIAL_CHARS = Object.freeze({
  chapter: 2400, plan: 1200, note: 1200, annotation: 1200, ref: 800, chat: 1200,
})
export const READABLE_KIND_LABELS = Object.freeze({
  chapter: '章节正文', plan: '章节规划', note: '笔记', annotation: '批注', ref: '文献', chat: '历史对话',
})
const MAP_NOTES_TITLE_LIMIT = 20
const MAP_TOP_CHAPTERS_LIMIT = 15

const sha256 = text => createHash('sha256').update(String(text == null ? '' : text)).digest('hex')
const fmtNum = n => String(Math.max(0, Math.round(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

function refProfile(ref) {
  return refProfileOf(ref, { titleMax: 200, whereMax: 120, collapse: true })
}

/** 助手只读「我的笔记」：旧逐条批注（zotero-annotation）与文献批注快照（zotero-annotations）都不进上下文、地图与可读清单。 */
function noteKindOf(note) {
  if (!note) return ''
  if (note.kind === 'zotero-annotation' || note.kind === 'zotero-annotations') return ''
  return 'note'
}

function notePlainText(note) {
  try { return cleanText(notePreviewText(note && note.content, Infinity)) } catch { return cleanText(note && note.content) }
}

const CHAPTER_KIND_LABELS = { chapter: '章节', subtree: '子树', chapters: '多节', selection: '选区', note: '笔记', 'note-group': '笔记组', full: '全文', project: '整个项目' }

/** 从 store 装配上下文数据（地图 / 钉住 / 延伸阅读共用；只读）。 */
export function collectAssistantContextData(store, pid, { includeChats = false } = {}) {
  const project = (store.getProject && store.getProject(pid)) || {}
  const chapters = (store.getOutline && store.getOutline(pid)) || []
  const notes = (store.getNotes && store.getNotes(pid)) || []
  const refs = (typeof store.getEffectiveRefs === 'function' ? store.getEffectiveRefs(pid) : (store.getRefs ? store.getRefs(pid) : [])) || []
  let sessions = []
  if (includeChats && typeof store.getAiWorkspace === 'function') {
    try { sessions = (store.getAiWorkspace(pid) && store.getAiWorkspace(pid).sessions) || [] } catch { sessions = [] }
  }
  return { project, chapters, notes, refs, sessions }
}

/**
 * 项目地图（目录）。只列元数据，不含正文长段；总长 ≤ maxChars（默认 2000）。
 * 展开规则：当前对象的祖先链 + 自身 + 直属下级全部展开；其余只展开顶层章（顶层 > 15 只列前 15）。
 * 返回 { text, mapVersion, readable, counts }。
 */
export function buildAssistantProjectMap({
  project = {}, chapters = [], notes = [], refs = [],
  object = null, pins = [], maxChars = PROJECT_MAP_MAX_CHARS,
} = {}) {
  const limit = Math.max(500, Math.min(PROJECT_MAP_MAX_CHARS, Math.round(Number(maxChars)) || PROJECT_MAP_MAX_CHARS))
  const nodes = Array.isArray(chapters) ? chapters : []
  const flat = flattenOutline(nodes)
  const nums = numberingOf(nodes)
  const metaOf = node => {
    const chars = countWords(cleanText(node && node.draft))
    return { chars, plan: !!planPlainOf(node) }
  }
  const topCount = flat.filter(x => x && x.depth === 0).length
  const totalSections = flat.length
  const totalChars = flat.reduce((n, x) => n + metaOf(x.node).chars, 0)
  const targetWords = Number(project && project.targetWords) || 0

  const allNotes = (Array.isArray(notes) ? notes : []).filter(n => n && n.id)
  const noteOnly = allNotes.filter(n => noteKindOf(n) === 'note')
  const annotations = []
  const allRefs = (Array.isArray(refs) ? refs : []).filter(r => r && r.status !== 'missing' && String(r.key || r.id || '').trim())

  // 当前对象落点（章节 / 子树 / 选区 → 章节；笔记 → 挂接它的章节）
  let targetChapterId = ''
  let targetHit = null
  if (object && typeof object === 'object') {
    if (['chapter', 'subtree', 'selection'].includes(object.kind)) {
      targetHit = findChapter(nodes, object.targetId)
      if (targetHit) targetChapterId = targetHit.node.id
    } else if (object.kind === 'note') {
      const hit = flat.find(x => Array.isArray(x.node.noteIds) && x.node.noteIds.includes(object.targetId))
      if (hit) { targetHit = findChapter(nodes, hit.node.id); targetChapterId = hit.node.id }
    }
  }
  const expanded = new Set()
  if (targetHit) {
    for (const id of ancestorIds(nodes, targetChapterId)) expanded.add(id)
    expanded.add(targetChapterId)
    for (const id of descendantIds(targetHit.node)) expanded.add(id)
  }

  // 1) 章节结构：目标的祖先链 + 自身 + 直属下级全展开；其余只显示顶层章（顶层 > 15 时只列前 15）
  const treeLines = []
  let hiddenTop = 0
  let hiddenSections = 0
  let topIdx = 0
  for (const item of flat) {
    const node = item.node
    if (!node || !node.id) continue
    const isTop = item.depth === 0
    if (isTop) topIdx += 1
    const inTarget = expanded.has(node.id)
    if (isTop && topIdx > MAP_TOP_CHAPTERS_LIMIT && !inTarget) {
      hiddenTop += 1
      hiddenSections += 1 + descendantIds(node).length
      continue
    }
    if (!isTop && !inTarget) continue
    const num = nums.get(node.id)
    const m = metaOf(node)
    const tag = `〔${fmtNum(m.chars)} 字${m.plan ? '｜有规划' : '｜无规划'}${node.targetWords ? `｜目标 ${fmtNum(node.targetWords)}` : ''}〕`
    treeLines.push(`${'  '.repeat(item.depth)}- ${num ? num.number + ' ' : ''}${cleanLabel(node.title, 80) || '未命名章节'}${tag}`)
  }
  if (hiddenTop > 0) treeLines.push(`- …其余 ${hiddenTop} 章未展开（共 ${fmtNum(hiddenSections)} 节）`)

  // 2) 本轮对象
  const kindLabel = CHAPTER_KIND_LABELS[object && object.kind] || '当前项目'
  let objectLine = `本轮对象：${kindLabel}`
  if (object && (object.title || object.targetId)) objectLine += ` · ${cleanLabel(object.title || object.targetId, 80)}`
  {
    const parts = []
    if (targetHit) {
      const m = metaOf(targetHit.node)
      parts.push(`${fmtNum(m.chars)} 字`, m.plan ? '有规划' : '无规划')
      const linkedIds = new Set((targetHit.node.noteIds || []).map(String))
      const linkedCount = allNotes.filter(n => linkedIds.has(String(n.id))).length
      parts.push(`挂接笔记 ${linkedCount} 条`, `可引文献 ${allRefs.length} 篇`)
    } else if (object && object.kind === 'project') {
      parts.push(`笔记 ${noteOnly.length} 条`, `文献 ${allRefs.length} 篇`)
    }
    if (parts.length) objectLine += `〔${parts.join('｜')}〕`
  }

  // 3) 素材概况
  let linkedNotes = allNotes
  if (targetHit) {
    const linked = new Set((targetHit.node.noteIds || []).map(String))
    const inScope = new Set(linked)
    const scoped = (() => { try { return descendantIds(targetHit.node) } catch { return [] } })()
    for (const it of flat) if (scoped.includes(it.node && it.node.id)) for (const nid of it.node.noteIds || []) inScope.add(String(nid))
    const only = allNotes.filter(n => inScope.has(String(n.id)))
    if (only.length) linkedNotes = only
  }
  const noteTitles = linkedNotes.slice(0, MAP_NOTES_TITLE_LIMIT).map(n => `《${cleanLabel(n.title, 40) || '未命名'}》`)

  // 4) 钉住
  const pinLabels = (Array.isArray(pins) ? pins : []).slice(0, 6).map(p => {
    const label = READABLE_KIND_LABELS[p.sourceType] || p.sourceType || '来源'
    return `${label}《${cleanLabel(p.title || p.sourceId, 40)}》`
  })

  // 5) 可读取清单（只列实际存在的 id）
  const readable = []
  for (const item of flat) {
    const node = item.node
    if (!node || !node.id) continue
    readable.push({ kind: 'chapter', id: String(node.id), label: `章节 · ${cleanLabel(node.title, 40) || node.id}` })
    if (planPlainOf(node)) readable.push({ kind: 'plan', id: String(node.id), label: `规划 · ${cleanLabel(node.title, 40) || node.id}` })
  }
  for (const n of noteOnly) {
    readable.push({ kind: 'note', id: String(n.id), label: `笔记 · ${cleanLabel(n.title, 40) || n.id}` })
  }
  for (const r of allRefs) readable.push({ kind: 'ref', id: String(r.key || r.id), label: `文献 · ${cleanLabel(r.title, 50) || r.key}` })
  const readableLine = `可读取（kind:id）：${readable.map(x => `${x.kind}:${x.id}`).join(' · ') || '（无）'}`

  const head = `《${cleanLabel(project && (project.title || project.name), 80) || '未命名项目'}》｜${topCount} 章 ${totalSections} 节｜正文 ${fmtNum(totalChars)} 字${targetWords ? `｜目标 ${fmtNum(targetWords)} 字` : ''}`
  const lines = [
    '【项目地图】（只是目录，不是证据；不得据此编造 [R#]；要引用请从「本次实际参考」取，或按规则申请读取）',
    head,
    '章节结构：',
    ...treeLines,
    objectLine,
    `素材概况：笔记 ${noteOnly.length} 条｜批注 ${annotations.length} 条｜文献 ${allRefs.length} 篇`,
    `挂接 / 相关笔记（${noteTitles.length}/${linkedNotes.length} 篇）：${noteTitles.join('、') || '（无）'}`,
    `已钉住：${pinLabels.join('、') || '（无）'}`,
  ]
  const tail = [readableLine]

  // 6) 组装并按 2000 字上限裁剪：先压可读取清单（保留去重后的完整可读取数），再裁笔记标题列表
  const join = arr => arr.join('\n')
  let listOverflow = 0
  let mapText = join([...lines, ...tail])
  if (mapText.length > limit) {
    // 可读取清单：按项截断到剩余预算
    const prefix = [...lines, '可读取（kind:id）：'].join('\n')
    const room = Math.max(0, limit - prefix.length - 24)
    let acc = ''
    let kept = 0
    for (const x of readable) {
      const piece = (kept ? ' · ' : '') + `${x.kind}:${x.id}`
      if (acc.length + piece.length > room) { listOverflow = readable.length - kept; break }
      acc += piece
      kept += 1
    }
    tail.splice(0, tail.length, `可读取（kind:id）：${acc}${listOverflow > 0 ? ` · …其余 ${listOverflow} 项（地图已截断）` : ''}`)
    mapText = join([...lines, ...tail])
  }
  if (mapText.length > limit) {
    // 仍超限：裁掉「挂接 / 相关笔记」的标题明细，只留计数
    for (let i = lines.length - 1; i >= 2 && join([...lines, ...tail]).length > limit; i--) {
      if (lines[i].startsWith('挂接 / 相关笔记（')) lines[i] = `挂接 / 相关笔记：${linkedNotes.length} 篇（标题明细因地图长度省略，见可读取清单）`
    }
    mapText = join([...lines, ...tail])
  }
  if (mapText.length > limit) mapText = mapText.slice(0, Math.max(0, limit - 1)) + '…'

  return {
    text: mapText,
    mapVersion: `map_${sha256(mapText).slice(0, 20)}`,
    readable,
    counts: {
      chapters: topCount, sections: totalSections, chars: totalChars, notes: noteOnly.length, annotations: annotations.length,
      refs: allRefs.length, readable: readable.length,
    },
  }
}

/**
 * 多查询扩展（确定性，不调用模型）：① 原句；② 对象标题 + 原句实词；③ 上一句用户消息的实词 + 原句核心词。
 * 只用于 BM25 各自取候选后合并；空问题返回 []。
 */
export function expandQueries(question, object = null, lastUser = '') {
  const q = cleanText(question).trim().slice(0, 2000)
  if (!q) return []
  const out = [q]
  const qTokens = [...retrievalTokens(q).keys()]
  const title = cleanLabel((object && (object.title || object.pathAtTime)) || '', 80)
  const q2 = [title, qTokens.slice(0, 4).join(' ')].map(x => String(x || '').trim()).filter(Boolean).join(' ').trim()
  if (q2 && q2 !== q) out.push(q2)
  const prevTokens = [...retrievalTokens(String(lastUser || '')).keys()].slice(0, 4)
  if (prevTokens.length) {
    const q3 = [...prevTokens, ...qTokens.slice(0, 2)].join(' ').trim()
    if (q3 && !out.includes(q3)) out.push(q3)
  }
  return [...new Set(out)].slice(0, 3)
}

/**
 * 把会话里钉住的参考（{sourceType, sourceId, title, locator}）解析成可送入的片段。
 * 每条裁到 ≤600 字（与检索片段一致）；找不到的跳过（不编造）。返回 { refs, dropped }。
 */
export function resolvePinRefs(pins, data = {}, { maxChars = RETRIEVAL_CHUNK_CHARS } = {}) {
  const list = (Array.isArray(pins) ? pins : []).slice(0, ASSISTANT_PINS_LIMIT)
  const { chapters = [], notes = [], refs = [], sessions = [] } = data || {}
  const flat = flattenOutline(chapters || [])
  const titleMap = buildMaterialTitleMap({ notes, refs, chapters })
  const out = []
  let dropped = 0
  const seen = new Set()
  const cap = Math.max(100, Math.min(600, Math.round(Number(maxChars) || RETRIEVAL_CHUNK_CHARS)))
  for (const pin of list) {
    if (!pin || typeof pin !== 'object') { dropped += 1; continue }
    const type = String(pin.sourceType || '')
    const sourceId = String(pin.sourceId || '').trim()
    if (!READABLE_KINDS.includes(type) || !sourceId) { dropped += 1; continue }
    const key = `${type}|${sourceId}|${pin.locator || ''}`
    if (seen.has(key)) continue
    let title = ''
    let locator = cleanLabel(pin.locator || '', 120)
    let text = ''
    if (type === 'chapter' || type === 'plan') {
      const hit = flat.find(x => x.node && String(x.node.id) === sourceId)
      if (!hit) { dropped += 1; continue }
      const node = hit.node
      title = materialTitleOf(titleMap, type, sourceId, cleanLabel(node.title, 120) || sourceId)
      if (type === 'chapter') {
        text = cleanText(node.draft).trim()
        locator = locator || '正文开头'
      } else {
        text = planPlainOf(node)
        locator = locator || '规划'
      }
    } else if (type === 'note' || type === 'annotation') {
      const note = (Array.isArray(notes) ? notes : []).find(n => n && String(n.id) === sourceId && noteKindOf(n) === type)
      if (!note) { dropped += 1; continue }
      title = materialTitleOf(titleMap, type, sourceId, cleanLabel(note.title, 120) || sourceId)
      text = notePlainText(note).trim()
      locator = locator || '正文开头'
    } else if (type === 'ref') {
      const ref = (Array.isArray(refs) ? refs : []).find(r => r && r.status !== 'missing' && String(r.key || r.id) === sourceId)
      if (!ref) { dropped += 1; continue }
      const prof = refProfile(ref)
      title = materialTitleOf(titleMap, 'ref', sourceId, prof.title)
      text = prof.text
      locator = locator || '题录 / 摘要'
    } else if (type === 'chat') {
      const session = (Array.isArray(sessions) ? sessions : []).find(x => x && String(x.id) === sourceId)
      if (!session) { dropped += 1; continue }
      title = `对话 · ${cleanLabel(session.title || '新对话', 80)}`
      text = (Array.isArray(session.messages) ? session.messages : [])
        .filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
        .map(m => `${m.role === 'user' ? '作者' : '助手'}：${String(m.content).trim()}`).join('\n')
      locator = locator || '对话'
    }
    if (!text.trim()) { dropped += 1; continue }
    seen.add(key)
    const excerpt = text.slice(0, cap)
    out.push({
      sourceType: type, sourceId, title,
      locator: locator || '开头',
      excerpt, chars: excerpt.length,
      sourceChars: text.length, truncated: text.length > excerpt.length,
      ...(type === 'annotation' && detectOcrNoise(excerpt).noisy ? { ocrNoise: true } : {}),
      origin: 'pin',
    })
  }
  return { refs: out, dropped }
}

/**
 * 延伸阅读（Read 协议）：按助手申请读取指定材料。
 * requests: [{ kind, id, locator? }] → { refs（included，with excerpt/chars/locator/truncated/origin:'read'）, dropped }
 * 每种 kind 的读取上限不同（章节 2400 / 规划 1200 / 笔记 / 批注 1200 / 文献 800）；不存在或伪造的 id 丢弃。
 */
export function readAssistantMaterials(requests, data = {}) {
  const list = (Array.isArray(requests) ? requests : []).slice(0, ASSISTANT_READ_MAX_REQUESTS)
  const { chapters = [], notes = [], refs = [] } = data || {}
  const flat = flattenOutline(chapters || [])
  const titleMap = buildMaterialTitleMap({ notes, refs, chapters })
  const out = []
  let dropped = 0
  const seen = new Set()
  for (const req of list) {
    if (!req || typeof req !== 'object') { dropped += 1; continue }
    const kind = String(req.kind || '')
    const id = String(req.id || '').trim()
    if (!READABLE_KINDS.includes(kind) || !id) { dropped += 1; continue }
    const key = `${kind}|${id}|${req.locator || ''}`
    if (seen.has(key)) continue
    const cap = READ_MATERIAL_CHARS[kind] || 1200
    let title = ''
    let locator = cleanLabel(req.locator || '', 120)
    let text = ''
    let sourceChars = 0
    if (kind === 'chapter' || kind === 'plan') {
      const hit = flat.find(x => x.node && String(x.node.id) === id)
      if (!hit) { dropped += 1; continue }
      title = materialTitleOf(titleMap, kind, id, cleanLabel(hit.node.title, 120) || id)
      text = kind === 'chapter' ? cleanText(hit.node.draft).trim() : planPlainOf(hit.node)
      locator = locator || (kind === 'chapter' ? '正文' : '规划')
    } else if (kind === 'note' || kind === 'annotation') {
      const note = (Array.isArray(notes) ? notes : []).find(n => n && String(n.id) === id && noteKindOf(n) === kind)
      if (!note) { dropped += 1; continue }
      title = materialTitleOf(titleMap, kind, id, cleanLabel(note.title, 120) || id)
      text = notePlainText(note).trim()
      locator = locator || '正文'
    } else if (kind === 'ref') {
      const ref = (Array.isArray(refs) ? refs : []).find(r => r && r.status !== 'missing' && String(r.key || r.id) === id)
      if (!ref) { dropped += 1; continue }
      const prof = refProfile(ref)
      title = materialTitleOf(titleMap, 'ref', id, prof.title)
      text = prof.text
      locator = locator || '题录 / 摘要'
    }
    if (!text.trim()) { dropped += 1; continue }
    seen.add(key)
    const raw = text.slice(0, cap)
    sourceChars = text.length
    out.push({
      sourceType: kind, sourceId: id, title, locator: locator || '开头',
      excerpt: raw, chars: raw.length, sourceChars,
      truncated: text.length > raw.length,
      ...(kind === 'annotation' && detectOcrNoise(raw).noisy ? { ocrNoise: true } : {}),
      origin: 'read',
    })
  }
  return { refs: out, dropped }
}