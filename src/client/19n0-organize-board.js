    function boardMiddleCol() {
      const key = orgChapterId()
      if (!key) return boardColumns().length ? boardPickGate() : boardGate()
      const hit = findChapter(S.data.outline || [], key)
      if (!hit) return boardPickGate()
      const lvl = levelLabel(hit.depth)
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
        placeholder: tr('outline.untitledLevel', { level: lvl }),
        'aria-label': tr('outline.levelTitleAria', { level: lvl }),
        title: archived ? tr('outline.projectIsArchivedReadOnly2') : tr('board.editTitleDirectlySyncedContents'),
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
            if (t) t.textContent = (text || tr('outline.untitledLevel', { level: lvl }))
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
            h('summary', null, (tr('board.parentPlan', { hit: (hit.parent.title || tr('outline.untitledChapter')) })), h('span', { class: 'wd-plan-parent-hint' }, tr('board.readOnlyReference'))),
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
            title: tr('board.sectionActions'),
            'aria-label': tr('board.sectionActions'),
            onClick: e => {
              // 与目录行 ⋯ 菜单能力一致：打开 / 新建同级与子章节 / 重命名 / 上移下移 / 删除
              const flatAll = flatten(S.data.outline || [])
              const idx = flatAll.findIndex(x => x.node.id === hit.node.id)
              const canChild = (hit.depth || 0) + 1 < OUTLINE_MAX_DEPTH
              openMenu(e.currentTarget, [
                { label: tr('outline.openThisLevel', { level: lvl }), icon: 'pen', onClick: () => boardOpenChapter(hit.node) },
                { divider: true },
                { label: tr('outline.newSiblingSection'), hint: '⇧Enter', icon: 'plus', disabled: archived, onClick: () => addSiblingChapter(hit.node.id) },
                { label: canChild ? tr('outline.newSubsection') : tr('outline.newSubsectionAlreadyLevel'), icon: 'plus', disabled: archived || !canChild, onClick: () => addChapter(hit.node.id) },
                { label: tr('lib.library.rename'), hint: tr('outline.doubleClickTitle'), icon: 'note', disabled: archived, onClick: () => { if (!(startOutlineRename(hit.node.id))) boardRenameChapter(hit.node) } },
                { divider: true },
                { label: tr('outline.moveUp'), hint: '⌥↑', icon: 'up', disabled: archived || idx <= 0, onClick: () => moveChapter(hit.node.id, -1) },
                { label: tr('outline.moveDown'), hint: '⌥↓', icon: 'down', disabled: archived || idx < 0 || idx >= flatAll.length - 1, onClick: () => moveChapter(hit.node.id, 1) },
                { divider: true },
                { label: tr('outline.deleteSection'), hint: '⌘⌫', icon: 'trash', disabled: archived, onClick: () => deleteChapter(hit.node.id) },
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
        'aria-label': tr('outline.levelPlanAria', { level: lvl, title }),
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
      // ② 大纲右栏「全部笔记」只放写作者的笔记；Zotero 批注留在 ① 批注页，提炼为笔记后才进入这里
      // 设置里开启「未整理不进正文候选」时，收件箱笔记不进入写作侧候选
      const key = orgChapterId()
      const scope = boardNoteScopeNow(key)
      let list = boardNoteFacetPool()
      if (scope === 'unused') list = list.filter(n => !usageOf('note', n.id).length)
      else if (scope === 'chapter') list = list.filter(n => boardNoteInChapterScope(n, key))
      return sortedNotes(list)
    }

    /** ② 右栏卡片时间：今天写「今天 HH:mm」，更早用短日期（与 ① 清单同一口径，不再每条都顶着一串数字）。 */
    function boardNoteTime(iso) {
      if (!iso) return ''
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return ''
      const now = new Date()
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) {
        const p = n => String(n).padStart(2, '0')
        return tr('board.todayAt', { time: `${p(d.getHours())}:${p(d.getMinutes())}` })
      }
      return fmtTime(iso)
    }

    /** 开启「未整理不进正文候选」后，被设置挡在 ② 提纲之外的收件箱笔记（已挂到大纲的仍保留）。 */
    function boardHiddenInboxNotes() {
      if (!writingHideInboxEnabled()) return []
      const keptIds = boardNoteKeptIds()
      return authorNotes().filter(n => noteInInbox(n) && !(keptIds && keptIds.has(n.id)))
    }

    /** 把被收件箱设置挡住的笔记一次性标为已整理，让它们立刻进入 ② 提纲候选池。 */
    function boardMarkHiddenInboxProcessed(notes) {
      if (!notes || !notes.length) return
      void batchSetNotesProcessed(notes, true)
    }

    function boardHiddenInboxAction(notes) {
      if (!notes || !notes.length) return null
      return h('button', {
        class: 'wd-btn wd-btn-sm', type: 'button', disabled: projectIsArchived(),
        onClick: () => boardMarkHiddenInboxProcessed(notes),
      }, tr('board.markAllInboxProcessed', { n: notes.length }))
    }

    function boardHiddenInboxNotice(notes) {
      if (!notes || !notes.length) return null
      return h('div', { class: 'wd-org-inbox-notice', role: 'status' },
        h('span', { class: 'wd-org-inbox-notice-t' }, tr('board.inboxNotesHiddenUntilProcessed', { n: notes.length })),
        boardHiddenInboxAction(notes),
      )
    }

    function boardPoolItems(list, key, canDrop) {
      const poolHasNotes = (authorNotes().length) > 0
      if (!poolHasNotes) return emptyState({ icon: 'note', title: tr('lib.library.noNotesYet'), hint: tr('board.clickTopRightCreateNote') })
      if (!list.length) {
        const scope = boardNoteScopeNow(key)
        const emptyScoped = (boardNoteScopeCounts(key)[scope] || 0) === 0
        const icon = scope === 'unused' && emptyScoped ? 'check' : 'search'
        const title = !emptyScoped ? tr('lib.library.noMatchingNotes')
          : scope === 'unused' ? tr('board.noUnlinkedNotes')
            : scope === 'chapter' ? tr('board.noNotesLinkedThisSection') : tr('lib.library.noMatchingNotes')
        let hint = scope === 'chapter' && emptyScoped ? tr('board.allDragNotesOntoSection') : undefined
        // 开启「未整理不进正文候选」后，收件箱笔记被隐藏不是搜索无结果，要明确告诉用户可一键标为已整理
        let hiddenInboxNotes = []
        if (!hint && scope === 'all' && emptyScoped && writingHideInboxEnabled()) {
          hiddenInboxNotes = boardHiddenInboxNotes()
          if (hiddenInboxNotes.length) hint = tr('board.inboxNotesHiddenUntilProcessed', { n: hiddenInboxNotes.length })
        }
        return emptyState({ icon, title, hint, action: boardHiddenInboxAction(hiddenInboxNotes) })
      }
      const scopeNow = boardNoteScopeNow(key)
      const hiddenInboxNotice = scopeNow === 'all' ? boardHiddenInboxNotice(boardHiddenInboxNotes()) : null
      // 同一来源连续出现时，后续卡片不再重复来源行（与 ① 素材清单同一套去重口径）
      let prevSrc = null
      const rows = list.map(n => {
        const src = boardSourceLabel(n) || ''
        const hideSource = !!src && src === prevSrc
        prevSrc = src || null
        const rowNode = boardPoolRow(n, key, canDrop, { hideSource })
        const q = String(S.ui.noteFilter || '').trim()
        if (q && rowNode && typeof rowNode.querySelector === 'function') {
          paneSearchMarkEl(rowNode.querySelector('.t'), q)
          let prevEl = rowNode.querySelector('.wd-note-preview')
          let full = '', pv = ''
          try { full = notePlainText(noteText(n)) || '' } catch { full = '' }
          try { pv = notePreviewPlain(n) || '' } catch { pv = '' }
          const hay = full && paneSearchMatches([full], q) ? full : (pv && paneSearchMatches([pv], q) ? pv : full || pv)
          // 卡片原本无预览行（如 Zotero 笔记只有来源行）但命中在正文深处：补一行命中片段，让人一眼看懂为什么搜到
          if (!prevEl && hay && paneSearchMatches([hay], q)) {
            const titleEl = rowNode.querySelector('.t')
            const host = titleEl && titleEl.parentNode
            if (host) {
              prevEl = h('div', { class: 'wd-note-preview' })
              if (host.insertBefore) host.insertBefore(prevEl, titleEl.nextSibling || null)
              else host.appendChild(prevEl)
            }
          }
          if (prevEl) {
            if (hay) paneSearchFillPreview(prevEl, hay, q, { minVisible: 30, windowLen: 112, maxPlain: 112 })
            else paneSearchMarkEl(prevEl, q)
          }
        }
        return rowNode
      })
      return hiddenInboxNotice ? [hiddenInboxNotice].concat(rows) : rows
    }

    /** 右栏的一行：统一右栏卡片（.wd-rp-card）；整卡可拖到中栏对应小节，页脚「挂到本章」是键盘可达的同一动作。 */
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
      const chapterBtn = key ? h('button', {
        class: 'wd-btn wd-btn-sm wd-rp-action' + (inChapter ? ' linked' : ''),
        type: 'button', disabled: archived,
        title: archived ? tr('lib.material.projectArchivedReadOnlyUnarchive') : (inChapter ? tr('board.linkedClickRemoveAlsoRemoves', { title: boardColTitle(key) }) : tr('board.linkMaterialsAlsoAddsNote', { title: boardColTitle(key) })),
        'aria-label': inChapter ? tr('board.removeThisSectionSMaterials') : tr('board.linkSectionMaterials'),
        onClick: e => { e.stopPropagation(); boardToggleChapter(n.id, key) },
      }, ic(inChapter ? 'check' : 'plus', 12), inChapter ? tr('board.linked2') : tr('board.linkSection')) : (boardColumns().length ? (() => {
        const titles = linkedChapterTitles(n.id)
        return h('button', {
          class: 'wd-btn wd-btn-sm wd-rp-action' + (titles.length ? ' linked' : ''),
          type: 'button', disabled: archived,
          title: (archived ? (tr('lib.material.projectArchivedReadOnlyUnarchive')) : ((titles.length ? tr('board.linkedClickChooseSections', { titles: (titles.join(tr('lib.ref.listSep'))) }) : tr('lib.library.linkSectionDoesNotWrite')))),
          'aria-label': tr('lib.library.linkSection'),
          'aria-haspopup': 'menu',
          onClick: e => { e.stopPropagation(); openMenu(e.currentTarget, noteChapterMenuItems(n.id), 'right') },
        }, ic(titles.length ? 'check' : 'plus', 12), titles.length ? tr('board.linked3') : tr('lib.library.linkSection'))
      })() : null)
      const row = h('div', {
        class: 'wd-org-row wd-rp-card' + (isActiveLibDetail('note', n.id) ? ' active' : '') + (inScope ? ' in-chapter' : ''),
        style: color && !inScope ? { borderLeftColor: color } : undefined,
        draggable: canDropNow ? 'true' : null,
        dataset: { noteId: n.id },
        title: canDropNow ? tr('board.clickOpenDragDropPoint', { title: boardColTitle(key) }) : tr('board.clickOpen'),
      },
        canDropNow ? h('span', { class: 'wd-drag-handle', 'aria-hidden': 'true' }, ic('grip', 14)) : null,
        h('div', { class: 'wd-li-main wd-rp-main' },
          h('div', { class: 't' }, lead),
          preview ? h('div', { class: 'x wd-note-preview' }, preview) : null,
          o.hideSource ? null : noteCardSourceLine(n),
          // 状态徽标独占一行（徽标多时只在本行内自然换行），页脚只留「颜色 / 标签 / 时间」+ 右侧动作，避免和按钮挤在同一行
          h('div', { class: 'wd-rp-badges' },
            noteAiSummaryText(n) ? h('span', { class: 'wd-badge wd-badge-accent', title: tr('lib.material.headlineIsAIGeneratedSummary') }, tr('lib.material.aiSummary')) : null,
            noteAiSummaryStale(n) ? h('span', { class: 'wd-badge wd-badge-warn', title: tr('lib.material.noteChangedAfterSummaryRegenerate') }, tr('lib.material.summaryStale')) : null,
            n.kind === 'zotero-annotation' ? h('span', { class: 'wd-badge wd-badge-accent' }, tr('lib.material.zoteroAnnotation'))
              : n.kind === 'zotero-note' ? h('span', { class: 'wd-badge wd-badge-accent' }, tr('lib.noteSource.zoteroNote'))
                : n.kind === 'file-block' ? h('span', { class: 'wd-badge wd-badge-accent', title: (n.source && n.source.fileName) || '' }, tr('lib.material.fileExcerpt'))
                  : n.kind === 'image-note' ? h('span', { class: 'wd-badge wd-badge-accent', title: (n.source && n.source.fileName) || '' }, tr('lib.annoType.image'))
                    : n.source && n.source.kind === 'local-file' ? h('span', { class: 'wd-badge wd-badge-accent', title: n.source.fileName || '' }, tr('lib.detail.importedDocument'))
                      : null,
            isNoteTruncated(n) ? h('span', { class: 'wd-badge wd-badge-err', title: tr('lib.library.onlyShortExcerptWasAvailable') }, tr('lib.material.contentWarning')) : null,
            n.edited ? h('span', { class: 'wd-badge wd-badge-warn', title: tr('lib.library.youEditedThisManuallyYour') }, tr('lib.library.edited')) : null,
            inScope ? h('span', { class: 'wd-badge wd-badge-ok', title: (inChapter ? tr('board.alreadyAttachedUnderTitle', { title: boardColTitle(key) }) : tr('board.alreadyAttachedUnderSectionCurrent')) }, inChapter ? tr('board.thisSection') : tr('board.thisSection2')) : null,
            others.length ? h('span', { class: 'wd-badge', title: tr('board.linked', { list: others.map(x => x.node.title || tr('outline.untitledChapter')).join(tr('lib.ref.listSep')) }) }, tr('board.usedSections', { n: others.length })) : null,
          ),
          h('div', { class: 's wd-rp-foot' },
            h('div', { class: 'wd-rp-meta' },
              color ? colorSwatch(color, 9) : null,
              (n.tags || []).slice(0, 2).map(t => h('span', null, '#' + t)),
              h('span', { class: 'wd-rp-when' }, boardNoteTime(n.updatedAt)),
            ),
            h('div', { class: 'wd-rp-acts' },
              chapterBtn,
              noteOpenDefaultBtn(n, 'wd-li-open'),
            ),
          ),
        ),
      )
      row.addEventListener('click', e => {
        const t = e.target
        if (t && t.closest && (t.closest('button') || t.closest('.wd-note-open'))) return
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

    /** 右栏「素材」池的局部重绘（类型 / 搜索 / 筛选 / 排序 / 颜色只影响右栏，中栏与左栏不动）。 */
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
        if (els.paintTools) els.paintTools()
      } else if (kind === 'annos') {
        const refs = S.data.refs || []
        const key = String(S.transient.matRefKey || '')
        const drillRef = key ? refs.find(r => r && String(r.key) === key) : null
        if (drillRef) {
          // 钻取态显示当前文献的批注条数（筛选时显示「可见 / 总数」，由批注列表局部 paint 同步）
          const entries = litAnnoEntriesOf(litAnnoBookOf(drillRef))
          if (els.count) els.count.textContent = boardPoolCountText(litFilteredAnnos(entries).length, entries.length)
        } else {
          const total = refs.length
          const shown = litRefFilteredRefs(refs).length
          if (els.count) els.count.textContent = boardPoolCountText(shown, total)
        }
        appendChildren(els.list, [buildLiteratureTabBody()])
      } else {
        const list = boardPoolNotes()
        // 分母与列表本体同一口径：候选池 = 写作侧候选 + 已挂到大纲的收件箱笔记（boardNoteCandidatePool），
        // 否则「收件箱但已挂章节」的笔记会让可见数大于总数（如 6 / 5）
        const total = boardNoteCandidatePool().length
        if (els.count) els.count.textContent = boardPoolCountText(list.length, total)
        appendChildren(els.list, [boardPoolItems(list, els.key, els.canDrop)])
        if (els.paintTools) els.paintTools()
      }
      els.list.scrollTop = top
    }

    /** ② 大纲右栏「素材」池的类型：notes（我的笔记，默认）| annos（文献批注：全部文献 → 批注，与 ③ 文献批注共用同一实现）| chats（对话）。 */
    function boardPoolKindNow() {
      const k = S.ui.boardPoolKind
      return k === 'annos' || k === 'chats' ? k : 'notes'
    }

    /** 文献批注筛选时就地更新栏头计数（文献批注共享组件完成本地重绘后调用）。 */
    function boardLitUpdateCount(shown, total) {
      const els = S.transient.boardPoolEls
      if (els && els.kind === 'annos' && els.count) els.count.textContent = boardPoolCountText(shown, total)
    }

    /* —— 素材 → 对话：助手工作区里的会话；拖到规划稿落点 = 插入对话链接 —— */

    /** 旧「本节材料包」入口遗留的 0 消息空会话：不进 ② 的素材池，避免污染列表。 */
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
      const list = boardChatUniverse().filter(s => {
        if (scope === 'starred') { if (s.pinned !== true) return false }
        else if (scope !== 'all') {
          const obj = libChatsObjectOf(s)
          const g = libChatsObjectGroup(obj)
          if (g !== scope) return false
        }
        if (!q) return true
        return paneSearchMatches([s.title, ...(Array.isArray(s.messages) ? s.messages.map(m => String(m && m.content || '')) : [])], q)
      })
      const sort = S.ui.boardChatSort === 'title' || S.ui.boardChatSort === 'messages' ? S.ui.boardChatSort : 'updated'
      if (sort === 'updated') return list
      const pinnedFirst = (a, b) => Number(!!b.pinned) - Number(!!a.pinned)
      return list.sort((a, b) => {
        const p = pinnedFirst(a, b)
        if (p) return p
        if (sort === 'title') return String(a.title || '').localeCompare(String(b.title || ''), 'zh-Hans-CN') || String(a.id).localeCompare(String(b.id))
        return (Array.isArray(b.messages) ? b.messages.length : 0) - (Array.isArray(a.messages) ? a.messages.length : 0) || String(a.id).localeCompare(String(b.id))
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
      const insertBtn = key ? h('button', {
        class: 'wd-btn wd-btn-sm wd-rp-action wd-chat-insert-btn', type: 'button', disabled: archived,
        title: archived ? tr('board.projectIsArchivedReadOnly') : tr('board.insertChatLinkPlanCursor'),
        'aria-label': tr('board.insertChatLinkIntoPlan'),
        onClick: e => {
          e.stopPropagation()
          if (archived) return
          const entry = boardPlanActiveEntry('board')
          const nodeId = entry ? entry.nodeId : orgChapterId()
          if (!nodeId) { toast(tr('lib.material.selectSectionContentsLeftFirst'), 'warn'); return }
          boardPlanApplyMaterialDrop(entry, nodeId, 'board', { kind: 'chat', id: s.id }, null)
        },
      }, ic('plus', 12), tr('board.insert')) : null
      const row = h('div', {
        class: 'wd-org-row wd-chat-pool-row wd-rp-card' + (active ? ' active' : ''),
        dataset: { chatId: s.id },
        draggable: canDropNow ? 'true' : null,
        title: canDropNow ? tr('board.clickViewDragPlanInsert') : tr('board.clickView'),
      },
        canDropNow ? h('span', { class: 'wd-drag-handle', 'aria-hidden': 'true' }, ic('grip', 14)) : null,
        h('div', { class: 'wd-li-main wd-rp-main' },
          h('div', { class: 't' }, tr('settings.message', { part: ((s.pinned === true ? '★ ' : '') + (String(s.title || '').trim() || tr('lib.material.newChat'))) })),
          preview ? h('div', { class: 'x wd-chat-pool-preview' }, preview) : null,
          objLabel ? h('div', { class: 'wd-rp-badges' }, h('span', { class: 'wd-badge' }, objLabel)) : null,
          h('div', { class: 's wd-rp-foot' },
            h('div', { class: 'wd-rp-meta' },
              h('span', null, (tr('board.messages', { count: (count) }))),
              time ? h('span', { class: 'wd-rp-when' }, time) : null,
            ),
            insertBtn ? h('div', { class: 'wd-rp-acts' }, insertBtn) : null,
          ),
        ),
      )
      row.addEventListener('click', e => {
        const t = e.target
        if (t && t.closest && t.closest('button')) return
        libChatsOpen(s.id)
      })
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
      if (!enabled) return emptyState({ icon: 'spark', title: tr('board.chatRetentionIsOff'), hint: tr('board.shownAfterEnablingChatHistory') })
      const ws = libChatsWorkspace()
      const loading = typeof S.transient.libChatsState === 'object' && S.transient.libChatsState && S.transient.libChatsState.loading
      if (!ws && loading) return h('div', { class: 'wd-org-empty' }, tr('board.loadingChats'))
      if (!ws) return emptyState({ icon: 'spark', title: tr('board.noChatsYet'), hint: tr('board.shownAfterStartingChatAssistant') })
      const all = boardChatUniverse()
      if (!all.length) return emptyState({ icon: 'spark', title: tr('board.noChatsYet'), hint: tr('board.shownAfterStartingChatAssistant') })
      if (!list.length) return emptyState({ icon: 'search', title: tr('board.noMatchingConversations') })
      const q = String(S.ui.boardChatFilter || '').trim()
      return list.map(s => {
        const rowNode = boardChatRow(s, key, canDrop)
        if (q && rowNode && typeof rowNode.querySelector === 'function') {
          paneSearchMarkEl(rowNode.querySelector('.t'), q)
          const prevEl = rowNode.querySelector('.wd-chat-pool-preview')
          const hitMsg = q && Array.isArray(s.messages)
            ? s.messages.find(m => m && String(m.content || '').toLowerCase().includes(paneSearchTokens(q)[0] || q.toLowerCase()))
            : null
          if (prevEl && hitMsg) {
            let text = String(hitMsg.content || '')
            try { text = notePlainText(text) || text } catch { /* ignore */ }
            paneSearchFillPreview(prevEl, tr('board.chatPreviewLine', { speaker: hitMsg.role === 'user' ? tr('board.speakerMe') : tr('board.speakerAssistant'), text }), q, { minVisible: 22, windowLen: 96 })
          }
        }
        return rowNode
      })
    }

    /* ② 素材池「文献批注」直接复用 ③ 章节右栏的文献批注组件（19d 的 buildLiteratureTabBody / litRefRow / litAnnoRow）：
     * 全部文献 → 点击看批注；拖文献 / 拖批注进规划稿，或点行内按钮插入。旧 boardAnnoBooks / boardAnnoRow / boardAnnoItems 已删除。 */
