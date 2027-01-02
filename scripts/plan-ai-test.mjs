import assert from 'node:assert/strict'
import { OUTLINE_AUDIT_KIND_LABELS, buildOutlineAuditPrompt, parseOutlineAuditSuggestion } from '../src/prompts-planning.js'

let n = 0
const ck = (name, fn) => { fn(); n++; console.log('ok', name) }

ck('结构诊断并入大纲检查：新增四类只读问题标签', () => {
  for (const k of ['structure-logic', 'material-coverage', 'length-balance', 'actionable-suggestion']) assert.ok(OUTLINE_AUDIT_KIND_LABELS[k], k)
})
ck('提示词包含结构逻辑 / 材料覆盖 / 篇幅平衡 / 左栏调整约束', () => {
  const { system, prompt } = buildOutlineAuditPrompt({ project: { name: 'T' }, chapters: [{ id: 'c1', title: '绪论', children: [] }], notes: [] })
  assert.ok(system.includes('structure-logic') && system.includes('material-coverage') && system.includes('length-balance'))
  assert.ok(system.includes('左栏调整'))
  assert.ok(prompt.includes('结构与逻辑'))
})
ck('解析结构类问题并要求 chapterId 真实存在', () => {
  const chapters = [{ id: 'c1', title: '绪论', children: [] }]
  const raw = JSON.stringify({ issues: [
    { kind: 'structure-logic', chapterId: 'c1', problem: '层次偏平', suggestion: '在左栏调整层次' },
    { kind: 'bad-id', chapterId: 'nope', problem: 'x', suggestion: 'y' },
  ] })
  const out = parseOutlineAuditSuggestion(raw, { chapters, notes: [] })
  assert.equal(out.length, 1)
  assert.equal(out[0].kind, 'structure-logic')
})
ck('中文别名归一到结构诊断类别', () => {
  const chapters = [{ id: 'c1', title: '绪论', children: [] }]
  const raw = JSON.stringify({ issues: [{ kind: '篇幅平衡', chapterId: 'c1', problem: '过短', suggestion: '补充要点' }] })
  const out = parseOutlineAuditSuggestion(raw, { chapters, notes: [] })
  assert.equal(out[0].kind, 'length-balance')
})
console.log(`plan-ai ok（${n} checks）`)

import fs from 'node:fs'
const root = new URL('../', import.meta.url).pathname
const rd = p => fs.readFileSync(root + p, 'utf8')
ck('客户端：选区只允许单个文字段落，跨段/非段落返回 -1', () => {
  const src = rd('src/client/15e-plan-ai-actions.js')
  assert.ok(src.includes('function planAiSelectionMetaFromView'))
  assert.ok(src.includes("block.type.name !== 'paragraph'"))
  assert.ok(src.includes('from >= start && to <= end'))
  const j = rd('src/client/19j-selection-toolbar.js')
  assert.ok(j.includes("selectionBlockIndex: meta.blockIndex"))
})
ck('客户端：改写预览可选方式 + 补充要求 + 可编辑建议 + 确认采用', () => {
  const src = rd('src/client/19ob-plan-ai.js')
  for (const s of ['planAiRewriteView', 'paiRequirement', 'paiSuggestion', 'paiApplyRewrite', 'planAiDraftView', 'paiDraftText', 'paiApplyDraft']) assert.ok(src.includes(s), s)
})
ck('客户端：采用前确认、过期提示、写前快照失败路径与撤销入口', () => {
  const act = rd('src/client/15e-plan-ai-actions.js')
  for (const s of ['confirmDialog', 'planai.confirmRewriteMsg', 'planai.confirmDraftMsg', "e.code === 'PLAN_AI_STALE'", 'planAiUndoApplied', 'plan-versions/${encodeURIComponent(beforeVid)}/restore', 'expectedPlanRevision: st.rewrite.result.planRevision', 'expectedPlanRevision: st.draft.result.planRevision']) assert.ok(act.includes(s), s)
})
ck('服务端：改写采用先 before-ai-apply 快照再写、占位不符拒绝写', () => {
  const src = rd('src/plan-ai.js')
  const i = src.indexOf("reason: 'before-ai-apply'")
  assert.ok(i > 0 && src.indexOf('store.saveOutline(id, nextChapters)', i) > i)
  assert.ok(src.includes("err.code = 'PLAN_AI_ATOM_MISMATCH'"))
  assert.ok(src.includes("reason: 'ai-apply', label: `段落改写·"))
})
ck('客户端：节内整理沙盘含对照切换、变化标记、无效方案与跨节建议', () => {
  const src = rd('src/client/19ob-plan-ai.js')
  for (const s of ['planAiOrganizeView', 'paiOrgRequirement', 'paiOrgTab', 'paiOrgPane', 'paiOrgStatus', 'paiOrgSummary', 'paiOrgInvalid', 'paiOrgCross', 'paiGenerateOrganize', 'paiApplyOrganize', 'paiDiscardOrganize', 'planai.invalidAtomMissing', 'planai.crossSuggestLine', 'planai.tabCandidate', 'planai.tabCurrent']) assert.ok(src.includes(s), s)
  assert.ok(!src.includes('planai.soon') && !src.includes('st.stub'))
})
ck('客户端：节内整理动作层生成/采用/丢弃、过期与快照失败路径', () => {
  const act = rd('src/client/15e-plan-ai-actions.js')
  for (const s of ['planAiRunOrganize', 'planAiApplyOrganize', 'planAiDiscardOrganize', '/plan-ai/organize', '/plan-ai/organize/apply', 'candidate: r0.candidate', 'sourceHash: r0.sourceHash', 'planai.confirmOrganizeMsg', "e.code === 'PLAN_AI_STALE'"]) assert.ok(act.includes(s), s)
})
ck('服务端：节内整理只读生成、守恒校验与整份采用契约', () => {
  const org = rd('src/plan-ai-organize.js')
  const sb = rd('src/plan-ai-sandbox.js')
  assert.ok(org.includes('节内整理沙盘') && org.includes("reason: 'before-ai-apply'") && org.includes("label: `节内整理·") && org.includes("err.code = 'PLAN_AI_SANDBOX_INVALID'") && org.includes("err.code = 'PLAN_AI_STALE'"))
  assert.ok(org.indexOf("reason: 'before-ai-apply'") < org.indexOf('store.saveOutline(id, replaceNode'))
  for (const s of ['atomMissing', 'atomDuplicated', 'atomUnknown', 'crossSectionSuggestions', '每个编号在整个 blocks 中必须恰好出现一次']) assert.ok((sb + org).includes(s), s)
})
ck('另存为新章退役：服务端允许模式不含 new_chapter，客户端提示先建章节', () => {
  assert.ok(!/new_chapter'\]\.includes/.test(rd('src/writing-ai-apply.js')))
  assert.ok(rd('src/writing-ai-apply.js').includes("if (applyMode === 'new_chapter') throw new HttpError(400, '请先在左栏新建章节"))
  assert.ok(rd('src/client/15-actions-ai.js').includes('createChapterBeforeAiDraft'))
})
console.log(`plan-ai ui checks ok（8 checks）`)
