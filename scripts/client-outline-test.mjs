// 回归测试（纯 Node，无需浏览器）：章节树的定位与重排。
//
// 背景：findChapter 曾经把返回的 index 误用成形参默认值 -1（而不是本层循环的 i），
// 于是「新建同级 / 上移下移 / 拖拽 / 删除」全部作用在错误的章节上：
//   · 新建同级插到了最前面；
//   · 上移/下移会交换错位置，甚至把第一个元素写成 undefined；
//   · 拖拽会先删掉「最后一个同级」再把被拖的章节插到错误位置（等于丢掉别的章节）；
//   · 删除会删掉最后一个同级而不是目标章节。
// 这里直接加载 src/client/02-dom.js 与 13-actions-outline.js 的源码，注入最小桩件后调用真实函数。
//
// 运行：node scripts/client-outline-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sharedSources } from './shared-source.mjs'
import { trZh } from './i18n-zh-test-util.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = f => fs.readFileSync(path.join(root, 'src', 'client', f), 'utf8')
const shared = () => sharedSources(root).join('\n')

const src = shared() + '\nconst appPref = () => 0\nconst projectIsArchived = () => !!(S.data.project && S.data.project.archivedAt)\nconst setOutlineData = chapters => { S.data.outline = Array.isArray(chapters) ? chapters : [] }\nconst appendOutlineRoot = node => { S.data.outline.push(node) }\n' + read('02-dom.js') + '\n' + read('13-actions-outline.js') + `
  return {
    findChapter, flatten, newChapter, isDescendantOrSelf,
    addChapter, addSiblingChapter, moveChapter, moveChapterTo, deleteChapter,
    selectAdjacentChapter, adjacentChapterUnitId, selectAdjacentChapterUnit, chapterStatus, chapterHash, latestCommitVersion,
    OUTLINE_MAX_DEPTH, levelName, nodeTitle, numberingOf, subtreeHeight, clampOutlineDepth, refreshOutlineXrefLabels,
  }
`

function load() {
  const S = { data: { project: { id: 'p_test' }, outline: [] }, ui: { selectedChapterId: null, collapsed: {} }, transient: { preview: null }, cache: { wordCountCache: new Map(), draftHashCache: new Map() } }
  const calls = { saves: 0, renders: 0, toasts: [] }
  const factory = new Function('S', 'refreshChapterView', 'scheduleSave', 'toast', 'confirmDialog', 'document', 'focusOutlineRow', 'focusSelectedChapter', 'tr', src)
  const api = factory(
    S,
    () => { calls.renders++ },
    () => { calls.saves++ },
    m => calls.toasts.push(m),
    async () => true,
    { querySelector: () => null },
    () => {},
    () => {},
    trZh,
  )
  return { S, api, calls }
}

const tick = () => new Promise(r => setTimeout(r, 0))
const ids = nodes => (nodes || []).map(n => n.id)
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const ch = (id, children = []) => ({ id, title: id, requirement: '', targetWords: 0, draft: '', noteIds: [], fileIds: [], refKeys: [], children })
const tree = () => [ch('a'), ch('b', [ch('x'), ch('y')]), ch('c')]
const noHoles = nodes => (nodes || []).every(n => n && typeof n === 'object' && typeof n.id === 'string')

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

/* ── findChapter ── */
{
  const { S, api } = load()
  S.data.outline = tree()
  const top = api.findChapter(S.data.outline, 'b')
  check('findChapter 顶层 index', top.index === 1 && top.siblings === S.data.outline && top.parent === null, { index: top.index, same: top.siblings === S.data.outline, parent: top.parent })
  const child = api.findChapter(S.data.outline, 'y')
  check('findChapter 子章节 index / parent / siblings', child.index === 1 && child.parent.id === 'b' && child.siblings === S.data.outline[1].children, { index: child.index, parent: child.parent && child.parent.id, same: child.siblings === S.data.outline[1].children })
  check('findChapter 找不到返回 null', api.findChapter(S.data.outline, 'zzz') === null)
}

