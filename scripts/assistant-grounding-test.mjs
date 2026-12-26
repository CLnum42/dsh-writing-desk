/** 新上下文模型与只读工具：来源索引、渐进式披露、自动读取、写作/网页开关、引用编号与轨迹。 */
import {
  buildAssistantGrounding, buildGroundingSystemPrompt, buildGroundingInitialPrompt,
  parseGroundingToolCalls, executeGroundingTool, formatGroundingAnswer,
} from '../src/assistant-grounding.js'
import { normalizeAssistantWorkspace, createAssistantSession, updateAssistantSession, appendAssistantMessage } from '../src/assistant-workspace.js'
import { runGroundingRoute } from '../src/assistant-grounding-run.js'
import { verifyAnswerAgainstSources } from '../src/assistant-verify.js'
import { finalizeAssistantChatDone } from '../src/assistant-chat.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

const notes = [
  { id: 'n1', kind: 'zotero-note', title: '访谈', tags: ['化境'], content: '# 闵福德：“化境”的含义\n\n他说：翻译是让读者感到 kind 与平和。', source: { kind: 'zotero-note', itemKey: 'K1' } },
  { id: 'n2', kind: 'zotero-note', title: '长文', content: '# 长文标题\n\n' + '这是很长的正文。'.repeat(500), source: { kind: 'zotero-note', itemKey: 'K2' } },
  { id: 'n3', kind: 'ai-chat', title: '对话存笔记', content: '# 对话摘要\n\n整理过的过往对话笔记。' },
  { id: 'n4', kind: 'zotero-annotation', title: '批注', content: '不该出现在来源里的批注' },
]
const outline = [
  { id: 'c1', title: '第一章', draft: '作者正在写的第一章正文。', plan: { goal: '论证核心观点', points: [{ text: '要点一' }] }, children: [] },
  { id: 'c2', title: '第二章', draft: '第二章正文内容。', plan: null, children: [] },
]
const refs = [{ key: 'K1', title: '朱振武访谈闵福德（全名很长）', shortTitle: '朱振武访谈闵福德' }, { key: 'K2', title: '另一篇' }]
const store = { getNotes: () => notes, getOutline: () => outline, getEffectiveRefs: () => refs }

// 1) 来源过滤与索引
const gBig = buildAssistantGrounding({ store, pid: 'p', object: { kind: 'chapter', targetId: 'c1' }, rawContext: { sources: ['n2', 'n4', 'missing', 'n2'], writing: true, webSearch: false } })
check('只保留存在且可作来源的笔记，批注与不存在项被过滤', gBig.sources.length === 1 && gBig.sources[0].id === 'n2')
check('来源标题取正文一级标题，组名按 itemKey 匹配文献短标题', gBig.sources[0].title === '长文标题' && gBig.sources[0].group === '另一篇')
check('长文不预读：refs 为空，等模型按需 read_source', gBig.refs.length === 0)
const bigPrompt = buildGroundingInitialPrompt(gBig, { project: { title: '闵福德' }, question: '他怎么说？', history: [] })
check('初始提示只给目录索引，不直接给长文全文', bigPrompt.includes('[S1]《长文标题》') && !bigPrompt.includes('这是很长的正文。'.repeat(20)))
check('系统提示包含 5 个只读工具与三段格式', ['search_sources', 'read_source', 'read_writing', 'web_search', 'open_webpage', '**依据素材**', '**我的建议**', '**素材没提到**'].every(k => buildGroundingSystemPrompt(gBig).includes(k)))

