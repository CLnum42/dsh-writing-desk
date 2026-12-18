    /* ───────────────────────── keyboard shortcuts ───────────────────────── */

    let shortcutsBound = false

    /** 快捷键只在焦点位于写作台内（或没有任何其他元素持有焦点）时生效，避免抢宿主的按键。 */
    function shortcutInScope(e) {
      if (!rootEl || disposed) return false
      const t = e.target
      if (t && t !== document && t !== window && rootEl.contains(t)) return true
      const ae = document.activeElement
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
        const ok = await flushSave()
        toast(ok ? '已保存' : '保存失败', ok ? '' : 'err')
        return
      }
      if (mod && !e.altKey && !e.shiftKey && key === 'e') {
        e.preventDefault()
        exportProject('md')
        return
      }
      if (mod && !e.altKey && !e.shiftKey && key === 'j') {
        e.preventDefault()
        if (!S.ui.selectedChapterId) { toast('先在大纲选择一个章节', 'warn'); return }
        startGenerate(S.ui.selectedChapterId, { mode: 'draft', instruction: S.transient.aiInstruction || '' })
        return
      }
      // ⌘B / ⇧⌘B：展开 / 收起大纲栏、材料栏
      if (mod && !e.altKey && key === 'b') {
        e.preventDefault()
        togglePane(e.shiftKey ? 'right' : 'left')
        return
      }
      // ⌘⇧P / ⌘⇧R：润色 / 修订选中的文字（没有修改要求时，修订会就地弹出输入框）
      if (mod && !e.altKey && e.shiftKey && (key === 'p' || key === 'r')) {
        e.preventDefault()
        if (S.ui.mode !== 'write') { toast('请先切到写作模式', 'warn'); return }
        reviseSelection(key === 'p' ? 'polish' : 'revise')
        return
      }
      // ⌘1–⌘4：四段流程（① 资料库 / ② 整理 / ③ 整合 / ④ 正文，设计稿 §3）。宿主如果占用了这几个键（例如切换会话），这里收不到事件。
      const digit = [1, 2, 3, 4].find(d => e.code === 'Digit' + d || key === String(d)) || 0
      if (mod && !e.altKey && !e.shiftKey && digit) {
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

    function bindShortcuts() {
      if (shortcutsBound) return
      document.addEventListener('keydown', handleShortcut)
      shortcutsBound = true
    }

    function unbindShortcuts() {
      if (!shortcutsBound) return
      document.removeEventListener('keydown', handleShortcut)
      shortcutsBound = false
    }

    /** 快捷键一览（帮助弹窗用）。 */
    const SHORTCUT_HELP = [
      ['⌘S', '立即保存'],
      ['⇧⌘S', '保存历史版本'],
      ['⌘E', '导出 Markdown'],
      ['⌘J', '为本章生成初稿'],
      ['⌘1 – ⌘4', '① 资料库 / ② 整理 / ③ 整合 / ④ 正文'],
      ['⇧⌘K', '在光标处插入 [[ 并选择文献'],
      ['⌘B / ⇧⌘B', '展开 / 收起大纲栏、材料栏'],
      ['⌘\\', '专注模式'],
      ['⌥↑ / ⌥↓', '上一章 / 下一章'],
      ['⇧⌘P / ⇧⌘R', '润色 / 修订选中的正文'],
      ['大纲行 Enter', '进入正文（⇧Enter 新建同级）'],
      ['大纲行 ⌥↑ / ⌥↓', '章节上移 / 下移'],
      ['大纲行 ↑ / ↓', '切换章节'],
      ['大纲行 Space / ⌘⌫', '折叠 / 删除章节'],
      ['正文 [[', '搜索并插入文献引用'],
      ['段落槽标记', '点击：设为新卡 / 并入已有卡 / 解除对应'],
      ['速读抽屉', 'Esc 关闭；↑ ↓ ← → 翻上一条 / 下一条'],
    ]

    function openShortcutsModal() {
      showModal({
        title: '快捷键',
        width: 460,
        content: h('div', { class: 'wd-shortcut-list' },
          h('div', { class: 'wd-form-hint', style: { marginBottom: '8px' } }, '快捷键只在焦点位于写作台内、且没有打开弹窗时生效。⌘K 被宿主「搜索会话」占用，插入文献请用 ⇧⌘K；⌘1–⌘4 如果被宿主占用（切换会话）不会生效，可改用顶栏的四段导航按钮。⌘B / ⇧⌘B 与 ⇧⌘P / ⇧⌘R 同理：被宿主拦截时改用界面上的按钮（大纲 / 材料栏的折叠按钮、选中文字后的浮动工具条）。'),
          SHORTCUT_HELP.map(([k, label]) => h('div', { class: 'wd-shortcut-row' }, h('kbd', null, k), h('span', null, label)))),
        footer: [h('button', { class: 'wd-btn wd-btn-primary', onClick: () => closeModal() }, '知道了')],
      })
    }
