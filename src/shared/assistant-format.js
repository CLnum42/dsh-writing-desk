/* 第三批 #3：写作助手对话的共享纯函数（服务端与客户端共用，构建时直接拼接进两端 bundle）。
 * 注意：shared 文件不能 import / re-export，只能用 const / function 形式的 export。 */

/** 从模型回答里拆出 ```wd-revise JSON 代码块；返回去掉代码块后的展示文本 + 校验过的改法列表。 */
export function extractReviseSuggestions(text) {
  const raw = String(text || '')
  const suggestions = []
  let display = raw
  // 匹配 ```wd-revise ... ```（容忍 JSON 里出现换行）
  const re = /```[ \t]*wd-revise[ \t]*\r?\n([\s\S]*?)```/gi
  const matched = []
  let m
  while ((m = re.exec(raw))) {
    const body = String(m[1] || '').trim()
    let parsed = null
    try { parsed = JSON.parse(body) } catch { parsed = null }
    const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.suggestions) ? parsed.suggestions : null)
    if (!list) continue
    for (const item of list) {
      if (!item || typeof item !== 'object') continue
      const original = String(item.original || '').trim()
      const revised = String(item.revised || '').trim()
      if (!original || !revised || original === revised) continue
      if (suggestions.some(s => s.original === original && s.revised === revised)) continue
      suggestions.push({ original, revised, reason: String(item.reason || '').trim() })
      if (suggestions.length >= 6) break
    }
    matched.push(m[0])
    if (suggestions.length >= 6) break
  }
  for (const block of matched) {
    const idx = display.indexOf(block)
    if (idx >= 0) display = display.slice(0, idx) + display.slice(idx + block.length)
  }
  display = display.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (!display && suggestions.length) display = '（改法见下方建议卡）'
  return { displayText: display, suggestions }
}

/**
 * B2-2：从模型回答末尾拆出 ```wd-need JSON 代码块（延伸阅读申请）。
 * validIds（Set of "kind:id"）给定时，只接受项目地图「可读取」清单里真实存在的 id；伪造 / 未知 kind 一律丢弃。
 * 返回 { displayText（去掉代码块后的正文）, requests: [{kind,id,locator?}]（去重、≤3）, question }。
 */
export function extractReadRequests(text, opts) {
  const raw = String(text || '')
  const valid = opts && opts.validIds && typeof opts.validIds.has === 'function' ? opts.validIds : null
  const maxN = Math.max(1, Math.min(3, Math.floor(Number(opts && opts.max) || 3)))
  const requests = []
  let question = ''
  let display = raw
  const re = /```[ \t]*wd-need[ \t]*\r?\n([\s\S]*?)```/gi
  const blocks = []
  let m
  while ((m = re.exec(raw))) {
    blocks.push(m[0])
    let parsed = null
    try { parsed = JSON.parse(String(m[1] || '').trim()) } catch { parsed = null }
    if (!parsed || typeof parsed !== 'object') continue
    if (!question && typeof parsed.question === 'string') question = parsed.question.trim().slice(0, 300)
    const list = Array.isArray(parsed.read) ? parsed.read : (Array.isArray(parsed.requests) ? parsed.requests : [])
    for (const item of list) {
      if (requests.length >= maxN) break
      if (!item || typeof item !== 'object') continue
      const kind = String(item.kind || '').trim()
      const id = String(item.id == null ? '' : item.id).trim().slice(0, 200)
      if (!/^(chapter|plan|note|annotation|ref|refFulltext|fileChunk)$/.test(kind) || !id) continue
      if (valid && !valid.has(`${kind}:${id}`)) continue
      const locator = String(item.locator || '').trim().slice(0, 120)
      if (requests.some(r => r.kind === kind && r.id === id)) continue
      requests.push({ kind, id, ...(locator ? { locator } : {}) })
    }
  }
  for (const b of blocks) {
    const idx = display.indexOf(b)
    if (idx >= 0) display = display.slice(0, idx) + display.slice(idx + b.length)
  }
  display = display.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  return { displayText: display, requests: requests.slice(0, maxN), question }
}

