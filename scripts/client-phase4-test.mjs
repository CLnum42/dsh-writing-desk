// 回归测试（纯 Node，无需浏览器）：第 4 期的纯函数——导出范围选择、范围内引用检查、历史版本的筛选与比对选择。
//
// 与 client-outline-test.mjs 同样的做法：直接加载 src/client 下的源码，注入最小桩件后调用真实函数。
// 依赖 DOM 的部分（弹窗、通知、菜单、窄窗口）不在这里覆盖，需要在真实窗口里实测。
//
// 运行：node scripts/client-phase4-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sharedSources } from './shared-source.mjs'
import { trZh } from './i18n-zh-test-util.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = f => fs.readFileSync(path.join(root, 'src', 'client', f), 'utf8')
const shared = () => sharedSources(root).join('\n')

const ch = (id, extra = {}) => ({ id, title: id, draft: '', requirement: '', targetWords: 0, noteIds: [], fileIds: [], refKeys: [], children: [], ...extra })

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

/* ── 导出：范围内引用检查 / 范围选择 ── */
{
  const src = shared() + '\n' + read('02-dom.js') + '\n' + read('04b-revision-core.js') + '\n' + read('17-actions-export.js') + `
    return { clientIssues, scopeChapters, subtreeIds, cloneNodes }
  `
  const S = {
    data: {
      project: { id: 'p_test', name: '测试项目', citationStyle: 'gb7714' },
      refs: [{ key: 'A' }, { key: 'B' }],
      reviewList: { schema: 1, items: {} },
      outline: [
        ch('a', { draft: '引 [[cite:A]] 与 [[cite:B, C]]，缺 [[cite:X]] 又缺 [[cite:X]]' }),
        ch('b', { draft: '[[cite:B]]', refKeys: ['A'] }),
        ch('c', { children: [ch('c1', { draft: '[[cite:Y]]' })] }),
      ],
    },
    ui: { selectedChapterId: null },
  }
  const api = new Function('S', 'tr', src)(S, trZh)

  const all = api.clientIssues()
  check('clientIssues 整书：缺失 3（C、X、Y）+ 未分配 1（B 不在 b 章的可引文献里），重复出现不重复计数', all.missing === 3 && all.unassigned === 1 && all.total === 4 && all.details.length === 4, all)
  const scoped = api.clientIssues([S.data.outline[0]])
  check('clientIssues 范围：只统计所选章节', scoped.missing === 2 && scoped.unassigned === 0 && scoped.total === 2, scoped)
  check('clientIssues 详情带章节名与键', scoped.details.length === 2 && scoped.details.every(d => d.includes('a') && /C|X/.test(d)), scoped.details)
  const comboCh = ch('combo', { draft: '合引 [[cite:A, B]]，一篇也不欠分配。', refKeys: ['A,B'] })
  const comboIss = api.clientIssues([comboCh])
  check('clientIssues 兼容旧合引整串 refKeys：A、B 都已分配，不误报未分配', comboIss.total === 0 && comboIss.unassigned === 0, comboIss)

  check('scopeChapters 空范围返回 null（整书）', api.scopeChapters(null) === null && api.scopeChapters([]) === null && api.scopeChapters(undefined) === null)
  const sel = api.scopeChapters(['c'])
  check('scopeChapters 选中章节连同子章节', sel.length === 1 && sel[0].id === 'c' && sel[0].children.length === 1 && sel[0].children[0].id === 'c1', sel)
  check('scopeChapters 返回副本而不是原节点', sel[0] !== S.data.outline[2] && sel[0].children[0] !== S.data.outline[2].children[0])
  sel[0].children[0].draft = '改过了'
  check('scopeChapters 副本改动不影响原大纲', S.data.outline[2].children[0].draft === '[[cite:Y]]')
  const sub = api.scopeChapters(['c1'])
  check('scopeChapters 只勾选子章节时提升为导出范围顶层并保留其子树', sub.length === 1 && sub[0].id === 'c1' && sub[0] !== S.data.outline[2].children[0], sub)
  check('scopeChapters 多个顶层按大纲顺序', api.scopeChapters(['c', 'a']).map(n => n.id).join(',') === 'a,c')
  check('scopeChapters 顶层与被提升的子章节按大纲顺序', api.scopeChapters(['c1', 'a']).map(n => n.id).join(',') === 'a,c1')

  check('subtreeIds 含自身与全部后代', api.subtreeIds(S.data.outline[2]).join(',') === 'c,c1')
  const cloned = api.cloneNodes(S.data.outline)
  cloned[0].title = '改了'
  check('cloneNodes 深拷贝', S.data.outline[0].title === 'a' && cloned.length === 3 && cloned[2].children[0].id === 'c1')
}

/* ── 历史版本：自动/手动筛选、比对选择 ── */
{
  const src = read('19f-render-history.js') + `
    return { isAutoVersion, toggleVersionPick }
  `
  const S = { data: { versions: [{ id: 'v1' }, { id: 'v2' }, { id: 'v3' }] }, transient: { versionPicks: [] } }
  let renders = 0
  const regions = []
  const toasts = []
  const api = new Function('S', 'render', 'refreshRegions', 'toast', 'tr', src)(S, () => { renders++ }, names => { renders++; regions.push(names) }, m => toasts.push(m), trZh)

  check('isAutoVersion：before* 为自动，提交/手动/无 reason 为正式记录', api.isAutoVersion({ reason: 'before-generate' }) === true && api.isAutoVersion({ reason: 'before-restore' }) === true && api.isAutoVersion({ reason: 'commit' }) === false && api.isAutoVersion({ reason: 'manual' }) === false && api.isAutoVersion({}) === false)

  api.toggleVersionPick('v1', true)
  api.toggleVersionPick('v2', true)
  check('toggleVersionPick 可以选两个', S.transient.versionPicks.join(',') === 'v1,v2', S.transient.versionPicks)
  api.toggleVersionPick('v3', true)
  check('toggleVersionPick 第三个被拒绝并提示', S.transient.versionPicks.join(',') === 'v1,v2' && toasts.length === 1, { picks: S.transient.versionPicks, toasts })
  api.toggleVersionPick('v1', false)
  check('toggleVersionPick 取消选择', S.transient.versionPicks.join(',') === 'v2', S.transient.versionPicks)
  api.toggleVersionPick('v2', false)
  check('toggleVersionPick 取消不存在的 id 不报错', S.transient.versionPicks.length === 0 && toasts.length === 1, S.transient.versionPicks)
  check('toggleVersionPick 每次改动后只重绘历史分区', renders === 5 && regions.length === 5 && regions.every(n => n.join() === 'history'), { renders, regions })
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nclient phase4 ok（${total} 项）`)
