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
        title: archived ? '项目已归档，当前为只读；取消归档后才能修改章节标题' : '可直接修改标题，自动同步到左侧目录',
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
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); titleInput.blur() }
        else if (e.key === 'Escape' && !e.isComposing) {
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

      // 编辑子节时在标题下方只读对照父章规划，避免上下级规划来回切换才能对照
      let parentPlanBlock = null
      if (hit.parent) {
        let pText = ''
        try { if (hit.parent.planDoc) pText = String(richDocToPlainText(hit.parent.planDoc) || '').trim() } catch { /* ignore */ }
        if (!pText) pText = String(hit.parent.plan || hit.parent.gist || '').trim()
        if (pText) {
          parentPlanBlock = h('details', { class: 'wd-plan-parent', open: true, dataset: { planParent: hit.parent.id || '1' } },
            h('summary', null, `父章规划 · ${hit.parent.title || '未命名章节'}`, h('span', { class: 'wd-plan-parent-hint' }, '只读对照')),
            h('div', { class: 'wd-plan-parent-body' }, pText),
          )
        }
      }
      // 与 ③ 章节 / ④ 全稿同一结构：顶栏在纸外 → 滚动区 → 纸卡（标题 + 父章规划对照 + 各小节规划）→ 底栏
      const paper = h('div', { class: 'wd-plan-paper' },
        h('header', { class: 'wd-board-head' },
          titleInput,
          h('span', { class: 'grow' }),
          h('button', {
            class: 'wd-iconbtn',
            type: 'button',
            title: '章节操作',
            'aria-label': '章节操作',
            onClick: e => {
              // 与目录行 ⋯ 菜单能力一致：打开 / 新建同级与子章节 / 重命名 / 上移下移 / 删除
              const flatAll = flatten(S.data.outline || [])
              const idx = flatAll.findIndex(x => x.node.id === hit.node.id)
              const canChild = (hit.depth || 0) + 1 < OUTLINE_MAX_DEPTH
              openMenu(e.currentTarget, [
                { label: `打开这一${lvl}`, icon: 'pen', onClick: () => boardOpenChapter(hit.node) },
                { divider: true },
                { label: '新建同级章节', hint: '⇧Enter', icon: 'plus', disabled: archived, onClick: () => addSiblingChapter(hit.node.id) },
                { label: canChild ? '新建子章节' : '新建子章节（已是第三级）', icon: 'plus', disabled: archived || !canChild, onClick: () => addChapter(hit.node.id) },
                { label: '重命名', hint: '双击标题', icon: 'note', disabled: archived, onClick: () => { if (!(startOutlineRename(hit.node.id))) boardRenameChapter(hit.node) } },
                { divider: true },
                { label: '上移', hint: '⌥↑', icon: 'up', disabled: archived || idx <= 0, onClick: () => moveChapter(hit.node.id, -1) },
                { label: '下移', hint: '⌥↓', icon: 'down', disabled: archived || idx < 0 || idx >= flatAll.length - 1, onClick: () => moveChapter(hit.node.id, 1) },
                { divider: true },
                { label: '删除章节', hint: '⌘⌫', icon: 'trash', disabled: archived, onClick: () => deleteChapter(hit.node.id) },
              ], 'right')
            },
          }, ic('more', 13)),
        ),
        parentPlanBlock,
        sections.map(sec => boardPlanSection(sec)),
      )

      const el = h('section', {
        class: 'wd-org-board wd-org-board-rich',
        dataset: { chapterId: key },
        'aria-label': tr('本{level}大纲规划：{title}', { level: lvl, title }),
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

    /** 未整理笔记被「未整理不进正文候选」隐藏时的常驻说明：默认态也显示，带「去整理」入口。 */
    function boardHiddenInboxHint(count) {
      if (!count) return null
      const hidden = writingHideInboxEnabled() ? authorNotes().filter(noteInInbox) : []
      const first = hidden[0]
      return h('div', { class: 'wd-form-hint wd-board-hidden-hint', dataset: { boardHiddenHint: '1' } },
        `已隐藏 ${count} 条未整理笔记（只影响 ② 大纲候选，① 素材仍显示全部）。在「设置 → 写作习惯」关闭「未整理不进正文候选」可全部显示。`,
        first ? h('button', {
          class: 'wd-linkbtn', type: 'button', style: { marginLeft: '6px' },
          title: `打开未整理笔记「${first.title || '未命名笔记'}」，在这里标为已整理`,
          onClick: e => { e.stopPropagation(); openLibDetail('note', first.id) },
        }, '去整理') : null,
      )
    }

    /** 「只看未归类」开启时，当前章已挂笔记被隐藏的说明 + 一键显示全部。 */
    function boardHideUsedHereHint() {
      const curId = orgChapterId()
      if (!S.ui.boardHideUsed || !curId) return null
      const n = authorNotes().filter(x => usageOf('note', x.id).some(u => u.node && u.node.id === curId)).length
      if (!n) return null
      return h('div', { class: 'wd-form-hint wd-board-hidden-hint', dataset: { boardHideUsedHint: '1' } },
        `当前章已挂 ${n} 条笔记，正被「只看未归类」隐藏。`,
        h('button', {
          class: 'wd-linkbtn', type: 'button', style: { marginLeft: '6px' },
          onClick: e => {
            e.stopPropagation()
            S.ui.boardHideUsed = false
            if (S.transient.libListRefresh) S.transient.libListRefresh()
          },
        }, '显示全部笔记'),
      )
    }

    function boardPoolItems(list, key, canDrop) {
      const poolHasNotes = (authorNotes().length) > 0
      if (!poolHasNotes) return emptyState({ icon: 'note', title: '还没有笔记', hint: '点右上角 ⋯ 新建笔记，或从 ① 素材导入 / 把批注转为笔记。' })
      const hiddenInbox = writingHideInboxEnabled() ? authorNotes().filter(noteInInbox).length : 0
      const hideUsedHint = boardHideUsedHereHint()
      if (!list.length) {
        const hint = hiddenInbox
          ? `已隐藏 ${hiddenInbox} 条未整理笔记；在「设置 → 写作习惯」关闭「未整理不进正文候选」可显示。`
          : (S.ui.boardHideUsed ? '关闭上方「只看未归类」可显示已挂章节的笔记。' : undefined)
        return [emptyState({ icon: S.ui.boardHideUsed ? 'check' : 'search', title: S.ui.boardHideUsed ? '没有未归类的笔记。' : '没有匹配的笔记。', hint }), hideUsedHint, hiddenInbox ? boardHiddenInboxHint(hiddenInbox) : null]
      }
      // 同一来源连续出现时，后续卡片不再重复来源行（与 ① 素材清单同一套去重口径）
      let prevSrc = null
      const rows = list.map(n => {
        const src = boardSourceLabel(n) || ''
        const hideSource = !!src && src === prevSrc
        prevSrc = src || null
        return boardPoolRow(n, key, canDrop, { hideSource })
      })
      // 列表非空时也常驻提示被隐藏的未整理笔记，避免页签数字与列表条数对不上却无说明
      return [hideUsedHint, ...rows, boardHiddenInboxHint(hiddenInbox)]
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
            others.length ? h('span', { class: 'wd-badge', title: '已挂在：' + others.map(x => x.node.title || '未命名章节').join('、') }, `已用于 ${others.length} 节`) : null,
            (n.tags || []).slice(0, 2).map(t => h('span', null, '#' + t)),
            h('span', null, boardNoteTime(n.updatedAt)),
          ),
        ),
        key ? h('button', {
          class: 'wd-iconbtn wd-li-link' + (inChapter ? ' linked' : ''),
          type: 'button', disabled: archived,
          title: archived ? '项目已归档，当前为只读；取消归档后才能修改章节关联' : (inChapter ? `已挂在「${boardColTitle(key)}」，点击移出材料（同时移除规划稿里的笔记链接，可撤销）` : `挂到「${boardColTitle(key)}」的材料（会同时在规划稿补上笔记链接，不写入正文）`),
          'aria-label': inChapter ? '从本章材料移出（同时移除规划稿链接）' : '挂到本章材料',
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

    /** 右栏「材料」池的局部重绘（类型 / 搜索 / 筛选 / 排序 / 颜色只影响右栏，中栏与左栏不动）。 */
    function boardPoolCountText(visible, total) {
      return visible === total ? String(total) : `${visible} / ${total}`
    }

    function boardPaintPool() {
      const els = S.transient.boardPoolEls
      if (!els || !els.list) return
      const top = els.list.scrollTop
      els.list.innerHTML = ''
      const kind = els.kind || 'notes'
      if (kind === 'chats') {
        const list = boardChatList()
        if (els.count) els.count.textContent = boardPoolCountText(list.length, boardChatUniverse().length)
        appendChildren(els.list, [boardChatItems(list, els.key, els.canDrop)])
      } else if (kind === 'annos') {
        const list = boardAnnoBooks()
        if (els.count) els.count.textContent = boardPoolCountText(list.length, annotationBooks().length)
        appendChildren(els.list, [boardAnnoItems(list)])
      } else {
        const list = boardPoolNotes()
        const total = writingNoteCandidates(authorNotes()).length
        if (els.count) els.count.textContent = boardPoolCountText(list.length, total)
        appendChildren(els.list, [boardPoolItems(list, els.key, els.canDrop)])
        if (els.colorHost) noteColorBar(els.colorHost, boardPaintPool)
      }
      els.list.scrollTop = top
    }

    /* —— ② 大纲右栏：「材料」单池 + 类型切换（我的笔记 / 批注 / 对话）；一次只列一类，不另设顶层页签 —— */

    function boardPoolKindNow() {
      const k = S.ui.boardPoolKind
      return k === 'annos' || k === 'chats' ? k : 'notes'
    }

    /* —— 材料 → 对话：助手工作区里的会话；拖到规划稿落点 = 插入对话链接 —— */

    /** 点了「本节材料包」但没提问留下的 0 消息空会话：不进 ② 的材料池，避免污染列表。 */
    function boardChatIsEmptyPack(s) {
      const msgs = Array.isArray(s && s.messages) ? s.messages : []
      return msgs.length === 0 && /^\s*本节材料包/.test(String((s && s.title) || ''))
    }

    function boardChatUniverse() {
      const ws = libChatsWorkspace()
      return libChatsSessions(ws).filter(s => s && !boardChatIsEmptyPack(s))
    }

    function boardChatList() {
      const scope = String(S.ui.boardChatScope || 'all')
      const q = String(S.ui.boardChatFilter || '').trim().toLowerCase()
      return boardChatUniverse().filter(s => {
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
        title: canDropNow ? '单击查看；拖到规划稿即插入对话链接' : '单击查看',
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
      if (!enabled) return emptyState({ icon: 'spark', title: '未开启对话保留', hint: '在设置 → 助手里开启对话记录后显示。' })
      const ws = libChatsWorkspace()
      const loading = typeof S.transient.libChatsState === 'object' && S.transient.libChatsState && S.transient.libChatsState.loading
      if (!ws && loading) return h('div', { class: 'wd-org-empty' }, '正在读取对话…')
      if (!ws) return emptyState({ icon: 'spark', title: '还没有对话', hint: '在助手面板发起对话后显示，可拖进大纲。' })
      const all = boardChatUniverse()
      if (!all.length) return emptyState({ icon: 'spark', title: '还没有对话', hint: '在助手面板发起对话后显示，可拖进大纲。' })
      if (!list.length) return emptyState({ icon: 'search', title: '没有匹配的对话。' })
      return list.map(s => boardChatRow(s, key, canDrop))
    }

    /* —— 材料 → 批注：每篇 Zotero 文献一条只读批注笔记；点开详情卡，把条目拖进规划稿插入批注引用 —— */

    function boardAnnoBooks() {
      const q = String(S.ui.noteFilter || '').trim().toLowerCase()
      return annotationBooks()
        .filter(n => !q || annoBookPassesFilter(n, q))
        .sort((a, b) => String((b && b.updatedAt) || '').localeCompare(String((a && a.updatedAt) || '')))
    }

    function boardAnnoRow(n) {
      const active = isActiveLibDetail('note', n.id)
      const st = annoBookStats(n)
      const src = (n && n.source) || {}
      const ref = (S.data.refs || []).find(r => r.key === src.itemKey)
      const work = ref ? (ref.shortTitle || ref.title || '') : ''
      return h('div', {
        class: 'wd-org-row wd-anno-pool-row' + (active ? ' active' : ''),
        dataset: { noteId: n.id, annoBook: '1' },
        title: '单击打开批注详情卡，再把条目拖进规划稿（插入批注引用）',
        onClick: () => { void openLibDetail('note', n.id) },
      },
        h('div', { class: 'wd-li-main' },
          h('div', { class: 't' }, work ? `${work} · 批注` : (n.title || '批注笔记')),
          h('div', { class: 'x' }, st.active ? clipNoteText(annoBookLead(n), 110) : '（暂无批注）'),
          h('div', { class: 's' },
            h('span', null, `${st.active} 条批注${st.deleted ? ` · 已删除 ${st.deleted}` : ''}`),
            st.fresh ? h('span', { class: 'wd-badge' }, `新增 ${st.fresh}`) : null,
            n.updatedAt ? h('span', null, boardNoteTime(n.updatedAt)) : null,
          ),
        ),
      )
    }

    function boardAnnoItems(list) {
      if (!annotationBooks().length) return emptyState({ icon: 'comment', title: '还没有批注笔记', hint: '到「导入」里从 Zotero 同步批注：每篇文献会生成一条只读批注笔记。' })
      if (!list.length) return emptyState({ icon: 'search', title: '没有匹配的批注。' })
      return [
        h('div', { class: 'wd-form-hint wd-board-anno-hint' }, '点开一篇批注，在详情卡里把条目拖进规划稿，即插入批注引用。'),
        ...list.map(boardAnnoRow),
      ]
    }
