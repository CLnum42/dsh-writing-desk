// AI 提纲 · 节内整理沙盘（服务层，mock 模型）：候选重建、对象守恒、无效方案拦截、快照与整份采用。
import fs from 'node:fs'
import { createStore } from '../src/store.js'
import { findChapter } from '../src/outline.js'
import { runPlanOrganize, applyPlanOrganize } from '../src/plan-ai-organize.js'
import { restorePlanVersion, planRevisionOf } from '../src/plan-versions.js'
import { planDocAtoms } from '../src/shared/plan-version.js'

let total = 0, fails = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}
const dataDir = '/tmp/wd-plan-ai-organize-test'
fs.rmSync(dataDir, { recursive: true, force: true })
const store = createStore(dataDir)
const pid = 'p_org'
const now = new Date().toISOString()
store.createProject({ id: pid, name: '节内整理测试', createdAt: now, updatedAt: now, outlineRevision: 0, planRevision: 0 })
const atomNote = { type: 'note_ref', attrs: { noteId: 'n1', label: '第一条笔记' } }
const atomCitation = { type: 'citation', attrs: { keys: ['k1'], text: '王 2020' } }
const atomTable = { type: 'table', content: [{ type: 'table_row', content: [{ type: 'table_cell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '表格' }] }] }] }] }
store.saveOutline(pid, [
  {
    id: 'c1', title: '第一章', requirement: '', targetWords: 1200, draft: '正文不动', noteIds: ['n1'], children: [],
    planDoc: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: '开头' }, atomNote, { type: 'text', text: '结尾' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '第二段' }, atomCitation, { type: 'text', text: '后文' }] },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '小标题' }] },
      { type: 'bullet_list', content: [
        { type: 'list_item', content: [{ type: 'paragraph', content: [{ type: 'text', text: '列表一' }] }] },
        { type: 'list_item', content: [{ type: 'paragraph', content: [{ type: 'text', text: '列表二' }] }] },
      ] },
      atomTable,
    ] },
    plan: '旧规划',
  },
  { id: 'c2', title: '第二章', requirement: '', targetWords: 800, draft: '', noteIds: [], children: [] },
  { id: 'c3', title: '第三章', requirement: '', targetWords: 500, draft: '', noteIds: [], children: [] },
  { id: 'c4', title: '空段节', draft: '', noteIds: [], children: [], planDoc: { type: 'doc', content: [{ type: 'paragraph' }] } },
])
store.saveNotes(pid, [{ id: 'n1', title: '第一条笔记', content: '笔记正文。', tags: [], updatedAt: now }])

let nextReply = ''
let lastPrompt = ''
const ctx = {
  get: () => ({ stream: async function* () { yield { type: 'text-delta', text: nextReply } } }),
  llm: { stream: async function* () { yield { type: 'text-delta', text: nextReply } } },
}
const body = { provider: 'p', model: 'm' }
// host 风格的 runAiText 会记录 user 文本，这里用包装读取不到就直接跳过提示词断言
const run = cid => runPlanOrganize({ store, ctx, project: store.getProject(pid), id: pid, cid, body: { ...body, requirement: '按论证顺序整理' }, getAppAiPrefs: () => null })

