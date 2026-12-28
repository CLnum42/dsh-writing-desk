// 回归测试（纯 Node）：笔记详情自动保存 / 新建期间切项目，不能把旧项目响应写进新项目，也不能因详情已重置而崩溃。
//
// 运行：node scripts/client-note-save-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fileSrc = fs.readFileSync(path.join(root, 'src', 'client', '19g5-render-lib-detail.js'), 'utf8')
const src = `${fileSrc}\nreturn { saveLibDetailNote, reloadLibDetailNoteFromServer, flushLibDetailNote }`

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

function load({ createNoteImpl, saveNoteImpl } = {}) {
  const S = {
    data: { project: { id: 'p1' }, notes: [] },
    ui: { libDetail: null },
    transient: { libDetailState: null },
    cache: { noteFull: {} },
  }
  const calls = { create: [], save: [], prepend: 0, replace: 0, toast: [], refresh: 0, fetch: 0, update: 0, cleared: [] }
  const factory = new Function(
    'S', 'libDetailNoteIsBlank', 'createNoteRequest', 'saveNoteFromDetailRequest', 'prependNoteSummary', 'replaceNoteSummary',
    'normalizeRichDoc', 'legacyContentToRichDoc', 'toast', 'refreshDetailAfterCreate',
    'fetchNoteDetailRequest', 'updateNoteSummary', 'refreshRegion', 'clearLibDetailEmergency',
    src,
  )
  const q = factory(
    S,
    () => false,
    async (pid, payload) => {
      calls.create.push({ pid, payload })
      if (createNoteImpl) return createNoteImpl(pid, payload, S, calls)
      return { note: { id: 'n_new', title: payload.title, content: payload.content, tags: payload.tags || [], updatedAt: 't_new' } }
    },
    async (pid, id, payload) => {
      calls.save.push({ pid, id, payload })
      if (saveNoteImpl) return saveNoteImpl(pid, id, payload, S, calls)
      return { note: { id, title: payload.title, content: payload.content, tags: payload.tags || [], updatedAt: 't2' } }
    },
    note => { calls.prepend++; S.data.notes.unshift(note) },
    (id, note) => { calls.replace++; const i = S.data.notes.findIndex(n => n.id === id); if (i >= 0) S.data.notes[i] = note },
    d => d,
    text => ({ type: 'doc', content: [] }),
    (msg, kind) => { calls.toast.push({ msg, kind }) },
    () => { calls.refresh++ },
    async () => { calls.fetch++; return { note: null } },
    () => { calls.update++ },
    () => {},
    (pid, id) => { calls.cleared.push([pid, id]) },
  )
  return { S, q, calls }
}

function newState(over = {}) {
  return {
    kind: 'note', id: null, isNew: true, title: '新笔记', content: '内容', tags: '', doc: null,
    dirty: true, error: '', saving: false, baseUpdatedAt: '', _savePromise: null, _postCreateBtns: [], ...over,
  }
}

/* ── 1）新建笔记请求返回前切项目：丢弃响应，不污染新项目，也不因详情状态已清空而抛错 ── */
{
  const { S, q, calls } = load({
    createNoteImpl: async (pid, payload, s) => {
      s.data.project = { id: 'p2' }
      s.data.notes = [{ id: 'p2_own', title: '新项目自己的笔记' }]
      s.transient.libDetailState = null
      s.ui.libDetail = null
      return { note: { id: 'n_old', title: payload.title, content: payload.content, tags: [], updatedAt: 't_old' } }
    },
  })
  const st = newState()
  S.transient.libDetailState = st
  S.ui.libDetail = { kind: 'note', id: null }
  let err = null
  let ok = null
  try { ok = await q.saveLibDetailNote({ silent: true }) } catch (e) { err = e }
  check('新建笔记期间切项目：保存返回 false 且不抛错（详情状态已清空也不崩）',
    ok === false && !err && st.saving === false,
    { ok, err: err && err.message, saving: st.saving })
  check('新建笔记期间切项目：请求仍发往发起项目 p1，且不把新笔记写进新项目列表 / 选中态',
    calls.create.length === 1 && calls.create[0].pid === 'p1' && calls.prepend === 0 && calls.replace === 0
      && S.data.notes.length === 1 && S.data.notes[0].id === 'p2_own' && S.ui.libDetail === null && st.id === null,
    { calls, notes: S.data.notes, ui: S.ui.libDetail, stId: st.id })
}