/** 把查询切成检索词：英文 / 数字按词，中文取二字切片（再保留整段短词）。 */
export function assistantQueryTokens(query) {
  const s = String(query || '').toLowerCase()
  const out = []
  const seen = new Set()
  const push = t => { if (t && t.length >= 2 && !seen.has(t)) { seen.add(t); out.push(t) } }
  const words = s.match(/[a-z0-9][a-z0-9_-]*/g) || []
  for (const w of words) { push(w); if (w.length > 4) push(w.slice(0, 4)) }
  const cjkRuns = s.match(/[\u3400-\u9fff]+/g) || []
  for (const run of cjkRuns) {
    if (run.length <= 2) { push(run); continue }
    for (let i = 0; i < run.length - 1; i++) push(run.slice(i, i + 2))
  }
  return out.slice(0, 40)
}

/** 去 Markdown / 富文本标记，折叠空白，得到可放进提示词的摘录。 */
export function assistantNotePlain(note) {
  let text = String((note && note.content) || '')
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  text = text.replace(/<[^>]+>/g, ' ').replace(/\[图片[^\]]*\]/g, ' ').replace(/\[\^?\d+\]/g, ' ')
  text = text.replace(/[#>*`~_|]+/g, ' ').replace(/\s+/g, ' ').trim()
  return text
}

/** 围绕首个命中词截一段摘录（没有命中则取开头）。 */
export function assistantNoteSnippet(note, tokens, maxLen = 160) {
  const plain = assistantNotePlain(note)
  const limit = Math.max(40, Number(maxLen) || 160)
  if (plain.length <= limit) return plain
  const lower = plain.toLowerCase()
  let hit = -1
  for (const t of tokens || []) {
    const idx = lower.indexOf(String(t).toLowerCase())
    if (idx >= 0 && (hit < 0 || idx < hit)) hit = idx
  }
  if (hit < 0) return plain.slice(0, limit) + '…'
  const start = Math.max(0, hit - Math.floor(limit * 0.35))
  const end = Math.min(plain.length, start + limit)
  return (start > 0 ? '…' : '') + plain.slice(start, end) + (end < plain.length ? '…' : '')
}

/**
 * 本地检索笔记与批注（不调用模型）：按标题 / 标签 / 正文命中数打分，返回 [{note,score,snippet}]。
 * 没有命中时退回最近更新的几条，保证「问我的笔记」在泛问时也有上下文可用。
 */
export function rankNotesForQuery(notes, query, limit = 6) {
  const list = (Array.isArray(notes) ? notes : []).filter(n => n && typeof n === 'object' && n.id)
  const max = Math.max(1, Number(limit) || 6)
  const tokens = assistantQueryTokens(query)
  const scored = []
  for (const n of list) {
    const title = String(n.title || '').toLowerCase()
    const tags = Array.isArray(n.tags) ? n.tags.join(' ').toLowerCase() : String(n.tags || '').toLowerCase()
    const body = assistantNotePlain(n).toLowerCase()
    let score = 0
    for (const t of tokens) {
      if (title.includes(t)) score += 8
      if (tags.includes(t)) score += 5
      if (body.includes(t)) {
        score += 2
        let from = 0
        let hits = 0
        while (hits < 6) {
          const i = body.indexOf(t, from)
          if (i < 0) break
          hits++; from = i + t.length
        }
        score += Math.min(5, hits)
      }
    }
    // 标题很短或空、内容很长的 Zotero 原文批注略降权，优先作者自己的笔记
    if (n.kind === 'zotero-annotation' || n.kind === 'zotero-note') score = Math.round(score * 0.9)
    if (score > 0) scored.push({ note: n, score, snippet: assistantNoteSnippet(n, tokens, 180) })
  }
  scored.sort((a, b) => b.score - a.score || String(b.note.updatedAt || '').localeCompare(String(a.note.updatedAt || '')))
  if (scored.length) return scored.slice(0, max)
  // 没命中：按最近更新退回几条（分数 0），供泛问「我的笔记都在讲什么」
  const recent = [...list].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))).slice(0, Math.min(4, max))
  return recent.map(n => ({ note: n, score: 0, snippet: assistantNoteSnippet(n, [], 160) }))
}
