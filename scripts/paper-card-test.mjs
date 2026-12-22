/**
 * 按篇结构化摘要卡 paper_card（P2 第二批）+ 阅读层批注数据（annotationsForAttachment）测试。
 * 不调用真实模型：用假 ctx.get('llm') 捕获提示词并回传固定 JSON。
 * 覆盖：节选拼装（截断保留小标题与结尾）/ 模型输出解析与归一化 /
 *   生成草稿不落盘 / 全文未提取 400 / 乱码输出 502 /
 *   保存（自动建会话、写入 AI 工作区 artifact、类型白名单与标签）/ 更新同一张 / 按 refKey 过滤 / 删除 /
 *   批注提取（附件匹配、quote/comment 拆分、去重、页号、非批注笔记排除）。
 */
import fs from 'node:fs'
import path from 'node:path'

const tmp = '/tmp/wd-papercard-test'
fs.rmSync(tmp, { recursive: true, force: true })
fs.mkdirSync(tmp, { recursive: true })
const zoteroDir = path.join(tmp, 'zotero')
process.env.WRITING_DESK_ZOTERO_DATA_DIR = zoteroDir

const { createStore } = await import('../src/store.js')
const Ft = await import('../src/fulltext/index.js')
const FtStore = await import('../src/fulltext/store.js')
const PaperCard = await import('../src/paper-card.js')
const Workspace = await import('../src/assistant-workspace.js')
const { createFulltextHandlers } = await import('../src/api/fulltext.js')

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

const dataDir = path.join(tmp, 'data')
const store = createStore(dataDir)
const pid = 'p_pc'
store.createProject({ id: pid, name: '摘要卡测试', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })

const refs = [
  { key: 'REFPC1', title: '生成式人工智能时代的翻译教学研究', year: '2024', publicationTitle: '中国翻译', attachments: [{ key: 'ATTPC1', filename: 'pc1.pdf', contentType: 'application/pdf', size: 5 }], pdfKey: 'ATTPC1' },
  { key: 'REFPC2', title: '没有全文的文献', attachments: [{ key: 'ATTPC2', filename: 'pc2.pdf', contentType: 'application/pdf', size: 5 }], pdfKey: 'ATTPC2' },
  { key: 'REFPC3', title: '损坏输出测试', attachments: [{ key: 'ATTPC3', filename: 'pc3.pdf', contentType: 'application/pdf', size: 5 }], pdfKey: 'ATTPC3' },
]
store.saveRefs(pid, refs)

function writeDoc(attKey, pages) {
  const meta = {
    source: { filename: attKey + '.pdf', size: 5, mtimeMs: 1 },
    extractor: 'pdftotext', extractorVersion: Ft.EXTRACTOR_VERSION, unit: 'page',
    quality: { mode: 'pdftotext', emptyPages: [], warnings: [] },
    elapsedMs: 1, createdAt: new Date().toISOString(),
  }
  return FtStore.writeFulltext(dataDir, attKey, { meta, pages: pages.map(p => ({ page: p.page, heading: null, text: p.text })) })
}
writeDoc('ATTPC1', [
  { page: 1, text: '# 引言\n生成式人工智能正在改变翻译教学的评价方式，本文讨论其对课程设计的影响。' },
  { page: 2, text: '## 研究方法\n我们收集了 120 份学生译文，采用对比分析方法，发现术语一致性显著提升。' },
  { page: 3, text: '## 结论\n研究发现评价框架需要从结果导向转向过程导向，局限在于样本仅来自一所高校。' },
])

