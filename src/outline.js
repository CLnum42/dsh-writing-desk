import { genId } from './store.js'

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

export function makeChapter(partial = {}) {
  return {
    id: typeof partial.id === 'string' && partial.id ? partial.id : genId('c'),
    title: typeof partial.title === 'string' ? partial.title : '未命名章节',
    requirement: typeof partial.requirement === 'string' ? partial.requirement : '',
    targetWords: Number.isFinite(Number(partial.targetWords)) ? Math.max(0, Math.round(Number(partial.targetWords))) : 0,
    draft: typeof partial.draft === 'string' ? partial.draft : '',
    noteIds: Array.isArray(partial.noteIds) ? partial.noteIds.filter(x => typeof x === 'string') : [],
    fileIds: Array.isArray(partial.fileIds) ? partial.fileIds.filter(x => typeof x === 'string') : [],
    refKeys: Array.isArray(partial.refKeys) ? partial.refKeys.filter(x => typeof x === 'string') : [],
    // 定稿标记：只在为 true 时写出，避免给旧数据平白增加字段
    ...(partial.done === true ? { done: true } : {}),
    children: Array.isArray(partial.children) ? partial.children.map(makeChapter) : [],
  }
}

export function normalizeOutline(input) {
  if (!Array.isArray(input)) return []
  const seen = new Set()
  const walk = nodes =>
    nodes
      .filter(n => n && typeof n === 'object')
      .map(n => {
        const node = makeChapter(n)
        if (seen.has(node.id)) node.id = genId('c')
        seen.add(node.id)
        return node
      })
  return walk(input)
}

export function cloneOutline(outline) {
  return JSON.parse(JSON.stringify(Array.isArray(outline) ? outline : []))
}

/**
 * 导出范围：取选中的章节（连同其子章节），保持大纲原有顺序；范围根节点重新从第 0 层起算。
 * 只选中子章节时，把它（连同它自己的子树）提升为导出范围的顶层，否则「导出当前章节 / 所选章节」
 * 对任何子章节都会得到空范围。
 * ids 不是非空数组（或一个有效 id 都没有）时返回 null，表示「整书」。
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

export function totalWords(outline) {
  return flattenOutline(outline).reduce((sum, { node }) => sum + countWords(node.draft), 0)
}

export function totalTarget(outline) {
  return flattenOutline(outline).reduce((sum, { node }) => sum + (Number(node.targetWords) || 0), 0)
}

/** Parse `#`-style Markdown headings into a chapter tree (fenced code is ignored). */
export function parseMarkdownHeadings(markdown) {
  const text = String(markdown || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const lines = text.split('\n')
  const root = []
  const stack = [] // { level, node }
  let fence = false
  for (const raw of lines) {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence
      continue
    }
    if (fence) continue
    const m = raw.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
    if (!m) continue
    const level = m[1].length
    const title = m[2].trim()
    if (!title) continue
    const node = makeChapter({ title })
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop()
    if (stack.length === 0) root.push(node)
    else stack[stack.length - 1].node.children.push(node)
    stack.push({ level, node })
  }
  return root
}

/** Merge structure: keeps existing drafts of matched chapters (by title path) when `append` is false. */
export function outlineForImport(parsed, { mode = 'replace', existing = [] } = {}) {
  if (mode !== 'append') return parsed
  return [...existing.map(n => ({ ...n, children: [...n.children] })), ...parsed]
}