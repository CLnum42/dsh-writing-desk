    /* ───────────────────────── actions: versions ───────────────────────── */

    async function createManualVersion() {
      if (!S.project) return
      const label = await promptDialog({ title: '保存历史版本', label: '版本说明（可选）', placeholder: '例如：完成第一章初稿', multiline: false, confirmText: '保存快照' })
      if (label === null) return
      try {
        await flushSave()
        const r = await api(`/projects/${S.project.id}/versions`, { method: 'POST', body: { label, reason: 'manual' } })
        S.versions = r.versions || S.versions
        render()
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

    function openVersionCompare(versionId) {
      const vMeta = S.versions.find(v => v.id === versionId)
      if (!vMeta) return
      const state = { snapshot: null, other: 'current', loading: true, error: null }
      const body = h('div', null, h('div', { class: 'wd-empty' }, '加载版本快照中…'))
      const draw = () => {
        body.innerHTML = ''
        if (state.loading) { body.appendChild(h('div', { class: 'wd-empty' }, '加载中…')); return }
        if (state.error) { body.appendChild(h('div', { class: 'wd-err-text' }, state.error)); return }
        const snap = state.snapshot
        const curMap = new Map(flatten(S.outline).map(x => [x.node.id, x.node]))
        const snapMap = new Map(flatten(snap.chapters).map(x => [x.node.id, x.node]))
        const ids = []
        const seen = new Set()
        for (const { node } of flatten(snap.chapters)) { if (!seen.has(node.id)) { seen.add(node.id); ids.push(node.id) } }
        for (const { node } of flatten(S.outline)) { if (!seen.has(node.id)) { seen.add(node.id); ids.push(node.id) } }
        let anyDiff = false
        for (const id of ids) {
          const oldNode = snapMap.get(id)
          const curNode = curMap.get(id)
          const oldTitle = oldNode ? oldNode.title : '（当前新增的章节，旧版本中没有）'
          const newTitle = curNode ? curNode.title : '（当前已删除的章节）'
          const oldText = oldNode ? oldNode.draft || '' : ''
          const newText = curNode ? curNode.draft || '' : ''
          const changed = !oldNode || !curNode || oldText !== newText || oldNode.title !== curNode.title || (oldNode.requirement || '') !== ((curNode && curNode.requirement) || '') || (oldNode.targetWords || 0) !== ((curNode && curNode.targetWords) || 0)
          if (!changed) continue
          anyDiff = true
          const diffEl = h('div', { class: 'wd-diff' })
          for (const op of lineDiff(oldText, newText)) {
            const tag = op.t === 'same' ? ' ' : op.t === 'add' ? '+' : '−'
            diffEl.appendChild(h('div', { class: 'ln ' + op.t }, h('span', { class: 'tag' }, tag), op.s, '\n'))
          }
          body.appendChild(h('div', { class: 'wd-diff-chapter' },
            h('h4', null, `「${curNode ? curNode.title : oldTitle}」`),
            h('div', { class: 'wd-faint', style: { fontSize: '11.5px', marginBottom: '4px' } },
              `旧版本：${oldNode ? `${countWords(oldText)} 字${oldNode.requirement ? ' · 有写作要求' : ''}` : '无此章节'}  →  当前：${curNode ? `${countWords(newText)} 字` : '已删除'}`),
            diffEl,
          ))
        }
        if (!anyDiff) body.appendChild(h('div', { class: 'wd-empty' }, '该版本与当前内容完全一致。'))
      }
      const footer = [
        h('button', { class: 'wd-btn wd-btn-danger', style: { marginRight: 'auto' }, onClick: async () => {
          const ok = await confirmDialog({ title: '恢复历史版本', message: `确定将大纲与草稿恢复到「${vMeta.label}」（${fmtTime(vMeta.createdAt)}）吗？\n当前状态会先自动备份为一个新版本，恢复操作不会删除任何历史版本。`, confirmText: '恢复此版本' })
          if (!ok) return
          try {
            if (!(await flushSave())) { toast('当前大纲尚未保存成功，已取消恢复版本', 'err'); return }
            const r = await api(`/projects/${S.project.id}/versions/${vMeta.id}/restore`, { method: 'POST', body: {} })
            S.outline = r.chapters
            if (typeof r.revision === 'number') S.outlineRevision = r.revision
            S.versions = r.versions || S.versions
            setSaveState('saved')
            S.preview = null
            const flat = flatten(S.outline)
            if (!S.selectedChapterId || !findChapter(S.outline, S.selectedChapterId)) S.selectedChapterId = flat.length ? flat[0].node.id : null
            closeAllModals()
            render()
            toast('已恢复到该版本（恢复前状态已自动备份）')
          } catch (e) { toast('恢复失败：' + e.message, 'err') }
        } }, '恢复此版本'),
        h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
      ]
      showModal({ title: `版本对比：${vMeta.label}（${fmtTime(vMeta.createdAt)}）  ⟷  当前内容`, width: 860, content: body, footer })
      api(`/projects/${S.project.id}/versions/${vMeta.id}`).then(r => {
        state.snapshot = r.version
        state.loading = false
        draw()
      }).catch(e => {
        state.loading = false
        state.error = e.message
        draw()
      })
    }
