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

/** 打开单个网页并提取可读正文（只在作者开启「网页搜索」后由助手工具调用；不跟随可疑内网地址）。 */
function webPageText(html, maxChars = 6000) {
  const raw = String(html || '')
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)
  const title = titleMatch ? decode(titleMatch[1]).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) : ''
  const text = decode(raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').trim()
  const limit = Math.max(200, Math.min(12000, Math.floor(Number(maxChars)) || 6000))
  return { title, text: text.slice(0, limit), chars: text.length, truncated: text.length > limit }
}

function isPrivateHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (!h || h === 'localhost' || h === '::1' || h === '0.0.0.0') return true
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h) || /^0\./.test(h)) return true
  const m = /^172\.(\d+)\./.exec(h)
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true
  if (/^fe80:|^fc|^fd/.test(h)) return true
  return false
}

export async function fetchWebPage(url, { fetchImpl = globalThis.fetch, timeoutMs = 12000, maxChars = 6000 } = {}) {
  let u
  try { u = new URL(String(url || '').trim()) } catch { throw new Error('网页地址无效') }
  if (!/^https?:$/.test(u.protocol)) throw new Error('只支持打开 http / https 网页')
  if (isPrivateHost(u.hostname)) throw new Error('不允许访问内网地址')
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持打开网页')
  const signal = (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') ? AbortSignal.timeout(timeoutMs) : undefined
  let res
  try {
    res = await fetchImpl(u.toString(), { method: 'GET', redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (dsh-writing-desk page fetch)', Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.2' }, signal })
  } catch (e) { throw new Error('网页打开失败：' + ((e && e.message) || String(e))) }
  if (!res || !res.ok) throw new Error('网页返回 ' + ((res && res.status) || '错误'))
  try {
    const finalUrl = res.url || u.toString()
    if (isPrivateHost(new URL(finalUrl).hostname)) throw new Error('不允许访问内网地址')
  } catch (e) { if (/内网/.test(String(e && e.message))) throw e }
  const ct = String((res.headers && typeof res.headers.get === 'function' && res.headers.get('content-type')) || '')
  if (ct && !/text\/html|text\/plain|application\/xhtml/i.test(ct)) throw new Error('这个链接不是可读网页（' + ct.split(';')[0] + '）')
  let body = ''
  try { body = await res.text() } catch (e) { throw new Error('读取网页内容失败：' + ((e && e.message) || String(e))) }
  if (body.length > 400000) body = body.slice(0, 400000)
  const page = webPageText(body, maxChars)
  return { url: String(res.url || u.toString()), title: page.title, text: page.text, chars: page.chars, truncated: page.truncated }
}
