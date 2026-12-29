/* ───────────────────────── 19zr1：来源（研究笔记）分组模型 ─────────────────────────
 * 来源只收研究笔记（批注不进来源）；按所属 Zotero 文献 / 原文件折叠成组：
 *   - 同一篇文献 / 同一份文件下有多条笔记 → 一个可折叠组，组头复选框整组全选 / 取消；
 *   - 只有一条笔记的组 → 直接显示为一行，不套折叠层；
 *   - 组标题 = 文献名 / 文件名；组内笔记行标题优先取笔记自己的一级标题或首句；
 *   - 搜索检索笔记全文（不只是前几十字摘要），搜到组名时显示该组全部笔记。 */

function assistantSourceClip(text, max) {
  const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim()
  const n = max > 0 ? max : 80
  return s.length > n ? s.slice(0, n - 1) + '…' : s
}

function assistantSourceNoteRaw(n) {
  if (!n) return ''
  return typeof n.content === 'string' ? n.content : (typeof n.text === 'string' ? n.text : '')
}

/** 列表摘要只有 preview（120 字纯文本）：全文未拉取前先用它当标题 / 搜索兜底，避免同组行都叫「笔记」。 */
function assistantSourceNotePreview(n) {
  return n && n.content === undefined && typeof n.preview === 'string' ? n.preview : ''
}

/** 全文小写缓存：来源面板每次按键都会重建分组，不能对整篇全文 Markdown 反复 toLowerCase。 */
function assistantSourceRawLower(n) {
  const raw = assistantSourceNoteRaw(n)
  const preview = assistantSourceNotePreview(n)
  const key = String((n && n.id) || '')
  const cache = S.cache.assistantSourceLowerCache
  const hit = cache && key ? cache[key] : null
  if (hit && hit.raw === raw && hit.preview === preview) return hit.lower
  const lower = `${raw} ${preview}`.toLowerCase()
  if (cache && key) {
    if (!cache[key] && Object.keys(cache).length >= 500) { for (const k of Object.keys(cache)) delete cache[k] }
    cache[key] = { raw, preview, lower }
  }
  return lower
}

