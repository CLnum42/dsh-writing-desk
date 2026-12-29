/* ───────────────────────── 批次 11：Zotero 截图按需固化到项目文件库 ─────────────────────────
 *
 * 显示：笔记 / 批注里的 Zotero 截图仍走 /zotero-image 实时路由，不批量复制（不占项目体积）。
 * 插入正文：只有用户真的要把截图用进稿子时，才把它「固化」成项目自己的图片资产：
 *   - 单张截图：笔记详情的大图弹窗「插入到正文」、编辑器插入菜单「Zotero 截图…」；
 *   - 整条笔记：Zotero 笔记里的 `[图片批注 · p.N]` 占位在插入正文时按需固化为 figure 图片块，
 *     找不到原图 / Zotero 离线时保留占位文字退回纯文字插入。
 * 固化由服务端 POST /zotero-image/materialize 完成（按截图标识去重，重复插入复用同一项目文件）。 */

const ZOTERO_SHOT_PLACEHOLDER_LINE_RE = /^\[图片批注(?:\s*[·•]\s*p\.\s*([^\]]+?))?\]$/

/** 是否 Zotero 来源的笔记（正文里可能有 `[图片批注 · p.N]` 截图占位）。 */
function isZoteroSourcedNote(note) {
  const k = note && note.source && note.source.kind
  return k === 'zotero-note' || k === 'zotero-annotation' || k === 'zotero'
}

/** 笔记正文里是否有截图占位行。 */
function noteHasShotPlaceholder(text) {
  const s = String(text || '')
  if (!s || s.indexOf('[图片批注') < 0) return false
  return s.replace(/\r\n?/g, '\n').split('\n').some(line => ZOTERO_SHOT_PLACEHOLDER_LINE_RE.test(line.trim()))
}

