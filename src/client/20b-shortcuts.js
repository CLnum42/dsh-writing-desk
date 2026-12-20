    /* ───────────────────────── keyboard shortcuts ───────────────────────── */

    let shortcutsBound = false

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

      if (mod && !e.altKey && key === 's') {
        e.preventDefault()
        if (e.shiftKey) { await createManualVersion(); return }
        await manualSaveNow()
        return
      }
      if (mod && !e.altKey && !e.shiftKey && key === 'e') {
        e.preventDefault()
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
        setSeg(WORKFLOW_SEGS[digit - 1].key)
        return
      }
      // ⌘K 在 DSH 宿主里被「搜索会话」占用，文献选择改用 ⇧⌘K；⌘K 仍保留给不拦截它的宿主。
      if (mod && !e.altKey && key === 'k') {
        e.preventDefault()
        openCitePickerAtCaret()
        return
      }
      if (mod && !e.altKey && !e.shiftKey && (e.code === 'Backslash' || e.key === '\\')) {
        e.preventDefault()
        togglePane('focus')
        return
      }
      if (e.altKey && !mod && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        selectAdjacentChapter(e.key === 'ArrowUp' ? -1 : 1)
      }
    }

    function onCaptionSaveRequest() {
      if (!S.transient.ready || !S.data.project) return
      try { if (typeof manualSaveNow === 'function') manualSaveNow() } catch { /* ignore */ }
    }

    function bindShortcuts() {
      if (shortcutsBound) return
      document.addEventListener('keydown', handleShortcut)
      document.addEventListener('wd-save-request', onCaptionSaveRequest)
      shortcutsBound = true
    }

    function unbindShortcuts() {
      if (!shortcutsBound) return
      document.removeEventListener('keydown', handleShortcut)
      document.removeEventListener('wd-save-request', onCaptionSaveRequest)
      shortcutsBound = false
    }

    /** 快捷键一览（帮助弹窗用）。 */
    const SHORTCUT_HELP = [
      ['⌘S', '立即保存（自动保存仍兜底）'],
      ['⇧⌘S', '版本提交（保存历史快照）'],
      ['⌘E', '导出 Markdown'],
      ['⌘1 – ⌘4', '① 素材 / ② 大纲 / ③ 章节 / ④ 全文'],
      ['⌥1 – ⌥4', '同上（⌘ 数字被宿主占用时的备用键）'],
      ['⇧⌘K', '在光标处插入文献引用'],
      ['⌥⌘[ / ⌥⌘]', '收起 / 展开大纲栏、材料栏（⇧⌘B 同：大纲栏）'],
      ['⌘B', '正文加粗（仅在正文编辑器内；不再用于折叠栏）'],
      ['⌘F', '章节正文内查找 / 替换'],
      ['⌘\\', '专注模式'],
      ['⌥↑ / ⌥↓', '上一章 / 下一章'],
      ['大纲行 Enter', '大纲页：去 ③ 章节；章节页：进入编辑（⇧Enter 新建同级）'],
      ['大纲行 双击标题 / F2', '就地重命名章节（Enter 保存 · Esc 取消）'],
      ['大纲行 ⌥↑ / ⌥↓', '章节上移 / 下移'],
      ['大纲行 ↑ / ↓', '切换章节'],
      ['大纲行 Space / ⌘⌫', '折叠 / 删除章节'],
      ['全文 [[', '搜索并插入文献引用'],
      ['速读抽屉', 'Esc 关闭；↑ ↓ ← → 翻上一条 / 下一条'],
    ]

    function openShortcutsModal() {
      showModal({
        title: '快捷键',
        width: 460,
        content: h('div', { class: 'wd-shortcut-list' },
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, '快捷键只在焦点位于写作台内、且没有打开弹窗时生效。⌘K 被宿主「搜索会话」占用，插入文献请用 ⇧⌘K；⌘1–⌘4 被宿主占用时改用 ⌥1–⌥4 或顶栏四段导航。⌘B 在正文里是加粗，栏折叠改用 ⌥⌘[ / ⌥⌘]。⇧⌘P / ⇧⌘R 等被宿主拦截时，改用界面上对应的按钮。'),
          SHORTCUT_HELP.map(([k, label]) => h('div', { class: 'wd-shortcut-row' }, h('kbd', null, k), h('span', null, label)))),
        footer: [h('button', { class: 'wd-btn wd-btn-primary', onClick: () => closeModal() }, '知道了')],
      })
    }
