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
