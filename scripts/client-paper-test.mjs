// 回归测试（纯 Node，无需浏览器）：③ 整合窗口的纸面纯逻辑——
//   块级切分（可逆、列表 / 引用 / 代码块不被拆开）、镜像层（引用胶囊 / 段落高亮锚点，文本逐字一致）、
//   计划条目数据层（整理页「生成核心观点」仍写进 storyboard，增删改与材料引用保持可用）、
//   纸面渲染结构（中间只留正文写作编辑窗口：整章一个连续 textarea，没有计划条 / 提示条 / 工具条 / 模式开关）、
//   纸面宽度下限恒定。
//
// 运行：node scripts/client-paper-test.mjs
import fs from 'node:fs'
import { readEditorSource } from './editor-source.mjs'
import { readClientSource } from './client-source.mjs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sharedSources } from './shared-source.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientDir = path.join(root, 'src', 'client')
const read = f => fs.readFileSync(path.join(clientDir, f), 'utf8')
const readFamily = f => readClientSource(clientDir, f)

const src = 'var rootEl = null;\nconst tr = (s, vars) => String(s).replace(/\\{(\\w+)\\}/g, (m, k) => vars && k in vars ? String(vars[k]) : m)\nconst richChapterFallbackReason = () => \'no rich bundle\'\nconst scheduleRichChapterMount = () => {}\nconst scheduleRichSubtreeMount = () => {}\nconst projectIsArchived = () => !!(S && S.data && S.data.project && S.data.project.archivedAt)\n' + sharedSources(root).join('\n') + '\n' + read('01-constants.js') + '\n' + read('02-dom.js') + '\n' + readFamily('19h-storyboard.js') + '\n' + readFamily('19l-paper-mirror.js') + '\n' + readFamily('19pa-comments.js') + '\n' + readFamily('19q-paper-flow.js') + '\n' + readFamily('19i-pane-resize.js') + `
  return {
    parseDraftBlocks, renderPaperFlow, buildPaperMirror, paperFloor, solveWidthBudget,
    addStoryboardCard, removeStoryboardCard,
    paper: () => S.transient.currentPaper,
  }
`

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

const ch = (id, extra = {}) => ({ id, title: id, draft: '', requirement: '', targetWords: 0, noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [], ...extra })
const S = {
  data: { outline: [], notes: [{ id: 'n1', title: '测试笔记', kind: 'local' }], files: [{ id: 'f1', name: '资料.pdf' }], refs: [] },
  ui: { selectedChapterId: '', outlineWidth: 260, rightWidth: 320, focusMode: false, leftOpen: true, rightOpen: true, dockNote: null },
  transient: { caret: null, sel: null, mirrorTimers: new Map(), currentPaper: { chapterId: null, blocks: [] } },
}
const calls = { saves: 0, refreshes: 0, toasts: [], regions: [] }
/* 最小假 DOM：只够 h() / renderPaperFlow 把节点树搭出来做结构断言 */
class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase()
    this.nodeType = 1
    this.children = []
    this.parentElement = null
    this.className = ''
    this.style = {}
    this.dataset = {}
    this.attributes = {}
    this._l = {}
    this.value = ''
    this.scrollHeight = 100
    this.scrollTop = 0
    this.clientHeight = 400
    this.classList = {
      add: (...c) => { this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), ...c])].join(' ') },
      remove: (...c) => { this.className = this.className.split(/\s+/).filter(x => x && !c.includes(x)).join(' ') },
      contains: x => this.className.split(/\s+/).includes(x),
      toggle() { return false },
    }
  }
  setAttribute(k, v) { this.attributes[k] = String(v) }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null }
  appendChild(c) { if (c) { c.parentElement = this; this.children.push(c) } return c }
  addEventListener(t, f) { (this._l[t] = this._l[t] || []).push(f) }
  removeEventListener() {}
  querySelector() { return null }
  querySelectorAll() { return [] }
  get innerHTML() { return '' }
  set innerHTML(_v) { this.children = [] }
  get textContent() { return this.children.map(c => c.textContent || '').join('') }
  set textContent(v) { this.children = [{ nodeType: 3, textContent: String(v), parentElement: this }] }
}
const document = {
  createElement: t => new El(t),
  createTextNode: t => ({ nodeType: 3, textContent: String(t), parentElement: null }),
  activeElement: null,
}
function walk(el, out = []) {
  for (const c of el.children || []) { if (c.nodeType === 1) { out.push(c); walk(c, out) } }
  return out
}
const hasClass = (el, c) => String(el.className || '').split(/\s+/).includes(c)
const byClass = (root, c) => walk(root).filter(e => hasClass(e, c))
const textOf = el => {
  if (!el) return ''
  if (el.nodeType === 3) return el.textContent || ''
  return (el.children || []).map(textOf).join('')
}

const api = new Function(
  'S', 'refreshRegion', 'refreshChapterView', 'scheduleSave', 'toast', 'saveUiPrefs', 'render', 'document', 'disposed',
  'refreshDraftMeta', 'updateReviseBtn', 'trackDraftSelection', 'updateCitePicker', 'citePickerKey', 'blurCitePicker',
  'openMenu', 'openNotePeek', 'openFileModal',
  src,
)(
  S,
  r => { calls.refreshes++; calls.regions.push(r) },
  () => { calls.refreshes++ },
  () => { calls.saves++ },
  m => calls.toasts.push(m),
  () => {},
  () => {},
  document,
  false,
  () => {}, () => {}, () => {}, () => {}, () => false, () => {},
  () => {}, () => {}, () => {},
)

/* ── 1. 块级切分（块只用于位置计算与「替换这一段」，不用于拆编辑面） ── */
const text = [
  '第一段第一行',
  '第一段第二行',
  '',
  '- 列表一',
  '- 列表二',
  '  续行',
  '',
  '> 引用一',
  '> 引用二',
  '',
  '## 小标题',
  '',
  '```js',
  'const a = 1',
  '',
  'const b = 2',
  '```',
  '',
  '最后一段。',
  '',
].join('\n')
const blocks = api.parseDraftBlocks(text)
check('块级切分：普通段 / 列表 / 引用 / 标题 / 代码块 / 普通段 共 6 块', blocks.length === 6, blocks.map(b => b.kind))
check('块类型顺序正确', blocks.map(b => b.kind).join(',') === 'para,list,quote,heading,code,para', blocks.map(b => b.kind))
check('普通段：连续非空行算一块', blocks[0].text === '第一段第一行\n第一段第二行', blocks[0].text)
check('列表整体算一块（不按行拆）', blocks[1].text === '- 列表一\n- 列表二\n  续行', blocks[1].text)
check('引用块连续 > 行算一块', blocks[2].text === '> 引用一\n> 引用二', blocks[2].text)
check('标题行单独成块', blocks[3].text === '## 小标题', blocks[3].text)
check('代码块整体算一块（内部空行不切）', blocks[4].text.startsWith('```js') && blocks[4].text.endsWith('```') && blocks[4].text.includes('const b = 2'), blocks[4].text)
check('末尾段落', blocks[5].text === '最后一段。', blocks[5].text)

let sorted = true
for (let i = 1; i < blocks.length; i++) if (blocks[i].start < blocks[i - 1].end) sorted = false
check('块按位置排序且不重叠', sorted, blocks.map(b => [b.start, b.end]))
check('每块 text 等于 draft 的精确切片', blocks.every(b => text.slice(b.start, b.end) === b.text))
let rebuilt = ''
let cursor = 0
let gapsClean = true
for (const b of blocks) {
  const gap = text.slice(cursor, b.start)
  if (gap.trim()) gapsClean = false
  rebuilt += gap + b.text
  cursor = b.end
}
rebuilt += text.slice(cursor)
check('块之间只有空白（没有内容被漏掉）', gapsClean)
check('切分可逆：按位置放回后与原文逐字一致', rebuilt === text)

const roundTrip = api.parseDraftBlocks(blocks.map(b => b.text).join('\n\n'))
check('round-trip：块文本用空行拼回去再切，块数与类型一致', roundTrip.length === blocks.length && roundTrip.every((b, i) => b.kind === blocks[i].kind && b.text === blocks[i].text))

check('空正文：0 块', api.parseDraftBlocks('').length === 0)
const crlf = api.parseDraftBlocks('a\r\nb\r\n\r\nc')
check('CRLF 换行也能切出 2 块', crlf.length === 2 && crlf[0].text === 'a\r\nb' && crlf[1].text === 'c', crlf)