/** 新 figure 的稳定 id（与工具条插图同一格式）。 */
function newZoteroFigureId() {
  return 'fig_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

/**
 * 把一张 Zotero 截图固化到当前项目文件库：POST /zotero-image/materialize。
 * 服务端按 key / att 去重；返回的文件记录同时并进 S.data.files，编辑器可立刻水合显示。
 */
async function materializeZoteroShotFile(im, note, projectId) {
  const pid = projectId || (S.data.project && S.data.project.id)
  if (!pid || !im) throw new Error(tr('lib.note.noScreenshotsSave'))
  const switched = () => {
    const err = new Error(tr('lib.note.projectSwitchedInsertionCancelled'))
    err.code = 'PROJECT_SWITCHED'
    return err
  }
  if (!S.data.project || S.data.project.id !== pid) throw switched()
  const key = String(im.key || '')
  const att = String(im.att || '')
  if (!key && !att) throw new Error(tr('lib.note.screenshotIsMissingIdentifierCannot'))
  const r = await api(`/projects/${pid}/zotero-image/materialize`, {
    method: 'POST',
    body: {
      key,
      att,
      page: String(im.page || ''),
      itemKey: String((note && note.source && note.source.itemKey) || ''),
    },
  })
  const file = r && r.file
  if (!file || !file.id) throw new Error(tr('lib.note.serverDidNotReturnSaved'))
  if (!S.data.project || S.data.project.id !== pid) throw switched()
  if (!Array.isArray(S.data.files)) S.data.files = []
  const idx = S.data.files.findIndex(f => f && f.id === file.id)
  if (idx >= 0) S.data.files[idx] = { ...S.data.files[idx], ...file }
  else S.data.files.push(file)
  return file
}

/**
 * 把 blocks（段落 + figure）插入章节：有富文本句柄就一次事务插入并水合图片；
 * 没有句柄（在素材 / 大纲视图）就退回章节正文末尾的 Markdown 落盘（figure 写成 [[figure:...]] 标记）。
 */
function insertBlocksIntoChapter(chapter, blocks, opts = {}) {
  if (!chapter) return ''
  const handle = opts.handle || null
  if (handle && insertRichEditorBlocks(handle, blocks, opts.pos)) {
    try { if (handle.view) hydrateRichMedia(handle.view.dom) } catch { /* ignore */ }
    scheduleSave()
    try { handle.focus() } catch { /* ignore */ }
    return 'rich'
  }
  const md = blocks.map(b => (b && b.type === 'figure'
    ? `[[figure:${b.attrs && b.attrs.id || ''}|||${b.attrs && b.attrs.fileId || ''}]]`
    : String((b && b.text) || ''))).filter(Boolean).join('\n\n')
  if (!md) return ''
  insertDraftText(chapter, '\n\n' + md + '\n\n')
  return 'draft'
}

/** 单张截图 → 插入当前章节正文（有编辑器句柄时按当前光标，否则追加到本章末尾）。 */
async function insertZoteroShotIntoChapter(im, note, opts = {}) {
  const ch = currentChapterForLink()
  if (!ch) { toast(tr('lib.material.selectSectionContentsLeftFirst'), 'warn'); return false }
  if (!im || !im.exists) { toast(tr('lib.note.thisZoteroScreenshotCanT'), 'warn'); return false }
  try {
    toast(tr('lib.note.savingZoteroScreenshotIntoProject'))
    const file = await materializeZoteroShotFile(im, note)
    const where = im.page ? `p.${im.page}` : tr('lib.note.screenshot')
    const mode = insertBlocksIntoChapter(ch, [{ type: 'figure', attrs: { id: newZoteroFigureId(), label: '', caption: '', fileId: file.id } }], { handle: opts.handle })
    if (!mode) { toast(tr('lib.note.failedInsertZoteroScreenshot'), 'err'); return false }
    toast(mode === 'rich'
      ? tr('lib.note.shotInsertedAtPos', { where })
      : tr('lib.note.shotSavedToEnd', { where }))
    return true
  } catch (e) {
    if (e && e.code === 'PROJECT_SWITCHED') return false
    toast(tr('lib.note.failedInsertZoteroScreenshot2') + (e && e.message ? e.message : tr('settings.unknownError')), 'err')
    return false
  }
}

/** 单张截图 → 插入到指定编辑器句柄的当前光标（编辑器「插入 → Zotero 截图…」用）。 */
async function insertZoteroShotAtHandle(handle, im, note) {
  if (!handle || !handle.view) return false
  if (!im || !im.exists) { toast(tr('lib.note.thisZoteroScreenshotCanT'), 'warn'); return false }
  try {
    toast(tr('lib.note.savingZoteroScreenshotIntoProject'))
    const file = await materializeZoteroShotFile(im, note)
    const id = newZoteroFigureId()
    if (!insertRichEditorBlocks(handle, [{ type: 'figure', attrs: { id, label: '', caption: '', fileId: file.id } }])) {
      toast(tr('lib.note.failedInsertZoteroScreenshot'), 'err')
      return false
    }
    try { if (handle.view) hydrateRichMedia(handle.view.dom) } catch { /* ignore */ }
    scheduleSave()
    try { handle.focus() } catch { /* ignore */ }
    toast((im.page ? tr('lib.note.shotInsertedPageSaved', { page: im.page }) : tr('lib.note.shotInsertedSavedPlain')))
    return true
  } catch (e) {
    if (e && e.code === 'PROJECT_SWITCHED') return false
    toast(tr('lib.note.failedInsertZoteroScreenshot2') + (e && e.message ? e.message : tr('settings.unknownError')), 'err')
    return false
  }
}

/**
 * 把整条笔记文本拆成可插入的 blocks：普通行 → 段落；`[图片批注 · p.N]` 占位 → 按需固化为 figure 块
 * （优先按页码配对截图，对不上按出现顺序；固化失败或原图缺失时保留占位文字）。
 * 返回 { blocks, shots }；没有截图占位 / 取不到媒体时返回 null（调用方走原纯文字插入）。
 */
async function buildNoteInsertBlocks(note, text) {
  if (!isZoteroSourcedNote(note) || !noteHasShotPlaceholder(text)) return null
  const pid = S.data.project && S.data.project.id
  if (!pid) return null
  let data = null
  try { data = await fetchNoteZoteroMedia(note.id, note.updatedAt)} catch { data = null }
  if (!S.data.project || S.data.project.id !== pid) return null
  const images = data && Array.isArray(data.images) ? data.images : []
  if (!images.length) return null
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
  const used = new Set()
  const blocks = []
  let shots = 0
  for (const rawLine of lines) {
    const line = String(rawLine || '').replace(/^>\s/, '').trim()
    if (!line) continue
    const m = ZOTERO_SHOT_PLACEHOLDER_LINE_RE.exec(line)
    if (!m) { blocks.push({ type: 'paragraph', text: line }); continue }
    const page = String(m[1] || '').trim()
    let idx = -1
    if (page) idx = images.findIndex((im, i) => !used.has(i) && im && im.exists && String(im.page || '') === page)
    if (idx < 0) idx = images.findIndex((im, i) => !used.has(i) && im && im.exists)
    let ok = false
    if (idx >= 0) {
      used.add(idx)
      try {
        const file = await materializeZoteroShotFile(images[idx], note, pid)
        if (!S.data.project || S.data.project.id !== pid) return null
        if (file && file.id) {
          blocks.push({ type: 'figure', attrs: { id: newZoteroFigureId(), label: '', caption: '', fileId: file.id } })
          shots++
          ok = true
        }
      } catch {
        if (!S.data.project || S.data.project.id !== pid) return null
        ok = false
      }
    }
    if (!ok) blocks.push({ type: 'paragraph', text: line })
  }
  return { blocks, shots }
}

/**
 * 整条笔记插入当前章节（「插入笔记全文」/ 速读抽屉 / 素材页插入共用）：
 * Zotero 笔记含截图占位时先按需固化截图并替换成 figure 块；否则沿用纯文字插入。
 */
async function insertNoteFullIntoChapter(noteArg, opts = {}) {
  const ch = opts.chapter || (currentChapterForLink())
  if (!ch) { toast(tr('lib.material.selectSectionContentsLeftFirst'), 'warn'); return false }
  const pid = S.data.project && S.data.project.id
  if (!pid) return false
  const sameProject = () => !!(S.data.project && S.data.project.id === pid)
  let note = noteArg
  if (note && note.content === undefined && note.id) {
    try { const got = await ensureNoteFull(note.id); if (got) note = got } catch { /* ignore */ }
    if (!sameProject()) return false
  }
  if (!note || note.content === undefined) { toast(tr('lib.note.failedLoadFullNote'), 'err'); return false }
  const plain = noteExcerptText(note)
  if (!plain) { toast(tr('lib.material.thisNoteHasNoText'), 'warn'); return false }
  const ta = draftTextarea()
  const hasPos = (ta && document.activeElement === ta && typeof S.transient.currentPaper === 'object' && S.transient.currentPaper && S.transient.currentPaper.chapterId === ch.id)
    || !!(S.transient && S.transient.caret && S.transient.caret.chapterId === ch.id)
  const handle = opts.handle || null
  if (noteHasShotPlaceholder(plain)) {
    let prepared = null
    try { prepared = await buildNoteInsertBlocks(note, plain) } catch { prepared = null }
    if (!sameProject()) return false
    if (prepared && prepared.shots > 0) {
      const mode = insertBlocksIntoChapter(ch, prepared.blocks, { handle, pos: opts.pos })
      if (mode) {
        toast(mode === 'rich'
          ? tr('lib.note.fullNoteWithShotsInserted', { n: prepared.shots })
          : tr('lib.note.fullNoteWithShotsToEnd', { n: prepared.shots }))
        return true
      }
    }
  }
  if (handle && insertRichEditorPlainText(handle, plain, opts.pos)) {
    scheduleSave()
    try { handle.focus() } catch { /* ignore */ }
    toast(hasPos ? tr('lib.note.fullNoteCharsAtCursor', { n: plain.length }) : tr('lib.note.fullNoteCharsToEnd', { n: plain.length }))
    return true
  }
  insertDraftText(ch, plain)
  toast(tr('lib.note.fullNoteCharsToEnd', { n: plain.length }))
  return true
}

/**
 * 章节编辑器拖入笔记的截图接管：含 `[图片批注 · p.N]` 占位的 Zotero 笔记返回 true 并异步固化 + 插入 blocks；
 * 其余情况返回 false，调用方继续走原来的纯文字插入。读取不到截图 / 固化失败时自动退回纯文字（保留占位文字）。
 */
function noteDropWithZoteroShots(handle, note, plain, pos, pmDom) {
  if (!isZoteroSourcedNote(note) || !noteHasShotPlaceholder(plain)) return false
  const pidAtDrop = S.data.project && S.data.project.id
  ;(async () => {
    try {
      let prepared = null
      try { prepared = await buildNoteInsertBlocks(note, plain) } catch { prepared = null }
      if (!S.data.project || S.data.project.id !== pidAtDrop) return
      if (!prepared || !prepared.blocks || !prepared.shots) {
        if (insertRichEditorPlainText(handle, plain, pos)) {
          scheduleSave()
          try { handle.focus() } catch { /* ignore */ }
          toast(tr('lib.note.fullNoteCharsAtCursor', { n: plain.length }))
        } else toast(tr('lib.note.failedInsertFullNote'), 'err')
        return
      }
      if (!insertRichEditorBlocks(handle, prepared.blocks, pos)) { toast(tr('lib.note.failedInsertFullNote'), 'err'); return }
      try { if (handle && handle.view) hydrateRichMedia(handle.view.dom) } catch { /* ignore */ }
      scheduleSave()
      try { handle.focus() } catch { /* ignore */ }
      if (pmDom) {
        pmDom.classList.add('is-material-just-dropped')
        setTimeout(() => { try { pmDom.classList.remove('is-material-just-dropped') } catch { /* ignore */ } }, 720)
      }
      toast(tr('lib.note.fullNoteWithShotsInserted', { n: prepared.shots }))
    } catch (e) {
      toast(tr('lib.note.failedInsertNote') + (e && e.message ? e.message : String(e)), 'err')
    }
  })()
  return true
}