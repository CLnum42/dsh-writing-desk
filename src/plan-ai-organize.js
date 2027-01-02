import { HttpError } from './http.js'
import { findChapter } from './outline.js'
import { runAiText } from './ai-run.js'
import { createPlanVersionOrThrow, planRevisionOf } from './plan-versions.js'
import { planStableStringify, planDocAtoms } from './shared/plan-version.js'
import { richDocToPlainText } from './shared/rich-text.js'
import { planDocOf, replaceNode, projectIsArchivedProject } from './plan-ai.js'
import {
  tokenizeDoc, tokenDisplay, displayTemplate, sourceForModel, sourceDisplay, buildCandidate, diffCandidate,
  parseJsonObject, sourceHashOf, allChapters, collectCrossSuggestions,
} from './plan-ai-sandbox.js'

/* ── ② AI 提纲 · 节内整理沙盘（只读生成 + 整份采用；受保护对象守恒校验与换位统计在 plan-ai-sandbox.js） ── */

const MAX_REQUIREMENT = 1000

function emptyResult(fields, extra) {
  return {
    chapterId: fields.cid, chapterTitle: fields.title, requirement: fields.requirement,
    planRevision: fields.planRevision, sourceHash: fields.sourceHash,
    valid: false, invalidReasons: extra.reasons, currentBlocks: fields.currentBlocks,
    candidateBlocks: [], candidate: null,
    stats: { rewritten: 0, added: 0, removed: 0, merged: 0, movedBlocks: 0, movedAtoms: [], materialsKept: 0, blockCount: 0 },
    crossSuggestions: [], model: fields.model,
  }
}

/** 节内整理沙盘生成（只读）：返回对照块、变化标记、守恒校验结果与跨节建议卡片。 */
export async function runPlanOrganize({ store, ctx, project, id, cid, body, getAppAiPrefs }) {
  const chapters = store.getOutline(id)
  const found = findChapter(chapters, cid)
  if (!found) throw new HttpError(404, '章节不存在')
  const node = found.node
  const doc = planDocOf(node)
  if (!Array.isArray(doc.content) || !doc.content.length || (!richDocToPlainText(doc).trim() && !planDocAtoms(doc).length)) {
    throw new HttpError(400, '当前节还没有规划内容，不能做节内整理')
  }
  const requirement = String((body && body.requirement) || '').trim().slice(0, MAX_REQUIREMENT)
  const { tokens, count, source } = tokenizeDoc(doc)
  const fields = {
    cid, title: node.title || '', requirement,
    planRevision: planRevisionOf(project), sourceHash: sourceHashOf(doc, node),
    currentBlocks: source.map(it => sourceDisplay(it, tokens)),
    model: String((body && body.model) || ''),
  }
  const others = allChapters(chapters).filter(c => c.id !== cid)
  const modelSource = source.map(it => sourceForModel(it, tokens))
  const tokenLines = []
  for (let i = 1; i <= count; i++) tokenLines.push(`- ⟦${i}⟧ ${tokens.get(i).node.type}：${tokenDisplay(i, tokens.get(i))}`)
  const system = [
    '你是学术写作提纲的节内整理助手。只能在当前节内部重排要点、合并或拆分段落、改写文字、移动素材块位置。',
    '不能跨节移动素材，不能新增、删除、复制或改写任何受保护对象（⟦N⟧ 占位），不能改动其它章节与章节结构。',
    '文字中的 ⟦1⟧ ⟦2⟧ 等标记代表受保护对象，输出时必须原样保留编号；每个编号在整个 blocks 中必须恰好出现一次，顺序与所在段落可以调整。',
    '输出完整的备选规划稿，只输出 JSON，不要代码块标记：',
    '{"blocks":[{"type":"paragraph","text":"..."},{"type":"heading","level":2,"text":"..."},{"type":"bullet_list","items":["..."]},{"type":"ordered_list","items":["..."]},{"type":"blockquote","text":"..."},{"type":"atom","token":1}],"crossSectionSuggestions":[{"token":1,"targetChapterId":"章节id","reason":"..."}]}',
    '整块受保护对象只能用 {"type":"atom","token":N} 单独成块；正文里的素材块用 ⟦N⟧ 写在文字中。不要编造编号、链接或引用；语言服从原文；没有跨节建议时 crossSectionSuggestions 为空数组。',
  ].join('\n')
  const prompt = [
    `【项目】${project && project.name ? project.name : ''}`,
    `【章节】${node.title || ''}`,
    requirement ? `【要求】${requirement}` : '【要求】在不改变章节结构的前提下，按更清晰的论证顺序整理本节要点、段落与素材块位置。',
    `【本节规划稿】\n${JSON.stringify(modelSource)}`,
    `【受保护对象】\n${tokenLines.length ? tokenLines.join('\n') : '本节没有受保护对象'}`,
    `【其它章节】（仅用于跨节建议，不可改写）\n${others.length ? others.map(c => `- id=${c.id} 《${c.title || ''}》`).join('\n') : '无'}`,
    `【输出】只输出 JSON，blocks 数组必须完整保留全部 ${count} 个 ⟦N⟧ 占位（每个恰好出现一次）。`,
  ].join('\n\n')
  const raw = await runAiText({ ctx, project, system, prompt, body, getAppAiPrefs })
  const obj = parseJsonObject(raw)
  if (!obj) return emptyResult(fields, { reasons: [{ code: 'badFormat' }] })
  const built = buildCandidate(tokens, count, obj.blocks)
  if (!built.valid) return emptyResult(fields, { reasons: built.reasons })
  const diff = diffCandidate(source, tokens, built.blocks)
  const candidateBlocks = built.blocks.map((raw, i) => {
    const d = raw.type === 'atom'
      ? { type: 'atom', text: tokenDisplay(raw.token, tokens.get(raw.token)) }
      : raw.type === 'heading' ? { type: 'heading', level: raw.level, text: displayTemplate(raw.text, tokens) }
        : (raw.type === 'bullet_list' || raw.type === 'ordered_list')
          ? { type: raw.type, text: raw.items.map((t, k) => (raw.type === 'ordered_list' ? `${k + 1}. ` : '• ') + displayTemplate(t, tokens)).join('\n') }
          : { type: raw.type, text: displayTemplate(raw.text, tokens) }
    return { ...d, status: diff.statuses[i] }
  })
  return {
    chapterId: cid,
    chapterTitle: node.title || '',
    requirement,
    planRevision: planRevisionOf(project),
    sourceHash: fields.sourceHash,
    valid: true,
    invalidReasons: [],
    currentBlocks: fields.currentBlocks,
    candidateBlocks,
    candidate: { blocks: built.blocks },
    stats: diff.stats,
    crossSuggestions: collectCrossSuggestions(obj, tokens, others, cid),
    model: fields.model,
  }
}

