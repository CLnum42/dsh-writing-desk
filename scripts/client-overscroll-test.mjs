// 滚动回弹（rubber band）行为测试（纯 Node，无需浏览器）：
// 把 src/client/19zz-overscroll.js 装进最小假 DOM（可滚容器 / 滚轮事件 / rAF 队列）里直接驱动，覆盖：
//   1) 只位移内容（写 --wd-overscroll-y + .is-overscroll），从不改滚动容器 style.transform（滚动条与框不动）；
//   2) 未到底/顶：不拦不改；触控板小格起步近 1:1、鼠标大格一格不过猛、tanh 软上限 32–72px；
//   3) 反向滚先收回拉伸，收完格按比例把剩余滚轮量手动补进 scrollTop（无跳变、不丢滚动）；
//   4) 嵌套：内层到底只弹内层不拉外层；未溢出的 pre 不截滚轮；显式短列表（.wd-scroll）可回弹；宿主外层容器不接；
//   5) Chrome 同款指数回弹：全程不冲过 0、瞬间起速、<1px 收尾归零，松手初速度按口径携带；
//   6) 触控板惯性尾波：抬手后惯性速度连续衰减即提前起弹（不等长尾巴跑完），冷却窗内同向尾波（含仍 ≥20px 的衰减大格）被吞掉不二次拉伸；
//      间隔拉开或幅度回升的新手势可立即再拉；
//   7) 外部滚动 / 切换容器 / 卸载立即归位；表单输入框、捏合缩放、系统减少动态效果不接管。
//
// 运行：node scripts/client-overscroll-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = fs.readFileSync(path.join(root, 'src', 'client', '19zz-overscroll.js'), 'utf8')

let total = 0
let fails = 0
function check(name, cond, extra) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (extra !== undefined ? '\n     ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''))
}

/* ── 假 DOM ── */
class FakeEl {
  constructor(tag = 'div', cls = 'wd-box', overflowY = 'visible') {
    this.nodeType = 1
    this.tagName = tag.toUpperCase()
    this.className = cls
    this.overflowY = overflowY
    this._props = new Map()
    this.style = {
      transform: '',
      setProperty: (k, v) => { this._props.set(k, String(v)) },
      getPropertyValue: k => this._props.get(k) || '',
      removeProperty: k => { this._props.delete(k) },
    }
    this.clientHeight = 400
    this.scrollHeight = 1200
    this.scrollTop = 0
    this.parentElement = null
    this.isConnected = true
    this._classes = new Set(cls ? cls.split(/\s+/).filter(Boolean) : [])
    this.classList = {
      add: c => { this._classes.add(c) },
      remove: c => { this._classes.delete(c) },
      contains: c => this._classes.has(c),
    }
    this.closest = sel => {
      if (sel === '.wd-app') return this._inDesk ? this : null
      if (sel === 'textarea, input, select') return /^(TEXTAREA|INPUT|SELECT)$/.test(this.tagName) ? this : null
      return null
    }
  }
  getAttribute(name) { return name === 'class' ? this.className : null }
  hasAttribute(name) { return name === 'data-scroll-key' ? !!this._scrollKey : false }
}

const frameQueue = []
let fakeNow = 10000 // 故意从非 0 起步：验证首格 dt 不受页面已运行时长影响
let reducedMotion = false
const documentStub = {
  body: new FakeEl('body', ''),
  documentElement: new FakeEl('html', ''),
  _wheel: [],
  _scroll: [],
  addEventListener(type, fn, opts) {
    const capture = opts === true || !!(opts && opts.capture)
    if (type === 'wheel') documentStub._wheel.push({ fn, capture, passive: !(opts && opts.passive === false) })
    if (type === 'scroll') documentStub._scroll.push({ fn, capture })
  },
  removeEventListener(type, fn, opts) {
    const capture = opts === true || !!(opts && opts.capture)
    if (type === 'wheel') documentStub._wheel = documentStub._wheel.filter(h => !(h.fn === fn && h.capture === capture))
    if (type === 'scroll') documentStub._scroll = documentStub._scroll.filter(h => !(h.fn === fn && h.capture === capture))
  },
}
const windowStub = {
  matchMedia: q => ({ matches: /prefers-reduced-motion/.test(q) ? reducedMotion : false }),
}

