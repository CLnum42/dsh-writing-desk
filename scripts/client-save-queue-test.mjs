import { trZh } from './i18n-zh-test-util.mjs'
// 回归测试（纯 Node，无需浏览器）：保存队列（src/client/06-save-queue.js）。
//
// 保存队列从「20ms 轮询等待在途请求」改成了 Promise 链串行执行，并在离开项目前强制落盘。
// 这里用假定时器与假 api 覆盖：串行顺序、强制保存、防抖保存、失败后重试、409 冲突的两条分支、
// 切换项目后跳过过期保存、flushSave 等待队列排空。
//
// 运行：node scripts/client-save-queue-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sharedSources } from './shared-source.mjs'
import { draftFingerprint } from '../src/shared/outline-core.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = sharedSources(root).join('\n') + '\nconst flatten = flattenOutline\nconst appPrefAutoSaveMs = () => 700\nconst setOutlineData = chapters => { S.data.outline = Array.isArray(chapters) ? chapters : [] }\n' + fs.readFileSync(path.join(root, 'src', 'client', '06-save-queue.js'), 'utf8') + `
  return { createSerialQueue, scheduleSave, saveOutlineNow, flushSave, mutateChapter, markOutlineSynced, emergencyBackupPending, recoverEmergencyBackups, emergencyBackupLibDetail, clearLibDetailEmergency, takeLibDetailEmergency }
