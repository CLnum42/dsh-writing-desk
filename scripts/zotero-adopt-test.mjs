// 回归测试（纯 Node，不连 Zotero）：笔记采纳、整理视图的列顺序与旧主题层迁移。
//
// 覆盖：
//   1) 候选池 listZoteroCandidates：按条目抓取、整形、标出已导入、逐条报错；
//   2) 采纳 adoptZoteroNotes：只入库勾选的候选、重复采纳不产生重复、已存在的不覆盖（不再打主题）；
//   3) writeDrafts 的 pick / updateExisting 语义；
//   4) 旧主题层的一次性迁移：主题名落成笔记标签，幂等，旧字段原样保留；
//   5) 整理视图的列顺序 noteOrder / noteRank：列 = 大纲章节（+ 未归类）。
//
// 运行：node scripts/zotero-adopt-test.mjs
import {
  collectAnnotationDrafts,
  writeDrafts,
  listZoteroCandidates,
  adoptZoteroNotes,
  importZoteroNotes,
  syncRefs,
  projectCollectionTree,
} from '../src/zotero-sync.js'
import { noteDraftsOnly } from '../src/zotero-notes.js'
import { sanitizeNoteOrder, sanitizeNoteRank, pruneNoteOrder, pruneNoteRank, UNCLASSIFIED_KEY } from '../src/note-order.js'
import { legacyTopics, migrateTopicsToTags } from '../src/legacy-topics.js'

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

function textOfHtml(h) { return String(h || '').replace(/<[^>]+>/g, '') }

