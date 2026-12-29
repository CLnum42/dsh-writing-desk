/**
 * P2：防幻觉深核 / 素材整理（digest）/ 起草本节（draft）/ 工作稿写回 / 关系表摘录校验。
 * 1. 纯函数：verifyAnswerAgainstSources、validateRelationRows、digest 与 draft 的提示词 / 解析 / 分批；
 * 2. validateWorkDraft / applyValidatedRevision（续写与整节替换、基线过期）；
 * 3. HTTP 集成：/assistant/digest（SSE）、/assistant/draft（两步）、成果创建（material_digest / relation_map）、work_draft 应用与撤销。
 */
import http from 'node:http'
import fs from 'node:fs'
import * as plugin from '../index.js'
import { verifyAnswerAgainstSources, validateRelationRows } from '../src/assistant-verify.js'
import {
  DIGEST_MAX_ITEMS, DIGEST_BATCH_MAX_ITEMS, DIGEST_BATCH_MAX_CHARS, DIGEST_ITEM_MAX_CHARS, DIGEST_TYPES,
  normalizeDigestRequest, collectDigestItems, planDigestBatches, buildDigestBatchPrompt, parseDigestBatch,
  buildDigestSummaryPrompt, parseDigestSummary, buildDigestPayload,
} from '../src/assistant-digest.js'
import {
  DRAFT_LINKED_NOTE_CHARS, normalizeDraftRequest, collectDraftMaterials, buildStructurePrompt,
  parseStructureProposal, buildWorkDraftPrompt, parseWorkDraft,
} from '../src/assistant-draft.js'
import { validateWorkDraft, applyValidatedRevision } from '../src/assistant-writeback.js'
import { draftFingerprint } from '../src/outline.js'
import { finalizeAssistantChatDone } from '../src/assistant-chat.js'
import { normalizeRelationRequest, buildRelationPrompt, parseRelationRows } from '../src/assistant-relation.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : ''))
  passed++
  console.log('ok:', name)
}
let failed = 0
function tryCheck(name, fn) {
  try { fn() } catch (e) { failed++; console.error('FAIL:', e.message) }
}
function throwsWith(fn, part) {
  try { fn(); return false } catch (e) { return String((e && e.message) || e).includes(part) }
}

/* ── 1. 防幻觉深核（纯函数） ── */
{
  const sources = [
    { citeIndex: 1, included: true, excerpt: '霍克思在《红楼梦》英译中偏好归化，强调读者接受；2020 年的研究亦指出这一点（p.12）。' },
    { citeIndex: 2, included: true, excerpt: '闵福德更重视异化策略，保留文化专名。' },
  ]
  const good = '**依据素材**\n\n- 霍克思偏好归化 [R1]。\n\n**我的建议**\n\n可以补一句「这里只是建议里的引号」[R1]。'
  const g = verifyAnswerAgainstSources(good, sources)
  check('核验：引文与来源逐字一致 + 数字在来源里 → 无问题（我的建议段不当作事实）', g.ok === true && g.total === 0 && g.quotes.length === 0, g)
  const quoted = '**依据素材**\n\n- 霍克思「强调读者接受」[R1]。\n- 闵福德「更重视归化策略」[R2]。'
  const q = verifyAnswerAgainstSources(quoted, sources)
  check('核验：引号里的原文逐字找到算通过；改写过的引文标出（未核实）', q.quotes.length === 2 && q.quotes[0].verified === true && q.quotes[1].verified === false && q.unverifiedQuotes.length === 1 && q.note.includes('1 处引文'), q.quotes)
  const quotedPeriod = '**依据素材**\n\n- 「霍克思在《红楼梦》英译中偏好归化，强调读者接受；2020 年的研究亦指出这一点（p.12）。」[R1]'
  const qp = verifyAnswerAgainstSources(quotedPeriod, sources)
  check('核验：引文自带句号时不会被切句拆开（引文与其中的年份 / 页码仍能逐条核对通过）',
    qp.quotes.length === 1 && qp.quotes[0].verified === true && qp.numbers.length === 2 && qp.unverifiedNumbers.length === 0 && qp.ok === true, qp)
  const nums = '**依据素材**\n\n- 2020 年的研究指出这一点（p.12）[R1]。\n- 2019 年的数据（p.99）也支持 [R1]。'
  const n = verifyAnswerAgainstSources(nums, sources)
  check('核验：年份 / 页码在来源里通过，不在来源里的标出', n.numbers.length === 4 && n.numbers.filter(x => x.verified).length === 2 && n.unverifiedNumbers.length === 2 && n.note.includes('2 处数字'), n.numbers)
  const un = '**依据素材**\n\n- 研究表明归化更常见。\n- 《红楼梦》的英译有多个版本 [R1]。'
  const u = verifyAnswerAgainstSources(un, sources)
  check('核验：无来源编号的事实句（研究表明 / 书名）给出提示，带 [R#] 的不算', u.uncitedFacts.length === 1 && u.uncitedFacts[0].text.includes('研究表明') && u.note.includes('没标来源编号'), u.uncitedFacts)
  const empty = verifyAnswerAgainstSources('**依据素材**\n\n- 没有引文也没有数字 [R1]。', sources)
  check('核验：干净的归纳不误报', empty.ok === true && empty.total === 0)
  const plan = { mode: 'workspace', sources, prompt: 'p', system: 's' }
  const fin = finalizeAssistantChatDone({}, 'p1', plan, '**依据素材**\n\n- 闵福德「更重视归化策略」[R2]。', { invalidCitations: [], retried: false })
  check('核验接入完成事件：引文逐字不符时 displayText 追加「未在来源中核实」并带 verification',
    fin.verification && fin.verification.ok === false && fin.displayText.includes('未在来源中核实') && fin.displayText.includes('引文'), fin.displayText)

  const refs = [{ citeIndex: 1, sourceType: 'note', sourceId: 'n1', title: '霍克思翻译观', excerpt: '霍克思在《红楼梦》英译中偏好归化，强调读者接受。' }]
  const okRel = validateRelationRows([
    { a: '归化', b: '读者接受', relation: '互补', quote: '偏好归化，强调读者接受', refCite: 1 },
    { a: '归化', b: '异化', relation: '未找到直接依据', note: '' },
  ], refs)
  check('关系表校验：摘录是来源子串 → 通过并标 verified；「未找到直接依据」可无摘录', okRel.ok && okRel.rows.length === 2 && okRel.rows[0].verified === true && okRel.rows[1].unsupported === true && okRel.rows[1].verified === false, okRel)
  const badRel = validateRelationRows([{ a: 'A', b: 'B', relation: '一致', quote: '这句原文里没有', refCite: 1 }], refs)
  check('关系表校验：摘录不是来源子串 → 拒绝（逐字核对）', badRel.ok === false && badRel.errors[0].includes('逐字核对未通过'), badRel.errors)
  check('关系表校验：非「未找到直接依据」却没有摘录 → 拒绝', validateRelationRows([{ a: 'A', b: 'B', relation: '一致', refCite: 1 }], refs).ok === false)
  check('关系表校验：引用了不存在的编号 → 拒绝', validateRelationRows([{ a: 'A', b: 'B', relation: '一致', quote: '偏好归化', refCite: 9 }], refs).errors[0].includes('不存在的来源编号'))
  check('关系表校验：来源为空 / 行里缺少两方 / 关系值非法 → 拒绝',
    validateRelationRows([{ a: 'A', b: 'B', relation: '一致', quote: '偏好归化' }], []).ok === false
      && validateRelationRows([{ a: '', b: 'B', relation: '一致', quote: '偏好归化' }], refs).ok === false
      && validateRelationRows([{ a: 'A', b: 'B', relation: '随便', quote: '偏好归化' }], refs).ok === false)
}

