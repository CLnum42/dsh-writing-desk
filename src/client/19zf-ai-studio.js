/* 19zf：AI 助手全屏工作台外壳（左对话列表 / 中当前对话 19zh / 右来源列表 19zn，共用 ai-workspace.json；入口：顶栏「助手」或 ⌥⌘A）。 */

    /** 窄窗判定（<980 只显示一栏；测试 / 无布局环境按宽屏处理）。 */
    function narrowStudioCols() {
      const w = (typeof rootEl !== 'undefined' && rootEl && rootEl.clientWidth) || (typeof window !== 'undefined' ? window.innerWidth : 0) || 1200
      return w > 0 && w < 980
    }

    function assistantStudioActive() {
      return !!(S.ui.assistantFull && S.transient.ready && !S.transient.initError && S.data.project && assistantV2Enabled())
    }

    function assistantStudioFocusInput() {
      setTimeout(() => {
        try {
          if (!S.ui.assistantFull || !rootEl) return
          const inp = rootEl.querySelector('[data-aw-input]')
          if (inp) { inp.focus({ preventScroll: true }); S.ui.awStudio.focusComposer = false }
        } catch { /* ignore */ }
      }, 30)
    }

    /** 退出全屏后把焦点交回正文编辑器（不滚动、不改选区）；没有编辑器则不动焦点。 */
    function assistantStudioReturnFocus() {
      setTimeout(() => {
        try {
          if (S.ui.assistantFull || !S.data.project || S.ui.view !== 'project') return
          const cid = (S.ui.mode === 'body' ? (S.transient.activeRichBodyId || S.ui.selectedChapterId) : S.ui.selectedChapterId) || ''
          const entry = cid && S.transient.richChapterEditors && S.transient.richChapterEditors.get ? S.transient.richChapterEditors.get(cid) : null
          if (entry && entry.handle && typeof entry.handle.focus === 'function') { entry.handle.focus(); return }
          if (S.ui.mode === 'write' && typeof tryResumeWritingTextarea === 'function') tryResumeWritingTextarea()
        } catch { /* ignore */ }
      }, 120)
    }

    /** 打开全屏工作台；sessionId 省略时保持当前会话。返回 Promise（工作区加载完毕后 resolve）。 */
    async function assistantStudioOpen(sessionId, opts = {}) {
      if (!assistantV2Enabled() || !S.data.project) return
      const fromDock = !!(opts && opts.fromDock)
      // 从已打开的侧栏进全屏保持同一段内容（抓阅读锚点）；直接从写作台进入才回到最新一条
      const keepReading = fromDock || assistantV2State.open
      const hasAnchor = keepReading && assistantV2StashScrollAnchor(assistantV2ListEl())
      try { if (typeof S.transient.aiDrawer !== 'undefined' && S.transient.aiDrawer.open) closeAiDrawer() } catch { /* ignore */ }
      // 全屏与右栏停靠 / 覆盖层互斥：进入全屏先把旧的停靠层收起；从侧栏「全屏」进入时记住退出要回侧栏
      assistantV2State.open = false
      S.ui.assistantFull = true
      S.ui.awStudio.returnToDock = fromDock
      S.ui.awStudio.focusComposer = true
      // 进入全屏是新的阅读现场：清掉上一轮的卡片栈与按轮回执选择（会话本身不变）
      S.ui.awStudio.cardStack = []
      S.ui.awStudio.cardRestore = null
      S.ui.awStudio.receiptMsgId = ''; S.ui.awStudio.sidePage = ''
      assistantV2State.cardStack = []
      assistantV2State.cardOrigin = ''
      // 没有可继承的阅读锚点（直接进全屏）：从最新一条看起（1e9 = 「到底」，由 assistantV2SetScrollTop 夹到真实高度）
      if (!hasAnchor) { assistantV2State.pendingScrollAnchor = null; assistantV2State.scrollTop = 1e9; assistantV2State.liveStick = true }
      const pid = S.data.project.id
      const needHydrate = assistantV2State.projectId !== pid || !assistantV2State.workspace
      if (needHydrate) { render(); await assistantV2HydrateProject(pid, { keepFull: true, keepDockReturn: S.ui.awStudio.returnToDock }) }
      if (!S.ui.assistantFull || !S.data.project || S.data.project.id !== pid) return
      if (sessionId && assistantV2State.workspace && assistantV2State.workspace.activeSessionId !== sessionId) {
        try {
          const r = await updateAssistantSessionRequest(pid, sessionId, { active: true, baseRevision: assistantV2State.workspace.revision })
          if (S.data.project && S.data.project.id === pid && !assistantV2State.busy && r && r.workspace) assistantV2State.workspace = r.workspace
        } catch (e) { toast(tr('awsp.failedSwitchChat') + ((e && e.message) || e), 'err') }
      }
      if (!S.ui.assistantFull) return
      assistantV2EnsureObject()
      render()
      if (S.ui.awStudio.focusComposer) assistantStudioFocusInput()
    }

    /** 全屏工作台「缩小到侧栏」：退出全屏并把当前对话收回右栏侧栏（保持当前会话与草稿）。 */
    function assistantStudioCollapseToDock() {
      if (!S.ui.assistantFull) return
      S.ui.awStudio.returnToDock = true
      assistantStudioClose()
    }

    function assistantStudioClose(opts = {}) {
      if (!S.ui.assistantFull) return
      if (typeof assistantPickerClose === 'function') assistantPickerClose()
      const toDock = !!S.ui.awStudio.returnToDock
      const restoreDock = toDock && assistantV2Enabled() && !!S.data.project
      if (restoreDock) assistantV2StashScrollAnchor(assistantV2ListEl()) // 回侧栏前抓全屏阅读锚点
      S.ui.awStudio.returnToDock = false
      S.ui.assistantFull = false
      S.ui.awStudio.focusComposer = false
      S.ui.awStudio.cardStack = []
      S.ui.awStudio.cardRestore = null
      S.ui.awStudio.receiptMsgId = ''; S.ui.awStudio.sidePage = ''
      if (restoreDock) assistantV2State.open = true
      if (opts && opts.skipRender) {
        if (restoreDock && !assistantV2State.workspace && !assistantV2State.loading) setTimeout(() => { if (assistantV2State.open && !S.ui.assistantFull) void assistantV2OpenSide({ captureTrigger: false }) }, 0)
        else if (restoreDock) setTimeout(() => { if (assistantV2State.open && !S.ui.assistantFull && typeof assistantDockFocusInput === 'function') assistantDockFocusInput() }, 40)
        return
      }
      if (restoreDock) {
        if (!assistantV2State.workspace && !assistantV2State.loading) { void assistantV2OpenSide({ captureTrigger: false }); return }
        // 有阅读锚点时由侧栏列表挂载后按锚点还原；没有锚点且仍贴底才重新落到底部。
        if (!assistantV2State.pendingScrollAnchor && assistantV2State.liveStick !== false) assistantV2State.scrollTop = 1e9
        render()
        if (typeof assistantDockFocusInput === 'function') assistantDockFocusInput()
        return
      }
      render()
      assistantStudioReturnFocus()
    }

    /** 共享顶栏 / 工作区共用的 Esc 处理：先退成果卡，再退出助手工作区。 */
    function assistantStudioTopbarEscape(e) {
      if (!e || e.key !== 'Escape' || e.isComposing || e.defaultPrevented || (modalStack && modalStack.length)) return
      e.preventDefault()
      if (typeof assistantCardStudioStack === 'function' && assistantCardStudioStack().length && typeof assistantCardBack === 'function') { assistantCardBack(); return }
      assistantStudioClose()
    }

    function toggleAssistantStudioV2() {
      if (S.ui.assistantFull) { assistantStudioClose(); return }
      return assistantStudioOpen()
    }

    /** 新建对话：继承刚刚对话的来源勾选与写作正文 / 网页搜索开关；没有上一段对话时才按当前对象给初次来源。 */
    async function assistantStudioNewSession() {
      const st = assistantV2State
      if (!S.data.project || !st.workspace || st.busy) return
      const pid = S.data.project.id
      const rawPrev = typeof assistantV2RawActiveSession === 'function' ? assistantV2RawActiveSession() : null
      const hadPrev = !!assistantV2ActiveSession() || !!rawPrev
      await assistantV2NewSession()
      if (!assistantV2SameProject(pid)) return
      const s = assistantV2ActiveSession()
      if (!hadPrev && s && (!Array.isArray(s.messages) || !s.messages.length)) {
        S.ui.awStudio.cardStack = []
        S.ui.awStudio.cardRestore = null
        S.ui.awStudio.receiptMsgId = ''
        const seed = assistantScopeFromObject(assistantV2CurrentObject())
        if (seed) {
          try {
            const r = await updateAssistantSessionRequest(pid, s.id, { scope: seed, baseRevision: st.workspace.revision })
            if (assistantV2SameProject(pid) && !st.busy && r && r.workspace) st.workspace = r.workspace
          } catch { /* 初始范围失败不挡新建 */ }
        }
      } else {
        S.ui.awStudio.cardStack = []
        S.ui.awStudio.cardRestore = null
        S.ui.awStudio.receiptMsgId = ''
      }
      if (S.ui.assistantFull) { st.notice = ''; render(); assistantStudioFocusInput() }
    }

    /** 从左侧列表切换会话：把该会话设为工作区 active；生成中不允许切换（避免流式内容写进另一段对话）。 */
    function assistantStudioPickSession(sid) {
      const st = assistantV2State
      if (!sid || !st.workspace) return
      if (st.workspace.activeSessionId === sid && !st.freshDraft) {
        if (S.ui.assistantFull) assistantStudioFocusInput()
        else if (st.open && typeof assistantDockFocusInput === 'function') assistantDockFocusInput()
        return
      }
      if (st.busy) { toast(tr('awsp.assistantIsBusyWaitIt'), 'warn'); return }
      if (typeof assistantPickerClose === 'function') assistantPickerClose()
      S.ui.awStudio.cardStack = []
      S.ui.awStudio.cardRestore = null
      S.ui.awStudio.receiptMsgId = ''
      assistantV2State.attachments = []
      assistantV2State.attachmentNotice = ''
      assistantV2State.scopePreview = null
      assistantV2SetActiveSession(sid).then(() => {
        if (S.ui.assistantFull) { S.ui.awStudio.focusComposer = true; assistantStudioFocusInput() }
        else if (st.open && typeof assistantDockFocusInput === 'function') assistantDockFocusInput()
      })
    }

    async function assistantStudioRenameSession(s) {
      const st = assistantV2State
      if (!s || !S.data.project || !st.workspace || st.busy) return
      const title = await promptDialog({ title: tr('awsp.renameChat'), label: tr('awsp.chatTitle'), defaultValue: s.title || tr('lib.material.newChat'), placeholder: tr('awsp.eGIntroductionKeyLiterature'), multiline: false, confirmText: tr('board.save'), maxLength: 120 })
      if (title == null) return
      const next = String(title).trim()
      if (!next) { toast(tr('awsp.titleCannotBeEmpty'), 'warn'); return }
      const pid = S.data.project.id
      try {
        const r = await updateAssistantSessionRequest(pid, s.id, { title: next, baseRevision: st.workspace.revision })
        if (!assistantV2SameProject(pid) || !r || !r.workspace) return
        st.workspace = r.workspace
        render()
      } catch (e) { toast(tr('awsp.renameFailed') + ((e && e.message) || e), 'err') }
    }

    async function assistantStudioDeleteSession(s) {
      const st = assistantV2State
      if (!s || !S.data.project || !st.workspace || st.busy) return
      const n = Array.isArray(s.messages) ? s.messages.length : 0
      const ok = await confirmDialog({
        title: tr('awsp.deleteThisChat'),
        message: tr('awsp.deleteChatConfirmMessage', { title: s.title || tr('awsp.newChatDefaultLabel'), n }),
        confirmText: tr('lib.material.delete'), cancelText: tr('awsp.keep'), danger: true,
      })
      if (!ok) return
      const pid = S.data.project.id
      try {
        const r = await deleteAssistantSessionRequest(pid, s.id, { baseRevision: st.workspace.revision })
        if (!assistantV2SameProject(pid) || !r || !r.workspace) return
        st.workspace = r.workspace
        // 删除当前会话后工作区自动切到另一段对话：沿用切换会话的本地状态重置，避免旧对象的「在写」、
        // 草稿、滚动位置、展开卡与成果卡栈残留到新选中的会话上。
        st.draft = ''
        st.object = null
        st.pendingScrollAnchor = null
        st.scrollTop = 1e9
        st.liveStick = true
        st.expandedArtifactId = ''
        st.lastReceipt = null
        S.ui.awStudio.cardStack = []
        S.ui.awStudio.cardRestore = null
        S.ui.awStudio.receiptMsgId = ''
        assistantV2EnsureObject()
        render()
        toast(tr('awsp.chatDeleted'))
      } catch (e) { toast(tr('lib.detail.deleteFailed') + ((e && e.message) || e), 'err') }
    }

    function assistantStudioDateLabel(iso) {
      const ms = Date.parse(String(iso || ''))
      if (!Number.isFinite(ms)) return ''
      const d = new Date(ms)
      const now = new Date()
      const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
      const hh = String(d.getHours()).padStart(2, '0')
      const mm = String(d.getMinutes()).padStart(2, '0')
      if (sameDay) return tr('awsp.todayTimeLabel', { time: `${hh}:${mm}` })
      return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }

    /** 会话副行预览：取最近一条非空消息，剥掉 Markdown 记号只留纯文字；只读不写。 */
    function assistantSessionPreview(session) {
      const msgs = session && Array.isArray(session.messages) ? session.messages : []
      for (let i = msgs.length - 1; i >= 0; i--) {
        const m = msgs[i]
        if (!m || !String(m.content || '').trim()) continue
        const clean = String(m.content)
          .replace(/```[\s\S]*?```/g, ' ')
          .replace(/^\s*>\s?/gm, '')
          .replace(/[#*_`|]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
        if (clean) return clean
      }
      return ''
    }

    /** 左栏时间分组：今天 / 昨天 / 近 7 天 / 更早（按本地日历日分桶，不改会话数据与排序）。 */
    function assistantSessionGroupLabel(updatedAt) {
      const t = Date.parse(String(updatedAt || '')) || 0
      if (!t) return tr('awsp.earlier')
      const now = new Date()
      const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
      const d = new Date(t)
      const startDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
      const days = Math.round((startToday - startDay) / 86400000)
      if (days <= 0) return tr('awsp.today')
      if (days === 1) return tr('awsp.yesterday')
      if (days < 7) return tr('awsp.lastDays')
      return tr('awsp.earlier')
    }

    /** 左侧对话列表的一行：标题（可带星标图标）+ 最近内容预览与条数 + 悬停「⋯」菜单（重命名 / 删除）。 */
    function assistantStudioSessionRow(s, active, opts = {}) {
      const onPick = typeof opts.onPick === 'function' ? opts.onPick : assistantStudioPickSession
      const count = Array.isArray(s.messages) ? s.messages.length : 0
      const timeLabel = assistantStudioDateLabel(s.updatedAt)
      const titleText = String(s.title || tr('lib.material.newChat'))
      const preview = assistantSessionPreview(s)
      const timeLabelText = timeLabel ? String(timeLabel) : ''
      const fullTitle = titleText + (timeLabelText ? ' · ' + timeLabelText : '') + (preview ? '\n' + String(tr('awsp.latest')) + preview.slice(0, 90) : '')
      const moreBtn = h('button', {
        class: 'wd-iconbtn wd-aw-st-sess-more', type: 'button', title: tr('awsp.renameDeleteThisChat'), 'aria-label': tr('awsp.chatActions'), 'aria-haspopup': 'menu',
        dataset: { awSessMore: s.id },
        onClick: e => {
          if (e && e.stopPropagation) e.stopPropagation()
          openMenu(e.currentTarget, [
            { label: tr('awsp.rename'), icon: 'note', onClick: () => assistantStudioRenameSession(s) },
            { label: tr('awsp.deleteThisChat2'), icon: 'trash', onClick: () => assistantStudioDeleteSession(s) },
          ])
        },
      }, ic('more', 14))
      return h('div', { class: 'wd-aw-st-sess' + (active ? ' is-on' : ''), dataset: { awSessRow: s.id } },
        h('button', {
          class: 'wd-aw-st-sess-main', type: 'button', dataset: { awSess: s.id },
          'aria-current': active ? 'true' : 'false', title: fullTitle,
          onClick: () => onPick(s.id),
        },
          h('div', { class: 'wd-aw-st-sess-headline' },
            s.pinned ? h('span', { class: 'wd-aw-st-pin', title: tr('board.starred'), 'aria-hidden': 'true' }, ic('pin', 11)) : null,
            h('span', { class: 'wd-aw-st-sess-title' }, titleText)),
          h('div', { class: 'wd-aw-st-sess-meta' },
            h('span', { class: 'wd-aw-st-sess-preview' }, count ? (preview || tr('awsp.noTextPreview')) : tr('awsp.noChatYet')),
            h('span', { class: 'wd-aw-st-sess-count' }, String(tr('awsp.messages', { n: count })))),
        ),
        moreBtn,
      )
    }

    function assistantStudioLeft(ws, activeId) {
      const st = assistantV2State
      const sorted = [...((ws && ws.sessions) || [])].sort((a, b) => String(b && b.updatedAt || '').localeCompare(String(a && a.updatedAt || '')) || String(b && b.id || '').localeCompare(String(a && a.id || '')))
      const qIn = h('input', { class: 'wd-input wd-aw-st-search', type: 'search', placeholder: tr('awsp.searchChatTitle'), 'aria-label': tr('awsp.searchChatTitle2'), dataset: { awSessSearch: '1' } })
      const listBox = h('div', { class: 'wd-aw-st-sesslist', dataset: { awSessList: '1' }, 'data-scroll-key': 'aw-st-sess' })
      const paint = () => {
        const q = String(qIn.value || '').trim().toLowerCase()
        const rows = sorted.filter(s => !q || String(s && s.title || tr('lib.material.newChat')).toLowerCase().includes(q))
        listBox.replaceChildren()
        if (!rows.length) {
          listBox.appendChild(h('div', { class: 'wd-aw-led-hint' }, q ? tr('awsp.noMatchingChats') : tr('awsp.noChatsYetClickNew')))
          return
        }
        let lastGroup = ''
        for (const s of rows) {
          if (!q) {
            const gl = assistantSessionGroupLabel(s.updatedAt)
            if (gl !== lastGroup) { listBox.appendChild(h('div', { class: 'wd-aw-st-grouphead' }, gl)); lastGroup = gl }
          }
          listBox.appendChild(assistantStudioSessionRow(s, s.id === activeId))
        }
      }
      qIn.addEventListener('input', paint)
      paint()
      return h('aside', { class: 'wd-aw-st-left', dataset: { awCol: 'left' }, 'aria-label': tr('awsp.conversations') },
        h('div', { class: 'wd-aw-st-lefthead' },
          h('span', { class: 'wd-aw-st-lefttitle' }, tr('lib.detail.chats'), h('span', { class: 'wd-aw-st-count' }, String(sorted.length)))),
        h('button', {
          class: 'wd-btn wd-btn-primary wd-aw-st-new', type: 'button', dataset: { awNew: '1' }, disabled: !ws || !!st.busy || st.loading,
          title: tr('awsp.newChatInheritsCurrentSources'), onClick: () => assistantStudioNewSession(),
        }, ic('plus', 14), h('span', null, tr('lib.material.newChat'))),
        h('div', { class: 'wd-aw-st-searchwrap' }, h('span', { class: 'wd-aw-st-search-ic', 'aria-hidden': 'true' }, ic('search', 12)), qIn),
        listBox,
      )
    }

    const AW_STUDIO_COL_DEFAULT = { left: 256, right: 332 }
    const AW_STUDIO_COL_MIN = { left: 200, right: 240 }
    const AW_STUDIO_MID_MIN = 360
    const AW_STUDIO_PAD = 24
    const AW_STUDIO_GAP = 10

    /** 全屏工作台左 / 右栏是否展开（宽屏状态；窄窗改由顶条分段切换）。 */
    function assistantStudioColOpen(side) {
      return side === 'left' ? S.ui.awStudio.left !== false : S.ui.awStudio.right !== false
    }

    function assistantStudioViewportW() {
      try { if (rootEl && rootEl.clientWidth) return rootEl.clientWidth } catch { /* ignore */ }
      return (typeof window !== 'undefined' && window.innerWidth) || 1280
    }
    function assistantStudioColPref(side) {
      const ui = S.ui.awStudio
      const n = Number(side === 'left' ? ui.leftW : ui.rightW)
      return isFinite(n) && n > 0 ? n : AW_STUDIO_COL_DEFAULT[side]
    }
    /** 某一侧栏自动布局时的最大宽度（按当前自动有效宽度计算）。 */
    function assistantStudioColMax(side, otherOpen, otherW, W) {
      const vw = W || assistantStudioViewportW()
      const inner = Math.max(320, vw - AW_STUDIO_PAD)
      const half = Math.max(AW_STUDIO_COL_MIN[side], Math.floor((inner - 2 * AW_STUDIO_GAP) / 2))
      if (!otherOpen) return half
      return Math.max(AW_STUDIO_COL_MIN[side], Math.min(half, inner - otherW - 4 * AW_STUDIO_GAP - AW_STUDIO_MID_MIN))
    }
    /** 手动拖动上限：统一到约半窗；另一侧先压到最小、中栏守住 360 底线的可及范围。 */
    function assistantStudioDragMax(side, otherOpen, W) {
      const vw = W || assistantStudioViewportW()
      const inner = Math.max(320, vw - AW_STUDIO_PAD)
      const half = Math.max(AW_STUDIO_COL_MIN[side], Math.floor((inner - 2 * AW_STUDIO_GAP) / 2))
      if (!otherOpen) return half
      const otherSide = side === 'left' ? 'right' : 'left'
      const max = inner - AW_STUDIO_COL_MIN[otherSide] - 4 * AW_STUDIO_GAP - AW_STUDIO_MID_MIN
      return Math.max(AW_STUDIO_COL_MIN[side], Math.min(half, max))
    }
    function assistantStudioFitWidth(side) {
      const f = S.transient.awFit || {}
      const n = Number(f[side])
      return isFinite(n) && n > 0 ? n : 0
    }
    function clearAssistantStudioFit() {
      S.transient.awFit = { left: 0, right: 0 }
    }
    /** 把当前两栏偏好按现有工作台几何夹紧后写回 CSS 变量（不重绘 DOM，保留输入框草稿）。 */
    function applyAssistantStudioWidths(wrap) {
      if (!wrap) return
      const leftOn = assistantStudioColOpen('left')
      const rightOn = assistantStudioColOpen('right')
      const vw = wrap.clientWidth || assistantStudioViewportW()
      const leftW = assistantStudioColWidth('left', leftOn, rightOn, vw)
      const rightW = assistantStudioColWidth('right', leftOn, rightOn, vw)
      wrap.style.setProperty('--wd-aw-st-left-w', leftW + 'px')
      wrap.style.setProperty('--wd-aw-st-right-w', rightW + 'px')
    }
    function assistantStudioColWidth(side, leftOn, rightOn, W) {
      const pref = assistantStudioColPref(side)
      const ownFit = assistantStudioFitWidth(side)
      const base = ownFit > 0 ? Math.min(pref, Math.max(AW_STUDIO_COL_MIN[side], ownFit)) : pref
      const otherSide = side === 'left' ? 'right' : 'left'
      const otherOpen = otherSide === 'left' ? leftOn : rightOn
      const otherPref = assistantStudioColPref(otherSide)
      const otherFit = assistantStudioFitWidth(otherSide)
      const otherW = otherOpen ? (otherFit > 0 ? Math.min(otherPref, Math.max(AW_STUDIO_COL_MIN[otherSide], otherFit)) : otherPref) : 0
      const max = assistantStudioColMax(side, otherOpen, otherW, W)
      return Math.max(AW_STUDIO_COL_MIN[side], Math.min(max, base))
    }
    function saveAssistantStudioWidths() {
      try {
        localStorage.setItem('writing-desk:aw-studio-widths', JSON.stringify({ leftW: S.ui.awStudio.leftW, rightW: S.ui.awStudio.rightW }))
      } catch { /* ignore */ }
    }

    /** 拖全屏工作台左 / 右栏的边界把手调宽：上限到窗口一半（另一侧收起时与中栏等宽对照），松手后记住偏好。 */
    function startAssistantStudioColResize(e, side) {
      if (!e || (e.button !== undefined && e.button !== 0)) return
      e.preventDefault()
      const wrap = rootEl && rootEl.querySelector ? rootEl.querySelector('[data-assistant-studio]') : null
      if (!wrap || wrap.getAttribute('data-narrow') === '1') return
      const body = wrap.querySelector('.wd-aw-st-body')
      if (!body) return
      const rect = body.getBoundingClientRect()
      const leftOn = assistantStudioColOpen('left')
      const rightOn = assistantStudioColOpen('right')
      const otherSide = side === 'left' ? 'right' : 'left'
      const otherOpen = otherSide === 'left' ? leftOn : rightOn
      const vw = wrap.clientWidth || assistantStudioViewportW()
      const otherPref = otherOpen ? assistantStudioColPref(otherSide) : 0
      const otherMin = AW_STUDIO_COL_MIN[otherSide]
      const inner = Math.max(320, vw - AW_STUDIO_PAD)
      const totalBudget = inner - 4 * AW_STUDIO_GAP - AW_STUDIO_MID_MIN
      const min = AW_STUDIO_COL_MIN[side]
      const max = assistantStudioDragMax(side, otherOpen, vw)
      // 指针落在栏缝中线（工作区留白 12 + 两侧各 10 的栏距一半）
      const seamOffset = AW_STUDIO_PAD / 2 + AW_STUDIO_GAP
      const seam = wrap.querySelector('.wd-aw-st-split.is-' + side)
      if (seam) seam.classList.add('is-resizing')
      clearAssistantStudioFit()
      document.body.classList.add('wd-col-resizing')
      const onMove = ev => {
        const raw = side === 'left' ? ev.clientX - rect.left - seamOffset : rect.right - ev.clientX - seamOffset
        const w = Math.round(Math.max(min, Math.min(max, raw)))
        if (side === 'left') S.ui.awStudio.leftW = w
        else S.ui.awStudio.rightW = w
        if (otherOpen) {
          const otherW = Math.max(otherMin, Math.min(otherPref, totalBudget - w))
          S.transient.awFit[otherSide] = otherW < otherPref ? Math.round(otherW) : 0
          wrap.style.setProperty('--wd-aw-st-' + otherSide + '-w', Math.round(otherW) + 'px')
        }
        wrap.style.setProperty('--wd-aw-st-' + side + '-w', w + 'px')
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        if (seam) seam.classList.remove('is-resizing')
        document.body.classList.remove('wd-col-resizing')
        applyAssistantStudioWidths(wrap)
        saveAssistantStudioWidths()
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }

    /** 双击栏缝复位该侧默认宽度（与四步骤分隔条双击复位同一口径），不整页重绘。 */
    function resetAssistantStudioColWidth(side) {
      if (side !== 'left' && side !== 'right') return
      S.ui.awStudio[side === 'left' ? 'leftW' : 'rightW'] = AW_STUDIO_COL_DEFAULT[side]
      clearAssistantStudioFit()
      saveAssistantStudioWidths()
      const wrap = rootEl && rootEl.querySelector ? rootEl.querySelector('[data-assistant-studio]') : null
      applyAssistantStudioWidths(wrap)
    }

    /** 全屏工作台整条栏缝的拖拽热区：从顶到底覆盖左右栏与中栏之间的留白，悬停 / 双击 / 按住拖动与四步骤分隔条一致。
     *  边界把手（.wd-aw-st-edge）是它的兄弟节点，z-index 更高，按住把手拖动仍走同一套位移阈值判定。 */
    function assistantStudioSplit(side) {
      const name = side === 'left' ? tr('awsp.conversations') : tr('awsp.sources')
      return h('div', {
        class: 'wd-aw-st-split is-' + side,
        role: 'separator',
        'aria-orientation': 'vertical',
        'aria-label': tr('awsp.dragResize', { pane: isEnglish() ? String(name).toLowerCase() : name }),
        title: tr('awsp.dragResizeUpAboutHalf', { pane: isEnglish() ? String(name).toLowerCase() : name, def: AW_STUDIO_COL_DEFAULT[side] }),
        onPointerdown: e => startAssistantStudioColResize(e, side),
        onDblclick: () => resetAssistantStudioColWidth(side),
      })
    }

    /** 全屏工作台边界把手：与 ② 大纲 / ④ 全稿同一枚 `.wd-pane-edge`（开时骑在栏间留白上、收起后贴工作区边缘，chevron 随状态反向）。
     *  开栏时按下拖动可调宽（最宽到窗口一半），没超过拖动阈值则按点击开合。 */
    function assistantStudioEdge(side) {
      return renderPaneEdge(side, {
        open: assistantStudioColOpen(side),
        assist: false,
        name: side === 'left' ? tr('awsp.conversations') : tr('awsp.sources'),
        className: 'wd-aw-st-edge',
        onSplit: true,
        onDragStart: e => startAssistantStudioColResize(e, side),
        onClick: () => assistantStudioToggleCol(side),
      })
    }

    /** 收起 / 展开全屏工作台的左或右栏：只改状态与 DOM 类（不整页 render），让栏宽、透明度与把手位置按 --wd-dur 走完，输入框焦点与草稿不丢。 */
    function assistantStudioToggleCol(side) {
      if (side !== 'left' && side !== 'right') return
      const next = !assistantStudioColOpen(side)
      S.ui.awStudio[side] = next
      clearAssistantStudioFit()
      const wrap = rootEl && rootEl.querySelector ? rootEl.querySelector('[data-assistant-studio]') : null
      if (!wrap || wrap.getAttribute('data-narrow') === '1') { render(); return }
      assistantStudioApplyCol(wrap, side, next)
      applyAssistantStudioWidths(wrap)
    }

    /** 把某一侧的开合同步到已渲染的工作台：宽屏两栏始终在 DOM 里，收起时折叠宽度并置 inert / aria-hidden。 */
    function assistantStudioApplyCol(wrap, side, open) {
      wrap.classList.toggle(side === 'left' ? 'is-left-off' : 'is-right-off', !open)
      const col = wrap.querySelector(side === 'left' ? '.wd-aw-st-left' : '.wd-aw-st-right')
      if (col) {
        if (open) { col.removeAttribute('inert'); col.removeAttribute('aria-hidden') }
        else {
          const focusIn = typeof col.contains === 'function' && typeof document !== 'undefined' && col.contains(document.activeElement)
          col.setAttribute('inert', '')
          col.setAttribute('aria-hidden', 'true')
          if (focusIn) {
            const btn0 = wrap.querySelector('.wd-aw-st-edge.is-' + side)
            if (btn0 && typeof btn0.focus === 'function') { try { btn0.focus({ preventScroll: true }) } catch { /* ignore */ } }
          }
        }
      }
      const btn = wrap.querySelector('.wd-aw-st-edge.is-' + side)
      if (!btn) return
      const actionKey = open ? 'home.wcCollapse' : 'lib.library.expand'
      const panelKey = side === 'left' ? 'awsp.conversations' : 'awsp.sources'
      const key = side === 'left' ? '[' : ']'
      const ariaText = String(tr('awsp.panelActionLabel', { action: tr(actionKey), panel: tr(panelKey) }))
      btn.setAttribute('aria-expanded', String(open))
      btn.setAttribute('aria-label', ariaText)
      btn.title = String(tr('awsp.panelActionTitle', { label: ariaText, key }))
      btn.classList.toggle('is-open', open)
      btn.classList.toggle('is-closed', !open)
      const ico = btn.querySelector('.wd-ic')
      const iconName = side === 'left' ? (open ? 'left' : 'right') : (open ? 'right' : 'left')
      if (ico && typeof ICONS !== 'undefined' && ICONS[iconName]) ico.innerHTML = ICONS[iconName]
    }

    /** 全屏工作台主体：三栏（左对话列表 / 中对话 / 右来源列表）。顶条由外层 .wd-app 单独渲染，这里不再重复渲染。
     *  宽屏下左 / 右栏始终渲染（收起由 `.is-left-off` / `.is-right-off` 折叠宽度，保证展开 / 收起有过渡动画，边界把手在栏间与工作区边缘之间移动）；窄窗仍单栏。 */
    function renderAssistantStudio() {
      const st = assistantV2State
      const ws = st.workspace
      const session = assistantV2ActiveSession()
      const uiSession = session || (typeof assistantV2DraftSession === 'function' ? assistantV2DraftSession() : null)
      const object = assistantV2CurrentObject()
      const ui = S.ui.awStudio
      const narrow = narrowStudioCols()
      const leftOn = ui.left !== false
      const rightOn = ui.right !== false
      const col = narrow ? (['left', 'center', 'right'].includes(ui.narrow) ? ui.narrow : 'center') : 'center'
      const leftCol = assistantStudioLeft(ws, st.freshDraft ? '' : (ws && ws.activeSessionId))
      const rightCol = assistantCardStudioStack().length ? assistantStudioCardColumn() : assistantStudioLedger(uiSession)
      if (!narrow) {
        if (!leftOn) { leftCol.setAttribute('inert', ''); leftCol.setAttribute('aria-hidden', 'true') }
        if (!rightOn) { rightCol.setAttribute('inert', ''); rightCol.setAttribute('aria-hidden', 'true') }
      }
      const vw = assistantStudioViewportW()
      const leftW = assistantStudioColWidth('left', leftOn, rightOn, vw)
      const rightW = assistantStudioColWidth('right', leftOn, rightOn, vw)
      const wrap = h('div', {
        class: 'wd-aw-st' + (narrow ? ' is-narrow is-col-' + col : (leftOn ? '' : ' is-left-off') + (rightOn ? '' : ' is-right-off')),
        style: narrow ? null : `--wd-aw-st-left-w:${leftW}px;--wd-aw-st-right-w:${rightW}px`,
        dataset: { assistantStudio: '1', narrow: narrow ? '1' : '0', col },
        onKeyDown: assistantStudioTopbarEscape,
      },
        narrow
          ? h('div', { class: 'wd-aw-st-narrowbar' },
              h('div', { class: 'wd-aw-st-narrowseg', role: 'tablist', 'aria-label': tr('awsp.narrowWindowPaneSwitch') },
                ...[['left', tr('lib.detail.chats')], ['center', tr('awsp.current')], ['right', tr('lib.library.sources')]].map(([val, label]) => h('button', {
                  class: 'wd-aw-st-narrowbtn' + (col === val ? ' is-on' : ''), type: 'button', role: 'tab', 'aria-selected': col === val ? 'true' : 'false',
                  dataset: { awNarrowSeg: val },
                  onClick: () => { ui.narrow = val; render() },
                }, label))))
          : null,
        h('div', { class: 'wd-aw-st-body' },
          narrow
            ? (col === 'left' ? leftCol : col === 'right' ? rightCol : assistantStudioCenter(session, ws, object))
            : [leftCol, assistantStudioCenter(session, ws, object), rightCol,
                assistantStudioSplit('left'), assistantStudioSplit('right'),
                assistantStudioEdge('left'), assistantStudioEdge('right')],
        ),
      )
      assistantV2WireListScroll()
      return wrap
    }