let gen = null
{
  nextReply = JSON.stringify({
    blocks: [
      { type: 'paragraph', text: '改写后的开头（素材移走）' },
      { type: 'paragraph', text: '改写后的第二段⟦2⟧后文' },
      { type: 'heading', level: 2, text: '新小标题' },
      { type: 'bullet_list', items: ['列表一', '列表二'] },
      { type: 'atom', token: 3 },
      { type: 'paragraph', text: '新增过渡段⟦1⟧' },
    ],
    crossSectionSuggestions: [
      { token: 1, targetChapterId: 'c2', reason: '这条笔记更适合第二章的论证' },
      { token: 99, targetChapterId: 'c2', reason: '不存在编号应忽略' },
      { token: 2, targetChapterId: 'c3', reason: '引用不是素材，不应进入建议' },
    ],
  })
  gen = await run('c1')
  const st = gen.stats || {}
  check('生成：只读不改提纲与修订号', planRevisionOf(store.getProject(pid)) === 0 && findChapter(store.getOutline(pid), 'c1').node.planDoc.content[0].content[0].text === '开头', planRevisionOf(store.getProject(pid)))
  check('生成：方案有效并返回结构化候选', gen.valid === true && gen.invalidReasons.length === 0 && gen.candidate && gen.candidate.blocks.length === 6 && !!gen.sourceHash, gen && { valid: gen.valid, n: gen.candidate && gen.candidate.blocks.length })
  check('生成：变化标记含改写 / 保持 / 新增', JSON.stringify(gen.candidateBlocks.map(b => b.status)) === JSON.stringify(['rewritten', 'rewritten', 'rewritten', 'unchanged', 'unchanged', 'added']), gen.candidateBlocks.map(b => b.status))
  check('生成：汇总统计（改写 3 段、移动 1 个素材块、保留 1 条素材）', st.rewritten === 3 && st.added === 1 && st.removed === 0 && st.materialsKept === 1 && st.movedAtoms.filter(a => a.material).length === 1 && st.movedAtoms[0].label.includes('第一条笔记'), { rewritten: st.rewritten, added: st.added, removed: st.removed, kept: st.materialsKept, moved: st.movedAtoms })
  check('生成：当前提纲与备选块都带可读素材占位', gen.currentBlocks[0].text.includes('〔素材 1：第一条笔记〕') && gen.candidateBlocks[5].text.includes('〔素材 1：第一条笔记〕') && gen.currentBlocks[4].type === 'atom', { cur: gen.currentBlocks[0], cand: gen.candidateBlocks[5] })
  check('生成：跨节建议只保留真实其它章节的素材', gen.crossSuggestions.length === 1 && gen.crossSuggestions[0].targetChapterId === 'c2' && gen.crossSuggestions[0].targetChapterTitle === '第二章' && gen.crossSuggestions[0].atomIndex === 1, gen.crossSuggestions)
  const edit = findChapter(store.getOutline(pid), 'c1').node.planDoc.content[0].content[0].text
  check('生成：不修改任何章节内容', edit === '开头' && planRevisionOf(store.getProject(pid)) === 0, edit)
}
{
  nextReply = JSON.stringify({ blocks: [
    { type: 'paragraph', text: '只剩第二段⟦2⟧后文' }, { type: 'heading', level: 2, text: '小标题' },
    { type: 'bullet_list', items: ['列表一', '列表二'] }, { type: 'atom', token: 3 },
  ] })
  const g = await run('c1')
  const r = g.invalidReasons || []
  check('无效方案：遗漏含素材块的段落 → atomMissing，禁用采用', g.valid === false && g.candidate === null && g.candidateBlocks.length === 0 && r.some(x => x.code === 'atomMissing' && x.token === 1 && x.material === true), r)
}
{
  nextReply = JSON.stringify({ blocks: [
    { type: 'paragraph', text: '开头⟦1⟧结尾⟦1⟧again⟦2⟧' }, { type: 'heading', level: 2, text: '小标题' },
    { type: 'bullet_list', items: ['列表一', '列表二'] }, { type: 'atom', token: 3 },
  ] })
  const g = await run('c1')
  check('无效方案：重复使用素材占位 → atomDuplicated', g.valid === false && g.invalidReasons.some(x => x.code === 'atomDuplicated' && x.token === 1), g.invalidReasons)
}
{
  nextReply = JSON.stringify({ blocks: [
    { type: 'paragraph', text: '开头⟦1⟧结尾' }, { type: 'paragraph', text: '第二段⟦2⟧后文' },
    { type: 'heading', level: 2, text: '小标题⟦9⟧' }, { type: 'bullet_list', items: ['列表一', '列表二'] }, { type: 'atom', token: 3 },
  ] })
  const g = await run('c1')
  check('无效方案：引用不存在的编号 → atomUnknown', g.valid === false && g.invalidReasons.some(x => x.code === 'atomUnknown' && x.token === 9), g.invalidReasons)
}
{
  nextReply = '这不是 JSON'
  const g = await run('c1')
  check('无效方案：模型输出无法解析 → badFormat', g.valid === false && g.invalidReasons.some(x => x.code === 'badFormat'), g.invalidReasons)
}
{
  let err = null
  try { await applyPlanOrganize({ store, id: pid, cid: 'c1', body: { candidate: { blocks: [{ type: 'paragraph', text: '丢掉了所有素材' }] }, expectedPlanRevision: 0, sourceHash: gen.sourceHash } }) } catch (e) { err = e }
  check('采用：方案无效 → 400 PLAN_AI_SANDBOX_INVALID 且不写入', !!err && err.status === 400 && err.code === 'PLAN_AI_SANDBOX_INVALID' && planRevisionOf(store.getProject(pid)) === 0, err && { code: err.code, msg: err.message, pr: planRevisionOf(store.getProject(pid)) })
  let e1 = null
  try { await applyPlanOrganize({ store, id: pid, cid: 'c1', body: { candidate: gen.candidate, expectedPlanRevision: 99, sourceHash: gen.sourceHash } }) } catch (e) { e1 = e }
  let e2 = null
  try { await applyPlanOrganize({ store, id: pid, cid: 'c1', body: { candidate: gen.candidate, expectedPlanRevision: 0, sourceHash: 'bad-hash' } }) } catch (e) { e2 = e }
  check('采用：planRevision 或节内容指纹过期 → 409 PLAN_AI_STALE', !!e1 && e1.code === 'PLAN_AI_STALE' && !!e2 && e2.code === 'PLAN_AI_STALE' && planRevisionOf(store.getProject(pid)) === 0, { e1: e1 && e1.code, e2: e2 && e2.code })
}
let applied = null
{
  applied = await applyPlanOrganize({ store, id: pid, cid: 'c1', body: { candidate: gen.candidate, expectedPlanRevision: gen.planRevision, sourceHash: gen.sourceHash } })
  const node = findChapter(store.getOutline(pid), 'c1').node
  const blocks = node.planDoc.content
  check('采用：整份替换为备选结构并原样重建受保护对象', blocks.length === 6 && blocks[0].content[0].text === '改写后的开头（素材移走）' && blocks[1].content[1].type === 'citation' && JSON.stringify(blocks[1].content[1]) === JSON.stringify(atomCitation) && blocks[5].content[1].type === 'note_ref' && JSON.stringify(blocks[5].content[1]) === JSON.stringify(atomNote) && blocks[4].type === 'table', blocks.map(b => b.type))
  check('采用：章节结构、其它节、正文与挂载笔记不变', node.draft === '正文不动' && JSON.stringify(node.noteIds) === JSON.stringify(['n1']) && findChapter(store.getOutline(pid), 'c2').node.title === '第二章', { draft: node.draft, ids: node.noteIds })
  check('采用：素材块一个不丢、指向与出现次数不变', planDocAtoms(node.planDoc).filter(a => a.type === 'note_ref').length === 1 && planDocAtoms(node.planDoc).filter(a => a.type === 'citation').length === 1 && planDocAtoms(node.planDoc).filter(a => a.type === 'table').length === 1, planDocAtoms(node.planDoc).map(a => a.type))
  check('采用：写前 before-ai-apply + 写后「节内整理·第一章」版本并推进修订号', !!applied.beforeVersionId && applied.version && applied.version.label === '节内整理·第一章' && applied.version.reason === 'ai-apply' && applied.planRevision === 1 && applied.revision === 1 && applied.stats.materialsKept === 1, { label: applied.version && applied.version.label, pr: applied.planRevision, rev: applied.revision })
  check('采用：规划派生文本同步更新', String(node.plan).includes('改写后的第二段') && String(node.plan).includes('新增过渡段'), String(node.plan).slice(0, 120))
  let again = null
  try { await applyPlanOrganize({ store, id: pid, cid: 'c1', body: { candidate: gen.candidate, expectedPlanRevision: gen.planRevision, sourceHash: gen.sourceHash } }) } catch (e) { again = e }
  check('采用：旧方案再次提交 → 409 过期不重复写入', !!again && again.code === 'PLAN_AI_STALE' && planRevisionOf(store.getProject(pid)) === 1, again && again.code)
}
{
  nextReply = JSON.stringify({
    blocks: [
      { type: 'paragraph', text: '改写后的开头（素材移走）' },
      { type: 'paragraph', text: '改写后的第二段⟦1⟧后文' },
      { type: 'heading', level: 2, text: '新小标题' },
      { type: 'bullet_list', items: ['列表一', '列表二'] },
      { type: 'atom', token: 2 },
      { type: 'paragraph', text: '新增过渡段⟦3⟧' },
    ],
  })
  const g2 = await run('c1')
  const same = await applyPlanOrganize({ store, id: pid, cid: 'c1', body: { candidate: g2.candidate, expectedPlanRevision: g2.planRevision, sourceHash: g2.sourceHash } })
  check('采用：内容没有变化时 unchanged 且不建版本不推进修订号', g2.valid === true && same.unchanged === true && same.version === null && same.planRevision === 1, { valid: g2.valid, same: same.unchanged, pr: same.planRevision })
}
{
  const r = await restorePlanVersion(store, pid, applied.beforeVersionId, { expectedPlanRevision: 1 })
  const node = findChapter(store.getOutline(pid), 'c1').node
  check('撤销：恢复应用前版本即还原原提纲与素材位置', r.unchanged === false && node.planDoc.content.length === 5 && node.planDoc.content[0].content[1].type === 'note_ref' && node.planDoc.content[2].type === 'heading', node.planDoc.content.map(b => b.type))
}
{
  let err = null
  try { await run('c2') } catch (e) { err = e }
  check('空白节不能做节内整理 → 400', !!err && err.status === 400 && err.message.includes('还没有规划内容'), err && err.message)
  let e4 = null
  try { await run('c4') } catch (e) { e4 = e }
  check('只有空段落的节同样视为空白，不能做节内整理 → 400', !!e4 && e4.status === 400 && e4.message.includes('还没有规划内容'), e4 && e4.message)
}

console.log(`\nplan-ai-organize ${fails ? 'FAILED' : 'ALL OK'}（${total} checks）`)
if (fails) process.exit(1)
