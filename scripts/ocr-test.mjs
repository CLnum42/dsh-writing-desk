/**
 * 文献全文派生层 · OCR（P1）单元与集成测试。
 * 不依赖本机是否装了 poppler / qpdf：pdftotext 与 qpdf 都走假可执行文件；
 * DeepSeek OCR 用本机 127.0.0.1 上的假服务端（真实 HTTP + multipart），覆盖：
 *   设置存取与脱敏 / 确认门（needsConfirm 不发起网络请求）/ 多批拆分与页序拼回 / billedPages / page_count 累加 /
 *   gateway_timeout_error 对半拆批 / 429 退避 / 402 立即中止（消息脱敏）/ 取消不重试 / 断点续跑只补缺失批次 /
 *   finish_reason:'length' → incompletePages / 标记清洗与 rich_layout 两栏重排 / 并发上限 / 探活 / 1000 页上限。
 */
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'

const tmp = '/tmp/wd-ocr-test'
fs.rmSync(tmp, { recursive: true, force: true })
fs.mkdirSync(tmp, { recursive: true })
const binDir = path.join(tmp, 'bin')
fs.mkdirSync(binDir, { recursive: true })

/* 假 pdftotext：按文件里的 WDPAGES:N 输出 N 页空页（探测为「文字层不足」）；SCANNED 输出 2 页空页 */
const fakePdftotext = path.join(binDir, 'fake-pdftotext')
fs.writeFileSync(fakePdftotext, `#!/bin/sh
FILE="$3"
if grep -aq 'TEXTLAYER:' "$FILE" 2>/dev/null; then
  N=$(grep -ao 'TEXTLAYER:[0-9]*' "$FILE" | head -1 | cut -d: -f2)
  i=1
  while [ "$i" -le "$N" ]; do
    printf '第 %s 页 这是一段足够长的文字层正文，用来通过文字层探测的阈值要求，并且包含足够多的汉字与标点符号，确保平均每页字符数超过一百二十个字符的下限，这样才会被判定为有文字层的 PDF 文档，供文字层质量不佳时改用 OCR 重新识别的测试使用。补充说明：这段附加文字用于确保每页字符总数稳定超过探测阈值，便于测试有文字层 PDF 改走 OCR 的完整流程。' "$i"
    printf '\\f'
    i=$((i+1))
  done
  exit 0
fi
if grep -aq 'WDPAGES:' "$FILE" 2>/dev/null; then
  N=$(grep -ao 'WDPAGES:[0-9]*' "$FILE" | head -1 | cut -d: -f2)
else
  N=2
fi
i=1
while [ "$i" -le "$N" ]; do printf '\\f'; i=$((i+1)); done
exit 0
`, { mode: 0o755 })

/* 假 qpdf：qpdf src --pages src a-b -- out → 写出带 SLICE:a-b 标记的文件（假 OCR 服务端据此知道批次页码范围） */
const fakeQpdf = path.join(binDir, 'fake-qpdf')
fs.writeFileSync(fakeQpdf, `#!/bin/sh
RANGE="$4"
OUT="$6"
printf 'SLICE:%s\\n' "$RANGE" > "$OUT"
exit 0
`, { mode: 0o755 })

/* 假 tesseract / 假 pdftoppm：本机 OCR（P2）测试用。pdftoppm 把 "PAGE n" 写进 .png，tesseract 把它读成正文 */
const fakeTesseract = path.join(binDir, 'fake-tesseract')
fs.writeFileSync(fakeTesseract, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "tesseract 5.3.4-fake"; exit 0; fi
if [ "$1" = "--list-langs" ]; then printf 'List of available languages in "/fake/tessdata/" (3):\\nchi_sim\\neng\\nosd\\n'; exit 0; fi
if [ "$2" = "stdout" ]; then
  P=$(cat "$1" 2>/dev/null)
  printf '本机识别正文 %s\\n第二行内容。\\n' "$P"
  exit 0
fi
exit 1
`, { mode: 0o755 })
const fakePdftoppm = path.join(binDir, 'fake-pdftoppm')
fs.writeFileSync(fakePdftoppm, `#!/bin/sh
if [ "$1" = "-v" ]; then echo "pdftoppm version 24.02.0-fake" >&2; exit 0; fi
PAGE="1"
OUT=""
while [ $# -gt 0 ]; do
  case "$1" in
    -f) PAGE="$2"; shift 2;;
    -l) shift 2;;
    -r) shift 2;;
    -png|-singlefile) shift;;
    *) OUT="$1"; shift;;
  esac
done
printf 'PAGE %s' "$PAGE" > "$OUT.png"
exit 0
`, { mode: 0o755 })

const zoteroDir = path.join(tmp, 'zotero')
process.env.PDFTOTEXT_PATH = fakePdftotext
process.env.QPDF_PATH = fakeQpdf
process.env.TESSERACT_PATH = fakeTesseract
process.env.PDFTOPPM_PATH = fakePdftoppm
process.env.WRITING_DESK_ZOTERO_DATA_DIR = zoteroDir
delete process.env.DEEPSEEK_API_KEY

const { createStore } = await import('../src/store.js')
const Ft = await import('../src/fulltext/index.js')
const FtStore = await import('../src/fulltext/store.js')
const OcrSettings = await import('../src/fulltext/ocr-settings.js')
const OcrQueue = await import('../src/fulltext/queue.js')
const DeepseekOcr = await import('../src/fulltext/deepseek-ocr.js')

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

/* ── 假 DeepSeek OCR 服务端 ── */
const srv = {
  mode: 'ok', calls: [], active: 0, maxActive: 0, apiKey: 'sk-test-key-1234567890abcd',
  delayMs: 0, reset(mode) { this.mode = mode; this.calls = []; this.active = 0; this.maxActive = 0; this.delayMs = 0 },
}
function parseMultipart(buf) {
  const s = buf.toString('latin1')
  let range = null
  let m = /SLICE:(\d+)-(\d+)/.exec(s)
  if (m) range = [Number(m[1]), Number(m[2])]
  else if ((m = /WDPAGES:(\d+)/.exec(s))) range = [1, Number(m[1])]
  const purpose = /rich_layout_recognition/.test(s) ? 'rich_layout_recognition' : 'text_recognition'
  return { range, purpose }
}
function pageText(purpose, g) {
  if (purpose === 'rich_layout_recognition' && g === 1) {
    return '<｜box｜>[[40,100,480,160]]<｜/box｜>Left A<｜box｜>[[40,200,480,260]]<｜/box｜>Left B<｜box｜>[[540,100,980,160]]<｜/box｜>Right C<｜box｜>[[540,200,980,260]]<｜/box｜>Right D'
  }
  return `OCRp${g} mark_cn_${g} ocr-unique-p${g} <｜ref｜>p${g}title<｜/ref｜> <｜box｜>[[10,10,90,30]]<｜/box｜>`
}
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(body)
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  if (req.method === 'GET' && (url.pathname === '/models' || url.pathname === '/v1/models')) {
    if (req.headers.authorization === `Bearer ${srv.apiKey}`) return sendJson(res, 200, { object: 'list', data: [{ id: 'deepseek-ocr' }] })
    return sendJson(res, 401, { error: { message: 'Authentication Fails', type: 'authentication_error' } })
  }
  if (req.method !== 'POST' || url.pathname !== '/v1/tools/ocr') return sendJson(res, 404, { error: { message: 'not found' } })
  const chunks = []
  req.on('data', c => chunks.push(c))
  req.on('end', async () => {
    const body = Buffer.concat(chunks)
    const auth = req.headers.authorization || ''
    const { range, purpose } = parseMultipart(body)
    const call = { range, purpose, auth, path: url.pathname }
    srv.calls.push(call)
    srv.active += 1
    srv.maxActive = Math.max(srv.maxActive, srv.active)
    let closed = false
    let finished = false
    res.on('close', () => { if (!res.writableEnded) closed = true })
    const finish = () => { if (!finished) { finished = true; srv.active -= 1 } }
    const respond = obj => { if (closed || res.destroyed) { finish(); return } finish(); sendJson(res, 200, obj) }
    try {
      if (auth !== `Bearer ${srv.apiKey}`) { finish(); return sendJson(res, 401, { error: { message: 'invalid api key ' + auth, code: 'auth_error' } }) }
      if (!range) { finish(); return sendJson(res, 400, { error: { message: '缺少可识别的 PDF 页范围', code: 'invalid_request_error' } }) }
      const [a, b] = range
      const count = b - a + 1
      const mode = srv.mode
      if (mode === '402') { finish(); return sendJson(res, 402, { error: { message: '余额不足，请充值', code: 'insufficient_balance' } }) }
      if (mode === '402-leak') { finish(); return sendJson(res, 402, { error: { message: `余额不足（key=${srv.apiKey}）`, code: 'insufficient_balance' } }) }
      if (mode === '429-once' && srv.calls.filter(c => c.range && c.range[0] === a).length === 1) { finish(); return sendJson(res, 429, { error: { message: 'Rate limit reached', code: 'rate_limit_exceeded' } }) }
      if (mode === 'timeout-big' && count >= 4) { finish(); return sendJson(res, 200, { error: { message: 'gateway timeout', code: 'gateway_timeout_error' } }) }
      if (mode === 'timeout-page2' && a <= 2 && 2 <= b) { finish(); return sendJson(res, 504, { error: { message: 'gateway timeout', code: 'gateway_timeout_error' } }) }
      if (mode === 'slow') {
        srv.delayMs = 120
        await new Promise(r => setTimeout(r, srv.delayMs))
        if (closed || res.destroyed) { finish(); return }
      }
      const pages = []
      for (let g = a; g <= b; g++) {
        pages.push({
          index: g - a,
          text: pageText(purpose, g),
          finish_reason: mode === 'length' && g === 2 ? 'length' : 'stop',
        })
      }
      respond({ id: 'ocr-' + srv.calls.length, object: 'ocr.result', created: 1766400000, purpose, page_count: count, pages, usage: { total_tokens: 100 } })
    } catch (e) {
      finish()
      sendJson(res, 500, { error: { message: String(e && e.message || e), code: 'server_error' } })
    }
  })
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const baseUrl = `http://127.0.0.1:${server.address().port}`

