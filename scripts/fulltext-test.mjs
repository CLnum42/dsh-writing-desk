/**
 * 文献全文派生层（P0）单元与集成测试。
 * 覆盖：附件定位 / 状态机（extractable / needsOcr / converted / stale / missing）、
 * pdftotext 与 epub-pandoc 两个适配器（用假可执行文件驱动，不依赖本机是否装了 poppler / pandoc）、
 * 派生缓存读写与清理、refFulltext 进检索（页码 locator / 不跨页 / 同篇 ≤2 条候选）、
 * 持久索引缓存（derived/index/<pid>.json）、workspace 白名单。
 */
import fs from 'node:fs'
import path from 'node:path'

const tmp = '/tmp/wd-fulltext-test'
fs.rmSync(tmp, { recursive: true, force: true })
fs.mkdirSync(tmp, { recursive: true })
const binDir = path.join(tmp, 'bin')
fs.mkdirSync(binDir, { recursive: true })

const PAGES = [
  '引言 alpha-token 研究问题：生成式人工智能如何改变翻译实践。' + '甲'.repeat(640) + ' 页末甲标记',
  '研究方法 methodology-beta 语料来自双语平行文本与访谈记录。' + '乙'.repeat(640) + ' 页末乙标记',
  '结论 conclusion-gamma 研究发现翻译教学需要新的评价框架。' + '丙'.repeat(640) + ' 页末丙标记',
]
const OK_OUT = PAGES.join('\f') + '\f'
const fakePdftotext = path.join(binDir, 'fake-pdftotext')
fs.writeFileSync(fakePdftotext, `#!/bin/sh
FILE="$3"
CASE=$(cat "$FILE")
if [ "$CASE" = "SCANNED" ]; then
  printf '\\f\\f'
  exit 0
fi
if [ "$CASE" = "GARBLED" ]; then
  printf '%s\\f%s\\f' "$(printf '\\357\\277\\275%.0s' 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20)" "$(printf '\\357\\277\\275%.0s' 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20)"
  exit 0
fi
cat <<'EOF_OUT'
${OK_OUT}
EOF_OUT
`, { mode: 0o755 })

const EPUB_MD = `# Chapter One

Alpha abstract paragraph with the phrase chapter-one-phrase about translation.

## Section 1.1

Details about section one point one with more text.

# Chapter Two

Second chapter starts here with chapter-two-phrase conclusion words.
`
const fakePandoc = path.join(binDir, 'fake-pandoc')
fs.writeFileSync(fakePandoc, `#!/bin/sh
cat <<'EOF_MD'
${EPUB_MD}
EOF_MD
`, { mode: 0o755 })

process.env.PDFTOTEXT_PATH = fakePdftotext
process.env.WRITING_DESK_PANDOC_PATH = fakePandoc
const zoteroDir = path.join(tmp, 'zotero')
process.env.WRITING_DESK_ZOTERO_DATA_DIR = zoteroDir

const { createStore } = await import('../src/store.js')
const Ft = await import('../src/fulltext/index.js')
const FtStore = await import('../src/fulltext/store.js')
const Retrieval = await import('../src/assistant-retrieval.js')
const ProjectIndex = await import('../src/retrieval-index.js')
const Workspace = await import('../src/assistant-workspace.js')

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

/* ── 夹具：项目 + 文献 + 假 Zotero 存储 ── */
const dataDir = path.join(tmp, 'data')
const store = createStore(dataDir)
const pid = 'p_ft'
store.createProject({ id: pid, name: '全文测试', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })

function putStorage(key, filename, content) {
  const dir = path.join(zoteroDir, 'storage', key)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, filename), content)
}
putStorage('ATTAAA', 'att-aaa.pdf', 'OK')
putStorage('ATTBBB', 'scan.pdf', 'SCANNED')
putStorage('ATTCCC', 'book.epub', 'EPUB')
putStorage('ATTDD2', 'change.pdf', 'OK')
putStorage('ATTPREP', 'prep.pdf', 'OK')

const refs = [
  { key: 'REFAAA', title: '生成式 AI 与翻译研究', attachments: [{ key: 'ATTAAA', filename: 'att-aaa.pdf', contentType: 'application/pdf', size: 2 }], pdfKey: 'ATTAAA' },
  { key: 'REFBBB', title: 'Scanned Book', attachments: [{ key: 'ATTBBB', filename: 'scan.pdf', contentType: 'application/pdf' }], pdfKey: 'ATTBBB' },
  { key: 'REFCCC', title: 'Epub Book', attachments: [{ key: 'ATTCCC', filename: 'book.epub', contentType: 'application/epub+zip' }] },
  { key: 'REFDDD', title: 'Missing Att', attachments: [{ key: 'ATTDDD', filename: 'nope.pdf', contentType: 'application/pdf' }], pdfKey: 'ATTDDD' },
  { key: 'REFDD2', title: '可变文件', attachments: [{ key: 'ATTDD2', filename: 'change.pdf', contentType: 'application/pdf' }], pdfKey: 'ATTDD2' },
  { key: 'REFPREP', title: '自动准备测试', attachments: [{ key: 'ATTPREP', filename: 'prep.pdf', contentType: 'application/pdf' }], pdfKey: 'ATTPREP' },
  { key: 'REEGARBLE', title: '乱码 PDF', attachments: [{ key: 'ATTGARBLE', filename: 'g.pdf', contentType: 'application/pdf' }], pdfKey: 'ATTGARBLE' },
]
putStorage('ATTGARBLE', 'g.pdf', 'GARBLED')
store.saveRefs(pid, refs)
const effRefs = store.getEffectiveRefs(pid)

