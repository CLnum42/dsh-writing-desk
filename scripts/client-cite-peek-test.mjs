// 回归测试（纯 Node）：③ 章节右栏「大纲规划」里的文献夹注，点击后应与笔记 / 批注 / 对话链接一致——
// 就地弹只读参考浮层（小浮层），不再整窗弹「文献详情」；「打开详情」才落到文献详情。
// 覆盖：
//   1) 浮层本体（19zd）：文献夹注的标题 / 正文夹注 / 文献信息 / 合引逐篇 / 在 Zotero 中打开 / 打开详情；
//   2) 接线（19na2）：context='material' 走 openReferencePeek 且不再调 activateCitationReference；
//      ② 大纲（context='board'）行为不变；文献池缺失时只 toast 不弹层；
//   3) 统一入口（openCitationPeek）：正文 / 注释区的夹注点击先只读预览，浮层里「改这条引用」才进编辑选择器，
//      正文宽栏用 prefer:'side' 贴到胶囊右侧（不压正在读的下一行）。
//
// 运行：node scripts/client-cite-peek-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { trZh } from './i18n-zh-test-util.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientDir = path.join(root, 'src', 'client')
let total = 0
let fails = 0
function check(name, cond, extra) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (extra !== undefined ? '\n     ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''))
}

/* ── 假 DOM / 假 h ── */
function makeEl(tag) {
  const el = {
    nodeType: 1, tag, children: [], props: {}, text: '',
    style: {}, parentNode: null, removed: false,
    classList: { list: new Set(), add(c) { this.list.add(c) }, remove(c) { this.list.delete(c) }, contains(c) { return this.list.has(c) } },
    appendChild(c) { if (c) { c.parentNode = el; el.children.push(c) } return c },
    remove() { el.removed = true },
    getBoundingClientRect() { return { top: 100, bottom: 120, left: 40, right: 160, width: 352, height: 300 } },
    setAttribute() {},
    addEventListener() {}, removeEventListener() {},
  }
  return el
}

function buildH() {
  const h = (tag, props, ...children) => {
    const el = makeEl(tag)
    const p = props || {}
    el.props = p
    if (p.class) { el.className = p.class; for (const c of String(p.class).split(/\s+/).filter(Boolean)) el.classList.add(c) }
    if (p.dataset) el.dataset = p.dataset
    if (p.onClick) el.onClick = p.onClick
    const push = c => {
      if (c === null || c === undefined || c === false) return
      if (Array.isArray(c)) { c.forEach(push); return }
      if (typeof c === 'object') { if (c.nodeType === 1) { c.parentNode = el; el.children.push(c) } else { el.children.push(c) } return }
      el.children.push({ nodeType: 3, text: String(c) })
    }
    push(children)
    return el
  }
  return h
}

function textOf(node) {
  if (!node) return ''
  if (node.nodeType === 3) return node.text
  const own = node.children.map(textOf).join(' ')
  return own
}

function findByClass(node, cls, out = []) {
  if (!node || node.nodeType !== 1) return out
  if (node.classList && node.classList.contains(cls)) out.push(node)
  for (const c of node.children) findByClass(c, cls, out)
  return out
}

/* ── 1) 浮层本体：19zd ── */
const peekSrc = fs.readFileSync(path.join(clientDir, '19zd-reference-peek.js'), 'utf8')
const peekFactory = new Function(
  'S', 'h', 'ic', 'document', 'window', 'installRichPopoverDismiss', 'openExternal',
  'noteReadableText', 'noteSourceLabel', 'isZoteroSourcedNote', 'projectIsArchived', 'refTypeLabel',
  'splitCiteKeys', 'openRefModal', 'openDetailDrawer', 'tr', 'applyI18nDom',
  peekSrc + '\nreturn { openReferencePeek, openCitationPeek, closeRefPeek };',
)

const splitKeys = raw => String(raw || '').split(/[;,]/).map(s => s.trim()).filter(Boolean)

