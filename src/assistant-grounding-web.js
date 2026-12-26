/** 工作区助手的网页工具执行：web_search / open_webpage（仅网页搜索开关打开时可用）。 */
import { searchWeb, fetchWebPage } from './assistant-web.js'

const GROUNDING_MAX_WEB_OPENS = 3

export async function runGroundingWebSearch(g, q, deps = {}) {
  let r
  try { r = await (deps.searchWeb || searchWeb)(q, { limit: 5, ...(deps.signal ? { signal: deps.signal } : {}) }) } catch (e) { return { error: '网页搜索失败：' + ((e && e.message) || String(e)) } }
  const results = Array.isArray(r && r.results) ? r.results.slice(0, 5) : []
  g.trace.push({ kind: 'webSearch', text: `网页搜索：“${q}” → ${results.length} 条结果`, query: q, hits: results.length })
  if (!results.length) return { text: `网页搜索没有返回结果（查询：“${q}”）。` }
  const lines = results.map(item => {
    g.webSeq += 1
    const rid = 'W' + g.webSeq
    g.webResults.set(rid, { title: item.title || '', url: item.url || '', snippet: item.snippet || '' })
    return `[${rid}] ${item.title || '(无标题)'}\n${item.url}\n摘要：${item.snippet || '（无摘要）'}`
  })
  return { text: `网页搜索结果（只是线索，引用前请用 open_webpage 打开原文核对）：\n` + lines.join('\n') }
}

function sameWebUrl(a, b) {
  const norm = v => {
    try { const u = new URL(String(v || '')); u.hash = ''; return u.toString().replace(/\/$/, '') } catch { return String(v || '').trim().replace(/\/$/, '') }
  }
  return !!a && !!b && norm(a) === norm(b)
}

export async function runGroundingOpenWebPage(g, args, deps = {}) {
  if (!g.webSearch) return { error: '网页搜索开关未开启，不能打开网页。' }
  let url = String((args && (args.url || args.link)) || '').trim()
  const ridArg = String((args && (args.result_id ?? args.id)) || '').trim().toUpperCase()
  if (!url && ridArg) {
    const hit = g.webResults.get(ridArg)
    if (!hit) return { error: `没有找到网页结果 ${ridArg}，请先 web_search 或直接传 url。` }
    url = hit.url
  }
  if (!url) return { error: 'open_webpage 需要 url 或 result_id（如 W1）。' }
  // 同一轮已经打开过同一网页：复用已有 [W#]，不重复联网、不重复占次数。
  const opened = g.webRefs.find(r => sameWebUrl(r.url, url))
  if (opened) {
    g.stats.webRefs = g.webRefs.length
    return { text: `[${opened.ref}] 网页《${opened.title}》 ${opened.url}（外部网页，不是项目来源；引用请用 [${opened.ref}]）\n${opened.excerpt}${opened.excerpt.length >= 2000 ? '\n（网页较长，这是前 2000 字摘录。）' : ''}` }
  }
  if (g.stats.webOpens >= GROUNDING_MAX_WEB_OPENS) return { error: `本轮打开网页已达上限（${GROUNDING_MAX_WEB_OPENS} 次）。` }
  let page
  try { page = await (deps.fetchWebPage || fetchWebPage)(url, { maxChars: 5000, ...(deps.signal ? { signal: deps.signal } : {}) }) } catch (e) { return { error: (e && e.message) || String(e) } }
  const existing = g.webRefs.find(r => sameWebUrl(r.url, page.url))
  let ref = existing || null
  if (!ref) {
    // 与 web_search 共用同一个全局递增序号：若打开的是搜索结果里的某一条，沿用它的 W#（同一条线索 / 网页同一编号）；
    // 其余情况分配新的全局 W#，保证不同网页绝不重号。
    let wid = ''
    if (ridArg && !g.webRefs.some(r => r.ref === ridArg)) wid = ridArg
    else { g.webSeq += 1; wid = 'W' + g.webSeq }
    ref = { ref: wid, url: page.url, title: page.title || url, excerpt: (page.text || '').slice(0, 2000) }
    g.webRefs.push(ref)
    const maxSeq = /^W(\d+)$/i.exec(wid)
    if (maxSeq) g.webSeq = Math.max(g.webSeq, Number(maxSeq[1]))
  }
  g.stats.webOpens += 1
  g.stats.webRefs = g.webRefs.length
  g.trace.push({ kind: 'web', text: `打开网页《${ref.title}》 · ${page.chars} 字`, url: ref.url, title: ref.title, chars: page.chars, cite: ref.ref })
  return { text: `[${ref.ref}] 网页《${ref.title}》 ${ref.url}（外部网页，不是项目来源；引用请用 [${ref.ref}]）\n${(page.text || '').slice(0, 2000)}${page.truncated ? '\n（网页较长，这是前 2000 字摘录。）' : ''}` }
}
