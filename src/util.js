import { createHash } from 'node:crypto'
import fs from 'node:fs'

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

export function readHeadText(filePath, maxBytes = 4 * 1024 * 1024) {
  const fd = fs.openSync(filePath, 'r')
  try {
    const size = fs.fstatSync(fd).size
    const len = Math.min(size, maxBytes)
    const buf = Buffer.alloc(len)
    fs.readSync(fd, buf, 0, len, 0)
    let text = buf.toString('utf8').replace(/^\uFEFF/, '')
    if (size > len) text += '\n\n……（内容过长，已截断）'
    return text
  } finally {
    fs.closeSync(fd)
  }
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
export function stripOutlineField(chapters, field, targetId) {
  let changed = false
  const walk = nodes =>
    (nodes || []).map(node => {
      if (!node || typeof node !== 'object') return node
      const next = { ...node }
      if (Array.isArray(next[field]) && next[field].includes(targetId)) {
        next[field] = next[field].filter(x => x !== targetId)
        changed = true
      }
      if (Array.isArray(next.children)) next.children = walk(next.children)
      return next
    })
  return { chapters: walk(chapters), changed }
}

