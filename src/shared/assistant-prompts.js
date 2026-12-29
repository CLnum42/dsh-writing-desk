/* AI 助手固定中文模型输入与持久化默认文案：不随界面语言翻译（服务端校验 / 模型提示词 / 笔记与会话数据格式）。 */

/** 新建助手会话的持久化默认标题（写入 ai-workspace 会话 title）。 */
export const ASSISTANT_DEFAULT_SESSION_TITLE = '新对话'

/** 手动新增项目约定时缺省的来源标签（持久化字段 source.label）。 */
export const ASSISTANT_MEMORY_DEFAULT_SOURCE_LABEL = '作者手动确认'

/** 助手问答另存为笔记时的固定标签与来源 kind 标签（持久化 tags）。 */
export const AI_CHAT_NOTE_TAG = 'AI 对话'

/** AI 审读问题转修订建议时缺省的模型改写指令。 */
export const AI_ISSUE_REWRITE_FALLBACK_INSTRUCTION = '请在不改变原意的前提下改写这一句'

/** 证据表新建行的默认关系值（持久化 payload.rows[].relation）。 */
export const AI_EVIDENCE_DEFAULT_RELATION = '待作者判断'

/** 证据表持久化列定义（写入成果 payload.columns，保持固定格式）。 */
export function buildAssistantEvidenceTableColumns() {
  return [
    { key: 'claim', label: '观点 / 问题' }, { key: 'material', label: '材料摘录' },
    { key: 'source', label: '来源' }, { key: 'locator', label: '位置' }, { key: 'relation', label: '关系' },
  ]
}

/** 旧 AI 对话里「建议改法」一键转选区修订的模型指令（原文逐字保留）。 */
export function buildAssistantChatRevisionInstruction(s) {
  const it = s || {}
  return `按以下改法重写这个选段（来自 AI 对话里的建议）：\n改法：${it.revised}\n理由：${it.reason || '保持原意与引用标记不变，让表达更准确、顺畅'}\n除改法涉及之处，尽量保持原意、事实与原引用标记不变。`
}

/** 审稿回应成果持久化标题。 */
export function buildAssistantResponsePlanArtifactTitle(text) {
  return `审稿回应 · ${String(text || '').slice(0, 22)}`
}

/** 外部网页检索成果持久化标题。 */
export function buildAssistantWebSearchArtifactTitle(query) {
  return `外部检索 · ${String(query || '').slice(0, 28)}`
}

/** 审读问题改写提案持久化标题。 */
export function buildAssistantRevisionArtifactTitle(quote) {
  return `改写提案 · ${String(quote || '').slice(0, 16)}`
}

/** 规划写入提案持久化标题（章节无标题时沿用原「章节」回退）。 */
export function buildAssistantPlanWriteArtifactTitle(chapterTitle) {
  return `规划写入提案 · ${chapterTitle || '章节'}`
}

/** AI 规划章节提案持久化标题（与原客户端回退「未命名章节」/「章节」一致）。 */
export function buildAssistantSectionPlanArtifactTitle(chapterTitle, hasHit) {
  return `章节规划 · ${hasHit ? (chapterTitle || '未命名章节') : '章节'}`
}

/** 证据表持久化标题。 */
export function buildAssistantEvidenceTableArtifactTitle(question) {
  return `证据表 · ${String(question || '').replace(/\s+/g, ' ').slice(0, 24)}`
}

/** 持久化笔记标题里的对象标签（固定中文，与界面语言无关）。 */
function assistantV2ObjectPersistLabel(object) {
  if (!object) return '未选择'
  const map = {
    chapter: '章节', subtree: '子树', chapters: '多节', selection: '选区',
    note: '笔记', 'note-group': '笔记组', full: '全稿', project: '整个项目',
  }
  const kind = map[object.kind] || '对象'
  if (object.kind === 'full' || object.kind === 'project') return kind
  let tail = ''
  if (object.kind === 'selection') tail = String(object.selection && object.selection.excerpt || '').replace(/\s+/g, ' ').slice(0, 24)
  else if (object.kind === 'chapters' || object.kind === 'note-group') tail = `${(object.targetIds || []).length} 项`
  else tail = String(object.title || object.targetId || '').replace(/\s+/g, ' ').slice(0, 34)
  return tail ? `${kind} · ${tail}` : kind
}

/** 工作区单条回答另存为笔记的持久化标题（≤80 字，格式与原版一致）。 */
export function buildAssistantAnswerNoteTitle(object, stamp) {
  return `助手回答 · ${assistantV2ObjectPersistLabel(object)} · ${stamp}`.slice(0, 80)
}

/** 问答写入笔记正文的固定格式（【问】/【答】）。 */
export function formatAssistantAnswerNoteContent(q, content) {
  return (q ? `【问】\n${q}\n\n` : '') + `【答】\n${content}`
}

