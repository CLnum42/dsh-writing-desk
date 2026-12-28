// 回归测试（纯 Node，无需浏览器）：写作模式的宽度预算（纸面优先的自动让位）。
//
// 体验审查第一批 2.2 起：预算按「正文能拿到多宽的行」求解，而不是只算纸面列宽——
//   - 正文行宽下限恒为 480（16px 正文约 30 字/行）；纸面列宽下限 = 480 + 2×纸面内边距（--wd-paper-px）+ 滚动区内边距（28）。
//   - 纸面内边距与 CSS 的三档同源：常规 56、data-narrow=1（≤940）28、data-narrow=2（≤760）18。
//   - 收起的侧栏不再渲染竖轨、不占宽度，预算不再为收起栏留 30px。
//   - 空间不够时按「损失最小」的顺序让位：
//       ① 临时压窄两侧栏（先材料栏再大纲栏，只压到自动下限 fit，不写偏好）
//       ② 收材料栏（不占宽度）
//       ③ 收大纲栏（不占宽度）
// 这里直接调用真实的 solveWidthBudget / applyWidthBudget，覆盖常见窗口宽度与自动恢复。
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
    solveWidthBudget, applyWidthBudget, resetPaneBudget, paneWidthPx, paperFloor, paperDragFloor, sbBudgetWidth, paperPadPx, scrollPadPx, shellChromeX,
    paneDragMax, paneDragOtherFit, finishPaneDragLayout, notePaneToggled, clearPaneManual, paneDefaultWidth,
    assistantStudioDragMax, assistantStudioColWidth, clearAssistantStudioFit,
    setRoot(el) { rootEl = el },
    get paneFit() { return S.transient.paneFit },
    get budgetAuto() { return S.transient.budgetAuto },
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

const RAIL = 0         // 收起的侧栏不再留竖轨，不占宽度
const SCROLL_PAD = 28  // .wd-paper-scroll 左右内边距
const padOf = W => (W < 760 ? 18 : W < 940 ? 28 : 56)
const FLOOR = W => 480 + 2 * padOf(W) + SCROLL_PAD // 纸面列宽下限 = 行宽 480 + 两侧纸面内边距 + 滚动区内边距
const SHELL = (W, left, right) => { // 卡片外壳横向占用：画布左右留白 + 栏间距（与 01d / 19i 同源）
  const narrow = W < 940
  const pad = narrow ? 8 : 12
  const gap = narrow ? 8 : 10
  return 2 * pad + ((left ? 2 : 0) + (right ? 2 : 0)) * gap
}

const ch1 = { id: 'c1', title: '一、引言', draft: '这是已经写好的正文。\n\n第二段。', storyboard: [] }
const ch2 = { id: 'c2', title: '二、方法', draft: '', storyboard: [] }
S.data.project = { id: 'p1', name: '冒烟项目' }
S.data.outline = [ch1, ch2]
S.ui.mode = 'write'
S.ui.focusMode = false
S.ui.leftOpen = true
S.ui.rightOpen = true
S.ui.outlineWidth = 260
S.ui.rightWidth = 320
S.ui.selectedChapterId = 'c1'

const hostEl = new El('div')
hostEl.clientWidth = 1155
client.setRoot(hostEl)
client.resetPaneBudget()

