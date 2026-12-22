/* ───────────────────────── render: library detail pane (右侧阅读 / 编辑) ───────────────────────── */

    /*
     * 素材页三栏布局的右栏：左栏是分类导航，中栏是紧凑的条目列表（几百条笔记也能快速扫读、批量勾选），右栏是当前条目的
     * 阅读 / 编辑区。点列表条目只换右栏内容，不再弹居中模态窗，因此可以快速连续切换条目。
     * 未保存的笔记草稿放在模块级 libDetailState 里：refreshRegion('lib') 会整体重建列表与详情 DOM，
     * 草稿必须活在 DOM 之外；切换条目 / 切换页签 / 关闭详情时先自动保存，保存失败则停留在原处。
     */

    let libDetailState = null   // { kind: 'note', id, isNew, title, tags, content, dirty, error, saving }
    let libDetailObjUrl = null  // 图片预览的 blob URL（切走 / 关闭时 revoke）
    let libDetailReqSeq = 0     // 异步加载序号：慢响应回来时若已切到别的条目就丢弃

    /** 详情对应的页签：文献落「文献」；本机文件落「资料」；Zotero 批注落「批注」；其余笔记落「笔记」。 */
    function libDetailTabOf(kind, id) {
      if (kind === 'ref') return 'refs'
      if (kind === 'file') return 'files'
      if (kind === 'chat') return 'chats'
      if (kind === 'note' && id) {
        const n = (S.data.notes || []).find(x => x.id === id)
        if (n && typeof isAnnotationNote === 'function' && isAnnotationNote(n)) return 'annos'
      }
      return 'notes'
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
        mode: 'edit',   // 笔记详情即就地编辑（不再有阅读 / 编辑两态）；mode 字段保留仅为兼容旧引用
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
    /** 新建成功：只刷新清单与左栏（不重建详情区，避免输入焦点 / 光标丢失）。 */
    function refreshDetailAfterCreate() {
      if (typeof libListRefresh === 'function') { try { libListRefresh() } catch { /* ignore */ } }
      if (typeof libNavRefresh === 'function') { try { libNavRefresh() } catch { /* ignore */ } }
    }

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
      let didCreate = false
      try {
        let note
        if (created) {
          const r = await api(`/projects/${S.data.project.id}/notes`, { method: 'POST', body: payload })
          note = r.note
          S.data.notes.unshift(note)
          st.id = note.id
          st.isNew = false
          S.ui.libDetail = { kind: 'note', id: note.id }
          didCreate = true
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
        if (didCreate) {
          if (Array.isArray(libDetailState._postCreateBtns)) for (const b of libDetailState._postCreateBtns) b.style.display = ''
          refreshDetailAfterCreate()
        }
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
      if (cur && cur.kind === kind && cur.id === targetId) {
        // 已选中的同一条：若详情正被停靠的助手挡住，再点一次也要把它让出来
        if (typeof assistantV2YieldDockForPane === 'function' && assistantV2YieldDockForPane()) refreshRegion('lib')
        return
      }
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
      // 助手停靠右轨时让位，否则详情会被助手栏挡住（看起来像点了没反应）
      if (typeof assistantV2YieldDockForPane === 'function') assistantV2YieldDockForPane()
      releaseLibDetailBlob()
      libDetailState = null
      const nextTab = libDetailTabOf(kind, targetId)
      if (S.ui.libTab !== nextTab) {
        S.ui.noteFilter = ''
        S.ui.noteColorFilter = ''
        if (typeof resetNoteSearch === 'function') resetNoteSearch()
      }
      S.ui.libDetail = { kind, id: targetId }
      S.ui.libTab = nextTab
      // 打开详情时若右栏被收起，自动展开（保持三栏统一的「有内容即出现」）
      if (S.ui.rightOpen === false) { S.ui.rightOpen = true; if (typeof panePrefs === 'object' && panePrefs) panePrefs.right = true }
      syncLibDetailState()
      refreshRegion('lib')
      if (kind === 'note' && libDetailState && libDetailState.isNew) focusLibDetailNote(true)
    }

    async function closeLibDetail() {
      if (!(await flushLibDetailNote())) return
      resetLibDetail()
      S.ui.libDetail = null
      refreshRegion('lib')
    }

    async function switchLibTab(k) {
      const nextTab = k === 'refs' ? 'refs' : k === 'annos' ? 'annos' : k === 'files' ? 'files' : k === 'chats' ? 'chats' : 'notes'   // 只认「笔记」「批注」「文献」「资料」「对话」五个页签
      const onBoard = S.ui.mode === 'library' && S.ui.noteView === 'board'
      if (S.ui.libTab === nextTab && !onBoard) return
      if (!(await flushLibDetailNote())) return
      resetLibDetail()
      S.ui.libDetail = null
      S.ui.libTab = nextTab
      // ① 四个页签共用同一套左栏开关偏好
      const navOn = S.ui.leftOpen !== false
      S.ui.noteNavOpen = navOn
      S.ui.refNavOpen = navOn
      if (nextTab !== 'notes' && S.transient.noteSelectMode) { S.transient.noteSelectMode = false; S.transient.noteSel.clear() }
      if (nextTab !== 'annos' && S.transient.annoSelectMode) { S.transient.annoSelectMode = false; if (S.transient.annoSel && S.transient.annoSel.clear) S.transient.annoSel.clear() }
      // 在 ② 大纲里点子页签 = 回到 ① 素材的对应页签（否则顶栏还停在「大纲」而内容已经变成文献 / 资料 / 批注）
      if (onBoard) S.ui.noteView = 'list'
      // 三个页签各有自己的筛选语义：切换时清掉共用的关键词 / 颜色，避免把笔记筛选带进批注或反过来
      S.ui.noteFilter = ''
      S.ui.noteColorFilter = ''
      if (typeof resetNoteSearch === 'function') resetNoteSearch()
      saveUiPrefs()
      // 从 ② 大纲点回子页签时顶栏段位也要跟着回到 ①，必须整页重绘（只刷 lib region 顶栏会停留在大纲）
      if (onBoard && typeof render === 'function') { render(); return }
      refreshRegion('lib')
      // 切到文献页签时补一次概览（若后台准备还没跑过；20 秒内的重复调用会自行去重）
      if ((nextTab === 'refs' || nextTab === 'files') && typeof fulltextSchedulePrepare === 'function') { try { fulltextSchedulePrepare({ delayMs: 300 }) } catch { /* ignore */ } }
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
        emptyState({ icon: 'note', title: '从中间选一条笔记', hint: '在右栏阅读、编辑、挂章节或生成摘要；也可以直接新建一条。', block: true, action: h('button', { class: 'wd-btn wd-btn-sm', onClick: () => openLibDetail('note', null) }, ic('plus', 13), '新建笔记') }),
      )
    }

    /** 文献右栏空状态：三栏布局始终保留右侧文献详情区。 */
    function renderRefDetailEmpty() {
      return h('section', { class: 'wd-lib-detail wd-lib-detail-empty', 'aria-label': '文献详情' },
        emptyState({ icon: 'book', title: '从中间选一篇文献', hint: '在右栏查看元数据、摘要、标签、所属 Zotero 集合与附件全文；也可以直接打开 Zotero。', block: true }),
      )
    }

    /** 资料右栏空状态：三栏布局始终保留右侧资料预览区。 */
    function renderFileDetailEmpty() {
      return h('section', { class: 'wd-lib-detail wd-lib-detail-empty', 'aria-label': '资料详情' },
        emptyState({ icon: 'folder', title: '从中间选一份资料', hint: '在右栏预览文字或表格；可整份导入为笔记、挑选段落、导入为章节大纲，或用默认应用打开。', block: true }),
      )
    }

    /** ① 批注右栏空状态：说明批注的定位，不提供「新建」（批注只来自 Zotero）。 */
    function renderAnnoDetailEmpty() {
      return h('section', { class: 'wd-lib-detail wd-lib-detail-empty', 'aria-label': '批注阅读' },
        emptyState({ icon: 'comment', title: '从中间选一条批注', hint: '在右栏查看原文、来源与页码；需要用于写作时，点「转为笔记」提炼成自己的判断。', block: true }),
      )
    }

    function renderLibDetail(opts = {}) {
      if (!syncLibDetailState()) return null
      const d = S.ui.libDetail
      if (!d) return null
      const backLabel = opts.backLabel || '列表'
      if (d.kind === 'chat') return typeof renderChatDetail === 'function' ? renderChatDetail(d.id) : null
      if (d.kind === 'note') {
        const note = d.id ? (S.data.notes || []).find(n => n.id === d.id) : null
        if (note && typeof isAnnotationNote === 'function' && isAnnotationNote(note)) return renderAnnotationDetail(backLabel, note)
        return renderNoteDetail(backLabel)
      }
      if (d.kind === 'file') return renderFileDetail(d.id, backLabel)
      return renderRefDetail(d.id, backLabel)
    }

    /** ② 大纲右栏：详情在右栏里，右栏原本是「全部笔记」清单。 */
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
      if (note.source.kind === 'ai-chat') {
        const src = note.source || {}
        const mode = src.scope && src.scope.mode ? ({ body: '全稿', chapter: '章节', outline: '大纲', library: '素材', notes: '笔记' }[src.scope.mode] || src.scope.mode) : '对话'
        return `来自 AI 助手对话（${mode}${src.model ? ' · ' + src.model : ''}${src.savedAt ? ' · ' + String(src.savedAt).slice(0, 16).replace('T', ' ') : ''}）；AI 回答仅供参考，不是文献来源，不参与 Word 导出与引文检查`
      }
      const desc = note.source.kind === 'zotero-annotation'
        ? `来自 Zotero 批注（条目 ${note.source.itemKey}${note.source.page ? '，第 ' + note.source.page + ' 页' : ''}）`
        : note.source.kind === 'zotero-note' ? `来自 Zotero 笔记（条目 ${note.source.itemKey}）`
          : note.source.kind === 'file-block' ? `来自文件 ${note.source.fileName || ''}${note.source.heading ? ' · ' + note.source.heading : ''}`
            : note.source.kind === 'image-file' ? `来自本机图片 ${note.source.fileName || ''}（图片本身 + 你写的说明）`
              : note.source.kind === 'local-file' ? `来自资料 ${note.source.fileName || ''}（${note.source.fileKind === 'docx' ? 'Word 已转为 Markdown' : '全文导入'}）` : ''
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
      if (note && note.fromAnnotationId) bits.push(h('span', { class: 'wd-badge wd-badge-accent', title: '这条笔记由一条 Zotero 批注提炼而来；原文已作为引文带入' }, '由批注提炼'))
      if (noteAiSummaryText(note)) bits.push(h('span', { class: 'wd-badge wd-badge-accent', title: '卡片主行显示的是 AI 生成的内容摘要' }, 'AI 摘要'))
      if (noteAiSummaryStale(note)) bits.push(h('span', { class: 'wd-badge wd-badge-warn', title: '笔记内容在生成摘要后改过，可重新生成摘要' }, '摘要待更新'))
      if (noteAiKeypoints(note).length) bits.push(h('span', { class: 'wd-badge wd-badge-accent', title: '已生成 AI 要点（独立字段，不覆盖正文）' }, 'AI 要点'))
      if (noteAiKeypointsStale(note)) bits.push(h('span', { class: 'wd-badge wd-badge-warn', title: '笔记内容在生成要点后改过，可重新提炼要点' }, '要点待更新'))
      bits.push(note && note.kind === 'zotero-annotation' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 批注')
        : note && note.kind === 'zotero-note' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 笔记')
          : note && note.kind === 'file-block' ? h('span', { class: 'wd-badge wd-badge-accent', title: (note.source && note.source.fileName) || '' }, '文件段落')
            : note && note.kind === 'image-note' ? h('span', { class: 'wd-badge wd-badge-accent', title: (note.source && note.source.fileName) || '' }, '图片')
              : note && note.kind === 'ai-chat' ? h('span', { class: 'wd-badge wd-badge-accent', title: `AI 对话记录${note.source && note.source.model ? ' · ' + note.source.model : ''}` }, 'AI 对话')
                : note && note.source && note.source.kind === 'local-file' ? h('span', { class: 'wd-badge wd-badge-accent', title: (note.source && note.source.fileName) || '' }, '导入文档')
                : h('span', { class: 'wd-badge' }, '笔记'))
      if (isNoteTruncated(note)) bits.push(h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常'))
      if (note && note.edited) bits.push(h('span', { class: 'wd-badge wd-badge-warn', title: note.source && note.source.kind === 'file-block' ? '你手动修改过，再次从这份文件导入时会保留你的修改' : '你手动修改过，重新导入 Zotero 时会保留你的修改' }, '已修改'))
      for (const t of (note && note.tags) || []) bits.push(h('span', { class: 'wd-note-tag' }, '#' + t))
      if (note && note.updatedAt) bits.push(h('span', { class: 'wd-note-time' }, '更新于 ' + fmtTime(note.updatedAt)))
      return h('div', { class: 'wd-note-meta' }, bits)
    }

    /** #16 AI 对话笔记：详情页展示来源、上下文范围、模型与保存时间（只读）。 */
    function noteAiChatSourceBlock(note) {
      if (!note || note.kind !== 'ai-chat') return null
      const src = note.source && typeof note.source === 'object' ? note.source : {}
      const scope = src.scope && typeof src.scope === 'object' ? src.scope : {}
      const modeLabel = { body: '全稿', chapter: '当前章节', outline: '大纲与规划', library: '素材 / 笔记', notes: '笔记检索' }[scope.mode] || scope.mode || '未知范围'
      const refs = Array.isArray(src.contextRefs) ? src.contextRefs : []
      const refNode = r => {
        const kindLabel = r.kind === 'chapter' ? '章节' : r.kind === 'note' ? '笔记' : r.kind === 'project' ? '项目' : r.kind || '上下文'
        const label = String(r.label || r.id || '').trim() || kindLabel
        const canOpen = (r.kind === 'chapter' && r.id) || (r.kind === 'note' && r.id && typeof openLibDetail === 'function')
        const onClick = () => {
          try {
            if (r.kind === 'note' && r.id) { if (typeof openLibDetail === 'function') openLibDetail('note', r.id) }
            else if (r.kind === 'chapter' && r.id) {
              if (S.ui.mode === 'body' && typeof bodyJumpTo === 'function') bodyJumpTo(r.id)
              else if (typeof selectChapter === 'function') selectChapter(r.id)
            }
          } catch { /* ignore */ }
        }
        return canOpen
          ? h('button', { class: 'wd-note-ai-ref', type: 'button', title: `打开${kindLabel}：${label}`, onClick }, `${kindLabel} · ${label}`)
          : h('span', { class: 'wd-note-ai-ref' }, `${kindLabel} · ${label}`)
      }
      const rows = []
      rows.push(h('div', { class: 'wd-note-ai-row' }, h('span', { class: 'k' }, '上下文范围'), h('span', { class: 'v' }, modeLabel)))
      if (src.model) rows.push(h('div', { class: 'wd-note-ai-row' }, h('span', { class: 'k' }, '模型'), h('span', { class: 'v' }, String(src.model))))
      if (src.savedAt) rows.push(h('div', { class: 'wd-note-ai-row' }, h('span', { class: 'k' }, '保存时间'), h('span', { class: 'v' }, fmtTime(src.savedAt) || String(src.savedAt))))
      if (refs.length) rows.push(h('div', { class: 'wd-note-ai-row' }, h('span', { class: 'k' }, '参考'), h('span', { class: 'v wd-note-ai-refs' }, ...refs.map(refNode))))
      return h('details', { class: 'wd-note-ai-src', dataset: { aiChatSource: '1' } },
        h('summary', null, ic('spark', 11), ' AI 对话来源与上下文'),
        h('div', { class: 'wd-note-ai-src-body' }, ...rows,
          h('div', { class: 'wd-note-ai-src-note' }, 'AI 回答不是文献来源；可检索、打标签、归到章节，但不参与 Word 导出与引文检查。'),
        ),
      )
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

    /* —— P8：Zotero 内嵌截图 / Referred in 回链 ——
     * 导入后的笔记正文里，Zotero 的截图只剩 `[图片批注 · p.N]`、回链只剩一行文字。
     * 打开右栏时按需向服务端要一次原始笔记里的截图清单与回链（结果按笔记 + 更新时间缓存），
     * 截图在正文上方排成一条「按原文顺序」的缩略图带（点开看大图 / 大图里可跳 Zotero），
     * 回链在正文下方排成「被引用于」一行行 Zotero 跳转胶囊。Zotero 不可用时静默跳过。 */
    const zoteroMediaMemo = new Map()    // noteId@updatedAt -> Promise（在途 / 失败前）
    const zoteroMediaReady = new Map()   // noteId@updatedAt -> 已取回的媒体数据（同步可读，打开详情即命中）
    const zoteroPrefetchPending = []
    let zoteroPrefetchTimer = 0
    let zoteroPrefetchBusy = 0
    let zoteroMediaPid = ''

    function noteHasZoteroMedia(note, content) {
      const src = (note && note.source) || {}
      // P9：Zotero 来源的笔记一律取一次媒体数据——即使没有截图占位符，行内引文也能变成回链
      return src.kind === 'zotero-note' || src.kind === 'zotero-annotation' || src.kind === 'zotero'
    }

    function noteWantsZoteroMedia(note) {
      if (!note || !note.id || !noteHasZoteroMedia(note)) return false
      return note.kind !== 'image-note' && note.kind !== 'ai-chat'
    }

    function zoteroMediaKeyOf(noteId, stamp) { return noteId + '@' + (stamp || '') }

    function zoteroMediaSyncPid() {
      const pid = (S.data.project && S.data.project.id) || ''
      if (pid !== zoteroMediaPid) {
        zoteroMediaPid = pid
        zoteroMediaMemo.clear()
        zoteroMediaReady.clear()
        zoteroPrefetchPending.length = 0
      }
    }

    /** 打开详情前先看有没有已经取回的数据——有的话当帧直接画出截图，不等网络。 */
    function noteZoteroMediaCached(note) {
      if (!note || !note.id) return null
      zoteroMediaSyncPid()
      return zoteroMediaReady.get(zoteroMediaKeyOf(note.id, note.updatedAt)) || null
    }

    function fetchNoteZoteroMedia(noteId, stamp) {
      zoteroMediaSyncPid()
      if (!S.data.project) return Promise.resolve(null)
      const key = zoteroMediaKeyOf(noteId, stamp)
      if (zoteroMediaReady.has(key)) return Promise.resolve(zoteroMediaReady.get(key))
      if (!zoteroMediaMemo.has(key)) {
        const p = api(`/projects/${S.data.project.id}/notes/${noteId}/zotero-media`).then(data => {
          if (data) {
            zoteroMediaReady.set(key, data)
            if (zoteroMediaReady.size > 200) {
              const first = zoteroMediaReady.keys().next()
              if (!first.done) zoteroMediaReady.delete(first.value)
            }
          }
          return data
        }).catch(() => null)
        zoteroMediaMemo.set(key, p)
        // 失败 / 返回空不永久缓存，下次打开还能重试
        p.then(d => { if (!d && zoteroMediaMemo.get(key) === p) zoteroMediaMemo.delete(key) })
      }
      return zoteroMediaMemo.get(key)
    }

    /** 截图地址预热：把本页媒体清单里的前几张图提前放进浏览器 HTTP 缓存，展开时不用再等下载。 */
    function warmZoteroShots(data) {
      if (!data || !Array.isArray(data.images) || typeof Image !== 'function' || !S.data.project) return
      for (const im of data.images.slice(0, 4)) {
        if (!im || !im.exists) continue
        try { const img = new Image(); img.decoding = 'async'; img.src = zoteroShotUrl(im) } catch { /* ignore */ }
      }
    }

    /** 空闲预取一条 Zotero 来源笔记的媒体数据；high=true 时立即请求（鼠标悬停 / 聚焦 / 已打开）。 */
    function prefetchNoteZoteroMedia(note, opts) {
      if (!note || !note.id || !S.data.project || !noteWantsZoteroMedia(note)) return null
      zoteroMediaSyncPid()
      const stamp = note.updatedAt || ''
      const key = zoteroMediaKeyOf(note.id, stamp)
      if (zoteroMediaReady.has(key)) return Promise.resolve(zoteroMediaReady.get(key))
      if (opts && opts.high) {
        const p = fetchNoteZoteroMedia(note.id, stamp)
        p.then(d => { if (d) warmZoteroShots(d) })
        return p
      }
      if (zoteroMediaMemo.has(key)) return zoteroMediaMemo.get(key)
      if (!zoteroPrefetchPending.some(x => x.key === key)) zoteroPrefetchPending.push({ key, noteId: note.id, stamp })
      if (!zoteroPrefetchTimer) {
        zoteroPrefetchTimer = setTimeout(() => { zoteroPrefetchTimer = 0; zoteroPrefetchDrain() }, 80)
      }
      return null
    }

    function zoteroPrefetchDrain() {
      if (!S.data.project) { zoteroPrefetchPending.length = 0; return }
      while (zoteroPrefetchBusy < 2 && zoteroPrefetchPending.length) {
        const job = zoteroPrefetchPending.shift()
        zoteroPrefetchBusy++
        fetchNoteZoteroMedia(job.noteId, job.stamp).then(d => {
          zoteroPrefetchBusy--
          if (d) warmZoteroShots(d)
          if (zoteroPrefetchPending.length) zoteroPrefetchDrain()
        })
      }
    }

    /** 列表渲染后把可见的前 N 条 Zotero 笔记排队预取（每屏最多 24 条，串行限流 2）。 */
    function prefetchNoteZoteroMediaList(notes, limit = 24) {
      if (!Array.isArray(notes) || !S.data.project) return
      let queued = 0
      for (const note of notes) {
        if (queued >= limit) break
        if (!noteWantsZoteroMedia(note)) continue
        prefetchNoteZoteroMedia(note)
        queued++
      }
    }

    function zoteroShotUrl(im) {
      return `${BASE}/projects/${S.data.project.id}/zotero-image?key=${encodeURIComponent(im.key || '')}&att=${encodeURIComponent(im.att || '')}`
    }

    function zoteroShotCaption(im, i, total) {
      return `Zotero 截图${im && im.page ? ` · 第 ${im.page} 页` : ''}（${i + 1}/${total}）`
    }

    function openZoteroShotModal(images, startIndex, note) {
      if (typeof showModal !== 'function') return
      const okShots = (images || []).filter(im => im && im.exists)
      if (!okShots.length) return
      const startIdx = Math.max(0, okShots.findIndex(im => im.index === (images[startIndex] || {}).index))
      let idx = startIdx
      const host = h('div', { class: 'wd-shotview' })
      const footJump = h('span', { class: 'wd-shotview-foot' })
      const paint = () => {
        const im = okShots[idx]
        host.innerHTML = ''
        host.appendChild(h('div', { class: 'wd-shotview-frame' },
          h('img', { class: 'wd-shotview-img', src: zoteroShotUrl(im), alt: zoteroShotCaption(im, idx, okShots.length), draggable: 'false' }),
        ))
        host.appendChild(h('div', { class: 'wd-shotview-meta' },
          h('span', { class: 'wd-shotview-cap' }, zoteroShotCaption(im, idx, okShots.length)),
          h('span', { class: 'grow' }),
          okShots.length > 1 ? h('span', { class: 'wd-shotview-nav' },
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '上一张', 'aria-label': '上一张截图', onClick: () => { idx = (idx - 1 + okShots.length) % okShots.length; paint() } }, '‹ 上一张'),
            h('span', { class: 'wd-shotview-count' }, `${idx + 1} / ${okShots.length}`),
            h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '下一张', 'aria-label': '下一张截图', onClick: () => { idx = (idx + 1) % okShots.length; paint() } }, '下一张 ›'),
          ) : null,
        ))
        // 页脚胶囊跟着当前这张图走：有 zotero:// 定位链接就直达该截图所在页 / 批注，否则退回打开这条笔记
        if (footJump) {
          footJump.innerHTML = ''
          if (im && im.url) {
            const label = im.page ? `在 Zotero 中打开第 ${im.page} 页` : '在 Zotero 中打开这页截图'
            footJump.appendChild(zoteroOpenBtn({ kind: 'url', id: im.url, label, title: '在 Zotero 中打开这张截图对应的原文位置（页码 + 批注）', className: 'wd-zlink-lg' }))
          } else if (note && note.id) {
            footJump.appendChild(zoteroOpenBtn({ kind: 'note', id: note.id, label: '在 Zotero 中打开这条笔记', title: '在 Zotero 中打开这条 Zotero 笔记 / 批注', className: 'wd-zlink-lg' }))
          }
        }
      }
      paint()
      showModal({
        title: 'Zotero 截图',
        width: 760,
        content: host,
        footer: [
          footJump,
          h('span', { class: 'grow' }),
          h('span', { class: 'wd-form-hint' }, 'Esc 关闭'),
        ],
      })
    }

    function paintNoteShots(host, data, note) {
      const images = data && Array.isArray(data.images) ? data.images : []
      host.innerHTML = ''
      if (!images.length) return
      const okCount = images.filter(im => im && im.exists).length
      const row = h('div', { class: 'wd-note-shots-row' })
      images.forEach((im, i) => {
        const cap = zoteroShotCaption(im, i, images.length)
        if (im && im.exists) {
          row.appendChild(h('button', {
            class: 'wd-shot',
            type: 'button',
            draggable: 'false',
            title: '点击看大图：' + cap,
            'aria-label': '查看大图：' + cap,
            onClick: () => openZoteroShotModal(images, i, note),
          },
            h('img', { src: zoteroShotUrl(im), alt: cap, loading: 'lazy', draggable: 'false' }),
            h('span', { class: 'wd-shot-zoom', 'aria-hidden': 'true' }, '看大图'),
            im.page ? h('span', { class: 'wd-shot-page' }, 'p.' + im.page) : null,
          ))
        } else {
          row.appendChild(h('div', { class: 'wd-shot is-missing', title: '本机 Zotero 数据目录里找不到这张截图；可在 Zotero 中打开查看' },
            ic('image', 16),
            h('span', null, im && im.page ? 'p.' + im.page + ' 未找到' : '截图未找到'),
          ))
        }
      })
      host.appendChild(h('section', { class: 'wd-note-shots', 'aria-label': 'Zotero 截图' },
        h('div', { class: 'wd-note-shots-head' },
          h('span', { class: 'wd-shots-label' }, ic('image', 12), `Zotero 截图 · ${images.length} 张`),
          h('span', { class: 'wd-shots-hint' }, (okCount < images.length ? `${images.length - okCount} 张未找到 · ` : '按原文顺序 · ') + '点开看大图'),
        ),
        row,
      ))
    }

    function openNoteRefsModal(refs, note) {
      if (typeof showModal !== 'function' || !refs || !refs.length) return
      const list = h('div', { class: 'wd-note-refs-list' })
      for (const r of refs) {
        const label = r.label || '引用了这条笔记的 Zotero 笔记'
        list.appendChild(h('button', {
          class: 'wd-zref',
          type: 'button',
          title: '在 Zotero 中打开：' + label,
          'aria-label': '在 Zotero 中打开：' + label,
          onClick: e => {
            if (e && e.stopPropagation) e.stopPropagation()
            openExternal('url', r.url)
            closeModal()
          },
        }, ic('link', 12), h('span', { class: 'wd-zref-t' }, label), ic('external', 11)))
      }
      showModal({
        title: `被引用于（${refs.length}）`,
        width: 560,
        content: h('div', { class: 'wd-note-refs-modal' },
          h('div', { class: 'wd-note-refs-lead' }, ic('link', 12), h('span', null, '引用了这条笔记的 Zotero 笔记 · 点击在 Zotero 中打开对应位置')),
          list,
        ),
        footer: [
          (note && note.source && note.source.kind === 'zotero-note')
            ? zoteroOpenBtn({ kind: 'note', id: note.id, label: '在 Zotero 中打开这条笔记', title: '在 Zotero 中打开这条 Zotero 笔记', className: 'wd-zlink' })
            : h('span', { class: 'grow' }),
          h('span', { class: 'grow' }),
          h('span', { class: 'wd-form-hint' }, 'Esc 关闭'),
        ],
      })
    }

    /** 被引用于（Zotero 回链）不再常驻正文下方：有回链时只在头部放一枚「链环 + 条数」图标按钮，点开弹窗查看。 */
    function paintNoteRefs(host, data, note) {
      const refs = data && Array.isArray(data.referred) ? data.referred : []
      host.innerHTML = ''
      if (!refs.length) return
      host.appendChild(h('button', {
        class: 'wd-iconbtn wd-note-refs-btn',
        type: 'button',
        title: `被引用于：${refs.length} 条 Zotero 回链（点击查看）`,
        'aria-label': `被引用于：${refs.length} 条 Zotero 回链`,
        'aria-haspopup': 'dialog',
        onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); openNoteRefsModal(refs, note) },
      }, ic('link', 13), h('span', { class: 'wd-note-refs-n' }, String(refs.length))))
    }

    /** 把 Zotero 媒体数据交给编辑器：截图原位显示在 [图片批注] 占位处、引文变成回链；
     *  正文里找不到占位符的截图仍在编辑器上方兜底显示。富文本不可用时返回 false（走纯文本退路）。 */
    function syncNoteZoteroInline(st, note, data, shotsHost) {
      const ed = st && st._richEditor
      if (!ed || typeof ed.setNoteZotero !== 'function') return false
      try { ed.setNoteZotero(data) } catch { /* ignore */ }
      try {
        const plan = planZoteroNoteInline(ed.getDoc(), data)
        const leftovers = (plan.leftoverImages || []).map(i => (data.images || [])[i]).filter(Boolean)
        if (shotsHost) {
          shotsHost.innerHTML = ''
          if (leftovers.length) paintNoteShots(shotsHost, { images: leftovers }, note)
        }
      } catch { /* ignore */ }
      return true
    }

    /* ── P2：笔记本地自动修订历史（节流 + 去重，恢复前自动留档） ── */
    function historyReasonLabel(reason) {
      return ({ 'before-edit': '修改前', 'before-restore': '恢复前留档', auto: '自动保存' })[reason] || reason || '自动'
    }

    async function openNoteHistoryModal(noteId) {
      const pid = S.data.project && S.data.project.id
      if (!pid || !noteId) return
      let entries = []
      try {
        const r = await api(`/projects/${pid}/history/notes/${noteId}`)
        entries = (r && r.entries) || []
      } catch (e) {
        toast(e.message || '读取修订历史失败', 'err')
        return
      }
      const listEl = h('div', { class: 'wd-hist-list' })
      const detailEl = h('div', { class: 'wd-hist-detail' }, h('div', { class: 'wd-form-hint' }, entries.length ? '在左侧选择一条修订查看内容。' : '还没有本地修订历史：笔记在下一次修改前会自动留一份旧版本。'))
      let activeId = ''
      const restoreEntry = async entry => {
        const ok = await confirmDialog({
          title: '恢复笔记到这个版本',
          message: `将把这条笔记恢复到 ${fmtTime(entry.savedAt)} 的内容（${entry.title || '未命名笔记'}）。\n恢复前会自动把当前内容再留一份修订，之后仍可找回。`,
          confirmText: '恢复到这个版本',
        })
        if (!ok) return
        try {
          const r = await api(`/projects/${pid}/history/notes/${noteId}/restore`, { method: 'POST', body: { entryId: entry.entryId } })
          const note = r && r.note
          if (note) {
            const idx = (S.data.notes || []).findIndex(n => n.id === noteId)
            if (idx >= 0) S.data.notes[idx] = { ...S.data.notes[idx], ...note }
            else S.data.notes.push(note)
            if (S.cache && S.cache.noteFull) delete S.cache.noteFull[noteId]
            if (S.ui.libDetail && S.ui.libDetail.kind === 'note' && S.ui.libDetail.id === noteId) {
              resetLibDetail()
              syncLibDetailState()
              refreshRegion('lib')
            } else {
              refreshRegion('lib')
            }
          }
          toast(r && r.previousSaved ? '已恢复到该版本；恢复前的内容已自动留档' : '当前内容与该版本一致')
          try { closeModal(true) } catch { /* ignore */ }
        } catch (e) {
          toast(e.message || '恢复失败', 'err')
        }
      }
      const selectEntry = async entry => {
        activeId = entry.entryId
        for (const ch of Array.from(listEl.children || [])) ch.classList.toggle('is-active', ch.dataset && ch.dataset.entryId === activeId)
        detailEl.innerHTML = ''
        detailEl.appendChild(h('div', { class: 'wd-form-hint' }, '读取中…'))
        try {
          const r = await api(`/projects/${pid}/history/notes/${noteId}/${entry.entryId}`)
          const data = (r && r.entry && r.entry.data) || {}
          if (activeId !== entry.entryId) return
          detailEl.innerHTML = ''
          const bodyText = data.content != null && data.content !== '' ? data.content : (() => { try { return data.doc ? richDocToMarkdown(data.doc) : '' } catch { return '' } })()
          detailEl.appendChild(h('div', { class: 'wd-hist-detail-head' },
            h('div', null,
              h('div', { class: 'wd-hist-detail-title' }, data.title || '未命名笔记'),
              h('div', { class: 'wd-hist-detail-meta' }, `${fmtTime(entry.savedAt)} · ${historyReasonLabel(entry.reason)}` + (Array.isArray(data.tags) && data.tags.length ? ` · 标签：${data.tags.join('、')}` : '')),
            ),
            h('button', { class: 'wd-btn wd-btn-primary wd-btn-sm wd-hist-restore-btn', type: 'button', onClick: () => restoreEntry(entry) }, '恢复到这个版本'),
          ))
          detailEl.appendChild(h('pre', { class: 'wd-hist-pre' }, bodyText || '（空笔记）'))
        } catch (e) {
          detailEl.innerHTML = ''
          detailEl.appendChild(h('div', { class: 'wd-err-text' }, e.message || '读取失败'))
        }
      }
      if (entries.length) {
        for (const entry of entries) {
          listEl.appendChild(h('button', {
            class: 'wd-hist-item', type: 'button', dataset: { entryId: entry.entryId },
            title: entry.preview || '',
            onClick: () => selectEntry(entry),
          },
            h('div', { class: 'wd-hist-item-t' }, entry.title || '未命名笔记'),
            h('div', { class: 'wd-hist-item-m' }, `${fmtTime(entry.savedAt)} · ${historyReasonLabel(entry.reason)}` + (entry.wordCount != null ? ` · ${entry.wordCount} 字` : '')),
            h('div', { class: 'wd-hist-item-p' }, entry.preview || '（空）'),
          ))
        }
      }
      showModal({
        title: '笔记修订历史',
        width: 760,
        content: h('div', { class: 'wd-hist-wrap' },
          h('div', { class: 'wd-data-sub' }, '每次修改前自动留一份旧版本（同一笔记 5 分钟内只留一次首版，内容相同不重复存）；每笔记最多 20 份、30 天，压缩存储。'),
          listEl && entries.length ? h('div', { class: 'wd-hist-cols' }, listEl, detailEl) : detailEl,
        ),
        footer: [h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭')],
      })
      if (entries.length) selectEntry(entries[0])
    }

    function hookNoteZoteroMedia(st, note, shotsHost, refsHost) {
      const apply = data => {
        if (!data || libDetailState !== st) return
        try {
          st._zmedia = data
          const inline = syncNoteZoteroInline(st, note, data, shotsHost)
          if (!inline && shotsHost && (data.images || []).length) paintNoteShots(shotsHost, data, note)
          if (refsHost && (data.referred || []).length) paintNoteRefs(refsHost, data, note)
        } catch { /* ignore */ }
      }
      // 已在列表预取过的：数据就在内存里，等编辑器挂载的同一轮宏任务里直接画出来（不产生网络等待）
      const cached = noteZoteroMediaCached(note)
      if (cached) { setTimeout(() => apply(cached), 0); return }
      fetchNoteZoteroMedia(st.id, (note && note.updatedAt) || '').then(apply)
    }

    function renderNoteDetail(backLabel = '列表') {
      const st = libDetailState
      const note = st.id ? S.data.notes.find(n => n.id === st.id) : null
      const richAvail = typeof richEditorAvailable === 'function' && richEditorAvailable()
      if (!st.doc) st.doc = legacyContentToRichDoc(st.content)
      const zoteroSourced = note && note.source && (note.source.kind === 'zotero-annotation' || note.source.kind === 'zotero-note')
      // P9：Zotero 来源（带截图 / 引文 / Referred in）需要在正文内原位画出截图与回链；宿主提前创建，编辑器挂载与数据到达都会用
      const wantMedia = !!note && !isImageNote(note) && noteHasZoteroMedia(note, st.content || note.content || '')
      // 同步命中预取缓存：交给下方编辑器挂载时直接 setNoteZotero（首帧即显示截图）
      if (wantMedia) {
        prefetchNoteZoteroMedia(note, { high: true })
        if (!st._zmedia) { const cachedMedia = noteZoteroMediaCached(note); if (cachedMedia) st._zmedia = cachedMedia }
      }
      const plainLen = note ? notePlainText(noteText(note)).length : 0
      const canAiSummary = !!(st.id && note && (plainLen >= 240 || noteAiSummaryText(note)))
      const curNote = () => (S.data.notes || []).find(n => n.id === st.id) || note
      const inInbox = () => (st.id ? noteInInbox(curNote()) : true)

      // 标题：常驻输入框；占位提示引导写观点，而不是主题词
      // 标题：1 行起、自动增高的无边框文本域；长标题（Zotero 笔记常见）能完整换行显示，不截断
      const titleInput = h('textarea', {
        class: 'wd-input wd-note-title-input',
        rows: '1',
        placeholder: '用一句自己的话概括这条笔记（观点 / 结论）',
        'aria-label': '笔记标题',
        'data-focus-key': 'lib-detail-title',
      })
      titleInput.value = st.title
      const autosizeTitle = () => {
        try {
          titleInput.style.height = 'auto'
          const sh = titleInput.scrollHeight
          if (sh) titleInput.style.height = Math.min(sh, 132) + 'px'
        } catch { /* ignore */ }
      }

      // 标签：chip 编辑（已有标签点 × 移除；输入框回车或逗号确认添加）
      const getTags = () => st.tags.split(/[,，]/).map(x => x.trim()).filter(Boolean)
      const setTags = tags => { st.tags = tags.join(', ') }
      const chipsHost = h('div', { class: 'wd-note-tagchips' })
      const tagsInput = h('input', { class: 'wd-input wd-chip-input wd-note-tags-input', placeholder: '＋ 标签', title: '添加标签：输入后回车或逗号确认；退格删除最后一个', 'aria-label': '添加标签', 'data-focus-key': 'lib-detail-tags' })

      const contentArea = richAvail ? null : h('textarea', { class: 'wd-textarea wd-lib-detail-text', placeholder: '开始写…（摘录原文、写下自己的转述和评论都可以）', 'data-focus-key': 'lib-detail-content' })
      if (contentArea) contentArea.value = st.content
      const sourceHint = h('div', { class: 'wd-form-hint' })
      sourceHint.textContent = noteSourceHint(note) || (note && note.fromAnnotationId ? '这条笔记由一条 Zotero 批注提炼而来：原文已作为引文带入，下面由你写下自己的判断。' : '')
      const warn = h('div', { class: 'wd-err-text' })
      if (isNoteTruncated(note)) {
        warn.textContent = '这条笔记在导入时只拿到一小段内容（可能被截断），内容不完整。可点击「在 Zotero 中打开」查看原文，或重新导入。'
      }
      const stateHint = h('span', { class: 'wd-form-hint wd-note-savehint' })
      const inboxLabel = h('span', null, inInbox() ? '标为已整理' : '移回收件箱')
      const conflictBtn = h('button', { class: 'wd-btn wd-btn-sm', title: '放弃我的未保存修改，重新载入服务端的最新版本', onClick: () => reloadLibDetailNoteFromServer() }, '载入最新版本')
      if (!st.conflict) conflictBtn.style.display = 'none'
      let saveTimer = null
      let inboxBtnRef = null

      const paintState = () => {
        if (st.error) { stateHint.className = 'wd-err-text wd-note-savehint'; stateHint.textContent = st.error }
        else {
          stateHint.className = 'wd-form-hint wd-note-savehint'
          stateHint.textContent = st.saving ? '正在保存…' : st.dirty ? '正在输入…' : st.savedAt ? ('已自动保存 ' + fmtTime(st.savedAt)) : ''
        }
        conflictBtn.style.display = st.conflict ? '' : 'none'
        inboxLabel.textContent = inInbox() ? '标为已整理' : '移回收件箱'
        if (inboxBtnRef) inboxBtnRef.classList.toggle('wd-btn-primary', inInbox())
      }

      const scheduleAutoSave = () => {
        if (saveTimer) clearTimeout(saveTimer)
        saveTimer = setTimeout(() => { saveTimer = null; saveNow() }, 550)
      }

      const markDirty = () => {
        st.title = titleInput.value
        if (contentArea) { st.content = contentArea.value; st.doc = markdownToRichDoc(st.content) }
        if (!st.dirty || st.error) {
          st.dirty = true
          st.error = ''
          if (st.conflict) st.conflict = false
        }
        paintState()
        scheduleAutoSave()
      }

      const paintChips = () => {
        chipsHost.innerHTML = ''
        const tags = getTags()
        for (const t of tags) {
          chipsHost.appendChild(h('span', { class: 'wd-note-tagchip' },
            h('span', null, '#' + t),
            h('button', {
              type: 'button',
              class: 'wd-note-tagchip-x',
              title: `移除标签 #${t}`,
              'aria-label': `移除标签 ${t}`,
              onClick: () => {
                setTags(getTags().filter(x => x !== t))
                st.dirty = true
                if (st.error) st.error = ''
                paintChips()
                paintState()
                scheduleAutoSave()
              },
            }, '×'),
          ))
        }
      }
      const commitTagInput = () => {
        const parts = tagsInput.value.split(/[,，]/).map(x => x.trim()).filter(Boolean)
        if (!parts.length) return
        const cur = getTags()
        const next = [...cur]
        for (const p of parts) if (!next.includes(p)) next.push(p)
        tagsInput.value = ''
        if (next.length !== cur.length) {
          setTags(next)
          st.dirty = true
          if (st.error) st.error = ''
          paintChips()
          paintState()
          scheduleAutoSave()
        }
      }

      const saveNow = async () => {
        if (saveTimer) { clearTimeout(saveTimer); saveTimer = null }
        if (st._richEditor) {
          st.doc = st._richEditor.getDoc()
          st.content = richDocToMarkdown(st.doc)
        }
        if (!st.dirty && !st.isNew) return true
        if (libDetailNoteIsBlank(st)) { paintState(); return true }
        const ok = await saveLibDetailNote({ silent: true })
        if (!ok) { paintState(); return false }
        if (libDetailState === st) {
          st.savedAt = new Date().toISOString()
          const saved = (S.data.notes || []).find(n => n.id === st.id)
          if (saved && saved.updatedAt) st.baseUpdatedAt = saved.updatedAt
        }
        paintState()
        // 只刷新左侧清单与左栏计数，不重建正在编辑的详情区（保住焦点与 ProseMirror 实例）
        if (libListRefresh) { try { libListRefresh() } catch { /* ignore */ } }
        if (libNavRefresh) { try { libNavRefresh() } catch { /* ignore */ } }
        return true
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
          closeLibDetail()
        }
      }
      titleInput.addEventListener('input', () => { autosizeTitle(); markDirty() })
      titleInput.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); titleInput.blur(); return }
        onKey(e)
      })
      setTimeout(autosizeTitle, 0)
      titleInput.addEventListener('blur', () => { if (st.dirty && !st.saving) saveNow() })
      if (contentArea) {
        contentArea.addEventListener('input', markDirty)
        contentArea.addEventListener('keydown', onKey)
        contentArea.addEventListener('blur', () => { if (st.dirty && !st.saving) saveNow() })
      }
      tagsInput.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ',' || e.key === '，') { e.preventDefault(); commitTagInput(); return }
        if (e.key === 'Backspace' && !tagsInput.value) {
          const cur = getTags()
          if (cur.length) {
            setTags(cur.slice(0, -1))
            st.dirty = true
            if (st.error) st.error = ''
            paintChips()
            paintState()
            scheduleAutoSave()
            return
          }
        }
        onKey(e)
      })
      tagsInput.addEventListener('blur', () => { commitTagInput(); if (st.dirty && !st.saving) saveNow() })

      st._postCreateBtns = []
      // 页脚只放「处理这条笔记」的高频动作：标为已整理 / 挂章节 / 插入正文；删除、打开来源、AI 摘要移到头部与正文上方
      const inboxBtn = h('button', {
        class: 'wd-btn wd-btn-sm' + (inInbox() ? ' wd-btn-primary' : ''),
        title: '整理状态：标为已整理表示这条笔记你已经加工过（与是否挂章节无关）；再点可移回收件箱',
        onClick: async () => {
          if (!st.id) return
          const ok = await saveNow()
          if (!ok) return
          try {
            const wasInbox = inInbox()
            await setNoteProcessed(st.id, wasInbox)
            toast(wasInbox ? '已标为已整理' : '已移回收件箱')
            refreshRegion('lib')
          } catch (e) { toast('更新整理状态失败：' + (e && e.message ? e.message : e), 'err') }
        },
      }, ic('check', 13), inboxLabel)
      if (!st.id) inboxBtn.style.display = 'none'
      inboxBtnRef = inboxBtn
      const chapterTitles = linkedChapterTitles(st.id)
      const chapterBtn = h('button', {
        class: 'wd-btn wd-btn-sm',
        title: chapterTitles.length ? `已挂在：${chapterTitles.join('、')}。点击勾选 / 取消要挂的章节（不写入正文）` : '选择要挂的章节（不写入正文）',
        'aria-haspopup': 'menu',
        onClick: e => { if (!st.id) return; openMenu(e.currentTarget, noteChapterMenuItems(st.id), 'right') },
      }, ic(chapterTitles.length ? 'link' : 'plus', 13), chapterTitles.length ? `已挂 ${chapterTitles.length} 章 ▾` : '挂到章节…')
      if (!st.id) chapterBtn.style.display = 'none'
      const insertBtn = st.id && !inOrganizeView() ? h('button', {
        class: 'wd-btn wd-btn-sm',
        title: '把整条笔记文字插入当前章节正文的光标处（光标不在正文时插到末尾）',
        onClick: () => insertNoteExcerpt(note || st, undefined),
      }, ic('note', 13), '插入笔记全文') : null
      // P2 发布为 Zotero 子笔记：只对 Zotero 来源笔记开放，显式点击才写回；更新后按钮变为「已发布」
      const canPublish = !!(st.id && note && note.source && note.source.itemKey && ['zotero-annotation', 'zotero-note', 'zotero'].includes(note.source.kind))
      let publishBtn = null
      let pubLinkBtn = null
      if (canPublish) {
        const pub = note.zoteroPublished && note.zoteroPublished.noteKey ? note.zoteroPublished : null
        const pubStale = !!(pub && note.updatedAt && Date.parse(note.updatedAt) > Date.parse(pub.at))
        const pubLabel = !pub ? '发布到 Zotero' : pubStale ? '更新 Zotero 子笔记' : '已发布到 Zotero'
        publishBtn = h('button', {
          class: 'wd-btn wd-btn-sm', type: 'button',
          disabled: !!pub && !pubStale,
          title: !pub
            ? '把这条笔记显式发布为 Zotero 子笔记（挂在来源条目下）；发布后本地修改不会自动回写，需再次点此更新'
            : pubStale ? '把最新修改更新到已发布的 Zotero 子笔记（同一个子笔记，不重复新建）' : '内容与已发布的 Zotero 子笔记一致（' + (pub.at || '').slice(0, 16).replace('T', ' ') + '）',
          onClick: async () => {
            if (!publishBtn || publishBtn.disabled) return
            const ok = await saveNow()
            if (!ok) return
            publishBtn.disabled = true
            try {
              const r = await api(`/projects/${S.data.project.id}/notes/${st.id}/zotero-publish`, { method: 'POST', body: {} })
              if (r && r.note && r.note.zoteroPublished) {
                const idx = (S.data.notes || []).findIndex(x => x.id === st.id)
                if (idx >= 0) S.data.notes[idx] = { ...S.data.notes[idx], zoteroPublished: r.note.zoteroPublished }
                try { S.cache.noteFull = S.cache.noteFull || {}; if (S.cache.noteFull[st.id]) S.cache.noteFull[st.id].zoteroPublished = r.note.zoteroPublished } catch { /* ignore */ }
              }
              if (r && r.same) toast('没有新改动，Zotero 子笔记已是最新')
              else if (r && r.recreated) toast('原 Zotero 子笔记已不存在，已重新发布')
              else toast(r && r.mode === 'update' ? '已更新 Zotero 子笔记' : '已发布为 Zotero 子笔记')
              if (typeof refreshRegion === 'function') refreshRegion('lib')
            } catch (e) { toast('发布失败：' + (e && e.message ? e.message : e), 'err'); publishBtn.disabled = false }
          },
        }, ic('note', 13), pubLabel)
        if (pub) {
          pubLinkBtn = h('button', {
            class: 'wd-iconbtn', type: 'button',
            title: '在 Zotero 中打开已发布的子笔记',
            'aria-label': '在 Zotero 中打开已发布的子笔记',
            onClick: () => openExternal('url', 'zotero://select/library/items/' + encodeURIComponent(pub.noteKey)),
          }, ic('external', 13))
        }
      }
      const linkSuggestBtn = st.id && !inOrganizeView() ? h('button', {
        class: 'wd-btn wd-btn-sm wd-note-link-suggest',
        type: 'button', dataset: { aiAction: 'note-link' },
        title: 'AI 根据这条笔记的内容与大纲，建议更适合挂到的章节（只提出候选；确认后只改关联，不改正文；应用前自动保存快照）',
        onClick: async () => {
          if (linkSuggestBtn && linkSuggestBtn.disabled) return
          linkSuggestBtn.disabled = true
          try {
            const ok = await saveNow()
            if (!ok) return
            if (typeof runNoteLinkSuggest === 'function') runNoteLinkSuggest(st.id)
          } finally { if (linkSuggestBtn) linkSuggestBtn.disabled = false }
        },
      }, ic('spark', 13), '建议挂到…') : null
      // A5：页脚只留「1 主（整理状态）+ 1 次（挂章节）+ ⋯」；其余动作收进更多菜单。
      // 被收起的按钮仍留在 DOM 里（隐藏），状态更新、既有引用与测试都不受影响。
      const overflow = [insertBtn, linkSuggestBtn, publishBtn, pubLinkBtn].filter(Boolean)
      const footMoreBtn = h('button', {
        class: 'wd-iconbtn wd-note-foot-more', type: 'button',
        title: '更多操作（插入笔记全文 / AI 建议挂到 / 发布到 Zotero）', 'aria-label': '更多操作', 'aria-haspopup': 'menu',
        onClick: e => {
          const items = []
          if (insertBtn) items.push({ label: insertBtn.textContent, icon: 'note', onClick: () => insertBtn.click() })
          if (linkSuggestBtn) items.push({ label: linkSuggestBtn.textContent, icon: 'spark', disabled: !!linkSuggestBtn.disabled, onClick: () => linkSuggestBtn.click() })
          if (publishBtn) items.push({ label: publishBtn.textContent, icon: 'note', disabled: !!publishBtn.disabled, onClick: () => publishBtn.click() })
          if (pubLinkBtn) items.push({ label: '在 Zotero 中打开已发布的子笔记', icon: 'external', onClick: () => pubLinkBtn.click() })
          if (!items.length) items.push({ label: '没有更多操作', disabled: true })
          openMenu(e.currentTarget, items, 'right')
        },
      }, ic('more', 15))
      if (!overflow.length) footMoreBtn.style.display = 'none'
      const footer = [
        inboxBtn,
        chapterBtn,
        h('span', { class: 'grow' }),
        conflictBtn,
        stateHint,
        footMoreBtn,
        h('span', { class: 'wd-note-foot-overflow', style: { display: 'none' } }, ...overflow),
      ]
      st._postCreateBtns = footer.filter(b => b && (b.textContent === '标为已整理' || b.textContent === '移回收件箱' || /挂到章节|已挂/.test(b.textContent || '')))

      const editorMount = richAvail ? h('div', { class: 'wd-rich-editor wd-lib-detail-editor' }) : null
      const richTools = richAvail ? buildRichNoteToolbar(st, {}) : null
      const richBox = richAvail ? h('div', { class: 'wd-rich-box wd-note-richbox' }, richTools.el, editorMount) : null
      if (richTools) richTools.paint()

      // DOM 插入后再挂载 ProseMirror；自动保存只刷新左栏 / 清单，不会重建详情区。
      if (richAvail) {
        setTimeout(() => {
          if (!rootEl || !rootEl.contains(editorMount) || libDetailState !== st) return
          if (st._richEditor) { releaseRichEditorHandle(st._richEditor); st._richEditor = null }
          const handle = mountRichEditor(editorMount, {
            doc: st.doc,
            placeholder: '在这里写笔记…',
            onChange: nextDoc => {
              st.doc = nextDoc
              st.content = richDocToMarkdown(nextDoc)
              markDirty()
              if (richTools) richTools.paint()
            },
            onSelectionChange: () => { if (richTools) richTools.paint() },
            onSave: () => { saveNow() },
            onEscape: () => { closeLibDetail() },
            // P9：Zotero 笔记内联层——截图原位显示（点开看大图）、行内引文点击直达 Zotero 对应页 / 批注
            noteZotero: wantMedia ? {
              shotUrl: im => zoteroShotUrl(im),
              onOpenShot: idx => { const d = st._zmedia; if (d && d.images) openZoteroShotModal(d.images, idx, curNote()) },
              onOpenCite: url => openExternal('url', url),
            } : undefined,
          })
          if (handle) {
            st._richEditor = handle
            if (richTools) richTools.paint()
            if (wantMedia && st._zmedia) syncNoteZoteroInline(st, note, st._zmedia, shotsHost)
          } else {
            // 极端情况（打包缺失 / 挂载失败）：退回纯文本编辑，保证笔记仍可修改。
            const ta = h('textarea', { class: 'wd-textarea wd-lib-detail-text', placeholder: '开始写…', 'data-focus-key': 'lib-detail-content' })
            ta.value = st.content
            ta.addEventListener('input', () => { st.content = ta.value; st.doc = markdownToRichDoc(ta.value); markDirty() })
            ta.addEventListener('keydown', onKey)
            ta.addEventListener('blur', () => { if (st.dirty && !st.saving) saveNow() })
            editorMount.appendChild(ta)
          }
        }, 0)
      }

      paintChips()
      paintState()

      /* —— P7 右栏信息分层：头部（来源 / 状态 / 溢出菜单）→ 标题 → 标签 → AI 摘要 → 正文（工具条 + 编辑器合一）→ 页脚 —— */
      const aiText = note ? noteAiSummaryText(note) : ''
      const aiStale = note ? noteAiSummaryStale(note) : false
      const aiBusy = noteSummaryBusy === st.id
      const provLabel = st.isNew ? '新建笔记'
        : (note && note.fromAnnotationId ? '由批注提炼' : '') || noteSourceLabel(note)
          || (note && note.kind === 'image-note' ? '图片笔记' : note && note.kind === 'zotero-note' ? 'Zotero 笔记' : note && note.kind === 'zotero-annotation' ? 'Zotero 批注' : note && note.kind === 'ai-chat' ? 'AI 对话' : '本地笔记')
      const provIcon = note && note.source && (note.source.kind === 'zotero-note' || note.source.kind === 'zotero-annotation') ? 'book'
        : note && note.source && note.source.kind === 'image-file' ? 'image' : note && note.kind === 'ai-chat' ? 'spark' : note && note.source ? 'file' : 'note'
      const provTip = noteSourceHint(note) || (note && note.fromAnnotationId ? '这条笔记由一条 Zotero 批注提炼而来：原文已作为引文带入，下面由你写下自己的判断。' : '')
      const aiHeaderBtn = canAiSummary && !aiText ? h('button', {
        class: 'wd-iconbtn wd-note-ai-btn',
        type: 'button',
        disabled: aiBusy,
        title: aiBusy ? '正在生成 AI 摘要…' : '用 AI 为这条长笔记生成卡片摘要（只写摘要，不改正文；不会自动批量生成）',
        'aria-label': '生成 AI 摘要',
        onClick: () => generateNoteSummary(st.id),
      }, ic('spark', 14)) : null
      const kpItems = note ? noteAiKeypoints(note) : []
      const kpStale = note ? noteAiKeypointsStale(note) : false
      const kpBusy = typeof noteKeypointsBusy !== 'undefined' && noteKeypointsBusy === st.id
      const canAiKeypoints = !!(st.id && note && (plainLen >= 120 || kpItems.length))
      const kpHeaderBtn = canAiKeypoints ? h('button', {
        class: 'wd-iconbtn wd-note-keypoints-btn',
        type: 'button',
        disabled: kpBusy,
        title: kpBusy ? '正在提炼 AI 要点…' : 'AI 提炼 3–5 条要点（只写要点，不改正文；不会自动生成）',
        'aria-label': '生成 AI 要点',
        onClick: async () => {
          if (kpBusy) return
          if (typeof flushLibDetailNote === 'function') { const ok = await flushLibDetailNote(); if (!ok) return }
          if (typeof generateNoteKeypoints === 'function') generateNoteKeypoints(st.id)
        },
      }, ic('spark', 14)) : null
      // AI 摘要默认收成一行（标签 + 单行预览），点开才展开全文与刷新；给正文让出高度
      const aiBlock = aiText ? h('details', { class: 'wd-note-aisum' + (aiStale ? ' is-stale' : '') },
        h('summary', { class: 'wd-note-aisum-head', title: '展开 / 收起 AI 摘要' },
          h('span', { class: 'wd-note-aisum-tag', title: '清单卡片主行显示的就是这段 AI 内容摘要（只写摘要，不改正文）' }, ic('spark', 11), 'AI 摘要'),
          aiStale ? h('span', { class: 'wd-note-aisum-stale', title: '生成摘要后正文或标题又改过，可展开后刷新' }, '待更新') : null,
          h('span', { class: 'wd-note-aisum-preview' }, aiText),
        ),
        h('div', { class: 'wd-note-aisum-body' },
          h('div', { class: 'wd-note-aisum-text' }, aiText),
          h('div', { class: 'wd-note-aisum-acts' },
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-ghost wd-note-aisum-refresh',
              type: 'button',
              disabled: aiBusy,
              title: '重新生成 AI 摘要（只写摘要，不改正文）',
              onClick: () => generateNoteSummary(st.id),
            }, ic('refresh', 11), aiBusy ? '生成中…' : '刷新'),
          ),
        ),
      ) : null
      const kpBlock = (canAiKeypoints || kpItems.length) ? h('details', { class: 'wd-note-keypoints' + (kpStale ? ' is-stale' : '') },
        h('summary', { class: 'wd-note-keypoints-head', title: '展开 / 收起 AI 要点' },
          h('span', { class: 'wd-note-keypoints-tag', title: 'AI 从正文提炼的 3–5 条要点，保存在独立字段中，不覆盖正文' }, ic('spark', 11), 'AI 要点'),
          kpStale ? h('span', { class: 'wd-note-keypoints-stale', title: '生成要点后正文或标题又改过，可展开后刷新' }, '待更新') : null,
          h('span', { class: 'wd-note-keypoints-preview' }, kpItems.length ? `${kpItems.length} 条 · ${clipNoteText(kpItems[0], 60)}` : '尚未生成'),
        ),
        h('div', { class: 'wd-note-keypoints-body' },
          kpItems.length
            ? h('ol', { class: 'wd-note-keypoints-list' }, kpItems.map(t => h('li', null, t)))
            : h('div', { class: 'wd-form-hint' }, '点击右上角 ✦ 按钮，提炼 3–5 条忠实原文的要点；不会改动正文。'),
          h('div', { class: 'wd-note-keypoints-acts' },
            kpItems.length || canAiKeypoints ? h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-ghost wd-note-keypoints-refresh',
              type: 'button',
              disabled: kpBusy,
              title: '重新提炼 AI 要点（只写要点，不改正文）',
              onClick: () => { if (typeof generateNoteKeypoints === 'function') generateNoteKeypoints(st.id) },
            }, ic('refresh', 11), kpBusy ? '生成中…' : (kpItems.length ? '刷新要点' : '生成要点')) : null,
            note && note.aiKeypoints && note.aiKeypoints.generatedAt ? h('span', { class: 'wd-note-keypoints-time' }, '生成于 ' + fmtTime(note.aiKeypoints.generatedAt) + (note.aiKeypoints.model ? ' · ' + note.aiKeypoints.model : '')) : null,
          ),
        ),
      ) : null
      const moreBtn = st.id ? h('button', {
        class: 'wd-iconbtn wd-note-more-btn',
        type: 'button',
        title: '更多：打开来源 / 删除这条笔记' + (note && note.updatedAt ? ' · 更新于 ' + fmtTime(note.updatedAt) : ''),
        'aria-label': '更多笔记操作',
        'aria-haspopup': 'menu',
        onClick: e => {
          if (!st.id) return
          const cur = curNote()
          const items = []
          if (cur && cur.source && cur.source.kind === 'file-block') items.push({ label: '回到原文', icon: 'file', onClick: () => openSourceLocateModal(cur) })
          else if (cur && cur.source && cur.source.kind === 'image-file') items.push({ label: '打开原图', icon: 'external', onClick: () => openExternal('file', cur.source.fileId) })
          else items.push({ label: zoteroSourced ? '在 Zotero 中打开' : '用默认应用打开', icon: 'external', onClick: () => openExternal('note', st.id) })
          items.push({ label: '修订历史…', icon: 'history', onClick: () => openNoteHistoryModal(st.id) })
          items.push({ divider: true }, { label: '删除这条笔记', icon: 'trash', onClick: deleteNoteFromDetail })
          openMenu(e.currentTarget, items, 'right')
        },
      }, ic('more', 15)) : null

      // P8：Zotero 来源胶囊就是「在 Zotero 中打开」的统一入口（书 + 文献名 + ↗）；非 Zotero 来源保持静态胶囊
      const provPill = zoteroSourced && st.id
        ? h('button', {
          type: 'button',
          class: 'wd-zlink wd-note-prov',
          title: '在 Zotero 中打开：' + (provTip || provLabel),
          'aria-label': '在 Zotero 中打开来源：' + provLabel,
          onClick: e => { if (e && e.stopPropagation) e.stopPropagation(); openExternal('note', st.id) },
        }, ic(provIcon, 12), h('span', { class: 'wd-note-prov-t' }, provLabel), ic('external', 10))
        : h('span', { class: 'wd-note-prov', title: provTip }, ic(provIcon, 12), h('span', { class: 'wd-note-prov-t' }, provLabel))
      // 宿主：富文本路径下只用来兜底显示「正文里没有占位符」的残留截图；纯文本退路下放全部截图
      const shotsHost = wantMedia ? h('div', { class: 'wd-note-media-host' }) : null
      // 被引用于回链只在头部放一枚图标按钮（有回链时才渲染），不再占用正文下方的可视面积
      const headRefsHost = wantMedia ? h('div', { class: 'wd-note-headrefs' }) : null

      const detailEl = h('div', { class: 'wd-lib-detail wd-note-detail', 'data-detail-kind': 'note', 'data-mode': 'edit' },
        h('div', { class: 'wd-lib-detail-head wd-note-head' },
          h('button', { class: 'wd-iconbtn wd-lib-detail-back', title: '返回' + backLabel, 'aria-label': '返回' + backLabel, onClick: () => closeLibDetail() }, ic('left', 14)),
          h('div', { class: 'wd-note-headmeta' },
            provPill,
            note && note.edited ? h('span', { class: 'wd-note-flag is-warn', title: '你手动修改过这条笔记；再次导入时不会被覆盖' }, '已修改') : null,
            isNoteTruncated(note) ? h('span', { class: 'wd-note-flag is-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常') : null,
          ),
          headRefsHost,
          kpHeaderBtn,
          aiHeaderBtn,
          moreBtn,
          h('button', { class: 'wd-iconbtn wd-note-close-btn', title: '关闭（Esc）', 'aria-label': '关闭笔记', onClick: () => closeLibDetail() }, ic('close', 14)),
        ),
        h('div', { class: 'wd-lib-detail-body col wd-note-body' },
          isImageNote(note) ? h('div', { class: 'wd-note-imagerow' }, buildNoteImage(note, 'wd-note-image-edit')) : null,
          h('div', { class: 'wd-note-titlewrap' }, titleInput),
          h('div', { class: 'wd-note-tagrow' }, h('div', { class: 'wd-note-tag-edit' }, chipsHost, tagsInput)),
          noteAiChatSourceBlock(note),
          note && note.fromAnnotationId ? h('div', { class: 'wd-note-origin', title: provTip }, ic('comment', 12), '这条笔记由一条 Zotero 批注提炼而来：原文已作为引文带入，下面由你写下自己的判断。') : null,
          aiBlock,
          kpBlock,
          shotsHost,
          h('div', { class: 'wd-note-editorwrap' + (richAvail ? '' : ' is-plain') },
            isImageNote(note) ? h('label', { class: 'wd-note-fieldlabel' }, '说明（Markdown，可留空）') : null,
            richAvail ? richBox : contentArea),
          !richAvail && noteLooksHtml(st.content) ? h('div', { class: 'wd-form-hint' }, '这条笔记存的是 Zotero 的 HTML 原文（旧版导入）；重新从 Zotero 导入一次，正文会规范成轻 Markdown。') : null,
          warn,
        ),
        h('div', { class: 'wd-lib-detail-foot wd-note-foot' }, footer),
      )
      if (wantMedia) hookNoteZoteroMedia(st, note, shotsHost, headRefsHost)
      return detailEl
    }

    /* —— 批注：右侧阅读与「转为笔记」 —— */

    /**
     * 把一条 Zotero 批注提炼成笔记：新建一条本地笔记，带入原文引文、来源、页码，
     * 留出「我的判断」空白；并用 fromAnnotationId 记住来源，便于标注「已提炼」。
     */
    async function convertAnnotationToNote(annoId) {
      if (!S.data.project || !annoId) return false
      const existing = typeof promotedNoteOfAnnotation === 'function' ? promotedNoteOfAnnotation(annoId) : null
      if (existing) {
        await openLibDetail('note', existing.id)
        return true
      }
      const full = (await ensureNoteFull(annoId)) || (S.data.notes || []).find(n => n.id === annoId)
      if (!full) return false
      const src = full.source || {}
      const work = typeof annoWorkLabel === 'function' ? annoWorkLabel(full) : (typeof noteSourceLabel === 'function' ? noteSourceLabel(full) : 'Zotero 文献')
      const page = typeof annoPageOf === 'function' ? annoPageOf(full) : (Number(src.page) > 0 ? Number(src.page) : 0)
      const quote = noteReadableText(noteText(full)).trim()
      const cite = `${work}${page ? '，p.' + page : ''}`
      const quoteMd = quote
        ? quote.split('\n').map(line => '> ' + line).join('\n')
        : '> （这条批注没有文字内容）'
      const content = `${quoteMd}\n>\n> —— ${cite}\n\n我的判断：\n`
      const title = `批注提炼｜${work}${page ? ' · p.' + page : ''}`
      try {
        const r = await api(`/projects/${S.data.project.id}/notes`, {
          method: 'POST',
          body: {
            title,
            content,
            tags: Array.isArray(full.tags) ? full.tags : [],
            fromAnnotationId: full.id,
          },
        })
        const note = r && r.note
        if (!note) throw new Error('服务端没有返回新笔记')
        S.data.notes.unshift(note)
        S.cache.noteFull = S.cache.noteFull || {}
        S.cache.noteFull[note.id] = note
        resetLibDetail()
        S.ui.libTab = 'notes'
        S.ui.noteView = 'list'
        S.ui.noteFilter = ''
        S.ui.noteColorFilter = ''
        if (typeof resetNoteSearch === 'function') resetNoteSearch()
        S.ui.libDetail = { kind: 'note', id: note.id }
        syncLibDetailState()
        refreshRegion('lib')
        toast('已转为笔记——在右栏「我的判断」处写下自己的观点')
        return true
      } catch (e) {
        toast('转为笔记失败：' + (e && e.message ? e.message : String(e)), 'err')
        return false
      }
    }

    function renderAnnotationDetail(backLabel = '全部批注', noteArg = null) {
      const d = S.ui.libDetail
      const note = noteArg || (d && d.id ? (S.data.notes || []).find(n => n.id === d.id) : null)
      if (!note) return null
      const color = noteColorOf(note)
      const page = annoPageOf(note)
      const typeLabel = annoTypeLabelOf(annoTypeOf(note))
      const work = annoWorkLabel(note)
      const quote = noteReadableText(noteText(note))
      const prom = promotedNoteOfAnnotation(note.id)
      const convertBtn = h('button', {
        class: 'wd-btn wd-btn-sm wd-btn-primary wd-anno-convert',
        title: prom
          ? `已经提炼成笔记「${prom.title || '未命名笔记'}」；点击打开它继续写`
          : '新建一条自己的笔记：带入这段原文、来源和页码，并留出「我的判断」供你写作',
        dataset: { action: 'convert-annotation' },
        onClick: async () => {
          if (convertBtn.disabled) return
          convertBtn.disabled = true
          const ok = await convertAnnotationToNote(note.id)
          if (!ok) convertBtn.disabled = false
        },
      }, ic('note', 13), prom ? '打开已提炼的笔记' : '转为笔记')

      // P8：批注右栏头部与笔记右栏同构——文献胶囊就是「在 Zotero 中打开这篇文献」的统一入口（书 + 文献名 + ↗）
      const itemKey = (note.source && note.source.itemKey) || ''
      const workEl = itemKey
        ? zoteroOpenBtn({ kind: 'ref', id: itemKey, label: work, title: '在 Zotero 中打开这篇文献：' + work, className: 'wd-anno-worklink' })
        : h('span', { class: 'wd-anno-detail-work', title: work }, work)

      const meta = h('div', { class: 'wd-note-meta wd-anno-meta' },
        h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 批注'),
        h('span', { class: 'wd-badge' }, typeLabel),
        page ? h('span', { class: 'wd-badge' }, `p.${page}`) : null,
        color ? h('span', { class: 'wd-note-tag wd-anno-color-chip' }, colorSwatch(color, 9), colorLabel(color)) : null,
        (note.tags || []).map(t => h('span', { class: 'wd-note-tag' }, '#' + t)),
      )

      return h('div', { class: 'wd-lib-detail wd-anno-detail', 'data-detail-kind': 'annotation', dataset: { annoId: note.id } },
        h('div', { class: 'wd-lib-detail-head wd-anno-head' },
          h('button', { class: 'wd-iconbtn wd-lib-detail-back', title: '返回' + (backLabel || '全部批注'), 'aria-label': '返回' + (backLabel || '全部批注'), onClick: () => closeLibDetail() }, ic('left', 14)),
          h('div', { class: 'wd-note-headmeta' },
            workEl,
            note.updatedAt ? h('span', { class: 'wd-note-updated', title: '最近更新：' + fmtTime(note.updatedAt) }, fmtDayShort(note.updatedAt) || '今天') : null,
          ),
          h('button', { class: 'wd-iconbtn wd-note-close-btn', title: '关闭（Esc）', 'aria-label': '关闭批注', onClick: () => closeLibDetail() }, ic('close', 14)),
        ),
        h('div', { class: 'wd-lib-detail-body col wd-anno-detail-body' },
          meta,
          h('div', {
            class: 'wd-anno-quote',
            style: { borderLeftColor: color || 'var(--wd-border)' },
          }, quote || '（这条批注没有文字内容）'),
          h('div', { class: 'wd-form-hint wd-anno-detail-hint' },
            '这是 Zotero 里的原始阅读痕迹，不是你的写作笔记。转为笔记后，这段原文会作为引文带入，你可以接着写下自己的判断。'),
          prom ? h('div', { class: 'wd-anno-promoted-hint' },
            h('span', null, '已提炼为笔记：'),
            h('button', {
              class: 'wd-linkbtn', title: '打开这条笔记继续写',
              onClick: () => openLibDetail('note', prom.id),
            }, prom.title || '未命名笔记'),
          ) : null,
        ),
        h('div', { class: 'wd-lib-detail-foot wd-anno-foot' },
          zoteroOpenBtn({ kind: 'note', id: note.id, label: '在 Zotero 中打开', title: '在 Zotero 中打开这条批注（跳到原文所在位置）', className: 'wd-zlink-lg wd-anno-open-btn' }),
          h('span', { class: 'grow' }),
          convertBtn,
        ),
      )
    }

    /* —— 资料（本机文件）：表格预览（P2：csv / tsv 客户端解析；xlsx 服务端解析） —— */

    /** 解析 CSV / TSV 文本为二维数组（支持双引号包裹与 "" 转义；最多 200 行 × 40 列）。 */
    function parseDelimitedText(text, delim) {
      const src = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
      const rows = []
      let row = []
      let cell = ''
      let inQ = false
      for (let i = 0; i < src.length && rows.length < 200; i++) {
        const ch = src[i]
        if (inQ) {
          if (ch === '"') {
            if (src[i + 1] === '"') { cell += '"'; i++ } else inQ = false
          } else cell += ch
        } else if (ch === '"') inQ = true
        else if (ch === delim) { row.push(cell); cell = '' }
        else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
        else cell += ch
      }
      if ((cell !== '' || row.length) && rows.length < 200) { row.push(cell); rows.push(row) }
      return rows.filter(r => r.some(c => String(c).trim() !== '')).map(r => r.slice(0, 40))
    }

    /** 二维数组 → 可滚动的只读表格（首行作表头；单元格 title 显示全文）。 */
    function buildTablePreview(rows) {
      const cols = rows.reduce((n, r) => Math.max(n, Math.min(40, r.length)), 0)
      if (!rows.length || !cols) return h('div', { class: 'wd-form-hint' }, '（表格为空）')
      const head = rows[0]
      const thead = h('thead', null, h('tr', null, ...Array.from({ length: cols }, (_, ci) => {
        const v = String(head[ci] == null ? '' : head[ci])
        return h('th', { title: v }, v || ' ')
      })))
      const tbody = h('tbody', null, ...rows.slice(1).map(r => h('tr', null, ...Array.from({ length: cols }, (_, ci) => {
        const v = String(r[ci] == null ? '' : r[ci])
        return h('td', { title: v }, v)
      }))))
      const table = h('table', { class: 'wd-filetable' }, thead, tbody)
      return h('div', { class: 'wd-filetable-wrap', dataset: { fileTable: '1' } }, table)
    }

    /* —— 资料（本机文件）：右侧预览 —— */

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
      } else if (/\.(csv|tsv)$/i.test(String(file.name || '')) || /\.xlsx$/i.test(String(file.name || ''))) {
        const lowerName = String(file.name || '').toLowerCase()
        const isXlsx = lowerName.endsWith('.xlsx')
        const hint = h('div', { class: 'wd-form-hint wd-lib-detail-fixed', dataset: { fileTableHint: '1' } }, '表格预览：读取中…')
        const tabsEl = h('div', { class: 'wd-filetable-tabs' })
        const tableHost = h('div', { class: 'wd-filetable-host' }, h('div', { class: 'wd-form-hint' }, '加载表格中…'))
        body.appendChild(hint)
        if (isXlsx) body.appendChild(tabsEl)
        body.appendChild(tableHost)
        if (isXlsx) {
          api(`/projects/${S.data.project.id}/files/${file.id}/table`)
            .then(r => {
              if (seq !== libDetailReqSeq || !isActiveLibDetail('file', file.id)) return
              const sheets = (r && Array.isArray(r.sheets) ? r.sheets : []).filter(sh => sh && Array.isArray(sh.rows))
              if (!sheets.length) { hint.textContent = '表格为空'; tableHost.innerHTML = ''; return }
              let cur = 0
              const paint = () => {
                const sh = sheets[cur]
                hint.textContent = `表格预览（${sh.name} · ${sh.rowCount || sh.rows.length} 行 × ${sh.colCount || 0} 列${sh.truncated ? ' · 仅显示前 200 行' : ''}）—— 可用底部按钮导入或打开原表：`
                tabsEl.innerHTML = ''
                if (sheets.length > 1) {
                  sheets.forEach((shx, i) => tabsEl.appendChild(h('button', {
                    class: 'wd-filetable-tab' + (i === cur ? ' is-active' : ''), type: 'button', dataset: { fileSheet: String(i) },
                    onClick: () => { cur = i; paint() },
                  }, shx.name || ('Sheet' + (i + 1)))))
                }
                tableHost.innerHTML = ''
                tableHost.appendChild(buildTablePreview(sh.rows || []))
              }
              paint()
            })
            .catch(e => {
              hint.textContent = '读取表格失败：' + ((e && e.message) || String(e)) + '（可用默认应用打开查看）'
              tableHost.innerHTML = ''
            })
        } else {
          const delim = lowerName.endsWith('.tsv') ? '\t' : ','
          const label = delim === '\t' ? 'TSV' : 'CSV'
          const applyRows = txt => {
            const rows = parseDelimitedText(txt, delim)
            if (!rows.length) { hint.textContent = '表格为空'; tableHost.innerHTML = ''; return }
            hint.textContent = `表格预览（${label} · ${rows.length} 行 × ${rows.reduce((n, r) => Math.max(n, r.length), 0)} 列）—— 可在底部「整份导入为笔记」或复制片段：`
            tableHost.innerHTML = ''
            tableHost.appendChild(buildTablePreview(rows))
          }
          const cached = file.text || (S.cache.fileText ? S.cache.fileText[file.id] : undefined)
          if (file.text || (cached !== undefined && (file.hasText || file.text))) applyRows(cached || '')
          else if (file.hasText) {
            api(`/projects/${S.data.project.id}/files/${file.id}/text`)
              .then(r => {
                const txt = r.text || ''
                S.cache.fileText = S.cache.fileText || {}
                S.cache.fileText[file.id] = txt
                if (seq === libDetailReqSeq && isActiveLibDetail('file', file.id)) applyRows(txt)
              })
              .catch(e => { hint.textContent = '读取表格失败：' + ((e && e.message) || String(e)) })
          } else applyRows('')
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

      // P3：资料页签的 PDF / DOCX / HTML / TXT / Markdown / EPUB 与 Zotero 附件共用同一个派生全文层（docId = file-<fid>）
      const ftEligible = file.kind === 'pdf' || file.kind === 'docx' || file.kind === 'markdown' || file.kind === 'txt'
        || /\.(html?|xhtml|epub)$/i.test(String(file.name || ''))
      if (ftEligible && typeof fileFulltextPanel === 'function') {
        try { body.appendChild(fileFulltextPanel(file)) } catch { /* 全文面板失败不影响资料预览 */ }
      }

      const kindStr = String(file.kind || '')
      const isImageFile = kindStr === 'image'
      const canNote = (typeof IMPORT_NOTE_TEXT_KINDS !== 'undefined' && IMPORT_NOTE_TEXT_KINDS.includes(kindStr)) || isImageFile
      const canChunks = typeof IMPORT_NOTE_TEXT_KINDS !== 'undefined' && IMPORT_NOTE_TEXT_KINDS.includes(kindStr)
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
        canNote ? h('button', {
          class: 'wd-btn wd-btn-primary', type: 'button', dataset: { fileImportNote: '1' },
          title: isImageFile ? '用这张图片生成一条图片笔记（可改标题和说明）' : '把整份文件转成一条完整的笔记',
          onClick: () => importArchivedFileAsNote(file, isImageFile ? 'image' : 'text'),
        }, isImageFile ? '生成图片笔记' : '整份导入为笔记') : null,
        canChunks ? h('button', {
          class: 'wd-btn', type: 'button', dataset: { fileImportChunks: '1' },
          title: '把文件切成段落，挑选其中几段导入为笔记',
          onClick: () => { openZoteroPicker({ fileId: file.id }) },
        }, '挑选段落…') : null,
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
          h('button', { class: 'wd-iconbtn wd-lib-detail-back', title: '返回' + backLabel, 'aria-label': '返回' + backLabel, onClick: () => closeLibDetail() }, ic('left', 14)),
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
      const authors = (ref.creators || []).map(refCreatorDisplayLine).filter(Boolean).join('; ')
      const row = (k, v) => (v ? h('div', { class: 'row' }, h('span', { class: 'k' }, k), String(v)) : null)
      const nodes = refTreeNodes()
      const collPaths = (Array.isArray(ref.collectionKeys) ? ref.collectionKeys : []).map(k => refCollectionPath(k, nodes)).filter(Boolean)
      const ovFields = ref.localOverrides ? Object.keys(ref.localOverrides) : []
      return h('div', { class: 'wd-lib-detail', 'data-detail-kind': 'ref' },
        h('div', { class: 'wd-lib-detail-head' },
          h('div', { class: 'wd-lib-detail-title' }, '文献详情'),
          h('button', { class: 'wd-iconbtn', title: '关闭（Esc）', 'aria-label': '关闭文献详情', onClick: () => closeLibDetail() }, ic('close', 14)),
        ),
        h('div', { class: 'wd-lib-detail-body wd-refdetail' },
          ref.status === 'leftProject' ? h('div', { class: 'wd-form-hint', title: '文献仍在 Zotero，只是不在本项目绑定的集合中' }, '已移出项目集合：仍在你的 Zotero 文献库里，记录保留、引用不受影响；移回集合后下次同步自动恢复。') : null,
          ref.status === 'missing' ? h('div', { class: 'wd-form-hint', style: { color: 'var(--wd-error)' } }, '已不在 Zotero：Zotero 里已查不到这条文献（可能已移入回收站或删除）。记录与引用都保留，引用检查会提示；恢复条目后下次同步自动恢复。') : null,
          ovFields.length ? h('div', { class: 'wd-form-hint' }, '本地已修正：' + ovFields.map(f => REF_OVERRIDE_LABELS[f] || f).join('、') + '。引用与导出以修正值为准，Zotero 原值保留，可在「修正引用字段」里留空恢复。') : null,
          ref.attachmentChangedAt ? h('div', { class: 'wd-form-hint' }, '附件已变更：' + (({ replaced: 'PDF 附件已更换。旧批注的「在 Zotero 中打开」会改为打开文献条目并提示；建议在笔记同步面板核验已导入的批注。', removed: '有附件被移除。旧批注的打开链接可能改为打开文献条目，请核对。', modified: '附件大小或类型有变，可能已重新识别或增删页；已导入的批注页码可能偏移，请核对（截图照旧保留）。', added: '新增了附件；已导入的批注与截图不受影响。' })[ref.attachmentChangeKind] || '附件有变化，请核对批注与附件位置。')) : null,
          row('标题：', ref.title),
          row('作者：', authors),
          row('年份：', fmtRefDate(ref.date)),
          row('来源：', ref.publication || ref.publisher),
          row('卷期页：', [ref.volume, ref.issue, ref.pages].filter(Boolean).join(' / ')),
          row('类型：', refTypeLabel(ref.itemType)),
          row('DOI：', ref.DOI),
          row('Zotero 键：', ref.key),
          row('所属集合：', collPaths.join('；')),
          row('标签：', (ref.tags || []).join('；')),
          ref.abstractNote ? h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'k' }, '摘要：'), h('div', null, ref.abstractNote)) : null,
          typeof refFulltextPanel === 'function' ? refFulltextPanel(ref) : null,
        ),
        h('div', { class: 'wd-lib-detail-foot' },
          h('button', { class: 'wd-btn wd-btn-sm', type: 'button', title: '修正这篇文献在写作台里的引用字段（不会写回 Zotero）', onClick: () => openRefOverrideModal(ref) }, ic('pen', 13), ovFields.length ? `修正引用字段（${ovFields.length}）` : '修正引用字段'),
          h('span', { class: 'grow' }),
          zoteroOpenBtn({ kind: 'ref', id: ref.key, label: '在 Zotero 中打开', title: '在 Zotero 中打开这篇文献', className: 'wd-zlink-lg' }),
        ),
      )
    }