function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }
async function waitJob(jobId, timeoutMs = 8000) {
  const t0 = Date.now()
  for (;;) {
    const j = OcrQueue.getJob(store.dataDir, jobId)
    if (j && j.state !== 'running') return OcrQueue.publicJob(j)
    if (Date.now() - t0 > timeoutMs) throw new Error('等待 OCR 任务超时：' + jobId + ' state=' + (j && j.state) + ' calls=' + srv.calls.length + ' active=' + srv.active + ' ' + JSON.stringify(srv.calls.map(c=>c.range)))
    await sleep(15)
  }
}

/* ── 夹具 ── */
const dataDir = path.join(tmp, 'data')
const store = createStore(dataDir)
const pid = 'p_ocr'
store.createProject({ id: pid, name: 'OCR 测试', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })

function putStorage(key, filename, content) {
  const dir = path.join(zoteroDir, 'storage', key)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, filename), content)
}
const makeRef = (key, attKey, file, pages) => {
  putStorage(attKey, file, `WDPAGES:${pages}\n`)
  return { key, title: `扫描文献 ${key}`, attachments: [{ key: attKey, filename: file, contentType: 'application/pdf' }], pdfKey: attKey }
}
const refs = [
  makeRef('REFA', 'ATTOCRA', 'scan-a.pdf', 12),   // 多批：batchPages 5 → 3 批
  makeRef('REFB', 'ATTOCRB', 'scan-b.pdf', 5),    // 单批
  makeRef('REFC', 'ATTOCRC', 'scan-c.pdf', 10),   // 两批
  makeRef('REFD', 'ATTOCRD', 'scan-d.pdf', 7),    // 两批（时间超时/并发用）
  makeRef('REFE', 'ATTOCRE', 'scan-e.pdf', 1001), // 超上限
  makeRef('REFF', 'ATTOCRF', 'scan-f.pdf', 3),    // 单批（402 / 429 / length / rich 用）
]
store.saveRefs(pid, refs)
const effRefs = () => store.getEffectiveRefs(pid)
const targetOf = attKey => Ft.findProjectAttachment(effRefs(), attKey)

/* ── 1. 设置存取与脱敏 ── */
{
  const def = Ft.getOcrSettings(store)
  check('默认设置为「自动（本机优先）」，无 Key', def.engine === 'auto' && def.hasKey === false && def.keyMasked === '' && def.batchPages === 24 && def.concurrency === 2 && def.confirmMode === 'each', def)
  const saved = Ft.updateOcrSettings(store, { engine: 'deepseek', apiKey: srv.apiKey, baseUrl, batchPages: 5, concurrency: 2 })
  check('保存后安全视图带掩码、不含明文 Key', saved.hasKey === true && saved.keyMasked === 'sk-…abcd' && !JSON.stringify(saved).includes(srv.apiKey) && saved.engine === 'deepseek', saved)
  const rawFile = fs.readFileSync(OcrSettings.ocrSettingsFile(dataDir), 'utf8')
  check('Key 落盘在 <dataDir>.ocr-settings.json 且文件权限 0600', rawFile.includes(srv.apiKey) && (fs.statSync(OcrSettings.ocrSettingsFile(dataDir)).mode & 0o777) === 0o600)
  check('batchPages / concurrency 越界会被夹到 5–50 / 1–4', Ft.updateOcrSettings(store, { batchPages: 999, concurrency: 99 }).batchPages === 50 && Ft.getOcrSettings(store).concurrency === 4)
  let bad = 0
  try { Ft.updateOcrSettings(store, { engine: 'bogus-engine' }) } catch (e) { bad = e.status }
  let badUrl = 0
  try { Ft.updateOcrSettings(store, { baseUrl: 'ftp://x' }) } catch (e) { badUrl = e.status }
  check('非法引擎 / Base URL 返回 400', bad === 400 && badUrl === 400)
  // 清空 + 环境变量兜底
  const cleared = Ft.updateOcrSettings(store, { clearKey: true })
  check('clearKey 清除 Key', cleared.hasKey === false && cleared.keyMasked === '')
  process.env.DEEPSEEK_API_KEY = 'sk-env-fallback-9999'
  const viaEnv = Ft.getOcrSettings(store)
  check('环境变量 DEEPSEEK_API_KEY 可兜底（keySource=env）', viaEnv.hasKey === true && viaEnv.keySource === 'env' && viaEnv.keyMasked === 'sk-…9999')
  delete process.env.DEEPSEEK_API_KEY
  Ft.updateOcrSettings(store, { apiKey: srv.apiKey, batchPages: 5, concurrency: 2, confirmMode: 'each', purpose: 'text_recognition' })
  check('redactOcrKey 抹掉明文与尾号', OcrSettings.redactOcrKey(`错误 key=${srv.apiKey} tail=abcd`, srv.apiKey) === '错误 key=sk-*** tail=***')
  check('估算费用：12 页 ≈ ¥0.018（1.5 元/1000 页）', OcrSettings.estimateOcrCostYuan(12) === 0.018 && OcrSettings.estimateOcrCostYuan(1000) === 1.5)
}

