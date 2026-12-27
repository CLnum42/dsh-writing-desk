    /* —— 批注笔记（每篇 Zotero 文献一条只读派生笔记）：① 笔记清单的类型范围「批注笔记」 —— */

    /* —— 批注笔记（每篇 Zotero 文献一条只读派生笔记）：清单行 —— */

    function annoBookStats(n) {
      const entries = Array.isArray(n && n.annotations) ? n.annotations : []
      const active = entries.filter(e => e && e.state !== 'sourceDeleted')
      const fresh = entries.filter(e => e && e.isNew === true).length
      let syncedAt = (n && n.sourceBase && n.sourceBase.syncedAt) || (n && n.updatedAt) || ''
      return { total: entries.length, active: active.length, fresh, deleted: entries.length - active.length, syncedAt }
    }

    /** 文献批注的多选（合并为阅读小结用）：集合里存的是批注条目的 annotationId。 */
    function annoSelSet() {
      if (!S.transient.annoSel || !S.transient.annoSel.add) S.transient.annoSel = new Set()
      return S.transient.annoSel
    }

    /** 只改多选集合；重绘由调用方负责（详情卡勾选后 refreshRegion('lib') 一次即可，避免重复重绘丢滚动位置）。 */
    function toggleAnnoSelected(id, on) {
      const sel = annoSelSet()
      if (on) sel.add(id)
      else sel.delete(id)
    }

    /* —— 资料：左栏分类（Zotero 集合树 / 类型 / 标签 / 所选章节）+ 中栏清单 + 右栏详情 —— */

    function refHasPrimaryFilter() {
      return !!(S.ui.refCollectionKey || (S.ui.refTypeFilters || []).length || (S.ui.refTagFilters || []).length || S.ui.refOnlyCited || S.ui.refOnlyChapter)
    }

    function resetRefFilters() {
      S.ui.refCollectionKey = ''
      S.ui.refTypeFilters = []
      S.ui.refTagFilters = []
      S.ui.refOnlyCited = false
      S.ui.refOnlyChapter = false
    }

    function refScopeLabel() {
      const key = S.ui.refCollectionKey
      if (key) {
        const node = refTreeNodes().find(n => n.key === key)
        return node ? node.name : '所选集合'
      }
      return '全部文献'
    }

    function refContext() {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      return {
        hit,
        chapterKeys: new Set(expandCitationKeys(hit && hit.node && hit.node.refKeys)),
        cited: hit ? citedKeysOf(hit.node) : new Set(),
        nodes: refTreeNodes(),
      }
    }

    function refPassesFilter(r, ctx) {
      if (!refInCollection(r, S.ui.refCollectionKey, ctx.nodes)) return false
      const types = S.ui.refTypeFilters || []
      if (types.length && !types.includes(r.itemType || '')) return false
      const tags = S.ui.refTagFilters || []
      if (tags.length) {
        const own = new Set(Array.isArray(r.tags) ? r.tags : [])
        for (const t of tags) if (!own.has(t)) return false
      }
      if (S.ui.refOnlyCited && !ctx.cited.has(r.key)) return false
      if (S.ui.refOnlyChapter && !ctx.chapterKeys.has(r.key)) return false
      return true
    }

    function refSearchHit(r, q) {
      if (!q) return true
      const workers = (r.creators || []).map(c => c.lastName || c.name || c.firstName || '').filter(Boolean)
      return `${r.title} ${workers.join(' ')} ${r.date} ${r.publication} ${r.key} ${refTypeLabel(r.itemType)}`.toLowerCase().includes(q)
    }

    function sortedRefs(list) {
      const arr = [...list]
      arr.sort((a, b) => {
        if (S.ui.refSort === 'title') return String(a.title || '').localeCompare(String(b.title || ''), 'zh')
        const ya = refYear(a), yb = refYear(b)
        return S.ui.refSort === 'yearAsc' ? ya - yb : yb - ya
      })
      return arr
    }

    function refVisibleRefs(ctx = refContext()) {
      const q = S.ui.refFilter.trim().toLowerCase()
      return sortedRefs(S.data.refs.filter(r => refPassesFilter(r, ctx) && refSearchHit(r, q)))
    }

    function refFilterChips() {
      const chips = []
      const nodes = refTreeNodes()
      if (S.ui.refCollectionKey) {
        const node = nodes.find(n => n.key === S.ui.refCollectionKey)
        chips.push({ key: 'collection', label: '集合：' + (node ? node.name : S.ui.refCollectionKey), title: 'Zotero 集合（含子集合）', clear: () => { S.ui.refCollectionKey = '' } })
      }
      for (const t of (S.ui.refTypeFilters || [])) {
        chips.push({ key: 'type:' + t, label: '类型：' + refTypeLabel(t), clear: () => { S.ui.refTypeFilters = (S.ui.refTypeFilters || []).filter(x => x !== t) } })
      }
      for (const tag of (S.ui.refTagFilters || [])) {
        chips.push({ key: 'tag:' + tag, label: '#' + tag, clear: () => { S.ui.refTagFilters = (S.ui.refTagFilters || []).filter(x => x !== tag) } })
      }
      if (S.ui.refOnlyCited) chips.push({ key: 'cited', label: '章节：已引用', title: '所选章节正文已引用文献', clear: () => { S.ui.refOnlyCited = false } })
      if (S.ui.refOnlyChapter) chips.push({ key: 'chapter', label: '章节：可引范围', title: '所选章节的可引范围', clear: () => { S.ui.refOnlyChapter = false } })
      return chips
    }