/** 在给定宽度下判一次预算。paper = 纸面列宽（含纸面内边距），line = 正文实际行宽（px，16px 字号下 ÷16 为约合汉字数）。 */
function at(W, { chapterId = 'c1' } = {}) {
  hostEl.clientWidth = W
  S.ui.selectedChapterId = chapterId
  S.ui.leftOpen = true
  S.ui.rightOpen = true
  client.resetPaneBudget()
  const changed = client.applyWidthBudget()
  const lw = client.paneWidthPx('left')
  const rw = client.paneWidthPx('right')
  const railL = S.ui.leftOpen ? 0 : RAIL
  const railR = S.ui.rightOpen ? 0 : RAIL
  const chrome = client.shellChromeX(W, S.ui.leftOpen, S.ui.rightOpen)
  const col = W - (S.ui.leftOpen ? lw : 0) - (S.ui.rightOpen ? rw : 0) - railL - railR - chrome - SCROLL_PAD
  const line = col - 2 * padOf(W)
  return {
    changed, paper: col, line, chars: Math.floor(line / 16), pad: padOf(W), floor: client.paperFloor(W), chrome,
    left: S.ui.leftOpen, right: S.ui.rightOpen, lw, rw, fitL: client.paneFit.left, fitR: client.paneFit.right,
    leftAuto: client.budgetAuto.left, rightAuto: client.budgetAuto.right,
  }
}

/* ── 0) 预算计入纸面内边距与滚动区内边距 ── */
{
  check('纸面列宽下限 = 480 行宽 + 两侧纸面内边距 + 滚动区内边距（三档）',
    client.paperFloor(1400) === FLOOR(1400) && client.paperFloor(1155) === FLOOR(1155) && client.paperFloor(930) === FLOOR(930) && client.paperFloor(700) === FLOOR(700) && FLOOR(1400) === 620 && FLOOR(930) === 564 && FLOOR(700) === 544,
    [client.paperFloor(1400), client.paperFloor(930), client.paperFloor(700)])
  check('纸面内边距兜底档位与 CSS 一致（常规 56 / ≤940 28 / ≤760 18），滚动区内边距兜底 28',
    client.paperPadPx(1400) === 56 && client.paperPadPx(930) === 28 && client.paperPadPx(700) === 18 && client.scrollPadPx() === 28)
  check('卡片外壳横向占用与 CSS 同源：三栏全开 64 / 收右栏 44 / 两侧全收 24（窄窗 8px 节奏：收右栏 32 / 两侧全收 16）',
    client.shellChromeX(1400, true, true) === 64 && client.shellChromeX(1155, true, false) === 44 && client.shellChromeX(700, false, false) === 16
      && client.shellChromeX(930, true, false) === 32 && client.shellChromeX(700, false, false) === SHELL(700, false, false),
    [client.shellChromeX(1400, true, true), client.shellChromeX(930, true, false), client.shellChromeX(700, false, false)])
}

/* ── 1) 宽屏：什么都不动 ── */
{
  const r = at(1400)
  check('1400：三栏全开、不压缩', r.left && r.right && r.lw === 260 && r.rw === 320, r)
  check('1400：纸面列宽 728、正文行宽 616（约 38 字/行；外壳留白 64 不再挤占正文）',
    r.paper === 1400 - 260 - 320 - SHELL(1400, true, true) - 28 && r.line === 616 && r.line >= 480, r)
}

/* ── 2) 常见的 1440 窗口 + 宿主侧栏（插件区 1155 / 1129）：三栏仍开，只压窄右栏把行宽留在 480 ── */
{
  const r = at(1155)
  check('1155：三栏全开，右栏压到 230（fit），大纲栏临时压窄到 241——先保正文 480', r.left && r.right && r.lw === 241 && r.rw === 230 && r.fitR === 230 && r.fitL === 241, r)
  check('1155：正文行宽 = 480（30 字/行），纸面列宽 592', r.line === 480 && r.paper === 592, r)
  const r2 = at(1129)
  check('1129：右栏 230、大纲栏压到 215，行宽仍 480', r2.left && r2.right && r2.lw === 215 && r2.rw === 230 && r2.line === 480, r2)
  const r0 = at(1200)
  check('1200：三栏全开，只压右栏到 256，行宽 480', r0.left && r0.right && r0.lw === 260 && r0.rw === 256 && r0.fitR === 256 && r0.line === 480, r0)
}

