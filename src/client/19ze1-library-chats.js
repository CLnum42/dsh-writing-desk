    function renderChatsTab() {
      const navEl = h('aside', { class: 'wd-note-nav wd-ref-nav wd-chats-nav wd-scroll', 'aria-label': tr('libChats.chatCategories') })
      const search = h('input', { class: 'wd-input', placeholder: tr('libChats.searchChats'), style: { flex: 1, minWidth: '100px' }, value: S.ui.chatFilter || '', 'data-focus-key': 'filter-chats', dataset: { chatSearch: '1' } })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-chats', dataset: { chatList: '1' } })
      const scopeTitle = h('span', { class: 'wd-note-scope-title' })
      const scopeCount = h('span', { class: 'wd-note-scope-count' })
      const clearBtn = h('button', { class: 'wd-linkbtn', title: tr('libChats.backAllChatsClearSearch'), dataset: { chatClear: '1' }, onClick: () => { S.ui.chatFilter = ''; S.ui.chatScope = 'all'; search.value = ''; paintNav(); renderList() } }, tr('lib.library.clearFilters'))
      // 对话对象筛选（按对象）已上移到左栏 section；栏头右端只留类别主操作「新建对话」+ 出错时的「重新读取」

      const banner = h('div', { class: 'wd-chats-banner', dataset: { chatBanner: '1' }, style: { display: 'none' } })
      const retryBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { chatReload: '1' }, title: tr('libChats.reloadChats'), style: { display: 'none' }, onClick: () => { S.transient.libChatsState.workspace = null; S.transient.libChatsState.pid = ''; libChatsEnsureLoaded(); refreshRegion('lib') } }, tr('zoteroPick.reload'))
      const chatActions = h('div', { class: 'wd-note-actions' },
        retryBtn,
        h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary wd-chat-new-btn', type: 'button', dataset: { chatNew: '1' },
          title: tr('libChats.startNewChatOpenAssistant'), onClick: () => { libChatsStartNew() },
        }, ic('plus', 13), tr('awsp.newChat3')),
      )

      const renderList = () => {
        const top = listEl.scrollTop
        listEl.innerHTML = ''
        const ws = libChatsWorkspace()
        if (retryBtn) retryBtn.style.display = 'none'
        if (!libChatsEnabled()) {
          appendChildren(listEl, [emptyState({ icon: 'spark', title: tr('libChats.chatHistorySavingIsOff'), hint: tr('libChats.shownAfterEnablingChatRetention') })])
          scopeTitle.textContent = tr('aiRef.kindChat')
          scopeCount.textContent = ''
          clearBtn.style.display = 'none'
          return
        }
        if (!ws && S.transient.libChatsState.loading) {
          appendChildren(listEl, [emptyState({ compact: true, title: tr('board.loadingChats') })])
          return
        }
        if (!ws && S.transient.libChatsState.error) {
          if (retryBtn) retryBtn.style.display = ''
          appendChildren(listEl, [emptyState({ icon: 'spark', title: tr('libChats.failedLoadChats'), hint: String(S.transient.libChatsState.error), block: true })])
          return
        }
        const visible = libChatsVisibleSessions(ws)
        appendChildren(listEl, [buildChatItems(visible, ws)])
        listEl.scrollTop = top
        scopeTitle.textContent = libChatsScopeLabel()
        const filtering = !!((S.ui.chatScope && S.ui.chatScope !== 'all') || String(S.ui.chatFilter || '').trim())
        // 计数只在筛选 / 搜索生效时显示（未筛选时与左栏计数重复）
        scopeCount.textContent = filtering ? tr('libChats.items', { n: (visible.length) }) : ''
        clearBtn.style.display = filtering ? 'inline-flex' : 'none'
      }

      const paintBanner = ws => {
        // B3-2：接近上限的提示条（会话 > 150 或总量 > 600 万字符）
        let msgs = 0; let chars = 0
        const sessions = ws && Array.isArray(ws.sessions) ? ws.sessions : []
        for (const s of sessions) for (const m of (s.messages || [])) { msgs += 1; chars += String(m.content || '').length }
        const nearCount = sessions.length > 150 || chars > 6000000
        banner.style.display = nearCount ? '' : 'none'
        if (nearCount) banner.textContent = tr('libChats.conversationsNearingCapConversationsX10k', { n: (sessions.length), v2: (Math.round(chars / 10000)) })
      }

      const onPick = scope => {
        S.ui.chatScope = scope || 'all'
        paintNav(); renderList()
        closeNoteNavDrawer()
      }

      const paintNav = () => {
        const ws = libChatsWorkspace()
        const all = ws && Array.isArray(ws.sessions) ? ws.sessions : []
        // 左栏骨架（栏头 / 四类导航 / 底部导入）由 setLibNavContent 统一装配，secs 只放当前类别的筛选区
        const secs = []
        const navItem = (scope, label, count, tip) => h('button', {
          class: 'wd-note-nav-item' + ((S.ui.chatScope || 'all') === scope ? ' active' : ''),
          type: 'button', dataset: { chatScope: scope }, title: tip,
          onClick: () => onPick(scope),
        }, h('span', { class: 'wd-note-nav-label' }, label), h('span', { class: 'wd-note-nav-n' }, String(count)))
        secs.push(h('div', { class: 'wd-note-nav-sec' },
          h('div', { class: 'wd-note-nav-title' }, tr('lib.library.scope')),
          navItem('all', tr('board.allChats'), all.length, tr('libChats.allAIChatsProjectAll')),
          navItem('starred', tr('board.starred'), all.filter(s => s.pinned === true).length, tr('libChats.starredChatsArePinnedTop')),
        ))
        // 按对象：替代原中栏的对象下拉（chatScope 同一份状态：与「范围」互斥选中）
        const objCounts = {}
        for (const s of all) { const g = libChatsObjectGroup(libChatsObjectOf(s)); if (g) objCounts[g] = (objCounts[g] || 0) + 1 }
        secs.push(h('div', { class: 'wd-note-nav-sec' },
          h('div', { class: 'wd-note-nav-title' }, tr('libChats.byObject')),
          ...LIB_CHATS_OBJECT_GROUPS.map(([g, labelKey]) => navItem(g, tr(labelKey), objCounts[g] || 0, tr('libChats.filterByGroupTip', { name: tr(labelKey) }))),
        ))
        setLibNavContent(navEl, secs)
        paintBanner(ws)
      }

      S.transient.libListRefresh = renderList
      S.transient.libNavRefresh = paintNav
      S.transient.libBarRefresh = null
      bindPaneSearchInput(search, { setValue: v => { S.ui.chatFilter = v }, onChange: () => renderList() })

      if (libChatsEnabled()) libChatsEnsureLoaded()
      paintNav()
      renderList()
      const navBackdrop = h('div', { class: 'wd-note-nav-backdrop', 'aria-hidden': 'true', onClick: () => { closeNoteNavDrawer() } })
      return [
        navEl,
        navBackdrop,
        h('div', { class: 'wd-left-col wd-note-list-col wd-ref-list-col wd-chats-list-col' },
          h('div', { class: 'wd-note-list-head' },
            h('div', { class: 'wd-note-list-head-main' }, scopeTitle, scopeCount),
            clearBtn,
            chatActions,
          ),
          h('div', { class: 'wd-left-tools wd-note-tools-row' }, search),
          banner,
          listEl,
        ),
      ]
    }
