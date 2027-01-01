// 客户端 HTTP 错误构造回归（纯 Node，无需浏览器）：api 与 postSse 共用 errorFromResponse，
// 非 2xx 时保留服务端 error / code / errorKey 与 HTTP status，调用方可按 code 分支处理。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = fs.readFileSync(path.join(root, 'src/client/03-api.js'), 'utf8')

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''))
  passed++
  console.log('ok:', name)
}

const BASE = '/api/writing-desk'
const tr = (key, vars) => `${key}:${vars && vars.status}`
const getLocale = () => 'zh-CN'

function loadApi(fetchImpl) {
  const factory = new Function('BASE', 'fetch', 'tr', 'getLocale', `${src}\nreturn { api, postSse }`)
  return factory(BASE, fetchImpl, tr, getLocale)
}

// 1) postSse 非 2xx：带 status / code / errorKey 与本地化后的 message（与服务端错误体一致）
{
  const calls = []
  const api = loadApi(async (url, opts) => {
    calls.push({ url, method: opts && opts.method })
    return { ok: false, status: 409, body: null, text: async () => JSON.stringify({ error: '项目已归档，当前为只读；取消归档后才能修改', code: 'PROJECT_ARCHIVED', errorKey: 'err.projectArchived' }) }
  })
  let err = null
  try { await api.postSse('/projects/p1/chapters/c1/generate', {}, undefined, () => {}) } catch (e) { err = e }
  check('postSse 错误保留 status / code / errorKey / message',
    err && err.status === 409 && err.code === 'PROJECT_ARCHIVED' && err.errorKey === 'err.projectArchived' && /已归档/.test(err.message),
    err && { status: err.status, code: err.code, errorKey: err.errorKey, message: err.message })
  check('postSse 仍按 POST 发往 BASE + path', calls.length === 1 && calls[0].method === 'POST' && calls[0].url === BASE + '/projects/p1/chapters/c1/generate', calls)
}

// 2) postSse 失败且响应体为空 / 非 JSON：回退本地化文案并保留 status
{
  const api = loadApi(async () => ({ ok: false, status: 503, body: null, text: async () => 'Service Unavailable' }))
  let err = null
  try { await api.postSse('/projects/p1/assistant/chat', {}, undefined, () => {}) } catch (e) { err = e }
  check('postSse 非 JSON 错误体回退到 requestFailedHTTP 文案且保留 status',
    err && err.status === 503 && err.message === 'common.requestFailedHTTP:503' && err.code === '',
    err && { status: err.status, message: err.message, code: err.code })
}

// 3) api 非 2xx：保留状态码与 code；非 JSON 文本直接作为 message
{
  const apiJson = loadApi(async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ error: '参数无效', code: 'BAD_PARAM' }) }))
  let e1 = null
  try { await apiJson.api('/x', { method: 'POST', body: {} }) } catch (e) { e1 = e }
  check('api 错误保留 status / code / message', e1 && e1.status === 400 && e1.code === 'BAD_PARAM' && e1.message === '参数无效', e1 && { status: e1.status, code: e1.code, message: e1.message })
  const apiText = loadApi(async () => ({ ok: false, status: 502, text: async () => 'Bad Gateway' }))
  let e2 = null
  try { await apiText.api('/x') } catch (e) { e2 = e }
  check('api 非 JSON 错误体保留原始文本与 status', e2 && e2.status === 502 && e2.message === 'Bad Gateway', e2 && { status: e2.status, message: e2.message })
  let e3 = null
  const apiEmpty = loadApi(async () => ({ ok: false, status: 500, text: async () => '' }))
  try { await apiEmpty.api('/x') } catch (e) { e3 = e }
  check('api 空错误体回退到 requestFailed 文案', e3 && e3.status === 500 && e3.message === 'common.requestFailed:500', e3 && e3.message)
}

// 4) 成功路径不受影响
{
  const api = loadApi(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }))
  const out = await api.api('/projects')
  check('api 成功响应仍返回解析后的 JSON', out && out.ok === true)
}

console.log(`\nclient api error ok（${passed} 项）`)