/* ── 2. 锚点 / 旧版规划 UI 已整体删除 ── */
{
  const gone = ['resolveAnchor', 'makeAnchor', 'ensureCardAnchors', 'cardAnchors', 'cardAnchorSummary', 'autoBindCards', 'scheduleAutoBind', 'bindCardToCaret', 'focusDraftParagraph', 'paragraphCardMap', 'renderGutterDot', 'openGutterMenu', 'applyBlockValue', 'growBlockEditor', 'syncBlockMirror', 'setPaperDepth', 'paperDepth', 'expandPaperUnit', 'collapsePaperUnit', 'setPaperOverride', 'buildPaperUnits', 'paperUnitDepth', 'activeParagraphCard',
    'renderPlanBar', 'addPlanBarRow', 'renderPlanBarRow', 'setPlanBarOpen', 'planBarOpen', 'updatePaperHint', 'renderPaperToolbar', 'extractClaimFromBlock', 'addPlanItemFromBlock', 'jumpToBlock', 'planNeedsReview', 'dismissPlanReview',
    'moveStoryboardCard', 'toggleStoryboardDone', 'setCardRole', 'addCardEvidence', 'removeCardEvidence', 'storyboardCardRefs', 'claimFromParagraph', 'draftParagraphs', 'renderSbEvChip', 'bindEvidenceDrop', 'openSbEvidenceMenu']
  const left = gone.filter(n => typeof api[n] !== 'undefined')
  check('锚点 / 计划条的渲染与交互函数已全部删除', left.length === 0, left)
  const srcAll = ['19h-storyboard.js', '19l-paper-mirror.js', '19q-paper-flow.js'].map(read).join('\n')
  check('这三个模块里不再出现 anchors / 自动对应 / 计划条的实现', !/resolveAnchor|makeAnchor|autoBind|paragraphCardMap|bindCardToCaret|scheduleAutoBind|renderPlanBar|updatePaperHint|planBarOpen/.test(srcAll))
}

/* ── 3. 核心观点 / 计划条目数据层（② 大纲「内容规划」写进 storyboard） ── */
{
  const c = ch('p4', { draft: '甲段开头，讲主张。\n\n乙段是理由。' })
  S.data.outline = [c]
  const first = api.addStoryboardCard('p4', { claim: '主张' })
  const second = api.addStoryboardCard('p4', { claim: '理由' })
  check('新增条目追加到末尾、写入并保存', c.storyboard.length === 2 && c.storyboard[1].id === second.id && calls.saves > 0)
  check('新条目不写任何锚点字段', !('anchors' in first) && !('anchor' in first))
  const mid = api.addStoryboardCard('p4', { at: 1, claim: '插在中间' })
  check('可以在指定位置插入（后面的条目顺延）', c.storyboard.map(x => x.id).join(',') === [first.id, mid.id, second.id].join(','))
  check('数据变更只刷新材料栏（写作页中栏只有正文，不被重绘打断）', calls.regions.includes('materials') && !calls.regions.includes('center'))
  api.removeStoryboardCard('p4', mid.id)
  check('删除条目：只删数据，正文不动', c.storyboard.map(x => x.id).join(',') === [first.id, second.id].join(',') && c.draft === '甲段开头，讲主张。\n\n乙段是理由。')
}

/* ── 4. 纸面宽度下限恒定 + 预算求解 ── */
{
  S.ui.selectedChapterId = 'p5'
  check('纸面列宽下限 = 正文行宽 480 + 两侧纸面内边距 + 滚动区内边距（三档 620 / 564 / 544）',
    api.paperFloor(1200) === 620 && api.paperFloor(920) === 564 && api.paperFloor(740) === 544,
    [api.paperFloor(1200), api.paperFloor(920), api.paperFloor(740)])
  const s1 = api.solveWidthBudget(1200, true, true)
  check('1200px：卡片外壳占 64px → 只把材料栏临时压到 256（260 + 256 + 64 + 620 = 1200）', s1.left === true && s1.right === true && s1.fitL === 0 && s1.fitR === 256, s1)
  const s2 = api.solveWidthBudget(1000, true, true)
  check('1000px：两栏压到 fit 下限仍放不下 → 收材料栏（留竖轨）、保留大纲 260', s2.left === true && s2.right === false && s2.fitL === 0, s2)
  const s2b = api.solveWidthBudget(1129, true, true)
  check('1129px：材料栏压到 230、大纲栏压到 215 仍守住 480 行宽', s2b.left === true && s2b.right === true && s2b.fitL === 215 && s2b.fitR === 230, s2b)
  const s2d = api.solveWidthBudget(1050, true, true)
  check('1050px：外壳留白计入后 → 收材料栏、大纲保持 260（不再硬压两侧）', s2d.left === true && s2d.right === false && s2d.fitL === 0, s2d)
  const s2e = api.solveWidthBudget(920, true, true)
  check('920px：窄窗纸面内边距降档（28）后仍先收材料栏、保留大纲', s2e.left === true && s2e.right === false && s2e.fitL === 0, s2e)
  const s2c = api.solveWidthBudget(760, true, true)
  check('760px：压到 fit 下限仍放不下 → 两侧栏都收成竖轨', s2c.left === false && s2c.right === false, s2c)
  const s3 = api.solveWidthBudget(700, true, true)
  check('700px：两侧栏都收，纸面内边距降到 18（正文行宽 544 ≥ 480）', s3.left === false && s3.right === false, s3)
}

/* ── 4b. 四视图统一卡片外壳（① 素材 / ② 大纲 / ③ 章节 / ④ 全稿） ── */
{
  const css1c = read('01c-styles-notes-board.js')
  const css1d = read('01d-styles-paper-rich.js')
  const shellSrc = read('19a1-render-shell.js')
  const bodySrc = read('19r1-body-flow.js')
  check('①② 素材 / 大纲：画布留白 12px、卡片间距 10px；② 侧栏圆角收口到 12px，中栏规划稿保持 16px 纸面圆角',
    /\.wd-lib-body\.notes3 \{[^}]*gap: var\(--wd-s-u10\);[^}]*padding: var\(--wd-s-3\);/.test(css1c)
      && /\.wd-lib-body\.notes3 \{[^}]*gap: var\(--wd-s-u10\); padding: var\(--wd-s-3\);/.test(css1d)
      && /\.wd-lib-body\.board \{[^}]*padding: var\(--wd-s-3\);/.test(css1c)
      && /\.wd-org-outline \{[^}]*border-radius: var\(--wd-r-md\);/.test(css1c)
      && /\.wd-org-pool \{[^}]*border-radius: var\(--wd-r-md\);/.test(css1c)
      && /\.wd-org-board \{[^}]*border-radius: var\(--wd-r-lg\);/.test(css1c))
  check('③④ 章节 / 全稿：同一画布留白与间距；左栏大纲、右栏面板统一 12px 圆角卡片，中栏稿纸卡片 16px 圆角 + 纸张投影',
    /\.wd-ws\.write, \.wd-ws\.body \{ gap: var\(--wd-s-u10\); padding: var\(--wd-s-3\); \}/.test(css1d)
      && /\.wd-ws\.write > \.wd-outline, \.wd-ws\.body > \.wd-outline \{[^}]*border-radius: var\(--wd-r-md\);[^}]*overflow: hidden; \}/.test(css1d)
      && /\.wd-ws\.write > \.wd-materials, \.wd-ws\.write > \.wd-body-checks, \.wd-ws\.body > \.wd-materials, \.wd-ws\.body > \.wd-body-checks \{[^}]*border-radius: var\(--wd-r-md\);[^}]*overflow: hidden; \}/.test(css1d)
      && /\.wd-ws\.write > \.wd-center, \.wd-ws\.body > \.wd-body-center \{[^}]*border-radius: var\(--wd-r-lg\);[^}]*box-shadow: var\(--wd-shadow-paper\);[^}]*overflow: hidden; \}/.test(css1d))
  check('③④ 外壳标记与专注模式回归：③ 根节点带 write 类，④ 带 body 类；专注模式清空留白并把稿纸卡片边框 / 圆角 / 投影清零',
    /class: 'wd-ws write' \+/.test(shellSrc) && /class: 'wd-ws body' \+/.test(bodySrc)
      && /\.wd-app \.wd-ws\.write\.focus, \.wd-app \.wd-ws\.body\.focus \{ gap: 0; padding: 0; \}/.test(css1d)
      && /\.wd-app \.wd-ws\.write\.focus > \.wd-center, \.wd-app \.wd-ws\.body\.focus > \.wd-body-center \{ border: 0; border-radius: 0; box-shadow: none; \}/.test(css1d))
  check('窄窗收紧：data-narrow（≤940）下外壳留白与栏距降到 8px，与 ① 素材窄窗节奏一致',
    /\.wd-root\[data-narrow="1"\] \.wd-ws\.write, \.wd-root\[data-narrow="1"\] \.wd-ws\.body,[\s\S]*?gap: var\(--wd-s-2\); padding: var\(--wd-s-2\) var\(--wd-s-2\) var\(--wd-s-u10\);/.test(css1d))
}

