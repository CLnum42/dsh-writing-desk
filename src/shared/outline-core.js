// 服务端与客户端共用的章节树纯函数（无依赖、无副作用）。
//   · 服务端：src/outline.js 从这里 import 并再导出，调用方不变。
//   · 客户端：scripts/build-client.mjs 把本文件去掉 export 后拼进 client.js 的同一个闭包，
//     所以这里的函数名在客户端就是闭包内的普通函数（countWords / flattenOutline / findChapter）。
// 约束：不要 import 任何模块，不要使用 DOM / Node API，不要读写全局状态。
// 改这里等于同时改服务端和客户端——这正是建这个目录的目的：同一语义只保留一份实现。

/**
 * Count CJK characters + Latin/number word tokens, ignoring markdown noise and citation markers.
 * 单遍扫描：50 万字从 ~90ms 降到个位数毫秒，输入 / 全书统计不再每键卡顿。
 * 语义与旧版 /[[cite:[^\]]*\]\]/g、/```[\s\S]*?```/g、/#>*_`~/g 一致。
 */
export function countWords(text) {
  if (!text) return 0
  const s = String(text)
  const n = s.length
  let cjk = 0
  let latin = 0
  let inLatin = false
  let i = 0
  while (i < n) {
    const c = s.charCodeAt(i)
    // 引用标记 [[cite:...]] 整体跳过（按分隔符处理）
    if (c === 91 && s.startsWith('[[cite:', i)) {
      const close = s.indexOf(']', i + 7)
      if (close >= 0 && s.charCodeAt(close + 1) === 93) { inLatin = false; i = close + 2; continue }
    }
    // 注释标记 [^1] 整体跳过（不计入字数）
    if (c === 91 && s.charCodeAt(i + 1) === 94) {
      let j = i + 2
      while (j < n && s.charCodeAt(j) >= 48 && s.charCodeAt(j) <= 57) j++
      if (j > i + 2 && s.charCodeAt(j) === 93) { inLatin = false; i = j + 1; continue }
    }
    // 成对代码围栏 ```...``` 跳过；未闭合时按普通反引号（分隔符）处理，与旧正则一致
    if (c === 96 && s.startsWith('```', i)) {
      const close = s.indexOf('```', i + 3)
      if (close >= 0) { inLatin = false; i = close + 3; continue }
      inLatin = false; i += 1; continue
    }
    // CJK 汉字（含扩展 A / 兼容区）
    if ((c >= 0x3400 && c <= 0x9fff) || (c >= 0xf900 && c <= 0xfaff)) {
      cjk++; inLatin = false; i++; continue
    }
    // ASCII 字母 / 数字：拉丁词 token
    if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) {
      if (!inLatin) { latin++; inLatin = true }
      i++; continue
    }
    // 词内连接符：' ’ -（后面必须紧跟字母数字）
    if (inLatin && (c === 39 || c === 8217 || c === 45)) {
      const nx = i + 1 < n ? s.charCodeAt(i + 1) : 0
      if ((nx >= 48 && nx <= 57) || (nx >= 65 && nx <= 90) || (nx >= 97 && nx <= 122)) { i++; continue }
    }
    inLatin = false
    i++
  }
  return cjk + latin
}

/** 扫描正文中的注释标记 [^n]，按出现顺序返回位置（n 为 1–4 位数字，章节内唯一）。 */
export function commentMarkerPositions(text) {
  const s = String(text == null ? '' : text)
  const out = []
  const re = /\[\^(\d{1,4})\]/g
  let m
  while ((m = re.exec(s))) {
    out.push({ marker: Number(m[1]), start: m.index, end: m.index + m[0].length, raw: m[0] })
  }
  return out
}

/** 去掉正文里的注释标记（导出格式化 / 统计前的纯文本视图）。 */
export function stripCommentMarkers(text) {
  return String(text == null ? '' : text).replace(/\[\^\d{1,4}\]/g, '')
}

/** 注释内容指纹（提交基线比较用）：只看编号、正文与结构化内容（注释一律导出，不再区分可导出）；没有注释返回空串。 */
export function commentFingerprint(comments) {
  if (!Array.isArray(comments) || !comments.length) return ''
  return draftFingerprint(JSON.stringify(comments.map(c => [Number(c.marker) || 0, String(c.body || ''), c.doc ? JSON.stringify(c.doc) : ''])))
}

