// 回归测试（纯 Node，不连 Zotero）：笔记采纳与主题层。
//
// 覆盖：
//   1) 候选池 listZoteroCandidates：按条目抓取、整形、标出已导入、逐条报错；
//   2) 采纳 adoptZoteroNotes：只入库勾选的候选、带主题、重复采纳不产生重复、已存在的不覆盖；
//   3) writeDrafts 的 pick / updateExisting 语义；
//   4) 主题层 topics.js：规范化、未知 id 丢弃、删除主题后从笔记上剥离。
//
// 运行：node scripts/zotero-adopt-test.mjs
import {
  collectAnnotationDrafts,
  writeDrafts,
  listZoteroCandidates,
  adoptZoteroNotes,
  importZoteroNotes,
} from '../src/zotero-sync.js'
import { sanitizeTopicList, validTopicIds, stripUnknownTopics, noteTopics, sanitizeTopicOrder, pruneTopicOrder, UNCLASSIFIED_KEY } from '../src/topics.js'

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

/* ── 假 store / 假 zotero ── */
function fakeStore(refs, notes = []) {
  const state = { notes: notes.map(n => ({ ...n })), refs, touched: 0 }
  return {
    state,
    getNotes: () => state.notes,
    saveNotes: (_id, next) => { state.notes = next },
    getRefs: () => state.refs,
    touchProject: () => { state.touched++ },
    withProject: async (_id, fn) => fn(),
  }
}

const REFS = [
  { key: 'ITEM1', title: '访谈闵福德', shortTitle: '访谈' },
  { key: 'ITEM2', title: '红楼梦译本比较' },
  { key: 'ITEM3', title: '空条目' },
]

const ANNOTATIONS = {
  ITEM1: [
    { id: 'A1', type: 'highlight', content: '我是霍克思教授唯一的学生。', color: '#ffd400', page: 2, parentKey: 'ATT1' },
    { id: 'A2', type: 'highlight', content: '翻译是一种再创造。', color: '#2ea8e5', page: 5, parentKey: 'ATT1' },
    { id: 'A3', type: 'note', content: '<p>自己的读书笔记</p>', parentKey: 'ITEM1' },
    { id: 'A4', type: 'image', content: '忽略我' },
  ],
  ITEM2: [
    { id: 'B1', type: 'highlight', content: '语料库方法可以量化风格。', color: '#ff6666', page: 11 },
  ],
  ITEM3: [],
}

const fakeZotero = {
  async getAnnotations(itemKey) {
    if (itemKey === 'BOOM') throw new Error('MCP 挂了')
    return ANNOTATIONS[itemKey] || []
  },
}

const project = { id: 'p_test', zotero: { libraryID: 1 } }

/* ── 1) 候选池 ── */
{
  const store = fakeStore(REFS)
  const r = await listZoteroCandidates(store, fakeZotero, project, {})
  check('候选池返回全部批注（跳过 image/ink）', r.candidates.length === 4, r.candidates.length)
  const a1 = r.candidates.find(c => c.annotationId === 'A1')
  check('候选带颜色 / 页码 / 类型 / 条目', a1 && a1.color === '#ffd400' && a1.page === 2 && a1.annotationType === 'highlight' && a1.itemKey === 'ITEM1', a1)
  check('候选 key 形如 itemKey::annotationId', a1 && a1.key === 'ITEM1::A1', a1 && a1.key)
  check('未导入的候选 noteId 为空', a1 && a1.noteId === null, a1 && a1.noteId)
  const a3 = r.candidates.find(c => c.annotationId === 'A3')
  check('Zotero 笔记型批注 kind 为 zotero-note', a3 && a3.kind === 'zotero-note', a3 && a3.kind)
  const item1 = r.items.find(i => i.key === 'ITEM1')
  check('逐条目计数正确', item1 && item1.count === 3, item1)
  check('抓取失败会逐条报错而不是静默为空', (await listZoteroCandidates(fakeStore([{ key: 'BOOM', title: '坏条目' }]), fakeZotero, project, {})).items[0].error.includes('MCP 挂了'))
}

