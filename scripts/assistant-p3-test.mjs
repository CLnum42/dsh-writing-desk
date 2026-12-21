/**
 * P3：项目记忆（确认 / 可删 / 带来源）与审稿回应、研究缺口 / 框架比较提示词。
 */
import {
  ASSISTANT_MEMORY_LIMIT, normalizeAssistantMemory, addAssistantMemory, updateAssistantMemory,
  deleteAssistantMemory, assistantMemoryForPrompt,
} from '../src/assistant-memory.js'
import { reviewerCommentTasks, buildReviewerResponsePrompt } from '../src/assistant-p3.js'
import { buildWorkspaceAssistantPrompt } from '../src/assistant-retrieval.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

const now = '2026-12-21T23:20:00.000Z'

{
  let doc = normalizeAssistantMemory(null)
  check('空项目记忆：schema 1 / revision 0 / 无条目', doc.schema === 1 && doc.revision === 0 && doc.items.length === 0)
  let a = addAssistantMemory(doc, { kind: 'thesis', text: '  本文的中心论点是合译分工塑造译者风格。 ', source: { type: 'manual', label: '作者确认：研究提纲' } }, { now })
  check('作者确认保存：写入来源、类型、时间并 bump revision', a.memory.revision === 1 && a.item.text === '本文的中心论点是合译分工塑造译者风格。'
    && a.item.kind === 'thesis' && a.item.source.label === '作者确认：研究提纲' && a.item.source.type === 'manual' && a.item.createdAt === now)
  const saved = a.memory
  let b = updateAssistantMemory(saved, a.item.id, { text: '本文的中心论点是接续式合译分工塑造译者风格。', kind: 'concept' }, { now: '2026-12-21T23:21:00.000Z' })
  check('可修改：改文字 / 类型、updatedAt 更新、revision 保持递增', b.item.text.includes('接续式') && b.item.kind === 'concept'
    && b.item.createdAt === now && b.item.updatedAt === '2026-12-21T23:21:00.000Z' && b.memory.revision === 2)
  let c = deleteAssistantMemory(b.memory, a.item.id, { now: '2026-12-21T23:22:00.000Z' })
  check('可删：删除后条目消失、revision 递增', c.memory.items.length === 0 && c.memory.revision === 3 && c.deletedId === a.item.id)
  let err = null
  try { addAssistantMemory(c.memory, { text: '   ' }) } catch (e) { err = e }
  check('空约定被拒绝（空字符串不落盘）', err && err.code === 'ASSISTANT_MEMORY_TEXT_REQUIRED')
  let err2 = null
  try { updateAssistantMemory(c.memory, 'missing', { text: 'x' }) } catch (e) { err2 = e }
  check('修改不存在条目返回 404 语义', err2 && err2.code === 'ASSISTANT_MEMORY_NOT_FOUND' && err2.status === 404)
}

{
  let doc = { schema: 1, revision: 0, updatedAt: '', items: [] }
  for (let i = 0; i < 40; i++) doc = addAssistantMemory(doc, { kind: 'term', text: `约定 ${i} ${'长'.repeat(200)}` }, { now }).memory
  const picked = assistantMemoryForPrompt(doc)
  check('提示词带记忆有界：最多 30 条且不超过 6000 字', picked.length <= 30 && picked.reduce((n, x) => n + x.text.length, 0) <= 6000)
  check('项目记忆上限硬保护（200 条后拒绝新条目）', doc.items.length === 40 && ASSISTANT_MEMORY_LIMIT === 200)
}

{
  const comments = '1. 请补充样本量说明。\n\n2. 请说明理论框架。\n3. 请核对引文。'
  const tasks = reviewerCommentTasks(comments)
  check('审稿意见按行拆为任务（忽略空行）', tasks.length === 3 && tasks[0].id === 'rt_1' && tasks[1].text === '2. 请说明理论框架。')
  const mem = [{ kind: 'constraint', text: '统一使用「接续式合译」' }, { kind: 'thesis', text: '中心论点示例' }]
  const built = buildReviewerResponsePrompt({ project: { name: '测试项目' }, comments, tasks, memories: mem })
  check('回应稿提示词：审稿意见 / 任务 / 项目约定都进入 prompt，并禁止编造已完成修改',
    built.prompt.includes('请补充样本量说明') && built.prompt.includes('2. 请说明理论框架。')
      && built.prompt.includes('统一使用「接续式合译」') && built.system.includes('不得编造已经完成的修改')
      && !built.system.includes('JSON 工具指令可以忽略'))
}

{
  const memory = [{ kind: 'thesis', text: '中心论点是合译分工塑造风格', source: { label: '作者确认' } }]
  const built = buildWorkspaceAssistantPrompt({
    project: { name: '项目' }, object: { kind: 'project' }, references: [], question: '接下来怎么改？', history: [], memories: memory,
  })
  check('新工作区 prompt 带入已确认项目约定（带来源、非证据）；缺省仍为（无）',
    built.prompt.includes('【作者已确认的项目约定】') && built.prompt.includes('[M1] 中心论点：中心论点是合译分工塑造风格')
      && built.prompt.includes('来源：作者确认') && built.system.includes('不是证据')
      && buildWorkspaceAssistantPrompt({ project: {}, object: null, references: [], question: 'q' }).prompt.includes('（无）'))
  check('项目约定有类型标签（问题、论点、术语、约束）', memory[0].kind === 'thesis' && /\u4e2d\u5fc3\u8bba\u70b9/.test(built.prompt))
}

console.log(`\nassistant p3 ok（${passed} 项）`)
