// LLM 输出的 JSON 抽取与代码围栏剥离（服务端解析与客户端共用，纯函数、零依赖）。
// 约束：不要 import 任何模块，不要使用 DOM / Node API。

/** 去掉模型回复外层可能带有的 Markdown 代码围栏（```json / ```markdown / ```任意语言）并 trim。 */
export function stripLlmCodeFence(raw, kind = 'json') {
  const open = kind === 'markdown'
    ? /^```(?:markdown|md)?\s*/i
    : kind === 'any'
      ? /^```[a-z]*\s*/i
      : /^```(?:json)?\s*/i
  return String(raw == null ? '' : raw).trim().replace(open, '').replace(/```\s*$/i, '').trim()
}

/**
 * 严格抽取：去掉围栏与前后说明文字，取首 `{` 到末 `}` 解析为对象。
 * 找不到花括号或解析失败时，分别抛出调用方传入的错误文案（各功能口径不同）。
 */
export function extractLlmJsonObject(raw, notJsonMessage, invalidJsonMessage) {
  const text = stripLlmCodeFence(raw, 'json')
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error(notJsonMessage)
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    throw new Error(invalidJsonMessage)
  }
}

/** 容错抽取：同样剥离围栏并取首 `{` 到末 `}`，失败时返回 null，不抛错。 */
export function tryParseLlmJsonObject(raw) {
  const text = stripLlmCodeFence(raw, 'json')
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
}