/* ── 2) 采纳 ── */
{
  const store = fakeStore(REFS)
  const r = await adoptZoteroNotes(store, fakeZotero, project, { keys: ['ITEM1::A1', 'ITEM2::B1', 'ITEM1::NOPE'], topics: ['tp_1', 'tp_2'] })
  check('只入库勾选的候选', r.added === 2 && store.state.notes.length === 2, { added: r.added, n: store.state.notes.length })
  check('勾选了但 Zotero 里找不到的计入 ignored', r.ignored === 1, r.ignored)
  const n1 = store.state.notes.find(n => n.source.annotationId === 'A1')
  check('采纳时打上主题', n1 && JSON.stringify(n1.topics) === JSON.stringify(['tp_1', 'tp_2']), n1 && n1.topics)
  check('入库笔记保留来源定位', n1 && n1.source.itemKey === 'ITEM1' && n1.source.color === '#ffd400' && n1.source.page === 2, n1 && n1.source)
  check('入库笔记有 id 与时间戳', n1 && typeof n1.id === 'string' && n1.createdAt && n1.updatedAt, n1 && n1.id)

  const again = await adoptZoteroNotes(store, fakeZotero, project, { keys: ['ITEM1::A1', 'ITEM2::B1'], topics: ['tp_9'] })
  check('重复采纳不产生重复笔记', again.added === 0 && again.skipped === 2 && store.state.notes.length === 2, again)
  check('重复采纳不会改已有笔记的主题', noteTopics(store.state.notes.find(n => n.source.annotationId === 'A1')).join() === 'tp_1,tp_2')
  check('空选择直接返回 0', (await adoptZoteroNotes(store, fakeZotero, project, { keys: [] })).added === 0)
}

/* ── 3) 已存在的笔记不被采纳覆盖 ── */
{
  const existing = {
    id: 'n_keep', title: '我自己改过的标题', content: '我自己改过的内容', kind: 'zotero-annotation', tags: [],
    source: { kind: 'zotero-annotation', itemKey: 'ITEM1', annotationId: 'A1', annotationType: 'highlight', page: 2, color: '#ffd400' },
    edited: true, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  }
  const store = fakeStore(REFS, [existing])
  const cand = await listZoteroCandidates(store, fakeZotero, project, { itemKeys: ['ITEM1'] })
  check('候选池标出已导入的候选', cand.candidates.find(c => c.annotationId === 'A1').noteId === 'n_keep')
  const r = await adoptZoteroNotes(store, fakeZotero, project, { keys: ['ITEM1::A1'] })
  check('采纳跳过已存在的笔记', r.added === 0 && r.skipped === 1, r)
  const kept = store.state.notes.find(n => n.id === 'n_keep')
  check('已存在笔记内容不被覆盖', kept.content === '我自己改过的内容' && kept.title === '我自己改过的标题', kept)
}

/* ── 4) writeDrafts 语义 ── */
{
  const store = fakeStore(REFS)
  const { drafts } = await collectAnnotationDrafts(fakeZotero, project, REFS)
  const onlyYellow = await writeDrafts(store, 'p_test', drafts, { pick: d => d.source.color === '#ffd400' })
  check('pick 过滤掉不采纳的草稿', onlyYellow.added === 1 && onlyYellow.ignored === drafts.length - 1, onlyYellow)
  const noUpdate = await writeDrafts(store, 'p_test', drafts, { updateExisting: false })
  check('updateExisting=false 时已有笔记一律跳过', noUpdate.added === drafts.length - 1 && noUpdate.skipped === 1, noUpdate)
  const refreshed = await writeDrafts(store, 'p_test', drafts)
  check('默认会刷新已有笔记（未编辑过的）', refreshed.updated === 0 && refreshed.added === 0, refreshed)
  check('全量导入仍抓多少进多少', (await importZoteroNotes(fakeStore(REFS), fakeZotero, project, {})).added === 4)
}