/* ── 附件定位 / 归属校验 ── */
{
  check('attachmentsOfRef 去重并带出 filename / contentType', Ft.attachmentsOfRef(refs[0]).length === 1 && Ft.attachmentsOfRef(refs[0])[0].filename === 'att-aaa.pdf')
  check('attachmentKeys 旧式快照可兜底成附件', Ft.attachmentsOfRef({ key: 'R', attachmentKeys: ['K1'], pdfKey: 'K1' })[0].key === 'K1')
  check('findProjectAttachment 命中本项目附件', Ft.findProjectAttachment(effRefs, 'ATTAAA')?.ref?.key === 'REFAAA')
  check('findProjectAttachment 拒绝非本项目附件', Ft.findProjectAttachment(effRefs, 'NOTMINE') === null)
}

/* ── 状态机 ── */
{
  const st = await Ft.projectFulltextStatus(store, effRefs)
  const by = Object.fromEntries(st.attachments.map(a => [a.attachmentKey, a]))
  check('有文字层 PDF → extractable（并带 pageCount / avgCharsPerPage）', by.ATTAAA.status === 'extractable' && by.ATTAAA.pageCount === 3 && by.ATTAAA.avgCharsPerPage >= 120, by.ATTAAA)
  check('扫描版 PDF → needsOcr 且不写缓存', by.ATTBBB.status === 'needsOcr' && !fs.existsSync(FtStore.fulltextDir(dataDir, 'ATTBBB')))
  check('乱码 PDF → needsOcr', by.ATTGARBLE.status === 'needsOcr')
  check('EPUB → extractable（kind=epub）', by.ATTCCC.status === 'extractable' && by.ATTCCC.kind === 'epub')
  check('本机找不到附件文件 → missing', by.ATTDDD.status === 'missing' && !!by.ATTDDD.message)
  const single = await Ft.projectFulltextStatus(store, effRefs, { attachmentKey: 'ATTCCC' })
  check('status 支持按 attachmentKey 过滤', single.attachments.length === 1 && single.attachments[0].attachmentKey === 'ATTCCC')
  const byRef = await Ft.projectFulltextStatus(store, effRefs, { refKey: 'REFAAA' })
  check('status 支持按 refKey 过滤（资料详情只探测该文献的附件）',
    byRef.attachments.length === 1 && byRef.attachments[0].attachmentKey === 'ATTAAA' && byRef.attachments[0].refKey === 'REFAAA', byRef.attachments.map(a => a.attachmentKey))
  check('status 按不存在的 refKey 过滤返回空', (await Ft.projectFulltextStatus(store, effRefs, { refKey: 'REF_NOPE' })).attachments.length === 0)
}

