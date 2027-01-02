import { createHash } from 'node:crypto'
import { HttpError } from './http.js'
import { findChapter } from './outline.js'
import { runAiText } from './ai-run.js'
import { createPlanVersionOrThrow, planRevisionOf } from './plan-versions.js'
import { planStableStringify, planDocAtoms } from './shared/plan-version.js'
import { markdownToRichDoc, richDocToPlainText } from './shared/rich-text.js'

const REWRITE_ACTIONS = {
  logic: '理清逻辑：理顺要点之间的因果与顺序，让论证更连贯',
  compress: '压缩：删去重复与空话，保留关键信息与要点',
  expand: '扩写：在保持原意的前提下补充必要的解释与过渡',
  polish: '润色：让表达更准确、顺畅、专业，不改变原意',
  transition: '补充过渡：补上句子之间或要点之间的衔接',
  custom: '按要求改写',
}

export function planDocOf(node) {
  if (node.planDoc && typeof node.planDoc === 'object' && Array.isArray(node.planDoc.content)) return node.planDoc
  const text = String(node.plan || node.gist || '')
  return text.trim() ? markdownToRichDoc(text) : { type: 'doc', content: [] }
}

export function isAtomic(n) {
  return !!(n && typeof n === 'object' && n.type !== 'text' && n.type !== 'paragraph' && n.type !== 'doc')
}

/** 段落节点 → 占位模板（⟦N⟧ 代表受保护 / 非文字原子）与原始原子列表。 */
function paragraphTemplate(block) {
  const atoms = []
  let template = ''
  const walk = n => {
    if (!n || typeof n !== 'object') return
    if (n.type === 'text') { template += String(n.text || ''); return }
    if (Array.isArray(n.content)) { n.content.forEach(walk); return }
    if (isAtomic(n)) {
      atoms.push(n)
      template += `⟦${atoms.length}⟧`
    }
  }
  if (Array.isArray(block && block.content)) block.content.forEach(walk)
  return { template, atoms }
}

function atomsKeys(block) {
  const { template, atoms } = paragraphTemplate(block)
  return { template, keys: atoms.map(a => a.type + '|' + planStableStringify(a.attrs || {})) }
}

function targetHashOf(block) {
  const { keys } = atomsKeys(block)
  return createHash('sha256').update(JSON.stringify(keys)).digest('hex')
}

function displayTemplate(template, block) {
  const atoms = paragraphTemplate(block).atoms
  return template.replace(/⟦(\d+)⟧/g, (m, n) => {
    const a = atoms[Number(n) - 1]
    if (!a) return m
    const attrs = a.attrs || {}
    const label = String(attrs.label || attrs.text || attrs.noteId || attrs.chatId || a.type || '').slice(0, 24)
    return `〔素材 ${n}${label ? '：' + label : ''}〕`
  })
}

/** 校验并重建建议模板：占位编号必须与原子数量一致、顺序不变，文字不得为空。 */
function rebuildParagraph(block, suggestion) {
  const { atoms } = paragraphTemplate(block)
  const raw = String(suggestion == null ? '' : suggestion)
  const tokenRe = /⟦\s*(\d+)\s*⟧/g
  const seen = []
  let m
  while ((m = tokenRe.exec(raw))) seen.push(Number(m[1]))
  if (seen.length !== atoms.length || seen.some((v, i) => v !== i + 1)) {
    const err = new HttpError(400, '建议结果缺少或改动了素材块占位，请恢复占位后再应用')
    err.code = 'PLAN_AI_ATOM_MISMATCH'
    throw err
  }
  const plain = raw.replace(tokenRe, '').trim()
  if (!plain) throw new HttpError(400, '建议内容为空，不能替换当前段落')
  const content = []
  let last = 0
  tokenRe.lastIndex = 0
  const pushText = t => { if (t) content.push({ type: 'text', text: t }) }
  while ((m = tokenRe.exec(raw))) {
    pushText(raw.slice(last, m.index))
    content.push(atoms[Number(m[1]) - 1])
    last = m.index + m[0].length
  }
  pushText(raw.slice(last))
  return { ...block, content }
}

