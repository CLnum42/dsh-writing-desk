// 架构护栏（纯 Node，无需浏览器）：
//   1) 服务端模块（index.js + src 排除 client/editor/assets）相对 import 不得成环；
//   2) 客户端逻辑模块（拆分文件按原逻辑名合并）之间不得通过函数调用形成环；
//   3) 服务端/共享导出：未在别处引用的导出必须登记在基线里，基线也不许留过期项；
//   4) src/shared 是叶子层：只允许同目录具名 import，不 re-export，不碰 node:* / window / document / process.env；
//   5) 体量红线：服务端模块 ≤500 行（store.js ≤600）、客户端非样式文件 ≤600 行、editor/index.js ≤1000 行；
//   6) src/api 路由处理器不直接导入 node:fs / node:fs/promises / node:child_process（文件访问走 store 或领域服务）；
//   7) src/api 路由处理器单个方法 ≤60 行（体量大的业务下沉到领域服务模块）。
//
// 运行：node scripts/architecture-guard-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { logicalClientName, clientModuleFiles } from './client-source.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let total = 0
let fails = 0
function check(name, cond, detail) {
  total++
  if (cond) { console.log('ok   ' + name); return }
  fails++
  console.error('FAIL ' + name + (detail ? '\n     ' + detail : ''))
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'assets'].includes(e.name)) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(js|mjs)$/.test(e.name)) out.push(p)
  }
  return out
}
const rel = f => path.relative(root, f).split(path.sep).join('/')
const selfPath = fileURLToPath(import.meta.url)
const allCode = [...walk(path.join(root, 'src')), path.join(root, 'index.js'), ...walk(path.join(root, 'scripts'))]
const contents = new Map(allCode.map(f => [f, fs.readFileSync(f, 'utf8')]))
const serverFiles = allCode.filter(f => f === path.join(root, 'index.js')
  || (f.startsWith(path.join(root, 'src')) && !f.startsWith(path.join(root, 'src/client')) && !f.startsWith(path.join(root, 'src/editor'))))

/** 去掉注释与字符串字面量（保留代码结构），用于标识符级静态检查。 */
function stripCode(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, '""')
}

/** 有向图找环，返回环路径列表（每条形如 A -> B -> A）。 */
function findCycles(graph) {
  const color = {}
  const stack = []
  const cycles = []
  function dfs(n) {
    color[n] = 1
    stack.push(n)
    for (const m of graph[n] || []) {
      if (color[m] === 1) cycles.push([...stack.slice(stack.indexOf(m)), m].join(' -> '))
      else if (!color[m]) dfs(m)
    }
    stack.pop()
    color[n] = 2
  }
  for (const n of Object.keys(graph)) if (!color[n]) dfs(n)
  return cycles
}

/* ───────── 1) 服务端相对 import 不成环 ───────── */
{
  const graph = {}
  const missing = []
  for (const f of serverFiles) {
    const src = contents.get(f)
    const deps = []
    for (const m of src.matchAll(/(?:import|export)\s+(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/g)) {
      const spec = m[1]
      if (!spec.startsWith('.')) continue
      let target = path.resolve(path.dirname(f), spec)
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        if (fs.existsSync(target + '.js')) target += '.js'
        else if (fs.existsSync(path.join(target, 'index.js'))) target = path.join(target, 'index.js')
        else { missing.push(`${rel(f)} -> ${spec}`); continue }
      }
      const key = rel(target)
      if (key.startsWith('src/') || key === 'index.js') deps.push(key)
    }
    graph[rel(f)] = [...new Set(deps)]
  }
  const cycles = findCycles(graph)
  check('服务端相对 import 无环', cycles.length === 0, cycles.slice(0, 5).join('\n     '))
  check('服务端相对 import 的目标文件都存在', missing.length === 0, missing.slice(0, 8).join('\n     '))
}

