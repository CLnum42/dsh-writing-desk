// 回归测试（纯 Node）：客户端异步竞态修复（BE-4 文献同步陈旧回写、BE-9 标签重命名可重入、BE-10 AI 写作写入期间关面板吞错）。
//
// 运行：node scripts/client-async-race-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientDir = path.join(root, 'src', 'client')
const read = f => fs.readFileSync(path.join(clientDir, f), 'utf8')

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}
const tick = () => new Promise(r => setTimeout(r, 0))

/* ── BE-4：syncRefsFromZotero 在途期间换项目，旧项目回包不能写进新项目 ── */
{
  const fileSrc = read('12-actions-refs.js')
  const src = `${fileSrc}\nreturn { syncRefsFromZotero }`
  const S = {
    data: { project: { id: 'p1', zotero: { collectionKey: 'K1' }, zoteroTree: [] }, refs: [] },
    ui: { refCollectionKey: '' },
    transient: {},
    cache: {},
  }
  const toasts = []
  const apiCalls = []
  let apiImpl = async () => ({ ok: true })
  const q = new Function(
    'S', 'toast', 'api', 'refreshChapterView', 'openRefSyncResultModal', 'refSyncChangeTotal', 'REF_OVERRIDE_FIELD_LABELS', 'REF_OVERRIDE_FIELD_ORDER',
    src,
  )(
    S,
    (msg, kind) => { toasts.push({ msg, kind }) },
    (p, o = {}) => { apiCalls.push({ p, o }); return apiImpl(p, o) },
    () => {},
    () => {},
    () => 0,
    {},
    [],
  )

  // 正常同步：同项目时照常写回
  let release = null
  apiImpl = async () => { await new Promise(r => { release = r }); return { refs: [{ key: 'r1' }], count: 1, lastSyncAt: 't1', changes: null } }
  const p0 = q.syncRefsFromZotero()
  await tick()
  release()
  await p0
  check('BE-4：同项目同步正常写回文献与 lastSyncAt', S.data.refs.length === 1 && S.data.refs[0].key === 'r1' && S.data.project.lastSyncAt === 't1' && S.transient._syncingRefs === false, { refs: S.data.refs, lastSyncAt: S.data.project.lastSyncAt })

  // 同步在途时切到新项目：旧回包丢弃，不写新项目、不弹成功/失败提示
  S.data.project = { id: 'p1', zotero: { collectionKey: 'K1' }, zoteroTree: [] }
  S.data.refs = []
  apiCalls.length = 0
  toasts.length = 0
  apiImpl = async () => { await new Promise(r => { release = r }); return { refs: [{ key: 'old_p1_ref' }], count: 1, lastSyncAt: 't2', changes: null } }
  const p1 = q.syncRefsFromZotero()
  await tick()
  S.data.project = { id: 'p2', zotero: { collectionKey: 'K2' }, zoteroTree: [] }
  S.data.refs = [{ key: 'p2_own_ref' }]
  release()
  await p1
  check('BE-4：同步期间换项目，旧项目回包不写进新项目（文献 / lastSyncAt 保持不变）',
    apiCalls[0].p === '/projects/p1/sync' && S.data.refs.length === 1 && S.data.refs[0].key === 'p2_own_ref' && S.data.project.lastSyncAt === undefined,
    { call: apiCalls[0] && apiCalls[0].p, refs: S.data.refs, project: S.data.project })
  const afterToasts = toasts.filter(t => !/正在同步 Zotero 文献/.test(t.msg))
  check('BE-4：切换项目后丢弃的旧同步不弹「已同步」或「同步失败」', afterToasts.length === 0, afterToasts)

  // 同步在途时换项目后再失败：同样不弹失败提示
  S.data.project = { id: 'p1', zotero: { collectionKey: 'K1' }, zoteroTree: [] }
  S.transient._syncingRefs = false
  toasts.length = 0
  apiImpl = async () => { await new Promise(r => { release = r }); throw new Error('network down') }
  const p2 = q.syncRefsFromZotero()
  await tick()
  S.data.project = null
  release()
  await p2
  const failToasts = toasts.filter(t => !/正在同步 Zotero 文献/.test(t.msg))
  check('BE-4：同步失败回包时已回首页，不弹「同步失败」', failToasts.length === 0 && S.transient._syncingRefs === false, { toasts: failToasts, syncing: S.transient._syncingRefs })
}

