// 回归测试（纯 Node，无需浏览器）：整理视图（资料库·笔记 → 整理）的左中右三栏。
//
// 背景：整理视图是笔记「归到章节 → 生成计划条目」的第二步，交互全在 DOM 上（拖放、调序、生成计划条目），
// 没有浏览器就测不到。这里把 src/client/*.js 整个拼进一个闭包，配一个最小假 DOM 与假服务端，
// 直接调用真实的渲染与动作函数，覆盖：
//   1) 三栏渲染：左栏大纲（选择器 + 投放目标）、中栏选中章节的资料板、右栏全部资料清单；
//      中栏显示「本章挂着的全部笔记」（一条笔记可以同时挂在多章），顺序 = 显式 noteOrder 优先、
//      没排过的按章节材料顺序（noteIds = 挂接先后，新挂的落在末尾），不跟右栏筛选 / 排序变；清单视图不受影响；
//   2) 右栏 → 中栏拖放 = 挂到本章（保留其它章节的关联）并写本章顺序；中栏 → 左栏章节行 = 改挂；
//      中栏内 ↑/↓ 调序；「移到…」菜单；右栏行尾 ＋ 挂到本章；
//   3) 左栏「未归类」= 解除全部章节关联；右栏「只看未归类」；
//   4) 生成计划条目：按中栏顺序写进这一章、已在计划里的笔记不重复建条目，并排队保存大纲；
//   5) AI 相关性排序（按章节）与撤销；没有大纲时的提示与「去编辑大纲」。
//
// 运行：node scripts/client-board-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sharedSources } from './shared-source.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'src/client')
const parts = fs.readdirSync(dir).filter(n => /^\d.*\.js$/.test(n)).sort().map(n => fs.readFileSync(path.join(dir, n), 'utf8').trimEnd() + '\n')
const body = [...sharedSources(root), ...parts].join('\n')

/* ── 假 DOM ── */
function matchesSimple(el, part) {
  if (!el || el.nodeType !== 1) return false
  let rest = part
  const tagM = rest.match(/^[a-zA-Z][\w-]*/)
  if (tagM) { if (el.tagName !== tagM[0].toUpperCase()) return false; rest = rest.slice(tagM[0].length) }
  const re = /(\.[\w-]+)|(\[[^\]]+\])/g
  let m
  while ((m = re.exec(rest))) {
    if (m[1]) { if (!el.classList.contains(m[1].slice(1))) return false; continue }
    const inner = m[2].slice(1, -1)
    const eq = inner.match(/^([\w-]+)\s*=\s*"?([^"]*)"?$/)
    if (eq) { if (el.getAttribute(eq[1]) !== eq[2]) return false } else if (!el.hasAttribute(inner)) return false
  }
  return true
}
function matches(el, sel) {
  if (!el || el.nodeType !== 1) return false
  return String(sel).split(',').map(s => s.trim()).filter(Boolean).some(part => {
    const chain = part.split(/\s+/).filter(Boolean)
    if (!matchesSimple(el, chain[chain.length - 1])) return false
    let node = el.parentElement
    for (let i = chain.length - 2; i >= 0; i--) {
      while (node && !matchesSimple(node, chain[i])) node = node.parentElement
      if (!node) return false
      node = node.parentElement
    }
    return true
  })
}

class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase()
    this.nodeType = 1
    this.children = []
    this.parentElement = null
    this.attributes = {}
    this.style = {}
    this._listeners = {}
    this._text = ''
    this.className = ''
    this.scrollTop = 0
    this.scrollLeft = 0
    this.clientWidth = 1400
    this.offsetWidth = 220
    this.checked = false
    this.indeterminate = false
    this.disabled = false
    this.value = ''
    const self = this
    this.classList = {
      add(...c) { for (const x of c) if (!self._cls().includes(x)) self.className = (self.className + ' ' + x).trim() },
      remove(...c) { self.className = self._cls().filter(x => !c.includes(x)).join(' ') },
      toggle(x, on) { const has = self._cls().includes(x); const want = on === undefined ? !has : !!on; if (want) this.add(x); else this.remove(x); return want },
      contains(x) { return self._cls().includes(x) },
    }
    this.dataset = new Proxy({}, {
      set(t, k, v) { t[k] = v; self.attributes['data-' + String(k).replace(/[A-Z]/g, c => '-' + c.toLowerCase())] = String(v); return true },
      get(t, k) { return t[k] },
    })
  }
  _cls() { return String(this.className || '').split(/\s+/).filter(Boolean) }
  setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'id') this.id = String(v); if (k === 'class') this.className = String(v) }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null }
  removeAttribute(k) { delete this.attributes[k] }
  hasAttribute(k) { return k in this.attributes }
  appendChild(c) { if (c.parentElement) c.parentElement.removeChild(c); c.parentElement = this; this.children.push(c); return c }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) { this.children.splice(i, 1); c.parentElement = null } return c }
  remove() { if (this.parentElement) this.parentElement.removeChild(this) }
  replaceWith(n) { const p = this.parentElement; if (!p) return; const i = p.children.indexOf(this); if (i >= 0) { p.children[i] = n; n.parentElement = p; this.parentElement = null } }
  get textContent() { return this.children.length ? this.children.map(c => c.textContent).join('') : this._text }
  set textContent(v) { this.children = []; this._text = String(v) }
  get innerHTML() { return '' }
  set innerHTML(v) { this.children = []; this._text = '' }
  addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn) }
  removeEventListener(t, fn) { const a = this._listeners[t] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1) }
  contains(n) { let p = n; while (p) { if (p === this) return true; p = p.parentElement } return false }
  closest(sel) { let p = this; while (p) { if (matches(p, sel)) return p; p = p.parentElement } return null }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null }
  querySelectorAll(sel) {
    const out = []
    const walk = n => { for (const c of (Array.isArray(n.children) ? n.children : [])) { if (matches(c, sel)) out.push(c); walk(c) } }
    walk(this)
    return out
  }
  get firstElementChild() { return this.children.find(c => c.nodeType === 1) || null }
  get lastElementChild() { const a = this.children.filter(c => c.nodeType === 1); return a[a.length - 1] || null }
  focus() { doc.activeElement = this }
  blur() {}
  select() {}
  setSelectionRange() {}
  getBoundingClientRect() { return { top: 0, left: 0, bottom: 40, right: 220, width: 220, height: 40 } }
  click() { fire(this, 'click', { target: this, currentTarget: this }) }
}

