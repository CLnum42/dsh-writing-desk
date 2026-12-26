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

/** 把调用方（如 SSE 中止）的 signal 与单次请求超时合并；超时不会因为外部 signal 存在而失效。 */
function combinedSignal(timeoutMs, external) {
  const timeout = (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function')
    ? AbortSignal.timeout(Math.max(500, Number(timeoutMs) || 12000))
    : undefined
  if (external && timeout && typeof AbortSignal.any === 'function') return AbortSignal.any([external, timeout])
  return external || timeout
}

export async function searchWeb(query, { limit = 5, fetchImpl = globalThis.fetch, timeoutMs = 12000, signal: external } = {}) {
  const q = String(query || '').trim()
  if (!q) throw new Error('请输入检索关键词')
  if (q.length > 200) throw new Error('检索关键词最多 200 字')
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持网页检索')
  if (external && external.aborted) throw new Error('已停止')
  const url = 'https://www.bing.com/search?format=rss&q=' + encodeURIComponent(q)
  const signal = combinedSignal(timeoutMs, external)
  let res
  try {
    res = await fetchImpl(url, { method: 'GET', headers: { 'User-Agent': 'Mozilla/5.0 (dsh-writing-desk external search)', Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.5' }, signal })
  } catch (e) {
    if (external && external.aborted) throw new Error('已停止')
    throw new Error('外部检索请求失败：' + ((e && e.message) || String(e)))
  }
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

function ipv4Parts(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!m) return null
  const parts = m.slice(1).map(Number)
  if (parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null
  return parts
}

function isPrivateIpv4(parts) {
  if (!parts) return false
  const [a, b, c] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 192 && b === 0 && c === 0) return true
  if (a === 192 && b === 0 && c === 2) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 198 && b === 51 && c === 100) return true
  if (a === 203 && b === 0 && c === 113) return true
  if (a >= 224) return true // multicast / reserved
  return false
}

/** 判断主机名是否属于本机 / 内网 / 保留地址；用于在每一次请求与重定向跳转前校验。 */
export function isPrivateHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!h) return true
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true
  const v4 = ipv4Parts(h)
  if (v4) return isPrivateIpv4(v4)
  if (h.includes(':')) {
    if (h === '::' || h === '::1') return true
    const mappedDots = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(h)
    if (mappedDots) return isPrivateIpv4(ipv4Parts(mappedDots[1]))
    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h)
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16) || 0
      const lo = parseInt(mappedHex[2], 16) || 0
      return isPrivateIpv4([hi >> 8, hi & 255, lo >> 8, lo & 255])
    }
    const first = parseInt(h.split(':')[0] || '0', 16)
    if ((first & 0xffc0) === 0xfe80) return true // fe80::/10 link-local
    if ((first & 0xfe00) === 0xfc00) return true // fc00::/7 unique local
    if ((first & 0xff00) === 0xff00) return true // ff00::/8 multicast
    return false
  }
  return false
}

function assertPublicWebUrl(u) {
  if (!/^https?:$/.test(u.protocol)) throw new Error('只支持打开 http / https 网页')
  if (isPrivateHost(u.hostname)) throw new Error('不允许访问内网地址')
}

function redirectTarget(res, current) {
  if (!res) return ''
  const status = Number(res.status)
  if (![301, 302, 303, 307, 308].includes(status)) return ''
  const loc = res.headers && typeof res.headers.get === 'function' ? res.headers.get('location') : ''
  if (!loc) return ''
  try { return new URL(String(loc), current).toString() } catch { throw new Error('网页重定向地址无效') }
}

export async function fetchWebPage(url, { fetchImpl = globalThis.fetch, timeoutMs = 12000, maxChars = 6000, signal: external } = {}) {
  let u
  try { u = new URL(String(url || '').trim()) } catch { throw new Error('网页地址无效') }
  assertPublicWebUrl(u)
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持打开网页')
  if (external && external.aborted) throw new Error('已停止')
  const signal = combinedSignal(timeoutMs, external)
  let current = u
  let res = null
  let finalUrl = u.toString()
  // 手动跟随跳转：每一跳都在发请求前重新检查协议与主机，避免公网 302 到 127.0.0.1 / 局域网。
  for (let hop = 0; hop <= 5; hop++) {
    if (external && external.aborted) throw new Error('已停止')
    assertPublicWebUrl(current)
    try {
      res = await fetchImpl(current.toString(), { method: 'GET', redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (dsh-writing-desk page fetch)', Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.2' }, signal })
    } catch (e) {
      if (external && external.aborted) throw new Error('已停止')
      throw new Error('网页打开失败：' + ((e && e.message) || String(e)))
    }
    const next = redirectTarget(res, current)
    if (!next) break
    if (hop === 5) throw new Error('网页重定向次数过多')
    current = new URL(next)
  }
  if (!res || !res.ok) throw new Error('网页返回 ' + ((res && res.status) || '错误'))
  try {
    const resUrl = res.url ? new URL(String(res.url)) : current
    assertPublicWebUrl(resUrl)
    finalUrl = resUrl.toString()
  } catch (e) { if (/内网|只支持/.test(String(e && e.message))) throw e }
  const ct = String((res.headers && typeof res.headers.get === 'function' && res.headers.get('content-type')) || '')
  if (ct && !/text\/html|text\/plain|application\/xhtml/i.test(ct)) throw new Error('这个链接不是可读网页（' + ct.split(';')[0] + '）')
  let body = ''
  try { body = await res.text() } catch (e) { throw new Error('读取网页内容失败：' + ((e && e.message) || String(e))) }
  if (body.length > 400000) body = body.slice(0, 400000)
  const page = webPageText(body, maxChars)
  return { url: finalUrl, title: page.title, text: page.text, chars: page.chars, truncated: page.truncated }
}
