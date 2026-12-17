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
// —— 原始流上传、Range 与外部打开 ——
const upTxtRes = await fetch(`${base}/projects/${pid}/files/raw-upload?name=${encodeURIComponent('草稿.txt')}&relPath=${encodeURIComponent('资料库/子目录/草稿.txt')}&mime=${encodeURIComponent('text/plain')}`, { method: 'POST', body: Buffer.from('第一行\n第二行：测试文本内容', 'utf8') })
const upTxt = await upTxtRes.json()
if (upTxtRes.status !== 200 || upTxt.file.kind !== 'txt' || !upTxt.file.hasText) throw new Error('raw txt upload failed: ' + JSON.stringify(upTxt))
console.log('raw-upload txt', upTxtRes.status, upTxt.file.kind, upTxt.file.relPath, 'hasText', upTxt.file.hasText)
const listAfter = await J('GET', `/projects/${pid}/files`)
const txtEntry = listAfter.files.find(f => f.id === upTxt.file.id)
if (!txtEntry || txtEntry.text !== undefined || txtEntry.hasText !== true) throw new Error('list files should hide text but keep hasText')
const txtContent = await J('GET', `/projects/${pid}/files/${upTxt.file.id}/text`)
if (!txtContent.text.includes('测试文本内容')) throw new Error('file text endpoint failed')
console.log('file text endpoint len', txtContent.text.length)
const upDocxRes = await fetch(`${base}/projects/${pid}/files/raw-upload?name=${encodeURIComponent('原始流大纲.docx')}`, { method: 'POST', body: buf })
const upDocx = await upDocxRes.json()
if (upDocxRes.status !== 200 || upDocx.file.kind !== 'docx' || !upDocx.file.hasText) throw new Error('raw docx upload failed: ' + JSON.stringify(upDocx))
console.log('raw-upload docx', upDocxRes.status, upDocx.file.kind, 'hasText', upDocx.file.hasText)
const rng = await fetch(`${base}/projects/${pid}/files/${upTxt.file.id}/raw`, { headers: { range: 'bytes=0-5' } })
const rngBuf = Buffer.from(await rng.arrayBuffer())
console.log('range', rng.status, rng.headers.get('content-range'), rngBuf.length)
if (rng.status !== 206 || rngBuf.length !== 6 || !(rng.headers.get('content-range') || '').startsWith('bytes 0-5/')) throw new Error('range failed')
const rngBad = await fetch(`${base}/projects/${pid}/files/${upTxt.file.id}/raw`, { headers: { range: 'bytes=999999-' } })
console.log('range 416', rngBad.status)
if (rngBad.status !== 416) throw new Error('range 416 failed')
const openRef = await J('POST', `/projects/${pid}/open`, { kind: 'ref', id: created.refs[0].key })
console.log('open ref', JSON.stringify(openRef))
if (openRef.mode !== 'zotero' || !openRef.target.startsWith('zotero://select/library/items/')) throw new Error('open ref failed')
const openNote = await J('POST', `/projects/${pid}/open`, { kind: 'note', id: n1.note.id })
console.log('open local note', openNote.mode, openNote.path, fs.existsSync(openNote.path))
if (openNote.mode !== 'default-app' || !fs.existsSync(openNote.path)) throw new Error('open note failed')
const openFile = await J('POST', `/projects/${pid}/open`, { kind: 'file', id: upTxt.file.id })
console.log('open file', openFile.mode, fs.existsSync(openFile.path))
if (openFile.mode !== 'default-app' || !fs.existsSync(openFile.path)) throw new Error('open file failed')
// Zotero 批注（带 PDF 附件 key）应生成 open-pdf 深链
const notesFile = `${dataDir}/projects/${pid}/notes.json`
const noteArr = JSON.parse(fs.readFileSync(notesFile, 'utf8'))
noteArr.push({ id: 'n_zot_ann_test', title: '锚定批注', content: '批注内容', kind: 'zotero-annotation', tags: [], source: { kind: 'zotero-annotation', itemKey: 'ITEMKEY', attachmentKey: 'ATTACHKEY', annotationId: 'ANNKEY', annotationType: 'highlight', page: 12 }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
fs.writeFileSync(notesFile, JSON.stringify(noteArr))
const openZotAnn = await J('POST', `/projects/${pid}/open`, { kind: 'note', id: 'n_zot_ann_test' })
console.log('open zotero annotation', openZotAnn.target)
if (openZotAnn.target !== 'zotero://open-pdf/library/items/ATTACHKEY?page=12&annotation=ANNKEY') throw new Error('zotero annotation url failed')
const badOpen = await fetch(`${base}/projects/${pid}/open`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'ref', id: 'NOPE' }) })
console.log('open missing status', badOpen.status)
if (badOpen.status !== 404) throw new Error('open missing should 404')
const rest = await J('POST', `/projects/${pid}/versions/${v.version.id}/restore`, {})
console.log('restored chapters', rest.chapters.length, 'versions', rest.versions.length)
console.log('delete', JSON.stringify(await J('DELETE', `/projects/${pid}`)))
server.close()
console.log('ALL OK')
