/**
 * 写作助手对话测试（第三批 #3：POST /projects/:id/assistant/chat + 共享解析 / 检索）：
 * 1. extractReviseSuggestions：剥离 wd-revise 代码块、校验改法、容错；
 * 2. rankNotesForQuery：按标题 / 标签 / 正文加权检索、摘录围绕命中词、空查询回退最近笔记；
 * 3. 提示词组装：问这一节按「本次参考」勾选裁剪正文 / 规划 / 选中文字 / 笔记 / 文献；问我的笔记编号 + sources；
 * 4. HTTP SSE：问这一节（start/delta/done，done 带 suggestions）、关掉参考后提示词不带正文、问我的笔记（start 带 sources、[1] 来源）、参数校验。
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import * as plugin from '../index.js'
import { extractReviseSuggestions, rankNotesForQuery } from '../src/shared/assistant-format.js'
import { buildChapterAssistantPrompt, buildNotesAssistantPrompt, buildOutlineAssistantPrompt, buildLibraryAssistantPrompt, buildBodyAssistantPrompt, adjacentChapterUnits } from '../src/api/assistant.js'
import { prepareAssistantChat, buildCitationCorrectionPrompt, finalizeAssistantChatDone } from '../src/assistant-chat.js'
import { applyAiPrefs } from '../src/prompts.js'
import { AI_THREADS_LIMIT, AI_THREAD_MESSAGES_LIMIT, normalizeAiThreads, aiThreadScopeKey } from '../src/ai-threads.js'
import { buildWorkspaceAssistantPrompt } from '../src/assistant-retrieval.js'
import { applyWritingLanguageSystem } from '../src/shared/writing-language.js'
import { buildReviewerResponsePrompt } from '../src/assistant-p3.js'
import { buildWorkDraftPrompt } from '../src/assistant-draft.js'
import { buildDigestBatchPrompt } from '../src/assistant-digest.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + extra : ''))
  passed++
  console.log('ok:', name)
}

/* ── AI 对话历史的键与上限（纯函数） ── */
{
  check('对话历史：相对作用域键只接受当前项目前缀与白名单模式',
    aiThreadScopeKey('p1', 'p1::chapter::c1') === 'chapter::c1'
      && aiThreadScopeKey('p1', 'p1::notes') === 'notes' && aiThreadScopeKey('p1', 'p1::outline::') === 'outline::'
      && aiThreadScopeKey('p2', 'p1::chapter::c1') === '' && aiThreadScopeKey('p1', 'p1::__proto__') === '')
  const manyThreads = Array.from({ length: AI_THREADS_LIMIT + 5 }, (_, i) => ({
    key: `chapter::c${i}`, updatedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
    messages: [{ role: 'user', content: 'q' + i }],
  }))
  const bounded = normalizeAiThreads({ threads: manyThreads })
  check('对话历史：最多保留最近 80 条线程，按 updatedAt 倒序淘汰更旧的',
    bounded.threads.length === AI_THREADS_LIMIT && bounded.threads[0].key === `chapter::c${AI_THREADS_LIMIT + 4}`
      && !bounded.threads.some(t => t.key === 'chapter::c0'), bounded.threads.length)
  const bad = normalizeAiThreads({ threads: [{ key: '__proto__', messages: [{ role: 'user', content: 'x' }] }, { key: 'chapter::ok', messages: [{ role: 'user', content: 'x' }] }] })
  check('对话历史：规范化丢弃非法 / 原型污染键与无消息线程', bad.threads.length === 1 && bad.threads[0].key === 'chapter::ok')
}

/* ── 0. 应用级 AI 偏好（#16 收敛）与全文发送开关 ── */
{
  const sys = applyAiPrefs('BASE', { name: 'p' }, { aiTone: '应用默认语气', aiTerminology: '应用默认术语' })
  check('应用级 AI 偏好：项目未设置时回落到应用默认语气与术语', sys.includes('BASE') && sys.includes('应用默认语气') && sys.includes('应用默认术语'), sys.slice(0, 200))
  const sys2 = applyAiPrefs('BASE', { aiTone: '项目语气', aiTerminology: '项目术语' }, { aiTone: '应用默认语气', aiTerminology: '应用默认术语' })
  check('项目级 AI 偏好优先于应用默认', sys2.includes('项目语气') && sys2.includes('项目术语') && !sys2.includes('应用默认语气') && !sys2.includes('应用默认术语'), sys2.slice(0, 200))
  const bodyOff = buildBodyAssistantPrompt({ project: { name: 'p' }, chapters: [{ id: 'c1', title: '导论', draft: '秘密正文内容' }], question: '统稿', history: [], include: { fullText: false } })
  check('全文模式 include.fullText=false：不发送正文措辞，只给大纲与说明', bodyOff.prompt.includes('已关闭发送全稿正文') && !bodyOff.prompt.includes('秘密正文内容'), bodyOff.prompt.slice(0, 300))
  const bodyOn = buildBodyAssistantPrompt({ project: { name: 'p' }, chapters: [{ id: 'c1', title: '导论', draft: '秘密正文内容' }], question: '统稿', history: [], include: { fullText: true } })
  check('全文模式 include.fullText=true（默认）：照常带全稿正文', bodyOn.prompt.includes('秘密正文内容'))
}