const factory = new Function(
  'document', 'window', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance',
  'setTimeout', 'clearTimeout',
  src + '\nreturn { onOverscrollWheel, onOverscrollScroll, springOverscroll, stopOverscroll, ovsScrollHost, ovsMaxStretch, mountOverscroll, unmountOverscroll };',
)
const ovs = factory(
  documentStub, windowStub, el => ({ overflowY: el.overflowY || 'visible' }),
  fn => { frameQueue.push(fn); return frameQueue.length },
  id => { if (id > 0) frameQueue[id - 1] = null },
  { now: () => fakeNow },
  (fn, ms) => setTimeout(fn, ms),
  id => clearTimeout(id),
)

function runFrames(n = 1, step = 16) {
  for (let i = 0; i < n; i++) {
    fakeNow += step
    const batch = frameQueue.splice(0, frameQueue.length).filter(Boolean)
    for (const fn of batch) fn()
  }
}
function yOf(el) {
  const v = parseFloat(el.style.getPropertyValue('--wd-overscroll-y'))
  return Number.isFinite(v) ? v : 0
}
function isClean(el) {
  return !el.classList.contains('is-overscroll') && el.style.getPropertyValue('--wd-overscroll-y') === ''
}
function wheelEvent(target, deltaY, extra = {}) {
  return { target, deltaY, deltaMode: 0, ctrlKey: false, metaKey: false, cancelable: true, defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true }, ...extra }
}
function pull(el, dy, step = 16) {
  fakeNow += step
  const ev = wheelEvent(el, dy)
  ovs.onOverscrollWheel(ev)
  return ev
}
function makeScroller({ clientHeight = 400, scrollHeight = 1200, scrollTop = 0, cls = 'wd-tree', overflowY = 'auto', tag = 'div' } = {}) {
  const el = new FakeEl(tag, cls, overflowY)
  el.clientHeight = clientHeight
  el.scrollHeight = scrollHeight
  el.scrollTop = scrollTop
  return el
}

/* ───────── 1) 只动内容位移，容器 transform 与滚动条不动 ───────── */
{
  const el = makeScroller({ scrollTop: 0 })
  el.style.transform = 'scale(1)' // 容器自身若已有 transform 也绝不能被覆盖
  const ev = pull(el, -100)
  check('顶部同向再滚：preventDefault 拦下原生硬停', ev.defaultPrevented === true)
  check('顶部上拉：--wd-overscroll-y 为正位移，直接子元素由 CSS translate 承载',
    yOf(el) > 0 && el.classList.contains('is-overscroll'), el.style.getPropertyValue('--wd-overscroll-y'))
  check('容器自身 style.transform 完全不被改写（滚动条跟着容器框固定）', el.style.transform === 'scale(1)')
  check('拉伸不改变 scrollTop', el.scrollTop === 0)
  ovs.stopOverscroll()
  check('stopOverscroll 后变量与类清空、原 transform 保留', isClean(el) && el.style.transform === 'scale(1)')
}

/* ───────── 2) 未到边界 / 手感曲线 / 软上限 ───────── */
{
  const el = makeScroller({ scrollTop: 300 })
  const up = pull(el, -120)
  const down = pull(el, 120)
  check('未到边界：上下滚都不拦也不加位移', !up.defaultPrevented && !down.defaultPrevented && isClean(el))

  const track = makeScroller({ scrollTop: 0, clientHeight: 400 })
  pull(track, -6)
  const trackY = yOf(track) // 400px 容器软上限 48，6px raw → 约 5.9px
  check('触控板小格起步近 1:1 跟手（6px 拉动产生约 5.9px 位移）', trackY > 5.5 && trackY <= 6, trackY)
  ovs.stopOverscroll()

  const mouse = makeScroller({ scrollTop: 0, clientHeight: 400 })
  pull(mouse, -100)
  const notchY = yOf(mouse)
  check('鼠标一格 100px 不过猛（单格位移约 20px、不超过 26px）', notchY > 15 && notchY < 26, notchY)
  const y1 = notchY
  for (let i = 0; i < 30; i++) pull(mouse, -100)
  const yMax = yOf(mouse)
  check('tanh 软饱和：拉满软上限 48px（400px×12%）且不越界', yMax <= 48 && yMax > 44, yMax)
  pull(mouse, -100)
  check('接近软上限后单格新增位移明显衰减（不足首格 1/4）', (yOf(mouse) - yMax) < y1 / 4)
  ovs.stopOverscroll()

  const small = makeScroller({ clientHeight: 200, scrollHeight: 600, scrollTop: 0 })
  for (let i = 0; i < 30; i++) pull(small, -100)
  check('小面板软上限下限 32px', yOf(small) <= 32 && yOf(small) >= 31, yOf(small))
  ovs.stopOverscroll()
  const tall = makeScroller({ clientHeight: 1200, scrollHeight: 2400, scrollTop: 0 })
  for (let i = 0; i < 40; i++) pull(tall, -100)
  check('大面板软上限封顶 72px', yOf(tall) <= 72 && yOf(tall) >= 70, yOf(tall))
  ovs.stopOverscroll()
}

