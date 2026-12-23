/* ───────────────────────── 章节右栏停靠 / 速读抽屉：与 ①② 共用同一张笔记详情卡 ───────────────────────── */

    /*
     * 同一个笔记 / 批注对象在各个界面只有一张详情卡：renderLibDetail → renderNoteDetail / renderAnnotationDetail。
     *   ① 素材页右栏 / ② 大纲右栏 —— 详情卡直接占右栏；
     *   ③ 章节右栏「规划」里点笔记 / 批注链接 —— 停靠到右栏（.wd-peek-dock，边读边写，不遮挡编辑区）；
     *   右栏收起 / 专注模式 —— 中栏右侧的速读浮层（.wd-peek）。
     * 容器不同，卡片、Zotero 截图 / 回链、自动保存、AI 摘要与标签编辑全部复用同一套实现。
     * 两个动作仍分开：
     *   查阅      —— 点笔记链接 / 材料行 → 打开详情卡（可直接编辑，自动保存）
     *   写入正文  —— insertNoteExcerpt：详情卡页脚「插入笔记全文」与拖拽落点共用
     */

    function currentChapterForLink() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      return hit ? hit.node : null
    }

    function noteDetailTitle(note) {
      return note && isAnnotationNote(note) ? '批注详情' : '笔记详情'
    }

    /** 详情卡头部（actions 槽）里的返回按钮：停靠 / 速读时返回大纲规划，不关闭整个详情卡的生灭状态。 */
    function dockDetailBackBtn(onClick, label) {
      const backLabel = label || '大纲'
      return h('button', {
        class: 'wd-iconbtn wd-lib-detail-back', type: 'button',
        title: '返回' + backLabel, 'aria-label': '返回' + backLabel,
        onClick,
      }, ic('left', 14))
    }

    /** 详情卡里的「正在读取全文…」占位：笔记全文尚未加载完成时不要先建空编辑态，避免把空内容当成全文。 */
    function renderDetailLoadingCard(note) {
      return h('section', { class: 'wd-lib-detail ' + (note && isAnnotationNote(note) ? 'wd-anno-detail' : 'wd-note-detail'), 'aria-label': noteDetailTitle(note) },
        h('div', { class: 'wd-empty' }, '正在读取全文…'),
      )
    }

    /** 让全局详情槽位（S.ui.libDetail）指向当前容器里的对象；不匹配时才丢弃旧草稿重建。 */
    function syncDockDetailSlot(kind, id) {
      const d = S.ui.libDetail
      if (d && d.kind === kind && d.id === id) return
      if (d && d.kind === 'note' && d.id !== id) resetLibDetail()
      S.ui.libDetail = { kind, id }
    }

    /** 停靠到右栏：右栏「本节资料板」临时换成与 ①② 相同的笔记详情卡，编辑区不被遮挡（边读边写）。 */
    async function dockOpenNote(noteId) {
      const n = S.data.notes.find(x => x.id === noteId)
      if (!n) { toast('笔记不存在或已被删除', 'warn'); return }
      const switching = S.ui.dockNote !== noteId || S.ui.dockChat
      if (switching && !(await flushLibDetailNote())) return
      // 助手停靠右轨时让位给停靠阅读，避免「点了停靠却没有出现」
      assistantV2YieldDockForPane()
      S.ui.dockNote = noteId
      S.ui.dockChat = null
      S.transient.peek = null
      if (S.ui.focusMode) { S.ui.focusMode = false; S.ui.leftOpen = true; S.ui.rightOpen = true; S.transient.panePrefs.left = true; S.transient.panePrefs.right = true }
      if (!S.ui.rightOpen) { S.ui.rightOpen = true; S.transient.panePrefs.right = true }
      syncDockDetailSlot('note', noteId)
      saveUiPrefs()
      // 右栏要从「本节资料板」整块换成阅读视图（或反过来）：这是结构变化，分区重绘碰不到还没出现的 dock 区，必须整树重绘
      render()
      if (n.content === undefined) ensureNoteFull(noteId).then(() => {
        if (S.ui.dockNote !== noteId) return
        const cur = S.data.notes.find(x => x.id === noteId)
        if (cur && cur.content !== undefined) { resetLibDetail(); refreshRegion('dock') }
      })
    }

    function pinNoteToDock(noteId) {
      return dockOpenNote(noteId)
    }

    /** 停靠一段对话到右栏（与笔记共用同一个右栏坑位）。 */
    async function dockOpenChat(chatId) {
      if (!chatId) return
      if (S.ui.dockChat !== chatId && !(await flushLibDetailNote())) return
      assistantV2YieldDockForPane()
      S.ui.dockNote = null
      S.ui.dockChat = chatId
      S.transient.peek = null
      if (S.ui.focusMode) { S.ui.focusMode = false; S.ui.leftOpen = true; S.ui.rightOpen = true; S.transient.panePrefs.left = true; S.transient.panePrefs.right = true }
      if (!S.ui.rightOpen) { S.ui.rightOpen = true; S.transient.panePrefs.right = true }
      syncDockDetailSlot('chat', chatId)
      saveUiPrefs()
      render()
    }

    /** 取消停靠 / 返回规划：右栏回到「本节资料板」。 */
    async function unpinNoteDock() {
      if (!S.ui.dockNote && !S.ui.dockChat) return
      if (!(await flushLibDetailNote())) return
      const d = S.ui.libDetail
      const owned = d && ((S.ui.dockNote && d.kind === 'note' && d.id === S.ui.dockNote) || (S.ui.dockChat && d.kind === 'chat' && d.id === S.ui.dockChat))
      if (owned || (d && d.kind === 'note')) { resetLibDetail(); S.ui.libDetail = null }
      S.ui.dockNote = null
      S.ui.dockChat = null
      saveUiPrefs()
      render()
    }

    /** 打开速读浮层；listIds 是「上一条 / 下一条」的翻阅顺序（缺省为素材页完整写作者笔记列表）。 */
    async function openNotePeek(noteId, listIds) {
      const n = S.data.notes.find(x => x.id === noteId)
      if (!n) { toast('笔记不存在或已被删除', 'warn'); return }
      // 已经停靠到右栏时：直接换右栏里显示的那条，不再弹抽屉
      if (S.ui.dockNote || S.ui.dockChat) { await dockOpenNote(noteId); return }
      const fallbackIds = authorNotes().map(x => x.id)
      const list = (Array.isArray(listIds) && listIds.length ? listIds : fallbackIds)
        .filter(id => S.data.notes.some(x => x.id === id))
      if (!list.includes(noteId)) list.unshift(noteId)
      if (!(await flushLibDetailNote())) return
      if (!S.data.notes.some(x => x.id === noteId)) return
      resetLibDetail()
      S.ui.libDetail = { kind: 'note', id: noteId }
      S.transient.peek = { kind: 'note', id: noteId, list }
      if (n.content === undefined) {
        ensureNoteFull(noteId).then(() => {
          if (S.transient.peek && S.transient.peek.kind === 'note' && S.transient.peek.id === noteId) {
            const cur = S.data.notes.find(x => x.id === noteId)
            if (cur && cur.content !== undefined) { resetLibDetail(); refreshRegion('center') }
          }
        })
      }
      refreshRegion('center')
    }

    async function closeNotePeek() {
      if (!S.transient.peek) return
      if (!(await flushLibDetailNote())) return
      const pk = S.transient.peek
      S.transient.peek = null
      if (pk && pk.kind === 'note' && S.ui.libDetail && S.ui.libDetail.kind === 'note' && S.ui.libDetail.id === pk.id) {
        resetLibDetail()
        S.ui.libDetail = null
      }
      refreshRegion('center')
    }

    async function peekStep(dir) {
      const pk = S.transient.peek
      if (!pk || pk.kind !== 'note') return
      const list = pk.list || []
      if (list.length < 2) return
      const i = list.indexOf(pk.id)
      const j = (i < 0 ? 0 : i + dir + list.length) % list.length
      if (list[j] === pk.id) return
      await openNotePeek(list[j], list)
    }

    /** 离开 ③ 章节时清掉速读 / 停靠占用的全局详情槽位，免得 ①②④ 冒出一张上一视图的详情卡；有未保存草稿先存完。 */
    function releaseWriteDetailOnLeave(hadPeek) {
      const clearOwned = () => {
        const d = S.ui.libDetail
        const owned = d && ((hadPeek && d.kind === 'note' && d.id === hadPeek.id)
          || (S.ui.dockNote && d.kind === 'note' && d.id === S.ui.dockNote)
          || (S.ui.dockChat && d.kind === 'chat' && d.id === S.ui.dockChat))
        if (!owned) return false
        resetLibDetail()
        S.ui.libDetail = null
        return true
      }
      const st = S.transient.libDetailState
      const dirty = !!(st && st.kind === 'note' && (st.dirty || st.isNew) && !libDetailNoteIsBlank(st))
      if (!dirty) { clearOwned(); return }
      flushLibDetailNote().then(ok => {
        if (!ok || S.ui.mode === 'write') return
        if (clearOwned() && S.ui.mode === 'library') render()
      })
    }

    /** 详情卡内部跳到另一条笔记（如批注「转为笔记」）时，让停靠 / 速读槽位跟着换对象。 */
    function syncDetailContainerAfterOpen(kind, targetId) {
      if (kind !== 'note' || !targetId || S.ui.mode === 'library') return
      if (S.ui.dockNote && S.ui.dockNote !== targetId) { S.ui.dockNote = targetId; saveUiPrefs() }
      if (S.transient.peek && S.transient.peek.kind === 'note' && S.transient.peek.id !== targetId) {
        S.transient.peek.id = targetId
        if (Array.isArray(S.transient.peek.list) && !S.transient.peek.list.includes(targetId)) S.transient.peek.list.push(targetId)
      }
    }

    /** 在停靠 / 速读里删掉当前笔记：容器槽位一起清掉，避免指向刚删除的条目。 */
    function clearDetailContainerAfterDelete(noteId) {
      if (S.ui.dockNote === noteId) { S.ui.dockNote = null; saveUiPrefs() }
      if (S.transient.peek && S.transient.peek.kind === 'note' && S.transient.peek.id === noteId) S.transient.peek = null
    }

    /** 插入正文的笔记文本：只取纯文字、不带 > 引用符号与【摘录】标签；未选中文字时插入整条笔记全文，pickedText 有值时只插选中的那段。 */
    function noteExcerptText(note, pickedText) {
      let body
      if (pickedText !== undefined && pickedText !== null) {
        body = String(pickedText).replace(/\r\n/g, '\n').trim().split('\n').map(l => l.trim()).filter(Boolean).join('\n')
      } else {
        let raw = noteText(note)
        try { body = noteReadableText(raw) } catch { body = notePlainText(raw) }
        body = String(body || '')
      }
      return String(body || '').replace(/^>\s?/gm, '').replace(/\n{3,}/g, '\n\n').trim()
    }

    /** 在正文光标处插入纯文字；正文没有焦点 / 没有记录光标时插到本章末尾。 */
    function insertNoteExcerpt(note, pickedText) {
      const ch = currentChapterForLink()
      if (!ch) { toast('请先在左侧大纲选择一个章节', 'warn'); return }
      // 批次 11：Zotero 来源笔记的整条插入交给异步助手——含 [图片批注 · p.N] 截图占位时先按需固化截图并替换为 figure 块；其余仍走纯文字
      if (!pickedText && isZoteroSourcedNote(note)) {
        insertNoteFullIntoChapter(note, { handle: richHandleForMaterial(ch) })
        return
      }
      const text = noteExcerptText(note, pickedText)
      if (!text) { toast('这条笔记没有可插入的文字', 'warn'); return }
      const ta = draftTextarea()
      const hasPos = (ta && document.activeElement === ta && S.transient.currentPaper.chapterId === ch.id)
        || (S.transient.caret && S.transient.caret.chapterId === ch.id)
      const handle = richHandleForMaterial(ch)
      if (handle && insertRichEditorPlainText(handle, text)) {
        scheduleSave()
        try { handle.focus() } catch { /* ignore */ }
      } else {
        insertDraftText(ch, text)
      }
      if (pickedText) toast(`已插入选中的文字（${text.length} 字）`)
      else toast(hasPos ? `已插入笔记全文（${text.length} 字）· ⌘Z 可撤销` : `已把笔记全文（${text.length} 字）插到正文末尾`)
    }

    /** 速读抽屉：与停靠共用同一张详情卡（renderLibDetail），只是容器换成贴着编辑区右侧的浮层。 */
    function renderNotePeekDrawer() {
      const pk = S.transient.peek
      if (!pk || pk.kind !== 'note' || S.ui.mode !== 'write' || !S.data.project) return null
      let note = S.data.notes.find(x => x.id === pk.id)
      if (!note) return null
      // 详情卡内部可能切到另一条笔记（如批注「转为笔记」）：速读槽位跟着全局详情走
      const d = S.ui.libDetail
      if (d && d.kind === 'note' && d.id && d.id !== pk.id) {
        const next = S.data.notes.find(x => x.id === d.id)
        if (next) { note = next; pk.id = next.id; if (!pk.list.includes(next.id)) pk.list.push(next.id) }
      }
      const loading = note.content === undefined
      if (!loading) syncDockDetailSlot('note', note.id)
      const headHost = loading ? null : libDetailHeadHost({ kind: 'note', id: note.id })
      const inner = [
        renderPaneHeader({
          title: noteDetailTitle(note), className: 'wd-side-head', actions: headHost,
          onClose: () => { void closeNotePeek() }, closeTitle: '关闭速读（Esc）', closeKey: 'peek-note',
        }),
        loading ? renderDetailLoadingCard(note) : renderLibDetail({ backLabel: '大纲', headHost, onBack: () => { void closeNotePeek() } }),
      ]
      return h('aside', { class: 'wd-peek wd-peek-detail', role: 'complementary', 'aria-label': '速读抽屉' },
        h('div', { class: 'wd-dock-inner' }, inner))
    }

    /* —— 停靠到右栏的详情（右栏宽可拖，边读边写；内容与 ①② 完全同一张卡） —— */

    function dockChatSession() {
      if (!S.ui.dockChat) return null
      const ws = libChatsWorkspace()
      return ws && Array.isArray(ws.sessions) ? (ws.sessions.find(s => s && s.id === S.ui.dockChat) || null) : null
    }

    /** 右栏 dock 区的内部结构（头部 + 详情卡）；renderDockPane 与 REGION_BUILDERS.dock 共用。 */
    function renderDockInner() {
      if (S.ui.dockChat) {
        if (!dockChatSession()) return null
        syncDockDetailSlot('chat', S.ui.dockChat)
        const headHost = h('div', { class: 'wd-pane-detail-acts' }, dockDetailBackBtn(() => { void unpinNoteDock() }, '大纲'))
        return [
          renderPaneHeader({
            title: '对话详情', className: 'wd-side-head', actions: headHost,
            onClose: () => togglePane('right'), closeTitle: '收起右栏面板', side: 'right', closeKey: 'chat-dock',
          }),
          renderLibDetail({ backLabel: '大纲', headHost }),
        ]
      }
      const note = S.data.notes.find(x => x.id === S.ui.dockNote)
      if (!note) return null
      const isAnno = isAnnotationNote(note)
      if (note.content === undefined) {
        return [
          renderPaneHeader({
            title: noteDetailTitle(note), className: 'wd-side-head',
            actions: h('div', { class: 'wd-pane-detail-acts ' + (isAnno ? 'wd-anno-head' : 'wd-note-head') }, dockDetailBackBtn(() => { void unpinNoteDock() }, '大纲')),
            onClose: () => togglePane('right'), closeTitle: '收起右栏面板', side: 'right', closeKey: 'dock-note',
          }),
          renderDetailLoadingCard(note),
        ]
      }
      syncDockDetailSlot('note', note.id)
      const headHost = libDetailHeadHost({ kind: 'note', id: note.id })
      return [
        renderPaneHeader({
          title: noteDetailTitle(note), className: 'wd-side-head', actions: headHost,
          onClose: () => togglePane('right'), closeTitle: '收起右栏面板', side: 'right', closeKey: 'dock-note',
        }),
        renderLibDetail({ backLabel: '大纲', headHost, onBack: () => { void unpinNoteDock() } }),
      ]
    }

    function renderDockPane() {
      if (S.ui.dockChat && !dockChatSession()) {
        S.ui.dockChat = null
        if (S.ui.libDetail && S.ui.libDetail.kind === 'chat') { resetLibDetail(); S.ui.libDetail = null }
      }
      if (!S.ui.dockChat) {
        const note = S.data.notes.find(x => x.id === S.ui.dockNote)
        if (!note) {
          S.ui.dockNote = null
          if (S.ui.libDetail && S.ui.libDetail.kind === 'note') { resetLibDetail(); S.ui.libDetail = null }
        }
      }
      if (!S.ui.dockNote && !S.ui.dockChat) return renderMaterialsPane()
      const w = paneWidthPx('right')
      return h('aside', {
        class: 'wd-peek-dock',
        'aria-label': S.ui.dockChat ? '停靠在右栏阅读的对话' : '停靠在右栏阅读的笔记',
        style: { width: w + 'px' },
      }, h('div', { class: 'wd-dock-inner', 'data-region': 'dock' }, renderDockInner()))
    }

    /* 右栏（材料面板 / 停靠阅读）的分隔条与拖拽逻辑见 19i-pane-resize.js：renderPaneSplitter('right') */