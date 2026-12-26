/**
 * R2：项目级 AI 工作区纯函数测试。
 * 覆盖：空文档、会话生命周期、跨视图对象快照、参考回执、成果状态机、限额与外部输入净化。
 */
import {
  ASSISTANT_WORKSPACE_SCHEMA,
  WORKSPACE_SESSIONS_LIMIT,
  WORKSPACE_MESSAGES_LIMIT,
  WORKSPACE_ARTIFACTS_LIMIT,
  normalizeAssistantWorkspace,
  normalizeWorkspaceObject,
  normalizeContextRef,
  normalizePinRef,
  updateAssistantMessage,
  deleteAssistantMessage,
  WORKSPACE_PINS_LIMIT,
  createAssistantSession,
  updateAssistantSession,
  deleteAssistantSession,
  appendAssistantMessage,
  createAssistantArtifact,
  updateAssistantArtifact,
  deleteAssistantArtifact,
  deriveArtifactStatus,
  normalizeScopePatch,
} from '../src/assistant-workspace.js'
import { WORKSPACE_SCOPE_LIMIT, WORKSPACE_SCOPE_READ_LIMIT } from '../src/assistant-workspace-schema.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

const t0 = '2026-12-21T12:00:00.000Z'
const t1 = '2026-12-21T12:01:00.000Z'
const t2 = '2026-12-21T12:02:00.000Z'
const t3 = '2026-12-21T12:03:00.000Z'

{
  const empty = normalizeAssistantWorkspace(null)
  check('空文档：返回固定 schema / revision=0 / 空会话与成果',
    empty.schema === ASSISTANT_WORKSPACE_SCHEMA && empty.revision === 0 && empty.activeSessionId === ''
      && Array.isArray(empty.sessions) && empty.sessions.length === 0 && empty.artifacts.length === 0)
}