/* ── 1. 共享纯函数 ── */
{
  const t1 = '这段可以更紧凑。\n\n```wd-revise\n[{"original":"原文一句。","revised":"改写后的一句。","reason":"更紧凑"},{"original":"原文一句。","revised":"改写后的一句。","reason":"重复"},{"original":"","revised":"x"},{"original":"没变","revised":"没变"}]\n```'
  const r1 = extractReviseSuggestions(t1)
  check('wd-revise：剥离代码块并保留建议改法（去重、剔除空项与未改项）', r1.displayText === '这段可以更紧凑。' && r1.suggestions.length === 1 && r1.suggestions[0].original === '原文一句。' && r1.suggestions[0].revised === '改写后的一句。' && r1.suggestions[0].reason === '更紧凑', JSON.stringify(r1))
  const r2 = extractReviseSuggestions('没有代码块的回答')
  check('无代码块：原样展示、无建议', r2.displayText === '没有代码块的回答' && r2.suggestions.length === 0)
  const r3 = extractReviseSuggestions('说明文字\n```wd-revise\nnot json\n```')
  check('非法 JSON：代码块保留在展示文本里，不误删内容', r3.suggestions.length === 0 && r3.displayText.includes('not json'), r3.displayText)
  const r4 = extractReviseSuggestions('开头\n```wd-revise\n{"suggestions":[{"original":"甲句。","revised":"乙句。"}]}\n```\n结尾')
  check('对象形式 {suggestions:[…]} 也接受，reason 缺省为空串', r4.suggestions.length === 1 && r4.suggestions[0].original === '甲句。' && r4.suggestions[0].reason === '' && r4.displayText === '开头\n\n结尾', JSON.stringify(r4))
  const r5 = extractReviseSuggestions('```wd-revise\n[{"original":"a","revised":"b"}]\n```')
  check('只有代码块时给占位展示文本', r5.displayText === '（改法见下方建议卡）' && r5.suggestions.length === 1, r5.displayText)
}

{
  const notes = [
    { id: 'a', title: '霍克思翻译观', content: '霍克思在《红楼梦》英译中偏好归化式处理。', kind: 'local', tags: ['翻译'], updatedAt: '2026-12-01T00:00:00Z' },
    { id: 'b', title: '杂记', content: '关于霍克思的会议记录：讨论异化与归化的平衡。', kind: 'zotero-annotation', tags: [], source: { page: 12 }, updatedAt: '2026-12-02T00:00:00Z' },
    { id: 'c', title: '无关笔记', content: '今天是晴天，适合散步。', kind: 'local', tags: [], updatedAt: '2026-12-03T00:00:00Z' },
  ]
  const hits = rankNotesForQuery(notes, '霍克思 归化 翻译', 6)
  check('笔记检索：标题 + 标签 + 正文命中，最相关笔记排第一', hits.length >= 2 && hits[0].note.id === 'a' && hits[0].score > 0 && hits.some(h => h.note.id === 'b'), JSON.stringify(hits.map(h => [h.note.id, h.score])))
  check('笔记检索：摘录包含命中词', hits[0].snippet.includes('霍克思') || hits[0].snippet.includes('归化'), hits[0].snippet)
  const top1 = rankNotesForQuery(notes, '霍克思 归化 翻译', 1)
  check('笔记检索：limit 生效', top1.length === 1)
  const none = rankNotesForQuery(notes, '量子力学 超导体', 4)
  check('无命中时回退最近更新的几条（分数 0）', none.length === 3 && none[0].note.id === 'c' && none.every(h => h.score === 0), JSON.stringify(none.map(h => [h.note.id, h.score])))
  check('空查询也回退最近更新的笔记', rankNotesForQuery(notes, '', 2).length === 2)
  check('空笔记库返回空数组', rankNotesForQuery([], '任何问题').length === 0)
}

