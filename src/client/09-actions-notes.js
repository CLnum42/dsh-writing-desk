    /* ───────────────────────── actions: notes ───────────────────────── */

    /** 行内笔记 / 对话链接文案上限：③ 右栏宽约 320px、字号约 12px，36 字约 1–2 行。 */
    const NOTE_LINK_LABEL_MAX = 36

    /** Mirrors the server-side check so legacy notes imported before the flag existed still get a warning. */
    function noteLooksTruncated(content) {
      const s = String(content || '').trim()
      if (!s || s.length > 400) return false
      if (!/^<[a-zA-Z!]/.test(s)) return false
      return !/<\/[a-zA-Z][^>]*>\s*$/.test(s)
    }

    function isNoteTruncated(note) {
      return !!(note && (note.truncated || noteLooksTruncated(note.content)))
    }


    /**
     * 笔记 AI 摘要 / 要点的共用骨架：busy 去重 → POST → 回写列表与 noteFull 缓存 → 刷新素材区 → toast。
     * 调用方通过 opts 提供接口路径、busy 字段、提示文案与可选的前置校验（要点有 requireModel，摘要没有）。
     */
    async function generateNoteAiField(noteOrId, opts = {}) {
      const id = typeof noteOrId === 'string' ? noteOrId : (noteOrId && noteOrId.id)
      const busyKey = opts.busyKey
      if (!id || !S.data.project || S.transient[busyKey]) return false
      if (typeof opts.beforeStart === 'function' && !opts.beforeStart()) return false
      S.transient[busyKey] = id
      try {
        refreshRegion('lib')
        const r = await api(`/projects/${S.data.project.id}/notes/${id}${opts.pathSuffix}`, {
          method: 'POST',
          body: { provider: S.ui.model && S.ui.model.provider, model: S.ui.model && S.ui.model.model },
        })
        const fresh = r && r.note
        if (fresh) {
          updateNoteSummary(id, fresh)
          S.cache.noteFull = S.cache.noteFull || {}
          if (S.cache.noteFull[id]) S.cache.noteFull[id] = { ...S.cache.noteFull[id], ...fresh }
        }
        { refreshRegion('lib'); refreshRegion('materials') }
        boardPaintPool()
        toast(opts.okToast)
        return true
      } catch (e) {
        toast(opts.failPrefix + (e && e.message ? e.message : String(e)), 'err')
        return false
      } finally {
        S.transient[busyKey] = null
        refreshRegion('lib')
      }
    }

    /** 按需给长笔记生成 / 刷新 AI 摘要（卡片小标题）；不自动批量生成，不改正文。 */
    async function generateNoteSummary(noteOrId) {
      return generateNoteAiField(noteOrId, {
        pathSuffix: '/summary',
        busyKey: 'noteSummaryBusy',
        okToast: 'AI 摘要已生成',
        failPrefix: '生成摘要失败：',
      })
    }

    /** Full body when it is loaded, otherwise the 120-char preview carried by the list. */
    function noteText(n) {
      if (!n) return ''
      return String(n.content !== undefined ? n.content : (n.preview || ''))
    }

    /* —— 素材三类：笔记 / 文献 / 对话（批注笔记化后不再有独立「批注」类别） ——
     * 笔记 = 写作者自己的输出（本地新建、Zotero 独立笔记、文件段落、图片笔记、由批注提炼的笔记）。
     * 批注笔记 = 每篇 Zotero 文献一条只读派生笔记（kind === 'zotero-annotations'），条目存在 note.annotations；
     *            旧逐条笔记（kind === 'zotero-annotation'）打开项目时已迁移折叠，这里仍兼容。
     * 文献 = Zotero 文献池（S.data.refs），用于引用与导出参考文献。
     */
    function isAnnotationBook(n) {
      return !!(n && n.kind === 'zotero-annotations')
    }

    function isAnnotationNote(n) {
      return !!(n && (n.kind === 'zotero-annotation' || n.kind === 'zotero-annotations'))
    }

    function annotationBooks() {
      return (S.data.notes || []).filter(n => n && isAnnotationBook(n))
    }

    function authorNotes() {
      return (S.data.notes || []).filter(n => n && !isAnnotationNote(n))
    }

    /** 把批注笔记里的一条批注条目包装成「批注卡」对象（字段与旧逐条批注笔记同构，下游浮层 / 拖拽 / 摘录都认）。 */
    function annoCardOf(book, entry) {
      const src = (book && book.source) || {}
      const page = entry.page == null || entry.page === '' ? '' : String(entry.page)
      const work = (() => { try { return annoWorkLabel({ source: src, title: book && book.title }) } catch { return '' } })()
      const quote = String(entry.quote || '')
      const comment = String(entry.comment || '').trim()
      return {
        id: String(entry.annotationId || ''),
        comment,
        bookId: book ? book.id : '',
        annoEntry: entry,
        bookTitle: (book && book.title) || '',
        kind: 'zotero-annotation',
        title: `${work || '批注'}${page ? ` · p.${page}` : ''} · 批注`,
        content: quote || comment,
        tags: Array.isArray(entry.tags) ? entry.tags : [],
        source: {
          kind: 'zotero-annotation', itemKey: src.itemKey || '', attachmentKey: entry.attachmentKey || src.attachmentKey || '',
          annotationId: String(entry.annotationId || ''), annotationType: entry.type || 'highlight',
          page: entry.page == null ? '' : entry.page, color: entry.color || '',
        },
        createdAt: (book && book.createdAt) || '', updatedAt: (book && book.updatedAt) || '',
      }
    }

    /** 全部批注卡（跨各文献批注笔记展开；兼容旧逐条批注笔记）。 */
    function annotationNotes() {
      const out = []
      for (const n of (S.data.notes || [])) {
        if (!n) continue
        if (isAnnotationBook(n)) {
          for (const e of (Array.isArray(n.annotations) ? n.annotations : [])) if (e && e.annotationId) out.push(annoCardOf(n, e))
        } else if (n.kind === 'zotero-annotation') out.push({ ...n, bookId: '', annoEntry: null })
      }
      return out
    }

    function annoCardById(annoId) {
      if (!annoId) return null
      return annotationNotes().find(c => c.id === annoId || (c.annoEntry && c.annoEntry.legacyNoteId === annoId)) || null
    }

    /** 按 id 取「笔记 / 批注卡」：普通笔记或批注笔记原样返回；批注条目 annotationId 返回批注卡。 */
    function noteOrAnnoById(id) {
      const n = (S.data.notes || []).find(x => x && x.id === id)
      if (n && isAnnotationNote(n)) return annoCardById(id) || n
      if (n) return n
      return annoCardById(id)
    }

    /** 某条批注是否已经提炼成笔记；有则返回那条笔记（fromAnnotationId 指向 annotationId 或旧逐条笔记 id）。 */
    function promotedNoteOfAnnotation(annoId) {
      if (!annoId) return null
      const card = annoCardById(annoId)
      const ids = [annoId]
      if (card && card.annoEntry && card.annoEntry.legacyNoteId) ids.push(card.annoEntry.legacyNoteId)
      return (S.data.notes || []).find(n => n && ids.includes(n.fromAnnotationId) && !isAnnotationNote(n)) || null
    }

    /* —— 批注笔记接口（动作层；渲染层 19* 只调用这些函数，不直接 api()） —— */
    const annoSyncCheckRequest = (pid, body) => api(`/projects/${pid}/annotations/sync/check`, { method: 'POST', body: body || {} })
    const annoSyncApplyRequest = (pid, body) => api(`/projects/${pid}/annotations/sync/apply`, { method: 'POST', body: body || {} })
    const annoBookSeenRequest = (pid, nid) => api(`/projects/${pid}/notes/${nid}/annotations/seen`, { method: 'POST', body: {} })
    const annoBookCleanupRequest = (pid, nid) => api(`/projects/${pid}/notes/${nid}/annotations/cleanup`, { method: 'POST', body: {} })
    const noteFullRequest = (pid, nid) => api(`/projects/${pid}/notes/${nid}`)

    function noteBaseName(fileName) {
      const s = String(fileName || '').trim()
      if (!s) return ''
      const base = s.replace(/\.[^.]+$/, '').trim()
      return base || s
    }

    /** 这条笔记的标题是不是用户自己起的（导入自动生成的「文献名 · 批注 / 文件名 · 段 N」不算）。 */
    function noteHasUserTitle(n) {
      const title = String((n && n.title) || '').trim()
      if (!title || title === '未命名笔记') return false
      if (n && n.titleEdited === true) return true
      const src = (n && n.source) || {}
      const kind = src.kind || (n && n.kind) || ''
      if (!src.kind && !src.itemKey && !src.fileName) return true   // 手写 / 本地自由笔记：标题就是用户起的
      if (kind === 'zotero-annotation' || kind === 'zotero-annotations' || kind === 'zotero-note') {
        // 自动标题：`书名 · p.3 · 批注` / `书名 · 笔记`
        return !/(?: · p\.[^ ]+)? · (?:合并批注（\d+ 条）|批注|笔记)$/.test(title)
      }
      const base = noteBaseName(src.fileName)
      if (kind === 'file-block' || src.kind === 'file-block') {
        // 自动标题：`文件名 · 段 N` / `文件名 · 小标题`
        return !(base && title.startsWith(base + ' · ')) && title !== base
      }
      if (kind === 'image-note' || kind === 'image-file' || src.kind === 'image-file') {
        return !!(base && title !== base && title !== String(src.fileName || ''))
      }
      if (kind === 'local-file' || src.kind === 'local-file') {
        return !!(base && title !== base && title !== String(src.fileName || ''))
      }
      return true
    }

    function noteAiSummaryText(n) {
      const ai = n && n.aiSummary
      if (!ai) return ''
      const raw = String(typeof ai === 'string' ? ai : (ai.text || ''))
      // 先走 notePlainText（在压缩换行之前按行剥掉行首 # / 列表 / 引用记号），再清句中残留的 Markdown 标题井号，避免主行露出「###」
      return notePlainText(raw).replace(/#{1,6}[ \t]+/g, '').replace(/\s+/g, ' ').trim()
    }

    function noteAiSummaryStale(n) {
      const ai = n && n.aiSummary
      if (!ai || typeof ai !== 'object') return false
      return !!(ai.baseUpdatedAt && n.updatedAt && ai.baseUpdatedAt !== n.updatedAt)
    }

    function noteAiKeypoints(n) {
      const kp = n && n.aiKeypoints
      if (!kp || typeof kp !== 'object' || !Array.isArray(kp.items)) return []
      return kp.items.map(x => String(x || '').trim()).filter(Boolean)
    }

    function noteAiKeypointsStale(n) {
      const kp = n && n.aiKeypoints
      if (!kp || typeof kp !== 'object') return false
      return !!(kp.baseUpdatedAt && n.updatedAt && kp.baseUpdatedAt !== n.updatedAt)
    }

    function clipNoteText(text, max) {
      const s = String(text || '').replace(/\s+/g, ' ').trim()
      if (!s) return ''
      return s.length > max ? s.slice(0, max) + '…' : s
    }

    function noteFirstSentence(plain, max) {
      const s = String(plain || '').replace(/\s+/g, ' ').trim()
      if (!s) return ''
      const m = s.match(/^[^。！？；.!?;]+[。！？；.!?;]?/)
      return clipNoteText(m ? m[0].trim() : s, max)
    }

    /** 正文开头的 Markdown / HTML 小标题；只有它确实位于开头时才当链接标题用。 */
    function noteLeadHeading(n) {
      const raw = String(noteText(n) || '').trim()
      if (!raw) return ''
      const md = raw.match(/^#{1,6}\s+([^\n]+)/)
      if (md) return md[1].replace(/[*_`~]{1,3}/g, '').trim()
      if (noteLooksHtml(raw)) {
        const html = raw.match(/^\s*<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)
        if (html) return notePlainText(html[1]).trim()
      }
      return ''
    }

    /**
     * 大纲行内笔记链接文案：作者标题 > 开头小标题 / 正文首句 > 未过期 AI 摘要 > 来源标题或图形兜底。
     * 自动生成的来源标题（`书名 · p.3 · 笔记`）不占主位；正文开头永远优先于 AI 摘要，摘要过期时跳过。
     */
    function noteLinkLabel(n, max = NOTE_LINK_LABEL_MAX) {
      if (!n) return '未命名笔记'
      if (noteHasUserTitle(n)) return clipNoteText(n.title, max)
      const heading = noteLeadHeading(n)
      if (heading) return clipNoteText(heading, max)
      const plain = notePreviewPlain(n)
      if (plain) return noteFirstSentence(plain, max)
      const ai = noteAiSummaryText(n)
      if (ai && !noteAiSummaryStale(n)) return clipNoteText(ai, max)
      const shots = noteEmbeddedShotCount(n)
      if (shots) return `［Zotero 截图 ×${shots}］`
      if (n.kind === 'image-note') return '［图片］'
      const title = String(n.title || '').trim()
      return clipNoteText(title && title !== '未命名笔记' ? title : '', max) || '未命名笔记'
    }

    /**
     * 清单摘要用的纯文本（P8）：Zotero 笔记里的内嵌截图占位 `[图片批注 · p.N]`、自动附带的引文括号
     * `(作者, 2017, p. 3)` 与 `Referred in …` 回链行不是写作内容——它们在右栏有专门呈现（截图带 / 被引用于），
     * 留在清单里只会把摘要挤成乱码。这里只影响清单摘要，不动笔记正文。
     */
    function notePreviewPlain(n) {
      const text = noteText(n)
      const plain = notePlainText(text).replace(/\s+/g, ' ').trim()
      const src = (n && n.source) || {}
      const isZotero = !!(src.kind === 'zotero-note' || src.kind === 'zotero-annotation' || src.kind === 'zotero') || !!(src.itemKey && !src.fileId)
      if (!isZotero) return plain
      return plain
        .replace(/\[图片批注(?:\s*·\s*p\.[^\]]*)?\]/g, ' ')
        .replace(/[（(][^()（）]{0,90}?(?:19|20)\d{2}[a-z]?,\s*pp?\.\s*[\d\-–—]+[^()（）]{0,24}[)）]/g, ' ')
        .replace(/(?:^|\s)Referred in\s[\s\S]*?(?=\sReferred in\s|$)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    }

    /** 卡片上的「Zotero 截图 ×N」：纯截图笔记的摘要兜底（N = 正文里内嵌截图占位数量）。 */
    function noteEmbeddedShotCount(n) {
      const m = String(noteText(n) || '').match(/\[图片批注(?:\s*·|\])/g)
      return m ? m.length : 0
    }

    /** 卡片的「内容主行」：用户标题 > AI 摘要 > 正文首句；自动生成的来源标题不再占主位。 */
    function noteCardLead(n, max = 90) {
      if (!n) return '未命名笔记'
      if (noteHasUserTitle(n)) return clipNoteText(n.title, max)
      const ai = noteAiSummaryText(n)
      if (ai) return clipNoteText(ai, max)
      const plain = notePreviewPlain(n)
      if (plain) return noteFirstSentence(plain, max)
      const shots = noteEmbeddedShotCount(n)
      if (shots) return `［Zotero 截图 ×${shots}］`
      if (n.kind === 'image-note') return '［图片］'
      return '（空笔记）'
    }

    /** 卡片第二行正文预览：只有主行是用户标题 / AI 摘要时才需要，避免和主行重复。 */
    function noteCardPreview(n, max = 110) {
      if (!n || (!noteHasUserTitle(n) && !noteAiSummaryText(n))) return ''
      const plain = notePreviewPlain(n)
      return plain ? clipNoteText(plain, max) : ''
    }

    /** 卡片上的来源（次要信息）：文献短名 + 页码 / 文件名 + 段号或小标题。 */
    function noteSourceLabel(n) {
      const src = (n && n.source) || {}
      const kind = src.kind || ''
      if (src.itemKey) {
        const ref = (S.data.refs || []).find(r => r.key === src.itemKey)
        const title = (ref && (ref.shortTitle || ref.title)) || `条目 ${src.itemKey}`
        const page = Number(src.page)
        return Number.isFinite(page) && page > 0 ? `${title} · p.${page}` : title
      }
      if (kind === 'file-block') {
        const base = noteBaseName(src.fileName) || '文件'
        const lastHeading = src.heading ? String(src.heading).split('›').pop().trim() : ''
        const tag = lastHeading || (Number.isFinite(Number(src.blockIndex)) ? `段 ${src.blockIndex}` : '')
        return tag ? `${base} · ${tag}` : base
      }
      if (src.fileName) return noteBaseName(src.fileName)
      if (kind === 'zotero-annotation' || kind === 'zotero-note') return `条目 ${src.itemKey || ''}`.trim()
      return ''
    }

    function noteCardSourceLine(n) {
      const label = noteSourceLabel(n)
      if (!label) return null
      if (label === noteCardLead(n, 90)) return null
      return h('div', { class: 'wd-note-srcline', title: label }, label)
    }


    /**
     * 笔记清单搜索：本地先按标题 / 预览 / 标签即时筛选；防抖后向服务端按「全文」检索并回填命中 id。
     * 列表摘要只带 120 字预览，长笔记里靠后的词本地搜不到，服务端结果命中后以它为准（其它类型 / 颜色筛选仍本地叠加）。
     */
    function scheduleNoteSearch(raw) {
      const q = String(raw || '').trim().toLowerCase()
      if (S.transient.noteSearchTimer) { clearTimeout(S.transient.noteSearchTimer); S.transient.noteSearchTimer = null }
      if (!q || !S.data.project) { S.transient.noteSearchHits = null; return }
      if (S.transient.noteSearchHits && S.transient.noteSearchHits.q !== q) S.transient.noteSearchHits = null
      S.transient.noteSearchTimer = setTimeout(async () => {
        S.transient.noteSearchTimer = null
        const pid = S.data.project && S.data.project.id
        if (!pid) return
        const seq = ++S.transient.noteSearchSeq
        try {
          const r = await api(`/projects/${pid}/notes?summary=1&q=${encodeURIComponent(q)}`)
          if (seq !== S.transient.noteSearchSeq || disposed) return
          if (!S.data.project || S.data.project.id !== pid) return
          if (S.ui.noteFilter.trim().toLowerCase() !== q) return
          S.transient.noteSearchHits = { q, ids: (r && Array.isArray(r.notes) ? r.notes : []).map(n => n.id) }
          if (S.transient.libListRefresh) S.transient.libListRefresh()
          boardPaintPool()
        } catch { /* 网络失败时退回本地预览筛选 */ }
      }, 220)
    }

    /** 离开项目 / 卸载时取消在途全文搜索。 */
    function resetNoteSearch() {
      if (S.transient.noteSearchTimer) { clearTimeout(S.transient.noteSearchTimer); S.transient.noteSearchTimer = null }
      S.transient.noteSearchSeq++
      if (S && S.transient) S.transient.noteSearchHits = null
    }

    /** Lazily fetch one note's full body (the project list only carries previews). */
    async function ensureNoteFull(noteId) {
      if (!S.data.project || !noteId) return null
      const idx = S.data.notes.findIndex(n => n.id === noteId)
      const cur = idx >= 0 ? S.data.notes[idx] : null
      if (cur && cur.content !== undefined) return cur
      if (S.cache.noteFull[noteId]) {
        updateNoteSummary(noteId, S.cache.noteFull[noteId])
        return idx >= 0 ? S.data.notes[idx] : S.cache.noteFull[noteId]
      }
      if (!S.cache.noteFullPending || typeof S.cache.noteFullPending.get !== 'function') S.cache.noteFullPending = new Map()
      const pending = S.cache.noteFullPending.get(noteId)
      if (pending) return pending
      const req = api(`/projects/${S.data.project.id}/notes/${noteId}`).then(r => {
        if (r && r.note) {
          S.cache.noteFull[noteId] = r.note
          updateNoteSummary(noteId, r.note)
          return r.note
        }
        return null
      }).catch(e => {
        toast('读取笔记全文失败：' + e.message, 'err')
        return null
      }).finally(() => {
        try { S.cache.noteFullPending.delete(noteId) } catch { /* ignore */ }
      })
      S.cache.noteFullPending.set(noteId, req)
      return req
    }

    /**
     * 打开一条笔记（含新建）：统一在素材页右栏阅读 / 编辑，不再弹模态窗。
     * 写作模式的「本节资料板」里点「打开编辑」会切到素材页并直接显示这条笔记。
     */
    async function openNoteModal(noteId) {
      if (!S.data.project) return
      const pid = S.data.project.id
      const sameProject = () => !!(S.data.project && S.data.project.id === pid)
      const id = noteId || null
      if (!(await flushLibDetailNote())) return
      if (!sameProject()) return
      if (id && !(await ensureNoteFull(id))) return
      if (!sameProject()) return
      // 读取全文期间当前详情仍可编辑：再落盘一次，避免切视图时把新输入丢弃
      if (!(await flushLibDetailNote())) return
      if (!sameProject()) return
      if (S.ui.mode === 'library') { openLibDetail('note', id); return }
      assistantV2YieldDockForPane()
      resetLibDetail()
      S.ui.mode = 'library'
      // 「切到素材页阅读 / 编辑」= ① 素材列表视图，不能沿用上次停在 ② 大纲（noteView=board）的状态
      S.ui.noteView = 'list'
      const targetTab = libDetailTabOf('note', id)
      S.ui.libTab = targetTab
      S.ui.libDetail = { kind: 'note', id }
      syncLibDetailState()
      saveUiPrefs()
      render()
      if (S.transient.libDetailState && S.transient.libDetailState.isNew) focusLibDetailNote(true)
    }

    async function importZoteroNotes() {
      if (!S.data.project) return
      if (S.transient._importingNotes) return
      S.transient._importingNotes = true
      const ac = new AbortController()
      const note = progressToast({ title: '正在从 Zotero 导入阅读笔记与批注…', onCancel: () => ac.abort() })
      const refreshNotes = async () => {
        try { setNotesData((await api(`/projects/${S.data.project.id}/notes?summary=1`)).notes || S.data.notes) } catch { /* ignore */ }
        S.cache.noteFull = {}
        S.ui.libTab = 'notes'
        S.ui.noteKindScope = 'annotations'   // 「全部导入 Zotero 批注」只导入批注，导入后直接看批注笔记
        refreshChapterView()
      }
      let result = null
      try {
        await postSse(`/projects/${S.data.project.id}/notes/import-zotero`, { stream: true }, ac.signal, evt => {
          if (evt.type === 'progress') {
            note.update(evt.done, evt.total, `正在从 Zotero 导入批注 ${Math.min(evt.done + 1, evt.total)}/${evt.total}${evt.title ? '\n' + evt.title : ''}`)
          } else if (evt.type === 'done') {
            result = evt
          }
        })
        if (!result) throw new Error('导入中断：没有收到完成事件')
        await refreshNotes()
        const r = result
        const summary = r.added || r.updated || r.skipped
          ? `新增 ${r.added} 条，更新 ${r.updated} 条${r.skipped ? `，跳过 ${r.skipped} 条（你手动修改过，已保留）` : ''}`
          : ''
        note.finish(summary ? `已导入 Zotero 批注：${summary}` : '没有找到可导入的 Zotero 批注（仅导入有文字或评论的批注）')
      } catch (e) {
        if (ac.signal.aborted || (e && e.name === 'AbortError')) {
          // 断开后服务端会停止抓取，并把已抓到的批注入库；稍后刷新两次列表以反映最终结果
          note.finish('已取消导入：已抓到的批注会随后入库', 'warn')
          setTimeout(refreshNotes, 3000)
          setTimeout(refreshNotes, 10000)
        } else {
          note.finish('导入失败：' + e.message, 'err')
        }
      } finally { S.transient._importingNotes = false }
    }