/* ── 1. 节选拼装：短文全给；长文截断但保留开头 + 小标题 + 结尾 ── */
{
  const short = PaperCard.buildPaperCardSource([{ page: 1, text: '短文本一' }, { page: 2, text: '短文本二' }], { maxChars: 12000 })
  check('节选：短文全文给出，带页码注释，不截断', short.truncated === false && short.text.includes('<!-- 第 1 页 -->\n短文本一') && short.text.includes('<!-- 第 2 页 -->\n短文本二') && short.chars === short.text.length, short)

  const longPages = []
  for (let i = 1; i <= 12; i++) longPages.push({ page: i, text: `## 第${i}节 小节标题${i}\n` + `第${i}页正文内容。` + '字'.repeat(1800) })
  const long = PaperCard.buildPaperCardSource(longPages, { maxChars: 4000 })
  check('节选：长文截断到 maxChars 以内，含「全文小标题」清单与「中间省略」标记，开头/结尾都在',
    long.truncated === true && long.text.length <= 4000 && long.headings.length === 12 && long.headings.includes('第6节 小节标题6')
      && long.text.includes('【全文小标题】') && long.text.includes('【中间省略】') && long.text.includes('第1页正文内容') && long.text.includes('第12节 小节标题12')
      && long.text.endsWith('字'.repeat(30)), { len: long.text.length, heads: long.headings.length, tail: long.text.slice(-40) })
  const prompt = PaperCard.buildPaperCardPrompt({ ref: refs[0], pages: [{ page: 1, text: '正文内容。' }] })
  check('提示词：带「文献」题录（题名 · 刊名 · 年份）+ 页数说明 + 系统提示要求只输出 JSON',
    prompt.prompt.includes('生成式人工智能时代的翻译教学研究 · 中国翻译 · 2024') && prompt.prompt.includes('<!-- 第 1 页 -->') && /只输出一个 JSON 对象/.test(prompt.system) && prompt.sourceChars > 0, prompt.prompt.slice(0, 120))
  check('空分段：节选为空且 chars=0', PaperCard.buildPaperCardSource([]).chars === 0)
}

/* ── 2. 模型输出解析 / 归一化 ── */
{
  const raw = '好的，下面是摘要卡：\n```json\n{"question":"AI 如何改变翻译教学评价？","corpus":"120 份学生译文","method":"对比分析","findings":["术语一致性提升","评价需转向过程导向"],"limitations":"样本仅一所高校","quotable":[{"text":"评价框架需要从结果导向转向过程导向","page":3},"生成式人工智能正在改变翻译教学的评价方式",{"text":"页码无效","page":0}]}\n```\n希望有帮助。'
  const p = PaperCard.parsePaperCard(raw)
  check('解析模型输出：容忍代码块与前后说明文字；quotable 支持对象与纯字符串；非法页码归一为 null',
    p && p.question === 'AI 如何改变翻译教学评价？' && p.findings.length === 2 && p.limitations === '样本仅一所高校'
      && p.quotable.length === 3 && p.quotable[0].page === 3 && p.quotable[1].page === null && p.quotable[2].page === null, p)
  check('乱码 / 非 JSON / 空对象 → null', PaperCard.parsePaperCard('我不知道') === null && PaperCard.parsePaperCard('') === null && PaperCard.parsePaperCard('{}') === null && PaperCard.parsePaperCard('[]') === null)
  check('parsePaperCardRaw 数组不当作对象', PaperCard.parsePaperCardRaw('[1,2]') === null)
  const many = PaperCard.normalizePaperCardPayload({ findings: Array.from({ length: 20 }, (_, i) => 'f' + i), quotable: Array.from({ length: 20 }, (_, i) => ({ text: 'q' + i, page: i + 1 })) })
  check('归一化上限：findings ≤12、quotable ≤12；字段长度截断', many.findings.length === 12 && many.quotable.length === 12)
  const clipped = PaperCard.normalizePaperCardPayload({ question: '问'.repeat(3000) })
  check('单字段超长截到 2000 字', clipped.question.length === 2000)
  const txt = PaperCard.paperCardPlainText(p)
  check('paperCardPlainText：含研究问题 / 主要发现 / 可引用（第 3 页）', txt.includes('研究问题：AI 如何改变翻译教学评价？') && txt.includes('- 术语一致性提升') && txt.includes('（第 3 页）'), txt)
  check('助手工作区类型白名单与标签包含 paper_card / 文献摘要卡', Workspace.WORKSPACE_ARTIFACT_TYPES.includes('paper_card') && Workspace.WORKSPACE_ARTIFACT_LABELS.paper_card === '文献摘要卡')
}

