/**
 * 完整稿件导入（Word / Markdown → 章节 / 正文 / 脚注→注释）测试：
 * 1. Markdown 稿件：题名跳过、标题层级树、前言、脚注→注释重新编号、尾注节解析、[[cite:]] 保留、缺定义告警；
 * 2. DOCX 稿件：buildDocx 导出带脚注的稿子再回读解析；
 * 3. 大纲装配：append / replace、超过三级拍平；
 * 4. HTTP 接口：追加导入、baseRevision 冲突 409、替换导入自动生成 before-import 快照；术语表 PATCH + 文字体检 /lint 只读。
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import * as plugin from '../index.js'
import { buildDocx } from '../src/docx.js'
import {
  parseMarkdownManuscript, parseDocxManuscript, parseManuscriptUpload,
  buildOutlineFromSections, assembleManuscriptOutline,
} from '../src/manuscript-import.js'

let passed = 0
function check(name, cond, extra) {
  if (!cond) throw new Error('FAIL: ' + name + (extra !== undefined ? ' :: ' + extra : ''))
  passed++
  console.log('ok:', name)
}

/* ── 1. Markdown 稿件 ── */
const md = [
  '# 翻译研究导论',
  '',
  '## 第一章 绪论',
  '',
  '正文第一段，带脚注[^n1]。引用[[cite:ITEM1]]。',
  '',
  '### 1.1 研究背景',
  '',
  '背景段落，脚注[^n2]与再次引用[^n1]。',
  '',
  '#### 1.1.1 过深层级',
  '',
  '更深一层的正文。',
  '',
  '##### 1.1.1.1 第五级小节',
  '',
  '第五级的小节正文。',
  '',
  '## 第二章 文献综述',
  '',
  '综述正文。',
  '',
  '[^n1]: 脚注一。',
  '[^n2]: 脚注二内容，',
  '  带缩进续行。',
  '',
].join('\n')
const parsed = parseMarkdownManuscript(md, { docTitle: '翻译研究导论' })
check('MD：跳过与文档题名相同的首标题，按标题拆分章节', parsed.sections.length === 5 && parsed.sections[0].title === '第一章 绪论' && parsed.sections[0].level === 2 && parsed.sections[1].title === '1.1 研究背景' && parsed.sections[1].level === 3, JSON.stringify(parsed.sections.map(s => [s.level, s.title])))
check('MD：正文保留结构化引用标记、脚注改为按章编号 [^1]', parsed.sections[0].bodyMarkdown.includes('[[cite:ITEM1]]') && parsed.sections[0].bodyMarkdown.includes('[^1]') && !parsed.sections[0].bodyMarkdown.includes('[^n1]'), parsed.sections[0].bodyMarkdown)
check('MD：脚注定义→章节注释，缩进续行并入', parsed.sections[0].comments.length === 1 && parsed.sections[0].comments[0].marker === 1 && parsed.sections[0].comments[0].body === '脚注一。' && parsed.sections[1].comments.length === 2 && parsed.sections[1].comments[0].marker === 1 && parsed.sections[1].comments[0].body === '脚注二内容， 带缩进续行。' && parsed.sections[1].comments[1].body === '脚注一。', JSON.stringify(parsed.sections.map(s => s.comments.map(c => c.body))))
check('MD：统计章节 / 注释 / 图片', parsed.stats.chapters === 5 && parsed.stats.notes === 3 && parsed.stats.images === 0 && parsed.stats.words > 20, JSON.stringify(parsed.stats))

const pre = parseMarkdownManuscript('这是标题前的前言段落。\n\n# 第一章\n\n正文。\n\n# 尾注\n\n1. 尾注一内容\n2. 尾注二内容\n', {})
check('MD：首标题前正文生成「前言」，末尾尾注节解析并移出章节', pre.sections.length === 2 && pre.sections[0].title === '前言' && pre.sections[0].bodyMarkdown.includes('这是标题前的前言段落') && pre.sections[1].title === '第一章' && !pre.sections.some(s => /尾注/.test(s.title)), JSON.stringify(pre.sections.map(s => s.title)))