/* ───────── 2) 客户端逻辑模块函数调用不成环 ───────── */
{
  const clientDir = path.join(root, 'src', 'client')
  const files = fs.readdirSync(clientDir).filter(n => /^\d.*\.js$/.test(n) && !n.includes('styles')).sort()
  const logicals = [...new Set(files.map(n => logicalClientName(n, clientDir)))].sort()
  const srcOf = {}
  for (const name of logicals) srcOf[name] = clientModuleFiles(clientDir, name).map(f => fs.readFileSync(path.join(clientDir, f), 'utf8')).join('\n')
  const owner = {}
  const dup = []
  for (const name of logicals) {
    const src = stripCode(srcOf[name])
    for (const m of src.matchAll(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm)) {
      if (owner[m[1]] === undefined) owner[m[1]] = name
      else if (owner[m[1]] !== name) dup.push(`${m[1]}：${owner[m[1]]} / ${name}`)
    }
  }
  const graph = {}
  for (const name of logicals) {
    const src = stripCode(srcOf[name])
    const deps = new Set()
    for (const [fn, own] of Object.entries(owner)) {
      if (own === name) continue
      const pat = new RegExp(`(?<![\\.\\w$])${fn.replace(/\$/g, '\\$')}\\s*\\(`)
      if (pat.test(src)) deps.add(own)
    }
    graph[name] = [...deps].sort()
  }
  const cycles = findCycles(graph)
  check('客户端逻辑模块之间无循环依赖', cycles.length === 0, cycles.slice(0, 5).join('\n     '))
  check('客户端跨文件没有重名顶层函数', dup.length === 0, dup.slice(0, 8).join('\n     '))
}