// 2) 小语料预读 + ai-chat 存成的笔记可作来源 + 附加片段
const gSmall = buildAssistantGrounding({ store, pid: 'p', object: { kind: 'note', targetId: 'n1' }, rawContext: { sources: ['n1', 'n3'], writing: true, webSearch: false, attachments: [{ sourceType: 'note', sourceId: 'n1', title: '访谈', locator: '第 1 段', excerpt: '用户选中摘录的句子' }] } })
check('小语料（≤3 条且 ≤3000 字）自动预读为 [R1][R2]', gSmall.refs.length === 3 && gSmall.refs[0].citeIndex === 1 && gSmall.refs[1].citeIndex === 2)
check('ai-chat 存成的笔记仍可作为来源', gSmall.sources.some(s => s.id === 'n3'))
check('本轮附加进入已读引用并记录轨迹', gSmall.refs.length === 3 && gSmall.refs[2].excerpt === '用户选中摘录的句子' && gSmall.trace.some(e => /使用本轮附加/.test(e.text)))
const smallPrompt = buildGroundingInitialPrompt(gSmall, { project: { title: '闵福德' }, question: '总结', history: [] })
check('小语料原文随初始提示带入并标 [R#]', smallPrompt.includes('[R1]') && smallPrompt.includes('翻译是让读者感到 kind'))

// 3) 写作开关与网页开关
const gOff = buildAssistantGrounding({ store, pid: 'p', object: { kind: 'chapter', targetId: 'c1' }, rawContext: { sources: [], writing: false, webSearch: false } })
const offPrompt = buildGroundingInitialPrompt(gOff, { project: { title: '闵福德' }, question: '看看正文', history: [] })
check('写作正文关闭：不注入任何正文/规划', gOff.writing.enabled === false && !offPrompt.includes('作者正在写的第一章正文') && !offPrompt.includes('论证核心观点'))
check('零来源提示明确不能读笔记', offPrompt.includes('未选择任何来源笔记'))
const gOn = buildAssistantGrounding({ store, pid: 'p', object: { kind: 'chapter', targetId: 'c1' }, rawContext: { sources: [], writing: true, webSearch: false } })
check('写作正文打开：当前章节正文与规划自动带入', gOn.writing.enabled && gOn.writing.items.length === 1 && buildGroundingInitialPrompt(gOn, { project: {}, question: '？', history: [] }).includes('作者正在写的第一章正文'))
const gFull = buildAssistantGrounding({ store, pid: 'p', object: { kind: 'full' }, rawContext: { sources: [], writing: true, webSearch: false } })
check('全稿对象：只给章节目录，正文由 read_writing 按章读取', gFull.writing.items.length === 2 && gFull.writing.items.every(it => !it.direct) && !buildGroundingInitialPrompt(gFull, { project: {}, question: '？', history: [] }).includes('第二章正文内容'))

// 4) 工具调用解析：代码块 / 多调用 / 未知工具丢弃 / 每轮最多 4 个
const parsed = parseGroundingToolCalls('```wd-tool\n{"calls":[{"name":"search_sources","arguments":{"query":"化境"}},{"name":"read_source","arguments":{"source":"S1"}},{"name":"delete_note","arguments":{}},{"name":"read_source","arguments":{"source":"S2"}},{"name":"read_writing","arguments":{}},{"name":"web_search","arguments":{"query":"x"}}]}\n```')
check('解析 wd-tool 调用、丢弃未知工具并限制每轮 4 个', parsed.length === 4 && parsed[0].name === 'search_sources' && parsed.every(c => c.name !== 'delete_note'))
check('非工具回答不误判为工具调用', parseGroundingToolCalls('**依据素材**\n\n正常回答').length === 0)

// 5) 工具执行：search_sources / read_source
const gTool = buildAssistantGrounding({ store, pid: 'p', object: { kind: 'chapter', targetId: 'c1' }, rawContext: { sources: ['n2', 'n1'], writing: true, webSearch: false } })
// 这里总字数大 → 不预读；n2 在前
const sr = await executeGroundingTool(gTool, { name: 'search_sources', arguments: { query: '化境' } })
check('search_sources 只返回目录片段，不分配引用编号', /命中/.test(sr.text) && gTool.refs.length === 0 && gTool.trace.some(e => e.kind === 'search'))
const rr = await executeGroundingTool(gTool, { name: 'read_source', arguments: { source: 'S2' } })
check('read_source 打开已选笔记并分配 [R1]', gTool.refs.length === 1 && gTool.refs[0].citeIndex === 1 && /^\[R1\]/.test(rr.text) && rr.text.includes('翻译是让读者感到 kind'))
check('来源外/批注/不存在来源不能读取', /不在本轮已选来源/.test((await executeGroundingTool(gTool, { name: 'read_source', arguments: { source: 'n4' } })).error))
const rr2 = await executeGroundingTool(gTool, { name: 'read_source', arguments: { source: 'S1' } })
check('长笔记按 2000 字分片读取并给续读位置', gTool.refs.length === 2 && gTool.refs[1].excerpt.length === 2000 && /offset=/.test(rr2.text) && gTool.trace.filter(e => e.kind === 'read').length === 2)
const rr3 = await executeGroundingTool(gTool, { name: 'read_source', arguments: { source: 'S1', offset: 2000 } })
check('续读下一片使用新的 [R3] 编号', gTool.refs.length === 3 && gTool.refs[2].citeIndex === 3 && /^\[R3\]/.test(rr3.text))

