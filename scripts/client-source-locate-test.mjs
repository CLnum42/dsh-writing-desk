// 回归测试（纯 Node，无需浏览器）：文件段落笔记的「回到原文」定位。
//
// 定位是纯客户端做的：原文与块正文走同一套归一化（去空白、Markdown 记号、列表符号、括号类标点），
// 在归一化原文里找块正文（整段 → 前缀），再用索引映射还原回原文区间，渲染 <pre> 时把命中区间包进 <mark class="wd-filemark">。
// 覆盖：Markdown 原文（加粗 / ==高亮== / 链接 / 列表 / 引用 / 标题）、Word 提取文本、笔记被改过时用原段锚、
// 文件被改过时退到前缀、找不到时老实返回 null、paintFilePre 的 DOM 产物。
//
// 运行：node scripts/client-source-locate-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sharedSources } from './shared-source.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'src/client')
const parts = fs.readdirSync(dir).filter(n => /^\d.*\.js$/.test(n)).sort().map(n => fs.readFileSync(path.join(dir, n), 'utf8').trimEnd() + '\n')
const body = [...sharedSources(root), ...parts].join('\n')

class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase()
    this.nodeType = 1
    this.children = []
    this.parentElement = null
    this.attributes = {}
    this.style = {}
    this.className = ''
    this._text = ''
    this.classList = {
      add() {}, remove() {}, contains: () => false, toggle() { return false },
    }
    this.dataset = {}
  }
  setAttribute(k, v) { this.attributes[k] = String(v) }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null }
  removeAttribute(k) { delete this.attributes[k] }
  appendChild(c) { c.parentElement = this; this.children.push(c); return c }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c }
  remove() {}
  addEventListener() {}
  removeEventListener() {}
  contains() { return true }
  querySelector() { return null }
  querySelectorAll() { return [] }
  get textContent() { return this.children.length ? this.children.map(c => c.textContent || '').join('') : this._text }
  set textContent(v) { this.children = []; this._text = String(v) }
  get innerHTML() { return '' }
  set innerHTML(_v) {}
}
const doc = {
  baseURI: 'http://localhost/', body: new El('body'), head: new El('head'), documentElement: new El('html'), activeElement: null,
  createElement: t => new El(t),
  createTextNode: t => ({ nodeType: 3, textContent: String(t), parentElement: null }),
  getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, removeEventListener() {}, contains: () => true,
}
const win = { innerWidth: 1440, innerHeight: 900, addEventListener() {}, removeEventListener() {}, matchMedia: null, getComputedStyle: () => ({}), location: { href: 'http://localhost/' } }
const store = new Map()
const localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }
const fakeFetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }), text: async () => '{}' })

const factorySrc = `
  const module = { exports: {} }
  const exports = module.exports
  const React = { createElement: () => ({}), useRef: () => ({ current: null }), useEffect: () => {} }
  const inject = ['slots']
  ${body}
  return {
    S,
    sourceNormalize, sourceNormalizeWithMap, locateInSource, paintFilePre,
    get openSourceLocateModal() { return openSourceLocateModal },
  }
`
const client = new Function('require', 'window', 'document', 'localStorage', 'fetch', 'console', factorySrc)(
  () => ({ createElement: () => ({}), useRef: () => ({ current: null }), useEffect: () => {} }),
  win, doc, localStorage, fakeFetch, console,
)
const { sourceNormalize, locateInSource, paintFilePre } = client