{
  const chapters = [
    { id: 'c1', title: '导论', draft: '导论正文。', plan: '导论规划', noteIds: ['n1'], refKeys: ['ITEM1'], children: [
      { id: 'c1a', title: '研究背景', draft: '背景正文。', planDoc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '研究背景规划' }] }] }, noteIds: ['n2'], children: [] },
    ] },
    { id: 'c2', title: '第二章', draft: '第二章正文。', children: [] },
  ]
  const notes = [
    { id: 'n1', title: '笔记一', content: '第一章挂接的笔记内容', kind: 'local' },
    { id: 'n2', title: '批注二', content: '下级挂接的批注内容', kind: 'zotero-annotation' },
    { id: 'n3', title: '无关笔记', content: '未挂接内容', kind: 'local' },
  ]
  const refs = [{ key: 'ITEM1', title: '相关文献', creators: [{ lastName: '王' }], date: '2020' }, { key: 'ITEM2', title: '另一篇', creators: [{ lastName: '李' }], date: '2021' }]
  const project = { title: '测试项目' }
  const all = buildChapterAssistantPrompt({ project, chapters, chapterId: 'c1', notes, refs, include: { draft: true, plan: true, selection: true, notes: true, refs: true }, selectedText: '导论', question: '怎么写？', history: [] })
  check('问这一节提示词：包含项目 / 章节路径 / 写作要求 / 正文 / 选中文字 / 规划（含下级）/ 挂接笔记 / 可引文献 / 问题',
    all.prompt.includes('测试项目') && all.prompt.includes('路径：导论') && all.prompt.includes('【当前章节正文】') && all.prompt.includes('导论正文。')
      && all.prompt.includes('【作者当前选中的文字】') && all.prompt.includes('【规划】') && all.prompt.includes('导论规划') && all.prompt.includes('研究背景规划')
      && all.prompt.includes('【本节挂接的笔记】') && all.prompt.includes('第一章挂接的笔记内容') && all.prompt.includes('下级挂接的批注内容') && !all.prompt.includes('未挂接内容')
      && all.prompt.includes('【可引文献】') && all.prompt.includes('相关文献') && !all.prompt.includes('另一篇')
      && all.prompt.includes('【作者的问题】\n怎么写？'), all.prompt.slice(0, 400))
  check('问这一节系统提示：要求 wd-revise 代码块与 original 逐字取自正文', all.system.includes('wd-revise') && all.system.includes('original') && all.system.includes('[[cite:'))
  const clipped = buildChapterAssistantPrompt({ project, chapters, chapterId: 'c1', notes, refs, include: { draft: false, plan: false, selection: false, notes: false, refs: false }, selectedText: '导论', question: '关掉参考', history: [] })
  check('关掉「本次参考」：正文 / 选中文字 / 规划 / 笔记 / 文献全部不进提示词',
    !clipped.prompt.includes('【当前章节正文】') && !clipped.prompt.includes('【作者当前选中的文字】') && !clipped.prompt.includes('【规划】') && !clipped.prompt.includes('【本节挂接的笔记】') && !clipped.prompt.includes('【可引文献】')
      && clipped.prompt.includes('【当前章节】') && clipped.prompt.includes('关掉参考'))
  const hist = buildChapterAssistantPrompt({ project, chapters, chapterId: 'c1', notes, refs, include: {}, selectedText: '', question: '追问', history: [{ role: 'user', content: '上一个问题' }, { role: 'assistant', content: '上一个回答' }, { role: 'user', content: '追问' }] })
  check('多轮对话：之前的问题与回答进入提示词', hist.prompt.includes('【之前的对话') && hist.prompt.includes('作者：上一个问题') && hist.prompt.includes('助手：上一个回答'))
  check('多轮对话：历史段 / 作者问题段格式与顺序保持现状（批次 R2 拼接去重）',
    hist.prompt.includes('【之前的对话（供衔接）】\n作者：上一个问题\n助手：上一个回答') && hist.prompt.includes('【作者的问题】\n追问')
      && hist.prompt.indexOf('【之前的对话（供衔接）】') < hist.prompt.indexOf('【作者的问题】'))
  // #16 相邻小节：按全书展开顺序取上一节 / 下一节（偏序兄弟 / 相邻单元），供衔接检查
  const adjC1 = adjacentChapterUnits(chapters, 'c1')
  const adjC1a = adjacentChapterUnits(chapters, 'c1a')
  const adjC2 = adjacentChapterUnits(chapters, 'c2')
  check('相邻小节：c1 无上一节、下一节为子节 c1a；c1a 上一节 c1 下一节 c2；c2 上一节 c1a 无下一节',
    !adjC1.prev && adjC1.next && adjC1.next.id === 'c1a' && adjC1a.prev && adjC1a.prev.id === 'c1' && adjC1a.next && adjC1a.next.id === 'c2' && adjC2.prev && adjC2.prev.id === 'c1a' && !adjC2.next,
    JSON.stringify({ adjC1, adjC1a, adjC2 }))
  const withAdj = buildChapterAssistantPrompt({ project, chapters, chapterId: 'c1a', notes, refs, include: { draft: true, adjacent: true }, selectedText: '', question: '衔接检查', history: [] })
  const noAdj = buildChapterAssistantPrompt({ project, chapters, chapterId: 'c1a', notes, refs, include: { draft: true }, selectedText: '', question: '衔接检查', history: [] })
  const adjFalse = buildChapterAssistantPrompt({ project, chapters, chapterId: 'c1a', notes, refs, include: { draft: true, adjacent: false }, selectedText: '', question: '衔接检查', history: [] })
  check('相邻小节提示词：include.adjacent=true 时带上一节与下一节正文（含标题），未勾选 / 关闭时不带',
    withAdj.prompt.includes('【相邻小节（供衔接参考）】') && /上一节：[^\n]*导论/.test(withAdj.prompt) && withAdj.prompt.includes('导论正文。') && /下一节：[^\n]*第二章/.test(withAdj.prompt) && withAdj.prompt.includes('第二章正文。')
      && withAdj.prompt.indexOf('【相邻小节') < withAdj.prompt.indexOf('【作者的问题】')
      && !noAdj.prompt.includes('【相邻小节') && !adjFalse.prompt.includes('【相邻小节'), withAdj.prompt.slice(0, 600))
  const adjEdge = buildChapterAssistantPrompt({ project, chapters, chapterId: 'c1', notes, refs, include: { adjacent: true }, selectedText: '', question: 'q' })
  check('相邻小节提示词：首节只有下一节时仍输出相邻小节段', adjEdge.prompt.includes('【相邻小节') && /下一节：[^\n]*研究背景/.test(adjEdge.prompt) && adjEdge.prompt.includes('背景正文。') && !adjEdge.prompt.includes('上一节：'), adjEdge.prompt.slice(0, 400))
  const notesBuilt = buildNotesAssistantPrompt({ project, notes, question: '霍克思的笔记说了什么', history: [] })
  check('问我的笔记提示词：检索结果编号 [1]… 并给出 sources（含 kindLabel / snippet）',
    notesBuilt.sources.length >= 1 && notesBuilt.sources[0].index === 1 && notesBuilt.sources[0].label.startsWith('[1] ') && notesBuilt.sources[0].snippet.length > 0
      && notesBuilt.prompt.includes('[1] ') && notesBuilt.prompt.includes('【作者的问题】\n霍克思的笔记说了什么'), JSON.stringify(notesBuilt.sources))
  const notesLabel = buildNotesAssistantPrompt({ project, notes, question: '批注', history: [] })
  check('来源标签区分 Zotero 批注', notesLabel.sources.some(s => s.kindLabel === 'Zotero 批注'), JSON.stringify(notesLabel.sources))
  check('助手 sources 字段集 / 顺序保持现状（批次 R2 构造去重）',
    Object.keys(notesBuilt.sources[0]).join(',') === 'index,id,title,kind,kindLabel,label,snippet,score', Object.keys(notesBuilt.sources[0]).join(','))
  const libBuilt = buildLibraryAssistantPrompt({ project, chapters, notes, question: '怎么写', history: [], selectedNoteIds: [notes[0].id] })
  check('素材与笔记提示词：sources 字段口径与问我的笔记一致、历史可进入',
    libBuilt.sources.length === 1 && Object.keys(libBuilt.sources[0]).join(',') === 'index,id,title,kind,kindLabel,label,snippet,score'
      && libBuilt.prompt.includes('【作者的问题】\n怎么写'), JSON.stringify(Object.keys(libBuilt.sources[0] || {})))
  const libHist = buildLibraryAssistantPrompt({ project, chapters, notes, question: '追问', history: [{ role: 'user', content: '上一问' }, { role: 'assistant', content: '上一答' }, { role: 'user', content: '追问' }], selectedNoteIds: [] })
  check('素材与笔记提示词：历史 + 问题段格式保持现状',
    libHist.prompt.includes('【之前的对话（供衔接）】\n作者：上一问\n助手：上一答') && libHist.prompt.includes('【作者的问题】\n追问'))
  // 问这一节送进提示词的「可引文献」必须走有效文献表（叠加本地元数据修正），不能用 Zotero 原始投影
  const refsStore = {
    getNotes: () => notes,
    getOutline: () => chapters,
    getRefs: () => [{ key: 'ITEM1', title: 'Zotero 原始题名', creators: [{ lastName: '王' }], date: '2020', status: 'ok' }],
    getEffectiveRefs: () => [{ key: 'ITEM1', title: '本地修正题名', creators: [{ lastName: '王' }], date: '2020', status: 'ok' }],
  }
  const preparedRefs = prepareAssistantChat({
    store: refsStore, project, id: 'p1',
    body: { mode: 'chapter', chapterId: 'c1', messages: [{ role: 'user', content: '引哪篇？' }] },
    getAppAiPrefs: () => ({}),
  })
  check('问这一节：可引文献走有效文献表（本地修正题名进提示词，不出现 Zotero 原始题名）',
    preparedRefs.prompt.includes('【可引文献】') && preparedRefs.prompt.includes('本地修正题名') && !preparedRefs.prompt.includes('Zotero 原始题名'),
    preparedRefs.prompt.slice(-500))
}

