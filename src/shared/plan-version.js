import { vdiffAlignRows } from './version-diff.js'

/* 提纲版本（独立版本线）的共享纯函数：服务端 plan-versions.js 与客户端提纲版本界面共用。
 * 约束：不碰 Node / DOM；仅依赖同目录纯函数（拼接进客户端闭包时可直接调用 vdiffAlignRows）。 */

/** 提纲快照里一节记录包含的字段（不含章节树结构、正文、批注）。 */
const PLAN_SNAPSHOT_KEYS = ['plan', 'planDoc', 'gist', 'noteIds', 'noteGaps']

/** 受保护对象类型（素材引用块 + 文献夹注 / 交叉引用 / 图片 / 表格 / 公式等）。 */
const PLAN_PROTECTED_TYPES = ['note_ref', 'anno_ref', 'chat_ref', 'citation', 'xref', 'comment_ref', 'image', 'figure', 'table', 'math_inline', 'math_block']

const planHasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

/** 稳定序列化：对象键按字典序排列，便于比较与内容哈希。 */
export function planStableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value)
  if (Array.isArray(value)) return '[' + value.map(planStableStringify).join(',') + ']'
  const keys = Object.keys(value).filter(k => value[k] !== undefined).sort()
  return '{' + keys.map(k => JSON.stringify(k) + ':' + planStableStringify(value[k])).join(',') + '}'
}

/** 规划稿 doc 是否含有实际内容（非空白文字或任一原子节点）。 */
function planDocHasContent(doc) {
  let found = false
  const walk = n => {
    if (found || !n || typeof n !== 'object') return
    if (n.type === 'text') { if (String(n.text || '').trim()) found = true; return }
    if (PLAN_PROTECTED_TYPES.includes(n.type)) { found = true; return }
    if (Array.isArray(n.content)) n.content.forEach(walk)
  }
  if (doc && Array.isArray(doc.content)) doc.content.forEach(walk)
  return found
}

/** 从章节节点取出提纲内容记录；空白节返回 null（不进快照映射）。 */
export function planEntryFromNode(node) {
  if (!node || typeof node !== 'object') return null
  const out = {}
  const gist = typeof node.gist === 'string' ? node.gist.slice(0, 600) : ''
  if (gist.trim()) out.gist = gist
  const plan = typeof node.plan === 'string' ? node.plan.slice(0, 50000) : ''
  if (plan.trim()) out.plan = plan
  if (node.planDoc && typeof node.planDoc === 'object' && node.planDoc.type === 'doc' && planDocHasContent(node.planDoc)) out.planDoc = node.planDoc
  const noteIds = Array.isArray(node.noteIds) ? node.noteIds.filter(x => typeof x === 'string') : []
  if (noteIds.length) out.noteIds = noteIds
  if (node.noteGaps && typeof node.noteGaps === 'object' && !Array.isArray(node.noteGaps) && Object.keys(node.noteGaps).length) out.noteGaps = node.noteGaps
  return Object.keys(out).length ? out : null
}

/** 章节树 → 「章节 id → 该节提纲内容」的映射；空白节不出现。 */
export function planEntriesFromChapters(nodes) {
  const out = {}
  const walk = list => {
    for (const n of Array.isArray(list) ? list : []) {
      if (!n || typeof n !== 'object') continue
      if (typeof n.id === 'string' && n.id) {
        const entry = planEntryFromNode(n)
        if (entry) out[n.id] = entry
      }
      if (Array.isArray(n.children)) walk(n.children)
    }
  }
  walk(nodes)
  return out
}

/** 由节点对象直接取记录（保留字段，供快照恢复时写回）。 */
function planEntrySignature(entry) {
  if (!entry) return ''
  const out = {}
  for (const k of PLAN_SNAPSHOT_KEYS) if (planHasOwn(entry, k) && entry[k] !== undefined && entry[k] !== null) out[k] = entry[k]
  return planStableStringify(out)
}

export function planEntryEqual(a, b) {
  return planEntrySignature(a) === planEntrySignature(b)
}

/** 两份提纲映射（章节 id → 记录）是否一致。 */
export function planEntriesEqual(a, b) {
  const ka = Object.keys(a || {}).filter(k => a[k] && !planEntryIsEmpty(a[k])).sort()
  const kb = Object.keys(b || {}).filter(k => b[k] && !planEntryIsEmpty(b[k])).sort()
  if (ka.length !== kb.length) return false
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] !== kb[i]) return false
    if (!planEntryEqual(a[ka[i]], b[kb[i]])) return false
  }
  return true
}