/** 抽屉多轮问答导出笔记正文的固定格式。 */
export function formatAssistantDrawerNoteContent(picks) {
  return (picks || []).map(p => `【问】\n${String(p.q || '').trim()}\n\n【答】\n${String(p.a || '').trim()}`).join('\n\n---\n\n')
}

/** 抽屉导出笔记的持久化标题（scope 短标签按 mode 固定中文取值）。 */
export function buildAssistantDrawerNoteTitle(info, stamp) {
  const i = info || {}
  const shortMap = { chapter: '章节', notes: '笔记', library: '素材', outline: '大纲', body: '全稿' }
  const shortLabel = shortMap[i.mode] || String(i.shortLabel || '')
  const sub = i.chapterNode ? ' · ' + (i.chapterNode.title || '未命名章节') : (i.note ? ' · ' + (i.note.title || '未命名笔记') : '')
  return `AI 对话 · ${shortLabel}${sub} · ${stamp}`
}

/** 抽屉导出笔记 source.contextRefs（固定中文范围标签，数据标识不改值）。 */
export function buildAssistantDrawerNoteContextRefs(info, projectId) {
  const i = info || {}
  const contextRefs = []
  if (i.chapterId && (i.mode === 'chapter' || i.mode === 'outline')) contextRefs.push({ kind: 'chapter', id: i.chapterId, label: i.chapterNode ? (i.chapterNode.title || '') : '' })
  if (i.note) contextRefs.push({ kind: 'note', id: i.note.id, label: i.note.title || '' })
  if (i.mode === 'body' && projectId) contextRefs.push({ kind: 'project', id: projectId, label: '全稿' })
  return contextRefs
}

/** 合成会话对象持久化与模型上下文用的固定中文文本（与界面语言无关）。 */
export function assistantFixedObjectText(kind) {
  if (kind === 'full') return { title: '全稿', pathAtTime: '全稿' }
  if (kind === 'project') return { title: '整个项目', pathAtTime: '项目' }
  if (kind === 'note') return { title: '未命名笔记', pathAtTime: '素材' }
  return { title: '未命名章节', pathAtTime: '章节' }
}

/** 判断对象 title 是否为「无标题」固定占位（供界面改用本地化未命名标签）。 */
export function isAssistantUntitledObjectTitle(title) {
  const t = String(title || '').trim()
  return !t || t === '未命名笔记' || t === '未命名章节'
}

/** 选区对象的持久化 title（固定中文）。 */
export function buildAssistantSelectionObjectTitle(chapterTitle) {
  return `选区 · ${chapterTitle}`
}

/** 审读报告成果持久化标题（固定中文）。 */
export function buildAssistantReviewReportArtifactTitle(kind, hasHit, chapterTitle, stamp) {
  if (kind === 'section') return `本节检查 · ${hasHit ? (chapterTitle || '未命名章节') : '章节'}`
  if (kind === 'outline') return `大纲检查 · ${stamp}`
  return `全稿审读 · ${stamp}`
}

/** AI 抽屉快捷任务的预填提示词（固定中文模型输入，按钮标签另走 aichat.* 词条）。 */
export const AI_CHAT_QUICK_PROMPTS = {
  noteSummary: '请总结这条笔记的核心观点，并列出可用于论文写作的要点。',
  noteSectionFit: '请根据项目大纲，判断这条笔记最适合挂到哪一节，并说明理由。',
  organizePoints: '请梳理我笔记里反复出现的核心观点，并标出对应笔记编号。',
  unlinkedLeads: '我的笔记里有哪些材料还没被大纲用上？请给我具体的挂接建议。',
  outlinePlanGaps: '请检查当前章节规划还有哪些论证缺口或需要补充的子节。',
  outlineSectionPlan: '请基于大纲与已挂接的笔记，为当前章节给出分点规划建议。',
  outlineMaterials: '请检查当前大纲与材料：哪些章节缺材料、哪些笔记可能挂错、相邻章节是否重复？',
  chapterNotesSummary: '总结我关于这一章的笔记与批注',
  recurringViewpoints: '我的笔记里有哪些反复出现的观点？',
  pageCitations: '有哪些批注提到了具体页码或引文？',
  sectionWeakest: '这一节论证最薄弱的地方在哪？请给出具体改法。',
  sectionFlow: '请检查这一节与上一节、下一节的衔接是否顺畅，并给出修改建议。',
  manuscriptReview: '请通读全稿，从结构、论证衔接、重复表述、术语一致性四方面给出修改清单。',
  sectionBalance: '请检查各章节篇幅与大纲目标是否失衡，指出需要扩写或收缩的部分。',
}