/* ── 3) 外壳留白计入后：压到下限仍放不下 → 收材料栏（不留竖轨）、保留大纲栏 ── */
{
  const r = at(1050)
  check('1050：右栏自动收起，大纲栏保持 260', r.left && !r.right && r.lw === 260 && r.fitL === 0 && r.fitR === 0, r)
  check('1050：正文行宽 606 ≥ 480，纸面列宽 718（收起右栏不再留竖轨，空间更宽裕）', r.line === 606 && r.paper === 718, r)
  check('1050：压缩不写偏好（S.ui 宽度不变）', S.ui.outlineWidth === 260 && S.ui.rightWidth === 320, [S.ui.outlineWidth, S.ui.rightWidth])
  check('1050：auto 让位不标记为「自动收起」大纲栏，只标记材料栏', !r.leftAuto && r.rightAuto, [r.leftAuto, r.rightAuto])
}

/* ── 4) 960：材料栏收起后，大纲栏临时压窄守住 480 ── */
{
  const r = at(960)
  check('960：收材料栏后大纲栏保持 260，无需再压窄', r.left && !r.right && r.lw === 260 && r.rw === 320, r)
  check('960：正文行宽 516（960 − 260 − 外壳 44 − 滚动 28 − 纸面内边距 112）', r.line === 516 && r.paper === 628, r)
  check('960：材料栏记为自动收起（宽度回来时要恢复）', r.rightAuto === true, r.rightAuto)
}

/* ── 5) 930 / 900：窄窗内边距降档（28），行宽仍 ≥ 26 字/行 ── */
{
  const r = at(930)
  check('930：右栏收成竖轨、大纲栏保留，正文 ≥ 26 字/行（实测约 32 字/行）', !r.right && r.left && r.chars >= 26 && r.line >= 480, r)
  check('930：纸面内边距按窄窗档 28（不是 56），外壳也切到窄窗 8px 档', r.pad === 28 && r.chrome === 32 && r.line === 930 - 260 - RAIL - 32 - SCROLL_PAD - 56, r)
  const r2 = at(900)
  check('900：右栏收起不留竖轨、大纲栏保留，行宽 524 ≥ 480', !r2.right && r2.left && r2.lw === 260 && r2.line === 524, r2)
}

/* ── 6) 850 / 800：右栏收起后仍临时压窄大纲栏守正文 480 ── */
{
  const r = at(850)
  check('850：大纲栏压到 254、右栏收起不留竖轨，行宽 480', r.left && !r.right && r.lw === 254 && r.fitL === 254 && r.line === 480, r)
  const r2 = at(800)
  check('800：大纲栏压到 204 仍能守住 480（不再留竖轨后无需收左栏）', r2.left && !r2.right && r2.lw === 204 && r2.line === 480, r2)
  check('800：只有右栏记为自动收起', !r2.leftAuto && r2.rightAuto, [r2.leftAuto, r2.rightAuto])
}

/* ── 7) 760 / 700：两侧栏都自动收起（不留竖轨），行宽仍 ≥ 22 字/行 ── */
{
  const r = at(760)
  check('760：左右栏都自动收起（不留竖轨）', !r.left && !r.right, r)
  check('760：正文 ≥ 22 字/行（实测约 36 字/行）', r.chars >= 22 && r.line === 760 - 2 * RAIL - SHELL(760, false, false) - SCROLL_PAD - 2 * 28, r)
  const r2 = at(700)
  check('700：两侧栏都收、行宽 ≥ 22 字/行（实测约 34 字/行），纸面内边距降到 18', !r2.left && !r2.right && r2.chars >= 22 && r2.pad === 18 && r2.line === 700 - 2 * RAIL - SHELL(700, false, false) - SCROLL_PAD - 36, r2)
  check('700：两侧栏都记为自动收起（宽度回来时要恢复）', r2.leftAuto && r2.rightAuto, [r2.leftAuto, r2.rightAuto])
}

