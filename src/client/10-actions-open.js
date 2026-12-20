    /* ───────────────────────── actions: open externally ───────────────────────── */

    async function openExternal(kind, id) {
      if (!S.data.project) return
      try {
        const r = await api(`/projects/${S.data.project.id}/open`, { method: 'POST', body: { kind, id } })
        if (r && r.note) {
          const idx = S.data.notes.findIndex(n => n.id === r.note.id)
          if (idx >= 0) S.data.notes[idx] = r.note
          closeModal(true)
          render()
          toast('已读取默认应用中的修改并同步到笔记，随后用默认应用打开')
        } else if (r && r.mode === 'zotero') toast(r.notice || '已在 Zotero 中打开', r.notice ? 'warn' : undefined)
        else if (r && r.mode === 'default-app') toast('已用默认应用打开')
      } catch (e) { toast('打开失败：' + e.message, 'err') }
    }

    /**
     * 统一的「在 Zotero 中打开」入口（P8）：小书图标 + 标签 + ↗ 细边胶囊（.wd-zlink）。
     * 全站凡是能跳 Zotero 的地方（笔记来源胶囊 / 批注文献 / 资料详情 / 清单行尾）都用这一种外观，
     * 看到「书 + 文字 + ↗」就知道点了会在 Zotero 里打开对应原文；图标按钮形式（iconOnly）只留书 + ↗。
     */
    function zoteroOpenBtn({ kind, id, label, title, className, icon }) {
      const cls = 'wd-zlink' + (className ? ' ' + className : '')
      const aria = '在 Zotero 中打开' + (label ? '：' + String(label) : '')
      const btn = h('button', {
        type: 'button',
        class: cls,
        title: title || '在 Zotero 中打开',
        'aria-label': aria,
        onClick: e => {
          if (e && e.stopPropagation) e.stopPropagation()
          openExternal(kind, id)
        },
      }, ic(icon || 'book', 12))
      if (label) btn.appendChild(h('span', { class: 'wd-zlink-t' }, String(label)))
      btn.appendChild(ic('external', 10))
      return btn
    }
    /** 仅图标版（清单行 / 组头用）：同一个「书 + ↗」母题，收进 22px 小方钮。 */
    function zoteroOpenIconBtn({ kind, id, title, className }) {
      const tip = title || '在 Zotero 中打开'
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