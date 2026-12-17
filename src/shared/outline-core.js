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