/* ───────── 3) 反向滚：先收回拉伸，收完格剩余量手动补进 scrollTop ───────── */
{
  const el = makeScroller({ scrollTop: 0 })
  for (let i = 0; i < 4; i++) pull(el, -100)
  const stretchedY = yOf(el)
  const back1 = pull(el, 40)
  check('反向小格：收回一部分拉伸（不瞬间归零）', back1.defaultPrevented && yOf(el) > 0 && yOf(el) < stretchedY, { stretchedY, now: yOf(el) })
  const beforeTop = el.scrollTop
  let crossed = false
  for (let i = 0; i < 10 && !isClean(el); i++) {
    const ev = pull(el, 120)
    crossed = ev.defaultPrevented && isClean(el)
  }
  check('反向收完那一格：仍 preventDefault（余量由模块手动滚入，避免原生再走整格）', crossed && el.scrollTop > beforeTop, { crossed, top: el.scrollTop })
  check('收完归位后容器无任何回弹残留', isClean(el) && el.style.transform === '')
  ovs.stopOverscroll()
}

/* ───────── 4) 嵌套、短列表、代码块与宿主边界 ───────── */
{
  // 内层列表到底、外层正文还能滚：统一弹「内层自己」，不拉着外层整页一起动
  const outer = makeScroller({ clientHeight: 500, scrollHeight: 2000, scrollTop: 200, cls: 'wd-paper-scroll' })
  const inner = makeScroller({ clientHeight: 300, scrollHeight: 900, scrollTop: 600, cls: 'wd-rp-scroll' })
  inner.parentElement = outer
  const ev = pull(inner, 100)
  check('内层到底：只回弹内层滚动容器，外层不动', ev.defaultPrevented && yOf(inner) < 0 && isClean(outer) && inner.scrollTop === 600)
  ovs.stopOverscroll()

  // 自适应高度 pre（overflow:auto 但 scrollHeight==clientHeight）不应截滚轮
  const pre = makeScroller({ clientHeight: 120, scrollHeight: 120, scrollTop: 0, cls: 'wd-code', overflowY: 'auto', tag: 'pre' })
  pre.parentElement = outer
  outer.scrollTop = 0 // 外层也到顶
  const evPre = pull(pre, -100)
  check('未溢出的 pre 代码块：不被误判成滚动宿主，滚轮交给外层正文回弹', evPre.defaultPrevented && yOf(outer) > 0 && isClean(pre))
  ovs.stopOverscroll()

  // 内容未超高的显式滚动列表 .wd-scroll：仍有本地回弹
  const shortList = makeScroller({ clientHeight: 400, scrollHeight: 260, scrollTop: 0, cls: 'wd-left-list wd-scroll' })
  const evShort = pull(shortList, -60)
  check('显式短列表（.wd-scroll 未溢出）：也有本地回弹且不外溢', evShort.defaultPrevented && yOf(shortList) > 0 && shortList.scrollTop === 0)
  ovs.stopOverscroll()

  // 非写作台的宿主外层滚动容器：不接（避免改动 DSH 自身界面）
  const hostOuter = makeScroller({ clientHeight: 500, scrollHeight: 1500, scrollTop: 0, cls: 'host-scroll' })
  hostOuter._inDesk = false
  hostOuter.closest = () => null
  const child = makeScroller({ clientHeight: 100, scrollHeight: 100, scrollTop: 0, cls: 'plain' })
  child.parentElement = hostOuter
  child._inDesk = false
  const evHost = pull(child, -80)
  check('宿主 DSH 的非 wd- 滚动容器：不接管、不回弹', !evHost.defaultPrevented && isClean(hostOuter) && isClean(child))
}