/* ── 2. 确认门：未确认不发任何网络请求 ── */
{
  srv.reset('ok')
  // 行内显式选引擎不受「扫描版识别策略」限制，但仍必须过确认门（不自动上传）
  Ft.updateOcrSettings(store, { engine: 'text-layer-only' })
  const ncExplicit = await Ft.extractAttachment(store, targetOf('ATTOCRB').ref, targetOf('ATTOCRB').att, { mode: 'deepseek-ocr', projectId: pid })
  check('策略=关闭时显式选云端识别 → 仍走确认门（needsConfirm，零请求）', ncExplicit.status === 'needsConfirm' && ncExplicit.pages === 5 && srv.calls.length === 0, ncExplicit)
  // 没配 Key + 显式 deepseek → 400
  Ft.updateOcrSettings(store, { engine: 'deepseek', clearKey: true })
  let e2 = null
  try { await Ft.extractAttachment(store, targetOf('ATTOCRB').ref, targetOf('ATTOCRB').att, { mode: 'deepseek-ocr', projectId: pid }) } catch (e) { e2 = e }
  check('没配 Key 时显式 OCR → 400 提示配置', e2 && e2.status === 400 && /API Key/.test(e2.message) && srv.calls.length === 0)
  // text-layer-only 下 auto 落到扫描版 → needsOcr，零请求
  Ft.updateOcrSettings(store, { engine: 'text-layer-only', apiKey: srv.apiKey })
  const autoRes = await Ft.extractAttachment(store, targetOf('ATTOCRB').ref, targetOf('ATTOCRB').att, { mode: 'auto', projectId: pid })
  check('仅文字层 + auto 扫描版 → needsOcr 且零请求', autoRes.status === 'needsOcr' && srv.calls.length === 0)
  // auto 策略（默认）：本机 OCR 可用 → 直接入队本机识别（免费、零云端请求）；等它完成再继续
  Ft.updateOcrSettings(store, { engine: 'auto' })
  const autoLocal = await Ft.extractAttachment(store, targetOf('ATTOCRB').ref, targetOf('ATTOCRB').att, { mode: 'auto', projectId: pid })
  check('自动策略 + 本机 OCR 可用 → 扫描版直接走本机识别（不询问、零云端请求）', autoLocal.status === 'running' && autoLocal.purpose === 'tesseract' && srv.calls.length === 0, autoLocal)
  const autoLocalDone = await waitJob(autoLocal.jobId)
  check('自动策略本机识别任务完成并写入 local-ocr 全文', autoLocalDone.state === 'done' && Ft.readFulltext(store, 'ATTOCRB')?.meta.extractor === 'local-ocr' && srv.calls.length === 0, autoLocalDone)
  Ft.deleteFulltext(store, 'ATTOCRB')
  // deepseek + Key，未确认 → needsConfirm（带页数/费用/批大小），零请求
  Ft.updateOcrSettings(store, { engine: 'deepseek' })
  const nc = await Ft.extractAttachment(store, targetOf('ATTOCRA').ref, targetOf('ATTOCRA').att, { mode: 'deepseek-ocr', projectId: pid })
  check('未确认 → needsConfirm（12 页 · ¥0.018 · 5 页/批）且零请求', nc.status === 'needsConfirm' && nc.pages === 12 && nc.estYuan === 0.018 && nc.batchPages === 5 && /共 12 页/.test(nc.message) && srv.calls.length === 0, nc)
  const ncAuto = await Ft.extractAttachment(store, targetOf('ATTOCRB').ref, targetOf('ATTOCRB').att, { mode: 'auto', projectId: pid })
  check('deepseek 引擎 + auto 扫描版 → 同样 needsConfirm（不自动上传）', ncAuto.status === 'needsConfirm' && ncAuto.pages === 5 && srv.calls.length === 0)
  // 超过 1000 页 → 400
  let e4 = null
  try { await Ft.extractAttachment(store, targetOf('ATTOCRE').ref, targetOf('ATTOCRE').att, { mode: 'deepseek-ocr', confirmCloud: true, projectId: pid }) } catch (e) { e4 = e }
  check('超过 1000 页 → 400 拒绝', e4 && e4.status === 400 && /1000 页/.test(e4.message) && srv.calls.length === 0, e4 && e4.message)
  // confirmMode=project → 不用再带 confirmCloud
  Ft.updateOcrSettings(store, { confirmMode: 'project' })
  const noConfirm = await Ft.extractAttachment(store, targetOf('ATTOCRB').ref, targetOf('ATTOCRB').att, { mode: 'deepseek-ocr', projectId: pid })
  check('confirmMode=project 时不再要求 confirmCloud', noConfirm.status === 'running' && Boolean(noConfirm.jobId), noConfirm)
  const doneB = await waitJob(noConfirm.jobId)
  check('单批 5 页任务完成（1 次请求）', doneB.state === 'done' && srv.calls.length === 1 && srv.calls[0].range[0] === 1 && srv.calls[0].range[1] === 5, { doneB, calls: srv.calls })
  Ft.updateOcrSettings(store, { confirmMode: 'each' })
}

/* ── 3. 多批拆分：请求次数 = ⌈页数/batchPages⌉，页序拼回，billedPages / page_count 累加 ── */
{
  srv.reset('ok')
  const r = await Ft.extractAttachment(store, targetOf('ATTOCRA').ref, targetOf('ATTOCRA').att, { mode: 'deepseek-ocr', confirmCloud: true, projectId: pid })
  check('确认后入队 running', r.status === 'running' && r.jobId && r.pages === 12 && r.batches === 3 && srv.calls.length === 0, r)
  const stRunning = await Ft.attachmentFulltextStatus(store, targetOf('ATTOCRA').att)
  check('任务进行中（或很快结束）状态不崩', ['running', 'converted'].includes(stRunning.status), stRunning.status)
  const done = await waitJob(r.jobId)
  const ranges = srv.calls.map(c => c.range).sort((x, y) => x[0] - y[0])
  check('12 页 / 5 页一批 → 3 次请求，范围 1-5 / 6-10 / 11-12', done.state === 'done' && srv.calls.length === 3
    && JSON.stringify(ranges) === JSON.stringify([[1, 5], [6, 10], [11, 12]])
    && srv.calls.every(c => c.auth === `Bearer ${srv.apiKey}` && c.purpose === 'text_recognition'), ranges)
  const doc = Ft.readFulltext(store, 'ATTOCRA')
  const pages = FtStore.readPages(dataDir, 'ATTOCRA')
  check('页序拼回正确（第 1..12 页文本与页码一一对应）', pages.length === 12 && pages.every((p, i) => p.page === i + 1 && p.text.includes(`OCRp${i + 1} `)), pages.map(p => p.text.slice(0, 6)))
  check('清洗 <｜ref｜>/ <｜box｜> 标记（保留文字）', !pages[0].text.includes('｜') && pages[0].text.includes('p1title') && pages[0].text.startsWith('OCRp1 '))
  check('meta.cost.billedPages = 12、extractor=deepseek-ocr、unit=page', doc.meta.extractor === 'deepseek-ocr' && doc.meta.unit === 'page' && doc.meta.cost.billedPages === 12 && doc.meta.cost.estYuan === 0.018 && doc.meta.ocr.purpose === 'text_recognition', doc.meta)
  check('doc.md 带页码锚点（第 7 页）', doc.markdown.includes('<!-- wd:page:7 -->\nOCRp7'))
  check('成功后清掉 partial/ 进度目录', !fs.existsSync(OcrQueue.partialDir(dataDir, 'ATTOCRA')))
  const st = await Ft.attachmentFulltextStatus(store, targetOf('ATTOCRA').att)
  check('状态转为 converted', st.status === 'converted' && st.extractor === 'deepseek-ocr' && st.pages === 12)
  // 进检索：第 7 页独有词
  const { buildProjectRetrievalIndex } = await import('../src/retrieval-index.js')
  const AR = await import('../src/assistant-retrieval.js')
  const idx = buildProjectRetrievalIndex(store, pid, { useCache: false })
  const hit = AR.buildRetrievalReceipt(idx, { query: 'ocr-unique-p7', object: { kind: 'project' } })
  const item = (hit.included || []).find(x => x.sourceType === 'refFulltext' && x.excerpt.includes('ocr-unique-p7'))
  check('OCR 全文进入检索：命中第 7 页并给出页码 locator', Boolean(item) && item.sourceId === 'ATTOCRA' && item.locator.startsWith('PDF 第 7 页'), item && item.locator)
}