/* ── 2）修改笔记请求返回前切项目：不替换新项目列表 / 缓存里的同 id 数据 ── */
{
  const oldNote = { id: 'n1', title: '旧', content: '旧内容', tags: [], updatedAt: 't1' }
  const { S, q, calls } = load({
    saveNoteImpl: async (pid, id, payload, s) => {
      s.data.project = { id: 'p2' }
      s.data.notes = [{ id: 'p2_own', title: '新项目自己的笔记' }]
      s.cache.noteFull = { n1: { id: 'n1', title: '新项目缓存' } }
      s.transient.libDetailState = null
      s.ui.libDetail = null
      return { note: { id, title: payload.title, content: payload.content, tags: [], updatedAt: 't2' } }
    },
  })
  S.data.notes = [oldNote]
  S.cache.noteFull = { n1: oldNote }
  const st = newState({ id: 'n1', isNew: false, baseUpdatedAt: 't1' })
  S.transient.libDetailState = st
  S.ui.libDetail = { kind: 'note', id: 'n1' }
  let err = null
  let ok = null
  try { ok = await q.saveLibDetailNote({ silent: true }) } catch (e) { err = e }
  check('修改笔记期间切项目：返回 false、不抛错、不覆盖新项目列表与 noteFull 缓存',
    ok === false && !err && calls.save.length === 1 && calls.save[0].pid === 'p1' && calls.replace === 0
      && S.data.notes.length === 1 && S.data.notes[0].id === 'p2_own'
      && S.cache.noteFull.n1.title === '新项目缓存' && S.ui.libDetail === null,
    { ok, err: err && err.message, calls, notes: S.data.notes, cache: S.cache.noteFull, ui: S.ui.libDetail })
}

/* ── 3）同项目新建笔记：保持正常创建、回填选中态并在状态仍当前时刷新清单与按钮 ── */
{
  const { S, q, calls } = load()
  const st = newState()
  S.transient.libDetailState = st
  S.ui.libDetail = { kind: 'note', id: null }
  const btn = { style: { display: 'none' } }
  st._postCreateBtns = [btn]
  const ok = await q.saveLibDetailNote({ silent: true })
  check('同项目新建笔记仍正常创建并回填详情 / 刷新清单',
    ok === true && calls.create.length === 1 && calls.create[0].pid === 'p1' && st.id === 'n_new' && st.isNew === false
      && S.ui.libDetail && S.ui.libDetail.id === 'n_new' && S.data.notes.length === 1 && btn.style.display === '' && calls.refresh === 1,
    { ok, calls, st, ui: S.ui.libDetail, notes: S.data.notes, display: btn.style.display })
}

/* ── 3b）新建笔记响应丢失后重试：复用 clientRequestId，避免重复创建；服务端重放回来也不重复插入摘要 ── */
{
  let attempt = 0
  const { S, q, calls } = load({
    createNoteImpl: async (pid, payload) => {
      attempt++
      if (attempt === 1) throw new Error('请求超时')
      return { note: { id: 'n_retry', title: payload.title, content: payload.content, tags: payload.tags || [], updatedAt: 't_retry' }, replayed: false }
    },
  })
  const st = newState()
  S.transient.libDetailState = st
  S.ui.libDetail = { kind: 'note', id: null }
  const first = await q.saveLibDetailNote({ silent: true })
  const second = await q.saveLibDetailNote({ silent: true })
  const idA = calls.create[0] && calls.create[0].payload.clientRequestId
  const idB = calls.create[1] && calls.create[1].payload.clientRequestId
  check('新建笔记失败重试：两次请求复用同一 clientRequestId，成功后只生成一条笔记',
    first === false && second === true && calls.create.length === 2 && !!idA && idA === idB && st.id === 'n_retry' && st.isNew === false && S.data.notes.length === 1 && calls.prepend === 1,
    { first, second, idA, idB, stId: st.id, notes: S.data.notes.length })

  // 第一次实际已落盘、重试返回同一条已有笔记：按 replace 更新摘要，不重复 prepend
  const existing = { id: 'n_existing', title: '旧标题', content: '旧', tags: [], updatedAt: 't_old' }
  const load2 = load({
    createNoteImpl: async (pid, payload) => ({ note: { id: 'n_existing', title: payload.title, content: payload.content, tags: payload.tags || [], updatedAt: 't_new' }, replayed: true }),
  })
  load2.S.data.notes = [existing]
  const st2 = newState({ title: '新标题', content: '重试内容' })
  load2.S.transient.libDetailState = st2
  load2.S.ui.libDetail = { kind: 'note', id: null }
  const ok2 = await load2.q.saveLibDetailNote({ silent: true })
  check('新建笔记重放：返回已在清单里的同 id 笔记时更新摘要而非重复插入',
    ok2 === true && load2.calls.create[0].payload.clientRequestId && load2.calls.prepend === 0 && load2.calls.replace === 1 && load2.S.data.notes.length === 1 && load2.S.data.notes[0].title === '新标题',
    { ok2, calls: load2.calls, notes: load2.S.data.notes })
}