/* ── 新建同级 / 新建子章节 ── */
{
  const { S, api } = load()
  S.data.outline = tree()
  api.addSiblingChapter('a')
  check('新建同级：插在当前章节之后', eq(ids(S.data.outline), ['a', ids(S.data.outline)[1], 'b', 'c']) && S.data.outline[1].id !== 'a', ids(S.data.outline))
  check('新建同级：选中新章节', S.ui.selectedChapterId === S.data.outline[1].id)
  check('新建同级：不产生空洞', noHoles(S.data.outline))
}
{
  const { S, api } = load()
  S.data.outline = tree()
  api.addSiblingChapter('x')
  check('新建同级（子章节）：插在同级子章节之后', eq(ids(S.data.outline[1].children), ['x', ids(S.data.outline[1].children)[1], 'y']) && eq(ids(S.data.outline), ['a', 'b', 'c']), { top: ids(S.data.outline), kids: ids(S.data.outline[1].children) })
}
{
  const { S, api } = load()
  S.data.outline = tree()
  api.addChapter(null)
  check('手动添加一级章节：追加到末尾', eq(ids(S.data.outline).slice(0, 3), ['a', 'b', 'c']) && S.data.outline.length === 4 && S.data.outline[3].id !== 'a', ids(S.data.outline))
  api.addChapter('b')
  check('添加子章节：进入 b 的 children 并展开', S.data.outline[1].children.length === 3 && S.ui.collapsed.b === false, { kids: ids(S.data.outline[1].children), collapsed: S.ui.collapsed })
}

/* ── 上移 / 下移 ── */
{
  const { S, api } = load()
  S.data.outline = tree()
  api.moveChapter('a', 1)
  check('下移：与下一个同级交换', eq(ids(S.data.outline), ['b', 'a', 'c']), ids(S.data.outline))
  api.moveChapter('a', -1)
  check('上移：与上一个同级交换', eq(ids(S.data.outline), ['a', 'b', 'c']), ids(S.data.outline))
  api.moveChapter('a', -1)
  check('上移：已在顶部时不动', eq(ids(S.data.outline), ['a', 'b', 'c']), ids(S.data.outline))
  api.moveChapter('c', 1)
  check('下移：已在底部时不动', eq(ids(S.data.outline), ['a', 'b', 'c']), ids(S.data.outline))
  api.moveChapter('c', -1)
  check('上移：末尾章节上移一位', eq(ids(S.data.outline), ['a', 'c', 'b']), ids(S.data.outline))
  check('上下移：不产生 undefined 空洞', noHoles(S.data.outline) && noHoles(S.data.outline[1].children))
}
{
  const { S, api } = load()
  S.data.outline = tree()
  api.moveChapter('y', -1)
  check('子章节上移：只在同一层内交换', eq(ids(S.data.outline[1].children), ['y', 'x']) && eq(ids(S.data.outline), ['a', 'b', 'c']), { top: ids(S.data.outline), kids: ids(S.data.outline[1].children) })
  api.moveChapter('x', 1)
  check('子章节下移：只在同一层内交换', eq(ids(S.data.outline[1].children), ['y', 'x']), ids(S.data.outline[1].children))
}

