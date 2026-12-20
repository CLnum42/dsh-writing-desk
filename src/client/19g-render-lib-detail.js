/* ───────────────────────── render: library detail pane (右侧阅读 / 编辑) ───────────────────────── */

    /*
     * 资料库两列布局：左列是紧凑的条目列表（几百条笔记也能快速扫读、批量勾选），右列是当前条目的
     * 阅读 / 编辑区。点列表条目只换右栏内容，不再弹居中模态窗，因此可以快速连续切换条目。
     * 未保存的笔记草稿放在模块级 libDetailState 里：refreshRegion('lib') 会整体重建列表与详情 DOM，
     * 草稿必须活在 DOM 之外；切换条目 / 切换页签 / 关闭详情时先自动保存，保存失败则停留在原处。
     */

    let libDetailState = null   // { kind: 'note', id, isNew, title, tags, content, dirty, error, saving }
    let libDetailObjUrl = null  // 图片预览的 blob URL（切走 / 关闭时 revoke）
    let libDetailReqSeq = 0     // 异步加载序号：慢响应回来时若已切到别的条目就丢弃

    /** 详情对应的页签：文件不再是独立页签（只作来源），落回「笔记」；文献落「引用」。 */
    function libDetailTabOf(kind) {
      return kind === 'ref' ? 'refs' : 'notes'
    }

    function isActiveLibDetail(kind, id) {
      const d = S.ui.libDetail
      return !!(d && d.kind === kind && d.id === id)
    }

    function releaseLibDetailBlob() {
      if (libDetailObjUrl) { try { URL.revokeObjectURL(libDetailObjUrl) } catch { /* ignore */ } }
      libDetailObjUrl = null
    }

    function resetLibDetail() {
      libDetailReqSeq++
      if (libDetailState && libDetailState._richEditor) {
        releaseRichEditorHandle(libDetailState._richEditor)
        libDetailState._richEditor = null
      }
      libDetailState = null
      releaseLibDetailBlob()
    }

    /** 按 S.ui.libDetail 把笔记编辑态对齐到当前条目（首次打开或状态丢失时从数据重建）。 */
    function syncLibDetailState() {
      const d = S.ui.libDetail
      if (!d) { libDetailState = null; return false }
      if (d.kind !== 'note') { libDetailState = null; return true }
      if (libDetailState && libDetailState.kind === 'note' && libDetailState.id === d.id && (d.id || libDetailState.isNew)) return true
      const n = d.id ? S.data.notes.find(x => x.id === d.id) : null
      if (d.id && !n) { S.ui.libDetail = null; libDetailState = null; return false }
      const content = n && n.content !== undefined ? n.content : ''
      const doc = n && n.doc ? normalizeRichDoc(n.doc) : legacyContentToRichDoc(content)
      libDetailState = {
        kind: 'note',
        id: d.id,
        isNew: !d.id,
        title: n ? (n.title || '') : '',
        tags: n ? (n.tags || []).join(', ') : '',
        // 列表摘要里的 note.preview 是截断过的，没有全文时宁可留空也不拿它冒充全文。
        content,
        doc,
        mode: d.id ? 'read' : 'edit',   // 已有笔记先看渲染后的阅读视图；新建笔记直接进编辑
        baseUpdatedAt: n && n.updatedAt ? n.updatedAt : '',   // 乐观并发基线：保存时带回服务端比对
        dirty: false,
        error: '',
        saving: false,
        _richEditor: null,
      }
      return true
    }

    /** 批量打标签后，把当前打开的笔记草稿里的标签文本同步过来（调用前已 flush，不会覆盖未保存内容）。 */
    function syncLibDetailNoteTags(noteId, tags) {
      if (!libDetailState || libDetailState.kind !== 'note' || libDetailState.id !== noteId) return
      libDetailState.tags = (tags || []).join(', ')
    }

    function libDetailNoteIsBlank(st) {
      return st.isNew && !st.title.trim() && !st.content.trim() && !st.tags.trim() && (!st.doc || richDocIsEmpty(st.doc))
    }

    /** 保存当前笔记（新建则创建）。返回 false 表示失败，调用方应停留在原处。 */
    async function saveLibDetailNote({ silent = false } = {}) {
      const st = libDetailState
      if (!st || st.kind !== 'note' || !S.data.project) return true
      if (!st.dirty && !st.isNew) return true
      if (libDetailNoteIsBlank(st)) return true
      if (st.saving) return true
      const created = st.isNew
      const payload = {
        title: st.title.trim() || '未命名笔记',
        content: st.content,
        ...(st.doc ? { doc: st.doc } : {}),
        tags: st.tags.split(/[,，]/).map(s => s.trim()).filter(Boolean),
        ...(!created && st.baseUpdatedAt ? { baseUpdatedAt: st.baseUpdatedAt } : {}),
      }
      st.saving = true
      st.error = ''
      st.conflict = false
      try {
        let note
        if (created) {
          const r = await api(`/projects/${S.data.project.id}/notes`, { method: 'POST', body: payload })
          note = r.note
          S.data.notes.unshift(note)
          st.id = note.id
          st.isNew = false
          S.ui.libDetail = { kind: 'note', id: note.id }
        } else {
          const r = await api(`/projects/${S.data.project.id}/notes/${st.id}`, { method: 'PUT', body: payload })
          note = r.note
          const idx = S.data.notes.findIndex(n => n.id === st.id)
          if (idx >= 0) S.data.notes[idx] = r.note
          if (S.cache.noteFull && S.cache.noteFull[st.id]) S.cache.noteFull[st.id] = r.note
        }
        st.baseUpdatedAt = note && note.updatedAt ? note.updatedAt : st.baseUpdatedAt
        S.cache.noteFull = S.cache.noteFull || {}
        S.cache.noteFull[st.id] = note
        st.title = note.title || ''
        st.tags = (note.tags || []).join(', ')
        st.content = note.content !== undefined ? note.content : st.content
        st.doc = note.doc ? normalizeRichDoc(note.doc) : (st.doc || legacyContentToRichDoc(st.content))
        st.dirty = false
        if (!silent) toast(created ? '笔记已创建' : '笔记已保存')
        return true
      } catch (e) {
        st.error = e && e.name === 'AbortError' ? '保存超时，请重试' : e && e.message ? e.message : String(e)
        if (e && e.code === 'NOTE_CONFLICT') {
          st.conflict = true
          toast(st.error, 'err')
        }
        return false
      } finally {
        st.saving = false
      }
    }

    /** 冲突后「放弃我的修改、载入最新版本」：重新拉取这条笔记并重置编辑态。 */
    async function reloadLibDetailNoteFromServer() {
      const st = libDetailState
      if (!st || st.kind !== 'note' || !st.id || !S.data.project) return false
      try {
        const r = await api(`/projects/${S.data.project.id}/notes/${st.id}`)
        if (!r || !r.note) return false
        const note = r.note
        const i = S.data.notes.findIndex(n => n.id === note.id)
        if (i >= 0) S.data.notes[i] = { ...S.data.notes[i], ...note }
        S.cache.noteFull = S.cache.noteFull || {}
        S.cache.noteFull[note.id] = note
        if (libDetailState !== st) return true
        st.title = note.title || ''
        st.tags = (note.tags || []).join(', ')
        st.content = note.content !== undefined ? note.content : ''
        st.doc = note.doc ? normalizeRichDoc(note.doc) : legacyContentToRichDoc(st.content)
        st.baseUpdatedAt = note.updatedAt || ''
        st.conflict = false
        st.error = ''
        st.dirty = false
        if (st._richEditor) { try { st._richEditor.setDoc(st.doc) } catch { /* ignore */ } }
        refreshRegion('lib')
        return true
      } catch (e) { toast('载入最新笔记失败：' + (e.message || e), 'err'); return false }
    }

    /** 切换 / 关闭 / 切页签之前：把未保存的笔记草稿存掉；空白新笔记直接丢弃。 */
    async function flushLibDetailNote() {
      if (!libDetailState || libDetailState.kind !== 'note') return true
      if (!libDetailState.dirty && !libDetailState.isNew) return true
      if (libDetailNoteIsBlank(libDetailState)) return true
      const ok = await saveLibDetailNote({ silent: true })
      if (!ok) toast('当前笔记保存失败，仍停留在这一条：' + (libDetailState.error || ''), 'err')
      return ok
    }

    async function openLibDetail(kind, id, opts = {}) {
      if (!S.data.project) return
      const targetId = kind === 'note' ? (id || null) : id
      const cur = S.ui.libDetail
      if (cur && cur.kind === kind && cur.id === targetId) return
      if (!(await flushLibDetailNote())) return
      if (!S.data.project) return
      const pid = S.data.project.id
      const seq = ++libDetailReqSeq
      if (kind === 'note' && targetId) {
        const n = await ensureNoteFull(targetId)
        if (!n || seq !== libDetailReqSeq || !S.data.project || S.data.project.id !== pid) return
      } else if (kind === 'file') {
        if (!S.data.files.find(f => f.id === targetId)) return
      } else if (kind === 'ref') {
        if (!S.data.refs.find(r => r.key === targetId)) return
      }
      if (typeof closeNoteNavDrawer === 'function') closeNoteNavDrawer()
      releaseLibDetailBlob()
      libDetailState = null
      S.ui.libDetail = { kind, id: targetId }
      S.ui.libTab = libDetailTabOf(kind)
      syncLibDetailState()
      if (kind === 'note' && opts.edit && libDetailState) libDetailState.mode = 'edit'
      refreshRegion('lib')
      if (kind === 'note' && libDetailState && libDetailState.mode === 'edit') focusLibDetailNote(!targetId)
    }

    async function closeLibDetail() {
      if (!(await flushLibDetailNote())) return
      resetLibDetail()
      S.ui.libDetail = null
      refreshRegion('lib')
    }

    async function switchLibTab(k) {
      const nextTab = k === 'refs' ? 'refs' : 'notes'   // 只认「笔记」「引用」两个页签（旧的 files 偏好落回笔记）
      if (S.ui.libTab === nextTab) return
      if (!(await flushLibDetailNote())) return
      resetLibDetail()
      S.ui.libDetail = null
      S.ui.libTab = nextTab
      saveUiPrefs()
      refreshRegion('lib')
    }

    function focusLibDetailNote(focusTitle) {
      if (!rootEl) return
      const el = rootEl.querySelector(`[data-focus-key="${focusTitle ? 'lib-detail-title' : 'lib-detail-content'}"]`)
      if (!el) return
      try {
        el.focus({ preventScroll: true })
        if (focusTitle) el.setSelectionRange(el.value.length, el.value.length)
        else el.setSelectionRange(0, 0)
      } catch { /* ignore */ }
    }

    /** ① 笔记右栏空状态：三栏布局始终保留右侧阅读 / 编辑区，避免打开笔记时布局跳动。 */
    function renderNoteDetailEmpty() {
      return h('section', { class: 'wd-lib-detail wd-lib-detail-empty', 'aria-label': '笔记阅读与编辑' },
        h('div', { class: 'wd-empty wd-note-detail-empty' },
          ic('note', 26),
          h('div', { class: 'wd-note-detail-empty-t' }, '从中间选一条笔记'),
          h('div', { class: 'wd-note-detail-empty-s' }, '在右栏阅读、编辑、挂章节或生成摘要；也可以直接新建一条。'),
          h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openLibDetail('note', null) }, ic('plus', 13), '新建笔记'),
        ),
      )
    }

    function renderLibDetail(opts = {}) {
      if (!syncLibDetailState()) return null
      const d = S.ui.libDetail
      if (!d) return null
      const backLabel = opts.backLabel || '列表'
      if (d.kind === 'note') return renderNoteDetail(backLabel)
      if (d.kind === 'file') return renderFileDetail(d.id, backLabel)
      return renderRefDetail(d.id, backLabel)
    }

    /** 整理视图（资料库·笔记 → 整理）：详情在右栏里，右栏原本是「全部笔记」清单。 */
    function inOrganizeView() {
      return S.ui.mode === 'library' && S.ui.noteView === 'board'
    }

    /** 笔记已挂接的章节列表（标题用于页脚 / 行尾按钮的提示）。 */
    function linkedChapterTitles(noteId) {
      return flatten(S.data.outline || [])
        .filter(({ node }) => (node.noteIds || []).includes(noteId))
        .map(({ node }) => String(node.title || '').trim() || '未命名章节')
    }

    /** 把笔记挂到 / 移出指定章节（显式选择章节时调用；不依赖任何隐式的「当前章」）。 */
    function toggleNoteChapterById(noteId, chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) return
      const title = String(hit.node.title || '').trim() || '未命名章节'
      const ids = hit.node.noteIds || []
      const had = ids.includes(noteId)
      hit.node.noteIds = had ? ids.filter(x => x !== noteId) : [...ids, noteId]
      if (typeof boardPlanSyncAssociation === 'function') boardPlanSyncAssociation(hit.node, had ? [] : [noteId], had ? [noteId] : [])
      scheduleSave()
      refreshChapterView()
      toast(had ? `已从「${title}」移出（笔记保留）` : `已挂到「${title}」（不写入正文）`)
    }

    /** 「挂到章节…」菜单：列出大纲里的全部章节，已挂的带勾；点击切换挂接（可挂多章）。 */
    function noteChapterMenuItems(noteId) {
      const flat = flatten(S.data.outline || [])
      if (!flat.length) return [{ label: '还没有章节，先在大纲里新建章节', disabled: true }]
      return flat.map(({ node, depth }) => {
        const linked = (node.noteIds || []).includes(noteId)
        return {
          label: (depth ? '　'.repeat(Math.min(depth, 4)) + '↳ ' : '') + (String(node.title || '').trim() || '未命名章节'),
          checked: linked,
          icon: linked ? null : 'plus',
          onClick: () => toggleNoteChapterById(noteId, node.id),
        }
      })
    }

    /* —— 笔记：右侧阅读 / 编辑区 —— */

    function noteSourceHint(note) {
      if (!note || !note.source) return ''
      const desc = note.source.kind === 'zotero-annotation'
        ? `来自 Zotero 批注（条目 ${note.source.itemKey}${note.source.page ? '，第 ' + note.source.page + ' 页' : ''}）`
        : note.source.kind === 'zotero-note' ? `来自 Zotero 笔记（条目 ${note.source.itemKey}）`
          : note.source.kind === 'file-block' ? `来自文件 ${note.source.fileName || ''}${note.source.heading ? ' · ' + note.source.heading : ''}`
            : note.source.kind === 'image-file' ? `来自本机图片 ${note.source.fileName || ''}（图片本身 + 你写的说明）`
              : note.source.kind === 'local-file' ? `来自本机文件 ${note.source.fileName || ''}（${note.source.fileKind === 'docx' ? 'Word 已转为 Markdown' : '全文导入'}）` : ''
      const keep = note.source.kind === 'file-block' ? '再次从这份文件导入时会跳过已导入的段落，保留你的修改。'
        : note.source.kind === 'image-file' ? '图片笔记的图片和说明由你掌握，不会被覆盖。'
          : note.source.kind === 'local-file' ? '这是独立笔记，内容由你掌握，不会被覆盖。'
          : '重新导入 Zotero 时会保留你的修改。'
      return desc + (note.edited
        ? '；你已手动修改过这条笔记，' + keep
        : '；手动修改后，' + keep)
    }

    function noteReadMeta(note) {
      const bits = []
      const srcLabel = noteSourceLabel(note)
      if (srcLabel) bits.push(h('span', { class: 'wd-note-srcbadge', title: srcLabel }, srcLabel))
      if (noteAiSummaryText(note)) bits.push(h('span', { class: 'wd-badge wd-badge-accent', title: '卡片主行显示的是 AI 生成的内容摘要' }, 'AI 摘要'))
      if (noteAiSummaryStale(note)) bits.push(h('span', { class: 'wd-badge wd-badge-warn', title: '笔记内容在生成摘要后改过，可重新生成摘要' }, '摘要待更新'))
      bits.push(note && note.kind === 'zotero-annotation' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 批注')
        : note && note.kind === 'zotero-note' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 笔记')
          : note && note.kind === 'file-block' ? h('span', { class: 'wd-badge wd-badge-accent', title: (note.source && note.source.fileName) || '' }, '文件段落')
            : note && note.kind === 'image-note' ? h('span', { class: 'wd-badge wd-badge-accent', title: (note.source && note.source.fileName) || '' }, '图片')
              : note && note.source && note.source.kind === 'local-file' ? h('span', { class: 'wd-badge wd-badge-accent', title: (note.source && note.source.fileName) || '' }, '导入文档')
                : h('span', { class: 'wd-badge' }, '笔记'))
      if (isNoteTruncated(note)) bits.push(h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常'))
      if (note && note.edited) bits.push(h('span', { class: 'wd-badge wd-badge-warn', title: note.source && note.source.kind === 'file-block' ? '你手动修改过，再次从这份文件导入时会保留你的修改' : '你手动修改过，重新导入 Zotero 时会保留你的修改' }, '已修改'))
      for (const t of (note && note.tags) || []) bits.push(h('span', { class: 'wd-note-tag' }, '#' + t))
      if (note && note.updatedAt) bits.push(h('span', { class: 'wd-note-time' }, '更新于 ' + fmtTime(note.updatedAt)))
      return h('div', { class: 'wd-note-meta' }, bits)
    }

    function setNoteDetailMode(mode) {
      const st = libDetailState
      if (!st || st.kind !== 'note') return
      st.mode = mode
      refreshRegion('lib')
      if (mode === 'edit') focusLibDetailNote(!st.title.trim())
    }

    async function cancelNoteEdit() {
      const st = libDetailState
      if (!st || st.kind !== 'note') return
      if (st.dirty) {
        const ok = await confirmDialog({ title: '放弃修改？', message: '当前修改尚未保存，放弃后会恢复为上次保存的内容。', confirmText: '放弃修改', cancelText: '继续编辑', danger: true })
        if (!ok) return
      }
      if (st.isNew) {
        resetLibDetail()
        S.ui.libDetail = null
        refreshRegion('lib')
        return
      }
      const id = st.id
      libDetailState = null
      S.ui.libDetail = { kind: 'note', id }
      syncLibDetailState()
      refreshRegion('lib')
    }

    async function deleteNoteFromDetail() {
      const st = libDetailState
      if (!st || !st.id || !S.data.project) return
      const cur = S.data.notes.find(x => x.id === st.id)
      if (!cur) return
      const ok = await confirmDialog({ title: '删除笔记', message: `确定删除笔记「${cur.title}」吗？关联它的章节将自动解除关联。`, confirmText: '删除', danger: true })
      if (!ok) return
      try {
        const r = await api(`/projects/${S.data.project.id}/notes/${st.id}`, { method: 'DELETE' })
        S.data.notes = S.data.notes.filter(x => x.id !== st.id)
        if (r && Array.isArray(r.chapters)) { S.data.outline = r.chapters; markOutlineSynced() }
        if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        S.transient.noteSel.delete(st.id)
        resetLibDetail()
        S.ui.libDetail = null
        refreshChapterView()
        toast('笔记已删除（原数据已备份到项目 .trash 目录）')
      } catch (e) {
        st.error = e && e.message ? e.message : String(e)
        toast('删除失败：' + st.error, 'err')
      }
    }

    function renderNoteDetail(backLabel = '列表') {
      const st = libDetailState
      const note = st.id ? S.data.notes.find(n => n.id === st.id) : null
      return st.mode === 'edit' ? renderNoteEdit(st, note, backLabel) : renderNoteRead(st, note, backLabel)
    }

    function renderNoteRead(st, note, backLabel = '列表') {
      const zoteroSourced = note && note.source && (note.source.kind === 'zotero-annotation' || note.source.kind === 'zotero-note')
      const srcHint = noteSourceHint(note)
      const plainLen = note ? notePlainText(noteText(note)).length : 0
      const canAiSummary = !!(st.id && note && (plainLen >= 240 || noteAiSummaryText(note)))
      return h('div', { class: 'wd-lib-detail', 'data-detail-kind': 'note', 'data-mode': 'read' },
        h('div', { class: 'wd-lib-detail-head' },
          h('button', { class: 'wd-btn wd-btn-sm wd-lib-detail-back', onClick: () => closeLibDetail() }, ic('right', 12), backLabel),
          h('div', { class: 'wd-lib-detail-title', title: note ? noteCardLead(note, 90) : '' }, note ? noteCardLead(note, 90) : '未命名笔记'),
          h('button', { class: 'wd-iconbtn', title: '关闭', 'aria-label': '关闭笔记阅读', onClick: () => closeLibDetail() }, ic('close', 14)),
        ),
        h('div', { class: 'wd-lib-detail-body wd-scroll', 'data-scroll-key': 'lib-note-read' },
          noteReadMeta(note),
          isNoteTruncated(note) ? h('div', { class: 'wd-err-text', style: { margin: '0 0 10px' } }, '这条笔记在导入时只拿到一小段内容（可能被截断），内容不完整。可点击「在 Zotero 中打开」查看原文，或重新导入。') : null,
          isImageNote(note) ? buildNoteImage(note) : null,
          buildNoteRendered(st.content, st.doc),
          srcHint ? h('div', { class: 'wd-form-hint', style: { marginTop: '14px' } }, srcHint) : null,
        ),
        h('div', { class: 'wd-lib-detail-foot' },
          st.id ? h('button', { class: 'wd-btn wd-btn-danger', onClick: deleteNoteFromDetail }, '删除') : null,
          st.id ? (note && note.source && note.source.kind === 'file-block'
            ? h('button', { class: 'wd-btn', title: '在原文里定位这一段（黄色标记）', onClick: () => openSourceLocateModal(note) }, ic('file', 13), '回到原文')
            : note && note.source && note.source.kind === 'image-file'
              ? h('button', { class: 'wd-btn', title: '用系统默认程序打开原图', onClick: () => openExternal('file', note.source.fileId) }, ic('external', 13), '打开原图')
              : h('button', { class: 'wd-btn', onClick: () => openExternal('note', st.id) }, ic('external', 13), zoteroSourced ? '在 Zotero 中打开' : '用默认应用打开')) : null,
          h('span', { class: 'grow' }),
          st.id ? (() => {
            const titles = linkedChapterTitles(st.id)
            return h('button', {
              class: 'wd-btn',
              title: titles.length ? `已挂在：${titles.join('、')}。点击勾选 / 取消要挂的章节（不写入正文）` : '选择要挂的章节（不写入正文）',
              'aria-haspopup': 'menu',
              onClick: e => openMenu(e.currentTarget, noteChapterMenuItems(st.id), 'right'),
            }, ic(titles.length ? 'check' : 'plus', 13), titles.length ? `已挂 ${titles.length} 章 ▾` : '挂到章节…')
          })() : null,
          canAiSummary ? h('button', {
            class: 'wd-btn wd-btn-sm',
            disabled: noteSummaryBusy === st.id,
            title: '用 AI 为这条长笔记生成卡片小标题（只写摘要，不改正文；不会自动批量生成）',
            onClick: () => generateNoteSummary(st.id),
          }, ic('spark', 13), noteSummaryBusy === st.id ? '生成摘要中…' : noteAiSummaryText(note) ? '刷新 AI 摘要' : '生成 AI 摘要') : null,
          // 整理页只管挂接与顺序，不往正文里写东西
          st.id && !inOrganizeView() ? h('button', { class: 'wd-btn', title: '把整条笔记文字插入当前章节正文的光标处（光标不在正文时插到末尾）', onClick: () => insertNoteExcerpt(note || st, undefined) }, ic('note', 13), '插入笔记全文') : null,
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => setNoteDetailMode('edit') }, ic('pen', 13), '编辑'),
        ),
      )
    }

    function renderNoteEdit(st, note, backLabel = '列表') {
      const richAvail = typeof richEditorAvailable === 'function' && richEditorAvailable()
      if (!st.doc) st.doc = legacyContentToRichDoc(st.content)
      const titleInput = h('input', { class: 'wd-input', value: st.title, placeholder: '笔记标题', 'data-focus-key': 'lib-detail-title' })
      const tagsInput = h('input', { class: 'wd-input', value: st.tags, placeholder: '标签（用逗号分隔，可留空）', 'data-focus-key': 'lib-detail-tags' })
      const contentArea = richAvail ? null : h('textarea', { class: 'wd-textarea wd-lib-detail-text', placeholder: 'Markdown 笔记内容…', 'data-focus-key': 'lib-detail-content' })
      if (contentArea) contentArea.value = st.content
      const sourceHint = h('div', { class: 'wd-form-hint' })
      sourceHint.textContent = noteSourceHint(note)
      const warn = h('div', { class: 'wd-err-text' })
      if (isNoteTruncated(note)) {
        warn.textContent = '这条笔记在导入时只拿到一小段内容（可能被截断），内容不完整。可点击「在 Zotero 中打开」查看原文，或重新导入。'
      }
      const stateHint = h('span', { class: 'wd-form-hint' })
      const paintState = () => {
        if (st.error) { stateHint.className = 'wd-err-text'; stateHint.textContent = st.error; return }
        stateHint.className = 'wd-form-hint'
        stateHint.textContent = st.dirty ? '有未保存的修改（切换条目时自动保存）' : ''
      }
      paintState()
      const markDirty = () => {
        st.title = titleInput.value
        st.tags = tagsInput.value
        if (contentArea) st.content = contentArea.value
        if (!st.dirty || st.error) { st.dirty = true; st.error = ''; paintState() }
      }
      titleInput.addEventListener('input', markDirty)
      tagsInput.addEventListener('input', markDirty)
      if (contentArea) contentArea.addEventListener('input', markDirty)

      const saveNow = async () => {
        if (st._richEditor) {
          st.doc = st._richEditor.getDoc()
          st.content = richDocToMarkdown(st.doc)
        }
        const ok = await saveLibDetailNote()
        if (!ok) { paintState(); return }
        if (libDetailState) {
          libDetailState.mode = 'read'
          libDetailState.dirty = false
          libDetailState._richEditor = null
        }
        refreshRegion('lib')
      }
      const onKey = e => {
        const mod = e.metaKey || e.ctrlKey
        const key = String(e.key || '').toLowerCase()
        if (mod && !e.altKey && !e.shiftKey && key === 's') {
          e.preventDefault()
          e.stopPropagation()
          saveNow()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          cancelNoteEdit()
        }
      }
      titleInput.addEventListener('keydown', onKey)
      tagsInput.addEventListener('keydown', onKey)
      if (contentArea) contentArea.addEventListener('keydown', onKey)

      const saveBtn = h('button', { class: 'wd-btn wd-btn-primary' }, st.isNew ? '创建笔记' : '保存')
      saveBtn.addEventListener('click', saveNow)
      const zoteroSourced = note && note.source && (note.source.kind === 'zotero-annotation' || note.source.kind === 'zotero-note')

      const footer = [
        st.id ? h('button', { class: 'wd-btn wd-btn-danger', onClick: deleteNoteFromDetail }, '删除') : null,
        st.id ? (note && note.source && note.source.kind === 'file-block'
          ? h('button', { class: 'wd-btn', title: '在原文里定位这一段（黄色标记）', onClick: () => openSourceLocateModal(note) }, ic('file', 13), '回到原文')
          : note && note.source && note.source.kind === 'image-file'
            ? h('button', { class: 'wd-btn', title: '用系统默认程序打开原图', onClick: () => openExternal('file', note.source.fileId) }, ic('external', 13), '打开原图')
            : h('button', { class: 'wd-btn', onClick: () => openExternal('note', st.id) }, ic('external', 13), zoteroSourced ? '在 Zotero 中打开' : '用默认应用打开')) : null,
        h('span', { class: 'grow' }),
        stateHint,
        st.conflict ? h('button', { class: 'wd-btn', title: '放弃我的未保存修改，重新载入服务端的最新版本', onClick: () => reloadLibDetailNoteFromServer() }, '载入最新版本') : null,
        h('button', { class: 'wd-btn', onClick: cancelNoteEdit }, st.isNew ? '取消' : '完成'),
        saveBtn,
      ]

      const editorMount = richAvail ? h('div', { class: 'wd-rich-editor wd-lib-detail-editor' }) : null
      const richTools = richAvail ? buildRichNoteToolbar(st, {}) : null
      const richBox = richAvail ? h('div', { class: 'wd-rich-box' }, richTools.el, editorMount) : null
      if (richTools) richTools.paint()

      // DOM 插入后再挂载 ProseMirror；refreshRegion('lib') 会整体重建详情区。
      if (richAvail) {
        setTimeout(() => {
          if (!rootEl || !rootEl.contains(editorMount) || libDetailState !== st || st.mode !== 'edit') return
          if (st._richEditor) { releaseRichEditorHandle(st._richEditor); st._richEditor = null }
          const handle = mountRichEditor(editorMount, {
            doc: st.doc,
            onChange: nextDoc => {
              st.doc = nextDoc
              st.content = richDocToMarkdown(nextDoc)
              markDirty()
              if (richTools) richTools.paint()
            },
            onSelectionChange: () => { if (richTools) richTools.paint() },
            onSave: () => { saveNow() },
            onEscape: () => { cancelNoteEdit() },
          })
          if (handle) {
            st._richEditor = handle
            if (richTools) richTools.paint()
            if (st.title.trim()) handle.focus()
          } else {
            // 极端情况（打包缺失 / 挂载失败）：退回纯文本编辑，保证笔记仍可修改。
            const ta = h('textarea', { class: 'wd-textarea wd-lib-detail-text', placeholder: 'Markdown 笔记内容…', 'data-focus-key': 'lib-detail-content' })
            ta.value = st.content
            ta.addEventListener('input', () => { st.content = ta.value; st.doc = markdownToRichDoc(ta.value); markDirty() })
            ta.addEventListener('keydown', onKey)
            editorMount.appendChild(ta)
          }
        }, 0)
      }

      return h('div', { class: 'wd-lib-detail', 'data-detail-kind': 'note', 'data-mode': 'edit' },
        h('div', { class: 'wd-lib-detail-head' },
          h('button', { class: 'wd-btn wd-btn-sm wd-lib-detail-back', onClick: () => closeLibDetail() }, ic('right', 12), backLabel),
          h('div', { class: 'wd-lib-detail-title' }, st.isNew ? '新建笔记' : '编辑笔记'),
          h('button', { class: 'wd-iconbtn', title: '关闭', 'aria-label': '关闭笔记编辑', onClick: () => closeLibDetail() }, ic('close', 14)),
        ),
        h('div', { class: 'wd-lib-detail-body col' },
          isImageNote(note) ? h('div', { class: 'wd-form-row' }, h('label', null, '图片'), buildNoteImage(note, 'wd-note-image-edit')) : null,
          h('div', { class: 'wd-form-row' }, h('label', null, '标题'), titleInput),
          h('div', { class: 'wd-form-row' }, h('label', null, '标签'), tagsInput),
          h('div', { class: 'wd-form-row wd-lib-detail-grow' }, h('label', null, isImageNote(note) ? '说明（Markdown，可留空）' : '正文'), richAvail ? richBox : contentArea),
          !richAvail && noteLooksHtml(st.content) ? h('div', { class: 'wd-form-hint' }, '这条笔记存的是 Zotero 的 HTML 原文（旧版导入）；保存后回到阅读视图会按排版显示。重新从 Zotero 导入一次，正文会规范成轻 Markdown。') : null,
          warn, sourceHint,
        ),
        h('div', { class: 'wd-lib-detail-foot' }, footer),
      )
    }

    /* —— 资料：右侧预览 —— */

    function renderFileDetail(fileId, backLabel = '列表') {
      const file = S.data.files.find(f => f.id === fileId)
      if (!file) { S.ui.libDetail = null; return null }
      const body = h('div', { class: 'wd-lib-detail-body col' })
      const stateHint = h('span', { class: 'wd-form-hint' })
      const state = { error: '' }
      const paintState = () => {
        if (state.error) { stateHint.className = 'wd-err-text'; stateHint.textContent = state.error }
        else { stateHint.className = 'wd-form-hint'; stateHint.textContent = '' }
      }
      const seq = libDetailReqSeq
      if (file.kind === 'image') {
        const wrap = h('div', { class: 'wd-mediawrap wd-lib-detail-media' }, '加载图片中…')
        body.appendChild(wrap)
        if (libDetailObjUrl) {
          wrap.innerHTML = ''
          wrap.appendChild(h('img', { src: libDetailObjUrl, alt: file.name }))
        } else {
          api(`/projects/${S.data.project.id}/files/${file.id}/raw`, { raw: true })
            .then(res => res.blob())
            .then(blob => {
              if (seq !== libDetailReqSeq || !isActiveLibDetail('file', file.id)) return
              releaseLibDetailBlob()
              libDetailObjUrl = URL.createObjectURL(blob)
              wrap.innerHTML = ''
              wrap.appendChild(h('img', { src: libDetailObjUrl, alt: file.name }))
            })
            .catch(e => { wrap.textContent = '图片加载失败：' + e.message })
        }
      } else if (file.kind === 'audio') {
        const wrap = h('div', { class: 'wd-mediawrap wd-lib-detail-media' })
        wrap.appendChild(h('audio', { controls: true, preload: 'metadata', src: fileRawUrl(file) }))
        body.appendChild(wrap)
      } else if (file.kind === 'video') {
        const wrap = h('div', { class: 'wd-mediawrap wd-lib-detail-media' })
        wrap.appendChild(h('video', { controls: true, preload: 'metadata', src: fileRawUrl(file) }))
        body.appendChild(wrap)
      } else if (file.kind === 'pdf') {
        body.classList.add('wd-no-scroll')
        body.appendChild(h('iframe', { class: 'wd-pdfwrap wd-pdfwrap-full', src: fileRawUrl(file), title: file.name }))
        if (file.hasText || file.text) {
          body.appendChild(h('div', { class: 'wd-form-hint wd-lib-detail-fixed' }, '已提取 PDF 文字，可用于导入章节大纲；如需完整阅读或批注，请点击「用默认应用打开」。'))
        }
      } else if (file.kind === 'docx' || file.kind === 'markdown' || file.kind === 'txt' || file.kind === 'doc' || file.hasText || file.text) {
        const hasText = Boolean(file.hasText || file.text)
        body.appendChild(h('div', { class: 'wd-form-hint wd-lib-detail-fixed' },
          hasText ? `已提取的可编辑文字（${fmtSize(file.size)}）—— 可用于导入大纲或复制片段到笔记：` : `文件类型：${kindLabel(file.kind)}（未提取文字，可用默认应用打开查看）`))
        const cached = S.cache.fileText ? S.cache.fileText[file.id] : undefined
        const pre = h('pre', { class: 'wd-filepre wd-filepre-full' }, file.text || (cached !== undefined ? (cached || '（无文字内容）') : (hasText ? '加载文字中…' : '（无文字内容）')))
        body.appendChild(pre)
        if (!file.text && cached === undefined && hasText) {
          api(`/projects/${S.data.project.id}/files/${file.id}/text`)
            .then(r => {
              const txt = r.text || ''
              S.cache.fileText = S.cache.fileText || {}
              S.cache.fileText[file.id] = txt
              pre.textContent = txt || '（无文字内容）'
            })
            .catch(e => { pre.textContent = '读取文字失败：' + e.message })
        }
      } else {
        body.appendChild(h('div', { class: 'wd-form-hint wd-lib-detail-fixed' }, `文件类型：${kindLabel(file.kind)}（${fmtSize(file.size)}），不支持内置预览，请点击「用默认应用打开」查看。`))
      }

      const canOutline = file.kind === 'docx' || file.kind === 'markdown' || file.kind === 'txt' || (file.kind === 'pdf' && Boolean(file.hasText || file.text))
      const footer = [
        h('button', { class: 'wd-btn wd-btn-danger', onClick: async () => {
          const ok = await confirmDialog({ title: '删除资料', message: `确定删除资料「${file.name}」吗？`, confirmText: '删除', danger: true })
          if (!ok) return
          try {
            const r = await api(`/projects/${S.data.project.id}/files/${file.id}`, { method: 'DELETE' })
            S.data.files = S.data.files.filter(f => f.id !== file.id)
            if (r && Array.isArray(r.chapters)) { S.data.outline = r.chapters; markOutlineSynced() }
            if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
            S.transient.fileSel.delete(file.id)
            resetLibDetail()
            S.ui.libDetail = null
            refreshChapterView()
            toast('资料已删除（原文件已备份到项目 .trash 目录）')
          } catch (e) {
            state.error = e && e.message ? e.message : String(e)
            paintState()
          }
        } }, '删除'),
        h('span', { class: 'grow' }),
        stateHint,
        canOutline ? h('button', { class: 'wd-btn', onClick: async () => {
          try {
            if (!(await flushSave())) { state.error = '当前大纲尚未保存成功，请先处理保存问题'; paintState(); return }
            const r = await api(`/projects/${S.data.project.id}/outline/import`, { method: 'POST', body: { fileId: file.id, mode: S.data.outline.length ? 'append' : 'replace', baseRevision: S.data.outlineRevision } })
            S.data.outline = r.chapters
            markOutlineSynced()
            if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
            setSaveState('saved')
            resetLibDetail()
            S.ui.libDetail = null
            refreshChapterView()
            toast(`已从资料导入 ${r.imported} 个章节`)
          } catch (e) {
            state.error = e && e.message ? e.message : String(e)
            paintState()
            if (e && e.code === 'OUTLINE_CONFLICT') { try { const latest = await api(`/projects/${S.data.project.id}/outline`); S.data.outline = latest.chapters || []; S.data.outlineRevision = latest.revision || 0; markOutlineSynced(); refreshChapterView() } catch { /* ignore */ } }
          }
        } }, '导入为章节大纲') : null,
        h('button', { class: 'wd-btn', onClick: () => openExternal('file', file.id) }, ic('external', 13), '用默认应用打开'),
      ]

      return h('div', { class: 'wd-lib-detail', 'data-detail-kind': 'file' },
        h('div', { class: 'wd-lib-detail-head' },
          h('button', { class: 'wd-btn wd-btn-sm wd-lib-detail-back', onClick: () => closeLibDetail() }, ic('right', 12), backLabel),
          h('div', { class: 'wd-lib-detail-title', title: file.relPath || file.name }, file.name),
          h('button', { class: 'wd-iconbtn', title: '关闭（Esc）', 'aria-label': '关闭资料预览', onClick: () => closeLibDetail() }, ic('close', 14)),
        ),
        body,
        h('div', { class: 'wd-lib-detail-foot' }, footer),
      )
    }

    /* —— 文献：右侧详情 —— */

    function renderRefDetail(refKey, backLabel = '列表') {
      const ref = S.data.refs.find(r => r.key === refKey)
      if (!ref) { S.ui.libDetail = null; return null }
      const authors = (ref.creators || []).map(c => (c.lastName && c.firstName ? `${c.lastName} ${c.firstName}` : c.lastName || c.name || c.firstName || '')).filter(Boolean).join('; ')
      const row = (k, v) => (v ? h('div', { class: 'row' }, h('span', { class: 'k' }, k), String(v)) : null)
      return h('div', { class: 'wd-lib-detail', 'data-detail-kind': 'ref' },
        h('div', { class: 'wd-lib-detail-head' },
          h('button', { class: 'wd-btn wd-btn-sm wd-lib-detail-back', onClick: () => closeLibDetail() }, ic('right', 12), backLabel),
          h('div', { class: 'wd-lib-detail-title' }, '文献详情'),
          h('button', { class: 'wd-iconbtn', title: '关闭（Esc）', 'aria-label': '关闭文献详情', onClick: () => closeLibDetail() }, ic('close', 14)),
        ),
        h('div', { class: 'wd-lib-detail-body wd-refdetail' },
          row('标题：', ref.title),
          row('作者：', authors),
          row('年份：', fmtRefDate(ref.date)),
          row('来源：', ref.publication || ref.publisher),
          row('卷期页：', [ref.volume, ref.issue, ref.pages].filter(Boolean).join(' / ')),
          row('类型：', refTypeLabel(ref.itemType)),
          row('DOI：', ref.DOI),
          row('Zotero 键：', ref.key),
          row('标签：', (ref.tags || []).join('；')),
          ref.abstractNote ? h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'k' }, '摘要：'), h('div', null, ref.abstractNote)) : null,
        ),
        h('div', { class: 'wd-lib-detail-foot' },
          h('span', { class: 'grow' }),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => openExternal('ref', ref.key) }, ic('external', 13), '在 Zotero 中打开'),
        ),
      )
    }