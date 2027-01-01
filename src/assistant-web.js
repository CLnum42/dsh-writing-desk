/* 外部网页检索（P4 首版）：只有作者显式发起时才请求，只发送查询词本身（不含正文 / 笔记）。
 * 使用 Bing 的 RSS 结果（https://www.bing.com/search?format=rss&q=…）；结果只作线索，不自动当证据、不自动入库。 */
import dns from 'node:dns/promises'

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
    throw new Error(`外部检索请求失败：${(e && e.message) || String(e)}`)
  }
  if (!res || !res.ok) throw new Error(`外部检索服务返回 ${(res && res.status) || '错误'}`)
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

/** 把 IPv6 字面量解析成 8 个 16 位分组；内嵌 IPv4 尾段（如 ::ffff:127.0.0.1）折算成两组十六进制。 */
function ipv6Groups(input) {
  let h = String(input || '').toLowerCase()
  const zone = h.indexOf('%')
  if (zone >= 0) h = h.slice(0, zone)
  if (h.includes('.')) {
    const idx = h.lastIndexOf(':')
    if (idx < 0) return null
    const v4 = ipv4Parts(h.slice(idx + 1))
    if (!v4) return null
    h = h.slice(0, idx + 1) + ((v4[0] << 8) | v4[1]).toString(16) + ':' + ((v4[2] << 8) | v4[3]).toString(16)
  }
  const parts = h.split('::')
  if (parts.length > 2) return null
  const parse = s => (s ? s.split(':') : [])
  const head = parse(parts[0])
  const rest = parts.length === 2 ? parse(parts[1]) : []
  let groups
  if (parts.length === 2) {
    const zeros = 8 - head.length - rest.length
    if (zeros < 1) return null
    groups = [...head, ...Array(zeros).fill('0'), ...rest]
  } else {
    if (head.length !== 8) return null
    groups = head
  }
  const nums = groups.map(g => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN))
  if (nums.some(n => !Number.isFinite(n))) return null
  return nums
}

function isPrivateIpv6(g) {
  const v4Of = (hi, lo) => [hi >> 8, hi & 255, lo >> 8, lo & 255]
  // ::（未指定）与 ::1（回环）
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
    if (g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true
    // IPv4 兼容型 ::a.b.c.d（如 ::127.0.0.1 -> ::7f00:1）
    return isPrivateIpv4(v4Of(g[6], g[7]))
  }
  // IPv4 映射型 ::ffff:a.b.c.d
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) return isPrivateIpv4(v4Of(g[6], g[7]))
  // NAT64 64:ff9b::/96
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) return isPrivateIpv4(v4Of(g[6], g[7]))
  // 6to4 2002::/16 内嵌 IPv4 在第二、三组
  if (g[0] === 0x2002) return isPrivateIpv4(v4Of(g[1], g[2]))
  // Teredo 2001:0::/32 内嵌混淆地址，保守拦截
  if (g[0] === 0x2001 && g[1] === 0x0000) return true
  if ((g[0] & 0xffc0) === 0xfe80) return true // fe80::/10 link-local
  if ((g[0] & 0xfe00) === 0xfc00) return true // fc00::/7 unique local
  if ((g[0] & 0xff00) === 0xff00) return true // ff00::/8 multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true // 2001:db8::/32 documentation
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true // 100::/64 discard-only
  return false
}

/** 判断主机名是否属于本机 / 内网 / 保留地址；用于在每一次请求与重定向跳转前校验。 */
export function isPrivateHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!h) return true
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.home.arpa')) return true
  const v4 = ipv4Parts(h)
  if (v4) return isPrivateIpv4(v4)
  if (h.includes(':')) {
    const groups = ipv6Groups(h)
    // 无法解析的 IPv6 字面量按私有处理，避免构造异常地址绕过
    if (!groups) return true
    return isPrivateIpv6(groups)
  }
  return false
}

function isIpLiteral(hostname) {
  const h = String(hostname || '').replace(/^\[|\]$/g, '')
  return !!ipv4Parts(h) || h.includes(':')
}