{
  let a = createAssistantSession(normalizeAssistantWorkspace(null), { title: '章节讨论', id: 'as_a' }, { now: t0 })
  check('创建会话：默认成为 activeSessionId，revision 递增', a.session.id === 'as_a' && a.workspace.activeSessionId === 'as_a'
    && a.workspace.revision === 1 && a.session.title === '章节讨论')

  a = { workspace: updateAssistantSession(a.workspace, 'as_a', { title: '引言写作' }, { now: t1 }), session: null }
  check('重命名会话：标题更新，updatedAt / revision 前进', a.workspace.sessions[0].title === '引言写作'
    && a.workspace.sessions[0].updatedAt === t1 && a.workspace.revision === 2)

  let b = createAssistantSession(a.workspace, { title: '大纲讨论' }, { now: t2 })
  const secondId = b.session.id
  check('第二个会话可创建且成为 active', b.workspace.activeSessionId === secondId && b.workspace.sessions.length === 2)

  b = { workspace: updateAssistantSession(b.workspace, 'as_a', { active: true }, { now: t3 }), session: null }
  check('同一个项目可切换活动会话', b.workspace.activeSessionId === 'as_a' && b.workspace.revision === 4)

  // 三种视图对象作为同一会话中的三轮，不串对象。
  const m1 = appendAssistantMessage(b.workspace, 'as_a', {
    role: 'user', id: 'm_chapter', content: '看这一节',
    turn: { id: 'turn_ch', object: { kind: 'chapter', targetId: 'c1', title: '一、引言', pathAtTime: '一、引言', baseFingerprint: 'fp_ch1' } },
  }, { now: t0 })
  const m2 = appendAssistantMessage(m1.workspace, 'as_a', {
    role: 'user', id: 'm_note', content: '看这条笔记',
    turn: { id: 'turn_note', object: { kind: 'note', targetId: 'n1', title: '访谈笔记', baseFingerprint: 'fp_n1' } },
  }, { now: t1 })
  const m3 = appendAssistantMessage(m2.workspace, 'as_a', {
    role: 'user', id: 'm_full', content: '先通读全文',
    turn: { id: 'turn_full', object: { kind: 'full', title: '全文', baseFingerprint: 'fp_full' } },
    refs: [
      { sourceType: 'note', sourceId: 'n1', title: '访谈笔记', locator: '段 2', excerpt: '这是实际送入的摘录。', mode: 'retrieved', included: true },
      { sourceType: 'ref', sourceId: 'r1', title: '某文献', locator: 'p. 12', excerpt: '这条不进上下文。', mode: 'omitted', included: false, omitReason: 'budget' },
      { sourceType: 'fileChunk', sourceId: 'f1', chunkId: '0', excerpt: '文件段落', mode: 'fixed', included: true },
    ],
  }, { now: t2 })
  const msgs = m3.workspace.sessions.find(s => s.id === 'as_a').messages
  check('同一会话保存三种 object 快照（章节 / 笔记 / 全文），旧对象不被后续对象改写',
    msgs.length === 3 && msgs[0].turn.object.kind === 'chapter' && msgs[0].turn.object.targetId === 'c1'
      && msgs[1].turn.object.kind === 'note' && msgs[1].turn.object.targetId === 'n1'
      && msgs[2].turn.object.kind === 'full' && msgs[2].turn.object.baseFingerprint === 'fp_full')
  check('会话更新时间和 revision 随消息前进', m3.workspace.sessions.find(s => s.id === 'as_a').updatedAt === t2 && m3.workspace.revision > b.workspace.revision)
  const refs = msgs[2].refs
  check('ContextRef：保存精确摘录 / 哈希 / 字数，included / omitted 状态明确',
    refs.length === 3 && refs[0].sourceType === 'note' && refs[0].included === true && refs[0].mode === 'retrieved'
      && refs[0].chars === refs[0].excerpt.length && refs[0].excerptHash.length === 64
      && refs[1].included === false && refs[1].mode === 'omitted' && refs[1].omitReason === 'budget'
      && refs[2].chunkId === '0')

  const assistant = appendAssistantMessage(m3.workspace, 'as_a', { role: 'assistant', content: '先给判断。', turnId: 'turn_full', status: 'done' }, { now: t3 })
  check('助手消息随 turnId 归属同一轮，不丢失对象快照', assistant.message.role === 'assistant' && assistant.message.turnId === 'turn_full'
    && assistant.workspace.sessions.find(s => s.id === 'as_a').messages.length === 4)

  const artifact = createAssistantArtifact(assistant.workspace, {
    id: 'art_review', sessionId: 'as_a', type: 'review_report', title: '本节审阅报告',
    payload: { summary: '三条问题', __proto__: { polluted: true }, safe: ['a'] },
    refs: [{ sourceType: 'note', sourceId: 'n1', excerpt: '证据摘录', included: true }],
    items: [
      { id: 'i1', status: 'pending', target: { documentType: 'chapterDraft', documentId: 'c1' }, before: '旧句', after: '新句' },
      { id: 'i2', status: 'pending', target: { documentType: 'chapterDraft', documentId: 'c1' }, before: '旧二', after: '新二' },
    ],
  }, { now: t3 })
  check('创建成果：ready 状态、items / refs 保存，payload 的原型键被剔除',
    artifact.artifact.status === 'ready' && artifact.artifact.items.length === 2 && artifact.artifact.refs.length === 1
      && artifact.artifact.payload.summary === '三条问题' && !Object.prototype.hasOwnProperty.call(artifact.artifact.payload, '__proto__')
      && artifact.workspace.artifacts.length === 1)

  const partial = updateAssistantArtifact(artifact.workspace, 'art_review', {
    items: artifact.artifact.items.map((it, i) => i === 0 ? { ...it, status: 'applied' } : it),
  }, { now: t3 })
  check('成果状态机：一项已应用 + 一项待处理 → partially_applied，version 递增',
    partial.artifact.status === 'partially_applied' && partial.artifact.version === 2)
  check('deriveArtifactStatus：全部 applied / 全 rejected / 含 stale 的派生结果',
    deriveArtifactStatus([{ status: 'applied' }, { status: 'applied' }]) === 'applied'
      && deriveArtifactStatus([{ status: 'rejected' }, { status: 'rejected' }]) === 'rejected'
      && deriveArtifactStatus([{ status: 'applied' }, { status: 'stale' }]) === 'stale')
  const stale = updateAssistantArtifact(partial.workspace, 'art_review', { status: 'stale' }, { now: t3 })
  check('成果可标 stale（过期）', stale.artifact.status === 'stale' && stale.workspace.artifacts[0].status === 'stale')

  let invalidType = ''
  try { createAssistantArtifact(artifact.workspace, { sessionId: 'as_a', type: 'not_a_type', payload: {} }, { now: t3 }) } catch (e) { invalidType = e.code }
  check('成果类型白名单：未知 type 被拒绝', invalidType === 'ASSISTANT_ARTIFACT_INVALID', invalidType)

  let missingSession = ''
  try { createAssistantArtifact(artifact.workspace, { sessionId: 'missing', type: 'answer', payload: {} }, { now: t3 }) } catch (e) { missingSession = e.code }
  check('成果必须属于存在的会话', missingSession === 'ASSISTANT_SESSION_NOT_FOUND', missingSession)

  const deleted = deleteAssistantArtifact(partial.workspace, 'art_review', { now: t3 })
  check('deleteAssistantArtifact 只删指定成果', deleted.artifacts.length === 0 && deleted.revision > partial.workspace.revision)

  const afterDelete = deleteAssistantSession(artifact.workspace, 'as_a', { now: t3 })
  check('删除活动会话：其成果一并删除，activeSessionId 落到剩余会话',
    afterDelete.sessions.length === 1 && afterDelete.sessions[0].id === secondId && afterDelete.activeSessionId === secondId
      && afterDelete.artifacts.length === 0)
}

