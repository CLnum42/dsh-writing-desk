/* ───────────────────────── 19zf：AI 助手全屏工作台（外壳：顶条 / 左栏对话列表 / 三栏布局） ─────────────────────────
     * 入口：顶栏「助手」单击或 ⌥⌘A → 进全屏；写作中轻问仍可走右栏停靠 / ③④ 右栏「对话」页签。
     * 三栏：左 = 对话列表（新对话 / 搜索 / 切换 / 重命名 / 删除）；中 = 当前对话（19zh）；
     *       右 = 上下文范围与账本（19zg）。三栏共用同一份 ai-workspace.json（三态一源）。
     * 全屏时由 render() 把工作区整屏换成 renderAssistantStudio()（不盖固定层），退出后工作区照常挂载。 */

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
    async function assistantStudioOpen(sessionId) {
      if (!assistantV2Enabled() || !S.data.project) return
      try { if (typeof S.transient.aiDrawer !== 'undefined' && S.transient.aiDrawer.open) closeAiDrawer() } catch { /* ignore */ }
      // 全屏与右栏停靠 / 覆盖层互斥：进入全屏先把旧的停靠层收起，退出后再由顶栏按需打开
      assistantV2State.open = false
      S.ui.assistantFull = true
      S.ui.awStudio.focusComposer = true
      // 进入全屏是新的阅读现场：清掉上一轮的卡片栈与按轮回执选择（会话本身不变）
      S.ui.awStudio.cardStack = []
      S.ui.awStudio.cardRestore = null
      S.ui.awStudio.receiptMsgId = ''
      assistantV2State.cardStack = []
      assistantV2State.cardOrigin = ''
      const pid = S.data.project.id
      render()
      if (assistantV2State.projectId !== pid || !assistantV2State.workspace) {
        await assistantV2HydrateProject(pid)
      }
      if (!S.ui.assistantFull || !S.data.project || S.data.project.id !== pid) return
      if (sessionId && assistantV2State.workspace && assistantV2State.workspace.activeSessionId !== sessionId) {
        try {
          const r = await updateAssistantSessionRequest(pid, sessionId, { active: true, baseRevision: assistantV2State.workspace.revision })
          if (S.data.project && S.data.project.id === pid && !assistantV2State.busy && r && r.workspace) assistantV2State.workspace = r.workspace
        } catch (e) { toast('切换对话失败：' + ((e && e.message) || e), 'err') }
      }
      if (!S.ui.assistantFull) return
      assistantV2EnsureObject()
      render()
      if (S.ui.awStudio.focusComposer) assistantStudioFocusInput()
    }

    function assistantStudioClose() {
      if (!S.ui.assistantFull) return
      if (typeof assistantPickerClose === 'function') assistantPickerClose()
      S.ui.assistantFull = false
      S.ui.awStudio.focusComposer = false
      S.ui.awStudio.cardStack = []
      S.ui.awStudio.cardRestore = null
      S.ui.awStudio.receiptMsgId = ''
      render()
      assistantStudioReturnFocus()
    }

    function toggleAssistantStudioV2() {
      if (S.ui.assistantFull) { assistantStudioClose(); return }
      return assistantStudioOpen()
    }

    /** 新建对话：空会话自动把当前「在写」对象（章节 / 笔记）放进范围，作者随后可在右栏改。 */
    async function assistantStudioNewSession() {
      const st = assistantV2State
      if (!S.data.project || !st.workspace || st.busy) return
      const pid = S.data.project.id
      await assistantV2NewSession()
      if (!assistantV2SameProject(pid)) return
      const s = assistantV2ActiveSession()
      if (s && (!Array.isArray(s.messages) || !s.messages.length)) {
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
      }
      if (S.ui.assistantFull) { st.notice = ''; render(); assistantStudioFocusInput() }
    }

    /** 从左侧列表切换会话：把该会话设为工作区 active；生成中不允许切换（避免流式内容写进另一段对话）。 */
    function assistantStudioPickSession(sid) {
      const st = assistantV2State
      if (!sid || !st.workspace) return
      if (st.workspace.activeSessionId === sid) { assistantStudioFocusInput(); return }
      if (st.busy) { toast('助手正在处理中，等它完成或先点「停止」', 'warn'); return }
      if (typeof assistantPickerClose === 'function') assistantPickerClose()
      S.ui.awStudio.cardStack = []
      S.ui.awStudio.cardRestore = null
      S.ui.awStudio.receiptMsgId = ''
      assistantV2State.attachments = []
      assistantV2State.scopePreview = null
      assistantV2SetActiveSession(sid).then(() => { if (S.ui.assistantFull) { S.ui.awStudio.focusComposer = true; assistantStudioFocusInput() } })
    }

    async function assistantStudioRenameSession(s) {
      const st = assistantV2State
      if (!s || !S.data.project || !st.workspace || st.busy) return
      const title = await promptDialog({ title: '重命名对话', label: '对话标题', defaultValue: s.title || '新对话', placeholder: '例如：导论 文献要点', multiline: false, confirmText: '保存', maxLength: 120 })
      if (title == null) return
      const next = String(title).trim()
      if (!next) { toast('标题不能为空', 'warn'); return }
      const pid = S.data.project.id
      try {
        const r = await updateAssistantSessionRequest(pid, s.id, { title: next, baseRevision: st.workspace.revision })
        if (!assistantV2SameProject(pid) || !r || !r.workspace) return
        st.workspace = r.workspace
        render()
      } catch (e) { toast('重命名失败：' + ((e && e.message) || e), 'err') }
    }

    async function assistantStudioDeleteSession(s) {
      const st = assistantV2State
      if (!s || !S.data.project || !st.workspace || st.busy) return
      const n = Array.isArray(s.messages) ? s.messages.length : 0
      const ok = await confirmDialog({
        title: '删除这段对话？',
        message: `「${s.title || '新对话'}」及其 ${n} 条消息、相关成果会被删除，不能恢复。`,
        confirmText: '删除', cancelText: '保留', danger: true,
      })
      if (!ok) return
      const pid = S.data.project.id
      try {
        const r = await deleteAssistantSessionRequest(pid, s.id, { baseRevision: st.workspace.revision })
        if (!assistantV2SameProject(pid) || !r || !r.workspace) return
        st.workspace = r.workspace
        st.lastReceipt = null
        assistantV2EnsureObject()
        render()
        toast('已删除对话')
      } catch (e) { toast('删除失败：' + ((e && e.message) || e), 'err') }
    }

    function assistantStudioDateLabel(iso) {
      const ms = Date.parse(String(iso || ''))
      if (!Number.isFinite(ms)) return ''
      const d = new Date(ms)
      const now = new Date()
      const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
      const hh = String(d.getHours()).padStart(2, '0')
      const mm = String(d.getMinutes()).padStart(2, '0')
      if (sameDay) return `今天 ${hh}:${mm}`
      return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }

    /** 左侧对话列表的一行：标题 + 条数 / 时间 + 「…」菜单（重命名 / 删除）。 */
    function assistantStudioSessionRow(s, active) {
      const count = Array.isArray(s.messages) ? s.messages.length : 0
      const meta = `${count} 条${s.pinned ? ' · 星标' : ''}${assistantStudioDateLabel(s.updatedAt) ? ' · ' + assistantStudioDateLabel(s.updatedAt) : ''}`
      const moreBtn = h('button', {
        class: 'wd-iconbtn wd-aw-st-sess-more', type: 'button', title: '重命名 / 删除这段对话', 'aria-label': '对话操作', 'aria-haspopup': 'menu',
        dataset: { awSessMore: s.id },
        onClick: e => {
          if (e && e.stopPropagation) e.stopPropagation()
          openMenu(e.currentTarget, [
            { label: '重命名…', icon: 'note', onClick: () => assistantStudioRenameSession(s) },
            { label: '删除这段对话…', icon: 'trash', onClick: () => assistantStudioDeleteSession(s) },
          ])
        },
      }, ic('more', 14))
      return h('div', { class: 'wd-aw-st-sess' + (active ? ' is-on' : ''), dataset: { awSessRow: s.id } },
        h('button', {
          class: 'wd-aw-st-sess-main', type: 'button', dataset: { awSess: s.id },
          'aria-current': active ? 'true' : 'false', title: String(s.title || '新对话'),
          onClick: () => assistantStudioPickSession(s.id),
        },
          h('span', { class: 'wd-aw-st-sess-title' }, String(s.title || '新对话')),
          h('span', { class: 'wd-aw-st-sess-meta' }, meta),
        ),
        moreBtn,
      )
    }

    function assistantStudioLeft(ws, activeId) {
      const st = assistantV2State
      const sorted = [...((ws && ws.sessions) || [])].sort((a, b) => String(b && b.updatedAt || '').localeCompare(String(a && a.updatedAt || '')) || String(b && b.id || '').localeCompare(String(a && a.id || '')))
      const qIn = h('input', { class: 'wd-input wd-aw-st-search', type: 'search', placeholder: '搜索对话标题…', 'aria-label': '搜索对话标题', dataset: { awSessSearch: '1' } })
      const listBox = h('div', { class: 'wd-aw-st-sesslist', dataset: { awSessList: '1' }, 'data-scroll-key': 'aw-st-sess' })
      const paint = () => {
        const q = String(qIn.value || '').trim().toLowerCase()
        const rows = sorted.filter(s => !q || String(s && s.title || '新对话').toLowerCase().includes(q))
        listBox.replaceChildren(...(rows.length
          ? rows.map(s => assistantStudioSessionRow(s, s.id === activeId))
          : [h('div', { class: 'wd-aw-led-hint' }, q ? '没有匹配的对话' : '还没有对话；点上方「新对话」开始。')]))
      }
      qIn.addEventListener('input', paint)
      paint()
      return h('aside', { class: 'wd-aw-st-left', dataset: { awCol: 'left' }, 'aria-label': '对话列表' },
        h('div', { class: 'wd-aw-st-lefthead' },
          h('span', { class: 'wd-aw-st-lefttitle' }, '对话', h('span', { class: 'wd-aw-st-count' }, String(sorted.length))),
          h('button', {
            class: 'wd-aw-mini-btn wd-aw-st-new', type: 'button', dataset: { awNew: '1' }, disabled: !ws || !!st.busy || st.loading,
            title: '新建对话（会把当前写作位置放进范围）', onClick: () => assistantStudioNewSession(),
          }, ic('plus', 12), '新对话'),
        ),
        qIn, listBox,
      )
    }

    /** 全屏工作台自己的顶条：← 返回写作 ｜《项目名》· 写作助手 ｜ 模型 / 保存状态 ｜ 左右栏开关（窄窗显示三段切换）。 */
    function renderAssistantStudioTopbar() {
      const st = S.ui.awStudio
      const proj = S.data.project || {}
      const modelLabel = (S.ui.model && (S.ui.model.model || S.ui.model.provider)) || '未选择模型'
      const narrow = narrowStudioCols()
      const seg = narrow
        ? h('div', { class: 'wd-aw-st-narrowseg', role: 'tablist', 'aria-label': '窄窗栏位切换' }, ...[['left', '对话'], ['center', '当前'], ['right', '范围']].map(([val, label]) => h('button', {
            class: 'wd-aw-st-narrowbtn' + (st.narrow === val ? ' is-on' : ''), type: 'button', role: 'tab', 'aria-selected': st.narrow === val ? 'true' : 'false',
            dataset: { awNarrowSeg: val },
            onClick: () => { st.narrow = val; render() },
          }, label)))
        : null
      const colBtn = (key, icon, label, on) => h('button', {
        class: 'wd-iconbtn wd-aw-st-colbtn' + (on ? ' is-on' : ''), type: 'button', title: (on ? '收起' : '展开') + label, 'aria-label': (on ? '收起' : '展开') + label,
        'aria-pressed': on ? 'true' : 'false', dataset: { awColBtn: key },
        onClick: () => {
          if (key === 'left') st.left = !st.left
          else st.right = !st.right
          render()
        },
      }, ic(icon, 14))
      return h('header', {
        class: 'wd-aw-st-top',
        onKeyDown: e => {
          if (e && e.key === 'Escape' && !e.isComposing && !e.defaultPrevented && (!modalStack || !modalStack.length)) {
            e.preventDefault()
            if (assistantCardStudioStack().length) { assistantCardBack(); return }
            assistantStudioClose()
          }
        },
      },
        h('div', { class: 'wd-aw-st-top-l' },
          h('button', { class: 'wd-aw-st-back', type: 'button', title: '返回写作（Esc）', dataset: { awStudioBack: '1' }, onClick: () => assistantStudioClose() },
            ic('left', 14), h('span', null, '返回写作')),
          h('span', { class: 'wd-aw-st-proj', title: String(proj.title || proj.name || '未命名项目') }, `《${proj.title || proj.name || '未命名项目'}》`),
          h('span', { class: 'wd-aw-st-crumb' }, ic('spark', 13), '写作助手'),
        ),
        h('div', { class: 'wd-aw-st-top-m' }, seg),
        h('div', { class: 'wd-aw-st-top-r' },
          h('span', { class: 'wd-aw-st-model', title: '当前使用的模型（在设置 → AI 里切换）' }, modelLabel),
          (() => { try { return typeof renderSaveDot === 'function' ? renderSaveDot({ compact: true }) : null } catch { return null } })(),
          narrow ? null : colBtn('left', 'left', '对话列表', st.left !== false),
          narrow ? null : colBtn('right', 'right', '范围账本', st.right !== false),
        ),
      )
    }

    /** 全屏工作台主体：三栏（左对话列表 / 中对话 / 右范围账本）。顶条由外层 .wd-app 单独渲染，这里不再重复渲染。 */
    function renderAssistantStudio() {
      const st = assistantV2State
      const ws = st.workspace
      const session = assistantV2ActiveSession()
      const object = assistantV2CurrentObject()
      const ui = S.ui.awStudio
      const narrow = narrowStudioCols()
      const leftOn = ui.left !== false
      const rightOn = ui.right !== false
      const col = narrow ? (['left', 'center', 'right'].includes(ui.narrow) ? ui.narrow : 'center') : 'center'
      const wrap = h('div', {
        class: 'wd-aw-st' + (narrow ? ' is-narrow' : '') + (leftOn ? '' : ' is-left-off') + (rightOn ? '' : ' is-right-off') + (narrow ? ' is-col-' + col : ''),
        dataset: { assistantStudio: '1', narrow: narrow ? '1' : '0', col },
        onKeyDown: e => {
          if (e && e.key === 'Escape' && !e.isComposing && !e.defaultPrevented && (!modalStack || !modalStack.length)) {
            e.preventDefault()
            // Esc 分层：先退卡片 / 菜单，再退工作台
            if (assistantCardStudioStack().length) { assistantCardBack(); return }
            assistantStudioClose()
          }
        },
      },
        h('div', { class: 'wd-aw-st-body' },
          (!narrow && leftOn) || (narrow && col === 'left') ? assistantStudioLeft(ws, ws && ws.activeSessionId) : null,
          assistantStudioCenter(session, ws, object),
          (!narrow && rightOn) || (narrow && col === 'right')
            ? (assistantCardStudioStack().length ? assistantStudioCardColumn() : assistantStudioLedger(session))
            : null,
        ),
      )
      assistantV2WireListScroll()
      return wrap
    }