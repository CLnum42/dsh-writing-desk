// 50 万字长文压力测试（纯 Node，隔离临时数据目录，不接触真实写作数据）：
// 覆盖 20 章 × 2.5 万字 与 单章 50 万字的保存 / 读取 / 部分更新 / 字数统计 / 快照 / 导出。
// 运行：node scripts/longtext-test.mjs
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { createStore } from '../src/store.js'
import { countWords, totalWords } from '../src/outline.js'
import { createSnapshot } from '../src/versions.js'
import { buildMarkdown, buildDocx } from '../src/docx.js'

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-longtext-'))
const projectDir = pid => {
  try {
    for (const e of fs.readdirSync(path.join(dataDir, 'projects'), { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue
      try {
        const p = JSON.parse(fs.readFileSync(path.join(dataDir, 'projects', e.name, 'project.json'), 'utf8'))
        if (p && p.id === pid) return path.join(dataDir, 'projects', e.name)
      } catch { /* skip */ }
    }
  } catch { /* ignore */ }
  return path.join(dataDir, 'projects', '__missing__')
}
const sha = text => text ? createHash('sha256').update(String(text)).digest('hex') : ''
let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail !== undefined ? '\n     got: ' + JSON.stringify(detail) : ''))
}

const sentences = [
  '翻译风格研究需要同时处理词汇、句法与语篇层面的证据，并在文本细读与计量结果之间建立可复核的联系。',
  '在合译本中，前后部分的用语习惯既相互承接，又在具体句法与措辞层面保留可辨识的差异。',
  '因此，本章将以语料库为基础，结合底本校勘、译者自述与文本细读，对相关现象作分层描写与解释。',
  '为保证结论的可重复性，所有频次均按回次长度标准化，并报告效应量而非仅报告显著性检验。',
  'In a bilingual corpus, it\'s important to check 123-word segments and footnote markers carefully.\n\n',
]
function makeText(chars, seed = 0) {
  let s = ''
  let i = 0
  while (s.length < chars) {
    s += `（${seed + (i % 20) + 1}）` + sentences[(i + seed) % sentences.length]
    i++
  }
  return s.slice(0, chars)
}
function refCountWords(text) {
  if (!text) return 0
  const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/g
  const plain = String(text).replace(/\[\[cite:[^\]]*\]\]/g, ' ').replace(/```[\s\S]*?```/g, ' ').replace(/[#>*_`~]/g, ' ')
  const cjk = (plain.match(CJK_RE) || []).length
  const latin = (plain.replace(CJK_RE, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length
  return cjk + latin
}
const time = (label, fn) => { const t = performance.now(); const r = fn(); console.log(`     ${label}: ${(performance.now() - t).toFixed(1)}ms`); return r }

try {
  const store = createStore(dataDir)
  const now = new Date().toISOString()

  /* ── 20 章 × 2.5 万字 = 50 万字 ── */
  const pid = 'p_long_20x25k'
  store.createProject({ id: pid, name: '50 万字压力测试', outlineRevision: 0, citationStyle: 'gb7714', createdAt: now, updatedAt: now })
  const chapters = Array.from({ length: 20 }, (_, i) => ({
    id: `c${i + 1}`, title: `第${i + 1}章 长篇测试`, draft: makeText(25000, i),
    requirement: '', gist: '', plan: '', targetWords: 0, noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [],
  }))
  const sumChars = chapters.reduce((s, c) => s + c.draft.length, 0)
  check('夹具：20 章合计 500000 字符', sumChars === 500000, sumChars)
  time('initial saveOutline 20×25k', () => store.saveOutline(pid, chapters))
  const loaded = time('getOutline 20×25k', () => store.getOutline(pid))
  check('读取 20 章：内容逐章完整且字符数一致', loaded.length === 20 && loaded.every((c, i) => c.draft === chapters[i].draft), { n: loaded.length })

  // 修改一章：只应写这一章，其他章节文件保持不变
  const otherFile = path.join(projectDir(pid), 'chapters', 'c10.md')
  const otherBefore = fs.readFileSync(otherFile, 'utf8')
  const otherStatBefore = fs.statSync(otherFile).mtimeMs
  const edited = loaded.map(c => ({ ...c }))
  edited[0].draft = edited[0].draft + '【局部更新测试】'
  time('saveOutline 仅修改 1 章', () => store.saveOutline(pid, edited))
  const afterLoad = store.getOutline(pid)
  check('局部更新：修改章保存完整，其余 19 章不受影响', afterLoad[0].draft === edited[0].draft && afterLoad.slice(1).every((c, i) => c.draft === chapters[i + 1].draft))
  check('局部更新：未改章节文件内容与 mtime 不变', fs.readFileSync(otherFile, 'utf8') === otherBefore && fs.statSync(otherFile).mtimeMs === otherStatBefore)
  const meta = JSON.parse(fs.readFileSync(path.join(projectDir(pid), 'outline.json'), 'utf8'))
  const m1 = meta.find(n => n.id === 'c1'); const m10 = meta.find(n => n.id === 'c10')
  check('局部更新：outline.json 的 draftHash 与章节文件一致', m1.draftHash === sha(edited[0].draft) && m10.draftHash === sha(chapters[9].draft))

  /* ── 字数统计性能与正确性 ── */
  const big = chapters.map(c => c.draft).join('\n')
  const expectedWords = refCountWords(big)
  const tWords = performance.now()
  const gotWords = countWords(big)
  const wordsMs = performance.now() - tWords
  console.log(`     countWords 500k: ${wordsMs.toFixed(1)}ms`)
  check('countWords 50 万字结果与旧实现一致', gotWords === expectedWords, { gotWords, expectedWords })
  check('countWords 50 万字 < 50ms', wordsMs < 50, wordsMs)
  check('totalWords 20×25k 与整书统计一致', totalWords(edited) === refCountWords(edited.map(c => c.draft).join('\n')))

  /* ── 快照 ── */
  const snap = time('createSnapshot 500k', () => createSnapshot(store, pid, { label: '50 万字快照', reason: 'manual' }))
  const snapFull = store.getVersionSnapshot(pid, snap.id)
  check('快照：50 万字完整写入并可读回', !!snapFull && snapFull.chapters.length === 20 && snapFull.chapters[0].draft === edited[0].draft && snapFull.chapters[19].draft === edited[19].draft, { id: snap.id })

  /* ── 导出 ── */
  const formatted = new Map(edited.map(c => [c.id, c.draft]))
  const md = time('buildMarkdown 500k', () => buildMarkdown({ title: '测试', docTitle: '50 万字', chapters: edited, formatted, references: [] }))
  check('Markdown 导出：包含全部 50 万字正文', md.length >= 500000 && md.includes('【局部更新测试】') && md.includes('（20）'), md.length)
  const buf = await (async () => { const t = performance.now(); const b = await buildDocx({ title: '测试', docTitle: '50 万字', chapters: edited, formatted, references: [] }); console.log(`     buildDocx 500k: ${(performance.now() - t).toFixed(1)}ms`); return b })()
  check('DOCX 导出：生成有效 zip（含 500k 正文）', buf && buf.length > 20000 && buf[0] === 0x50 && buf[1] === 0x4b, buf && buf.length)

  /* ── 单章 50 万字（最坏情况） ── */
  const gid = 'p_long_giant'
  store.createProject({ id: gid, name: '单章 50 万字', outlineRevision: 0, createdAt: now, updatedAt: now })
  const giantText = makeText(500000, 3)
  const giant = [{ id: 'cg', title: '巨型章', draft: giantText, noteIds: [], fileIds: [], refKeys: [], storyboard: [], children: [], targetWords: 0 }]
  time('saveOutline 单章 500k', () => store.saveOutline(gid, giant))
  const giantLoaded = time('getOutline 单章 500k', () => store.getOutline(gid))
  check('单章 50 万字：保存 / 读取字符数精确一致', giantLoaded[0].draft.length === 500000 && giantLoaded[0].draft === giantText)
  const giant2 = [{ ...giantLoaded[0], draft: giantLoaded[0].draft + '尾' }]
  time('saveOutline 单章 500k 增量更新', () => store.saveOutline(gid, giant2))
  const giantAfter = store.getOutline(gid)
  check('单章 50 万字：增量更新落盘且旧内容不丢失', giantAfter[0].draft.length === 500001 && giantAfter[0].draft.startsWith(giantText.slice(0, 1000)) && giantAfter[0].draft.endsWith('尾'))

  const stat = fs.statSync(path.join(projectDir(pid), 'chapters', 'c1.md'))
  console.log(`     单章 2.5 万字文件 ${stat.size} 字节；单章 50 万字文件 ${fs.statSync(path.join(projectDir(gid), 'chapters', 'cg.md')).size} 字节`)
} finally {
  fs.rmSync(dataDir, { recursive: true, force: true })
}

if (fails) {
  console.error(`\n${fails} / ${total} 项失败`)
  process.exit(1)
}
console.log(`\nlongtext stress ok（${total} 项）`)
