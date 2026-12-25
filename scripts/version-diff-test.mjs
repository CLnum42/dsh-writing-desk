// 版本对比 2.0 的纯函数 + 局部恢复服务测试（不依赖 Zotero / HTTP）。
import fs from 'node:fs'
import { createStore } from '../src/store.js'
import { vdiffWordTokens, vdiffWords, vdiffLines, vdiffAlignRows, vdiffRestoreParagraph } from '../src/shared/version-diff.js'
import { createSnapshot, restoreVersionPart, updateVersionMeta } from '../src/versions.js'
import { draftFingerprint } from '../src/outline.js'

const fail = msg => { throw new Error(msg) }
const ok = (cond, msg) => { if (!cond) fail(msg) }

// ── 纯函数：词级切分与重建 ──
{
  const samples = ['翻译要保留原文的声音。', 'Hello, world! 2026 年 —— 中文，English mixed.', 'emoji 🚀 也要保留\n\n第二段']
  for (const s of samples) ok(vdiffWordTokens(s).join('') === s, `word tokens should rebuild source: ${s}`)
  const ops = vdiffWords('翻译要保留原文的声音。', '翻译应当保留原文的语气与声音。')
  ok(ops.some(o => o.t === 'del' && o.s) && ops.some(o => o.t === 'add' && o.s), 'word diff should include add/del spans')
  ok(ops.filter(o => o.t !== 'add').map(o => o.s).join('') === '翻译要保留原文的声音。', 'old text must rebuild from same+del')
  ok(ops.filter(o => o.t !== 'del').map(o => o.s).join('') === '翻译应当保留原文的语气与声音。', 'new text must rebuild from same+add')
  // 大段落走 Myers（token 乘积 > 1.5M），验证重建正确
  const A = Array.from({ length: 1300 }, (_, i) => `词${i} `)
  const B = A.slice()
  for (const i of [10, 300, 700, 1200]) { B[i] = `改${i} `; B.splice(i + 3, 0, `新增${i} `) }
  const big = vdiffWords(A.join(''), B.join(''))
  ok(big.filter(o => o.t !== 'add').map(o => o.s).join('') === A.join(''), 'Myers diff old rebuild failed')
  ok(big.filter(o => o.t !== 'del').map(o => o.s).join('') === B.join(''), 'Myers diff new rebuild failed')
  const lines = vdiffLines('第一行\n第二行旧\n第三行', '第一行\n第二行新\n第三行')
  ok(lines.some(o => o.t === 'del' && o.s === '第二行旧') && lines.some(o => o.t === 'add' && o.s === '第二行新'), 'line diff should mark changed lines')
}

// ── 纯函数：段落对齐 / 按段恢复只动目标段 ──
{
  const oldText = '第一段。\n\n第二段旧。\n\n第三段不变。'
  const curText = '第一段。\n\n第二段新。\n\n第三段不变。\n\n第四段新增。'
  const rows = vdiffAlignRows(oldText, curText, { unit: 'paragraph', inline: true })
  ok(rows.some(r => r.kind === 'change' && r.a === 1 && r.b === 1 && r.segs), 'paragraph change row expected')
  ok(rows.some(r => r.kind === 'add' && r.b === 3 && r.pos === 3), 'paragraph add row expected')
  ok(rows.some(r => r.kind === 'same' && r.aText === '第三段不变。'), 'paragraph same row expected')
  const rep = vdiffRestoreParagraph(curText, oldText, 1)
  ok(rep.changed && rep.action === 'replace' && rep.draft === '第一段。\n\n第二段旧。\n\n第三段不变。\n\n第四段新增。', 'restore paragraph replace mismatch: ' + JSON.stringify(rep))
  const ins = vdiffRestoreParagraph('第一段。\n\n第三段不变。', oldText, 1)
  ok(ins.changed && ins.action === 'insert' && ins.draft === '第一段。\n\n第二段旧。\n\n第三段不变。', 'restore missing paragraph insert mismatch: ' + JSON.stringify(ins))
  const same = vdiffRestoreParagraph(oldText, oldText, 1)
  ok(!same.changed && same.action === 'same', 'same paragraph should be no-op')
  const missing = vdiffRestoreParagraph(curText, oldText, 99)
  ok(!missing.changed && missing.missing, 'invalid paragraph index should be missing')
  // 超过 DP 阈值的段落走 Myers 对齐
  const pA = Array.from({ length: 900 }, (_, i) => `段${i} `).join('')
  const pB = pA.replace('段450 ', '段四百五十 ')
  const pRows = vdiffAlignRows(pA, pB, { unit: 'paragraph', inline: true })
  ok(pRows.length === 1 && pRows[0].kind === 'change' && pRows[0].segs, 'large paragraph alignment should produce change row')
}

