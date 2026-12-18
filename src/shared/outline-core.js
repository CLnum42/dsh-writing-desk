// 服务端与客户端共用的章节树纯函数（无依赖、无副作用）。
//   · 服务端：src/outline.js 从这里 import 并再导出，调用方不变。
//   · 客户端：scripts/build-client.mjs 把本文件去掉 export 后拼进 client.js 的同一个闭包，
//     所以这里的函数名在客户端就是闭包内的普通函数（countWords / flattenOutline / findChapter）。
// 约束：不要 import 任何模块，不要使用 DOM / Node API，不要读写全局状态。
// 改这里等于同时改服务端和客户端——这正是建这个目录的目的：同一语义只保留一份实现。

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/g

/** Count CJK characters + Latin/number word tokens, ignoring markdown noise and citation markers. */
export function countWords(text) {
  if (!text) return 0
  const plain = String(text)
    .replace(/\[\[cite:[^\]]*\]\]/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~]/g, ' ')
  const cjk = (plain.match(CJK_RE) || []).length
  const latin = (plain.replace(CJK_RE, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length
  return cjk + latin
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