/* ── 2. 素材整理（纯函数） ── */
{
  check('整理常量：≤80 项、每批 ≤12 项 / 12,000 字、单条 ≤6,000 字、5 种整理类型',
    DIGEST_MAX_ITEMS === 80 && DIGEST_BATCH_MAX_ITEMS === 12 && DIGEST_BATCH_MAX_CHARS === 12000 && DIGEST_ITEM_MAX_CHARS === 6000 && DIGEST_TYPES.length === 5)
  check('整理请求：类型非法 / 空 items / 超过 80 项 → 报错', throwsWith(() => normalizeDigestRequest({ type: 'x', items: [{ kind: 'note', id: 'n1' }] }), '整理类型只能')
    && throwsWith(() => normalizeDigestRequest({ type: 'keypoints', items: [] }), '先选择要整理的素材')
    && throwsWith(() => normalizeDigestRequest({ type: 'keypoints', items: Array.from({ length: 81 }, (_, i) => ({ kind: 'note', id: 'n' + i })) }), '最多整理 80 条'))
  const norm = normalizeDigestRequest({ type: 'group', items: [{ kind: 'note', id: 'n1' }, { kind: 'note', id: 'n1' }, { kind: 'bad', id: 'x' }] })
  check('整理请求：去重并忽略不支持的来源类型', norm.items.length === 1 && norm.duplicates === 1 && norm.type === 'group')

  const data = {
    chapters: [{ id: 'c1', title: '导论', draft: '导论正文'.repeat(50), plan: '导论规划', children: [] }],
    notes: [
      { id: 'n1', title: '霍克思翻译观', content: '霍克思偏好归化。' },
      { id: 'n2', title: '长笔记', content: '长'.repeat(7000) },
    ],
    refs: [],
  }
  const collected = collectDigestItems([{ kind: 'note', id: 'n1' }, { kind: 'chapter', id: 'c1' }, { kind: 'note', id: 'n2' }, { kind: 'note', id: 'missing' }], data)
  check('整理读取：章节正文 / 笔记按原文读出，超长截到 6,000 字并标 truncated，缺失的记入 skipped',
    collected.items.length === 3 && collected.items[0].title === '霍克思翻译观' && collected.items[1].kind === 'chapter' && collected.items[2].truncated === true && collected.items[2].chars === 6000 && collected.items[2].sourceChars === 7000 && collected.skipped.length === 1, collected.skipped)
  check('整理读取：空内容 / 不存在的条目不产生空卡片材料', collectDigestItems([{ kind: 'note', id: 'n1' }], { notes: [{ id: 'n1', title: '空', content: '   ' }] }).items.length === 0)

  const mk = (n, len) => ({ ref: n, kind: 'note', kindLabel: '笔记', id: 'n' + n, title: 'T' + n, text: '字'.repeat(len), chars: len, sourceChars: len, truncated: false })
  const batchesCount = planDigestBatches(Array.from({ length: 25 }, (_, i) => mk(i + 1, 100)))
  check('分批：25 条 → 3 批（12 + 12 + 1），每批 ≤12 项', batchesCount.length === 3 && batchesCount[0].items.length === 12 && batchesCount[1].items.length === 12 && batchesCount[2].items.length === 1)
  const bigItems = [mk(1, 6000), mk(2, 5000), mk(3, 1000), mk(4, 6000), mk(5, 6000)]
  const bigBatches = planDigestBatches(bigItems)
  check('分批：累计超过 12,000 字就另起一批（单条 ≤6,000 字不拆条）', bigBatches.every(b => b.chars <= DIGEST_BATCH_MAX_CHARS) && bigBatches.length === 2 && bigBatches[0].items.length === 3 && bigBatches[1].items.length === 2, bigBatches.map(b => [b.items.length, b.chars]))

  const bp = buildDigestBatchPrompt({ type: 'keypoints', instruction: '关注译者', batch: [mk(1, 20)] })
  check('整理提示词：要求逐字原句（不得改写）、只输出 JSON、带补充要求与原文块', bp.system.includes('逐字复制') && bp.system.includes('不能改写') && bp.prompt.includes('【S1】') && bp.prompt.includes('关注译者') && bp.prompt.includes('JSON'))
  const batch = [{ ref: 1, kind: 'note', kindLabel: '笔记', id: 'n1', title: '霍克思翻译观', text: '霍克思在《红楼梦》英译中偏好归化，强调读者接受。他重视可读性。', chars: 40, sourceChars: 40, truncated: false }]
  const parsed = parseDigestBatch('```json\n{"cards":[{"source":"S1","points":["偏好归化","重可读性"],"quotes":["偏好归化，强调读者接受","这是编造的引文"],"themes":["归化"],"note":"角色：论点"},{"source":"S9","points":["无效来源"]}]}\n```', batch, { cardPrefix: 'b1' })
  check('整理解析：合法原句保留、编造原句丢弃并计数、无效来源丢弃、卡片 id 带批次前缀',
    parsed.cards.length === 1 && parsed.cards[0].id === 'b1c1' && parsed.cards[0].quotes.length === 1 && parsed.cards[0].quotes[0] === '偏好归化，强调读者接受' && parsed.droppedQuotes === 1 && parsed.invalidSources === 1, parsed)
  check('整理解析：非 JSON 输出不崩（没有卡片，不假装成功）', parseDigestBatch('抱歉，我无法完成。', batch).cards.length === 0)

  const sp = buildDigestSummaryPrompt({ type: 'group', cards: parsed.cards })
  check('汇总提示词：只喂条目卡片（不再塞原文），要求只引用卡片里的原句', sp.prompt.includes('[b1c1]') && sp.prompt.includes('偏好归化') && sp.system.includes('不再引用卡片之外') && sp.system.includes('不能再改写'))
  const sum = parseDigestSummary('{"overview":"总览","groups":[{"title":"主题一","summary":"摘要一","cards":["b1c1","ghost"]}]}')
  check('汇总解析：保留分组与卡片 id；非 JSON 降级为 overview 文本', sum.overview === '总览' && sum.groups.length === 1 && sum.groups[0].cards.includes('b1c1') && parseDigestSummary('纯文本汇总').overview === '纯文本汇总')
  const payload = buildDigestPayload({ type: 'keypoints', instruction: 'i', cards: parsed.cards, summary: sum, batches: 2, calls: 3, model: 'm', skipped: ['note:x'], aborted: false })
  check('整理 payload：material_digest 形状（类型 / 卡片 / 分组 / 跳过 / 批次数）', payload.kind === 'material_digest' && payload.digestType === 'keypoints' && payload.cards.length === 1 && payload.groups.length === 1 && payload.batchCount === 2 && payload.skipped.length === 1)
}