// ── 耗时：1 万字章节逐段词级差异 + 对齐 < 150ms ──
{
  const paras = Array.from({ length: 190 }, (_, i) => `第${i + 1}段，翻译研究关注语言转换中的意义协商与声音保留，作者需要在忠实与通顺之间做出取舍。段落编号 ${i + 1}。`)
  const oldText = paras.join('\n\n')
  const curText = paras.map((p, i) => i === 20 ? p.replace('意义协商', '语境重构').replace('声音保留', '语气再现') : (i === 55 ? p + '补充一句。' : p)).join('\n\n')
  ok(oldText.replace(/\s/g, '').length >= 9000, 'fixture should be ~10k chars')
  const t0 = performance.now()
  for (let n = 0; n < 2; n++) {
    const rows = vdiffAlignRows(oldText, curText, { unit: 'paragraph', inline: true })
    ok(rows.filter(r => r.kind !== 'same').length >= 2, 'expected changed rows')
  }
  const ms = (performance.now() - t0) / 2
  console.log(`version diff perf (${oldText.length} chars): ${ms.toFixed(1)}ms`)
  ok(ms < 150, `word diff of ~10k chapter should stay under 150ms, got ${ms.toFixed(1)}ms`)
}

// ── 服务层：快照备注 + 按段 / 按章局部恢复 + 冲突 + 任意版本互比 ──
{
  const dataDir = '/tmp/wd-version-diff-test'
  fs.rmSync(dataDir, { recursive: true, force: true })
  const store = createStore(dataDir)
  const pid = 'p_vdiff'
  const now = new Date().toISOString()
  const project = store.createProject({ id: pid, name: '版本局部恢复测试', createdAt: now, updatedAt: now, outlineRevision: 0, zotero: { mode: 'none', libraryID: null, collectionKey: '', rootCollectionKey: null, includeSubcollections: false } })
  store.saveOutline(pid, [
    { id: 'vd_c1', title: '第一章', draft: '第一段。\n\n第二段旧。', children: [{ id: 'vd_c1s', title: '子节', draft: '子节正文' }] },
    { id: 'vd_c2', title: '第二章', draft: '第二章不动' },
  ])
  const v1 = createSnapshot(store, pid, { label: '初稿', reason: 'manual', note: '保留原始措辞' })
  ok(v1.note === '保留原始措辞', 'snapshot should store note')
  let snap = store.getVersionSnapshot(pid, v1.id)
  ok(snap.note === '保留原始措辞' && snap.chapters[0].draft.includes('第二段旧'), 'snapshot note/content mismatch')
  const meta = updateVersionMeta(store, pid, v1.id, { label: '初稿（标注）', note: '投稿前对照' })
  ok(meta.version.label === '初稿（标注）' && meta.version.note === '投稿前对照', 'updateVersionMeta mismatch')
  snap = store.getVersionSnapshot(pid, v1.id)
  ok(snap.label === '初稿（标注）' && snap.note === '投稿前对照' && snap.chapters[0].draft.includes('第二段旧'), 'snapshot meta patch should not touch content')

  // 当前改：第一章第二段改写 + 新增第三段；子节与第二章也改
  store.saveOutline(pid, [
    { id: 'vd_c1', title: '第一章', draft: '第一段。\n\n第二段新。\n\n第三段新。', children: [{ id: 'vd_c1s', title: '子节', draft: '子节已改' }] },
    { id: 'vd_c2', title: '第二章', draft: '第二章也改了' },
  ])
  const saved = store.saveOutline(pid, [
    { id: 'vd_c1', title: '第一章', draft: '第一段。\n\n第二段新。\n\n第三段新。', children: [{ id: 'vd_c1s', title: '子节', draft: '子节已改' }] },
    { id: 'vd_c2', title: '第二章', draft: '第二章也改了' },
  ])
  let cur = store.getOutline(pid)
  const curCh1 = cur.find(c => c.id === 'vd_c1')
  const curHash = draftFingerprint(curCh1.draft)
  const versionsBefore = store.getVersionIndex(pid).length
  // 冲突
  let conflict = null
  try { restoreVersionPart(store, pid, v1.id, { chapterId: 'vd_c1', scope: 'paragraph', paragraphIndex: 1, expectedDraftHash: 'stale' }) } catch (e) { conflict = e }
  ok(conflict && conflict.status === 409 && conflict.code === 'VERSION_RESTORE_CONFLICT', 'stale hash should throw 409 conflict')
  ok(store.getVersionIndex(pid).length === versionsBefore, 'conflict should not create snapshot')
  ok(store.getOutline(pid).find(c => c.id === 'vd_c1').draft === curCh1.draft, 'conflict should not modify draft')

  // 按段恢复：只改第二段
  const part = restoreVersionPart(store, pid, v1.id, { chapterId: 'vd_c1', scope: 'paragraph', paragraphIndex: 1, expectedDraftHash: curHash })
  const afterPart = store.getOutline(pid)
  const pCh1 = afterPart.find(c => c.id === 'vd_c1')
  ok(pCh1.draft === '第一段。\n\n第二段旧。\n\n第三段新。', 'paragraph restore draft mismatch: ' + JSON.stringify(pCh1.draft))
  ok(afterPart.find(c => c.id === 'vd_c2').draft === '第二章也改了', 'paragraph restore touched other chapter')
  ok(afterPart.find(c => c.id === 'vd_c1').children[0].draft === '子节已改', 'paragraph restore touched child chapter')
  ok(part.beforeVersionId && store.getVersionIndex(pid).find(v => v.id === part.beforeVersionId).reason === 'before-restore', 'before-restore snapshot missing')
  // 再恢复同一段 -> unchanged
  const partSame = restoreVersionPart(store, pid, v1.id, { chapterId: 'vd_c1', scope: 'paragraph', paragraphIndex: 1, expectedDraftHash: draftFingerprint(pCh1.draft) })
  ok(partSame.unchanged === true, 'same paragraph restore should be unchanged')
  ok(store.getVersionIndex(pid).length === part.versions.length, 'unchanged restore should not add snapshot')

  // 按章恢复：子节 / 第二章保持当前；第一章回退
  const chap = restoreVersionPart(store, pid, v1.id, { chapterId: 'vd_c1', scope: 'chapter', expectedDraftHash: draftFingerprint(pCh1.draft) })
  const afterChap = store.getOutline(pid)
  ok(afterChap.find(c => c.id === 'vd_c1').draft === '第一段。\n\n第二段旧。', 'chapter restore draft mismatch')
  ok(afterChap.find(c => c.id === 'vd_c1').children[0].draft === '子节已改', 'chapter restore must preserve children')
  ok(afterChap.find(c => c.id === 'vd_c2').draft === '第二章也改了', 'chapter restore touched other chapter')
  ok(chap.versions[0].id === chap.beforeVersionId, 'chapter restore before snapshot should be at head')

  // 任意两个版本互比：v2 作为路径、fromVersionId 指向 v1
  store.saveOutline(pid, [
    { id: 'vd_c1', title: '第一章', draft: '版本二正文', children: [{ id: 'vd_c1s', title: '子节', draft: '子节正文' }] },
    { id: 'vd_c2', title: '第二章', draft: '第二章不动' },
  ])
  const v2 = createSnapshot(store, pid, { label: '二稿', reason: 'manual', note: '第二版' })
  const beforeCross = store.getOutline(pid).find(c => c.id === 'vd_c1')
  const cross = restoreVersionPart(store, pid, v2.id, { chapterId: 'vd_c1', scope: 'chapter', fromVersionId: v1.id, expectedDraftHash: draftFingerprint(beforeCross.draft) })
  ok(cross.chapters.find(c => c.id === 'vd_c1').draft === '第一段。\n\n第二段旧。', 'cross-version restore should use fromVersionId snapshot')
  const cleared = updateVersionMeta(store, pid, v2.id, { note: '' })
  ok(cleared.version.note === undefined, 'empty note should clear note')
  fs.rmSync(dataDir, { recursive: true, force: true })
}

