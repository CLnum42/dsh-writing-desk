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

    /* ── 数据与备份面板（P1：完整备份包、校验与恢复、自动滚动、异盘镜像） ── */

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
      // P2：加密导出选项（body 重绘时复用同一组控件，保留用户已输入的口令与勾选）
      const encryptCk = h('input', { type: 'checkbox' })
      const exportPwd = h('input', { class: 'wd-input wd-data-pwd', type: 'password', placeholder: '加密口令（至少 4 个字符；请牢记，忘记口令无法恢复）', autocomplete: 'new-password' })
      const exportPwdWrap = h('div', { class: 'wd-data-pwdwrap' }, exportPwd)
      encryptCk.addEventListener('change', () => { exportPwdWrap.style.display = encryptCk.checked ? '' : 'none' })

      function row(label, value, extra) {
        return h('div', { class: 'wd-data-row' },
          h('div', { class: 'k' }, label),
          h('div', { class: 'v' }, value, extra ? h('div', { class: 'x' }, extra) : null),
        )
      }

      function setStatus(text, cls = 'wd-form-hint') {
        status.textContent = text || ''
        status.className = cls
      }

      async function refresh() {
        try { paint(await api('/data/status')) } catch (e) { setStatus(e.message || '刷新失败', 'wd-err-text') }
      }

      async function runAction(path, body, okMessage, method = 'POST') {
        setStatus('处理中…')
        try {
          const r = await api(path, { method, body: body || {} })
          setStatus(typeof okMessage === 'function' ? okMessage(r) : okMessage)
          await refresh()
          return r
        } catch (e) {
          setStatus(e.message || '操作失败', 'wd-err-text')
          return null
        }
      }

      async function verifyPkg(pkg, pwdInput) {
        const password = pkg.encrypted && pwdInput ? String(pwdInput.value || '').trim() : ''
        if (pkg.encrypted && !password) { setStatus('此备份包已加密，请先在备份包旁输入口令再校验', 'wd-err-text'); return }
        setStatus('正在校验：' + pkg.fileName + '…')
        try {
          const body = { backupId: pkg.backupId }
          if (password) body.password = password
          const r = await api('/backups/verify', { method: 'POST', body })
          if (r.ok) {
            setStatus(`校验通过：${pkg.fileName}（${(r.manifest && r.manifest.fileCount) || 0} 个文件，SHA-256 全部一致${pkg.encrypted ? '；已用口令解密校验' : ''}）`)
            toast('备份包校验通过')
          } else {
            const msg = (r.issues || ['未知错误']).slice(0, 3).join('；')
            setStatus(`校验失败：${msg}`, 'wd-err-text')
            toast('备份包校验失败', 'err')
          }
        } catch (e) {
          setStatus(e.message || '校验失败', 'wd-err-text')
        }
      }

      async function doRestore(pkg, mode, confirmName, password) {
        setStatus('正在恢复…')
        const cur = S.data.project
        try {
          const body = { backupId: pkg.backupId, mode, confirmName: confirmName || undefined }
          if (password) body.password = password
          const r = await api('/backups/restore', { method: 'POST', body })
          toast(mode === 'overwrite' ? `已覆盖恢复项目「${r.name}」（覆盖前已保存保护备份）` : (r.copied ? `已恢复为副本「${r.name}」` : `已恢复项目「${r.name}」`))
          setStatus((mode === 'overwrite' ? '已覆盖恢复：' : '已恢复：') + r.name + (r.preRestore ? `；覆盖前备份 ${r.preRestore.backupId}` : ''))
          if (cur && r.projectId === cur.id) await selectProject(r.projectId)
          else await loadProjects()
          await refresh()
        } catch (e) {
          setStatus(e.message || '恢复失败', 'wd-err-text')
        }
      }

      function chooseRestore(pkg, pwdInput) {
        const password = pkg.encrypted && pwdInput ? String(pwdInput.value || '').trim() : ''
        if (pkg.encrypted && !password) { setStatus('此备份包已加密，请先在备份包旁输入口令再恢复', 'wd-err-text'); return }
        const needPwdHint = pkg.encrypted ? h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, '此备份包已加密：校验和恢复都会用刚才输入的口令解密；口令错误无法恢复。')) : null
        const name = pkg.projectName || '未命名项目'
        showModal({
          title: '恢复备份包',
          width: 520,
          content: h('div', { class: 'wd-dialog-text' },
            `备份包：${pkg.fileName}`,
            h('br'),
            needPwdHint,
            needPwdHint ? h('br') : null,
            `项目：${name} · ${pkg.createdAt ? fmtTime(pkg.createdAt) : '未知时间'} · ${fmtSize(pkg.bytes || 0)}`,
            h('br'),
            h('br'),
            '・恢复为副本（推荐）：不会改动现有项目；原项目还在时生成独立的「恢复副本」。',
            h('br'),
            '・覆盖原项目（高级）：用备份包替换现有同名项目；替换前会自动保存一份当前项目的 pre-restore 保护包，需要输入项目名确认。',
          ),
          footer: [
            h('button', { class: 'wd-btn', onClick: () => closeModal(true) }, '取消'),
            h('button', { class: 'wd-btn wd-btn-danger', onClick: async () => {
              closeModal(true)
              const ok = await confirmTypedDialog({
                title: '覆盖恢复项目',
                message: `将用备份包「${pkg.fileName}」覆盖现有项目「${name}」。覆盖前会自动保存当前项目的保护备份（pre-restore），但仍建议确认这是你要覆盖的项目。`,
                expected: name, confirmText: '覆盖恢复', hint: '覆盖后当前项目将回到备份时的状态。',
              })
              if (ok) await doRestore(pkg, 'overwrite', name, password)
            } }, '覆盖原项目'),
            h('button', { class: 'wd-btn wd-btn-primary', onClick: async () => { closeModal(true); await doRestore(pkg, 'copy', undefined, password) } }, '恢复为副本'),
          ],
        })
      }

      function packageRow(pkg) {
        const bits = []
        if (pkg.projectName) bits.push(pkg.projectName)
        if (pkg.createdAt) bits.push(fmtTime(pkg.createdAt))
        bits.push(fmtSize(pkg.bytes || 0))
        if (pkg.encrypted) bits.push('已加密（AES-256-GCM，校验/恢复需口令）')
        else {
          bits.push(pkg.includeFiles === false ? '仅文本（不含原件）' : '含资料原件')
          if (pkg.fileCount != null) bits.push(`${pkg.fileCount} 个文件`)
        }
        const pwdInput = pkg.encrypted ? h('input', { class: 'wd-input wd-input-sm wd-data-pkg-pwd', type: 'password', placeholder: '输入口令', autocomplete: 'off', 'aria-label': '加密备份包口令' }) : null
        return h('div', { class: 'wd-data-pkg' + (pkg.encrypted ? ' is-encrypted' : '') },
          h('div', { class: 'wd-data-pkg-main' },
            h('div', { class: 'n' }, pkg.fileName, pkg.encrypted ? h('span', { class: 'wd-data-encbadge', title: 'scrypt + AES-256-GCM 加密备份包' }, '加密') : null),
            h('div', { class: 'm' }, bits.join(' · ')),
          ),
          h('div', { class: 'wd-data-pkg-actions' },
            pwdInput,
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => verifyPkg(pkg, pwdInput) }, '校验'),
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => chooseRestore(pkg, pwdInput) }, '恢复'),
          ),
        )
      }

      function packageSection(title, list, hint) {
        if (!list || !list.length) return
        body.appendChild(h('div', { class: 'wd-data-section-t' }, title))
        if (hint) body.appendChild(h('div', { class: 'wd-data-sub' }, hint))
        for (const pkg of list) body.appendChild(packageRow(pkg))
      }

      function paint(d) {
        data = d
        body.innerHTML = ''
        const ext = d.external || {}
        const settings = d.settings || {}
        const pendingFiles = Number((d.trashCounts && d.trashCounts.total) || 0)

        // 异盘 / 云盘设置（P1 核心：数据目录之外的备份位置）
        body.appendChild(h('div', { class: 'wd-data-section-t' }, '异盘 / 云盘备份目录'))
        const extInput = h('input', { class: 'wd-input', placeholder: '例如 /Volumes/移动硬盘/写作台备份 或云盘同步文件夹的绝对路径', value: ext.externalDir || '' })
        const autoCk = h('input', { type: 'checkbox' })
        autoCk.checked = settings.autoBackup !== false
        const filesCk = h('input', { type: 'checkbox' })
        filesCk.checked = settings.includeFiles !== false
        const healthCk = h('input', { type: 'checkbox' })
        healthCk.checked = settings.healthReminder !== false
        const encryptDefaultCk = h('input', { type: 'checkbox' })
        encryptDefaultCk.checked = settings.encryptBackups === true
        const keepRecentInput = h('input', { class: 'wd-input wd-input-sm wd-input-num', type: 'number', min: '5', max: '200', value: String(settings.autoKeepRecent != null ? settings.autoKeepRecent : 24) })
        const keepDaysInput = h('input', { class: 'wd-input wd-input-sm wd-input-num', type: 'number', min: '1', max: '365', value: String(settings.autoKeepDays != null ? settings.autoKeepDays : 14) })
        const importantDaysInput = h('input', { class: 'wd-input wd-input-sm wd-input-num', type: 'number', min: '1', max: '365', value: String(settings.importantKeepDays != null ? settings.importantKeepDays : 30) })
        const trashDaysInput = h('input', { class: 'wd-input wd-input-sm wd-input-num', type: 'number', min: '0', max: '3650', value: String(settings.trashRetentionDays != null ? settings.trashRetentionDays : 0) })
        const saveExt = () => runAction('/data/settings', {
          externalDir: extInput.value.trim(),
          autoBackup: autoCk.checked,
          includeFiles: filesCk.checked,
          healthReminder: healthCk.checked,
          encryptBackups: encryptDefaultCk.checked,
          autoKeepRecent: Number(keepRecentInput.value || 24),
          autoKeepDays: Number(keepDaysInput.value || 14),
          importantKeepDays: Number(importantDaysInput.value || 30),
          trashRetentionDays: Number(trashDaysInput.value === '' ? 0 : trashDaysInput.value),
        }, r => {
          if (r.mirror && r.mirror.ok === false) return '设置已保存，但异盘镜像失败：' + ((r.mirror.errors || [])[0] || '目录不可写')
          return r.mirror && r.mirror.copied ? `设置已保存；已镜像 ${r.mirror.copied} 个最新备份包` : '备份设置已保存'
        }, 'PATCH').then(r => { if (r && typeof refreshBackupHealth === 'function') refreshBackupHealth(); return r })
        body.appendChild(h('div', { class: 'wd-data-ext-form' },
          extInput,
          h('button', { class: 'wd-btn wd-btn-primary wd-btn-sm', onClick: saveExt }, '保存目录'),
        ))
        body.appendChild(h('div', { class: 'wd-data-ext-opts' },
          h('label', null, autoCk, ' 自动滚动备份（本机，有改动且间隔 ≥1 小时；保留份数与天数见下）'),
          h('label', null, filesCk, ' 手动导出时包含资料原件（files/ 下上传文件）'),
          h('label', null, healthCk, ' 首页显示备份健康提醒（异盘未设置 / 自动备份失败 / 校验失败时提示细条）'),
          h('label', null, encryptDefaultCk, ' 手动导出默认勾选加密备份包（自动备份与覆盖前保护始终不加密）'),
        ))
        body.appendChild(h('div', { class: 'wd-data-retention' },
          h('div', { class: 'wd-data-sub' }, '保留策略（重要项目在项目设置里标记；修改后点上方「保存目录」一并生效）'),
          h('label', null, '自动备份保留最近 ', keepRecentInput, ' 份'),
          h('label', null, '普通项目每日保留 ', keepDaysInput, ' 天'),
          h('label', null, '重要项目每日保留 ', importantDaysInput, ' 天'),
          h('label', null, '回收站超期提示 ', trashDaysInput, ' 天（0 = 不提示；仅统计提示，永不自动删除）'),
        ))
        if (ext.warning) {
          body.appendChild(h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, ext.warning)))
        } else if (ext.configured) {
          body.appendChild(h('div', { class: 'wd-data-sub' },
            `异盘目录可用 · 最近成功镜像：${ext.lastMirrorAt ? fmtTime(ext.lastMirrorAt) : '尚未'}` +
            (ext.daysSinceMirror != null ? `（${ext.daysSinceMirror} 天前）` : '') +
            (ext.lastMirrorFile ? ` · ${ext.lastMirrorFile}` : ''),
          ))
        }
        body.appendChild(h('div', { class: 'wd-data-ext-actions' },
          h('button', { class: 'wd-btn wd-btn-sm', disabled: !ext.externalDir, onClick: () => runAction('/backups/mirror', {}, r => {
            if (r.copied === 0 && r.failed === 0) return '还没有可镜像的备份包，请先导出一次'
            if (r.failed) return `镜像完成：成功 ${r.copied}，失败 ${r.failed}（${(r.errors || [])[0] || ''}）`
            return `已镜像 ${r.copied} 个最新备份包到异盘目录`
          }) }, ic('upload', 13), '立即镜像到异盘'),
          h('button', { class: 'wd-btn wd-btn-sm', disabled: !ext.externalDir, onClick: () => runAction('/data/open-external', {}, r => '已打开异盘备份目录：' + r.path) }, ic('folder', 13), '打开异盘目录'),
        ))

        // 本机状态
        body.appendChild(h('div', { class: 'wd-data-section-t' }, '本机数据与保护'))
        body.appendChild(row('数据目录', h('span', { class: 'wd-mono' }, d.dataDir || '—'), `本机占用 ${fmtSize(d.totalBytes || 0)}` + (d.freeBytes != null ? ` · 磁盘可用 ${fmtSize(d.freeBytes)}` : '')))
        body.appendChild(row('回收站', `${pendingFiles} 项 · ${fmtSize(d.trashBytes || 0)}` + (d.trashExpiredCount ? ` · ${d.trashExpiredCount} 项超过提示天数` : ''), '删除的项目、章节、笔记和资料在回收站里可恢复；' + (Number(settings.trashRetentionDays) > 0 ? `已设超期提示 ${settings.trashRetentionDays} 天，仅提示、不会自动清理` : '默认永不自动清理，可手动清空（清空前自动生成 pre-purge 快照）')))
        body.appendChild(row('手动备份包', d.lastBackupAt ? fmtTime(d.lastBackupAt) : '尚未导出过备份包', d.exportCount ? `共 ${d.exportCount} 个 · ${fmtSize(d.exportBytes || 0)}` : '建议在设置异盘目录后至少导出一次完整项目备份包'))
        body.appendChild(row('自动滚动备份', d.lastAutoAt ? fmtTime(d.lastAutoAt) : '尚未生成自动备份', `共 ${d.autoCount || 0} 份 · ${fmtSize(d.autoBytes || 0)}` + (d.autoLastCheckAt ? ` · 最近检查 ${fmtTime(d.autoLastCheckAt)}` : '')))
        body.appendChild(row('删除前快照（pre-purge）', d.prePurgeCount ? `${d.prePurgeCount} 份 · ${fmtSize(d.prePurgeBytes || 0)}` : '暂无', d.lastPrePurgeAt ? '最近：' + fmtTime(d.lastPrePurgeAt) : '永久删除 / 清空回收站前自动生成'))
        body.appendChild(row('覆盖前保护（pre-restore）', d.preRestoreCount ? `${d.preRestoreCount} 份` : '暂无', d.lastPreRestoreAt ? '最近：' + fmtTime(d.lastPreRestoreAt) : '覆盖恢复前自动生成'))
        body.appendChild(row('本地自动修订历史', d.historyCount ? `${d.historyCount} 份 · ${fmtSize(d.historyBytes || 0)}` : '暂无', `上限 ${fmtSize(d.historyMaxBytes || 50 * 1024 * 1024)} · 每笔记 20 份 / 每章节 30 份 · 保留 30 天 · 内容相同不重复存` + (d.historyTrims ? ` · 已裁剪记录 ${d.historyTrims} 次` : '') + '；不随备份包导出'))

        // 备份包列表
        const pk = d.packages || {}
        // P2：手动导出加密选项
        encryptCk.checked = settings.encryptBackups === true
        exportPwdWrap.style.display = encryptCk.checked ? '' : 'none'
        body.appendChild(h('div', { class: 'wd-data-section-t' }, '手动备份包导出选项'))
        body.appendChild(h('div', { class: 'wd-data-exportbar' },
          h('label', { title: '使用 scrypt（N=16384,r=8,p=1）+ AES-256-GCM 加密整个备份包；忘记口令无法找回，请把口令另行妥善保存' }, encryptCk, ' 加密本次导出的备份包（可选口令保护）'),
          exportPwdWrap,
          h('div', { class: 'wd-data-sub' }, '加密只作用于手动导出：文件名为 .wdbackup.enc；校验、恢复时都需要输入同一口令。自动备份和覆盖前保护不加密码，避免自动恢复链因忘记口令而中断。'),
        ))
        packageSection('手动导出的备份包', pk.exports, '包含 manifest + 逐文件 SHA-256；可校验并恢复为副本。加密包带「加密」标记，需先输入口令。')
        packageSection('自动滚动备份（本机）', pk.auto, `按项目保留最近 ${settings.autoKeepRecent || 24} 份；普通项目每日保留 ${settings.autoKeepDays || 14} 天，重要项目每日保留 ${settings.importantKeepDays || 30} 天；仅文本数据，用于找回误删章节 / 笔记。`)
        packageSection('覆盖前保护（pre-restore）', pk.preRestore, '每次覆盖恢复前自动保存的当前项目。')
        packageSection('异盘 / 云盘镜像', pk.external, '位于异盘目录 writing-desk-backups/ 下的镜像包。')

        // 项目占用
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
        if ((d.recentPrePurger || []).length) {
          body.appendChild(h('div', { class: 'wd-data-section-t' }, '最近的删除前快照目录'))
          body.appendChild(h('div', { class: 'wd-data-sub' }, d.recentPrePurger.join('、')))
        }
      }

      paint(data)
      showModal({
        title: '数据与备份',
        width: 700,
        content: h('div', { class: 'wd-data-panel-wrap' }, body, status),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => runAction('/data/open', {}, r => '已打开数据目录：' + r.path) }, ic('folder', 13), '打开数据目录'),
          h('button', { class: 'wd-btn', onClick: () => runAction('/data/open-backups', {}, r => '已打开备份目录：' + r.path) }, ic('folder', 13), '打开备份目录'),
          h('button', { class: 'wd-btn', onClick: () => runAction('/backups/auto-run', { force: true }, r => {
            if (r.skipped) return '未生成自动备份：' + (r.reason || '已跳过')
            return r.created && r.created.length ? `已生成 ${r.created.length} 份自动备份` + (r.errors && r.errors.length ? `；${r.errors.length} 项失败` : '') : '项目内容没有变化，无需新增自动备份'
          }) }, ic('history', 13), '立即检查自动备份'),
          h('button', { class: 'wd-btn wd-btn-primary', style: { marginLeft: 'auto' }, onClick: () => {
            const current = S.data.project
            const payload = current ? { projectId: current.id } : {}
            if (encryptCk.checked) {
              const pwd = String(exportPwd.value || '')
              if (pwd.length < 4) { setStatus('加密备份包的口令至少需要 4 个字符', 'wd-err-text'); try { exportPwd.focus() } catch { /* ignore */ } return }
              payload.password = pwd
            }
            runAction('/data/quick-backup', payload, r => {
              const list = r.backups || []
              const names = list.map(x => `${x.projectName}（${fmtSize(x.bytes)}${x.encrypted ? '，已加密' : ''}）`).join('、')
              let msg = `已导出 ${list.length} 个备份包：${names}`
              if (list.length === 1 && list[0].file) msg += `；保存于 ${list[0].file}`
              if (r.mirror && r.mirror.ok === false) msg += `；但异盘镜像失败：${r.mirror.error || ''}`
              else if (r.mirror && r.mirror.ok && !r.mirror.skipped) msg += '；已同步镜像到异盘目录'
              return msg
            })
          } }, ic('download', 13), S.data.project ? '立即导出当前项目备份包' : '立即备份全部项目'),
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
        ],
      })
    }
