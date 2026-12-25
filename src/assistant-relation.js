/**
 * P2：关联分析（问答与关联）——把「A 与 B 有什么关系」变成可回查的关系表。
 * 纯函数：只做请求校验、提示词拼装与模型输出解析；模型调用与存盘在 api 层。
 * 每一行要么带能逐字回查的原文摘录（quote 是所引 [R#] 片段里的连续子串），
 * 要么显式写「未找到直接依据」——校验不过的行直接丢弃并计数，不保存假摘录。
 */

import { HttpError } from './http.js'
import { validateRelationRows } from './assistant-verify.js'

const RELATION_LIMIT = 12
const RELATION_ROW_LIMIT = 20

/** 校验请求：question 必填（作者想比较的两方或问题），其余可选。 */
export function normalizeRelationRequest(body) {
  const b = body && typeof body === 'object' ? body : {}
  const question = String(b.question || '').trim()
  if (!question) throw new HttpError(400, '请先写下想让助手比较的两方或问题（例如「归化与异化在导论里是什么关系」）')
  if (question.length > 2000) throw new HttpError(400, '关联分析的问题最多 2000 字')
  return {
    question,
    provider: String(b.provider || '').trim().slice(0, 80),
    model: String(b.model || '').trim().slice(0, 120),
  }
}

/** 送给模型的关系表提示词：只给检索到的 [R#] 片段，要求摘录逐字照抄或标「未找到直接依据」。 */
export function buildRelationPrompt({ question, refs, projectTitle = '' }) {
  const list = Array.isArray(refs) ? refs.filter(r => r && r.included !== false).slice(0, RELATION_LIMIT) : []
  const lines = []
  lines.push(`【项目】${projectTitle || '未命名项目'}`)
  lines.push(`【问题】${question}`)
  lines.push('', '【本次检索到的来源片段】')
  list.forEach((r, i) => {
    const n = Number.isFinite(Number(r.citeIndex)) && Number(r.citeIndex) >= 1 ? Number(r.citeIndex) : i + 1
    lines.push(`[R${n}] ${r.title || r.sourceType || ''}${r.locator ? ' · ' + r.locator : ''}`)
    lines.push(String(r.excerpt || '').slice(0, 1200))
    lines.push('')
  })
  lines.push('【任务】围绕上面的问题，整理 A 与 B 之间的关系行。只依据【本次检索到的来源片段】，不要使用片段之外的知识。')
  const system = [
    '你是学术写作的关联分析员。只输出一个 JSON 对象，不要输出解释或 Markdown。',
    '格式：{"rows":[{"a":"关系一方（概念 / 观点 / 文献）","b":"另一方","relation":"一致|互补|冲突|前提|案例|未找到直接依据","quote":"从所引 [R#] 片段逐字照抄的一句原文（不改字、不拼接）","refCite":1,"note":"一句话说明（可选）"}]}',
    `- 最多 ${RELATION_ROW_LIMIT} 行；a、b 各不超过 40 字。`,
    '- quote 必须逐字出现在 refCite 指向的那段 [R#] 原文里，可以截短，但不得改字、换词、加省略后拼接；refCite 是 [R#] 的编号数字。',
    '- 找不到直接原文依据时，relation 必须写「未找到直接依据」，quote 留空字符串，refCite 填 0。',
    '- 不要编造来源、页码或引文；材料里没有就写「未找到直接依据」。',
  ].join('\n')
  return { system, prompt: lines.join('\n').trim() }
}

/** 从模型输出里取出 JSON 对象（容忍 ```json 代码块与前后废话）；失败返回 null。 */
function extractJsonObject(raw) {
  const text = String(raw == null ? '' : raw).trim()
  if (!text) return null
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidates = [fence && fence[1], text].filter(Boolean)
  for (const c of candidates) {
    const s = String(c).trim()
    const start = s.indexOf('{')
    const end = s.lastIndexOf('}')
    if (start < 0 || end <= start) continue
    try {
      const obj = JSON.parse(s.slice(start, end + 1))
      if (obj && typeof obj === 'object') return obj
    } catch { /* 试下一个候选 */ }
  }
  return null
}

/**
 * 解析并逐行核对模型输出的关系表：合格的行保留（带 verified / unsupported），
 * 摘录不是原文的行丢弃并计数（dropped），不编造摘录。
 * 返回 { rows, dropped, droppedReasons, parsed, needsReview }。
 */
export function parseRelationRows(raw, refs) {
  const obj = extractJsonObject(raw)
  const input = obj && Array.isArray(obj.rows) ? obj.rows.slice(0, RELATION_ROW_LIMIT * 2) : []
  if (!obj) return { rows: [], dropped: 0, droppedReasons: [], parsed: false, needsReview: true }
  const rows = []
  let dropped = 0
  const droppedReasons = []
  for (const r of input) {
    const check = validateRelationRows([r], refs)
    if (check.ok && check.rows[0]) rows.push(check.rows[0])
    else {
      dropped += 1
      const why = check.errors[0]
      if (why && droppedReasons.length < 3 && !droppedReasons.includes(why)) droppedReasons.push(why)
    }
    if (rows.length >= RELATION_ROW_LIMIT) break
  }
  return { rows, dropped, droppedReasons, parsed: true, needsReview: false }
}