function planEntryIsEmpty(entry) {
  if (!entry || typeof entry !== 'object') return true
  const gist = typeof entry.gist === 'string' ? entry.gist : ''
  const plan = typeof entry.plan === 'string' ? entry.plan : ''
  if (gist.trim() || plan.trim()) return false
  if (entry.planDoc && typeof entry.planDoc === 'object' && planDocHasContent(entry.planDoc)) return false
  if (Array.isArray(entry.noteIds) && entry.noteIds.length) return false
  if (entry.noteGaps && typeof entry.noteGaps === 'object' && Object.keys(entry.noteGaps).length) return false
  return true
}

/** 统计一份记录中的素材引用块数量（note_ref / anno_ref / chat_ref 出现次数；无 planDoc 时回退 noteIds 条数）。 */
function planEntryMaterialCount(entry) {
  if (!entry || typeof entry !== 'object') return 0
  if (entry.planDoc && typeof entry.planDoc === 'object') {
    let n = 0
    const walk = x => {
      if (!x || typeof x !== 'object') return
      if (x.type === 'note_ref' || x.type === 'anno_ref' || x.type === 'chat_ref') n++
      if (Array.isArray(x.content)) x.content.forEach(walk)
    }
    walk(entry.planDoc)
    if (n > 0) return n
  }
  return Array.isArray(entry.noteIds) ? entry.noteIds.length : 0
}

/** 统计快照映射里的节数与素材引用块数。 */
export function planEntriesSummary(entries) {
  let sectionCount = 0
  let materialCount = 0
  for (const id of Object.keys(entries || {})) {
    const e = entries[id]
    if (planEntryIsEmpty(e)) continue
    sectionCount++
    materialCount += planEntryMaterialCount(e)
  }
  return { sectionCount, materialCount }
}

/** 收集规划稿里的受保护原子（按文档顺序），每项带类型、显示标签与身份键。 */
export function planDocAtoms(doc) {
  const out = []
  const walk = x => {
    if (!x || typeof x !== 'object') return
    if (PLAN_PROTECTED_TYPES.includes(x.type)) {
      const a = x.attrs && typeof x.attrs === 'object' ? x.attrs : {}
      let label = ''
      if (x.type === 'note_ref' || x.type === 'anno_ref' || x.type === 'chat_ref') label = String(a.label || a.noteId || a.chatId || '')
      else if (x.type === 'citation') label = String(a.text || a.keys || a.key || '')
      else if (x.type === 'xref') label = String(a.text || a.targetId || '')
      else if (x.type === 'math_inline' || x.type === 'math_block') label = String(a.tex || '')
      else if (x.type === 'figure') label = String(a.caption || a.label || '')
      else if (x.type === 'comment_ref') label = String(a.id || '')
      out.push({ type: x.type, key: x.type + '|' + planStableStringify(a), label: label.slice(0, 80) })
      return
    }
    if (Array.isArray(x.content)) x.content.forEach(walk)
  }
  if (doc && Array.isArray(doc.content)) doc.content.forEach(walk)
  return out
}

/** 规划稿的块级纯文本行（原子节点不计入文字，单独由 planDocAtoms 统计与展示）。 */
function planDocTextLines(doc) {
  const lines = []
  const nodeText = n => {
    if (!n || typeof n !== 'object') return ''
    if (n.type === 'text') return String(n.text || '')
    if (PLAN_PROTECTED_TYPES.includes(n.type)) return '　'
    if (Array.isArray(n.content)) return n.content.map(nodeText).join('')
    return ''
  }
  if (doc && Array.isArray(doc.content)) {
    for (const block of doc.content) {
      if (!block || typeof block !== 'object') continue
      if (block.type === 'table' || block.type === 'table_row') { lines.push(nodeText(block).trim()); continue }
      lines.push(nodeText(block).trim())
    }
  }
  return lines
}