const doc = {
  baseURI: 'http://localhost/',
  body: new El('body'),
  head: new El('head'),
  documentElement: new El('html'),
  activeElement: null,
  createElement: t => new El(t),
  createTextNode: s => ({ nodeType: 3, _text: String(s), parentElement: null, get textContent() { return this._text }, set textContent(v) { this._text = String(v) } }),
  getElementById(id) {
    let found = null
    const walk = n => { for (const c of n.children) { if (c.id === id) { found = c; return } walk(c); if (found) return } }
    walk(doc.body); if (!found) walk(doc.head)
    return found
  },
  querySelector: sel => doc.body.querySelector(sel),
  querySelectorAll: sel => doc.body.querySelectorAll(sel),
  addEventListener() {},
  removeEventListener() {},
  contains: () => true,
}
const win = { innerWidth: 1440, innerHeight: 900, addEventListener() {}, removeEventListener() {}, matchMedia: null, getComputedStyle: () => ({ color: 'rgb(0,0,0)' }), location: { href: 'http://localhost/' } }
const store = new Map()
const localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
}

function fire(el, type, ev = {}) {
  const e = Object.assign({
    type, target: el, currentTarget: el, clientY: 0, clientX: 0, key: '',
    stopPropagation() {}, preventDefault() {}, dataTransfer: { effectAllowed: '', setData() {}, types: [] },
  }, ev)
  for (const fn of (el._listeners[type] || []).slice()) fn(e)
  return e
}

/* ── 假服务端 ── */
const calls = []
let revision = 1
// 列键：'none'（未归类）或测试里的章节 id（c 开头）；笔记 id 必须真实存在。
function isColumnKey(k) { return k === 'none' || /^c[\w-]*$/.test(k) }
function sanitizeOrder(raw, noteIds) {
  const out = {}
  for (const k of Object.keys(raw || {})) {
    if (!isColumnKey(k)) continue
    const list = []
    for (const id of Array.isArray(raw[k]) ? raw[k] : []) {
      if (!noteIds.includes(id) || list.includes(id)) continue
      list.push(id)
    }
    if (list.length) out[k] = list
  }
  return out
}
function sanitizeRank(raw, noteIds) {
  const out = {}
  for (const k of Object.keys(raw || {})) {
    const v = raw[k]
    if (!isColumnKey(k) || k === 'none' || !v || typeof v !== 'object') continue
    const reasons = {}
    for (const id of Object.keys(v.reasons || {})) if (noteIds.includes(id) && String(v.reasons[id] || '').trim()) reasons[id] = String(v.reasons[id]).trim()
    if (Object.keys(reasons).length) out[k] = { at: v.at || '', reasons }
  }
  return out
}
let server = null   // { project, notes, outline }
function makeFetch() {
  return async (url, opts = {}) => {
    const method = opts.method || 'GET'
    const body = opts.body ? JSON.parse(opts.body) : undefined
    const p = String(url).replace(/^.*\/api\/writing-desk/, '')
    calls.push({ method, path: p, body })
    const json = data => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) })
    const noteIds = server.notes.map(n => n.id)
    if (method === 'PATCH' && p === '/projects/p1') {
      if (body.noteOrder) server.project.noteOrder = sanitizeOrder(body.noteOrder, noteIds)
      if (body.noteRank && typeof body.noteRank === 'object') server.project.noteRank = sanitizeRank(body.noteRank, noteIds)
      return json({ project: JSON.parse(JSON.stringify(server.project)), stats: {} })
    }
    if (method === 'GET' && p === '/projects/p1/notes?summary=1') return json({ notes: JSON.parse(JSON.stringify(server.notes)) })
    if (method === 'POST' && p === '/projects/p1/notes/rank') {
      const reply = server.rankReply || { order: [], reasons: {} }
      const col = body.chapterId
      server.project.noteOrder = { ...(server.project.noteOrder || {}), [col]: reply.order.slice() }
      server.project.noteRank = { ...(server.project.noteRank || {}), [col]: { at: '2026-12-18T10:00:00.000Z', reasons: reply.reasons } }
      return json({ chapterId: col, order: reply.order.slice(), rank: server.project.noteRank[col], project: JSON.parse(JSON.stringify(server.project)) })
    }
    if (method === 'POST' && p === '/projects/p1/notes/merge') {
      const wanted = new Set(body.noteIds)
      const groups = new Map()
      for (const n of server.notes) {
        if (!wanted.has(n.id) || n.kind !== 'zotero-annotation' || !n.source || n.source.page === undefined) continue
        const key = `${n.source.itemKey}::${n.source.attachmentKey || ''}::${n.source.page}`
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push(n)
      }
      const merged = []
      const removeIds = new Set()
      for (const g of groups.values()) {
        if (g.length < 2) continue
        const keep = g[0]
        const ids = g.flatMap(m => (m.source.annotationIds || [m.source.annotationId || '']))
        keep.source = { ...keep.source, annotationIds: ids, merged: true, annotationId: ids[0] }
        keep.title = `${String(keep.title || '').replace(/ \/ (合并批注（\d+ 条）|批注)$/, '')} · 合并批注（${ids.length} 条）`
        keep.content = g.map(m => m.content).join('\n\n')
        merged.push({ keepId: keep.id, removedIds: g.slice(1).map(m => m.id), title: keep.title, count: g.length })
        for (const m of g.slice(1)) removeIds.add(m.id)
      }
      server.notes = server.notes.filter(n => !removeIds.has(n.id))
      return json({ ok: true, merged, chapters: [], revision: 2, project: JSON.parse(JSON.stringify(server.project)) })
    }
    if (method === 'PUT' && p === '/projects/p1/outline') {
      server.outline = JSON.parse(JSON.stringify(body.chapters || []))
      return json({ ok: true, revision: ++revision })
    }
    return json({ ok: true })
  }
}