/* ── 8) 自动恢复：宽度回来之后，压窄 / 自动收起的栏都回到偏好 ── */
{
  hostEl.clientWidth = 700
  S.ui.selectedChapterId = 'c1'
  S.ui.leftOpen = true
  S.ui.rightOpen = true
  client.resetPaneBudget()
  client.applyWidthBudget()
  check('700 先收掉了两侧栏并记为自动收起', !S.ui.leftOpen && !S.ui.rightOpen && client.budgetAuto.left && client.budgetAuto.right, [S.ui.leftOpen, S.ui.rightOpen, client.budgetAuto])
  hostEl.clientWidth = 1400
  const changed = client.applyWidthBudget()
  check('回到 1400：自动收起的栏恢复', changed && S.ui.leftOpen && S.ui.rightOpen, { changed, l: S.ui.leftOpen, r: S.ui.rightOpen })
  check('回到 1400：压缩归零', client.paneFit.left === 0 && client.paneFit.right === 0, client.paneFit)
  check('回到 1400：宽度回到偏好（260 / 320）', client.paneWidthPx('left') === 260 && client.paneWidthPx('right') === 320)
}

/* ── 9) 几何不变不重判 ── */
{
  hostEl.clientWidth = 1050
  S.ui.leftOpen = true
  S.ui.rightOpen = true
  client.resetPaneBudget()
  client.applyWidthBudget()
  check('1050：右栏自动收起、大纲栏保持 260（不再临时压窄两侧）', client.paneWidthPx('left') === 260 && S.ui.rightOpen === false && client.paneFit.left === 0, client.paneFit)
  const again = client.applyWidthBudget()
  check('几何没变：不重复判定', again === false)
}

/* ── 10) 手动关掉的栏不会被自动打开 ── */
{
  client.resetPaneBudget()
  hostEl.clientWidth = 1400
  S.ui.leftOpen = false      // 用户自己关了大纲
  S.ui.rightOpen = true
  client.resetPaneBudget()
  client.applyWidthBudget()
  check('1400：用户关掉的大纲不会被预算打开', S.ui.leftOpen === false && S.ui.rightOpen === true)
}

/* ── 11) 专注模式：不跑预算 ── */
{
  S.ui.focusMode = true
  S.ui.leftOpen = true
  S.ui.rightOpen = true
  hostEl.clientWidth = 700
  client.resetPaneBudget()
  const changed = client.applyWidthBudget()
  check('专注模式：宽度再窄也不收栏', changed === false && S.ui.leftOpen && S.ui.rightOpen)
  S.ui.focusMode = false
}

/* ── 12) 单侧展开可拖到窗口一半，做双栏对照 ── */
{
  hostEl.clientWidth = 1200
  S.ui.focusMode = false
  S.ui.leftOpen = true
  S.ui.rightOpen = false
  S.ui.outlineWidth = 500
  client.resetPaneBudget()
  client.applyWidthBudget()
  check('1200：只开左栏、偏好 500（> 默认），左栏保留 500（按对照模式，不被纸面下限压回）',
    S.ui.leftOpen === true && client.paneWidthPx('left') === 500 && client.paneFit.left === 0, { fit: client.paneFit, w: client.paneWidthPx('left') })
  const chromeL = client.shellChromeX(1200, true, false)
  const halfL = Math.floor((1200 - chromeL) / 2)
  S.ui.outlineWidth = 900
  client.resetPaneBudget()
  client.applyWidthBudget()
  check('1200：单开左栏最宽到（窗口−外壳留白）的一半，中栏与左栏等宽',
    client.paneWidthPx('left') === halfL && 1200 - client.paneWidthPx('left') - chromeL === halfL, { w: client.paneWidthPx('left'), halfL })
  S.ui.leftOpen = false
  S.ui.rightOpen = true
  S.ui.rightWidth = 900
  client.resetPaneBudget()
  client.applyWidthBudget()
  const chromeR = client.shellChromeX(1200, false, true)
  const halfR = Math.floor((1200 - chromeR) / 2)
  check('1200：单开右栏最宽也到窗口一半，中栏与右栏等宽',
    S.ui.rightOpen === true && client.paneWidthPx('right') === halfR && 1200 - client.paneWidthPx('right') - chromeR === halfR, { w: client.paneWidthPx('right'), halfR })
  S.ui.outlineWidth = 260
  S.ui.rightWidth = 320
  S.ui.leftOpen = true
  S.ui.rightOpen = true
}