/** 整份采用节内整理：校验过期 / 守恒 → 应用前快照 → 替换当前节规划稿 → 记录「节内整理·节名」版本。 */
export async function applyPlanOrganize({ store, id, cid, body }) {
  const project = store.getProject(id)
  if (projectIsArchivedProject(project)) throw new HttpError(403, '项目已归档，只能查看')
  const chapters = store.getOutline(id)
  const found = findChapter(chapters, cid)
  if (!found) throw new HttpError(404, '章节不存在')
  const expectedPlanRevision = Number(body && body.expectedPlanRevision)
  if (Number.isFinite(expectedPlanRevision) && expectedPlanRevision !== planRevisionOf(project)) {
    const err = new HttpError(409, '当前节提纲已发生变化，整理结果已过期，请重新生成')
    err.code = 'PLAN_AI_STALE'
    throw err
  }
  const node = found.node
  const doc = planDocOf(node)
  if (String((body && body.sourceHash) || '') !== sourceHashOf(doc, node)) {
    const err = new HttpError(409, '当前节提纲已发生变化，整理结果已过期，请重新生成')
    err.code = 'PLAN_AI_STALE'
    throw err
  }
  const { tokens, count, source } = tokenizeDoc(doc)
  const built = buildCandidate(tokens, count, body && body.candidate && body.candidate.blocks)
  if (!built.valid) {
    const err = new HttpError(400, '备选整理方案无效，不能采用')
    err.code = 'PLAN_AI_SANDBOX_INVALID'
    throw err
  }
  const diff = diffCandidate(source, tokens, built.blocks)
  if (planStableStringify(built.doc) === planStableStringify(doc)) {
    return {
      chapters, revision: Number(project.outlineRevision) || 0, planRevision: planRevisionOf(project),
      unchanged: true, version: null, beforeVersionId: null, stats: diff.stats,
    }
  }
  const before = createPlanVersionOrThrow(store, id, { reason: 'before-ai-apply' }, '未能保存应用前提纲版本，已取消写入')
  const nextNode = {
    ...node,
    planDoc: built.doc,
    plan: richDocToPlainText(built.doc).slice(0, 50000),
    gist: '',
    noteIds: Array.isArray(node.noteIds) ? node.noteIds : [],
  }
  store.saveOutline(id, replaceNode(chapters, cid, nextNode))
  project.outlineRevision = (Number(project.outlineRevision) || 0) + 1
  project.planRevision = planRevisionOf(project) + 1
  store.saveProject(project)
  const version = createPlanVersionOrThrow(store, id, {
    reason: 'ai-apply', label: `节内整理·${node.title || '未命名节'}`,
  }, '整理已写入，但提纲版本记录失败')
  return {
    chapters: store.getOutline(id),
    revision: project.outlineRevision,
    planRevision: planRevisionOf(project),
    unchanged: false,
    version,
    beforeVersionId: before.id,
    stats: diff.stats,
  }
}