function assistantSourceCleanInline(s) {
  return String(s == null ? '' : s)
    .replace(/^#{1,6}\s*/, '').replace(/^[>*\-+]\s*/, '')
    .replace(/`/g, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()
}

/** 笔记自己的小标题：优先第一个 Markdown 标题，其次第一句非空正文（去掉图片占位与代码围栏）。 */
function assistantSourceMarkdownTitle(n) {
  const raw = assistantSourceNoteRaw(n) || assistantSourceNotePreview(n)
  if (!raw) return ''
  const lines = raw.split(/\r?\n/).map(x => x.trim()).filter(Boolean)
  for (const line of lines) {
    if (/^#{1,6}\s+/.test(line)) {
      const v = assistantSourceCleanInline(line.replace(/^#{1,6}\s+/, ''))
      if (v) return assistantSourceClip(v, 64)
    }
  }
  for (const line of lines) {
    if (/^```/.test(line) || /^\[图片批注/.test(line) || /^>?\s*\[图片/.test(line)) continue
    const v = assistantSourceCleanInline(line)
    if (v) return assistantSourceClip(v, 64)
  }
  return ''
}

function assistantSourceStripNoteSuffix(title) {
  return String(title || '').trim().replace(/\s*·\s*(笔记|段\s*\d+)$/u, '').trim()
}

function assistantSourceFileNameBase(name) {
  return String(name || '').trim().replace(/\.[A-Za-z0-9]{1,8}$/, '')
}

function assistantSourceCount(session) {
  const items = assistantScopeSourceItems(session)
  const keys = new Set()
  for (const it of items) keys.add('note|' + it.id)
  const loc = items.filter(it => it.loc).length
  const atts = assistantV2State && Array.isArray(assistantV2State.attachments) ? assistantV2State.attachments.length : 0
  const object = typeof assistantV2CurrentObject === 'function' ? assistantV2CurrentObject() : null
  const co = typeof assistantSessionContextOptions === 'function' ? assistantSessionContextOptions(session) : { writing: true, webSearch: false }
  const writing = co.writing && typeof assistantWritingContextLabel === 'function' ? assistantWritingContextLabel(object) : ''
  return { count: keys.size, loc, atts, writing, writingOn: co.writing, webSearch: co.webSearch }
}

/** 来源候选：只含笔记（排除 Zotero 批注），按所属文献 / 原文件分组。 */
function assistantSourceBuildGroups(session) {
  void session
  const notes = Array.isArray(S.data.notes) ? S.data.notes : []
  const refs = Array.isArray(S.data.refs) ? S.data.refs : []
  const refByKey = new Map()
  for (const r of refs) {
    if (!r) continue
    const key = String(r.key || r.id || '')
    if (key) refByKey.set(key, r)
  }
  const order = []
  const groupMap = new Map()
  for (const n of notes) {
    if (!assistantSourceNoteEligible(n)) continue
    const src = n.source && typeof n.source === 'object' ? n.source : null
    let key = ''
    let label = ''
    let kind = 'note'
    if (src && src.kind === 'zotero-note' && src.itemKey) {
      key = 'zotero:' + String(src.itemKey)
      const ref = refByKey.get(String(src.itemKey))
      label = (ref && (String(ref.shortTitle || '').trim() || String(ref.title || '').trim())) || assistantSourceStripNoteSuffix(n.title) || tr('lib.material.untitledReference')
      kind = 'zotero'
    } else if (src && src.kind === 'file-block' && src.fileId) {
      key = 'file:' + String(src.fileId)
      label = assistantSourceFileNameBase(src.fileName) || assistantSourceStripNoteSuffix(n.title) || tr('aiSrc.unnamedFile')
      kind = 'file'
    } else if (src && src.kind === 'image-file' && src.fileId) {
      key = 'image:' + String(src.fileId)
      label = String(n.title || '').trim() || assistantSourceFileNameBase(src.fileName) || tr('lib.noteSource.imageNote')
      kind = 'image'
    } else {
      key = 'note:' + String(n.id)
      label = String(n.title || '').trim() || assistantSourceMarkdownTitle(n) || tr('outline.untitledNote')
      kind = 'note'
    }
    let g = groupMap.get(key)
    if (!g) {
      g = { key, label: assistantSourceClip(label, 72), type: kind, entries: [] }
      groupMap.set(key, g)
      order.push(g)
    }
    g.entries.push(n)
  }
  return order.map(g => {
    const multi = g.entries.length > 1
    const items = []
    for (const n of g.entries) {
      const id = String(n.id)
      const src = n.source && typeof n.source === 'object' ? n.source : null
      const meta = (assistantMaterialClientMeta('note', id) || {}).meta || {}
      const raw = assistantSourceNoteRaw(n)
      const preview = assistantSourceNotePreview(n)
      // 行标题已经是一级标题时，副行摘要从标题之后开始，避免把同一行小标题重复两遍。
      const bodyRaw = raw ? raw.replace(/^\s*#{1,6}\s+[^\n]*(?:\n+|$)/, '') : preview
      const snippet = assistantSourceClip(bodyRaw.slice(0, 400).replace(/[#>*_`\-]+/g, ' ').replace(/\s+/g, ' ').trim(), 80)
      const fullSnippet = raw ? snippet : ''
      let title = ''
      if (!multi) title = g.label
      else if (src && src.kind === 'file-block') {
        const m = String(n.title || '').match(/段\s*(\d+)/u)
        const num = m ? m[1] : (Number.isFinite(Number(src.blockIndex)) ? String(Number(src.blockIndex)) : '')
        title = src.heading ? assistantSourceCleanInline(src.heading) : (num ? tr('aiSrc.paragraph', { num: (num) }) : assistantSourceMarkdownTitle(n) || tr('aiw.kindNote'))
      } else {
        const head = assistantSourceMarkdownTitle(n)
        const stripped = assistantSourceStripNoteSuffix(n.title)
        title = (head && head !== g.label) ? head : (stripped && stripped !== g.label ? stripped : (snippet || tr('aiw.kindNote')))
      }
      title = assistantSourceClip(title || tr('aiw.kindNote'), 60)
      const tags = Array.isArray(n.tags) ? n.tags.filter(Boolean).map(t => '#' + String(t)) : []
      const sub = [...tags.slice(0, 2), fullSnippet].filter(Boolean).join(' · ').slice(0, 180)
      items.push({
        key: 'note|' + id, kind: 'note', id, title, sub,
        groupKey: g.key, groupLabel: g.label,
        search: `${`${title} ${g.label} ${tags.join(' ')}`.toLowerCase()} ${assistantSourceRawLower(n)}`,
        ocrNoise: !!meta.ocrNoise,
      })
    }
    return { key: g.key, label: g.label, type: g.type, search: g.label.toLowerCase(), items }
  })
}

function assistantSourceGroupFiltered(g, qv) {
  if (!qv) return g.items
  const q = String(qv).toLowerCase()
  if (String(g.search || '').toLowerCase().includes(q)) return g.items
  return g.items.filter(c => String(c.search || '').includes(q))
}

/** 右栏 / 浮层打开时，按需把来源笔记的全文补进列表：行标题取一级标题、搜索才能命中全文。 */
function assistantSourceHydrateBodies(onProgress) {
  if (typeof ensureNoteFull !== 'function') return 0
  const notes = Array.isArray(S.data.notes) ? S.data.notes : []
  const failed = S.cache.noteFullFailed
  const keyOf = n => `${(S.data.project && S.data.project.id) || ''}:${String(n && n.id)}`
  for (const n of notes) {
    if (n && n.content !== undefined && failed && failed.has(keyOf(n))) failed.delete(keyOf(n))
  }
  const queue = notes.filter(n => assistantSourceNoteEligible(n) && n.content === undefined
    && Number(n.contentLength || 0) > 0
    && !(failed && failed.has(keyOf(n)))
    && !(S.cache.noteFullPending && S.cache.noteFullPending.has(n.id)))
  if (!queue.length) return 0
  const concurrency = Math.min(4, queue.length)
  ;(async () => {
    let next = 0
    let done = 0
    const worker = async () => {
      for (;;) {
        const i = next++
        if (i >= queue.length) return
        const n = queue[i]
        let full = null
        try { full = await ensureNoteFull(n.id) } catch { full = null }
        const fk = keyOf(n)
        if (full) { if (failed) failed.delete(fk) }
        else if (failed) failed.add(fk)
        done++
        if (typeof onProgress === 'function') {
          try { onProgress(done, queue.length) } catch { /* ignore */ }
        }
      }
    }
    await Promise.all(Array.from({ length: concurrency }, () => worker()))
  })()
  return queue.length
}