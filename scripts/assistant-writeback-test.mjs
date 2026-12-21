/**
 * R5：修改提案的锚点 / 过期 / 重叠 / 依赖 / 部分应用 / 规划追加与撤销基线测试。
 */
import { draftFingerprint, findChapter } from '../src/outline.js'
import { markdownToRichDoc, normalizeRichDoc, richDocToPlainText } from '../src/shared/rich-text.js'
import {
  buildTextAnchor, reviewBaseFingerprint, planningTextOf,
  validateRevisionProposal, applyValidatedRevision, chaptersFingerprint,
  itemStatusAfterApply,
} from '../src/assistant-writeback.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

const draft = '开头的原句。重复原句在这里。中间另起一句。重复原句在这里。结尾补充。'
const first = draft.indexOf('重复原句在这里')
const second = draft.indexOf('重复原句在这里', first + 1)
const a1 = buildTextAnchor(draft, second, second + '重复原句在这里'.length)
const tailAnchor = buildTextAnchor(draft, draft.indexOf('结尾补充'), draft.length)
const baseHash = draftFingerprint(draft)
const chapters = [{ id: 'c1', title: '第一章', draft, plan: '旧规划：先交代背景。', children: [] }]

function revArt(items, opts = {}) {
  return {
    id: 'art_rev', type: 'revision_proposal',
    base: { fingerprint: opts.baseHash ?? baseHash, kind: 'text_revision' },
    payload: { kind: 'text_revision', chapterId: 'c1', ...(opts.payload || {}) },
    items: items || [{
      id: 'ri1', status: 'pending', before: a1.quote, after: '改后原句',
      target: { documentType: 'chapterDraft', documentId: 'c1', anchor: a1 },
    }],
  }
}

{
  check('原句重复时靠 exact offset + occurrence 选第二处，不靠 indexOf 第一处',
    a1.start === second && a1.occurrence === 1 && a1.start !== first && a1.quote === '重复原句在这里')
  const intent = validateRevisionProposal(revArt(), chapters)
  check('validate 不修改章节：通过后得到 intent', intent.kind === 'text_revision' && intent.itemIds.join(',') === 'ri1'
    && findChapter(chapters, 'c1').node.draft === draft)
  const next = applyValidatedRevision(chapters, intent)
  const out = findChapter(next, 'c1').node.draft
  check('应用替换第二处，第一处和其他内容不变',
    out === draft.slice(0, second) + '改后原句' + draft.slice(second + a1.quote.length)
      && out.indexOf('重复原句在这里') === first && out !== draft)
  check('应用后章节指纹与 before 不同', chaptersFingerprint(next) !== chaptersFingerprint(chapters))
  const items = itemStatusAfterApply(revArt().items, intent.itemIds)
  check('条目状态 applied（仍按原 story 的分项状态记账）', items[0].status === 'applied')
}

{
  let err = null
  try { validateRevisionProposal(revArt(), [{ ...chapters[0], draft: draft.slice(0, 5) + '改' + draft.slice(6) }]) } catch (e) { err = e }
  check('应用前改一字 → ASSISTANT_ANCHOR_STALE', err && err.code === 'ASSISTANT_ANCHOR_STALE' && err.status === 409)
  let err2 = null
  const badOcc = revArt(); badOcc.items[0].target.anchor = { ...a1, occurrence: 0 }
  try { validateRevisionProposal(badOcc, chapters) } catch (e) { err2 = e }
  check('重复原句的 occurrence 被改 → stale，不会落回第一处', err2 && err2.code === 'ASSISTANT_ANCHOR_STALE')
}

{
  const i2 = {
    id: 'ri2', status: 'pending', before: tailAnchor.quote, after: '换了结尾',
    target: { documentType: 'chapterDraft', documentId: 'c1', anchor: tailAnchor },
  }
  const aLeft = buildTextAnchor(draft, second, second + 8)
  const aRight = buildTextAnchor(draft, second + 4, second + 12)
  const left = { id: 'ri1', status: 'pending', before: aLeft.quote, after: '左边改', target: { documentType: 'chapterDraft', documentId: 'c1', anchor: aLeft } }
  const right = { id: 'ri2', status: 'pending', before: aRight.quote, after: '右边改', target: { documentType: 'chapterDraft', documentId: 'c1', anchor: aRight } }
  const overlap = revArt([left, right])
  let e = null
  try { validateRevisionProposal(overlap, chapters) } catch (x) { e = x }
  check('多选重叠 → ASSISTANT_ANCHOR_OVERLAP，validate 阶段拒绝整批', e && e.code === 'ASSISTANT_ANCHOR_OVERLAP')

  const dep = revArt([
    revArt().items[0],
    { ...i2, id: 'ri2', dependsOn: ['ri1'] },
  ])
  let e2 = null
  try { validateRevisionProposal(dep, [chapters[0], chapters[1]].filter(Boolean), { itemIds: ['ri2'] }) } catch (x) { e2 = x }
  check('依赖前置项未应用 → ASSISTANT_DEPENDENCY_PENDING', e2 && e2.code === 'ASSISTANT_DEPENDENCY_PENDING')
  const depRejected = revArt([{ ...revArt().items[0], status: 'rejected' }, { ...i2, id: 'ri2', dependsOn: ['ri1'] }])
  let e3 = null
  try { validateRevisionProposal(depRejected, chapters, { itemIds: ['ri2'] }) } catch (x) { e3 = x }
  check('前置项已拒绝 → ASSISTANT_DEPENDENCY_REJECTED', e3 && e3.code === 'ASSISTANT_DEPENDENCY_REJECTED')
}

