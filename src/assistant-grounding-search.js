/**
 * search_sources 的检索实现：来源内关键词子串匹配为主，本地语义（embedding）召回只做补充。
 * 片段仍只是目录，不能直接引用；引用必须经 assistant-grounding.js 的 read_source 打开原文。
 */
import { cleanText, retrievalTokens } from './assistant-retrieval-index.js'
import { searchSourcesSemantically, EMBEDDING_SEMANTIC_WEIGHT } from './embedding.js'

function keywordSearchHits(g, q) {
  const tokens = [...(retrievalTokens(q) || new Map()).keys()]
  const terms = [...new Set([q.toLowerCase(), ...tokens.map(t => String(t).toLowerCase()).filter(Boolean)])]
  const hits = []
  for (const s of g.sources) {
    const low = s.content.toLowerCase()
    let score = 0
    let first = -1
    for (const t of terms) {
      if (!t) continue
      const idx = low.indexOf(t)
      if (idx >= 0) {
        score += t.length >= 3 ? 3 : 1
        if (first < 0 || idx < first) first = idx
      }
    }
    if (score > 0) hits.push({ s, score, first: Math.max(0, first) })
  }
  hits.sort((a, b) => b.score - a.score || a.s.idx - b.s.idx)
  return hits
}

/** 关键词 + 语义 RRF 融合（关键词权重 1.0、语义 0.8）；项目没有向量库 / 语义失败静默回退关键词。 */
export async function searchSources(g, query, deps = {}) {
  const q = cleanText(query || '').trim().slice(0, 200)
  if (!q) return { error: 'search_sources 需要 query 关键词。' }
  g.stats.searchCalls += 1
  const kwHits = keywordSearchHits(g, q)
  let semHits = []
  let semState = 'off'
  let semStale = 0
  if (g.embedding && g.embedding.lastError) {
    // 同一轮内语义检索失败过：后续搜索直接走关键词，避免每次重复等本地服务超时。
    semState = 'error'
  } else if (g.embedding) {
    let r
    try {
      const fn = deps.searchSourcesSemantically || searchSourcesSemantically
      r = await fn({ sources: g.sources, query: q, embedding: g.embedding, fetchImpl: deps.fetchImpl })
    } catch (e) { r = { ok: false, error: (e && e.message) || String(e) } }
    if (r && r.ok) {
      semHits = Array.isArray(r.hits) ? r.hits : []
      semStale = Math.max(0, Number(r.stale) || 0)
      semState = 'ok'
    } else {
      semState = 'error'
      g.embedding.lastError = (r && r.error) || '本地语义检索不可用'
    }
  }
  const kwBy = new Map()
  kwHits.forEach((h, i) => kwBy.set(h.s.idx, { h, rank: i + 1 }))
  const semBy = new Map()
  semHits.forEach((h, i) => { if (h && h.s && !semBy.has(h.s.idx)) semBy.set(h.s.idx, { h, rank: i + 1 }) })
  const fused = []
  for (const idx of new Set([...kwBy.keys(), ...semBy.keys()])) {
    const kw = kwBy.get(idx)
    const sm = semBy.get(idx)
    const s = (kw || sm).h.s
    let score = 0
    if (kw) score += 1 / (60 + kw.rank)
    if (sm) score += EMBEDDING_SEMANTIC_WEIGHT / (60 + sm.rank)
    fused.push({
      s, score,
      kwScore: kw ? kw.h.score : 0,
      semScore: sm ? sm.h.score : 0,
      start: sm ? Math.max(0, Number(sm.h.start) || 0) : kw.h.first,
    })
  }
  fused.sort((a, b) => b.score - a.score || b.semScore - a.semScore || b.kwScore - a.kwScore || a.s.idx - b.s.idx)
  const top = fused.slice(0, 6)
  const semNote = semState === 'ok'
    ? `（关键词 ${kwHits.length} · 语义 ${semHits.length}${semStale ? ` · ${semStale} 条来源索引已过期` : ''}）`
    : (semState === 'error' ? '（语义检索不可用，已回退关键词）' : '')
  g.trace.push({ kind: 'search', text: `搜索来源：“${q}” → 命中 ${top.length} 条${semNote}`, query: q, hits: top.length })
  if (!top.length) {
    const hint = semState === 'error'
      ? '（本地语义检索暂不可用，已只用关键词）'
      : (semStale > 0 ? '（部分来源索引已过期，可在「设置 → 当前项目 → 语义向量库」更新）' : '')
    return { text: `在已选来源里没有检索到与「${q}」相关的片段。可以换一个更具体的词，或直接 read_source 打开某条笔记。${hint}` }
  }
  const lines = top.map(hit => {
    const s = hit.s
    const from = Math.max(0, hit.start - 70)
    const snippet = s.content.slice(from, from + 240).replace(/\s+/g, ' ')
    return `[S${s.idx}]《${s.title}》${s.group ? `（${s.group}）` : ''} · 摘录：${snippet}${from > 0 ? '…' : ''}`
  })
  const staleNote = semState === 'ok' && semStale > 0
    ? `\n（注意：已选来源中有 ${semStale} 条索引已过期，未参与语义检索，仅做了关键词匹配；如需覆盖这些来源，请更新向量库或直接 read_source 打开原文。）`
    : ''
  return { text: `搜索来源命中 ${top.length} 条（目录片段不能直接当引用；要引用请用 read_source 打开原文）：\n` + lines.join('\n') + staleNote }
}