/* ── 3. 处理器：生成草稿（不落盘）/ 保存 / 列表 / 更新 / 删除 ── */
{
  let llmReply = JSON.stringify({
    question: 'AI 如何改变翻译教学评价？', corpus: '120 份学生译文', method: '对比分析',
    findings: ['术语一致性显著提升', '评价框架需从结果导向转向过程导向'], limitations: '样本仅一所高校',
    quotable: [{ text: '生成式人工智能正在改变翻译教学的评价方式', page: 1 }, { text: '研究发现评价框架需要从结果导向转向过程导向', page: 3 }],
  })
  const llmCalls = []
  const fakeLlm = {
    async *stream(opts) {
      llmCalls.push(opts)
      yield { type: 'text-delta', text: llmReply }
      yield { type: 'finish', reason: { kind: 'done' } }
    },
  }
  const ctx = { get: name => (name === 'llm' ? fakeLlm : undefined) }
  const mustProject = id => { const p = store.getProject(id); if (!p) throw new Error('no project'); return p }
  const handlers = createFulltextHandlers({ ctx, store, mustProject, mustWritableProject: mustProject, getAppAiPrefs: () => ({ aiTone: '', aiTerminology: '' }) })

  // 3.1 生成草稿：不写工作区
  const gen = await handlers.generatePaperCard(pid, { attachmentKey: 'ATTPC1', provider: 'deepseek', model: 'deepseek-chat' })
  const draft = gen && gen.draft
  check('生成草稿：返回归一化 payload + refKey/refTitle/model/sourceChars，含引用句页码',
    draft && draft.refKey === 'REFPC1' && draft.refTitle === '生成式人工智能时代的翻译教学研究' && draft.model === 'deepseek-chat'
      && draft.payload.question.startsWith('AI 如何改变') && draft.payload.findings.length === 2 && draft.payload.quotable[1].page === 3
      && draft.sourceChars > 50 && draft.truncated === false, draft)
  const firstPrompt = llmCalls[0] && llmCalls[0].messages && llmCalls[0].messages[0].content[0].text || ''
  check('模型调用参数：provider/model 透传、system 带摘要卡要求、prompt 带全文节选与页码注释',
    llmCalls.length === 1 && llmCalls[0].provider === 'deepseek' && llmCalls[0].model === 'deepseek-chat'
      && /摘要卡/.test(llmCalls[0].system || '') && /生成式人工智能时代的翻译教学研究/.test(firstPrompt)
      && /<!-- 第 1 页 -->/.test(firstPrompt) && /<!-- 第 3 页 -->/.test(firstPrompt), firstPrompt.slice(0, 80))
  const beforeList = await handlers.listPaperCards(pid, new URLSearchParams())
  check('生成只是草稿：工作区里还没有任何摘要卡', beforeList.cards.length === 0 && Workspace.normalizeAssistantWorkspace(store.getAiWorkspace(pid)).artifacts.length === 0, beforeList)

  // 3.2 生成失败分支
  let errNoAtt = null
  try { await handlers.generatePaperCard(pid, {}) } catch (e) { errNoAtt = e }
  check('缺 attachmentKey → 400', !!errNoAtt && errNoAtt.status === 400, errNoAtt && errNoAtt.message)
  let errNoDoc = null
  try { await handlers.generatePaperCard(pid, { attachmentKey: 'ATTPC2', provider: 'deepseek', model: 'deepseek-chat' }) } catch (e) { errNoDoc = e }
  check('全文未提取 → 400 提示先提取全文/OCR', !!errNoDoc && errNoDoc.status === 400 && /还没有提取全文/.test(errNoDoc.message), errNoDoc && errNoDoc.message)
  llmReply = '模型胡说八道，没有 JSON'
  let errBad = null
  try { await handlers.generatePaperCard(pid, { attachmentKey: 'ATTPC1', provider: 'deepseek', model: 'deepseek-chat' }) } catch (e) { errBad = e }
  check('模型输出无法解析 → 502', !!errBad && errBad.status === 502, errBad && errBad.message)
  llmReply = JSON.stringify({ question: 'AI 如何改变翻译教学评价？', corpus: '120 份学生译文', method: '对比分析', findings: ['术语一致性显著提升', '评价框架需从结果导向转向过程导向'], limitations: '样本仅一所高校', quotable: [{ text: '生成式人工智能正在改变翻译教学的评价方式', page: 1 }] })

  // 3.3 保存（首次：自动建会话）
  let saved = null
  let errEmpty = null
  try { await handlers.savePaperCard(pid, { attachmentKey: 'ATTPC1', payload: { question: '  ', findings: [], quotable: [] } }) } catch (e) { errEmpty = e }
  check('保存空摘要卡 → 400', !!errEmpty && errEmpty.status === 400, errEmpty && errEmpty.message)

  saved = await handlers.savePaperCard(pid, { attachmentKey: 'ATTPC1', provider: 'deepseek', model: 'deepseek-chat', payload: draft.payload })
  const art = saved.artifact
  check('保存：写入 AI 工作区 artifact（type=paper_card、status=ready、标题「摘要卡 · 题名」、base 记 refKey/attachmentKey）',
    saved.created === true && art && art.type === 'paper_card' && art.status === 'ready' && /^摘要卡 · 生成式人工智能时代的翻译教学研究/.test(art.title)
      && art.base && art.base.refKey === 'REFPC1' && art.base.attachmentKey === 'ATTPC1' && art.sessionId === saved.sessionId, art)
  check('保存：payload 带 refKey/refTitle/attachmentKey/confirmedAt/model 与作者可编辑字段',
    art.payload.refKey === 'REFPC1' && art.payload.refTitle === '生成式人工智能时代的翻译教学研究' && art.payload.attachmentKey === 'ATTPC1'
      && !!art.payload.confirmedAt && art.payload.model === 'deepseek-chat' && art.payload.findings.length === 2 && art.payload.quotable[0].page === 1, art.payload)
  const ws = Workspace.normalizeAssistantWorkspace(store.getAiWorkspace(pid))
  check('首次保存自动建了「文献摘要卡」会话并设为当前会话', ws.sessions.length === 1 && ws.sessions[0].title === '文献摘要卡' && ws.sessions[0].id === saved.sessionId && ws.activeSessionId === saved.sessionId, ws.sessions)
  check('工作区往返（normalizeAssistantWorkspace）后 artifact 仍在且字段保留',
    ws.artifacts.length === 1 && ws.artifacts[0].id === art.id && ws.artifacts[0].payload.question === draft.payload.question)

  // 3.4 列表与过滤
  const list1 = await handlers.listPaperCards(pid, new URLSearchParams({ refKey: 'REFPC1' }))
  const list0 = await handlers.listPaperCards(pid, new URLSearchParams({ refKey: 'REFPC2' }))
  const listAll = await handlers.listPaperCards(pid, new URLSearchParams())
  check('列表：按 refKey 过滤准确；不带过滤返回全部', list1.cards.length === 1 && list1.cards[0].id === art.id && list0.cards.length === 0 && listAll.cards.length === 1, { a: list1.cards.length, b: list0.cards.length })

  // 3.5 更新同一张
  const saved2 = await handlers.savePaperCard(pid, {
    attachmentKey: 'ATTPC1', artifactId: art.id, model: 'deepseek-chat',
    payload: { ...draft.payload, question: '（作者修订）AI 如何改变翻译教学评价？', limitations: '样本仅一所高校，需扩大范围' },
  })
  const ws2 = Workspace.normalizeAssistantWorkspace(store.getAiWorkspace(pid))
  check('更新同一张摘要卡：created=false、不新增 artifact、内容与标题更新、会话不变',
    saved2.created === false && saved2.artifact.id === art.id && ws2.artifacts.length === 1 && ws2.sessions.length === 1
      && ws2.artifacts[0].payload.question.startsWith('（作者修订）') && /需扩大范围/.test(ws2.artifacts[0].payload.limitations), ws2.artifacts.map(a => a.id))

  // 3.6 删除（复用既有工作区删除接口语义）
  const delWs = Workspace.deleteAssistantArtifact(ws2, art.id)
  store.saveAiWorkspace(pid, delWs)
  const listDel = await handlers.listPaperCards(pid, new URLSearchParams({ refKey: 'REFPC1' }))
  check('删除摘要卡后列表为空（工作区其余数据保留）', listDel.cards.length === 0 && Workspace.normalizeAssistantWorkspace(store.getAiWorkspace(pid)).sessions.length === 1)
}