/** Depth-first traversal in reading order. */
export function flattenOutline(nodes, depth = 0, path = []) {
  const result = []
  if (!Array.isArray(nodes)) return result
  for (const node of nodes) {
    const here = [...path, node.title]
    result.push({ node, depth, path: here })
    if (node.children?.length) {
      result.push(...flattenOutline(node.children, depth + 1, here))
    }
  }
  return result
}

/**
 * 在章节树里按 id 找节点。返回 { node, parent, siblings, index, depth }：
 * siblings 是节点所在的那一层数组，index 是节点在 siblings 里的下标，depth 是层数（顶层为 0）。
 * （index 必须用本层循环的 i；早先误用了形参默认值 -1，导致
 *   新建同级 / 上移下移 / 拖拽 / 删除都作用在错误的章节上。）
 */
export function findChapter(nodes, id, parent = null, depth = 0) {
  if (!Array.isArray(nodes)) return null
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    if (node.id === id) return { node, parent, siblings: nodes, index: i, depth }
    if (node.children?.length) {
      const hit = findChapter(node.children, id, node, depth + 1)
      if (hit) return hit
    }
  }
  return null
}

/**
 * 章节草稿的轻量指纹（cyrb53，53 位结果转 36 进制字符串）。
 * 服务端与客户端共用：按章保存时，客户端把它上次同步到的草稿指纹当作 baseHash 发给服务端，
 * 服务端比对不一致就返回 409（这一章在别处被改过）。
 * 只用于冲突检测，不用于安全用途；落盘时判断「这一章要不要重写」用的是服务端自己的 sha256。
 */
