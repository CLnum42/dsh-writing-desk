// 提纲版本（独立版本线）服务层与纯函数测试（纯 Node，不依赖 HTTP / Zotero）。
import fs from 'node:fs'
import { createStore } from '../src/store.js'
import { createSnapshot } from '../src/versions.js'
import {
  createPlanVersion, createPlanVersionOrThrow, listPlanVersions, getPlanVersionSnapshot, updatePlanVersionMeta,
  restorePlanVersion, planContentChangedBetween, planEntriesHash, PLAN_AUTO_SNAPSHOT_KEEP, PLAN_PRE_AI_KEEP_MIN,
} from '../src/plan-versions.js'
import {
  planEntriesFromChapters, planEntriesEqual, planVersionChapterDiff, planVersionDiff, planEntriesSummary,
  planDocAtoms, planEntryFromNode,
} from '../src/shared/plan-version.js'

let total = 0, fails = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const dataDir = '/tmp/wd-plan-versions-test'
fs.rmSync(dataDir, { recursive: true, force: true })
const store = createStore(dataDir)
const pid = 'p_planver'
const now = new Date().toISOString()
store.createProject({ id: pid, name: '提纲版本测试', createdAt: now, updatedAt: now, outlineRevision: 0 })
const docOf = text => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
store.saveOutline(pid, [
  { id: 'c1', title: '第一章', requirement: '写背景', targetWords: 1000, draft: '正文一', plan: '旧提纲一', planDoc: docOf('旧提纲一'), gist: '要点一', noteIds: ['n1'], noteGaps: { n1: '补一段' }, children: [] },
  { id: 'c2', title: '第二章', draft: '正文二', planDoc: docOf('旧提纲二'), noteIds: [], children: [{ id: 'c2s', title: '子节', plan: '子节旧规划', children: [] }] },
  { id: 'c3', title: '第三章', draft: '', children: [] },
])

/* ── 共享纯函数 ── */
{
  const entries = planEntriesFromChapters(store.getOutline(pid))
  check('空白节不进快照映射', !entries.c3 && !!entries.c1 && !!entries.c2s, Object.keys(entries))
  const sum = planEntriesSummary(entries)
  check('节数与素材块统计', sum.sectionCount === 3 && sum.materialCount === 1, sum)
  check('按章节 id 比较：结构变化但提纲相同 → 未变', planEntriesEqual(entries, planEntriesFromChapters(store.getOutline(pid).map(n => ({ ...n, title: '改标题', children: (n.children || []).map(c => ({ ...c, title: '改孩子标题' })) })))))
  check('章节增删不改变已有节的提纲判定', !planContentChangedBetween(store.getOutline(pid), store.getOutline(pid).slice(1)))
  const n = store.getOutline(pid)[0]
  n.planDoc = docOf('旧提纲一改写'); n.plan = '旧提纲一改写'
  check('相同 id 的提纲内容变化 → 判定已变', planContentChangedBetween(store.getOutline(pid), [n]))
}

/* ── 手动版本：保存 / 命名 / 改名 / 读取 ── */
let manual
{
  manual = createPlanVersion(store, pid, { label: '', note: '第一次存档' })
  check('手动版本默认命名「提纲版本 1」', manual.label === '提纲版本 1', manual.label)
  check('快照元信息计数', manual.sectionCount === 3 && manual.materialCount === 1 && manual.note === '第一次存档', manual)
  const manual2 = createPlanVersion(store, pid, {})
  check('第二次手动保存继续编号', manual2.label === '提纲版本 2', manual2.label)
  check('手动版本不去重（即使内容相同）', manual2.contentHash === manual.contentHash && manual2.id !== manual.id)
  // 手动保存即使与前一版内容相同也各留一条；清理掉第二条以免干扰后续断言
  store.savePlanVersionIndex(pid, store.getPlanVersionIndex(pid).filter(v => v.id !== manual2.id))
  store.deletePlanVersionSnapshot(pid, manual2.id)
  const snap = store.getPlanVersionSnapshot(pid, manual.id)
  const snapEntries = planEntriesFromChapters(store.getOutline(pid))
  check('快照只含提纲字段（不含正文/标题/目录）', snap && snap.entries.c1 && snap.entries.c1.plan === '旧提纲一' && snap.entries.c1.draft === undefined && snap.entries.c1.title === undefined && snap.entries.c1.children === undefined, snap && snap.entries.c1)
  check('快照内容与当前一致', planEntriesEqual(snap.entries, snapEntries))
  check('旧数据只有纯文本 plan 也能入快照', snap.entries.c2s && snap.entries.c2s.plan === '子节旧规划' && !snap.entries.c2s.planDoc)
  const meta = updatePlanVersionMeta(store, pid, manual.id, { label: '投稿前提纲', note: '保留 ' })
  check('修改提纲版本名称与备注', meta.version.label === '投稿前提纲' && meta.version.note === '保留', meta.version)
  const snap2 = store.getPlanVersionSnapshot(pid, manual.id)
  check('改名同步写入快照文件且内容不变', snap2.label === '投稿前提纲' && snap2.note === '保留' && planEntriesEqual(snap2.entries, snapEntries))
  let emptyLabelErr = null
  try { updatePlanVersionMeta(store, pid, manual.id, { label: '   ' }) } catch (e) { emptyLabelErr = e }
  check('改名为空被拒绝', !!emptyLabelErr && emptyLabelErr.status === 400)
}

