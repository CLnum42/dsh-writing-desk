/* ───────────────────────── actions: trash / recycle bin / data safety ───────────────────────── */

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

      async function refreshCurrentProjectAfterRestore(type, projectId) {
        if (!S.data.project || projectId !== S.data.project.id) return
        if (type === 'note') {
          const r = await api(`/projects/${projectId}/notes?summary=1`)
          S.data.notes = r.notes || []
          S.cache.noteFull = {}
        } else if (type === 'file') {
          const r = await api(`/projects/${projectId}/files`)
          S.data.files = r.files || []
        } else if (type === 'chapter') {
          const [outline, pr] = await Promise.all([api(`/projects/${projectId}/outline`), api(`/projects/${projectId}`)])
          S.data.outline = outline.chapters || []
          S.data.outlineRevision = typeof outline.revision === 'number' ? outline.revision : 0
          S.data.stats = pr.stats || S.data.stats
          S.data.project = pr.project || S.data.project
          if (typeof markOutlineSynced === 'function') markOutlineSynced()
        }
        render()
      }

      async function restoreItem(type, item, btn) {
        if (btn) btn.disabled = true
        try {
          const r = await api('/trash/restore', {
            method: 'POST',
            body: { type, backupId: item.backupId, projectId: item.projectId },
          })
          const labels = { project: `项目「${item.name}」`, note: `笔记「${item.title}」`, file: `资料「${item.name}」`, chapter: `章节「${item.title}」` }
          toast(`已恢复${labels[type] || '条目'}${type === 'chapter' && r.movedToRoot ? '（原位置已变化，已恢复到根节点）' : ''}`, type === 'chapter' && r.movedToRoot ? 'warn' : '')
          await refreshCurrentProjectAfterRestore(type, item.projectId)
          await loadProjects()
          await reload()
        } catch (e) {
          toast(e.message || '恢复失败', 'err')
          if (btn) btn.disabled = false
        }
      }

      async function purgeItem(type, item, btn) {
        const title = type === 'project' ? `项目「${item.name}」` : type === 'chapter' ? `章节「${item.title}」` : type === 'note' ? `笔记「${item.title}」` : `资料「${item.name}」`
        const ok = await confirmDialog({
          title: '永久删除这一项？',
          message: `将永久删除${title}，此操作不可撤销。\n删除前会自动在本机备份目录留一份快照（pre-purge），但仍然建议确认这是你不再需要的条目。`,
          confirmText: '永久删除',
          danger: true,
        })
        if (!ok) return
        if (btn) btn.disabled = true
        try {
          const r = await api('/trash/purge', { method: 'POST', body: { type, backupId: item.backupId, projectId: item.projectId } })
          toast(r.prePurge ? '已永久删除（删除前快照已保存在本机备份目录）' : '已永久删除')
          await reload()
        } catch (e) {
          toast(e.message || '永久删除失败', 'err')
          if (btn) btn.disabled = false
        }
      }

      function itemRow(type, item, iconName) {
        const title = type === 'project' ? item.name : type === 'note' ? item.title : type === 'chapter' ? item.title : item.name
        const metaParts = []
        if (type === 'project') {
          metaParts.push(`${item.noteCount || 0} 笔记`, `${item.fileCount || 0} 资料`, `${item.refCount || 0} 文献`)
          if (item.bytes) metaParts.push(fmtSize(item.bytes))
          if (item.important) metaParts.push('重要')
        } else if (type === 'chapter') {
          metaParts.push(item.projectName || '')
          if (item.nodeCount > 1) metaParts.push(`含 ${item.nodeCount - 1} 个子节`)
          if (item.wordCount) metaParts.push(`${item.wordCount} 字`)
        } else {
          metaParts.push(item.projectName || '')
          if (type === 'file' && item.size) metaParts.push(fmtSize(item.size))
        }
        metaParts.push('删除于 ' + (fmtTime(item.deletedAt) || '未知时间'))
        const detail = type === 'note' ? (item.preview || '') : type === 'file' ? (item.relPath || '') : type === 'chapter' ? (item.parentId ? '将恢复到原所属章节的原位置' : '将恢复到根节点原位置') : ''
        return h('div', { class: 'wd-trash-item', dataset: { trashType: type, trashId: item.backupId } },
          h('div', { class: 'wd-trash-item-main' },
            h('div', { class: 't' }, ic(iconName, 13), h('span', null, title || '未命名')),
            h('div', { class: 's' }, metaParts.filter(Boolean).join(' · ')),
            detail ? h('div', { class: 'x' }, detail) : null,
          ),
          h('div', { class: 'wd-trash-actions' },
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-primary',
              onClick: e => { e.stopPropagation(); restoreItem(type, item, e.currentTarget) },
            }, '恢复'),
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-danger',
              onClick: e => { e.stopPropagation(); purgeItem(type, item, e.currentTarget) },
            }, '永久删除'),
          ),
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
        const chapters = d.chapters || []
        const notes = d.notes || []
        const files = d.files || []
        body.innerHTML = ''
        const total = projects.length + chapters.length + notes.length + files.length
        if (!total) {
          body.appendChild(emptyState({ icon: 'trash', title: '回收站是空的', hint: '删除的项目、章节、笔记和资料会先保存在这里，可随时恢复。' }))
          return
        }
        body.appendChild(h('div', { class: 'wd-form-hint', style: { marginBottom: '10px' } },
          `回收站内共 ${total} 项${d.stats ? '，占用 ' + fmtSize(d.stats.bytes || 0) : ''}。删除的内容会先进入这里；「恢复」可还原，「永久删除」不可撤销（删除前会自动写一份 pre-purge 快照）。`))
        body.appendChild(group('项目', projects.length, projects.map(x => itemRow('project', x, 'folder'))))
        body.appendChild(group('章节', chapters.length, chapters.map(x => itemRow('chapter', x, 'book'))))
        body.appendChild(group('笔记', notes.length, notes.map(x => itemRow('note', x, 'note'))))
        body.appendChild(group('资料', files.length, files.map(x => itemRow('file', x, 'file'))))
      }

      paint(data)

      showModal({
        title: '回收站',
        width: 680,
        content: body,
        footer: [
          h('button', { class: 'wd-btn wd-btn-danger', style: { marginRight: 'auto' }, onClick: async () => {
            let latest = data
            try { latest = await api('/trash') } catch { /* 用当前列表 */ }
            const d = latest
            const ps = d.projects || [], cs = d.chapters || [], ns = d.notes || [], fs = d.files || []
            const total = ps.length + cs.length + ns.length + fs.length
            if (!total) { toast('回收站已经是空的'); return }
            const important = ps.filter(x => x.important).map(x => x.name)
            const ok = await confirmTypedDialog({
              title: '清空回收站',
              message: `将永久删除回收站内全部 ${total} 项（项目 ${ps.length}、章节 ${cs.length}、笔记 ${ns.length}、资料 ${fs.length}，约 ${fmtSize(d.stats?.bytes || 0)}）。\n清空前会自动生成一份 pre-purge 快照；备份失败会中止清空。` + (important.length ? `\n\n包含重要项目：${important.join('、')}。` : ''),
              expected: '永久删除',
              confirmText: '清空回收站',
              hint: '清空后只能通过备份目录里的 pre-purge 快照手动找回。',
            })
            if (!ok) return
            try {
              const r = await api('/trash', { method: 'DELETE' })
              toast(r.prePurge ? `回收站已清空（删除前快照：${r.prePurge.id}）` : '回收站已清空')
              await reload()
            } catch (e) { toast(e.message || '清空失败', 'err') }
          } }, ic('trash', 13), '清空回收站'),
          h('button', { class: 'wd-btn', onClick: () => reload() }, ic('refresh', 13), '刷新'),
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
        ],
      })
    }

    /* ── 数据与备份面板（P0 第一版） ── */

    async function openDataPanel() {
      let data
      try {
        data = await api('/data/status')
      } catch (e) {
        toast(e.message || '读取数据状态失败', 'err')
        return
      }
      showDataPanel(data)
    }

    function showDataPanel(initial) {
      let data = initial
      const body = h('div', { class: 'wd-data-panel' })
      const status = h('div', { class: 'wd-form-hint' })

      function row(label, value, extra) {
        return h('div', { class: 'wd-data-row' },
          h('div', { class: 'k' }, label),
          h('div', { class: 'v' }, value, extra ? h('div', { class: 'x' }, extra) : null),
        )
      }

      function paint(d) {
        data = d
        body.innerHTML = ''
        const pendingFiles = Number((d.trashCounts && d.trashCounts.total) || 0)
        body.appendChild(row('数据目录', h('span', { class: 'wd-mono' }, d.dataDir || '—'), `本机占用 ${fmtSize(d.totalBytes || 0)}` + (d.freeBytes != null ? ` · 磁盘可用 ${fmtSize(d.freeBytes)}` : '')))
        body.appendChild(row('回收站', `${pendingFiles} 项 · ${fmtSize(d.trashBytes || 0)}`, '删除的项目、章节、笔记和资料在回收站里可恢复'))
        body.appendChild(row('最近备份', d.lastBackupAt ? fmtTime(d.lastBackupAt) : '尚未导出过备份包', d.exportCount ? `共 ${d.exportCount} 个备份包 · ${fmtSize(d.exportBytes || 0)}` : '建议至少导出一次完整项目备份包'))
        body.appendChild(row('删除前快照（pre-purge）', d.prePurgeCount ? `${d.prePurgeCount} 份 · ${fmtSize(d.prePurgeBytes || 0)}` : '暂无', d.lastPrePurgeAt ? '最近：' + fmtTime(d.lastPrePurgeAt) : '永久删除 / 清空回收站前自动生成'))

        const projects = d.projects || []
        if (projects.length) {
          body.appendChild(h('div', { class: 'wd-data-section-t' }, '项目占用'))
          for (const p of projects) {
            body.appendChild(row(
              p.name + (p.archivedAt ? '（已归档）' : '') + (p.important ? ' · 重要' : ''),
              fmtSize(p.bytes || 0),
            ))
          }
        }

        if ((d.recentExports || []).length) {
          body.appendChild(h('div', { class: 'wd-data-section-t' }, '最近的备份包（本机数据目录）'))
          for (const x of d.recentExports) body.appendChild(row(x.name, fmtSize(x.bytes || 0), fmtTime(x.at)))
        }
        if ((d.recentPrePurger || []).length) {
          body.appendChild(h('div', { class: 'wd-data-section-t' }, '最近的删除前快照'))
          for (const x of d.recentPrePurger) body.appendChild(row(x, '', ''))
        }
        body.appendChild(h('div', { class: 'wd-data-note' },
          ic('warn', 14),
          h('span', null, '当前备份包保存在本机数据目录的 backups/exports 下；如果整块硬盘损坏或电脑丢失，它们会一起丢失。异盘 / 云盘备份目录将在下一步（P1）提供。'),
        ))
      }

      async function refresh() {
        try { paint(await api('/data/status')) } catch (e) { status.textContent = e.message || '刷新失败'; status.className = 'wd-err-text' }
      }

      async function runAction(path, body, okMessage) {
        status.textContent = '处理中…'; status.className = 'wd-form-hint'
        try {
          const r = await api(path, { method: 'POST', body: body || {} })
          status.textContent = typeof okMessage === 'function' ? okMessage(r) : okMessage
          status.className = 'wd-form-hint'
          await refresh()
          return r
        } catch (e) {
          status.textContent = e.message || '操作失败'
          status.className = 'wd-err-text'
          return null
        }
      }

      paint(data)
      showModal({
        title: '数据与备份',
        width: 680,
        content: h('div', null, body, status),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => runAction('/data/open', {}, r => '已打开数据目录：' + r.path) }, ic('folder', 13), '打开数据目录'),
          h('button', { class: 'wd-btn', onClick: () => runAction('/data/open-backups', {}, r => '已打开备份目录：' + r.path) }, ic('folder', 13), '打开备份目录'),
          h('button', { class: 'wd-btn wd-btn-primary', style: { marginLeft: 'auto' }, onClick: () => {
            const current = S.data.project
            runAction('/data/quick-backup', current ? { projectId: current.id } : {}, r => {
              const list = r.backups || []
              const names = list.map(x => `${x.projectName}（${fmtSize(x.bytes)}）`).join('、')
              return `已导出 ${list.length} 个备份包：${names}` + (r.backup && r.backup.file ? `；保存于 ${r.backup.file}` : '')
            })
          } }, ic('download', 13), S.data.project ? '立即导出当前项目备份包' : '立即备份全部项目'),
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
        ],
      })
    }