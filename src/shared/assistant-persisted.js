/* 助手周边持久化字段与协议字符串构造器（固定中文，不随界面语言翻译）。
 * 用途：写入会话 loc.label / 附件 locator、笔记标题/标签/正文、成果卡标题、版本快照 reason 的字符串。
 * 纯函数叶子模块：不依赖 window/document/process，仅供 src/client 闭包调用。 */

export const ASSISTANT_P2_DIGEST_LABELS = {
  keypoints: '提炼要点', group: '按主题归类', argument: '论点—证据—反例',
  duplicate: '找重复与矛盾', outline: '综述素材提纲',
}

const P2_CARD_KIND_PERSIST_LABELS = {
  chapter: '正文', plan: '规划', outline: '大纲', note: '笔记',
  annotation: '批注', ref: '文献', chat: '历史对话',
}

export const ASSISTANT_P2_NOTE_TAGS = ['AI 整理', '素材整理']
export const ASSISTANT_P2_REASON_REWRITE = '整节重写（按已确认结构）'
export const ASSISTANT_P2_REASON_CONTINUE = '续写（按已确认结构）'
export const ASSISTANT_LOC_PART_FALLBACK = '选段'
export const ASSISTANT_LOCATOR_EXCERPT_DEFAULT = '引用摘录'
export const ASSISTANT_LOCATOR_ATTACH_DEFAULT = '仅这一轮'
export const ASSISTANT_ENTRY_LOCATOR_REF = '文献摘要'
export const ASSISTANT_ENTRY_LOCATOR_MATERIAL = '素材详情'

export function buildAssistantP2DigestMarkdown(art) {
  const p = (art && art.payload) || {}
  const lines = []
  lines.push(`# ${(art && art.title) || '素材整理'}`)
  lines.push('')
  lines.push(`> AI 整理（${p.digestLabel || ASSISTANT_P2_DIGEST_LABELS.keypoints}）· 仅作线索与提纲要材料，不作为原始证据；核对原文后再引用。`)
  if (p.overview) { lines.push('', '## 总览', '', String(p.overview)) }
  for (const g of Array.isArray(p.groups) ? p.groups : []) {
    lines.push('', `## ${g.title || '分组'}`, '', String(g.summary || ''))
    if (Array.isArray(g.cards) && g.cards.length) lines.push('', `> 涉及卡片：${g.cards.join('、')}`)
  }
  lines.push('', '## 条目卡片', '')
  const byId = new Map((Array.isArray(p.cards) ? p.cards : []).map(c => [c.id, c]))
  for (const c of Array.isArray(p.cards) ? p.cards : []) {
    lines.push(`### ${c.title || c.sourceId || c.id}（${P2_CARD_KIND_PERSIST_LABELS[c.kind] || c.kind || '材料'}${c.truncated ? ' · 原文过长仅读前段' : ''}）`, '')
    for (const pt of Array.isArray(c.points) ? c.points : []) lines.push(`- ${pt}`)
    for (const q of Array.isArray(c.quotes) ? c.quotes : []) lines.push(`> 「${q}」`)
    if (c.note) lines.push(`- 备注：${c.note}`)
    lines.push('')
  }
  const used = new Set((Array.isArray(p.cards) ? p.cards : []).map(c => c.id))
  if (used.size && byId.size) lines.push('')
  return lines.join('\n').trim()
}

export function buildAssistantP2NoteTitle(digestLabel, createdAt) {
  return `整理笔记 · ${digestLabel || ASSISTANT_P2_DIGEST_LABELS.keypoints} · ${String(createdAt || '').slice(5, 10) || ''}`.slice(0, 80)
}

export function buildAssistantP2RelationTitle(question) {
  return `关联分析 · ${question}`
}

export function buildAssistantP2RelationBaseLabel(question) {
  return `关联分析 · ${question.slice(0, 40)}`
}

export function buildAssistantP2DigestArtifactTitle(label, cardCount) {
  return `素材整理 · ${label} · ${cardCount} 条`
}

export function buildAssistantP2DigestBaseLabel(count) {
  return `素材整理 · ${count} 项素材`
}

export function buildAssistantP2DraftTitle(title) {
  return `初稿 · ${title}`
}

export function buildAssistantP2StructureTitle(chapterTitle) {
  return `结构提案 · ${chapterTitle}`
}

export function buildAssistantRangeLocLabel(i) {
  return `选段 ${i}`
}

export function buildAssistantMsgLocLabel(from, to) {
  return `消息 ${from}–${to}`
}

export function buildAssistantCharsLocator(start, end) {
  return `字符 ${start}–${end}`
}

export const LIB_CHATS_NOTE_TAGS = ['AI 对话']
export const LIB_CHATS_GROUP_FIXED_TITLES = { chapter: '章节', full: '全稿', material: '素材', project: '项目' }

export function buildLibChatsSavedNoteContent(msgs) {
  return msgs.map(m => (m.role === 'user' ? '【问】' : '【答】') + '\n' + String(m.content || '')).join('\n\n')
}

export function buildLibChatsSavedNoteTitle(sessionTitle, stamp) {
  return `对话摘录 · ${String(sessionTitle || '新对话')} · ${stamp}`.slice(0, 80)
}