export function draftFingerprint(text) {
  const s = String(text ?? '')
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/**
 * 审阅报告的过期基线（服务端 assistant-writeback 与客户端助手工作区共用同一公式）：
 *   section_audit   → 本章草稿指纹（客户端可传 hashOf 走带缓存的章节指纹）；
 *   outline_audit   → 大纲结构字段数组的指纹；
 *   manuscript_audit → 各章 id + 草稿的指纹。
 * hashOf 仅在 section_audit 分支生效，缺省用 draftFingerprint(String(draft || ''))。
 */
export function reviewFingerprint(kind, chapters, chapterId = '', hashOf = null) {
  const flat = flattenOutline(chapters)
  if (kind === 'section_audit') {
    const hit = findChapter(chapters, chapterId)
    if (!hit) return ''
    return typeof hashOf === 'function' ? hashOf(hit.node) : draftFingerprint(String(hit.node.draft || ''))
  }
  if (kind === 'outline_audit') {
    return draftFingerprint(JSON.stringify(flat.map(({ node }) => [
      node.id, node.title || '', node.requirement || '', Number(node.targetWords) || 0,
      node.plan || '', Array.isArray(node.noteIds) ? node.noteIds : [], Array.isArray(node.fileIds) ? node.fileIds : [],
    ])))
  }
  if (kind === 'manuscript_audit') {
    return draftFingerprint(JSON.stringify(flat.map(({ node }) => [node.id, node.draft || ''])))
  }
  return ''
}

/**
 * 修改提案的文本锚点（服务端写回校验与客户端提案生成共用，上下文固定取前后 60 字）。
 * 范围无效或原句为空白时返回 null，由调用方决定抛错（服务端 400）还是忽略（客户端）。
 */
export function buildTextAnchorValue(draft, start, end, contextChars = 60) {
  const text = String(draft || '')
  const s = Number(start)
  const e = Number(end)
  if (!Number.isInteger(s) || !Number.isInteger(e) || s < 0 || e <= s || e > text.length) return null
  const quote = text.slice(s, e)
  if (!quote.trim()) return null
  let occurrence = 0
  for (let i = text.indexOf(quote); i >= 0 && i < s; i = text.indexOf(quote, i + 1)) occurrence++
  const ctx = Math.max(0, Number(contextChars) || 0)
  return {
    start: s, end: e, quote, quoteHash: draftFingerprint(quote), occurrence,
    contextBefore: text.slice(Math.max(0, s - ctx), s),
    contextAfter: text.slice(e, e + ctx),
    baseHash: draftFingerprint(text),
  }
}

/* ── 三级大纲语义（《四段工作流改版设计稿》§8.1） ──
   层级上限与编号都是**派生**的：不落盘、不迁移，所以拖拽重排后编号自动重算，
   深度超过上限的旧数据原样保留、照常显示。服务端不强制上限（兼容旧数据），
   由客户端在新建 / 拖拽 / 导入 / AI 建议处强制。 */

/** 大纲层级上限：章 / 节 / 小节。 */
export const OUTLINE_MAX_DEPTH = 3

const LEVEL_NAMES = ['章', '节', '小节']

/** 层级名（depth 从 0 起）：0 章 / 1 节 / 2 小节；超过上限的旧数据按「小节」显示。 */
export function levelName(depth) {
  const d = Number.isFinite(depth) ? Math.max(0, Math.floor(depth)) : 0
  return LEVEL_NAMES[Math.min(d, LEVEL_NAMES.length - 1)]
}

/** 新建章节的默认标题（持久化文档内容标识，固定中文格式，不随界面语言改变）。 */
export function defaultNewChapterTitle(depth) {
  return `新${levelName(depth)}`
}

/** 正文交叉引用标签（文档内容标识，固定中文格式，与 xref 节点既有格式一致）。 */
export function xrefChapterLabel(n) {
  return `第 ${n} 节`
}

export function xrefTableLabel(n) {
  return `表 ${n}`
}

/** 节点的显示标题：空标题按层级给「未命名章 / 节 / 小节」。 */
export function nodeTitle(node, depth = 0) {
  const t = String((node && node.title) || '').trim()
  return t || `未命名${levelName(depth)}`
}

/** 派生编号（不落盘）：按大纲顺序给每个节点 1 / 1.1 / 1.1.1。返回 Map(节点 id → { number, depth })。 */
export function numberingOf(nodes) {
  const out = new Map()
  const walk = (list, prefix, depth) => {
    ;(Array.isArray(list) ? list : []).forEach((n, i) => {
      if (!n || typeof n !== 'object') return
      const number = prefix ? `${prefix}.${i + 1}` : String(i + 1)
      if (typeof n.id === 'string') out.set(n.id, { number, depth })
      if (n.children && n.children.length) walk(n.children, number, depth + 1)
    })
  }
  walk(nodes, '', 0)
  return out
}

/** 节点子树的高度（自身算 1）。 */
export function subtreeHeight(node) {
  const kids = node && Array.isArray(node.children) ? node.children : []
  let height = 1
  for (const k of kids) height = Math.max(height, 1 + subtreeHeight(k))
  return height
}

/**
 * 把超过 maxDepth 的层级拍平到允许的最深一层：超深的节点整体提到父节点之后、与父节点同级，
 * 不丢节点、不改相对顺序。返回 { nodes, flattened }（flattened = 被提上来的节点数）。
 * 输入不会被修改（返回新对象）。
 */
export function clampOutlineDepth(nodes, maxDepth = OUTLINE_MAX_DEPTH) {
  let flattened = 0
  const walk = (list, depth) => {
    const out = []
    for (const n of Array.isArray(list) ? list : []) {
      if (!n || typeof n !== 'object') continue
      const node = { ...n, children: [] }
      out.push(node)
      const kids = Array.isArray(n.children) ? n.children : []
      if (!kids.length) continue
      if (depth + 1 >= maxDepth) {
        const lifted = walk(kids, depth)
        flattened += lifted.length
        out.push(...lifted)
      } else {
        node.children = walk(kids, depth + 1)
      }
    }
    return out
  }
  return { nodes: walk(nodes, 0), flattened }
}

/* ── 材料可见范围（《四段工作流改版设计稿》§8.2） ──
   · 继承（写作时可见）：自身 + 所有祖先（上级章挂的材料、写的写作要求，这一节都看得到）
   · 汇总（生成与统计时）：自身 + 所有后代（章级生成吃得到小节里挂的材料）
   挂接本身不限层级（兼容旧数据），这里只决定「看得见什么」。 */

/** 祖先节点（由近及远：父、祖父…）。找不到返回 []。 */
export function ancestorNodes(nodes, id) {
  let found = null
  const walk = (list, chain) => {
    for (const n of Array.isArray(list) ? list : []) {
      if (!n || typeof n !== 'object') continue
      if (n.id === id) { found = chain; return true }
      if (n.children && n.children.length && walk(n.children, [...chain, n])) return true
    }
    return false
  }
  walk(nodes, [])
  return found ? [...found].reverse() : []
}

/** 祖先节点 id（由近及远）。 */
export function ancestorIds(nodes, id) {
  return ancestorNodes(nodes, id).map(n => n.id)
}

/** 后代节点 id（先序，不含自身）。 */
export function descendantIds(node) {
  const out = []
  const walk = list => {
    for (const n of Array.isArray(list) ? list : []) {
      if (!n || typeof n !== 'object') continue
      out.push(n.id)
      walk(n.children)
    }
  }
  walk(node && node.children)
  return out
}

/**
 * 可见范围里的节点，顺序固定为「自身 → 其余」：
 *   'self' 只有自身；'down' 自身 + 后代（汇总）；'up' 自身 + 祖先（继承）。
 */
export function scopeNodes(nodes, id, mode = 'down') {
  const hit = findChapter(nodes, id)
  if (!hit) return []
  if (mode === 'self') return [hit.node]
  if (mode === 'up') return [hit.node, ...ancestorNodes(nodes, id)]
  const out = [hit.node]
  const walk = list => {
    for (const n of Array.isArray(list) ? list : []) {
      if (!n || typeof n !== 'object') continue
      out.push(n)
      walk(n.children)
    }
  }
  walk(hit.node.children)
  return out
}

function collectScopeIds(nodes, id, mode, key) {
  const out = []
  const seen = new Set()
  for (const n of scopeNodes(nodes, id, mode)) {
    for (const x of Array.isArray(n[key]) ? n[key] : []) {
      if (typeof x !== 'string' || seen.has(x)) continue
      seen.add(x)
      out.push(x)
    }
  }
  return out
}

/** 可见范围里的笔记 id（去重、保序：自身在前）。 */
export function scopeNoteIds(nodes, id, mode = 'down') {
  return collectScopeIds(nodes, id, mode, 'noteIds')
}

/** 可见范围里的资料 id（去重、保序：自身在前）。 */
export function scopeFileIds(nodes, id, mode = 'down') {
  return collectScopeIds(nodes, id, mode, 'fileIds')
}

/**
 * 生效的写作要求：自身写了就用自身的；否则向上继承最近的一条。
 * 返回 { requirement, inheritedFrom }（inheritedFrom = 提供要求的那个祖先节点，没有则 null）。
 */
export function effectiveRequirement(nodes, id) {
  const hit = findChapter(nodes, id)
  if (!hit) return { requirement: '', inheritedFrom: null }
  const own = String(hit.node.requirement || '').trim()
  if (own) return { requirement: own, inheritedFrom: null }
  for (const a of ancestorNodes(nodes, id)) {
    const r = String(a.requirement || '').trim()
    if (r) return { requirement: r, inheritedFrom: a }
  }
  return { requirement: '', inheritedFrom: null }
}

/** 深拷贝整棵大纲（JSON 安全：节点只含可序列化字段）。 */
export function cloneOutline(outline) {
  return JSON.parse(JSON.stringify(Array.isArray(outline) ? outline : []))
}

/**
 * 导出 / 统计范围：取选中的章节（连同其子章节），保持大纲原有顺序；范围根节点重新从第 0 层起算。
 * 只选中子章节时，把它（连同它自己的子树）提升为导出范围的顶层，否则「导出当前章节 / 所选章节」
 * 对任何子章节都会得到空范围。
 * ids 不是非空数组（或一个有效 id 都没有）时返回 null，表示「整书」。
 * 服务端导出接口与客户端预览共用这一份实现（客户端名 scopeChapters 只是转调它）。
 */
export function selectChapters(chapters, ids) {
  if (!Array.isArray(ids) || !ids.length) return null
  const wanted = new Set(ids.filter(x => typeof x === 'string' && x))
  if (!wanted.size) return null
  const walk = nodes =>
    (Array.isArray(nodes) ? nodes : []).flatMap(n => {
      if (!n) return []
      if (wanted.has(n.id)) return [{ ...n, children: cloneOutline(n.children || []) }]
      return walk(n.children)
    })
  return walk(chapters)
}

/** 客户端未显式传标题时的固定中文默认章名（持久化文档数据，不随界面语言变化）。 */
export const DEFAULT_NEW_CHAPTER_FALLBACK_TITLE = '新章节'
/** 大纲冲突覆盖前自动保存对方版本的持久化版本标签（固定中文）。 */
export const OUTLINE_CONFLICT_VERSION_LABEL = '冲突前（其他窗口的版本）'
