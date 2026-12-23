import { execFile } from 'node:child_process'
import { config } from './config.js'
import { HttpError } from './http.js'
import { hashText, renderNoteMarkdown, parseNoteMarkdown } from './util.js'

export function runOpenCommand(target) {
  return new Promise((resolve, reject) => {
    if (config.disableOpen) return resolve()
    let cmd
    let args
    let options = { timeout: 15000 }
    if (process.platform === 'darwin') {
      cmd = 'open'
      args = [target]
    } else if (process.platform === 'win32') {
      // cmd 的 start 会把第一个带引号的参数当成窗口标题，所以先给一个空标题；
      // 目标路径自己加引号并原样交给 cmd（windowsVerbatimArguments），
      // 否则路径里的 & | ( ) ^ 会被 cmd 当成命令分隔符（Node 只给含空格的参数加引号）。
      cmd = 'cmd.exe'
      args = ['/c', 'start', '""', `"${target}"`]
      options = { timeout: 15000, windowsVerbatimArguments: true }
    } else {
      cmd = 'xdg-open'
      args = [target]
    }
    execFile(cmd, args, options, error => {
      if (error) reject(new HttpError(500, `无法调用系统打开：${error.message}`))
      else resolve()
    })
  })
}

export function zoteroRefUrl(ref) {
  return `zotero://select/library/items/${encodeURIComponent(ref.key)}`
}

/**
 * 计算一条 Zotero 来源笔记的打开目标。
 * P1 附件健康：批注笔记记的是导入时的 PDF 附件 key；若文献当前 PDF 附件已换（ref.pdfKey 不同）或已移除，
 * 不再拼旧的 open-pdf 死链，退回条目页并给出提示。
 * 返回 { url, notice }。
 */
export function zoteroNoteTarget(note, ref) {
  const s = note && note.source
  if (!s) return { url: '', notice: '' }
  if (s.kind !== 'zotero-annotation' && s.kind !== 'zotero-note' && s.kind !== 'zotero') return { url: '', notice: '' }
  if (s.kind === 'zotero-annotation' && s.attachmentKey && s.annotationId) {
    const itemUrl = s.itemKey ? `zotero://select/library/items/${encodeURIComponent(s.itemKey)}` : ''
    if (ref && typeof ref.pdfKey === 'string') {
      if (!ref.pdfKey && itemUrl) return { url: itemUrl, notice: 'PDF 附件已移除，已改为打开 Zotero 文献条目；原批注位置可能失效' }
      if (ref.pdfKey && ref.pdfKey !== s.attachmentKey && itemUrl) return { url: itemUrl, notice: 'PDF 附件已更换，已改为打开 Zotero 文献条目；原批注位置可能失效' }
    }
    const q = []
    if (/^\d+$/.test(String(s.page ?? ''))) q.push(`page=${encodeURIComponent(String(s.page))}`)
    q.push(`annotation=${encodeURIComponent(s.annotationId)}`)
    return { url: `zotero://open-pdf/library/items/${encodeURIComponent(s.attachmentKey)}?${q.join('&')}`, notice: '' }
  }
  const key = (s.kind === 'zotero-note' && s.annotationId) || s.itemKey || s.annotationId
  return { url: key ? `zotero://select/library/items/${encodeURIComponent(key)}` : '', notice: '' }
}

export function zoteroNoteUrl(note, ref) {
  return zoteroNoteTarget(note, ref).url
}


/** Prepare a local Markdown note for opening in the default app, syncing external edits back first. */
export function prepareLocalNote(store, projectId, noteId, opts = {}) {
  const note = store.getNotes(projectId).find(n => n.id === noteId)
  if (!note) throw new HttpError(404, '笔记不存在')
  if (!opts.localOnly) {
    const ref = note.source && note.source.itemKey ? (store.getRefs(projectId) || []).find(r => r.key === note.source.itemKey) : null
    const target = zoteroNoteTarget(note, ref)
    if (target.url) return { url: target.url, notice: target.notice }
  }
  const safeId = String(note.id).replace(/[^\w-]/g, '') || noteId
  const rel = `notes/${safeId}.md`
  store.ensureProjectDir(projectId, 'notes')
  const expected = renderNoteMarkdown(note)
  let shouldWrite = true
  let importedNote = null
  if (store.projectFileExists(projectId, rel)) {
    let fileContent = null
    try { fileContent = store.readProjectFileText(projectId, rel) } catch { /* re-write below */ }
    if (fileContent !== null && fileContent !== expected) {
      const lastHash = note.markdownHash || ''
      let externallyEdited = false
      if (lastHash) {
        externallyEdited = hashText(fileContent) !== lastHash
      } else {
        const st = store.projectFileStat(projectId, rel)
        externallyEdited = !!st && st.mtimeMs > Date.parse(note.updatedAt || 0) + 500
      }
      if (externallyEdited) {
        const parsed = parseNoteMarkdown(fileContent, note.title)
        note.title = (parsed.title || note.title || '未命名笔记').trim() || '未命名笔记'
        note.content = parsed.content
        if (note.source && (note.source.kind === 'zotero-annotation' || note.source.kind === 'zotero-note')) note.edited = true
        note.updatedAt = new Date().toISOString()
        note.markdownHash = hashText(renderNoteMarkdown(note))
        const notes = store.getNotes(projectId)
        const idx = notes.findIndex(n => n.id === note.id)
        if (idx >= 0) notes[idx] = note
        store.saveNotes(projectId, notes)
        store.touchProject(projectId)
        store.writeProjectFile(projectId, rel, renderNoteMarkdown(note))
        importedNote = note
        shouldWrite = false
      }
    } else if (fileContent === expected) {
      shouldWrite = false
    }
  }
  if (shouldWrite) {
    store.writeProjectFile(projectId, rel, expected)
    const hash = hashText(expected)
    if (note.markdownHash !== hash) {
      const notes = store.getNotes(projectId)
      const idx = notes.findIndex(n => n.id === note.id)
      if (idx >= 0) {
        notes[idx] = { ...notes[idx], markdownHash: hash }
        store.saveNotes(projectId, notes)
      }
    }
  }
  return { file: store.projectPath(projectId, rel), importedNote }
}