/* ── 3. 起草本节（纯函数） ── */
{
  check('起草请求：stage 默认 structure，缺 chapterId 报错，mode 只认 append/replace',
    normalizeDraftRequest({ chapterId: 'c1' }).stage === 'structure' && normalizeDraftRequest({ chapterId: 'c1', stage: 'draft', mode: 'replace' }).mode === 'replace'
      && throwsWith(() => normalizeDraftRequest({}), '先选择要起草的章节'))
  const note = { id: 'n1', title: '霍克思翻译观', content: '霍克思偏好归化。' }
  const ch = {
    id: 'c1', title: '导论', requirement: '说明研究缺口', targetWords: 800, plan: '先提出问题', draft: '',
    planDoc: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: '先提出问题' }] },
      { type: 'paragraph', content: [{ type: 'note_ref', attrs: { noteId: 'n1', label: '霍克思翻译观' } }, { type: 'chat_ref', attrs: { chatId: 's1', label: '访谈' } }] },
    ] },
    children: [],
  }
  const data = { chapters: [ch], notes: [note], sessions: [{ id: 's1', title: '访谈', messages: [{ role: 'user', content: '归化怎么处理？' }, { role: 'assistant', content: '补简短说明。' }] }] }
  check('起草材料：章节不存在返回 null', collectDraftMaterials(null, data, 'nope') === null)
  const mats = collectDraftMaterials(null, data, 'c1')
  check('起草材料：读规划、链接的笔记 / 历史对话（精读、有上限）与写作要求',
    mats.chapterTitle === '导论' && mats.requirement === '说明研究缺口' && mats.targetWords === 800 && mats.linked.some(l => l.kind === 'note' && l.id === 'n1' && l.text.includes('归化')) && mats.linked.some(l => l.kind === 'chat' && l.id === 's1' && l.text.includes('作者：归化怎么处理')), mats.linked.map(l => l.kind + ':' + l.id))
  const longNote = { id: 'n2', title: '长笔记', content: '字'.repeat(DRAFT_LINKED_NOTE_CHARS + 100) }
  const mats2 = collectDraftMaterials(null, { chapters: [{ id: 'c2', title: 'T', planDoc: { type: 'doc', content: [{ type: 'note_ref', attrs: { noteId: 'n2' } }] }, children: [] }], notes: [longNote], sessions: [] }, 'c2')
  check('起草材料：链接笔记超过上限截断并标 truncated', mats2.linked[0].chars === DRAFT_LINKED_NOTE_CHARS && mats2.linked[0].truncated === true)
  const refs = [{ citeIndex: 1, title: '文献A', locator: '摘要', excerpt: '归化与读者接受。' }]
  const sp = buildStructurePrompt({ projectTitle: 'P', mats, refs, instruction: '先写背景' })
  check('结构提示词：带规划 / 链接材料 M# / 检索片段 R# / 缺材料规则 / 补充要求',
    sp.prompt.includes('【本节规划（作者原文）】') && sp.prompt.includes('【M1】') && sp.prompt.includes('[R1] 文献A') && sp.system.includes('missing:true') && sp.prompt.includes('先写背景'))
  const ps = parseStructureProposal('{"sections":[{"heading":"研究背景","points":["说明缺口"],"materials":["M1","R1","R9"],"missing":false},{"heading":"方法","points":["交代方法"],"missing":true,"missingNote":"缺方法材料"}],"notes":"先背景后方法"}', 1)
  check('结构解析：段落归一化、R# 超出检索条数被剔除、missing 与数量标出', ps.parsed && ps.sections.length === 2 && ps.sections[0].materials.length === 2 && !ps.sections[0].materials.includes('R9') && ps.sections[1].missing === true && ps.missingCount === 1 && ps.notes === '先背景后方法', ps)
  const bad = parseStructureProposal('我觉得这节可以先写背景，再写方法。', 1)
  check('结构解析：不是 JSON 时不假装结构化（needsReview、无段落、保留原文）', bad.parsed === false && bad.needsReview === true && bad.sections.length === 0 && bad.notes.includes('先写背景'))
  const wp = buildWorkDraftPrompt({ mats, refs, structure: { sections: ps.sections }, mode: 'append' })
  check('初稿提示词：带已确认结构、链接材料、检索片段、不照搬链接标签 / [R#] 与续写说明',
    wp.prompt.includes('【作者确认的结构】') && wp.prompt.includes('1. 研究背景：说明缺口') && wp.system.includes('不要照搬笔记链接标签') && wp.system.includes('不要出现 [R#]') && wp.prompt.includes('本章还没有正文'))
  const wd = parseWorkDraft('{"paragraphs":[{"text":"第一段正文。","evidence":["R1","M1","R9"]},{"text":"第二段正文。","evidence":[]}],"missing":[{"paragraph":2,"note":"缺材料"}],"notes":"初稿"}', 1)
  check('初稿解析：段落 / 依据编号（越界 R# 剔除）/ 缺材料提示；text 为段间空行拼接',
    wd.parsed && wd.paragraphs.length === 2 && wd.paragraphs[0].evidence.length === 2 && wd.text === '第一段正文。\n\n第二段正文。' && wd.missing.length === 1, wd)
  const wdPlain = parseWorkDraft('这是模型直接给的纯文本初稿。', 1)
  check('初稿解析：非 JSON 降级为纯文本初稿并标 needsReview', wdPlain.parsed === false && wdPlain.needsReview === true && wdPlain.text.includes('纯文本初稿') && wdPlain.paragraphs.length === 1)
}