function parseModelJson(raw) {
  let text = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim()
  const a = text.indexOf('{')
  const b = text.lastIndexOf('}')
  if (a >= 0 && b > a) text = text.slice(a, b + 1)
  try {
    const obj = JSON.parse(text)
    if (obj && typeof obj.text === 'string') return obj.text
  } catch { /* fallthrough */ }
  const err = new Error('模型返回的不是可用的改写结果，请重试')
  err.code = 'PLAN_AI_BAD_OUTPUT'
  throw err
}

function isBlankNode(node) {
  const doc = planDocOf(node)
  if (planDocAtoms(doc).length) return false
  if (String(node.plan || '').trim()) return false
  if (String(node.gist || '').trim()) return false
  try { return !richDocToPlainText(doc).trim() } catch { return true }
}

/** 段落改写生成（只读，不写回）。 */
export async function runPlanRewrite({ store, ctx, project, id, cid, body, getAppAiPrefs }) {
  const chapters = store.getOutline(id)
  const found = findChapter(chapters, cid)
  if (!found) throw new HttpError(404, '章节不存在')
  const doc = planDocOf(found.node)
  const blockIndex = Number(body && body.blockIndex)
  const blocks = Array.isArray(doc.content) ? doc.content : []
  const block = blocks[blockIndex]
  if (!Number.isInteger(blockIndex) || blockIndex < 0 || !block || block.type !== 'paragraph') {
    throw new HttpError(400, '请选择单个文字段落再改写')
  }
  const { template, atoms } = paragraphTemplate(block)
  if (!template.replace(/⟦\d+⟧/g, '').trim()) throw new HttpError(400, '所选段落没有可改写的文字')
  const action = String((body && body.action) || 'logic')
  const instruction = String((body && body.requirement) || '').trim().slice(0, 1000)
  const actionText = REWRITE_ACTIONS[action] || REWRITE_ACTIONS.logic
  const system = [
    '你是学术写作提纲的段落改写助手。只改写用户给出的这一段规划文字，不改章节结构、不改素材挂载。',
    '段落中的 ⟦1⟧ ⟦2⟧ 等标记代表受保护的素材块 / 文献夹注 / 交叉引用等原子，必须原样保留、数量与顺序完全不变，不得增删或改动编号。',
    '只输出 JSON，不要代码块标记：{"text":"改写后的段落（保留 ⟦N⟧ 占位）"}。',
    '不要新增素材链接、不要编造引用、不要输出解释；改写语言服从原文语言。',
  ].join('\n')
  const prompt = [
    `【章节】${found.node.title || ''}`,
    instruction ? `【要求】${actionText}。补充要求：${instruction}` : `【要求】${actionText}`,
    `【原文】\n${displayTemplate(template, block)}`,
    `【输出】只输出 JSON，text 中必须保留全部 ⟦N⟧ 占位：${atoms.length ? `共 ${atoms.length} 个` : '本段没有占位'}。`,
  ].join('\n\n')
  const raw = await runAiText({ ctx, project, system, prompt, body, getAppAiPrefs })
  const suggestionTemplate = String(parseModelJson(raw) || '').trim()
  const rebuilt = rebuildParagraph(block, suggestionTemplate)
  return {
    chapterId: cid,
    chapterTitle: found.node.title || '',
    blockIndex,
    action,
    requirement: instruction,
    originalTemplate: template,
    originalText: richDocToPlainText({ type: 'doc', content: [block] }),
    suggestionTemplate: suggestionTemplate.slice(0, 8000),
    suggestionText: richDocToPlainText({ type: 'doc', content: [rebuilt] }),
    protectedCount: atoms.length,
    targetHash: targetHashOf(block),
    planRevision: planRevisionOf(project),
    model: String((body && body.model) || ''),
  }
}