// 6) 写作读取：关闭拒绝、打开可读、不分配外部引用编号
check('写作关闭时 read_writing 被拒绝', /已关闭/.test((await executeGroundingTool(gOff, { name: 'read_writing', arguments: { chapter_id: 'c1' } })).error))
const refsBefore = gOn.refs.length
const wr = await executeGroundingTool(gOn, { name: 'read_writing', arguments: { chapter_id: 'c1' } })
check('写作打开时可按章读取正文且不占用 [R#]', /作者正在写的第一章正文/.test(wr.text) && gOn.refs.length === refsBefore && gOn.trace.some(e => e.kind === 'writing'))
const wrFull = await executeGroundingTool(gFull, { name: 'read_writing', arguments: { chapter_id: 'c2' } })
check('全稿对象可用 read_writing 按章读取其他章节正文', /第二章正文内容/.test(wrFull.text) && gFull.refs.length === 0)

// 7) 网页搜索 / 打开网页：关闭拒绝、打开按独立 [W#] 编号并转 Markdown 链接
check('网页搜索关闭时 web_search 被拒绝', /未开启/.test((await executeGroundingTool(gOff, { name: 'web_search', arguments: { query: '闵福德' } })).error))
check('网页搜索关闭时 open_webpage 被拒绝', /未开启/.test((await executeGroundingTool(gOff, { name: 'open_webpage', arguments: { url: 'https://example.com' } })).error))
const gWeb = buildAssistantGrounding({ store, pid: 'p', object: { kind: 'project' }, rawContext: { sources: [], writing: false, webSearch: true } })
const ws = await executeGroundingTool(gWeb, { name: 'web_search', arguments: { query: '闵福德 化境' } }, { searchWeb: async () => ({ results: [{ title: '访谈原文', url: 'https://example.com/a', snippet: '摘要' }] }) })
check('web_search 返回 [W1] 线索并记录轨迹', /\[W1\]/.test(ws.text) && gWeb.trace.some(e => e.kind === 'webSearch'))
const op = await executeGroundingTool(gWeb, { name: 'open_webpage', arguments: { result_id: 'W1' } }, { fetchWebPage: async () => ({ url: 'https://example.com/a', title: '访谈原文', text: '网页原文：翻译是跨文化交流。', chars: 15, truncated: false }) })
check('open_webpage 抓取正文并返回 [W1]', op.text.includes('[W1]') && op.text.includes('网页原文') && gWeb.webRefs.length === 1)
const linked = formatGroundingAnswer('依据 [W1]，另外 [W9] 是没打开过的。', gWeb)
check('最终回答把已打开网页编号转成 Markdown 链接，未打开编号去掉', linked.includes('[访谈原文](https://example.com/a)') && !linked.includes('[W9]'))
const op2 = await executeGroundingTool(gWeb, { name: 'open_webpage', arguments: { url: 'https://example.com/b' } }, { fetchWebPage: async () => ({ url: 'https://example.com/b', title: 'B', text: 'B 正文', chars: 4, truncated: false }) })
const op3 = await executeGroundingTool(gWeb, { name: 'open_webpage', arguments: { url: 'https://example.com/c' } }, { fetchWebPage: async () => ({ url: 'https://example.com/c', title: 'C', text: 'C 正文', chars: 4, truncated: false }) })
const op4 = await executeGroundingTool(gWeb, { name: 'open_webpage', arguments: { url: 'https://example.com/d' } }, { fetchWebPage: async () => ({ url: 'https://example.com/d', title: 'D', text: 'D', chars: 1, truncated: false }) })
check('本轮打开网页最多 3 次', op2.text.includes('[W2]') && op3.text.includes('[W3]') && /上限/.test(op4.error))

