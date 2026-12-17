    /* ───────────────────────── actions: trash / recycle bin ───────────────────────── */

    async function openTrashModal() {
      try { await flushSave() } catch { /* ignore */ }
      let data
      try {
        data = await api('/trash')
      } catch (e) {
        toast(e.message || '读取回收站失败', 'err')
        return
      }
      showTrashModal(data)
    }

    function showTrashModal(data) {
      const body = h('div', { class: 'wd-trash' })

      async function reload() {
        try {
          const next = await api('/trash')
          paint(next)
        } catch (e) {
          toast(e.message || '读取回收站失败', 'err')
        }
      }

      async function restoreItem(type, item, btn) {
        if (btn) btn.disabled = true
        try {
          await api('/trash/restore', {
            method: 'POST',
            body: { type, backupId: item.backupId, projectId: item.projectId },
          })
          const label = type === 'project' ? `项目「${item.name}」` : type === 'note' ? `笔记「${item.title}」` : `资料「${item.name}」`
          toast(`已恢复${label}`)
          if (type !== 'project' && S.project && item.projectId === S.project.id) {
            if (type === 'note') {
              const r = await api(`/projects/${item.projectId}/notes`)
              S.notes = r.notes || []
            } else if (type === 'file') {
              const r = await api(`/projects/${item.projectId}/files`)
              S.files = r.files || []
            }
            render()
          }
          await loadProjects()
          await reload()
        } catch (e) {
          toast(e.message || '恢复失败', 'err')
          if (btn) btn.disabled = false
        }
      }

      function itemRow(type, item, iconName) {
        const title = type === 'project' ? item.name : type === 'note' ? item.title : item.name
        const metaParts = []
        if (type === 'project') {
          metaParts.push(`${item.noteCount || 0} 笔记`, `${item.fileCount || 0} 资料`, `${item.refCount || 0} 文献`)
        } else {
          metaParts.push(item.projectName || '')
          if (type === 'file' && item.size) metaParts.push(fmtSize(item.size))
        }
        metaParts.push('删除于 ' + (fmtTime(item.deletedAt) || '未知时间'))
        const detail = type === 'note' ? (item.preview || '') : type === 'file' ? (item.relPath || '') : ''
        return h('div', { class: 'wd-trash-item' },
          h('div', { class: 'wd-trash-item-main' },
            h('div', { class: 't' }, ic(iconName, 13), h('span', null, title || '未命名')),
            h('div', { class: 's' }, metaParts.filter(Boolean).join(' · ')),
            detail ? h('div', { class: 'x' }, detail) : null,
          ),
          h('button', {
            class: 'wd-btn wd-btn-sm wd-btn-primary',
            onClick: e => { e.stopPropagation(); restoreItem(type, item, e.currentTarget) },
          }, '恢复'),
        )
      }

      function group(title, count, children) {
        return h('div', { class: 'wd-trash-group' },
          h('div', { class: 'wd-trash-group-title' }, title, h('span', { class: 'wd-badge' }, String(count || 0))),
          children.length ? h('div', null, children) : h('div', { class: 'wd-faint', style: { padding: '6px 2px 10px', fontSize: '12px' } }, '暂无'),
        )
      }

      function paint(d) {
        const projects = d.projects || []
        const notes = d.notes || []
        const files = d.files || []
        body.innerHTML = ''
        const total = projects.length + notes.length + files.length
        if (!total) {
          body.appendChild(h('div', { class: 'wd-empty' }, '回收站是空的。\n删除的项目、笔记和资料会先保存在这里，可随时恢复。'))
          return
        }
        body.appendChild(h('div', { class: 'wd-form-hint', style: { marginBottom: '10px' } }, '删除的项目、笔记和资料会先进入回收站；点击「恢复」可还原。恢复项目时，其笔记、资料与大纲会一并恢复。'))
        body.appendChild(group('项目', projects.length, projects.map(x => itemRow('project', x, 'folder'))))
        body.appendChild(group('笔记', notes.length, notes.map(x => itemRow('note', x, 'note'))))
        body.appendChild(group('资料', files.length, files.map(x => itemRow('file', x, 'file'))))
      }

      paint(data)

      showModal({
        title: '回收站',
        width: 620,
        content: body,
        footer: [
          h('button', { class: 'wd-btn wd-btn-danger', style: { marginRight: 'auto' }, onClick: async () => {
            const ok = await confirmDialog({
              title: '清空回收站',
              message: '确定永久删除回收站中的所有项目、笔记和资料吗？此操作不可撤销。',
              confirmText: '清空回收站',
              danger: true,
            })
            if (!ok) {
              try { showTrashModal(await api('/trash')) } catch { openTrashModal() }
              return
            }
            try {
              await api('/trash', { method: 'DELETE' })
              toast('回收站已清空')
              showTrashModal(await api('/trash'))
            } catch (e) { toast(e.message || '清空失败', 'err') }
          } }, ic('trash', 13), '清空回收站'),
          h('button', { class: 'wd-btn', onClick: () => reload() }, ic('refresh', 13), '刷新'),
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
        ],
      })
    }
