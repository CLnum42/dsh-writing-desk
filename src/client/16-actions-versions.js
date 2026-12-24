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
          added.push({ id: node.id, title: node.title || '未命名章节' })
          continue
        }
        const titleChanged = String(cm.t || '') !== String(node.title || '')
        const draftChanged = cm.h !== chapterHash(node)
        const commentsChanged = (cm.c || '') !== commentFingerprint(node.comments)
        if (titleChanged || draftChanged || commentsChanged) {
          const delta = chapterWords(node) - (Number(cm.w) || 0)
          changed.push({ id: node.id, title: node.title || cm.t || '未命名章节', delta, titleChanged, draftChanged, commentsChanged })
        } else {
          unchanged++
        }
      }
      const prevOrder = commit && Array.isArray(commit.chapterOrder) ? commit.chapterOrder : Object.keys(meta)
      for (const id of prevOrder) {
        if (!current.has(id)) removed.push({ id, title: (meta[id] && meta[id].t) || '已删除章节' })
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
      return ready ? '版本提交' : '版本已提交'
    }

    function commitButtonTitle(ready) {
      return ready ? '提交整本书版本（包含所有章节的未提交修改）' : '当前内容与最新提交一致，无需重复提交'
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
      const shown = items.slice(0, 4).map(formatItem).join('、')
      return items.length > 4
        ? `${prefix}（共 ${items.length} 章）：${shown} 等`
        : `${prefix} ${items.length} 章：${shown}`
    }

    /** 整书提交弹窗：展示本次改动摘要，填写提交说明后生成一个整书版本。 */
    async function openCommitDialog() {
      if (!S.data.project) return
      // 先把未落盘的输入保存到磁盘，确保提交的是「眼前看到的内容」；保存失败则不打开提交。
      if (!(await flushSave())) { toast('当前修改尚未保存成功，已取消提交', 'err'); return }
      const summary = commitChangeSummary()
      if (summary.commit && !summary.hasChanges) {
        toast('当前内容与最新提交一致，没有需要提交的修改', 'warn')
        render()
        return
      }
      const input = h('input', {
        class: 'wd-input', type: 'text', maxlength: '80',
        placeholder: '例如：完成第三、四章初稿 / 全稿二稿',
        'aria-label': '提交说明',
      })
      const lines = []
      if (!summary.commit) {
        lines.push(summary.flat.length ? '建立整书第一个提交基线' : '当前还没有章节内容')
      } else {
        if (summary.added.length) lines.push(commitListLine('新增章节', summary.added, x => x.title))
        if (summary.changed.length) lines.push(commitListLine('修改章节', summary.changed, x => {
          const parts = []
          if (x.titleChanged) parts.push('标题')
          if (x.draftChanged) parts.push(`${x.delta > 0 ? '+' : ''}${x.delta} 字`)
          if (x.commentsChanged) parts.push('注释')
          return `${x.title}（${parts.join('、') || '内容'}）`
        }))
        if (summary.removed.length) lines.push(commitListLine('删除章节', summary.removed, x => x.title))
        if (summary.orderChanged) lines.push('调整了章节顺序')
      }
      const summaryBox = h('div', { class: 'wd-commit-summary' },
        h('div', { class: 'wd-commit-summary-head' },
          h('span', { class: 'wd-commit-summary-title' }, summary.commit ? '本次提交的改动' : '首次提交'),
          h('span', { class: 'wd-commit-summary-meta' }, `${summary.flat.length} 章 · ${summary.totalWords} 字`),
        ),
        h('div', { class: 'wd-commit-lines' }, lines.map(t => h('div', { class: 'wd-commit-line' }, t))),
        h('div', { class: 'wd-commit-note' }, '提交范围：整本书的大纲结构与各章正文（不包含笔记、文献）。'),
      )
      const quick = ['完成当前草稿', '全稿初稿', '全稿二稿', '修订若干章节']
      const quickRow = h('div', { class: 'wd-chips', style: { marginTop: '8px' } }, quick.map(q =>
        h('button', { class: 'wd-chip', type: 'button', onClick: () => { input.value = q; input.focus() } }, q)))
      let busy = false
      const okBtn = h('button', { class: 'wd-btn wd-btn-primary', onClick: () => submit() }, ic('check', 13), '版本提交')
      async function submit() {
        if (busy) return
        busy = true
        okBtn.disabled = true
        okBtn.textContent = '提交中…'
        try {
          if (!(await flushSave())) throw new Error('当前修改尚未保存成功')
          const r = await api(`/projects/${S.data.project.id}/versions`, { method: 'POST', body: { label: input.value.trim(), reason: 'commit' } })
          S.data.versions = r.versions || S.data.versions
          closeModal(true)
          const versionLabel = (r.version && r.version.label) || '未命名提交'
          const g = r.git
          let msg = `已提交版本「${versionLabel}」`
          let kind = ''
          if (g) {
            if (g.skipped) { /* 未配置 Git 云端备份：本地版本已提交，不提示云端失败 */ }
            else if (g.ok && g.pushed) msg += '，已同步推送到 GitHub'
            else if (g.ok && g.committed && !g.pushed) msg += '（本地 Git 已提交，未推送到 GitHub）'
            else if (g.ok) msg += '（GitHub 已是最新）'
            else if (g.pushError) { msg += '；但 GitHub 推送失败，稍后会自动重试：' + g.pushError; kind = 'warn' }
            else if (g.error) { msg += '；但 Git 同步失败：' + g.error; kind = 'warn' }
          }
          toast(msg, kind)
          render()
        } catch (e) {
          busy = false
          okBtn.disabled = false
          okBtn.textContent = '版本提交'
          toast('版本提交失败：' + e.message, 'err')
        }
      }
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); submit() }
      })
      showModal({
        title: '版本提交',
        width: 560,
        content: h('div', null,
          summaryBox,
          h('div', { class: 'wd-form-row', style: { marginTop: '12px' } },
            h('label', null, '提交说明（可选）'),
            input,
            quickRow,
          ),
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '取消'),
          okBtn,
        ],
      })
      setTimeout(() => input.focus(), 30)
    }

    function lineDiff(a, b) {
      const A = String(a || '').split('\n')
      const B = String(b || '').split('\n')
      const n = A.length, m = B.length
      // protect against huge matrices
      if (n * m > 4000000) {
        const out = []
        for (const l of A) out.push({ t: 'del', s: l })
        for (const l of B) out.push({ t: 'add', s: l })
        return out
      }
      const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
        }
      }
      const out = []
      let i = 0, j = 0
      while (i < n && j < m) {
        if (A[i] === B[j]) { out.push({ t: 'same', s: A[i] }); i++; j++ }
        else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ t: 'del', s: A[i] }); i++ }
        else { out.push({ t: 'add', s: B[j] }); j++ }
      }
      while (i < n) out.push({ t: 'del', s: A[i++] })
      while (j < m) out.push({ t: 'add', s: B[j++] })
      return out
    }

    async function loadVersion(versionId) {
      const r = await api(`/projects/${S.data.project.id}/versions/${versionId}`)
      return r.version
    }

    /**
     * 版本对比：baseId 为基准版本（左侧），otherId 为 'current'（当前内容）或另一个版本 id（右侧）。
     * 只列出有差异的章节；底部可以把大纲与草稿恢复到基准版本。
     */
    function openVersionCompare(baseId, otherId = 'current') {
      const baseMeta = S.data.versions.find(v => v.id === baseId)
      const otherMeta = otherId === 'current' ? null : S.data.versions.find(v => v.id === otherId)
      if (!baseMeta || (otherId !== 'current' && !otherMeta)) return
      const state = { base: null, other: null, loading: true, error: null }
      const body = h('div', null, h('div', { class: 'wd-empty' }, '加载版本快照中…'))
      const draw = () => {
        body.innerHTML = ''
        if (state.loading) { body.appendChild(h('div', { class: 'wd-empty' }, '加载中…')); return }
        if (state.error) { body.appendChild(h('div', { class: 'wd-err-text' }, state.error)); return }
        const baseChapters = state.base.chapters || []
        const otherChapters = otherId === 'current' ? S.data.outline : (state.other.chapters || [])
        const otherMap = new Map(flatten(otherChapters).map(x => [x.node.id, x.node]))
        const baseMap = new Map(flatten(baseChapters).map(x => [x.node.id, x.node]))
        const ids = []
        const seen = new Set()
        for (const { node } of flatten(baseChapters)) { if (!seen.has(node.id)) { seen.add(node.id); ids.push(node.id) } }
        for (const { node } of flatten(otherChapters)) { if (!seen.has(node.id)) { seen.add(node.id); ids.push(node.id) } }
        let diffCount = 0
        for (const id of ids) {
          const oldNode = baseMap.get(id)
          const newNode = otherMap.get(id)
          const oldText = oldNode ? oldNode.draft || '' : ''
          const newText = newNode ? newNode.draft || '' : ''
          const changed = !oldNode || !newNode || oldText !== newText || oldNode.title !== newNode.title || (oldNode.requirement || '') !== (newNode.requirement || '') || (oldNode.gist || '') !== (newNode.gist || '') || (oldNode.plan || '') !== (newNode.plan || '') || (oldNode.targetWords || 0) !== (newNode.targetWords || 0)
          if (!changed) continue
          diffCount++
          const diffEl = h('div', { class: 'wd-diff' })
          for (const op of lineDiff(oldText, newText)) {
            const tag = op.t === 'same' ? ' ' : op.t === 'add' ? '+' : '−'
            diffEl.appendChild(h('div', { class: 'ln ' + op.t }, h('span', { class: 'tag' }, tag), op.s, '\n'))
          }
          body.appendChild(h('div', { class: 'wd-diff-chapter' },
            h('h4', null, `「${newNode ? newNode.title : oldNode.title}」`),
            h('div', { class: 'wd-faint', style: { fontSize: '11.5px', marginBottom: '4px' } },
              `基准：${oldNode ? `${countWords(oldText)} 字${oldNode.requirement ? ' · 有写作要求' : ''}` : '无此章节'}  →  ${otherMeta ? '对比版本' : '当前'}：${newNode ? `${countWords(newText)} 字` : '已删除'}`),
            diffEl,
          ))
        }
        if (!diffCount) {
          body.appendChild(h('div', { class: 'wd-empty' }, otherMeta ? '两个版本完全一致。' : '该版本与当前内容完全一致。'))
        } else if (diffCount > 1) {
          body.insertBefore(h('div', { class: 'wd-faint', style: { marginBottom: '8px' } }, `共 ${diffCount} 个章节有差异`), body.firstChild)
        }
      }
      const footer = [
        h('button', { class: 'wd-btn wd-btn-danger', style: { marginRight: 'auto' }, onClick: async () => {
          const ok = await confirmDialog({ title: '恢复历史版本', message: `确定将大纲与草稿恢复到「${baseMeta.label}」（${fmtTime(baseMeta.createdAt)}）吗？\n当前状态会先自动备份（若与最新提交相同则复用已有记录），恢复后的内容会记为一次新的提交，不会删除任何历史版本。`, confirmText: '恢复此版本' })
          if (!ok) return
          try {
            if (!(await flushSave())) { toast('当前大纲尚未保存成功，已取消恢复版本', 'err'); return }
            const r = await api(`/projects/${S.data.project.id}/versions/${baseMeta.id}/restore`, { method: 'POST', body: {} })
            setOutlineData(r.chapters)
            clearWordCountCache()
            markOutlineSynced()
            if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
            S.data.versions = r.versions || S.data.versions
            S.transient.versionPicks = []
            setSaveState('saved')
            S.transient.preview = null
            const flat = flatten(S.data.outline)
            if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
            closeAllModals()
            render()
            if (r.restoredUnchanged) toast('当前内容已与该版本一致，无需恢复')
            else toast('已恢复到该版本，并记录为一次新的提交')
          } catch (e) { toast('恢复失败：' + e.message, 'err') }
        } }, otherMeta ? '恢复基准版本' : '恢复此版本'),
        h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
      ]
      const otherTitle = otherMeta ? `${otherMeta.label}（${fmtTime(otherMeta.createdAt)}）` : '当前内容'
      showModal({ title: `版本对比：${baseMeta.label}（${fmtTime(baseMeta.createdAt)}）  ⟷  ${otherTitle}`, width: 860, content: body, footer })
      Promise.all([loadVersion(baseId), otherId === 'current' ? null : loadVersion(otherId)]).then(([base, other]) => {
        state.base = base
        state.other = other
        state.loading = false
        draw()
      }).catch(e => {
        state.loading = false
        state.error = e.message
        draw()
      })
    }