// 8) 工作区 schema：会话上下文开关、消息读取轨迹持久化
{
  let ws = normalizeAssistantWorkspace(null)
  let r = createAssistantSession(ws, { title: '新对话', id: 's1' }, { now: '2026-12-26T00:00:00Z' })
  const ws1 = updateAssistantSession(r.workspace, 's1', { context: { writing: false, webSearch: true } }, { now: '2026-12-26T00:01:00Z' })
  const sess1 = ws1.sessions.find(x => x.id === 's1')
  check('会话 contextOptions 可持久化写作正文/网页搜索开关', sess1.contextOptions && sess1.contextOptions.writing === false && sess1.contextOptions.webSearch === true)
  const msg = appendAssistantMessage(ws1, 's1', { role: 'assistant', content: '回答', trace: [{ kind: 'read', text: '打开笔记《访谈》', sourceId: 'n1', cite: 'R1', chars: 120, html: '<script>' }, { kind: 'search', text: '搜索来源：“化境” → 命中 1 条', query: '化境', hits: 1 }], refs: gSmall.refs.slice(0, 1) }, { now: '2026-12-26T00:02:00Z' })
  const saved = msg.message
  check('助手消息保存读取轨迹（白名单字段、不存原文/无关字段）', Array.isArray(saved.trace) && saved.trace.length === 2 && saved.trace[0].cite === 'R1' && saved.trace[0].html === undefined)
  const many = appendAssistantMessage(msg.workspace, 's1', { role: 'assistant', content: 'x', trace: Array.from({ length: 60 }, (_, i) => ({ kind: 'search', text: 't' + i })) }, { now: '2026-12-26T00:03:00Z' })
  check('轨迹条数上限 40', many.message.trace.length === 40)
}

// 9) 完整路由：工具轮不向用户流式泄露 wd-tool；真实读取后输出 trace/refs；引用核验与无材料短路
{
  const g = buildAssistantGrounding({ store, pid: 'p', object: { kind: 'chapter', targetId: 'c1' }, rawContext: { sources: ['n2', 'n1'], writing: true, webSearch: false } })
  const plan = { mode: 'workspace', provider: 'p', model: 'm', system: buildGroundingSystemPrompt(g), prompt: buildGroundingInitialPrompt(g, { project: { title: '闵福德' }, question: '他怎么谈翻译？', history: [] }), wsObject: { kind: 'chapter', targetId: 'c1' }, grounding: g, sources: [] }
  const events = []
  const prompts = []
  let step = 0
  const sse = { send: e => events.push(e), signal: null }
  const streamText = async (ctx, { prompt, onDelta }) => {
    prompts.push(prompt)
    step++
    if (step === 1) {
      const toolText = '```wd-tool\n{"calls":[{"name":"read_source","arguments":{"source":"S2"}}]}\n```'
      onDelta('```wd-'); onDelta('tool\n{"calls":[{"name":"read_source","arguments":{"source":"S2"}}]}\n```'); return toolText
    }
    if (step === 2) {
      const answer = '**依据素材**\n\n他说翻译要让读者感到 kind 与平和 [R1]。\n\n**我的建议**\n\n可围绕「平和」展开。\n\n**素材没提到**\n\n无'
      onDelta('**依据素材**\n\n他说翻译要让读者感到 kind 与平和 [R1]。'); onDelta('\n\n**我的建议**\n\n可围绕「平和」展开。\n\n**素材没提到**\n\n无'); return answer
    }
    throw new Error('不应再调用模型')
  }
  const store2 = { ...store, getProject: () => ({ title: '闵福德' }) }
  await runGroundingRoute({ ctx: {}, streamText, sse, plan, store: store2, id: 'p' })
  const deltas = events.filter(e => e.type === 'delta').map(e => e.text).join('')
  const done = events.find(e => e.type === 'done')
  const refsEvt = events.filter(e => e.type === 'refs').pop()
  check('工具轮文本不会流式泄露给用户，最终回答才输出 delta', step === 2 && !deltas.includes('wd-tool') && deltas.includes('**依据素材**'))
  check('工具结果回填给下一轮模型（含 [R1] 原文）', prompts[1].includes('[R1]') && prompts[1].includes('翻译是让读者感到 kind'))
  check('SSE 推送 trace 与 refs；done 携带实际读取的来源与轨迹', events.some(e => e.type === 'trace' && e.event.kind === 'read') && refsEvt && refsEvt.refs.length === 1 && done && done.sources.length === 1 && done.trace.some(e => e.kind === 'read'))
  check('最终回答保留合法 [R1] 引用', done && done.displayText.includes('[R1]') && !(done.invalidCitations || []).length)
}