/* ── 5. 镜像层：引用胶囊 + 段落高亮锚点，文本与正文逐字一致 ── */
{
  const draft = '第一段有引用[[cite:zhang2020]]。\n\n第二段没有引用。\n\n第三段[[cite:a, b]]。'
  const mirror = new El('div')
  api.buildPaperMirror(mirror, draft)
  check('镜像层：每块一个 .wd-bd-para 锚点（用于高亮）', byClass(mirror, 'wd-bd-para').length === 3, byClass(mirror, 'wd-bd-para').length)
  check('镜像层：[[cite:KEY]] 渲染成胶囊', byClass(mirror, 'wd-bd-cite').length === 2 && byClass(mirror, 'wd-bd-cite')[0].textContent === '[[cite:zhang2020]]')
  check('镜像层：文本与正文逐字一致（只多一个末尾零宽字符）', textOf(mirror) === draft + '\u200b', JSON.stringify(textOf(mirror)))
  const empty = new El('div')
  api.buildPaperMirror(empty, '')
  check('空正文：镜像层为空', textOf(empty) === '\u200b')
}

/* ── 6. 渲染结构（假 DOM）：中间只有正文写作编辑窗口 ── */
{
  const rc = ch('r1', { draft: '甲段开头，主张。\n\n乙段理由。\n\n丙段补充。' })
  // 旧数据里的故事板（计划条目）原样保留，但写作页不再把它渲染成功能
  rc.storyboard = [
    { id: 'sb1', claim: '主张段', note: '先抛观点', role: 'claim', evidence: [{ kind: 'note', id: 'n1' }] },
    { id: 'sb2', claim: '还没写的一段' },
  ]
  S.ui.selectedChapterId = 'r1'
  S.data.outline = [rc]
  S.transient.caret = null

  let tree = api.renderPaperFlow(rc)
  const tas = walk(tree).filter(e => e.tagName === 'TEXTAREA')
  check('纸面：整章只有一个 textarea（不是每段一个）', tas.length === 1, tas.length)
  check('纸面：textarea 预填整章正文，并带 data-focus-key（重绘后能还原光标）', tas[0].value === rc.draft && tas[0].getAttribute('data-focus-key') === 'draft')
  check('纸面：有镜像层（引用胶囊 / 段落高亮）', byClass(tree, 'wd-paper-mirror').length === 1)
  check('纸面：没有计划条 / 提示条 / 工具条', byClass(tree, 'wd-planbar').length === 0 && byClass(tree, 'wd-pf-bar').length === 0 && byClass(tree, 'wd-pf-hint').length === 0)
  check('纸面：没有模式开关 / 计划条目 chips / 角色下拉', byClass(tree, 'wd-pf-seg').length === 0 && byClass(tree, 'wd-sb-evchip').length === 0 && byClass(tree, 'wd-sb-donebtn').length === 0 && walk(tree).filter(e => e.tagName === 'SELECT').length === 0)
  check('纸面：没有「本节计划 / 排计划 / 第 i 条」等规划文案', !/计划|排计划|第 i 条|主旨/.test(textOf(tree)), textOf(tree))
  check('纸面：结构就是纸面卡片 > 编辑面 > 草稿包裹（镜像层 + 编辑框）', hasClass(tree, 'wd-paper') && walk(tree).some(e => hasClass(e, 'wd-pf-write')) && walk(tree).some(e => hasClass(e, 'wd-draft-wrap')) && byClass(tree, 'wd-draft').length === 1)
  check('纸面：currentPaper 记下本章与正文块数（供插入材料定位光标）', api.paper().chapterId === 'r1' && api.paper().blocks.length === 3, api.paper())

  // 在编辑窗口里写：input 事件直接改 chapter.draft 并排队保存（不需要经过任何规划步骤）
  calls.saves = 0
  tas[0].value = '直接在正文里写的第一段。\n\n第二段。'
  for (const f of (tas[0]._l.input || [])) f()
  check('直接写正文：input 事件改写 chapter.draft 并排队保存', rc.draft === '直接在正文里写的第一段。\n\n第二段。' && calls.saves > 0, { draft: rc.draft, saves: calls.saves })

  // 条目多于正文块：旧数据里有 storyboard 也不影响渲染
  const more = ch('r5', { draft: '只有一段。' })
  more.storyboard = [{ id: 'm1', claim: '一' }, { id: 'm2', claim: '二' }]
  S.data.outline = [more]
  S.ui.selectedChapterId = 'r5'
  const t2 = api.renderPaperFlow(more)
  check('旧数据条目多于正文块：仍然只有一个正文编辑面', walk(t2).filter(e => e.tagName === 'TEXTAREA').length === 1 && byClass(t2, 'wd-planbar').length === 0)
  S.data.outline = [rc]
  S.ui.selectedChapterId = 'r1'

  // 旧数据（带 anchors）：正常渲染，不出现「旧版顺序请核对」
  const legacy = ch('r2', { draft: '甲段。\n\n乙段。' })
  legacy.storyboard = [{ id: 'old', claim: '旧条目', anchors: [{ index: 1, lead: '乙段' }], anchor: { index: 1, lead: '乙段' } }]
  S.data.outline = [legacy]
  S.ui.selectedChapterId = 'r2'
  tree = api.renderPaperFlow(legacy)
  check('旧数据（带 anchors）：正常渲染为一个正文编辑面，无旧版提醒', walk(tree).filter(e => e.tagName === 'TEXTAREA').length === 1 && byClass(tree, 'wd-plan-review').length === 0 && !textOf(tree).includes('旧版'))

  // 空章节：仍然只有正文编辑窗口（写作者想规划就直接写在正文里）
  const ec = ch('r3')
  S.data.outline = [ec]
  S.ui.selectedChapterId = 'r3'
  tree = api.renderPaperFlow(ec)
  check('空章：一个空的正文编辑面', walk(tree).filter(e => e.tagName === 'TEXTAREA' && hasClass(e, 'wd-draft')).length === 1)
  const emptyTa = walk(tree).find(e => e.tagName === 'TEXTAREA')
  check('空章：编辑面为空、不出现任何计划条入口', String(emptyTa.value) === '' && byClass(tree, 'wd-planbar').length === 0 && !/计划|排计划/.test(textOf(tree)))
}