function makePeekHarness(refs) {
  const calls = { ext: [], modal: [], drawer: [] }
  const S = { data: { refs: refs || [] }, transient: { activeRefPeekCloser: null } }
  const doc = {
    body: { appendChild() {} },
    querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {},
  }
  const api = peekFactory(
    S, buildH(), () => null, doc, { innerWidth: 1440, innerHeight: 900 },
    () => ({ attach() {}, detach() {} }),
    (kind, key) => { calls.ext.push({ kind, key }) },
    () => '', () => '', () => false, () => false, t => t || '文献',
    splitKeys, key => calls.modal.push(key),
    (kind, id) => { calls.drawer.push({ kind, id }) },
    (key, vars) => { let out = String(key); if (vars) for (const k of Object.keys(vars)) out = out.split('{' + k + '}').join(String(vars[k])); return out },
    el => el,
  )
  return { S, api, calls }
}

const REF_A = {
  key: 'FREUD1923', title: 'The Ego and the Id', itemType: 'book',
  creators: [{ lastName: 'Freud', firstName: 'Sigmund' }], date: '1923',
  publisher: 'Hogarth Press', pages: '1-66', DOI: '',
}
const REF_B = {
  key: 'VENUTI1995', title: 'The Translator’s Invisibility', itemType: 'book',
  creators: [{ lastName: 'Venuti', firstName: 'Lawrence' }], date: '1995',
  publisher: 'Routledge',
}

{
  const { api } = makePeekHarness()
  const el = api.openReferencePeek({ kind: 'citation', attrs: { key: 'FREUD1923' }, refs: [REF_A], label: '（Freud, 1923, p.12）', anchorEl: makeEl('span'), onOpenDetail() {} })
  const text = textOf(el)
  check('文献夹注浮层：根节点带 .wd-ref-peek.is-citation（与其它浮层同壳，只有类型色不同）',
    el.classList.contains('wd-ref-peek') && el.classList.contains('is-citation'))
  check('文献夹注浮层：标题用文献题名，类型徽标写「文献」',
    text.includes('The Ego and the Id') && /wd-ref-peek-kind/.test(String(findByClass(el, 'wd-ref-peek-kind')[0] && findByClass(el, 'wd-ref-peek-kind')[0].className)))
  check('文献夹注浮层：有「正文夹注」段并原样显示夹注文字', text.includes('正文夹注') && text.includes('（Freud, 1923, p.12）'))
  check('文献夹注浮层：有「文献信息」段（作者 / 年份 / 来源 / 卷期页）',
    text.includes('文献信息') && text.includes('Freud') && text.includes('1923') && text.includes('Hogarth Press') && text.includes('1-66'))
  check('文献夹注浮层：页脚有「打开详情」与「在 Zotero 中打开」', text.includes('打开详情') && text.includes('在 Zotero 中打开'))
  const ext = findByClass(el, 'wd-ref-peek-ext')[0]
  check('文献夹注浮层：Zotero 按钮走 openExternal(ref, key) 而不是打开弹窗', !!ext && typeof ext.onClick === 'function')
}

{
  const { api, calls } = makePeekHarness()
  const el = api.openReferencePeek({ kind: 'citation', attrs: { key: 'FREUD1923' }, refs: [REF_A], anchorEl: makeEl('span'), onOpenDetail: () => {} })
  findByClass(el, 'wd-ref-peek-ext')[0].onClick({ stopPropagation() {} })
  check('在 Zotero 中打开：按 ref 类型带 key 调 openExternal', calls.ext.length === 1 && calls.ext[0].kind === 'ref' && calls.ext[0].key === 'FREUD1923')
}

{
  const { api } = makePeekHarness()
  const detail = []
  const el = api.openReferencePeek({
    kind: 'citation', attrs: { key: 'FREUD1923; VENUTI1995' }, refs: [REF_A, REF_B],
    anchorEl: makeEl('span'), onOpenDetail: key => detail.push(key),
  })
  const text = textOf(el)
  const rows = findByClass(el, 'wd-ref-peek-citerow')
  check('合引浮层：徽标写「合引 2 篇」，两篇文献都逐行列出', text.includes('合引 2 篇') && rows.length === 2 && text.includes('The Translator’s Invisibility'))
  rows[1].onClick({ stopPropagation() {} })
  check('合引浮层：点某篇单独打开它的详情（传该篇 key）', detail.length === 1 && detail[0] === 'VENUTI1995')
}

