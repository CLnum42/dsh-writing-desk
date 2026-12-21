/* 外部网页检索（P4 首版）：只有作者显式发起时才请求，只发送查询词本身（不含正文 / 笔记）。
 * 使用 Bing 的 RSS 结果（https://www.bing.com/search?format=rss&q=…）；结果只作线索，不自动当证据、不自动入库。 */

export const WEB_SEARCH_PROVIDER = 'bing-rss'

const decode = (s) => String(s || '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)) } catch { return '' } })
  .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(Number(n)) } catch { return '' } })

export function parseBingRss(xml, limit = 5) {
  const text = String(xml || '')
  const out = []
  const seen = new Set()
  for (const rawItem of text.split(/<item>/i).slice(1)) {
    if (out.length >= limit) break
    const block = rawItem.split(/<\/item>/i)[0]
    const pick = (tag) => {
      const m = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(block || '')
      return m ? decode(m[1]).trim() : ''
    }
    const title = pick('title').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    let url = pick('link').replace(/<[^>]+>/g, '').trim()
    if (!url) url = pick('guid').replace(/<[^>]+>/g, '').trim()
    let snippet = pick('description')
    snippet = snippet.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500)
    try { url = new URL(url).toString() } catch { /* keep raw if it looks like a URL */ }
    if (!title || !/^https?:\/\//i.test(url) || seen.has(url)) continue
    seen.add(url)
    out.push({ title: title.slice(0, 300), url: url.slice(0, 1000), snippet })
  }
  return out
}

export async function searchWeb(query, { limit = 5, fetchImpl = globalThis.fetch, timeoutMs = 12000 } = {}) {
  const q = String(query || '').trim()
  if (!q) throw new Error('请输入检索关键词')
  if (q.length > 200) throw new Error('检索关键词最多 200 字')
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持网页检索')
  const url = 'https://www.bing.com/search?format=rss&q=' + encodeURIComponent(q)
  const signal = (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') ? AbortSignal.timeout(timeoutMs) : undefined
  let res
  try {
    res = await fetchImpl(url, { method: 'GET', headers: { 'User-Agent': 'Mozilla/5.0 (dsh-writing-desk external search)', Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.5' }, signal })
  } catch (e) { throw new Error('外部检索请求失败：' + ((e && e.message) || String(e))) }
  if (!res || !res.ok) throw new Error('外部检索服务返回 ' + (res && res.status || '错误'))
  const xml = await res.text()
  const results = parseBingRss(xml, Math.max(1, Math.min(10, Number(limit) || 5)))
  return { query: q, provider: WEB_SEARCH_PROVIDER, results, fetchedAt: new Date().toISOString() }
}