/* ── 13) 手动拖动统一规则：三栏全开也不提前撞墙，另一侧先让位、中栏可临时放宽到可写底线 ── */
{
  hostEl.clientWidth = 1250
  S.ui.focusMode = false
  S.ui.leftOpen = true
  S.ui.rightOpen = true
  S.ui.outlineWidth = 260
  S.ui.rightWidth = 320
  client.resetPaneBudget()
  const maxL = client.paneDragMax('left', 1250)
  const maxR = client.paneDragMax('right', 1250)
  check('1250：拖动上限比旧预算（约 246）明显放宽：左 516 / 右 546，接近半窗 593',
    maxL === 516 && maxR === 546 && maxL > 260 && maxR > 320, { maxL, maxR })
  check('中栏手动拖动底线 = 300 行宽 + 纸面/滚动内边距 = 440',
    client.paperDragFloor(1250) === 440 && client.paperFloor(1250) === 620, [client.paperDragFloor(1250), client.paperFloor(1250)])
  const sq1 = client.paneDragOtherFit('left', 300, 1250)
  const sq2 = client.paneDragOtherFit('left', 500, 1250)
  check('拖左栏 300：右栏只压到 266，中栏仍守 620 舒适线（不提前放宽）',
    sq1.side === 'right' && sq1.width === 266 && sq1.fit === 266, sq1)
  check('拖左栏 500：右栏先让位到最小 230，中栏临时 456（在 440 底线上）',
    sq2.side === 'right' && sq2.width === 230 && sq2.fit === 230, sq2)
}

/* ── 14) 手动拖宽松手不弹回；开关 / 重置时才清理，窗口变化按新宽度重排 ── */
{
  hostEl.clientWidth = 1250
  S.ui.leftOpen = true
  S.ui.rightOpen = true
  S.ui.outlineWidth = 500
  S.ui.rightWidth = 320
  client.resetPaneBudget()
  const changed = client.finishPaneDragLayout('left', 1250)
  check('1250 拖到 500 松手：保留左 500、右临时 230，不弹回',
    changed === false && S.transient.paneManual.side === 'left' && S.transient.paneManual.other === 'right'
      && client.paneWidthPx('left') === 500 && client.paneWidthPx('right') === 230, { pm: S.transient.paneManual, l: client.paneWidthPx('left'), r: client.paneWidthPx('right') })
  const again = client.applyWidthBudget()
  check('手动结果期间同宽重复预算不覆盖（不会把左栏压回 336）',
    again === false && client.paneWidthPx('left') === 500 && client.paneWidthPx('right') === 230, { l: client.paneWidthPx('left'), r: client.paneWidthPx('right') })
  hostEl.clientWidth = 1600
  const resized = client.applyWidthBudget()
  check('窗口放宽到 1600：保持左 500，右栏恢复到偏好 320',
    resized === true && client.paneWidthPx('left') === 500 && client.paneWidthPx('right') === 320 && client.paneFit.right === 0,
    { l: client.paneWidthPx('left'), r: client.paneWidthPx('right'), fit: client.paneFit })
  hostEl.clientWidth = 1250
  S.ui.outlineWidth = 500
  S.ui.rightWidth = 320
  client.resetPaneBudget()
  client.finishPaneDragLayout('left', 1250)
  client.notePaneToggled('left')
  check('手动开关后清理临时让位：右栏恢复偏好 320，不再被压在 230',
    S.transient.paneManual.side === '' && S.transient.paneFit.right === 0 && client.paneWidthPx('right') === 320,
    { pm: S.transient.paneManual, fit: client.paneFit })
  S.ui.outlineWidth = 300
  client.resetPaneBudget()
  client.finishPaneDragLayout('left', 1250)
  check('拖回 300（舒适布局放得下）：不保留手动放宽，自动预算把右栏压到 266',
    S.transient.paneManual.side === '' && client.paneWidthPx('left') === 300 && client.paneWidthPx('right') === 266,
    { pm: S.transient.paneManual, l: client.paneWidthPx('left'), r: client.paneWidthPx('right') })
}