// ── 富文章节的按段 / 按章恢复必须保留章节 doc JSON（不能降级成纯 Markdown 并删掉 JSON） ──
{
  const dataDir = '/tmp/wd-version-diff-doc-test'
  fs.rmSync(dataDir, { recursive: true, force: true })
  const store = createStore(dataDir)
  const pid = 'p_vdoc'
  const now = new Date().toISOString()
  store.createProject({ id: pid, name: '富文局部恢复测试', createdAt: now, updatedAt: now, outlineRevision: 0, zotero: { mode: 'none', libraryID: null, collectionKey: '', rootCollectionKey: null, includeSubcollections: false } })
  const mkDoc = texts => ({ type: 'doc', content: texts.map(t => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) })
  store.saveOutline(pid, [{ id: 'doc_c1', title: '富文章节', doc: mkDoc(['第一段。', '第二段旧。']) }])
  const dv1 = createSnapshot(store, pid, { label: '富文初稿', reason: 'manual' })
  ok(!!store.readChapterDoc(pid, 'doc_c1'), 'initial rich doc should be saved as chapter JSON')

  store.saveChapterContent(pid, 'doc_c1', { doc: mkDoc(['第一段。', '第二段新。']) })
  let curDocNode = store.getOutline(pid).find(c => c.id === 'doc_c1')
  restoreVersionPart(store, pid, dv1.id, { chapterId: 'doc_c1', scope: 'paragraph', paragraphIndex: 1, expectedDraftHash: draftFingerprint(curDocNode.draft) })
  const afterPartDoc = store.readChapterDoc(pid, 'doc_c1')
  const afterPartNode = store.getOutline(pid).find(c => c.id === 'doc_c1')
  ok(!!afterPartDoc && JSON.stringify(afterPartDoc).includes('第二段旧') && afterPartNode.hasDoc === true,
    'paragraph restore should keep rich doc JSON: ' + JSON.stringify({ hasDoc: afterPartNode.hasDoc, doc: afterPartDoc }))
  ok(afterPartNode.draft === '第一段。\n\n第二段旧。', 'rich paragraph restore draft mismatch: ' + JSON.stringify(afterPartNode.draft))

  store.saveChapterContent(pid, 'doc_c1', { doc: mkDoc(['第一段。', '第二段又改。']) })
  const beforeChapterNode = store.getOutline(pid).find(c => c.id === 'doc_c1')
  restoreVersionPart(store, pid, dv1.id, { chapterId: 'doc_c1', scope: 'chapter', expectedDraftHash: draftFingerprint(beforeChapterNode.draft) })
  const afterChapDoc = store.readChapterDoc(pid, 'doc_c1')
  const afterChapNode = store.getOutline(pid).find(c => c.id === 'doc_c1')
  ok(!!afterChapDoc && JSON.stringify(afterChapDoc).includes('第二段旧') && afterChapNode.hasDoc === true,
    'chapter restore should keep rich doc JSON: ' + JSON.stringify({ hasDoc: afterChapNode.hasDoc, doc: afterChapDoc }))
  fs.rmSync(dataDir, { recursive: true, force: true })
}

console.log('version diff / version compare 2.0 ok')
