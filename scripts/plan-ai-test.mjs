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