{
  const g0 = buildAssistantGrounding({ store, pid: 'p', object: { kind: 'note', targetId: 'n1' }, rawContext: { sources: [], writing: true, webSearch: false } })
  const plan0 = { mode: 'workspace', provider: 'p', model: 'm', system: buildGroundingSystemPrompt(g0), prompt: buildGroundingInitialPrompt(g0, { project: {}, question: '随便问问', history: [] }), wsObject: { kind: 'note', targetId: 'n1' }, grounding: g0, sources: [] }
  const events0 = []
  let called = 0
  await runGroundingRoute({ ctx: {}, streamText: async () => { called++; return 'x' }, sse: { send: e => events0.push(e), signal: null }, plan: plan0, store: { ...store, getProject: () => ({}) }, id: 'p' })
  const done0 = events0.find(e => e.type === 'done')
  check('零来源 + 无写作正文 + 网页关：不调用模型，只返回固定提示（不追加引文核验说明）', called === 0 && done0 && done0.displayText === '当前没有可读材料：右侧没有勾选来源笔记，写作正文没有可读内容或已关闭，网页搜索也未开启。请先在右侧勾选来源，或在输入框下方打开「写作正文」/「网页搜索」开关后再问。' && done0.sources.length === 0 && done0.verification && done0.verification.ok === true)
}

// 10) 回归：网页编号不冲突、网页引用参与核验、多来源引文按任一命中、读取预算与去重、非法工具块与单反引号流式
{
  const gW = buildAssistantGrounding({ store, pid: 'p', object: { kind: 'project' }, rawContext: { sources: [], writing: false, webSearch: true } })
  await executeGroundingTool(gW, { name: 'web_search', arguments: { query: '闵福德' } }, {
    searchWeb: async () => ({ results: [
      { title: 'A', url: 'https://example.com/a', snippet: 'A' },
      { title: 'B', url: 'https://example.com/b', snippet: 'B' },
      { title: 'C', url: 'https://example.com/c', snippet: 'C' },
    ] }),
  })
  const openB = await executeGroundingTool(gW, { name: 'open_webpage', arguments: { result_id: 'W2' } }, {
    fetchWebPage: async () => ({ url: 'https://example.com/b', title: 'B 页', text: '页面 B 原文。', chars: 9, truncated: false }),
  })
  const linkedB = formatGroundingAnswer('看 B [W2]，线索 [W3]。', gW)
  check('W 编号不冲突：打开搜索结果 W2 沿用 W2，不会重号成 W1；未打开的 W3 线索不变成假链接',
    openB.text.includes('[W2]') && !openB.text.includes('[W1]') && gW.webRefs.length === 1 && gW.webRefs[0].ref === 'W2'
      && linkedB.includes('[B 页](https://example.com/b)') && !linkedB.includes('example.com/c') && !linkedB.includes('[W3]'), { openB, linkedB, refs: gW.webRefs })
}

