import fs from 'node:fs'
import path from 'node:path'

const nowIso = () => new Date().toISOString()

/** 笔记、文献与本地覆盖、Zotero 同步备份 / 日志（notes.json / refs.json / ref-overrides.json / .sync-backups / sync-log.json）。 */
export function createNotesStore({ fileOf, readJson, writeJson }) {
  /**
   * 旧笔记的整理状态（processedAt）一次性推导（2026-12-20 笔记页重构）：
   * 有用户标题 / 有标签 / 有 AI 摘要 / 已挂章节的旧笔记视为「已整理」，其余落「收件箱」。
   * 推导后立刻写回，后续缺省字段不再被重新判定；新建笔记一律显式写 processedAt（null = 收件箱）。
   */
  function deriveLegacyProcessedAt(note, linked) {
    if (!note || typeof note !== 'object') return null
    const stamp = note.updatedAt || note.createdAt || nowIso()
    if (linked) return stamp
    if (Array.isArray(note.tags) && note.tags.filter(Boolean).length) return stamp
    if (note.aiSummary) return stamp
    if (note.titleEdited === true) return stamp
    const title = String(note.title || '').trim()
    if (!title || title === '未命名笔记') return null
    const src = note.source || {}
    const kind = src.kind || note.kind || ''
    if (!src.kind && !src.itemKey && !src.fileName) return stamp   // 手工创建的本地笔记：标题就是用户起的
    if (kind === 'zotero-annotation' || kind === 'zotero-note') {
      return /(?: · p\.[^ ]+)? · (?:合并批注（\d+ 条）|批注|笔记)$/.test(title) ? null : stamp
    }
    const base = String(src.fileName || '').replace(/\.[^.]+$/, '').trim()
    if (kind === 'file-block') return base && title.startsWith(base + ' · ') ? null : stamp
    if (kind === 'image-note' || src.kind === 'image-file') return base && title !== base && title !== String(src.fileName || '') ? stamp : null
    if (src.kind === 'local-file') return base && title !== base && title !== String(src.fileName || '') ? stamp : null
    return stamp
  }

  const getNotes = id => {
    const notes = readJson(fileOf(id, 'notes.json'), [])
    if (Array.isArray(notes) && notes.some(n => n && typeof n === 'object' && !Object.prototype.hasOwnProperty.call(n, 'processedAt'))) {
      let linked = new Set()
      try {
        const outline = readJson(fileOf(id, 'outline.json'), [])
        const walk = nodes => {
          for (const n of Array.isArray(nodes) ? nodes : []) {
            if (!n || typeof n !== 'object') continue
            for (const nid of (Array.isArray(n.noteIds) ? n.noteIds : [])) linked.add(nid)
            walk(n.children)
          }
        }
        walk(outline)
      } catch { linked = new Set() }
      let changed = false
      for (const n of notes) {
        if (!n || typeof n !== 'object' || Object.prototype.hasOwnProperty.call(n, 'processedAt')) continue
        n.processedAt = deriveLegacyProcessedAt(n, linked.has(n.id))
        changed = true
      }
      if (changed) { try { writeJson(fileOf(id, 'notes.json'), notes) } catch { /* 下次读取再试 */ } }
    }
    return notes
  }
  const saveNotes = (id, notes) => writeJson(fileOf(id, 'notes.json'), notes)

  const getRefs = id => readJson(fileOf(id, 'refs.json'), [])
  const saveRefs = (id, refs) => writeJson(fileOf(id, 'refs.json'), refs)
  /* P2 本地元数据覆盖：refs.json 始终是 Zotero 的原始投影；ref-overrides.json 存项目级的本地修正，读「有效文献」时叠加 */
  const getRefOverrides = id => readJson(fileOf(id, 'ref-overrides.json'), {})
  const saveRefOverrides = (id, overrides) => writeJson(fileOf(id, 'ref-overrides.json'), overrides || {})
  /** 有效文献表 = Zotero 投影 + 本地覆盖；每条带 localOverrides（被覆盖字段）与 localOverrideOriginals（Zotero 原值）供 UI 展示与恢复 */
  const getEffectiveRefs = id => {
    const refs = getRefs(id)
    const overrides = getRefOverrides(id) || {}
    return (refs || []).map(r => {
      const ov = r && r.key ? overrides[r.key] : null
      if (!ov || typeof ov !== 'object' || !Object.keys(ov).length) return r
      const originals = {}
      for (const k of Object.keys(ov)) originals[k] = r[k]
      return { ...r, ...ov, localOverrides: { ...ov }, localOverrideOriginals: originals }
    })
  }

  /* ── Zotero 同步保护：同步前备份 + 同步日志（方案 P0） ──
   * 备份写在项目目录 .sync-backups/<kind>-<时间戳>.json（每类保留最近 10 份，不进版本历史）；
   * 日志写在 sync-log.json（最近 50 条），只记动作与计数，用于排查「什么时候同步改了什么」。 */
  const syncBackupsDir = id => fileOf(id, '.sync-backups')
  function backupSync(id, kind, payload) {
    const dir = syncBackupsDir(id)
    try {
      fs.mkdirSync(dir, { recursive: true })
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      fs.writeFileSync(path.join(dir, `${kind}-${stamp}.json`), JSON.stringify(payload ?? null), 'utf8')
      const files = fs.readdirSync(dir).filter(f => f.startsWith(`${kind}-`) && f.endsWith('.json')).sort()
      for (const old of files.slice(0, Math.max(0, files.length - 10))) {
        try { fs.rmSync(path.join(dir, old)) } catch { /* ignore */ }
      }
    } catch { /* 备份失败不阻塞主流程 */ }
  }
  const getSyncLog = id => readJson(fileOf(id, 'sync-log.json'), [])
  function appendSyncLog(id, entry) {
    try {
      const list = getSyncLog(id)
      list.push({ at: new Date().toISOString(), ...entry })
      writeJson(fileOf(id, 'sync-log.json'), list.slice(-50))
    } catch { /* ignore */ }
  }

  /** Preserve a deleted note list before mutation. */
  function backupNotes(id) {
    const src = fileOf(id, 'notes.json')
    if (!fs.existsSync(src)) return null
    const dir = fileOf(id, '.trash/notes')
    fs.mkdirSync(dir, { recursive: true })
    const dest = path.join(dir, `notes-${Date.now()}.json`)
    fs.copyFileSync(src, dest)
    return dest
  }

  return {
    getNotes, saveNotes, backupNotes,
    getRefs, saveRefs, getRefOverrides, saveRefOverrides, getEffectiveRefs,
    backupSync, getSyncLog, appendSyncLog,
  }
}
