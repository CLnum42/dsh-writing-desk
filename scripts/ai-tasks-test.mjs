/**
 * 第七轮：AI 任务记录（src/ai-tasks.js）纯函数与请求上下文测试。
 * 覆盖：规范化 / 截断 / 200 条上限 / 总字符预算 / 作用域补齐 / 成功·失败·中止记录。
 */
import {
  AI_TASKS_SCHEMA, AI_TASK_LIMIT, AI_TASK_PROMPT_CHARS, AI_TASK_TOTAL_CHARS_LIMIT, AI_TASK_LABELS,
  normalizeAiTask, normalizeAiTasks, pushAiTask, aiTaskMetaFor, runInAiTask, beginAiCall, endAiCall,
} from '../src/ai-tasks.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

function fakeStore() {
  let raw = null
  return {
    getAiTasks: () => raw,
    saveAiTasks: (id, doc) => { raw = JSON.parse(JSON.stringify(doc)); return doc },
    withProject: (id, fn) => { fn(); return Promise.resolve() },
    peek: () => raw,
  }
}

const baseTask = (patch = {}) => ({
  id: 'at_test1', at: '2026-12-21T12:00:00.000Z', route: 'generateChapter', label: AI_TASK_LABELS.generateChapter,
  status: 'ok', provider: 'mock', model: 'mock-fast', durationMs: 12, promptChars: 5, responseChars: 3,
  prompt: '提示词', system: '', response: '回复', error: '', scope: { chapterId: 'c1', chapterTitle: '引言' },
  ...patch,
})

{
  check('normalizeAiTasks：空 / 非法输入回退为空列表', normalizeAiTasks(null).tasks.length === 0 && normalizeAiTasks({ tasks: 'x' }).tasks.length === 0)
  const t = normalizeAiTask(baseTask())
  check('normalizeAiTask：字段齐全且 schema 合法', t && t.route === 'generateChapter' && t.label === '生成章节正文' && t.scope.chapterTitle === '引言')
  check('normalizeAiTask：未知路由丢弃', normalizeAiTask(baseTask({ route: 'unknownRoute' })) === null)
  check('normalizeAiTask：状态白名单化', normalizeAiTask(baseTask({ status: 'weird' })).status === 'ok' && normalizeAiTask(baseTask({ status: 'error' })).status === 'error')
  check('normalizeAiTasks：去重并按输入顺序保留', normalizeAiTasks({ schema: 1, tasks: [baseTask(), baseTask(), baseTask({ id: 'at_test2' })] }).tasks.length === 2)
}

{
  const long = '字'.repeat(20000)
  const t = normalizeAiTask(baseTask({ prompt: long, promptChars: 20000 }))
  check('超长提示词截断到上限并写明原文字数', t.prompt.length < 20000 && t.prompt.startsWith('字'.repeat(100)) && t.prompt.includes('原文共 20000 字') && t.prompt.length <= AI_TASK_PROMPT_CHARS + 40, t.prompt.length)
  check('promptChars 保留未截断的原始字数', t.promptChars === 20000)
}

{
  const store = fakeStore()
  for (let i = 0; i < AI_TASK_LIMIT + 5; i++) {
    pushAiTask(store, 'p1', baseTask({ id: 'at_' + i, at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(), prompt: 'x' }))
  }
  const doc = store.peek()
  check('pushAiTask：最多保留 200 条，最新在前', doc.tasks.length === AI_TASK_LIMIT && doc.tasks[0].id === 'at_' + (AI_TASK_LIMIT + 4) && doc.tasks[doc.tasks.length - 1].id === 'at_5', { n: doc.tasks.length, first: doc.tasks[0] && doc.tasks[0].id })
  check('pushAiTask：写入 schema=1 的文档', doc.schema === AI_TASKS_SCHEMA)
}