{
  check('对象类型白名单：未知 kind / 缺 targetId / 空章选择均不进入工作区',
    normalizeWorkspaceObject({ kind: 'invented', targetId: 'x' }) === null
      && normalizeWorkspaceObject({ kind: 'chapter' }) === null
      && normalizeWorkspaceObject({ kind: 'selection', targetId: 'c1' }) === null)
  check('selection 对象保留起止与摘录',
    normalizeWorkspaceObject({ kind: 'selection', targetId: 'c1', selection: { start: 3, end: 8, excerpt: '五字摘录呀' } }).selection.end === 8)
  check('chapters / note-group 支持一组 id 并去重',
    normalizeWorkspaceObject({ kind: 'chapters', targetIds: ['c1', 'c2', 'c1'] }).targetIds.join(',') === 'c1,c2'
      && normalizeWorkspaceObject({ kind: 'note-group' }) === null)
}

{
  const ws = normalizeAssistantWorkspace({
    schema: 1, revision: 7, activeSessionId: 's1',
    sessions: [{
      id: 's1', title: '限额', createdAt: t0, updatedAt: t0,
      messages: Array.from({ length: WORKSPACE_MESSAGES_LIMIT + 5 }, (_, i) => ({ id: 'm' + i, role: 'user', content: 'x' + i, at: t0 })),
    }],
    artifacts: [],
  }, { now: t0 })
  check('单会话消息上限：只保留最近 WORKSPACE_MESSAGES_LIMIT 条（500）', ws.sessions[0].messages.length === WORKSPACE_MESSAGES_LIMIT
    && ws.sessions[0].messages[0].id === 'm5' && ws.sessions[0].messages.at(-1).id === ('m' + (WORKSPACE_MESSAGES_LIMIT + 4)))

  let big = normalizeAssistantWorkspace(null)
  for (let i = 0; i < WORKSPACE_SESSIONS_LIMIT; i++) {
    big = createAssistantSession(big, { title: 's' + i }, { id: 's_' + i, now: t0 }).workspace
  }
  let limitCode = ''
  try { createAssistantSession(big, { title: 'overflow' }, { now: t1 }) } catch (e) { limitCode = e.code }
  check('会话上限：超出 WORKSPACE_SESSIONS_LIMIT（200）的新会话被拒绝且不破坏原文档', big.sessions.length === WORKSPACE_SESSIONS_LIMIT && limitCode === 'ASSISTANT_WORKSPACE_SESSION_LIMIT', limitCode)

  const manyArts = normalizeAssistantWorkspace({
    schema: 1, revision: 1, activeSessionId: 's',
    sessions: [{ id: 's', title: '成果限额', createdAt: t0, updatedAt: t0, messages: [] }],
    artifacts: Array.from({ length: WORKSPACE_ARTIFACTS_LIMIT + 5 }, (_, i) => {
      const at = new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString()
      return { id: 'art_' + i, sessionId: 's', type: 'answer', createdAt: at, updatedAt: at, payload: { n: i } }
    }),
  })
  check('成果上限：超过 200 条时按最近更新保留，最旧成果被裁剪',
    manyArts.artifacts.length === WORKSPACE_ARTIFACTS_LIMIT && !manyArts.artifacts.some(a => a.id === 'art_0')
      && manyArts.artifacts.some(a => a.id === 'art_' + (WORKSPACE_ARTIFACTS_LIMIT + 4)))
}