/* ── 15) AI 助手工作台：同样三栏拖到接近半窗，另一侧让位到最小不写偏好 ── */
{
  hostEl.clientWidth = 1250
  S.ui.awStudio.left = true
  S.ui.awStudio.right = true
  S.ui.awStudio.leftW = 256
  S.ui.awStudio.rightW = 332
  client.clearAssistantStudioFit()
  const maxL = client.assistantStudioDragMax('left', true, 1250)
  const maxR = client.assistantStudioDragMax('right', true, 1250)
  check('助手 1250：三栏拖动上限左 586 / 右 603（半窗），不再被另一侧偏好挤住',
    maxL === 586 && maxR === 603, { maxL, maxR })
  check('助手单侧收起时拖动上限同样到半窗 603',
    client.assistantStudioDragMax('left', false, 1250) === 603 && client.assistantStudioDragMax('right', false, 1250) === 603)
  S.ui.awStudio.leftW = 586
  S.ui.awStudio.rightW = 332
  S.transient.awFit.right = 240
  check('助手左拖到 586：左 586、右临时 240（中栏守 360），右偏好仍是 332',
    client.assistantStudioColWidth('left', true, true, 1250) === 586
      && client.assistantStudioColWidth('right', true, true, 1250) === 240
      && S.ui.awStudio.rightW === 332, [client.assistantStudioColWidth('left', true, true, 1250), client.assistantStudioColWidth('right', true, true, 1250)])
  S.ui.awStudio.leftW = 500
  S.transient.awFit.right = 326
  check('助手左拖到 500：右只让到 326，中栏恰好 360（1226 − 500 − 326 − 40）',
    client.assistantStudioColWidth('left', true, true, 1250) === 500
      && client.assistantStudioColWidth('right', true, true, 1250) === 326)
  client.clearAssistantStudioFit()
  check('清理让位值后 awFit 归零（开关 / 双击复位 / 窗口变化走这里）',
    S.transient.awFit.left === 0 && S.transient.awFit.right === 0)
  S.ui.awStudio.leftW = 256
  S.ui.awStudio.rightW = 332
  S.transient.awFit.left = 0
  S.transient.awFit.right = 0
}

