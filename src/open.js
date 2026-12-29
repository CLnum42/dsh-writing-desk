import { execFile } from 'node:child_process'
import { config } from './config.js'
import { HttpError } from './http.js'
import { hashText, renderNoteMarkdown, parseNoteMarkdown } from './util.js'
import { zoteroLocalBase } from './zotero-local.js'

export function runOpenCommand(target) {
  return new Promise((resolve, reject) => {
    if (config.disableOpen) return resolve()
    let cmd
    let args
    let options = { timeout: 15000 }
    if (process.platform === 'darwin') {
      if (/^zotero:\/\//i.test(target)) {
        // 显式交给 Zotero（bundle id）处理深链；个别机器默认协议关联失效时退回普通 open
        return new Promise((resolve, reject) => {
          execFile('open', ['-b', 'org.zotero.zotero', target], options, err => {
            if (!err) return resolve()
            execFile('open', [target], options, err2 => {
              if (err2) reject(new HttpError(500, `无法调用系统打开：${err2.message}`))
              else resolve()
            })
          })
        })
      }
      cmd = 'open'
      args = [target]
    } else if (process.platform === 'win32') {
      // 不走 cmd /c start：windowsVerbatimArguments 下 target 里的 " 能闭合引号、& | 会被当成命令分隔符。
      // rundll32 直接按 execFile 数组传参，不经过 shell 解析。
      cmd = 'rundll32.exe'
      args = ['url.dll,FileProtocolHandler', target]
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

/**
 * 文献的 Zotero 打开链接（离线 / 同步用本地快照）：有 PDF 附件就直接在 Zotero 阅读器里打开这份 PDF；
 * 没有 PDF 附件（或附件尚未同步到本地记录）时退回文献库条目页。
 */
function zoteroRefUrl(ref) {
  const key = ref && ref.key ? String(ref.key) : ''
  if (!key) return ''
  const pdfKey = ref && typeof ref.pdfKey === 'string' ? ref.pdfKey.trim() : ''
  if (pdfKey) return `zotero://open-pdf/library/items/${encodeURIComponent(pdfKey)}`
  return `zotero://select/library/items/${encodeURIComponent(key)}`
}

function zoteroLibraryPath(item) {
  const lib = item && item.library
  if (lib && lib.type === 'group' && lib.id != null) return `groups/${encodeURIComponent(String(lib.id))}`
  return 'library'
}

async function fetchZoteroLocalJson(path, timeoutMs) {
  try {
    const res = await fetch(`${zoteroLocalBase()}${path}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs || 1200),
    })
    if (!res.ok) return null
    return await res.json()
  } catch { return null }
}

/**
 * 打开文献详情前的「实时定位」：向本机 Zotero API 核对当前条目与附件，
 * 解决本地缓存 pdfKey 过期（附件被替换 / 删除）时 open-pdf 打不开，或退回 select 时指错位置的问题。
 * 本机 API 不可用时退回本地快照的 zoteroRefUrl。返回 { url, notice }。
 */
export async function zoteroRefTarget(ref, opts = {}) {
  const key = ref && ref.key ? String(ref.key) : ''
  if (!key) return { url: '', notice: '' }
  const request = typeof opts.fetchJson === 'function'
    ? opts.fetchJson
    : path => fetchZoteroLocalJson(path, opts.timeoutMs)
  let live = null
  try { live = await request(`/api/users/0/items/${encodeURIComponent(key)}`) } catch { live = null }
  const data = live && live.data
  if (data && data.itemType && !['attachment', 'note', 'annotation'].includes(String(data.itemType))) {
    const libPath = zoteroLibraryPath(live)
    let kids = null
    try { kids = await request(`/api/users/0/items/${encodeURIComponent(key)}/children?limit=50`) } catch { kids = null }
    const atts = (Array.isArray(kids) ? kids : []).map(x => x && x.data).filter(d => d && d.itemType === 'attachment' && !d.deleted)
    const isPdf = d => /pdf/i.test(String(d.contentType || '')) || /\.pdf$/i.test(String(d.filename || d.title || ''))
    const pdfs = atts.filter(isPdf)
    const stored = String((ref && ref.pdfKey) || '').trim()
    let pdfKey = ''
    if (stored && pdfs.some(d => String(d.key) === stored)) pdfKey = stored
    else if (pdfs.length) pdfKey = String(pdfs[0].key || '')
    if (pdfKey) return { url: `zotero://open-pdf/${libPath}/items/${encodeURIComponent(pdfKey)}`, notice: '' }
    return { url: `zotero://select/${libPath}/items/${encodeURIComponent(key)}`, notice: '' }
  }
  return { url: zoteroRefUrl(ref), notice: '' }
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
  if (s.kind === 'zotero-annotations') {
    if (!s.itemKey) return { url: '', notice: '' }
    const targetRef = ref && String(ref.key || '') === String(s.itemKey) ? ref : { key: s.itemKey }
    return { url: zoteroRefUrl(targetRef), notice: '' }
  }
  if (s.kind !== 'zotero-annotation' && s.kind !== 'zotero-note' && s.kind !== 'zotero') return { url: '', notice: '' }
  if (s.kind === 'zotero-annotation') {
    const itemUrl = s.itemKey ? `zotero://select/library/items/${encodeURIComponent(s.itemKey)}` : ''
    if (s.attachmentKey && s.annotationId) {
      // 多附件文献：attachmentKeys 是同步时记录的全附件清单；旧文献只有 pdfKey。两者都覆盖批注所在附件才算健康。
      const hasKeyList = ref && Array.isArray(ref.attachmentKeys)
      const hasPdfKey = ref && typeof ref.pdfKey === 'string'
      if (ref && (hasKeyList || hasPdfKey)) {
        const healthy = hasKeyList ? ref.attachmentKeys.includes(s.attachmentKey) : ref.pdfKey === s.attachmentKey
        if (!healthy && itemUrl) {
          const removed = (hasKeyList && !ref.attachmentKeys.length) || (hasPdfKey && !ref.pdfKey)
          return { url: itemUrl, notice: `${removed ? 'PDF 附件已移除' : 'PDF 附件已更换'}，已改为打开 Zotero 文献条目；原批注位置可能失效` }
        }
      }
      const q = []
      if (/^\d+$/.test(String(s.page ?? ''))) q.push(`page=${encodeURIComponent(String(s.page))}`)
      q.push(`annotation=${encodeURIComponent(s.annotationId)}`)
      return { url: `zotero://open-pdf/library/items/${encodeURIComponent(s.attachmentKey)}?${q.join('&')}`, notice: '' }
    }
    if (itemUrl) return { url: itemUrl, notice: s.annotationId ? '批注缺少 PDF 附件信息，已改为打开 Zotero 文献条目；原批注位置可能失效' : '' }
    return { url: '', notice: '' }
  }
  const key = (s.kind === 'zotero-note' && s.annotationId) || s.itemKey || s.annotationId
  return { url: key ? `zotero://select/library/items/${encodeURIComponent(key)}` : '', notice: '' }
}

export function zoteroNoteUrl(note, ref) {
  return zoteroNoteTarget(note, ref).url
}

/**
 * 一条批注条目（批注笔记里的 annotations[i]）在 Zotero 里的精确位置：
 * 优先 open-pdf 跳到 PDF 页内对应批注（文字、图片、手写同一套），附件已换 / 已移除时退回文献条目页。
 */
export function zoteroAnnotationTarget(book, entry, ref) {
  const src = (book && book.source) || {}
  const e = entry || {}
  if (!src.itemKey || !e.annotationId) return { url: '', notice: '' }
  return zoteroNoteTarget({
    source: {
      kind: 'zotero-annotation',
      itemKey: src.itemKey,
      attachmentKey: e.attachmentKey || src.attachmentKey || '',
      annotationId: e.annotationId,
      annotationType: e.type || '',
      page: e.page ?? '',
    },
  }, ref)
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
        // 外部 Markdown 已是新的正文来源：旧富文本 doc 作废，避免富文本编辑器继续显示并回写旧内容
        delete note.doc
        delete note.docVersion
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
