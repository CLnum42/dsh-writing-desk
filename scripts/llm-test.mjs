/**
 * LLM 适配层（src/llm.js）行为测试：用假 llm 服务驱动 streamText / listModelChoices。
 * 覆盖：正常拼接与 onDelta、请求透传、finish error 抛错并记任务失败、finish aborted 区分外部中止、
 * 流异常与 AbortError 的任务状态、缺模型 400 / 缺服务 503、模型列表去重与单 provider 失败隔离。
 */
import { streamText, listModelChoices } from '../src/llm.js'
import { runAiText } from '../src/ai-run.js'
import { HttpError } from '../src/http.js'
import { AI_TASK_LABELS, runInAiTask } from '../src/ai-tasks.js'
import { buildChapterPrompt, buildPlanPrompt } from '../src/prompts.js'

let passed = 0
function ok(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok: ' + name)
}

function fakeStore() {
  let raw = null
  return {
    getAiTasks: () => raw,
    saveAiTasks: (id, doc) => { raw = JSON.parse(JSON.stringify(doc)); return doc },
    latest: () => (raw && raw.tasks && raw.tasks[0]) || null,
  }
}

function ctxWith(llm) {
  return { get: name => (name === 'llm' ? llm : undefined) }
}

function llmOf(stream) {
  return { stream }
}

async function expectThrows(fn) {
  try { await fn() } catch (error) { return error }
  throw new Error('expected function to throw')
}

/* 1. 服务未就绪 / 缺模型：HttpError 语义 */
{
  const e503 = await expectThrows(() => streamText({}, { provider: 'p', model: 'm', prompt: 'x' }))
  ok('缺 llm 服务抛 503 HttpError', e503 instanceof HttpError && e503.status === 503 && e503.message.includes('模型服务不可用'), e503 && e503.message)

  const noStream = await expectThrows(() => streamText(ctxWith({}), { provider: 'p', model: 'm', prompt: 'x' }))
  ok('llm 无 stream 方法同样抛 503', noStream instanceof HttpError && noStream.status === 503)

  let streamCalled = false
  const ctx = ctxWith(llmOf(async function* () { streamCalled = true; yield { type: 'finish', reason: { kind: 'stop' } } }))
  const e400a = await expectThrows(() => streamText(ctx, { model: 'm', prompt: 'x' }))
  const e400b = await expectThrows(() => streamText(ctx, { provider: 'p', prompt: 'x' }))
  ok('缺 provider 或 model 抛 400 HttpError 且不调用模型',
    e400a instanceof HttpError && e400a.status === 400 && e400a.message.includes('未选择模型')
    && e400b instanceof HttpError && e400b.status === 400 && !streamCalled,
    { a: e400a && e400a.message, b: e400b && e400b.message, streamCalled })
}

