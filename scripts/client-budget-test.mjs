// 回归测试（纯 Node，无需浏览器）：写作模式的宽度预算（纸面优先的自动让位）。
//
// 背景：纸面（正文）是唯一弹性列。空间不够时按「损失最小」的顺序自动让位：
//   ① 临时压窄两侧栏（材料栏 → 大纲栏，只压到自动下限，不写偏好）
//   ② 段落板降级为正文上方的段落条
//   ③ 收材料栏
//   ④ 收大纲栏
// 有正文的章节纸面 ≥ 480；还没写正文的规划态（段落板是卡片形态）以段落板为主，纸面下限降到 320。
// 这里直接调用真实的 solveWidthBudget / applyWidthBudget，覆盖常见窗口宽度下的结果与自动恢复。
//
// 运行：node scripts/client-budget-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sharedSources } from './shared-source.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'src/client')
const parts = fs.readdirSync(dir).filter(n => /^\d.*\.js$/.test(n)).sort().map(n => fs.readFileSync(path.join(dir, n), 'utf8').trimEnd() + '\n')
const body = [...sharedSources(root), ...parts].join('\n')

/* ── 最小假 DOM（只要 applyWidthBudget 用得到的那点） ── */
class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase()
    this.nodeType = 1
    this.children = []
    this.parentElement = null
    this.attributes = {}
    this.style = {}
    this._listeners = {}
    this.className = ''
    this.clientWidth = 1400
    this.scrollTop = 0
    this.scrollLeft = 0
    this.classList = {
      add: (...c) => { this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), ...c])].join(' ') },
      remove: (...c) => { this.className = this.className.split(/\s+/).filter(x => x && !c.includes(x)).join(' ') },
      contains: x => this.className.split(/\s+/).includes(x),
      toggle() { return false },
    }
    this.dataset = new Proxy({}, { set: (t, k, v) => { t[k] = v; return true }, get: (t, k) => t[k] })
  }
  setAttribute(k, v) { this.attributes[k] = String(v) }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null }
  removeAttribute(k) { delete this.attributes[k] }
  hasAttribute(k) { return k in this.attributes }
  appendChild(c) { c.parentElement = this; this.children.push(c); return c }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c }
  remove() {}
  addEventListener() {}
  removeEventListener() {}
  contains() { return false }
  querySelector() { return null }
  querySelectorAll() { return [] }
  get textContent() { return '' }
  set textContent(_v) {}
  get innerHTML() { return '' }
  set innerHTML(_v) {}
}

const doc = {
  baseURI: 'http://localhost/', body: new El('body'), head: new El('head'), documentElement: new El('html'), activeElement: null,
  createElement: t => new El(t), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, removeEventListener() {}, contains: () => true,
}
const win = { innerWidth: 1440, innerHeight: 900, addEventListener() {}, removeEventListener() {}, matchMedia: null, getComputedStyle: () => ({ color: 'rgb(0,0,0)' }), location: { href: 'http://localhost/' } }
const store = new Map()
const localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }
const fakeFetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }), text: async () => '{}' })