/* 第一批优化：源码级约束（占位符 / 纸签 / 保存状态 / 标题外部点击 / 查找条方向键 / 章节间距） */
{
  const allClient = fs.readdirSync(path.join(root, 'src', 'client')).filter(n => /^\d.*\.js$/.test(n))
    .map(n => fs.readFileSync(path.join(root, 'src', 'client', n), 'utf8')).join('\n')
  const style = read('01d-styles-paper-rich.js')
  const editorSrc = readEditorSource(root)
  check('统一富文本占位节点已接入三处编辑器（笔记 / 规划 / 章节）',
    /placeholder: tr\('lib\.detail\.writeNoteHere'\)/.test(readFamily('19g-render-lib-detail.js'))
      && /placeholder: placeholderText/.test(readFamily('19na-board-plan-rich.js'))
      && /placeholder: isBody \? tr\('editor\.writeThisSectionSBody2'\) : tr\('editor\.writeThisSectionSBody3'\)/.test(readFamily('19u-rich-chapter.js'))
      && /wd-rich-placeholder/.test(style) && !/\.wd-rich-box\.is-empty .*::before|\.wd-rich-chapter-mount .*\.is-empty::before|\.wd-plan-rich-mount\.is-empty::before/.test(style)
  )
  check('占位文案由独立节点渲染，编辑器文档变动时实时刷新空态',
    /className = 'wd-rich-placeholder'/.test(editorSrc) && /if \(tr\.docChanged\) \{\s*syncEmpty\(\)/.test(editorSrc)
      && /mount\.classList\.toggle\('is-empty', empty\)/.test(editorSrc))
  check('③ 右栏「大纲」不显示规划占位文案（只有 ② 大纲整页空规划显示占位，避免重复与字号不协调）',
    /const placeholderText = ctx === 'material' \? '' : tr\('board\.planPlaceholder', \{ level: levelLabel\(hit\.depth\) \}\)/.test(readFamily('19na-board-plan-rich.js')))
  check('规划稿空态占位随栏宽折行时撑开挂载区、非空时清掉临时高度，不会盖住下一节标题',
    /classList\.contains\('wd-plan-rich-mount'\)/.test(editorSrc) && /placeholderEl\.offsetHeight/.test(editorSrc)
      && /mount\.style\.minHeight = `\$\{Math\.ceil\(domT \+ pt \+ phH\)\}px`/.test(editorSrc)
      && /!empty && mount && mount\.style[^\n]*wd-plan-rich-mount'\)\) mount\.style\.minHeight = ''/.test(editorSrc))
  check('右栏页签聚焦只保留内描边，不再叠一层浏览器默认外框（大纲页签单层描边）',
    /\.wd-mat-tab:focus-visible \{ outline: none;[^}]*box-shadow: inset 0 0 0 2px var\(--wd-accent-ring\); \}/.test(read('01b-styles-panels.js'))
      && /\.wd-mat-tab\.on:focus-visible \{ box-shadow: inset 0 0 0 2px var\(--wd-sel-ring\); \}/.test(read('01b-styles-panels.js')))
  check('编辑器空白区点击聚焦到文档末尾（不新建段落），方向键仍走 ProseMirror 原语义',
    /richEditorBlankClick/.test(editorSrc) && /focusEditorEnd/.test(editorSrc) && /Selection\.atEnd\(view\.state\.doc\)/.test(editorSrc)
      && /onMountMouseDown/.test(editorSrc) && /host\._wdBlankClickBound/.test(readFamily('19u-rich-chapter.js')))
  check('查找条支持 ↑ / ↓ 跳转，选区定位带显式滚动',
    /ArrowDown.*jump\(1\)/.test(readFamily('19ub-rich-tools.js')) && /ArrowUp.*jump\(-1\)/.test(readFamily('19ub-rich-tools.js'))
      && /scrollRichRangeIntoView\(view, f, t\)/.test(editorSrc))
  check('规划 / 正文 / 全文纸签已移除，样式表不再保留 .wd-paper-tag',
    !/\.wd-paper-tag\b/.test(allClient) && !/tag: '(正文|全文)'/.test(allClient) && !/wd-paper-tag/.test(readFamily('19na-board-plan-rich.js')))
  check('全文章节间距收紧为紧凑值（章约 44px / 小节约 26px）',
    /\.wd-body-sec \{ padding: 0 0 var\(--wd-s-3\); \}/.test(style) && /\.wd-body-h \{[^}]*margin: var\(--wd-s-u28\) 0 var\(--wd-s-u10\);/.test(style)
      && /\.wd-body-sec \.wd-rich-pm > :last-child, \.wd-subtree-sec \.wd-rich-pm > :last-child \{ margin-bottom: 0; \}/.test(style)
      && /\.wd-rich-body-editor \.wd-rich-chapter-mount \.wd-rich-pm \{[^}]*padding: var\(--wd-s-u2\) var\(--wd-s-2\) var\(--wd-s-1\);/.test(style)
      && /h2\.wd-body-h \{[^}]*margin-top: var\(--wd-s-u10\);/.test(style)
      && /\.wd-subtree-sec \{ padding: 0 0 var\(--wd-s-3\); \}/.test(style))
  check('批次 2：项目题名改为弹窗编辑（不再就地 textarea），大纲重命名仍支持点击外部提交',
    /function bindOutsidePointer/.test(read('02-dom.js'))
      && /function openProjectTitleModal/.test(read('08-actions-projects.js'))
      && !/beginProjectTitleEdit|wd-proj-title-edit/.test(allClient)
      && /bindOutsidePointer\(input, \(\) => close\(true\)\)/.test(read('19b-render-outline.js')))
  check('保存状态圆点在四段流程统一放顶栏，底栏不再重复渲染',
    /const savedot = S\.data\.project \? renderSaveDot\(\{ compact: true \}\) : null/.test(readFamily('19a-render-shell.js'))
      && !/renderSaveDot\(\)/.test(read('19q-editor-chrome.js')) && !/renderSaveDot\(\)/.test(readFamily('19na-board-plan-rich.js')))
  check('右栏文案统一为「大纲规划 / 文献批注 / 正文注释」与 ②「素材」标题 + 范围芯片，全文右栏用「全稿」',
    /materialsHeadTitle/.test(read('19d-render-materials.js')) && /lib\.material\.tabPlan/.test(read('19d-render-materials.js')) && /lib\.material\.tabBodyNotes/.test(read('19d-render-materials.js')) && /lib\.material\.tabRefAnno/.test(read('19d-render-materials.js'))
      && !/本节参考/.test(read('19d-render-materials.js'))
      && !/素材笔记/.test(readFamily('19n-organize-board.js')) && /nav\.stepMaterials/.test(readFamily('19n-organize-board.js')) && /lib\.library\.tabMyNotes/.test(readFamily('19n-organize-board.js'))
      && /board\.allSections/.test(readFamily('19n-organize-board.js')) && /nav\.stepBody/.test(read('19r-body-flow.js'))
      && !/作用域：全书/.test(allClient) && !/资料 · 全书/.test(allClient) && !/全书检查/.test(readFamily('19a-render-shell.js')))

  check('标签重命名按钮默认隐藏，标签行悬停 / 聚焦显示，触屏常显',
    /\.wd-note-tag-row \{ display: flex; align-items: center;/.test(read('01c-styles-notes-board.js'))
      && /\.wd-note-tag-rename \{[^}]*opacity: 0; pointer-events: none;/.test(read('01c-styles-notes-board.js'))
      && /\.wd-note-tag-row:hover \.wd-note-tag-rename, \.wd-note-tag-row:focus-within \.wd-note-tag-rename \{ opacity: 1; pointer-events: auto; \}/.test(read('01c-styles-notes-board.js'))
      && /@media \(hover: none\) \{ \.wd-note-tag-rename \{ opacity: 1; pointer-events: auto; \} \}/.test(read('01c-styles-notes-board.js')))

  // 第一批 · AI 写入可逆、差异可辨
  const panels = read('01b-styles-panels.js')
  check('第一批 1.3：差异预览删除与新增编码强度一致（底色 + 文字色 + 线形），新增底色深一档且图例用真实样例',
    /\.wd-diff-add \{[^}]*background: var\(--wd-diff-add-bg\)/.test(panels) && /\.wd-diff-add \{[^}]*text-decoration: underline/.test(panels)
      && /\.wd-diff-del \{[^}]*background: var\(--wd-error-soft\)/.test(panels) && /\.wd-diff-del \{[^}]*text-decoration: line-through/.test(panels)
      && /\.wd-preview-diff \.new \{ background: var\(--wd-diff-add-bg\); \}/.test(panels)
      && /--wd-diff-add-bg: color-mix\(in srgb, var\(--wd-ok\) 22%/.test(read('01a-styles.js'))
      && /wd-diff-legend/.test(read('19c-render-editor.js'))
      && /h\('del', \{ class: 'wd-diff-del' \}, tr\('editor\.diffLegendDel'\)\)/.test(read('19c-render-editor.js')) && /h\('ins', \{ class: 'wd-diff-add' \}, tr\('editor\.diffLegendAdd'\)\)/.test(read('19c-render-editor.js')))
  check('第一批 1.2：AI 写入优先走可撤销事务 replaceDoc（setDoc 仍保留给整体换文档）',
    /typeof entry\.handle\.replaceDoc === 'function'/.test(read('15-actions-ai.js')) && /entry\.handle\.replaceDoc\(nextDoc\)/.test(read('15-actions-ai.js'))
      && /replaceDoc\(nextDoc\) \{/.test(editorSrc) && /export function replaceRichDocTr/.test(editorSrc) && /closeHistory/.test(editorSrc))
  check('第一批 1.1：空章应用也建 before-generate-empty 快照，失败中止写入，提示条固定带撤销',
    /before-generate-empty/.test(read('15-actions-ai.js')) && /ai\.couldNotSaveHistoricalVersion/.test(read('15-actions-ai.js'))
      && /const undoToast = \(\) => \(\{ duration: 9000, action: \{ label: tr\('common\.undo'\)/.test(read('15-actions-ai.js'))
      && /before-generate-empty/.test(fs.readFileSync(path.join(root, 'src', 'versions.js'), 'utf8'))
      && /generate\|generate-empty/.test(read('19f-render-history.js')))
  // 2026-12-23 真机复核：撤销 AI 应用后界面仍是修改后的文字（局部重绘保留旧 ProseMirror 实例）；
  // 新建章节立刻挂富文本时 GET /doc 404 被误判为编辑器失败、掉落纯文本回退（AI 写入后 ⌘Z 失效）。
  check('真机复核 1.2：撤销 AI 应用前先释放已挂载的富文本实例，重绘后按恢复内容重新挂载',
    /function releaseLiveRichChapterEditors\(/.test(read('19t-rich-editor.js'))
      && /for \(const en of Array\.from\(eds\.values\(\)\)\) \{ if \(en && en\.handle\) releaseRichEditorHandle\(en\.handle\) \}/.test(read('19t-rich-editor.js'))
      && /releaseLiveRichChapterEditors\(\)/.test(read('15e-ai-preview-undo.js'))
      && /releaseLiveRichChapterEditors\(\)\s*\n\s*setOutlineData/.test(read('15e-ai-preview-undo.js'))
      && /releaseLiveRichChapterEditors\(\)/.test(read('19z2-ai-workspace.js')))
  check('真机复核 2026-12-26：AI 写作写回后整棵大纲替换前先释放已挂载富文本实例，界面才能刷成新正文',
    /releaseLiveRichChapterEditors\(\)\s*\n\s*setOutlineData\(outline\.chapters/.test(read('15d-actions-writing-ai.js')))
  check('真机复核 1.2：新建章节首挂富文本遇到 GET /doc 404 时按内存草稿惰性建 doc 继续挂载，不掉进纯文本回退',
    /if \(e && e\.status === 404\)/.test(read('19u1-rich-chapter.js'))
      && /chapter\.doc = normalizeRichDoc\(markdownToRichDoc\(String\(chapter\.draft \|\| ''\)\)\)/.test(read('19u1-rich-chapter.js')))
  check('真机复核 1.2：局部重绘保留富文本实例时同步章节标题输入框（大纲改名后纸面标题不停在旧名）',
    /const titleInp = curHit && pr\.wrap && pr\.wrap\.querySelector \? pr\.wrap\.querySelector\('\.wd-chapter-title-editor'\) : null/.test(read('20-render-root.js'))
      && /titleInp\.value = String\(curHit\.node\.title \|\| ''\)/.test(read('20-render-root.js')))

  // 第二批 · 正文在任何宽度、动作后可写
  check('第二批 2.1：中栏局部重绘把保留实例的工具条重新挂回新槽位并重绘，尺寸监听可重新接入',
    /mountDocToolbarInSlot\(tb\.el\)/.test(read('20-render-root.js')) && /paintUnifiedBodyRichToolbar\(\)/.test(read('20-render-root.js'))
      && /if \(!ro && bar\.isConnected\) armRO\(\)/.test(read('19ub1-rich-tools.js'))
      && /syncRichToolbarForChapter\(node\.id\)/.test(read('15-actions-ai.js')) && /syncRichToolbarForChapter\(created\.id\)/.test(read('15-actions-ai.js')))
  check('第二批 2.3：覆盖层关闭按钮 28×28 + 6px 命中外扩，遮罩点击可关闭',
    /wd-aw-close/.test(read('19z6-ai-dock-side.js')) && /\.wd-aw-close \{ position: relative; width: 28px; height: 28px; \}/.test(read('01d-styles-paper-rich.js'))
      && /\.wd-aw-close::before \{ content: ''; position: absolute; inset: -6px;/.test(read('01d-styles-paper-rich.js'))
      && /class: 'wd-aw-backdrop', onClick: \(\) => closeAssistantV2\(\)/.test(read('19z4-ai-workspace.js')))
  // 第三批 · 入口可达、数据可信
  check('第三批 3.1：根容器 tabindex="-1" + 首个子元素是「跳到正文」skip link，聚焦优先富文本、兜底 textarea',
    /tabindex: '-1'/.test(read('20-render-root.js')) && /class: 'wd-skip-link', href: '#', dataset: \{ skipLink: '1' \}/.test(read('20-render-root.js'))
      && /function focusBodyForSkipLink/.test(read('20-render-root.js')) && /entry\.handle\.view\.focus\(\)/.test(read('20-render-root.js')) && /draftTextareaOf\(cid\)/.test(read('20-render-root.js'))
      && /\.wd-skip-link \{ position: fixed/.test(read('01a-styles.js')) && /\.wd-skip-link:focus, \.wd-skip-link:focus-visible \{ transform: translate\(-50%, 0\)/.test(read('01a-styles.js')))
  check('第三批 3.2：刷新项目列表清写作活动缓存；缓存 5 分钟过期自动重拉；卡片标口径与「数据截至 HH:MM」',
    /S\.cache\.writingActivity = null/.test(read('07-bootstrap.js')) && /S\.cache\.writingActivityAt = 0/.test(read('07-bootstrap.js'))
      && /WRITING_ACTIVITY_TTL_MS = 5 \* 60 \* 1000/.test(read('19wa-writing-calendar.js')) && /function homeWritingActivityStale/.test(read('19wa-writing-calendar.js'))
      && /homeWritingActivityStale\(\)/.test(read('19a1-render-shell.js')) && /wcScope: '1'/.test(read('19wa-writing-calendar.js')) && /wcAt: '1'/.test(read('19wa-writing-calendar.js')))
  check('第三批 3.3：快捷键速查分「本应用可用 / 被宿主占用」两栏，主键 ⌥⌘K / ⌥⌘/ / ⌥1–⌥4',
    /SHORTCUT_HOST_TAKEN/.test(read('20b-shortcuts.js')) && /'⌥⌘K'/.test(read('20b-shortcuts.js')) && /'⌥⌘\/'/.test(read('20b-shortcuts.js')) && /'⌥1 – ⌥4'/.test(read('20b-shortcuts.js'))
      && /shortcuts\.usableInApp/.test(read('20b-shortcuts.js')) && /shortcuts\.hostTakenCol/.test(read('20b-shortcuts.js')))
  check('第三批 3.4 / 四视图一致：④ 未聚焦保留整套格式工具栏（禁用态，不隐藏、不换行）+ ②③ 同一套 is-idle 口径 + 命令面板补引用 / 文献池 / Zotero 同步',
    /classList\.toggle\('is-idle', !activeRichBodyEntry\(\)\)/.test(read('19ub1-rich-tools.js'))
      && /classList\.toggle\('is-idle', disabled\)/.test(read('19ub1-rich-tools.js'))
      && /function boardPlanToolbarEntry/.test(read('19na1-board-plan-rich.js'))
      && /buildRichHistoryBar\(\(\) => boardPlanToolbarEntry\('board'\)\)/.test(read('19na-board-plan-rich.js'))
      && /const active = activeRichBodyEntry\(\)/.test(read('19ub1-rich-tools.js'))
      && !/wd-body-idle-hint|wd-body-idle-actions/.test(read('19ub1-rich-tools.js'))
      && /\.wd-doc-toolbar-tools \.wd-rich-cmd-toolbar\.is-idle \.wd-rich-tool:disabled \{ opacity: 1; color: var\(--wd-text3\)/.test(read('01d-styles-paper-rich.js'))
      && !/\.wd-rich-cmd-toolbar\.is-idle \.wd-rich-group/.test(read('01d-styles-paper-rich.js'))
      && read('20c-quick-jump.js').includes("add('cite-here', tr('quickJump.insertCitationCurrentSection')") && read('20c-quick-jump.js').includes("add('open-refs', tr('quickJump.openReferencePool')") && read('20c-quick-jump.js').includes("add('zotero-sync', tr('lib.library.syncZoteroCollections')"))
  check('左右栏开关：无竖轨、栏头无折叠箭头；开合统一由边界把手负责（位置恒定 / chevron 反向 / 无按下态 / aria-expanded / 快捷键）',
    !/wd-rail|wd-rail-u|wd-rail-expand|wd-lib-cat-rail|wd-pane-collapse/.test(read('01b-styles-panels.js') + read('01c-styles-notes-board.js') + read('01d-styles-paper-rich.js'))
      && !/renderRail|renderPaneCollapseBtn/.test(read('19a-render-shell.js') + read('19b-render-outline.js'))
      // 旧的面板图标开关与专注边缘把手全部下线
      && !/renderPaneToggle|libLeftPaneToggle|libRightPaneToggle|renderFocusEdges|boardGateBar|wd-org-gate-bar/.test(
        read('18d-render-actions.js') + read('19a1-render-shell.js') + read('19q-editor-chrome.js') + read('19na-board-plan-rich.js')
        + read('19n-organize-board.js') + read('19e-render-library.js') + read('19e1-render-library.js') + read('19e2-render-library.js')
        + read('19e3-render-library.js') + read('19ze1-library-chats.js') + read('01a-styles.js') + read('01c-styles-notes-board.js') + read('01d-styles-paper-rich.js'))
      && !/wd-pane-toggle/.test(read('01a-styles.js') + read('01d-styles-paper-rich.js'))
      // 边界把手本体
      && /function renderPaneEdge\(side, opts = \{\}\)/.test(read('19i-pane-resize.js'))
      && /const icon = isLeft === open \? 'left' : 'right'/.test(read('19i-pane-resize.js'))
      && /'aria-expanded': String\(open\)/.test(read('19i-pane-resize.js'))
      && /⌥⌘\$\{key\}/.test(read('19i-pane-resize.js'))
      && /const PANE_EDGE_DRAG_SLOP = 3/.test(read('19i-pane-resize.js'))
      && /function startPaneEdgeGesture\(e, dragSide(?:, onDragStart)?\)/.test(read('19i-pane-resize.js'))
      // 位置恒定：开着骑分隔条、收起贴边缘
      && /const edge = opts\.edge === false \? null : renderPaneEdge\(side === 'ai' \? 'right' : side, \{ onSplit: true, dragSide: side \}\)/.test(read('19i-pane-resize.js'))
      && /showLeft \? \[renderOutlinePane\(\), renderPaneSplitter\('left'\)\] : renderPaneEdge\('left'\)/.test(read('19a1-render-shell.js'))
      && /showLeft \? \[renderBodyOutlineNav\(\), renderPaneSplitter\('left'\)\] : renderPaneEdge\('left'\)/.test(read('19r1-body-flow.js'))
      && /showLeft \? \[boardOutlineCol\(\), renderPaneSplitter\('left'\)\] : renderPaneEdge\('left'\)/.test(read('19n1-organize-board.js'))
      // 样式：竖胶囊 24×44、命中区外扩、无按下态高亮
      && /\.wd-pane-edge \{[^}]*width: 24px; height: 44px;[^}]*border-radius: 999px/.test(read('01a-styles.js'))
      && /\.wd-pane-edge::before \{[^}]*top: -2px; right: -2px; bottom: -2px; left: -2px/.test(read('01a-styles.js'))
      && !/\.wd-pane-edge\.on\b|\.wd-pane-edge\[aria-pressed/.test(read('01a-styles.js') + read('01d-styles-paper-rich.js'))
      // 可拖栏缝统一视觉：四步骤 / 助手工作台 / 覆盖层助手共用整高强调线，悬停 / 聚焦 / 拖动中显现，骑把手时不再隐藏
      && /\.wd-split::after, \.wd-aw-st-split::after, \.wd-aw-resize::after \{[^}]*top: 0; bottom: 0;[^}]*background: var\(--wd-accent\); opacity: 0;/.test(read('01a-styles.js'))
      && /\.wd-split:hover::after, \.wd-split:focus-visible::after, \.wd-split\.is-resizing::after/.test(read('01a-styles.js'))
      && !/\.wd-split\.has-edge[^{]*::after/.test(read('01a-styles.js') + read('01d-styles-paper-rich.js'))
      && /seam\.classList\.add\('is-resizing'\)/.test(read('19i-pane-resize.js'))
      && /seam\.classList\.add\('is-resizing'\)/.test(read('19zf-ai-studio.js'))
      // 中栏工具栏与清单栏头两端不再放开关
      && !/renderPaneEdge|renderPaneToggle/.test(read('19q-editor-chrome.js') + read('19na-board-plan-rich.js'))
      && !/navToggle|libLeftPaneEdge|libRightPaneEdge/.test(read('19e1-render-library.js') + read('19e2-render-library.js') + read('19e3-render-library.js') + read('19ze1-library-chats.js'))
      && !/wd-rail/.test(read('19a1-render-shell.js') + read('19n1-organize-board.js') + read('19r1-body-flow.js') + read('19e-render-library.js')))
  // 第四批 · 表单与空态把话说清楚
  check('第四批 4.1：新建项目弹窗字段错误就近挂载（nameErr / zErr）+ 输入即清除 + 红框 aria-invalid',
    /dataset: \{ fieldErr: 'name' \}/.test(read('08-actions-projects.js')) && /dataset: \{ fieldErr: 'zotero' \}/.test(read('08-actions-projects.js'))
      && /setFieldErr\(nameInput, nameErr/.test(read('08-actions-projects.js')) && /setFieldErr\(existingSelect, zErr/.test(read('08-actions-projects.js'))
      && /aria-invalid/.test(read('08-actions-projects.js')) && /\.wd-field-err:empty \{ display: none/.test(read('01b-styles-panels.js')) && /\.wd-input\.is-invalid/.test(read('01b-styles-panels.js')))
  check('第四批 4.2：弹窗脏检查按当前值 vs 初值（isDirty），回到原值不再拦截关闭',
    /entry\.isDirty = \(\) =>/.test(read('05-modal.js')) && /const baseline = new Map\(\)/.test(read('05-modal.js'))
      && /m\.guard && m\.dirty && \(!\(typeof m\.isDirty === 'function'\) \|\| m\.isDirty\(\)\)/.test(read('05-modal.js')))
  check('写作设定移除：目标字数输入辅助、折叠区、浮层与相关死样式一并清理（旧字段只读保留）',
    !/function bindTargetWordsInput/.test(read('19n-organize-board.js')) && !/function boardPlanMetaDetails/.test(read('19n-organize-board.js'))
      && !readFamily('19na-board-plan-rich.js').includes('bindTargetWordsInput') && !readFamily('19na-board-plan-rich.js').includes('wd-plan-setpop')
      && !read('01d-styles-paper-rich.js').includes('.wd-plan-meta') && !read('01d-styles-paper-rich.js').includes('.wd-plan-setpop')
      && !read('01b-styles-panels.js').includes('.wd-plan-meta') && !read('04-state.js').includes('boardPlanSetPop'))
  check('第四批 4.4：文献空态有主按钮「同步 Zotero 集合」，与栏头「同步」共用 runRefSyncFromZotero',
    /function runRefSyncFromZotero/.test(read('19e3-render-library.js')) && /dataset: \{ refEmptySync: '1' \}/.test(read('19e3-render-library.js'))
      && /onClick: \(\) => runRefSyncFromZotero\(syncBtn\)/.test(read('19e3-render-library.js')) && /emptyState\(\{/.test(read('19e3-render-library.js')))
  check('第四批 4.5：章节标题上限 60 字（CHAPTER_TITLE_MAX + chapterTitleLen），就地改名有计数器并拒绝超限提交，其余入口同步上限',
    /const CHAPTER_TITLE_MAX = 60/.test(read('01-constants.js')) && /const chapterTitleLen = /.test(read('01-constants.js'))
      && /chapterTitleLen\(next\) > CHAPTER_TITLE_MAX\) return false/.test(read('13-actions-outline.js'))
      && /wd-node-edit-count/.test(read('19b-render-outline.js')) && /if \(paintCount\(\)\) return; close\(true\)/.test(read('19b-render-outline.js'))
      && /maxLength: CHAPTER_TITLE_MAX/.test(read('19n-organize-board.js')) && /maxlength: String\(CHAPTER_TITLE_MAX\)/.test(read('19q-paper-flow.js')))
  check('大纲行内层级：正文主层，笔记 / 批注共用细左线 + 极淡底并按色相区分（批注不再是亮蓝块），文献夹注更小更轻；样式只保留一套 A6 定义',
    /\.wd-plan-rich-mount \.wd-rd-note,[\s\S]*?\.wd-plan-static \.wd-rd-anno,[\s\S]*?padding: 0 var\(--wd-s-u5\) 0 var\(--wd-s-u6\);/.test(read('01d-styles-paper-rich.js'))
      && /\.wd-plan-rich-mount \.wd-rd-anno,[\s\S]*?box-shadow: inset 2px 0 0 color-mix\(in srgb, var\(--wd-accent\) 46%, transparent\);/.test(read('01d-styles-paper-rich.js'))
      && /\.wd-plan-rich-mount \.wd-rd-cite,[\s\S]*?font-size: \.84em;[\s\S]*?background: color-mix\(in srgb, var\(--wd-text\) 4%, transparent\);/.test(read('01d-styles-paper-rich.js'))
      && !/\.wd-plan-rich-mount \.wd-rd-note\s*\{[^}]*text-decoration-line: underline/.test(read('01d-styles-paper-rich.js')) && (read('01d-styles-paper-rich.js').match(/\.wd-plan-rich-mount \.wd-rd-anno,\n\.wd-plan-static \.wd-rd-anno \{/g) || []).length === 1
      && !/::before\s*\{[^}]*background: var\(--wd-comment\)/.test(read('01d-styles-paper-rich.js')))
  check('第四批 4.7：改名 toast 带「撤销」写回旧标题；长文案 toast 限宽 + 任意处折行 + 行高 1.5',
    /label: tr\('common\.undo'\)/.test(read('19b-render-outline.js')) && /h2\.node\.title = oldTitle/.test(read('19n-organize-board.js'))
      && /label: tr\('common\.undo'\)/.test(read('19n-organize-board.js'))
      && /overflow-wrap: anywhere; line-height: 1\.5/.test(read('01b-styles-panels.js')) && /max-width: min\(70vw, 520px\)/.test(read('01b-styles-panels.js')))
  // 第五批 · 质感收敛
  check('第五批 5.1：选中态统一为「浅蓝底 + 2px 墨蓝描边」（--wd-sel-bg / --wd-sel-ring），章节行 / 列表项 / 页签 / 步骤条同一符号',
    /--wd-sel-bg: var\(--wd-accent-soft\)/.test(read('01a-styles.js')) && /--wd-sel-ring: var\(--wd-accent\)/.test(read('01a-styles.js'))
      && /\.wd-node-row\.active \{ background: var\(--wd-sel-bg\); box-shadow: inset 0 0 0 2px var\(--wd-sel-ring\); \}/.test(read('01a-styles.js'))
      && /\.wd-listitem\.active, \.wd-listitem\.active\.selected \{ background: var\(--wd-sel-bg\); box-shadow: inset 0 0 0 2px var\(--wd-sel-ring\); \}/.test(read('01a-styles.js'))
      && /\.wd-tree \.wd-node-row\.active \{ background: var\(--wd-sel-bg\); box-shadow: inset 0 0 0 2px var\(--wd-sel-ring\); \}/.test(read('01d-styles-paper-rich.js'))
      && /\.wd-mat-tab\.on \{ background: var\(--wd-sel-bg\);[\s\S]*?box-shadow: inset 0 0 0 2px var\(--wd-sel-ring\); \}/.test(read('01b-styles-panels.js'))
      && /\.wd-flowseg-btn\.on \{ background: var\(--wd-sel-bg\); box-shadow: inset 0 0 0 2px var\(--wd-sel-ring\);/.test(read('01d-styles-paper-rich.js'))
      && !/inset [23]px 0 0 var\(--wd-accent\)/.test(read('01a-styles.js') + read('01b-styles-panels.js') + read('01c-styles-notes-board.js') + read('01d-styles-paper-rich.js')))
  check('第五批 5.2：工具行固定主次槽位——② AI 写作 / ③ AI 起草 / ④ AI 审读是主按钮，章节正文与版本提交降为描边；顶行文字按钮统一由 buildDocActionBtn 产出',
    /function buildDocActionBtn\(opts\)/.test(read('19q-editor-chrome.js'))
      && /buildDocActionBtn\(\{[\s\S]*?tone: 'secondary'[\s\S]*?className: 'wd-commit-btn'/.test(read('19q-editor-chrome.js'))
      && /buildDocActionBtn\(\{[\s\S]*?tone: 'secondary'[\s\S]*?className: 'wd-plan-goto-btn'/.test(read('19na-board-plan-rich.js'))
      && /buildDocActionBtn\(\{[\s\S]*?tone: 'primary'[\s\S]*?className: 'wd-plan-aiw-btn wd-ai-trigger'/.test(read('19na3-board-plan-rich.js'))
      && /buildDocActionBtn\(\{[\s\S]*?tone: 'primary'[\s\S]*?className: 'wd-ai-trigger'/.test(read('19k-ai-popover.js'))
      && /buildDocActionBtn\(\{[\s\S]*?tone: 'primary'[\s\S]*?className: 'wd-ai-trigger wd-body-ai-trigger'/.test(read('15a-actions-ai-p1.js'))
      && !/class: 'wd-btn wd-btn-sm wd-commit-btn'/.test(read('19q-editor-chrome.js'))
      && !/wd-plan-setting-btn/.test(read('19na-board-plan-rich.js'))
      && !/class: 'wd-btn wd-btn-sm wd-btn-primary wd-ai-trigger'/.test(read('19k-ai-popover.js'))
      && !/class: 'wd-btn wd-btn-sm wd-btn-primary wd-ai-trigger wd-body-ai-trigger'/.test(read('15a-actions-ai-p1.js')))
  check('顶行按钮同一外观：.wd-doc-btn 统一字号 / 内边距 / 颜色，.wd-app .wd-btn 显式取文字色（不再随全稿底栏变浅），写作设定已移除，紧凑密度不缩小顶行按钮',
    /\.wd-doc-toolbar \.wd-doc-btn \{[^}]*height: 24px;[^}]*font-size: var\(--wd-fs-pane\);[^}]*color: var\(--wd-text\);/.test(read('01d-styles-paper-rich.js'))
      && /\.wd-doc-toolbar \.wd-doc-btn\.wd-btn-primary \{[^}]*color: var\(--wd-on-accent\);/.test(read('01d-styles-paper-rich.js'))
      && /\.wd-app \.wd-btn \{ color: var\(--wd-text\); \}/.test(read('01a-styles.js'))
      && !/\.wd-plan-setting-btn\.has-value \{/.test(read('01d-styles-paper-rich.js'))
      && /\.wd-root\[data-density="compact"\] \.wd-btn:not\(\.wd-doc-btn\)/.test(read('01d-styles-paper-rich.js'))
      && /\.wd-root\[data-density="compact"\] \.wd-btn-sm:not\(\.wd-doc-btn\)/.test(read('01d-styles-paper-rich.js')))
  check('右栏页签三视图统一：② 大纲 / ③ 章节 / ④ 全稿共用同一套页签样式（同高、同字号、同选中浅蓝底 + 2px 墨蓝描边，不带图标），章节与全稿不再覆盖选中态',
    !/\.wd-materials \.wd-mat-tab/.test(read('01d-styles-paper-rich.js'))
      && !/\.wd-board-side \.wd-mat-tabs/.test(read('01d-styles-paper-rich.js'))
      && /\.wd-mat-tabs \{[^}]*margin: 0 var\(--wd-s-3\) var\(--wd-s-u6\)/.test(read('01b-styles-panels.js'))
      && /\.wd-mat-tab\.on \{[^}]*background: var\(--wd-sel-bg\);/.test(read('01b-styles-panels.js'))
      && !/icon \? ic\(icon, 12\)/.test(read('19d-render-materials.js'))
      && !/icon \? ic\(icon, 12\)/.test(read('19r-body-flow.js')))
  check('5.3：④ 右栏面板头显示当前页签名「注释 / 引用」+ 对象芯片「全稿」，页签为 注释 / 引用（规范检查迁入总览）',
    /scope: tr\('nav\.stepBody'\)/.test(read('19r-body-flow.js')) && /title: tab === 'cites' \? tr\('lib\.material\.citations'\) : tr\('editor\.notes'\)/.test(read('19r-body-flow.js'))
      && /btn\('cites', tr\('lib\.material\.citations'\), refsN, false/.test(read('19r-body-flow.js')) && /editor\.rightPaneNotesCitations/.test(read('19r-body-flow.js'))
      && !/对话'/.test(read('19r-body-flow.js'))
      && /tabBtn\('checks', tr\('review\.checks2'\)/.test(read('20d-project-overview.js')))
  check('第五批 5.4：审读成果卡状态是无边框灰字，动作按钮加描边（border: var(--wd-border)）',
    /\.wd-aw-item-state \{ flex: none; padding: 0; border-radius: 0; background: transparent; color: var\(--wd-text3\);/.test(read('01d-styles-paper-rich.js'))
      && /\.wd-aw-mini-btn \{ [^}]*border: 1px solid var\(--wd-border\);/.test(read('01d-styles-paper-rich.js'))
      && !/\.wd-aw-item-state \{ flex: none; padding: 0 var\(--wd-s-u5\); border-radius: 999px;/.test(read('01d-styles-paper-rich.js')))
  check('第五批 5.5：纸面点阵底纹透明度降到原值一半（浅 .028/.02、深 .025/.018）',
    /radial-gradient\(rgba\(58, 45, 25, \.028\) 1px/.test(read('01a-styles.js')) && /radial-gradient\(rgba\(58, 45, 25, \.02\) 1px/.test(read('01a-styles.js'))
      && /radial-gradient\(rgba\(236, 232, 225, \.025\) 1px/.test(read('01a-styles.js')) && /radial-gradient\(rgba\(236, 232, 225, \.018\) 1px/.test(read('01a-styles.js'))
      && !/\.055\) 1px/.test(read('01a-styles.js')))
  {
    // 5.6 对比度守卫：从 01a 的明暗两套令牌取色值，按 WCAG 相对亮度公式校验（不用截图像素）
    const one = read('01a-styles.js')
    const parseTok = block => { const o = {}; for (const m of block.matchAll(/--wd-([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})/g)) o[m[1]] = m[2]; return o }
    const darkTok = parseTok(one.match(/const WD_DARK_TOKENS = `([\s\S]*?)`/)[1])
    const iText = one.indexOf('--wd-text: #24211D')
    const lightTok = parseTok(one.slice(iText - 900, iText + 1400))
    const lum = hex => { const c = [0, 2, 4].map(k => parseInt(hex.slice(1 + k, 3 + k), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] }
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
    const pairs = []
    for (const [name, t] of [['浅色', lightTok], ['深色', darkTok]]) {
      for (const fg of ['text', 'text2', 'text3', 'accent', 'comment', 'ok', 'error']) {
        for (const bg of ['bg', 'bg1']) if (t[fg] && t[bg]) pairs.push([name + ' ' + fg + '/' + bg, ratio(t[fg], t[bg])])
      }
      if (t['on-accent'] && t.accent) pairs.push([name + ' on-accent/accent', ratio(t['on-accent'], t.accent)])
    }
    const weak = pairs.filter(p => p[1] < 4.5).map(p => p[0] + '=' + p[1].toFixed(2))
    check('第五批 5.6 对比度守卫：明暗两套基础令牌（text/text2/text3/accent/comment/ok/error 对 bg / bg1 + 主按钮文字对 accent）全部 ≥ 4.5:1',
      pairs.length === 30 && weak.length === 0, weak)
    check('第五批 5.6：视觉规范写明对比度条款（正文与界面文字 ≥ 4.5:1、大字 ≥ 3:1、按令牌计算值守卫）',
      /对比度\*\*：正文与界面文字对所在表面 ≥ 4\.5:1/.test(fs.readFileSync(path.join(root, 'docs', '视觉规范.md'), 'utf8'))
        && /不用截图像素/.test(fs.readFileSync(path.join(root, 'docs', '视觉规范.md'), 'utf8')))
  }
  check('真机核查修复：快捷键帮助行用独立类名 .wd-shortcut-help-row，不再与设置面板的 .wd-shortcut-row（grid 两列）冲突',
    /\.wd-shortcut-help-row \{ display: flex;/.test(read('01a-styles.js')) && !/\.wd-shortcut-row \{/.test(read('01a-styles.js'))
      && /\.wd-shortcut-help-row > span \{ flex: 1; min-width: 0; \}/.test(read('01a-styles.js'))
      && !/wd-shortcut-row/.test(read('20b-shortcuts.js')) && /wd-shortcut-help-row is-taken/.test(read('20b-shortcuts.js'))
      && /\.wd-shortcut-row \{ display: grid;/.test(read('01d-styles-paper-rich.js')))
  check('真机核查修复：助手工作区无会话但任务在跑时显示进行中状态（data-aw-busy-first），不显示「从当前写作步骤开始」',
    /else if \(!session && st\.busy\) \{/.test(read('19z6-ai-dock-side.js')) && /awBusyFirst: '1'/.test(read('19z6-ai-dock-side.js'))
      && /assistantV2BusyText\(\) \|\| tr\('awsp\.assistantIsWorking'\)/.test(read('19z6-ai-dock-side.js')))
  check('文献池为空 / 无引用的文案统一指向 ① 素材 › 文献 ›「同步 Zotero 集合」，不再写不存在的「笔记视图的引用」',
    !/笔记」视图的「引用」/.test(read('12b-cite-picker.js') + read('14-actions-materials.js') + read('19ua-rich-pops.js') + read('19ua1-rich-pops.js') + read('19d-render-materials.js') + read('19r-body-flow.js') + read('19r2-body-cites.js'))
      && /editor\.referencePoolIsEmptyGo/.test(read('12b-cite-picker.js')) && /editor\.referencePoolIsEmptyGo/.test(read('19ua-rich-pops.js'))
      && /rich\.referencePoolIsEmptyGo/.test(read('19ua1-rich-pops.js')) && read('14-actions-materials.js').includes('lib.material.referencePoolIsEmptyGo')
      && /title: tr\('editor\.noReferencesCitedManuscriptYet'\)/.test(read('19r2-body-cites.js')))
}

{
  // 详情删除笔记会返回服务端解除关联后的大纲；删除前必须先 flushSave，否则覆盖本地未落盘编辑
  const a = read('19g-render-lib-detail.js')
  const fn = (a.match(/async function deleteNoteFromDetail\(\)[\s\S]*?\n    \}/) || [''])[0]
  check('详情删除笔记前先 flushSave，失败则中止（不覆盖本地大纲未保存修改）',
    /flushSave\(\)/.test(fn) && fn.indexOf('flushSave()') < fn.indexOf('deleteNoteRequest'),
    fn.slice(0, 400))
  // 弹出菜单延时注册监听前必须确认菜单仍处于打开态，避免关闭后把监听器挂回泄漏
  const shell = read('19a-render-shell.js')
  check('openMenu 延时注册全局监听前校验菜单仍打开（关闭/重开不泄漏监听）',
    /if \(menu\.isConnected === false \|\| S\.transient\.menuCloser !== closer\) return/.test(shell)
      && /const closer = \(\) => \{/.test(shell),
    shell.slice(shell.indexOf('setTimeout(() => {\n        // 延时注册'), shell.indexOf('setTimeout(() => {\n        // 延时注册') + 220))
}

{
  // 修订历史恢复前先落盘本地草稿；保存失败返回 false 时 modal 必须中止恢复
  const modal = read('05-modal.js')
  const g1 = read('19g1-render-lib-detail.js')
  check('修订历史恢复前先 flush 本地草稿，保存失败则中止恢复（笔记历史 + 章节历史共用）',
    /const ready = await spec\.beforeRestore\(\)/.test(modal)
      && /if \(ready === false\) throw new Error\(/.test(modal)
      && /beforeOpen: \(\) => flushLibDetailNote\(\)/.test(g1)
      && /beforeRestore: \(\) => flushLibDetailNote\(\)/.test(g1),
    { modal: modal.slice(modal.indexOf('const ready'), modal.indexOf('const ready') + 260), g1: g1.slice(g1.indexOf('confirmTitle'), g1.indexOf('confirmTitle') + 320) })
  // 文献筛选浮层支持 Esc 关闭，且监听与 mousedown 成对注册 / 移除
  const lib = read('19e-render-library.js')
  check('文献筛选浮层：Esc 关闭并成对注册 / 移除 keydown 监听',
    /function libFilterPopKey\(e\)/.test(lib)
      && /document\.addEventListener\('keydown', libFilterPopKey, true\)/.test(lib)
      && /document\.removeEventListener\('keydown', libFilterPopKey, true\)/.test(lib)
      && !/function usageBadges\(/.test(lib))

  // 详情切换 / 摘要刷新前必须把当前草稿再落盘；卸载时清 Zotero 预取排队定时器
  const gMain = read('19g-render-lib-detail.js')
  const g2 = read('19g2-render-lib-detail.js')
  const openFn = (gMain.match(/async function openLibDetail[\s\S]*?\n    \}\n/) || [''])[0]
  const sumFn = (g2.match(/const runSummary = async[\s\S]*?\n      \}/) || [''])[0]
  check('详情切换等待全文后再落盘一次（期间新输入不丢）；AI 摘要刷新前先落盘且归档时不调用',
    (openFn.match(/await flushLibDetailNote\(\)/g) || []).length >= 2
      && /await flushLibDetailNote\(\)/.test(sumFn)
      && /if \(archived\)/.test(sumFn),
    { flushCount: (openFn.match(/await flushLibDetailNote\(\)/g) || []).length, sumFn })
  const mountSrc = read('21-mount.js')
  check('卸载清理 Zotero 媒体预取排队定时器与待取队列',
    /clearTimeout\(S\.transient\.zoteroPrefetchTimer\)/.test(mountSrc)
      && /S\.transient\.zoteroPrefetchPending\.length = 0/.test(mountSrc),
    mountSrc.slice(mountSrc.indexOf('zoteroPrefetchTimer') - 80, mountSrc.indexOf('zoteroPrefetchTimer') + 160))
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient paper ok（${total} 项）`)