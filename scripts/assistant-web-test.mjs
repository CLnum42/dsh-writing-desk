/** P4 外部网页检索：Bing RSS 解析 + 搜索请求边界（不依赖外网：注入假 fetch）。 */
import { parseBingRss, searchWeb, fetchWebPage, isPrivateHost, WEB_SEARCH_PROVIDER } from '../src/assistant-web.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>查询：翻译研究</title>
<item><title>网页 A &amp; 学术写作</title><link>https://example.org/a?x=1&amp;y=2</link><description>&lt;b&gt;摘要&lt;/b&gt;  A &amp; B</description></item>
<item><title>网页 B</title><link>https://example.org/b</link><description>第二条摘要</description></item>
<item><title>网页 A 重复</title><link>https://example.org/a?x=1&amp;y=2</link><description>重复链接不重复出</description></item>
<item><title>没有链接</title><description>skip</description></item>
<item><title>网页 C</title><link>https://example.org/c</link><description>第三条摘要</description></item>
</channel></rss>`

{
  const r = parseBingRss(xml, 2)
  check('Bing RSS 解析：取 title / link / snippet、解码 HTML 实体、去重并遵守 limit', r.length === 2
    && r[0].title === '网页 A & 学术写作' && r[0].url === 'https://example.org/a?x=1&y=2'
    && r[0].snippet.includes('摘要') && r[1].url === 'https://example.org/b')
  check('Bing RSS 解析：description 内标签去掉，无合法 https 链接的条目跳过', parseBingRss(xml, 5).length === 3 && !r[0].snippet.includes('<b>'))
  check('Bing RSS 解析：空 / 非 RSS 不抛错，返回空数组', parseBingRss('', 5).length === 0 && parseBingRss('<html></html>', 5).length === 0)
}

{
  let seen = null
  const fakeFetch = async (url, opts) => {
    seen = { url, opts }
    return { ok: true, status: 200, text: async () => xml }
  }
  const r = await searchWeb(' 翻译研究 ', { limit: 2, fetchImpl: fakeFetch })
  check('searchWeb：只把查询词编码进 Bing RSS URL，带 UA / 超时信号，返回 provider / results',
    r.query === '翻译研究' && r.provider === WEB_SEARCH_PROVIDER && r.results.length === 2
      && seen.url.includes('bing.com/search') && seen.url.includes('format=rss') && seen.url.includes(encodeURIComponent('翻译研究'))
      && seen.opts && seen.opts.headers && seen.opts.headers['User-Agent'])
}

{
  let threw = ''
  try { await searchWeb('  ', { fetchImpl: async () => { throw new Error('should not call') } }) } catch (e) { threw = e.message }
  check('searchWeb：空查询在发请求前拒绝', threw.includes('请输入检索关键词'))
  let threw2 = ''
  try { await searchWeb('x'.repeat(201), { fetchImpl: async () => { throw new Error('should not call') } }) } catch (e) { threw2 = e.message }
  check('searchWeb：查询超过 200 字拒绝', threw2.includes('最多 200 字'))
  let threw3 = ''
  try { await searchWeb('abc', { fetchImpl: async () => ({ ok: false, status: 503 }) }) } catch (e) { threw3 = e.message }
  check('searchWeb：服务返回非 2xx 时不吞错', threw3.includes('503'))
  let threw4 = ''
  try { await searchWeb('abc', { fetchImpl: async () => { throw new Error('ECONNREFUSED') } }) } catch (e) { threw4 = e.message }
  check('searchWeb：网络异常被包装为可读错误', threw4.includes('外部检索请求失败') && threw4.includes('ECONNREFUSED'))
}

const publicHost = async () => [{ address: '93.184.216.34', family: 4 }]

{
  // 内网 / 保留地址判断：IPv4 私网、CGNAT、IPv4-mapped IPv6、link-local 均拦截；公网放行。
  check('内网判断：私网 / 回环 / CGNAT / IPv4-mapped IPv6 / .local 均拦截',
    isPrivateHost('127.0.0.1') && isPrivateHost('10.0.0.1') && isPrivateHost('172.20.0.1')
      && isPrivateHost('192.168.1.1') && isPrivateHost('100.64.0.1') && isPrivateHost('198.18.0.1')
      && isPrivateHost('169.254.1.1') && isPrivateHost('::1') && isPrivateHost('::ffff:127.0.0.1')
      && isPrivateHost('::ffff:c0a8:101') && isPrivateHost('fe80::1') && isPrivateHost('fd00::1')
      && isPrivateHost('printer.local') && isPrivateHost('localhost.')
      && !isPrivateHost('8.8.8.8') && !isPrivateHost('example.org'))
  check('内网判断：IPv4 兼容型 / NAT64 / 6to4 等 IPv6 内嵌私网地址也拦截，公网 IPv6 放行',
    isPrivateHost('::127.0.0.1') && isPrivateHost('::7f00:1') && isPrivateHost('::a00:1')
      && isPrivateHost('64:ff9b::7f00:1') && isPrivateHost('2002:7f00:1::1') && isPrivateHost('[::127.0.0.1]')
      && !isPrivateHost('2606:4700::1111') && !isPrivateHost('2001:4860:4860::8888'))
}

{
  // 公网 302 跳转到 127.0.0.1：必须在第二跳发请求前拒绝（不能先发出去再检查最终地址）。
  const calls = []
  const fakeFetch = async url => {
    calls.push(String(url))
    return { ok: false, status: 302, headers: { get: key => String(key).toLowerCase() === 'location' ? 'http://127.0.0.1/admin' : '' } }
  }
  let err = ''
  try { await fetchWebPage('https://example.org/start', { fetchImpl: fakeFetch, resolveHost: publicHost }) } catch (e) { err = e.message }
  check('fetchWebPage：公网 302 到内网地址被拦截，且没有向内网发请求', err.includes('不允许访问内网地址') && calls.length === 1 && calls[0] === 'https://example.org/start', { err, calls })
}

{
  // 域名解析绕过：解析结果含内网地址（或全部/任一）时必须在发请求前拒绝；解析失败也不放行。
  const calls = []
  const fakeFetch = async url => { calls.push(String(url)); return { ok: true, status: 200, headers: { get: () => '' }, text: async () => 'x' } }
  let e1 = ''
  try { await fetchWebPage('https://intranet.example/page', { fetchImpl: fakeFetch, resolveHost: async () => [{ address: '127.0.0.1', family: 4 }] }) } catch (e) { e1 = e.message }
  check('fetchWebPage：域名解析到回环地址在发请求前被拦截', e1.includes('不允许访问内网地址') && calls.length === 0, { e1, calls })
  let e2 = ''
  try { await fetchWebPage('https://mixed.example/', { fetchImpl: fakeFetch, resolveHost: async () => [{ address: '93.184.216.34' }, { address: '10.0.0.8' }] }) } catch (e) { e2 = e.message }
  check('fetchWebPage：域名解析结果含任一内网地址即拦截', e2.includes('不允许访问内网地址') && calls.length === 0, { e2, calls })
  let e3 = ''
  try { await fetchWebPage('https://nx.example/', { fetchImpl: fakeFetch, resolveHost: async () => { throw new Error('ENOTFOUND') } }) } catch (e) { e3 = e.message }
  check('fetchWebPage：域名解析失败时中止请求', e3.includes('无法解析网页域名') && calls.length === 0, { e3, calls })
  let e4 = ''
  try { await fetchWebPage('http://[::127.0.0.1]/', { fetchImpl: fakeFetch }) } catch (e) { e4 = e.message }
  check('fetchWebPage：IPv4 兼容型 IPv6 回环地址直接拦截', e4.includes('不允许访问内网地址') && calls.length === 0, { e4, calls })
  let e5 = ''
  try { await fetchWebPage('http://198.18.0.5/', { fetchImpl: fakeFetch }) } catch (e) { e5 = e.message }
  check('fetchWebPage：字面量 198.18.x.x 地址仍按保留地址直接拦截', e5.includes('不允许访问内网地址') && calls.length === 0, { e5, calls })
}

{
  // fake-IP 代理 DNS（Clash / Surge 等）：公网域名全部解析到 198.18.0.0/15。
  // 防回归：确认系统 DNS 处于 fake-IP 模式并用公共 DoH 核实真实公网地址后放行；真实内网/核实失败仍拦截。
  const fakeIpResolver = async () => [{ address: '198.18.0.155', family: 4 }]
  const html = async () => ({ ok: true, status: 200, url: 'https://flk.npc.gov.cn/', headers: { get: key => String(key).toLowerCase() === 'content-type' ? 'text/html; charset=utf-8' : '' }, text: async () => '<title>法律法规</title><p>第三条 民事权益受法律保护</p>' })
  const dohPublic = async () => ({ ok: true, status: 200, json: async () => ({ Status: 0, Answer: [{ type: 1, data: '124.232.185.87' }] }) })
  const callsFake = []
  const okPage = await fetchWebPage('https://flk.npc.gov.cn/', { fetchImpl: async url => { callsFake.push(String(url)); return html() }, resolveHost: fakeIpResolver, dohFetch: dohPublic })
  check('fetchWebPage：fake-IP 代理 DNS 下经 DoH 核实公网地址后正常打开网页',
    okPage.title === '法律法规' && okPage.text.includes('第三条') && callsFake.length === 1 && callsFake[0] === 'https://flk.npc.gov.cn/', { okPage, callsFake })

  const callsPriv = []
  let errPriv = ''
  const dohPrivate = async () => ({ ok: true, status: 200, json: async () => ({ Status: 0, Answer: [{ type: 1, data: '192.168.1.20' }] }) })
  try { await fetchWebPage('https://intranet.example/', { fetchImpl: async url => { callsPriv.push(String(url)); return html() }, resolveHost: fakeIpResolver, dohFetch: dohPrivate }) } catch (e) { errPriv = e.message }
  check('fetchWebPage：fake-IP 环境下 DoH 真实解析为内网地址仍拦截且不发请求', errPriv.includes('不允许访问内网地址') && callsPriv.length === 0, { errPriv, callsPriv })

  const callsErr = []
  let errDoh = ''
  try { await fetchWebPage('https://flk.npc.gov.cn/', { fetchImpl: async url => { callsErr.push(String(url)); return html() }, resolveHost: fakeIpResolver, dohFetch: async () => { throw new Error('DoH offline') } }) } catch (e) { errDoh = e.message }
  check('fetchWebPage：fake-IP 环境下 DoH 核实失败时 fail closed，不直接放行', errDoh.includes('无法解析网页域名') && callsErr.length === 0, { errDoh, callsErr })

  const callsProbe = []
  let errProbe = ''
  const onlyTargetFake = async host => host === 'example.com' ? [{ address: '93.184.216.34', family: 4 }] : [{ address: '198.18.0.5', family: 4 }]
  try { await fetchWebPage('https://hosts-poison.example/', { fetchImpl: async url => { callsProbe.push(String(url)); return html() }, resolveHost: onlyTargetFake, resolvePublicHost: async () => ['93.184.216.34'] }) } catch (e) { errProbe = e.message }
  check('fetchWebPage：仅目标域名落在 198.18/15、探针域名正常解析（hosts 污染特征）仍按内网地址拦截', errProbe.includes('不允许访问内网地址') && callsProbe.length === 0, { errProbe, callsProbe })
}

{
  // 公网 302 到「解析为内网」的域名：第一跳正常发起，第二跳前被 DNS 校验拦截。
  const calls = []
  const resolveHost = async host => host === 'evil.example' ? [{ address: '192.168.1.10', family: 4 }] : [{ address: '93.184.216.34', family: 4 }]
  const fakeFetch = async url => {
    calls.push(String(url))
    return { ok: false, status: 302, headers: { get: key => String(key).toLowerCase() === 'location' ? 'https://evil.example/secret' : '' } }
  }
  let err = ''
  try { await fetchWebPage('https://good.example/start', { fetchImpl: fakeFetch, resolveHost }) } catch (e) { err = e.message }
  check('fetchWebPage：302 跳转到解析为内网的域名在第二跳前拦截', err.includes('不允许访问内网地址') && calls.length === 1, { err, calls })
}

{
  // 公网之间的跳转按 redirect=manual 逐跳跟随，最终使用最后一跳 URL / 正文。
  const calls = []
  const fakeFetch = async (url, opts) => {
    calls.push({ url: String(url), redirect: opts && opts.redirect })
    if (calls.length === 1) return { ok: false, status: 301, headers: { get: key => String(key).toLowerCase() === 'location' ? '/final' : '' } }
    return { ok: true, status: 200, url: 'https://example.org/final', headers: { get: key => String(key).toLowerCase() === 'content-type' ? 'text/html; charset=utf-8' : '' }, text: async () => '<title>最终页</title><p>正文 A</p>' }
  }
  const page = await fetchWebPage('https://example.org/start', { fetchImpl: fakeFetch, resolveHost: publicHost })
  check('fetchWebPage：公网跳转逐跳手动跟随（redirect=manual），返回最终地址与提取正文',
    calls.length === 2 && calls.every(c => c.redirect === 'manual') && calls[1].url === 'https://example.org/final'
      && page.url === 'https://example.org/final' && page.title === '最终页' && page.text.includes('正文 A'), { calls, page })
}

{
  // 外部 AbortSignal（用户点停止）应立即中止网页请求，不等 12 秒超时。
  const ac = new AbortController()
  ac.abort()
  let fetched = 0
  let err = ''
  try { await fetchWebPage('https://example.org/a', { fetchImpl: async () => { fetched++; return { ok: true } }, resolveHost: publicHost, signal: ac.signal }) } catch (e) { err = e.message }
  let err2 = ''
  try { await searchWeb('翻译', { fetchImpl: async () => { fetched++; return { ok: true } }, signal: ac.signal }) } catch (e) { err2 = e.message }
  check('fetchWebPage / searchWeb：已中止的信号在发请求前直接返回「已停止」', err === '已停止' && err2 === '已停止' && fetched === 0, { err, err2, fetched })
}

console.log(`\nassistant web ok（${passed} 项）`)