/* ── 装载客户端源码 ── */
const factorySrc = `
  const module = { exports: {} }
  const exports = module.exports
  const React = { createElement: () => ({}), useRef: () => ({ current: null }), useEffect: () => {} }
  const inject = ['slots']
  ${body}
  return {
    S, h, ic, appendChildren,
    buildLibraryInner, buildNoteOrganize, setNoteView, boardDrop, boardMove, boardFullOrder, boardColumns, boardColumnAll, orgChapterId, noteGist,
    openPlanFromColumnModal, openBoardMoveMenu, closeAllModals, refreshRegion,
    batchMergeSamePage, mergeGroupsForSelection, batchRank: boardRankColumn, undoRank: boardUndoRank,
    get libListRefresh() { return libListRefresh },
    get noteRowEls() { return noteRowEls },
    setRoot(el) { rootEl = el },
  }
`
const client = new Function('require', 'window', 'document', 'localStorage', 'fetch', 'console', factorySrc)(
  () => ({ createElement: () => ({}), useRef: () => ({ current: null }), useEffect: () => {} }),
  win, doc, localStorage, makeFetch(), console,
)
const { S } = client

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
function textOf(el) { return el.textContent.replace(/\s+/g, ' ').trim() }
function findByText(rootEl, sel, text) {
  return rootEl.querySelectorAll(sel).find(el => textOf(el).includes(text)) || null
}

/* ── 数据 ── */
const notes = [
  { id: 'n1', title: '访谈笔记', content: '霍克思是闵福德唯一的老师。这句是第二句。', kind: 'zotero-annotation', source: { kind: 'zotero-annotation', itemKey: 'ITEM1', annotationId: 'ANN_1', attachmentKey: '', color: '#ffd400', page: 12 }, updatedAt: '2026-12-01T10:00:00Z' },
  { id: 'n2', title: '方法笔记', content: '语料库方法可以量化风格。', kind: 'zotero-annotation', source: { itemKey: 'ITEM1', color: '#2ea8e5', page: 3 }, updatedAt: '2026-12-02T10:00:00Z' },
  { id: 'n3', title: '未归类笔记', content: '还没想好放哪。', kind: 'local', source: {}, updatedAt: '2026-12-03T10:00:00Z' },
  { id: 'n4', title: '两章都挂', content: '它同时挂在两章，两章的资料板里都看得到。', kind: 'zotero-note', source: { itemKey: 'ITEM2', color: '#ff6666' }, updatedAt: '2026-12-04T10:00:00Z' },
]
const outline = [
  { id: 'c1', title: '第一章', requirement: '', targetWords: 0, draft: '', noteIds: ['n1', 'n4'], fileIds: [], refKeys: [], storyboard: [], children: [] },
  { id: 'c2', title: '第二章', requirement: '', targetWords: 0, draft: '', noteIds: ['n2', 'n4'], fileIds: [], refKeys: [], storyboard: [], children: [] },
]
server = {
  project: { id: 'p1', name: '冒烟项目' },
  notes: JSON.parse(JSON.stringify(notes)),
  outline: JSON.parse(JSON.stringify(outline)),
}
S.data.project = JSON.parse(JSON.stringify(server.project))
S.data.notes = JSON.parse(JSON.stringify(notes))
S.data.refs = [{ key: 'ITEM1', title: '访谈闵福德' }, { key: 'ITEM2', title: '红楼梦译本比较' }]
S.data.files = []
S.data.outline = JSON.parse(JSON.stringify(outline))
S.data.outlineRevision = 1
S.ui.mode = 'library'
S.ui.libTab = 'notes'
S.ui.noteView = 'board'
S.ui.boardChapterId = 'c1'
S.ui.selectedChapterId = 'c1'
S.transient.ready = true

const host = new El('div')
const region = new El('div')
region.setAttribute('data-region', 'lib')
host.appendChild(region)
client.setRoot(host)
client.appendChildren(region, [client.buildLibraryInner()])

/** 重绘后分区节点可能换过（整树 render 会重建），每次都从宿主重新取。 */
function libRegion() { return host.querySelector('[data-region="lib"]') || region }
function rebuild() {
  const r = libRegion()
  r.innerHTML = ''
  client.appendChildren(r, [client.buildLibraryInner()])
  return r
}
function chapterNode(id) { return (S.data.outline || []).find(c => c.id === id) || null }
/** 中栏（当前选中章节）里的卡片 id，按显示顺序。 */
function boardCards() { return libRegion().querySelectorAll('.wd-org-board .wd-bcard').map(x => x.getAttribute('data-note-id')) }
/** 右栏清单里的行 id，按显示顺序。 */
function poolRows() { return libRegion().querySelectorAll('.wd-org-pool .wd-org-row').map(x => x.getAttribute('data-note-id')) }
function outlineRow(key) { return libRegion().querySelector(`.wd-org-ch[data-chapter-id="${key}"]`) }
function middleEl() { return libRegion().querySelector('.wd-org-board') }
function poolRow(id) { return libRegion().querySelector(`.wd-org-row[data-note-id="${id}"]`) }
function card(id) { return libRegion().querySelector(`.wd-bcard[data-note-id="${id}"]`) }
function selectChapter(key) {
  const row = outlineRow(key)
  fire(row, 'click', { target: row })
}

