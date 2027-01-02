// 回归测试（纯 Node）：② 大纲里保存笔记排序 / 挂接期间切换项目，旧项目响应不能覆盖新项目状态。
//
// 运行：node scripts/client-board-order-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { trZh } from './i18n-zh-test-util.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fileSrc = fs.readFileSync(path.join(root, 'src', 'client', '19n-organize-board.js'), 'utf8')
const src = `${fileSrc}\nreturn { boardSaveOrder, boardDrop, boardToggleChapter }`

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

function makeS() {
  return {
    data: {
      project: { id: 'p1', name: '旧项目' },
      outline: [
        { id: 'c1', title: '第一章', noteIds: ['n1'], children: [] },
        { id: 'c2', title: '第二章', noteIds: [], children: [] },
      ],
      notes: [{ id: 'n1', title: '笔记1', content: '内容', tags: [] }],
    },
    ui: { mode: 'library', selectedChapterId: 'c1', orgPicked: true },
    transient: { boardDrag: null, preview: null, sel: null },
    cache: {},
  }
}

function flattenOutline(outline) {
  const out = []
  const walk = (nodes, depth) => {
    for (const node of nodes || []) {
      out.push({ node, depth })
      if (Array.isArray(node.children) && node.children.length) walk(node.children, depth + 1)
    }
  }
  walk(outline, 0)
  return out
}

function findChapterIn(outline, id) {
  const stack = (outline || []).slice()
  while (stack.length) {
    const node = stack.shift()
    if (!node) continue
    if (node.id === id) return { node, depth: 0 }
    if (Array.isArray(node.children)) stack.unshift(...node.children)
  }
  return null
}

function makeHarness({ persistImpl } = {}) {
  const S = makeS()
  const calls = { persist: [], toast: [], refreshChapter: 0, refreshBoard: 0, schedule: 0 }
  const factory = new Function(
    'S', 'findChapter', 'flatten', 'nodeTitle', 'boardPlanSyncAssociation', 'scheduleSave',
    'persistNoteOrderRequest', 'toast', 'refreshChapterView', 'rootEl', 'projectIsArchived',
    'usageOf', 'boardRefresh', 'boardRefocus', 'expandAncestors', 'saveUiPrefs', 'setMode', 'promptDialog', 'tr',
    src,
  )
  const q = factory(
    S,
    (outline, id) => findChapterIn(outline, id),
    flattenOutline,
    (node) => String((node && node.title) || '未命名章节'),
    () => {},
    () => { calls.schedule++ },
    async (pid, next) => {
      calls.persist.push({ pid, next })
      if (persistImpl) return persistImpl(pid, next, S, calls)
      return { project: { id: pid, noteOrder: next } }
    },
    (msg, kind) => { calls.toast.push({ msg, kind }) },
    () => { calls.refreshChapter++ },
    { querySelector: () => null },
    () => false,
    (kind, id) => flattenOutline(S.data.outline).filter(x => (x.node.noteIds || []).includes(id)),
    () => { calls.refreshBoard++ },
    () => {},
    () => {},
    () => {},
    () => {},
    async () => null,
    trZh,
  )
  return { S, q, calls }
}

/* ── 1）boardSaveOrder 请求期间切项目：排序响应不覆盖新项目 S.data.project ── */
{
  const { S, q, calls } = makeHarness({
    persistImpl: async (pid, next, s) => {
      s.data.project = { id: 'p2', name: '新项目' }
      return { project: { id: 'p1', name: '旧项目', stale: true } }
    },
  })
  const ok = await q.boardSaveOrder({ c1: ['n1'] })
  check('排序保存期间切项目：请求仍发往 p1，返回 false，且不用旧项目覆盖新项目 S.data.project',
    calls.persist.length === 1 && calls.persist[0].pid === 'p1' && ok === false
      && S.data.project.id === 'p2' && S.data.project.name === '新项目' && !S.data.project.stale,
    { calls, ok, project: S.data.project })
}

/* ── 2）拖动笔记挂接期间切项目：不弹旧项目成功提示、不刷新新项目视图 ── */
{
  const { S, q, calls } = makeHarness({
    persistImpl: async (pid, next, s) => {
      s.data.project = { id: 'p2', name: '新项目' }
      s.data.outline = [{ id: 'p2c', title: '新项目章节', noteIds: [], children: [] }]
      return { project: { id: 'p1', name: '旧项目', stale: true } }
    },
  })
  await q.boardDrop('n1', 'c2', null, 'after', null)
  check('拖动挂接期间切项目：不覆盖新项目、不弹“已挂到”提示、不刷新/重绘旧项目界面',
    calls.persist.length === 1 && calls.persist[0].pid === 'p1'
      && S.data.project.id === 'p2' && S.data.outline.length === 1 && S.data.outline[0].id === 'p2c'
      && calls.toast.length === 0 && calls.refreshChapter === 0 && calls.refreshBoard === 0,
    { calls, project: S.data.project, outline: S.data.outline })
}