/* ── 4. gateway_timeout_error → 对半拆批重试 ── */
{
  srv.reset('timeout-big') // ≥4 页的批次一律返回 gateway_timeout_error；拆成两半后 ≤3 页可成功
  Ft.updateOcrSettings(store, { batchPages: 5, concurrency: 1 })
  const r = await Ft.extractAttachment(store, targetOf('ATTOCRB').ref, targetOf('ATTOCRB').att, { mode: 'deepseek-ocr', confirmCloud: true, projectId: pid })
  // ATTOCRB 之前已转换过（fresh）→ 删掉重来
  if (r.status !== 'running') {
    Ft.deleteFulltext(store, 'ATTOCRB')
    const r2 = await Ft.extractAttachment(store, targetOf('ATTOCRB').ref, targetOf('ATTOCRB').att, { mode: 'deepseek-ocr', confirmCloud: true, projectId: pid })
    const d2 = await waitJob(r2.jobId)
    check('5 页批次超时 → 拆成 2-3 与 4-5 重试成功', d2.state === 'done' && srv.calls.length === 3 && JSON.stringify(srv.calls.map(c => c.range)) === JSON.stringify([[1, 5], [1, 2], [3, 5]]), srv.calls.map(c => c.range))
    const meta = Ft.readFulltext(store, 'ATTOCRB').meta
    check('拆批后 billedPages 只累计成功响应（2+3=5，失败的大批不计费）', meta.cost.billedPages === 5 && meta.cost.estYuan === 0.0075, meta.cost)
    check('拆批后 5 页齐全', FtStore.readPages(dataDir, 'ATTOCRB').length === 5)
  }
}

/* ── 5. 拆批仍失败 → 该批记失败、其余批继续；可续跑只补缺失页 ── */
{
  Ft.deleteFulltext(store, 'ATTOCRC')
  OcrQueue.clearJobsForTest()
  srv.reset('timeout-page2') // 含第 2 页的批次（1-5）超时；拆成 1-3（含 2，仍超时 → 失败）与 4-5（ok）；6-10 ok
  const r = await Ft.extractAttachment(store, targetOf('ATTOCRC').ref, targetOf('ATTOCRC').att, { mode: 'deepseek-ocr', confirmCloud: true, projectId: pid })
  const d = await waitJob(r.jobId)
  // 1-5 批拆成 1-2（含第 2 页，仍超时 → 失败）与 3-5（成功 3 页）；6-10 批成功 5 页
  check('含超时页的批次拆完仍失败 → 任务 partial_failure，其余批继续', d.state === 'failed' && d.errorCode === 'partial_failure' && d.resumable === true && d.pagesDone === 8 && /第 1–2 页/.test(d.message), d)
  check('已成功页写入逐页进度 partial/state.json', OcrQueue.partialOf(dataDir, 'ATTOCRC')?.pagesDone === 8 && !fs.existsSync(`${FtStore.fulltextDir(dataDir, 'ATTOCRC')}/meta.json`))
  const stFail = await Ft.attachmentFulltextStatus(store, targetOf('ATTOCRC').att)
  check('状态行带 ocrJob（failed / resumable）与 ocrPartial', stFail.status === 'needsOcr' && stFail.ocrJob && stFail.ocrJob.state === 'failed' && stFail.ocrJob.resumable === true && stFail.ocrPartial?.pagesDone === 8, stFail)
  // 继续：服务器恢复正常，只补缺失页所在批次（1-5）
  srv.reset('ok')
  const need = Ft.resumeOcrJob(store, pid, effRefs(), r.jobId, { confirmCloud: false })
  check('继续任务未确认 → needsConfirm（提示剩余 2 页）', need.status === 'needsConfirm' && need.resumeFrom === 8 && /剩余 2 页/.test(need.message) && srv.calls.length === 0, need)
  const res = Ft.resumeOcrJob(store, pid, effRefs(), r.jobId, { confirmCloud: true })
  const d2 = await waitJob(res.jobId)
  check('继续成功：只发 1 次请求（批次 1-5），不重跑已完成批次', d2.state === 'done' && srv.calls.length === 1 && JSON.stringify(srv.calls[0].range) === '[1,5]', srv.calls.map(c => c.range))
  const meta = Ft.readFulltext(store, 'ATTOCRC').meta
  check('续跑后 10 页齐全，billedPages 累计（3-5 半批 3 + 6-10 批 5 + 续跑 1-5 批 5 = 13）', FtStore.readPages(dataDir, 'ATTOCRC').length === 10 && meta.cost.billedPages === 13, meta.cost)
}

/* ── 6. 429 退避重排（2s/4s/8s） ── */
{
  Ft.deleteFulltext(store, 'ATTOCRF')
  OcrQueue.clearJobsForTest()
  srv.reset('429-once')
  const waits = []
  DeepseekOcr.__setOcrSleep(async ms => { waits.push(ms) })
  const r = await Ft.extractAttachment(store, targetOf('ATTOCRF').ref, targetOf('ATTOCRF').att, { mode: 'deepseek-ocr', confirmCloud: true, projectId: pid })
  const d = await waitJob(r.jobId)
  DeepseekOcr.__setOcrSleep(null)
  check('429 → 等 2s 后重试成功', d.state === 'done' && JSON.stringify(waits) === '[2000]' && srv.calls.length === 2 && FtStore.readPages(dataDir, 'ATTOCRF').length === 3, { d, waits, calls: srv.calls.length })
}

/* ── 7. 402 → 立即中止、原样显示服务端消息、不重试、消息脱敏 ── */
{
  Ft.deleteFulltext(store, 'ATTOCRF')
  OcrQueue.clearJobsForTest()
  srv.reset('402')
  const r = await Ft.extractAttachment(store, targetOf('ATTOCRF').ref, targetOf('ATTOCRF').att, { mode: 'deepseek-ocr', confirmCloud: true, projectId: pid })
  const d = await waitJob(r.jobId)
  check('402 → failed(insufficient_balance)，消息原样「余额不足，请充值」，只请求 1 次不重试', d.state === 'failed' && d.errorCode === 'insufficient_balance' && d.message === '余额不足，请充值' && srv.calls.length === 1, { d, calls: srv.calls.length })
  srv.reset('402-leak')
  const r2 = await Ft.extractAttachment(store, targetOf('ATTOCRF').ref, targetOf('ATTOCRF').att, { mode: 'deepseek-ocr', confirmCloud: true, projectId: pid })
  const d2 = await waitJob(r2.jobId)
  check('402 消息里回显的 Key 被脱敏（不含明文/尾号）', d2.state === 'failed' && !d2.message.includes(srv.apiKey) && !d2.message.includes('abcd') && d2.message.includes('sk-***'), d2.message)
}

