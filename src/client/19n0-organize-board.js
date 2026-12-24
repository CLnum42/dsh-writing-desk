    function boardMiddleCol() {
      const key = orgChapterId()
      if (!key) return boardColumns().length ? boardPickGate() : boardGate()
      const hit = findChapter(S.data.outline || [], key)
      if (!hit) return boardPickGate()
      const lvl = levelName(hit.depth)
      const title = boardColTitle(key)
      const sections = boardPlanSections(key)
      const rootNode = hit.node
      // 打开即完成旧数据迁移（plan 纯文本 + noteIds → planDoc）
      sections.forEach(sec => { boardPlanEnsureDoc(sec.node) })
      const chrome = boardPlanBuildChrome(hit, sections)

      // 中栏标题：只显示作者写的节点标题（不带自动派生编号），可直接编辑并实时同步到左侧大纲与自动保存
      const archived = projectIsArchived()
      const titleInput = h('input', {
        class: 'wd-board-title-input',
        type: 'text',
        value: nodeTitle(rootNode, hit.depth),
        placeholder: `未命名${lvl}`,
        'aria-label': `${lvl}标题`,
        title: archived ? '项目已归档，当前为只读；取消归档后才能修改章节标题' : '可直接修改标题，自动同步到左侧大纲',
        spellcheck: 'false',
        maxlength: '200',
      })
      if (archived) titleInput.readOnly = true
      const syncOutlineTitle = text => {
        try {
          if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return
          const rows = rootEl.querySelectorAll(`.wd-node-row[data-chapter-id="${key}"]`)
          for (const r of rows) {
            const t = r.querySelector ? r.querySelector('.wd-node-title') : null
            if (t) t.textContent = text || `未命名${lvl}`
          }
        } catch { /* ignore */ }
      }
      let titleBeforeEdit = String(rootNode.title || '')
      titleInput.addEventListener('focus', () => {
        const h2 = findChapter(S.data.outline || [], key)
        titleBeforeEdit = h2 ? String(h2.node.title || '') : titleBeforeEdit
      })
      titleInput.addEventListener('input', () => {
        if (archived) { titleInput.value = String(rootNode.title || ''); return }
        const h2 = findChapter(S.data.outline || [], key)
        if (!h2) return
        const clean = String(titleInput.value || '').replace(/\s+/g, ' ').trim()
        if (!clean) { syncOutlineTitle(''); return }
        if (h2.node.title !== clean) { h2.node.title = clean; scheduleSave() }
        syncOutlineTitle(clean)
      })
      titleInput.addEventListener('keydown', e => {
        e.stopPropagation()
        if (e.key === 'Enter') { e.preventDefault(); titleInput.blur() }
        else if (e.key === 'Escape') {
          e.preventDefault()
          const h2 = findChapter(S.data.outline || [], key)
          if (h2 && h2.node.title !== titleBeforeEdit) { h2.node.title = titleBeforeEdit; scheduleSave() }
          titleInput.value = titleBeforeEdit
          syncOutlineTitle(titleBeforeEdit)
          titleInput.blur()
        }
      })
      titleInput.addEventListener('blur', () => {
        if (archived) return
        const h2 = findChapter(S.data.outline || [], key)
        if (!h2) return
        const clean = String(titleInput.value || '').replace(/\s+/g, ' ').trim()
        if (!clean) {
          if (h2.node.title !== titleBeforeEdit) { h2.node.title = titleBeforeEdit; scheduleSave() }
          titleInput.value = titleBeforeEdit
          syncOutlineTitle(titleBeforeEdit)
        } else {
          if (titleInput.value !== clean) titleInput.value = clean
          if (h2.node.title !== clean) { h2.node.title = clean; scheduleSave() }
          syncOutlineTitle(clean)
        }
      })

      // 与 ③ 章节 / ④ 全稿同一结构：顶栏在纸外 → 滚动区 → 纸卡（标题 + 各小节规划）→ 底栏
      const paper = h('div', { class: 'wd-plan-paper' },
        h('header', { class: 'wd-board-head' },
          titleInput,
          h('span', { class: 'grow' }),
          h('button', {
            class: 'wd-iconbtn',
            type: 'button',
            title: '章节操作',
            'aria-label': '章节操作',
            onClick: e => openMenu(e.currentTarget, [
              { label: `打开这一${lvl}`, icon: 'pen', onClick: () => boardOpenChapter(hit.node) },
              { label: '重命名', hint: '双击标题', icon: 'note', disabled: archived, onClick: () => { if (!(startOutlineRename(hit.node.id))) boardRenameChapter(hit.node) } },
            ], 'right'),
          }, ic('more', 13)),
        ),
        sections.map(sec => boardPlanSection(sec)),
      )

      const el = h('section', {
        class: 'wd-org-board wd-org-board-rich',
        dataset: { chapterId: key },
        'aria-label': `本${lvl}大纲规划：${title}`,
      },
        chrome.top,
        h('div', { class: 'wd-scroll wd-plan-scroll', 'data-scroll-key': 'org-plan' }, paper),
        chrome.foot,
      )
      boardPlanPaintChrome()
      boardPlanQueueMount(el)
      return el
    }

    function boardPaintBar() {
      if (!S.transient.boardBarHost) return
      S.transient.boardBarHost.innerHTML = ''
      const bar = buildBatchBar('note', () => { if (S.transient.libListRefresh) S.transient.libListRefresh() })
      if (bar) S.transient.boardBarHost.appendChild(bar)
    }

    /* —— 右栏：全部笔记清单（或正在阅读 / 编辑的那一条） —— */

    function boardPoolNotes() {
      const q = S.ui.noteFilter.trim().toLowerCase()
      // ② 大纲右栏「全部笔记」只放写作者的笔记；Zotero 批注留在 ① 批注页，提炼为笔记后才进入这里
      // 设置里开启「未整理不进正文候选」时，收件箱笔记不进入写作侧候选
      const pool = writingNoteCandidates(authorNotes())
      const list = sortedNotes(pool.filter(n => notePassesBoardFilter(n, q)))
      return S.ui.boardHideUsed ? list.filter(n => !usageOf('note', n.id).length) : list
    }

    /** ② 右栏卡片时间：今天写「今天 HH:mm」，更早用短日期（与 ① 清单同一口径，不再每条都顶着一串数字）。 */
    function boardNoteTime(iso) {
      if (!iso) return ''
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return ''
      const now = new Date()
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) {
        const p = n => String(n).padStart(2, '0')
        return `今天 ${p(d.getHours())}:${p(d.getMinutes())}`
      }
      return fmtTime(iso)
    }

    function boardPoolItems(list, key, canDrop) {
      const poolHasNotes = (authorNotes().length) > 0
      if (!poolHasNotes) return emptyState({ icon: 'note', title: '还没有笔记', hint: '点右上角 ⋯ 里的「新建笔记」从零写一条，或「导入笔记」从 Zotero / 本机导入；也可以先去 ① 素材的「批注」把有用的批注转为笔记。' })
      if (!list.length) {
        const hiddenInbox = writingHideInboxEnabled() ? authorNotes().filter(noteInInbox).length : 0
        const hint = hiddenInbox
          ? `已隐藏 ${hiddenInbox} 条未整理笔记；在「设置 → 写作习惯」关闭「未整理不进正文候选」可显示。`
          : (S.ui.boardHideUsed ? '关闭上方「只看未归类」可显示已挂章节的笔记。' : undefined)
        return emptyState({ icon: S.ui.boardHideUsed ? 'check' : 'search', title: S.ui.boardHideUsed ? '没有未归类的笔记。' : '没有匹配的笔记。', hint })
      }
      // 同一来源连续出现时，后续卡片不再重复来源行（与 ① 素材清单同一套去重口径）
      let prevSrc = null
      return list.map(n => {
        const src = boardSourceLabel(n) || ''
        const hideSource = !!src && src === prevSrc
        prevSrc = src || null
        return boardPoolRow(n, key, canDrop, { hideSource })
      })
    }

    /** 右栏的一行：可拖到中栏对应小节（= 挂到该节点），行尾 ＋ / ✓ 是键盘可达的同一动作（挂到当前选中节点）。 */
    function boardPoolRow(n, key, canDrop, opts) {
      const o = opts || {}
      const archived = projectIsArchived()
      const canDropNow = canDrop && !archived
      const color = noteColorOf(n)
      const inChapter = !!key && boardChapterNoteIds(key).includes(n.id)
      const inScope = !!key && boardScopeNodeIds(key).some(k => boardChapterNoteIds(k).includes(n.id))
      const scopeSet = new Set(key ? boardScopeNodeIds(key) : [])
      const others = usageOf('note', n.id).filter(x => !scopeSet.has(x.node.id))
      const lead = noteCardLead(n, 90)
      const preview = noteCardPreview(n, 110)
      const row = h('div', {
        class: 'wd-org-row' + (isActiveLibDetail('note', n.id) ? ' active' : '') + (inScope ? ' in-chapter' : ''),
        draggable: canDropNow ? 'true' : null,
        dataset: { noteId: n.id },
        title: canDropNow ? `单击打开；拖到中间规划稿的落点 = 在该处插入笔记链接（当前选的是「${boardColTitle(key)}」）` : '单击打开',
      },
        canDropNow ? h('span', { class: 'wd-drag-handle', 'aria-hidden': 'true' }, ic('grip', 14)) : null,
        h('div', { class: 'wd-li-main' },
          h('div', { class: 't' }, lead),
          preview ? h('div', { class: 'x wd-note-preview' }, preview) : null,
          o.hideSource ? null : noteCardSourceLine(n),
          h('div', { class: 's' },
            color ? colorSwatch(color, 9) : null,
            noteAiSummaryText(n) ? h('span', { class: 'wd-badge wd-badge-accent', title: '主行是 AI 生成的内容摘要' }, 'AI 摘要') : null,
            noteAiSummaryStale(n) ? h('span', { class: 'wd-badge wd-badge-warn', title: '笔记内容在生成摘要后改过，可重新生成摘要' }, '摘要待更新') : null,
            n.kind === 'zotero-annotation' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 批注')
              : n.kind === 'zotero-note' ? h('span', { class: 'wd-badge wd-badge-accent' }, 'Zotero 笔记')
                : n.kind === 'file-block' ? h('span', { class: 'wd-badge wd-badge-accent', title: (n.source && n.source.fileName) || '' }, '文件段落')
                  : n.kind === 'image-note' ? h('span', { class: 'wd-badge wd-badge-accent', title: (n.source && n.source.fileName) || '' }, '图片')
                    : n.source && n.source.kind === 'local-file' ? h('span', { class: 'wd-badge wd-badge-accent', title: n.source.fileName || '' }, '导入文档')
                      : null,
            isNoteTruncated(n) ? h('span', { class: 'wd-badge wd-badge-err', title: '导入时只拿到一小段内容，可能被截断' }, '内容异常') : null,
            n.edited ? h('span', { class: 'wd-badge wd-badge-warn', title: '你手动修改过，重新导入 Zotero 时会保留你的修改' }, '已修改') : null,
            inScope ? h('span', { class: 'wd-badge wd-badge-ok', title: inChapter ? `已经挂在「${boardColTitle(key)}」` : '已经挂在当前大纲范围内的小节下' }, inChapter ? '在本章' : '在本节') : null,
            others.length ? h('span', { class: 'wd-badge', title: '已挂在：' + others.map(x => x.node.title || '未命名章节').join('、') }, `已用于 ${others.length} 章`) : null,
            (n.tags || []).slice(0, 2).map(t => h('span', null, '#' + t)),
            h('span', null, boardNoteTime(n.updatedAt)),
          ),
        ),
        key ? h('button', {
          class: 'wd-iconbtn wd-li-link' + (inChapter ? ' linked' : ''),
          type: 'button', disabled: archived,
          title: archived ? '项目已归档，当前为只读；取消归档后才能修改章节关联' : (inChapter ? `已挂在「${boardColTitle(key)}」，点击移出` : `挂到「${boardColTitle(key)}」（不写入正文）`),
          'aria-label': inChapter ? '从本章材料移出' : '挂到本章材料',
          onClick: e => { e.stopPropagation(); boardToggleChapter(n.id, key) },
        }, ic(inChapter ? 'check' : 'plus', 13)) : (boardColumns().length ? (() => {
          const titles = linkedChapterTitles(n.id)
          return h('button', {
            class: 'wd-iconbtn wd-li-link' + (titles.length ? ' linked' : ''),
            type: 'button', disabled: archived,
            title: archived ? '项目已归档，当前为只读；取消归档后才能修改章节关联' : (titles.length ? `已挂在：${titles.join('、')}。点击选择要挂的章节` : '挂到章节…（不写入正文）'),
            'aria-label': '挂到章节…',
            'aria-haspopup': 'menu',
            onClick: e => { e.stopPropagation(); openMenu(e.currentTarget, noteChapterMenuItems(n.id), 'right') },
          }, ic(titles.length ? 'check' : 'plus', 13))
        })() : null),
        noteOpenDefaultBtn(n, 'wd-li-open'),
      )
      row.addEventListener('click', e => {
        const t = e.target
        if (t && t.closest && (t.closest('.wd-li-link') || t.closest('.wd-note-open'))) return
        openLibDetail('note', n.id)
      })
      // 悬停即开始预取 Zotero 截图 / 回链，点开右栏详情时首帧直接显示
      row.addEventListener('mouseenter', () => { { try { prefetchNoteZoteroMedia(n, { high: true }) } catch { /* ignore */ } } })
      if (canDropNow) {
        const orgScope = () => (row.closest ? (row.closest('.wd-org') || rootEl) : rootEl)
        row.addEventListener('dragstart', e => {
          // 拖到左栏章节行仍可挂接（S.transient.boardDrag）；拖到规划稿落点则按材料拖放插入全文（startMaterialDrag）
          S.transient.boardDrag = { noteId: n.id, fromKey: null }
          row.classList.add('dragging')
          boardSetDragging(true, orgScope())
          startMaterialDrag(e, 'note', n)
        })
        row.addEventListener('dragend', () => {
          S.transient.boardDrag = null
          row.classList.remove('dragging')
          boardClearMark()
          boardSetDragging(false, orgScope())
        })
      }
      return row
    }

    /** 右栏清单的局部重绘（搜索 / 筛选 / 排序 / 颜色只影响右栏，中栏与左栏不动）。 */
    function boardPaintPool() {
      const els = S.transient.boardPoolEls
      if (!els || !els.list) return
      const top = els.list.scrollTop
      els.list.innerHTML = ''
      const tab = els.tab || 'notes'
      if (tab === 'annos') {
        const list = boardAnnoList()
        if (els.count) els.count.textContent = String(list.length)
        appendChildren(els.list, [boardAnnoItems(list, els.key, els.canDrop)])
      } else if (tab === 'chats') {
        const list = boardChatList()
        if (els.count) els.count.textContent = String(list.length)
        appendChildren(els.list, [boardChatItems(list, els.key, els.canDrop)])
      } else {
        const list = boardPoolNotes()
        if (els.count) els.count.textContent = String(list.length)
        appendChildren(els.list, [boardPoolItems(list, els.key, els.canDrop)])
        if (els.colorHost) noteColorBar(els.colorHost, boardPaintPool)
      }
      els.list.scrollTop = top
    }

    /* —— ② 大纲右栏：三页签（笔记 / 批注 / 对话） —— */

    function boardRightTabKey() {
      const t = S.ui.boardRightTab
      return t === 'annos' || t === 'chats' ? t : 'notes'
    }

    /* —— 批注页签：Zotero 阅读摘录 + 文献引用信息；拖到规划稿落点 = 摘录 + 自动引用 —— */

    function boardAnnoList() {
      const annos = annotationNotes()
      const q = String(S.ui.boardAnnoFilter || '').trim().toLowerCase()
      const srcFilter = String(S.ui.boardAnnoSource || '')
      const colorFilter = String(S.ui.boardAnnoColor || '')
      const list = annos.filter(n => {
        if (srcFilter && annoSourceKeyOf(n) !== srcFilter) return false
        if (colorFilter && annoColorKeyOf(n) !== colorFilter) return false
        if (!q) return true
        const cite = annotationCitationFor(n)
        return `${n.title || ''} ${annoPlainText(n)} ${(n.tags || []).join(' ')} ${annoWorkLabel(n)} ${(cite && cite.preview) || ''}`.toLowerCase().includes(q)
      })
      return list.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    }

    function boardAnnoRow(n, key, canDrop) {
      const archived = projectIsArchived()
      const canDropNow = canDrop && !archived
      const active = isActiveLibDetail('note', n.id)
      const color = noteColorOf(n)
      const plain = annoPlainText(n)
      const quote = (clipNoteText(plain, 140)) || '（空批注）'
      const cite = annotationCitationFor(n)
      const citeText = cite && cite.preview ? cite.preview : ''
      const srcText = annoSourceHeading(n)
      const prom = promotedNoteOfAnnotation(n.id)
      const row = h('div', {
        class: 'wd-org-row wd-anno-pool-row' + (active ? ' active' : ''),
        dataset: { annoId: n.id },
        draggable: canDropNow ? 'true' : null,
        title: canDropNow ? '单击打开；拖到中间规划稿的落点 = 在该处插入带文献出处的批注引用链接（点击可打开这条批注）' : '单击打开',
      },
        canDropNow ? h('span', { class: 'wd-drag-handle', 'aria-hidden': 'true' }, ic('grip', 14)) : null,
        h('div', { class: 'wd-li-main' + (color ? ' wd-anno-pool-main' : ''), style: color ? { borderLeftColor: color } : null },
          h('div', { class: 't wd-anno-pool-quote' }, quote),
          h('div', { class: 'wd-anno-pool-src' },
            color ? colorSwatch(color, 8) : null,
            h('span', { class: 'wd-anno-pool-work', title: srcText }, srcText || '未知来源'),
            citeText
              ? h('span', { class: 'wd-anno-pool-cite', title: '拖进大纲时会自动生成这条引用' }, citeText)
              : h('span', { class: 'wd-anno-pool-nocite', title: '文献未收录：拖进大纲会插入带来源出处的批注引用链接' }, '文献未收录'),
          ),
          (prom || (n.tags || []).length) ? h('div', { class: 's' },
            prom ? h('span', { class: 'wd-badge wd-badge-ok', title: `已提炼为笔记：${prom.title || '未命名笔记'}` }, '已提炼') : null,
            (n.tags || []).slice(0, 2).map(t => h('span', null, '#' + t)),
          ) : null,
        ),
        zoteroOpenIconBtn({ kind: 'note', id: n.id, title: '在 Zotero 中打开这条批注（跳到原文所在位置）', className: 'wd-anno-zopen' }),
      )
      row.addEventListener('click', e => {
        const t = e.target
        if (t && t.closest && t.closest('.wd-anno-zopen')) return
        openLibDetail('note', n.id)
      })
      if (canDropNow) {
        const orgScope = () => (row.closest ? (row.closest('.wd-org') || rootEl) : rootEl)
        row.addEventListener('dragstart', e => {
          row.classList.add('dragging')
          boardSetDragging(true, orgScope())
          startMaterialDrag(e, 'annotation', n)
        })
        row.addEventListener('dragend', () => {
          row.classList.remove('dragging')
          boardClearMark()
          boardSetDragging(false, orgScope())
        })
      }
      return row
    }

    function boardAnnoItems(list, key, canDrop) {
      const all = annotationNotes()
      if (!all.length) return emptyState({ icon: 'comment', title: '还没有批注', hint: '到 ① 素材的「批注」页签从 Zotero 导入批注后，就能在这里拖进大纲。' })
      if (!list.length) return emptyState({ icon: 'search', title: '当前筛选下没有批注。' })
      return list.map(n => boardAnnoRow(n, key, canDrop))
    }

    /* —— 对话页签：助手工作区里的会话；拖到规划稿落点 = 插入对话链接 —— */

    function boardChatList() {
      const ws = libChatsWorkspace()
      const scope = String(S.ui.boardChatScope || 'all')
      const q = String(S.ui.boardChatFilter || '').trim().toLowerCase()
      const sessions = libChatsSessions(ws)
      return sessions.filter(s => {
        if (!s) return false
        if (scope === 'starred') { if (s.pinned !== true) return false }
        else if (scope !== 'all') {
          const obj = libChatsObjectOf(s)
          const g = libChatsObjectGroup(obj)
          if (g !== scope) return false
        }
        if (!q) return true
        if (String(s.title || '').toLowerCase().includes(q)) return true
        return Array.isArray(s.messages) && s.messages.some(m => String(m && m.content || '').toLowerCase().includes(q))
      })
    }

    function boardChatPreview(s) {
      const msgs = Array.isArray(s && s.messages) ? s.messages : []
      for (let i = msgs.length - 1; i >= 0; i--) {
        const m = msgs[i]
        if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue
        const raw = String(m.content == null ? '' : m.content).trim()
        if (!raw) continue
        let text = raw
        try { text = notePlainText(raw) || raw } catch { /* ignore */ }
        const cut = clipNoteText(text, 90)
        return `${m.role === 'user' ? '我：' : '助手：'}${cut}`
      }
      return ''
    }

    function boardChatRow(s, key, canDrop) {
      const active = !!(S.ui.libDetail && S.ui.libDetail.kind === 'chat' && S.ui.libDetail.id === s.id)
      const count = Array.isArray(s.messages) ? s.messages.length : 0
      const objLabel = libChatsObjectLabel(s)
      const time = libChatsTimeLabel(s.updatedAt)
      const archived = projectIsArchived()
      const canDropNow = canDrop && !archived
      const preview = boardChatPreview(s)
      const row = h('div', {
        class: 'wd-org-row wd-chat-pool-row' + (active ? ' active' : ''),
        dataset: { chatId: s.id },
        draggable: canDropNow ? 'true' : null,
        title: canDropNow ? '单击查看；拖到中间规划稿的落点 = 在该处插入对话链接（点击可打开这段对话）' : '单击查看',
      },
        canDropNow ? h('span', { class: 'wd-drag-handle', 'aria-hidden': 'true' }, ic('grip', 14)) : null,
        h('div', { class: 'wd-li-main' },
          h('div', { class: 't' }, (s.pinned === true ? '★ ' : '') + (String(s.title || '').trim() || '新对话')),
          preview ? h('div', { class: 'x wd-chat-pool-preview' }, preview) : null,
          h('div', { class: 's' },
            objLabel ? h('span', { class: 'wd-badge' }, objLabel) : null,
            h('span', null, `${count} 条消息`),
            time ? h('span', null, time) : null,
          ),
        ),
      )
      row.addEventListener('click', () => { libChatsOpen(s.id) })
      if (canDropNow) {
        const orgScope = () => (row.closest ? (row.closest('.wd-org') || rootEl) : rootEl)
        row.addEventListener('dragstart', e => {
          row.classList.add('dragging')
          boardSetDragging(true, orgScope())
          startMaterialDrag(e, 'chat', s)
        })
        row.addEventListener('dragend', () => {
          row.classList.remove('dragging')
          boardClearMark()
          boardSetDragging(false, orgScope())
        })
      }
      return row
    }

    function boardChatItems(list, key, canDrop) {
      const enabled = libChatsEnabled()
      if (!enabled) return emptyState({ icon: 'spark', title: '未开启对话保留', hint: '在设置里开启助手对话记录后，对话会出现在这里。' })
      const ws = libChatsWorkspace()
      const loading = typeof S.transient.libChatsState === 'object' && S.transient.libChatsState && S.transient.libChatsState.loading
      if (!ws && loading) return h('div', { class: 'wd-org-empty' }, '正在读取对话…')
      if (!ws) return emptyState({ icon: 'spark', title: '还没有对话', hint: '在右侧助手面板发起对话后，会出现在这里，可拖进大纲。' })
      const all = libChatsSessions(ws)
      if (!all.length) return emptyState({ icon: 'spark', title: '还没有对话', hint: '在右侧助手面板发起对话后，会出现在这里，可拖进大纲。' })
      if (!list.length) return emptyState({ icon: 'search', title: '没有匹配的对话。' })
      return list.map(s => boardChatRow(s, key, canDrop))
    }
