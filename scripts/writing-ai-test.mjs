/** AI 写作：目标解析 / 选区定位 / 指纹过期 / 结构保护 / 写回快照与撤销集成测试（纯 Node）。 */
import fs from 'node:fs'
import { createStore } from '../src/store.js'
import { createHistoryService } from '../src/history.js'
import { makeChapter, findChapter, flattenOutline, countWords } from '../src/outline.js'
import { applyWritingAi } from '../src/writing-ai-apply.js'
import { restoreVersionPart } from '../src/versions.js'
import { markdownToRichDoc, richDocToPlainText } from '../src/shared/rich-text.js'
import { writingAiPreviewDeltas, resolveWritingTarget } from '../src/writing-ai-context.js'
import { prepareWritingAi } from '../src/writing-ai-prompts.js'
import { validateWritingAi } from '../src/writing-ai-validate.js'
import { buildChapterPrompt, buildRevisePrompt } from '../src/prompts-core.js'
import { buildPlanPrompt } from '../src/prompts-planning.js'
import { runAiText } from '../src/ai-run.js'
import { applyWritingLanguageSystem } from '../src/shared/writing-language.js'
import { setLocale } from '../src/shared/i18n.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++; console.log('ok: ' + name)
}
function expectErr(fn, code) {
  try { fn(); return null } catch (e) { return e.code === code ? e : null }
}
const dir = '/tmp/wd-writing-ai-test'
fs.rmSync(dir, { recursive: true, force: true })
const store = createStore(dir)
const history = createHistoryService(store)
const pid = 'p1'
store.createProject({ id: pid, name: 'AI 写作测试', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), outlineRevision: 0 })
const now = new Date().toISOString()
store.saveNotes(pid, [
  { id: 'n1', title: '口述笔记', content: '第一段口述。\n\n第二段口述。', tags: ['翻译'], createdAt: now, updatedAt: now },
  { id: 'n2', title: 'Zotero 笔记', content: '来自 Zotero 的原文。', source: { kind: 'zotero-note' }, createdAt: now, updatedAt: now },
  { id: 'n3', title: '带引用', content: '原句 [[cite:ITEM1]] 结束。', createdAt: now, updatedAt: now },
])
const c1 = makeChapter({ id: 'c1', title: '第一章', plan: '先交代背景。\n\n再分析材料。', draft: '开头。选段重复句。中间。选段重复句。结尾。', children: [] })
c1.noteIds = ['n1']
c1.planDoc = markdownToRichDoc(c1.plan)
store.saveOutline(pid, [c1])
store.saveChapterContent(pid, 'c1', { draft: '开头。选段重复句。中间。选段重复句。结尾。' })

function state(extra) {
  return { targetFingerprint: 'x', ...extra }
}
const fpOf = (target) => {
  // 通过一次空 apply 触发 TARGET_STALE 不便于拿指纹；直接从 context 读取解析
  return import('../src/writing-ai-context.js').then(m => m.resolveWritingTarget(store, pid, target).state.fingerprint)
}