/* ── 拖拽（before / after / inside） ── */
{
  const { S, api } = load()
  S.data.outline = tree()
  const r = api.moveChapterTo('c', 'a', 'before')
  check('拖到上方：放到目标之前', r === true && eq(ids(S.data.outline), ['c', 'a', 'b']), ids(S.data.outline))
}
{
  const { S, api } = load()
  S.data.outline = tree()
  const r = api.moveChapterTo('a', 'c', 'after')
  check('拖到下方：放到目标之后', r === true && eq(ids(S.data.outline), ['b', 'c', 'a']), ids(S.data.outline))
}
{
  const { S, api } = load()
  S.data.outline = tree()
  S.ui.collapsed.b = true
  const r = api.moveChapterTo('a', 'b', 'inside')
  check('拖入中间：成为目标的子章节并展开', r === true && eq(ids(S.data.outline), ['b', 'c']) && eq(ids(S.data.outline[0].children), ['x', 'y', 'a']) && S.ui.collapsed.b === false, { top: ids(S.data.outline), kids: ids(S.data.outline[0].children), collapsed: S.ui.collapsed })
}
{
  const { S, api } = load()
  S.data.outline = tree()
  const before = JSON.stringify(S.data.outline)
  check('拖到自身：拒绝', api.moveChapterTo('a', 'a', 'after') === false && JSON.stringify(S.data.outline) === before)
  check('拖进自己的子章节：拒绝', api.moveChapterTo('b', 'x', 'inside') === false && JSON.stringify(S.data.outline) === before && api.isDescendantOrSelf('b', 'x') === true)
}
{
  const { S, api } = load()
  S.data.outline = tree()
  const r = api.moveChapterTo('x', 'c', 'after')
  check('跨层级：子章节拖到顶层', r === true && eq(ids(S.data.outline), ['a', 'b', 'c', 'x']) && eq(ids(S.data.outline[1].children), ['y']), { top: ids(S.data.outline), kids: ids(S.data.outline[1].children) })
}
{
  const { S, api } = load()
  S.data.outline = tree()
  const r = api.moveChapterTo('c', 'x', 'before')
  check('跨层级：顶层拖到子章节之前', r === true && eq(ids(S.data.outline), ['a', 'b']) && eq(ids(S.data.outline[1].children), ['c', 'x', 'y']), { top: ids(S.data.outline), kids: ids(S.data.outline[1].children) })
}
{
  const { S, api } = load()
  S.data.outline = tree()
  const r = api.moveChapterTo('a', 'b', 'inside')
  const flat = api.flatten(S.data.outline)
  const flatIds = flat.map(x => x.node.id).sort()
  check('拖拽后：节点不丢不重（a、b、c、x、y 都在）', r === true && flat.length === 5 && eq(flatIds, ['a', 'b', 'c', 'x', 'y']), flat.map(x => x.node.id))
}

/* ── 目录改序后交叉引用标签同步 ── */
{
  const { S, api, calls } = load()
  S.data.outline = tree()
  const xref = (targetId, label) => ({ type: 'xref', attrs: { targetId, label } })
  const doc = (...items) => ({ type: 'doc', content: [{ type: 'paragraph', content: items }] })
  // b 里同时引用章节 a 与 a 中的表格 t1；改序后 c 成为第 1 章、a 成为第 2 章
  S.data.outline[1].doc = doc(xref('a', '第 1 节'), xref('t1', '表 9'))
  S.data.outline[1].planDoc = doc(xref('a', '第 1 节'))
  S.data.outline[0].draft = '[[tablecap:t1|表一]]\n正文'
  api.moveChapterTo('c', 'a', 'before')
  api.refreshOutlineXrefLabels()
  const b = S.data.outline[2]
  check('改序后章节交叉引用重算为新编号（a 变为第 2 节）', b.doc.content[0].content[0].attrs.label === '第 2 节', b.doc.content[0].content[0].attrs)
  check('改序后表格交叉引用重算（a 的表变表 1）', b.doc.content[0].content[1].attrs.label === '表 1', b.doc.content[0].content[1].attrs)
  check('改序后规划稿交叉引用同步', b.planDoc.content[0].content[0].attrs.label === '第 2 节', b.planDoc.content[0].content[0].attrs)
  check('标签改写触发保存', calls.saves > 0, calls.saves)
}

/* ── 删除 ── */
{
  const { S, api, calls } = load()
  S.data.outline = tree()
  S.ui.selectedChapterId = 'a'
  api.deleteChapter('a')
  await tick()
  check('删除：只删目标章节（顶层）', eq(ids(S.data.outline), ['b', 'c']), ids(S.data.outline))
  check('删除：选中被删章节时改选第一章', S.ui.selectedChapterId === 'b', S.ui.selectedChapterId)
  check('删除：触发保存与重绘', calls.saves === 1 && calls.renders === 1, calls)
}
{
  const { S, api } = load()
  S.data.outline = tree()
  api.deleteChapter('x')
  await tick()
  check('删除：只删目标子章节', eq(ids(S.data.outline[1].children), ['y']) && eq(ids(S.data.outline), ['a', 'b', 'c']), { top: ids(S.data.outline), kids: ids(S.data.outline[1].children) })
}
{
  const { S, api } = load()
  S.data.outline = [ch('only')]
  S.ui.selectedChapterId = 'only'
  api.deleteChapter('only')
  await tick()
  check('删除：最后一章删空后选中置空', S.data.outline.length === 0 && S.ui.selectedChapterId === null, { n: S.data.outline.length, sel: S.ui.selectedChapterId })
}
{
  const { S, api } = load()
  S.data.outline = tree()
  api.deleteChapter('c')
  await tick()
  check('删除：删除末尾章节不影响其他章节', eq(ids(S.data.outline), ['a', 'b']) && eq(ids(S.data.outline[1].children), ['x', 'y']), { top: ids(S.data.outline), kids: ids(S.data.outline[1].children) })
}

