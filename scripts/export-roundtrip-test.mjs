/**
 * 导出完备性与「外部修改回导」测试：
 * 1. DOCX 结构校验（脚注 / 尾注 XML 合法性、超链接、书签、自定义导出清单、单章题名不重复）；
 * 2. 导出质量告警（交叉引用失效、图片缺失、Word 公式说明）；
 * 3. Markdown / DOCX 原样往返（未修改 → 基线完全一致）；
 * 4. Markdown 外部修改 → 预览 → 应用：保留未修改段落的文献引用结构化节点、更新注释、生成新版本与 before-import 快照；
 * 5. stale（导出后本地又改过）确认流程；
 * 6. DOCX 外部修改回导；范围导出回导；无元数据回退匹配；跨项目拒绝。
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import * as plugin from '../index.js'
import { readZip } from '../src/files.js'
import { formatDocument } from '../src/citations.js'
import { buildDocx } from '../src/docx.js'
import { readDocxForImport } from '../src/export-roundtrip.js'

const dataDir = '/tmp/wd-roundtrip-data'
fs.rmSync(dataDir, { recursive: true, force: true })
for (const suffix of ['.git-settings.json', '.backup-settings.json']) fs.rmSync(dataDir + suffix, { force: true })

let route = null
const fakeCtx = {
  llm: {
    listProviders: () => [{ id: 'mock', name: 'Mock' }],
    listModels: () => [{ id: 'mock-fast', name: 'Mock Fast' }],
  },
  inject(services, fn) { fn({ effect: f => f(), webServer: { register: r => { route = r; return () => {} } } }) },
}
plugin.apply(fakeCtx, { dataDir, zoteroMcpUrl: 'http://127.0.0.1:23120/mcp' })
const server = http.createServer((req, res) => { route.handler(req, res) })
await new Promise(r => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}/api/writing-desk`

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + extra : ''))
  passed++
  console.log('ok:', name)
}
async function raw(method, p, body) {
  const res = await fetch(base + p, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const ct = res.headers.get('content-type') || ''
  let json = null
  let buf = null
  if (ct.includes('json')) json = await res.json()
  else buf = Buffer.from(await res.arrayBuffer())
  return { res, status: res.status, json, buf }
}
async function J(method, p, body) {
  const r = await raw(method, p, body)
  if (r.status >= 400) throw new Error(`${method} ${p} -> ${r.status}: ${r.json && r.json.error}`)
  return r.json
}
const b64 = s => Buffer.from(s, 'utf8').toString('base64')

try {
  const created = await J('POST', '/projects', { name: '导出回导测试', zotero: { mode: 'existing', collectionKey: 'V5MQ9I5W', includeSubcollections: false } })
  const pid = created.project.id
  const ref = (created.refs || []).find(r => r && r.status !== 'missing')
  check('测试项目含可用参考文献', !!ref)
  const cite = `[[cite:${ref.key}]]`

  const ch1Draft = [
    `第一段引用文献 ${cite}，带脚注[^1]，链接 [示例](https://example.com/a?b=1&c=2)。`,
    '',
    `第二段不需要修改，再次引用 ${cite}。`,
    '',
    '[[figure:fig1|图标签|图片图题|file_missing]]',
    '',
    '[[tablecap:tab1|表格标题]]',
    '',
    '| 列一 | 列二 |',
    '| --- | --- |',
    '| 数据A | 数据B |',
    '',
    '第三段文末，含失效引用 [[xref:no_such_target|见]]。',
  ].join('\n')
  const ch2Draft = '第二章原有正文，含公式 $x^2$。'
  const saved = await J('PUT', `/projects/${pid}/outline`, {
    chapters: [
      { id: 'ch_one', title: '第一章 导论', draft: ch1Draft, comments: [{ id: 'cm1', marker: 1, body: '脚注初始内容', exportable: true }], children: [] },
      { id: 'ch_two', title: '第二章 方法', draft: ch2Draft, comments: [], children: [] },
    ],
  })
  check('保存两章测试大纲', saved.chapters.length === 2 && saved.chapters[0].draft.includes('脚注[^1]'))

  /* ── 1. DOCX 结构 & 导出告警 ── */
  const dxWhole = await raw('POST', `/projects/${pid}/export`, { format: 'docx' })
  check('整书 DOCX 导出成功', dxWhole.status === 200 && dxWhole.buf && dxWhole.buf.length > 2000)
  const zip = readZip(dxWhole.buf)
  const docXml = zip.read('word/document.xml').toString('utf8')
  const footnotesXml = zip.read('word/footnotes.xml').toString('utf8')
  const endnotesXml = zip.read('word/endnotes.xml').toString('utf8')
  const customXml = zip.read('docProps/custom.xml').toString('utf8')
  const docRelsXml = zip.read('word/_rels/document.xml.rels').toString('utf8')
  check('DOCX 脚注 XML 使用合法 w:footnote 标签', /<w:footnote\s+w:id="1"/.test(footnotesXml) && !/<footnote\s/.test(footnotesXml))
  check('DOCX 尾注 XML 使用合法 w:endnote 标签', /<w:endnote\s+/.test(endnotesXml) && !/<endnotes[\s>]/.test(endnotesXml.replace(/<\/?w:endnotes\b/g, '')))
  check('DOCX 脚注正文随包导出', footnotesXml.includes('脚注初始内容'))
  check('DOCX 超链接保留 href 关系', docXml.includes('<w:hyperlink r:id=') && docRelsXml.includes('https://example.com/a?b=1&amp;c=2') && docRelsXml.includes('TargetMode="External"'))
  check('DOCX 含章节回导书签', docXml.includes('_wd_ch_ch_one') && docXml.includes('_wd_ch_ch_two'))
  check('DOCX 嵌入导出清单自定义属性', customXml.includes('wd_export_meta') && customXml.includes('导出回导测试'))
  check('DOCX 文档题名不重复输出', (docXml.match(/第一章 导论/g) || []).length === 1 && docXml.includes('>导出回导测试<'))
  const warnHeader = dxWhole.res.headers.get('x-writing-desk-warnings') || ''
  const dxWarnings = JSON.parse(decodeURIComponent(warnHeader))
  check('DOCX 导出告警含失效交叉引用 / 缺图 / 公式说明',
    dxWarnings.some(w => w.includes('交叉引用')) && dxWarnings.some(w => w.includes('图片')) && dxWarnings.some(w => w.includes('公式')),
    JSON.stringify(dxWarnings))

  const dxSingle = await raw('POST', `/projects/${pid}/export`, { format: 'docx', chapterIds: ['ch_two'] })
  const singleDocXml = readZip(dxSingle.buf).read('word/document.xml').toString('utf8')
  check('单章 DOCX 不额外输出书题 / 章名只出现一次',
    !singleDocXml.includes('>导出回导测试<') && (singleDocXml.match(/第二章 方法/g) || []).length === 1,
    JSON.stringify({ hasTitle: singleDocXml.includes('导出回导测试'), count: (singleDocXml.match(/第二章 方法/g) || []).length }))

  /* ── 2. Markdown 原样往返预览 ── */
  const mdWhole = await J('POST', `/projects/${pid}/export`, { format: 'md' })
  check('Markdown 导出返回导出 ID 与章节锚点', !!mdWhole.exportId && mdWhole.markdown.includes('<!-- wd-chapter:ch_one -->') && mdWhole.markdown.includes('wd-export:v1:'))
  const mdBuf = mdWhole.markdown
  const previewSameMd = await J('POST', `/projects/${pid}/export/import/preview`, { filename: mdWhole.filename, format: 'md', dataBase64: b64(mdBuf) })
  check('Markdown 原样回导：无修改', previewSameMd.hasMeta && previewSameMd.changedCount === 0 && previewSameMd.unchangedCount === 2 && previewSameMd.canApply === false, JSON.stringify(previewSameMd.chapters.map(x => [x.id, x.status, x.bodyChanged, x.notesChanged])))

  /* ── 3. DOCX 原样往返预览 ── */
  const dxPreviewSame = await J('POST', `/projects/${pid}/export/import/preview`, { filename: '整书.docx', format: 'docx', dataBase64: dxWhole.buf.toString('base64') })
  check('DOCX 原样回导：无修改', dxPreviewSame.hasMeta && dxPreviewSame.changedCount === 0 && dxPreviewSame.unchangedCount === 2, JSON.stringify(dxPreviewSame.chapters.map(x => ({ id: x.id, st: x.status, body: x.bodyChanged, notes: x.notesChanged, blocks: x.blocksChanged, w: x.deltaWords }))))

  /* ── 4. Markdown 外部修改：标题 / 正文 / 新增段落 / 注释 / 图题表题保持 ── */
  let editedMd = mdBuf
  editedMd = editedMd.replace('## 第一章 导论', '## 第一章 导论（修订）')
  editedMd = editedMd.replace('第一段引用文献', '第一段引用文献（外部补充）')
  editedMd = editedMd.replace('第二段不需要修改，再次引用', '第二段不需要修改，再次引用') // 保持不变，验证结构化引用保留
  editedMd = editedMd.replace('第三段文末，含失效引用', '第三段文末（外部重写），含失效引用')
  editedMd = editedMd.replace('脚注初始内容', '脚注外部修订内容')
  editedMd = editedMd.replace('第二章原有正文', '第二章原有正文（外部改动）')
  const prevEdited = await J('POST', `/projects/${pid}/export/import/preview`, { filename: '外部修改.md', format: 'md', dataBase64: b64(editedMd) })
  const itemOne = prevEdited.chapters.find(x => x.id === 'ch_one')
  const itemTwo = prevEdited.chapters.find(x => x.id === 'ch_two')
  check('外部修改预览：第一章标题/正文/注释均识别',
    itemOne && itemOne.status === 'changed' && itemOne.titleChanged && itemOne.bodyChanged && itemOne.notesUpdated === 1 && itemOne.staleSinceExport === false,
    JSON.stringify(itemOne))
  check('外部修改预览：第二章识别改动', itemTwo && itemTwo.status === 'changed' && itemTwo.bodyChanged && !itemTwo.titleChanged)
  check('修改段落含结构化引用时给出提醒',
    itemOne.structuredRefsAtRisk && prevEdited.warnings.some(w => w.includes('结构化')) || prevEdited.warnings.some(w => w.includes('普通文字')),
    JSON.stringify(prevEdited.warnings))
  check('外部修改预览未写入本地', (await J('GET', `/projects/${pid}/outline`)).chapters[0].title === '第一章 导论')

  const versionsBefore = await J('GET', `/projects/${pid}/versions`)
  const appliedMd = await J('POST', `/projects/${pid}/export/import/apply`, { filename: '外部修改.md', format: 'md', dataBase64: b64(editedMd) })
  check('应用外部修改：生成新版本并报告改动章节', appliedMd.applied.length === 2 && appliedMd.version && appliedMd.version.reason === 'commit' && appliedMd.versions.length >= versionsBefore.versions.length + 2, JSON.stringify({ applied: appliedMd.applied, versions: appliedMd.versions.map(v => [v.reason, v.label]) }))
  check('应用前自动留 before-import 快照', appliedMd.versions.some(v => v.reason === 'before-import' && String(v.label).includes('导入外部修改前')))
  const afterMd = await J('GET', `/projects/${pid}/outline`)
  const c1 = afterMd.chapters.find(c => c.id === 'ch_one')
  const c2 = afterMd.chapters.find(c => c.id === 'ch_two')
  check('应用后标题更新', c1.title === '第一章 导论（修订）')
  check('应用后正文含外部修改', c1.draft.includes('（外部补充）') && c1.draft.includes('第三段文末（外部重写）'))
  check('未修改段落保留文献引用结构化对象', (c1.draft.match(/\[\[cite:/g) || []).length === 1 && c1.draft.includes('第二段不需要修改，再次引用 [[cite:' + ref.key + ']]'))
  check('修改段落中的引用按导入显示文字保留', !c1.draft.includes('[[cite:' + ref.key + ']][[cite') && c1.draft.split('（外部补充）')[1].includes('[1]'))
  check('注释正文按导入内容更新', Array.isArray(c1.comments) && c1.comments.some(cm => cm.marker === 1 && cm.body === '脚注外部修订内容'))
  check('图题 / 表题 / 表格保持', c1.draft.includes('[[figure:fig1|图标签|图片图题|file_missing]]') && c1.draft.includes('[[tablecap:tab1|表格标题]]') && c1.draft.includes('| 列一 | 列二 |'))
  check('第二章正文更新', c2.draft.includes('第二章原有正文（外部改动）'))

  /* ── 5. stale 确认 ── */
  const nowOutline = await J('GET', `/projects/${pid}/outline`)
  const staleList = JSON.parse(JSON.stringify(nowOutline.chapters))
  staleList.find(c => c.id === 'ch_one').draft += '\n\n本机导出后又补的一段。'
  await J('PUT', `/projects/${pid}/outline`, { chapters: staleList })
  const prevStale = await J('POST', `/projects/${pid}/export/import/preview`, { filename: '外部修改.md', format: 'md', dataBase64: b64(editedMd) })
  const staleItem = prevStale.chapters.find(x => x.id === 'ch_one')
  check('stale 检测：导出后本地改动被标出并要求确认',
    prevStale.requiresStaleConfirm && staleItem.staleSinceExport && staleItem.bodyChanged && prevStale.chapters.find(x => x.id === 'ch_two').status === 'unchanged',
    JSON.stringify({ req: prevStale.requiresStaleConfirm, stale: staleItem.staleSinceExport, two: prevStale.chapters.find(x => x.id === 'ch_two').status }))
  const staleNoConfirm = await raw('POST', `/projects/${pid}/export/import/apply`, { filename: '外部修改.md', format: 'md', dataBase64: b64(editedMd) })
  check('stale 未确认时拒绝导入（409）', staleNoConfirm.status === 409 && String(staleNoConfirm.json.error).includes('确认'))
  const staleApplied = await J('POST', `/projects/${pid}/export/import/apply`, { filename: '外部修改.md', format: 'md', dataBase64: b64(editedMd), allowStale: true })
  check('stale 确认后应用成功', staleApplied.applied.length === 1 && staleApplied.applied[0].id === 'ch_one')
  const afterStale = await J('GET', `/projects/${pid}/outline`)
  check('确认覆盖后本地新增段被文件内容替换', !afterStale.chapters.find(c => c.id === 'ch_one').draft.includes('本机导出后又补的一段'))

  /* ── 6. DOCX 外部修改回导 ── */
  const dxFresh = await raw('POST', `/projects/${pid}/export`, { format: 'docx' })
  const freshZip = readZip(dxFresh.buf)
  const freshMeta = readDocxForImport(dxFresh.buf).meta
  check('新鲜 DOCX 可读出导出清单', freshMeta && freshMeta.projectId === pid && freshMeta.chapters.length === 2)
  const freshOutline = await J('GET', `/projects/${pid}/outline`)
  const refsNow = (await J('GET', `/projects/${pid}`)).refs || created.refs
  const fmt = await formatDocument({ chapters: freshOutline.chapters, refs: refsNow, styleKey: 'gb7714', zotero: null })
  const patchedFmt = new Map(fmt.formatted)
  patchedFmt.set('ch_one', String(patchedFmt.get('ch_one') || '').replace('第一段引用文献', '第一段引用文献（Word 外部加字）'))
  const syntheticDocx = buildDocx({
    title: freshMeta.docTitle,
    docTitle: freshMeta.docTitle,
    chapters: freshOutline.chapters,
    formatted: patchedFmt,
    references: fmt.references,
    formattedComments: fmt.formattedComments || new Map(),
    noteStyle: 'footnote',
    images: new Map(),
    exportMeta: freshMeta,
  })
  const prevDxEdit = await J('POST', `/projects/${pid}/export/import/preview`, { filename: '外部修改.docx', format: 'docx', dataBase64: syntheticDocx.toString('base64') })
  const dxItem1 = prevDxEdit.chapters.find(x => x.id === 'ch_one')
  const dxItem2 = prevDxEdit.chapters.find(x => x.id === 'ch_two')
  check('DOCX 外部修改预览识别改动章节', dxItem1 && dxItem1.status === 'changed' && dxItem1.bodyChanged && dxItem2 && dxItem2.status === 'unchanged', JSON.stringify(prevDxEdit.chapters.map(x => [x.id, x.status, x.bodyChanged, x.deltaWords])))
  const appliedDx = await J('POST', `/projects/${pid}/export/import/apply`, { filename: '外部修改.docx', format: 'docx', dataBase64: syntheticDocx.toString('base64') })
  check('DOCX 外部修改应用成功并生成版本', appliedDx.applied.length === 1 && appliedDx.version && appliedDx.version.reason === 'commit')
  const afterDx = await J('GET', `/projects/${pid}/outline`)
  const dxC1 = afterDx.chapters.find(c => c.id === 'ch_one')
  check('DOCX 修改写回且注释/引用保留', dxC1.draft.includes('（Word 外部加字）') && dxC1.draft.includes('[[cite:' + ref.key + ']]') || (dxC1.draft.includes('（Word 外部加字）') && dxC1.draft.includes('（外部补充）')))

  /* ── 7. 范围导出回导（只动所选章节） ── */
  const mdScoped = await J('POST', `/projects/${pid}/export`, { format: 'md', chapterIds: ['ch_two'] })
  const scopedEdited = mdScoped.markdown.replace('第二章原有正文（外部改动）', '第二章原有正文（节选回导改动）')
  const prevScoped = await J('POST', `/projects/${pid}/export/import/preview`, { filename: mdScoped.filename, format: 'md', dataBase64: b64(scopedEdited) })
  check('范围导出预览只列出导出章节', prevScoped.hasMeta && prevScoped.chapters.length === 1 && prevScoped.chapters[0].id === 'ch_two' && prevScoped.chapters[0].status === 'changed')
  const beforeScoped = await J('GET', `/projects/${pid}/outline`)
  const appliedScoped = await J('POST', `/projects/${pid}/export/import/apply`, { filename: mdScoped.filename, format: 'md', dataBase64: b64(scopedEdited) })
  const afterScoped = await J('GET', `/projects/${pid}/outline`)
  check('范围导出回导只更新所选章节',
    appliedScoped.applied.length === 1 && appliedScoped.applied[0].id === 'ch_two' &&
    afterScoped.chapters.find(c => c.id === 'ch_two').draft.includes('节选回导改动') &&
    afterScoped.chapters.find(c => c.id === 'ch_one').draft === beforeScoped.chapters.find(c => c.id === 'ch_one').draft)

  /* ── 8. 无导出标记（旧文件 / 标记被删）按标题回退匹配 ── */
  const mdNoMeta = mdScoped.markdown
    .replace(/<!--\s*wd-chapter:[\w-]+\s*-->/g, '')
    .replace(/<!--\s*wd-export:v1:[A-Za-z0-9+/=]+\s*-->/g, '')
    .replace('第二章原有正文（节选回导改动）', '第二章原有正文（旧文件回退匹配）')
  const prevNoMeta = await J('POST', `/projects/${pid}/export/import/preview`, { filename: '旧文件.md', format: 'md', dataBase64: b64(mdNoMeta) })
  check('无导出标记时回退按标题匹配并告警',
    prevNoMeta.hasMeta === false && prevNoMeta.chapters.length === 1 && prevNoMeta.chapters[0].id === 'ch_two' &&
    prevNoMeta.chapters[0].status === 'changed' && prevNoMeta.warnings.some(w => w.includes('未找到导出标记')),
    JSON.stringify(prevNoMeta))

  /* ── 9. 跨项目文件拒绝 ── */
  const other = await J('POST', '/projects', { name: '另一个项目', zotero: { mode: 'existing', collectionKey: 'V5MQ9I5W', includeSubcollections: false } })
  const mismatch = await raw('POST', `/projects/${other.project.id}/export/import/preview`, { filename: mdWhole.filename, format: 'md', dataBase64: b64(mdWhole.markdown) })
  check('其他项目的导出文件拒绝导入（400）', mismatch.status === 400 && String(mismatch.json.error).includes('其他项目'))

  /* ── 10. 损坏 / 空上传校验 ── */
  const badDocx = await raw('POST', `/projects/${pid}/export/import/preview`, { filename: 'bad.docx', format: 'docx', dataBase64: b64('not a zip') })
  check('损坏 DOCX 返回 400', badDocx.status === 400 && String(badDocx.json.error).includes('DOCX'))
  const emptyUp = await raw('POST', `/projects/${pid}/export/import/preview`, { filename: 'empty.md', format: 'md', dataBase64: '' })
  check('空上传返回 400', emptyUp.status === 400)

  console.log(`\nexport roundtrip ok (${passed} checks)`)
} finally {
  await new Promise(r => server.close(r))
}