let fails = 0
let total = 0
function check(name, cond, detail) {
  total++
  if (cond) return
  fails++
  console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`)
}

/* ── 归一化 ── */
check('归一化去空白与 Markdown 记号', sourceNormalize('**类型学进路**：关注 ==底本== 与 [引注](u)') === '类型学进路：关注底本与引注u', sourceNormalize('**类型学进路**：关注 ==底本== 与 [引注](u)'))
check('归一化去列表符号与全角括号', sourceNormalize('• 要点（一）\n· 要点二') === '要点一要点二', sourceNormalize('• 要点（一）\n· 要点二'))

/* ── Markdown 原文（与 chunkMarkdown 产出的块正文一致） ── */
const md = [
  '# 翻译风格阅读笔记',
  '',
  '## 一、理论视角',
  '',
  '**类型学进路**：关注合作分工、责任划分与署名方式（House 1997）。',
  '',
  '## 二、实证研究',
  '',
  '- 计量进路：关注词汇、句法与语篇层面的统计差异。',
  '- 语料库规模从 3 万词到 40 万词不等。',
  '  并注意底本控制问题。',
  '',
  '> 引文：风格是译者留下的指纹（Baker 2000: 245）。',
].join('\n')

// ① 带加粗的段落：块正文已清理记号，原文里带 **
{
  const block = '类型学进路：关注合作分工、责任划分与署名方式（House 1997）。'
  const hit = locateInSource(md, [block])
  check('Markdown 加粗段落能定位', !!hit)
  const slice = md.slice(hit.start, hit.end)
  check('定位范围覆盖整段（含原始记号）', slice === '**类型学进路**：关注合作分工、责任划分与署名方式（House 1997）。', JSON.stringify(slice))
  check('整段命中 exact=true', hit.exact === true)
  check('起点落在 ** 处', md.slice(hit.start - 2, hit.start + 1) === '\n**' || md.slice(hit.start, hit.start + 2) === '**')
}

// ② 列表块（多行、续行缩进、• 前缀）：块正文来自 chunkMarkdown 的列表拼法
{
  const block = '• 计量进路：关注词汇、句法与语篇层面的统计差异。\n• 语料库规模从 3 万词到 40 万词不等。 并注意底本控制问题。'
  const hit = locateInSource(md, [block])
  check('Markdown 列表块能定位', !!hit)
  check('列表块起点在 "- 计量进路"', md.slice(hit.start, hit.start + 2) === '- ')
  check('列表块覆盖到续行末尾', md.slice(hit.start, hit.end).endsWith('并注意底本控制问题。'), JSON.stringify(md.slice(hit.start, hit.end)))
}

// ③ 引用块（> 前缀在原文，块正文没有）
{
  const block = '引文：风格是译者留下的指纹（Baker 2000: 245）。'
  const hit = locateInSource(md, [block])
  check('Markdown 引用块能定位（含行首 > 记号）', !!hit && md.slice(hit.start, hit.end) === '> ' + block, hit && JSON.stringify(md.slice(hit.start, hit.end)))
}

/* ── Word 提取文本（parseDocx 产出的 markdown：标题带 #，段间空行） ── */
const docxText = [
  '## 第三章 语料与方法',
  '',
  '本研究选取三个语料库，分别对应不同年代的译本。',
  '',
  '数据清洗后共得到 1284 个句对。',
].join('\n')
{
  const block = '数据清洗后共得到 1284 个句对。'
  const hit = locateInSource(docxText, [block])
  check('Word 提取文本能定位', !!hit && docxText.slice(hit.start, hit.end) === block)
}

/* ── 笔记被改过：原段锚优先 → 仍定位到原文 ── */
{
  const edited = '我的批注：这段提醒我检查底本。'
  const orig = '数据清洗后共得到 1284 个句对。'
  const hit = locateInSource(docxText, [orig, edited])
  check('笔记正文被改过时用原段锚仍能定位', !!hit && docxText.slice(hit.start, hit.end) === orig)
  const hit2 = locateInSource(docxText, [edited, orig])
  check('原段锚排在后也能退化到第二候选', !!hit2 && docxText.slice(hit2.start, hit2.end) === orig)
}

/* ── 原文被改过：末尾有出入 → 退到前缀，标出开头 ── */
{
  const orig = '本研究选取三个语料库，分别对应不同年代的译本，其规模与体裁各不相同。'
  const hit = locateInSource(docxText, [orig])
  check('原文尾部有出入时退回前缀命中', !!hit && hit.exact === false)
  check('前缀命中仍落在这一段里', !!hit && docxText.slice(hit.start, hit.end).startsWith('本研究选取三个语料库'))
}

/* ── 找不到 ── */
{
  check('完全对不上时返回 null', locateInSource(docxText, ['这句话原文里根本没有出现过']) === null)
  check('空原文返回 null', locateInSource('', ['任意内容']) === null)
  check('太短（<4 字）不瞎标', locateInSource(docxText, ['语料']) === null)
}

/* ── paintFilePre：DOM 产物 ── */
{
  const pre = doc.createElement('pre')
  const orig = '数据清洗后共得到 1284 个句对。'
  const r = paintFilePre(pre, docxText, [orig])
  check('paintFilePre 命中', r.found === true && !!r.mark)
  check('mark 文本 === 命中段', r.mark && r.mark.textContent === orig)
  check('mark 带 wd-filemark 类', r.mark && r.mark.className === 'wd-filemark')
  check('pre 文本与原文字符一致（标记不丢字）', pre.textContent === docxText, pre.textContent)
  check('pre 子节点为 文本 + mark + 文本', pre.children.length === 3 && pre.children[1] === r.mark)

  const pre2 = doc.createElement('pre')
  const r2 = paintFilePre(pre2, docxText, ['完全对不上的一段话啊'])
  check('paintFilePre 未命中：整篇照常展示、无 mark', r2.found === false && r2.mark === null && pre2.textContent === docxText && pre2.children.length === 0)

  const pre3 = doc.createElement('pre')
  const r3 = paintFilePre(pre3, '', ['任意内容'])
  check('paintFilePre 空文本给占位', r3.found === false && pre3.textContent === '（无文字内容）')
}

/* ── 入口暴露 ── */
check('openSourceLocateModal 已定义', typeof client.openSourceLocateModal === 'function')
const built = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
check('构建产物 client.js 含回源实现', built.includes('wd-filemark') && built.includes('openSourceLocateModal'))
// 构建产物默认压缩，函数调用名会被缩短；入口接线数量按未压缩源码核对，产物只核对用户可见文案。
const clientSources = fs.readdirSync(path.join(root, 'src/client')).filter(n => n.endsWith('.js')).map(n => fs.readFileSync(path.join(root, 'src/client', n), 'utf8')).join('\n')
// 停靠 / 速读复用统一笔记详情卡后，原只读卡片页脚的「回到原文」并入同一张卡的 ⋯ 菜单，不再单独多一处
check('各入口（素材行 / 统一详情卡 ⋯ 菜单 / Zotero 批量挑选）都接上了回到原文', built.includes('回到原文') && built.includes('定位原文') && (clientSources.match(/openSourceLocateModal\(/g) || []).length >= 4)
// 资料池摘除后 POST /notes/file-candidates 已 404：回到原文只读 GET /files/:id/text，不得再请求已摘除接口
check('回到原文只读原文文本，不再调用已摘除的 notes/file-candidates 接口', !clientSources.includes('file-candidates') && !clientSources.includes('fetchFileCandidatesRequest'))

console.log(fails ? `✗ ${fails}/${total} 失败` : `✓ ${total}/${total} 通过`)
process.exit(fails ? 1 : 0)