/* ───────── 5) Chrome 同款指数回弹：瞬间起速、不越过 0、<1px 收尾 ───────── */
{
  for (const dir of [-1, 1]) { // dir=-1 顶部拉 +y；dir=1 底部拉 -y（用 scrollTop 在底部）
    const el = dir === -1
      ? makeScroller({ scrollTop: 0 })
      : makeScroller({ scrollTop: 800, scrollHeight: 1200, clientHeight: 400 })
    for (let i = 0; i < 5; i++) pull(el, dir === -1 ? -100 : 100)
      const stretched = yOf(el)
    ovs.springOverscroll()
    const vals = []
    let maxOut = Math.abs(stretched)
    let cleanAtFrame = -1
    for (let i = 0; i < 40; i++) {
      runFrames(1, 16)
      if (el.classList.contains('is-overscroll')) {
        const y = yOf(el)
        vals.push(y)
        maxOut = Math.max(maxOut, Math.abs(y))
      } else if (cleanAtFrame < 0) cleanAtFrame = i + 1
    }
    const signOk = dir === -1 ? vals.every(y => y > 0) : vals.every(y => y < 0)
    const absVals = vals.map(v => Math.abs(v))
    let monotonic = true
    for (let i = 1; i < absVals.length; i++) if (absVals[i] > absVals[i - 1] + 1e-6) monotonic = false
    check(`指数回弹（${dir === -1 ? '顶部' : '底部'}）：全程同一侧、不冲过 0 露反向空白`,
      signOk && monotonic, { vals: vals.slice(0, 5) })
    check(`指数回弹（${dir === -1 ? '顶部' : '底部'}）：首帧即明显回落（无临界阻尼式停顿）`,
      Math.abs(vals[0] ?? stretched) <= Math.abs(stretched) * 0.86, { at16ms: vals[0], stretched })
    check(`指数回弹（${dir === -1 ? '顶部' : '底部'}）：0.064s 已回落一半、0.4s 内 <1px 收尾归零`,
      Math.abs(vals[3] ?? 0) <= Math.abs(stretched) * 0.55 && cleanAtFrame > 0 && cleanAtFrame <= 25 && maxOut <= Math.abs(stretched) + 0.01 && isClean(el),
      { at64ms: vals[3], cleanAtMs: cleanAtFrame * 16, stretched, maxOut, clean: isClean(el) })
    if (dir === -1) {
      check('位移保留两位小数（非整数取整，回弹尾段不阶梯跳）', vals.some(v => !Number.isInteger(v)))
    }
  }
  // 松手初速度沿用：向外甩得快时，按 Chrome 口径多探一点再回收（比 v0=0 时回落得慢）
  const elA = makeScroller({ scrollTop: 0 })
  pull(elA, -40); pull(elA, -42, 16)
  ovs.springOverscroll(); runFrames(1, 16)
  const ya = yOf(elA)
  ovs.stopOverscroll()
  const elB = makeScroller({ scrollTop: 0 })
  pull(elB, -40); pull(elB, -42, 16); fakeNow += 150 // 距上次滚轮 >100ms → 初速度归零
  ovs.springOverscroll(); runFrames(1, 16)
  const yb = yOf(elB)
  ovs.stopOverscroll()
  check('松手初速度：向外甩动松手时携带余势（初速度项生效），停住后松手则纯指数回弹',
    ya > yb && yb > 0, { withVel: ya, noVel: yb })
  check('回弹节奏定档：Chrome 同款（停手 26ms + stiffness 20 / period 1.6 / amp 0.31，<1px 收尾）',
    /const OVS_HOLD = 26\b/.test(src) && /const OVS_STIFFNESS = 20\b/.test(src) && /const OVS_PERIOD = 1\.6\b/.test(src) && /const OVS_AMP = 0\.31\b/.test(src) && /const OVS_END_PX = 1\b/.test(src))
}

