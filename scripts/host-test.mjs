import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import * as plugin from '../index.js'
import { createProjectRecord } from '../src/project-service.js'
import { normalizeGitRemote } from '../src/git-backup-common.js'

const dataDir = '/tmp/wd-test-data'
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })
function pdir(id, base = dataDir) {
  try {
    for (const e of fs.readdirSync(path.join(base, 'projects'), { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue
      try {
        const p = JSON.parse(fs.readFileSync(path.join(base, 'projects', e.name, 'project.json'), 'utf8'))
        if (p && p.id === id) return path.join(base, 'projects', e.name)
      } catch { /* skip */ }
    }
  } catch { /* ignore */ }
  return path.join(base, 'projects', '__missing__')
}
// 数据目录旁的设置文件不会随目录删除，测试前一并清理，避免上次运行残留影响基线
fs.rmSync(`${dataDir}.git-settings.json`, { force: true })
fs.rmSync(`${dataDir}.backup-settings.json`, { force: true })
fs.rmSync(`${dataDir}.ocr-settings.json`, { force: true })
fs.rmSync('/tmp/wd-test-gh-mode', { force: true })
// Git/GitHub 备份测试：允许本地裸仓库作为 remote，并用假 gh 脚本核验私有仓库规则（不访问真实 GitHub）
process.env.WRITING_DESK_GIT_ALLOW_LOCAL = '1'
// 第七轮：本机 Zotero API 增量探测在自动化测试里默认指向不可用地址（各测试用自己的假 Zotero）。
process.env.WRITING_DESK_ZOTERO_LOCAL_URL = 'http://127.0.0.1:1'
process.env.WRITING_DESK_GIT_LOCAL_REMOTE_DIR = '/tmp/wd-test-github-remotes'
process.env.WRITING_DESK_GH_BIN = '/tmp/wd-test-fake-gh.sh'
fs.rmSync('/tmp/wd-test-github-remotes', { recursive: true, force: true })
fs.rmSync('/tmp/wd-test-gh-created', { force: true })
fs.writeFileSync('/tmp/wd-test-gh-mode', 'private')
fs.writeFileSync('/tmp/wd-test-gh-calls.log', '')
fs.writeFileSync('/tmp/wd-test-fake-gh.sh', `#!/bin/sh
echo "$@" >> /tmp/wd-test-gh-calls.log
MODE=$(cat /tmp/wd-test-gh-mode 2>/dev/null || echo private)
if [ "$1" = "auth" ] && [ "$2" = "status" ]; then echo "Logged in to github.com account testuser" >&2; exit 0; fi
if [ "$1" = "repo" ] && [ "$2" = "view" ]; then
  if [ "$MODE" = "public" ]; then echo '{"visibility":"PUBLIC","isPrivate":false}'; exit 0; fi
  if [ "$MODE" = "auto-create" ]; then
    if [ "$3" = "testuser/new-private-repo" ]; then
      if [ -f /tmp/wd-test-gh-created ]; then echo '{"visibility":"PRIVATE","isPrivate":true}'; exit 0; fi
      echo "Could not resolve to a Repository" >&2; exit 1
    fi
  fi
  echo '{"visibility":"PRIVATE","isPrivate":true}'; exit 0
fi
if [ "$1" = "repo" ] && [ "$2" = "create" ]; then
  touch /tmp/wd-test-gh-created
  exit 0
fi
exit 1
`, { mode: 0o755 })

let route = null
let lastLlmPrompt = ''
let lastLlmSystem = ''
const runtimeCleanups = []
const fakeCtx = {
  effect(fn) {
    const d = fn()
    if (typeof d === 'function') runtimeCleanups.push(d)
    return d
  },
  llm: {
    listProviders: () => [{ id: 'mock', name: 'Mock' }],
    listModels: () => [{ id: 'mock-fast', name: 'Mock Fast' }],
    async *stream(options) {
      const userText = options && Array.isArray(options.messages) && options.messages[0] && Array.isArray(options.messages[0].content)
        ? String(options.messages[0].content[0].text || '') : ''
      lastLlmPrompt = userText
      lastLlmSystem = String((options && options.system) || '')
      // ② AI 提纲：段落改写（保留 ⟦N⟧ 占位）与空白节按笔记起草
      if (userText.includes('【输出】只输出 JSON，text 中必须保留全部')) {
        const m = userText.match(/【原文】\n([\s\S]*?)\n\n【输出】/)
        const text = JSON.stringify({ text: '改写：' + (m ? m[1] : '') })
        for (const ch of text.match(/[\s\S]{1,8}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      if (userText.includes('【输出】直接输出本节提纲建议文字。')) {
        const text = '一、起草要点一\n二、起草要点二'
        for (const ch of text.match(/[\s\S]{1,6}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // ② AI 提纲：节内整理沙盘（保留 ⟦N⟧ 占位，返回完整 blocks 数组）
      if (userText.includes('【输出】只输出 JSON，blocks 数组必须完整保留全部')) {
        let blocks = [{ type: 'paragraph', text: '整理后的段落' }]
        const m = userText.match(/【本节规划稿】\n([\s\S]*?)\n\n【受保护对象】/)
        if (m) {
          try {
            const src = JSON.parse(m[1])
            blocks = src.map(b => b.type === 'paragraph' ? { type: 'paragraph', text: '整理：' + b.text } : b)
            blocks.push({ type: 'paragraph', text: '新增整理要点' })
          } catch { /* keep default */ }
        }
        const text = JSON.stringify({ blocks, crossSectionSuggestions: [] })
        for (const ch of text.match(/[\s\S]{1,12}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // AI 写作统一入口：笔记 / 规划 / 章节 / 选区的模拟回包
      if (userText.includes('【引号测试】')) {
        const text = '他说"你好"，又说"再见"。English: "hi".'
        for (const ch of text.match(/[\s\S]{1,6}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      if (userText.includes('【当前笔记正文】') || userText.includes('【当前规划稿】') || (userText.includes('【本次要求】') && userText.includes('【硬性约束】')) || userText.includes('【修改要求】')) {
        const text = '统一 AI 写作模拟结果。'
        for (const ch of text.match(/[\s\S]{1,6}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // B2-2 延伸阅读：回答里夹带 wd-need 代码块（合法 note + chapter，另夹带不存在 id 与非法类型），验证服务端过滤与 displayText 清洗
      if (userText.includes('【B2-TEST-NEED】')) {
        const idm = userText.match(/【B2-NEED-ID】([^\s，。\n]+)/)
        const needId = idm ? idm[1].trim() : ''
        const body = '先给初步判断：还需核对绪论笔记。\n```wd-need\n' + JSON.stringify({ read: [{ kind: 'note', id: needId, locator: '关键段' }, { kind: 'chapter', id: 'b2c1', locator: '' }, { kind: 'note', id: 'ghost', locator: '' }, { kind: 'bogus', id: 'x' }, { kind: 'fileChunk', id: 'r4f1', locator: '' }], question: '需要核对绪论笔记' }) + '\n```\n请确认是否读取。'
        for (const ch of body.match(/[\s\S]{1,24}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      if (userText.includes('【输出语言】English（abstract')) {
        const text = JSON.stringify({
          abstract: 'This study examines narrative voice and translatorial mediation in English academic prose. '.repeat(8),
          keywords: ['translatorial voice and narrative focalization', 'domestication', 'foreignization'],
        })
        for (const ch of text.match(/[\s\S]{1,16}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // P2 笔记 AI 要点：返回带编号、重复、空项、超长的条目，验证服务端解析清洗与 5 条上限
      if (userText.includes('【输出】只输出 JSON：{"points"')) {
        const points = [
          '  第一条要点：研究背景与问题意识。 ',
          '2. 第二条要点：两种翻译策略的比较。',
          '第一条要点：研究背景与问题意识。',
          '',
          '- 第三条要点：需要补充材料支撑。',
          '第四条要点：术语统一需要专门说明。',
          '第五条要点：结论部分应回应研究问题。',
          '第六条要点：超过五条上限应被截断。',
        ]
        const text = JSON.stringify({ points })
        for (const ch of text.match(/[\s\S]{1,12}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // P2 批量建议归类：动态取章节与笔记 id，夹带重复推荐、未知笔记、未知章节验证清洗
      if (userText.includes('【待归类笔记】')) {
        const outlinePart = userText.split('【全书大纲】')[1]?.split('【待归类笔记】')[0] || ''
        const notesPart = userText.split('【待归类笔记】')[1] || ''
        const chs = [...outlinePart.matchAll(/\[([^\]]+)\]/g)].map(m => m[1])
        const nids = [...notesPart.matchAll(/^\[([^\]]+)\]/gm)].map(m => m[1])
        const suggestions = [
          { noteId: nids[0], chapterId: chs[1] || chs[0], reason: '讨论翻译策略的比较与差异' },
          { noteId: nids[0], chapterId: chs[0], reason: '重复推荐应忽略，保留第一条' },
          { noteId: nids[1], chapterId: chs[0], reason: '提供研究背景与问题意识' },
          { noteId: 'n_missing', chapterId: chs[0], reason: '未知笔记应过滤' },
          { noteId: nids[1], chapterId: 'c_missing', reason: '未知章节应过滤' },
        ]
        const text = '```json\n' + JSON.stringify({ suggestions }) + '\n```'
        for (const ch of text.match(/[\s\S]{1,12}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // P2 批注合并为阅读小结：返回带代码块围栏的 JSON
      if (userText.includes('【选中的批注】')) {
        const text = '```json\n' + JSON.stringify({
          title: '两种译本的策略差异',
          content: '第一批注指出归化策略便于目标读者接受（p.2），第二批注则强调异化保留异域色彩（p.4）。\n\n## 可继续追踪的问题\n- 对照两处批注检查术语译名的统一。\n- 补读译者序言，核对策略自述。',
        }) + '\n```'
        for (const ch of text.match(/[\s\S]{1,12}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // P0 本节 AI 检查：回一条能定位的问题 + 一条正文中不存在的 quote + 一条未知 category，验证服务端校验
      if (userText.includes('【待检查草稿】')) {
        const text = JSON.stringify({ issues: [
          { category: 'evidence', quote: '这是需要检查的句子。', problem: '论断缺少材料支撑', suggestion: '补充来自本节笔记或文献的依据' },
          { category: 'language', quote: '模型编造的不存在于草稿的句子', problem: '不应出现', suggestion: '不应出现' },
          { category: 'bogus', quote: '这是需要检查的句子。', problem: '未知类别', suggestion: '应被丢弃' },
        ] })
        for (const ch of text.match(/[\s\S]{1,16}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // P1 AI 规划：只输出 Markdown 规划稿（代码块围栏由服务端清洗）
      if (userText.includes('【全书大纲】') && userText.includes('不是正文')) {
        const text = '```markdown\n## 本节论证安排\n1. 先交代研究背景。\n2. 结合「测试笔记」展开分析。\n3. 引用一处文献 [[cite:67VZPMAM]]。\n```'
        for (const ch of text.match(/[\s\S]{1,16}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // P1 检查大纲与材料：动态取提示词中的真实章节 / 笔记 id，夹带越界与未知类型验证清洗
      if (userText.includes('【大纲与已挂材料】')) {
        const chs = [...userText.matchAll(/## \[([^\]]+)\]/g)].map(m => m[1])
        const noteLine = userText.match(/已挂笔记：\n- \[([^\]]+)\]/)
        const nid = noteLine ? noteLine[1] : ''
        const issues = [
          { kind: 'misplaced-note', chapterId: chs[0], noteId: nid, problem: '笔记主题与本节点规划不符', suggestion: '移到第二章' },
          { kind: 'duplicate-topic', chapterId: chs[0], relatedChapterId: chs[1], problem: '两章主题重复', suggestion: '合并或改写' },
          { kind: 'plan-requirement', chapterId: chs[0], problem: '规划偏离写作要求', suggestion: '对照要求重写规划' },
          { kind: 'misplaced-note', chapterId: 'c_missing', noteId: nid, problem: '不存在章节', suggestion: '应丢弃' },
          { kind: 'bogus', chapterId: chs[0], problem: '未知类型', suggestion: '应丢弃' },
        ]
        const text = JSON.stringify({ issues })
        for (const ch of text.match(/[\s\S]{1,16}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // P1 全文统稿·局部扫描：取本章正文首句作可定位 quote，另夹带定位失败条目验证丢弃
      if (userText.includes('【全文检查：本章局部扫描】')) {
        const m = userText.match(/【本章正文】\n([^\n]+)/)
        const firstLine = (m ? m[1] : '').trim()
        const quote = firstLine.slice(0, Math.min(8, firstLine.length))
        const issues = [
          { category: 'terminology', quote, problem: '同一术语前后写法不一致', suggestion: '统一为规范译名' },
          { category: 'terminology', quote: '正文里不存在的伪造句子', problem: '应丢弃', suggestion: '应丢弃' },
          { category: 'bogus', quote, problem: '未知类别应丢弃', suggestion: '应丢弃' },
        ]
        const text = JSON.stringify({ issues })
        for (const ch of text.match(/[\s\S]{1,16}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // P1 全文统稿·跨章一致性：动态取第二章首句作 quote；夹带越界章节验证清洗
      if (userText.includes('【全文检查：跨章一致性】')) {
        const chs = [...userText.matchAll(/## \[([^\]]+)\]/g)].map(m => m[1])
        const parts = userText.split(/^## \[[^\]]+\]/m).slice(1)
        const firstLineOf = part => { const mm = part.match(/开头摘录：([^\n]+)/); return mm ? mm[1].trim() : '' }
        const q = chs.length > 1 ? firstLineOf(parts[1] || '').slice(0, 6) : ''
        const issues = [
          { category: 'cohesion', chapterId: chs[1], relatedChapterId: chs[0], quote: q, problem: '与上一章衔接生硬', suggestion: '补一句承上启下的过渡' },
          { category: 'planning', chapterId: chs[0], problem: '规划中的一项任务尚未展开', suggestion: '对照规划补足这一部分' },
          { category: 'duplication', chapterId: 'c_bogus', relatedChapterId: chs[0], quote: q, problem: '越界章节应丢弃', suggestion: '应丢弃' },
        ]
        const text = JSON.stringify({ issues })
        for (const ch of text.match(/[\s\S]{1,16}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // P1 笔记挂接建议：动态取章节 id，夹带已挂章节与不存在章节验证清洗
      if (userText.includes('【笔记标题】') && userText.includes('只建议尚未关联的章节')) {
        const chs = [...userText.matchAll(/[-*]\s+\[([^\]]+)\]/g)].map(m => m[1])
        const linked = chs[0] || ''
        const other = chs[1] || chs[0]
        const suggestions = [
          { chapterId: other, reason: '可直接支撑该章的核心论证' },
          { chapterId: other, reason: '重复推荐应合并' },
          { chapterId: linked, reason: '已挂章节应过滤' },
          { chapterId: 'c_missing', reason: '不存在章节应过滤' },
        ]
        const text = JSON.stringify({ suggestions })
        for (const ch of text.match(/[\s\S]{1,16}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // P3 核心观点：固定回 3 条（第 2 条带一个越界编号，第 3 条不挂笔记），用来验证服务端清洗
      if (userText.includes('【待聚类笔记】')) {
        const m = userText.match(/【待聚类笔记】（共 (\d+) 条）/)
        const n = m ? Number(m[1]) : 0
        const insights = [
          { claim: '观点一', notes: [1, 2], reason: '理由一' },
          { claim: '观点二', notes: [n, 999], reason: '理由二' },
          { claim: '观点三', notes: [], reason: '没挂笔记' },
        ]
        const text = JSON.stringify({ insights })
        for (const ch of text.match(/[\s\S]{1,16}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // P1e AI 相关性排序：按提示词里给出的笔记编号倒序排，每条带「理由i」
      if (userText.includes('【待排序笔记】')) {
        const m = userText.match(/【待排序笔记】（共 (\d+) 条）/)
        const n = m ? Number(m[1]) : 0
        const order = []
        for (let i = n; i >= 1; i--) order.push({ i, reason: '理由' + i })
        const ranked = JSON.stringify({ order })
        for (const ch of ranked.match(/[\s\S]{1,16}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // 规范提取：__proto__ 投毒测试——模型输出带原型键的 JSON 路径，服务端不得写到 Object.prototype
      if (userText.includes('__proto__ 投毒测试')) {
        const text = JSON.stringify({ '__proto__.pollutedByModel': 'yes', 'constructor.prototype.pollutedCtor': 'yes', 'citation.style': 'apa' })
        for (const ch of text.match(/[\s\S]{1,16}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // 规范提取（#11）：返回带代码块围栏的 JSON，验证服务端合并到 Profile
      if (userText.includes('作者指南原文')) {
        const text = '```json\n' + JSON.stringify({ name: '模型提取档案', 'citation.style': 'apa', 'structure.abstract.chars': { min: 120, max: 260 } }) + '\n```'
        for (const ch of text.match(/[\s\S]{1,16}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
      // 笔记 AI 摘要：验证服务端会清掉模型返回的引号
      if (userText.includes('卡片小标题')) {
        const text = '“测试摘要小标题”'
        for (const ch of text.match(/[\s\S]{1,8}/g) || []) { await new Promise(r => setTimeout(r, 1)); yield { type: 'text-delta', text: ch } }
        yield { type: 'finish', finish: { reason: { kind: 'stop' } } }
        return
      }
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
{
  // 无 Zotero 模式：创建项目不得触达 Zotero MCP，项目以未绑定状态落盘且不执行文献同步
  const offDir = '/tmp/wd-test-offline-create'
  fs.rmSync(offDir, { recursive: true, force: true })
  const { createStore: createOfflineStore } = await import('../src/store.js')
  const offStore = createOfflineStore(offDir)
  let zoteroTouched = false
  const unavailableZotero = {
    defaultLibraryID: async () => { zoteroTouched = true; throw new Error('不应连接 Zotero') },
    getCollections: async () => { zoteroTouched = true; throw new Error('不应连接 Zotero') },
    createCollection: async () => { zoteroTouched = true; throw new Error('不应连接 Zotero') },
  }
  const offlineCreated = await createProjectRecord(offStore, unavailableZotero, { name: '离线写作项目', zotero: { mode: 'none', includeSubcollections: true } })
  if (zoteroTouched) throw new Error('无 Zotero 模式不应调用 Zotero MCP')
  if (!offlineCreated.project || offlineCreated.project.zotero.libraryID !== null || offlineCreated.project.zotero.collectionKey !== '' || offlineCreated.project.zotero.rootCollectionKey !== null) throw new Error('无 Zotero 项目应保存为空绑定状态')
  if (offlineCreated.refs.length !== 0 || offlineCreated.warning) throw new Error('无 Zotero 项目不应返回文献或同步警告')
  if (offStore.listProjects().length !== 1) throw new Error('无 Zotero 项目未落盘')
  console.log('offline project create ok')
  fs.rmSync(offDir, { recursive: true, force: true })
}
plugin.apply(fakeCtx, { dataDir, zoteroMcpUrl: 'http://127.0.0.1:23120/mcp' })
console.log('route', route && route.path, route && route.kind)

// 测试夹具禁用 keep-alive：长同步 git/文件测试块后复用刚被服务端关闭的连接会导致 fetch ECONNRESET 偶发失败
const server = http.createServer((req, res) => { res.setHeader('connection', 'close'); route.handler(req, res) })
await new Promise(r => server.listen(0, '127.0.0.1', r))
const port = server.address().port
const base = `http://127.0.0.1:${port}/api/writing-desk`
async function J(method, path, body) {
  const res = await fetch(base + path, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  const ct = res.headers.get('content-type') || ''
  if (ct.includes('json')) { const j = await res.json(); if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${j.error}`); return j }
  return res
}
{
  const health0 = await J('GET', '/health')
  console.log('health', JSON.stringify(health0))
  const pkgVersion = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
  if (health0.version !== pkgVersion) throw new Error(`health.version 应取 package.json 的版本号：${health0.version} !== ${pkgVersion}`)
}
{
  const kr = await fetch(`${base}/assets/katex.css`)
  const kcss = await kr.text()
  if (!kr.ok || !String(kr.headers.get('content-type')).includes('text/css') || !kcss.includes('.katex') || !kcss.includes('data:font/woff2;base64,')) throw new Error('katex css route failed: ' + kr.status)
  if (/url\(fonts\//.test(kcss)) throw new Error('katex css still references external fonts/ (安装副本没有 node_modules 时会 404)')
  if (!fs.existsSync(new URL('../src/assets/katex.css', import.meta.url))) throw new Error('src/assets/katex.css missing')
  const krCached = await fetch(`${base}/assets/katex.css`)
  if (!krCached.ok) throw new Error('katex css second fetch failed')
  console.log('katex css bytes', kcss.length)
}
const cols = await J('GET', '/zotero/collections'); console.log('collections', cols.collections.length)
const created = await J('POST', '/projects', { name: '测试项目', zotero: { mode: 'existing', collectionKey: 'V5MQ9I5W', includeSubcollections: false } })
const pid = created.project.id
console.log('project', pid, 'refs', created.refs.length, 'warning', created.warning)
const o = await J('PUT', `/projects/${pid}/outline`, { chapters: [{ title: '引言', requirement: '说明研究背景', targetWords: 500, children: [{ title: '1.1 背景' }] }, { title: '第二章' }] })
console.log('outline nodes', o.chapters.length, o.chapters[0].children.length)
const cid = o.chapters[0].id

{
  // P0-3 修订清单：项目返回 / 读写 / 状态流转 / 非法请求
  const { revisionFingerprint } = await import('../src/shared/review-checklist.js')
  const empty = await J('GET', `/projects/${pid}/review-list`)
  if (!empty.reviewList || empty.reviewList.schema !== 1 || Object.keys(empty.reviewList.items).length !== 0) throw new Error('review-list 初始应为空：' + JSON.stringify(empty))
  const proj0 = await J('GET', `/projects/${pid}`)
  if (!proj0.reviewList || proj0.reviewList.schema !== 1) throw new Error('项目 GET 应返回 reviewList')
  const fp = revisionFingerprint({ ruleId: 'lint.punctuation.half-width-comma', chapterId: cid, quote: '中文,标点' })
  const meta = { source: 'lint', ruleId: 'lint.punctuation.half-width-comma', chapterId: cid, sourceLabel: '文字体检', category: 'lint.punctuation', categoryLabel: '标点', severity: 'warn', title: '中文里的半角逗号', detail: '建议改为全角逗号', quote: '中文,标点', snippet: '中文,标点' }
  const badSt = await fetch(`${base}/projects/${pid}/review-list/${fp}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'bogus', ...meta }) })
  if (badSt.status !== 400) throw new Error('非法修订状态应返回 400：' + badSt.status)
  const badFp = await fetch(`${base}/projects/${pid}/review-list/not-a-fp`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'ignored', ...meta }) })
  if (badFp.status !== 404) throw new Error('非法指纹路径应返回 404：' + badFp.status)
  const ig = await J('PATCH', `/projects/${pid}/review-list/${fp}`, { status: 'ignored', ...meta })
  const saved = ig.reviewList && ig.reviewList.items && ig.reviewList.items[fp]
  if (!saved || saved.status !== 'ignored' || saved.ruleId !== meta.ruleId || saved.chapterId !== cid || typeof saved.updatedAt !== 'string') throw new Error('忽略状态未正确保存：' + JSON.stringify(ig))
  const proj1 = await J('GET', `/projects/${pid}`)
  if (!proj1.reviewList.items[fp] || proj1.reviewList.items[fp].status !== 'ignored') throw new Error('项目 GET 未带出已保存的修订状态')
  const rs = await J('PATCH', `/projects/${pid}/review-list/${fp}`, { status: 'resolved', ...meta })
  if (!rs.reviewList.items[fp] || rs.reviewList.items[fp].status !== 'resolved') throw new Error('已解决状态未保存：' + JSON.stringify(rs))
  const back = await J('PATCH', `/projects/${pid}/review-list/${fp}`, { status: 'pending', ...meta })
  if (back.reviewList.items[fp]) throw new Error('恢复未处理后应从 review-list.json 移除记录：' + JSON.stringify(back))
  const list2 = await J('GET', `/projects/${pid}/review-list`)
  if (Object.keys(list2.reviewList.items).length !== 0) throw new Error('恢复未处理后 review-list 应为空')
  console.log('P0-3 review-list persistence ok', fp)
}
{
  // P0-6 写作统计返回项目信息中的计划完成日期与全书目标字数（计划节奏用；不影响章节目标之和）
  const mp = await J('POST', '/projects', { name: '计划节奏接口测试' })
  const mpid = mp.project.id
  let mstats = await J('GET', `/projects/${mpid}/stats`)
  if (mstats.dueDate !== '' || mstats.projectTargetWords !== 0 || mstats.targetWords !== 0) throw new Error('未填计划信息时 stats 应返回空日期与 0：' + JSON.stringify({ dueDate: mstats.dueDate, projectTargetWords: mstats.projectTargetWords, targetWords: mstats.targetWords }))
  const mset = await J('PATCH', `/projects/${mpid}`, { meta: { dueDate: ' 2027-01-24 ', projectTargetWords: 10000 } })
  mstats = await J('GET', `/projects/${mpid}/stats`)
  if (mstats.dueDate !== '2027-01-24' || mstats.projectTargetWords !== 10000 || mstats.targetWords !== 0) throw new Error('计划信息未正确进入 stats：' + JSON.stringify({ dueDate: mstats.dueDate, projectTargetWords: mstats.projectTargetWords, targetWords: mstats.targetWords }))
  const mgot = await J('GET', `/projects/${mpid}`)
  if (!mgot.project.meta || mgot.project.meta.dueDate !== '2027-01-24' || mgot.project.meta.projectTargetWords !== 10000) throw new Error('项目信息未持久化：' + JSON.stringify(mgot.project.meta))
  await J('PATCH', `/projects/${mpid}`, { meta: { dueDate: '', projectTargetWords: 0 } })
  mstats = await J('GET', `/projects/${mpid}/stats`)
  if (mstats.dueDate !== '' || mstats.projectTargetWords !== 0) throw new Error('清空计划信息后 stats 应回到空值：' + JSON.stringify({ dueDate: mstats.dueDate, projectTargetWords: mstats.projectTargetWords }))
  console.log('P0-6 plan rhythm stats fields ok')
}

{
  // P0-4 全书搜索与替换：多范围搜索 / 分页 / 大小写与全词 / 富文本结构化节点保护 / 预览校验 / 快照与回滚
  const bp = await J('POST', '/projects', { name: '全书搜索替换测试' })
  const bid = bp.project.id
  const bo = await J('PUT', `/projects/${bid}/outline`, {
    chapters: [
      { title: '第一章 翻译研究', plan: '先梳理翻译研究计划' },
      { title: '第二章 附注', plan: '第二章计划' },
    ],
  })
  const bc1 = bo.chapters[0].id
  const bc2 = bo.chapters[1].id
  const doc1 = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: '翻译' }, { type: 'text', text: '研究', marks: [{ type: 'strong' }] }, { type: 'text', text: '这一句。' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '引用前' }, { type: 'citation', attrs: { key: 'NOT_IN_REF' } }, { type: 'text', text: '翻译研究结尾。' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '公式 ' }, { type: 'math_inline', attrs: { tex: '翻译研究' } }, { type: 'text', text: ' 不算' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '英文 Echo echo 测试。' }] },
    ],
  }
  await J('PUT', `/projects/${bid}/chapters/${bc1}/doc`, { doc: doc1 })
  await J('PUT', `/projects/${bid}/chapters/${bc2}/draft`, { draft: '第二章正文翻译研究 [[cite:KEYX]] `翻译研究` 结尾翻译。' })
  const bn = await J('POST', `/projects/${bid}/notes`, { title: '翻译笔记', content: '<p>这里是翻译研究笔记</p>' })
  if (!bn.note || !bn.note.id) throw new Error('search test note create failed')

  const s1 = await J('POST', `/projects/${bid}/search`, { query: '翻译研究', scopes: ['body'] })
  if (s1.total !== 3 || s1.groups.length !== 2) throw new Error('正文搜索应命中 3 处（跨粗体 1 + 引用后 1 + 旧稿 1，公式/代码里不算）：' + JSON.stringify(s1))
  if (s1.groups[0].scope !== 'body' || s1.groups[0].chapterId !== bc1 || s1.groups[0].matches.length !== 2) throw new Error('正文结果应按章节分组：' + JSON.stringify(s1.groups[0]))
  const s2 = await J('POST', `/projects/${bid}/search`, { query: '翻译', scopes: ['body'], pageSize: 2, page: 2 })
  if (s2.total !== 4 || s2.totalPages !== 2 || s2.page !== 2 || s2.groups.reduce((n, g) => n + g.matches.length, 0) !== 2) throw new Error('搜索分页应完整、不截断：' + JSON.stringify(s2))
  const sc = await J('POST', `/projects/${bid}/search`, { query: 'Echo', caseSensitive: true, wholeWord: true, scopes: ['body'] })
  if (sc.total !== 1) throw new Error('区分大小写 + 全词应只命中 Echo：' + JSON.stringify(sc))
  const sw = await J('POST', `/projects/${bid}/search`, { query: 'cho', caseSensitive: true, wholeWord: true, scopes: ['body'] })
  if (sw.total !== 0) throw new Error('全词匹配不应命中单词内部：' + JSON.stringify(sw))
  const sp = await J('POST', `/projects/${bid}/search`, { query: '翻译研究计划', scopes: ['plan'] })
  if (sp.total !== 1 || sp.groups[0].scope !== 'plan') throw new Error('大纲规划搜索失败：' + JSON.stringify(sp))
  const sn = await J('POST', `/projects/${bid}/search`, { query: '翻译研究笔记', scopes: ['notes'] })
  if (sn.total !== 1 || sn.groups[0].scope !== 'notes') throw new Error('笔记搜索失败：' + JSON.stringify(sn))
  if (created.refs && created.refs.length) {
    const rk = String(created.refs[0].key || '')
    const sr = await J('POST', `/projects/${pid}/search`, { query: rk, scopes: ['refs'] })
    if (!sr.groups.some(g => g.scope === 'refs')) throw new Error('文献题录搜索失败：' + JSON.stringify(sr))
  }

  const pv = await J('POST', `/projects/${bid}/search/replace/preview`, { query: '翻译研究', replacement: '改写' })
  if (pv.total !== 3 || !pv.baseHashes || !pv.baseHashes[bc1] || !pv.baseHashes[bc2] || pv.groups.length !== 2) throw new Error('替换预览结果不对：' + JSON.stringify(pv))
  if (!pv.groups[0].matches[0].oldText.includes('翻译研究') || !pv.groups[0].matches[0].newText.includes('改写')) throw new Error('预览差异文案不对')
  const beforeVersions = (await J('GET', `/projects/${bid}/versions`)).versions.length
  const ap1 = await J('POST', `/projects/${bid}/search/replace/apply`, { query: '翻译研究', replacement: '改写', selections: [`${bc1}:0`], baseHashes: pv.baseHashes })
  if (ap1.applied !== 1 || !ap1.undoVersionId || !ap1.version || ap1.version.reason !== 'before-replace') throw new Error('应用所选失败：' + JSON.stringify(ap1))
  const after1 = await J('GET', `/projects/${bid}/versions`)
  if (after1.versions.length !== beforeVersions + 1 || after1.versions[0].reason !== 'before-replace') throw new Error('替换前快照未保存')
  const d1 = await J('GET', `/projects/${bid}/chapters/${bc1}/doc`)
  const p1text = d1.doc.content[0].content.map(x => x.text || '').join('')
  const p2 = d1.doc.content[1].content
  if (p1text !== '改写这一句。' || !p2.some(x => x.type === 'citation' && x.attrs.key === 'NOT_IN_REF') || !p2.some(x => x.type === 'text' && x.text === '翻译研究结尾。')) throw new Error('应用所选只该改第一条，且保留引用节点：' + JSON.stringify(d1.doc))
  const d2a = await J('GET', `/projects/${bid}/chapters/${bc2}/doc`)
  if (!d2a.doc.content[0].content.some(x => x.type === 'text' && String(x.text).includes('翻译研究'))) throw new Error('未选中的章节不应被改动')

  const stale = await fetch(`${base}/projects/${bid}/search/replace/apply`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: '翻译研究', replacement: '改写', selections: [`${bc1}:0`], baseHashes: pv.baseHashes }) })
  if (stale.status !== 409) throw new Error('旧预览版本应 409：' + stale.status)
  const staleBody = await stale.json()
  if (staleBody.code !== 'SEARCH_STALE') throw new Error('旧预览版本应带 SEARCH_STALE 代码：' + JSON.stringify(staleBody))

  const pv2 = await J('POST', `/projects/${bid}/search/replace/preview`, { query: '翻译研究', replacement: 'X' })
  if (pv2.total !== 2) throw new Error('第二次预览应剩 2 处：' + JSON.stringify(pv2))
  const ap2 = await J('POST', `/projects/${bid}/search/replace/apply`, { query: '翻译研究', replacement: 'X', all: true, baseHashes: pv2.baseHashes })
  if (ap2.applied !== 2) throw new Error('应用全部失败：' + JSON.stringify(ap2))
  const d1b = await J('GET', `/projects/${bid}/chapters/${bc1}/doc`)
  const p2b = d1b.doc.content[1].content
  if (!p2b.some(x => x.type === 'citation' && x.attrs.key === 'NOT_IN_REF') || !p2b.some(x => x.type === 'text' && x.text === 'X结尾。')) throw new Error('替换不应改引用节点，正文应更新：' + JSON.stringify(d1b.doc))
  if (!d1b.doc.content[2].content.some(x => x.type === 'math_inline' && x.attrs.tex === '翻译研究')) throw new Error('公式内容不应被替换：' + JSON.stringify(d1b.doc.content[2]))
  const d2b = await J('GET', `/projects/${bid}/chapters/${bc2}/doc`)
  const c2nodes = d2b.doc.content[0].content
  const md2 = c2nodes.filter(x => x.type !== 'citation').map(x => x.text || '').join('')
  if (!c2nodes.some(x => x.type === 'citation' && x.attrs && x.attrs.key === 'KEYX') || !c2nodes.some(x => x.type === 'text' && x.text === '翻译研究' && Array.isArray(x.marks) && x.marks.some(m => m.type === 'code')) || !md2.includes('第二章正文X')) throw new Error('旧版 Markdown 替换应跳过引用和代码：' + JSON.stringify(c2nodes))
  // 快照可撤销：恢复替换前快照后正文回到替换前
  const restored = await J('POST', `/projects/${bid}/versions/${ap2.undoVersionId}/restore`, {})
  const ro = await J('GET', `/projects/${bid}/outline`)
  const r1 = ro.chapters.find(c => c.id === bc1)
  const r2 = ro.chapters.find(c => c.id === bc2)
  if (!r1 || !String(r1.draft).includes('改写这一句') || !String(r1.draft).includes('翻译研究结尾')) throw new Error('撤销后第一章未回到替换前：' + JSON.stringify(r1 && r1.draft))
  if (!r2 || !String(r2.draft).includes('第二章正文翻译研究')) throw new Error('撤销后第二章未回到替换前：' + JSON.stringify(r2 && r2.draft))
  console.log('P0-4 book search & replace ok', pv.total, ap2.applied)
}
const n1 = await J('POST', `/projects/${pid}/notes`, { title: '测试笔记', content: '这是笔记内容 [[cite:67VZPMAM]]', tags: ['t'] })
console.log('note created', n1.note.id)
const genRes = await fetch(`${base}/projects/${pid}/chapters/${cid}/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast' }) })
const genText = await genRes.text()
const doneLine = genText.split('\n').find(l => l.includes('"type":"done"'))
const doneEvt = JSON.parse(doneLine.slice(6))
console.log('sse done words', doneEvt.wordCount, 'issues', JSON.stringify(doneEvt.issues))
// 批次 3 #6：generate 接受可选 outline / lengthHint（数字按 100..4000 夹取，'target' 取本节目标字数），start 事件的 scope 带统计
const genB3Res = await fetch(`${base}/projects/${pid}/chapters/${cid}/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast', outline: '1. 先交代背景\n2. 再谈方法', lengthHint: '800' }) })
const genB3Text = await genB3Res.text()
const genB3Start = JSON.parse(genB3Text.split('\n').find(l => l.includes('"type":"start"')).slice(6))
if (!genB3Start.scope || genB3Start.scope.outlineIncluded !== true || genB3Start.scope.outlineChars !== '1. 先交代背景\n2. 再谈方法'.length || genB3Start.scope.lengthHint !== 800) throw new Error('generate 应透传 outline / lengthHint 到 scope：' + JSON.stringify(genB3Start.scope))
const genClampRes = await fetch(`${base}/projects/${pid}/chapters/${cid}/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast', lengthHint: 99999 }) })
const genClampStart = JSON.parse((await genClampRes.text()).split('\n').find(l => l.includes('"type":"start"')).slice(6))
if (!genClampStart.scope || genClampStart.scope.lengthHint !== 4000) throw new Error('lengthHint 过大应夹到 4000：' + JSON.stringify(genClampStart.scope))
console.log('generate outline/lengthHint ok')
const rev = await J('POST', `/projects/${pid}/revise`, { provider: 'mock', model: 'mock-fast', selection: '这是模拟', instruction: '润色', chapterTitle: '引言' })
console.log('revise text len', rev.text.length)
// AI 写作统一协议：preview（SSE）→ apply（写回 + 撤销）
{
  const nid = n1.note.id
  const target = { kind: 'note', targetId: nid }
  const pvRes = await fetch(`${base}/projects/${pid}/writing-ai/preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast', actionId: 'note.polish', target }) })
  const pvText = await pvRes.text()
  if (!pvRes.ok) throw new Error('writing-ai preview should 200: ' + pvRes.status + ' ' + pvText.slice(0, 200))
  const pvEvents = pvText.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6)))
  const pvStart = pvEvents.find(e => e.type === 'start')
  const pvDone = pvEvents.find(e => e.type === 'done')
  if (!pvStart || !pvStart.targetFingerprint || !Array.isArray(pvStart.applyOptions) || !pvStart.applyOptions.includes('append') || pvStart.outputKind !== 'markdown') throw new Error('writing-ai start 事件缺字段：' + JSON.stringify(pvStart))
  if (!pvEvents.some(e => e.type === 'delta') || !pvDone || pvDone.text !== '统一 AI 写作模拟结果。') throw new Error('writing-ai preview 流式回包不对：' + JSON.stringify(pvEvents))
  const applied = await J('POST', `/projects/${pid}/writing-ai/apply`, { actionId: 'note.polish', target, targetFingerprint: pvStart.targetFingerprint, text: pvDone.text, applyMode: 'append' })
  if (!applied.applied || !applied.undo || applied.undo.kind !== 'history' || applied.undo.noteId !== nid || !applied.undo.entryId || !applied.undo.afterUpdatedAt) throw new Error('writing-ai apply 回包不对：' + JSON.stringify(applied))
  const noteAfter = await J('GET', `/projects/${pid}/notes/${nid}`)
  if (!String(noteAfter.note.content).includes('这是笔记内容') || !String(noteAfter.note.content).includes('统一 AI 写作模拟结果')) throw new Error('writing-ai 追加写回失败：' + JSON.stringify(noteAfter.note.content))
  if (applied.undo.afterUpdatedAt !== noteAfter.note.updatedAt) throw new Error('writing-ai undo 基线应等于写后 updatedAt：' + JSON.stringify([applied.undo.afterUpdatedAt, noteAfter.note.updatedAt]))
  const staleUndoRes = await fetch(`${base}/projects/${pid}/history/notes/${nid}/restore`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ entryId: applied.undo.entryId, baseUpdatedAt: 'stale-updated-at' }) })
  const staleUndoBody = await staleUndoRes.json()
  if (staleUndoRes.status !== 409 || staleUndoBody.code !== 'NOTE_CONFLICT' || !String((await J('GET', `/projects/${pid}/notes/${nid}`)).note.content).includes('统一 AI 写作模拟结果')) throw new Error('笔记恢复基线过期应 409 NOTE_CONFLICT 且不改内容：' + staleUndoRes.status + ' ' + JSON.stringify(staleUndoBody))
  const undone = await J('POST', `/projects/${pid}/history/notes/${nid}/restore`, { entryId: applied.undo.entryId, baseUpdatedAt: applied.undo.afterUpdatedAt })
  const noteBack = await J('GET', `/projects/${pid}/notes/${nid}`)
  if (String(noteBack.note.content).includes('统一 AI 写作模拟结果')) throw new Error('writing-ai 撤销失败：' + JSON.stringify(noteBack.note.content))
  const staleApply = await fetch(`${base}/projects/${pid}/writing-ai/apply`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actionId: 'note.polish', target, targetFingerprint: 'stale-fp', text: 'x', applyMode: 'append' }) })
  const staleBody = await staleApply.json()
  if (staleApply.status !== 409 || staleBody.code !== 'TARGET_STALE') throw new Error('writing-ai 指纹过期应 409 TARGET_STALE：' + staleApply.status + ' ' + JSON.stringify(staleBody))
  console.log('writing-ai preview/apply/undo/stale ok')
  const val = await J('POST', `/projects/${pid}/writing-ai/validate`, { actionId: 'note.polish', target, text: '草稿内容', applyMode: 'append' })
  if (!val || !val.wordCount || val.empty !== false || !val.wordDelta || !Array.isArray(val.warnings)) throw new Error('writing-ai validate 回包不对：' + JSON.stringify(val))
  const valEmpty = await J('POST', `/projects/${pid}/writing-ai/validate`, { actionId: 'note.polish', target, text: '  ', applyMode: 'append' })
  if (!valEmpty || valEmpty.empty !== true || !valEmpty.warnings.some(w => w.code === 'EMPTY_OUTPUT')) throw new Error('writing-ai validate 空草稿校验不对：' + JSON.stringify(valEmpty))
  const valBadRes = await fetch(`${base}/projects/${pid}/writing-ai/validate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ actionId: 'note.polish', target, text: 'x', applyMode: 'new_chapter' }) })
  if (valBadRes.status !== 400) throw new Error('writing-ai validate 不可用写回方式应 400：' + valBadRes.status)
  console.log('writing-ai validate ok')
}
// AI 写作收尾优化：中文弯引号、字数与大纲同口径、未设目标字数时默认克制篇幅（600 / 续写 400）
{
  const { countWords } = await import('../src/outline.js')
  const preview = async target => {
    const res = await fetch(`${base}/projects/${pid}/writing-ai/preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast', actionId: 'chapter.custom', target, customInstruction: '【引号测试】' }) })
    const text = await res.text()
    const ev = text.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6)))
    return { start: ev.find(e => e.type === 'start'), done: ev.find(e => e.type === 'done') }
  }
  const c2 = o.chapters[1].id
  const r2 = await preview({ kind: 'chapter', targetId: c2 })
  const wantText = '他说“你好”，又说“再见”。English: “hi”.'
  if (!r2.done || r2.done.text !== wantText) throw new Error('AI 写作中文引号未统一：' + JSON.stringify(r2.done))
  if (r2.done.wordCount !== countWords(wantText) || r2.done.wordDelta.after !== countWords(wantText)) throw new Error('AI 写作字数应与大纲 countWords 同口径：' + JSON.stringify({ done: r2.done.wordCount, expect: countWords(wantText) }))
  if (!r2.start || !r2.start.context || r2.start.context.lengthHint !== 600) throw new Error('无目标字数的章节应默认约 600 字：' + JSON.stringify(r2.start && r2.start.context))
  if (!lastLlmPrompt.includes('【篇幅要求】约 600 字')) throw new Error('章节提示词应写入默认篇幅要求：' + lastLlmPrompt.slice(0, 400))
  const r1 = await preview({ kind: 'chapter', targetId: cid })
  if (!r1.start || !r1.start.context || r1.start.context.lengthHint !== 500 || !lastLlmPrompt.includes('【篇幅要求】约 500 字')) throw new Error('有目标字数的章节应沿用目标字数：' + JSON.stringify(r1.start && r1.start.context))
  // 续写默认追加：预览字数应按「追加后的完整正文」算，不能把原来 641 字显示成 541（-100）
  const beforeContinue = '已有正文，保留原句。'
  await J('PUT', `/projects/${pid}/chapters/${cid}/draft`, { draft: beforeContinue })
  const raRes = await fetch(`${base}/projects/${pid}/writing-ai/preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast', actionId: 'chapter.continue', target: { kind: 'chapter', targetId: cid } }) })
  const raText = await raRes.text()
  const raEvents = raText.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6)))
  const raStart = raEvents.find(e => e.type === 'start')
  const raDone = raEvents.find(e => e.type === 'done')
  const afterContinue = `${beforeContinue}\n\n${raDone && raDone.text}`
  if (!raStart || raStart.defaultApplyMode !== 'append' || !raDone || raDone.wordDelta.before !== countWords(beforeContinue) || raDone.wordDelta.after !== countWords(afterContinue) || raDone.wordDelta.delta !== countWords(afterContinue) - countWords(beforeContinue)) throw new Error('续写预览字数应按追加后的完整文本计算：' + JSON.stringify({ before: beforeContinue, done: raDone, expectAfter: countWords(afterContinue) }))
  if (!lastLlmPrompt.includes('若【补充指示】另有明确字数或篇幅要求，以补充指示为准')) throw new Error('篇幅要求应允许补充指示覆盖')
  const { normalizeChineseQuotes } = await import('../src/shared/smart-quotes.js')
  const pureEn = 'He said "hi" and "bye".'
  if (normalizeChineseQuotes(pureEn) !== pureEn) throw new Error('纯英文段落应保留直引号：' + normalizeChineseQuotes(pureEn))
  const quoted = '中文说"甲"，代码 `"x"` 与 $x="y"$ 不动，引用 [[cite:"k"]] 不动。'
  if (normalizeChineseQuotes(quoted) !== '中文说“甲”，代码 `"x"` 与 $x="y"$ 不动，引用 [[cite:"k"]] 不动。') throw new Error('中文弯引号规范化不应改代码 / 数学 / 引用标记：' + normalizeChineseQuotes(quoted))
  console.log('writing-ai quotes/count/default length ok')
}
// —— P0 本节 AI 检查（只读）：quote 必须逐字出现在草稿里，未知类别与定位失败的条目被丢弃 ——
await J('PUT', `/projects/${pid}/chapters/${cid}/draft`, { draft: '这是需要检查的句子。\n\n第二句补充说明。' })
const auditRes = await J('POST', `/projects/${pid}/chapters/${cid}/audit`, { provider: 'mock', model: 'mock-fast' })
if (auditRes.chapterId !== cid || auditRes.issues.length !== 1) throw new Error('audit 应只保留逐字可定位的有效条目：' + JSON.stringify(auditRes))
const aIssue = auditRes.issues[0]
if (aIssue.category !== 'evidence' || aIssue.categoryLabel !== '论证与证据' || aIssue.quote !== '这是需要检查的句子。' || aIssue.start !== 0 || aIssue.end !== aIssue.quote.length || !aIssue.problem.includes('材料')) throw new Error('audit issue 字段不符：' + JSON.stringify(aIssue))
if (auditRes.wordCount <= 0 || auditRes.context.notesCount !== 0 || auditRes.model !== 'mock-fast') throw new Error('audit 元信息不符：' + JSON.stringify(auditRes))
const auditAgain = await J('GET', `/projects/${pid}/outline`)
if (auditAgain.chapters[0].draft !== '这是需要检查的句子。\n\n第二句补充说明。') throw new Error('audit 必须只读，不应改动草稿')
const auditEmpty = await fetch(`${base}/projects/${pid}/chapters/${o.chapters[1].id}/audit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast' }) })
if (auditEmpty.status !== 400) throw new Error('空章节 audit 应返回 400，实际 ' + auditEmpty.status)
const auditMissing = await fetch(`${base}/projects/${pid}/chapters/c_missing/audit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast' }) })
if (auditMissing.status !== 404) throw new Error('不存在章节 audit 应返回 404，实际 ' + auditMissing.status)
// —— 第 2 期后端：done 保留、笔记摘要/单条、续写、修订 SSE ——
const donePut = await J('PUT', `/projects/${pid}/outline`, { chapters: [{ ...o.chapters[0], done: true }, o.chapters[1]] })
if (donePut.chapters[0].done !== true) throw new Error('done flag should survive PUT /outline')
const doneGet = await J('GET', `/projects/${pid}/outline`)
if (doneGet.chapters[0].done !== true) throw new Error('done flag should persist')
// —— 段落板（storyboard）：结构随大纲保存，字段被规整，依据去重 ——
const sbPut = await J('PUT', `/projects/${pid}/outline`, { chapters: [{ ...donePut.chapters[0], storyboard: [{ id: 'sb1', role: 'claim', claim: '本节主张一句话', anchors: [{ lead: '测试开头', index: 1 }, { index: -1 }, 'bogus'], note: '提醒引访谈', evidence: [{ kind: 'note', id: n1.note.id }, { kind: 'note', id: n1.note.id }, { kind: 'bogus', id: 'x' }] }, { role: 'bogus' }] }, donePut.chapters[1]] })
const sb0 = sbPut.chapters[0].storyboard
if (!Array.isArray(sb0) || sb0.length !== 2) throw new Error('storyboard cards should survive PUT /outline: ' + JSON.stringify(sb0))
if (sb0[0].id !== 'sb1' || sb0[0].role !== 'claim' || sb0[0].claim !== '本节主张一句话' || sb0[0].note !== '提醒引访谈') throw new Error('storyboard card fields mismatch: ' + JSON.stringify(sb0[0]))
if (!Array.isArray(sb0[0].anchors) || sb0[0].anchors.length !== 1 || sb0[0].anchors[0].lead !== '测试开头' || sb0[0].anchors[0].index !== 1) throw new Error('storyboard anchors should be sanitized: ' + JSON.stringify(sb0[0]))
if (sb0[0].evidence.length !== 1 || sb0[0].evidence[0].id !== n1.note.id) throw new Error('storyboard evidence should be deduped and sanitized: ' + JSON.stringify(sb0[0].evidence))
if (sb0[1].role !== 'other' || !sb0[1].id) throw new Error('unknown storyboard role should fall back to other with an id: ' + JSON.stringify(sb0[1]))
const summaryList = await J('GET', `/projects/${pid}/notes?summary=1`)
const sNote = summaryList.notes.find(n => n.id === n1.note.id)
if (!sNote || sNote.content !== undefined || typeof sNote.preview !== 'string') throw new Error('notes summary should omit content and include preview')
const fullNote = await J('GET', `/projects/${pid}/notes/${n1.note.id}`)
if (!String(fullNote.note.content).includes('这是笔记内容')) throw new Error('single note endpoint should return full content')
const missingNote = await fetch(`${base}/projects/${pid}/notes/n_missing`)
if (missingNote.status !== 404) throw new Error('missing note should 404')
// —— 全文搜索：摘要只带 120 字预览，q 参数按全文（标题 / 正文 / 标签）在服务端筛选 ——
const longNote = (await J('POST', `/projects/${pid}/notes`, { title: '长笔记搜索', content: '开头一段普通内容。'.repeat(20) + '只有靠后才出现的独特关键词ZQX', tags: ['标签甲'] })).note
const qFull = await J('GET', `/projects/${pid}/notes?summary=1&q=${encodeURIComponent('独特关键词zqx')}`)
if (!qFull.notes.some(n => n.id === longNote.id) || qFull.notes.some(n => n.content !== undefined)) throw new Error('q 应按全文匹配并返回摘要：' + JSON.stringify(qFull.notes.map(n => n.id)))
const qNone = await J('GET', `/projects/${pid}/notes?summary=1&q=${encodeURIComponent('不存在的词条QQQ')}`)
if (qNone.notes.length !== 0) throw new Error('q 无匹配时应返回空列表，实际 ' + qNone.notes.length)
const qTag = await J('GET', `/projects/${pid}/notes?summary=1&q=${encodeURIComponent('标签甲')}`)
if (!qTag.notes.some(n => n.id === longNote.id)) throw new Error('q 应能匹配标签')
if (!qFull.notes.find(n => n.id === longNote.id).preview.includes('开头一段普通内容')) throw new Error('q 筛选结果仍应是摘要形态')
// —— 富文本笔记（P1）：doc 为源、content 由服务端派生、摘要不返回 doc、旧数据兼容 ——
const richNote = await J('POST', `/projects/${pid}/notes`, {
  title: '富文本测试',
  content: '客户端不应覆盖派生文本',
  doc: { type: 'doc', content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '富文本标题' }] },
    { type: 'paragraph', content: [
      { type: 'text', text: '粗体', marks: [{ type: 'strong' }] },
      { type: 'text', text: '与危险链接', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
    ] },
    { type: 'bullet_list', content: [{ type: 'list_item', content: [{ type: 'paragraph', content: [{ type: 'text', text: '条目' }] }] }] },
  ] },
  tags: ['rich'],
})
const rn = richNote.note
if (!rn.doc || rn.docVersion !== 1) throw new Error('rich note should persist normalized doc: ' + JSON.stringify(rn).slice(0, 200))
if (!String(rn.content).includes('## 富文本标题') || !String(rn.content).includes('**粗体**')) throw new Error('rich note content should be derived from doc: ' + rn.content)
if (JSON.stringify(rn.doc).includes('javascript:')) throw new Error('rich note should strip dangerous links')
const richSummary = (await J('GET', `/projects/${pid}/notes?summary=1`)).notes.find(n => n.id === rn.id)
if (!richSummary || 'doc' in richSummary || 'content' in richSummary) throw new Error('notes summary should omit both content and doc')
const richFull = await J('GET', `/projects/${pid}/notes/${rn.id}`)
if (!richFull.note.doc || richFull.note.doc.content[0].type !== 'heading') throw new Error('single note endpoint should return doc')
// 只改标题时保留 doc；改 doc 时 content 重新派生
const titled = await J('PUT', `/projects/${pid}/notes/${rn.id}`, { title: '只改标题' })
if (!titled.note.doc || !String(titled.note.content).includes('富文本标题')) throw new Error('title-only update should preserve doc')
// 笔记乐观并发：带加载时的 updatedAt 作基线；过期基线 409 NOTE_CONFLICT，最新基线可以保存
const noteBaseAt = titled.note.updatedAt
await new Promise(r => setTimeout(r, 8))
const movedNote = await J('PUT', `/projects/${pid}/notes/${rn.id}`, { title: '别处先改的标题', baseUpdatedAt: noteBaseAt })
if (movedNote.note.title !== '别处先改的标题') throw new Error('最新基线应能保存笔记')
const staleNoteRes = await fetch(`${base}/projects/${pid}/notes/${rn.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: '旧窗口覆盖', baseUpdatedAt: noteBaseAt }) })
const staleNoteBody = await staleNoteRes.json()
if (staleNoteRes.status !== 409 || staleNoteBody.code !== 'NOTE_CONFLICT' || staleNoteBody.currentUpdatedAt !== movedNote.note.updatedAt) throw new Error('过期笔记基线应 409 NOTE_CONFLICT：' + staleNoteRes.status + ' ' + JSON.stringify(staleNoteBody))
const afterConflictNote = await J('GET', `/projects/${pid}/notes/${rn.id}`)
if (afterConflictNote.note.title !== '别处先改的标题') throw new Error('冲突时不应覆盖别处修改')
const editedRich = await J('PUT', `/projects/${pid}/notes/${rn.id}`, { doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '更新后的富文本', marks: [{ type: 'em' }] }] }] } })
if (editedRich.note.content !== '*更新后的富文本*' || !JSON.stringify(editedRich.note.doc).includes('em')) throw new Error('doc update should re-derive content: ' + editedRich.note.content)
// 旧 Markdown note 只传 content 仍按旧方式保存
const legacyPut = await J('PUT', `/projects/${pid}/notes/${n1.note.id}`, { content: '旧接口内容', tags: ['t'] })
if (legacyPut.note.content !== '旧接口内容' || legacyPut.note.doc !== undefined) throw new Error('legacy content-only note should remain without doc')
console.log('note rich doc save / summary / legacy ok', rn.id)
const contRes = await fetch(`${base}/projects/${pid}/chapters/${cid}/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast', mode: 'continue', instruction: '补充一段' }) })
const contText = await contRes.text()
const contStart = JSON.parse(contText.split('\n').find(l => l.includes('"type":"start"')).slice(6))
if (contStart.mode !== 'continue') throw new Error('generate continue mode not reported')
if (!contText.includes('"type":"done"')) throw new Error('continue stream should finish with done')
const revStream = await fetch(`${base}/projects/${pid}/revise`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast', selection: '这是模拟', instruction: '', chapterTitle: '引言', stream: true }) })
if (!(revStream.headers.get('content-type') || '').includes('text/event-stream')) throw new Error('revise stream should be SSE')
const revStreamText = await revStream.text()
if (!revStreamText.includes('"type":"delta"') || !revStreamText.includes('"type":"done"')) throw new Error('revise SSE should emit delta and done')
console.log('phase2 backend ok')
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
// —— 第 4 期：范围导出（单章含子章节 / 多章节选 / 样式覆盖 / 无效 id / 去重） ——
{
  const cur = await J('GET', `/projects/${pid}/outline`)
  const ch1 = cur.chapters[0] // 引言（含子章节）
  const ch2 = cur.chapters[1] // 第二章（无草稿）
  if (!ch1.children || !ch1.children.length) throw new Error('test outline should have a child chapter')
  const one = await J('POST', `/projects/${pid}/export`, { format: 'md', chapterIds: [ch1.id] })
  if (one.chapterCount !== 2) throw new Error('single-chapter export should include its child chapter, got ' + one.chapterCount)
  if (!one.filename.includes(ch1.title)) throw new Error('single-chapter filename should contain the chapter title: ' + one.filename)
  if (one.markdown.includes(ch2.title)) throw new Error('scoped export must not include other chapters')
  if (!one.markdown.includes('# ' + ch1.title)) throw new Error('scoped export should start at heading level 1')
  if (!one.issues.length) throw new Error('scoped export should still report the missing citation of that chapter')
  const none = await J('POST', `/projects/${pid}/export`, { format: 'md', chapterIds: [ch2.id] })
  if (none.chapterCount !== 1 || none.issues.length || none.referenceCount !== 0) throw new Error('empty chapter export mismatch: ' + JSON.stringify({ c: none.chapterCount, i: none.issues, r: none.referenceCount }))
  const multi = await J('POST', `/projects/${pid}/export`, { format: 'md', chapterIds: [ch1.id, ch2.id] })
  if (multi.chapterCount !== 3 || !multi.filename.endsWith('-节选.md')) throw new Error('multi-chapter export mismatch: ' + multi.filename + ' ' + multi.chapterCount)
  const whole = await J('POST', `/projects/${pid}/export`, { format: 'md' })
  if (whole.chapterCount !== 3 || whole.filename !== '测试项目.md') throw new Error('whole-book export mismatch: ' + whole.filename + ' ' + whole.chapterCount)
  if (!whole.markdown.startsWith('# 测试项目\n\n## ')) throw new Error('whole-book markdown should start with the document title and level-2 chapters: ' + JSON.stringify(whole.markdown.slice(0, 60)))
  // 副标题：整书题名 / 文件名 / 文首统一为「主标题：副标题」；单章 / 节选导出不受影响
  await J('PATCH', `/projects/${pid}`, { subtitle: '副标题甲' })
  const titled = await J('POST', `/projects/${pid}/export`, { format: 'md' })
  if (!titled.markdown.startsWith('# 测试项目：副标题甲\n\n## ') || titled.filename !== '测试项目：副标题甲.md') throw new Error('subtitle export mismatch: ' + titled.filename + ' | ' + JSON.stringify(titled.markdown.slice(0, 60)))
  const titledSingle = await J('POST', `/projects/${pid}/export`, { format: 'md', chapterIds: [ch1.id] })
  if (!titledSingle.markdown.startsWith('# ' + ch1.title)) throw new Error('scoped export should not carry the book title / subtitle')

  // 文章标题 = 项目名称（2026-12-21 起）：docTitle 字段仍可读写（旧数据原样保留），但整书导出题名只用项目名称
  const madeTitle = await J('POST', '/projects', { name: '项目名称固定', zotero: { mode: 'existing', collectionKey: 'V5MQ9I5W', includeSubcollections: false } })
  if (madeTitle.project.docTitle !== '项目名称固定' || madeTitle.project.name !== '项目名称固定') throw new Error('new project docTitle should default to project name: ' + JSON.stringify({ n: madeTitle.project.name, d: madeTitle.project.docTitle }))
  const patchedTitle = await J('PATCH', `/projects/${madeTitle.project.id}`, { docTitle: '写作者改的题目' })
  if (patchedTitle.project.docTitle !== '写作者改的题目' || patchedTitle.project.name !== '项目名称固定') throw new Error('docTitle PATCH must not sync project name: ' + JSON.stringify({ n: patchedTitle.project.name, d: patchedTitle.project.docTitle }))
  const stillName = await J('GET', `/projects/${madeTitle.project.id}`)
  if (stillName.project.name !== '项目名称固定' || stillName.project.docTitle !== '写作者改的题目') throw new Error('docTitle should persist independently of name')
  await J('PUT', `/projects/${madeTitle.project.id}/outline`, { chapters: [{ id: 'c_t', title: '第一章', draft: '正文。' }] })
  const docTitleExport = await J('POST', `/projects/${madeTitle.project.id}/export`, { format: 'md' })
  if (!docTitleExport.markdown.startsWith('# 项目名称固定\n\n## ') || docTitleExport.filename !== '项目名称固定.md') throw new Error('export title should follow the project name, not docTitle: ' + docTitleExport.filename + ' | ' + JSON.stringify(docTitleExport.markdown.slice(0, 60)))
  // 改项目名称（= 改文章标题）后，整书导出题名与文件名跟着变
  const renamed = await J('PATCH', `/projects/${madeTitle.project.id}`, { name: '改过的文章标题' })
  if (renamed.project.name !== '改过的文章标题') throw new Error('project name PATCH failed')
  const renamedExport = await J('POST', `/projects/${madeTitle.project.id}/export`, { format: 'md' })
  if (!renamedExport.markdown.startsWith('# 改过的文章标题\n\n## ') || renamedExport.filename !== '改过的文章标题.md') throw new Error('renamed project export mismatch: ' + renamedExport.filename + ' | ' + JSON.stringify(renamedExport.markdown.slice(0, 60)))
  // 批次 2：英文标题 project.titleEn —— PATCH 规整空白，整书 / 多章节选导出紧随中文题名一行，单章不带，导出元数据记录 titleEn
  const enPatch = await J('PATCH', `/projects/${madeTitle.project.id}`, { titleEn: '  A Study of   Things  ' })
  if (enPatch.project.titleEn !== 'A Study of Things') throw new Error('titleEn PATCH normalize failed: ' + JSON.stringify(enPatch.project.titleEn))
  const enExport = await J('POST', `/projects/${madeTitle.project.id}/export`, { format: 'md' })
  if (!enExport.markdown.startsWith('# 改过的文章标题\n\nA Study of Things\n\n## ')) throw new Error('titleEn export mismatch: ' + JSON.stringify(enExport.markdown.slice(0, 90)))
  const enSingle = await J('POST', `/projects/${madeTitle.project.id}/export`, { format: 'md', chapterIds: ['c_t'] })
  if (enSingle.markdown.includes('A Study of Things')) throw new Error('single chapter export must not include titleEn')
  const enMetaRaw = /<!-- wd-export:v1:([^>]+) -->/.exec(enExport.markdown)
  const enMeta = enMetaRaw ? JSON.parse(Buffer.from(enMetaRaw[1].trim(), 'base64').toString('utf8')) : null
  if (!enMeta || enMeta.titleEn !== 'A Study of Things') throw new Error('export meta missing titleEn: ' + JSON.stringify(enMeta && enMeta.titleEn))
  const enDocx = await fetch(`${base}/projects/${madeTitle.project.id}/export`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ format: 'docx' }) })
  if (enDocx.status !== 200) throw new Error('docx export with titleEn failed: ' + enDocx.status)
  await J('PATCH', `/projects/${madeTitle.project.id}`, { titleEn: '' })
  const noEn = await J('POST', `/projects/${madeTitle.project.id}/export`, { format: 'md' })
  if (noEn.markdown.startsWith('# 改过的文章标题\n\nA Study of Things')) throw new Error('cleared titleEn should not be exported')
  await J('PATCH', `/projects/${madeTitle.project.id}`, { titleEn: 'A Study of Things' })
  await J('PATCH', `/projects/${pid}`, { subtitle: '' })
  const apa = await J('POST', `/projects/${pid}/export`, { format: 'md', chapterIds: [ch1.id], styleKey: 'apa' })
  if (apa.styleKey !== 'apa' || apa.markdown.includes('[1]')) throw new Error('styleKey override should switch to APA (author-date) for this export')
  const bad = await fetch(`${base}/projects/${pid}/export`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ format: 'md', chapterIds: ['c_nope'] }) })
  if (bad.status !== 400) throw new Error('export with unknown chapter id should 400, got ' + bad.status)
  const dup = await J('POST', `/projects/${pid}/export`, { format: 'md', chapterIds: [ch1.id, ch1.id, ch1.children[0].id] })
  if (dup.chapterCount !== 2) throw new Error('duplicate / descendant ids must not duplicate chapters: ' + dup.chapterCount)
  // 只选子章节：提升为导出范围的顶层（否则「导出当前章节 / 所选章节」对子章节会得到空范围并 400）
  const sub = await J('POST', `/projects/${pid}/export`, { format: 'md', chapterIds: [ch1.children[0].id] })
  if (sub.chapterCount !== 1 || !sub.markdown.includes('# ' + ch1.children[0].title) || !sub.filename.includes(ch1.children[0].title)) throw new Error('sub-chapter export mismatch: ' + JSON.stringify({ c: sub.chapterCount, f: sub.filename }))
  const scopedDocx = await fetch(`${base}/projects/${pid}/export`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ format: 'docx', chapterIds: [ch2.id] }) })
  const scopedName = decodeURIComponent(scopedDocx.headers.get('x-writing-desk-filename') || '')
  if (scopedDocx.status !== 200 || !scopedName.includes(ch2.title)) throw new Error('scoped docx export mismatch: ' + scopedDocx.status + ' ' + scopedName)
  // Zotero 批注导入的 SSE：逐条文献汇报进度，最后给出 done
  const impStream = await fetch(`${base}/projects/${pid}/notes/import-zotero`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ stream: true, itemKeys: [created.refs[0].key] }) })
  const impText = await impStream.text()
  const progressEvt = impText.split('\n').find(l => l.includes('"type":"progress"'))
  const impDone = JSON.parse((impText.split('\n').find(l => l.includes('"type":"done"')) || 'data: {}').slice(6))
  if (!(impStream.headers.get('content-type') || '').includes('text/event-stream')) throw new Error('import stream should be SSE')
  if (!progressEvt || !progressEvt.includes('"total":1')) throw new Error('import stream should report progress for one item: ' + impText.slice(0, 300))
  if (typeof impDone.added !== 'number' || typeof impDone.updated !== 'number') throw new Error('import stream should finish with counts: ' + JSON.stringify(impDone))
  console.log('scoped export ok', one.filename, one.chapterCount, none.chapterCount, multi.chapterCount, '| import stream added', impDone.added, 'updated', impDone.updated)
}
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
// raw 响应头加固：nosniff；主动类型（SVG / HTML）降级为附件下载，不信任上传端 mime
const txtRaw = await fetch(`${base}/projects/${pid}/files/${upTxt.file.id}/raw`)
if (txtRaw.headers.get('x-content-type-options') !== 'nosniff' || !(txtRaw.headers.get('content-type') || '').startsWith('text/plain')) throw new Error('txt raw 应内联返回 text/plain 并带 nosniff：' + txtRaw.headers.get('content-type'))
const svgBody = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8')
const upSvgRes = await fetch(`${base}/projects/${pid}/files/raw-upload?name=${encodeURIComponent('伪装.png')}&mime=${encodeURIComponent('text/html')}`, { method: 'POST', body: svgBody })
const upSvg = await upSvgRes.json()
if (upSvg.file.mime !== 'image/png') throw new Error('mime 应以扩展名为准（伪装 PNG 仍为 image/png），实际 ' + upSvg.file.mime)
const upSvg2Res = await fetch(`${base}/projects/${pid}/files/raw-upload?name=${encodeURIComponent('脚本.svg')}`, { method: 'POST', body: svgBody })
const upSvg2 = await upSvg2Res.json()
const svgRaw = await fetch(`${base}/projects/${pid}/files/${upSvg2.file.id}/raw`)
if (svgRaw.headers.get('content-type') !== 'application/octet-stream' || !(svgRaw.headers.get('content-disposition') || '').startsWith('attachment') || svgRaw.headers.get('x-content-type-options') !== 'nosniff') throw new Error('SVG raw 应降级为附件下载：' + JSON.stringify([svgRaw.headers.get('content-type'), svgRaw.headers.get('content-disposition')]))
const filesJsonRaw = fs.readFileSync(`${pdir(pid)}/files.json`, 'utf8')
if (filesJsonRaw.includes('测试文本内容')) throw new Error('files.json should not embed extracted text')
if (!fs.existsSync(`${pdir(pid)}/filesText/${upTxt.file.id}.txt`)) throw new Error('filesText sidecar missing')
const upDocxRes = await fetch(`${base}/projects/${pid}/files/raw-upload?name=${encodeURIComponent('原始流大纲.docx')}`, { method: 'POST', body: buf })
const upDocx = await upDocxRes.json()
if (upDocxRes.status !== 200 || upDocx.file.kind !== 'docx' || !upDocx.file.hasText) throw new Error('raw docx upload failed: ' + JSON.stringify(upDocx))
console.log('raw-upload docx', upDocxRes.status, upDocx.file.kind, 'hasText', upDocx.file.hasText)
// —— 文档笔记：本机 Word / 文本 → /notes/from-file 生成完整 Markdown 独立笔记（不再切段挑选） ——
{
  const beforeNotes = (await J('GET', `/projects/${pid}/notes?summary=1`)).notes.length
  const madeDoc = await J('POST', `/projects/${pid}/notes/from-file`, { fileId: upDocx.file.id })
  const docNote = madeDoc.note
  if (!docNote || docNote.kind !== 'markdown' || docNote.title !== '原始流大纲') throw new Error('from-file docx note wrong: ' + JSON.stringify(docNote).slice(0, 300))
  if (!docNote.content.includes('# 引言') || !docNote.content.includes('## 1.1 背景') || !docNote.content.includes('第二段内容')) throw new Error('from-file docx should be full markdown: ' + JSON.stringify(docNote.content).slice(0, 300))
  if (!docNote.source || docNote.source.kind !== 'local-file' || docNote.source.fileId !== upDocx.file.id || docNote.source.fileKind !== 'docx') throw new Error('from-file docx source wrong: ' + JSON.stringify(docNote.source))
  const afterNotes = (await J('GET', `/projects/${pid}/notes?summary=1`)).notes
  if (afterNotes.length !== beforeNotes + 1) throw new Error('from-file should create exactly one standalone note, got ' + (afterNotes.length - beforeNotes))
  const madeTxt = await J('POST', `/projects/${pid}/notes/from-file`, { fileId: upTxt.file.id })
  const txtNote = madeTxt.note
  if (!txtNote || txtNote.title !== '草稿' || !txtNote.content.includes('第一行') || !txtNote.content.includes('第二行：测试文本内容') || txtNote.source.kind !== 'local-file' || txtNote.source.fileKind !== 'txt') throw new Error('from-file txt note wrong: ' + JSON.stringify(txtNote).slice(0, 300))
  const madeTxtAgain = await J('POST', `/projects/${pid}/notes/from-file`, { fileId: upTxt.file.id })
  const afterTxtAgain = (await J('GET', `/projects/${pid}/notes?summary=1`)).notes
  if (madeTxtAgain.note.id !== txtNote.id || madeTxtAgain.replayed !== true || afterTxtAgain.length !== beforeNotes + 2) throw new Error('from-file 重试应对同一 fileId 幂等返回原笔记：' + JSON.stringify({ first: txtNote.id, again: madeTxtAgain, count: afterTxtAgain.length - beforeNotes }))
  // 批次 5 #12：带文字层的 PDF → 笔记；无文字层（扫描版）PDF → 400 并提示粘贴摘录
  {
    const pdfText = 'Local PDF note for writing desk'
    const stream = `BT /F1 12 Tf 20 100 Td (${pdfText}) Tj ET`
    const objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    ]
    let body = '%PDF-1.4\n'; const offs = [0]
    objs.forEach((o, i) => { offs.push(body.length); body += `${i + 1} 0 obj\n${o}\nendobj\n` })
    const xref = body.length
    body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')
    body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
    const upPdfRes = await fetch(`${base}/projects/${pid}/files/raw-upload?name=${encodeURIComponent('本地论文.pdf')}&mime=${encodeURIComponent('application/pdf')}`, { method: 'POST', body: Buffer.from(body) })
    const upPdf = await upPdfRes.json()
    if (upPdfRes.status !== 200 || upPdf.file.kind !== 'pdf') throw new Error('raw pdf upload failed: ' + JSON.stringify(upPdf))
    if (upPdf.file.hasText) {
      const madePdf = await J('POST', `/projects/${pid}/notes/from-file`, { fileId: upPdf.file.id })
      const pdfNote = madePdf.note
      if (!pdfNote || pdfNote.kind !== 'markdown' || pdfNote.title !== '本地论文' || !pdfNote.content.includes(pdfText) || pdfNote.source.fileKind !== 'pdf') throw new Error('from-file pdf note wrong: ' + JSON.stringify(pdfNote).slice(0, 300))
      console.log('from-file pdf ok', pdfNote.id, pdfNote.title, 'len', pdfNote.content.length)
    } else {
      console.log('skip from-file pdf positive case: 本机未安装 pdftotext')
    }
    const upScanRes = await fetch(`${base}/projects/${pid}/files/raw-upload?name=${encodeURIComponent('扫描版.pdf')}&mime=${encodeURIComponent('application/pdf')}`, { method: 'POST', body: Buffer.from('%PDF-1.4\nnot a text layer\n%%EOF') })
    const upScan = await upScanRes.json()
    if (upScanRes.status !== 200 || upScan.file.hasText) throw new Error('scan pdf should have no text: ' + JSON.stringify(upScan))
    const scanNoteRes = await fetch(`${base}/projects/${pid}/notes/from-file`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fileId: upScan.file.id }) })
    const scanErr = await scanNoteRes.json()
    if (scanNoteRes.status !== 400 || !String(scanErr.error || scanErr.message || '').includes('无法直接提取文字')) throw new Error('scan pdf from-file should 400 with 无法直接提取文字: ' + JSON.stringify([scanNoteRes.status, scanErr]))
    console.log('from-file scanned pdf rejected with clear hint =', scanNoteRes.status)
  }
  // 文档笔记可以改标题 / 正文，来源保留
  const editedDoc = await J('PUT', `/projects/${pid}/notes/${docNote.id}`, { title: '副词从句压缩讲义', content: '# 改过的标题\n\n正文' })
  if (editedDoc.note.title !== '副词从句压缩讲义' || !editedDoc.note.source || editedDoc.note.source.fileId !== upDocx.file.id) throw new Error('from-file note update lost source')
  console.log('from-file notes ok', docNote.id, docNote.title, 'md len', docNote.content.length, '|', txtNote.id, txtNote.title)
}
// —— 图片笔记：图片资料 → /notes/from-image 生成图片笔记 ——
{
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
  const upImgRes = await fetch(`${base}/projects/${pid}/files/raw-upload?name=${encodeURIComponent('扫描的手写提纲.png')}&mime=${encodeURIComponent('image/png')}`, { method: 'POST', body: png })
  const upImg = await upImgRes.json()
  if (upImgRes.status !== 200 || upImg.file.kind !== 'image') throw new Error('raw image upload failed: ' + JSON.stringify(upImg))
  const made = await J('POST', `/projects/${pid}/notes/from-image`, { fileId: upImg.file.id })
  const imgNote = made.note
  if (!imgNote || imgNote.kind !== 'image-note' || imgNote.title !== '扫描的手写提纲' || imgNote.content !== '' || !imgNote.source || imgNote.source.kind !== 'image-file' || imgNote.source.fileId !== upImg.file.id) throw new Error('from-image note wrong: ' + JSON.stringify(imgNote))
  const notesWithImg = await J('GET', `/projects/${pid}/notes?summary=1`)
  if (!notesWithImg.notes.some(n => n.id === imgNote.id && n.kind === 'image-note')) throw new Error('image note should be listed')
  // 给图片笔记补说明，保存后应保留图片来源
  const edited = await J('PUT', `/projects/${pid}/notes/${imgNote.id}`, { title: '扫描的手写提纲', content: '这是手写提纲的说明' })
  if (edited.note.content !== '这是手写提纲的说明' || !edited.note.source || edited.note.source.fileId !== upImg.file.id) throw new Error('image note update lost source')
  // 非图片文件不能走 from-image
  const badImg = await fetch(`${base}/projects/${pid}/notes/from-image`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fileId: upTxt.file.id }) })
  if (badImg.status !== 400) throw new Error('from-image should reject non-image file, got ' + badImg.status)
  const missImg = await fetch(`${base}/projects/${pid}/notes/from-image`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fileId: 'f_missing' }) })
  if (missImg.status !== 404) throw new Error('from-image should 404 missing file, got ' + missImg.status)
  // 图片文件也不能走 from-file；缺 fileId 400
  const badDoc = await fetch(`${base}/projects/${pid}/notes/from-file`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fileId: upImg.file.id }) })
  if (badDoc.status !== 400) throw new Error('from-file should reject image file, got ' + badDoc.status)
  const missDoc = await fetch(`${base}/projects/${pid}/notes/from-file`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fileId: 'f_missing' }) })
  if (missDoc.status !== 404) throw new Error('from-file should 404 missing file, got ' + missDoc.status)
  const noDocId = await fetch(`${base}/projects/${pid}/notes/from-file`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  if (noDocId.status !== 400) throw new Error('from-file should 400 without fileId, got ' + noDocId.status)
  console.log('image note ok', imgNote.id, imgNote.kind, imgNote.source.kind, 'rejects non-image =', badImg.status)
}
// —— 取消上传：客户端 abort 后服务端不得落盘成“幽灵”资料 ——
{
  const filesDir = `${pdir(pid)}/files`
  const tmpLeft = () => fs.readdirSync(filesDir).filter(n => n.startsWith('.upload-')).length
  // 1) 正文传到一半就取消（AbortController.abort）
  const ac = new AbortController()
  const half = new ReadableStream({ start(c) { c.enqueue(Buffer.from('第一块内容\n'.repeat(2000))) } })
  const aborted = fetch(`${base}/projects/${pid}/files/raw-upload?name=${encodeURIComponent('取消中的文件.txt')}`, { method: 'POST', body: half, duplex: 'half', signal: ac.signal }).catch(() => null)
  await new Promise(r => setTimeout(r, 200))
  ac.abort()
  await aborted
  await new Promise(r => setTimeout(r, 300))
  const listAfterAbort = await J('GET', `/projects/${pid}/files`)
  if (listAfterAbort.files.some(f => f.name === '取消中的文件.txt')) throw new Error('mid-body aborted upload must not be registered')
  if (tmpLeft()) throw new Error('mid-body aborted upload left a temp file')
  // 2) 正文已发完、随后立刻断开：要么完整入库，要么完全不入库，不能留下半个文件
  const big = Buffer.alloc(6 * 1024 * 1024, 0x61)
  await new Promise(resolve => {
    const r = http.request({ host: '127.0.0.1', port, method: 'POST', path: `/api/writing-desk/projects/${pid}/files/raw-upload?name=${encodeURIComponent('取消中的大文件.txt')}` }, res => { res.resume() })
    r.on('error', () => {})
    r.on('finish', () => { r.destroy(); resolve() })
    r.end(big)
  })
  await new Promise(r => setTimeout(r, 500))
  const listAfterCut = await J('GET', `/projects/${pid}/files`)
  const cut = listAfterCut.files.find(f => f.name === '取消中的大文件.txt')
  if (cut && (cut.size !== big.length || !cut.hasText)) throw new Error('post-body cut upload must be all-or-nothing: ' + JSON.stringify(cut))
  if (tmpLeft()) throw new Error('post-body cut upload left a temp file')
  console.log('abort upload ok, post-body cut registered =', Boolean(cut))
}
const rng = await fetch(`${base}/projects/${pid}/files/${upTxt.file.id}/raw`, { headers: { range: 'bytes=0-5' } })
const rngBuf = Buffer.from(await rng.arrayBuffer())
console.log('range', rng.status, rng.headers.get('content-range'), rngBuf.length)
if (rng.status !== 206 || rngBuf.length !== 6 || !(rng.headers.get('content-range') || '').startsWith('bytes 0-5/')) throw new Error('range failed')
const rngBad = await fetch(`${base}/projects/${pid}/files/${upTxt.file.id}/raw`, { headers: { range: 'bytes=999999-' } })
console.log('range 416', rngBad.status)
if (rngBad.status !== 416) throw new Error('range 416 failed')
const rngEmpty = await fetch(`${base}/projects/${pid}/files/${upTxt.file.id}/raw`, { headers: { range: 'bytes=-' } })
const rngEmptyBuf = Buffer.from(await rngEmpty.arrayBuffer())
console.log('range empty', rngEmpty.status, rngEmptyBuf.length)
if (rngEmpty.status !== 200 || rngEmpty.headers.get('content-range') || rngEmptyBuf.length !== txtEntry.size) throw new Error('malformed bytes=- range should be ignored and return full 200')
const openRef = await J('POST', `/projects/${pid}/open`, { kind: 'ref', id: created.refs[0].key })
console.log('open ref', JSON.stringify(openRef))
if (openRef.mode !== 'zotero' || !openRef.target.startsWith('zotero://select/library/items/')) throw new Error('open ref failed')
const openNote = await J('POST', `/projects/${pid}/open`, { kind: 'note', id: n1.note.id })
console.log('open local note', openNote.mode, openNote.path, fs.existsSync(openNote.path))
if (openNote.mode !== 'default-app' || !fs.existsSync(openNote.path)) throw new Error('open note failed')
// 默认应用改写本地笔记后再次打开，应回读并同步到 notes.json
fs.writeFileSync(openNote.path, '# 外部修改后的标题\n\n这是默认应用里改的内容\n', 'utf8')
const openNote2 = await J('POST', `/projects/${pid}/open`, { kind: 'note', id: n1.note.id })
console.log('open note sync', Boolean(openNote2.note), openNote2.note && openNote2.note.title)
if (!openNote2.note || openNote2.note.title !== '外部修改后的标题' || !String(openNote2.note.content).includes('默认应用里改的内容')) throw new Error('external note edit not synced')
const notesAfterExternal = await J('GET', `/projects/${pid}/notes`)
if (!notesAfterExternal.notes.find(n => n.id === n1.note.id).title.includes('外部修改')) throw new Error('notes.json not updated from external edit')
const openNote3 = await J('POST', `/projects/${pid}/open`, { kind: 'note', id: n1.note.id })
if (openNote3.note || !fs.readFileSync(openNote.path, 'utf8').includes('默认应用里改的内容')) throw new Error('note open should not re-import unchanged file')
// 富文本笔记经默认应用外部改写后：旧 doc 必须作废，否则编辑器会继续显示并回写旧内容
const richOpen = await J('POST', `/projects/${pid}/open`, { kind: 'note', id: rn.id })
if (richOpen.mode !== 'default-app' || !fs.existsSync(richOpen.path)) throw new Error('rich note open failed')
fs.writeFileSync(richOpen.path, '# 富文本外部改题\n\n外部改写的正文\n', 'utf8')
const richSynced = await J('POST', `/projects/${pid}/open`, { kind: 'note', id: rn.id })
if (!richSynced.note || richSynced.note.title !== '富文本外部改题' || String(richSynced.note.content).includes('更新后的富文本')) throw new Error('rich note external edit not synced')
if ('doc' in richSynced.note || 'docVersion' in richSynced.note) throw new Error('rich note external edit should drop stale doc/docVersion: ' + JSON.stringify(richSynced.note).slice(0, 200))
const richReloaded = await J('GET', `/projects/${pid}/notes/${rn.id}`)
if ('doc' in richReloaded.note || !String(richReloaded.note.content).includes('外部改写的正文')) throw new Error('rich note external edit should persist without stale doc')
const openFile = await J('POST', `/projects/${pid}/open`, { kind: 'file', id: upTxt.file.id })
console.log('open file', openFile.mode, fs.existsSync(openFile.path))
if (openFile.mode !== 'default-app' || !fs.existsSync(openFile.path)) throw new Error('open file failed')
// Zotero 批注（带 PDF 附件 key）应生成 open-pdf 深链
const notesFile = `${pdir(pid)}/notes.json`
const noteArr = JSON.parse(fs.readFileSync(notesFile, 'utf8'))
noteArr.push({ id: 'n_zot_ann_test', title: '锚定批注', content: '批注内容', kind: 'zotero-annotation', tags: [], source: { kind: 'zotero-annotation', itemKey: 'ITEMKEY', attachmentKey: 'ATTACHKEY', annotationId: 'ANNKEY', annotationType: 'highlight', page: 12 }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
fs.writeFileSync(notesFile, JSON.stringify(noteArr))
const openZotAnn = await J('POST', `/projects/${pid}/open`, { kind: 'note', id: 'n_zot_ann_test' })
console.log('open zotero annotation', openZotAnn.target)
if (openZotAnn.target !== 'zotero://open-pdf/library/items/ATTACHKEY?page=12&annotation=ANNKEY') throw new Error('zotero annotation url failed')
// 批注笔记条目逐条定位：文字批注与图片批注都走 open-pdf 深链
noteArr.push({
  id: 'n_anno_book_test', title: '访谈 · 批注', content: '# 访谈 · 批注', kind: 'zotero-annotations', tags: [],
  source: { kind: 'zotero-annotations', itemKey: 'ITEMKEY', itemTitle: '访谈' },
  annotations: [
    { annotationId: 'HLKEY', attachmentKey: 'ATT2', type: 'highlight', page: 8, color: '#ffd400', quote: '文字批注', comment: '', tags: [], sortKey: '1', state: 'active' },
    { annotationId: 'IMGKEY', attachmentKey: 'ATT2', type: 'image', page: 5, color: '#ffd400', quote: '', comment: '', tags: [], sortKey: '2', state: 'active' },
  ],
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
})
fs.writeFileSync(notesFile, JSON.stringify(noteArr))
const openAnnoText = await J('POST', `/projects/${pid}/open`, { kind: 'annotation', id: 'n_anno_book_test', annotationId: 'HLKEY' })
console.log('open annotation entry (text)', openAnnoText.target)
if (openAnnoText.target !== 'zotero://open-pdf/library/items/ATT2?page=8&annotation=HLKEY') throw new Error('annotation entry url failed: ' + JSON.stringify(openAnnoText))
const openAnnoImg = await J('POST', `/projects/${pid}/open`, { kind: 'annotation', id: 'n_anno_book_test', annotationId: 'IMGKEY' })
console.log('open annotation entry (image)', openAnnoImg.target)
if (openAnnoImg.target !== 'zotero://open-pdf/library/items/ATT2?page=5&annotation=IMGKEY') throw new Error('image annotation entry url failed: ' + JSON.stringify(openAnnoImg))
const openAnnoBad = await fetch(`${base}/projects/${pid}/open`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'annotation', id: 'n_anno_book_test', annotationId: 'NOPE' }) })
if (openAnnoBad.status !== 404) throw new Error('open missing annotation entry should 404, got ' + openAnnoBad.status)
// 笔记卡片的「用默认应用打开」：即使 Zotero 来源笔记也强制写成本地 Markdown 交给默认应用
const openZotLocal = await J('POST', `/projects/${pid}/open`, { kind: 'note', id: 'n_zot_ann_test', app: 'default' })
console.log('open zotero note as default app', openZotLocal.mode, openZotLocal.path)
if (openZotLocal.mode !== 'default-app' || !fs.existsSync(openZotLocal.path) || !openZotLocal.path.endsWith('/notes/n_zot_ann_test.md')) throw new Error('open note default app failed')
const badOpen = await fetch(`${base}/projects/${pid}/open`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'ref', id: 'NOPE' }) })
console.log('open missing status', badOpen.status)
if (badOpen.status !== 404) throw new Error('open missing should 404')
const rest = await J('POST', `/projects/${pid}/versions/${v.version.id}/restore`, {})
console.log('restored chapters', rest.chapters.length, 'versions', rest.versions.length, 'revision', rest.revision)
if (typeof rest.revision !== 'number') throw new Error('restore should bump outline revision')
if (!rest.version || rest.version.reason !== 'commit' || !rest.versions[0] || rest.versions[0].id !== rest.version.id) throw new Error('restore should append a new commit at head without rewriting history')

// 提交去重：无修改时服务端 409，不落重复版本；无说明提交默认「未命名提交 + 时间」
{
  const cp = await J('POST', '/projects', { name: '提交去重测试', zotero: { mode: 'existing', collectionKey: 'V5MQ9I5W', includeSubcollections: false } })
  const cpid = cp.project.id
  await J('PUT', `/projects/${cpid}/outline`, { chapters: [{ id: 'x1', title: '第一章', draft: '初稿正文' }] })
  const fc = await J('POST', `/projects/${cpid}/versions`, { reason: 'commit' })
  if (fc.git && (!fc.git.skipped || !fc.git.ok || fc.git.error)) throw new Error('unconfigured Git should skip sync cleanly after local version commit, got ' + JSON.stringify(fc.git))
  if (!/^未命名提交 \d{2}-\d{2} \d{2}:\d{2}$/.test(fc.version.label)) throw new Error('default commit label should contain time: ' + fc.version.label)
  if (fc.versions[0].id !== fc.version.id) throw new Error('first commit should be head')
  const dupRes = await fetch(`${base}/projects/${cpid}/versions`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ label: '重复提交', reason: 'commit' }),
  })
  const dupJson = await dupRes.json()
  if (dupRes.status !== 409 || !String(dupJson.error || '').includes('最新提交一致')) throw new Error('unchanged commit should be rejected 409, got ' + dupRes.status + ' ' + JSON.stringify(dupJson))
  const afterDup = await J('GET', `/projects/${cpid}/versions`)
  if (afterDup.versions.length !== 1) throw new Error('rejected duplicate commit must not add history entry')
  await J('PUT', `/projects/${cpid}/outline`, { chapters: [{ id: 'x1', title: '第一章', draft: '第二稿正文' }] })
  const sc = await J('POST', `/projects/${cpid}/versions`, { reason: 'commit' })
  if (sc.git && (!sc.git.skipped || !sc.git.ok || sc.git.error)) throw new Error('repeated unconfigured commit should skip Git sync cleanly, got ' + JSON.stringify(sc.git))
  if (sc.versions.length !== 2 || sc.version.id === fc.version.id) throw new Error('changed commit should create second version')
  const rr = await J('POST', `/projects/${cpid}/versions/${fc.version.id}/restore`, {})
  if (rr.restoredUnchanged || rr.versions.length !== 3) throw new Error('restore to different content should append commit')
  const rr2 = await J('POST', `/projects/${cpid}/versions/${fc.version.id}/restore`, {})
  if (!rr2.restoredUnchanged || rr2.versions.length !== 3 || rr2.version.id !== rr.version.id) throw new Error('restore to same content should be a no-op without adding another commit')
  console.log('commit dedupe / default timed label / restore no-op ok')
}

// 第一批 1.1：空章首次 AI 写入前也建自动快照（before-generate-empty），可恢复到空章；自动快照仍按内容哈希去重
{
  const ep = await J('POST', '/projects', { name: '空章快照测试', zotero: { mode: 'existing', collectionKey: 'V5MQ9I5W', includeSubcollections: false } })
  const epid = ep.project.id
  await J('PUT', `/projects/${epid}/outline`, { chapters: [{ id: 'e1', title: '第一章', draft: '' }] })
  const snap = await J('POST', `/projects/${epid}/versions`, { reason: 'before-generate-empty' })
  if (snap.version.reason !== 'before-generate-empty' || snap.version.label !== '应用 AI 初稿前（空章，自动）') throw new Error('before-generate-empty should be accepted with per-type label: ' + JSON.stringify(snap.version))
  const sameAgain = await J('POST', `/projects/${epid}/versions`, { reason: 'before-generate-empty' })
  if (!sameAgain.version.skipped || sameAgain.version.id !== snap.version.id) throw new Error('unchanged auto snapshot should be deduped, not duplicated')
  await J('PUT', `/projects/${epid}/outline`, { chapters: [{ id: 'e1', title: '第一章', draft: 'AI 写好的初稿。' }] })
  const snap2 = await J('POST', `/projects/${epid}/versions`, { reason: 'before-generate' })
  if (snap2.version.id === snap.version.id || snap2.version.skipped) throw new Error('changed content should create a new auto snapshot')
  const back = await J('POST', `/projects/${epid}/versions/${snap.version.id}/restore`, {})
  if (String(back.chapters[0].draft || '') !== '') throw new Error('restore to empty-chapter snapshot should clear draft: ' + JSON.stringify(back.chapters[0].draft))
  console.log('before-generate-empty snapshot ok')
}

// 注释：按章保存 / 规整 / 不改变草稿 / 计入提交变化 / 随版本恢复
{
  const { createStore } = await import('../src/store.js')
  const { countWords, commentMarkerPositions, stripCommentMarkers, commentFingerprint } = await import('../src/outline.js')
  if (countWords('正文[^1]。') !== 2) throw new Error('注释标记不应计入字数：' + countWords('正文[^1]。'))
  if (countWords('甲[^12]乙') !== 2) throw new Error('多位编号注释标记也不应计入字数')
  if (commentMarkerPositions('a[^2]b[^1]').map(x => x.marker).join(',') !== '2,1') throw new Error('commentMarkerPositions 顺序/编号不对')
  if (stripCommentMarkers('甲[^1]乙[^22]丙') !== '甲乙丙') throw new Error('stripCommentMarkers 结果不对')
  if (commentFingerprint([]) !== '' || commentFingerprint([{ marker: 1, body: '注' }]) === commentFingerprint([{ marker: 1, body: '改' }])) throw new Error('commentFingerprint 应区分内容')

  const cp = await J('POST', '/projects', { name: '注释测试', zotero: { mode: 'existing', collectionKey: 'V5MQ9I5W', includeSubcollections: false } })
  const npid = cp.project.id
  const nowIso = new Date().toISOString()
  const put = await J('PUT', `/projects/${npid}/outline`, {
    chapters: [{
      id: 'c_note', title: '注释章', draft: '这是[^1]正文[^2]。',
      comments: [
        { id: 'cm_b', marker: 1, body: '第二条被错标成 1', quote: '这是', exportable: true, createdAt: nowIso, updatedAt: nowIso },
        { id: 'cm_a', marker: 2, body: '第一条', quote: '正文', exportable: false, createdAt: nowIso, updatedAt: nowIso },
        { id: 'cm_c', marker: 9, body: '', quote: '', exportable: true, createdAt: nowIso, updatedAt: nowIso },
      ],
    }],
  })
  const c0 = put.chapters[0]
  if (!Array.isArray(c0.comments) || c0.comments.length !== 3) throw new Error('PUT /outline 应保留 comments')
  if (c0.comments[0].body !== '第二条被错标成 1' || 'exportable' in c0.comments[0] || 'exportable' in c0.comments[1]) throw new Error('注释字段规整失败（exportable 应被丢弃，注释一律导出）：' + JSON.stringify(c0.comments))
  if (c0.comments[2].marker !== 9) throw new Error('marker 字段本身应保留，等待客户端按正文重排')

  const revBefore = (await J('GET', `/projects/${npid}/outline`)).revision
  const saveComments = await J('PUT', `/projects/${npid}/chapters/c_note/comments`, {
    comments: [
      { id: 'cm_1', marker: 1, body: '第一条注释正文', quote: '这是', exportable: true, createdAt: nowIso, updatedAt: nowIso },
      { id: 'cm_2', marker: 1, body: '重复编号应降级为孤立', quote: '正文', exportable: false, createdAt: nowIso, updatedAt: nowIso },
    ],
  })
  if (saveComments.revision !== revBefore) throw new Error('保存注释不应递增结构 revision（outlineRevision 只表示结构修订号）')
  if (saveComments.comments[0].marker !== 1 || saveComments.comments[1].marker !== 0) throw new Error('重复 marker 应降级为 0：' + JSON.stringify(saveComments.comments))
  const afterComments = await J('GET', `/projects/${npid}/outline`)
  if (afterComments.chapters[0].draft !== '这是[^1]正文[^2]。') throw new Error('保存注释不应改动草稿')
  if (afterComments.chapters[0].comments.length !== 2 || afterComments.chapters[0].comments[0].body !== '第一条注释正文') throw new Error('保存注释后读回不一致')
  const missingRes = await fetch(`${base}/projects/${npid}/chapters/NOPE/comments`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ comments: [] }) })
  if (missingRes.status !== 404) throw new Error('不存在的章节保存注释应 404，实际 ' + missingRes.status)

  const first = await J('POST', `/projects/${npid}/versions`, { reason: 'commit' })
  if (!first.version.chapterMeta.c_note || !first.version.chapterMeta.c_note.c) throw new Error('提交元数据应包含注释指纹')
  await J('PUT', `/projects/${npid}/chapters/c_note/comments`, { comments: [{ id: 'cm_1', marker: 1, body: '只改了注释内容', quote: '这是', exportable: true, createdAt: nowIso, updatedAt: nowIso }] })
  const second = await J('POST', `/projects/${npid}/versions`, { reason: 'commit' })
  if (second.version.id === first.version.id || second.version.chapterMeta.c_note.h !== first.version.chapterMeta.c_note.h) throw new Error('只改注释也应产生新的提交，且正文指纹不变')
  if (second.version.chapterMeta.c_note.c === first.version.chapterMeta.c_note.c) throw new Error('注释变化应体现在提交元数据')
  const dupAfterComment = await fetch(`${base}/projects/${npid}/versions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason: 'commit' }) })
  if (dupAfterComment.status !== 409) throw new Error('注释提交后无修改再提交应 409，实际 ' + dupAfterComment.status)
  const restored = await J('POST', `/projects/${npid}/versions/${first.version.id}/restore`, {})
  if (restored.chapters[0].comments[0].body !== '第一条注释正文' || restored.chapters[0].draft !== '这是[^1]正文[^2]。') throw new Error('恢复版本应带回当时的注释与正文')
  console.log('chapter comments save / normalize / commit / restore ok')
}

// 大纲乐观锁：旧 revision 再提交应 409
const curOutline = await J('GET', `/projects/${pid}/outline`)
const outlineRev = curOutline.revision
if (typeof outlineRev !== 'number') throw new Error('outline should include revision')
const putLinked = await J('PUT', `/projects/${pid}/outline`, {
  baseRevision: outlineRev,
  chapters: [{ ...curOutline.chapters[0], noteIds: [n1.note.id], fileIds: [upTxt.file.id] }, ...curOutline.chapters.slice(1)],
})
if (putLinked.revision !== outlineRev + 1) throw new Error('outline revision should increment')
const stalePut = await fetch(`${base}/projects/${pid}/outline`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ baseRevision: outlineRev, chapters: putLinked.chapters }) })
const staleBody = await stalePut.json()
console.log('outline conflict', stalePut.status, staleBody.code)
if (stalePut.status !== 409 || staleBody.code !== 'OUTLINE_CONFLICT') throw new Error('stale outline write should 409')

// 删除资料/笔记应清理大纲关联、提升 revision 并把原文件移至 .trash
// 批次 R3：删资料不触碰笔记排序；删笔记时剪掉 noteOrder / noteRank
const sortChapterId = curOutline.chapters[0].id
await J('PATCH', `/projects/${pid}`, { noteOrder: { [sortChapterId]: [n1.note.id] }, noteRank: { [sortChapterId]: { at: new Date().toISOString(), reasons: { [n1.note.id]: '排序理由' } } } })
const delFile = await J('DELETE', `/projects/${pid}/files/${upTxt.file.id}`)
const hasFileLink = JSON.stringify(delFile.chapters).includes(upTxt.file.id)
if (hasFileLink) throw new Error('deleted file id still referenced in outline')
if (!(delFile.revision > putLinked.revision)) throw new Error('delete file should bump outline revision')
const trashFilesDir = `${pdir(pid)}/.trash/files`
if (!fs.existsSync(trashFilesDir) || !fs.readdirSync(trashFilesDir).length) throw new Error('deleted file not backed up to .trash')
const afterDelFileProj = (await J('GET', `/projects/${pid}`)).project
if (JSON.stringify(afterDelFileProj.noteOrder[sortChapterId]) !== JSON.stringify([n1.note.id])) throw new Error('删除资料不应触碰笔记排序：' + JSON.stringify(afterDelFileProj.noteOrder))
if (!afterDelFileProj.noteRank[sortChapterId] || afterDelFileProj.noteRank[sortChapterId].reasons[n1.note.id] !== '排序理由') throw new Error('删除资料不应触碰 noteRank：' + JSON.stringify(afterDelFileProj.noteRank))
const delNote = await J('DELETE', `/projects/${pid}/notes/${n1.note.id}`)
if (JSON.stringify(delNote.chapters).includes(n1.note.id)) throw new Error('deleted note id still referenced in outline')
const afterDelNoteProj = (await J('GET', `/projects/${pid}`)).project
if (JSON.stringify(afterDelNoteProj.noteOrder || {}).includes(n1.note.id) || JSON.stringify(afterDelNoteProj.noteRank || {}).includes(n1.note.id)) throw new Error('删除笔记应剪掉 noteOrder / noteRank：' + JSON.stringify({ order: afterDelNoteProj.noteOrder, rank: afterDelNoteProj.noteRank }))
const trashNotesDir = `${pdir(pid)}/.trash/notes`
if (!fs.existsSync(trashNotesDir) || !fs.readdirSync(trashNotesDir).length) throw new Error('deleted note not backed up to .trash')
const outlineAfterDelete = await J('GET', `/projects/${pid}/outline`)
if (JSON.stringify(outlineAfterDelete.chapters).includes(upTxt.file.id) || JSON.stringify(outlineAfterDelete.chapters).includes(n1.note.id)) throw new Error('outline associations not persisted cleaned')

// 回收站：列出、恢复笔记/资料、清空
const trashList = await J('GET', '/trash')
if (!trashList.notes.some(x => x.id === n1.note.id) || !trashList.files.some(x => x.id === upTxt.file.id)) throw new Error('trash list missing deleted items')
const restoreNoteRes = await J('POST', '/trash/restore', { type: 'note', projectId: pid, backupId: trashList.notes.find(x => x.id === n1.note.id).backupId })
if (restoreNoteRes.note.id !== n1.note.id) throw new Error('restore note failed')
const notesRestored = await J('GET', `/projects/${pid}/notes`)
if (!notesRestored.notes.some(n => n.id === n1.note.id)) throw new Error('restored note not in notes list')
const restoreFileRes = await J('POST', '/trash/restore', { type: 'file', projectId: pid, backupId: trashList.files.find(x => x.id === upTxt.file.id).backupId })
if (restoreFileRes.file.id !== upTxt.file.id) throw new Error('restore file failed')
const filesRestored = await J('GET', `/projects/${pid}/files`)
if (!filesRestored.files.some(f => f.id === upTxt.file.id)) throw new Error('restored file not in files list')
const restoredText = await J('GET', `/projects/${pid}/files/${upTxt.file.id}/text`)
if (!restoredText.text.includes('测试文本内容')) throw new Error('restored file text missing')
// 批注笔记化迁移会把旧逐条 zotero-annotation 笔记折叠进批注笔记并留一份在回收站，这里只核对本次删除 / 恢复的笔记
const trashAfterRestore = await J('GET', '/trash')
if (trashAfterRestore.notes.some(x => x.kind !== 'zotero-annotation') || trashAfterRestore.files.length) throw new Error('trash should be empty after restores')
console.log('trash restore ok', trashList.notes.length, trashList.files.length)
await J('DELETE', `/projects/${pid}/notes/${n1.note.id}`)
if (!(await J('GET', '/trash')).notes.length) throw new Error('trash should contain deleted note before empty')
await J('DELETE', '/trash')
const trashAfterEmpty = await J('GET', '/trash')
if (trashAfterEmpty.notes.length || trashAfterEmpty.files.length || trashAfterEmpty.projects.length) throw new Error('trash empty failed')
console.log('trash empty ok')

// 兼容旧数据迁移 + 损坏 JSON 备份报错
const legacyDir = `${dataDir}/projects/p_legacy`
fs.mkdirSync(`${legacyDir}/files`, { recursive: true })
const legacyNow = new Date().toISOString()
fs.writeFileSync(`${legacyDir}/project.json`, JSON.stringify({ id: 'p_legacy', name: '旧项目', createdAt: legacyNow, updatedAt: legacyNow, citationStyle: 'gb7714', model: null, zotero: { libraryID: 1, collectionKey: '', includeSubcollections: false }, lastSyncAt: null }))
fs.writeFileSync(`${legacyDir}/files.json`, JSON.stringify([{ id: 'f_legacy1', name: 'old.txt', kind: 'txt', size: 3, storedName: 'f_legacy1.txt', text: 'legacy 文本内容', headings: [], createdAt: legacyNow }]))
fs.writeFileSync(`${legacyDir}/files/f_legacy1.txt`, 'abc')
fs.writeFileSync(`${legacyDir}/notes.json`, '[]')
const legacyList = await J('GET', '/projects/p_legacy/files')
const legacyRec = legacyList.files[0]
if (!legacyRec.hasText || legacyRec.text !== undefined) throw new Error('legacy files list migration failed')
if (!fs.existsSync(`${legacyDir}/filesText/f_legacy1.txt`)) throw new Error('legacy text not migrated to sidecar')
if (fs.readFileSync(`${legacyDir}/files.json`, 'utf8').includes('legacy 文本内容')) throw new Error('legacy files.json still embeds text')
const legacyText = await J('GET', '/projects/p_legacy/files/f_legacy1/text')
if (!legacyText.text.includes('legacy 文本内容')) throw new Error('legacy text endpoint failed')
// 读路径只补内存字段，迁移落盘走数据目录写队列异步完成，这里等它落盘（最多 3 秒）
let legacyProject = null
for (let i = 0; i < 60; i++) {
  legacyProject = JSON.parse(fs.readFileSync(`${legacyDir}/project.json`, 'utf8'))
  if (legacyProject.schemaVersion === 1) break
  await new Promise(r => setTimeout(r, 50))
}
if (legacyProject.schemaVersion !== 1 || legacyProject.outlineRevision !== 0 || legacyProject.language !== 'zh') throw new Error('project schema migration failed')
fs.writeFileSync(`${legacyDir}/notes.json`, '{broken json')
const corruptRes = await fetch(`${base}/projects/p_legacy/notes`)
const corruptBody = await corruptRes.json()
const corruptBackups = fs.readdirSync(legacyDir).filter(n => n.startsWith('notes.json.corrupt-'))
console.log('corrupt json', corruptRes.status, corruptBackups.length, String(corruptBody.error).slice(0, 30))
if (corruptRes.status !== 500 || !corruptBackups.length) throw new Error('corrupt json should backup and fail loudly')
fs.rmSync(legacyDir, { recursive: true, force: true })

const delRes = await J('DELETE', `/projects/${pid}`)
console.log('delete', JSON.stringify(delRes))
if (fs.existsSync(`${pdir(pid)}`)) throw new Error('project dir should be moved out of projects')
if (!fs.readdirSync(`${dataDir}/trash/projects`).some(n => n.startsWith(pid))) throw new Error('project not backed up to trash')
const trashProjects = await J('GET', '/trash')
const projEntry = trashProjects.projects.find(x => x.id === pid)
if (!projEntry) throw new Error('trash list missing deleted project')
const restoredProj = await J('POST', '/trash/restore', { type: 'project', backupId: projEntry.backupId })
if (restoredProj.id !== pid || !fs.existsSync(`${pdir(pid)}`)) throw new Error('restore project failed')
const projAfterRestore = await J('GET', `/projects/${pid}`)
if (projAfterRestore.project.id !== pid) throw new Error('restored project unreadable')
console.log('trash project restore ok')

// —— P0 数据保存与安全：归档 / 重要标记 / 章节回收站 / 单条永久删除 / pre-purge / 快速备份 ——
{
  const sp = (await J('POST', '/projects', { name: '安全测试项目', zotero: { mode: 'existing', collectionKey: 'V5MQ9I5W', includeSubcollections: false } })).project
  const spid = sp.id
  const baseOutline = (await J('PUT', `/projects/${spid}/outline`, { chapters: [{ title: '甲章', children: [{ title: '甲一' }, { title: '甲二' }] }, { title: '乙章', children: [{ title: '乙一' }] }] })).chapters
  const archiveNote = (await J('POST', `/projects/${spid}/notes`, { title: '归档外部打开测试', content: '归档前内容' })).note
  const A = baseOutline[0], A1 = A.children[0], A2 = A.children[1], B = baseOutline[1]

  // 1) 重要 + 归档：PATCH 字段生效，归档后写入 409 PROJECT_ARCHIVED，取消归档恢复可写
  const archivedAt = new Date().toISOString()
  const patched = await J('PATCH', `/projects/${spid}`, { important: true, archivedAt })
  if (patched.project.important !== true || patched.project.archivedAt !== archivedAt) throw new Error('important/archivedAt not persisted')
  const archivedList = await J('GET', '/projects')
  if (!archivedList.projects.find(p => p.id === spid)?.archivedAt) throw new Error('projects list missing archivedAt')
  const deniedOutline = await fetch(`${base}/projects/${spid}/outline`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chapters: baseOutline }) })
  const deniedBody = await deniedOutline.json()
  if (deniedOutline.status !== 409 || deniedBody.code !== 'PROJECT_ARCHIVED') throw new Error('archived project outline write should 409 PROJECT_ARCHIVED: ' + deniedOutline.status + ' ' + JSON.stringify(deniedBody))
  const deniedPatch = await fetch(`${base}/projects/${spid}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '改名' }) })
  if (deniedPatch.status !== 409) throw new Error('archived project content patch should 409')
  const deniedPreset = await fetch(`${base}/projects/${spid}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ styleProfilePreset: 'en-journal-manuscript' }) })
  if (deniedPreset.status !== 409) throw new Error('archived project styleProfilePreset patch should 409: ' + deniedPreset.status)
  const afterDeniedPreset = (await J('GET', `/projects/${spid}`)).project
  if (afterDeniedPreset.styleProfile.basedOn !== 'zh-journal-gb7714') throw new Error('archived project styleProfilePreset must not modify styleProfile')
  const deniedNote = await fetch(`${base}/projects/${spid}/notes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'x', content: 'y' }) })
  if (deniedNote.status !== 409) throw new Error('archived project note create should 409')
  const deniedNoteOpen = await fetch(`${base}/projects/${spid}/open`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'note', id: archiveNote.id, app: 'default' }) })
  const deniedNoteOpenBody = await deniedNoteOpen.json()
  const notesAfterDeniedOpen = (await J('GET', `/projects/${spid}/notes`)).notes || []
  if (deniedNoteOpen.status !== 409 || deniedNoteOpenBody.code !== 'PROJECT_ARCHIVED') throw new Error('archived project note open should 409 PROJECT_ARCHIVED: ' + deniedNoteOpen.status + ' ' + JSON.stringify(deniedNoteOpenBody))
  if (notesAfterDeniedOpen.find(n => n.id === archiveNote.id)?.content !== '归档前内容') throw new Error('archived project note open must not modify note content')
  if (fs.existsSync(`${pdir(spid)}/notes/${archiveNote.id}.md`)) throw new Error('archived project note open must not write notes markdown')
  // 归档项目禁止覆盖恢复（与其它写接口一致返回 409 PROJECT_ARCHIVED），备份包可在归档期间只读导出
  const spBackup = await J('POST', `/projects/${spid}/backup`, {})
  if (!spBackup.backup || !spBackup.backup.backupId) throw new Error('archived project backup export should succeed')
  const archivedRestore = await fetch(`${base}/backups/restore`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ backupId: spBackup.backup.backupId, mode: 'overwrite', confirmName: '安全测试项目' }) })
  const archivedRestoreBody = await archivedRestore.json()
  if (archivedRestore.status !== 409 || archivedRestoreBody.code !== 'PROJECT_ARCHIVED') throw new Error('archived project overwrite restore should 409 PROJECT_ARCHIVED: ' + archivedRestore.status + ' ' + JSON.stringify(archivedRestoreBody))
  const afterArchivedRestore = (await J('GET', `/projects/${spid}/notes`)).notes || []
  if (afterArchivedRestore.find(n => n.id === archiveNote.id)?.content !== '归档前内容') throw new Error('archived project overwrite restore must not modify content')
  const unarchived = await J('PATCH', `/projects/${spid}`, { archivedAt: null })
  if (unarchived.project.archivedAt !== null) throw new Error('unarchive failed')
  console.log('P0 archive guard ok')

  // 2) 重要项目删除必须带完整项目名
  const noName = await fetch(`${base}/projects/${spid}`, { method: 'DELETE' })
  const noNameBody = await noName.json()
  if (noName.status !== 400 || noNameBody.code !== 'CONFIRM_NAME_REQUIRED') throw new Error('important delete without confirmName should 400 CONFIRM_NAME_REQUIRED')
  const wrongName = await fetch(`${base}/projects/${spid}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmName: '错名' }) })
  if (wrongName.status !== 400) throw new Error('important delete with wrong confirmName should 400')
  const goodDelete = await J('DELETE', `/projects/${spid}`, { confirmName: '安全测试项目' })
  if (!goodDelete.backupId) throw new Error('delete should return backupId')
  await J('POST', '/trash/restore', { type: 'project', backupId: goodDelete.backupId })
  console.log('P0 important delete confirm ok')

  // 3) 章节删除进回收站，可按原父节点与原 index 恢复（含子树的子节点）
  await J('PUT', `/projects/${spid}/outline`, { chapters: [{ ...A, children: [A2] }, B] })
  let tl = await J('GET', '/trash')
  const a1Entry = tl.chapters.find(x => x.id === A1.id)
  if (!a1Entry || a1Entry.parentId !== A.id || a1Entry.index !== 0) throw new Error('deleted chapter subtree not listed with original position: ' + JSON.stringify(a1Entry))
  await J('POST', '/trash/restore', { type: 'chapter', projectId: spid, backupId: a1Entry.backupId })
  let ol = (await J('GET', `/projects/${spid}/outline`)).chapters
  if (ol[0].children[0]?.id !== A1.id || ol[0].children[1]?.id !== A2.id) throw new Error('chapter restore should insert back at original parent/index')
  await J('PUT', `/projects/${spid}/outline`, { chapters: [ol[0]] })
  tl = await J('GET', '/trash')
  const bEntry = tl.chapters.find(x => x.id === B.id)
  if (!bEntry || bEntry.nodeCount !== 2) throw new Error('deleted chapter subtree should include child nodes: ' + JSON.stringify(bEntry))
  const restoredChapter = await J('POST', '/trash/restore', { type: 'chapter', projectId: spid, backupId: bEntry.backupId })
  if (restoredChapter.chapterId !== B.id) throw new Error('chapter restore response mismatch')
  ol = (await J('GET', `/projects/${spid}/outline`)).chapters
  if (ol[1]?.id !== B.id || ol[1]?.children?.[0]?.id !== B.children[0].id) throw new Error('chapter subtree restore should bring children back')
  console.log('P0 chapter trash restore ok')

  // 4) 单条永久删除：先写 pre-purge 快照再删除
  const sn = await J('POST', `/projects/${spid}/notes`, { title: '待永久删除', content: '回收站单条测试' })
  await J('DELETE', `/projects/${spid}/notes/${sn.note.id}`)
  tl = await J('GET', '/trash')
  const noteEntry = tl.notes.find(x => x.id === sn.note.id)
  if (!noteEntry) throw new Error('deleted note not found in trash before single purge')
  const purged = await J('POST', '/trash/purge', { type: 'note', projectId: spid, backupId: noteEntry.backupId })
  if (!purged.prePurge || !fs.existsSync(purged.prePurge.path) || !fs.existsSync(`${purged.prePurge.path}/manifest.json`)) throw new Error('single purge should create pre-purge snapshot')
  if ((await J('GET', '/trash')).notes.some(x => x.id === sn.note.id)) throw new Error('single purge should remove item from trash')
  console.log('P0 single purge pre-purge ok')

  // 5) 清空回收站：必须包含章节；先写 pre-purge manifest，清单含多个来源，之后回收站与 .trash 清空
  const sn2 = await J('POST', `/projects/${spid}/notes`, { title: '清空前笔记', content: 'x' })
  await J('DELETE', `/projects/${spid}/notes/${sn2.note.id}`)
  ol = (await J('GET', `/projects/${spid}/outline`)).chapters
  await J('PUT', `/projects/${spid}/outline`, { chapters: [ol[0]] })
  const beforeEmpty = await J('GET', '/trash')
  if (!beforeEmpty.chapters.length || !beforeEmpty.notes.length) throw new Error('trash should contain chapter + note before empty')
  const emptied = await J('DELETE', '/trash')
  if (!emptied.prePurge || !fs.existsSync(`${emptied.prePurge.path}/manifest.json`)) throw new Error('empty trash should write pre-purge backup before deletion')
  const purgeManifest = JSON.parse(fs.readFileSync(`${emptied.prePurge.path}/manifest.json`, 'utf8'))
  if (purgeManifest.kind !== 'empty' || (purgeManifest.items || []).length < 2) throw new Error('pre-purge manifest should record emptied sources: ' + JSON.stringify(purgeManifest.items))
  const afterEmptyAll = await J('GET', '/trash')
  if (afterEmptyAll.projects.length || afterEmptyAll.notes.length || afterEmptyAll.files.length || afterEmptyAll.chapters.length) throw new Error('trash should be empty after DELETE /trash')
  if (fs.existsSync(`${pdir(spid)}/.trash`)) throw new Error('project .trash should be removed after empty')
  console.log('P0 empty trash pre-purge ok', purgeManifest.items.length)

  // 6) 数据与备份面板 API：状态 + 快速备份 zip + 日志
  const quick = await J('POST', '/data/quick-backup', { projectId: spid })
  const qb = quick.backup
  if (!qb || !fs.existsSync(qb.file) || qb.bytes < 100) throw new Error('quick backup zip not created')
  const sig = fs.readFileSync(qb.file).subarray(0, 4).toString('hex')
  if (sig !== '504b0304') throw new Error('quick backup is not a zip file: ' + sig)
  const dstat = await J('GET', '/data/status')
  if (!dstat.dataDir || !dstat.lastBackupAt || !dstat.exportCount || !dstat.recentExports.length) throw new Error('data status missing backup info')
  if (!dstat.projects.some(p => p.id === spid && p.bytes > 0)) throw new Error('data status missing project bytes')
  console.log('P0 data status + quick backup ok', qb.bytes)

  // ── P1：完整备份包（manifest + SHA-256） / 校验 / 副本与覆盖恢复 / 自动滚动 / 异盘镜像 ──
  {
    const pdirPath = `${pdir(spid)}`
    const p1Note = await J('POST', `/projects/${spid}/notes`, { title: 'P1 重要笔记', content: '必须在恢复后保留的笔记内容' })
    const p1FileContent = '原始资料附件内容-P1-12345'
    const p1File = await J('POST', `/projects/${spid}/files`, { name: 'P1资料.txt', mime: 'text/plain', dataBase64: Buffer.from(p1FileContent, 'utf8').toString('base64') })
    const p1Ver = await J('POST', `/projects/${spid}/versions`, { reason: 'manual', label: 'P1恢复测试版本' })
    if (!p1Ver.version || !p1Ver.version.id) throw new Error('P1 backup test version not created')

    // 1) 完整备份包：manifest + 逐文件 SHA-256；includeFiles=false 不含 files/ 原件
    const fullRes = await J('POST', `/projects/${spid}/backup`, { includeFiles: true })
    const full = fullRes.backup
    if (!full || !fs.existsSync(full.file) || full.includeFiles !== true) throw new Error('P1 full backup not created: ' + JSON.stringify(fullRes).slice(0, 200))
    const vFull = await J('POST', '/backups/verify', { backupId: full.backupId })
    if (!vFull.ok || !vFull.manifest || vFull.manifest.format !== 'wd-backup' || vFull.manifest.version !== 1) throw new Error('P1 full backup verify failed: ' + JSON.stringify(vFull).slice(0, 300))
    const mfPaths = vFull.manifest.files.map(x => x.path)
    if (!mfPaths.includes('project.json') || !mfPaths.includes('notes.json') || !mfPaths.some(x => x.startsWith('files/'))) throw new Error('P1 full backup manifest missing expected files: ' + mfPaths.slice(0, 8).join(','))
    if (!vFull.manifest.files.every(x => /^[0-9a-f]{64}$/.test(x.sha256) && x.size >= 0)) throw new Error('P1 manifest sha256/size invalid')
    const textOnlyRes = await J('POST', `/projects/${spid}/backup`, { includeFiles: false })
    const textOnly = textOnlyRes.backup
    const vText = await J('POST', '/backups/verify', { backupId: textOnly.backupId })
    if (!vText.ok || vText.manifest.includeFiles !== false || vText.manifest.files.some(x => x.path.startsWith('files/'))) throw new Error('P1 text-only backup should exclude files/ originals')
    console.log('P1 backup package + manifest sha256 ok', vFull.manifest.files.length, full.bytes)

    // 2) 篡改备份包 → 校验失败（CRC / SHA-256）
    const tampered = `${dataDir}/backups/tampered-${Date.now()}.wdbackup.zip`
    const tbuf = Buffer.from(fs.readFileSync(full.file))
    const flipAt = Math.floor(tbuf.length / 2)
    tbuf[flipAt] = tbuf[flipAt] ^ 0xff
    fs.writeFileSync(tampered, tbuf)
    const vBad = await J('POST', '/backups/verify', { file: tampered })
    if (vBad.ok || !vBad.issues || !vBad.issues.length) throw new Error('tampered backup should fail verification')
    const badRestore = await fetch(`${base}/backups/restore`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ file: tampered, mode: 'copy' }) })
    if (badRestore.status !== 400) throw new Error('restore of tampered backup should 400')
    fs.rmSync(tampered, { force: true })
    console.log('P1 verify rejects tampered package ok')

    // 2b) 备份包的 file 绝对路径只允许落在数据目录 backups/ 内；越界按找不到处理（404）
    {
      const outside = `${dataDir}/outside-${Date.now()}.wdbackup.zip`
      fs.copyFileSync(full.file, outside)
      const vOut = await fetch(`${base}/backups/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ file: outside }) })
      if (vOut.status !== 404) throw new Error('verify with file outside backups/ should 404: ' + vOut.status)
      const rOut = await fetch(`${base}/backups/restore`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ file: outside, mode: 'copy' }) })
      if (rOut.status !== 404) throw new Error('restore with file outside backups/ should 404: ' + rOut.status)
      const vIn = await J('POST', '/backups/verify', { file: full.file })
      if (!vIn.ok) throw new Error('verify with file inside backups/ should still work')
      fs.rmSync(outside, { force: true })
      console.log('P1 backup file path confined to backups/ ok')
    }

    // 3) 数据丢失（项目目录被删）后按原 ID 恢复：笔记 / 资料原件 / 章节 / 版本都在
    fs.rmSync(pdirPath, { recursive: true, force: true })
    const missingRes = await fetch(`${base}/projects/${spid}`)
    if (missingRes.status === 200) throw new Error('project should be gone after deleting its dir')
    const restoredMissing = await J('POST', '/backups/restore', { backupId: full.backupId, mode: 'copy' })
    if (!restoredMissing.ok || restoredMissing.projectId !== spid || restoredMissing.copied !== false) throw new Error('restore when original missing should reuse original id: ' + JSON.stringify(restoredMissing))
    const notesAfter = await J('GET', `/projects/${spid}/notes?summary=1`)
    if (!notesAfter.notes.some(n => n.id === p1Note.note.id && n.title === 'P1 重要笔记')) throw new Error('restored project missing note')
    const outlineAfter = await J('GET', `/projects/${spid}/outline`)
    if (!outlineAfter.chapters || outlineAfter.chapters.length < 1 || !(outlineAfter.chapters[0].children || []).length) throw new Error('restored project missing outline chapters')
    const filesAfter = await J('GET', `/projects/${spid}/files`)
    const rf = filesAfter.files.find(f => f.id === p1File.file.id)
    if (!rf) throw new Error('restored project missing material record')
    const rawAfter = await fetch(`${base}/projects/${spid}/files/${p1File.file.id}/raw`)
    if (!rawAfter.ok || (await rawAfter.text()) !== p1FileContent) throw new Error('restored project material original content mismatch')
    const versAfter = await J('GET', `/projects/${spid}/versions`)
    if (!versAfter.versions.some(v => v.id === p1Ver.version.id)) throw new Error('restored project missing version snapshot')
    console.log('P1 restore after project dir loss ok (note/file/original/outline/version)')

    // 4) 原项目还在时默认恢复为独立副本（新 ID + 「恢复副本」后缀），不动原项目
    const copyRes = await J('POST', '/backups/restore', { backupId: textOnly.backupId, mode: 'copy' })
    if (!copyRes.ok || !copyRes.copied || copyRes.projectId === spid || !copyRes.name.endsWith('（恢复副本）')) throw new Error('copy restore should create new id with suffix: ' + JSON.stringify(copyRes))
    const copyId = copyRes.projectId
    const copyFiles = await J('GET', `/projects/${copyId}/files`)
    if (!copyFiles.files.some(f => f.id === p1File.file.id)) throw new Error('text-only backup should keep file metadata record')
    if (fs.existsSync(`${pdir(copyId)}/files`)) throw new Error('text-only backup restored copy should not contain files/ originals')
    const copyNotes = await J('GET', `/projects/${copyId}/notes?summary=1`)
    if (!copyNotes.notes.some(n => n.title === 'P1 重要笔记')) throw new Error('restored copy missing note')
    console.log('P1 restore copy mode ok')

    // 5) 覆盖恢复：无 / 错 confirmName 均 400；正确确认后先写 pre-restore 保护包再替换
    const extraNote = await J('POST', `/projects/${spid}/notes`, { title: '被误改的新笔记', content: '覆盖后应消失' })
    const owNo = await fetch(`${base}/backups/restore`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ backupId: full.backupId, mode: 'overwrite' }) })
    if (owNo.status !== 400) throw new Error('overwrite restore without confirmName should 400')
    const owWrong = await fetch(`${base}/backups/restore`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ backupId: full.backupId, mode: 'overwrite', confirmName: '不对的名字' }) })
    if (owWrong.status !== 400) throw new Error('overwrite restore with wrong confirmName should 400')
    const ow = await J('POST', '/backups/restore', { backupId: full.backupId, mode: 'overwrite', confirmName: '安全测试项目' })
    if (!ow.ok || ow.projectId !== spid || !ow.preRestore || !ow.preRestore.backupId) throw new Error('overwrite restore missing preRestore: ' + JSON.stringify(ow))
    if (!fs.existsSync(ow.preRestore.file)) throw new Error('pre-restore file missing')
    const vPre = await J('POST', '/backups/verify', { backupId: ow.preRestore.backupId })
    if (!vPre.ok) throw new Error('pre-restore backup should verify ok')
    if (!fs.readFileSync(ow.preRestore.file, 'utf8').includes('被误改的新笔记')) throw new Error('pre-restore backup does not contain overwritten state')
    const notesOw = await J('GET', `/projects/${spid}/notes?summary=1`)
    if (notesOw.notes.some(n => n.id === extraNote.note.id)) throw new Error('overwrite restore should roll project back to backup state')
    console.log('P1 overwrite restore with pre-restore guard ok')

    // 6) 自动滚动备份：仅文本、无变化不重复；删除 notes.json 后用自动包覆盖恢复并留下 pre-restore
    const auto1 = await J('POST', '/backups/auto-run', { force: true })
    const a1 = (auto1.created || []).find(x => x.projectId === spid)
    if (!a1 || !fs.existsSync(a1.file)) throw new Error('auto backup not created for project: ' + JSON.stringify(auto1).slice(0, 300))
    const vAuto1 = await J('POST', '/backups/verify', { backupId: a1.backupId })
    if (!vAuto1.ok || vAuto1.manifest.includeFiles !== false || vAuto1.manifest.files.some(x => x.path.startsWith('files/'))) throw new Error('auto backup should be text-only and valid')
    const autoNoChange = await J('POST', '/backups/auto-run', { force: true })
    if ((autoNoChange.created || []).some(x => x.projectId === spid)) throw new Error('auto backup should not duplicate when nothing changed')
    const autoSkip = await J('POST', '/backups/auto-run', {})
    if (!autoSkip.skipped) throw new Error('auto backup without force should respect 30min check window')
    await J('POST', `/projects/${spid}/notes`, { title: '自动备份新笔记', content: '删掉 notes.json 后靠自动包找回' })
    const auto2 = await J('POST', '/backups/auto-run', { force: true })
    const a2 = (auto2.created || []).find(x => x.projectId === spid)
    if (!a2) throw new Error('auto backup should be created after change: ' + JSON.stringify(auto2).slice(0, 300))
    fs.rmSync(`${pdir(spid)}/notes.json`, { force: true })
    const autoRestore = await J('POST', '/backups/restore', { backupId: a2.backupId, mode: 'overwrite', confirmName: '安全测试项目' })
    if (!autoRestore.ok || !autoRestore.preRestore) throw new Error('auto restore overwrite missing preRestore')
    const notesAuto = await J('GET', `/projects/${spid}/notes?summary=1`)
    if (!notesAuto.notes.some(n => n.title === '自动备份新笔记')) throw new Error('auto backup restore did not recover notes.json')
    const stAuto = await J('GET', '/data/status')
    if (!stAuto.lastAutoAt || !(stAuto.autoCount >= 2) || !(stAuto.packages.auto || []).some(p => p.projectId === spid)) throw new Error('data status missing auto backup info')
    console.log('P1 auto rolling backup + lost notes.json recovery ok', stAuto.autoCount)

    // 7) 云盘 / 异盘镜像已下线：设置、状态、接口与健康检查都不再出现 external / mirror；本机备份设置仍可用
    const sf = path.join(dataDir, 'state', 'backup-settings.json')
    const noExt = await J('PATCH', '/data/settings', { externalDir: '/tmp/should-be-ignored', autoBackup: true, includeFiles: true })
    if ('externalDir' in (noExt.settings || {}) || 'external' in (noExt.settings || {}) || 'mirror' in noExt) throw new Error('cloud mirror fields should be removed from settings response')
    const openExtRes = await fetch(`${base}/data/open-external`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    const mirrorRes = await fetch(`${base}/backups/mirror`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    if (openExtRes.status !== 404 || mirrorRes.status !== 404) throw new Error('removed cloud mirror endpoints should 404: ' + openExtRes.status + '/' + mirrorRes.status)
    const stNoExt = await J('GET', '/data/status')
    if ('external' in stNoExt || 'external' in (stNoExt.packages || {})) throw new Error('data status should not expose external mirror')
    const listNoExt = await J('GET', '/backups')
    if ('external' in (listNoExt.packages || {})) throw new Error('backup list should not expose external mirror')
    const quickNoExt = await J('POST', `/projects/${spid}/backup`, { includeFiles: false })
    if ('mirror' in quickNoExt) throw new Error('project backup response should not expose mirror')
    if (!fs.existsSync(sf)) throw new Error('backup settings file should still live next to data dir (survive data dir loss)')
    console.log('P1 cloud mirror removed (settings/status/endpoints/health clean) ok')

    // ── P2：自动修订历史 / 保留策略 / 加密备份包 / 健康检查 ──
    {
      // 1) 笔记修订历史：修改前留旧版；5 分钟节流；内容相同去重；恢复前强制留档；恢复后内容回到旧版
      const hn = (await J('POST', `/projects/${spid}/notes`, { title: '历史测试笔记', content: 'v1 原始内容' })).note
      await J('PUT', `/projects/${spid}/notes/${hn.id}`, { title: '历史测试笔记', content: 'v2 第一次修改' })
      let nhist = await J('GET', `/projects/${spid}/history/notes/${hn.id}`)
      if (nhist.entries.length !== 1) throw new Error('note history should capture old content before first edit, got ' + nhist.entries.length)
      const firstEntry = nhist.entries[0]
      if (firstEntry.reason !== 'before-edit' || !firstEntry.preview.includes('v1')) throw new Error('note history first entry should be v1 before-edit: ' + JSON.stringify(firstEntry).slice(0, 200))
      const entryDetail = await J('GET', `/projects/${spid}/history/notes/${hn.id}/${firstEntry.entryId}`)
      if (!entryDetail.entry || entryDetail.entry.data.content !== 'v1 原始内容' || entryDetail.entry.data.title !== '历史测试笔记') throw new Error('history entry detail mismatch')
      await J('PUT', `/projects/${spid}/notes/${hn.id}`, { title: '历史测试笔记', content: 'v3 五分钟内第二次修改' })
      nhist = await J('GET', `/projects/${spid}/history/notes/${hn.id}`)
      if (nhist.entries.length !== 1) throw new Error('note history should throttle multiple edits within 5 minutes, got ' + nhist.entries.length)
      await J('PUT', `/projects/${spid}/notes/${hn.id}`, { title: '历史测试笔记', content: 'v3 五分钟内第二次修改' })
      nhist = await J('GET', `/projects/${spid}/history/notes/${hn.id}`)
      if (nhist.entries.length !== 1) throw new Error('identical note content should be deduped')
      const nrestore = await J('POST', `/projects/${spid}/history/notes/${hn.id}/restore`, { entryId: firstEntry.entryId })
      if (!nrestore.note || nrestore.note.content !== 'v1 原始内容' || !nrestore.previousSaved) throw new Error('note history restore failed: ' + JSON.stringify(nrestore).slice(0, 300))
      nhist = await J('GET', `/projects/${spid}/history/notes/${hn.id}`)
      if (nhist.entries.length !== 2) throw new Error('restore should force-capture current content as before-restore, got ' + nhist.entries.length)
      const beforeRestore = nhist.entries.find(e => e.reason === 'before-restore')
      if (!beforeRestore) throw new Error('missing before-restore entry after note restore')
      const beforeDetail = await J('GET', `/projects/${spid}/history/notes/${hn.id}/${beforeRestore.entryId}`)
      if (beforeDetail.entry.data.content !== 'v3 五分钟内第二次修改') throw new Error('before-restore entry should hold current v3 content')
      console.log('P2 note revision history capture/throttle/dedupe/restore ok')

      // 2) 章节修订历史：draft 修改留档、恢复后 POST 返回旧内容并自动留档当前版本
      const chol = (await J('GET', `/projects/${spid}/outline`)).chapters
      const hcid = chol[0].id
      await J('PUT', `/projects/${spid}/chapters/${hcid}/draft`, { draft: '章节修订 v1' })
      // 前面 P1 测试已对该章留下过历史，这里清掉测试目录里的旧历史，保证节流窗口内首版就是 v1
      fs.rmSync(path.join(pdir(spid), '.history', 'chapters', hcid), { recursive: true, force: true })
      await J('PUT', `/projects/${spid}/chapters/${hcid}/draft`, { draft: '章节修订 v2' })
      let chist = await J('GET', `/projects/${spid}/history/chapters/${hcid}`)
      if (!chist.entries.length || !chist.entries[0].preview.includes('章节修订 v1')) throw new Error('chapter history should contain v1: ' + JSON.stringify(chist.entries).slice(0, 200))
      const cEntry = chist.entries.find(e => e.preview.includes('章节修订 v1'))
      await J('PUT', `/projects/${spid}/chapters/${hcid}/draft`, { draft: '章节修订 v3 节流窗口内' })
      chist = await J('GET', `/projects/${spid}/history/chapters/${hcid}`)
      if (chist.entries.length !== 1) throw new Error('chapter history should throttle within 5 min, got ' + chist.entries.length)
      const crest = await J('POST', `/projects/${spid}/history/chapters/${hcid}/restore`, { entryId: cEntry.entryId })
      if (crest.chapterId !== hcid || crest.draft !== '章节修订 v1' || !crest.previousSaved) throw new Error('chapter restore failed: ' + JSON.stringify(crest).slice(0, 200))
      const olNow = (await J('GET', `/projects/${spid}/outline`)).chapters
      const hnode = olNow.find(x => x.id === hcid)
      if (!hnode || hnode.draft !== '章节修订 v1') throw new Error('outline draft should be restored to v1')
      chist = await J('GET', `/projects/${spid}/history/chapters/${hcid}`)
      if (chist.entries.length !== 2 || !chist.entries.some(e => e.reason === 'before-restore')) throw new Error('chapter restore should auto-capture before-restore')
      console.log('P2 chapter revision history capture/throttle/restore ok')

      // 3) 历史占用与备份排除 .history
      const stHist = await J('GET', '/data/status')
      if (!(stHist.historyCount >= 4) || !(stHist.historyBytes > 0) || stHist.historyMaxBytes !== 50 * 1024 * 1024) throw new Error('data status missing history stats: ' + JSON.stringify({ c: stHist.historyCount, b: stHist.historyBytes, m: stHist.historyMaxBytes }))
      const encPwd = 'wd-pass-2026'
      const encRes = await fetch(`${base}/projects/${spid}/backup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ includeFiles: false, password: 'abc' }) })
      const encWeak = await encRes.json().catch(() => ({}))
      if (encRes.status !== 400 || encWeak.code !== 'BACKUP_PASSWORD_WEAK') throw new Error('weak backup password should 400 BACKUP_PASSWORD_WEAK: ' + encRes.status + ' ' + JSON.stringify(encWeak))
      const encPkg = (await J('POST', `/projects/${spid}/backup`, { includeFiles: false, password: encPwd })).backup
      if (!encPkg || !encPkg.encrypted || !encPkg.file.endsWith('.wdbackup.enc') || !fs.existsSync(encPkg.file)) throw new Error('encrypted backup not created: ' + JSON.stringify(encPkg).slice(0, 200))
      const encRaw = fs.readFileSync(encPkg.file, 'utf8')
      if (encRaw.startsWith('PK') || encRaw.includes('章节修订') || encRaw.includes('历史测试笔记')) throw new Error('encrypted backup leaks plaintext or is not encrypted')
      const env = JSON.parse(encRaw)
      if (env.format !== 'wd-backup-encrypted' || env.kdf !== 'scrypt' || env.cipher !== 'aes-256-gcm' || !env.salt || !env.iv || !env.tag || !env.data) throw new Error('encrypted envelope metadata invalid')
      if (Buffer.from(env.data, 'base64').subarray(0, 2).toString('latin1') === 'PK') throw new Error('encrypted payload still contains zip magic')
      const listed = await J('GET', '/backups')
      const listedEnc = (listed.packages.exports || []).find(p => p.backupId === encPkg.backupId)
      if (!listedEnc || listedEnc.encrypted !== true || listedEnc.includeFiles !== null) throw new Error('backups list should mark encrypted package and hide manifest details')
      console.log('P2 encrypted backup package created (scrypt + AES-256-GCM) ok', encPkg.bytes)

      // 4) 加密包校验：缺口令 / 错口令 / 正确口令；口令输入问题不污染健康检查
      const vNeed = await J('POST', '/backups/verify', { backupId: encPkg.backupId })
      if (vNeed.ok || !vNeed.needPassword || !vNeed.encrypted) throw new Error('encrypted verify without password should report needPassword: ' + JSON.stringify(vNeed).slice(0, 200))
      const vWrongRes = await J('POST', '/backups/verify', { backupId: encPkg.backupId, password: 'wrong-pass' })
      if (vWrongRes.ok || !vWrongRes.passwordError || !vWrongRes.encrypted) throw new Error('encrypted verify with wrong password should report passwordError')
      const stAfterPwdErr = await J('GET', '/data/status')
      if (stAfterPwdErr.lastVerify && stAfterPwdErr.lastVerify.ok === false) throw new Error('password input errors should not mark lastVerify as failed')
      const vOk = await J('POST', '/backups/verify', { backupId: encPkg.backupId, password: encPwd })
      if (!vOk.ok || vOk.manifest.format !== 'wd-backup' || vOk.manifest.encrypted !== true) throw new Error('encrypted verify with correct password failed: ' + JSON.stringify(vOk).slice(0, 300))
      if (vOk.manifest.files.some(x => x.path === '.history' || x.path.startsWith('.history/'))) throw new Error('backup manifest should exclude .history')
      console.log('P2 encrypted backup verify need/wrong/right password ok')

      // 5) 加密包恢复：缺口令 400；错口令 400；正确口令恢复为副本；恢复后原项目不丢历史
      const rMissingRes = await fetch(`${base}/backups/restore`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ backupId: encPkg.backupId, mode: 'copy' }) })
      const rMissing = await rMissingRes.json().catch(() => ({}))
      if (rMissingRes.status !== 400 || rMissing.code !== 'BACKUP_PASSWORD_REQUIRED') throw new Error('encrypted restore without password should 400 BACKUP_PASSWORD_REQUIRED: ' + rMissingRes.status + ' ' + JSON.stringify(rMissing))
      const rWrongRes = await fetch(`${base}/backups/restore`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ backupId: encPkg.backupId, mode: 'copy', password: 'not-the-pwd' }) })
      if (rWrongRes.status !== 400) throw new Error('encrypted restore with wrong password should 400: ' + rWrongRes.status)
      const rCopy = await J('POST', '/backups/restore', { backupId: encPkg.backupId, mode: 'copy', password: encPwd })
      if (!rCopy.ok || !rCopy.copied || rCopy.projectId === spid) throw new Error('encrypted restore copy failed: ' + JSON.stringify(rCopy).slice(0, 200))
      const cn = await J('GET', `/projects/${rCopy.projectId}/notes?summary=1`)
      if (!cn.notes.some(n => n.title === '历史测试笔记')) throw new Error('restored encrypted backup missing note')
      const chistStill = await J('GET', `/projects/${spid}/history/notes/${hn.id}`)
      if (chistStill.entries.length !== 2) throw new Error('restore copy should not change original project history')
      await J('DELETE', `/projects/${rCopy.projectId}`)
      await J('DELETE', `/projects/${rCopy.projectId}`, { confirmName: rCopy.name }).catch(() => null)
      // 自动备份仍为明文 ZIP（不加密）
      const autoPlain = await J('POST', '/backups/auto-run', { force: true })
      const ap = (autoPlain.created || []).find(x => x.projectId === spid)
      if (ap && !ap.file.endsWith('.wdbackup.zip')) throw new Error('auto backup must stay plain zip')
      console.log('P2 encrypted backup restore copy ok + auto backup stays plain zip')

      // 6) 保留策略设置校验与保存、健康检查开关、最近校验失败提醒
      const invalidKeep = await fetch(`${base}/data/settings`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ autoKeepRecent: 2 }) })
      if (invalidKeep.status !== 400) throw new Error('autoKeepRecent out of range should 400')
      const setSaved = await J('PATCH', '/data/settings', { autoKeepRecent: 10, autoKeepDays: 7, importantKeepDays: 45, trashRetentionDays: 30, healthReminder: true, encryptBackups: true })
      const sv = setSaved.settings
      if (sv.autoKeepRecent !== 10 || sv.autoKeepDays !== 7 || sv.importantKeepDays !== 45 || sv.trashRetentionDays !== 30 || sv.encryptBackups !== true || sv.healthReminder !== true) throw new Error('P2 settings not saved: ' + JSON.stringify(sv).slice(0, 300))
      const statusSet = await J('GET', '/data/status')
      if (statusSet.settings.autoKeepRecent !== 10 || statusSet.settings.importantKeepDays !== 45) throw new Error('data status settings missing P2 retention fields')

      // 回收站超期仅提示：造一个 40 天前删除的笔记
      const oldNote = (await J('POST', `/projects/${spid}/notes`, { title: '超期回收站笔记', content: '仅提示不自动删' })).note
      await J('DELETE', `/projects/${spid}/notes/${oldNote.id}`)
      const trashN = (await J('GET', '/trash')).notes.find(x => x.id === oldNote.id)
      const trashFile = `${pdir(spid)}/.trash/notes/${trashN.backupId}${trashN.backupId.endsWith('.json') ? '' : '.json'}`
      const trashJson = JSON.parse(fs.readFileSync(trashFile, 'utf8'))
      trashJson.deletedAt = new Date(Date.now() - 40 * 86400000).toISOString()
      fs.writeFileSync(trashFile, JSON.stringify(trashJson, null, 2))
      const stExpired = await J('GET', '/data/status')
      if (!(stExpired.trashExpiredCount >= 1)) throw new Error('trashExpiredCount should count old deleted items, got ' + stExpired.trashExpiredCount)
      if (!fs.existsSync(trashFile)) throw new Error('expired trash item must NOT be auto-deleted')

      // 健康检查：重新校验一个有效包确保 lastVerifyOk=true；未配置 Git 且本机备份正常时不应告警；关闭开关 → enabled:false ok:true
      await J('POST', '/backups/verify', { backupId: full.backupId })
      const healthOn = await J('GET', '/data/health')
      if (!healthOn.enabled || !healthOn.ok || healthOn.messages.some(m => m.includes('异盘') || m.includes('云盘'))) throw new Error('health should be ok and free of cloud-mirror warnings when local backups are healthy: ' + JSON.stringify(healthOn).slice(0, 300))
      await J('PATCH', '/data/settings', { healthReminder: false })
      const healthOff = await J('GET', '/data/health')
      if (healthOff.enabled !== false || healthOff.ok !== true || healthOff.messages.length !== 0) throw new Error('health should be disabled when healthReminder=false: ' + JSON.stringify(healthOff).slice(0, 200))
      await J('PATCH', '/data/settings', { healthReminder: true })
      // 本机自动备份失败 → 健康提醒出现（直接写入自动备份状态里的项目错误，等价于自动备份抛错记录）
      const autoStateFile = `${dataDir}/backups/auto/state.json`
      const autoStateRaw = fs.existsSync(autoStateFile) ? fs.readFileSync(autoStateFile, 'utf8') : '{}'
      const autoStateObj = JSON.parse(autoStateRaw)
      autoStateObj.projects = autoStateObj.projects || {}
      autoStateObj.projects[spid] = { ...(autoStateObj.projects[spid] || {}), error: 'disk full (test)' }
      fs.mkdirSync(`${dataDir}/backups/auto`, { recursive: true })
      fs.writeFileSync(autoStateFile, JSON.stringify(autoStateObj, null, 2))
      const localHealthFailed = await J('GET', '/data/health')
      fs.writeFileSync(autoStateFile, autoStateRaw)
      if (localHealthFailed.ok || !localHealthFailed.messages.some(m => m.includes('自动备份失败'))) throw new Error('health should report auto backup failure: ' + JSON.stringify(localHealthFailed).slice(0, 300))
      // 损坏包校验失败 → 记录 lastVerifyOk=false → 健康提醒出现校验失败
      const badHealthFile = `${dataDir}/backups/bad-health-${Date.now()}.wdbackup.zip`
      fs.writeFileSync(badHealthFile, Buffer.from('not-a-zip'))
      const vBad2 = await J('POST', '/backups/verify', { file: badHealthFile })
      if (vBad2.ok) throw new Error('bad health package should fail verify')
      const healthBad = await J('GET', '/data/health')
      if (healthBad.ok || !healthBad.messages.some(m => m.includes('最近一次备份校验失败'))) throw new Error('health should mention last verify failure: ' + JSON.stringify(healthBad.messages))
      await J('POST', '/backups/verify', { backupId: full.backupId })
      const healthFixed = await J('GET', '/data/health')
      if (healthFixed.messages.some(m => m.includes('最近一次备份校验失败'))) throw new Error('health verify failure warning should clear after successful verify')
      // 备份设置文件损坏：不静默当空——原文件隔离为 .corrupt-*，按默认值运行并在健康提醒告警，重新保存后清除
      const corruptBackupRaw = '{ "autoKeepRecent": 10, broken'
      fs.writeFileSync(sf, corruptBackupRaw)
      const healthCorruptBackup = await J('GET', '/data/health')
      if (!healthCorruptBackup.messages.some(m => m.includes('备份设置文件损坏'))) throw new Error('health should warn about corrupt backup settings: ' + JSON.stringify(healthCorruptBackup.messages))
      if (fs.existsSync(sf)) throw new Error('corrupt backup settings file should be moved away')
      const backupCorrupts = fs.readdirSync(path.join(dataDir, 'state')).filter(n => n.startsWith('backup-settings.json.corrupt-'))
      if (backupCorrupts.length !== 1) throw new Error('corrupt backup settings should be quarantined once, got ' + backupCorrupts.length)
      const backupCorruptPath = path.join(dataDir, 'state', backupCorrupts[0])
      if (fs.readFileSync(backupCorruptPath, 'utf8') !== corruptBackupRaw) throw new Error('quarantined backup settings should preserve original content')
      const stCorruptBackup = await J('GET', '/data/status')
      if (stCorruptBackup.settings.autoKeepRecent !== 24 || stCorruptBackup.settings.healthReminder !== true) throw new Error('corrupt backup settings should fall back to defaults: ' + JSON.stringify(stCorruptBackup.settings))
      await J('PATCH', '/data/settings', { autoKeepRecent: 24, healthReminder: true })
      const healthBackupCleared = await J('GET', '/data/health')
      if (healthBackupCleared.messages.some(m => m.includes('备份设置文件损坏'))) throw new Error('backup settings corrupt warning should clear after resave: ' + JSON.stringify(healthBackupCleared.messages))
      fs.rmSync(backupCorruptPath, { force: true })
      console.log('P2 retention settings / trash expired hint / backup health ok')
      fs.rmSync(sf, { force: true })
    }

    // ── Git / GitHub 私有仓库云备份（本地裸仓库模拟 remote + 假 gh） ──
    {
      const { execFileSync } = await import('node:child_process')
      const git = (args, cwd = dataDir, env = {}) => execFileSync('git', ['-C', cwd, '-c', 'core.quotePath=false', ...args], { encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env } }).trim()
      const remoteDir = '/tmp/wd-test-git-remote.git'
      fs.rmSync(remoteDir, { recursive: true, force: true })
      execFileSync('git', ['init', '--bare', remoteDir], { stdio: 'ignore' })
      const gsFile = path.join(dataDir, 'state', 'git-settings.json')
      fs.rmSync(gsFile, { force: true })
      fs.writeFileSync('/tmp/wd-test-gh-mode', 'private')

      // 1) 初始状态：gh 可用且已登录，尚未配置；数据状态带 git 字段
      const g0 = await J('GET', '/git/status')
      if (g0.configured || g0.enabled || !g0.gh || !g0.gh.available || !g0.gh.authenticated || g0.gh.login !== 'testuser') throw new Error('initial git status mismatch: ' + JSON.stringify(g0).slice(0, 300))
      const ds0 = await J('GET', '/data/status')
      if (!ds0.git || ds0.git.configured) throw new Error('data status should include git status')

      // 2) 配置已有远程仓库：本地建 .git、写 .gitignore、首次提交并推送；不把 backups / 回收站 / 历史纳入 Git
      const savedGit = await J('PUT', '/git/settings', { remoteUrl: remoteDir, branch: 'main', autoPush: true, includeFiles: true })
      if (!savedGit.settings || !savedGit.settings.configured || savedGit.settings.branch !== 'main') throw new Error('git settings not configured: ' + JSON.stringify(savedGit).slice(0, 300))
      if (!savedGit.sync || !savedGit.sync.ok || !savedGit.sync.committed || !savedGit.sync.pushed) throw new Error('initial git commit+push failed: ' + JSON.stringify(savedGit.sync))
      const firstRemote = git(['log', '--oneline', '-1'], remoteDir)
      if (!firstRemote.includes('配置 Git 备份并首次提交')) throw new Error('remote missing initial commit: ' + firstRemote)
      const gi = fs.readFileSync(`${dataDir}/.gitignore`, 'utf8')
      for (const pat of ['backups/', 'trash/', 'derived/', 'state/', '.migrating', '.restore-tmp-*', 'projects/.conflicts/', 'projects/*.replacing-*', '**/.trash/', '**/.history/', '**/.sync-backups/', '**/exports/']) if (!gi.includes(pat)) throw new Error('.gitignore missing ' + pat)
      fs.mkdirSync(path.join(dataDir, 'state'), { recursive: true })
      fs.writeFileSync(path.join(dataDir, 'state', 'local-only.json'), '{"secret":true}')
      await J('POST', '/git/sync', {})
      const tracked0 = git(['ls-files']).split('\n')
      if (!tracked0.some(f => f.endsWith('/project.json')) || !tracked0.some(f => f.endsWith('/notes.json')) || !tracked0.some(f => f.endsWith('/outline.json'))) throw new Error('core data not tracked: ' + tracked0.slice(0, 10).join(','))
      if (tracked0.some(f => f.startsWith('backups/') || f.startsWith('trash/') || f.startsWith('state/') || f.includes('/.trash/') || f.includes('/.history/') || f.includes('/.sync-backups/'))) throw new Error('runtime data should be ignored: ' + tracked0.filter(f => /backups|trash|state|history|sync-backups/.test(f)).join(','))
      // 项目 exports/（导出后自动打开的副本）不进入 Git
      const expRel = `projects/${path.basename(pdir(spid))}/exports/ignored.md`
      fs.mkdirSync(`${pdir(spid)}/exports`, { recursive: true })
      fs.writeFileSync(`${dataDir}/${expRel}`, '自动打开的导出副本')
      const syncExp = await J('POST', '/git/sync', {})
      if (!syncExp.ok || syncExp.committed) throw new Error('exports-only change should not produce a git commit: ' + JSON.stringify(syncExp).slice(0, 200))
      if (git(['ls-files']).includes(expRel)) throw new Error('project exports/ should be ignored by git')
      fs.rmSync(`${pdir(spid)}/exports`, { recursive: true, force: true })
      console.log('Git config + initial commit/push + gitignore ok')

      // 3) 手动同步：写入后提交并推送
      await J('POST', `/projects/${spid}/notes`, { title: 'Git 同步笔记', content: '手动同步内容' })
      const sync1 = await J('POST', '/git/sync', {})
      if (!sync1.ok || !sync1.committed || !sync1.pushed) throw new Error('manual sync failed: ' + JSON.stringify(sync1).slice(0, 400))
      const remoteNotes = git(['show', `HEAD:${expRel.replace('exports/ignored.md','notes.json')}`], remoteDir)
      if (!remoteNotes.includes('Git 同步笔记')) throw new Error('remote notes.json missing new note')
      console.log('Git manual sync commit+push ok', sync1.commit)

      // 4) 版本提交默认 commit + push：项目「版本提交」立即同步到 GitHub remote
      const oGit = (await J('GET', `/projects/${spid}/outline`)).chapters
      oGit[0].draft = 'Git 版本提交草稿内容'
      await J('PUT', `/projects/${spid}/outline`, { chapters: oGit })
      const verRes = await J('POST', `/projects/${spid}/versions`, { label: 'Git版本测试', reason: 'commit' })
      if (!verRes.version || !verRes.git || !verRes.git.ok || !verRes.git.pushed) throw new Error('version commit should auto commit+push: ' + JSON.stringify(verRes.git))
      const remoteAfterVer = git(['log', '--format=%s', '-3'], remoteDir)
      if (!remoteAfterVer.includes('版本提交：Git版本测试')) throw new Error('remote missing version commit message: ' + remoteAfterVer)
      // 非 commit 快照（before-revise 等）不触发额外 Git 推送（走自动滚动提交）
      const snapRes = await J('POST', `/projects/${spid}/versions`, { label: '内部快照', reason: 'before-revise' })
      if (snapRes.git) throw new Error('non-commit internal snapshot should not trigger git sync')
      console.log('Git version commit auto push ok')

      // 5) 关闭自动推送后：只做本地 commit，不推远程；重新打开后再推
      const remoteBeforeOff = git(['rev-parse', 'HEAD'], remoteDir)
      await J('PUT', '/git/settings', { remoteUrl: remoteDir, autoPush: false, includeFiles: true })
      await J('POST', `/projects/${spid}/notes`, { title: '关闭推送后的笔记', content: '仅本地 commit' })
      const syncOff = await J('POST', '/git/sync', {})
      if (!syncOff.ok || !syncOff.committed || syncOff.pushed) throw new Error('autoPush=false should commit locally without pushing: ' + JSON.stringify(syncOff).slice(0, 300))
      if (git(['rev-parse', 'HEAD'], remoteDir) !== remoteBeforeOff) throw new Error('remote should not change when autoPush=false')
      await J('PUT', '/git/settings', { autoPush: true })
      const syncOn = await J('POST', '/git/sync', {})
      if (!syncOn.ok || !syncOn.pushed) throw new Error('re-enabling autoPush + sync should push pending commit: ' + JSON.stringify(syncOn).slice(0, 300))
      if (git(['rev-parse', 'HEAD'], remoteDir) === remoteBeforeOff) throw new Error('remote should advance after re-enabling push')
      console.log('Git autoPush off/on ok')

      // 5b) 推送失败自动重试：远程临时拒绝（hook 退出 1）→ 记录异常并安排自动重试 → 恢复后无需任何用户操作自动推送成功
      const hookFile = path.join(remoteDir, 'hooks', 'pre-receive')
      fs.writeFileSync(hookFile, '#!/bin/sh\necho "temporary hook failure" >&2\nexit 1\n', { mode: 0o755 })
      process.env.WRITING_DESK_GIT_RETRY_MS = '250'
      await J('POST', `/projects/${spid}/notes`, { title: '重试推送笔记', content: '第一次推送被拒，随后自动重试成功' })
      const retryFail = await J('POST', '/git/sync', {})
      if (retryFail.ok || !retryFail.pushError) throw new Error('hook rejection should fail push: ' + JSON.stringify(retryFail).slice(0, 300))
      if (retryFail.pushError.includes('不会强制覆盖')) throw new Error('hook rejection should not be misreported as non-fast-forward: ' + retryFail.pushError)
      if (!retryFail.retryScheduled || !retryFail.nextRetryAt || !retryFail.state || !retryFail.state.nextRetryAt || retryFail.state.retryCount < 1) throw new Error('temporary push failure should schedule auto retry: ' + JSON.stringify(retryFail).slice(0, 400))
      const stFail = await J('GET', '/git/status')
      if (!stFail.state.lastError || stFail.state.lastPushOk !== false || !stFail.state.nextRetryAt) throw new Error('status should expose retry schedule after push failure: ' + JSON.stringify(stFail.state))
      fs.rmSync(hookFile, { force: true })
      let retryOk = null
      for (let i = 0; i < 50; i++) {
        await new Promise(r => setTimeout(r, 100))
        const gs = await J('GET', '/git/status')
        if (gs.state && gs.state.lastPushOk === true && !gs.state.lastError && !gs.state.nextRetryAt) { retryOk = gs; break }
      }
      delete process.env.WRITING_DESK_GIT_RETRY_MS
      if (!retryOk) throw new Error('push should auto-retry and recover without user action: ' + JSON.stringify((await J('GET', '/git/status')).state))
      const remoteRetry = git(['show', `HEAD:projects/${path.basename(pdir(spid))}/notes.json`], remoteDir)
      if (!remoteRetry.includes('重试推送笔记')) throw new Error('auto retry should push local commit to remote')
      if (!(retryOk.log || []).some(l => l.kind === 'retry')) throw new Error('git log should record retry schedule: ' + JSON.stringify(retryOk.log))
      if (retryOk.state.retryCount !== 0) throw new Error('retry count should reset after success: ' + retryOk.state.retryCount)
      console.log('Git push failure auto retry (backoff) ok')

      // 6) 单文件 >45MB 自动跳过并提示，不进入 Git / 不推送
      const bigRel = `projects/${path.basename(pdir(spid))}/files/oversize-test.bin`
      const bigAbs = `${dataDir}/${bigRel}`
      fs.mkdirSync(`${pdir(spid)}/files`, { recursive: true })
      fs.writeFileSync(bigAbs, Buffer.alloc(46 * 1024 * 1024, 1))
      const syncBig = await J('POST', '/git/sync', {})
      if (!syncBig.ok || !Array.isArray(syncBig.largeSkipped) || !syncBig.largeSkipped.includes(bigRel)) throw new Error('oversize file should be skipped: ' + JSON.stringify(syncBig.largeSkipped))
      if (!syncBig.warning || !syncBig.warning.includes('45MB')) throw new Error('oversize skip should return warning, got ' + syncBig.warning)
      if (git(['ls-files']).includes(bigRel)) throw new Error('oversize file must not be tracked')
      let remoteHasBig = false
      try { git(['cat-file', '-e', `HEAD:${bigRel}`], remoteDir) ; remoteHasBig = true } catch { /* expected missing */ }
      if (remoteHasBig) throw new Error('oversize file must not be pushed')
      fs.rmSync(bigAbs, { force: true })
      console.log('Git oversize file skip + warning ok')

      // 7) GitHub 私有仓库规则：创建必须带 --private；公开仓库与带凭据地址都拒绝
      const badCred = await fetch(`${base}/git/settings`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ remoteUrl: 'https://user:secret@github.com/testuser/demo.git' }) })
      const badCredJson = await badCred.json().catch(() => ({}))
      if (badCred.status !== 400 || badCredJson.code !== 'GIT_REMOTE_CREDENTIALS') throw new Error('credential URL should be rejected: ' + badCred.status + ' ' + JSON.stringify(badCredJson))
      const beforePublic = fs.readFileSync(gsFile, 'utf8')
      fs.writeFileSync('/tmp/wd-test-gh-mode', 'public')
      const pubRes = await fetch(`${base}/git/settings`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ remoteUrl: 'https://github.com/testuser/public-demo.git' }) })
      const pubJson = await pubRes.json().catch(() => ({}))
      if (pubRes.status !== 400 || pubJson.code !== 'GIT_REPO_NOT_PRIVATE') throw new Error('public repo should be rejected: ' + pubRes.status + ' ' + JSON.stringify(pubJson))
      if (fs.readFileSync(gsFile, 'utf8') !== beforePublic) throw new Error('rejected public repo must not overwrite saved git settings')
      const normShorthand = normalizeGitRemote('testuser/demo.git')
      if (normShorthand.url !== 'https://github.com/testuser/demo.git' || !normShorthand.github || normShorthand.github.slug !== 'testuser/demo') throw new Error('owner/repo.git shorthand should normalize without doubling .git: ' + JSON.stringify(normShorthand))
      const normFull = normalizeGitRemote('https://github.com/testuser/demo')
      if (normFull.url !== 'https://github.com/testuser/demo.git' || normFull.github.slug !== 'testuser/demo') throw new Error('GitHub https URL without .git should normalize: ' + JSON.stringify(normFull))
      // 创建私有仓库：fake gh 记录调用参数；本地 remote 目录避免真实联网
      fs.writeFileSync('/tmp/wd-test-gh-mode', 'auto-create')
      const createdRepo = await J('POST', '/git/repo', { name: 'new-private-repo' })
      if (!createdRepo.ok || !createdRepo.private || createdRepo.repo !== 'testuser/new-private-repo') throw new Error('createPrivateRepo mismatch: ' + JSON.stringify(createdRepo).slice(0, 300))
      const ghCalls = fs.readFileSync('/tmp/wd-test-gh-calls.log', 'utf8')
      if (!ghCalls.includes('repo create testuser/new-private-repo --private')) throw new Error('gh repo create must use --private: ' + ghCalls)
      if (!createdRepo.sync || !createdRepo.sync.ok || !createdRepo.sync.pushed) throw new Error('created private repo should push initial commit: ' + JSON.stringify(createdRepo.sync).slice(0, 300))
      if (createdRepo.settings.remoteUrl !== 'https://github.com/testuser/new-private-repo.git') throw new Error('created repo should use https URL in settings: ' + createdRepo.settings.remoteUrl)
      console.log('GitHub private-only repo create/verify ok')

      // 8) 远程有新提交（另一台设备）：推送被拒绝、不 force push、不丢本地版本；健康提醒出现
      fs.writeFileSync('/tmp/wd-test-gh-mode', 'private')
      // 把远程切回本地裸仓库（避免真实 GitHub 地址不可达），保留本地历史
      await J('PUT', '/git/settings', { remoteUrl: remoteDir, autoPush: true })
      const otherDir = '/tmp/wd-test-git-other'
      fs.rmSync(otherDir, { recursive: true, force: true })
      execFileSync('git', ['clone', remoteDir, otherDir], { stdio: 'ignore' })
      fs.writeFileSync(`${otherDir}/other-device.txt`, 'from other device')
      git(['add', '-A'], otherDir)
      git(['-c', 'user.name=Other', '-c', 'user.email=other@example.com', 'commit', '-m', '另一台设备的提交'], otherDir)
      git(['push', 'origin', 'HEAD:refs/heads/main'], otherDir)
      const remoteOther = git(['rev-parse', 'HEAD'], remoteDir)
      await J('POST', `/projects/${spid}/notes`, { title: '远程领先时的笔记', content: '本地版本必须保留' })
      const oLast = (await J('GET', `/projects/${spid}/outline`)).chapters
      oLast[0].draft = '远程领先时的版本提交'
      await J('PUT', `/projects/${spid}/outline`, { chapters: oLast })
      const conflict = await J('POST', `/projects/${spid}/versions`, { label: '远程冲突版本', reason: 'commit' })
      if (!conflict.version) throw new Error('version creation must succeed even when git push fails')
      if (!conflict.git || conflict.git.ok || !conflict.git.pushError || !conflict.git.pushError.includes('不会强制覆盖')) throw new Error('non-fast-forward should return pushError without force: ' + JSON.stringify(conflict.git))
      if (conflict.git.retryScheduled || (conflict.git.state && conflict.git.state.nextRetryAt)) throw new Error('non-fast-forward conflict must not auto-retry blindly: ' + JSON.stringify(conflict.git.state))
      if (git(['rev-parse', 'HEAD'], remoteDir) !== remoteOther) throw new Error('remote must not be overwritten on non-fast-forward')
      const localHead = git(['rev-parse', 'HEAD'])
      if (localHead === remoteOther) throw new Error('local commit should exist despite push failure')
      let remoteHasLocal = false
      try { git(['cat-file', '-e', `${localHead}^{commit}`], remoteDir) ; remoteHasLocal = true } catch { /* expected absent */ }
      if (remoteHasLocal) throw new Error('remote must not contain local unpushed commit')
      const healthGitBad = await J('GET', '/data/health')
      if (healthGitBad.ok || !healthGitBad.messages.some(m => m.includes('GitHub 备份') && m.includes('不会强制覆盖'))) throw new Error('health should surface GitHub push failure: ' + JSON.stringify(healthGitBad).slice(0, 300))
      console.log('Git non-fast-forward stops without force push + version still saved ok')

      // 9) Git 设置文件损坏：原文件隔离为 .corrupt-*，健康提醒告警且按默认（未配置）运行；重新保存后清除
      const corruptGitRaw = '{ "remoteUrl": broken'
      fs.writeFileSync(gsFile, corruptGitRaw)
      const healthCorruptGit = await J('GET', '/data/health')
      if (!healthCorruptGit.messages.some(m => m.includes('Git 设置文件损坏'))) throw new Error('health should warn about corrupt git settings: ' + JSON.stringify(healthCorruptGit.messages))
      if (fs.existsSync(gsFile)) throw new Error('corrupt git settings file should be moved away')
      const gitCorrupts = fs.readdirSync(path.join(dataDir, 'state')).filter(n => n.startsWith('git-settings.json.corrupt-'))
      if (gitCorrupts.length !== 1) throw new Error('corrupt git settings should be quarantined once, got ' + gitCorrupts.length)
      if (fs.readFileSync(path.join(dataDir, 'state', gitCorrupts[0]), 'utf8') !== corruptGitRaw) throw new Error('quarantined git settings should preserve original content')
      const gitStatusAfterCorrupt = await J('GET', '/git/status')
      if (gitStatusAfterCorrupt.enabled || gitStatusAfterCorrupt.configured) throw new Error('corrupt git settings should fall back to unconfigured defaults')
      await J('PUT', '/git/settings', { remoteUrl: remoteDir, autoPush: false, includeFiles: true })
      const healthClearedGit = await J('GET', '/data/health')
      if (healthClearedGit.messages.some(m => m.includes('Git 设置文件损坏'))) throw new Error('git settings corrupt warning should clear after resave: ' + JSON.stringify(healthClearedGit.messages))
      for (const n of gitCorrupts) fs.rmSync(path.join(dataDir, 'state', n), { force: true })
      console.log('Git corrupt settings quarantined + health warning ok')

      fs.rmSync(otherDir, { recursive: true, force: true })
      fs.rmSync(remoteDir, { recursive: true, force: true })
      fs.rmSync('/tmp/wd-test-github-remotes', { recursive: true, force: true })
      fs.rmSync(gsFile, { force: true })
      fs.rmSync('/tmp/wd-test-gh-created', { force: true })
      fs.writeFileSync('/tmp/wd-test-gh-mode', 'private')
    }

    // 清理恢复出的副本与测试项目
    await J('DELETE', `/projects/${copyId}`)
    await J('DELETE', `/projects/${copyId}`, { confirmName: copyRes.name }).catch(() => null)
  }

  await J('DELETE', `/projects/${spid}`, { confirmName: '安全测试项目' })
  await J('DELETE', '/trash')
}
// —— Zotero 笔记导入：截断检测 + 预算截断自愈 + 保留手动修改（确定性单测，使用假 zotero，不依赖本机 Zotero） ——
const { importZoteroNotes, collectAnnotationDrafts, looksTruncated, looksCut, fetchAnnotationById, refetchAnnotation } = await import('../src/zotero-sync.js')
const { zoteroHtmlToText, tidyExtractedText } = await import('../src/zotero-html.js')
// Zotero 笔记 HTML → 文本 / 轻 Markdown（只保留文字与结构）
const sampleHtml = '<div data-citation-items="%5B%7B%22uris%22%3A%5B%22http%3A%2F%2Fzotero.org%2Fitems%2FQV6FTW4B%22%5D%7D%5D" data-schema-version="9"><h1>闵福德：不在乎学术成就</h1>\n<p></p>\n<blockquote>\n<p><span class="highlight" data-annotation="%7B%22pageLabel%22%3A%223%22%7D">“我不在乎<strong>学术成就</strong>。”</span></p>\n<p><span style="color: #B0B0B0">📍 引自：</span><span class="citation" data-citation="%7B%7D">(<span class="citation-item">朱振武 和 闵福德, 2017, p. 3</span>)</span></p>\n</blockquote>\n<p>这段话突出了两个特质：</p>\n<ul><li>其一</li><li>其二</li></ul>\n<p><img alt="" data-attachment-key="YN6TUMI4" data-annotation="%7B%22pageLabel%22%3A%224%22%7D" width="401"><br><span class="citation">(<span class="citation-item">朱振武 和 闵福德, 2017, p. 4</span>)</span></p>\n<p>Referred in <a href="zotero://note/u/UGGPGZWW/?ignore=1&amp;line=47" rel="noopener noreferrer nofollow">第三章 闵福德的多元观念</a> &amp; <a href="https://example.com/a">来源</a></p>\n</div>'
const converted = zoteroHtmlToText(sampleHtml)
for (const piece of [
  '# 闵福德：不在乎学术成就',
  '> “我不在乎**学术成就**。”',
  '> 📍 引自：(朱振武 和 闵福德, 2017, p. 3)',
  '这段话突出了两个特质：',
  '- 其一\n- 其二',
  '[图片批注 · p.4]\n(朱振武 和 闵福德, 2017, p. 4)',
  'Referred in 第三章 闵福德的多元观念 & [来源](https://example.com/a)',
]) {
  if (!converted.includes(piece)) throw new Error('zotero html conversion missing: ' + piece + '\n---\n' + converted)
}
if (/<[a-zA-Z/!]|data-citation|zotero:\/\//.test(converted)) throw new Error('zotero html conversion left markup behind')
// 标题里的 <strong> 不能把后面一段吞进标题行（清理粗体空格时误用 \s 会吃掉换行）
const headingHtml = zoteroHtmlToText('<h3>1. <strong>标题</strong></h3><p>正文段落</p>')
if (headingHtml !== '### 1. **标题**\n\n正文段落') throw new Error('bold heading must not swallow the next paragraph: ' + JSON.stringify(headingHtml))
if (zoteroHtmlToText('普通文本高亮') !== '普通文本高亮') throw new Error('plain text must pass through unchanged')
if (zoteroHtmlToText('') !== '') throw new Error('empty content must pass through unchanged')
// 笔记摘要纯文本：HTML 去标签 + 解码实体 + 去轻 Markdown 记号
const { notePreviewText } = await import('../src/util.js')
const pvHtml = notePreviewText('<p>A &amp; B</p>\n<h3>C</h3><p>D &lt;E&gt;</p>')
if (/<\/?(p|h[1-6]|strong|div|span)\b/i.test(pvHtml) || pvHtml.includes('&amp;') || !pvHtml.includes('A & B') || !pvHtml.includes('D <E>')) throw new Error('notePreviewText html: ' + JSON.stringify(pvHtml))
const pvMd = notePreviewText('### 标题\n- 项 **粗** 与 [链接](https://example.com/x)')
if (pvMd !== '标题 项 粗 与 链接') throw new Error('notePreviewText markdown: ' + JSON.stringify(pvMd))
// PDF 文本层规整：汉字之间的空格去掉，拉丁词内的空格保留，私用区字符换成 □，引文片段不动
const tidyCases = [
  ['教 授 获 涵 籠 译奖', '教授获涵籠译奖'],
  ['甲   乙\t丙', '甲乙丙'],
  ['译奖 ， ， 【 ＥＢ ／〇 Ｌ】 ．', '译奖，，【ＥＢ／〇Ｌ】．'],
  ['ｋｉｎ ｄ 的 位 置', 'ｋｉｎｄ的位置'],
  ['kind 的 位置', 'kind 的位置'],
  ['The quick brown fox', 'The quick brown fox'],
  ['优秀的\ue5d2\ue5cf 做 出 决定', '优秀的□□做出决定'],
  ['他那时坐\ue5ce够 对人们有 所裨益', '他那时坐□够对人们有所裨益'],
  ['(朱振武 和 闵福德, 2017, p. 5)', '(朱振武 和 闵福德, 2017, p. 5)'],
  ['> 📍 引自：(朱振武 和 闵福德, 2017, p. 3)', '> 📍 引自：(朱振武 和 闵福德, 2017, p. 3)'],
  ['第一行\n第 二 行', '第一行\n第二行'],
  ['对我说 ： “ 约 翰 ， 我 认 为', '对我说：“约翰，我认为'],
  ['甲 —— 乙 …… 丙', '甲——乙……丙'],
  ['', ''],
]
for (const [input, expected] of tidyCases) {
  const got = tidyExtractedText(input)
  if (got !== expected) throw new Error(`tidyExtractedText(${JSON.stringify(input)}) = ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`)
}
// quotedOnly：笔记正文只规整引用块里的高亮，标题、自己的文字和 "Referred in …" 回链行不动
const quotedOnlyCases = [
  ['# 第三章 闵福德的多元观念\n> 教 授 获 涵\nReferred in 第三章 闵福德的多元观念', '# 第三章 闵福德的多元观念\n> 教授获涵\nReferred in 第三章 闵福德的多元观念'],
  ['批注文字：甲 乙', '批注文字：甲 乙'],
  ['> 📍 引自：(朱振武 和 闵福德, 2017, p. 3)', '> 📍 引自：(朱振武 和 闵福德, 2017, p. 3)'],
  ['> 教 授 获 \ue5d2 涵', '> 教授获□涵'],
]
for (const [input, expected] of quotedOnlyCases) {
  const got = tidyExtractedText(input, { quotedOnly: true })
  if (got !== expected) throw new Error(`tidyExtractedText(${JSON.stringify(input)}, quotedOnly) = ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`)
}
const { createStore } = await import('../src/store.js')
if (!looksTruncated('<div data-citation-items="%5B%7B%22uris%22')) throw new Error('truncated fragment not detected')
if (looksTruncated('<p>完整的笔记内容</p>')) throw new Error('complete html flagged as truncated')
if (looksTruncated('普通文本笔记')) throw new Error('plain text flagged as truncated')
if (!looksCut('被预算截断的高亮...')) throw new Error('budget-cut plain text not detected')
if (looksCut('一句以省略号结尾的正常批注……')) throw new Error('normal ellipsis flagged as cut')
const unitDir = '/tmp/wd-test-data-unit'
fs.rmSync(unitDir, { recursive: true, force: true })
const unitStore = createStore(unitDir)
fs.mkdirSync(path.join(unitDir, 'projects', 'p_unit_zotero'), { recursive: true })
fs.writeFileSync(path.join(unitDir, 'projects', 'p_unit_zotero', 'project.json'), JSON.stringify({ id: 'p_unit_zotero', name: '单测项目' }))
unitStore.registerProjectFolder('p_unit_zotero', 'p_unit_zotero')
const unitProject = { id: 'p_unit_zotero', zotero: { libraryID: 1 } }
const fakeZotero = {
  calls: [],
  async getAnnotations(itemKey, opts) {
    this.calls.push({ fn: 'getAnnotations', itemKey, opts })
    return [
      { id: 'ANN_OK', type: 'highlight', text: '高亮文字', content: '高亮文字', page: 3 },
      { id: 'ANN_CUT', type: 'note', content: '<div data-citation-items="%5B%7B%22uris%22', page: 5 },
      { id: 'ANN_CUT2', type: 'note', content: '<div data-citation-items="%5B%7B%22uris%22', page: 6 },
      { id: 'ANN_SHORT', type: 'highlight', content: '被预算截断的高亮...', page: 7 },
      { id: 'ANN_PDF', type: 'highlight', content: '教 授 获 涵 籠 译奖 ， ，\ue5d2\ue5cf 的东 西而 已 。\n(朱振武 和 闵福德, 2017, p. 6)', page: 6 },
      { id: 'ANN_NOTE', type: 'note', content: '<div><h1>第三章 闵福德的多元观念</h1><blockquote><p><span class="highlight">教 授 获 涵 籠 译奖</span></p></blockquote><p>Referred in <a href="zotero://note/u/UGGPGZWW/">第三章 闵福德的多元观念</a></p></div>', page: 8 },
    ]
  },
  async getAnnotation(id, opts) {
    this.calls.push({ fn: 'getAnnotation', id, opts })
    if (id === 'ANN_CUT') return { id, type: 'note', content: '<div data-citation-items="x"><p>完整内容</p></div>' }
    if (id === 'ANN_SHORT') return { id, type: 'highlight', content: '被预算截断的高亮完整内容' }
    return null
  },
}
unitStore.saveRefs('p_unit_zotero', [{ key: 'ITEM1', title: '测试条目' }])
const imp1 = await importZoteroNotes(unitStore, fakeZotero, unitProject, {})
if (imp1.added !== 3) throw new Error('unit import added ' + imp1.added + ' (only zotero-note candidates)')
const allDrafts = (await collectAnnotationDrafts(fakeZotero, unitProject, [{ key: 'ITEM1', title: '测试条目' }])).drafts
const pdfNote = allDrafts.find(d => d.source.annotationId === 'ANN_PDF')
if (!pdfNote || pdfNote.content !== '教授获涵籠译奖，，□□的东西而已。\n(朱振武 和 闵福德, 2017, p. 6)') {
  throw new Error('pdf text layer was not tidied on collect, got ' + JSON.stringify(pdfNote && pdfNote.content))
}
const noteItem = imp1.notes.find(n => n.source.annotationId === 'ANN_NOTE')
if (!noteItem) throw new Error('note annotation missing')
if (!noteItem.content.includes('# 第三章 闵福德的多元观念')) throw new Error('note heading must stay untouched, got ' + JSON.stringify(noteItem.content))
if (!noteItem.content.includes('> 教授获涵籠译奖')) throw new Error('quoted highlight inside a note was not tidied, got ' + JSON.stringify(noteItem.content))
if (!noteItem.content.includes('Referred in 第三章 闵福德的多元观念')) throw new Error('backlink line must stay untouched, got ' + JSON.stringify(noteItem.content))
const healed = imp1.notes.find(n => n.source.annotationId === 'ANN_CUT')
if (!healed || healed.truncated !== false || !healed.content.includes('完整内容')) throw new Error('cut note was not repaired by single re-fetch')
if (healed.content !== '完整内容') throw new Error('repaired note should be stored as converted text, got ' + JSON.stringify(healed.content))
const stillCut = imp1.notes.find(n => n.source.annotationId === 'ANN_CUT2')
if (!stillCut || stillCut.truncated !== true) throw new Error('unrepairable note should stay flagged')
if (!String(stillCut.content).startsWith('<div')) throw new Error('truncated fragment must stay raw for the repair flow')
const healedText = allDrafts.find(d => d.source.annotationId === 'ANN_SHORT')
if (!healedText || healedText.content !== '被预算截断的高亮完整内容') throw new Error('budget-cut highlight was not repaired')
const listCalls = fakeZotero.calls.filter(c => c.fn === 'getAnnotations')
if (!listCalls.length || !listCalls.every(c => c.opts && c.opts.maxTokens > 0)) throw new Error('getAnnotations must pass an explicit token budget')
// 单条拉取拿不到 PDF 高亮（真实 MCP 返回空）时，回退到条目级列表
const fallbackZotero = {
  async getAnnotation() { return null },
  async getAnnotations(itemKey, opts) {
    if (!opts || !opts.maxTokens) throw new Error('fallback must pass a token budget')
    return [{ id: 'ANN_ITEMONLY', type: 'highlight', content: '只在条目级返回的完整高亮' }]
  },
}
const hit = await fetchAnnotationById(fallbackZotero, { id: 'ANN_ITEMONLY', itemKey: 'ITEM1', libraryID: 1 })
if (!hit || hit.content !== '只在条目级返回的完整高亮') throw new Error('item-level fallback failed')
const longer = await refetchAnnotation(fallbackZotero, { content: '条目级高亮...', source: { annotationId: 'ANN_ITEMONLY', itemKey: 'ITEM1' } }, 1)
if (longer !== '只在条目级返回的完整高亮') throw new Error('refetchAnnotation fallback failed')
const notLonger = await refetchAnnotation(fallbackZotero, { content: '这是一段已经完整并且明显更长的笔记内容，不需要再替换', source: { annotationId: 'ANN_ITEMONLY', itemKey: 'ITEM1' } }, 1)
if (notLonger !== null) throw new Error('refetchAnnotation must not replace with shorter content')
const okNote = imp1.notes.find(n => n.source.annotationId === 'ANN_NOTE')
okNote.edited = true
okNote.content = '我改过的内容'
unitStore.saveNotes('p_unit_zotero', imp1.notes)
const imp2 = await importZoteroNotes(unitStore, fakeZotero, unitProject, {})
if (imp2.skipped !== 1) throw new Error('edited note should be skipped, got ' + imp2.skipped)
if (imp2.notes.find(n => n.source.annotationId === 'ANN_NOTE').content !== '我改过的内容') throw new Error('edited note was overwritten')
// 第 4 期：导入进度与取消（isAborted 后停止抓取，已抓到的照常入库）
unitStore.saveRefs('p_unit_zotero', [{ key: 'ITEM1', title: '条目一' }, { key: 'ITEM2', title: '条目二' }, { key: 'ITEM3', title: '条目三' }])
const cancelZotero = {
  calls: 0,
  async getAnnotations() {
    this.calls++
    return [{ id: 'ANN_CANCEL_' + this.calls, type: 'note', content: '<p>取消前抓到的内容 ' + this.calls + '</p>' }]
  },
}
let progressCalls = 0
const impCancel = await importZoteroNotes(unitStore, cancelZotero, unitProject, { itemKeys: ['ITEM1', 'ITEM2', 'ITEM3'] }, {
  onProgress: () => { progressCalls++ },
  isAborted: () => progressCalls >= 1,
})
if (!impCancel.cancelled) throw new Error('aborted import should report cancelled')
if (cancelZotero.calls !== 1) throw new Error('aborted import should stop before the second item, calls = ' + cancelZotero.calls)
if (impCancel.added !== 1) throw new Error('aborted import should keep what was fetched, added = ' + impCancel.added)
console.log('import cancel ok, calls', cancelZotero.calls, 'added', impCancel.added)
// 第 4 期：导出范围选择（纯函数）
const { selectChapters, numberingOf, clampOutlineDepth, levelName, nodeTitle, OUTLINE_MAX_DEPTH } = await import('../src/outline.js')
const selTree = [{ id: 'a', title: 'A', draft: 'x', children: [{ id: 'a1', title: 'A1', children: [{ id: 'a1x', title: 'A1x', children: [] }] }, { id: 'a2', title: 'A2', children: [] }] }, { id: 'b', title: 'B', children: [] }]
if (selectChapters(selTree, null) !== null || selectChapters(selTree, []) !== null || selectChapters(selTree, ['']) !== null) throw new Error('selectChapters should return null for an empty scope')
const selA = selectChapters(selTree, ['a'])
if (selA.length !== 1 || selA[0].children.length !== 2) throw new Error('selectChapters should keep the selected chapter with its children')
if (selA[0].children[0] === selTree[0].children[0]) throw new Error('selectChapters must not alias the original nodes')
const selB = selectChapters(selTree, ['a1', 'b'])
if (selB.map(n => n.id).join(',') !== 'a1,b') throw new Error('selectChapters should promote a selected descendant to the top level in document order: ' + selB.map(n => n.id).join(','))
if (selB[0].children.length !== 1 || selB[0].children[0].id !== 'a1x') throw new Error('promoted descendant should keep its own subtree')
if (selB[0] === selTree[0].children[0] || selB[0].children[0] === selTree[0].children[0].children[0]) throw new Error('promoted descendant must not alias the original nodes')
const selNone = selectChapters(selTree, ['nope'])
if (!Array.isArray(selNone) || selNone.length !== 0) throw new Error('selectChapters should return an empty array for unknown ids')
console.log('selectChapters unit ok')

// 三级大纲语义（纯函数，设计稿 §8.1）：编号派生、层级名、层级上限、拍平
{
  if (OUTLINE_MAX_DEPTH !== 3) throw new Error('OUTLINE_MAX_DEPTH should be 3')
  if ([0, 1, 2, 4].map(levelName).join(',') !== '章,节,小节,小节') throw new Error('levelName mismatch')
  if (nodeTitle({ title: '' }, 1) !== '未命名节') throw new Error('nodeTitle placeholder mismatch')
  const tree = [{ id: 'a', title: 'A', children: [{ id: 'a1', title: 'A1', children: [{ id: 'a1x', title: 'A1x', children: [{ id: 'deep', title: 'D', children: [] }] }] }] }, { id: 'b', title: 'B', children: [] }]
  const nums = numberingOf(tree)
  if (nums.get('a').number !== '1' || nums.get('a1').number !== '1.1' || nums.get('a1x').number !== '1.1.1' || nums.get('deep').number !== '1.1.1.1' || nums.get('b').number !== '2') throw new Error('numberingOf mismatch')
  const snapshot = JSON.stringify(tree)
  const clamped = clampOutlineDepth(tree)
  const flatIds = []
  const walk = (nodes, depth) => { for (const n of nodes) { flatIds.push(n.id + '@' + depth); walk(n.children || [], depth + 1) } }
  walk(clamped.nodes, 0)
  if (clamped.flattened !== 1 || flatIds.join(',') !== 'a@0,a1@1,a1x@2,deep@2,b@0') throw new Error('clampOutlineDepth mismatch: ' + flatIds.join(',') + ' / ' + clamped.flattened)
  if (JSON.stringify(tree) !== snapshot) throw new Error('clampOutlineDepth must not modify its input')
  console.log('outline depth unit ok')
}
fs.rmSync(unitDir, { recursive: true, force: true })
console.log('zotero import unit ok')

// —— P3：Zotero 改动重新同步（检查改动分组 + 按勾选更新；手动改过的保留、已找不到的不自动删） ——
{
  const { checkZoteroSync, applyZoteroSync } = await import('../src/zotero-sync.js')
  const syncDir = '/tmp/wd-test-data-sync'
  fs.rmSync(syncDir, { recursive: true, force: true })
  const syncStore = createStore(syncDir)
  const sp = 'p_unit_sync'
  const t0 = '2026-01-01T00:00:00.000Z'
  syncStore.createProject({ id: sp, name: '同步测试', createdAt: t0, updatedAt: t0 })
  syncStore.saveRefs(sp, [{ key: 'IT1', title: '条目一' }, { key: 'IT2', title: '条目二' }])
  const mk = (nid, ann, content, o = {}) => ({
    id: nid,
    title: `条目一 · p.${o.page ?? 3} · 笔记`,
    content,
    kind: 'zotero-note',
    tags: [],
    source: { kind: 'zotero-note', itemKey: o.itemKey || 'IT1', attachmentKey: '', annotationId: ann, annotationType: 'note', page: o.page ?? 3 },
    createdAt: t0, updatedAt: t0,
    ...(o.edited ? { edited: true } : {}),
  })
  syncStore.saveNotes(sp, [
    mk('n_same', 'A1', '保持不变的高亮'),
    mk('n_chg', 'A2', '旧的高亮内容'),
    mk('n_meta', 'A3', '换个颜色的高亮', { page: 3, color: '#ffd400' }),
    mk('n_edit', 'A4', '我手动改过的内容', { edited: true }),
    mk('n_gone', 'A9', 'Zotero 里已被删除的高亮'),
    mk('n_orphan', 'A1', '所属文献不在项目里的高亮', { itemKey: 'ITX' }),
    mk('n_failed', 'B1', '抓取失败文献下的高亮', { itemKey: 'IT2' }),
    { id: 'n_local', title: '本地笔记', content: '不参与同步', kind: 'local', tags: [], createdAt: t0, updatedAt: t0 },
  ])
  const syncZot = {
    async getAnnotations(itemKey) {
      if (itemKey === 'IT2') throw new Error('抓取失败')
      return [
        { id: 'A1', type: 'note', content: '<p>保持不变的高亮</p>', page: 3 },
        { id: 'A2', type: 'note', content: '<p>新的高亮内容</p>', page: 3 },
        { id: 'A3', type: 'note', content: '<p>换个颜色的高亮</p>', page: 5 },
        { id: 'A4', type: 'note', content: '<p>Zotero 里改过但我手动改过</p>', page: 3 },
      ]
    },
  }
  const proj = syncStore.getProject(sp)
  const chk = await checkZoteroSync(syncStore, syncZot, proj)
  if (chk.checked !== 5 || chk.unchanged !== 1 || chk.orphaned !== 1 || chk.failed !== 1 || chk.errors.length !== 1) {
    throw new Error('同步检查计数不符：' + JSON.stringify({ checked: chk.checked, unchanged: chk.unchanged, orphaned: chk.orphaned, failed: chk.failed }))
  }
  if (chk.changed.length !== 2) throw new Error('应有 2 条可直接更新：' + JSON.stringify(chk.changed.map(r => [r.noteId, r.changes])))
  const rowChg = chk.changed.find(r => r.noteId === 'n_chg')
  const rowMeta = chk.changed.find(r => r.noteId === 'n_meta')
  if (!rowChg || JSON.stringify(rowChg.changes) !== JSON.stringify(['content']) || rowChg.from.content !== '旧的高亮内容' || rowChg.to.content !== '新的高亮内容') throw new Error('内容改动行不符：' + JSON.stringify(rowChg))
  if (!rowMeta || JSON.stringify(rowMeta.changes) !== JSON.stringify(['title', 'page']) || rowMeta.to.page !== 5 || rowMeta.to.title !== '条目一 · p.5 · 笔记') throw new Error('标题+页码改动行不符：' + JSON.stringify(rowMeta))
  if (chk.edited.length !== 1 || chk.edited[0].noteId !== 'n_edit' || chk.edited[0].changes[0] !== 'content') throw new Error('手动改过的应单列：' + JSON.stringify(chk.edited))
  if (chk.deleted.length !== 1 || chk.deleted[0].noteId !== 'n_gone') throw new Error('Zotero 里已找不到的应单列（抓取失败的文献不能算进去）：' + JSON.stringify(chk.deleted))
  // 应用：只更新勾选的、没手动改过的
  const ap1 = await applyZoteroSync(syncStore, syncZot, proj, { noteIds: ['n_chg', 'n_edit', 'n_gone', 'n_local', 'n_orphan'] })
  if (ap1.updated !== 1 || ap1.skipped !== 3) throw new Error('应用计数不符：' + JSON.stringify(ap1))
  let aft = syncStore.getNotes(sp)
  const byId = id => aft.find(n => n.id === id)
  if (byId('n_chg').content !== '新的高亮内容' || byId('n_chg').updatedAt === t0) throw new Error('勾选的内容改动应更新')
  if (byId('n_edit').content !== '我手动改过的内容' || !byId('n_edit').edited) throw new Error('手动改过的不能被覆盖')
  if (!byId('n_gone')) throw new Error('Zotero 里已找不到的笔记不能被自动删')
  if (byId('n_meta').source.page !== 3 || byId('n_meta').title !== '条目一 · p.3 · 笔记') throw new Error('没勾选的笔记不能被改')
  const ap2 = await applyZoteroSync(syncStore, syncZot, proj, { noteIds: ['n_meta'] })
  if (ap2.updated !== 1) throw new Error('标题/颜色/页码改动应更新：' + JSON.stringify(ap2))
  aft = syncStore.getNotes(sp)
  const meta2 = aft.find(n => n.id === 'n_meta')
  if (meta2.source.page !== 5 || meta2.title !== '条目一 · p.5 · 笔记') throw new Error('来源元数据未更新：' + JSON.stringify(meta2).slice(0, 200))
  const ap3 = await applyZoteroSync(syncStore, syncZot, proj, { noteIds: ['n_meta'] })
  if (ap3.updated !== 0 || ap3.skipped !== 1) throw new Error('已一致的笔记再同步应 skipped：' + JSON.stringify(ap3))
  fs.rmSync(syncDir, { recursive: true, force: true })
  console.log('zotero sync unit ok')
}

// —— 方案 P0：Zotero 数据交换安全底线（文献比较合并留痕 / 笔记基线派生 / 标签镜像 / 转独立 / 引用表冻结） ——
{
  const { syncRefs, checkZoteroSync, applyZoteroSync, rebaseNoteToLocal, detachZoteroNote, noteBaseHash } = await import('../src/zotero-sync.js')
  const { collectIssues } = await import('../src/citations.js')
  const { createSnapshot } = await import('../src/versions.js')
  const dir = '/tmp/wd-test-data-p0'
  fs.rmSync(dir, { recursive: true, force: true })
  const st = createStore(dir)
  const pid = 'p_p0_refs'
  const t0 = '2026-01-01T00:00:00.000Z'
  st.createProject({ id: pid, name: 'P0 文献测试', createdAt: t0, updatedAt: t0, zotero: { libraryID: 1, collectionKey: 'ROOT', includeSubcollections: true } })
  const tree = [{ key: 'ROOT', name: '项目', subcollections: [{ key: 'SUB', name: '子集', subcollections: [] }] }]
  const items = {
    ROOT: [{ key: 'R1', itemType: 'journalArticle', title: '甲', date: '2020' }, { key: 'R2', itemType: 'journalArticle', title: '乙', date: '2020' }, { key: 'R3', title: '丙', date: '2020' }, { key: 'R4', title: '丁', date: '2020' }],
    SUB: [{ key: 'R2', itemType: 'journalArticle', title: '乙', date: '2020' }],
  }
  const details = { R1: { key: 'R1' }, R2: { key: 'R2' }, R3: { key: 'R3' }, R4: { key: 'R4' } }
  const fz = { getCollections: async () => tree, getCollectionItems: async k => items[k] || [], getItemDetails: async k => details[k] || null }
  // 第 1 轮：全新增
  const p1 = await syncRefs(st, fz, st.getProject(pid))
  if (p1.changes.added.length !== 4 || p1.refs.length !== 4 || !p1.refs.every(r => r.status === 'active' && r.fieldsHash)) throw new Error('首轮同步应新增 4 条 active 文献并带 fieldsHash：' + JSON.stringify(p1.changes))
  if (p1.refs.find(r => r.key === 'R2').collectionKeys.slice().sort().join(',') !== 'ROOT,SUB') throw new Error('R2 初始应属于 ROOT+SUB')
  // 第 1b 轮：无变化
  const p1b = await syncRefs(st, fz, st.getProject(pid))
  if (p1b.changes.unchanged !== 4 || p1b.changes.added.length || p1b.changes.updated.length || p1b.changes.moved.length) throw new Error('无变化再同步应 4 条 unchanged：' + JSON.stringify(p1b.changes))
  // 第 2 轮：R1 元信息变更；R2 移出 ROOT 仅留 SUB；R3 移出项目集合（仍在 Zotero）；R4 删除/进回收站；新增 R5
  items.ROOT = [{ key: 'R1', itemType: 'journalArticle', title: '甲（修订）', date: '2021' }, { key: 'R5', title: '戊', date: '2024' }]
  details.R4 = null
  const p2 = await syncRefs(st, fz, st.getProject(pid))
  const c2 = p2.changes
  if (c2.added.length !== 1 || c2.added[0].key !== 'R5') throw new Error('应新增 R5：' + JSON.stringify(c2.added))
  if (c2.updated.length !== 1 || c2.updated[0].key !== 'R1' || !c2.updated[0].fields.includes('title') || !c2.updated[0].fields.includes('date')) throw new Error('R1 元信息更新字段不符：' + JSON.stringify(c2.updated))
  const fd1 = c2.updated[0].fieldDiffs || {}
  if (!fd1.title || fd1.title.from !== '甲' || fd1.title.to !== '甲（修订）' || !fd1.date || fd1.date.from !== '2020' || fd1.date.to !== '2021') throw new Error('R1 字段级 diff 应带旧值→新值：' + JSON.stringify(fd1))
  if (c2.moved.length !== 1 || c2.moved[0].key !== 'R2' || c2.moved[0].to.join(',') !== 'SUB') throw new Error('R2 集合归属变化不符：' + JSON.stringify(c2.moved))
  if (c2.leftProject.length !== 1 || c2.leftProject[0].key !== 'R3') throw new Error('R3 应标为移出项目集合：' + JSON.stringify(c2.leftProject))
  if (c2.missing.length !== 1 || c2.missing[0].key !== 'R4') throw new Error('R4 应标为已不在 Zotero：' + JSON.stringify(c2.missing))
  const m2 = new Map(p2.refs.map(r => [r.key, r]))
  if (p2.refs.length !== 5) throw new Error('同步不得删记录：应保留 5 条，实际 ' + p2.refs.length)
  if (m2.get('R3').status !== 'leftProject' || !m2.get('R3').leftAt || m2.get('R3').title !== '丙') throw new Error('R3 应保留记录并标 leftProject')
  if (m2.get('R4').status !== 'missing' || !m2.get('R4').missingAt) throw new Error('R4 应保留记录并标 missing')
  if (m2.get('R1').title !== '甲（修订）') throw new Error('R1 元信息应自动跟随')
  const backups = fs.existsSync(path.join(pdir(pid, dir), '.sync-backups')) ? fs.readdirSync(path.join(pdir(pid, dir), '.sync-backups')).filter(f => f.startsWith('refs-')) : []
  if (!backups.length) throw new Error('有变化的文献同步前应写备份')
  const slog = st.getSyncLog(pid)
  if (!slog.some(e => e.action === 'refs-sync' && e.missing === 1 && e.leftProject === 1)) throw new Error('同步日志应记录 refs-sync 计数：' + JSON.stringify(slog))
  // 引用检查口径：leftProject 不报错；missing 报缺失
  const chaps = [{ id: 'c1', title: '一', draft: '[[cite:R2]] [[cite:R3]] [[cite:R4]] [[cite:R5]]', refKeys: ['R2', 'R3', 'R4', 'R5'], children: [] }]
  const iss = collectIssues(chaps, p2.refs)
  if (iss.length !== 1 || iss[0].key !== 'R4' || iss[0].reason !== 'missing') throw new Error('引用检查应只对 missing 报错：' + JSON.stringify(iss))
  // 旧数据把合引整串（"R1,R2"）写进 refKeys：正文里两篇都有效，不能误报「未分配给本章」
  const combined = [{ id: 'c_combo', title: '合引章', draft: '合引[[cite:R1,R2]]。', refKeys: ['R1,R2'], children: [] }]
  const issCombo = collectIssues(combined, p2.refs)
  if (issCombo.length !== 0) throw new Error('合引整串 refKeys 不应误报未分配：' + JSON.stringify(issCombo))
  // 归一化后 refKeys 不应再把合引整串写成新键
  const { richCitationKeysOfDoc } = await import('../src/shared/rich-text.js')
  const comboDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'citation', attrs: { key: 'R1,R2' } }] }] }
  if (richCitationKeysOfDoc(comboDoc).join(',') !== 'R1,R2') throw new Error('富文本引用键应按逗号展开：' + JSON.stringify(richCitationKeysOfDoc(comboDoc)))
  // 第 3 轮：R2 与 R3 回来 → restored；R4 仍 missing 不重复计
  items.ROOT = [{ key: 'R1', itemType: 'journalArticle', title: '甲（修订）', date: '2021' }, { key: 'R5', title: '戊', date: '2024' }, { key: 'R3', title: '丙', date: '2020' }]
  const p3 = await syncRefs(st, fz, st.getProject(pid))
  if (p3.changes.restored.map(x => x.key).join(',') !== 'R3') throw new Error('R3 应计为恢复（R2 只是集合间移动，仍在项目集合里，状态始终 active）：' + JSON.stringify(p3.changes.restored))
  if (p3.changes.moved.length || p3.changes.missing.length || p3.changes.added.length || p3.changes.updated.length) throw new Error('第 3 轮不应再有移动/新增/更新/新缺失：' + JSON.stringify(p3.changes))
  if (p3.refs.find(r => r.key === 'R4').status !== 'missing' || p3.refs.length !== 5) throw new Error('仍缺失的 R4 应保留且不重复')
  // 版本快照冻结引用文献表：之后改 refs 不影响已冻结的快照
  const snap = createSnapshot(st, pid, { label: '提交一' })
  const snapRefs = st.getVersionSnapshot(pid, snap.id).refs
  if (!Array.isArray(snapRefs) || snapRefs.length !== 5 || snapRefs.find(r => r.key === 'R1').title !== '甲（修订）') throw new Error('版本快照应冻结 5 条文献')
  if (snapRefs.some(r => r.status !== undefined || r.fieldsHash !== undefined)) throw new Error('冻结文献表应是纯书目快照（不带同步状态）')
  const curRefs = st.getRefs(pid)
  curRefs.find(r => r.key === 'R1').title = '甲（后来又改）'
  st.saveRefs(pid, curRefs)
  if (st.getVersionSnapshot(pid, snap.id).refs.find(r => r.key === 'R1').title !== '甲（修订）') throw new Error('冻结快照不应被后续文献变化改动')

  // —— 笔记：基线派生 localDirty / 标签镜像 / 取消修改标记 / 转为独立笔记 ——
  const np = 'p_p0_notes'
  st.createProject({ id: np, name: 'P0 笔记测试', createdAt: t0, updatedAt: t0 })
  st.saveRefs(np, [{ key: 'IT1', title: '条目一' }])
  const mkNote = (nid, content, extra = {}) => {
    const title = extra.title || '条目一 · p.3 · 笔记'
    return {
      id: nid, title, content, kind: 'zotero-note', tags: ['甲', '乙'], sourceTags: ['甲', '乙'],
      sourceBase: { hash: noteBaseHash(title, extra.baseContent ?? content), syncedAt: t0 },
      source: { kind: 'zotero-note', itemKey: 'IT1', attachmentKey: '', annotationId: extra.ann || nid, annotationType: 'note', page: 3 },
      createdAt: t0, updatedAt: t0, ...(extra.more || {}),
    }
  }
  st.saveNotes(np, [
    mkNote('n_new', 'Zotero 原文', { ann: 'A1' }),
    mkNote('n_usertag', 'Zotero 原文', { ann: 'A2', more: { tags: ['我的标签', '甲', '乙'] } }),
    mkNote('n_dirty', '我在写作台改过的内容', { ann: 'A3', baseContent: 'Zotero 原文' }),
    mkNote('n_reverted', 'Zotero 原文', { ann: 'A4', more: { edited: true } }),
    mkNote('n_gone', '被删批注的笔记', { ann: 'A9' }),
    mkNote('n_detach', '将被转为独立的批注', { ann: 'A8' }),
  ])
  const nz = {
    async getAnnotations() {
      return [
        { id: 'A1', type: 'note', content: '<p>Zotero 原文 v2</p>', page: 3, tags: ['甲', '乙'] },
        { id: 'A2', type: 'note', content: '<p>Zotero 原文 v2</p>', page: 3, tags: ['甲', '乙'] },
        { id: 'A3', type: 'note', content: '<p>Zotero 原文 v2</p>', page: 3, tags: ['甲', '乙'] },
        { id: 'A4', type: 'note', content: '<p>Zotero 原文 v2</p>', page: 3, tags: ['甲', '乙'] },
        { id: 'A8', type: 'note', content: '<p>将被转为独立的批注</p>', page: 3, tags: ['甲', '乙'] },
      ]
    },
  }
  const nproj = st.getProject(np)
  const ck = await checkZoteroSync(st, nz, nproj)
  if (ck.edited.length !== 1 || ck.edited[0].noteId !== 'n_dirty') throw new Error('有基线的本地改动应进冲突组：' + JSON.stringify(ck.edited.map(r => r.noteId)))
  if (ck.changed.map(r => r.noteId).sort().join(',') !== 'n_new,n_reverted,n_usertag') throw new Error('可更新的应是未改过的 3 条（含旧 edited 标记但内容未偏差的）：' + JSON.stringify(ck.changed.map(r => r.noteId)))
  const rowUser = ck.changed.find(r => r.noteId === 'n_usertag')
  if (!rowUser || rowUser.changes.includes('tags')) throw new Error('写作台自己的标签不应被当成 Zotero 标签改动')
  if (ck.deleted.length !== 1 || ck.deleted[0].noteId !== 'n_gone') throw new Error('被删批注应单列 deleted')
  const apn = await applyZoteroSync(st, nz, nproj, { noteIds: ['n_new', 'n_usertag', 'n_dirty'] })
  if (apn.updated !== 2 || apn.skipped !== 1) throw new Error('应用应更新 2 条、跳过改过的 1 条：' + JSON.stringify(apn))
  let nn = st.getNotes(np)
  const nById = id => nn.find(n => n.id === id)
  if (nById('n_new').content !== 'Zotero 原文 v2' || nById('n_new').sourceBase.hash !== noteBaseHash(nById('n_new').title, 'Zotero 原文 v2')) throw new Error('更新后应刷新基线')
  if (nById('n_new').tags.join(',') !== '甲,乙' || nById('n_new').sourceTags.join(',') !== '甲,乙') throw new Error('标签镜像与展示标签应为 甲,乙')
  if (nById('n_usertag').tags.join(',') !== '我的标签,甲,乙') throw new Error('更新后应保留写作台自己的标签：' + JSON.stringify(nById('n_usertag').tags))
  if (nById('n_dirty').content !== '我在写作台改过的内容') throw new Error('本地改过的笔记不能被覆盖')
  const notesBackups = fs.existsSync(path.join(pdir(np, dir), '.sync-backups')) ? fs.readdirSync(path.join(pdir(np, dir), '.sync-backups')).filter(f => f.startsWith('notes-')) : []
  if (!notesBackups.length) throw new Error('笔记同步应用前应写备份')
  if (!st.getSyncLog(np).some(e => e.action === 'notes-sync' && e.updated === 2)) throw new Error('同步日志应记录 notes-sync')
  // 取消修改标记：重置基线后回到可更新列表，并可被更新为 Zotero 版本
  const rb = await rebaseNoteToLocal(st, np, 'n_dirty')
  if (!rb || rb.note.edited !== undefined || rb.note.sourceBase.hash !== noteBaseHash(rb.note.title, rb.note.content)) throw new Error('取消修改标记应清除 edited 并把基线重置为本地内容')
  const ck2 = await checkZoteroSync(st, nz, st.getProject(np))
  if (ck2.edited.some(r => r.noteId === 'n_dirty') || !ck2.changed.some(r => r.noteId === 'n_dirty')) throw new Error('取消修改标记后 n_dirty 应进入可更新列表')
  const apn2 = await applyZoteroSync(st, nz, st.getProject(np), { noteIds: ['n_dirty'] })
  if (apn2.updated !== 1) throw new Error('取消修改标记后应能更新为 Zotero 版本')
  if (st.getNotes(np).find(n => n.id === 'n_dirty').content !== 'Zotero 原文 v2') throw new Error('更新后内容应为 Zotero 版本')
  // 转为独立笔记：来源解除、kind 改回 note、保留 originalSource 与正文；之后同步检查不再包含它
  const dt = await detachZoteroNote(st, np, 'n_detach')
  nn = st.getNotes(np)
  const detached = nn.find(n => n.id === 'n_detach')
  if (!dt || dt.changed !== true || detached.source !== null || detached.kind !== 'note') throw new Error('转为独立笔记应解除 source 并把 kind 改回 note：' + JSON.stringify({ kind: detached.kind, source: detached.source }))
  if (!detached.originalSource || detached.originalSource.annotationId !== 'A8' || !detached.originalSource.detachedAt) throw new Error('应把原来源记入 originalSource 留作血缘')
  if (detached.content !== '将被转为独立的批注' || detached.sourceTags !== undefined) throw new Error('转为独立笔记应保留正文并去掉镜像字段')
  const ck3 = await checkZoteroSync(st, nz, st.getProject(np))
  if (ck3.checked !== 5) throw new Error('转为独立笔记后不应再参与同步检查：checked=' + ck3.checked)

  // —— HTTP：新增两个同步动作端点可达（不存在的笔记返回 404，不误伤真数据） ——
  const rDetach = await fetch(`${base}/projects/${pid}/notes/n_missing_xyz/zotero-sync/detach`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  if (rDetach.status !== 404) throw new Error('detach 不存在的笔记应 404，实际 ' + rDetach.status)
  const rClear = await fetch(`${base}/projects/${pid}/notes/n_missing_xyz/zotero-sync/clear-edited`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  if (rClear.status !== 404) throw new Error('clear-edited 不存在的笔记应 404，实际 ' + rClear.status)

  // —— 按版本导出：冻结文献表生效，之后改文献元信息不影响历史版本导出的参考文献 ——
  const seed = createStore('/tmp/wd-test-data')
  const apid = 'p_p0_export'
  seed.createProject({ id: apid, name: '按版本导出测试', docTitle: '按版本导出测试', createdAt: t0, updatedAt: t0, citationStyle: 'gb7714' })
  seed.saveRefs(apid, [{ key: 'RA', itemType: 'journalArticle', title: '冻结时的题名', creators: [{ lastName: '张', firstName: '三' }], date: '2019', publicationTitle: '测试期刊' }])
  seed.saveOutline(apid, [{ id: 'x1', title: '第一章', draft: '正文引用[[cite:RA]]。', doc: null, words: 10, refKeys: ['RA'], children: [] }], { outlineRevision: 1 })
  const verRes = await J('POST', `/projects/${apid}/versions`, { reason: 'manual', label: '投稿版' })
  const vid = verRes && verRes.version && verRes.version.id
  if (!vid) throw new Error('应能创建版本快照：' + JSON.stringify(verRes).slice(0, 200))
  const seedRefs = seed.getRefs(apid)
  seedRefs[0].title = '后来改过的题名'
  seedRefs[0].date = '2024'
  seed.saveRefs(apid, seedRefs)
  // 按版本导出时忽略当前大纲的 chapterIds（旧快照的章节 id 与当前无关）
  const mdFrozen = await J('POST', `/projects/${apid}/export`, { format: 'md', versionId: vid, chapterIds: ['not-in-snapshot'] })
  const mdNow = await J('POST', `/projects/${apid}/export`, { format: 'md' })
  const txtFrozen = typeof mdFrozen === 'string' ? mdFrozen : JSON.stringify(mdFrozen)
  const txtNow = typeof mdNow === 'string' ? mdNow : JSON.stringify(mdNow)
  if (!txtFrozen.includes('冻结时的题名') || txtFrozen.includes('后来改过的题名')) throw new Error('按版本导出应使用冻结的文献表：' + txtFrozen.slice(0, 400))
  if (!txtNow.includes('后来改过的题名')) throw new Error('当前导出应使用最新文献信息：' + txtNow.slice(0, 400))
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(pdir(apid), { recursive: true, force: true })
  console.log('P0 zotero data exchange ok')
}

// —— 方案 P1：冲突三选（保留我的 / 采用 Zotero / 并存两条）、空白规范化、附件健康、打开回退 ——
{
  const { syncRefs, checkZoteroSync, resolveZoteroConflict, normalizeNoteText, noteBaseHash, diffDraftAgainstNote } = await import('../src/zotero-sync.js')
  const { zoteroNoteTarget, zoteroNoteUrl, zoteroRefTarget } = await import('../src/open.js')
  const dir = '/tmp/wd-test-data-p1'
  fs.rmSync(dir, { recursive: true, force: true })
  const st = createStore(dir)
  const pid = 'p_p1'
  const t0 = '2026-01-01T00:00:00.000Z'
  st.createProject({ id: pid, name: 'P1 测试', createdAt: t0, updatedAt: t0, zotero: { libraryID: 1, collectionKey: 'ROOT', includeSubcollections: false } })

  // — 1. 笔记空白规范化：只差中英文空格不算改动 —
  {
    const a = '约为44万，霍译和杨译 said+ 人称代词'
    const b = '约为 44 万，霍译 和杨译 said+ 人 称代词'
    if (normalizeNoteText(a) !== normalizeNoteText(b)) throw new Error('空白规范化应把两种写法视为一致：' + JSON.stringify([normalizeNoteText(a), normalizeNoteText(b)]))
    const n = { title: 't', content: a, tags: [], sourceTags: [], sourceBase: { hash: noteBaseHash('t', a), syncedAt: t0 } }
    if (diffDraftAgainstNote(n, { title: 't', content: b, tags: [], source: { page: 1, color: '' } }).includes('content')) throw new Error('只差空格的正文不应判为内容改动')
    if (!diffDraftAgainstNote(n, { title: 't', content: '完全不同的内容', tags: [], source: { page: 1, color: '' } }).includes('content')) throw new Error('真实差异仍应判为改动')
  }

  // — 2. 文献同步：附件替换 / 大小变化 / 移除，且不算元信息更新 —
  {
    const tree = [{ key: 'ROOT', name: '项目', subcollections: [] }]
    let items = {
      ROOT: [
        { key: 'R1', itemType: 'journalArticle', title: '附文献一', date: '2020', attachments: [{ key: 'PDF1', contentType: 'application/pdf', size: 1000 }] },
        { key: 'R2', itemType: 'journalArticle', title: '附文献二', date: '2020', attachments: [{ key: 'PDF2', contentType: 'application/pdf', size: 2000 }] },
        { key: 'R3', itemType: 'journalArticle', title: '附文献三', date: '2020', attachments: [{ key: 'PDF3', contentType: 'application/pdf', size: 3000 }] },
      ],
    }
    const fz = { getCollections: async () => tree, getCollectionItems: async k => items[k] || [], getItemDetails: async k => ({ key: k }) }
    const s1 = await syncRefs(st, fz, st.getProject(pid))
    const r1 = s1.refs.find(r => r.key === 'R1')
    if (r1.pdfKey !== 'PDF1' || r1.pdfSize !== 1000 || r1.attachmentKeys.join(',') !== 'PDF1') throw new Error('首轮应记录 PDF 附件 key 与大小：' + JSON.stringify(r1))
    if (s1.changes.attachments.length || s1.changes.updated.length) throw new Error('首轮新增不该报附件变化')
    // R1 换 PDF；R2 同 key 大小变化；R3 移除附件
    items = {
      ROOT: [
        { key: 'R1', itemType: 'journalArticle', title: '附文献一', date: '2020', attachments: [{ key: 'PDF1B', contentType: 'application/pdf', size: 1500 }] },
        { key: 'R2', itemType: 'journalArticle', title: '附文献二', date: '2020', attachments: [{ key: 'PDF2', contentType: 'application/pdf', size: 2500 }] },
        { key: 'R3', itemType: 'journalArticle', title: '附文献三', date: '2020', attachments: [] },
      ],
    }
    const s2 = await syncRefs(st, fz, st.getProject(pid))
    const at = s2.changes.attachments
    if (at.length !== 3) throw new Error('应报告 3 条附件变化：' + JSON.stringify(at))
    const kindOf = k => (at.find(x => x.key === k) || {}).kind
    if (kindOf('R1') !== 'replaced' || kindOf('R2') !== 'modified' || kindOf('R3') !== 'removed') throw new Error('附件变化类型不符：' + JSON.stringify(at))
    if (s2.changes.updated.length) throw new Error('附件变化不应计为书目元信息更新：' + JSON.stringify(s2.changes.updated))
    const m2 = new Map(s2.refs.map(r => [r.key, r]))
    if (m2.get('R1').pdfKey !== 'PDF1B' || m2.get('R1').attachmentChangeKind !== 'replaced' || !m2.get('R1').attachmentChangedAt) throw new Error('R1 应更新 pdfKey 并记附件变更标记')
    if (m2.get('R3').pdfKey !== '' || m2.get('R3').attachmentChangeKind !== 'removed') throw new Error('R3 应记附件已移除')
    if (!st.getSyncLog(pid).some(e => e.action === 'refs-sync' && e.attachments === 3)) throw new Error('同步日志应记录 attachments=3')

    // — 3. 打开回退：文件换 key / 移除时退回条目页并提示；未变时仍开 PDF 批注 —
    const ref1 = m2.get('R1')
    const noteAnn = (attKey) => ({ source: { kind: 'zotero-annotation', itemKey: 'R1', attachmentKey: attKey, annotationId: 'ANN1', page: '3' } })
    const tgOld = zoteroNoteTarget(noteAnn('PDF1'), ref1)
    if (tgOld.url !== 'zotero://select/library/items/R1' || !tgOld.notice) throw new Error('附件已更换应回退条目级并提示：' + JSON.stringify(tgOld))
    const ref3 = m2.get('R3')
    const tgRemoved = zoteroNoteTarget({ source: { kind: 'zotero-annotation', itemKey: 'R3', attachmentKey: 'PDF3', annotationId: 'ANN3', page: '2' } }, ref3)
    if (tgRemoved.url !== 'zotero://select/library/items/R3' || !tgRemoved.notice) throw new Error('附件已移除应回退条目级并提示：' + JSON.stringify(tgRemoved))
    const tgSame = zoteroNoteTarget(noteAnn('PDF1B'), ref1)
    if (tgSame.url !== 'zotero://open-pdf/library/items/PDF1B?page=3&annotation=ANN1' || tgSame.notice) throw new Error('附件未变应照旧打开批注位置：' + JSON.stringify(tgSame))
    if (zoteroNoteUrl(noteAnn('PDF1'), ref1) !== 'zotero://select/library/items/R1') throw new Error('zoteroNoteUrl 应复用回退逻辑')
    if (zoteroNoteTarget(noteAnn('PDF1'), { key: 'R1' }).url !== 'zotero://open-pdf/library/items/PDF1?page=3&annotation=ANN1') throw new Error('未同步过附件信息的旧文献应保持原打开方式')
    // 多附件文献：批注在第二份 PDF 时也必须按 attachmentKeys 判定健康并精确打开该附件，而不是拿 pdfKey 误判回退
    const multiRef = { key: 'R1', pdfKey: 'PDF1', attachmentKeys: ['PDF1', 'PDF2'] }
    const tgMulti = zoteroNoteTarget(noteAnn('PDF2'), multiRef)
    if (tgMulti.url !== 'zotero://open-pdf/library/items/PDF2?page=3&annotation=ANN1' || tgMulti.notice) throw new Error('多附件中第二份 PDF 的批注应直接打开该附件：' + JSON.stringify(tgMulti))
    // 批注缺少 attachmentKey 时不能拿 annotationId 当条目 key 打开条目页
    const tgNoAtt = zoteroNoteTarget({ source: { kind: 'zotero-annotation', itemKey: 'R1', annotationId: 'ANN1' } }, ref1)
    if (tgNoAtt.url !== 'zotero://select/library/items/R1' || !tgNoAtt.notice) throw new Error('批注缺少附件信息应退回文献条目并提示：' + JSON.stringify(tgNoAtt))

    // — 3b. 文献打开实时定位：以本机 Zotero API 当前的条目 / 附件为准，修正过期 pdfKey 与群组库前缀 —
    const liveItem = (lib = { type: 'user', id: 1 }) => ({ data: { key: 'R1', itemType: 'journalArticle' }, library: lib })
    const liveKids = keys => keys.map(key => ({ data: { key, itemType: 'attachment', contentType: 'application/pdf' } }))
    const targetLive = await zoteroRefTarget({ key: 'R1', pdfKey: 'PDF_OLD' }, { fetchJson: async p => p.includes('/children') ? liveKids(['PDF_NEW']) : liveItem() })
    if (targetLive.url !== 'zotero://open-pdf/library/items/PDF_NEW') throw new Error('缓存 pdfKey 过期时应实时解析到当前 PDF：' + JSON.stringify(targetLive))
    const targetNoPdf = await zoteroRefTarget({ key: 'R1', pdfKey: 'PDF_OLD' }, { fetchJson: async p => p.includes('/children') ? [] : liveItem() })
    if (targetNoPdf.url !== 'zotero://select/library/items/R1') throw new Error('无 PDF 附件时应实时回退条目页：' + JSON.stringify(targetNoPdf))
    const targetGroup = await zoteroRefTarget({ key: 'R1', pdfKey: '' }, { fetchJson: async p => p.includes('/children') ? liveKids(['PDF_G']) : liveItem({ type: 'group', id: 42 }) })
    if (targetGroup.url !== 'zotero://open-pdf/groups/42/items/PDF_G') throw new Error('群组库文献应带 groups/<id> 前缀：' + JSON.stringify(targetGroup))
    const targetOffline = await zoteroRefTarget({ key: 'R1', pdfKey: 'PDF_LOCAL' }, { fetchJson: async () => null })
    if (targetOffline.url !== 'zotero://open-pdf/library/items/PDF_LOCAL') throw new Error('本机 API 不可用时应回退本地快照链接：' + JSON.stringify(targetOffline))
  }

  // — 2b. 非 PDF 附件也进入健康检查（大小 / 移除 / 新增），且不依赖 PDF 主附件 —
  {
    const pAtt = 'p_p1_all_attachments'
    st.createProject({ id: pAtt, name: '全附件健康', createdAt: t0, updatedAt: t0, zotero: { libraryID: 1, collectionKey: 'ROOT', includeSubcollections: false } })
    const aTree = [{ key: 'ROOT', name: '项目', subcollections: [] }]
    const aItems = { ROOT: [
      { key: 'AT1', itemType: 'journalArticle', title: '只有网页快照', date: '2020', attachments: [{ key: 'SNAP1', contentType: 'text/html', size: 500, filename: '快照.html', title: '网页快照' }] },
      { key: 'AT2', itemType: 'journalArticle', title: 'PDF 加补充附件', date: '2020', attachments: [
        { key: 'PDF9', contentType: 'application/pdf', size: 900, filename: '正文.pdf', title: '正文' },
        { key: 'SUP1', contentType: 'application/pdf', size: 300, filename: '附录.pdf', title: '附录' },
        { key: 'IMG9', contentType: 'image/png', size: 200, filename: '图.png', title: '图片' },
      ] },
    ] }
    const afz = { getCollections: async () => aTree, getCollectionItems: async k => aItems[k] || [], getItemDetails: async k => ({ key: k }) }
    const a0 = await syncRefs(st, afz, st.getProject(pAtt))
    if (a0.changes.attachments.length) throw new Error('全附件首轮同步不应报附件变化')
    const aRef1 = a0.refs.find(r => r.key === 'AT1')
    if (!Array.isArray(aRef1.attachments) || aRef1.attachments.length !== 1 || aRef1.attachments[0].key !== 'SNAP1' || aRef1.attachments[0].contentType !== 'text/html') {
      throw new Error('文献应记录全部附件快照：' + JSON.stringify(aRef1 && aRef1.attachments))
    }
    aItems.ROOT[0].attachments[0].size = 520
    aItems.ROOT[1].attachments = aItems.ROOT[1].attachments.filter(x => x.key !== 'IMG9')
    const a1 = await syncRefs(st, afz, st.getProject(pAtt))
    const aAt = a1.changes.attachments
    if (aAt.length !== 2 || aAt.find(x => x.key === 'AT1').kind !== 'modified' || aAt.find(x => x.key === 'AT2').kind !== 'removed') {
      throw new Error('非 PDF 附件的大小变化 / 移除应被报告：' + JSON.stringify(aAt))
    }
    const aDetail1 = aAt.find(x => x.key === 'AT1').details
    if (!aDetail1 || aDetail1.modified[0].key !== 'SNAP1' || aDetail1.modified[0].before.size !== 500 || aDetail1.modified[0].after.size !== 520) {
      throw new Error('非 PDF 附件变化应带具体哪个附件及前后大小：' + JSON.stringify(aDetail1))
    }
    const aDetail2 = aAt.find(x => x.key === 'AT2').details
    if (!aDetail2 || !aDetail2.removed.some(x => x.key === 'IMG9')) throw new Error('应指出被移除的是非 PDF 附件 IMG9：' + JSON.stringify(aDetail2))
    const aRefs2 = new Map(a1.refs.map(r => [r.key, r]))
    if (aRefs2.get('AT2').pdfKey !== 'PDF9' || aRefs2.get('AT2').attachmentChangeKind !== 'removed') throw new Error('PDF 未变时仍应保留原 PDF 并标附件变化')
    aItems.ROOT[0].attachments.push({ key: 'SNAP2', contentType: 'text/html', size: 80, filename: '补充.html', title: '补充快照' })
    const a2 = await syncRefs(st, afz, st.getProject(pAtt))
    if (a2.changes.attachments.length !== 1 || a2.changes.attachments[0].kind !== 'added' || !a2.changes.attachments[0].details.added.some(x => x.key === 'SNAP2')) {
      throw new Error('非 PDF 新增附件也应报告：' + JSON.stringify(a2.changes.attachments))
    }
  }

  // — 4. 冲突三选：keep-local / take-remote / fork-both —
  {
    const np = 'p_p1_notes'
    st.createProject({ id: np, name: 'P1 笔记测试', createdAt: t0, updatedAt: t0 })
    st.saveRefs(np, [{ key: 'IT1', title: '条目一' }])
    const mk = (nid, ann, content, base) => ({
      id: nid, title: '条目一 · p.3 · 笔记', content, kind: 'zotero-note', tags: ['甲'], sourceTags: ['甲'],
      sourceBase: { hash: noteBaseHash('条目一 · p.3 · 笔记', base ?? content), syncedAt: t0 },
      source: { kind: 'zotero-note', itemKey: 'IT1', attachmentKey: '', annotationId: ann, annotationType: 'note', page: 3 },
      createdAt: t0, updatedAt: t0,
    })
    st.saveNotes(np, [
      mk('n_ws', 'A1', '约为44万，霍译和杨译'),
      mk('n_keep', 'A2', '我的版本（保留我的）', '旧原文'),
      { ...mk('n_take', 'A3', '我的版本（采用 Zotero）', '旧原文'), doc: { type: 'doc', content: [{ type: 'paragraph' }] }, docVersion: 1 },
      mk('n_fork', 'A4', '我的版本（并存两条）', '旧原文'),
    ])
    let remote = {
      A1: '约为 44 万，霍译 和杨译',
      A2: 'Zotero 新版 v2',
      A3: 'Zotero 新版 v2',
      A4: 'Zotero 新版 v2',
    }
    let nz = { async getAnnotations() { return Object.entries(remote).map(([id, content]) => ({ id, type: 'note', content: '<p>' + content + '</p>', page: 3, tags: ['甲'] })) } }
    const proj = st.getProject(np)
    const c0 = await checkZoteroSync(st, nz, proj)
    if (c0.changed.some(r => r.noteId === 'n_ws') || c0.edited.some(r => r.noteId === 'n_ws')) throw new Error('只差空格的笔记不应出现在改动或冲突列表：' + JSON.stringify({ changed: c0.changed.map(r => r.noteId), edited: c0.edited.map(r => r.noteId) }))
    if (c0.edited.map(r => r.noteId).sort().join(',') !== 'n_fork,n_keep,n_take') throw new Error('本地改过且 Zotero 有新版的三条应进冲突组：' + JSON.stringify(c0.edited.map(r => r.noteId)))

    // keep-local：内容不动、记下被拒版本；Zotero 不再变时不再提示；Zotero 再变则重新出现
    const rk = await resolveZoteroConflict(st, nz, st.getProject(np), 'n_keep', 'keep-local')
    let nn = st.getNotes(np)
    let nKeep = nn.find(n => n.id === 'n_keep')
    if (!rk.changed || nKeep.content !== '我的版本（保留我的）' || !nKeep.remoteDismissedHash || k_hasEdited(nKeep)) throw new Error('keep-local 应保留内容并记下拒绝指纹')
    function k_hasEdited(n) { return n.edited !== undefined || n.editedAt !== undefined }
    const c1 = await checkZoteroSync(st, nz, st.getProject(np))
    if (c1.edited.some(r => r.noteId === 'n_keep') || c1.changed.some(r => r.noteId === 'n_keep')) throw new Error('keep-local 后在 Zotero 再变前不应再提示：' + JSON.stringify({ changed: c1.changed.map(r => r.noteId), edited: c1.edited.map(r => r.noteId) }))
    remote.A2 = 'Zotero 新版 v3'
    const c1b = await checkZoteroSync(st, nz, st.getProject(np))
    if (!c1b.changed.some(r => r.noteId === 'n_keep')) throw new Error('Zotero 再次改动后 n_keep 应重新出现为可更新（基线已是本地内容）：' + JSON.stringify(c1b.changed.map(r => r.noteId)))
    if (st.getNotes(np).find(n => n.id === 'n_keep').content !== '我的版本（保留我的）') throw new Error('重新出现不应自动改内容')

    // take-remote：覆盖为 Zotero 版本、旧版进 localBackup 与备份文件、基线刷新
    const rt = await resolveZoteroConflict(st, nz, st.getProject(np), 'n_take', 'take-remote')
    nn = st.getNotes(np)
    let nTake = nn.find(n => n.id === 'n_take')
    if (!rt.changed || nTake.content !== 'Zotero 新版 v2' || !nTake.localBackup || nTake.localBackup.content !== '我的版本（采用 Zotero）') throw new Error('take-remote 应覆盖并保留 localBackup：' + JSON.stringify(nTake).slice(0, 300))
    if (nTake.sourceBase.hash !== noteBaseHash(nTake.title, 'Zotero 新版 v2') || k_hasEdited(nTake)) throw new Error('take-remote 后应刷新基线并清手动标记')
    if (nTake.doc !== undefined || nTake.docVersion !== undefined) throw new Error('take-remote 改了正文后应清掉过期富文本 doc 缓存：' + JSON.stringify(nTake.doc))
    const bfiles = fs.readdirSync(path.join(pdir(np, dir), '.sync-backups')).filter(f => f.startsWith('notes-'))
    if (!bfiles.length) throw new Error('take-remote 覆盖前应写笔记备份文件')
    if (!st.getSyncLog(np).some(e => e.action === 'note-take-remote' && e.noteId === 'n_take')) throw new Error('应记录 note-take-remote 日志')

    // fork-both：新笔记挂同一来源；本地保留正文并解除来源；两边都不再冲突
    const beforeCount = st.getNotes(np).length
    const rf = await resolveZoteroConflict(st, nz, st.getProject(np), 'n_fork', 'fork-both')
    nn = st.getNotes(np)
    const localF = nn.find(n => n.id === 'n_fork')
    const copyF = rf.newNote ? nn.find(n => n.id === rf.newNote.id) : null
    if (!rf.changed || !copyF || nn.length !== beforeCount + 1) throw new Error('fork-both 应新建一条笔记：' + JSON.stringify({ changed: rf.changed, count: nn.length }))
    if (copyF.content !== 'Zotero 新版 v2' || copyF.source.annotationId !== 'A4' || copyF.forkedFrom !== 'n_fork' || !copyF.sourceBase) throw new Error('并存的新笔记应挂同一来源并带新基线：' + JSON.stringify(copyF).slice(0, 300))
    if (localF.content !== '我的版本（并存两条）' || localF.source !== null || localF.kind !== 'note' || !localF.forkedFromZotero || localF.forkedFromZotero.noteId !== copyF.id) throw new Error('本地版本应保留正文、解除来源并记 forkedFromZotero：' + JSON.stringify(localF).slice(0, 300))
    if (!fs.readdirSync(path.join(pdir(np, dir), '.sync-backups')).some(f => f.startsWith('notes-'))) throw new Error('fork-both 前应备份')
    const c2 = await checkZoteroSync(st, nz, st.getProject(np))
    if (c2.edited.some(r => r.noteId === 'n_fork') || c2.changed.some(r => ['n_fork', copyF.id].includes(r.noteId))) throw new Error('并存后本地与副本都不应再出现在冲突 / 改动列表：' + JSON.stringify({ changed: c2.changed.map(r => r.noteId), edited: c2.edited.map(r => r.noteId) }))
    if (c2.deleted.some(r => r.noteId === 'n_fork')) throw new Error('解除来源的本地笔记不应列为 deleted')

    // — 合并笔记：采用 Zotero 同步标签镜像与富文本缓存；并存副本的 mergedAt 是时间而非标题 —
    {
      const mp = 'p_p1_merged'
      st.createProject({ id: mp, name: 'P1 合并笔记', createdAt: t0, updatedAt: t0 })
      st.saveRefs(mp, [{ key: 'IT2', title: '条目二' }])
      const snap = (id, content) => ({ annotationId: id, title: '条目二 · p.2 · 笔记', content, tags: ['旧源标签'], page: 2, annotationType: 'note', attachmentKey: '' })
      const mergedSrc = id => ({
        kind: 'zotero-note', itemKey: 'IT2', attachmentKey: '', annotationId: id, annotationIds: [id, id + 'b'],
        annotationType: 'note', page: 2, merged: true,
        memberSnapshots: [snap(id, '旧 M1'), snap(id + 'b', '旧 M2')],
      })
      const mergedNote = (nid, id) => ({
        id: nid, title: '条目二 · p.2 · 合并笔记（2 条）', content: '旧 M1\n\n旧 M2', kind: 'zotero-note',
        tags: ['本地标签', '旧源标签'], sourceTags: ['旧源标签'], edited: true,
        source: mergedSrc(id), doc: { type: 'doc', content: [{ type: 'paragraph' }] }, docVersion: 1,
        createdAt: t0, updatedAt: t0,
      })
      st.saveNotes(mp, [mergedNote('n_m_take', 'M1'), mergedNote('n_m_fork', 'M2')])
      const zmock = {
        async getAnnotations() {
          return [
            { id: 'M1', type: 'note', content: '<p>新 M1</p>', page: 2, tags: ['新源标签'] },
            { id: 'M1b', type: 'note', content: '<p>新 M2</p>', page: 2, tags: ['新源标签'] },
            { id: 'M2', type: 'note', content: '<p>新 M1</p>', page: 2, tags: ['新源标签'] },
            { id: 'M2b', type: 'note', content: '<p>新 M2</p>', page: 2, tags: ['新源标签'] },
          ]
        },
      }
      const mck = await checkZoteroSync(st, zmock, st.getProject(mp))
      if (!mck.edited.some(r => r.noteId === 'n_m_take') || !mck.edited.some(r => r.noteId === 'n_m_fork')) throw new Error('合并笔记两边都改过应进冲突组：' + JSON.stringify(mck.edited.map(r => r.noteId)))
      const rmt = await resolveZoteroConflict(st, zmock, st.getProject(mp), 'n_m_take', 'take-remote')
      const mTake = st.getNotes(mp).find(n => n.id === 'n_m_take')
      if (!rmt.changed || mTake.content !== '新 M1\n\n新 M2') throw new Error('合并笔记采用 Zotero 后正文应为合并后的新内容：' + JSON.stringify(mTake).slice(0, 300))
      if (mTake.tags.join(',') !== '本地标签,新源标签' || mTake.sourceTags.join(',') !== '新源标签') throw new Error('合并笔记采用 Zotero 后应同步标签镜像并保留本地标签：' + JSON.stringify({ tags: mTake.tags, sourceTags: mTake.sourceTags }))
      if (mTake.doc !== undefined || mTake.docVersion !== undefined) throw new Error('合并笔记采用 Zotero 改了正文后应清掉过期富文本 doc 缓存')
      const mck2 = await checkZoteroSync(st, zmock, st.getProject(mp))
      if (mck2.changed.some(r => r.noteId === 'n_m_take') || mck2.edited.some(r => r.noteId === 'n_m_take')) throw new Error('合并笔记采用 Zotero 后不应再提示同一版本有改动：' + JSON.stringify({ changed: mck2.changed.map(r => r.noteId), edited: mck2.edited.map(r => r.noteId) }))
      const rmf = await resolveZoteroConflict(st, zmock, st.getProject(mp), 'n_m_fork', 'fork-both')
      if (!rmf.newNote || !/^\d{4}-\d{2}-\d{2}T/.test(String(rmf.newNote.mergedAt || ''))) throw new Error('并存副本的 mergedAt 应是时间戳：' + JSON.stringify(rmf.newNote && rmf.newNote.mergedAt))
    }

    // 异常口：非 Zotero 笔记 / 来源已被 Zotero 删除
    const rBad = await resolveZoteroConflict(st, nz, st.getProject(np), 'n_missing_zzz', 'keep-local')
    if (rBad.changed !== false || rBad.reason !== 'not-found') throw new Error('不存在的笔记应返回 not-found：' + JSON.stringify(rBad))
    remote.A3 = undefined
    delete remote.A3
    const rGone = await resolveZoteroConflict(st, nz, st.getProject(np), 'n_take', 'keep-local')
    if (rGone.changed !== false || rGone.reason !== 'source-gone') throw new Error('Zotero 已删除来源时应返回 source-gone：' + JSON.stringify(rGone))

    // HTTP：三种动作端点对不存在的笔记返回 404，非法动作 404/400
    for (const act of ['keep-local', 'take-remote', 'fork-both']) {
      const rr = await fetch(`${base}/projects/${pid}/notes/n_missing_zzz/zotero-sync/${act}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
      if (rr.status !== 404) throw new Error(`${act} 不存在的笔记应 404，实际 ${rr.status}`)
    }
  }
  fs.rmSync(dir, { recursive: true, force: true })
  console.log('P1 zotero data exchange ok')
}

// —— 方案 P2：发布为 Zotero 子笔记、本地元数据覆盖、按版本冻结修正值 ——
{
  const { publishNoteToZotero, noteToZoteroHtml, isPublishableNote } = await import('../src/zotero-sync.js')
  const dir = '/tmp/wd-test-data-p2'
  fs.rmSync(dir, { recursive: true, force: true })
  const st = createStore(dir)
  const pid = 'p_p2'
  const t0 = '2026-01-01T00:00:00.000Z'
  st.createProject({ id: pid, name: 'P2 测试', createdAt: t0, updatedAt: t0, zotero: { libraryID: 1, collectionKey: 'ROOT', includeSubcollections: false } })
  st.saveRefs(pid, [{ key: 'IT1', title: '条目一', date: '2020' }])
  st.saveNotes(pid, [
    { id: 'n_pub', title: '我的笔记', content: '第一段 <重点>\n\n第二段 & 续行', kind: 'zotero-annotation', tags: ['甲', '乙'], source: { kind: 'zotero-annotation', itemKey: 'IT1', annotationId: 'A1', annotationKey: 'A1' }, createdAt: t0, updatedAt: t0 },
    { id: 'n_local', title: '独立笔记', content: '不回写', kind: 'local', tags: [], createdAt: t0, updatedAt: t0 },
  ])
  // HTML 生成：转义、标题、分段
  const html = noteToZoteroHtml(st.getNotes(pid)[0])
  if (!html.includes('<h2>我的笔记</h2>') || !html.includes('&lt;重点&gt;') || !html.includes('&amp;') || html.split('<p>').length < 3) throw new Error('noteToZoteroHtml 不符合预期：' + html)
  if (isPublishableNote(st.getNotes(pid)[1])) throw new Error('独立笔记不应可发布')

  const zot = {
    writes: [], exists: true,
    async writeNote(args) { this.writes.push(args); return { key: args.action === 'update' ? args.noteKey : 'PNEW' + this.writes.length } },
    async getItemDetails(k) { return this.exists ? { key: k, data: {} } : null },
  }
  // 1) 首次发布 → create，parentKey = 来源条目
  const r1 = await publishNoteToZotero(st, zot, st.getProject(pid), 'n_pub')
  let nn = st.getNotes(pid)
  let np = nn.find(n => n.id === 'n_pub')
  if (!r1.changed || r1.mode !== 'create' || zot.writes.length !== 1) throw new Error('首次发布应 create 一次：' + JSON.stringify(r1.mode))
  if (zot.writes[0].action !== 'create' || zot.writes[0].parentKey !== 'IT1' || !zot.writes[0].content.includes('第一段') || zot.writes[0].tags.join(',') !== '甲,乙') throw new Error('create 参数不符：' + JSON.stringify(zot.writes[0]).slice(0, 200))
  if (!np.zoteroPublished || np.zoteroPublished.noteKey !== 'PNEW1' || !np.zoteroPublished.contentHash) throw new Error('应记录 zoteroPublished 映射')
  // 2) 内容未变再发布 → 不调用写接口
  const r2 = await publishNoteToZotero(st, zot, st.getProject(pid), 'n_pub')
  if (r2.changed !== false || r2.same !== true || zot.writes.length !== 1) throw new Error('内容未变不应重复写：' + JSON.stringify({ changed: r2.changed, same: r2.same, writes: zot.writes.length }))
  // 3) 本地改了 → 同一子笔记 update
  nn = st.getNotes(pid); np = nn.find(n => n.id === 'n_pub'); np.content = '改过的内容'; np.updatedAt = '2026-02-02T00:00:00.000Z'; st.saveNotes(pid, nn)
  const r3 = await publishNoteToZotero(st, zot, st.getProject(pid), 'n_pub')
  if (!r3.changed || r3.mode !== 'update' || zot.writes.length !== 2 || zot.writes[1].action !== 'update' || zot.writes[1].noteKey !== 'PNEW1' || 'parentKey' in zot.writes[1]) throw new Error('再次发布应 update 同一子笔记：' + JSON.stringify(zot.writes[1]).slice(0, 200))
  if (!st.getSyncLog(pid).some(e => e.action === 'note-publish' && e.mode === 'update' && e.noteKey === 'PNEW1')) throw new Error('应记录 note-publish 日志')
  // 3b) 只改标签（正文不变）→ 也要 update，把新标签写回 Zotero
  nn = st.getNotes(pid); np = nn.find(n => n.id === 'n_pub'); np.tags = ['甲', '乙', '丙']; np.updatedAt = '2026-02-02T12:00:00.000Z'; st.saveNotes(pid, nn)
  const r3b = await publishNoteToZotero(st, zot, st.getProject(pid), 'n_pub')
  if (!r3b.changed || r3b.same || r3b.mode !== 'update' || zot.writes.length !== 3 || zot.writes[2].action !== 'update' || zot.writes[2].tags.join(',') !== '甲,乙,丙') throw new Error('只改标签也应更新 Zotero 子笔记：' + JSON.stringify({ r: r3b, w: zot.writes[2] }).slice(0, 300))
  // 4) 子笔记在 Zotero 被删 → 先查后写，重新 create 并标 recreated
  nn = st.getNotes(pid); np = nn.find(n => n.id === 'n_pub'); np.content = '再改一次'; np.updatedAt = '2026-02-03T00:00:00.000Z'; st.saveNotes(pid, nn)
  zot.exists = false
  const r4 = await publishNoteToZotero(st, zot, st.getProject(pid), 'n_pub')
  if (!r4.changed || r4.recreated !== true || r4.mode !== 'create' || zot.writes.length !== 4 || zot.writes[3].action !== 'create' || zot.writes[3].parentKey !== 'IT1') throw new Error('子笔记已删后应重新 create：' + JSON.stringify({ mode: r4.mode, recreated: r4.recreated, w: zot.writes[3] }).slice(0, 240))
  if (!r4.published.noteKey || r4.published.noteKey === 'PNEW1') throw new Error('重新 create 后应换用新 key')
  // 5) 非 Zotero 笔记 / 不存在
  const r5 = await publishNoteToZotero(st, zot, st.getProject(pid), 'n_local')
  if (r5.changed !== false || r5.reason !== 'not-publishable') throw new Error('独立笔记应拒绝发布：' + JSON.stringify(r5))
  const r6 = await publishNoteToZotero(st, zot, st.getProject(pid), 'n_missing_zzz')
  if (r6.reason !== 'not-found') throw new Error('不存在应返回 not-found')
  const rHttp = await fetch(`${base}/projects/${pid}/notes/n_missing_zzz/zotero-publish`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  if (rHttp.status !== 404) throw new Error('publish 不存在的笔记应 404，实际 ' + rHttp.status)

  // — 本地元数据覆盖：lo 写 ref-overrides.json、引用/导出用修正值、留空恢复、快照冻结修正值 —
  const seed = createStore('/tmp/wd-test-data')
  const opid = 'p_p2_override'
  seed.createProject({ id: opid, name: '覆盖测试', docTitle: '覆盖测试', createdAt: t0, updatedAt: t0, citationStyle: 'gb7714' })
  seed.saveRefs(opid, [{ key: 'RO', itemType: 'journalArticle', title: 'Zotero 原标题', creators: [{ lastName: '张', firstName: '三' }], date: '2019', publicationTitle: '测试期刊', volume: '1', pages: '10-20', tags: ['原标签'], abstractNote: 'Zotero 原摘要' }])
  seed.saveOutline(opid, [{ id: 'o1', title: '第一章', draft: '正文引用[[cite:RO]]。', doc: null, words: 10, refKeys: ['RO'], children: [] }], { outlineRevision: 1 })
  const po = await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'title', value: '本地修正题名' })
  if (!po || po.fields.join(',') !== 'title' || po.ref.title !== '本地修正题名' || !po.ref.localOverrides || po.ref.localOverrides.title !== '本地修正题名') throw new Error('覆盖接口返回不符：' + JSON.stringify(po).slice(0, 200))
  if (po.ref.localOverrideOriginals.title !== 'Zotero 原标题') throw new Error('应保留 Zotero 原值')
  const rawRefs = seed.getRefs(opid)
  if (rawRefs[0].title !== 'Zotero 原标题') throw new Error('refs.json 应保持 Zotero 原始投影，不被覆盖改写')
  if (!fs.existsSync(path.join(pdir(opid), 'ref-overrides.json'))) throw new Error('应写入 ref-overrides.json')
  const listOf = await J('GET', `/projects/${opid}/refs`)
  if (listOf.refs[0].title !== '本地修正题名' || !listOf.refs[0].localOverrides) throw new Error('GET refs 应返回有效（叠加修正）文献')
  const mdO = await J('POST', `/projects/${opid}/export`, { format: 'md' })
  const txtO = typeof mdO === 'string' ? mdO : JSON.stringify(mdO)
  if (!txtO.includes('本地修正题名') || txtO.includes('Zotero 原标题')) throw new Error('导出参考文献应使用本地修正题名：' + txtO.slice(0, 400))
  // 快照冻结的是修正后的有效文献
  const snapO = await J('POST', `/projects/${opid}/versions`, { reason: 'manual', label: '修正版' })
  const oVid = snapO && snapO.version && snapO.version.id
  const snapRefsO = seed.getVersionSnapshot(opid, oVid).refs
  if (!snapRefsO || snapRefsO[0].title !== '本地修正题名') throw new Error('版本快照应冻结本地修正后的题名：' + JSON.stringify(snapRefsO && snapRefsO[0]).slice(0, 160))
  // 与 Zotero 原值相同不存覆盖；留空恢复
  const sameO = await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'title', value: '本地修正题名' })
  if (!sameO.fields.includes('title')) throw new Error('同值仍应保持覆盖')
  await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'title', value: null })
  const backList = await J('GET', `/projects/${opid}/refs`)
  if (backList.refs[0].title !== 'Zotero 原标题' || backList.refs[0].localOverrides) throw new Error('留空应恢复 Zotero 原值：' + JSON.stringify(backList.refs[0]).slice(0, 160))
  // 与 Zotero 原值等价（作者「张, 三」/ 标签「原标签」）不存覆盖
  const sameCre = await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'creators', value: '张, 三' })
  if (sameCre.fields.includes('creators')) throw new Error('与 Zotero 原值等价的作者不应存覆盖：' + JSON.stringify(sameCre.ref.creators))
  const sameTag = await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'tags', value: '原标签' })
  if (sameTag.fields.includes('tags')) throw new Error('与 Zotero 原值等价的标签不应存覆盖：' + JSON.stringify(sameTag.ref.tags))
  // 扩展字段：作者（每行一位，外文「姓, 名」）、类型、标签（分号分隔去重）、摘要
  await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'title', value: '本地修正题名' })
  const co = await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'creators', value: '朱振武\nHawkes, David' })
  if (!Array.isArray(co.ref.creators) || co.ref.creators.length !== 2 || co.ref.creators[0].lastName !== '朱振武' || co.ref.creators[0].firstName !== '' || co.ref.creators[1].lastName !== 'Hawkes' || co.ref.creators[1].firstName !== 'David' || co.ref.creators[1].creatorType !== 'author') throw new Error('作者覆盖归一化不符：' + JSON.stringify(co.ref.creators))
  // 逐作者 creatorType：数组覆盖保留每位作者类型；只剩类型不同也应存为本地修正，并随有效文献 / 快照冻结
  const typedCo = await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'creators', value: [
    { lastName: '朱振武', firstName: '', creatorType: 'author' },
    { lastName: 'Hawkes', firstName: 'David', creatorType: 'translator' },
  ] })
  if (typedCo.ref.creators[1].creatorType !== 'translator' || !typedCo.fields.includes('creators')) throw new Error('逐作者 creatorType 覆盖不符：' + JSON.stringify(typedCo.ref.creators))
  const sameNamesDifferentType = await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'creators', value: [
    { lastName: '朱振武', firstName: '', creatorType: 'author' },
    { lastName: 'Hawkes', firstName: 'David', creatorType: 'editor' },
  ] })
  if (sameNamesDifferentType.ref.creators[1].creatorType !== 'editor' || !sameNamesDifferentType.fields.includes('creators')) throw new Error('只有 creatorType 不同仍应作为有效的作者覆盖')
  await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'creators', value: [
    { lastName: '朱振武', firstName: '', creatorType: 'author' },
    { lastName: 'Hawkes', firstName: 'David', creatorType: 'translator' },
  ] })
  if (co.ref.localOverrideOriginals.creators[0].lastName !== '张' || co.ref.localOverrideOriginals.creators[0].firstName !== '三') throw new Error('作者覆盖应保留 Zotero 原值')
  const io = await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'itemType', value: 'bookSection' })
  if (io.ref.itemType !== 'bookSection' || io.ref.localOverrideOriginals.itemType !== 'journalArticle') throw new Error('类型覆盖不符：' + JSON.stringify({ itemType: io.ref.itemType, orig: io.ref.localOverrideOriginals }))
  const to = await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'tags', value: '原标签；重要参考；重要参考' })
  if (!Array.isArray(to.ref.tags) || to.ref.tags.join('|') !== '原标签|重要参考' || to.ref.localOverrideOriginals.tags.join('|') !== '原标签') throw new Error('标签覆盖归一化 / 去重不符：' + JSON.stringify(to.ref.tags))
  const ao = await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'abstractNote', value: '本地摘要' })
  if (ao.ref.abstractNote !== '本地摘要' || ao.ref.localOverrideOriginals.abstractNote !== 'Zotero 原摘要') throw new Error('摘要覆盖不符：' + JSON.stringify(ao.ref.abstractNote))
  const rawAfter = seed.getRefs(opid)[0]
  if (rawAfter.title !== 'Zotero 原标题' || rawAfter.itemType !== 'journalArticle' || rawAfter.creators[0].lastName !== '张' || rawAfter.tags.join('|') !== '原标签' || rawAfter.abstractNote !== 'Zotero 原摘要') throw new Error('refs.json 原始投影不应被任何覆盖字段改写：' + JSON.stringify(rawAfter).slice(0, 240))
  const effList = await J('GET', `/projects/${opid}/refs`)
  const eff = effList.refs[0]
  if (eff.title !== '本地修正题名' || eff.itemType !== 'bookSection' || eff.creators[1].firstName !== 'David' || eff.tags.join('|') !== '原标签|重要参考' || eff.abstractNote !== '本地摘要' || Object.keys(eff.localOverrides).sort().join(',') !== 'abstractNote,creators,itemType,tags,title') throw new Error('有效文献应叠加全部扩展覆盖：' + JSON.stringify(eff).slice(0, 280))
  // 含本地修正的文献：引用 / 参考文献绕开 Zotero CSL（Zotero 只认库内原始元数据），走本地格式化
  const { formatDocument } = await import('../src/citations.js')
  const fakeZ = { calls: [], async getCitation(o) { this.calls.push(o); return { content: 'ZOTERO 原始输出（不应出现）' } } }
  const fdGb = await formatDocument({ chapters: seed.getOutline(opid), refs: seed.getEffectiveRefs(opid), styleKey: 'gb7714', zotero: fakeZ })
  if (fakeZ.calls.length !== 0) throw new Error('含本地修正时不应调用 Zotero get_citation：' + JSON.stringify(fakeZ.calls))
  if (!fdGb.references[0].includes('本地修正题名') || !fdGb.references[0].includes('Hawkes') || !fdGb.references[0].includes('朱振武')) throw new Error('参考文献应使用本地修正后的作者与题名：' + fdGb.references[0])
  const fdApa = await formatDocument({ chapters: seed.getOutline(opid), refs: seed.getEffectiveRefs(opid), styleKey: 'apa', zotero: fakeZ })
  if (fakeZ.calls.length !== 0 || !String(fdApa.formatted.get('o1')).includes('(朱振武 & Hawkes,') || String(fdApa.formatted.get('o1')).includes('Hawkes David')) throw new Error('APA 文内引用应使用本地修正后的作者（只显示姓，不显示名）：' + JSON.stringify({ calls: fakeZ.calls.length, text: fdApa.formatted.get('o1') }))
  const plainRefs = seed.getEffectiveRefs(opid).map(({ localOverrides, localOverrideOriginals, ...r }) => r)
  const fakeZ2 = { calls: [], async getCitation(o) { this.calls.push(o); return { content: 'ZOTERO 输出' } } }
  const fdPlain = await formatDocument({ chapters: seed.getOutline(opid), refs: plainRefs, styleKey: 'gb7714', zotero: fakeZ2 })
  if (fakeZ2.calls.length !== 1 || !fdPlain.references[0].includes('ZOTERO 输出')) throw new Error('无本地修正时仍应走 Zotero 格式化：' + JSON.stringify(fakeZ2.calls.length))
  // 扩展字段一起冻结进版本快照，并带 localCorrected 标记（按版本导出同样绕开 Zotero 原始引文）
  const snapAll = await J('POST', `/projects/${opid}/versions`, { reason: 'manual', label: '扩展修正版' })
  const snapAllRefs = seed.getVersionSnapshot(opid, snapAll.version.id).refs
  const sr = snapAllRefs[0]
  if (sr.title !== '本地修正题名' || sr.itemType !== 'bookSection' || sr.creators[1].lastName !== 'Hawkes' || sr.creators[1].creatorType !== 'translator' || sr.tags.join('|') !== '原标签|重要参考' || sr.abstractNote !== '本地摘要' || sr.localCorrected !== true) throw new Error('版本快照应冻结扩展修正值（含逐作者 creatorType）并标 localCorrected：' + JSON.stringify(sr).slice(0, 260))
  const fakeZ3 = { calls: [], async getCitation(o) { this.calls.push(o); return { content: '不应出现' } } }
  const fdSnap = await formatDocument({ chapters: seed.getOutline(opid), refs: snapAllRefs, styleKey: 'gb7714', zotero: fakeZ3 })
  if (fakeZ3.calls.length !== 0 || !fdSnap.references[0].includes('本地修正题名')) throw new Error('按版本导出应使用冻结的修正文献并绕开 Zotero：' + fdSnap.references[0])
  // 实际导出文件也带修正后的作者（服务器端链路）
  const mdAll = await J('POST', `/projects/${opid}/export`, { format: 'md' })
  const txtAll = typeof mdAll === 'string' ? mdAll : JSON.stringify(mdAll)
  if (!txtAll.includes('本地修正题名') || !txtAll.includes('Hawkes')) throw new Error('导出应使用扩展修正后的作者 / 题名：' + txtAll.slice(0, 500))
  // 留空恢复：作者恢复 Zotero 原值，其余覆盖保留
  const clearCre = await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'creators', value: null })
  if (clearCre.ref.creators[0].lastName !== '张' || clearCre.fields.includes('creators') || !clearCre.fields.includes('tags')) throw new Error('留空应仅恢复作者并保留其它覆盖：' + JSON.stringify(clearCre.fields))
  // 非法字段 / 非法类型 / 不存在的文献
  let badStatus = 0, badTypeStatus = 0, missStatus = 0
  try { await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'bogusField', value: 'x' }) } catch (e) { badStatus = /400/.test(String(e.message)) ? 400 : 500 }
  try { await J('PATCH', `/projects/${opid}/refs/RO/override`, { field: 'itemType', value: 'bad type!' }) } catch (e) { badTypeStatus = /400/.test(String(e.message)) ? 400 : 500 }
  try { await J('PATCH', `/projects/${opid}/refs/NOPE/override`, { field: 'title', value: 'x' }) } catch (e) { missStatus = /404/.test(String(e.message)) ? 404 : 500 }
  if (badStatus !== 400) throw new Error('不支持的字段应 400')
  if (badTypeStatus !== 400) throw new Error('非法的 itemType 应 400')
  if (missStatus !== 404) throw new Error('不存在的文献应 404')
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(pdir(opid), { recursive: true, force: true })
  console.log('P2 zotero data exchange ok')
}

// —— P1d/P1e：同页高亮合并 + AI 相关性排序（纯函数与处理器单测） ——
{
  const { createStore } = await import('../src/store.js')
  const { mergeSamePageNotes, groupMergeableNotes, isMergedNote, annotationIdsOf } = await import('../src/note-merge.js')
  const { parseRankSuggestion, buildRankPrompt } = await import('../src/prompts.js')
  const { sanitizeNoteRank } = await import('../src/note-order.js')
  const { checkZoteroSync, applyZoteroSync } = await import('../src/zotero-sync.js')
  const p1deDir = '/tmp/wd-test-data-p1de'
  fs.rmSync(p1deDir, { recursive: true, force: true })
  const st = createStore(p1deDir)
  const pid = 'p_unit_p1de'
  const t0 = '2026-01-01T00:00:00.000Z'
  st.createProject({ id: pid, name: 'P1 单元测试', createdAt: t0, updatedAt: t0 })
  const znote = (id, ann, page, content, o = {}) => ({
    id, title: `条目一 · p.${page} · 批注`, content, kind: 'zotero-annotation', tags: o.tags || [],
    source: { kind: 'zotero-annotation', itemKey: o.itemKey || 'IT1', attachmentKey: '', annotationId: ann, annotationType: 'highlight', page, color: o.color || '#ffd400' },
    createdAt: o.createdAt || t0, updatedAt: o.createdAt || t0,
    // 旧主题层字段：只有显式给了才写（用来验证合并不会动它）
    ...(o.legacyTopics ? { topics: o.legacyTopics } : {}),
  })
  const notes = [
    znote('m1', 'B1', 12, '第一条高亮', { createdAt: '2026-01-01T00:00:01.000Z', tags: ['甲'], legacyTopics: ['tp_a'] }),
    znote('m2', 'B2', 12, '第二条高亮', { createdAt: '2026-01-01T00:00:02.000Z', tags: ['乙'] }),
    znote('m3', 'B3', 12, '第三条高亮', { createdAt: '2026-01-01T00:00:03.000Z', color: '#5fb236' }),
    znote('m4', 'B4', 13, '另一页的高亮', { createdAt: '2026-01-06T00:00:00.000Z' }),
    { id: 'ml', title: '本地笔记', content: '不参与', kind: 'local', tags: [], createdAt: '2026-01-01T00:00:05.000Z', updatedAt: t0 },
  ]
  st.saveNotes(pid, notes)
  const proj = st.getProject(pid)
  st.saveProject({ ...proj, noteOrder: { ch1: ['m1', 'm2', 'm4'], ch1a: ['m2'] }, noteRank: { ch1: { at: t0, reasons: { m1: '理由一', m2: '理由二' } } } })
  st.saveOutline(pid, [{ id: 'ch1', title: '第一章', draft: '', noteIds: ['m1', 'm2', 'ml'], fileIds: [], refKeys: [], children: [
    { id: 'ch1a', title: '1.1 小节', draft: '', noteIds: ['m2'], fileIds: [], refKeys: [], children: [], storyboard: [] },
  ], storyboard: [{ id: 'sb1', role: 'claim', claim: '主张', evidence: [{ kind: 'note', id: 'm2' }, { kind: 'note', id: 'm1' }, { kind: 'note', id: 'ml' }] }] }])
  const groups0 = groupMergeableNotes(notes)
  if (groups0.length !== 1 || groups0[0].length !== 3) throw new Error('同页可合并分组应只有 1 组 3 条：' + JSON.stringify(groups0.map(g => g.map(n => n.id))))
  const backed = []
  const fakeTrash = { backupNote: (projectId, note) => { backed.push(note.id); return 'bk' } }
  const res = await mergeSamePageNotes(st, fakeTrash, st.getProject(pid), { noteIds: ['m1', 'm2', 'm3', 'm4', 'ml'] })
  if (res.merged.length !== 1 || res.merged[0].keepId !== 'm1' || JSON.stringify(res.merged[0].removedIds) !== JSON.stringify(['m2', 'm3']) || res.merged[0].count !== 3) throw new Error('合并结果分组不符：' + JSON.stringify(res.merged))
  if (JSON.stringify(backed.sort()) !== JSON.stringify(['m2', 'm3'])) throw new Error('被合并的原笔记应逐条备份到回收站：' + JSON.stringify(backed))
  const after = st.getNotes(pid)
  if (after.length !== 3 || !after.some(n => n.id === 'm1') || after.some(n => n.id === 'm2' || n.id === 'm3')) throw new Error('合并后应只剩保留的笔记 + 不同页 / 本地笔记：' + JSON.stringify(after.map(n => n.id)))
  const kept = after.find(n => n.id === 'm1')
  if (kept.title !== '条目一 · p.12 · 合并批注（3 条）') throw new Error('合并标题不符：' + kept.title)
  if (kept.content !== '第一条高亮\n\n第二条高亮\n\n第三条高亮') throw new Error('合并正文应按创建顺序空行拼接：' + JSON.stringify(kept.content))
  if (JSON.stringify(kept.tags) !== JSON.stringify(['甲', '乙'])) throw new Error('标签应取并集：' + JSON.stringify(kept.tags))
  if (JSON.stringify(kept.topics) !== JSON.stringify(['tp_a'])) throw new Error('合并不再动旧主题字段：保留的笔记应原样留着它自己的：' + JSON.stringify(kept.topics))
  if (!isMergedNote(kept) || kept.edited !== true || JSON.stringify(annotationIdsOf(kept)) !== JSON.stringify(['B1', 'B2', 'B3']) || kept.source.annotationId !== 'B1' || kept.source.merged !== true || kept.source.color !== '#ffd400') {
    throw new Error('合并后的来源字段不符：' + JSON.stringify(kept.source))
  }
  if (kept.createdAt !== '2026-01-01T00:00:01.000Z' || !kept.mergedAt || kept.mergedAt === t0) throw new Error('应保留原创建时间并记下 mergedAt')
  const outl = st.getOutline(pid)
  if (JSON.stringify(outl[0].noteIds) !== JSON.stringify(['m1', 'ml'])) throw new Error('章节 noteIds 应改指保留的笔记并去重：' + JSON.stringify(outl[0].noteIds))
  if (JSON.stringify(outl[0].storyboard[0].evidence.map(e => e.id)) !== JSON.stringify(['m1', 'ml'])) throw new Error('段落卡依据应改指保留的笔记并去重：' + JSON.stringify(outl[0].storyboard[0].evidence))
  if (JSON.stringify(outl[0].children[0].noteIds) !== JSON.stringify(['m1'])) throw new Error('子章节引用也应跟着改：' + JSON.stringify(outl[0].children[0].noteIds))
  const pnow = st.getProject(pid)
  if (JSON.stringify(pnow.noteOrder.ch1) !== JSON.stringify(['m1', 'm4']) || pnow.noteOrder.ch1a) throw new Error('列顺序应剪掉被合并的 id 且保留保留的笔记：' + JSON.stringify(pnow.noteOrder))
  if (!pnow.noteRank.ch1 || pnow.noteRank.ch1.reasons.m1 !== '理由一' || pnow.noteRank.ch1.reasons.m2) throw new Error('AI 理由应剪掉被合并的笔记：' + JSON.stringify(pnow.noteRank))
  if (res.revision < 1 || res.revision !== pnow.outlineRevision) throw new Error('大纲引用有改动时 revision 应 +1：' + JSON.stringify({ r: res.revision, pr: pnow.outlineRevision }))
  let err = null
  try { await mergeSamePageNotes(st, fakeTrash, st.getProject(pid), { noteIds: [] }) } catch (e) { err = e }
  if (!err || err.status !== 400) throw new Error('空选择应 400')
  err = null
  try { await mergeSamePageNotes(st, fakeTrash, st.getProject(pid), { noteIds: ['m4', 'ml', 'm1'] }) } catch (e) { err = e }
  if (!err || err.status !== 400 || !String(err.message).includes('没有同一页')) throw new Error('没有同页 ≥2 条应 400：' + (err && err.message))
  // 再次合并：已有的合并笔记 + 同页新批注 → annotationIds 顺延
  const withNew = st.getNotes(pid)
  withNew.push(znote('m5', 'B5', 12, '后来才读到的第四条', { createdAt: '2026-01-02T00:00:00.000Z' }))
  st.saveNotes(pid, withNew)
  const res2 = await mergeSamePageNotes(st, fakeTrash, st.getProject(pid), { noteIds: ['m1', 'm5'] })
  const kept2 = st.getNotes(pid).find(n => n.id === 'm1')
  if (res2.merged.length !== 1 || JSON.stringify(annotationIdsOf(kept2)) !== JSON.stringify(['B1', 'B2', 'B3', 'B5']) || kept2.title !== '条目一 · p.12 · 合并批注（4 条）' || !kept2.content.endsWith('第四条')) {
    throw new Error('再次合并应顺延批注 id 并更新标题：' + JSON.stringify({ ids: annotationIdsOf(kept2), t: kept2.title }))
  }
  if (!Array.isArray(kept2.source.memberSnapshots) || kept2.source.memberSnapshots.length !== 4 || kept2.source.memberSnapshots[2].annotationId !== 'B3' || kept2.source.memberSnapshots[1].content !== '第二条高亮') {
    throw new Error('合并笔记应保存逐成员快照（再次合并顺延）：' + JSON.stringify(kept2.source.memberSnapshots))
  }
  // 合并笔记与 Zotero 改动同步：一致算 unchanged；成员变了算 edited（不覆盖）；成员被删不算自动删
  const sp = 'p_unit_merge_sync'
  st.createProject({ id: sp, name: '合并同步', createdAt: t0, updatedAt: t0 })
  st.saveRefs(sp, [{ key: 'IT1', title: '条目一' }])
  st.saveNotes(sp, [{
    id: 'nm', title: '条目一 · p.3 · 合并批注（2 条）', content: '第一条\n\n第二条', kind: 'zotero-note', tags: [],
    source: { kind: 'zotero-note', itemKey: 'IT1', attachmentKey: '', annotationId: 'A1', annotationIds: ['A1', 'A2'], annotationType: 'note', page: 3, merged: true,
      memberSnapshots: [
        { annotationId: 'A1', title: '条目一 · p.3 · 笔记', content: '第一条', tags: [], page: 3, annotationType: 'note', attachmentKey: '' },
        { annotationId: 'A2', title: '条目一 · p.3 · 笔记', content: '第二条', tags: [], page: 3, annotationType: 'note', attachmentKey: '' },
      ] },
    edited: true, createdAt: t0, updatedAt: t0,
  }])
  const zmap = { A1: { type: 'note', content: '<p>第一条</p>', page: 3 }, A2: { type: 'note', content: '<p>第二条</p>', page: 3 } }
  const zmock = { async getAnnotations() { return Object.keys(zmap).map(id => ({ id, ...zmap[id] })) } }
  const c1 = await checkZoteroSync(st, zmock, st.getProject(sp))
  if (c1.checked !== 1 || c1.unchanged !== 1 || c1.changed.length || c1.edited.length || c1.deleted.length) throw new Error('合并笔记与 Zotero 一致时应算 unchanged：' + JSON.stringify({ ck: c1.checked, u: c1.unchanged, ch: c1.changed, ed: c1.edited, de: c1.deleted }))
  zmap.A2.content = '<p>第二条（Zotero 里改过）</p>'
  const c2 = await checkZoteroSync(st, zmock, st.getProject(sp))
  if (c2.edited.length !== 1 || c2.edited[0].noteId !== 'nm' || c2.edited[0].changes[0] !== 'content') throw new Error('成员内容变了：合并笔记只对照、归入「手动改过」保护：' + JSON.stringify(c2.edited))
  if (!Array.isArray(c2.edited[0].memberDiffs) || c2.edited[0].memberDiffs.length !== 1 || c2.edited[0].memberDiffs[0].annotationId !== 'A2'
    || c2.edited[0].memberDiffs[0].index !== 2 || !c2.edited[0].memberDiffs[0].changes.includes('content')) {
    throw new Error('合并笔记应列出哪个成员变了（成员 2 / A2 / 内容）：' + JSON.stringify(c2.edited[0].memberDiffs))
  }
  const ap = await applyZoteroSync(st, zmock, st.getProject(sp), { noteIds: ['nm'] })
  if (ap.updated !== 0 || ap.skipped !== 1 || st.getNotes(sp).find(n => n.id === 'nm').content !== '第一条\n\n第二条') throw new Error('合并笔记不能被同步覆盖：' + JSON.stringify(ap))
  zmap.A2.content = '<p>第二条</p>'
  delete zmap.A2
  const c3 = await checkZoteroSync(st, zmock, st.getProject(sp))
  if (c3.deleted.length !== 1 || c3.deleted[0].noteId !== 'nm' || !st.getNotes(sp).some(n => n.id === 'nm')) throw new Error('某个成员批注在 Zotero 里找不到：应列入已找不到、不自动删：' + JSON.stringify(c3.deleted))
  if (JSON.stringify(c3.deleted[0].missingMemberIds) !== JSON.stringify(['A2'])) throw new Error('已找不到的合并笔记应带缺失成员：' + JSON.stringify(c3.deleted[0]))
  // AI 排序解析 / 提示词 / 理由清洗
  const parsed = parseRankSuggestion('```json\n{"order":[{"i":2,"reason":"更贴题"},{"i":1,"reason":"次之"}]}\n```', 3)
  if (parsed.length !== 3 || parsed[0].i !== 2 || parsed[0].reason !== '更贴题' || parsed[1].i !== 1 || parsed[2].i !== 3 || parsed[2].reason !== '') throw new Error('排序解析不符：' + JSON.stringify(parsed))
  const parsed2 = parseRankSuggestion('{"order":[{"i":1},{"i":1},{"i":9}]}', 2)
  if (parsed2.length !== 2 || parsed2[0].i !== 1 || parsed2[1].i !== 2) throw new Error('重复 / 越界编号应被忽略并补齐：' + JSON.stringify(parsed2))
  let perr = null
  try { parseRankSuggestion('不是 JSON', 2) } catch (e) { perr = e }
  if (!perr) throw new Error('非 JSON 排序应抛错')
  const built = buildRankPrompt({
    project: { name: '测试' },
    chapters: [{ id: 'c1', title: '第一章', requirement: '交代背景', children: [] }],
    chapter: { id: 'c1', title: '第一章', requirement: '交代背景', storyboard: [{ claim: '霍译本的处理策略' }] },
    notes: [{ title: '笔记一', content: '内容一', kind: 'file-block', source: { page: 2 } }],
  })
  if (!built.system.includes('只输出 JSON') || !built.prompt.includes('【本章节】第一章') || !built.prompt.includes('【本章写作要求】交代背景') || !built.prompt.includes('1. 霍译本的处理策略') || !built.prompt.includes('- 1 第一章：交代背景') || !built.prompt.includes('[1] 笔记一（p.2，文件段落）')) throw new Error('排序提示词结构不符：' + built.prompt.slice(0, 400))
  const tr = sanitizeNoteRank({ ch1: { at: t0, reasons: { m1: ' 好  理由 ', gone: 'x' } }, none: { reasons: { m1: 'x' } }, ch_gone: { reasons: { m1: 'x' } } }, { chapterIds: ['ch1'], noteIds: ['m1'] })
  if (JSON.stringify(Object.keys(tr)) !== JSON.stringify(['ch1']) || tr.ch1.reasons.m1 !== '好 理由' || tr.ch1.reasons.gone) throw new Error('排序理由清洗不符：' + JSON.stringify(tr))
  fs.rmSync(p1deDir, { recursive: true, force: true })
  console.log('note merge & rank unit ok')

// 材料可见范围（设计稿 §8.2）：继承（自身 + 祖先）/ 汇总（自身 + 后代）/ 写作要求继承 / 提示词按汇总范围取材料
{
  const { scopeNodes, scopeNoteIds, scopeFileIds, ancestorIds, descendantIds, effectiveRequirement } = await import('../src/outline.js')
  const { buildChapterPrompt } = await import('../src/prompts.js')
  const chapters = [{
    id: 'ch1', title: '第一章', requirement: '交代背景', noteIds: ['n1'], fileIds: ['f1'], draft: '', storyboard: [], children: [
      { id: 'ch1a', title: '研究背景', requirement: '', noteIds: ['n2'], fileIds: [], draft: '', storyboard: [], children: [
        { id: 'ch1a1', title: '小节', requirement: '', noteIds: ['n3'], fileIds: [], draft: '', storyboard: [], children: [] },
      ] },
    ],
  }]
  if (ancestorIds(chapters, 'ch1a1').join(',') !== 'ch1a,ch1') throw new Error('ancestorIds should be nearest-first: ' + ancestorIds(chapters, 'ch1a1').join(','))
  if (descendantIds(chapters[0]).join(',') !== 'ch1a,ch1a1') throw new Error('descendantIds mismatch: ' + descendantIds(chapters[0]).join(','))
  if (scopeNodes(chapters, 'ch1', 'down').map(n => n.id).join(',') !== 'ch1,ch1a,ch1a1') throw new Error('scopeNodes down mismatch')
  if (scopeNodes(chapters, 'ch1a1', 'up').map(n => n.id).join(',') !== 'ch1a1,ch1a,ch1') throw new Error('scopeNodes up mismatch')
  if (scopeNoteIds(chapters, 'ch1', 'down').join(',') !== 'n1,n2,n3') throw new Error('scopeNoteIds down mismatch: ' + scopeNoteIds(chapters, 'ch1', 'down').join(','))
  if (scopeNoteIds(chapters, 'ch1a1', 'up').join(',') !== 'n3,n2,n1') throw new Error('scopeNoteIds up mismatch: ' + scopeNoteIds(chapters, 'ch1a1', 'up').join(','))
  if (scopeFileIds(chapters, 'ch1', 'down').join(',') !== 'f1') throw new Error('scopeFileIds mismatch')
  if (scopeFileIds(chapters, 'ch1a', 'down').length) throw new Error('节级汇总不应含上级章挂的资料：' + scopeFileIds(chapters, 'ch1a', 'down').join(','))
  const eff = effectiveRequirement(chapters, 'ch1a')
  if (eff.requirement !== '交代背景' || !eff.inheritedFrom || eff.inheritedFrom.id !== 'ch1') throw new Error('effectiveRequirement should inherit from ch1: ' + JSON.stringify(eff))
  chapters[0].children[0].requirement = '本节自己的要求'
  const effOwn = effectiveRequirement(chapters, 'ch1a')
  if (effOwn.requirement !== '本节自己的要求' || effOwn.inheritedFrom) throw new Error('own requirement must override inherited: ' + JSON.stringify(effOwn))
  chapters[0].children[0].requirement = ''

  const notes = [
    { id: 'n1', title: '章级笔记', content: '章级内容', kind: 'zotero-note', source: {} },
    { id: 'n2', title: '节级笔记', content: '节级内容', kind: 'zotero-note', source: {} },
    { id: 'n3', title: '小节笔记', content: '小节内容', kind: 'zotero-note', source: {} },
  ]
  const builtCh = buildChapterPrompt({ project: { name: '测试' }, chapters, chapterId: 'ch1', notes, files: [], allowedRefs: [], instruction: '', mode: 'draft' })
  if (!builtCh.prompt.includes('【笔记：章级笔记') || !builtCh.prompt.includes('【笔记：节级笔记') || !builtCh.prompt.includes('【笔记：小节笔记')) throw new Error('章级生成应吃到小节里挂的笔记：' + builtCh.prompt.slice(0, 600))
  if (builtCh.stats.notesTotal !== 3 || builtCh.stats.notesSent !== 3 || builtCh.stats.scopeNodes !== 3) throw new Error('提示词范围统计不符：' + JSON.stringify(builtCh.stats))
  if (!builtCh.stats.requirementIncluded || builtCh.stats.inheritedRequirement || builtCh.stats.planIncluded || builtCh.stats.prevTailIncluded || builtCh.stats.refsTotal !== 0 || builtCh.stats.targetWords !== 0) throw new Error('上下文清单统计不符：' + JSON.stringify(builtCh.stats))
  const builtSec = buildChapterPrompt({ project: { name: '测试' }, chapters, chapterId: 'ch1a', notes, files: [], allowedRefs: [], instruction: '', mode: 'draft' })
  if (builtSec.prompt.includes('【笔记：章级笔记')) throw new Error('节级生成不应吃到上级章的笔记（那是继承，只在界面上可见）')
  if (!builtSec.prompt.includes('写作要求（继承自「第一章」，本节可覆盖）：交代背景')) throw new Error('节级提示词应继承上级写作要求：' + builtSec.prompt.slice(0, 400))
  if (builtSec.stats.notesTotal !== 2) throw new Error('节级汇总范围应是自身 + 后代（2 条）：' + JSON.stringify(builtSec.stats))

  // 规划正文（plan）优先进入 AI 提示词；plan 为空时才回退旧主旨（gist）
  const { buildRankPrompt, buildInsightPrompt } = await import('../src/prompts.js')
  chapters[0].plan = '本章规划：先交代背景，再分两类文献。'
  chapters[0].gist = '旧章主旨'
  chapters[0].children[0].plan = ''
  chapters[0].children[0].gist = '旧节主旨'
  const planCh = buildChapterPrompt({ project: { name: '测试' }, chapters, chapterId: 'ch1', notes, files: [], allowedRefs: [], instruction: '', mode: 'draft' })
  if (!planCh.prompt.includes('本节规划（作者写作思路') || !planCh.prompt.includes('本章规划：先交代背景') || planCh.prompt.includes('旧章主旨')) throw new Error('章节提示词应优先读 plan 而非 gist：' + planCh.prompt.slice(0, 500))
  if (!planCh.stats.planIncluded || !planCh.stats.requirementIncluded) throw new Error('规划 / 要求是否带入的上下文统计不符：' + JSON.stringify(planCh.stats))
  if (!planCh.prompt.includes('｜规划：本章规划：先交代背景')) throw new Error('全书大纲行应带规划摘要：' + planCh.prompt.slice(0, 500))
  // 批次 3 #6：起草卡带入的「作者确认的段落提纲」与篇幅要求进入提示词与统计；不传则与旧行为一致
  const olCh = buildChapterPrompt({ project: { name: '测试' }, chapters, chapterId: 'ch1', notes, files: [], allowedRefs: [], instruction: '', mode: 'draft', outline: '1. 先交代研究背景\n2. 再分两类文献', lengthHint: 800 })
  if (!olCh.prompt.includes('【作者确认的段落提纲（按此顺序组织段落；不是正文，不要照抄）】\n1. 先交代研究背景\n2. 再分两类文献')) throw new Error('段落提纲应进入章节提示词：' + olCh.prompt.slice(0, 800))
  if (!olCh.prompt.includes('【篇幅要求】约 800 字（不要明显偏离；若【补充指示】另有明确字数或篇幅要求，以补充指示为准）')) throw new Error('篇幅要求应进入章节提示词：' + olCh.prompt.slice(0, 800))
  if (olCh.stats.outlineIncluded !== true || olCh.stats.outlineChars !== '1. 先交代研究背景\n2. 再分两类文献'.length || olCh.stats.lengthHint !== 800) throw new Error('提纲 / 篇幅统计不符：' + JSON.stringify(olCh.stats))
  if (planCh.prompt.includes('【作者确认的段落提纲') || planCh.prompt.includes('【篇幅要求】')) throw new Error('未传 outline / lengthHint 时提示词不应出现提纲或篇幅段：' + planCh.prompt.slice(0, 800))
  if (planCh.stats.outlineIncluded || planCh.stats.lengthHint) throw new Error('未传 outline / lengthHint 时统计应为 0：' + JSON.stringify(planCh.stats))
  const clipCh = buildChapterPrompt({ project: { name: '测试' }, chapters, chapterId: 'ch1', notes, files: [], allowedRefs: [], instruction: '', mode: 'draft', outline: '要'.repeat(2000), lengthHint: 99999 })
  if (!(clipCh.stats.outlineChars >= 1500 && clipCh.stats.outlineChars <= 1510)) throw new Error('段落提纲应裁剪到约 1500 字：' + clipCh.stats.outlineChars)
  const planSec = buildChapterPrompt({ project: { name: '测试' }, chapters, chapterId: 'ch1a', notes, files: [], allowedRefs: [], instruction: '', mode: 'draft' })
  if (!planSec.prompt.includes('本节主旨（旧版设定）') || !planSec.prompt.includes('旧节主旨')) throw new Error('plan 为空时应回退旧主旨：' + planSec.prompt.slice(0, 500))
  const rk = buildRankPrompt({ project: { name: '测试' }, chapters, chapter: { id: 'ch1', title: '第一章', plan: '排序用规划', gist: '不该出现的旧主旨', storyboard: [] }, notes: [] })
  if (!rk.prompt.includes('【本章规划】排序用规划') || rk.prompt.includes('不该出现的旧主旨')) throw new Error('排序提示词应优先读 plan：' + rk.prompt.slice(0, 500))
  const rkLegacy = buildRankPrompt({ project: { name: '测试' }, chapters, chapter: { id: 'ch1', title: '第一章', plan: '', gist: '旧版排序主旨', storyboard: [] }, notes: [] })
  if (!rkLegacy.prompt.includes('【本章主旨】旧版排序主旨')) throw new Error('排序提示词 plan 为空应回退 gist：' + rkLegacy.prompt.slice(0, 500))
  const ins = buildInsightPrompt({ project: { name: '测试' }, chapters, chapterId: 'ch1', notes: [], usedNoteIds: [] })
  if (!ins.prompt.includes('【本节规划】本章规划：先交代背景') || ins.prompt.includes('旧章主旨')) throw new Error('核心观点提示词应优先读 plan：' + ins.prompt.slice(0, 500))
  const insLegacy = buildInsightPrompt({ project: { name: '测试' }, chapters, chapterId: 'ch1a', notes: [], usedNoteIds: [] })
  if (!insLegacy.prompt.includes('【本节主旨】旧节主旨')) throw new Error('核心观点提示词 plan 为空应回退 gist：' + insLegacy.prompt.slice(0, 500))

  // 预算裁剪：超出 24000 字的笔记不整条丢弃，只列标题（设计稿 §8.2）
  const fat = Array.from({ length: 9 }, (_, i) => ({ id: 'fat' + i, title: `长笔记${i + 1}`, content: '字'.repeat(4000), kind: 'zotero-note', source: {} }))
  const fatChapters = [{ id: 'c1', title: '第一章', requirement: '', noteIds: fat.map(n => n.id), fileIds: [], draft: '', storyboard: [], children: [] }]
  const fatBuilt = buildChapterPrompt({ project: { name: '测试' }, chapters: fatChapters, chapterId: 'c1', notes: fat, files: [], allowedRefs: [], instruction: '', mode: 'draft' })
  if (fatBuilt.stats.notesTotal !== 9 || fatBuilt.stats.notesSent !== 6 || fatBuilt.stats.notesTitledOnly !== 3) throw new Error('预算裁剪统计不符：' + JSON.stringify(fatBuilt.stats))
  if (!fatBuilt.prompt.includes('【未送入正文的笔记') || !fatBuilt.prompt.includes('- 长笔记7') || !fatBuilt.prompt.includes('- 长笔记9')) throw new Error('超出预算的笔记应只列标题：' + fatBuilt.prompt.slice(-600))
  if (fatBuilt.prompt.includes('【笔记：长笔记7')) throw new Error('超出预算的笔记不应带正文')
  // 批次 R2：章节 / 规划两套材料文案必须保持各自现状（S1 共用 gatherScopeMaterials 后不得串文案）
  if (!fatBuilt.prompt.includes('【未送入正文的笔记（仅标题，供判断是否需要；不要臆造其内容）】') || !fatBuilt.prompt.includes('（本节及下级小节共 9 条笔记；受篇幅预算限制，已送入 6 条笔记，另有 3 条仅列标题）')) throw new Error('章节生成超出预算的文案变了：' + fatBuilt.prompt.slice(-700))
  const { buildPlanPrompt } = await import('../src/prompts.js')
  const fatPlan = buildPlanPrompt({ project: { name: '测试' }, chapters: fatChapters, chapterId: 'c1', notes: fat, allowedRefs: [] })
  if (!fatPlan.prompt.includes('【未送入正文的笔记（仅标题，不要臆造内容）】') || !fatPlan.prompt.includes('（本节及下级共 9 条笔记；已送入 6 条笔记，另有 3 条仅列标题）')) throw new Error('规划生成超出预算的文案变了：' + fatPlan.prompt.slice(-700))
  if (fatPlan.stats.notesTotal !== 9 || fatPlan.stats.notesSent !== 6 || fatPlan.stats.notesTitledOnly !== 3 || fatPlan.stats.scopeNodes !== 1) throw new Error('规划生成上下文统计不符：' + JSON.stringify(fatPlan.stats))
  console.log('material scope unit ok')
}

// 批次 R2：共享 LLM JSON 抽取与代码围栏剥离（S23）
{
  const { stripLlmCodeFence, extractLlmJsonObject, tryParseLlmJsonObject } = await import('../src/shared/llm-json.js')
  if (stripLlmCodeFence('```json\n{"a":1}\n```') !== '{"a":1}') throw new Error('stripLlmCodeFence json 失败')
  if (stripLlmCodeFence('```\n{"a":1}\n```') !== '{"a":1}') throw new Error('stripLlmCodeFence 无语言标记失败')
  if (stripLlmCodeFence('```markdown\n# 标题\n```', 'markdown') !== '# 标题') throw new Error('stripLlmCodeFence markdown 失败')
  if (stripLlmCodeFence('```JSON\n{"a":1}\n```', 'json') !== '{"a":1}') throw new Error('stripLlmCodeFence 大小写失败')
  const got = extractLlmJsonObject('说明文字\n```json\n{"a":1,"b":"x"}\n```\n结尾说明', 'NO_JSON', 'BAD_JSON')
  if (got.a !== 1 || got.b !== 'x') throw new Error('extractLlmJsonObject 未在围栏/噪声文本中取到对象')
  let msg = ''
  try { extractLlmJsonObject('没有花括号', 'NO_JSON', 'BAD_JSON') } catch (e) { msg = e.message }
  if (msg !== 'NO_JSON') throw new Error('extractLlmJsonObject 缺失对象文案不符：' + msg)
  msg = ''
  try { extractLlmJsonObject('{bad}', 'NO_JSON', 'BAD_JSON') } catch (e) { msg = e.message }
  if (msg !== 'BAD_JSON') throw new Error('extractLlmJsonObject 非法 JSON 文案不符：' + msg)
  if (tryParseLlmJsonObject('前言 {bad} 后记') !== null) throw new Error('tryParseLlmJsonObject 遇非法 JSON 应返回 null')
  const tolerant = tryParseLlmJsonObject('```json\n[1] 前言 {"ok":true}\n```')
  if (!tolerant || tolerant.ok !== true) throw new Error('tryParseLlmJsonObject 应容错解析对象')
  // 各严格解析入口的错误文案逐条锁定（模型输出无花括号时）
  const { parseAuditSuggestion, parseRankSuggestion, parseInsightSuggestion, parseNoteLinkSuggestions, parseClassifySuggestions, parseOutlineAuditSuggestion, parseManuscriptIssues } = await import('../src/prompts.js')
  const cases = [
    ['audit', () => parseAuditSuggestion('无', ''), '模型返回的不是有效的 JSON 检查结果'],
    ['rank', () => parseRankSuggestion('无', 1), '模型返回的不是有效的 JSON 排序'],
    ['insight', () => parseInsightSuggestion('无', 1), '模型返回的不是有效的 JSON 核心观点'],
    ['outlineAudit', () => parseOutlineAuditSuggestion('无', { chapters: [], notes: [] }), '模型返回的不是有效的 JSON 检查结果'],
    ['manuscript', () => parseManuscriptIssues('无', { chapters: [] }), '模型返回的不是有效的 JSON 统稿结果'],
    ['noteLink', () => parseNoteLinkSuggestions('无', { chapters: [] }), '模型返回的不是有效的 JSON 挂接建议'],
    ['classify', () => parseClassifySuggestions('无', { chapters: [], notes: [] }), '模型返回的不是有效的 JSON 归类建议'],
  ]
  for (const [name, fn, want] of cases) {
    let gotMsg = ''
    try { fn() } catch (e) { gotMsg = e.message }
    if (gotMsg !== want) throw new Error('JSON 解析错误文案不符（' + name + '）：' + gotMsg)
  }
  console.log('shared llm-json unit ok')
}
}

// 架构评审回归：共用纯函数、快照去重与保留、写队列
{
  const { createStore } = await import('../src/store.js')
  const { createSnapshot, AUTO_SNAPSHOT_KEEP, isAutoSnapshot } = await import('../src/versions.js')
  const { findChapter, flattenOutline, countWords } = await import('../src/outline.js')
  const archDir = '/tmp/wd-test-data-arch'
  fs.rmSync(archDir, { recursive: true, force: true })
  const archStore = createStore(archDir)
  const archPid = 'p_arch'
  const archNow = new Date().toISOString()
  archStore.createProject({ id: archPid, name: '架构回归', createdAt: archNow, updatedAt: archNow })
  const mkChapters = (n, draft) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, title: `第 ${i} 章`, requirement: '', targetWords: 0, draft: `${draft} ${i}`, noteIds: [], fileIds: [], refKeys: [], children: [] }))

  // 服务端与客户端共用的纯函数（src/shared/outline-core.js）
  const tree = [{ id: 'a', title: 'A', draft: '汉字两个', children: [{ id: 'a1', title: 'A1', draft: '', children: [] }] }]
  const hit = findChapter(tree, 'a1')
  if (!hit || hit.depth !== 1 || hit.index !== 0 || hit.parent.id !== 'a' || hit.siblings !== tree[0].children) throw new Error('findChapter: 子章节应返回 depth=1 / index=0 / parent / siblings')
  if (findChapter(tree, 'zzz') !== null) throw new Error('findChapter: 找不到应返回 null')
  if (flattenOutline(tree).map(x => x.node.id).join(',') !== 'a,a1') throw new Error('flattenOutline 顺序错误')
  if (flattenOutline(null).length !== 0) throw new Error('flattenOutline(null) 应返回空数组')
  if (countWords('汉字两个 [[cite:X]] word') !== 5) throw new Error('countWords 结果不符：' + countWords('汉字两个 [[cite:X]] word'))
  if (countWords(undefined) !== 0) throw new Error('countWords(undefined) 应为 0')

  // 快照去重：自动快照内容未变则跳过，手动快照照建
  archStore.saveOutline(archPid, mkChapters(2, '初稿'))
  const s1 = createSnapshot(archStore, archPid, { reason: 'before-generate' })
  const s2 = createSnapshot(archStore, archPid, { reason: 'before-revise' })
  if (s2.skipped !== true || s2.id !== s1.id) throw new Error('内容未变时自动快照应跳过并复用最新快照')
  if (archStore.getVersionIndex(archPid).length !== 1) throw new Error('被跳过的快照不应进索引')
  const m1 = createSnapshot(archStore, archPid, { label: '手动', reason: 'manual' })
  if (m1.skipped || m1.id === s1.id || archStore.getVersionIndex(archPid).length !== 2) throw new Error('手动快照内容没变也应新建')
  archStore.saveOutline(archPid, mkChapters(2, '改稿'))
  const s3 = createSnapshot(archStore, archPid, { reason: 'before-generate' })
  if (s3.skipped || archStore.getVersionIndex(archPid).length !== 3) throw new Error('内容变化后自动快照应新建')

  // 自动快照只留最近 N 个，快照文件同步删除；手动快照不动
  for (let i = 0; i < AUTO_SNAPSHOT_KEEP + 5; i++) {
    archStore.saveOutline(archPid, mkChapters(2, `第 ${i} 版`))
    createSnapshot(archStore, archPid, { reason: 'before-generate' })
  }
  const archIndex = archStore.getVersionIndex(archPid)
  const autos = archIndex.filter(isAutoSnapshot)
  const manuals = archIndex.filter(v => !isAutoSnapshot(v))
  if (autos.length !== AUTO_SNAPSHOT_KEEP) throw new Error(`自动快照应保留 ${AUTO_SNAPSHOT_KEEP} 个，实际 ${autos.length}`)
  if (manuals.length !== 1) throw new Error('手动快照不应被裁剪')
  const snapFiles = fs.readdirSync(`${pdir(archPid, archDir)}/versions`)
  if (snapFiles.length !== archIndex.length) throw new Error(`快照文件数（${snapFiles.length}）应与索引条数（${archIndex.length}）一致`)
  // 自动快照裁剪后，被裁快照独占的正文 blob 应一起回收：versionBlobs/ 剩下的必须正好是剩余快照引用的那些
  const archBlobDir = `${pdir(archPid, archDir)}/versionBlobs`
  const archBlobs = fs.readdirSync(archBlobDir).sort()
  const archRefs = new Set()
  for (const f of snapFiles) {
    const snap = JSON.parse(fs.readFileSync(`${pdir(archPid, archDir)}/versions/${f}`, 'utf8'))
    const walkRefs = nodes => { for (const n of (Array.isArray(nodes) ? nodes : [])) { if (n && n.draftRef) archRefs.add(n.draftRef); if (n) walkRefs(n.children) } }
    walkRefs(snap.chapters)
  }
  if (archBlobs.join(',') !== [...archRefs].sort().join(',')) throw new Error(`versionBlobs 应与剩余快照引用一致：blob=${archBlobs.length} refs=${archRefs.size}`)
  // 快照损坏读不出来时整体放弃回收，不删任何 blob
  fs.writeFileSync(`${pdir(archPid, archDir)}/versions/v_corrupt.json`, '{bad json')
  const gcRes = archStore.gcVersionBlobs(archPid)
  if (!gcRes.skipped || fs.readdirSync(archBlobDir).length !== archBlobs.length) throw new Error('快照损坏时 gcVersionBlobs 应跳过而非删 blob')
  fs.rmSync(`${pdir(archPid, archDir)}/versions/v_corrupt.json`)
  if (!archStore.getVersionSnapshot(archPid, archIndex[0].id).contentHash) throw new Error('快照应带 contentHash')
  fs.rmSync(archDir, { recursive: true, force: true })
  console.log('shared fns / snapshot dedupe / retention ok', autos.length, manuals.length)
}

// 整书提交快照：章节元数据、正文 blob 去重、旧快照兼容
{
  const { createStore } = await import('../src/store.js')
  const { createSnapshot } = await import('../src/versions.js')
  const { draftFingerprint, countWords } = await import('../src/outline.js')
  const dir = '/tmp/wd-test-data-commit'
  fs.rmSync(dir, { recursive: true, force: true })
  const store = createStore(dir)
  const pid = 'p_commit'
  const now = new Date().toISOString()
  store.createProject({ id: pid, name: '提交测试', outlineRevision: 0, createdAt: now, updatedAt: now })
  const mk = texts => texts.map((t, i) => ({ id: `c${i}`, title: `第${i}章`, requirement: '', targetWords: 0, draft: t, noteIds: [], fileIds: [], refKeys: [], children: [] }))
  const chapters = mk(['第一章初稿内容', '第二章初稿内容'])
  store.saveOutline(pid, chapters)

  const c1 = createSnapshot(store, pid, { label: '', reason: 'commit' })
  if (c1.reason !== 'commit' || !/^未命名提交 \d{2}-\d{2} \d{2}:\d{2}$/.test(c1.label)) throw new Error('commit snapshot default label/reason wrong: ' + c1.label)
  if (!c1.chapterMeta || c1.chapterMeta.c0.h !== draftFingerprint('第一章初稿内容') || c1.chapterMeta.c0.t !== '第0章' || c1.chapterMeta.c0.w !== countWords('第一章初稿内容')) throw new Error('commit chapterMeta mismatch')
  if (!Array.isArray(c1.chapterOrder) || c1.chapterOrder.join(',') !== 'c0,c1') throw new Error('commit chapterOrder mismatch')
  const blobDir = `${pdir(pid, dir)}/versionBlobs`
  if (fs.readdirSync(blobDir).length !== 2) throw new Error('commit should write one blob per non-empty chapter')
  const manifest1 = fs.readFileSync(`${pdir(pid, dir)}/versions/${c1.id}.json`, 'utf8')
  if (manifest1.includes('第一章初稿内容')) throw new Error('snapshot manifest should reference blobs instead of duplicating full drafts')

  chapters[0] = { ...chapters[0], draft: '第一章初稿内容（改）' }
  store.saveOutline(pid, chapters)
  const c2 = createSnapshot(store, pid, { label: '第二章初稿', reason: 'commit' })
  if (c2.parentId !== c1.id) throw new Error('commit parentId should point to previous commit')
  if (fs.readdirSync(blobDir).length !== 3) throw new Error('unchanged chapter content should reuse blob; got ' + fs.readdirSync(blobDir).length)
  const snap1 = store.getVersionSnapshot(pid, c1.id)
  const snap2 = store.getVersionSnapshot(pid, c2.id)
  if (!snap1 || !snap2 || snap1.chapters[0].draft !== '第一章初稿内容' || snap2.chapters[0].draft !== '第一章初稿内容（改）' || snap2.chapters[1].draft !== '第二章初稿内容') throw new Error('snapshot rehydrate drafts failed')
  if ('draftRef' in snap2.chapters[0]) throw new Error('snapshot API should not leak draftRef')

  const countBefore = store.getVersionIndex(pid).length
  const c3 = createSnapshot(store, pid, { label: '空提交', reason: 'commit' })
  if (!c3.skipped || !c3.unchanged || c3.id !== c2.id) throw new Error('commit with unchanged content should be skipped as unchanged')
  if (store.getVersionIndex(pid).length !== countBefore) throw new Error('skipped unchanged commit must not add history entry')
  const a1 = createSnapshot(store, pid, { reason: 'before-generate' })
  const a2 = createSnapshot(store, pid, { reason: 'before-revise' })
  if (a2.skipped !== true || a2.id !== a1.id) throw new Error('auto snapshot dedupe should still work after commits')
  // 改了标题但正文没变，也算有提交变化
  chapters[1] = { ...chapters[1], title: '第1章（改名）' }
  store.saveOutline(pid, chapters)
  const countBeforeC4 = store.getVersionIndex(pid).length
  const c4 = createSnapshot(store, pid, { label: '', reason: 'commit' })
  if (c4.unchanged || c4.id === c2.id || c4.parentId !== c2.id) throw new Error('title-only change should create a new commit')
  const idxAfter = store.getVersionIndex(pid)
  if (idxAfter[0].id !== c4.id || idxAfter.length !== countBeforeC4 + 1) throw new Error('title-only commit should append one entry')

  // 旧格式快照（直接存完整 draft）仍可读取
  const legacy = { id: 'v_legacy', label: '旧快照', reason: 'manual', createdAt: now, wordCount: 5, chapterCount: 1, writtenCount: 1, contentHash: 'legacy', chapters: [{ id: 'old', title: '旧章', draft: '旧格式正文', children: [] }] }
  fs.writeFileSync(`${pdir(pid, dir)}/versions/v_legacy.json`, JSON.stringify(legacy))
  const legacySnap = store.getVersionSnapshot(pid, 'v_legacy')
  if (!legacySnap || legacySnap.chapters[0].draft !== '旧格式正文') throw new Error('legacy full-draft snapshot should remain readable')
  fs.rmSync(dir, { recursive: true, force: true })
  console.log('commit snapshot metadata / blob dedupe / legacy compatibility ok')
}

// 草稿拆分与按章保存（架构评审 P2-5）：outline.json 只存结构，每章草稿单独成文件
{
  const { createStore } = await import('../src/store.js')
  const { createSnapshot } = await import('../src/versions.js')
  const { draftFingerprint } = await import('../src/outline.js')
  const splitDir = '/tmp/wd-test-data-split'
  fs.rmSync(splitDir, { recursive: true, force: true })
  const st = createStore(splitDir)
  const sp = 'p_split'
  const now = new Date().toISOString()
  st.createProject({ id: sp, name: '拆分回归', createdAt: now, updatedAt: now })
  const dir = `${pdir(sp, splitDir)}`

  // 1) 旧格式（草稿内联在 outline.json）首次读取即拆分，并保留备份
  const legacy = [
    { id: 'c1', title: '第一章', requirement: '', targetWords: 100, draft: '旧格式草稿一', noteIds: [], fileIds: [], refKeys: [], children: [{ id: 'c1a', title: '1.1', draft: '', children: [] }] },
    { id: 'c2', title: '第二章', draft: '旧格式草稿二', children: [] },
  ]
  fs.writeFileSync(`${dir}/outline.json`, JSON.stringify(legacy))
  const hydrated = st.getOutline(sp)
  if (hydrated[0].draft !== '旧格式草稿一' || hydrated[0].children[0].draft !== '' || hydrated[1].draft !== '旧格式草稿二') throw new Error('旧格式读取应原样返回草稿')
  if (hydrated[0].draftHash !== undefined) throw new Error('水合后不应把 draftHash 暴露给调用方')
  const rawAfter = JSON.parse(fs.readFileSync(`${dir}/outline.json`, 'utf8'))
  if (JSON.stringify(rawAfter).includes('旧格式草稿')) throw new Error('拆分后 outline.json 不应再含草稿正文')
  if (!rawAfter[0].draftHash || !rawAfter[1].draftHash) throw new Error('拆分后应记录每章 draftHash')
  if (fs.readFileSync(`${dir}/chapters/c1.md`, 'utf8') !== '旧格式草稿一' || fs.readFileSync(`${dir}/chapters/c2.md`, 'utf8') !== '旧格式草稿二') throw new Error('章节文件内容不符')
  if (fs.existsSync(`${dir}/chapters/c1a.md`)) throw new Error('空草稿不应生成文件')
  const backups = () => fs.readdirSync(dir).filter(f => f.startsWith('outline.json.pre-split-')).length
  if (backups() !== 1) throw new Error('拆分前应备份一份 outline.json，实际 ' + backups())
  st.getOutline(sp)
  if (backups() !== 1) throw new Error('重复读取不应重复拆分')

  // 2) 增量写：只改一章，其他章节文件不动
  const m1 = fs.statSync(`${dir}/chapters/c1.md`).mtimeMs
  const m2 = fs.statSync(`${dir}/chapters/c2.md`).mtimeMs
  const next = st.getOutline(sp)
  next[1].draft = '改过的草稿二'
  st.saveOutline(sp, next)
  if (fs.statSync(`${dir}/chapters/c1.md`).mtimeMs !== m1) throw new Error('未改动的章节文件不应重写')
  if (fs.statSync(`${dir}/chapters/c2.md`).mtimeMs === m2 || fs.readFileSync(`${dir}/chapters/c2.md`, 'utf8') !== '改过的草稿二') throw new Error('改动的章节文件应重写')
  if (st.getOutline(sp)[1].draft !== '改过的草稿二') throw new Error('改动应能读回')

  // 3) 快照仍然带整书草稿；恢复时写回章节文件
  const snap = createSnapshot(st, sp, { label: '拆分前', reason: 'manual' })
  const snapChapters = st.getVersionSnapshot(sp, snap.id).chapters
  if (snapChapters[1].draft !== '改过的草稿二') throw new Error('快照应保留草稿正文')

  // 4) 删章与清空：旧草稿进 .trash/chapters
  const next2 = st.getOutline(sp)
  next2[0].draft = ''
  st.saveOutline(sp, next2.slice(0, 1))
  if (fs.existsSync(`${dir}/chapters/c1.md`) || fs.existsSync(`${dir}/chapters/c2.md`)) throw new Error('被清空/被删除的章节文件应移走')
  const trashed = fs.readdirSync(`${dir}/.trash/chapters`).filter(n => !fs.statSync(`${dir}/.trash/chapters/${n}`).isDirectory())
  if (trashed.length !== 2) throw new Error('应有两份旧草稿进 .trash/chapters，实际 ' + trashed.join(','))

  st.saveOutline(sp, snapChapters)
  if (fs.readFileSync(`${dir}/chapters/c1.md`, 'utf8') !== '旧格式草稿一' || fs.readFileSync(`${dir}/chapters/c2.md`, 'utf8') !== '改过的草稿二') throw new Error('恢复快照应把草稿写回章节文件')

  // 5) 草稿文件缺失：告警并按空草稿处理，不影响其他章节
  fs.rmSync(`${dir}/chapters/c1.md`)
  const afterMissing = st.getOutline(sp)
  if (afterMissing[0].draft !== '' || afterMissing[1].draft !== '改过的草稿二') throw new Error('缺失的章节文件应按空草稿处理')

  // 6) 文件优先：旧实例把空草稿写回 outline.json 时，不覆盖章节文件
  const raw2 = JSON.parse(fs.readFileSync(`${dir}/outline.json`, 'utf8'))
  raw2[1].draft = ''
  fs.writeFileSync(`${dir}/outline.json`, JSON.stringify(raw2))
  if (st.getOutline(sp)[1].draft !== '改过的草稿二') throw new Error('章节文件应优先于 outline.json 里的旧草稿字段')

  // 7) 共用指纹：稳定、区分不同文本
  if (draftFingerprint('abc') !== draftFingerprint('abc') || draftFingerprint('abc') === draftFingerprint('abd') || draftFingerprint('') !== draftFingerprint(undefined)) throw new Error('draftFingerprint 应稳定且区分不同文本')
  fs.rmSync(splitDir, { recursive: true, force: true })

  // 8) 按章保存接口：PUT /projects/:id/chapters/:cid/draft
  const cur = await J('GET', `/projects/${pid}/outline`)
  const target = cur.chapters[0]
  const oldFp = draftFingerprint(target.draft || '')
  const put1 = await J('PUT', `/projects/${pid}/chapters/${target.id}/draft`, { draft: '按章保存的正文', baseHash: oldFp })
  if (put1.hash !== draftFingerprint('按章保存的正文') || put1.revision !== cur.revision) throw new Error('按章保存应返回新指纹，且不改动结构 revision')
  if (fs.readFileSync(`${pdir(pid)}/chapters/${target.id}.md`, 'utf8') !== '按章保存的正文') throw new Error('按章保存应写入章节文件')
  const got = await J('GET', `/projects/${pid}/outline`)
  if (got.chapters[0].draft !== '按章保存的正文') throw new Error('按章保存后应能读回')
  if (JSON.stringify(JSON.parse(fs.readFileSync(`${pdir(pid)}/outline.json`, 'utf8'))).includes('按章保存的正文')) throw new Error('outline.json 不应含草稿正文')
  const stale = await fetch(`${base}/projects/${pid}/chapters/${target.id}/draft`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draft: '别人的正文', baseHash: oldFp }) })
  if (stale.status !== 409 || (await stale.json()).code !== 'CHAPTER_CONFLICT') throw new Error('baseHash 过期应返回 409 CHAPTER_CONFLICT，实际 ' + stale.status)
  if (fs.readFileSync(`${pdir(pid)}/chapters/${target.id}.md`, 'utf8') !== '按章保存的正文') throw new Error('冲突时不应改动章节文件')
  const missing = await fetch(`${base}/projects/${pid}/chapters/c_nope/draft`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draft: 'x' }) })
  if (missing.status !== 404) throw new Error('未知章节应返回 404，实际 ' + missing.status)
  const forced = await J('PUT', `/projects/${pid}/chapters/${target.id}/draft`, { draft: '强制覆盖的正文' })
  if (forced.hash !== draftFingerprint('强制覆盖的正文')) throw new Error('不带 baseHash 应直接保存')
  const afterForced = await J('GET', `/projects/${pid}/outline`)
  const whole = await J('PUT', `/projects/${pid}/outline`, { chapters: afterForced.chapters, baseRevision: afterForced.revision })
  if (whole.chapters[0].draft !== '强制覆盖的正文') throw new Error('整棵保存后草稿应保持一致')
  console.log('chapter draft split ok', put1.revision, forced.revision, whole.revision)

  // 8b) 结构-only 提交：PUT /outline 不带正文时保留磁盘上的草稿；别处按章保存正文不会让结构 revision 变化（不再误报冲突），
  //     结构保存也不会覆盖别人刚写的正文
  const snapA = await J('GET', `/projects/${pid}/outline`)
  const structA = snapA.chapters.map(n => ({ id: n.id, title: n.title, requirement: n.requirement, gist: n.gist, plan: n.plan, targetWords: n.targetWords, noteIds: n.noteIds, fileIds: n.fileIds, refKeys: n.refKeys, storyboard: n.storyboard, done: n.done, children: [] }))
  // 窗口 B 在 A 之后按章保存了第一章新正文（结构 revision 应保持不变）
  const bSave = await J('PUT', `/projects/${pid}/chapters/${target.id}/draft`, { draft: '窗口B的新正文', baseHash: draftFingerprint('强制覆盖的正文') })
  if (bSave.revision !== snapA.revision) throw new Error('按章保存不应改变结构 revision')
  // A 用自己手里的结构快照保存：不应 409，且正文不应被 A 的旧副本覆盖
  const keepMine = await J('PUT', `/projects/${pid}/outline`, { chapters: structA.map(c => c.id === target.id ? { ...c, title: '窗口A改的标题' } : c), baseRevision: snapA.revision })
  if (keepMine.chapters[0].title !== '窗口A改的标题') throw new Error('结构-only 保存应更新标题')
  if (keepMine.revision !== snapA.revision + 1) throw new Error('结构变化应把 revision 加 1')
  if (keepMine.chapters[0].draft !== '窗口B的新正文') throw new Error('结构-only 保存不应覆盖别处新写的正文：' + keepMine.chapters[0].draft)
  const gotAfterStruct = await J('GET', `/projects/${pid}/outline`)
  if (gotAfterStruct.chapters[0].draft !== '窗口B的新正文') throw new Error('结构-only 保存后读回正文应保持一致')
  if (fs.readFileSync(`${pdir(pid)}/chapters/${target.id}.md`, 'utf8') !== '窗口B的新正文') throw new Error('结构-only 保存不应改写章节文件')
  const staleStruct = await fetch(`${base}/projects/${pid}/outline`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chapters: structA, baseRevision: snapA.revision }) })
  if (staleStruct.status !== 409 || (await staleStruct.json()).code !== 'OUTLINE_CONFLICT') throw new Error('结构 revision 过期应 409 OUTLINE_CONFLICT，实际 ' + staleStruct.status)

  // 8c) 注释并发：PUT /comments 带过期 baseHash 应 409，带当前指纹应成功
  const curC = await J('GET', `/projects/${pid}/chapters/${target.id}/doc`)
  const staleComments = await fetch(`${base}/projects/${pid}/chapters/${target.id}/comments`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ comments: [{ id: 'cm_x', marker: 1, body: 'x' }], baseHash: 'deadbeef' }) })
  const staleCommentsBody = await staleComments.json()
  if (staleComments.status !== 409 || staleCommentsBody.code !== 'CHAPTER_CONFLICT') throw new Error('注释 baseHash 过期应 409 CHAPTER_CONFLICT，实际 ' + staleComments.status)
  if (staleCommentsBody.error !== '这一章的注释已在别处被修改（另一个窗口或恢复操作），请刷新项目后再编辑') throw new Error('注释冲突文案被改动：' + JSON.stringify(staleCommentsBody))
  // 无注释时 commentFingerprint([]) 为空串
  const okComments = await J('PUT', `/projects/${pid}/chapters/${target.id}/comments`, { comments: [{ id: 'cm_x', marker: 1, body: 'x' }], baseHash: '' })
  if (okComments.comments.length !== 1 || okComments.revision !== curC.revision) throw new Error('带当前指纹保存注释应成功且不改结构 revision')
  console.log('structure-only outline ok', keepMine.revision, okComments.hash)
}

// 写队列：并发的改名与保存大纲都要落盘（不能互相覆盖 project.json）
{
  const before = await J('GET', `/projects/${pid}/outline`)
  const [, put] = await Promise.all([
    J('PATCH', `/projects/${pid}`, { name: '并发改名' }),
    J('PUT', `/projects/${pid}/outline`, { chapters: before.chapters, baseRevision: before.revision }),
  ])
  if (put.revision !== before.revision + 1) throw new Error('并发保存大纲应把 revision 加 1')
  const after = await J('GET', `/projects/${pid}`)
  if (after.project.name !== '并发改名') throw new Error('并发改名丢失：' + after.project.name)
  if (after.project.outlineRevision !== before.revision + 1) throw new Error(`并发后 revision 应为 ${before.revision + 1}，实际 ${after.project.outlineRevision}`)
  console.log('write queue ok', after.project.name, after.project.outlineRevision)
}

// —— 整理视图的列顺序（列 = 章节）与笔记采纳（挑选导入）——
{
  const colNote = (await J('POST', `/projects/${pid}/notes`, { title: '列顺序测试笔记', content: '列顺序测试内容' })).note
  const beforeCount = (await J('GET', `/projects/${pid}/notes?summary=1`)).notes.length
  // 主题层已并入大纲：不再有主题清单、不再有批量打主题接口，笔记上也不再写 topics
  const noTopics = await J('PATCH', `/projects/${pid}`, { topics: [{ name: '研究对象' }] })
  if (noTopics.project.topics) throw new Error('主题层已并入大纲：PATCH 不应再写 project.topics：' + JSON.stringify(noTopics.project.topics))
  const putTopics = await J('PUT', `/projects/${pid}/notes/${colNote.id}`, { topics: ['tp_unknown'] })
  if (putTopics.note.topics) throw new Error('主题层已并入大纲：PUT 笔记不应再写 note.topics：' + JSON.stringify(putTopics.note.topics))
  const noBatch = await fetch(`${base}/projects/${pid}/notes/topics`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ noteIds: [colNote.id], add: ['tp_a'] }) })
  if (noBatch.status !== 404) throw new Error('批量打主题接口应已下线（404），实际 ' + noBatch.status)
  // 整理视图列顺序：只保留真实存在的章节与笔记（列 = 章节 + 未归类）
  const chId = (await J('GET', `/projects/${pid}/outline`)).chapters[0].id
  const orderRes = await J('PATCH', `/projects/${pid}`, { noteOrder: { [chId]: [colNote.id, colNote.id, 'nope'], c_gone: [colNote.id], none: [] } })
  if (JSON.stringify(orderRes.project.noteOrder) !== JSON.stringify({ [chId]: [colNote.id] })) throw new Error('列顺序应只保留真实章节与笔记并去重：' + JSON.stringify(orderRes.project.noteOrder))
  const orderRead = await J('GET', `/projects/${pid}`)
  if (JSON.stringify(orderRead.project.noteOrder) !== JSON.stringify({ [chId]: [colNote.id] })) throw new Error('列顺序应落盘：' + JSON.stringify(orderRead.project.noteOrder))
  // 候选池 / 采纳：用不存在的条目，避免依赖真实 Zotero 数据（不写库）
  const cand = await J('POST', `/projects/${pid}/notes/zotero-candidates`, { itemKeys: ['__none__'] })
  if (!Array.isArray(cand.candidates) || cand.candidates.length !== 0 || cand.items.length !== 0) throw new Error('候选池应按条目过滤：' + JSON.stringify(cand).slice(0, 200))
  const adoptNone = await J('POST', `/projects/${pid}/notes/adopt`, { keys: ['__none__::x'], topics: ['tp_abcdef12'] })
  if (adoptNone.added !== 0 || adoptNone.ignored !== 1) throw new Error('采纳不存在的候选应全部计入 ignored：' + JSON.stringify(adoptNone))
  const adoptEmpty = await fetch(`${base}/projects/${pid}/notes/adopt`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keys: [] }) })
  if (adoptEmpty.status !== 400) throw new Error('空选择应返回 400，实际 ' + adoptEmpty.status)
  const afterCount = (await J('GET', `/projects/${pid}/notes?summary=1`)).notes.length
  if (afterCount !== beforeCount) throw new Error(`候选 / 采纳冒烟不应改动笔记数：${beforeCount} → ${afterCount}`)
  console.log('note columns & adopt ok')
}

// —— 旧主题层一次性迁移：打开项目时把主题名落成标签（幂等，旧字段原样保留）——
{
  const seed = createStore('/tmp/wd-test-data')
  const legacyId = 'p_legacy_topics'
  const t0 = '2026-01-01T00:00:00.000Z'
  seed.createProject({ id: legacyId, name: '旧主题项目', createdAt: t0, updatedAt: t0, topics: [{ id: 'tp_legacy01', name: '报道动词' }, { id: 'tp_legacy02', name: '译者声音' }] })
  seed.saveNotes(legacyId, [
    { id: 'lg_a', title: '笔记甲', content: 'x', tags: [], topics: ['tp_legacy01', 'tp_gone'], createdAt: t0, updatedAt: t0 },
    { id: 'lg_b', title: '笔记乙', content: 'y', tags: ['既有'], topics: ['tp_legacy01', 'tp_legacy02'], createdAt: t0, updatedAt: t0 },
  ])
  const opened = await J('GET', `/projects/${legacyId}`)
  const migrated = (await J('GET', `/projects/${legacyId}/notes`)).notes
  const byId = new Map(migrated.map(n => [n.id, n]))
  if (JSON.stringify(byId.get('lg_a').tags) !== JSON.stringify(['报道动词'])) throw new Error('旧主题名应落成标签：' + JSON.stringify(byId.get('lg_a').tags))
  if (JSON.stringify(byId.get('lg_b').tags) !== JSON.stringify(['既有', '报道动词', '译者声音'])) throw new Error('已有标签应保留、主题名追加在后：' + JSON.stringify(byId.get('lg_b').tags))
  if (JSON.stringify(byId.get('lg_a').topics) !== JSON.stringify(['tp_legacy01', 'tp_gone']) || (opened.project.topics || []).length !== 2) throw new Error('旧字段应原样保留（备份 + 可重复执行）')
  await J('GET', `/projects/${legacyId}`)
  const again = (await J('GET', `/projects/${legacyId}/notes`)).notes
  if (JSON.stringify(again.find(n => n.id === 'lg_b').tags) !== JSON.stringify(['既有', '报道动词', '译者声音'])) throw new Error('迁移应幂等：' + JSON.stringify(again.find(n => n.id === 'lg_b').tags))
  console.log('legacy topics migration ok')
}

// —— P3：Zotero 改动同步接口（只读检查 + 空选择 400 + 应用后不再报改动） ——
{
  const syncCheck = await J('POST', `/projects/${pid}/notes/zotero-sync/check`, {})
  if (!syncCheck || !Array.isArray(syncCheck.changed) || !Array.isArray(syncCheck.edited) || !Array.isArray(syncCheck.deleted)) throw new Error('同步检查返回结构不符：' + JSON.stringify(syncCheck).slice(0, 200))
  const syncEmpty = await fetch(`${base}/projects/${pid}/notes/zotero-sync/apply`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ noteIds: [] }) })
  if (syncEmpty.status !== 400) throw new Error('同步空选择应返回 400，实际 ' + syncEmpty.status)
  if (syncCheck.changed.length) {
    const target = syncCheck.changed[0]
    const ap = await J('POST', `/projects/${pid}/notes/zotero-sync/apply`, { noteIds: [target.noteId] })
    if (typeof ap.updated !== 'number' || ap.updated !== 1) throw new Error('同步应用应更新 1 条：' + JSON.stringify(ap).slice(0, 200))
    const recheck = await J('POST', `/projects/${pid}/notes/zotero-sync/check`, {})
    if (recheck.changed.some(r => r.noteId === target.noteId)) throw new Error('应用后该笔记不应再报改动')
  }
  console.log('zotero sync check/apply ok', 'changed', syncCheck.changed.length, 'edited', syncCheck.edited.length, 'deleted', syncCheck.deleted.length, 'unchanged', syncCheck.unchanged)
}

// —— 批次 6：旧资料 / 全文 / 向量路由已摘除；derived 只剩检索索引 ——
{
  const upMd = await fetch(`${base}/projects/${pid}/files/raw-upload?name=${encodeURIComponent('旧资料.md')}`, { method: 'POST', body: Buffer.from('# 标题\n\n正文', 'utf8') })
  const upMdJson = await upMd.json()
  const oldFileId = upMdJson.file && upMdJson.file.id
  if (!oldFileId) throw new Error('raw-upload 仍应可用（供导入中心与正文插图）：' + JSON.stringify(upMdJson).slice(0, 200))
  const removedRoutes = [
    ['POST', `/projects/${pid}/notes/file-candidates`, { fileId: oldFileId }],
    ['POST', `/projects/${pid}/notes/adopt-files`, { fileId: oldFileId, keys: [] }],
    ['GET', `/projects/${pid}/files/${oldFileId}/table`, null],
    ['GET', '/fulltext/status', null],
    ['POST', `/projects/${pid}/fulltext/extract`, {}],
    ['GET', '/fulltext/settings', null],
    ['PUT', '/fulltext/settings', {}],
    ['POST', '/fulltext/ocr/test', {}],
    ['GET', '/embedding/settings', null],
    ['PUT', '/embedding/settings', {}],
    ['GET', '/embedding/status', null],
    ['DELETE', '/embedding/cache', null],
    ['GET', '/paper-cards', null],
    ['POST', '/paper-cards', {}],
  ]
  for (const [method, url, body] of removedRoutes) {
    const r = await fetch(`${base}${url}`, { method, ...(body !== null ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) })
    if (r.status !== 404) throw new Error(`旧路由应已摘除 ${method} ${url} 应 404，实际 ${r.status}`)
  }
  const ds0 = await J('GET', '/derived/status')
  if (typeof ds0.bytes !== 'number' || typeof ds0.indexFiles !== 'number' || 'fulltextCount' in ds0) throw new Error('derived/status 只应统计索引缓存：' + JSON.stringify(ds0))
  console.log('batch6 old routes removed + derived status ok')
}

// —— P1d / P1e：同页合并与 AI 相关性排序接口冒烟（整理视图的列 = 章节）——
{
  const t0 = '2026-01-01T00:00:00.000Z'
  const seed = createStore('/tmp/wd-test-data')
  const nowNotes = seed.getNotes(pid)
  const mk = (id, ann, content, page) => ({ id, title: `合并测试条目 · p.${page} · 批注`, content, kind: 'zotero-annotation', tags: [], source: { kind: 'zotero-annotation', itemKey: 'ITEM_H', attachmentKey: '', annotationId: ann, annotationType: 'highlight', page, color: '#ffd400' }, createdAt: t0, updatedAt: t0 })
  seed.saveNotes(pid, [...nowNotes,
    mk('h_m1', 'H1', '同页高亮一', 20),
    mk('h_m2', 'H2', '同页高亮二', 20),
    mk('h_m3', 'H3', '同页高亮三', 20),
    mk('h_m4', 'H4', '单条章节的笔记', 21),
  ])
  // 三列：待排序章节挂 3 条、单条章节挂 1 条、跨章章节挂 2 条（其中 h_m1 同时挂在待排序章节）
  seed.saveOutline(pid, [...seed.getOutline(pid),
    { id: 'ch_rank_a', title: '待排序章节', requirement: '比较两位译者的处理', targetWords: 0, draft: '', noteIds: ['h_m1', 'h_m2', 'h_m3'], fileIds: [], refKeys: [], storyboard: [{ id: 'sb_r1', role: 'claim', claim: '霍译本更接近原文', evidence: [] }], children: [] },
    { id: 'ch_rank_b', title: '单条章节', requirement: '', targetWords: 0, draft: '', noteIds: ['h_m4'], fileIds: [], refKeys: [], storyboard: [], children: [] },
    { id: 'ch_rank_c', title: '跨章章节', requirement: '', targetWords: 0, draft: '', noteIds: ['h_m1', 'h_m4'], fileIds: [], refKeys: [], storyboard: [], children: [] },
  ])
  const badCol = await fetch(`${base}/projects/${pid}/notes/rank`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chapterId: 'none', provider: 'mock', model: 'mock-fast' }) })
  if (badCol.status !== 400) throw new Error('未归类列不应能 AI 排序：' + badCol.status)
  const badSmall = await fetch(`${base}/projects/${pid}/notes/rank`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chapterId: 'ch_rank_b', provider: 'mock', model: 'mock-fast' }) })
  if (badSmall.status !== 400) throw new Error('一列不足 2 条应返回 400：' + badSmall.status)
  const badChapter = await fetch(`${base}/projects/${pid}/notes/rank`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chapterId: 'ch_gone', provider: 'mock', model: 'mock-fast' }) })
  if (badChapter.status !== 400) throw new Error('不存在的章节应返回 400：' + badChapter.status)
  const rankRes = await J('POST', `/projects/${pid}/notes/rank`, { chapterId: 'ch_rank_a', provider: 'mock', model: 'mock-fast' })
  if (!lastLlmPrompt.includes('【本章节】待排序章节') || !lastLlmPrompt.includes('1. 霍译本更接近原文') || !lastLlmPrompt.includes('[1] 合并测试条目 · p.20 · 批注')) throw new Error('排序提示词没带上章节 / 计划条目 / 笔记：' + lastLlmPrompt.slice(0, 300))
  if (JSON.stringify(rankRes.order) !== JSON.stringify(['h_m3', 'h_m2', 'h_m1'])) throw new Error('AI 排序结果应倒序落盘：' + JSON.stringify(rankRes.order))
  if (!rankRes.rank || rankRes.rank.reasons.h_m3 !== '理由3' || rankRes.rank.reasons.h_m1 !== '理由1') throw new Error('理由未写入：' + JSON.stringify(rankRes.rank))
  if (JSON.stringify(rankRes.project.noteOrder.ch_rank_a) !== JSON.stringify(['h_m3', 'h_m2', 'h_m1'])) throw new Error('noteOrder 未更新：' + JSON.stringify(rankRes.project.noteOrder))
  const rankNote = (await J('GET', `/projects/${pid}/notes/h_m1`)).note
  if (rankNote.content !== '同页高亮一' || 'topics' in rankNote) throw new Error('AI 排序不应改笔记内容')
  // 跨章章节：取「这一章挂着的全部笔记」，而不是大纲顺序里第一个挂它的章节（h_m1 的第一个章节是 ch_rank_a）
  const crossRes = await J('POST', `/projects/${pid}/notes/rank`, { chapterId: 'ch_rank_c', provider: 'mock', model: 'mock-fast' })
  if (!lastLlmPrompt.includes('【本章节】跨章章节') || !lastLlmPrompt.includes('同页高亮一') || !lastLlmPrompt.includes('单条章节的笔记')) throw new Error('跨章章节的排序提示词应带上本章挂着的全部笔记：' + lastLlmPrompt.slice(0, 300))
  if (JSON.stringify(crossRes.order) !== JSON.stringify(['h_m4', 'h_m1'])) throw new Error('跨章章节的排序结果应按提示词倒序：' + JSON.stringify(crossRes.order))
  if (JSON.stringify((await J('GET', `/projects/${pid}`)).project.noteOrder.ch_rank_a) !== JSON.stringify(['h_m3', 'h_m2', 'h_m1'])) throw new Error('排另一章不应改动别的章节顺序')
  const undo = await J('PATCH', `/projects/${pid}`, { noteRank: {} })
  const beforeSummaryNote = (await J('GET', `/projects/${pid}/notes/h_m1`)).note
  const sumRes = await J('POST', `/projects/${pid}/notes/h_m1/summary`, { provider: 'mock', model: 'mock-fast' })
  if (!lastLlmPrompt.includes('卡片小标题') || !lastLlmPrompt.includes('同页高亮一')) throw new Error('AI 摘要提示词没带上笔记正文：' + lastLlmPrompt.slice(0, 300))
  if (!sumRes.note.aiSummary || sumRes.note.aiSummary.text !== '测试摘要小标题' || sumRes.note.aiSummary.baseUpdatedAt !== beforeSummaryNote.updatedAt) throw new Error('AI 摘要未正确写入 / 清洗：' + JSON.stringify(sumRes.note.aiSummary))
  const afterSummaryNote = (await J('GET', `/projects/${pid}/notes/h_m1`)).note
  if (afterSummaryNote.content !== beforeSummaryNote.content || afterSummaryNote.title !== beforeSummaryNote.title || afterSummaryNote.updatedAt !== beforeSummaryNote.updatedAt) throw new Error('AI 摘要不应改笔记正文 / 标题 / 更新时间')
  const missingSummary = await fetch(`${base}/projects/${pid}/notes/h_missing/summary`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast' }) })
  if (missingSummary.status !== 404) throw new Error('不存在笔记的 AI 摘要应返回 404：' + missingSummary.status)
  if (Object.keys(undo.project.noteRank || {}).length !== 0) throw new Error('撤销应清空 noteRank：' + JSON.stringify(undo.project.noteRank))
  const mergedRes = await J('POST', `/projects/${pid}/notes/merge`, { noteIds: ['h_m1', 'h_m2', 'h_m3', 'h_m4'] })
  if (mergedRes.merged.length !== 1 || mergedRes.merged[0].keepId !== 'h_m1' || JSON.stringify(mergedRes.merged[0].removedIds) !== JSON.stringify(['h_m2', 'h_m3']) || mergedRes.merged[0].count !== 3) throw new Error('合并接口结果不符：' + JSON.stringify(mergedRes.merged))
  const keptNote = (await J('GET', `/projects/${pid}/notes/h_m1`)).note
  if (keptNote.kind !== 'zotero-annotation' || !keptNote.source.merged || JSON.stringify(keptNote.source.annotationIds) !== JSON.stringify(['H1', 'H2', 'H3']) || keptNote.content !== '同页高亮一\n\n同页高亮二\n\n同页高亮三' || keptNote.title !== '合并测试条目 · p.20 · 合并批注（3 条）') throw new Error('合并后的笔记不符：' + JSON.stringify(keptNote).slice(0, 300))
  const afterMergeNotes = (await J('GET', `/projects/${pid}/notes?summary=1`)).notes
  if (afterMergeNotes.some(n => n.id === 'h_m2' || n.id === 'h_m3') || !afterMergeNotes.some(n => n.id === 'h_m4')) throw new Error('合并后应只剩保留的笔记与未参与的笔记')
  const noGroup = await fetch(`${base}/projects/${pid}/notes/merge`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ noteIds: ['h_m1', 'h_m4'] }) })
  if (noGroup.status !== 400) throw new Error('没有同页 ≥2 条应返回 400：' + noGroup.status)
  const emptyMerge = await fetch(`${base}/projects/${pid}/notes/merge`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ noteIds: [] }) })
  if (emptyMerge.status !== 400) throw new Error('空选择合并应返回 400：' + emptyMerge.status)
  console.log('note merge & rank api ok')
}

// —— P3：核心观点（只读接口，不落盘）——
{
  const t0 = '2026-01-01T00:00:00.000Z'
  const seed = createStore('/tmp/wd-test-data')
  const mk = (id, title, content) => ({ id, title, content, kind: 'zotero-note', tags: [], source: { itemKey: 'ITEM_I' }, createdAt: t0, updatedAt: t0 })
  seed.saveNotes(pid, [...seed.getNotes(pid), mk('i_1', '观点笔记一', '霍译本更贴近原文的叙事节奏。'), mk('i_2', '观点笔记二', '闵福德在注释里保留了双关。'), mk('i_3', '观点笔记三', '两人对俗语的处理策略不同。')])
  seed.saveOutline(pid, [...seed.getOutline(pid),
    { id: 'ch_ins', title: '核心观点章', requirement: '比较两位译者的处理策略', targetWords: 0, draft: '', noteIds: ['i_1'], fileIds: [], refKeys: [], storyboard: [{ id: 'sb_i', role: 'claim', claim: '已有观点', evidence: [{ kind: 'note', id: 'i_1' }] }], children: [
      { id: 'ch_ins_sub', title: '核心观点节', requirement: '', targetWords: 0, draft: '', noteIds: ['i_2', 'i_3'], fileIds: [], refKeys: [], storyboard: [], children: [] },
    ] },
  ])
  const badSmall = await fetch(`${base}/projects/${pid}/chapters/ch_rank_b/insights`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast' }) })
  if (badSmall.status !== 400) throw new Error('不足 2 条笔记应返回 400：' + badSmall.status)
  const badChapter = await fetch(`${base}/projects/${pid}/chapters/ch_gone/insights`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast' }) })
  if (badChapter.status !== 404) throw new Error('不存在的章节应返回 404：' + badChapter.status)
  const noModel = await fetch(`${base}/projects/${pid}/chapters/ch_ins/insights`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) })
  const noModelBody = await noModel.json().catch(() => ({}))
  if (noModel.status !== 400 || !/未选择模型/.test(String(noModelBody.error || ''))) throw new Error('未选择模型应返回 400 而不是 500：' + noModel.status + ' ' + JSON.stringify(noModelBody))
  const before = (await J('GET', `/projects/${pid}/outline`)).chapters
  const insRes = await J('POST', `/projects/${pid}/chapters/ch_ins/insights`, { provider: 'mock', model: 'mock-fast' })
  if (!lastLlmPrompt.includes('【待聚类笔记】（共 3 条）')) throw new Error('核心观点应吃汇总范围（自身 + 后代）的笔记：' + lastLlmPrompt.slice(0, 400))
  if (!lastLlmPrompt.includes('【本章节】核心观点章') || !lastLlmPrompt.includes('比较两位译者的处理策略') || !lastLlmPrompt.includes('1. 已有观点')) throw new Error('核心观点提示词应带上本节标题 / 写作要求 / 已有计划条目：' + lastLlmPrompt.slice(0, 400))
  if (!lastLlmPrompt.includes('已在计划条目里用过')) throw new Error('已在计划里用过的笔记应在提示词里标出来')
  if (insRes.insights.length !== 2) throw new Error('越界编号与没挂笔记的观点应被丢掉，剩 2 条：' + JSON.stringify(insRes.insights))
  if (JSON.stringify(insRes.insights[0].noteIds) !== JSON.stringify(['i_1', 'i_2']) || insRes.insights[0].claim !== '观点一' || insRes.insights[0].reason !== '理由一') throw new Error('第一条观点应挂前两条笔记：' + JSON.stringify(insRes.insights[0]))
  if (JSON.stringify(insRes.insights[1].noteIds) !== JSON.stringify(['i_3'])) throw new Error('越界编号应被丢掉，只留范围内那条：' + JSON.stringify(insRes.insights[1]))
  if (insRes.notesTotal !== 3) throw new Error('notesTotal 应是汇总范围的条数：' + insRes.notesTotal)
  const after = (await J('GET', `/projects/${pid}/outline`)).chapters
  if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error('核心观点接口是只读的，不应改动大纲')
  // 子节：只有自己的 2 条笔记；写作要求从上级继承
  const subRes = await J('POST', `/projects/${pid}/chapters/ch_ins_sub/insights`, { provider: 'mock', model: 'mock-fast' })
  if (!lastLlmPrompt.includes('【待聚类笔记】（共 2 条）')) throw new Error('子节应只吃自己的笔记：' + lastLlmPrompt.slice(0, 400))
  if (!lastLlmPrompt.includes('继承自「核心观点章」')) throw new Error('子节应继承上级写作要求：' + lastLlmPrompt.slice(0, 400))
  if (subRes.insights.length !== 2 || JSON.stringify(subRes.insights[0].noteIds) !== JSON.stringify(['i_2', 'i_3']) || JSON.stringify(subRes.insights[1].noteIds) !== JSON.stringify(['i_3'])) throw new Error('子节观点清洗结果不符：' + JSON.stringify(subRes.insights))
  console.log('chapter insights api ok')
}

// —— llm / Zotero 依赖错误的 HttpError 语义（400 输入错误 / 503 依赖不可用，不再一律 500）——
{
  const { streamText } = await import('../src/llm.js')
  const { ZoteroClient } = await import('../src/zotero.js')
  const { HttpError } = await import('../src/http.js')
  let e400 = null
  try { await streamText(fakeCtx, { provider: '', model: '', prompt: 'x' }) } catch (err) { e400 = err }
  if (!(e400 instanceof HttpError) || e400.status !== 400 || !/未选择模型/.test(e400.message)) throw new Error('未选择模型应抛 HttpError(400)：' + (e400 && e400.status) + ' ' + (e400 && e400.message))
  let e503 = null
  try { await streamText({}, { provider: 'mock', model: 'mock-fast', prompt: 'x' }) } catch (err) { e503 = err }
  if (!(e503 instanceof HttpError) || e503.status !== 503 || !/llm 服务未就绪/.test(e503.message)) throw new Error('llm 未就绪应抛 HttpError(503)：' + (e503 && e503.status) + ' ' + (e503 && e503.message))
  let ez = null
  try { await new ZoteroClient('http://127.0.0.1:1/mcp').rpc('ping') } catch (err) { ez = err }
  if (!(ez instanceof HttpError) || ez.status !== 503 || !/无法连接 Zotero MCP 服务/.test(ez.message)) throw new Error('Zotero 连接失败应抛 HttpError(503)：' + (ez && ez.status) + ' ' + (ez && ez.message))
  console.log('llm / zotero HttpError semantics ok')
}


// —— P2：章节富文本文档（chapters/<cid>.json）与旧 Markdown 惰性迁移 ——
{
  const cp = (await J('POST', '/projects', { name: '章节富文本测试' })).project.id
  const out = await J('PUT', `/projects/${cp}/outline`, { chapters: [{ id: 'c_doc', title: '章节富文本', draft: '旧正文[^1]引用[[cite:KEY1]]\n\n## 小节' }] })
  const c0 = out.chapters[0]
  const g0 = await J('GET', `/projects/${cp}/chapters/c_doc/doc`)
  if (g0.hasDoc !== false || !JSON.stringify(g0.doc).includes('comment_ref') || !JSON.stringify(g0.doc).includes('citation')) throw new Error('legacy chapter doc should derive comment_ref/citation nodes: ' + JSON.stringify(g0.doc).slice(0, 300))
  if ((await J('GET', `/projects/${cp}/outline`)).chapters[0].hasDoc) throw new Error('legacy chapter should not report hasDoc before first doc save')
  const newDoc = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '粗体', marks: [{ type: 'strong' }] }, { type: 'comment_ref', attrs: { marker: 2 } }, { type: 'citation', attrs: { key: 'KEY1' } }] },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '小节' }] },
  ] }
  const bad = await fetch(`${base}/projects/${cp}/chapters/c_doc/doc`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ doc: newDoc, baseHash: 'stale' }) })
  if (bad.status !== 409) throw new Error('stale doc baseHash should return 409: ' + bad.status)
  // 单章保存也要刷新 project.updatedAt（首页项目列表按它排序 / 显示最近编辑）
  const pjFile = `${pdir(cp)}/project.json`
  const pjOld = JSON.parse(fs.readFileSync(pjFile, 'utf8')); pjOld.updatedAt = '2000-01-01T00:00:00.000Z'; fs.writeFileSync(pjFile, JSON.stringify(pjOld, null, 1))
  const saved = await J('PUT', `/projects/${cp}/chapters/c_doc/doc`, { doc: newDoc, baseHash: g0.hash })
  if (typeof saved.hash !== 'string' || typeof saved.docHash !== 'string' || saved.wordCount < 3) throw new Error('put chapter doc should return hashes and word count: ' + JSON.stringify(saved))
  if (JSON.parse(fs.readFileSync(pjFile, 'utf8')).updatedAt === '2000-01-01T00:00:00.000Z') throw new Error('单章富文本保存应刷新 project.updatedAt')
  const o1 = (await J('GET', `/projects/${cp}/outline`)).chapters[0]
  if (!o1.hasDoc || 'doc' in o1) throw new Error('outline list should flag hasDoc without embedding doc')
  if (o1.draft !== '**粗体**[^2][[cite:KEY1]]\n\n## 小节') throw new Error('derived markdown mismatch: ' + o1.draft)
  const g1 = await J('GET', `/projects/${cp}/chapters/c_doc/doc`)
  if (!g1.hasDoc || !JSON.stringify(g1.doc).includes('comment_ref') || !JSON.stringify(g1.doc).includes('citation')) throw new Error('stored chapter doc should roundtrip')
  // 结构保存（改标题 / 排序）不带 doc 时，正文未变则应保留 JSON 文档
  await J('PUT', `/projects/${cp}/outline`, { chapters: [{ ...o1, title: '改名后的章节' }] })
  if (!(await J('GET', `/projects/${cp}/outline`)).chapters[0].hasDoc) throw new Error('structure PUT without doc should keep doc when draft unchanged')
  const g2 = await J('GET', `/projects/${cp}/chapters/c_doc/doc`)
  if (!g2.hasDoc || !JSON.stringify(g2.doc).includes('citation')) throw new Error('structure PUT should not wipe chapter doc')
  // 旧文本接口改了正文：旧 JSON 作废，下次按新 Markdown 惰性迁移
  const legacySave = await J('PUT', `/projects/${cp}/chapters/c_doc/draft`, { draft: '旧接口改后的正文', baseHash: saved.hash })
  const o2 = (await J('GET', `/projects/${cp}/outline`)).chapters[0]
  if (o2.hasDoc) throw new Error('legacy draft save should invalidate rich doc')
  const g3 = await J('GET', `/projects/${cp}/chapters/c_doc/doc`)
  if (g3.hasDoc !== false || !JSON.stringify(g3.doc).includes('旧接口改后的正文')) throw new Error('invalidated doc should be re-derived from new draft')
  // 整树 PUT 带 draft 不带 doc（旧文本调用）：正文以提交的 draft 为准，不能被旧 JSON 文档重算覆盖
  await J('PUT', `/projects/${cp}/chapters/c_doc/doc`, { doc: newDoc, baseHash: g3.baseHash })
  await J('PUT', `/projects/${cp}/outline`, { chapters: [{ id: 'c_doc', title: '旧文本整树提交', draft: '整树提交的新正文' }] })
  const o4 = (await J('GET', `/projects/${cp}/outline`)).chapters[0]
  if (o4.draft !== '整树提交的新正文') throw new Error('PUT /outline with draft only should keep submitted draft: ' + o4.draft)
  if (o4.hasDoc) throw new Error('PUT /outline with changed draft should invalidate old doc')
  console.log('chapter rich doc save / lazy migrate / structure preserve / legacy invalidate ok')
}

// —— 笔记分组文字 noteGaps：随大纲保存清洗；删除笔记时顺延给后一条 ——
{
  const gp = (await J('POST', '/projects', { name: '笔记分组测试' })).project.id
  const ga = (await J('POST', `/projects/${gp}/notes`, { title: '分组甲', content: '甲' })).note.id
  const gb = (await J('POST', `/projects/${gp}/notes`, { title: '分组乙', content: '乙' })).note.id
  const gc = (await J('POST', `/projects/${gp}/notes`, { title: '分组丙', content: '丙' })).note.id
  const put = await J('PUT', `/projects/${gp}/outline`, {
    chapters: [{
      id: 'c_gap', title: '分组测试', requirement: '', targetWords: 0, draft: '',
      noteIds: [ga, gb, gc],
      noteGaps: { [ga]: '重点一\r\n说明', [gb]: '', bogus: '应丢弃', [gc]: '重点三', '$': '收尾说明' },
      fileIds: [], refKeys: [], storyboard: [], children: [],
    }],
  })
  const gaps0 = put.chapters[0].noteGaps
  if (!gaps0 || gaps0[ga] !== '重点一\n说明' || gaps0[gb] !== undefined || gaps0.bogus !== undefined || gaps0[gc] !== '重点三' || gaps0['$'] !== '收尾说明') throw new Error('PUT /outline 应清洗并保留 noteGaps：' + JSON.stringify(gaps0))
  const got = (await J('GET', `/projects/${gp}/outline`)).chapters[0].noteGaps
  if (!got || got[ga] !== '重点一\n说明' || got[gc] !== '重点三' || got['$'] !== '收尾说明') throw new Error('GET /outline 应读回 noteGaps：' + JSON.stringify(got))

  const delA = await J('DELETE', `/projects/${gp}/notes/${ga}`)
  const gaps1 = delA.chapters[0].noteGaps
  if (gaps1[ga] !== undefined || gaps1[gb] !== '重点一\n说明') throw new Error('删除带分组文字的笔记应把文字顺延给后一条：' + JSON.stringify(gaps1))
  const delB = await J('DELETE', `/projects/${gp}/notes/${gb}`)
  const gaps2 = delB.chapters[0].noteGaps
  if (gaps2[gb] !== undefined || gaps2[gc] !== '重点一\n说明\n重点三') throw new Error('连续删除时应把文字顺延并合并到后一条：' + JSON.stringify(gaps2))
  const delC = await J('DELETE', `/projects/${gp}/notes/${gc}`)
  const gaps3 = delC.chapters[0].noteGaps
  if (gaps3[gc] !== undefined || gaps3['$'] !== '重点一\n说明\n重点三\n收尾说明') throw new Error('最后一条笔记被删后分组文字应落到末尾 $：' + JSON.stringify(gaps3))
  console.log('noteGaps sanitize / persist / delete transfer ok')
}

// —— P8：Zotero 内嵌截图 / Referred in 回链解析 + 图片端点 + zotero:// url 打开 ——
{
  const { parseZoteroNoteMedia, locateZoteroImage, loadZoteroNoteMedia, clearZoteroMediaCache } = await import('../src/zotero-media.js')
  const ann = encodeURIComponent(JSON.stringify({ annotationKey: 'ANN123', pageLabel: '6', color: '#ffd400' }))
  const html = `<div data-schema-version="8"><h1>标题</h1><p>正文</p><p><img alt="" data-attachment-key="ATT123" data-annotation="${ann}"></p><p>Referred in <a href="zotero://note/u/NOTEK9/?ignore=1&amp;line=85">第三章 标题/3.1 节</a></p><p>Referred in <a href="https://example.com/x">外链</a></p></div>`
  const parsed = parseZoteroNoteMedia(html)
  if (parsed.images.length !== 1 || parsed.images[0].annotationKey !== 'ANN123' || parsed.images[0].attachmentKey !== 'ATT123' || parsed.images[0].page !== '6') throw new Error('内嵌截图解析不符：' + JSON.stringify(parsed.images))
  if (parsed.referred.length !== 1 || parsed.referred[0].key !== 'NOTEK9' || parsed.referred[0].url !== 'zotero://note/u/NOTEK9/?ignore=1&line=85' || !parsed.referred[0].label.includes('第三章')) throw new Error('Referred in 解析不符：' + JSON.stringify(parsed.referred))

  const zd = '/tmp/wd-test-zotero-data'
  fs.rmSync(zd, { recursive: true, force: true })
  fs.mkdirSync(`${zd}/storage/ATT123`, { recursive: true })
  fs.writeFileSync(`${zd}/storage/ATT123/image.png`, Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]))
  fs.mkdirSync(`${zd}/cache/library`, { recursive: true })
  fs.writeFileSync(`${zd}/cache/library/CACHE1.png`, Buffer.from([0x89, 0x50, 0x4e, 0x47, 9]))
  if (!locateZoteroImage('ANN123', 'ATT123', zd)) throw new Error('应能在 storage/<附件>/image.png 找到截图')
  if (!locateZoteroImage('CACHE1', '', zd)) throw new Error('应能在 cache/library/<批注>.png 找到截图')
  if (locateZoteroImage('../evil', '', zd) || locateZoteroImage('NOPE', 'NOPE', zd)) throw new Error('非法 key / 不存在的文件不应命中')
  clearZoteroMediaCache()
  const loaded = await loadZoteroNoteMedia({ getAnnotation: async () => ({ content: html }) }, { annotationId: 'ANN123', libraryID: 1 })
  if (loaded.images.length !== 1 || loaded.referred.length !== 1) throw new Error('loadZoteroNoteMedia 应解析原始 HTML：' + JSON.stringify(loaded))
  const offline = await loadZoteroNoteMedia({ getAnnotation: async () => { throw new Error('down') } }, { annotationId: 'OFFLINE', libraryID: 1 })
  if (!offline.offline || offline.images.length !== 0) throw new Error('Zotero 不可用时应静默返回 offline + 空结果')

  process.env.WRITING_DESK_ZOTERO_DATA_DIR = zd
  const zp = (await J('POST', '/projects', { name: 'Zotero 截图测试' })).project.id
  const localNote = (await J('POST', `/projects/${zp}/notes`, { title: '本地', content: '正文 [图片批注 · p.3]' })).note
  const localMedia = await J('GET', `/projects/${zp}/notes/${localNote.id}/zotero-media`)
  if (localMedia.images.length !== 0 || localMedia.referred.length !== 0) throw new Error('本地笔记不应返回 Zotero 媒体：' + JSON.stringify(localMedia))
  const hitRes = await fetch(`${base}/projects/${zp}/zotero-image?key=ANN123&att=ATT123`)
  if (hitRes.status !== 200 || hitRes.headers.get('content-type') !== 'image/png' || (await hitRes.arrayBuffer()).byteLength !== 7) throw new Error('zotero-image 命中应返回 PNG 字节：' + hitRes.status)
  if (hitRes.headers.get('x-content-type-options') !== 'nosniff') throw new Error('zotero-image 应带 nosniff')
  const cacheRes = await fetch(`${base}/projects/${zp}/zotero-image?key=CACHE1`)
  if (cacheRes.status !== 200) throw new Error('zotero-image 应支持 cache/library 兜底：' + cacheRes.status)
  const missRes = await fetch(`${base}/projects/${zp}/zotero-image?key=NOPE&att=NOPE`)
  if (missRes.status !== 404) throw new Error('zotero-image 缺失应 404：' + missRes.status)
  // 批次 11：Zotero 截图按需固化到项目文件库（懒落盘：只有显式 materialize 才复制；按截图标识去重；固化后可当项目图片读 raw）
  const filesBefore11 = (await J('GET', `/projects/${zp}/files`)).files
  const mat1 = await J('POST', `/projects/${zp}/zotero-image/materialize`, { key: 'ANN123', att: 'ATT123', page: '5', itemKey: 'ITEM1' })
  const matFile = mat1.file || {}
  if (mat1.reused !== false || matFile.kind !== 'image' || matFile.mime !== 'image/png' || matFile.size !== 7 || matFile.name !== 'Zotero截图-p5-ANN123.png' || !matFile.zoteroShot || matFile.zoteroShot.sig !== 'ANN123' || matFile.zoteroShot.key !== 'ANN123' || matFile.zoteroShot.att !== 'ATT123' || matFile.zoteroShot.page !== '5' || matFile.zoteroShot.itemKey !== 'ITEM1') throw new Error('materialize 返回文件记录不符：' + JSON.stringify(mat1))
  const filesAfter11 = (await J('GET', `/projects/${zp}/files`)).files
  if (filesAfter11.length !== filesBefore11.length + 1 || !filesAfter11.some(f => f.id === matFile.id && f.kind === 'image')) throw new Error('固化后项目文件库应多出一张图片文件')
  const matRaw = await fetch(`${base}/projects/${zp}/files/${matFile.id}/raw`)
  const matBuf = Buffer.from(await matRaw.arrayBuffer())
  if (matRaw.status !== 200 || matBuf.length !== 7 || matBuf[0] !== 0x89 || matBuf[3] !== 0x47) throw new Error('固化后的项目图片 raw 应可读且字节一致：' + matRaw.status)
  const mat2 = await J('POST', `/projects/${zp}/zotero-image/materialize`, { key: 'ANN123', att: 'ATT123', page: '5' })
  if (mat2.reused !== true || !mat2.file || mat2.file.id !== matFile.id) throw new Error('重复固化应复用同一项目文件：' + JSON.stringify(mat2))
  if ((await J('GET', `/projects/${zp}/files`)).files.length !== filesAfter11.length) throw new Error('重复固化不应新增文件')
  const matMiss = await fetch(`${base}/projects/${zp}/zotero-image/materialize`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: 'NOPE', att: 'NOPE' }) })
  if (matMiss.status !== 404) throw new Error('找不到原图时固化应 404：' + matMiss.status)
  const matBad = await fetch(`${base}/projects/${zp}/zotero-image/materialize`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) })
  if (matBad.status !== 400) throw new Error('缺少截图标识时固化应 400：' + matBad.status)
  const matBad2 = await fetch(`${base}/projects/${zp}/zotero-image/materialize`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: '../evil' }) })
  if (matBad2.status !== 400) throw new Error('非法截图标识时固化应 400：' + matBad2.status)
  const matCache = await J('POST', `/projects/${zp}/zotero-image/materialize`, { key: 'CACHE1' })
  if (!matCache.file || matCache.file.zoteroShot.sig !== 'CACHE1' || matCache.file.name !== 'Zotero截图-CACHE1.png' || matCache.file.size !== 5) throw new Error('cache/library 兜底截图也应可固化：' + JSON.stringify(matCache))
  const okUrl = await J('POST', `/projects/${zp}/open`, { kind: 'url', id: 'zotero://note/u/NOTEK9/?ignore=1&line=85' })
  if (okUrl.mode !== 'zotero' || okUrl.target !== 'zotero://note/u/NOTEK9/?ignore=1&line=85') throw new Error('open url 应放行 zotero:// 链接：' + JSON.stringify(okUrl))
  let rejected = false
  try { await J('POST', `/projects/${zp}/open`, { kind: 'url', id: 'file:///etc/passwd' }) } catch (e) { rejected = e.message.includes('只允许') }
  if (!rejected) throw new Error('open url 不应放行非 zotero:// 链接')
  // P9：行内引文回链 + 截图定位链接（与 Zotero 自己的 open-pdf 协议一致）
  const pdfUri = 'http://zotero.org/users/1/items/PDFKEY1'
  const encJ = o => encodeURIComponent(JSON.stringify(o))
  const annImg = encJ({ annotationKey: 'ANN5', pageLabel: '5', color: '#ffd400', attachmentURI: pdfUri, citationItem: { uris: ['http://zotero.org/users/1/items/ITEM1'], locator: '5' } })
  const annHl = encJ({ annotationKey: 'HL3', pageLabel: '3', color: '#ffd400', attachmentURI: pdfUri, citationItem: { uris: ['http://zotero.org/users/1/items/ITEM1'], locator: '3' } })
  const cit5 = encJ({ citationItems: [{ uris: ['http://zotero.org/users/1/items/ITEM1'], locator: '5' }] })
  const cit3 = encJ({ citationItems: [{ uris: ['http://zotero.org/users/1/items/ITEM1'], locator: '3' }] })
  const html2 = '<div data-schema-version="8">'
    + '<p>观点一</p>'
    + `<p><img alt="" data-attachment-key="ATT5" data-annotation="${annImg}" width="409" height="496"><br><span class="citation" data-citation="${cit5}">(<span class="citation-item">朱振武 和 闵福德, 2017, p. 5</span>)</span></p>`
    + '<blockquote><p><span class="highlight" data-annotation="' + annHl + '">“我很反感翻译理论”。</span></p>'
    + `<p>📍 引自：<span class="citation" data-citation="${cit3}">(<span class="citation-item">朱振武 和 闵福德, 2017, p. 3</span>)</span></p></blockquote>`
    + `<p>正文里再引一次：<span class="citation" data-citation="${cit3}">(<span class="citation-item">朱振武 和 闵福德, 2017, p. 3</span>)</span></p>`
    + '</div>'
  const p2 = parseZoteroNoteMedia(html2)
  if (p2.images.length !== 1 || p2.images[0].url !== 'zotero://open-pdf/library/items/PDFKEY1?page=5&annotation=ANN5' || p2.images[0].pdfKey !== 'PDFKEY1' || p2.images[0].w !== '409' || p2.images[0].h !== '496') throw new Error('截图定位链接不符：' + JSON.stringify(p2.images))
  if (p2.citations.length !== 3) throw new Error('应解析出 3 条引文：' + JSON.stringify(p2.citations))
  if (p2.citations[0].text !== '(朱振武 和 闵福德, 2017, p. 5)' || p2.citations[0].url !== 'zotero://open-pdf/library/items/PDFKEY1?page=5&annotation=ANN5' || p2.citations[0].via !== 'image') throw new Error('紧跟截图的引文应跳到该截图批注：' + JSON.stringify(p2.citations[0]))
  if (p2.citations[1].url !== 'zotero://open-pdf/library/items/PDFKEY1?page=3&annotation=HL3' || p2.citations[1].via !== 'annotation' || p2.citations[1].page !== '3') throw new Error('紧跟高亮批注的「引自」引文应跳到高亮位置：' + JSON.stringify(p2.citations[1]))
  if (p2.citations[2].url !== 'zotero://open-pdf/library/items/PDFKEY1?page=3&annotation=HL3' || p2.citations[2].text !== '(朱振武 和 闵福德, 2017, p. 3)') throw new Error('正文里重复出现的同页引文同样可回链：' + JSON.stringify(p2.citations[2]))
  // 只有页码、没有批注信息时仍能跳到 PDF 该页；非数字定位符退回选中文献条目
  const citOnly = '<p><span class="citation" data-citation="' + cit5 + '">(<span class="citation-item">朱振武 和 闵福德, 2017, p. 5</span>)</span></p>'
  const pNoPdf = parseZoteroNoteMedia(citOnly)
  if (pNoPdf.citations.length !== 1 || pNoPdf.citations[0].url !== 'zotero://select/library/items/ITEM1') throw new Error('没有附件信息时引文应退回 select/library/items：' + JSON.stringify(pNoPdf.citations))
  const html3 = `<p><img alt="" data-attachment-key="ATT5" data-annotation="${annImg}"></p>${citOnly}`
  const pPage = parseZoteroNoteMedia(html3)
  // 跨段但有 pdfKey：只能拿到 page 时也应带 page 到 PDF 页（没有可用 annotation 时不硬塞上一个批注）
  if (pPage.citations.length !== 1 || !pPage.citations[0].url.startsWith('zotero://open-pdf/library/items/PDFKEY1?')) throw new Error('有附件信息时应构造 open-pdf 链接：' + JSON.stringify(pPage.citations))
  // 一条笔记引了多篇文献：另一篇文献的同页码引文不能误跳到上一篇的批注 / PDF 页
  const citOther3 = encJ({ citationItems: [{ uris: ['http://zotero.org/users/1/items/ITEM2'], locator: '3' }] })
  const html4 = '<div><p><img alt="" data-attachment-key="ATT5" data-annotation="' + annImg + '"></p>'
    + '<p><span class="highlight" data-annotation="' + annHl + '">“高亮”。</span></p>'
    + `<p><span class="citation" data-citation="${citOther3}">(<span class="citation-item">另一位作者, 2018, p. 3</span>)</span></p></div>`
  const pCross = parseZoteroNoteMedia(html4)
  if (pCross.citations.length !== 1 || pCross.citations[0].url !== 'zotero://select/library/items/ITEM2' || pCross.citations[0].via) throw new Error('另一篇文献的同页码引文不应跳到上一篇文献的批注或 PDF 页：' + JSON.stringify(pCross.citations))

  delete process.env.WRITING_DESK_ZOTERO_DATA_DIR
  fs.rmSync(zd, { recursive: true, force: true })
  console.log('P8 zotero media/url ok')
}

// —— P1 AI 辅助：规划生成 / 大纲检查 / 全文统稿 / 笔记挂接建议（全部只读，写入由客户端确认） ——
{
  const p1 = (await J('POST', '/projects', { name: 'P1 AI 辅助测试' })).project.id
  const noteA = (await J('POST', `/projects/${p1}/notes`, { title: '背景笔记', content: '关于研究背景与问题意识的材料。', tags: ['背景'] })).note
  const noteB = (await J('POST', `/projects/${p1}/notes`, { title: '第二章相关', content: '关于两种翻译策略的比较材料。' })).note
  const emptyNote = (await J('POST', `/projects/${p1}/notes`, { title: '空笔记', content: '' })).note
  const p1o = await J('PUT', `/projects/${p1}/outline`, {
    chapters: [
      { id: 'p1c1', title: '第一章', requirement: '说明研究背景与问题', targetWords: 100, plan: '先写背景，再提出问题', noteIds: [noteA.id], draft: '第一章开头内容。这里讨论背景 [[cite:67VZPMAM]] 与缺失 [[cite:NOTEXIST]]。' },
      { id: 'p1c2', title: '第二章', requirement: '比较两种翻译策略', targetWords: 0, plan: '比较两个译本的策略差异', draft: '第二章开头内容。这里比较策略差异。' },
    ],
  })
  if (p1o.chapters.length !== 2) throw new Error('P1 大纲夹具创建失败')

  const planRes = await J('POST', `/projects/${p1}/chapters/p1c1/plan`, { provider: 'mock', model: 'mock-fast', instruction: '突出材料依据' })
  if (!planRes.text.includes('## 本节论证安排') || planRes.text.includes('```') || !planRes.text.includes('背景')) throw new Error('规划文本未正确清洗：' + JSON.stringify(planRes))
  if (planRes.chapterId !== 'p1c1' || !(planRes.wordCount > 0) || planRes.model !== 'mock-fast') throw new Error('规划返回元信息不符：' + JSON.stringify(planRes))
  if (planRes.context.notesTotal < 1 || planRes.context.notesSent < 1 || planRes.context.planIncluded !== true || planRes.context.requirementIncluded !== true || planRes.context.targetWords !== 100 || planRes.context.existingPlanChars !== 10) throw new Error('规划上下文清单不符：' + JSON.stringify(planRes.context))
  const planAfter = await J('GET', `/projects/${p1}/outline`)
  if (planAfter.chapters[0].plan !== '先写背景，再提出问题' || planAfter.chapters[0].draft.indexOf('第一章开头内容') < 0) throw new Error('规划生成必须只读，不能改大纲或正文')
  const plan404 = await fetch(`${base}/projects/${p1}/chapters/c_missing/plan`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast' }) })
  if (plan404.status !== 404) throw new Error('不存在章节生成规划应 404：' + plan404.status)

  const oa = await J('POST', `/projects/${p1}/outline/audit`, { provider: 'mock', model: 'mock-fast' })
  const oaKinds = oa.issues.map(i => i.kind).sort().join(',')
  if (oaKinds !== 'duplicate-topic,empty-material,misplaced-note,plan-requirement') throw new Error('大纲检查结果应保留 3 条有效语义问题 + 1 条空材料：' + oaKinds + ' ' + JSON.stringify(oa.issues))
  if (oa.issues.some(i => i.chapterId === 'c_missing' || !i.chapterTitle)) throw new Error('大纲检查应丢弃越界章节条目：' + JSON.stringify(oa.issues))
  if (oa.context.chapters !== 2 || !(oa.context.promptChars > 0)) throw new Error('大纲检查上下文不符：' + JSON.stringify(oa.context))
  if (oa.context.authorNotes !== oa.context.notes || oa.context.annotations !== 0) throw new Error('大纲检查应单列作者笔记与批注数：' + JSON.stringify(oa.context))
  const oaAgain = await J('GET', `/projects/${p1}/outline`)
  if (JSON.stringify(oaAgain.chapters) !== JSON.stringify(planAfter.chapters)) throw new Error('大纲检查必须只读')

  const ms = await J('POST', `/projects/${p1}/audit`, { provider: 'mock', model: 'mock-fast' })
  const counts = ms.countsByCategory || {}
  if (counts.citation !== 2 || counts.terminology !== 2 || counts.cohesion !== 1 || counts.planning !== 1 || counts.structure !== 1) throw new Error('全文统稿分类计数不符：' + JSON.stringify(counts) + ' ' + JSON.stringify(ms.issues))
  if (!ms.issues.some(i => i.category === 'citation' && i.refKey === '67VZPMAM' && i.quote === '[[cite:67VZPMAM]]') || !ms.issues.some(i => i.category === 'citation' && i.refKey === 'NOTEXIST')) throw new Error('确定性引用检查应定位到未知文献键')
  if (ms.warnings.length !== 0) throw new Error('全文统稿 mock 不应有警告：' + JSON.stringify(ms.warnings))
  if (ms.issues.some(i => i.chapterId === 'c_bogus' || i.problem.includes('应丢弃'))) throw new Error('全文统稿应丢弃越界或定位失败条目：' + JSON.stringify(ms.issues))
  const quoteIssue = ms.issues.find(i => i.category === 'cohesion')
  if (!quoteIssue || quoteIssue.start < 0 || quoteIssue.end !== quoteIssue.start + quoteIssue.quote.length || quoteIssue.chapterTitle !== '第二章' || quoteIssue.relatedChapterTitle !== '第一章') throw new Error('跨章问题定位信息不符：' + JSON.stringify(quoteIssue))
  const termIssue = ms.issues.find(i => i.category === 'terminology')
  if (!termIssue || termIssue.source !== 'local' || termIssue.start !== 0) throw new Error('局部问题定位信息不符：' + JSON.stringify(termIssue))
  if (ms.coverage.totalChapters !== 2 || ms.coverage.scannedChapters !== 2 || ms.coverage.skippedChapters !== 0 || ms.coverage.totalWords <= 0) throw new Error('统稿覆盖范围不符：' + JSON.stringify(ms.coverage))
  const msAgain = await J('GET', `/projects/${p1}/outline`)
  if (JSON.stringify(msAgain.chapters) !== JSON.stringify(planAfter.chapters)) throw new Error('全文统稿必须只读')
  const emptyPid = (await J('POST', '/projects', { name: '无正文统稿测试' })).project.id
  await J('PUT', `/projects/${emptyPid}/outline`, { chapters: [{ id: 'e1', title: '空章', draft: '' }] })
  const msEmpty = await fetch(`${base}/projects/${emptyPid}/audit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast' }) })
  if (msEmpty.status !== 400) throw new Error('没有正文时统稿应 400：' + msEmpty.status)
  // 带前缀 / 后缀 / 定位符的引用标记：键解析应与引用检查一致（不误报未引用、定位到完整标记）
  const zCreated = await J('POST', '/projects', { name: '统稿引文前缀测试', zotero: { mode: 'existing', collectionKey: 'V5MQ9I5W', includeSubcollections: false } })
  const zPid = zCreated.project.id
  const zRefKey = zCreated.refs[0] && zCreated.refs[0].key
  if (!zRefKey) throw new Error('统稿引文前缀测试项目缺少文献池')
  const zMarker = `[[cite:${zRefKey}|${encodeURIComponent('参见 ')}|${encodeURIComponent('，转引')}|${encodeURIComponent('12-15')}]]`
  const zDraft = `甲${zMarker}乙。`
  await J('PUT', `/projects/${zPid}/outline`, { chapters: [{ id: 'zc1', title: '引文测试', refKeys: ['ZZZ_OTHER'], draft: zDraft }] })
  const za = await J('POST', `/projects/${zPid}/audit`, { provider: 'mock', model: 'mock-fast' })
  const zi = (za.issues || []).find(i => i.category === 'citation' && i.refKey === zRefKey && i.problem.includes('不在本章'))
  if (!zi || zi.quote !== zMarker || zi.start !== 1 || zi.end !== 1 + zMarker.length) throw new Error('带前后缀的引用标记应完整定位：' + JSON.stringify(zi))
  if ((za.issues || []).some(i => i.category === 'citation' && i.refKey === zRefKey && i.problem.includes('尚未引用'))) throw new Error('带前后缀的已引用文献被误报为未引用：' + JSON.stringify(za.issues.filter(i => i.refKey === zRefKey)))
  // 任意层级的重复章节 id 都要被规范化（否则两章共用一个 id，编辑 / 导出会串章）
  const dupPid = (await J('POST', '/projects', { name: '重复章节 id 规范化测试' })).project.id
  const dupPut = await J('PUT', `/projects/${dupPid}/outline`, {
    chapters: [
      { id: 'dupA', title: '甲', children: [
        { id: 'dupA', title: '甲子', children: [{ id: 'dupB', title: '甲孙' }] },
        { id: 'dupB', title: '乙子' },
      ] },
    ],
  })
  const dupFlat = []
  const walkDup = list => { for (const n of list || []) { dupFlat.push({ id: n.id, title: n.title }); walkDup(n.children) } }
  walkDup(dupPut.chapters)
  const dupIds = dupFlat.map(x => x.id)
  if (dupFlat.length !== 4 || new Set(dupIds).size !== 4 || dupFlat.map(x => x.title).join(',') !== '甲,甲子,甲孙,乙子') throw new Error('重复章节 id 未递归规范化：' + JSON.stringify(dupFlat))
  if (dupIds[0] !== 'dupA') throw new Error('首次出现的章节 id 应保持不变：' + JSON.stringify(dupIds))

  const links = await J('POST', `/projects/${p1}/notes/${noteA.id}/link-suggestions`, { provider: 'mock', model: 'mock-fast' })
  if (links.noteId !== noteA.id || links.currentChapterIds.join(',') !== 'p1c1' || links.suggestions.length !== 1) throw new Error('笔记挂接建议应过滤已挂章节/重复/越界：' + JSON.stringify(links))
  if (links.suggestions[0].chapterId !== 'p1c2' || links.suggestions[0].chapterTitle !== '第二章' || !links.suggestions[0].reason.includes('支撑')) throw new Error('挂接建议字段不符：' + JSON.stringify(links.suggestions[0]))
  const linksAgain = await J('GET', `/projects/${p1}/outline`)
  if (linksAgain.chapters[1].noteIds.includes(noteA.id)) throw new Error('笔记挂接建议必须只读，不能自动写入关联')
  const emptyLinks = await fetch(`${base}/projects/${p1}/notes/${emptyNote.id}/link-suggestions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast' }) })
  if (emptyLinks.status !== 400) throw new Error('空笔记建议应 400：' + emptyLinks.status)
  const missLinks = await fetch(`${base}/projects/${p1}/notes/n_missing/link-suggestions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast' }) })
  if (missLinks.status !== 404) throw new Error('不存在笔记建议应 404：' + missLinks.status)

  const vPlan = await J('POST', `/projects/${p1}/versions`, { reason: 'before-plan' })
  if (!vPlan.version || !String(vPlan.version.label).includes('规划')) throw new Error('before-plan 应被识别为自动快照：' + JSON.stringify(vPlan))
  await J('PUT', `/projects/${p1}/outline`, { chapters: planAfter.chapters.map((c, i) => i === 1 ? { ...c, draft: c.draft + '补充一句。' } : c) })
  const vLinks = await J('POST', `/projects/${p1}/versions`, { reason: 'before-links' })
  if (!vLinks.version || !String(vLinks.version.label).includes('挂接')) throw new Error('before-links 应被识别为自动快照：' + JSON.stringify(vLinks))
  console.log('P1 AI plan / outline audit / manuscript audit / note link suggestions ok')
}

// —— P2 AI 辅助：项目级偏好注入 / 笔记 AI 要点 / 未挂章节批量建议归类 / 批注合并为阅读小结（预览只读） ——
{
  const p2 = (await J('POST', '/projects', { name: 'P2 AI 辅助测试' })).project.id
  const noteA = (await J('POST', `/projects/${p2}/notes`, { title: '已挂背景笔记', content: '关于研究背景的材料。', tags: ['背景'] })).note
  const noteB = (await J('POST', `/projects/${p2}/notes`, { title: '策略比较笔记', content: '归化与异化两种翻译策略的比较材料，可用于第二章论证。', tags: ['策略'] })).note
  const noteC = (await J('POST', `/projects/${p2}/notes`, { title: '问题意识笔记', content: '研究问题如何提出，以及问题意识的来源。', tags: ['问题'] })).note
  const noteD = (await J('POST', `/projects/${p2}/notes`, { title: '空笔记', content: '' })).note
  const p2o = await J('PUT', `/projects/${p2}/outline`, {
    chapters: [
      { id: 'p2c1', title: '第一章', requirement: '交代研究背景与问题意识', draft: '第一章草稿。', noteIds: [noteA.id] },
      { id: 'p2c2', title: '第二章', requirement: '比较两种翻译策略', draft: '第二章草稿。' },
      { id: 'p2c3', title: '第三章', requirement: '讨论术语统一', draft: '第三章草稿。' },
    ],
  })
  if (p2o.chapters.length !== 3) throw new Error('P2 大纲夹具创建失败')
  // 直接向 notes.json 追加两条 Zotero 批注夹具（POST /notes 只创建作者笔记）
  const p2NotesFile = `${pdir(p2)}/notes.json`
  const p2NotesArr = JSON.parse(fs.readFileSync(p2NotesFile, 'utf8'))
  const tAnn = '2026-12-20T10:00:00.000Z'
  p2NotesArr.push(
    { id: 'anno_a1', title: '条目Z · p.2 · 批注', content: '归化策略便于目标读者接受，但可能消解异域色彩。', kind: 'zotero-annotation', tags: [], source: { kind: 'zotero-annotation', itemKey: 'ITEMZ', attachmentKey: 'PDFZ', annotationId: 'ANNO1', annotationType: 'highlight', page: 2, color: '#ffd400' }, createdAt: tAnn, updatedAt: tAnn },
    { id: 'anno_a2', title: '条目Z · p.4 · 批注', content: '异化策略保留原文的异质性与文化标记。', kind: 'zotero-annotation', tags: [], source: { kind: 'zotero-annotation', itemKey: 'ITEMZ', attachmentKey: 'PDFZ', annotationId: 'ANNO2', annotationType: 'underline', page: 4, color: '#ff6666' }, createdAt: tAnn, updatedAt: tAnn },
    { id: 'anno_empty', title: '条目Z · p.6 · 批注', content: '', kind: 'zotero-annotation', tags: [], source: { kind: 'zotero-annotation', itemKey: 'ITEMZ', attachmentKey: 'PDFZ', annotationId: 'ANNO3', annotationType: 'highlight', page: 6 }, createdAt: tAnn, updatedAt: tAnn }
  )
  fs.writeFileSync(p2NotesFile, JSON.stringify(p2NotesArr))
  {
    const p2Stats = (await J('GET', `/projects/${p2}`)).stats
    if (p2Stats.noteCount !== 4 || p2Stats.annotationCount !== 3) throw new Error('项目统计应把作者笔记与 Zotero 批注分开：' + JSON.stringify(p2Stats))
  }

  // 1) 项目级 AI 偏好（模型 / 语气 / 术语）保存与长度限制
  const patched = await J('PATCH', `/projects/${p2}`, { model: { provider: 'mock', model: 'mock-fast' }, aiTone: '  严谨、克制的中文学术书面语  ', aiTerminology: '统一使用「异化 / 归化」；闵福德译名按译本版权页' })
  const pp = patched.project || patched
  if (pp.aiTone !== '严谨、克制的中文学术书面语' || pp.aiTerminology !== '统一使用「异化 / 归化」；闵福德译名按译本版权页' || !pp.model || pp.model.model !== 'mock-fast') throw new Error('项目 AI 偏好未正确保存：' + JSON.stringify(pp).slice(0, 400))
  const longPref = await J('PATCH', `/projects/${p2}`, { aiTone: '长'.repeat(600), aiTerminology: '词'.repeat(1200) })
  const lpp = longPref.project || longPref
  if (lpp.aiTone.length !== 500 || lpp.aiTerminology.length !== 1000) throw new Error('AI 偏好长度限制不符：' + lpp.aiTone.length + '/' + lpp.aiTerminology.length)
  await J('PATCH', `/projects/${p2}`, { aiTone: '严谨、克制的中文学术书面语', aiTerminology: '统一使用「异化 / 归化」；闵福德译名按译本版权页' })
  // 项目级批注颜色含义：只收 5 种常用色、每条 ≤40 字、空值移除
  const cmRes = await J('PATCH', `/projects/${p2}`, { colorMeanings: { '#FFD400': ' 核心证据 ', '#ff6666': '待核对', '#123456': '未知色', '#2ea8e5': '   ' } })
  const cm = cmRes.project && cmRes.project.colorMeanings
  if (!cm || cm['#ffd400'] !== '核心证据' || cm['#ff6666'] !== '待核对' || cm['#123456'] || cm['#2ea8e5'] || Object.keys(cm).length !== 2) throw new Error('批注颜色含义未按白名单 / 去空白清理：' + JSON.stringify(cm))
  const cmLong = await J('PATCH', `/projects/${p2}`, { colorMeanings: { '#a28ae5': '长'.repeat(60) } })
  if (cmLong.project.colorMeanings['#a28ae5'].length !== 40) throw new Error('批注颜色含义未截断到 40 字：' + JSON.stringify(cmLong.project.colorMeanings))
  const cmClear = await J('PATCH', `/projects/${p2}`, { colorMeanings: {} })
  if (cmClear.project.colorMeanings && Object.keys(cmClear.project.colorMeanings).length) throw new Error('批注颜色含义清空失败：' + JSON.stringify(cmClear.project.colorMeanings))

  // 2) 笔记 AI 要点：只写 aiKeypoints，不改正文 / updatedAt；注入项目偏好
  const beforeNotes = (await J('GET', `/projects/${p2}/notes`)).notes
  const beforeB = beforeNotes.find(n => n.id === noteB.id)
  const kp = await J('POST', `/projects/${p2}/notes/${noteB.id}/keypoints`, { provider: 'mock', model: 'mock-fast' })
  const items = kp.aiKeypoints && kp.aiKeypoints.items
  if (!Array.isArray(items) || items.length !== 5) throw new Error('AI 要点应清洗并限制为 5 条：' + JSON.stringify(kp.aiKeypoints))
  if (items[0] !== '第一条要点：研究背景与问题意识。' || items[1] !== '第二条要点：两种翻译策略的比较。' || items[4] !== '第五条要点：结论部分应回应研究问题。') throw new Error('AI 要点条目清洗不符：' + JSON.stringify(items))
  if (items.some(x => /^[-*\d]/.test(x))) throw new Error('AI 要点不应保留列表编号：' + JSON.stringify(items))
  if (kp.aiKeypoints.baseUpdatedAt !== beforeB.updatedAt || kp.aiKeypoints.model !== 'mock-fast' || !kp.note.aiKeypoints) throw new Error('AI 要点元信息不符：' + JSON.stringify(kp.aiKeypoints))
  if (!lastLlmSystem.includes('严谨、克制的中文学术书面语') || !lastLlmSystem.includes('统一使用「异化 / 归化」')) throw new Error('笔记要点调用未注入项目 AI 偏好：' + lastLlmSystem.slice(-260))
  const afterKpNotes = (await J('GET', `/projects/${p2}/notes`)).notes
  const afterB = afterKpNotes.find(n => n.id === noteB.id)
  if (afterB.content !== beforeB.content || afterB.updatedAt !== beforeB.updatedAt || afterB.aiKeypoints.items.length !== 5) throw new Error('AI 要点不应覆盖正文或改动 updatedAt：' + JSON.stringify(afterB))
  const kpEmpty = await fetch(`${base}/projects/${p2}/notes/${noteD.id}/keypoints`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast' }) })
  if (kpEmpty.status !== 400) throw new Error('空笔记生成要点应 400：' + kpEmpty.status)
  const kpMissing = await fetch(`${base}/projects/${p2}/notes/n_missing/keypoints`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast' }) })
  if (kpMissing.status !== 404) throw new Error('不存在笔记生成要点应 404：' + kpMissing.status)

  // 3) 未挂章节笔记批量建议归类：只读、按章节分组、过滤已挂 / 批注 / 空笔记 / 重复 / 越界
  const clsBeforeOutline = await J('GET', `/projects/${p2}/outline`)
  const cls = await J('POST', `/projects/${p2}/notes/classify-suggestions`, { provider: 'mock', model: 'mock-fast' })
  if (cls.considered !== 2 || cls.matched !== 2 || cls.unlinkedTotal !== 2 || cls.truncated !== false) throw new Error('批量归类统计不符：' + JSON.stringify({ considered: cls.considered, matched: cls.matched, unlinkedTotal: cls.unlinkedTotal, truncated: cls.truncated }))
  if (cls.suggestions.length !== 2) throw new Error('批量归类应按章节分为 2 组：' + JSON.stringify(cls.suggestions))
  const g1 = cls.suggestions.find(g => g.chapterId === 'p2c1')
  const g2 = cls.suggestions.find(g => g.chapterId === 'p2c2')
  if (!g1 || g1.notes.length !== 1 || g1.notes[0].noteId !== noteC.id || g1.chapterTitle !== '第一章' || !g1.notes[0].reason.includes('背景')) throw new Error('第一章分组建议不符：' + JSON.stringify(g1) + ' noteC=' + JSON.stringify(noteC))
  if (!g2 || g2.notes.length !== 1 || g2.notes[0].noteId !== noteB.id || g2.chapterTitle !== '第二章' || !g2.notes[0].reason.includes('策略')) throw new Error('第二章分组建议不符：' + JSON.stringify(g2))
  if (cls.suggestions.some(g => g.notes.some(n => n.noteId === noteA.id || n.noteId === noteD.id || n.noteId === 'anno_a1' || n.noteId === 'n_missing'))) throw new Error('批量归类不应包含已挂 / 空 / 批注 / 未知笔记：' + JSON.stringify(cls.suggestions))
  if (!lastLlmSystem.includes('严谨、克制的中文学术书面语')) throw new Error('批量归类未注入项目 AI 偏好')
  const clsAfter = await J('GET', `/projects/${p2}/outline`)
  if (JSON.stringify(clsAfter.chapters) !== JSON.stringify(clsBeforeOutline.chapters)) throw new Error('批量建议归类必须只读，不能自动挂接')
  const clsOne = await J('POST', `/projects/${p2}/notes/classify-suggestions`, { provider: 'mock', model: 'mock-fast', noteIds: [noteB.id] })
  if (clsOne.considered !== 1 || clsOne.matched !== 1 || clsOne.suggestions.length !== 1 || clsOne.suggestions[0].notes[0].noteId !== noteB.id) throw new Error('批量归类按 noteIds 限定范围不符：' + JSON.stringify(clsOne))

  // 4) 批注多选合并为阅读小结：只读预览；标题自动加前缀；不足 2 条 / 非批注 400；不写任何数据
  const beforeSummaryNotes = (await J('GET', `/projects/${p2}/notes`)).notes
  // 批注笔记化后批注入参走 annotationId（迁移把旧逐条笔记 anno_a1/anno_a2 折叠进条目 ANNO1/ANNO2；旧 noteId 仍按 legacyNoteId 兼容）
  const rs = await J('POST', `/projects/${p2}/notes/reading-summary`, { provider: 'mock', model: 'mock-fast', annotationIds: ['ANNO1', 'ANNO2', noteB.id, 'ANNO1'] })
  if (rs.title !== '阅读小结｜两种译本的策略差异' || !String(rs.content).includes('可继续追踪的问题') || !String(rs.title).includes('阅读小结｜')) throw new Error('阅读小结预览标题或正文不符：' + JSON.stringify(rs).slice(0, 300))
  if (rs.count !== 2 || JSON.stringify(rs.annotationIds) !== JSON.stringify(['ANNO1', 'ANNO2']) || rs.model !== 'mock-fast') throw new Error('阅读小结元信息不符：' + JSON.stringify({ count: rs.count, ids: rs.annotationIds }))
  if (!lastLlmSystem.includes('统一使用「异化 / 归化」')) throw new Error('阅读小结未注入项目 AI 偏好')
  const afterSummaryNotes = (await J('GET', `/projects/${p2}/notes`)).notes
  if (JSON.stringify(afterSummaryNotes.map(n => [n.id, n.content])) !== JSON.stringify(beforeSummaryNotes.map(n => [n.id, n.content]))) throw new Error('阅读小结预览不能修改或新建任何笔记')
  const rsOne = await fetch(`${base}/projects/${p2}/notes/reading-summary`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast', annotationIds: ['anno_a1'] }) })
  if (rsOne.status !== 400) throw new Error('少于 2 条批注应 400：' + rsOne.status)
  const rsNonAnno = await fetch(`${base}/projects/${p2}/notes/reading-summary`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast', annotationIds: ['anno_a1', noteB.id] }) })
  if (rsNonAnno.status !== 400) throw new Error('所选内容不足 2 条批注应 400：' + rsNonAnno.status)

  // 5) 已有 AI 调用（规划）同样注入项目偏好
  const kpPlan = await J('POST', `/projects/${p2}/chapters/p2c1/plan`, { provider: 'mock', model: 'mock-fast' })
  if (!kpPlan.text || !lastLlmSystem.includes('严谨、克制的中文学术书面语') || !lastLlmSystem.includes('统一使用「异化 / 归化」')) throw new Error('规划接口未注入项目 AI 偏好')
  console.log('P2 AI prefs / note keypoints / classify suggestions / reading summary ok')
}

// ── #11 / #12 规范档案 + 学术检查 + Word 版式预览 / 导出 ──
{
  const p4 = (await J('POST', '/projects', { name: '第四批规范检查测试' })).project.id
  await J('PUT', `/projects/${p4}/outline`, { chapters: [
    { id: 'p4c1', title: '引言', draft: '这是引言正文，引用一处 [[cite:KEYMISSING]]。' },
    { id: 'p4c2', title: '结论', draft: '' },
  ] })
  const profBase = { basedOn: 'zh-journal-gb7714', name: '测试规范档案', checks: { disabled: ['structure.abstract.missing'], ignoreWords: ['文献未被正文引用'] } }
  const patched = await J('PATCH', `/projects/${p4}`, { styleProfile: profBase })
  if (!patched.project || !patched.project.styleProfile || patched.project.styleProfile.name !== '测试规范档案' || patched.project.styleProfile.basedOn !== 'zh-journal-gb7714') throw new Error('PATCH styleProfile 未保存：' + JSON.stringify(patched.project && patched.project.styleProfile))
  if (!patched.project.styleProfile.checks.disabled.includes('structure.abstract.missing')) throw new Error('Profile checks.disabled 未保留')
  // 学术检查：忽略规则生效、忽略词生效、分组与 counts 一致
  const ac = await J('POST', `/projects/${p4}/academic-checks`, {})
  if (!Array.isArray(ac.issues) || !Array.isArray(ac.groups) || !ac.counts || !ac.summary) throw new Error('academic-checks 响应结构不符：' + JSON.stringify(ac).slice(0, 200))
  if (!ac.profile || ac.profile.name !== '测试规范档案') throw new Error('academic-checks 未返回生效 Profile')
  if (ac.issues.some(i => i.ruleId === 'structure.abstract.missing')) throw new Error('已禁用的摘要缺失规则不应出现')
  if (ac.issues.some(i => String(i.title + ' ' + i.detail).includes('文献未被正文引用'))) throw new Error('ignoreWords 命中的条目不应出现')
  const sumSev = (ac.counts.block || 0) + (ac.counts.warn || 0) + (ac.counts.info || 0)
  if (sumSev !== ac.counts.total || ac.counts.total !== ac.issues.length) throw new Error('academic-checks counts 不一致：' + JSON.stringify(ac.counts) + ' issues=' + ac.issues.length)
  if (ac.groups.reduce((n, g) => n + g.items.length, 0) !== ac.issues.length) throw new Error('academic-checks 分组条目总数不等于 issues')
  // 临时传入其他 Profile（英文期刊匿名）应生效
  const enProf = { basedOn: 'en-journal-manuscript', submission: { anonymize: true, requiredChecklist: ['Title Page'] } }
  const acEn = await J('POST', `/projects/${p4}/academic-checks`, { styleProfile: enProf })
  if (!acEn.issues.some(i => i.ruleId === 'structure.abstract.missing')) throw new Error('传入英文期刊 Profile 后应报告 Abstract 缺失')
  if (!acEn.profile.layout.lineNumbers) throw new Error('英文期刊档案应带行号')

  // 粘贴作者指南提取：无模型走本地规则；带模型走 mock LLM（返回 JSON）
  const guideText = '摘要 150–300 字，关键词 3–5 个。正文宋体小四，1.5 倍行距，首行缩进 2 字符。页边距上下 2.54cm，左右 3cm。GB/T 7714，三线表，匿名评审，行号。'
  const extRules = await J('POST', `/projects/${p4}/style-profile/extract`, { text: guideText, baseProfile: profBase })
  if (extRules.method !== 'rules' || !extRules.profile || extRules.profile.structure.abstract.chars.max !== 300 || extRules.profile.layout.body.sizePt !== 12 || extRules.profile.layout.lineNumbers !== true || extRules.profile.submission.anonymize !== true) throw new Error('规则提取结果不符：' + JSON.stringify(extRules.profile && extRules.profile.layout))
  if (!Array.isArray(extRules.found) || !extRules.found.includes('摘要字数') || !extRules.found.includes('页边距')) throw new Error('规则提取命中项不符：' + JSON.stringify(extRules.found))
  const extEmpty = await fetch(`${base}/projects/${p4}/style-profile/extract`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '   ' }) })
  if (extEmpty.status !== 400) throw new Error('空指南文本应 400：' + extEmpty.status)
  // 带 mock 模型：让 mock 返回带围栏的 JSON（通用 fallback 是普通文本 → 应回退到 rules）
  const extModel = await J('POST', `/projects/${p4}/style-profile/extract`, { text: guideText, provider: 'mock', model: 'mock-fast' })
  if (extModel.method !== 'ai' || extModel.profile.name !== '模型提取档案' || extModel.profile.citation.style !== 'apa' || extModel.profile.structure.abstract.chars.max !== 260) throw new Error('带模型提取结果不符：' + JSON.stringify(extModel))
  // 模型输出里的原型键路径不得污染 Object.prototype
  const extPoison = await J('POST', `/projects/${p4}/style-profile/extract`, { text: '作者指南原文 __proto__ 投毒测试', provider: 'mock', model: 'mock-fast' })
  if (({}).pollutedByModel !== undefined || ({}).pollutedCtor !== undefined || extPoison.method !== 'ai' || extPoison.profile.citation.style !== 'apa') throw new Error('规范提取原型的路径防护失效：' + JSON.stringify({ p: ({}).pollutedByModel, c: ({}).pollutedCtor, m: extPoison.method }))

  // Word 版式预览：返回 tokens / blocks / warnings / issues
  const lp = await J('POST', `/projects/${p4}/export/layout-preview`, { styleProfile: patched.project.styleProfile, styleKey: 'gb7714', noteStyle: 'footnote' })
  if (!lp.tokens || !lp.tokens.body || !lp.tokens.page || !Array.isArray(lp.blocks) || !Array.isArray(lp.warnings)) throw new Error('layout-preview 响应结构不符')
  if (lp.profileName !== '测试规范档案' || lp.tokens.body.sizePt !== 12 || lp.tokens.tableStyle !== 'grid') throw new Error('layout-preview tokens 不符：' + JSON.stringify(lp.tokens && lp.tokens.body))
  if (!lp.blocks.length) throw new Error('layout-preview 应返回样张块')
  if (!lp.issues || typeof lp.issues.total !== 'number') throw new Error('layout-preview 应附导出前检查计数')
  const lpEn = await J('POST', `/projects/${p4}/export/layout-preview`, { styleProfile: enProf })
  if (!lpEn.warnings.some(w => w.includes('匿名')) || !lpEn.tokens.lineNumbers) throw new Error('英文期刊预览缺少匿名 / 行号提示')
  // 按历史版本预览 Word 版式：选历史版本时应预览快照内容，而不是当前最新稿
  const verRes = await J('POST', `/projects/${p4}/versions`, { label: 'v-before-change', reason: 'manual' })
  const verId = verRes.version && verRes.version.id
  if (!verId) throw new Error('创建版本失败：' + JSON.stringify(verRes).slice(0, 200))
  await J('PUT', `/projects/${p4}/outline`, { chapters: [
    { id: 'p4c1', title: '引言', draft: '改版后的最新正文，旧版本快照里不应出现这一句。' },
    { id: 'p4c2', title: '结论', draft: '' },
  ] })
  const lpVer = await J('POST', `/projects/${p4}/export/layout-preview`, { versionId: verId, styleProfile: patched.project.styleProfile })
  if (!String(lpVer.markdown).includes('这是引言正文') || String(lpVer.markdown).includes('改版后的最新正文')) throw new Error('按历史版本预览应使用快照内容：' + String(lpVer.markdown).slice(0, 200))
  const lpVerBad = await fetch(`${base}/projects/${p4}/export/layout-preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ versionId: 'no-such-ver' }) })
  if (lpVerBad.status !== 404) throw new Error('不存在的版本预览应 404：' + lpVerBad.status)
  // Q-02 / Q-04：英文项目导出标题中英文分隔符 / 文件名安全化 / 脚注预览不入正文块
  const enP = (await J('POST', '/projects', { name: 'English Paper', language: 'en', zotero: { mode: 'none' } })).project.id
  await J('PATCH', `/projects/${enP}`, { subtitle: 'A Subtitle' })
  await J('PUT', `/projects/${enP}/outline`, { chapters: [
    { id: 'en1', title: 'Introduction', draft: 'Body text[^1].' },
  ] })
  await J('PUT', `/projects/${enP}/chapters/en1/comments`, { comments: [{ id: 'fn1', marker: 1, body: 'Footnote body' }] })
  const enMk = await J('POST', `/projects/${enP}/export`, { format: 'md', noteStyle: 'footnote' })
  if (!enMk.markdown.startsWith('# English Paper: A Subtitle') || enMk.filename !== 'English Paper - A Subtitle.md') throw new Error('英文导出标题 / 文件名不符：' + enMk.filename + ' | ' + JSON.stringify(enMk.markdown.slice(0, 60)))
  const enLp = await J('POST', `/projects/${enP}/export/layout-preview`, { styleKey: 'apa', noteStyle: 'footnote' })
  if (enLp.language !== 'en') throw new Error('英文项目版式预览 language 不符：' + enLp.language)
  if (!Array.isArray(enLp.previewNotes)) throw new Error('版式预览应返回 previewNotes 数组')
  if (JSON.stringify(enLp.blocks).includes('[^1]:')) throw new Error('脚注定义不应残留在版式预览正文块：' + JSON.stringify(enLp.blocks).slice(0, 200))
  if (enLp.previewNotes.length !== 1 || !String(enLp.previewNotes[0].body).includes('Footnote body')) throw new Error('版式预览 previewNotes 未提取脚注：' + JSON.stringify(enLp.previewNotes))
  if (!String(enLp.markdown).includes('[^1]:')) throw new Error('版式预览 markdown 应保留脚注定义供尾注区渲染')

  // 导出 DOCX 带 styleProfile：行号 + 匿名 + 三线表路径生效（响应头模板为 profile）
  const exRes = await fetch(`${base}/projects/${p4}/export`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ format: 'docx', layout: { styleProfile: enProf, toc: false, pageNumbers: true } }),
  })
  if (!exRes.ok) throw new Error('按 Profile 导出 DOCX 失败：' + exRes.status)
  const tplHdr = decodeURIComponent(exRes.headers.get('x-writing-desk-template') || '')
  if (tplHdr !== 'profile') throw new Error('导出应以 profile 模板运行：' + tplHdr)
  const exBuf = Buffer.from(await exRes.arrayBuffer())
  if (exBuf.length < 1000) throw new Error('导出 DOCX 过小')
  const { readZip } = await import('../src/files.js')
  const zip = readZip(exBuf)
  const docXml = zip.read('word/document.xml').toString('utf8')
  if (!docXml.includes('w:lnNumType') && !(zip.read('word/styles.xml') || Buffer.alloc(0)).toString('utf8').includes('lnNumType')) throw new Error('英文期刊 Profile 导出缺少行号设置')
  if (!docXml.includes('<w:body>')) throw new Error('导出 DOCX document.xml 不完整')
  // #16 应用级 AI 默认（/data/settings 持久化，供所有 AI 接口回落）
  const setAi = await J('PATCH', '/data/settings', { aiTone: '  应用级默认语气  ', aiTerminology: '应用级默认术语' })
  if (!setAi.settings || setAi.settings.aiTone !== '应用级默认语气' || setAi.settings.aiTerminology !== '应用级默认术语') throw new Error('应用级 AI 偏好未保存：' + JSON.stringify(setAi))
  const stAi = await J('GET', '/data/status')
  if (!stAi.settings || stAi.settings.aiTone !== '应用级默认语气') throw new Error('/data/status 未返回应用级 AI 偏好')
  const clrAi = await J('PATCH', '/data/settings', { aiTone: '', aiTerminology: '' })
  if (clrAi.settings.aiTone !== '' || clrAi.settings.aiTerminology !== '') throw new Error('应用级 AI 偏好未清空')
  // 本地向量服务设置 + 项目级语义向量库接口（用本地假 /v1/embeddings 服务，不访问外网）
  {
    const embSrv = http.createServer((req, res) => {
      let body = ''
      req.on('data', c => { body += c })
      req.on('end', () => {
        if (req.url !== '/v1/embeddings') { res.writeHead(404); res.end(); return }
        let p = {}
        try { p = JSON.parse(body) } catch { /* ignore */ }
        const inputs = Array.isArray(p.input) ? p.input : [p.input]
        const data = inputs.map((t, index) => ({ index, embedding: [1, 0, 0, 0] }))
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ model: p.model, data }))
      })
    })
    await new Promise(r => embSrv.listen(0, '127.0.0.1', r))
    const embUrl = `http://127.0.0.1:${embSrv.address().port}`
    const badRes = await fetch(`${base}/data/settings`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ embeddingEndpoint: 'http://example.com:1234' }) })
    const badJson = await badRes.json().catch(() => ({}))
    if (badRes.status !== 400 || badJson.code !== 'SETTING_INVALID') throw new Error('非本机向量地址应返回 400 SETTING_INVALID：' + badRes.status)
    const emptyModelRes = await fetch(`${base}/data/settings`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ embeddingModel: '   ' }) })
    if (emptyModelRes.status !== 400) throw new Error('空向量模型名应返回 400')
    const embSaved = await J('PATCH', '/data/settings', { embeddingEnabled: true, embeddingEndpoint: embUrl + '/', embeddingModel: 'fake-embed' })
    if (Object.prototype.hasOwnProperty.call(embSaved.settings, 'embeddingEnabled') || embSaved.settings.embeddingEndpoint !== embUrl || embSaved.settings.embeddingModel !== 'fake-embed') throw new Error('向量设置未保存或仍保留总开关：' + JSON.stringify(embSaved.settings))
    const stEmb = await J('GET', '/data/status')
    if (stEmb.settings.embeddingEndpoint !== embUrl || stEmb.settings.embeddingModel !== 'fake-embed' || Object.prototype.hasOwnProperty.call(stEmb.settings, 'embeddingEnabled')) throw new Error('/data/status 未返回向量设置：' + JSON.stringify(stEmb.settings))
    const embTest = await J('POST', '/embedding/test', { endpoint: embUrl, model: 'fake-embed' })
    if (!embTest.ok || embTest.dim !== 4 || typeof embTest.latencyMs !== 'number') throw new Error('/embedding/test 失败：' + JSON.stringify(embTest))
    const embTestBad = await J('POST', '/embedding/test', { endpoint: 'http://example.com:1234', model: 'fake-embed' })
    if (embTestBad.ok !== false || !embTestBad.error) throw new Error('/embedding/test 应拒绝非本机地址')

    // 项目级：空状态 → 手动建库（SSE 进度）→ 状态 ready → 增量更新 → 模型不一致 → 删除
    const ep = await J('POST', '/projects', { name: '向量库接口测试项目' })
    const epId = ep.project.id
    const en1 = await J('POST', `/projects/${epId}/notes`, { title: '翻译笔记', content: '译者在翻译过程中做出取舍与决定。'.repeat(30) })
    await J('POST', `/projects/${epId}/notes`, { title: '生活笔记', content: '晚餐做番茄炒蛋还是青椒鸡蛋。'.repeat(30) })
    const es0 = await J('GET', `/projects/${epId}/embedding/status`)
    if (es0.state !== 'empty' || es0.hasIndex !== false || es0.usable !== false || es0.totalNotes !== 2 || es0.endpoint !== embUrl) throw new Error('空项目向量库状态异常：' + JSON.stringify(es0))
    const readSse = async res => {
      const text = await res.text()
      return text.split('\n\n').map(b => b.split('\n').filter(l => l.startsWith('data:')).map(l => { try { return JSON.parse(l.slice(5).trim()) } catch { return null } }).filter(Boolean)).flat()
    }
    const build1Res = await fetch(`${base}/projects/${epId}/embedding/build`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'text/event-stream' }, body: '{}' })
    if (!build1Res.ok || !/text\/event-stream/.test(build1Res.headers.get('content-type') || '')) throw new Error('建库接口应返回 SSE：' + build1Res.status)
    const ev1 = await readSse(build1Res)
    const start1 = ev1.find(e => e.type === 'start')
    const progress1 = ev1.filter(e => e.type === 'progress')
    const done1 = ev1.find(e => e.type === 'done')
    if (!start1 || !progress1.length || !done1 || done1.ok !== true || done1.notes !== 2 || done1.embeddedNotes !== 2 || !done1.status || done1.status.state !== 'ready') throw new Error('首次建库 SSE 事件异常：' + JSON.stringify(ev1).slice(0, 400))
    const es1 = await J('GET', `/projects/${epId}/embedding/status`)
    if (es1.state !== 'ready' || es1.usable !== true || es1.indexedNotes !== 2 || es1.indexedChunks !== done1.chunks || es1.bytes <= 0 || es1.model !== 'fake-embed') throw new Error('建库后状态异常：' + JSON.stringify(es1))
    const dsEmb = await J('GET', '/derived/status')
    if (!(dsEmb.embeddingFiles >= 1) || !(dsEmb.embeddingBytes > 0)) throw new Error('derived/status 应统计项目向量库：' + JSON.stringify(dsEmb))
    const noteId1 = en1.note.id
    await J('PUT', `/projects/${epId}/notes/${noteId1}`, { content: '译者在翻译过程中做出取舍与决定，并补充了一段新内容。'.repeat(30) })
    const esStale = await J('GET', `/projects/${epId}/embedding/status`)
    if (esStale.state !== 'stale' || esStale.changedNotes !== 1 || esStale.pendingNotes !== 1 || esStale.usable !== true) throw new Error('改动笔记后应报 stale：' + JSON.stringify(esStale))
    const build2Res = await fetch(`${base}/projects/${epId}/embedding/build`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'text/event-stream' }, body: '{}' })
    const ev2 = await readSse(build2Res)
    const done2 = ev2.find(e => e.type === 'done')
    if (!done2 || done2.ok !== true || done2.embeddedNotes !== 1 || done2.reusedNotes !== 1 || !done2.status || done2.status.state !== 'ready') throw new Error('增量更新 SSE 异常：' + JSON.stringify(ev2).slice(0, 400))
    await J('PATCH', '/data/settings', { embeddingModel: 'fake-embed-2' })
    const esMismatch = await J('GET', `/projects/${epId}/embedding/status`)
    if (esMismatch.state !== 'model_mismatch' || esMismatch.usable !== false || esMismatch.model !== 'fake-embed' || esMismatch.currentModel !== 'fake-embed-2') throw new Error('模型变化后应报 model_mismatch：' + JSON.stringify(esMismatch))
    await J('PATCH', '/data/settings', { embeddingEndpoint: 'http://127.0.0.1:1234', embeddingModel: 'text-embedding-qwen3-embedding-0.6b' })
    const delEmb = await J('DELETE', `/projects/${epId}/embedding`)
    if (delEmb.removed !== true || !(delEmb.bytes > 0)) throw new Error('删除项目向量库返回异常：' + JSON.stringify(delEmb))
    const esDeleted = await J('GET', `/projects/${epId}/embedding/status`)
    if (esDeleted.state !== 'empty' || esDeleted.hasIndex !== false) throw new Error('删除后应回到 empty：' + JSON.stringify(esDeleted))
    embSrv.closeAllConnections && embSrv.closeAllConnections()
    await new Promise(r => embSrv.close(r))
  }
  console.log('P4 style profile / academic checks / layout preview / profile DOCX ok', ac.counts.total, lp.blocks.length)
}

// ── #4 收尾：DOCX 单元格底色（读章节 doc）+ 表格规范检查（端到端） ──
{
  const tp = (await J('POST', '/projects', { name: '表格底色与检查测试' })).project.id
  await J('PUT', `/projects/${tp}/outline`, { chapters: [{ id: 'tc1', title: '表格章', draft: '' }] })
  const cellP = (text, extra = {}) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })
  const tableDoc = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '下面是一张带底色的表。' }] },
    { type: 'table_caption', attrs: { id: 'tbl_bg1', caption: '带底色的表' } },
    { type: 'table', content: [
      { type: 'table_row', content: [
        { type: 'table_header', content: [cellP('指标')] },
        { type: 'table_header', attrs: { background: '#ffd966' }, content: [cellP('数值')] },
      ] },
      { type: 'table_row', content: [
        { type: 'table_cell', attrs: { background: '#e7f3e7' }, content: [cellP('甲')] },
        { type: 'table_cell', content: [cellP('1')] },
      ] },
    ] },
    { type: 'table_note', attrs: { id: 'tbl_bg1', note: '数据来源：测试。' } },
    { type: 'paragraph', content: [{ type: 'text', text: '下面是一张没有表题的表。' }] },
    { type: 'table', content: [
      { type: 'table_row', content: [
        { type: 'table_header', content: [cellP('')] },
        { type: 'table_header', content: [cellP('列二')] },
      ] },
      { type: 'table_row', content: [
        { type: 'table_cell', content: [cellP('x')] },
        { type: 'table_cell', content: [cellP('y')] },
      ] },
    ] },
  ] }
  const savedDoc = await J('PUT', `/projects/${tp}/chapters/tc1/doc`, { doc: tableDoc })
  if (typeof savedDoc.hash !== 'string') throw new Error('保存带底色章节 doc 失败：' + JSON.stringify(savedDoc).slice(0, 200))
  const outl = await J('GET', `/projects/${tp}/outline`)
  if (!outl.chapters[0].hasDoc) throw new Error('保存 doc 后大纲应标记 hasDoc')
  const ex = await fetch(`${base}/projects/${tp}/export`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ format: 'docx' }) })
  if (!ex.ok) throw new Error('导出带底色 DOCX 失败：' + ex.status)
  const exBuf = Buffer.from(await ex.arrayBuffer())
  const { readZip: rz } = await import('../src/files.js')
  const xdoc = rz(exBuf).read('word/document.xml').toString('utf8')
  const xshd = xdoc.match(/<w:shd[^>]*\/>/g) || []
  if (!xdoc.includes('w:fill="FFD966"') || !xdoc.includes('w:fill="E7F3E7"')) throw new Error('导出 DOCX 缺少单元格自定义底色：' + xshd.join(' '))
  // 自定义底色覆盖表头默认浅灰：第二列（FFD966）与第一行第一列（E7F3E7）不应再出现多余的 F2F2F2 覆盖同一格
  if (!/w:fill="FFD966"\/><\/w:tcPr><w:p>(?:(?!<\/w:tc>)[\s\S])*?数值/.test(xdoc)) throw new Error('表头自定义底色未落在对应单元格：' + xdoc.slice(xdoc.indexOf('FFD966') - 160, xdoc.indexOf('FFD966') + 80))
  if (!/w:fill="E7F3E7"\/><\/w:tcPr><w:p>(?:(?!<\/w:tc>)[\s\S])*?甲/.test(xdoc)) throw new Error('数据格自定义底色未落在对应单元格')
  if (!xdoc.includes('注：数据来源：测试。')) throw new Error('表注丢失')
  // 表格规范检查：无表题的表格 + 表头空单元格被报出；有表题的规整表不报表格规则
  const acT = await J('POST', `/projects/${tp}/academic-checks`, {})
  const tIssues = (acT.issues || []).filter(i => String(i.ruleId).startsWith('format.table.'))
  if (!tIssues.some(i => i.ruleId === 'format.table.caption') || !tIssues.some(i => i.ruleId === 'format.table.header.empty')) throw new Error('表格检查未报出缺表题 / 表头空：' + JSON.stringify(tIssues.map(i => i.title)))
  if (tIssues.some(i => String(i.title).startsWith('表 1 '))) throw new Error('有表题的规整表不应报表格规则：' + JSON.stringify(tIssues.map(i => i.title)))
  if (!String(tIssues.find(i => i.ruleId === 'format.table.caption').title).includes('表 2 表题为空')) throw new Error('富文本自动生成的空表题应报「表题为空」：' + tIssues.find(i => i.ruleId === 'format.table.caption').title)
  if (acT.summary.tableCount !== 2) throw new Error('summary.tableCount 应为 2：' + acT.summary.tableCount)
  const capIssue = tIssues.find(i => i.ruleId === 'format.table.caption')
  if (capIssue.chapterId !== 'tc1' || !String(capIssue.location).includes('表格章')) throw new Error('表格问题未定位到章节：' + JSON.stringify(capIssue))
  // 规则开关：禁用缺表题规则后不再报，表头空仍报
  const pT = (await J('GET', `/projects/${tp}`))
  const projT = pT.project || pT
  await J('PATCH', `/projects/${tp}`, { styleProfile: { ...(projT.styleProfile || { basedOn: 'zh-journal-gb7714' }), checks: { ...((projT.styleProfile && projT.styleProfile.checks) || {}), disabled: ['format.table.caption'] } } })
  const acT2 = await J('POST', `/projects/${tp}/academic-checks`, {})
  const t2 = (acT2.issues || []).filter(i => String(i.ruleId).startsWith('format.table.'))
  if (t2.some(i => i.ruleId === 'format.table.caption') || !t2.some(i => i.ruleId === 'format.table.header.empty')) throw new Error('禁用 format.table.caption 未生效：' + JSON.stringify(t2.map(i => i.ruleId)))
  // Markdown 导出不因单元格底色报错，且仍保留表格与表注文本
  const mdT = await J('POST', `/projects/${tp}/export`, { format: 'md' })
  if (!mdT.markdown.includes('带底色的表') || !mdT.markdown.includes('注：数据来源：测试。')) throw new Error('Markdown 导出丢失表格内容')
  console.log('P5 table fills docx + table checks ok', xshd.length, tIssues.map(i => i.ruleId).join(','))
}

// ── #8 零散项：导出后自动打开（openAfter 另存项目 exports/ + 响应 savedPath） ──
{
  const op = (await J('POST', '/projects', { name: '导出自动打开测试' })).project.id
  await J('PUT', `/projects/${op}/outline`, { chapters: [{ id: 'oc1', title: '第一章', draft: '正文内容。' }] })
  const mdO = await J('POST', `/projects/${op}/export`, { format: 'md', openAfter: true })
  if (!mdO.savedPath || !fs.existsSync(mdO.savedPath)) throw new Error('md openAfter 未返回/写入 savedPath：' + JSON.stringify(mdO.savedPath))
  if (!mdO.savedPath.includes('/exports/') || !String(mdO.savedPath).endsWith('.md') || !fs.readFileSync(mdO.savedPath, 'utf8').includes('正文内容')) throw new Error('md exports 副本内容不符：' + mdO.savedPath)
  const dxO = await fetch(`${base}/projects/${op}/export`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ format: 'docx', openAfter: true }) })
  if (!dxO.ok) throw new Error('docx openAfter 导出失败：' + dxO.status)
  const savedRaw = dxO.headers.get('x-writing-desk-saved-path')
  const saved = savedRaw ? decodeURIComponent(savedRaw) : ''
  if (!saved || !fs.existsSync(saved) || !saved.includes('/exports/') || !saved.endsWith('.docx')) throw new Error('docx openAfter 未写入 exports 副本：' + saved)
  const zipO = (await import('../src/files.js')).readZip(fs.readFileSync(saved))
  if (!zipO.read('word/document.xml').toString('utf8').includes('正文内容')) throw new Error('docx exports 副本内容不符')
  // 不带 openAfter：不写 exports 副本、不返回 savedPath
  const mdN = await J('POST', `/projects/${op}/export`, { format: 'md' })
  if (mdN.savedPath) throw new Error('未传 openAfter 不应写 exports 副本：' + mdN.savedPath)
  const dxN = await fetch(`${base}/projects/${op}/export`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ format: 'docx' }) })
  if (dxN.headers.get('x-writing-desk-saved-path')) throw new Error('未传 openAfter 的 docx 不应带 saved-path 头')
  // exports/ 不进备份包（manifest.files 不应包含 exports）
  const opPkg = (await J('POST', `/projects/${op}/backup`, { includeFiles: false })).backup
  const opVer = await J('POST', '/backups/verify', { backupId: opPkg.backupId })
  if (!opVer.ok || !opVer.manifest || !Array.isArray(opVer.manifest.files)) throw new Error('exports 测试备份校验失败: ' + JSON.stringify(opVer).slice(0, 200))
  if (opVer.manifest.files.some(x => x.path === 'exports' || x.path.startsWith('exports/'))) throw new Error('backup manifest should exclude project exports/: ' + opVer.manifest.files.filter(x => /^exports\//.test(x.path)).map(x => x.path).join(','))
  console.log('P6 export openAfter ok', saved.replace(/^.*\/exports\//, 'exports/'))
}

// ── 第七轮：AI 任务记录（ai-tasks.json / GET DELETE 接口） ──
{
  const tr = await J('GET', `/projects/${pid}/ai-tasks`)
  if (!Array.isArray(tr.tasks) || !tr.tasks.length) throw new Error('AI 任务记录为空：未在模型调用后落盘')
  if (!fs.existsSync(path.join(pdir(pid), 'ai-tasks.json'))) throw new Error('ai-tasks.json 缺失')
  const genTask = tr.tasks.find(x => x.route === 'generateChapter')
  if (!genTask || !genTask.prompt || !genTask.response || !genTask.model || !genTask.scope.chapterTitle) throw new Error('生成任务记录缺字段：' + JSON.stringify(genTask).slice(0, 300))
  if (!tr.tasks.some(x => x.route === 'chapterAudit' && x.scope.chapterId) || !tr.tasks.some(x => x.route === 'revise')) throw new Error('缺少检查 / 修订任务记录')
  if (!tr.labels || tr.labels.generateChapter !== '生成章节正文') throw new Error('AI_TASK_LABELS 未随列表返回')
  if (!(genTask.promptChars >= genTask.prompt.length)) throw new Error('promptChars 应不少于截断后的提示词长度')
  const targetId = tr.tasks[0].id
  const del = await J('DELETE', `/projects/${pid}/ai-tasks/${targetId}`)
  if (!del.ok) throw new Error('删除单条 AI 任务记录失败')
  const after = await J('GET', `/projects/${pid}/ai-tasks`)
  if (after.tasks.some(x => x.id === targetId) || after.tasks.length !== tr.tasks.length - 1) throw new Error('删除单条 AI 任务记录后数量不对')
  const cleared = await J('DELETE', `/projects/${pid}/ai-tasks`)
  if (!cleared.ok) throw new Error('清空 AI 任务记录失败')
  const empty = await J('GET', `/projects/${pid}/ai-tasks`)
  if (empty.tasks.length !== 0) throw new Error('清空后仍有 AI 任务记录')
  {
    // R1 隐私护栏：关闭对话历史保存后，任务记录只写无内容元数据（经真实路由设置传入）。
    const off = await J('PATCH', '/data/settings', { aiRetainChats: false })
    if (off.settings.aiRetainChats !== false) throw new Error('aiRetainChats=false 未保存到服务端设置：' + JSON.stringify(off.settings))
    const redactedAudit = await J('POST', `/projects/${pid}/chapters/${cid}/audit`, { provider: 'mock', model: 'mock-fast' })
    if (!redactedAudit || !redactedAudit.chapterId) throw new Error('关闭对话历史后 AI 调用本身应仍可完成')
    const redactedList = await J('GET', `/projects/${pid}/ai-tasks`)
    const rt = redactedList.tasks && redactedList.tasks[0]
    if (!rt || rt.route !== 'chapterAudit' || rt.contentRedacted !== true || rt.status !== 'ok'
      || rt.prompt !== '' || rt.system !== '' || rt.response !== '' || rt.error !== '' || Object.keys(rt.scope || {}).length !== 0
      || !(rt.promptChars > 0) || !(rt.responseChars > 0)) {
      throw new Error('关闭对话历史后任务记录仍保存了内容：' + JSON.stringify(rt).slice(0, 500))
    }
    const on = await J('PATCH', '/data/settings', { aiRetainChats: true })
    if (on.settings.aiRetainChats !== true) throw new Error('aiRetainChats=true 未保存到服务端设置')
  }
  let missing = false
  try { await J('DELETE', `/projects/${pid}/ai-tasks/at_notexist`) } catch (e) { missing = /404|不存在/.test(String(e.message)) }
  if (!missing) throw new Error('删除不存在的 AI 任务记录应报错')
  console.log('P7 ai tasks api ok')
  const gr = await fetch(`${base}/git/restore`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  if (gr.status !== 400) throw new Error('git restore 未配置时应 400，实际 ' + gr.status)
  console.log('P7 git restore route wired ok')
}

// ── R2：项目级 AI 工作区（ai-workspace.json；小粒度接口、对象快照、成果状态） ──
{
  const wpid = (await J('POST', '/projects', { name: 'R2 工作区测试' })).project.id
  const woutline = await J('PUT', `/projects/${wpid}/outline`, {
    chapters: [
      { id: 'wc1', title: '第一章', draft: '第一章原始正文。' },
      { id: 'wc2', title: '第二章', draft: '第二章原始正文。' },
    ],
  })
  const wc1 = woutline.chapters[0].id
  const wnote = (await J('POST', `/projects/${wpid}/notes`, { title: '访谈笔记', content: '原始笔记。' })).note
  let w = await J('GET', `/projects/${wpid}/assistant/workspace`)
  if (!w.workspace || w.workspace.schema !== 1 || w.workspace.revision !== 0 || w.workspace.sessions.length !== 0 || w.workspace.artifacts.length !== 0) {
    throw new Error('R2 新项目应返回空工作区：' + JSON.stringify(w).slice(0, 500))
  }
  let cs = await J('POST', `/projects/${wpid}/assistant/sessions`, { title: '章节讨论', baseRevision: 0 })
  let rev = cs.workspace.revision
  const sid = cs.session.id
  if (!sid || cs.workspace.activeSessionId !== sid || cs.session.title !== '章节讨论') throw new Error('R2 创建会话失败：' + JSON.stringify(cs).slice(0, 500))
  let renamed = await J('PATCH', `/projects/${wpid}/assistant/sessions/${sid}`, { title: '引言讨论', baseRevision: rev })
  rev = renamed.workspace.revision
  if (renamed.workspace.sessions[0].title !== '引言讨论') throw new Error('R2 重命名会话失败')

  const sendWMsg = async (msg) => {
    const r = await J('POST', `/projects/${wpid}/assistant/sessions/${sid}/messages`, { ...msg, baseRevision: rev })
    rev = r.workspace.revision
    return r
  }
  const m1 = await sendWMsg({ role: 'user', id: 'wm_chapter', content: '这一节怎么论证？', turn: { id: 'wturn_ch', object: { kind: 'chapter', targetId: wc1, title: '第一章', pathAtTime: '第一章', baseFingerprint: 'fp_ch' } } })
  const m2 = await sendWMsg({ role: 'user', id: 'wm_note', content: '这条笔记怎么用？', turn: { id: 'wturn_note', object: { kind: 'note', targetId: wnote.id, title: '访谈笔记', baseFingerprint: 'fp_note' } } })
  const m3 = await sendWMsg({
    role: 'user', id: 'wm_full', content: '先通读全文', turn: { id: 'wturn_full', object: { kind: 'full', title: '全文', baseFingerprint: 'fp_full' } },
    refs: [
      { id: 'wr1', sourceType: 'note', sourceId: wnote.id, title: '访谈笔记', locator: '段 2', excerpt: '访谈的原文摘录', mode: 'retrieved', included: true },
      { id: 'wr2', sourceType: 'ref', sourceId: 'some-ref', title: '某文献', locator: 'p. 12', excerpt: '被预算省略的候选', mode: 'omitted', included: false, omitReason: 'budget' },
    ],
  })
  await sendWMsg({ role: 'assistant', id: 'wm_answer', content: '先给判断。', turnId: 'wturn_full', status: 'done' })
  w = await J('GET', `/projects/${wpid}/assistant/workspace`)
  const wsess = w.workspace.sessions.find(s => s.id === sid)
  if (!wsess || wsess.messages.length !== 4) throw new Error('R2 消息未保存或数量不对：' + JSON.stringify(w.workspace.sessions).slice(0, 400))
  if (wsess.messages[0].turn.object.kind !== 'chapter' || wsess.messages[0].turn.object.targetId !== wc1
    || wsess.messages[1].turn.object.kind !== 'note' || wsess.messages[1].turn.object.targetId !== wnote.id
    || wsess.messages[2].turn.object.kind !== 'full') throw new Error('R2 不同视图的对象快照串了')
  if (wsess.messages[2].refs.length !== 2 || wsess.messages[2].refs[0].excerptHash.length !== 64
    || wsess.messages[2].refs[1].included !== false || wsess.messages[2].refs[1].omitReason !== 'budget') throw new Error('R2 参考回执字段不符')
  if (wsess.messages[3].turnId !== 'wturn_full' || wsess.title !== '引言讨论') throw new Error('R2 消息 turnId / 会话标题不符')
  if (!fs.existsSync(path.join(pdir(wpid), 'ai-workspace.json'))) throw new Error('R2 未写入 ai-workspace.json（可能误写旧 ai-threads）')

  // 旧 ai-threads.json 仍可单独保存，新接口只读返回，不和项目级新文档混用。
  await J('PUT', `/projects/${wpid}/assistant/threads`, { key: `${wpid}::notes`, messages: [{ role: 'user', content: '旧线程保留' }] })
  const legacy = await J('GET', `/projects/${wpid}/assistant/legacy-threads`)
  if (legacy.readOnly !== true || legacy.threads.length !== 1 || legacy.threads[0].messages[0].content !== '旧线程保留') throw new Error('R2 旧 ai-threads 只读历史接口不符')
  const stillOld = await J('GET', `/projects/${wpid}`)
  if (!stillOld.assistantThreads || stillOld.assistantThreads.threads.length !== 1) throw new Error('R2 不应改动旧 ai-threads 读取路径')
  w = await J('GET', `/projects/${wpid}/assistant/workspace`)
  if (w.workspace.sessions.length !== 1 || w.workspace.sessions[0].messages[0].id !== 'wm_chapter') throw new Error('R2 工作区混入旧线程')

  const extra = await J('POST', `/projects/${wpid}/assistant/sessions`, {
    title: '临时会话', baseRevision: rev,
    scope: { v: 1, bounded: true, items: [{ kind: 'note', id: wnote.id, role: 'search' }] },
    context: { writing: false, webSearch: true },
    object: { kind: 'chapter', targetId: wc1, title: '第一章', pathAtTime: '第一章', baseFingerprint: 'fp_ch' },
  })
  rev = extra.workspace.revision
  if (!extra.session || !extra.session.scope || extra.session.scope.items.length !== 1 || extra.session.scope.items[0].id !== wnote.id
    || !extra.session.contextOptions || extra.session.contextOptions.writing !== false || extra.session.contextOptions.webSearch !== true
    || !extra.session.object || extra.session.object.kind !== 'chapter' || extra.session.object.targetId !== wc1) {
    throw new Error('会话创建应持久化 scope / context / object：' + JSON.stringify(extra.session).slice(0, 500))
  }
  const afterDel = await J('DELETE', `/projects/${wpid}/assistant/sessions/${extra.session.id}`, { baseRevision: rev })
  rev = afterDel.workspace.revision
  if (afterDel.workspace.sessions.length !== 1 || afterDel.workspace.activeSessionId !== sid) throw new Error('R2 删除临时会话后 active 回落不符')

  let art = await J('POST', `/projects/${wpid}/assistant/artifacts`, {
    artifactId: 'wart1', sessionId: sid, type: 'review_report', title: '本节审阅报告', payload: { summary: '两条问题', extra: { n: 2 } },
    items: [
      { id: 'wi1', status: 'pending', target: { documentType: 'chapterDraft', documentId: wc1 }, before: '旧一', after: '新一' },
      { id: 'wi2', status: 'pending', target: { documentType: 'chapterDraft', documentId: wc1 }, before: '旧二', after: '新二' },
    ],
    baseRevision: rev,
  })
  rev = art.workspace.revision
  if (art.artifact.status !== 'ready' || art.artifact.items.length !== 2) throw new Error('R2 成果创建字段不符')
  art = await J('PATCH', `/projects/${wpid}/assistant/artifacts/wart1`, {
    items: art.artifact.items.map((it, i) => i === 0 ? { ...it, status: 'applied' } : it), baseRevision: rev,
  })
  rev = art.workspace.revision
  if (art.artifact.status !== 'partially_applied' || art.artifact.version !== 2) throw new Error('R2 成果部分应用状态机不符：' + JSON.stringify(art.artifact).slice(0, 400))
  const summary = await J('GET', `/projects/${wpid}/assistant/workspace?summary=1`)
  if (!summary.summary || summary.workspace.sessionCount !== 1 || summary.workspace.artifactCount !== 1 || summary.workspace.activeSessionId !== sid) throw new Error('R2 工作区摘要不符')

  // 并发控制：旧 baseRevision 返回 409 + currentRevision，文档不变。
  const conflictRes = await fetch(`${base}/projects/${wpid}/assistant/sessions/${sid}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: '不应写入', baseRevision: 0 }),
  })
  const conflictJson = await conflictRes.json()
  if (conflictRes.status !== 409 || conflictJson.code !== 'ASSISTANT_WORKSPACE_CONFLICT' || conflictJson.currentRevision !== rev) throw new Error('R2 baseRevision 冲突应 409：' + JSON.stringify(conflictJson))
  const afterConflict = await J('GET', `/projects/${wpid}/assistant/workspace`)
  if (afterConflict.workspace.sessions.find(s => s.id === sid).title !== '引言讨论') throw new Error('R2 冲突请求不应改动文档')

  // 对象白名单和项目内存在性：坏对象不写入、不 bump revision。
  const unknownObjRes = await fetch(`${base}/projects/${wpid}/assistant/sessions/${sid}/messages`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ role: 'user', content: '坏对象', turn: { object: { kind: 'chapter', targetId: 'missing-chapter' } } }),
  })
  const unknownObj = await unknownObjRes.json()
  if (unknownObjRes.status !== 400 || unknownObj.code !== 'ASSISTANT_OBJECT_UNKNOWN') throw new Error('R2 未知章节对象应 400：' + JSON.stringify(unknownObj))
  const badKindRes = await fetch(`${base}/projects/${wpid}/assistant/sessions/${sid}/messages`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ role: 'user', content: '坏类型', turn: { object: { kind: 'invented', targetId: wc1 } } }),
  })
  const badKind = await badKindRes.json()
  if (badKindRes.status !== 400 || badKind.code !== 'ASSISTANT_OBJECT_INVALID') throw new Error('R2 未知对象类型应 400：' + JSON.stringify(badKind))
  const afterBad = await J('GET', `/projects/${wpid}/assistant/workspace`)
  if (afterBad.workspace.revision !== rev || afterBad.workspace.sessions.find(s => s.id === sid).messages.length !== 4) throw new Error('R2 坏对象不应写入或 bump revision')

  // 工作区文件损坏：沿用 readJson 的保留损坏副本规则，不能静默当空文档。
  const wdir = pdir(wpid)
  fs.writeFileSync(path.join(wdir, 'ai-workspace.json'), '{broken workspace')
  let corruptCaught = false
  try { await J('GET', `/projects/${wpid}/assistant/workspace`) } catch (e) { corruptCaught = /数据文件损坏/.test(e.message) }
  const corruptBackups = fs.readdirSync(wdir).filter(n => n.startsWith('ai-workspace.json.corrupt-'))
  if (!corruptCaught || !corruptBackups.length) throw new Error('R2 损坏的 ai-workspace.json 应报错并留 .corrupt 备份')
  console.log('R2 assistant workspace api ok')
}

// ── R4：本地证据检索 v1 接口 + workspace 模式只发送 included ──
{
  const r4pid = (await J('POST', '/projects', { name: 'R4 检索测试' })).project.id
  await J('PUT', `/projects/${r4pid}/outline`, {
    chapters: [{ id: 'r4c1', title: '花架章', draft: '紫藤花架下，作者记录了园林叙事与访谈细节。', children: [] }],
  })
  await J('POST', `/projects/${r4pid}/notes`, { title: '紫藤花架访谈', content: '紫藤花架下的访谈说：园林叙事需要重视视角。' })
  const seed = (await import('../src/store.js')).createStore(dataDir)
  const r4notes = seed.getNotes(r4pid)
  const nowR4 = '2026-12-21T22:00:00.000Z'
  r4notes.push({ id: 'r4a1', title: '批注：紫藤', content: '批注提到紫藤花架的文化缺省。', kind: 'zotero-annotation', tags: [], createdAt: nowR4, updatedAt: nowR4 })
  seed.saveNotes(r4pid, r4notes)
  seed.saveRefs(r4pid, [{ key: 'R4REF', itemType: 'journalArticle', title: '紫藤花架与园林叙事', creators: [{ lastName: '林' }], date: '2020', abstractNote: '紫藤花架在园林空间中的象征。' }])
  seed.saveFiles(r4pid, [{ id: 'r4f1', name: '紫藤观察.txt', kind: 'txt', size: 20, storedName: 'r4f1.txt', hasText: true, createdAt: nowR4 }])
  seed.saveFileText(r4pid, 'r4f1', '紫藤花架旁的田野记录：园林叙事与访谈。')   // 旧资料文字仍在磁盘，但不应再进入检索索引

  const rr = await J('POST', `/projects/${r4pid}/assistant/retrieve`, { query: '紫藤花架 园林叙事', object: { kind: 'project' } })
  const rec = rr.receipt
  if (!rec || rec.version !== 'r9-material-meta' || !String(rec.indexVersion || '').startsWith('r4idx_')) throw new Error('R4 retrieve 回执版本 / 索引版本不符：' + JSON.stringify(rr).slice(0, 400))
  if (!rec.included.length || rec.included.length > 6 || rec.candidates.length > 12 || rec.budget.usedChars !== rec.included.reduce((n, r) => n + r.chars, 0)) throw new Error('R4 retrieve 预算字段不符：' + JSON.stringify(rec.budget))
  if (!rec.candidates.every(r => r.sourceType && r.sourceId && r.chunkId && r.locator && r.excerpt && String(r.excerptHash || '').length === 64)) throw new Error('R4 retrieve 回执缺定位字段：' + JSON.stringify(rec.candidates[0]))
  if (!rec.included.some(r => r.sourceType === 'note') || !rec.included.some(r => r.sourceType === 'annotation')
    || !rec.included.some(r => r.sourceType === 'ref')) throw new Error('R4 retrieve 未覆盖笔记 / 批注 / 文献：' + JSON.stringify(rec.included.map(r => r.sourceType)))
  if (rec.candidates.some(r => r.sourceType === 'fileChunk' || r.sourceType === 'refFulltext') || rec.included.some(r => /紫藤花架旁的田野记录/.test(r.excerpt)))
    throw new Error('批次6 检索不应再含旧资料 / 文献全文片段：' + JSON.stringify(rec.included.map(r => [r.sourceType, r.excerpt.slice(0, 20)])))
  if ('vector' in rec || 'scannedUnrecognized' in rec || rec.mode !== 'keyword') throw new Error('批次6 回执不应再有向量 / 扫描版字段：' + JSON.stringify(Object.keys(rec)))
  const rr2 = await J('POST', `/projects/${r4pid}/assistant/retrieve`, { query: '紫藤花架 园林叙事', object: { kind: 'project' } })
  if (JSON.stringify(rr2.receipt) !== JSON.stringify(rec)) throw new Error('R4 相同查询 / 索引版本应可复现')
  const idxCache = path.join(dataDir, 'derived', 'index', `${r4pid}.json`)
  if (!fs.existsSync(idxCache)) throw new Error('R4 retrieve 应在 derived/index/<pid>.json 写持久索引缓存')
  const ds1 = await J('GET', '/derived/status')
  if (!(ds1.indexFiles >= 1) || !(ds1.bytes > 0) || 'fulltextCount' in ds1) throw new Error('derived/status 应只报 indexFiles / bytes：' + JSON.stringify(ds1))
  const derivedKeep = path.join(dataDir, 'derived', '用户自放说明.txt')
  fs.writeFileSync(derivedKeep, '不是缓存')
  const cleanedDerived = await J('DELETE', '/derived')
  if (!cleanedDerived.removed || ['index','embeddings','fulltext'].some(sub => fs.existsSync(path.join(dataDir, 'derived', sub)))) throw new Error('DELETE /derived 应清空派生缓存子目录')
  if (!fs.existsSync(derivedKeep)) throw new Error('DELETE /derived 不应删除白名单子目录以外的文件')
  const rrAfterClean = await J('POST', `/projects/${r4pid}/assistant/retrieve`, { query: '紫藤花架 园林叙事', object: { kind: 'project' } })
  if (!rrAfterClean.receipt.included.length || !fs.existsSync(idxCache)) throw new Error('清空 derived 后再次检索应按需重建索引缓存并命中')
  if (rrAfterClean.receipt.included.some(r => r.sourceType === 'fileChunk' || r.sourceType === 'refFulltext')) throw new Error('重建索引后也不应出现全文 / 资料片段')
  const emptyR4 = await J('POST', `/projects/${r4pid}/assistant/retrieve`, { query: 'zzzqqq 量子退相干', object: { kind: 'project' } })
  if (!emptyR4.receipt.notFound || emptyR4.receipt.candidates.length !== 0 || emptyR4.receipt.included.length !== 0) throw new Error('R4 无命中不应退回最近条目')
  const wAfterRetrieve = await J('GET', `/projects/${r4pid}/assistant/workspace`)
  if (wAfterRetrieve.workspace.revision !== 0 || wAfterRetrieve.workspace.sessions.length !== 0) throw new Error('R4 检索只读，不应写 ai-workspace')

  const chatRes = await fetch(`${base}/projects/${r4pid}/assistant/chat`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      mode: 'workspace', object: { kind: 'project' }, references: rec.candidates,
      provider: 'mock', model: 'mock-fast', messages: [{ role: 'user', content: '紫藤花架在园林叙事中有什么作用？' }],
    }),
  })
  const chatText = await chatRes.text()
  if (!chatRes.ok || !chatText.includes('"type":"done"')) throw new Error('R4 workspace chat 未返回 done：' + chatRes.status + ' ' + chatText.slice(0, 200))
  if (!lastLlmPrompt.includes('[R1]') || !lastLlmPrompt.includes(rec.included[0].excerpt) || !lastLlmSystem.includes('本次实际参考')) throw new Error('R4 workspace prompt 未使用实际 included / [R1]')
  if (rec.omitted.length && lastLlmPrompt.includes(rec.omitted[0].excerpt)) throw new Error('R4 workspace prompt 不应包含 omitted 片段')
  if (!lastLlmPrompt.includes('actual sent') && !lastLlmPrompt.includes('实际送入的全部项目摘录')) throw new Error('R4 workspace prompt 未说明参考的实际范围')
  console.log('R4 retrieval api + workspace prompt ok')
}

// ── 上下文精度（阶段 A/B/C）：source-structure / context-search / scope/preview / presets ──
{
  const ctxpid = (await J('POST', '/projects', { name: '上下文精度测试' })).project.id
  const fullText = '## 总论\n' + '紫藤花架与园林叙事的总论段落。'.repeat(24) + '\n[p.12]\n## 第二节\n' + '译者主体性与文化负载的讨论。'.repeat(24) + '\n[p.13]\n## 第三节\n' + '收束全文的段落。'.repeat(20)
  const ctxNote = (await J('POST', `/projects/${ctxpid}/notes`, { title: '全文样本', content: fullText, tags: ['全文'] })).note
  await J('PUT', `/projects/${ctxpid}/outline`, { chapters: [{ id: 'ctxc1', title: '紫藤章', draft: '## 第一节\n紫藤花架在园林叙事里出现过。\n## 第二节\n第二小节讨论其他问题。\n', children: [] }] })
  const ctxChat = await J('POST', `/projects/${ctxpid}/assistant/sessions`, { title: '讨论记录', baseRevision: 0 })
  let ctxRev = ctxChat.workspace.revision
  for (const [role, content] of [['user', '紫藤花架怎么用？'], ['assistant', '可以先看第一节的园林叙事。'], ['user', '还有别的角度吗？']]) {
    const r = await J('POST', `/projects/${ctxpid}/assistant/sessions/${ctxChat.session.id}/messages`, { role, id: '', content, baseRevision: ctxRev })
    ctxRev = r.workspace.revision
  }

  // source-structure：全文笔记按小标题拆节并带页码；章节正文按小节；对话按消息
  const nst = (await J('GET', `/projects/${ctxpid}/assistant/source-structure?kind=note&id=${ctxNote.id}`)).structure
  if (!nst || !nst.fulltext || nst.kind !== 'note' || nst.sections.length !== 3) throw new Error('source-structure 笔记结构不符：' + JSON.stringify(nst).slice(0, 400))
  const sec2 = nst.sections[1]
  if (!sec2.key || !(sec2.end > sec2.start) || !sec2.head || sec2.pageFrom !== 12 || sec2.chars !== sec2.end - sec2.start) throw new Error('source-structure 小节字段 / 页码不符：' + JSON.stringify(sec2))
  if (!nst.chars || nst.chars < sec2.end) throw new Error('source-structure chars 应覆盖全文长度')
  const cst = (await J('GET', `/projects/${ctxpid}/assistant/source-structure?kind=chapter&id=ctxc1`)).structure
  if (!cst || cst.supported !== true || cst.sections.length !== 2 || !cst.sections[0].title.includes('第一节')) throw new Error('source-structure 章节结构不符：' + JSON.stringify(cst).slice(0, 300))
  const chatSt = (await J('GET', `/projects/${ctxpid}/assistant/source-structure?kind=chat&id=${ctxChat.session.id}`)).structure
  if (!chatSt || chatSt.totalMessages !== 3 || chatSt.sections.length !== 3 || chatSt.sections[0].from !== 1 || !chatSt.sections[1].title.includes('助手')) throw new Error('source-structure 对话结构不符：' + JSON.stringify(chatSt).slice(0, 300))
  let ctxBad = 0
  try { await J('GET', `/projects/${ctxpid}/assistant/source-structure?kind=bogus&id=x`) } catch (e) { ctxBad = /400/.test(String(e.message)) || /kind/.test(String(e.message)) ? 1 : 2 }
  if (ctxBad !== 1) throw new Error('source-structure 非法 kind 应 400')
  try { await J('GET', `/projects/${ctxpid}/assistant/source-structure?kind=note&id=n_missing`) ; throw new Error('不存在的来源应 404') } catch (e) { if (/不存在的来源应/.test(String(e.message))) throw e }

  // context-search：返回来源 / 摘录 / 定位；空查询返回空列表
  const cs = await J('GET', `/projects/${ctxpid}/assistant/context-search?q=${encodeURIComponent('译者主体性')}&limit=5`)
  if (cs.query !== '译者主体性' || !cs.results.length || cs.results.length > 5) throw new Error('context-search 未返回结果：' + JSON.stringify(cs).slice(0, 300))
  const hit = cs.results[0]
  if (hit.kind !== 'note' || hit.id !== ctxNote.id || !hit.title || !hit.snippet || !hit.locator || typeof hit.fulltext !== 'boolean') throw new Error('context-search 命中字段不符：' + JSON.stringify(hit))
  const csEmpty = await J('GET', `/projects/${ctxpid}/assistant/context-search?q=`)
  if (csEmpty.results.length !== 0) throw new Error('context-search 空查询应返回空列表')

  // scope/preview：选段必送只计所选区间；本轮附加计入 attachments；失效定位给 stale + 警告
  const loc = { label: 'p.12 · 第二节', ranges: [{ start: sec2.start, end: sec2.end, head: sec2.head }] }
  const attachment = { sourceType: 'chapter', sourceId: 'ctxc1', title: '紫藤章', locator: '选区', excerpt: '紫藤花架旁的一段选区原文' }
  const pv = (await J('POST', `/projects/${ctxpid}/assistant/scope/preview`, {
    scope: { bounded: true, items: [{ kind: 'note', id: ctxNote.id, role: 'read', loc }] }, attachments: [attachment],
  })).preview
  if (!pv || !pv.applied || pv.budgetMode !== 'qa' || pv.items.length !== 1) throw new Error('scope/preview 结构不符：' + JSON.stringify(pv).slice(0, 400))
  const it = pv.items[0]
  if (!it.loc || it.locLabel !== 'p.12 · 第二节' || it.stale || !(it.selectedChars > 0) || !(it.plannedChars > 0) || !(it.plannedChars < nst.chars)) throw new Error('scope/preview 选段条目数字不符：' + JSON.stringify(it))
  if (pv.attachments.length !== 1 || pv.attachments[0].chars !== attachment.excerpt.length || pv.totals.attachments !== 1 || !(pv.totals.plannedChars >= attachment.excerpt.length)) throw new Error('scope/preview 附件字段不符：' + JSON.stringify(pv.attachments) + JSON.stringify(pv.totals))
  if (!pv.budget || !(pv.budget.maxTotalChars > 0) || !Number.isFinite(pv.totals.includedChars) || !Array.isArray(pv.warnings)) throw new Error('scope/preview 预算 / 警告字段不符')
  const pvStale = (await J('POST', `/projects/${ctxpid}/assistant/scope/preview`, {
    scope: { bounded: true, items: [{ kind: 'note', id: ctxNote.id, role: 'read', loc: { label: '旧选段', ranges: [{ start: 0, end: 20, head: '完全对不上的开头指纹' }] } }] },
  })).preview
  if (!pvStale.items[0].stale || !pvStale.items[0].staleReason || !pvStale.warnings.some(w => w.includes('选段定位已失效'))) throw new Error('scope/preview 失效定位未标 stale：' + JSON.stringify(pvStale.items[0]) + JSON.stringify(pvStale.warnings))
  // 同一份 scope + attachments 走真实 retrieve：本轮附加排最前（origin:'attach'），必送按选段送入，数字与预检口径一致
  const rrCtx = await J('POST', `/projects/${ctxpid}/assistant/retrieve`, {
    query: '译者主体性', object: { kind: 'project' },
    scope: { bounded: true, items: [{ kind: 'note', id: ctxNote.id, role: 'read', loc }] }, attachments: [attachment],
  })
  const recCtx = rrCtx.receipt
  const attFirst = recCtx.included[0]
  if (!attFirst || attFirst.origin !== 'attach' || attFirst.excerpt !== attachment.excerpt) throw new Error('retrieve 本轮附加未排在最前：' + JSON.stringify(recCtx.included[0]))
  if (!recCtx.included.some(r => r.origin === 'scope' && r.sourceId === ctxNote.id)) throw new Error('retrieve 未按选段送入必送条目：' + JSON.stringify(recCtx.included.map(r => [r.origin, r.sourceType, r.sourceId])))
  if (recCtx.included.some(r => r.sourceType === 'note' && r.sourceId !== ctxNote.id && false)) throw new Error('unreachable')
  if (!recCtx.attachments || recCtx.scope.staleCount !== 0) throw new Error('retrieve 回执缺附件 / 范围信息：' + JSON.stringify(recCtx.scope))

  // 会话 PATCH scope：保留选段 loc，同源多条合并 ranges
  const patchScope = await J('PATCH', `/projects/${ctxpid}/assistant/sessions/${ctxChat.session.id}`, {
    baseRevision: ctxRev,
    scope: { bounded: true, items: [
      { kind: 'note', id: ctxNote.id, role: 'search', loc: { label: '第一节', ranges: [{ start: nst.sections[0].start, end: nst.sections[0].end, head: nst.sections[0].head }] } },
      { kind: 'note', id: ctxNote.id, role: 'read', loc },
    ] },
  })
  ctxRev = patchScope.workspace.revision
  const savedScope = patchScope.workspace.sessions.find(s => s.id === ctxChat.session.id).scope
  if (!savedScope || savedScope.items.length !== 1 || savedScope.items[0].role !== 'read' || savedScope.items[0].loc.ranges.length !== 2) throw new Error('会话范围未保留 / 合并选段：' + JSON.stringify(savedScope))

  // presets：保存 / 同名覆盖 / 应用到范围不扣减 / 删除
  const pr1 = await J('POST', `/projects/${ctxpid}/assistant/presets`, { name: '第二章精读', scope: savedScope })
  if (!pr1.preset || !pr1.preset.id || pr1.preset.name !== '第二章精读' || pr1.preset.scope.items[0].loc.ranges.length !== 2) throw new Error('预设保存失败：' + JSON.stringify(pr1).slice(0, 400))
  if (pr1.workspace.contextPresets.length !== 1) throw new Error('预设未写入工作区')
  const pr2 = await J('POST', `/projects/${ctxpid}/assistant/presets`, { name: '第二章精读', scope: { bounded: true, items: [{ kind: 'chapter', id: 'ctxc1', role: 'read' }] } })
  if (pr2.workspace.contextPresets.length !== 1 || pr2.preset.id !== pr1.preset.id || pr2.preset.scope.items[0].kind !== 'chapter') throw new Error('同名预设应覆盖而不是新增：' + JSON.stringify(pr2.workspace.contextPresets).slice(0, 300))
  const prDel = await J('DELETE', `/projects/${ctxpid}/assistant/presets/${pr1.preset.id}`, { baseRevision: pr2.workspace.revision })
  if (prDel.deletedPresetId !== pr1.preset.id || (prDel.workspace.contextPresets || []).length !== 0) throw new Error('预设删除失败：' + JSON.stringify(prDel).slice(0, 300))
  console.log('A/B/C context precision api ok')
}

// ── B2-1：钉住 pins（PATCH 会话）+ retrieve 钉住优先 / 多查询 / 地图版本 + 项目地图注入 workspace prompt ──
{
  const b2pid = (await J('POST', '/projects', { name: 'B2 上下文测试' })).project.id
  await J('PUT', `/projects/${b2pid}/outline`, { chapters: [
    { id: 'b2c1', title: '绪论', draft: '绪论正文：研究缘起与问题意识。', plan: '绪论规划：先写背景，再提问题。', children: [{ id: 'b2c1a', title: '研究问题', draft: '研究问题正文内容。', children: [] }] },
    { id: 'b2c2', title: '综述', draft: '', children: [] },
  ] })
  await J('POST', `/projects/${b2pid}/notes`, { title: '绪论笔记', content: '绪论笔记：问题意识来自课堂观察。' })
  const bstore = (await import('../src/store.js')).createStore(dataDir)
  const bnotes = bstore.getNotes(b2pid)
  bstore.saveRefs(b2pid, [{ key: 'B2REF', itemType: 'journalArticle', title: '问题意识与学术写作', creators: [{ lastName: '周' }], date: '2021', abstractNote: '问题意识的形成。' }])
  const bnoteId = bnotes[0].id
  const created = await J('POST', `/projects/${b2pid}/assistant/sessions`, { title: '上下文会话' })
  const bsid = created.session.id
  let brev = created.workspace.revision
  const overPins = await fetch(`${base}/projects/${b2pid}/assistant/sessions/${bsid}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pins: Array.from({ length: 21 }, (_, i) => ({ sourceType: 'note', sourceId: `n${i}` })), baseRevision: brev }),
  })
  const overJson = await overPins.json()
  if (overPins.status !== 409 || overJson.code !== 'ASSISTANT_PINS_LIMIT') throw new Error('B2-1：钉住 > 20 应 409：' + JSON.stringify(overJson))
  const pinPatch = await J('PATCH', `/projects/${b2pid}/assistant/sessions/${bsid}`, {
    pins: [
      { sourceType: 'note', sourceId: bnoteId, title: '绪论笔记' },
      { sourceType: 'ref', sourceId: 'B2REF', title: '问题意识与学术写作' },
      { sourceType: 'chapter', sourceId: 'b2c1', title: '绪论' },
      { sourceType: 'note', sourceId: 'ghost', title: '不存在' },
      { sourceType: 'bogus', sourceId: 'x' },
    ],
    baseRevision: brev,
  })
  brev = pinPatch.workspace.revision
  const savedPins = pinPatch.workspace.sessions.find(s => s.id === bsid).pins
  if (!savedPins || savedPins.length !== 4 || savedPins[3].sourceId !== 'ghost') throw new Error('B2-1：pins 应保存 4 条（非法 sourceType 丢弃，存在性在读取时再校验）：' + JSON.stringify(savedPins))

  const rB2 = await J('POST', `/projects/${b2pid}/assistant/retrieve`, {
    query: '这节还缺什么论证？', object: { kind: 'chapter', targetId: 'b2c1a', title: '研究问题' },
    pins: savedPins, lastUser: '上一轮问的是问题意识',
  })
  const recB2 = rB2.receipt
  if (!/^map_/.test(String(recB2.mapVersion || ''))) throw new Error('B2-1：retrieve 回执应带 mapVersion：' + JSON.stringify(recB2.mapVersion))
  if (!Array.isArray(recB2.queries) || recB2.queries.length < 2 || recB2.queries.length > 3) throw new Error('B2-1：retrieve 应返回多查询 queries（2–3 条）：' + JSON.stringify(recB2.queries))
  if (recB2.droppedPins !== 1) throw new Error('B2-1：不存在的钉住项应在解析时丢弃并计数：' + recB2.droppedPins)
  const pinCands = recB2.candidates.filter(c => c.origin === 'pin')
  if (pinCands.length < 3 || recB2.candidates[0].origin !== 'pin' || recB2.included[0].origin !== 'pin' || recB2.included[0].citeIndex !== 1
    || !recB2.included.some(x => x.origin === 'pin' && x.sourceId === bnoteId)) throw new Error('B2-1：钉住项应排最前、进入 included 且 citeIndex=1：' + JSON.stringify(recB2.included.map(x => [x.citeIndex, x.origin, x.sourceId])))
  if (!recB2.included.some(x => x.sourceType === 'chapter' && x.sourceId === 'b2c1a' && x.origin === 'object')) throw new Error('B2-1：对象固定片段应带 origin:object：' + JSON.stringify(recB2.included.map(x => [x.origin, x.sourceType, x.sourceId])))

  const b2chat = await fetch(`${base}/projects/${b2pid}/assistant/chat`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'workspace', object: { kind: 'chapter', targetId: 'b2c1a', title: '研究问题' }, references: recB2.candidates, provider: 'mock', model: 'mock-fast', messages: [{ role: 'user', content: '这节还缺什么论证？' }] }),
  })
  if (!b2chat.ok) throw new Error('B2-1：workspace chat 失败：' + b2chat.status)
  if (!lastLlmSystem.startsWith('【项目地图】') || !lastLlmSystem.includes('不是证据') || !lastLlmSystem.includes('wd-need')) throw new Error('B2-1：system 开头应注入项目地图 + 不是证据规则 + wd-need 读取规则')
  if (!lastLlmSystem.includes('绪论') || !lastLlmSystem.includes('研究问题') || !lastLlmSystem.includes('可读取（kind:id）：')) throw new Error('B2-1：项目地图应含章节结构（含目标章节）与可读取清单：' + lastLlmSystem.slice(0, 400))
  if (!lastLlmPrompt.includes('（钉住）') || !lastLlmPrompt.includes('[R1] 作者笔记 · 绪论笔记（钉住）')) throw new Error('B2-1：prompt 的 [R1] 应是钉住项并带（钉住）标记：' + lastLlmPrompt.slice(0, 300))
  console.log('B2-1 pins + project map + retrieve ok')
}

// ── B2-2：延伸阅读（wd-need 解析过滤 / POST /assistant/read / PATCH 消息 readState / 续读 prompt 标记） ──
{
  const cpid = (await J('POST', '/projects', { name: 'B2-2 延伸阅读测试' })).project.id
  await J('PUT', `/projects/${cpid}/outline`, { chapters: [
    { id: 'b2c1', title: '绪论', draft: '绪论正文：研究缘起与问题意识；问题意识来自课堂观察。', plan: '绪论规划：先写背景，再提问题。', children: [] },
    { id: 'b2c2', title: '综述', draft: '综述正文。', children: [] },
  ] })
  await J('POST', `/projects/${cpid}/notes`, { title: '绪论笔记', content: '绪论笔记：问题意识来自课堂观察，需补充访谈证据。' })
  const cstore = (await import('../src/store.js')).createStore(dataDir)
  const cnotes = cstore.getNotes(cpid)
  const cnoteId = cnotes[0].id
  cstore.saveRefs(cpid, [{ key: 'B2XREF', itemType: 'journalArticle', title: '问题意识研究', creators: [{ lastName: '吴' }], date: '2022', abstractNote: '问题意识的理论来源。' }])

  // 1) chat：模型输出 wd-need → done 事件带过滤后的 requests（只留项目地图可读取清单里真实存在的，≤3、去重、非法 kind 丢弃），displayText 不含代码块
  const cchat = await fetch(`${base}/projects/${cpid}/assistant/chat`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'workspace', object: { kind: 'chapter', targetId: 'b2c1', title: '绪论' }, references: [], provider: 'mock', model: 'mock-fast', messages: [{ role: 'user', content: `【B2-TEST-NEED】【B2-NEED-ID】${cnoteId} 这段还缺什么证据？` }] }),
  })
  if (!cchat.ok) throw new Error('B2-2：workspace chat 失败：' + cchat.status)
  const ctext = await cchat.text()
  const cdoneLine = ctext.split('\n').find(l => l.includes('"type":"done"')) || ''
  const cdone = JSON.parse(cdoneLine.slice(6) || '{}')
  if (!Array.isArray(cdone.requests) || cdone.requests.length !== 2) throw new Error('B2-2：done.requests 应只剩 2 条（note + chapter；ghost / 非法类型 / 不存在 fileChunk 被过滤）：' + JSON.stringify(cdone.requests))
  if (cdone.requests[0].kind !== 'note' || cdone.requests[0].id !== cnoteId || cdone.requests[0].locator !== '关键段' || cdone.requests[1].kind !== 'chapter' || cdone.requests[1].id !== 'b2c1') throw new Error('B2-2：done.requests 内容不符：' + JSON.stringify(cdone.requests))
  if (String(cdone.displayText || '').includes('wd-need') || String(cdone.displayText || '').includes('```') || !String(cdone.displayText || '').includes('先给初步判断')) throw new Error('B2-2：displayText 应剔除 wd-need 代码块并保留正文：' + JSON.stringify(cdone.displayText))
  if (cdone.requestQuestion !== '需要核对绪论笔记') throw new Error('B2-2：done.requestQuestion 不符：' + JSON.stringify(cdone.requestQuestion))

  // 2) 保存消息：pending 申请 → 非法 readState 400 → done 成功
  const ccreated = await J('POST', `/projects/${cpid}/assistant/sessions`, { title: '延伸阅读会话' })
  const csid = ccreated.session.id
  let crev = ccreated.workspace.revision
  await J('POST', `/projects/${cpid}/assistant/sessions/${csid}/messages`, { role: 'user', content: '这段还缺什么证据？', refs: [], baseRevision: crev })
  crev = (await J('GET', `/projects/${cpid}/assistant/workspace`)).workspace.revision
  const cmsgRes = await J('POST', `/projects/${cpid}/assistant/sessions/${csid}/messages`, {
    role: 'assistant', content: cdone.displayText, turnId: 'turn_c1', status: 'done',
    readRequests: cdone.requests, readState: 'pending', readQuestion: cdone.requestQuestion, baseRevision: crev,
  })
  const cmsgId = cmsgRes.message.id
  crev = cmsgRes.workspace.revision
  if (cmsgRes.message.readState !== 'pending' || cmsgRes.message.readRequests.length !== 2 || cmsgRes.message.readQuestion !== '需要核对绪论笔记') throw new Error('B2-2：保存的助手消息应带 readRequests / readState / readQuestion：' + JSON.stringify(cmsgRes.message))

  const badState = await fetch(`${base}/projects/${cpid}/assistant/sessions/${csid}/messages/${cmsgId}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ readState: 'bogus' }),
  })
  const badStateJson = await badState.json()
  if (badState.status !== 400 || badStateJson.code !== 'ASSISTANT_READ_STATE_INVALID') throw new Error('B2-2：非法 readState 应 400 ASSISTANT_READ_STATE_INVALID：' + badState.status + JSON.stringify(badStateJson))

  const noNeedMsg = await J('POST', `/projects/${cpid}/assistant/sessions/${csid}/messages`, { role: 'assistant', content: '没有申请的普通回答', turnId: 'turn_c0', baseRevision: crev })
  crev = noNeedMsg.workspace.revision
  const noNeedPatch = await fetch(`${base}/projects/${cpid}/assistant/sessions/${csid}/messages/${noNeedMsg.message.id}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ readState: 'done' }),
  })
  const noNeedJson = await noNeedPatch.json()
  if (noNeedPatch.status !== 400 || noNeedJson.code !== 'ASSISTANT_READ_NOT_FOUND') throw new Error('B2-2：无阅读申请的消息改 readState 应 400 ASSISTANT_READ_NOT_FOUND：' + noNeedPatch.status + JSON.stringify(noNeedJson))

  const donePatch = await J('PATCH', `/projects/${cpid}/assistant/sessions/${csid}/messages/${cmsgId}`, { readState: 'done' })
  const doneMsg = donePatch.workspace.sessions.find(s => s.id === csid).messages.find(m => m.id === cmsgId)
  if (!doneMsg || doneMsg.readState !== 'done') throw new Error('B2-2：PATCH readState=done 应生效：' + JSON.stringify(doneMsg))
  const editPatch = await J('PATCH', `/projects/${cpid}/assistant/sessions/${csid}/messages/${cmsgId}`, { content: '改过的回答：先补访谈证据。' })
  const editedMsg = editPatch.workspace.sessions.find(s => s.id === csid).messages.find(m => m.id === cmsgId)
  if (!editedMsg || editedMsg.content !== '改过的回答：先补访谈证据。' || !editedMsg.editedAt) throw new Error('B2-2：PATCH content 应更新并记 editedAt：' + JSON.stringify(editedMsg))

  // 3) POST /assistant/read：按 requests 只读限额取片段，返回 origin:'read' 的 references（citeIndex 按顺序）；非法 / 不存在 → 400
  const readRes = await J('POST', `/projects/${cpid}/assistant/read`, { requests: [{ kind: 'note', id: cnoteId }, { kind: 'chapter', id: 'b2c1' }, { kind: 'ref', id: 'B2XREF' }] })
  if (!Array.isArray(readRes.references) || readRes.references.length !== 3) throw new Error('B2-2：/assistant/read 应返回 3 条参考：' + JSON.stringify(readRes.references))
  if (!readRes.references.every((r, i) => r.included === true && r.origin === 'read' && r.mode === 'fixed' && r.citeIndex === i + 1 && r.excerpt && r.chars > 0)) throw new Error('B2-2：read 参考应 included/origin:read/mode:fixed/citeIndex 连续：' + JSON.stringify(readRes.references.map(r => [r.origin, r.included, r.citeIndex, r.sourceType, r.sourceId])))
  if (!readRes.references[0].excerpt.includes('问题意识来自课堂观察') || !readRes.references[1].excerpt.includes('研究缘起') || !readRes.references[2].excerpt.includes('问题意识')) throw new Error('B2-2：read 摘录内容不符：' + JSON.stringify(readRes.references.map(r => r.excerpt.slice(0, 40))))
  if (!readRes.receipt || readRes.receipt.budgetMode !== 'read' || readRes.receipt.includedCount !== 3 || readRes.receipt.maxTotalChars !== 8000) throw new Error('B2-2：read 回执不符：' + JSON.stringify(readRes.receipt))

  const emptyRead = await fetch(`${base}/projects/${cpid}/assistant/read`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requests: [] }) })
  if (emptyRead.status !== 400) throw new Error('B2-2：空 requests 应 400：' + emptyRead.status)
  const ghostRead = await fetch(`${base}/projects/${cpid}/assistant/read`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requests: [{ kind: 'note', id: 'ghost' }] }) })
  if (ghostRead.status !== 400) throw new Error('B2-2：不可读 / 不存在材料应 400：' + ghostRead.status)

  // 4) 续读 chat：只送 read 参考 → prompt 标（延伸阅读）；system 仍带项目地图与 wd-need 规则
  const followChat = await fetch(`${base}/projects/${cpid}/assistant/chat`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'workspace', object: { kind: 'chapter', targetId: 'b2c1', title: '绪论' }, references: readRes.references, provider: 'mock', model: 'mock-fast', messages: [{ role: 'user', content: '已允许你读取申请的材料（见本次参考）。请基于这些新读到的材料补全回答。' }] }),
  })
  if (!followChat.ok) throw new Error('B2-2：续读 chat 失败：' + followChat.status)
  if (!lastLlmPrompt.includes('（延伸阅读）') || !lastLlmPrompt.includes('[R1] ') || !lastLlmSystem.includes('【项目地图】')) throw new Error('B2-2：续读 prompt 应把 read 参考标为（延伸阅读）并带项目地图：' + lastLlmPrompt.slice(0, 300))
  console.log('B2-2 read requests + /assistant/read + PATCH message ok')
}

// ── B3：素材「对话」页签服务端（自动标题 / 星标 / 编辑正文 / 删除消息 / 删除会话 / 冲突 409） ──
{
  const dpid = (await J('POST', '/projects', { name: 'B3 对话素材测试' })).project.id
  const dnew = await J('POST', `/projects/${dpid}/assistant/sessions`, { title: '新对话' })
  const dsid = dnew.session.id
  let drev = dnew.workspace.revision
  if (dnew.session.title !== '新对话') throw new Error('B3：新建会话标题应为「新对话」：' + dnew.session.title)

  // 1) 自动标题：默认「新对话」+ 第一条用户消息 → 问题前 24 字（压缩空白）
  const dq = '  帮我看看这一章的结构问题，尤其是文献综述部分还缺什么证据  '
  const du = await J('POST', `/projects/${dpid}/assistant/sessions/${dsid}/messages`, { role: 'user', content: dq, baseRevision: drev })
  drev = du.workspace.revision
  const dtitle = du.workspace.sessions.find(s => s.id === dsid).title
  if (dtitle !== dq.replace(/\s+/g, ' ').trim().slice(0, 24)) throw new Error('B3：自动标题不符：' + JSON.stringify(dtitle))
  const da = await J('POST', `/projects/${dpid}/assistant/sessions/${dsid}/messages`, { role: 'assistant', content: '初步回答', turnId: 'turn_d1', status: 'done', baseRevision: drev })
  drev = da.workspace.revision
  const dmsgId = da.message.id
  const du2 = await J('POST', `/projects/${dpid}/assistant/sessions/${dsid}/messages`, { role: 'user', content: '第二个问题不改标题', baseRevision: drev })
  drev = du2.workspace.revision
  if (du2.workspace.sessions.find(s => s.id === dsid).title !== dtitle) throw new Error('B3：首条之后不应再自动改标题：' + du2.workspace.sessions.find(s => s.id === dsid).title)

  // 2) 星标：PATCH pinned → true；非布尔 400；星标不刷新 updatedAt；改名才刷新
  const updatedBefore = du2.workspace.sessions.find(s => s.id === dsid).updatedAt
  const dpin = await J('PATCH', `/projects/${dpid}/assistant/sessions/${dsid}`, { pinned: true, baseRevision: drev })
  drev = dpin.workspace.revision
  const dses = dpin.workspace.sessions.find(s => s.id === dsid)
  if (dses.pinned !== true || dses.updatedAt !== updatedBefore) throw new Error('B3：星标应生效且不改 updatedAt：' + JSON.stringify({ pinned: dses.pinned, before: updatedBefore, after: dses.updatedAt }))
  const badPin = await fetch(`${base}/projects/${dpid}/assistant/sessions/${dsid}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pinned: 'yes' }) })
  const badPinJson = await badPin.json()
  if (badPin.status !== 400 || badPinJson.code !== 'ASSISTANT_SESSION_PINNED_INVALID') throw new Error('B3：pinned 非布尔应 400 ASSISTANT_SESSION_PINNED_INVALID：' + badPin.status + JSON.stringify(badPinJson))
  const drename = await J('PATCH', `/projects/${dpid}/assistant/sessions/${dsid}`, { title: '我的绪论修改意见', baseRevision: drev })
  drev = drename.workspace.revision
  if (drename.workspace.sessions.find(s => s.id === dsid).title !== '我的绪论修改意见' || drename.workspace.sessions.find(s => s.id === dsid).updatedAt === updatedBefore) throw new Error('B3：改名应生效并刷新 updatedAt')

  // 3) 编辑消息：PATCH content → 更新并记 editedAt；空内容 400；过期 baseRevision → 409
  const dedit = await J('PATCH', `/projects/${dpid}/assistant/sessions/${dsid}/messages/${dmsgId}`, { content: '改过的回答：先补访谈证据。', baseRevision: drev })
  drev = dedit.workspace.revision
  const deditMsg = dedit.workspace.sessions.find(s => s.id === dsid).messages.find(m => m.id === dmsgId)
  if (deditMsg.content !== '改过的回答：先补访谈证据。' || !deditMsg.editedAt) throw new Error('B3：编辑消息应写入 content 与 editedAt：' + JSON.stringify(deditMsg))
  const dempty = await fetch(`${base}/projects/${dpid}/assistant/sessions/${dsid}/messages/${dmsgId}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: '   ' }) })
  if (dempty.status !== 400) throw new Error('B3：空内容编辑应 400：' + dempty.status)
  const dstale = await fetch(`${base}/projects/${dpid}/assistant/sessions/${dsid}/messages/${dmsgId}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ baseRevision: drev - 1 }) })
  const dstaleJson = await dstale.json()
  if (dstale.status !== 409 || dstaleJson.code !== 'ASSISTANT_WORKSPACE_CONFLICT') throw new Error('B3：过期 baseRevision 的 DELETE 应 409：' + dstale.status + JSON.stringify(dstaleJson))

  // 4) 删除单条消息（会话保留）；删不存在 → 404
  const ddel = await J('DELETE', `/projects/${dpid}/assistant/sessions/${dsid}/messages/${dmsgId}`, { baseRevision: drev })
  drev = ddel.workspace.revision
  const dsesAfter = ddel.workspace.sessions.find(s => s.id === dsid)
  if (!dsesAfter || dsesAfter.messages.length !== 2 || dsesAfter.messages.some(m => m.id === dmsgId)) throw new Error('B3：删除单条消息后应只剩 2 条且会话保留：' + JSON.stringify(dsesAfter && dsesAfter.messages.map(m => m.id)))
  const ddelGhost = await fetch(`${base}/projects/${dpid}/assistant/sessions/${dsid}/messages/ghost_msg`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) })
  if (ddelGhost.status !== 404) throw new Error('B3：删除不存在的消息应 404：' + ddelGhost.status)

  // 5) 删除整个会话 → 会话消失、activeSessionId 回落
  const ddelS = await J('DELETE', `/projects/${dpid}/assistant/sessions/${dsid}`, { baseRevision: drev })
  if (ddelS.workspace.sessions.some(s => s.id === dsid)) throw new Error('B3：删除会话后不应再出现：' + JSON.stringify(ddelS.workspace.sessions.map(s => s.id)))
  if (ddelS.workspace.activeSessionId === dsid) throw new Error('B3：删除激活会话后 activeSessionId 应回落')
  console.log('B3 chats server ok')
}

// ── R5：修改提案的 409 / 幂等 / 持久撤销；审阅报告逐项处理 ──
{
  const { buildTextAnchor, reviewBaseFingerprint } = await import('../src/assistant-writeback.js')
  const { draftFingerprint: r5fp } = await import('../src/outline.js')
  const p5 = (await J('POST', '/projects', { name: 'R5 写回事务测试' })).project.id
  const draft5 = '重复原句。中间段落。重复原句。'
  await J('PUT', `/projects/${p5}/outline`, { chapters: [{ id: 'c5', title: '写回章', draft: draft5, plan: '旧规划句。', children: [] }] })
  let w5 = await J('GET', `/projects/${p5}/assistant/workspace`)
  let rev5 = w5.workspace.revision
  const ss5 = await J('POST', `/projects/${p5}/assistant/sessions`, { title: '写回测试', baseRevision: rev5 })
  rev5 = ss5.workspace.revision
  const sid5 = ss5.session.id
  const second5 = draft5.indexOf('重复原句', draft5.indexOf('重复原句') + 1)
  const anchor5 = buildTextAnchor(draft5, second5, second5 + 4)
  const createRev5 = await J('POST', `/projects/${p5}/assistant/artifacts`, {
    artifactId: 'a5rev', sessionId: sid5, type: 'revision_proposal', title: '改写提案 · 第二处',
    base: { fingerprint: r5fp(draft5), kind: 'text_revision' },
    payload: { kind: 'text_revision', chapterId: 'c5' },
    items: [{ id: 'i1', status: 'pending', before: anchor5.quote, after: '改后的第二处', reason: '更准确', target: { documentType: 'chapterDraft', documentId: 'c5', anchor: anchor5 } }],
    baseRevision: rev5,
  })
  rev5 = createRev5.workspace.revision
  const staleBaseRevision = rev5
  const ap5 = await J('POST', `/projects/${p5}/assistant/artifacts/a5rev/apply`, { requestId: 'r5-apply-1', itemIds: ['i1'], baseRevision: rev5 })
  rev5 = ap5.workspace.revision
  const afterApply5 = (await J('GET', `/projects/${p5}/outline`)).chapters[0].draft
  if (afterApply5 !== draft5.slice(0, second5) + '改后的第二处' + draft5.slice(second5 + 4)) throw new Error('R5 文本写回没有只替换第二个重复原句：' + afterApply5)
  if (ap5.artifact.status !== 'applied' || ap5.artifact.items[0].status !== 'applied' || !ap5.versionId) throw new Error('R5 应用后的成果状态 / 版本快照不符')
  const allV5 = await J('GET', `/projects/${p5}/versions`)
  if (!allV5.versions.some(v => v.id === ap5.versionId)) throw new Error('R5 应用前没有进入版本历史')
  const retry5 = await J('POST', `/projects/${p5}/assistant/artifacts/a5rev/apply`, { requestId: 'r5-apply-1', itemIds: ['i1'], baseRevision: staleBaseRevision })
  if (!retry5.idempotent || retry5.workspace.revision !== ap5.workspace.revision || (await J('GET', `/projects/${p5}/outline`)).chapters[0].draft !== afterApply5) throw new Error('R5 同 requestId 重放不应重复应用或 bump revision')
  const ud5 = await J('POST', `/projects/${p5}/assistant/artifacts/a5rev/undo`, { requestId: 'r5-undo-1', baseRevision: rev5 })
  rev5 = ud5.workspace.revision
  if (!ud5.restored || ud5.artifact.status !== 'ready' || ud5.artifact.items[0].status !== 'pending'
    || (await J('GET', `/projects/${p5}/outline`)).chapters[0].draft !== draft5) throw new Error('R5 持久撤销未恢复原文 / 待审阅状态')
  const undoRetry5 = await J('POST', `/projects/${p5}/assistant/artifacts/a5rev/undo`, { requestId: 'r5-undo-1', baseRevision: rev5 })
  if (!undoRetry5.idempotent) throw new Error('R5 重复撤销同一 requestId 应幂等')
  const redo5 = await J('POST', `/projects/${p5}/assistant/artifacts/a5rev/apply`, { requestId: 'r5-apply-2', itemIds: ['i1'], baseRevision: rev5 })
  rev5 = redo5.workspace.revision
  if (redo5.artifact.items[0].status !== 'applied') throw new Error('R5 撤销后再次应用失败')

  // 应用前改一字 → 409 / stale，且不会写正文、不会新增快照。
  const o5 = await J('GET', `/projects/${p5}/outline`)
  o5.chapters[0].draft = o5.chapters[0].draft.replace('中间段落', '中间段改')
  await J('PUT', `/projects/${p5}/outline`, { chapters: o5.chapters })
  const created5b = await J('POST', `/projects/${p5}/assistant/artifacts`, {
    artifactId: 'a5rev2', sessionId: sid5, type: 'revision_proposal', title: '改写提案 · 已过期',
    base: { fingerprint: r5fp(o5.chapters[0].draft), kind: 'text_revision' },
    payload: { kind: 'text_revision', chapterId: 'c5' },
    items: [{ id: 'i2', status: 'pending', before: '中间段改', after: '中间改后', target: { documentType: 'chapterDraft', documentId: 'c5', anchor: buildTextAnchor(o5.chapters[0].draft, o5.chapters[0].draft.indexOf('中间段改'), o5.chapters[0].draft.indexOf('中间段改') + 4) } }],
    baseRevision: rev5,
  })
  rev5 = created5b.workspace.revision
  const beforeStaleVersions = (await J('GET', `/projects/${p5}/versions`)).versions.length
  o5.chapters[0].draft = o5.chapters[0].draft + '!'
  await J('PUT', `/projects/${p5}/outline`, { chapters: o5.chapters })
  const stale5 = await fetch(`${base}/projects/${p5}/assistant/artifacts/a5rev2/apply`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ requestId: 'r5-stale-1', itemIds: ['i2'], baseRevision: rev5 }),
  })
  const stale5Json = await stale5.json()
  if (stale5.status !== 409 || stale5Json.code !== 'ASSISTANT_ANCHOR_STALE') throw new Error('R5 应用前改字应 409 ASSISTANT_ANCHOR_STALE：' + stale5.status + ' ' + JSON.stringify(stale5Json))
  if ((await J('GET', `/projects/${p5}/outline`)).chapters[0].draft !== o5.chapters[0].draft) throw new Error('R5 stale 拒绝时不应写正文')
  if ((await J('GET', `/projects/${p5}/versions`)).versions.length !== beforeStaleVersions) throw new Error('R5 stale 拒绝时不应创建快照')

  const rv5 = await J('POST', `/projects/${p5}/assistant/artifacts`, {
    artifactId: 'a5review', sessionId: sid5, type: 'review_report', title: '逐项审阅',
    base: { kind: 'section_audit', chapterId: 'c5', fingerprint: reviewBaseFingerprint('section_audit', o5.chapters, 'c5') },
    payload: { kind: 'section_audit', chapterId: 'c5', issues: [{ quote: '中间段改', problem: '测试问题', suggestion: '测试建议' }] },
    items: [{ id: 'rv0', status: 'pending', before: '中间段改', target: { documentType: 'chapterDraft', documentId: 'c5' } }],
    baseRevision: rev5,
  })
  rev5 = rv5.workspace.revision
  const accepted5 = await J('POST', `/projects/${p5}/assistant/artifacts/a5review/review-item`, { itemId: 'rv0', status: 'accepted', baseRevision: rev5 })
  rev5 = accepted5.workspace.revision
  if (accepted5.artifact.items[0].status !== 'accepted') throw new Error('R5 审阅报告逐项接受未保存')
  const ws5 = await J('GET', `/projects/${p5}/assistant/workspace`)
  if (ws5.workspace.artifacts.find(a => a.id === 'a5review').items[0].status !== 'accepted') throw new Error('R5 审阅条目状态重开后没有持久化')
  const o5c = await J('GET', `/projects/${p5}/outline`)
  o5c.chapters[0].draft += '?'
  await J('PUT', `/projects/${p5}/outline`, { chapters: o5c.chapters })
  const staleReview = await fetch(`${base}/projects/${p5}/assistant/artifacts/a5review/review-item`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ itemId: 'rv0', status: 'rejected', baseRevision: rev5 }),
  })
  const staleReviewJson = await staleReview.json()
  if (staleReview.status !== 409 || staleReviewJson.code !== 'ASSISTANT_REVIEW_STALE') throw new Error('R5 审阅后正文改动应在处理时 409 stale')
  if ((await J('GET', `/projects/${p5}/assistant/workspace`)).workspace.artifacts.find(a => a.id === 'a5review').status !== 'stale') throw new Error('R5 审阅过期状态未持久化')
  console.log('R5 writeback apply / idempotent / undo / stale / review-item ok')
}

// ── R5b：富文本章节（chapters/<cid>.json）应用 AI 文本写回后仍保留富文本文档 ──
{
  const { buildTextAnchor } = await import('../src/assistant-writeback.js')
  const { draftFingerprint } = await import('../src/outline.js')
  const pd = (await J('POST', '/projects', { name: 'R5 富文本写回测试' })).project.id
  await J('PUT', `/projects/${pd}/outline`, { chapters: [{ id: 'cd', title: '富文本写回章', draft: '', children: [] }] })
  const g0 = await J('GET', `/projects/${pd}/chapters/cd/doc`)
  const richDoc = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: '粗体原句', marks: [{ type: 'strong' }] },
    { type: 'text', text: '，普通原句。' },
    { type: 'citation', attrs: { key: 'KEY1' } },
  ] }] }
  const savedDoc = await J('PUT', `/projects/${pd}/chapters/cd/doc`, { doc: richDoc, baseHash: g0.hash })
  if (typeof savedDoc.hash !== 'string') throw new Error('R5b 富文本章节保存失败：' + JSON.stringify(savedDoc))
  const outD = await J('GET', `/projects/${pd}/outline`)
  const draftD = outD.chapters[0].draft
  if (!outD.chapters[0].hasDoc) throw new Error('R5b 保存 doc 后 outline 应标记 hasDoc')
  const posD = draftD.indexOf('普通原句')
  if (posD < 0) throw new Error('R5b 派生 Markdown 缺少目标原句：' + draftD)
  const anchorD = buildTextAnchor(draftD, posD, posD + 4)
  const wd = await J('GET', `/projects/${pd}/assistant/workspace`)
  const ssd = await J('POST', `/projects/${pd}/assistant/sessions`, { title: '富文本写回', baseRevision: wd.workspace.revision })
  const artD = await J('POST', `/projects/${pd}/assistant/artifacts`, {
    artifactId: 'adrev', sessionId: ssd.session.id, type: 'revision_proposal', title: '改写提案 · 富文本',
    base: { fingerprint: draftFingerprint(draftD), kind: 'text_revision' },
    payload: { kind: 'text_revision', chapterId: 'cd' },
    items: [{ id: 'i1', status: 'pending', before: anchorD.quote, after: '改后原句', target: { documentType: 'chapterDraft', documentId: 'cd', anchor: anchorD } }],
    baseRevision: ssd.workspace.revision,
  })
  const apD = await J('POST', `/projects/${pd}/assistant/artifacts/adrev/apply`, { requestId: 'r5d-apply-1', itemIds: ['i1'], baseRevision: artD.workspace.revision })
  if (!apD.versionId || apD.artifact.status !== 'applied') throw new Error('R5b 富文本章节写回应用失败：' + JSON.stringify(apD))
  const outAfter = await J('GET', `/projects/${pd}/outline`)
  if (!outAfter.chapters[0].hasDoc) throw new Error('R5b AI 写回后富文本 doc 被作废（hasDoc=false）')
  if (!outAfter.chapters[0].draft.includes('改后原句') || !outAfter.chapters[0].draft.includes('**粗体原句**')) throw new Error('R5b 写回后的派生 Markdown 不符：' + outAfter.chapters[0].draft)
  const gAfter = await J('GET', `/projects/${pd}/chapters/cd/doc`)
  const docStr = JSON.stringify(gAfter.doc)
  if (!gAfter.hasDoc || !docStr.includes('改后原句') || !docStr.includes('"type":"strong"') || !docStr.includes('KEY1')) throw new Error('R5b 写回后富文本文档未同步保留格式 / 引用：' + docStr.slice(0, 400))
  if (fs.existsSync(path.join(pdir(pd), '.trash', 'chapters'))) throw new Error('R5b AI 写回不应把旧富文本 doc 移进回收站')
  console.log('R5b rich-text writeback keeps chapter doc ok')
}

// ── P3：项目记忆 CRUD / 提示词带入；审稿意见 → 回应稿模型路由 ──
{
  const p6 = (await J('POST', '/projects', { name: 'P3 项目记忆测试' })).project.id
  const m0 = await J('GET', `/projects/${p6}/assistant/memory`)
  if (!m0.memory || m0.memory.revision !== 0 || m0.memory.items.length !== 0) throw new Error('P3 空记忆初始值不对')
  const m1 = await J('POST', `/projects/${p6}/assistant/memory`, { kind: 'thesis', text: '  本文的中心论点是合译分工塑造译者风格。 ', source: { type: 'manual', label: '作者确认：研究提纲' } })
  if (m1.memory.revision !== 1 || m1.item.text !== '本文的中心论点是合译分工塑造译者风格。' || m1.item.source.label !== '作者确认：研究提纲') throw new Error('P3 项目记忆新增未保存来源 / 文字')
  if (!fs.existsSync(path.join(pdir(p6), 'project-memory.json'))) throw new Error('P3 项目记忆文件未写入')
  const m2 = await J('PATCH', `/projects/${p6}/assistant/memory/${m1.item.id}`, { text: '本文的中心论点是接续式合译分工塑造译者风格。', kind: 'concept' })
  if (m2.item.kind !== 'concept' || m2.memory.revision !== 2) throw new Error('P3 项目记忆修改失败')
  const m3 = await J('DELETE', `/projects/${p6}/assistant/memory/${m1.item.id}`)
  if (m3.memory.items.length !== 0 || m3.memory.revision !== 3) throw new Error('P3 项目记忆删除失败')
  // 批次 R3：记忆增改删共用骨架后，不存在条目的 404 与错误码仍需透传
  const memMissing = await fetch(`${base}/projects/${p6}/assistant/memory/m_not_exist`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '不存在' }) })
  const memMissingBody = await memMissing.json()
  if (memMissing.status !== 404 || memMissingBody.code !== 'ASSISTANT_MEMORY_NOT_FOUND') throw new Error('P3 修改不存在记忆应 404 + ASSISTANT_MEMORY_NOT_FOUND：' + memMissing.status + ' ' + JSON.stringify(memMissingBody))
  const memDelMissing = await fetch(`${base}/projects/${p6}/assistant/memory/m_not_exist`, { method: 'DELETE' })
  const memDelMissingBody = await memDelMissing.json()
  if (memDelMissing.status !== 404 || memDelMissingBody.code !== 'ASSISTANT_MEMORY_NOT_FOUND') throw new Error('P3 删除不存在记忆应 404 + ASSISTANT_MEMORY_NOT_FOUND：' + memDelMissing.status + ' ' + JSON.stringify(memDelMissingBody))
  const m4 = await J('POST', `/projects/${p6}/assistant/memory`, { kind: 'term', text: '统一使用「接续式合译」。', source: { type: 'message', label: '作者确认的对话', messageId: 'msg_test' } })
  if (!m4.item.source.messageId) throw new Error('P3 项目记忆来源 messageId 未保留')
  const rr = await fetch(`${base}/projects/${p6}/assistant/reviewer-response`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ comments: '请补充样本量。\n请说明理论框架。', provider: 'mock', model: 'mock-fast' }),
  })
  if (!rr.ok) throw new Error('P3 reviewer-response 失败：' + rr.status)
  const rrJson = await rr.json()
  if (!String(rrJson.text || '').trim() || !lastLlmPrompt.includes('请补充样本量') || !lastLlmPrompt.includes('统一使用「接续式合译」')) throw new Error('P3 审稿回应 prompt 未带审稿意见 / 已确认约定')
  if (!lastLlmSystem.includes('不得编造')) throw new Error('P3 审稿回应 system 缺不许编造约束')
  const wc = await fetch(`${base}/projects/${p6}/assistant/chat`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'workspace', object: { kind: 'project' }, references: [], provider: 'mock', model: 'mock-fast', messages: [{ role: 'user', content: '该怎么统一术语？' }] }),
  })
  const wcText = await wc.text()
  if (!wc.ok || !wcText.includes('"type":"done"') || !lastLlmPrompt.includes('【作者已确认的项目约定】') || !lastLlmPrompt.includes('统一使用「接续式合译」')) throw new Error('P3 workspace 提示词未带入已确认项目约定')
  console.log('P3 memory CRUD + reviewer response + memory prompt ok')
}
// —— 上传元数据保存失败：不留下未登记的孤儿附件 / 提取文字 ——
{
  const pRollback = (await J('POST', '/projects', { name: '上传回滚测试', zotero: { mode: 'none' } })).project.id
  const projDir = `${pdir(pRollback)}`
  fs.writeFileSync(`${projDir}/files.json`, '{broken')
  const badUpload = await fetch(`${base}/projects/${pRollback}/files`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: '孤儿测试.txt', mime: 'text/plain', dataBase64: Buffer.from('上传失败后不应残留').toString('base64') }),
  })
  const badUploadBody = await badUpload.json()
  const leftoverFiles = fs.existsSync(`${projDir}/files`) ? fs.readdirSync(`${projDir}/files`) : []
  const leftoverTexts = fs.existsSync(`${projDir}/filesText`) ? fs.readdirSync(`${projDir}/filesText`) : []
  if (badUpload.status < 500 || !/损坏/.test(String(badUploadBody.error || ''))) throw new Error('损坏 files.json 后上传应报数据损坏：' + badUpload.status + ' ' + JSON.stringify(badUploadBody))
  if (leftoverFiles.length || leftoverTexts.length) throw new Error('上传失败后不应残留孤儿附件/提取文字：' + JSON.stringify({ leftoverFiles, leftoverTexts }))
  console.log('upload rollback ok')
}
// —— 附件存在但实际打开失败（权限不足）：不得出现未捕获异常，连接应安全结束 ——
if (typeof process.getuid === 'function' && process.getuid() !== 0) {
  const pStream = (await J('POST', '/projects', { name: '附件读取测试', zotero: { mode: 'none' } })).project.id
  const streamFile = (await J('POST', `/projects/${pStream}/files`, { name: '不可读附件.txt', mime: 'text/plain', dataBase64: Buffer.from('权限测试内容').toString('base64') })).file
  const streamBlobPath = `${pdir(pStream)}/files/${streamFile.storedName || streamFile.id}`
  fs.chmodSync(streamBlobPath, 0o000)
  let uncaughtStreamError = null
  const captureUncaught = err => { uncaughtStreamError = err }
  process.on('uncaughtException', captureUncaught)
  let rawError = ''
  try {
    const res = await fetch(`${base}/projects/${pStream}/files/${streamFile.id}/raw`, { signal: AbortSignal.timeout(5000) })
    await res.arrayBuffer()
    rawError = `HTTP ${res.status}`
  } catch (error) {
    rawError = String(error && error.message || error)
  }
  await new Promise(r => setTimeout(r, 50))
  process.removeListener('uncaughtException', captureUncaught)
  fs.chmodSync(streamBlobPath, 0o600)
  if (uncaughtStreamError) throw new Error('附件打开失败不应产生未捕获异常：' + uncaughtStreamError.message)
  if (/^HTTP 200/.test(rawError)) throw new Error('权限不足的附件不应被成功返回：' + rawError)
  console.log('raw stream error handled ok')
}
// —— 回收站条目元数据损坏：保留可见并隔离原文件，不静默消失 ——
{
  const cp = (await J('POST', '/projects', { name: '回收站损坏测试', zotero: { mode: 'none' } })).project.id
  await J('DELETE', `/projects/${cp}`)
  const before = await J('GET', '/trash')
  const entry = before.projects.find(x => x.id === cp)
  if (!entry) throw new Error('deleted project should be listed in trash')
  const trashProjectFile = `${dataDir}/trash/projects/${entry.backupId}/project.json`
  fs.writeFileSync(trashProjectFile, '{broken json')
  const after = await J('GET', '/trash')
  const corruptEntry = after.projects.find(x => x.backupId === entry.backupId)
  if (!corruptEntry || corruptEntry.corrupt !== true) throw new Error('corrupt trash project should remain listed with corrupt flag: ' + JSON.stringify(after.projects))
  const quarantined = fs.readdirSync(`${dataDir}/trash/projects/${entry.backupId}`).filter(n => n.startsWith('project.json.corrupt-'))
  if (!quarantined.length) throw new Error('corrupt trash project.json should be quarantined')
  const afterSecond = await J('GET', '/trash')
  if (!afterSecond.projects.some(x => x.backupId === entry.backupId && x.corrupt === true)) throw new Error('corrupt trash entry should stay visible after quarantine')
  let restoreStatus = 0
  try { await J('POST', '/trash/restore', { type: 'project', backupId: entry.backupId }) } catch (e) { restoreStatus = /400/.test(String(e.message)) ? 400 : 500 }
  if (restoreStatus !== 400) throw new Error('corrupt trash project restore should 400, got ' + restoreStatus)
  await J('DELETE', '/trash')
  console.log('trash corrupt entry visible + quarantined ok')
}
// —— 非 application/json 的请求体在鉴权后也不得触发写操作（CSRF 简单请求） ——
{
  const beforeCount = (await J('GET', '/projects')).projects.length
  const res = await fetch(`${base}/projects`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ name: 'csrf', zotero: { mode: 'none' } }) })
  if (res.status !== 415) throw new Error('text/plain POST should be rejected 415, got ' + res.status)
  const afterCount = (await J('GET', '/projects')).projects.length
  if (afterCount !== beforeCount) throw new Error('non-json POST must not create a project')
  console.log('json content-type guard ok')
}
// —— 5xx 错误不回内部路径；DATA_CORRUPT 保留可诊断消息 ——
{
  const { dispatch } = await import('../src/router.js')
  await (async () => {
    const chunks = []
    const res = { writableEnded: false, headersSent: false, writeHead(code) { this.statusCode = code; this.headersSent = true }, end(b) { this.writableEnded = true; chunks.push(String(b || '')) } }
    await dispatch({ handlers: { health: async () => { throw new Error('ENOENT: /Users/secret/file') } }, runtime: {} }, { method: 'GET', url: '/api/writing-desk/health', headers: {} }, res)
    const payload = JSON.parse(chunks.join('') || '{}')
    if (res.statusCode !== 500 || String(payload.error).includes('/Users/secret') || String(payload.error).includes('ENOENT')) throw new Error('5xx should mask internal error detail: ' + chunks.join(''))
  })()
  await (async () => {
    const { HttpError } = await import('../src/http.js')
    const { dispatch } = await import('../src/router.js')
    const chunks = []
    const res = { writableEnded: false, headersSent: false, writeHead(code) { this.statusCode = code; this.headersSent = true }, end(b) { this.writableEnded = true; chunks.push(String(b || '')) } }
    await dispatch({ handlers: { health: async () => { const e = new Error('数据文件损坏（notes.json）'); e.code = 'DATA_CORRUPT'; throw e } }, runtime: {} }, { method: 'GET', url: '/api/writing-desk/health', headers: {} }, res)
    const payload = JSON.parse(chunks.join('') || '{}')
    if (res.statusCode !== 500 || !String(payload.error).includes('损坏')) throw new Error('DATA_CORRUPT message should stay diagnosable: ' + chunks.join(''))
  })()
  console.log('5xx error masking ok')
}
// —— 卸载清理：afterWrite 钩子可摘除、backup.dispose 清定时器、插件 effect 注册清理 ——
{
  const { createStore } = await import('../src/store.js')
  const { createBackupService } = await import('../src/backup.js')
  const dir = '/tmp/wd-test-dispose'
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(`${dir}.backup-settings.json`, { force: true })
  const s = createStore(dir)
  s.createProject({ id: 'p_dispose', name: 'x', schemaVersion: 1, outlineRevision: 0 })
  let n = 0
  const hook = () => { n++ }
  s.addAfterWrite(hook)
  s.saveProject({ id: 'p_dispose', name: 'x', schemaVersion: 1, outlineRevision: 0 })
  if (!n) throw new Error('afterWrite hook should fire on write')
  const before = n
  s.removeAfterWrite(hook)
  s.saveProject({ id: 'p_dispose', name: 'y', schemaVersion: 1, outlineRevision: 0 })
  if (n !== before) throw new Error('removeAfterWrite should detach hook')
  const origSetTimeout = globalThis.setTimeout
  const origClearTimeout = globalThis.clearTimeout
  let timer = null
  let cleared = false
  globalThis.setTimeout = (fn, ms) => { const t = { fn, ms }; if (ms === 8000) timer = t; return t }
  globalThis.clearTimeout = (t) => { if (t === timer) cleared = true }
  try {
    const b = createBackupService(s)
    b.onStoreWrite()
    if (!timer) throw new Error('backup hook should schedule 8s timer')
    b.dispose()
    if (!cleared) throw new Error('backup.dispose should clear hookTimer')
  } finally {
    globalThis.setTimeout = origSetTimeout
    globalThis.clearTimeout = origClearTimeout
  }
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(`${dir}.backup-settings.json`, { force: true })

  // 插件 apply 必须注册卸载清理，并在清理时调用路由注销
  const cleanups = []
  let unregistered = 0
  const ctx2 = {
    effect(fn) { const d = fn(); if (typeof d === 'function') cleanups.push(d); return d },
    inject(services, fn) {
      fn({
        effect(f) { const d = f(); if (typeof d === 'function') cleanups.push(d); return d },
        webServer: { register: () => () => { unregistered++ } },
      })
    },
  }
  const unloadDir = '/tmp/wd-test-unload'
  fs.rmSync(unloadDir, { recursive: true, force: true })
  fs.rmSync(`${unloadDir}.backup-settings.json`, { force: true })
  fs.rmSync(`${unloadDir}.git-settings.json`, { force: true })
  fs.mkdirSync(unloadDir, { recursive: true })
  plugin.apply(ctx2, { dataDir: unloadDir, zoteroMcpUrl: 'http://127.0.0.1:1' })
  if (!cleanups.length) throw new Error('plugin.apply should register unload cleanup')
  for (const d of cleanups) d()
  if (unregistered < 1) throw new Error('unload cleanup should unregister route')
  fs.rmSync(unloadDir, { recursive: true, force: true })
  fs.rmSync(`${unloadDir}.backup-settings.json`, { force: true })
  fs.rmSync(`${unloadDir}.git-settings.json`, { force: true })
  console.log('unload cleanup ok')
}
// —— 模型流挂住必须超时（不能永久占死请求） ——
{
  const { streamText } = await import('../src/llm.js')
  const hangCtx = { get: () => ({ stream: () => ({ [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) }) }) }
  let status = 0
  try { await streamText(hangCtx, { provider: 'p', model: 'm', prompt: 'x', timeoutMs: 30 }) } catch (e) { status = e.status || 0 }
  if (status !== 504) throw new Error('hanging model stream should reject 504, got ' + status)
  const okCtx = { get: () => ({ async *stream() { yield { type: 'text-delta', text: 'ok' }; yield { type: 'finish', reason: { kind: 'stop' } } } }) }
  const out = await streamText(okCtx, { provider: 'p', model: 'm', prompt: 'x', timeoutMs: 500 })
  if (out !== 'ok') throw new Error('normal llm stream should return text')
  console.log('llm stream timeout ok')
}
// —— 覆盖导入大纲前自动留快照：误点「替换现有大纲」后可从版本历史找回 ——
{
  const made = await J('POST', '/projects', { name: '大纲覆盖导入快照', zotero: { mode: 'none' } })
  const ipid = made.project.id
  await J('POST', `/projects/${ipid}/outline/import`, { markdown: '# 甲章\n\n甲正文\n\n## 甲节\n\n# 乙章', mode: 'append' })
  const beforeReplace = await J('GET', `/projects/${ipid}/outline`)
  if (beforeReplace.chapters.length !== 2 || beforeReplace.chapters[0].title !== '甲章') throw new Error('append outline import mismatch: ' + JSON.stringify(beforeReplace.chapters.map(c => c.title)))
  const replaced = await J('POST', `/projects/${ipid}/outline/import`, { markdown: '# 替换后的唯一章', mode: 'replace' })
  if (replaced.chapters.length !== 1 || replaced.chapters[0].title !== '替换后的唯一章') throw new Error('replace outline import should replace outline: ' + JSON.stringify(replaced.chapters.map(c => c.title)))
  const vlist = await J('GET', `/projects/${ipid}/versions`)
  const snap = vlist.versions.find(v => v && v.reason === 'before-import')
  if (!snap) throw new Error('replace outline import should create before-import snapshot: ' + JSON.stringify(vlist.versions.map(v => v.reason)))
  const full = await J('GET', `/projects/${ipid}/versions/${snap.id}`)
  const kept = Array.isArray(full.version && full.version.chapters) ? full.version.chapters : []
  if (kept.length !== 2 || kept[0].title !== '甲章' || !kept[0].children || kept[0].children[0].title !== '甲节') throw new Error('before-import snapshot should keep previous outline: ' + JSON.stringify(kept.map(c => c.title)))
  console.log('outline replace snapshot ok')
}

// —— P0-5 版本对比 2.0：快照命名备注 + 按章 / 按段局部恢复 + 冲突检测 ——
{
  const { draftFingerprint } = await import('../src/outline.js')
  const made = await J('POST', '/projects', { name: '版本对比2局部恢复', zotero: { mode: 'none' } })
  const vpid = made.project.id
  await J('PUT', `/projects/${vpid}/outline`, { chapters: [
    { id: 'vc1', title: '第一章', draft: '第一段。\n\n第二段旧。', children: [{ id: 'vc1s', title: '子节', draft: '子节正文' }] },
    { id: 'vc2', title: '第二章', draft: '第二章不动' },
  ] })
  const v1 = await J('POST', `/projects/${vpid}/versions`, { label: '初稿', reason: 'manual', note: '保留原始措辞' })
  if (v1.version.note !== '保留原始措辞') throw new Error('createVersion should persist note: ' + JSON.stringify(v1.version))
  const v1detail = await J('GET', `/projects/${vpid}/versions/${v1.version.id}`)
  if (v1detail.version.note !== '保留原始措辞') throw new Error('snapshot detail missing note')
  // 修改元信息（重命名 + 改备注），快照正文不变
  const patchedMeta = await J('PATCH', `/projects/${vpid}/versions/${v1.version.id}`, { label: '初稿（已标注）', note: '投稿前对照' })
  if (patchedMeta.version.label !== '初稿（已标注）' || patchedMeta.version.note !== '投稿前对照') throw new Error('version meta patch failed: ' + JSON.stringify(patchedMeta))
  const v1patchedDetail = await J('GET', `/projects/${vpid}/versions/${v1.version.id}`)
  if (v1patchedDetail.version.label !== '初稿（已标注）' || !v1patchedDetail.version.chapters[0].draft.includes('第二段旧')) throw new Error('snapshot meta update should keep content')
  const emptyLabel = await fetch(`${base}/projects/${vpid}/versions/${v1.version.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ label: '' }) })
  if (emptyLabel.status !== 400) throw new Error('empty version label should 400, got ' + emptyLabel.status)

  // 当前内容：第一段未变、第二段改写 + 新增第三段，第二章与子节也已改
  const curPatch = await J('PUT', `/projects/${vpid}/outline`, { chapters: [
    { id: 'vc1', title: '第一章', draft: '第一段。\n\n第二段新。\n\n第三段新。', children: [{ id: 'vc1s', title: '子节', draft: '子节已改' }] },
    { id: 'vc2', title: '第二章', draft: '第二章也改了' },
  ] })
  const curCh1 = curPatch.chapters.find(c => c.id === 'vc1')
  if (!curCh1) throw new Error('outline PUT should keep chapter ids')
  const curHash = draftFingerprint(curCh1.draft)

  // 冲突：expectedDraftHash 过期时 409 且不改内容、不建快照
  const beforeConflictVers = (await J('GET', `/projects/${vpid}/versions`)).versions.length
  const conflictRes = await fetch(`${base}/projects/${vpid}/versions/${v1.version.id}/restore-part`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chapterId: 'vc1', scope: 'paragraph', paragraphIndex: 1, expectedDraftHash: 'stale-hash' }),
  })
  const conflictJson = await conflictRes.json()
  if (conflictRes.status !== 409 || conflictJson.code !== 'VERSION_RESTORE_CONFLICT') throw new Error('stale draft should 409 VERSION_RESTORE_CONFLICT, got ' + conflictRes.status + ' ' + JSON.stringify(conflictJson))
  const afterConflict = await J('GET', `/projects/${vpid}/outline`)
  if (afterConflict.chapters.find(c => c.id === 'vc1').draft !== curCh1.draft) throw new Error('conflict must not modify draft')
  if ((await J('GET', `/projects/${vpid}/versions`)).versions.length !== beforeConflictVers) throw new Error('conflict must not create snapshot')

  // 按段恢复：只替换第二段，第一 / 第三段、第二章、子节全部保持当前值；自动建 before-restore 快照
  const partOk = await fetch(`${base}/projects/${vpid}/versions/${v1.version.id}/restore-part`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chapterId: 'vc1', scope: 'paragraph', paragraphIndex: 1, fromVersionId: v1.version.id, expectedDraftHash: curHash }),
  }).then(r => r.json())
  const partCh1 = partOk.chapters.find(c => c.id === 'vc1')
  if (partCh1.draft !== '第一段。\n\n第二段旧。\n\n第三段新。') throw new Error('paragraph restore mismatch: ' + JSON.stringify(partCh1.draft))
  if (partOk.chapters.find(c => c.id === 'vc2').draft !== '第二章也改了') throw new Error('paragraph restore must not touch other chapters')
  if (partCh1.children.find(c => c.id === 'vc1s').draft !== '子节已改') throw new Error('paragraph restore must not touch child chapters')
  const beforeSnap = partOk.versions.find(v => v.id === partOk.beforeVersionId)
  if (!beforeSnap || beforeSnap.reason !== 'before-restore') throw new Error('partial restore should create before-restore snapshot: ' + JSON.stringify(partOk.versions.slice(0, 3)))
  if (typeof partOk.revision !== 'number' || partOk.revision <= (curPatch.revision || 0)) throw new Error('partial restore should bump outline revision')

  // 同一段再次恢复 -> unchanged，不再建快照
  const versCountAfterPart = partOk.versions.length
  const partHash2 = draftFingerprint(partCh1.draft)
  const partSame = await fetch(`${base}/projects/${vpid}/versions/${v1.version.id}/restore-part`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chapterId: 'vc1', scope: 'paragraph', paragraphIndex: 1, expectedDraftHash: partHash2 }),
  }).then(r => r.json())
  if (!partSame.unchanged || partSame.versions.length !== versCountAfterPart) throw new Error('restoring already-matching paragraph should be unchanged no-op')

  // 按章恢复：恢复第一段+第二段与章节元信息，子节保持当前不变，第二章保持当前不变
  const chapterRes = await fetch(`${base}/projects/${vpid}/versions/${v1.version.id}/restore-part`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chapterId: 'vc1', scope: 'chapter', expectedDraftHash: partHash2 }),
  }).then(r => r.json())
  const chRestored = chapterRes.chapters.find(c => c.id === 'vc1')
  if (chRestored.draft !== '第一段。\n\n第二段旧。') throw new Error('chapter restore mismatch: ' + JSON.stringify(chRestored.draft))
  if (chRestored.children.find(c => c.id === 'vc1s').draft !== '子节已改') throw new Error('chapter restore must preserve child chapters')
  if (chapterRes.chapters.find(c => c.id === 'vc2').draft !== '第二章也改了') throw new Error('chapter restore must not touch other chapters')
  if (!chapterRes.beforeVersionId || chapterRes.versions[0].id !== chapterRes.beforeVersionId) throw new Error('chapter restore should create before-restore snapshot at head')

  // 任意两个历史版本互比：从较早的 v1 作为 source，经由较新的版本路径恢复第一章
  await J('PUT', `/projects/${vpid}/outline`, { chapters: [
    { id: 'vc1', title: '第一章', draft: '版本二正文', children: [{ id: 'vc1s', title: '子节', draft: '子节正文' }] },
    { id: 'vc2', title: '第二章', draft: '第二章不动' },
  ] })
  const v2 = await J('POST', `/projects/${vpid}/versions`, { label: '二稿', reason: 'manual', note: '第二版' })
  if (v2.version.note !== '第二版') throw new Error('second version note missing')
  const currentCh1 = (await J('GET', `/projects/${vpid}/outline`)).chapters.find(c => c.id === 'vc1')
  const crossRes = await fetch(`${base}/projects/${vpid}/versions/${v2.version.id}/restore-part`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chapterId: 'vc1', scope: 'chapter', fromVersionId: v1.version.id, expectedDraftHash: draftFingerprint(currentCh1.draft) }),
  }).then(r => r.json())
  if (crossRes.chapters.find(c => c.id === 'vc1').draft !== '第一段。\n\n第二段旧。') throw new Error('cross-version restore should use fromVersionId content: ' + JSON.stringify(crossRes.chapters)?.slice(0, 300))
  // 清空备注
  const cleared = await J('PATCH', `/projects/${vpid}/versions/${v2.version.id}`, { note: '' })
  if (cleared.version.note !== undefined) throw new Error('empty note should clear note field')
  console.log('version compare 2.0 partial restore / conflict / meta ok')
}

// —— 版本快照保留富文本 doc：整书恢复 / AI 写回撤销后不能把 chapters/<id>.json 降级进回收站 ——
{
  const { buildTextAnchor } = await import('../src/assistant-writeback.js')
  const { draftFingerprint } = await import('../src/outline.js')
  const pd = (await J('POST', '/projects', { name: '快照保留富文本 doc', zotero: { mode: 'none' } })).project.id
  await J('PUT', `/projects/${pd}/outline`, { chapters: [{ id: 'dc1', title: '富文章', draft: '', children: [] }] })
  const g0 = await J('GET', `/projects/${pd}/chapters/dc1/doc`)
  const docA = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: '粗体原文', marks: [{ type: 'strong' }] },
    { type: 'text', text: '，普通原文。' },
    { type: 'citation', attrs: { key: 'K1' } },
  ] }] }
  await J('PUT', `/projects/${pd}/chapters/dc1/doc`, { doc: docA, baseHash: g0.hash })
  const v1 = await J('POST', `/projects/${pd}/versions`, { label: '含富文本 doc', reason: 'manual' })
  const v1d = await J('GET', `/projects/${pd}/versions/${v1.version.id}`)
  const snapDocStr = JSON.stringify(v1d.version.chapters[0].doc || null)
  if (!snapDocStr.includes('"type":"strong"') || !snapDocStr.includes('K1')) throw new Error('版本快照详情应保留富文本 doc：' + snapDocStr.slice(0, 300))

  // 改成另一个 doc 后整书恢复到 v1：应恢复原 doc 的 strong / citation，且不把 chapters/dc1.json 移进回收站
  const g1 = await J('GET', `/projects/${pd}/chapters/dc1/doc`)
  const docB = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '临时改写的文档' }] }] }
  await J('PUT', `/projects/${pd}/chapters/dc1/doc`, { doc: docB, baseHash: g1.hash })
  await J('POST', `/projects/${pd}/versions/${v1.version.id}/restore`, {})
  const outAfterRestore = await J('GET', `/projects/${pd}/outline`)
  const gRestored = await J('GET', `/projects/${pd}/chapters/dc1/doc`)
  const restoredStr = JSON.stringify(gRestored.doc)
  if (!outAfterRestore.chapters[0].hasDoc || !gRestored.hasDoc || !restoredStr.includes('"type":"strong"') || !restoredStr.includes('K1')) throw new Error('整书恢复后富文本 doc 丢失：' + restoredStr.slice(0, 300))
  if (fs.existsSync(path.join(pdir(pd), '.trash', 'chapters'))) throw new Error('整书恢复不应把富文本章节 doc 移进回收站')

  // AI 写回后撤销：写前快照也必须记下当前 doc，撤销后仍保留 strong / citation
  const outD = await J('GET', `/projects/${pd}/outline`)
  const draftD = outD.chapters[0].draft
  const posD = draftD.indexOf('普通原文')
  if (posD < 0) throw new Error('恢复后的 Markdown 缺少普通原文：' + draftD)
  const anchorD = buildTextAnchor(draftD, posD, posD + 4)
  const wd = await J('GET', `/projects/${pd}/assistant/workspace`)
  const ssd = await J('POST', `/projects/${pd}/assistant/sessions`, { title: '富文本撤销', baseRevision: wd.workspace.revision })
  const artD = await J('POST', `/projects/${pd}/assistant/artifacts`, {
    artifactId: 'adrev_undo_doc', sessionId: ssd.session.id, type: 'revision_proposal', title: '改写提案 · 撤销富文本',
    base: { fingerprint: draftFingerprint(draftD), kind: 'text_revision' },
    payload: { kind: 'text_revision', chapterId: 'dc1' },
    items: [{ id: 'i1', status: 'pending', before: anchorD.quote, after: '改后普通', target: { documentType: 'chapterDraft', documentId: 'dc1', anchor: anchorD } }],
    baseRevision: ssd.workspace.revision,
  })
  const apD = await J('POST', `/projects/${pd}/assistant/artifacts/adrev_undo_doc/apply`, { requestId: 'doc-apply-1', itemIds: ['i1'], baseRevision: artD.workspace.revision })
  if (!apD.versionId) throw new Error('富文本撤销用例写回失败：' + JSON.stringify(apD))
  const wsAfterD = await J('GET', `/projects/${pd}/assistant/workspace`)
  const undoD = await J('POST', `/projects/${pd}/assistant/artifacts/adrev_undo_doc/undo`, { requestId: 'doc-undo-1', baseRevision: wsAfterD.workspace.revision })
  const outUndo = await J('GET', `/projects/${pd}/outline`)
  const gUndo = await J('GET', `/projects/${pd}/chapters/dc1/doc`)
  const undoStr = JSON.stringify(gUndo.doc)
  if (!undoD.restored || !outUndo.chapters[0].hasDoc || !gUndo.hasDoc || !undoStr.includes('"type":"strong"') || !undoStr.includes('K1') || undoStr.includes('改后普通')) throw new Error('AI 写回撤销后富文本 doc 应原样恢复：' + undoStr.slice(0, 400))
  console.log('version snapshot + assistant undo keep rich doc ok')
}
// —— 批注笔记化：迁移折叠、同步 check/apply、标记删除 / 清理 / seen、resolveAnnotationsByIds、接口过滤与只读保护 ——
{
  const { createStore } = await import('../src/store.js')
  const ann = await import('../src/note-annotations.js')
  const annDir = '/tmp/wd-test-data-ann'
  fs.rmSync(annDir, { recursive: true, force: true })
  const annStore = createStore(annDir)
  fs.mkdirSync(path.join(annDir, 'projects', 'p_ann'), { recursive: true })
  fs.writeFileSync(path.join(annDir, 'projects', 'p_ann', 'project.json'), JSON.stringify({ id: 'p_ann', name: '批注测试' }))
  annStore.registerProjectFolder('p_ann', 'p_ann')
  const pA = { id: 'p_ann', zotero: { libraryID: 1 } }
  annStore.saveRefs('p_ann', [{ key: 'ITEMA', title: '文献甲', shortTitle: '文献甲' }])
  const t0 = '2026-12-20T10:00:00.000Z'
  annStore.saveNotes('p_ann', [
    { id: 'leg1', title: '文献甲 · p.2 · 批注', content: '旧高亮一', kind: 'zotero-annotation', tags: [], source: { kind: 'zotero-annotation', itemKey: 'ITEMA', attachmentKey: 'ATTA', annotationId: 'A1', annotationType: 'highlight', page: 2, color: '#ffd400' }, createdAt: t0, updatedAt: t0 },
    { id: 'leg2', title: '文献甲 · p.4 · 批注', content: '我自己改过这条', kind: 'zotero-annotation', tags: ['手记'], source: { kind: 'zotero-annotation', itemKey: 'ITEMA', attachmentKey: 'ATTA', annotationId: 'A2', annotationType: 'highlight', page: 4, color: '#ff6666' }, edited: true, createdAt: t0, updatedAt: t0 },
  ])
  ann.foldLegacyAnnotations(annStore, pA)
  const notesAfterFold = annStore.getNotes('p_ann')
  const book = notesAfterFold.find(n => n.kind === 'zotero-annotations')
  const editedKept = notesAfterFold.find(n => n.id === 'leg2')
  if (!book || !book.source || book.source.itemKey !== 'ITEMA' || !Array.isArray(book.annotations) || book.annotations.length !== 1) throw new Error('迁移折叠应生成 1 条批注笔记且只含未改的批注：' + JSON.stringify(notesAfterFold).slice(0, 400))
  if (book.annotations[0].annotationId !== 'A1' || book.annotations[0].legacyNoteId !== 'leg1' || book.annotations[0].quote !== '旧高亮一') throw new Error('折叠条目应保留 annotationId / legacyNoteId / 引文：' + JSON.stringify(book.annotations))
  if (!String(book.content).startsWith('# 文献甲 · 批注') || !String(book.content).includes('## p. 2') || !String(book.content).includes('> 旧高亮一')) throw new Error('批注笔记派生正文格式不符：' + String(book.content).slice(0, 200))
  if (!editedKept || editedKept.kind !== 'note' || editedKept.content !== '我自己改过这条' || !editedKept.originalSource) throw new Error('本地改过的旧批注应转普通笔记并保留原文：' + JSON.stringify(editedKept))
  const cnt0 = ann.annotationCounts(notesAfterFold)
  if (cnt0.annotationCount !== 1 || cnt0.noteCount !== 1) throw new Error('统计口径应把批注条目与作者笔记分开：' + JSON.stringify(cnt0))
  // 幂等：再次迁移不重复折叠
  ann.foldLegacyAnnotations(annStore, pA)
  if (annStore.getNotes('p_ann').filter(n => n.kind === 'zotero-annotations').length !== 1) throw new Error('再次折叠不应重复生成批注笔记')
  // 旧 noteId 按 legacyNoteId 兼容解析
  const resOld = ann.resolveAnnotationsByIds(annStore.getNotes('p_ann'), ['leg1', 'A1'])
  if (resOld.length !== 1 || resOld[0].annotationId !== 'A1' || resOld[0].quote !== '旧高亮一') throw new Error('resolveAnnotationsByIds 应兼容旧 noteId 并去重：' + JSON.stringify(resOld))
  const resLegacyOnly = ann.resolveAnnotationsByIds(annStore.getNotes('p_ann'), ['leg1'])
  if (resLegacyOnly.length !== 1 || resLegacyOnly[0].annotationId !== 'A1' || resLegacyOnly[0].quote !== '旧高亮一') throw new Error('resolveAnnotationsByIds 只传旧 noteId 也应命中：' + JSON.stringify(resLegacyOnly))

  let live = [
    { id: 'A1', type: 'highlight', text: '旧高亮一（改）', content: '旧高亮一（改）', comment: '补一句评论', page: 2, color: '#ffd400', tags: ['声音'], sortIndex: 1 },
    { id: 'A3', type: 'underline', text: '新批注三', content: '新批注三', page: 6, color: '#2ea8e5', sortIndex: 2 },
  ]
  const fakeAnnZotero = { async getAnnotations() { return live.map(x => ({ ...x })) } }
  const chk = await ann.checkAnnotationSync(annStore, fakeAnnZotero, pA, { itemKeys: ['ITEMA'] })
  if (chk.checked !== 1 || chk.items.length !== 1) throw new Error('同步预检应检查 1 篇并报告差异：' + JSON.stringify(chk).slice(0, 300))
  const it = chk.items[0]
  if (it.itemKey !== 'ITEMA' || it.noteId !== book.id || it.added.length !== 1 || it.added[0].annotationId !== 'A3' || it.changed.length !== 1 || it.changed[0].annotationId !== 'A1') throw new Error('同步预检差异不符：' + JSON.stringify(it).slice(0, 400))
  if (it.removed.length !== 0) throw new Error('无删除时 removed 应为空')
  // 预检只读
  if (annStore.getNotes('p_ann').find(n => n.id === book.id).annotations.length !== 1) throw new Error('同步预检不能改数据')
  const appRes = await ann.applyAnnotationSync(annStore, fakeAnnZotero, pA, { decisions: [{ itemKey: 'ITEMA', add: true, update: true }] })
  if (appRes.updated !== 1 || appRes.created !== 0) throw new Error('同步应用应更新已有批注笔记：' + JSON.stringify(appRes))
  const book2 = annStore.getNotes('p_ann').find(n => n.id === book.id)
  if (book2.annotations.length !== 2 || book2.annotations.find(e => e.annotationId === 'A3').isNew !== true) throw new Error('同步后应新增 A3 并标 isNew：' + JSON.stringify(book2.annotations))
  const e1 = book2.annotations.find(e => e.annotationId === 'A1')
  if (e1.quote !== '旧高亮一（改）' || e1.comment !== '补一句评论' || e1.legacyNoteId !== 'leg1' || e1.isNew === true) throw new Error('更新 A1 应保留 legacyNoteId、写入新评论且不标新增：' + JSON.stringify(e1))
  if (!String(book2.content).includes('> 旧高亮一（改）') || !String(book2.content).includes('批注：补一句评论') || !String(book2.content).includes('## p. 6')) throw new Error('同步后派生正文未更新：' + String(book2.content).slice(0, 300))
  // 查看后清掉新增标记
  const seen = await ann.markAnnotationsSeen(annStore, pA, book.id)
  if (seen.cleared < 1) throw new Error('seen 应清掉 isNew')
  const bookSeen = annStore.getNotes('p_ann').find(n => n.id === book.id)
  if (bookSeen.annotations.some(e => e.isNew)) throw new Error('seen 后不应残留 isNew: ' + JSON.stringify({ seen, id: book.id, ids: annStore.getNotes('p_ann').filter(n=>n.kind==='zotero-annotations').map(n=>[n.id,n.annotations.map(e=>[e.annotationId,e.isNew])]) }))
  // 来源端删除 → 先标 sourceDeleted → 清理移除条目，笔记保留
  live = [live[0]]
  const chk2 = await ann.checkAnnotationSync(annStore, fakeAnnZotero, pA, { itemKeys: ['ITEMA'] })
  if (chk2.items.length !== 1 || chk2.items[0].removed.length !== 1 || chk2.items[0].removed[0].annotationId !== 'A3') throw new Error('来源端删除应报 removed：' + JSON.stringify(chk2.items).slice(0, 300))
  await ann.applyAnnotationSync(annStore, fakeAnnZotero, pA, { decisions: [{ itemKey: 'ITEMA', add: true, update: true, markDeleted: true }] })
  const bookDel = annStore.getNotes('p_ann').find(n => n.id === book.id)
  if (bookDel.annotations.length !== 2 || bookDel.annotations.find(e => e.annotationId === 'A3').state !== 'sourceDeleted') throw new Error('来源端删除应先标 sourceDeleted 不物理删：' + JSON.stringify(bookDel.annotations))
  if (ann.annotationCounts(annStore.getNotes('p_ann')).annotationCount !== 2) throw new Error('已删除条目仍计入批注条目数（合计）')
  const clean = await ann.cleanupDeletedAnnotations(annStore, pA, book.id)
  const bookClean = annStore.getNotes('p_ann').find(n => n.id === book.id)
  if (clean.removed !== 1 || bookClean.annotations.length !== 1 || String(bookClean.content).includes('新批注三') || String(bookClean.content).includes('Zotero 已删除')) throw new Error('清理应移除已删除条目并重派生正文：' + JSON.stringify({ clean, n: bookClean.annotations.length }).slice(0, 200))
  if (!fs.existsSync(`${pdir('p_ann', annDir)}/notes.json`)) throw new Error('清理后笔记仍应落盘')

  // 图片批注（没有文字）也要收成条目，能定位回原 PDF 页
  const fakeImgZotero = { async getAnnotations() { return [{ id: 'IMG1', type: 'image', page: 5, color: '#ffd400', parentKey: 'ATTA', sortIndex: 3 }] } }
  const chkImg = await ann.checkAnnotationSync(annStore, fakeImgZotero, pA, { itemKeys: ['ITEMA'] })
  if (chkImg.items.length !== 1 || chkImg.items[0].added.length !== 1 || chkImg.items[0].added[0].annotationId !== 'IMG1' || chkImg.items[0].added[0].type !== 'image') throw new Error('图片批注同步预检应作为新增条目：' + JSON.stringify(chkImg.items).slice(0, 400))
  await ann.applyAnnotationSync(annStore, fakeImgZotero, pA, { decisions: [{ itemKey: 'ITEMA', add: true }] })
  const imgBook = annStore.getNotes('p_ann').find(n => n.id === book.id)
  const imgEntry = imgBook.annotations.find(e => e.annotationId === 'IMG1')
  if (!imgEntry || imgEntry.type !== 'image' || imgEntry.quote !== '' || imgEntry.attachmentKey !== 'ATTA' || imgEntry.page !== 5) throw new Error('图片批注条目字段不符：' + JSON.stringify(imgEntry))
  if (!String(imgBook.content).includes('〔图片批注〕')) throw new Error('图片批注派生正文应有占位：' + String(imgBook.content).slice(0, 300))

  // 1.10 规整后批注：text=高亮原文、content=评论、comment=评论 → 引文与评论必须分开保存，不能把评论当引文
  live = [
    { id: 'A1', type: 'highlight', text: '旧高亮一（改）', content: '旧高亮一（改）', comment: '补一句评论', page: 2, color: '#ffd400', tags: ['声音'], sortIndex: 1, parentKey: 'ATTA' },
    { id: 'IMG1', type: 'image', page: 5, color: '#ffd400', parentKey: 'ATTA', sortIndex: 3 },
    { id: 'A4', type: 'highlight', text: '高亮原文四', content: '我的评论四', comment: '我的评论四', page: 7, color: '#ffd400', sortIndex: 4, parentKey: 'ATTA' },
  ]
  await ann.checkAnnotationSync(annStore, fakeAnnZotero, pA, { itemKeys: ['ITEMA'] })
  await ann.applyAnnotationSync(annStore, fakeAnnZotero, pA, { decisions: [{ itemKey: 'ITEMA', add: true }] })
  const quoteBook = annStore.getNotes('p_ann').find(n => n.id === book.id)
  const qEntry = quoteBook.annotations.find(e => e.annotationId === 'A4')
  if (!qEntry || qEntry.quote !== '高亮原文四' || qEntry.comment !== '我的评论四') throw new Error('1.10 高亮+评论应拆成 quote / comment：' + JSON.stringify(qEntry))
  if (!String(quoteBook.content).includes('> 高亮原文四') || !String(quoteBook.content).includes('批注：我的评论四') || String(quoteBook.content).includes('> 我的评论四')) throw new Error('派生的批注笔记正文应引原文、单列评论：' + String(quoteBook.content).slice(0, 400))

  // 唯一附件变化时，批注笔记 source.attachmentKey 随新附件更新，不能沿用旧值
  live = live.map(x => ({ ...x, parentKey: 'ATTB' }))
  await ann.checkAnnotationSync(annStore, fakeAnnZotero, pA, { itemKeys: ['ITEMA'] })
  await ann.applyAnnotationSync(annStore, fakeAnnZotero, pA, { decisions: [{ itemKey: 'ITEMA', update: true }] })
  const movedBook = annStore.getNotes('p_ann').find(n => n.id === book.id)
  if (movedBook.source.attachmentKey !== 'ATTB') throw new Error('唯一附件变化后 source.attachmentKey 应更新为 ATTB：' + JSON.stringify(movedBook.source))

  // 大项目（>300 篇）：全项目同步预检与应用必须覆盖全部文献，不能静默截断前 300 篇
  {
    const manyDir = '/tmp/wd-test-data-ann-many'
    fs.rmSync(manyDir, { recursive: true, force: true })
    const manyStore = createStore(manyDir)
    fs.mkdirSync(path.join(manyDir, 'projects', 'p_many'), { recursive: true })
    fs.writeFileSync(path.join(manyDir, 'projects', 'p_many', 'project.json'), JSON.stringify({ id: 'p_many', name: '大批量批注测试' }))
    manyStore.registerProjectFolder('p_many', 'p_many')
    const pMany = { id: 'p_many', zotero: { libraryID: 1 } }
    const manyRefs = Array.from({ length: 305 }, (_, i) => ({ key: 'R' + String(i).padStart(3, '0'), title: '批量文献 ' + i }))
    manyStore.saveRefs('p_many', manyRefs)
    const manyFakeZ = { async getAnnotations(itemKey) { return itemKey === 'R304' ? [{ id: 'A304', type: 'highlight', text: '最后一条批注', page: 1, color: '#ffd400', sortIndex: 1 }] : [] } }
    const manyChk = await ann.checkAnnotationSync(manyStore, manyFakeZ, pMany, {})
    if (manyChk.checked !== 305 || manyChk.items.length !== 1 || manyChk.items[0].itemKey !== 'R304') throw new Error('全项目同步预检应核对全部 305 篇并发现第 305 篇批注：' + JSON.stringify({ checked: manyChk.checked, items: manyChk.items.map(x => x.itemKey) }))
    const manyRes = await ann.applyAnnotationSync(manyStore, manyFakeZ, pMany, { decisions: manyRefs.map(r => ({ itemKey: r.key, add: true, update: true })) })
    const manyNote = manyStore.getNotes('p_many').find(n => n.kind === 'zotero-annotations' && n.source && n.source.itemKey === 'R304')
    if (manyRes.created !== 1 || !manyNote) throw new Error('全项目同步应用应写入第 305 篇的批注记录（不能截断在 300 篇）：' + JSON.stringify(manyRes).slice(0, 200))
  }

  // 接口层：listNotes?kind=zotero-annotations 只返回批注笔记；批注笔记只读（PUT 400）
  const pAnn = (await J('POST', '/projects', { name: '批注笔记接口测试', zotero: { mode: 'none' } })).project
  const pAnnNotesFile = `${pdir(pAnn.id)}/notes.json`
  const pAnnNotes = JSON.parse(fs.readFileSync(pAnnNotesFile, 'utf8'))
  pAnnNotes.push({ ...JSON.parse(JSON.stringify(bookClean)), id: 'ab_api', source: { ...bookClean.source } }, { id: 'n_author', title: '作者笔记', content: '正文', kind: 'markdown', tags: [], source: null, createdAt: t0, updatedAt: t0 })
  fs.writeFileSync(pAnnNotesFile, JSON.stringify(pAnnNotes))
  const onlyAnno = (await J('GET', `/projects/${pAnn.id}/notes?kind=zotero-annotations`)).notes
  if (onlyAnno.length !== 1 || onlyAnno[0].id !== 'ab_api') throw new Error('listNotes?kind=zotero-annotations 过滤不符：' + JSON.stringify(onlyAnno.map(n => n.id)))
  const putAnno = await fetch(`${base}/projects/${pAnn.id}/notes/ab_api`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: '想改标题', content: '想改内容' }) })
  if (putAnno.status !== 400) throw new Error('批注笔记应禁止直接修改（400），实际 ' + putAnno.status)
  // 同步预检接口：项目无 Zotero 绑定 → 不抛 500，返回结构化结果
  const chkApi = await fetch(`${base}/projects/${pAnn.id}/annotations/sync/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ itemKeys: ['ITEMA'] }) })
  if (chkApi.status !== 200) throw new Error('annotations/sync/check 应返回 200：' + chkApi.status)
  console.log('annotation notes migration / sync / cleanup / seen / api ok')
}
// —— 分布式状态一致性修复（SYNC-3/8/9）：版本恢复 revision 基线、新建笔记幂等、新建项目幂等、删除基线 ——
{
  const pReq1 = await J('POST', '/projects', { name: 'SYNC-9 幂等创建项目', zotero: { mode: 'none' }, requestId: 'sync-req-project-1' })
  const pReq2 = await J('POST', '/projects', { name: 'SYNC-9 幂等创建项目', zotero: { mode: 'none' }, requestId: 'sync-req-project-1' })
  const listed = (await J('GET', '/projects')).projects.filter(p => p.name === 'SYNC-9 幂等创建项目')
  if (pReq1.project.id !== pReq2.project.id || pReq2.replayed !== true || listed.length !== 1) throw new Error('新建项目 requestId 重试应返回同一项目且不重复创建：' + JSON.stringify({ a: pReq1.project.id, b: pReq2.project.id, listed: listed.length }))
  const reqPid = pReq1.project.id
  const nc1 = await J('POST', `/projects/${reqPid}/notes`, { title: '幂等笔记', content: '第一版', clientRequestId: 'sync-note-1' })
  const nc2 = await J('POST', `/projects/${reqPid}/notes`, { title: '幂等笔记', content: '第一版', clientRequestId: 'sync-note-1' })
  const ncList = (await J('GET', `/projects/${reqPid}/notes?summary=1`)).notes
  if (nc1.note.id !== nc2.note.id || nc2.replayed !== true || ncList.length !== 1) throw new Error('新建笔记 clientRequestId 重试应幂等返回原笔记：' + JSON.stringify({ a: nc1, b: nc2, count: ncList.length }))
  const delBad = await fetch(`${base}/projects/${reqPid}/notes/${nc1.note.id}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ baseUpdatedAt: 'stale' }) })
  const delBadBody = await delBad.json()
  if (delBad.status !== 409 || delBadBody.code !== 'NOTE_CONFLICT' || (await J('GET', `/projects/${reqPid}/notes/${nc1.note.id}`)).note.id !== nc1.note.id) throw new Error('删除笔记基线过期应 409 NOTE_CONFLICT 且保留笔记：' + delBad.status + ' ' + JSON.stringify(delBadBody))

  const vp = (await J('POST', '/projects', { name: 'SYNC-3 整书恢复基线', zotero: { mode: 'none' } })).project.id
  const outV1 = await J('PUT', `/projects/${vp}/outline`, { chapters: [{ title: '基线章', draft: '一稿正文' }] })
  const vch = outV1.chapters[0].id
  const vSnap = await J('POST', `/projects/${vp}/versions`, { label: '一稿', reason: 'manual' })
  const outV2 = await J('PUT', `/projects/${vp}/outline`, { chapters: [{ id: vch, title: '基线章', draft: '二稿正文' }] })
  const staleRev = await fetch(`${base}/projects/${vp}/versions/${vSnap.version.id}/restore`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expectedRevision: Math.max(0, (outV2.revision || 0) - 1) }) })
  const staleRevBody = await staleRev.json()
  const stillV2 = (await J('GET', `/projects/${vp}/outline`)).chapters.find(c => c.id === vch)
  if (staleRev.status !== 409 || staleRevBody.code !== 'VERSION_RESTORE_CONFLICT' || stillV2.draft !== '二稿正文') throw new Error('整书恢复 revision 过期应 409 VERSION_RESTORE_CONFLICT 且不改内容：' + staleRev.status + ' ' + JSON.stringify(staleRevBody))
  const okRev = await J('POST', `/projects/${vp}/versions/${vSnap.version.id}/restore`, { expectedRevision: outV2.revision })
  if (okRev.chapters.find(c => c.id === vch).draft !== '一稿正文') throw new Error('整书恢复 revision 匹配时应正常恢复：' + JSON.stringify(okRev.chapters))
  console.log('SYNC-3/8/9 restore revision / create idempotency / delete baseline ok')
}
// —— 服务端错误按 x-wd-lang 下发（第 8 项）：errorKey + 本地化 error，缺省 zh-CN 兼容原中文 ——
{
  const enProj = await fetch(`${base}/projects/not-exist-pid`, { headers: { 'x-wd-lang': 'en' } })
  const enProjBody = await enProj.json()
  if (enProj.status !== 404 || enProjBody.error !== 'Project does not exist' || enProjBody.errorKey !== 'err.projectDoesNotExist') throw new Error('x-wd-lang: en 项目不存在应下发英文与 errorKey：' + JSON.stringify(enProjBody))
  const zhProj = await fetch(`${base}/projects/not-exist-pid`)
  const zhProjBody = await zhProj.json()
  if (zhProj.status !== 404 || zhProjBody.error !== '项目不存在') throw new Error('缺省 x-wd-lang 应保持中文报错：' + JSON.stringify(zhProjBody))
  const zhHdr = await fetch(`${base}/projects/not-exist-pid`, { headers: { 'x-wd-lang': 'zh-CN' } })
  if ((await zhHdr.json()).error !== '项目不存在') throw new Error('x-wd-lang: zh-CN 应保持中文报错')
  const enBody = await fetch(`${base}/projects`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wd-lang': 'en' }, body: '{}' })
  const enBodyJson = await enBody.json()
  if (enBody.status !== 400 || enBodyBodyMismatch(enBodyJson)) throw new Error('400 参数错误应按 x-wd-lang 英文化：' + JSON.stringify(enBodyJson))
  const ctErr = await fetch(`${base}/projects`, { method: 'POST', headers: { 'content-type': 'text/plain', 'x-wd-lang': 'en' }, body: 'x' })
  const ctJson = await ctErr.json()
  if (ctErr.status !== 415 || ctJson.error !== 'Request body must be application/json' || !ctJson.errorKey) throw new Error('415 content-type 错误应英文化：' + JSON.stringify(ctJson))
  const unknownRoute = await fetch(`${base}/no-such-endpoint`, { headers: { 'x-wd-lang': 'en' } })
  const urJson = await unknownRoute.json()
  if (unknownRoute.status !== 404 || urJson.error !== 'Unknown endpoint: GET /no-such-endpoint' || !urJson.errorKey) throw new Error('未知路由错误应模板英文化：' + JSON.stringify(urJson))
  console.log('x-wd-lang server error localization ok')
}
function enBodyBodyMismatch(j) { return j.error !== 'Enter the project name' || !j.errorKey }

// —— 项目写作语言：创建锁定、默认值、迁移、AI 提示词与对话语言分离 ——
{
  // 非法写作语言必须在任何 Zotero 调用与落盘之前拒绝
  let zoteroCalls = 0
  const countingZotero = {
    defaultLibraryID: async () => { zoteroCalls++; return 1 },
    getCollections: async () => { zoteroCalls++; return [] },
    createCollection: async () => { zoteroCalls++; return { key: 'SHOULDN_T' } },
  }
  let badLangErr = null
  try { await createProjectRecord({}, countingZotero, { name: '非法语言项目', language: 'fr' }) } catch (e) { badLangErr = e }
  if (!badLangErr || badLangErr.status !== 400 || badLangErr.code !== 'WRITING_LANGUAGE_INVALID' || zoteroCalls !== 0) {
    throw new Error('非法写作语言应在触达 Zotero 前 400 拒绝：' + JSON.stringify({ status: badLangErr && badLangErr.status, code: badLangErr && badLangErr.code, zoteroCalls }))
  }

  const defProj = (await J('POST', '/projects', { name: '默认中文项目', zotero: { mode: 'none' } })).project
  if (defProj.language !== 'zh' || defProj.citationStyle !== 'gb7714' || defProj.styleProfile.basedOn !== 'zh-journal-gb7714') throw new Error('默认中文项目语言/引用/规范不符：' + JSON.stringify({ language: defProj.language, citationStyle: defProj.citationStyle, basedOn: defProj.styleProfile.basedOn }))
  const diskZh = JSON.parse(fs.readFileSync(`${pdir(defProj.id)}/project.json`, 'utf8'))
  const listedZh = (await J('GET', '/projects')).projects.find(p => p.id === defProj.id)
  if (diskZh.language !== 'zh' || !listedZh || listedZh.language !== 'zh') throw new Error('中文项目语言未落盘或未出现在列表')

  const enCreated = await J('POST', '/projects', { name: 'English Writing Project', language: 'en', zotero: { mode: 'none' } })
  const ep = enCreated.project
  if (ep.language !== 'en' || ep.citationStyle !== 'apa' || ep.styleProfile.basedOn !== 'en-journal-manuscript') throw new Error('英文项目默认 APA 与英文规范档案不符：' + JSON.stringify({ language: ep.language, citationStyle: ep.citationStyle, basedOn: ep.styleProfile.basedOn }))
  const diskEn = JSON.parse(fs.readFileSync(`${pdir(ep.id)}/project.json`, 'utf8'))
  const listedEn = (await J('GET', '/projects')).projects.find(p => p.id === ep.id)
  if (diskEn.language !== 'en' || !listedEn || listedEn.language !== 'en') throw new Error('英文项目语言未落盘或未出现在列表')

  const samePatch = await J('PATCH', `/projects/${ep.id}`, { language: 'en' })
  if (samePatch.project.language !== 'en') throw new Error('同值 PATCH language 应保持英文')
  const patchLock = await fetch(`${base}/projects/${ep.id}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json', 'x-wd-lang': 'en' }, body: JSON.stringify({ language: 'zh', name: 'SHOULD_NOT_BE_APPLIED' }),
  })
  const lockBody = await patchLock.json()
  if (patchLock.status !== 409 || lockBody.code !== 'PROJECT_LANGUAGE_IMMUTABLE' || lockBody.error !== 'The project writing language cannot be changed after creation') {
    throw new Error('PATCH 改写作语言应 409 PROJECT_LANGUAGE_IMMUTABLE 且按 x-wd-lang 英文化：' + patchLock.status + ' ' + JSON.stringify(lockBody))
  }
  const afterLock = (await J('GET', `/projects/${ep.id}`)).project
  if (afterLock.language !== 'en' || afterLock.name !== 'English Writing Project') throw new Error('锁定拒绝后项目语言与名称均不得被部分修改：' + JSON.stringify({ name: afterLock.name, language: afterLock.language }))
  for (const payload of [{ language: 'de' }, { language: 'zh', writingLanguage: 'en' }]) {
    const r = await fetch(`${base}/projects/${ep.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
    const b = await r.json()
    if (r.status !== 400 || b.code !== 'WRITING_LANGUAGE_INVALID') throw new Error('非法/冲突写作语言 PATCH 应 400：' + JSON.stringify({ status: r.status, body: b }))
  }
  const aliasProj = (await J('POST', '/projects', { name: 'Alias English', writingLanguage: 'en', zotero: { mode: 'none' } })).project
  if (aliasProj.language !== 'en') throw new Error('创建时 writingLanguage=en 兼容别名应归一为 project.language')

  await J('PUT', `/projects/${ep.id}/outline`, { chapters: [{ id: 'enc1', title: 'Introduction', requirement: 'Explain the research gap', targetWords: 500, draft: 'Prior studies have focused on lexical choice. This gap remains unresolved.' }] })

  // 旧 /revise：中文修改要求也不能把英文项目的改写产物变成中文提示
  const revRes = await J('POST', `/projects/${ep.id}/revise`, { provider: 'mock', model: 'mock-fast', selection: 'This gap remains unresolved.', instruction: '请用中文改写得更简洁', chapterTitle: 'Introduction' })
  if (!revRes.text || !lastLlmSystem.includes('academic English editor') || !lastLlmSystem.includes('Project writing language: English') || !lastLlmPrompt.includes('【项目写作语言】English')) {
    throw new Error('英文项目 /revise 应使用英文改写 system 与语言上下文：' + JSON.stringify({ sys: lastLlmSystem.slice(-400), prompt: lastLlmPrompt.slice(-300) }))
  }

  // 统一 AI 写作预览：即使 customInstruction 要求写中文，system 与 prompt 仍锁定英文交付
  const pvRes = await fetch(`${base}/projects/${ep.id}/writing-ai/preview`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'mock', model: 'mock-fast', actionId: 'chapter.custom', target: { kind: 'chapter', targetId: 'enc1' }, customInstruction: '请用中文写一段研究背景' }),
  })
  const pvBody = await pvRes.text()
  if (!pvRes.ok || !pvBody.includes('"type":"done"')) throw new Error('英文项目 writing-ai preview 应成功：' + pvRes.status + ' ' + pvBody.slice(0, 200))
  const pvBlockCount = lastLlmSystem.split('【Project writing language: English (locked to this project)】').length - 1
  if (!lastLlmSystem.includes('Write ALL deliverable content in English') || pvBlockCount !== 1 || !lastLlmPrompt.includes('约 500 words') || !lastLlmPrompt.includes('【项目写作语言】English（固定')) {
    throw new Error('英文项目 AI 写作预览应注入一次英文交付规则并用 words 篇幅：' + JSON.stringify({ pvBlockCount, promptTail: lastLlmPrompt.slice(-500) }))
  }

  // 摘要生成：忽略请求体 language='zh'，服从项目 'en'，英文关键词不被 24 字符截断
  const metaRes = await J('POST', `/projects/${ep.id}/meta/generate`, { kind: 'both', language: 'zh', provider: 'mock', model: 'mock-fast' })
  if (metaRes.constraints.language !== 'en' || !lastLlmSystem.includes('draft an abstract and keywords for an English project') || !lastLlmPrompt.includes('words（按英文单词数计') || metaRes.abstract.length < 250 || metaRes.keywords[0] !== 'translatorial voice and narrative focalization' || !metaRes.meta.keywords.includes('; ')) {
    throw new Error('英文项目摘要必须忽略 body.language 覆盖并保留英文关键词/长度：' + JSON.stringify({ lang: metaRes.constraints.language, abstractLen: metaRes.abstract.length, keywords: metaRes.keywords }))
  }

  // AI 助手对话：中文提问时解释可中文，但文稿建议 / revised 必须英文
  const chatRes = await fetch(`${base}/projects/${ep.id}/assistant/chat`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'chapter', chapterId: 'enc1', provider: 'mock', model: 'mock-fast', messages: [{ role: 'user', content: '请用中文解释一下这段论证哪里薄弱？' }] }),
  })
  const chatText = await chatRes.text()
  if (!chatRes.ok || !chatText.includes('"type":"done"')) throw new Error('英文项目章节对话应正常返回 done：' + chatRes.status + ' ' + chatText.slice(0, 200))
  if (!lastLlmSystem.includes('Conversation language: follow the language of the author') || !lastLlmSystem.includes('revised field of wd-revise suggestions') || !lastLlmPrompt.includes('【语言边界】项目写作语言：English。解释可用你最新提问的语言')) {
    throw new Error('英文项目对话应注入 conversational 规则（解释跟随提问、文稿建议英文）：' + JSON.stringify({ sys: lastLlmSystem.slice(-500), prompt: lastLlmPrompt.slice(-300) }))
  }

  // 中文项目即使用英文提问，交付文稿规则仍是中文，提示词不随 UI 请求头语言变化
  await J('PUT', `/projects/${defProj.id}/outline`, { chapters: [{ id: 'zhc1', title: '绪论', draft: '已有中文正文。' }] })
  const zhRev = await J('POST', `/projects/${defProj.id}/revise`, { provider: 'mock', model: 'mock-fast', selection: '已有中文正文', instruction: 'Please rewrite in English' })
  if (!zhRev.text || !lastLlmSystem.includes('项目写作语言：中文') || lastLlmSystem.includes('Project writing language: English')) throw new Error('中文项目英文指示下 system 仍须锁定中文交付')
  console.log('project writing language create/immutable/migrate/AI language split ok')
}

/* ── 提纲版本接口（独立版本线）：planRevision 语义 / 保存 / 列表 / 快照 / 改名 / 冲突 / 恢复 ── */
{
  const pvProj = (await J('POST', '/projects', { name: '提纲版本接口测试', zotero: { mode: 'none' } })).project
  const ppid = pvProj.id
  const doc = t => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] })
  const out1 = await J('PUT', `/projects/${ppid}/outline`, { chapters: [
    { id: 'pvc1', title: '第一节', draft: '正文不动一', plan: '提纲 v1', planDoc: doc('提纲 v1'), noteIds: ['n1'], children: [] },
    { id: 'pvc2', title: '第二节', draft: '正文不动二', children: [] },
  ] })
  if (out1.planRevision !== 1) throw new Error('首次写入提纲内容应让 planRevision 从 0 → 1：' + out1.planRevision)
  const out2 = await J('PUT', `/projects/${ppid}/outline`, { chapters: [
    { id: 'pvc1', title: '第一节改名', draft: '正文不动一', plan: '提纲 v1', planDoc: doc('提纲 v1'), noteIds: ['n1'], children: [] },
    { id: 'pvc2', title: '第二节', draft: '正文不动二', children: [] },
    { id: 'pvc3', title: '新增节', draft: '', children: [] },
  ] })
  if (out2.planRevision !== 1) throw new Error('只改目录 / 标题不应推进 planRevision：' + out2.planRevision)
  const out3 = await J('PUT', `/projects/${ppid}/outline`, { chapters: [
    { id: 'pvc1', title: '第一节改名', draft: '正文改过了', plan: '提纲 v2', planDoc: doc('提纲 v2'), noteIds: ['n1'], children: [] },
    { id: 'pvc2', title: '第二节', draft: '正文不动二', children: [] },
    { id: 'pvc3', title: '新增节', draft: '', children: [] },
  ] })
  if (out3.planRevision !== 2) throw new Error('同一节提纲内容变化应推进 planRevision → 2：' + out3.planRevision)
  const createdV = await J('POST', `/projects/${ppid}/plan-versions`, { label: '接口版一', note: '留档' })
  const vid = createdV.version.id
  if (!vid || createdV.version.label !== '接口版一' || createdV.version.sectionCount !== 1 || createdV.planRevision !== 2) throw new Error('创建提纲版本响应不符：' + JSON.stringify(createdV))
  const listedV = await J('GET', `/projects/${ppid}/plan-versions`)
  if (listedV.planRevision !== 2 || !listedV.versions.some(v => v.id === vid && v.legacy === false && v.hasPlanData === true)) throw new Error('提纲版本列表缺少刚保存的版本：' + JSON.stringify(listedV))
  const snapV = await J('GET', `/projects/${ppid}/plan-versions/${vid}`)
  if (!snapV.version.entries.pvc1 || snapV.version.entries.pvc1.plan !== '提纲 v2' || snapV.version.entries.pvc1.draft !== undefined) throw new Error('提纲版本快照应只含提纲（planDoc/plan 等），不含正文：' + JSON.stringify(snapV.version.entries))
  const metaV = await J('PATCH', `/projects/${ppid}/plan-versions/${vid}`, { label: '接口版一（改名）', note: '备注更新' })
  if (metaV.version.label !== '接口版一（改名）' || metaV.version.note !== '备注更新') throw new Error('提纲版本改名失败：' + JSON.stringify(metaV.version))
  // 再改一次当前提纲，然后尝试用过期 planRevision 恢复 → 409
  await J('PUT', `/projects/${ppid}/outline`, { chapters: [
    { id: 'pvc1', title: '第一节改名', draft: '正文改过了', plan: '提纲 v3', planDoc: doc('提纲 v3'), noteIds: ['n1'], children: [] },
    { id: 'pvc2', title: '第二节', draft: '正文不动二', children: [] },
    { id: 'pvc3', title: '新增节', draft: '', children: [] },
  ] })
  const conflictRes = await fetch(`${base}/projects/${ppid}/plan-versions/${vid}/restore`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expectedPlanRevision: 2 }) })
  const conflictBody = await conflictRes.json()
  if (conflictRes.status !== 409 || conflictBody.code !== 'PLAN_RESTORE_CONFLICT') throw new Error('过期 planRevision 恢复应 409 PLAN_RESTORE_CONFLICT：' + conflictRes.status + ' ' + JSON.stringify(conflictBody))
  const restoredP = await J('POST', `/projects/${ppid}/plan-versions/${vid}/restore`, { expectedPlanRevision: 3 })
  const rc1 = restoredP.chapters.find(x => x.id === 'pvc1')
  if (restoredP.restoredCount !== 1 || rc1.plan !== '提纲 v2' || rc1.draft !== '正文改过了' || rc1.title !== '第一节改名') throw new Error('提纲恢复应只改提纲、不动正文与标题：' + JSON.stringify({ n: restoredP.restoredCount, plan: rc1.plan, draft: rc1.draft, title: rc1.title }))
  if (restoredP.planRevision !== 4 || !restoredP.planVersions.some(v => v.reason === 'before-restore')) throw new Error('恢复后应推进 planRevision 并留下恢复前自动版本：' + JSON.stringify({ pr: restoredP.planRevision, hasAuto: restoredP.planVersions.some(v => v.reason === 'before-restore') }))
  const outAfter = await J('GET', `/projects/${ppid}/outline`)
  if (outAfter.planRevision !== 4) throw new Error('GET outline 应返回最新 planRevision：' + outAfter.planRevision)
  console.log('plan versions api ok')
}
const richDocToPlainTextOf = d => { let s = ''; const walk = n => { if (!n || typeof n !== 'object') return; if (n.type === 'text') { s += String(n.text || ''); return } if (Array.isArray(n.content)) n.content.forEach(walk) }; walk(d); return s }

/* ── ② AI 提纲接口：段落改写生成/采用/过期，空白节按笔记起草生成/采用 ── */
{
  const pai = (await J('POST', '/projects', { name: 'AI 提纲接口测试', zotero: { mode: 'none' } })).project
  const paid = pai.id
  const noteId = (await J('POST', `/projects/${paid}/notes`, { title: '合译笔记', content: '这一段讲合译框架与语料库方法。' })).note.id
  await J('PUT', `/projects/${paid}/outline`, { chapters: [
    { id: 'paic1', title: '第一节', draft: '正文不动', planDoc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '原段落文字' }] }] }, plan: '原段落文字', children: [] },
    { id: 'paic2', title: '第二节', draft: '', noteIds: [noteId], children: [] },
  ] })
  const gen = await J('POST', `/projects/${paid}/chapters/paic1/plan-ai/rewrite`, { provider: 'mock', model: 'mock-fast', blockIndex: 0, action: 'logic', requirement: '' })
  if (gen.suggestionTemplate !== '改写：原段落文字' || gen.planRevision !== 1 || !gen.targetHash) throw new Error('改写生成结果不符：' + JSON.stringify(gen))
  if (!lastLlmPrompt.includes('【原文】\n原段落文字') || !lastLlmSystem.includes('⟦1⟧')) throw new Error('改写提示词应包含原文与占位说明：' + lastLlmPrompt.slice(0, 200))
  const applied = await J('POST', `/projects/${paid}/chapters/paic1/plan-ai/rewrite/apply`, { blockIndex: 0, targetHash: gen.targetHash, suggestion: gen.suggestionTemplate, expectedPlanRevision: 1 })
  const pc1 = applied.chapters.find(x => x.id === 'paic1')
  if (applied.planRevision !== 2 || !applied.beforeVersionId || !applied.version || applied.version.label !== '段落改写·第一节') throw new Error('改写采用应推进 planRevision 并留版本：' + JSON.stringify({ pr: applied.planRevision, v: applied.version && applied.version.label }))
  if (pc1.draft !== '正文不动' || !richDocToPlainTextOf(pc1.planDoc).includes('改写：原段落文字')) throw new Error('改写采用应只改段落文字、不动正文：' + JSON.stringify({ draft: pc1.draft, plan: pc1.plan }))
  const staleRes = await fetch(`${base}/projects/${paid}/chapters/paic1/plan-ai/rewrite/apply`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ blockIndex: 0, targetHash: gen.targetHash, suggestion: gen.suggestionTemplate, expectedPlanRevision: 1 }) })
  const staleBody = await staleRes.json()
  if (staleRes.status !== 409 || staleBody.code !== 'PLAN_AI_STALE') throw new Error('过期改写采用应 409 PLAN_AI_STALE：' + staleRes.status + ' ' + JSON.stringify(staleBody))
  const dg = await J('POST', `/projects/${paid}/chapters/paic2/plan-ai/draft`, { provider: 'mock', model: 'mock-fast' })
  if (!dg.text.includes('起草要点一') || dg.notesCount !== 1 || dg.planRevision !== 2) throw new Error('按笔记起草生成不符：' + JSON.stringify(dg))
  if (!lastLlmPrompt.includes('合译笔记') || !lastLlmPrompt.includes('合译框架')) throw new Error('按笔记起草提示词应只带已挂笔记：' + lastLlmPrompt.slice(0, 200))
  const da = await J('POST', `/projects/${paid}/chapters/paic2/plan-ai/draft/apply`, { text: dg.text, expectedPlanRevision: 2 })
  const pc2 = da.chapters.find(x => x.id === 'paic2')
  if (da.planRevision !== 3 || !da.version || da.version.label !== '按笔记起草·第二节' || !pc2.plan.includes('起草要点二') || !pc2.noteIds.includes(noteId)) throw new Error('按笔记起草采用应写入规划并保留挂载笔记：' + JSON.stringify({ pr: da.planRevision, label: da.version && da.version.label, noteIds: pc2.noteIds }))
  const againRes = await fetch(`${base}/projects/${paid}/chapters/paic2/plan-ai/draft`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider: 'mock', model: 'mock-fast' }) })
  if (againRes.status !== 400) throw new Error('已有规划的节再次起草应 400：' + againRes.status)
  const og = await J('POST', `/projects/${paid}/chapters/paic1/plan-ai/organize`, { provider: 'mock', model: 'mock-fast', requirement: '按论证顺序重排' })
  if (!og.valid || !og.candidate || og.candidateBlocks.length !== 2 || og.stats.rewritten !== 1 || og.stats.added !== 1 || og.planRevision !== 3 || !og.sourceHash) throw new Error('节内整理生成不符：' + JSON.stringify({ valid: og.valid, n: og.candidate && og.candidate.blocks && og.candidate.blocks.length, stats: og.stats, pr: og.planRevision }))
  if (!lastLlmPrompt.includes('【受保护对象】') || !lastLlmPrompt.includes('按论证顺序重排') || !lastLlmSystem.includes('每个编号在整个 blocks 中必须恰好出现一次')) throw new Error('节内整理提示词应包含范围与占位守恒要求：' + lastLlmPrompt.slice(0, 200))
  const oa = await J('POST', `/projects/${paid}/chapters/paic1/plan-ai/organize/apply`, { candidate: og.candidate, expectedPlanRevision: og.planRevision, sourceHash: og.sourceHash })
  const oc1 = oa.chapters.find(x => x.id === 'paic1')
  if (oa.planRevision !== 4 || !oa.beforeVersionId || !oa.version || oa.version.label !== '节内整理·第一节' || !richDocToPlainTextOf(oc1.planDoc).includes('整理：改写：原段落文字') || !richDocToPlainTextOf(oc1.planDoc).includes('新增整理要点') || oc1.draft !== '正文不动') throw new Error('节内整理采用应整份替换并留版本、不动正文：' + JSON.stringify({ pr: oa.planRevision, label: oa.version && oa.version.label, draft: oc1.draft, plan: oc1.plan }))
  const orgStaleRes = await fetch(`${base}/projects/${paid}/chapters/paic1/plan-ai/organize/apply`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ candidate: og.candidate, expectedPlanRevision: og.planRevision, sourceHash: og.sourceHash }) })
  const orgStaleBody = await orgStaleRes.json()
  if (orgStaleRes.status !== 409 || orgStaleBody.code !== 'PLAN_AI_STALE') throw new Error('过期节内整理采用应 409 PLAN_AI_STALE：' + orgStaleRes.status + ' ' + JSON.stringify(orgStaleBody))
  console.log('plan ai api ok')
}
server.close()
console.log('ALL OK')
