// 回归测试（纯 Node）：提纲版本客户端逻辑（原因标签、默认命名、对比弹窗渲染、菜单接入）。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sharedSources } from './shared-source.mjs'
import { trZh } from './i18n-zh-test-util.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = f => fs.readFileSync(path.join(root, 'src', 'client', f), 'utf8')
const src = sharedSources(root).join('\n') + '\n' + read('16c-plan-versions.js') + `
  return { planVerReasonKey, planVerReasonBadgeClass, planVerDefaultManualName, planVerChapterTitle, openPlanVersionCompareModal }
`
const S = { data: { project: { id: 'p1' }, planVersions: [], planRevision: 2, outline: [{ id: 'c1', title: '第一章', children: [{ id: 'c1s', title: '子节', children: [] }] }] }, ui: {}, transient: {} }
const modals = []
function findChapter(nodes, id) {
  for (const n of nodes || []) {
    if (!n) continue
    if (n.id === id) return { node: n }
    const hit = findChapter(n.children || [], id)
    if (hit) return hit
  }
  return null
}
function h(tag, props, ...children) {
  const flat = []
  const push = c => { if (Array.isArray(c)) c.forEach(push); else if (c !== null && c !== undefined && c !== false) flat.push(c) }
  children.forEach(push)
  const node = { tag, props: props || {}, children: flat }
  node.appendChild = c => { node.children.push(c); return c }
  node.replaceChildren = (...c) => { node.children.length = 0; c.forEach(x => node.children.push(x)) }
  node.classList = { add() {}, toggle() {}, remove() {} }
  return node
}
const factory = new Function('S', 'tr', 'findChapter', 'h', 'ic', 'showModal', 'emptyState', 'vcmpSegNodes', src)
const api = factory(
  S, trZh, findChapter, h, () => ({}),
  opts => { modals.push(opts) },
  opts => ({ tag: 'empty', props: opts }),
  (segs, side) => segs.filter(op => op.t !== (side === 'old' ? 'add' : 'del')).map(op => op.s + '|' + side).join(''),
)

let fails = 0, total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

check('手动 / 自动 / AI / 旧整书原因标签', api.planVerReasonKey({ reason: 'manual' }) === 'planver.reasonManual' && api.planVerReasonKey({ reason: 'before-ai-apply' }) === 'planver.reasonBeforeAi' && api.planVerReasonKey({ reason: 'ai-apply' }) === 'planver.reasonAi' && api.planVerReasonKey({ reason: 'legacy' }) === 'planver.reasonLegacy' && api.planVerReasonKey({ reason: 'x' }) === 'planver.reasonAuto')
check('徽章样式：AI 应用高亮、自动警示、手动普通', api.planVerReasonBadgeClass({ reason: 'ai-apply' }) === 'wd-badge wd-badge-accent' && api.planVerReasonBadgeClass({ reason: 'before-restore' }) === 'wd-badge wd-badge-warn' && api.planVerReasonBadgeClass({ reason: 'manual' }) === 'wd-badge')
const list = [
  { id: '1', reason: 'manual', legacy: false }, { id: '2', reason: 'manual', legacy: false },
  { id: '3', reason: 'before-ai-apply', legacy: false }, { id: '4', reason: 'manual', legacy: true }, { id: '5', reason: 'legacy', legacy: true },
]
check('手动版本默认名称只数独立手动版本', api.planVerDefaultManualName(list) === '提纲版本 3', api.planVerDefaultManualName(list))
check('章节标题查找支持子节与缺失兜底', api.planVerChapterTitle('c1s') === '子节' && api.planVerChapterTitle('nope') === '')

api.openPlanVersionCompareModal({
  baseLabel: '版本一', otherLabel: '当前提纲',
  diffs: [{
    chapterId: 'c1', status: 'changed',
    rows: [{ kind: 'change', a: 0, b: 0, aText: '旧提纲文字。', bText: '新提纲文字。', segs: [{ t: 'same', s: '提纲文字。' }, { t: 'add', s: '新' }] }],
    atoms: { kept: 1, moved: 0, added: 0, removed: 1, addedLabels: [], removedLabels: ['笔记 n2'] },
    metaChanged: false,
  }],
})
const modal = modals[modals.length - 1]
const dump = JSON.stringify(modal && modal.content)
check('对比弹窗打开并显示基准/对比标题', !!modal && modal.title === '对比提纲版本')
check('对比弹窗显示章节标题与差异行文字', /第一章/.test(dump) && /提纲文字。/.test(dump) && /old/.test(dump) && /new/.test(dump))
check('对比弹窗单独提示素材块保留 / 缺失', /素材块：保留 1/.test(dump) && /缺失素材块：笔记 n2/.test(dump))
api.openPlanVersionCompareModal({ baseLabel: 'a', otherLabel: 'b', diffs: [] })
const emptyModal = modals[modals.length - 1]
check('无差异时显示空状态', JSON.stringify(emptyModal.content).includes('两版提纲没有差异'))

const menuSrc = read('19ub1-rich-tools.js')
check('② 的 ⋯ 菜单接入「保存提纲版本」「提纲版本历史」', menuSrc.includes("tr('planver.menuSave')") && menuSrc.includes("tr('planver.menuHistory')") && menuSrc.includes('openPlanVersionSaveDialog()') && menuSrc.includes('openPlanVersionsModal()'))
check('版本历史抽屉提供提纲版本入口', read('19f-render-history.js').includes('openPlanVersionsModal()'))
check('恢复提纲版本后释放规划编辑器并刷新', read('16c-plan-versions.js').includes('boardPlanResetEditors()') && read('16c-plan-versions.js').includes('releaseLiveRichChapterEditors()'))

if (fails) { console.error(`\n${fails} / ${total} 项失败`); process.exit(1) }
console.log(`\nclient plan versions ok (${total} checks)`)
