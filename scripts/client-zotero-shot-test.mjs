// 回归测试（纯 Node）：Zotero 截图固化 / 整条笔记插入期间切换项目，不能把旧项目的文件记录或插入结果串到新项目。
//
// 运行：node scripts/client-zotero-shot-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { trZh } from './i18n-zh-test-util.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fileSrc = fs.readFileSync(path.join(root, 'src', 'client', '14c-zotero-shots.js'), 'utf8')
const src = `${fileSrc}\nreturn { materializeZoteroShotFile, insertZoteroShotIntoChapter, insertNoteFullIntoChapter, buildNoteInsertBlocks }`

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

function load({ apiImpl, ensureNoteFullImpl, currentChapter } = {}) {
  const S = {
    data: { project: { id: 'p1' }, files: [], outline: [] },
    ui: {},
    transient: { caret: null, currentPaper: { chapterId: null, blocks: [] } },
  }
  const calls = { api: [], toast: [], insertRich: 0, insertDraft: 0, schedule: 0 }
  const factory = new Function(
    'S', 'api', 'toast', 'currentChapterForLink', 'ensureNoteFull', 'noteExcerptText',
    'draftTextarea', 'insertDraftText', 'insertRichEditorPlainText', 'insertRichEditorBlocks',
    'hydrateRichMedia', 'scheduleSave', 'fetchNoteZoteroMedia', 'document', 'h', 'tr',
    src,
  )
  const q = factory(
    S,
    async (p, o = {}) => {
      calls.api.push({ method: o.method || 'GET', path: p, body: o.body })
      if (apiImpl) return apiImpl(p, o, S, calls)
      return { file: { id: 'f_same', kind: 'image', name: 'shot.png' } }
    },
    (msg, kind) => { calls.toast.push({ msg, kind }) },
    () => currentChapter || null,
    async id => ensureNoteFullImpl ? ensureNoteFullImpl(id, S) : null,
    () => '正文内容',
    () => null,
    (ch, text) => { calls.insertDraft++; ch.draft = String(ch.draft || '') + text },
    () => { calls.insertRich++; return true },
    () => { calls.insertRich++; return true },
    () => {},
    () => { calls.schedule++ },
    trZh,
    async () => ({ images: [{ key: 'K1', att: 'A1', page: '5', exists: true }] }),
    { activeElement: null },
    () => ({}),
  )
  return { S, q, calls }
}

/* ── 1）固化请求返回前切项目：报 PROJECT_SWITCHED，文件不并入新项目 ── */
{
  const oldFiles = []
  const { S, q, calls } = load({
    apiImpl: async (p, o, s) => {
      if (s.data.project.id === 'p1') {
        s.data.project = { id: 'p2' }
        s.data.files = [{ id: 'p2_own', kind: 'image' }]
      }
      return { file: { id: 'f_old', kind: 'image' } }
    },
  })
  S.data.files = oldFiles
  let err = null
  try { await q.materializeZoteroShotFile({ key: 'K', att: 'A', page: '5' }, { source: { itemKey: 'I' } }) } catch (e) { err = e }
  check('固化期间切项目：请求仍走发起项目 p1，并抛出项目已切换',
    calls.api.length === 1 && calls.api[0].path === '/projects/p1/zotero-image/materialize' && err && err.code === 'PROJECT_SWITCHED',
    { api: calls.api, err: err && err.code })
  check('固化期间切项目：旧项目截图文件不写入新项目的 S.data.files',
    S.data.files.length === 1 && S.data.files[0].id === 'p2_own' && oldFiles.length === 0,
    { currentFiles: S.data.files, oldFiles })
}

/* ── 2）单张截图插入期间切项目：取消插入，不改章节、不触发保存、不弹失败 toast ── */
{
  const chapter = { id: 'c1', draft: '原稿' }
  const { S, q, calls } = load({
    currentChapter: chapter,
    apiImpl: async (p, o, s) => {
      s.data.project = { id: 'p2' }
      s.data.files = []
      return { file: { id: 'f_old', kind: 'image' } }
    },
  })
  const ok = await q.insertZoteroShotIntoChapter({ key: 'K', att: 'A', page: '5', exists: true }, { source: { itemKey: 'I' } })
  check('单张截图插入期间切项目：返回 false、章节正文不变、不触发保存',
    ok === false && chapter.draft === '原稿' && calls.insertDraft === 0 && calls.insertRich === 0 && calls.schedule === 0,
    { ok, draft: chapter.draft, calls })
  check('单张截图插入期间切项目：不弹“插入失败”错误条、不写入新项目文件',
    !calls.toast.some(t => String(t.msg).includes('插入 Zotero 截图失败')) && S.data.files.length === 0,
    { toast: calls.toast, files: S.data.files })
}

/* ── 3）insertNoteFullIntoChapter 读全文期间切项目：放弃插入，旧章节不被改写 ── */
{
  const chapter = { id: 'c1', draft: '原稿' }
  const { S, q, calls } = load({
    currentChapter: chapter,
    ensureNoteFullImpl: async (id, s) => {
      s.data.project = { id: 'p2' }
      return { id, title: '笔记', content: '补全后的正文', source: { kind: 'zotero-note' } }
    },
  })
  const ok = await q.insertNoteFullIntoChapter({ id: 'n1', title: '笔记', content: undefined, source: { kind: 'zotero-note' } }, { chapter })
  check('整条笔记读全文期间切项目：返回 false、旧章节正文不被插入、不触发保存',
    ok === false && chapter.draft === '原稿' && calls.insertDraft === 0 && calls.schedule === 0,
    { ok, draft: chapter.draft, calls })
}

/* ── 4）buildNoteInsertBlocks：抓取媒体后切项目返回 null ── */
{
  const { S, q, calls } = load({
    apiImpl: async (p, o, s) => {
      s.data.project = { id: 'p2' }
      s.data.files = []
      return { file: { id: 'f_old', kind: 'image' } }
    },
  })
  // fetchNoteZoteroMedia 在切项目后才返回媒体（通过 apiImpl 切换）
  // fetchNoteZoteroMedia 返回后仍属发起项目，随后固化截图时切到 p2 → build 必须返回 null 并停止写入。
  const note = { id: 'n1', content: '[图片批注 · p.5]', source: { kind: 'zotero-note' } }
  const ok = await q.buildNoteInsertBlocks(note, '[图片批注 · p.5]')
  check('buildNoteInsertBlocks：固化切项目时返回 null，且旧截图不写入新项目文件',
    ok === null && S.data.files.length === 0,
    { ok, files: S.data.files, project: S.data.project.id, api: calls.api })
}

/* ── 5）同项目正常固化：返回文件并并入 S.data.files ── */
{
  const { S, q } = load()
  const f = await q.materializeZoteroShotFile({ key: 'K', att: 'A', page: '5' }, { source: { itemKey: 'I' } })
  check('同项目固化：仍返回图片文件并并入当前项目 S.data.files',
    !!f && f.id === 'f_same' && S.data.files.length === 1 && S.data.files[0].id === 'f_same',
    { f, files: S.data.files })
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient zotero shot ok（${total} 项）`)