/* 2. 正常流：拼接 text / delta 两种字段、忽略无类型块、onDelta 顺序一致、请求参数透传 */
{
  let captured = null
  const sig = new AbortController().signal
  const llm = llmOf(async function* (opts) {
    captured = opts
    yield null
    yield { text: 'ignored-no-type' }
    yield { type: 'text-delta', text: '你' }
    yield { type: 'text-delta', delta: '好' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  })
  const deltas = []
  const text = await streamText(ctxWith(llm), { provider: 'prov', model: 'mod', system: 'SYS', prompt: 'PROMPT', signal: sig, onDelta: d => deltas.push(d) })
  ok('正常流返回拼接文本且 onDelta 逐块收到增量', text === '你好' && deltas.join('|') === '你|好', { text, deltas })
  ok('请求透传 provider / model / system / user 消息 / signal',
    captured && captured.provider === 'prov' && captured.model === 'mod' && captured.system === 'SYS'
      && captured.messages.length === 1 && captured.messages[0].role === 'user'
      && captured.messages[0].content[0].type === 'text' && captured.messages[0].content[0].text === 'PROMPT'
      && captured.signal === sig,
    captured)
  let capturedNoSys = null
  await streamText(ctxWith(llmOf(async function* (opts) { capturedNoSys = opts; yield { type: 'finish', reason: { kind: 'stop' } } })), { provider: 'p', model: 'm', system: '', prompt: 'x' })
  ok('空 system 不传 system 字段', capturedNoSys && !('system' in capturedNoSys))
  const noDeltaText = await streamText(ctxWith(llmOf(async function* () { yield { type: 'text-delta', text: 'ok' }; yield { type: 'finish', reason: { kind: 'stop' } } })), { provider: 'p', model: 'm', prompt: 'x' })
  ok('未传 onDelta 时正常返回文本', noDeltaText === 'ok')
}

/* 3. finish error：必须抛错（不能当成正常结束） */
{
  const llm = llmOf(async function* () {
    yield { type: 'text-delta', text: '部分输出' }
    yield { type: 'finish', reason: { kind: 'error', failure: { message: '上游超时' } } }
  })
  const err = await expectThrows(() => streamText(ctxWith(llm), { provider: 'p', model: 'm', prompt: 'x' }))
  ok('finish reason.kind=error 抛错并带 failure 消息', err && !(err instanceof HttpError) && err.message === '上游超时', err && err.message)

  const plain = llmOf(async function* () { yield { type: 'finish', reason: { kind: 'error' } } })
  const errPlain = await expectThrows(() => streamText(ctxWith(plain), { provider: 'p', model: 'm', prompt: 'x' }))
  ok('finish error 缺 failure 消息时使用默认文案', errPlain && errPlain.message === '模型调用失败', errPlain && errPlain.message)

  const failStore = fakeStore()
  const meta = { projectId: 'p1', route: 'generateChapter', label: AI_TASK_LABELS.generateChapter, scope: { chapterId: 'c1', chapterTitle: '引言' } }
  const taskErr = await expectThrows(() => runInAiTask(failStore, meta, () => streamText(ctxWith(llm), { provider: 'p', model: 'm', system: 'S', prompt: 'P' })))
  const rec = failStore.latest()
  ok('finish error 记入 AI 任务为失败并保留已生成的部分文本',
    !!taskErr && rec && rec.status === 'error' && rec.route === 'generateChapter' && rec.label === '生成章节正文'
      && rec.error === '上游超时' && rec.response === '部分输出' && rec.prompt === 'P' && rec.system === 'S'
      && rec.scope && rec.scope.chapterTitle === '引言',
    rec)
}

/* 4. finish aborted：外部 signal 已中止时不误报为失败；否则抛错 */
{
  const abortedChunks = async function* () {
    yield { type: 'text-delta', text: '已写一半' }
    yield { type: 'finish', reason: { kind: 'aborted' } }
  }
  const ac = new AbortController()
  ac.abort()
  const externalAbort = await streamText(ctxWith(llmOf(abortedChunks)), { provider: 'p', model: 'm', prompt: 'x', signal: ac.signal })
  ok('外部 signal 已中止时 finish aborted 不抛错，返回已累计文本', externalAbort === '已写一半', externalAbort)

  const notAborted = await expectThrows(() => streamText(ctxWith(llmOf(abortedChunks)), { provider: 'p', model: 'm', prompt: 'x' }))
  ok('外部未中止而模型返回 aborted 时抛错', notAborted && notAborted.message === '模型调用被中断', notAborted && notAborted.message)

  const customMsg = llmOf(async function* () { yield { type: 'finish', reason: { kind: 'aborted', failure: { message: '用户点了停止' } } } })
  const customErr = await expectThrows(() => streamText(ctxWith(customMsg), { provider: 'p', model: 'm', prompt: 'x' }))
  ok('finish aborted 带 failure 消息时沿用该消息', customErr && customErr.message === '用户点了停止', customErr && customErr.message)

  const okStore = fakeStore()
  const meta = { projectId: 'p1', route: 'assistantChat', label: AI_TASK_LABELS.assistantChat, scope: { mode: 'full' } }
  await runInAiTask(okStore, meta, () => streamText(ctxWith(llmOf(abortedChunks)), { provider: 'p', model: 'm', prompt: 'x', signal: ac.signal }))
  ok('外部中止的调用不记为失败任务', okStore.latest() && okStore.latest().status === 'ok' && okStore.latest().response === '已写一半', okStore.latest())
}

/* 5. 流中途抛错：错误原样抛出；AbortError 在外部中止时记为 aborted */
{
  const boom = llmOf(async function* () {
    yield { type: 'text-delta', text: '半句' }
    throw new Error('连接被重置')
  })
  const store1 = fakeStore()
  const meta = { projectId: 'p1', route: 'generateChapter', label: AI_TASK_LABELS.generateChapter, scope: {} }
  const err = await expectThrows(() => runInAiTask(store1, meta, () => streamText(ctxWith(boom), { provider: 'p', model: 'm', prompt: 'x' })))
  const rec1 = store1.latest()
  ok('流异常原样抛出并记录失败任务（含部分回复）',
    err && err.message === '连接被重置' && rec1 && rec1.status === 'error' && rec1.error === '连接被重置' && rec1.response === '半句',
    rec1)

  const ac = new AbortController()
  ac.abort()
  const abortErr = llmOf(async function* () {
    yield { type: 'text-delta', text: '部分' }
    const e = new Error('The operation was aborted')
    e.name = 'AbortError'
    throw e
  })
  const store2 = fakeStore()
  const err2 = await expectThrows(() => runInAiTask(store2, meta, () => streamText(ctxWith(abortErr), { provider: 'p', model: 'm', prompt: 'x', signal: ac.signal })))
  const rec2 = store2.latest()
  ok('外部中止导致的 AbortError 记入任务为 aborted',
    err2 && err2.name === 'AbortError' && rec2 && rec2.status === 'aborted' && rec2.response === '部分',
    rec2)

  // 无任务上下文时不记录也不报错
  const noTaskText = await streamText(ctxWith(llmOf(async function* () { yield { type: 'text-delta', text: '无上下文' }; yield { type: 'finish', reason: { kind: 'stop' } } })), { provider: 'p', model: 'm', prompt: 'x' })
  ok('不在 AI 任务上下文时正常返回且不落记录', noTaskText === '无上下文')
}

/* 6. listModelChoices 边界 */
{
  ok('无 llm 服务返回空模型列表', (await listModelChoices({})).length === 0)
  const ctx = ctxWith({
    listProviders: async () => ['openai', { id: 'anth' }, { name: 'bad' }],
    listModels: async pid => {
      if (pid === 'openai') return ['gpt-1', { id: 'gpt-1' }, { model: 'gpt-2', name: 'GPT-2 显示名' }, { displayName: 'no-id' }, null]
      if (pid === 'anth') return [{ id: 'claude', name: 'Claude' }]
      throw new Error('should not be called')
    },
  })
  const list = await listModelChoices(ctx)
  ok('模型列表：字符串 / 对象模型归一化、去重、缺 id provider 跳过',
    list.length === 3
      && list.some(m => m.provider === 'openai' && m.model === 'gpt-1' && m.name === 'gpt-1')
      && list.some(m => m.provider === 'openai' && m.model === 'gpt-2' && m.name === 'GPT-2 显示名')
      && list.some(m => m.provider === 'anth' && m.model === 'claude' && m.name === 'Claude'),
    list)
  const partial = await listModelChoices(ctxWith({
    listProviders: async () => ['a', 'b'],
    listModels: async pid => { if (pid === 'a') throw new Error('boom'); return [{ id: 'ok' }] },
  }))
  ok('单个 provider 的 listModels 失败不影响其他 provider', partial.length === 1 && partial[0].provider === 'b' && partial[0].model === 'ok', partial)
  const noProviders = await listModelChoices(ctxWith({ listProviders: async () => { throw new Error('x') }, listModels: async () => [] }))
  ok('listProviders 抛错时返回空列表', Array.isArray(noProviders) && noProviders.length === 0)
}

/* 7. runAiText 统一入口：AI 偏好注入顺序 / 请求透传 / 流式选项不污染 */
{
  let captured = null
  const llm = llmOf(async function* (opts) { captured = opts; yield { type: 'text-delta', text: 'OK' }; yield { type: 'finish', reason: { kind: 'stop' } } })
  const project = { aiTone: '克制', aiTerminology: 'soundscape=声音景观', terminology: [] }
  let prefsCalled = 0
  const out = await runAiText({
    ctx: ctxWith(llm), project, system: 'SYS', prompt: 'P', body: { provider: 'pv', model: 'md' },
    getAppAiPrefs: () => { prefsCalled++; return { aiTone: 'app', aiTerminology: 'app-term' } },
  })
  ok('runAiText：项目偏好优先于应用默认补进 system，并透传 provider/model/prompt 返回文本',
    out === 'OK' && prefsCalled === 1 && captured.provider === 'pv' && captured.model === 'md' && captured.messages[0].content[0].text === 'P'
      && captured.system.includes('SYS') && captured.system.includes('克制') && captured.system.includes('soundscape=声音景观') && !captured.system.includes('app-term'),
    captured)
  captured = null
  const deltas = []
  const sig = new AbortController().signal
  const out2 = await runAiText({
    ctx: ctxWith(llm), project: {}, system: 'SYS2', prompt: 'P2', body: { provider: 'p2', model: 'm2' },
    getAppAiPrefs: () => ({ aiTone: '温和', aiTerminology: '' }), signal: sig, onDelta: d => deltas.push(d),
  })
  ok('runAiText：无项目偏好回落应用默认，signal/onDelta 透传',
    out2 === 'OK' && captured.provider === 'p2' && captured.model === 'm2' && captured.signal === sig
      && captured.system.includes('温和') && deltas.join('') === 'OK',
    { sys: captured.system, provider: captured.provider, signal: captured.signal === sig, deltas })
  const noBodyErr = await expectThrows(() => runAiText({ ctx: ctxWith(llm), project: {}, system: 'S', prompt: 'P', body: undefined, getAppAiPrefs: () => null }))
  ok('runAiText：无 body 时由 streamText 抛 400（未选择模型）', noBodyErr instanceof HttpError && noBodyErr.status === 400)
  const out3 = await runAiText({
    ctx: ctxWith(llmOf(async function* (opts) { captured = opts; yield { type: 'text-delta', text: 'x' }; yield { type: 'finish', reason: { kind: 'stop' } } })),
    project: {}, system: 'S', prompt: 'P', body: { provider: 'p', model: 'm' }, getAppAiPrefs: () => ({ aiTone: '', aiTerminology: '' }),
  })
  ok('runAiText：未传 signal 时传给模型的 signal 为 undefined，模型选项不含 onDelta', out3 === 'x' && captured.signal === undefined && !('onDelta' in captured))
  const err400 = await expectThrows(() => runAiText({ ctx: ctxWith(llmOf(async function* () {})), project: {}, system: 'S', prompt: 'P', body: { provider: 'p' }, getAppAiPrefs: () => null }))
  ok('runAiText：缺 model 仍由 streamText 抛 400 HttpError', err400 instanceof HttpError && err400.status === 400)
}

/* 8. 超时不被挂死的异步生成器 return() 拖住；提示词不把 missing 文献当可用文献 */
{
  const hangGenCtx = { get: () => ({ stream: () => (async function* () { await new Promise(() => {}); yield { type: 'text-delta', text: 'never' } })() }) }
  let raceTimer = null
  const hung = new Promise(resolve => { raceTimer = setTimeout(() => resolve('hung'), 700) })
  const result = await Promise.race([
    streamText(hangGenCtx, { provider: 'p', model: 'm', prompt: 'x', timeoutMs: 30 }).then(() => null, e => e),
    hung,
  ])
  clearTimeout(raceTimer)
  ok('异步生成器 next() 挂住时，超时按 504 返回而不是等 iterator.return() 卡死', result && result.status === 504, result && result.message)

  const chapters = [{ id: 'c1', title: '第一章', draft: '', children: [] }, { id: 'c2', title: '第二章', draft: '', children: [] }]
  const refs = [{ key: 'OK1', title: '可用的书', itemType: 'book', creators: [{ lastName: '王' }], date: '2020' }, { key: 'GONE1', title: '已移出的书', status: 'missing' }]
  const cp = buildChapterPrompt({ project: { name: 'P' }, chapters, chapterId: 'c1', notes: [], allowedRefs: refs, instruction: '' })
  ok('章节生成提示词只列可用文献、不含 missing 文献', cp.prompt.includes('[[cite:OK1]]') && !cp.prompt.includes('GONE1') && cp.stats.refsTotal === 1, { stats: cp.stats })
  const pp = buildPlanPrompt({ project: { name: 'P' }, chapters, chapterId: 'c1', notes: [], allowedRefs: refs, instruction: '' })
  ok('章节规划提示词只列可用文献、不含 missing 文献', pp.prompt.includes('[[cite:OK1]]') && !pp.prompt.includes('GONE1') && pp.stats.refsTotal === 1, { stats: pp.stats })
  const cpNone = buildChapterPrompt({ project: { name: 'P' }, chapters, chapterId: 'c1', notes: [], allowedRefs: [refs[1]], instruction: '' })
  ok('全部文献 missing 时章节提示词声明无可用文献', cpNone.prompt.includes('无可用文献') && !cpNone.prompt.includes('GONE1') && cpNone.stats.refsTotal === 0)
}

console.log(`\nllm ok（${passed} 项）`)