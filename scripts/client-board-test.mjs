// 回归测试（纯 Node，无需浏览器）：② 大纲视图（左大纲 / 中内容规划·参考笔记 / 右全部笔记）的三栏。
//
// 背景：② 大纲是笔记「归到章节 → 整理参考笔记 / 生成核心观点」的第二步，交互全在 DOM 上（拖放、调序、AI 排序），
// 没有浏览器就测不到。这里把 src/client/*.js 整个拼进一个闭包，配一个最小假 DOM 与假服务端，
// 直接调用真实的渲染与动作函数，覆盖：
//   1) 三栏渲染：左栏大纲（选择器 + 投放目标）、中栏「内容规划 / 参考笔记」双页签、右栏全部笔记清单；
//      中栏显示「本章挂着的全部笔记」（一条笔记可以同时挂在多章），顺序 = 显式 noteOrder 优先、
//      没排过的按章节材料顺序（noteIds = 挂接先后，新挂的落在末尾），不跟右栏筛选 / 排序变；清单视图不受影响；
//   2) 右栏 → 中栏拖放 = 挂到本章（保留其它章节的关联）并写本章顺序；中栏 → 左栏章节行 = 改挂；
//      中栏内 ↑/↓ 调序；「移到…」菜单；右栏行尾 ＋ 挂到本章；
//   3) 左栏「未归类」= 解除全部章节关联；右栏「只看未归类」；
//   4) 内容规划：本章设定（写作要求 / 目标字数 / 主旨）与核心观点（可编辑 / 删除 / 手动添加）；
//   5) 参考笔记工具条：AI 相关性排序 / 撤销 AI 排序 / 生成核心观点；没有大纲时的提示与「去编辑大纲」。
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
    if (String(tag).toLowerCase() === 'template') this.content = new El('div')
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
    if (method === 'POST' && p === '/projects/p1/notes') {
      const note = { id: 'n_new1', title: body.title || '未命名笔记', content: body.content || '', kind: 'markdown', tags: body.tags || [], source: null, createdAt: '2026-12-18T12:00:00.000Z', updatedAt: '2026-12-18T12:00:00.000Z' }
      server.notes.push(note)
      return json({ note })
    }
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
    const insightHit = p.match(/^\/projects\/p1\/chapters\/([\w-]+)\/insights$/)
    if (method === 'POST' && insightHit) {
      const reply = server.insightReply || { chapterId: insightHit[1], notesTotal: 0, insights: [] }
      return json(JSON.parse(JSON.stringify(reply)))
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
    buildLibraryInner, buildNoteOrganize, boardDrop, boardMove, boardFullOrder, boardColumns, boardColumnAll, orgChapterId, noteGist,
    openBoardMoveMenu, closeAllModals, refreshRegion, openLibDetail,
    batchMergeSamePage, mergeGroupsForSelection, batchRank: boardRankColumn, undoRank: boardUndoRank,
    generateInsights: boardGenerateInsights, openInsightPreviewModal, undoInsights: boardUndoInsights,
    get insightUndoState() { return insightUndo },
    closeMenus, switchLibTab, noteMoreMenuItems,
    buildMaterialsBody, inheritedMaterials,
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
S.ui.selectedChapterId = 'c1'
S.ui.orgPicked = true
S.ui.orgTab = 'notes'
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
  check('左栏是大纲、中栏是资料板、右栏是全部笔记', !!libRegion().querySelector('.wd-org-outline') && !!middleEl() && !!libRegion().querySelector('.wd-org-pool'))
  check('不再有横向分列的卡片墙', libRegion().querySelectorAll('.wd-board-col').length === 0 && !libRegion().querySelector('.wd-board'))
  check('资料库主体带上 board 修饰类', !!libRegion().querySelector('.wd-lib-body.board'))
  const rows = libRegion().querySelectorAll('.wd-org-ch')
  check('左栏：两章 + 未归类', rows.length === 3 && rows.map(r => r.getAttribute('data-chapter-id')).join(',') === 'c1,c2,none', rows.map(r => r.getAttribute('data-chapter-id')))
  check('左栏章节行只显示标题，不再显示笔记数', rows.every(r => !/笔记|\d+\s*$/.test(textOf(r).replace('未归类', '')) && !r.querySelector('.wd-mat-count') && !r.querySelector('.wd-node-meta')), rows.map(textOf))
  const orgTabs = libRegion().querySelectorAll('.wd-org-tab')
  check('笔记数改由中栏（参考笔记页签徽标）与右栏（全部笔记标题）体现', orgTabs.length === 2 && textOf(orgTabs[1]).includes('参考笔记') && textOf(orgTabs[1]).includes('2') && textOf(libRegion().querySelector('.wd-org-pool')).includes('全部笔记') && textOf(libRegion().querySelector('.wd-org-pool')).includes('4'))
  check('左栏当前章高亮', rows[0].classList.contains('active') && !rows[1].classList.contains('active'))
  // 没显式排过的按章节材料顺序（c1.noteIds = n1, n4），不跟右栏的「最近更新」排序走
  check('中栏显示本章挂着的全部笔记（按章节材料顺序）', JSON.stringify(boardCards()) === JSON.stringify(['n1', 'n4']), boardCards())
  check('右栏列出全部 4 条笔记', JSON.stringify(poolRows()) === JSON.stringify(['n4', 'n3', 'n2', 'n1']), poolRows())
  check('右栏里已在本章的笔记带「在本章」标记', textOf(poolRow('n4')).includes('在本章') && textOf(poolRow('n2')).includes('已用于 1 章'), [textOf(poolRow('n4')), textOf(poolRow('n2'))])
  check('右栏行可拖动', poolRow('n3').getAttribute('draggable') === 'true')
  check('右栏不做批量勾选（行里没有勾选框，只有「只看未归类」一个开关）', libRegion().querySelectorAll('.wd-org-pool .wd-org-row input').length === 0 && libRegion().querySelectorAll('.wd-org-pool .wd-picker-check input').length === 1 && !!middleEl().querySelector('.wd-board-head input'), { rowCbs: libRegion().querySelectorAll('.wd-org-pool .wd-org-row input').length, toggles: libRegion().querySelectorAll('.wd-org-pool .wd-picker-check input').length })
  check('清单 / 整理改由顶栏四段导航驱动（导航里不再有「清单｜整理」开关）', !findByText(libRegion(), '.wd-seg-btn', '整理') && !findByText(libRegion(), '.wd-seg-btn', '清单'))
  check('没有主题相关的入口', !findByText(libRegion(), '.wd-linkbtn', '管理主题') && !findByText(libRegion(), '.wd-btn', '打主题'))
  const c1 = card('n1')
  check('卡片带标题 / 摘录 / 来源 / 色块', textOf(c1).includes('访谈笔记') && textOf(c1).includes('霍克思是闵福德唯一的老师') && textOf(c1).includes('访谈闵福德') && textOf(c1).includes('p.12') && !!c1.querySelector('.wd-swatch'), textOf(c1))
  check('有用户标题时第二行预览完整正文（最多两行）', textOf(c1.querySelector('.wd-bcard-x')) === '霍克思是闵福德唯一的老师。这句是第二句。', textOf(c1.querySelector('.wd-bcard-x')))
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

/* ── 2) 换章节：中栏换成那一章的全部材料（选中项与写作页共用，design §6） ── */
{
  selectChapter('c2')
  check('点左栏第二章：中栏换成第二章的全部笔记（含同时挂在第一章的）', JSON.stringify(boardCards()) === JSON.stringify(['n2', 'n4']), boardCards())
  check('左栏选中态跟着换', outlineRow('c2').classList.contains('active') && !outlineRow('c1').classList.contains('active'))
  check('整理页与写作页共用同一个选中项（点第二章后写作页也跟着到第二章）', S.ui.selectedChapterId === 'c2' && S.ui.orgPicked === true, { sel: S.ui.selectedChapterId, picked: S.ui.orgPicked })
  check('右栏不变（仍是全部笔记）', poolRows().length === 4)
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

/* ── 9) AI 入口已移除：章节操作只剩打开 / 重命名 ── */
{
  selectChapter('c1')
  const head = middleEl().querySelector('.wd-board-head')
  const more = head.querySelectorAll('.wd-iconbtn').find(b => b.getAttribute('aria-label') === '章节操作')
  fire(more, 'click', { target: more, currentTarget: more })
  const items = doc.body.querySelectorAll('.wd-menu-item').map(textOf)
  check('章节操作菜单不再有「生成核心观点」等 AI 项', items.length === 2 && items.some(x => x.includes('打开')) && items.some(x => x.includes('重命名')), items)
  check('中栏列头不再有 AI 排序 / 生成核心观点按钮', !head.querySelector('.wd-board-ai') && !head.querySelector('.wd-board-insight'))
  doc.body.querySelectorAll('.wd-menu').forEach(m => m.remove())
}

/* ── 11) 顶部「＋ 章节」菜单新建章节；底部不再放新建按钮 ── */
{
  const headAdd = libRegion().querySelector('.wd-org-head .wd-btn')
  check('新建入口收在左栏顶部「＋ 章节」，底部不再有新建按钮', !!headAdd && textOf(headAdd).includes('章节') && !libRegion().querySelector('.wd-org-newrow') && !libRegion().querySelector('.wd-board-addcol'))
  fire(headAdd, 'click', { target: headAdd, currentTarget: headAdd })
  const item = doc.body.querySelectorAll('.wd-menu-item').find(x => textOf(x).includes('在末尾新建一级章'))
  check('顶部章节菜单有「在末尾新建一级章」', !!item, doc.body.querySelectorAll('.wd-menu-item').map(textOf))
  fire(item, 'click', { target: item })
  await sleep(30)
  check('点菜单在大纲末尾新建一章', S.data.outline.length === 3 && S.data.outline[2].title === '新章', S.data.outline.map(c => c.title))
  check('新章节成为共享选中项（整理页与写作页一致）', S.ui.selectedChapterId === S.data.outline[2].id && S.ui.orgPicked === true, { sel: S.ui.selectedChapterId, picked: S.ui.orgPicked })
  // 行为与旧版一致：创建后进入行内改名，取消即可（假 DOM 里 startOutlineRename 可能未挂载，容错）
  rebuild()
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
  check('左栏「未归类」行同步高亮', outlineRow('none').classList.contains('active'))
  check('中栏不受右栏筛选影响', JSON.stringify(boardCards()) === JSON.stringify(['n1', 'n2']), boardCards())
  const row = outlineRow('none')
  fire(row, 'click', { target: row })
  await sleep(20)
  check('点左栏「未归类」行 = 关掉「只看未归类」', S.ui.boardHideUsed === false && poolRows().length === 4, { flag: S.ui.boardHideUsed, ids: poolRows() })
}

/* ── 14) AI 工具条已恢复：相关性排序 / 生成核心观点 ── */
{
  selectChapter('c1')
  const ai = middleEl().querySelector('.wd-board-ai')
  check('参考笔记页资料板有 AI 工具条（AI 相关性排序 / 生成核心观点）', !!ai && textOf(ai).includes('AI 相关性排序') && textOf(ai).includes('生成核心观点'))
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
  check('没有大纲时右栏仍列出全部笔记', poolRows().length === 4, poolRows())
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

/* ── 18) 资料库导航：只留「笔记」+ 次级「引用」；「资料」撤出页签，上传入口收进「更多」 ── */
{
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.noteView = 'list'
  S.ui.libDetail = null
  client.closeMenus()
  rebuild()
  const tabs = libRegion().querySelectorAll('.wd-lib-tab')
  check('资料库页签只剩「笔记」与次级「引用」，不再有「资料」页签', tabs.length === 2 && textOf(tabs[0]).startsWith('笔记') && textOf(tabs[1]).includes('引用') && !tabs.some(t => textOf(t).includes('资料')), tabs.map(textOf))
  check('「引用」是次级入口（带分隔线样式），计数是文献池条数', tabs[1].classList.contains('wd-lib-tab-ref') && textOf(tabs[1]).includes(String(S.data.refs.length)), textOf(tabs[1]))
  check('笔记页保留笔记计数，且不再有「清单｜整理」切换（改由顶栏四段驱动）', textOf(tabs[0]).includes(String(S.data.notes.length)) && !findByText(libRegion(), '.wd-seg-btn', '整理'))

  // 旧的「资料」页上那两个上传按钮不再作为主按钮出现在笔记工具条里
  check('笔记工具条里不再有「上传文件」「导入文件夹」主按钮（收进「更多」）', !findByText(libRegion(), '.wd-left-tools .wd-btn', '上传文件') && !findByText(libRegion(), '.wd-left-tools .wd-btn', '导入文件夹'))

  // 清单工具条：新建笔记 / 导入笔记
  const listTools = libRegion().querySelector('.wd-left-tools')
  const newBtn = findByText(listTools, '.wd-btn', '新建笔记')
  const importBtn = findByText(listTools, '.wd-btn', '导入笔记')
  check('笔记清单工具条有「新建笔记」与「导入笔记」按钮', !!newBtn && !!importBtn && !!findByText(listTools, '.wd-btn', '挑选批注…'), listTools ? textOf(listTools) : '')
  check('「导入笔记」只针对本机文件（Word / Markdown / 文本 / 图片），不是 Zotero', !!importBtn && /本机/.test(importBtn.title || '') && /Word \/ Markdown \/ 文本/.test(importBtn.title || '') && /图片/.test(importBtn.title || '') && !/Zotero/i.test(importBtn.title || ''), importBtn && importBtn.title)
  check('「新建笔记」按钮的提示是从零开始写', !!newBtn && /从零|空白/.test(newBtn.title || ''), newBtn && newBtn.title)
  check('类型筛选里有「图片笔记」', !!Array.from(libRegion().querySelectorAll('select option')).find(o => textOf(o) === '图片笔记'))

  const moreBtn = libRegion().querySelector('.wd-iconbtn[aria-label="更多操作"]')
  fire(moreBtn, 'click', { target: moreBtn })
  const menu = doc.body.querySelector('.wd-menu')
  const labels = menu ? menu.querySelectorAll('.wd-menu-label').map(textOf) : []
  check('「更多」菜单里有上传文件 / 导入文件夹（存档到资料）', ['上传文件…', '导入文件夹…'].every(l => labels.includes(l)) && !labels.includes('从文件挑选笔记…'), labels)
  check('「更多」里保留同步 Zotero 改动与全部导入', labels.includes('同步 Zotero 改动…') && labels.includes('全部导入 Zotero 批注'), labels)
  client.closeMenus()

  // 整理视图右栏工具条同样有「新建笔记」「导入笔记」，并共用同一份「更多」菜单
  S.ui.noteView = 'board'
  S.ui.selectedChapterId = 'c1'
  S.ui.orgPicked = true
  rebuild()
  const boardTools = libRegion().querySelector('.wd-org-pool .wd-left-tools')
  check('整理页右栏工具条也有「新建笔记」与「导入笔记」', !!findByText(boardTools, '.wd-btn', '新建笔记') && !!findByText(boardTools, '.wd-btn', '导入笔记'))
  const moreBoard = libRegion().querySelector('.wd-org-pool .wd-iconbtn[aria-label="更多操作"]')
  fire(moreBoard, 'click', { target: moreBoard })
  const menuBoard = doc.body.querySelector('.wd-menu')
  check('整理页右栏「更多」同样有上传文件入口且不再有「从文件挑选笔记」', !!menuBoard && !!findByText(menuBoard, '.wd-menu-item', '上传文件…') && !findByText(menuBoard, '.wd-menu-item', '从文件挑选笔记…'))
  client.closeMenus()
  // 整理页右栏标题已改为「全部笔记」
  check('整理页右栏标题是「全部笔记」', textOf(libRegion().querySelector('.wd-org-pool .wd-org-head-t')) === '全部笔记' && libRegion().querySelector('.wd-org-pool').getAttribute('aria-label') === '全部笔记')
  S.ui.noteView = 'list'
  rebuild()

  // 切到「引用」
  await client.switchLibTab('refs')
  check('切到「引用」页签', S.ui.libTab === 'refs', S.ui.libTab)
  rebuild()
  check('引用页列出文献池全部条目，提供「同步」，不再显示笔记的清单 / 整理开关', libRegion().querySelectorAll('.wd-listitem').length === S.data.refs.length && !libRegion().querySelector('.wd-lib-viewseg') && !!findByText(libRegion(), '.wd-left-tools .wd-btn', '同步'), libRegion().querySelectorAll('.wd-listitem').length)
  check('引用页只有「引用」高亮，笔记不高亮', libRegion().querySelector('.wd-lib-tab.active').classList.contains('wd-lib-tab-ref'))
  // 文件不再有独立页签：旧的 files 偏好 / 状态一律落回笔记页
  await client.switchLibTab('files')
  check('旧的 files 页签落回笔记页', S.ui.libTab === 'notes', S.ui.libTab)
  rebuild()
  check('落回后显示笔记清单', libRegion().querySelectorAll('.wd-listitem').length === S.data.notes.length, libRegion().querySelectorAll('.wd-listitem').length)
}

/* ── 19) 图片笔记：列表预览 / 徽标 / 类型筛选 ── */
{
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.noteView = 'list'
  S.ui.libDetail = null
  S.ui.noteFilter = ''
  S.ui.noteKindFilter = 'all'
  const imgNote = { id: 'n_img1', title: '扫描的手写提纲', content: '', preview: '', kind: 'image-note', tags: [], source: { kind: 'image-file', fileId: 'f_img1', fileName: '扫描的手写提纲.png' }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
  S.data.notes.push(imgNote)
  rebuild()
  const row = libRegion().querySelector('.wd-listitem[data-note-id="n_img1"]')
  check('图片笔记在清单里显示「图片」徽标与「［图片］」预览', !!row && textOf(row).includes('图片') && textOf(row).includes('［图片］'), row && textOf(row))
  S.ui.noteKindFilter = 'image'
  rebuild()
  check('类型筛选「图片笔记」只留下图片笔记', libRegion().querySelectorAll('.wd-listitem').length === 1 && textOf(libRegion().querySelector('.wd-listitem')).includes('扫描的手写提纲'))
  S.ui.noteKindFilter = 'local'
  rebuild()
  check('「本地笔记」筛选不把图片笔记算进去', !libRegion().querySelector('.wd-listitem[data-note-id="n_img1"]'))
  S.ui.noteKindFilter = 'all'
  S.data.notes = S.data.notes.filter(n => n.id !== 'n_img1')
  rebuild()
}

/* ── 20) 章节挂接必须显式选择：不再隐式回退到「当前章节 / 第一章」 ── */
{
  S.data.outline = JSON.parse(JSON.stringify(outline))
  S.data.notes = JSON.parse(JSON.stringify(notes))
  server.notes = JSON.parse(JSON.stringify(notes))
  server.outline = JSON.parse(JSON.stringify(outline))
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.noteView = 'board'
  S.ui.orgPicked = false
  S.ui.selectedChapterId = 'c1'      // 写作页当前章节停在第一章，但整理页还没显式点选过，不应擅自把它当投放目标
  S.ui.noteFilter = ''
  S.ui.noteKindFilter = 'all'
  S.ui.noteSort = 'updated'
  S.ui.libDetail = null
  rebuild()

  check('整理页没选章节时不默认回退到第一章 / 写作页当前章节', client.orgChapterId() === null, client.orgChapterId())
  check('没选章节时中栏提示「先在左侧选择一个章节」，不显示资料板', !!middleEl() && middleEl().classList.contains('gate') && textOf(middleEl()).includes('先在左侧选择一个章节') && boardCards().length === 0, middleEl() && textOf(middleEl()))
  check('没选章节时右栏行不可拖动，但行尾按钮改成「挂到章节…」菜单', poolRow('n3').getAttribute('draggable') === null && !!poolRow('n3').querySelector('.wd-li-link'))

  // 点右栏行尾 ＋：弹出章节菜单，不直接挂接任何章节
  const menuBtn = poolRow('n3').querySelector('.wd-li-link')
  fire(menuBtn, 'click', { target: menuBtn })
  const chMenu = doc.body.querySelector('.wd-menu')
  const chLabels = chMenu ? chMenu.querySelectorAll('.wd-menu-label').map(textOf) : []
  check('「挂到章节…」菜单列出全部章节（第一章 / 第二章），且还没挂任何章', chLabels.includes('第一章') && chLabels.includes('第二章') && !chapterNode('c1').noteIds.includes('n3') && !chapterNode('c2').noteIds.includes('n3'), { chLabels, c1: chapterNode('c1').noteIds, c2: chapterNode('c2').noteIds })
  const c2Item = chMenu && findByText(chMenu, '.wd-menu-item', '第二章')
  fire(c2Item, 'click', { target: c2Item })
  await sleep(10)
  check('在菜单里明确点「第二章」才挂到第二章，不会顺手挂到写作页当前章节（第一章）', chapterNode('c2').noteIds.includes('n3') && !chapterNode('c1').noteIds.includes('n3'), { c1: chapterNode('c1').noteIds, c2: chapterNode('c2').noteIds })

  // 左栏显式点章节后，中栏才出现该章资料板
  rebuild()
  selectChapter('c1')
  rebuild()
  check('左栏显式点「第一章」后中栏显示资料板、右栏行可拖动', S.ui.selectedChapterId === 'c1' && S.ui.orgPicked === true && !!middleEl() && !middleEl().classList.contains('gate') && poolRow('n3').getAttribute('draggable') === 'true', { mid: S.ui.selectedChapterId, picked: S.ui.orgPicked, cls: middleEl() && middleEl().className })

  // 详情页脚：显示「挂到章节…」菜单（已挂 1 章），不再有含糊的「挂到本章 / 已在本章」
  S.ui.noteView = 'list'
  S.ui.libDetail = { kind: 'note', id: 'n3' }
  rebuild()
  const foot = libRegion().querySelector('.wd-lib-detail-foot')
  const footText = foot ? textOf(foot) : ''
  check('笔记详情页脚改成「挂到章节…」菜单按钮，不再显示含糊的「挂到本章 / 已在本章」', !!foot && !/挂到本章|已在本章/.test(footText) && footText.includes('已挂 1 章'), footText)
  const chBtn = findByText(foot, '.wd-btn', '已挂 1 章')
  fire(chBtn, 'click', { target: chBtn })
  const footMenu = doc.body.querySelector('.wd-menu')
  const items = footMenu ? footMenu.querySelectorAll('.wd-menu-item') : []
  const ch1Item = items.find(x => textOf(x).includes('第一章'))
  const ch2Item2 = items.find(x => textOf(x).includes('第二章'))
  check('页脚章节菜单：第二章已勾选，第一章未勾选', !!ch1Item && !!ch2Item2 && ch2Item2.classList.contains('checked') && !ch1Item.classList.contains('checked'), items.map(x => ({ t: textOf(x), c: x.className })))
  fire(ch1Item, 'click', { target: ch1Item })
  await sleep(10)
  check('在页脚菜单点「第一章」后 n3 挂到两章（仍保留第二章）', chapterNode('c1').noteIds.includes('n3') && chapterNode('c2').noteIds.includes('n3'), { c1: chapterNode('c1').noteIds, c2: chapterNode('c2').noteIds })
  S.ui.libDetail = null

  // 清单行尾 ＋ 同样是章节菜单，不会直接挂到写作页当前章节
  S.ui.libTab = 'notes'
  S.ui.noteView = 'list'
  S.data.outline = JSON.parse(JSON.stringify(outline))
  S.data.notes = JSON.parse(JSON.stringify(notes))
  rebuild()
  const listBtn = libRegion().querySelector('.wd-listitem[data-note-id="n3"] .wd-li-link')
  fire(listBtn, 'click', { target: listBtn })
  const listMenu = doc.body.querySelector('.wd-menu')
  check('清单行尾 ＋ 打开章节菜单，且在选章节前不改动任何章节关联', !!listMenu && listMenu.querySelectorAll('.wd-menu-item').length === 2 && !chapterNode('c1').noteIds.includes('n3') && !chapterNode('c2').noteIds.includes('n3'), chapterNode('c1').noteIds)
  const c1Item = findByText(listMenu, '.wd-menu-item', '第一章')
  fire(c1Item, 'click', { target: c1Item })
  await sleep(10)
  check('清单菜单里明确选「第一章」才挂到第一章（仅此一章）', chapterNode('c1').noteIds.includes('n3') && !chapterNode('c2').noteIds.includes('n3'), { c1: chapterNode('c1').noteIds, c2: chapterNode('c2').noteIds })

  check('「导入文档」来源的笔记在清单里带徽标、来源提示写入本地文件名', (() => {
    S.data.notes.push({ id: 'n_doc1', title: '副词从句讲义', content: '# 一、引言', kind: 'markdown', tags: [], source: { kind: 'local-file', fileId: 'f_doc1', fileName: '副词从句讲义.docx', fileKind: 'docx' }, updatedAt: '2026-12-18T12:00:00Z' })
    rebuild()
    const row = libRegion().querySelector('.wd-listitem[data-note-id="n_doc1"]')
    return !!row && textOf(row).includes('导入文档') && textOf(row).includes('副词从句讲义')
  })())
  S.data.notes = S.data.notes.filter(n => n.id !== 'n_doc1')
}

/* ── 21) 新建笔记不自动挂到任何章节；图片笔记可直接进编辑态改标题与说明 ── */
{
  S.data.outline = JSON.parse(JSON.stringify(outline))
  S.data.notes = JSON.parse(JSON.stringify(notes))
  server.notes = JSON.parse(JSON.stringify(notes))
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.noteView = 'list'
  S.ui.selectedChapterId = 'c1'
  S.ui.orgPicked = false
  S.ui.noteFilter = ''
  S.ui.noteKindFilter = 'all'
  S.ui.libDetail = null
  rebuild()
  const newBtn = findByText(libRegion(), '.wd-left-tools .wd-btn', '新建笔记')
  fire(newBtn, 'click', { target: newBtn })
  await sleep(20)
  rebuild()
  const titleInput = libRegion().querySelector('[data-focus-key="lib-detail-title"]')
  check('点「新建笔记」打开空白笔记编辑区', !!titleInput && !!libRegion().querySelector('[data-focus-key="lib-detail-content"]'), !!titleInput)
  titleInput.value = '新建的测试笔记'
  fire(titleInput, 'input', { target: titleInput })
  const contentArea = libRegion().querySelector('[data-focus-key="lib-detail-content"]')
  contentArea.value = '这是一条新建笔记的正文。'
  fire(contentArea, 'input', { target: contentArea })
  const createBtn = findByText(libRegion().querySelector('.wd-lib-detail-foot'), '.wd-btn', '创建笔记')
  fire(createBtn, 'click', { target: createBtn })
  await sleep(30)
  const created = S.data.notes.find(n => n.title === '新建的测试笔记')
  check('新建笔记已创建成功', !!created, S.data.notes.map(n => n.title))
  check('新建笔记没有自动挂到引言 / 任何章节', !!created && !S.data.outline.some(c => (c.noteIds || []).includes(created.id)), S.data.outline.map(c => ({ t: c.title, ids: c.noteIds })))

  // 图片笔记带 edit 选项打开：直接进编辑态，标题 / 说明可改
  const imgNote = { id: 'n_img_edit', title: 'IMG_1234', content: '', kind: 'image-note', tags: [], source: { kind: 'image-file', fileId: 'f_img_edit', fileName: 'IMG_1234.png' }, updatedAt: '2026-12-18T12:00:00Z' }
  S.data.notes.push(imgNote)
  await client.openLibDetail('note', 'n_img_edit', { edit: true })
  rebuild()
  const detail = libRegion().querySelector('.wd-lib-detail')
  const imgTitle = libRegion().querySelector('[data-focus-key="lib-detail-title"]')
  const imgDesc = libRegion().querySelector('[data-focus-key="lib-detail-content"]')
  check('图片笔记可带着编辑态打开，标题与说明输入框都在', !!detail && detail.getAttribute('data-mode') === 'edit' && !!imgTitle && imgTitle.value === 'IMG_1234' && !!imgDesc, detail && { mode: detail.getAttribute('data-mode'), title: imgTitle && imgTitle.value })
  check('图片笔记编辑区显示图片预览与「说明（Markdown，可留空）」标签', !!detail.querySelector('.wd-note-image-edit') && textOf(detail).includes('说明（Markdown，可留空）'), detail && textOf(detail).slice(0, 200))
  S.ui.libDetail = null
}

/* ── 22) 左栏是三级树：派生编号、折叠、层级计数、按层级新建（设计稿 §5 / §8.1） ── */
{
  const node = (id, title, noteIds = [], children = []) => ({ id, title, requirement: '', targetWords: 0, draft: '', noteIds, fileIds: [], refKeys: [], storyboard: [], children })
  S.data.outline = [
    node('c1', '第一章', ['n1'], [node('c11', '研究背景', ['n2'], [node('c111', '', [])])]),
    node('c2', '第二章', []),
  ]
  S.data.notes = JSON.parse(JSON.stringify(notes))
  server.notes = JSON.parse(JSON.stringify(notes))
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.noteView = 'board'
  S.ui.libDetail = null
  S.ui.selectedChapterId = 'c1'
  S.ui.orgPicked = true
  S.ui.boardHideUsed = false
  S.ui.collapsed = {}
  rebuild()
  const rows = libRegion().querySelectorAll('.wd-org-ch')
  check('左栏按树顺序列出三级 + 未归类', rows.map(r => r.getAttribute('data-chapter-id')).join(',') === 'c1,c11,c111,c2,none', rows.map(r => r.getAttribute('data-chapter-id')))
  check('行内显示派生编号（1.1 / 1.1.1）', textOf(outlineRow('c11')).includes('1.1') && textOf(outlineRow('c111')).includes('1.1.1'), [textOf(outlineRow('c11')), textOf(outlineRow('c111'))])
  check('空标题按层级显示占位名', textOf(outlineRow('c111')).includes('未命名小节'), textOf(outlineRow('c111')))
  check('大纲页左栏行不显示字数 / 笔记数，头部也不堆计数', (() => {
    const head = textOf(libRegion().querySelector('.wd-org-outline .wd-org-head'))
    const row = outlineRow('c11')
    return !head.includes('章 ·') && !head.includes('字') && !textOf(row).includes('笔记') && !row.querySelector('.wd-node-words') && !row.querySelector('.wd-node-meta')
  })(), { head: textOf(libRegion().querySelector('.wd-org-outline .wd-org-head')), row: textOf(outlineRow('c11')) })
  check('每一行仍是投放目标（可拖入）', !!outlineRow('c11') && outlineRow('c11').getAttribute('data-chapter-id') === 'c11')

  // 折叠 / 展开（与写作页大纲栏共用 S.ui.collapsed）
  const caret = outlineRow('c11').querySelector('.wd-node-caret')
  fire(caret, 'click', { target: caret })
  rebuild()
  check('折叠后子节点不再显示', !outlineRow('c111') && !!outlineRow('c11'), libRegion().querySelectorAll('.wd-org-ch').map(r => r.getAttribute('data-chapter-id')))
  const caret2 = outlineRow('c11').querySelector('.wd-node-caret')
  fire(caret2, 'click', { target: caret2 })
  rebuild()
  check('再点一次展开', !!outlineRow('c111'))

  // 顶部「＋ 章节」菜单按当前选中节点给出新建同级 / 新建子级；第三级禁用子级
  selectChapter('c11')
  rebuild()
  let headAdd = libRegion().querySelector('.wd-org-head .wd-btn')
  fire(headAdd, 'click', { target: headAdd, currentTarget: headAdd })
  let items = doc.body.querySelectorAll('.wd-menu-item').map(textOf)
  let childItem = doc.body.querySelectorAll('.wd-menu-item').find(x => textOf(x).includes('新建子章节'))
  check('顶部章节菜单有「新建同级节」「新建子章节」', items.some(x => x.includes('新建同级节')) && !!childItem && !childItem.disabled, items)
  doc.body.querySelectorAll('.wd-menu').forEach(m => m.remove())
  selectChapter('c111')
  rebuild()
  headAdd = libRegion().querySelector('.wd-org-head .wd-btn')
  fire(headAdd, 'click', { target: headAdd, currentTarget: headAdd })
  childItem = doc.body.querySelectorAll('.wd-menu-item').find(x => textOf(x).includes('新建子章节'))
  check('第三级在顶部菜单里禁用「新建子章节」并说明原因', !!childItem && childItem.disabled === true && textOf(childItem).includes('第三级'), childItem && { t: textOf(childItem), d: childItem.disabled })
  const sibItem = doc.body.querySelectorAll('.wd-menu-item').find(x => textOf(x).includes('新建同级小节'))
  fire(sibItem, 'click', { target: sibItem })
  await sleep(20)
  const kids = S.data.outline[0].children[0].children
  check('菜单「新建同级小节」在选中节点后新建同级（标题按层级）', kids.length === 2 && kids[1].title === '新小节' && S.ui.selectedChapterId === kids[1].id, { kids: kids.map(c => c.title), sel: S.ui.selectedChapterId })
  rebuild()
  check('新建的节点出现在左栏并带编号', !!outlineRow(kids[1].id) && textOf(outlineRow(kids[1].id)).includes('1.1.2'), textOf(outlineRow(kids[1].id) || { textContent: '' }))
  check('底部没有新建 / 排序按钮，只留提示行', !libRegion().querySelector('.wd-org-newrow') && !libRegion().querySelector('.wd-board-addcol') && !!libRegion().querySelector('.wd-outline-foot'))

  // 还原，避免影响后续（这里是最后一节，仍保持干净）
  S.data.outline = JSON.parse(JSON.stringify(outline))
  S.ui.selectedChapterId = 'c1'
  S.ui.orgPicked = true
  S.ui.collapsed = {}
  rebuild()
}

/* ── 23) 写作页右栏：继承自上级的材料只读（设计稿 §8.2） ── */
{
  const node = (id, title, noteIds = [], children = [], requirement = '') => ({ id, title, requirement, targetWords: 0, draft: '', noteIds, fileIds: [], refKeys: [], storyboard: [], children })
  S.data.outline = [node('c1', '第一章', ['n1'], [node('c11', '研究背景', ['n2'])], '交代背景')]
  S.data.notes = JSON.parse(JSON.stringify(notes))
  S.ui.mode = 'write'
  S.ui.selectedChapterId = 'c11'
  S.transient.matQuery = ''
  const groups = client.buildMaterialsBody().filter(Boolean)
  const inhGroup = groups.find(g => textOf(g).includes('继承自上级'))
  check('材料面板出现「继承自上级」分组', !!inhGroup, groups.map(g => textOf(g).slice(0, 20)))
  check('继承分组列出上级笔记并标「来自 1 第一章」', !!inhGroup && textOf(inhGroup).includes('访谈笔记') && textOf(inhGroup).includes('来自 1 第一章'), inhGroup && textOf(inhGroup))
  check('继承项只读：没有「解除关联」按钮', !!inhGroup && inhGroup.querySelectorAll('.wd-mat-rowacts .wd-danger').length === 0, inhGroup && inhGroup.querySelectorAll('.wd-mat-rowacts .wd-danger').length)
  check('本节自己的笔记在「笔记」组、不在继承组', !!inhGroup && !textOf(inhGroup).includes('方法笔记') && groups.some(g => textOf(g).includes('方法笔记')), inhGroup && textOf(inhGroup))
  const own = client.inheritedMaterials(S.data.outline[0].children[0])
  check('inheritedMaterials：只给上级挂的、自身已挂的不重复', own.length === 1 && own[0].it.id === 'n1' && own[0].from === '1 第一章', own.map(x => [x.it.id, x.from]))
  S.ui.selectedChapterId = 'c1'
  const topGroups = client.buildMaterialsBody().filter(Boolean)
  check('顶层章节没有继承分组', !topGroups.some(g => textOf(g).includes('继承自上级')), topGroups.map(g => textOf(g).slice(0, 20)))

  // 还原
  S.data.outline = JSON.parse(JSON.stringify(outline))
  S.ui.mode = 'library'
  S.ui.selectedChapterId = 'c1'
  S.ui.orgPicked = true
  rebuild()
}

/* ── 24) 写作页右栏「本节资料板」：与整理页中栏共用卡片（设计稿 §6） ── */
{
  const node = (id, title, noteIds = [], children = []) => ({ id, title, requirement: '', targetWords: 0, draft: '', noteIds, fileIds: [], refKeys: [], storyboard: [], children })
  S.data.outline = [node('c1', '第一章', ['n1', 'n2'], [node('c11', '研究背景', ['n4'])])]
  S.data.notes = JSON.parse(JSON.stringify(notes))
  server.notes = JSON.parse(JSON.stringify(notes))
  server.outline = JSON.parse(JSON.stringify(S.data.outline))
  server.project.noteOrder = {}
  S.data.project = JSON.parse(JSON.stringify(server.project))
  S.ui.mode = 'write'
  S.ui.selectedChapterId = 'c1'
  S.transient.matQuery = ''
  // 让 refreshRegion('materials') 有宿主可重绘；clientWidth 置 0 让宽度预算直接返回（不触发整树 render）
  const matRegion = new El('div')
  matRegion.setAttribute('data-region', 'materials')
  host.appendChild(matRegion)
  const prevW = host.clientWidth
  host.clientWidth = 0

  const body = client.buildMaterialsBody().filter(Boolean)
  const board = body.find(g => g.classList.contains('wd-mat-board'))
  const cards = board ? board.querySelectorAll('.wd-bcard') : []
  check('写作页笔记组渲染成资料板卡片（与整理页同一组件）', cards.length === 2 && cards.map(c => c.getAttribute('data-note-id')).join(',') === 'n1,n2', cards.map(c => c.getAttribute('data-note-id')))
  check('写作页卡片不显示批量勾选框', cards.length === 2 && cards.every(c => c.querySelectorAll('input[type=checkbox]').length === 0))
  check('卡片带 上移 / 下移 / 移到… / 插入摘录 / 解除关联 五个动作', cards.length === 2 && cards.every(c => c.querySelectorAll('.wd-bcard-acts .wd-iconbtn').length === 5), cards.map(c => c.querySelectorAll('.wd-bcard-acts .wd-iconbtn').length))
  check('写作页右栏不再有 AI 排序按钮', !!board && !board.querySelector('.wd-board-ai'))

  // 调序：点第一张卡片的「下移」→ 写 noteOrder[节点 id]（与整理页同一套顺序）
  const down = cards[0].querySelectorAll('.wd-bcard-acts .wd-iconbtn')[1]
  fire(down, 'click', { target: down })
  await sleep(40)
  check('写作页调序写 noteOrder[节点 id]', JSON.stringify((server.project.noteOrder || {}).c1) === JSON.stringify(['n2', 'n1']), server.project.noteOrder)
  const after = matRegion.querySelectorAll('.wd-bcard').map(c => c.getAttribute('data-note-id'))
  check('调序后右栏就地重绘（分区重绘，不整树重建）', after.join(',') === 'n2,n1', after)

  // 拖出卡片：带「插入正文」的载荷（拖到正文插摘录）
  const setDataCalls = []
  const card2 = matRegion.querySelectorAll('.wd-bcard')[0]
  fire(card2, 'dragstart', { target: card2, dataTransfer: { effectAllowed: '', types: [], setData(k, v) { setDataCalls.push([k, String(v)]) } } })
  check('拖出卡片带材料载荷（拖到正文 = 插入纯文字，不带 > / 【摘录】格式符号）', setDataCalls.some(([k]) => k === 'application/x-wd-material') && setDataCalls.some(([k, v]) => k === 'text/plain' && v.includes('语料库方法可以量化风格。') && !v.includes('【摘录') && !/^>\s?/m.test(v)), setDataCalls)

  // 还原
  host.removeChild(matRegion)
  host.clientWidth = prevW
  S.data.outline = JSON.parse(JSON.stringify(outline))
  S.data.notes = JSON.parse(JSON.stringify(notes))
  server.notes = JSON.parse(JSON.stringify(notes))
  server.outline = JSON.parse(JSON.stringify(outline))
  server.project.noteOrder = {}
  S.data.project = JSON.parse(JSON.stringify(server.project))
  S.ui.mode = 'library'
  S.ui.selectedChapterId = 'c1'
  S.ui.orgPicked = true
  S.transient.noteSel.clear()
  rebuild()
}

/* ── 25) 主旨 / 核心观点界面已移除，内容规划只留空白编辑区 ── */
{
  const node = (id, title, noteIds = [], children = []) => ({ id, title, requirement: '', plan: '', targetWords: 0, draft: '', noteIds, fileIds: [], refKeys: [], storyboard: [], children })
  S.data.outline = [
    node('c1', '第一章', ['n1', 'n2'], [node('c11', '研究背景', ['n3'])]),
    node('c2', '第二章', []),
  ]
  S.ui.mode = 'library'
  S.ui.libTab = 'notes'
  S.ui.selectedChapterId = 'c1'
  S.ui.orgPicked = true
  S.ui.collapsed = {}
  S.ui.orgTab = 'plan'
  rebuild()
  check('内容规划视图渲染「本章设定」（写作要求 / 目标字数 / 主旨）与「核心观点」卡片', !!libRegion().querySelector('.wd-set-card') && !!libRegion().querySelector('.wd-claims-card') && !!libRegion().querySelector('.wd-set-requirement') && !!libRegion().querySelector('.wd-set-target') && !!libRegion().querySelector('.wd-set-gist'))
  const pa = libRegion().querySelector('.wd-plan-area')
  check('内容规划仍保留自由书写编辑框', !!pa && pa.tagName === 'TEXTAREA')
  S.ui.orgTab = 'notes'
  rebuild()
  check('参考笔记视图有 AI 工具条（排序 / 核心观点）', !!libRegion().querySelector('.wd-board-ai') && textOf(libRegion().querySelector('.wd-board-ai')).includes('生成核心观点'))
  S.ui.orgTab = 'plan'
  rebuild()
}

{
  // 中栏视图切换：内容规划（自由书写、只作参考） / 参考笔记（笔记整理）
  S.ui.orgTab = 'notes'
  rebuild()
  check('参考笔记视图显示笔记卡片、不显示内容规划输入框', !!libRegion().querySelector('.wd-board-cards') && !libRegion().querySelector('.wd-plan-area'))
  const tabEls = libRegion().querySelectorAll('.wd-org-tab')
  check('中栏有「内容规划 / 参考笔记」两个切换按钮', tabEls.length === 2 && textOf(tabEls[0]).includes('内容规划') && textOf(tabEls[1]).includes('参考笔记'), tabEls.map(textOf))
  S.ui.orgTab = 'plan'
  rebuild()
  const planArea = libRegion().querySelector('.wd-plan-area')
  check('内容规划视图渲染空白编辑框（默认空）', !!planArea && planArea.value === '' && !libRegion().querySelector('.wd-board-cards'))
  check('内容规划视图只有空白规划卡片（无简报 / 主旨）', !libRegion().querySelector('.wd-org-brief') && !libRegion().querySelector('.wd-gist-area') && !libRegion().querySelector('.wd-claims-wrap'))
  const draftBefore = chapterNode('c1').draft
  planArea.value = '先写合译现象，再引出研究空白。'
  fire(planArea, 'input', { target: planArea })
  await sleep(30)
  check('内容规划写入 node.plan，且不改动草稿', chapterNode('c1').plan === '先写合译现象，再引出研究空白。' && chapterNode('c1').draft === draftBefore, chapterNode('c1'))
  rebuild()
  const planArea2 = libRegion().querySelector('.wd-plan-area')
  check('切回后内容规划仍保留已写内容', planArea2 && planArea2.value === '先写合译现象，再引出研究空白。', planArea2 && planArea2.value)
  S.ui.orgTab = 'notes'
  rebuild()
}

client.closeAllModals()
console.log(fails ? `\n${fails} / ${total} 项失败` : `\nboard ok（${total} 项）`)
process.exit(fails ? 1 : 0)