{
  const { api } = makePeekHarness()
  const el = api.openReferencePeek({ kind: 'citation', attrs: { key: 'NOPE' }, refs: [], label: '[9]', anchorEl: makeEl('span'), onOpenDetail: () => {} })
  const text = textOf(el)
  check('文献池找不到时：浮层仍给出夹注原文与提示，不炸', text.includes('[9]') && /找不到这篇文献/.test(text) && text.includes('打开详情'))
}

/* ── 2) 接线：19na2 ── */
const citeSrc = fs.readFileSync(path.join(clientDir, '19na2-board-plan-rich.js'), 'utf8')
const citeFactory = new Function(
  'S', 'toast', 'splitCiteKeys', 'activateCitationReference', 'openReferencePeek', 'boardPlanRefAnchor',
  'openRefModal', 'resetLibDetail', 'saveUiPrefs', 'render', 'refreshRegion', 'rootEl', 'flushLibDetailNote', 'openDetailDrawer', 'tr',
  citeSrc + '\nreturn { boardPlanOpenCitationLink };',
)
const REFS = [REF_A, REF_B]
const splitCiteKeys = raw => String(raw || '').split(/[;,]/).map(s => s.trim()).filter(Boolean)

function makeCiteHarness({ mode = 'write', noteView = 'board' } = {}) {
  const calls = { peek: [], activate: [], modal: [], drawer: [], toast: [] }
  const S = { data: { refs: REFS, project: { id: 'p1' } }, ui: { mode, noteView, libDetail: null, boardPoolKind: 'notes', rightOpen: true }, transient: { panePrefs: { right: true } } }
  const api = citeFactory(
    S,
    (msg, kind) => calls.toast.push({ msg, kind }),
    splitCiteKeys,
    raw => calls.activate.push(raw),
    opts => calls.peek.push(opts),
    (ev, fallback) => fallback || (ev && ev.target) || null,
    key => calls.modal.push(key),
    () => {}, () => {}, () => {}, () => {}, null, () => {},
    (kind, id) => { calls.drawer.push({ kind, id }) },
    trZh,
  )
  return { S, api, calls }
}

{
  const { api, calls } = makeCiteHarness()
  const citeEl = makeEl('span')
  citeEl.textContent = '（Freud, 1923）'
  const ev = { target: citeEl, preventDefault() {}, stopPropagation() {} }
  api.boardPlanOpenCitationLink({ key: 'FREUD1923' }, 'material', ev, citeEl)
  const p = calls.peek[0]
  check('③ 右栏大纲规划点文献夹注：就地弹参考浮层（kind=citation，带文献记录与夹注原文），不再整窗弹详情',
    calls.peek.length === 1 && p && p.kind === 'citation'
      && Array.isArray(p.refs) && p.refs.length === 1 && p.refs[0].key === 'FREUD1923'
      && p.label === '（Freud, 1923）' && p.anchorEl === citeEl
      && calls.activate.length === 0 && calls.modal.length === 0)
  check('③ 右栏：浮层「打开详情」就地开详情抽屉（不换视图、不弹整窗）',
    typeof p.onOpenDetail === 'function' && (p.onOpenDetail(), calls.modal.length === 0 && calls.drawer.length === 1 && calls.drawer[0].kind === 'ref' && calls.drawer[0].id === 'FREUD1923'))
}

{
  const { api, calls } = makeCiteHarness()
  api.boardPlanOpenCitationLink({ key: 'FREUD1923; VENUTI1995' }, 'material', { target: makeEl('span') }, null)
  check('③ 右栏合引：浮层拿到全部有效文献（两篇）',
    calls.peek.length === 1 && calls.peek[0].refs.length === 2 && calls.peek[0].refs[1].key === 'VENUTI1995')
}

{
  const { api, calls } = makeCiteHarness()
  api.boardPlanOpenCitationLink({ key: 'FREUD1923' }, 'board', { target: makeEl('span') }, null)
  check('② 大纲点文献夹注：行为不变（仍走 activateCitationReference 跳到文献批注并高亮）',
    calls.activate.length === 1 && calls.activate[0] === 'FREUD1923' && calls.peek.length === 0)
}