/* ── BE-9：renameNoteTag 逐条 PUT 期间重入守卫与切项目停止写回 ── */
{
  const fileSrc = read('14a-actions-note-tags.js')
  const src = `${fileSrc}\nreturn { renameNoteTag }`
  const S = {
    data: { project: { id: 'p1' }, notes: [{ id: 'n1', tags: ['旧标', '其他'], updatedAt: 'u1' }, { id: 'n2', tags: ['旧标'], updatedAt: 'u2' }] },
    ui: { noteTagFilters: ['旧标'] },
    transient: {},
    cache: { noteFull: {} },
  }
  const toasts = []
  const apiCalls = []
  let apiImpl = async () => ({ note: null })
  const lookup = id => S.data.notes.find(n => n.id === id)
  const q = new Function(
    'S', 'toast', 'api', 'flushLibDetailNote', 'refreshRegion', 'refreshChapterView', 'replaceNoteSummary', 'syncLibDetailNoteTags',
    src,
  )(
    S,
    (msg, kind) => { toasts.push({ msg, kind }) },
    (p, o = {}) => { apiCalls.push({ p, o }); return apiImpl(p, o) },
    async () => true,
    () => {},
    () => {},
    (id, note) => { const n = lookup(id); if (n) Object.assign(n, note) },
    (id, tags) => { const n = lookup(id); if (n) n.tags = tags },
  )

  let release = null
  apiImpl = async (p, o) => {
    const id = p.split('/notes/')[1]
    await new Promise(r => { release = r })
    return { note: { id, tags: o.body.tags, updatedAt: 'u_next' } }
  }
  const first = q.renameNoteTag('#旧标', '#新标')
  await tick()
  check('BE-9：重命名开始后同步上锁并发出第一条 PUT', S.transient.noteTagRenaming === true && apiCalls.length === 1 && apiCalls[0].p === '/projects/p1/notes/n1', { renaming: S.transient.noteTagRenaming, calls: apiCalls.map(c => c.p) })
  toasts.length = 0
  const second = await q.renameNoteTag('#旧标', '#另一个')
  check('BE-9：在途时再次触发直接拒绝（不叠第二条重命名、不互相覆盖标签）',
    second === false && apiCalls.length === 1 && toasts.some(t => /正在重命名标签/.test(t.msg)),
    { second, calls: apiCalls.map(c => c.p), toasts })
  // 第一条 PUT 返回后继续处理第二条
  release()
  await tick()
  release()
  const r1 = await first
  check('BE-9：首轮重命名继续完成，全部笔记换成新标签并解锁',
    r1 === true && S.data.notes[0].tags.join(',') === '新标,其他' && S.data.notes[1].tags.join(',') === '新标'
      && S.transient.noteTagRenaming === false && S.ui.noteTagFilters.join(',') === '新标',
    { r1, notes: S.data.notes.map(n => n.tags), filter: S.ui.noteTagFilters, renaming: S.transient.noteTagRenaming })

  // 请求在途时切项目：回包不写新项目、循环停止、解锁
  S.data.project = { id: 'p1' }
  S.data.notes = [{ id: 'n1', tags: ['旧标'], updatedAt: 'u1' }, { id: 'n2', tags: ['旧标'], updatedAt: 'u2' }]
  S.transient.noteTagRenaming = false
  apiCalls.length = 0
  apiImpl = async (p, o) => {
    const id = p.split('/notes/')[1]
    await new Promise(r => { release = r })
    return { note: { id, tags: o.body.tags, updatedAt: 'u_next' } }
  }
  const roam = q.renameNoteTag('#旧标', '#新标')
  await tick()
  check('BE-9：切项目测试起始 PUT 已发出', apiCalls.length === 1 && apiCalls[0].p === '/projects/p1/notes/n1', apiCalls.map(c => c.p))
  S.data.project = { id: 'p2' }
  S.data.notes = [{ id: 'n1', tags: ['新项目的旧标'], updatedAt: 'u9' }]
  release()
  const r2 = await roam
  check('BE-9：切换项目后旧回包不写新项目笔记、不再发后续 PUT、解锁',
    r2 === false && apiCalls.length === 1 && S.data.notes[0].tags.join(',') === '新项目的旧标' && S.transient.noteTagRenaming === false,
    { r2, calls: apiCalls.map(c => c.p), notes: S.data.notes, renaming: S.transient.noteTagRenaming })
}

/* ── BE-10：aiwClose 在 applying 期间保留任务并提示；aiwApply 成功 toast 带撤销、失败不静默吞错 ── */
{
  const fileSrc = read('15d-actions-writing-ai.js')
  const src = `${fileSrc}\nreturn { aiwClose, aiwApply, aiwUndo }`
  const S = {
    data: { project: { id: 'p1' }, notes: [], outline: [] },
    ui: { aiw: { open: true, target: { kind: 'chapter', targetId: 'c1' } } },
    transient: {},
    cache: {},
  }
  const toasts = []
  const renders = { n: 0 }
  const apiCalls = []
  let apiImpl = async () => ({ ok: true })
  const q = new Function(
    'S', 'toast', 'api', 'renderAiWritingPanel', 'confirmDialog', 'setNotesData', 'releaseLiveRichChapterEditors',
    'setOutlineData', 'markOutlineSynced', 'refreshRegions', 'reloadLibDetailNoteFromServer', 'restoreNoteHistoryRequest',
    src,
  )(
    S,
    (msg, kind, opts) => { toasts.push({ msg, kind, opts }) },
    (p, o = {}) => { apiCalls.push({ p, o }); return apiImpl(p, o) },
    () => { renders.n++ },
    async () => true,
    () => {},
    () => {},
    () => {},
    () => {},
    () => {},
    async () => true,
    async () => {},
  )

  // 1) applying 期间关闭面板：任务保留、提示正在写入；silent 不提示
  const applyingTask = { status: 'applying', targetFingerprint: 'fp' }
  S.ui.aiw = { open: true, target: { kind: 'chapter', targetId: 'c1' } }
  S.transient.aiwTask = applyingTask
  toasts.length = 0
  q.aiwClose()
  check('BE-10：applying 期间关面板不丢任务（保留撤销与失败提示入口）并提示正在写入',
    S.transient.aiwTask === applyingTask && S.ui.aiw.open === false && toasts.some(t => /正在写入/.test(t.msg)),
    { same: S.transient.aiwTask === applyingTask, open: S.ui.aiw.open, toasts })
  toasts.length = 0
  S.ui.aiw.open = true
  q.aiwClose({ silent: true })
  check('BE-10：silent 关闭 applying 任务同样保留且不弹提示', S.transient.aiwTask === applyingTask && toasts.length === 0, { same: S.transient.aiwTask === applyingTask, toasts })

  // 2) 流式期间关闭：中止并清空任务
  let aborted = false
  S.ui.aiw.open = true
  S.transient.aiwTask = { status: 'streaming', abortController: { abort: () => { aborted = true } } }
  q.aiwClose({ silent: true })
  check('BE-10：流式期间关闭照常中止请求并清空任务', aborted === true && S.transient.aiwTask === null)

  // 3) aiwApply 成功：toast 带「撤销」动作
  S.transient.aiwTask = {
    status: 'done', actionId: 'a1', target: { kind: 'chapter', targetId: 'c1' }, targetFingerprint: 'fp', text: 'AI 文本',
    applyMode: 'replace', requirement: '', customInstruction: '', applyRequestId: 'req1', undo: null,
  }
  const task = S.transient.aiwTask
  apiImpl = async (p) => {
    if (p.endsWith('/writing-ai/apply')) return { undo: { kind: 'history', noteId: 'n1', entryId: 'e1' }, result: {} }
    if (p.endsWith('/outline')) return { chapters: [], revision: 2 }
    return { project: { id: 'p1' }, notes: [] }
  }
  toasts.length = 0
  await q.aiwApply()
  check('BE-10：写入成功提示带「撤销」动作按钮',
    task.status === 'applied' && toasts.some(t => t.kind === 'ok' && t.opts && t.opts.action && t.opts.action.label === '撤销'),
    { status: task.status, toasts: toasts.map(t => ({ msg: t.msg, action: t.opts && t.opts.action && t.opts.action.label })) })

  // 4) 应用失败且任务已被别处清掉：不静默吞错，仍要 toast 失败原因
  S.transient.aiwTask = {
    status: 'done', actionId: 'a1', target: { kind: 'chapter', targetId: 'c1' }, targetFingerprint: 'fp', text: 'AI 文本',
    applyMode: 'replace', requirement: '', customInstruction: '', applyRequestId: 'req2', undo: null,
  }
  const detached = S.transient.aiwTask
  apiImpl = async () => {
    // 模拟请求在途时任务被别处替换（如重新打开面板 / 清状态）
    S.transient.aiwTask = null
    throw new Error('磁盘写入失败')
  }
  toasts.length = 0
  await q.aiwApply()
  check('BE-10：写入失败且任务已不在当前态时仍弹出失败提示（不静默吞错）',
    detached.error === '磁盘写入失败' && toasts.some(t => t.kind === 'err' && /磁盘写入失败/.test(t.msg)),
    { error: detached.error, toasts })
}

