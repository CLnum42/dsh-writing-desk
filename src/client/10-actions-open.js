    /* ───────────────────────── actions: open externally ───────────────────────── */

    async function openExternal(kind, id, opts = {}) {
      if (!S.data.project) return
      try {
        const payload = { kind, id }
        if (kind === 'annotation' && opts && opts.annotationId) payload.annotationId = String(opts.annotationId)
        if (kind === 'note' && opts && opts.defaultApp) payload.app = 'default'
        const r = await api(`/projects/${S.data.project.id}/open`, { method: 'POST', body: payload })
        if (r && r.note) {
          replaceNoteSummary(r.note.id, r.note)
          closeModal(true)
          render()
          toast(tr('common.loadedChangesFromDefaultApp'))
        } else if (r && r.mode === 'zotero') toast(r.notice || tr('common.openedZotero'), r.notice ? 'warn' : undefined)
        else if (r && r.mode === 'default-app') toast(tr('common.openedDefaultApp'))
      } catch (e) { toast(tr('common.failedOpen', { message: (e.message) }), 'err') }
    }

    /**
     * 统一的「在 Zotero 中打开」入口（P8）：小书图标 + 标签 + ↗ 细边胶囊（.wd-zlink）。
     * 全站凡是能跳 Zotero 的地方（笔记来源胶囊 / 批注文献 / 资料详情 / 清单行尾）都用这一种外观，
     * 看到「书 + 文字 + ↗」就知道点了会在 Zotero 里打开对应原文；图标按钮形式（iconOnly）只留书 + ↗。
     */
    function zoteroOpenBtn({ kind, id, annotationId, label, title, className, icon, disabled, ariaLabel }) {
      const cls = 'wd-zlink' + (className ? ' ' + className : '')
      const aria = ariaLabel || (tr('common.openZotero') + (label ? (isEnglish() ? ': ' : '：') + tr(String(label)) : ''))
      const btn = h('button', {
        type: 'button',
        class: cls,
        disabled: !!disabled,
        title: title || tr('lib.ref.openZotero'),
        'aria-label': aria,
        onClick: e => {
          if (e && e.stopPropagation) e.stopPropagation()
          if (disabled) return
          openExternal(kind, id, annotationId ? { annotationId } : {})
        },
      }, ic(icon || 'book', 12))
      if (label) btn.appendChild(h('span', { class: 'wd-zlink-t' }, String(label)))
      btn.appendChild(ic('external', 10))
      return btn
    }
    /** 笔记卡片行尾的「用默认应用打开」小钮：写成本地 Markdown 后交给系统默认应用，供长笔记大视窗阅读 / 编辑。 */
    function noteOpenDefaultBtn(n, className) {
      const archived = projectIsArchived()
      return h('button', {
        type: 'button', disabled: archived,
        class: 'wd-iconbtn wd-note-open' + (className ? ' ' + className : ''),
        title: archived ? tr('lib.detail.projectIsArchivedReadOnly2') : tr('common.openDefaultAppReadEdit'),
        'aria-label': tr('common.openNoteDefaultApp'),
        dataset: { noteOpenDefault: '1' },
        onClick: e => {
          if (e && e.stopPropagation) e.stopPropagation()
          if (archived) return
          openExternal('note', n && n.id, { defaultApp: true })
        },
      }, ic('external', 13))
    }

    /** 仅图标版（清单行 / 组头用）：同一个「书 + ↗」母题，收进 22px 小方钮。 */
    function zoteroOpenIconBtn({ kind, id, title, className }) {
      const tip = title || tr('lib.ref.openZotero')
      return h('button', {
        type: 'button',
        class: 'wd-zlink-icon' + (className ? ' ' + className : ''),
        title: tip,
        'aria-label': tip,
        onClick: e => {
          if (e && e.stopPropagation) e.stopPropagation()
          openExternal(kind, id)
        },
      }, ic('book', 12), ic('external', 10))
    }