import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const MAX_STORED_TEXT = 600 * 1000

export const str = (v, fallback = '') => (typeof v === 'string' ? v : fallback)

export function sanitizeRelPath(input) {
  const raw = String(input || '').replace(/\\/g, '/')
  const parts = raw
    .split('/')
    .map(part => part.trim())
    .filter(part => part && part !== '.' && part !== '..')
    .map(part => part.replace(/[\u0000-\u001f]/g, ''))
  return parts.join('/').slice(0, 800)
}

export function baseNameOf(relPath) {
  const parts = String(relPath || '').split('/').filter(Boolean)
  return parts[parts.length - 1] || ''
}

export function clipStoredText(text) {
  const value = String(text || '')
  if (value.length <= MAX_STORED_TEXT) return value
  return `${value.slice(0, MAX_STORED_TEXT)}\n\n……（内容过长，已截断）`
}

export function hashText(text) {
  return createHash('sha1').update(String(text || '')).digest('hex')
}

export function renderNoteMarkdown(note) {
  const title = String(note?.title || '未命名笔记').trim() || '未命名笔记'
  const content = String(note?.content || '')
  return `# ${title}\n\n${content}\n`
}

export function parseNoteMarkdown(markdown, fallbackTitle) {
  const text = String(markdown || '').replace(/^\uFEFF/, '')
  const m = /^#\s+([^\n]+)\n+/.exec(text)
  let title = fallbackTitle || '未命名笔记'
  let content = text
  if (m) {
    title = m[1].trim() || title
    content = text.slice(m[0].length)
  }
  if (content.endsWith('\n')) content = content.slice(0, -1)
  return { title, content }
}

/** Remove stale ids from outline chapter association arrays. */
function stripOutlineField(chapters, field, targetId) {
  let changed = false
  const walk = nodes =>
    (nodes || []).map(node => {
      if (!node || typeof node !== 'object') return node
      const next = { ...node }
      if (Array.isArray(next[field]) && next[field].includes(targetId)) {
        if (field === 'noteIds' && next.noteGaps && typeof next.noteGaps === 'object' && !Array.isArray(next.noteGaps) && Object.prototype.hasOwnProperty.call(next.noteGaps, targetId)) {
          // 被删 / 被移走的笔记前面带有分组文字时，把文字留给后一条笔记（或末尾），不随笔记丢掉。
          const prevIds = Array.isArray(next.noteIds) ? next.noteIds : []
          const at = prevIds.indexOf(targetId)
          const rest = prevIds.filter(x => x !== targetId)
          const after = at >= 0 ? rest.slice(at).find(x => x && x !== targetId) : rest[0]
          const toKey = after || '$'
          const text = next.noteGaps[targetId]
          const gaps = { ...next.noteGaps }
          delete gaps[targetId]
          if (text) {
            const cur = gaps[toKey]
            gaps[toKey] = cur ? (text + '\n' + cur).slice(0, 5000) : text
          }
          next.noteGaps = gaps
        }
        next[field] = next[field].filter(x => x !== targetId)
        changed = true
      }
      const evKind = field === 'noteIds' ? 'note' : field === 'fileIds' ? 'file' : ''
      if (evKind && Array.isArray(next.storyboard)) {
        let sbChanged = false
        const cards = next.storyboard.map(card => {
          if (!card || typeof card !== 'object' || !Array.isArray(card.evidence)) return card
          const kept = card.evidence.filter(e => !(e && e.kind === evKind && e.id === targetId))
          if (kept.length === card.evidence.length) return card
          sbChanged = true
          return { ...card, evidence: kept }
        })
        if (sbChanged) { next.storyboard = cards; changed = true }
      }
      if (Array.isArray(next.children)) next.children = walk(next.children)
      return next
    })
  return { chapters: walk(chapters), changed }
}

/**
 * 删除笔记 / 资料后的公共收尾：从大纲章节关联里剥掉目标 id；有变化时保存大纲并递增 outlineRevision。
 * 不保存项目、不改 updatedAt——由调用方按各自语义处理（笔记还要剪 noteRank / noteOrder）。
 */
export function detachFromOutlineAndSave(store, id, field, targetId) {
  const stripped = stripOutlineField(store.getOutline(id), field, targetId)
  const chapters = stripped.chapters
  const project = store.getProject(id)
  if (stripped.changed) {
    store.saveOutline(id, chapters)
    project.outlineRevision = (project.outlineRevision || 0) + 1
  }
  return { chapters, project, changed: stripped.changed, revision: project.outlineRevision || 0 }
}


/** 列表 / 回收站里的一行笔记摘要：HTML 去标签、解码实体、去掉轻 Markdown 记号，再按长度截断。 */
export function notePreviewText(content, maxLen = 120) {
  let s = String(content || '')
  if (/^\s*</.test(s.trim())) {
    s = s
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<img\b[^>]*>/gi, ' [图片] ')
      .replace(/<\/?(?:p|div|section|article|h[1-6]|li|ul|ol|blockquote|pre|tr|td|th|table|figure|figcaption|dl|dt|dd|header|footer|main|aside)\b[^>]*>/gi, ' ')
      .replace(/<[^>]+>/g, '')
  }
  s = decodeEntities(s)
    .replace(/^[ \t]*(#{1,6}|>+|[-*+]|\d+[.)])[ \t]+/gm, '')
    .replace(/\[([^\]\n]+)\]\((?:https?:\/\/|mailto:)[^)\s]+\)/g, '$1')
    .replace(/[*_`~]{1,3}/g, '')
    .replace(/\s+/g, ' ').trim()
  return s.length > maxLen ? s.slice(0, maxLen) : s
}

export function sanitizeAiText(v, max) {
  return String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, max)
}

/**
 * 读 JSON 时把 DATA_CORRUPT（损坏文件已隔离为 .corrupt-*）交给调用方按 fallback 处理；
 * 其它错误（权限、目录等）照常抛出。返回 { value, corrupt }。
 */
export function readJsonAllowCorrupt(read, fallback = null) {
  try {
    return { value: read(), corrupt: false }
  } catch (error) {
    if (error && error.code === 'DATA_CORRUPT') return { value: fallback, corrupt: true }
    throw error
  }
}

export function decodeEntities(text) {
  return String(text)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&#(\d+);/g, (m, d) => {
      const n = Number(d)
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
    })
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => {
      const n = parseInt(h, 16)
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
    })
    .replace(/&amp;/gi, '&')
}

export function dirSize(target) {
  let total = 0
  let entries
  try { entries = fs.readdirSync(target, { withFileTypes: true }) } catch { return 0 }
  for (const entry of entries) {
    const full = path.join(target, entry.name)
    if (entry.isDirectory()) total += dirSize(full)
    else if (entry.isFile()) {
      try { total += fs.statSync(full).size } catch { /* ignore */ }
    }
  }
  return total
}