/* ── 自动版本：去重 / 写失败中止 / 保留与裁剪 ── */
{
  // 先让当前内容与最新手动版本不同，再测自动版本按内容去重
  const oldOutline = store.getOutline(pid)
  store.saveOutline(pid, oldOutline.map(n => n.id === 'c1' ? { ...n, plan: '自动去重测试规划' } : n))
  const before = store.getPlanVersionIndex(pid).length
  const a1 = createPlanVersion(store, pid, { reason: 'before-ai-apply' })
  const a2 = createPlanVersion(store, pid, { reason: 'before-ai-apply' })
  check('自动版本内容未变时复用最新（不新增条目）', a1.id && a2.id === a1.id && a2.skipped === true && store.getPlanVersionIndex(pid).length === before + 1, { a1, a2 })
  // 快照文件丢失时不能把不可读的版本当作有效快照
  store.deletePlanVersionSnapshot(pid, a1.id)
  const a3 = createPlanVersion(store, pid, { reason: 'before-ai-apply' })
  check('最新快照文件丢失时重新落盘而非复用', a3.id !== a1.id && !!store.getPlanVersionSnapshot(pid, a3.id), { a1: a1.id, a3: a3.id })
  // 写失败路径（先改提纲，避开自动版本内容去重）
  store.saveOutline(pid, store.getOutline(pid).map(n => n.id === 'c1' ? { ...n, plan: '写失败测试规划' } : n))
  const brokenStore = new Proxy(store, { get(t, k) { if (k === 'savePlanVersionSnapshot') return () => { throw new Error('disk full') }; return t[k] } })
  let failErr = null
  try { createPlanVersionOrThrow(brokenStore, pid, { reason: 'before-restore' }, '未能保存恢复前的提纲版本，已取消恢复') } catch (e) { failErr = e }
  check('快照写失败 → 500 PLAN_SNAPSHOT_FAILED 中止后续写入', !!failErr && failErr.status === 500 && failErr.code === 'PLAN_SNAPSHOT_FAILED' && /disk full/.test(failErr.message), failErr && failErr.message)
}

/* ── 裁剪：手动永不裁剪；自动留 N 条；AI 应用前最低保留量 ── */
{
  for (const v of store.getPlanVersionIndex(pid)) store.deletePlanVersionSnapshot(pid, v.id)
  store.savePlanVersionIndex(pid, [])
  // 用直接调用 + 变更 contentHash 的方式造出多条自动版本
  const keptManual = createPlanVersion(store, pid, { reason: 'manual', label: '手动保留' })
  const { createHash } = await import('node:crypto')
  const mk = (reason, hashSeed, idx) => {
    const entry = {
      id: 'pv_t' + idx, label: reason + ' ' + idx, reason, createdAt: new Date(Date.UTC(2026, 0, 1, 0, idx)).toISOString(),
      sectionCount: 1, materialCount: 0, contentHash: createHash('sha256').update(hashSeed).digest('hex'), planRevision: 0,
    }
    store.savePlanVersionSnapshot(pid, { schema: 1, ...entry, entries: { c1: { plan: 'x' + idx, planDoc: docOf('x' + idx) } } })
    return entry
  }
  // 从上到下（index 按新到旧）：3 条 pre-ai 旧记录放后面，随后 25 条普通自动版本
  const list = []
  list.push({ ...keptManual, legacy: false })
  for (let i = 0; i < 3; i++) list.push(mk('before-ai-apply', 'pre' + i, 100 + i))
  const preIds = list.slice(1).map(v => v.id)
  for (let i = 0; i < 25; i++) list.splice(1, 0, mk('ai-apply', 'auto' + i, i))
  store.savePlanVersionIndex(pid, list)
  // 触发裁剪：保存一条非去重的自动版本
  const trig = mk('before-restore', 'trigger', 999)
  const all = [trig, ...store.getPlanVersionIndex(pid)]
  // 通过 createPlanVersion 走裁剪（内容不同）
  store.savePlanVersionIndex(pid, all)
  // 直接调用一次 createPlanVersion 会依据当前内容；当前内容与全部测试条目不同，故不会去重
  createPlanVersion(store, pid, { reason: 'ai-apply' })
  const after = store.getPlanVersionIndex(pid)
  const autos = after.filter(v => v.reason !== 'manual')
  check('手动版本不被自动裁剪', after.some(v => v.id === keptManual.id))
  check('自动版本数量不超过上限 + AI 应用前最低保护', autos.length <= PLAN_AUTO_SNAPSHOT_KEEP + PLAN_PRE_AI_KEEP_MIN + 1, autos.length)
  const keptPre = autos.filter(v => preIds.includes(v.id))
  check('较旧的「AI 提纲应用前」仍保留最低数量', keptPre.length >= Math.min(PLAN_PRE_AI_KEEP_MIN, preIds.length), keptPre.length)
  // 确认被裁掉的索引项对应的快照文件也删掉了
  const idsInIndex = new Set(after.map(v => v.id))
  const orphan = all.find(v => !idsInIndex.has(v.id))
  check('被裁掉的自动版本快照文件一并删除', orphan && !store.getPlanVersionSnapshot(pid, orphan.id), orphan && orphan.id)
}