/* ── 1) 三栏渲染 ── */
{
  const org = libRegion().querySelector('.wd-org')
  check('整理视图是左中右三栏', !!org && org.children.length === 3, org && org.children.map(c => c.className))
  check('左栏是大纲、中栏是资料板、右栏是全部资料', !!libRegion().querySelector('.wd-org-outline') && !!middleEl() && !!libRegion().querySelector('.wd-org-pool'))
  check('不再有横向分列的卡片墙', libRegion().querySelectorAll('.wd-board-col').length === 0 && !libRegion().querySelector('.wd-board'))
  check('资料库主体带上 board 修饰类', !!libRegion().querySelector('.wd-lib-body.board'))
  const rows = libRegion().querySelectorAll('.wd-org-ch')
  check('左栏：两章 + 未归类', rows.length === 3 && rows.map(r => r.getAttribute('data-chapter-id')).join(',') === 'c1,c2,none', rows.map(r => r.getAttribute('data-chapter-id')))
  check('左栏章节行带笔记数（第一章 2 条、第二章 2 条、未归类 1 条）', textOf(rows[0]).includes('第一章') && textOf(rows[0]).includes('2') && textOf(rows[2]).includes('未归类') && textOf(rows[2]).includes('1'), rows.map(textOf))
  check('左栏当前章高亮', rows[0].classList.contains('on') && !rows[1].classList.contains('on'))
  // 没显式排过的按章节材料顺序（c1.noteIds = n1, n4），不跟右栏的「最近更新」排序走
  check('中栏显示本章挂着的全部笔记（按章节材料顺序）', JSON.stringify(boardCards()) === JSON.stringify(['n1', 'n4']), boardCards())
  check('右栏列出全部 4 条笔记', JSON.stringify(poolRows()) === JSON.stringify(['n4', 'n3', 'n2', 'n1']), poolRows())
  check('右栏里已在本章的笔记带「在本章」标记', textOf(poolRow('n4')).includes('在本章') && textOf(poolRow('n2')).includes('已用于 1 章'), [textOf(poolRow('n4')), textOf(poolRow('n2'))])
  check('右栏行可拖动', poolRow('n3').getAttribute('draggable') === 'true')
  check('右栏不做批量勾选（行里没有勾选框，只有「只看未归类」一个开关）', libRegion().querySelectorAll('.wd-org-pool .wd-org-row input').length === 0 && libRegion().querySelectorAll('.wd-org-pool .wd-picker-check input').length === 1 && !!middleEl().querySelector('.wd-board-head input'), { rowCbs: libRegion().querySelectorAll('.wd-org-pool .wd-org-row input').length, toggles: libRegion().querySelectorAll('.wd-org-pool .wd-picker-check input').length })
  check('导航里有「清单｜整理」开关且当前在整理', !!findByText(libRegion(), '.wd-seg-btn', '整理') && findByText(libRegion(), '.wd-seg-btn', '整理').classList.contains('on'))
  check('没有主题相关的入口', !findByText(libRegion(), '.wd-linkbtn', '管理主题') && !findByText(libRegion(), '.wd-btn', '打主题'))
  const c1 = card('n1')
  check('卡片带标题 / 摘录 / 来源 / 色块', textOf(c1).includes('访谈笔记') && textOf(c1).includes('霍克思是闵福德唯一的老师') && textOf(c1).includes('访谈闵福德') && textOf(c1).includes('p.12') && !!c1.querySelector('.wd-swatch'), textOf(c1))
  check('摘录只取首句', textOf(c1.querySelector('.wd-bcard-x')) === '霍克思是闵福德唯一的老师。', textOf(c1.querySelector('.wd-bcard-x')))
  const firstCard = middleEl().querySelector('.wd-bcard')
  const acts = firstCard.querySelectorAll('.wd-bcard-acts .wd-iconbtn')
  check('中栏首卡的上移按钮置灰、末卡的下移置灰', acts[0].disabled === true && acts[1].disabled === false, [acts[0].disabled, acts[1].disabled])
  const cardsEls = middleEl().querySelectorAll('.wd-bcard')
  check('中栏末卡的下移按钮置灰', cardsEls[cardsEls.length - 1].querySelectorAll('.wd-bcard-acts .wd-iconbtn')[1].disabled === true)
}

/* ── 1b) 卡片与右栏行的点击：单击卡片 / 整行 = 在右栏打开；勾选仍走复选框；操作按钮不触发打开 ── */
{
  const c = card('n1')
  check('标题 / 摘录不再是各自单独的打开按钮（整张卡片同一处处理）', c.querySelector('.wd-bcard-title').tagName !== 'BUTTON' && !(c.querySelector('.wd-bcard-x')._listeners || {}).click)
  fire(c, 'click', { target: c })
  await sleep(30)
  check('单击中栏卡片 = 在右栏打开这条笔记', !!S.ui.libDetail && S.ui.libDetail.kind === 'note' && S.ui.libDetail.id === 'n1', S.ui.libDetail)
  check('单击卡片不会顺手勾选复选框（选择只走复选框 / 列头全选）', !S.transient.noteSel.has('n1'), [...S.transient.noteSel])
  S.ui.libDetail = null
  rebuild()

  // 卡片上的操作按钮（上移 / 下移 / 移到…）与复选框不会触发打开
  const moreBtn = card('n1').querySelectorAll('.wd-bcard-acts .wd-iconbtn')[2]
  fire(card('n1'), 'click', { target: moreBtn })
  await sleep(10)
  check('点卡片右上角的操作按钮不会触发打开', S.ui.libDetail === null, S.ui.libDetail)
  const cb1 = card('n1').querySelector('.wd-bcard-top input')
  cb1.checked = true
  fire(cb1, 'change', { target: cb1 })
  check('复选框仍可勾选（进批操作条）', S.transient.noteSel.has('n1') && card('n1').classList.contains('selected') && !!middleEl().querySelector('.wd-batchbar'))
  const headCb = middleEl().querySelector('.wd-board-head input')
  check('列头复选框变成半选', headCb.indeterminate === true && headCb.checked === false)
  S.transient.noteSel.clear()
  rebuild()

  // 键盘：回车 / 空格 = 打开
  fire(card('n1'), 'keydown', { target: card('n1'), key: 'Enter' })
  await sleep(30)
  check('回车键 = 在右栏打开', !!S.ui.libDetail && S.ui.libDetail.id === 'n1', S.ui.libDetail)
  S.ui.libDetail = null
  rebuild()
  fire(card('n1'), 'keydown', { target: card('n1'), key: ' ' })
  await sleep(30)
  check('空格键 = 在右栏打开', !!S.ui.libDetail && S.ui.libDetail.id === 'n1', S.ui.libDetail)
  S.ui.libDetail = null
  rebuild()

  // 右栏整行（不只是正文区）点一下也打开
  fire(poolRow('n2'), 'click', { target: poolRow('n2') })
  await sleep(30)
  check('单击右栏整行（含空白 / 标题）都能打开这条笔记', !!S.ui.libDetail && S.ui.libDetail.id === 'n2', S.ui.libDetail)
  S.ui.libDetail = null
  S.transient.noteSel.clear()
  rebuild()
}