/* ── 拖进自身子树的提示 ── */
{
  const { S, api, calls } = load()
  S.data.outline = tree()
  const r = api.moveChapterTo('b', 'y', 'after')
  check('拖进自身子树：拒绝并给出提示', r === false && calls.toasts.some(t => /不能把章节移到它自己的子章节里/.test(t)) && eq(ids(S.data.outline), ['a', 'b', 'c']), { r, toasts: calls.toasts, top: ids(S.data.outline) })
}

/* ── 键盘切换章节 ── */
{
  const { S, api } = load()
  S.data.outline = tree()
  S.ui.selectedChapterId = 'a'
  const seq = []
  for (const dir of [1, 1, 1, 1, -1]) { api.selectAdjacentChapter(dir, true); seq.push(S.ui.selectedChapterId) }
  check('↑↓：按大纲顺序切换并在两端停住', eq(seq, ['b', 'x', 'y', 'c', 'y']), seq)
  check('↑↓：切换后大纲顺序不变', eq(ids(S.data.outline), ['a', 'b', 'c']) && eq(ids(S.data.outline[1].children), ['x', 'y']), ids(S.data.outline))
}
{
  const { S, api } = load()
  S.data.outline = tree()
  S.ui.selectedChapterId = 'c'
  S.ui.collapsed.b = true
  api.selectAdjacentChapter(-1, true)
  check('↑↓：切到被折叠祖先下的章节时自动展开', S.ui.selectedChapterId === 'y' && S.ui.collapsed.b === false, { sel: S.ui.selectedChapterId, collapsed: S.ui.collapsed })
}
/* ── 纸面「上一节 / 下一节」：含子节的章与其后代合为一张纸面，整块算一节 ── */
{
  const { S, api, calls } = load()
  S.data.outline = tree()
  S.ui.selectedChapterId = 'a'
  const seq = []
  for (let k = 0; k < 3; k++) { const ok = api.selectAdjacentChapterUnit(1); seq.push(ok ? S.ui.selectedChapterId : null) }
  check('下一节：a → b（含子节的章整块跳过 x、y）→ c → 末尾停住并提示', eq(seq, ['b', 'c', null]) && calls.toasts.some(t => /已经是最后一节/.test(t)), { seq, toasts: calls.toasts })
  S.ui.selectedChapterId = 'c'
  const back = []
  for (let k = 0; k < 3; k++) { const ok = api.selectAdjacentChapterUnit(-1); back.push(ok ? S.ui.selectedChapterId : null) }
  check('上一节：c → b（落回含子节章的起点）→ a → 开头停住并提示', eq(back, ['b', 'a', null]) && calls.toasts.some(t => /已经是第一节/.test(t)), { back, toasts: calls.toasts })
  check('单位判定：子节 x 往后跳到下一节 y；同级末节 y 或下一块 c 往前回到所在纸面的起点 b',
    api.adjacentChapterUnitId('x', 1) === 'y' && api.adjacentChapterUnitId('y', 1) === 'c' && api.adjacentChapterUnitId('x', -1) === 'b' && api.adjacentChapterUnitId('y', -1) === 'b' && api.adjacentChapterUnitId('a', -1) === null && api.adjacentChapterUnitId('c', 1) === null,
    { x1: api.adjacentChapterUnitId('x', 1), y1: api.adjacentChapterUnitId('y', 1), xm1: api.adjacentChapterUnitId('x', -1), ym1: api.adjacentChapterUnitId('y', -1) })
  check('单位切换不改变大纲顺序', eq(ids(S.data.outline), ['a', 'b', 'c']) && eq(ids(S.data.outline[1].children), ['x', 'y']), ids(S.data.outline))
}
{
  const { S, api } = load()
  S.data.outline = [ch('a'), ch('b'), ch('c')]
  S.ui.selectedChapterId = 'b'
  api.selectAdjacentChapterUnit(1)
  const right = S.ui.selectedChapterId
  S.ui.selectedChapterId = 'b'
  api.selectAdjacentChapterUnit(-1)
  check('没有子节的大纲：逐节切换', right === 'c' && S.ui.selectedChapterId === 'a', { right, left: S.ui.selectedChapterId })
}