/* ── 3）右栏 ＋ 挂到本章期间切项目：不安排旧项目保存、不弹提示、不刷新 ── */
{
  const { S, q, calls } = makeHarness({
    persistImpl: async (pid, next, s) => {
      s.data.project = { id: 'p2', name: '新项目' }
      return { project: { id: 'p1', name: '旧项目', stale: true } }
    },
  })
  await q.boardToggleChapter('n1', 'c2')
  check('行尾挂接期间切项目：不覆盖新项目、不安排保存、不弹提示、不刷新',
    calls.persist.length === 1 && calls.persist[0].pid === 'p1'
      && S.data.project.id === 'p2' && calls.schedule === 0 && calls.toast.length === 0 && calls.refreshChapter === 0,
    { calls, project: S.data.project })
}

/* ── 4）同项目正常挂接：仍更新项目排序、弹成功提示并刷新 ── */
{
  const { S, q, calls } = makeHarness()
  await q.boardDrop('n1', 'c2', null, 'after', null)
  const c2 = S.data.outline.find(x => x.id === 'c2')
  check('同项目拖动挂接仍正常生效：章节挂上笔记、保存排序、弹提示并刷新',
    calls.persist.length === 1 && calls.persist[0].pid === 'p1'
      && !!c2 && c2.noteIds.includes('n1') && S.data.project.id === 'p1'
      && calls.toast.length === 1 && String(calls.toast[0].msg).includes('已挂到')
      && calls.refreshChapter === 1 && calls.schedule >= 1,
    { calls, c2, project: S.data.project })
}

/* ── 5）阶段四：右栏素材池卡片瘦身、范围常显微结构护栏 ── */
{
  const poolSrc = fs.readFileSync(path.join(root, 'src', 'client', '19n02-organize-board-pool.js'), 'utf8')
  const css1b = fs.readFileSync(path.join(root, 'src', 'client', '01b-styles-panels.js'), 'utf8')
  const css1d = fs.readFileSync(path.join(root, 'src', 'client', '01d-styles-paper-rich.js'), 'utf8')
  check('素材卡片拆到 19n02 且主行 ≤2 行、来源与徽标合并一行、徽标最多 2 枚 +N、默认无预览行、页脚只留时间与动作',
    poolSrc.includes('function boardPoolRow(')
      && poolSrc.includes('wd-rp-subline') && poolSrc.includes('badgeDefs.slice(0, 2)')
      && poolSrc.includes("tr('board.moreBadges'") && !poolSrc.includes('noteCardPreview(n')
      && /\.wd-org-pool \.wd-org-row\.wd-rp-card \.t \{[^}]*line-clamp: 2/.test(css1d)
      && /\.wd-org-pool \.wd-rp-subline \{[^}]*display: flex/.test(css1d)
      && /\.wd-org-pool \.wd-org-row\.wd-rp-card \.wd-rp-foot \{/.test(css1d)
      && !/\.wd-rp-card \.wd-rp-badges \{[^}]*margin-top: 0/.test(css1d.replace(/\.wd-org-pool \.wd-rp-subline \.wd-rp-badges/g, '')))
  check('「移出」小钮默认隐藏、卡片悬停或聚焦才显示，且样式限定在 .wd-org-pool 作用域内',
    /\.wd-org-pool \.wd-org-row\.wd-rp-card \.wd-rp-acts \.wd-btn\.wd-rp-unlink \{[^}]*opacity: 0; pointer-events: none;/.test(css1d)
      && /\.wd-org-pool \.wd-org-row\.wd-rp-card:hover \.wd-rp-acts \.wd-btn\.wd-rp-unlink[\s\S]{0,120}opacity: 1; pointer-events: auto;/.test(css1d))
  check('范围分段常显在右栏工具行（全部 / 未归类 / 本章带计数），≤300px 收起、≤330px 筛选按钮收起文字，均用容器查询',
    poolSrc.includes('function boardNoteScopeSeg(') && poolSrc.includes('paintBoardNoteScopeSeg')
      && poolSrc.includes('wd-board-scope-seg')
      && /\.wd-org-pool \.wd-board-scope-seg \.wd-seg-n \{/.test(css1b)
      && /@container wd-org-pool \(max-width: 300px\)[\s\S]{0,260}\.wd-board-scope-seg \{ display: none; \}/.test(css1b)
      && /@container wd-org-pool \(max-width: 330px\)[\s\S]{0,160}\.wd-notes-tools \.wd-pane-filterbtn \.wd-rp-actbtn-t \{ display: none; \}/.test(css1b))
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient board order ok（${total} 项）`)