const factorySrc = `
  const module = { exports: {} }
  const exports = module.exports
  const React = { createElement: () => ({}), useRef: () => ({ current: null }), useEffect: () => {} }
  const inject = ['slots']
  ${body}
  return {
    S, h,
    solveWidthBudget, applyWidthBudget, resetPaneBudget, paneWidthPx, paperFloor, sbBudgetWidth,
    setRoot(el) { rootEl = el },
    get paneFit() { return paneFit },
    get sbBarFit() { return sbBarFit },
    get budgetAuto() { return budgetAuto },
  }
`
const client = new Function('require', 'window', 'document', 'localStorage', 'fetch', 'console', factorySrc)(
  () => ({ createElement: () => ({}), useRef: () => ({ current: null }), useEffect: () => {} }),
  win, doc, localStorage, fakeFetch, console,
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

/* ── 数据：一章有正文（rail 144），一章空白（cards 268） ── */
const chWritten = { id: 'c1', title: '一、引言', draft: '这是已经写好的正文。', storyboard: [] }
const chEmpty = { id: 'c2', title: '二、方法', draft: '', storyboard: [] }
S.data.project = { id: 'p1', name: '冒烟项目' }
S.data.outline = [chWritten, chEmpty]
S.ui.mode = 'write'
S.ui.focusMode = false
S.ui.leftOpen = true
S.ui.rightOpen = true
S.ui.outlineWidth = 260
S.ui.rightWidth = 320
S.ui.selectedChapterId = 'c1'
S.transient.sbPaneOpen = true
S.transient.sbForm = ''

const hostEl = new El('div')
hostEl.clientWidth = 1155
client.setRoot(hostEl)
client.resetPaneBudget()

/** 在给定宽度下判一次预算，返回这一屏的布局。 */
function at(W, chapterId = 'c1') {
  hostEl.clientWidth = W
  S.ui.selectedChapterId = chapterId
  S.transient.sbForm = ''
  S.ui.leftOpen = true
  S.ui.rightOpen = true
  client.resetPaneBudget()
  const changed = client.applyWidthBudget()
  const paper = W - (S.ui.leftOpen ? client.paneWidthPx('left') : 0) - (S.ui.rightOpen ? client.paneWidthPx('right') : 0) - client.sbBudgetWidth() - 28
  return { changed, paper, left: S.ui.leftOpen, right: S.ui.rightOpen, lw: client.paneWidthPx('left'), rw: client.paneWidthPx('right'), sbBar: client.sbBarFit, leftOpen: client.budgetAuto.left, rightAuto: client.budgetAuto.right }
}

/* ── 1) 宽屏：什么都不动 ── */
{
  const r = at(1400)
  check('1400：三栏全开、不压缩、不降级', r.left && r.right && r.lw === 260 && r.rw === 320 && !r.sbBar, r)
  check('1400：纸面 = W − 大纲 − 材料 − 段落轨 − 28', r.paper === 1400 - 260 - 320 - 144 - 28, r.paper)
  check('1400：纸面 ≥ 480', r.paper >= 480, r.paper)
}

/* ── 2) 常见的 1440 窗口 + 宿主侧栏（插件区 1155 / 1129）：只压窄，不掉任何一栏 ── */
{
  const r = at(1155)
  check('1155：三栏全开、段落轨保留', r.left && r.right && !r.sbBar, r)
  check('1155：先压材料栏（320 → 243），大纲栏不动', r.lw === 260 && r.rw === 243, r)
  check('1155：纸面 ≥ 480', r.paper >= 480, r.paper)
  check('1155：压缩不写偏好（S.ui 宽度不变）', S.ui.outlineWidth === 260 && S.ui.rightWidth === 320, [S.ui.outlineWidth, S.ui.rightWidth])
  check('1155：auto 让位不标记为「自动收起」', !r.leftOpen && !r.rightAuto, [r.leftOpen, r.rightAuto])
}
{
  const r = at(1129)
  check('1129：三栏全开、段落轨保留', r.left && r.right && !r.sbBar, r)
  check('1129：两侧栏都压窄（右到下限 230，左 247）', r.rw === 230 && r.lw === 247, r)
  check('1129：纸面 ≥ 480', r.paper >= 480, r.paper)
}

/* ── 3) 再窄：段落板降级为段落条，两侧栏松回偏好宽度 ── */
{
  const r = at(1050)
  check('1050：两侧栏仍开、段落板降级段落条', r.left && r.right && r.sbBar, r)
  check('1050：段落条模式下材料栏只压到刚好放得下（不压到下限）', r.lw === 260 && r.rw === 282, r)
  check('1050：纸面 ≥ 480', r.paper >= 480, r.paper)
  check('1050：rootEl 写了 data-sb-bar', hostEl.getAttribute('data-sb-bar') === '1', hostEl.getAttribute('data-sb-bar'))
}

/* ── 4) 更窄：收材料栏 ── */
{
  const r = at(900)
  check('900：收材料栏、大纲栏保留', !r.right && r.left && r.sbBar, r)
  check('900：纸面 ≥ 480', r.paper >= 480, r.paper)
  check('900：记为自动收起（宽度回来时要恢复）', r.rightAuto === true, r)
}

/* ── 5) 很窄：两侧栏都收 ── */
{
  const r = at(700)
  check('700：两侧栏都收', !r.left && !r.right, r)
  check('700：纸面 ≥ 480', r.paper >= 480, r.paper)
}

/* ── 6) 规划态（本章还没正文，段落板是卡片形态 268）：纸面让位到 320，卡片不降级 ── */
{
  const r = at(1129, 'c2')
  check('1129·规划态：三栏全开、卡片形态保留（不降级）', r.left && r.right && !r.sbBar, r)
  check('1129·规划态：纸面 ≥ 320', r.paper >= 320, r.paper)
  check('1129·规划态：只压材料栏（260 / 253）', r.lw === 260 && r.rw === 253, r)
}
{
  const r = at(900, 'c2')
  check('900·规划态：压到下限也不够 320 → 段落板降级段落条、两侧栏保留', r.left && r.right && r.sbBar, r)
  check('900·规划态：降级后材料栏只压到刚好放得下（260 / 292）', r.lw === 260 && r.rw === 292, r)
  check('900·规划态：纸面 ≥ 320', r.paper >= 320, r.paper)
}

/* ── 7) 自动恢复：宽度回来之后，压窄 / 段落条 / 自动收起的栏都回到偏好 ── */
{
  hostEl.clientWidth = 700
  S.ui.selectedChapterId = 'c1'
  S.transient.sbForm = ''
  S.ui.leftOpen = true
  S.ui.rightOpen = true
  client.resetPaneBudget()
  client.applyWidthBudget()
  check('700 先收掉了两侧栏', !S.ui.leftOpen && !S.ui.rightOpen && client.budgetAuto.left && client.budgetAuto.right)
  hostEl.clientWidth = 1400
  const changed = client.applyWidthBudget()
  check('回到 1400：自动收起的栏恢复', changed && S.ui.leftOpen && S.ui.rightOpen, { changed, l: S.ui.leftOpen, r: S.ui.rightOpen })
  check('回到 1400：压缩归零、段落条归位', client.paneFit.left === 0 && client.paneFit.right === 0 && !client.sbBarFit && hostEl.getAttribute('data-sb-bar') === null, [client.paneFit, client.sbBarFit])
  check('回到 1400：宽度回到偏好（260 / 320）', client.paneWidthPx('left') === 260 && client.paneWidthPx('right') === 320)
}

/* ── 8) 手动关掉的栏不会被自动打开；手动开的栏在几何不变时不被收走 ── */
{
  client.resetPaneBudget()
  hostEl.clientWidth = 1400
  S.ui.leftOpen = false      // 用户自己关了大纲
  S.ui.rightOpen = true
  client.resetPaneBudget()
  client.applyWidthBudget()
  check('1400：用户关掉的大纲不会被预算打开', S.ui.leftOpen === false && S.ui.rightOpen === true)
  hostEl.clientWidth = 900
  S.ui.leftOpen = true       // 用户在窄宽度下手动打开
  S.ui.rightOpen = true
  client.resetPaneBudget()
  client.applyWidthBudget()
  check('几何变化后 900：放不下时仍然自动收材料（手动决定不写进偏好，几何变了重新判定）', S.ui.rightOpen === false || client.paneWidthPx('right') < 320)
}

/* ── 9) 段落板收起时不计宽：900 宽能留下大纲 ── */
{
  S.transient.sbPaneOpen = false
  const r = at(900)
  check('900·段落板收起：大纲保留、只收材料', r.left && !r.right && !r.sbBar, r)
  check('900·段落板收起：纸面 ≥ 480', r.paper >= 480, r.paper)
  S.transient.sbPaneOpen = true
}

/* ── 10) 规划态下限只对卡片形态成立：同样空章，手动切到段落轨 → 回到 480 底线 ── */
{
  S.transient.sbPaneOpen = true
  S.ui.selectedChapterId = 'c2'
  S.transient.sbForm = 'rail'
  S.ui.leftOpen = true
  S.ui.rightOpen = true
  hostEl.clientWidth = 1129
  client.resetPaneBudget()
  client.applyWidthBudget()
  const paper = 1129 - client.paneWidthPx('left') - client.paneWidthPx('right') - client.sbBudgetWidth() - 28
  check('1129·空章手动切段落轨：纸面回到 ≥ 480 底线', paper >= 480, { paper, lw: client.paneWidthPx('left'), rw: client.paneWidthPx('right') })
  S.transient.sbForm = ''
}

console.log(`\n${total - fails}/${total} 通过`)
if (fails) { console.error(`\n${fails} 项失败`); process.exit(1) }