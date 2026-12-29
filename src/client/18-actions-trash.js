/* ───────────────────────── actions: trash / recycle bin / data safety ───────────────────────── */

    async function openTrashModal() {
      try { await flushSave() } catch { /* ignore */ }
      let data
      try {
        data = await api('/trash')
      } catch (e) {
        toast(e.message || tr('trash.failedLoadTrash'), 'err')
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
          toast(e.message || tr('trash.failedLoadTrash'), 'err')
        }
      }

      async function refreshCurrentProjectAfterRestore(type, projectId) {
        const sameProject = () => !!(S.data.project && projectId === S.data.project.id)
        if (!sameProject()) return
        if (type === 'note') {
          invalidateNoteFullCache()
          let r
          try { r = await api(`/projects/${projectId}/notes?summary=1`) } catch { return }
          if (!sameProject()) return
          if (r && Array.isArray(r.notes)) setNotesData(r.notes)
        } else if (type === 'file') {
          let r
          try { r = await api(`/projects/${projectId}/files`) } catch { return }
          if (!sameProject()) return
          S.data.files = r.files || []
        } else if (type === 'chapter') {
          let outline, pr
          try {
            ;[outline, pr] = await Promise.all([api(`/projects/${projectId}/outline`), api(`/projects/${projectId}`)])
          } catch { return }
          if (!sameProject()) return
          setOutlineData(outline.chapters || [])
          S.data.outlineRevision = typeof outline.revision === 'number' ? outline.revision : 0
          S.data.stats = pr.stats || S.data.stats
          S.data.project = pr.project || S.data.project
          markOutlineSynced()
        }
        if (sameProject()) render()
      }

      async function restoreItem(type, item, btn) {
        if (btn) btn.disabled = true
        try {
          const r = await api('/trash/restore', {
            method: 'POST',
            body: { type, backupId: item.backupId, projectId: item.projectId },
          })
          const labels = { project: tr('trash.project', { name: (item.name) }), note: tr('trash.note', { title: (item.title) }), file: tr('trash.file', { name: (item.name) }), chapter: tr('trash.section', { title: (item.title) }) }
          toast(tr('trash.restored', { v1: (labels[type] || tr('trash.item')), v2: (type === 'chapter' && r.movedToRoot ? tr('trash.originalLocationChangedRestoredRoot') : '') }), type === 'chapter' && r.movedToRoot ? 'warn' : '')
          await refreshCurrentProjectAfterRestore(type, item.projectId)
          await loadProjects()
          await reload()
        } catch (e) {
          toast(e.message || tr('modal.restoreFailed'), 'err')
          if (btn) btn.disabled = false
        }
      }

      async function purgeItem(type, item, btn) {
        const title = type === 'project' ? tr('trash.project', { name: (item.name) }) : type === 'chapter' ? tr('trash.section', { title: (item.title) }) : type === 'note' ? tr('trash.note', { title: (item.title) }) : tr('trash.file', { name: (item.name) })
        const ok = await confirmDialog({
          title: tr('trash.permanentlyDeleteItem'),
          message: tr('trash.willPermanentlyDeleteCannotBe', { title: (title) }),
          confirmText: tr('trash.deletePermanently'),
          danger: true,
        })
        if (!ok) return
        if (btn) btn.disabled = true
        try {
          const r = await api('/trash/purge', { method: 'POST', body: { type, backupId: item.backupId, projectId: item.projectId } })
          toast(r.prePurge ? tr('trash.permanentlyDeletedPreDeletionSnapshot') : tr('trash.permanentlyDeleted'))
          await reload()
        } catch (e) {
          toast(e.message || tr('trash.permanentDeleteFailed'), 'err')
          if (btn) btn.disabled = false
        }
      }

      function itemRow(type, item, iconName) {
        const title = type === 'project' ? item.name : type === 'note' ? item.title : type === 'chapter' ? item.title : item.name
        const metaParts = []
        if (type === 'project') {
          metaParts.push(tr('trash.notes', { v1: (item.noteCount || 0) }), tr('trash.files', { v1: (item.fileCount || 0) }), tr('trash.references', { v1: (item.refCount || 0) }))
          if (item.bytes) metaParts.push(fmtSize(item.bytes))
          if (item.important) metaParts.push(tr('home.importantBadge'))
        } else if (type === 'chapter') {
          metaParts.push(item.projectName || '')
          if (item.nodeCount > 1) metaParts.push(tr('trash.subsections', { v1: (item.nodeCount - 1) }))
          if (item.wordCount) metaParts.push(tr('trash.words', { wordCount: (item.wordCount) }))
        } else {
          metaParts.push(item.projectName || '')
          if (type === 'file' && item.size) metaParts.push(fmtSize(item.size))
        }
        metaParts.push(tr('trash.deleted', { v1: ((fmtTime(item.deletedAt) || tr('trash.unknownTime'))) }))
        const detail = type === 'note' ? (item.preview || '') : type === 'file' ? (item.relPath || '') : type === 'chapter' ? (item.parentId ? tr('trash.willRestoreItsOriginalPosition') : tr('trash.willRestoreItsOriginalRoot')) : ''
        return h('div', { class: 'wd-trash-item', dataset: { trashType: type, trashId: item.backupId } },
          h('div', { class: 'wd-trash-item-main' },
            h('div', { class: 't' }, ic(iconName, 13), h('span', null, title || tr('export.untitled'))),
            h('div', { class: 's' }, metaParts.filter(Boolean).join(' · ')),
            detail ? h('div', { class: 'x' }, detail) : null,
          ),
          h('div', { class: 'wd-trash-actions' },
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-primary',
              onClick: e => { e.stopPropagation(); restoreItem(type, item, e.currentTarget) },
            }, tr('trash.restore')),
            h('button', {
              class: 'wd-btn wd-btn-sm wd-btn-danger',
              onClick: e => { e.stopPropagation(); purgeItem(type, item, e.currentTarget) },
            }, tr('trash.deletePermanently')),
          ),
        )
      }

      function group(title, count, children) {
        return h('div', { class: 'wd-trash-group' },
          h('div', { class: 'wd-trash-group-title' }, title, h('span', { class: 'wd-badge' }, String(count || 0))),
          children.length ? h('div', null, children) : h('div', { class: 'wd-faint', style: { padding: '6px 2px 10px', fontSize: '12px' } }, tr('trash.none')),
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
          body.appendChild(emptyState({ icon: 'trash', title: tr('trash.trashIsEmpty'), hint: tr('trash.deletedContentIsKeptHere') }))
          return
        }
        body.appendChild(h('div', { class: 'wd-form-hint', style: { marginBottom: '10px' } },
          tr('trash.itemsTrashRestoreBringsItems', { total: (total), v2: (d.stats ? tr('trash.using', { v1: (fmtSize(d.stats.bytes || 0)) }) : '') })))
        body.appendChild(group(tr('lib.detail.project'), projects.length, projects.map(x => itemRow('project', x, 'folder'))))
        body.appendChild(group(tr('trash.groupSections'), chapters.length, chapters.map(x => itemRow('chapter', x, 'book'))))
        body.appendChild(group(tr('aiw.kindNote'), notes.length, notes.map(x => itemRow('note', x, 'note'))))
        body.appendChild(group(tr('lib.material.files'), files.length, files.map(x => itemRow('file', x, 'file'))))
      }

      paint(data)

      showModal({
        title: tr('shell.trash'),
        width: 680,
        content: body,
        footer: [
          h('button', { class: 'wd-btn wd-btn-danger', style: { marginRight: 'auto' }, onClick: async () => {
            let latest = data
            try { latest = await api('/trash') } catch { /* 用当前列表 */ }
            const d = latest
            const ps = d.projects || [], cs = d.chapters || [], ns = d.notes || [], fs = d.files || []
            const total = ps.length + cs.length + ns.length + fs.length
            if (!total) { toast(tr('trash.trashIsAlreadyEmpty')); return }
            const important = ps.filter(x => x.important).map(x => x.name)
            const ok = await confirmTypedDialog({
              title: tr('trash.emptyTrash'),
              message: tr('trash.willPermanentlyDeleteAllItems', { total: (total), v2: (fmtSize(d.stats?.bytes || 0)), v3: ((important.length ? tr('trash.includesImportantProjects', { v1: (important.join('、')) }) : '')) }),
              expected: tr('trash.deletePermanently'),
              confirmText: tr('trash.emptyTrash'),
              hint: tr('trash.afterClearingYouCanOnly'),
            })
            if (!ok) return
            try {
              const r = await api('/trash', { method: 'DELETE' })
              toast(r.prePurge ? tr('trash.trashEmptiedSnapshotBeforeEmptying', { id: (r.prePurge.id) }) : tr('trash.trashEmptied'))
              await reload()
            } catch (e) { toast(e.message || tr('aichat.emptyFailed'), 'err') }
          } }, ic('trash', 13), tr('trash.emptyTrash')),
          h('button', { class: 'wd-btn', onClick: () => reload() }, ic('refresh', 13), tr('lib.detail.refresh')),
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, tr('modal.gotIt')),
        ],
      })
    }

    /* ── 数据与备份面板（本机数据状态、完整备份包、校验与恢复；Git/GitHub 与备份偏好在设置页） ── */

    async function openDataPanel() {
      let data
      try {
        data = await api('/data/status')
      } catch (e) {
        toast(e.message || tr('trash.failedReadDataStatus'), 'err')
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
      let encryptInit = false
      const exportPwd = h('input', { class: 'wd-input wd-data-pwd', type: 'password', placeholder: tr('trash.passphraseAtLeast4Characters'), autocomplete: 'new-password' })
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
        try { paint(await api('/data/status')) } catch (e) { setStatus(e.message || tr('trash.refreshFailed'), 'wd-err-text') }
      }

      async function runAction(path, body, okMessage, method = 'POST') {
        setStatus(tr('awsp.working'))
        try {
          const r = await api(path, { method, body: body || {} })
          setStatus(typeof okMessage === 'function' ? okMessage(r) : okMessage)
          await refresh()
          return r
        } catch (e) {
          setStatus(e.message || tr('project.operationFailed'), 'wd-err-text')
          return null
        }
      }

      async function verifyPkg(pkg, pwdInput) {
        const password = pkg.encrypted && pwdInput ? String(pwdInput.value || '').trim() : ''
        if (pkg.encrypted && !password) { setStatus(tr('trash.backupArchiveIsEncryptedEnter'), 'wd-err-text'); return }
        setStatus(tr('trash.verifying', { fileName: (pkg.fileName) }))
        try {
          const body = { backupId: pkg.backupId }
          if (password) body.password = password
          const r = await api('/backups/verify', { method: 'POST', body })
          if (r.ok) {
            setStatus(tr('trash.verificationPassedFilesAllSHA', { fileName: (pkg.fileName), v2: ((r.manifest && r.manifest.fileCount) || 0), v3: (pkg.encrypted ? tr('trash.verifiedByPassphraseDecryption') : '') }))
            toast(tr('trash.backupArchiveVerified'))
          } else {
            const msg = (r.issues || [tr('settings.unknownError')]).slice(0, 3).join('；')
            setStatus(tr('trash.verificationFailed', { msg: (msg) }), 'wd-err-text')
            toast(tr('trash.backupArchiveVerificationFailed'), 'err')
          }
        } catch (e) {
          setStatus(e.message || tr('trash.verificationFailed2'), 'wd-err-text')
        }
      }

      async function doRestore(pkg, mode, confirmName, password) {
        setStatus(tr('trash.restoring'))
        const cur = S.data.project
        try {
          const body = { backupId: pkg.backupId, mode, confirmName: confirmName || undefined }
          if (password) body.password = password
          const r = await api('/backups/restore', { method: 'POST', body })
          toast(mode === 'overwrite' ? tr('trash.restoredProjectByOverwritingSafety', { name: (r.name) }) : (r.copied ? tr('trash.restoredAsCopy', { name: (r.name) }) : tr('trash.restoredProject', { name: (r.name) })))
          setStatus((mode === 'overwrite' ? tr('trash.overwriteRestored') : tr('trash.restored2')) + r.name + (r.preRestore ? tr('trash.preOverwriteBackup', { backupId: (r.preRestore.backupId) }) : ''))
          if (cur && r.projectId === cur.id) await selectProject(r.projectId)
          else await loadProjects()
          await refresh()
        } catch (e) {
          setStatus(e.message || tr('modal.restoreFailed'), 'wd-err-text')
        }
      }

      function chooseRestore(pkg, pwdInput) {
        const password = pkg.encrypted && pwdInput ? String(pwdInput.value || '').trim() : ''
        if (pkg.encrypted && !password) { setStatus(tr('trash.backupArchiveIsEncryptedEnter2'), 'wd-err-text'); return }
        const needPwdHint = pkg.encrypted ? h('div', { class: 'wd-data-note' }, ic('warn', 14), h('span', null, tr('trash.backupArchiveIsEncryptedVerification'))) : null
        const name = pkg.projectName || tr('review.untitledProject')
        showModal({
          title: tr('trash.restoreBackupArchive'),
          width: 520,
          content: h('div', { class: 'wd-dialog-text' },
            tr('trash.backupPackage', { fileName: (pkg.fileName) }),
            h('br'),
            needPwdHint,
            needPwdHint ? h('br') : null,
            tr('trash.project2', { name: (name), v2: (pkg.createdAt ? fmtTime(pkg.createdAt) : tr('trash.unknownTime')), v3: (fmtSize(pkg.bytes || 0)) }),
            h('br'),
            h('br'),
            tr('trash.restoreAsCopyRecommendedCurrent'),
            h('br'),
            tr('trash.overwriteOriginalProjectAdvancedReplace'),
          ),
          footer: [
            h('button', { class: 'wd-btn', onClick: () => closeModal(true) }, tr('common.cancel')),
            h('button', { class: 'wd-btn wd-btn-danger', onClick: async () => {
              closeModal(true)
              const ok = await confirmTypedDialog({
                title: tr('trash.overwriteRestoreProject'),
                message: tr('trash.willOverwriteExistingProjectBackup', { fileName: (pkg.fileName), name: (name) }),
                expected: name, confirmText: tr('trash.overwriteRestore'), hint: tr('trash.afterOverwritingCurrentProjectReturns'),
              })
              if (ok) await doRestore(pkg, 'overwrite', name, password)
            } }, tr('trash.overwrite')),
            h('button', { class: 'wd-btn wd-btn-primary', onClick: async () => { closeModal(true); await doRestore(pkg, 'copy', undefined, password) } }, tr('trash.restoreAsCopy')),
          ],
        })
      }

      function packageRow(pkg) {
        const bits = []
        if (pkg.projectName) bits.push(pkg.projectName)
        if (pkg.createdAt) bits.push(fmtTime(pkg.createdAt))
        bits.push(fmtSize(pkg.bytes || 0))
        if (pkg.encrypted) bits.push(tr('trash.encryptedAES256GCMPassphrase'))
        else {
          bits.push(pkg.includeFiles === false ? tr('trash.textOnlyWithoutOriginals') : tr('trash.includesProjectAttachments'))
          if (pkg.fileCount != null) bits.push(tr('trash.files2', { n: pkg.fileCount }))
        }
        const pwdInput = pkg.encrypted ? h('input', { class: 'wd-input wd-input-sm wd-data-pkg-pwd', type: 'password', placeholder: tr('trash.enterPassphrase'), autocomplete: 'off', 'aria-label': tr('trash.backupPassphrase') }) : null
        return h('div', { class: 'wd-data-pkg' + (pkg.encrypted ? ' is-encrypted' : '') },
          h('div', { class: 'wd-data-pkg-main' },
            h('div', { class: 'n' }, pkg.fileName, pkg.encrypted ? h('span', { class: 'wd-data-encbadge', title: tr('trash.scryptAES256GCMEncrypted') }, tr('trash.encrypt')) : null),
            h('div', { class: 'm' }, bits.join(' · ')),
          ),
          h('div', { class: 'wd-data-pkg-actions' },
            pwdInput,
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => verifyPkg(pkg, pwdInput) }, tr('trash.verify')),
            h('button', { class: 'wd-btn wd-btn-sm', onClick: () => chooseRestore(pkg, pwdInput) }, tr('trash.restore')),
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
        const settings = d.settings || {}
        const pendingFiles = Number((d.trashCounts && d.trashCounts.total) || 0)
        const g = d.git || null

        // Git / GitHub 云端备份状态（配置在「设置」页面）
        body.appendChild(h('div', { class: 'wd-data-section-t' }, tr('trash.gitGitHubCloudBackup')))
        const gitSummary = g && g.configured
          ? tr('trash.branch', { v1: (g.githubSlug ? tr('trash.githubPrivateRepo', { githubSlug: (g.githubSlug) }) : tr('trash.remoteRepository', { v1: ((g.remoteUrl || '')) })), v2: (g.branch || 'main'), v3: ((g.state && g.state.lastPushAt ? tr('trash.lastPushed', { v1: (fmtTime(g.state.lastPushAt)) }) : tr('trash.neverPushed'))), v4: ((g.ahead ? tr('trash.commitsPush', { ahead: (g.ahead) }) : '')), v5: ((g.state && g.state.lastError ? tr('trash.error', { lastError: (g.state.lastError) }) : '')) })
          : (g && g.enabled && g.remoteUrl ? tr('trash.configuredButLocalRepositoryIs', { remoteUrl: (g.remoteUrl) }) : tr('trash.githubPrivateRepositoryNotConfigured'))
        body.appendChild(h('div', { class: 'wd-data-gitbar' },
          h('div', { class: 'v' }, gitSummary),
          h('button', { class: 'wd-btn wd-btn-sm wd-btn-primary', onClick: () => { closeModal(true); openSettingsPanel('backup') } }, ic('settings', 13), tr('trash.openSettings')),
        ))

        // 本机状态
        body.appendChild(h('div', { class: 'wd-data-section-t' }, tr('trash.localDataProtection')))
        body.appendChild(row(tr('trash.dataFolder'), h('span', { class: 'wd-mono' }, d.dataDir || '—'), tr('trash.localDiskUsage', { v1: (fmtSize(d.totalBytes || 0)), v2: ((d.freeBytes != null ? tr('trash.freeDisk', { v1: (fmtSize(d.freeBytes)) }) : '')) })))
        body.appendChild(row(tr('shell.trash'), tr('trash.items', { pendingFiles: (pendingFiles), v2: (fmtSize(d.trashBytes || 0)), v3: ((d.trashExpiredCount ? tr('trash.pastRetentionNotice', { trashExpiredCount: (d.trashExpiredCount) }) : '')) }), tr('trash.deletedItemsCanBeRestored', { v1: ((Number(settings.trashRetentionDays) > 0 ? tr('trash.noticeAfterDaysNeverAuto', { trashRetentionDays: (settings.trashRetentionDays) }) : tr('trash.neverAutoCleansSnapshotBefore'))) })))
        body.appendChild(row(tr('trash.manualBackupPackage'), d.lastBackupAt ? fmtTime(d.lastBackupAt) : tr('trash.noBackupPackageYet'), d.exportCount ? tr('trash.total', { exportCount: (d.exportCount), v2: (fmtSize(d.exportBytes || 0)) }) : tr('trash.additionLocalAutomaticBackupsYou')))
        body.appendChild(row(tr('settings.label59'), d.lastAutoAt ? fmtTime(d.lastAutoAt) : tr('trash.noAutomaticBackupYet'), tr('trash.total2', { v1: (d.autoCount || 0), v2: (fmtSize(d.autoBytes || 0)), v3: ((d.autoLastCheckAt ? tr('trash.lastChecked', { v1: (fmtTime(d.autoLastCheckAt)) }) : '')) })))
        body.appendChild(row(tr('trash.snapshotBeforeDeletionPrePurge'), d.prePurgeCount ? tr('trash.snapshots', { prePurgeCount: (d.prePurgeCount), v2: (fmtSize(d.prePurgeBytes || 0)) }) : tr('trash.none'), d.lastPrePurgeAt ? tr('trash.latest', { v1: (fmtTime(d.lastPrePurgeAt)) }) : tr('trash.generatedAutomaticallyBeforePermanentlyDeleting')))
        body.appendChild(row(tr('trash.preOverwriteProtectionPreRestore'), d.preRestoreCount ? tr('trash.backups', { preRestoreCount: (d.preRestoreCount) }) : tr('trash.none'), d.lastPreRestoreAt ? tr('trash.latest', { v1: (fmtTime(d.lastPreRestoreAt)) }) : tr('trash.autoGeneratedBeforeOverwriteRestore')))
        body.appendChild(row(tr('trash.localAutomaticRevisionHistory'), d.historyCount ? tr('trash.versions', { historyCount: (d.historyCount), v2: (fmtSize(d.historyBytes || 0)) }) : tr('trash.none'), tr('trash.limit20PerNote30', { v1: (fmtSize(d.historyMaxBytes || 50 * 1024 * 1024)), v2: ((d.historyTrims ? tr('trash.trimmedTimes', { historyTrims: (d.historyTrims) }) : '')) })))

        // 备份包列表
        const pk = d.packages || {}
        // P2：手动导出加密选项
        // 只在首次绘制时用项目偏好初始化；后续刷新状态时不能重置用户本次已勾选/取消的选项与正在输入的口令
        if (!encryptInit) {
          encryptCk.checked = settings.encryptBackups === true
          encryptInit = true
        }
        exportPwdWrap.style.display = encryptCk.checked ? '' : 'none'
        body.appendChild(h('div', { class: 'wd-data-section-t' }, tr('trash.manualBackupExportOptions')))
        body.appendChild(h('div', { class: 'wd-data-exportbar' },
          h('label', { title: tr('trash.encryptedScryptAES256GCM') }, encryptCk, tr('trash.encryptExportBackupOptionalPassphrase')),
          exportPwdWrap,
          h('div', { class: 'wd-data-sub' }, tr('trash.appliesOnlyManualExportsWdbackup')),
        ))
        packageSection(tr('trash.manuallyExportedBackupArchive'), pk.exports, tr('trash.includesManifestPerFileSHA'))
        packageSection(tr('trash.rollingAutomaticBackupLocal'), pk.auto, tr('trash.latestKeptDailySnapshotsKept', { v1: (settings.autoKeepRecent || 24), v2: (settings.autoKeepDays || 14), v3: (settings.importantKeepDays || 30) }))
        packageSection(tr('trash.preOverwriteProtectionPreRestore'), pk.preRestore, tr('trash.currentProjectIsSavedAutomatically'))

        // 项目占用
        const projects = d.projects || []
        if (projects.length) {
          body.appendChild(h('div', { class: 'wd-data-section-t' }, tr('trash.projectUsage')))
          for (const p of projects) {
            body.appendChild(row(
              p.name + (p.archivedAt ? tr('home.archivedInline') : '') + (p.important ? tr('trash.important') : ''),
              fmtSize(p.bytes || 0),
            ))
          }
        }
        if ((d.recentPrePurger || []).length) {
          body.appendChild(h('div', { class: 'wd-data-section-t' }, tr('trash.latestPreDeletionSnapshotFolder')))
          body.appendChild(h('div', { class: 'wd-data-sub' }, d.recentPrePurger.join('、')))
        }
      }

      paint(data)
      showModal({
        title: tr('home.backupRestore'),
        width: 700,
        content: h('div', { class: 'wd-data-panel-wrap' }, body, status),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => runAction('/data/open', {}, r => tr('trash.openedDataFolder', { path: (r.path) })) }, ic('folder', 13), tr('trash.openDataFolder')),
          h('button', { class: 'wd-btn', onClick: () => runAction('/data/open-backups', {}, r => tr('trash.openedBackupFolder', { path: (r.path) })) }, ic('folder', 13), tr('trash.openBackupFolder')),
          h('button', { class: 'wd-btn', onClick: () => runAction('/backups/auto-run', { force: true }, r => {
            if (r.skipped) return tr('trash.automaticBackupSkipped', { v1: ((r.reason || tr('settings.skipped'))) })
            return r.created && r.created.length ? tr('trash.generatedAutomaticBackups', { n: (r.created.length), v2: ((r.errors && r.errors.length ? tr('trash.failed', { n: (r.errors.length) }) : '')) }) : tr('settings.projectContentUnchangedNoNew')
          }) }, ic('history', 13), tr('trash.checkBackupNow')),
          h('button', { class: 'wd-btn wd-btn-primary', style: { marginLeft: 'auto' }, onClick: () => {
            const current = S.data.project
            const payload = current ? { projectId: current.id } : {}
            if (encryptCk.checked) {
              const pwd = String(exportPwd.value || '')
              if (pwd.length < 4) { setStatus(tr('trash.backupPassphraseMustBeAt'), 'wd-err-text'); try { exportPwd.focus() } catch { /* ignore */ } return }
              payload.password = pwd
            }
            runAction('/data/quick-backup', payload, r => {
              const list = r.backups || []
              const names = list.map(x => `${x.projectName}（${fmtSize(x.bytes)}${x.encrypted ? '，已加密' : ''}）`).join('、')
              let msg = tr('trash.exportedBackupPackages', { n: (list.length), names: (names) })
              if (list.length === 1 && list[0].file) msg += tr('trash.savedAt', { file: (list[0].file) })
              return msg
            })
          } }, ic('download', 13), S.data.project ? tr('trash.exportBackup') : tr('trash.backUpAll')),
          h('button', { class: 'wd-btn', onClick: () => { closeModal(true); openSettingsPanel('backup') } }, ic('settings', 13), tr('trash.backupSettings')),
h('button', { class: 'wd-btn', onClick: () => closeModal() }, tr('modal.gotIt')),
        ],
      })
    }