/* ── 2) 换章节：中栏换成那一章的全部材料，不动写作页的当前章节 ── */
{
  selectChapter('c2')
  check('点左栏第二章：中栏换成第二章的全部笔记（含同时挂在第一章的）', JSON.stringify(boardCards()) === JSON.stringify(['n2', 'n4']), boardCards())
  check('左栏选中态跟着换', outlineRow('c2').classList.contains('on') && !outlineRow('c1').classList.contains('on'))
  check('整理页选章节不联动写作页当前章节', S.ui.selectedChapterId === 'c1' && S.ui.boardChapterId === 'c2', { sel: S.ui.selectedChapterId, board: S.ui.boardChapterId })
  check('右栏不变（仍是全部资料）', poolRows().length === 4)
}

/* ── 3) 清单视图不受影响 ── */
{
  S.ui.noteView = 'list'
  rebuild()
  check('清单视图没有三栏', libRegion().querySelectorAll('.wd-org').length === 0)
  check('清单视图仍渲染笔记行', libRegion().querySelectorAll('.wd-listitem').length === 4, libRegion().querySelectorAll('.wd-listitem').length)
  S.ui.noteView = 'board'
  rebuild()
}

/* ── 4) 右栏 → 中栏拖放：挂到本章（保留其它章节的关联）+ 写本章顺序 ── */
{
  const src = poolRow('n3')
  const dst = card('n2')
  fire(src, 'dragstart', { target: src })
  check('拖动开始后右栏行标记为 dragging', src.classList.contains('dragging'))
  fire(dst, 'dragover', { target: dst, clientY: 1 })
  check('落点指示：上半 = 插到前面', dst.classList.contains('drop-before'))
  fire(dst, 'drop', { target: dst, clientY: 1 })
  fire(src, 'dragend', { target: src })
  await sleep(30)
  check('右 → 中拖放改的是章节材料（不再改笔记上的主题）', !calls.some(c => c.method === 'PUT' && /^\/projects\/p1\/notes\//.test(c.path)), calls.filter(c => c.method === 'PUT').map(c => c.path))
  check('n3 已挂到第二章', !!chapterNode('c2') && chapterNode('c2').noteIds.includes('n3'), chapterNode('c2') && chapterNode('c2').noteIds)
  const patch = calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1').pop()
  check('顺序落库：n3 插到 n2 前面', patch && JSON.stringify(patch.body.noteOrder.c2) === JSON.stringify(['n3', 'n2', 'n4']), patch && patch.body.noteOrder)
  check('其它章节的顺序原样保留', patch && JSON.stringify(patch.body.noteOrder.c1) === JSON.stringify(['n1', 'n4']), patch && patch.body.noteOrder)
  check('本地状态已同步', JSON.stringify(S.data.project.noteOrder.c2) === JSON.stringify(['n3', 'n2', 'n4']), S.data.project.noteOrder)
  check('拖放结束后清掉落点指示与拖动态', !dst.classList.contains('drop-before') && !src.classList.contains('dragging'))
  check('重绘后 n3 出现在中栏', JSON.stringify(boardCards()) === JSON.stringify(['n3', 'n2', 'n4']), boardCards())
  await sleep(900)
  const put = calls.find(c => c.method === 'PUT' && c.path === '/projects/p1/outline')
  check('章节材料变化随大纲保存落盘', !!put && put.body.chapters[1].noteIds.includes('n3'), !!put && put.body.chapters[1].noteIds)
}

/* ── 5) 中栏 → 左栏章节行：改挂（从当前章移走、挂到目标章） ── */
{
  const src = card('n4')          // n4 同时挂在两章，此刻中栏是第二章
  const row = outlineRow('c1')
  fire(src, 'mousedown', { target: src })
  fire(src, 'dragstart', { target: src })
  check('卡片拖动开始后标记为 dragging', src.classList.contains('dragging'))
  fire(row, 'dragover', { target: row })
  check('拖到大纲行：行显示 drop-into 指示', row.classList.contains('drop-into'))
  fire(row, 'drop', { target: row })
  fire(src, 'dragend', { target: src })
  await sleep(30)
  check('改挂：n4 从第二章移走、仍在第一章', !chapterNode('c2').noteIds.includes('n4') && chapterNode('c1').noteIds.includes('n4'), { c1: chapterNode('c1').noteIds, c2: chapterNode('c2').noteIds })
  const patch = calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1').pop()
  check('改挂后两章的顺序各自更新', patch && JSON.stringify(patch.body.noteOrder.c2) === JSON.stringify(['n3', 'n2']) && JSON.stringify(patch.body.noteOrder.c1) === JSON.stringify(['n1', 'n4']), patch && patch.body.noteOrder)
  check('重绘后中栏不再有 n4', JSON.stringify(boardCards()) === JSON.stringify(['n3', 'n2']), boardCards())
}

/* ── 6) 中栏 ↑/↓ 调序 ── */
{
  selectChapter('c1')
  check('换回第一章：中栏按本章顺序显示', JSON.stringify(boardCards()) === JSON.stringify(['n1', 'n4']), boardCards())
  const c4 = card('n4')
  const up = c4.querySelectorAll('.wd-bcard-acts .wd-iconbtn')[0]
  fire(up, 'click', { target: up })
  await sleep(30)
  const patch = calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1').pop()
  check('上移一格：n4 越过 n1', patch && JSON.stringify(patch.body.noteOrder.c1) === JSON.stringify(['n4', 'n1']), patch && patch.body.noteOrder)
  check('重绘后顺序已更新', JSON.stringify(boardCards()) === JSON.stringify(['n4', 'n1']), boardCards())
}

/* ── 7) 「移到…」菜单（键盘可达路径） ── */
{
  selectChapter('c2')
  const c2 = card('n2')
  const more = c2.querySelectorAll('.wd-bcard-acts .wd-iconbtn')[2]
  fire(more, 'click', { target: more })
  const menu = doc.body.querySelector('.wd-menu')
  check('「移到…」菜单列出所有章节 + 未归类', !!menu && menu.querySelectorAll('.wd-menu-item').length === S.data.outline.length + 1, menu && menu.querySelectorAll('.wd-menu-item').length)
  const cur = findByText(menu, '.wd-menu-item', '第二章')
  check('当前所在章节被禁用', !!cur && cur.disabled === true)
  const target = findByText(menu, '.wd-menu-item', '第一章')
  fire(target, 'click', { target: target })
  await sleep(30)
  check('菜单移动：n2 从第二章改挂到第一章', chapterNode('c2').noteIds.includes('n2') === false && chapterNode('c1').noteIds.includes('n2') === true, { c1: chapterNode('c1').noteIds, c2: chapterNode('c2').noteIds })
  check('重绘后 n2 出现在第一章的资料板、不在第二章', JSON.stringify(boardCards()) === JSON.stringify(['n3']), boardCards())
}

/* ── 8) 右栏行尾 ＋：挂到本章 / 再点移出 ── */
{
  const row = poolRow('n3')
  const btn = row.querySelector('.wd-li-link')
  check('右栏行尾有「挂到本章」按钮（此刻 n3 在本章，按钮为已挂态）', !!btn && btn.classList.contains('linked'))
  fire(btn, 'click', { target: btn })
  await sleep(30)
  check('点一下：n3 从本章移出', !chapterNode('c2').noteIds.includes('n3'), chapterNode('c2').noteIds)
  const btn2 = poolRow('n3').querySelector('.wd-li-link')
  check('移出后按钮回到未挂态', !!btn2 && !btn2.classList.contains('linked'))
  fire(btn2, 'click', { target: btn2 })
  await sleep(30)
  check('再点一下：n3 重新挂到本章', chapterNode('c2').noteIds.includes('n3'), chapterNode('c2').noteIds)
}

/* ── 9) 生成计划条目（本章资料板 → 这一章的计划条目） ── */
{
  selectChapter('c1')
  const ids = boardCards()
  const head = middleEl().querySelector('.wd-board-head')
  const btn = head.querySelectorAll('.wd-iconbtn').find(b => String(b.title || '').includes('生成计划条目'))
  fire(btn, 'click', { target: btn })
  const modal = doc.body.querySelector('.wd-modal')
  check('生成弹窗打开', !!modal && textOf(modal).includes('生成计划条目'), modal && textOf(modal).slice(0, 80))
  const before = calls.length
  const ok = findByText(modal, '.wd-btn-primary', '生成')
  fire(ok, 'click', { target: ok })
  const ch = chapterNode('c1')
  check('每条笔记一条计划条目，按资料板顺序', !!ch && JSON.stringify(ch.storyboard.map(c => c.evidence[0].id)) === JSON.stringify(ids), ch && ch.storyboard.map(c => c.evidence[0].id))
  const card3 = ch && ch.storyboard.find(c => c.evidence[0] && c.evidence[0].id === 'n2')
  check('计划条目：主旨 = 笔记首句，材料 = 这条笔记', !!card3 && card3.claim === '语料库方法可以量化风格。' && card3.evidence[0].kind === 'note' && String(card3.note).includes('p.3'), card3)
  check('不新建章节、也不改章节材料', S.data.outline.length === 2 && JSON.stringify(ch.noteIds.slice().sort()) === JSON.stringify(['n1', 'n2', 'n4']), { n: S.data.outline.length, noteIds: ch.noteIds })
  await sleep(900)
  const put = calls.slice(before).find(c => c.method === 'PUT' && c.path === '/projects/p1/outline')
  check('计划条目变化已排队保存', !!put && put.body.chapters[0].storyboard.length === ids.length, !!put)
}

/* ── 10) 再生成一次：已在计划里的笔记不重复建条目 ── */
{
  const head = middleEl().querySelector('.wd-board-head')
  const btn = head.querySelectorAll('.wd-iconbtn').find(b => String(b.title || '').includes('生成计划条目'))
  fire(btn, 'click', { target: btn })
  await sleep(10)
  const modal = doc.body.querySelectorAll('.wd-modal').pop()
  check('全部已在计划里时不弹窗、只提示', !modal || !textOf(modal).includes('生成计划条目'), modal && textOf(modal).slice(0, 60))
  const toastText = doc.body.querySelectorAll('.wd-toast-msg').map(textOf).join(' | ')
  check('提示里说明这些笔记已经在计划里', /计划条目里已经有这/.test(toastText), toastText)
  check('计划条目数量没有变', chapterNode('c1').storyboard.length === 3, chapterNode('c1').storyboard.length)
}

/* ── 11) 左栏底部新建章节 ── */
{
  const addBtn = libRegion().querySelector('.wd-org-foot .wd-board-addcol')
  check('左栏底部有「新建章节」', !!addBtn && textOf(addBtn).includes('新建章节'))
  fire(addBtn, 'click', { target: addBtn })
  const input = libRegion().querySelector('.wd-org-foot .wd-board-addcol input')
  check('点「新建章节」变成输入框', !!input)
  input.value = '第三章'
  fire(input, 'keydown', { target: input, key: 'Enter' })
  await sleep(30)
  check('回车在大纲末尾新建一章', S.data.outline.length === 3 && S.data.outline[2].title === '第三章', S.data.outline.map(c => c.title))
  check('新章节被整理页选中，但不改写作页当前章节', S.ui.boardChapterId === S.data.outline[2].id && S.ui.selectedChapterId === 'c1', { board: S.ui.boardChapterId, sel: S.ui.selectedChapterId })
  check('左栏多出第三章，中栏是空资料板', !!outlineRow(S.data.outline[2].id) && boardCards().length === 0 && textOf(middleEl()).includes('把右栏的笔记拖到这里'), boardCards())
}

/* ── 12) 拖到左栏「未归类」= 解除全部章节关联 ── */
{
  selectChapter('c1')
  const src = card('n4')      // n4 此刻只挂在第一章
  const noneRow = outlineRow('none')
  fire(src, 'mousedown', { target: src })
  fire(src, 'dragstart', { target: src })
  fire(noneRow, 'dragover', { target: noneRow })
  check('拖到「未归类」行：行显示 drop-into 指示', noneRow.classList.contains('drop-into'))
  fire(noneRow, 'drop', { target: noneRow })
  fire(src, 'dragend', { target: src })
  await sleep(30)
  check('拖进未归类：所有章节的关联都解除', !chapterNode('c1').noteIds.includes('n4') && !chapterNode('c2').noteIds.includes('n4'), { c1: chapterNode('c1').noteIds, c2: chapterNode('c2').noteIds })
  check('解除关联不写顺序', !calls.some(c => c.method === 'PATCH' && c.path === '/projects/p1' && c.body && c.body.noteOrder && (c.body.noteOrder.none || []).includes('n4')), calls.filter(c => c.method === 'PATCH').map(c => c.body && c.body.noteOrder))
  check('重绘后中栏不再有 n4，右栏仍在（未归类）', !boardCards().includes('n4') && poolRows().includes('n4'), { board: boardCards(), pool: poolRows() })
}

/* ── 13) 右栏「只看未归类」 ── */
{
  const box = libRegion().querySelector('.wd-org-pool .wd-picker-check input')
  check('右栏有「只看未归类」开关', !!box)
  box.checked = true
  fire(box, 'change', { target: box })
  await sleep(20)
  const ids = poolRows()
  check('「只看未归类」把已挂到章节的笔记藏起来', ids.length === 1 && ids[0] === 'n4', ids)
  check('左栏「未归类」行同步高亮', outlineRow('none').classList.contains('on'))
  check('中栏不受右栏筛选影响', JSON.stringify(boardCards()) === JSON.stringify(['n1', 'n2']), boardCards())
  const row = outlineRow('none')
  fire(row, 'click', { target: row })
  await sleep(20)
  check('点左栏「未归类」行 = 关掉「只看未归类」', S.ui.boardHideUsed === false && poolRows().length === 4, { flag: S.ui.boardHideUsed, ids: poolRows() })
}

/* ── 14) AI 相关性排序（按章节；只排序 + 理由，可撤销） ── */
{
  S.ui.model = { provider: 'mock', model: 'mock-fast' }
  rebuild()
  selectChapter('c1')
  const beforeIds = boardCards()
  server.rankReply = { order: ['n2', 'n1'], reasons: { n2: '提供了可统计的方法', n1: '访谈佐证' } }
  const ai = middleEl().querySelector('.wd-board-head .wd-board-ai')
  check('中栏列头有 AI 相关性排序按钮', !!ai)
  check('未排序时不带已排序标记', !!ai && !ai.classList.contains('is-on'))
  fire(ai, 'click', { target: ai })
  await sleep(10)
  const modal = doc.body.querySelectorAll('.wd-modal').pop()
  check('点 AI 排序先弹确认框，说明只排序不改章节关联', !!modal && textOf(modal).includes('只调整这一章资料板里的顺序') && textOf(modal).includes('不会改章节关联'), modal && textOf(modal).slice(0, 140))
  const ok = findByText(modal, '.wd-btn-primary', '开始排序')
  fire(ok, 'click', { target: ok })
  await sleep(60)
  const post = calls.filter(c => c.method === 'POST' && c.path === '/projects/p1/notes/rank').pop()
  check('排序请求带上章节 id 与模型', !!post && post.body.chapterId === 'c1' && post.body.provider === 'mock' && post.body.model === 'mock-fast', post && post.body)
  check('卡片按 AI 顺序重排', JSON.stringify(boardCards()) === JSON.stringify(['n2', 'n1']), boardCards())
  const why2 = card('n2').querySelector('.wd-bcard-why')
  check('卡片显示 AI 排序理由', !!why2 && textOf(why2).includes('提供了可统计的方法'), why2 && textOf(why2))
  check('中栏按钮显示已排序态', middleEl().querySelector('.wd-board-head .wd-board-ai').classList.contains('is-on'))
  const undo = findByText(libRegion(), '.wd-linkbtn', '撤销 AI 排序')
  check('资料板工具条出现「撤销 AI 排序」', !!undo)
  fire(undo, 'click', { target: undo })
  await sleep(60)
  const patch = calls.filter(c => c.method === 'PATCH' && c.path === '/projects/p1').pop()
  check('撤销：把本章顺序恢复成排序前并清掉理由', !!patch && JSON.stringify(patch.body.noteOrder.c1) === JSON.stringify(beforeIds) && !patch.body.noteRank.c1 && !!patch.body.noteRank, patch && { o: patch.body.noteOrder, beforeIds, r: patch.body.noteRank })
  check('撤销后卡片恢复原顺序、理由消失', JSON.stringify(boardCards()) === JSON.stringify(beforeIds) && !card('n2').querySelector('.wd-bcard-why'), boardCards())
}

/* ── 15) 没显式排过时：新挂的落在本章末尾，且中栏不跟右栏排序变 ── */
{
  selectChapter('c2')
  S.data.project.noteOrder = {}
  server.project.noteOrder = {}
  rebuild()
  const before = boardCards()
  const poolBefore = poolRows()
  const btn = poolRow('n1').querySelector('.wd-li-link')      // n1 只挂在第一章，没挂在第二章
  check('右栏行尾 ＋ 针对的是整理页选中的章节（n1 不在第二章，按钮为未挂态）', !!btn && !btn.classList.contains('linked'))
  fire(btn, 'click', { target: btn })
  await sleep(30)
  check('＋ 挂上的笔记落在本章末尾（按章节材料顺序）', JSON.stringify(boardCards()) === JSON.stringify([...before, 'n1']), { before, after: boardCards() })
  await sleep(900)      // 让这次章节材料变化先落盘，别和后面「没有大纲」那节抢保存
  S.ui.noteSort = 'title'
  rebuild()
  check('右栏换排序：中栏顺序不变、右栏顺序变了', JSON.stringify(boardCards()) === JSON.stringify([...before, 'n1']) && JSON.stringify(poolRows()) !== JSON.stringify(poolBefore), { mid: boardCards(), pool: poolRows(), poolBefore })
  S.ui.noteSort = 'updated'
  rebuild()
}

/* ── 16) 还没有大纲：提示先编辑大纲，右栏仍可浏览但不提供投放目标 ── */
{
  const keep = S.data.outline
  S.data.outline = []
  rebuild()
  check('没有大纲时中栏显示提示与「去编辑大纲」', !!libRegion().querySelector('.wd-org-board.gate') && !!findByText(libRegion(), '.wd-org-gate .wd-btn', '去编辑大纲') && textOf(libRegion().querySelector('.wd-org-gate')).includes('先在大纲里搭出章节'))
  check('没有大纲时左栏没有章节行，也没有「新建章节」（只引导去大纲里搭）', libRegion().querySelectorAll('.wd-org-ch').length === 0 && !libRegion().querySelector('.wd-org-foot'))
  check('没有大纲时右栏仍列出全部资料', poolRows().length === 4, poolRows())
  check('没有大纲时右栏行不可拖动（没有投放目标）', poolRow('n3').getAttribute('draggable') === null && !poolRow('n3').querySelector('.wd-li-link'))
  const go = findByText(libRegion(), '.wd-org-gate .wd-btn', '去编辑大纲')
  try { fire(go, 'click', { target: go }) } catch { /* 假 DOM 里写作页整树重绘可能缺浏览器 API：这里只验证入口把状态切对 */ }
  check('「去编辑大纲」回到写作模式并打开大纲栏', S.ui.mode === 'write' && S.ui.leftOpen === true, { mode: S.ui.mode, left: S.ui.leftOpen })
  S.ui.mode = 'library'
  S.data.outline = keep
  rebuild()
}

/* ── 17) 同页高亮合并（批操作条 + 确认框 + 合并后刷新） ── */
{
  const extra = { id: 'n1b', title: '访谈笔记', content: '同一页的第二条高亮：闵福德在序言里回忆。', kind: 'zotero-annotation', source: { kind: 'zotero-annotation', itemKey: 'ITEM1', attachmentKey: '', annotationId: 'ANN_2', page: 12, color: '#ffd400' }, updatedAt: '2026-12-05T10:00:00Z' }
  S.data.notes.push(extra); server.notes.push(JSON.parse(JSON.stringify(extra)))
  S.transient.noteSel = new Set(['n1', 'n1b', 'n3'])
  const groups = client.mergeGroupsForSelection()
  check('选中里只把同一页的两条高亮算作一组（本地笔记不算）', groups.length === 1 && groups[0].length === 2, groups.map(g => g.map(n => n.id)))
  const p = client.batchMergeSamePage()
  await sleep(10)
  const modal = doc.body.querySelectorAll('.wd-modal').pop()
  check('合并前弹确认框，逐组列出并写明保留规则', !!modal && textOf(modal).includes('p.12：2 条 → 1 条') && textOf(modal).includes('保留最早的那条笔记') && textOf(modal).includes('不会被自动覆盖'), modal && textOf(modal).slice(0, 160))
  const ok = findByText(modal, '.wd-btn-primary', '合并 1 组')
  fire(ok, 'click', { target: ok })
  await p
  await sleep(80)
  const post = calls.filter(c => c.method === 'POST' && c.path === '/projects/p1/notes/merge').pop()
  check('合并请求带上全部选中 id（服务端按组自己算）', !!post && JSON.stringify(post.body.noteIds.sort()) === JSON.stringify(['n1', 'n1b', 'n3']), post && post.body)
  const merged = S.data.notes.find(n => n.id === 'n1')
  check('合并后保留最早的笔记、移除另一条，本地笔记不动', !!merged && !S.data.notes.some(n => n.id === 'n1b') && S.data.notes.some(n => n.id === 'n3'), S.data.notes.map(n => n.id))
  check('合并后的笔记来源记着全部批注 id 并标记合并', merged && merged.source && merged.source.merged === true && JSON.stringify(merged.source.annotationIds) === JSON.stringify(['ANN_1', 'ANN_2']), merged && merged.source)
  check('合并后选中清空并提示结果', S.transient.noteSel.size === 0 && doc.body.querySelectorAll('.wd-toast-msg').map(textOf).join(' | ').includes('已合并 1 组同页批注'), doc.body.querySelectorAll('.wd-toast-msg').map(textOf).join(' | '))
}

client.closeAllModals()
console.log(fails ? `\n${fails} / ${total} 项失败` : `\nboard ok（${total} 项）`)
process.exit(fails ? 1 : 0)