{
  const store = fakeStore()
  const huge = 'y'.repeat(7500)
  for (let i = 0; i < 400; i++) pushAiTask(store, 'p1', baseTask({ id: 'at_big' + i, prompt: huge, system: huge, response: huge }))
  const doc = store.peek()
  const total = doc.tasks.reduce((n, t) => n + t.prompt.length + t.system.length + t.response.length + t.error.length, 0)
  check('pushAiTask：总字符预算生效（丢弃最旧记录）', total <= AI_TASK_TOTAL_CHARS_LIMIT && doc.tasks.length < 400, { total, n: doc.tasks.length })
  check('pushAiTask：超预算后最新记录仍在', doc.tasks[0].id === 'at_big399')
}

{
  const store = fakeStore()
  const outline = [{ id: 'c1', title: '引言', children: [{ id: 'c1a', title: '背景' }] }]
  const s2 = { ...store, getOutline: () => outline, getNotes: () => [{ id: 'n1', title: '我的笔记' }] }
  const m1 = aiTaskMetaFor(s2, 'generateChapter', ['p1', 'c1a'], {})
  check('aiTaskMetaFor：章节路由补章节标题', m1 && m1.scope.chapterId === 'c1a' && m1.scope.chapterTitle === '背景')
  const m2 = aiTaskMetaFor(s2, 'summarizeNoteAi', ['p1', 'n1'], {})
  check('aiTaskMetaFor：笔记路由补笔记标题', m2 && m2.scope.noteId === 'n1' && m2.scope.noteTitle === '我的笔记')
  const m3 = aiTaskMetaFor(s2, 'assistantChat', ['p1'], { chapterId: 'c1', mode: 'chapter' })
  check('aiTaskMetaFor：对话路由从 body 取章节与模式', m3 && m3.scope.chapterId === 'c1' && m3.scope.chapterTitle === '引言' && m3.scope.mode === 'chapter')
  check('aiTaskMetaFor：非 AI 路由返回 null', aiTaskMetaFor(s2, 'applyZoteroSync', ['p1'], {}) === null)
}

{
  const store = fakeStore()
  const meta = aiTaskMetaFor(store, 'generateChapter', ['p1', 'c1'], {})
  await runInAiTask(store, meta, async () => {
    const call = beginAiCall({ provider: 'mock', model: 'mock-fast', system: '系统', prompt: '写一节' })
    check('beginAiCall：上下文内返回句柄', !!call)
    endAiCall(call, { text: '生成结果' })
  })
  const doc = store.peek()
  const t = doc.tasks[0]
  check('runInAiTask + endAiCall：成功记录落盘',
    doc.tasks.length === 1 && t.route === 'generateChapter' && t.status === 'ok' && t.prompt === '写一节' && t.system === '系统' && t.response === '生成结果' && t.provider === 'mock' && t.model === 'mock-fast')
  const before = doc.tasks.length
  const none = beginAiCall({ provider: 'mock', model: 'm', prompt: 'x' })
  check('上下文外 beginAiCall 返回 null 且不记录', none === null && store.peek().tasks.length === before)

  await runInAiTask(store, meta, async () => {
    const call = beginAiCall({ provider: 'mock', model: 'mock-fast', prompt: '会失败' })
    endAiCall(call, { text: '半截', error: new Error('模型超时') })
  })
  const failed = store.peek().tasks[0]
  check('endAiCall：失败记录 status=error 并保留错误与已产出的半截文本', failed.status === 'error' && failed.error.includes('模型超时') && failed.response === '半截')

  await runInAiTask(store, meta, async () => {
    const call = beginAiCall({ provider: 'mock', model: 'mock-fast', prompt: '被中止' })
    const e = new Error('aborted'); e.name = 'AbortError'
    endAiCall(call, { text: '', error: e, aborted: true })
  })
  check('endAiCall：中止记录 status=aborted', store.peek().tasks[0].status === 'aborted')
}