/* ── 提交状态派生（不再有手动定稿）：空白 / 未提交 / 已提交 / 有修改 ── */
{
  const { S, api } = load()
  S.data.outline = [{ ...ch('a'), title: 'a', draft: '一段正文' }]
  const n = S.data.outline[0]
  const blank = api.chapterStatus({ ...ch('b'), draft: '' })
  const noCommit = api.chapterStatus(n)
  S.data.versions = [{ id: 'v_auto', reason: 'before-restore', chapterMeta: {} }]
  const autoIgnored = api.latestCommitVersion()
  S.data.versions = [{ id: 'v1', reason: 'commit', label: '一稿', chapterMeta: { a: { h: api.chapterHash(n), t: 'a', w: 4 } }, chapterOrder: ['a'] }]
  const clean = api.chapterStatus(n)
  n.draft = '改过的一段正文'
  const dirty = api.chapterStatus(n)
  S.data.versions = [{ id: 'v1', reason: 'commit', chapterMeta: { a: { h: api.chapterHash(n), t: 'a', w: 7 } } }]
  n.title = '新标题'
  const renamed = api.chapterStatus(n)
  check('提交状态：空白章节为空白', blank.key === 'empty' && blank.label === '空白', blank)
  check('提交状态：没有提交基线时为未提交', noCommit.key === 'dirty' && noCommit.label === '未提交', noCommit)
  check('提交状态：自动快照不充当提交基线', autoIgnored === null, autoIgnored)
  check('提交状态：与提交一致为已提交', clean.key === 'committed' && clean.label === '已提交', clean)
  check('提交状态：正文改动后为有修改', dirty.key === 'dirty' && dirty.label === '有修改', dirty)
  check('提交状态：改标题也算有修改', renamed.key === 'dirty' && renamed.label === '有修改', renamed)
}