/* ── 4. 阅读层批注数据：annotationsForAttachment ── */
{
  const notes = [
    { id: 'n_a1', kind: 'zotero-annotation', source: { kind: 'zotero-annotation', annotationId: 'ANNO1', attachmentKey: 'ATTPC1', itemKey: 'REFPC1', page: 2, color: '#ffd400', annotationType: 'highlight' }, content: '术语一致性显著提升。\n\n这里和我的语料吻合' },
    { id: 'n_a2', kind: 'zotero-annotation', source: { kind: 'zotero-annotation', annotationId: 'ANNO1', attachmentKey: 'ATTPC1', itemKey: 'REFPC1', page: 2 }, content: '重复导入的同一条批注' },
    { id: 'n_a3', kind: 'zotero-annotation', source: { kind: 'zotero-annotation', annotationId: 'ANNO3', itemKey: 'REFPC1', page: null }, content: '只有 itemKey 没有 attachmentKey 也能归到这篇' },
    { id: 'n_a4', kind: 'zotero-annotation', source: { kind: 'zotero-annotation', annotationId: 'ANNO4', attachmentKey: 'OTHER', itemKey: 'REFOTHER', page: 1 }, content: '别的文献的批注' },
    { id: 'n_a5', kind: 'zotero-note', source: { kind: 'zotero-note', itemKey: 'REFPC1' }, content: '不是批注的笔记' },
    { id: 'n_a6', kind: 'zotero-annotation', source: { kind: 'zotero-annotation', annotationId: 'ANNO6', attachmentKey: 'ATTPC1' }, content: '   ' },
  ]
  const anns = Ft.annotationsForAttachment(notes, refs[0], { key: 'ATTPC1', filename: 'pc1.pdf' })
  check('批注提取：只取这篇文献的批注（attachmentKey 或 itemKey 命中），其它文献 / 普通笔记 / 空内容排除',
    anns.length === 2 && anns.map(a => a.annotationId).join(',') === 'ANNO1,ANNO3', anns)
  check('批注提取：quote 取第一段、comment 取余下文字；page / color / type 带出；无页码为 null',
    anns[0].quote === '术语一致性显著提升。' && anns[0].comment === '这里和我的语料吻合' && anns[0].page === 2 && anns[0].color === '#ffd400' && anns[0].type === 'highlight'
      && anns[1].quote === '只有 itemKey 没有 attachmentKey 也能归到这篇' && anns[1].page === null, anns)
  check('批注提取：同 annotationId 只保留第一条', anns.filter(a => a.annotationId === 'ANNO1').length === 1)
  check('批注提取：文献无批注返回空数组', Ft.annotationsForAttachment([], refs[0], { key: 'ATTPC1' }).length === 0)
  verifyDocAnnotations()
}
async function verifyDocAnnotations() {
  store.saveNotes(pid, [
    { id: 'note_1', kind: 'zotero-annotation', source: { kind: 'zotero-annotation', annotationId: 'ANNO1', attachmentKey: 'ATTPC1', itemKey: 'REFPC1', page: 2 }, content: '术语一致性显著提升。\n\n呼应我的数据' },
  ])
  const handlers = createFulltextHandlers({ ctx: {}, store, mustProject: id => store.getProject(id), mustWritableProject: id => store.getProject(id), getAppAiPrefs: () => ({}) })
  const doc = await handlers.fulltextDoc(pid, new URLSearchParams({ attachmentKey: 'ATTPC1' }))
  check('fulltextDoc 响应带 annotations（阅读层据此高亮与回链）',
    Array.isArray(doc.annotations) && doc.annotations.length === 1 && doc.annotations[0].annotationId === 'ANNO1' && doc.annotations[0].quote === '术语一致性显著提升。' && doc.annotations[0].page === 2
      && doc.pdfKey === 'ATTPC1' && typeof doc.markdown === 'string', doc.annotations)

  // 全文未提取的附件：fulltextDoc 仍 404
  let err404 = null
  try { await handlers.fulltextDoc(pid, new URLSearchParams({ attachmentKey: 'ATTPC2' })) } catch (e) { err404 = e }
  check('未提取全文的附件 fulltextDoc → 404', !!err404 && err404.status === 404)

  console.log(`\npaper_card ok（${passed} 项）`)
  process.exit(0)
}