/* ───────── 3) 已登记死导出基线：只许减少、不许新增 ───────── */
// 审计登记的服务端/共享内部导出：目前只在定义文件内使用、未被其它文件引用。
// 新导出必须被别处引用；清理掉一个就从这里删掉一项（基线过期会失败，防止名单腐烂）。
const DEAD_EXPORT_BASELINE = {
  'src/ai-tasks.js': ['AI_TASK_ERROR_CHARS', 'AI_TASK_RESPONSE_CHARS', 'AI_TASK_SYSTEM_CHARS', 'clipAiTaskText'],
  'src/ai-threads.js': ['AI_MESSAGE_CHARS_LIMIT', 'AI_THREADS_SCHEMA', 'AI_THREAD_TOTAL_CHARS_LIMIT', 'normalizeAiThreadScopeKey'],
  'src/assistant-context.js': ['READABLE_KIND_LABELS'],
  'src/assistant-memory.js': ['ASSISTANT_MEMORY_SCHEMA', 'ASSISTANT_MEMORY_TEXT_LIMIT', 'ASSISTANT_MEMORY_TYPES', 'emptyAssistantMemory'],
  'src/assistant-retrieval.js': ['RETRIEVAL_SCOPE_BOOST', 'retrievalObjectLabel'],
  'src/assistant-workspace-schema.js': ['WORKSPACE_ARTIFACT_LABELS', 'WORKSPACE_ARTIFACT_TYPES', 'WORKSPACE_EXCERPT_CHARS_LIMIT', 'WORKSPACE_ITEM_STATUSES', 'WORKSPACE_OBJECT_KINDS', 'WORKSPACE_OMIT_REASONS', 'WORKSPACE_PAYLOAD_CHARS_LIMIT', 'WORKSPACE_READ_REQUESTS_LIMIT', 'WORKSPACE_REF_MODES', 'WORKSPACE_REF_ORIGINS', 'WORKSPACE_REF_TYPES', 'WORKSPACE_TOTAL_CHARS_LIMIT', 'emptyAssistantWorkspace', 'normalizeTurnSnapshot'],
  'src/assistant-writeback.js': ['WRITEBACK_CONTEXT_CHARS'],
  'src/citations.js': ['STYLE_IDS', 'shortAuthor'],
  'src/docx-xml.js': ['drawingXml', 'imageSize', 'lineBreakRuns', 'runsXml', 'styledRunXml', 'tableXml'],
  'src/history.js': ['HISTORY_MAX_AGE_MS', 'HISTORY_THROTTLE_MS'],
  'src/http.js': ['readBody'],
  'src/note-merge.js': ['memberSnapshotOf', 'mergedTitle', 'remapOutlineNoteRefs'],
  'src/note-order.js': ['NOTE_ORDER_COLUMNS_MAX', 'NOTE_ORDER_ITEMS_MAX', 'NOTE_RANK_REASON_MAX'],
  'src/note-rank.js': ['columnNotesOf'],
  'src/shared/assistant-format.js': ['assistantNotePlain', 'assistantNoteSnippet', 'assistantQueryTokens'],
  'src/shared/citations-format.js': ['collectCommentCitationAttrs', 'formatCommentCitationItem'],
  'src/shared/ref-override.js': ['overrideCreatorLine', 'parseOverrideTags', 'refCreatorTypeLabel'],
  'src/shared/rich-text.js': ['RICH_MAX_DEPTH', 'RICH_MAX_NODES', 'RICH_MAX_TEXT', 'richLooksHtml'],
  'src/shared/style-profiles.js': ['getStylePreset'],
  'src/shared/writing-stats.js': ['WRITING_STATS_KEEP_DAYS', 'WRITING_STATS_SCHEMA', 'localHourOf', 'writingSlotOfHour'],
  'src/sse.js': ['sseSend'],
  'src/store.js': ['CURRENT_SCHEMA_VERSION'],
  'src/versions.js': ['defaultVersionLabel', 'isCommitSnapshot'],
  'src/zotero-html.js': ['looksLikeHtml'],
  'src/zotero-local.js': ['ZOTERO_LOCAL_DEFAULT_URL'],
  'src/zotero-media.js': ['zoteroAnnotationUrl'],
  'src/zotero.js': ['DEFAULT_ZOTERO_MCP_URL'],
}
{
  const actual = {}
  for (const f of serverFiles) {
    const txt = contents.get(f)
    const names = []
    for (const m of txt.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z0-9_$]+)/gm)) {
      const name = m[1]
      const pat = new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\b`, 'g')
      let refs = 0
      for (const [of, ot] of contents) if (of !== f && of !== selfPath) refs += (ot.match(pat) || []).length
      if (refs === 0) names.push(name)
    }
    if (names.length) actual[rel(f)] = names.sort()
  }
  const unexpected = []
  const stale = []
  for (const [file, names] of Object.entries(actual)) {
    const known = new Set(DEAD_EXPORT_BASELINE[file] || [])
    for (const n of names) if (!known.has(n)) unexpected.push(`${file} 新增未被引用的导出：${n}`)
  }
  for (const [file, names] of Object.entries(DEAD_EXPORT_BASELINE)) {
    const now = new Set(actual[file] || [])
    for (const n of names) if (!now.has(n)) stale.push(`${file} 基线已过期（已不再未引用或已删除）：${n}`)
  }
  check('没有新增未被引用的服务端/共享导出', unexpected.length === 0, unexpected.slice(0, 8).join('\n     '))
  check('死导出登记基线无过期项', stale.length === 0, stale.slice(0, 8).join('\n     '))
}

/* ───────── 4) src/shared 是叶子层 ───────── */
{
  const sharedDir = path.join(root, 'src', 'shared')
  const sharedFiles = fs.readdirSync(sharedDir).filter(n => n.endsWith('.js'))
  const offenders = []
  const sharedNames = new Set(sharedFiles)
  for (const name of sharedFiles) {
    const raw = contents.get(path.join(sharedDir, name))
    const code = stripCode(raw)
    let rest = raw
    const siblingImport = /^[ \t]*import\s*\{([^}]*)\}\s*from\s*['"]\.\/([A-Za-z0-9._-]+\.js)['"];?[ \t]*$/gm
    for (const m of raw.matchAll(siblingImport)) {
      if (!sharedNames.has(m[2])) offenders.push(`${name} 导入不存在的 shared/${m[2]}`)
      if (!m[1].trim()) offenders.push(`${name} 含空的同目录 import`)
    }
    rest = raw.replace(siblingImport, '')
    if (/^\s*import\b/m.test(rest)) offenders.push(`${name} 含非法的 import（仅允许同目录单行具名 import）`)
    if (/^\s*export\s+\{[^}]*\}\s+from\b/m.test(rest) || /^\s*export\s+\*/m.test(rest)) offenders.push(`${name} 含 re-export`)
    if (/\brequire\s*\(/.test(code)) offenders.push(`${name} 调用 require()`)
    if (/\bprocess\.env\b/.test(code)) offenders.push(`${name} 读 process.env`)
    if (/\b(?:window|document)\s*\./.test(code)) offenders.push(`${name} 访问 window / document`)
    if (/from\s+['"]node:/.test(raw)) offenders.push(`${name} 引用 node:`)
    if (/^\s*import\b/m.test(raw) && /^\s*import\b[^\n]*\.\.\//m.test(raw)) offenders.push(`${name} 越级引用 shared 之外`)
  }
  const localesDir = path.join(root, 'src', 'locales')
  if (fs.existsSync(localesDir)) {
    for (const name of fs.readdirSync(localesDir).filter(n => n.endsWith('.js'))) {
      const raw = contents.get(path.join(localesDir, name)) || ''
      const code = stripCode(raw)
      if (/^\s*import\b/m.test(raw) || /^\s*export\s+(?!\s*const\b)/m.test(raw)) offenders.push(`locales/${name} 只能导出 const 纯数据、禁止 import`)
      if (/\bprocess\.env\b/.test(code) || /\b(?:window|document)\s*\./.test(code)) offenders.push(`locales/${name} 访问宿主 / Node 环境`)
    }
  }
  check('src/shared 只可同目录具名 import、不 re-export、不碰宿主与 Node 环境；src/locales 只导出纯 const 数据', offenders.length === 0, offenders.slice(0, 8).join('\n     '))
}

/* ───────── 5) 体量红线 ───────── */
{
  const lineCount = f => contents.get(f).split('\n').length
  const tooBigServer = []
  for (const f of serverFiles) {
    const r = rel(f)
    if (r.startsWith('src/shared/')) continue
    const max = r === 'src/store.js' ? 600 : 500
    if (lineCount(f) > max) tooBigServer.push(`${r} ${lineCount(f)} > ${max}`)
  }
  const clientDir = path.join(root, 'src', 'client')
  const tooBigClient = []
  for (const name of fs.readdirSync(clientDir).filter(n => n.endsWith('.js') && !n.includes('styles'))) {
    const f = path.join(clientDir, name)
    if (lineCount(f) > 600) tooBigClient.push(`${name} ${lineCount(f)} > 600`)
  }
  const editorIndex = path.join(root, 'src', 'editor', 'index.js')
  const editorTooBig = lineCount(editorIndex) > 1000 ? `${lineCount(editorIndex)} > 1000` : ''
  check('服务端模块体量在红线内', tooBigServer.length === 0, tooBigServer.slice(0, 8).join('\n     '))
  check('客户端非样式模块 ≤600 行', tooBigClient.length === 0, tooBigClient.slice(0, 8).join('\n     '))
  check('src/editor/index.js ≤1000 行', !editorTooBig, editorTooBig)
}

/* ───────── 6) api 路由处理器不直接碰文件系统 / 子进程 ───────── */
{
  const apiDir = path.join(root, 'src', 'api')
  const forbidden = /from\s+['"]node:(?:fs|fs\/promises|child_process)['"]/
  const offenders = []
  for (const name of fs.readdirSync(apiDir).filter(n => n.endsWith('.js'))) {
    const raw = contents.get(path.join(apiDir, name)) || ''
    if (forbidden.test(raw)) offenders.push(`src/api/${name}`)
  }
  check('src/api 路由处理器不导入 node:fs / node:child_process', offenders.length === 0, offenders.join('\n     '))
}

/* ───────── 7) api 路由处理器单个方法 ≤60 行 ───────── */
{
  const apiDir = path.join(root, 'src', 'api')
  const offenders = []
  let count = 0
  for (const name of fs.readdirSync(apiDir).filter(n => n.endsWith('.js')).sort()) {
    const lines = fs.readFileSync(path.join(apiDir, name), 'utf8').split('\n')
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^    (?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{$/)
      if (!m) continue
      let j = i + 1
      while (j < lines.length && !/^    \}[,;]?\s*$/.test(lines[j])) j++
      if (j >= lines.length) { offenders.push(`src/api/${name}:${i + 1} ${m[1]}（找不到闭合行）`); continue }
      count++
      const len = j - i + 1
      if (len > 60) offenders.push(`src/api/${name}:${i + 1} ${m[1]}（${len} 行）`)
    }
  }
  check('src/api 路由处理器单方法 ≤60 行', offenders.length === 0, offenders.join('\n     '))
  check('src/api 处理器扫描覆盖全部方法（≥100 个）', count >= 100, `只扫到 ${count} 个`)
}

if (fails > 0) {
  console.error(`\n${fails} 项失败 / 共 ${total} 项`)
  process.exit(1)
}
console.log(`\narchitecture guard ok（${total} 项）`)