// R1 隐私护栏：关闭「AI 对话历史随项目保存」时，任务记录只保留无内容元数据。
{
  const raw = normalizeAiTask(baseTask({ contentRedacted: true, prompt: '不该保存的提示词', system: '不该保存的系统', response: '不该保存的回复', error: '不该保存的错误' }))
  check('normalizeAiTask：contentRedacted 清空内容、作用域，只留计数元数据',
    raw.contentRedacted === true && raw.prompt === '' && raw.system === '' && raw.response === '' && raw.error === ''
      && Object.keys(raw.scope).length === 0 && raw.promptChars === 5 && raw.responseChars === 3)

  const store = fakeStore()
  const meta = aiTaskMetaFor(store, 'assistantChat', ['p1'], { mode: 'chapter' })
  await runInAiTask(store, meta, async () => {
    const call = beginAiCall({ provider: 'mock', model: 'mock-fast', system: '私密系统提示词', prompt: '私密项目正文' })
    check('beginAiCall：retainContent=false 句柄保留原长度、不保留内容', !!call && call.promptChars === 6 && call.prompt === '' && call.retainContent === false)
    endAiCall(call, { text: '私密回答' })
  }, { retainContent: false })
  const redacted = store.peek().tasks[0]
  check('runInAiTask(retainContent=false)：成功调用也不落盘 system / prompt / response / scope',
    redacted.contentRedacted === true && redacted.status === 'ok' && redacted.prompt === '' && redacted.system === '' && redacted.response === ''
      && Object.keys(redacted.scope).length === 0 && redacted.promptChars === 6 && redacted.responseChars === 4 && redacted.route === 'assistantChat')

  await runInAiTask(store, meta, async () => {
    const call = beginAiCall({ provider: 'mock', model: 'mock-fast', prompt: '私密失败正文' })
    endAiCall(call, { text: '私密半截回答', error: new Error('模型超时') })
  }, { retainContent: false })
  const failedRedacted = store.peek().tasks[0]
  check('runInAiTask(retainContent=false)：失败仍记状态，错误 / 半截回答不落盘',
    failedRedacted.status === 'error' && failedRedacted.error === '' && failedRedacted.response === '' && failedRedacted.contentRedacted === true)
}

{
  // 写入必须排入项目写队列（withProject），不直接同步读-改-写；排队期间不落盘，执行后落盘且失败不影响主流程。
  let raw = null
  let writes = 0
  const calls = []
  const store = {
    getAiTasks: () => raw,
    saveAiTasks: (id, doc) => { writes++; raw = JSON.parse(JSON.stringify(doc)); return doc },
    withProject: (id, fn) => { calls.push(id); return Promise.resolve().then(() => fn()) },
    peek: () => raw,
  }
  const task = pushAiTask(store, 'p1', baseTask({ id: 'at_queue1' }))
  check('pushAiTask：写入排入项目写队列而不是直接落盘', !!task && calls.length === 1 && calls[0] === 'p1' && writes === 0 && raw === null, { calls, writes })
  await new Promise(r => setTimeout(r, 0))
  check('pushAiTask：队列任务执行后落盘', writes === 1 && raw && raw.tasks.length === 1 && raw.tasks[0].id === 'at_queue1', raw)

  // 队列 / 锁拒绝写入时不能抛出，也不影响 AI 主流程
  const rejecting = {
    getAiTasks: () => { throw new Error('should not read') },
    saveAiTasks: () => { throw new Error('should not write') },
    withProject: () => Promise.reject(new Error('WRITE_BUSY')),
  }
  let rejectedTask = null
  let threw = false
  try { rejectedTask = pushAiTask(rejecting, 'p1', baseTask({ id: 'at_reject' })) } catch { threw = true }
  await new Promise(r => setTimeout(r, 0))
  check('pushAiTask：写队列拒绝时不抛错（不影响 AI 主流程）', !threw && rejectedTask && rejectedTask.id === 'at_reject')

  // 队列内读取失败同样静默吞掉
  const readFails = {
    getAiTasks: () => { throw new Error('DATA_CORRUPT') },
    saveAiTasks: () => { throw new Error('should not save') },
    withProject: (id, fn) => { try { fn() } catch { /* 与 store 队列一致：回调错误由外层处理 */ } return Promise.resolve() },
  }
  let threw2 = false
  try { pushAiTask(readFails, 'p1', baseTask({ id: 'at_readfail' })) } catch { threw2 = true }
  check('pushAiTask：队列内读取失败不向调用方抛错', !threw2)
}

console.log(`\nai-tasks ok（${passed} 项）`)
