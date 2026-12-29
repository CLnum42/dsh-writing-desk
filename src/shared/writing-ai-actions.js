/* AI 写作动作 registry：只放纯元数据与查询函数，服务端与客户端共用；不含提示词文本，不碰 Node / DOM。 */

const ACTIONS = {
  /* ── 笔记 ── */
  'note.organize_paragraphs': { label: '整理成段落', target: 'note', group: 'organize', scope: 'document', applyModes: ['replace', 'append', 'new_note'], defaultApplyMode: 'replace', outputKind: 'text', instruction: '把零散的口述稿或要点整理成连贯段落：保留事实、专名、数字与术语，不补充原文没有的信息。' },
  'note.organize_outline': { label: '整理成提纲', target: 'note', group: 'organize', scope: 'document', applyModes: ['replace', 'append', 'new_note'], defaultApplyMode: 'replace', outputKind: 'markdown', instruction: '把原文整理为层级清楚的 Markdown 提纲，保留原有事实与限定条件，不扩写成正文。' },
  'note.polish': { label: '润色', target: 'note', group: 'revise', scope: 'document', applyModes: ['replace', 'append', 'new_note'], defaultApplyMode: 'replace', outputKind: 'markdown', instruction: '只改表达、不改原意：使文字更通顺学术，删去口语、空泛和重复措辞，保留原有引用与结构标记。' },
  'note.academic': { label: '学术化', target: 'note', group: 'revise', scope: 'document', applyModes: ['replace', 'append', 'new_note'], defaultApplyMode: 'replace', outputKind: 'markdown', instruction: '在不改变原意和事实的前提下，使表达更符合学术书面语，去口语化、空泛和重复。' },
  'note.concise': { label: '精简', target: 'note', group: 'revise', scope: 'document', applyModes: ['replace', 'append', 'new_note'], defaultApplyMode: 'replace', outputKind: 'markdown', instruction: '在不改变原意、事实和引用标记的前提下压缩冗余表达，使文字更简洁（约减少 20%–30% 字数），不做无依据删减。' },
  'note.expand': { label: '扩写', target: 'note', group: 'revise', scope: 'document', applyModes: ['replace', 'append', 'new_note'], defaultApplyMode: 'replace', outputKind: 'markdown', instruction: '在不编造事实或文献的前提下，补充必要的解释、限定或过渡，使内容更充分；避免注水。' },
  'note.draft_from_points': { label: '从要点成文', target: 'note', group: 'draft', scope: 'document', applyModes: ['replace', 'append', 'new_note'], defaultApplyMode: 'replace', outputKind: 'markdown', instruction: '把零散要点或口述短句写成连贯、有层次的段落，不编造未提及的事实。' },
  'note.custom': { label: '按我的要求写…', target: 'note', group: 'custom', scope: 'document', applyModes: ['replace', 'append', 'new_note'], defaultApplyMode: 'replace', outputKind: 'markdown', custom: true },
  /* ── 规划 ── */
  'plan.compose_from_notes': { label: '根据笔记写规划', target: 'plan', group: 'draft', scope: 'document', applyModes: ['replace', 'append'], defaultApplyMode: 'replace', outputKind: 'markdown', needsNotes: true, instruction: '根据本章挂接的笔记与文献，为本节写一份写作规划（重点、论证路径、材料安排）；只写规划，不写正文。' },
  'plan.add_subsection': { label: '补写规划', target: 'plan', group: 'draft', scope: 'document', applyModes: ['append'], defaultApplyMode: 'append', outputKind: 'markdown', instruction: '在现有规划基础上补充遗漏的子目标或材料安排；保持规划口吻，不扩写成正文。' },
  'plan.organize_outline': { label: '整理成提纲', target: 'plan', group: 'organize', scope: 'document', applyModes: ['replace', 'append'], defaultApplyMode: 'replace', outputKind: 'markdown', instruction: '把口述式规划整理成分层清楚的提纲；保留原有意图与限定，不把正文写进规划。' },
  'plan.polish': { label: '润色规划', target: 'plan', group: 'revise', scope: 'document', applyModes: ['replace', 'append'], defaultApplyMode: 'replace', outputKind: 'markdown', instruction: '只改表达，使规划更清楚、更可执行；保持规划口吻，不扩写成正文。' },
  'plan.concise': { label: '精简规划', target: 'plan', group: 'revise', scope: 'document', applyModes: ['replace', 'append'], defaultApplyMode: 'replace', outputKind: 'markdown', instruction: '压缩规划中的重复表述，保留关键目标、材料安排与限定，不丢失意图。' },
  'plan.custom': { label: '按我的要求写…', target: 'plan', group: 'custom', scope: 'document', applyModes: ['replace', 'append'], defaultApplyMode: 'replace', outputKind: 'markdown', custom: true },
  /* ── 章节 ── */
  'chapter.draft_from_plan': { label: '按规划起草', target: 'chapter', group: 'draft', scope: 'document', applyModes: ['replace', 'append', 'new_chapter'], defaultApplyMode: 'replace', outputKind: 'markdown', instruction: '' },
  'chapter.continue': { label: '续写', target: 'chapter', group: 'draft', scope: 'document', applyModes: ['append', 'new_chapter'], defaultApplyMode: 'append', outputKind: 'markdown', instruction: '从本节正文结尾接着写，衔接自然，不重复已经写过的内容。' },
  'chapter.rewrite': { label: '重写本节', target: 'chapter', group: 'draft', scope: 'document', applyModes: ['replace', 'append', 'new_chapter'], defaultApplyMode: 'replace', outputKind: 'markdown', instruction: '按本章规划、写作要求与材料重新写这一节，保留既定意图与引用规范。' },
  'chapter.polish': { label: '润色本节', target: 'chapter', group: 'revise', scope: 'document', applyModes: ['replace', 'append', 'new_chapter'], defaultApplyMode: 'replace', outputKind: 'markdown', instruction: '只改表达、不改原意和事实，使本节更学术通顺；保留引用与结构标记。' },
  'chapter.custom': { label: '按我的要求写…', target: 'chapter', group: 'custom', scope: 'document', applyModes: ['replace', 'append', 'new_chapter'], defaultApplyMode: 'replace', outputKind: 'markdown', custom: true },
  /* ── 选区（笔记 / 规划 / 章节 / 全稿） ── */
  'selection.polish': { label: '润色', target: 'selection', group: 'revise', scope: 'selection', applyModes: ['replace_selection', 'insert_after_selection'], defaultApplyMode: 'replace_selection', outputKind: 'text', instruction: '只改表达、不改原意和事实，使选段更通顺学术；保留引用标记与术语。' },
  'selection.academic': { label: '更学术', target: 'selection', group: 'revise', scope: 'selection', applyModes: ['replace_selection', 'insert_after_selection'], defaultApplyMode: 'replace_selection', outputKind: 'text', instruction: '在不改变原意、事实和引用标记的前提下，使表达更符合学术书面语，删去口语化、空泛和重复的措辞。' },
  'selection.concise': { label: '压缩', target: 'selection', group: 'revise', scope: 'selection', applyModes: ['replace_selection', 'insert_after_selection'], defaultApplyMode: 'replace_selection', outputKind: 'text', instruction: '在不改变原意、事实和引用标记的前提下，压缩冗余表达，使文字更简洁（约减少 20%–30% 字数）。' },
  'selection.expand': { label: '扩写', target: 'selection', group: 'revise', scope: 'selection', applyModes: ['replace_selection', 'insert_after_selection'], defaultApplyMode: 'replace_selection', outputKind: 'text', instruction: '在不改变原意、不编造事实或文献的前提下，补充必要的解释、限定或过渡，使论证更充分（适度扩写，避免注水）。' },
  'selection.argue': { label: '加强论证', target: 'selection', group: 'revise', scope: 'selection', applyModes: ['replace_selection', 'insert_after_selection'], defaultApplyMode: 'replace_selection', outputKind: 'text', instruction: '在不改变原意、事实和引用标记的前提下，加强论证：明确论断与理由 / 证据之间的关系，补足必要的推理衔接，不编造材料。' },
  'selection.flow': { label: '改善衔接', target: 'selection', group: 'revise', scope: 'selection', applyModes: ['replace_selection', 'insert_after_selection'], defaultApplyMode: 'replace_selection', outputKind: 'text', instruction: '在不改变原意、事实和引用标记的前提下，改善句子与段落之间的衔接，去除重复和生硬过渡。' },
  'selection.organize_paragraphs': { label: '整理成段落', target: 'selection', group: 'organize', scope: 'selection', applyModes: ['replace_selection', 'insert_after_selection'], defaultApplyMode: 'replace_selection', outputKind: 'text', instruction: '把选中的口述或碎片文字整理为层次清楚的段落；保留事实、专名、数字与术语，不补未说内容。' },
  'selection.organize_outline': { label: '整理成提纲', target: 'selection', group: 'organize', scope: 'selection', applyModes: ['replace_selection', 'insert_after_selection'], defaultApplyMode: 'replace_selection', outputKind: 'text', instruction: '把选中的内容整理为分层 Markdown 提纲，保留原意与限定，不扩写成正文。' },
  'selection.custom': { label: '按要求修订…', target: 'selection', group: 'custom', scope: 'selection', applyModes: ['replace_selection', 'insert_after_selection'], defaultApplyMode: 'replace_selection', outputKind: 'text', custom: true },
}

