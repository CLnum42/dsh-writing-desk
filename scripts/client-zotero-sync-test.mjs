// 回归测试（纯 Node）：Zotero 改动同步弹窗里，更新 / 冲突处理请求在途切项目或弹窗已关闭时，
// 旧项目响应不能把旧项目笔记摘要写进新项目状态，也不能误关新项目后来打开的弹窗。
//
// 运行：node scripts/client-zotero-sync-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { trZh } from './i18n-zh-test-util.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fileSrc = fs.readFileSync(path.join(root, 'src', 'client', '19p-zotero-sync.js'), 'utf8')
const factory = new Function(
  'S', 'h', 'ic', 'showModal', 'closeModal', 'topModal', 'toast', 'refreshChapterView', 'refreshMaterialViews', 'invalidateNoteFullCache',
  'setNotesData', 'fetchNotesSummaryRequest', 'applyZoteroSyncRequest', 'checkZoteroSyncRequest',
  'resolveZoteroSyncNoteRequest', 'colorSwatch', 'colorLabel', 'tr',
  `${fileSrc}\nreturn { openZoteroSyncModal }`,
)

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

function makeEl(tag, props, ...kids) {
  const el = {
    tag, props: props || {}, children: [], listeners: {}, style: {}, dataset: {},
    className: (props && props.class) || '', textContent: '', value: '', disabled: false,
    _html: '',
  }
  Object.defineProperty(el, 'innerHTML', {
    get() { return el._html },
    set(v) { el._html = v; el.children = [] },
  })
  el.appendChild = c => { el.children.push(c); return c }
  el.addEventListener = (type, fn) => { (el.listeners[type] = el.listeners[type] || []).push(fn) }
  el.setAttribute = () => {}
  el.classList = { add() {}, remove() {}, toggle() {}, contains() { return false } }
  el.querySelector = () => null
  el.querySelectorAll = () => []
  const add = k => { if (Array.isArray(k)) k.forEach(add); else if (k !== null && k !== undefined) el.children.push(k) }
  kids.forEach(add)
  return el
}

function h(tag, props, ...kids) { return makeEl(tag, props, ...kids) }
function ic() { return '' }
function textOf(el) {
  if (typeof el === 'string') return el
  if (!el || typeof el !== 'object') return ''
  return String(el.textContent || '') + el.children.map(textOf).join('')
}
function allEls(rootEl, out = []) {
  if (!rootEl || typeof rootEl !== 'object') return out
  out.push(rootEl)
  for (const c of rootEl.children || []) allEls(c, out)
  return out
}
function buttonByText(rootEl, text) {
  return allEls(rootEl).find(el => el.tag === 'button' && textOf(el).includes(text) && el.props && typeof el.props.onClick === 'function')
}
function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
async function flush(n = 8) {
  for (let i = 0; i < n; i++) await Promise.resolve()
}

function changedData() {
  return {
    changed: [{ noteId: 'n1', title: '旧笔记', changes: ['content'], from: { content: '旧内容' }, to: { content: '新内容' } }],
    edited: [], deleted: [], unchanged: 0, checked: 1,
  }
}

function editedData() {
  return {
    changed: [],
    edited: [{ noteId: 'n2', title: '冲突笔记', changes: ['content'], from: { content: '本地内容' }, to: { content: 'Zotero 内容' } }],
    deleted: [], unchanged: 0, checked: 1,
  }
}

// 用可注入 pending 的工厂重写一版 harness，供在途场景使用
function makeHarnessWithPendingApply(opts = {}) {
  const calls = {
    toast: [], setNotes: [], refresh: 0, close: 0, fetch: [], apply: [], resolve: [], check: [],
    topModal: { overlay: null },
  }
  const overlay = { id: 'sync-modal' }
  calls.topModal.overlay = overlay
  let modalOpts = null
  const S = {
    data: { project: { id: 'p1', name: '旧项目' }, notes: [{ id: 'n1', title: '旧笔记' }], outline: [] },
    cache: { noteFull: { n1: { id: 'n1', content: '旧全文' } } },
    ui: {},
  }
  const api = factory(
    S, h, ic,
    o => { modalOpts = o; return overlay },
    () => { calls.close++ },
    () => calls.topModal,
    (msg, kind) => { calls.toast.push({ msg, kind }) },
    () => { calls.refresh++ },
    () => { calls.refresh++ },
    ids => {
      S.cache.noteFull = S.cache.noteFull || {}
      if (Array.isArray(ids) && ids.length) { for (const id of ids) delete S.cache.noteFull[id] }
      else { for (const k of Object.keys(S.cache.noteFull)) delete S.cache.noteFull[k] }
    },
    notes => { calls.setNotes.push(notes); S.data.notes = notes },
    async pid => { calls.fetch.push(pid); return { notes: opts.fetchNotes || [{ id: 'n1', title: '新摘要' }] } },
    (pid, ids) => {
      calls.apply.push({ pid, ids })
      if (opts.applyPending) return opts.applyPending.promise
      return Promise.resolve(opts.applyResult || { updated: 1 })
    },
    async pid => {
      calls.check.push(pid)
      if (opts.checkImpl) return opts.checkImpl(calls.check.length)
      return opts.initialData || changedData()
    },
    (pid, noteId, action) => {
      calls.resolve.push({ pid, noteId, action })
      if (opts.resolvePending) return opts.resolvePending.promise
      return Promise.resolve({ changed: true })
    },
    () => '',
    v => String(v),
    trZh,
  )
  return { S, api, calls, modal: () => modalOpts }
}