/* ── 3b. 关联分析（提示词 / 解析 / 逐行核对） ── */
{
  check('关联请求：缺问题 → 400 中文错误；问题最多 2000 字', throwsWith(() => normalizeRelationRequest({}), '请先写下') && throwsWith(() => normalizeRelationRequest({ question: 'x'.repeat(2001) }), '2000 字'))
  const refs = [{ sourceType: 'note', sourceId: 'n1', title: '霍克思翻译观', locator: '全文', excerpt: '霍克思在《红楼梦》英译中偏好归化，强调读者接受。', included: true, citeIndex: 1 }]
  const bp = buildRelationPrompt({ question: '归化与读者接受的关系', refs, projectTitle: '测试项目' })
  check('关联提示词：带问题、[R#] 片段、JSON 格式与「未找到直接依据」规则、不编造要求',
    bp.prompt.includes('归化与读者接受的关系') && bp.prompt.includes('[R1] 霍克思翻译观') && bp.prompt.includes('强调读者接受') && bp.system.includes('未找到直接依据') && bp.system.includes('逐字') && bp.system.includes('JSON'))
  const raw = '```json\n{"rows":[{"a":"归化","b":"读者接受","relation":"互补","quote":"偏好归化，强调读者接受","refCite":1,"note":"策略服务读者"},{"a":"归化","b":"异化","relation":"冲突","quote":"霍克思主张异化","refCite":1},{"a":"归化","b":"文化负载词","relation":"未找到直接依据","quote":"","refCite":0}]}\n```'
  const pr = parseRelationRows(raw, refs)
  check('关联解析：逐字可查的行保留 verified；编造摘录的行丢弃并计数；无依据行保留为 unsupported',
    pr.parsed && pr.rows.length === 2 && pr.dropped === 1 && pr.rows[0].verified === true && pr.rows[0].refCite === 1 && pr.rows[1].unsupported === true && pr.droppedReasons.some(x => x.includes('原文')), pr)
  const notJson = parseRelationRows('我觉得归化和读者接受是互补的。', refs)
  check('关联解析：不是 JSON 时标 needsReview 且不给行（不假装有依据）', notJson.parsed === false && notJson.needsReview === true && notJson.rows.length === 0)
}