/* ── 4）同项目修改笔记：正常替换摘要与缓存 ── */
{
  const { S, q, calls } = load()
  const oldNote = { id: 'n1', title: '旧', content: '旧内容', tags: [], updatedAt: 't1' }
  S.data.notes = [oldNote]
  S.cache.noteFull = { n1: oldNote }
  const st = newState({ id: 'n1', isNew: false, title: '新标题', content: '新内容', baseUpdatedAt: 't1' })
  S.transient.libDetailState = st
  S.ui.libDetail = { kind: 'note', id: 'n1' }
  const ok = await q.saveLibDetailNote({ silent: true })
  check('同项目修改笔记仍正常保存并更新摘要与缓存',
    ok === true && calls.save.length === 1 && calls.replace === 1 && S.data.notes[0].title === '新标题'
      && S.cache.noteFull.n1.title === '新标题' && st.dirty === false,
    { ok, calls, notes: S.data.notes, cache: S.cache.noteFull, st })
}

/* ── 5）离开详情触发 flush 期间切项目：保存作废但不崩、不弹“保存失败” ── */
{
  const { S, q, calls } = load({
    createNoteImpl: async (pid, payload, s) => {
      s.data.project = { id: 'p2' }
      s.data.notes = []
      s.transient.libDetailState = null
      s.ui.libDetail = null
      return { note: { id: 'n_old', title: payload.title, content: payload.content, tags: [], updatedAt: 't_old' } }
    },
  })
  const st = newState()
  S.transient.libDetailState = st
  S.ui.libDetail = { kind: 'note', id: null }
  let err = null
  let ok = null
  try { ok = await q.flushLibDetailNote() } catch (e) { err = e }
  check('flush 期间切项目：返回 false、不抛错、不弹保存失败提示',
    ok === false && !err && calls.toast.length === 0 && S.ui.libDetail === null && S.data.notes.length === 0,
    { ok, err: err && err.message, toast: calls.toast, ui: S.ui.libDetail, notes: S.data.notes })
}

/* ── 6）BE-6：保存请求在途时详情被卸载（resetLibDetail 标 _disposed）：成功后不回写旧编辑态、不弹提示、清应急槽 ── */
{
  let release = null
  const { S, q, calls } = load({
    saveNoteImpl: async (pid, id, payload) => {
      await new Promise(r => { release = r })
      return { note: { id, title: payload.title, content: payload.content, tags: payload.tags || [], updatedAt: 't9' } }
    },
  })
  const st = newState({ id: 'n1', isNew: false, title: '原标题', content: '旧正文', baseUpdatedAt: 't1' })
  S.transient.libDetailState = st
  S.ui.libDetail = { kind: 'note', id: 'n1' }
  const p = q.saveLibDetailNote()
  await new Promise(r => setTimeout(r, 0))
  st._disposed = true
  S.transient.libDetailState = null
  release()
  const ok = await p
  check('卸载后在途保存：成功后不回写已丢弃编辑态、不弹提示、清掉应急槽',
    ok === true && st.title === '原标题' && st.content === '旧正文' && st.dirty === false && calls.toast.length === 0
      && calls.cleared.length === 1 && calls.cleared[0][0] === 'p1' && calls.cleared[0][1] === 'n1',
    { ok, title: st.title, dirty: st.dirty, toast: calls.toast, cleared: calls.cleared })
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient note save ok（${total} 项）`)