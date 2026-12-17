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

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = sharedSources(root).join('\n') + '\nconst flatten = flattenOutline\n' + fs.readFileSync(path.join(root, 'src', 'client', '06-save-queue.js'), 'utf8') + `
  return { createSerialQueue, scheduleSave, saveOutlineNow, flushSave, mutateChapter }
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

function load({ api, confirm } = {}) {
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
  const fakeApi = api || (async (p, o = {}) => ({ revision: (o.body && o.body.baseRevision) + 1 }))
  const factory = new Function('S', 'api', 'toast', 'confirmDialog', 'refreshChapterView', 'document', 'fmtTime', 'saveTimer', 'saveDirty', 'setTimeout', 'clearTimeout', src)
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
  const { S, q, calls } = load({ api: (p, o) => new Promise(res => gates.push(() => res({ revision: (o.body && o.body.baseRevision) + 1 }))) })
  const a = q.saveOutlineNow()
  const b = q.saveOutlineNow()
  await tick()
  check('串行：前一个请求没完成时，后一个不发出', calls.length === 1, calls.length)
  S.data.outline[0].draft = '排队期间的修改'
  gates[0]()
  check('第一次保存成功', (await a) === true)
  await tick()
  check('串行：前一个完成后才发第二个', calls.length === 2, calls.length)
  check('body 在轮到时才取：带上排队期间的新修改', calls[0].body.chapters[0].draft === '排队期间的修改', calls[0].body.chapters[0].draft)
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

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient save queue ok（${total} 项）`)
