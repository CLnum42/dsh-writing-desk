/**
 * AI 统稿增量缓存与长书分批测试（POST /projects/:id/audit）：
 * 1. 首次扫描：受预算限制只扫前 3 章，第 4 章标记待下次（hasMore）；
 * 2. 继续扫描：前 3 章复用缓存（不再调用模型），只补扫第 4 章；
 * 3. 全部覆盖后再跑：0 次局部模型调用，问题仍从缓存返回；
 * 4. 改一章正文：只重扫该章，其他章复用缓存；改模型 → 全部重扫；
 * 5. 缓存落盘 audit-cache.json；AI 偏好（术语表）变化会让相关缓存失效。
 */
import http from 'node:http'
import fs from 'node:fs'
import * as plugin from '../index.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + extra : ''))
  passed++
  console.log('ok:', name)
}

const localCalls = []
let llmModel = ''
let failLocalOnce = false
const fakeCtx = {
  llm: {
    listProviders: () => [{ id: 'mock', name: 'Mock' }, { id: 'mock2', name: 'Mock2' }],
    listModels: () => [{ id: 'mock-fast', name: 'Mock Fast' }, { id: 'mock-pro', name: 'Mock Pro' }],
    async *stream(options) {
      const userText = options && options.messages && options.messages[0] && options.messages[0].content && String(options.messages[0].content[0].text || '')
      const system = String((options && options.system) || '')
      llmModel = String((options && options.model) || '')
      let text = '{"issues":[]}'
      if (userText.includes('【全文检查：本章局部扫描】')) {
        const title = (userText.match(/【本章】[^\n]*?([\u4e00-\u9fff]+)/) || [])[1] || ''
        const draft = (userText.split('【本章正文】\n')[1] || '').split('\n\n【输出】')[0] || ''
        localCalls.push({ title, model: llmModel, system, prompt: userText })
        if (failLocalOnce) { failLocalOnce = false; throw new Error('模拟局部扫描失败') }
        if (/【本章】[^\n]*第一章/.test(userText)) {
          const quote = draft.split('。')[0] + '。'
          text = JSON.stringify({ issues: [{ category: 'terminology', quote, problem: '术语写法不统一', suggestion: '全文统一为同一写法' }] })
        }
      }
      for (const ch of text.match(/[\s\S]{1,80}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
      yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
    },
  },
  effect(fn) { return fn() },
  inject(services, fn) { fn({ effect: f => f(), webServer: { register: r => { route = r; return () => {} } } }) },
}
let route = null
const dataDir = '/tmp/wd-audit-cache-data'
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })
for (const suffix of ['.git-settings.json', '.backup-settings.json']) fs.rmSync(dataDir + suffix, { force: true })
plugin.apply(fakeCtx, { dataDir, zoteroMcpUrl: 'http://127.0.0.1:23120/mcp' })
const server = http.createServer((req, res) => { route.handler(req, res) })
await new Promise(r => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}/api/writing-desk`
async function J(method, p, body) {
  const res = await fetch(base + p, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  const json = await res.json().catch(() => null)
  return { status: res.status, json }
}
const filler = '这是一段用于触发篇幅预算的正文内容，讨论翻译研究中的典型问题与研究方法。'
function bigDraft(tag) { return `${tag}需要统一的术语写法。` + filler.repeat(Math.ceil(17000 / filler.length)) }
const body = { provider: 'mock', model: 'mock-fast' }

try {
  const created = await J('POST', '/projects', { name: '统稿缓存测试' })
  const pid = created.json.project.id
  const chapters = ['第一章', '第二章', '第三章', '第四章'].map((t, i) => ({ id: 'ch' + (i + 1), title: t, draft: bigDraft(t), children: [] }))
  await J('PUT', `/projects/${pid}/outline`, { chapters })

  /* 1. 首次扫描：3 章新扫 + 第 4 章待下次 */
  localCalls.length = 0
  const r1 = await J('POST', `/projects/${pid}/audit`, body)
  check('首次扫描成功', r1.status === 200 && r1.json.issues && r1.json.coverage, JSON.stringify(r1.json).slice(0, 300))
  check('长书分批：首次只扫描 3 章，第 4 章标记待下次', r1.json.coverage.freshChapters === 3 && r1.json.coverage.cachedChapters === 0 && r1.json.coverage.deferredChapters === 1 && r1.json.coverage.hasMore === true && r1.json.coverage.scannedChapters === 3 && r1.json.coverage.totalChapters === 4 && r1.json.coverage.deferredChapterIds.join() === 'ch4', JSON.stringify(r1.json.coverage))
  check('缓存元信息：hits=0 / misses=3 / deferred=1', r1.json.cache && r1.json.cache.hits === 0 && r1.json.cache.misses === 3 && r1.json.cache.deferred === 1 && r1.json.cache.hasMore === true, JSON.stringify(r1.json.cache))
  check('只对 3 章调用局部模型 + 1 次跨章模型', localCalls.length === 3 && localCalls.map(c => c.title).join() === '第一章,第二章,第三章', localCalls.map(c => c.title).join())
  check('第一章问题正常产出并带合法引文', r1.json.issues.some(i => i.category === 'terminology' && i.chapterId === 'ch1' && i.quote === '第一章需要统一的术语写法。'), JSON.stringify(r1.json.issues[0]))
  const cacheDir = fs.readdirSync(`${dataDir}/projects`, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.name.startsWith('.'))
    .map(e => `${dataDir}/projects/${e.name}`)
    .find(d => { try { return JSON.parse(fs.readFileSync(`${d}/project.json`, 'utf8')).id === pid } catch { return false } })
  const cachePath = `${cacheDir}/audit-cache.json`
  check('缓存已落盘 audit-cache.json（含 3 章条目）', fs.existsSync(cachePath) && Object.keys(JSON.parse(fs.readFileSync(cachePath, 'utf8')).entries).sort().join() === 'ch1,ch2,ch3', fs.existsSync(cachePath) ? Object.keys(JSON.parse(fs.readFileSync(cachePath, 'utf8')).entries).join() : 'missing')

  /* 2. 继续扫描：只补扫第 4 章 */
  localCalls.length = 0
  const r2 = await J('POST', `/projects/${pid}/audit`, body)
  check('继续扫描：复用 3 章缓存 + 新扫第 4 章，待下次清零', r2.status === 200 && r2.json.coverage.freshChapters === 1 && r2.json.coverage.cachedChapters === 3 && r2.json.coverage.deferredChapters === 0 && r2.json.coverage.hasMore === false && r2.json.coverage.scannedChapters === 4, JSON.stringify(r2.json.coverage))
  check('继续扫描：模型只被调用 1 次（第 4 章）', localCalls.length === 1 && localCalls[0].title === '第四章', localCalls.map(c => c.title).join())
  check('缓存复用的问题仍保留（第一章术语问题）', r2.json.issues.some(i => i.chapterId === 'ch1' && i.category === 'terminology'))

  /* 3. 全部命中缓存：0 次局部调用 */
  localCalls.length = 0
  const r3 = await J('POST', `/projects/${pid}/audit`, body)
  check('全量重跑：0 次局部模型调用，4 章全部复用缓存', r3.status === 200 && localCalls.length === 0 && r3.json.coverage.cachedChapters === 4 && r3.json.coverage.freshChapters === 0 && r3.json.cache.hits === 4 && r3.json.cache.misses === 0, JSON.stringify({ calls: localCalls.length, cache: r3.json.cache }))
  check('缓存问题与首次一致', r3.json.issues.filter(i => i.category === 'terminology').length === 1)

  /* 4. 改第二章：只重扫第二章 */
  const cur = await J('GET', `/projects/${pid}/outline`)
  cur.json.chapters[1].draft += '\n\n新增一段文字。'
  await J('PUT', `/projects/${pid}/outline`, { chapters: cur.json.chapters })
  localCalls.length = 0
  const r4 = await J('POST', `/projects/${pid}/audit`, body)
  check('改一章正文：只重扫该章，其余 3 章复用缓存', localCalls.length === 1 && localCalls[0].title === '第二章' && r4.json.coverage.freshChapters === 1 && r4.json.coverage.cachedChapters === 3, JSON.stringify({ calls: localCalls.map(c => c.title), cov: r4.json.coverage }))
  check('未改动章节的缓存问题不受影响（第一章术语问题仍在）', r4.json.issues.some(i => i.chapterId === 'ch1' && i.category === 'terminology'))

  /* 5. 换模型：缓存键变化，全部重扫 */
  localCalls.length = 0
  const r5 = await J('POST', `/projects/${pid}/audit`, { provider: 'mock2', model: 'mock-pro' })
  check('切换模型：缓存全部失效（3 章新扫 + 1 章待下次）', r5.status === 200 && localCalls.length === 3 && localCalls.every(c => c.model === 'mock-pro') && r5.json.coverage.freshChapters === 3 && r5.json.coverage.cachedChapters === 0 && r5.json.coverage.deferredChapters === 1, JSON.stringify({ calls: localCalls.length, cov: r5.json.coverage }))
  const r5b = await J('POST', `/projects/${pid}/audit`, { provider: 'mock2', model: 'mock-pro' })
  check('新模型继续扫描完成第 4 章', r5b.status === 200 && r5b.json.coverage.cachedChapters === 3 && r5b.json.coverage.freshChapters === 1 && r5b.json.coverage.hasMore === false)

  /* 6. AI 偏好（术语表）变化：带术语表的 system 变化 → 旧缓存全部失效 */
  await J('PATCH', `/projects/${pid}`, { terminology: [{ term: '翻译研究', variants: ['翻绎研究'] }] })
  localCalls.length = 0
  const r6 = await J('POST', `/projects/${pid}/audit`, { provider: 'mock2', model: 'mock-pro' })
  check('术语表变化后：缓存失效并重新扫描，system 带术语表偏好', localCalls.length === 3 && localCalls.every(c => c.system.includes('翻译研究')) && r6.json.coverage.cachedChapters === 0 && r6.json.coverage.freshChapters === 3, JSON.stringify({ calls: localCalls.length, cov: r6.json.coverage }))

  /* 7. 局部失败不写坏缓存：失败章节下次仍会重试 */
  const r7a = await J('POST', `/projects/${pid}/audit`, { provider: 'mock2', model: 'mock-pro' })
  check('补完第 4 章后全部覆盖', r7a.status === 200 && r7a.json.coverage.hasMore === false && r7a.json.coverage.cachedChapters === 3 && r7a.json.coverage.freshChapters === 1)
  const cur2 = await J('GET', `/projects/${pid}/outline`)
  cur2.json.chapters[3].draft += '\n\n再改第四章。'
  await J('PUT', `/projects/${pid}/outline`, { chapters: cur2.json.chapters })
  failLocalOnce = true
  const r7b = await J('POST', `/projects/${pid}/audit`, { provider: 'mock2', model: 'mock-pro' })
  check('局部扫描失败：记 warning，不影响其他章节缓存', r7b.status === 200 && r7b.json.warnings.some(w => w.includes('局部扫描失败')) && r7b.json.coverage.cachedChapters === 3, JSON.stringify(r7b.json.warnings))
  const r7c = await J('POST', `/projects/${pid}/audit`, { provider: 'mock2', model: 'mock-pro' })
  check('失败章节未被写入缓存：下次重跑会重新扫描并成功', r7c.status === 200 && r7c.json.coverage.freshChapters === 1 && r7c.json.warnings.length === 0, JSON.stringify({ cov: r7c.json.coverage, w: r7c.json.warnings }))
} finally {
  await new Promise(r => server.close(r))
}

console.log(`\nai audit cache ok（${passed} 项）`)