{
  const raw = {
    schema: 999, revision: -5, activeSessionId: 'missing',
    sessions: [{ id: 'dup', title: 'A', messages: [{ id: 'm1', role: 'user', content: 'ok', at: 'not-date' }] }, { id: 'dup', title: 'B' }],
    artifacts: [
      { id: 'bad', sessionId: 'no-session', type: 'review_report' },
      { id: 'good', sessionId: 'dup', type: 'review_report', payload: { a: 1 } },
      { id: 'badtype', sessionId: 'dup', type: 'badtype', payload: { a: 1 } },
    ],
  }
  const n = normalizeAssistantWorkspace(raw)
  check('归一化：schema 回正、非法 active 回落、重复会话只留一条、孤儿 / 未知成果丢弃',
    n.schema === ASSISTANT_WORKSPACE_SCHEMA && n.revision === 0 && n.activeSessionId === 'dup'
      && n.sessions.length === 1 && n.sessions[0].title === 'A' && n.artifacts.length === 1 && n.artifacts[0].id === 'good')
  check('归一化可往返：再次归一化不改变语义内容',
    JSON.stringify(normalizeAssistantWorkspace(JSON.parse(JSON.stringify(n)))) === JSON.stringify(n))
}

{
  const n = normalizeAssistantWorkspace({
    schema: 1, revision: 1, activeSessionId: 's',
    sessions: [{ id: 's', title: '无命中', messages: [
      { id: 'm_old', role: 'user', content: '旧消息没有回执字段' },
      { id: 'm_empty', role: 'user', content: '检索无命中', refs: [] },
      { id: 'm_hit', role: 'user', content: '检索有命中', refs: [{ sourceType: 'note', sourceId: 'n1', excerpt: '摘录', included: true }] },
    ] }],
    artifacts: [],
  })
  const msgs = n.sessions[0].messages
  check('R4 回执：refs:[] 作为「已检索且 0 条」保留，不和没有回执字段的旧消息混淆',
    !Object.prototype.hasOwnProperty.call(msgs[0], 'refs') && Array.isArray(msgs[1].refs) && msgs[1].refs.length === 0
      && msgs[2].refs.length === 1 && msgs[2].refs[0].included === true)
}

{
  const n = normalizeAssistantWorkspace({
    schema: 1, revision: 1, activeSessionId: 's',
    sessions: [{ id: 's', title: '引用编号', messages: [
      { id: 'm_cite', role: 'user', content: '带 citeIndex 的回执', refs: [
        { sourceType: 'note', sourceId: 'n1', excerpt: '摘录一', included: true, citeIndex: 1 },
        { sourceType: 'refFulltext', sourceId: 'ATT1', excerpt: '摘录二', included: true, citeIndex: 2 },
        { sourceType: 'note', sourceId: 'n2', excerpt: '省略项', included: false, omitReason: 'budget', citeIndex: 9 },
      ] },
    ] }],
    artifacts: [],
  })
  const refs = n.sessions[0].messages[0].refs
  check('B1-3：ContextRef 归一化保留 included 的 citeIndex（1..100 整数），omitted 的 citeIndex 丢弃，旧数据缺省不带该字段',
    refs[0].citeIndex === 1 && refs[1].citeIndex === 2 && refs[2].citeIndex === undefined
      && normalizeContextRef({ sourceType: 'note', sourceId: 'n3', excerpt: '旧数据', included: true }).citeIndex === undefined
      && normalizeContextRef({ sourceType: 'note', sourceId: 'n4', excerpt: '非法值', included: true, citeIndex: 'x' }).citeIndex === undefined,
    refs.map(r => r.citeIndex))
}

