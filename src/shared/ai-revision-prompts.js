/* AI 审稿转修订的模型指令（固定中文，不随界面语言翻译；模型调用行为等价红线）。 */

/** 本节 AI 审读单条问题转选区修订请求的模型指令。 */
export function buildSectionAuditRevisionInstruction(issue) {
  const it = issue || {}
  return `针对以下审稿问题修改这个选段；除问题所指之处，尽量保持原意、事实和原引用标记不变：\n问题：${it.problem || '按审稿建议改进'}\n修改建议：${it.suggestion || '在不改变原意与引用标记的前提下改进表达'}`
}

/** 全稿 AI 审读单条问题转选区修订请求的模型指令。 */
export function buildManuscriptAuditRevisionInstruction(issue) {
  const it = issue || {}
  const relate = it.relatedChapterTitle ? `（关联章节：${it.relatedChapterTitle}）` : ''
  return `针对以下全稿审读问题修改这个选段；除问题所指之处，尽量保持原意、事实和原引用标记不变：\n问题：${it.problem || '按审读建议改进'}${relate}\n修改建议：${it.suggestion || '在不改变原意与引用标记的前提下改进表达'}`
}