/* ── 三级大纲语义（设计稿 §8.1）：编号派生、层级名、层级上限、拍平 ── */
{
  const { api } = load()
  check('层级上限是 3（章 / 节 / 小节）', api.OUTLINE_MAX_DEPTH === 3, api.OUTLINE_MAX_DEPTH)
  check('层级名：0 章 / 1 节 / 2 小节，超过上限按小节', eq([0, 1, 2, 5].map(api.levelName), ['章', '节', '小节', '小节']), [0, 1, 2, 5].map(api.levelName))
  check('空标题按层级给占位名', api.nodeTitle({ title: '' }, 0) === '未命名章' && api.nodeTitle({ title: '  ' }, 1) === '未命名节' && api.nodeTitle({ title: '引言' }, 2) === '引言', [api.nodeTitle({ title: '' }, 0), api.nodeTitle({ title: '  ' }, 1)])
}
{
  const { api } = load()
  const nums = api.numberingOf(tree())
  check('派生编号：1 / 2 / 2.1 / 2.2 / 3', eq([nums.get('a').number, nums.get('b').number, nums.get('x').number, nums.get('y').number, nums.get('c').number], ['1', '2', '2.1', '2.2', '3']), [...nums.entries()].map(([k, v]) => [k, v.number]))
  check('编号带层级深度', nums.get('x').depth === 1 && nums.get('a').depth === 0, { x: nums.get('x'), a: nums.get('a') })
  const moved = [ch('b', [ch('x'), ch('y')]), ch('a'), ch('c')]
  check('重排后编号自动重算（不落盘）', api.numberingOf(moved).get('a').number === '2', api.numberingOf(moved).get('a'))
  check('子树高度：叶子 1、b（两个叶子）2', api.subtreeHeight(ch('a')) === 1 && api.subtreeHeight(ch('b', [ch('x'), ch('y')])) === 2, [api.subtreeHeight(ch('a')), api.subtreeHeight(ch('b', [ch('x'), ch('y')]))])
}
{
  const { S, api, calls } = load()
  S.data.outline = [ch('p', [ch('q', [ch('r')])])]
  const before = JSON.stringify(S.data.outline)
  const r = api.addChapter('r')
  check('第三级下面不能再建子章节：拒绝且结构不变', r === null && JSON.stringify(S.data.outline) === before && calls.saves === 0, { r, same: JSON.stringify(S.data.outline) === before })
  check('拒绝时给出层级上限提示', calls.toasts.some(t => /最多三级大纲/.test(t)), calls.toasts)
  const id = api.addChapter('q')
  const q = S.data.outline[0].children[0]
  check('第二级下面可以建小节，标题按层级', !!id && q.children.length === 2 && q.children[1].title === '新小节', { id, kids: q.children.map(c => c.title) })
  const sib = api.addSiblingChapter('r')
  check('新建同级不加深层级，标题按层级', !!sib && S.data.outline[0].children[0].children.length === 3 && S.data.outline[0].children[0].children[2].title === '新小节', S.data.outline[0].children[0].children.map(c => c.title))
  const top = api.addChapter(null)
  check('顶层新建是章', !!top && S.data.outline[1].title === '新章', S.data.outline.map(c => c.title))
}
{
  const { S, api, calls } = load()
  S.data.outline = [ch('p', [ch('q', [ch('r')])]), ch('b', [ch('x'), ch('y')])]
  const before = JSON.stringify(S.data.outline)
  const r1 = api.moveChapterTo('b', 'r', 'inside')
  check('拖拽超出三级：拒绝且结构不变', r1 === false && JSON.stringify(S.data.outline) === before && calls.toasts.some(t => /最多三级大纲/.test(t)), { r1, same: JSON.stringify(S.data.outline) === before, toasts: calls.toasts })
  const r2 = api.moveChapterTo('x', 'q', 'inside')
  check('叶子拖进第二级（落在第三级）允许', r2 === true && S.data.outline[0].children[0].children.map(c => c.id).join(',') === 'r,x' && S.data.outline[1].children.map(c => c.id).join(',') === 'y', { r2, kids: S.data.outline[0].children[0].children.map(c => c.id), b: S.data.outline[1].children.map(c => c.id) })
  const r3 = api.moveChapterTo('p', 'r', 'before')
  check('把带子章节的节点拖到第三级：拒绝', r3 === false, r3)
}
{
  const { api } = load()
  const deep = [ch('a', [ch('b', [ch('c', [ch('d')])])])]
  const snapshot = JSON.stringify(deep)
  const out = api.clampOutlineDepth(deep)
  const flat = api.flatten(out.nodes)
  check('拍平：超过三级的节点提到第三层、不丢节点', flat.length === 4 && flat.every(x => x.depth <= 2) && out.flattened === 1, { depths: flat.map(x => [x.node.id, x.depth]), flattened: out.flattened })
  check('拍平后编号连续（1 / 1.1 / 1.1.1 / 1.1.2）', eq(api.numberingOf(out.nodes).get('d').number, '1.1.2'), [...api.numberingOf(out.nodes).entries()].map(([k, v]) => [k, v.number]))
  check('拍平不修改输入', JSON.stringify(deep) === snapshot)
  const ok = api.clampOutlineDepth(tree())
  check('不超限的树拍平后不变', ok.flattened === 0 && eq(ok.nodes.map(n => n.id), ['a', 'b', 'c']) && eq(ok.nodes[1].children.map(n => n.id), ['x', 'y']), ok.nodes)
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient outline ok（${total} 项）`)
