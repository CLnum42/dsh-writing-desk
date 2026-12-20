    /* ───────────────────────── actions: refs ───────────────────────── */

    const REF_TYPE_LABELS = {
      journalArticle: '期刊论文',
      magazineArticle: '杂志文章',
      newspaperArticle: '报纸文章',
      book: '图书',
      bookSection: '图书章节',
      conferencePaper: '会议论文',
      thesis: '学位论文',
      report: '报告',
      webpage: '网页',
      manuscript: '手稿',
      letter: '信件',
      interview: '访谈',
      presentation: '演示文稿',
      computerProgram: '软件',
      dataset: '数据集',
      document: '文档',
      standard: '标准',
      patent: '专利',
      encyclopediaArticle: '百科条目',
      dictionaryEntry: '词典条目',
      artwork: '艺术作品',
      audioRecording: '录音',
      videoRecording: '视频',
      podcast: '播客',
      blogPost: '博客文章',
      forumPost: '论坛帖子',
      preprint: '预印本',
      annotation: '批注',
      note: '笔记',
      attachment: '附件',
    }

    function refTypeLabel(itemType) {
      return REF_TYPE_LABELS[itemType] || itemType || '文献'
    }

    /** Zotero 日期原样可能是 2017 / 2017-5 / 2017-5-1 / 2017-05-01 12:00:00，统一成 2017 / 2017-05 / 2017-05-01。 */
    /** 引用左栏的 Zotero 集合树（项目同步时落盘的扁平先序节点：{ key, name, parentKey, depth }）。 */
    function refTreeNodes() {
      const p = S.data.project
      return p && Array.isArray(p.zoteroTree) ? p.zoteroTree.filter(x => x && x.key) : []
    }

    /** 某集合在项目集合树里的整棵子树键集（含自己与全部后代）。 */
    function refCollectionSubtreeKeys(key, nodes = refTreeNodes()) {
      const set = new Set([key])
      let changed = true
      while (changed) {
        changed = false
        for (const n of nodes) {
          if (n.parentKey && set.has(n.parentKey) && !set.has(n.key)) { set.add(n.key); changed = true }
        }
      }
      return set
    }

    /** 文献是否属于某个集合（含其子集合）；key 为空表示不限集合。 */
    function refInCollection(ref, key, nodes = refTreeNodes()) {
      if (!key) return true
      const keys = Array.isArray(ref && ref.collectionKeys) ? ref.collectionKeys : []
      if (!keys.length) return false
      const set = refCollectionSubtreeKeys(key, nodes)
      return keys.some(k => set.has(k))
    }

    /** 集合在树里的完整路径名（根到该集合，用 / 连接）。 */
    function refCollectionPath(key, nodes = refTreeNodes()) {
      const chain = []
      let cur = nodes.find(n => n.key === key)
      let guard = 0
      while (cur && guard++ < 30) {
        chain.unshift(cur.name || '未命名集合')
        cur = cur.parentKey ? nodes.find(n => n.key === cur.parentKey) : null
      }
      return chain.join(' / ')
    }

    function fmtRefDate(date) {
      const s = String(date || '').trim()
      if (!s) return 'n.d.'
      let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s)
      if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
      m = /^(\d{4})[-/.](\d{1,2})$/.exec(s)
      if (m) return `${m[1]}-${m[2].padStart(2, '0')}`
      m = /^(\d{4})/.exec(s)
      if (m) return m[1]
      return s
    }

    function refYear(ref) {
      const m = /(\d{4})/.exec(String((ref && ref.date) || ''))
      return m ? Number(m[1]) : 0
    }

    function openRefModal(refKey) {
      const ref = S.data.refs.find(r => r.key === refKey)
      if (!ref) return
      const authors = (ref.creators || []).map(c => (c.lastName && c.firstName ? `${c.lastName} ${c.firstName}` : c.lastName || c.name || c.firstName || '')).filter(Boolean).join('; ')
      const row = (k, v) => (v ? h('div', { class: 'row' }, h('span', { class: 'k' }, k), String(v)) : null)
      showModal({
        title: '文献详情',
        width: 620,
        content: h('div', { class: 'wd-refdetail' },
          row('标题：', ref.title),
          row('作者：', authors),
          row('年份：', fmtRefDate(ref.date)),
          row('来源：', ref.publication || ref.publisher),
          row('卷期页：', [ref.volume, ref.issue, ref.pages].filter(Boolean).join(' / ')),
          row('类型：', refTypeLabel(ref.itemType)),
          row('DOI：', ref.DOI),
          row('Zotero 键：', ref.key),
          row('标签：', (ref.tags || []).join('；')),
          ref.abstractNote ? h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'k' }, '摘要：'), h('div', null, ref.abstractNote)) : null,
        ),
        footer: [
          h('button', { class: 'wd-btn', onClick: () => closeModal() }, '关闭'),
          h('button', { class: 'wd-btn wd-btn-primary', onClick: () => openExternal('ref', ref.key) }, ic('external', 13), '在 Zotero 中打开'),
        ],
      })
    }

    /** Insert [[cite:KEY]] at the draft caret (falls back to the end of the chapter). */
    function insertCitation(key) {
      const hit = findChapter(S.data.outline, S.ui.selectedChapterId)
      if (!hit) { toast('请先选择一个章节', 'warn'); return }
      const chapter = hit.node
      const marker = `[[cite:${key}]]`
      let addedToPool = false
      if (Array.isArray(chapter.refKeys) && chapter.refKeys.length && !chapter.refKeys.includes(key)) {
        chapter.refKeys = [...chapter.refKeys, key]
        addedToPool = true
      }
      const handle = typeof richHandleForMaterial === 'function' ? richHandleForMaterial(chapter) : null
      if (handle && typeof insertRichEditorMarker === 'function' && insertRichEditorMarker(handle, 'citation', { key })) {
        scheduleSave()
        if (typeof refreshRichCitationsInDom === 'function') try { refreshRichCitationsInDom() } catch { /* ignore */ }
        try { handle.focus() } catch { /* ignore */ }
      } else {
        insertDraftText(chapter, marker)
      }
      toast(addedToPool ? '已插入引用，并加入本章可引文献' : '已插入引用')
    }

    async function syncRefsFromZotero() {
      if (!S.data.project || S.transient._syncingRefs) return
      S.transient._syncingRefs = true
      toast('正在同步 Zotero 文献…')
      try {
        const r = await api(`/projects/${S.data.project.id}/sync`, { method: 'POST', body: {} })
        S.data.refs = r.refs || []
        S.data.project.lastSyncAt = r.lastSyncAt
        if (Array.isArray(r.zoteroTree)) S.data.project.zoteroTree = r.zoteroTree
        if (S.ui.refCollectionKey && !S.data.project.zoteroTree.some(n => n.key === S.ui.refCollectionKey)) S.ui.refCollectionKey = ''
        refreshChapterView()
        toast(`已同步 ${r.count} 条文献`)
      } catch (e) { toast('同步失败：' + e.message, 'err') } finally { S.transient._syncingRefs = false }
    }