{
  // B2-1：钉住参考（pins）归一化与更新、origin / truncated 透传
  const base = { schema: 1, revision: 1, activeSessionId: 's', sessions: [{ id: 's', title: '钉住', messages: [] }], artifacts: [] }
  const p1 = normalizePinRef({ sourceType: 'note', sourceId: 'n1', title: '笔记一', locator: 'x' })
  const pinAdded = updateAssistantSession(base, 's', { pins: [
    p1, { sourceType: 'ref', sourceId: 'K1', title: '文献一' }, { sourceType: 'bogus', sourceId: 'z' }, { sourceType: 'note', sourceId: '' }, p1,
  ] }, { now: '2026-12-22T01:00:00.000Z' })
  const gotPins = pinAdded.sessions[0].pins
  check('B2-1：会话 pins 只保留合法 sourceType / sourceId，去重，最多 20 条；空数组清掉字段',
    gotPins.length === 2 && gotPins[0].sourceType === 'note' && gotPins[0].sourceId === 'n1' && gotPins[1].sourceType === 'ref'
      && updateAssistantSession(pinAdded, 's', { pins: [] }).sessions[0].pins === undefined
      && WORKSPACE_PINS_LIMIT === 20,
    gotPins)
  let over = null
  try { updateAssistantSession(base, 's', { pins: Array.from({ length: 21 }, (_, i) => ({ sourceType: 'note', sourceId: `n${i}` })) }) } catch (e) { over = e }
  check('B2-1：pins 超过 20 条报 ASSISTANT_PINS_LIMIT（409）', !!over && over.code === 'ASSISTANT_PINS_LIMIT' && over.status === 409, over && over.code)

  const ws = normalizeAssistantWorkspace({ ...base, sessions: [{ id: 's', title: 't', pins: gotPins, messages: [] }] })
  const withRef = normalizeContextRef({ sourceType: 'note', sourceId: 'n1', excerpt: '摘录', included: true, mode: 'fixed', origin: 'pin', truncated: true, sourceChars: 5000 })
  const oldRef = normalizeContextRef({ sourceType: 'note', sourceId: 'n2', excerpt: '旧', included: true, mode: 'fixed' })
  const retRef = normalizeContextRef({ sourceType: 'note', sourceId: 'n3', excerpt: '旧', included: true, mode: 'retrieved' })
  check('B2-1：ContextRef 归一带 origin（缺省按 mode 推断）与 truncated / sourceChars',
    ws.sessions[0].pins.length === 2 && withRef.origin === 'pin' && withRef.truncated === true && withRef.sourceChars === 5000
      && oldRef.origin === 'object' && retRef.origin === 'retrieval' && oldRef.truncated === undefined, [withRef, oldRef.origin, retRef.origin])

  // B2-2：阅读申请字段与 updateAssistantMessage
  const wdoc = { ...base, sessions: [{ id: 's', title: 't', messages: [
    { id: 'a1', role: 'assistant', content: '想读一下', readRequests: [{ kind: 'chapter', id: 'c1' }, { kind: 'bad', id: 'x' }, { kind: 'refFulltext', id: 'ATT1', locator: 'PDF 第 12 页', question: '已下线' }, { kind: 'fileChunk', id: 'f1' }, { kind: 'note', id: 'n1', question: '为什么' }] },
    { id: 'a2', role: 'assistant', content: '无申请' },
  ] }], artifacts: [] }
  const nw = normalizeAssistantWorkspace(wdoc)
  const ra = nw.sessions[0].messages[0]
  check('B2-2：消息 readRequests 只留合法 kind / id（≤3；已下线的 refFulltext / fileChunk 被过滤），缺省 readState=pending；无申请消息不带字段',
    ra.readRequests.length === 2 && ra.readState === 'pending' && ra.readRequests[0].kind === 'chapter' && ra.readRequests[1].kind === 'note' && ra.readRequests[1].question === '为什么'
      && !ra.readRequests.some(x => x.kind === 'refFulltext' || x.kind === 'fileChunk')
      && nw.sessions[0].messages[1].readRequests === undefined)
  const upd = updateAssistantMessage(nw, 's', 'a1', { readState: 'done' }, { now: '2026-12-22T02:00:00.000Z' })
  check('B2-2：updateAssistantMessage 可把 readState 改为 done / dismissed，拒绝非法值',
    upd.message.readState === 'done' && upd.workspace.sessions[0].messages[0].readState === 'done'
      && (() => { try { updateAssistantMessage(nw, 's', 'a1', { readState: 'weird' }) } catch (e) { return e.code === 'ASSISTANT_READ_STATE_INVALID' } return false })()
      && (() => { try { updateAssistantMessage(nw, 's', 'a2', { readState: 'done' }) } catch (e) { return e.code === 'ASSISTANT_READ_NOT_FOUND' } return false })())
}