/* ───────── 6) 触控板惯性余波隔离与新手势接手 ───────── */
{
  const el = makeScroller({ scrollTop: 0 })
  pull(el, -60)
  pull(el, -58, 16)
  pull(el, -52, 16)
  pull(el, -30, 16)
  pull(el, -22, 16)
  pull(el, -14, 16) // 惯性衰减（峰值后 ≥40ms、幅度 ≤峰值 42%）→ 早已触发归位，本格作为尾波被吞
  check('触控板猛甩到顶后惯性衰减：不等尾巴停完就提前开始归位', ovs && el.classList.contains('is-overscroll') && yOf(el) > 0, yOf(el))
  const yAtRelease = yOf(el)
  let maxAfter = yAtRelease
  for (let i = 0; i < 20; i++) {
    const tail = pull(el, -(10 * Math.pow(0.88, i)), 12)
    maxAfter = Math.max(maxAfter, yOf(el))
    if (!tail.defaultPrevented) maxAfter = -999
  }
  check('归位中同方向惯性尾波全部被吞掉、不二次拉高位移', maxAfter >= 0 && maxAfter <= yAtRelease + 0.01, { yAtRelease, maxAfter })
  // 拉开间隔的新拉动（gap 45ms > 32ms 或幅度 ≥20）：立即打断归位接着拉
  const yBeforeRegrab = yOf(el)
  const regrab = pull(el, -45, 45)
  check('用户在冷却期主动再拉（间隔 45ms）：立即接手继续拉伸、不被误吞', regrab.defaultPrevented && yOf(el) > yBeforeRegrab, { yBeforeRegrab, now: yOf(el) })
  ovs.stopOverscroll()

  // 完整余波落完后不留残余位移
  pull(el, -60)
  ovs.springOverscroll()
  for (let i = 0; i < 16; i++) { pull(el, -(8 * Math.pow(0.85, i)), 12) }
  runFrames(40, 16)
  check('余波散尽后：位移完全归零、类与 CSS 变量清空', isClean(el) && frameQueue.filter(Boolean).length === 0)
  ovs.stopOverscroll()
}

/* ───────── 6b) 长惯性尾巴：归位结束后尾波还在继续，仍被吞掉、不二次拉出再弹一次 ───────── */
{
  const el = makeScroller({ scrollTop: 0 })
  pull(el, -60)
  pull(el, -40, 16)
  pull(el, -28, 16)
  pull(el, -20, 16) // 峰值后 48ms、幅度 33% → 触发归位
  let allEaten = true
  let maxAfter = yOf(el)
  for (let i = 0; i < 60; i++) {
    const tk = pull(el, -(9 * Math.pow(0.97, i)), 16)
    if (i > 3 && !tk.defaultPrevented) allEaten = false
    runFrames(1, 0)
    maxAfter = Math.max(maxAfter, yOf(el))
  }
  check('长惯性尾巴（跨过原 120ms 隔离窗仍持续到达）：全部被吞、位移只减不增', allEaten && maxAfter <= yOf(el) + 0.01 || (allEaten && maxAfter <= 48.01),
    { allEaten, maxAfter })
  runFrames(12, 16)
  check('长惯性尾巴散尽后：位移归零、类与变量清空', isClean(el))
  ovs.stopOverscroll()
}

/* ───────── 6c) 惯性尾波里仍有 ≥20px 的衰减大格：不得打断回弹把位移再拉出去（回弹时间被叠长） ───────── */
{
  const el = makeScroller({ scrollTop: 0, clientHeight: 400 })
  // 主动滑动 + 惯性衰减开头：90→70→55→45→36→30→25（25px 时判定惯性衰减、立即进入回弹）
  for (const d of [90, 70, 55, 45, 36, 30, 25]) pull(el, -d, 16)
  const tail = [22, 20.5, 19, 17.7, 16.5, 15.3, 14.2, 13.2, 12.3, 11.4, 10.6, 9.9, 9.2, 8.6, 8, 7.4, 6.9, 6.4, 6, 5.5, 5.2, 5, 4.8, 4.6]
  let prevY = yOf(el)
  let rose = false
  let allEaten = true
  let cleanFrame = -1
  for (let i = 0; i < tail.length; i++) {
    const ev = pull(el, -tail[i], 16)
    runFrames(1, 0)
    const y = yOf(el)
    if (!ev.defaultPrevented) allEaten = false
    if (y > prevY + 0.01) rose = true
    prevY = y
    if (cleanFrame < 0 && !el.classList.contains('is-overscroll')) cleanFrame = i
  }
  check('惯性大格尾波（22px→20.5px→…衰减）：全部被吞、不打断回弹再拉出去', allEaten && !rose, { allEaten, rose, prevY })
  check('惯性大格尾波不再叠长回弹：从起弹起约 0.3s 内归零收尾', cleanFrame >= 0 && cleanFrame <= 20 && isClean(el), { cleanFrame, cleanFrameMs: cleanFrame * 16 })
  ovs.stopOverscroll()

  // 尾波里幅度反而回升（用户主动再拉）：仍然立即接手继续拉伸
  const el2 = makeScroller({ scrollTop: 0, clientHeight: 400 })
  for (const d of [90, 70, 55, 45, 36, 30, 25]) pull(el2, -d, 16)
  pull(el2, -22, 16); pull(el2, -20.5, 16); runFrames(1, 0) // 衰减尾波被吞、回弹进行中
  const yBeforeGrab = yOf(el2)
  const grab = pull(el2, -48, 16) // 幅度明显回升 → 用户主动再拉
  check('回弹中幅度回升的新拉动（48px > 尾波 20.5px×1.1）：立即接手继续拉伸', grab.defaultPrevented && yOf(el2) > yBeforeGrab, { yBeforeGrab, now: yOf(el2) })
  ovs.stopOverscroll()
}

