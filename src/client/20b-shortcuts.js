    /* ───────────────────────── keyboard shortcuts ───────────────────────── */


    /** #8 快捷键自定义：用户覆盖（只保留合法动作与合法 combo；空对象 = 全部默认）。 */
    function shortcutOverridesMap() {
      try { return sanitizeShortcutOverrides(appPref('shortcutOverrides', {})) } catch { return {} }
    }
    function shortcutMoved(actionId) {
      const over = shortcutOverridesMap()
      const def = shortcutActionDef(actionId)
      const v = over[actionId] ? normalizeShortcutCombo(over[actionId]) : ''
      return !!(v && def && v !== def.def)
    }
    async function runShortcutAction(actionId) {
      if (actionId === 'save') { await manualSaveNow(); return }
      if (actionId === 'version') { await createManualVersion(); return }
      if (actionId === 'exportMd') { exportProject('md'); return }
      if (actionId === 'quickJump') { openQuickJump(''); return }
      if (actionId === 'bookSearch') { openBookSearch({ replace: true }); return }
      if (actionId === 'bold') { applyBoldShortcutToActiveEditor(); return }
      if (actionId === 'focus') { togglePane('focus'); return }
      if (actionId === 'aiDrawer') {
        if (!S.data.project) return
        toggleAssistantV2OrDrawer()
        return
      }
      if (actionId === 'shortcutsHelp') { openShortcutsModal(); return }
      if (/^seg[1-4]$/.test(actionId)) { const i = Number(actionId.slice(3)) - 1; if (WORKFLOW_SEGS[i]) setSeg(WORKFLOW_SEGS[i].key); return }
    }

    function shortcutInScope(e) {
      if (!rootEl || disposed) return false
      const t = e.target
      if (t && t !== document && t !== window && rootEl.contains(t)) return true
      const ae = document.activeElement
      if (ae && rootEl.contains(ae)) return true
      if (ae && ae !== document.body && ae !== document.documentElement) return false
      return rootEl.getClientRects().length > 0
    }

    async function handleShortcut(e) {
      if (!S.transient.ready || S.ui.view !== 'project' || !S.data.project) return
      if (modalStack.length) return
      if (e.defaultPrevented) return
      if (!shortcutInScope(e)) return
      // 助手全屏工作台 Esc 分层退出：焦点在弹窗关闭 / 点击正文空白后落到 body 时，事件不经过工作区容器，
      // 由全局快捷键兜底；素材选择器自己优先处理，其余先退卡片栈、再退出工作区。
      if (e.key === 'Escape' && !e.isComposing && typeof assistantV2Enabled === 'function' && assistantV2Enabled() && S.ui.assistantFull) {
        if (document.querySelector && document.querySelector('.wd-aw-picker')) return
        if (typeof assistantStudioTopbarEscape === 'function') assistantStudioTopbarEscape(e)
        return
      }
      // 助手侧栏 Esc 分层退出：先收起会话下拉浮层（焦点还回标题按钮），再关掉右栏内按需打开的对话历史 / 来源页（回到对话），再退回卡片栈上一层，最后收起侧栏
      if (e.key === 'Escape' && !e.isComposing && typeof assistantV2Enabled === 'function' && assistantV2Enabled() && assistantV2State.open && !S.ui.assistantFull) {
        e.preventDefault()
        if (typeof assistantDockSessionPopClose === 'function' && assistantDockSessionPopClose({ refocus: true })) return
        if (typeof assistantDockSidePage === 'function' && assistantDockSidePage() && typeof assistantDockSidePageOpen === 'function') { assistantDockSidePageOpen(''); return }
        if (Array.isArray(assistantV2State.cardStack) && assistantV2State.cardStack.length && typeof assistantCardClose === 'function') { assistantCardClose(); return }
        if (typeof assistantDockCloseUser === 'function') assistantDockCloseUser()
        else closeAssistantV2()
        return
      }
      const mod = e.metaKey || e.ctrlKey
      const key = String(e.key || '').toLowerCase()

      // #8 自定义快捷键优先：改绑后的组合命中即执行；原默认键被改绑时不再触发（避免一键两用）
      const comboNow = eventShortcutCombo(e)
      if (comboNow) {
        const over = shortcutOverridesMap()
        const hit = Object.keys(over).find(id => over[id] === comboNow && shortcutActionDef(id))
        if (hit) { e.preventDefault(); runShortcutAction(hit); return }
      }
      if (mod && !e.altKey && key === 's') {
        if (e.shiftKey ? shortcutMoved('version') : shortcutMoved('save')) { e.preventDefault(); return }
        e.preventDefault()
        if (e.shiftKey) { await createManualVersion(); return }
        await manualSaveNow()
        return
      }
      if (mod && !e.altKey && !e.shiftKey && key === 'e') {
        e.preventDefault()
        if (shortcutMoved('exportMd')) return
        exportProject('md')
        return
      }
      // 栏的展开 / 收起：⌥⌘[（大纲栏）· ⌥⌘]（材料栏）。不再占用 ⌘B——正文里 ⌘B 是加粗。
      // 保留 ⇧⌘B 作为「大纲栏」的兼容别名（⇧⌘B 在编辑器里没有绑定）。
      const bracket = e.code === 'BracketLeft' ? 'left' : e.code === 'BracketRight' ? 'right' : ''
      if (mod && e.altKey && !e.shiftKey && bracket) {
        e.preventDefault()
        togglePane(bracket)
        return
      }
      if (mod && e.shiftKey && !e.altKey && key === 'b') {
        e.preventDefault()
        togglePane('left')
        return
      }
      // ⌘1–⌘4 四段流程；⌘ 被宿主占用（切换会话）时用 ⌥1–⌥4 兜底。
      const digit = [1, 2, 3, 4].find(d => e.code === 'Digit' + d || key === String(d)) || 0
      if (digit && ((mod && !e.altKey && !e.shiftKey) || (e.altKey && !mod && !e.shiftKey))) {
        e.preventDefault()
        if (shortcutMoved('seg' + digit)) return
        setSeg(WORKFLOW_SEGS[digit - 1].key)
        return
      }
      // ⌘K 快速跳转（命令面板）；DSH 宿主把 ⌘K 占给了「搜索会话」，所以同时绑 ⌥⌘K 作主键。
      // 插入文献引用改用 ⇧⌘K（或正文里打 [[）。
      // macOS 上按住 Option 时 e.key 会变成组合字符（⌥K → "˚"），所以带 ⌥ 的组合统一认物理键 e.code === 'KeyK'
      const isK = key === 'k' || e.code === 'KeyK'
      if (mod && e.shiftKey && !e.altKey && isK) {
        e.preventDefault()
        openCitePickerAtCaret()
        return
      }
      if (mod && !e.shiftKey && isK) {
        e.preventDefault()
        if (shortcutMoved('quickJump')) return
        openQuickJump('')
        return
      }
      // ⌃⌥B 正文 / 规划加粗：⌘B 被 DSH 宿主（打开/收起侧栏）截走；⌥⌘B 在宿主内也会被 Chromium 抢先，所以用 ⌃⌥B（条件同样接受 ⌥⌘B 兼容旧习惯）
      if (mod && e.altKey && !e.shiftKey && (e.code === 'KeyB' || key === 'b')) {
        e.preventDefault()
        if (shortcutMoved('bold')) return
        applyBoldShortcutToActiveEditor()
        return
      }
      // ⌃⌥F 全书搜索与替换：独立于章节正文内的 ⌘F。⌥⌘F 在宿主内被 Chromium 抢走，主键改用 ⌃⌥F（同时兼容 ⌥⌘F）
      if (mod && e.altKey && !e.shiftKey && (e.code === 'KeyF' || key === 'f')) {
        e.preventDefault()
        if (shortcutMoved('bookSearch')) return
        openBookSearch({ replace: true })
        return
      }
      if (mod && !e.altKey && !e.shiftKey && (e.code === 'Backslash' || e.key === '\\')) {
        e.preventDefault()
        if (shortcutMoved('focus')) return
        togglePane('focus')
        return
      }
      // ⌥⌘A 开关全局 AI 助手（默认组合见 shortcut-utils：Mod+Alt+KeyA）。必须带 Alt：不然会吃掉正文 / 输入框里的 ⌘A 全选
      if (mod && e.altKey && !e.shiftKey && (e.code === 'KeyA' || String(e.key).toLowerCase() === 'a')) {
        e.preventDefault()
        if (shortcutMoved('aiDrawer')) return
        if (S.data.project) {
          toggleAssistantV2OrDrawer()
        }
        return
      }
      if (mod && !e.shiftKey && (e.code === 'Slash' || e.key === '/')) {
        e.preventDefault()
        if (shortcutMoved('shortcutsHelp')) return
        openShortcutsModal()
        return
      }
      if (e.altKey && !mod && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        // 焦点在纸面（②③④）：按「纸张单位」切上一节 / 下一节——含子节的章与其后代合为一张纸面，整块算一节
        selectAdjacentChapterUnit(e.key === 'ArrowUp' ? -1 : 1)
        return
      }
    }

    /** 把加粗命令发给当前正在编辑的富文本编辑器（正文 / 规划稿 / 全稿 / 笔记），没有激活编辑器时提示。 */
    function applyBoldShortcutToActiveEditor() {
      let handle = null
      try {
        const ae = document.activeElement
        for (const h of Array.from(S.transient.richEditorHandles || [])) {
          const dom = h && h.view && h.view.dom
          if (dom && (h.view.hasFocus && h.view.hasFocus() || dom.contains(ae))) { handle = h; break }
        }
        if (!handle && typeof activeRichBodyEntry === 'function') {
          const entry = activeRichBodyEntry()
          if (entry && entry.handle) handle = entry.handle
        }
        if (!handle && typeof boardPlanActiveEntry === 'function') {
          const pe = boardPlanActiveEntry(S.ui.mode === 'library' && S.ui.noteView === 'material' ? 'material' : 'board')
          if (pe && pe.handle) handle = pe.handle
        }
      } catch { /* ignore */ }
      if (!handle) { toast(tr('shortcuts.placeCursorBodyPlanText'), 'warn'); return }
      if (!execRichEditorCommand(handle, 'bold')) { toast(tr('shortcuts.cannotBoldAtCurrentCursor'), 'warn'); return }
      try { handle.focus() } catch { /* ignore */ }
      try { scheduleSave() } catch { /* ignore */ }
      try { paintUnifiedBodyRichToolbar() } catch { /* ignore */ }
    }

    function onCaptionSaveRequest() {
      if (!S.transient.ready || !S.data.project) return
      try { manualSaveNow() } catch { /* ignore */ }
    }

    function bindShortcuts() {
      if (S.transient.shortcutsBound) return
      // 捕获阶段监听：抢在 ProseMirror / 其他浮层的冒泡监听前处理应用级快捷键（⌃⌥F 全书搜索、⌃⌥B 加粗等）
      document.addEventListener('keydown', handleShortcut, true)
      document.addEventListener('wd-save-request', onCaptionSaveRequest)
      S.transient.shortcutsBound = true
    }

    function unbindShortcuts() {
      if (!S.transient.shortcutsBound) return
      document.removeEventListener('keydown', handleShortcut, true)
      document.removeEventListener('wd-save-request', onCaptionSaveRequest)
      S.transient.shortcutsBound = false
    }

    /** 快捷键速查「本应用可用」栏（3.3：主键为在 DSH 宿主里实际可用的组合）。 */
    const SHORTCUT_HELP = [
      ['⌘S', 'shortcuts.skSave'],
      ['⇧⌘S', 'shortcuts.skCommit'],
      ['⌘E', 'shortcuts.skExportMd'],
      ['⌥1 – ⌥4', 'shortcuts.skFourViews'],
      ['⇧⌘K', 'shortcuts.skInsertCite'],
      ['⌥⌘A', 'shortcuts.skToggleAi'],
      ['⌥⌘[ / ⌥⌘]', 'shortcuts.skTogglePanes'],
      ['⌃⌥B', 'shortcuts.skBold'],
      ['⌘F', 'shortcuts.skFindInChapter'],
      ['⌃⌥F', 'shortcuts.skBookSearch'],
      ['⌘\\', 'shortcuts.skFocusMode'],
      ['Esc', 'shortcuts.skEsc'],
      ['⌥↑ / ⌥↓', 'shortcuts.skPrevNextSec'],
      ['⌥⌘K', 'shortcuts.skQuickJump'],
      ['⌥⌘/', 'shortcuts.skShortcutTable'],
      ['shortcuts.kbdOutlineEnter', 'shortcuts.skOutlineEnter'],
      ['shortcuts.kbdOutlineF2', 'shortcuts.skOutlineRename'],
      ['shortcuts.kbdOutlineMove', 'shortcuts.skOutlineMove'],
      ['shortcuts.kbdOutlineUpDown', 'shortcuts.skOutlineSwitch'],
      ['shortcuts.kbdOutlineDel', 'shortcuts.skOutlineFoldDel'],
      ['shortcuts.kbdBodyCite', 'shortcuts.skBodyCite'],
      ['shortcuts.kbdQuickRead', 'shortcuts.skQuickRead'],
    ]

    const SHORTCUT_HOST_TAKEN = [
      ['⌘B', 'shortcuts.tkBold'],
      ['⌘K', 'shortcuts.tkSearch'],
      ['⌘/', 'shortcuts.tkShortcuts'],
      ['⌘1 – ⌘4', 'shortcuts.tkSwitchSession'],
      [tr('shortcuts.pREtc'), 'shortcuts.tkGeneric'],
    ]

    function openShortcutsModal() {
      const kbdText = k => k.startsWith('shortcuts.') ? tr(k) : k
      showModal({
        title: tr('shortcuts.title'),
        width: 460,
        content: h('div', { class: 'wd-shortcut-list' },
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, tr('shortcuts.scopeHint')),
          h('div', { class: 'wd-shortcut-help-col-t', dataset: { shortcutCol: 'app' } }, tr('shortcuts.usableInApp')),
          ...SHORTCUT_HELP.map(([k, labelKey]) => h('div', { class: 'wd-shortcut-help-row' }, h('kbd', null, kbdText(k)), h('span', null, tr(labelKey)))),
          h('div', { class: 'wd-shortcut-help-col-t is-taken', dataset: { shortcutCol: 'host' } }, tr('shortcuts.hostTakenCol')),
          ...SHORTCUT_HOST_TAKEN.map(([k, labelKey]) => h('div', { class: 'wd-shortcut-help-row is-taken' }, h('kbd', null, kbdText(k)), h('span', null, tr(labelKey)))),
        ),
        footer: [h('button', { class: 'wd-btn wd-btn-primary', onClick: () => closeModal() }, tr('shortcuts.gotIt'))],
      })
    }