/* ── 8. finish_reason:'length' → quality.incompletePages，不自动重发 ── */
{
  Ft.deleteFulltext(store, 'ATTOCRF')
  OcrQueue.clearJobsForTest()
  srv.reset('length')
  const r = await Ft.extractAttachment(store, targetOf('ATTOCRF').ref, targetOf('ATTOCRF').att, { mode: 'deepseek-ocr', confirmCloud: true, projectId: pid })
  const d = await waitJob(r.jobId)
  const meta = Ft.readFulltext(store, 'ATTOCRF').meta
  check('finish_reason=length → meta.quality.incompletePages=[2] 且只请求 1 次', d.state === 'done' && JSON.stringify(meta.quality.incompletePages) === '[2]' && srv.calls.length === 1 && /可能不完整/.test(d.message), { d, q: meta.quality })
}

/* ── 9. rich_layout 两栏重排 + 标记清洗 ── */
{
  check('cleanOcrText： <｜ref｜>/<｜box｜> 去标记保留文字', DeepseekOcr.cleanOcrText('<｜ref｜>Title<｜/ref｜> body <｜box｜>[[1,2,3,4]]<｜/box｜>end') === 'Title body end', DeepseekOcr.cleanOcrText('<｜ref｜>Title<｜/ref｜> body <｜box｜>[[1,2,3,4]]<｜/box｜>end'))
  const raw = '<｜box｜>[[40,100,480,160]]<｜/box｜>Left A <｜box｜>[[40,200,480,260]]<｜/box｜>Left B <｜box｜>[[540,100,980,160]]<｜/box｜>Right C <｜box｜>[[540,200,980,260]]<｜/box｜>Right D'
  const rich = DeepseekOcr.cleanOcrText(raw, 'rich_layout_recognition')
  check('rich_layout：两栏按 左栏 A/B → 右栏 C/D 重排', rich === 'Left A\n\nLeft B\n\nRight C\n\nRight D', rich)
  const plain = DeepseekOcr.cleanOcrText(raw, 'text_recognition')
  check('text_recognition：保持原顺序只去标记', plain === 'Left A Left B Right C Right D', plain)
  // 端到端：rich_layout_recognition 设置会传给服务端并在批次里生效
  Ft.deleteFulltext(store, 'ATTOCRF')
  OcrQueue.clearJobsForTest()
  srv.reset('ok')
  Ft.updateOcrSettings(store, { purpose: 'rich_layout_recognition' })
  const r = await Ft.extractAttachment(store, targetOf('ATTOCRF').ref, targetOf('ATTOCRF').att, { mode: 'deepseek-ocr', confirmCloud: true, projectId: pid })
  const d = await waitJob(r.jobId)
  const p1 = FtStore.readPages(dataDir, 'ATTOCRF')[0]
  check('rich_layout 端到端：purpose 上传且第 1 页重排落地', d.state === 'done' && srv.calls[0].purpose === 'rich_layout_recognition' && p1.text.startsWith('Left A\n\nLeft B\n\nRight C\n\nRight D') && Ft.readFulltext(store, 'ATTOCRF').meta.quality.mode === 'rich_layout_recognition', p1.text)
  Ft.updateOcrSettings(store, { purpose: 'text_recognition' })
}

/* ── 10. 取消：不自动重试，进度保留，可继续 ── */
{
  Ft.deleteFulltext(store, 'ATTOCRD')
  OcrQueue.clearJobsForTest()
  srv.reset('slow')
  Ft.updateOcrSettings(store, { batchPages: 5, concurrency: 1 })
  const r = await Ft.extractAttachment(store, targetOf('ATTOCRD').ref, targetOf('ATTOCRD').att, { mode: 'deepseek-ocr', confirmCloud: true, projectId: pid })
  await sleep(40)
  const c = Ft.cancelOcrJob(store, pid, r.jobId)
  check('cancel 接口返回取消标记', c.ok === true)
  const d = await waitJob(r.jobId)
  check('取消后任务 state=cancelled、不重试（请求数 ≤ 1）、resumable', d.state === 'cancelled' && srv.calls.length <= 1 && d.resumable === (d.pagesDone > 0), { d, calls: srv.calls.length })
  srv.reset('ok')
  const res = Ft.resumeOcrJob(store, pid, effRefs(), r.jobId, { confirmCloud: true })
  const d2 = await waitJob(res.jobId)
  check('取消后继续 → 补完 7 页', d2.state === 'done' && FtStore.readPages(dataDir, 'ATTOCRD').length === 7, { d2, calls: srv.calls.map(c => c.range) })
  // 归属校验
  let nf = 0
  try { Ft.cancelOcrJob(store, 'other-project', r.jobId) } catch (e) { nf = e.status }
  check('取消别的项目的任务 → 404', nf === 404)
}

/* ── 11. 并发上限：任务内 concurrency=2，同时在途不超过 2 ── */
{
  srv.reset('slow')
  Ft.deleteFulltext(store, 'ATTOCRD')
  OcrQueue.clearJobsForTest()
  Ft.updateOcrSettings(store, { batchPages: 5, concurrency: 2 })
  const r = await Ft.extractAttachment(store, targetOf('ATTOCRD').ref, targetOf('ATTOCRD').att, { mode: 'deepseek-ocr', confirmCloud: true, projectId: pid })
  const d = await waitJob(r.jobId, 10000)
  check('concurrency=2 → 同时在途 ≤ 2 且两批都完成', d.state === 'done' && srv.maxActive === 2 && srv.calls.length === 2 && FtStore.readPages(dataDir, 'ATTOCRD').length === 7, { maxActive: srv.maxActive, calls: srv.calls.length })
  Ft.updateOcrSettings(store, { concurrency: 2, batchPages: 5 })
}

/* ── 12. 探活 ── */
{
  const ok = await Ft.testOcrConnection(store)
  check('探活成功（GET /models 200）', ok.ok === true && /连接正常/.test(ok.message), ok)
  Ft.updateOcrSettings(store, { apiKey: 'sk-wrong-key-00000000' })
  const bad = await Ft.testOcrConnection(store)
  check('探活 Key 无效 → 401 提示，消息不含明文 Key', bad.ok === false && /401/.test(bad.message) && !bad.message.includes('sk-wrong-key-00000000'), bad)
  Ft.updateOcrSettings(store, { apiKey: srv.apiKey })
}

/* ── 13. 项目状态快照带 ocr 设置安全视图 ── */
{
  const snap = await Ft.projectFulltextStatus(store, effRefs(), { attachmentKey: 'ATTOCRA' })
  check('projectFulltextStatus 顶层带 ocr 安全视图（无明文 Key）', snap.ocr && snap.ocr.engine === 'deepseek' && snap.ocr.hasKey === true && !JSON.stringify(snap).includes(srv.apiKey) && snap.attachments.length === 1)
}