/** 段落改写采用：校验一致性 → 应用前自动快照 → 仅替换该段文字 → 记录「段落改写·节名」版本。 */
export async function applyPlanRewrite({ store, id, cid, body }) {
  const project = store.getProject(id)
  if (projectIsArchivedProject(project)) throw new HttpError(403, '项目已归档，只能查看')
  const chapters = store.getOutline(id)
  const found = findChapter(chapters, cid)
  if (!found) throw new HttpError(404, '章节不存在')
  const expectedPlanRevision = Number(body && body.expectedPlanRevision)
  if (Number.isFinite(expectedPlanRevision) && expectedPlanRevision !== planRevisionOf(project)) {
    const err = new HttpError(409, '提纲已发生变化，改写结果已过期，请重新生成')
    err.code = 'PLAN_AI_STALE'
    throw err
  }
  const doc = planDocOf(found.node)
  const blockIndex = Number(body && body.blockIndex)
  const blocks = Array.isArray(doc.content) ? doc.content : []
  const block = blocks[blockIndex]
  if (!Number.isInteger(blockIndex) || blockIndex < 0 || !block || block.type !== 'paragraph') {
    throw new HttpError(400, '目标段落已不存在或已变化，请重新生成')
  }
  if (String((body && body.targetHash) || '') !== targetHashOf(block)) {
    const err = new HttpError(409, '当前段落已发生变化，结果已过期，请重新生成')
    err.code = 'PLAN_AI_STALE'
    throw err
  }
  const nextBlock = rebuildParagraph(block, body && body.suggestion)
  if (JSON.stringify(nextBlock) === JSON.stringify(block)) {
    return {
      chapters, revision: Number(project.outlineRevision) || 0, planRevision: planRevisionOf(project),
      blockIndex, unchanged: true, version: null, beforeVersionId: null,
    }
  }
  const before = createPlanVersionOrThrow(store, id, { reason: 'before-ai-apply' }, '未能保存应用前提纲版本，已取消写入')
  const nextDoc = { ...doc, content: blocks.map((b, i) => i === blockIndex ? nextBlock : b) }
  const nextNode = { ...found.node, planDoc: nextDoc, plan: richDocToPlainText(nextDoc).slice(0, 50000), gist: '' }
  const nextChapters = replaceNode(chapters, cid, nextNode)
  store.saveOutline(id, nextChapters)
  project.outlineRevision = (Number(project.outlineRevision) || 0) + 1
  project.planRevision = planRevisionOf(project) + 1
  store.saveProject(project)
  const version = createPlanVersionOrThrow(store, id, {
    reason: 'ai-apply', label: `段落改写·${found.node.title || '未命名节'}`,
  }, '改写已写入，但提纲版本记录失败')
  return {
    chapters: store.getOutline(id),
    revision: project.outlineRevision,
    planRevision: planRevisionOf(project),
    blockIndex,
    unchanged: false,
    version,
    beforeVersionId: before.id,
  }
}

export function projectIsArchivedProject(project) {
  return !!(project && project.archived)
}

export function replaceNode(nodes, id, nextNode) {
  return (Array.isArray(nodes) ? nodes : []).map(n => {
    if (!n || typeof n !== 'object') return n
    if (n.id === id) return nextNode
    if (Array.isArray(n.children) && n.children.length) return { ...n, children: replaceNode(n.children, id, nextNode) }
    return n
  })
}