`

const tick = () => new Promise(r => setTimeout(r, 0))

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

function makeStorage() {
  const m = new Map()
  return {
    get length() { return m.size },
    key(i) { return [...m.keys()][i] ?? null },
    getItem(k) { return m.has(k) ? m.get(k) : null },
    setItem(k, v) { m.set(String(k), String(v)) },
    removeItem(k) { m.delete(String(k)) },
    _map: m,
  }
}

function load({ api, confirm, storage } = {}) {
  const ls = storage || makeStorage()
  const S = {
    data: {
      project: { id: 'p1' },
      outline: [{ id: 'c1', title: '第一章', draft: '', children: [] }],
      outlineRevision: 3,
      versions: [],
    },
    ui: { selectedChapterId: 'c1' },
    transient: { saveState: 'saved', lastSavedAt: null },
  }
  const calls = []
  const toasts = []
  const renders = { n: 0 }
  const timers = new Map()
  let seq = 0
  let rev = 3
  const fakeApi = api || (async (p, o = {}) => {
    rev = Math.max(rev, (o.body && o.body.baseRevision) || 0) + 1
    return p.includes('/chapters/') ? { revision: rev, hash: draftFingerprint(o.body.draft) } : { revision: rev }
  })
  const factory = new Function('S', 'api', 'toast', 'confirmDialog', 'refreshChapterView', 'document', 'fmtTime', 'saveTimer', 'saveDirty', 'setTimeout', 'clearTimeout', 'localStorage', 'tr', src)
  const q = factory(
    S,
    (p, o = {}) => { calls.push({ p, method: o.method || 'GET', body: o.body }); return fakeApi(p, o) },
    m => toasts.push(m),
    confirm || (async () => true),
    () => { renders.n++ },
    { querySelector: () => null },
    () => '',
    null,
    false,
    (fn, ms) => { const id = ++seq; timers.set(id, { fn, ms }); return id },
    id => { timers.delete(id) },
    ls,
    trZh,
  )
  return {
    S, q, calls, toasts, renders, timers,
    fireTimers() { const list = [...timers.values()]; timers.clear(); for (const t of list) t.fn() },
  }
}

/* ── 串行执行器 ── */
{
  const { q } = load()
  const order = []
  const queue = q.createSerialQueue()
  const first = queue.run(() => { order.push('a'); return Promise.reject(new Error('boom')) })
  const second = queue.run(async () => { order.push('b'); return 'ok' })
  let rejected = false
  await first.catch(() => { rejected = true })
  check('串行执行器：前一个失败不影响后一个', rejected && (await second) === 'ok' && order.join(',') === 'a,b', { order, rejected })
  check('串行执行器：idle() 在队列排空后 resolve', (await queue.idle()) === undefined)
}

/* ── 强制保存 / 串行顺序 ── */
{
  const gates = []
  const { S, q, calls } = load({ api: (p, o) => new Promise(res => gates.push(() => res(p.includes('/chapters/') ? { revision: 5, hash: draftFingerprint(o.body.draft) } : { revision: (o.body && o.body.baseRevision) + 1 }))) })
  const a = q.saveOutlineNow()
  const b = q.saveOutlineNow()
  await tick()
  check('串行：前一个请求没完成时，后一个不发出', calls.length === 1, calls.length)
  S.data.outline[0].draft = '排队期间的修改'
  gates[0]()
  check('第一次保存成功', (await a) === true)
  await tick()
  check('串行：前一个完成后才发第二个', calls.length === 2, calls.length)
  check('计划在轮到时才取：第二次按章保存带上排队期间的新修改', calls[1].p === '/projects/p1/chapters/c1/draft' && calls[1].body.draft === '排队期间的修改', calls[1])
  gates[1]()
  check('第二次保存成功', (await b) === true)
  check('保存成功后 revision 前进', S.data.outlineRevision === 5, S.data.outlineRevision)
  check('保存状态为已保存', S.transient.saveState === 'saved', S.transient.saveState)
}

/* ── 防抖保存 ── */
{
  const { q, calls, timers } = load()
  q.scheduleSave()
  q.scheduleSave()
  q.scheduleSave()
  check('连续修改只留一个防抖定时器（700ms）', timers.size === 1 && [...timers.values()][0].ms === 700, timers.size)
  const r = q.flushSave()
  check('flushSave 清掉防抖定时器', timers.size === 0)
  check('flushSave 立即保存并返回成功', (await r) === true && calls.length === 1 && calls[0].method === 'PUT', calls)
}
{
  const { q, calls, fireTimers } = load()
  q.scheduleSave()
  fireTimers()
  await tick()
  check('防抖定时器到点后自动保存一次', calls.length === 1, calls.length)
  const r = await q.flushSave()
  check('没有新修改时 flushSave 不再发请求', r === true && calls.length === 1, calls.length)
}

/* ── 失败后重试 ── */
{
  let n = 0
  const { q, calls, toasts } = load({ api: async () => { n++; if (n === 1) throw new Error('网络断了'); return { revision: 9 } } })
  const first = await q.saveOutlineNow()
  check('保存失败：返回 false、给出提示', first === false && toasts.some(t => /网络断了/.test(t)), { first, toasts })
  const second = await q.flushSave()
  check('失败后 flushSave 会重试并成功', second === true && calls.length === 2, { second, n: calls.length })
}

/* ── 409 冲突：保留我的修改 ── */
{
  const latest = { chapters: [{ id: 'c9', title: '对方版本', draft: 'x', children: [] }], revision: 7 }
  const { S, q, calls, renders } = load({
    api: async (p, o = {}) => {
      if (o.method === 'PUT' && calls.length === 1) { const e = new Error('conflict'); e.code = 'OUTLINE_CONFLICT'; throw e }
      if (!o.method || o.method === 'GET') return p.endsWith('/versions') ? { versions: [{ id: 'v1' }] } : latest
      if (o.method === 'POST') return { versions: [{ id: 'v1' }] }
      return { revision: (o.body && o.body.baseRevision) + 1 }
    },
    confirm: async () => true,
  })
  const r = await q.saveOutlineNow()
  const seq = calls.map(c => c.method + ' ' + c.p.replace('/projects/p1', '')).join(' | ')
  check('冲突·保留：先存对方版本，再用自己的修改覆盖', r === true && seq === 'PUT /outline | GET /outline | POST /versions | PUT /outline | GET /versions', seq)
  check('冲突·保留：覆盖时用对方的 revision 作基准', calls[3].body.baseRevision === 7 && S.data.outlineRevision === 8, { base: calls[3].body.baseRevision, rev: S.data.outlineRevision })
  check('冲突·保留：刷新版本列表并重绘', S.data.versions.length === 1 && renders.n >= 1, { versions: S.data.versions, renders: renders.n })
}

/* ── 409 冲突：采用最新内容 ── */
{
  const latest = { chapters: [{ id: 'c9', title: '对方版本', draft: 'x', children: [] }], revision: 7 }
  const { S, q, calls, toasts } = load({
    api: async (p, o = {}) => {
      if (o.method === 'PUT') { const e = new Error('conflict'); e.code = 'OUTLINE_CONFLICT'; throw e }
      return latest
    },
    confirm: async () => false,
  })
  const r = await q.saveOutlineNow()
  check('冲突·采用：返回 false，不覆盖', r === false && calls.length === 2 && calls[1].method === 'GET', calls.map(c => c.method))
  check('冲突·采用：本地大纲换成对方版本', S.data.outline.length === 1 && S.data.outline[0].id === 'c9' && S.data.outlineRevision === 7, { outline: S.data.outline, rev: S.data.outlineRevision })
  check('冲突·采用：选中章节改到存在的章节', S.ui.selectedChapterId === 'c9', S.ui.selectedChapterId)
  const again = await q.flushSave()
  check('冲突·采用后没有待存修改：flushSave 不再发请求', again === true && calls.length === 2, calls.length)
  check('冲突·采用：给出提示', toasts.some(t => /已刷新为最新版本/.test(t)), toasts)
}

/* ── 切换项目后跳过过期保存 ── */
{
  const { S, q, calls } = load({ api: async () => { throw new Error('不应该发出请求') } })
  const pending = q.saveOutlineNow()
  S.data.project = { id: 'p2' }            // 排队期间切走了
  check('切换项目后：排队的保存被跳过，不发请求', (await pending) === true && calls.length === 0, calls.length)
  S.data.project = null
  check('没有项目时 flushSave 直接返回 true', (await q.flushSave()) === true)
}

/* ── flushSave 等队列排空 ── */
{
  const gates = []
  const { q, calls } = load({ api: () => new Promise(res => gates.push(() => res({ revision: 4 }))) })
  const pending = q.saveOutlineNow()
  await tick()
  let done = false
  const flushed = q.flushSave().then(r => { done = r; return r })
  await tick()
  check('flushSave：队列里有保存时先等它完成', done === false && calls.length === 1, { done, n: calls.length })
  gates[0]()
  check('flushSave：队列排空后返回 true', (await flushed) === true && (await pending) === true)
}

/* ── mutateChapter ── */
{
  const { S, q, timers } = load()
  const hit = q.mutateChapter('c1', node => { node.draft = '改过了' })
  check('mutateChapter：定位章节、改动并触发防抖保存', hit && hit.node === S.data.outline[0] && S.data.outline[0].draft === '改过了' && timers.size === 1, { draft: S.data.outline[0].draft, timers: timers.size })
  check('mutateChapter：找不到章节返回 null', q.mutateChapter('nope', () => {}) === null)
}

/* ── 按章保存：只有草稿变了 ── */
{
  const { S, q, calls } = load()
  await q.saveOutlineNow()                                  // 第一次：还没有同步快照，走整棵 PUT
  S.data.outline[0].draft = '只改了草稿'
  const r = await q.saveOutlineNow()
  const seq = calls.map(c => c.method + ' ' + c.p.replace('/projects/p1', '')).join(' | ')
  check('只有草稿变了：第二次走按章保存，不再 PUT 整棵大纲', r === true && seq === 'PUT /outline | PUT /chapters/c1/draft', seq)
  check('按章保存带上 baseHash（上次同步到的草稿指纹）', calls[1].body.baseHash === draftFingerprint('') && calls[1].body.draft === '只改了草稿', calls[1].body)
}

/* ── 结构变了：结构走整棵 PUT（只带结构字段），同轮草稿继续按章保存 ── */
{
  const { S, q, calls } = load()
  await q.saveOutlineNow()
  S.data.outline[0].title = '改名了'
  S.data.outline[0].draft = '草稿也改了'
  const r = await q.saveOutlineNow()
  const seq = calls.map(c => c.method + ' ' + c.p.replace('/projects/p1', '')).join(' | ')
  check('结构变了：PUT /outline 只带结构字段并带最新 revision', r === true && seq === 'PUT /outline | PUT /outline | PUT /chapters/c1/draft' && calls[1].body.baseRevision === 4 && calls[1].body.chapters[0].title === '改名了' && !('draft' in calls[1].body.chapters[0]) && !('children' in calls[1].body.chapters[0].children), { seq, base: calls[1].body.baseRevision, body: calls[1].body })
  check('同轮草稿改动随后按章提交（不随结构 PUT 一起传）', calls[2].p === '/projects/p1/chapters/c1/draft' && calls[2].body.draft === '草稿也改了' && calls[2].body.baseHash === draftFingerprint(''), calls[2].body)
}

/* ── 保存期间继续输入 ── */
{
  const gates = []
  const { S, q, calls } = load({ api: (p, o) => new Promise(res => gates.push(() => res(p.includes('/chapters/') ? { revision: 5, hash: draftFingerprint(o.body.draft) } : { revision: 4 }))) })
  const first = q.saveOutlineNow()
  await tick()
  gates[0]()
  await first
  S.data.outline[0].draft = '第一版'
  const a = q.saveOutlineNow()
  await tick()
  S.data.outline[0].draft = '第二版'                          // 请求在途时继续输入
  gates[1]()
  check('保存期间继续输入：本次保存成功', (await a) === true)
  const b = q.saveOutlineNow()
  await tick()
  gates[2]()
  check('保存期间继续输入：下一次保存仍带上新内容', (await b) === true && calls.length === 3 && calls[2].p.endsWith('/chapters/c1/draft') && calls[2].body.draft === '第二版', calls.map(c => c.p))
}

/* ── 改了又改回原样：不发请求 ── */
{
  const { S, q, calls } = load()
  await q.saveOutlineNow()
  S.data.outline[0].draft = '改了'
  S.data.outline[0].draft = ''
  const r = await q.saveOutlineNow()
  check('改了又改回原样：不发请求', r === true && calls.length === 1, calls.length)
}

/* ── 按章冲突：保留我的修改 ── */
{
  const latest = { chapters: [{ id: 'c1', title: '第一章', draft: '对方写的', children: [] }], revision: 7 }
  const { S, q, calls } = load({
    api: async (p, o = {}) => {
      if (p.includes('/chapters/') && o.body.baseHash !== draftFingerprint('对方写的')) { const e = new Error('conflict'); e.code = 'CHAPTER_CONFLICT'; throw e }
      if (!o.method || o.method === 'GET') return p.endsWith('/versions') ? { versions: [{ id: 'v1' }] } : latest
      if (o.method === 'POST') return { versions: [{ id: 'v1' }] }
      return p.includes('/chapters/') ? { revision: 8, hash: draftFingerprint(o.body.draft) } : { revision: (o.body && o.body.baseRevision) + 1 }
    },
    confirm: async () => true,
  })
  await q.saveOutlineNow()
  S.data.outline[0].draft = '我写的'
  const r = await q.saveOutlineNow()
  const seq = calls.map(c => c.method + ' ' + c.p.replace('/projects/p1', '')).join(' | ')
  check('按章冲突·保留：先存对方版本，再按对方的草稿指纹覆盖', r === true && seq === 'PUT /outline | PUT /chapters/c1/draft | GET /outline | POST /versions | PUT /chapters/c1/draft | GET /versions', seq)
  check('按章冲突·保留：覆盖时 baseHash 用对方当前草稿的指纹', calls[4].body.baseHash === draftFingerprint('对方写的') && calls[4].body.draft === '我写的', calls[4].body)
}

/* ── 按章冲突：采用最新内容 ── */
{
  const latest = { chapters: [{ id: 'c1', title: '第一章', draft: '对方写的', children: [] }], revision: 7 }
  const { S, q, calls } = load({
    api: async (p, o = {}) => {
      if (p.includes('/chapters/')) { const e = new Error('conflict'); e.code = 'CHAPTER_CONFLICT'; throw e }
      if (!o.method || o.method === 'GET') return latest
      return { revision: (o.body && o.body.baseRevision) + 1 }
    },
    confirm: async () => false,
  })
  await q.saveOutlineNow()
  S.data.outline[0].draft = '我写的'
  const r = await q.saveOutlineNow()
  check('按章冲突·采用：返回 false，本地草稿换成对方的', r === false && S.data.outline[0].draft === '对方写的' && S.data.outlineRevision === 7, { draft: S.data.outline[0].draft, rev: S.data.outlineRevision })
  const again = await q.flushSave()
  check('按章冲突·采用后没有待存修改：flushSave 不再发请求', again === true && calls.length === 3, calls.length)
}

/* ── 退出应急备份：备份、静默恢复、冲突时询问、保存成功后清理 ── */
{
  const storage = makeStorage()
  const { S, q } = load({ storage })
  S.data.outline[0].draft = '旧内容'
  q.markOutlineSynced()
  S.data.outline[0].draft = '旧内容+退出前没落盘的新增段落'
  q.emergencyBackupPending()
  const key = 'wd_unsaved::p1::c1'
  let payload = null
  try { payload = JSON.parse(storage.getItem(key)) } catch { payload = null }
  check('应急备份：未落盘草稿写入 localStorage，带基准 hash', payload && payload.draft === S.data.outline[0].draft && payload.baseHash === draftFingerprint('旧内容'), payload && { len: payload.draft.length, baseHash: payload.baseHash })
  S.data.outline[0].draft = '旧内容'
  q.emergencyBackupPending()
  check('应急备份：已落盘章节不写备份', JSON.parse(storage.getItem(key)).draft === '旧内容+退出前没落盘的新增段落')

  const r = load({ storage })
  r.S.data.outline[0].draft = '旧内容'
  const restored = await r.q.recoverEmergencyBackups('p1')
  check('应急恢复：磁盘仍是备份时的基准 → 静默恢复新内容', restored === 1 && r.S.data.outline[0].draft === '旧内容+退出前没落盘的新增段落', { restored, draft: r.S.data.outline[0].draft })
  check('应急恢复：恢复后清掉备份并排一次保存', storage.getItem(key) === null && r.timers.size === 1, { key: storage.getItem(key), timers: r.timers.size })
}
{
  const storage = makeStorage()
  const key = 'wd_unsaved::p1::c1'
  storage.setItem(key, JSON.stringify({ draft: '未知来源的备份', baseHash: 'different-base', at: Date.now() }))
  let asked = 0
  const r = load({ storage, confirm: async () => { asked++; return false } })
  r.S.data.outline[0].draft = '磁盘上更新的内容'
  const restored = await r.q.recoverEmergencyBackups('p1')
  check('应急恢复：磁盘已变化时不静默覆盖，询问后按用户选择丢弃', asked === 1 && restored === 0 && r.S.data.outline[0].draft === '磁盘上更新的内容' && storage.getItem(key) === null, { asked, restored, draft: r.S.data.outline[0].draft })
}
{
  const storage = makeStorage()
  const key = 'wd_unsaved::p1::c1'
  storage.setItem(key, JSON.stringify({ draft: '尚未同步过的备份', baseHash: '', at: Date.now() }))
  let asked = 0
  const r = load({ storage, confirm: async () => { asked++; return false } })
  r.S.data.outline[0].draft = '磁盘上更新的内容'
  const restored = await r.q.recoverEmergencyBackups('p1')
  check('应急恢复：缺少基准指纹时无法确认磁盘未变，必须询问而不是静默覆盖', asked === 1 && restored === 0 && r.S.data.outline[0].draft === '磁盘上更新的内容', { asked, restored, draft: r.S.data.outline[0].draft })
}
{
  const storage = makeStorage()
  const { S, q, calls } = load({ storage })
  S.data.outline[0].draft = '有待保存修改'
  q.emergencyBackupPending()
  S.data.outline[0].draft = ''
  q.markOutlineSynced()
  S.data.outline[0].draft = '正常保存'
  await q.saveOutlineNow()
  check('正常保存成功后清理应急备份', calls.length === 1 && storage.getItem('wd_unsaved::p1::c1') === null, { calls: calls.length, key: storage.getItem('wd_unsaved::p1::c1') })
}

/* ── 注释：只改注释走按章 /comments，不改动整棵大纲 ── */
{
  const { S, q, calls } = load()
  await q.saveOutlineNow()
  S.data.outline[0].comments = [{ id: 'cm1', marker: 1, body: '注一', quote: '正文', exportable: true }]
  const r = await q.saveOutlineNow()
  const seq = calls.map(c => c.method + ' ' + c.p.replace('/projects/p1', '')).join(' | ')
  check('只有注释变了：走按章 PUT /comments，不再 PUT 整棵大纲或草稿', r === true && seq === 'PUT /outline | PUT /chapters/c1/comments', seq)
  check('PUT /comments 只带这一章的 comments，不带整棵大纲', Array.isArray(calls[1].body.comments) && calls[1].body.comments[0].body === '注一' && !('chapters' in calls[1].body), calls[1].body)
  const again = await q.saveOutlineNow()
  check('注释没有新变化：不再发请求', again === true && calls.length === 2, calls.length)
}

{
  const { S, q, calls } = load()
  await q.saveOutlineNow()
  S.data.outline[0].draft = '正文[^1]'
  S.data.outline[0].comments = [{ id: 'cm1', marker: 1, body: '注一', quote: '', exportable: true }]
  const r = await q.saveOutlineNow()
  const seq = calls.map(c => c.method + ' ' + c.p.replace('/projects/p1', '')).join(' | ')
  check('草稿和注释同时改：分别走 /draft 与 /comments', r === true && seq === 'PUT /outline | PUT /chapters/c1/draft | PUT /chapters/c1/comments', seq)
}

{
  const storage = makeStorage()
  const { S, q } = load({ storage })
  S.data.outline[0].draft = '正文[^1]'
  S.data.outline[0].comments = [{ id: 'cm1', marker: 1, body: '旧注释', quote: '正文', exportable: true }]
  q.markOutlineSynced()
  S.data.outline[0].comments[0].body = '未落盘的新注释'
  q.emergencyBackupPending()
  const key = 'wd_unsaved::p1::c1'
  const payload = JSON.parse(storage.getItem(key) || 'null')
  check('应急备份：只改注释也会写入备份槽（带注释与基准）',
    payload && Array.isArray(payload.comments) && payload.comments[0].body === '未落盘的新注释' && typeof payload.baseComments === 'string', payload && { hasComments: Array.isArray(payload.comments) })
  const r = load({ storage })
  r.S.data.outline[0].draft = '正文[^1]'
  r.S.data.outline[0].comments = [{ id: 'cm1', marker: 1, body: '旧注释', quote: '正文', exportable: true }]
  const restored = await r.q.recoverEmergencyBackups('p1')
  check('应急恢复：草稿未变但注释未落盘 → 恢复注释内容',
    restored === 1 && r.S.data.outline[0].comments[0].body === '未落盘的新注释' && r.S.data.outline[0].draft === '正文[^1]', { restored, comments: r.S.data.outline[0].comments })
}

/* BE-6：笔记详情 550ms 防抖窗口内的草稿，卸载时同样写进应急槽（独立前缀，不干扰章节恢复） */
{
  const storage = makeStorage()
  const { S, q } = load({ storage })
  q.markOutlineSynced()
  S.transient.libDetailState = { kind: 'note', id: 'n1', isNew: false, dirty: true, title: '标题', content: '没来得及保存的笔记正文', tags: '甲, 乙', doc: null }
  q.emergencyBackupPending()
  let payload = null
  try { payload = JSON.parse(storage.getItem('wd_unsaved_note::p1::n1')) } catch { payload = null }
  check('笔记应急备份：未落盘笔记草稿写入 wd_unsaved_note:: 槽位', payload && payload.title === '标题' && payload.content === '没来得及保存的笔记正文' && payload.tags === '甲, 乙', payload)
  // 章节应急恢复不能把笔记的应急槽当成「找不到章节」而删掉
  await q.recoverEmergencyBackups('p1')
  check('笔记应急备份：recoverEmergencyBackups 不碰笔记应急槽', storage.getItem('wd_unsaved_note::p1::n1') !== null)
  const taken = q.takeLibDetailEmergency('p1', 'n1')
  check('笔记应急恢复：取走应急稿并删除槽位（取走即删）', taken && taken.content === '没来得及保存的笔记正文' && storage.getItem('wd_unsaved_note::p1::n1') === null, taken)
  check('笔记应急恢复：槽位取空后再次读取返回 null', q.takeLibDetailEmergency('p1', 'n1') === null)
  S.transient.libDetailState = { kind: 'note', id: 'n2', isNew: false, dirty: true, title: 't', content: 'c', tags: '', doc: null }
  q.emergencyBackupPending()
  check('笔记应急备份：第二条笔记写入各自槽位', storage.getItem('wd_unsaved_note::p1::n2') !== null)
  q.clearLibDetailEmergency('p1', 'n2')
  check('笔记应急备份：保存成功后 clearLibDetailEmergency 清槽', storage.getItem('wd_unsaved_note::p1::n2') === null)
  S.transient.libDetailState = { kind: 'note', id: 'n3', isNew: false, dirty: false, title: 't', content: 'c', tags: '', doc: null }
  q.emergencyBackupPending()
  check('笔记应急备份：无未保存改动不写槽', storage.getItem('wd_unsaved_note::p1::n3') === null)
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient save queue ok（${total} 项）`)