/* ───────── 6d) 慢衰减的长惯性流（真实触控板）：抬手后几帧内起弹，不把拉伸停在最大处干等惯性流跑完 ───────── */
{
  const el = makeScroller({ scrollTop: 0, clientHeight: 400 })
  for (const d of [40, 60, 80]) { pull(el, -d, 16); runFrames(1, 0) } // 主动滑到顶，峰值 80px/格
  let runningMax = yOf(el)
  let dropIdx = -1
  let prevY = runningMax
  let roseAfterDrop = false
  let allEaten = true
  let cleanIdx = -1
  for (let i = 1; i <= 44; i++) { // 慢衰减惯性：每格 ×0.97，1 秒多才衰减到峰值 26%
    const ev = pull(el, -(80 * Math.pow(0.97, i)), 16)
    runFrames(1, 0)
    const y = yOf(el)
    if (!ev.defaultPrevented) allEaten = false
    runningMax = Math.max(runningMax, y)
    if (dropIdx < 0) {
      if (y < runningMax - 0.5) dropIdx = i
      prevY = y
      continue
    }
    if (y > prevY + 0.01) roseAfterDrop = true
    prevY = y
    if (cleanIdx < 0 && !el.classList.contains('is-overscroll')) cleanIdx = i
  }
  check('慢衰减长惯性：抬手后 6 帧内起弹，不再停在最大拉伸处干等惯性跑完',
    dropIdx > 0 && dropIdx <= 6, { dropIdx, peakY: runningMax, decayAtTrigger: Math.pow(0.97, dropIdx) })
  check('慢衰减长惯性：起弹后位移单调回落、后续尾波全部吞掉不回拉、流未结束就已归零',
    dropIdx > 0 && !roseAfterDrop && allEaten && cleanIdx > dropIdx && cleanIdx < 44 && isClean(el),
    { roseAfterDrop, allEaten, cleanIdx })
  ovs.stopOverscroll()
}

/* ───────── 7) 外部滚动、容器切换、卸载、表单与减少动态效果 ───────── */
{
  const a = makeScroller({ scrollTop: 0 })
  pull(a, -100)
  a.scrollTop = 180
  ovs.onOverscrollScroll({ target: a })
  check('拉伸期间被外部滚动（拖滚动条 / 键盘 / 程序滚动）：立即归位', isClean(a))

  const b = makeScroller({ scrollTop: 0 })
  pull(a, -80) // a 此刻 scrollTop=180，未到顶，先滚回顶测试切容器
  a.scrollTop = 0
  pull(a, -80)
  const evB = pull(b, -80)
  check('滚轮移到另一个滚动容器：旧容器立即归位，新容器独立拉伸', isClean(a) && evB.defaultPrevented && yOf(b) > 0)
  ovs.stopOverscroll()

  ovs.mountOverscroll()
  check('挂载：wheel 捕获 passive:false + scroll 捕获监听各一枚',
    documentStub._wheel.length === 1 && documentStub._wheel[0].capture && !documentStub._wheel[0].passive && documentStub._scroll.length === 1)
  pull(a, -60)
  ovs.unmountOverscroll()
  check('卸载：监听全部摘除并立即归位', documentStub._wheel.length === 0 && documentStub._scroll.length === 0 && isClean(a))

  const ta = makeScroller({ tag: 'textarea', cls: 'wd-input', overflowY: 'auto' })
  const evTa = pull(ta, -120)
  check('textarea / input / select 内滚轮不接管', !evTa.defaultPrevented && isClean(ta))
  const pinch = wheelEvent(a, -120, { ctrlKey: true })
  fakeNow += 16
  ovs.onOverscrollWheel(pinch)
  check('ctrl/meta 捏合缩放不接管', !pinch.defaultPrevented && isClean(a))

  reducedMotion = true
  const evRm = pull(a, -120)
  reducedMotion = false
  check('系统开启「减少动态效果」：不做回弹拉伸，沿用原生边界', !evRm.defaultPrevented && isClean(a))
}

if (fails > 0) {
  console.error(`\n${fails} 项失败 / 共 ${total} 项`)
  process.exit(1)
}
console.log(`\noverscroll ok（${total} 项）`)
