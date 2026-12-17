import http from 'node:http'
import fs from 'node:fs'
import * as plugin from '../index.js'

const dataDir = '/tmp/wd-test-data'
fs.rmSync(dataDir, { recursive: true, force: true })

let route = null
const fakeCtx = {
  llm: {
    listProviders: () => [{ id: 'mock', name: 'Mock' }],
    listModels: () => [{ id: 'mock-fast', name: 'Mock Fast' }],
    async *stream() {
      const text = '这是模拟生成的章节内容，引用一处文献 [[cite:67VZPMAM]]，再引一处 [[cite:NOTEXIST]]。\n\n第二段内容。'
      for (const ch of text.match(/[\s\S]{1,8}/g)) {
        await new Promise(r => setTimeout(r, 5))
        yield { type: 'text-delta', text: ch }
      }
      yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
    },
  },
  inject(services, fn) { fn({ effect: f => f(), webServer: { register: r => { route = r; return () => {} } } }) },
}
plugin.apply(fakeCtx, { dataDir, zoteroMcpUrl: 'http://127.0.0.1:23120/mcp' })
console.log('route', route && route.path, route && route.kind)

const server = http.createServer((req, res) => { route.handler(req, res) })
await new Promise(r => server.listen(0, '127.0.0.1', r))
const port = server.address().port
const base = `http://127.0.0.1:${port}/api/writing-desk`
async function J(method, path, body) {
  const res = await fetch(base + path, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  const ct = res.headers.get('content-type') || ''
  if (ct.includes('json')) { const j = await res.json(); if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${j.error}`); return j }
  return res
}
console.log('health', JSON.stringify(await J('GET', '/health')))
const cols = await J('GET', '/zotero/collections'); console.log('collections', cols.collections.length)
const created = await J('POST', '/projects', { name: '测试项目', zotero: { mode: 'existing', collectionKey: 'V5MQ9I5W', includeSubcollections: false } })
const pid = created.project.id
console.log('project', pid, 'refs', created.refs.length, 'warning', created.warning)
const o = await J('PUT', `/projects/${pid}/outline`, { chapters: [{ title: '引言', requirement: '说明研究背景', targetWords: 500, children: [{ title: '1.1 背景' }] }, { title: '第二章' }] })
console.log('outline nodes', o.chapters.length, o.chapters[0].children.length)
const cid = o.chapters[0].id
const n1 = await J('POST', `/projects/${pid}/notes`, { title: '测试笔记', content: '这是笔记内容 [[cite:67VZPMAM]]', tags: ['t'] })
console.log('note created', n1.note.id)
const genRes = await fetch(`${base}/projects/${pid}/chapters/${cid}/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast' }) })
const genText = await genRes.text()
const doneLine = genText.split('\n').find(l => l.includes('"type":"done"'))
const doneEvt = JSON.parse(doneLine.slice(6))
console.log('sse done words', doneEvt.wordCount, 'issues', JSON.stringify(doneEvt.issues))
const rev = await J('POST', `/projects/${pid}/revise`, { provider: 'mock', model: 'mock-fast', selection: '这是模拟', instruction: '润色', chapterTitle: '引言' })
console.log('revise text len', rev.text.length)
await J('PUT', `/projects/${pid}/outline`, { chapters: [{ ...o.chapters[0], draft: doneEvt.text }, o.chapters[1]] })
const v = await J('POST', `/projects/${pid}/versions`, { label: 'v1', reason: 'manual' })
console.log('version', v.version.id, v.versions.length)
console.log('version detail chapters', (await J('GET', `/projects/${pid}/versions/${v.version.id}`)).version.chapters.length)
console.log('check', JSON.stringify(await J('GET', `/projects/${pid}/citations/check`)))
const md = await J('POST', `/projects/${pid}/export`, { format: 'md' })
console.log('md', md.filename, '|', md.markdown.slice(0, 200).replace(/\n/g, ' / '))
const dx = await fetch(`${base}/projects/${pid}/export`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ format: 'docx' }) })
const buf = Buffer.from(await dx.arrayBuffer())
fs.writeFileSync('/tmp/wd_export_test.docx', buf)
console.log('docx bytes', buf.length, 'header file', decodeURIComponent(dx.headers.get('x-writing-desk-filename') || ''))
const up = await J('POST', `/projects/${pid}/files`, { name: '测试大纲.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', dataBase64: buf.toString('base64') })
console.log('file', up.file.id, up.file.kind, 'text len', up.file.text.length, 'headings', up.file.headings.length)
const raw = await fetch(`${base}/projects/${pid}/files/${up.file.id}/raw`); console.log('raw status', raw.status, (await raw.arrayBuffer()).byteLength)
const imp = await J('POST', `/projects/${pid}/outline/import`, { fileId: up.file.id, mode: 'append' })
console.log('outline import chapters', imp.chapters.length, 'imported', imp.imported)
const rest = await J('POST', `/projects/${pid}/versions/${v.version.id}/restore`, {})
console.log('restored chapters', rest.chapters.length, 'versions', rest.versions.length)
console.log('delete', JSON.stringify(await J('DELETE', `/projects/${pid}`)))
server.close()
console.log('ALL OK')
