    /* ───────────────────────── actions: versions ───────────────────────── */

    async function createManualVersion() {
      if (!S.data.project) return
      const label = await promptDialog({ title: '保存历史版本', label: '版本说明（可选）', placeholder: '例如：完成第一章初稿', multiline: false, confirmText: '保存快照' })
      if (label === null) return
      try {
        await flushSave()
        const r = await api(`/projects/${S.data.project.id}/versions`, { method: 'POST', body: { label, reason: 'manual' } })
        S.data.versions = r.versions || S.data.versions
        refreshRegions(['history'])
        toast('已保存历史版本')
      } catch (e) { toast('保存版本失败：' + e.message, 'err') }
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
          const changed = !oldNode || !newNode || oldText !== newText || oldNode.title !== newNode.title || (oldNode.requirement || '') !== (newNode.requirement || '') || (oldNode.targetWords || 0) !== (newNode.targetWords || 0)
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
          const ok = await confirmDialog({ title: '恢复历史版本', message: `确定将大纲与草稿恢复到「${baseMeta.label}」（${fmtTime(baseMeta.createdAt)}）吗？\n当前状态会先自动备份为一个新版本，恢复操作不会删除任何历史版本。`, confirmText: '恢复此版本' })
          if (!ok) return
          try {
            if (!(await flushSave())) { toast('当前大纲尚未保存成功，已取消恢复版本', 'err'); return }
            const r = await api(`/projects/${S.data.project.id}/versions/${baseMeta.id}/restore`, { method: 'POST', body: {} })
            S.data.outline = r.chapters
            markOutlineSynced()
            if (typeof r.revision === 'number') S.data.outlineRevision = r.revision
            S.data.versions = r.versions || S.data.versions
            S.transient.versionPicks = []
            setSaveState('saved')
            S.transient.preview = null
            const flat = flatten(S.data.outline)
            if (!S.ui.selectedChapterId || !findChapter(S.data.outline, S.ui.selectedChapterId)) S.ui.selectedChapterId = flat.length ? flat[0].node.id : null
            closeAllModals()
            refreshChapterView()
            refreshRegions(['history'])
            toast('已恢复到该版本（恢复前状态已自动备份）')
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