// B3：自动标题 / 星标 / 删除消息 / 编辑正文
{
  const base = normalizeAssistantWorkspace(null)
  const c = createAssistantSession(base, { title: '新对话' }, { id: 's_auto', now: t0 })
  const firstQ = '  帮我看看这一章的结构问题，尤其是文献综述部分还缺什么证据  '
  const a1 = appendAssistantMessage(c.workspace, 's_auto', { role: 'user', content: firstQ }, { now: t0 })
  const expectTitle = firstQ.replace(/\s+/g, ' ').trim().slice(0, 24)
  check('B3：自动标题——默认「新对话」+ 第一条用户消息 → 取问题前 24 字（压缩空白）',
    a1.workspace.sessions[0].title === expectTitle && expectTitle.length <= 24, a1.workspace.sessions[0].title)
  const renamed = updateAssistantSession(a1.workspace, 's_auto', { title: '我自己起的标题' }, { now: t0 })
  const a2 = appendAssistantMessage(renamed, 's_auto', { role: 'user', content: '第二个问题不该再改标题' }, { now: t1 })
  check('B3：已改名（或已有用户消息）后不再自动改标题', a2.workspace.sessions[0].title === '我自己起的标题', a2.workspace.sessions[0].title)

  // 星标：pinned 布尔校验；星标不改 updatedAt；只有改名刷新
  const pinWs = updateAssistantSession(base0(a1.workspace), 's_auto', { pinned: true }, { now: '2026-12-22T05:00:00.000Z' })
  const pinS = pinWs.sessions[0]
  const titleBefore = pinS.updatedAt
  check('B3：updateAssistantSession 支持 pinned=true/false（不刷新 updatedAt），拒绝非布尔',
    pinS.pinned === true && pinS.updatedAt === titleBefore
      && updateAssistantSession(pinWs, 's_auto', { pinned: false }).sessions[0].pinned === undefined
      && (() => { try { updateAssistantSession(pinWs, 's_auto', { pinned: 'yes' }) } catch (e) { return e.code === 'ASSISTANT_SESSION_PINNED_INVALID' } return false })())

  // 删除单条消息
  const withA = appendAssistantMessage(pinWs, 's_auto', { role: 'assistant', content: '回答' }, { now: t1 }).workspace
  const del = deleteAssistantMessage(withA, 's_auto', withA.sessions[0].messages[0].id, { now: t1 })
  check('B3：deleteAssistantMessage 删除指定消息并保留会话；不存在则 ASSISTANT_MESSAGE_NOT_FOUND',
    del.workspace.sessions.length === 1 && del.workspace.sessions[0].messages.length === 1 && del.workspace.sessions[0].messages[0].role === 'assistant'
      && del.deletedMessageId === withA.sessions[0].messages[0].id
      && (() => { try { deleteAssistantMessage(withA, 's_auto', 'ghost') } catch (e) { return e.code === 'ASSISTANT_MESSAGE_NOT_FOUND' } return false })())

  // 编辑正文：editedAt；空内容拒绝
  const ed = updateAssistantMessage(withA, 's_auto', withA.sessions[0].messages[0].id, { content: '改过的提问' }, { now: '2026-12-22T06:00:00.000Z' })
  check('B3：updateAssistantMessage 可编辑正文并记 editedAt；空内容报 ASSISTANT_MESSAGE_EMPTY',
    ed.message.content === '改过的提问' && ed.message.editedAt === '2026-12-22T06:00:00.000Z'
      && (() => { try { updateAssistantMessage(withA, 's_auto', withA.sessions[0].messages[0].id, { content: '   ' }) } catch (e) { return e.code === 'ASSISTANT_MESSAGE_EMPTY' } return false })())

  // B3-2：上限 200 / 500；超会话上限时星标优先保留
  check('B3-2：上限常量 200 会话 / 500 消息', WORKSPACE_SESSIONS_LIMIT === 200 && WORKSPACE_MESSAGES_LIMIT === 500)
  const many = []
  for (let i = 0; i < WORKSPACE_SESSIONS_LIMIT + 5; i++) many.push({ id: 'sx' + i, title: 't' + i, createdAt: t0, updatedAt: i === 0 || i === 1 ? '2020-01-01T00:00:00.000Z' : `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}.000Z`, messages: [] })
  many[0].pinned = true
  const trimmed = normalizeAssistantWorkspace({ schema: 1, revision: 1, activeSessionId: 'sx0', sessions: many, artifacts: [] })
  check('B3-2：超过会话上限时星标会话优先保留（最旧的星标不被淘汰，最旧的非星标被淘汰）',
    trimmed.sessions.length === WORKSPACE_SESSIONS_LIMIT && trimmed.sessions.some(s => s.id === 'sx0' && s.pinned === true) && !trimmed.sessions.some(s => s.id === 'sx1'),
    trimmed.sessions.slice(0, 3).map(s => s.id))

  // B3-2：总字符预算淘汰跳过星标（旧的星标保留，装不下的非星标先被丢）
  const big = normalizeAssistantWorkspace({
    schema: 1, revision: 1, activeSessionId: 'sp',
    sessions: [
      { id: 'sp', title: '星标旧会话', pinned: true, updatedAt: '2020-01-01T00:00:00.000Z', createdAt: '2020-01-01T00:00:00.000Z', messages: [{ id: 'p1', role: 'assistant', content: 'p'.repeat(20000) }] },
      { id: 'sb', title: '较旧大会话', updatedAt: '2026-01-01T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z', messages: Array.from({ length: 480 }, (_, i) => ({ id: 'b' + i, role: 'assistant', content: 'b'.repeat(20000) })) },
      { id: 'sc', title: '另一个大会话', updatedAt: '2026-03-01T00:00:00.000Z', createdAt: '2026-03-01T00:00:00.000Z', messages: Array.from({ length: 480 }, (_, i) => ({ id: 'c' + i, role: 'assistant', content: 'c'.repeat(20000) })) },
      { id: 'sa', title: '最新会话', updatedAt: '2026-06-01T00:00:00.000Z', createdAt: '2026-06-01T00:00:00.000Z', messages: [{ id: 'a1', role: 'assistant', content: 'a'.repeat(20000) }] },
    ], artifacts: [],
  })
  check('B3-2：总字符超限时跳过星标会话（旧星标保留；超大的旧非星标被丢，最新会话保留）',
    big.sessions.some(s => s.id === 'sp') && big.sessions.some(s => s.id === 'sa') && big.sessions.some(s => s.id === 'sc') && !big.sessions.some(s => s.id === 'sb'),
    big.sessions.map(s => s.id))
}
function base0(ws) { return { ...ws, revision: (ws.revision || 0) + 1 } }


