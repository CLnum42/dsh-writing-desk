// AI 提纲：段落改写与空白节按笔记起草（服务层，mock 模型）。
import fs from 'node:fs'
import { createStore } from '../src/store.js'
import { findChapter } from '../src/outline.js'
import { runPlanRewrite, applyPlanRewrite, runPlanDraft, applyPlanDraft } from '../src/plan-ai.js'
import { restorePlanVersion, planRevisionOf } from '../src/plan-versions.js'
import { richDocToPlainText } from '../src/shared/rich-text.js'

let total = 0, fails = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}
const dataDir = '/tmp/wd-plan-ai-test'
fs.rmSync(dataDir, { recursive: true, force: true })
const store = createStore(dataDir)
const pid = 'p_planai'
const now = new Date().toISOString()
store.createProject({ id: pid, name: 'AI 提纲测试', createdAt: now, updatedAt: now, outlineRevision: 0, planRevision: 0 })
const atom = { type: 'note_ref', attrs: { noteId: 'n1', label: '第一条笔记' } }
store.saveOutline(pid, [
  {
    id: 'c1', title: '第一章', requirement: '', targetWords: 1000, draft: '正文不动', noteIds: ['n1'], children: [],
    planDoc: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: '旧文字' }, atom, { type: 'text', text: '旧后半' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '第二段保持原样' }] },
    ] },
    plan: '旧文字 旧后半 第二段保持原样',
  },
  { id: 'c2', title: '第二章', requirement: '', targetWords: 800, draft: '', noteIds: ['n1'], children: [] },
  { id: 'c3', title: '第三章', requirement: '', targetWords: 500, draft: '', noteIds: [], children: [] },
  {
    id: 'c4', title: '第四章', draft: '', noteIds: [], children: [],
    planDoc: { type: 'doc', content: [{ type: 'paragraph', content: [atom] }] },
  },
])
store.saveNotes(pid, [{ id: 'n1', title: '第一条笔记', content: '笔记正文：这一段讲合译框架与语料库方法。', tags: [], updatedAt: now }])

let nextReply = ''
const ctx = { get: () => ({ stream: async function* () { yield { type: 'text-delta', text: nextReply } } }), llm: { stream: async function* () { yield { type: 'text-delta', text: nextReply } } } }
const body = { provider: 'p', model: 'm' }