/* ── 4. 工作稿写回校验与应用（纯函数） ── */
{
  const chapters = [{ id: 'c1', title: '导论', draft: '已有正文一段。', children: [] }]
  const art = {
    type: 'work_draft',
    base: { fingerprint: draftFingerprint('已有正文一段。') },
    payload: { kind: 'work_draft', chapterId: 'c1', mode: 'append' },
    items: [{ id: 'wd_1', status: 'pending', after: '新写的初稿。' }],
  }
  const intent = validateWorkDraft(art, chapters, {})
  const next = applyValidatedRevision(chapters, intent)
  check('工作稿写回：续写模式把初稿追加在现有正文之后（不覆盖）', intent.kind === 'work_draft' && next[0].draft === '已有正文一段。\n\n新写的初稿。' && chapters[0].draft === '已有正文一段。')
  const rep = validateWorkDraft({ ...art, payload: { kind: 'work_draft', chapterId: 'c1', mode: 'replace' } }, chapters, {})
  check('工作稿写回：整节重写模式整段替换正文并可生成富文本 doc', applyValidatedRevision(chapters, rep)[0].draft === '新写的初稿。' && !!applyValidatedRevision(chapters, rep)[0].doc)
  check('工作稿写回：正文在生成后被改过（基线指纹不一致）→ 拒绝（过期）', throwsWith(() => validateWorkDraft(art, [{ id: 'c1', draft: '后来改过的正文。', children: [] }], {}), '已改变'))
  check('工作稿写回：空正文 / 已应用条目 / 非 work_draft 成果 → 拒绝',
    throwsWith(() => validateWorkDraft({ ...art, items: [{ id: 'wd_1', status: 'pending', after: '  ' }] }, chapters, {}), '初稿正文为空')
      && throwsWith(() => validateWorkDraft({ ...art, items: [{ id: 'wd_1', status: 'applied', after: 'x' }] }, chapters, {}), '已应用')
      && throwsWith(() => validateWorkDraft({ ...art, type: 'revision_proposal' }, chapters, {}), '工作稿成果'))
}