// ── P1：会话范围 scope（归一化 / 上限 / 保存清 pins / 清空） ──
{
  check('P1 scope：上限常量 60 项 / 精读 12 项', WORKSPACE_SCOPE_LIMIT === 60 && WORKSPACE_SCOPE_READ_LIMIT === 12)
  const made = createAssistantSession(normalizeAssistantWorkspace(null), { title: '带范围', scope: { v: 1, bounded: true, items: [
    { kind: 'chapter', id: 'c1', role: 'search' },
    { kind: 'chapter', id: 'c1', role: 'read' },   // 重复：精读优先
    { kind: 'note', id: 'n1', role: 'read' },
    { kind: 'bogus', id: 'x' },                    // 非法类型丢弃
    { kind: 'ref', id: '' },                       // 空 id 丢弃
  ] } }, { now: t0 })
  const s0 = made.workspace.sessions.find(x => x.id === made.session.id)
  check('P1 scope：创建会话带范围（按 kind|id 去重、精读优先、非法/空条目丢弃、v=1）',
    !!s0.scope && s0.scope.v === 1 && s0.scope.bounded === true && s0.scope.items.length === 2
      && s0.scope.items[0].kind === 'chapter' && s0.scope.items[0].id === 'c1' && s0.scope.items[0].role === 'read'
      && s0.scope.items[1].kind === 'note' && s0.scope.items[1].id === 'n1' && s0.scope.items[1].role === 'read', s0.scope)

  check('P1 scope：normalizeScopePatch 校验：>60 报 ASSISTANT_SCOPE_LIMIT，精读 >12 报 ASSISTANT_SCOPE_READ_LIMIT，无效条目报 ASSISTANT_SCOPE_INVALID；null 清空；bounded 缺省 true',
    (() => { try { normalizeScopePatch({ items: Array.from({ length: 61 }, (_, i) => ({ kind: 'note', id: 'x' + i })) }); return false } catch (e) { return e.code === 'ASSISTANT_SCOPE_LIMIT' } })()
      && (() => { try { normalizeScopePatch({ items: Array.from({ length: 13 }, (_, i) => ({ kind: 'note', id: 'r' + i, role: 'read' })) }); return false } catch (e) { return e.code === 'ASSISTANT_SCOPE_READ_LIMIT' } })()
      && (() => { try { normalizeScopePatch({ items: [{ kind: 'nope', id: 'x' }] }); return false } catch (e) { return e.code === 'ASSISTANT_SCOPE_INVALID' } })()
      && normalizeScopePatch(null) === null
      && normalizeScopePatch({ items: [{ kind: 'chapter', id: 'c1' }] }).bounded === true)

  // 归一化时的兜底（读旧 / 坏数据）：精读超 12 自动降为可检索、按 60 截断
  const tooManyRead = normalizeAssistantWorkspace({ schema: 1, revision: 1, activeSessionId: 's_r', artifacts: [],
    sessions: [{ id: 's_r', title: '超精读', createdAt: t0, updatedAt: t0, messages: [],
      scope: { v: 1, bounded: true, items: Array.from({ length: 14 }, (_, i) => ({ kind: 'note', id: 'r' + i, role: 'read' })) } }] })
  const rItems = tooManyRead.sessions[0].scope.items
  check('P1 scope：读入旧/坏数据时精读超 12 项自动降为可检索（不丢条目）',
    rItems.length === 14 && rItems.filter(x => x.role === 'read').length === 12 && rItems[13].role === 'search', rItems.map(x => x.role))
  const tooManyItems = normalizeAssistantWorkspace({ schema: 1, revision: 1, activeSessionId: 's_m', artifacts: [],
    sessions: [{ id: 's_m', title: '超量', createdAt: t0, updatedAt: t0, messages: [],
      scope: { v: 1, bounded: true, items: Array.from({ length: 70 }, (_, i) => ({ kind: 'note', id: 'm' + i, role: 'search' })) } }] })
  check('P1 scope：读入超 60 项时截断到 60 项', tooManyItems.sessions[0].scope.items.length === 60)
  const emptyScope = normalizeAssistantWorkspace({ schema: 1, revision: 1, activeSessionId: 's_e', artifacts: [],
    sessions: [{ id: 's_e', title: '空范围', createdAt: t0, updatedAt: t0, messages: [], scope: { v: 1, bounded: true, items: [] } }] })
  check('P1 scope：空条目范围归一化为 null（=不设范围）', emptyScope.sessions[0].scope == null)

  // 兼容读旧 pins；保存 scope 清 pins；scope:null 清空
  const legacy = normalizeAssistantWorkspace({ schema: 1, revision: 1, activeSessionId: 's_l', artifacts: [],
    sessions: [{ id: 's_l', title: '旧会话', createdAt: t0, updatedAt: t0, messages: [],
      pins: [{ sourceType: 'chapter', sourceId: 'c1', title: '第一章', locator: '', excerpt: '摘录', excerptHash: 'h', chunkId: 'k' }] }] })
  check('P1 scope：旧会话 pins 归一化后仍保留（兼容读，不丢旧数据）',
    Array.isArray(legacy.sessions[0].pins) && legacy.sessions[0].pins.length === 1 && !legacy.sessions[0].scope)
  const saved = updateAssistantSession(legacy, 's_l', { scope: { v: 1, bounded: true, items: [{ kind: 'chapter', id: 'c1', role: 'read' }] } }, { now: t1 })
  check('P1 scope：保存 scope 时旧 pins 被清掉（只保留 scope）',
    !!saved.sessions[0].scope && saved.sessions[0].scope.items[0].role === 'read' && !('pins' in saved.sessions[0]))
  const cleared = updateAssistantSession(saved, 's_l', { scope: null }, { now: t2 })
  check('P1 scope：scope 传 null 清空范围，且不残留 pins', cleared.sessions[0].scope == null && !('pins' in cleared.sessions[0]))
  check('P1 scope：PATCH 只传 title 不会动已有 scope',
    (() => { const renamed = updateAssistantSession(saved, 's_l', { title: '改名' }, { now: t3 }); return !!renamed.sessions[0].scope && renamed.sessions[0].scope.items.length === 1 })())
}
{
  const made = createAssistantSession(normalizeAssistantWorkspace(null), {
    title: '继承设置', id: 's_inherit',
    scope: { v: 1, bounded: true, items: [{ kind: 'note', id: 'n1', role: 'search' }] },
    context: { writing: false, webSearch: true },
  }, { now: t0 })
  check('P1 create：新建会话可同时带 scope 与 context 开关（供新对话继承来源设置）',
    !!made.session.scope && made.session.scope.bounded === true && made.session.scope.items.length === 1 && made.session.scope.items[0].id === 'n1'
      && made.session.contextOptions && made.session.contextOptions.writing === false && made.session.contextOptions.webSearch === true)
  let badCode = ''
  try { createAssistantSession(normalizeAssistantWorkspace(null), { title: '坏开关', context: 'x' }, { now: t0 }) } catch (e) { badCode = e.code }
  check('P1 create：context 非对象时拒绝新建（ASSISTANT_CONTEXT_INVALID）', badCode === 'ASSISTANT_CONTEXT_INVALID', badCode)
  const plain = createAssistantSession(normalizeAssistantWorkspace(null), { title: '无开关', id: 's_plain' }, { now: t0 })
  check('P1 create：未传 context 时不写 contextOptions，保持旧行为', !('contextOptions' in plain.session))
}

console.log(`\nassistant workspace ok（${passed} 项）`)