export const WRITING_AI_MAX_CHARS = 12000
export const WRITING_AI_SELECTION_MAX_CHARS = 6000
export const WRITING_AI_PLAN_MAX_CHARS = 8000
export const WRITING_AI_REQUIREMENT_MAX = 1000

export function writingAiAction(id) {
  return id && Object.prototype.hasOwnProperty.call(ACTIONS, id) ? ACTIONS[id] : null
}

export function writingAiActionsForTarget(targetKind) {
  return Object.keys(ACTIONS).filter(id => ACTIONS[id].target === targetKind)
}

export const WRITING_AI_APPLY_LABELS = {
  replace: '替换正文',
  replace_selection: '替换选段',
  insert_after_selection: '插到选段后',
  append: '追加到末尾',
  new_note: '另存为新笔记',
  new_chapter: '另存为新章',
}

/** 关闭引证开关时拼入模型 instruction 的固定中文提示（不随界面语言翻译）。 */
export const AIW_NO_CITE_INSTRUCTION = '不要插入任何 [[cite:...]] 文献引用标记，也不要引用具体文献（本段为纯论述，不引证）。'

/** 选区 AI 改写预设的固定中文模型指令（保持原文，不随界面语言翻译）。 */
export const AI_REVISE_PRESET_INSTRUCTIONS = {
  'academic': '在不改变原意、事实和引用标记的前提下，使表达更符合学术书面语，删去口语化、空泛和重复的措辞。',
  'concise': '在不改变原意、事实和引用标记的前提下，压缩冗余表达，使文字更简洁（约减少 20%–30% 字数）。',
  'expand': '在不改变原意、不编造事实或文献的前提下，补充必要的解释、限定或过渡，使论证更充分（适度扩写，避免注水）。',
  'argue': '在不改变原意、事实和引用标记的前提下，加强论证：明确论断与理由 / 证据之间的关系，补足必要的推理衔接，不编造材料。',
  'flow': '在不改变原意、事实和引用标记的前提下，改善句子与段落之间的衔接，去除重复和生硬过渡。',
}