/* ── 2. HTTP SSE 集成 ── */
const llmCalls = []
let llmMode = 'revise'
const fakeCtx = {
  llm: {
    listProviders: () => [{ id: 'mock', name: 'Mock' }],
    listModels: () => [{ id: 'mock-fast', name: 'Mock Fast' }],
    async *stream(options) {
      const sys = String(options && options.system || '')
      const prompt = String(options && options.messages && options.messages[0] && options.messages[0].content && options.messages[0].content[0] && options.messages[0].content[0].text || '')
      llmCalls.push({ system: sys, prompt, model: options && options.model, provider: options && options.provider })
      let text = '好的。'
      if (llmMode === 'revise') text = '这段可以更紧凑。\n\n```wd-revise\n[{"original":"这是原文一句。","revised":"这是改写后的句子。","reason":"去掉冗词"}]\n```'
      else if (llmMode === 'reply') text = '这个问题的直接回答。'
      else if (llmMode === 'notes') text = '根据笔记[1]，霍克思偏好归化；另见 [2]。'
      else if (llmMode === 'fail') throw new Error('模拟模型失败')
      for (const ch of text.match(/[\s\S]{1,12}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
      yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
    },
  },
  effect(fn) { return fn() },
  inject(services, fn) { fn({ effect: f => f(), webServer: { register: r => { route = r; return () => {} } } }) },
}
let route = null
const dataDir = '/tmp/wd-assistant-chat-data'
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })
for (const suffix of ['.git-settings.json', '.backup-settings.json']) fs.rmSync(dataDir + suffix, { force: true })
plugin.apply(fakeCtx, { dataDir, zoteroMcpUrl: 'http://127.0.0.1:23120/mcp' })
const server = http.createServer((req, res) => { route.handler(req, res) })
await new Promise(r => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}/api/writing-desk`
async function J(method, p, body) {
  const res = await fetch(base + p, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  const json = await res.json().catch(() => null)
  return { status: res.status, json }
}
async function SSE(p, body) {
  const res = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'text/event-stream' }, body: JSON.stringify(body) })
  const raw = await res.text()
  const events = []
  for (const frame of raw.split('\n\n')) {
    for (const line of frame.split('\n')) {
      if (!line.startsWith('data:')) continue
      try { events.push(JSON.parse(line.slice(5).trim())) } catch { /* ignore */ }
    }
  }
  return { status: res.status, events, raw }
}

try {
  const created = await J('POST', '/projects', { name: '助手测试' })
  const pid = created.json.project.id
  await J('PUT', `/projects/${pid}/outline`, { chapters: [
    { id: 'ch1', title: '导论', requirement: '说明研究缺口', plan: '本节先提出问题，再给研究对象。', draft: '这是原文一句。这是第二句。', noteIds: [], refKeys: [], children: [] },
    { id: 'ch2', title: '第二章', draft: '第二章内容。', children: [] },
  ] })
  const na = await J('POST', `/projects/${pid}/notes`, { title: '霍克思翻译观', content: '霍克思在《红楼梦》英译中偏好归化，强调读者接受。', tags: ['翻译', '霍克思'] })
  const nb = await J('POST', `/projects/${pid}/notes`, { title: '读书会记录', content: '讨论霍克思与闵福德的差异：一个归化，一个异化。', tags: [] })
  const nc = await J('POST', `/projects/${pid}/notes`, { title: '菜单', content: '晚饭吃麻婆豆腐。', tags: [] })
  const noteA = na.json.note.id, noteB = nb.json.note.id
  // 把 n1 挂到 ch1
  const out = await J('GET', `/projects/${pid}/outline`)
  out.json.chapters[0].noteIds = [noteA]
  await J('PUT', `/projects/${pid}/outline`, { chapters: out.json.chapters })

  /* A. 问这一节：流式回答 + 建议改法解析 */
  llmCalls.length = 0; llmMode = 'revise'
  const r1 = await SSE(`/projects/${pid}/assistant/chat`, {
    mode: 'chapter', chapterId: 'ch1', provider: 'mock', model: 'mock-fast',
    messages: [{ role: 'user', content: '帮我把第一句改得更紧凑' }],
    selectedText: '这是原文一句', include: { draft: true, plan: true, selection: true, notes: true, refs: true },
  })
  const start1 = r1.events.find(e => e.type === 'start')
  const done1 = r1.events.find(e => e.type === 'done')
  const deltas1 = r1.events.filter(e => e.type === 'delta').map(e => e.text).join('')
  check('问这一节：SSE 有 start / 多个 delta / done，流式拼接为完整回答', r1.status === 200 && !!start1 && start1.mode === 'chapter' && start1.chapterId === 'ch1' && deltas1.length > 0 && !!done1, JSON.stringify(r1.events.map(e => e.type)))
  check('问这一节：done.displayText 去掉 wd-revise 代码块，suggestions 解析出改法', done1 && done1.displayText === '这段可以更紧凑。' && Array.isArray(done1.suggestions) && done1.suggestions.length === 1 && done1.suggestions[0].original === '这是原文一句。' && done1.suggestions[0].revised === '这是改写后的句子。' && !done1.displayText.includes('wd-revise'), JSON.stringify(done1))
  check('问这一节：模型调用带正文 / 规划 / 要求 / 选中文字 / 挂接笔记 / 问题', llmCalls.length === 1 && llmCalls[0].model === 'mock-fast' && llmCalls[0].prompt.includes('【当前章节正文】') && llmCalls[0].prompt.includes('这是原文一句。这是第二句。')
    && llmCalls[0].prompt.includes('【写作要求】') && llmCalls[0].prompt.includes('说明研究缺口') && llmCalls[0].prompt.includes('【规划】') && llmCalls[0].prompt.includes('本节先提出问题')
    && llmCalls[0].prompt.includes('【作者当前选中的文字】') && llmCalls[0].prompt.includes('【本节挂接的笔记】') && llmCalls[0].prompt.includes('霍克思在《红楼梦》英译中偏好归化')
    && llmCalls[0].prompt.includes('【作者的问题】\n帮我把第一句改得更紧凑'), llmCalls[0].prompt.slice(0, 500))
  check('问这一节：system 带项目 AI 偏好且要求 wd-revise', llmCalls[0].system.includes('wd-revise') && llmCalls[0].system.includes('写作助手'))
  llmCalls.length = 0; llmMode = 'reply'
  const r1b = await SSE(`/projects/${pid}/assistant/chat`, {
    mode: 'chapter', chapterId: 'ch1', provider: 'mock', model: 'mock-fast',
    messages: [{ role: 'user', content: '和下一章衔接得怎么样' }],
    include: { draft: true, adjacent: true },
  })
  check('问这一节 SSE：include.adjacent=true 时模型提示词带上相邻小节（下一章）正文',
    r1b.status === 200 && llmCalls.length === 1 && llmCalls[0].prompt.includes('【相邻小节（供衔接参考）】') && /下一节：[^\n]*第二章/.test(llmCalls[0].prompt) && llmCalls[0].prompt.includes('第二章内容。'), llmCalls[0] && llmCalls[0].prompt.slice(0, 400))

  /* B. 关闭所有参考 + 普通回答（无代码块 → 无建议） */
  llmCalls.length = 0; llmMode = 'reply'
  const r2 = await SSE(`/projects/${pid}/assistant/chat`, {
    mode: 'chapter', chapterId: 'ch1', provider: 'mock', model: 'mock-fast',
    messages: [{ role: 'user', content: '随便聊聊' }], include: { draft: false, plan: false, selection: false, notes: false, refs: false },
  })
  const done2 = r2.events.find(e => e.type === 'done')
  check('关闭参考：提示词不再包含正文 / 规划 / 笔记', llmCalls.length === 1 && !llmCalls[0].prompt.includes('【当前章节正文】') && !llmCalls[0].prompt.includes('【规划】') && !llmCalls[0].prompt.includes('【本节挂接的笔记】') && llmCalls[0].prompt.includes('随便聊聊'))
  check('无代码块回答：suggestions 为空，displayText 为原文', done2 && done2.displayText === '这个问题的直接回答。' && Array.isArray(done2.suggestions) && done2.suggestions.length === 0, JSON.stringify(done2))

  /* C. 多轮：之前的消息进入提示词 */
  llmCalls.length = 0; llmMode = 'reply'
  await SSE(`/projects/${pid}/assistant/chat`, { mode: 'chapter', chapterId: 'ch1', provider: 'mock', model: 'mock-fast', messages: [
    { role: 'user', content: '第一轮问题' }, { role: 'assistant', content: '第一轮回答' }, { role: 'user', content: '第二轮追问' },
  ] })
  check('多轮：历史对话进入提示词', llmCalls[0].prompt.includes('【之前的对话') && llmCalls[0].prompt.includes('作者：第一轮问题') && llmCalls[0].prompt.includes('助手：第一轮回答') && llmCalls[0].prompt.includes('【作者的问题】\n第二轮追问'))

  /* D. 问我的笔记：sources 带编号，优先命中相关笔记 */
  llmCalls.length = 0; llmMode = 'notes'
  const r3 = await SSE(`/projects/${pid}/assistant/chat`, { mode: 'notes', provider: 'mock', model: 'mock-fast', messages: [{ role: 'user', content: '霍克思的翻译风格笔记里怎么说的？' }] })
  const start3 = r3.events.find(e => e.type === 'start')
  const done3 = r3.events.find(e => e.type === 'done')
  check('问我的笔记：start 事件带 sources（编号从 1 开始、相关笔记排第一、无关笔记不出现）',
    start3 && Array.isArray(start3.sources) && start3.sources.length >= 1 && start3.sources[0].index === 1 && [noteA, noteB].includes(start3.sources[0].id) && start3.sources.every(s => s.id !== nc || s.score === 0),
    JSON.stringify(start3 && start3.sources))
  check('问我的笔记：sources 字段齐全（title / kindLabel / label / snippet）', start3.sources.every(s => typeof s.title === 'string' && s.title && s.kindLabel === '笔记' && s.label.startsWith('[' + s.index + '] ') && s.snippet.length > 0), JSON.stringify(start3.sources[0]))
  check('问我的笔记：done 带回答与 sources', done3 && done3.displayText === '根据笔记[1]，霍克思偏好归化；另见 [2]。' && Array.isArray(done3.sources) && done3.sources.length === start3.sources.length, JSON.stringify(done3))
  check('问我的笔记：提示词用 [1] 编号的笔记原文，并要求按编号引用', llmCalls.length === 1 && llmCalls[0].prompt.includes('[1] ') && /霍克思/.test(llmCalls[0].prompt) && llmCalls[0].prompt.includes('【检索到的笔记与批注') && llmCalls[0].system.includes('[1]'))
  check('问我的笔记：不把正文/大纲当上下文（模式隔离）', !llmCalls[0].prompt.includes('【当前章节正文】') && !llmCalls[0].prompt.includes('【可引文献】'))

  /* D2. 统一 AI 抽屉的新模式：outline / library / body + AI 对话笔记 */
  llmMode = 'reply'; llmCalls.length = 0
  const ro = await SSE(`/projects/${pid}/assistant/chat`, { mode: 'outline', chapterId: 'ch1', provider: 'mock', model: 'mock-fast', messages: [{ role: 'user', content: '检查规划缺口' }] })
  const doneo = ro.events.find(e => e.type === 'done')
  check('大纲模式：SSE 正常返回，提示词含全书大纲 / 当前章节规划 / 挂接笔记',
    ro.status === 200 && !!doneo && llmCalls.length === 1 && llmCalls[0].prompt.includes('【全书大纲】') && llmCalls[0].prompt.includes('【当前章节规划】') && llmCalls[0].prompt.includes('本节先提出问题') && llmCalls[0].system.includes('大纲'),
    JSON.stringify({ status: ro.status, prompt: llmCalls[0] && llmCalls[0].prompt.slice(0, 200) }))
  llmCalls.length = 0; llmMode = 'notes'
  const rl = await SSE(`/projects/${pid}/assistant/chat`, { mode: 'library', selectedNoteIds: [na.json.note.id], provider: 'mock', model: 'mock-fast', messages: [{ role: 'user', content: '这条笔记能归到哪一节' }] })
  const startl = rl.events.find(e => e.type === 'start')
  check('素材模式：优先使用选中笔记，sources 首项为选中笔记，提示词标注「作者选中的笔记」',
    rl.status === 200 && startl && startl.sources[0] && startl.sources[0].id === na.json.note.id && llmCalls[0].prompt.includes('【作者选中的笔记') && llmCalls[0].prompt.includes('霍克思在《红楼梦》英译中偏好归化'),
    JSON.stringify({ sources: startl && startl.sources.slice(0, 2) }))
  llmCalls.length = 0; llmMode = 'reply'
  const rb = await SSE(`/projects/${pid}/assistant/chat`, { mode: 'body', provider: 'mock', model: 'mock-fast', messages: [{ role: 'user', content: '统稿检查' }] })
  const doneb = rb.events.find(e => e.type === 'done')
  // #16 隐私：全文发送开关关闭时不带正文
  llmCalls.length = 0
  const rbOff = await SSE(`/projects/${pid}/assistant/chat`, { mode: 'body', include: { fullText: false }, provider: 'mock', model: 'mock-fast', messages: [{ role: 'user', content: '只按大纲看结构' }] })
  check('全文模式 include.fullText=false：提示词不带正文，服务端正常返回',
    rbOff.status === 200 && llmCalls.length === 1 && llmCalls[0].prompt.includes('已关闭发送全稿正文') && !llmCalls[0].prompt.includes('这是原文一句'),
    llmCalls[0] && llmCalls[0].prompt.slice(0, 220))
  llmCalls.length = 0; llmMode = 'reply'
  const rb2 = await SSE(`/projects/${pid}/assistant/chat`, { mode: 'body', provider: 'mock', model: 'mock-fast', messages: [{ role: 'user', content: '统稿检查' }] })
  check('全文模式：带全书大纲与各章正文，正常返回',
    rb.status === 200 && !!doneb && llmCalls[0].prompt.includes('【全稿正文') && llmCalls[0].prompt.includes('这是原文一句') && llmCalls[0].system.includes('统稿'),
    JSON.stringify({ status: rb.status, prompt: llmCalls[0] && llmCalls[0].prompt.slice(0, 200) }))
  const createdAi = await J('POST', `/projects/${pid}/notes`, {
    title: 'AI 对话 · 章节 · 导论', content: '【问】怎么写？\n\n【答】先给结论。', kind: 'ai-chat', tags: ['AI 对话'],
    source: { kind: 'ai-chat', threadId: 'p::drawer::chapter::ch1', scope: { mode: 'chapter', chapterId: 'ch1', noteId: '', range: 'chapter' }, contextRefs: [{ kind: 'chapter', id: 'ch1', label: '导论' }], model: 'mock/mock-fast', savedAt: '2026-12-21T10:00:00.000Z' },
  })
  const aiNote = createdAi.json && createdAi.json.note
  check('AI 对话笔记：可创建 kind=ai-chat，保留结构化 source（scope/contextRefs/model），默认在收件箱',
    createdAi.status === 200 && aiNote && aiNote.kind === 'ai-chat' && aiNote.source && aiNote.source.kind === 'ai-chat' && aiNote.source.scope.chapterId === 'ch1' && aiNote.source.contextRefs[0].id === 'ch1' && aiNote.source.model === 'mock/mock-fast' && !aiNote.processedAt,
    JSON.stringify(createdAi))
  const listAi = await J('GET', `/projects/${pid}/notes?summary=1&q=${encodeURIComponent('AI 对话')}`)
  check('AI 对话笔记：可被搜索到，列表摘要保留 kind / source', Array.isArray(listAi.json.notes) && listAi.json.notes.some(n => n.id === aiNote.id && n.kind === 'ai-chat' && n.source.kind === 'ai-chat'))

  /* H. 对话历史持久化（ai-threads.json） */
  {
    const threadKey = `${pid}::chapter::ch1`
    const saved = await J('PUT', `/projects/${pid}/assistant/threads`, {
      key: threadKey,
      include: { draft: true, plan: false, selection: true, notes: false, refs: true, adjacent: false, body: true, bogus: true },
      messages: [
        { role: 'user', content: '第一问', mode: 'chapter' },
        { role: 'assistant', content: '第一答', mode: 'chapter', sources: [{ index: 1, id: noteA, title: '霍克思翻译观', kind: 'zotero-note', kindLabel: 'Zotero 笔记', label: '[1] 霍克思翻译观', snippet: '霍克思偏好归化', score: 3 }], suggestions: [{ original: '这是原文一句。', revised: '这是改写后的句子。', reason: '去掉冗词' }] },
        { role: 'bad', content: '应忽略' },
        { role: 'assistant', content: '' },
      ],
    })
    check('对话历史：PUT 保存线程、丢弃非法 role / 空 assistant，保留来源与建议改法', saved.status === 200 && saved.json.saved === true && saved.json.messageCount === 2 && saved.json.threadCount === 1, JSON.stringify(saved.json))
    const pdir = fs.readdirSync(path.join(dataDir, 'projects'), { withFileTypes: true })
      .filter(e => e.isDirectory() && !e.name.startsWith('.'))
      .map(e => path.join(dataDir, 'projects', e.name))
      .find(d => { try { return JSON.parse(fs.readFileSync(path.join(d, 'project.json'), 'utf8')).id === pid } catch { return false } })
    const file = path.join(pdir, 'ai-threads.json')
    const disk = JSON.parse(fs.readFileSync(file, 'utf8'))
    check('对话历史：落盘到项目 ai-threads.json，线程键存相对作用域（chapter::ch1）', disk.schema === 1 && disk.threads.length === 1 && disk.threads[0].key === 'chapter::ch1' && !JSON.stringify(disk).includes(`"${pid}::`), JSON.stringify(disk).slice(0, 200))
    const got = await J('GET', `/projects/${pid}`)
    const th = got.json.assistantThreads && got.json.assistantThreads.threads.find(t => t.key === 'chapter::ch1')
    check('对话历史：打开项目带 assistantThreads，include 只留白名单布尔项，来源与 suggestions 可恢复',
      !!th && th.include.draft === true && th.include.plan === false && th.include.notes === false && th.include.adjacent === false && th.include.bogus === undefined
        && th.messages.length === 2 && th.messages[1].sources[0].id === noteA && th.messages[1].suggestions[0].revised === '这是改写后的句子。',
      th && JSON.stringify(th).slice(0, 300))
    await J('PUT', `/projects/${pid}/assistant/threads`, { key: `${pid}::notes`, include: {}, messages: [{ role: 'user', content: '笔记问题' }, { role: 'assistant', content: '笔记回答' }] })
    check('对话历史：不同 scope 各存一条线程，threadCount 为 2', (await J('GET', `/projects/${pid}`)).json.assistantThreads.threads.length === 2)
    const many = Array.from({ length: AI_THREAD_MESSAGES_LIMIT + 5 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `第${i}条` }))
    const capped = await J('PUT', `/projects/${pid}/assistant/threads`, { key: `${pid}::body`, messages: many })
    const bodyThread = (await J('GET', `/projects/${pid}`)).json.assistantThreads.threads.find(t => t.key === 'body')
    check('对话历史：单线程只留最近 60 条消息（淘汰更早的）', capped.status === 200 && bodyThread.messages.length === AI_THREAD_MESSAGES_LIMIT && bodyThread.messages[0].content === '第5条' && bodyThread.messages.at(-1).content === `第${AI_THREAD_MESSAGES_LIMIT + 4}条`, bodyThread && bodyThread.messages.length)
    const cleared = await J('PUT', `/projects/${pid}/assistant/threads`, { key: threadKey, messages: [] })
    const after = (await J('GET', `/projects/${pid}`)).json.assistantThreads
    check('对话历史：messages=[] 删除当前线程，不影响其它线程', cleared.status === 200 && cleared.json.saved === false && !after.threads.some(t => t.key === 'chapter::ch1') && after.threads.some(t => t.key === 'notes'), JSON.stringify({ cleared: cleared.json, keys: after.threads.map(t => t.key) }))
    const wrongKey = await J('PUT', `/projects/${pid}/assistant/threads`, { key: 'other::chapter::ch1', messages: [] })
    const badMessages = await J('PUT', `/projects/${pid}/assistant/threads`, { key: threadKey, messages: 'bad' })
    const missingProject = await J('PUT', '/projects/no-such-id/assistant/threads', { key: threadKey, messages: [] })
    check('对话历史校验：跨项目 key / 非数组 messages 400，未知项目 404', wrongKey.status === 400 && badMessages.status === 400 && missingProject.status === 404, JSON.stringify({ wrongKey: wrongKey.status, badMessages: badMessages.status, missingProject: missingProject.status }))

    // 多窗口同线程：带 baseCount 时只追加本地新增，不整线程覆盖别端消息
    const mergeKey = `${pid}::chapter::ch2`
    await J('PUT', `/projects/${pid}/assistant/threads`, { key: mergeKey, baseCount: 0, messages: [{ role: 'user', content: '窗口A-1' }, { role: 'assistant', content: '窗口A-2' }] })
    await J('PUT', `/projects/${pid}/assistant/threads`, { key: mergeKey, baseCount: 0, messages: [{ role: 'user', content: '窗口B-1' }, { role: 'assistant', content: '窗口B-2' }] })
    await J('PUT', `/projects/${pid}/assistant/threads`, { key: mergeKey, baseCount: 2, messages: [{ role: 'user', content: '窗口A-1' }, { role: 'assistant', content: '窗口A-2' }, { role: 'user', content: '窗口A-3' }] })
    const mergedThread = (await J('GET', `/projects/${pid}`)).json.assistantThreads.threads.find(t => t.key === 'chapter::ch2')
    const mergedTexts = mergedThread ? mergedThread.messages.map(m => m.content).join('|') : ''
    check('对话历史：baseCount 增量合并保留别端消息并只追加本地新增', mergedTexts === '窗口A-1|窗口A-2|窗口B-1|窗口B-2|窗口A-3', mergedTexts)
    const clearedMerge = await J('PUT', `/projects/${pid}/assistant/threads`, { key: mergeKey, baseCount: 3, messages: [] })
    check('对话历史：空 messages 即使带 baseCount 仍按用户主动清空处理', clearedMerge.status === 200 && clearedMerge.json.saved === false && !(await J('GET', `/projects/${pid}`)).json.assistantThreads.threads.some(t => t.key === 'chapter::ch2'))
  }

  /* E. 错误与校验 */
  const bad1 = await J('POST', `/projects/${pid}/assistant/chat`, { mode: 'chapter', chapterId: 'nope', messages: [{ role: 'user', content: '问' }] })
  check('章节不存在：返回 400', bad1.status === 400 && /章节/.test(bad1.json.error || ''), JSON.stringify(bad1))
  const bad2 = await J('POST', `/projects/${pid}/assistant/chat`, { mode: 'notes', messages: [] })
  check('缺少提问：返回 400', bad2.status === 400, JSON.stringify(bad2))
  const bad3 = await J('POST', `/projects/${pid}/assistant/chat`, { mode: 'notes', messages: [{ role: 'assistant', content: '不是用户提问' }] })
  check('最后一条不是用户消息：返回 400', bad3.status === 400, JSON.stringify(bad3))
  llmMode = 'fail'
  const r4 = await SSE(`/projects/${pid}/assistant/chat`, { mode: 'chapter', chapterId: 'ch1', provider: 'mock', model: 'mock-fast', messages: [{ role: 'user', content: '会失败的问题' }] })
  const err4 = r4.events.find(e => e.type === 'error')
  check('模型出错：SSE 发 error 事件并带消息（不让连接挂起）', r4.status === 200 && !!err4 && /模拟模型失败/.test(err4.message || ''), JSON.stringify(r4.events))
  const missing = await J('POST', `/projects/no-such-id/assistant/chat`, { mode: 'notes', messages: [{ role: 'user', content: '问' }] })
  check('项目不存在：返回 404', missing.status === 404)

  /* F. 空笔记库：notes 模式仍能回答（sources 为空） */
  const p2 = await J('POST', '/projects', { name: '空笔记项目' })
  llmMode = 'reply'
  const r5 = await SSE(`/projects/${p2.json.project.id}/assistant/chat`, { mode: 'notes', provider: 'mock', model: 'mock-fast', messages: [{ role: 'user', content: '我有什么笔记' }] })
  const start5 = r5.events.find(e => e.type === 'start')
  const done5 = r5.events.find(e => e.type === 'done')
  check('空笔记库：sources 为空数组，done 正常返回', start5 && Array.isArray(start5.sources) && start5.sources.length === 0 && done5 && typeof done5.displayText === 'string', JSON.stringify(r5.events.map(e => e.type)))
} finally {
  server.close()
}