{
  // 部分接受：只选第二条也能独立应用；未选的仍 pending。
  const i2 = { id: 'ri2', status: 'pending', before: tailAnchor.quote, after: '换了结尾', target: { documentType: 'chapterDraft', documentId: 'c1', anchor: tailAnchor } }
  const from = revArt([revArt().items[0], i2])
  const intent = validateRevisionProposal(from, chapters, { itemIds: ['ri2'] })
  const next = applyValidatedRevision(chapters, intent)
  const d = findChapter(next, 'c1').node.draft
  check('部分应用：只改被选中的项，未选条目保持 pending', intent.itemIds.length === 1 && intent.itemIds[0] === 'ri2'
    && d.endsWith('换了结尾') && d.includes('重复原句在这里')
    && itemStatusAfterApply(from.items, intent.itemIds).find(x => x.id === 'ri1').status === 'pending')
  let e = null
  const bad = revArt(); bad.items[0].after = ''
  try { validateRevisionProposal(bad, chapters) } catch (x) { e = x }
  check('空改写结果拒绝，不产生删除式写回', e && e.code === 'ASSISTANT_ITEM_EMPTY_AFTER')
}

{
  // 规划追加：保留旧 planDoc 内容（含既有 note_ref 节点），再追加文本；旧 plan 指纹决定 base。
  const oldDoc = normalizeRichDoc(markdownToRichDoc('旧规划：保留这一段。\n\n'))
  const c = [{ id: 'c1', title: '第一章', draft: '', plan: richDocToPlainText(oldDoc), planDoc: oldDoc, children: [] }]
  const anchor = { mode: 'append', baseHash: draftFingerprint(planningTextOf(c[0])) }
  const art = {
    id: 'plan_art', type: 'revision_proposal', base: { fingerprint: anchor.baseHash, kind: 'plan_append' },
    payload: { kind: 'plan_append', chapterId: 'c1' },
    items: [{ id: 'pi1', status: 'pending', before: '', after: '新规划：补上第二节。', target: { documentType: 'chapterPlan', documentId: 'c1', anchor } }],
  }
  const intent = validateRevisionProposal(art, c)
  const next = applyValidatedRevision(c, intent)
  const n = findChapter(next, 'c1').node
  check('规划追加：旧 planDoc 节点保留，新文本追加到末尾；plan 与 planDoc 同步',
    n.plan.includes('旧规划：保留这一段') && n.plan.includes('新规划：补上第二节')
      && Array.isArray(n.planDoc.content) && n.planDoc.content.length > (oldDoc.content || []).length)
  let e = null
  try { validateRevisionProposal(art, [{ ...c[0], plan: c[0].plan + '后改' }]) } catch (x) { e = x }
  check('规划被改 → stale（plan baseHash）', e && e.code === 'ASSISTANT_ANCHOR_STALE')
}

{
  const fp = reviewBaseFingerprint('section_audit', chapters, 'c1')
  const fp2 = reviewBaseFingerprint('section_audit', [{ ...chapters[0], draft: draft + '！' }], 'c1')
  check('审阅报告过期基线：正文改一字即不同；可重复计算',
    fp === draftFingerprint(draft) && fp !== fp2 && reviewBaseFingerprint('section_audit', chapters, 'c1') === fp)
  check('review fingerprint 的 outline / manuscript 口径是确定性的',
    reviewBaseFingerprint('outline_audit', chapters) === reviewBaseFingerprint('outline_audit', JSON.parse(JSON.stringify(chapters)))
      && reviewBaseFingerprint('manuscript_audit', chapters) !== reviewBaseFingerprint('manuscript_audit', [{ ...chapters[0], draft: draft + '!' }]))
}

console.log(`\nassistant writeback ok（${passed} 项）`)
