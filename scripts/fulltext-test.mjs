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

const refs = [
  { key: 'REFAAA', title: '生成式 AI 与翻译研究', attachments: [{ key: 'ATTAAA', filename: 'att-aaa.pdf', contentType: 'application/pdf', size: 2 }], pdfKey: 'ATTAAA' },
  { key: 'REFBBB', title: 'Scanned Book', attachments: [{ key: 'ATTBBB', filename: 'scan.pdf', contentType: 'application/pdf' }], pdfKey: 'ATTBBB' },
  { key: 'REFCCC', title: 'Epub Book', attachments: [{ key: 'ATTCCC', filename: 'book.epub', contentType: 'application/epub+zip' }] },
  { key: 'REFDDD', title: 'Missing Att', attachments: [{ key: 'ATTDDD', filename: 'nope.pdf', contentType: 'application/pdf' }], pdfKey: 'ATTDDD' },
  { key: 'REFDD2', title: '可变文件', attachments: [{ key: 'ATTDD2', filename: 'change.pdf', contentType: 'application/pdf' }], pdfKey: 'ATTDD2' },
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
  check('缓存写出 meta.json / doc.md / pages.json',
    fs.existsSync(path.join(dir, 'meta.json')) && fs.existsSync(path.join(dir, 'doc.md')) && fs.existsSync(path.join(dir, 'pages.json')))
  pdfDoc = Ft.readFulltext(store, 'ATTAAA')
  const anchors = (pdfDoc.markdown.match(/<!-- wd:page:\d+ -->/g) || [])
  check('doc.md 每页一个页锚点，按 1..3 顺序', anchors.join('|') === '<!-- wd:page:1 -->|<!-- wd:page:2 -->|<!-- wd:page:3 -->', anchors)
  const pages = FtStore.readPages(dataDir, 'ATTAAA')
  check('pages.json 为 3 段、page 1..3、含正文', pages.length === 3 && pages[0].page === 1 && pages[2].page === 3 && pages[1].text.includes('methodology-beta'))
  const again = await Ft.projectFulltextStatus(store, effRefs, { attachmentKey: 'ATTAAA' })
  check('转换后状态 → converted（带 pages / chars / extractor）', again.attachments[0].status === 'converted' && again.attachments[0].pages === 3 && again.attachments[0].chars === pdfDoc.meta.chars && again.attachments[0].extractor === 'pdftotext')
}

/* ── 提取：扫描版不写缓存；强制 pdftotext 无文字则 422；未提供的模式 400 ── */
{
  const target = Ft.findProjectAttachment(effRefs, 'ATTBBB')
  const res = await Ft.extractAttachment(store, target.ref, target.att, { mode: 'auto' })
  check('扫描版 auto → needsOcr，且不产生缓存目录', res.status === 'needsOcr' && !fs.existsSync(FtStore.fulltextDir(dataDir, 'ATTBBB')))
  let err422 = null
  try { await Ft.extractAttachment(store, target.ref, target.att, { mode: 'pdftotext' }) } catch (e) { err422 = e }
  check('强制 pdftotext 且 0 文字 → 422', err422 && err422.status === 422, err422 && err422.message)
  let err400 = null
  try { await Ft.extractAttachment(store, target.ref, target.att, { mode: 'deepseek-ocr' }) } catch (e) { err400 = e }
  check('未提供的转换方式（OCR 档 P1 才有）→ 400', err400 && err400.status === 400, err400 && err400.message)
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
    Retrieval.RETRIEVAL_VERSION === 'r4-keyword-v2' && Retrieval.RETRIEVAL_SOURCE_ORDER.includes('refFulltext')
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

console.log(`\nfulltext ok（${passed} 项）`)