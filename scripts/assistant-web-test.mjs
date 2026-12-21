/** P4 外部网页检索：Bing RSS 解析 + 搜索请求边界（不依赖外网：注入假 fetch）。 */
import { parseBingRss, searchWeb, WEB_SEARCH_PROVIDER } from '../src/assistant-web.js'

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

console.log(`\nassistant web ok（${passed} 项）`)