/** 空白节「按笔记起草」生成（只读）。 */
export async function runPlanDraft({ store, ctx, project, id, cid, body, getAppAiPrefs }) {
  const chapters = store.getOutline(id)
  const found = findChapter(chapters, cid)
  if (!found) throw new HttpError(404, '章节不存在')
  if (!isBlankNode(found.node)) throw new HttpError(400, '当前节已有规划内容，不能使用按笔记起草')
  const allNotes = store.getNotes(id)
  const byId = new Map(allNotes.map(n => [n.id, n]))
  const mounted = (Array.isArray(found.node.noteIds) ? found.node.noteIds : []).map(nid => byId.get(nid)).filter(Boolean)
  if (!mounted.length) throw new HttpError(400, '当前节还没有挂接笔记，请先从右栏素材池挂接或拖入笔记')
  let budget = 12000
  const blocks = []
  for (const n of mounted) {
    const text = String(n.content || '').replace(/\s+/g, ' ').trim()
    const excerpt = text.slice(0, Math.max(0, Math.min(1800, budget)))
    budget -= excerpt.length
    blocks.push(`- ${n.title || '未命名笔记'}：${excerpt}`)
  }
  const system = [
    '你是学术写作提纲的起草助手。只根据用户给出的已挂笔记，为这一节起草一份纯文字提纲建议。',
    '不要生成素材链接、引用标记或伪造的附件；不要改动其它章节；直接输出提纲文字（可分行或用短列表），不要 JSON、不要解释。',
    '语言服从项目写作语言。',
  ].join('\n')
  const prompt = [
    `【项目】${project && project.name ? project.name : ''}`,
    `【章节】${found.node.title || ''}`,
    `【已挂笔记】\n${blocks.join('\n')}`,
    '【输出】直接输出本节提纲建议文字。',
  ].join('\n\n')
  const raw = await runAiText({ ctx, project, system, prompt, body, getAppAiPrefs })
  let text = String(raw || '').trim().replace(/^```(?:markdown|md)?\s*/i, '').replace(/```$/i, '').trim()
  if (!text) throw new Error('模型没有返回可用的提纲建议，请重试')
  if (text.length > 20000) text = text.slice(0, 20000)
  return {
    chapterId: cid,
    chapterTitle: found.node.title || '',
    text,
    wordCount: text.replace(/\s+/g, '').length,
    notesCount: mounted.length,
    planRevision: planRevisionOf(project),
    model: String((body && body.model) || ''),
  }
}

/** 空白节起草采用：校验仍为空白 → 应用前快照 → 写入纯文字规划 → 记录「按笔记起草·节名」版本。 */
export async function applyPlanDraft({ store, id, cid, body }) {
  const project = store.getProject(id)
  if (projectIsArchivedProject(project)) throw new HttpError(403, '项目已归档，只能查看')
  const chapters = store.getOutline(id)
  const found = findChapter(chapters, cid)
  if (!found) throw new HttpError(404, '章节不存在')
  const expectedPlanRevision = Number(body && body.expectedPlanRevision)
  if (Number.isFinite(expectedPlanRevision) && expectedPlanRevision !== planRevisionOf(project)) {
    const err = new HttpError(409, '提纲已发生变化，起草结果已过期，请重新生成')
    err.code = 'PLAN_AI_STALE'
    throw err
  }
  if (!isBlankNode(found.node)) {
    const err = new HttpError(409, '当前节已有规划内容，起草结果已过期，请重新生成')
    err.code = 'PLAN_AI_STALE'
    throw err
  }
  const text = String((body && body.text) || '').trim()
  if (!text) throw new HttpError(400, '提纲建议为空，不能写入')
  if (text.length > 20000) throw new HttpError(400, '提纲建议过长，不能写入')
  let doc
  try { doc = markdownToRichDoc(text) } catch { throw new HttpError(400, '提纲建议无法解析为规划稿') }
  if (planDocAtoms(doc).length) {
    const err = new HttpError(400, '按笔记起草只能写入纯文字规划，不能包含素材引用节点')
    err.code = 'PLAN_AI_ATOM_MISMATCH'
    throw err
  }
  const before = createPlanVersionOrThrow(store, id, { reason: 'before-ai-apply' }, '未能保存应用前提纲版本，已取消写入')
  const nextNode = {
    ...found.node,
    planDoc: doc,
    plan: richDocToPlainText(doc).slice(0, 50000),
    gist: '',
    noteIds: Array.isArray(found.node.noteIds) ? found.node.noteIds : [],
  }
  store.saveOutline(id, replaceNode(chapters, cid, nextNode))
  project.outlineRevision = (Number(project.outlineRevision) || 0) + 1
  project.planRevision = planRevisionOf(project) + 1
  store.saveProject(project)
  const version = createPlanVersionOrThrow(store, id, {
    reason: 'ai-apply', label: `按笔记起草·${found.node.title || '未命名节'}`,
  }, '起草已写入，但提纲版本记录失败')
  return {
    chapters: store.getOutline(id),
    revision: project.outlineRevision,
    planRevision: planRevisionOf(project),
    unchanged: false,
    version,
    beforeVersionId: before.id,
  }
}
