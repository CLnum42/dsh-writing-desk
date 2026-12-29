/**
 * 导出完备性与「外部修改回导」测试：
 * 1. DOCX 结构校验（脚注 / 尾注 XML 合法性、超链接、书签、自定义导出清单、单章题名不重复）；
 * 2. 导出质量告警（交叉引用失效、图片缺失）与 Word 原生 OMML 公式；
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
import { readDocxForImport, mergeImportedRichDoc, toRichDoc } from '../src/export-roundtrip.js'
import { richDocToMarkdown } from '../src/shared/rich-text.js'
import { decodeXml } from '../src/export-meta.js'
import { canonicalizeImportedBody } from '../src/export-canonical.js'

const dataDir = '/tmp/wd-roundtrip-data'
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })
for (const suffix of ['.git-settings.json', '.backup-settings.json']) fs.rmSync(dataDir + suffix, { force: true })

let route = null
const fakeCtx = {
  llm: {
    listProviders: () => [{ id: 'mock', name: 'Mock' }],
    listModels: () => [{ id: 'mock-fast', name: 'Mock Fast' }],
  },
  effect(fn) { return fn() },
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

/* R1：XML 实体解码与图题 / 表题匹配收口后的行为锁定 */
check('decodeXml：实体解码与 null 兜底', decodeXml('&lt;a&gt;&amp;&#x41;&#66;&quot;&apos;') === '<a>&AB"\'')
check('decodeXml：null / undefined 返回空串', decodeXml(null) === '' && decodeXml(undefined) === '')
check('decodeXml：越界 / 零值数字实体不抛错并原样保留', decodeXml('A&#x110000;B&#999999999;C&#0;D&#x41;&#66;') === 'A&#x110000;B&#999999999;C&#0;DAB', decodeXml('A&#x110000;B&#999999999;C&#0;D&#x41;&#66;'))
{
  const warnings = []
  const imported = canonicalizeImportedBody('**图 1**　测试图题\n\n正文\n\n表 2　测试表题\n\n| 列一 |\n| --- |\n| 甲 |', {
    chapterId: 'c1', snapshot: { figures: [], tables: [] }, chapterTitle: '第一章',
    translateNote: (_s, id) => '[^' + id + ']', warnings, noteDefs: new Map(), tableSeqOffset: 0,
  })
  check('图题 / 表题两种书写格式均规范为内部标记', imported.text.includes('[[figure:imp_fig_c1_1|图 1|测试图题]]') && imported.text.includes('[[tablecap:imp_tbl_c1_2|测试表题]]') && warnings.length === 2, imported.text)
}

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
  const ch2Draft = '第二章原有正文，含公式 $x^2$。\n\n$$\\frac{a}{b}$$\n\n公式段落之后的正文。'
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
  check('DOCX 公式导出为 Word 原生 OMML（行内 m:oMath / 块级 m:oMathPara）',
    /<m:oMath\b/.test(docXml) && /<m:oMathPara\b/.test(docXml) && /<m:f>/.test(docXml) && /<m:sSup>/.test(docXml),
    docXml.slice(Math.max(0, docXml.indexOf('m:oMath') - 100), docXml.indexOf('m:oMath') + 260))
  check('DOCX 导出响应带公式计数，成功转换不再报「LaTeX 文本」降级告警',
    dxWhole.res.headers.get('x-writing-desk-math-count') === '2' && !dxWhole.res.headers.get('x-writing-desk-math-failures'),
    JSON.stringify({ count: dxWhole.res.headers.get('x-writing-desk-math-count'), failures: dxWhole.res.headers.get('x-writing-desk-math-failures') }))
  const mathMeta = readDocxForImport(dxWhole.buf).meta
  const mathSnap = mathMeta && mathMeta.chapters.find(c => c.id === 'ch_two')?.math
  check('导出清单保存每章原始 TeX（回导时可还原未改公式的写法）',
    Array.isArray(mathSnap) && mathSnap.length === 2 && mathSnap[0].tex === 'x^2' && !mathSnap[0].display
      && mathSnap[1].tex === '\\frac{a}{b}' && mathSnap[1].display === true, JSON.stringify(mathSnap))
  const warnHeader = dxWhole.res.headers.get('x-writing-desk-warnings') || ''
  const dxWarnings = JSON.parse(decodeURIComponent(warnHeader))
  check('DOCX 导出告警含失效交叉引用 / 缺图，且不误报公式降级',
    dxWarnings.some(w => w.includes('交叉引用')) && dxWarnings.some(w => w.includes('图片')) && !dxWarnings.some(w => w.includes('公式')),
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
  check('修改段落中的文献引用 / 交叉引用自动还原，不再降级为普通文字',
    itemOne.structuredRefsAtRisk === false && itemOne.restoredStructured === 2 && !prevEdited.warnings.some(w => w.includes('结构化') || w.includes('普通文字')),
    JSON.stringify({ risk: itemOne.structuredRefsAtRisk, restored: itemOne.restoredStructured, warnings: prevEdited.warnings }))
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
  check('未修改段落保留文献引用结构化对象', (c1.draft.match(/\[\[cite:/g) || []).length === 2 && c1.draft.includes('第二段不需要修改，再次引用 [[cite:' + ref.key + ']]'))
  check('修改段落中的文献引用 / 交叉引用还原为结构化对象',
    c1.draft.includes('（外部补充） [[cite:' + ref.key + ']]') && c1.draft.includes('[[xref:no_such_target|见]]'),
    c1.draft)
  const c1Doc = (await J('GET', `/projects/${pid}/chapters/ch_one/doc`)).doc
  const c1DocJson = JSON.stringify(c1Doc)
  check('章节 doc 中确实写回 citation / xref 结构化节点', c1DocJson.includes('"type":"citation"') && c1DocJson.includes('"type":"xref"') && c1DocJson.includes(ref.key))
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
  check('DOCX 修改写回且修改段落引用还原为结构化对象',
    dxItem1.structuredRefsAtRisk === false && dxItem1.restoredStructured === 1 &&
    dxC1.draft.includes('（Word 外部加字）（外部补充） [[cite:' + ref.key + ']]') &&
    (dxC1.draft.match(/\[\[cite:/g) || []).length === 2,
    JSON.stringify({ restored: dxItem1.restoredStructured, draft: dxC1.draft }))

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

  /* ── 11. 显示文字被改写 / 删除：部分还原 + 降级提醒 ── */
  const before3 = await J('GET', `/projects/${pid}/outline`)
  const ch3Draft = [
    `甲段引用 ${cite} 与 ${cite}。`,
    '',
    `乙段引用 ${cite}，并交叉引用 [[xref:ch_two|见]]。`,
  ].join('\n')
  await J('PUT', `/projects/${pid}/outline`, { chapters: [...before3.chapters, { id: 'ch_three', title: '第三章 风险用例', draft: ch3Draft, children: [] }] })
  const md3 = await J('POST', `/projects/${pid}/export`, { format: 'md', chapterIds: ['ch_three'] })
  const lines3 = md3.markdown.split('\n')
  const iA = lines3.findIndex(l => l.startsWith('甲段引用'))
  const iB = lines3.findIndex(l => l.startsWith('乙段引用'))
  lines3[iA] = lines3[iA].replace(/\[\d+\]/g, '[改写]')        // 甲段两处引用显示文字都被改写 → 无法还原
  lines3[iB] = lines3[iB].replace(/（见 第 \d+ 节）|【交叉引用已失效】/, '（见前文）') // 乙段交叉引用被改写，文献引用保持
  const edited3 = lines3.join('\n')
  const prev3 = await J('POST', `/projects/${pid}/export/import/preview`, { filename: '风险用例.md', format: 'md', dataBase64: b64(edited3) })
  const item3 = prev3.chapters.find(x => x.id === 'ch_three')
  check('显示文字被改写的引用无法还原：保留普通文字、给出降级提醒，其余引用仍自动还原',
    item3 && item3.restoredStructured === 1 && item3.structuredRefsAtRisk === true &&
    prev3.warnings.some(w => w.includes('结构化') && w.includes('普通文字')),
    JSON.stringify({ item3, warnings: prev3.warnings }))
  const applied3 = await J('POST', `/projects/${pid}/export/import/apply`, { filename: '风险用例.md', format: 'md', dataBase64: b64(edited3) })
  const after3 = await J('GET', `/projects/${pid}/outline`)
  const c3 = after3.chapters.find(c => c.id === 'ch_three')
  const c3Lines = c3.draft.split('\n').filter(Boolean)
  check('甲段引用降级为普通文字，乙段文献引用还原为结构化引用',
    applied3.applied.length === 1 && c3Lines[0].includes('[改写]') && !c3Lines[0].includes('[[cite:') &&
    c3Lines[1].includes('[[cite:' + ref.key + ']]') && c3Lines[1].includes('（见前文）') && !c3Lines[1].includes('[[xref:'),
    c3.draft)

  /* ── 12. mergeImportedRichDoc 单元用例（拆分 / 合并 / 相邻引用 / 前缀后缀） ── */
  const d1 = mergeImportedRichDoc({
    originalDoc: toRichDoc('第一段 [[cite:KEY1]] 引用。\n\n第二段 [[xref:ch2|见]] 交叉。'),
    baselineText: '第一段 [1] 引用。\n\n第二段 （见 第 2 节） 交叉。',
    importedMarkdown: '第一段 [1] 引用（外部加字）。\n\n第二段 （见 第 2 节） 交叉（改）。',
  })
  const draft1 = richDocToMarkdown(d1.doc)
  check('合并：修改段落的 citation 与 xref 均还原为结构化节点',
    d1.restoredStructured === 2 && d1.unrestoredStructured === 0 && !d1.structuredRefsAtRisk &&
    draft1.includes('[[cite:KEY1]]') && draft1.includes('[[xref:ch2|见]]'), draft1)

  const d2 = mergeImportedRichDoc({
    originalDoc: toRichDoc('一段 [[cite:KEY1]] 引用。'),
    baselineText: '一段 [1] 引用。',
    importedMarkdown: '一段 [1] 引用（改）。\n\n新拆出来的一段。',
  })
  const draft2 = richDocToMarkdown(d2.doc)
  check('拆分段落：原引用仍在带显示文字的段里还原', d2.restoredStructured === 1 && !d2.structuredRefsAtRisk && draft2.includes('[[cite:KEY1]]'), draft2)

  const d3 = mergeImportedRichDoc({
    originalDoc: toRichDoc('甲 [[cite:KEY1]] 乙。'),
    baselineText: '甲 [1] 乙。',
    importedMarkdown: '甲\n\n[1] 乙（续）。',
  })
  const draft3 = richDocToMarkdown(d3.doc)
  check('拆分段落：引用落在拆出的新段里也能还原', d3.restoredStructured === 1 && !d3.structuredRefsAtRisk && draft3.includes('[[cite:KEY1]]'), draft3)

  const d4 = mergeImportedRichDoc({
    originalDoc: toRichDoc('甲段 [[cite:KEY1]] 尾。\n\n乙段 [[cite:KEY2]] 尾。'),
    baselineText: '甲段 [1] 尾。\n\n乙段 [2] 尾。',
    importedMarkdown: '甲段 [1] 尾。乙段 [2] 尾。（两段合并）',
  })
  const draft4 = richDocToMarkdown(d4.doc)
  check('合并段落：两段的引用都能还原', d4.restoredStructured === 2 && !d4.structuredRefsAtRisk && draft4.includes('[[cite:KEY1]]') && draft4.includes('[[cite:KEY2]]'), draft4)

  const d5 = mergeImportedRichDoc({
    originalDoc: toRichDoc('AB [[cite:K1]][[cite:K2]] CD。'),
    baselineText: 'AB [1][2] CD。',
    importedMarkdown: 'AB [1][2] CD（改）。',
  })
  const draft5 = richDocToMarkdown(d5.doc)
  check('相邻引用显示文字无法拆分时不误配：保持普通文字并计入风险',
    d5.restoredStructured === 0 && d5.structuredRefsAtRisk && draft5.includes('[1][2]') && !draft5.includes('[[cite:'), draft5)

  const docPfx = toRichDoc('见 [[cite:K9|参见 |，第3页]] 所述。')
  const d6 = mergeImportedRichDoc({
    originalDoc: docPfx,
    baselineText: '见 参见 [1]，第3页 所述。',
    importedMarkdown: '见 参见 [1]，第3页 所述（补）。',
  })
  const pfxNode = JSON.stringify(d6.doc).match(/"type":"citation"[^}]*/)
  check('带前缀 / 后缀 / 定位的引用按完整显示文字还原并保留属性',
    d6.restoredStructured === 1 && !d6.structuredRefsAtRisk && /参见/.test(String(pfxNode)) && /第3页/.test(String(pfxNode)), String(pfxNode))

  const d7 = mergeImportedRichDoc({
    originalDoc: toRichDoc('见 [[cite:K5]] 所述。'),
    baselineText: '见 （Author, 2020） 所述。',
    importedMarkdown: '见 （Author, 2020） 所述（改）。',
  })
  check('APA 作者—年份显示文字同样可还原', d7.restoredStructured === 1 && !d7.structuredRefsAtRisk && richDocToMarkdown(d7.doc).includes('[[cite:K5]]'), richDocToMarkdown(d7.doc))

  const d8 = mergeImportedRichDoc({
    originalDoc: toRichDoc('| 列一 |\n| --- |\n| 见 [[cite:K6]] 文 |'),
    baselineText: '| 列一 |\n| --- |\n| 见 [1] 文 |',
    importedMarkdown: '| 列一 |\n| --- |\n| 见 [1] 文（改） |',
  })
  check('表格单元格里的引用也能还原', d8.restoredStructured === 1 && !d8.structuredRefsAtRisk && richDocToMarkdown(d8.doc).includes('[[cite:K6]]'), richDocToMarkdown(d8.doc))

  console.log(`\nexport roundtrip ok (${passed} checks)`)
} finally {
  await new Promise(r => server.close(r))
}