{
  const multiSources = [
    { included: true, citeIndex: 1, excerpt: '霍克思偏好归化，强调读者接受。' },
    { included: true, citeIndex: 2, excerpt: '另一条摘录没有那句话。' },
  ]
  const vMulti = verifyAnswerAgainstSources('**依据素材**\n\n他说“偏好归化，强调读者接受”[R1][R2]。\n\n**我的建议**\n\n无\n\n**素材没提到**\n\n无', multiSources)
  check('引用核验：同句引多个来源时，引文只要能在其中任意一个被引来源逐字找到即通过',
    vMulti.ok === true && vMulti.quotes.length === 1 && vMulti.quotes[0].verified === true && vMulti.quotes[0].cites.includes(1) && vMulti.quotes[0].cites.includes(2), vMulti)

  const webRefs = [{ ref: 'W2', url: 'https://example.com/b', title: 'B 页', excerpt: '页面 B 原文：翻译是跨文化交流，2019 年提出。' }]
  const rawWeb = '**依据素材**\n\n页面 B 说“翻译是跨文化交流”，2019 年提出 [W2]。\n\n**我的建议**\n\n无\n\n**素材没提到**\n\n无'
  const formattedWeb = formatGroundingAnswer(rawWeb, { webRefs })
  const vRawWeb = verifyAnswerAgainstSources(rawWeb, [], { webRefs })
  const vLinkedWeb = verifyAnswerAgainstSources(formattedWeb, [], { webRefs })
  check('引用核验：网页引用（[W#] 或转成 Markdown 链接后）用网页正文核对引文 / 年份，不再误报未核实',
    vRawWeb.ok === true && vLinkedWeb.ok === true && vLinkedWeb.quotes[0].verified === true && vLinkedWeb.numbers.every(n => n.verified), { vRawWeb, vLinkedWeb })
  const vBadWeb = verifyAnswerAgainstSources('**依据素材**\n\n页面 B 说“完全编造的引文内容”[W2]。\n\n**我的建议**\n\n无\n\n**素材没提到**\n\n无', [], { webRefs })
  check('引用核验：网页里找不到的引文仍会标未核实', vBadWeb.ok === false && vBadWeb.unverifiedQuotes.length === 1, vBadWeb)
  const planWeb = { mode: 'workspace', wsObject: { kind: 'project' }, sources: [], prompt: '', system: '' }
  const doneWeb = finalizeAssistantChatDone({}, 'p', planWeb, formattedWeb, { invalidCitations: [], retried: false, webRefs })
  check('工作区收尾：核验能拿到本轮已打开网页，不把合法网页引用写成「未在来源中核实」',
    doneWeb.verification && doneWeb.verification.ok === true && !/未在来源中核实/.test(doneWeb.displayText), doneWeb.verification)
}

{
  const gBudget = buildAssistantGrounding({
    store, pid: 'p', object: { kind: 'note', targetId: 'n1' },
    rawContext: {
      sources: ['n1', 'n3'], writing: false, webSearch: false,
      attachments: Array.from({ length: 6 }, (_, i) => ({ sourceType: 'note', sourceId: 'a' + i, title: '附加' + i, locator: '片段', excerpt: 'x'.repeat(2000) })),
    },
  })
  const last = gBudget.refs[gBudget.refs.length - 1]
  check('读取预算：本轮附加受 12,000 字总预算约束（最后一条按剩余额度截断）',
    gBudget.stats.readChars === 12000 && gBudget.refs.length === 8 && last.excerpt.length < 2000 && last.truncated === true,
    { readChars: gBudget.stats.readChars, refs: gBudget.refs.length, last: last.excerpt.length, truncated: last.truncated })
}

