// 回归测试（纯 Node）：本地文件批量导入（src/client/11-actions-files.js）。
//
// 场景：导入进行中用户切到另一个项目，上传与转笔记仍必须落在发起导入的项目，
// 刷新阶段和收尾 UI（关闭弹窗 / 切到收件箱）不能影响当前项目。
//
// 运行：node scripts/client-file-import-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { trZh } from './i18n-zh-test-util.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fileSrc = fs.readFileSync(path.join(root, 'src', 'client', '11-actions-files.js'), 'utf8')
const src = `
  const BASE = '/api/writing-desk'
  ${fileSrc}
  return { importFileList, uploadFileRaw }
`

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

function makeFile(name) {
  return { name, type: 'text/plain', webkitRelativePath: name }
}

function load({ onFetch, apiImpl } = {}) {
  const S = {
    data: {
      project: { id: 'p1' },
      notes: [{ id: 'n0', title: '旧笔记' }],
      files: [],
    },
    ui: { noteScope: 'all' },
    transient: { _importingFiles: false, importProgress: null, importPanelRepaint: null },
    cache: { noteFull: {} },
  }
  const toasts = []
  const calls = { api: [], apiOpts: [], fetch: [], closeModal: 0, setSeg: [], refreshChapterView: 0, dismissed: 0, cancel: null }
  const progress = { update() {}, finish() {}, dismiss() { calls.dismissed++ } }
  const fetchStub = async (url, opts) => {
    calls.fetch.push(String(url))
    if (onFetch) await onFetch(url, opts, S)
    return {
      ok: true,
      status: 200,
      json: async () => ({ file: { id: 'f_' + calls.fetch.length, name: 'x.txt', hasText: true } }),
      text: async () => '',
    }
  }
  const apiStub = async (p, o = {}) => {
    calls.api.push((o.method || 'GET') + ' ' + p)
    calls.apiOpts.push({ path: p, opts: o })
    if (apiImpl) return apiImpl(p, o, S, calls)
    return { ok: true }
  }
  const factory = new Function(
    'S', 'api', 'fetch', 'toast', 'progressToast', 'setNotesData',
    'currentSeg', 'setSeg', 'render', 'refreshChapterView', 'refreshMaterialViews', 'closeModal', 'openLibDetail', 'tr',
    src,
  )
  const q = factory(
    S,
    apiStub,
    fetchStub,
    (msg, kind, opts) => { toasts.push({ msg, kind, opts }) },
    opts => { calls.cancel = opts && opts.onCancel; return progress },
    notes => { S.data.notes = notes },
    () => 'notes',
    seg => { calls.setSeg.push(seg) },
    () => {},
    () => { calls.refreshChapterView++ },
    () => { calls.refreshChapterView++ },
    () => { calls.closeModal++ },
    () => {},
    trZh,
  )
  return { S, q, toasts, calls }
}

/* ── 导入中途切换项目：请求仍固定发往发起项目，刷新与收尾不碰当前项目 ── */
{
  const p1Notes = [{ id: 'n0', title: '旧笔记' }]
  let nextId = 0
  const { S, q, toasts, calls } = load({
    onFetch: async () => {
      // 首次上传期间用户切到了 p2
      if (S.data.project && S.data.project.id === 'p1') {
        S.data.project = { id: 'p2' }
        S.data.notes = [{ id: 'p2_1', title: '另一个项目的笔记' }]
        S.data.files = [{ id: 'p2_f1', name: 'p2.txt' }]
      }
    },
    apiImpl: async (p, o, s) => {
      if (p.includes('/notes/from-file')) {
        const id = 'n' + (++nextId)
        const note = { id, title: '导入笔记 ' + id }
        p1Notes.push(note)
        return { note }
      }
      if (p.includes('/notes?summary=1')) return { notes: p.includes('/p1/') ? p1Notes.slice() : s.data.notes.slice() }
      if (p.includes('/files')) return { files: p.includes('/p1/') ? [{ id: 'f1' }] : s.data.files.slice() }
      return { ok: true }
    },
  })
  await q.importFileList([makeFile('a.txt'), makeFile('b.txt')], false)
  check('切换项目后：上传与转笔记仍全部发往发起导入的 p1',
    calls.fetch.length === 2 && calls.fetch.every(u => u.includes('/projects/p1/files/raw-upload'))
      && calls.api.slice(0, 2).every(x => x.includes('POST /projects/p1/notes/from-file')),
    { fetch: calls.fetch, api: calls.api })
  check('切换项目后：不把旧项目的笔记 / 文件刷新覆盖到当前项目 p2',
    S.data.notes.length === 1 && S.data.notes[0].id === 'p2_1' && S.data.files.length === 1 && S.data.files[0].id === 'p2_f1',
    { notes: S.data.notes, files: S.data.files })
  check('切换项目后：不关闭当前页面弹窗、不切换当前项目的收件箱视图',
    calls.closeModal === 0 && calls.setSeg.length === 0 && !calls.api.some(x => x.includes('/projects/p2/')), calls)
  check('切换项目后：提示导入结果落在原项目并清理导入状态',
    toasts.some(t => String(t.msg).includes('原项目') && String(t.msg).includes('2 条'))
      && S.transient._importingFiles === false && S.transient.importProgress === null && calls.dismissed === 1,
    { toasts, transient: S.transient })
}

