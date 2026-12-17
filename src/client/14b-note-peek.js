/* ───────────────────────── 速读抽屉：在写作窗口里查阅笔记（不关联、不改稿） ───────────────────────── */

    /*
     * 三个动作分开、各管各的：
     *   查阅      —— 单击笔记 → 右侧「速读抽屉」（本文件的 peek 状态），只读，不写正文也不改关联
     *   挂到本章  —— toggleChapterLinkNote：只进「本章材料」，正文一个字不动
     *   写入正文  —— insertNoteExcerpt：在光标处（或正文末尾）插入摘录块；速读里选中文字则只插选中的那段
     */

    function currentChapterForLink() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      return hit ? hit.node : null
    }

    /** 停靠到右栏：右栏「本章材料」临时换成这条笔记的阅读视图，编辑区不被遮挡（边读边写）。 */
    function pinNoteToDock(noteId) {
      const n = S.data.notes.find(x => x.id === noteId)
      if (!n) { toast('笔记不存在或已被删除', 'warn'); return }
      S.ui.dockNote = noteId
      S.transient.peek = null
      if (S.ui.focusMode) { S.ui.focusMode = false; S.ui.leftOpen = true; S.ui.rightOpen = true; panePrefs = { left: true, right: true } }
      if (!S.ui.rightOpen) { S.ui.rightOpen = true; panePrefs.right = true }
      saveUiPrefs()
      // 右栏要从「本章材料」整块换成阅读视图（或反过来）：这是结构变化，分区重绘碰不到还没出现的 dock 区，必须整树重绘
      render()
      if (n.content === undefined) ensureNoteFull(noteId).then(() => { if (S.ui.dockNote === noteId) refreshRegion('dock') })
    }

    /** 取消停靠：右栏回到「本章材料」。 */
    function unpinNoteDock() {
      if (!S.ui.dockNote) return
      S.ui.dockNote = null
      saveUiPrefs()
      render()
    }

    /** 停靠阅读的前后翻页顺序：优先当前章节的笔记列表，否则资料库全部笔记。 */
    function dockNavList(noteId) {
      const ch = currentChapterForLink()
      const linked = ch ? (ch.noteIds || []).filter(id => S.data.notes.some(n => n.id === id)) : []
      const base = linked.includes(noteId) && linked.length > 1 ? linked : S.data.notes.map(n => n.id)
      return base.includes(noteId) ? base : [noteId, ...base]
    }

    /** 打开速读抽屉；listIds 是「上一条 / 下一条」的翻阅顺序（缺省为资料库完整笔记列表）。 */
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
      const list = (Array.isArray(listIds) && listIds.length ? listIds : S.data.notes.map(x => x.id))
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
      scheduleSave()
      refreshChapterView()
      toast(had ? `已从「${ch.title}」的材料中移除` : `已加入「${ch.title}」的材料（不写入正文）`)
      return !had
    }

    /** 摘录块文本。pickedText 有值时只摘选中的那段（多行每行都加引用前缀）。 */
    function noteExcerptText(note, pickedText) {
      let body
      if (pickedText !== undefined && pickedText !== null) {
        body = String(pickedText).replace(/\r\n/g, '\n').trim().split('\n').map(l => l.trim()).filter(Boolean).join('\n> ')
      } else {
        body = notePlainText(noteText(note)).slice(0, 200)
      }
      return `\n> 【摘录 · ${note.title || '笔记'}】\n> ${body || '（空）'}\n\n`
    }

    /** 在正文光标处插入摘录；正文没有焦点 / 没有记录光标时插到本章末尾。 */
    function insertNoteExcerpt(note, pickedText) {
      const ch = currentChapterForLink()
      if (!ch) { toast('请先在左侧大纲选择一个章节', 'warn'); return }
      const text = noteExcerptText(note, pickedText)
      const ta = document.querySelector('.wd-draft')
      const cur = String(ch.draft || '')
      const focused = ta && document.activeElement === ta
      let pos
      let appended = false
      if (focused) pos = ta.selectionStart
      else if (S.transient.caret && S.transient.caret.chapterId === ch.id) pos = Math.min(S.transient.caret.start, cur.length)
      else { pos = cur.length; appended = true }
      ch.draft = cur.slice(0, pos) + text + cur.slice(pos)
      scheduleSave()
      refreshChapterView()
      const ta2 = document.querySelector('.wd-draft')
      const caret = pos + text.length
      if (ta2) {
        ta2.focus()
        ta2.setSelectionRange(caret, caret)
        S.transient.caret = { chapterId: ch.id, start: caret, end: caret }
      }
      toast(pickedText ? '已插入选中的文字' : (appended ? '已把摘录插到正文末尾' : '已插入摘录'))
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
      if (note.content === undefined) bodyBox.appendChild(h('div', { class: 'wd-empty' }, '正在读取全文…'))
      else bodyBox.appendChild(buildNoteRendered(note.content))
      const srcHint = noteSourceHint(note)
      if (srcHint) bodyBox.appendChild(h('div', { class: 'wd-form-hint', style: { marginTop: '14px' } }, srcHint))

      const insLabel = h('span', null, '插入摘录')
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
        insLabel.textContent = picked ? '插入选中的文字' : '插入摘录'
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
          h('div', { class: 'wd-peek-title', title: note.title || '未命名笔记' }, note.title || '未命名笔记'),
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
        note.source ? h('button', { class: 'wd-btn wd-btn-sm', title: '在 Zotero 中打开这条笔记的来源', onClick: () => openExternal('note', note.id) }, ic('external', 12)) : null,
        h('button', { class: 'wd-btn wd-btn-sm', title: '切到资料库阅读 / 编辑这条笔记', onClick: () => { closeNotePeek(); openNoteModal(note.id) } }, ic('pen', 12), '编辑'),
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

      const head = h('div', { class: 'wd-peek-head' },
        h('button', { class: 'wd-btn wd-btn-sm', title: '取消停靠，回到本章材料列表', onClick: unpinNoteDock }, '‹ 材料'),
        h('div', { class: 'wd-peek-headmain' },
          h('span', { class: 'wd-peek-kicker' }, '停靠阅读'),
          h('div', { class: 'wd-peek-title', title: note.title || '未命名笔记' }, note.title || '未命名笔记'),
        ),
        h('div', { class: 'wd-peek-nav' },
          multi ? h('button', { class: 'wd-iconbtn', title: '上一条（↑ / ←）', 'aria-label': '上一条笔记', onClick: () => peekStep(-1) }, ic('up', 13)) : null,
          multi ? h('span', { class: 'wd-peek-pos' }, `${idx < 0 ? 1 : idx + 1} / ${list.length}`) : null,
          multi ? h('button', { class: 'wd-iconbtn', title: '下一条（↓ / →）', 'aria-label': '下一条笔记', onClick: () => peekStep(1) }, ic('down', 13)) : null,
          h('button', { class: 'wd-iconbtn wd-dock-unpin', title: '取消停靠（回到本章材料）', 'aria-label': '取消停靠', onClick: unpinNoteDock }, ic('pin', 13)),
        ),
      )

      const bodyBox = h('div', { class: 'wd-peek-body wd-scroll wd-dock-body', 'data-scroll-key': 'dock:' + note.id, tabindex: '0' })
      bodyBox.appendChild(noteReadMeta(note))
      if (isNoteTruncated(note)) {
        bodyBox.appendChild(h('div', { class: 'wd-err-text', style: { margin: '0 0 10px' } }, '这条笔记在导入时只拿到一小段内容（可能被截断），内容不完整。可点「在 Zotero 中打开」查看原文，或重新导入。'))
      }
      if (note.content === undefined) bodyBox.appendChild(h('div', { class: 'wd-empty' }, '正在读取全文…'))
      else bodyBox.appendChild(buildNoteRendered(note.content))
      const srcHint = noteSourceHint(note)
      if (srcHint) bodyBox.appendChild(h('div', { class: 'wd-form-hint', style: { marginTop: '14px' } }, srcHint))

      const insLabel = h('span', null, '插入摘录')
      const insBtn = h('button', {
        class: 'wd-btn wd-btn-sm',
        title: '插入到当前章节正文的光标处（光标不在正文时插到末尾）。在阅读区选中一段文字后，只插入选中的那段。',
        onClick: () => {
          const picked = peekSelectionText()
          insertNoteExcerpt(note, picked || undefined)
        },
      }, ic('note', 12), insLabel)
      insBtn.addEventListener('mousedown', e => e.preventDefault())
      const syncInsLabel = () => {
        if (!insBtn.isConnected) return
        const picked = peekSelectionText()
        insLabel.textContent = picked ? '插入选中的文字' : '插入摘录'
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
        note.source ? h('button', { class: 'wd-btn wd-btn-sm', title: '在 Zotero 中打开这条笔记的来源', onClick: () => openExternal('note', note.id) }, ic('external', 12)) : null,
        h('button', { class: 'wd-btn wd-btn-sm', title: '切到资料库阅读 / 编辑这条笔记', onClick: () => openNoteModal(note.id) }, ic('pen', 12), '编辑'),
      )
      return [head, bodyBox, foot]
    }

    function renderDockPane() {
      const note = S.data.notes.find(x => x.id === S.ui.dockNote)
      if (!note) { S.ui.dockNote = null; return renderMaterialsPane() }
      const w = Math.round(Number(S.ui.rightWidth) || 360)
      return h('aside', { class: 'wd-peek-dock', 'aria-label': '停靠在右栏阅读的笔记', style: { width: w + 'px' } },
        h('div', { class: 'wd-dock-inner', 'data-region': 'dock' }, buildDockParts(note)),
      )
    }

    /** 编辑区与右栏停靠阅读之间的可拖拽分隔条（双击恢复 360px）。 */
    function renderDockSplitter() {
      return h('div', {
        class: 'wd-split', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': '拖动调整右栏宽度',
        title: '拖动调整右栏宽度；双击恢复默认 360px',
        onPointerdown: e => startDockResize(e),
        onDblclick: () => { S.ui.rightWidth = 360; saveUiPrefs(); refreshChapterView() },
      })
    }

    function startDockResize(e) {
      if (e.button !== undefined && e.button !== 0) return
      e.preventDefault()
      const ws = rootEl && rootEl.querySelector('.wd-ws')
      const aside = rootEl && rootEl.querySelector('.wd-peek-dock')
      if (!ws || !aside) return
      const rect = ws.getBoundingClientRect()
      try { e.currentTarget.setPointerCapture && e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
      const onMove = ev => {
        const max = Math.max(260, Math.min(720, rect.width * 0.55))
        const w = Math.round(Math.max(260, Math.min(max, rect.right - ev.clientX)))
        S.ui.rightWidth = w
        aside.style.width = w + 'px'
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        document.body.classList.remove('wd-col-resizing')
        saveUiPrefs()
      }
      document.body.classList.add('wd-col-resizing')
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }
