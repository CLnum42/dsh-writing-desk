// 回归测试（纯 Node）：客户端异步竞态修复（BE-4 文献同步陈旧回写、BE-9 标签重命名可重入、BE-10 AI 写作写入期间关面板吞错）。
//
// 运行：node scripts/client-async-race-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { trZh } from './i18n-zh-test-util.mjs'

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
  const refreshCalls = []
  let apiImpl = async () => ({ ok: true })
  const q = new Function(
    'S', 'toast', 'api', 'refreshMaterialViews', 'openRefSyncResultModal', 'refSyncChangeTotal', 'REF_OVERRIDE_FIELD_LABELS', 'REF_OVERRIDE_FIELD_ORDER', 'tr',
    src,
  )(
    S,
    (msg, kind) => { toasts.push({ msg, kind }) },
    (p, o = {}) => { apiCalls.push({ p, o }); return apiImpl(p, o) },
    opts => { refreshCalls.push(opts) },
    () => {},
    () => 0,
    {},
    [],
    trZh,
  )

  // 正常同步：同项目时照常写回
  let release = null
  apiImpl = async () => { await new Promise(r => { release = r }); return { refs: [{ key: 'r1' }], count: 1, lastSyncAt: 't1', changes: null } }
  const p0 = q.syncRefsFromZotero()
  await tick()
  release()
  await p0
  check('BE-4：同项目同步正常写回文献与 lastSyncAt', S.data.refs.length === 1 && S.data.refs[0].key === 'r1' && S.data.project.lastSyncAt === 't1' && S.transient._syncingRefs === false, { refs: S.data.refs, lastSyncAt: S.data.project.lastSyncAt })
  check('文献同步后走素材级刷新并补刷章节引用（不整块重建 ② 中栏）', refreshCalls.length === 1 && refreshCalls[0] && refreshCalls[0].citations === true, refreshCalls)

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
    'S', 'toast', 'api', 'flushLibDetailNote', 'refreshRegion', 'refreshChapterView', 'refreshMaterialViews', 'replaceNoteSummary', 'syncLibDetailNoteTags', 'tr',
    src,
  )(
    S,
    (msg, kind) => { toasts.push({ msg, kind }) },
    (p, o = {}) => { apiCalls.push({ p, o }); return apiImpl(p, o) },
    async () => true,
    () => {},
    () => {},
    () => {},
    (id, note) => { const n = lookup(id); if (n) Object.assign(n, note) },
    (id, tags) => { const n = lookup(id); if (n) n.tags = tags },
    trZh,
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
  const stateSrc = read('15d1-aiw-target-state.js')
  const src = `const rootEl = null\nconst findChapter = () => null\nconst clearRichEditorAiwHighlight = () => false\nconst setRichEditorAiwHighlight = () => false\nconst scrollRichEditorVisibleOffset = () => false\n${stateSrc}\n${read('15d2-aiw-body-anchor.js')}\n${fileSrc}\nreturn { aiwClose, aiwApply, aiwUndo }`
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
    'S', 'toast', 'api', 'flushSave', 'flushLibDetailNote', 'outlineHasPendingChanges', 'renderAiWritingPanel', 'confirmDialog', 'setNotesData', 'releaseLiveRichChapterEditors',
    'setOutlineData', 'markOutlineSynced', 'refreshRegions', 'reloadLibDetailNoteFromServer', 'restoreNoteHistoryRequest',
    'tr',
    src,
  )(
    S,
    (msg, kind, opts) => { toasts.push({ msg, kind, opts }) },
    (p, o = {}) => { apiCalls.push({ p, o }); return apiImpl(p, o) },
    async () => true,
    async () => true,
    () => false,
    () => { renders.n++ },
    async () => true,
    () => {},
    () => {},
    () => {},
    () => {},
    () => {},
    async () => true,
    async () => {},
    trZh,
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
  const z = new Function('S', 'assistantV2State', 'tr', zSrc)(S, assistantV2State, trZh)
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
  const z2 = new Function('S', 'assistantV2State', 'tr', zSrc)(S2, st2, trZh)
  let streamCtlObj = null
  const hSrc = `${read('19zh-ai-studio-center.js')}\nreturn { assistantV2CollectChatStream }`
  const h = new Function(
    'S', 'assistantV2State', 'assistantV2SameProject', 'assistantV2PaintLive', 'assistantV2PaintTraceLive', 'streamAssistantChatRequest', 'tr',
    hSrc,
  )(
    S2, st2, z2.assistantV2SameProject, () => {}, () => {},
    (pid, payload, signal, onEvent) => new Promise((resolve, reject) => { streamCtlObj = { pid, payload, signal, onEvent, resolve, reject } }),
    trZh,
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
    'S', 'assistantV2State', 'toast', 'render', 'requireModel', 'assistantV2DefaultObject', 'assistantV2CurrentObject', 'assistantV2ActiveSession',
    'assistantSessionContextOptions', 'assistantScopeSourceItems', 'assistantWritingContextItems', 'postAssistantMessageRequest',
    'fetchAssistantWorkspaceRequest', 'assistantV2EnsureServerSession', 'assistantV2ChatPayload', 'assistantV2CollectChatStream',
    'assistantV2ResearchPoints', 'createAssistantArtifactRequest', 'tr',
    sendSrc,
  )(
    S, assistantV2State, () => {}, () => {}, () => true,
    () => ({ kind: 'chapter', targetId: 'c1' }),
    () => ({ kind: 'chapter', targetId: 'c1' }),
    () => assistantV2State.workspace.sessions[0],
    () => ({ writing: false, webSearch: false }),
    () => [], () => [],
    async () => ({ message: { id: 'm1', turnId: 't1' }, workspace: assistantV2State.workspace }),
    async () => null, async () => null,
    () => ({ mode: 'workspace' }),
    () => new Promise(r => { collectDeferred = r }),
    () => [], async () => ({ workspace: assistantV2State.workspace }), trZh,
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

/* ── SYNC-1 / SYNC-2：AI 写回前落盘、在途继续编辑不整棵覆盖、撤销带写后基线 ── */
{
  const src = `const rootEl = null\nconst findChapter = () => null\nconst clearRichEditorAiwHighlight = () => false\nconst setRichEditorAiwHighlight = () => false\nconst scrollRichEditorVisibleOffset = () => false\nconst richDocToPlainText = () => ''\nconst markdownToRichDoc = () => ({})\n${read('15d1-aiw-target-state.js')}\n${read('15d2-aiw-body-anchor.js')}\n${read('15d-actions-writing-ai.js')}\nreturn { aiwApply, aiwUndo }`
  const S = {
    data: { project: { id: 'p1' }, notes: [], outline: [], outlineRevision: 3 },
    ui: { aiw: { open: true, target: { kind: 'chapter', targetId: 'c1' } } },
    transient: {},
    cache: {},
  }
  const toasts = []
  const apiCalls = []
  let apiImpl = async () => ({ ok: true })
  let flushSaveOk = true
  let flushNoteOk = true
  let pendingOutline = false
  let setOutlineCalls = 0
  let confirmCalls = []
  let confirmResult = true
  let lastRestoreHistory = null
  const q = new Function(
    'S', 'toast', 'api', 'flushSave', 'flushLibDetailNote', 'outlineHasPendingChanges', 'renderAiWritingPanel', 'confirmDialog', 'setNotesData', 'releaseLiveRichChapterEditors',
    'setOutlineData', 'markOutlineSynced', 'refreshRegions', 'reloadLibDetailNoteFromServer', 'restoreNoteHistoryRequest',
    'tr',
    src,
  )(
    S,
    (msg, kind, opts) => { toasts.push({ msg, kind, opts }) },
    (p, o = {}) => { apiCalls.push({ p, o }); return apiImpl(p, o) },
    async () => flushSaveOk,
    async () => flushNoteOk,
    () => pendingOutline,
    () => {},
    async opts => { confirmCalls.push(opts); return confirmResult },
    () => {},
    () => {},
    () => { setOutlineCalls++; S.data.outline = [{ id: 'srv_new', title: '服务器版' }] },
    () => {},
    () => {},
    async () => true,
    async (...args) => { lastRestoreHistory = args },
    trZh,
  )
  const baseTask = extra => ({
    status: 'done', actionId: 'a1', target: { kind: 'chapter', targetId: 'c1' }, targetFingerprint: 'fp', text: 'AI 文本',
    applyMode: 'replace', requirement: '', customInstruction: '', applyRequestId: 'r1', undo: null, ...extra,
  })
  // 1) 写前落盘失败：不发送 apply 请求，保留本地修改并报错
  S.transient.aiwTask = baseTask()
  flushSaveOk = false
  apiCalls.length = 0
  toasts.length = 0
  await q.aiwApply()
  check('SYNC-1：写前保存失败时不发 AI 写入请求，任务回到可重试并提示失败',
    !apiCalls.some(c => c.p.includes('/writing-ai/apply')) && S.transient.aiwTask.status === 'done' && /尚未保存成功/.test(S.transient.aiwTask.error || '') && toasts.some(t => t.kind === 'err'),
    { calls: apiCalls, status: S.transient.aiwTask.status, error: S.transient.aiwTask.error, toasts })
  flushSaveOk = true

  // 2) apply 在途期间本地又改了正文：刷新时保留本地，不 GET outline 覆盖，不标已同步
  S.transient.aiwTask = baseTask({ applyRequestId: 'r2' })
  const task2 = S.transient.aiwTask
  pendingOutline = true
  apiCalls.length = 0
  toasts.length = 0
  setOutlineCalls = 0
  apiImpl = async p => {
    if (p.endsWith('/writing-ai/apply')) return { undo: { kind: 'history', noteId: 'n1', entryId: 'e1', afterUpdatedAt: 'u1' }, result: {} }
    if (p.endsWith('/outline')) return { chapters: [{ id: 'srv_new', title: '服务器版' }], revision: 9 }
    return { project: { id: 'p1' }, notes: [] }
  }
  await q.aiwApply()
  check('SYNC-1：写入在途继续编辑大纲 → 刷新保留本地且不推进基线（下次保存走冲突确认）',
    task2.status === 'applied' && pendingOutline === true &&
      !apiCalls.some(c => c.p.endsWith('/outline')) && setOutlineCalls === 0 &&
      S.data.outline.every(n => n.id !== 'srv_new') && toasts.some(t => t.kind === 'warn' && /保留/.test(t.msg)),
    { calls: apiCalls.map(c => c.p), setOutlineCalls, outline: S.data.outline, toasts })

  // 3) version 撤销：restore-part 带应用后写回的 expectedRestoreHash
  pendingOutline = false
  S.transient.aiwTask = baseTask({ status: 'applied', target: { kind: 'chapter', targetId: 'c1' }, undo: { kind: 'version', versionId: 'v_ai', chapterId: 'c1', scope: 'chapter', afterHash: 'hash-after-ai' } })
  apiCalls.length = 0
  apiImpl = async p => {
    if (p.endsWith('/restore-part')) return {}
    if (p.endsWith('/outline')) return { chapters: [], revision: 4 }
    return { project: { id: 'p1' }, notes: [] }
  }
  await q.aiwUndo()
  const partCall = apiCalls.find(c => c.p.endsWith('/restore-part'))
  check('SYNC-2：AI 撤销按章/规划恢复时携带写后 expectedRestoreHash',
    !!partCall && partCall.o.method === 'POST' && partCall.o.body.expectedRestoreHash === 'hash-after-ai' && S.transient.aiwTask.status === 'undone',
    partCall && partCall.o.body)

  // 4) history 撤销：恢复笔记带 baseUpdatedAt
  S.transient.aiwTask = baseTask({ status: 'applied', target: { kind: 'note', targetId: 'n1' }, undo: { kind: 'history', noteId: 'n1', entryId: 'e1', afterUpdatedAt: 'updated-after-ai' } })
  lastRestoreHistory = null
  apiImpl = async p => p.includes('/notes?summary=1') ? { notes: [] } : { project: { id: 'p1' } }
  await q.aiwUndo()
  check('SYNC-2：AI 撤销恢复笔记历史时携带写后 baseUpdatedAt',
    !!lastRestoreHistory && lastRestoreHistory[2] === 'e1' && lastRestoreHistory[3] && lastRestoreHistory[3].baseUpdatedAt === 'updated-after-ai',
    lastRestoreHistory)

  // 5) trash 撤销：DELETE 先带写后基线；冲突后确认再删，不静默删掉后来编辑过的笔记
  let delCalls = 0
  S.transient.aiwTask = baseTask({ status: 'applied', target: { kind: 'note', targetId: 'n1' }, undo: { kind: 'trash', noteId: 'n_ai_new', afterUpdatedAt: 'trash-updated' } })
  apiCalls.length = 0
  confirmCalls = []
  confirmResult = true
  delCalls = 0
  apiImpl = async (p, o) => {
    if (p.includes('/notes/n_ai_new') && o.method === 'DELETE') {
      delCalls++
      if (delCalls === 1) { const e = new Error('笔记在写入后已被修改'); e.code = 'NOTE_CONFLICT'; throw e }
      return {}
    }
    if (p.includes('/notes?summary=1')) return { notes: [] }
    return { project: { id: 'p1' } }
  }
  toasts.length = 0
  await q.aiwUndo()
  const dels = apiCalls.filter(c => c.p.includes('/notes/n_ai_new') && c.o.method === 'DELETE')
  check('SYNC-2：撤销 AI 新建笔记先校验 updatedAt，冲突时二次确认后才不带基线删除',
    dels.length === 2 && dels[0].o.body && dels[0].o.body.baseUpdatedAt === 'trash-updated' && !(dels[1].o.body && dels[1].o.body.baseUpdatedAt !== undefined) &&
      confirmCalls.length === 1 && /又被编辑过/.test(confirmCalls[0].message || '') && S.transient.aiwTask.status === 'undone',
    { dels: dels.map(d => d.o), confirmCalls: confirmCalls.length, status: S.transient.aiwTask.status })
}

/* ── SYNC-3：整书恢复撤销带 expectedRevision，冲突不覆盖 ── */
{
  const src = `${read('15e-ai-preview-undo.js')}\nreturn { undoAiApply }`
  const S = { data: { project: { id: 'p1' }, outline: [], outlineRevision: 1, versions: [] }, ui: { mode: 'chapter' }, transient: {} }
  const toasts = []
  const apiCalls = []
  let apiImpl = async () => ({ chapters: [], revision: 9, versions: [] })
  const q = new Function(
    'S', 'toast', 'api', 'flushSave', 'releaseLiveRichChapterEditors', 'setOutlineData', 'clearWordCountCache',
    'markOutlineSynced', 'setSaveState', 'flatten', 'findChapter', 'refreshChapterView', 'boardRefresh', 'boardPlanPaintChrome', 'refreshRichCitationsInDom',
    'tr',
    src,
  )(
    S,
    (msg, kind) => { toasts.push({ msg, kind }) },
    (p, o = {}) => { apiCalls.push({ p, o }); return apiImpl(p, o) },
    async () => true,
    () => {}, () => {}, () => {}, () => {}, () => {}, () => [],
    () => null, () => {}, () => {}, () => {}, () => {},
    trZh,
  )
  await q.undoAiApply('v_ai', 'c1', 7)
  const call = apiCalls.find(c => c.p.includes('/versions/v_ai/restore'))
  check('SYNC-3：预览应用后的整书撤销带上应用完成时的 expectedRevision',
    !!call && call.o.method === 'POST' && call.o.body && call.o.body.expectedRevision === 7 && S.data.outlineRevision === 9,
    call && call.o.body)
  apiImpl = async () => { const e = new Error('项目内容在确认后已发生变化'); e.code = 'VERSION_RESTORE_CONFLICT'; throw e }
  toasts.length = 0
  await q.undoAiApply('v_ai', 'c1', 8)
  check('SYNC-3：撤销遇到 VERSION_RESTORE_CONFLICT 时明确提示取消，不静默覆盖',
    toasts.some(t => t.kind === 'warn' && /撤销已取消/.test(t.msg) && /发生变化/.test(t.msg)), toasts)
}
check('SYNC-3：局部恢复撤销与全书替换撤销同源带上写后 expectedRevision 与冲突提示',
  /vcmpUndoPartial\(beforeVersionId, expectedRevision\)/.test(read('16b-version-compare.js'))
  && /vcmpUndoPartial\(r\.beforeVersionId, r\.revision\)/.test(read('16b-version-compare.js'))
  && /typeof expectedRevision === 'number' \? \{ expectedRevision \}/.test(read('16b-version-compare.js'))
  && /undoBookReplace\(snapshotId, projectId, expectedRevision\)/.test(read('20e-book-search.js'))
  && /undoBookReplace\(undoId, pidNow, res\.revision\)/.test(read('20e-book-search.js'))
  && /VERSION_RESTORE_CONFLICT/.test(read('20e-book-search.js')))

/* ── SYNC-6：模型切换乐观更新失败回滚；迟到旧响应不覆盖新选择 ── */
{
  const src = `${read('19k-ai-popover.js')}\nreturn { buildAiModelSelect }`
  const models = [{ provider: 'p1', model: 'm1', name: 'M1' }, { provider: 'p2', model: 'm2', name: 'M2' }]
  const modelValue = m => `${m.provider}/${m.model}`
  const h = (tag, attrs) => ({
    tag, attrs, listeners: {}, value: '', title: '',
    addEventListener(t, fn) { this.listeners[t] = fn },
  })
  const S = {
    data: { project: { id: 'p1', model: { provider: 'p1', model: 'm1' } }, models },
    ui: { model: { provider: 'p1', model: 'm1' } }, transient: {}, cache: {},
  }
  const prefs = []
  const toasts = []
  let patchImpl = async (pid, model) => ({ project: { id: pid, model: { ...model } } })
  const q = new Function('h', 'modelValue', 'S', 'saveModelPref', 'updateProjectModelRequest', 'refreshRegion', 'toast', 'tr', src)(
    h, modelValue, S,
    m => prefs.push(m ? `${m.provider}/${m.model}` : ''),
    (pid, model) => patchImpl(pid, model),
    () => {},
    (msg, kind) => toasts.push({ msg, kind }),
    trZh,
  )
  const sel = q.buildAiModelSelect('t', {}, () => {})
  sel.value = 'p2/m2'
  await sel.listeners.change()
  check('SYNC-6：模型切换成功用服务端 project 同步 S.data.project 与偏好',
    S.ui.model.model === 'm2' && S.data.project.model.model === 'm2' && prefs.at(-1) === 'p2/m2' && toasts.length === 0,
    { ui: S.ui.model, project: S.data.project.model, prefs, toasts })
  patchImpl = async () => { throw new Error('服务端保存失败') }
  sel.value = 'p1/m1'
  await sel.listeners.change()
  check('SYNC-6：模型切换服务端失败时回滚本地模型与偏好并提示，不留下前后端分叉',
    S.ui.model.model === 'm2' && prefs.at(-1) === 'p2/m2' && toasts.some(t => t.kind === 'err' && /模型切换未保存/.test(t.msg)),
    { ui: S.ui.model, prefs, toasts })

  // 快速连续选择：第一选择迟到成功，不能把已切到第二选择的界面/项目模型改回旧值
  let releaseFirst = null
  patchImpl = (pid, model) => model.model === 'm1'
    ? new Promise(r => { releaseFirst = () => r({ project: { id: pid, model: { ...model } } }) })
    : Promise.resolve({ project: { id: pid, model: { ...model } } })
  sel.value = 'p2/m2'
  await sel.listeners.change()
  sel.value = 'p1/m1'
  const pFirst = sel.listeners.change()
  sel.value = 'p2/m2'
  await sel.listeners.change()
  releaseFirst()
  await pFirst
  check('SYNC-6：迟到的旧模型响应不覆盖当前选择与项目模型',
    S.ui.model.model === 'm2' && S.data.project.model.model === 'm2', { ui: S.ui.model, project: S.data.project.model })
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient async race ok（${total} 项）`)