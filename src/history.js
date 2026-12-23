import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { createHash, randomBytes } from 'node:crypto'
import { HttpError } from './http.js'
import { config } from './config.js'

/**
 * 本地自动修订历史（P2）：
 *  - 笔记 / 章节正文 / 章节注释实际改变前，保存「改变前」的实体快照；
 *  - 节流 5 分钟 + 哈希去重（同一时间窗只保留进入窗口的第一版旧内容），恢复前强制留档；
 *  - gzip 压缩存于项目 .history/<notes|chapters>/<targetId>/<entryId>.json.gz；
 *  - 保留：笔记每条最近 20 份、章节每章最近 30 份且均不超过 30 天；项目 .history 总量硬上限 50MB，
 *    超出时先裁 7 天前的旧修订，仍超出再裁最旧，裁剪记录写入 .history/trim-log.json；
 *  - 与版本提交无关：不进 versions.json、不冻结参考文献、不参与导出、不参与备份包打包（避免备份与历史互相放大）；
 *    清空回收站不会清理 .history。
 */

const HISTORY_MAX_BYTES = config.historyMaxBytes
export const HISTORY_MAX_AGE_MS = 30 * 86400000
export const HISTORY_THROTTLE_MS = 5 * 60 * 1000
const NOTE_KEEP = 20
const CHAPTER_KEEP = 30
const TRIM_OLD_DAYS_MS = 7 * 86400000
const SAFE_ID = /^[\w-]+$/

const nowIso = () => new Date().toISOString()

function safeSeg(id) {
  const s = String(id ?? '')
  return SAFE_ID.test(s) ? s : `h_${createHash('sha256').update(s).digest('hex').slice(0, 24)}`
}

function entryStamp(date = new Date()) {
  const p = (n, w = 2) => String(n).padStart(w, '0')
  return `${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}T${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}${p(date.getUTCMilliseconds(), 3)}Z`
}

function writeFileAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${randomBytes(2).toString('hex')}`
  fs.writeFileSync(tmp, data)
  fs.renameSync(tmp, file)
}

function writeJsonDirect(file, value) {
  writeFileAtomic(file, JSON.stringify(value, null, 2))
}

function readJsonDirect(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}

function stableHash(obj) {
  return createHash('sha256').update(JSON.stringify(obj)).digest('hex')
}

function normalizeNoteState(note) {
  return {
    title: typeof note.title === 'string' ? note.title : '',
    content: typeof note.content === 'string' ? note.content : '',
    doc: note.doc && typeof note.doc === 'object' ? note.doc : null,
    tags: Array.isArray(note.tags) ? note.tags.filter(t => typeof t === 'string') : [],
  }
}

function normalizeChapterState(state) {
  return {
    draft: typeof state.draft === 'string' ? state.draft : '',
    doc: state.doc && typeof state.doc === 'object' ? state.doc : null,
    comments: Array.isArray(state.comments) ? state.comments : [],
  }
}

function safeEntryId(id) {
  return /^[A-Za-z0-9_-]+$/.test(String(id || ''))
}

export function createHistoryService(store) {
  const projectHistoryDir = pid => path.join(store.dirOf(pid), '.history')
  const targetDir = (pid, kind, targetId) => path.join(projectHistoryDir(pid), kind === 'note' ? 'notes' : 'chapters', safeSeg(targetId))

  function trimLogFile(pid) { return path.join(projectHistoryDir(pid), 'trim-log.json') }
  function readTrimLog(pid) {
    const raw = readJsonDirect(trimLogFile(pid), [])
    return Array.isArray(raw) ? raw : []
  }
  function appendTrimLog(pid, entry) {
    const list = readTrimLog(pid)
    list.push({ at: nowIso(), ...entry })
    try { writeJsonDirect(trimLogFile(pid), list.slice(-50)) } catch { /* 裁剪日志失败不影响主流程 */ }
  }

  /** 读取目录里的条目文件（按 mtime 从新到旧；只读 1 字节头与 stat，不在这里解压）。 */
  function listFiles(pid, kind, targetId) {
    const dir = targetDir(pid, kind, targetId)
    let names = []
    try { names = fs.readdirSync(dir).filter(n => n.endsWith('.json.gz') && !n.includes('.tmp-')) } catch { return [] }
    return names.map(name => {
      const full = path.join(dir, name)
      try {
        const st = fs.statSync(full)
        return { entryId: name.replace(/\.json\.gz$/, ''), file: full, bytes: st.size, mtimeMs: st.mtimeMs }
      } catch { return null }
    }).filter(Boolean).sort((a, b) => b.entryId.localeCompare(a.entryId))
  }

  function decodeFile(file) {
    try {
      const gz = fs.readFileSync(file)
      const json = zlib.gunzipSync(gz).toString('utf8')
      const payload = JSON.parse(json)
      return payload && typeof payload === 'object' ? payload : null
    } catch { return null }
  }

  function latestEntry(pid, kind, targetId) {
    for (const item of listFiles(pid, kind, targetId)) {
      const payload = decodeFile(item.file)
      if (payload) return { item, payload }
    }
    return null
  }

  function storeSnapshot(pid, kind, targetId, payload, { reason = 'auto', force = false } = {}) {
    const targetKey = safeSeg(targetId)
    const maxCount = kind === 'note' ? NOTE_KEEP : CHAPTER_KEEP
    const hash = stableHash(payload.data)
    const latest = latestEntry(pid, kind, targetId)
    const savedAtMs = Date.parse(payload.savedAt || '') || Date.now()
    if (latest && latest.payload && latest.payload.hash === hash) return { skipped: true, reason: 'same-hash' }
    if (!force && latest && latest.payload && savedAtMs - (Date.parse(latest.payload.savedAt || '') || 0) < HISTORY_THROTTLE_MS) {
      return { skipped: true, reason: 'throttled' }
    }
    const dir = targetDir(pid, kind, targetId)
    let entryId = `${entryStamp(new Date(savedAtMs))}-${hash.slice(0, 8)}`
    if (fs.existsSync(path.join(dir, `${entryId}.json.gz`))) entryId = `${entryId}-${randomBytes(2).toString('hex')}`
    const body = {
      format: 'wd-history',
      version: 1,
      entryId,
      projectId: pid,
      kind,
      targetId: String(targetId),
      savedAt: payload.savedAt || nowIso(),
      reason,
      hash,
      ...payload.meta,
      data: payload.data,
    }
    const gz = zlib.gzipSync(Buffer.from(JSON.stringify(body), 'utf8'), { level: 6 })
    writeFileAtomic(path.join(dir, `${entryId}.json.gz`), gz)
    pruneTarget(pid, kind, targetId, maxCount)
    pruneProject(pid)
    return { skipped: false, entryId, savedAt: body.savedAt, hash, bytes: gz.length, targetKey }
  }

  function pruneTarget(pid, kind, targetId, maxCount) {
    const files = listFiles(pid, kind, targetId)
    const now = Date.now()
    let removed = 0
    let bytes = 0
    const remove = f => {
      try { bytes += f.bytes; fs.unlinkSync(f.file); removed++ } catch { /* ignore */ }
    }
    // 1) 超过 30 天的全清
    for (const f of files) {
      const savedAt = (() => { const p = decodeFile(f.file); return p && Date.parse(p.savedAt) || f.mtimeMs })()
      if (now - savedAt > HISTORY_MAX_AGE_MS) remove(f)
    }
    // 2) 数量上限：按 entryId 从旧到新删
    let remain = listFiles(pid, kind, targetId)
    if (remain.length > maxCount) {
      for (const f of remain.slice(maxCount).reverse()) remove(f)
    }
    if (removed) appendTrimLog(pid, { kind: 'target-limit', target: `${kind}:${targetId}`, removed, bytes })
    return { removed, bytes }
  }

  /** 全项目 .history 硬上限 50MB：先裁 7 天以前的旧修订，仍超出再裁最旧。 */
  function pruneProject(pid) {
    const root = projectHistoryDir(pid)
    const collect = () => {
      const out = []
      const walk = dir => {
        let entries = []
        try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
        for (const e of entries) {
          if (e.name === 'trim-log.json' || e.name.includes('.tmp-')) continue
          const full = path.join(dir, e.name)
          if (e.isDirectory()) walk(full)
          else if (e.isFile() && e.name.endsWith('.json.gz')) {
            try { const st = fs.statSync(full); out.push({ file: full, bytes: st.size, mtimeMs: st.mtimeMs }) } catch { /* ignore */ }
          }
        }
      }
      walk(root)
      return out
    }
    let files = collect()
    let total = files.reduce((n, f) => n + f.bytes, 0)
    if (total <= HISTORY_MAX_BYTES) return { removed: 0, bytes: 0, total }
    const now = Date.now()
    let removed = 0
    let freed = 0
    const drop = f => {
      try { fs.unlinkSync(f.file); freed += f.bytes; total -= f.bytes; removed++ } catch { /* ignore */ }
    }
    const oldestFirst = files.sort((a, b) => a.mtimeMs - b.mtimeMs)
    for (const f of oldestFirst) {
      if (total <= HISTORY_MAX_BYTES) break
      if (now - f.mtimeMs > TRIM_OLD_DAYS_MS) drop(f)
    }
    if (total > HISTORY_MAX_BYTES) {
      files = collect().sort((a, b) => a.mtimeMs - b.mtimeMs)
      for (const f of files) {
        if (total <= HISTORY_MAX_BYTES) break
        drop(f)
      }
    }
    if (removed) appendTrimLog(pid, { kind: 'project-cap', removed, bytes: freed, totalBytes: total, maxBytes: HISTORY_MAX_BYTES })
    return { removed, bytes: freed, total }
  }

  function captureNote(pid, note, { reason = 'before-edit', nextState = null, force = false } = {}) {
    if (!note || !note.id) return { skipped: true, reason: 'no-note' }
    const current = normalizeNoteState(note)
    if (nextState) {
      const next = normalizeNoteState(nextState)
      if (stableHash(current) === stableHash(next)) return { skipped: true, reason: 'unchanged' }
    }
    return storeSnapshot(pid, 'note', note.id, {
      savedAt: nowIso(),
      reason,
      data: current,
      meta: { title: note.title || '未命名笔记', preview: String(note.content || '').slice(0, 160) },
    }, { reason, force })
  }

  function captureChapter(pid, cid, { reason = 'before-edit', nextState = null, force = false } = {}) {
    const state = store.getChapterState(pid, cid)
    if (!state) return { skipped: true, reason: 'no-chapter' }
    const current = normalizeChapterState({
      draft: state.draft,
      doc: store.readChapterDoc(pid, cid),
      comments: state.node && Array.isArray(state.node.comments) ? state.node.comments : [],
    })
    if (nextState) {
      const next = normalizeChapterState(nextState)
      if (stableHash(current) === stableHash(next)) return { skipped: true, reason: 'unchanged' }
    }
    const title = (state.node && state.node.title) || '未命名章节'
    return storeSnapshot(pid, 'chapter', cid, {
      savedAt: nowIso(),
      reason,
      data: current,
      meta: { title, preview: String(current.draft || '').slice(0, 160), wordCount: current.draft ? current.draft.replace(/\s+/g, '').length : 0 },
    }, { reason, force })
  }

  function listEntries(pid, kind, targetId) {
    const files = listFiles(pid, kind, targetId)
    const entries = []
    for (const item of files) {
      const p = decodeFile(item.file)
      if (!p) continue
      entries.push({
        entryId: item.entryId,
        savedAt: p.savedAt,
        reason: p.reason || 'auto',
        bytes: item.bytes,
        hash: p.hash,
        title: p.title || '',
        preview: p.preview || '',
        wordCount: p.wordCount != null ? p.wordCount : null,
        hasDoc: !!(p.data && p.data.doc),
        commentCount: p.data && Array.isArray(p.data.comments) ? p.data.comments.length : 0,
      })
    }
    return entries.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)))
  }

  function readEntry(pid, kind, targetId, entryId) {
    if (!safeEntryId(entryId)) throw new HttpError(400, '无效的历史版本 ID')
    const dir = targetDir(pid, kind, targetId)
    const file = path.join(dir, `${entryId}.json.gz`)
    if (!fs.existsSync(file)) throw new HttpError(404, '找不到这条修订历史')
    const payload = decodeFile(file)
    if (!payload || !payload.data) throw new HttpError(500, '修订历史文件损坏，无法读取')
    return payload
  }

  function restoreNote(pid, nid, entryId) {
    const notes = store.getNotes(pid)
    const note = notes.find(n => n.id === nid)
    if (!note) throw new HttpError(404, '笔记不存在')
    const entry = readEntry(pid, 'note', nid, entryId)
    const currentState = normalizeNoteState(note)
    if (stableHash(currentState) !== entry.hash) {
      captureNote(pid, note, { reason: 'before-restore', force: true })
    }
    const data = normalizeNoteState(entry.data || {})
    note.title = data.title || '未命名笔记'
    note.content = data.content
    if (data.doc) { note.doc = data.doc; note.docVersion = note.docVersion || 1 } else { delete note.doc; delete note.docVersion }
    note.tags = data.tags
    const isZotero = note.source && (note.source.kind === 'zotero-annotation' || note.source.kind === 'zotero-note')
    if (isZotero) { note.edited = true; note.editedAt = nowIso() }
    note.updatedAt = nowIso()
    store.saveNotes(pid, notes)
    store.touchProject(pid)
    return { note, restoredFrom: { entryId, savedAt: entry.savedAt }, previousSaved: stableHash(currentState) !== entry.hash }
  }

  function restoreChapter(pid, cid, entryId) {
    const state = store.getChapterState(pid, cid)
    if (!state) throw new HttpError(404, '章节不存在')
    const entry = readEntry(pid, 'chapter', cid, entryId)
    const current = normalizeChapterState({
      draft: state.draft,
      doc: store.readChapterDoc(pid, cid),
      comments: state.node && Array.isArray(state.node.comments) ? state.node.comments : [],
    })
    const same = stableHash(current) === entry.hash
    if (!same) captureChapter(pid, cid, { reason: 'before-restore', force: true })
    const data = normalizeChapterState(entry.data || {})
    if (data.doc) store.saveChapterContent(pid, cid, { doc: data.doc })
    else store.saveChapterContent(pid, cid, { draft: data.draft || '' })
    store.saveChapterComments(pid, cid, data.comments || [])
    store.touchProject(pid)
    const next = store.getChapterState(pid, cid)
    return {
      chapterId: cid,
      draft: next ? next.draft : data.draft || '',
      comments: data.comments || [],
      restoredFrom: { entryId, savedAt: entry.savedAt },
      previousSaved: !same,
    }
  }

  function stats(pid) {
    const root = projectHistoryDir(pid)
    let bytes = 0
    let count = 0
    const walk = dir => {
      let entries = []
      try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
      for (const e of entries) {
        if (e.name === 'trim-log.json' || e.name.includes('.tmp-')) continue
        const full = path.join(dir, e.name)
        if (e.isDirectory()) walk(full)
        else if (e.isFile() && e.name.endsWith('.json.gz')) {
          count++
          try { bytes += fs.statSync(full).size } catch { /* ignore */ }
        }
      }
    }
    walk(root)
    return { bytes, count, maxBytes: HISTORY_MAX_BYTES, trims: readTrimLog(pid).slice(-5).reverse() }
  }

  return {
    captureNote, captureChapter, listNoteEntries: (pid, nid) => listEntries(pid, 'note', nid),
    listChapterEntries: (pid, cid) => listEntries(pid, 'chapter', cid),
    readNoteEntry: (pid, nid, entryId) => readEntry(pid, 'note', nid, entryId),
    readChapterEntry: (pid, cid, entryId) => readEntry(pid, 'chapter', cid, entryId),
    restoreNote, restoreChapter, stats, pruneProject,
  }
}