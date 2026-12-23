    function renderChatsTab() {
      const navEl = h('aside', { class: 'wd-note-nav wd-ref-nav wd-chats-nav wd-scroll', 'aria-label': '对话分类' })
      const search = h('input', { class: 'wd-input', placeholder: '搜索对话…', style: { flex: 1, minWidth: '100px' }, value: S.ui.chatFilter || '', 'data-focus-key': 'filter-chats', dataset: { chatSearch: '1' } })
      const listEl = h('div', { class: 'wd-left-list wd-scroll', 'data-scroll-key': 'list-chats', dataset: { chatList: '1' } })
      const scopeTitle = h('span', { class: 'wd-note-scope-title' })
      const scopeCount = h('span', { class: 'wd-note-scope-count' })
      const clearBtn = h('button', { class: 'wd-linkbtn', title: '回到全部对话并清除搜索', dataset: { chatClear: '1' }, onClick: () => { S.ui.chatFilter = ''; S.ui.chatScope = 'all'; search.value = ''; paintNav(); renderList() } }, '清除筛选')
      // 对话对象筛选（按对象）已上移到左栏 section；栏头右端只留类别主操作「新建对话」+ 出错时的「重新读取」
      const navToggle = h('button', {
        class: 'wd-iconbtn wd-note-nav-toggle', type: 'button',
        title: '展开 / 收起对话导航', 'aria-label': '展开或收起对话导航',
        'aria-expanded': String(S.ui.leftOpen !== false),
        onClick: e => { toggleLibNavControl(e.currentTarget) },
      }, ic('rows', 14))

      const banner = h('div', { class: 'wd-chats-banner', dataset: { chatBanner: '1' }, style: { display: 'none' } })
      const retryBtn = h('button', { class: 'wd-btn wd-btn-sm', type: 'button', dataset: { chatReload: '1' }, title: '重新读取对话', style: { display: 'none' }, onClick: () => { S.transient.libChatsState.workspace = null; S.transient.libChatsState.pid = ''; libChatsEnsureLoaded(); refreshRegion('lib') } }, '重新读取')
      const chatActions = h('div', { class: 'wd-note-actions' },
        retryBtn,
        h('button', {
          class: 'wd-btn wd-btn-sm wd-btn-primary wd-chat-new-btn', type: 'button', dataset: { chatNew: '1' },
          title: '新建一段对话并打开助手', onClick: () => { libChatsStartNew() },
        }, ic('plus', 13), '新建对话'),
      )

      const renderList = () => {
        const top = listEl.scrollTop
        listEl.innerHTML = ''
        const ws = libChatsWorkspace()
        if (retryBtn) retryBtn.style.display = 'none'
        if (!libChatsEnabled()) {
          appendChildren(listEl, [emptyState({ icon: 'spark', title: '对话历史保存已关闭', hint: '在「设置 → 助手」里打开「保留对话历史」后，对话会自动保存在这里。' })])
          scopeTitle.textContent = '对话'
          scopeCount.textContent = ''
          clearBtn.style.display = 'none'
          return
        }
        if (!ws && S.transient.libChatsState.loading) {
          appendChildren(listEl, [emptyState({ compact: true, title: '正在读取对话…' })])
          return
        }
        if (!ws && S.transient.libChatsState.error) {
          if (retryBtn) retryBtn.style.display = ''
          appendChildren(listEl, [emptyState({ icon: 'spark', title: '读取对话失败', hint: String(S.transient.libChatsState.error), block: true })])
          return
        }
        const visible = libChatsVisibleSessions(ws)
        appendChildren(listEl, [buildChatItems(visible, ws)])
        listEl.scrollTop = top
        scopeTitle.textContent = libChatsScopeLabel()
        const filtering = !!((S.ui.chatScope && S.ui.chatScope !== 'all') || String(S.ui.chatFilter || '').trim())
        // 计数只在筛选 / 搜索生效时显示（未筛选时与左栏计数重复）
        scopeCount.textContent = filtering ? `共 ${visible.length} 段` : ''
        clearBtn.style.display = filtering ? 'inline-flex' : 'none'
      }

      const paintBanner = ws => {
        // B3-2：接近上限的提示条（会话 > 150 或总量 > 600 万字符）
        let msgs = 0; let chars = 0
        const sessions = ws && Array.isArray(ws.sessions) ? ws.sessions : []
        for (const s of sessions) for (const m of (s.messages || [])) { msgs += 1; chars += String(m.content || '').length }
        const nearCount = sessions.length > 150 || chars > 6000000
        banner.style.display = nearCount ? '' : 'none'
        if (nearCount) banner.textContent = `对话接近上限（${sessions.length} 段 · 约 ${Math.round(chars / 10000)} 万字）：可删除旧对话或存为笔记；星标对话不会被自动淘汰。`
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
          h('div', { class: 'wd-note-nav-title' }, '范围'),
          navItem('all', '全部对话', all.length, '项目里的全部 AI 对话（默认全部保留）'),
          navItem('starred', '已星标', all.filter(s => s.pinned === true).length, '星标对话置顶显示，并免于将来按时间自动淘汰'),
        ))
        // 按对象：替代原中栏的对象下拉（chatScope 同一份状态：与「范围」互斥选中）
        const objCounts = {}
        for (const s of all) { const g = libChatsObjectGroup(libChatsObjectOf(s)); if (g) objCounts[g] = (objCounts[g] || 0) + 1 }
        secs.push(h('div', { class: 'wd-note-nav-sec' },
          h('div', { class: 'wd-note-nav-title' }, '按对象'),
          ...LIB_CHATS_OBJECT_GROUPS.map(([g, label]) => navItem(g, label, objCounts[g] || 0, `只显示针对${label}发起的对话（可再与搜索叠加）`)),
        ))
        setLibNavContent(navEl, secs)
        paintBanner(ws)
      }

      S.transient.libListRefresh = renderList
      S.transient.libNavRefresh = paintNav
      S.transient.libBarRefresh = null
      search.addEventListener('input', () => { S.ui.chatFilter = search.value; renderList() })

      if (libChatsEnabled()) libChatsEnsureLoaded()
      paintNav()
      renderList()
      const navBackdrop = h('div', { class: 'wd-note-nav-backdrop', 'aria-hidden': 'true', onClick: () => { closeNoteNavDrawer() } })
      return [
        navEl,
        navBackdrop,
        h('div', { class: 'wd-left-col wd-note-list-col wd-ref-list-col wd-chats-list-col' },
          h('div', { class: 'wd-note-list-head' },
            navToggle,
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