/* ── 提取：PDF 文字层 ── */
let pdfDoc
{
  const target = Ft.findProjectAttachment(effRefs, 'ATTAAA')
  const res = await Ft.extractAttachment(store, target.ref, target.att, { mode: 'auto' })
  check('文字层 PDF 提取 → converted', res.status === 'converted' && res.meta.extractor === 'pdftotext' && res.meta.pages === 3, res)
  const dir = FtStore.fulltextDir(dataDir, 'ATTAAA')
  check('缓存写出 meta.json / doc.md（schema 2 不再写 pages.json）',
    fs.existsSync(path.join(dir, 'meta.json')) && fs.existsSync(path.join(dir, 'doc.md')) && !fs.existsSync(path.join(dir, 'pages.json'))
      && JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')).schema === 2)
  pdfDoc = Ft.readFulltext(store, 'ATTAAA')
  const anchors = (pdfDoc.markdown.match(/<!-- wd:page:\d+ -->/g) || [])
  check('doc.md 每页一个页锚点，按 1..3 顺序', anchors.join('|') === '<!-- wd:page:1 -->|<!-- wd:page:2 -->|<!-- wd:page:3 -->', anchors)
  const pages = FtStore.readPages(dataDir, 'ATTAAA')
  check('readPages 由 doc.md 即时派生 3 段、page 1..3、含正文', pages.length === 3 && pages[0].page === 1 && pages[2].page === 3 && pages[1].text.includes('methodology-beta'))
  const again = await Ft.projectFulltextStatus(store, effRefs, { attachmentKey: 'ATTAAA' })
  check('转换后状态 → converted（带 pages / chars / extractor）', again.attachments[0].status === 'converted' && again.attachments[0].pages === 3 && again.attachments[0].chars === pdfDoc.meta.chars && again.attachments[0].extractor === 'pdftotext')
}

/* ── 提取：扫描版不写缓存；强制 pdftotext 无文字则 422；未提供的模式 400 ── */
{
  const target = Ft.findProjectAttachment(effRefs, 'ATTBBB')
  const res = await Ft.extractAttachment(store, target.ref, target.att, { mode: 'auto', textOnly: true })
  check('扫描版 textOnly 兜底 → needsOcr，且不产生缓存目录', res.status === 'needsOcr' && !fs.existsSync(FtStore.fulltextDir(dataDir, 'ATTBBB')))
  // 策略=仅文字层时，auto 也不会发起 OCR
  Ft.updateOcrSettings(store, { engine: 'text-layer-only' })
  const resPolicy = await Ft.extractAttachment(store, target.ref, target.att, { mode: 'auto' })
  check('扫描版 auto（策略=仅文字层）→ needsOcr', resPolicy.status === 'needsOcr' && !fs.existsSync(FtStore.fulltextDir(dataDir, 'ATTBBB')))
  Ft.updateOcrSettings(store, { engine: 'auto' })
  let err422 = null
  try { await Ft.extractAttachment(store, target.ref, target.att, { mode: 'pdftotext' }) } catch (e) { err422 = e }
  check('强制 pdftotext 且 0 文字 → 422', err422 && err422.status === 422, err422 && err422.message)
  let err400 = null
  try { await Ft.extractAttachment(store, target.ref, target.att, { mode: 'deepseek-ocr' }) } catch (e) { err400 = e }
  check('未配置 Key 时显式 deepseek-ocr → 400 提示先配置', err400 && err400.status === 400 && /API Key/.test(err400.message), err400 && err400.message)
}

/* ── 提取：EPUB ── */
{
  const target = Ft.findProjectAttachment(effRefs, 'ATTCCC')
  const res = await Ft.extractAttachment(store, target.ref, target.att, { mode: 'auto' })
  check('EPUB 提取 → converted（epub-pandoc，unit=section）', res.status === 'converted' && res.meta.extractor === 'epub-pandoc' && res.meta.unit === 'section' && res.meta.pages === 3, res)
  const doc = Ft.readFulltext(store, 'ATTCCC')
  const pages = FtStore.readPages(dataDir, 'ATTCCC')
  check('EPUB 按 Markdown 标题分段：Chapter One / Section 1.1 / Chapter Two',
    pages.map(p => p.heading).join('|') === 'Chapter One|Section 1.1|Chapter Two' && pages.every(p => p.page === null), pages.map(p => p.heading))
  check('EPUB doc.md 保留原 Markdown，无页锚点', doc.markdown.includes('# Chapter One') && !doc.markdown.includes('<!-- wd:page:'))
}

/* ── stale：源文件变化后状态过期；检索不采用过期缓存 ── */
{
  const target = Ft.findProjectAttachment(effRefs, 'ATTDD2')
  await Ft.extractAttachment(store, target.ref, target.att, { mode: 'auto' })
  const s1 = await Ft.projectFulltextStatus(store, effRefs, { attachmentKey: 'ATTDD2' })
  check('变化前 → converted', s1.attachments[0].status === 'converted')
  putStorage('ATTDD2', 'change.pdf', 'OK-CHANGED-SIZE')
  const s2 = await Ft.projectFulltextStatus(store, effRefs, { attachmentKey: 'ATTDD2' })
  check('源文件变化后 → stale', s2.attachments[0].status === 'stale', s2.attachments[0])
  const list = Ft.collectFulltextsForRetrieval(store, effRefs)
  check('检索装配排除 stale 缓存', list.map(x => x.attachmentKey).sort().join(',') === 'ATTAAA,ATTCCC', list.map(x => [x.attachmentKey, x.segments.length]))
}

/* ── 检索接入：refFulltext 切块 / locator / 不跨页 / 同篇 ≤2 候选 ── */
{
  const fulltexts = Ft.collectFulltextsForRetrieval(store, effRefs)
  const index = Retrieval.buildRetrievalIndex({ chapters: [], notes: [], refs: [], files: [], fulltexts })
  const ftChunks = index.chunks.filter(c => c.sourceType === 'refFulltext')
  check('索引版本升为 v2，来源顺序含 refFulltext 且标签有「文献全文」',
    Retrieval.RETRIEVAL_VERSION === 'r5-fulltext-sections' && Retrieval.RETRIEVAL_SOURCE_ORDER.includes('refFulltext')
      && Retrieval.RETRIEVAL_SOURCE_LABELS.refFulltext === '文献全文' && index.stats.refFulltext === ftChunks.length && ftChunks.length > 0)
  const p1 = ftChunks.filter(c => c.sourceId === 'ATTAAA' && c.page === 1)
  check('PDF 第 1 页正文 >600 字被切成多块，locator 都写「PDF 第 1 页 · 字符 a–b」',
    p1.length >= 2 && p1.every(c => /^PDF 第 1 页 · 字符 \d+–\d+$/.test(c.locator)), p1.map(c => c.locator))
  const p1Text = p1.map(c => c.text).join('')
  check('块不跨页：第 1 页块里没有第 2 页的独有词', p1Text.includes('alpha-token') && !p1Text.includes('methodology-beta') && !p1.every(c => c.title === ''))
  const epubChunks = ftChunks.filter(c => c.sourceId === 'ATTCCC')
  check('EPUB 块 locator 用章节：§Chapter One / §Section 1.1 / §Chapter Two',
    epubChunks.some(c => c.locator.startsWith('§Chapter One · 字符 ')) && epubChunks.some(c => c.locator.startsWith('§Chapter Two · 字符 ')))

  const hits = Retrieval.rankRetrievalChunks(index, 'methodology-beta')
  check('按正文独有词命中：Top-1 是 refFulltext 且定位到 PDF 第 2 页',
    hits.length > 0 && hits[0].sourceType === 'refFulltext' && hits[0].sourceId === 'ATTAAA' && hits[0].page === 2 && hits[0].locator.startsWith('PDF 第 2 页'), hits[0])

  const receipt = Retrieval.buildRetrievalReceipt(index, { query: 'alpha-token methodology-beta conclusion-gamma' })
  const ftCand = receipt.candidates.filter(c => c.sourceType === 'refFulltext' && c.sourceId === 'ATTAAA')
  check('同一篇文献全文最多 2 条候选，且 locator / excerptHash 完整',
    ftCand.length === 2 && ftCand.every(c => c.locator && c.excerpt && String(c.excerptHash).length === 64), ftCand.map(c => c.locator))
  check('回执 groups 含两组（含「文献全文」标签）', receipt.groups.some(g => g.sourceType === 'refFulltext' && g.label === '文献全文'))
  const none = Retrieval.buildRetrievalReceipt(index, { query: '这八个字完全不存在于任何材料' })
  check('无命中仍返回 notFound（不补位）', none.notFound === true && none.included.length === 0)

  const ref = Workspace.normalizeContextRef({ sourceType: 'refFulltext', sourceId: 'ATTAAA', chunkId: ftCand[0].chunkId, title: '生成式 AI 与翻译研究', locator: ftCand[0].locator, excerpt: ftCand[0].excerpt, mode: 'retrieved', included: true })
  check('workspace 白名单接受 refFulltext 引用', ref && ref.sourceType === 'refFulltext' && ref.included === true)

  const prompt = Retrieval.buildWorkspaceAssistantPrompt({ project: { name: 'p' }, object: null, references: receipt.included, question: '哪些文献谈到了研究方法？' })
  check('prompt 中来源标注为「文献全文」并带页码位置', prompt.prompt.includes('文献全文 · 生成式 AI 与翻译研究') && prompt.prompt.includes('PDF 第 '))
}

/* ── 持久索引缓存：冷建写盘，二次命中复用分词表，内容变化后重建 ── */
{
  const idx1 = ProjectIndex.buildProjectRetrievalIndex(store, pid)
  const cacheFile = path.join(dataDir, 'derived', 'index', `${pid}.json`)
  check('冷建后写出 derived/index/<pid>.json（含 tf 分词表）', fs.existsSync(cacheFile) && fs.readFileSync(cacheFile, 'utf8').includes('"tf"'))
  const idx2 = ProjectIndex.buildProjectRetrievalIndex(store, pid)
  check('二次构建命中缓存：indexVersion 相同且每块已挂 _tfMap', idx2.indexVersion === idx1.indexVersion && idx2.chunks.every(c => c._tfMap instanceof Map && !('tf' in c)))
  check('缓存索引可直接排序命中', Retrieval.rankRetrievalChunks(idx2, 'conclusion-gamma')[0]?.sourceId === 'ATTAAA')
  store.saveNotes(pid, [{ id: 'n_new', title: '新笔记', content: '缓存失效测试关键词 zeta-new', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }])
  const idx3 = ProjectIndex.buildProjectRetrievalIndex(store, pid)
  check('项目内容变化后 indexVersion 改变并重建（新笔记可检索）',
    idx3.indexVersion !== idx1.indexVersion && Retrieval.rankRetrievalChunks(idx3, 'zeta-new')[0]?.sourceType === 'note')
}

/* ── P0 零点击准备：概览 / 后台补齐 / 检索前兜底 ── */
{
  Ft.__clearFulltextProbeCache()
  const sm0 = Ft.fulltextSummary(store, effRefs)
  const row0 = sm0.items.find(i => i.attachmentKey === 'ATTPREP')
  check('fulltextSummary：未准备的文字层 PDF 为 pending，计入 todo', row0 && row0.status === 'pending' && sm0.summary.todo >= 1, { row0, summary: sm0.summary })
  const prep = await Ft.prepareProjectFulltext(store, pid, effRefs, { limit: 10, timeBudgetMs: 8000 })
  check('prepareProjectFulltext：自动把文字层 PDF / EPUB 转为 converted（不 OCR、不联网），扫描版只记 needsOcr',
    prep.prepared >= 2 && prep.needsOcr >= 1 && Ft.readFulltext(store, 'ATTPREP') && Ft.readFulltext(store, 'ATTPREP').meta.extractor === 'pdftotext'
      && !Ft.readFulltext(store, 'ATTBBB') && prep.remaining === 0, prep)
  const sm1 = Ft.fulltextSummary(store, effRefs)
  check('准备后概览：converted 增加、todo 归零、扫描版记 needsOcr（不自动 OCR）',
    sm1.summary.converted >= 3 && sm1.summary.todo === 0 && sm1.summary.needsOcr >= 2 && sm1.summary.running === 0, sm1.summary)
  const prep2 = await Ft.prepareProjectFulltext(store, pid, effRefs, { limit: 3, timeBudgetMs: 8000 })
  check('prepareProjectFulltext 幂等：再次调用 prepared=0、不重复转换', prep2.prepared === 0 && prep2.remaining === 0, prep2)
  Ft.deleteFulltext(store, 'ATTPREP')
  const quick = await Ft.prepareTextLayerQuick(store, effRefs, { timeBudgetMs: 8000 })
  check('prepareTextLayerQuick：检索前兜底补齐文字层', quick.prepared >= 1 && Ft.readFulltext(store, 'ATTPREP') !== null, quick)
}

/* ── 删除 / 统计 / 清理 ── */
{
  const del = Ft.deleteFulltext(store, 'ATTAAA')
  check('deleteFulltext 删除缓存', del.removed === true && Ft.readFulltext(store, 'ATTAAA') === null)
  const s = await Ft.projectFulltextStatus(store, effRefs, { attachmentKey: 'ATTAAA' })
  check('删除后状态回到 extractable', s.attachments[0].status === 'extractable')
  const stats = Ft.derivedStats(store)
  check('derivedStats 报告占用与全文数量', stats.bytes > 0 && stats.fulltextCount >= 1, stats)
  const cleaned = Ft.cleanDerived(store)
  check('cleanDerived 清空 derived/（含索引缓存）', cleaned.removed === true && !fs.existsSync(path.join(dataDir, 'derived')))
  check('清理缓存后检索仍可用（按需重建）', ProjectIndex.buildProjectRetrievalIndex(store, pid).chunks.length > 0)
}

/* ── P1：poppler 结构化 Markdown（pdftohtml XML → 去页眉页脚 / 双栏 / 标题目录 / 归段 / 质量报告） ── */
{
  const xmlPages = `<?xml version="1.0" encoding="UTF-8"?>
<pdf2xml>
<fontspec id="0" size="10" family="Times" color="#000000"/>
<fontspec id="1" size="20" family="Times" color="#000000"/>
<page number="1" position="absolute" top="0" left="0" height="800" width="600">
<text top="30" left="50" width="280" height="11" font="0">Journal of Translation Studies 2025</text>
<text top="100" left="50" width="180" height="22" font="1">Introduction</text>
<text top="150" left="50" width="480" height="12" font="0">Generative AI is changing translation research and practice in many ways</text>
<text top="166" left="50" width="470" height="12" font="0">and this paper studies how translation teaching adapts to it across universities.</text>
<text top="762" left="290" width="16" height="11" font="0">1</text>
</page>
<page number="2" position="absolute" top="0" left="0" height="800" width="600">
<text top="30" left="50" width="280" height="11" font="0">Journal of Translation Studies 2025</text>
<text top="100" left="50" width="140" height="22" font="1">2.1 Method</text>
<text top="150" left="50" width="215" height="12" font="0">This column starts with a transla-</text>
<text top="166" left="50" width="215" height="12" font="0">tion example that should be joined</text>
<text top="182" left="50" width="215" height="12" font="0">without a hyphen in the final text.</text>
<text top="198" left="50" width="140" height="12" font="0">Left column ends here.</text>
<text top="150" left="350" width="210" height="12" font="0">Right column begins with findings.</text>
<text top="166" left="350" width="210" height="12" font="0">It follows the left column in</text>
<text top="182" left="350" width="210" height="12" font="0">reading order and must appear</text>
<text top="198" left="350" width="210" height="12" font="0">after left text in markdown.</text>
<text top="762" left="290" width="16" height="11" font="0">2</text>
</page>
<page number="3" position="absolute" top="0" left="0" height="800" width="600">
<text top="30" left="50" width="280" height="11" font="0">Journal of Translation Studies 2025</text>
<text top="100" left="50" width="150" height="22" font="1">Conclusion</text>
<text top="150" left="50" width="420" height="12" font="0">Structured extraction keeps headings</text>
<text top="166" left="50" width="400" height="12" font="0">and paragraphs readable for AI.</text>
<text top="762" left="290" width="16" height="11" font="0">3</text>
</page>
</pdf2xml>`
  const fakePdftohtml = path.join(binDir, 'fake-pdftohtml')
  fs.writeFileSync(fakePdftohtml, `#!/bin/sh
for a in "$@"; do FILE="$a"; done
CASE=$(cat "$FILE")
if [ "$CASE" = "XMLDOC" ]; then
  cat <<'EOF_XML'
${xmlPages}
EOF_XML
  exit 0
fi
echo "not a pdf" >&2
exit 1
`, { mode: 0o755 })
  process.env.PDFTOHTML_PATH = fakePdftohtml
  putStorage('ATTXML', 'struct.pdf', 'XMLDOC')
  const xmlRefs = [{ key: 'REFXML', title: '结构化提取测试', attachments: [{ key: 'ATTXML', filename: 'struct.pdf', contentType: 'application/pdf', size: 6 }], pdfKey: 'ATTXML' }]
  const pidX = 'p_xml'
  store.createProject({ id: pidX, name: '结构化测试', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
  store.saveRefs(pidX, xmlRefs)
  const resX = await Ft.extractAttachment(store, xmlRefs[0], xmlRefs[0].attachments[0], { mode: 'auto', projectId: pidX })
  const docX = Ft.readFulltext(store, 'ATTXML')
  const dirX = FtStore.fulltextDir(dataDir, 'ATTXML')
  check('结构化提取：extractor=poppler-structure / unit=page / 3 页 / 目录进 meta', resX.status === 'converted' && resX.meta.extractor === 'poppler-structure' && resX.meta.unit === 'page' && resX.meta.pages === 3 && Array.isArray(resX.meta.toc) && resX.meta.toc.length === 3, resX.meta)
  check('结构化 doc.md：每页页锚 + 标题升 Markdown 标题（编号已剥掉）+ 跨行折句合并成段',
    (docX.markdown.match(/<!-- wd:page:\d+ -->/g) || []).length === 3
      && docX.markdown.includes('# Introduction') && docX.markdown.includes('# Method') && docX.markdown.includes('# Conclusion')
      && docX.markdown.includes('many ways and this paper studies')
      && docX.markdown.includes('translation example that should be joined without a hyphen'),
    docX.markdown.slice(0, 600))
  check('结构化提取：跨页重复页眉与孤立页码已去除（6 行）', !docX.markdown.includes('Journal of Translation Studies') && resX.meta.quality.removedRepeatedLines === 6, resX.meta.quality)
  check('结构化提取：双栏页先左后右', Array.from(resX.meta.quality.twoColumnPages || []).join(',') === '2'
    && docX.markdown.indexOf('Left column ends here.') < docX.markdown.indexOf('Right column begins with findings.')
    && docX.markdown.indexOf('Right column begins with findings.') < docX.markdown.indexOf('after left text in markdown.'), docX.markdown.slice(docX.markdown.indexOf('Method')))
  check('结构化提取：目录 [{title,level,page}] 正确、质量报告含 warnings', resX.meta.toc.map(t => `${t.title}@${t.page}`).join(',') === 'Introduction@1,Method@2,Conclusion@3' && resX.meta.quality.mode === 'text-layer-structure' && resX.meta.quality.warnings.length >= 1, resX.meta.toc)
  check('结构化提取：readPages 由 doc.md 派生 3 段并带 heading', (FtStore.readPages(dataDir, 'ATTXML') || []).length === 3 && FtStore.readPages(dataDir, 'ATTXML')[1].heading === 'Method')
  check('结构化提取：schema 2 只写 doc.md + meta.json（无 pages.json）', fs.existsSync(path.join(dirX, 'doc.md')) && fs.existsSync(path.join(dirX, 'meta.json')) && !fs.existsSync(path.join(dirX, 'pages.json')))
  // pdftohtml 失败时回退 pdftotext 纯文本
  putStorage('ATTNOXML', 'plain.pdf', 'OK')
  const plainRef = { key: 'REFNOXML', title: '回退测试', attachments: [{ key: 'ATTNOXML', filename: 'plain.pdf', contentType: 'application/pdf', size: 2 }], pdfKey: 'ATTNOXML' }
  store.saveRefs(pidX, xmlRefs.concat([plainRef]))
  const resFallback = await Ft.extractAttachment(store, plainRef, plainRef.attachments[0], { mode: 'auto', projectId: pidX })
  check('pdftohtml 失败时回退 pdftotext 纯文本（extractor=pdftotext）', resFallback.status === 'converted' && resFallback.meta.extractor === 'pdftotext', resFallback.meta && resFallback.meta.extractor)
  delete process.env.PDFTOHTML_PATH

  // 旧 schema 1 缓存迁移：meta.json(schema 1) + pages.json → 读时升 schema 2，不丢 OCR 缓存
  const legacyDir = FtStore.fulltextDir(dataDir, 'ATTLEG')
  fs.mkdirSync(legacyDir, { recursive: true })
  fs.writeFileSync(path.join(legacyDir, 'pages.json'), JSON.stringify([{ page: 1, heading: null, chars: 5, text: '旧页一' }, { page: 2, heading: null, chars: 5, text: '旧页二' }]))
  fs.writeFileSync(path.join(legacyDir, 'meta.json'), JSON.stringify({ schema: 1, attachmentKey: 'ATTLEG', extractor: 'deepseek-ocr', extractorVersion: '1', unit: 'page', pages: 2, chars: 10, createdAt: '2026-01-01T00:00:00Z' }))
  const migMeta = FtStore.readMeta(dataDir, 'ATTLEG')
  const migPages = FtStore.readPages(dataDir, 'ATTLEG')
  check('schema 1 缓存读取时自动迁移为 schema 2（extractor 保留、pages.json 删除、分段不丢）',
    !!migMeta && migMeta.schema === 2 && migMeta.extractor === 'deepseek-ocr' && !fs.existsSync(path.join(legacyDir, 'pages.json'))
      && Array.isArray(migPages) && migPages.length === 2 && migPages[1].text.includes('旧页二'), { migMeta, migPages })
}

/* ── 关闭开关：WRITING_DESK_DISABLE_FULLTEXT=1 → 503 ── */
{
  process.env.WRITING_DESK_DISABLE_FULLTEXT = '1'
  try {
    let err = null
    const target = Ft.findProjectAttachment(effRefs, 'ATTCCC')
    try { await Ft.extractAttachment(store, target.ref, target.att, { mode: 'auto' }) } catch (e) { err = e }
    check('停用开关生效 → 503', err && err.status === 503)
  } finally {
    delete process.env.WRITING_DESK_DISABLE_FULLTEXT
  }
}

/* ── P3：项目资料走同一全文层（docId = file-<fid>）+ DocumentSource + 链接路径兜底 + 增强转换器 ── */
{
  const Sources = await import('../src/fulltext/sources.js')
  const Adapters = await import('../src/fulltext/adapters.js')
  const ProjectIndex = await import('../src/retrieval-index.js')

  // DocumentSource 抽象：docId 约定
  check('P3 sources：项目资料 docId = file-<fid>，与 Zotero attachmentKey 互不混淆',
    Sources.makeProjectFileDocId('fab12') === 'file-fab12' && Sources.parseProjectFileDocId('file-fab12') === 'fab12'
      && Sources.isProjectFileDocId('file-fab12') && !Sources.isProjectFileDocId('ATTAAA')
      && Sources.sourceOfDocId('file-fab12').id === 'project-file' && Sources.sourceOfDocId('ATTAAA').id === 'zotero')
  check('P3 sources：资料类型识别含 HTML / DOCX / TXT / Markdown',
    Sources.projectFileKind({ name: 'a.html' }) === 'html' && Sources.projectFileKind({ name: 'b.HTM' }) === 'html'
      && Sources.projectFileKind({ name: 'c.docx', kind: 'docx' }) === 'docx' && Sources.projectFileKind({ name: 'd.txt', kind: 'txt' }) === 'txt'
      && Sources.projectFileKind({ name: 'e.md', kind: 'markdown' }) === 'markdown' && Sources.projectFileKind({ name: 'f.png', kind: 'image' }) === 'other')

  // 夹具：项目资料（文件落在 <projectDir>/files/<storedName>）
  const pidF = 'p_files'
  store.createProject({ id: pidF, name: '资料全文测试', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
  const filesDirF = store.filesDir(pidF)
  fs.mkdirSync(filesDirF, { recursive: true })
  const putProjectFile = (id, name, kind, content, { storeText } = {}) => {
    const storedName = id + path.extname(name)
    fs.writeFileSync(path.join(filesDirF, storedName), content)
    const rec = { id, name, relPath: name, kind, mime: '', size: Buffer.byteLength(content), storedName, hasText: false, headings: [], createdAt: new Date().toISOString() }
    const cur = store.getFiles(pidF)
    cur.push(rec)
    store.saveFiles(pidF, cur)
    if (storeText) store.saveFileText(pidF, id, storeText)
    return rec
  }
  putProjectFile('f_txt1', 'notes.txt', 'txt', '第一段项目笔记\n\n第二段 unique-token-txt', { storeText: 'RAW-FALLBACK-TEXT' })
  putProjectFile('f_md1', 'guide.md', 'markdown', '# Heading A\n\nalpha body\n\n## Sub B\n\nbeta body unique-token-md')
  putProjectFile('f_html1', 'page.html', 'other', '<html><body><h1>T</h1><p>p</p></body></html>')
  putProjectFile('f_docx1', 'paper.docx', 'docx', 'DOCXBYTES')
  putProjectFile('f_pdf1', 'report.pdf', 'pdf', 'OK')
  putProjectFile('f_scan1', 'scan.pdf', 'pdf', 'SCANNED')
  putProjectFile('f_img1', 'fig.png', 'image', 'PNGDATA')

  const fileOf = id => store.getFiles(pidF).find(f => f.id === id)
  const stTxt = await Ft.projectFileFulltextStatus(store, pidF, fileOf('f_txt1'))
  const stMd = await Ft.projectFileFulltextStatus(store, pidF, fileOf('f_md1'))
  const stHtml = await Ft.projectFileFulltextStatus(store, pidF, fileOf('f_html1'))
  const stDocx = await Ft.projectFileFulltextStatus(store, pidF, fileOf('f_docx1'))
  const stPdf = await Ft.projectFileFulltextStatus(store, pidF, fileOf('f_pdf1'))
  const stScan = await Ft.projectFileFulltextStatus(store, pidF, fileOf('f_scan1'))
  const stImg = await Ft.projectFileFulltextStatus(store, pidF, fileOf('f_img1'))
  check('P3 资料状态：TXT / Markdown / HTML / DOCX / 有文字层 PDF → extractable；扫描版 → needsOcr；图片 → unsupported',
    stTxt.status === 'extractable' && stMd.status === 'extractable' && stHtml.status === 'extractable' && stDocx.status === 'extractable'
      && stPdf.status === 'extractable' && stPdf.kind === 'pdf' && stScan.status === 'needsOcr' && stImg.status === 'unsupported'
      && stTxt.docId === 'file-f_txt1' && stTxt.source === 'project-file', { stTxt, stScan, stImg })

  const exTxt = await Ft.extractProjectFile(store, pidF, fileOf('f_txt1'), { mode: 'auto' })
  const docTxt = Ft.readProjectFileFulltext(store, 'f_txt1')
  const dirTxt = FtStore.fulltextDir(dataDir, 'file-f_txt1')
  check('P3 资料提取：TXT 直读 → docId file-f_txt1 / extractor=plain-text / doc.md 落在派生层',
    exTxt.status === 'converted' && exTxt.docId === 'file-f_txt1' && exTxt.meta.extractor === 'plain-text' && exTxt.meta.unit === 'section'
      && docTxt && docTxt.markdown.includes('unique-token-txt') && fs.existsSync(path.join(dirTxt, 'doc.md')) && fs.existsSync(path.join(dirTxt, 'meta.json')), exTxt)

  const exMd = await Ft.extractProjectFile(store, pidF, fileOf('f_md1'), { mode: 'auto' })
  const pagesMd = FtStore.readPages(dataDir, 'file-f_md1')
  check('P3 资料提取：Markdown 按标题分段（readPages 由 doc.md 派生 2 节）', exMd.status === 'converted' && Array.isArray(pagesMd) && pagesMd.length === 2 && pagesMd[1].heading === 'Sub B', pagesMd)

  const exHtml = await Ft.extractProjectFile(store, pidF, fileOf('f_html1'), { mode: 'auto' })
  const exDocx = await Ft.extractProjectFile(store, pidF, fileOf('f_docx1'), { mode: 'auto' })
  check('P3 资料提取：HTML / DOCX 走 pandoc 文档转写（extractor=pandoc / unit=section）',
    exHtml.status === 'converted' && exHtml.meta.extractor === 'pandoc' && exDocx.status === 'converted' && exDocx.meta.extractor === 'pandoc' && exDocx.meta.unit === 'section', { exHtml: exHtml.meta, exDocx: exDocx.meta })

  const exPdf = await Ft.extractProjectFile(store, pidF, fileOf('f_pdf1'), { mode: 'auto' })
  const exScan = await Ft.extractProjectFile(store, pidF, fileOf('f_scan1'), { mode: 'auto' })
  check('P3 资料提取：PDF 走文字层（结构化或 pdftotext）并带页锚；扫描版返回 needsOcr 且不写缓存',
    exPdf.status === 'converted' && (exPdf.meta.extractor === 'poppler-structure' || exPdf.meta.extractor === 'pdftotext')
      && String(FtStore.readDocMarkdown(dataDir, 'file-f_pdf1') || '').includes('<!-- wd:page:1 -->')
      && exScan.status === 'needsOcr' && !FtStore.readMeta(dataDir, 'file-f_scan1'), { exPdf: exPdf.meta, exScan })

  check('P3 资料：readFulltext 直接按 docId=file-<fid> 可读（与附件同一缓存目录）',
    (() => { const d = Ft.readFulltext(store, 'file-f_txt1'); return d && d.markdown.includes('unique-token-txt') })())

  // 检索 / AI 地图文本：资料有派生全文时优先用 Markdown，否则回落上传时抽的文字
  check('P3 bestTextForProjectFile：有新鲜派生全文时用 Markdown（不是 RAW 兜底文字），未准备时回落 fileText',
    Ft.bestTextForProjectFile(store, pidF, fileOf('f_txt1')).includes('unique-token-txt')
      && Ft.bestTextForProjectFile(store, pidF, fileOf('f_txt1')) !== 'RAW-FALLBACK-TEXT')
  const idxF = ProjectIndex.buildProjectRetrievalIndex(store, pidF, { useCache: false })
  check('P3 检索索引：项目资料的派生全文进入 fileChunk（源文本为 Markdown 全文）',
    idxF.chunks.some(c => c.sourceType === 'fileChunk' && c.sourceId === 'f_txt1' && String(c.text || '').includes('unique-token-txt')))

  // 后台自动准备：同时覆盖项目资料（TXT / DOCX / 有文字层 PDF），跳过扫描版
  putProjectFile('f_txt2', 'new.txt', 'txt', '自动准备的新资料 unique-token-auto')
  const sumBefore = Ft.projectFilesSummary(store, pidF)
  check('P3 projectFilesSummary：刚加的新资料计入 todo', sumBefore.todo >= 1 && sumBefore.converted >= 5, sumBefore)
  const prepF = await Ft.prepareProjectFiles(store, pidF, { limit: 5, timeBudgetMs: 20000 })
  const sumAfter = Ft.projectFilesSummary(store, pidF)
  check('P3 prepareProjectFiles：自动准备新资料，remaining 清零（扫描版不自动 OCR）',
    prepF.prepared >= 1 && prepF.remaining === 0 && sumAfter.converted === sumBefore.converted + 1 && sumAfter.needsOcr === 1 && FtStore.readMeta(dataDir, 'file-f_scan1') === null, { prepF, sumAfter })

  // 删除派生缓存（按 docId）
  const delF = Ft.deleteFulltext(store, 'file-f_txt2')
  check('P3 deleteFulltext(file-<fid>) 删除资料派生缓存', delF.removed === true && !fs.existsSync(FtStore.fulltextDir(dataDir, 'file-f_txt2')))

  // 增强转换器：PATH/环境变量里没有就不出现；放了假 markitdown 才出现并可用
  const envKeyBefore = process.env.MARKITDOWN_PATH
  delete process.env.MARKITDOWN_PATH
  Adapters.__clearEnhancedAdapterCache()
  const detNone = Adapters.detectEnhancedAdapters({ refresh: true }).find(a => a.id === 'markitdown')
  const fakeMarkitdown = path.join(binDir, 'fake-markitdown')
  fs.writeFileSync(fakeMarkitdown, `#!/bin/sh
FILE="$1"
if [ "$(cat "$FILE")" = "BADADAPTER" ]; then echo "boom" >&2; exit 1; fi
cat <<'EOF_AD'
# Adapter Heading

alpha adapter body with unique-token-markitdown.
EOF_AD
`, { mode: 0o755 })
  process.env.MARKITDOWN_PATH = fakeMarkitdown
  Adapters.__clearEnhancedAdapterCache()
  const detYes = Adapters.detectEnhancedAdapters({ refresh: true }).find(a => a.id === 'markitdown')
  const settingsEnhanced = Ft.getOcrSettings(store).enhanced || []
  check('P3 增强转换器探测：不在 PATH/环境变量时不 available；设了路径才 available 并出现在设置视图',
    detNone && detNone.available === false && detYes && detYes.available === true
      && settingsEnhanced.some(a => a.id === 'markitdown' && a.available === true), { detNone, detYes })

  putStorage('ATTMD', 'md.pdf', 'OK')
  const refMd = { key: 'REFMD', title: 'MarkItDown 增强转换测试', attachments: [{ key: 'ATTMD', filename: 'md.pdf', contentType: 'application/pdf', size: 2 }], pdfKey: 'ATTMD' }
  const exMd2 = await Ft.extractAttachment(store, refMd, refMd.attachments[0], { mode: 'markitdown', projectId: pidF })
  const docMd2 = Ft.readFulltext(store, 'ATTMD')
  check('P3 增强转换：Zotero 附件用 markitdown 显式转换 → extractor=markitdown / unit=section',
    exMd2.status === 'converted' && exMd2.meta.extractor === 'markitdown' && exMd2.meta.unit === 'section'
      && docMd2 && docMd2.markdown.includes('unique-token-markitdown'), exMd2.meta)
  const exMdFile = await Ft.extractProjectFile(store, pidF, fileOf('f_docx1'), { mode: 'markitdown' })
  check('P3 增强转换：项目资料也能显式用 markitdown → extractor=markitdown',
    exMdFile.status === 'converted' && exMdFile.meta.extractor === 'markitdown' && Ft.readProjectFileFulltext(store, 'f_docx1').markdown.includes('Adapter Heading'), exMdFile.meta)
  // 显式 OCR/增强模式不会被后台自动准备覆盖重跑
  const prepSkipAdapter = await Ft.prepareProjectFiles(store, pidF, { limit: 5, timeBudgetMs: 20000 })
  check('P3 自动准备不重跑增强转换器产物（markitdown 缓存保留，只补了前面删掉缓存的那份 txt）',
    FtStore.readMeta(dataDir, 'file-f_docx1').extractor === 'markitdown' && prepSkipAdapter.prepared === 1 && prepSkipAdapter.total === 1, prepSkipAdapter)
  if (envKeyBefore === undefined) delete process.env.MARKITDOWN_PATH
  else process.env.MARKITDOWN_PATH = envKeyBefore
  Adapters.__clearEnhancedAdapterCache()

  // 链接文件路径兜底（项目级 attachmentPaths）：Zotero storage 找不到时按指定路径读取，不复制文件
  const linkedDir = path.join(tmp, 'linked')
  fs.mkdirSync(linkedDir, { recursive: true })
  const linkedPdf = path.join(linkedDir, 'elsewhere.pdf')
  fs.writeFileSync(linkedPdf, 'OK')
  const missRef = effRefs.find(r => r.key === 'REFDDD')
  const missAtt = missRef.attachments[0]
  const stMiss = await Ft.projectFulltextStatus(store, effRefs, { refKey: 'REFDDD', projectId: pid })
  check('P3 链接路径：未指定前 Zotero 存储缺失 → missing', stMiss.attachments[0] && stMiss.attachments[0].status === 'missing', stMiss.attachments[0])
  let relErr = null
  try { Sources.setAttachmentPath(store, pid, 'ATTDDD', 'relative/path.pdf') } catch (e) { relErr = e }
  check('P3 链接路径：只接受存在的绝对路径', relErr instanceof Error)
  const savedLink = Sources.setAttachmentPath(store, pid, 'ATTDDD', linkedPdf)
  const stLinked = await Ft.projectFulltextStatus(store, effRefs, { refKey: 'REFDDD', projectId: pid })
  check('P3 链接路径：指定后状态变为 extractable（不复制原件）',
    savedLink.attachmentKey === 'ATTDDD' && stLinked.attachments[0].status === 'extractable' && stLinked.attachments[0].pageCount === 3, stLinked.attachments[0])
  const exLinked = await Ft.extractAttachment(store, missRef, missAtt, { mode: 'auto', projectId: pid })
  check('P3 链接路径：走同一条全文提取链路 → converted',
    exLinked.status === 'converted' && Ft.readFulltext(store, 'ATTDDD').markdown.includes('alpha-token'), exLinked)
  const exLinkedNoCtx = await Ft.projectFulltextStatus(store, effRefs, { refKey: 'REFDDD' })
  check('P3 链接路径：不传 projectId 时按附件键全局兜底也能找到', exLinkedNoCtx.attachments[0].status === 'converted', exLinkedNoCtx.attachments[0])
  // 临时兜底路径失效时回退 missing（不报错）
  fs.unlinkSync(linkedPdf)
  const stGone = await Ft.projectFulltextStatus(store, effRefs, { refKey: 'REFDDD', projectId: pid })
  check('P3 链接路径：兜底文件被移走后已有缓存仍可读（sourceMissing），删缓存后回退 missing',
    stGone.attachments[0].status === 'converted' && stGone.attachments[0].sourceMissing === true
      && (Ft.deleteFulltext(store, 'ATTDDD'), (await Ft.projectFulltextStatus(store, effRefs, { refKey: 'REFDDD', projectId: pid })).attachments[0].status === 'missing'), stGone.attachments[0])
}

console.log(`\nfulltext ok（${passed} 项）`)