// ── P1：工作区回答的引用核验（修正提示 + 未核实后缀） ──
{
  const fix = buildCitationCorrectionPrompt('原始提示词 [R1]', '回答里有 [R5]', 2)
  check('P1 引用修正提示：带原提示词 / 上一次回答 / 只允许 R1–R2 / 只输出修正后的正文',
    fix.includes('原始提示词 [R1]') && fix.includes('回答里有 [R5]') && fix.includes('R1–R2') && fix.includes('只输出修正后的回答正文'))
  check('P1 引用修正提示：本轮没有来源（validCount=0）时明说没有可用编号',
    buildCitationCorrectionPrompt('p', 'a [R1]', 0).includes('本轮没有可用来源编号'))
  const plan = { mode: 'workspace', sources: [], prompt: 'p', system: 's' }
  const ok = finalizeAssistantChatDone({}, 'p1', plan, '**依据素材**\n\n- 要点 [R1]', { invalidCitations: [], retried: false })
  check('P1 完成事件：引用全部合法时不加未核实提示',
    ok.invalidCitations.length === 0 && ok.citationRetried === false && !ok.displayText.includes('未在来源中核实'))
  const bad = finalizeAssistantChatDone({}, 'p1', plan, '**依据素材**\n\n- 要点 [R5]', { invalidCitations: ['R5'], retried: true })
  check('P1 完成事件：重试后仍不合法时 displayText 追加「未在来源中核实」（不铺红底、写清处数），并带 invalidCitations / citationRetried',
    bad.invalidCitations.includes('R5') && bad.citationRetried === true
      && bad.displayText.includes('未在来源中核实') && bad.displayText.includes('1 处')
      && bad.text === '**依据素材**\n\n- 要点 [R5]')
  const untried = finalizeAssistantChatDone({}, 'p1', plan, '没有依据 [R7]', { invalidCitations: ['R7'], retried: false })
  check('P1 完成事件：没重试（修正轮失败 / 关闭）也标未核实，citationRetried=false 如实记录',
    untried.citationRetried === false && untried.displayText.includes('未在来源中核实') && untried.invalidCitations.includes('R7'))
}
/* 项目写作语言与对话语言分离：解释跟随提问，落稿内容与 revised 服从项目语言 */
{
  const enP = { name: 'English Book', language: 'en' }
  const wsEn = buildWorkspaceAssistantPrompt({ project: enP, object: { kind: 'project' }, references: [], question: '请用中文解释这段材料', allowRead: true })
  const wsSys = applyWritingLanguageSystem(wsEn.system, enP, { conversational: true })
  check('英文项目工作区对话：prompt 带语言边界行，system 允许中文解释但 revised / 文稿建议必须英文',
    wsEn.prompt.includes('【语言边界】项目写作语言：English。解释可用你最新提问的语言；可写入文稿的建议正文 / revised 必须用 English。')
      && wsSys.includes('If the author asks in Chinese, explain in Chinese') && wsSys.includes('revised field of wd-revise suggestions') && wsSys.includes('**依据素材**'))

  const zhP = { name: '中文书稿', language: 'zh' }
  const chZh = buildChapterAssistantPrompt({ project: zhP, chapters: [{ id: 'c1', title: '第一章', draft: '中文段落' }], chapterId: 'c1', notes: [], refs: [], question: 'Please explain this paragraph in English' })
  const chZhSys = applyWritingLanguageSystem(chZh.system, zhP, { conversational: true })
  check('中文项目英文提问：解释可用英文，但替换段落与 revised 必须中文',
    chZh.prompt.includes('【语言边界】项目写作语言：中文') && chZhSys.includes('用英文提问就用英文解释') && chZhSys.includes('都必须用中文撰写'))

  const rr = buildReviewerResponsePrompt({ project: enP, comments: 'Comment 1 text', tasks: [{ text: 'Clarify method' }] })
  check('英文项目审稿回应稿：prompt 明确要求英文 Response to Reviewers 而非中文草稿', rr.prompt.includes('Response to Reviewers') && rr.prompt.includes('[Author to verify]') && !rr.prompt.includes('请输出一份中文'))

  const wd = buildWorkDraftPrompt({ project: enP, projectTitle: enP.name, mats: { linked: [], currentDraft: '' }, refs: [], instruction: '用中文起草' })
  check('英文项目助手两步初稿：system 锁定英文交付，paragraphs[].text 提示不翻成中文', wd.system.includes('Write ALL deliverable content in English') && wd.prompt.includes('所有 paragraphs[].text 正文段落必须使用该语言撰写'))

  const dg = buildDigestBatchPrompt({ project: enP, type: 'keypoints', batch: [{ ref: 1, kindLabel: '笔记', title: 'N', text: 'Source text' }] })
  check('英文项目素材整理卡片：要点服从英文交付，quotes 仍逐字摘录不翻译', dg.system.includes('Write ALL deliverable content in English') && dg.system.includes('逐字复制') && dg.prompt.includes('quotes 仍逐字摘录原文，不翻译'))
}
console.log(`\nassistant chat ok（${passed} 项）`)