/* ── 16) 素材页：默认宽度 / 手动放宽 / 清理临时让位与其余视图同口径 ── */
{
  const mode0 = S.ui.mode, view0 = S.ui.noteView
  S.ui.mode = 'library'; S.ui.noteView = 'notes'
  check('素材页（我的笔记/文献批注/AI 对话）双击默认宽度按视图取 240 / 420',
    client.paneDefaultWidth('left') === 240 && client.paneDefaultWidth('right') === 420,
    [client.paneDefaultWidth('left'), client.paneDefaultWidth('right')])
  S.ui.noteView = 'board'
  check('素材页看板（笔记大纲视图）双击默认宽度取 248 / 380',
    client.paneDefaultWidth('left') === 248 && client.paneDefaultWidth('right') === 380,
    [client.paneDefaultWidth('left'), client.paneDefaultWidth('right')])
  S.ui.mode = 'write'; S.ui.noteView = view0
  check('②/③ 写作视图双击默认宽度仍是 260 / 320',
    client.paneDefaultWidth('left') === 260 && client.paneDefaultWidth('right') === 320)
  S.ui.mode = 'body'
  check('④ 全稿双击默认宽度仍是 260 / 320',
    client.paneDefaultWidth('left') === 260 && client.paneDefaultWidth('right') === 320)
  S.ui.mode = 'library'; S.ui.noteView = 'notes'
  hostEl.clientWidth = 1250
  S.ui.leftOpen = true; S.ui.rightOpen = true
  S.ui.outlineWidth = 500; S.ui.rightWidth = 420
  client.resetPaneBudget()
  const manual = client.finishPaneDragLayout('left', 1250)
  check('素材页三栏全开拖左栏到 500：保留 500，右栏临时让位到 230',
    manual === false && S.transient.paneManual.side === 'left'
      && client.paneWidthPx('left') === 500 && client.paneWidthPx('right') === 230 && client.paneFit.right === 230,
    { pm: S.transient.paneManual, l: client.paneWidthPx('left'), r: client.paneWidthPx('right'), fit: client.paneFit })
  const same = client.applyWidthBudget()
  check('素材页同宽重复预算不覆盖手动拖动结果',
    same === false && client.paneWidthPx('left') === 500 && client.paneWidthPx('right') === 230)
  hostEl.clientWidth = 1700
  const grown = client.applyWidthBudget()
  check('素材页窗口放宽到 1700：保留左 500，右栏恢复偏好 420',
    grown === true && client.paneWidthPx('left') === 500 && client.paneWidthPx('right') === 420 && client.paneFit.right === 0,
    { grown, l: client.paneWidthPx('left'), r: client.paneWidthPx('right'), fit: client.paneFit })
  S.ui.outlineWidth = 240; S.ui.rightWidth = 420
  client.clearPaneManual(); S.transient.paneFit = { left: 0, right: 0 }; S.transient.aiFit = 0; S.transient.budgetKey = ''
  const reset = client.applyWidthBudget()
  check('素材页双击复位默认宽度后不会残留另一侧的临时压窄',
    reset === false && client.paneWidthPx('left') === 240 && client.paneWidthPx('right') === 420)
  S.transient.paneFit.right = 230
  const cleaned = client.applyWidthBudget()
  check('素材页不跑纸面预算，但会清掉拖宽遗留的 paneFit 并重绘恢复偏好',
    cleaned === true && S.transient.paneFit.right === 0 && client.paneWidthPx('right') === 420)
  hostEl.clientWidth = 1250
  S.ui.outlineWidth = 593; S.ui.rightWidth = 420
  client.resetPaneBudget()
  const fitChanged = client.applyWidthBudget()
  check('素材页重开 / 换视图后两组超宽偏好不挤爆中栏：右栏让到 233，左 593 + 右 233 + 外壳 64 + 中栏 360 = 1250',
    fitChanged === true && client.paneWidthPx('left') === 593 && client.paneWidthPx('right') === 233
      && 593 + 233 + client.shellChromeX(1250, true, true) + 360 === 1250,
    { changed: fitChanged, l: client.paneWidthPx('left'), r: client.paneWidthPx('right'), fit: client.paneFit })
  hostEl.clientWidth = 1700
  client.applyWidthBudget()
  check('素材页窗口放大后让位归零，右栏回到 420 偏好',
    client.paneWidthPx('right') === 420 && client.paneFit.right === 0, { r: client.paneWidthPx('right'), fit: client.paneFit })
  S.ui.mode = mode0; S.ui.noteView = view0
  S.ui.outlineWidth = 260; S.ui.rightWidth = 320
  client.resetPaneBudget()
}
{
  const cssPaper = fs.readFileSync(path.join(dir, '01d-styles-paper-rich.js'), 'utf8')
  check('素材页三栏：左导航 / 右栏不再被 CSS 固定 min/max-width 锁死',
    /\.wd-lib-body\.notes3 > \.wd-note-nav \{[^}]*min-width: 0;[^}]*max-width: none;/.test(cssPaper)
      && /\.wd-lib-body\.notes3 > \.wd-lib-right \{[^}]*min-width: 0;[^}]*max-width: none;/.test(cssPaper))
}

console.log(`\n${total - fails}/${total} 通过`)
if (fails) { console.error(`\n${fails} 项失败`); process.exit(1) }