/* ── 假 store / 假 zotero ── */
function fakeStore(refs, notes = [], project = null) {
  const state = { notes: notes.map(n => ({ ...n })), refs, touched: 0, project: project ? JSON.parse(JSON.stringify(project)) : null }
  return {
    state,
    getNotes: () => state.notes,
    saveNotes: (_id, next) => { state.notes = next },
    getRefs: () => state.refs,
    saveRefs: (_id, next) => { state.refs = next },
    touchProject: () => { state.touched++ },
    getProject: () => state.project,
    saveProject: p => { state.project = p; return p },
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
    { id: 'B2', type: 'note', content: '<p>红楼梦译本比较的读书笔记</p>', parentKey: 'ITEM2' },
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

/* ── 1) 候选池：只收真正的 Zotero 子笔记（高亮 / 图片批注归文献批注，不进导入候选） ── */
{
  const store = fakeStore(REFS)
  const r = await listZoteroCandidates(store, fakeZotero, project, {})
  check('候选池只返回 Zotero 子笔记（高亮 / 图片批注不进导入候选）', r.candidates.length === 2 && r.candidates.every(c => c.kind === 'zotero-note'), r.candidates.map(c => c.kind + ':' + c.annotationId))
  const a3 = r.candidates.find(c => c.annotationId === 'A3')
  check('候选带条目 / 类型 / 笔记内容', a3 && a3.itemKey === 'ITEM1' && a3.annotationType === 'note' && a3.kind === 'zotero-note' && textOfHtml(a3.content).includes('自己的读书笔记'), a3)
  check('候选 key 形如 itemKey::annotationId', a3 && a3.key === 'ITEM1::A3', a3 && a3.key)
  check('未导入的候选 noteId 为空', a3 && a3.noteId === null, a3 && a3.noteId)
  check('逐条目计数只计子笔记（ITEM1=1, ITEM2=1）', r.items.find(i => i.key === 'ITEM1').count === 1 && r.items.find(i => i.key === 'ITEM2').count === 1, r.items)
  check('抓取失败会逐条报错而不是静默为空', (await listZoteroCandidates(fakeStore([{ key: 'BOOM', title: '坏条目' }]), fakeZotero, project, {})).items[0].error.includes('MCP 挂了'))
}

/* ── 2) 采纳 ── */
{
  const store = fakeStore(REFS)
  const r = await adoptZoteroNotes(store, fakeZotero, project, { keys: ['ITEM1::A3', 'ITEM2::B2', 'ITEM1::NOPE', 'ITEM1::A1'] })
  check('只入库勾选的子笔记候选（高亮 / 图片批注即使被勾选也不入库）', r.added === 2 && store.state.notes.length === 2, { added: r.added, n: store.state.notes.length })
  check('勾选了但在 Zotero 子笔记里找不到的计入 ignored', r.ignored === 2, r.ignored)
  const n1 = store.state.notes.find(n => n.source.annotationId === 'A3')
  check('采纳不再写主题字段', n1 && !('topics' in n1), n1 && n1.topics)
  check('入库笔记保留来源定位', n1 && n1.kind === 'zotero-note' && n1.source.itemKey === 'ITEM1' && n1.source.annotationId === 'A3', n1 && n1.source)
  check('入库笔记有 id 与时间戳', n1 && typeof n1.id === 'string' && n1.createdAt && n1.updatedAt, n1 && n1.id)

  const again = await adoptZoteroNotes(store, fakeZotero, project, { keys: ['ITEM1::A3', 'ITEM2::B2'], topics: ['tp_9'] })
  check('重复采纳不产生重复笔记', again.added === 0 && again.skipped === 2 && store.state.notes.length === 2, again)
  check('重复采纳不会改已有笔记（传入的 topics 被忽略）', !('topics' in store.state.notes.find(n => n.source.annotationId === 'A3')))
  check('空选择直接返回 0', (await adoptZoteroNotes(store, fakeZotero, project, { keys: [] })).added === 0)
}

/* ── 3) 已存在的笔记不被采纳覆盖 ── */
{
  const existing = {
    id: 'n_keep', title: '我自己改过的标题', content: '我自己改过的内容', kind: 'zotero-note', tags: [],
    source: { kind: 'zotero-note', itemKey: 'ITEM1', annotationId: 'A3', annotationType: 'note' },
    edited: true, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  }
  const store = fakeStore(REFS, [existing])
  const cand = await listZoteroCandidates(store, fakeZotero, project, { itemKeys: ['ITEM1'] })
  check('候选池标出已导入的子笔记候选', cand.candidates.find(c => c.annotationId === 'A3').noteId === 'n_keep')
  const r = await adoptZoteroNotes(store, fakeZotero, project, { keys: ['ITEM1::A3'] })
  check('采纳跳过已存在的笔记', r.added === 0 && r.skipped === 1, r)
  const kept = store.state.notes.find(n => n.id === 'n_keep')
  check('已存在笔记内容不被覆盖', kept.content === '我自己改过的内容' && kept.title === '我自己改过的标题', kept)
}

/* ── 4) writeDrafts 语义（只拿子笔记草稿） ── */
{
  const store = fakeStore(REFS)
  const { drafts: allDrafts } = await collectAnnotationDrafts(fakeZotero, project, REFS)
  const drafts = noteDraftsOnly(allDrafts)
  check('collectAnnotationDrafts 仍产出全部批注草稿，noteDraftsOnly 只留子笔记', drafts.length === 2 && drafts.every(d => d.kind === 'zotero-note'), drafts.map(d => d.kind))
  const onlyItem1 = await writeDrafts(store, 'p_test', drafts, { pick: d => d.source.itemKey === 'ITEM1' })
  check('pick 过滤掉不采纳的草稿', onlyItem1.added === 1 && onlyItem1.ignored === drafts.length - 1, onlyItem1)
  const noUpdate = await writeDrafts(store, 'p_test', drafts, { updateExisting: false })
  check('updateExisting=false 时已有笔记一律跳过', noUpdate.added === drafts.length - 1 && noUpdate.skipped === 1, noUpdate)
  const refreshed = await writeDrafts(store, 'p_test', drafts)
  check('默认会刷新已有笔记（未编辑过的）', refreshed.updated === 0 && refreshed.added === 0, refreshed)
  check('全量导入只入库 Zotero 子笔记（高亮 / 图片批注不进我的笔记）', (await importZoteroNotes(fakeStore(REFS), fakeZotero, project, {})).added === 2)
}

/* ── 5) 旧主题层的一次性迁移（主题名 → 笔记标签） ── */
{
  const project2 = { topics: [{ id: 'tp_1', name: ' 研究对象 ' }, { id: 'tp_2', name: '研究方法' }, { id: 'bad', name: '  ' }, null] }
  check('坏主题被过滤', legacyTopics(project2).length === 2, legacyTopics(project2))
  const notes = [
    { id: 'a', topics: ['tp_1', 'tp_gone'], tags: ['既有'] },
    { id: 'b', topics: ['tp_1', 'tp_2'], tags: [] },
    { id: 'c', tags: ['x'] },
    { id: 'd', topics: [], tags: [] },
  ]
  const changed = migrateTopicsToTags(notes, project2)
  check('主题名追加成标签（悬空 id 跳过）', changed === 2 && JSON.stringify(notes[0].tags) === JSON.stringify(['既有', '研究对象']), notes[0])
  check('多个主题都追加', JSON.stringify(notes[1].tags) === JSON.stringify(['研究对象', '研究方法']), notes[1])
  check('没有主题的笔记不动', notes[2].tags.length === 1 && notes[3].tags.length === 0, [notes[2], notes[3]])
  check('旧字段原样保留（不删，可重复执行）', JSON.stringify(notes[0].topics) === JSON.stringify(['tp_1', 'tp_gone']) && project2.topics.length === 4, notes[0])
  const again = migrateTopicsToTags(notes, project2)
  check('幂等：第二次不改动任何笔记', again === 0 && JSON.stringify(notes[1].tags) === JSON.stringify(['研究对象', '研究方法']), notes[1])
  check('没有主题的项目直接返回 0', migrateTopicsToTags(notes, {}) === 0)
}

/* ── 6) 整理视图的列顺序 noteOrder / noteRank（列 = 大纲章节） ── */
{
  const chapterIds = ['c1', 'c2']
  const noteIds = ['n1', 'n2', 'n3']
  const order = sanitizeNoteOrder({
    c1: ['n2', 'n1', 'n2', 'nope'],
    c_gone: ['n1'],
    [UNCLASSIFIED_KEY]: ['n3'],
    c2: [],
    bad: 'x',
  }, { chapterIds, noteIds })
  check('列顺序只保留真实存在的章节与笔记并去重', JSON.stringify(order) === JSON.stringify({ c1: ['n2', 'n1'], [UNCLASSIFIED_KEY]: ['n3'] }), order)
  check('空列、未知章节列与坏数据被丢掉', !('c2' in order) && !('bad' in order) && !('c_gone' in order), order)
  check('非对象输入得到空表', Object.keys(sanitizeNoteOrder(null, { chapterIds, noteIds })).length === 0 && Object.keys(sanitizeNoteOrder([], { chapterIds, noteIds })).length === 0)
  const pruned = pruneNoteOrder({ c1: ['n1'], c_gone: ['n2'], [UNCLASSIFIED_KEY]: ['n3'] }, { chapterIds: ['c1'] })
  check('章节删除后剪掉失效列（未归类保留）', JSON.stringify(pruned) === JSON.stringify({ c1: ['n1'], [UNCLASSIFIED_KEY]: ['n3'] }), pruned)
  check('pruneNoteOrder 对坏数据返回空表', Object.keys(pruneNoteOrder(null, { chapterIds: [] })).length === 0 && Object.keys(pruneNoteOrder('x', { chapterIds: [] })).length === 0)

  const rank = sanitizeNoteRank({
    c1: { at: '2026-12-18T10:00:00.000Z', reasons: { n1: ' 提供了例证 ', n2: '   ', nope: 'x' } },
    [UNCLASSIFIED_KEY]: { at: '', reasons: { n3: '未归类不参与排序' } },
    c_gone: { at: '', reasons: { n1: 'x' } },
    c2: { at: '', reasons: {} },
    bad: 'x',
  }, { chapterIds, noteIds })
  check('AI 理由只保留真实章节与笔记、压空白、未归类不参与', JSON.stringify(rank) === JSON.stringify({ c1: { at: '2026-12-18T10:00:00.000Z', reasons: { n1: '提供了例证' } } }), rank)
  check('没有理由的列与坏数据被丢掉', !('c2' in rank) && !('bad' in rank) && !('c_gone' in rank) && !(UNCLASSIFIED_KEY in rank), rank)
  check('理由限长', sanitizeNoteRank({ c1: { at: '', reasons: { n1: 'x'.repeat(400) } } }, { chapterIds, noteIds }).c1.reasons.n1.length === 160)
  check('pruneNoteRank 对坏数据返回空表', Object.keys(pruneNoteRank(null, { chapterIds, noteIds })).length === 0)
}

/* ── 7) 引用同步：Zotero 集合子树与文献集合归属 ── */
{
  const tree = [
    { key: 'ROOT', name: '项目集合', subcollections: [
      { key: 'A', name: '红楼梦', subcollections: [
        { key: 'A1', name: '合译', subcollections: [] },
      ] },
      { key: 'B', name: '访谈', subcollections: [] },
    ] },
    { key: 'OTHER', name: '旁支', subcollections: [] },
  ]
  const items = {
    ROOT: [{ key: 'R0', itemType: 'book', title: '总览' }],
    A: [{ key: 'R1', itemType: 'journalArticle', title: '合译研究' }],
    A1: [{ key: 'R1', itemType: 'journalArticle', title: '合译研究' }, { key: 'R2', itemType: 'thesis', title: '博士论文' }],
    B: [{ key: 'R0', itemType: 'book', title: '总览' }, { key: 'R3', itemType: 'journalArticle', title: '访谈录' }],
    OTHER: [{ key: 'X9', itemType: 'book', title: '不该出现' }],
  }
  const fakeZ = {
    async getCollections() { return tree },
    async getCollectionItems(key) { return items[key] || [] },
  }
  const proj = { id: 'p_sync', name: '测试项目', zotero: { libraryID: 1, collectionKey: 'ROOT', includeSubcollections: true } }
  const store = fakeStore([], [], proj)
  const { refs } = await syncRefs(store, fakeZ, proj)
  const flat = projectCollectionTree(tree, 'ROOT', true)
  check('集合树按先序扁平化并保留父子关系（根 + 2 子 + 1 孙）', flat.length === 4 && flat[0].key === 'ROOT' && flat[0].parentKey === null && flat.find(n => n.key === 'A1').parentKey === 'A' && flat.find(n => n.key === 'A1').depth === 2, flat)
  check('项目集合树落盘到 project.zoteroTree', Array.isArray(store.state.project.zoteroTree) && store.state.project.zoteroTree.length === 4, store.state.project && store.state.project.zoteroTree)
  const byKey = Object.fromEntries(refs.map(r => [r.key, r]))
  check('父集合与子集合的文献合并去重（不含项目集合之外的 OTHER）', refs.length === 4 && ['R0', 'R1', 'R2', 'R3'].every(k => byKey[k]) && !byKey.X9, refs.map(r => r.key))
  check('每篇文献记录所属集合键（可同时属于父集合与子集合）', byKey.R1.collectionKeys.includes('A') && byKey.R1.collectionKeys.includes('A1') && byKey.R2.collectionKeys.join(',') === 'A1' && byKey.R3.collectionKeys.join(',') === 'B', { R1: byKey.R1.collectionKeys, R2: byKey.R2.collectionKeys, R3: byKey.R3.collectionKeys })
  check('mapRef 保留原有元数据字段并带 collectionKeys 默认值', byKey.R1.title === '合译研究' && byKey.R1.itemType === 'journalArticle' && Array.isArray(byKey.R1.collectionKeys))

  const projNoSub = { id: 'p_sync2', name: '测试项目2', zotero: { libraryID: 1, collectionKey: 'ROOT', includeSubcollections: false } }
  const store2 = fakeStore([], [], projNoSub)
  const { refs: refs2 } = await syncRefs(store2, fakeZ, projNoSub)
  check('不包含子集合时：集合树只有根节点、只取根集合的文献', store2.state.project.zoteroTree.length === 1 && store2.state.project.zoteroTree[0].key === 'ROOT' && refs2.length === 1 && refs2[0].key === 'R0' && refs2[0].collectionKeys.join(',') === 'ROOT', { tree: store2.state.project.zoteroTree, refs: refs2.map(r => [r.key, r.collectionKeys]) })
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nzotero adopt ok（${total} 项）`)
