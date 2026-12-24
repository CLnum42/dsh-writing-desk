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
      const mod = e.metaKey || e.ctrlKey
      const key = String(e.key || '').toLowerCase()

      // 速读抽屉：Esc 关闭；焦点不在输入框里时 ↑↓←→ 翻上一条 / 下一条
      if (S.transient.peek) {
        if (e.key === 'Escape' && !mod && !e.altKey) { e.preventDefault(); closeNotePeek(); return }
        if (!mod && !e.altKey && !e.shiftKey && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
          const t = e.target
          const typing = t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes(String(t.type || '').toLowerCase()))) || (t && t.isContentEditable)
          if (!typing) {
            e.preventDefault()
            peekStep((e.key === 'ArrowUp' || e.key === 'ArrowLeft') ? -1 : 1)
            return
          }
        }
      }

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
      if (mod && !e.altKey && !e.shiftKey && (e.code === 'Backslash' || e.key === '\\')) {
        e.preventDefault()
        if (shortcutMoved('focus')) return
        togglePane('focus')
        return
      }
      // ⌥⌘/（备用 ⌘/）快捷键速查（与「更多 → 快捷键速查」同一弹窗）；DSH 宿主把 ⌘/ 用作「快捷键速查」，所以放行 alt 组合
      if (mod && !e.shiftKey && (e.code === 'KeyA' || String(e.key).toLowerCase() === 'a')) {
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

    function onCaptionSaveRequest() {
      if (!S.transient.ready || !S.data.project) return
      try { manualSaveNow() } catch { /* ignore */ }
    }

    function bindShortcuts() {
      if (S.transient.shortcutsBound) return
      document.addEventListener('keydown', handleShortcut)
      document.addEventListener('wd-save-request', onCaptionSaveRequest)
      S.transient.shortcutsBound = true
    }

    function unbindShortcuts() {
      if (!S.transient.shortcutsBound) return
      document.removeEventListener('keydown', handleShortcut)
      document.removeEventListener('wd-save-request', onCaptionSaveRequest)
      S.transient.shortcutsBound = false
    }

    /** 快捷键速查「本应用可用」栏（3.3：主键为在 DSH 宿主里实际可用的组合）。 */
    const SHORTCUT_HELP = [
      ['⌘S', '立即保存'],
      ['⇧⌘S', '版本提交（保存历史快照）'],
      ['⌘E', '导出 Markdown'],
      ['⌥1 – ⌥4', '① 素材 / ② 大纲 / ③ 章节 / ④ 全稿'],
      ['⇧⌘K', '在光标处插入文献引用（或正文里打 [[）'],
      ['⌥⌘A', '打开 / 关闭 AI 助手'],
      ['⌥⌘[ / ⌥⌘]', '收起 / 展开左栏、右栏'],
      ['⌘B', '正文加粗'],
      ['⌘F', '章节正文内查找 / 替换'],
      ['⌘\\', '进入 / 退出专注模式'],
      ['Esc', '关闭弹窗 / 菜单 / 查找条 / 退出专注'],
      ['⌥↑ / ⌥↓', '上一节 / 下一节'],
      ['⌥⌘K', '快速跳转 / 命令面板'],
      ['⌥⌘/', '快捷键速查（本表）'],
      ['大纲行 Enter', '去 ③ 章节 / 进入编辑'],
      ['大纲行 双击标题 / F2', '重命名章节'],
      ['大纲行 ⌥↑ / ⌥↓', '章节上移 / 下移'],
      ['大纲行 ↑ / ↓', '切换章节'],
      ['大纲行 Space / ⌘⌫', '折叠 / 删除章节'],
      ['全文 [[', '搜索并插入文献引用'],
      ['速读抽屉', 'Esc 关闭；↑ ↓ ← → 翻上一条 / 下一条'],
    ]

    /** 快捷键速查「被宿主占用」栏：这些组合在 DSH 宿主里会被宿主截走，写作台收不到，请用上面对应的主键。 */
    const SHORTCUT_HOST_TAKEN = [
      ['⌘K', '宿主搜索会话 → 用 ⌥⌘K'],
      ['⌘/', '宿主快捷键面板 → 用 ⌥⌘/'],
      ['⌘1 – ⌘4', '宿主切换会话 → 用 ⌥1 – ⌥4'],
      ['⇧⌘P / ⇧⌘R 等', '宿主占用 → 用界面按钮'],
    ]

    function openShortcutsModal() {
      showModal({
        title: '快捷键',
        width: 460,
        content: h('div', { class: 'wd-shortcut-list' },
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, '仅在写作台内且未打开弹窗时生效；被宿主占用的组合请改用对应主键。'),
          h('div', { class: 'wd-shortcut-help-col-t', dataset: { shortcutCol: 'app' } }, '本应用可用'),
          ...SHORTCUT_HELP.map(([k, label]) => h('div', { class: 'wd-shortcut-help-row' }, h('kbd', null, k), h('span', null, label))),
          h('div', { class: 'wd-shortcut-help-col-t is-taken', dataset: { shortcutCol: 'host' } }, '被宿主占用（请用上面对应的主键）'),
          ...SHORTCUT_HOST_TAKEN.map(([k, label]) => h('div', { class: 'wd-shortcut-help-row is-taken' }, h('kbd', null, k), h('span', null, label))),
        ),
        footer: [h('button', { class: 'wd-btn wd-btn-primary', onClick: () => closeModal() }, '知道了')],
      })
    }