let gen = null
{
  nextReply = JSON.stringify({ text: '新文字⟦1⟧新后半' })
  gen = await runPlanRewrite({ store, ctx, project: store.getProject(pid), id: pid, cid: 'c1', body: { ...body, blockIndex: 0, action: 'logic' }, getAppAiPrefs: () => null })
  check('改写生成：识别单个文字段落并保留素材占位', gen.blockIndex === 0 && gen.protectedCount === 1 && gen.originalTemplate === '旧文字⟦1⟧旧后半' && gen.suggestionTemplate === '新文字⟦1⟧新后半', gen)
  check('改写生成只读：不修改提纲与修订号', planRevisionOf(store.getProject(pid)) === 0 && findChapter(store.getOutline(pid), 'c1').node.planDoc.content[0].content[0].text === '旧文字')
}
{
  let err = null
  try {
    nextReply = JSON.stringify({ text: '丢了占位的改写' })
    await runPlanRewrite({ store, ctx, project: store.getProject(pid), id: pid, cid: 'c1', body: { ...body, blockIndex: 0 }, getAppAiPrefs: () => null })
  } catch (e) { err = e }
  check('改写生成：模型丢失占位 → 400 PLAN_AI_ATOM_MISMATCH，不返回脏结果', !!err && err.code === 'PLAN_AI_ATOM_MISMATCH' && err.status === 400, err && { code: err.code, msg: err.message })
}
{
  let err = null
  try {
    await runPlanRewrite({ store, ctx, project: store.getProject(pid), id: pid, cid: 'c4', body: { ...body, blockIndex: 0 }, getAppAiPrefs: () => null })
  } catch (e) { err = e }
  check('改写生成：只含素材块没有文字的段落不可改写', !!err && err.status === 400, err && err.message)
}
{
  let err = null
  try { await applyPlanRewrite({ store, id: pid, cid: 'c1', body: { blockIndex: 0, targetHash: gen.targetHash, suggestion: '没有占位', expectedPlanRevision: 0 } }) } catch (e) { err = e }
  check('改写采用：编辑后丢失占位 → 400 拒绝且不写入', !!err && err.code === 'PLAN_AI_ATOM_MISMATCH' && planRevisionOf(store.getProject(pid)) === 0, err && err.code)
}
{
  let err = null
  try { await applyPlanRewrite({ store, id: pid, cid: 'c1', body: { blockIndex: 0, targetHash: gen.targetHash, suggestion: '新文字⟦1⟧新后半', expectedPlanRevision: 99 } }) } catch (e) { err = e }
  check('改写采用：planRevision 过期 → 409 PLAN_AI_STALE', !!err && err.code === 'PLAN_AI_STALE' && err.status === 409, err && err.code)
  let err2 = null
  try { await applyPlanRewrite({ store, id: pid, cid: 'c1', body: { blockIndex: 0, targetHash: 'bad-hash', suggestion: '新文字⟦1⟧新后半', expectedPlanRevision: 0 } }) } catch (e) { err2 = e }
  check('改写采用：段落指纹不符 → 409 PLAN_AI_STALE', !!err2 && err2.code === 'PLAN_AI_STALE', err2 && err2.code)
}
let applied = null
{
  applied = await applyPlanRewrite({ store, id: pid, cid: 'c1', body: { blockIndex: 0, targetHash: gen.targetHash, suggestion: '新文字⟦1⟧新后半', expectedPlanRevision: 0 } })
  const node = findChapter(store.getOutline(pid), 'c1').node
  const para = node.planDoc.content[0]
  check('改写采用：只替换目标段落文字并原样保留素材节点', para.content[0].text === '新文字' && JSON.stringify(para.content[1]) === JSON.stringify(atom) && para.content[2].text === '新后半' && node.planDoc.content[1].content[0].text === '第二段保持原样', para)
  check('改写采用：正文与挂载笔记不动，planRevision 推进', node.draft === '正文不动' && JSON.stringify(node.noteIds) === JSON.stringify(['n1']) && applied.planRevision === 1 && applied.revision === 1, applied)
  check('改写采用：写前自动 before-ai-apply + 写后 ai-apply（段落改写·第一章）', applied.beforeVersionId && applied.version && applied.version.label === '段落改写·第一章' && applied.version.reason === 'ai-apply', applied.version)
  let repeatErr = null
  try { await applyPlanRewrite({ store, id: pid, cid: 'c1', body: { blockIndex: 0, targetHash: gen.targetHash, suggestion: '新文字⟦1⟧新后半', expectedPlanRevision: 0 } }) } catch (e) { repeatErr = e }
  check('改写采用：应用后旧结果再次提交 → 409 过期，不重复写入', !!repeatErr && repeatErr.code === 'PLAN_AI_STALE', repeatErr && repeatErr.code)
}
{
  const r = await restorePlanVersion(store, pid, applied.beforeVersionId, { expectedPlanRevision: 1 })
  const node = findChapter(store.getOutline(pid), 'c1').node
  check('改写可撤销：恢复到应用前版本即还原原段落', node.planDoc.content[0].content[0].text === '旧文字' && r.unchanged === false, node.planDoc.content[0])
}
{
  let err = null
  try { await runPlanDraft({ store, ctx, project: store.getProject(pid), id: pid, cid: 'c1', body, getAppAiPrefs: () => null }) } catch (e) { err = e }
  check('按笔记起草：已有规划内容的节拒绝', !!err && err.status === 400, err && err.message)
  let err2 = null
  try { await runPlanDraft({ store, ctx, project: store.getProject(pid), id: pid, cid: 'c3', body, getAppAiPrefs: () => null }) } catch (e) { err2 = e }
  check('按笔记起草：没有挂接笔记的空白节拒绝', !!err2 && err2.status === 400, err2 && err2.message)
  nextReply = '一、合译研究框架\n二、语料库方法'
  const dg = await runPlanDraft({ store, ctx, project: store.getProject(pid), id: pid, cid: 'c2', body, getAppAiPrefs: () => null })
  check('按笔记起草：只读生成并使用已挂笔记', dg.text.includes('合译研究框架') && dg.notesCount === 1 && planRevisionOf(store.getProject(pid)) === 2, dg)
  const da = await applyPlanDraft({ store, id: pid, cid: 'c2', body: { text: dg.text, expectedPlanRevision: dg.planRevision } })
  const node = findChapter(store.getOutline(pid), 'c2').node
  check('按笔记起草采用：写入文字规划、保留挂载笔记并记录版本', richDocToPlainText(node.planDoc).includes('合译研究框架') && node.noteIds.includes('n1') && da.version && da.version.label === '按笔记起草·第二章' && da.beforeVersionId && node.plan.includes('语料库方法'), { label: da.version && da.version.label, noteIds: node.noteIds })
  let stale = null
  try { await applyPlanDraft({ store, id: pid, cid: 'c2', body: { text: '再次写入', expectedPlanRevision: da.planRevision } }) } catch (e) { stale = e }
  check('按笔记起草采用：节已非空白 → 409 PLAN_AI_STALE', !!stale && stale.code === 'PLAN_AI_STALE', stale && stale.code)
}

console.log(`\nplan-ai-server ${fails ? 'FAILED' : 'ALL OK'}（${total} checks）`)
if (fails) process.exit(1)
