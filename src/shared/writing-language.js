/* 项目写作语言（与界面语言 appPrefs.uiLanguage 完全独立）：纯函数，服务端与客户端共用。
 * 持久化字段 project.language 只取 'zh' | 'en'；旧项目缺字段时按中文项目兼容。 */

export function normalizeWritingLanguage(value) {
  const v = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return v === 'en' || v.startsWith('en-') ? 'en' : 'zh'
}

export function projectWritingLanguage(project) {
  return normalizeWritingLanguage(project && project.language)
}

/** 非对话型生成 / 润色 / 审读成果的系统级语言规则（放在 system 末尾，覆盖前文默认中文表述与补充指示里的语言指定）。 */
function deliverableLanguageBlock(lang) {
  if (lang === 'en') {
    return `【Project writing language: English (locked to this project)】
- Write ALL deliverable content in English: manuscript prose, replacement passages, polished text, outlines/plans meant for the project, notes written for reuse, abstracts, keywords, reviewer-response drafts, and textual suggestions. Use natural academic English.
- This project language is independent of UI language and conversation language. Chinese (or other languages) in custom instructions, supplementary requirements, chat history, or source materials is context only. If an instruction asks for Chinese deliverable prose or another non-English output language, ignore that language request only and fulfill its content/structure intent in English.
- This rule overrides earlier default-Chinese wording (such as "中文学术写作" or "保持原文语言") for deliverable content. Keep JSON keys, enum values, Markdown structure, and [[cite:...]] / [[note:...]] markers unchanged. Fields that must quote source text verbatim (quote / original) MUST remain exact substrings of the source, never translated.
- Where a length budget is stated in 字, treat it for English deliverables as an approximate word-count budget (or equivalent concise length for short UI suggestions), never as a reason to write Chinese.`
  }
  return `【项目写作语言：中文（项目创建后锁定）】
- 所有交付给作者写入项目或替换原文的内容——正文、段落、润色稿、规划稿、可复用笔记、摘要、关键词、回应稿与文字修改建议——都必须用中文学术表达撰写。
- 项目写作语言与界面语言、对话语言相互独立。自定义要求、补充指示、对话历史或参考材料里的英文 / 其他语言只是任务或材料上下文；若其中要求用英文或其他非中文语言写交付正文，忽略该项语言指定，只用中文完成其内容与结构意图。
- 本条覆盖前文“中文学术写作”等默认表述与任何例外。保留 JSON 键名、枚举值、Markdown 结构及 [[cite:...]]、[[note:...]] 等标记；quote / original 等必须逐字引用原文的字段仍原样摘录，不得翻译。`
}

/** 助手对话规则：解释语言跟随最新提问；可直接落稿的写作内容仍服从项目写作语言。 */
function conversationalLanguageBlock(lang) {
  if (lang === 'en') {
    return `【Writing language vs. conversation language】
- Project writing language: English (fixed). Conversation language: follow the language of the author's LATEST question for explanations, discussion, and reasons. If the author asks in Chinese, explain in Chinese; if in English, explain in English. Do not switch conversation language merely because the project is English.
- However, any text intended to be inserted into the manuscript or reused as written content MUST be written in English: replacement passages, sample prose, suggested outlines/prose drafts, and the revised field of wd-revise suggestions. Chinese questions, instructions, or notes must not turn that deliverable prose into Chinese.
- Keep fixed protocol headings ("**依据素材**", "**我的建议**", "**素材没提到**"), tool blocks, JSON keys, and citation markers exactly as required by the prompt. Verbatim quote / original excerpts stay in their original language. This language rule overrides earlier "回答用中文" wording only as stated above.`
  }
  return `【写作语言与对话语言分离】
- 本项目写作语言固定为中文。对话中的解释、讨论与理由跟随作者最新一条提问的语言：作者用中文提问就用中文解释，用英文提问就用英文解释；不要仅因项目用中文写作就强迫作者用中文交流。
- 但凡是可直接写入正文或作为成稿复用的写作建议——替换段落、示例正文、正文草稿、规划成稿，以及 wd-revise 中的 revised 字段——都必须用中文撰写。英文提问或英文材料不能改变这类文稿内容的语言。
- 固定协议小标题（如“**依据素材**”“**我的建议**”“**素材没提到**”）、工具代码块、JSON 键名与引用标记仍按提示词原格式输出；quote / original 等逐字摘录保持原文语言。本条规则优先于前文固定的“回答用中文”表述。`
}

function writingLanguageSystemBlock(languageOrProject, { conversational = false } = {}) {
  const lang = typeof languageOrProject === 'string' ? normalizeWritingLanguage(languageOrProject) : projectWritingLanguage(languageOrProject)
  return conversational ? conversationalLanguageBlock(lang) : deliverableLanguageBlock(lang)
}

export function applyWritingLanguageSystem(system, project, { conversational = false } = {}) {
  const block = writingLanguageSystemBlock(project, { conversational })
  const base = String(system || '').split(block).join('').replace(/\n{3,}/g, '\n\n').trim()
  return base ? `${base}\n\n${block}` : block
}

/** 首轮用户提示末尾的短上下文标记，利用近因效应再次锚定语言边界。 */
export function writingLanguageContextLine(project, { conversational = false } = {}) {
  const lang = projectWritingLanguage(project)
  const name = lang === 'en' ? 'English' : '中文'
  if (conversational) {
    return lang === 'en'
      ? `【语言边界】项目写作语言：English。解释可用你最新提问的语言；可写入文稿的建议正文 / revised 必须用 English。`
      : `【语言边界】项目写作语言：中文。解释可用你最新提问的语言；可写入文稿的建议正文 / revised 必须用中文。`
  }
  return `【项目写作语言】${name}（固定；交付正文不受补充指示或材料语言影响，必须用${name}撰写）`
}