{
  const { api, calls } = makeCiteHarness()
  api.boardPlanOpenCitationLink({ key: 'NOPE' }, 'material', { target: makeEl('span') }, null)
  check('文献池里没有这篇：只给 toast 提示，不弹任何浮层 / 弹窗',
    calls.toast.length === 1 && calls.toast[0].kind === 'warn' && calls.peek.length === 0 && calls.modal.length === 0 && calls.activate.length === 0)
}

/* ── 3) 统一入口：openCitationPeek（正文 / 注释区的夹注点击） ── */
{
  const { api, calls } = makePeekHarness([REF_A, REF_B])
  const anchor = makeEl('span')
  anchor.textContent = '（Freud, 1923, p.12）'
  let edited = 0
  const el = api.openCitationPeek(anchor, { key: 'FREUD1923', onEdit: () => { edited++ } })
  const text = textOf(el)
  check('正文夹注统一入口：用文献池解析 key，夹注原文取胶囊文字，弹的是只读浮层',
    el.classList.contains('wd-ref-peek') && el.classList.contains('is-citation')
      && text.includes('The Ego and the Id') && text.includes('（Freud, 1923, p.12）') && text.includes('文献信息'))
  const editBtn = findByClass(el, 'wd-ref-peek-edit')[0]
  check('正文夹注浮层：传了 onEdit 才出现「改这条引用」按钮', !!editBtn && text.includes('改这条引用'))
  editBtn.onClick({ stopPropagation() {} })
  check('「改这条引用」：先关浮层（不留两层浮层）再进编辑引用选择器', edited === 1 && el.removed === true)
  const other = api.openCitationPeek(makeEl('span'), { key: 'VENUTI1995' })
  check('没传 onEdit（只读场景）：不显示「改这条引用」', findByClass(other, 'wd-ref-peek-edit').length === 0)
}

{
  const { api, calls } = makePeekHarness([REF_A, REF_B])
  const el = api.openCitationPeek(makeEl('span'), {
    key: 'FREUD1923, VENUTI1995', label: '(Freud 1923; Venuti 1995)',
    onOpenDetail: k => calls.drawer.push({ kind: 'ref', id: k || 'FREUD1923' }),
  })
  check('正文夹注统一入口：合引按逗号 / 分号拆成多篇，浮层逐篇列出',
    findByClass(el, 'wd-ref-peek-citerow').length === 2 && textOf(el).includes('合引 2 篇'))
  const open = findByClass(el, 'wd-ref-peek-open')[0]
  open.onClick({ stopPropagation() {} })
  check('正文夹注浮层「打开详情」：默认就地开文献详情抽屉（传首篇 key，不弹整窗）',
    calls.modal.length === 0 && calls.drawer.length === 1 && calls.drawer[0].kind === 'ref' && calls.drawer[0].id === 'FREUD1923')
}

{
  const { api } = makePeekHarness([REF_A])
  const el = api.openCitationPeek(makeEl('span'), { key: 'NOPE' })
  const text = textOf(el)
  check('正文夹注：文献池里没有这条时仍弹浮层给夹注原文与提示（不静默、不整窗）',
    !!el && text.includes('未匹配的文献') && /找不到这篇文献/.test(text) && findByClass(el, 'wd-modal').length === 0)
}

{
  const { api } = makePeekHarness([REF_A])
  const side = api.openCitationPeek(makeEl('span'), { key: 'FREUD1923' })
  check('正文夹注浮层：默认贴到胶囊右侧（prefer=side），不压在正在读的下一行',
    side.style.left === '170px' && side.style.top === '94px')
  const below = api.openReferencePeek({ kind: 'citation', attrs: { key: 'FREUD1923' }, refs: [REF_A], anchorEl: makeEl('span') })
  check('右栏等窄面板仍走默认「贴下方」定位（未被正文侧挂影响）',
    below.style.left === '40px' && below.style.top === '128px')
}

if (fails > 0) {
  console.error(`\n${fails} 项失败 / 共 ${total} 项`)
  process.exit(1)
}
console.log(`\ncite peek ok（${total} 项）`)