/* ── 恢复：只覆盖提纲、目录正文不动、冲突校验、缺节跳过、恢复前自动快照、内容相同不写 ── */
{
  // 重建干净项目场景
  const pid2 = 'p_restore'
  store.createProject({ id: pid2, name: '恢复测试', createdAt: now, updatedAt: now, outlineRevision: 7, planRevision: 3 })
  const vdoc = t => docOf(t)
  store.saveOutline(pid2, [
    { id: 'a', title: 'A 节', draft: '正文 A 原样', plan: '提纲 A 版本一', planDoc: vdoc('提纲 A 版本一'), gist: '要点 A', noteIds: ['n1'], noteGaps: { n1: '补述' }, requirement: '要求 A', targetWords: 500, children: [{ id: 'a1', title: 'A1', draft: '正文 A1 原样', plan: 'A1 规划一', children: [] }] },
    { id: 'b', title: 'B 节', draft: '正文 B 原样', plan: '提纲 B 原样', planDoc: vdoc('提纲 B 原样'), children: [] },
  ])
  const saved = createPlanVersion(store, pid2, { label: '版本一' })
  // 改提纲 + 改正文 + 改标题
  store.saveOutline(pid2, [
    { id: 'a', title: 'A 节改名', draft: '正文 A 改过', plan: '提纲 A 版本二', planDoc: vdoc('提纲 A 版本二'), gist: '要点 A2', noteIds: ['n2'], noteGaps: {}, requirement: '要求 A 改', targetWords: 800, children: [{ id: 'a1', title: 'A1', draft: '正文 A1 改过', plan: 'A1 规划二', planDoc: vdoc('A1 规划二'), children: [] }] },
    { id: 'b', title: 'B 节', draft: '正文 B 原样', plan: '提纲 B 原样', planDoc: vdoc('提纲 B 原样'), children: [] },
    { id: 'c', title: 'C 新增节', draft: '新增正文', plan: 'C 自己的规划', planDoc: vdoc('C 自己的规划'), children: [] },
  ])
  const projectBefore = store.getProject(pid2)
  // 冲突：确认后 planRevision 变了
  let conflict = null
  try { restorePlanVersion(store, pid2, saved.id, { expectedPlanRevision: 2 }) } catch (e) { conflict = e }
  check('planRevision 过期 → 409 PLAN_RESTORE_CONFLICT 且零写入', !!conflict && conflict.status === 409 && conflict.code === 'PLAN_RESTORE_CONFLICT' && store.getOutline(pid2).find(x => x.id === 'a').plan === '提纲 A 版本二', conflict && conflict.code)
  const r = restorePlanVersion(store, pid2, saved.id, { expectedPlanRevision: 3 })
  const fresh = store.getOutline(pid2)
  const a = fresh.find(x => x.id === 'a')
  check('恢复到快照里的提纲内容（plan/planDoc/gist/noteIds/noteGaps）', a.plan === '提纲 A 版本一' && a.planDoc.content[0].content[0].text === '提纲 A 版本一' && a.gist === '要点 A' && eq(a.noteIds, ['n1']) && a.noteGaps.n1 === '补述', { plan: a.plan, gist: a.gist, noteIds: a.noteIds })
  check('子节提纲也按 id 恢复', fresh[0].children[0].plan === 'A1 规划一')
  check('目录、标题、写作要求、目标字数、正文一个字节不动', a.title === 'A 节改名' && a.requirement === '要求 A 改' && a.targetWords === 800 && a.draft === '正文 A 改过' && fresh[0].children[0].draft === '正文 A1 改过' && fresh[0].children[0].title === 'A1')
  check('快照里没有的当前节保持原样（C 节自己的规划不动）', fresh.find(x => x.id === 'c').plan === 'C 自己的规划')
  check('恢复报告涉及的节数', r.restoredCount === 2 && r.changedIds.sort().join(',') === 'a,a1' && r.skippedIds.length === 0, { n: r.restoredCount, changed: r.changedIds })
  check('恢复后 planRevision 与 outlineRevision 各自推进', r.planRevision === 4 && r.revision === 8 && store.getProject(pid2).planRevision === 4, { pr: r.planRevision, rev: r.revision })
  const idx = store.getPlanVersionIndex(pid2)
  check('恢复前自动留存「恢复提纲前（自动）」', idx.some(v => v.reason === 'before-restore' && v.id === r.beforeVersionId) && !!store.getPlanVersionSnapshot(pid2, r.beforeVersionId))
  const beforeSnap = store.getPlanVersionSnapshot(pid2, r.beforeVersionId)
  check('恢复前快照保存的是恢复前内容', beforeSnap.entries.a.plan === '提纲 A 版本二')
  // 相同内容再次恢复：不写、不新建快照、不推进 revision
  const revBefore = store.getProject(pid2).planRevision
  const idxLen = store.getPlanVersionIndex(pid2).length
  const same = restorePlanVersion(store, pid2, saved.id, {})
  check('内容已一致时恢复是空操作', same.unchanged === true && same.restoredCount === 0 && store.getProject(pid2).planRevision === revBefore && store.getPlanVersionIndex(pid2).length === idxLen)
  // 快照含已不存在章节：跳过并报告
  store.saveOutline(pid2, fresh.filter(x => x.id !== 'a1').map(x => ({ ...x, children: [] })))
  const withMissing = createPlanVersion(store, pid2, { label: '包含将被删的 a1' })
  const again = restorePlanVersion(store, pid2, saved.id, {})
  // saved 含 a/a1；当前没有 a1 → a1 被跳过；a 仍相同 → 无需变化 → 空操作，但 skipped 仍列出
  check('快照中已删除的章节 id 跳过并报告，不导致失败', again.skippedIds.includes('a1') && again.unchanged === true, { skipped: again.skippedIds, unchanged: again.unchanged })
  void withMissing
}