/* ── 同一项目正常导入：刷新列表并切到收件箱 ── */
{
  let nextId = 0
  const p1Notes = [{ id: 'n0', title: '旧笔记' }]
  const { S, q, toasts, calls } = load({
    apiImpl: async (p, o) => {
      if (p.includes('/notes/from-file')) {
        const id = 'n' + (++nextId)
        const note = { id, title: '导入笔记 ' + id }
        p1Notes.push(note)
        return { note }
      }
      if (p.includes('/notes?summary=1')) return { notes: p1Notes.slice() }
      if (p.includes('/files')) return { files: [{ id: 'f1' }] }
      return { ok: true }
    },
  })
  await q.importFileList([makeFile('a.txt')], false)
  check('同项目导入：上传与转笔记走原项目并刷新到新笔记',
    calls.fetch.length === 1 && calls.fetch[0].includes('/projects/p1/files/raw-upload')
      && calls.api.includes('POST /projects/p1/notes/from-file')
      && S.data.notes.some(n => n.id === 'n1') && S.data.files.some(f => f.id === 'f1'),
    { calls, notes: S.data.notes })
  check('同项目导入：完成后切到收件箱并关闭导入弹窗',
    calls.closeModal === 1 && calls.setSeg.includes('inbox') && S.ui.noteScope === 'inbox'
      && toasts.some(t => String(t.msg).includes('已导入 1 条笔记')),
    { calls, ui: S.ui, toasts })
  const fromFileCall = calls.apiOpts.find(x => x.path.includes('/notes/from-file'))
  check('同项目导入：转笔记请求带 AbortSignal（取消能传到请求层）',
    !!(fromFileCall && fromFileCall.opts.signal && typeof fromFileCall.opts.signal.aborted === 'boolean'), fromFileCall)
}

/* ── 上传返回时已取消：不再发 from-file 创建笔记（服务端另有同文件幂等兜底） ── */
{
  let cancelledTriggered = false
  const p1Notes = [{ id: 'n0', title: '旧笔记' }]
  const { S, q, calls } = load({
    onFetch: async () => {
      // 上传响应刚回来、worker 继续之前用户点了取消
      if (!cancelledTriggered && calls.cancel) { cancelledTriggered = true; calls.cancel() }
    },
    apiImpl: async (p) => {
      if (p.includes('/notes?summary=1')) return { notes: p1Notes.slice() }
      if (p.includes('/files')) return { files: [] }
      return { note: { id: 'should_not_create', title: '不应创建' } }
    },
  })
  await q.importFileList([makeFile('cancel.txt')], false)
  check('上传返回时已取消：不调用 from-file / from-image 创建笔记',
    calls.fetch.length === 1 && !calls.api.some(x => x.includes('/notes/from-file') || x.includes('/notes/from-image')),
    { fetch: calls.fetch, api: calls.api })
  check('上传返回时已取消：提示已取消且不把笔记加进列表',
    S.transient._importingFiles === false && S.data.notes.length === 1 && calls.cancel !== null,
    { notes: S.data.notes, transient: S.transient })
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient file import ok（${total} 项）`)