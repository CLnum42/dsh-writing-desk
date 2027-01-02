/* ───────────────────────── render: library detail pane (右侧阅读 / 编辑) ───────────────────────── */

    /*
     * 素材页三栏布局的右栏：左栏是分类导航，中栏是紧凑的条目列表（几百条笔记也能快速扫读、批量勾选），右栏是当前条目的
     * 阅读 / 编辑区。点列表条目只换右栏内容，不再弹居中模态窗，因此可以快速连续切换条目。
     * 未保存的笔记草稿放在模块级 S.transient.libDetailState 里：refreshRegion('lib') 会整体重建列表与详情 DOM，
     * 草稿必须活在 DOM 之外；切换条目 / 切换页签 / 关闭详情时先自动保存，保存失败则停留在原处。
     */

    /** 详情对应的页签：文献落「文献」；对话落「对话」；其余（含批注笔记）落「笔记」。 */
    function libDetailTabOf(kind) {
      if (kind === 'ref') return 'refs'
      if (kind === 'chat') return 'chats'
      return 'notes'
    }

    function isActiveLibDetail(kind, id) {
      const d = S.ui.libDetail
      return !!(d && d.kind === kind && d.id === id)
    }

    function releaseLibDetailBlob() {
      if (S.transient.libDetailObjUrl) { try { URL.revokeObjectURL(S.transient.libDetailObjUrl) } catch { /* ignore */ } }
      S.transient.libDetailObjUrl = null
    }

    function resetLibDetail() {
      S.transient.libDetailReqSeq++
      const prev = S.transient.libDetailState
      if (prev) {
        prev._disposed = true   // 在途保存回来后不再回写已丢弃的编辑态
        if (prev._saveTimer) { try { clearTimeout(prev._saveTimer) } catch { /* ignore */ } prev._saveTimer = 0 }
        if (prev._richEditor) { releaseRichEditorHandle(prev._richEditor); prev._richEditor = null }
      }
      S.transient.libDetailState = null
      releaseLibDetailBlob()
    }

    /** 新建笔记模板（轻量约定，写进空文档初始结构，可随意改；不改存储协议）。 */
    const NOTE_TEMPLATES = [
      { key: 'blank', labelKey: 'lib.detail.tplBlank', hintKey: 'lib.detail.tplBlankHint', contentKey: '' }, { key: 'lit', labelKey: 'lib.detail.tplLit', hintKey: 'lib.detail.tplLitHint', contentKey: 'lib.detail.tplLitBody' },
      { key: 'claim', labelKey: 'lib.detail.tplClaim', hintKey: 'lib.detail.tplClaimHint', contentKey: 'lib.detail.tplClaimBody' },
      { key: 'question', labelKey: 'lib.detail.tplQuestion', hintKey: 'lib.detail.tplQuestionHint', contentKey: 'lib.detail.tplQuestionBody' },
    ]

    function noteTemplateOf(key) {
      const hit = NOTE_TEMPLATES.find(t => t.key === key); return hit ? { key: hit.key, label: tr(hit.labelKey), hint: tr(hit.hintKey), content: hit.contentKey ? tr(hit.contentKey) : '' } : null
    }

    /** 新建笔记菜单：空白 + 三套模板；所有入口共用同一份模板定义。 */
    function noteTemplateMenuItems(opts = {}) {
      return NOTE_TEMPLATES.map((t, i) => ({
        label: tr(t.labelKey),
        hint: tr(t.hintKey),
        icon: i === 0 ? 'plus' : 'note',
        onClick: () => { closeMenus(); if (S.data.project && S.data.project.archivedAt) { toast(tr('lib.detail.projectIsArchivedReadOnly'), 'warn'); return } openLibDetail('note', null, { template: t.key }) },
      }))
    }

    function openNoteTemplateMenu(anchor, align = 'right') {
      openMenu(anchor, noteTemplateMenuItems(), align)
    }

    /** 按 S.ui.libDetail 把笔记编辑态对齐到当前条目（首次打开或状态丢失时从数据重建）。 */
    function syncLibDetailState() {
      const d = S.ui.libDetail
      if (!d) { S.transient.libDetailState = null; return false }
      if (d.kind !== 'note') { S.transient.libDetailState = null; return true }
      if (S.transient.libDetailState && S.transient.libDetailState.kind === 'note' && S.transient.libDetailState.id === d.id && (d.id || S.transient.libDetailState.isNew)) return true
      const n = d.id ? S.data.notes.find(x => x.id === d.id) : null
      if (d.id && !n) { S.ui.libDetail = null; S.transient.libDetailState = null; return false }
      if (n && isAnnotationNote(n)) { S.transient.libDetailState = null; return true }   // 批注笔记只读：没有可编辑草稿
      const content = n && n.content !== undefined ? n.content : ''
      const doc = n && n.doc ? normalizeRichDoc(n.doc) : legacyContentToRichDoc(content)
      const st = {
        kind: 'note',
        id: d.id,
        isNew: !d.id,
        title: n ? (n.title || '') : '',
        // 自动标题（「助手回答 · 章节 · 引言 · 时间」等）在编辑框里显示与清单一致的清洗标题；用户一旦改名即清空
        _autoTitle: n && !noteHasUserTitle(n) && !(n.kind === 'image-note' || (n.source && n.source.kind === 'image-file')) ? noteCardLead(n, 160) : '',
        tags: n ? (n.tags || []).join(', ') : '',
        // 列表摘要里的 note.preview 是截断过的，没有全文时宁可留空也不拿它冒充全文。
        content,
        doc,
        mode: 'edit',   // 笔记详情即就地编辑（不再有阅读 / 编辑两态）；mode 字段保留仅为兼容旧引用
        baseUpdatedAt: n && n.updatedAt ? n.updatedAt : '',   // 乐观并发基线：保存时带回服务端比对
        clientRequestId: '',   // 新建笔记的幂等键：响应丢失后重试复用，避免重复创建
        dirty: false, error: '', saving: false,
        templateKey: '',
        templateUntouched: false,
        _richEditor: null,
      }
      // 上次卸载 / 关窗时 550ms 防抖窗口里没来得及落盘的草稿，打开时恢复成待保存状态（交由用户确认或继续编辑）
      const em = d.id && S.data.project && typeof takeLibDetailEmergency === 'function' ? takeLibDetailEmergency(S.data.project.id, d.id) : null
      if (em && (em.title || em.content || em.tags)) {
        st.title = String(em.title || ''); st._autoTitle = ''; st.tags = String(em.tags || ''); st.content = String(em.content || ''); st.dirty = true; st.error = ''
        try { st.doc = em.doc ? normalizeRichDoc(em.doc) : legacyContentToRichDoc(st.content) } catch { st.doc = legacyContentToRichDoc(st.content) }
      }
      S.transient.libDetailState = st
      return true
    }

    /** 批量打标签后，把当前打开的笔记草稿里的标签文本同步过来（调用前已 flush，不会覆盖未保存内容）。 */
    function syncLibDetailNoteTags(noteId, tags) {
      if (!S.transient.libDetailState || S.transient.libDetailState.kind !== 'note' || S.transient.libDetailState.id !== noteId) return
      S.transient.libDetailState.tags = (tags || []).join(', ')
    }

    function libDetailNoteIsBlank(st) {
      // 模板笔记在用户真正改动前不算内容：切走 / 关闭不留下空模板笔记
      if (st.isNew && st.templateUntouched && !st.dirty) return true
      return st.isNew && !st.title.trim() && !st.content.trim() && !st.tags.trim() && (!st.doc || richDocIsEmpty(st.doc))
    }

    /** 保存当前笔记（新建则创建）。返回 false 表示失败，调用方应停留在原处。 */
    /** 新建成功：只刷新清单与左栏（不重建详情区，避免输入焦点 / 光标丢失）。 */
    function refreshDetailAfterCreate() {
      if (S.transient.libListRefresh) { try { S.transient.libListRefresh() } catch { /* ignore */ } }
      if (S.transient.libNavRefresh) { try { S.transient.libNavRefresh() } catch { /* ignore */ } }
    }

    /**
     * 在右栏打开一条材料的详情卡（笔记 / 批注 / 对话 / 文献）：
     *   统一切到 ② 大纲（整理视图），把详情直接打开在右栏「材料」池；返回后回到对应类型（笔记 / 批注 / 对话）。
     *   批注笔记锚定到 opts.anchor 对应的条目；③ 章节不再内嵌详情卡（原「本节参考」页签已由「文献批注」取代）。
     */
    async function openDetailInBoard(kind, id, opts = {}) {
      if (!S.data.project || !id) return false
      const detailKind = kind === 'anno' ? 'note' : kind
      let annoBookTarget = null
      if (kind === 'note' || kind === 'anno') {
        const n = (S.data.notes || []).find(x => x && x.id === id)
        if (!n) { toast(kind === 'anno' ? tr('lib.detail.thisAnnotationNoLongerExists') : tr('lib.detail.thisNoteNoLongerExists'), 'warn'); return false }
        if (isAnnotationNote(n)) annoBookTarget = n
        S.ui.boardPoolKind = annoBookTarget ? 'annos' : 'notes'
      } else if (kind === 'chat') {
        S.ui.boardPoolKind = 'chats'
      } else if (kind === 'ref') {
        if (!(S.data.refs || []).find(r => String(r.key) === String(id))) { toast(tr('lib.detail.referenceNotFoundReferencePool'), 'warn'); return false }
        S.ui.boardPoolKind = 'notes'
      } else return false
      // 离开当前视图：收掉写作态的选区 / 预览与浮层，退出专注模式，右栏保持展开
      S.transient.sel = null
      S.transient.preview = S.transient.preview && S.transient.preview.streaming ? S.transient.preview : null
      closeCitePicker(); closeSelToolbar(); closeAiPopover()
      S.ui.focusMode = false; S.ui.focusPane = ''; S.ui.rightOpen = true
      if (typeof S.transient.panePrefs === 'object' && S.transient.panePrefs) S.transient.panePrefs.right = true
      if (S.ui.mode === 'write' || S.ui.mode === 'body') { try { flushSave() } catch { /* ignore */ } }
      S.ui.mode = 'library'; S.ui.libTab = 'notes'; S.ui.noteView = 'board'
      if (annoBookTarget) {
        // 文献批注不再有独立的「批注笔记详情卡」：在 ② 大纲右栏切到「文献批注」，选中所属文献并定位到那条批注
        const itemKey = String((annoBookTarget.source && annoBookTarget.source.itemKey) || '')
        if (!itemKey || !(S.data.refs || []).some(r => String(r.key) === itemKey)) { toast(tr('lib.detail.referenceThisReferenceAnnotationIs'), 'warn'); return false }
        if (!(await flushLibDetailNote())) return false
        resetLibDetail()
        S.ui.libDetail = null
        S.ui.boardPoolKind = 'annos'
        S.transient.matRefKey = itemKey
        S.transient.annoAnchor = String(opts.anchor || '')
        resetLitAnnoFilters()
        openAnnotationBookPrep(annoBookTarget)
        saveUiPrefs()
        render()
        return true
      }
      if (kind === 'chat') {
        if (!(await flushLibDetailNote())) return false
        resetLibDetail()
        S.ui.libDetail = { kind: 'chat', id }
        syncLibDetailState()
        saveUiPrefs()
        render()
        // 对话列表还没载入时按需取回，载入完成后就地重绘 ② 右栏的对话池（含详情）
        try { libChatsEnsureLoaded() } catch { /* ignore */ }
        return true
      }
      const opened = await openLibDetail(detailKind, id, { keepBoard: true, anchor: opts.anchor || '' })
      saveUiPrefs()
      return opened
    }

    async function openLibDetail(kind, id, opts = {}) {
      if (!S.data.project) return false
      if (kind === 'note' && !id && S.data.project.archivedAt) { toast(tr('lib.detail.projectIsArchivedReadOnly'), 'warn'); return false }
      const targetId = kind === 'note' ? (id || null) : id
      const cur = S.ui.libDetail
      const retemplate = !!(kind === 'note' && !targetId && opts.template && cur && cur.kind === 'note' && cur.id === null && S.transient.libDetailState && S.transient.libDetailState.isNew)
      if (cur && cur.kind === kind && cur.id === targetId && !retemplate) {
        // 已选中的同一条：若详情正被停靠的助手挡住，再点一次也要把它让出来；带 anchor 时重绘以滚动 / 高亮到新条目
        let needRefresh = false
        if (kind === 'note' && opts.anchor) { S.transient.annoAnchor = String(opts.anchor); needRefresh = true }
        if (assistantV2YieldDockForPane()) needRefresh = true
        if (needRefresh) refreshMaterialViews()
        return true
      }
      if (!(await flushLibDetailNote())) return false
      if (!S.data.project) return false
      // 文献不再有独立详情卡：统一转到「文献批注」并选中这篇文献
      if (kind === 'ref') return openRefInLibrary(targetId)
      // 批注笔记 / 文献批注快照不再是笔记详情：统一转到 ① 文献批注（选文献 + 锚定这条批注）
      if (kind === 'note' && targetId) {
        const tn = (S.data.notes || []).find(n => n && n.id === targetId)
        if (tn && isAnnotationNote(tn)) return openAnnotationBookInLibrary(tn, opts)
      }
      const pid = S.data.project.id
      const seq = ++S.transient.libDetailReqSeq
      if (kind === 'note' && targetId) {
        const n = await ensureNoteFull(targetId)
        if (!n || seq !== S.transient.libDetailReqSeq || !S.data.project || S.data.project.id !== pid) return false
        // 等待全文期间当前详情仍可编辑：又输了字就再落盘一次，保存失败则留在原处，不能直接换掉状态丢字
        if (!(await flushLibDetailNote())) return false
        if (seq !== S.transient.libDetailReqSeq || !S.data.project || S.data.project.id !== pid) return false
      }
      closeNoteNavDrawer()
      // 助手停靠右轨时让位，否则详情会被助手栏挡住（看起来像点了没反应）
      assistantV2YieldDockForPane()
      releaseLibDetailBlob()
      S.transient.libDetailState = null
      const nextTab = libDetailTabOf(kind, targetId)
      // ② 大纲（noteView=board）右栏打开详情时留在 ② 右栏：不切 libTab（否则整页跳回 ① 素材）
      const keepBoardTab = S.ui.mode === 'library' && S.ui.noteView === 'board'
      const keepLibTab = keepBoardTab || S.ui.mode === 'write'
      if (!keepLibTab && S.ui.libTab !== nextTab) {
        S.ui.noteFilter = ''
        S.ui.noteColorFilter = ''
        resetNoteSearch()
      }
      S.ui.libDetail = { kind, id: targetId }
      S.ui.libTab = keepLibTab ? S.ui.libTab : nextTab
      // 批注引用跳转锚点只在本次打开生效：换详情即清，避免下次再开同一篇时仍高亮旧条目
      S.transient.annoAnchor = kind === 'note' && opts.anchor ? String(opts.anchor) : ''
      // 打开详情时若右栏被收起，自动展开（保持三栏统一的「有内容即出现」）
      if (S.ui.rightOpen === false) { S.ui.rightOpen = true; if (typeof S.transient.panePrefs === 'object' && S.transient.panePrefs) S.transient.panePrefs.right = true }
      syncLibDetailState()
      if (kind === 'note' && !targetId && opts.template && S.transient.libDetailState && S.transient.libDetailState.isNew) {
        const tpl = noteTemplateOf(opts.template)
        const st = S.transient.libDetailState
        if (tpl) {
          st.title = ''
          st.tags = ''
          st.content = tpl.content || ''
          st.doc = tpl.content ? markdownToRichDoc(tpl.content) : legacyContentToRichDoc('')
          st.dirty = false
          st.error = ''
          st.savedAt = null
          st.templateKey = tpl.key
          st.templateUntouched = tpl.key !== 'blank'
        }
      }
      refreshMaterialViews()
      if (kind === 'note' && S.transient.libDetailState && S.transient.libDetailState.isNew) focusLibDetailNote(true)
      return true
    }

    async function closeLibDetail() {
      if (!(await flushLibDetailNote())) return
      resetLibDetail()
      S.ui.libDetail = null
      S.transient.annoAnchor = ''
      refreshMaterialViews()
    }

    async function switchLibTab(k) {
      const nextTab = k === 'refs' ? 'refs' : k === 'chats' ? 'chats' : 'notes'   // 只认「笔记」「文献」「对话」三个页签（旧偏好里的 files / annos 统一落到笔记）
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
      S.transient.noteSelectMode = false
      if (S.transient.noteSel && S.transient.noteSel.clear) S.transient.noteSel.clear()
      S.transient.annoSelectMode = false
      if (S.transient.annoSel && S.transient.annoSel.clear) S.transient.annoSel.clear()
      // 在 ② 大纲里点子页签 = 回到 ① 素材的对应页签（否则顶栏还停在「大纲」而内容已经变成文献 / 对话）
      if (onBoard) S.ui.noteView = 'list'
      // 三个页签各有自己的筛选语义：切换时清掉共用的关键词 / 颜色 / 文献，避免把笔记筛选带进批注或反过来
      S.ui.noteFilter = ''; S.ui.noteColorFilter = ''; S.ui.noteLitFilter = ''; S.transient.noteLitQuery = ''
      resetNoteSearch()
      saveUiPrefs()
      // 从 ② 大纲点回子页签时顶栏段位也要跟着回到 ①，必须整页重绘（只刷 lib region 顶栏会停留在大纲）
      if (onBoard) { render(); return }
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

    /** ① 笔记右栏空状态：三栏布局始终保留右侧阅读 / 编辑区，避免打开笔记时布局跳动。只留图标 + 一句短标题 + 新建入口。 */
    function renderNoteDetailEmpty() {
      return h('section', { class: 'wd-lib-detail wd-lib-detail-empty', 'aria-label': tr('lib.detail.readEditNotes') },
        emptyState({ icon: 'note', title: tr('lib.detail.selectNoteMiddlePane'), block: true, action: h('button', { class: 'wd-btn wd-btn-sm', 'aria-haspopup': 'menu', title: tr('lib.library.newNoteChooseBlankReference'), onClick: e => openNoteTemplateMenu(e.currentTarget) }, ic('plus', 13), tr('lib.library.newNote')) }),
      )
    }

    function renderLibDetail(opts = {}) {
      if (!syncLibDetailState()) return null
      const d = S.ui.libDetail
      if (!d) return null
      const backLabel = opts.backLabel || tr('lib.library.list')
      const headHost = opts.headHost || null
      const onBack = typeof opts.onBack === 'function' ? opts.onBack : null   // 返回 / Esc 落点由容器决定（素材列表 / 大纲右栏）
      if (d.kind === 'chat') return renderChatDetail(d.id)
      if (d.kind === 'note') {
        const note = d.id ? (S.data.notes || []).find(n => n.id === d.id) : null
        if (note && isAnnotationNote(note)) return null   // 文献批注统一走 ① 文献批注右栏，不再有笔记详情卡
        return renderNoteDetail(backLabel, headHost, onBack)
      }
      return null
    }

    /** ② 大纲右栏：详情在右栏里，右栏原本是「全部笔记」清单。 */
    function inOrganizeView() {
      return S.ui.mode === 'library' && S.ui.noteView === 'board'
    }

    /** 笔记已挂接的章节列表（标题用于页脚 / 行尾按钮的提示）。 */
    function linkedChapterTitles(noteId) {
      return flatten(S.data.outline || [])
        .filter(({ node }) => (node.noteIds || []).includes(noteId))
        .map(({ node }) => String(node.title || '').trim() || tr('lib.material.untitledSection'))
    }

    /** 把笔记挂到 / 移出指定章节（显式选择章节时调用；不依赖任何隐式的「当前章」）。 */
    function toggleNoteChapterById(noteId, chapterId) {
      const hit = findChapter(S.data.outline || [], chapterId)
      if (!hit) return
      const title = String(hit.node.title || '').trim() || tr('lib.material.untitledSection')
      const ids = hit.node.noteIds || []
      const had = ids.includes(noteId)
      const before = {
        noteIds: ids.slice(),
        planDoc: hit.node.planDoc && typeof hit.node.planDoc === 'object' ? JSON.parse(JSON.stringify(hit.node.planDoc)) : null,
        plan: hit.node.plan || '',
        hadPlanRef: boardPlanRefIdsFromDoc(boardPlanDocForNode(hit.node)).includes(noteId),
      }
      hit.node.noteIds = had ? ids.filter(x => x !== noteId) : [...ids, noteId]
      boardPlanSyncAssociation(hit.node, had ? [] : [noteId], had ? [noteId] : [])
      scheduleSave()
      refreshChapterView()
      if (had) {
        toast(before.hadPlanRef ? tr('lib.detail.removedFromTitlePlanRef', { title }) : tr('lib.detail.removedFromTitlePlain', { title }), '', {
          action: {
            label: tr('common.undo'),
            onClick: () => {
              const cur = findChapter(S.data.outline || [], chapterId)
              if (!cur) return
              cur.node.noteIds = before.noteIds
              if (before.planDoc) { cur.node.planDoc = before.planDoc; cur.node.plan = before.plan }
              scheduleSave()
              refreshChapterView()
              toast(tr('lib.detail.removalUndoneMaterialsPlanLink'))
            },
          },
          duration: 10000,
        })
      } else {
        toast(tr('lib.detail.linkedToTitleNote', { title }))
      }
    }

    /** 「挂到章节…」菜单：列出大纲里的全部章节，已挂的带勾；点击切换挂接（可挂多章）。 */
    function noteChapterMenuItems(noteId) {
      const flat = flatten(S.data.outline || [])
      if (!flat.length) return [{ label: tr('lib.detail.noSectionsYetCreateOne'), disabled: true }]
      return flat.map(({ node, depth }) => {
        const linked = (node.noteIds || []).includes(noteId)
        return {
          label: tr('settings.message', { part: ((depth ? '　'.repeat(Math.min(depth, 4)) + '↳ ' : '') + (String(node.title || '').trim() || tr('lib.material.untitledSection'))) }),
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
        const mode = src.scope && src.scope.mode ? ({ body: tr('nav.stepBody'), chapter: tr('nav.stepChapter'), outline: tr('shell.paneOutline'), library: tr('nav.stepMaterials'), notes: tr('lib.import.notes') }[src.scope.mode] || src.scope.mode) : tr('lib.detail.chats')
        return tr('lib.detail.sourceAiChat', { info: mode + (src.model ? ' · ' + src.model : '') + (src.savedAt ? ' · ' + String(src.savedAt).slice(0, 16).replace('T', ' ') : '') })
      }
      const desc = note.source.kind === 'zotero-annotation'
        ? (note.source.page ? tr('lib.detail.sourceZoteroAnnoPage', { key: note.source.itemKey, page: note.source.page }) : tr('lib.detail.sourceZoteroAnno', { key: note.source.itemKey }))
        : note.source.kind === 'zotero-note' ? tr('lib.detail.sourceZoteroNote', { key: note.source.itemKey })
          : note.source.kind === 'file-block' ? tr('lib.detail.sourceFileBlock', { name: note.source.fileName || '', heading: note.source.heading ? ' · ' + note.source.heading : '' })
            : note.source.kind === 'image-file' ? tr('lib.detail.sourceImageFile', { name: note.source.fileName || '' })
              : note.source.kind === 'local-file' ? tr('lib.detail.sourceLocalFile', { name: note.source.fileName || '', kind: note.source.fileKind === 'docx' ? tr('lib.detail.fileKindDocx') : (note.source.fileKind === 'pdf' ? tr('lib.detail.fileKindPdf') : tr('lib.detail.fileKindFull')) }) : ''
      const keep = note.source.kind === 'file-block' ? tr('lib.detail.reImportingThisFileSkips')
        : note.source.kind === 'image-file' ? tr('lib.detail.imageCaptionImageNotesAre')
          : note.source.kind === 'local-file' ? tr('lib.detail.thisIsStandaloneNoteIts')
          : tr('lib.detail.yourEditsAreKeptWhen')
      return desc + (note.edited
        ? tr('lib.detail.youHaveManuallyEditedThis') + keep
        : tr('lib.detail.afterManualEdits') + keep)
    }

    function noteReadMeta(note) {
      const bits = []
      const srcLabel = noteSourceLabel(note)
      if (srcLabel) bits.push(h('span', { class: 'wd-note-srcbadge', title: srcLabel }, srcLabel))
      if (note && note.fromAnnotationId) bits.push(h('span', { class: 'wd-badge wd-badge-accent', title: tr('lib.detail.extractedZoteroAnnotationOriginalText') }, tr('lib.detail.extractedAnnotation')))
      if (noteAiSummaryText(note)) bits.push(h('span', { class: 'wd-badge wd-badge-accent', title: tr('lib.detail.cardTitleShowsAIGenerated') }, tr('lib.material.aiSummary')))
      if (noteAiSummaryStale(note)) bits.push(h('span', { class: 'wd-badge wd-badge-warn', title: tr('lib.material.noteChangedAfterSummaryRegenerate') }, tr('lib.material.summaryStale')))
      if (noteAiKeypoints(note).length) bits.push(h('span', { class: 'wd-badge wd-badge-accent', title: tr('lib.detail.aiKeyPointsGeneratedSeparate') }, tr('lib.detail.aiKeyPoints')))
      if (noteAiKeypointsStale(note)) bits.push(h('span', { class: 'wd-badge wd-badge-warn', title: tr('lib.detail.noteChangedAfterKeyPoints') }, tr('lib.detail.keyPointsStale')))
      bits.push(note && note.kind === 'zotero-annotation' ? h('span', { class: 'wd-badge wd-badge-accent' }, tr('lib.material.zoteroAnnotation'))
        : note && note.kind === 'zotero-note' ? h('span', { class: 'wd-badge wd-badge-accent' }, tr('lib.noteSource.zoteroNote'))
          : note && note.kind === 'file-block' ? h('span', { class: 'wd-badge wd-badge-accent', title: (note.source && note.source.fileName) || '' }, tr('lib.material.fileExcerpt'))
            : note && note.kind === 'image-note' ? h('span', { class: 'wd-badge wd-badge-accent', title: (note.source && note.source.fileName) || '' }, tr('lib.annoType.image'))
              : note && note.kind === 'ai-chat' ? h('span', { class: 'wd-badge wd-badge-accent', title: (note.source && note.source.model ? tr('lib.detail.aiChatRecordTitle', { model: note.source.model }) : tr('lib.detail.aiChatRecordPlain')) }, tr('lib.material.aiChats'))
                : note && note.source && note.source.kind === 'local-file' ? h('span', { class: 'wd-badge wd-badge-accent', title: (note.source && note.source.fileName) || '' }, tr('lib.detail.importedDocument'))
                : h('span', { class: 'wd-badge' }, tr('lib.import.notes')))
      if (isNoteTruncated(note)) bits.push(h('span', { class: 'wd-badge wd-badge-err', title: tr('lib.library.onlyShortExcerptWasAvailable') }, tr('lib.material.contentWarning')))
      if (note && note.edited) bits.push(h('span', { class: 'wd-badge wd-badge-warn', title: note.source && note.source.kind === 'file-block' ? tr('lib.detail.youEditedItManuallyYour') : tr('lib.library.youEditedThisManuallyYour') }, tr('lib.library.edited')))
      for (const t of (note && note.tags) || []) bits.push(h('span', { class: 'wd-note-tag' }, '#' + t))
      if (note && note.updatedAt) bits.push(h('span', { class: 'wd-note-time' }, tr('settings.updated', { updatedAt: (fmtTime(note.updatedAt)) })))
      return h('div', { class: 'wd-note-meta' }, bits)
    }

    /** #16 AI 对话笔记：详情页展示来源、上下文范围、模型与保存时间（只读）。 */
    function noteAiChatSourceBlock(note) {
      if (!note || note.kind !== 'ai-chat') return null
      const src = note.source && typeof note.source === 'object' ? note.source : {}
      const scope = src.scope && typeof src.scope === 'object' ? src.scope : {}
      const modeLabel = { body: tr('nav.stepBody'), chapter: tr('settings.currentSection'), outline: tr('lib.detail.outlinePlan'), library: tr('lib.detail.materialsNotes'), notes: tr('lib.detail.noteSearch') }[scope.mode] || scope.mode || tr('lib.detail.unknownScope')
      const refs = Array.isArray(src.contextRefs) ? src.contextRefs : []
      const refNode = r => {
        const kindLabel = r.kind === 'chapter' ? tr('nav.stepChapter') : r.kind === 'note' ? tr('lib.import.notes') : r.kind === 'project' ? tr('lib.detail.project') : r.kind || tr('lib.detail.context')
        const label = String(r.label || r.id || '').trim() || kindLabel
        const canOpen = (r.kind === 'chapter' && r.id) || (r.kind === 'note' && r.id)
        const onClick = () => {
          try {
            if (r.kind === 'note' && r.id) { openLibDetail('note', r.id) }
            else if (r.kind === 'chapter' && r.id) {
              if (S.ui.mode === 'body') bodyJumpTo(r.id)
              else selectChapter(r.id)
            }
          } catch { /* ignore */ }
        }
        return canOpen
          ? h('button', { class: 'wd-note-ai-ref', type: 'button', title: (tr('lib.detail.openKindLabelTitle', { kindLabel, label })), onClick }, `${kindLabel} · ${label}`)
          : h('span', { class: 'wd-note-ai-ref' }, `${kindLabel} · ${label}`)
      }
      const rows = []
      rows.push(h('div', { class: 'wd-note-ai-row' }, h('span', { class: 'k' }, tr('lib.detail.contextScope')), h('span', { class: 'v' }, modeLabel)))
      if (src.model) rows.push(h('div', { class: 'wd-note-ai-row' }, h('span', { class: 'k' }, tr('lib.detail.model')), h('span', { class: 'v' }, String(src.model))))
      if (src.savedAt) rows.push(h('div', { class: 'wd-note-ai-row' }, h('span', { class: 'k' }, tr('lib.detail.saved')), h('span', { class: 'v' }, fmtTime(src.savedAt) || String(src.savedAt))))
      if (refs.length) rows.push(h('div', { class: 'wd-note-ai-row' }, h('span', { class: 'k' }, tr('lib.detail.references')), h('span', { class: 'v wd-note-ai-refs' }, ...refs.map(refNode))))
      return h('details', { class: 'wd-note-ai-src', dataset: { aiChatSource: '1' } },
        h('summary', null, ic('spark', 11), tr('lib.detail.aiChatSourcesContext')),
        h('div', { class: 'wd-note-ai-src-body' }, ...rows,
          h('div', { class: 'wd-note-ai-src-note' }, tr('lib.detail.aiAnswersAreNotSources')),
        ),
      )
    }

    async function deleteNoteFromDetail() {
      const st = S.transient.libDetailState
      if (!st || !st.id || !S.data.project) return
      const pid = S.data.project.id, sameProject = () => !!(S.data.project && S.data.project.id === pid)
      const cur = S.data.notes.find(x => x.id === st.id); if (!cur) return
      const ok = await confirmDialog({ title: tr('lib.detail.deleteNote'), message: (tr('lib.detail.confirmDeleteNoteMsg', { title: cur.title })), confirmText: tr('lib.material.delete'), danger: true })
      if (!ok || !sameProject()) return
      // 删除会返回服务端解除关联后的新大纲；先把本地未保存的大纲编辑落盘，避免被返回值覆盖掉
      if (!(await flushSave())) { if (sameProject()) toast(tr('lib.material.outlineHasNotBeenSaved'), 'err'); return }
      if (!sameProject()) return
      try {
        const r = await deleteNoteRequest(pid, st.id)
        if (!sameProject()) return
        removeNoteSummary(st.id)
        invalidateNoteFullCache([st.id])
        if (r && Array.isArray(r.chapters)) { setOutlineData(r.chapters); markOutlineSynced() }
        if (r && typeof r.revision === 'number') S.data.outlineRevision = r.revision
        S.transient.noteSel.delete(st.id); resetLibDetail(); S.ui.libDetail = null
        refreshChapterView()
        toast(tr('lib.detail.noteDeletedBackedUpProject'))
      } catch (e) {
        if (sameProject()) { st.error = e && e.message ? e.message : String(e); toast(tr('lib.detail.deleteFailed') + st.error, 'err') }
      }
    }

    /* —— P8：Zotero 内嵌截图 / Referred in 回链 ——
     * 导入后的笔记正文里，Zotero 的截图只剩 `[图片批注 · p.N]`、回链只剩一行文字。
     * 打开右栏时按需向服务端要一次原始笔记里的截图清单与回链（结果按笔记 + 更新时间缓存），
     * 截图在正文上方排成一条「按原文顺序」的缩略图带（点开看大图 / 大图里可跳 Zotero），
     * 回链在正文下方排成「被引用于」一行行 Zotero 跳转胶囊。Zotero 不可用时静默跳过。 */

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
      if (pid !== S.transient.zoteroMediaPid) {
        S.transient.zoteroMediaPid = pid
        S.cache.zoteroMediaMemo.clear()
        S.cache.zoteroMediaReady.clear()
        S.transient.zoteroPrefetchPending.length = 0
      }
    }

    /** 打开详情前先看有没有已经取回的数据——有的话当帧直接画出截图，不等网络。 */
    function noteZoteroMediaCached(note) {
      if (!note || !note.id) return null
      zoteroMediaSyncPid()
      return S.cache.zoteroMediaReady.get(zoteroMediaKeyOf(note.id, note.updatedAt)) || null
    }

    function fetchNoteZoteroMedia(noteId, stamp) {
      zoteroMediaSyncPid()
      if (!S.data.project) return Promise.resolve(null)
      const key = zoteroMediaKeyOf(noteId, stamp)
      if (S.cache.zoteroMediaReady.has(key)) return Promise.resolve(S.cache.zoteroMediaReady.get(key))
      if (!S.cache.zoteroMediaMemo.has(key)) {
        const p = fetchNoteZoteroMediaRequest(S.data.project.id, noteId).then(data => {
          if (data) {
            S.cache.zoteroMediaReady.set(key, data)
            if (S.cache.zoteroMediaReady.size > 200) {
              const first = S.cache.zoteroMediaReady.keys().next()
              if (!first.done) S.cache.zoteroMediaReady.delete(first.value)
            }
          }
          return data
        }).catch(() => null)
        S.cache.zoteroMediaMemo.set(key, p)
        // 失败 / 返回空不永久缓存，下次打开还能重试
        p.then(d => { if (!d && S.cache.zoteroMediaMemo.get(key) === p) S.cache.zoteroMediaMemo.delete(key) })
      }
      return S.cache.zoteroMediaMemo.get(key)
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
      if (S.cache.zoteroMediaReady.has(key)) return Promise.resolve(S.cache.zoteroMediaReady.get(key))
      if (opts && opts.high) {
        const p = fetchNoteZoteroMedia(note.id, stamp)
        p.then(d => { if (d) warmZoteroShots(d) })
        return p
      }
      if (S.cache.zoteroMediaMemo.has(key)) return S.cache.zoteroMediaMemo.get(key)
      if (!S.transient.zoteroPrefetchPending.some(x => x.key === key)) S.transient.zoteroPrefetchPending.push({ key, noteId: note.id, stamp })
      if (!S.transient.zoteroPrefetchTimer) {
        S.transient.zoteroPrefetchTimer = setTimeout(() => { S.transient.zoteroPrefetchTimer = 0; zoteroPrefetchDrain() }, 80)
      }
      return null
    }

    function zoteroPrefetchDrain() {
      if (!S.data.project) { S.transient.zoteroPrefetchPending.length = 0; return }
      while (S.transient.zoteroPrefetchBusy < 2 && S.transient.zoteroPrefetchPending.length) {
        const job = S.transient.zoteroPrefetchPending.shift()
        S.transient.zoteroPrefetchBusy++
        fetchNoteZoteroMedia(job.noteId, job.stamp).then(d => {
          S.transient.zoteroPrefetchBusy--
          if (d) warmZoteroShots(d)
          if (S.transient.zoteroPrefetchPending.length) zoteroPrefetchDrain()
        })
      }
    }