/* ── 旧整书版本快照兼容：含提纲数据可见可恢复；不含的标注并拒绝恢复 ── */
{
  const pid3 = 'p_legacy'
  store.createProject({ id: pid3, name: '旧版本兼容', createdAt: now, updatedAt: now, outlineRevision: 0, planRevision: 0 })
  store.saveOutline(pid3, [
    { id: 'l1', title: '节一', draft: '旧正文', plan: '旧计划一', planDoc: docOf('旧计划一'), children: [] },
    { id: 'l2', title: '节二', draft: '', children: [] },
  ])
  const withPlan = createSnapshot(store, pid3, { label: '旧整书版本（含规划）', reason: 'manual' })
  store.saveOutline(pid3, [{ id: 'l1', title: '节一', draft: '无规划正文', children: [] }])
  const noPlan = createSnapshot(store, pid3, { label: '旧整书版本（无规划）', reason: 'manual' })
  const listed = listPlanVersions(store, pid3)
  const lw = listed.find(v => v.id === withPlan.id), ln = listed.find(v => v.id === noPlan.id)
  check('旧整书版本进入提纲时间线并标记 legacy', lw && lw.legacy === true && lw.hasPlanData === true && lw.sectionCount === 1 && lw.materialCount === 0, lw)
  check('不含提纲数据的旧版本标 hasPlanData=false', ln && ln.legacy === true && ln.hasPlanData === false, ln)
  const snap = getPlanVersionSnapshot(store, pid3, withPlan.id)
  check('旧快照按章节 id 抽出规划字段（不改原快照）', snap.legacy === true && snap.entries.l1.plan === '旧计划一' && snap.entries.l1.draft === undefined)
  let errNoPlan = null
  try { restorePlanVersion(store, pid3, noPlan.id, {}) } catch (e) { errNoPlan = e }
  check('旧版本不含提纲数据时拒绝恢复并给出明确错误码', !!errNoPlan && errNoPlan.status === 400 && errNoPlan.code === 'PLAN_VERSION_NO_PLAN', errNoPlan && errNoPlan.code)
  let legacyMetaErr = null
  try { updatePlanVersionMeta(store, pid3, withPlan.id, { label: 'x' }) } catch (e) { legacyMetaErr = e }
  check('旧整书版本在提纲时间线里只读（禁止改名）', !!legacyMetaErr && legacyMetaErr.status === 400, legacyMetaErr && legacyMetaErr.status)
  // 恢复旧版本：只改 l1 的提纲为旧计划一；目录等不动
  const rr = restorePlanVersion(store, pid3, withPlan.id, {})
  const lf = store.getOutline(pid3).find(x => x.id === 'l1')
  check('旧整书版本可以恢复提纲（且不动正文）', rr.restoredCount === 1 && lf.plan === '旧计划一' && lf.draft === '无规划正文', { r: rr.restoredCount, plan: lf.plan, draft: lf.draft })
}