const missing = parseMarkdownManuscript('# 第一章\n\n正文[^missing]结束。', {})
check('MD：找不到定义的脚注标记会去掉并记 warning', missing.sections[0].bodyMarkdown === '正文结束。' && missing.warnings.length === 1 && missing.warnings[0].includes('[^missing]'), JSON.stringify(missing.warnings))

const exportedMd = parseMarkdownManuscript('<!-- wd-chapter:ch1 第一章 -->\n\n# 第一章\n\n正文。\n\n<!-- wd-export {"format":"md"} -->\n', {})
check('MD：过滤写作台导出注释标记', exportedMd.sections.length === 1 && exportedMd.sections[0].bodyMarkdown === '正文。', JSON.stringify(exportedMd.sections[0]))

/* ── 2. DOCX 稿件 ── */
const docxBuf = buildDocx({
  title: '测试书', docTitle: '测试书',
  chapters: [
    { id: 'c1', title: '第一章 绪论', draft: '正文带脚注[^1]。', comments: [{ id: 'cm1', marker: 1, body: '脚注内容' }], children: [] },
    { id: 'c2', title: '第二章 方法', draft: '第二章正文。', children: [] },
  ],
  formatted: new Map([['c1', '正文带脚注[^1]。'], ['c2', '第二章正文。']]),
  formattedComments: new Map(), references: [], noteStyle: 'footnote',
})
const dx = parseDocxManuscript(docxBuf, { docTitle: '测试书' })
check('DOCX：标题→章节、脚注→注释、题名行不导入', dx.source === 'docx' && dx.sections.length === 2 && dx.sections[0].title === '第一章 绪论' && dx.sections[0].comments.length === 1 && dx.sections[0].comments[0].body === '脚注内容' && dx.sections[0].bodyMarkdown.includes('[^1]') && dx.stats.notes === 1, JSON.stringify({ stats: dx.stats, secs: dx.sections.map(s => [s.level, s.title, s.bodyMarkdown, s.comments.length]) }))

/* ── 3. 大纲装配 ── */
const built = buildOutlineFromSections(parsed.sections, { makeId: (() => { let i = 0; return (p) => p + (++i) })(), now: '2026-01-01T00:00:00.000Z' })
const nodes = built.nodes
check('装配：按标题层级建树（## 下挂 ### / ####）', nodes.length === 2 && nodes[0].title === '第一章 绪论' && nodes[0].children.length === 1 && nodes[0].children[0].title === '1.1 研究背景' && nodes[0].children[0].children[0].title === '1.1.1 过深层级' && nodes[0].children[0].children[1].title === '1.1.1.1 第五级小节' && nodes[1].title === '第二章 文献综述', JSON.stringify(nodes.map(n => [n.title, n.children.map(c => [c.title, c.children.map(d => d.title)])])))
check('装配：章节带 doc 富文本文档、comments 与 targetWords', !!nodes[0].doc && typeof nodes[0].doc === 'object' && nodes[0].comments.length === 1 && nodes[0].targetWords === 0)
check('装配：超过三级的标题拍平到第三级，flattened 计数为拍平数', built.flattened === 1, built.flattened)

const existing = [{ id: 'ch_old', title: '原有一章', draft: '原有正文。', children: [] }]
const appended = assembleManuscriptOutline({ existing, parsed, mode: 'append', makeId: (() => { let i = 0; return (p) => p + (++i) })(), now: '2026-01-01T00:00:00.000Z' })
check('装配：append 保留原有章节并追加', appended.chapters.length === 3 && appended.chapters[0].id === 'ch_old' && appended.imported === 2 && appended.flattened === 1, JSON.stringify({ n: appended.chapters.length, imported: appended.imported, flattened: appended.flattened }))
const replaced = assembleManuscriptOutline({ existing, parsed, mode: 'replace', makeId: (() => { let i = 0; return (p) => p + (++i) })(), now: '2026-01-01T00:00:00.000Z' })
check('装配：replace 丢弃原有章节', replaced.chapters.length === 2 && !replaced.chapters.some(c => c.id === 'ch_old'))

let uploadErr = null
try { parseManuscriptUpload({}) } catch (e) { uploadErr = e }
check('上传解析：空请求报 HttpError', uploadErr && uploadErr.status >= 400, uploadErr && uploadErr.status)
const upMd = parseManuscriptUpload({ markdown: '# 甲\n\n正文。', filename: 'a.md', format: 'md' })
check('上传解析：Markdown 文本可用', upMd.format === 'md' && upMd.sections.length === 1 && upMd.sections[0].title === '甲')