/* ── 14. 真 qpdf 拆批（本机有 qpdf 才跑） ── */
{
  const realQpdf = ['/opt/homebrew/bin/qpdf', '/usr/local/bin/qpdf', '/usr/bin/qpdf'].find(p => fs.existsSync(p))
  if (realQpdf) {
    // 生成最小可用的 7 页空白 PDF（每页一个 /Type /Page + 独立 Contents）
    const N = 7
    const objs = []
    objs[1] = '<< /Type /Catalog /Pages 2 0 R >>'
    const kids = []
    for (let i = 0; i < N; i++) {
      const pageObj = 3 + i * 2
      const contentObj = pageObj + 1
      kids.push(`${pageObj} 0 R`)
      objs[pageObj] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << >> /Contents ${contentObj} 0 R >>`
      objs[contentObj] = `<< /Length 0 >>\nstream\n\nendstream`
    }
    objs[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${N} >>`
    let pdf = '%PDF-1.4\n'
    const offsets = []
    for (let i = 1; i < objs.length; i++) {
      if (!objs[i]) continue
      offsets[i] = Buffer.byteLength(pdf, 'latin1')
      pdf += `${i} 0 obj\n${objs[i]}\nendobj\n`
    }
    const xrefAt = Buffer.byteLength(pdf, 'latin1')
    pdf += `xref\n0 ${objs.length}\n0000000000 65535 f \n`
    for (let i = 1; i < objs.length; i++) pdf += String(offsets[i] || 0).padStart(10, '0') + ' 00000 n \n'
    pdf += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`
    const realDir = path.join(tmp, 'realpdf')
    fs.mkdirSync(realDir, { recursive: true })
    const realFile = path.join(realDir, 'seven.pdf')
    fs.writeFileSync(realFile, pdf, 'latin1')
    const workDir = path.join(tmp, 'realpdf', 'work')
    const savedQpdf = process.env.QPDF_PATH
    delete process.env.QPDF_PATH
    try {
      const batches = await DeepseekOcr.buildOcrBatches({ key: 'REAL7', filePath: realFile, fileName: 'seven.pdf', size: fs.statSync(realFile).size, kind: 'pdf' }, { batchPages: 3, pageCount: 7, workDir })
      const { execFileSync } = await import('node:child_process')
      const sizes = batches.map(b => Number(execFileSync(realQpdf, ['--show-npages', b.filePath], { encoding: 'utf8' }).trim()))
      check('真 qpdf 拆 7 页为 3 批（3/3/1 页）', batches.length === 3 && JSON.stringify(batches.map(b => [b.startPage, b.endPage])) === '[[1,3],[4,6],[7,7]]' && JSON.stringify(sizes) === '[3,3,1]', { sizes })
    } finally {
      process.env.QPDF_PATH = savedQpdf
    }
  } else {
    console.log('skip: 本机没有 qpdf，跳过真拆批检查')
  }
}

/* ── 15. 有文字层的 PDF 也能强制改走 OCR：确认门 + 覆盖旧文字层全文 ── */
{
  putStorage('ATTOCRG', 'textlayer-g.pdf', 'TEXTLAYER:10\n')
  const refTL = { key: 'REFG', title: '文字层文献 REFG', attachments: [{ key: 'ATTOCRG', filename: 'textlayer-g.pdf', contentType: 'application/pdf' }], pdfKey: 'ATTOCRG' }
  store.saveRefs(pid, [...refs, refTL])
  if (typeof Ft.__clearFulltextProbeCache === 'function') Ft.__clearFulltextProbeCache()
  Ft.updateOcrSettings(store, { engine: 'deepseek', apiKey: srv.apiKey, batchPages: 5, concurrency: 2, confirmMode: 'each', purpose: 'text_recognition' })
  srv.reset('ok')
  const tgt = targetOf('ATTOCRG')
  const first = await Ft.extractAttachment(store, tgt.ref, tgt.att, { mode: 'auto', projectId: pid })
  const st1 = await Ft.attachmentFulltextStatus(store, tgt.att)
  check('有文字层的 PDF：auto 仍走文字层（pdftotext，converted，零 OCR 请求）', first.status === 'converted' && first.meta.extractor === 'pdftotext' && st1.status === 'converted' && st1.extractor === 'pdftotext' && srv.calls.length === 0, { first: first.status, st1 })
  const nc = await Ft.extractAttachment(store, tgt.ref, tgt.att, { mode: 'deepseek-ocr', projectId: pid })
  check('有文字层的 PDF：显式 mode=deepseek-ocr 也走确认门（10 页 · ¥0.015，零请求），不被文字层短路', nc.status === 'needsConfirm' && nc.pages === 10 && nc.estYuan === 0.015 && srv.calls.length === 0, nc)
  const r = await Ft.extractAttachment(store, tgt.ref, tgt.att, { mode: 'deepseek-ocr', confirmCloud: true, projectId: pid })
  const d = await waitJob(r.jobId)
  const doc = Ft.readFulltext(store, 'ATTOCRG')
  const st2 = await Ft.attachmentFulltextStatus(store, tgt.att)
  check('有文字层的 PDF：确认后强制 OCR 完成，派生全文被替换为 deepseek-ocr 版本（10 页 / 文字层旧缓存不再生效）',
    d.state === 'done' && doc && doc.meta.extractor === 'deepseek-ocr' && doc.meta.pages === 10 && doc.meta.cost.billedPages === 10 && doc.meta.ocr.purpose === 'text_recognition'
      && st2.status === 'converted' && st2.extractor === 'deepseek-ocr' && /OCR/.test(String(doc.markdown)),
    { state: d.state, meta: doc && doc.meta, st2 })
  store.saveRefs(pid, refs)
}

/* ── 16. 本机 OCR（tesseract，P2）── */
{
  Ft.updateOcrSettings(store, { engine: 'deepseek' })
  const LocalOcr = await import('../src/fulltext/local-ocr.js')
  LocalOcr.__clearLocalOcrDetectCache()
  const det = LocalOcr.detectLocalOcr({ refresh: true })
  check('detectLocalOcr：检测到 tesseract 与 pdftoppm，语言包优先 chi_sim+eng', det.available === true && det.tesseract === true && det.pdftoppm === true && det.langParam.includes('chi_sim') && det.langParam.includes('eng'), det)
  const v0 = Ft.getOcrSettings(store)
  check('设置视图：带 localOcr 可用性，但 engine 仍为 deepseek', v0.engine === 'deepseek' && v0.localOcr && v0.localOcr.available === true && v0.localOcr.langs.includes('chi_sim'), v0.localOcr)
  // 行内显式选本机 OCR：不受策略（当前 deepseek）限制，免费直接入队、零云端请求
  Ft.deleteFulltext(store, 'ATTOCRF')
  srv.reset('ok')
  const rLocalExplicit = await Ft.extractAttachment(store, targetOf('ATTOCRF').ref, targetOf('ATTOCRF').att, { mode: 'local-ocr', projectId: pid })
  check('策略为 DeepSeek 时显式 mode=local-ocr → 直接入队（本机免费，不询问）', rLocalExplicit.status === 'running' && rLocalExplicit.purpose === 'tesseract' && srv.calls.length === 0, rLocalExplicit)
  const dLocalExplicit = await waitJob(rLocalExplicit.jobId)
  check('显式本机识别任务完成并写入 local-ocr 全文', dLocalExplicit.state === 'done' && Ft.readFulltext(store, 'ATTOCRF').meta.extractor === 'local-ocr', dLocalExplicit)

  const view = Ft.updateOcrSettings(store, { engine: 'local-ocr' })
  check('设置可切到 local-ocr（引擎枚举含 local-ocr，且返回 localOcr 可用性）', view.engine === 'local-ocr' && view.localOcr.available === true, view.engine)
  // 策略为本机时，行内显式选云端 → 仍走确认门，零请求
  const ncCloud = await Ft.extractAttachment(store, targetOf('ATTOCRF').ref, targetOf('ATTOCRF').att, { mode: 'deepseek-ocr', projectId: pid })
  check('策略为本机时显式 mode=deepseek-ocr → 仍走确认门（needsConfirm，零云端请求）', ncCloud.status === 'needsConfirm' && srv.calls.length === 0, ncCloud)

  Ft.deleteFulltext(store, 'ATTOCRF')
  srv.reset('ok')
  const tgt = targetOf('ATTOCRF')
  const r1 = await Ft.extractAttachment(store, tgt.ref, tgt.att, { mode: 'local-ocr', projectId: pid })
  check('本机 OCR：不需要确认门，直接入队（running / 3 页 / estYuan 0 / purpose tesseract）', r1.status === 'running' && !!r1.jobId && r1.pages === 3 && r1.estYuan === 0 && r1.purpose === 'tesseract' && r1.batches === 3, r1)
  const d1 = await waitJob(r1.jobId)
  const doc1 = Ft.readFulltext(store, 'ATTOCRF')
  const st1 = await Ft.attachmentFulltextStatus(store, tgt.att)
  check('本机 OCR 完成：extractor=local-ocr、逐页写入「本机识别正文 PAGE n」、零计费、零云端请求',
    d1.state === 'done' && d1.engine === 'local-ocr' && /本机 OCR，免费/.test(d1.message || '')
      && doc1 && doc1.meta.extractor === 'local-ocr' && doc1.meta.pages === 3 && doc1.meta.cost.billedPages === 0 && doc1.meta.cost.estYuan === 0
      && doc1.meta.ocr.engine === 'local-ocr' && doc1.meta.ocr.purpose === 'tesseract'
      && /本机识别正文 PAGE 1/.test(doc1.markdown) && /本机识别正文 PAGE 3/.test(doc1.markdown)
      && srv.calls.length === 0 && st1.status === 'converted' && st1.extractor === 'local-ocr',
    { d1: { state: d1.state, message: d1.message }, meta: doc1 && doc1.meta, calls: srv.calls.length, st1 })

  // auto 模式对扫描版：引擎为 local-ocr 时直接入队（无需确认）
  Ft.deleteFulltext(store, 'ATTOCRF')
  const r2 = await Ft.extractAttachment(store, tgt.ref, tgt.att, { mode: 'auto', projectId: pid })
  check('本机 OCR：auto 模式遇到扫描版直接走本机 OCR 入队（不返回 needsConfirm）', r2.status === 'running' && r2.purpose === 'tesseract' && !!r2.jobId, r2)
  const d2 = await waitJob(r2.jobId)
  check('本机 OCR：auto 入队的任务也能完成并写入 local-ocr 派生全文', d2.state === 'done' && Ft.readFulltext(store, 'ATTOCRF').meta.extractor === 'local-ocr' && srv.calls.length === 0, d2)

  LocalOcr.__clearLocalOcrDetectCache()
  check('detectLocalOcr：清缓存重新探测仍可用', LocalOcr.detectLocalOcr({ refresh: true }).available === true)

  // 还原引擎
  Ft.updateOcrSettings(store, { engine: 'deepseek' })
}

/* ── 17. MinerU 外部 CLI 适配器（P2 第二批）── */
{
  const Mineru = await import('../src/fulltext/mineru.js')
  const fakeMineru = path.join(binDir, 'fake-mineru')
  fs.writeFileSync(fakeMineru, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "mineru 2.1.0-fake"; exit 0; fi
PDF=""; OUT=""
while [ $# -gt 0 ]; do
  case "$1" in
    -p) PDF="$2"; shift 2;;
    -o) OUT="$2"; shift 2;;
    *) shift;;
  esac
done
if [ "$FAKE_MINERU_MODE" = "fail" ]; then echo "boom: mineru crashed" >&2; exit 1; fi
BASE=$(basename "$PDF")
DIR="$OUT/$BASE/auto"
mkdir -p "$DIR"
cat > "$DIR/$BASE.md" <<'MD'
# 引言
这是 MinerU 识别出的第一页正文，包含跨 span 拼接。
第二页的正文内容，用于检查页锚点。
MD
if [ "$FAKE_MINERU_MODE" = "nomiddle" ]; then exit 0; fi
cat > "$DIR/\${BASE}_middle.json" <<'JSON'
{"pdf_info":[
 {"page_idx":0,"para_blocks":[
   {"type":"title","text_level":1,"lines":[{"spans":[{"content":"引言"}]}]},
   {"type":"text","lines":[{"spans":[{"content":"这是 MinerU 识别出的第一页正文，"},{"content":"包含跨 span 拼接。"}]}]}
 ]},
 {"page_idx":1,"para_blocks":[
   {"type":"text","lines":[{"spans":[{"content":"第二页的正文内容，用于检查页锚点。"}]}]}
 ]}
]}
JSON
exit 0
`, { mode: 0o755 })

  // 17.1 未配置 / 非法路径 / 已配置
  const det0 = Mineru.detectMineru({ binPath: '', refresh: true })
  check('MinerU：未配置路径 → configured/available 均 false，界面不出现该选项', det0.configured === false && det0.available === false && /未配置/.test(det0.message), det0)
  const detBad = Mineru.detectMineru({ binPath: path.join(tmp, 'no-such-mineru'), refresh: true })
  check('MinerU：路径不存在 → configured true / available false，message 指出找不到可执行文件', detBad.configured === true && detBad.available === false && /找不到/.test(detBad.message), detBad)
  let badPath = null
  try { Ft.updateOcrSettings(store, { mineruPath: '/usr/bin/mineru; rm -rf /' }) } catch (e) { badPath = e }
  check('MinerU：路径含非法字符 → 400 拒绝', !!badPath && badPath.status === 400, badPath && badPath.message)

  Mineru.__clearMineruDetectCache()
  const vUnconf = Ft.getOcrSettings(store)
  check('设置视图：mineru 区块存在且未配置（configured=false）', vUnconf.mineru && vUnconf.mineru.configured === false && vUnconf.mineru.available === false && vUnconf.mineruPath === '', vUnconf.mineru)

  const vM = Ft.updateOcrSettings(store, { mineruPath: fakeMineru })
  check('MinerU：配置路径后可探测到版本（mineru 2.1.0-fake），安全视图带 mineruPath', vM.mineru.configured === true && vM.mineru.available === true && /mineru 2\.1\.0-fake/.test(vM.mineru.version) && vM.mineruPath === fakeMineru, vM.mineru)
  check('MinerU 路径落盘在 ocr-settings.json', JSON.parse(fs.readFileSync(OcrSettings.ocrSettingsFile(dataDir), 'utf8')).mineruPath === fakeMineru)

  // 17.2 parseMineruMiddle 纯函数
  const parsed = Mineru.parseMineruMiddle({ pdf_info: [
    { page_idx: 1, para_blocks: [{ type: 'text', lines: [{ spans: [{ content: '第二页' }] }] }] },
    { page_idx: 0, para_blocks: [
      { type: 'title', text_level: 2, lines: [{ spans: [{ content: '一、问题' }] }] },
      { type: 'text', lines: [{ spans: [{ content: '甲，' }, { content: '乙。' }] }, { spans: [{ content: '丙。' }] }] },
    ] },
  ] })
  check('parseMineruMiddle：page_idx→1 基页号、乱序按页排、标题转 Markdown、跨 span 拼接、行间换行',
    parsed.length === 2 && parsed[0].page === 1 && parsed[0].text === '## 一、问题\n\n甲，乙。\n丙。' && parsed[1].page === 2 && parsed[1].text === '第二页', parsed)

  // 17.3 引擎栅栏
  // 17.3 行内显式选择不受扫描版策略限制：策略为 DeepSeek 时选 MinerU 也能直接入队（本机免费）；选云端仍走确认门
  Ft.deleteFulltext(store, 'ATTOCRF')
  srv.reset('ok')
  const rMExplicit = await Ft.extractAttachment(store, targetOf('ATTOCRF').ref, targetOf('ATTOCRF').att, { mode: 'mineru', projectId: pid })
  check('MinerU：策略为 DeepSeek 时显式 mode=mineru 仍可直接入队（行内选择）', rMExplicit.status === 'running' && rMExplicit.purpose === 'mineru' && !!rMExplicit.jobId, rMExplicit)
  const dMExplicit = await waitJob(rMExplicit.jobId)
  check('显式 MinerU 入队任务完成并写入 mineru 全文', dMExplicit.state === 'done' && Ft.readFulltext(store, 'ATTOCRF').meta.extractor === 'mineru' && srv.calls.length === 0, dMExplicit)

  const vSet = Ft.updateOcrSettings(store, { engine: 'mineru' })
  check('设置可切到 mineru 引擎', vSet.engine === 'mineru' && vSet.mineru.available === true, vSet.engine)
  const ncCloudM = await Ft.extractAttachment(store, targetOf('ATTOCRF').ref, targetOf('ATTOCRF').att, { mode: 'deepseek-ocr', projectId: pid })
  check('MinerU 策略下显式 deepseek-ocr → 仍走确认门（needsConfirm，零云端请求）', ncCloudM.status === 'needsConfirm' && srv.calls.length === 0, ncCloudM)

  // 17.4 路径失效：显式 → 400；auto → needsOcr 带原因
  Ft.updateOcrSettings(store, { mineruPath: path.join(tmp, 'gone-mineru') })
  const tgtM = targetOf('ATTOCRF')
  let errM1 = null
  try { await Ft.extractAttachment(store, tgtM.ref, tgtM.att, { mode: 'mineru', projectId: pid }) } catch (e) { errM1 = e }
  check('MinerU：路径失效时显式 mode=mineru → 400 带「MinerU 不可用」', !!errM1 && errM1.status === 400 && /MinerU 不可用/.test(errM1.message), errM1 && errM1.message)
  Ft.deleteFulltext(store, 'ATTOCRF')
  const rAutoBad = await Ft.extractAttachment(store, tgtM.ref, tgtM.att, { mode: 'auto', projectId: pid })
  check('MinerU：路径失效时 auto 遇扫描版 → needsOcr 并附原因（不报 500）', rAutoBad.status === 'needsOcr' && /MinerU/.test(String(rAutoBad.message || '')), rAutoBad)

  // 17.5 正常整篇识别
  Ft.updateOcrSettings(store, { mineruPath: fakeMineru })
  srv.reset('ok')
  Ft.deleteFulltext(store, 'ATTOCRF')
  const rM = await Ft.extractAttachment(store, tgtM.ref, tgtM.att, { mode: 'mineru', projectId: pid })
  check('MinerU：直接入队（running / purpose mineru / batches 1 / batchPages 0 / estYuan 0）',
    rM.status === 'running' && !!rM.jobId && rM.purpose === 'mineru' && rM.batches === 1 && rM.batchPages === 0 && rM.estYuan === 0 && rM.pages === 3, rM)
  const dM = await waitJob(rM.jobId)
  const docM = Ft.readFulltext(store, 'ATTOCRF')
  const stM = await Ft.attachmentFulltextStatus(store, tgtM.att)
  check('MinerU 任务完成：engine=mineru / message 注明本机免费 / extractor=mineru / 2 页 / 零计费 / 零云端请求',
    dM.state === 'done' && dM.engine === 'mineru' && /MinerU，本机免费/.test(dM.message || '')
      && docM && docM.meta.extractor === 'mineru' && docM.meta.pages === 2 && docM.meta.chars > 20
      && docM.meta.cost.billedPages === 0 && docM.meta.cost.estYuan === 0
      && docM.meta.ocr.engine === 'mineru' && docM.meta.ocr.purpose === 'mineru' && docM.meta.ocr.pagesReturned === 2
      && srv.calls.length === 0 && stM.status === 'converted' && stM.extractor === 'mineru',
    { dM: { state: dM.state, message: dM.message }, meta: docM && docM.meta, calls: srv.calls.length, stM })
  check('MinerU 派生全文：按 middle.json 页锚点写出两页、标题保留为 Markdown 标题、正文完整',
    /<!-- wd:page:1 -->/.test(docM.markdown) && /<!-- wd:page:2 -->/.test(docM.markdown)
      && /# 引言/.test(docM.markdown) && /这是 MinerU 识别出的第一页正文，包含跨 span 拼接。/.test(docM.markdown)
      && /第二页的正文内容，用于检查页锚点。/.test(docM.markdown), docM.markdown)

  // 17.6 auto 模式遇扫描版且引擎为 MinerU → 直接入队
  Ft.deleteFulltext(store, 'ATTOCRF')
  const rMAuto = await Ft.extractAttachment(store, tgtM.ref, tgtM.att, { mode: 'auto', projectId: pid })
  check('MinerU：auto 模式遇扫描版 → 直接走 MinerU 入队（不返回 needsConfirm）', rMAuto.status === 'running' && rMAuto.purpose === 'mineru' && !!rMAuto.jobId, rMAuto)
  const dMAuto = await waitJob(rMAuto.jobId)
  check('MinerU：auto 入队任务完成并写入 mineru 派生全文', dMAuto.state === 'done' && Ft.readFulltext(store, 'ATTOCRF').meta.extractor === 'mineru' && srv.calls.length === 0, dMAuto)

  // 17.7 失败：子进程报错 → failed，不写坏全文；不支持续跑
  Ft.deleteFulltext(store, 'ATTOCRF')
  process.env.FAKE_MINERU_MODE = 'fail'
  const rMFail = await Ft.extractAttachment(store, tgtM.ref, tgtM.att, { mode: 'mineru', projectId: pid })
  const dMFail = await waitJob(rMFail.jobId)
  delete process.env.FAKE_MINERU_MODE
  check('MinerU 失败：任务 failed 并带错误信息、不写派生全文', dMFail.state === 'failed' && /MinerU 识别失败/.test(dMFail.message || '') && !Ft.readFulltext(store, 'ATTOCRF'), dMFail)
  let errResume = null
  try { Ft.resumeOcrJob(store, pid, refs, dMFail.jobId, {}) } catch (e) { errResume = e }
  check('MinerU：不支持续跑，resume 返回 400', !!errResume && errResume.status === 400 && /不支持续跑/.test(errResume.message), errResume && errResume.message)

  // 17.8 缺少 middle.json → failed 且说明原因
  Ft.deleteFulltext(store, 'ATTOCRF')
  process.env.FAKE_MINERU_MODE = 'nomiddle'
  const rMNoMid = await Ft.extractAttachment(store, tgtM.ref, tgtM.att, { mode: 'mineru', projectId: pid })
  const dMNoMid = await waitJob(rMNoMid.jobId)
  delete process.env.FAKE_MINERU_MODE
  check('MinerU：输出缺 *_middle.json → failed 并说明无法按页重建页锚点', dMNoMid.state === 'failed' && /middle\.json/.test(dMNoMid.message || ''), dMNoMid)

  // 还原
  Ft.updateOcrSettings(store, { engine: 'deepseek', mineruPath: '' })
  Mineru.__clearMineruDetectCache()
  check('MinerU：清空路径后设置视图回到未配置', Ft.getOcrSettings(store).mineru.configured === false)
}

server.close()
console.log(`\nocr ok（${passed} 项）`)
process.exit(0)