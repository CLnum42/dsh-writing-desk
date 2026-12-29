    /* ───────────────────────── actions: versions ───────────────────────── */

    /** 计算「当前内容 vs 最近一次提交」的章节级变更摘要（纯本地元数据比对，不加载历史快照）。 */
    function commitChangeSummary() {
      const commit = latestCommitVersion()
      const flat = flatten(S.data.outline || [])
      const current = new Map()
      for (const x of flat) if (!current.has(x.node.id)) current.set(x.node.id, x.node)
      const meta = commit && commit.chapterMeta && typeof commit.chapterMeta === 'object' ? commit.chapterMeta : {}
      const added = []
      const changed = []
      const removed = []
      let unchanged = 0
      for (const x of flat) {
        const node = x.node
        const cm = meta[node.id]
        if (!cm) {
          added.push({ id: node.id, title: node.title || tr('lib.material.untitledSection') })
          continue
        }
        const titleChanged = String(cm.t || '') !== String(node.title || '')
        const draftChanged = cm.h !== chapterHash(node)
        const commentsChanged = (cm.c || '') !== commentFingerprint(node.comments)
        if (titleChanged || draftChanged || commentsChanged) {
          const delta = chapterWords(node) - (Number(cm.w) || 0)
          changed.push({ id: node.id, title: node.title || cm.t || tr('lib.material.untitledSection'), delta, titleChanged, draftChanged, commentsChanged })
        } else {
          unchanged++
        }
      }
      const prevOrder = commit && Array.isArray(commit.chapterOrder) ? commit.chapterOrder : Object.keys(meta)
      for (const id of prevOrder) {
        if (!current.has(id)) removed.push({ id, title: (meta[id] && meta[id].t) || tr('version.deletedSections') })
      }
      let orderChanged = false
      if (commit) {
        const curOrder = flat.map(x => x.node.id).filter(id => meta[id])
        const oldOrder = prevOrder.filter(id => current.has(id))
        orderChanged = oldOrder.join('\u0001') !== curOrder.join('\u0001')
      }
      const totalWords = flat.reduce((sum, x) => sum + chapterWords(x.node), 0)
      return {
        commit, flat, added, changed, removed, orderChanged, unchanged, totalWords,
        hasChanges: commitHasChanges(flat),
      }
    }

    function commitButtonLabel(ready) {
      return ready ? tr('version.commitVersion') : tr('version.versionCommitted')
    }

    function commitButtonTitle(ready) {
      return ready ? tr('version.commitWholeBookVersionIncludes') : tr('version.currentContentMatchesLatestCommit')
    }

    /** 就地同步「版本提交」按钮的可用状态与文案（不重建按钮，不打断输入）。 */
    function syncCommitButton(btn, ready) {
      if (!btn) return
      const can = ready === undefined ? commitHasChanges() : !!ready
      btn.disabled = !can
      btn.title = commitButtonTitle(can)
      const label = btn.querySelector('.wd-commit-btn-label')
      if (label) label.textContent = commitButtonLabel(can)
    }

    function commitListLine(prefix, items, formatItem) {
      const shown = items.slice(0, 4).map(formatItem).join(tr('lib.ref.listSep'))
      return items.length > 4
        ? tr('version.listLineMany', { prefix, n: items.length, shown })
        : tr('version.listLineSome', { prefix, n: items.length, shown })
    }

    /** 整书提交弹窗：展示本次改动摘要，填写提交说明后生成一个整书版本。 */
    async function openCommitDialog() {
      if (!S.data.project) return
      // 先把未落盘的输入保存到磁盘，确保提交的是「眼前看到的内容」；保存失败则不打开提交。
      if (!(await flushSave())) { toast(tr('version.currentChangesAreNotSaved'), 'err'); return }
      const summary = commitChangeSummary()
      if (summary.commit && !summary.hasChanges) {
        toast(tr('version.currentContentMatchesLatestCommit2'), 'warn')
        render()
        return
      }
      const input = h('input', {
        class: 'wd-input', type: 'text', maxlength: '80',
        placeholder: tr('version.eGFirstDraftChapters'),
        'aria-label': tr('version.commitMessage'),
      })
      const noteIn = h('input', {
        class: 'wd-input', type: 'text', maxlength: '500',
        placeholder: tr('version.optionalWhatChangedThisVersion'),
        'aria-label': tr('version.versionNotes'),
      })
      const lines = []
      if (!summary.commit) {
        lines.push(summary.flat.length ? tr('version.createFirstWholeBookBaseline') : tr('version.noSectionContentYet'))
      } else {
        if (summary.added.length) lines.push(commitListLine(tr('version.addedSections'), summary.added, x => x.title))
        if (summary.changed.length) lines.push(commitListLine(tr('version.modifiedSections'), summary.changed, x => {
          const parts = []
          if (x.titleChanged) parts.push(tr('lib.zotero.changeTitle'))
          if (x.draftChanged) parts.push(writingCountText('versionDelta', { delta: (x.delta > 0 ? '+' : '') + x.delta }))
          if (x.commentsChanged) parts.push(tr('editor.notes'))
          return tr('version.itemChangesParen', { title: x.title, parts: parts.join(tr('lib.ref.listSep')) || tr('version.contentLabel') })
        }))
        if (summary.removed.length) lines.push(commitListLine(tr('outline.deleteSection'), summary.removed, x => x.title))
        if (summary.orderChanged) lines.push(tr('version.reorderedSections'))
      }
      const summaryBox = h('div', { class: 'wd-commit-summary' },
        h('div', { class: 'wd-commit-summary-head' },
          h('span', { class: 'wd-commit-summary-title' }, summary.commit ? tr('version.changesThisCommit') : tr('version.initialCommit')),
          h('span', { class: 'wd-commit-summary-meta' }, writingCountText('versionSections', { n: summary.flat.length, words: summary.totalWords })),
        ),
        h('div', { class: 'wd-commit-lines' }, lines.map(t => h('div', { class: 'wd-commit-line' }, t))),
        h('div', { class: 'wd-commit-note' }, tr('version.scopeWholeOutlineSectionBodies')),
      )
      const quick = [tr('version.completeCurrentDraft'), tr('version.manuscriptFirstDraft'), tr('version.manuscriptSecondDraft'), tr('version.reviseSeveralSections')]
      const quickRow = h('div', { class: 'wd-chips', style: { marginTop: '8px' } }, quick.map(q =>
        h('button', { class: 'wd-chip', type: 'button', onClick: () => { input.value = q; input.focus() } }, q)))
      let busy = false
      const okBtn = h('button', { class: 'wd-btn wd-btn-primary', onClick: () => submit() }, ic('check', 13), tr('version.commitVersion'))
      async function submit() {
        if (busy) return
        busy = true
        okBtn.disabled = true
        okBtn.textContent = tr('version.committing')
        try {
          if (!(await flushSave())) throw new Error(tr('export.currentChangesNotSavedYet'))
          const r = await api(`/projects/${S.data.project.id}/versions`, { method: 'POST', body: { label: input.value.trim(), reason: 'commit', note: noteIn.value.trim() } })
          S.data.versions = r.versions || S.data.versions
          closeModal(true)
          const versionLabel = (r.version && r.version.label) || tr('version.untitledCommit')
          const g = r.git
          let msg = tr('version.committedVersionToast', { label: versionLabel })
          let kind = ''
          if (g) {
            if (g.skipped) { /* 未配置 Git 云端备份：本地版本已提交，不提示云端失败 */ }
            else if (g.ok && g.pushed) msg += tr('export.syncedPushedGitHub')
            else if (g.ok && g.committed && !g.pushed) msg += tr('export.localGitCommittedNotPushed')
            else if (g.ok) msg += tr('export.githubIsUpDate')
            else if (g.pushError) { msg += tr('export.butGitHubPushFailedWill') + g.pushError; kind = 'warn' }
            else if (g.error) { msg += tr('export.butGitSyncFailed') + g.error; kind = 'warn' }
          }
          toast(msg, kind)
          render()
        } catch (e) {
          busy = false
          okBtn.disabled = false
          okBtn.textContent = tr('version.commitVersion')
          toast(tr('version.versionCommitFailed') + e.message, 'err')
        }
      }
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); submit() }
      })
      showModal({
        title: tr('version.commitVersion'),
        width: 560,
        content: h('div', null,
          summaryBox,
          h('div', { class: 'wd-form-row', style: { marginTop: '12px' } },
            h('label', null, tr('version.commitMessageOptional')),
            input,
            quickRow,
          ),
          h('div', { class: 'wd-form-row', style: { marginTop: '10px' } },
            h('label', null, tr('version.versionNotesOptional')),
            noteIn,
          ),
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, tr('common.cancel')),
          okBtn,
        ],
      })
      setTimeout(() => input.focus(), 30)
    }