/* ── 4. HTTP 接口（临时数据目录） ── */
const dataDir = '/tmp/wd-manuscript-data'
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })
for (const suffix of ['.git-settings.json', '.backup-settings.json']) fs.rmSync(dataDir + suffix, { force: true })
let route = null
const fakeCtx = {
  llm: { listProviders: () => [{ id: 'mock', name: 'Mock' }], listModels: () => [{ id: 'mock-fast', name: 'Mock Fast' }] },
  effect(fn) { return fn() },
  inject(services, fn) { fn({ effect: f => f(), webServer: { register: r => { route = r; return () => {} } } }) },
}
plugin.apply(fakeCtx, { dataDir, zoteroMcpUrl: 'http://127.0.0.1:23120/mcp' })
const server = http.createServer((req, res) => { route.handler(req, res) })
await new Promise(r => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}/api/writing-desk`
async function J(method, p, body) {
  const res = await fetch(base + p, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  const json = await res.json().catch(() => null)
  return { status: res.status, json }
}
try {
  const created = await J('POST', '/projects', { name: '稿件导入接口测试', zotero: { mode: 'none' } })
  check('接口：创建测试项目', created.status === 200 && created.json && created.json.project, JSON.stringify(created.json).slice(0, 200))
  const pid = created.json.project.id
  const saved = await J('PUT', `/projects/${pid}/outline`, { chapters: [{ id: 'ch_old', title: '原有一章', draft: '原有正文。', children: [] }] })
  check('接口：保存原有大纲', saved.status === 200 && saved.json.chapters.length === 1 && typeof saved.json.revision === 'number')
  const baseRev = saved.json.revision

  const impMd = `# 导入第一章\n\n正文带脚注[^a]，引用[[cite:KEY1]]。\n\n## 导入第一节\n\n小节正文。\n\n[^a]: 导入的脚注。\n`
  const imp = await J('POST', `/projects/${pid}/manuscript/import`, { mode: 'append', baseRevision: baseRev, markdown: impMd, filename: '稿件.md', format: 'md' })
  check('接口：追加导入 Markdown → 章节树 + 注释 + 结构化引用', imp.status === 200 && imp.json.imported === 1 && imp.json.flattened === 0 && imp.json.chapters.length === 2 && imp.json.chapters[0].id === 'ch_old' && imp.json.chapters[1].title === '导入第一章' && imp.json.chapters[1].children.length === 1 && imp.json.chapters[1].comments.length === 1 && imp.json.chapters[1].draft.includes('[^1]') && imp.json.chapters[1].draft.includes('[[cite:KEY1]]') && imp.json.stats.notes === 1 && imp.json.revision === baseRev + 1, JSON.stringify({ imported: imp.json && imp.json.imported, stats: imp.json && imp.json.stats, err: imp.json && imp.json.error }))

  const conflict = await J('POST', `/projects/${pid}/manuscript/import`, { mode: 'append', baseRevision: baseRev, markdown: '# 冲突\n\n正文。', filename: 'b.md', format: 'md' })
  check('接口：baseRevision 过期返回 409 OUTLINE_CONFLICT', conflict.status === 409 && conflict.json && conflict.json.code === 'OUTLINE_CONFLICT', JSON.stringify(conflict.json))

  const cur = await J('GET', `/projects/${pid}/outline`)
  const metaDir = fs.readdirSync(path.join(dataDir, 'projects'), { withFileTypes: true })
  .filter(e => e.isDirectory() && !e.name.startsWith('.'))
  .map(e => path.join(dataDir, 'projects', e.name))
  .find(d => { try { return JSON.parse(fs.readFileSync(path.join(d, 'project.json'), 'utf8')).id === pid } catch { return false } })
  fs.writeFileSync(`${metaDir}/versions.json`, '{broken')
  const failedSnapshot = await J('POST', `/projects/${pid}/manuscript/import`, { mode: 'replace', baseRevision: cur.json.revision, markdown: '# 快照失败不应覆盖\n\n新正文。', filename: '不应导入.md', format: 'md' })
  const afterFailed = await J('GET', `/projects/${pid}/outline`)
  check('接口：替换导入前快照失败（版本索引损坏）→ 中止导入，原大纲与修订号不变',
    failedSnapshot.status >= 500 && /损坏/.test(String(failedSnapshot.json && failedSnapshot.json.error || ''))
      && afterFailed.json.revision === cur.json.revision && afterFailed.json.chapters.length === cur.json.chapters.length
      && afterFailed.json.chapters.some(c => c.title === '导入第一章') && !afterFailed.json.chapters.some(c => c.title === '快照失败不应覆盖'),
    JSON.stringify({ status: failedSnapshot.status, error: failedSnapshot.json && failedSnapshot.json.error, revision: afterFailed.json && afterFailed.json.revision, expectedRevision: cur.json.revision, titles: afterFailed.json && afterFailed.json.chapters && afterFailed.json.chapters.map(c => c.title) }))
  const impDocx = await J('POST', `/projects/${pid}/manuscript/import`, { mode: 'replace', baseRevision: cur.json.revision, dataBase64: docxBuf.toString('base64'), filename: '外部稿件.docx', format: 'docx' })
  check('接口：替换导入 DOCX → 旧章节被替换、脚注进注释', impDocx.status === 200 && impDocx.json.imported === 2 && impDocx.json.chapters.length === 2 && !impDocx.json.chapters.some(c => c.id === 'ch_old') && impDocx.json.chapters[0].comments.length === 1 && impDocx.json.format === 'docx', JSON.stringify({ status: impDocx.status, err: impDocx.json && impDocx.json.error, imported: impDocx.json && impDocx.json.imported }))
  const vers = await J('GET', `/projects/${pid}/versions`)
  const list = (vers.json && (vers.json.versions || vers.json.snapshots || [])) || []
  check('接口：替换导入前自动生成 before-import 快照', list.some(v => v.reason === 'before-import' || /导入完整稿件前自动备份/.test(v.label || '') || /导入完整稿件前自动备份/.test(v.name || '')), JSON.stringify(list.map(v => [v.id, v.reason, v.label])))

  /* 术语表 PATCH + 文字体检 /lint（只读） */
  const patched = await J('PATCH', `/projects/${pid}`, { terminology: [{ term: '翻译研究', variants: ['翻绎研究'], note: '统一' }] })
  check('接口：PATCH 项目术语表并规范化', patched.status === 200 && patched.json.project && patched.json.project.terminology && patched.json.project.terminology[0].term === '翻译研究', JSON.stringify(patched.json && patched.json.project && patched.json.project.terminology))
  const out2 = await J('GET', `/projects/${pid}/outline`)
  await J('PUT', `/projects/${pid}/outline`, { chapters: [...out2.json.chapters, { id: 'ch_lint', title: '体检章', draft: '本章讨论翻绎研究,内容有误.还有的的重复。', children: [] }] })
  const beforeLint = await J('GET', `/projects/${pid}/outline`)
  const lint = await J('POST', `/projects/${pid}/lint`, {})
  check('接口：POST /lint 返回术语 + 标点 + 用字问题与计数', lint.status === 200 && lint.json.total >= 4 && lint.json.counts.terminology >= 1 && lint.json.counts.punctuation >= 2 && lint.json.counts.typo >= 1 && lint.json.termsCount === 1 && lint.json.checkedChapters >= 1, JSON.stringify({ status: lint.status, total: lint.json && lint.json.total, counts: lint.json && lint.json.counts, err: lint.json && lint.json.error }))
  const termIssue = (lint.json.issues || []).find(x => x.category === 'terminology')
  check('接口：体检问题带章节标题与位置', termIssue && termIssue.chapterTitle === '体检章' && termIssue.match === '翻绎研究' && typeof termIssue.start === 'number')
  const afterLint = await J('GET', `/projects/${pid}/outline`)
  check('接口：文字体检只读，不改大纲内容与修订号', afterLint.json.revision === beforeLint.json.revision && afterLint.json.chapters.length === beforeLint.json.chapters.length)
} finally {
  await new Promise(r => server.close(r))
}

console.log(`\nmanuscript import ok（${passed} 项）`)