/* ── 对比纯函数：文字段落词级差异 + 素材块原子提示 ── */
{
  const noteRef = id => ({ type: 'note_ref', attrs: { noteId: id, label: '笔记 ' + id } })
  const docWithAtoms = (text, atoms) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }, ...atoms.map(noteRef)] }] })
  const oldE = { planDoc: docWithAtoms('先交代背景，再分析材料。', ['n1', 'n2']) }
  const newE = { planDoc: docWithAtoms('先交代研究背景，再深入分析材料。', ['n1']) }
  const d = planVersionChapterDiff(oldE, newE)
  check('单节提纲对比：文字标记词级差异', d.status === 'changed' && d.textChanged && d.rows.some(r => r.segs && r.segs.some(op => op.t === 'add')), d.rows)
  const dd = planVersionChapterDiff({ planDoc: docWithAtoms('先交代背景，再分析材料。', []) }, { planDoc: docWithAtoms('先交代语境，再分析材料。', []) })
  check('单节提纲对比：删改同时给出 del/add', dd.rows.some(r => r.segs && r.segs.some(op => op.t === 'del') && r.segs.some(op => op.t === 'add')), dd.rows)
  check('单节提纲对比：素材块保留 / 缺失单独统计', d.atoms.kept === 1 && d.atoms.removed === 1 && d.atoms.added === 0 && d.atoms.removedLabels[0] === '笔记 n2', d.atoms)
  check('素材块不按普通文本做词级差异（节点标签不进文字行）', !d.rows.some(r => JSON.stringify(r).includes('笔记 n1')), d.rows)
  const movedOld = { planDoc: { type: 'doc', content: [{ type: 'paragraph', content: [noteRef('n1')] }, { type: 'paragraph', content: [noteRef('n2')] }] } }
  const movedNew = { planDoc: { type: 'doc', content: [{ type: 'paragraph', content: [noteRef('n2')] }, { type: 'paragraph', content: [noteRef('n1')] }] } }
  const dm = planVersionChapterDiff(movedOld, movedNew)
  check('素材块节内换位记为节内移动（不记新增/缺失）', dm.atoms.kept === 2 && dm.atoms.moved === 2 && dm.atoms.added === 0 && dm.atoms.removed === 0, dm.atoms)
  const addD = planVersionChapterDiff(null, newE)
  const remD = planVersionChapterDiff(oldE, null)
  check('整节新增 / 删除', addD.status === 'added' && remD.status === 'removed')
  const diff = planVersionDiff({ c1: oldE, gone: oldE }, { c1: newE, fresh: newE }, ['c1'])
  check('跨节对比返回变化节、新增节与消失节', diff.map(x => x.chapterId + ':' + x.status).sort().join(',') === 'c1:changed,fresh:added,gone:removed', diff.map(x => x.chapterId + ':' + x.status))
  check('原子列表可读出显示标签', planDocAtoms(newE.planDoc).length === 1 && planDocAtoms(newE.planDoc)[0].label === '笔记 n1')
  const sig = planEntriesFromChapters([{ id: 'x', plan: 'p', children: [] }])
  check('纯文本 plan 无 planDoc 也能进快照与比较', !!sig.x && planVersionChapterDiff({ plan: 'a' }, { plan: 'b' }).textChanged === true)
}

/* ── 哈希稳定性 ── */
{
  const a = planEntriesHash({ b: { plan: '2' }, a: { plan: '1' } })
  const b = planEntriesHash({ a: { plan: '1' }, b: { plan: '2' } })
  check('提纲内容哈希与键顺序无关', a === b && a.length === 64)
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nALL OK (${total} checks)`)