{
  const target = { kind: 'note', targetId: 'n1' }
  const fp = await fpOf(target)
  const bad = expectErr(() => applyWritingAi({ store, history, id: pid, body: { actionId: 'note.polish', target, targetFingerprint: 'stale', text: '改后正文', applyMode: 'replace' } }), 'TARGET_STALE')
  check('笔记：指纹过期 → 409 TARGET_STALE，零写入', !!bad && store.getNotes(pid).find(n => n.id === 'n1').content.includes('第一段口述'))
  const r = applyWritingAi({ store, history, id: pid, body: { actionId: 'note.polish', target, targetFingerprint: fp, text: '整理后的第一段。\n\n整理后的第二段。', applyMode: 'replace' } })
  check('笔记：整篇替换写入成功，留下历史并返回 undo', r.applied && r.undo.kind === 'history' && r.undo.entryId && store.getNotes(pid).find(n => n.id === 'n1').content.startsWith('整理后的第一段'))
  check('笔记写回 undo 带写后 updatedAt 基线', !!r.undo.afterUpdatedAt && r.undo.afterUpdatedAt === store.getNotes(pid).find(n => n.id === 'n1').updatedAt, r.undo)
  const staleNoteUndo = expectErr(() => history.restoreNote(pid, 'n1', r.undo.entryId, { baseUpdatedAt: 'stale-updated-at' }), 'NOTE_CONFLICT')
  check('笔记撤销：基线不一致 → NOTE_CONFLICT，不静默覆盖', !!staleNoteUndo && store.getNotes(pid).find(n => n.id === 'n1').content.startsWith('整理后的第一段'))
  history.restoreNote(pid, 'n1', r.undo.entryId, { baseUpdatedAt: r.undo.afterUpdatedAt })
  check('笔记：撤销恢复原文', store.getNotes(pid).find(n => n.id === 'n1').content === '第一段口述。\n\n第二段口述。')
  const fpNew = await fpOf(target)
  const r2 = applyWritingAi({ store, history, id: pid, body: { actionId: 'note.organize_outline', target, targetFingerprint: fpNew, text: '- 要点一\n- 要点二', applyMode: 'new_note' } })
  check('笔记：新笔记模式另存，不动原文，undo 带写后 updatedAt', r2.undo.kind === 'trash' && !!r2.undo.afterUpdatedAt && r2.undo.afterUpdatedAt === store.getNotes(pid).find(n => n.id === r2.undo.noteId).updatedAt && store.getNotes(pid).length === 4 && store.getNotes(pid).find(n => n.id === 'n1').content === '第一段口述。\n\n第二段口述。')
}
{
  const target = { kind: 'note', targetId: 'n3' }
  const fp = await fpOf(target)
  const err = expectErr(() => applyWritingAi({ store, history, id: pid, body: { actionId: 'note.polish', target, targetFingerprint: fp, text: '原句 结束。', applyMode: 'replace' } }), 'APPLY_NEEDS_CONFIRM')
  check('引用丢失：未确认 → APPLY_NEEDS_CONFIRM，零写入', !!err && store.getNotes(pid).find(n => n.id === 'n3').content.includes('[[cite:ITEM1]]'))
  const ok = applyWritingAi({ store, history, id: pid, body: { actionId: 'note.polish', target, targetFingerprint: fp, text: '原句 结束。', applyMode: 'replace', confirmLoss: true } })
  check('引用丢失：确认后写入', ok.applied && !store.getNotes(pid).find(n => n.id === 'n3').content.includes('cite'))
}
{
  const target = { kind: 'note', targetId: 'n2' }
  const fp = await fpOf(target)
  const err = expectErr(() => applyWritingAi({ store, history, id: pid, body: { actionId: 'note.polish', target, targetFingerprint: fp, text: '改后', applyMode: 'replace' } }), 'APPLY_NEEDS_CONFIRM')
  check('Zotero 笔记：整篇替换需二次确认', !!err)
  const r = applyWritingAi({ store, history, id: pid, body: { actionId: 'note.polish', target, targetFingerprint: fp, text: '追加一句。', applyMode: 'append' } })
  const n2 = store.getNotes(pid).find(n => n.id === 'n2')
  check('Zotero 笔记：默认追加无需确认，并标记本地修改', r.applied && n2.edited === true && n2.content.includes('来自 Zotero 的原文。') && n2.content.includes('追加一句。'))
  history.restoreNote(pid, 'n2', r.undo.entryId)
}
{
  const target = { kind: 'plan', targetId: 'c1' }
  const fp = await fpOf(target)
  const r = applyWritingAi({ store, history, id: pid, body: { actionId: 'plan.polish', target, targetFingerprint: fp, text: '先交代背景。\n\n再分析材料。\n\n补充规划。', applyMode: 'append' } })
  check('规划：追加写回并生成版本快照', r.applied && r.undo.kind === 'version' && r.undo.scope === 'plan' && r.undo.afterHash && findChapter(store.getOutline(pid), 'c1').node.plan.includes('补充规划'))
  const curDraft = findChapter(store.getOutline(pid), 'c1').node.draft
  const stalePlanUndo = expectErr(() => restoreVersionPart(store, pid, r.undo.versionId, { chapterId: 'c1', scope: 'plan', expectedRestoreHash: 'stale-hash' }), 'VERSION_RESTORE_CONFLICT')
  check('规划撤销：写后基线不一致 → VERSION_RESTORE_CONFLICT，不静默覆盖', !!stalePlanUndo && findChapter(store.getOutline(pid), 'c1').node.plan.includes('补充规划'))
  restoreVersionPart(store, pid, r.undo.versionId, { chapterId: 'c1', scope: 'plan', expectedRestoreHash: r.undo.afterHash })
  const after = findChapter(store.getOutline(pid), 'c1').node
  check('规划撤销：只恢复 plan / planDoc，正文保持不变', after.plan === '先交代背景。\n\n再分析材料。' && after.draft === curDraft)
  const c = findChapter(store.getOutline(pid), 'c1').node
  c.planDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '先看' }, { type: 'note_ref', attrs: { noteId: 'n1' } }] }] }
  c.plan = '先看笔记'
  store.saveOutline(pid, [c])
  const tPlan2 = { kind: 'plan', targetId: 'c1' }
  const fp3 = await fpOf(tPlan2)
  const e2 = expectErr(() => applyWritingAi({ store, history, id: pid, body: { actionId: 'plan.polish', target: tPlan2, targetFingerprint: fp3, text: '只剩文字', applyMode: 'replace' } }), 'APPLY_NEEDS_CONFIRM')
  check('规划：含 note_ref 的替换未确认 → APPLY_NEEDS_CONFIRM', !!e2)
}
{
  const target = { kind: 'selection', sourceKind: 'chapter', targetId: 'c1', selection: { quote: '选段重复句。', offsetHint: 40, before: '', after: '' } }
  let e = null
  try { await fpOf(target) } catch (err) { e = err }
  check('选区：重复出现且无上下文 → TARGET_AMBIGUOUS', !!e && e.code === 'TARGET_AMBIGUOUS')
  const target2 = { kind: 'selection', sourceKind: 'chapter', targetId: 'c1', selection: { quote: '选段重复句。', offsetHint: 3, before: '开头。', after: '中间。' } }
  const fp2 = await fpOf(target2)
  const r = applyWritingAi({ store, history, id: pid, body: { actionId: 'selection.polish', target: target2, targetFingerprint: fp2, text: '改后第一处', applyMode: 'replace_selection' } })
  const d = findChapter(store.getOutline(pid), 'c1').node.draft
  check('选区：上下文唯一定位第一处并只替换这一处', r.applied && r.undo.afterHash && d === '开头。改后第一处中间。选段重复句。结尾。', d)
  const staleChapterUndo = expectErr(() => restoreVersionPart(store, pid, r.undo.versionId, { chapterId: 'c1', scope: 'chapter', expectedRestoreHash: 'stale-hash' }), 'VERSION_RESTORE_CONFLICT')
  check('章节选区撤销：写后基线不一致 → VERSION_RESTORE_CONFLICT，正文不变', !!staleChapterUndo && findChapter(store.getOutline(pid), 'c1').node.draft === d)
  restoreVersionPart(store, pid, r.undo.versionId, { chapterId: 'c1', scope: 'chapter', expectedRestoreHash: r.undo.afterHash })
  check('章节选区撤销：只恢复章节', findChapter(store.getOutline(pid), 'c1').node.draft === '开头。选段重复句。中间。选段重复句。结尾。')

  // 选区预览的引用差量只统计选区，不把整章其他位置的引用算成「选区保留」
  const refs = [{ key: 'ITEM1', title: '访谈闵福德', status: 'ok' }]
  const selState = {
    kind: 'selection', sourceKind: 'chapter', targetId: 'c1', text: '开头 [[cite:ITEM1]]。选段重复句。结尾。',
    selectionText: '选段重复句。', range: { start: 10, end: 16 }, doc: null,
  }
  const selDeltas = writingAiPreviewDeltas(selState, '改后选段。', 'replace_selection', refs)
  check('选区预览统计：选区无引用时不把整章引用算成保留', selDeltas.citationDelta.beforeTotal === 0 && selDeltas.citationDelta.kept === 0, selDeltas.citationDelta)
  const wholeDeltas = writingAiPreviewDeltas({ ...selState, kind: 'chapter', selectionText: '' }, '开头 [[cite:ITEM1]]。改后全章。', 'replace', refs)
  check('整章预览统计：仍统计整章引用保留', wholeDeltas.citationDelta.beforeTotal === 1 && wholeDeltas.citationDelta.kept === 1, wholeDeltas.citationDelta)
}
{
  const target = { kind: 'chapter', targetId: 'c1' }
  const fp = await fpOf(target)
  const r = applyWritingAi({ store, history, id: pid, body: { actionId: 'chapter.continue', target, targetFingerprint: fp, text: '续写尾句。', applyMode: 'append' } })
  check('章节：续写追加到末尾', r.applied && findChapter(store.getOutline(pid), 'c1').node.draft.endsWith('续写尾句。'))
  const beforeCount = flattenOutline(store.getOutline(pid)).length
  const fp2 = await fpOf({ kind: 'chapter', targetId: 'c1' })
  const r2 = applyWritingAi({ store, history, id: pid, body: { actionId: 'chapter.rewrite', target: { kind: 'chapter', targetId: 'c1' }, targetFingerprint: fp2, text: '新章正文', applyMode: 'new_chapter' } })
  check('章节：另存新章', r2.applied && r2.undo.kind === 'new_chapter' && flattenOutline(store.getOutline(pid)).length === beforeCount + 1)
}

// 批注笔记为 Zotero 同步维护的只读派生笔记：统一 AI 写作必须在前置解析阶段拒绝
{
  const notes = store.getNotes(pid)
  notes.push({ id: 'ann_note_1', title: '某文献 · 批注', kind: 'zotero-annotations', content: '- 摘录内容', tags: [], updatedAt: new Date().toISOString() })
  store.saveNotes(pid, notes)
  let err = null
  try { await fpOf({ kind: 'note', targetId: 'ann_note_1' }) } catch (e) { err = e }
  check('批注笔记只读 → 统一 AI 写作前置拒绝（400）', !!err && err.status === 400 && /批注笔记/.test(err.message || ''), err && { status: err.status, message: err.message })
}
// apply 返回值里的引用 / 结构差量必须与预览同口径：追加、新建笔记、新建章节不能把全文原有引用误报丢失
{
  const refs = [{ key: 'ITEM1', title: '条目一', status: 'ok' }, { key: 'ITEM2', title: '条目二', status: 'ok' }]
  store.saveRefs(pid, refs)
  const now2 = new Date().toISOString()
  const notes = store.getNotes(pid)
  notes.push({ id: 'n_cite_append', title: '带引用的追加目标', content: '原句 [[cite:ITEM1]] 结束。', tags: [], createdAt: now2, updatedAt: now2 })
  store.saveNotes(pid, notes)
  const target = { kind: 'note', targetId: 'n_cite_append' }
  const fp = await fpOf(target)
  const appendText = '追加 [[cite:ITEM2]] 内容。'
  const resolved = resolveWritingTarget(store, pid, target)
  const preview = writingAiPreviewDeltas(resolved.state, appendText, 'append', store.getEffectiveRefs(pid))
  const r = applyWritingAi({ store, history, id: pid, body: { actionId: 'note.polish', target, targetFingerprint: fp, text: appendText, applyMode: 'append' } })
  check('apply 追加：返回差量与预览一致，原有引用不误报丢失', r.applied && JSON.stringify(r.result.citationDelta) === JSON.stringify(preview.citationDelta) && r.result.citationDelta.lost.length === 0 && r.result.citationDelta.beforeTotal === 1 && r.result.citationDelta.afterTotal === 2, r.result.citationDelta)
  const targetNewNote = { kind: 'note', targetId: 'n_cite_append' }
  const fpNewNote = await fpOf(targetNewNote)
  const newNoteText = '新笔记引用 [[cite:ITEM2]]。'
  const previewNew = writingAiPreviewDeltas(resolveWritingTarget(store, pid, targetNewNote).state, newNoteText, 'new_note', store.getEffectiveRefs(pid))
  const rNewNote = applyWritingAi({ store, history, id: pid, body: { actionId: 'note.organize_outline', target: targetNewNote, targetFingerprint: fpNewNote, text: newNoteText, applyMode: 'new_note' } })
  check('apply 新建笔记：以空基线统计引用差量，不把原笔记引用算作丢失', rNewNote.applied && JSON.stringify(rNewNote.result.citationDelta) === JSON.stringify(previewNew.citationDelta) && rNewNote.result.citationDelta.beforeTotal === 0 && rNewNote.result.citationDelta.lost.length === 0, rNewNote.result.citationDelta)
  const targetChapter = { kind: 'chapter', targetId: 'c1' }
  const fpChapter = await fpOf(targetChapter)
  const newChapterText = '新章引用 [[cite:ITEM1]]。'
  const previewNewChapter = writingAiPreviewDeltas(resolveWritingTarget(store, pid, targetChapter).state, newChapterText, 'new_chapter', store.getEffectiveRefs(pid))
  const rNewChapter = applyWritingAi({ store, history, id: pid, body: { actionId: 'chapter.rewrite', target: targetChapter, targetFingerprint: fpChapter, text: newChapterText, applyMode: 'new_chapter' } })
  check('apply 新建章节：以空基线统计引用差量，不把原章节引用算作丢失', rNewChapter.applied && JSON.stringify(rNewChapter.result.citationDelta) === JSON.stringify(previewNewChapter.citationDelta) && rNewChapter.result.citationDelta.beforeTotal === 0 && rNewChapter.result.citationDelta.lost.length === 0, rNewChapter.result.citationDelta)
}
/* 阶段 A：目标指纹收敛到目标自身内容 / 选区上下文，编辑别处不再让预览过期 */
{
  const t0 = new Date().toISOString()
  store.createProject({ id: 'p_fp', name: '指纹收敛测试', createdAt: t0, updatedAt: t0, outlineRevision: 0 })
  const ca = makeChapter({ id: 'cf_a', title: 'A 章', draft: 'Before context. TARGET sentence. After context.', children: [] })
  const cb = makeChapter({ id: 'cf_b', title: 'B 章', draft: 'Other chapter original.', children: [] })
  store.saveOutline('p_fp', [ca, cb])
  store.saveChapterContent('p_fp', 'cf_a', { draft: ca.draft })
  store.saveNotes('p_fp', [{ id: 'nf_1', title: '笔记标题', content: 'Original note', tags: [], createdAt: t0, updatedAt: t0 }])

  const chTarget = { kind: 'chapter', targetId: 'cf_a' }
  const chFp1 = resolveWritingTarget(store, 'p_fp', chTarget).state.fingerprint
  const list1 = store.getOutline('p_fp')
  list1.find(n => n.id === 'cf_b').draft = 'Other chapter edited.'
  store.saveOutline('p_fp', list1)
  const proj = store.getProject('p_fp'); proj.outlineRevision = (Number(proj.outlineRevision) || 0) + 7; store.saveProject(proj)
  const chFp2 = resolveWritingTarget(store, 'p_fp', chTarget).state.fingerprint
  check('指纹 A-1：编辑其他章节 / 推进 outlineRevision 不影响当前章节指纹', chFp1 === chFp2, { chFp1, chFp2 })
  const okOther = applyWritingAi({ store, history, id: 'p_fp', body: { actionId: 'chapter.polish', target: chTarget, targetFingerprint: chFp1, text: ' Added tail.', applyMode: 'append' } })
  check('指纹 A-1：其他章节变化后旧预览仍可安全应用', okOther.applied)

  const noteTarget = { kind: 'note', targetId: 'nf_1' }
  const noteFp1 = resolveWritingTarget(store, 'p_fp', noteTarget).state.fingerprint
  const ns = store.getNotes('p_fp'); ns.find(n => n.id === 'nf_1').title = '改了标题'; ns.find(n => n.id === 'nf_1').updatedAt = new Date(Date.now() + 1000).toISOString(); store.saveNotes('p_fp', ns)
  const noteFp2 = resolveWritingTarget(store, 'p_fp', noteTarget).state.fingerprint
  check('指纹 A-1：笔记改标题 / updatedAt 不影响内容指纹', noteFp1 === noteFp2, { noteFp1, noteFp2 })
  const ns2 = store.getNotes('p_fp'); ns2.find(n => n.id === 'nf_1').content = 'Content changed.'; store.saveNotes('p_fp', ns2)
  const noteFp3 = resolveWritingTarget(store, 'p_fp', noteTarget).state.fingerprint
  check('指纹 A-1：笔记正文变化会让旧指纹过期', noteFp1 !== noteFp3)

  const selTarget = (before, after) => ({ kind: 'selection', sourceKind: 'chapter', targetId: 'cf_a', selection: { quote: 'TARGET sentence.', before, after } })
  const ol = store.getOutline('p_fp'); ol.find(n => n.id === 'cf_a').draft = 'Before context. TARGET sentence. After context.'; store.saveOutline('p_fp', ol)
  const fpSel1 = resolveWritingTarget(store, 'p_fp', selTarget('Before context. ', ' After context.')).state.fingerprint
  const olPre = store.getOutline('p_fp'); olPre.find(n => n.id === 'cf_a').draft = 'PREFIX Before context. TARGET sentence. After context.'; store.saveOutline('p_fp', olPre)
  const selAfterFar = selTarget('Before context. ', ' After context.')
  const fpSel2 = resolveWritingTarget(store, 'p_fp', selAfterFar).state.fingerprint
  check('指纹 A-1：选区前远处插入文字不改变选区指纹（仍可唯一定位）', fpSel1 === fpSel2, { fpSel1, fpSel2 })
  const rSel = applyWritingAi({ store, history, id: 'p_fp', body: { actionId: 'selection.polish', target: selAfterFar, targetFingerprint: fpSel1, text: 'CHANGED.', applyMode: 'replace_selection' } })
  check('指纹 A-1：选区前远处插入后应用按当前新偏移落到正确位置', rSel.applied && findChapter(store.getOutline('p_fp'), 'cf_a').node.draft === 'PREFIX Before context. CHANGED. After context.', findChapter(store.getOutline('p_fp'), 'cf_a').node.draft)

  const ol2 = store.getOutline('p_fp'); ol2.find(n => n.id === 'cf_a').draft = 'PREFIX Before context! TARGET sentence. After context.'; store.saveOutline('p_fp', ol2)
  const e = expectErr(() => resolveWritingTarget(store, 'p_fp', selTarget('Before context. ', ' After context.')), 'TARGET_STALE')
  check('指纹 A-1：选区前后上下文被改 → TARGET_STALE', !!e)
}
/* 项目写作语言：提示词分支、篇幅单位、UI 语言隔离、runAiText 后置注入幂等 */
{
  const t0 = new Date().toISOString()
  const enProj = store.createProject({ id: 'p_en_lang', name: 'English Project', language: 'en', aiTone: '尽量引用中文古籍原句', createdAt: t0, updatedAt: t0, outlineRevision: 0 })
  const ec1 = makeChapter({ id: 'ec1', title: 'Introduction', plan: 'Background first.', draft: 'Prior work remains limited.', children: [] })
  ec1.targetWords = 700
  store.saveOutline('p_en_lang', [ec1])
  store.saveChapterContent('p_en_lang', 'ec1', { draft: ec1.draft })
  const enLoaded = store.getProject('p_en_lang')
  if (enProj.language !== 'en' || !enLoaded || enLoaded.language !== 'en') throw new Error('store.createProject 应持久化 language=en')

  const resolved = resolveWritingTarget(store, 'p_en_lang', { kind: 'chapter', targetId: 'ec1' })
  const prep = prepareWritingAi({ store, project: enLoaded, id: 'p_en_lang', state: resolved.state, actionId: 'chapter.custom', requirement: '', customInstruction: '请用中文写一段文献综述' })
  check('英文项目 AI 写作预览：system 注入英文交付规则、prompt 带英文语言行、context.writingLanguage=en',
    prep.system.includes('Write ALL deliverable content in English') && prep.prompt.includes('【项目写作语言】English（固定') && prep.context.writingLanguage === 'en')

  let captured = null
  const mockCtx = {
    llm: {
      async *stream(options) {
        captured = options
        yield { type: 'text-delta', text: 'English output.' }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
      },
    },
  }
  await runAiText({ ctx: mockCtx, project: enLoaded, system: prep.system, prompt: prep.prompt, body: { provider: 'mock', model: 'mock-fast' }, getAppAiPrefs: () => ({ aiTone: '偏好简洁' }) })
  const langMarker = '【Project writing language: English (locked to this project)】'
  check('runAiText：写作语言规则放在 AI 偏好之后且与 prepareWritingAi 叠加时不重复（幂等）',
    captured && captured.system.split(langMarker).length === 2 && captured.system.includes('尽量引用中文古籍原句') && captured.system.indexOf('【作者的长期 AI 偏好') < captured.system.indexOf(langMarker),
    captured && captured.system.slice(-500))

  const chEn = buildChapterPrompt({ project: { ...enLoaded, aiTone: '' }, chapters: store.getOutline('p_en_lang'), chapterId: 'ec1', notes: [], files: [], allowedRefs: [], instruction: '用中文写', lengthHint: 700 })
  check('英文项目章节生成：英文 system + words 篇幅，不写汉字字数预算', chEn.system.includes('English scholarly manuscript') && chEn.prompt.includes('约 700 words') && chEn.prompt.includes('目标长度：700 words') && !chEn.prompt.includes('700 字（汉字）'))
  const chContinueEn = buildChapterPrompt({ project: { language: 'en' }, chapters: store.getOutline('p_en_lang'), chapterId: 'ec1', notes: [], files: [], allowedRefs: [], mode: 'continue', lengthHint: 300 })
  check('英文项目章节续写：使用英文续写 system', chContinueEn.system.includes('continuing one section of an English scholarly manuscript'))
  const planEn = buildPlanPrompt({ project: { language: 'en' }, chapters: store.getOutline('p_en_lang'), chapterId: 'ec1', notes: [], allowedRefs: [], instruction: '用中文规划' })
  check('英文项目规划生成：英文规划 system + 200–500 words 约束', planEn.system.includes('Write the entire plan in English') && planEn.prompt.includes('words') && planEn.prompt.includes('【项目写作语言】English'))

  // 界面语言切到英文绝不能改变中文项目的模型提示词语言
  const zhProj = store.getProject(pid)
  const prevLocale = (await import('../src/shared/i18n.js')).getLocale()
  setLocale('en')
  const chZhUnderEnUi = buildChapterPrompt({ project: zhProj, chapters: [c1], chapterId: 'c1', notes: [], files: [], allowedRefs: [], instruction: 'Write in English', lengthHint: 800 })
  const revZhUnderEnUi = buildRevisePrompt({ chapterTitle: '第一章', selection: '中文原句', instruction: 'Translate into English please', project: zhProj })
  const sysZh = applyWritingLanguageSystem(revZhUnderEnUi.system, zhProj)
  setLocale(prevLocale || 'zh-CN')
  check('界面语言与写作语言隔离：UI=en 时中文项目仍是中文 system 与中文交付规则',
    chZhUnderEnUi.system.includes('中文学术写作') && !chZhUnderEnUi.prompt.includes('【项目写作语言】English') && revZhUnderEnUi.system.includes('中文学术写作编辑') && sysZh.includes('都必须用中文学术表达撰写'))
}
/* 阶段 D：无模型草稿校验（与 preview done / apply 同口径，不写项目） */
{
  const beforeNotes = JSON.stringify(store.getNotes(pid))
  const noteT = { kind: 'note', targetId: 'n2' }
  const v = validateWritingAi({ store, id: pid, body: { actionId: 'note.polish', target: noteT, text: '校验用的新正文。', applyMode: 'replace' } })
  check('校验接口：返回统计 / 警告且不写项目', v && v.wordCount > 0 && v.empty === false && Array.isArray(v.warnings) && JSON.stringify(store.getNotes(pid)) === beforeNotes, v)
  const vEmpty = validateWritingAi({ store, id: pid, body: { actionId: 'note.polish', target: noteT, text: '   \n', applyMode: 'replace' } })
  check('校验接口：空草稿标 empty 并给出不能应用警告', vEmpty.empty === true && vEmpty.warnings.some(w => w.code === 'EMPTY_OUTPUT' && w.message.includes('草稿为空，不能应用')), vEmpty.warnings)
  let badMode = null
  try { validateWritingAi({ store, id: pid, body: { actionId: 'note.polish', target: noteT, text: 'x', applyMode: 'new_chapter' } }) } catch (e) { badMode = e }
  check('校验接口：目标不允许的写回方式与 apply 同口径拒绝', !!badMode && (badMode.status === 400 || /不支持|允许/.test(badMode.message || '')), badMode && badMode.message)
  const selT = { kind: 'selection', sourceKind: 'chapter', targetId: 'c1', selection: { quote: '选段重复句。', before: '开头。', after: '中间。' } }
  const vSel = validateWritingAi({ store, id: pid, body: { actionId: 'selection.polish', target: selT, text: '改后的选段。', applyMode: 'replace_selection' } })
  check('校验接口：选区替换只按选区统计字数基线', vSel && vSel.wordDelta && vSel.wordDelta.before === countWords('选段重复句。') && vSel.wordDelta.after === countWords('改后的选段。'), vSel && vSel.wordDelta)
}
console.log(`\nwriting-ai ok（${passed} 项）`)