/* ── BE-3：助手流跨项目 / 清空后的迟到帧与收尾隔离 ── */
{
  const S = {
    data: { project: { id: 'p1' } },
    ui: { assistantFull: true },
    transient: {},
    cache: {},
  }
  const assistantV2State = {
    controller: null, runToken: null, open: true, projectId: 'p1', workspace: { revision: 1 }, busy: 'send', draft: '草稿',
    streamingText: '', liveTrace: [], liveRefs: [], lastReceipt: null,
  }
  const zSrc = `${read('19z-ai-workspace.js')}\nreturn { assistantV2ClearState, assistantV2SameProject }`
  const z = new Function('S', 'assistantV2State', zSrc)(S, assistantV2State)
  let aborted = false
  const ctl = { abort: () => { aborted = true } }
  assistantV2State.controller = ctl
  assistantV2State.runToken = {}
  z.assistantV2ClearState()
  check('BE-3：ClearState 先中止在途流并清掉 controller / runToken（换项目或关工作区后旧流失效）',
    aborted === true && assistantV2State.controller === null && assistantV2State.runToken === null && assistantV2State.busy === '' && assistantV2State.streamingText === '' && assistantV2State.projectId === '',
    { aborted, controller: assistantV2State.controller, runToken: assistantV2State.runToken, busy: assistantV2State.busy, projectId: assistantV2State.projectId })

  // onEvent 只认自己这一路流：ClearState 之后迟到的 delta / done / refs 一律丢弃
  const S2 = { data: { project: { id: 'p1' } }, ui: {}, transient: {}, cache: {} }
  const st2 = { controller: null, runToken: { t: 1 }, open: true, projectId: 'p1', workspace: { revision: 1 }, busy: 'send', draft: 'q', streamingText: '', liveTrace: [], liveRefs: [] }
  const z2 = new Function('S', 'assistantV2State', zSrc)(S2, st2)
  let streamCtlObj = null
  const hSrc = `${read('19zh-ai-studio-center.js')}\nreturn { assistantV2CollectChatStream }`
  const h = new Function(
    'S', 'assistantV2State', 'assistantV2SameProject', 'assistantV2PaintLive', 'assistantV2PaintTraceLive', 'streamAssistantChatRequest',
    hSrc,
  )(
    S2, st2, z2.assistantV2SameProject, () => {}, () => {},
    (pid, payload, signal, onEvent) => new Promise((resolve, reject) => { streamCtlObj = { pid, payload, signal, onEvent, resolve, reject } }),
  )
  const pStream = h.assistantV2CollectChatStream('p1', { q: 'test' }, st2)
  const ctl2 = st2.controller
  streamCtlObj.onEvent({ type: 'delta', text: '前半段' })
  const beforeClear = st2.streamingText
  z2.assistantV2ClearState()
  streamCtlObj.onEvent({ type: 'delta', text: '迟到帧' })
  streamCtlObj.onEvent({ type: 'refs', refs: [{ sourceId: 'ghost' }] })
  streamCtlObj.onEvent({ type: 'done', text: '迟到完整回答', displayText: '迟到完整回答', sources: [{ sourceId: 'ghost' }] })
  check('BE-3：ClearState 之后迟到的 delta / refs / done 帧不写回已清空的助手状态（跨项目不泄漏）',
    beforeClear === '前半段' && st2.streamingText === '' && st2.liveRefs.length === 0 && ctl2.signal.aborted === true,
    { beforeClear, streamingText: st2.streamingText, refs: st2.liveRefs, aborted: ctl2.signal.aborted })
  const ae = new Error('aborted'); ae.name = 'AbortError'
  streamCtlObj.reject(ae)
  const streamRes = await pStream
  check('BE-3：被清空的旧流按 aborted 收尾，不把迟到回答当完整结果返回',
    streamRes && streamRes.aborted === true && streamRes.finalText === '（已停止生成）' && st2.controller === null,
    streamRes)
}
{
  // assistantV2Send 的 runToken 归属：旧一轮收尾时不能清掉新一轮的 busy / runToken
  const S = { data: { project: { id: 'p1' } }, ui: {}, transient: {}, cache: {} }
  const assistantV2State = { projectId: 'p1', workspace: { revision: 1, sessions: [{ id: 's1', messages: [] }], activeSessionId: 's1' }, draft: '第一问', busy: '', error: '', notice: '', streamingText: '', liveTrace: [], liveRefs: [], attachments: [], scrollTop: 0, liveStick: true, lastReceipt: null }
  let collectDeferred = null
  const sendSrc = `${read('19z1-ai-workspace.js')}\nreturn { assistantV2Send }`
  const q = new Function(
    'S', 'assistantV2State', 'toast', 'render', 'requireModel', 'assistantV2CurrentObject', 'assistantV2ActiveSession',
    'assistantSessionContextOptions', 'assistantScopeSourceItems', 'assistantWritingContextItems', 'postAssistantMessageRequest',
    'fetchAssistantWorkspaceRequest', 'assistantV2EnsureServerSession', 'assistantV2ChatPayload', 'assistantV2CollectChatStream',
    'assistantV2ResearchPoints', 'createAssistantArtifactRequest',
    sendSrc,
  )(
    S, assistantV2State, () => {}, () => {}, () => true,
    () => ({ kind: 'chapter', targetId: 'c1' }),
    () => assistantV2State.workspace.sessions[0],
    () => ({ writing: false, webSearch: false }),
    () => [], () => [],
    async () => ({ message: { id: 'm1', turnId: 't1' }, workspace: assistantV2State.workspace }),
    async () => null, async () => null,
    () => ({ mode: 'workspace' }),
    () => new Promise(r => { collectDeferred = r }),
    () => [], async () => ({ workspace: assistantV2State.workspace }),
  )
  const pSend = q.assistantV2Send()
  for (let i = 0; i < 20 && !collectDeferred; i++) await tick()
  const oldToken = assistantV2State.runToken
  check('BE-3：发送进入流式阶段并绑定了本轮 runToken', !!oldToken && assistantV2State.busy === 'send', { busy: assistantV2State.busy })
  // 模拟 ClearState 后同一项目马上发起新一轮
  assistantV2State.runToken = null
  assistantV2State.busy = ''
  const newToken = { t: 2 }
  assistantV2State.runToken = newToken
  assistantV2State.busy = 'send'
  collectDeferred({ finalText: '旧回答', invalidCitations: [], aborted: false, trace: [], refs: [] })
  await pSend
  check('BE-3：旧一轮 send 收尾时不抢清新一轮的 busy / runToken',
    assistantV2State.busy === 'send' && assistantV2State.runToken === newToken && assistantV2State.runToken !== oldToken,
    { busy: assistantV2State.busy, sameNew: assistantV2State.runToken === newToken })
  // 正常收尾：同一轮 token 才负责清理
  assistantV2State.runToken = null
  assistantV2State.busy = ''
  assistantV2State.draft = '第二问'
  assistantV2State.workspace = { revision: 2, sessions: [{ id: 's2', messages: [] }], activeSessionId: 's2' }
  collectDeferred = null
  const p2 = q.assistantV2Send()
  for (let i = 0; i < 20 && !collectDeferred; i++) await tick()
  collectDeferred({ finalText: '新回答', invalidCitations: [], aborted: false, trace: [], refs: [] })
  await p2
  check('BE-3：本轮正常收尾后清空 busy / runToken', assistantV2State.busy === '' && assistantV2State.runToken === null, { busy: assistantV2State.busy, token: assistantV2State.runToken })
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient async race ok（${total} 项）`)