/* ── 5) 主题层 ── */
{
  const list = sanitizeTopicList([
    { id: 'tp_abcdef12', name: ' 研究对象 ' },
    { id: 'tp_abcdef12', name: '重复 id' },
    { name: '研究方法' },
    { id: 'bad id!', name: '理论视角' },
    { name: '   ' },
    null,
    { name: 'x'.repeat(80) },
  ])
  check('主题名压空白 / 去重 / 丢空', list.length === 4 && list[0].name === '研究对象' && list[1].name === '研究方法', list)
  check('合法 id 原样保留，非法 id 重新生成', list[0].id === 'tp_abcdef12' && /^tp_[0-9a-f]{8,32}$/.test(list[2].id), list.map(t => t.id))
  check('主题名限长', list[3].name.length === 40, list[3].name.length)
  check('空数组得到空主题表', sanitizeTopicList([]).length === 0 && sanitizeTopicList(undefined).length === 0)

  const project2 = { topics: [{ id: 'tp_1', name: 'A' }, { id: 'tp_2', name: 'B' }] }
  check('未知主题 id 被丢弃', JSON.stringify(validTopicIds(project2, ['tp_2', 'nope', 'tp_1', 'tp_2'])) === JSON.stringify(['tp_2', 'tp_1']))
  check('没有主题字段的项目返回空', validTopicIds({}, ['tp_1']).length === 0)

  const notes = [
    { id: 'a', topics: ['tp_1', 'tp_gone'] },
    { id: 'b', topics: ['tp_1'] },
    { id: 'c' },
  ]
  const changed = stripUnknownTopics(notes, new Set(['tp_1']))
  check('删除主题后从笔记上剥离', changed === 1 && JSON.stringify(notes[0].topics) === JSON.stringify(['tp_1']), notes[0])
  check('没有 topics 字段的旧笔记不被补空数组', !('topics' in notes[2]))
  check('noteTopics 对旧数据返回空数组', noteTopics({}).length === 0 && noteTopics(null).length === 0)
}

/* ── 6) 整理视图的列顺序 topicOrder ── */
{
  const topicIds = ['tp_1', 'tp_2']
  const noteIds = ['n1', 'n2', 'n3']
  const order = sanitizeTopicOrder({
    tp_1: ['n2', 'n1', 'n2', 'nope'],
    tp_gone: ['n1'],
    [UNCLASSIFIED_KEY]: ['n3'],
    tp_2: [],
    bad: 'x',
  }, { topicIds, noteIds })
  check('列顺序只保留真实存在的主题与笔记并去重', JSON.stringify(order) === JSON.stringify({ tp_1: ['n2', 'n1'], [UNCLASSIFIED_KEY]: ['n3'] }), order)
  check('空列、未知主题列与坏数据被丢掉', !('tp_2' in order) && !('bad' in order) && !('tp_gone' in order), order)
  check('非对象输入得到空表', Object.keys(sanitizeTopicOrder(null, { topicIds, noteIds })).length === 0 && Object.keys(sanitizeTopicOrder([], { topicIds, noteIds })).length === 0)
  const pruned = pruneTopicOrder({ tp_1: ['n1'], tp_gone: ['n2'], [UNCLASSIFIED_KEY]: ['n3'] }, ['tp_1'])
  check('主题清单替换后剪掉失效列', JSON.stringify(pruned) === JSON.stringify({ tp_1: ['n1'], [UNCLASSIFIED_KEY]: ['n3'] }), pruned)
  check('pruneTopicOrder 对坏数据返回空表', Object.keys(pruneTopicOrder(null, [])).length === 0 && Object.keys(pruneTopicOrder('x', [])).length === 0)
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nzotero adopt ok（${total} 项）`)
