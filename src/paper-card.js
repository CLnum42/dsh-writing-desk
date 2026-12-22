/**
 * 按篇结构化摘要卡 paper_card（P2，见 docs/文献全文与资料池方案.md §5.3）。
 *
 * 对单篇文献的派生全文（前 1.2 万字 + 小标题 + 结尾段）生成：
 *   { question, corpus, method, findings[], limitations, quotable[{text, page}] }
 * 不自动批量调用模型：只在用户点「生成摘要卡」时调用一次；生成结果是草稿，作者编辑确认后才写入 AI 工作区。
 */

export const PAPER_CARD_MAX_SOURCE_CHARS = 12000
export const PAPER_CARD_FIELDS = Object.freeze(['question', 'corpus', 'method', 'findings', 'limitations', 'quotable'])

const clip = (s, max) => {
  const t = String(s == null ? '' : s).trim()
  return t.length > max ? t.slice(0, max) : t
}

export const PAPER_CARD_SYSTEM = `你是学术写作助手，正在为单篇文献做结构化摘要卡（供作者写文献综述时做多篇对比）。
只依据给出的文献全文节选作答，不要用常识或其它文献补全；节选没有覆盖的字段就留空字符串或空数组，不要编造。
只输出一个 JSON 对象，不要输出解释、Markdown 代码块或其它文字。JSON 结构：
{"question":"研究问题","corpus":"语料 / 数据","method":"方法","findings":["主要发现1","主要发现2"],"limitations":"局限","quotable":[{"text":"可引用的原文句子","page":页码或null}]}
要求：
- 每个字段用中文概括，忠实原文；保留关键术语与限定条件。
- findings 3–5 条，每条一句话。
- quotable 2–4 条，text 必须是节选里逐字出现的原句（不要改写），page 是该句所在页码（没有页码写 null）。`

/**
 * 把派生全文（按页分段）压成给模型的节选：开头 + 小标题清单 + 结尾，总长 ≤ maxChars。
 * pages: [{ page, heading, text }]
 */
export function buildPaperCardSource(pages, { maxChars = PAPER_CARD_MAX_SOURCE_CHARS } = {}) {
  const list = (Array.isArray(pages) ? pages : []).filter(p => p && String(p.text || '').trim())
  if (!list.length) return { text: '', chars: 0, headings: [] }
  const withHead = list.map(p => `<!-- 第 ${Number(p.page) || '?'} 页 -->\n${String(p.text || '').trim()}`)
  const full = withHead.join('\n\n')
  const headings = []
  for (const m of full.matchAll(/^#{1,4}\s+(.+)$/gm)) {
    const t = m[1].replace(/\s+/g, ' ').trim()
    if (t && t.length <= 100 && !headings.includes(t)) headings.push(t)
    if (headings.length >= 30) break
  }
  if (full.length <= maxChars) return { text: full, chars: full.length, headings, truncated: false }
  const headLen = Math.floor(maxChars * 0.55)
  const tailLen = Math.floor(maxChars * 0.25)
  const head = full.slice(0, headLen)
  const tail = full.slice(-tailLen)
  const headBlock = headings.length ? `【全文小标题】\n${headings.join('\n')}\n\n` : ''
  const budgetHead = Math.max(1000, headLen - headBlock.length)
  const text = `${full.slice(0, budgetHead)}\n\n${headBlock}【中间省略】\n\n${tail}`
  return { text: clip(text, maxChars), chars: Math.min(text.length, maxChars), headings, truncated: true }
}

/** 组装给模型的提示词。ref 为文献题录（title / creators / year），pages 为派生全文分段。 */
export function buildPaperCardPrompt({ ref, pages, maxChars = PAPER_CARD_MAX_SOURCE_CHARS } = {}) {
  const src = buildPaperCardSource(pages, { maxChars })
  const r = ref || {}
  const title = String(r.title || '未命名文献').replace(/\s+/g, ' ').slice(0, 300)
  const meta = [title, String(r.publicationTitle || '').trim(), r.date || r.year || ''].filter(Boolean).join(' · ')
  const prompt = `【文献】${meta}
【全文节选】（共 ${src.chars} 字${src.truncated ? '，因原文较长只保留开头、小标题与结尾' : ''}；<!-- 第 N 页 --> 标出页码）
${src.text}

请按系统要求的 JSON 结构输出这篇文献的摘要卡。`
  return { system: PAPER_CARD_SYSTEM, prompt, sourceChars: src.chars, truncated: !!src.truncated, headings: src.headings }
}

/** 把模型原始输出解析成 JSON（容忍 ```json 包裹与前后说明文字）。解析失败返回 null。 */
export function parsePaperCardRaw(raw) {
  let s = String(raw == null ? '' : raw).trim()
  if (!s) return null
  s = s.replace(/```json/gi, '```').replace(/```/g, '').trim()
  let obj = null
  try { obj = JSON.parse(s) } catch { /* fall through */ }
  if (!obj || typeof obj !== 'object') {
    const a = s.indexOf('{')
    const b = s.lastIndexOf('}')
    if (a < 0 || b <= a) return null
    try { obj = JSON.parse(s.slice(a, b + 1)) } catch { return null }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null
  return obj
}

/** 归一化摘要卡 payload（草稿 / 保存 / 编辑共用）。全空返回 null。 */
export function normalizePaperCardPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const question = clip(raw.question, 2000)
  const corpus = clip(raw.corpus, 2000)
  const method = clip(raw.method, 2000)
  const limitations = clip(raw.limitations, 2000)
  const findings = (Array.isArray(raw.findings) ? raw.findings : [])
    .map(x => clip(typeof x === 'string' ? x : (x && (x.text || x.content)) || '', 600))
    .filter(Boolean).slice(0, 12)
  const quotable = (Array.isArray(raw.quotable) ? raw.quotable : [])
    .map(x => {
      if (typeof x === 'string') return { text: clip(x, 600), page: null }
      if (!x || typeof x !== 'object') return null
      const text = clip(x.text || x.quote || '', 600)
      if (!text) return null
      const p = Number(x.page)
      return { text, page: Number.isInteger(p) && p > 0 ? p : null }
    })
    .filter(Boolean).slice(0, 12)
  if (!question && !corpus && !method && !limitations && !findings.length && !quotable.length) return null
  return { question, corpus, method, findings, limitations, quotable }
}

/** 解析模型输出 → 归一化 payload；无有效内容返回 null。 */
export function parsePaperCard(raw) {
  return normalizePaperCardPayload(parsePaperCardRaw(raw))
}

/** 客户端展示 / 编辑用的紧凑摘要文本（例如放进证据表或复制到笔记）。 */
export function paperCardPlainText(payload) {
  const p = payload || {}
  const lines = []
  const push = (label, v) => { if (String(v || '').trim()) lines.push(`${label}：${String(v).trim()}`) }
  push('研究问题', p.question)
  push('语料 / 数据', p.corpus)
  push('方法', p.method)
  if (Array.isArray(p.findings) && p.findings.length) {
    lines.push('主要发现：')
    for (const f of p.findings) lines.push(`- ${f}`)
  }
  push('局限', p.limitations)
  if (Array.isArray(p.quotable) && p.quotable.length) {
    lines.push('可引用：')
    for (const q of p.quotable) lines.push(`- ${q.text}${q.page ? `（第 ${q.page} 页）` : ''}`)
  }
  return lines.join('\n')
}