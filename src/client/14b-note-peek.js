/* ───────────────────────── 速读抽屉：在写作窗口里查阅笔记（不关联、不改稿） ───────────────────────── */

    /*
     * 三个动作分开、各管各的：
     *   查阅      —— 单击笔记 → 右侧「速读抽屉」（本文件的 peek 状态），只读，不写正文也不改关联
     *   挂到本章  —— toggleChapterLinkNote：只进「本章材料」，正文一个字不动
     *   写入正文  —— insertNoteExcerpt：在光标处（或正文末尾）插入整条笔记纯文本；速读里选中文字则只插选中的那段
     */

    function currentChapterForLink() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      return hit ? hit.node : null
    }

    /** 停靠到右栏：右栏「本节资料板」临时换成这条笔记的阅读视图，编辑区不被遮挡（边读边写）。 */
    function pinNoteToDock(noteId) {
      const n = S.data.notes.find(x => x.id === noteId)
      if (!n) { toast('笔记不存在或已被删除', 'warn'); return }
      // 助手停靠右轨时让位给停靠阅读，避免「点了停靠却没有出现」
      if (typeof assistantV2YieldDockForPane === 'function') assistantV2YieldDockForPane()
      S.ui.dockNote = noteId
      S.ui.dockChat = null
      S.transient.peek = null
      if (S.ui.focusMode) { S.ui.focusMode = false; S.ui.leftOpen = true; S.ui.rightOpen = true; panePrefs = { left: true, right: true } }
      if (!S.ui.rightOpen) { S.ui.rightOpen = true; panePrefs.right = true }
      saveUiPrefs()
      // 右栏要从「本节资料板」整块换成阅读视图（或反过来）：这是结构变化，分区重绘碰不到还没出现的 dock 区，必须整树重绘
      render()
      if (n.content === undefined) ensureNoteFull(noteId).then(() => { if (S.ui.dockNote === noteId) refreshRegion('dock') })
    }

    /** 取消停靠：右栏回到「本节资料板」。 */
    function unpinNoteDock() {
      if (!S.ui.dockNote && !S.ui.dockChat) return
      S.ui.dockNote = null
      S.ui.dockChat = null
      if (S.ui.libDetail && S.ui.libDetail.kind === 'chat') S.ui.libDetail = null
      saveUiPrefs()
      render()
    }

    /** 停靠阅读的前后翻页顺序：优先当前章节的笔记列表，否则素材页全部写作者笔记。 */
    function dockNavList(noteId) {
      const ch = currentChapterForLink()
      const linked = ch ? (ch.noteIds || []).filter(id => S.data.notes.some(n => n.id === id)) : []
      const fallback = typeof authorNotes === 'function' ? authorNotes().map(n => n.id) : S.data.notes.map(n => n.id)
      const base = linked.includes(noteId) && linked.length > 1 ? linked : fallback
      return base.includes(noteId) ? base : [noteId, ...base]
    }

    /** 打开速读抽屉；listIds 是「上一条 / 下一条」的翻阅顺序（缺省为素材页完整写作者笔记列表）。 */
    function openNotePeek(noteId, listIds) {
      const n = S.data.notes.find(x => x.id === noteId)
      if (!n) { toast('笔记不存在或已被删除', 'warn'); return }
      // 已经停靠到右栏时：直接换右栏里显示的那条，不再弹抽屉
      if (S.ui.dockNote) {
        S.ui.dockNote = noteId
        S.transient.peek = null
        saveUiPrefs()
        if (n.content === undefined) ensureNoteFull(noteId).then(() => refreshRegion('dock'))
        refreshRegion('dock')
        return
      }
      const fallbackIds = typeof authorNotes === 'function' ? authorNotes().map(x => x.id) : S.data.notes.map(x => x.id)
      const list = (Array.isArray(listIds) && listIds.length ? listIds : fallbackIds)
        .filter(id => S.data.notes.some(x => x.id === id))
      if (!list.includes(noteId)) list.unshift(noteId)
      S.transient.peek = { kind: 'note', id: noteId, list }
      if (n.content === undefined) {
        ensureNoteFull(noteId).then(() => {
          if (S.transient.peek && S.transient.peek.kind === 'note' && S.transient.peek.id === noteId) refreshRegion('center')
        })
      }
      refreshRegion('center')
    }

    function closeNotePeek() {
      if (!S.transient.peek) return
      S.transient.peek = null
      refreshRegion('center')
    }

    function peekStep(dir) {
      if (S.ui.dockNote) {
        const list = dockNavList(S.ui.dockNote)
        if (list.length < 2) return
        const i = list.indexOf(S.ui.dockNote)
        const j = (i < 0 ? 0 : i + dir + list.length) % list.length
        if (list[j] === S.ui.dockNote) return
        S.ui.dockNote = list[j]
        saveUiPrefs()
        const next = S.data.notes.find(x => x.id === S.ui.dockNote)
        if (next && next.content === undefined) ensureNoteFull(next.id).then(() => refreshRegion('dock'))
        refreshRegion('dock')
        return
      }
      const pk = S.transient.peek
      if (!pk || pk.kind !== 'note') return
      const list = pk.list || []
      if (list.length < 2) return
      const i = list.indexOf(pk.id)
      const j = (i < 0 ? 0 : i + dir + list.length) % list.length
      if (list[j] === pk.id) return
      openNotePeek(list[j], list)
    }

    /** 把笔记挂到 / 移出当前章节的「本章材料」。只改关联，不碰正文。返回操作后是否已关联。 */
    function toggleChapterLinkNote(noteId) {
      const ch = currentChapterForLink()
      if (!ch) { toast('请先在左侧大纲选择一个章节', 'warn'); return false }
      const ids = ch.noteIds || []
      const had = ids.includes(noteId)
      ch.noteIds = had ? ids.filter(x => x !== noteId) : [...ids, noteId]
      if (typeof boardPlanSyncAssociation === 'function') boardPlanSyncAssociation(ch, had ? [] : [noteId], had ? [noteId] : [])
      scheduleSave()
      refreshChapterView()
      toast(had ? `已从「${ch.title}」的材料中移除` : `已加入「${ch.title}」的材料（不写入正文）`)
      return !had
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
      if (!pickedText && isZoteroSourcedNote(note) && typeof insertNoteFullIntoChapter === 'function') {
        insertNoteFullIntoChapter(note)
        return
      }
      const text = noteExcerptText(note, pickedText)
      if (!text) { toast('这条笔记没有可插入的文字', 'warn'); return }
      const ta = typeof draftTextarea === 'function' ? draftTextarea() : null
      const hasPos = (ta && document.activeElement === ta && currentPaper.chapterId === ch.id)
        || (S.transient.caret && S.transient.caret.chapterId === ch.id)
      const handle = typeof richHandleForMaterial === 'function' ? richHandleForMaterial(ch) : null
      if (handle && typeof insertRichEditorPlainText === 'function' && insertRichEditorPlainText(handle, text)) {
        scheduleSave()
        try { handle.focus() } catch { /* ignore */ }
      } else {
        insertDraftText(ch, text)
      }
      if (pickedText) toast(`已插入选中的文字（${text.length} 字）`)
      else toast(hasPos ? `已插入笔记全文（${text.length} 字）· ⌘Z 可撤销` : `已把笔记全文（${text.length} 字）插到正文末尾`)
    }

    /** 速读正文里当前选中的文字（不在速读正文里选的就不算）。 */
    function peekSelectionText() {
      const box = rootEl && rootEl.querySelector('.wd-peek-body')
      if (!box) return ''
      const sel = window.getSelection && window.getSelection()
      if (!sel || sel.isCollapsed || !sel.rangeCount) return ''
      const range = sel.getRangeAt(0)
      if (!box.contains(range.commonAncestorContainer)) return ''
      return String(sel.toString() || '').trim()
    }

    function renderNotePeekDrawer() {
      const pk = S.transient.peek
      if (!pk || pk.kind !== 'note' || S.ui.mode !== 'write' || !S.data.project) return null
      const note = S.data.notes.find(x => x.id === pk.id)
      if (!note) return null
      const list = pk.list || []
      const idx = list.indexOf(pk.id)
      const multi = list.length > 1
      const ch = currentChapterForLink()
      const linked = !!(ch && (ch.noteIds || []).includes(note.id))

      const bodyBox = h('div', { class: 'wd-peek-body wd-scroll', 'data-scroll-key': 'peek:' + note.id, tabindex: '0' })
      bodyBox.appendChild(noteReadMeta(note))
      if (isNoteTruncated(note)) {
        bodyBox.appendChild(h('div', { class: 'wd-err-text', style: { margin: '0 0 10px' } }, '这条笔记在导入时只拿到一小段内容（可能被截断），内容不完整。可点「在 Zotero 中打开」查看原文，或重新导入。'))
      }
      if (isImageNote(note)) bodyBox.appendChild(buildNoteImage(note))
      if (note.content === undefined) bodyBox.appendChild(h('div', { class: 'wd-empty' }, '正在读取全文…'))
      else bodyBox.appendChild(buildNoteRendered(note.content, note.doc))
      const srcHint = noteSourceHint(note)
      if (srcHint) bodyBox.appendChild(h('div', { class: 'wd-form-hint', style: { marginTop: '14px' } }, srcHint))

      const insLabel = h('span', null, '插入笔记全文')
      const insBtn = h('button', {
        class: 'wd-btn wd-btn-sm',
        title: '插入到当前章节正文的光标处（光标不在正文时插到末尾）。在速读里选中一段文字后，只插入选中的那段。',
        onClick: () => {
          const picked = peekSelectionText()
          insertNoteExcerpt(note, picked || undefined)
        },
      }, ic('note', 12), insLabel)
      // 点按钮时不抢走速读正文里的文字选区（否则选中的那段会先被折叠，读不到）
      insBtn.addEventListener('mousedown', e => e.preventDefault())
      const syncInsLabel = () => {
        if (!insBtn.isConnected) return
        const picked = peekSelectionText()
        insLabel.textContent = picked ? '插入选中的文字' : '插入笔记全文'
        insBtn.classList.toggle('wd-btn-primary', !!picked)
      }
      for (const ev of ['mouseup', 'keyup', 'touchend']) bodyBox.addEventListener(ev, () => setTimeout(syncInsLabel, 0))
      bodyBox.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); closeNotePeek() } })

      const linkBtn = h('button', {
        class: 'wd-btn wd-btn-sm' + (linked ? ' wd-btn-primary' : ''),
        disabled: !ch,
        title: !ch ? '先在左侧大纲选择一个章节' : linked ? `已关联到「${ch.title}」，点击从本章材料移除` : `加入「${ch.title}」的材料（不写入正文）`,
        onClick: () => toggleChapterLinkNote(note.id),
      }, ic(linked ? 'check' : 'plus', 12), linked ? '已在本章' : '加入本章')

      const head = h('div', { class: 'wd-peek-head' },
        h('div', { class: 'wd-peek-headmain' },
          h('span', { class: 'wd-peek-kicker' }, '速读'),
          h('div', { class: 'wd-peek-title', title: noteCardLead(note, 90) }, noteCardLead(note, 90)),
          (() => { const src = noteSourceLabel(note); return src && src !== noteCardLead(note, 90) ? h('div', { class: 'wd-peek-src', title: src }, src) : null })(),
        ),
        h('div', { class: 'wd-peek-nav' },
          multi ? h('button', { class: 'wd-iconbtn', title: '上一条（↑ / ←）', 'aria-label': '上一条笔记', onClick: () => peekStep(-1) }, ic('up', 13)) : null,
          multi ? h('span', { class: 'wd-peek-pos' }, `${idx < 0 ? 1 : idx + 1} / ${list.length}`) : null,
          multi ? h('button', { class: 'wd-iconbtn', title: '下一条（↓ / →）', 'aria-label': '下一条笔记', onClick: () => peekStep(1) }, ic('down', 13)) : null,
          h('button', { class: 'wd-iconbtn', title: '停靠到右栏（边读边写，不遮挡编辑区）', 'aria-label': '停靠到右栏', onClick: () => pinNoteToDock(note.id) }, ic('pin', 13)),
          h('button', { class: 'wd-iconbtn', title: '关闭（Esc）', 'aria-label': '关闭速读', onClick: closeNotePeek }, ic('close', 13)),
        ),
      )

      const foot = h('div', { class: 'wd-peek-foot' },
        linkBtn,
        insBtn,
        h('span', { class: 'grow' }),
        note.source && note.source.kind === 'file-block'
          ? h('button', { class: 'wd-btn wd-btn-sm', title: '回到原文：在文件里定位这一段（黄色标记）', onClick: () => openSourceLocateModal(note) }, ic('file', 12), '回到原文')
          : note.source ? h('button', { class: 'wd-btn wd-btn-sm', title: '在 Zotero 中打开这条笔记的来源', onClick: () => openExternal('note', note.id) }, ic('external', 12)) : null,
        h('button', { class: 'wd-btn wd-btn-sm', title: '切到「笔记」视图阅读 / 编辑这条笔记', onClick: () => { closeNotePeek(); openNoteModal(note.id) } }, ic('pen', 12), '编辑'),
      )

      return h('aside', { class: 'wd-peek', role: 'complementary', 'aria-label': '速读抽屉' }, head, bodyBox, foot)
    }

    /* —— 停靠到右栏的阅读视图（右栏宽可拖，边读边写） —— */

    /** 停靠阅读的头 / 正文 / 动作条三件套（由 renderDockPane 与 REGION_BUILDERS.dock 共用）。 */
    function buildDockParts(note) {
      if (!note) return null
      const list = dockNavList(note.id)
      const idx = list.indexOf(note.id)
      const multi = list.length > 1
      const ch = currentChapterForLink()
      const linked = !!(ch && (ch.noteIds || []).includes(note.id))

      const dockLead = noteCardLead(note, 90)
      const dockSrc = noteSourceLabel(note)
      const backToPlan = S.ui.mode === 'write' && S.ui.matTab === 'plan'
      const backLabel = backToPlan ? '‹ 规划' : '‹ 材料'
      const backTitle = backToPlan ? '关闭笔记，回到写作规划' : '取消停靠，回到本节资料板'
      const head = h('div', { class: 'wd-peek-head' },
        h('button', { class: 'wd-btn wd-btn-sm wd-dock-back', title: backTitle, 'aria-label': backToPlan ? '返回规划' : '返回材料', onClick: unpinNoteDock }, backLabel),
        h('div', { class: 'wd-peek-headmain' },
          h('span', { class: 'wd-peek-kicker' }, '停靠阅读'),
          h('div', { class: 'wd-peek-title', title: dockLead }, dockLead),
          dockSrc && dockSrc !== dockLead ? h('div', { class: 'wd-peek-src', title: dockSrc }, dockSrc) : null,
        ),
        h('div', { class: 'wd-peek-nav' },
          multi ? h('button', { class: 'wd-iconbtn', title: '上一条（↑ / ←）', 'aria-label': '上一条笔记', onClick: () => peekStep(-1) }, ic('up', 13)) : null,
          multi ? h('span', { class: 'wd-peek-pos' }, `${idx < 0 ? 1 : idx + 1} / ${list.length}`) : null,
          multi ? h('button', { class: 'wd-iconbtn', title: '下一条（↓ / →）', 'aria-label': '下一条笔记', onClick: () => peekStep(1) }, ic('down', 13)) : null,
          h('button', { class: 'wd-iconbtn wd-dock-unpin', title: backTitle, 'aria-label': backToPlan ? '返回规划' : '取消停靠', onClick: unpinNoteDock }, ic('pin', 13)),
        ),
      )

      const bodyBox = h('div', { class: 'wd-peek-body wd-scroll wd-dock-body', 'data-scroll-key': 'dock:' + note.id, tabindex: '0' })
      bodyBox.appendChild(noteReadMeta(note))
      if (isNoteTruncated(note)) {
        bodyBox.appendChild(h('div', { class: 'wd-err-text', style: { margin: '0 0 10px' } }, '这条笔记在导入时只拿到一小段内容（可能被截断），内容不完整。可点「在 Zotero 中打开」查看原文，或重新导入。'))
      }
      if (isImageNote(note)) bodyBox.appendChild(buildNoteImage(note))
      if (note.content === undefined) bodyBox.appendChild(h('div', { class: 'wd-empty' }, '正在读取全文…'))
      else bodyBox.appendChild(buildNoteRendered(note.content, note.doc))
      const srcHint = noteSourceHint(note)
      if (srcHint) bodyBox.appendChild(h('div', { class: 'wd-form-hint', style: { marginTop: '14px' } }, srcHint))

      const insLabel = h('span', null, '插入笔记全文')
      const insBtn = h('button', {
        class: 'wd-btn wd-btn-sm',
        title: '把整条笔记文字插入到当前章节正文的光标处（光标不在正文时插到末尾）；在阅读区选中一段文字后，只插入选中的那段。',
        onClick: () => {
          const picked = peekSelectionText()
          insertNoteExcerpt(note, picked || undefined)
        },
      }, ic('note', 12), insLabel)
      insBtn.addEventListener('mousedown', e => e.preventDefault())
      const syncInsLabel = () => {
        if (!insBtn.isConnected) return
        const picked = peekSelectionText()
        insLabel.textContent = picked ? '插入选中的文字' : '插入笔记全文'
        insBtn.classList.toggle('wd-btn-primary', !!picked)
      }
      for (const ev of ['mouseup', 'keyup', 'touchend']) bodyBox.addEventListener(ev, () => setTimeout(syncInsLabel, 0))
      bodyBox.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); unpinNoteDock() } })

      const foot = h('div', { class: 'wd-peek-foot' },
        h('button', {
          class: 'wd-btn wd-btn-sm' + (linked ? ' wd-btn-primary' : ''),
          disabled: !ch,
          title: !ch ? '先在左侧大纲选择一个章节' : linked ? `已关联到「${ch.title}」，点击从本章材料移除` : `加入「${ch.title}」的材料（不写入正文）`,
          onClick: () => toggleChapterLinkNote(note.id),
        }, ic(linked ? 'check' : 'plus', 12), linked ? '已在本章' : '加入本章'),
        insBtn,
        h('span', { class: 'grow' }),
        note.source && note.source.kind === 'file-block'
          ? h('button', { class: 'wd-btn wd-btn-sm', title: '回到原文：在文件里定位这一段（黄色标记）', onClick: () => openSourceLocateModal(note) }, ic('file', 12), '回到原文')
          : note.source ? h('button', { class: 'wd-btn wd-btn-sm', title: '在 Zotero 中打开这条笔记的来源', onClick: () => openExternal('note', note.id) }, ic('external', 12)) : null,
        h('button', { class: 'wd-btn wd-btn-sm', title: '切到「笔记」视图阅读 / 编辑这条笔记', onClick: () => openNoteModal(note.id) }, ic('pen', 12), '编辑'),
      )
      return [head, bodyBox, foot]
    }

    function renderDockPane() {
      // 批次 12：对话链接（大纲里点击）也停靠在右栏；与笔记停靠共用同一个右栏坑位
      if (S.ui.dockChat) {
        const ws = typeof libChatsWorkspace === 'function' ? libChatsWorkspace() : null
        const sess = ws && Array.isArray(ws.sessions) ? (ws.sessions.find(s => s && s.id === S.ui.dockChat) || null) : null
        if (!sess) {
          S.ui.dockChat = null
          if (S.ui.libDetail && S.ui.libDetail.kind === 'chat') S.ui.libDetail = null
        } else {
          if (!S.ui.libDetail || S.ui.libDetail.kind !== 'chat' || S.ui.libDetail.id !== S.ui.dockChat) S.ui.libDetail = { kind: 'chat', id: S.ui.dockChat }
          const cw = paneWidthPx('right')
          return h('aside', { class: 'wd-peek-dock', 'aria-label': '停靠在右栏阅读的对话', style: { width: cw + 'px' } },
            h('div', { class: 'wd-dock-inner', 'data-region': 'dock' },
              renderPaneHeader({
                title: '对话详情', className: 'wd-side-head',
                onClose: () => { S.ui.dockChat = null; if (S.ui.libDetail && S.ui.libDetail.kind === 'chat') S.ui.libDetail = null; saveUiPrefs(); render() },
                closeTitle: '收起右栏面板', side: 'right', closeKey: 'chat-dock',
              }),
              typeof renderLibDetail === 'function' ? renderLibDetail({ backLabel: '对话' }) : null,
            ))
        }
      }
      const note = S.data.notes.find(x => x.id === S.ui.dockNote)
      if (!note) { S.ui.dockNote = null; return renderMaterialsPane() }
      const w = paneWidthPx('right')
      return h('aside', { class: 'wd-peek-dock', 'aria-label': '停靠在右栏阅读的笔记', style: { width: w + 'px' } },
        h('div', { class: 'wd-dock-inner', 'data-region': 'dock' }, buildDockParts(note)),
      )
    }

    /* 右栏（材料面板 / 停靠阅读）的分隔条与拖拽逻辑见 19i-pane-resize.js：renderPaneSplitter('right') */