/* ── 1）更新请求在途切项目 ── */
{
  const pending = deferred()
  const { S, api, calls, modal } = makeHarnessWithPendingApply({ applyPending: pending })
  api.openZoteroSyncModal()
  await flush()
  const btn = buttonByText(modal().footer, '更新所选')
  check('初始检查后出现可点击的「更新所选（1）」按钮', !!btn)
  btn.props.onClick()
  check('更新请求仍发往发起项目 p1 且带勾选笔记', calls.apply.length === 1 && calls.apply[0].pid === 'p1' && calls.apply[0].ids.join(',') === 'n1')
  // 请求在途：关闭弹窗并切到新项目
  S.data.project = { id: 'p2', name: '新项目' }
  S.data.notes = [{ id: 'p2n', title: '新项目笔记' }]
  S.cache.noteFull = { keep: { id: 'keep' } }
  pending.resolve({ updated: 1 })
  await flush()
  check('更新在途切项目：不再拉取旧项目摘要写入新项目，不刷新、不弹提示、不关新项目弹窗',
    calls.fetch.length === 0 && calls.setNotes.length === 0 && calls.refresh === 0
      && calls.close === 0 && calls.toast.length === 0
      && S.data.notes.length === 1 && S.data.notes[0].id === 'p2n'
      && S.cache.noteFull && S.cache.noteFull.keep && !S.cache.noteFull.n1,
    { calls, state: { notes: S.data.notes, cache: S.cache.noteFull } })
}

/* ── 2）同项目正常更新：拉取摘要、刷新、只关自己的弹窗并弹成功提示 ── */
{
  const { S, api, calls, modal } = makeHarnessWithPendingApply()
  api.openZoteroSyncModal()
  await flush()
  const btn = buttonByText(modal().footer, '更新所选')
  btn.props.onClick()
  await flush()
  check('同项目更新成功：按 p1 拉摘要并写回、清全文缓存、刷新、关闭本弹窗并提示已更新',
    calls.fetch.length === 1 && calls.fetch[0] === 'p1'
      && calls.setNotes.length === 1 && calls.setNotes[0][0].title === '新摘要'
      && calls.refresh === 1 && calls.close === 1
      && calls.toast.length === 1 && String(calls.toast[0].msg).includes('已更新 1 条笔记')
      && S.data.project.id === 'p1',
    calls)
}

/* ── 3）同项目但本弹窗已被用户关掉、后来又开了别的弹窗：更新完不误关新弹窗 ── */
{
  const { api, calls, modal } = makeHarnessWithPendingApply()
  api.openZoteroSyncModal()
  await flush()
  const btn = buttonByText(modal().footer, '更新所选')
  btn.props.onClick()
  // 模拟本弹窗关闭后用户打开了另一个弹窗（topModal 是别人）
  calls.topModal.overlay = { id: 'other-modal' }
  await flush()
  check('更新期间用户已关掉同步弹窗并打开别的弹窗：数据照常刷新但不误关新弹窗',
    calls.fetch.length === 1 && calls.setNotes.length === 1 && calls.refresh === 1
      && calls.close === 0 && calls.toast.length === 1,
    calls)
}

/* ── 4）冲突处理（采用 Zotero）在途切项目：不写新项目状态、不弹旧提示 ── */
{
  const pending = deferred()
  const { S, api, calls, modal } = makeHarnessWithPendingApply({ initialData: editedData(), resolvePending: pending })
  api.openZoteroSyncModal()
  await flush()
  const btn = buttonByText(modal().content, '采用 Zotero')
  check('「两边都改过」区域出现「采用 Zotero」按钮', !!btn)
  btn.props.onClick()
  check('冲突处理请求仍发往发起项目 p1', calls.resolve.length === 1 && calls.resolve[0].pid === 'p1' && calls.resolve[0].action === 'take-remote')
  S.data.project = { id: 'p2', name: '新项目' }
  S.data.notes = [{ id: 'p2n', title: '新项目笔记' }]
  S.cache.noteFull = { keep: { id: 'keep' } }
  pending.resolve({ changed: true })
  await flush()
  check('冲突处理在途切项目：不拉旧摘要、不覆盖新项目笔记、不刷新、不弹提示',
    calls.fetch.length === 0 && calls.setNotes.length === 0 && calls.refresh === 0
      && calls.toast.length === 0 && S.data.notes[0].id === 'p2n'
      && calls.check.length === 1,
    { calls, notes: S.data.notes })
}

/* ── 5）同项目冲突处理仍正常：写回摘要、提示、重新检查 ── */
{
  const { api, calls, modal } = makeHarnessWithPendingApply({ initialData: editedData() })
  api.openZoteroSyncModal()
  await flush()
  const btn = buttonByText(modal().content, '采用 Zotero')
  btn.props.onClick()
  await flush(12)
  check('同项目冲突处理正常：拉摘要写回、提示成功并重新检查',
    calls.fetch.length === 1 && calls.fetch[0] === 'p1' && calls.setNotes.length === 1
      && calls.refresh === 1 && calls.toast.length === 1 && String(calls.toast[0].msg).includes('已采用 Zotero 版本')
      && calls.check.length >= 2,
    calls)
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient zotero sync ok（${total} 项）`)