/** 单节提纲对比：文字按段落 / 词级 diff，素材等受保护原子单独汇总（保留 / 节内移动 / 新增 / 缺失）。 */
export function planVersionChapterDiff(oldEntry, newEntry) {
  const o = oldEntry || null
  const n = newEntry || null
  if (!o && !n) return null
  if (!o) return { status: 'added', rows: [], atoms: { kept: 0, moved: 0, added: planDocAtoms(n.planDoc).length, removed: 0, addedLabels: planDocAtoms(n.planDoc).map(a => a.label), removedLabels: [] } }
  if (!n) return { status: 'removed', rows: [], atoms: { kept: 0, moved: 0, added: 0, removed: planDocAtoms(o.planDoc).length, addedLabels: [], removedLabels: planDocAtoms(o.planDoc).map(a => a.label) } }
  if (planEntryEqual(o, n)) return { status: 'same', rows: [], atoms: { kept: 0, moved: 0, added: 0, removed: 0, addedLabels: [], removedLabels: [] } }
  const oldText = planDocTextLines(o.planDoc).join('\n\n')
  const newText = planDocTextLines(n.planDoc).join('\n\n')
  // 旧数据只有纯文本 plan、没有 planDoc 时也能比文字
  const aText = oldText || String(o.plan || o.gist || '')
  const bText = newText || String(n.plan || n.gist || '')
  const rows = (typeof vdiffAlignRows === 'function') ? vdiffAlignRows(aText, bText, { unit: 'paragraph', inline: true }) : []
  const oldAtoms = planDocAtoms(o.planDoc)
  const newAtoms = planDocAtoms(n.planDoc)
  const oldKeys = oldAtoms.map(a => a.key)
  const newKeys = newAtoms.map(a => a.key)
  const oldCount = new Map()
  for (const k of oldKeys) oldCount.set(k, (oldCount.get(k) || 0) + 1)
  const newCount = new Map()
  for (const k of newKeys) newCount.set(k, (newCount.get(k) || 0) + 1)
  let kept = 0, added = 0, removed = 0
  const addedLabels = [], removedLabels = []
  for (const [k, c] of newCount) {
    const oc = oldCount.get(k) || 0
    kept += Math.min(oc, c)
    if (c > oc) { added += c - oc; for (const a of newAtoms) if (a.key === k && addedLabels.length < 20) { if (!addedLabels.includes(a.label || a.type)) addedLabels.push(a.label || a.type); break } }
  }
  for (const [k, c] of oldCount) {
    const nc = newCount.get(k) || 0
    if (c > nc) { removed += c - nc; for (const a of oldAtoms) if (a.key === k && removedLabels.length < 20) { if (!removedLabels.includes(a.label || a.type)) removedLabels.push(a.label || a.type); break } }
  }
  // 节内移动：同一原子（按身份键）在文档中的顺序位置发生变化
  const oldFirstPos = new Map()
  oldKeys.forEach((k, i) => { if (!oldFirstPos.has(k)) oldFirstPos.set(k, i) })
  const newFirstPos = new Map()
  newKeys.forEach((k, i) => { if (!newFirstPos.has(k)) newFirstPos.set(k, i) })
  let moved = 0
  for (const k of newFirstPos.keys()) if (oldFirstPos.has(k) && oldFirstPos.get(k) !== newFirstPos.get(k)) moved++
  const atoms = { kept, moved, added, removed, addedLabels, removedLabels }
  const metaChanged = planStableStringify(o.noteIds || []) !== planStableStringify(n.noteIds || []) || planStableStringify(o.noteGaps || {}) !== planStableStringify(n.noteGaps || {})
  const textChanged = aText !== bText
  const status = (!textChanged && added === 0 && removed === 0 && moved === 0 && !metaChanged) ? 'same' : 'changed'
  return { status, rows, atoms, textChanged, metaChanged }
}

/** 整份提纲对比：按章节 id 合并两个映射，返回每节差异列表（只包含有变化或只有一侧存在的节）。 */
export function planVersionDiff(oldEntries, newEntries, orderIds) {
  const a = oldEntries || {}
  const b = newEntries || {}
  const ids = Array.isArray(orderIds) && orderIds.length ? orderIds.slice() : []
  const seen = new Set(ids)
  for (const k of Object.keys(a)) if (!seen.has(k)) { ids.push(k); seen.add(k) }
  for (const k of Object.keys(b)) if (!seen.has(k)) { ids.push(k); seen.add(k) }
  const out = []
  for (const id of ids) {
    const diff = planVersionChapterDiff(a[id] || null, b[id] || null)
    if (diff && diff.status !== 'same') out.push({ chapterId: id, ...diff })
  }
  return out
}