{
  const gDup = buildAssistantGrounding({ store, pid: 'p', object: { kind: 'note', targetId: 'n1' }, rawContext: { sources: ['n1'], writing: false, webSearch: false } })
  const beforeRefs = gDup.refs.length
  const beforeChars = gDup.stats.readChars
  const again = await executeGroundingTool(gDup, { name: 'read_source', arguments: { source: 'S1' } })
  check('读取去重：预读过的来源再次 read_source 复用原 [R#]，不新增引用 / 不重复占用字数预算',
    gDup.refs.length === beforeRefs && gDup.stats.readChars === beforeChars && again.citeIndex === 1 && /^\[R1\]/.test(again.text), { refs: gDup.refs.length, chars: gDup.stats.readChars, again })

  const gWrite = buildAssistantGrounding({ store, pid: 'p', object: { kind: 'full' }, rawContext: { sources: [], writing: true, webSearch: false } })
  const w1 = await executeGroundingTool(gWrite, { name: 'read_writing', arguments: { chapter_id: 'c2' } })
  const traceN = gWrite.trace.filter(e => e.kind === 'writing').length
  const charsN = gWrite.stats.writingReadChars
  const w2 = await executeGroundingTool(gWrite, { name: 'read_writing', arguments: { chapter_id: 'c2' } })
  check('写作读取去重：同一章重复 read_writing 返回缓存文本，不重复记录轨迹 / 不重复计入字数预算',
    w2.text === w1.text && gWrite.trace.filter(e => e.kind === 'writing').length === traceN && gWrite.stats.writingReadChars === charsN, { traceN, charsN })
}

{
  const gM = buildAssistantGrounding({ store, pid: 'p', object: { kind: 'note', targetId: 'n1' }, rawContext: { sources: ['n1'], writing: false, webSearch: false } })
  const planM = { mode: 'workspace', provider: 'p', model: 'm', system: buildGroundingSystemPrompt(gM), prompt: buildGroundingInitialPrompt(gM, { project: {}, question: '问', history: [] }), wsObject: { kind: 'note', targetId: 'n1' }, grounding: gM, sources: [] }
  const eventsM = []
  const promptsM = []
  let stepsM = 0
  const streamM = async (ctx, { prompt, onDelta }) => {
    promptsM.push(prompt)
    stepsM++
    if (stepsM === 1) {
      const bad = '```wd-tool\n{"calls":[{"name":"read_source",'
      onDelta(bad)
      return bad
    }
    const ans = '**依据素材**\n\n直接回答。\n\n**我的建议**\n\n无\n\n**素材没提到**\n\n无'
    onDelta(ans)
    return ans
  }
  await runGroundingRoute({ ctx: {}, streamText: streamM, sse: { send: e => eventsM.push(e), signal: null }, plan: planM, store, id: 'p' })
  const deltasM = eventsM.filter(e => e.type === 'delta').map(e => e.text).join('')
  const doneM = eventsM.find(e => e.type === 'done')
  check('非法 wd-tool JSON 不泄露为正文：提示模型纠正格式并重试，用户只看到最终回答',
    stepsM === 2 && promptsM[1].includes('工具调用格式错误') && !deltasM.includes('wd-tool') && !deltasM.includes('"calls"') && doneM && doneM.displayText.includes('直接回答'), { stepsM, deltasM, doneM })
}

{
  const gB = buildAssistantGrounding({ store, pid: 'p', object: { kind: 'note', targetId: 'n1' }, rawContext: { sources: ['n1'], writing: false, webSearch: false } })
  const planB = { mode: 'workspace', provider: 'p', model: 'm', system: buildGroundingSystemPrompt(gB), prompt: buildGroundingInitialPrompt(gB, { project: {}, question: '问', history: [] }), wsObject: { kind: 'note', targetId: 'n1' }, grounding: gB, sources: [] }
  const eventsB = []
  const streamB = async (ctx, { onDelta }) => {
    onDelta('`')
    onDelta('单反引号开头`')
    return '`单反引号开头`'
  }
  await runGroundingRoute({ ctx: {}, streamText: streamB, sse: { send: e => eventsB.push(e), signal: null }, plan: planB, store, id: 'p' })
  const deltasB = eventsB.filter(e => e.type === 'delta').map(e => e.text).join('')
  const doneB = eventsB.find(e => e.type === 'done')
  check('流式边界：回答以单个反引号开头时，确认不是代码块后立即补发已暂存前缀',
    deltasB.includes('`单反引号开头`') && doneB && doneB.displayText.includes('`单反引号开头`'), { deltasB, doneB })
}

console.log(`\nassistant grounding ok（${passed} 项）`)