/* ── 5. HTTP 集成（mock 模型） ── */
const llmCalls = []
const fakeCtx = {
  llm: {
    listProviders: () => [{ id: 'mock', name: 'Mock' }],
    listModels: () => [{ id: 'mock-fast', name: 'Mock Fast' }],
    async *stream(options) {
      const sys = String(options && options.system || '')
      const prompt = String(options && options.messages && options.messages[0] && options.messages[0].content && options.messages[0].content[0] && options.messages[0].content[0].text || '')
      llmCalls.push({ system: sys, prompt, model: options && options.model })
      let text = '好的。'
      if (sys.includes('素材整理员') && prompt.includes('【条目卡片】')) {
        text = '{"overview":"两条材料都涉及翻译取舍。","groups":[{"title":"翻译策略","summary":"归化与导论。","cards":["b1c1","b1c2"]}]}'
      } else if (sys.includes('素材整理员')) {
        text = '```json\n{"cards":[{"source":"S1","title":"霍克思翻译观","points":["霍克思偏好归化"],"quotes":["霍克思在《红楼梦》英译中偏好归化","原文根本没有的编造引文"],"themes":["归化"],"note":"角色：论点"},{"source":"S2","title":"导论","points":["导论初稿第一段"],"quotes":["这是导论初稿的第一段"],"themes":["背景"],"note":""}]}\n```'
      } else if (sys.includes('结构编辑')) {
        text = '{"sections":[{"order":1,"heading":"研究背景","points":["说明研究缺口"],"materials":["M1","R1"],"citations":[],"missing":false},{"order":2,"heading":"方法","points":["交代方法"],"materials":[],"citations":[],"missing":true,"missingNote":"缺方法材料"}],"notes":"先背景后方法"}'
      } else if (sys.includes('关联分析员')) {
        text = '```json\n{"rows":[{"a":"归化","b":"读者接受","relation":"互补","quote":"偏好归化，强调读者接受","refCite":1,"note":"策略服务读者"},{"a":"归化","b":"异化","relation":"冲突","quote":"这是模型编造的摘录内容","refCite":1},{"a":"归化","b":"文化负载词","relation":"未找到直接依据","quote":"","refCite":0}]}\n```'
      } else if (sys.includes('起草员')) {
        text = '{"paragraphs":[{"text":"这是按结构写出的初稿第一段。","evidence":["R1","M1"]},{"text":"这是第二段。","evidence":[]}],"missing":[{"paragraph":2,"note":"缺方法材料"}],"notes":"初稿"}'
      }
      for (const ch of text.match(/[\s\S]{1,16}/g) || []) { await new Promise(r => setTimeout(r, 0)); yield { type: 'text-delta', text: ch } }
      yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
    },
  },
  effect(fn) { return fn() },
  inject(services, fn) { fn({ effect: f => f(), webServer: { register: r => { route = r; return () => {} } } }) },
}
let route = null
const dataDir = '/tmp/wd-assistant-p2-data'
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
  // 不绑定 Zotero：测试绝不能碰作者真实的 Zotero 文库（默认会建集合）
  const created = await J('POST', '/projects', { name: 'P2 测试', zotero: { mode: 'none' } })
  const pid = created.json.project.id
  const na = await J('POST', `/projects/${pid}/notes`, { title: '霍克思翻译观', content: '霍克思在《红楼梦》英译中偏好归化，强调读者接受。', tags: ['翻译'] })
  const noteA = na.json.note.id
  await J('PUT', `/projects/${pid}/outline`, { chapters: [
    { id: 'ch1', title: '导论', requirement: '说明研究缺口', draft: '这是导论初稿的第一段。', children: [],
      planDoc: { type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: '先提出研究缺口，再交代方法。' }] },
        { type: 'paragraph', content: [{ type: 'note_ref', attrs: { noteId: noteA, label: '霍克思翻译观' } }] },
      ] } },
  ] })
  const ses = await J('POST', `/projects/${pid}/assistant/sessions`, { title: 'P2 整理' })
  const sessionId = ses.json.session && ses.json.session.id || (ses.json.workspace && ses.json.workspace.sessions && ses.json.workspace.sessions[0] && ses.json.workspace.sessions[0].id)
  let ws = (await J('GET', `/projects/${pid}/assistant/workspace`)).json.workspace
  if (!sessionId) { failed++; console.error('FAIL: 无法拿到会话 id') }

  /* A. 素材整理 SSE */
  llmCalls.length = 0
  const dg = await SSE(`/projects/${pid}/assistant/digest`, { type: 'keypoints', items: [{ kind: 'note', id: noteA }, { kind: 'chapter', id: 'ch1' }], provider: 'mock', model: 'mock-fast' })
  const dStart = dg.events.find(e => e.type === 'start')
  const dBatch = dg.events.find(e => e.type === 'batch')
  const dDone = dg.events.find(e => e.type === 'done')
  check('digest SSE：先 start 再 batch 再 done；每批一次模型调用，汇总再调一次（共 2 次）',
    dg.status === 200 && !!dStart && dStart.totalItems === 2 && dStart.totalBatches === 1 && !!dBatch && dBatch.cards.length === 2 && !!dDone && llmCalls.length === 2, dg.events.map(e => e.type))
  check('digest SSE：done.payload 为 material_digest，编造引文被丢弃（每卡只留逐字原句），分组摘要来自卡片',
    dDone && dDone.payload.kind === 'material_digest' && dDone.payload.cards.length === 2 && dDone.payload.cards[0].quotes.length === 1 && dDone.payload.cards[0].quotes[0] === '霍克思在《红楼梦》英译中偏好归化' && dDone.payload.groups.length === 1 && dDone.payload.overview.includes('翻译取舍'), dDone && dDone.payload.cards[0])
  const dgBad = await J('POST', `/projects/${pid}/assistant/digest`, { type: 'keypoints', items: [], provider: 'mock', model: 'mock-fast' })
  check('digest 参数校验：空 items → 400 中文错误', dgBad.status === 400 && /先选择要整理|最多整理/.test(String(dgBad.json && dgBad.json.error || '')), dgBad)

  /* B. material_digest 成果保存 */
  const artDigest = await J('POST', `/projects/${pid}/assistant/artifacts`, { sessionId, type: 'material_digest', title: '素材整理 · 提炼要点 · 2 条', payload: dDone.payload, baseRevision: ws.revision })
  check('material_digest 成果：可保存（成果类型白名单已含）', artDigest.status === 200 && artDigest.json.artifact && artDigest.json.artifact.type === 'material_digest' && artDigest.json.artifact.payload.cards.length === 2, artDigest.json)
  ws = artDigest.json.workspace

  /* C. 起草本节：结构提案 */
  llmCalls.length = 0
  const st1 = await J('POST', `/projects/${pid}/assistant/draft`, { stage: 'structure', chapterId: 'ch1', provider: 'mock', model: 'mock-fast' })
  check('draft 结构提案：读规划与链接笔记（提示词含笔记原文），返回段落 / 缺材料数与正文基线指纹',
    st1.status === 200 && st1.json.sections && st1.json.sections.length === 2 && st1.json.missingCount === 1 && st1.json.linkedCount === 1 && typeof st1.json.baseFingerprint === 'string' && st1.json.baseFingerprint.length > 0 && llmCalls.length === 1 && llmCalls[0].prompt.includes('【M1】') && llmCalls[0].prompt.includes('霍克思在《红楼梦》英译中偏好归化'), st1.json)
  const artStruct = await J('POST', `/projects/${pid}/assistant/artifacts`, { sessionId, type: 'structure_proposal', title: '结构提案 · 导论', payload: { kind: 'chapter_structure', chapterId: 'ch1', chapterTitle: '导论', sections: st1.json.sections, notes: st1.json.notes, missingCount: st1.json.missingCount, refs: st1.json.refs, linkedCount: st1.json.linkedCount }, refs: st1.json.refs, base: { label: '结构提案 · 导论', fingerprint: st1.json.baseFingerprint, chapterId: 'ch1' }, baseRevision: ws.revision })
  check('structure_proposal 成果：可保存且不改正文', artStruct.status === 200 && artStruct.json.artifact.type === 'structure_proposal' && artStruct.json.artifact.payload.kind === 'chapter_structure')
  ws = (await J('GET', `/projects/${pid}/assistant/workspace`)).json.workspace

  /* D. 起草本节：初稿（没有结构 → 400；有结构 → 200） */
  const noStruct = await J('POST', `/projects/${pid}/assistant/draft`, { stage: 'draft', chapterId: 'ch1', provider: 'mock', model: 'mock-fast' })
  check('draft 初稿：没带已确认结构 → 400（不能跳过结构提案）', noStruct.status === 400 && /结构提案/.test(String(noStruct.json && noStruct.json.error || '')), noStruct)
  llmCalls.length = 0
  const st2 = await J('POST', `/projects/${pid}/assistant/draft`, { stage: 'draft', chapterId: 'ch1', mode: 'append', structure: { sections: st1.json.sections }, provider: 'mock', model: 'mock-fast' })
  check('draft 初稿：以确认结构生成正文（含已确认结构、链接材料），返回 text / paragraphs / 基线指纹',
    st2.status === 200 && st2.json.text.includes('这是按结构写出的初稿第一段。') && st2.json.paragraphs.length === 2 && typeof st2.json.baseFingerprint === 'string' && llmCalls.length === 1 && llmCalls[0].prompt.includes('【作者确认的结构】'), st2.json)
  const artDraft = await J('POST', `/projects/${pid}/assistant/artifacts`, {
    sessionId, type: 'work_draft', title: '初稿 · 导论',
    payload: { kind: 'work_draft', chapterId: 'ch1', chapterTitle: '导论', mode: 'append', text: st2.json.text, paragraphs: st2.json.paragraphs, missing: st2.json.missing, refs: st2.json.refs, generatedAt: new Date().toISOString() },
    refs: st2.json.refs, base: { label: '初稿 · 导论', fingerprint: st2.json.baseFingerprint, chapterId: 'ch1' },
    items: [{ id: 'wd_1', status: 'pending', after: st2.json.text, target: { documentType: 'chapterDraft', documentId: 'ch1', mode: 'work_draft' } }],
    baseRevision: ws.revision,
  })
  check('work_draft 成果：保存整节初稿（条目 after 可超过 12,000 字上限到 60,000 字口径）', artDraft.status === 200 && artDraft.json.artifact.type === 'work_draft' && artDraft.json.artifact.items.length === 1 && artDraft.json.artifact.items[0].after.includes('初稿第一段'), artDraft.json)
  const aid = artDraft.json.artifact.id
  const ap = await J('POST', `/projects/${pid}/assistant/artifacts/${aid}/apply`, { requestId: 'p2-apply-1', itemIds: ['wd_1'], baseRevision: artDraft.json.workspace.revision })
  const oAfter = await J('GET', `/projects/${pid}/outline`)
  check('work_draft 应用：续写到章节正文末尾（原正文保留），创建 before-generate 快照',
    ap.status === 200 && ap.json.appliedItemIds.includes('wd_1') && oAfter.json.chapters[0].draft.includes('这是导论初稿的第一段。') && oAfter.json.chapters[0].draft.includes('这是按结构写出的初稿第一段。') && oAfter.json.chapters[0].draft.indexOf('导论初稿') < oAfter.json.chapters[0].draft.indexOf('初稿第一段') && ap.json.versionId && ap.json.versionId.length > 0, ap.json)
  const vers = await J('GET', `/projects/${pid}/versions`)
  const snap = (vers.json && Array.isArray(vers.json.versions) ? vers.json.versions : []).find(v => v.id === ap.json.versionId)
  check('work_draft 应用：自动快照 reason=before-generate', !!snap && snap.reason === 'before-generate', snap && snap.reason)
  const un = await J('POST', `/projects/${pid}/assistant/artifacts/${aid}/undo`, { requestId: 'p2-undo-1', baseRevision: ap.json.workspace.revision })
  const oUndo = await J('GET', `/projects/${pid}/outline`)
  check('work_draft 撤销：恢复到应用前正文（只剩原正文）', un.status === 200 && !oUndo.json.chapters[0].draft.includes('初稿第一段') && oUndo.json.chapters[0].draft === '这是导论初稿的第一段。', { status: un.status, json: un.json })
  ws = (await J('GET', `/projects/${pid}/assistant/workspace`)).json.workspace

  /* E0. 关联分析接口（检索 → 模型 → 逐行核对） */
  llmCalls.length = 0
  const relNone = await J('POST', `/projects/${pid}/assistant/relation`, { question: 'zzzzqqqq 不存在的词', provider: 'mock', model: 'mock-fast' })
  check('关联分析：范围内没有命中时不调用模型，提示未检索到素材', relNone.status === 200 && relNone.json.refs.length === 0 && relNone.json.rows.length === 0 && llmCalls.length === 0 && String(relNone.json.note).includes('未调用模型'), relNone.json)
  const relGen = await J('POST', `/projects/${pid}/assistant/relation`, { question: '归化与读者接受有什么关系', scope: { v: 1, bounded: true, items: [{ kind: 'note', id: noteA, role: 'read' }] }, provider: 'mock', model: 'mock-fast' })
  check('关联分析：调到模型并返回可核对的关系行；编造摘录被丢弃并计数，refs 带 citeIndex',
    relGen.status === 200 && relGen.json.rows.length === 2 && relGen.json.dropped === 1 && relGen.json.rows[0].verified === true && relGen.json.rows[1].unsupported === true && relGen.json.refs.length >= 1 && relGen.json.refs.some(r => r.citeIndex >= 1) && llmCalls.length === 1 && llmCalls[0].system.includes('关联分析员'), relGen.json)
  const relGenBad = await J('POST', `/projects/${pid}/assistant/relation`, { question: '' })
  check('关联分析：缺少问题 → 400', relGenBad.status === 400 && /请先写下/.test(String(relGenBad.json && relGenBad.json.error || '')), relGenBad.json)

  /* E. 关系表摘录校验 */
  const relRefs = [{ sourceType: 'note', sourceId: noteA, title: '霍克思翻译观', locator: '全文', excerpt: '霍克思在《红楼梦》英译中偏好归化，强调读者接受。', included: true, citeIndex: 1, chars: 26 }]
  const relBad = await J('POST', `/projects/${pid}/assistant/artifacts`, { sessionId, type: 'relation_map', title: '关联分析 · 试', payload: { kind: 'relation', rows: [{ a: '归化', b: '读者接受', relation: '互补', quote: '编造的摘录', refCite: 1 }] }, refs: relRefs, baseRevision: ws.revision })
  check('relation_map：摘录不是来源原文子串 → 400 ASSISTANT_EXCERPT_INVALID', relBad.status === 400 && relBad.json && (relBad.json.code === 'ASSISTANT_EXCERPT_INVALID' || /摘录/.test(String(relBad.json.error || ''))), relBad.json)
  const relOk = await J('POST', `/projects/${pid}/assistant/artifacts`, { sessionId, type: 'relation_map', title: '关联分析 · 试', payload: { kind: 'relation', rows: [{ a: '归化', b: '读者接受', relation: '互补', quote: '偏好归化，强调读者接受', refCite: 1 }, { a: '归化', b: '异化', relation: '未找到直接依据', note: '' }] }, refs: relRefs, baseRevision: ws.revision })
  check('relation_map：合法摘录通过并标 verified；「未找到直接依据」行标 unsupported',
    relOk.status === 200 && relOk.json.artifact.payload.rows[0].verified === true && relOk.json.artifact.payload.rows[1].unsupported === true && !!relOk.json.artifact.payload.verifiedAt, relOk.json)
  const wsReload = (await J('GET', `/projects/${pid}/assistant/workspace`)).json.workspace
  const relReload = (wsReload.artifacts || []).find(a => a.type === 'relation_map' && a.title === '关联分析 · 试')
  const relResp = (relOk.json.workspace.artifacts || []).find(a => a.id === relOk.json.artifact.id)
  check('relation_map：核验后的 verified / unsupported / verifiedAt 同步进工作区并真正落盘（重新读取仍在）',
    !!relReload && relReload.payload.rows[0].verified === true && relReload.payload.rows[1].unsupported === true && !!relReload.payload.verifiedAt
      && !!relResp && relResp.payload.rows[0].verified === true && relResp.payload.rows[1].unsupported === true, { relReload: relReload && relReload.payload, relResp: relResp && relResp.payload })
} catch (e) {
  failed++
  console.error('FAIL (http):', e && e.stack || e)
} finally {
  await new Promise(r => server.close(r))
}
if (failed) { console.error(`\nassistant p2 FAILED ${failed} 项`); process.exit(1) }
console.log(`\nassistant p2 ok（${passed} 项）`)