/** 代理软件的 fake-IP DNS 网段（198.18.0.0/15，RFC 2544 保留段，Clash / Surge 等常用）。 */
function isFakeIpAddress(addr) {
  const v4 = ipv4Parts(String(addr || '').trim())
  return !!v4 && v4[0] === 198 && (v4[1] === 18 || v4[1] === 19)
}

/** 公共 DoH（DNS JSON）端点：fake-IP 环境下用于核实域名的真实公网解析，避免把代理占位地址当内网或直接放行。 */
const DOH_ENDPOINTS = [
  (host, type) => `https://dns.alidns.com/resolve?name=${encodeURIComponent(host)}&type=${type}`,
  (host, type) => `https://doh.pub/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
]

async function resolveHostViaDoh(hostname, fetchImpl, external) {
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持网页检索')
  for (const endpoint of DOH_ENDPOINTS) {
    try {
      const addrs = []
      for (const type of ['A', 'AAAA']) {
        if (external && external.aborted) throw new Error('已停止')
        const res = await fetchImpl(endpoint(hostname, type), {
          method: 'GET', headers: { Accept: 'application/dns-json' },
          signal: combinedSignal(6000, external),
        })
        if (!res || !res.ok) throw new Error('DoH status ' + ((res && res.status) || 'error'))
        const data = await res.json()
        if (!data || typeof data !== 'object') throw new Error('DoH invalid response')
        const status = Number(data.Status)
        if (status !== 0) {
          if (status === 3) continue // NXDOMAIN：这一类型无记录
          throw new Error(`DoH Status ${status}`)
        }
        for (const ans of Array.isArray(data.Answer) ? data.Answer : []) {
          if (!ans) continue
          const value = String(ans.data || '').trim()
          if (!value) continue
          if (ans.type === 1 && ipv4Parts(value)) addrs.push(value)
          else if (ans.type === 28 && value.includes(':')) addrs.push(value)
        }
      }
      const unique = [...new Set(addrs)]
      if (unique.length) return unique
    } catch {
      if (external && external.aborted) throw new Error('已停止')
      // 当前 DoH 不可用：尝试下一个；都失败则 fail closed（由调用方报无法解析）。
    }
  }
  throw new Error('无法解析网页域名')
}

async function defaultResolveHost(hostname) {
  return dns.lookup(hostname, { all: true, verbatim: true })
}

function normalizeResolvedList(resolved) {
  const list = Array.isArray(resolved) ? resolved : (resolved ? [resolved] : [])
  return list.map(item => String(typeof item === 'string' ? item : (item && item.address) || '').trim())
}

/**
 * 校验 URL 为公网 http(s)：字面量地址直接判断，域名则解析所有地址后逐个校验（防 DNS 解析到内网的绕过）。
 * fake-IP 代理 DNS 环境下公网域名会统一解析为 198.18.0.0/15：此时先确认系统 DNS 确实是 fake-IP 模式
 * （对照公网探针域名同样落在该网段），再用公共 DoH 核实域名的真实解析全部为公网地址后才放行；
 * 无法核实或真实解析含内网地址一律拒绝。字面量 198.18.x.x 仍按保留地址拦截。
 */
async function assertPublicWebUrl(u, { resolveHost, resolvePublicHost, dohFetch, signal: external } = {}) {
  if (!/^https?:$/.test(u.protocol)) throw new Error('只支持打开 http / https 网页')
  if (isPrivateHost(u.hostname)) throw new Error('不允许访问内网地址')
  if (isIpLiteral(u.hostname)) return
  const lookup = typeof resolveHost === 'function' ? resolveHost : defaultResolveHost
  let resolved
  try {
    resolved = await lookup(u.hostname)
  } catch {
    throw new Error('无法解析网页域名')
  }
  const addrs = normalizeResolvedList(resolved)
  if (!addrs.length || addrs.some(addr => !addr)) throw new Error('无法解析网页域名')
  if (!addrs.every(isFakeIpAddress)) {
    for (const addr of addrs) {
      if (isPrivateHost(addr)) throw new Error('不允许访问内网地址')
    }
    return
  }
  // 198.18/15 全部命中：只有系统 DNS 明确处于 fake-IP 模式（公网探针域名也返回 fake-IP）才继续核实。
  let probe = []
  try { probe = normalizeResolvedList(await lookup('example.com')) } catch { probe = [] }
  if (!probe.length || !probe.every(isFakeIpAddress)) throw new Error('不允许访问内网地址')
  let realAddrs
  try {
    realAddrs = typeof resolvePublicHost === 'function'
      ? normalizeResolvedList(await resolvePublicHost(u.hostname))
      : await resolveHostViaDoh(u.hostname, dohFetch, external)
  } catch (e) {
    if (external && external.aborted) throw new Error('已停止')
    throw new Error('无法解析网页域名')
  }
  if (!realAddrs.length || realAddrs.some(addr => !addr)) throw new Error('无法解析网页域名')
  for (const addr of realAddrs) {
    if (isPrivateHost(addr)) throw new Error('不允许访问内网地址')
  }
}

export { isFakeIpAddress }

function redirectTarget(res, current) {
  if (!res) return ''
  const status = Number(res.status)
  if (![301, 302, 303, 307, 308].includes(status)) return ''
  const loc = res.headers && typeof res.headers.get === 'function' ? res.headers.get('location') : ''
  if (!loc) return ''
  try { return new URL(String(loc), current).toString() } catch { throw new Error('网页重定向地址无效') }
}

export async function fetchWebPage(url, { fetchImpl = globalThis.fetch, timeoutMs = 12000, maxChars = 6000, signal: external, resolveHost, resolvePublicHost, dohFetch = globalThis.fetch } = {}) {
  let u
  try { u = new URL(String(url || '').trim()) } catch { throw new Error('网页地址无效') }
  const check = target => assertPublicWebUrl(target, { resolveHost, resolvePublicHost, dohFetch, signal: external })
  await check(u)
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持打开网页')
  if (external && external.aborted) throw new Error('已停止')
  const signal = combinedSignal(timeoutMs, external)
  let current = u
  let res = null
  let finalUrl = u.toString()
  // 手动跟随跳转：每一跳都在发请求前重新检查协议、主机与 DNS 解析结果，避免公网 302 到 127.0.0.1 / 局域网。
  for (let hop = 0; hop <= 5; hop++) {
    if (external && external.aborted) throw new Error('已停止')
    await check(current)
    try {
      res = await fetchImpl(current.toString(), { method: 'GET', redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (dsh-writing-desk page fetch)', Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.2' }, signal })
    } catch (e) {
      if (external && external.aborted) throw new Error('已停止')
      throw new Error(`网页打开失败：${(e && e.message) || String(e)}`)
    }
    const next = redirectTarget(res, current)
    if (!next) break
    if (hop === 5) throw new Error('网页重定向次数过多')
    current = new URL(next)
  }
  if (!res || !res.ok) throw new Error(`网页返回 ${(res && res.status) || '错误'}`)
  try {
    const resUrl = res.url ? new URL(String(res.url)) : current
    await check(resUrl)
    finalUrl = resUrl.toString()
  } catch (e) { if (/内网|只支持|无法解析/.test(String(e && e.message))) throw e }
  const ct = String((res.headers && typeof res.headers.get === 'function' && res.headers.get('content-type')) || '')
  if (ct && !/text\/html|text\/plain|application\/xhtml/i.test(ct)) throw new Error(`这个链接不是可读网页（${ct.split(';')[0]}）`)
  let body = ''
  try { body = await res.text() } catch (e) { throw new Error(`读取网页内容失败：${(e && e.message) || String(e)}`) }
  if (body.length > 400000) body = body.slice(0, 400000)
  const page = webPageText(body, maxChars)
  return { url: finalUrl, title: page.title, text: page.text, chars: page.chars, truncated: page.truncated }
}
