    /** 左栏标签重命名：把笔记里所有旧标签替换为新标签（新标签已存在时去重合并），逐条 PUT /notes/:id。 */
    async function renameNoteTag(oldRaw, newRaw) {
      if (!S.data.project) return false
      if (S.transient.noteTagRenaming) { toast('正在重命名标签，请稍候', 'warn'); return false }
      const pid = S.data.project.id
      const oldTag = String(oldRaw || '').replace(/^#+/, '').trim()
      const newTag = String(newRaw || '').replace(/^#+/, '').trim()
      if (!oldTag) return false
      if (!newTag) { toast('新标签不能为空', 'warn'); return false }
      if (oldTag === newTag) { toast('标签没有变化'); return false }
      // 同步上锁：逐条 PUT 期间入口仍可点，重入会互相覆盖同一批笔记的 tags
      S.transient.noteTagRenaming = true
      try {
      {
        const ok = await flushLibDetailNote()
        if (!ok) { toast('当前笔记保存失败，请先处理后再重命名标签', 'err'); return false }
      }
      if (!S.data.project || S.data.project.id !== pid) return false
      const affected = (S.data.notes || []).filter(n => Array.isArray(n.tags) && n.tags.includes(oldTag))
      if (!affected.length) {
        // 仅剩筛选残留时也把筛选对齐到新标签
        const filters = Array.isArray(S.ui.noteTagFilters) ? S.ui.noteTagFilters : []
        if (filters.includes(oldTag)) S.ui.noteTagFilters = [...new Set(filters.map(t => t === oldTag ? newTag : t))]
        refreshRegion('lib')
        toast(`没有笔记使用标签 #${oldTag}`, 'warn')
        return false
      }
      let done = 0
      let collapsed = 0
      let failed = 0
      let lastError = ''
      for (const n of affected) {
        const cur = n.tags.filter(Boolean)
        const next = []
        let dropped = 0
        for (const t of cur) {
          const v = t === oldTag ? newTag : t
          if (next.includes(v)) { dropped++; continue }
          next.push(v)
        }
        if (dropped) collapsed++
        try {
          if (!S.data.project || S.data.project.id !== pid) { failed++; lastError = '项目已切换'; break }
          const r = await api(`/projects/${pid}/notes/${n.id}`, { method: 'PUT', body: { tags: next, ...(n.updatedAt ? { baseUpdatedAt: n.updatedAt } : {}) } })
          // 请求在途时换了项目 / 退回首页：旧项目回包不能写进新项目的笔记列表与详情
          if (!S.data.project || S.data.project.id !== pid) { failed++; lastError = '项目已切换'; break }
          const updated = r && r.note ? r.note : null
          if (updated) {
            replaceNoteSummary(n.id, updated)
            // 只更新已缓存的全文；不主动把摘要级响应塞进全文缓存（否则缺正文时不会按需再取）
            const full = S.cache.noteFull && S.cache.noteFull[n.id]
            if (full && typeof full === 'object') full.tags = updated.tags || next
            syncLibDetailNoteTags(n.id, updated.tags || next)
          } else {
            n.tags = next
            const full = S.cache.noteFull && S.cache.noteFull[n.id]
            if (full && typeof full === 'object') full.tags = next
            syncLibDetailNoteTags(n.id, next)
          }
          done++
        } catch (err) { failed++; lastError = err && err.message ? err.message : String(err) }
      }
      if (!S.data.project || S.data.project.id !== pid) return false
      // 当前生效的标签筛选随重命名同步（已有新标签筛选时去重）
      const filters = Array.isArray(S.ui.noteTagFilters) ? S.ui.noteTagFilters : []
      if (filters.includes(oldTag)) S.ui.noteTagFilters = [...new Set(filters.map(t => t === oldTag ? newTag : t))]
      refreshChapterView()
      refreshRegion('lib')
      if (failed) toast(`已重命名 ${done} 条，${failed} 条失败（${lastError}）`, 'warn')
      else toast(`已把标签 #${oldTag} 重命名为 #${newTag}（${done} 条笔记${collapsed ? '，合并重复标签' : ''}）`)
      return failed === 0
      } finally { S.transient.noteTagRenaming = false }
    }

